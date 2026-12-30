/**
 * Debris pool (Spec 04 v1.4): component-shaped spawning, rubble, stepping, freezing on
 * overflow, permanent debris field, mass bookkeeping.
 */
import { AREAL_MASS, LAYOUT, SLIDE, TWO_STORY } from "../../config/buildings";
import { ALOFT, DEBRIS, DEBRIS_COLORS, DEBRIS_KINDS, HEAVY, LIGHT, SPAWN_TABLE, TURBULENCE, compact, sheet } from "../../config/debris";
import type { LightKind } from "../../config/debris";
import { AIR_DENSITY } from "../../config/atmosphere";
import { airDensity, windAloft, type AloftStorm } from "../storm/aloft";
import type { DebrisKind, DebrisKindDef } from "../../config/debris";
import { createRng } from "../math/rng";
import type { Vec3 } from "../math/vec";
import { faceTangent, floorLevel, interiorWalls, LOCAL_NORMALS, lowerWall, panelBase, panelCenter, panelHeight, sectionGeometry, sectionPlan, toWorld } from "../damage/layout";
import { shifted } from "../damage/slide";
import type { Building, FailureRecord, QueuedImpact } from "../damage/types";
import type { TornadoState } from "../wind/types";
import { windAt } from "../wind/windField";
import { qrot } from "../structure/framing";
import { bumpKick, isSliding, restingForces, snag, stepPiece, supportHeight, terminalSpeed, wakeIfForced } from "./piece";
import { collectRain, rainAt, wetFactor } from "./wet";
import { turbulentStep } from "./langevin";
import { IMPACT } from "../../config/impacts";
import { CHIMNEY, CONDENSER, CONTENTS, DRYWALL_COLOR, FENCE, GUTTER, PARTITION_AREAL, VENEER } from "../../config/structure";
import { ALL_HOUSE, clipEnvelope, clipSlab, dirToWorld, failedHouseKeys, housePartsTouched, FLOOR_PLANE, hasEnvelope, insideLocal, lyingOnSlab, overFloor, overSlab, planesOf, pointToWorld, boxOverlaps, eaveY, housePartStands, slabHalf, surfaceAt, toLocal } from "../impact/envelope";
import type { EnvelopeHit, Extent, ImpactTargets, PlaneId, Surface } from "../impact/envelope";
import { resolveImpact } from "../impact/impact";
import { arrives, bounce, floorUnder, halfExtentAlong, nearVehicle, reachOf, touchesPiece, touchesVehicle, unbury, vehicleTouchesTree, wallBetween } from "../impact/contact";
import { blockPartsTouched, blockPlaneOpen, blockShiftCarries, blockSurfaceAt, blockUnder, clipBlock, failedPartKeys, floorCellUnder, floorY, isRoofPlane, nearBlock, resolveBlockImpact } from "../blocks/contact";
import type { BlockHit } from "../blocks/contact";
import { blockToWorld } from "../blocks/layout";
import { blockPieces } from "../blocks/pieces";
import { bodyMid, isRound } from "../blocks/round";
import { unitBox, unitFloorBox } from "../blocks/unit";
import type { BlockBuilding, BlockFailure, BlockImpact } from "../blocks/types";
import type { Missile } from "../impact/impact";
import type { LightHold, Piece } from "./piece";
import { crownSlices, stemProbes } from "../trees/debris";
import type { TreeBody } from "../trees/debris";
import { betaFromLnZ0, effLnZ0, isField, tableAt } from "../terrain/roughness";
import { PROFILE_EPSILON, TERRAIN_BETA } from "../../config/wind";
import { TERRAIN } from "../../config/terrain";
import type { Terrain } from "../terrain/roughness";

/** What advance() did with a piece. */
const GONE = 0;
const RESTING = 1;
const FLYING = 2;

/** A light piece handed in from the detail zone (Spec 09 v0.22): its state at the end of the
 *  detail step it left at. */
/** A light piece's life, as `onLight` reports it (Spec 04 v3.2). */
export type LightEvent = "born" | "untracked" | "lofted" | "held" | "released" | "rested" | "leftMap";

export interface HandIn {
  def: DebrisKindDef;
  pos: Vec3;
  vel: Vec3;
  q: readonly [number, number, number, number];
  spin: 1 | -1;
  liftRoll: number;
  gust: Vec3;
  /** Real pieces it stands for (one in DETAIL.handOffKeep goes on, standing for that many). */
  represents: number;
  goods?: number;
  grounded?: boolean;
  color: number;
  /** The house it came from (its id). */
  source: number;
}

/** A debris step a handed-in piece missed: the tornado as it was, at its start time (s). */
export interface PastStep {
  tornado: TornadoState;
  time: number;
  cloudBase: number;
}

export interface DebrisStats {
  airborne: number;
  resting: number;
  skipped: number;
  /** Pieces carried up into the storm above the cloud base, each counted once (Spec 04 v3.1). */
  lofted: number;
  /** Pieces aloft now (Spec 04 v3.0; lofting on). */
  aloft: number;
  /** The highest piece in the aloft pool, paper and insulation included (m; 0 with none). Spec 07
   *  v1.26. */
  aloftTop: number;
  /** Paper and insulation in the air, held on houses, and lofted (each once). Spec 04 v3.2. */
  light: number;
  lightHeld: number;
  lightLofted: number;
  /** Pieces in the permanent debris field. */
  settled: number;
  /** Fastest live piece (m/s). */
  maxSpeed: number;
  /** Highest live piece (m). */
  maxHeight: number;
  /** Impacts on houses so far, counting representative copies (Spec 10). */
  impacts: number;
  /** Presses so far: contacts in a sustained contact episode, not resolved as impacts (Spec 10
   *  v0.18; one per piece and step, copies not counted). */
  pressed: number;
  /** Pieces stuck through a house surface now, and lodgings over the whole run. */
  lodged: number;
  lodgedTotal: number;
}

type Q = [number, number, number, number];

/** A vector turned by a quaternion. */
function rotate(q: Q, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v.z - z * v.y);
  const ty = 2 * (z * v.x - x * v.z);
  const tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + w * tx + y * tz - z * ty, y: v.y + w * ty + z * tx - x * tz, z: v.z + w * tz + x * ty - y * tx };
}

/** Quaternion from an orthonormal basis: the box's local X, Y, Z axes in world space. */
export function quatFromBasis(x: Vec3, y: Vec3, z: Vec3): Q {
  const m00 = x.x, m10 = x.y, m20 = x.z;
  const m01 = y.x, m11 = y.y, m21 = y.z;
  const m02 = z.x, m12 = z.y, m22 = z.z;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const S = Math.sqrt(tr + 1) * 2;
    return [(m21 - m12) / S, (m02 - m20) / S, (m10 - m01) / S, 0.25 * S];
  }
  if (m00 > m11 && m00 > m22) {
    const S = Math.sqrt(1 + m00 - m11 - m22) * 2;
    return [0.25 * S, (m01 + m10) / S, (m02 + m20) / S, (m21 - m12) / S];
  }
  if (m11 > m22) {
    const S = Math.sqrt(1 + m11 - m00 - m22) * 2;
    return [(m01 + m10) / S, 0.25 * S, (m12 + m21) / S, (m02 - m20) / S];
  }
  const S = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / S, (m12 + m21) / S, 0.25 * S, (m10 - m01) / S];
}


/** Slab top: houses stand on it (Spec 10). */
const SLAB = IMPACT.slabTop;
/** von Kármán's constant. */
const KAPPA = 0.4;
/** ln z₀ of each terrain class. */
const LN_Z0 = { open: Math.log(TERRAIN.classZ0.open), suburban: Math.log(TERRAIN.classZ0.suburban), urban: Math.log(TERRAIN.classZ0.urban) } as const;
/** Torn-off cladding starts this far outside its surface, plus its own thickness (m): the
 *  drawn wall is 0.15 m thick, centered on the component's face. */
const SPAWN_OFFSET = 0.08;

/** House-local horizontal direction → world. */
function dirWorld(b: Building, lx: number, ly: number, lz: number): Vec3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: lx * c + lz * s, y: ly, z: -lx * s + lz * c };
}

const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Height of the brick on a wall panel (m): down over the slab's edge on the lowest walls. */
const veneerHeight = (b: Building, p: Building["panels"][number]) => panelHeight(b, p) + (panelBase(b, p) === 0 ? SLAB : 0);

/** Approximate count of real objects a failure releases per representative piece kind. */
function realCount(b: Building, rec: FailureRecord, kind: DebrisKind): number {
  switch (rec.part) {
    case "siding": return (b.panels[rec.index]!.len * panelHeight(b, b.panels[rec.index]!)) / 0.95;
    case "roofCover": return sectionGeometry(b, b.nx, b.sections[rec.index]!).area / 0.33;
    case "window": return 30;
    // Shards; the wall itself is released as panels (Spec 04 v2.4).
    case "partition": return kind === "stud" ? 10 : 5;
    case "sweep": return kind === "stud" ? 10 : 60;
    // Spec 14's parts: the bricks of a veneer panel, the stack's courses, a fence run's panels.
    case "veneer": return (b.panels[rec.index]!.len * veneerHeight(b, b.panels[rec.index]!) * VENEER.thickness * VENEER.density) / DEBRIS_KINDS.brick.mass;
    case "porch": return b.extras?.porch?.posts ?? 2;
    case "chimney": return (rec.index === 1 ? b.extras?.chimney?.coursesAll : b.extras?.chimney?.courses) ?? 2;
    case "gutter": return b.width / Math.max(2, Math.round(b.width / LAYOUT.panelTarget)) / GUTTER.length;
    case "fence": {
      const r = b.extras?.fence?.[rec.index];
      return r ? Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z) / FENCE.bay : 4;
    }
    default: return 1;
  }
}

/** Where heavy pieces go (Spec 04 v2.0): the sim's heavy-debris world. */
/** Per-piece state a replayed piece takes over from the recorded one (Spec 13). */
export interface LaunchState {
  /** Shape, size and mass other than the kind's own (the lab's reference missiles). */
  def?: DebrisKindDef;
  liftRoll?: number;
  spin?: 1 | -1;
  gust?: Vec3;
  stepPhase?: number;
  angVel?: Vec3;
  /** Sim time it was last advanced to, and whether it lay on the ground then. */
  steppedTo?: number;
  grounded?: boolean;
}

export interface HeavySink {
  /** Take a new heavy piece from house `b`, at its pose and velocity. */
  take(p: Piece, b: Building, time: number): void;
  /** Let one go: what it was is something else now (a mobile home in pieces, Spec 22 v1.7). */
  drop?(p: Piece): void;
}

/** The debris field's key of what `floorCellUnder` found. */
const onKey = (b: BlockBuilding, cell: number): string => `${b.id}:${cell >= 0 ? `r:${cell}` : "b:0"}`;

/** A house sliding off its foundation (Spec 04 v3.9): the settled light pieces around it and those
 *  going along with it. */
interface SlideRun {
  b: Building;
  near: Piece[];
  riders: Map<Piece, Rider>;
}
/** What a piece going along with a house rides on: the parts holding or pushing it (it is let go when
 *  none stands), whether it is in or on the house (else on the ground, pushed), and whether it goes
 *  back to the permanent field after. */
interface Rider {
  keys: string[];
  aboard: boolean;
  settles: boolean;
}

/** A tree's stem, for what it leans on (m; its butt's radius, about). */
const STEM_REACH = { x: 0.3, y: 0.3, z: 0.3 } as const;
/** A piece rests on or against a vehicle within this of it, and the vehicle has left once it is that far off (m;
 *  as for house parts, Spec 04 v3.8). */
const VEHICLE_REACH = 0.15;
const NO_SOURCE = { id: -1 } as const;

export class DebrisField {
  readonly pieces: Piece[] = [];
  /** Heavy pieces become rigid bodies here when set (the sim sets it); else the point model. */
  heavy: HeavySink | null = null;
  /** Ground marks (Spec 19): told of landings on and slides along open ground. Read-only use. */
  marks: { landing(p: Piece, speed: number): void; slide(p: Piece, x0: number, z0: number): void } | null = null;
  readonly stats: DebrisStats = { airborne: 0, resting: 0, skipped: 0, lofted: 0, aloft: 0, aloftTop: 0, light: 0, lightHeld: 0, lightLofted: 0, settled: 0, maxSpeed: 0, maxHeight: 0, impacts: 0, pressed: 0, lodged: 0, lodgedTotal: 0 };
  /** Spec 04 v3.0: pieces lofted above the cloud base are carried by the storm (the sim's
   *  `lofting` option); off, they leave as lofted and untracked (v2). */
  aloftOn = false;
  /** The aloft pool (Spec 04 v3.0): tracers in the storm's winds, in the order they went up. */
  readonly aloft: Piece[] = [];
  aloftCap: number = ALOFT.cap;
  /** Permanent debris field: resting pieces the tornado has left behind (append-only). */
  readonly settled: Piece[] = [];
  /** Pieces dropped from the front of `settled` when it overflows. */
  settledDropped = 0;
  /** Bumped when settled pieces are hidden (swept rubble), so renderers rewrite. */
  settledVersion = 0;
  /** The settled pieces hidden so far, by number (`settledNo`), in the order they were (Spec 08 v1.27). */
  readonly settledHidden: number[] = [];
  /** Mass bookkeeping (kg, counting `represents`). DEB-16. */
  massSpawned = 0;
  /** Spec 04 v3.1's ledger: lofted (each piece once) = aloft + returned + off the map while aloft
   *  + untracked (kg, counting `represents`). */
  massLofted = 0;
  massReturned = 0;
  massOffMapAloft = 0;
  massUntracked = 0;
  massSkipped = 0;
  massSwept = 0;
  massLeftMap = 0;
  readonly massBySource = new Map<number, number>();
  private nextId = 0;
  private lastTime = 0;
  /** Houses for hit tests, from the last step (rubble placed between steps uses them too). */
  private targets: ImpactTargets | null = null;
  private readonly rng: () => number;
  private readonly rubbleOf = new Map<number, Piece[]>();

  /** The map's edge (m): what goes past it leaves the sim. */
  private readonly map: { x0: number; z0: number; x1: number; z1: number } = { x0: -DEBRIS.mapHalf, z0: -DEBRIS.mapHalf, x1: DEBRIS.mapHalf, z1: DEBRIS.mapHalf };
  private readonly middle = { x: 0, z: 0 };
  private readonly offMap = ({ x, z }: { x: number; z: number }): boolean => x > this.map.x1 || x < this.map.x0 || z > this.map.z1 || z < this.map.z0;

  /**
   * The storm is at (x, z) (a generated town's; Spec 24, The map that moves): once it is half way from the map's middle to its edge, the middle
   * comes to it. A side behind the storm waits as long as anything is in the air out there.
   */
  followStorm(x: number, z: number): void {
    const { map, middle } = this;
    const half = DEBRIS.mapHalf;
    if (Math.max(Math.abs(x - middle.x), Math.abs(z - middle.z)) > half / 2) Object.assign(middle, { x, z });
    const to = { x0: middle.x - half, z0: middle.z - half, x1: middle.x + half, z1: middle.z + half };
    if (map.x0 === to.x0 && map.z0 === to.z0 && map.x1 === to.x1 && map.z1 === to.z1) return;
    const was = { ...map };
    Object.assign(map, to);
    const wait = ({ pos }: Piece) => {
      if (pos.x < to.x0) map.x0 = Math.min(was.x0, to.x0);
      if (pos.z < to.z0) map.z0 = Math.min(was.z0, to.z0);
      if (pos.x > to.x1) map.x1 = Math.max(was.x1, to.x1);
      if (pos.z > to.z1) map.z1 = Math.max(was.z1, to.z1);
    };
    for (const p of this.pieces) if (!p.resting) wait(p);
    for (const p of this.aloft) wait(p);
  }

  constructor(
    seed: number,
    readonly cap: number = DEBRIS.cap,
    readonly settledCap: number = DEBRIS.settledCap,
  ) {
    this.rng = createRng(seed ^ 0x5bd1e995);
    this.lightRng = createRng(seed ^ 0x2545f491);
  }
  /** Light debris draws from its own stream, so the rest of the debris is the same with it or
   *  without it (Spec 04 v3.2). */
  private readonly lightRng: () => number;

  private makePiece(b: Building, kind: DebrisKind, def: DebrisKindDef, pos: Vec3, q: Q | null, color: number, represents: number, time: number, rng = this.rng, id?: number): Piece {
    let quat = q;
    if (!quat) {
      const u1 = rng();
      const u2 = rng();
      const u3 = rng();
      const a = Math.sqrt(1 - u1);
      const c = Math.sqrt(u1);
      quat = [a * Math.sin(2 * Math.PI * u2), a * Math.cos(2 * Math.PI * u2), c * Math.sin(2 * Math.PI * u3), c * Math.cos(2 * Math.PI * u3)];
    }
    return {
      id: id ?? this.nextId++,
      kind,
      def,
      pos,
      vel: { x: 0, y: 0, z: 0 },
      q: quat,
      spin: rng() < 0.5 ? 1 : -1,
      resting: false,
      snagged: false,
      snagDir: null,
      bornAt: time,
      restedAt: Infinity,
      represents,
      color,
      sourceId: b.id,
      maxWindMet: 0,
      liftOn: true,
      liftRoll: (rng() * 2 - 1) * TURBULENCE.maxLiftRoll,
      gust: { x: 0, y: 0, z: 0 },
      origin: { x: b.x, z: b.z },
      // One layout for every piece of the pool (Spec 18 v1.9): what may come later has its place from the start.
      // (Light debris' own fields aside: it isn't stepped here.)
      grounded: undefined,
      steppedTo: undefined,
      contact: undefined,
      rigid: undefined,
      hidden: undefined,
      settleNow: undefined,
      riding: undefined,
      goods: undefined,
      lodgedIn: undefined,
      angVel: undefined,
      tree: undefined,
      swept: undefined,
    };
  }

