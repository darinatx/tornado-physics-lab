/**
 * Member-level structural physics (Spec 09): one shared Rapier world holding any number of
 * detailed houses. Each house's intact structure is a fixed body; members that lose every path
 * to the slab become dynamic compound bodies. Contact forces from impacts (with the ground,
 * other pieces, or other houses) feed back into connection checks.
 */
import RAPIER from "./rapier";
import { AIR_DENSITY, GRAVITY } from "../config/atmosphere";
import { APC_TAU, CP, CPI, CP_FREESTANDING } from "../config/buildings";
import { CONTENTS, DETAIL, FRAMING_DRAG_CD, LUMBER, PORCH, ROOF_MWFRS, SLAB_TOP } from "../config/structure";

/** Half the porch roof's run out from the wall: its sheathing's along-slope half length (the
 *  roof member's origin is on the wall face). */
const PORCH_HALF_RUN = (m: { shapes: { size: [number, number, number] }[] }) => {
  const deck = m.shapes[m.shapes.length - 1]!;
  return (deck.size[2] / 2) * Math.cos(PORCH.pitch);
};
import { faceCp, faceNormal } from "../core/damage/loads";
import { studCapacity, studMoment } from "../core/structure/studs";
import type { Building } from "../core/damage/types";
import { bodyPlates, plateExtent, pressureForce, rigidAero } from "../core/structure/aero";
import type { BodyPlate } from "../core/structure/aero";
import { chunkBoxes, partsAt } from "../core/structure/chunkBoxes";
import type { ChunkBox } from "../core/structure/chunkBoxes";
import { buildFraming, floorPlan, qconj, qmul, qrot, shapePoints, shapeVolume } from "../core/structure/framing";
import type { Framing, Member, Q, Shape } from "../core/structure/framing";
import { inertialRelief } from "../core/structure/inertia";
import { attachedToSlab, groupsOf, solveLoadPath } from "../core/structure/loadpath";
import type { Vec3 } from "../core/math/vec";
import { msToMph } from "../core/wind/efScale";
import { createRng } from "../core/math/rng";
import { DEBRIS, HEAVY, sheet } from "../config/debris";
const DEBRIS_REST_SAMPLE = DEBRIS.restSampleHeight;
import { bumpKick, flatten as flattenPiece, heldForce, isSliding, stepPiece, supportHeight as supportHeightOf, wakeIfForced } from "../core/debris/piece";
import { arrives, floorUnder, unbury } from "../core/impact/contact";
import { slabHalf } from "../core/impact/envelope";
import { glassThreshold } from "../core/impact/impact";
import { nearBlock } from "../core/blocks/contact";
import type { BlockBuilding } from "../core/blocks/types";
import type { BlockColliders } from "./blockColliders";
import { FoundationHold } from "./foundationHold";
import { colliderSolid, slideUnits, solidOf } from "./unitSlide";
import type { Loose } from "./unitSlide";
import { buildTownColliders, FIXED_GROUPS, SLAB_DEPTH } from "./townColliders";
import { IMPACT } from "../config/impacts";
import type { Piece } from "../core/debris/piece";
import type { HandIn } from "../core/debris/field";
import { tableAt } from "../core/terrain/roughness";
import type { Terrain } from "../core/terrain/roughness";
import { bodyPlates as treePlates } from "../core/trees/debris";
import type { TreeBody } from "../core/trees/debris";
import { buildTreeBody } from "./treeBody";
import type { BuiltTree } from "./treeBody";

export interface StructureFailure {
  time: number;
  label: string;
  member: string;
  load: number;
  capacity: number;
  /** Wind at the house's roof height when it failed (mph). */
  mph: number;
  /** The connection's id in the framing. */
  con: number;
}

export interface MemberPose {
  pos: Vec3;
  q: Q;
}

/** Where the wind comes from: a steady profile (lab) or the tornado field (town). */
export interface WindSource {
  /** Ground-relative wind at a world point (m/s, world axes, including any vertical part). */
  at(p: Vec3): Vec3;
  /** Atmospheric pressure deficit at a ground position (Pa); 0 for straight-line wind. */
  deficit(x: number, z: number): number;
}

let rapierReady: Promise<void> | null = null;
export function initRapier(): Promise<void> {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

export const STRUCT_DT = 1 / 60;
/** Cap on body spin (rad/s): real tumbling debris spins a few to ~30 rad/s. */
const MAX_SPIN = 40;
/**
 * Would the wind tip a resting body over (a brick panel on its edge, a fence panel)? Overturning
 * moment of the horizontal force at the center of mass about the lowest corner furthest
 * downwind, against the weight's (less lift's) restoring moment about that corner. (The wind's
 * resultant acts near the center of area, about the center of mass for these slabs.)
 */
function overturns(body: RAPIER.RigidBody, com: Vec3, F: Vec3, W: number): boolean {
  const Fh = Math.hypot(F.x, F.z);
  if (Fh < 1e-9) return false;
  // Squat pieces (most rubble: boards and panels lying flat) slide before they could tip, and
  // they're already checked for sliding: skip them without the corners (cached per pose).
  if (!tippable(body, com)) return false;
  const dx = F.x / Fh;
  const dz = F.z / Fh;
  let yMin = Infinity;
  const corners: Vec3[] = [];
  for (let i = 0; i < body.numColliders(); i++) {
    const c = body.collider(i);
    if (c.shape.type !== RAPIER.ShapeType.Cuboid) continue;
    const he = (c.shape as RAPIER.Cuboid).halfExtents;
    const t = c.translation();
    const r = c.rotation();
    const q: Q = [r.x, r.y, r.z, r.w];
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const o = qrot(q, { x: sx * he.x, y: sy * he.y, z: sz * he.z });
          const p = { x: t.x + o.x, y: t.y + o.y, z: t.z + o.z };
          corners.push(p);
          if (p.y < yMin) yMin = p.y;
        }
  }
  if (!corners.length) return false;
  // The pivot: the furthest downwind of the corners it rests on (within 2 cm of the lowest).
  let reach = -Infinity;
  for (const p of corners) if (p.y < yMin + 0.02) reach = Math.max(reach, (p.x - com.x) * dx + (p.z - com.z) * dz);
  return Fh * (com.y - yMin) > Math.max(W - F.y, 0) * Math.max(reach, 0);
}

/** Bodies' tippability by pose: the body's position when judged, and the verdict. */
const tipCache = new WeakMap<RAPIER.RigidBody, { x: number; y: number; z: number; tall: boolean }>();

/**
 * Could the body tip before it slides? Tipping needs F_h·h > (W − F_y)·reach while sliding
 * hasn't (F_h < μ·(W − F_y)), so only if its smallest reach to a base corner, over the
 * directions the wind could come from, is under μ times its center of mass's height above
 * the base. Judged once per pose (resting bodies don't move): 16 directions.
 */
function tippable(body: RAPIER.RigidBody, com: Vec3): boolean {
  const c = tipCache.get(body);
  if (c && Math.abs(c.x - com.x) + Math.abs(c.y - com.y) + Math.abs(c.z - com.z) < 1e-3) return c.tall;
  const pts: Vec3[] = [];
  let y0 = Infinity;
  for (let i = 0; i < body.numColliders(); i++) {
    const col = body.collider(i);
    if (col.shape.type !== RAPIER.ShapeType.Cuboid) continue;
    const he = (col.shape as RAPIER.Cuboid).halfExtents;
    const t = col.translation();
    const r = col.rotation();
    const q: Q = [r.x, r.y, r.z, r.w];
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const o = qrot(q, { x: sx * he.x, y: sy * he.y, z: sz * he.z });
          const p = { x: t.x + o.x, y: t.y + o.y, z: t.z + o.z };
          pts.push(p);
          if (p.y < y0) y0 = p.y;
        }
  }
  let reach = Infinity;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let r = -Infinity;
    for (const p of pts) if (p.y < y0 + 0.02) r = Math.max(r, (p.x - com.x) * dx + (p.z - com.z) * dz);
    reach = Math.min(reach, r);
  }
  // (A sixteenth of a turn off the worst direction: reach within cos(π/16) ≈ 2% of it.)
  const tall = pts.length > 0 && reach * 0.98 < REST_FRICTION * (com.y - y0);
  tipCache.set(body, { x: com.x, y: com.y, z: com.z, tall });
  return tall;
}

/** Friction coefficient for loose pieces (wood on wood / ground), also set on every collider. */
const REST_FRICTION = 0.6;
/**
 * Effective duration of a wood-on-wood impact (s). Rapier resolves a collision within one
 * 1/60 s step; real framing crushes and flexes over ~0.05–0.15 s, so the same momentum change
 * means a several-times-lower peak force.
 */
const IMPACT_DURATION = 0.1;
/** The most the slab rule moves a light piece that its own shape shows clear of the slab (m; Spec 10 v0.26). */
const SETTLE = 0.05;
/** A piece on the light model is held by what is this close to it (m; `lightSupported`). */
const LIGHT_TOUCH = 0.03;
/** …so its box comes within this of it (m): lowered 3 cm and 2 cm larger all round. */
const LIGHT_REACH = 0.07;
/** A light piece sliding down a wall keeps this far off it (m). */
const SLIDE_GAP = 0.001;
/** Pieces with their middle this far outside a mobile home's corners (m) have nothing to do with its slide: 1.2 m, and half the longest
 *  piece of a house twice over, one pushing the next. */
const UNIT_REACH = 20;
/** Soft-CCD look-ahead for loose pieces (m): about one 1/60 s step at 30 m/s. */
const SOFT_CCD_M = 0.5;
/** Soft CCD look-ahead as a multiple of the farthest a body's surface can move in one step. */
const CCD_MARGIN = 1.5;
/** In-flight breakup checks run every N steps (15 Hz). */
const IN_FLIGHT_EVERY = 4;
/** Ground half-size (m); pieces beyond it are retired. */
export const GROUND_HALF = 10000;
/** A collider's world bounding box, grown by `margin` (m). */
function colliderBox(c: RAPIER.Collider, margin: number): { center: Vec3; half: Vec3 } {
  const t = c.translation();
  const r = c.rotation();
  const q: Q = [r.x, r.y, r.z, r.w];
  const pts: Vec3[] = [];
  const he = c.shape.type === RAPIER.ShapeType.Cuboid ? (c.shape as RAPIER.Cuboid).halfExtents : null;
  if (he) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) pts.push({ x: sx * he.x, y: sy * he.y, z: sz * he.z });
  } else {
    const v = (c.shape as RAPIER.ConvexPolyhedron).vertices;
    for (let i = 0; i < v.length; i += 3) pts.push({ x: v[i]!, y: v[i + 1]!, z: v[i + 2]! });
  }
  const lo = { x: Infinity, y: Infinity, z: Infinity };
  const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of pts) {
    const w = qrot(q, p);
    lo.x = Math.min(lo.x, w.x);
    lo.y = Math.min(lo.y, w.y);
    lo.z = Math.min(lo.z, w.z);
    hi.x = Math.max(hi.x, w.x);
    hi.y = Math.max(hi.y, w.y);
    hi.z = Math.max(hi.z, w.z);
  }
  return {
    center: {
      x: t.x + (lo.x + hi.x) / 2,
      y: t.y + (lo.y + hi.y) / 2,
      z: t.z + (lo.z + hi.z) / 2,
    },
    half: {
      x: (hi.x - lo.x) / 2 + margin,
      y: (hi.y - lo.y) / 2 + margin,
      z: (hi.z - lo.z) / 2 + margin,
    },
  };
}

/** No houses around (the lab). */
const NO_HOUSES: readonly Building[] = [];

/**
 * Append a member's world pose, [house, id, px, py, pz, qx, qy, qz, qw]: origin o plus
 * qrot(q, m.pos), and qmul(q, m.q), written out with framing's own arithmetic in its order (so
 * the same numbers) without the two temporaries per member (Spec 18).
 */
function pushMemberPose(out: number[], house: number, id: number, ox: number, oy: number, oz: number, q: Q, m: { pos: Vec3; q: Q }): void {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const v = m.pos;
  const tx = 2 * (y * v.z - z * v.y);
  const ty = 2 * (z * v.x - x * v.z);
  const tz = 2 * (x * v.y - y * v.x);
  const b = m.q;
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  out.push(
    house,
    id,
    ox + (v.x + w * tx + (y * tz - z * ty)),
    oy + (v.y + w * ty + (z * tx - x * tz)),
    oz + (v.z + w * tz + (x * ty - y * tx)),
    w * bx + x * bw + y * bz - z * by,
    w * by - x * bz + y * bw + z * bx,
    w * bz + x * by - y * bx + z * bw,
    w * bw - x * bx - y * by - z * bz,
  );
}

/** A piece's hit on a house around the zone, for the sim (Spec 10 slice B). */
export interface OpenedBox {
  house: number;
  pos: Vec3;
  vel: Vec3;
  mass: number;
}

/** A far light piece going on in the town's debris field (Spec 09 v0.22): `member` is its
 *  first member (a fixed tiebreak for ordering). */
export interface HandOff extends HandIn {
  member: number;
}

export interface TownHit {
  house: number;
  plane: number;
  point: Vec3;
  mass: number;
  vn: number;
  dims: [number, number, number];
  family: "sheet" | "rod" | "compact";
  label: string;
}

/** Shared zero force (never mutated). */
const ZERO: Vec3 = Object.freeze({ x: 0, y: 0, z: 0 });

const rot = (q: Q) => ({ x: q[0], y: q[1], z: q[2], w: q[3] });
/** A light piece's sweep hit (the parts of Rapier's ColliderShapeCastHit it uses). */
export interface LightHit {
  collider: RAPIER.Collider;
  time_of_impact: number;
  normal1: Vec3;
  witness1: Vec3;
}

/** Is a light piece near enough to a house that its step can meet something fixed there? */
const NO_BLOCKS: readonly BlockBuilding[] = [];

function closeToHouse(p: Piece, b: Building): boolean {
  return Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < Math.hypot(b.width, b.depth) / 2 + p.def.dims[0] + 3 && p.pos.y - supportHeightOf(p) < b.wallHeight + b.roofRise + 2;
}

/** A detail engine's wall time (ms) by phase (Spec 18 v1.15). */
export const newDetailMs = () => ({ messages: 0, build: 0, loads: 0, groups: 0, aero: 0, light: 0, town: 0, physics: 0, clear: 0, events: 0, results: 0 });
export type DetailMs = ReturnType<typeof newDetailMs>;

/** The shared physics world. */
/** A tree going back to the heavy world (Spec 15 v1.5): its piece, pose and velocity. */
export interface TreeBack {
  id: number;
  pos: Vec3;
  q: [number, number, number, number];
  vel: Vec3;
  angVel: Vec3;
}

/** A tree body in a structure world (Spec 15 v1.5): its debris piece and the house it fell on. */
export interface TreeRec {
  id: number;
  house: DetailHouse;
  tree: TreeBody;
  built: BuiltTree;
  plates: BodyPlate[];
  /** Its pose has been sent once (a sleeping tree's isn't sent again). */
  reported: boolean;
}

export class StructureWorld {
  readonly world: RAPIER.World;
  readonly events: RAPIER.EventQueue;
  readonly houses: DetailHouse[] = [];
  /** Tree bodies by body handle (Spec 15 v1.5). */
  readonly trees = new Map<number, TreeRec>();
  /** A tree's contact with a member, held since (s) and last seen (step), by "body:collider". */
  private readonly held = new Map<string, { since: number; step: number }>();
  /** Collider handle → owning house and member. */
  readonly owner = new Map<number, Owner>();
  /** The members a contact between two colliders is at, and their shares of its force, the largest first: a loose chunk's box
   *  can be several (Spec 09 v0.26). */
  private membersAt(o: Owner, own: RAPIER.Collider | null, other: RAPIER.Collider | null): [id: number, share: number][] {
    const b = own?.parent();
    if (!o.box || !own || !other || !b) return [[o.id, 1]];
    const t = b.translation();
    const r = b.rotation();
    const at: Vec3[] = [];
    this.world.contactPair(own, other, (m) => {
      for (let i = 0; i < m.numSolverContacts(); i++) {
        const p = m.solverContactPoint(i);
        if (!p) continue;
        at.push(qrot([-r.x, -r.y, -r.z, r.w], { x: p.x - t.x, y: p.y - t.y, z: p.z - t.z }));
      }
    });
    return at.length ? partsAt(o.box, at) : [[o.id, 1]];
  }
  /** Body handle → creation time (impacts are ignored while a piece separates). */
  readonly bornAt = new Map<number, number>();
  time = 0;
  stepCount = 0;
  /** Ground roughness for loose pieces' bumps (Spec 04 v1.7); the lab stands on open ground. */
  terrain: Terrain = "open";
  /** Houses around the zone (the engine's copies, Spec 10 v0.6): their slabs and standing
   *  walls and roofs, for light pieces; null in the lab. */
  townNear: ((x: number, z: number) => readonly Building[]) | null = null;
  /** Static colliders standing for those houses in this world, by house index. */
  readonly townColliders = new Map<number, RAPIER.Collider[]>();
  /** Stand-in collider handle → the house it stands for (index and center, for "out of it"). `flat`: a typed building's part;
   *  `floor`: a two-story home's upper floor or its rim (Spec 10 v0.31). */
  readonly townHouseOf = new Map<number, { x: number; z: number; index: number; b?: Building; flat?: boolean; floor?: boolean }>();
  /** Typed buildings near a point (Spec 22), set by the engine where there are any. */
  blocksNear: ((x: number, z: number) => readonly BlockBuilding[]) | null = null;
  /** Stand-in collider handle → its envelope plane (0–3 walls, 5/6 roof slopes). */
  readonly townPlaneOf = new Map<number, number>();
  /** Tornado roof factor on the roof's external pressures (Spec 09 v0.19): 1 in straight wind. */
  roofFactor = 1;
  /** Hits on stand-ins this step, for the sim to turn into impacts (Spec 10 slice B). */
  readonly townHits: TownHit[] = [];
  /** Boxes of small contents that opened this step (Spec 14 v1.3), for the sim to scatter as
   *  fines in the town's debris field: world position and velocity, and mass (kg). */
  readonly opened: OpenedBox[] = [];
  /** Hand far light pieces to the town's debris field (Spec 09 v0.22): on in the town's detail
   *  zone only (the lab and the wind tunnel have no town field to take them). */
  handOff = false;
  /** Light pieces handed to the town's debris field this step (Spec 09 v0.22), in order. */
  readonly handed: HandOff[] = [];

  /** Rigid bodies' contact episodes with stand-ins, by body handle (Spec 10 v0.18). */
  private readonly bodyContacts = new Map<number, { contact?: Piece["contact"] }>();
  private bodyContact(handle: number): { contact?: Piece["contact"] } {
    let c = this.bodyContacts.get(handle);
    if (!c) {
      // Forget episodes long over (bodies come and go; a handle can be reused).
      if (this.bodyContacts.size >= 1024)
        for (const [k, v] of this.bodyContacts) if (!v.contact || this.time - v.contact.t > IMPACT.episodeGap) this.bodyContacts.delete(k);
      this.bodyContacts.set(handle, (c = {}));
    }
    return c;
  }

  /** Record a hit on a stand-in by a piece (mass kg, normal speed m/s, box dims L/W/T m). */
  recordTownHit(col: RAPIER.Collider, point: Vec3, mass: number, vn: number, dims: readonly [number, number, number], family: "sheet" | "rod" | "compact", label: string): void {
    const house = this.townHouseOf.get(col.handle);
    const plane = this.townPlaneOf.get(col.handle);
    if (!house || plane === undefined || vn < 1) return;
    // (A typed building's walls reach into the ground here; the hit is where they show.)
    this.townHits.push({ house: house.index, plane, point: { x: point.x, y: house.flat ? Math.max(point.y, 0) : point.y, z: point.z }, mass, vn, dims: [dims[0], dims[1], dims[2]], family, label });
  }
  /** Build stand-ins for the houses around a point that this world doesn't have yet (pieces
   *  can fly farther than the houses built up front); set by the engine. */
  ensureTown: ((x: number, z: number) => void) | null = null;
  /** Runs just before each physics step (the engine rebuilds stand-ins for houses that changed). */
  beforePhysics: (() => void) | null = null;
  private readonly castShapes = new Map<string, RAPIER.Cuboid>();
  /** The ground: light pieces handle it themselves (Spec 04), so sweeps skip it. */
  private readonly ground: RAPIER.Collider;

