/**
 * The heavy-debris world (Spec 04 v2.0): pieces of 40 kg or more from town houses (wall panels,
 * roof sections, deck sections, garage doors, heavy chunks) as rigid boxes in a Rapier world on
 * the sim thread, stepped with the debris step. They meet the ground, slabs, the standing parts
 * of the houses around them (Spec 10's town colliders) and each other; the wind acts on them as
 * on the detail zone's loose members (Spec 09's plate aerodynamics). Their Piece objects stay in
 * the debris field (rendering, bookkeeping, checks); this world writes their poses.
 */
import RAPIER from "./rapier";
import { DEBRIS, HEAVY, LIGHT } from "../config/debris";
import type { RigidShape } from "../config/debris";
import { SLIDE } from "../config/buildings";
import { DETAIL } from "../config/structure";
import { AIR_DENSITY, GRAVITY } from "../config/atmosphere";
import { ROUND } from "../config/blockTypes";
import type { Building } from "../core/damage/types";
import type { HeavySink } from "../core/debris/field";
import type { Piece } from "../core/debris/piece";
import type { Vec3 } from "../core/math/vec";
import { dirToWorld } from "../core/impact/envelope";
import { rigidAero } from "../core/structure/aero";
import { stepSlide } from "../core/damage/slide";
import { boxOverlaps, clipEnvelope, eaveY, housePartStands, lyingOnSlab, overSlab } from "../core/impact/envelope";
import type { EnvelopeHit } from "../core/impact/envelope";
import { IMPACT } from "../config/impacts";
import { CONTENTS } from "../config/structure";
import type { BodyPlate } from "../core/structure/aero";
import type { TornadoState } from "../core/wind/types";
import { windAt } from "../core/wind/windField";
import { BlockGrid, blockUnder, clipBlock, insideBlock, nearBlock } from "../core/blocks/contact";
import type { BlockHit } from "../core/blocks/contact";
import { worldToBlock } from "../core/blocks/layout";
import type { BlockBuilding } from "../core/blocks/types";
import { BlockColliders } from "./blockColliders";
import { FIRST_BLOCK } from "./changes";
import { stopPoint } from "./stopPoint";
import { PartsNear } from "./partsNear";
import { buildTownColliders, FIXED_GROUPS } from "./townColliders";
import type { TownHit } from "./structureWorld";
import { tableAt } from "../core/terrain/roughness";
import { bodyMass as treeBodyMass, bodyPlates as treePlates, crownHull, crownVolume, stemBox, stemProbes } from "../core/trees/debris";
import type { TreeBody } from "../core/trees/debris";
import { buildTreeBody, qrotV } from "./treeBody";
import { VEHICLE_DAMAGE, VEHICLE_MOTION } from "../config/vehicles";
import type { VehicleDef } from "../config/vehicles";
import { vehicleHolds } from "../core/vehicles/aero";
import { ROOF, sideHit } from "../core/vehicles/crush";
import { boxesOf, buildVehicleBody, ParkedVehicles, platesOf, vehicleAero } from "./vehicleBodies";
import type { ParkedTown, VehicleSpec } from "./vehicles";

interface Hinge {
  at: Vec3;
  axis: Vec3;
}

/** The wind's moment about a hinge's axis, and the weight's (N·m; positive: the way it falls). */
function hingeMoments(hinge: Hinge, com: Vec3, F: Vec3, Tq: Vec3, Wt: number): [wind: number, weight: number] {
  const r = { x: com.x - hinge.at.x, y: com.y - hinge.at.y, z: com.z - hinge.at.z };
  const a = hinge.axis;
  // Wind: its torque about the center of mass plus its force's moment about the hinge.
  const tw = (Tq.x + r.y * F.z - r.z * F.y) * a.x + (Tq.y + r.z * F.x - r.x * F.z) * a.y + (Tq.z + r.x * F.y - r.y * F.x) * a.z;
  // Weight (0, −W, 0) at the center of mass: r × (0, −W, 0) = (r.z·W, 0, −r.x·W).
  const tg = r.z * Wt * a.x - r.x * Wt * a.z;
  return [tw, tg];
}
/** The wind's moment about a hinge beyond its weight's (N·m; ≤ 0: its weight alone holds it). */
function hingeExcess(hinge: Hinge, com: Vec3, F: Vec3, Tq: Vec3, Wt: number): number {
  const [tw, tg] = hingeMoments(hinge, com, F, Tq, Wt);
  return Math.abs(tw) - Math.abs(tg);
}
/** How far a hinged tree leans the way it falls: the sine, of its stem's angle from upright. */
function leanOf({ axis }: Hinge, q: Piece["q"]): number {
  const s = qrot(q, { x: 1, y: 0, z: 0 });
  // (Its axis is up × the way it falls.)
  return s.z * axis.x - s.x * axis.z;
}

import type { Terrain } from "../core/terrain/roughness";
import { qmul, qrot } from "../core/structure/framing";
import { isRoadMap, pavedWithin } from "../core/terrain/paving";
import type { Paved } from "../core/terrain/paving";

/** A list of points from their coordinates after each other. */
const pointsOf = (list: readonly number[]): Vec3[] => Array.from({ length: list.length / 3 }, (_, i) => ({ x: list[3 * i]!, y: list[3 * i + 1]!, z: list[3 * i + 2]! }));

/** Zero velocity (never mutated). */
const NONE: readonly never[] = Object.freeze([]);
const NO_HOUSES: number[] = [];
const STILL: Vec3 = Object.freeze({ x: 0, y: 0, z: 0 });
/** A vehicle's nose, in its own axes. */
const NOSE: Vec3 = Object.freeze({ x: 1, y: 0, z: 0 });
/** Ground extent (m), as the detail zone's. */
const GROUND_HALF = 10000;
/** …and under a generated town: as far as paths of 20 km go and what flies on from their ends. */
const LONG_GROUND = 28000;
/** From one box of it to the next: they overlap, so that nothing lies on a box's edge alone. */
const GROUND_STEP = 18000;

/** The ground: one box under the hand-made towns, nine of that size under a generated one (Spec 04 v3.24, DEB-58). Against a single box of 80 km the library's
 *  single precision now and then puts a treetop's crown meters deep into it, and throws it out at up to 850 m/s. (An endless plane doesn't, but is held against every body in the air.) */
export const groundDescs = (many: boolean): RAPIER.ColliderDesc[] => {
  const at = many ? [-GROUND_STEP, 0, GROUND_STEP] : [0];
  return at.flatMap((x) => at.map((z) => RAPIER.ColliderDesc.cuboid(GROUND_HALF, 20, GROUND_HALF).setTranslation(x, -20, z)));
};

interface Heavy {
  p: Piece;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /** All its colliders (a tree body has two: stem and crown, Spec 15 v1.2). */
  colliders: RAPIER.Collider[];
  /** Its box in its own frame: center and half extents (a plain piece). */
  boxes: { c: Vec3; h: Vec3 }[];
  /** What it is where it isn't a box (Spec 25: a loose grain bin). */
  shape?: RigidShape;
  /** A tree body's corners and hull points (or another shape's), its own frame (for its lowest point). */
  verts?: Vec3[];
  /** A tree body's contact episodes (Spec 10 v0.18), per house surface: when it last touched
   *  each (house × 64 + plane → s). A tree lies across several surfaces at once (a ridge), so
   *  one slot would count each switch as a new impact. */
  touch?: Map<number, number>;
  /** A hinged tree asleep: the wind's moment beyond its weight's when it came to rest (N·m). */
  restExcess?: number;
  /** A body asleep where friction alone wouldn't hold it (leaning on a house, snagged): the
   *  horizontal wind force it came to rest in (N). */
  restF?: { x: number; z: number };
  /** Still, off the floor at a typed building (Spec 04 v3.10): in a wind that may be all that holds it
   *  up, or calmer, with gusts shaking it off (`shake`: outward, where no floor is under its middle).
   *  It isn't retired there, and sleeps only as long as that wind lasts. */
  held?: "wind" | "gusts" | null;
  shake?: Vec3 | null;
  /** The wind's force on it as last found, over its weight; and gusts have had their turn since it
   *  was last over HEAVY.heldShare. */
  push?: number;
  shaken?: boolean;
  /** The farthest any point of it lies from its origin (m), found once. */
  extent?: number;
  /** Half its diagonal (m), likewise. */
  radius?: number;
  /** A hit's missile by collider, where it differs from the body's box (a tree's stem, crown). */
  parts: Map<number, { dims: [number, number, number]; family: "rod" | "compact" }> | null;
  /** An uprooted tree's hinge: the fixed body it is jointed to, and the hinge (world). */
  anchor: RAPIER.RigidBody | null;
  hinge?: { at: Vec3; axis: Vec3 };
  /** What a tree stood in when it was made (Spec 15 decision 31): buildings its crown doesn't meet, and loose pieces it doesn't
   *  until they are clear of it. Null: nothing. */
  within?: { houses: Set<number>; pieces: Set<Heavy> } | null;
  /** A loose piece inside that many trees. */
  inTrees?: number;
  /** Index of the house it came from (−1: none). */
  source: number;
  bornAt: number;
  mass: number;
  plates: BodyPlate[];
  dims: [number, number, number];
  /** Its own house's surfaces it overlapped when made (it is tearing away from them: no
   *  contact with them for HEAVY.separationS), each with the farthest its center has been from
   *  that surface since (m); null until found, before its first step (Spec 04 v2.8). */
  ignore: Map<number, number> | null;
  /** Order it was taken in (staggers its wind sampling). */
  k: number;
  /** Full CCD on (fast). */
  ccd: boolean;
  /** Fast for soft CCD's look-ahead alone, but not swept: its middle's path is checked after the step (Spec 04 v3.16). */
  path?: boolean;
  /** No tree, and clear of the house it tore off: its middle's path may be checked. */
  free?: boolean;
  /** Wind at it, as last sampled. */
  wind: Vec3 | null;
  /** Linear and angular velocity read this step, before world.step (null: not read). */
  v?: Vec3 | null;
  av?: Vec3 | null;
  /** Its pose and velocity as the last pose pass read them (after anything it set). Only that
   *  pass and Rapier's step move a body, so until the next step they are its pose now; read
   *  again only for a body taken since (Spec 18: each read allocates through Rapier's glue). */
  pose?: { t: Vec3; r: { x: number; y: number; z: number; w: number }; v: Vec3 };
  /** Moving slower than the rubble speeds since (s), or null. */
  stillSince: number | null;
  /** Where it was, and when (s), when it was last seen to get anywhere (HEAVY.trembleM). */
  stayed?: { x: number; y: number; z: number; since: number } | null;
  /** Asleep since (s), or null while awake. */
  asleepSince: number | null;
  /** A parked vehicle is in its way. */
  atVehicle?: boolean;
  /** Whether the houses round it have been looked up yet; and how much farther it may go before they must be again (m; Spec 04 v3.16). */
  looked?: boolean;
  lead?: number;
  /** Houses around it when it fell asleep (kept built while it sleeps). */
  houses: number[] | null;
  /** The step a sliding house last touched it in (Spec 04 v3.9). */
  pushed?: number;
  /** A vehicle (Spec 23): its index and what it is. */
  vehicle?: { i: number; d: VehicleDef; grip: number; soft: boolean; holds: boolean; wheels: boolean };
  /** Its hits on buildings under way: since when, last touching when, its velocity before, the surface's push on it
   *  (its direction), and whether it was reported. */
  landing?: { since: number; last: number; from: Vec3; push: Vec3; sent: boolean; hit: TownHit }[];
  /** Its collider's friction now. */
  mu?: number;
  /** Rapier's look-ahead for it now (m; as built: HEAVY.softCcd). */
  softCcd?: number;
  /** A hinged tree: how fast the wind, less its weight, turns it back up (rad/s², 0 or more). */
  lift?: number;
  /** …and how far its foot is from its hinge (m). */
  foot?: number;
  /** Snagging (Spec 04 v2.4): ground slid since its last snag (in mean free paths, v3.9), its
   *  snags so far, the draw for the next one (it comes at −ln u), and the obstacle it is pinned
   *  against: the direction it was moving and how far along that it may go. */
  slid: number;
  snags: number;
  snagU: number;
  pin: { x: number; z: number; s: number } | null;
}

/** A body's record with every field in place from the start. Fields added as things happened gave the records
 *  dozens of layouts, and every access in the step had to look its field up (Spec 18 v1.7). */
const heavyOf = (o: Heavy): Heavy => ({
  p: o.p, body: o.body, collider: o.collider, colliders: o.colliders, boxes: o.boxes, shape: o.shape, verts: o.verts, touch: o.touch, parts: o.parts,
  anchor: o.anchor, hinge: o.hinge, within: undefined, inTrees: 0, source: o.source, bornAt: o.bornAt, mass: o.mass, plates: o.plates, dims: o.dims, vehicle: o.vehicle,
  k: o.k, ignore: o.ignore, wind: o.wind, v: o.v, av: o.av, path: false, free: false, atVehicle: false, looked: false, lead: 0, pose: o.pose, push: o.push, extent: undefined, radius: undefined, ccd: o.ccd, softCcd: undefined,
  mu: undefined, stillSince: o.stillSince, stayed: null, asleepSince: o.asleepSince, houses: o.houses,
  restExcess: undefined, restF: undefined, held: undefined, shake: undefined, shaken: undefined, pushed: undefined, landing: undefined, lift: 0, foot: o.hinge ? norm(o.p.pos.x - o.hinge.at.x, o.p.pos.y - o.hinge.at.y, o.p.pos.z - o.hinge.at.z) : 0,
  slid: o.slid, snags: o.snags, snagU: o.snagU, pin: o.pin,
});

/** The same for the engine's stand-ins for the sim's pieces. */
export const enginePiece = (o: Piece): Piece => ({
  id: o.id, kind: o.kind, def: o.def, pos: o.pos, vel: o.vel, q: o.q, spin: o.spin, resting: o.resting, snagged: o.snagged,
  snagDir: o.snagDir, bornAt: o.bornAt, restedAt: o.restedAt, represents: o.represents, color: o.color, sourceId: o.sourceId,
  maxWindMet: o.maxWindMet, liftOn: o.liftOn, liftRoll: o.liftRoll, gust: o.gust, rigid: o.rigid, angVel: o.angVel, goods: o.goods,
  tree: o.tree, contact: undefined, grounded: undefined, settleNow: undefined, hidden: undefined, swept: undefined,
});

/** A hit on a vehicle: what pushed on which side, its impulse (N·s; and this step's), the two bodies' reduced mass (kg), the
 *  share of the energy that is this vehicle's, how wide it is and where along the side. */
interface Knock {
  i: number;
  side: number;
  who: string;
  J: number;
  now: number;
  since: number;
  last: number;
  sent: boolean;
  mu: number;
  share: number;
  width: number;
  at: number;
}

/** A vector's length, where it is only compared (Math.hypot guards against overflow, at several times the cost). */
const norm = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

/**
 * A body's `n`-th snag draw in (0, 1] (Spec 04 v2.4): a hash of its id and n, so the same body
 * snags at the same places in-process, in a worker or lagging.
 */