  /** Read-only observer of every impact on a house, counting representative copies (Spec 04
   *  v1.9; the wind tunnel's record). `b` is the house hit (a detailed house's stand-in). */
  onImpact: ((b: Building, q: QueuedImpact, p: Piece) => void) | null = null;
  /** Read-only observer of every press (a contact in a sustained episode, Spec 10 v0.18). */
  onPress: ((b: Building, p: Piece) => void) | null = null;

  /** Read-only observer of a piece leaving the pool for good: carried above the cloud base
   *  ("lofted") or off the map (Spec 16's storm record). */
  onGone: ((p: Piece, why: "lofted" | "leftMap") => void) | null = null;
  /** Read-only observer of a lofted piece's fate (Spec 04 v3.0): back in the active pool, carried
   *  off the map while aloft, or untracked (the aloft pool full). */
  onAloft: ((p: Piece, why: "returned" | "leftMap" | "untracked") => void) | null = null;

  /** Mass aloft now (kg, counting `represents`). */
  get massAloft(): number {
    let m = 0;
    for (const p of this.aloft) if (!p.light) m += p.def.mass * p.represents;
    return m;
  }

  // --- Light debris (Spec 04 v3.2): paper and insulation, in the aloft pool from release on.
  /** Light pieces the pool holds besides its lofted ones. */
  lightCap: number = LIGHT.cap;
  /** The light ledger (kg, counting `represents`): released = in the pool (in the air or held)
   *  + resting in the debris field + off the map + untracked. Lofted: each once. */
  massLightSpawned = 0;
  massLightLofted = 0;
  massLightRested = 0;
  massLightOffMap = 0;
  massLightUntracked = 0;
  /** Read-only observer of a light piece's life: born into the pool (or untracked, the pool
   *  full), lofted, held at a house and released, resting, off the map. */
  onLight: ((p: Piece, why: LightEvent) => void) | null = null;
  private lightN = 0;
  private lightSeq = 0;
  /** Each house's light debris not yet emitted (short of a quantum), and its paper left (kg). */
  private readonly lightCarry = new Map<number, { insulation: number; paper: number; paperLeft: number; opened: Set<number> }>();

  /** Light pieces released since the pool's last step: they join it at its next (≤ 0.1 s, one
   *  tracer step), so the pool changes only when it steps (the mirror's view, Spec 08 v1.16). */
  readonly lightBorn: Piece[] = [];

  /** Light mass in the pool now, in the air or held, those about to join it included (kg,
   *  counting `represents`). */
  get massLight(): number {
    let m = 0;
    for (const p of this.aloft) if (p.light) m += p.def.mass * p.represents;
    for (const p of this.lightBorn) m += p.def.mass * p.represents;
    return m;
  }

  /**
   * A light piece (paper or insulation) at `pos`, standing for `represents` real ones, into the
   * tracer pool (Spec 04 v3.2): its mass counts as spawned and released; with lofting off or the
   * pool's light budget full it is untracked (null).
   */
  addLight(kind: LightKind, pos: Vec3, represents: number, time: number, source = -1): Piece | null {
    const def = DEBRIS_KINDS[kind];
    const m = def.mass * represents;
    this.massSpawned += m;
    this.massLightSpawned += m;
    const rng = this.lightRng;
    // Its own ids (from LIGHT.id0), so the other pieces' ids, and the half-rate steps their
    // parity sets, are the same with light debris or without it.
    const p = this.makePiece({ id: source, x: pos.x, z: pos.z } as Building, kind, def, { ...pos }, null, DEBRIS_COLORS[kind]!, represents, time, rng, LIGHT.id0 + this.lightSeq++);
    p.light = true;
    const [lo, hi] = LIGHT.fall;
    p.fall = lo * Math.exp(rng() * Math.log(hi / lo));
    p.steppedTo = time;
    if (!this.aloftOn || this.lightN >= this.lightCap) {
      this.massLightUntracked += m;
      this.onLight?.(p, "untracked");
      return null;
    }
    this.lightBorn.push(p);
    this.lightN++;
    this.stats.light++;
    this.stats.aloftTop = Math.max(this.stats.aloftTop, p.pos.y);
    this.onLight?.(p, "born");
    return p;
  }

  /**
   * A house's paper and insulation let out by a failure (Spec 04 v3.2): a lifted roof section
   * opens the attic over its floor, a failed wall panel its batts and the floor behind it; a bay
   * that collapses buries its own. Each house carries what is short of a quantum to its next
   * release, and its paper goes once.
   */
  private releaseLight(b: Building, rec: FailureRecord, time: number): void {
    const H = b.wallHeight;
    let c = this.lightCarry.get(b.id);
    if (!c) {
      c = { insulation: 0, paper: 0, paperLeft: LIGHT.paper * b.width * b.depth * (b.stories ?? 1), opened: new Set<number>() };
      this.lightCarry.set(b.id, c);
    }
    const carry = c;
    const rng = this.lightRng;
    const emit = (kind: LightKind, kg: number, at: () => Vec3) => {
      carry[kind] += kg;
      const q = LIGHT.quantum[kind];
      const n = Math.floor(carry[kind] / q + 1e-9);
      if (n <= 0) return;
      carry[kind] = Math.max(carry[kind] - n * q, 0);
      for (let i = 0; i < n; i++) this.addLight(kind, at(), q / DEBRIS_KINDS[kind].mass, time, b.id);
    };
    const paper = (kg: number) => {
      const g = Math.min(kg, carry.paperLeft);
      carry.paperLeft -= g;
      return g;
    };
    if (rec.part === "wallPanel") {
      // Keys: wall panels 0…, roof sections offset by 1e6 (each opens once).
      if (carry.opened.has(rec.index)) return;
      carry.opened.add(rec.index);
      const panel = b.panels[rec.index]!;
      const n = LOCAL_NORMALS[panel.face]!;
      const Hp = panelHeight(b, panel);
      const base = SLAB + panelBase(b, panel);
      const at = () => {
        const l = panelCenter(b, { ...panel, u: panel.u + (rng() - 0.5) * panel.len * 0.9 }, base + 0.3 + rng() * (Hp - 0.6));
        return toWorld(b, l.x + n.x * LIGHT.offset, l.y, l.z + n.z * LIGHT.offset);
      };
      emit("insulation", LIGHT.wall * panel.len * Hp, at);
      emit("paper", paper(LIGHT.paper * panel.len * LIGHT.paperDepth), at);
      return;
    }
    const lifted = rec.part === "roofDeck" || (rec.part === "roofBay" && rec.sign >= 0);
    if (!lifted) {
      // Collapsed onto the slab: its attic is buried with it.
      for (let i = 0; i < b.sections.length; i++) if (b.sections[i]!.col === rec.index) carry.opened.add(1e6 + i);
      return;
    }
    const pitch = Math.atan2(b.roofRise, b.depth / 2);
    for (let i = 0; i < b.sections.length; i++) {
      const s = b.sections[i]!;
      if (rec.part === "roofDeck" ? i !== rec.index : s.col !== rec.index || s.deck) continue;
      if (carry.opened.has(1e6 + i)) continue;
      carry.opened.add(1e6 + i);
      const g = sectionPlan(b, b.nx, s);
      if (g.area <= 0) continue;
      // A point of the opening, 0.5 m out along the roof's outward normal.
      const at = () => {
        const lx = g.x0 + rng() * (g.x1 - g.x0);
        const lz = g.z0 + rng() * (g.z1 - g.z0);
        const y = SLAB + H + b.roofRise * (1 - Math.abs(lz) / (b.depth / 2));
        return toWorld(b, lx, y + LIGHT.offset * Math.cos(pitch), lz + s.slope * LIGHT.offset * Math.sin(pitch));
      };
      emit("insulation", LIGHT.attic * g.area, at);
      emit("paper", paper(LIGHT.paper * g.area), at);
    }
  }

  /**
   * A piece reaching the cloud base (Spec 04 v3.0): counted lofted the first time, it goes into
   * the aloft pool, or is untracked when lofting is off or the aloft pool full. Removing it from
   * the active pool is the caller's.
   */
  loft(p: Piece): void {
    const m = p.def.mass * p.represents;
    if (!p.lofted) {
      p.lofted = true;
      this.stats.lofted++;
      this.massLofted += m;
    } else this.massReturned -= m; // a returned piece lofted again (v3.1)
    this.onGone?.(p, "lofted");
    if (this.aloftOn && this.stats.aloft < this.aloftCap) {
      this.aloft.push(p);
      this.stats.aloft++;
      this.stats.aloftTop = Math.max(this.stats.aloftTop, p.pos.y);
      return;
    }
    this.massUntracked += m;
    if (this.aloftOn) this.onAloft?.(p, "untracked");
  }

  /**
   * Step the aloft pool by dt (Spec 04 v3.0–v3.1) to sim time `time`: above the cloud base each
   * piece moves at the storm's wind aloft plus (w − v_term(z)) upward; below it, as a tracer in
   * `windAt`'s wind, rejoining the active pool within 3·R_max of the tornado or 30 m of the
   * ground. One carried past the map's edge leaves, counted.
   */
  stepAloft(dt: number, S: AloftStorm, s: TornadoState, terrain: Terrain, time: number, targets?: ImpactTargets, wind?: (x: Vec3) => Vec3): void {
    const A = this.aloft;
    const u = { x: 0, y: 0, z: 0 };
    const reach = ALOFT.rejoinRmax * s.rMax;
    const back: Piece[] = [];
    let j = 0;
    let top = 0;
    let heavy = 0;
    let light = 0;
    let held = 0;
    for (const p of this.lightBorn) A.push(p);
    this.lightBorn.length = 0;
    const L = this.lightStep(dt, S, s, terrain, time, targets, wind);
    for (let i = 0; i < A.length; i++) {
      const p = A[i]!;
      if (p.light) {
        if (!L(p)) continue;
        A[j++] = p;
        if (p.held) held++;
        else light++;
        if (p.pos.y > top) top = p.pos.y;
        continue;
      }
      const w = p.pos.y >= S.zb ? windAloft(S, p.pos.x, p.pos.y, p.pos.z, u) : windAt(p.pos, s, terrain);
      const vt = terminalSpeed(p) * Math.sqrt(AIR_DENSITY / airDensity(p.pos.y));
      p.vel.x = w.x;
      p.vel.y = w.y - vt;
      p.vel.z = w.z;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += p.vel.z * dt;
      if (this.offMap(p.pos)) {
        this.massOffMapAloft += p.def.mass * p.represents;
        this.onAloft?.(p, "leftMap");
        continue;
      }
      if (p.pos.y < S.zb) {
        const dx = p.pos.x - s.center.x;
        const dz = p.pos.z - s.center.z;
        if (dx * dx + dz * dz < reach * reach || p.pos.y - (targets ? floorUnder(p, targets) : 0) <= ALOFT.rejoinHeight) {
          back.push(p);
          continue;
        }
      }
      A[j++] = p;
      heavy++;
      if (p.pos.y > top) top = p.pos.y;
    }
    A.length = j;
    this.stats.aloft = heavy;
    this.stats.light = light;
    this.stats.lightHeld = held;
    this.lightN = light + held;
    this.stats.aloftTop = top;
    for (const [b, at] of this.aloftAt) {
      at.x = b.shift?.x ?? 0;
      at.z = b.shift?.z ?? 0;
      if (!this.slides.has(b.id)) this.aloftAt.delete(b);
    }
    for (const p of back) {
      this.massReturned += p.def.mass * p.represents;
      p.rejoined = true;
      p.steppedTo = time;
      this.onAloft?.(p, "returned");
      this.add(p);
    }
  }

  /**
   * One light piece's step (Spec 04 v3.2), as a closure over this step's storm: false when it
   * leaves the pool (resting, off the map). A tracer at `U + (w − f·v_term(z))ŷ`: the winds aloft
   * at or above the cloud base, `windAt` below (the midpoint rule within 8·R_max); stopped and
   * held by the first standing surface of a house it would cross; on the ground beyond 3·R_max,
   * a seeded slide to rest.
   */
  private lightStep(dt: number, S: AloftStorm, s: TornadoState, terrain: Terrain, time: number, targets?: ImpactTargets, wind?: (x: Vec3) => Vec3): (p: Piece) => boolean {
    const u = { x: 0, y: 0, z: 0 };
    const W = wind ?? ((x: Vec3) => windAt(x, s, terrain));
    const r3 = (ALOFT.rejoinRmax * s.rMax) ** 2;
    const r8 = (LIGHT.midpointReach * s.rMax) ** 2;
    const rho0 = AIR_DENSITY;
    // wet, it falls faster: × √(1 + W/m) (Spec 04 v3.3)
    const vt = (p: Piece, y: number) => terminalSpeed(p) * p.fall! * wetFactor(p) * Math.sqrt(rho0 / airDensity(y));
    const raining = !!S.rain;
    const floorAt = (x: number, z: number) => {
      if (targets) for (const b of targets.near(x, z)) if (overSlab(b, { x, y: 0, z })) return SLAB;
      return 0;
    };
    // The boundary layer's turbulence (DEB-45, DEB-48): K = κu*z(1 − z/h)² below the cloud base,
    // u* by the log law from the wind at the piece; a turbulent vertical velocity of spread
    // σ_w = 1.25u* and memory T_L = K/σ_w², stepped exactly (Spec 04 v3.4).
    const turb = this.dispersion;
    const h = S.zb;
    const zFloor = PROFILE_EPSILON * s.zPeak;
    const rng = this.lightRng;
    const field = isField(terrain);
    const suspend = (p: Piece, z: number, wx: number, wz: number, dt: number): { dz: number; ustar: number } => {
      const U = Math.hypot(wx, wz);
      if (!(U > 0) || z >= h) {
        p.wTurb = undefined;
        return { dz: 0, ustar: 0 };
      }
      const ln = field ? effLnZ0(terrain, p.pos.x, p.pos.z, Math.atan2(wz, wx)) : LN_Z0[terrain as keyof typeof LN_Z0];
      const beta = field ? betaFromLnZ0(ln) : TERRAIN_BETA[terrain as keyof typeof TERRAIN_BETA];
      const zr = Math.max(10, 10 * Math.exp(ln));
      const ustar = (KAPPA * U * Math.pow(zr / Math.max(z, zFloor), beta)) / (Math.log(zr) - ln);
      const sh = z / h;
      const K = KAPPA * ustar * z * (1 - sh) * (1 - sh);
      const dK = KAPPA * ustar * (1 - sh) * (1 - 3 * sh);
      const sw = LIGHT.sigmaW * ustar;
      if (p.wTurb === undefined) p.wTurb = sw * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
      const r = Math.sqrt(-2 * Math.log(1 - rng()));
      const th = 2 * Math.PI * rng();
      const st = turbulentStep(p.wTurb, sw, K / (sw * sw), dK, dt, r * Math.cos(th), r * Math.sin(th));
      p.wTurb = st.w;
      return { dz: st.dz, ustar };
    };
    const rest = (p: Piece) => {
      p.held = undefined;
      p.slide = undefined;
      p.restedAt = time;
      this.massLightRested += p.def.mass * p.represents;
      this.settle(p);
      this.onLight?.(p, "rested");
      return false;
    };
    return (p: Piece): boolean => {
      const m = p.def.mass * p.represents;
      p.steppedTo = time;
      const dx = p.pos.x - s.center.x;
      const dz = p.pos.z - s.center.z;
      const d2 = dx * dx + dz * dz;
      // Held at a house: released when its surface opens or the motion pulls it off.
      if (p.held) {
        const h = p.held;
        const e = h.slab ? h.b : h.b.detail ? h.b.standIn : h.b;
        const open = h.block
          ? blockPlaneOpen(h.block.b, h.plane, h.block.at)
          : !h.slab && (!e || !hasEnvelope(e) || surfaceAt(e, h.plane as PlaneId, h.local).kind === "opening");
        if (!open) {
          const side = h.out ? LIGHT.standoff : -LIGHT.standoff;
          // (Where the house is now, if it slides: v3.9. Of the typed buildings only a mobile home off its
          // piers has moved.)
          const at = h.block?.b.shift ? pointToWorld(h.block.b, h.block.at) : h.slab ? h.local : pointToWorld(e!, h.local);
          p.pos.x = at.x + h.normal.x * side;
          p.pos.y = at.y + h.normal.y * side;
          p.pos.z = at.z + h.normal.z * side;
          if (d2 >= r3) return rest(p);
          const w = W(p.pos);
          const pull = w.x * h.normal.x + (w.y - vt(p, p.pos.y)) * h.normal.y + w.z * h.normal.z;
          if (h.out ? pull <= 0 : pull >= 0) return true;
        }
        p.held = undefined;
        this.onLight?.(p, "released");
      }
      // Rain (Spec 04 v3.3): what it collects this step, before it moves.
      if (raining) collectRain(p, rainAt(S, p.pos, s.center.x, s.center.z, s.rMax), dt);
      const from = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      let to: Vec3;
      let dzTurb = 0;
      let reflect = false;
      const low = from.y <= SLAB + LIGHT.ride + 1e-6;
      const floor0 = low ? floorAt(from.x, from.z) : 0;
      if (low && from.y <= floor0 + LIGHT.ride + 1e-6 && d2 >= r3) {
        // On the ground beyond 3·R_max: a seeded slide to rest (as the active pool's "Ground").
        const w = W(from);
        const wh = Math.hypot(w.x, w.z);
        if (wh < LIGHT.pickup) return rest(p);
        if (p.slide === undefined) p.slide = -tableAt(DEBRIS.snagDistance, terrain, from.x, from.z) * Math.log(1 - this.lightRng());
        p.wTurb = undefined;
        const go = Math.min(wh * dt, p.slide);
        p.slide -= go;
        to = { x: from.x + (w.x / wh) * go, y: 0, z: from.z + (w.z / wh) * go };
        to.y = floorAt(to.x, to.z) + LIGHT.ride;
        p.vel.x = (to.x - from.x) / dt;
        p.vel.y = 0;
        p.vel.z = (to.z - from.z) / dt;
      } else {
        if (from.y >= S.zb) {
          const w = windAloft(S, from.x, from.y, from.z, u);
          p.vel.x = w.x;
          p.vel.y = w.y - vt(p, from.y);
          p.vel.z = w.z;
          p.wTurb = undefined;
        } else {
          const w0 = W(from);
          if (turb) {
            const t = suspend(p, Math.max(from.y, LIGHT.ride), w0.x, w0.z, dt);
            dzTurb = t.dz;
            reflect = d2 < r3 && t.ustar > p.fall! * terminalSpeed(p) * wetFactor(p);
          }
          if (d2 < r8) {
            const h = dt / 2;
            const mid = { x: from.x + h * w0.x, y: from.y + h * (w0.y - vt(p, from.y)), z: from.z + h * w0.z };
            const wm = W(mid);
            p.vel.x = wm.x;
            p.vel.y = wm.y - vt(p, mid.y);
            p.vel.z = wm.z;
          } else {
            p.vel.x = w0.x;
            p.vel.y = w0.y - vt(p, from.y);
            p.vel.z = w0.z;
          }
        }
        to = { x: from.x + p.vel.x * dt, y: from.y + p.vel.y * dt + dzTurb, z: from.z + p.vel.z * dt };
        if (to.y <= SLAB + LIGHT.ride) {
          // The ground: reflected where turbulence keeps it up (u* above its falling speed, near
          // the tornado), else it lands on it.
          const f = floorAt(to.x, to.z) + LIGHT.ride;
          if (to.y < f) {
            // reflected, its turbulent velocity with it (Wilson & Flesch 1993); landed, none
            to.y = reflect ? 2 * f - to.y : f;
            if (p.wTurb !== undefined) p.wTurb = reflect ? -p.wTurb : undefined;
          }
        }
      }
      if (this.offMap(to)) {
        this.massLightOffMap += m;
        this.onLight?.(p, "leftMap");
        return false;
      }
      // Houses: the first standing surface the step crosses stops it (no pass-through).
      if (targets && Math.min(from.y, to.y) < Math.max(LIGHT.houseTop, targets.blocksNear ? (targets.blockTop ?? Infinity) : 0)) {
        const hold = this.lightHit(from, to, targets);
        if (hold) {
          const side = hold.out ? LIGHT.standoff : -LIGHT.standoff;
          const at = hold.slab ? hold.local : pointToWorld(hold.b.detail ? hold.b.standIn! : hold.b, hold.local);
          p.pos.x = at.x + hold.normal.x * side;
          p.pos.y = at.y + hold.normal.y * side;
          p.pos.z = at.z + hold.normal.z * side;
          // At a wall over a slab: on the slab, where the step met the wall lower (v3.14).
          const up = hold.slab ? 0 : floorAt(p.pos.x, p.pos.z) + LIGHT.ride - p.pos.y;
          if (up > 0) {
            p.pos.y += up;
            hold.local.y += up;
          }
          p.held = hold;
          p.slide = undefined;
          p.wTurb = undefined;
          this.onLight?.(p, "held");
          if (d2 >= r3) return rest(p);
          return true;
        }
      }
      if (!p.lofted && from.y < S.zb && to.y >= S.zb) {
        p.lofted = true;
        this.stats.lightLofted++;
        this.massLightLofted += m;
        this.onLight?.(p, "lofted");
      }
      p.pos.x = to.x;
      p.pos.y = to.y;
      p.pos.z = to.z;
      if (p.slide !== undefined && p.slide <= 0) return rest(p);
      return true;
    };
  }