  /**
   * Sweep a light piece's box from `from` to where it is now against everything that doesn't
   * move: standing detailed houses, rubble, and the houses around the zone (Spec 10 v0.6).
   */
  castLight(p: Piece, from: Vec3, q: Q = p.q): LightHit | null {
    const d = { x: p.pos.x - from.x, y: p.pos.y - from.y, z: p.pos.z - from.z };
    if (d.x === 0 && d.y === 0 && d.z === 0) return null;
    const rp = this.rawPos;
    const rv = this.rawVel;
    rp.x = from.x;
    rp.y = from.y;
    rp.z = from.z;
    rv.x = d.x;
    rv.y = d.y;
    rv.z = d.z;
    const rr = RAPIER.RotationOps.intoRaw(rot(q));
    const w = this.world;
    const h = w.broadPhase.raw.castShape(w.narrowPhase.raw, w.bodies.raw, w.colliders.raw, rp, rr, rv, this.rawOf(this.boxOf(p, 0)), 0, 1, false, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, this.ground.handle, undefined, undefined as unknown as Function);
    rr.free();
    if (!h) return null;
    const n = h.normal1();
    const wit = h.witness1();
    const hit: LightHit = { collider: w.getCollider(h.colliderHandle()), time_of_impact: h.time_of_impact(), normal1: { x: n.x, y: n.y, z: n.z }, witness1: { x: wit.x, y: wit.y, z: wit.z } };
    n.free();
    wit.free();
    h.free();
    return hit;
  }

  /**
   * Fixed colliders a box at a pose overlaps, by handle: the same query as World's
   * intersectionsWithShape, made on Rapier's raw interface with reused arguments and no filter
   * callback (slice C: the light pieces' sweeps and overlap tests were mostly wrapper cost).
   * `each` returns false to stop.
   */
  private fixedAt(pos: Vec3, q: Q, box: RAPIER.Cuboid, each: (handle: number) => boolean): void {
    const rp = this.rawPos;
    rp.x = pos.x;
    rp.y = pos.y;
    rp.z = pos.z;
    const rr = RAPIER.RotationOps.intoRaw(rot(q));
    const w = this.world;
    w.broadPhase.raw.intersectionsWithShape(w.narrowPhase.raw, w.bodies.raw, w.colliders.raw, rp, rr, this.rawOf(box), each, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, this.ground.handle, undefined, undefined as unknown as Function);
    rr.free();
  }
  /** Is a building of the town (not one in detail) within `r` of this spot in plan? */
  private nearBuilding({ x, y, z }: Vec3, r: number): boolean {
    const hit = (px: number, pz: number) =>
      (this.townNear?.(px, pz) ?? NO_HOUSES).some((b) => Math.hypot(x - b.x, z - b.z) < r + Math.hypot(b.width, b.depth) / 2 + 1) ||
      (this.blocksNear?.(px, pz) ?? NO_BLOCKS).some((b) => nearBlock(b, x, y, z, r));
    // (The town's grid lists a building at the spots within 3 m of it.)
    return hit(x, z) || (r > 3 && (hit(x - r, z - r) || hit(x + r, z - r) || hit(x - r, z + r) || hit(x + r, z + r)));
  }
  /** The standing walls, roofs and floors of the town's buildings that a box touches. */
  private partsAt(pos: Vec3, q: RAPIER.Rotation, box: RAPIER.Cuboid, each: (col: RAPIER.Collider) => void): void {
    const rp = this.rawPos;
    rp.x = pos.x;
    rp.y = pos.y;
    rp.z = pos.z;
    const rr = RAPIER.RotationOps.intoRaw(q);
    const rb = box.intoRaw();
    const w = this.world;
    w.broadPhase.raw.intersectionsWithShape(w.narrowPhase.raw, w.bodies.raw, w.colliders.raw, rp, rr, rb, (h: number) => (this.townPlaneOf.has(h) && each(w.getCollider(h)), true), RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, this.ground.handle, undefined, undefined as unknown as Function);
    rb.free();
    rr.free();
  }
  private readonly rawPos = RAPIER.VectorOps.intoRaw({ x: 0, y: 0, z: 0 });
  private readonly rawVel = RAPIER.VectorOps.intoRaw({ x: 0, y: 0, z: 0 });
  private readonly rawShapes = new Map<RAPIER.Cuboid, ReturnType<RAPIER.Cuboid["intoRaw"]>>();
  private rawOf(box: RAPIER.Cuboid): ReturnType<RAPIER.Cuboid["intoRaw"]> {
    let r = this.rawShapes.get(box);
    if (!r) this.rawShapes.set(box, (r = box.intoRaw()));
    return r;
  }

  /** The fixed collider a light piece's box (shrunk by 1 cm, so touching doesn't count)
   *  overlaps, if any (not its own house's while it is still tangled there). */
  overlappingFixed(p: Piece, pos: Vec3 = p.pos, q: Q = p.q): RAPIER.Collider | null {
    let found = -1;
    const own = p.clearOfHouse ? null : this.ownerOfLight.get(p) ?? null;
    this.fixedAt(pos, q, this.boxOf(p, 0.01), (c) => {
      if (own && this.owner.get(c)?.house === own) return true;
      found = c;
      return false;
    });
    return found < 0 ? null : this.world.getCollider(found);
  }

  /** Is anything under this body: do its colliders, lowered 5 cm, touch anything else (the
   *  ground, a slab, a house, rubble or another piece)? */
  hasSupport(body: RAPIER.RigidBody): boolean {
    let under = false;
    for (let i = 0; i < body.numColliders() && !under; i++) {
      const c = body.collider(i);
      const t = c.translation();
      this.world.intersectionsWithShape({ x: t.x, y: t.y - 0.05, z: t.z }, c.rotation(), c.shape, (o) => {
        if (o.parent()?.handle === body.handle) return true;
        under = true;
        return false;
      });
    }
    return under;
  }

  /** Is a light piece lying or leaning on something: the ground (within 3 cm), or any fixed collider (its own house included) within 2 cm of its box, lowered 3 cm, that
   *  isn't a wall at its side? */
  lightSupported(p: Piece): boolean {
    return this.lightHold(p, null) === Infinity;
  }

  private readonly touching: number[] = [];
  /** How much of a light piece's weight is held up where it is (Spec 09 v0.31): Infinity by something under it; else the share that friction carries where the wind w presses it
   *  against a wall at its side (1 or more: it stays up; 0 in calm air); −1 with nothing at it at all. */
  lightHold(p: Piece, wind: WindSource | null): number {
    if (p.pos.y - supportHeightOf(p) < 0.03) return Infinity;
    const near = this.touching;
    near.length = 0;
    this.fixedAt({ x: p.pos.x, y: p.pos.y - 0.03, z: p.pos.z }, p.q, this.boxOf(p, -0.02), (h) => near.push(h) > 0);
    if (!near.length) return -1;
    const walls: Vec3[] = [];
    for (const h of near) {
      const n = this.normalAt(h, p, LIGHT_REACH);
      // (No normal to be had: too close to call, as something under it.)
      if (!n || n.y > DETAIL.wallNormalY) return Infinity;
      walls.push(n);
    }
    if (!wind) return 0;
    const F = heldForce(p, wind.at(p.pos));
    let push = 0;
    for (const n of walls) push = Math.max(push, -(F.x * n.x + F.y * n.y + F.z * n.z));
    const weight = p.def.mass * GRAVITY - F.y;
    return weight > 0 ? (IMPACT.friction * push) / weight : 1;
  }

  /** Light pieces still on Rapier (their first half second): body handle → house. */
  readonly lightBodies = new Map<number, DetailHouse>();
  /** Light bodies pushed clear this step. */
  readonly pushed = new Set<number>();
  /** Where each light body's colliders were before this step (collider handle → pose): the
   *  side of a surface a piece came from is the side it goes back out to (Spec 10 v0.14). */
  private readonly lightPrev = new Map<number, { t: Vec3; r: RAPIER.Rotation }>();
  /** Where each light body's colliders last ended a step clear of everything fixed (collider
   *  handle → pose): a piece already overlapping a surface before the step backs out toward it
   *  (Spec 10 v0.17). */
  private readonly lightClear = new Map<number, { t: Vec3; r: RAPIER.Rotation }>();

  /** After each step, every loose body out of every slab (Spec 10 v0.26), and the heavy ones out of the town's standing walls, roofs and floors (v0.28). */
  private readonly foundationHold: FoundationHold;

  /** After the physics step: every loose body out of the slabs, the heavy ones out of the town's buildings, then the light ones out of everything fixed. */
  private keepBodiesClear(): void {
    this.pushed.clear();
    this.jammed.clear();
    this.foundationHold.step();
    this.keepLightBodiesClear();
    // Squeezed between two of them (no push frees it, or pushed out of the one it is in the slab again): it keeps the pose it
    // began the step with, and stops (Spec 10 v0.26).
    let back = false;
    for (const handle of this.pushed) {
      const body = this.world.getRigidBody(handle);
      const was = this.lightBegan.get(handle);
      if (!was || !(this.jammed.has(handle) || this.foundationHold.sinks(body))) continue;
      body.setTranslation(was.t, true);
      body.setRotation(was.r, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      back = true;
    }
    if (back) this.world.propagateModifiedBodyPositionsToColliders();
  }
  /** The pose each light body began this step with, by body handle. */
  private readonly lightBegan = new Map<number, { t: Vec3; r: RAPIER.Rotation }>();
  /** Light bodies that ended their last step clear of everything fixed, and those of them that no push could free this step. */
  private readonly endedClear = new Set<number>();
  private readonly jammed = new Set<number>();

  private recordLightPoses(): void {
    this.lightPrev.clear();
    this.lightBegan.clear();
    for (const handle of this.lightBodies.keys()) {
      const body = this.world.getRigidBody(handle);
      if (!body || !body.isValid() || !body.isDynamic()) continue;
      this.lightBegan.set(handle, { t: body.translation(), r: body.rotation() });
      for (let i = 0; i < body.numColliders(); i++) {
        const c = body.collider(i);
        const t = c.translation();
        const r = c.rotation();
        this.lightPrev.set(c.handle, { t: { x: t.x, y: t.y, z: t.z }, r: { x: r.x, y: r.y, z: r.z, w: r.w } as RAPIER.Rotation });
      }
    }
  }

  /**
   * After the physics step, no light-piece body may sit inside anything fixed other than its
   * own house (Spec 10 v0.9): a thin sheet can slip into a slab or wall without Rapier making a
   * contact for it. Pushed out along the surface's normal (1 cm at a time), it loses its
   * velocity into the surface. Out is the side of the surface the piece was on before the step
   * (a piece inside a house, in through an opening, stays inside; Spec 10 v0.14); only a piece
   * that already overlapped it then falls back to "away from the house".
   */
  private keepLightBodiesClear(): void {
    for (const [handle, house] of this.lightBodies) {
      const body = this.world.getRigidBody(handle);
      if (!body || !body.isValid() || !body.isDynamic()) {
        this.lightBodies.delete(handle);
        continue;
      }
      let clear = false;
      for (let k = 0; k < 40; k++) {
        let hit: { col: RAPIER.Collider; c: { normal1: Vec3 }; mine: RAPIER.Collider } | null = null;
        for (let i = 0; i < body.numColliders() && !hit; i++) {
          const mine = body.collider(i);
          // (Rapier's raw interface, one raw shape and pose per collider: slice C cost.)
          const t = mine.translation();
          const r = mine.rotation();
          const rawShape = mine.shape.intoRaw();
          const rp = this.rawPos;
          rp.x = t.x;
          rp.y = t.y;
          rp.z = t.z;
          const rr = RAPIER.RotationOps.intoRaw(r);
          const w = this.world;
          const slab = house.slabCollider;
          w.broadPhase.raw.intersectionsWithShape(w.narrowPhase.raw, w.bodies.raw, w.colliders.raw, rp, rr, rawShape, (oh: number) => {
            const o = w.getCollider(oh);
            if (oh === mine.handle || o.parent()?.handle === handle) return true;
            // Its own house (tangled where it tore off), and its own slab (`foundationHold` has just seen to
            // that; the trouble left is with other houses' fixed shapes).
            if (this.owner.get(oh)?.house === house || (slab && oh === slab.handle)) return true;
            const c = w.colliders.raw.coContactShape(oh, rawShape, rp, rr, 0);
            if (!c) return true;
            const deep = c.distance() < -0.005;
            if (deep) {
              const n = c.normal1();
              hit = { col: o, c: { normal1: { x: n.x, y: n.y, z: n.z } }, mine };
              n.free();
            }
            c.free();
            return !deep;
          }, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, this.ground.handle, undefined, undefined as unknown as Function);
          rr.free();
          rawShape.free();
        }
        if (!hit) {
          clear = true;
          break;
        }
        const h = hit as { col: RAPIER.Collider; c: { normal1: Vec3 }; mine: RAPIER.Collider };
        const t = body.translation();
        // Back out the side it came from: the surface's normal toward where this collider was
        // before the step, if it was clear of the surface then; else toward where it last ended
        // a step clear of everything (a piece embedded in a wall's thickness can't tell its side
        // from its center).
        const prev = this.lightPrev.get(h.mine.handle);
        const c0 = prev ? h.col.contactShape(h.mine.shape, prev.t, prev.r, 2) : null;
        // A slab reaches into the ground: its only way out is up through its top.
        const here = h.mine.translation();
        let last = c0 && c0.distance > -0.005 ? null : this.lightClear.get(h.mine.handle);
        // Only a nearby clear pose says which side it's on; from far away the direction is noise.
        if (last && Math.hypot(last.t.x - here.x, last.t.y - here.y, last.t.z - here.z) > 0.5) last = undefined;
        const c1 = last ? h.col.contactShape(h.mine.shape, last.t, last.r, 1) : null;
        const n = isSlabCollider(h.col)
          ? { x: 0, y: 1, z: 0 }
          : c0 && c0.distance > -0.005
            ? c0.normal1
            : c1 && c1.distance > -0.005
              ? c1.normal1
              : this.outward(h.col, h.c.normal1, here);
        this.pushed.add(handle);
        body.setTranslation({ x: t.x + n.x * 0.01, y: t.y + n.y * 0.01, z: t.z + n.z * 0.01 }, true);
        // Colliders follow their body only at the next step: move them now, or the next check
        // sees the same overlap and every push runs the full 40 cm.
        this.world.propagateModifiedBodyPositionsToColliders();
        const v = body.linvel();
        const vn = v.x * n.x + v.y * n.y + v.z * n.z;
        if (vn < 0) body.setLinvel({ x: v.x - vn * n.x, y: v.y - vn * n.y, z: v.z - vn * n.z }, true);
      }
      if (clear) this.endedClear.add(handle);
      else if (this.endedClear.has(handle)) this.jammed.add(handle);
      if (clear)
        for (let i = 0; i < body.numColliders(); i++) {
          const c = body.collider(i);
          const t = c.translation();
          const r = c.rotation();
          this.lightClear.set(c.handle, { t: { x: t.x, y: t.y, z: t.z }, r: { x: r.x, y: r.y, z: r.z, w: r.w } as RAPIER.Rotation });
        }
    }
  }

  /**
   * Which way is out of a fixed shape: its contact normal, turned to point away from the house
   * it belongs to (or from the shape's own center). In a thin layer (siding, sheathing, glass)
   * the contact normal alone can point into the house.
   */
  outward(col: RAPIER.Collider, n: Vec3, at: Vec3): Vec3 {
    const o = this.owner.get(col.handle);
    const town = this.townHouseOf.get(col.handle);
    // A two-story home's upper floor has the house's rooms on both sides of it: out is the side the piece's middle is on, up or down
    // (Spec 10 v0.31), but for a piece against its rim from outside.
    if (town?.floor && (Math.abs(n.y) > 0.7 || withinWalls(town.b!, at))) return { x: 0, y: at.y < col.translation().y ? -1 : 1, z: 0 };
    // Inside the house's envelope (in through an opening), out of one of its shapes is toward
    // the inside: away from the house would be through its wall (Spec 13 LAB-10).
    const hb = o ? o.house.building : town?.b;
    if (hb && insideEnvelope(hb, at)) {
      const mid = { x: hb.x + (hb.shift?.x ?? 0), y: SLAB_TOP + hb.wallHeight / 2, z: hb.z + (hb.shift?.z ?? 0) };
      const toward = { x: mid.x - at.x, y: mid.y - at.y, z: mid.z - at.z };
      const inn = n.x * toward.x + n.y * toward.y + n.z * toward.z >= 0 ? { x: n.x, y: n.y, z: n.z } : { x: -n.x, y: -n.y, z: -n.z };
      const li = Math.hypot(inn.x, inn.y, inn.z);
      if (li > 1e-6) return { x: inn.x / li, y: inn.y / li, z: inn.z / li };
    }
    // A typed building's flat parts: out is the side it's on.
    const c = o ? { x: o.house.building.x, y: at.y, z: o.house.building.z } : town && !town.flat ? { x: town.x, y: at.y, z: town.z } : col.translation();
    const away = { x: at.x - c.x, y: o || (town && !town.flat) ? 0 : at.y - c.y, z: at.z - c.z };
    const out = n.x * away.x + n.y * away.y + n.z * away.z < 0 ? { x: -n.x, y: -n.y, z: -n.z } : { x: n.x, y: n.y, z: n.z };
    // Never down: that only leads into the ground. (From under a typed building's ceiling it is the way out: Spec 10 v0.27.)
    if (out.y < 0 && !(town?.flat && hangs(col))) out.y = 0;
    const l = Math.hypot(out.x, out.y, out.z);
    return l > 1e-6 ? { x: out.x / l, y: out.y / l, z: out.z / l } : { x: 0, y: 1, z: 0 };
  }

  /** The house each light piece tore off (for its own-house exemption). */
  readonly ownerOfLight = new WeakMap<Piece, DetailHouse>();

  /** The contact normal (on `col`, toward the piece) between a fixed collider and a light
   *  piece's full box where it is now, or null: Collider.contactShape on the raw interface. */
  lightContactNormal(col: RAPIER.Collider, p: Piece): Vec3 | null {
    return this.normalAt(col.handle, p, 0);
  }
  /** The same by handle, for a collider up to `reach` (m) away. */
  private normalAt(handle: number, p: Piece, reach: number): Vec3 | null {
    const rp = this.rawPos;
    rp.x = p.pos.x;
    rp.y = p.pos.y;
    rp.z = p.pos.z;
    const rr = RAPIER.RotationOps.intoRaw(rot(p.q));
    const c = this.world.colliders.raw.coContactShape(handle, this.rawOf(this.boxOf(p, 0)), rp, rr, reach);
    rr.free();
    if (!c) return null;
    const n = c.normal1();
    const out = { x: n.x, y: n.y, z: n.z };
    n.free();
    c.free();
    return out;
  }

  /** Does a light piece's box (shrunk by 1 cm, so touching doesn't count) overlap anything
   *  fixed, where it is now or at the given pose? */
  overlapsFixed(p: Piece, pos: Vec3 = p.pos, q: Q = p.q, only?: DetailHouse): boolean {
    let hit = false;
    this.fixedAt(pos, q, this.boxOf(p, 0.01), (c) => {
      if (only && this.owner.get(c)?.house !== only) return true; // keep looking
      hit = true;
      return false;
    });
    return hit;
  }

  /** Query boxes by the piece's dims array and shrink (no key string per query, slice P). */
  private readonly boxByDims = new WeakMap<object, Map<number, RAPIER.Cuboid>>();
  private boxOf(p: Piece, shrink: number): RAPIER.Cuboid {
    let byShrink = this.boxByDims.get(p.def.dims);
    const hit = byShrink?.get(shrink);
    if (hit) return hit;
    const shape = this.boxFor(p, shrink);
    if (!byShrink) this.boxByDims.set(p.def.dims, (byShrink = new Map()));
    byShrink.set(shrink, shape);
    return shape;
  }
  private boxFor(p: Piece, shrink: number): RAPIER.Cuboid {
    const [L, W, T] = p.def.dims;
    const h = [L / 2, T / 2, W / 2].map((v) => Math.max(v - shrink, Math.min(v, 0.001)));
    const key = h.join(",");
    let shape = this.castShapes.get(key);
    if (!shape) this.castShapes.set(key, (shape = new RAPIER.Cuboid(h[0]!, h[1]!, h[2]!)));
    return shape;
  }
  /** Debug: which phase of the step is running (for crash reports). */
  phase = "";
  /** Wall time (ms) by phase, for profiling (Spec 18 v1.15); one object for all of an engine's worlds. */
  ms: DetailMs = newDetailMs();

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = STRUCT_DT;
    this.events = new RAPIER.EventQueue(true);
    // Thick ground so fast debris can't cross more than half of it in one step and pop out below.
    this.ground = this.world.createCollider(RAPIER.ColliderDesc.cuboid(GROUND_HALF, 20, GROUND_HALF).setTranslation(0, -20, 0).setFriction(0.8).setCollisionGroups(FIXED_GROUPS));
    this.foundationHold = new FoundationHold(
      this.world,
      {
        slabs: (each) => {
          for (const h of this.houses) if (h.slabCollider) each(h.slabCollider);
          for (const cols of this.townColliders.values()) each(cols[0]!);
        },
        inside: (slab, p) => {
          const b = this.houses.find((h) => h.slabCollider === slab)?.building ?? this.townHouseOf.get(slab.handle)?.b;
          return !!b && insideEnvelope(b, p);
        },
        skip: (handle) => this.trees.has(handle),
        moved: (handle) => this.lightBodies.has(handle) && this.pushed.add(handle),
      },
      {
        near: (p, r) => this.nearBuilding(p, r),
        parts: (pos, q, box, each) => this.partsAt(pos, q, box, each),
        skip: (handle) => this.lightBodies.has(handle),
      },
    );
  }

