/**
 * A tornado's path on the ground (Spec 24, Slice F): from its middle, direction and timing to its ends and back. As the storm steers it (Spec 11
 * v2.0): straight with the storm, and to the left and rear of it while the tornado ropes out. Lengths in m, x east, z south.
 */
import type { Vec2 } from "../math/vec";
import { driftDir, driftTotal, driftVelocity } from "./steering";
import type { SteerTiming } from "./steering";

export interface PathTiming extends SteerTiming {
  translationSpeed: number;
}

const DEG = Math.PI / 180;
/** The way a heading points: 0° east, 90° north. */
export function headingDir(deg: number): Vec2 {
  const a = deg * DEG;
  // Rotation about +Y by a maps +X to (cos a, -sin a).
  return { x: Math.cos(a), z: -Math.sin(a) };
}

/** How far the storm goes in the tornado's life (m). */
export const pathLength = (p: PathTiming): number => p.translationSpeed * (p.tUp + p.tMature + p.tRope);

/** From where it starts to where it goes out. */
export function pathSpan(deg: number, p: PathTiming): Vec2 {
  const d = headingDir(deg);
  const L = pathLength(p);
  const drift = driftTotal(p, d, p.translationSpeed);
  return { x: d.x * L + drift.x, z: d.z * L + drift.z };
}

/** The heading (0 to 360°) and length of the path whose end lies `v` from its start. */
export function pathBetween(v: Vec2, p: PathTiming): { heading: number; length: number } {
  // Along the motion and to its left: (L + f, l), turned by the heading.
  const east = { x: 1, z: 0 };
  const drift = driftTotal(p, east, p.translationSpeed);
  const [f, l] = [drift.x, -drift.z];
  const length = Math.sqrt(Math.max(0, v.x * v.x + v.z * v.z - l * l)) - f;
  const heading = (Math.atan2(-v.z, v.x) - Math.atan2(l, length + f)) / DEG;
  return { heading: ((heading % 360) + 360) % 360, length };
}

/** The time at full strength (s) that makes a path this long. */
export const matureFor = (length: number, p: PathTiming): number => length / p.translationSpeed - p.tUp - p.tRope;

/** Where the tornado is `t` s into its life, from its start. */
export function placeAt(t: number, deg: number, p: PathTiming): Vec2 {
  const d = headingDir(deg);
  const out = { x: d.x * p.translationSpeed * t, z: d.z * p.translationSpeed * t };
  const a = p.tUp + p.tMature;
  if (t <= a) return out;
  const u = driftDir(d);
  // (The drift's speed over time, in steps of 1/64 of the dying time.)
  const h = p.tRope / 64;
  let far = 0;
  for (let s = a; s < t - 1e-9; s += h) {
    const e = Math.min(h, t - s);
    const v = driftVelocity(s + e / 2, p, d, p.translationSpeed);
    far += (v.x * u.x + v.z * u.z) * e;
  }
  return { x: out.x + u.x * far, z: out.z + u.z * far };
}