  /** The first standing house surface (wall, roof, a slab's side) a light piece's step crosses,
   *  as a hold: the envelope of a detailed house is its stand-in's. */
  private lightHit(start: Vec3, to: Vec3, targets: ImpactTargets): LightHold | null {
    let from = start;
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    let best: LightHold | null = null;
    let bestT = Infinity;
    for (const b of targets.near(to.x, to.z)) {
      const R = Math.hypot(b.width, b.depth) / 2 + IMPACT.slabMargin + 1;
      if (Math.hypot(start.x - b.x, start.z - b.z) - len > R) continue;
      const sh = clipSlab(b, start, to);
      if (sh && sh.entering && !sh.top) {
        const t = len > 0 ? Math.hypot(sh.point.x - start.x, sh.point.y - start.y, sh.point.z - start.z) / len : 0;
        if (t < bestT) {
          bestT = t;
          best = { b, slab: true, plane: -1, local: { ...sh.point }, normal: { ...sh.normal }, out: true };
        }
      }
      const e = b.detail ? b.standIn : b;
      if (!e || !hasEnvelope(e)) continue;
      // A house that has slid since the last aloft step (v3.9): the step as it sees it.
      const was = this.aloftAt.get(b);
      from = was ? { x: start.x + (b.shift?.x ?? 0) - was.x, y: start.y, z: start.z + (b.shift?.z ?? 0) - was.z } : start;
      if (from.y > e.wallHeight + e.roofRise + SLAB && to.y > e.wallHeight + e.roofRise + SLAB) continue;
      const h = clipEnvelope(e, from, to);
      if (!h || h.surface.kind === "opening" || h.t >= bestT) continue;
      bestT = h.t;
      best = { b, slab: false, plane: h.plane, local: { ...h.local }, normal: { ...h.normal }, out: h.entering };
    }
    const near = targets.blocksNear?.(to.x, to.z);
    if (near)
      for (const k of near) {
        if (!nearBlock(k, to.x, Math.min(start.y, to.y), to.z, len + 0.1)) continue;
        const h = clipBlock(k, start, to);
        if (!h || h.t >= bestT) continue;
        bestT = h.t;
        best = { b: k as unknown as Building, slab: true, plane: h.plane, local: { ...h.point }, normal: { ...h.normal }, out: h.entering, block: { b: k, at: { ...h.local } } };
      }
    return best;
  }

  /** Turbulent dispersion (Spec 13): off holds every gust at zero, so a piece's flight draws
   *  nothing from the shared stream (exact debris replay). On in every real run. */
  dispersion = true;

  /**
   * Add one piece of `kind` at `pos` with velocity `vel` and orientation `q` (Spec 04 v1.9, the
   * wind tunnel's launcher). It counts as spawned by `source` (a house id, or −1) and spreads its
   * representative copies from where it started.
   */
  launch(kind: DebrisKind, pos: Vec3, vel: Vec3, q: Q, time: number, represents = 1, source = -1, state?: LaunchState): Piece {
    const def = state?.def ?? DEBRIS_KINDS[kind];
    const p = this.makePiece({ id: source, x: pos.x, z: pos.z } as Building, kind, def, { ...pos }, q, 0x8a7f6a, represents, time);
    p.vel = { ...vel };
    // A replayed piece (Spec 13) carries the recorded one's per-piece state.
    if (state) {
      if (state.liftRoll !== undefined) p.liftRoll = state.liftRoll;
      if (state.spin !== undefined) p.spin = state.spin;
      if (state.gust) p.gust = { ...state.gust };
      if (state.stepPhase !== undefined) p.stepPhase = state.stepPhase;
      if (state.angVel) p.angVel = { ...state.angVel };
      if (state.steppedTo !== undefined) p.steppedTo = state.steppedTo;
      if (state.grounded) p.grounded = true;
    }
    // A box of small contents is all goods (Spec 14 v1.4).
    if (kind === "contentBox" && p.goods === undefined) p.goods = def.mass;
    const m = def.mass * represents;
    this.massSpawned += m;
    this.massBySource.set(source, (this.massBySource.get(source) ?? 0) + m);
    this.add(p);
    return p;
  }

  /**
   * A piece a tree sheds or drops (Spec 15 v1.2), sized from the tree, with the tree as its source
   * (`treeSource`). A body (`tree`) is a rigid body in the heavy-debris world when there is one;
   * `lay` puts it straight into the permanent debris field where it lies (an uprooted tree whose
   * fall reaches nothing). The rest join the pool like any spawn (the cap's rules apply).
   */
  shedTree(kind: DebrisKind, def: DebrisKindDef, pos: Vec3, q: Q, time: number, represents: number, source: number, o: { body?: TreeBody; lay?: boolean; angVel?: Vec3; detail?: boolean } = {}): Piece {
    const { body, lay } = o;
    const p = this.makePiece({ id: source, x: pos.x, z: pos.z } as Building, kind, def, { ...pos }, q, DEBRIS_COLORS[kind] ?? 0x5b4636, represents, time);
    if (body) p.tree = body;
    if (o.angVel) p.angVel = { ...o.angVel };
    const m = def.mass * represents;
    this.massSpawned += m;
    this.massBySource.set(source, (this.massBySource.get(source) ?? 0) + m);
    if (lay) {
      p.grounded = true;
      p.restedAt = time;
      this.settle(p);
      return p;
    }
    if (body && this.isHeavy(p)) {
      p.rigid = true;
      this.pieces.push(p);
      // A body in a detail zone's structure world (Spec 15 v1.5): the sim keeps its pose.
      if (!o.detail) this.heavy!.take(p, { id: source, x: pos.x, z: pos.z } as Building, time);
      return p;
    }
    this.add(p);
    return p;
  }