  /** Add a detailed house; `removed` members (already failed in the component model) are left out. */
  addHouse(b: Building, removed?: readonly boolean[], gradual = false): DetailHouse {
    const h = new DetailHouse(this, b, removed);
    this.houses.push(h);
    if (gradual) this.building.push(h);
    else h.build(Infinity);
    return h;
  }

  /** Houses still being built, in entry order. */
  private readonly building: DetailHouse[] = [];

  /** Spend this step's collider budget on houses still being built (Spec 09: a count, so runs
   *  stay deterministic). */
  private buildPending(): void {
    let budget = DETAIL.buildCollidersPerStep;
    while (this.building.length && budget > 0) {
      const h = this.building[0]!;
      const used = h.frozen ? 0 : h.build(budget, budget === DETAIL.buildCollidersPerStep);
      budget -= used;
      if (h.complete || h.frozen) this.building.shift();
      else if (!used) break; // the next member doesn't fit this step
    }
  }

  step(wind: WindSource): void {
    let t0 = performance.now();
    const took = (k: keyof DetailMs) => {
      const t1 = performance.now();
      this.ms[k] += t1 - t0;
      t0 = t1;
    };
    this.phase = "build";
    this.buildPending();
    const live = this.houses.filter((h) => !h.frozen && h.complete);
    took("build");
    this.phase = "loads";
    for (const h of live) h.loads(wind);
    took("loads");
    this.phase = "groups";
    for (const h of live) h.checkGroups();
    took("groups");
    this.phase = "aero";
    for (const h of live) h.aero(wind);
    for (const h of live) h.treeAero(wind);
    took("aero");
    for (const h of live) h.stepLight(wind);
    took("light");

    // Houses around moving pieces: build any this world doesn't have yet (Spec 10 v0.6).
    if (this.ensureTown) this.world.forEachActiveRigidBody((b) => {
      if (!b.isDynamic()) return;
      const t = b.translation();
      this.ensureTown!(t.x, t.z);
    });
    this.beforePhysics?.();
    // Soft CCD reaches past how far each body can move this step, spin included (Spec 10
    // v0.13): a fixed look-ahead let fast pieces (31 m/s = 0.52 m per step) end a step inside
    // a wall.
    this.world.forEachActiveRigidBody((b) => {
      if (!b.isDynamic()) return;
      const v = b.linvel();
      const w = b.angvel();
      const reach = (Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z) * this.radiusOf(b)) * STRUCT_DT * CCD_MARGIN;
      b.setSoftCcdPrediction(Math.max(SOFT_CCD_M, reach));
    });
    // Physics step; collect impact forces for the next step's checks.
    for (const h of live) h.clearContacts();
    this.recordLightPoses();
    took("town");
    this.phase = "world.step";
    this.world.step(this.events);
    took("physics");
    this.phase = "keep clear";
    this.keepBodiesClear();
    took("clear");
    this.phase = "events";
    // Impacts: only between a moving piece and something else, ignoring a piece's first half
    // second (it's separating from where it was attached) and forces near its own weight
    // (resting contact).
    const soften = STRUCT_DT / IMPACT_DURATION;
    const hitRubble: [DetailHouse, number][] = [];
    const glassHits: [DetailHouse, number, number, RAPIER.Collider][] = [];
    this.events.drainContactForceEvents((e) => {
      const raw = e.totalForce();
      const dir = { x: raw.x * soften, y: raw.y * soften, z: raw.z * soften };
      const mag = e.totalForceMagnitude() * soften;
      const bodies = [e.collider1(), e.collider2()].map((h) => this.world.getCollider(h)?.parent());
      const young = bodies.some((b) => b && this.time - (this.bornAt.get(b.handle) ?? -1e9) < 0.5);
      if (young) return;
      // Rapier reports the force on collider 2; collider 1 gets the equal and opposite force.
      const pairs: [number, number][] = [
        [e.collider1(), -1],
        [e.collider2(), 1],
      ];
      // A piece hitting a house around the zone: its stand-in (Spec 10 slice B).
      for (const [h, other] of [[e.collider1(), e.collider2()], [e.collider2(), e.collider1()]] as const) {
        if (!this.townPlaneOf.has(h)) continue;
        const oc = this.world.getCollider(other);
        const ob = oc?.parent();
        if (!oc || !ob || !ob.isDynamic()) continue;
        // Held against it (Spec 10 v0.18): only the arrival is a hit.
        const town = this.townHouseOf.get(h);
        if (town && !arrives(this.bodyContact(ob.handle), town.index, this.townPlaneOf.get(h)!, this.time)) continue;
        const m = ob.mass();
        // A tree hits as its stem or crown (Spec 15 v1.5).
        const part = this.trees.get(ob.handle)?.built.parts.get(oc.handle);
        const he = (oc.shape as RAPIER.Cuboid).halfExtents;
        const d = part ? [...part.dims].sort((a, b) => b - a) : he ? [he.x * 2, he.y * 2, he.z * 2].sort((a, b) => b - a) : [1, 0.1, 0.05];
        const thin = d[2]! < 0.02;
        const o = this.owner.get(other);
        const oid = o ? this.membersAt(o, oc, this.world.getCollider(h))[0]![0] : -1;
        this.recordTownHit(this.world.getCollider(h), oc.translation(), m, (e.totalForceMagnitude() * STRUCT_DT) / Math.max(m, 1e-6), d as [number, number, number], part ? part.family : thin ? "sheet" : d[0]! > 4 * d[1]! ? "rod" : "compact", o ? o.house.framing.members[oid]!.kind : part ? "tree" : "debris");
      }
      // A tree's contact held past the impact loads at its full force (Spec 09 v0.23): its
      // resting weight is a sustained load, not an impulse.
      const tree = bodies.find((b) => b && this.trees.has(b.handle));
      for (const [h, sign] of pairs) {
        const o = this.owner.get(h);
        if (!o) continue;
        let k = 1;
        if (tree) {
          const key = `${tree.handle}:${h}`;
          const was = this.held.get(key);
          const since = was && was.step >= this.stepCount - 1 ? was.since : this.time;
          this.held.set(key, { since, step: this.stepCount });
          if (this.time - since >= IMPACT_DURATION - 1e-9) k = 1 / soften;
        }
        const hit = o.box ? this.membersAt(o, this.world.getCollider(h), this.world.getCollider(h === e.collider1() ? e.collider2() : e.collider1())) : ([[o.id, 1]] as [number, number][]);
        // Glass breaks by the hit's momentum (Spec 10 IMP-21): J = F·dt, p = J / (1 + e).
        const id = hit[0]![0];
        if (o.house.framing.members[id]!.kind === "pane" && o.house.isAttached(id)) {
          const other = this.world.getCollider(h === e.collider1() ? e.collider2() : e.collider1());
          const ob = other?.parent();
          if (ob && ob.isDynamic()) glassHits.push([o.house, id, (e.totalForceMagnitude() * STRUCT_DT) / 1.1, other!]);
        }
        for (const [id, share] of hit) {
          const f = k * share;
          if (mag * f < 5 * o.house.framing.members[id]!.mass * GRAVITY) continue;
          // A hit on resting rubble brings it back to life (a tree's held weight isn't a hit).
          const r = o.house.rubbleHandleOf(id);
          if (r !== null && k === 1) hitRubble.push([o.house, r]);
          o.house.addContact(id, sign * f * dir.x, sign * f * dir.y, sign * f * dir.z);
        }
      }
    });
    for (const [h, r] of hitRubble) h.wakeRubble(r);
    for (const [h, id, p, other] of glassHits) {
      // The hitting piece's shape family: a thin plate spreads its contact (sheet), anything
      // else hits with an edge, corner or end.
      const o = this.owner.get(other.handle);
      const om = o ? o.house.framing.members[o.id]! : null;
      const thin = om ? Math.min(...om.shapes.map((sh) => Math.min(...sh.size))) < 0.02 && this.shapesOf(other.parent()) <= 3 : false;
      h.hitGlass(id, p, thin ? "sheet" : "compact");
    }
    if (this.held.size && this.stepCount % 60 === 0) for (const [key, v] of this.held) if (v.step < this.stepCount - 1) this.held.delete(key);
    this.time += STRUCT_DT;
    this.stepCount++;
    took("events");
  }

  /** How many shapes a body's parts have. */
  private shapesOf(b: RAPIER.RigidBody | null): number {
    let n = 0;
    for (let i = 0; b && i < b.numColliders(); i++) n += this.owner.get(b.collider(i).handle)?.box?.parts.length ?? 1;
    return n || 1;
  }

  /** A body's bounding radius about its origin (m), cached per body (its colliders don't change). */
  private readonly radii = new Map<number, number>();
  /** A body was removed: its handle may be reused. */
  forgetBody(handle: number): void {
    this.foundationHold.forget(handle);
    this.endedClear.delete(handle);
    this.radii.delete(handle);
    this.radiiCount.delete(handle);
  }
  private radiusOf(b: RAPIER.RigidBody): number {
    let r = this.radii.get(b.handle);
    if (r !== undefined && this.radiiCount.get(b.handle) === b.numColliders()) return r;
    r = 0;
    const t = b.translation();
    for (let i = 0; i < b.numColliders(); i++) {
      const c = b.collider(i);
      const p = c.translation();
      const he = (c.shape as RAPIER.Cuboid).halfExtents;
      const ext = he ? Math.hypot(he.x, he.y, he.z) : 0.5;
      r = Math.max(r, Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) + ext);
    }
    this.radii.set(b.handle, r);
    this.radiiCount.set(b.handle, b.numColliders());
    return r;
  }
  private readonly radiiCount = new Map<number, number>();

  /** Rubble (house, body handle) touching any of these colliders (their boxes overlap within
   *  1 cm: Rapier keeps no contacts between two fixed bodies); only rubble whose center of mass
   *  is above `aboveY` if given. */
  rubbleTouching(colliders: readonly RAPIER.Collider[], aboveY = -Infinity): [DetailHouse, number][] {
    const out: [DetailHouse, number][] = [];
    const seen = new Set<number>();
    const mine = new Set(colliders.map((c) => c.parent()?.handle));
    for (const c of colliders) {
      const { center, half } = colliderBox(c, 0.01);
      this.world.collidersWithAabbIntersectingAabb(center, half, (other) => {
        const p = other.parent();
        if (!p || mine.has(p.handle)) return true;
        const o = this.owner.get(other.handle);
        if (!o) return true;
        const h = o.house.rubbleHandleOf(o.id);
        if (h === null || seen.has(h)) return true;
        if (this.world.getRigidBody(h).worldCom().y <= aboveY) return true;
        seen.add(h);
        out.push([o.house, h]);
        return true;
      });
    }
    return out;
  }

  /** Stand-ins for a house around the zone, in place of the ones it had. */
  addTownHouse(index: number, b: Building): void {
    const old = this.townColliders.get(index);
    if (old) this.removeTownColliders(old);
    const parts = new Map<number, string>();
    const cols = buildTownColliders(this.world, b, this.townPlaneOf, parts);
    for (const c of cols) this.townHouseOf.set(c.handle, { x: b.x, z: b.z, index, b, floor: parts.get(c.handle) === "floor" });
    this.townColliders.set(index, cols);
  }

  /** Remove stand-in colliders of a house around the zone (its state changed, or one of this
   *  world's own houses replaced them). Whatever rests on them wakes first: rubble is fixed, and
   *  Rapier never wakes a fixed body (nor keeps contacts between two fixed bodies), so a pile
   *  on a roof that just blew off would otherwise stay in the air. */
  removeTownColliders(cols: readonly RAPIER.Collider[]): void {
    for (const [h, handle] of this.rubbleTouching(cols)) h.wakeRubble(handle);
    for (const c of cols) {
      const { center, half } = colliderBox(c, 0.01);
      this.world.collidersWithAabbIntersectingAabb(center, half, (other) => {
        const b = other.parent();
        if (b && b.isDynamic() && b.isSleeping()) b.wakeUp();
        return true;
      });
    }
    for (const c of cols) {
      this.townHouseOf.delete(c.handle);
      this.townPlaneOf.delete(c.handle);
      this.world.removeCollider(c, false);
    }
  }

  /**
   * These mobile homes slid off their piers (Spec 22 v1.17, BLDG-31): their walls go to where they stand now, and the loose pieces they
   * carry or push go along. Before the physics step. `place` moves the walls. (With no piece to take, the run goes on exactly as it would have.)
   */
  slide(sets: readonly BlockColliders[], place: () => void): void {
    const near = (p: Vec3) => sets.some(({ b }) => Math.hypot(p.x - b.x, p.z - b.z) < Math.hypot(b.width, b.depth) / 2 + UNIT_REACH);
    const loose: Loose[] = [];
    this.world.forEachRigidBody((body) => {
      if (!body.numColliders() || this.trees.get(body.handle)?.tree.hinge || !near(body.worldCom())) return;
      const house = this.houses.find((h) => h.rubble.has(body.handle) || h.groupBodies.has(body.handle));
      if (!body.isDynamic() && !house) return;
      loose.push({
        at: body.worldCom(),
        solids: Array.from({ length: body.numColliders() }, (_, i) => colliderSolid(body.collider(i))),
        touch: HEAVY.touchGap,
        body: true,
        wake: () => (house ? house.stir(body.handle) : body.wakeUp()),
        move: (by) => {
          const t = body.translation();
          body.setTranslation({ x: t.x + by.x, y: t.y + by.y, z: t.z + by.z }, true);
          this.foundationHold.placed(body);
        },
      });
    });
    for (const house of this.houses)
      for (const lp of house.light.values()) {
        const p = lp.piece;
        if (near(p.pos)) loose.push({ at: p.pos, solids: [solidOf(this.boxOf(p, 0), p.pos, rot(p.q))], touch: LIGHT_TOUCH, body: false, wake: () => house.stirLight(lp), move: (by) => (p.pos = { x: p.pos.x + by.x, y: p.pos.y + by.y, z: p.pos.z + by.z }) });
      }
    const own = new Set(sets.flatMap((s) => s.colliders.map((c) => c.handle)));
    const went = slideUnits(sets, loose, place, (at) => {
      const out = new Map<number, RAPIER.Collider>();
      for (const s of at)
        this.world.intersectionsWithShape(s.t, s.r, s.shape, (c) => (own.has(c.handle) || out.set(c.handle, c), true), RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, this.ground);
      return [...out.values()].map(colliderSolid);
    });
    if (went) this.world.propagateModifiedBodyPositionsToColliders();
  }

  dispose(): void {
    // (Rapier's own cleanup is off, `rapier/index.ts`: what this made by hand is freed by hand.)
    for (const r of this.rawShapes.values()) r.free();
    this.rawShapes.clear();
    this.rawPos.free();
    this.rawVel.free();
    this.world.free();
    this.events.free();
  }
}

/** One detailed house in the shared world. */
export class DetailHouse {
  readonly framing: Framing;
  readonly intact: boolean[];
  readonly failures: StructureFailure[] = [];
  /** Each connection's load at its last solve (N; Spec 13 member inspector): cladding from the
   *  local pressures, framing from the area-averaged ones, as each is checked. */
  readonly conLoad: Float32Array;
  /** Members retired with their body (left the area, invalid state, or removed on entry). */
  readonly lost: boolean[];
  /** Members dropped because their body's state became invalid (should stay 0). */
  lostMembers = 0;
  readonly lostWhy: Record<string, number> = {};
  /** Body handle → members, for the house's loose pieces. */
  readonly groupBodies = new Map<number, number[]>();
  /** Frozen: final state kept, no more physics. */
  frozen = false;
  /** Sim time the house left the zone (its pieces settle, then it freezes), or null. */
  releasedAt: number | null = null;
  /** Past its settle timeout: since when every piece has been down and creeping (s). */
  creepSince: number | null = null;
  /** Roof-height wind at the last step (mph), and whether the last load solve was skipped. */
  refMph = 0;
  calmSkipped = false;
  /** Inside pressure deficit (APC venting lag, Pa) and the last outward APC push (Pa). */
  deficitIn = 0;
  apc = 0;
  private apcStarted = false;
  private attached: boolean[];
  private contact: Vec3[];
  private touched = false;
  /** Last aerodynamic force on each member of a moving group (world axes). */
  private aeroForce: Vec3[];
  /** In-plane axes and extents of plate-like members, for rotational drag. */
  private plateExtent: ({ a: Vec3; b: Vec3; la: number; lb: number } | null)[];
  private readonly houseQ: Q;
  /** Its conjugate (world → house axes), made once: qconj(houseQ). */
  private readonly houseQInv: Q;
  private readonly body: RAPIER.RigidBody;
  private slab: RAPIER.Collider | null;
  /** Body each member currently belongs to. */
  private bodyOf: (RAPIER.RigidBody | null)[] = [];
  private frozenPose: MemberPose[] | null = null;
  /** Scratch force array for in-flight checks (indexed by member id; only a group's entries are used). */
  private readonly groupForces: Vec3[] = [];
  private groupLoads?: Float64Array;
  /** Resting rubble: fixed-in-place loose groups (body handle → members), and since when each
   *  moving group has been still (Spec 09 performance). */
  readonly rubble = new Map<number, number[]>();
  private readonly stillSince = new Map<number, number>();
  private rubbleTick = 0;
  /** Loose bodies' plates (body frame) and masses, by body handle. */
  private readonly platesOf = new Map<number, BodyPlate[]>();
  private readonly massOf = new Map<number, number>();
  /** Loose storage pieces' velocity last step (Spec 14 v1.4: a jump is an impact). */
  private readonly prevVel = new Map<number, Vec3>();
  private readonly plateForces: Vec3[] = [];
  /** Light members flying on the Spec 04 debris model: the piece, the rotation from member to
   *  piece axes, and the member-local center of the piece's box. */
  readonly light = new Map<number, LightPiece>();
  /** Member → the light piece carrying it. */
  private readonly lightOf = new Map<number, LightPiece>();

  /** Seeded per house: bumps under its light pieces (Spec 04 v1.7). */
  private readonly rng: () => number;

