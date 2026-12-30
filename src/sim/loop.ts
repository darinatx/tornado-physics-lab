/**
 * Fixed-timestep simulation loop (Spec 08).
 */
import { DAMAGE_STEP_INTERVAL } from "../config/buildings";
import { SIM_DEFAULTS } from "../config/sim";
import { lifecycle, lifetime } from "../core/wind/lifecycle";
import type { Vec2 } from "../core/math/vec";
import type { TornadoState } from "../core/wind/types";
import { headingDir, pathSpan } from "../core/storm/path";
import { driftTotal, driftVelocity, stormLife } from "../core/storm/steering";
import { growthSimple, LCS } from "../core/storm/lifecycle";
import { PRESETS as STORM_PRESETS } from "../core/storm/structure";
import { stormAt } from "../core/storm/state";
import { buildSurfaceGrid, groundCold, makeStormSurface, SurfaceSender, type GroundCold, type SurfaceGrid } from "../core/storm/surface";
import { STORM_ALOFT, STORM_SURFACE } from "../config/storm";
import { STORM_MOTION } from "../core/storm/structure";
import type { AloftStorm } from "../core/storm/aloft";
import { coreUpdraft, twoCellBlend, updraftDepthFor } from "../core/wind/windField";
import { stormFrameAngle, worldToStormKm } from "./stormFrame";
import { createRng } from "./rng";
import { orbitRate, seedSubvortices, subvortexState, vortexCount, widthSwirl } from "../core/wind/subvortex";

/** The suction vortices' own RNG stream (Spec 01 v3.0): seed ^ this. */
const SUBVORTEX_STREAM = 0x5b7e1d29;
import { createWorld } from "./world";
import { DebrisField } from "../core/debris/field";
import type { PastStep } from "../core/debris/field";
import { VEHICLE_MOTION, VEHICLES } from "../config/vehicles";
import { POLES } from "../config/poles";
import { bodyMass, fallenBody, topBody } from "../core/trees/debris";
import type { TreeBody } from "../core/trees/debris";
import { shedPole } from "./poleDebris";
import { ALOFT, DEBRIS, DEBRIS_COLORS, DEBRIS_KINDS, HEAVY } from "../config/debris";
import type { World } from "./world";
import { defaultParams } from "./types";
import type { SimConfig, SimFrame, SimSnapshot, TornadoParams } from "./types";
import { DETAIL } from "../config/structure";
import { buildFraming } from "../core/structure/framing";
import { removedOnEntry } from "../core/structure/survey";
import { DetailView } from "./detailBackend";
import type { DetailBackend } from "./detailBackend";
import { TREE_POSE_STRIDE, ZoneSelector } from "./detailZone";
import type { DetailResult, DetailTree } from "./detailZone";
import { DetailStandIns } from "./detailStandIns";
import type { HeavyDebris } from "./heavyDebris";
import { createLocalHeavy, LagBlocks, lagFloors, LagShifts, LagSweeps } from "./heavyBackend";
import type { HeavyBackend } from "./heavyBackend";
import { HEAVY_STATE, HEAVY_STRIDE, VEHICLE_DENT, VEHICLE_POSE } from "./heavyEngine";
import { shedTreeDebris } from "./treeDebris";
import type { TreeRoute } from "./treeDebris";
import type { HeavyResult, HeavyTake } from "./heavyEngine";
import type { Piece } from "../core/debris/piece";
import type { HandOff, OpenedBox, TownHit } from "./structureWorld";
import { slideLead, stepSlide } from "../core/damage/slide";
import type { Building } from "../core/damage/types";
import { failedHouseKeys, surfaceAt, toLocal } from "../core/impact/envelope";
import type { PlaneId } from "../core/impact/envelope";
import { resolveImpact } from "../core/impact/impact";
import { townState } from "./townColliders";
import { tunnelState } from "./tunnelFlow";
import { pressureAt } from "../core/wind/pressure";
import { blockSurfaceAt, failedPartKeys, resolveBlockImpact } from "../core/blocks/contact";
import { isRound } from "../core/blocks/round";
import type { BlockBuilding } from "../core/blocks/types";
import { LooseBins } from "./looseBins";
import { blockTownState } from "./blockColliders";
import type { BlockTownState } from "./blockColliders";
import { FIRST_BLOCK } from "./changes";
import type { TownState } from "./townColliders";
import { TERRAIN } from "../config/terrain";
import { TerrainSender } from "../core/terrain/roughness";
import type { GroundCover, Terrain } from "../core/terrain/roughness";
import type { TerrainClass } from "../core/wind/types";
import { TownRoughness } from "./terrain";
import { coverOf } from "./mixedTown";
import type { TownId } from "./mixedTown";
import { TilesComing } from "./towns/coming";
import type { Laying } from "./towns/laying";
import type { GeneratedId, TownPlace } from "./towns/townId";
import { TownWindow } from "./towns/window";
import { isGenerated } from "./towns/townId";
import { wholeTown } from "./towns/whole";
import { GroundTrack } from "./groundTrack";
import { TRACK } from "../config/terrain";

export interface Sim {
  /** Profiling only: the heavy-debris world, if made. */
  _heavy?: () => HeavyDebris | null;
  /** Advance by real elapsed seconds (clamped, then scaled by the time scale). */
  advance(realDtSeconds: number): SimFrame;
  /** Queue parameter changes; they apply at the start of the next step. */
  setParams(p: Partial<TornadoParams>): void;
  setTimeScale(k: number): void;
  /** Restart the run (new start position, time 0). Applies any queued params first. `middle`: where the path's middle lies from now on, in the
   *  world's coordinates (Spec 24, TOWN-27); null: where the town's own path runs, as for a new town. */
  reset(seed?: number, town?: TownId, middle?: Vec2 | null): void;
  /** Which town stands there (Spec 05 v1.1). */
  readonly town: TownId;
  /** A generated town's name and how many live there (Spec 24). */
  readonly place: TownPlace | null;
  /** End the run (Spec 08 v1.9): no further physics steps until reset; the last snapshot stays. */
  stop(): void;
  readonly stopped: boolean;
  /** Physics step (s) and the current run's seed. */
  readonly dt: number;
  readonly seed: number;
  readonly time: number;
  readonly params: Readonly<TornadoParams>;
  readonly snapshot: SimSnapshot;
  readonly timeScale: number;
  /** The sim's seeded RNG. Nothing else may use Math.random. */
  readonly rng: () => number;
  /** The neighborhood and its damage state (read-only for callers). */
  readonly world: Pick<World, "buildings" | "buildingAt" | "near" | "trees" | "blocks" | "blockAt" | "poles" | "vehicles" | "changes" | "touch" | "path" | "closestEdge" | "drainPeaks" | "tiles" | "altered" | "missed">;
  /** Detailed houses' member poses (Spec 09 slice B; read-only for callers). */
  readonly detail: DetailView;
  /** Detail physics is holding the sim back (it may not run more than 0.25 s ahead). */
  readonly detailLagging: boolean;
  /** The spot whose houses get member-level detail (null = none). Applies at the next step. */
  setDetailFocus(p: { x: number; z: number } | null): void;
  readonly detailFocus: { x: number; z: number } | null;
  /** Radius around the spot that holds its detail houses (m), for drawing it. */
  readonly detailSpotRadius: number;
  /** Detail physics cost per step (ms, smoothed), for display. */
  readonly detailStepMs: number;
  /** Stop its engines (workers): the sim can't be used afterwards. */
  dispose(): void;
  /** Add a read-only observer (Spec 13); returns its removal. Observers survive a reset. */
  observe(t: import("./types").SimTaps): () => void;
  /** Debris pool (read-only for callers). */
  readonly debris: Pick<
    DebrisField,
    "pieces" | "stats" | "cap" | "settled" | "settledDropped" | "settledVersion" | "settledHidden" | "massSpawned" | "massLofted" | "massSkipped" | "massSwept" | "massLeftMap" | "massBySource" | "aloft" | "massAloft" | "massReturned" | "massOffMapAloft" | "massUntracked"
    | "massLight" | "massLightSpawned" | "massLightLofted" | "massLightRested" | "massLightOffMap" | "massLightUntracked"
  >;
  /** Spec 04 v3.0: bumped each time the aloft pool steps (the mirror sends it then). */
  readonly aloftVersion: number;
}

export { headingDir };