  /** Release the pieces for one component failure (Spec 04 v1.4). */
  spawnFrom(b: Building, rec: FailureRecord, time = rec.time): void {
    const rng = this.rng;
    // `topple`: a standing piece that tips over about its base edge, toward `d` (its height `h`).
    const out: { p: Piece; rubble?: () => boolean | void; launched?: boolean; topple?: { d: Vec3; h: number } }[] = [];
    // The walls round the rooms on the slab: to the eave, or to a two-story home's upper floor.
    const H = lowerWall(b);
    const up: Vec3 = { x: 0, y: 1, z: 0 };
    this.releaseLodged(b, rec);
    this.dropFromHouse(b, rec.part, rec.index, time);
    if (this.aloftOn && (rec.part === "wallPanel" || rec.part === "roofDeck" || rec.part === "roofBay")) this.releaseLight(b, rec, time);

    // Representative pieces (shingles, siding, glass, studs, chunks).
    for (const [kind, count] of SPAWN_TABLE[rec.part]) {
      const represents = Math.max(realCount(b, rec, kind) / count, 1);
      for (let i = 0; i < count; i++) {
        // Where it tears off, and how it lies there (Spec 10 v0.5): siding and glass in the
        // wall's plane, shingles along the roof slope, just outside the surface. Heights are
        // above the slab top, as the house is drawn.
        let l: Vec3;
        let q: Q | null = null;
        if (rec.part === "siding" || rec.part === "window") {
          const panel = b.panels[rec.part === "siding" ? rec.index : b.panes[rec.index]!.panel]!;
          const n = LOCAL_NORMALS[panel.face]!;
          const t = faceTangent(panel.face);
          const base = SLAB + panelBase(b, panel);
          const c =
            rec.part === "siding"
              ? panelCenter(b, { ...panel, u: panel.u + (rng() - 0.5) * panel.len * 0.8 }, base + 0.3 + rng() * (panelHeight(b, panel) - 0.6))
              : panelCenter(b, { ...panel, u: panel.u + (rng() - 0.5) * LAYOUT.paneSize * 0.8 }, base + LAYOUT.paneSill + LAYOUT.paneSize / 2 + (rng() - 0.5) * LAYOUT.paneSize * 0.8);
          const off = SPAWN_OFFSET + DEBRIS_KINDS[kind].dims[2];
          l = { x: c.x + n.x * off, y: c.y, z: c.z + n.z * off };
          const xw = dirWorld(b, t.x, 0, t.z);
          const nw = dirWorld(b, n.x, 0, n.z);
          q = quatFromBasis(xw, nw, cross(xw, nw));
        } else if (rec.part === "roofCover") {
          const sec = b.sections[rec.index]!;
          const g = sectionGeometry(b, b.nx, sec);
          const pitch = Math.atan2(b.roofRise, b.depth / 2);
          // Outward roof normal (local): up and toward the slope's eave.
          const nl = { x: 0, y: Math.cos(pitch), z: sec.slope * Math.sin(pitch) };
          const off = SPAWN_OFFSET + DEBRIS_KINDS[kind].dims[2];
          l = { x: g.center.x + (rng() - 0.5) * g.width * 0.8, y: SLAB + g.center.y + nl.y * off, z: g.center.z + nl.z * off };
          const xw = dirWorld(b, 1, 0, 0);
          const nw = dirWorld(b, nl.x, nl.y, nl.z);
          q = quatFromBasis(xw, nw, cross(xw, nw));
        } else if (EXTRA_PARTS.has(rec.part)) {
          l = extraSpot(b, rec, rng);
        } else {
          l = { x: (rng() - 0.5) * b.width, y: SLAB + 0.3 + rng() * (H - 0.3) * (rec.part === "sweep" ? 0.2 : 1), z: (rng() - 0.5) * b.depth };
        }
        const pos = toWorld(b, l.x, l.y, l.z);
        const color = kind === "shingle" ? b.roofColor : kind === "siding" ? b.wallColor : DEBRIS_COLORS[kind] ?? 0x999999;
        out.push({ p: this.makePiece(b, kind, DEBRIS_KINDS[kind], pos, q, color, represents, time) });
      }
    }

    // Component-shaped pieces.
    if (rec.part === "contents" && b.extras?.contents[rec.index]) {
      // A group of contents (Spec 14 v1.3): one piece of its mean item, standing for all of
      // them, on the floor where they stood.
      const g = b.extras.contents[rec.index]!;
      const n = 1;
      const each = g.mass / g.count;
      const [L, W, T] = g.dims;
      const def = g.kind === "mattress" ? sheet(DEBRIS_KINDS.mattress.label, L, W, T, each) : compact(DEBRIS_KINDS[g.kind].label, L, W, T, each);
      for (let k = 0; k < n; k++) {
        const l = { x: g.x + (rng() * 2 - 1) * g.hx * 0.8, y: SLAB + T / 2, z: g.z + (rng() * 2 - 1) * g.hz * 0.8 };
        const p = this.makePiece(b, g.kind, def, toWorld(b, l.x, l.y, l.z), quatFromBasis(dirWorld(b, 1, 0, 0), dirWorld(b, 0, 1, 0), dirWorld(b, 0, 0, 1)), DEBRIS_COLORS[g.kind] ?? 0x999999, g.count / n, time);
        if (g.goods > 0) p.goods = g.goods / g.count;
        out.push({ p, rubble: () => true });
      }
    }
    if (rec.part === "porch" && b.extras?.porch) {
      // The porch roof lifts off as one sheet (Spec 14), tilted at its 2:12 pitch.
      const p = b.extras.porch;
      const def = sheet("Porch roof", p.w, p.d + 0.3, 0.2, p.mass);
      const xw = dirWorld(b, 1, 0, 0);
      const pitch = Math.atan(2 / 12);
      const nw = dirWorld(b, 0, Math.cos(pitch), -Math.sin(pitch));
      const pos = toWorld(b, p.x, SLAB + H - 0.35, p.z);
      out.push({ p: this.makePiece(b, "porchRoof", def, pos, quatFromBasis(xw, nw, cross(xw, nw)), b.roofColor, 1, time) });
    } else if (rec.part === "wallPanel") {
      const panel = b.panels[rec.index]!;
      const n = LOCAL_NORMALS[panel.face]!;
      const t = faceTangent(panel.face);
      const H = panelHeight(b, panel);
      const foot = panelBase(b, panel);
      const c = panelCenter(b, panel, SLAB + foot + H / 2);
      const xw = dirWorld(b, t.x, 0, t.z);
      const nw = dirWorld(b, n.x, 0, n.z);
      const mass = AREAL_MASS.wallPanel * panel.len * H;
      const def = sheet("Wall panel", panel.len, H, 0.15, mass);
      const p = this.makePiece(b, "wallPanel", def, toWorld(b, c.x, c.y, c.z), quatFromBasis(xw, nw, up), b.wallColor, 1, time);
      // Pushed in → topples inward; pulled out → outward.
      const fall = rec.sign >= 0 ? -1 : 1;
      p.vel = { x: fall * 1.5 * nw.x, y: 0, z: fall * 1.5 * nw.z };
      out.push({
        p,
        topple: { d: { x: fall * nw.x, y: 0, z: fall * nw.z }, h: H },
        rubble: () => {
          if (fall < 0) {
            // Fell inward: flat on the slab.
            p.pos = toWorld(b, c.x + fall * n.x * (H / 2), 0, c.z + fall * n.z * (H / 2));
            p.q = quatFromBasis(xw, up, cross(xw, up));
            return false;
          }
          if (foot > 0) {
            // From an upper story, clear of the wall below.
            p.pos = toWorld(b, c.x + n.x * (H / 2 + 1), 0, c.z + n.z * (H / 2 + 1));
            p.q = quatFromBasis(xw, up, cross(xw, up));
            return false;
          }
          // Fell outward: it pivots on its sill at the slab edge and comes to rest leaning, its
          // base on the slab top and its top on the ground (Spec 10 v0.4).
          const top = IMPACT.slabTop;
          const T = p.def.dims[2];
          const run = Math.sqrt(H * H - top * top);
          const zAxis = { x: (nw.x * run) / H, y: -top / H, z: (nw.z * run) / H };
          let yAxis = cross(zAxis, xw);
          if (yAxis.y < 0) yAxis = { x: -yAxis.x, y: -yAxis.y, z: -yAxis.z };
          // Pivot on the slab's outer edge.
          const base = toWorld(b, c.x + n.x * IMPACT.slabMargin, top, c.z + n.z * IMPACT.slabMargin);
          p.pos = {
            x: base.x + zAxis.x * (H / 2) + yAxis.x * (T / 2),
            y: base.y + zAxis.y * (H / 2) + yAxis.y * (T / 2),
            z: base.z + zAxis.z * (H / 2) + yAxis.z * (T / 2),
          };
          p.q = quatFromBasis(xw, yAxis, cross(xw, yAxis));
          return true;
        },
      });
    } else if (rec.part === "roofDeck" || rec.part === "roofBay") {
      const secs =
        rec.part === "roofDeck"
          ? [b.sections[rec.index]!]
          : b.sections.filter((s) => s.col === rec.index && !s.deck);
      // A bay releases one panel per slope (both rows together); a deck failure one section.
      const groups = rec.part === "roofDeck" ? [secs] : [-1, 1].map((sl) => secs.filter((s) => s.slope === sl)).filter((g) => g.length);
      for (const g of groups) {
        const geos = g.map((s) => sectionGeometry(b, b.nx, s));
        const len = geos.reduce((a, x) => a + x.length, 0);
        const cx = geos.reduce((a, x) => a + x.center.x, 0) / geos.length;
        const cy = geos.reduce((a, x) => a + x.center.y, 0) / geos.length;
        const cz = geos.reduce((a, x) => a + x.center.z, 0) / geos.length;
        const width = geos[0]!.width;
        const pitch = geos[0]!.pitch;
        const covered = g.some((s) => !s.cover);
        const areal = rec.part === "roofBay" ? AREAL_MASS.roofPanel : AREAL_MASS.deckSection;
        const def = sheet(rec.part === "roofBay" ? "Roof section" : "Roof deck section", width, len, rec.part === "roofBay" ? 0.25 : 0.05, areal * width * len);
        const xw = dirWorld(b, 1, 0, 0);
        // Down-slope direction along the slope: local (0, −sin, ±cos) rotated by yaw.
        const slopeDir = dirWorld(b, 0, -Math.sin(Math.abs(pitch)), Math.sign(pitch) * Math.cos(pitch));
        const normal = cross(slopeDir, xw);
        const yAxis = normal.y >= 0 ? normal : { x: -normal.x, y: -normal.y, z: -normal.z };
        const zAxis = cross(xw, yAxis);
        const p = this.makePiece(
          b,
          rec.part === "roofBay" ? "roofPanel" : "deckSheet",
          def,
          toWorld(b, cx, SLAB + cy, cz),
          quatFromBasis(xw, yAxis, zAxis),
          covered ? b.roofColor : DEBRIS_COLORS.osb!,
          1,
          time,
        );
        // Lifted off (sign ≥ 0): uplift beat its connections and weight, so it leaves the house
        // moving. Net uplift force over its area accelerates it through ~0.5 m of lift; it also
        // picks up about a third of the wind's horizontal speed as it tears free.
        // Collapsed (sign < 0): a bearing wall fell, so it drops onto the slab.
        const lifted = rec.part === "roofDeck" || rec.sign >= 0;
        if (lifted) {
          const accel = (Math.max(rec.load, 0) * width * len) / def.mass;
          p.vel = { x: 0.3 * rec.wind.x, y: Math.sqrt(2 * accel * 0.5), z: 0.3 * rec.wind.z };
        }
        out.push({
          p,
          launched: lifted,
          rubble: () => {
            p.pos = toWorld(b, cx, 0.3, cz * 0.6);
            p.q = quatFromBasis(xw, up, cross(xw, up));
          },
        });
      }
      if (rec.part === "roofBay" && secs.length === 0) {
        // Deck already gone: bare rafters.
        for (const sl of [-1, 1])
          for (let i = 0; i < 2; i++) {
            const lx = -b.width / 2 + (rec.index + 0.3 + 0.4 * i) * (b.width / b.nx);
            const pos = toWorld(b, lx, b.wallHeight + b.roofRise / 2, (sl * b.depth) / 4);
            out.push({ p: this.makePiece(b, "rafter", DEBRIS_KINDS.rafter, pos, null, DEBRIS_COLORS.rafter!, 1, time) });
          }
      }
    } else if (rec.part === "floor") {
      // A two-story home's upper floor comes down (Spec 22), in a section per roof column, inside
      // the walls still standing: dropping from where it was.
      const W = (b.width - 0.3) / b.nx;
      const D = b.depth - 0.3;
      const zw = dirWorld(b, 0, 0, 1);
      // (The whole floor's mass: out to the walls' faces.)
      const def = sheet("Upper floor section", D, W, TWO_STORY.floorDepth, (TWO_STORY.floorAreal * b.width * b.depth) / b.nx);
      for (let i = 0; i < b.nx; i++) {
        const at = toWorld(b, (i + 0.5 - b.nx / 2) * W, SLAB + TWO_STORY.storyHeight - TWO_STORY.floorDepth / 2, 0);
        out.push({ p: this.makePiece(b, "roofPanel", def, at, quatFromBasis(zw, up, cross(zw, up)), DEBRIS_COLORS.osb!, 1, time), rubble: () => false });
      }
    } else if (rec.part === "garage" && b.garage) {
      const panel = b.panels[b.garage.panel]!;
      const n = LOCAL_NORMALS[panel.face]!;
      const t = faceTangent(panel.face);
      const c = panelCenter(b, panel, SLAB + LAYOUT.garageHeight / 2);
      const xw = dirWorld(b, t.x, 0, t.z);
      const nw = dirWorld(b, n.x, 0, n.z);
      const def = sheet("Garage door", LAYOUT.garageWidth, LAYOUT.garageHeight, 0.05, AREAL_MASS.garageDoor * LAYOUT.garageWidth * LAYOUT.garageHeight);
      const p = this.makePiece(b, "garageDoor", def, toWorld(b, c.x + n.x * 0.1, c.y, c.z + n.z * 0.1), quatFromBasis(xw, nw, up), DEBRIS_COLORS.garagePanel!, 1, time);
      // It falls in (as its rubble lies).
      out.push({ p, topple: { d: { x: -nw.x, y: 0, z: -nw.z }, h: LAYOUT.garageHeight }, rubble: () => {
        p.pos = toWorld(b, c.x - n.x * 1.5, 0, c.z - n.z * 1.5);
        p.q = quatFromBasis(xw, up, cross(xw, up));
      } });
    } else if (rec.part === "partition" || rec.part === "coreRoom") {
      // The wall itself, as panels of at most 4 m where it stood, carrying its mass less the
      // shards above; each tips over in the wind's direction across it (Spec 04 v2.4).
      const walls = interiorWalls(b, rec.part, rec.index);
      const wallMass = walls.reduce((a, w) => a + PARTITION_AREAL * w.len * H, 0);
      const shards = out.reduce((a, { p }) => a + p.def.mass * p.represents, 0);
      const f = Math.max(wallMass - shards, 0) / wallMass;
      for (const w of walls) {
        const n = Math.ceil(w.len / 4 - 1e-9);
        const seg = w.len / n;
        const nw0 = dirWorld(b, w.alongX ? 0 : 1, 0, w.alongX ? 1 : 0);
        const side = nw0.x * rec.wind.x + nw0.z * rec.wind.z < 0 ? -1 : 1;
        const nw = { x: side * nw0.x, y: 0, z: side * nw0.z };
        // Box X (length) along the wall, Y (thickness) along nw, Z (height) up: X = Y × Z.
        const xw = cross(nw, up);
        const nl = { x: side * (w.alongX ? 0 : 1), z: side * (w.alongX ? 1 : 0) };
        for (let i = 0; i < n; i++) {
          const u = -w.len / 2 + (i + 0.5) * seg;
          const lx = w.x + (w.alongX ? u : 0);
          const lz = w.z + (w.alongX ? 0 : u);
          const def = sheet("Interior wall", seg, H, 0.12, PARTITION_AREAL * seg * H * f);
          const p = this.makePiece(b, "wallPanel", def, toWorld(b, lx, SLAB + H / 2, lz), quatFromBasis(xw, nw, up), DRYWALL_COLOR, 1, time);
          p.vel = { x: 1.5 * nw.x, y: 0, z: 1.5 * nw.z };
          out.push({
            p,
            topple: { d: nw, h: H },
            // Point model: flat on the slab, fallen downwind.
            rubble: () => {
              p.pos = toWorld(b, lx + nl.x * (H / 2), 0, lz + nl.z * (H / 2));
              p.q = quatFromBasis(xw, up, cross(xw, up));
              return false;
            },
          });
        }
      }
    } else if (rec.part === "sweep") {
      // The slab is swept: its rubble goes with it, and everything else lying on it in the
      // permanent debris field, other houses' pieces and retired heavy ones included (Spec 04
      // v2.3). Heavy pieces still in the heavy-debris world are swept there.
      // Heavy ones go back to the wind first (v2.4): the heavy world gives them 2 s.
      const take = (r: Piece) => {
        // Paper and insulation resting on it stay in the light ledger's field (Spec 04 v3.2).
        if (r.hidden || r.light) return;
        if (this.isHeavy(r)) {
          this.retake(r, b, time);
          return;
        }
        this.hide(r);
        r.swept = true;
        this.massSwept += r.def.mass * r.represents;
      };
      for (const r of this.rubbleOf.get(b.id) ?? []) take(r);
      const far = Math.hypot(b.width, b.depth) / 2 + IMPACT.slabMargin + 1;
      const reach = far ** 2;
      for (const r of this.settledNear(b.x, b.z, far)) {
        const dx = r.pos.x - b.x;
        const dz = r.pos.z - b.z;
        if (dx * dx + dz * dz < reach && !r.hidden && lyingOnSlab(b, r.pos)) take(r);
      }
      this.settledVersion++;
    }

    // Rubble or flight: can the wind at failure move it at all? (DEB-15)
    for (const { p, rubble, launched, topple } of out) {
      const m = p.def.mass * p.represents;
      this.massSpawned += m;
      this.massBySource.set(b.id, (this.massBySource.get(b.id) ?? 0) + m);
      // Roof pieces that failed in uplift always leave; others drop as rubble if the wind
      // can't move them, or if the active pool is completely full of flying pieces.
      const poolFull = this.poolFull();
      // Heavy pieces are rigid bodies (Spec 04 v2.0): from where they fell, or moving.
      // They fall from where the component stood, never placed where they'd land (v2.4): a wall
      // or garage door tips about its base edge (top edge at HEAVY.toppleSpeed: ω = (s/h)·(up × d),
      // its center moving at s/2 along d); a piece that collapsed drops from where it was.
      if (this.isHeavy(p)) {
        if (topple) {
          const k = HEAVY.toppleSpeed / topple.h;
          p.angVel = { x: k * topple.d.z, y: 0, z: -k * topple.d.x };
          p.vel = { x: (HEAVY.toppleSpeed / 2) * topple.d.x, y: 0, z: (HEAVY.toppleSpeed / 2) * topple.d.z };
        } else if (rubble && !launched && !this.canMove(p, rec.wind)) p.vel = { x: 0, y: 0, z: 0 };
        p.rigid = true;
        this.pieces.push(p);
        this.heavy!.take(p, b, time);
        continue;
      }
      if (rubble && ((!launched && !this.canMove(p, rec.wind)) || poolFull)) {
        // Lying flat on the ground, or on the slab where it fell onto it (unless placed leaning).
        const above = p.pos.y;
        if (!rubble()) {
          p.pos.y = above;
          const onFloor = !!b.floor && overFloor(b, p.pos);
          p.pos.y = (onFloor ? SLAB + floorLevel(b) : overSlab(b, p.pos) ? IMPACT.slabTop : 0) + p.def.dims[2] / 2;
          if (onFloor) this.restOnFloor(p, { near: () => [b] });
        }
        // Not half inside a slab's edge either (its own, or a close neighbor's).
        unbury(p, this.targets ?? { near: () => [b] });
        p.grounded = true;
        p.vel = { x: 0, y: 0, z: 0 };
        p.resting = true;
        p.restedAt = time;
        this.settle(p);
        const list = this.rubbleOf.get(b.id);
        if (list) list.push(p);
        else this.rubbleOf.set(b.id, [p]);
        continue;
      }
      this.add(p);
    }
  }

  /**
   * Mobile home `b` slid off its piers from `prev` (Spec 22 v1.7): the light pieces it carries move
   * with it, flying, resting and settled (`blockShiftCarries`). Heavy bodies are the heavy world's. A pile of settled
   * heavy ones goes along as a pile, and what leaned on one from outside falls (v1.16).
   */
  carryShift(b: BlockBuilding, prev: { x: number; z: number } | null, time: number): Map<Piece, Piece> {
    /** What it moved: the pieces themselves, or a settled one's copy. */
    const took = new Map<Piece, Piece>();
    const dx = (b.shift?.x ?? 0) - (prev?.x ?? 0);
    const dz = (b.shift?.z ?? 0) - (prev?.z ?? 0);
    if (dx === 0 && dz === 0) return took;
    const before = { ...b, shift: prev };
    const reach = (Math.hypot(b.width, b.depth) / 2 + Math.hypot(dx, dz) + 3) ** 2;
    const half = [0, 0, 0];
    /** Where the shift takes piece p, or null if it stays. */
    const to = (p: Piece): Vec3 | null => {
      if (p.hidden || p.rigid) return null;
      const ox = p.pos.x - (b.x + (prev?.x ?? 0));
      const oz = p.pos.z - (b.z + (prev?.z ?? 0));
      if (ox * ox + oz * oz > reach) return null;
      // Stuck in one of its walls or its roof: it goes where that goes.
      if (p.lodgedIn?.startsWith(`${b.id}:`)) return { x: p.pos.x + dx, y: p.pos.y, z: p.pos.z + dz };
      half[0] = p.def.dims[0] / 2;
      half[1] = p.def.dims[1] / 2;
      half[2] = p.def.dims[2] / 2;
      return blockShiftCarries(before, b, p.pos, p.q, half) ? { x: p.pos.x + dx, y: p.pos.y, z: p.pos.z + dz } : null;
    };
    for (const p of this.pieces) {
      const at = to(p);
      if (!at) continue;
      p.pos = at;
      took.set(p, p);
      if (p.resting) {
        p.resting = false;
        p.grounded = false;
        p.restedAt = Infinity;
      }
    }
    // The permanent field is append-only (its mirrors add and hide): a moved piece is hidden
    // and a copy settles where the house took it.
    const moved: Piece[] = [];
    for (let i = 0, n = this.settled.length; i < n; i++) {
      const r = this.settled[i]!;
      const at = to(r);
      if (!at) continue;
      const p = this.replace(r, at, b.id);
      moved.push(p);
      took.set(r, p);
    }
    if (moved.length) {
      this.settledVersion++;
      for (const p of moved) this.settle(p);
      if (this.leaning.size) for (const r of took.keys()) if (r.hidden && this.isHeavy(r)) this.dropFromPiece(r, time);
      for (const p of moved) this.restOnPieces(p);
    }
    return took;
  }
  /** A copy of a settled piece at `at`, which hides it. What finds the old piece finds the copy: its
   *  wall's failure, its slab's sweep. */
  private replace(r: Piece, at: Vec3, building: number): Piece {
    const p: Piece = { ...r, id: this.nextId++, pos: at, vel: { x: 0, y: 0, z: 0 }, q: [...r.q] as Q, gust: { x: 0, y: 0, z: 0 } };
    this.hide(r);
    for (const list of [r.lodgedIn && this.lodged.get(r.lodgedIn), this.rubbleOf.get(building)]) {
      const k = list ? list.indexOf(r) : -1;
      if (list && k >= 0) list[k] = p;
    }
    return p;
  }

  // --- Houses sliding off their foundations (Spec 04 v3.9).
  private readonly slides = new Map<number, SlideRun>();
  /** Where each stood (its shift, m) at the last aloft step. */
  private readonly aloftAt = new Map<Building, { x: number; z: number }>();

  /** Within a sliding house's reach, by the piece's largest extent. */
  private inReach(b: Building, p: Piece): boolean {
    const r = slideReach(b) + p.def.dims[0];
    const dx = p.pos.x - b.x;
    const dz = p.pos.z - b.z;
    return dx * dx + dz * dz < r * r;
  }
  private bySlide(p: Piece): boolean {
    for (const s of this.slides.values()) if (this.inReach(s.b, p)) return true;
    return false;
  }
  /** On a house, against it, or where its slide takes it. (A leaning tree by its stem and crown.) */
  private inWay(b: Building, p: Piece): boolean {
    const s = b.slide!;
    const pad = 0.1;
    const t = p.tree;
    const at = t ? stemProbes(p.pos, p.q, t.stemLen) : [p.pos];
    const half = t ? [t.crownWidth / 2, t.crownWidth / 2, t.crownWidth / 2] : p.def.dims.map((d) => d / 2 + pad);
    // (dims are length, width, thickness; the box's axes length, thickness, width.)
    const box = t ? half : [half[0]!, half[2]!, half[1]!];
    for (let k = 0; k <= 4; k++) {
      const there = shifted(b, { x: (s.x * k) / 4, z: (s.z * k) / 4 });
      if (at.some((q) => boxOverlaps(there, q, p.q, box))) return true;
    }
    return false;
  }
  /** The sliding house a piece the heavy world gives back lies in the way of, if any: it isn't at rest
   *  for good yet. */
  slidingAt(p: Piece): Building | null {
    for (const s of this.slides.values()) if (this.inReach(s.b, p) && (this.inWay(s.b, p) || this.propsUp(s.b, p))) return s.b;
    return null;
  }
  /** On or against a standing part of the house, its eaves included, which leaves (Spec 04 v3.13). */
  private propsUp(b: Building, p: Piece): boolean {
    return this.houseParts(p, [b]).some((h) => h.keys.some((k) => housePartStands(h.b, k)));
  }

