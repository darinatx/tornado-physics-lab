/**
 * What a hit leaves on a vehicle (Spec 23 v1.2 §Dents and broken windows): how far a side or the roof is pushed
 * in, by the energy it took up, and which windows that breaks. For how it looks; its motion is the heavy engine's.
 */
import { GRAVITY } from "../../config/atmosphere";
import { VEHICLE_DAMAGE as D, VEHICLE_WINDOWS, VEHICLES } from "../../config/vehicles";
import type { VehicleKind } from "../../config/vehicles";
import type { Vec3 } from "../math/vec";

/** A vehicle's sides, by index: its nose is along +X, its right side +Z. */
export const SIDES = ["front", "rear", "left side", "right side", "roof"] as const;
export const ROOF = 4;

/** The side a push along `d` (the vehicle's frame) landed on; −1: from below. */
export function sideHit(d: Vec3): number {
  const [x, y, z] = [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)];
  if (y >= x && y >= z) return d.y < 0 ? ROOF : -1;
  if (x >= z) return d.x < 0 ? 0 : 1;
  return d.z > 0 ? 2 : 3;
}

/** How long a side is (m). */
export const sideLength = (kind: VehicleKind, side: number): number => (side < 2 ? VEHICLES[kind].width : VEHICLES[kind].length);

const roofStiffness = (kind: VehicleKind): number => (D.roofLoad * VEHICLES[kind].mass * GRAVITY) / D.roofAt;

/** How far in a side is (m) once it has taken `energy` more (J) over `width` (m), from `depth` before. */
export function pushedIn(kind: VehicleKind, side: number, depth: number, energy: number, width: number): number {
  const most = D.most[side]!;
  if (side === ROOF) return Math.min(most, Math.sqrt(depth * depth + (2 * energy) / roofStiffness(kind)));
  const e = D.a * depth + (D.b * depth * depth) / 2 + energy / width;
  return Math.min(most, (Math.sqrt(D.a * D.a + 2 * D.b * e) - D.a) / D.b);
}

/** A number in 0–1 of a vehicle's window's own. */
function own(id: number, window: number): number {
  let h = (Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(window + 0x3c6ef372, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** A vehicle's broken windows, a bit each: the windshield, the rear window, the right side's from the rear on, the
 *  left's. `dents`: how far in each side is; `at`: where along it, in shares of its length from its middle. */
export function brokenWindows(kind: VehicleKind, id: number, dents: readonly number[], at: readonly number[]): number {
  const [front, rear, side] = VEHICLE_WINDOWS[kind];
  let bits = 0;
  let n = 0;
  const look = (s: number, along: number): void => {
    const t = D.glass[0] + (D.glass[1] - D.glass[0]) * own(id, n);
    if (dents[s]! > (s < 2 ? D.ends : 1) * t + D.away * Math.abs(along - at[s]!) || dents[ROOF]! > D.roofGlass * t) bits |= 1 << n;
    n++;
  };
  if (front) look(0, at[0]!);
  if (rear) look(1, at[1]!);
  for (const s of [3, 2]) for (let k = 0; k < side; k++) look(s, (k + 0.5) / side - 0.5);
  return bits;
}

export const windowCount = (kind: VehicleKind): number => VEHICLE_WINDOWS[kind][0] + VEHICLE_WINDOWS[kind][1] + 2 * VEHICLE_WINDOWS[kind][2];
