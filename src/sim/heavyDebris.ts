/**
 * The heavy-debris world (Spec 04 v2.0): pieces of 40 kg or more from town houses (wall panels,
 * roof sections, deck sections, garage doors, heavy chunks) as rigid boxes in a Rapier world on
 * the sim thread, stepped with the debris step. They meet the ground, slabs, the standing parts
 * of the houses around them (Spec 10's town colliders) and each other; the wind acts on them as
 * on the detail zone's loose members (Spec 09's plate aerodynamics). Their Piece objects stay in
 * the debris field (rendering, bookkeeping, checks); this world writes their poses.
 */
import RAPIER from "@dimforge/rapier3d-simd-compat";
import { DEBRIS, HEAVY } from "../config/debris";
import { DETAIL } from "../config/structure";
import { GRAVITY } from "../config/atmosphere";
import type { Building } from "../core/damage/types";
import type { HeavySink } from "../core/debris/field";
import type { Piece } from "../core/debris/piece";
import type { Vec3 } from "../core/math/vec";
import { rigidAero } from "../core/structure/aero";
import { insideLocal, lyingOnSlab, overSlab, toLocal } from "../core/impact/envelope";
import { IMPACT } from "../config/impacts";
import { CONTENTS } from "../config/structure";
import { arrives } from "../core/impact/contact";
import type { BodyPlate } from "../core/structure/aero";
import type { TornadoState } from "../core/wind/types";
import { windAt } from "../core/wind/windField";
import { buildTownColliders, FIXED_GROUPS } from "./townColliders";
import type { TownHit } from "./structureWorld";
import { tableAt } from "../core/terrain/roughness";
import { bodyMass as treeBodyMass, bodyPlates as treePlates, crownHull, crownVolume, stemBox, stemProbes } from "../core/trees/debris";
import type { TreeBody } from "../core/trees/debris";

/** The wind's moment about a hinge beyond its weight's (N·m; ≤ 0: its weight alone holds it). */
function hingeExcess(hinge: { at: Vec3; axis: Vec3 }, com: Vec3, F: Vec3, Tq: Vec3, Wt: number): number {
  const r = { x: com.x - hinge.at.x, y: com.y - hinge.at.y, z: com.z - hinge.at.z };
  const a = hinge.axis;
  // Wind: its torque about the center of mass plus its force's moment about the hinge.
  const tw = (Tq.x + r.y * F.z - r.z * F.y) * a.x + (Tq.y + r.z * F.x - r.x * F.z) * a.y + (Tq.z + r.x * F.y - r.y * F.x) * a.z;
  // Weight (0, −W, 0) at the center of mass: r × (0, −W, 0) = (r.z·W, 0, −r.x·W).
  const tg = r.z * Wt * a.x - r.x * Wt * a.z;
  return Math.abs(tw) - Math.abs(tg);
}

/** Rotate v by unit quaternion q. */
function qrotV(q: { x: number; y: number; z: number; w: number }, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return { x: v.x + q.w * tx + (q.y * tz - q.z * ty), y: v.y + q.w * ty + (q.z * tx - q.x * tz), z: v.z + q.w * tz + (q.x * ty - q.y * tx) };
}
import type { Terrain } from "../core/terrain/roughness";

/** Zero velocity (never mutated). */
const STILL: Vec3 = Object.freeze({ x: 0, y: 0, z: 0 });
/** Ground extent (m), as the detail zone's. */
const GROUND_HALF = 10000;