  /** House `b`'s anchorage has failed: it is about to slide. Heavy pieces lying on it, against it or in
   *  its way go back to the heavy world, which moves them. */
  startSlide(b: Building, time: number): void {
    const run: SlideRun = { b, near: [], riders: new Map() };
    this.aloftAt.set(b, { x: b.shift?.x ?? 0, z: b.shift?.z ?? 0 });
    this.slides.set(b.id, run);
    for (const p of this.settledNear(b.x, b.z, slideReach(b) + this.settledExtent)) {
      if (p.hidden || !this.inReach(b, p)) continue;
      if (!this.isHeavy(p)) run.near.push(p);
      else if (this.inWay(b, p) || this.propsUp(b, p)) this.retake(p, b, time);
    }
  }

  /** The house has moved on by `b.moving`: what rides on it goes along, and so does what one of its
   *  walls has now reached. */
  stepSlide(b: Building): void {
    const run = this.slides.get(b.id);
    const d = b.moving;
    if (!run || !d) return;
    for (const [p, r] of run.riders) {
      if (p.hidden) run.riders.delete(p);
      else if (r.keys.length && !r.keys.some((k) => housePartStands(b, k))) {
        // What held it is gone: it falls.
        run.riders.delete(p);
        p.riding = undefined;
        p.resting = p.grounded = false;
        p.restedAt = Infinity;
      } else this.ride(b, p, r, d);
    }
    if (b.sweep.failed) return;
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i]!;
      if (!p.resting || p.rigid || p.hidden || p.settleNow || p.riding !== undefined || !this.inReach(b, p)) continue;
      const r = this.reached(b, p, d);
      if (!r) continue;
      p.riding = b.id;
      p.restedAt = Infinity;
      run.riders.set(p, { ...r, settles: false });
      this.ride(b, p, r, d);
    }
    const near = run.near;
    let k = 0;
    for (let i = 0; i < near.length; i++) {
      const s = near[i]!;
      if (s.hidden) continue;
      const r = this.reached(b, s, d);
      if (!r) {
        near[k++] = s;
        continue;
      }
      const p = this.replace(s, { ...s.pos }, b.id);
      this.settledVersion++;
      p.resting = true;
      p.riding = b.id;
      p.restedAt = Infinity;
      const old = this.pieces.length < this.cap ? -1 : this.oldestResting(false);
      if (old < 0) this.pieces.push(p);
      else {
        const o = this.pieces[old]!;
        this.pieces[old] = p;
        this.layToRest(o);
      }
      run.riders.set(p, { ...r, settles: true });
      this.ride(b, p, r, d);
    }
    near.length = k;
  }

  /** The house has stopped: what rode along lies where it is. */
  endSlide(b: Building, time: number): void {
    const run = this.slides.get(b.id);
    if (!run) return;
    this.slides.delete(b.id);
    for (const [p, r] of run.riders) {
      if (p.hidden) continue; // (the next step takes it out)
      p.riding = undefined;
      p.restedAt = time;
      const targets = this.targets ?? { near: () => [b] };
      if (!r.aboard) unbury(p, targets);
      if (r.settles || p.lodgedIn) p.settleNow = true;
      else this.restOnFloor(p, targets);
    }
  }

  /** Does the house, which has just moved by `d`, take along a piece at rest? One stuck in it, on its
   *  roof or its upper floor, or that a standing wall has reached. */
  private reached(b: Building, p: Piece, d: { x: number; z: number }): Omit<Rider, "settles"> | null {
    if (p.lodgedIn !== undefined) return p.lodgedIn.startsWith(`${b.id}:`) ? { keys: [], aboard: true } : null;
    // Where it was on the house before the house moved.
    const was = { x: p.pos.x + d.x, y: p.pos.y, z: p.pos.z + d.z };
    if (b.floor && overFloor(b, was) && was.y < eaveY(b)) return { keys: ["floor"], aboard: true };
    const l = toLocal(b, was);
    if (was.y >= eaveY(b) && Math.abs(l.x) <= b.width / 2 && Math.abs(l.z) <= b.depth / 2) {
      const keys = housePartsTouched(b, was, this.halfAlong(p, b)).filter((k) => k !== "floor" && housePartStands(b, k));
      if (keys.length) return { keys, aboard: true };
    }
    this.extPiece = p;
    const h = clipEnvelope(b, was, p.pos, this.ext);
    if (!h || h.surface.kind === "opening" || h.plane === FLOOR_PLANE) return null;
    // Toward it, not away from it.
    if ((d.x * h.normal.x + d.z * h.normal.z) * (h.entering ? 1 : -1) <= 0) return null;
    return { keys: [DebrisField.lodgeKey(b, h.surface).slice(`${b.id}:`.length)], aboard: false };
  }

  /** Move a piece along with the house; one pushed over the ground keeps to it, up onto a slab and down
   *  off its edge. */
  private ride(b: Building, p: Piece, r: Omit<Rider, "settles">, d: { x: number; z: number }): void {
    const targets = this.targets ?? { near: () => [b] };
    const up = r.aboard ? 0 : p.pos.y - supportHeight(p) - floorUnder(p, targets);
    p.pos.x += d.x;
    p.pos.z += d.z;
    if (r.aboard) {
      // On the house. (One stuck in its wall from outside, taken in over the slab, rides up onto it.)
      p.pos.y = Math.max(p.pos.y, Math.min(floorUnder(p, targets), IMPACT.slabTop) + supportHeight(p));
      return;
    }
    if (up > 0.1) return; // (clear of the ground)
    p.pos.y = floorUnder(p, targets) + Math.max(up, 0) + supportHeight(p);
  }

  /** A heavy piece: a rigid body in the heavy-debris world, when there is one (Spec 04 v2.0). A tree or its top is one at any weight: it is metres long,
   *  and a light piece meets a slab only where its middle is, which for a tree is its foot (Spec 15 v1.26). */
  private isHeavy(p: Piece): boolean {
    return !!this.heavy && p.represents === 1 && (p.def.mass >= HEAVY.minKg || !!p.tree);
  }

  /**
   * Hand a heavy piece resting in the debris field (or just retired to it) back to the heavy-debris
   * world where it lies (Spec 04 v2.4: a swept slab's wind gets it). The old piece is hidden and
   * a new one, the same object, takes its place.
   */
  retake(r: Piece, b: { id: number }, time: number): Piece {
    this.hide(r);
    this.settledVersion++;
    const p: Piece = {
      ...r, id: this.nextId++, pos: { ...r.pos }, vel: { x: 0, y: 0, z: 0 }, q: [...r.q] as Q, gust: { x: 0, y: 0, z: 0 },
      resting: false, grounded: false, hidden: false, restedAt: Infinity, rigid: true,
    };
    // (Not `delete`: it would turn the record into a slow one.)
    p.riding = p.settleNow = p.swept = p.angVel = undefined;
    this.pieces.push(p);
    this.heavy!.take(p, b as Building, time);
    // What lies on it in the permanent field falls once it moves.
    if (this.rigidNow) this.noteRigid(p);
    this.leaningNear(p, (q) => void (q !== r && this.noteOn(q, p)));
    return p;
  }

  /**
   * A box or storage piece hit hard spills its goods (Spec 14 v1.4): a box becomes fines in place;
   * furniture keeps its frame and its goods go on as a fines piece, at its place and speed. Mass
   * moves between pieces, so the ledger (DEB-16) doesn't change.
   */
  spill(p: Piece, time: number): void {
    const g = p.goods ?? 0;
    p.goods = 0;
    if (g <= 0) return;
    if (p.kind === "contentBox" || p.def.mass - g < 0.5) {
      openBox(p);
      return;
    }
    p.def = { ...p.def, mass: p.def.mass - g };
    const fines = DEBRIS_KINDS.fines;
    const m = g * p.represents;
    const pos = { ...p.pos };
    const vel = { x: p.vel.x, y: Math.max(p.vel.y, 0), z: p.vel.z };
    const make = (): Piece => {
      const f = this.launch("fines", pos, vel, [0, 0, 0, 1], time, m / fines.mass, p.sourceId);
      f.color = DEBRIS_COLORS.fines ?? f.color;
      // Not new mass: it was the piece's.
      this.massSpawned -= m;
      this.massBySource.set(p.sourceId, (this.massBySource.get(p.sourceId) ?? 0) - m);
      return f;
    };
    // Mid-step the piece list has holes: the fines join at the step's end.
    if (this.stepping) this.spilled.push(make);
    else make();
  }
  private stepping = false;
  private readonly spilled: (() => Piece)[] = [];

  /** Whether wind w can lift a piece or push it past its holding friction. */
  canMove(p: Piece, w: Vec3): boolean {
    const f = restingForces(p, w);
    return f.up > f.weight || f.drag > DEBRIS.holdFriction * Math.max(f.weight - f.up, 0);
  }

  /**
   * A damage pass's spawns (Spec 04 v2.11): between `beginSpawns` and `endSpawns` the only change
   * to which pooled pieces rest is `add` handing the oldest resting one to the debris field (new
   * pieces start out flying, rubble goes straight to the field), so the resting pieces are
   * listed once, oldest first, instead of the whole pool being scanned for every new piece.
   * Same choices as the scan, in the same order.
   */
  beginSpawns(): void {
    this.spawning = this.listResting;
    this.restQ = null;
  }
  endSpawns(): void {
    this.spawning = false;
    this.restQ = null;
  }
  /** Off: scan the pool for every new piece, as before v2.11 (DEB-33 compares the two). */
  listResting = true;
  private spawning = false;
  private restQ: { list: { i: number; p: Piece }[]; head: number; rigidResting: number } | null = null;

  /** The pass's resting pieces, oldest first (ties: lowest index, as the scan picks). */
  private restingQueue(): { list: { i: number; p: Piece }[]; head: number; rigidResting: number } {
    if (this.restQ) return this.restQ;
    const list: { i: number; p: Piece }[] = [];
    let rigidResting = 0;
    this.pieces.forEach((q, i) => {
      if (!q.resting || q.riding !== undefined) return;
      if (q.rigid) rigidResting++;
      else if (q.restedAt < Infinity) list.push({ i, p: q });
    });
    list.sort((a, b) => a.p.restedAt - b.p.restedAt || a.i - b.i);
    return (this.restQ = { list, head: 0, rigidResting });
  }

  /** The oldest pooled piece resting outside the heavy world, still in place, or −1. */
  private oldestResting(take: boolean): number {
    if (!this.spawning) {
      let oldest = -1;
      let t = Infinity;
      this.pieces.forEach((q, i) => {
        if (q.resting && !q.rigid && q.restedAt < t) {
          t = q.restedAt;
          oldest = i;
        }
      });
      return oldest;
    }
    const Q = this.restingQueue();
    while (Q.head < Q.list.length) {
      const { i, p } = Q.list[Q.head]!;
      if (this.pieces[i] === p && p.resting && !p.rigid) {
        if (take) Q.head++;
        return i;
      }
      Q.head++;
    }
    return -1;
  }

  /** The pool is at its cap and every piece in it is flying. */
  private poolFull(): boolean {
    if (this.pieces.length < this.cap) return false;
    if (!this.spawning) return !this.pieces.some((q) => q.resting && q.riding === undefined);
    return this.restingQueue().rigidResting === 0 && this.oldestResting(false) < 0;
  }

  private add(p: Piece): void {
    if (this.pieces.length < this.cap) {
      this.pieces.push(p);
      return;
    }
    // Freeze the oldest resting piece into the debris field (never erase it).
    const oldest = this.oldestResting(true);
    if (oldest < 0) {
      this.stats.skipped++;
      this.massSkipped += p.def.mass * p.represents;
      return;
    }
    this.layToRest(this.pieces[oldest]!);
    this.pieces[oldest] = p;
  }

  /** Advance all airborne pieces; re-check resting ones near the tornado when asked. */
  /** Pieces beyond this many core radii are advanced every other step (Spec 04 v2.2). */
  farRmax: number = DEBRIS.farStepRmax;
  slowStep: number = DEBRIS.slowStep;
  private stepNo = 0;

  step(dt: number, s: TornadoState, terrain: Terrain, checkResting: boolean, time = 0, cloudBase = Infinity, targets?: ImpactTargets): void {
    this.lastTime = time;
    this.stepNo++;
    this.stepping = true;
    if (targets) this.targets = targets;
    const range = DEBRIS.settleRangeRmax * s.rMax;
    const probe = { x: 0, y: DEBRIS.restSampleHeight as number, z: 0 };
    let airborne = 0;
    let resting = 0;
    let maxSpeed = 0;
    let maxHeight = 0;
    let removed = false;
    const farM = this.farRmax * s.rMax;
    const slow2 = this.slowStep * this.slowStep;
    // (The fastest by its square; its speed is worked out only when it leads.)
    let top2 = -1;
    const faster = (v: Vec3): void => {
      const v2 = v.x * v.x + v.y * v.y + v.z * v.z;
      if (v2 <= top2 * (1 - 1e-12)) return;
      top2 = Math.max(top2, v2);
      maxSpeed = Math.max(maxSpeed, Math.hypot(v.x, v.y, v.z));
    };

    this.rigidNow = null;
    if (this.onPiece.size) this.dropFromPieces(time);
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i]!;
      // Moving in the heavy-debris world (Spec 04 v2.0).
      if (p.rigid) {
        if (p.resting) resting++;
        else {
          airborne++;
          // In the stats as it stands (INST-10), though the heavy engine moves it.
          faster(p.vel);
          maxHeight = Math.max(maxHeight, p.pos.y);
        }
        continue;
      }
      // Retired from it: it stays where it lies, in the permanent debris field.
      if (p.settleNow) {
        if (p.hidden) p.settleNow = undefined;
        else this.layToRest(p);
        this.pieces[i] = null as unknown as Piece;
        removed = true;
        continue;
      }
      // Going along with a sliding house (Spec 04 v3.9).
      if (p.riding !== undefined) {
        p.steppedTo = time + dt;
        if (!p.hidden) resting++;
        else {
          this.pieces[i] = null as unknown as Piece;
          removed = true;
        }
        continue;
      }
      if (p.resting) {
        const near = s.vMax > 0 && Math.hypot(p.pos.x - s.center.x, p.pos.z - s.center.z) < range;
        if (!near) {
          // The tornado has left it behind: move it to the permanent debris field.
          this.settle(p);
          this.pieces[i] = null as unknown as Piece;
          removed = true;
          continue;
        }
        if (checkResting) {
          const floor = targets ? floorUnder(p, targets) : 0;
          probe.x = p.pos.x;
          probe.y = floor + DEBRIS.restSampleHeight;
          probe.z = p.pos.z;
          p.pos.y -= floor;
          wakeIfForced(p, windAt(probe, s, terrain));
          p.pos.y += floor;
        }
        if (p.resting) {
          p.steppedTo = time + dt;
          resting++;
          continue;
        }
      }
      // Far from the core the wind changes slowly: such a piece is advanced every other step,
      // by the time since it last was (Spec 04 v2.2), on alternate steps by its id.
      // (Not beside a sliding house, whose walls move every step: v3.9.) So is a slow one anywhere (v3.17).
      const cx = p.pos.x - s.center.x;
      const cz = p.pos.z - s.center.z;
      const v = p.vel;
      const far = cx * cx + cz * cz > farM * farM || v.x * v.x + v.y * v.y + v.z * v.z < slow2;
      if (far && !(this.slides.size && this.bySlide(p)) && (this.stepNo + (p.stepPhase ?? p.id)) % 2 === 1 && p.steppedTo !== undefined && p.steppedTo >= time - 1e-9) {
        airborne++;
        // Not stepped this time, but airborne all the same: in the stats (INST-10).
        faster(p.vel);
        maxHeight = Math.max(maxHeight, p.pos.y);
        continue;
      }
      const pdt = p.steppedTo === undefined ? dt : Math.min(Math.max(time + dt - p.steppedTo, dt), 2 * dt);
      p.steppedTo = time + dt;
      const r = this.advance(p, pdt, s, terrain, time, cloudBase, targets);
      if (r === GONE) {
        this.pieces[i] = null as unknown as Piece;
        removed = true;
        continue;
      }
      if (r === RESTING) {
        resting++;
        continue;
      }
      airborne++;
      faster(p.vel);
      maxHeight = Math.max(maxHeight, p.pos.y);
    }
    if (removed) {
      let j = 0;
      for (const p of this.pieces) if (p) this.pieces[j++] = p;
      this.pieces.length = j;
    }
    this.stepping = false;
    this.dropOldest();
    // Fines spilled this step join once the list is whole again (Spec 14 v1.4), and are in its counts (BL-105).
    for (const make of this.spilled.splice(0)) {
      const had = this.pieces.length;
      const skipped = this.stats.skipped;
      const p = make();
      if (this.stats.skipped > skipped) continue;
      if (this.pieces.length === had) resting--; // a full pool: it took a resting piece's place
      airborne++;
      faster(p.vel);
      maxHeight = Math.max(maxHeight, p.pos.y);
    }
    Object.assign(this.stats, { airborne, resting, maxSpeed, maxHeight, settled: this.settled.length });
  }

  /** One flight step of one piece over pdt (s): wind, ground, spills, marks, house hits, snags,
   *  bumps, loft and map edge (Spec 04). The regular step and the catch-up of handed-in pieces
   *  (v2.12) both use it. */
  private advance(p: Piece, pdt: number, s: TornadoState, terrain: Terrain, time: number, cloudBase: number, targets: ImpactTargets | undefined): typeof GONE | typeof RESTING | typeof FLYING {
    // The ground under it: a slab top or the ground (Spec 10 v0.2).
    const floor = targets ? floorUnder(p, targets) : 0;
    // A piece lying on the ground feels the wind just above it, as resting pieces do (Spec 04 v1.6).
    const w = windAt(p.grounded ? { x: p.pos.x, y: Math.max(p.pos.y, floor + DEBRIS.restSampleHeight), z: p.pos.z } : p.pos, s, terrain);
    this.updateGust(p, w, pdt, terrain);
    w.x += p.gust.x;
    w.y += p.gust.y;
    w.z += p.gust.z;
    const fx = p.pos.x, fy = p.pos.y, fz = p.pos.z;
    const wasGrounded = p.grounded;
    const v0 = this.marks || p.goods ? Math.hypot(p.vel.x, p.vel.y, p.vel.z) : 0;
    p.pos.y -= floor;
    stepPiece(p, w, pdt);
    p.pos.y += floor;
    // A box or storage piece that lands hard spills its goods as fines (Spec 14 v1.4).
    if (p.goods && !wasGrounded && p.grounded && v0 > CONTENTS.box.openSpeed) this.spill(p, time);
    // Ground marks (Spec 19): a landing on open ground gouges it, a slide streaks it.
    if (this.marks && floor === 0 && p.grounded) {
      if (!wasGrounded) this.marks.landing(p, v0);
      else if (isSliding(p)) this.marks.slide(p, fx, fz);
    }
    // Houses in the way (Spec 10): bounce, break through a window, or lodge.
    if (targets && this.collide(p, { x: fx, y: fy, z: fz }, targets, pdt)) {
      return GONE;
    }
    // Sliding on the floor it started the step on: one that ran off a slab's edge this step
    // (or onto a slab's top) is over a different floor now. It falls from the edge (or the
    // slab's side stopped it) and neither snags nor hits a bump this step: set down on the
    // floor beyond the edge at once, its path would cut through the slab's corner (Spec 10
    // v0.19, BL-001).
    if (isSliding(p) && (!targets || floorUnder(p, targets) === floor)) {
      const d = Math.hypot(p.vel.x, p.vel.z) * pdt;
      // Chance to catch on an obstacle grows with distance slid (mean free path by terrain).
      if (this.rng() < 1 - Math.exp(-d / tableAt(DEBRIS.snagDistance, terrain, p.pos.x, p.pos.z))) {
        // Laid flat on what it was sliding on: the slab top or the ground.
        p.pos.y -= floor;
        snag(p);
        p.pos.y += floor;
      } else {
        // Rough ground: a bump may hop it into the wind (Spec 04 v1.7).
        bumpKick(p, d, tableAt(DEBRIS.bumpSpacing, terrain, p.pos.x, p.pos.z), this.rng);
      }
    }
    // Nothing stays buried in a slab (a bounce at a wall's base, tumbling, snagging, spawning).
    if (targets) unbury(p, targets);
    const lofted = p.pos.y > cloudBase;
    if (lofted || this.offMap(p.pos)) {
      // Into the storm (Spec 04 v3.0: the aloft pool, or untracked as in v2), or off the map.
      if (lofted) this.loft(p);
      else {
        this.massLeftMap += p.def.mass * p.represents;
        this.onGone?.(p, "leftMap");
      }
      return GONE;
    }
    if (p.resting) {
      p.restedAt = time;
      if (floor > IMPACT.slabTop) {
        this.restOnRoof(p, targets!);
        this.restOnFloor(p, targets);
      }
      return RESTING;
    }
    return FLYING;
  }

  /**
   * A piece handed in from the detail zone (Spec 04 v2.12, Spec 09 v0.22) with its state at the
   * end of an earlier step: stepped by itself through `missed` (each 1/60 s step it wasn't here,
   * with the tornado as it was), then into the pool like a new spawn. Null if it is gone first
   * (lofted, off the map, lodged) or the pool skips it.
   */
  adopt(h: HandIn, missed: readonly PastStep[], dt: number, terrain: Terrain, targets?: ImpactTargets): Piece | null {
    const t0 = missed.length ? missed[0]!.time : this.lastTime;
    const p = this.makePiece({ id: h.source, x: h.pos.x, z: h.pos.z } as Building, "osb", h.def, { ...h.pos }, [h.q[0], h.q[1], h.q[2], h.q[3]], h.color, h.represents, t0);
    p.vel = { ...h.vel };
    p.spin = h.spin;
    p.liftRoll = h.liftRoll;
    p.gust = { ...h.gust };
    if (h.grounded) p.grounded = true;
    if (h.goods) p.goods = h.goods;
    const m = h.def.mass * h.represents;
    this.massSpawned += m;
    this.massBySource.set(h.source, (this.massBySource.get(h.source) ?? 0) + m);
    if (targets) this.targets = targets;
    for (const st of missed) {
      // (The regular step's time step, to the last bit.)
      const pdt = p.steppedTo === undefined ? dt : Math.min(Math.max(st.time + dt - p.steppedTo, dt), 2 * dt);
      p.steppedTo = st.time + dt;
      if (this.advance(p, pdt, st.tornado, terrain, st.time, st.cloudBase, targets) === GONE) return null;
    }
    const before = this.stats.skipped;
    this.add(p);
    return this.stats.skipped === before ? p : null;
  }

  /** Pieces stuck through house surfaces, by surface key (Spec 10). */
  private readonly lodged = new Map<string, Piece[]>();

  /** Key of the surface a piece lodges in: wall panels (and their garage door), gables, roof sections. */
  private static lodgeKey(b: Building, s: Surface): string {
    return s.kind === "gable" ? `${b.id}:g:${s.face}` : s.kind === "roof" ? `${b.id}:r:${s.index}` : `${b.id}:w:${s.index}`;
  }

  /** A component of a detailed house's stand-in is gone (Spec 10 v0.12): what was stuck in it
   *  falls free, as when a component house's part fails. */
  releaseSurface(b: Building, part: FailureRecord["part"], index: number, time = 0): void {
    this.releaseLodged(b, { part, index });
    this.dropFromHouse(b, part, index, time);
  }

  /** A piece at rest on a two-story home's upper floor (Spec 22): it falls with the floor. */
  private restOnFloor(p: Piece, targets: ImpactTargets | undefined): void {
    for (const b of targets?.near(p.pos.x, p.pos.z) ?? []) if (b.floor && overFloor(b, p.pos)) return this.noteRoof(p, `${b.id}:floor`);
  }

  /** A failed component lets the pieces stuck in it fall free. */
  private releaseLodged(b: Building, rec: Pick<FailureRecord, "part" | "index">): void {
    if (!this.lodged.size) return;
    // (A piece stuck in a garage door is keyed by its wall.)
    this.releaseKeys(this.houseKeys(b, rec.part, rec.index, this.lodged).map((k) => k.replace(/:d:(\d+)$/, ":w:$1")));
  }
  /** What a house's failure takes, as keys of `held` (every one of the house's, for its sweep). */
  private houseKeys(b: Building, part: FailureRecord["part"], index: number, held: ReadonlyMap<string, unknown>): string[] {
    const own = `${b.id}:`;
    return failedHouseKeys(b, part, index).flatMap((k) => (k === ALL_HOUSE ? [...held.keys()].filter((q) => q.startsWith(own)) : [own + k]));
  }
  /** The heavy pieces the field holds on or against a house's failed part fall (Spec 04 v3.8, DEB-49). */
  private dropFromHouse(b: Building, part: FailureRecord["part"], index: number, time: number): void {
    if (this.onRoof.size) for (const k of this.houseKeys(b, part, index, this.onRoof)) this.dropFromRoof(k, b, time);
  }

  private releaseKeys(keys: readonly string[]): void {
    for (const k of keys) {
      const list = this.lodged.get(k);
      if (!list) continue;
      this.lodged.delete(k);
      for (const p of list) {
        if (p.hidden) continue;
        this.hide(p);
        this.settledVersion++;
        this.stats.lodged--;
        this.add({
          ...p, id: this.nextId++, pos: { ...p.pos }, vel: { x: 0, y: 0, z: 0 }, q: [...p.q] as Q, gust: { x: 0, y: 0, z: 0 },
          resting: false, grounded: false, hidden: false, lodgedIn: undefined, riding: undefined, contact: undefined, restedAt: Infinity,
        });
      }
    }
  }

  /**
   * Test a piece's step against the houses near it (Spec 10). Returns true if it lodged (it
   * has moved to the debris field).
   */
  /** The piece collide() is testing, and its extent function (one closure, not one per call). */
  private extPiece: Piece | null = null;
  private readonly ext: Extent = (n) => halfExtentAlong(this.extPiece!, n);
  private collide(p: Piece, start: Vec3, targets: ImpactTargets, dt: number): boolean {
    let from = start;
    const seg = Math.hypot(p.pos.x - from.x, p.pos.z - from.z);
    const reach = p.def.dims[0] / 2 + seg + 0.5;
    this.extPiece = p;
    const ext = this.ext;
    let best: EnvelopeHit | null = null;
    let house: Building | null = null;
    for (const site of targets.near(p.pos.x, p.pos.z, Math.min(from.y, p.pos.y) - reach)) {
      const b = site;
      // A house sliding off its slab (Spec 04 v3.9): the step as the house sees it, from where the
      // piece stood on it before it moved.
      const m = b.moving;
      from = m ? { x: start.x + (m.x * dt) / m.dt, y: start.y, z: start.z + (m.z * dt) / m.dt } : start;
      // (Lengths that are only compared: without `Math.hypot`'s guard, several times its speed.)
      const dx = p.pos.x - b.x;
      const dz = p.pos.z - b.z;
      const far = Math.sqrt(b.width * b.width + b.depth * b.depth) / 2 + 2.5 + reach;
      if (dx * dx + dz * dz > far * far) continue;
      // Every house keeps its slab: its sides stop pieces low on the ground like a curb.
      if (Math.min(p.pos.y, from.y) < IMPACT.slabTop + p.def.dims[0]) {
        const sh = clipSlab(b, start, p.pos, ext);
        if (sh && !sh.top) {
          const vn = -(p.vel.x * sh.normal.x + p.vel.y * sh.normal.y + p.vel.z * sh.normal.z);
          if (vn > 0) {
            bounce(p, sh.point, sh.normal, vn);
            // Not out through a standing wall of the house: up onto the slab (Spec 10 v0.23).
            if (wallBetween(b, from, p.pos)) {
              p.pos = { x: from.x, y: Math.max(from.y, IMPACT.slabTop + supportHeight(p)), z: from.z };
              p.vel.y = Math.max(p.vel.y, 0);
            }
            return false;
          }
        }
      }
      // A detailed house: its stand-in (Spec 10 v0.7), what stands in the detail physics.
      const e = site.detail ? site.standIn : site;
      if (!e || !hasEnvelope(e)) continue;
      if (p.pos.y > e.wallHeight + e.roofRise + reach && from.y > e.wallHeight + e.roofRise + reach) continue;
      const h = clipEnvelope(e, from, p.pos, ext);
      if (h && (!best || h.t < best.t)) {
        best = h;
        house = e;
      }
    }
    from = start;
    const near = targets.blocksNear?.(p.pos.x, p.pos.z);
    if (near && near.length) {
      let hit: BlockHit | null = null;
      let at: BlockBuilding | null = null;
      for (const k of near) {
        if (!nearBlock(k, p.pos.x, Math.min(p.pos.y, from.y), p.pos.z, reach + p.def.dims[1])) continue;
        const h = clipBlock(k, from, p.pos, ext);
        // Already over its flat roof: that was its floor this step (floorUnder). Not over a hole in it, where
        // the floor is a story down.
        if (h && h.entering && isRoofPlane(h.plane) && !k.rise && k.cells[floorCellUnder(k, from)]?.story === 0) continue;
        if (h && (!hit || h.t < hit.t)) {
          hit = h;
          at = k;
        }
      }
      if (hit && at && !(best && best.surface.kind !== "opening" && best.t <= hit.t)) {
        const stuck = this.hitBlock(p, from, at, hit);
        // (Set off one bin of a row, not into the next: they stand closer than a long piece is.)
        if (!stuck) for (const k of near) if (k !== at && isRound(k)) keepOff(p, from, k);
        return stuck;
      }
    }
    if (!best || !house || best.surface.kind === "opening") return false;
    const m = house.moving;
    if (!m) return this.hitHouse(p, from, house, best);
    // A moving wall meets it at the speed between them (Spec 04 v3.9).
    const vx = m.x / m.dt;
    const vz = m.z / m.dt;
    p.vel.x -= vx;
    p.vel.z -= vz;
    const stuck = this.hitHouse(p, { x: from.x + vx * dt, y: from.y, z: from.z + vz * dt }, house, best);
    p.vel.x += vx;
    p.vel.z += vz;
    return stuck;
  }

  /** What a piece does at a house's surface: bounce, break through or lodge (true). Its velocity is
   *  that relative to the house. */
  private hitHouse(p: Piece, from: Vec3, b: Building, best: EnvelopeHit): boolean {
    // The surface's normal toward the piece's side.
    const n = best.entering ? best.normal : { x: -best.normal.x, y: -best.normal.y, z: -best.normal.z };
    const vn = -(p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z);
    if (vn <= 0) {
      // Its step went into the surface but its velocity no longer does: a landing in the same
      // step took that speed (v0.19). It stops at the surface, with nothing to impart: no
      // impact, no bounce.
      if ((p.pos.x - from.x) * n.x + (p.pos.y - from.y) * n.y + (p.pos.z - from.z) * n.z < 0) bounce(p, best.point, n, 0, 0);
      return false;
    }
    if (!best.entering) {
      // From inside: the standing envelope keeps it in, no damage.
      bounce(p, best.point, n, vn);
      // In through an opening and out against a standing surface in one step: it stays on its
      // own path, just short of that surface (v0.18). Set off by its box instead, a long piece's
      // center could jump across the standing wall beside the opening; still touching, it is
      // pushed clear from inside next step.
      if (best.cut) p.pos = { x: best.point.x + n.x * 0.01, y: Math.max(best.point.y + n.y * 0.01, 0), z: best.point.z + n.z * 0.01 };
      return false;
    }
    // Held against this surface (Spec 10 v0.18): a press, not a new impact.
    if (!arrives(p, b.id, best.plane, this.lastTime)) {
      bounce(p, best.point, n, vn, 0);
      this.stats.pressed++;
      this.onPress?.(b, p);
      return false;
    }
    const m: Missile = { label: p.def.label, family: p.def.family, mass: p.def.mass, dims: p.def.dims };
    const own = resolveImpact(b, best.surface, m, vn, this.rng, true, best.local);
    if (own) {
      b.impacts.push(own.impact);
      this.stats.impacts++;
      this.onImpact?.(b, own.impact, p);
    }
    // Representative copies hit around the same point (Spec 10).
    const copies = Math.min(Math.round(p.represents), IMPACT.maxCopies) - 1;
    if (copies > 0 && best.plane !== FLOOR_PLANE) {
      const o = p.origin ?? { x: best.point.x, z: best.point.z };
      const sigma = Math.min(Math.max(IMPACT.copyScatter * Math.hypot(best.point.x - o.x, best.point.z - o.z), IMPACT.copyScatterMin), IMPACT.copyScatterMax);
      const pn = planesOf(b)[best.plane]!.n;
      // In-plane basis: t1 = n × up (or x), t2 = n × t1.
      let t1 = { x: -pn.z, y: 0, z: pn.x };
      const l1 = Math.hypot(t1.x, t1.z);
      t1 = l1 > 1e-6 ? { x: t1.x / l1, y: 0, z: t1.z / l1 } : { x: 1, y: 0, z: 0 };
      const t2 = { x: pn.y * t1.z - pn.z * t1.y, y: pn.z * t1.x - pn.x * t1.z, z: pn.x * t1.y - pn.y * t1.x };
      for (let k = 0; k < copies; k++) {
        const a = this.normal() * sigma;
        const c = this.normal() * sigma;
        const l = { x: best.local.x + a * t1.x + c * t2.x, y: best.local.y + a * t1.y + c * t2.y, z: best.local.z + a * t1.z + c * t2.z };
        if (!insideLocal(b, l, 1e-6, best.plane)) continue; // off the envelope: a miss
        const r = resolveImpact(b, surfaceAt(b, best.plane, l), m, vn, this.rng, false, l);
        if (r) {
          b.impacts.push(r.impact);
          this.stats.impacts++;
          this.onImpact?.(b, r.impact, p);
        }
      }
    }
    // A detailed house's stand-in takes lodged pieces like any house (Spec 10 v0.12); they fall
    // free when the stand-in shows that surface gone (releaseSurface).
    const response = own?.response ?? "bounce";
    const speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
    const dir = speed > 1e-9 ? { x: p.vel.x / speed, y: p.vel.y / speed, z: p.vel.z / speed } : { x: -n.x, y: -n.y, z: -n.z };
    if (response === "through") {
      p.pos = { x: best.point.x + dir.x * 0.05, y: best.point.y + dir.y * 0.05, z: best.point.z + dir.z * 0.05 };
      p.vel = { x: p.vel.x * IMPACT.throughGlassKeep, y: p.vel.y * IMPACT.throughGlassKeep, z: p.vel.z * IMPACT.throughGlassKeep };
      p.grounded = false;
      return false;
    }
    if (response === "lodge") {
      this.lodge(p, best.point, dir, DebrisField.lodgeKey(b, best.surface));
      return true;
    }
    bounce(p, best.point, n, vn);
    return false;
  }

  /** Stuck through a surface along its flight, the tip just inside. */
  private lodge(p: Piece, point: Vec3, dir: Vec3, key: string): void {
      const back = p.def.dims[0] / 2 - IMPACT.lodgeDepth;
      p.pos = { x: point.x - dir.x * back, y: point.y - dir.y * back, z: point.z - dir.z * back };
      const ref = Math.abs(dir.y) < 0.95 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      const d = ref.x * dir.x + ref.y * dir.y + ref.z * dir.z;
      let yv = { x: ref.x - d * dir.x, y: ref.y - d * dir.y, z: ref.z - d * dir.z };
      const yl = Math.hypot(yv.x, yv.y, yv.z);
      yv = { x: yv.x / yl, y: yv.y / yl, z: yv.z / yl };
      p.q = quatFromBasis(dir, yv, cross(dir, yv));
      p.grounded = false;
      p.restedAt = this.lastTime;
      p.lodgedIn = key;
      const list = this.lodged.get(key);
      if (list) list.push(p);
      else this.lodged.set(key, [p]);
      this.stats.lodged++;
      this.stats.lodgedTotal++;
      this.settle(p);
  }

  /** What a piece does at a typed building's surface (Spec 22, Debris): as at a house's. True if
   *  it lodged. */
  private hitBlock(p: Piece, from: Vec3, b: BlockBuilding, h: BlockHit): boolean {
    const n = h.entering ? h.normal : { x: -h.normal.x, y: -h.normal.y, z: -h.normal.z };
    const vn = -(p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z);
    if (vn <= 0) {
      if ((p.pos.x - from.x) * n.x + (p.pos.y - from.y) * n.y + (p.pos.z - from.z) * n.z < 0) {
        bounce(p, h.point, n, 0, 0);
        keepOff(p, from, b);
      }
      return false;
    }
    if (!h.entering) {
      bounce(p, h.point, n, vn);
      if (h.cut) p.pos = { x: h.point.x + n.x * 0.01, y: Math.max(h.point.y + n.y * 0.01, 0), z: h.point.z + n.z * 0.01 };
      else keepOff(p, from, b);
      return false;
    }
    if (!arrives(p, b.id, h.plane, this.lastTime)) {
      bounce(p, h.point, n, vn, 0);
      keepOff(p, from, b);
      this.stats.pressed++;
      return false;
    }
    const m: Missile = { label: p.def.label, family: p.def.family, mass: p.def.mass, dims: p.def.dims };
    const own = resolveBlockImpact(b, h.surface, m, vn, this.rng);
    this.takeBlockImpact(b, own.impact);
    // Representative copies land around the same point: only glass cares about them.
    const copies = Math.min(Math.round(p.represents), IMPACT.maxCopies) - 1;
    if (copies > 0 && h.plane < 4) {
      const o = p.origin ?? { x: h.point.x, z: h.point.z };
      const sigma = Math.min(Math.max(IMPACT.copyScatter * Math.hypot(h.point.x - o.x, h.point.z - o.z), IMPACT.copyScatterMin), IMPACT.copyScatterMax);
      const t = faceTangent(h.plane);
      const half = (h.plane % 2 === 0 ? b.depth : b.width) / 2;
      const u0 = t.x * h.local.x + t.z * h.local.z;
      for (let k = 0; k < copies; k++) {
        const u = u0 + this.normal() * sigma;
        const y = h.local.y + this.normal() * sigma;
        if (Math.abs(u) > half || y < b.floorY || y > b.height) continue;
        const l = { x: t.x * u + (t.x ? 0 : h.local.x), y, z: t.z * u + (t.z ? 0 : h.local.z) };
        this.takeBlockImpact(b, resolveBlockImpact(b, blockSurfaceAt(b, h.plane, l), m, vn, this.rng, false).impact);
      }
    }
    const speed = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
    const dir = speed > 1e-9 ? { x: p.vel.x / speed, y: p.vel.y / speed, z: p.vel.z / speed } : { x: -n.x, y: -n.y, z: -n.z };
    if (own.response === "through") {
      p.pos = { x: h.point.x + dir.x * 0.05, y: h.point.y + dir.y * 0.05, z: h.point.z + dir.z * 0.05 };
      p.vel = { x: p.vel.x * IMPACT.throughGlassKeep, y: p.vel.y * IMPACT.throughGlassKeep, z: p.vel.z * IMPACT.throughGlassKeep };
      p.grounded = false;
      return false;
    }
    if (own.response === "lodge") {
      this.lodge(p, h.point, dir, `${b.id}:${h.surface.kind === "roof" ? "r" : "w"}:${h.surface.index}`);
      return true;
    }
    bounce(p, h.point, n, vn);
    keepOff(p, from, b);
    return false;
  }

  /** Pieces resting on typed buildings' roofs, by cell, and heavy ones by every part they touch:
   *  they fall when it goes. */
  private readonly onRoof = new Map<string, { p: Piece; x: number; z: number }[]>();
  /** The parts of typed buildings a heavy piece is on or against, standing or not. */
  blockParts(p: Piece, blocks: readonly BlockBuilding[]): { b: BlockBuilding; keys: string[] }[] {
    const out: { b: BlockBuilding; keys: string[] }[] = [];
    for (const b of blocks) {
      const keys = p.tree ? this.treeParts(p, b, (at, half) => blockPartsTouched(b, at, half)) : blockPartsTouched(b, p.pos, this.halfAlong(p, b));
      if (keys.length) out.push({ b, keys });
    }
    return out;
  }
  /** The parts of a building a fallen tree lies on, from its foot to its tip: its stem's, and its crown's, which is what most of
   *  them rest on (Spec 15 v1.19, decision 34). */
  private treeParts(p: Piece, b: Building | BlockBuilding, touched: (at: Vec3, half: Vec3) => string[]): string[] {
    const keys = new Set(stemProbes(p.pos, p.q, p.tree!.stemLen).flatMap((at) => touched(at, STEM_REACH)));
    const own = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }].map((a) => qrot(p.q, a)) as [Vec3, Vec3, Vec3];
    const axes = [dirToWorld(b, { x: 1, y: 0, z: 0 }), { x: 0, y: 1, z: 0 }, dirToWorld(b, { x: 0, y: 0, z: 1 })] as const;
    const dot = (u: Vec3, v: Vec3): number => Math.abs(u.x * v.x + u.y * v.y + u.z * v.z);
    for (const { at, half } of crownSlices(p.pos, p.q, p.tree!)) {
      // (Across the stem a slice is a square on its corner.)
      const [x, y, z] = axes.map((n) => half.x * dot(own[0], n) + half.y * Math.max(dot(own[1], n), dot(own[2], n))) as [number, number, number];
      for (const k of touched(at, { x, y, z })) keys.add(k);
    }
    return [...keys];
  }
  /** A heavy piece handed back at rest: noted under what it is on or against (Spec 22 v1.3). */
  private restOnBlocks(p: Piece, targets?: ImpactTargets): void {
    if (!this.isHeavy(p)) return;
    for (const { b, keys } of this.blockParts(p, targets?.blocksNear?.(p.pos.x, p.pos.z) ?? [])) for (const k of keys) this.noteRoof(p, `${b.id}:${k}`);
  }
  /** The roof sections, walls and gables of houses a heavy piece is on or against, standing or not
   *  (Spec 04 v3.8). A detailed house's are its stand-in's. */
  houseParts(p: Piece, houses: readonly Building[]): { b: Building; keys: string[] }[] {
    const out: { b: Building; keys: string[] }[] = [];
    for (const site of houses) {
      const b = site.detail && site.standIn ? site.standIn : site;
      if (b.sweep.failed) continue;
      const keys = p.tree ? this.treeParts(p, b, (at, half) => housePartsTouched(b, at, half)) : housePartsTouched(b, p.pos, this.halfAlong(p, b));
      if (keys.length) out.push({ b, keys });
    }
    return out;
  }
  private restOnHouses(p: Piece, targets?: ImpactTargets): void {
    if (!this.isHeavy(p)) return;
    for (const { b, keys } of this.houseParts(p, targets?.near(p.pos.x, p.pos.z) ?? [])) for (const k of keys) this.noteRoof(p, `${b.id}:${k}`);
  }
  /** Heavy pieces that rest on or against a vehicle, and where it stood then (Spec 23, VEH-07). */
  private readonly onVehicle = new Map<number, { p: Piece; x: number; z: number; at: Vec3 }[]>();
  private restOnVehicles(p: Piece, targets?: ImpactTargets): void {
    if (!targets?.vehiclesNear || !this.isHeavy(p)) return;
    const stem = p.tree && stemProbes(p.pos, p.q, p.tree.stemLen);
    for (const v of targets.vehiclesNear(p.pos.x, p.pos.z, reachOf(p))) {
      const on = stem ? stem.some((c) => nearVehicle(v, c, STEM_REACH)) || vehicleTouchesTree(v, p, VEHICLE_REACH) : touchesVehicle(p, v, VEHICLE_REACH);
      if (!on) continue;
      const e = { p, x: p.pos.x, z: p.pos.z, at: { ...v.pos } };
      const list = this.onVehicle.get(v.id);
      if (list) list.push(e);
      else this.onVehicle.set(v.id, [e]);
    }
  }
  /** Vehicle `id` is at `pos` now: once it has left, what rested on it or leaned against it falls. */
  vehicleMoved(id: number, pos: Vec3, time: number): void {
    const list = this.onVehicle.get(id);
    if (!list) return;
    const left = (e: { at: Vec3 }) => Math.hypot(pos.x - e.at.x, pos.y - e.at.y, pos.z - e.at.z) > VEHICLE_REACH;
    const gone = list.filter(left);
    if (!gone.length) return;
    const stay = list.filter((e) => !left(e));
    if (stay.length) this.onVehicle.set(id, stay);
    else this.onVehicle.delete(id);
    for (const { p, x, z } of gone) if (!p.hidden && p.resting && !p.rigid && p.pos.x === x && p.pos.z === z) this.retake(p, NO_SOURCE, time);
  }

  /** The heavy ones of `settled` that something holds up, by the cells (`LEAN_CELL`) each reaches into. */
  private readonly leaning = new Map<number, Piece[]>();
  /** This step's pieces in the heavy world and how far each reaches, once someone asks. */
  private rigidNow: { q: Piece[]; at: number[] } | null = null;
  private noteRigid(r: Piece): void {
    this.rigidNow!.q.push(r);
    this.rigidNow!.at.push(r.pos.x, r.pos.z, reachOf(r));
  }
  private leaningNear(p: Piece, f: (q: Piece) => void): void {
    const [a0, a1, b0, b1] = leanCells(p);
    for (let a = a0; a <= a1; a++)
      for (let b = b0; b <= b1; b++)
        for (const q of this.leaning.get(leanKey(a, b)) ?? []) {
          if (q.hidden) continue;
          // (Once each: in the first cell both reach.)
          const c = leanCells(q);
          if (a === Math.max(a0, c[0]) && b === Math.max(b0, c[2])) f(q);
        }
  }
  /** Heavy pieces in the permanent field that rest on or against one still in the heavy world, by that one, and where
   *  on it each lies (its middle, in that one's frame) (Spec 04 v3.12, DEB-53). */
  private readonly onPiece = new Map<Piece, { p: Piece; x: number; z: number; on: Vec3 }[]>();
  /** Off the floor, or tilted: something holds it. */
  private needsProp(p: Piece, targets?: ImpactTargets | null): boolean {
    if (p.tree) return true;
    if (Math.abs(1 - 2 * (p.q[0] * p.q[0] + p.q[2] * p.q[2])) < HEAVY.flatUp) return true;
    return p.pos.y - supportHeight(p) > (targets ? floorUnder(p, targets) : 0) + HEAVY.touchGap;
  }
  private noteOn(p: Piece, on: Piece): void {
    if (!touchesPiece(p, on, VEHICLE_REACH)) return;
    const d = { x: p.pos.x - on.pos.x, y: p.pos.y - on.pos.y, z: p.pos.z - on.pos.z };
    const e = { p, x: p.pos.x, z: p.pos.z, on: qrot([-on.q[0], -on.q[1], -on.q[2], on.q[3]], d) };
    const list = this.onPiece.get(on);
    if (list) list.push(e);
    else this.onPiece.set(on, [e]);
  }
  private restOnPieces(p: Piece): void {
    if (!this.isHeavy(p) || !this.needsProp(p, this.targets)) return;
    // (Where they are and how far they reach as plain numbers: a dozen pieces a step look through 1,900.)
    if (!this.rigidNow) {
      this.rigidNow = { q: [], at: [] };
      for (const r of this.pieces) if (r?.rigid) this.noteRigid(r);
    }
    const { q: Q, at } = this.rigidNow;
    const own = reachOf(p) + VEHICLE_REACH;
    const { x: px, z: pz } = p.pos;
    for (let k = 0, n = Q.length; k < n; k++) {
      const dx = at[3 * k]! - px;
      const dz = at[3 * k + 1]! - pz;
      const far = own + at[3 * k + 2]!;
      if (dx * dx + dz * dz <= far * far && Q[k]!.rigid && !Q[k]!.hidden) this.noteOn(p, Q[k]!);
    }
    const [a0, a1, b0, b1] = leanCells(p);
    for (let a = a0; a <= a1; a++)
      for (let b = b0; b <= b1; b++) {
        const l = this.leaning.get(leanKey(a, b));
        if (l) l.push(p);
        else this.leaning.set(leanKey(a, b), [p]);
      }
  }
  /** A heavy piece is something else now, wherever it lay (a mobile home in pieces): what is at rest on it or against it
   *  falls. (`onPiece` knows only what lies on one still in the heavy world.) */
  private dropFromPiece(on: Piece, time: number): void {
    this.leaningNear(on, (q) => void (q !== on && touchesPiece(q, on, VEHICLE_REACH) && this.retake(q, NO_SOURCE, time)));
  }
  /** What rested on a heavy piece that has moved from under it, or is gone, falls. One that is itself in the permanent
   *  field now lies still: `retake` looks again if it leaves. */
  private dropFromPieces(time: number): void {
    const gone: Piece[] = [];
    for (const [on, list] of this.onPiece) {
      const stay = list.filter(({ p, x, z, on: at }) => {
        if (p.hidden || p.rigid || p.pos.x !== x || p.pos.z !== z) return false;
        const d = qrot(on.q, at);
        const left = on.hidden || Math.hypot(on.pos.x + d.x - x, on.pos.y + d.y - p.pos.y, on.pos.z + d.z - z) > VEHICLE_REACH;
        if (left) gone.push(p);
        return !left;
      });
      if (!stay.length || !on.rigid) this.onPiece.delete(on);
      else if (stay.length < list.length) this.onPiece.set(on, stay);
    }
    for (const p of new Set(gone)) if (!p.hidden) this.retake(p, NO_SOURCE, time);
  }

  /** A resting piece's half extents along a building's axes. */
  private halfAlong(p: Piece, b: Building | BlockBuilding): Vec3 {
    return { x: halfExtentAlong(p, dirToWorld(b, { x: 1, y: 0, z: 0 })), y: supportHeight(p), z: halfExtentAlong(p, dirToWorld(b, { x: 0, y: 0, z: 1 })) };
  }
  private noteRoof(p: Piece, key: string): void {
    const e = { p, x: p.pos.x, z: p.pos.z };
    const list = this.onRoof.get(key);
    if (list) list.push(e);
    else this.onRoof.set(key, [e]);
  }
  private restOnRoof(p: Piece, targets: ImpactTargets): void {
    const on = blockUnder(targets.blocksNear?.(p.pos.x, p.pos.z) ?? [], p.pos);
    if (on) this.noteRoof(p, onKey(on.b, on.cell));
  }
  /** A part is gone: what rested on it or leaned against it falls. */
  private dropFromRoof(key: string, b: { id: number }, time: number): void {
    const list = this.onRoof.get(key);
    if (!list) return;
    this.onRoof.delete(key);
    for (const { p, x, z } of list) {
      if (p.hidden || !p.resting || p.rigid || p.pos.x !== x || p.pos.z !== z) continue;
      if (this.isHeavy(p)) {
        this.retake(p, b, time);
        continue;
      }
      if (this.pieces.includes(p)) {
        p.resting = p.grounded = p.snagged = false;
        p.snagDir = null;
        p.restedAt = Infinity;
        continue;
      }
      // Already in the permanent field: a new piece, the same object, takes its place.
      this.hide(p);
      this.settledVersion++;
      this.add({ ...p, id: this.nextId++, pos: { ...p.pos }, vel: { x: 0, y: 0, z: 0 }, q: [...p.q] as Q, gust: { x: 0, y: 0, z: 0 }, resting: false, grounded: false, snagged: false, snagDir: null, hidden: false, contact: undefined, restedAt: Infinity });
    }
  }

  private takeBlockImpact(b: BlockBuilding, q: BlockImpact | null): void {
    if (!q) return;
    b.impacts.push(q);
    this.stats.impacts++;
  }

  /** Release the pieces of a typed building's failed part (Spec 22, Debris), and what was stuck
   *  in it. */
  spawnFromBlock(b: BlockBuilding, rec: BlockFailure, time = rec.time): void {
    if (this.lodged.size) {
      const bays = b.bays.length;
      if (rec.part === "door") this.releaseKeys(failedPartKeys(b, rec.part, rec.index).map((k) => `${b.id}:${k}`));
      else if (rec.part === "wall" || rec.part === "endWall" || (rec.part === "panel" && rec.index < bays)) this.releaseKeys([`${b.id}:w:${rec.index}`]);
      else if (rec.part === "deck" || rec.part === "roof" || rec.part === "purlin" || rec.part === "panel") this.releaseKeys([`${b.id}:r:${rec.part === "panel" ? rec.index - bays : rec.index}`]);
    }
    if (rec.part === "roll") this.leaveBlock(b, time);
    else if (this.onRoof.size) for (const key of failedPartKeys(b, rec.part, rec.index)) this.dropFromRoof(`${b.id}:${key}`, b, time);
    if (rec.part === "shell" || rec.part === "chassis" || rec.part === "wreck") {
      this.breakUnit(b, rec, time);
      return;
    }
    const site = b as unknown as Building;
    for (const o of blockPieces(b, rec, this.rng)) {
      const at = blockToWorld(b, o.pos.x, o.pos.y, o.pos.z);
      const x = o.along && dirToWorld(b, o.along);
      const y = o.normal && dirToWorld(b, o.normal);
      const p = this.makePiece(site, o.kind, o.def, at, x && y ? quatFromBasis(x, y, cross(x, y)) : null, o.color, o.represents, time);
      if (o.unit) p.unit = b.id;
      const m = p.def.mass * p.represents;
      this.massSpawned += m;
      this.massBySource.set(b.id, (this.massBySource.get(b.id) ?? 0) + m);
      const moves = this.canMove(p, rec.wind);
      if (o.lifted) {
        // As a house's roof (above): the net uplift through ~0.5 m of lift, and a third of the wind.
        const a = (Math.max(rec.load, 0) * p.def.dims[0] * p.def.dims[1]) / p.def.mass;
        p.vel = { x: 0.3 * rec.wind.x, y: Math.sqrt(2 * a * 0.5), z: 0.3 * rec.wind.z };
      }
      if (this.isHeavy(p)) {
        if (o.topple) {
          const d = dirToWorld(b, o.topple.d);
          const k = HEAVY.toppleSpeed / o.topple.h;
          const s = o.topple.over === undefined ? HEAVY.toppleSpeed / 2 : k * o.topple.over;
          p.angVel = { x: k * d.z, y: 0, z: -k * d.x };
          p.vel = { x: s * d.x, y: 0, z: s * d.z };
        } else if (!o.lifted && !moves) p.vel = { x: 0, y: 0, z: 0 };
        p.rigid = true;
        this.pieces.push(p);
        this.heavy!.take(p, site, time);
        continue;
      }
      // Loose out of something tall that goes over (a silo, Spec 25): thrown clear as far as its height gives, no two alike.
      if (o.topple?.over !== undefined && !this.poolFull()) {
        const d = dirToWorld(b, o.topple.d);
        const s = (HEAVY.toppleSpeed * o.topple.over * (0.5 + this.rng())) / o.topple.h;
        p.vel = { x: s * d.x + 3 * (this.rng() - 0.5), y: 0, z: s * d.z + 3 * (this.rng() - 0.5) };
        this.add(p);
        continue;
      }
      // What the wind can't move drops straight down: onto the roof if it stands there, or past
      // it to the floor.
      if (!o.lifted && (!moves || this.poolFull())) {
        if (b.rise > 0 && b.rolledAt < 0) {
          // A standing pitched roof sheds it: down beside the eave.
          const l = toLocal(b, p.pos);
          if (Math.abs(l.z) < b.depth / 2 && blockSurfaceAt(b, l.z > 0 ? 5 : 6, l).kind === "roof") {
            const w = blockToWorld(b, l.x, 0, Math.sign(l.z || 1) * (b.depth / 2 + p.def.dims[0] / 2 + 0.3));
            p.pos.x = w.x;
            p.pos.z = w.z;
          }
        }
        const cell = floorCellUnder(b, p.pos);
        p.pos.y = floorY(b, cell) + p.def.dims[2] / 2;
        if (cell !== -1) this.noteRoof(p, onKey(b, cell));
        const f = dirToWorld(b, { x: 1, y: 0, z: 0 });
        const up = { x: 0, y: 1, z: 0 };
        p.q = quatFromBasis(f, up, cross(f, up));
        p.vel = { x: 0, y: 0, z: 0 };
        p.grounded = true;
        p.resting = true;
        p.restedAt = time;
        this.settle(p);
        continue;
      }
      this.add(p);
    }
  }

  /** A mobile home rolled off its piers: what lay on it, leaned on it or was stuck in it goes free. */
  private leaveBlock(b: BlockBuilding, time: number): void {
    const own = `${b.id}:`;
    this.releaseKeys([...this.lodged.keys()].filter((k) => k.startsWith(own)));
    for (const key of [...this.onRoof.keys()]) if (key.startsWith(own)) this.dropFromRoof(key, b, time);
  }

  /** The body a rolled mobile home is now (Spec 22 v1.7), or null: lost off the map, or in pieces. */
  unitBody(id: number): Piece | null {
    const is = (p: Piece) => p && p.unit === id && !p.hidden;
    return this.pieces.find(is) ?? this.settled.find(is) ?? null;
  }

  /** It breaks up (Spec 22 v1.7): its pieces take its place, where each was on the body and moving as
   *  it was. Mass moves between pieces, so the ledger (DEB-16) doesn't change. */
  private breakUnit(b: BlockBuilding, rec: BlockFailure, time: number): void {
    const body = this.unitBody(b.id);
    if (!body) return;
    const parts = blockPieces(b, rec, this.rng);
    // Its middle, as the parts are placed on the standing unit.
    const mid = isRound(b) ? bodyMid(b) + 0.02 : rec.part === "shell" ? unitBox(b).y : unitFloorBox(b).y;
    const total = parts.reduce((m, o) => m + o.def.mass * o.represents, 0);
    const scale = (body.def.mass * body.represents) / total;
    if (body.rigid) this.heavy?.drop?.(body);
    this.hide(body);
    body.rigid = false;
    if (this.pieces.includes(body)) body.settleNow = true;
    else this.settledVersion++;
    this.dropFromPiece(body, time);
    const turn = (v: Vec3): Vec3 => rotate(body.q, v);
    const site = b as unknown as Building;
    for (const o of parts) {
      const at = turn({ x: o.pos.x, y: o.pos.y - mid, z: o.pos.z });
      const x = turn(o.along!);
      const y = turn(o.normal!);
      const def = Math.abs(scale - 1) > 1e-9 ? { ...o.def, mass: o.def.mass * scale } : o.def;
      const p = this.makePiece(site, o.kind, def, { x: body.pos.x + at.x, y: body.pos.y + at.y, z: body.pos.z + at.z }, quatFromBasis(x, y, cross(x, y)), o.color, o.represents, time);
      if (o.unit) p.unit = b.id;
      p.vel = { ...body.vel };
      // Its body may lie sunk a little in the ground's soft contact: its parts start clear of it.
      p.pos.y = Math.max(p.pos.y, supportHeight(p) + 0.02);
      if (this.isHeavy(p)) {
        p.rigid = true;
        this.pieces.push(p);
        this.heavy!.take(p, site, time);
      } else this.add(p);
    }
  }

  /** A mobile home slid off its piers (Spec 22 v1.7) from `prev`: it carries what lies on it and pushes
   *  what is in its way (`carryShift`); a heavy body that leaned on it and stayed goes back to the
   *  heavy world. */
  shiftBuilding(b: BlockBuilding, prev: { x: number; z: number } | null, time: number): void {
    const own = `${b.id}:`;
    const moved = this.carryShift(b, prev, time);
    for (const key of [...this.onRoof.keys()]) {
      if (!key.startsWith(own)) continue;
      const list = this.onRoof.get(key)!;
      const stays = list.filter((e) => {
        const p = moved.get(e.p);
        if (!p) return true;
        e.p = p;
        e.x = p.pos.x;
        e.z = p.pos.z;
        return false;
      });
      const gone = list.filter((e) => !stays.includes(e));
      this.onRoof.set(key, stays);
      this.dropFromRoof(key, b, time);
      if (gone.length) this.onRoof.set(key, gone);
    }
  }

  /** Exact discrete Ornstein–Uhlenbeck update of a piece's gust, scaled to the local wind. */
  private updateGust(p: Piece, w: { x: number; y: number; z: number }, dt: number, terrain: Terrain): void {
    if (!this.dispersion) {
      p.gust.x = p.gust.y = p.gust.z = 0;
      return;
    }
    const sigma = tableAt(TURBULENCE.intensity, terrain, p.pos.x, p.pos.z) * Math.hypot(w.x, w.z);
    if (dt !== this.gustDt) {
      this.gustDt = dt;
      this.gustA = Math.exp(-dt / TURBULENCE.timeScale);
      this.gustB = Math.sqrt(1 - this.gustA * this.gustA);
    }
    const a = this.gustA;
    const b = this.gustB * sigma;
    p.gust.x = a * p.gust.x + b * this.normal();
    p.gust.y = a * p.gust.y + b * TURBULENCE.verticalRatio * this.normal();
    p.gust.z = a * p.gust.z + b * this.normal();
    // The wind it feels stays within `most` times the field's (Spec 04 v3.12): the gust shrinks to fit.
    const g = p.gust;
    const W2 = w.x * w.x + w.y * w.y + w.z * w.z;
    const g2 = g.x * g.x + g.y * g.y + g.z * g.z;
    const d = w.x * g.x + w.y * g.y + w.z * g.z;
    const room = (TURBULENCE.most * TURBULENCE.most - 1) * W2;
    if (g2 + 2 * d > room) {
      const k = (Math.sqrt(d * d + g2 * room) - d) / g2;
      g.x *= k;
      g.y *= k;
      g.z *= k;
    }
  }

  /** The step `updateGust` last had (s), and its two factors. */
  private gustDt = NaN;
  private gustA = 0;
  private gustB = 0;

  private spare: number | null = null;
  private normal(): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return v;
    }
    const u1 = Math.max(this.rng(), 1e-12);
    const u2 = this.rng();
    const r = Math.sqrt(-2 * Math.log(u1));
    this.spare = r * Math.sin(2 * Math.PI * u2);
    return r * Math.cos(2 * Math.PI * u2);
  }

  /** Into the permanent field; one just handed back at rest is noted under what it is on or against, however it gets
   *  there (making room in a full pool too: Spec 04 v3.13). */
  private layToRest(p: Piece): void {
    const retired = p.settleNow;
    p.settleNow = undefined;
    this.settle(p);
    if (!retired || p.hidden) return;
    const targets = this.targets ?? undefined;
    this.restOnBlocks(p, targets);
    this.restOnHouses(p, targets);
    this.restOnVehicles(p, targets);
    this.restOnFloor(p, targets);
    this.restOnPieces(p);
  }
  /** Takes a piece out of sight: another takes its place, or its slab was swept. */
  private hide(p: Piece): void {
    p.hidden = true;
    // (A copy of a settled piece has its number, but that one is hidden already.)
    if (p.settledNo !== undefined) this.settledHidden.push(p.settledNo);
  }

  private settle(p: Piece): void {
    p.resting = true;
    p.vel.x = p.vel.y = p.vel.z = 0;
    p.settledNo = this.settledDropped + this.settled.length;
    this.settled.push(p);
    const cell = lieKey(p.pos.x, p.pos.z);
    const here = this.lying.get(cell);
    if (here) here.push(p);
    else this.lying.set(cell, [p]);
    this.settledExtent = Math.max(this.settledExtent, p.def.dims[0]);
    for (const s of this.slides.values()) if (!p.hidden && !this.isHeavy(p) && this.inReach(s.b, p)) s.near.push(p);
  }

  /** Room in the permanent field, once a step: the oldest go, and some more with them (a 150th), so that the long list isn't moved up at every step. */
  private dropOldest(): void {
    const over = this.settled.length - this.settledCap;
    if (over <= 0) return;
    const n = over + Math.floor(this.settledCap / 150);
    const left = new Map<number, number>();
    for (const out of this.settled.splice(0, n)) {
      const cell = lieKey(out.pos.x, out.pos.z);
      left.set(cell, (left.get(cell) ?? 0) + 1);
      if (!this.isHeavy(out)) continue;
      const [a0, a1, b0, b1] = leanCells(out);
      for (let a = a0; a <= a1; a++)
        for (let b = b0; b <= b1; b++) {
          const l = this.leaning.get(leanKey(a, b));
          if (l?.includes(out)) this.leaning.set(leanKey(a, b), l.filter((q) => q !== out));
        }
    }
    // (The oldest lie at the front of their squares' lists too.)
    for (const [cell, k] of left) {
      const here = this.lying.get(cell)!;
      if (k < here.length) here.splice(0, k);
      else this.lying.delete(cell);
    }
    this.settledDropped += n;
  }

  /** The settled pieces by the square of the ground they lie in, each square's in the order they settled; and the longest of all so far (m). */
  private readonly lying = new Map<number, Piece[]>();
  private settledExtent = 0;
  /** The settled pieces within `r` m of a place (and some more), in the order they settled: a storm in a large town has 150,000 of them, a house some
   *  hundred. */
  private settledNear(x: number, z: number, r: number): Piece[] {
    const out: Piece[] = [];
    for (let a = Math.floor((x - r) / LIE_CELL); a <= Math.floor((x + r) / LIE_CELL); a++)
      for (let b = Math.floor((z - r) / LIE_CELL); b <= Math.floor((z + r) / LIE_CELL); b++) for (const p of this.lying.get(leanKey(a, b)) ?? []) out.push(p);
    return out.sort((p, q) => p.settledNo! - q.settledNo!);
  }
}


