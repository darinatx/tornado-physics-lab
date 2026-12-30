/**
 * The heavy-debris engine (Spec 04 v2.1): the heavy-debris world with its own copies of the
 * houses, driven by step messages from the sim, so it can run in a worker. In-process and in a
 * worker it gets the same messages in the same order, so its results are the same.
 */
import { HEAVY } from "../config/debris";
import type { DebrisKindDef, RigidShape } from "../config/debris";
import { slideAt } from "../core/damage/slide";
import type { Building } from "../core/damage/types";
import type { Piece } from "../core/debris/piece";
import type { Vec3 } from "../core/math/vec";
import type { TreeBody } from "../core/trees/debris";
import type { TornadoState } from "../core/wind/types";
import { TerrainCache } from "../core/terrain/roughness";
import { SurfaceCache } from "../core/storm/surface";
import type { TerrainMsg } from "../core/terrain/roughness";
import { CITY } from "./city";
import { enginePiece, HeavyDebris } from "./heavyDebris";
import type { TownHit } from "./structureWorld";
import { createBlocks } from "../core/blocks/damage";
import type { BlockBuilding } from "../core/blocks/types";
import { applyBlockState, blockCopies } from "./blockColliders";
import type { BlockTownState } from "./blockColliders";
import { FIRST_BLOCK } from "./changes";
import { townCopy } from "./townColliders";
import { TownHome } from "./towns/home";
import { HomeGrid } from "./towns/homeGrid";
import type { WholeTown } from "./towns/whole";
import type { TownState } from "./townColliders";
import type { ParkedTown } from "./vehicles";

/** A new heavy piece, as the sim sends it. */
export interface HeavyTake {
  /** The sim's key for it (in take order). */
  key: number;
  label: string;
  /** Box: length, width, thickness (m); mass (kg). */
  dims: [number, number, number];
  mass: number;
  pos: Vec3;
  q: [number, number, number, number];
  vel: Vec3;
  /** rad/s, if it starts spinning (a wall tipping over). */
  angVel?: Vec3;
  /** Number of the building it came from (−1: none). */
  source: number;
  time: number;
  /** Small goods each object holds (kg, Spec 14 v1.4): spilled on a hard impact. */
  goods?: number;
  /** A tree or snapped top (Spec 15 v1.2): its boxes, plates and hinge. */
  tree?: TreeBody;
  /** The wind presses on all its faces (Spec 22 v1.7: a mobile home, a spire). */
  bulky?: true;
  /** What it is, where not a box (Spec 25: a loose grain bin). */
  shape?: RigidShape;
}

/** One debris step, from the sim to the engine. */
export interface HeavyStep {
  n: number;
  tornado: TornadoState;
  terrain: TerrainMsg;
  time: number;
  takes: HeavyTake[];
  /** Houses whose state changed since last sent. */
  town: TownState[];
  /** Typed buildings likewise (Spec 22). */
  blocks?: BlockTownState[];
  /** Pieces (keys) to let go of: a mobile home that broke up. */
  drops?: number[];
  /** Tiles of a generated town that joined since the last step (i, j), in order (Spec 24): the engine lays them out itself. */
  joins?: [number, number][];
  /** Those the storm has left behind since, by their place in that order. */
  left?: number[];
}

/** Piece states in a result: moving (or still awake), resting (asleep), retired, lost. */
/** …and swept: carried off with a swept slab it lay on (Spec 04 v2.3). */
export const HEAVY_STATE = { moving: 0, resting: 1, retired: 2, lost: 3, swept: 4 } as const;
/** Floats per piece in `poses`: key, x, y, z, qx, qy, qz, qw, vx, vy, vz, state. */
export const HEAVY_STRIDE = 12;

/** Floats per vehicle in `vehicles`: index, x, y, z, qx, qy, qz, qw, on its way (1) or at rest (0), and, the
 *  step it sets off in, the wind on it (mph; 0: something hit it), else −1. */
export const VEHICLE_POSE = 10;
/** Floats per hit in `dents`: vehicle, side, energy (J), width (m), where along the side. */
export const VEHICLE_DENT = 5;

export interface HeavyResult {
  n: number;
  /** Vehicles that moved, came to rest or set off this step (Spec 23), VEHICLE_POSE floats each. */
  vehicles?: Float32Array;
  /** Pieces whose pose or state changed this step, HEAVY_STRIDE floats each. */
  poses: Float32Array;
  /** Hits on vehicles that leave a dent (Spec 23 v1.2), VEHICLE_DENT floats each. */
  dents?: Float32Array;
  hits: TownHit[];
  /** Pieces (keys) that spilled their goods this step (Spec 14 v1.4), in order. */
  spills: number[];
  /** Trees (keys) torn off their hinges this step (Spec 04 v3.9). */
  torn: number[];
  /** Trees (keys) that went over the other way, and their new hinges (Spec 15 decision 33). */
  turned?: [number, NonNullable<TreeBody["hinge"]>][];
  /** Wall time of the step (ms; not part of the results). */
  ms: number;
}