interface Heavy {
  p: Piece;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /** All its colliders (a tree body has two: stem and crown, Spec 15 v1.2). */
  colliders: RAPIER.Collider[];
  /** Its box in its own frame: center and half extents (a plain piece). */
  boxes: { c: Vec3; h: Vec3 }[];
  /** A tree body's corners and hull points, its own frame (for its lowest point). */
  verts?: Vec3[];
  /** A tree body's contact episodes (Spec 10 v0.18), per house surface: when it last touched
   *  each (house × 64 + plane → s). A tree lies across several surfaces at once (a ridge), so
   *  one slot would count each switch as a new impact. */
  touch?: Map<number, number>;
  /** A hinged tree asleep: the wind's moment beyond its weight's when it came to rest (N·m). */
  restExcess?: number;
  /** A hit's missile by collider, where it differs from the body's box (a tree's stem, crown). */
  parts: Map<number, { dims: [number, number, number]; family: "rod" | "compact" }> | null;
  /** An uprooted tree's hinge: the fixed body it is jointed to, and the hinge (world). */
  anchor: RAPIER.RigidBody | null;
  hinge?: { at: Vec3; axis: Vec3 };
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
  /** Asleep since (s), or null while awake. */
  asleepSince: number | null;
  /** Houses around it when it fell asleep (kept built while it sleeps). */
  houses: number[] | null;
  /** Snagging (Spec 04 v2.4): ground slid since its last snag (m), its snags so far, the draw
   *  for the next one (its distance is −λ·ln u), and the obstacle it is pinned against: the
   *  direction it was moving and how far along that it may go. */
  slid: number;
  snags: number;
  snagU: number;
  pin: { x: number; z: number; s: number } | null;
}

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

interface BuiltHouse {
  rev: number;
  /** The building the colliders were built from (a detailed house's stand-in changes object). */
  from: Building;
  colliders: RAPIER.Collider[];
  /** Its shift off the foundation when built (the building's own changes in place). */
  shift: { x: number; z: number } | null;
}

export class HeavyDebris implements HeavySink {
  readonly world: RAPIER.World;
  private readonly events: RAPIER.EventQueue;
  private readonly bodies: Heavy[] = [];
  private readonly byCollider = new Map<number, Heavy>();
  /** Houses built as colliders, by index; and each collider's house and envelope plane. */
  private readonly built = new Map<number, BuiltHouse>();
  private readonly houseOf = new Map<number, number>();
  private readonly planeOf = new Map<number, number>();
  private readonly indexById: Map<number, number>;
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
  /** Wall time (ms) by phase, for profiling. */
  readonly ms = { houses: 0, aero: 0, physics: 0, poses: 0 };