/** m: how finely heavy pieces at rest are looked up by place: a few houses' width. */
const LEAN_CELL = 16;
const leanKey = (a: number, b: number): number => a * 65536 + b;
/** m: the same for all pieces at rest. */
const LIE_CELL = 32;
const lieKey = (x: number, z: number): number => leanKey(Math.floor(x / LIE_CELL), Math.floor(z / LIE_CELL));
/** m: how far from its middle a sliding house may meet a piece, less the piece's own length. */
const slideReach = (b: Building): number => Math.sqrt(b.width * b.width + b.depth * b.depth) / 2 + SLIDE.distance + 1;
/** The cells a heavy piece reaches into: first and last along x, then along z. */
function leanCells(p: Piece): [number, number, number, number] {
  const r = reachOf(p) + VEHICLE_REACH;
  return [Math.floor((p.pos.x - r) / LEAN_CELL), Math.floor((p.pos.x + r) / LEAN_CELL), Math.floor((p.pos.z - r) / LEAN_CELL), Math.floor((p.pos.z + r) / LEAN_CELL)];
}

/** Spec 14's parts in the component model (Spec 03 v2.9). */
/** Turn a landed box of small contents into fines (Spec 14 v1.3), keeping its mass. */
function openBox(p: Piece): void {
  const m = p.def.mass * p.represents;
  const f = DEBRIS_KINDS.fines;
  p.kind = "fines";
  p.def = f;
  p.represents = m / f.mass;
  p.color = DEBRIS_COLORS.fines ?? p.color;
}