export class HeavyEngine {
  /** The roughness field as last received (Spec 17). */
  private readonly terrains = new TerrainCache();
  private readonly surfaces = new SurfaceCache();
  readonly debris: HeavyDebris;
  private readonly copies: Building[];
  private readonly grid = new Map<number, Building[]>();
  /** The engine's pieces by their keys, each with the state last sent (−1: none yet). */
  private readonly stubs = new Map<number, { p: Piece; sent: number }>();

  private readonly blocks: BlockBuilding[];

  /** Vehicles last sent as at rest. */
  private readonly atRest = new Set<number>();
  /** A generated town's homes by place, and where each joined tile's are in the list. */
  private readonly homes: HomeGrid | null = null;
  private readonly tiles: [number, number][] = [];
  /** How many of its homes it has looked at to put them away. */
  private looked = 0;

  /** `whole`: a generated town, whose tiles join as the steps say (Spec 24); it begins empty. */
  constructor(buildings: readonly Building[], dt: number, blocks: readonly BlockBuilding[] = [], vehicles: ParkedTown | null = null, private readonly whole: WholeTown | null = null) {
    // (Its typed buildings come with their tiles, whichever have joined by now.)
    this.blocks = whole ? [] : blockCopies(blocks);
    if (whole) {
      this.homes = new HomeGrid(whole);
      this.copies = this.homes.buildings;
      this.debris = new HeavyDebris(this.copies, this.homes.near, dt, this.blocks, { specs: [], paving: whole });
      this.debris.missed = () => this.homes!.missed;
      return;
    }
    // The engine's own copies, as each house stands (updated by the sim's town states).
    this.copies = buildings.map((b) => townCopy(b, { index: 0, detail: false, sweep: false, shift: null, panels: b.panels.map(() => false), panes: b.panes.map(() => false), garage: false, decks: b.sections.map(() => false), bays: b.bays.map(() => false) }));
    for (const c of this.copies) {
      c.rev = 0;
      const r = Math.hypot(c.width, c.depth) / 2 + 3;
      for (let i = Math.floor((c.x - r) / CITY.cell); i <= Math.floor((c.x + r) / CITY.cell); i++)
        for (let j = Math.floor((c.z - r) / CITY.cell); j <= Math.floor((c.z + r) / CITY.cell); j++) {
          const k = cellKey(i, j);
          const list = this.grid.get(k);
          if (list) list.push(c);
          else this.grid.set(k, [c]);
        }
    }
    this.debris = new HeavyDebris(this.copies, (x, z) => this.grid.get(cellKey(Math.floor(x / CITY.cell), Math.floor(z / CITY.cell))) ?? NONE, dt, this.blocks, vehicles);
  }

  private join(i: number, j: number): void {
    const t = this.whole!.tile(i, j);
    const homes = t.homes.map((h) => new TownHome(h, this.whole!.plan.number));
    const from = this.copies.length;
    this.homes!.join(i, j, homes);
    this.tiles.push([from, this.copies.length]);
    const first = this.blocks.length;
    const typed = createBlocks(t.blocks);
    this.blocks.push(...typed);
    this.debris.join(homes, from, typed, first, t.cars);
  }

  /** A generated town's homes whose parts were asked for a while ago are folded up again, but for those that stand in the physics world: a share of all
   *  in each step. (Each change of a home the storm tears at opens its copy, and only a tenth of those have a heavy piece near them.) */
  private putAway(): void {
    if (!this.whole) return;
    const { copies } = this;
    for (let k = Math.ceil(copies.length / HEAVY.putAway); k > 0; k--) {
      const i = this.looked++ % copies.length;
      if (!this.debris.stands(i)) (copies[i] as TownHome).idle();
    }
  }

