/**
 * The heavy-debris engine's own copy of the parked vehicles (Spec 23): which the wind moves, which are near
 * something that moves, and the bodies they become. `HeavyDebris` steps the bodies.
 */
import { grown } from "../core/math/grow";
import RAPIER from "./rapier";
import { AIR_DENSITY, GRAVITY } from "../config/atmosphere";
import { DAMAGE_RANGE_RMAX } from "../config/buildings";
import { HEAVY } from "../config/debris";
import { TREES } from "../config/trees";
import { MS_PER_MPH } from "../config/units";
import { BUMPER_LOW, VEHICLES, VEHICLE_MOTION } from "../config/vehicles";
import type { VehicleDef } from "../config/vehicles";
import type { Vec3 } from "../core/math/vec";
import { hotZoneWorld } from "../core/storm/surfaceSample";
import { rigidAero } from "../core/structure/aero";
import type { BodyPlate, RigidState } from "../core/structure/aero";
import { qrot } from "../core/structure/framing";
import type { Terrain } from "../core/terrain/roughness";
import { onWheels, VEHICLE_SCREEN, vehicleHolds, vehicleLimits, vehiclePlates, vehicleSlide, wheelsForce } from "../core/vehicles/aero";
import { WindRateBound } from "../core/wind/rateBound";
import type { TornadoState } from "../core/wind/types";
import { windAt } from "../core/wind/windField";
import { parkedY, vehicleQ } from "./vehicles";
import type { VehicleSpec } from "./vehicles";

type Q = [number, number, number, number];
const M = VEHICLE_MOTION;
const CELL = 8;
const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);
const O = Object.freeze({ x: 0, y: 0, z: 0 });

/** A vehicle's reach on plan from its middle (m). */
const reachOf = (d: VehicleDef) => Math.hypot(d.length, d.width) / 2;
const CAR = Math.max(...(["sedan", "suv", "pickup", "van"] as const).map((k) => reachOf(VEHICLES[k])));

/** No wind under this moves it (m/s). */
const screenOf = (s: VehicleSpec) => VEHICLE_SCREEN[s.kind] * Math.sqrt(Math.min(1, s.grip));

const plates = new Map<VehicleDef, BodyPlate[]>();
/** Its box's faces, for the wind off its wheels. */
export function platesOf(d: VehicleDef): BodyPlate[] {
  let p = plates.get(d);
  if (!p) plates.set(d, (p = vehiclePlates(d)));
  return p;
}

/** The wind's force and its torque about the center of mass on a vehicle that is a body (world axes). `forces`
 *  is scratch. */
export function vehicleAero(s: RigidState, d: VehicleDef, wind: Vec3, forces: Vec3[]): { force: Vec3; torque: Vec3 } {
  const up = 1 - 2 * (s.q[0] * s.q[0] + s.q[2] * s.q[2]);
  const k = onWheels(d, up, s.t.y - (d.height / 2) * Math.abs(up));
  const F = { x: 0, y: 0, z: 0 };
  const T = { x: 0, y: 0, z: 0 };
  if (k > 0) {
    const inv: Q = [-s.q[0], -s.q[1], -s.q[2], s.q[3]];
    const w = wheelsForce(d, qrot(inv, { x: wind.x - s.v.x, y: wind.y - s.v.y, z: wind.z - s.v.z }));
    const f = qrot(s.q, w.force);
    const t = qrot(s.q, w.torque);
    F.x = k * f.x;
    F.y = k * f.y;
    F.z = k * f.z;
    T.x = k * t.x;
    T.y = k * t.y;
    T.z = k * t.z;
  }
  if (k < 1) {
    const b = rigidAero(s, platesOf(d), () => wind, wind, forces);
    F.x += (1 - k) * b.force.x;
    F.y += (1 - k) * b.force.y;
    F.z += (1 - k) * b.force.z;
    T.x += (1 - k) * b.torque.x;
    T.y += (1 - k) * b.torque.y;
    T.z += (1 - k) * b.torque.z;
  }
  return { force: F, torque: T };
}

const boxes = new Map<VehicleDef, { c: Vec3; h: Vec3 }[]>();
/** Its solid boxes (middle and half size, from its middle): the body from the bumpers' height up, and below that what
 *  stands between the outer edges of its tires (Spec 23 v1.3): bumpers reach over a curb or a slab's edge. */
