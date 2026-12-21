/**
 * Spec 11 v2.3: the storm's winds aloft, which carry lofted debris (Spec 04 v3.0). Pure functions
 * of the storm's state at one moment (`AloftStorm`, built by the sim each aloft step); no grid,
 * since only lofted pieces read them. World frame (m, x east, z south, y up), ground-relative.
 */
import { STORM_ALOFT as A } from "../../config/storm";
import type { Vec3 } from "../math/vec";
import type { EchoGrid } from "./surface";
import { verticalShape } from "../wind/windField";

/** The storm and its tornado as the winds aloft need them, at one moment. */
export interface AloftStorm {
  /** The storm frame: the low-level mesocyclone (world m) and the world → storm rotation's cos and
   *  sin (storm east = c·dx + s·dz, north = s·dx − c·dz; `worldToStormKm`). */
  mx: number;
  mz: number;
  c: number;
  s: number;
  /** The storm's ground velocity (world, m/s) and its speed over the reference motion's. */
  vx: number;
  vz: number;
  k: number;
  /** The mesocyclone's tangential speed (m/s): the reference × the life cycle's spin. */
  meso: number;
  /** The updraft: peak (m/s), radius (m), its base centre (storm frame m, east and north) and tilt
   *  (m east and north per m of height above the cloud base). */
  wu: number;
  ru: number;
  ue: number;
  un: number;
  te: number;
  tn: number;
  /** Cloud base (m). */
  zb: number;
  /** The tornado: centre (world m), ground velocity (m/s), R_max (m), its core updraft's peak at
   *  the cloud base (m/s) and its one-/two-cell blend (Spec 01). */
  tx: number;
  tz: number;
  tvx: number;
  tvz: number;
  rMax: number;
  wCore: number;
  b: number;
  /** The storm's low-level echo (the cold pool's grid), for the rain (Spec 04 v3.3); none: no
   *  rain. */
  rain?: EchoGrid;
}

const H = A.hodograph;

/** The environment wind at height z (m): storm-frame axes (east, north), ground-relative, at the
 *  reference motion (scale by `k`). Linear between keys, held beyond them. */
export function hodographAt(z: number): [number, number] {
  if (z <= H[0]![0]) return [H[0]![1], H[0]![2]];
  for (let i = 1; i < H.length; i++) {
    const b = H[i]!;
    if (z <= b[0]) {
      const a = H[i - 1]!;
      const t = (z - a[0]) / (b[0] - a[0]);
      return [a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
    }
  }
  const l = H[H.length - 1]!;
  return [l[1], l[2]];
}

/** Air density at height z (m), kg/m³. */
export function airDensity(z: number): number {
  return A.rho0 * Math.exp(-z / A.scaleHeight);
}

/** Reference storm motion (storm frame, m/s): the hodograph's mean (STORM_MOTION, Spec 11). */
const M_E = 12;
const M_N = 6;
/** Beyond this many R_max the tornado's column and core updraft are below 1e-6 of their peak. */
const COLUMN_REACH = 8;

/**
 * The wind aloft at world (x, y, z), y up, into `out` (returned): ground-relative (m/s). Spec 11
 * v2.3: U = (1 − g)·[V_storm + (1 − f_u)(U_env − V_storm) + f_u·tilt·w_s + U_meso] + g·V_tornado,
 * w = w_s + the tornado's core updraft fading above the cloud base.
 */
export function windAloft(S: AloftStorm, x: number, y: number, z: number, out: Vec3): Vec3 {
  const dzb = Math.max(y - S.zb, 0);
  // storm frame (m): the point from the mesocyclone, and the updraft's axis at this height
  const dx = x - S.mx;
  const dz = z - S.mz;
  const pe = S.c * dx + S.s * dz;
  const pn = S.s * dx - S.c * dz;
  const re = pe - (S.ue + S.te * dzb);
  const rn = pn - (S.un + S.tn * dzb);
  const ru2 = re * re + rn * rn;
  const fu = Math.exp(-ru2 / (S.ru * S.ru));
  const ws = y > 0 && y < A.tropopause ? S.wu * fu * Math.sin((Math.PI * y) / A.tropopause) : 0;
  // storm-relative wind (storm frame): the environment's outside the updraft, the tilt's inside
  const [he, hn] = hodographAt(y);
  let ue = (1 - fu) * (he - M_E) * S.k + fu * S.te * ws;
  let un = (1 - fu) * (hn - M_N) * S.k + fu * S.tn * ws;
  // the mesocyclone, Rankine about the updraft's axis, cyclonic (counter-clockwise from above)
  if (y >= A.mesoBottom && y <= A.mesoTop && S.meso > 0 && ru2 > 0) {
    const r = Math.sqrt(ru2);
    const v = r < A.mesoR ? (S.meso * r) / A.mesoR : (S.meso * A.mesoR) / r;
    ue += (-rn / r) * v;
    un += (re / r) * v;
  }
  // back to the world's axes, ground-relative
  let ux = S.vx + S.c * ue + S.s * un;
  let uz = S.vz + S.s * ue - S.c * un;
  let w = ws;
  // the tornado's column: its core updraft continues above the cloud base, fading into the
  // storm's, and the air in it moves with the tornado
  const tx = x - S.tx;
  const tz = z - S.tz;
  const r2 = tx * tx + tz * tz;
  const R = Math.max(S.rMax, 1e-6);
  if (r2 < COLUMN_REACH * COLUMN_REACH * R * R) {
    const fade = Math.exp(-dzb / A.coreFade);
    w += S.wCore * verticalShape(Math.sqrt(r2) / R, S.b) * fade;
    const g = Math.exp(-r2 / (4 * R * R)) * fade;
    ux = (1 - g) * ux + g * S.tvx;
    uz = (1 - g) * uz + g * S.tvz;
  }
  out.x = ux;
  out.y = w;
  out.z = uz;
  return out;
}