  constructor(
    private readonly sw: StructureWorld,
    readonly building: Building,
    removed?: readonly boolean[],
  ) {
    this.framing = buildFraming(building);
    this.rng = createRng(0x6c8e9cf5 ^ Math.imul(building.id + 1, 0x9e3779b1));
    const f = this.framing;
    this.intact = f.connections.map(() => true);
    this.conLoad = new Float32Array(f.connections.length);
    this.attached = f.members.map(() => true);
    this.lost = f.members.map(() => false);
    this.contact = f.members.map(() => ({ x: 0, y: 0, z: 0 }));
    this.aeroForce = f.members.map(() => ({ x: 0, y: 0, z: 0 }));
    this.plateExtent = f.members.map((m) => (m.area > 0 || (m.plate ?? 0) > 0 ? plateExtent(m.shapes) : null));
    this.houseQ = [0, Math.sin(building.yaw / 2), 0, Math.cos(building.yaw / 2)];
    this.houseQInv = qconj(this.houseQ);
    const world = sw.world;
    this.slab = world.createCollider(
      // Slab edge flush with the wall frames' outer face.
      RAPIER.ColliderDesc.cuboid((building.width + LUMBER.stud[1]) / 2, (SLAB_TOP + SLAB_DEPTH) / 2, (building.depth + LUMBER.stud[1]) / 2)
        .setTranslation(building.x, (SLAB_TOP - SLAB_DEPTH) / 2, building.z)
        .setRotation(rot(this.houseQ))
        .setFriction(0.8)
        .setCollisionGroups(FIXED_GROUPS),
    );
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(building.x, 0, building.z).setRotation(rot(this.houseQ)));
    // Members already gone (component-model failures before entry) are left out entirely.
    if (removed)
      for (const m of f.members)
        if (removed[m.id]) {
          this.lost[m.id] = true;
          this.attached[m.id] = false;
          for (const c of f.supportsOf[m.id]!) this.intact[c] = false;
          for (const c of f.carriesOf[m.id]!) this.intact[c] = false;
        }
    this.hadRemoved = !!removed;
    for (const m of f.members) if (this.lost[m.id]) this.bodyOf[m.id] = null;
  }

  /** Members whose colliders are built so far (entry is spread over steps, Spec 09). */
  private buildNext = 0;
  private hadRemoved = false;
  /** All colliders built: the house carries loads and can fail. */
  complete = false;

  /** Build colliders for the next members, up to `budget` colliders (at least one member if
   *  `atLeastOne`); returns how many were built. Completing the house drops whatever has no
   *  support. */
  build(budget: number, atLeastOne = true): number {
    const f = this.framing;
    let used = 0;
    while (this.buildNext < f.members.length && ((atLeastOne && used === 0) || used + f.members[this.buildNext]!.collision.length <= budget)) {
      const m = f.members[this.buildNext++]!;
      if (this.lost[m.id]) continue;
      this.addColliders(m.id, this.body);
      used += m.collision.length;
    }
    if (this.buildNext >= f.members.length && !this.complete) {
      this.complete = true;
      // Anything left without support falls now.
      if (this.hadRemoved) this.detach();
    }
    return used;
  }

  /** Attach member `id`'s shapes to `body` (body-local frame = house-local frame). */
  private addColliders(id: number, body: RAPIER.RigidBody): void {
    const m = this.framing.members[id]!;
    // Each collider gets its share of the member's real mass (set directly: the colliders are
    // slightly shrunk for clearance, so a density would understate thin parts' mass).
    const vol = m.collision.reduce((a, s) => a + shapeVolume(s), 0);
    for (const s of m.collision) this.addShape(m, s, (m.mass * shapeVolume(s)) / vol, body);
    this.bodyOf[id] = body;
  }

  private addShape(m: Member, s: Shape, mass: number, body: RAPIER.RigidBody): void {
    const p = qrot(m.q, s.pos);
    const q = qmul(m.q, s.q);
    let desc: RAPIER.ColliderDesc;
    if (s.tri) {
      // Triangular prism: convex hull of its corners, in body-local coordinates.
      const pts = shapePoints({
        ...s,
        pos: { x: 0, y: 0, z: 0 },
        q: [0, 0, 0, 1],
      });
      const kz = clear(s.size[2]) / (s.size[2] / 2);
      const flat = new Float32Array(pts.flatMap((v) => [v.x * 0.995, v.y * 0.995, v.z * kz]));
      desc = RAPIER.ColliderDesc.convexHull(flat) ?? RAPIER.ColliderDesc.cuboid(clear(s.size[0]), clear(s.size[1]), clear(s.size[2]));
    } else {
      desc = RAPIER.ColliderDesc.cuboid(clear(s.size[0]), clear(s.size[1]), clear(s.size[2]));
    }
    this.addCollider(desc.setMass(mass), { x: m.pos.x + p.x, y: m.pos.y + p.y, z: m.pos.z + p.z }, q, body, { house: this, id: m.id });
  }

  private addCollider(desc: RAPIER.ColliderDesc, pos: Vec3, q: Q, body: RAPIER.RigidBody, owner: Owner): void {
    desc.setTranslation(pos.x, pos.y, pos.z).setRotation(rot(q)).setFriction(REST_FRICTION).setRestitution(0.1);
    // Impact reporting only on moving pieces (a pair reports if either collider asks).
    if (body.isDynamic()) desc.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(500);
    // The standing house never moves: it only meets moving pieces (no pairs with the ground,
    // its slab or other fixed things).
    else if (body === this.body) desc.setCollisionGroups(FIXED_GROUPS);
    this.sw.owner.set(this.sw.world.createCollider(desc, body).handle, owner);
  }

  /** The shapes of a loose chunk (Spec 09 v0.26): boxes that fill one larger box are one collider, with its parts' mass where they are. */
  private addChunk(group: readonly number[], body: RAPIER.RigidBody): void {
    const { boxes, rest } = chunkBoxes(group.map((id) => this.framing.members[id]!));
    for (const box of boxes) {
      const { pos, q, size, parts } = box;
      const desc = RAPIER.ColliderDesc.cuboid(clear(size[0]), clear(size[1]), clear(size[2]));
      const mid = qrot(qconj(q), pos);
      const mass = parts.reduce((a, p) => a + p.mass, 0);
      if (parts.length > 1) {
        const at = (k: 0 | 1 | 2, o: number) => parts.reduce((a, p) => a + p.mass * ((p.lo[k] + p.hi[k]) / 2 - o), 0) / mass;
        const com = [at(0, mid.x), at(1, mid.y), at(2, mid.z)];
        const m = [mid.x + com[0]!, mid.y + com[1]!, mid.z + com[2]!];
        // About the common center, along the box's axes.
        const s = ([0, 1, 2] as const).map((k) => parts.reduce((a, p) => a + p.mass * ((p.hi[k] - p.lo[k]) ** 2 / 12 + ((p.lo[k] + p.hi[k]) / 2 - m[k]!) ** 2), 0));
        desc.setMassProperties(mass, { x: com[0]!, y: com[1]!, z: com[2]! }, { x: s[1]! + s[2]!, y: s[0]! + s[2]!, z: s[0]! + s[1]! }, { x: 0, y: 0, z: 0, w: 1 });
      } else desc.setMass(mass);
      this.addCollider(desc, pos, q, body, { house: this, id: parts[0]!.id, ...(parts.length > 1 ? { box } : {}) });
    }
    for (const { m, shape } of rest) this.addShape(m, shape, (m.mass * shapeVolume(shape)) / m.collision.reduce((a, s) => a + shapeVolume(s), 0), body);
    for (const id of group) this.bodyOf[id] = body;
  }

  /** World pose of a member (for rendering); lost members are parked far below ground. */
  memberPose(id: number): MemberPose {
    if (this.lost[id]) return { pos: { x: 0, y: -1e4, z: 0 }, q: [0, 0, 0, 1] };
    if (this.frozenPose) return this.frozenPose[id]!;
    const m = this.framing.members[id]!;
    const lt = this.lightOf.get(id);
    if (lt) {
      // The group's frame (house-local axes, like any loose body): orientation = piece
      // orientation ⊗ (house-local → piece axes); origin back from the box center.
      const qb = qmul(lt.piece.q, lt.r);
      const off = qrot(qb, lt.c);
      const p = qrot(qb, m.pos);
      return {
        pos: {
          x: lt.piece.pos.x - off.x + p.x,
          y: lt.piece.pos.y - off.y + p.y,
          z: lt.piece.pos.z - off.z + p.z,
        },
        q: qmul(qb, m.q),
      };
    }
    const body = this.bodyOf[id]!;
    const t = body.translation();
    const r = body.rotation();
    // Every body's local frame is house-local (dynamic bodies start at the house's pose).
    const bq: Q = [r.x, r.y, r.z, r.w];
    const p = qrot(bq, m.pos);
    return {
      pos: { x: t.x + p.x, y: t.y + p.y, z: t.z + p.z },
      q: qmul(bq, m.q),
    };
  }

  /** World poses of the members of light pieces that moved this step (each piece's frame
   *  computed once), appended as in `bodyPoses`. */
  lightPoses(house: number, out: number[]): void {
    for (const lt of this.lightMoved) {
      if (this.lost[lt.members[0]!]) continue;
      const qb = qmul(lt.piece.q, lt.r);
      const off = qrot(qb, lt.c);
      const ox = lt.piece.pos.x - off.x;
      const oy = lt.piece.pos.y - off.y;
      const oz = lt.piece.pos.z - off.z;
      for (const id of lt.members) pushMemberPose(out, house, id, ox, oy, oz, qb, this.framing.members[id]!);
    }
  }

  /** World poses of a body's members, appended as [house, member, px, py, pz, qx, qy, qz, qw]
   *  (the body's pose read once). */
  bodyPoses(body: RAPIER.RigidBody, group: readonly number[], house: number, out: number[]): void {
    const t = body.translation();
    const r = body.rotation();
    const bq: Q = [r.x, r.y, r.z, r.w];
    for (const id of group) pushMemberPose(out, house, id, t.x, t.y, t.z, bq, this.framing.members[id]!);
  }

  isAttached(id: number): boolean {
    return this.attached[id]!;
  }

  /** Does any envelope opening exist (a detached envelope member)? */
  /** Debris perforations (m²) per face 0–3 and the roof at 4 (Spec 10 v0.12), as a component
   *  house keeps them. */
  readonly holes = [0, 0, 0, 0, 0];
  /** A perforation by the town's debris: 1 m² of holes breaches the house (IMP-07, IMP-22). */
  addHole(face: number): void {
    if (face < 0 || face > 4) return;
    this.holes[face]! += IMPACT.holeArea;
    this.solved = null;
    if (this.holes.reduce((a, h) => a + h, 0) >= IMPACT.breachArea - 1e-9) this.wasBreached = true;
  }

  breached(): boolean {
    // Once open, always open: cache it (checked every step for every house).
    if (this.wasBreached) return true;
    for (const m of this.framing.members)
      if (!this.attached[m.id] && this.isEnvelope(m.id)) {
        this.wasBreached = true;
        return true;
      }
    return false;
  }
  private wasBreached = false;

  private isEnvelope(id: number): boolean {
    const m = this.framing.members[id]!;
    // Lost shingles leave the deck in place, interior walls and doors aren't envelope, and
    // neither are cladding (siding, veneer) or the parts outside the house (Spec 14).
    return m.area > 0 && m.kind !== "roofShingle" && m.kind !== "siding" && m.kind !== "veneer" && !m.exposed && !(m.face < 0 && (m.kind === "partition" || m.kind === "door"));
  }

  /** Internal pressure coefficient from openings left by detached wall/roof members. */
  internalCp(cpFace: number[]): number {
    let area = 0;
    let sum = 0;
    for (const m of this.framing.members) {
      if (this.attached[m.id] || !this.isEnvelope(m.id)) continue;
      area += m.area;
      sum += m.area * (m.face >= 0 ? cpFace[m.face]! : CP.roofAverage);
    }
    // Perforations are openings once the house is breached (the component rule, Spec 02/10).
    if (this.breached())
      for (let f = 0; f < 5; f++)
        if (this.holes[f]! > 0) {
          area += this.holes[f]!;
          sum += this.holes[f]! * (f < 4 ? cpFace[f]! : CP.roofAverage);
        }
    return area > 0 ? CPI.dominantOpeningFactor * (sum / area) : CPI.enclosed;
  }

  /** Wind at roof height over the house: the reference for envelope pressures (as Spec 02). */
  private reference(wind: WindSource): Vec3 {
    const b = this.building;
    return wind.at({ x: b.x, y: b.roofHeight, z: b.z });
  }

  /**
   * Forces on attached members, in house-local axes (the frame connection axes use).
   * `local` = component-and-cladding pressures (corner/field peaks) for checking fasteners of
   * small elements; otherwise area-averaged (main-structure) pressures for the framing.
   * `apc` = outward push of the atmospheric pressure change (Pa) on every envelope member.
   */
  attachedForces(local: boolean, w10: Vec3, apc = 0, windAt?: (id: number) => Vec3): Vec3[] {
    const b = this.building;
    const q = 0.5 * AIR_DENSITY * (w10.x * w10.x + w10.z * w10.z);
    const u = { x: w10.x, z: w10.z };
    const cpFace = [0, 1, 2, 3].map((k) => faceCp(u, faceNormal(b.yaw, k)));
    const cpi = this.internalCp(cpFace);
    const f = this.framing;
    // Is the envelope mostly gone? Then interior walls take wind like free-standing walls.
    let wallArea = 0;
    let wallLost = 0;
    for (const m of f.members)
      if (m.kind === "wallSheet") {
        wallArea += m.area;
        if (!this.attached[m.id]) wallLost += m.area;
      }
    // Open house (Spec 03's rule): half the walls or half the roof deck gone. Then interior
    // walls, and the exterior walls still standing, take wind like free-standing walls.
    let deckArea = 0;
    let deckLost = 0;
    for (const m of f.members)
      if (m.kind === "roofSheet") {
        deckArea += m.area;
        if (!this.attached[m.id]) deckLost += m.area;
      }
    const open = wallLost > 0.5 * wallArea || deckLost > 0.5 * deckArea;
    const wh = Math.hypot(w10.x, w10.z);
    // Main-structure roof pressures by slope and wind angle (ASCE 7 MWFRS, Spec 09 v0.7).
    const ul = qrot(this.houseQInv, { x: w10.x, y: 0, z: w10.z });
    // The roof's windward edge moves as the roof comes off: its leading edge is where the
    // standing roof begins (the flow separates there), not the original gable.
    const rafterXs = f.members.filter((m) => m.kind === "rafterPair" && this.attached[m.id]).map((m) => m.pos.x).sort((a, c) => a - c);
    const edgeGap = 1.5 * LUMBER.spacing;
    const roofCp = (m: { pos: Vec3 }) => roofMwfrsCp(m.pos, ul, b.width, b.roofHeight, windwardEdgeDistance(m.pos.x, rafterXs, ul.x, b.width, edgeGap));
    const uh = wh > 1e-9 ? { x: ul.x / wh, y: 0, z: ul.z / wh } : null;
    // Veneer still on each wall panel (m²): the sheathing behind it feels no wind (Spec 14).
    const veneerOn = new Map<number, number>();
    for (const m of f.members)
      if (m.kind === "veneer" && this.attached[m.id] && m.panel !== undefined) veneerOn.set(m.panel, (veneerOn.get(m.panel) ?? 0) + m.area);
    // (Against all the veneer the panel had: a share of it gone exposes that share.)
    const sheathOn = new Map<number, number>();
    if (f.features.veneer) for (const m of f.members) if (m.kind === "veneer" && m.panel !== undefined) sheathOn.set(m.panel, (sheathOn.get(m.panel) ?? 0) + m.area);
    // Interior walls still standing, by group (box action needs at least two).
    let coreStanding = 0;
    let otherStanding = 0;
    for (const m of f.members)
      if (m.kind === "partition" && this.attached[m.id] && m.wall !== undefined) {
        if (this.plan[m.wall]?.core) coreStanding++;
        else otherStanding++;
      }
    return f.members.map((m) => {
      // Veneer's weight bears on the foundation ledge, not on its ties (Spec 14).
      const g: Vec3 = { x: 0, y: m.bears && this.attached[m.id] ? 0 : -m.mass * GRAVITY, z: 0 };
      if (!this.attached[m.id]) return g;
      if (m.content) {
        // Contents (Spec 14 v1.3): drag on the face the wind meets, reaching them in proportion
        // to the exterior wall gone; the small interior room's contents feel only its doorway's
        // flow while two of its walls stand.
        if (wh < 1e-9 || wallLost <= 0) return g;
        const reach = (wallLost / wallArea) * (m.content.core && coreStanding >= 2 ? CONTENTS.enclosed : 1);
        const u2 = qrot(qconj(m.q), ul);
        const A = m.content.dragArea;
        const k = (q / (wh * wh)) * CONTENTS.cd * reach;
        const fl = qrot(m.q, { x: k * A[0] * u2.x * Math.abs(u2.x), y: 0, z: k * A[2] * u2.z * Math.abs(u2.z) });
        return { x: g.x + fl.x, y: g.y, z: g.z + fl.z };
      }
      if (m.exposed) {
        // Outside the envelope (Spec 14): the wind at its own position.
        const wl = windAt ? windAt(m.id) : w10;
        const wlh = Math.hypot(wl.x, wl.z);
        if (wlh < 1e-9) return g;
        const ql = 0.5 * AIR_DENSITY * wlh * wlh;
        const e = m.exposed;
        if (m.kind === "porchRoof") {
          // An attached canopy: roof suction on top, the front wall's pressure underneath
          // (the overhang rule, Spec 02), on the house's reference wind.
          const top = (local ? CP.deckField : CP.roofAverage) * this.sw.roofFactor;
          const pf = pressureForce(q * (top - cpFace[3]!), m.normal, m.area);
          return { x: g.x + pf.x, y: g.y + pf.y, z: g.z + pf.z };
        }
        if (e.freeWall) {
          const nw = qrot(this.houseQ, m.normal);
          const c = (wl.x * nw.x + wl.z * nw.z) / wlh;
          const pf = pressureForce(-ql * CP_FREESTANDING * c, m.normal, m.area);
          return { x: g.x + pf.x, y: g.y + pf.y, z: g.z + pf.z };
        }
        if (e.drag && e.dragArea && (!e.whenOpen || open)) {
          const ul2 = qrot(this.houseQInv, { x: wl.x / wlh, y: 0, z: wl.z / wlh });
          const u2 = qrot(qconj(m.q), ul2);
          const A = e.dragArea;
          const k = ql * e.drag;
          const fl = qrot(m.q, { x: k * A[0] * u2.x * Math.abs(u2.x), y: k * A[1] * u2.y * Math.abs(u2.y), z: k * A[2] * u2.z * Math.abs(u2.z) });
          return { x: g.x + fl.x, y: g.y + fl.y, z: g.z + fl.z };
        }
        return g;
      }
      if (m.kind === "veneer") {
        // Drained, vented air space behind it: outside pressure only, as siding.
        const pf = pressureForce(q * cpFace[m.face]!, m.normal, m.area);
        return { x: g.x + pf.x, y: g.y + pf.y, z: g.z + pf.z };
      }
      if (m.area <= 0) {
        // Exposed framing in an opened-up house: drag on its lumber.
        if (!open || !uh || (m.kind !== "wallFrame" && m.kind !== "rafterPair" && m.kind !== "gableFrame")) return g;
        const A = this.lumberArea(m.id);
        const u = qrot(qconj(m.q), uh); // wind direction in the member's axes
        const k = q * FRAMING_DRAG_CD;
        const fl = qrot(m.q, {
          x: k * A.x * u.x * Math.abs(u.x),
          y: k * A.y * u.y * Math.abs(u.y),
          z: k * A.z * u.z * Math.abs(u.z),
        });
        return { x: g.x + fl.x, y: g.y + fl.y, z: g.z + fl.z };
      }
      const n = m.normal;
      let area = m.area;
      let net: number;
      if (m.kind === "partition" || (m.kind === "door" && m.face < 0)) {
        if (wh < 1e-9 || wallLost <= 0) return g;
        // Free-standing wall, sheltered by what's left of the exterior: wind reaches it in
        // proportion to the exterior wall that's gone (the bathroom box is sheltered more).
        const nw = qrot(this.houseQ, n);
        const c = (w10.x * nw.x + w10.z * nw.z) / wh;
        const core = m.wall !== undefined && !!this.plan[m.wall]?.core;
        const box = (core ? coreStanding : otherStanding) >= 2 ? DETAIL.interiorBoxShare : 1;
        const reach = (wallLost / wallArea) * box * (core ? DETAIL.coreShelter : 1);
        net = -q * CP_FREESTANDING * c * reach; // positive c: wind blows along +n, pushing the wall that way
      } else if (m.kind === "roofShingle") {
        net = -q * (-(local ? (m.edge ? CP.coverEdge : CP.coverField) : roofCp(m)) * this.sw.roofFactor + cpi) - apc;
      } else if (m.kind === "roofSheet") {
        // Wind acts on the deck only where its shingles are gone.
        const covered = f.carriesOf[m.id]!.reduce((a, c) => {
          const s = f.connections[c]!.from;
          return a + (this.attached[s] && f.members[s]!.kind === "roofShingle" ? f.members[s]!.area : 0);
        }, 0);
        area = Math.max(m.area - covered, 0);
        if (area <= 0) return g;
        net = -q * (-(local ? (m.edge ? CP.deckEdge : CP.deckField) : roofCp(m)) * this.sw.roofFactor + cpi) - apc;
      } else if (open && m.face >= 0 && m.kind !== "siding") {
        // A standing piece of an opened-up house: free-standing wall loads.
        if (wh < 1e-9) return g;
        const nw = qrot(this.houseQ, n);
        const c = (w10.x * nw.x + w10.z * nw.z) / wh;
        net = -q * CP_FREESTANDING * c;
      } else if (m.kind === "siding") {
        // Vented cavity behind it: outside pressure only.
        net = q * cpFace[m.face]!;
      } else if (m.face >= 0) {
        if (m.kind === "wallSheet") {
          // Wind acts on the sheathing only where its siding is gone.
          const covered = f.carriesOf[m.id]!.reduce((a, c) => {
            const s = f.connections[c]!.from;
            return a + (this.attached[s] && f.members[s]!.kind === "siding" ? f.members[s]!.area : 0);
          }, 0);
          area = Math.max(m.area - covered, 0);
          // …and only where the veneer over its panel is gone.
          if (m.panel !== undefined && sheathOn.size) area *= Math.max(0, 1 - (veneerOn.get(m.panel) ?? 0) / (sheathOn.get(m.panel) ?? Infinity));
          if (area <= 0) return g;
        }
        net = q * (cpFace[m.face]! - cpi) - apc; // + pushes in; APC pushes out
      } else {
        return g;
      }
      const pf = pressureForce(net, n, area);
      return { x: g.x + pf.x, y: g.y + pf.y, z: g.z + pf.z };
    });
  }

  private fail(c: number, load: number, as?: { label: string; capacity: number }): void {
    const con = this.framing.connections[c]!;
    if (!this.intact[c]) return;
    this.intact[c] = false;
    this.solved = null;
    // Glass: once any part of a pane cracks, the whole pane breaks into its shards.
    const pane = this.framing.members[con.from]!.pane;
    if (pane !== undefined)
      for (const m of this.framing.members) if (m.pane === pane && m.id !== con.from) for (const s of this.framing.supportsOf[m.id]!) if (this.intact[s]) this.intact[s] = false;
    this.failures.push({
      time: this.sw.time,
      label: as?.label ?? con.label,
      member: this.framing.members[con.from]!.kind,
      load,
      capacity: as?.capacity ?? con.capacity,
      mph: this.refMph,
      con: c,
    });
  }

  /**
   * A piece hit a pane's shard with momentum p (kg·m/s): the pane breaks, whole, when p exceeds
   * its threshold (the town's per-pane fragility, Spec 10 IMP-03/IMP-21).
   */
  hitGlass(id: number, p: number, family: "sheet" | "compact"): boolean {
    const m = this.framing.members[id]!;
    if (m.kind !== "pane" || !this.attached[id]) return false;
    const pane = this.building.panes.findIndex((q) => q.panel === m.panel);
    if (pane < 0 || p <= glassThreshold(this.building, pane, family)) return false;
    const c = this.framing.supportsOf[id]!.find((k) => this.intact[k]);
    if (c === undefined) return false;
    // Broken by the hit, not by a load (the log shows it as an impact).
    this.fail(c, Infinity);
    this.detach();
    return true;
  }

  /**
   * A debris hit tore a cladding member (a shingle patch, a siding course) off its fasteners
   * (Spec 10 v0.17): every connection holding it fails at once, by impact. Returns whether it
   * was attached.
   */
  tearOff(id: number): boolean {
    if (!this.attached[id]) return false;
    const cs = this.framing.supportsOf[id]!.filter((k) => this.intact[k]);
    if (!cs.length) return false;
    for (const c of cs) this.fail(c, Infinity);
    this.detach();
    return true;
  }

  /** Turn newly unsupported members into dynamic bodies, grouped by remaining connections. */
  private detach(): void {
    const att = attachedToSlab(this.framing, this.intact);
    const loose = this.framing.members.filter((m) => this.attached[m.id] && !att[m.id] && !this.lost[m.id]).map((m) => m.id);
    for (const m of this.framing.members) if (this.lost[m.id]) att[m.id] = false;
    this.attached = att;
    this.solved = null;
    if (!loose.length) return;
    for (const g of groupsOf(this.framing, this.intact, loose)) this.makeBody(g, this.body);
  }

  private makeBody(group: number[], from: RAPIER.RigidBody): void {
    // Remove the group's colliders from the standing house (collect first: removing while
    // iterating isn't safe). A chunk coming apart goes whole, once its parts have bodies.
    const inGroup = new Set(group);
    const doomed: RAPIER.Collider[] = [];
    for (let i = 0; !from.isDynamic() && i < from.numColliders(); i++) {
      const c = from.collider(i);
      const o = this.sw.owner.get(c.handle);
      if (o && o.house === this && inGroup.has(o.id)) doomed.push(c);
    }
    // Rubble resting on members that come loose from the standing house must come back to life.
    const supported = from.isDynamic() ? [] : this.sw.rubbleTouching(doomed);
    for (const c of doomed) {
      this.sw.owner.delete(c.handle);
      this.sw.world.removeCollider(c, false);
    }
    const t = from.translation();
    const r = from.rotation();
    // Soft CCD: a fast chunk looks ahead along its path, so it can't skip through a thin wall,
    // sheet or slab edge in one 1/60 s step (Spec 10 v0.6).
    // Light pieces (thin sheets, single members) are also checked after every physics step and
    // pushed out of anything fixed they sink into (keepLightBodiesClear). (Full CCD was tried
    // for them: Rapier's time-of-impact search could hang on a body wedged between shapes.)
    const light = group.reduce((a, id) => a + this.framing.members[id]!.mass, 0) < DETAIL.lightKg;
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(t.x, t.y, t.z).setRotation(r).setCanSleep(true).setAngularDamping(0.3).setSoftCcdPrediction(SOFT_CCD_M);
    if (from.isDynamic()) {
      const v = from.linvel();
      const w = from.angvel();
      desc.setLinvel(v.x, v.y, v.z).setAngvel(w);
    }
    const body = this.sw.world.createRigidBody(desc);
    if (light) this.sw.lightBodies.set(body.handle, this);
    if (group.length > 1) this.addChunk(group, body);
    else this.addColliders(group[0]!, body);
    this.groupBodies.set(body.handle, group);
    this.sw.bornAt.set(body.handle, this.sw.time);
    for (const [h, handle] of supported) h.wakeRubble(handle);
  }

  /**
   * Launch (Spec 12): `members` become one free body, centered at `center` (world), moving at
   * `vel` and spinning at `spin`, turned so their longest axis lies along `axis` if given. They
   * break away from everything else (connections among them stay as they are, so the body can
   * still come apart under load). Only members still on the house or never built (a stripped
   * donor's) can be launched; members already flying are left alone. Their contacts count at
   * once: they were never attached, so there is no separation grace. Built by the same code as
   * members torn loose.
   */
  launch(members: readonly number[], center: Vec3, vel: Vec3, spin: Vec3, axis?: Vec3): RAPIER.RigidBody | null {
    const f = this.framing;
    const ids = [...new Set(members)].filter((id) => id >= 0 && id < f.members.length && !this.lightOf.has(id) && (!this.bodyOf[id] || this.bodyOf[id] === this.body));
    if (!ids.length) return null;
    const set = new Set(ids);
    for (const id of ids) {
      this.lost[id] = false;
      this.attached[id] = false;
      for (const c of [...f.supportsOf[id]!, ...f.carriesOf[id]!]) {
        const con = f.connections[c]!;
        this.intact[c] = set.has(con.from) && (con.to < 0 ? false : set.has(con.to)) ? this.intact[c]! : false;
      }
    }
    this.makeBody(ids, this.body);
    // Whatever lost its support to the launch falls as usual.
    this.detach();
    const body = this.bodyOf[ids[0]!]!;
    // House-local center of the group's boxes, and its longest axis.
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const id of ids) {
      const m = f.members[id]!;
      for (const sh of m.shapes)
        for (const p of shapePoints(sh)) {
          const q = qrot(m.q, p);
          const v = [m.pos.x + q.x, m.pos.y + q.y, m.pos.z + q.z];
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k]!, v[k]!);
            hi[k] = Math.max(hi[k]!, v[k]!);
          }
        }
    }
    const c: Vec3 = { x: (lo[0]! + hi[0]!) / 2, y: (lo[1]! + hi[1]!) / 2, z: (lo[2]! + hi[2]!) / 2 };
    let q: Q = this.houseQ;
    if (axis) {
      const d = [0, 1, 2].map((k) => hi[k]! - lo[k]!);
      const k = d.indexOf(Math.max(...d));
      const local: Vec3 = { x: k === 0 ? 1 : 0, y: k === 1 ? 1 : 0, z: k === 2 ? 1 : 0 };
      q = qmul(rotationBetween(qrot(this.houseQ, local), axis), this.houseQ);
    }
    const off = qrot(q, c);
    body.setRotation(rot(q), true);
    body.setTranslation({ x: center.x - off.x, y: center.y - off.y, z: center.z - off.z }, true);
    body.setLinvel(vel, true);
    body.setAngvel(spin, true);
    this.sw.bornAt.set(body.handle, this.sw.time - 1);
    return body;
  }

  /** Where a member is and how it moves: on its loose body or light piece (null if attached or
   *  lost). For tests and the wind tunnel. */
  freeState(id: number): { center: Vec3; vel: Vec3; members: number[]; bornAt: number } | null {
    const lp = this.lightOf.get(id);
    if (lp) return { center: { ...lp.piece.pos }, vel: { ...lp.piece.vel }, members: [...lp.members], bornAt: lp.piece.bornAt };
    const b = this.bodyOf[id];
    if (!b || b === this.body) return null;
    const g = this.groupBodies.get(b.handle) ?? this.rubble.get(b.handle);
    if (!g) return null;
    // The group's box center, as placed.
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const m of g) {
      const mm = this.framing.members[m]!;
      for (const sh of mm.shapes)
        for (const p of shapePoints(sh)) {
          const q = qrot(mm.q, p);
          const v = [mm.pos.x + q.x, mm.pos.y + q.y, mm.pos.z + q.z];
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k]!, v[k]!);
            hi[k] = Math.max(hi[k]!, v[k]!);
          }
        }
    }
    const t = b.translation();
    const r = b.rotation();
    const off = qrot([r.x, r.y, r.z, r.w], { x: (lo[0]! + hi[0]!) / 2, y: (lo[1]! + hi[1]!) / 2, z: (lo[2]! + hi[2]!) / 2 });
    const v = b.linvel();
    return { center: { x: t.x + off.x, y: t.y + off.y, z: t.z + off.z }, vel: { x: v.x, y: v.y, z: v.z }, members: [...g], bornAt: this.sw.bornAt.get(b.handle) ?? -Infinity };
  }

  /** Rubble body of a member, if it's resting rubble. */
  rubbleHandleOf(id: number): number | null {
    const b = this.bodyOf[id];
    return b && this.rubble.has(b.handle) ? b.handle : null;
  }

  /** Is the group's body touching only the ground, slabs, rubble or still pieces (not a
   *  standing house, which its weight must keep loading)? */
  private onlyFixedContacts(body: RAPIER.RigidBody): boolean {
    const world = this.sw.world;
    for (let i = 0; i < body.numColliders(); i++) {
      let ok = true;
      world.contactPairsWith(body.collider(i), (other) => {
        // (Rapier lists every pair; once one says no, the rest can't change the answer.)
        if (!ok) return;
        const p = other.parent();
        if (!p || p.handle === body.handle) return;
        // Leaning on a standing house: stays a body, so its weight keeps loading the structure
        // (two fixed bodies never touch in Rapier).
        const o = this.sw.owner.get(other.handle);
        if (p.isFixed() && o && o.house.isAttached(o.id)) {
          ok = false;
          return;
        }
        if (p.isFixed() || p.isSleeping()) return;
        // A neighbour that is itself still counts as settled (else two pieces lying against
        // each other would wait for each other forever).
        const v = p.linvel();
        const w = p.angvel();
        if (Math.hypot(v.x, v.y, v.z) >= DETAIL.rubbleSpeed || Math.hypot(w.x, w.y, w.z) >= DETAIL.rubbleSpin) ok = false;
      });
      if (!ok) return false;
    }
    return true;
  }

  /** Fix a still group in place as rubble (exactly where it lies). */
  private retire(handle: number, group: number[], body: RAPIER.RigidBody): void {
    body.setBodyType(RAPIER.RigidBodyType.Fixed, false);
    this.groupBodies.delete(handle);
    this.stillSince.delete(handle);
    this.rubble.set(handle, group);
  }

  /** Something moved it, or what it lay on: a loose body comes to life, and is still from here on, not since before. */
  stir(handle: number): void {
    this.wakeRubble(handle);
    this.stillSince.delete(handle);
    this.sw.world.getRigidBody(handle).wakeUp();
  }
  /** The same for a light piece, whose pose goes out with this step's. */
  stirLight(lp: LightPiece): void {
    Object.assign(lp.piece, { resting: false, grounded: false, snagged: false, snagDir: null });
    lp.held = false;
    lp.still = undefined;
    lp.stuck = lp.tries = 0;
    if (this.lightMoved.includes(lp)) return;
    this.lightMoved.push(lp);
    this.lightChanged.push(...lp.members);
  }

  /** Bring rubble back to life (at rest), with any rubble touching it (resting or leaning on
   *  it: a pile wakes together). */
  wakeRubble(handle: number): void {
    const group = this.rubble.get(handle);
    if (!group) return;
    const body = this.sw.world.getRigidBody(handle);
    const touching = this.sw.rubbleTouching(Array.from({ length: body.numColliders() }, (_, i) => body.collider(i)));
    this.rubble.delete(handle);
    body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.groupBodies.set(handle, group);
    for (const [h, other] of touching) h.wakeRubble(other);
  }

  clearContacts(): void {
    if (!this.touched) return;
    for (const c of this.contact) c.x = c.y = c.z = 0;
    this.touched = false;
  }

  addContact(id: number, x: number, y: number, z: number): void {
    const c = this.contact[id]!;
    c.x += x;
    c.y += y;
    c.z += z;
    this.touched = true;
  }

  /** Attached structure: load path with wind, APC, gravity and impact forces. */
  loads(wind: WindSource): void {
    const w10 = this.reference(wind);
    this.refMph = msToMph(Math.hypot(w10.x, w10.z));
    // APC: the inside deficit lags the outside one, venting faster once the envelope is open.
    const b = this.building;
    const out = wind.deficit(b.x, b.z);
    // A house entering the simulation has long since equalized with the slowly changing
    // outside pressure (it enters well away from the core): start with no difference.
    if (!this.apcStarted) {
      this.deficitIn = out;
      this.apcStarted = true;
    }
    const tau = this.breached() ? APC_TAU.breached : APC_TAU.sealed;
    this.deficitIn += (out - this.deficitIn) * (1 - Math.exp(-STRUCT_DT / tau));
    this.apc = out - this.deficitIn;
    let impact = false;
    if (this.touched) for (const m of this.framing.members) if (this.attached[m.id] && this.hasContact(m.id)) impact = true;
    // Calm skip: nothing can fail below this wind without impacts or APC (Spec 09).
    // (Scaled by this house's weakest connection: load goes as wind², so speed as its square root.)
    const calm = DETAIL.calmMph * Math.sqrt(Math.min(1, this.framing.weakest));
    this.calmSkipped = this.refMph < calm && !impact && Math.abs(this.apc) < DETAIL.calmApcPa * this.framing.weakest;
    if (this.calmSkipped) return;
    // Nothing in it could have come to its strength since its loads were last worked out (v0.26).
    if (!impact && this.waits(w10)) return;
    // 30 Hz like the component model (wind loads change over tenths of a second), houses on
    // alternate steps; at once when something hits it (an impact lasts one step).
    if (!impact && (this.sw.stepCount + this.building.id) % DETAIL.solveEvery !== 0) return;
    // Parts outside the envelope feel the wind where they stand (Spec 14).
    const windAt = this.exposedWind(wind);
    const local = this.attachedForces(true, w10, this.apc, windAt);
    const avg = this.attachedForces(false, w10, this.apc, windAt);
    if (impact) {
      const inv = qconj(this.houseQ);
      for (const m of this.framing.members) {
        if (!this.attached[m.id] || !this.hasContact(m.id)) continue;
        const c = qrot(inv, this.contact[m.id]!);
        for (const f of [local, avg])
          f[m.id] = {
            x: f[m.id]!.x + c.x,
            y: f[m.id]!.y + c.y,
            z: f[m.id]!.z + c.z,
          };
      }
    }
    const attachedIds = this.framing.members.filter((m) => this.attached[m.id]).map((m) => m.id);
    // Cladding fasteners against local pressures; framing against area-averaged pressures.
    const relieve = this.diaphragm();
    const resLocal = solveLoadPath(this.framing, local, this.intact, attachedIds, true, relieve);
    const resAvg = solveLoadPath(this.framing, avg, this.intact, attachedIds, true, relieve);
    const roofToWall = this.rafterHoldDowns();
    for (let c = 0; c < this.conLoad.length; c++) this.conLoad[c] = (this.framing.connections[c]!.cladding ? resLocal.loads[c] : resAvg.loads[c]) ?? 0;
    const failed = [
      ...resLocal.failed.filter((c) => this.framing.connections[c]!.cladding).map((c) => [c, resLocal.loads[c]!] as const),
      ...resAvg.failed.filter((c) => !this.framing.connections[c]!.cladding && !roofToWall.isHoldDown[c]).map((c) => [c, resAvg.loads[c]!] as const),
      ...this.sharedRafterFailures(resAvg.loads, roofToWall),
    ];
    // Studs broken in bending (STR-36): the frame lets go of the sill and of what bears on its
    // top plate at once, and blows in as a panel.
    const studs = this.studCheck(w10, this.apc);
    const broken = studs.filter((s) => s.M > s.cap);
    for (const s of broken) {
      const as = { label: "Studs (bending)", capacity: s.cap };
      for (const c of this.framing.supportsOf[s.id]!) if (this.intact[c]) this.fail(c, s.M, as);
      for (const c of this.framing.carriesOf[s.id]!) {
        const from = this.framing.members[this.framing.connections[c]!.from]!;
        if (this.intact[c] && (from.kind === "rafterPair" || from.kind === "gableFrame")) this.fail(c, s.M, as);
      }
    }
    // A porch roof that lost its outer support hangs off its ledger (Spec 14).
    const pried = this.porchCantilever(avg, failed.map(([c]) => c));
    if (failed.length || broken.length || pried.length) {
      for (const [c, load] of failed) this.fail(c, load);
      for (const [c, load, cap] of pried) this.fail(c, load, { label: "Porch ledger (prying)", capacity: cap });
      this.detach();
    } else if (!impact && !windAt) {
      let most = 0;
      for (const s of studs) most = Math.max(most, s.M / s.cap);
      for (const c of this.framing.connections) if (this.intact[c.id] && this.attached[c.from]) most = Math.max(most, this.conLoad[c.id]! / c.capacity);
      this.solved = { most, w: { ...w10 }, apc: this.apc, step: this.sw.stepCount };
    }
  }

  /** What its loads were last worked out from, and how near the most loaded part of it was to its strength (null: work them out). */
  private solved: { most: number; w: Vec3; apc: number; step: number } | null = null;

  /**
   * Can nothing in the house fail yet (Spec 09 v0.26)? Its loads grow with the wind's pressure and with the pressure
   * difference, less its own weight, which is under twice any part's strength: the share by which they may have grown is
   * half of what would close the gap. The wind's direction may turn by a few degrees.
   */
  private waits(w: Vec3): boolean {
    const s = this.solved;
    if (!s || DETAIL.waitSteps <= this.sw.stepCount - s.step) return false;
    const room = 1 - s.most;
    if (room <= 0) return false;
    const was = s.w.x * s.w.x + s.w.z * s.w.z;
    const now = w.x * w.x + w.z * w.z;
    const q = (0.5 * AIR_DENSITY * was * room) / 6;
    if (Math.abs(now - was) * 0.5 * AIR_DENSITY + Math.abs(this.apc - s.apc) > q) return false;
    // (cos of the angle between them, against that of `waitDeg` times the gap.)
    const dot = (w.x * s.w.x + w.z * s.w.z) / Math.sqrt(was * now);
    return dot >= Math.cos((DETAIL.waitDeg * room * Math.PI) / 180);
  }

  /**
   * Porch roof as a cantilever (Spec 14): once its beam has no standing post (or its rafters
   * have let go of the beam), the roof and beam hang off the ledger, which resists the moment
   * of their weight and uplift only by its fasteners' withdrawal over the ledger's depth.
   * Returns the ledger connections that pry off, with the moment and its capacity.
   */
  private porchCantilever(forces: Vec3[], failing: readonly number[]): [number, number, number][] {
    const f = this.framing;
    if (!f.features.porch) return [];
    const gone = new Set(failing);
    const holds = (c: number) => this.intact[c] && !gone.has(c);
    const out: [number, number, number][] = [];
    for (const roof of f.members) {
      if (roof.kind !== "porchRoof" || !this.attached[roof.id]) continue;
      const sup = f.supportsOf[roof.id]!;
      const toBeam = sup.find((c) => f.members[f.connections[c]!.to]?.kind === "porchBeam");
      const ledger = sup.filter((c) => c !== toBeam && holds(c));
      if (!ledger.length) continue;
      const beam = toBeam !== undefined ? f.connections[toBeam]!.to : -1;
      const beamHolds = beam >= 0 && this.attached[beam] && f.supportsOf[beam]!.some(holds);
      if (toBeam !== undefined && holds(toBeam) && beamHolds) continue;
      // Hanging: the roof's vertical load (and the beam's, if still nailed to it) about the
      // ledger, at their horizontal distance from the wall (local −Z is out from the front).
      const wallZ = roof.pos.z;
      let M = 0;
      const arm = (id: number) => Math.abs(f.members[id]!.pos.z - wallZ) + (id === roof.id ? PORCH_HALF_RUN(f.members[id]!) : 0);
      M += forces[roof.id]!.y * arm(roof.id);
      if (toBeam !== undefined && holds(toBeam) && beam >= 0 && this.attached[beam]) M += forces[beam]!.y * arm(beam);
      const withdraw = ledger.reduce((a, c) => {
        const con = f.connections[c]!;
        const lags = con.label === "Porch ledger lags";
        return a + con.capacity * (lags ? PORCH.lagWithdrawN / PORCH.lagShearN : PORCH.ledgerNailWithdrawN / PORCH.ledgerNailShearN);
      }, 0);
      const cap = withdraw * PORCH.ledgerLever;
      if (Math.abs(M) > cap) for (const c of ledger) out.push([c, Math.abs(M), cap]);
    }
    return out;
  }

  /** The wind at each attached exposed member's centre (world → house axes as `at` gives). */
  private exposedWind(wind: WindSource): ((id: number) => Vec3) | undefined {
    const f = this.framing;
    let any = false;
    const w: (Vec3 | undefined)[] = [];
    const b = this.building;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    for (const m of f.members) {
      if (!m.exposed || !this.attached[m.id]) continue;
      any = true;
      w[m.id] = wind.at({ x: b.x + m.pos.x * c + m.pos.z * s, y: m.pos.y, z: b.z - m.pos.x * s + m.pos.z * c });
    }
    return any ? (id) => w[id] ?? { x: 0, y: 0, z: 0 } : undefined;
  }

  /**
   * Diaphragm action (Spec 09 v0.7): a wall frame that still carries roof framing (rafters or
   * a gable) is braced at the top, so half its out-of-plane load goes up into the ceiling and
   * roof diaphragm (and on to the end walls, stiff in-plane) instead of down to its anchors.
   */
  private diaphragm(): (id: number, t: Vec3) => Vec3 {
    const f = this.framing;
    const H = this.building.wallHeight;
    return (id, t) => {
      const m = f.members[id]!;
      if (m.kind === "gableFrame") {
        // Braced at the top by the end of the roof (its nearest rafters and the sheathing over
        // them), through the roof diaphragm to the eave walls.
        if (!this.endRafters(m, DETAIL.gableBraceRafters).some((r) => this.attached[r])) return t;
        const along = (t.x * m.normal.x + t.z * m.normal.z) * DETAIL.gableDiaphragmShare;
        return {
          x: t.x - along * m.normal.x,
          y: t.y,
          z: t.z - along * m.normal.z,
        };
      }
      if (m.kind !== "wallFrame") return t;
      const braced = this.bracedAtTop(id);
      const n = m.normal;
      const out = t.x * n.x + t.z * n.z;
      if (braced) {
        const along = out * DETAIL.diaphragmShare;
        return { x: t.x - along * n.x, y: t.y, z: t.z - along * n.z };
      }
      // Unbraced: the wall overturns about its base when the moment of its out-of-plane load
      // (at mid-height) beats the base's moment capacity. Scale that load so the anchors' check
      // fails exactly then: load × (anchor capacity / overturning capacity).
      // (The base joint: the frame's own supports, i.e. its nailing to the sill plate.)
      const anchors = f.supportsOf[id]!.reduce((a, c) => a + (this.intact[c] ? f.connections[c]!.capacity : 0), 0);
      const len = Math.max(...m.collision.map((s) => s.pos.x + s.size[0] / 2)) - Math.min(...m.collision.map((s) => s.pos.x - s.size[0] / 2));
      // Leaning on standing neighbors (lapped top plates) and the corner post.
      const brace = 1 + DETAIL.wallNeighborBrace * this.standingNeighbors(id) + (this.cornerStands(id) ? DETAIL.wallCornerBrace : 0);
      const overturn = (brace * DETAIL.wallBaseMomentNmPerM * len) / (H / 2);
      const k = anchors > overturn ? anchors / overturn : 1;
      const extra = out * (k - 1);
      return { x: t.x + extra * n.x, y: t.y, z: t.z + extra * n.z };
    };
  }

  /** Is a wall frame braced at the top by the roof framing? Eave walls by the rafters bearing on
   *  them, end walls by the end rafter on their side (through the ceiling and roof diaphragm). A
   *  gable sitting on a wall doesn't brace it; it only adds load. */
  bracedAtTop(id: number): boolean {
    const f = this.framing;
    const m = f.members[id]!;
    return m.face === 1 || m.face === 3
      ? f.carriesOf[id]!.some((c) => this.intact[c] && this.attached[f.connections[c]!.from] && f.members[f.connections[c]!.from]!.kind === "rafterPair")
      : this.endRafters(m, DETAIL.endWallBraceRafters).some((r) => this.attached[r]);
  }

  /** Full-height studs in a wall frame (its vertical shapes over half the wall height). */
  private studCount(id: number): number {
    const H = this.building.wallHeight;
    return this.framing.members[id]!.shapes.filter((s) => s.size[1] > 0.5 * H).length;
  }

  /**
   * Stud bending (Spec 09 v0.18, STR-36): each standing wall frame's out-of-plane load from the
   * envelope it still carries, as the moment in its studs, against their bending capacity.
   */
  studCheck(w10: Vec3, apc: number): { id: number; W: number; M: number; cap: number; braced: boolean; n: number }[] {
    const f = this.framing;
    const b = this.building;
    const q = 0.5 * AIR_DENSITY * (w10.x * w10.x + w10.z * w10.z);
    const cpFace = [0, 1, 2, 3].map((k) => faceCp({ x: w10.x, z: w10.z }, faceNormal(b.yaw, k)));
    const cpi = this.internalCp(cpFace);
    const cap = studCapacity();
    const out: { id: number; W: number; M: number; cap: number; braced: boolean; n: number }[] = [];
    for (const m of f.members) {
      if (m.kind !== "wallFrame" || !this.attached[m.id]) continue;
      // The envelope still on this frame: its sheathing and glass (a bare frame lets wind through).
      let area = 0;
      for (const c of f.carriesOf[m.id]!) {
        const from = f.members[f.connections[c]!.from]!;
        if (this.intact[c] && this.attached[from.id] && (from.kind === "wallSheet" || from.kind === "pane" || from.kind === "door" || from.kind === "garageDoor")) area += from.area;
      }
      if (area <= 0) continue;
      const W = Math.abs(q * (cpFace[m.face]! - cpi) - apc) * area;
      const braced = this.bracedAtTop(m.id);
      const n = this.studCount(m.id);
      out.push({ id: m.id, W, M: studMoment(W, b.wallHeight, n, braced), cap, braced, n });
    }
    return out;
  }

  private planCache: ReturnType<typeof floorPlan> | null = null;
  private get plan() {
    return (this.planCache ??= floorPlan(this.building));
  }
  private framesCache: number[] | null = null;
  /** Wall frame ids by panel index (frames are built in panel order). */
  private get frameByPanel(): number[] {
    return (this.framesCache ??= this.framing.members.filter((m) => m.kind === "wallFrame").map((m) => m.id));
  }

  /** Standing frames next to this one on the same wall (0–2). */
  private standingNeighbors(id: number): number {
    const m = this.framing.members[id]!;
    const p = this.building.panels[m.panel!]!;
    let n = 0;
    this.building.panels.forEach((q, j) => {
      if (j !== m.panel && q.face === p.face && Math.abs(Math.abs(q.u - p.u) - (q.len + p.len) / 2) < 1e-6 && this.attached[this.frameByPanel[j]!]) n++;
    });
    return n;
  }

  /** Does the perpendicular wall's frame at this frame's corner still stand? */
  private cornerStands(id: number): boolean {
    const partner = this.building.cornerPartner[this.framing.members[id]!.panel!] ?? -1;
    return partner >= 0 && !!this.attached[this.frameByPanel[partner]!];
  }

  private readonly lumberAreas = new Map<number, Vec3>();
  /** Projected lumber area of a framing member facing each of its own axes (m²). */
  private lumberArea(id: number): Vec3 {
    let a = this.lumberAreas.get(id);
    if (!a) {
      a = { x: 0, y: 0, z: 0 };
      for (const s of this.framing.members[id]!.shapes) {
        const k = s.tri ? 0.5 : 1;
        a.x += k * s.size[1] * s.size[2];
        a.y += k * s.size[0] * s.size[2];
        a.z += k * s.size[0] * s.size[1];
      }
      this.lumberAreas.set(id, a);
    }
    return a;
  }

  private readonly endRafterLists = new Map<number, number[]>();
  /** The `n` rafter pairs nearest the end of the house a member faces (outermost first). */
  private endRafters(m: { id: number; normal: Vec3 }, n: number): number[] {
    const key = m.id * 16 + n;
    let list = this.endRafterLists.get(key);
    if (!list) {
      list = this.framing.members
        .filter((r) => r.kind === "rafterPair" && Math.sign(r.pos.x) === Math.sign(m.normal.x))
        .sort((a, b) => Math.abs(b.pos.x) - Math.abs(a.pos.x))
        .slice(0, n)
        .map((r) => r.id);
      this.endRafterLists.set(key, list);
    }
    return list;
  }

  private holdDowns: {
    isHoldDown: boolean[];
    byWall: Map<number, number[][]>;
  } | null = null;
  /** Each rafter pair's connections to each bearing wall face, rafters in order along the ridge. */
  private rafterHoldDowns() {
    if (this.holdDowns) return this.holdDowns;
    const f = this.framing;
    const isHoldDown = f.connections.map(() => false);
    const rafters = f.members.filter((m) => m.kind === "rafterPair").sort((a, b) => a.pos.x - b.pos.x);
    const byWall = new Map<number, number[][]>();
    for (const face of [1, 3])
      byWall.set(
        face,
        rafters.map(() => []),
      );
    rafters.forEach((r, i) => {
      for (const c of f.supportsOf[r.id]!) {
        const to = f.connections[c]!.to;
        const face = to >= 0 ? f.members[to]!.face : -1;
        if (face !== 1 && face !== 3) continue;
        byWall.get(face)![i]!.push(c);
        isHoldDown[c] = true;
      }
    });
    this.holdDowns = { isHoldDown, byWall };
    return this.holdDowns;
  }

  /**
   * Rafter hold-downs with load sharing through the sheathing (Spec 09 v0.7): a rafter's
   * connections to a wall fail when the mean demand/capacity of it and its neighbors (still
   * holding, on the same wall) exceeds 1.
   */
  private sharedRafterFailures(loads: ArrayLike<number>, hd: { byWall: Map<number, number[][]> }): (readonly [number, number])[] {
    const out: (readonly [number, number])[] = [];
    const k = DETAIL.rafterSharing;
    for (const list of hd.byWall.values()) {
      const ratio = list.map((cs) => {
        const live = cs.filter((c) => this.intact[c]);
        if (!live.length) return NaN;
        return live.reduce((a, c) => a + loads[c]!, 0) / live.reduce((a, c) => a + this.framing.connections[c]!.capacity, 0);
      });
      list.forEach((cs, i) => {
        if (Number.isNaN(ratio[i]!)) return;
        let sum = 0;
        let n = 0;
        for (let j = Math.max(0, i - k); j <= Math.min(list.length - 1, i + k); j++)
          if (!Number.isNaN(ratio[j]!)) {
            sum += ratio[j]!;
            n++;
          }
        if (sum / n > 1) for (const c of cs) if (this.intact[c]) out.push([c, loads[c]!] as const);
      });
    }
    return out;
  }

  private hasContact(id: number): boolean {
    const c = this.contact[id]!;
    return c.x !== 0 || c.y !== 0 || c.z !== 0;
  }

  /**
   * Break moving groups apart where their internal connections are overloaded: by impacts, and
   * in flight by inertial relief. A flying group accelerates as a whole, so each member's
   * connections carry its own wind force minus its share of the group's acceleration
   * (translation plus the centripetal pull of the spin). Gravity cancels in free flight.
   */
  checkGroups(): void {
    const inFlightCheck = this.sw.stepCount % IN_FLIGHT_EVERY === 0;
    const world = this.sw.world;
    for (const [handle, group] of [...this.groupBodies]) {
      if (group.length < 2) continue;
      const hit = this.touched && group.some((id) => this.hasContact(id));
      const body0 = world.getRigidBody(handle);
      if (!hit && !(inFlightCheck && !body0.isSleeping())) continue;
      const r = body0.rotation();
      const inv: Q = [-r.x, -r.y, -r.z, r.w];
      // The members' positions as `memberPose` gives them, the body's pose read once (Spec 18)
      const t0 = body0.translation();
      const bq: Q = [r.x, r.y, r.z, r.w];
      const relieved = inertialRelief(
        group.map((id) => this.framing.members[id]!.mass),
        group.map((id) => this.aeroForce[id]!),
        group.map((id) => {
          if (this.lost[id] || this.frozenPose || this.lightOf.has(id) || this.bodyOf[id]?.handle !== handle) return this.memberPose(id).pos;
          const p = qrot(bq, this.framing.members[id]!.pos);
          return { x: t0.x + p.x, y: t0.y + p.y, z: t0.z + p.z };
        }),
        body0.worldCom(),
        body0.angvel(),
      );
      // Only the group's entries are read by the solver (it runs over the group subset).
      const all = this.groupForces;
      group.forEach((id, i) => {
        const c = this.contact[id]!;
        const f = relieved[i]!;
        // Into the body's own axes (its colliders use house-local geometry).
        all[id] = qrot(inv, { x: f.x + c.x, y: f.y + c.y, z: f.z + c.z });
      });
      const res = solveLoadPath(this.framing, all, this.intact, group, false, undefined, (this.groupLoads ??= new Float64Array(this.framing.connections.length)));
      if (!res.failed.length) continue;
      for (const c of res.failed) this.fail(c, res.loads[c]!);
      const parts = groupsOf(this.framing, this.intact, group);
      if (parts.length < 2) continue;
      this.groupBodies.delete(handle);
      for (const p of parts) this.makeBody(p, body0);
      this.removeBody(body0);
    }
  }

  private removeBody(body: RAPIER.RigidBody): void {
    this.platesOf.delete(body.handle);
    this.massOf.delete(body.handle);
    this.prevVel.delete(body.handle);
    for (let i = 0; i < body.numColliders(); i++) this.sw.owner.delete(body.collider(i).handle);
    this.sw.bornAt.delete(body.handle);
    this.sw.forgetBody(body.handle);
    this.sw.world.removeRigidBody(body);
  }

  /** Aerodynamic forces on the house's moving groups, per member plate, from the wind where it is. */
  aero(wind: WindSource): void {
    const world = this.sw.world;
    // Rubble the wind could now move (lift above its weight, or push past friction) wakes, and
    // so does rubble with nothing left under it (what it rested on moved away or was removed:
    // Rapier never wakes a fixed body).
    if (this.rubble.size && this.rubbleTick++ % DETAIL.rubbleWindEvery === 0) {
      const wake: number[] = [];
      for (const [handle, group] of this.rubble) {
        const body = world.getRigidBody(handle);
        if (!this.sw.hasSupport(body)) {
          wake.push(handle);
          continue;
        }
        const tr = body.worldCom();
        const wc = wind.at(tr);
        if (Math.hypot(wc.x, wc.y, wc.z) < 0.5) continue;
        const rq = body.rotation();
        const plates = this.platesOf.get(handle) ?? bodyPlates(this.framing.members, group, this.plateExtent);
        this.platesOf.set(handle, plates);
        const M = this.massOf.get(handle) ?? group.reduce((a, id) => a + this.framing.members[id]!.mass, 0);
        this.massOf.set(handle, M);
        const still = { x: 0, y: 0, z: 0 };
        const { force: F } = rigidAero(
          {
            t: body.translation(),
            q: [rq.x, rq.y, rq.z, rq.w],
            com: tr,
            v: still,
            w: still,
          },
          plates,
          (p) => wind.at(p),
          group.length <= 8 ? wc : null,
          this.plateForces,
        );
        const W = M * GRAVITY;
        const Fh = Math.hypot(F.x, F.z);
        if (F.y >= W || Fh >= REST_FRICTION * (W - F.y) || overturns(body, tr, F, W)) wake.push(handle);
      }
      for (const h of wake) this.wakeRubble(h);
    }
    for (const [handle, group] of [...this.groupBodies]) {
      const body = world.getRigidBody(handle);
      // Numerical safety: drop a body whose state has gone invalid; cap runaway spin.
      // Use the center of mass: the body origin is the house origin, which can swing below the
      // ground when a piece tips over even though the piece itself is above it.
      const tr = body.worldCom();
      const lv = body.linvel();
      const gone = Math.abs(tr.x) > GROUND_HALF - 50 || Math.abs(tr.z) > GROUND_HALF - 50 || tr.y < -5;
      const bad = ![tr.x, tr.y, tr.z, lv.x, lv.y, lv.z].every(Number.isFinite);
      if (gone || bad) {
        const why = bad ? "invalid" : tr.y < -5 ? "below ground" : "left the area";
        this.lostWhy[why] = (this.lostWhy[why] ?? 0) + group.length;
        this.groupBodies.delete(handle);
        this.removeBody(body);
        this.lostMembers += group.length;
        for (const id of group) {
          this.lost[id] = true;
          this.bodyOf[id] = null;
        }
        continue;
      }
      // A storage piece hit hard (its velocity jumped by more than openSpeed in one step) spills
      // its goods (Spec 14 v1.4); a box is all goods and goes.
      if (group.length === 1 && this.framing.members[group[0]!]!.content?.goods) {
        const prev = this.prevVel.get(handle);
        this.prevVel.set(handle, { x: lv.x, y: lv.y, z: lv.z });
        if (prev && Math.hypot(lv.x - prev.x, lv.y - prev.y, lv.z - prev.z) > CONTENTS.box.openSpeed) {
          const id = group[0]!;
          if (this.spill(id, tr, lv)) {
            this.groupBodies.delete(handle);
            this.removeBody(body);
            this.bodyOf[id] = null;
            continue;
          }
          // Lighter now: its colliders carry the frame's mass only.
          const m = this.framing.members[id]!;
          const n = body.numColliders();
          for (let k = 0; k < n; k++) body.collider(k).setMass(m.mass / n);
          this.massOf.delete(handle);
        }
      }
      // A light piece (a member or small chunk), clear of the house: hand it to the Spec 04
      // debris model.
      if (this.sw.time - (this.sw.bornAt.get(handle) ?? 0) >= DETAIL.lightAfterS && group.reduce((a, id) => a + this.framing.members[id]!.mass, 0) < DETAIL.lightKg) {
        if (this.toLight(group, body)) continue;
      }
      const av = body.angvel();
      const spin = Math.hypot(av.x, av.y, av.z);
      // Resting rubble: still long enough, touching only fixed things.
      if (Math.hypot(lv.x, lv.y, lv.z) < DETAIL.rubbleSpeed && spin < DETAIL.rubbleSpin) {
        const since = this.stillSince.get(handle) ?? this.sw.time;
        this.stillSince.set(handle, since);
        if (this.sw.time - since >= DETAIL.rubbleAfterS - 1e-9 && this.onlyFixedContacts(body)) {
          // A light piece at rest goes to the debris model (as a sleeping one does); the rest
          // become rubble.
          const light = this.sw.time - (this.sw.bornAt.get(handle) ?? 0) >= DETAIL.lightAfterS && (this.massOf.get(handle) ?? group.reduce((a, id) => a + this.framing.members[id]!.mass, 0)) < DETAIL.lightKg;
          if (!(light && this.toLight(group, body, true))) this.retire(handle, group, body);
          continue;
        }
      } else this.stillSince.delete(handle);
      if (spin > MAX_SPIN)
        body.setAngvel(
          {
            x: (av.x * MAX_SPIN) / spin,
            y: (av.y * MAX_SPIN) / spin,
            z: (av.z * MAX_SPIN) / spin,
          },
          true,
        );
      body.resetForces(false);
      body.resetTorques(false);
      const asleep = body.isSleeping();
      let wc: Vec3 | null = null;
      if (asleep) {
        // A resting piece in calm air: nothing to do.
        wc = wind.at(tr);
        if (Math.hypot(wc.x, wc.y, wc.z) < 0.5) continue;
      }
      // (Read once: nothing since has changed the velocity, or the spin unless it was capped.)
      const v = lv;
      const w = spin > MAX_SPIN ? body.angvel() : av;
      const rq = body.rotation();
      const t = body.translation();
      let plates = this.platesOf.get(handle);
      if (!plates) {
        plates = bodyPlates(this.framing.members, group, this.plateExtent);
        this.platesOf.set(handle, plates);
      }
      let M = this.massOf.get(handle);
      if (M === undefined) {
        M = group.reduce((a, id) => a + this.framing.members[id]!.mass, 0);
        this.massOf.set(handle, M);
      }
      for (const id of group) this.aeroForce[id] = ZERO;
      // Wind varies over tens of metres: one sample at the center serves a piece smaller than a
      // few metres; large chunks sample it at each member.
      const oneSample = group.length <= 8 ? (wc ?? wind.at(tr)) : null;
      const forces = this.plateForces;
      const { force: F, torque: T } = rigidAero({ t, q: [rq.x, rq.y, rq.z, rq.w], com: tr, v, w }, plates, (p) => wind.at(p), oneSample, forces);
      // A piece at rest stays put until the wind can lift it or overcome friction; waking it
      // for less only makes the solver re-settle it every step (visible trembling).
      if (asleep) {
        const W = M * GRAVITY;
        if (F.y < W && Math.hypot(F.x, F.z) < REST_FRICTION * (W - F.y) && !overturns(body, tr, F, W)) continue;
      }
      for (let i = 0; i < plates.length; i++) this.aeroForce[plates[i]!.id] = forces[i]!;
      // Wake only a sleeping piece the wind can move: waking resets Rapier's sleep timer, so
      // passing it every step would keep settled debris awake (and trembling) forever.
      body.addForce(F, asleep);
      body.addTorque(T, asleep);
    }
  }

  /** Light members whose pose changed this step (moving, or just came to rest). */
  readonly lightChanged: number[] = [];
  /** Light pieces that moved this step (their members are in `lightChanged`). */
  private readonly lightMoved: LightPiece[] = [];
  private lightTick = 0;

  /**
   * Move a light group (one member or a small chunk) from its Rapier body onto a Spec 04
   * debris piece, if it's airborne high enough to tumble freely, small, lying flat on the
   * ground, or at rest (kept exactly as it lies). Not while a large piece tumbles or rolls
   * along the ground: the debris model would lay it flat at once. Returns true if moved.
   */
  private toLight(group: number[], body: RAPIER.RigidBody, still = false): boolean {
    // The group's box in house-local axes (the body's own frame): center and extents.
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    let mass = 0;
    for (const id of group) {
      const m = this.framing.members[id]!;
      mass += m.mass;
      for (const sh of m.shapes)
        for (const p of shapePoints(sh)) {
          const q = qrot(m.q, p);
          const v = [m.pos.x + q.x, m.pos.y + q.y, m.pos.z + q.z];
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k]!, v[k]!);
            hi[k] = Math.max(hi[k]!, v[k]!);
          }
        }
    }
    const d = [0, 1, 2].map((k) => Math.max(hi[k]! - lo[k]!, 0.002));
    const c: Vec3 = {
      x: (lo[0]! + hi[0]!) / 2,
      y: (lo[1]! + hi[1]!) / 2,
      z: (lo[2]! + hi[2]!) / 2,
    };
    // Piece axes: X = length, Y = thickness, Z = width (Spec 04).
    const thin = d.indexOf(Math.min(...d));
    const rest = [0, 1, 2].filter((k) => k !== thin);
    const long = d[rest[0]!]! >= d[rest[1]!]! ? rest[0]! : rest[1]!;
    const mid = rest[0] === long ? rest[1]! : rest[0]!;
    const r = axesToQuat(long, thin, mid);
    const t = body.translation();
    const rq = body.rotation();
    const qb: Q = [rq.x, rq.y, rq.z, rq.w];
    const off = qrot(qb, c);
    const center = { x: t.x + off.x, y: t.y + off.y, z: t.z + off.z };
    const v = body.linvel();
    const w = body.angvel();
    const com = body.worldCom();
    const rr = {
      x: center.x - com.x,
      y: center.y - com.y,
      z: center.z - com.z,
    };
    const first = this.framing.members[group[0]!]!;
    const piece: Piece = {
      id: group[0]!,
      kind: "osb",
      def: sheet(first.kind, d[long]!, d[mid]!, d[thin]!, mass),
      pos: center,
      vel: {
        x: v.x + (w.y * rr.z - w.z * rr.y),
        y: v.y + (w.z * rr.x - w.x * rr.z),
        z: v.z + (w.x * rr.y - w.y * rr.x),
      },
      q: qmul(qb, qconj(r)),
      spin: group[0]! % 2 ? 1 : -1,
      resting: false,
      snagged: false,
      snagDir: null,
      bornAt: this.sw.time,
      restedAt: Infinity,
      represents: 1,
      color: first.color,
      sourceId: this.building.id,
      maxWindMet: 0,
      liftOn: true,
      liftRoll: 0,
      gust: { x: 0, y: 0, z: 0 },
    };
    const asleep = still || body.isSleeping();
    // Thickness axis (piece Y) in the world: is it lying flat?
    const [qx, , qz] = piece.q;
    const flat = 1 - 2 * (qx * qx + qz * qz) > Math.cos(DETAIL.flatTiltRad);
    const onGround = center.y - d[thin]! / 2 < 0.05;
    if (asleep) {
      piece.resting = true;
      piece.grounded = true;
      piece.vel = { x: 0, y: 0, z: 0 };
      piece.restedAt = this.sw.time;
    } else if (flat && onGround) {
      // Sliding flat on its face: the debris model's sliding state, same heading.
      flattenPiece(piece);
      piece.vel.y = 0;
    } else if (d[long]! >= DETAIL.smallPieceM && center.y < d[long]! / 2 + DETAIL.lightClearance) {
      // A large piece not high enough to tumble freely on the debris model (any orientation
      // must clear the ground): it stays a rigid body until it's higher or at rest.
      return false;
    }
    this.groupBodies.delete(body.handle);
    this.removeBody(body);
    // Pushed clear of something fixed this step: its first pose is a collision correction.
    if (this.sw.pushed.has(body.handle)) piece.blocked = true;
    const lp: LightPiece = { piece, r, c, members: group };
    for (const id of group) {
      this.bodyOf[id] = null;
      this.lightOf.set(id, lp);
    }
    this.light.set(group[0]!, lp);
    this.sw.ownerOfLight.set(lp.piece, this);
    return true;
  }

  /** Step the house's light pieces on the Spec 04 model (no turbulence, ground contact only). */
  /**
   * Spill member `id`'s goods as fines (Spec 14 v1.4), at its place and speed: the sim launches
   * them in the town's debris field. True when nothing is left of it (a box): it's lost here.
   */
  private spill(id: number, pos: Vec3, vel: Vec3): boolean {
    const m = this.framing.members[id]!;
    const goods = m.content!.goods!;
    this.sw.opened.push({ house: this.building.id, pos: { x: pos.x, y: pos.y, z: pos.z }, vel: { x: vel.x, y: Math.max(vel.y, 0), z: vel.z }, mass: goods });
    m.content!.goods = 0;
    if (m.mass - goods > 0.5) {
      m.mass -= goods;
      return false;
    }
    this.lost[id] = true;
    this.lostMembers++;
    this.lostWhy["opened (fines)"] = (this.lostWhy["opened (fines)"] ?? 0) + 1;
    return true;
  }

  /** The houses around the light piece being stepped (no closure per piece: slice C). */
  private nearNow: readonly Building[] = NO_HOUSES;
  private readonly nearTargets = { near: (): readonly Building[] => this.nearNow, blocksNear: (x: number, z: number): readonly BlockBuilding[] => this.sw.blocksNear?.(x, z) ?? NO_BLOCKS };

  stepLight(wind: WindSource): void {
    this.lightChanged.length = 0;
    this.lightMoved.length = 0;
    if (!this.light.size) return;
    // Every step (60 Hz): poses go straight to the screen without interpolation, so a coarser
    // step would show as judder. Resting pieces check the wind 4 times a second.
    const checkResting = this.lightTick++ % 15 === 0;
    for (const [key, lp] of this.light) {
      const p = lp.piece;
      if (p.resting) {
        if (!checkResting) continue;
        // Held by something other than the floor: it falls once nothing is under it and the wind doesn't press it against a wall hard enough (Spec 09 v0.31).
        const hold = lp.held ? this.sw.lightHold(p, wind) : Infinity;
        lp.pinned = hold >= 1 && hold < Infinity;
        if (hold < 0 || (hold < 1 && !lp.caught)) {
          lp.slides = lp.stiff = hold >= 0;
          lp.touched = lp.caught = false;
          p.resting = false;
          p.grounded = false;
          p.snagged = false;
          p.snagDir = null;
        } else if ((lp.tries && (this.lightTick + key * 15) % (15 << lp.tries) >= 15) || !wakeIfForced(p, wind.at({ x: p.pos.x, y: 1, z: p.pos.z }))) continue;
        // (Held against something all that time: pressed to it again, it hasn't arrived anew; Spec 10 v0.18.)
        if (lp.held && p.contact) p.contact.t = this.sw.time;
        lp.held = false;
        lp.still = undefined;
      }
      // The houses around it (Spec 10 v0.6), and the ground under it: a slab top (this house's
      // or another's) or the ground.
      this.sw.ensureTown?.(p.pos.x, p.pos.z);
      const near = this.sw.townNear?.(p.pos.x, p.pos.z) ?? NO_HOUSES;
      this.nearNow = near;
      const targets = this.nearTargets;
      const floor = this.onSlab(p.pos) && p.pos.y - supportHeightOf(p) >= SLAB_TOP - 0.05 ? SLAB_TOP : near.length ? floorUnder(p, targets) : this.onSlab(p.pos) ? SLAB_TOP : this.sw.blocksNear ? floorUnder(p, targets) : 0;
      const from = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      const qFrom: Q = [p.q[0], p.q[1], p.q[2], p.q[3]];
      const holds = lp.members.length === 1 && !!this.framing.members[lp.members[0]!]!.content?.goods;
      const v0 = holds ? Math.hypot(p.vel.x, p.vel.y, p.vel.z) : 0;
      const wasGrounded = p.grounded;
      p.pos.y -= floor;
      // On the ground it feels the wind just above it (Spec 04 v1.6).
      stepPiece(p, wind.at({ x: p.pos.x, y: (p.grounded ? Math.max(p.pos.y, DEBRIS_REST_SAMPLE) : p.pos.y) + floor, z: p.pos.z }), STRUCT_DT);
      // (On the ground it lies down as any piece does: kept on end at the height of a flat one, half of it was in the ground.)
      if (lp.stiff && !p.grounded) p.q = [qFrom[0], qFrom[1], qFrom[2], qFrom[3]];
      // A box of small contents that lands hard opens: its contents go on as fines in the
      // town's debris field (Spec 14 v1.3), and the box is gone from this house.
      if (holds && !wasGrounded && p.grounded && v0 > CONTENTS.box.openSpeed) {
        p.pos.y += floor;
        const id = lp.members[0]!;
        if (this.spill(id, p.pos, p.vel)) {
          this.light.delete(key);
          this.lightOf.delete(id);
          this.lightChanged.push(id);
          continue;
        }
        p.def = { ...p.def, mass: this.framing.members[id]!.mass };
        p.pos.y -= floor;
      }
      // Rough ground (Spec 04 v1.7): bumps hop sliding pieces into the wind.
      if (isSliding(p)) bumpKick(p, Math.hypot(p.vel.x, p.vel.z) * STRUCT_DT, tableAt(DEBRIS.bumpSpacing, this.sw.terrain, p.pos.x, p.pos.z), this.rng);
      p.pos.y += floor;
      // Anything standing in the way (houses, rubble, other slabs): stop at it and bounce.
      // (Only near a house: in open air there is nothing to hit, and the sweep costs a query.)
      let close = closeToHouse(p, this.building);
      for (let i = 0; !close && i < near.length; i++) close = closeToHouse(p, near[i]!);
      const blocks = this.sw.blocksNear?.(p.pos.x, p.pos.z) ?? NO_BLOCKS;
      for (let i = 0; !close && i < blocks.length; i++) close = nearBlock(blocks[i]!, p.pos.x, p.pos.y, p.pos.z, p.def.dims[0] + 3);
      const clear = close && this.blockLight(p, from, qFrom, !!lp.slides);
      // (Found clear of everything by its own shape, the slab rule may only settle it: it goes by the piece's box in plan, and set
      // an 8 m strip passing over a slab's edge 4 m aside; Spec 10 v0.26.)
      if (near.length) unbury(p, targets, clear ? SETTLE : Infinity);
      this.holdStill(lp, wind);
      for (const id of lp.members) this.lightChanged.push(id);
      this.lightMoved.push(lp);
      if (Math.abs(p.pos.x) > GROUND_HALF - 50 || Math.abs(p.pos.z) > GROUND_HALF - 50 || p.pos.y > 5000) {
        this.light.delete(key);
        for (const id of lp.members) {
          this.lightOf.delete(id);
          this.lost[id] = true;
        }
        this.lostMembers += lp.members.length;
        this.lostWhy["left the area"] = (this.lostWhy["left the area"] ?? 0) + lp.members.length;
      } else if (this.sw.handOff && !p.resting && this.farFromGroup(p)) this.handOff(key, lp);
    }
  }

  /** Is a light piece more than DETAIL.handOffClearM outside every detailed house of its group
   *  (Spec 09 v0.22)? */
  private farFromGroup(p: Piece): boolean {
    for (const h of this.sw.houses) {
      const b = h.building;
      const r = Math.hypot(b.width, b.depth) / 2 + DETAIL.handOffClearM;
      const dx = p.pos.x - b.x;
      const dz = p.pos.z - b.z;
      if (dx * dx + dz * dz <= r * r) return false;
    }
    return true;
  }

  /** Pieces handed off so far, by member kind (one in DETAIL.handOffKeep goes on). */
  private readonly handOffCount = new Map<string, number>();

  /**
   * A far light piece leaves the zone (Spec 09 v0.22): the first of every DETAIL.handOffKeep of
   * this house's handed-off pieces of its member kind goes on in the town's debris field standing
   * for that many; the rest end here. Its members are lost to the house either way.
   */
  private handOff(key: number, lp: LightPiece): void {
    const p = lp.piece;
    const first = lp.members[0]!;
    const m0 = this.framing.members[first]!;
    const n = this.handOffCount.get(m0.kind) ?? 0;
    this.handOffCount.set(m0.kind, n + 1);
    if (n % DETAIL.handOffKeep === 0) {
      const goods = lp.members.length === 1 ? m0.content?.goods : undefined;
      this.sw.handed.push({
        member: first,
        def: p.def,
        pos: { ...p.pos },
        vel: { ...p.vel },
        q: [p.q[0], p.q[1], p.q[2], p.q[3]],
        spin: p.spin,
        liftRoll: p.liftRoll,
        gust: { ...p.gust },
        represents: DETAIL.handOffKeep,
        ...(goods ? { goods } : {}),
        ...(p.grounded ? { grounded: true } : {}),
        color: p.color,
        source: this.building.id,
      });
    }
    this.light.delete(key);
    for (const id of lp.members) {
      this.lightOf.delete(id);
      this.lost[id] = true;
    }
    this.lostMembers += lp.members.length;
    this.lostWhy["to the town field"] = (this.lostWhy["to the town field"] ?? 0) + lp.members.length;
  }

  /**
   * A light piece held in place by something other than the floor (rubble under it, a wall the
   * wind presses it against) comes to rest exactly where it is once it has stayed within
   * heldDrift and heldTurnDeg for heldAfterS while touching something (Spec 09 v0.16). The wind
   * failed to move it all that time, so it stays until the wind turns (Spec 04 snag rule) or
   * could lift it, or its support goes.
   */
  private holdStill(lp: LightPiece, wind: WindSource): void {
    const p = lp.piece;
    if (p.resting) return;
    const s = lp.still;
    const t = this.sw.time;
    const turned = s ? 2 * Math.acos(Math.min(1, Math.abs(s.q[0] * p.q[0] + s.q[1] * p.q[1] + s.q[2] * p.q[2] + s.q[3] * p.q[3]))) * (180 / Math.PI) : Infinity;
    lp.touched ||= !!p.blocked;
    if (!s || Math.hypot(p.pos.x - s.pos.x, p.pos.y - s.pos.y, p.pos.z - s.pos.z) > DETAIL.heldDrift || turned > DETAIL.heldTurnDeg) {
      // (Woken where it was held, it hasn't got away until it has moved from there; and one sliding down a wall, until nothing stopped it on the way.)
      if (s) {
        lp.tries = 0;
        if (!lp.slides || !lp.touched) lp.stiff = lp.slides = false;
        lp.touched = false;
      }
      lp.still = { pos: { ...p.pos }, q: [p.q[0], p.q[1], p.q[2], p.q[3]], t };
      lp.stuck = 0;
      return;
    }
    // Stopped at every step and not moved at all: there is nothing to wait for (v0.26).
    const stuck = !!p.blocked && Math.abs(p.pos.x - s.pos.x) + Math.abs(p.pos.y - s.pos.y) + Math.abs(p.pos.z - s.pos.z) < DETAIL.stuckDrift && turned < DETAIL.stuckTurnDeg;
    lp.stuck = stuck ? (lp.stuck ?? 0) + 1 : 0;
    const done = lp.stuck >= DETAIL.stuckSteps;
    if (!done && t - s.t < DETAIL.heldAfterS - 1e-9) return;
    const hold = p.grounded ? Infinity : this.sw.lightHold(p, wind);
    // (Sliding, it didn't get on either, though the wind hardly holds it: caught there.)
    const caught = hold >= 0 && hold < DETAIL.caughtShare && !!lp.slides;
    if (hold < 1 && !caught) {
      // Stopped short of what is in its way, over and over: it was its turning that ran into something. The speed it had
      // is gone, and it goes on without turning until it has got away from there (it hung in the air for good). At a wall's side it slides down (v0.31).
      if (done || (hold >= 0 && !lp.slides)) {
        p.vel = { x: 0, y: 0, z: 0 };
        lp.stiff = true;
        lp.slides = hold >= 0;
      }
      lp.still = { pos: { ...p.pos }, q: [p.q[0], p.q[1], p.q[2], p.q[3]], t };
      lp.stuck = 0;
      return;
    }
    lp.pinned = hold < Infinity && !caught;
    lp.caught = caught;
    lp.slides = false;
    lp.tries = done ? Math.min((lp.tries ?? 0) + 1, DETAIL.stuckTries) : 0;
    const w = wind.at({ x: p.pos.x, y: 1, z: p.pos.z });
    const wh = Math.hypot(w.x, w.z);
    p.resting = true;
    p.vel = { x: 0, y: 0, z: 0 };
    p.snagged = wh > 0;
    p.snagDir = wh > 0 ? { x: w.x / wh, z: w.z / wh } : null;
    p.restedAt = Math.min(p.restedAt, t);
    lp.held = true;
    lp.still = undefined;
    lp.stuck = 0;
  }

  /** Stop a light piece where its box first meets something fixed, and bounce it off. Returns whether it ends clear of everything
   *  fixed (not known while it is tangled in its own house). One that slides down a wall goes the rest of its step along it (Spec 09 v0.31). */
  private blockLight(p: Piece, from: Vec3, qFrom: Q, slides: boolean): boolean {
    p.blocked = false;
    // Still tangled in its own house where it tore off (a shard in its window frame, drywall
    // between studs): let it work itself free rather than pin it there. Once clear, it stays
    // clear (no need to ask again).
    if (!p.clearOfHouse) {
      if (this.sw.overlapsFixed(p, from, qFrom, this)) return false;
      p.clearOfHouse = true;
    }
    const hit = this.sw.castLight(p, from);
    if (hit && hit.time_of_impact < 1) {
      const n = hit.normal1;
      const vn = -(p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z);
      const o = this.sw.owner.get(hit.collider.handle);
      // Held against a house (a town house's stand-in plane, or a detailed house's members):
      // only an arrival hits it; a contact in a sustained episode is a press (Spec 10 v0.18).
      const town = this.sw.townHouseOf.get(hit.collider.handle);
      const plane = this.sw.townPlaneOf.get(hit.collider.handle);
      const key = town && plane !== undefined ? { house: town.index, plane } : o ? { house: o.house.building.id, plane: -1 } : null;
      const arrival = !key || vn <= 0 || arrives(p, key.house, key.plane, this.sw.time);
      if (arrival) {
        // A house around the zone: the hit counts there (Spec 10 slice B).
        this.sw.recordTownHit(hit.collider, hit.witness1, p.def.mass, vn, p.def.dims, p.def.family, p.def.label);
        // Into glass: its momentum may break the pane (it stops there this step either way).
        if (o && vn > 0) o.house.hitGlass(o.id, p.def.mass * vn, p.def.family === "sheet" ? "sheet" : "compact");
      }
      p.blocked = true;
      p.resting = false;
      const t = Math.max(hit.time_of_impact - 0.02, 0);
      p.pos = { x: from.x + (p.pos.x - from.x) * t, y: from.y + (p.pos.y - from.y) * t, z: from.z + (p.pos.z - from.z) * t };
      this.bounceLight(p, n, arrival ? IMPACT.restitution : 0);
      if (slides) {
        // (A hair off the wall: pressed to it, the sweep takes going along it for going into it.)
        const at = { x: p.pos.x + n.x * SLIDE_GAP, y: p.pos.y + n.y * SLIDE_GAP, z: p.pos.z + n.z * SLIDE_GAP };
        const left = (1 - t) * STRUCT_DT;
        p.pos = { x: at.x + p.vel.x * left, y: at.y + p.vel.y * left, z: at.z + p.vel.z * left };
        const next = this.sw.castLight(p, at);
        if (next && next.time_of_impact < 1) {
          const s = Math.max(next.time_of_impact - 0.02, 0) * left;
          p.pos = { x: at.x + p.vel.x * s, y: at.y + p.vel.y * s, z: at.z + p.vel.z * s };
        }
      }
    }
    // Wherever it ended up, never inside anything fixed (a sweep misses a piece that turns
    // into a surface, or one that slips across the middle of a thin sheet it already touched).
    return this.keepClear(p, from, qFrom);
  }

  /** Bounce a light piece's velocity off a surface with normal n (toward the piece). */
  private bounceLight(p: Piece, n: Vec3, e: number = IMPACT.restitution): void {
    const vn = -(p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z);
    if (vn <= 0) return;
    p.vel.x += (1 + e) * vn * n.x;
    p.vel.y += (1 + e) * vn * n.y;
    p.vel.z += (1 + e) * vn * n.z;
    const un = p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z;
    const tx = p.vel.x - un * n.x;
    const ty = p.vel.y - un * n.y;
    const tz = p.vel.z - un * n.z;
    const vt = Math.hypot(tx, ty, tz);
    const keep = vt > 1e-9 ? Math.max(vt - IMPACT.friction * (1 + e) * vn, 0) / vt : 0;
    p.vel = { x: un * n.x + tx * keep, y: un * n.y + ty * keep, z: un * n.z + tz * keep };
  }

  /**
   * A light piece must end its step outside everything fixed (Spec 10 v0.9): if it only
   * overlaps now, it goes back to where (and how) it was; if it already overlapped, it is
   * pushed out along the surface's normal, 1 cm at a time, until clear. Returns whether it is.
   */
  private keepClear(p: Piece, from: Vec3, qFrom: Q): boolean {
    const sw = this.sw;
    const over = sw.overlappingFixed(p);
    if (!over) return true;
    p.blocked = true;
    p.resting = false;
    if (!sw.overlappingFixed(p, from, qFrom)) {
      p.pos = { ...from };
      p.q = qFrom;
      const n = sw.lightContactNormal(over, p);
      if (n) this.bounceLight(p, n);
      return true;
    }
    for (let k = 0; k < 40; k++) {
      const col = sw.overlappingFixed(p);
      if (!col) return true;
      // (Pushed out, never below the ground.)
      p.pos.y = Math.max(p.pos.y, supportHeightOf(p));
      const cn = sw.lightContactNormal(col, p);
      const n = sw.outward(col, cn ?? { x: 0, y: 1, z: 0 }, p.pos);
      p.pos = { x: p.pos.x + n.x * 0.01, y: p.pos.y + n.y * 0.01, z: p.pos.z + n.z * 0.01 };
      const vn = p.vel.x * n.x + p.vel.y * n.y + p.vel.z * n.z;
      if (vn < 0) p.vel = { x: p.vel.x - vn * n.x, y: p.vel.y - vn * n.y, z: p.vel.z - vn * n.z };
    }
    return false;
  }

  /** This house's slab collider (null once frozen). */
  get slabCollider(): RAPIER.Collider | null {
    return this.slab;
  }

  /** Is a world point over this house's slab? */
  private onSlab(p: Vec3): boolean {
    const b = this.building;
    const l = qrot(this.houseQInv, { x: p.x - b.x, y: 0, z: p.z - b.z });
    const td = LUMBER.stud[1];
    return Math.abs(l.x) < (b.width + td) / 2 && Math.abs(l.z) < (b.depth + td) / 2;
  }

  /** Tree bodies that fell or were thrown onto this house (Spec 15 v1.5), by body handle. */
  readonly trees = new Map<number, TreeRec>();
  /** Trees laid as it froze: [piece id, px, py, pz, qx, qy, qz, qw] × k, until collected. */
  readonly laid: number[] = [];
  private treeTick = 0;

  /** A tree body in this house's world: debris piece `id`, at its pose. */
  addTree(id: number, tree: TreeBody, pose: { pos: Vec3; q: readonly [number, number, number, number]; vel: Vec3; angVel: Vec3 }): void {
    const built = buildTreeBody(this.sw.world, tree, pose, { friction: REST_FRICTION, restitution: 0.1, softCcd: SOFT_CCD_M, threshold: 500, hooks: false });
    const rec: TreeRec = { id, house: this, tree, built, plates: treePlates(tree), reported: false };
    this.trees.set(built.body.handle, rec);
    this.sw.trees.set(built.body.handle, rec);
  }

  /** The wind on its trees' plates (Spec 15 v1.2's plates). A sleeping one wakes when what held
   *  it up is gone (Rapier doesn't wake a body for a removed collider). */
  treeAero(wind: WindSource): void {
    if (!this.trees.size) return;
    const check = this.treeTick++ % DETAIL.rubbleWindEvery === 0;
    for (const rec of this.trees.values()) {
      const body = rec.built.body;
      if (body.isSleeping()) {
        if (check && !this.sw.hasSupport(body)) body.wakeUp();
        continue;
      }
      body.resetForces(false);
      body.resetTorques(false);
      const r = body.rotation();
      const com = body.worldCom();
      const { force: F, torque: T } = rigidAero({ t: body.translation(), q: [r.x, r.y, r.z, r.w], com, v: body.linvel(), w: body.angvel() }, rec.plates, (p) => wind.at(p), null, this.plateForces);
      body.addForce(F, false);
      body.addTorque(T, false);
    }
  }

  /** Poses of its trees that moved (or are new): [id, px, py, pz, qx, qy, qz, qw] × k. */
  treePoses(out: number[]): void {
    for (const rec of this.trees.values()) {
      const body = rec.built.body;
      if (rec.reported && body.isSleeping()) continue;
      rec.reported = true;
      const t = body.translation();
      const r = body.rotation();
      out.push(rec.id, t.x, t.y, t.z, r.x, r.y, r.z, r.w);
    }
  }

  /** Lay its trees where they lie (into `laid`) and take them out of the world. */
  private layTrees(): void {
    for (const rec of [...this.trees.values()]) {
      const body = rec.built.body;
      const t = body.translation();
      const r = body.rotation();
      this.laid.push(rec.id, t.x, t.y, t.z, r.x, r.y, r.z, r.w);
      this.removeTree(rec);
    }
  }

  /** Free trees (thrown tops) gone beyond the house's reach (top length + HEAVY.houseReach from
   *  its slab, as they were sent): out of the world, into `out` for the heavy world. */
  treesAway(out: TreeBack[]): void {
    const b = this.building;
    const hs = slabHalf(b);
    for (const rec of [...this.trees.values()]) {
      if (rec.tree.hinge) continue;
      const body = rec.built.body;
      const c = body.worldCom();
      const l = qrot(this.houseQInv, { x: c.x - b.x, y: 0, z: c.z - b.z });
      const d = Math.hypot(Math.max(Math.abs(l.x) - hs.x, 0), Math.max(Math.abs(l.z) - hs.z, 0));
      if (d <= rec.tree.stemLen + HEAVY.houseReach) continue;
      const t = body.translation();
      const r = body.rotation();
      const v = body.linvel();
      const w = body.angvel();
      out.push({ id: rec.id, pos: { x: t.x, y: t.y, z: t.z }, q: [r.x, r.y, r.z, r.w], vel: { x: v.x, y: v.y, z: v.z }, angVel: { x: w.x, y: w.y, z: w.z } });
      this.removeTree(rec);
    }
  }

  private removeTree(rec: TreeRec): void {
    const handle = rec.built.body.handle;
    this.trees.delete(handle);
    this.sw.trees.delete(handle);
    this.sw.forgetBody(handle);
    this.sw.world.removeRigidBody(rec.built.body);
    if (rec.built.anchor) this.sw.world.removeRigidBody(rec.built.anchor);
  }

  /** Loose bodies, light pieces and trees still moving. */
  get movingGroups(): number {
    let n = 0;
    for (const [h] of this.groupBodies) if (!this.sw.world.getRigidBody(h).isSleeping()) n++;
    for (const rec of this.trees.values()) if (!rec.built.body.isSleeping()) n++;
    for (const { piece } of this.light.values()) if (!piece.resting) n++;
    return n;
  }

  /** Does the wind alone hold a light piece up a wall (Spec 09 v0.31)? It comes down when the wind drops, so its house doesn't freeze yet. */
  get windHolds(): boolean {
    for (const lp of this.light.values()) if (lp.pinned && lp.piece.resting) return true;
    return false;
  }

  /** Is any loose piece still falling, toppling or flying (Spec 09 v0.15)? A piece counts as
   *  settled enough to freeze when it creeps (under DETAIL.creepSpeed and creepSpin) while
   *  supported: a rigid piece with something under it (its colliders, lowered 5 cm, touch
   *  something else), a light piece on the ground or lying or leaning on anything fixed. One the wind holds up isn't settled. */
  unsettled(): boolean {
    if (this.windHolds) return true;
    const world = this.sw.world;
    for (const { piece } of this.light.values()) {
      if (piece.resting) continue;
      const v = Math.hypot(piece.vel.x, piece.vel.y, piece.vel.z);
      if (v >= DETAIL.creepSpeed || (!piece.grounded && !this.sw.lightSupported(piece))) return true;
    }
    for (const handle of [...this.groupBodies.keys(), ...this.trees.keys()]) {
      const body = world.getRigidBody(handle);
      if (body.isSleeping()) continue;
      const v = body.linvel();
      const w = body.angvel();
      if (Math.hypot(v.x, v.y, v.z) >= DETAIL.creepSpeed || Math.hypot(w.x, w.y, w.z) >= DETAIL.creepSpin || !this.sw.hasSupport(body)) return true;
    }
    return false;
  }

  /** Freeze: keep every member's final pose, remove the house's bodies from the world. */
  freeze(): void {
    if (this.frozen) return;
    if (!this.complete) this.build(Infinity);
    this.frozenPose = this.framing.members.map((m) => this.memberPose(m.id));
    this.layTrees();
    for (const [h] of this.groupBodies) this.removeBody(this.sw.world.getRigidBody(h));
    for (const [h] of this.rubble) this.removeBody(this.sw.world.getRigidBody(h));
    this.groupBodies.clear();
    this.rubble.clear();
    this.light.clear();
    this.lightOf.clear();
    this.removeBody(this.body);
    if (this.slab) this.sw.world.removeCollider(this.slab, false);
    this.slab = null;
    this.frozen = true;
  }
}