export function snagDraw(id: number, n: number): number {
  let h = (Math.imul(id | 0, 0x9e3779b1) ^ Math.imul((n | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return (h + 1) / 4294967296;
}

/** A stem point past a building's standing surface at the end of a step (Spec 15 decision 28). */
interface StemCrossing {
  /** How its house moved this step (null: it stands still). */
  moving: Building["moving"];
  /** Unit vector back to the side it came from. */
  side: Vec3;
  /** How far past the surface it is (m), and where. */
  depth: number;
  at: Vec3;
}

interface BuiltHouse {
  rev: number;
  /** The building the colliders were built from (a detailed house's stand-in changes object). */
  from: Building;
  colliders: RAPIER.Collider[];
  /** Sliding off its foundation (Spec 04 v3.9): what carries its walls and roof (at the origin when
   *  built), and its shift then. */
  carrier: RAPIER.RigidBody | null;
  at: { x: number; z: number };
  /** The house part each collider is, by its handle (Spec 04 v3.8). */
  parts: Map<number, string>;
}

export class HeavyDebris implements HeavySink {
  readonly world: RAPIER.World;
  private readonly events: RAPIER.EventQueue;
  private readonly bodies: Heavy[] = [];
  /** Those with a tree's crown. */
  private readonly crowned: Heavy[] = [];
  private readonly byCollider = new Map<number, Heavy>();
  /** Houses built as colliders, by index; and each collider's house and envelope plane. */
  private readonly built = new Map<number, BuiltHouse>();
  private readonly houseOf = new Map<number, number>();
  private readonly planeOf = new Map<number, number>();
  private readonly indexById: Map<number, number>;
  /** Typed buildings by place: always there in a generated town, whichever have joined. */
  private readonly typed: BlockGrid | null;
  private readonly blocksNear: BlockGrid["near"] | undefined;
  private readonly blockBuilt = new Map<number, { rev: number; set: BlockColliders; at: { x: number; z: number } }>();
  /** Above this there is nothing to hit (m); above `houseY`, only taller buildings (Spec 22 v1.11). */
  private highY: number;
  private houseY: number;
  private readonly forces: Vec3[] = [];
  private stepCount = 0;
  /** Swept slabs whose heavy pieces have the wind until `at` (s), by house index (Spec 04 v2.4). */
  private readonly sweeps: { index: number; at: number }[] = [];
  private taken = 0;
  private time = 0;
  /** Hits on houses since the last step's call (drained by `step`'s caller). */
  readonly hits: TownHit[] = [];
  /** Pieces that spilled their goods this step (Spec 14 v1.4): the sim makes the fines. */
  readonly spills: Piece[] = [];
  /** Uprooted trees torn off their hinges by a sliding house (Spec 04 v3.9), in order. */
  readonly torn: Piece[] = [];
  /** Uprooted trees that went over the other way, about a new hinge (Spec 15 decision 33), in order. */
  readonly turned: Piece[] = [];
  /** The parked vehicles (Spec 23), and what moved this step: index, the wind on it (mph; 0: it was hit). */
  readonly parked: ParkedVehicles | null;
  readonly started: { i: number; mph: number }[] = [];
  /** Hits on vehicles that leave a dent since the last step's call (Spec 23 v1.2), five numbers each: vehicle, side,
   *  energy (J), width (m), where along the side (shares of its length). */
  readonly dents: number[] = [];
  /** Vehicles' hits under way, and the parked ones that are solid, by collider. */
  private knocks: Knock[] = [];
  private readonly solidOf = new Map<number, number>();
  /** Questions about places in a generated town's tiles that hadn't joined (SIM-18: none). */
  missed = (): number => 0;
  private readonly paving: Paved | null;
  /** A generated town, whose tiles join as the storm comes. */
  private readonly whole: boolean;
  private readonly groundHalf: number;
  private vehicleSteps = 0;
  /** Wall time (ms) by phase, for profiling. */
  readonly ms = { vehicles: 0, houses: 0, aero: 0, physics: 0, poses: 0 };

  constructor(
    private readonly buildings: readonly Building[],
    private readonly near: (x: number, z: number, y?: number) => readonly Building[],
    /** The step (s), exactly (Rapier keeps it in single precision). */
    readonly dt: number,
    /** Typed buildings (Spec 22): indexed on from the houses. */
    private readonly blocks: readonly BlockBuilding[] = [],
    /** Parked vehicles (Spec 23). */
    vehicles: ParkedTown | null = null,
  ) {
    this.paving = vehicles?.paving ?? null;
    // (A generated town's come with its tiles.)
    const later = (this.whole = !!this.paving && isRoadMap(this.paving));
    this.parked = vehicles && (vehicles.specs.length || later) ? new ParkedVehicles(vehicles.specs) : null;
    this.groundHalf = later ? LONG_GROUND : GROUND_HALF;
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = dt;
    this.world.integrationParameters.numSolverIterations = HEAVY.solverIterations;
    this.events = new RAPIER.EventQueue(true);
    for (const d of groundDescs(later)) this.world.createCollider(d.setFriction(HEAVY.friction).setCollisionGroups(FIXED_GROUPS));
    this.indexById = new Map([...buildings.map((b, i) => [b.id, i] as const), ...blocks.map((b, j) => [b.id, FIRST_BLOCK + j] as const)]);
    this.typed = blocks.length || later ? new BlockGrid() : null;
    for (const b of blocks) this.typed!.add(b);
    this.blocksNear = this.typed?.near;
    // (A tower mustn't have every piece over the town look for houses under it.)
    this.houseY = buildings.reduce<number>((m, b) => Math.max(m, eaveY(b) + b.roofRise + 1), HEAVY.highY);
    // (A generated town's homes come later: it goes by the tallest there can be, whichever have come.)
    if (later) this.houseY = LIGHT.houseTop;
    this.highY = Math.max(this.houseY, this.paving && isRoadMap(this.paving) ? this.paving.top : 0, ...blocks.map((b) => b.top + 1));
  }

  /** A tile's homes and typed buildings (from these places on in their lists, which have them) and vehicles join (Spec 24). */
  join(homes: readonly Building[], from: number, blocks: readonly BlockBuilding[], first: number, cars: readonly VehicleSpec[]): void {
    homes.forEach((b, k) => this.indexById.set(b.id, from + k));
    blocks.forEach((b, j) => {
      this.indexById.set(b.id, FIRST_BLOCK + first + j);
      this.typed!.add(b);
    });
    if (this.typed!.top > this.highY) throw new Error(`a building ${this.typed!.top - 1} m high in a town of at most ${this.highY - 1}`);
    this.parked!.join(cars);
  }

  /** The vehicles that are bodies, and those that stopped being one this step. */
  vehiclesNow(): { i: number; p: Pick<Piece, "pos" | "q" | "resting"> }[] {
    const out = this.stopped.splice(0);
    for (const h of this.bodies) if (h.vehicle) out.push({ i: h.vehicle.i, p: h.p });
    return out;
  }
  private readonly stopped: { i: number; p: Pick<Piece, "pos" | "q" | "resting"> }[] = [];

  /** Bodies in the world now (moving or resting). */
  get count(): number {
    return this.bodies.length;
  }

  take(p: Piece, b: { id: number }, time: number): void {
    if (p.tree) {
      this.takeTree(p, p.tree, time);
      return;
    }
    const [L, W, T] = p.def.dims;
    const volume = Math.max(L * W * T, 1e-6);
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(p.pos.x, p.pos.y, p.pos.z)
      .setRotation({ x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] })
      .setLinvel(p.vel.x, p.vel.y, p.vel.z)
      .setAngvel(p.angVel ?? STILL)
      .setSoftCcdPrediction(HEAVY.softCcd);
    const body = this.world.createRigidBody(desc);
    // Box axes as the debris model's: X length, Y thickness, Z width.
    const shape = p.def.shape;
    const [Ix, Iy, Iz] = shape?.inertia ?? [0, 0, 0];
    const collider = this.world.createCollider(
      (shape
        ? RAPIER.ColliderDesc.convexHull(new Float32Array(shape.hull))!.setMassProperties(p.def.mass, STILL, { x: Ix, y: Iy, z: Iz }, { x: 0, y: 0, z: 0, w: 1 })
        : RAPIER.ColliderDesc.cuboid(L / 2, T / 2, W / 2).setDensity(p.def.mass / volume))
        .setFriction(HEAVY.friction)
        .setRestitution(HEAVY.restitution)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(HEAVY.hitWeights * p.def.mass * GRAVITY),
      body,
    );
    // One plate: the box's broad face (normal along its thickness), with rotational drag about
    // its in-plane axes. A body as thick as it is wide has its sides and ends too (Spec 22 v1.7).
    const X = { x: 1, y: 0, z: 0 };
    const Y = { x: 0, y: 1, z: 0 };
    const Z = { x: 0, y: 0, z: 1 };
    const plates: BodyPlate[] = [{ id: 0, pos: { x: 0, y: 0, z: 0 }, n: Y, area: shape?.plates[1] ?? L * W, ext: { a: X, b: Z, la: L, lb: W } }];
    if (p.def.bulky) plates.push({ id: 1, pos: { x: 0, y: 0, z: 0 }, n: Z, area: shape?.plates[2] ?? L * T, ext: { a: X, b: Y, la: L, lb: T } }, { id: 2, pos: { x: 0, y: 0, z: 0 }, n: X, area: shape?.plates[0] ?? W * T, ext: { a: Z, b: Y, la: W, lb: T } });
    const h = heavyOf({ p, body, collider, colliders: [collider], boxes: shape ? [] : [{ c: STILL, h: { x: L / 2, y: T / 2, z: W / 2 } }], ...(shape ? { shape, verts: pointsOf(shape.hull) } : {}), parts: null, anchor: null, source: this.indexById.get(b.id) ?? -1, bornAt: time, mass: p.def.mass, plates, dims: [L, W, T], asleepSince: null, houses: null, stillSince: null, ignore: null, wind: null, ccd: false, k: this.taken++, slid: 0, snags: 0, snagU: snagDraw(p.id, 0), pin: null });
    this.bodies.push(h);
    this.byCollider.set(collider.handle, h);
    p.q = [p.q[0], p.q[1], p.q[2], p.q[3]];
    p.vel = { x: p.vel.x, y: p.vel.y, z: p.vel.z };
    p.resting = false;
    p.grounded = false;
  }

  /**
   * A tree or snapped top (Spec 15 v1.2): a stem box and a crown box at their own densities, the
   * stem's faces and the crown's three plates for the wind, and an uprooted tree's hinge (a
   * revolute joint at the root plate's lee edge, to a fixed body posed as the tree is now, so
   * the axis is the same in both frames).
   */
  private takeTree(p: Piece, t: TreeBody, time: number): void {
    const { body, colliders, parts, verts, anchor, mass } = buildTreeBody(this.world, t, { pos: p.pos, q: p.q, vel: p.vel, angVel: p.angVel ?? STILL }, { friction: HEAVY.friction, restitution: HEAVY.restitution, softCcd: HEAVY.softCcd, threshold: HEAVY.hitWeights * treeBodyMass(t) * GRAVITY, hooks: false });
    if (t.hinge) body.setAdditionalSolverIterations(HEAVY.hingeIterations);
    if (t.hinge && p.angVel) this.turnAbout(body, t.hinge.at, p.angVel);
    const len = t.stemLen;
    const h = heavyOf({ p, body, collider: colliders[0]!, colliders, boxes: [], verts, touch: new Map(), parts, anchor, ...(t.hinge ? { hinge: t.hinge } : {}), source: -1, bornAt: time, mass, plates: treePlates(t), dims: [len, t.crownWidth, t.stemDia], asleepSince: null, houses: null, stillSince: null, ignore: null, wind: null, ccd: false, k: this.taken++, slid: 0, snags: 0, snagU: snagDraw(p.id, 0), pin: null });
    for (const c of colliders) this.byCollider.set(c.handle, h);
    this.bodies.push(h);
    if (colliders.length > 1) this.crowned.push(h);
    p.q = [p.q[0], p.q[1], p.q[2], p.q[3]];
    p.vel = { x: p.vel.x, y: p.vel.y, z: p.vel.z };
    p.resting = false;
    p.grounded = false;
  }

  /** A body turning at `w` (rad/s) about a point moves as one about it (its speed is its center of mass's). */
  private turnAbout(body: RAPIER.RigidBody, at: Vec3, w: Vec3): void {
    body.recomputeMassPropertiesFromColliders();
    const c = body.worldCom();
    const r = { x: c.x - at.x, y: c.y - at.y, z: c.z - at.z };
    body.setLinvel({ x: w.y * r.z - w.z * r.y, y: w.z * r.x - w.x * r.z, z: w.x * r.y - w.y * r.x }, true);
  }

  /** What a new body stands in (Spec 15 decision 31): a tree with a crown of its own, the buildings and pieces round it;
   *  a piece, such trees. */
  private standsIn(h: Heavy): void {
    const tree = h.p.tree;
    if (!tree) {
      for (const o of this.crowned) this.inside(o, h);
      return;
    }
    if (h.colliders.length < 2) return;
    const crown = h.colliders[1]!;
    const { c, r } = this.crownReach(h);
    const deep = (o: RAPIER.Collider): boolean => (crown.contactCollider(o, 0)?.distance ?? 0) < -HEAVY.crownIn;
    const find = (i: number, colliders: readonly RAPIER.Collider[]): void => {
      if (colliders.some((o) => !this.isSlab(i, o.handle) && deep(o))) this.through(h).houses.add(i);
    };
    for (const [i, b] of this.built) if (this.reaches(b.from, c, r)) find(i, b.colliders);
    for (const [i, { set }] of this.blockBuilt) if (nearBlock(set.b, c.x, c.y, c.z, r)) find(i, set.colliders);
    for (const o of this.bodies) if (o !== h && !o.p.tree) this.inside(h, o);
    if (h.within) this.filtered(h, true);
  }
  /** Note a loose piece that is inside a tree's crown or stem. */
  private inside(tree: Heavy, o: Heavy): void {
    const { c, r } = this.crownReach(tree);
    const t = o.body.translation();
    o.extent ??= this.extentOf(o);
    // (Its stem below the crown is as far from the crown's middle as its foot.)
    const reach = Math.max(r, tree.p.tree!.crownFrom + tree.p.tree!.crownLen / 2) + o.extent;
    if ((t.x - c.x) ** 2 + (t.y - c.y) ** 2 + (t.z - c.z) ** 2 > reach * reach) return;
    if (!tree.colliders.some((a) => o.colliders.some((b) => (a.contactCollider(b, 0)?.distance ?? 0) < -HEAVY.crownIn))) return;
    this.through(tree).pieces.add(o);
    o.inTrees = (o.inTrees ?? 0) + 1;
    this.filtered(tree, true);
  }
  private through(h: Heavy): { houses: Set<number>; pieces: Set<Heavy> } {
    return (h.within ??= { houses: new Set(), pieces: new Set() });
  }
  /** The middle of a tree's crown, and how far from it the crown reaches (m). */
  private crownReach(h: Heavy): { c: Vec3; r: number } {
    const t = h.p.tree!;
    const { x, y, z, w } = h.body.rotation();
    const o = h.body.translation();
    const a = qrot([x, y, z, w], { x: t.crownFrom + t.crownLen / 2, y: 0, z: 0 });
    return { c: { x: o.x + a.x, y: o.y + a.y, z: o.z + a.z }, r: Math.hypot(t.crownLen, t.crownWidth) / 2 };
  }
  private reaches(b: Building, c: Vec3, r: number): boolean {
    return Math.hypot(b.x + (b.shift?.x ?? 0) - c.x, b.z + (b.shift?.z ?? 0) - c.z) < Math.hypot(b.width, b.depth) / 2 + 1 + r;
  }
  private isSlab(house: number, collider: number): boolean {
    return this.built.get(house)?.parts.get(collider) === "slab";
  }
  private liftOf(h: Heavy, com: Vec3, F: Vec3, Tq: Vec3, Wt: number): number {
    const [wind, weight] = hingeMoments(h.hinge!, com, F, Tq, Wt);
    const { at } = h.hinge!;
    // (Its inertia about the hinge is more than its mass at its middle's: never too little lift.)
    return Math.max(0, -(wind + weight)) / Math.max(h.mass * ((com.x - at.x) ** 2 + (com.y - at.y) ** 2 + (com.z - at.z) ** 2), 1);
  }

  /** After a step: no hinged tree is thrown by what it lands on (Spec 15 v1.22, decision 35). It turns back up no faster than its bounce, and what the
   *  wind adds in the step; unless something loose touches it, which can push it. And it turns about its hinge: what a blow gave it across that, beyond
   *  the joint's own give, is gone, and its foot is back where the hinge has it. */
  private landTrees(): void {
    for (const h of this.bodies) {
      const { hinge, av } = h;
      if (!hinge || !av || av === STILL) continue;
      const { at, axis } = hinge;
      const w = h.body.angvel();
      const now = w.x * axis.x + w.y * axis.y + w.z * axis.z;
      const o = h.body.translation();
      const foot = norm(o.x - at.x, o.y - at.y, o.z - at.z);
      const across = norm(w.x - now * axis.x, w.y - now * axis.y, w.z - now * axis.z);
      const was = av.x * axis.x + av.y * axis.y + av.z * axis.z;
      const least = (was > 0 ? -HEAVY.restitution * was : was) - h.lift! * this.world.timestep - HEAVY.backUp;
      let turn = now;
      if (now < least) {
        let pushed = false;
        // (A blow is dealt before they touch: the library's contacts look a step ahead.)
        this.touchedBy(h, () => void (pushed = true), HEAVY.softCcd);
        if (!pushed) turn = least;
      }
      const off = Math.abs(foot - h.foot!) > HEAVY.hingeGive[0];
      if (turn === now && !off && across <= HEAVY.hingeGive[1]) continue;
      const spin = { x: axis.x * turn, y: axis.y * turn, z: axis.z * turn };
      h.body.setAngvel(spin, true);
      const k = h.foot! / Math.max(foot, 1e-6);
      if (off) h.body.setTranslation({ x: at.x + (o.x - at.x) * k, y: at.y + (o.y - at.y) * k, z: at.z + (o.z - at.z) * k }, true);
      this.turnAbout(h.body, at, spin);
    }
  }

  /** After a step: what has come clear of the trees it was in meets them again; so does a building a tree has left. */
  private clearTrees(): void {
    for (const h of this.bodies) {
      const w = h.within;
      if (!w) continue;
      for (const o of w.pieces) {
        if (this.byCollider.get(o.collider.handle) === o && h.colliders.some((a) => o.colliders.some((b) => a.contactCollider(b, 0)))) continue;
        w.pieces.delete(o);
        o.inTrees!--;
      }
      if (w.houses.size && this.stepCount % HEAVY.wakeEvery === 0) {
        const { c, r } = this.crownReach(h);
        for (const i of w.houses) {
          const block = this.blocks[i - FIRST_BLOCK];
          if (block ? !nearBlock(block, c.x, c.y, c.z, r) : !this.reaches(this.standing(this.buildings[i]!), c, r)) w.houses.delete(i);
        }
      }
      if (w.pieces.size || w.houses.size) continue;
      h.within = null;
      this.filtered(h, false);
    }
  }

  /** Let a piece go: it is something else now (Spec 22 v1.7: a mobile home in pieces). */
  drop(p: Piece): void {
    const i = this.bodies.findIndex((h) => h.p === p);
    if (i < 0) return;
    this.remove(this.bodies[i]!);
    this.bodies.splice(i, 1);
  }

  /**
   * One step's parked vehicles (Spec 23): those the wind moves become bodies, and those near something
   * that moves are solid, asleep until it hits them.
   */
  private vehiclesStep(s: TornadoState, terrain: Terrain): void {
    const P = this.parked!;
    const n = this.vehicleSteps++;
    if (n % VEHICLE_MOTION.checkEvery === 0) P.check(s, terrain, this.time, VEHICLE_MOTION.checkEvery * this.dt, this.sheltered, this.setOff, this.creeps);
    // Each body looks where it is going every fourth step, as far as it gets in six; one that sleeps
    // looks round itself every 16th, for what it leans on.
    const { nearM, highest, keepSteps } = VEHICLE_MOTION;
    const ahead = 6 * this.dt;
    let met = false;
    const awake = (i: number): void => {
      met = true;
      this.solid(i, keepSteps[0]);
    };
    const asleep = (i: number): void => this.solid(i, keepSteps[1]);
    for (const h of this.bodies) {
      const still = h.asleepSince !== null;
      if ((n + h.k) % (still ? 16 : 4) !== 0) continue;
      h.atVehicle = false;
      const t = h.pose?.t ?? h.p.pos;
      h.extent ??= this.extentOf(h);
      const v = h.p.vel;
      const low = t.y - h.extent - nearM + Math.min(0, v.y * ahead);
      if (low > highest) continue;
      const margin = still ? 0.1 : nearM;
      met = false;
      const tree = h.p.tree;
      if (tree) {
        // (Along its stem, from its foot, within its crown's half width and what it moves.)
        const [qx, qy, qz, qw] = h.p.q;
        P.near(t.x, t.z, (1 - 2 * (qy * qy + qz * qz)) * tree.stemLen, 2 * (qx * qz - qw * qy) * tree.stemLen, tree.crownWidth / 2 + margin + (still ? 0 : Math.hypot(v.x, v.z) * ahead), low, still ? asleep : awake);
      } else if (still) P.near(t.x, t.z, 0, 0, h.extent + margin, low, asleep);
      else P.near(t.x, t.z, v.x * ahead, v.z * ahead, h.extent + margin, low, awake);
      h.atVehicle = met;
    }
    // So does a house that slides: its walls are there for them, whatever else is near (Spec 23 v1.4).
    this.pushing.clear();
    for (const b of this.sliding)
      P.near(b.x + (b.shift?.x ?? 0), b.z + (b.shift?.z ?? 0), 0, 0, Math.hypot(b.width, b.depth) / 2 + nearM, 0, (i) => {
        awake(i);
        this.pushing.add(b);
      });
    for (const [i, b] of P.standBy)
      if (n > b.until) {
        for (const c of b.colliders) this.solidOf.delete(c.handle);
        this.world.removeRigidBody(b.body);
        P.standBy.delete(i);
      }
  }

  /** A parked vehicle is solid for now, asleep until something hits it. */
  private solid(i: number, steps: number): void {
    const P = this.parked!;
    const until = this.vehicleSteps + steps;
    const had = P.standBy.get(i);
    if (had) {
      had.until = Math.max(had.until, until);
      return;
    }
    const { body, colliders } = buildVehicleBody(this.world, P.defs[i]!, P.pos[i]!, P.q[i]!);
    body.sleep();
    const { x, y, z } = P.pos[i]!;
    const r = P.defs[i]!.length + HEAVY.partReach;
    const at: number[] = [];
    for (const b of this.near(x, z)) if (this.reaches(b, P.pos[i]!, r) && this.indexById.has(b.id)) at.push(this.indexById.get(b.id)!);
    if (this.blocksNear) for (const b of this.blocksNear(x, z)) if (nearBlock(b, x, y, z, r)) at.push(this.indexById.get(b.id)!);
    P.standBy.set(i, { body, colliders, until, at });
    for (const c of colliders) this.solidOf.set(c.handle, i);
  }

  /** Does a vehicle that is a body stand (or lie) by itself in this wind, as a parked one would? */
  private stays(h: Heavy, s: { q: [number, number, number, number] }, w: Vec3, F: Vec3): boolean {
    const V = h.vehicle!;
    const q = s.q;
    V.wheels = 1 - 2 * (q[0] * q[0] + q[2] * q[2]) > VEHICLE_MOTION.upright[1];
    if (V.wheels) {
      const l = qrot([-q[0], -q[1], -q[2], q[3]], w);
      return vehicleHolds(V.d, l.x, l.z, V.grip, V.soft);
    }
    const W = h.mass * GRAVITY;
    return F.y < W && Math.hypot(F.x, F.z) < VEHICLE_MOTION.bodyFriction * (W - F.y);
  }

  /** A car in a garage: no wind while the house stands over it, or between it and the wind (Spec 23, VEH-06).
   *  A garage open on one side only fills with air and none blows through: it takes a way out too, on the far
   *  side or through the roof. */
  private readonly sheltered = (i: number, wind: Vec3): boolean => {
    const P = this.parked!;
    const id = P.specs[i]!.house;
    if (id === undefined || !P.home[i]) return false;
    const b = this.standing(this.buildings[this.indexById.get(id)!]!);
    if (b.sweep.failed) return false;
    const { x, z } = P.pos[i]!;
    const y = P.pos[i]!.y + P.defs[i]!.height / 2;
    const k = 12 / Math.max(Math.hypot(wind.x, wind.z), 1e-6);
    const open = (to: Vec3) => {
      const hit = clipEnvelope(b, { x, y, z }, to);
      return !hit || hit.surface.kind === "opening";
    };
    return !(open({ x: x - wind.x * k, y, z: z - wind.z * k }) && (open({ x: x + wind.x * k, y, z: z + wind.z * k }) || open({ x, y: y + 20, z })));
  };

  /** A parked vehicle slides a few cm: it isn't a body for that. */
  private readonly creeps = (i: number, mph: number): void => {
    const P = this.parked!;
    const pos = P.pos[i]!;
    P.standBy.get(i)?.body.setTranslation(pos, false);
    if (mph > 0) this.started.push({ i, mph });
    this.stopped.push({ i, p: { pos: { ...pos }, q: P.q[i]!, resting: P.creeping.get(i)!.v === 0 } });
  };

  /** A parked vehicle sets off: moved by the wind (`mph`), or hit (0). */
  private readonly setOff = (i: number, mph: number, vel: Vec3 = STILL): void => {
    const P = this.parked!;
    const d = P.defs[i]!;
    const by = P.standBy.get(i);
    P.standBy.delete(i);
    for (const c of by?.colliders ?? []) this.solidOf.delete(c.handle);
    const { body, colliders } = by ?? buildVehicleBody(this.world, d, P.pos[i]!, P.q[i]!);
    body.wakeUp();
    // (One that was hit has its speed from that.)
    if (mph > 0) body.setLinvel(vel, true);
    const q = P.q[i]!;
    const p = enginePiece({
      id: -1 - i, kind: "wallPanel", def: { label: d.label, dims: [d.length, d.width, d.height], mass: d.mass, bulky: true }, pos: { ...P.pos[i]! }, vel: { ...vel }, q: [q[0], q[1], q[2], q[3]],
      spin: 1, resting: false, snagged: false, snagDir: null, bornAt: this.time, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: true, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true,
    } as unknown as Piece);
    P.leave(i);
    const h = heavyOf({ p, body, collider: colliders[0]!, colliders, boxes: boxesOf(d), parts: null, anchor: null, source: -1, bornAt: this.time - HEAVY.separationS, mass: d.mass, plates: platesOf(d), dims: [d.length, d.width, d.height], asleepSince: null, houses: null, stillSince: null, ignore: new Map(), wind: null, ccd: false, k: this.taken++, slid: 0, snags: 0, snagU: 1, pin: null, vehicle: { i, d, grip: P.specs[i]!.grip, soft: false, holds: false, wheels: true } });
    this.bodies.push(h);
    for (const c of colliders) this.byCollider.set(c.handle, h);
    this.started.push({ i, mph });
  };

  /** What its tires, or its body once it is over, hold it with where it is now (Spec 23): by which way it
   *  slides, and on what. */
  private grip(h: Heavy, s: { t: Vec3; q: [number, number, number, number]; v: Vec3 }): void {
    const { friction, lockedShare, soil, bodyFriction, upright } = VEHICLE_MOTION;
    let mu: number = bodyFriction;
    if (1 - 2 * (s.q[0] * s.q[0] + s.q[2] * s.q[2]) > upright[1]) {
      const speed = Math.hypot(s.v.x, s.v.z);
      const nose = qrot(s.q, NOSE);
      // Share of its sliding that is along it (barely moving: as if sideways, how most start).
      const along = speed > 0.1 ? Math.min(1, Math.abs(nose.x * s.v.x + nose.z * s.v.z) / speed) : 0;
      // (What it is on: looked up every fourth step.)
      if (h.mu === undefined || (this.stepCount + h.k) % 4 === 0) h.vehicle!.soft = this.paving !== null && s.t.y < 2 && !pavedWithin(this.paving, s.t.x, s.t.z, 0) && !this.near(s.t.x, s.t.z).some((b) => overSlab(b, s.t));
      const { soft } = h.vehicle!;
      const own = friction * h.vehicle!.grip;
      mu = Math.sqrt(along * along * (own * lockedShare) ** 2 + (1 - along * along) * (soft ? soil : own) ** 2);
    }
    // (Rapier takes the mean of the two surfaces'.)
    const own = Math.max(0, 2 * mu - HEAVY.friction);
    if (Math.abs(own - (h.mu ?? -1)) > 0.05) {
      h.mu = own;
      for (const c of h.colliders) c.setFriction(own);
    }
  }

  /** Off every face it can lie on (not a plate's edges, or a post's ends), with nothing touching it above its lowest
   *  point (the ground, a slab or a floor there doesn't prop it: v3.13): still falling over, or leaning on the wind.
   *  Retired it would stand like that for good (Spec 04 v3.11, DEB-51). */
  private toppling(h: Heavy): boolean {
    if (h.vehicle) return false;
    if (h.hinge) return !this.lies(h);
    const [L, W, T] = h.dims;
    const [x, y, z, w] = h.p.q;
    if (h.p.tree) {
      // (A free tree or top: on end, or steep with its center of mass past all it touches; v3.15. Not one that lies on its
      // crown: a round one touches the ground to one side of that more often than not, and 70 tops more stayed bodies.)
      const up = Math.abs(2 * (x * y + w * z));
      return up >= HEAVY.steepUp && ((up >= HEAVY.flatUp && !this.propped(h)) || this.overbalanced(h));
    }
    const share = HEAVY.thinShare;
    if (Math.abs(1 - 2 * (x * x + z * z)) >= HEAVY.flatUp && share * T <= Math.min(L, W)) return false;
    if (Math.abs(2 * (y * z - w * x)) >= HEAVY.flatUp && share * W <= Math.min(L, T)) return false;
    if (Math.abs(2 * (x * y + w * z)) >= HEAVY.flatUp && share * L <= Math.min(W, T)) return false;
    return !this.propped(h);
  }
  /** Whether a hinged tree or pole lies on something: a contact past its hinge, on the side it falls to (Spec 15 decision 30). */
  private lies(h: Heavy): boolean {
    const { at: o, axis } = h.hinge!;
    // (One that stands on its foot leans on nothing, whatever lies against it.)
    if (leanOf(h.hinge!, h.p.q) <= HEAVY.upright) return false;
    return this.touchedAt(h, (at) => (at.z - o.z) * axis.x - (at.x - o.x) * axis.z > HEAVY.propM);
  }
  /** Whether a hinged tree lies on something or stands on its foot: held up by the wind alone it doesn't sleep, or it would
   *  hang there once that drops. */
  private rests(h: Heavy): boolean {
    return leanOf(h.hinge!, h.p.q) <= HEAVY.upright || this.lies(h);
  }
  /** Whether something touches it over HEAVY.propM above its lowest point. */
  private propped(h: Heavy): boolean {
    const low = this.lowest(h, h.body.translation(), h.body.rotation()) + HEAVY.propM;
    return this.touchedAt(h, (at) => at.y > low);
  }
  /** Whether `f` holds at any point where something touches it. */
  private touchedAt(h: Heavy, f: (at: Vec3) => boolean): boolean {
    let met = false;
    for (const c of h.colliders) {
      const t = c.translation();
      const { x, y, z, w } = c.rotation();
      const q: [number, number, number, number] = [x, y, z, w];
      this.world.contactPairsWith(c, (o) => {
        if (met) return;
        this.world.contactPair(c, o, (m, flipped) => {
          for (let k = 0; k < m.numContacts() && !met; k++) {
            const at = m.contactDist(k) <= HEAVY.touchGap && (flipped ? m.localContactPoint2(k) : m.localContactPoint1(k));
            if (!at) continue;
            const r = qrot(q, at);
            met = f({ x: t.x + r.x, y: t.y + r.y, z: t.z + r.z });
          }
        });
      });
    }
    return met;
  }
  /** Whether all that touches it is to one side of its middle (nothing at all, too): it tips or slides off that
   *  (Spec 04 v3.13, DEB-51). */
  private overbalanced(h: Heavy): boolean {
    const o = h.p.tree ? h.body.worldCom() : h.body.translation();
    const P: { x: number; z: number }[] = [];
    this.touchedAt(h, (at) => (P.push({ x: at.x - o.x, z: at.z - o.z }), false));
    // Some line through its middle has them all beyond it: the one square to the nearest of them, or along two of them.
    const beyond = (x: number, z: number): boolean => {
      const n = Math.hypot(x, z) * HEAVY.balanceM;
      return n > 0 && P.every((p) => x * p.x + z * p.z > n);
    };
    return !P.length || P.some((a, i) => beyond(a.x, a.z) || P.some((b, k) => k > i && (beyond(b.z - a.z, a.x - b.x) || beyond(a.z - b.z, b.x - a.x))));
  }

  /** The other bodies that touch it, or are within `gap` (m) of it. */
  private touchedBy(h: Heavy, f: (o: Heavy) => void, gap: number = HEAVY.touchGap): void {
    for (const c of h.colliders)
      this.world.contactPairsWith(c, (o) => {
        const b = this.byCollider.get(o.handle);
        if (!b || b === h) return;
        let near = false;
        this.world.contactPair(c, o, (m) => {
          for (let k = 0; k < m.numContacts(); k++) if (m.contactDist(k) <= gap) near = true;
        });
        if (near) f(b);
      });
  }

  /** Whether anything touches it. */
  private meets(h: Heavy): boolean {
    let met = false;
    for (const c of h.colliders)
      this.world.contactPairsWith(c, (o) => {
        if (met) return;
        this.world.contactPair(c, o, (m) => {
          for (let k = 0; k < m.numContacts(); k++) if (m.contactDist(k) <= HEAVY.touchGap) met = true;
        });
      });
    return met;
  }

  /** Off the floor with nothing touching it, or only to one side of its middle: still falling, however slowly (Spec 04
   *  v3.12, v3.13; DEB-51). (One of a slow heap may go: the whole heap does, and what is under it is noted.) */
  private falling(h: Heavy): boolean {
    const [x, y, z, w] = h.p.q;
    return this.lowest(h, h.p.pos, { x, y, z, w }) > this.floorAt(h.p.pos) + HEAVY.touchGap && (h.p.tree ? !this.meets(h) : this.overbalanced(h));
  }

  /** In a generated town: has a body that isn't asleep done nothing but tremble for a while, with the tornado gone from there? (Spec 24) */
  private trembles(h: Heavy, s: TornadoState): boolean {
    if (!this.whole) return false;
    const { pos } = h.p;
    const at = h.stayed;
    if (!at || norm(pos.x - at.x, pos.y - at.y, pos.z - at.z) > HEAVY.trembleM) {
      h.stayed = { x: pos.x, y: pos.y, z: pos.z, since: this.time };
      return false;
    }
    return this.time - at.since >= HEAVY.trembleS && norm(pos.x - s.center.x, 0, pos.z - s.center.z) > DEBRIS.settleRangeRmax * s.rMax;
  }

  /** A vehicle at rest on something other than the ground or a slab: it stays a body, or it would hang there
   *  once that goes. */
  private perched(h: Heavy): boolean {
    if (!h.vehicle) return false;
    const [x, y, z, w] = h.p.q;
    return this.lowest(h, h.p.pos, { x, y, z, w }) > this.floorAt(h.p.pos) + VEHICLE_MOTION.perchedM;
  }

  /** Parked vehicles that were hit hard enough to move are bodies like any other from here on. One that stands
   *  still again sleeps at once (Rapier would step it for 2 s more). */
  private shoved(): void {
    const P = this.parked!;
    for (const [i, b] of P.standBy) {
      if (b.body.isSleeping()) continue;
      const t = b.body.translation();
      const v = b.body.linvel();
      const o = P.pos[i]!;
      // (By its ends too: one turned where it stands has moved.)
      const r = b.body.rotation();
      const q = P.q[i]!;
      const turn = 2 * Math.acos(Math.min(1, Math.abs(r.x * q[0] + r.y * q[1] + r.z * q[2] + r.w * q[3])));
      if (Math.hypot(t.x - o.x, t.y - o.y, t.z - o.z) + (turn * P.defs[i]!.length) / 2 > VEHICLE_MOTION.creepM || Math.hypot(v.x, v.y, v.z) > VEHICLE_MOTION.creepSpeed) {
        this.setOff(i, 0);
        continue;
      }
      const w = b.body.angvel();
      const still = Math.hypot(v.x, v.y, v.z) < VEHICLE_MOTION.stillSpeed && Math.hypot(w.x, w.y, w.z) < VEHICLE_MOTION.stillSpeed;
      if (still && b.still) b.body.sleep();
      b.still = still;
    }
  }

  /** Take a body out of the world, its colliders and its hinge with it. */
  private remove(h: Heavy): void {
    if (h.within) for (const o of h.within.pieces) o.inTrees!--;
    if (h.p.tree && h.colliders.length > 1) this.crowned.splice(this.crowned.indexOf(h), 1);
    for (const c of h.colliders) this.byCollider.delete(c.handle);
    this.world.removeRigidBody(h.body);
    if (h.anchor) this.world.removeRigidBody(h.anchor);
  }

  /** Have Rapier ask `hooks` about its contacts or not. It asks through JS, for every touching pair and
   *  every step: so only while the piece still overlaps its own house. */
  private filtered(h: Heavy, on: boolean): void {
    for (const c of h.colliders) c.setActiveHooks(on ? RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS : RAPIER.ActiveHooks.NONE);
  }

  /** Its own house's walls and roof that it overlaps when made don't stop it for its first
   *  moments (it is tearing away from them); its own slab and the rest of its house do. */
  private readonly hooks: RAPIER.PhysicsHooks = {
    filterContactPair: (c1, c2) => {
      const a = this.byCollider.get(c1);
      const b = this.byCollider.get(c2);
      if ((a?.within && this.passes(a, c1, b, c2)) || (b?.within && this.passes(b, c2, a, c1))) return null;
      const h = a ?? b;
      if (!h) return RAPIER.SolverFlags.COMPUTE_IMPULSE;
      const other = a ? c2 : c1;
      const house = this.houseOf.get(other);
      if (house === undefined || house !== h.source || !this.planeOf.has(other) || this.time - h.bornAt >= HEAVY.separationS) return RAPIER.SolverFlags.COMPUTE_IMPULSE;
      // Its own house's walls and roof: not those it overlaps as it tears away; the rest stop it.
      return h.ignore?.has(other) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE;
    },
    filterIntersectionPair: () => true,
  };
  /** Whether a tree lets this through: a piece still inside it; its crown, a building it started in, but for the slab. */
  private passes(tree: Heavy, mine: number, o: Heavy | undefined, other: number): boolean {
    if (o) return tree.within!.pieces.has(o);
    const house = this.houseOf.get(other);
    return house !== undefined && mine === tree.colliders[1]?.handle && tree.within!.houses.has(house) && !this.isSlab(house, other);
  }

  /** The house a piece hit stands for (a detailed house: its stand-in, as the sim's debris sees it). */
  private standing(b: Building): Building {
    return b.detail && b.standIn ? b.standIn : b;
  }

  /** Build or rebuild the colliders of the houses within reach of any body; drop the others
   *  once nothing has wanted them for a while (a body moving in and out would rebuild them). */
  private updateHouses(): void {
    const want = this.want;
    // (Every other step, and at once round a new body.)
    const all = this.stepCount % HEAVY.houseEvery === 0;
    if (all) {
      want.clear();
      this.partsNear.clear();
    }
    for (const b of this.pushing) want.add(this.indexById.get(b.id)!);
    // (A parked vehicle that may be hit needs the walls round it too.)
    if (all && this.parked)
      for (const [k, { at }] of this.parked.standBy) {
        const t = this.parked.pos[k]!;
        const r = this.parked.defs[k]!.length / 2 + HEAVY.partReach;
        for (const i of at) this.partsNear.reach(i, t.x - r, t.y - r, t.z - r, t.x + r, t.y + r, t.z + r);
      }
    for (const h of this.bodies) {
      if (!all && h.looked) continue;
      h.looked = true;
      // A sleeping body keeps only the house it lies on or against (its slab and walls hold it);
      // the rest come back the step it wakes.
      const asleep = h.asleepSince !== null;
      const t = h.pose?.t ?? h.body.translation();
      if (asleep && h.houses) {
        const r = (h.extent ??= this.extentOf(h)) + HEAVY.partReach;
        for (const i of h.houses) {
          want.add(i);
          this.partsNear.reach(i, t.x - r, t.y - r, t.z - r, t.x + r, t.y + r, t.z + r);
        }
        continue;
      }
      // High up there's nothing to hit: houses are built as it comes down. (Every point of it
      // above HEAVY.highY: a tree by its crown's lowest point, not its center; a top 14 m long
      // with its center at 11.6 m had its crown on a roof; Spec 15 v1.7.)
      h.extent ??= this.extentOf(h);
      const none = asleep ? NO_HOUSES : null;
      if (t.y - h.extent > this.highY) {
        h.lead = t.y - h.extent - this.highY;
        h.houses = none;
        continue;
      }
      const tree = h.p.tree;
      const at = tree ? stemProbes(t, [h.p.q[0], h.p.q[1], h.p.q[2], h.p.q[3]], tree.stemLen).filter((_, k) => k % 4 === 0) : null;
      let low = t.y;
      if (at) {
        low = Infinity;
        for (const c of at) low = Math.min(low, c.y - tree!.crownWidth / 2);
        if (low > this.highY) {
          h.houses = none;
          continue;
        }
      } else if (t.y > this.highY) {
        h.houses = none;
        continue;
      }
      let reach = asleep ? HEAVY.restReach : HEAVY.houseReach;
      let mine: number[] | null = asleep ? [] : null;
      // A tree reaches its crown's half width from its stem, across grid cells: the houses near
      // its foot, middle and tip, measured from the nearest point of its stem (Spec 15 v1.2).
      if (tree) reach += tree.crownWidth / 2;
      const tip = at ? at[at.length - 1]! : t;
      // What it could touch before the next look (its middle and any turn of it; a tree along its stem).
      const v = h.pose?.v ?? h.p.vel;
      const w = tree ? (h.av ?? STILL) : STILL;
      h.lead = HEAVY.partReach + (norm(v.x, v.y, v.z) + (tree ? norm(w.x, w.y, w.z) * tree.stemLen : 0)) * this.dt * (HEAVY.houseEvery + 1);
      const r = h.lead + (tree ? tree.crownWidth / 2 : h.extent);
      const x0 = Math.min(t.x, tip.x) - r, y0 = Math.min(t.y, tip.y) - r, z0 = Math.min(t.z, tip.z) - r;
      const x1 = Math.max(t.x, tip.x) + r, y1 = Math.max(t.y, tip.y) + r, z1 = Math.max(t.z, tip.z) + r;
      const sx = tip.x - t.x;
      const sz = tip.z - t.z;
      const ss = sx * sx + sz * sz;
      for (let k = 0; k < (at ? at.length : 1); k++) {
        const c = at ? at[k]! : t;
        if (low <= this.houseY) for (const b of this.near(c.x, c.z)) {
          const u = ss > 0 ? Math.min(1, Math.max(0, ((b.x - t.x) * sx + (b.z - t.z) * sz) / ss)) : 0;
          if (norm(b.x - t.x - u * sx, 0, b.z - t.z - u * sz) > norm(b.width, 0, b.depth) / 2 + reach) continue;
          const i = this.indexById.get(b.id);
          if (i !== undefined) this.partsNear.reach(i, x0, y0, z0, x1, y1, z1);
          if (i === undefined || (at && mine?.includes(i)) || (at && !mine && want.has(i))) continue;
          want.add(i);
          mine?.push(i);
        }
        if (this.blocksNear)
          for (const b of this.blocksNear(c.x, c.z)) {
            if (!nearBlock(b, c.x, c.y, c.z, reach + h.extent)) continue;
            const i = this.indexById.get(b.id)!;
            want.add(i);
            this.partsNear.reach(i, x0, y0, z0, x1, y1, z1);
            if (mine && !mine.includes(i)) mine.push(i);
          }
      }
      h.houses = mine;
    }
    for (const i of want) this.wantedAt.set(i, this.stepCount);
    for (const [i, built] of this.built)
      if (!want.has(i) && this.stepCount - (this.wantedAt.get(i) ?? 0) > HEAVY.keepHouseSteps) {
        this.removeHouse(built);
        this.built.delete(i);
        this.partsNear.drop(i);
        this.wantedAt.delete(i);
      }
    // (A mobile home that rolled is gone from its piers at once: nothing is near it any more.)
    for (const [i, { set }] of this.blockBuilt)
      if (set.b.rolledAt >= 0 || (!want.has(i) && this.stepCount - (this.wantedAt.get(i) ?? 0) > HEAVY.keepHouseSteps)) {
        set.dispose();
        this.blockBuilt.delete(i);
        this.partsNear.drop(i);
        this.wantedAt.delete(i);
      }
    // Rebuild what changed (a failed component, a broken window): in index order.
    const order = this.order;
    order.length = 0;
    for (const i of want) {
      if (i >= FIRST_BLOCK) {
        this.buildBlock(i);
        continue;
      }
      const b = this.standing(this.buildings[i]!);
      const had = this.built.get(i);
      if (!had || had.from !== b || had.rev !== b.rev) order.push(i);
    }
    order.sort((a, b) => a - b);
    // A sleeping tree leaning on a house that changed (a roof under it failed) wakes: its support
    // may be gone (Spec 15 v1.2; a free one too, v1.7). (No houses: it fell asleep since they were last looked up.)
    if (order.length)
      for (const h of this.bodies)
        if ((h.p.tree || h.restF) && h.body.isSleeping() && (!h.houses || h.houses.some((i) => order.includes(i)))) {
          h.body.wakeUp();
          h.restExcess = undefined;
          h.restF = undefined;
        }
    for (const i of order) {
      const b = this.standing(this.buildings[i]!);
      const had = this.built.get(i);
      // Off its foundation (Spec 04 v3.9): its walls and roof go with a body that slides, and what
      // sleeps on or against them wakes to go along.
      if (b.slide) this.slides(b);
      const sliding = this.sliding.has(b);
      const wakes = sliding && had && !had.carrier;
      // What lay on or against a part that is gone falls with it (Spec 04 v3.8, DEB-49; an upper
      // floor, Spec 22): still from here on, not since before, or it would be put back to sleep
      // before it fell.
      const lost = had ? had.colliders.filter((c) => wakes || !housePartStands(b, had.parts.get(c.handle)!)) : [];
      if (lost.length)
        for (const h of this.against(lost)) {
          h.body.wakeUp();
          h.asleepSince = null;
          h.stillSince = null;
          h.restExcess = undefined;
          h.restF = undefined;
        }
      if (had) this.removeHouse(had);
      const planes = new Map<number, number>();
      const parts = new Map<number, string>();
      const carrier = sliding ? this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()) : null;
      const colliders = buildTownColliders(this.world, b, planes, parts, carrier ?? undefined);
      for (const c of colliders) this.houseOf.set(c.handle, i);
      for (const [k, v] of planes) this.planeOf.set(k, v);
      this.built.set(i, { rev: b.rev, from: b, colliders, parts, carrier, at: { x: b.shift?.x ?? 0, z: b.shift?.z ?? 0 } });
      this.partsNear.set(i, colliders, carrier !== null);
    }
    this.partsNear.update(this.stepCount, all);
  }

  /** Houses sliding off their foundations (Spec 04 v3.9). */
  private readonly sliding = new Set<Building>();
  /** Which of the built houses' parts are in the world (Spec 04 v3.16). */
  readonly partsNear = new PartsNear();
  /** Those with a parked vehicle within reach (Spec 23 v1.4). */
  private readonly pushing = new Set<Building>();
  /** A house that has begun to slide (its copy here: the engine moves it). */
  slides(b: Building): void {
    if (!this.done.has(b)) this.sliding.add(b);
  }
  private readonly done = new WeakSet<Building>();
  /** Each sliding house's place at the end of this step, and its walls and roof on their way there. */
  private slideHouses(): void {
    for (const b of this.sliding) {
      if (!stepSlide(b, this.dt)) {
        this.sliding.delete(b);
        this.done.add(b);
        continue;
      }
      const built = this.built.get(this.indexById.get(b.id)!);
      if (!built?.carrier) continue;
      const at = { x: b.shift!.x - built.at.x, y: 0, z: b.shift!.z - built.at.z };
      // (With no bodies the world doesn't step: it is there at once, not all in the next step.)
      if (this.bodies.length || this.pushing.size) built.carrier.setNextKinematicTranslation(at);
      else built.carrier.setTranslation(at, false);
    }
  }
  /**
   * An uprooted tree that comes back up to where it stood (the wind behind the core blows the other way) rocks on over its
   * root plate's other edge, if it comes fast enough to lift its weight over that, or the wind tips it over: its hinge is
   * there from now on. Only a joint's pull on its foot would stop it upright, and its roots are out of the ground
   * (Spec 15 decision 33).
   */
  private rockOver(s: TornadoState, terrain: Terrain): void {
    let over: Heavy[] | undefined;
    for (const h of this.bodies) {
      if (!h.hinge || h.asleepSince !== null) continue;
      const lean = leanOf(h.hinge, h.p.q);
      if (lean > 0.1) continue;
      const w = h.body.angvel();
      const turn = w.x * h.hinge.axis.x + w.z * h.hinge.axis.z;
      // (Upright, or there within this step: the ground would stop it.)
      if (lean <= Math.max(HEAVY.upright, -turn * this.dt)) (over ??= []).push(h);
    }
    for (const h of over ?? []) {
      const { at, axis } = h.hinge!;
      const { pos, q } = h.p;
      const R = Math.hypot(at.x - pos.x, at.y - pos.y, at.z - pos.z);
      const other: Hinge = { at: { x: at.x + 2 * R * axis.z, y: at.y, z: at.z - 2 * R * axis.x }, axis: { x: -axis.x, y: 0, z: -axis.z } };
      const w = h.body.angvel();
      const turn = Math.max(0, -(w.x * axis.x + w.z * axis.z));
      const com = h.body.worldCom();
      const up = com.y - at.y;
      const i = h.body.principalInertia();
      const mr = h.mass * (R * R + up * up);
      const about = Math.max(i.x, i.y, i.z) + mr;
      // What is left of its turn once its foot has come down (a rocking body's: Housner 1963).
      const left = turn * Math.max(0, 1 - (2 * h.mass * R * R) / about);
      const Wt = h.mass * GRAVITY;
      if (0.5 * about * left * left <= Wt * (Math.sqrt(mr / h.mass) - up)) {
        const wind = windAt(com, s, terrain);
        const { force, torque } = rigidAero({ t: pos, q, com, v: h.body.linvel(), w }, h.plates, () => wind, wind, this.forces);
        const [tw, tg] = hingeMoments(other, com, force, torque, Wt);
        if (tw + tg <= 0) continue;
      }
      const back = -Math.asin(Math.max(-1, Math.min(1, leanOf(h.hinge!, q)))) / 2;
      h.p.q = qmul([axis.x * Math.sin(back), 0, axis.z * Math.sin(back), Math.cos(back)], q);
      h.p.pos = { x: at.x + R * axis.z, y: at.y, z: at.z - R * axis.x };
      h.p.vel = { x: 0, y: 0, z: 0 };
      h.p.angVel = { x: other.axis.x * left, y: 0, z: other.axis.z * left };
      this.rehinge(h, { ...h.p.tree!, hinge: other });
      this.turned.push(h.p);
    }
  }
  /** Make a tree's body anew, on another hinge or none, in its place in the order. */
  private rehinge(h: Heavy, t: TreeBody): void {
    h.hinge = undefined;
    h.p.tree = t;
    this.remove(h);
    this.takeTree(h.p, t, h.bornAt);
    this.bodies[this.bodies.indexOf(h)] = this.bodies.pop()!;
  }

  /**
   * An uprooted tree in a sliding house's way is torn off the last roots its hinge stands for, and
   * is pushed or carried along like any body. (The hinge can't give and the house can't stop: pushed
   * against it, a stem left at 10⁵ m/s.) Before they touch: a push close to the hinge spins it up at
   * once.
   */
  private tearTrees(): void {
    const hinged = this.bodies.filter((h) => h.hinge);
    if (!hinged.length) return;
    for (const b of this.sliding) {
      if (b.sweep.failed || (b.panels.every((p) => p.failed) && b.bays.every((p) => p.failed))) continue;
      for (const h of hinged) {
        const t = h.p.tree!;
        const { pos, q } = h.p;
        if (!h.hinge || Math.hypot(pos.x - b.x, pos.z - b.z) > Math.hypot(b.width, b.depth) / 2 + SLIDE.distance + t.stemLen + t.crownWidth) continue;
        const v = h.body.linvel();
        const w = h.body.angvel();
        // As far as it can get in this step, and 0.1 m.
        const pad = 0.1 + (Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z) * t.stemLen) * this.dt;
        const meets = (from: number, len: number, across: number) => {
          const c = stemProbes(pos, q, 8 * (from + len / 2))[1]!; // the point that far along the stem
          return len > 0 && boxOverlaps(b, c, q, [len / 2 + pad, across / 2 + pad, across / 2 + pad]);
        };
        if (!meets(0, t.stemLen, t.stemDia) && !meets(t.crownFrom, t.crownMass > 0 ? t.crownLen : 0, t.crownWidth)) continue;
        h.p.vel = { x: v.x, y: v.y, z: v.z };
        h.p.angVel = { x: w.x, y: w.y, z: w.z };
        const loose = { ...t };
        delete loose.hinge;
        this.rehinge(h, loose);
        this.torn.push(h.p);
      }
    }
  }
  /** What the sliding houses pushed this step: a ground snag doesn't hold it. */
  private pushed(): void {
    for (const b of this.sliding) {
      const built = this.built.get(this.indexById.get(b.id)!);
      if (built?.carrier)
        for (const h of this.against(built.colliders)) {
          h.pin = null;
          h.pushed = this.stepCount;
        }
    }
  }
  /** Within a sliding house's reach: it may yet be pushed, so it isn't retired. */
  private inSlide(h: Heavy): boolean {
    const t = h.p.pos;
    for (const b of this.sliding) if (Math.hypot(t.x - b.x, t.z - b.z) < Math.hypot(b.width, b.depth) / 2 + SLIDE.distance + Math.max(...h.dims)) return true;
    return false;
  }

  /** Build a typed building's colliders, or drop those of what has fallen since. */
  private buildBlock(i: number): void {
    const b = this.blocks[i - FIRST_BLOCK]!;
    const had = this.blockBuilt.get(i);
    if (!had) {
      // (A sleeper beside a mobile home that rolled still names it.)
      if (b.rolledAt >= 0) return;
      const set = new BlockColliders(
        this.world,
        b,
        (c, plane) => {
          this.houseOf.set(c.handle, i);
          this.planeOf.set(c.handle, plane);
        },
        (cs) => {
          // What lay on or against it falls or moves on (and isn't a sleeper to retire).
          for (const h of this.against(cs)) {
            h.body.wakeUp();
            h.asleepSince = null;
            // Still from here on, not since before: or it would be put back to sleep before it fell.
            h.stillSince = null;
            h.restExcess = undefined;
            h.restF = undefined;
          }
          for (const c of cs) {
            this.houseOf.delete(c.handle);
            this.planeOf.delete(c.handle);
            this.world.removeCollider(c, true);
          }
        },
      );
      this.blockBuilt.set(i, { rev: b.rev, set, at: { x: b.shift?.x ?? 0, z: b.shift?.z ?? 0 } });
      this.partsNear.set(i, set.colliders, b.shift !== null);
    } else if (had.rev !== b.rev) {
      had.rev = b.rev;
      const dx = (b.shift?.x ?? 0) - had.at.x;
      const dz = (b.shift?.z ?? 0) - had.at.z;
      const moved = b.rolledAt < 0 && (dx !== 0 || dz !== 0);
      const carried = moved ? this.against(had.set.colliders) : null;
      had.set.sync();
      this.partsNear.set(i, had.set.colliders, b.shift !== null);
      if (carried) this.carry(b, carried, had.set.colliders, dx, dz);
      had.at = { x: b.shift?.x ?? 0, z: b.shift?.z ?? 0 };
    }
  }

  /** A mobile home slid by (dx, dz) (Spec 22 v1.7): what lay on or against it goes along, and what its
   *  walls passed over (inside it now and not before, or the other way) or run into is pushed ahead. */
  private carry(b: BlockBuilding, carried: Set<Heavy>, colliders: readonly RAPIER.Collider[], dx: number, dz: number): void {
    const before = { ...b, shift: { x: (b.shift?.x ?? 0) - dx, z: (b.shift?.z ?? 0) - dz } };
    const r = Math.hypot(b.width, b.depth) / 2 + Math.hypot(dx, dz) + 1;
    for (const h of this.bodies) {
      const t = h.body.translation();
      if (Math.hypot(t.x - b.x, t.z - b.z) > r + Math.hypot(...h.dims) / 2) continue;
      if (insideBlock(b, t) !== insideBlock(before, t)) carried.add(h);
    }
    for (const c of colliders)
      this.world.intersectionsWithShape(c.translation(), c.rotation(), c.shape, (o) => {
        const h = this.byCollider.get(o.handle);
        if (h) carried.add(h);
        return true;
      });
    for (const h of carried) {
      if (h.hinge) continue;
      const t = h.body.translation();
      const at = { x: t.x + dx, y: t.y, z: t.z + dz };
      h.body.setTranslation(at, true);
      h.pose = undefined;
      h.p.pos.x = at.x;
      h.p.pos.z = at.z;
    }
  }

  /** The bodies in contact with these colliders (resting on or leaning against them). */
  private against(colliders: readonly RAPIER.Collider[]): Set<Heavy> {
    const out = new Set<Heavy>();
    for (const c of colliders)
      this.world.contactPairsWith(c, (o) => {
        const h = this.byCollider.get(o.handle);
        if (!h || out.has(h)) return;
        this.world.contactPair(c, o, (m) => {
          for (let k = 0; k < m.numContacts(); k++) if (m.contactDist(k) <= HEAVY.touchGap) out.add(h);
        });
      });
    return out;
  }
  private readonly capped = new Set<Heavy>();
  /** Those that retire this step because the tornado has left them behind. */
  private readonly leaving = new Set<Heavy>();
  private readonly want = new Set<number>();
  private readonly order: number[] = [];
  private readonly wantedAt = new Map<number, number>();

  /** Is house `i` in the physics world now? */
  stands(i: number): boolean {
    return this.built.has(i);
  }
  private removeHouse(built: BuiltHouse): void {
    for (const c of built.colliders) {
      this.houseOf.delete(c.handle);
      this.planeOf.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    if (built.carrier) this.world.removeRigidBody(built.carrier);
  }

  /**
   * One debris step: wind on every body (a sleeping one only wakes when the wind could move
   * it), the physics step, hits on houses, poses back to the pieces, and retirement into the
   * permanent debris field once the tornado has left a resting body behind.
   */
  step(s: TornadoState, terrain: Terrain, time: number): void {
    this.time = time;
    // Swept slabs whose wind has had its time: what still lies there goes (in sweep order).
    while (this.sweeps.length && this.sweeps[0]!.at <= time) this.carryOff(this.sweeps.shift()!.index);
    if (this.parked) {
      const t0 = performance.now();
      this.vehiclesStep(s, terrain);
      this.ms.vehicles += performance.now() - t0;
    }
    if (!this.bodies.length && !this.pushing.size) return this.slideHouses();
    let t0 = performance.now();
    this.updateHouses();
    this.slideHouses();
    if (this.sliding.size) this.tearTrees();
    this.rockOver(s, terrain);
    this.ms.houses += performance.now() - t0;
    t0 = performance.now();
    const checkSleepers = this.stepCount++ % HEAVY.wakeEvery === 0;
    for (const h of this.bodies) {
      const body = h.body;
      if (h.held === "gusts" && body.isSleeping()) body.wakeUp();
      const asleep = body.isSleeping();
      if (asleep && !checkSleepers) {
        h.v = STILL;
        h.av = STILL;
        continue;
      }
      body.resetForces(false);
      body.resetTorques(false);
      const pose = h.pose;
      const tr = pose?.t ?? body.translation();
      // (A box's center of mass is its origin.)
      const com = h.vehicle || h.p.tree ? body.worldCom() : tr;
      const r = pose?.r ?? body.rotation();
      // (The pose pass wrote the same turn to the piece.)
      const q: [number, number, number, number] = pose ? h.p.q : [r.x, r.y, r.z, r.w];
      // Velocities read once per step (each read allocates through Rapier's JS glue) and reused
      // below and in the CCD pass; nothing changes them before world.step (Spec 18 profiling).
      const v = asleep ? STILL : (pose?.v ?? body.linvel());
      const av = asleep ? STILL : body.angvel();
      // A storage piece hit hard (its velocity jumped by more than openSpeed since last step)
      // spills its goods: lighter from now on (Spec 14 v1.4).
      if (h.p.goods && !asleep && h.v && h.v !== STILL && norm(v.x - h.v.x, v.y - h.v.y, v.z - h.v.z) > CONTENTS.box.openSpeed) {
        h.mass = Math.max(h.mass - h.p.goods, 0.5);
        h.p.def = { ...h.p.def, mass: h.mass };
        h.p.goods = 0;
        h.collider.setMass(h.mass);
        this.spills.push(h.p);
      }
      h.v = v;
      h.av = av;
      // The wind at a piece changes over tenths of a second: sampled every other step (and at
      // once for a new body).
      // (On a vehicle near the ground, at the height the tests took it.)
      if (!h.wind || asleep || (this.stepCount + h.k) % 2 === 0) h.wind = windAt(h.vehicle && com.y < h.vehicle.d.windY ? { x: com.x, y: h.vehicle.d.windY, z: com.z } : com, s, terrain);
      const w = h.wind;
      if (asleep && !h.restF && !h.held && !h.hinge && norm(w.x, w.y, w.z) < 0.5) continue;
      const state = { t: tr, q, com, v, w: av };
      if (h.vehicle && !asleep) this.grip(h, state);
      const { force: F, torque: Tq } = h.vehicle ? vehicleAero(state, h.vehicle.d, w, this.forces) : rigidAero(state, h.plates, () => w, w, this.forces);
      if (h.shape) this.shapeForces(h, state, w, F, Tq);
      // Could the wind lift it or push it past friction? (A hinged tree: could the wind's moment
      // about the hinge beat its weight's?)
      const Wt = h.mass * GRAVITY;
      h.push = norm(F.x, F.y, F.z) / Wt;
      // A hinged tree at rest leans on what holds it (a house, the ground under its crown): those
      // supports hold it in the wind it came to rest in. It wakes when the wind's moment beyond
      // its weight's grows by HEAVY.hingeWake over that (or a house it touches is rebuilt).
      const excess = h.hinge ? hingeExcess(h.hinge, com, F, Tq, Wt) : 0;
      if (h.hinge) h.lift = this.liftOf(h, com, F, Tq, Wt);
      const slides = h.vehicle ? !(h.vehicle.holds = this.stays(h, state, w, F)) : !(F.y < Wt && norm(F.x, 0, F.z) < (h.shape?.roll ? ROUND.rolling : HEAVY.friction) * (Wt - F.y));
      // A body at rest where friction alone wouldn't hold it leans on what does (a house, a
      // snag, another body): as a hinged tree, those hold it in the wind it came to rest in. It
      // wakes when that force changes by HEAVY.hingeWake of itself, in size or direction (Spec 04
      // v2.15, Spec 15 v1.7: 44 of the town scene's 176 tree bodies and 69 other bodies stood
      // still and awake).
      const holds = h.hinge
        ? this.rests(h) && (excess <= 0 || (h.restExcess !== undefined && excess <= h.restExcess * (1 + HEAVY.hingeWake)))
        : h.restF === undefined ? !slides : F.y < Wt && Math.hypot(F.x - h.restF.x, F.z - h.restF.z) <= HEAVY.hingeWake * Math.hypot(h.restF.x, h.restF.z);
      if (asleep) {
        if (h.held === "wind" && h.push <= HEAVY.heldShare) {
          // The wind has let go of it: still from here on.
          h.stillSince = this.time;
          h.asleepSince = null;
          h.restF = undefined;
          this.hold(h, tr, r);
        } else if (holds) continue;
        // (A force of nothing, in calm air, wouldn't wake it.)
        else if (h.hinge) body.wakeUp();
      } else {
        // Still for a moment, and the wind can't move it: put it to sleep (the wind would keep
        // nudging it awake otherwise; the detail zone's rubble rule).
        if (norm(v.x, v.y, v.z) < DETAIL.rubbleSpeed && norm(av.x, av.y, av.z) < DETAIL.rubbleSpin) {
          h.stillSince ??= this.time;
          if (checkSleepers || h.held === undefined) {
            // Let go: still from here on, or it would be put to sleep before it fell.
            if (h.held === "wind" && h.push <= HEAVY.heldShare) h.stillSince = this.time;
            this.hold(h, tr, r);
          }
          if (h.shake) {
            F.x += h.shake.x * HEAVY.gustShare * Wt;
            F.z += h.shake.z * HEAVY.gustShare * Wt;
          }
          if (this.time - h.stillSince >= (h.vehicle?.holds ? VEHICLE_MOTION.settleS[h.vehicle.wheels ? 0 : 1] : DETAIL.rubbleAfterS) && h.held !== "gusts" && (!h.hinge || this.rests(h))) {
            if (h.hinge) h.restExcess = Math.max(excess, 0);
            else h.restF = slides ? { x: F.x, z: F.z } : undefined;
            body.sleep();
            continue;
          }
        } else {
          h.stillSince = null;
          h.held = h.shake = undefined;
        }
      }
      body.addForce(F, asleep);
      body.addTorque(Tq, asleep);
    }
    this.ms.aero += performance.now() - t0;
    t0 = performance.now();
    // New bodies: the surfaces of their own house they overlap where they were made, before
    // they move (Spec 04 v2.8: found after the first step, a fast piece had already slid into
    // a standing neighbor, and it then passed that neighbor too).
    for (const h of this.bodies)
      if (!h.ignore) {
        h.ignore = this.overlapsOwn(h, null);
        if (h.ignore.size > 0) this.filtered(h, true);
        if (!h.vehicle) this.standsIn(h);
      }
    // Soft CCD reaches past how far each body can move this step, spin included (Spec 10
    // v0.13, as the detail zone's loose bodies): fast thin sheets would end a step inside a wall.
    const dt = this.world.timestep;
    for (const h of this.bodies) {
      if (h.body.isSleeping()) continue;
      // As read in the aero pass (a body woken there was asleep: zero velocity).
      const v = h.v ?? h.body.linvel();
      const w = h.av ?? h.body.angvel();
      const radius = (h.radius ??= Math.hypot(h.dims[0], h.dims[1], h.dims[2]) / 2);
      const speed = norm(v.x, v.y, v.z);
      const reach = (speed + norm(w.x, w.y, w.z) * radius) * dt * HEAVY.ccdMargin;
      const soft = Math.max(HEAVY.softCcd, reach);
      if (soft !== (h.softCcd ?? HEAVY.softCcd)) h.body.setSoftCcdPrediction((h.softCcd = soft));
      // Moving more than half its thickness a step: full (time-of-impact) CCD, or a thin sheet
      // landing hard ends the step sunk into the ground.
      // (Not while it still overlaps a surface of its own house it is tearing away from: Rapier's
      // CCD doesn't consult the contact filter, so it would stop the piece there.)
      const clear = !h.inTrees && (this.time - h.bornAt >= HEAVY.separationS || h.ignore!.size === 0);
      // (Not a tree: its stem and crown span metres, more than any step's travel, and soft CCD
      // stops it; full CCD's sweeps of its large hull cost 8% of the heavy step. Spec 15 v1.3.
      // A spinning top's tip reaching into a slab is held above it point by point instead,
      // `keepAbove`; Spec 15 v1.7.)
      // (Nor below `fullCcd`: soft CCD stops it, and `holdCenter` checks its path besides; Spec 04 v3.12, v3.16. But at a parked vehicle: pressed into one,
      // it would push it out.)
      h.free = !h.p.tree && clear;
      const quick = h.free && speed * dt > h.dims[2] / 2;
      const fast = quick && (speed >= HEAVY.fullCcd || h.atVehicle === true);
      h.path = quick && !fast;
      if (fast !== h.ccd) {
        h.body.enableCcd(fast);
        h.ccd = fast;
      }
    }
    this.world.step(this.events, this.hooks);
    this.landTrees();
    this.clearTrees();
    if (this.parked && this.vehicleSteps % 2 === 0) this.shoved();
    // Young bodies: which of their own house's surfaces they still overlap while moving away
    // from them. Once clear of a surface, or coming back toward it, it stops them again.
    for (const h of this.bodies) {
      if (h.ignore!.size === 0) continue;
      if (this.time - h.bornAt >= HEAVY.separationS) {
        h.ignore!.clear();
        this.filtered(h, false);
        continue;
      }
      h.ignore = this.overlapsOwn(h, h.ignore);
      if (h.ignore.size === 0) this.filtered(h, false);
    }
    this.drainHits();
    this.touching();
    if (this.sliding.size) this.pushed();
    this.ms.physics += performance.now() - t0;
    t0 = performance.now();
    const range = DEBRIS.settleRangeRmax * s.rMax;
    const sv = Math.hypot(s.velocity.x, s.velocity.z);
    // Over the cap: the longest-resting sleepers go first, then the slowest pieces creeping on
    // the ground (as of the last step).
    const over = this.bodies.length - HEAVY.maxBodies;
    const capped = this.capped;
    capped.clear();
    if (over > 0) {
      const ranked: [number, Heavy][] = [];
      for (const h of this.bodies) {
        // What could go first, then the costlier reasons it can't (every body is asked each step).
        let rank: number;
        if (h.asleepSince !== null) rank = h.asleepSince - 1e9;
        else {
          // (Not a vehicle on its way: every one starts slowly, and it would be stopped where it stood.)
          if (h.vehicle || h.p.pos.y >= HEAVY.creepY) continue;
          rank = Math.hypot(h.p.vel.x, h.p.vel.y, h.p.vel.z);
          if (rank >= HEAVY.creepSpeed || (h.hinge && this.time - (h.stillSince ?? this.time) < DETAIL.rubbleAfterS) || this.falling(h)) continue;
        }
        if (h.held || this.perched(h) || this.toppling(h)) continue;
        // Not one the wind of a swept slab still has (it would be out of the sweep's reach).
        if ((this.sweeps.length && this.inSweep(h)) || (this.sliding.size && this.inSlide(h))) continue;
        ranked.push([rank, h]);
      }
      ranked.sort((a, b) => a[0] - b[0] || a[1].p.id - b[1].p.id);
      const able = new Set(ranked.map(([, h]) => h));
      for (let k = 0; k < ranked.length && capped.size < over; k++) {
        // A sleeper goes with what sleeps against it: one alone would wake the pile it lay in.
        const pile = [ranked[k]![1]];
        for (let i = 0; i < pile.length; i++) {
          const h = pile[i]!;
          if (capped.has(h)) continue;
          capped.add(h);
          if (h.asleepSince !== null) this.touchedBy(h, (o) => void (o.asleepSince !== null && able.has(o) && pile.push(o)));
        }
      }
    }
    // What the tornado has left behind, a pile at a time (Spec 04 v3.12).
    const leaving = this.leaving;
    leaving.clear();
    if (this.stepCount % HEAVY.retireEvery === 0) {
      for (const h of this.bodies) {
        if (h.vehicle || h.held) continue;
        const asleep = h.asleepSince !== null && h.body.isSleeping();
        if (!asleep && !this.trembles(h, s)) continue;
        const dx = h.p.pos.x - s.center.x;
        const dz = h.p.pos.z - s.center.z;
        const far = norm(dx, 0, dz);
        const behind = sv > 0 && dx * s.velocity.x + dz * s.velocity.z < 0 && far > HEAVY.retireRmax * s.rMax;
        if (!(s.vMax <= 0 || far > range || (behind && asleep && time - h.asleepSince! >= HEAVY.retireAfterS))) continue;
        if (!this.toppling(h) && !(this.sliding.size && this.inSlide(h))) leaving.add(h);
      }
      for (let n = -1; n !== leaving.size; ) {
        n = leaving.size;
        for (const h of leaving) this.touchedBy(h, (o) => void (!leaving.has(o) && !o.vehicle && leaving.delete(h)));
      }
    }
    let j = 0;
    for (const h of this.bodies) {
      const p = h.p;
      const asleep = h.body.isSleeping();
      // A sleeping body hasn't moved: its pose is as last written.
      if (!asleep || h.asleepSince === null) {
        // Its pose read once (each read allocates through Rapier's JS glue), and again only
        // after something set it (Spec 18).
        const body = h.body;
        let t = body.translation();
        let r = body.rotation();
        let v = body.linvel();
        // Farther than was reckoned with (it was hit): what it could touch now is looked up at once, and its path checked if it got there.
        const far = norm(v.x, v.y, v.z) * this.dt;
        if ((h.lead! -= far) < far) {
          h.looked = false;
          if (h.lead! < 0) h.path = true;
        }
        // Hit during the step, it can move as far as a quick one: its path is checked too (Spec 04 v3.20).
        if (h.free && !h.ccd && far > h.dims[2] / 2) h.path = true;
        // High enough that no part of it can be below a slab top or snagged (its reach from its
        // origin, whatever its turn): no floor to keep it above, and a pin lets go (Spec 18:
        // most bodies fly, and these checks were a fifth of the pose pass).
        h.extent ??= this.extentOf(h);
        if (t.y - h.extent > IMPACT.slabTop + HEAVY.snagClear) h.pin = null;
        else {
          let floor = this.floorAt(t);
          if (this.keepAbove(h, t, r, floor)) {
            const from = t.y;
            t = body.translation();
            if (h.hinge) r = body.rotation();
            // (Lifted out of a slab: what held it before may not hold it there. Trees aside, as in `falling`.)
            if (!p.tree && t.y - from > HEAVY.touchGap) capped.delete(h);
            floor = this.floorAt(t);
          }
          // (Not a hinged tree: its joint holds its foot at the root plate, and a pin sliding it
          // back along the ground would fight the joint; Spec 15 v1.7.)
          // (Nor a vehicle: it is parked on pavement, and what snags a panel it drives over.)
          if (!h.hinge && !h.vehicle && !h.shape?.roll && this.snag(h, terrain, t, r, floor, v)) {
            t = body.translation();
            v = body.linvel();
          }
        }
        if (!h.hinge && (p.tree ? this.holdStem(h, t, r) : (this.blocksNear || h.path) && this.holdCenter(h, t, r))) {
          t = body.translation();
          r = body.rotation();
          v = body.linvel();
        }
        p.pos.x = t.x;
        p.pos.y = t.y;
        p.pos.z = t.z;
        p.q[0] = r.x;
        p.q[1] = r.y;
        p.q[2] = r.z;
        p.q[3] = r.w;
        p.vel.x = v.x;
        p.vel.y = v.y;
        p.vel.z = v.z;
        h.pose = { t, r, v };
      }
      // (Rapier sleeps bodies too, at looser speeds than the rubble rule's.)
      if (this.blocksNear && asleep && h.asleepSince === null && h.held === undefined && h.push !== undefined) {
        h.stillSince ??= this.time;
        this.hold(h, h.pose!.t, h.pose!.r);
      }
      p.resting = asleep;
      if (asleep) {
        h.asleepSince ??= time;
        p.restedAt = Math.min(p.restedAt, time);
      } else {
        if (h.asleepSince !== null) h.looked = false;
        h.asleepSince = null;
        p.restedAt = Infinity;
      }
      const t = p.pos;
      const gone = Math.abs(t.x) > this.groundHalf - 50 || Math.abs(t.z) > this.groundHalf - 50 || t.y < -5 || !Number.isFinite(t.x) || !Number.isFinite(t.y) || !Number.isFinite(t.z);
      // A vehicle the tornado has left behind, or that stands by itself: parked again at once (it can always set off
      // anew).
      let left = false;
      if (h.vehicle && asleep && !h.held) {
        const dx = t.x - s.center.x;
        const dz = t.z - s.center.z;
        const behind = sv > 0 && dx * s.velocity.x + dz * s.velocity.z < 0 && norm(dx, 0, dz) > HEAVY.retireRmax * s.rMax;
        const settled = h.asleepSince !== null && time - h.asleepSince >= HEAVY.retireAfterS;
        left = h.vehicle.holds || s.vMax <= 0 || norm(dx, 0, dz) > range || (settled && behind);
      }
      if (gone || (left && !this.perched(h) && !(this.sliding.size && this.inSlide(h))) || (leaving.size > 0 && leaving.has(h)) || (capped.size > 0 && capped.has(h))) {
        // Retired: the debris field keeps it where it lies (or drops a lost one).
        this.remove(h);
        // (A vehicle stands there from now on, and can move again.)
        if (h.vehicle) {
          if (gone) p.pos.y = Math.max(...h.dims) / 2;
          this.parked!.park(h.vehicle.i, p.pos, p.q, h.vehicle.soft);
          // (Long enough for what sleeps against it to look round again.)
          if (!gone) this.solid(h.vehicle.i, VEHICLE_MOTION.keepSteps[1]);
        }
        p.rigid = false;
        p.resting = true;
        p.grounded = true;
        p.vel = { x: 0, y: 0, z: 0 };
        p.restedAt = time;
        p.settleNow = true;
        if (gone) p.hidden = true;
        if (h.vehicle) this.stopped.push({ i: h.vehicle.i, p });
        continue;
      }
      this.bodies[j++] = h;
    }
    this.bodies.length = j;
    this.ms.poses += performance.now() - t0;
  }

  /**
   * House `index`'s slab was swept (Spec 04 v2.4): the bodies on it are woken and left to the
   * wind for HEAVY.sweepGraceS, then what still lies there is carried off (`carryOff`).
   */
  sweep(index: number): void {
    const b = this.buildings[index];
    if (!b) return;
    for (const h of this.bodies)
      if (h.body.isSleeping() && lyingOnSlab(b, h.body.translation())) {
        h.body.wakeUp();
        h.asleepSince = null;
      }
    this.sweeps.push({ index, at: this.time + HEAVY.sweepGraceS });
  }

  /**
   * Carry off what lies on house `index`'s swept slab (Spec 04 v2.3): bodies at rest or creeping
   * on it (below HEAVY.creepSpeed), and its own pieces still coming down over it at any speed
   * (what is left of the house). Other faster ones are left to the wind.
   */
  carryOff(index: number): void {
    const b = this.buildings[index];
    if (!b) return;
    const roofTop = IMPACT.slabTop + b.wallHeight + b.roofRise;
    let j = 0;
    for (const h of this.bodies) {
      if (h.vehicle) {
        this.bodies[j++] = h;
        continue;
      }
      const t = h.body.translation();
      const v = h.body.linvel();
      const at = { x: t.x, y: t.y, z: t.z };
      const lying = Math.hypot(v.x, v.y, v.z) < HEAVY.creepSpeed && lyingOnSlab(b, at);
      const ownFalling = h.source === index && at.y < roofTop && overSlab(b, at);
      if (lying || ownFalling) {
        this.remove(h);
        const p = h.p;
        p.pos = at;
        p.rigid = false;
        p.resting = true;
        p.grounded = true;
        p.vel = { x: 0, y: 0, z: 0 };
        p.restedAt = this.time;
        p.settleNow = true;
        p.hidden = true;
        p.swept = true;
        continue;
      }
      this.bodies[j++] = h;
    }
    this.bodies.length = j;
  }

  /**
   * Nothing ends a step sunk into the ground or a slab (Spec 10 IMP-15/16): a thin sheet landing
   * hard sinks a few cm into Rapier's soft contact even with CCD. Its lowest corner is set back
   * on the surface under its center and its downward speed dropped (a stiffer contact).
   */
  private keepAbove(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }, floor: number): boolean {
    // A tree or top spans metres: each hull point against the floor under it (a spinning top's
    // stem tip reached into a slab its foot wasn't over; Spec 15 v1.7, TREE-08).
    const sink = h.verts && !h.hinge ? this.sinkOf(h, t, r) : floor - this.lowest(h, t, r);
    if (sink <= HEAVY.sinkTolerance) return false;
    if (h.hinge && this.turnUp(h, h.hinge, sink, t, r)) return true;
    h.body.setTranslation({ x: t.x, y: t.y + sink, z: t.z }, true);
    const v = h.body.linvel();
    if (v.y < 0) h.body.setLinvel({ x: v.x, y: 0, z: v.z }, true);
    return true;
  }

  /** A hinged tree sunk `sink` m comes out by turning back about its hinge, its foot where it is (Spec 15 v1.22). False: its lowest point is at the hinge. */
  private turnUp(h: Heavy, { at, axis }: Hinge, sink: number, t: Vec3, r: { x: number; y: number; z: number; w: number }): boolean {
    let [low, lever] = [Infinity, 0];
    for (const v of h.verts!) {
      const p = qrot([r.x, r.y, r.z, r.w], v);
      if (p.y >= low) continue;
      low = p.y;
      lever = (t.z + p.z - at.z) * axis.x - (t.x + p.x - at.x) * axis.z;
    }
    if (!(lever > 1)) return false;
    const half = -sink / lever / 2;
    const s = Math.sin(half);
    const turn: [number, number, number, number] = [axis.x * s, axis.y * s, axis.z * s, Math.cos(half)];
    const q = qmul(turn, [r.x, r.y, r.z, r.w]);
    const o = qrot(turn, { x: t.x - at.x, y: t.y - at.y, z: t.z - at.z });
    h.body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
    h.body.setTranslation({ x: at.x + o.x, y: at.y + o.y, z: at.z + o.z }, true);
    return true;
  }

  /**
   * No stem point of a free tree or top ends a step across a building's standing surface from
   * where it began it (Spec 15 v1.15, TREE-08): caught between two surfaces a top spins, and the solver
   * can let a stem end through. It is set back along the surface by the deepest crossing, and the
   * point's velocity into the surface taken out (an inelastic contact there). If that puts it
   * through something else, it keeps the pose it began the step with. Returns whether it did.
   */
  private holdStem(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }): boolean {
    const p = h.p;
    const len = p.tree!.stemLen;
    const ax = 1 - 2 * (r.y * r.y + r.z * r.z);
    const ay = 2 * (r.x * r.y + r.w * r.z);
    const az = 2 * (r.x * r.z - r.w * r.y);
    const mx = t.x + (ax * len) / 2;
    const mz = t.z + (az * len) / 2;
    // Its lowest point over the step, at its start or its end.
    const [qx, qy, qz, qw] = p.q;
    const low = Math.min(t.y, t.y + ay * len, p.pos.y, p.pos.y + 2 * (qx * qy + qw * qz) * len);
    let houses: Building[] | null = null;
    for (const near of this.near(mx, mz, low)) {
      const b = this.standing(near);
      if (b.sweep.failed || low > eaveY(b) + b.roofRise) continue;
      const reach = (len + Math.hypot(b.width, b.depth)) / 2 + HEAVY.holdReach;
      const dx = b.x + (b.shift?.x ?? 0) - mx;
      const dz = b.z + (b.shift?.z ?? 0) - mz;
      if (dx * dx + dz * dz < reach * reach) (houses ??= []).push(b);
    }
    let blocks: BlockBuilding[] | null = null;
    if (this.blocksNear) for (const b of this.blocksNear(mx, mz)) if (low < b.top && nearBlock(b, mx, low, mz, len / 2 + HEAVY.holdReach)) (blocks ??= []).push(b);
    if (!houses && !blocks) return false;
    return this.setBack(h, t, r, houses ?? NONE, blocks ?? NONE, stemProbes(p.pos, p.q, len), stemProbes(t, [r.x, r.y, r.z, r.w], len));
  }

  /**
   * The same for the center of every other body, against typed buildings (Spec 22 v1.11, BLDG-12):
   * among several bodies pressed together on a floor, the solver can push one through it.
   */
  private holdCenter(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }): boolean {
    let blocks: BlockBuilding[] | null = null;
    let houses: Building[] | null = null;
    let crossed = false;
    if (h.path && Math.min(t.y, h.p.pos.y) < this.houseY)
      for (const near of this.near(t.x, t.z)) {
        const b = this.standing(near);
        if (b.sweep.failed || !this.reaches(b, t, 0)) continue;
        (houses ??= []).push(b);
        const m = b.moving;
        const c: EnvelopeHit | null = crossed ? null : clipEnvelope(b, m ? { x: h.p.pos.x + m.x, y: h.p.pos.y, z: h.p.pos.z + m.z } : h.p.pos, t);
        crossed ||= !!c && c.surface.kind !== "opening";
      }
    if (this.blocksNear) for (const b of this.blocksNear(t.x, t.z))
      if (nearBlock(b, t.x, t.y, t.z, HEAVY.holdReach)) {
        (blocks ??= []).push(b);
        const c: BlockHit | null = crossed ? null : clipBlock(b, h.p.pos, t);
        crossed ||= !!c && c.surface.kind !== "opening";
      }
    if (!crossed) return false;
    return this.setBack(h, t, r, houses ?? NONE, blocks ?? NONE, [h.p.pos], [{ x: t.x, y: t.y, z: t.z }]);
  }

  /** Set a body back by what its points crossed from `was` to `now` (moved along with it). */
  private setBack(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }, houses: readonly Building[], blocks: readonly BlockBuilding[], was: readonly Vec3[], now: readonly Vec3[]): boolean {
    const p = h.p;
    const body = h.body;
    let shift: Vec3 | null = null;
    let back: { x: number; z: number } | null = null;
    // Set back from one surface it can be across another (a corner, a ridge): each in turn.
    for (let k = 0; k <= 3; k++) {
      const c = this.crossing(houses, blocks, was, now);
      if (!c) break;
      if (k === 3) {
        back = c.moving ?? STILL;
        break;
      }
      const m = c.moving;
      stopPoint(body, h.mass, c.side, c.at, m ? { x: m.x / m.dt, z: m.z / m.dt } : null);
      const d = c.depth + HEAVY.holdGap;
      shift ??= { x: 0, y: 0, z: 0 };
      shift.x += c.side.x * d;
      shift.y += c.side.y * d;
      shift.z += c.side.z * d;
      for (const q of now) {
        q.x += c.side.x * d;
        q.y += c.side.y * d;
        q.z += c.side.z * d;
      }
    }
    if (!shift) return false;
    const at = { x: t.x + shift.x, y: t.y + shift.y, z: t.z + shift.z };
    if (!back && shift.y < 0 && (h.verts ? this.sinkOf(h, at, r) : this.floorAt(at) - this.lowest(h, at, r)) > HEAVY.sinkTolerance) back = STILL;
    if (back) {
      body.setTranslation({ x: p.pos.x + back.x, y: p.pos.y, z: p.pos.z + back.z }, true);
      body.setRotation({ x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] }, true);
    } else body.setTranslation(at, true);
    return true;
  }

  /** The deepest crossing of these buildings' standing surfaces by a stem's points this step: how
   *  far past the surface the point is, and the way back (a unit vector). */
  private crossing(houses: readonly Building[], blocks: readonly BlockBuilding[], was: readonly Vec3[], now: readonly Vec3[]): StemCrossing | null {
    let best: StemCrossing | null = null;
    const look = (c: Pick<EnvelopeHit, "entering" | "normal" | "point"> & { surface: { kind: string } } | null, to: Vec3, moving: Building["moving"]) => {
      if (!c || c.surface.kind === "opening") return;
      const s = c.entering ? 1 : -1;
      const side = { x: c.normal.x * s, y: c.normal.y * s, z: c.normal.z * s };
      const depth = (c.point.x - to.x) * side.x + (c.point.y - to.y) * side.y + (c.point.z - to.z) * side.z;
      if (!best || depth > best.depth) best = { moving, side, depth, at: { ...to } };
    };
    for (const b of houses) {
      // A house that slides carries its surfaces along: the step as seen from the house.
      const m = b.moving;
      now.forEach((to, k) => look(clipEnvelope(b, m ? { x: was[k]!.x + m.x, y: was[k]!.y, z: was[k]!.z + m.z } : was[k]!, to), to, m));
    }
    // (A mobile home that slid has already taken along what it meets: `carry`.)
    for (const b of blocks) now.forEach((to, k) => look(clipBlock(b, was[k]!, to), to, null));
    return best;
  }

  /**
   * Snagging on the ground (Spec 04 v2.4): a body sliding on the ground catches on an obstacle
   * after −λ·ln u of sliding; it is then pinned (no motion into the obstacle) until it moves
   * away from it or is lifted HEAVY.snagClear above the ground.
   */
  /** Returns whether it set the body's position or velocity. `t`, `r`, `floor` and `v` are its
   *  pose, the surface under it and its velocity now. */
  private snag(h: Heavy, terrain: Terrain, t: Vec3, r: { x: number; y: number; z: number; w: number }, floor: number, v: Vec3): boolean {
    const b = h.body;
    const low = this.lowest(h, t, r) - floor;
    if (h.pin) {
      const along = v.x * h.pin.x + v.z * h.pin.z;
      if (low > HEAVY.snagClear || along < -HEAVY.snagRelease) {
        h.pin = null;
        return false;
      }
      const s = t.x * h.pin.x + t.z * h.pin.z;
      // Pushed past it by a contact: setting it back would push it into what pushed it, step by
      // step, until the solver popped it through (a tree top through a wall, 20 s pass).
      if (s - h.pin.s > HEAVY.snagPush) {
        h.pin = null;
        return false;
      }
      let set = false;
      if (s > h.pin.s) {
        b.setTranslation({ x: t.x - (s - h.pin.s) * h.pin.x, y: t.y, z: t.z - (s - h.pin.s) * h.pin.z }, true);
        set = true;
      }
      if (along > 0) {
        b.setLinvel({ x: v.x - along * h.pin.x, y: v.y, z: v.z - along * h.pin.z }, true);
        set = true;
      }
      return set;
    }
    // Sliding on the ground (slabs are smooth concrete): the distance since its last pose, in mean
    // free paths, which are shorter in denser terrain (DEB-50). (Not one a house is pushing.)
    if (floor > 0 || low > HEAVY.snagGap || h.pushed === this.stepCount) return false;
    const dx = t.x - h.p.pos.x;
    const dz = t.z - h.p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return false;
    const lambda = tableAt(DEBRIS.snagDistance, terrain, t.x, t.z);
    h.slid += d / lambda;
    if (h.slid < -Math.log(h.snagU)) return false;
    // Caught: stopped dead against it, where it reached it.
    const over = (h.slid + Math.log(h.snagU)) * lambda;
    const dir = { x: dx / d, z: dz / d };
    const at = { x: t.x - dir.x * over, y: t.y, z: t.z - dir.z * over };
    b.setTranslation(at, true);
    const along = v.x * dir.x + v.z * dir.z;
    b.setLinvel({ x: v.x - Math.max(along, 0) * dir.x, y: v.y, z: v.z - Math.max(along, 0) * dir.z }, true);
    h.pin = { x: dir.x, z: dir.z, s: at.x * dir.x + at.z * dir.z };
    h.slid = 0;
    h.snagU = snagDraw(h.p.id, ++h.snags);
    return true;
  }

  /** A round body's own forces (Spec 25): its roof's lift while it is upright, and on the ground the resistance to its rolling, which stops it and never turns it back. */
  private shapeForces(h: Heavy, s: { t: Vec3; q: [number, number, number, number]; v: Vec3; w: Vec3 }, wind: Vec3, F: Vec3, Tq: Vec3): void {
    const { roll, lift, inertia } = h.shape!;
    const up = qrot(s.q, { x: 0, y: 1, z: 0 });
    if (lift > 0 && up.y > 0) {
      const [x, y, z] = [wind.x - s.v.x, wind.y - s.v.y, wind.z - s.v.z];
      const along = x * up.x + y * up.y + z * up.z;
      const f = 0.5 * AIR_DENSITY * Math.max(0, x * x + y * y + z * z - along * along) * lift * up.y;
      F.x += f * up.x;
      F.y += f * up.y;
      F.z += f * up.z;
    }
    const w = norm(s.w.x, s.w.y, s.w.z);
    if (!roll || w < 1e-6) return;
    h.extent ??= this.extentOf(h);
    if (s.t.y > h.extent + 1) return;
    const [x, y, z, k] = s.q;
    if (this.lowest(h, s.t, { x, y, z, w: k }) - this.floorAt(s.t) > HEAVY.touchGap) return;
    const least = Math.min(...inertia);
    const m = Math.min(ROUND.rolling * roll * Math.max(0, h.mass * GRAVITY - F.y), (least * w) / this.world.timestep) / w;
    Tq.x -= m * s.w.x;
    Tq.y -= m * s.w.y;
    Tq.z -= m * s.w.z;
  }

  /** On a swept slab whose wind still has it (as `carryOff` would take it then). */
  private inSweep(h: Heavy): boolean {
    const t = h.body.translation();
    for (const { index } of this.sweeps) {
      const b = this.buildings[index]!;
      if (lyingOnSlab(b, t) || (h.source === index && overSlab(b, t))) return true;
    }
    return false;
  }

  /** The surface under a point: a slab top or the ground. */
  /** What a still body is held up by there, if anything (`Heavy.held`). */
  private hold(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }): void {
    const at = h.p.tree ? null : this.offFloor(h, t, r);
    const windy = !!at && h.push! > HEAVY.heldShare;
    if (windy) h.shaken = false;
    else if (this.time - (h.stillSince ?? this.time) >= HEAVY.gustS) h.shaken = true;
    h.held = windy ? "wind" : at?.out && !h.shaken ? "gusts" : null;
    h.shake = h.held ? at!.out : null;
  }
  /** A body at a typed building with no floor or ground near its lowest point (Spec 22, BLDG-28); `out`:
   *  the way off the building where its middle is past the edge. Null: not at one, or on a floor. */
  private offFloor(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }): { out: Vec3 | null } | null {
    const near = this.blocksNear?.(t.x, t.z);
    if (!near?.length) return null;
    const reach = (h.extent ??= this.extentOf(h));
    const b = near.find((k) => nearBlock(k, t.x, t.y, t.z, reach));
    if (!b) return null;
    const on = blockUnder(near, t);
    if (this.lowest(h, t, r) <= Math.max(this.floorAt(t), on?.y ?? 0) + HEAVY.heldUpM) return null;
    const l = worldToBlock(b, t.x, t.y, t.z);
    const ox = Math.abs(l.x) - b.width / 2;
    const oz = Math.abs(l.z) - b.depth / 2;
    if (Math.max(ox, oz) <= 0) return { out: null };
    return { out: dirToWorld(b, ox > oz ? { x: Math.sign(l.x), y: 0, z: 0 } : { x: 0, y: 0, z: Math.sign(l.z) }) };
  }
  private floorAt(t: Vec3): number {
    for (const b of this.near(t.x, t.z, t.y)) if (overSlab(b, t)) return IMPACT.slabTop;
    return 0;
  }

  /** The farthest any point of a body lies from its origin (m): its boxes' corners and hull points. */
  private extentOf(h: Heavy): number {
    let e = 0;
    for (const { c, h: b } of h.boxes) e = Math.max(e, Math.hypot(c.x, c.y, c.z) + Math.hypot(b.x, b.y, b.z));
    if (h.verts) for (const v of h.verts) e = Math.max(e, Math.hypot(v.x, v.y, v.z));
    return e;
  }

  /** How far a tree body's deepest hull point is below the floor under it (m). */
  private sinkOf(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }): number {
    const { x, y, z, w } = r;
    // Rotation matrix rows.
    const m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - w * z), m02 = 2 * (x * z + w * y);
    const m10 = 2 * (x * y + w * z), m11 = 1 - 2 * (x * x + z * z), m12 = 2 * (y * z - w * x);
    const m20 = 2 * (x * z - w * y), m21 = 2 * (y * z + w * x), m22 = 1 - 2 * (x * x + y * y);
    let sink = -Infinity;
    const p = { x: 0, y: 0, z: 0 };
    for (const v of h.verts!) {
      p.x = t.x + m00 * v.x + m01 * v.y + m02 * v.z;
      p.y = t.y + m10 * v.x + m11 * v.y + m12 * v.z;
      p.z = t.z + m20 * v.x + m21 * v.y + m22 * v.z;
      const s = (p.y < IMPACT.slabTop ? this.floorAt(p) : 0) - p.y;
      if (s > sink) sink = s;
    }
    return sink;
  }

  /** Height of a body's lowest corner. */
  private lowest(h: Heavy, t: Vec3, r: { x: number; y: number; z: number; w: number }): number {
    // The rotation's Y row: how far each body axis reaches up (box X = L, Y = T, Z = W).
    const rxY = 2 * (r.x * r.y + r.w * r.z);
    const ryY = 1 - 2 * (r.x * r.x + r.z * r.z);
    const rzY = 2 * (r.y * r.z - r.w * r.x);
    let low = Infinity;
    if (h.verts) for (const v of h.verts) low = Math.min(low, t.y + rxY * v.x + ryY * v.y + rzY * v.z);
    for (const { c, h: e } of h.boxes) {
      const y = t.y + rxY * c.x + ryY * c.y + rzY * c.z - (Math.abs(rxY) * e.x + Math.abs(ryY) * e.y + Math.abs(rzY) * e.z);
      if (y < low) low = y;
    }
    return low;
  }

  /**
   * The walls, roof sections and gables of a body's own house its core overlaps now (shrunk in
   * its plane: neighbors that only touch it along an edge, the next roof section or wall panel,
   * aren't overlaps), each with the farthest its center has been from it. With `was`, only
   * those already passed, and only while it is tearing away from them (Spec 04 v2.8): one its
   * center has come back toward by more than HEAVY.separationSlack stops it from now on.
   */
  private overlapsOwn(h: Heavy, was: Map<number, number> | null): Map<number, number> {
    const now = new Map<number, number>();
    const built = h.source >= 0 ? (this.built.get(h.source) ?? this.blockBuilt.get(h.source)?.set) : undefined;
    if (!built) return now;
    const [L, W, T] = h.dims;
    const core = new RAPIER.Cuboid(Math.max(L / 2 - HEAVY.edgeShrink, 0.01), T / 2, Math.max(W / 2 - HEAVY.edgeShrink, 0.01));
    const at = h.body.translation();
    const rot = h.body.rotation();
    for (const c of built.colliders) {
      if (!this.planeOf.has(c.handle)) continue;
      const far = was?.get(c.handle);
      if (was && far === undefined) continue;
      if (!c.intersectsShape(core, at, rot)) continue;
      const pr = c.projectPoint(at, true);
      const d = pr ? Math.hypot(at.x - pr.point.x, at.y - pr.point.y, at.z - pr.point.z) : 0;
      if (far !== undefined && d < far - HEAVY.separationSlack) continue;
      now.set(c.handle, Math.max(d, far ?? d));
    }
    return now;
  }

  /** Contacts with houses' walls, roofs and gables: impacts there (Spec 10), resting contact and
   *  a piece's own house during its first moments left out. */
  private drainHits(): void {
    const dt = this.world.timestep;
    this.events.drainContactForceEvents((e) => {
      const c1 = e.collider1();
      const c2 = e.collider2();
      if (this.parked) this.knock(e, c1, c2);
      for (let k = 0; k < 2; k++) {
        const mine = k ? c2 : c1;
        const other = k ? c1 : c2;
        const h = this.byCollider.get(mine);
        if (!h) continue;
        const plane = this.planeOf.get(other);
        const house = this.houseOf.get(other);
        if (plane === undefined || house === undefined) continue;
        if (house === h.source && this.time - h.bornAt < HEAVY.separationS && h.ignore?.has(other)) continue;
        const col = this.world.getCollider(other);
        if (!col) continue;
        // One hit per arrival (Spec 10 v0.18, v0.25): the solver spreads it over up to three steps.
        const vn = (e.totalForceMagnitude() * dt) / Math.max(h.mass, 1e-6);
        const on = h.landing?.find((l) => l.hit.house === house && l.hit.plane === plane);
        if (on) {
          if (this.time - on.since < 2.5 * dt) on.hit.vn += vn;
          on.last = this.time;
          continue;
        }
        if (h.touch) {
          // (A tree's contacts too light for an event count as held: `touching`.)
          const last = h.touch.get(house * 64 + plane);
          h.touch.set(house * 64 + plane, this.time);
          if (last !== undefined && this.time - last <= IMPACT.episodeGap + 1e-9) continue;
        }
        const t = h.body.translation();
        const f = e.totalForce();
        const part = h.parts?.get(mine);
        const d = [...(part?.dims ?? h.dims)].sort((a, b) => b - a) as [number, number, number];
        (h.landing ??= []).push({
          since: this.time,
          last: this.time,
          from: h.v ?? STILL,
          // (Rapier's force is the one on the second collider.)
          push: k ? f : { x: -f.x, y: -f.y, z: -f.z },
          sent: false,
          hit: { house, plane, point: { x: t.x, y: t.y, z: t.z }, mass: h.mass, vn, dims: d, family: h.vehicle ? "compact" : (part?.family ?? (d[2] < 0.3 ? "sheet" : "compact")), label: h.p.def.label },
        });
      }
    });
    for (const h of this.bodies) {
      if (!h.landing?.length) continue;
      let over = false;
      for (const l of h.landing) {
        // (At the end of its third step.)
        if (!l.sent && this.time - l.since >= 1.5 * dt) {
          l.sent = true;
          // No more than its own speed changed along the push: a step's impulse can hold the last one's again, and
          // a jammed body is pushed hard while it hardly moves (a load, not a hit).
          const v = h.body.linvel();
          const n = l.push;
          l.hit.vn = Math.min(l.hit.vn, ((v.x - l.from.x) * n.x + (v.y - l.from.y) * n.y + (v.z - l.from.z) * n.z) / Math.max(norm(n.x, n.y, n.z), 1e-9));
          if (l.hit.vn >= HEAVY.hitWeights * GRAVITY * dt) this.hits.push(l.hit);
        }
        if (l.sent && this.time - l.last > IMPACT.episodeGap + 1e-9) over = true;
      }
      if (over) h.landing = h.landing.filter((l) => !l.sent || this.time - l.last <= IMPACT.episodeGap + 1e-9);
    }
    if (this.knocks.length) this.dentAll();
  }

  /** A contact that pushes on a vehicle (Spec 23 v1.2 §Dents): what it adds to the hit on that side by that
   *  building, body or the ground. */
  private knock(e: RAPIER.TempContactForceEvent, c1: number, c2: number): void {
    for (let k = 0; k < 2; k++) {
      const mine = k ? c2 : c1;
      const h = this.byCollider.get(mine);
      const i = h ? h.vehicle?.i : this.solidOf.get(mine);
      if (i === undefined) continue;
      const other = k ? c1 : c2;
      const body = h?.body ?? this.parked!.standBy.get(i)!.body;
      const r = body.rotation();
      const inv: [number, number, number, number] = [-r.x, -r.y, -r.z, r.w];
      // (Rapier's force is the one on the second collider.)
      const f = e.totalForce();
      const side = sideHit(qrot(inv, k ? f : { x: -f.x, y: -f.y, z: -f.z }));
      if (side < 0) continue;
      const o = this.byCollider.get(other);
      const by = this.solidOf.get(other) ?? o?.vehicle?.i;
      const house = this.houseOf.get(other);
      const who = by !== undefined ? `v${by}` : o ? `b${o.k}` : house !== undefined ? `h${house}` : "g";
      const J = e.totalForceMagnitude() * this.world.timestep;
      const on = this.knocks.find((n) => n.i === i && n.side === side && n.who === who);
      if (on) {
        // (As a vehicle's hit on a building: the largest step's.)
        if (this.time - on.since < 2.5 * this.world.timestep) {
          on.now = on.last === this.time ? on.now + J : J;
          on.J = Math.max(on.J, on.now);
        }
        on.last = this.time;
        continue;
      }
      const d = this.parked!.defs[i]!;
      const long = side < 2 ? d.width : d.length;
      const t = body.translation();
      // Where along the side, and how wide the other is there.
      const axis = side < 2 ? 2 : 0;
      const along = (p: Vec3): number => {
        const l = qrot(inv, { x: p.x - t.x, y: p.y - t.y, z: p.z - t.z });
        return axis ? l.z : l.x;
      };
      let [sum, n] = [0, 0];
      this.world.contactPair(this.world.getCollider(mine), this.world.getCollider(other), (m) => {
        for (let c = 0; c < m.numSolverContacts(); c++) {
          sum += along(m.solverContactPoint(c));
          n++;
        }
      });
      let width = long;
      const mass = o?.mass ?? (by !== undefined ? this.parked!.defs[by]!.mass : Infinity);
      if (o?.p.tree) width = o.p.tree.stemDia;
      else if (o) {
        const q = o.body.rotation();
        width = 0;
        for (const [j, l] of o.dims.entries()) {
          const a = qrot(inv, qrot([q.x, q.y, q.z, q.w], { x: +(j === 0), y: +(j === 1), z: +(j === 2) }));
          width += Math.abs(axis ? a.z : a.x) * l;
        }
      }
      const { mass: m } = d;
      this.knocks.push({ i, side, who, J, now: J, since: this.time, last: this.time, sent: false, mu: mass < Infinity ? (m * mass) / (m + mass) : m, share: by !== undefined ? 0.5 : 1, width: Math.min(long, Math.max(VEHICLE_DAMAGE.narrow, width)), at: n ? Math.max(-0.5, Math.min(0.5, sum / n / long)) : 0 });
    }
  }

  /** Vehicles' hits that are over: those hard enough leave a dent. */
  private dentAll(): void {
    for (const n of this.knocks) {
      if (n.sent || this.time - n.since < 2.5 * this.world.timestep) continue;
      n.sent = true;
      if (n.J / n.mu >= VEHICLE_DAMAGE.least) this.dents.push(n.i, n.side, (n.share * n.J * n.J) / (2 * n.mu), n.width, n.at);
    }
    this.knocks = this.knocks.filter((n) => !n.sent || this.time - n.last <= IMPACT.episodeGap + 1e-9);
  }

  /** Tree bodies: every house surface each is in contact with now continues its episode. */
  private touching(): void {
    for (const h of this.bodies) {
      if (!h.touch || h.body.isSleeping()) continue;
      for (const c of h.colliders)
        this.world.contactPairsWith(c, (o) => {
          const plane = this.planeOf.get(o.handle);
          const house = this.houseOf.get(o.handle);
          if (plane === undefined || house === undefined) return;
          let touching = false;
          // Real contact, not Rapier's predicted contacts ahead of it (soft CCD reaches out).
          this.world.contactPair(c, o, (m) => {
            for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) <= HEAVY.touchGap) touching = true;
          });
          if (touching) h.touch!.set(house * 64 + plane, this.time);
        });
    }
  }

  /** A caller that sets a body's pose or velocity itself (a test) calls this before the next
   *  step: the poses the last step read are no longer current. */
  moved(): void {
    for (const h of this.bodies) {
      h.pose = undefined;
      h.looked = false;
    }
  }

  dispose(): void {
    this.world.free();
    this.events.free();
  }
}
