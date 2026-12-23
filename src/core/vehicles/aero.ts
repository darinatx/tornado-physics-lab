/**
 * The wind on a vehicle (Spec 23): forces and the load left on each wheel by the wind's angle to its nose,
 * whether it holds, and the force and moment on one that moves. Vehicle axes: x forward, y up, z to its
 * right; the origin is the middle of its box, on whose underside its wheels stand.
 */
import { AIR_DENSITY, GRAVITY } from "../../config/atmosphere";
import { VEHICLES, VEHICLE_MOTION } from "../../config/vehicles";
import type { VehicleDef, VehicleKind } from "../../config/vehicles";
import type { Vec3 } from "../math/vec";
import type { BodyPlate } from "../structure/aero";

/** Forces per Pa (m²) for a wind (u forward, v to the right; m/s, only its direction counts). */
export interface VehicleLoad {
  /** Forward, up, right. */
  x: number;
  y: number;
  z: number;
  /** Load the pitching takes off each wheel of the end the wind comes from (m²), and that end: 1 front, −1 rear. */
  pitch: number;
  end: 1 | -1;
}

const RAD = Math.PI / 180;

export function vehicleLoad(d: VehicleDef, u: number, v: number, out: VehicleLoad = { x: 0, y: 0, z: 0, pitch: 0, end: 1 }): VehicleLoad {
  const U = Math.hypot(u, v);
  if (U < 1e-9) {
    out.x = out.y = out.z = out.pitch = 0;
    return out;
  }
  // The wind blows from the nose where u < 0: β is 0 there, 180° from behind.
  const c = u / U;
  const s = v / U;
  const s2 = s * s;
  const [a, b, e] = d.lift;
  out.x = d.axial * d.frontArea * c;
  out.z = d.side * d.sideArea * s;
  out.y = d.length * d.width * (a + b * s2 + e * 4 * s2 * c * c);
  const beta = Math.atan2(Math.abs(s), -c) / RAD;
  const near = (at: number) => Math.exp(-0.5 * ((beta - at) / VEHICLE_MOTION.pitchWidth) ** 2);
  const [front, rear] = d.pitch;
  out.end = c < 0 ? 1 : -1;
  out.pitch = front * near(50) + rear * near(140);
  return out;
}

const scratch: VehicleLoad = { x: 0, y: 0, z: 0, pitch: 0, end: 1 };

/** Velocity pressure (Pa) at which this wind's direction does each of three things to a parked vehicle:
 *  takes the load off its first wheel, off both wheels of a side, or slides it. `grip`: its own, over the mean;
 *  `soft`: it stands on a lawn. */
export function vehicleLimits(d: VehicleDef, u: number, v: number, mass = d.mass, grip = 1, soft = false): { wheel: number; over: number; slide: number } {
  const L = vehicleLoad(d, u, v, scratch);
  const W = mass * GRAVITY;
  const roll = (Math.abs(L.z) * d.sideY) / (2 * d.track);
  const pitch = (Math.abs(L.x) * d.sideY) / (2 * d.wheelbase) + L.pitch;
  const wheel = W / 4 / (L.y / 4 + roll + pitch);
  const over = W / 2 / (L.y / 2 + 2 * roll);
  // The tires' friction ellipse: (Fx/μx)² + (Fz/μz)² = (W − lift)².
  const mx = VEHICLE_MOTION.friction * grip * VEHICLE_MOTION.lockedShare;
  const mz = soft ? VEHICLE_MOTION.soil : VEHICLE_MOTION.friction * grip;
  const slide = W / (Math.hypot(L.x / mx, L.z / mz) + L.y);
  return { wheel, over, slide };
}

/** The speed (m/s) a velocity pressure stands for. */
export const speedOf = (q: number): number => Math.sqrt((2 * q) / AIR_DENSITY);

/** Does a parked vehicle stand in this wind (m/s, its own axes)? */
export function vehicleHolds(d: VehicleDef, u: number, v: number, grip = 1, soft = false): boolean {
  const q = 0.5 * AIR_DENSITY * (u * u + v * v);
  const { wheel, slide } = vehicleLimits(d, u, v, d.mass, grip, soft);
  return q < Math.min(wheel, slide);
}