/** A light group flying on the Spec 04 debris model. */
/** 5 mm clearance so neighboring parts don't overlap once one of them comes loose; only
 *  1 mm through a thin part's thickness, or sheets and glass collide paper-thin and jitter. */
const clear = (v: number) => (v < 0.05 ? Math.max(v / 2 - 0.0005, 0.002) : Math.max(v / 2 - 0.005, 0.002));

/** Whose a collider is: a member's, or a loose chunk's box of several, of which `id` is the first. */
export interface Owner {
  house: DetailHouse;
  id: number;
  box?: ChunkBox;
}

interface LightPiece {
  piece: Piece;
  /** Where it was when it last moved more than DETAIL.heldDrift / heldTurnDeg, and when. */
  still?: { pos: Vec3; q: Q; t: number };
  /** Steps in a row that it was stopped and didn't move at all, and how often in a row it was held for that (Spec 09 v0.26). */
  stuck?: number;
  tries?: number;
  /** It keeps its turn: turning, it ran into something and could do nothing else. */
  stiff?: boolean;
  /** At rest held by something other than the floor (Spec 09 v0.16): wakes if that goes. */
  held?: boolean;
  /** Held up by the wind's push against a wall alone (Spec 09 v0.31), or caught where it couldn't slide down. */
  pinned?: boolean;
  caught?: boolean;
  /** It slides down a wall; and whether anything stopped it since it last got 3 cm on. */
  slides?: boolean;
  touched?: boolean;
  /** Rotation from house-local axes (the group's frame) to the piece's axes. */
  r: Q;
  /** Center of the group's box, house-local. */
  c: Vec3;
  members: number[];
}