export function createSim(
  config: Partial<SimConfig> = {},
  seed: number = SIM_DEFAULTS.seed,
  initial: Partial<TornadoParams> = {},
  /** Detail zone engine (Spec 09 slice B); none = component model everywhere. */
  makeDetail?: (seed: number, buildings: readonly import("../core/damage/types").Building[], town: TownId, blocks: readonly BlockBuilding[]) => DetailBackend,
): Sim {
  const dt = config.dt ?? SIM_DEFAULTS.dt;
  const maxFrameDt = config.maxFrameDt ?? SIM_DEFAULTS.maxFrameDt;
  const withBuildings = config.buildings ?? true;
  let town: TownId = config.town ?? "houses";
  /** Where the path's middle was put; null: it lies where the town's own does. */
  let middle: Vec2 | null = null;
  /** The town and its debris, made at reset. */
  let world!: World;
  let debris!: DebrisField;
  /** The roughness field (Spec 17), built on first use when the terrain is "auto". */
  let roughness: TownRoughness | null = null;
  /** The same for a generated town: a window that goes with the storm (Spec 24). */
  let roughWindow: TownWindow | null = null;
  /** How far it has read the log of what changed in town (Spec 08 v1.25). */
  let roughRead = 0;
  /** Ground damage tracks (Spec 19), made at reset. */
  let track!: GroundTrack;
  const trackEvery = Math.max(1, Math.round(TRACK.updateInterval / dt));
  const heavyTerrain = new TerrainSender();
  const detailTerrain = new TerrainSender();
  const heavySurface = new SurfaceSender();
  const detailSurface = new SurfaceSender();
  const roughnessEvery = Math.max(1, Math.round(TERRAIN.updateInterval / dt));
  function terrainNow(s?: TornadoState): Terrain {
    if (config.terrainAt) return config.terrainAt(stepCount * dt);
    if (params.terrain !== "auto") return params.terrain;
    if (!withBuildings) return "open";
    const whole = wholeNow();
    if (whole) {
      if (!roughWindow) {
        roughRead = world.changes.end;
        roughWindow = new TownWindow(whole, world, config.fetch);
        roughWindow.follow(s ?? curr.tornado, track);
      } else if (s && (changedSettings || stepCount % DAMAGE_STEP_INTERVAL === 0)) roughWindow.follow(s, track);
      return roughWindow.field;
    }
    if (!roughness) {
      roughRead = world.changes.end;
      roughness = new TownRoughness(config.cover ?? (config.houses ? { base: "farmland", rects: [] } : isGenerated(town) ? wholeTown(town).cover : coverOf(town, currentSeed, world.paving)), world.buildings, world.trees?.specs, world.blocks);
    }
    return roughness.field;
  }
  /** The ground cover to draw (Spec 17): the setting's, memoized so it changes only with it. */
  let coverMemo: { key: string; cover: GroundCover } | null = null;
  function coverNow(): GroundCover {
    const key = `${config.terrainAt || params.terrain === "auto" ? "auto" : params.terrain}`;
    if (coverMemo?.key !== key) {
      const base: GroundCover = config.cover ?? (config.houses ? { base: "farmland", rects: [] } : isGenerated(town) ? wholeTown(town).cover : coverOf(town, currentSeed, world.paving));
      const kind = ({ open: "farmland", suburban: "lawn", urban: "pavement" } as const)[key as TerrainClass];
      coverMemo = { key, cover: key === "auto" ? base : { base: kind, rects: [], ...(base.bounds ? { bounds: base.bounds } : {}) } };
    }
    return coverMemo.cover;
  }
  /**
   * Heavy pieces as rigid bodies (Spec 04 v2.0), in the heavy-debris engine beside the sim (a
   * worker in the app, Spec 04 v2.1), made when the first one is. Its results are applied
   * HEAVY.lagSteps debris steps after their step, whatever its timing.
   */
  let heavy: HeavyBackend | null = null;
  const heavyDt = dt * DEBRIS.stepInterval;
  let heavyN = 0;
  let heavyKey = 0;
  const heavyPieces = new Map<number, Piece>();
  let heavyTakes: HeavyTake[] = [];
  /** Bodies the engine is to let go of (Spec 22 v1.7). */
  let heavyDrops: number[] = [];
  let heavyResults: HeavyResult[] = [];
  /** Each house's state version as last sent to the engine. */
  let heavySent: number[] = [];
  /** Swept slabs the engine hasn't caught up with (Spec 04 v2.3), and houses sent as swept. */
  const lagSweeps = new LagSweeps();
  /** The same for two-story homes' upper floors that came down (Spec 22). */
  const floorsDown = lagFloors();
  /** The same for typed buildings' parts that failed (Spec 22 v1.3). */
  const lagBlocks = new LagBlocks();
  /** Mobile homes' slides the engine hasn't caught up with (Spec 22 v1.7). */
  const lagShifts = new LagShifts();
  /** Houses sliding off their foundations (Spec 04 v3.9), and the heavy pieces torn off them that go
   *  along until the engine's first pose of them arrives, by their keys. */
  const sliding = new Set<Building>();
  /** Grain bins on their way (Spec 25). */
  const looseBins = new LooseBins();
  const torn = new Map<number, Building>();
  let heavySwept: boolean[] = [];
  /** A tree's body, or a pole's (Spec 23), moved: its pose for the view. */
  function moveStem(t: TreeBody, p: Piece): void {
    if (t.pole !== undefined) world.poles?.moveBody(t.pole, p.pos, p.q);
    else world.trees?.moveBody(t.tree, p.pos, p.q);
  }
  /** Start the heavy-debris engine: with the first heavy piece, or the wind that could move a vehicle (Spec 23). */
  function makeHeavy(): void {
    if (heavy) return;
    try {
      heavy = config.heavy ? config.heavy(currentSeed, world.buildings, heavyDt, town) : createLocalHeavy(world.buildings, heavyDt, world.blocks, world.vehicles, wholeNow());
    } catch (e) {
      throw new Error(`heavy debris needs Rapier: call initRapier() before running the sim (${(e as Error).message})`);
    }
    heavySent = world.buildings.map(() => 0);
    heavyTiles = [];
    heavyBlockSent = [];
    heavyRead = 0;
    heavyTerrain.reset();
    heavySurface.reset();
  }
  const attachHeavy = () => {
    debris.heavy = {
      take: (p, b, time) => {
        makeHeavy();
        const key = heavyKey++;
        heavyPieces.set(key, p);
        // Off a sliding house (Spec 04 v3.9): where the engine has the house now, at its speed.
        const pos = { ...p.pos };
        const vel = { ...p.vel };
        if (sliding.has(b)) {
          const lead = slideLead(b, HEAVY.lagSteps, heavyDt);
          pos.x += lead.x;
          pos.z += lead.z;
          if (b.moving) {
            vel.x += b.moving.x / b.moving.dt;
            vel.z += b.moving.z / b.moving.dt;
          }
          torn.set(key, b);
        }
        heavyTakes.push({ key, label: p.def.label, dims: [p.def.dims[0], p.def.dims[1], p.def.dims[2]], mass: p.def.mass, pos, q: [p.q[0], p.q[1], p.q[2], p.q[3]], vel, ...(p.angVel ? { angVel: { ...p.angVel } } : {}), source: indexById.get(b.id) ?? -1, time, ...(p.goods ? { goods: p.goods } : {}), ...(p.tree ? { tree: p.tree } : {}), ...(p.def.bulky ? { bulky: true } : {}), ...(p.def.shape ? { shape: p.def.shape } : {}) });
        p.resting = false;
        p.grounded = false;
      },
      drop: (p) => {
        for (const [key, q] of heavyPieces)
          if (q === p) {
            heavyPieces.delete(key);
            torn.delete(key);
            const i = heavyTakes.findIndex((t) => t.key === key);
            if (i >= 0) heavyTakes.splice(i, 1);
            else heavyDrops.push(key);
            return;
          }
      },
    };
  };

  /** Typed buildings (Spec 22) among those that changed whose state an engine doesn't have yet: `sent` holds the
   *  revision it has of each (0: as built). */
  function blockChanges(changed: readonly number[], sent: number[]): BlockTownState[] {
    const out: BlockTownState[] = [];
    for (const i of changed) {
      const j = i - FIRST_BLOCK;
      const b = world.blocks[j];
      if (!b || (sent[j] ?? 0) === b.rev) continue;
      sent[j] = b.rev;
      out.push(blockTownState(j, b));
    }
    return out;
  }
  let heavyBlockSent: number[] = [];
  let detailBlockSent: number[] = [];
  /** A generated town's tiles as the heavy engine knows them, in the order they joined: left behind? */
  let heavyTiles: boolean[] = [];
  /** Which of its tiles the storm needs (Spec 24); null in a hand-made town. */
  let coming: TilesComing | null = null;
  /** Another thread that lays out tiles, and for which town. */
  let laying: (Laying & { readonly town: GeneratedId }) | null = null;
  const wholeNow = () => (withBuildings && !config.houses && !config.world && isGenerated(town) ? wholeTown(town) : null);
  /** How far each engine has read the log of what changed in town (Spec 08 v1.25). */
  let heavyRead = 0;
  let detailRead = 0;
  let detailBlockRead = 0;

  /** One heavy-debris step: the houses changed since last sent, the new pieces. */
  function heavyStep(pre: SimSnapshot): void {
    if (!heavy) return;
    const town: TownState[] = [];
    const changed = world.changes.since(heavyRead);
    heavyRead = world.changes.end;
    for (const i of changed) {
      const b = world.buildings[i];
      if (!b) break; // (typed buildings follow the houses)
      // (Not each step of its slide: the engine moves it by itself.)
      const k = revKey(b) - (b.detail ? 0 : (b.slide?.steps ?? 0));
      if ((heavySent[i] ?? 0) !== k) {
        heavySent[i] = k;
        const st = townState(i, b);
        town.push(st);
        if (st.sweep && !heavySwept[i]) {
          heavySwept[i] = true;
          lagSweeps.sent(b, heavyN);
        }
      }
    }
    const blocks = blockChanges(changed, heavyBlockSent);
    const joins: [number, number][] = [];
    const left: number[] = [];
    world.tiles.forEach((t, k) => {
      if (k >= heavyTiles.length) joins.push([t.i, t.j]);
      if (t.left && !heavyTiles[k] && !config.keepTiles) left.push(k);
      heavyTiles[k] = t.left;
    });
    heavy.post({ ...(joins.length ? { joins } : {}), ...(left.length ? { left } : {}), n: heavyN++, tornado: heavySurface.pack(pre.tornado), terrain: heavyTerrain.pack(pre.terrain), time: pre.time, takes: heavyTakes, town, ...(blocks.length ? { blocks } : {}), ...(heavyDrops.length ? { drops: heavyDrops } : {}) });
    heavyTakes = [];
    heavyDrops = [];
  }

  /** One debris step of the houses sliding off their foundations (Spec 04 v3.9): each is now where it
   *  was at the end of the engine step whose results are applied next. */
  function slideHouses(time: number): void {
    for (const b of sliding) {
      world.touch(b);
      if (!stepSlide(b, heavyDt)) {
        endSlide(b, time);
        continue;
      }
      if (!b.moving) continue;
      b.rev++;
      debris.stepSlide(b);
      for (const [key, from] of torn) {
        const p = from === b && heavyPieces.get(key);
        if (!p) continue;
        p.pos.x += b.moving.x;
        p.pos.z += b.moving.z;
      }
    }
  }
  function endSlide(b: Building, time: number): void {
    sliding.delete(b);
    b.moving = null;
    world.touch(b);
    debris.endSlide(b, time);
  }

  /** Apply the heavy-debris results up to step `cutoff`, in step order. */
  function applyHeavy(cutoff: number): void {
    if (!heavy) return;
    const got = heavy.drain();
    if (config.timing) for (const r of got) config.timing.heavyEngine += r.ms;
    heavyResults.push(...got);
    let k = 0;
    while (k < heavyResults.length && heavyResults[k]!.n <= cutoff) k++;
    if (!k) return;
    for (const r of heavyResults.splice(0, k)) {
      // (Looked up first: a piece that spilled may also retire in this step.)
      const spilled = r.spills.map((key) => heavyPieces.get(key));
      // Torn off its hinge: it goes back to the heavy world loose, if it does (Spec 04 v3.9).
      for (const key of r.torn) {
        const p = heavyPieces.get(key);
        if (!p?.tree) continue;
        p.tree = { ...p.tree };
        delete p.tree.hinge;
      }
      // Gone over the other way (Spec 15 decision 33): so it does from there, if it goes back.
      for (const [key, hinge] of r.turned ?? []) {
        const p = heavyPieces.get(key);
        if (p?.tree?.hinge) p.tree = { ...p.tree, hinge };
      }
      const P = r.poses;
      for (let o = 0; o < P.length; o += HEAVY_STRIDE) {
        const p = heavyPieces.get(P[o]!);
        if (!p) continue;
        torn.delete(P[o]!);
        if (world.poles && !p.tree && world.poles.atWires(p.pos.y, P[o + 2]!, p.def.dims[1])) world.poles.pieceFlies(p.pos, { x: P[o + 1]!, y: P[o + 2]!, z: P[o + 3]! }, p.def.dims[1], p.def.mass, Math.hypot(P[o + 8]!, P[o + 9]!, P[o + 10]!), curr.time);
        p.pos.x = P[o + 1]!;
        p.pos.y = P[o + 2]!;
        p.pos.z = P[o + 3]!;
        p.q[0] = P[o + 4]!;
        p.q[1] = P[o + 5]!;
        p.q[2] = P[o + 6]!;
        p.q[3] = P[o + 7]!;
        p.vel.x = P[o + 8]!;
        p.vel.y = P[o + 9]!;
        p.vel.z = P[o + 10]!;
        lagShifts.carry(p, r.n);
        const st = P[o + 11]!;
        // A tree or top (Spec 15 v1.2): its pose for the view.
        if (p.tree) moveStem(p.tree, p);
        if (st === HEAVY_STATE.moving) {
          p.resting = false;
          p.restedAt = Infinity;
        } else if (st === HEAVY_STATE.resting) {
          p.resting = true;
          p.restedAt = curr.time;
        } else {
          // Retired: the debris field keeps it where it lies (or drops a lost one).
          p.rigid = false;
          p.resting = true;
          p.grounded = true;
          p.vel.x = p.vel.y = p.vel.z = 0;
          p.restedAt = curr.time;
          p.settleNow = true;
          if (st === HEAVY_STATE.lost) p.hidden = true;
          // Carried off with a swept slab: by the engine, or (retired before the engine learned
          // of the sweep) here (Spec 04 v2.3).
          if (st === HEAVY_STATE.swept) {
            p.hidden = true;
            p.swept = true;
            debris.massSwept += p.def.mass * p.represents;
          }
          heavyPieces.delete(P[o]!);
          // Retired before the engine learned its slab was swept: back to the wind (v2.4).
          const on = st === HEAVY_STATE.retired ? (lagSweeps.catches(p.pos, r.n) ?? floorsDown.catches(p.pos, r.n)) : null;
          // Or before it learned of a house now sliding at it (v3.9).
          const at = st === HEAVY_STATE.retired && sliding.size ? debris.slidingAt(p) : null;
          if (on || at) debris.retake(p, (on ?? at)!, curr.time);
          else if (st === HEAVY_STATE.retired && lagBlocks.size) {
            // Or on a part of a typed building or a house that has failed since (Spec 22 v1.3, Spec 04 v3.8).
            const parts = [...debris.blockParts(p, world.blocksNear?.(p.pos.x, p.pos.z) ?? []), ...debris.houseParts(p, world.near(p.pos.x, p.pos.z))];
            const gone = parts.find((q) => lagBlocks.catches(q.b.id, q.keys, r.n));
            if (gone) debris.retake(p, gone.b, curr.time);
          }
        }
      }
      // Vehicles (Spec 23): where the engine has them.
      const V = r.vehicles;
      if (V && world.vehicles)
        for (let o = 0; o < V.length; o += VEHICLE_POSE) {
          if (V[o + 9]! >= 0) world.vehicles.start(V[o]!, curr.time, V[o + 9]!);
          const [x, y, z] = world.vehicles.states[V[o]!]!.pos;
          const to = { x: V[o + 1]!, y: V[o + 2]!, z: V[o + 3]! };
          const speed = Math.hypot(to.x - x, to.y - y, to.z - z) / heavyDt;
          // (Not one that only creeps: its place comes every few steps.)
          if (speed > VEHICLE_MOTION.creepSpeed * VEHICLE_MOTION.checkEvery) {
            const { height, mass } = VEHICLES[world.vehicles.specs[V[o]!]!.kind];
            world.poles?.pieceFlies({ x, y, z }, to, height, mass, speed, curr.time);
          }
          world.vehicles.move(V[o]!, [V[o + 1]!, V[o + 2]!, V[o + 3]!], [V[o + 4]!, V[o + 5]!, V[o + 6]!, V[o + 7]!], V[o + 8]! > 0);
          debris.vehicleMoved(V[o]!, to, curr.time);
        }
      if (r.dents && world.vehicles) for (let o = 0; o < r.dents.length; o += VEHICLE_DENT) world.vehicles.dent(r.dents[o]!, r.dents[o + 1]!, r.dents[o + 2]!, r.dents[o + 3]!, r.dents[o + 4]!);
      // Storage pieces that spilled their goods (Spec 14 v1.4): the fines, here.
      for (const p of spilled) if (p?.goods) debris.spill(p, curr.time);
      // Its hits on houses, in a fixed order.
      const hits = r.hits.sort((a, b) => a.house - b.house || a.point.x - b.point.x || a.point.z - b.point.z || a.point.y - b.point.y || a.vn - b.vn);
      for (const h of hits) applyTownHit(h, "heavy");
      lagSweeps.applied(r.n);
      floorsDown.applied(r.n);
      lagBlocks.applied(r.n);
      lagShifts.applied(r.n);
    }
  }
  /** Building id → number (impacts on stand-ins name the house by id), and how many of each kind have one. */
  let indexById = new Map<number, number>();
  let numbered = { homes: 0, blocks: 0 };
  /** Every observer, through one fan-out (Spec 13: the record, a recorder, the tunnel). */
  /** The timing hook's clock (Spec 18): it stands still during what isn't the step's own work. */
  const clock = () => performance.now() - (config.timing?.aside ?? 0);
  const observers = new Set<import("./types").SimTaps>(config.taps ? [config.taps] : []);
  const taps: import("./types").SimTaps = {
    impact: (...a) => {
      for (const o of observers) o.impact?.(...a);
    },
    detailFailure: (...a) => {
      for (const o of observers) o.detailFailure?.(...a);
    },
    debrisStep: (...a) => {
      for (const o of observers) o.debrisStep?.(...a);
    },
    debrisGone: (...a) => {
      for (const o of observers) o.debrisGone?.(...a);
    },
    debrisAloft: (...a) => {
      for (const o of observers) o.debrisAloft?.(...a);
    },
    debrisLight: (...a) => {
      for (const o of observers) o.debrisLight?.(...a);
    },
    step: () => {
      for (const o of observers) o.step?.();
    },
    reset: () => {
      for (const o of observers) o.reset?.();
    },
  };
  const fixedZone = config.detailSet?.map((d) => d.index);
  const detailSet = new Map((config.detailSet ?? []).map((d) => [d.index, d] as const));

  let params: TornadoParams = { ...defaultParams(), ...initial };
  let pending: Partial<TornadoParams> | null = null;
  let currentSeed = seed;
  let rng = createRng(seed);
  let stepCount = 0;
  let headingDeg = params.heading;
  let center: Vec2 = { x: 0, z: 0 };
  /** Spec 11 v2.0 (SIM-15): on the storm's track, the mesocyclone's ground position and the
   *  tornado's offset from it (center = meso + offset). */
  const stormTrack = config.track === "storm" && !config.tunnel;
  let meso: Vec2 = { x: 0, z: 0 };
  let offset: Vec2 = { x: 0, z: 0 };
  /** Spec 11 v2.0: the storm's ground wind (rebuilt every STORM_SURFACE.rebuildS of sim time). */
  const stormWinds = !!config.stormWinds && !config.tunnel;
  /** Spec 01 v3.0: the suction vortices' seeded phases (their own stream, so no other draw moves)
   *  and their orbit, ∫Ω dt since the run began (rad). */
  const multiVortex = !!config.multiVortex && !config.tunnel;
  /** Spec 01 v4.2 (WIND-41): the app's own runs end as a rope. */
  const ropeEnding = !!config.ropeEnding;
  /** Spec 04 v3.0 (Spec 08 v1.15): lofted debris carried by the storm; off, it leaves as v2's. */
  const lofting = !!config.lofting && !config.tunnel;
  /** The aloft pool's step, in debris steps (0.1 s), and how many debris steps have run. */
  const aloftEvery = Math.max(1, Math.round(ALOFT.stepS / (dt * DEBRIS.stepInterval)));
  let debrisSteps = 0;
  let aloftVersion = 0;
  let subSeed = seedSubvortices(createRng(seed ^ SUBVORTEX_STREAM));
  let orbit = 0;
  const surfaceEvery = Math.max(1, Math.round(STORM_SURFACE.rebuildS / dt));
  let surface: SurfaceGrid | null = null;
  let groundColdNow: GroundCold | null = null;
  const coldEvery = Math.max(1, Math.round(STORM_SURFACE.coldRebuildS / dt));
  /** The storm frame now: its angle, the mesocyclone (world m) and the storm's state. */
  function stormFrameNow(t: number, vel: Vec2) {
    const life = stormLife(t, params);
    const g = growthSimple(LCS.torStart + t / 60, lifetime(params) / 60, life);
    const preset = STORM_PRESETS[params.stormType === "off" ? "Classic" : params.stormType];
    const d = headingDir(headingDeg);
    const sv = stormTrack ? stormVel() : Math.hypot(vel.x, vel.z) > 0.5 ? vel : d;
    const angle = stormFrameAngle(sv);
    const torKm = stormTrack ? worldToStormKm(offset.x, offset.z, angle) : undefined;
    const { st, pm } = stormAt(g, life, preset, params.cloudBase / 1000, params.rMax, torKm);
    let m = meso;
    if (!stormTrack) {
      // a straight track: the storm placed round the tornado as v1.x drew it (the tornado at torPos)
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const [e, n] = st.torPos;
      m = { x: center.x - (c * e + s * n) * 1000, z: center.z - (s * e - c * n) * 1000 };
    }
    return { st, angle, meso: m, g, pm };
  }

  /** Spec 11 v2.3: the storm and its tornado as the winds aloft need them, now. */
  /** The storm aloft at time t (Spec 11 v2.3), for the aloft pool; zb is the cloud base the debris
   *  step lofted at. */
  function aloftStorm(t: number, s: TornadoState, zb: number): AloftStorm {
    const f = stormFrameNow(t, s.velocity);
    const sv = stormVel();
    const on = params.stormType !== "off";
    return {
      mx: f.meso.x,
      mz: f.meso.z,
      c: Math.cos(f.angle),
      s: Math.sin(f.angle),
      vx: sv.x,
      vz: sv.z,
      k: Math.hypot(sv.x, sv.z) / Math.hypot(STORM_MOTION[0], STORM_MOTION[1]),
      meso: on ? STORM_ALOFT.mesoV * f.g.spin : 0,
      wu: on ? STORM_ALOFT.updraftW * f.g.updraft : 0,
      ru: STORM_ALOFT.updraftR * f.pm.towerScale,
      ue: f.st.sk.updraft[0] * 1000,
      un: f.st.sk.updraft[1] * 1000,
      te: f.st.sk.tilt[0],
      tn: f.st.sk.tilt[1],
      zb,
      tx: s.center.x,
      tz: s.center.z,
      tvx: s.velocity.x,
      tvz: s.velocity.z,
      rMax: s.rMax,
      wCore: coreUpdraft(s),
      b: twoCellBlend(s),
      // the rain (Spec 04 v3.3): the storm's low-level echo, as the cold pool samples it
      ...(on && groundColdNow ? { rain: groundColdNow } : {}),
    };
  }
  let acc = 0;
  let timeScale = 1;
  let stopped = false;
  let prev: SimSnapshot;
  let curr: SimSnapshot;
  let detail: DetailBackend | null = null;
  let zone = new ZoneSelector(config.detailHouses, fixedZone, config.detailPinned);
  const detailView = new DetailView();
  /** Detailed houses as town debris sees them (Spec 10 v0.7). */
  const standIns = new DetailStandIns();
  /** Detail pieces' hits on houses around the zone, waiting for their cutoff (in step order). */
  const townHits: { n: number; h: TownHit }[] = [];
  /** Detail boxes opened (Spec 14 v1.3), scattered as fines at the same cutoff as townHits. */
  const opened: { n: number; o: OpenedBox }[] = [];
  /** Far detail pieces handed to the town's debris field (Spec 09 v0.22), at the same cutoff. */
  const handed: { n: number; h: HandOff }[] = [];
  /** The sim step each detail step was posted at, and the last debris steps (the tornado as it
   *  was): a handed-off piece catches up through the debris steps since its detail step. */
  const postedAt = new Map<number, number>();
  const pastSteps: { step: number; s: PastStep }[] = [];
  /** Draws for those hits' fragility (perforation), deterministic in hit order. */
  let hitRng = createRng(seed ^ 0x2c1b3c6d);
  function applyTownHit(h: TownHit, path: "detail" | "heavy" = "detail"): void {
    const block = world.blocks[h.house - FIRST_BLOCK];
    if (block) {
      if (h.plane > 3 || h.vn <= 0) return;
      const m = { label: h.label, family: h.family, mass: h.mass, dims: h.dims };
      const q = resolveBlockImpact(block, blockSurfaceAt(block, h.plane, toLocal(block, h.point)), m, h.vn, hitRng).impact;
      if (q) block.impacts.push(q);
      return;
    }
    const house = world.buildings[h.house];
    // A detailed house in another physics group was hit through its stand-in there: resolve
    // it on the stand-in, which forwards it to the detail engine like the town's debris hits
    // (Spec 10 v0.11).
    const b = house?.detail ? house.standIn : house;
    if (!b || b.sweep.failed) return;
    const local = toLocal(b, h.point);
    const surface = surfaceAt(b, h.plane as PlaneId, local);
    const out = resolveImpact(b, surface, { label: h.label, family: h.family, mass: h.mass, dims: h.dims }, h.vn, hitRng, true, local);
    if (out) {
      b.impacts.push(out.impact);
      taps.impact?.(h.house, out.impact, path === "heavy" ? "debris" : "detail", null, stepCount * dt);
    }
  }
  let detailN = 0;
  /** Trees onto detailed houses (Spec 15 v1.5): queued for the next detail step, and their
   *  debris pieces by id while the engine has them. */
  let detailTrees: DetailTree[] = [];
  const detailTreePieces = new Map<number, Piece>();
  const treeRoute: TreeRoute | undefined = {
    index: (b) => (detail && b.detail ? indexById.get(b.id) : undefined),
    send: (t, p) => {
      detailTrees.push(t);
      detailTreePieces.set(t.id, p);
    },
  };
  /** Houses that left the zone and haven't frozen yet: their pieces still need steps. */
  const settling = new Set<number>();
  let lagging = false;
  let stepMs = 0;
  // No spot until the user picks one: the detail zone is opt-in (it slows the sim while its
  // houses are torn apart).
  let focus: { x: number; z: number } | null = null;
  let pendingFocus: { x: number; z: number } | null | undefined = undefined;
  /** Detail steps the sim may be ahead of the engine. */
  const maxLead = Math.round(DETAIL.maxLeadS / (dt * DETAIL.stepEvery));

  function detailStep(pre: SimSnapshot): void {
    if (!detail) return;
    if (pendingFocus !== undefined) {
      focus = pendingFocus;
      pendingFocus = undefined;
    }
    const ops = zone.update(pre.tornado, world.buildings, focus);
    // Nothing in the zone, nothing settling and nothing changing: don't make the sim wait on an
    // empty step. (Houses that left keep getting steps until they freeze, Spec 09 v0.15: before,
    // the last ones to leave were never stepped again, their pieces hanging wherever they were.)
    if (!ops.enter.length && !ops.exit.length && zone.active.size === 0 && settling.size === 0) return;
    const town = townChanges();
    const enter = ops.enter.map((i) => {
      const b = world.buildings[i]!;
      // (It enters where it stood: Spec 09. A slide under way ends.)
      if (sliding.has(b)) endSlide(b, pre.time);
      b.slide = null;
      b.detail = true;
      b.rev++;
      const framing = buildFraming(b);
      detailView.add(i, b, framing);
      standIns.add(i, b, framing);
      world.touch(b);
      const set = detailSet.get(i);
      // A stripped house (the wind tunnel's donors) enters with every member removed.
      const gone = set?.stripped ? framing.members.map(() => true) : removedOnEntry(b, framing);
      return { index: i, removed: gone.flatMap((g, id) => (g ? [id] : [])), ...(set?.group !== undefined ? { group: set.group } : {}) };
    });
    for (const i of ops.exit) settling.add(i);
    // Sent: these states are now what the engine has.
    for (const st of town) sentRev.set(st.index, revKey(world.buildings[st.index]!));
    // The town's debris hits on detailed houses since the last step (Spec 10 slice B).
    const debrisHits = standIns.forward.splice(0).map(({ index, impact: q }) => ({ index, surface: q.surface, component: q.index, face: q.face, broke: q.broke, perforated: q.perforated, force: q.force, ...(q.coverTorn ? { coverTorn: true } : {}), ...(q.sidingTorn ? { sidingTorn: true } : {}), ...(q.at ? { at: q.at } : {}) }));
    const launches = config.inject?.detail?.(pre.time);
    postedAt.set(detailN, stepCount);
    postedAt.delete(detailN - 4 * maxLead - 8);
    const trees = detailTrees;
    detailTrees = [];
    const blocks = blockChanges(world.changes.since(detailBlockRead), detailBlockSent);
    detailBlockRead = world.changes.end;
    detail.post({ ...(blocks.length ? { blocks } : {}), n: detailN++, tornado: detailSurface.pack(pre.tornado), terrain: detailTerrain.pack(pre.terrain), enter, exit: ops.exit, town, debrisHits, ...(launches?.length ? { launches } : {}), ...(trees.length ? { trees } : {}), ...(config.inspect?.length ? { inspect: config.inspect } : {}) });
  }

  /**
   * Houses whose state the engine doesn't have yet (Spec 10 v0.9): every house in town (pieces
   * can fly far), sent again whenever its damage changes; a detailed house as its stand-in.
   * Deterministic: decided from the sim's state at this step, posted in step order.
   */
  const sentRev = new Map<number, number>();
  /** A house's state version: its revision, or (detailed) minus its stand-in's revision. */
  const revKey = (b: Building) => (b.detail && b.standIn ? -1 - b.standIn.rev : b.rev);
  function townChanges(): TownState[] {
    if (!focus) return []; // (what changes meanwhile stays unread)
    const changed = sentRev.size ? world.changes.since(detailRead) : world.buildings.keys();
    detailRead = world.changes.end;
    const out: TownState[] = [];
    for (const i of changed) {
      const b = world.buildings[i];
      if (!b) break; // (typed buildings follow the houses)
      if (sentRev.get(i) !== revKey(b)) out.push(townState(i, b));
    }
    return out;
  }

  /** Tree bodies in the detail engine (Spec 15 v1.5): their poses for the field and the view;
   *  laid where they lie once their house froze; sent to the heavy world if it had frozen. */
  function applyDetailTrees(r: DetailResult): void {
    const pose = (P: Float32Array, o: number): Piece | undefined => {
      const p = detailTreePieces.get(P[o]!);
      if (!p) return undefined;
      p.pos.x = P[o + 1]!;
      p.pos.y = P[o + 2]!;
      p.pos.z = P[o + 3]!;
      p.q[0] = P[o + 4]!;
      p.q[1] = P[o + 5]!;
      p.q[2] = P[o + 6]!;
      p.q[3] = P[o + 7]!;
      if (p.tree) moveStem(p.tree, p);
      return p;
    };
    for (let o = 0; o < r.trees.length; o += TREE_POSE_STRIDE) {
      const p = pose(r.trees, o);
      if (p) p.resting = false;
    }
    for (let o = 0; o < r.laid.length; o += TREE_POSE_STRIDE) {
      const p = pose(r.laid, o);
      if (!p) continue;
      detailTreePieces.delete(r.laid[o]!);
      p.rigid = false;
      p.resting = true;
      p.grounded = true;
      p.vel.x = p.vel.y = p.vel.z = 0;
      p.restedAt = curr.time;
      p.settleNow = true;
    }
    // Thrown beyond their house's reach (or to a frozen house): the heavy world takes them on.
    for (const t of r.back) {
      const p = detailTreePieces.get(t.id);
      if (!p) continue;
      detailTreePieces.delete(t.id);
      p.pos = { ...t.pos };
      p.q = [t.q[0], t.q[1], t.q[2], t.q[3]];
      p.vel = { ...t.vel };
      p.angVel = { ...t.angVel };
      if (p.tree) moveStem(p.tree, p);
      debris.heavy?.take(p, { id: p.sourceId, x: p.pos.x, z: p.pos.z } as import("../core/damage/types").Building, curr.time);
    }
  }

  function applyDetail(): void {
    if (!detail) return;
    for (const r of detail.drain()) {
      if (config.timing) {
        config.timing.detailEngine += r.allMs ?? r.ms;
        config.timing.slowest += r.ms;
      }
      stepMs += (r.ms - stepMs) * 0.05;
      detailView.apply(r.poses, r.n);
      if (r.inspect) for (const x of r.inspect) detailView.inspected(x.house, x.loads, x.attached, r.n);
      standIns.record(r.n, r.poses);
      for (const h of r.townHits) townHits.push({ n: r.n, h });
      for (const o of r.opened) opened.push({ n: r.n, o });
      for (const h of r.handed) handed.push({ n: r.n, h });
      applyDetailTrees(r);
      for (let k = 0; k < r.dods.length; k += 2) world.setDod(world.buildings[r.dods[k]!]!, r.dods[k + 1]!);
      // The inspector's failure list: connection failures by type, in order.
      for (const f of r.failLog) {
        taps.detailFailure?.(f.house, f, curr.time);
        if (f.con !== undefined) detailView.failed(f.house, f.con, { time: curr.time, mph: f.mph, load: f.load });
        const b = world.buildings[f.house]!;
        world.touch(b);
        const list = (b.detailFailures ??= []);
        const g = list.find((x) => x.label === f.label);
        if (g) g.count++;
        else {
          // Glass breaks a whole pane at once (one failure for all its shards): count windows.
          const framing = detailView.houses.get(f.house)?.framing;
          const cons = framing ? framing.connections.filter((c) => c.label === f.label) : [];
          const panes = new Set(cons.map((c) => framing!.members[c.from]!.pane));
          const glass = cons.length > 0 && !panes.has(undefined);
          list.push({ label: f.label, count: 1, total: glass ? panes.size : cons.length, unit: glass ? "windows" : "connections", time: curr.time, load: f.load, capacity: f.capacity, mph: f.mph });
        }
      }
      for (const f of r.frozen) {
        settling.delete(f.index);
        detailView.froze(f.index);
      }
      for (const f of r.frozen)
        if (f.undamaged) {
          // Untouched: back to the component model, which draws it the same.
          world.buildings[f.index]!.detail = false;
          world.buildings[f.index]!.rev++;
          detailView.remove(f.index);
          standIns.remove(f.index, world.buildings[f.index]!);
          world.touch(world.buildings[f.index]!);
        }
    }
  }

  function startPosition(): Vec2 {
    if (config.start) return { x: config.start.x, z: config.start.z };
    // Center the full path on the origin so the whole lifecycle stays on the map.
    if (middle && stormTrack) {
      const span = pathSpan(headingDeg, params);
      return { x: middle.x - span.x / 2, z: middle.z - span.z / 2 };
    }
    const d = headingDir(headingDeg);
    const half = (lifetime(params) * params.translationSpeed) / 2;
    // (Over a small town: from the fields, however short its path is; Spec 24, TOWN-12.)
    const from = wholeNow()?.startOf(d, half);
    if (from) return from;
    if (stormTrack) {
      // the storm's track: its straight run plus the occlusion's left turn (Spec 11 v2.0)
      const drift = driftTotal(params, d, params.translationSpeed);
      return { x: -d.x * half - drift.x / 2, z: -d.z * half - drift.z / 2 };
    }
    return { x: -d.x * half, z: -d.z * half };
  }

  /** Spec 11 v2.0: rebuild the storm's ground-wind grid for the storm now (version: whole seconds). */
  function rebuildSurface(): void {
    if (params.stormType === "off") {
      surface = null;
      return;
    }
    const t = stepCount * dt;
    const d = headingDir(headingDeg);
    const sv = stormVel();
    const vel = stormTrack ? (() => { const dv = driftVelocity(t, params, d, params.translationSpeed); return { x: sv.x + dv.x, z: sv.z + dv.z }; })() : sv;
    const f = stormFrameNow(t, vel);
    if (!groundColdNow || stepCount % coldEvery === 0) groundColdNow = groundCold(f.st, t);
    // nearMax over 10·R_max (Spec 16 v1.13: the swath's bound), at the peak R_max: conservative
    surface = buildSurfaceGrid(f.st, t, Math.floor(t / STORM_SURFACE.rebuildS + 1e-9), (10 * params.rMax) / 1000, groundColdNow);
  }

  /** The storm's ground velocity (m/s): the Direction setting at the preset's speed. */
  function stormVel(): Vec2 {
    const d = headingDir(headingDeg);
    return { x: d.x * params.translationSpeed, z: d.z * params.translationSpeed };
  }

  const countsNow = () => ({
    damageVersion: world.version,
    damageHistogram: Object.freeze([...world.histogram]),
    destroyed: world.destroyed,
    debris: Object.freeze({ ...debris.stats }),
  });
  function makeSnapshot(): SimSnapshot {
    const t = stepCount * dt;
    const lc = lifecycle(t, params, ropeEnding);
    const d = headingDir(headingDeg);
    // On the storm's track the tornado moves with the storm plus the occlusion drift (Spec 11 v2.0).
    const sv = stormVel();
    const drift = stormTrack ? driftVelocity(t, params, d, params.translationSpeed) : { x: 0, z: 0 };
    const vel = stormTrack ? { x: sv.x + drift.x, z: sv.z + drift.z } : sv;
    // Spec 11 v2.0: the storm's ground wind, at the storm's position now
    let storm: TornadoState["storm"];
    if (stormWinds && surface && params.stormType !== "off") {
      const f = stormFrameNow(t, vel);
      storm = Object.freeze(makeStormSurface(surface, f.meso.x, f.meso.z, Math.cos(f.angle), Math.sin(f.angle)));
    }
    // Spec 01 v3.0: N from the peak swirl (the settings' V_peak at the mature R_max), m from now
    const sub = multiVortex
      ? subvortexState(
          { vMax: lc.vMax, rMax: lc.rMax, updraftMax: params.updraftMax, rotation: params.rotation, alpha: params.alpha, outerReach: params.outerReach },
          vortexCount(widthSwirl({ vMax: params.vPeak, rMax: params.rMax, updraftMax: params.updraftMax })),
          orbit,
          subSeed,
        )
      : undefined;
    const tornado = config.tunnel
      ? tunnelState(config.tunnel(t), params)
      : Object.freeze({
          ...(storm ? { storm } : {}),
          ...(sub ? { subvortices: Object.freeze(sub) } : {}),
          center: Object.freeze({ x: center.x, z: center.z }),
          velocity: Object.freeze(vel),
          vMax: lc.vMax,
          rMax: lc.rMax,
          alpha: params.alpha,
          outerReach: params.outerReach,
          inflowRatio: params.inflowRatio,
          inflowDepth: params.inflowLayer * lc.rMax,
          updraftMax: params.updraftMax,
          updraftDepth: updraftDepthFor(params.cloudBase),
          overshoot: params.overshoot,
          zPeak: params.zPeak,
          rotation: params.rotation,
        });
    return Object.freeze({
      time: t,
      step: stepCount,
      terrain: terrainNow(tornado),
      groundCover: coverNow(),
      groundTrack: track,
      cloudBase: params.cloudBase,
      phase: lc.phase,
      lifetime: lifetime(params),
      ...countsNow(),
      tornado,
      ...(stormTrack ? { storm: Object.freeze({ meso: Object.freeze({ ...meso }), vel: Object.freeze(sv), offset: Object.freeze({ ...offset }), life: stormLife(t, params) }) } : {}),
    });
  }

  /** Tiles of a generated town that the storm needs from now on join, and those it has left are put away (Spec 24). */
  function tilesNow(s: TornadoState, now = false): void {
    if (!coming) return;
    if (!config.stillMap) debris.followStorm(s.center.x, s.center.z);
    coming.step(s, terrainNow(), debris, now);
    for (; numbered.homes < world.buildings.length; numbered.homes++) {
      const b = world.buildings[numbered.homes]!;
      indexById.set(b.id, numbered.homes);
      // (Its inside pressure has followed the outside's until now.)
      if (!config.tunnel) b.deficitIn = pressureAt(b.x, b.z, s);
    }
    for (; numbered.blocks < world.blocks.length; numbered.blocks++) {
      const b = world.blocks[numbered.blocks]!;
      indexById.set(b.id, FIRST_BLOCK + numbered.blocks);
      if (!config.tunnel) b.deficitIn.fill(pressureAt(b.x, b.z, s));
    }
  }

  function applyPending(): void {
    if (!pending) return;
    changedSettings = true;
    const headingChanged = pending.heading !== undefined && pending.heading !== params.heading;
    params = { ...params, ...pending };
    if (headingChanged) headingDeg = params.heading;
    world.lookAgain();
    pending = null;
  }

  let changedSettings = false;
  function step(): void {
    changedSettings = false;
    applyPending();
    const d = headingDir(headingDeg);
    if (stormTrack) {
      // Spec 11 v2.0: the storm moves steadily; the tornado rides it, drifting rear-left in the
      // occlusion (no turn rate: the curve comes from the storm).
      const t0 = stepCount * dt;
      const dv = driftVelocity(t0, params, d, params.translationSpeed);
      meso = { x: meso.x + d.x * params.translationSpeed * dt, z: meso.z + d.z * params.translationSpeed * dt };
      offset = { x: offset.x + dv.x * dt, z: offset.z + dv.z * dt };
      center = { x: meso.x + offset.x, z: meso.z + offset.z };
    } else {
      center = {
        x: center.x + d.x * params.translationSpeed * dt,
        z: center.z + d.z * params.translationSpeed * dt,
      };
      headingDeg += params.turnRate * dt;
    }
    stepCount++;
    if (multiVortex) orbit += orbitRate(lifecycle(stepCount * dt, params, ropeEnding)) * dt;
    if (stormWinds && stepCount % surfaceEvery === 0) rebuildSurface();
    // Roughness follows the buildings as they fail, at fixed sim times (Spec 17).
    if (roughness && params.terrain === "auto" && stepCount % roughnessEvery === 0) {
      roughness.update(world.buildings, track, world.trees?.specs, world.trees?.states, world.changes.since(roughRead));
      roughRead = world.changes.end;
    }
    if (roughWindow && params.terrain === "auto" && stepCount % roughnessEvery === 0) {
      roughWindow.update(track, world.changes.since(roughRead));
      roughRead = world.changes.end;
    }
    prev = curr;
    const pre = makeSnapshot();
    const damageStep = stepCount % DAMAGE_STEP_INTERVAL === 0;
    if (coming && (damageStep || changedSettings)) {
      const had = world.tiles.length;
      tilesNow(pre.tornado, changedSettings);
      for (let t = laying?.take(); t; t = laying?.take()) {
        wholeNow()!.give(t.key, t.tile);
        roughWindow?.give(t.key, t.sums);
      }
      if (world.tiles.length === had && !coming.prepare(pre.tornado, laying?.ask)) roughWindow?.prepare(pre.tornado, laying?.ask);
    }
    // Ground damage tracks (Spec 19), at fixed sim times.
    if (stepCount % trackEvery === 0) track.update(trackEvery * dt, pre.tornado, pre.terrain, debris.pieces, stepCount * dt);
    // and, with suction vortices, round each one as it sweeps by (Spec 19 v1.1)
    else if (multiVortex) track.updateVortices(dt, pre.tornado, pre.terrain, stepCount * dt);
    const T = config.timing;
    let t0 = T ? clock() : 0;
    if (stepCount % DETAIL.stepEvery === 0) detailStep(pre);
    if (T) {
      const t1 = clock();
      T.detail += t1 - t0;
      t0 = t1;
    }
    if (damageStep) {
      const slid: BlockBuilding[] = [];
      debris.beginSpawns();
      world.update(dt * DAMAGE_STEP_INTERVAL, pre.tornado, pre.terrain, pre.time, (b, rec) => {
        if (heavy && rec.part === "floor") floorsDown.sent(b, heavyN);
        if (heavy) for (const key of failedHouseKeys(b, rec.part, rec.index)) lagBlocks.sent(b.id, key, heavyN);
        // Off its foundation (Spec 04 v3.9): it slides from now in the engine, and here as the
        // engine's results for each step arrive.
        if (rec.part === "anchorage" && b.slide) {
          b.slide.wait = HEAVY.lagSteps;
          sliding.add(b);
          debris.startSlide(b, rec.time);
        }
        debris.spawnFrom(b, rec);
      }, (b, rec) => {
        if (heavy) for (const key of failedPartKeys(b, rec.part, rec.index)) lagBlocks.sent(b.id, key, heavyN);
        if (rec.part === "slide") {
          debris.shiftBuilding(b, null, rec.time);
          if (heavy) lagShifts.slid(b, null, heavyN, heavyPieces.values());
          slid.push(b);
        }
        debris.spawnFromBlock(b, rec);
        if (rec.part === "roll" && isRound(b)) looseBins.add(b, debris.unitBody(b.id));
      });
      // (Not one that rolled over at once: nothing of it stands there.)
      for (const b of slid) if (b.rolledAt < 0) detailView.slid(b, detailN);
      // Trees after the houses (Spec 15), the same step and wind; what they shed and drop goes
      // to the debris field (v1.2).
      const stand = world.trees;
      if (stand) stand.update(pre.tornado, pre.terrain, pre.time, (h) => {
        shedTreeDebris(debris, stand, h, world.near, treeRoute, world.blocksNear);
        // Down onto a line's wires (Spec 23).
        if (world.poles && (h.event === "uprooted" || h.event === "snapped")) {
          const t = stand.specs[h.index]!;
          const st = stand.states[h.index]!;
          world.poles.treeFalls(t.x, t.z, st.fallDir, t.height, bodyMass(h.event === "snapped" ? topBody(h.index, t, st) : fallenBody(h.index, t, st)), pre.time + POLES.hang);
        }
      });
      const { poles } = world;
      if (poles) poles.update(pre.tornado, pre.terrain, pre.time, (b) => shedPole(debris, poles, b, world.near, world.vehicles, treeRoute, world.blocksNear));
      debris.endSpawns();
    }
    if (T) {
      const t1 = clock();
      T.damage += t1 - t0;
      t0 = t1;
    }
    if (stepCount % DEBRIS.stepInterval === 0) {
      // Detailed houses as of the newest detail step whose results are certain to be in.
      const cutoff = detailN - maxLead - 1;
      for (const i of standIns.advance(cutoff)) world.touch(world.buildings[i]!);
      // Pieces lodged in a detailed house's surfaces that are now gone fall free (Spec 10 v0.12).
      for (const [c, part, index] of standIns.gone) {
        debris.releaseSurface(c, part, index, pre.time);
        if (heavy) for (const key of failedHouseKeys(c, part, index)) lagBlocks.sent(c.id, key, heavyN);
      }
      // Detail pieces' hits on the houses around the zone, at the same cutoff (Spec 10 slice B).
      let k = 0;
      while (k < townHits.length && townHits[k]!.n <= cutoff) k++;
      if (k) {
        // In a fixed order (not the workers'), so the draws don't depend on the worker count.
        const due = townHits.splice(0, k).sort((a, b) => a.n - b.n || a.h.house - b.h.house || a.h.point.x - b.h.point.x || a.h.point.z - b.h.point.z || a.h.point.y - b.h.point.y || a.h.vn - b.h.vn);
        for (const t of due) applyTownHit(t.h);
      }
      // Opened boxes' contents, as fines in the debris field (Spec 14 v1.3), in a fixed order.
      let j = 0;
      while (j < opened.length && opened[j]!.n <= cutoff) j++;
      if (j) {
        const due = opened.splice(0, j).sort((a, b) => a.n - b.n || a.o.house - b.o.house || a.o.pos.x - b.o.pos.x || a.o.pos.z - b.o.pos.z || a.o.pos.y - b.o.pos.y);
        for (const { o } of due) {
          const fines = DEBRIS_KINDS.fines;
          const p = debris.launch("fines", o.pos, o.vel, [0, 0, 0, 1], pre.time, o.mass / fines.mass, o.house);
          p.color = DEBRIS_COLORS.fines ?? p.color;
        }
      }
      // Far detail pieces, caught up from their detail step to now (Spec 09 v0.22, Spec 04
      // v2.12), in a fixed order.
      let q = 0;
      while (q < handed.length && handed[q]!.n <= cutoff) q++;
      if (q) {
        const due = handed.splice(0, q).sort((a, b) => a.n - b.n || a.h.source - b.h.source || a.h.member - b.h.member);
        for (const { n, h } of due) {
          const at = postedAt.get(n) ?? stepCount;
          const missed: PastStep[] = [];
          for (const e of pastSteps) if (e.step > at) missed.push(e.s);
          debris.adopt(h, missed, dt * DEBRIS.stepInterval, pre.terrain, world);
        }
      }
      config.inject?.debris?.(pre.time, debris);
      if (!heavy && world.vehicles && pre.tornado.vMax >= VEHICLE_MOTION.engineFrom) makeHeavy();
      // Heavy pieces first, so the debris field's counts see where they are now.
      if (heavy) {
        const th = T ? clock() : 0;
        heavyStep(pre);
        if (sliding.size) slideHouses(pre.time);
        applyHeavy(heavyN - 1 - HEAVY.lagSteps);
        if (T) T.heavy += clock() - th;
        looseBins.step(dt * DEBRIS.stepInterval, (b, worn, p) => world.foldBin(b, worn, { ...p.vel }, pre.time, (rec) => debris.spawnFromBlock(b, rec)));
      } else if (sliding.size) slideHouses(pre.time);
      const td = T ? clock() : 0;
      debris.step(dt * DEBRIS.stepInterval, pre.tornado, pre.terrain, damageStep, pre.time, pre.cloudBase, world);
      // Spec 04 v3.0: the aloft pool, every 0.1 s, to the end of this debris step
      if (lofting && ++debrisSteps % aloftEvery === 0) {
        const ddt = dt * DEBRIS.stepInterval;
        debris.stepAloft(aloftEvery * ddt, aloftStorm(pre.time, pre.tornado, pre.cloudBase), pre.tornado, pre.terrain, pre.time + ddt, world);
        aloftVersion++;
      }
      if (detail) {
        pastSteps.push({ step: stepCount, s: { tornado: pre.tornado, time: pre.time, cloudBase: pre.cloudBase } });
        if (pastSteps.length > 2 * maxLead + 8) pastSteps.shift();
      }
      if (T) T.debris += clock() - td;
      if (observers.size) taps.debrisStep?.(pre.time);
    }
    // (Of what a snapshot holds, a step changes only these.)
    curr = Object.freeze({ ...pre, ...countsNow() });
    if (observers.size) taps.step?.();
  }

  function reset(newSeed?: number, newTown?: TownId, newMiddle?: Vec2 | null): void {
    applyPending();
    if (newSeed !== undefined) currentSeed = newSeed;
    if (newMiddle !== undefined || newTown !== undefined) middle = newMiddle ?? null;
    if (newTown !== undefined) town = newTown;
    // The mixed town's plan (and so its paved lots) follows the seed.
    coverMemo = null;
    rng = createRng(currentSeed);
    world = config.world?.() ?? createWorld(currentSeed, withBuildings, config.area, config.houses, config.trees, config.treeLots, town, config.blocks);
    debris = new DebrisField(currentSeed);
    roughness = null;
    roughWindow = null;
    track = new GroundTrack(coverNow());
    debris.marks = track;
    heavyTerrain.reset();
    detailTerrain.reset();
    debris.dispersion = config.dispersion ?? true;
    heavy?.dispose();
    heavy = null;
    heavyN = 0;
    heavyKey = 0;
    heavyPieces.clear();
    heavyTakes = [];
    heavyDrops = [];
    heavyResults = [];
    heavySwept = [];
    lagSweeps.clear();
    floorsDown.clear();
    lagBlocks.clear();
    lagShifts.clear();
    sliding.clear();
    torn.clear();
    attachHeavy();
    indexById = new Map([...world.buildings.map((b, i) => [b.id, i] as const), ...world.blocks.map((b, j) => [b.id, FIRST_BLOCK + j] as const)]);
    numbered = { homes: world.buildings.length, blocks: world.blocks.length };
    debris.onImpact = (b, q, p) => {
      if (observers.size) taps.impact?.(indexById.get(b.standInFor ?? b.id) ?? -1, q, "debris", p, stepCount * dt);
    };
    debris.onGone = (p, why) => {
      if (observers.size) taps.debrisGone?.(p, why, stepCount * dt);
    };
    debris.aloftOn = lofting;
    debris.onAloft = (p, why) => {
      if (observers.size) taps.debrisAloft?.(p, why, stepCount * dt);
    };
    debris.onLight = (p, why) => {
      if (observers.size) taps.debrisLight?.(p, why, stepCount * dt);
    };
    debrisSteps = 0;
    aloftVersion++;
    zone = new ZoneSelector(config.detailHouses, fixedZone, config.detailPinned);
    settling.clear();
    detailView.clear();
    standIns.clear();
    townHits.length = 0;
    opened.length = 0;
    handed.length = 0;
    postedAt.clear();
    pastSteps.length = 0;
    hitRng = createRng(currentSeed ^ 0x2c1b3c6d);
    subSeed = seedSubvortices(createRng(currentSeed ^ SUBVORTEX_STREAM));
    orbit = 0;
    detailN = 0;
    detailTrees = [];
    detailTreePieces.clear();
    sentRev.clear();
    detailBlockSent = [];
    detailBlockRead = 0;
    if (makeDetail && withBuildings) {
      if (detail) detail.reset(currentSeed, world.buildings, town, world.blocks);
      else detail = makeDetail(currentSeed, world.buildings, town, world.blocks);
    }
    stepCount = 0;
    acc = 0;
    stopped = false;
    headingDeg = params.heading;
    center = startPosition();
    meso = { ...center };
    offset = { x: 0, z: 0 };
    surface = null;
    groundColdNow = null;
    heavySurface.reset();
    detailSurface.reset();
    if (stormWinds) rebuildSurface();
    curr = makeSnapshot();
    prev = curr;
    // Houses have stood in the far field while the storm built up: inside pressure starts equal
    // to outside (as a detailed house entering the zone does, Spec 09). Only a tornado that
    // starts at full strength (the lab's mature pass) has a deficit at time 0.
    if (!config.tunnel)
      for (const b of world.buildings) b.deficitIn = pressureAt(b.x, b.z, curr.tornado);
    if (!config.tunnel) for (const b of world.blocks) b.deficitIn.fill(pressureAt(b.x, b.z, curr.tornado));
    // A generated town: what the storm reaches from where it starts (Spec 24).
    const whole = wholeNow();
    coming = whole && new TilesComing(whole, world, config.keepTiles);
    if (laying && laying.town !== whole?.id) {
      laying.dispose();
      laying = null;
    }
    if (whole && !laying && config.laying) laying = { ...config.laying(whole.id), town: whole.id };
    if (coming && config.tilesFirst) coming.beforehand(config.tilesFirst, curr.tornado);
    tilesNow(curr.tornado, true);
    taps.reset?.();
  }

  reset();

  return {
    advance(realDtSeconds: number): SimFrame {
      // Stopped (Spec 08 v1.9): the frozen state, no steps.
      if (stopped) return { prev: curr, curr, alpha: 0 };
      const real = Math.min(Math.max(realDtSeconds, 0), maxFrameDt);
      acc += real * timeScale;
      // Tolerance keeps step counts identical however the same time is split across calls.
      applyDetail();
      lagging = false;
      while (acc >= dt - 1e-12) {
        // Never run more than maxLeadS ahead of the detail physics: slow down instead.
        if (detail && detailN - 1 - detail.done >= maxLead) {
          lagging = true;
          acc = Math.min(acc, dt);
          break;
        }
        // …nor further ahead of the heavy-debris engine than its lag (Spec 04 v2.1).
        if (heavy && (stepCount + 1) % DEBRIS.stepInterval === 0 && heavyN - 1 - heavy.done >= HEAVY.lagSteps) {
          lagging = true;
          acc = Math.min(acc, dt);
          break;
        }
        const T = config.timing;
        const t0 = T ? clock() : 0;
        step();
        acc -= dt;
        if (detail) {
          const ta = T ? clock() : 0;
          applyDetail();
          if (T) T.detail += clock() - ta;
        }
        if (T) {
          T.total += clock() - t0;
          T.steps++;
        }
      }
      if (acc < 0) acc = 0;
      const alpha = Math.min(acc / dt, 1 - 1e-9);
      return { prev, curr, alpha };
    },
    setParams(p) {
      pending = { ...(pending ?? {}), ...p };
    },
    setTimeScale(k) {
      timeScale = Math.max(0, k);
    },
    reset,
    stop() {
      stopped = true;
      acc = 0;
    },
    get stopped() {
      return stopped;
    },
    dt,
    get seed() {
      return currentSeed;
    },
    get town() {
      return town;
    },
    get place() {
      return wholeNow()?.place ?? null;
    },
    get time() {
      return stepCount * dt;
    },
    get params() {
      return { ...params, ...(pending ?? {}) };
    },
    get snapshot() {
      return curr;
    },
    get timeScale() {
      return timeScale;
    },
    get rng() {
      return rng;
    },
    get world() {
      return world;
    },
    /** Profiling only. */
    _heavy: () => (heavy as { engine?: { debris: HeavyDebris } } | null)?.engine?.debris ?? null,
    get debris() {
      return debris;
    },
    get aloftVersion() {
      return aloftVersion;
    },
    dispose() {
      heavy?.dispose();
      laying?.dispose();
      heavy = null;
      detail?.dispose();
      detail = null;
    },
    observe(t) {
      observers.add(t);
      return () => observers.delete(t);
    },
    get detail() {
      return detailView;
    },
    get detailLagging() {
      return lagging;
    },
    setDetailFocus(p) {
      pendingFocus = p ? { x: p.x, z: p.z } : null;
    },
    get detailFocus() {
      return pendingFocus !== undefined ? pendingFocus : focus;
    },
    get detailStepMs() {
      return stepMs;
    },
    get detailSpotRadius() {
      return zone.radius(world.buildings, pendingFocus !== undefined ? pendingFocus : focus);
    },
  };
}
