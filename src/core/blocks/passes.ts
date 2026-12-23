/**
 * Winds put through one typed building (Spec 22), for its calibration and tests: a steady ramp,
 * and a translating tornado's passage, as Spec 03's for houses.
 */
import { DAMAGE_STEP_INTERVAL } from "../../config/buildings";
import { REPORT } from "../../config/report";
import { SIM_DEFAULTS } from "../../config/sim";
import { MS_PER_MPH } from "../../config/units";
import type { Terrain } from "../terrain/roughness";
import { mphToMs } from "../wind/efScale";
import { pressureAt } from "../wind/pressure";
import type { TornadoState } from "../wind/types";
import { windAt } from "../wind/windField";
import { rateBuilding, updateBlockBuilding } from "./damage";
import type { BlockBuilding, BlockFailure } from "./types";
import { DAMAGE_INDICATORS } from "../../config/damageIndicators";

/** The same wind (m/s) at every sample of a building. */
export function uniformWind(b: BlockBuilding, speed: number, dirRad: number, out = new Float64Array(b.samples.length)): Float64Array {
  for (let i = 0; i < out.length; i += 3) {
    out[i] = speed * Math.cos(dirRad);
    out[i + 1] = 0;
    out[i + 2] = speed * Math.sin(dirRad);
  }
  return out;
}

/** The storm's wind at every sample. */
export function sampleWinds(b: BlockBuilding, s: TornadoState, terrain: Terrain, out: Float64Array): Float64Array {
  const p = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < b.samples.length; i += 3) {
    p.x = b.samples[i]!;
    p.y = b.samples[i + 1]!;
    p.z = b.samples[i + 2]!;
    const w = windAt(p, s, terrain);
    out[i] = w.x;
    out[i + 1] = w.y;
    out[i + 2] = w.z;
  }
  return out;
}

/** Steady wind raised 1 mph at a time: the speed (mph) at which each DOD is first reached. */
export function blockRamp(b: BlockBuilding, dirRad: number, fromMph = 30, toMph = 280, onFail?: (r: BlockFailure) => void): number[] {
  const rows = DAMAGE_INDICATORS[b.di].rows.length;
  const first = new Array<number>(rows + 1).fill(Infinity);
  first[0] = fromMph;
  const w = new Float64Array(b.samples.length);
  for (let mph = fromMph; mph <= toMph; mph++) {
    updateBlockBuilding(b, uniformWind(b, mphToMs(mph), dirRad, w), 0, 10, mph, onFail);
    for (let d = 1; d <= b.dod; d++) if (first[d] === Infinity) first[d] = mph;
    if (b.dod >= rows) break;
  }
  return first;
}

export interface BlockPass {
  /** Per DOD, the 10 m open-terrain peak (mph) over the building when it first reached it. */
  first: number[];
  /** The peak over the pass (mph), for censoring. */
  peak10Mph: number;
}

/** A tornado passing `lateralOffset` m to one side of the building (its first block), over `terrain`. DOD speeds are
 *  the 10 m open-terrain wind, the largest over its samples: the EF scale's basis. `stride`: damage
 *  steps taken as one (calibration's speed-up; 1 = the sim's own rate). */
export function blockTornadoPass(building: BlockBuilding | readonly BlockBuilding[], s: TornadoState, terrain: Terrain, lateralOffset: number, stride = 1): BlockPass {
  const all = "type" in building ? [building] : building;
  const b = all[0]!;
  const rows = DAMAGE_INDICATORS[b.di].rows.length;
  const first = new Array<number>(rows + 1).fill(Infinity);
  const speed = Math.hypot(s.velocity.x, s.velocity.z);
  const dir = { x: s.velocity.x / speed, z: s.velocity.z / speed };
  const cx = b.x + dir.z * lateralOffset;
  const cz = b.z - dir.x * lateralOffset;
  const dt = SIM_DEFAULTS.dt * DAMAGE_STEP_INTERVAL * stride;
  const span = 8 * s.rMax;
  const w = all.map((k) => new Float64Array(k.samples.length));
  const p10 = { x: 0, y: REPORT.height, z: 0 };
  let peak = 0;
  for (let t = 0, x = -span; x <= span; t += dt, x += speed * dt) {
    const st: TornadoState = { ...s, center: { x: cx + dir.x * x, z: cz + dir.z * x } };
    for (const k of all)
      for (let i = 0; i < k.samples.length; i += 3) {
        p10.x = k.samples[i]!;
        p10.z = k.samples[i + 2]!;
        const o = windAt(p10, st, "open");
        peak = Math.max(peak, Math.hypot(o.x, o.z) / MS_PER_MPH);
      }
    all.forEach((k, n) => updateBlockBuilding(k, sampleWinds(k, st, terrain, w[n]!), pressureAt(k.x, k.z, st), dt, t));
    if (all.length > 1) rateBuilding(all);
    for (let d = 1; d <= b.dod; d++) if (first[d] === Infinity) first[d] = peak;
    if (b.dod >= rows) break;
  }
  return { first, peak10Mph: peak };
}