export function boxesOf(d: VehicleDef): { c: Vec3; h: Vec3 }[] {
  let b = boxes.get(d);
  if (b) return b;
  const { length: L, height: H, width: W, overhang: [front, rear] } = d;
  const u = BUMPER_LOW;
  b = front || rear
    ? [
        { c: { x: 0, y: u / 2, z: 0 }, h: { x: L / 2, y: (H - u) / 2, z: W / 2 } },
        { c: { x: (rear - front) / 2, y: (u - H) / 2, z: 0 }, h: { x: (L - front - rear) / 2, y: u / 2, z: W / 2 } },
      ]
    : [{ c: O, h: { x: L / 2, y: H / 2, z: W / 2 } }];
  boxes.set(d, b);
  return b;
}

/** Build a vehicle's body: its boxes, with its center of mass where the vehicle's is. */
export function buildVehicleBody(world: RAPIER.World, d: VehicleDef, pos: Vec3, q: Q): { body: RAPIER.RigidBody; colliders: RAPIER.Collider[] } {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }).setSoftCcdPrediction(HEAVY.softCcd));
  const { length: L, height: H, width: W, mass: m } = d;
  const colliders = boxesOf(d).map(({ c, h }, k) => {
    const desc = RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(c.x, c.y, c.z);
    // (All its mass by the first, about the vehicle's own center of mass.)
    if (k) desc.setDensity(0);
    else desc.setMassProperties(m, { x: -c.x, y: d.comY - H / 2 - c.y, z: 0 }, { x: (m / 12) * (H * H + W * W), y: (m / 12) * (L * L + W * W), z: (m / 12) * (L * L + H * H) }, { x: 0, y: 0, z: 0, w: 1 });
    return world.createCollider(
      desc
        .setFriction(M.bodyFriction)
        .setRestitution(HEAVY.restitution)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(HEAVY.hitWeights * m * GRAVITY),
      body,
    );
  });
  return { body, colliders };
}

/** A parked vehicle that is solid because something moves nearby: asleep until it is hit. */
export interface StandBy {
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  /** The step it is kept until. */
  until: number;
  /** It stood still when last looked at. */
  still?: boolean;
  /** The buildings whose parts it could be pushed into, by index (Spec 04 v3.16). */
  at: number[];
}

export class ParkedVehicles {
  readonly defs: readonly VehicleDef[];
  /** Where each stands. */
  readonly pos: Vec3[];
  readonly q: Q[];
  /** It is a body on its way: not here. */
  out: Uint8Array;
  /** It hasn't left its place yet. */
  home: Uint8Array;
  /** It came to rest on a lawn. */
  soft: Uint8Array;
  /** Those sliding their first few cm: how fast (m/s), and how far they have come (m). */
  readonly creeping = new Map<number, { v: number; far: number }>();
  readonly standBy = new Map<number, StandBy>();
  private screen: Float32Array;
  /** Where each is on plan and how far it reaches (m), side by side for the search. */
  private px: Float32Array;
  private pz: Float32Array;
  private reach: Float32Array;
  /** The highest any part of it can be, whichever way up it is (m). */
  private top: Float32Array;
  private readonly cells = new Map<number, number[]>();
  private due: Int32Array;
  private readonly bound = new WindRateBound(TREES.rateFloor);
  private n = 0;
  /** Vehicles looked at so far (the tests' and the profile's). */
  checks = 0;

  constructor(readonly specs: readonly VehicleSpec[]) {
    this.defs = specs.map((s) => VEHICLES[s.kind]);
    this.pos = specs.map((s) => ({ x: s.x, y: parkedY(s), z: s.z }));
    this.q = specs.map((s) => vehicleQ(s.yaw));
    this.out = new Uint8Array(specs.length);
    this.home = new Uint8Array(specs.length).fill(1);
    this.soft = new Uint8Array(specs.length);
    this.due = new Int32Array(specs.length);
    this.screen = new Float32Array(specs.map(screenOf));
    this.reach = new Float32Array(this.defs.map(reachOf));
    this.top = new Float32Array(specs.map((s) => s.y + VEHICLES[s.kind].height));
    this.px = new Float32Array(specs.map((s) => s.x));
    this.pz = new Float32Array(specs.map((s) => s.z));
    specs.forEach((_, i) => this.enter(i));
  }

