/**
 * The suction vortices' condensation tubes and dust whirls for the storm volume (Spec 06 v1.22,
 * REND-20): from the sim's vortices and the condensation rule, the inputs the tornado's density
 * function draws them from. Pure, so a test can check the shader gets exactly the physics.
 */
import { MULTI_VORTEX } from "../../config/wind";
import { funnelBottom, funnelRadius, subvortexCondenses, subvortexTubeRadius } from "../../core/wind/condensation";
import type { TornadoState } from "../../core/wind/types";
import { debrisTop, tipProfile, trailAngle, vortexDust } from "../funnelAir";

/** Heights per tube: the funnel's radius profile's (REND-29, `profileHeight`). */
export const TUBE_LEVELS = 24;
/** At most this many (Spec 01 v3.0). */
export const TUBE_MAX = MULTI_VORTEX.countMax;

export interface TubeInputs {
  /** How many vortices (0: none). */
  n: number;
  /** Per vortex: centre relative to the axis (e, n km, the storm frame), dust strength 0..1 and
   *  the dust whirl's top (km). */
  sub: Float32Array; // 4·TUBE_MAX
  /** Per vortex, per height: the tube's radius (km); 0 where it has none. */
  radius: Float32Array; // TUBE_MAX·TUBE_LEVELS
  /** r_c (km). */
  core: number;
  /** REND-25: how far the tubes turn about the axis per km of height (rad, the storm frame's
   *  angle sense): each trails its foot, carried up by the updraft while the foot orbits. */
  twist: number;
}

export function emptyTubes(): TubeInputs {
  return { n: 0, sub: new Float32Array(4 * TUBE_MAX), radius: new Float32Array(TUBE_MAX * TUBE_LEVELS), core: 0, twist: 0 };
}

/** v1.26 (REND-20): the drawn funnel's easing toward the wall cloud's reach `cap` (REND-28) as a
 *  radial stretch at height z: the tubes see the parent's deficit at √(1 + (r_c / cap)²) times
 *  their distance from the axis, so where the parent alone condenses a tube stays inside the
 *  drawn funnel instead of standing out of it by the easing. 1 below the funnel or with no cap. */
export function tubeStretch(z: number, parent: TornadoState, H: number, cap: number): number {
  if (!Number.isFinite(cap) || !(cap > 0)) return 1;
  const rc = funnelRadius(z, parent, H);
  return rc > 0 ? Math.sqrt(1 + (rc / cap) ** 2) : 1;
}

/** `tubeStretch` for one frame, shared by its tubes: 1 below the funnel's tip without solving for
 *  its radius, and each height's value solved once (the tubes are read at the same heights). */
function stretchOf(parent: TornadoState, H: number, cap: number): (z: number) => number {
  if (!Number.isFinite(cap) || !(cap > 0)) return () => 1;
  const bottom = funnelBottom(parent, H);
  const memo = new Map<number, number>();
  return (z) => {
    if (z < bottom) return 1;
    let k = memo.get(z);
    if (k === undefined) {
      k = tubeStretch(z, parent, H, cap);
      memo.set(z, k);
    }
    return k;
  };
}

/** The lowest height (m) of suction vortex i's tube under the condensation level `H`, to ~1 mm
 *  (REND-22); Infinity if it has none. `cap`: the drawn funnel's (`tubeStretch`). */
export function tubeTip(s: TornadoState, i: number, H: number, parent: TornadoState, cap = Infinity, stretch = stretchOf(parent, H, cap)): number {
  const radiusAt = (z: number) => (subvortexCondenses(z, s, i, H, parent, stretch(z)) ? 1 : 0);
  if (radiusAt(0) > 0) return 0;
  const steps = 48;
  for (let k = 1; k <= steps; k++) {
    const z1 = (k / steps) * H;
    if (!(radiusAt(z1) > 0)) continue;
    let lo = ((k - 1) / steps) * H;
    let hi = z1;
    for (let b = 0; b < 20; b++) {
      const mid = (lo + hi) / 2;
      if (radiusAt(mid) > 0) hi = mid;
      else lo = mid;
    }
    return hi;
  }
  return Infinity;
}