/** A vehicle on its wheels that this wind (m/s, its own axes) slides: how fast it gains speed the way it is
 *  pushed (m/s²; under 0: its tires slow it), and that way (`out`: forward, right). */
export function vehicleSlide(d: VehicleDef, u: number, v: number, grip: number, soft: boolean, out: { x: number; z: number }): number {
  const L = vehicleLoad(d, u, v, scratch);
  const q = 0.5 * AIR_DENSITY * (u * u + v * v);
  const H = Math.max(Math.hypot(L.x, L.z), 1e-9);
  out.x = L.x / H;
  out.z = L.z / H;
  const mx = VEHICLE_MOTION.friction * grip * VEHICLE_MOTION.lockedShare;
  const mz = soft ? VEHICLE_MOTION.soil : VEHICLE_MOTION.friction * grip;
  return (q * H - (d.mass * GRAVITY - q * L.y) / Math.hypot(out.x / mx, out.z / mz)) / d.mass;
}

/** The lowest wind (m/s), from any side, that moves each kind (one with less grip than the mean: times the
 *  root of its share, which is never too high). */
export const VEHICLE_SCREEN: Readonly<Record<VehicleKind, number>> = Object.fromEntries(
  (Object.keys(VEHICLES) as VehicleKind[]).map((k) => {
    let q = Infinity;
    for (let b = 0; b <= 180; b++) {
      const { wheel, slide } = vehicleLimits(VEHICLES[k], -Math.cos(b * RAD), Math.sin(b * RAD));
      q = Math.min(q, wheel, slide);
    }
    return [k, speedOf(q)];
  }),
) as Record<VehicleKind, number>;

/** One moving vehicle's plates (its box's top, sides and ends), for the wind off its wheels. */
export function vehiclePlates(d: VehicleDef): BodyPlate[] {
  const X = { x: 1, y: 0, z: 0 };
  const Y = { x: 0, y: 1, z: 0 };
  const Z = { x: 0, y: 0, z: 1 };
  const O = { x: 0, y: 0, z: 0 };
  return [
    { id: 0, pos: O, n: Y, area: d.length * d.width, ext: { a: X, b: Z, la: d.length, lb: d.width } },
    { id: 1, pos: O, n: Z, area: d.sideArea, ext: { a: X, b: Y, la: d.length, lb: d.height } },
    { id: 2, pos: O, n: X, area: d.frontArea, ext: { a: Z, b: Y, la: d.width, lb: d.height } },
  ];
}

/** How much of the on-wheels loads a moving vehicle still feels: 1 upright on the ground, 0 on its side,
 *  or once its underside is `groundEffect` heights up. `up`: its up axis' height; `gap`: its underside's (m). */
export function onWheels(d: VehicleDef, up: number, gap: number): number {
  const [a, b] = VEHICLE_MOTION.upright;
  const t = Math.min(1, Math.max(0, (up - a) / (b - a)));
  return t * t * (3 - 2 * t) * Math.min(1, Math.max(0, 1 - gap / (VEHICLE_MOTION.groundEffect * d.height)));
}

/** On-wheels force and moment about the center of mass (vehicle axes; N, N·m) in a relative wind (m/s). */
export function wheelsForce(d: VehicleDef, rel: Vec3): { force: Vec3; torque: Vec3 } {
  const L = vehicleLoad(d, rel.x, rel.z, scratch);
  const q = 0.5 * AIR_DENSITY * (rel.x * rel.x + rel.z * rel.z);
  const force = { x: q * L.x, y: q * L.y, z: q * L.z };
  // Side and axial force act at the side's middle, above or below the center of mass; the pitching lifts the
  // end the wind comes from (about +z it lifts the front).
  const arm = d.sideY - d.comY;
  return { force, torque: { x: arm * force.z, y: 0, z: -arm * force.x + L.end * 2 * d.wheelbase * q * L.pitch } };
}