/** Rotation taking member axes (long, thin, mid) onto piece axes (X, Y, Z), as a quaternion. */
/** Shortest rotation taking unit vector a onto unit vector b. */
function rotationBetween(a: Vec3, bv: Vec3): Q {
  const l = Math.hypot(bv.x, bv.y, bv.z) || 1;
  const b = { x: bv.x / l, y: bv.y / l, z: bv.z / l };
  const d = a.x * b.x + a.y * b.y + a.z * b.z;
  if (d < -1 + 1e-9) {
    // Opposite: half a turn about any axis normal to a.
    const n = Math.abs(a.x) < 0.9 ? { x: 0, y: -a.z, z: a.y } : { x: a.z, y: 0, z: -a.x };
    const nl = Math.hypot(n.x, n.y, n.z);
    return [n.x / nl, n.y / nl, n.z / nl, 0];
  }
  const cx = a.y * b.z - a.z * b.y;
  const cy = a.z * b.x - a.x * b.z;
  const cz = a.x * b.y - a.y * b.x;
  const w = 1 + d;
  const n = Math.hypot(cx, cy, cz, w);
  return [cx / n, cy / n, cz / n, w / n];
}

function axesToQuat(long: number, thin: number, mid: number): Q {
  // Rows of the rotation matrix: which member axis lands on piece X, Y and Z.
  const row = (k: number): number[] => [0, 1, 2].map((j) => (j === k ? 1 : 0));
  const m = [row(long), row(thin), row(mid)];
  // A permutation can be a reflection: flip Z (the box is symmetric) to keep det = +1.
  const det =
    m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) -
    m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) +
    m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!);
  if (det < 0) m[2] = m[2]!.map((v) => -v);
  const [a, b, c] = m as [number[], number[], number[]];
  const tr = a[0]! + b[1]! + c[2]!;
  let x: number, y: number, z: number, w: number;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = s / 4;
    x = (c[1]! - b[2]!) / s;
    y = (a[2]! - c[0]!) / s;
    z = (b[0]! - a[1]!) / s;
  } else if (a[0]! > b[1]! && a[0]! > c[2]!) {
    const s = Math.sqrt(1 + a[0]! - b[1]! - c[2]!) * 2;
    w = (c[1]! - b[2]!) / s;
    x = s / 4;
    y = (a[1]! + b[0]!) / s;
    z = (a[2]! + c[0]!) / s;
  } else if (b[1]! > c[2]!) {
    const s = Math.sqrt(1 + b[1]! - a[0]! - c[2]!) * 2;
    w = (a[2]! - c[0]!) / s;
    x = (a[1]! + b[0]!) / s;
    y = s / 4;
    z = (b[2]! + c[1]!) / s;
  } else {
    const s = Math.sqrt(1 + c[2]! - a[0]! - b[1]!) * 2;
    w = (b[0]! - a[1]!) / s;
    x = (a[2]! + c[0]!) / s;
    y = (b[2]! + c[1]!) / s;
    z = s / 4;
  }
  return [x, y, z, w];
}