/** The lowest of the tubes' tips (m), Infinity with none: the storm view's profile starts there
 *  when it is below the funnel's own tip (REND-29). Each tube's tip goes in `tips` if given, for
 *  `tubeInputs` to reuse this frame. */
export function lowestTubeTip(s: TornadoState, H: number, parent: TornadoState, cap = Infinity, tips?: number[]): number {
  const sv = s.subvortices;
  if (tips) tips.length = 0;
  if (!sv || !(sv.weight > 0)) return Infinity;
  const stretch = stretchOf(parent, H, cap);
  let low = Infinity;
  for (let i = 0; i < sv.count; i++) {
    const t = tubeTip(s, i, H, parent, cap, stretch);
    if (tips) tips.push(t);
    low = Math.min(low, t);
  }
  return low;
}

/**
 * Fill `out` for the tornado `s` (world frame) seen in a storm frame turned `heading` (rad) about
 * the vertical (three.js's rotation about +Y; storm (e, n) = (x′, −z′) / 1000). `parent` is the
 * state the funnel's deficit uses and `H` its condensation level; the radii are at the funnel
 * profile's heights from `z0` to `z1` (m, REND-29); `on`: whether the funnel shows at all;
 * `cap`: the drawn funnel's reach (m, `tubeStretch`); `tips`: each tube's tip from
 * `lowestTubeTip` with the same inputs this frame, if found already.
 */
export function tubeInputs(s: TornadoState, parent: TornadoState, H: number, z0: number, z1: number, heading: number, on: boolean, out: TubeInputs, cap = Infinity, tips?: readonly number[]): TubeInputs {
  const sv = s.subvortices;
  out.sub.fill(0);
  out.radius.fill(0);
  out.n = 0;
  out.core = 0;
  out.twist = 0;
  if (!on || !sv || !(sv.weight > 0)) return out;
  out.n = sv.count;
  out.core = sv.coreRadius / 1000;
  // the storm frame mirrors the world's (x, z) (n = −z′), so the trail turns the other way in it
  out.twist = -trailAngle(s, 1000);
  const c = Math.cos(heading);
  const sn = Math.sin(heading);
  const parentTip = funnelBottom(parent, H);
  const stretch = stretchOf(parent, H, cap);
  for (let i = 0; i < sv.count; i++) {
    const x = sv.x[i]!;
    const z = sv.z[i]!;
    out.sub[4 * i] = (x * c + z * sn) / 1000;
    out.sub[4 * i + 1] = -(-x * sn + z * c) / 1000;
    // up to the condensation level: above it the cloud is the cloud
    const radiusAt = (z: number) => (z <= H ? subvortexTubeRadius(z, s, i, H, parent, stretch(z)) : 0);
    // REND-22: its tip found exactly, the level under it extrapolated to 0 there
    const bottom = tips && tips.length === sv.count ? tips[i]! : tubeTip(s, i, H, parent, cap, stretch);
    if (Number.isFinite(bottom)) tipProfile(out.radius, i * TUBE_LEVELS, TUBE_LEVELS, z0, z1, bottom, radiusAt, 1 / 1000);
    // its dust whirl: as the main debris cloud's strength, for the wind on the vortex's outer edge
    // aloft (the parent on the ring plus the vortex), rising toward its tube only as high as the
    // debris cloud would for that strength (v1.26, REND-27: run up to a tube 400 m up, each stood
    // as a straight tan stick under the lowering funnel)
    const k = vortexDust(s, i);
    out.sub[4 * i + 2] = k;
    out.sub[4 * i + 3] = Math.min(bottom + 30, debrisTop(s.rMax, parentTip, H, k)) / 1000;
  }
  return out;
}