  constructor(
    private readonly buildings: readonly Building[],
    private readonly near: (x: number, z: number) => readonly Building[],
    dt: number,
  ) {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = dt;
    this.world.integrationParameters.numSolverIterations = HEAVY.solverIterations;
    this.events = new RAPIER.EventQueue(true);
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(GROUND_HALF, 20, GROUND_HALF).setTranslation(0, -20, 0).setFriction(HEAVY.friction).setCollisionGroups(FIXED_GROUPS));
    this.indexById = new Map(buildings.map((b, i) => [b.id, i]));
  }

  /** Bodies in the world now (moving or resting). */
  get count(): number {
    return this.bodies.length;
  }

  take(p: Piece, b: Building, time: number): void {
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
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(L / 2, T / 2, W / 2)
        .setDensity(p.def.mass / volume)
        .setFriction(HEAVY.friction)
        .setRestitution(HEAVY.restitution)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS)
        .setContactForceEventThreshold(HEAVY.hitWeights * p.def.mass * GRAVITY),
      body,
    );
    // One plate: the box's broad face (normal along its thickness), with rotational drag about
    // its in-plane axes.
    const plates: BodyPlate[] = [{ id: 0, pos: { x: 0, y: 0, z: 0 }, n: { x: 0, y: 1, z: 0 }, area: L * W, ext: { a: { x: 1, y: 0, z: 0 }, b: { x: 0, y: 0, z: 1 }, la: L, lb: W } }];
    const h: Heavy = { p, body, collider, colliders: [collider], boxes: [{ c: STILL, h: { x: L / 2, y: T / 2, z: W / 2 } }], parts: null, anchor: null, source: this.indexById.get(b.id) ?? -1, bornAt: time, mass: p.def.mass, plates, dims: [L, W, T], asleepSince: null, houses: null, stillSince: null, ignore: null, wind: null, ccd: false, k: this.taken++, slid: 0, snags: 0, snagU: snagDraw(p.id, 0), pin: null };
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
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(p.pos.x, p.pos.y, p.pos.z)
      .setRotation({ x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] })
      .setLinvel(p.vel.x, p.vel.y, p.vel.z)
      .setAngvel(p.angVel ?? STILL)
      .setSoftCcdPrediction(HEAVY.softCcd);
    const body = this.world.createRigidBody(desc);
    const stem = stemBox(t);
    const hull = crownHull(t);
    const colliders: RAPIER.Collider[] = [];
    const parts = new Map<number, { dims: [number, number, number]; family: "rod" | "compact" }>();
    const mass = treeBodyMass(t);
    const shapes: { desc: RAPIER.ColliderDesc; density: number; dims: [number, number, number]; family: "rod" | "compact" }[] = [
      { desc: RAPIER.ColliderDesc.cuboid(stem.h.x, stem.h.y, stem.h.z).setTranslation(stem.c.x, stem.c.y, stem.c.z), density: t.stemMass / Math.max(8 * stem.h.x * stem.h.y * stem.h.z, 1e-6), dims: [t.stemLen, t.stemDia, t.stemDia], family: "rod" },
    ];
    const hullDesc = hull.length ? RAPIER.ColliderDesc.convexHull(new Float32Array(hull.flatMap((v) => [v.x, v.y, v.z]))) : null;
    if (hullDesc) shapes.push({ desc: hullDesc, density: t.crownMass / Math.max(crownVolume(t), 1e-6), dims: [t.crownLen, t.crownWidth, t.crownWidth], family: "compact" });
    // Corners and hull points, for the lowest point (keepAbove, snagging).
    const verts: Vec3[] = [...hull];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) verts.push({ x: stem.c.x + sx * stem.h.x, y: sy * stem.h.y, z: sz * stem.h.z });
    shapes.forEach((sh) => {
      const c = this.world.createCollider(
        sh.desc
          .setDensity(sh.density)
          .setFriction(HEAVY.friction)
          .setRestitution(HEAVY.restitution)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS)
          .setContactForceEventThreshold(HEAVY.hitWeights * mass * GRAVITY),
        body,
      );
      colliders.push(c);
      parts.set(c.handle, { dims: sh.dims, family: sh.family });
    });
    // A top snapped in its crown: the crown runs the stem's length, so the stem lies inside the
    // crown's hull but for its thin tips. One hull of both (stem corners and crown points) is
    // then the same contact shape, with the two parts' mass, center of mass and inertia (Spec 15
    // v1.4, decision 16: one collider instead of two costs Rapier about half the pairs).
    if (hullDesc && t.crownFrom <= 0 && t.crownLen >= t.stemLen - 1e-6) {
      body.recomputeMassPropertiesFromColliders();
      const m = body.mass();
      const com = body.localCom();
      const inertia = body.principalInertia();
      const frame = body.principalInertiaLocalFrame();
      for (const c of colliders) this.world.removeCollider(c, false);
      colliders.length = 0;
      parts.clear();
      const one = this.world.createCollider(
        RAPIER.ColliderDesc.convexHull(new Float32Array(verts.flatMap((v) => [v.x, v.y, v.z])))!
          .setDensity(0)
          .setFriction(HEAVY.friction)
          .setRestitution(HEAVY.restitution)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS)
          .setContactForceEventThreshold(HEAVY.hitWeights * mass * GRAVITY),
        body,
      );
      body.setAdditionalMassProperties(m, com, inertia, frame, true);
      body.recomputeMassPropertiesFromColliders();
      colliders.push(one);
      // It hits as the crown does (the stem's protruding tips are a stem diameter long).
      parts.set(one.handle, { dims: [t.crownLen, t.crownWidth, t.crownWidth], family: "compact" });
    }
    let anchor: RAPIER.RigidBody | null = null;
    if (t.hinge) {
      anchor = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.hinge.at.x, t.hinge.at.y, t.hinge.at.z).setRotation({ x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] }));
      // The hinge in the tree's frame, and the axis (the same in both frames at the start).
      const inv = { x: -p.q[0], y: -p.q[1], z: -p.q[2], w: p.q[3] };
      const local = qrotV(inv, { x: t.hinge.at.x - p.pos.x, y: t.hinge.at.y - p.pos.y, z: t.hinge.at.z - p.pos.z });
      const axis = qrotV(inv, t.hinge.axis);
      // A multibody (reduced-coordinate) joint: exact, where an impulse joint against a fixed body
      // blew up under the crown's contacts with a house.
      this.world.createMultibodyJoint(RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, local, axis), anchor, body, true);
    }
    const len = t.stemLen;
    const h: Heavy = { p, body, collider: colliders[0]!, colliders, boxes: [], verts, touch: new Map(), parts, anchor, ...(t.hinge ? { hinge: t.hinge } : {}), source: -1, bornAt: time, mass, plates: treePlates(t), dims: [len, t.crownWidth, t.stemDia], asleepSince: null, houses: null, stillSince: null, ignore: null, wind: null, ccd: false, k: this.taken++, slid: 0, snags: 0, snagU: snagDraw(p.id, 0), pin: null };
    for (const c of colliders) this.byCollider.set(c.handle, h);
    this.bodies.push(h);
    p.q = [p.q[0], p.q[1], p.q[2], p.q[3]];
    p.vel = { x: p.vel.x, y: p.vel.y, z: p.vel.z };
    p.resting = false;
    p.grounded = false;
  }

  /** Take a body out of the world (its colliders and hinge joint with it). A hinged tree's
   *  anchor, a fixed body without colliders, stays: Rapier 0.19 panics removing a multibody's
   *  root (or the joint itself) after its link. */
  private remove(h: Heavy): void {
    for (const c of h.colliders) this.byCollider.delete(c.handle);
    this.world.removeRigidBody(h.body);
  }

  /** Its own house's walls and roof that it overlaps when made don't stop it for its first
   *  moments (it is tearing away from them); its own slab and the rest of its house do. */
  private readonly hooks: RAPIER.PhysicsHooks = {
    filterContactPair: (c1, c2) => {
      const a = this.byCollider.get(c1);
      const b = this.byCollider.get(c2);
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

  /** The house a piece hit stands for (a detailed house: its stand-in, as the sim's debris sees it). */
  private standing(b: Building): Building {
    return b.detail && b.standIn ? b.standIn : b;
  }

  /** Build or rebuild the colliders of the houses within reach of any body; drop the others
   *  once nothing has wanted them for a while (a body moving in and out would rebuild them). */
  private updateHouses(): void {
    const want = this.want;
    want.clear();
    for (const h of this.bodies) {
      // A sleeping body keeps only the house it lies on or against (its slab and walls hold it);
      // the rest come back the step it wakes.
      const asleep = h.asleepSince !== null;
      if (asleep && h.houses) {
        for (const i of h.houses) want.add(i);
        continue;
      }
      const t = h.pose?.t ?? h.body.translation();
      // High up there's nothing to hit: houses are built as it comes down.
      if (t.y > HEAVY.highY) {
        h.houses = null;
        continue;
      }
      let reach = asleep ? HEAVY.restReach : HEAVY.houseReach;
      let mine: number[] | null = asleep ? [] : null;
      // A tree reaches its crown's half width from its stem, across grid cells: the houses near
      // its foot, middle and tip, measured from the nearest point of its stem (Spec 15 v1.2).
      const tree = h.p.tree;
      if (tree) reach += tree.crownWidth / 2;
      const at = tree ? stemProbes(t, [h.p.q[0], h.p.q[1], h.p.q[2], h.p.q[3]], tree.stemLen).filter((_, k) => k % 4 === 0) : null;
      const tip = at ? at[at.length - 1]! : t;
      const sx = tip.x - t.x;
      const sz = tip.z - t.z;
      const ss = sx * sx + sz * sz;
      for (let k = 0; k < (at ? at.length : 1); k++) {
        const c = at ? at[k]! : t;
        for (const b of this.near(c.x, c.z)) {
          const u = ss > 0 ? Math.min(1, Math.max(0, ((b.x - t.x) * sx + (b.z - t.z) * sz) / ss)) : 0;
          if (Math.hypot(b.x - t.x - u * sx, b.z - t.z - u * sz) > Math.hypot(b.width, b.depth) / 2 + reach) continue;
          const i = this.indexById.get(b.id);
          if (i === undefined || (at && mine?.includes(i)) || (at && !mine && want.has(i))) continue;
          want.add(i);
          mine?.push(i);
        }
      }
      h.houses = mine;
    }
    for (const i of want) this.wantedAt.set(i, this.stepCount);
    for (const [i, built] of this.built)
      if (!want.has(i) && this.stepCount - (this.wantedAt.get(i) ?? 0) > HEAVY.keepHouseSteps) {
        this.removeHouse(built);
        this.built.delete(i);
        this.wantedAt.delete(i);
      }
    // Rebuild what changed (a failed component, a broken window): in index order.
    const order = this.order;
    order.length = 0;
    for (const i of want) {
      const b = this.standing(this.buildings[i]!);
      const had = this.built.get(i);
      if (!had || had.from !== b || had.rev !== b.rev) order.push(i);
    }
    order.sort((a, b) => a - b);
    // A sleeping tree leaning on a house that changed (a roof under it failed) wakes: its support
    // may be gone (Spec 15 v1.2).
    if (order.length)
      for (const h of this.bodies)
        if (h.hinge && h.houses && h.body.isSleeping() && h.houses.some((i) => order.includes(i))) {
          h.body.wakeUp();
          h.restExcess = undefined;
        }
    for (const i of order) {
      const b = this.standing(this.buildings[i]!);
      const had = this.built.get(i);
      // Shifted off its foundation since it was built (Spec 03, DOD 5): what lies on or against
      // it goes with it (Spec 04 v2.14).
      const dx = had ? (b.shift?.x ?? 0) - (had.shift?.x ?? 0) : 0;
      const dz = had ? (b.shift?.z ?? 0) - (had.shift?.z ?? 0) : 0;
      const shifted = dx !== 0 || dz !== 0;
      const carried = shifted ? this.against(had!.colliders) : null;
      if (had) this.removeHouse(had);
      const planes = new Map<number, number>();
      const colliders = buildTownColliders(this.world, b, planes);
      for (const c of colliders) {
        this.houseOf.set(c.handle, i);
        c.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      }
      for (const [k, v] of planes) this.planeOf.set(k, v);
      this.built.set(i, { rev: b.rev, from: b, colliders, shift: b.shift ? { x: b.shift.x, z: b.shift.z } : null });
      if (carried) {
        // And what its walls and roof swept over in moving (inside it now and not before, or
        // the other way) or now run into: pushed ahead of them.
        const before = { ...b, shift: had!.shift };
        const r = Math.hypot(b.width, b.depth) / 2 + Math.hypot(dx, dz) + 1;
        for (const h of this.bodies) {
          const t = h.body.translation();
          if (Math.hypot(t.x - b.x, t.z - b.z) > r + Math.hypot(...h.dims) / 2) continue;
          if (insideLocal(b, toLocal(b, t)) !== insideLocal(before, toLocal(before, t))) carried.add(h);
        }
        for (const c of colliders)
          this.world.intersectionsWithShape(c.translation(), c.rotation(), c.shape, (o) => {
            const h = this.byCollider.get(o.handle);
            if (h) carried.add(h);
            return true;
          });
        for (const h of carried) {
          if (h.hinge) continue; // its root plate stays; the house's contacts push its crown
          const t = h.body.translation();
          h.body.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, true);
          h.pose = undefined;
          // (A sleeping one stays asleep on what moved with it; the pose pass doesn't reread it.)
          h.p.pos.x = t.x + dx;
          h.p.pos.z = t.z + dz;
        }
      }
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
  private readonly want = new Set<number>();
  private readonly order: number[] = [];
  private readonly wantedAt = new Map<number, number>();

  private removeHouse(built: BuiltHouse): void {
    for (const c of built.colliders) {
      this.houseOf.delete(c.handle);
      this.planeOf.delete(c.handle);
      this.world.removeCollider(c, false);
    }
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
    if (!this.bodies.length) return;
    let t0 = performance.now();
    this.updateHouses();
    this.ms.houses += performance.now() - t0;
    t0 = performance.now();
    const checkSleepers = this.stepCount++ % HEAVY.wakeEvery === 0;
    for (const h of this.bodies) {
      const body = h.body;
      const asleep = body.isSleeping();
      if (asleep && !checkSleepers) {
        h.v = STILL;
        h.av = STILL;
        continue;
      }
      body.resetForces(false);
      body.resetTorques(false);
      const com = body.worldCom();
      const pose = h.pose;
      const tr = pose?.t ?? body.translation();
      const r = pose?.r ?? body.rotation();
      const q: [number, number, number, number] = [r.x, r.y, r.z, r.w];
      // Velocities read once per step (each read allocates through Rapier's JS glue) and reused
      // below and in the CCD pass; nothing changes them before world.step (Spec 18 profiling).
      const v = asleep ? STILL : (pose?.v ?? body.linvel());
      const av = asleep ? STILL : body.angvel();
      // A storage piece hit hard (its velocity jumped by more than openSpeed since last step)
      // spills its goods: lighter from now on (Spec 14 v1.4).
      if (h.p.goods && !asleep && h.v && h.v !== STILL && Math.hypot(v.x - h.v.x, v.y - h.v.y, v.z - h.v.z) > CONTENTS.box.openSpeed) {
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
      if (!h.wind || asleep || (this.stepCount + h.k) % 2 === 0) h.wind = windAt(com, s, terrain);
      const w = h.wind;
      if (asleep && Math.hypot(w.x, w.y, w.z) < 0.5) continue;
      const { force: F, torque: Tq } = rigidAero({ t: tr, q, com, v, w: av }, h.plates, () => w, w, this.forces);
      // Could the wind lift it or push it past friction? (A hinged tree: could the wind's moment
      // about the hinge beat its weight's?)
      const Wt = h.mass * GRAVITY;
      // A hinged tree at rest leans on what holds it (a house, the ground under its crown): those
      // supports hold it in the wind it came to rest in. It wakes when the wind's moment beyond
      // its weight's grows by HEAVY.hingeWake over that (or a house it touches is rebuilt).
      const excess = h.hinge ? hingeExcess(h.hinge, com, F, Tq, Wt) : 0;
      const holds = h.hinge
        ? excess <= 0 || (h.restExcess !== undefined && excess <= h.restExcess * (1 + HEAVY.hingeWake))
        : F.y < Wt && Math.hypot(F.x, F.z) < HEAVY.friction * (Wt - F.y);
      if (asleep) {
        if (holds) continue;
      } else {
        // Still for a moment, and the wind can't move it: put it to sleep (the wind would keep
        // nudging it awake otherwise; the detail zone's rubble rule).
        if (Math.hypot(v.x, v.y, v.z) < DETAIL.rubbleSpeed && Math.hypot(av.x, av.y, av.z) < DETAIL.rubbleSpin) {
          h.stillSince ??= this.time;
          if ((holds || h.hinge) && this.time - h.stillSince >= DETAIL.rubbleAfterS) {
            if (h.hinge) h.restExcess = Math.max(excess, 0);
            body.sleep();
            continue;
          }
        } else h.stillSince = null;
      }
      body.addForce(F, asleep);
      body.addTorque(Tq, asleep);
    }
    this.ms.aero += performance.now() - t0;
    t0 = performance.now();
    // New bodies: the surfaces of their own house they overlap where they were made, before
    // they move (Spec 04 v2.8: found after the first step, a fast piece had already slid into
    // a standing neighbor, and it then passed that neighbor too).
    for (const h of this.bodies) if (!h.ignore) h.ignore = this.overlapsOwn(h, null);
    // Soft CCD reaches past how far each body can move this step, spin included (Spec 10
    // v0.13, as the detail zone's loose bodies): fast thin sheets would end a step inside a wall.
    const dt = this.world.timestep;
    for (const h of this.bodies) {
      if (h.body.isSleeping()) continue;
      // As read in the aero pass (a body woken there was asleep: zero velocity).
      const v = h.v ?? h.body.linvel();
      const w = h.av ?? h.body.angvel();
      const radius = Math.hypot(h.dims[0], h.dims[1], h.dims[2]) / 2;
      const reach = (Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z) * radius) * dt * HEAVY.ccdMargin;
      h.body.setSoftCcdPrediction(Math.max(HEAVY.softCcd, reach));
      // Moving more than half its thickness a step: full (time-of-impact) CCD, or a thin sheet
      // landing hard ends the step sunk into the ground.
      // (Not while it still overlaps a surface of its own house it is tearing away from: Rapier's
      // CCD doesn't consult the contact filter, so it would stop the piece there.)
      const clear = this.time - h.bornAt >= HEAVY.separationS || h.ignore!.size === 0;
      // (Not a tree: its stem and crown span metres, more than any step's travel, and soft CCD
      // stops it; full CCD's sweeps of its large hull cost 8% of the heavy step. Spec 15 v1.3.)
      const fast = !h.p.tree && clear && Math.hypot(v.x, v.y, v.z) * dt > h.dims[2] / 2;
      if (fast !== h.ccd) {
        h.body.enableCcd(fast);
        h.ccd = fast;
      }
    }
    this.world.step(this.events, this.hooks);
    // Young bodies: which of their own house's surfaces they still overlap while moving away
    // from them. Once clear of a surface, or coming back toward it, it stops them again.
    for (const h of this.bodies) {
      if (h.ignore!.size === 0) continue;
      if (this.time - h.bornAt >= HEAVY.separationS) {
        h.ignore!.clear();
        continue;
      }
      h.ignore = this.overlapsOwn(h, h.ignore);
    }
    this.drainHits();
    this.touching();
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
        // Not one the wind of a swept slab still has (it would be out of the sweep's reach).
        if (this.sweeps.length && this.inSweep(h)) continue;
        if (h.asleepSince !== null) ranked.push([h.asleepSince - 1e9, h]);
        else if (h.p.pos.y < HEAVY.creepY) {
          const v = Math.hypot(h.p.vel.x, h.p.vel.y, h.p.vel.z);
          if (v < HEAVY.creepSpeed) ranked.push([v, h]);
        }
      }
      ranked.sort((a, b) => a[0] - b[0] || a[1].p.id - b[1].p.id);
      for (let k = 0; k < Math.min(over, ranked.length); k++) capped.add(ranked[k]![1]);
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
        const r = body.rotation();
        let floor = this.floorAt(t);
        if (this.keepAbove(h, t, r, floor)) {
          t = body.translation();
          floor = this.floorAt(t);
        }
        let v = body.linvel();
        if (this.snag(h, terrain, t, r, floor, v)) {
          t = body.translation();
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
      p.resting = asleep;
      if (asleep) {
        h.asleepSince ??= time;
        p.restedAt = Math.min(p.restedAt, time);
      } else {
        h.asleepSince = null;
        p.restedAt = Infinity;
      }
      const t = p.pos;
      const gone = Math.abs(t.x) > GROUND_HALF - 50 || Math.abs(t.z) > GROUND_HALF - 50 || t.y < -5 || ![t.x, t.y, t.z].every(Number.isFinite);
      const dx = t.x - s.center.x;
      const dz = t.z - s.center.z;
      const behind = sv > 0 && dx * s.velocity.x + dz * s.velocity.z < 0 && Math.hypot(dx, dz) > HEAVY.retireRmax * s.rMax;
      const settled = h.asleepSince !== null && time - h.asleepSince >= HEAVY.retireAfterS;
      const left = s.vMax <= 0 || Math.hypot(dx, dz) > range || (settled && behind);
      if (gone || (asleep && left) || capped.has(h)) {
        // Retired: the debris field keeps it where it lies (or drops a lost one).
        this.remove(h);
        p.rigid = false;
        p.resting = true;
        p.grounded = true;
        p.vel = { x: 0, y: 0, z: 0 };
        p.restedAt = time;
        p.settleNow = true;
        if (gone) p.hidden = true;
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
    const sink = floor - this.lowest(h, t, r);
    if (sink <= HEAVY.sinkTolerance) return false;
    h.body.setTranslation({ x: t.x, y: t.y + sink, z: t.z }, true);
    const v = h.body.linvel();
    if (v.y < 0) h.body.setLinvel({ x: v.x, y: 0, z: v.z }, true);
    return true;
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
    // Sliding on the ground (slabs are smooth concrete): the distance since its last pose.
    if (floor > 0 || low > HEAVY.snagGap) return false;
    const dx = t.x - h.p.pos.x;
    const dz = t.z - h.p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return false;
    h.slid += d;
    const lambda = tableAt(DEBRIS.snagDistance, terrain, t.x, t.z);
    if (h.slid < -lambda * Math.log(h.snagU)) return false;
    // Caught: stopped dead against it, where it reached it.
    const over = h.slid + lambda * Math.log(h.snagU);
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
  private floorAt(t: Vec3): number {
    for (const b of this.near(t.x, t.z)) if (overSlab(b, t)) return IMPACT.slabTop;
    return 0;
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
    const built = h.source >= 0 ? this.built.get(h.source) : undefined;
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
      for (const [mine, other] of [[e.collider1(), e.collider2()], [e.collider2(), e.collider1()]] as const) {
        const h = this.byCollider.get(mine);
        if (!h) continue;
        const plane = this.planeOf.get(other);
        const house = this.houseOf.get(other);
        if (plane === undefined || house === undefined) continue;
        if (house === h.source && this.time - h.bornAt < HEAVY.separationS && h.ignore?.has(other)) continue;
        const col = this.world.getCollider(other);
        if (!col) continue;
        // Held against it (Spec 10 v0.18): only the arrival is an impact.
        if (h.touch) {
          const last = h.touch.get(house * 64 + plane);
          if (last !== undefined && this.time - last <= IMPACT.episodeGap + 1e-9) continue;
          h.touch.set(house * 64 + plane, this.time);
        } else if (!arrives(h.p, house, plane, this.time)) continue;
        const t = h.body.translation();
        const part = h.parts?.get(mine);
        const d = [...(part?.dims ?? h.dims)].sort((a, b) => b - a) as [number, number, number];
        this.hits.push({
          house,
          plane,
          point: { x: t.x, y: t.y, z: t.z },
          mass: h.mass,
          vn: (e.totalForceMagnitude() * dt) / Math.max(h.mass, 1e-6),
          dims: d,
          family: part?.family ?? (d[2] < 0.3 ? "sheet" : "compact"),
          label: h.p.def.label,
        });
      }
    });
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
    for (const h of this.bodies) h.pose = undefined;
  }

  dispose(): void {
    this.world.free();
    this.events.free();
  }
}