  step(msg: HeavyStep): HeavyResult {
    const t0 = performance.now();
    for (const [i, j] of msg.joins ?? []) this.join(i, j);
    for (const k of msg.left ?? []) for (let i = this.tiles[k]![0]; i < this.tiles[k]![1]; i++) (this.copies[i] as TownHome).fold();
    const swept: number[] = [];
    for (const st of msg.town) {
      const c = this.copies[st.index]!;
      const was = !!c.sweep.failed;
      const { slide } = c;
      townCopy(c, st, c);
      // Its slide goes by the engine's own steps from when it learned of it (Spec 04 v3.9).
      if (st.slide) {
        c.slide = slide ?? { ...st.slide, wait: 0 };
        c.shift = slideAt(c.slide, c.slide.steps, this.debris.dt);
        if (!slide) this.debris.slides(c);
      }
      c.rev++;
      if (!was && c.sweep.failed) swept.push(st.index);
    }
    for (const st of msg.blocks ?? []) applyBlockState(this.blocks[st.index]!, st);
    for (const key of msg.drops ?? []) {
      const had = this.stubs.get(key);
      if (!had) continue;
      this.debris.drop(had.p);
      this.stubs.delete(key);
    }
    for (const t of msg.takes) {
      const p = stub(t);
      this.stubs.set(t.key, { p, sent: -1 });
      this.debris.take(p, t.source < 0 ? NOBODY : (this.copies[t.source] ?? this.blocks[t.source - FIRST_BLOCK]!), t.time);
    }
    // Swept this step: what lies on its slab goes with it, its own pieces that failed in this
    // same step included (the sweep's own debris is all light: Spec 04 v2.3).
    for (const i of swept) this.debris.sweep(i);
    this.debris.step(this.surfaces.resolve(msg.tornado), this.terrains.resolve(msg.terrain), msg.time);
    const out = new Float32Array(this.stubs.size * HEAVY_STRIDE);
    let n = 0;
    for (const [key, had] of this.stubs) {
      const p = had.p;
      const state = p.settleNow ? (p.swept ? HEAVY_STATE.swept : p.hidden ? HEAVY_STATE.lost : HEAVY_STATE.retired) : p.resting ? HEAVY_STATE.resting : HEAVY_STATE.moving;
      // A resting piece doesn't move: sent once, as it comes to rest.
      if (state === HEAVY_STATE.resting && had.sent === HEAVY_STATE.resting) continue;
      had.sent = state;
      out[n] = key;
      out[n + 1] = p.pos.x;
      out[n + 2] = p.pos.y;
      out[n + 3] = p.pos.z;
      out[n + 4] = p.q[0];
      out[n + 5] = p.q[1];
      out[n + 6] = p.q[2];
      out[n + 7] = p.q[3];
      out[n + 8] = p.vel.x;
      out[n + 9] = p.vel.y;
      out[n + 10] = p.vel.z;
      out[n + 11] = state;
      n += HEAVY_STRIDE;
      if (state >= HEAVY_STATE.retired) this.stubs.delete(key);
    }
    this.putAway();
    const vehicles = this.debris.parked ? this.vehicles() : null;
    const dents = this.debris.dents.length ? new Float32Array(this.debris.dents.splice(0)) : null;
    const hits = this.debris.hits.splice(0);
    const spills = this.debris.spills.splice(0).map((p) => p.id);
    const torn = this.debris.torn.splice(0).map((p) => p.id);
    const turned = this.debris.turned.splice(0).map((p): [number, NonNullable<TreeBody["hinge"]>] => [p.id, p.tree!.hinge!]);
    return { n: msg.n, poses: n === out.length ? out : out.slice(0, n), ...(vehicles && { vehicles }), ...(dents && { dents }), hits, spills, torn, ...(turned.length && { turned }), ms: performance.now() - t0 };
  }

  /** This step's vehicles, or null when none did anything. */
  private vehicles(): Float32Array | null {
    const D = this.debris;
    const winds = new Map(D.started.splice(0).map(({ i, mph }) => [i, mph]));
    const out: number[] = [];
    for (const { i, p } of D.vehiclesNow()) {
      const rest = p.resting;
      if (rest && this.atRest.has(i)) continue;
      if (rest) this.atRest.add(i);
      else this.atRest.delete(i);
      out.push(i, p.pos.x, p.pos.y, p.pos.z, p.q[0], p.q[1], p.q[2], p.q[3], rest ? 0 : 1, winds.get(i) ?? -1);
    }
    return out.length ? new Float32Array(out) : null;
  }

  dispose(): void {
    this.debris.dispose();
  }
}

/** A grid cell as one number (it is asked for by every body, every step). */
const cellKey = (i: number, j: number): number => (i + 32768) * 65536 + (j + 32768);
const NONE: readonly Building[] = [];
const NOBODY = { id: -1, x: 0, z: 0 } as Building;

/** The engine's stand-in for a sim piece: what the heavy-debris world reads and writes. */
function stub(t: HeavyTake): Piece {
  const def = { label: t.label, dims: t.dims, mass: t.mass, ...(t.bulky ? { bulky: true } : {}), ...(t.shape ? { shape: t.shape } : {}) } as unknown as DebrisKindDef;
  return enginePiece({
    id: t.key,
    kind: "wallPanel",
    def,
    pos: { ...t.pos },
    vel: { ...t.vel },
    ...(t.angVel ? { angVel: { ...t.angVel } } : {}),
    q: [...t.q] as [number, number, number, number],
    ...(t.goods ? { goods: t.goods } : {}),
    ...(t.tree ? { tree: t.tree } : {}),
    spin: 1,
    resting: false,
    snagged: false,
    snagDir: null,
    bornAt: t.time,
    restedAt: Infinity,
    represents: 1,
    color: 0,
    sourceId: -1,
    maxWindMet: 0,
    liftOn: true,
    liftRoll: 0,
    gust: { x: 0, y: 0, z: 0 },
    rigid: true,
  });
}