  /** A tile's vehicles join (Spec 24), numbered on from those there are. These were made with a list of their own. */
  join(more: readonly VehicleSpec[]): void {
    const specs = this.specs as VehicleSpec[];
    const n = specs.length + more.length;
    this.out = grown(this.out, n);
    this.home = grown(this.home, n, 1);
    this.soft = grown(this.soft, n);
    this.due = grown(this.due, n);
    this.screen = grown(this.screen, n);
    this.reach = grown(this.reach, n);
    this.top = grown(this.top, n);
    this.px = grown(this.px, n);
    this.pz = grown(this.pz, n);
    for (const s of more) {
      const i = specs.length;
      const def = VEHICLES[s.kind];
      specs.push({ ...s, id: i });
      (this.defs as VehicleDef[]).push(def);
      this.pos.push({ x: s.x, y: parkedY(s), z: s.z });
      this.q.push(vehicleQ(s.yaw));
      this.screen[i] = screenOf(s);
      this.reach[i] = reachOf(def);
      this.top[i] = s.y + def.height;
      this.px[i] = s.x;
      this.pz[i] = s.z;
      this.enter(i);
    }
  }

  /** The cells it is listed in: its own, or, longer than a car, every one it reaches into. */
  private inCells(i: number, f: (k: number) => void): void {
    const more = Math.max(0, this.reach[i]! - CAR);
    const [x, z] = [this.px[i]!, this.pz[i]!];
    for (let a = Math.floor((x - more) / CELL); a <= Math.floor((x + more) / CELL); a++) for (let b = Math.floor((z - more) / CELL); b <= Math.floor((z + more) / CELL); b++) f(key(a, b));
  }
  private enter(i: number): void {
    this.inCells(i, (k) => {
      const l = this.cells.get(k);
      if (l) l.push(i);
      else this.cells.set(k, [i]);
    });
  }

  /** It is a body from now on. */
  leave(i: number): void {
    this.inCells(i, (k) => {
      const l = this.cells.get(k)!;
      l.splice(l.indexOf(i), 1);
    });
    this.creeping.delete(i);
    this.out[i] = 1;
    this.home[i] = 0;
  }
  /** It has come to rest and stands, or lies, here. */
  park(i: number, pos: Vec3, q: Q, soft: boolean): void {
    this.soft[i] = soft ? 1 : 0;
    this.pos[i] = { x: pos.x, y: pos.y, z: pos.z };
    this.q[i] = [q[0], q[1], q[2], q[3]];
    this.out[i] = 0;
    this.due[i] = 0;
    const up = this.up(i);
    // (Off its wheels the box's faces decide: any wind that could be enough is looked at.)
    this.screen[i] = up > M.upright[1] ? screenOf(this.specs[i]!) : 25;
    this.top[i] = up > M.upright[1] ? pos.y + this.defs[i]!.height : pos.y + this.reach[i]!;
    this.px[i] = pos.x;
    this.pz[i] = pos.z;
    this.enter(i);
  }
  private up(i: number): number {
    const q = this.q[i]!;
    return 1 - 2 * (q[0] * q[0] + q[2] * q[2]);
  }

  /** Parked vehicles whose box may come within `r` m of the way from (x, z) on by (sx, sz) on plan, and that
   *  reach up to `low` m. */
  near(x: number, z: number, sx: number, sz: number, r: number, low: number, f: (i: number) => void): void {
    const R = r + CAR;
    const s2 = sx * sx + sz * sz;
    for (let a = Math.floor((x + Math.min(sx, 0) - R) / CELL); a <= Math.floor((x + Math.max(sx, 0) + R) / CELL); a++)
      for (let b = Math.floor((z + Math.min(sz, 0) - R) / CELL); b <= Math.floor((z + Math.max(sz, 0) + R) / CELL); b++) {
        const l = this.cells.get(key(a, b));
        if (!l) continue;
        for (let k = 0; k < l.length; k++) {
          const i = l[k]!;
          if (this.top[i]! < low) continue;
          let dx = this.px[i]! - x;
          let dz = this.pz[i]! - z;
          if (s2 > 0) {
            const k = Math.min(1, Math.max(0, (dx * sx + dz * sz) / s2));
            dx -= k * sx;
            dz -= k * sz;
          }
          const d = r + this.reach[i]!;
          if (dx * dx + dz * dz < d * d) f(i);
        }
      }
  }