/**
 * Main-structure pressure coefficient on a gable roof at house-local point `p` (ridge along
 * x), for local wind direction `u` (Spec 09 v0.7, ASCE 7 MWFRS): across the ridge by slope,
 * along it by distance from the windward edge of the roof, blended by cos² / sin² of the angle.
 */

/**
 * The windward edge of the roof still standing, along the ridge (Spec 09 v0.13): from house-local
 * x, walk upwind along the attached rafter pairs (sorted x) until a gap wider than `gap`; the
 * edge is there, or the house end when the run reaches it. Returns the distance to it (m).
 */
export function windwardEdgeDistance(x: number, rafters: readonly number[], windAlongX: number, width: number, gap: number): number {
  const up = windAlongX >= 0 ? -1 : 1; // upwind direction along x
  const end = up * (width / 2);
  let e = x;
  // Rafters upwind of x (or at it), nearest first.
  const ordered = up < 0 ? rafters.filter((r) => r <= x + 1e-9).reverse() : rafters.filter((r) => r >= x - 1e-9);
  for (const r of ordered) {
    if (Math.abs(e - r) > gap) return Math.abs(x - e) + RAFTER_HALF_BAY;
    e = r;
  }
  // The run reaches the end of the house: the gable edge (when the end rafter stands).
  return Math.abs(e - end) <= gap ? Math.abs(x - end) : Math.abs(x - e) + RAFTER_HALF_BAY;
}
/** Half a rafter bay (m): the roof edge at a gap is half a bay beyond the last rafter. */
const RAFTER_HALF_BAY = 0.3;
export function roofMwfrsCp(p: Vec3, u: Vec3, width: number, h: number, edgeDist?: number): number {
  const s = Math.hypot(u.x, u.z);
  if (s < 1e-9) return ROOF_MWFRS.normalLeeward;
  const cn = u.z / s; // across the ridge
  const cp = u.x / s; // along the ridge
  // Windward slope: the side the wind reaches first (z opposite to the wind's z).
  const across = p.z * u.z < 0 ? ROOF_MWFRS.normalWindward : ROOF_MWFRS.normalLeeward;
  // Distance from the windward edge of the roof still standing (Spec 09 v0.13), or from the
  // windward gable when the whole roof stands.
  const d = edgeDist ?? (u.x >= 0 ? p.x + width / 2 : width / 2 - p.x);
  let along: number = ROOF_MWFRS.parallel[ROOF_MWFRS.parallel.length - 1]![1];
  for (const [upTo, c] of ROOF_MWFRS.parallel)
    if (d < upTo * h) {
      along = c;
      break;
    }
  return cn * cn * across + cp * cp * along;
}