/** A long piece set off from one of a typed building's surfaces by its box doesn't carry its middle across
 *  another one (the floor under a low roof, the wall opposite in a narrow tower): it stops short of it. */
function keepOff(p: Piece, from: Vec3, b: BlockBuilding): void {
  const h = clipBlock(b, from, p.pos);
  if (!h || h.surface.kind === "opening") return;
  const s = h.entering ? 0.01 : -0.01;
  p.pos = { x: h.point.x + s * h.normal.x, y: Math.max(h.point.y + s * h.normal.y, 0), z: h.point.z + s * h.normal.z };
}

const EXTRA_PARTS: ReadonlySet<string> = new Set(["veneer", "porch", "chimney", "gutter", "condenser", "fence"]);

/** Where a Spec 14 part's pieces start, house-local (heights above the ground). */
function extraSpot(b: Building, rec: FailureRecord, rng: () => number): Vec3 {
  const x = b.extras!;
  const H = b.wallHeight;
  switch (rec.part) {
    case "veneer": {
      const panel = b.panels[rec.index]!;
      const n = LOCAL_NORMALS[panel.face]!;
      const base = panelBase(b, panel);
      const c = panelCenter(b, { ...panel, u: panel.u + (rng() - 0.5) * panel.len * 0.8 }, base + 0.3 + rng() * (panelHeight(b, panel) - 0.3));
      const off = SPAWN_OFFSET + VENEER.thickness + DEBRIS_KINDS.brick.dims[2];
      return { x: c.x + n.x * off, y: c.y, z: c.z + n.z * off };
    }
    case "porch": {
      const p = x.porch!;
      return { x: p.x + (rng() - 0.5) * p.w, y: 0.15 + 1.3, z: p.z - p.d / 2 + 0.1 };
    }
    case "chimney": {
      const c = x.chimney!;
      // Above the roof line; the whole stack's courses from the slab up.
      const top = SLAB + H + b.roofRise + CHIMNEY.aboveRidge;
      const lo = rec.index === 1 ? SLAB + 0.3 : top - CHIMNEY.aboveRidge;
      return { x: c.x, y: lo + rng() * (top - lo), z: 0 };
    }
    case "gutter": {
      const nx = Math.max(2, Math.round(b.width / LAYOUT.panelTarget));
      const col = rec.index >> 1;
      const s = rec.index % 2 === 0 ? -1 : 1;
      return { x: -b.width / 2 + (col + 0.5) * (b.width / nx), y: SLAB + H, z: s * (b.depth / 2 + LAYOUT.overhang + 0.1) };
    }
    case "condenser": {
      const u = x.condenser!;
      return { x: u.x, y: CONDENSER.size[1] / 2 + 0.1, z: u.z };
    }
    default: {
      const r = x.fence![rec.index]!;
      const t = rng();
      return { x: r.a.x + (r.b.x - r.a.x) * t, y: FENCE.height / 2, z: r.a.z + (r.b.z - r.a.z) * t };
    }
  }
}