  /** The parked vehicles this wind moves: `move` those it sets off as bodies, with the wind on each and the speed
   *  they have, `creep` those it slides a few cm. `dt`: since the last look (s). */
  check(s: TornadoState, terrain: Terrain, time: number, dt: number, sheltered: (i: number, wind: Vec3) => boolean, move: (i: number, mph: number, vel: Vec3) => void, creep: (i: number, mph: number) => void): void {
    if (!(s.vMax > 0)) {
      for (const [i, c] of this.creeping)
        if (c.v) {
          c.v = 0;
          creep(i, 0);
        }
      return;
    }
    const n = this.n++;
    if (!this.bound.begin(s, terrain, time)) this.due.fill(0);
    const skip = this.bound.known;
    const range = DAMAGE_RANGE_RMAX * s.rMax;
    const hz = hotZoneWorld(s.storm);
    const forces: Vec3[] = [];
    const p = { x: 0, y: 0, z: 0 };
    const way = { x: 0, z: 0 };
    for (let i = 0; i < this.specs.length; i++) {
      if (this.out[i] || (skip && this.due[i]! > n)) continue;
      const at = this.pos[i]!;
      const far = (at.x - s.center.x) ** 2 + (at.z - s.center.z) ** 2 > range * range;
      if (far && !(hz && (at.x - hz.x) ** 2 + (at.z - hz.z) ** 2 <= hz.r * hz.r)) continue;
      this.checks++;
      const d = this.defs[i]!;
      p.x = at.x;
      p.y = d.windY;
      p.z = at.z;
      const w = windAt(p, s, terrain);
      const u = Math.hypot(w.x, w.z);
      const least = this.screen[i]!;
      const C = this.creeping.get(i);
      if (u < least) {
        // (Its tires stop it within cm.)
        if (C?.v) {
          C.v = 0;
          creep(i, 0);
        }
        if (skip) this.due[i] = n + this.bound.wait(at.x, at.z, least - u, M.maxSkip, far);
        continue;
      }
      const q = this.q[i]!;
      // (At rest again after a slide: what stands holds a little more than what slides.)
      if (!this.home[i]) {
        const k = 1 / Math.sqrt(1 + HEAVY.hingeWake);
        w.x *= k;
        w.y *= k;
        w.z *= k;
      }
      if (this.up(i) > M.upright[1]) {
        const l = qrot([-q[0], -q[1], -q[2], q[3]], w);
        const grip = this.specs[i]!.grip;
        const soft = this.soft[i]! > 0;
        if (!C?.v && vehicleHolds(d, l.x, l.z, grip, soft)) continue;
        // (Only where it was parked: elsewhere it may lie against something.)
        if (this.home[i] && 0.5 * AIR_DENSITY * u * u < vehicleLimits(d, l.x, l.z, d.mass, grip, soft).wheel) {
          if (sheltered(i, w)) continue;
          const c = C ?? this.creeping.set(i, { v: 0, far: 0 }).get(i)!;
          const a = vehicleSlide(d, l.x, l.z, grip, soft, way);
          c.v = Math.max(0, c.v + a * dt);
          c.far += c.v * dt;
          const to = qrot(q, { x: way.x, y: 0, z: way.z });
          at.x += to.x * c.v * dt;
          at.z += to.z * c.v * dt;
          if (c.far < M.creepM && c.v < M.creepSpeed) creep(i, u / MS_PER_MPH);
          else move(i, u / MS_PER_MPH, { x: to.x * c.v, y: 0, z: to.z * c.v });
          continue;
        }
      } else {
        const { force: F } = rigidAero({ t: at, q, com: at, v: O, w: O }, platesOf(d), () => w, w, forces);
        const W = d.mass * GRAVITY;
        if (F.y < W && Math.hypot(F.x, F.z) < M.bodyFriction * (W - F.y)) continue;
      }
      if (sheltered(i, w)) continue;
      move(i, u / MS_PER_MPH, O);
    }
  }
}