/** Is a point inside a house's envelope (its shifted walls, slab top to ridge)? */
function insideEnvelope(b: Building, p: Vec3): boolean {
  const dx = p.x - (b.x + (b.shift?.x ?? 0));
  const dz = p.z - (b.z + (b.shift?.z ?? 0));
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  // Clear of the wall layers (framing, sheathing, siding, or a town house's 0.15 m wall about
  // its plane): a piece within a wall's thickness is ambiguous and keeps "away from the house".
  const m = INSIDE_CLEAR;
  if (Math.abs(lx) >= b.width / 2 - m || Math.abs(lz) >= b.depth / 2 - m || p.y <= SLAB_TOP) return false;
  // Below the roof's outer surface: a piece lying on the roof is outside (the slope rises from
  // the eaves to the ridge across the depth); one under it is inside, so "out" is down, never
  // sideways through the slope.
  const under = SLAB_TOP + b.wallHeight + b.roofRise * (1 - Math.abs(lz) / (b.depth / 2));
  return p.y < under - 0.02;
}

/** How far in from a wall plane (m) a point must be to count as inside a house: the wall's
 *  thickness on its inner side (a 2×4 frame's half depth plus drywall, or half a town house's
 *  0.15 m wall) with margin. */
const INSIDE_CLEAR = 0.15;

/** Is a point within a house's walls in plan, whatever its height? */
function withinWalls(b: Building, p: Vec3): boolean {
  const dx = p.x - (b.x + (b.shift?.x ?? 0));
  const dz = p.z - (b.z + (b.shift?.z ?? 0));
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  return Math.abs(dx * c - dz * s) < b.width / 2 && Math.abs(dx * s + dz * c) < b.depth / 2;
}

/** Is this fixed box clear of the ground all along its underside? */
function hangs(col: RAPIER.Collider): boolean {
  const h = col.halfExtents() as Vec3 | undefined; // (none for a hull: a gable's end, a spire)
  if (!h) return false;
  const r = col.rotation();
  const half = Math.abs(2 * (r.x * r.y + r.w * r.z)) * h.x + Math.abs(1 - 2 * (r.x * r.x + r.z * r.z)) * h.y + Math.abs(2 * (r.y * r.z - r.w * r.x)) * h.z;
  return col.translation().y - half > 0;
}

/** A slab collider: a box whose top is the slab top and which reaches below the ground. */
function isSlabCollider(col: RAPIER.Collider): boolean {
  if (col.shapeType() !== RAPIER.ShapeType.Cuboid) return false;
  const he = (col.shape as RAPIER.Cuboid).halfExtents;
  const y = col.translation().y;
  return y + he.y <= SLAB_TOP + 0.02 && y - he.y < 0;
}
