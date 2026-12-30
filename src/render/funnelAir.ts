/**
 * The air the condensation funnel is drawn from, and the debris cloud under it (Spec 06 v1.24,
 * REND-22..25): shared by the storm-off view and the storm view, so the same tornado looks the
 * same in each. Pure (no three.js); drawing only, nothing here feeds the sim.
 */
import { RENDER } from "../config/render";
import { MULTI_VORTEX } from "../config/wind";
import { funnelBottom, funnelRadius } from "../core/wind/condensation";
import { windAt } from "../core/wind/windField";
import type { Terrain } from "../core/terrain/roughness";
import type { TornadoState } from "../core/wind/types";

/** The inflow's lifting condensation level (m) for its dew-point depression (°C): Espy's rule. */
export function inflowLcl(dpd: number): number {
  return RENDER.lclPerDpd * Math.max(dpd, 0);
}

export interface FunnelAir {
  /** The state the condensation rule takes its deficit from: the near-ground swirl V_max·S_peak,
   *  scaled by √(H / H_f) so that the rule's ρ·g·(H − z) reads as the needed ρ·g·H_f·(1 − z/H). */
  parent: TornadoState;
  /** H: the base the funnel joins (m), where the rule's needed deficit is 0. */
  level: number;
  /** H_f: where the inflow at the ground condenses (m), min(H, 125·DPD). */
  lcl: number;
}

/**
 * REND-23: the funnel's air under a cloud (or wall cloud) base `H`. The needed deficit falls from
 * the ground's ρ·g·H_f (the inflow condenses at its own level) to 0 at the base: the moist inflow
 * is at the ground and mixes out with height. Δp scales with V², so it is the rule's ρ·g·(H − z)
 * for the swirl scaled by √(H / H_f): `funnelRadius(z, parent, level)` etc. apply unchanged.
 */
export function funnelAir(s: TornadoState, H: number, dpd: number): FunnelAir {
  const lcl = Math.min(H, inflowLcl(dpd));
  const k = Math.sqrt(H / Math.max(lcl, 1));
  return { parent: { ...s, vMax: s.vMax * s.overshoot * k }, level: H, lcl };
}

/** REND-29: the storm view's profile height j of `n` (m): from `z0` (the lowest tip) to `z1` (its
 *  top), (j / (n − 1))² of the way, so closest together at the tip, where the shape changes
 *  fastest, and following it down. */
export function profileHeight(j: number, n: number, z0: number, z1: number): number {
  const s = j / (n - 1);
  return z0 + (z1 - z0) * s * s;
}

/** Where height `h` (m) falls among the profile's levels, as a fractional index (the shader's
 *  lookup: √((h − z0)/(z1 − z0))·(n − 1)). */
function profileIndex(n: number, z0: number, z1: number, h: number): number {
  const u = Math.min(Math.max((h - z0) / Math.max(z1 - z0, 1e-6), 0), 1);
  return Math.sqrt(u) * (n - 1);
}

/** The profile's value at height `h` (m), read exactly as the shader reads it: linear between
 *  levels in their index, 0 outside [z0, z1]. */
export function profileAt(p: ArrayLike<number>, off: number, n: number, z0: number, z1: number, h: number): number {
  if (h < z0 || h > z1) return 0;
  const f = profileIndex(n, z0, z1, h);
  const i = Math.min(Math.floor(f), n - 2);
  return p[off + i]! + (p[off + i + 1]! - p[off + i]!) * (f - i);
}

/**
 * REND-22: fill `n` profile levels at REND-29's heights from `offset`, each `radiusAt(z)·scale`
 * at and above the tip (m) and 0 below it, except the level just below the tip, which carries
 * the radius extrapolated to zero at the tip: read as the shader reads it, the profile is 0
 * exactly at the tip, so the tip moves smoothly.
 */
export function tipProfile(out: Float32Array, offset: number, n: number, z0: number, z1: number, tip: number, radiusAt: (z: number) => number, scale = 1): void {
  let below = -1;
  for (let j = 0; j < n; j++) {
    const z = profileHeight(j, n, z0, z1);
    if (z >= tip) out[offset + j] = radiusAt(z) * scale;
    else {
      out[offset + j] = 0;
      below = j;
    }
  }
  if (below >= 0 && below + 1 < n) {
    const r1 = out[offset + below + 1]!;
    const ft = profileIndex(n, z0, z1, tip);
    if (r1 > 0 && below + 1 > ft) out[offset + below] = (-r1 * (ft - below)) / (below + 1 - ft);
  }
}

/** REND-28: the drawn funnel radius (m) for the condensation radius `rc`: eased toward the wall
 *  cloud's reach `cap` as rc / √(1 + (rc / cap)²), so it flares smoothly into the base (rc grows
 *  without bound toward it) instead of turning into a straight cylinder at the cap. */
export function flareRadius(rc: number, cap: number): number {
  if (!(rc > 0)) return 0;
  if (!Number.isFinite(rc)) return cap;
  return rc / Math.sqrt(1 + (rc / cap) * (rc / cap));
}

/** REND-28: the funnel's drawn radius at height z (m) in both views: the condensation rule's,
 *  flared into the base; `cap` at and above it, 0 below the tip. */
export function funnelFlare(z: number, air: FunnelAir, cap: number): number {
  return flareRadius(funnelRadius(z, air.parent, air.level), cap);
}

/**
 * The storm view's funnel profile (REND-22/23/28/29), in km: `out.length` levels from `z0` to
 * `z1` (m; the base, where the flare reaches `cap`), the radius from `air` flared toward `cap`
 * (m). The shader carries the top level on into the wall cloud. `drawn` (v1.54, REND-71): the tip and radii (m) the
 * forming funnel has got to, in place of the rule's. Returns the tip's height (m).
 */
export function stormFunnelProfile(
  out: Float32Array,
  air: FunnelAir,
  z0: number,
  z1: number,
  cap: number,
  on: boolean,
  drawn?: { tip: number; radiusAt: (z: number) => number },
): number {
  const n = out.length;
  const tip = drawn?.tip ?? funnelBottom(air.parent, air.level);
  if (!on) {
    out.fill(0);
    return tip;
  }
  tipProfile(out, 0, n, z0, z1, tip, drawn?.radiusAt ?? ((z) => funnelFlare(z, air, cap)), 1 / 1000);
  return tip;
}

/** REND-24: the peak ground wind at 3 m around the core (m/s), 24 samples: (v1.26) the vortex's
 *  own, without its translation or the storm's wind, which lift dust on one flank or everywhere
 *  but don't gather it into the whirl. */
export function groundWindPeak(tornado: TornadoState, terrain: Terrain): number {
  const { storm: _storm, ...rest } = tornado;
  const s: TornadoState = { ...rest, velocity: { x: 0, z: 0 } };
  let u = 0;
  for (const k of [0.6, 0.8, 1]) {
    const r = k * s.rMax;
    for (let d = 0; d < 8; d++) {
      const a = (d / 8) * 2 * Math.PI;
      const w = windAt({ x: s.center.x + r * Math.cos(a), y: 3, z: s.center.z + r * Math.sin(a) }, s, terrain);
      u = Math.max(u, Math.hypot(w.x, w.z));
    }
  }
  return u;
}

/** REND-24: the debris cloud's strength 0..1 for a ground wind u (m/s): the dust-lifting rule's. */
export function dustStrength(u: number): number {
  return Math.min(1, Math.max(0, (u - RENDER.dustLiftSpeed) / RENDER.dustRamp));
}

/** REND-31: the ground dust layer's density 0..1 for a ground wind u (m/s): the saltation flux
 *  F(u) = u·(u² − u_t²) (Owen 1964; White 1979: the flux grows as the friction speed cubed above
 *  the threshold) relative to its value at full strength, u_t + dustRamp. */
export function dustFlux(u: number): number {
  const ut = RENDER.dustLiftSpeed;
  if (!(u > ut)) return 0;
  const uf = ut + RENDER.dustRamp;
  return Math.min(1, (u * (u * u - ut * ut)) / (uf * (uf * uf - ut * ut)));
}

/**
 * REND-31: fill `out` (radii × bearings, radius-major) with the ground wind (m/s) the dust layer
 * is lifted by at the table's points: the wind at 3 m with the tornado's translation and the
 * storm's wind (the wind that scours), without the suction vortices'. The bearings are in the
 * storm frame turned `heading` (as `tubeInputs`): bearing φ is (e, n) = (cos φ, sin φ). (The
 * wind, not the flux, is read between the points: the flux is steep and saturates.)
 */
export function groundDustTable(s: TornadoState, terrain: Terrain, heading: number, out: Float32Array): Float32Array {
  const { radii, bearings, reach } = RENDER.groundDust;
  const { subvortices: _sv, ...rest } = s;
  const c = Math.cos(heading);
  const sn = Math.sin(heading);
  for (let j = 0; j < bearings; j++) {
    const phi = (2 * Math.PI * j) / bearings;
    const e = Math.cos(phi);
    const n = Math.sin(phi);
    // the storm frame's (e, n) back to the world's (x, z): the inverse of e = x·c + z·s, n = x·s − z·c
    const ux = e * c + n * sn;
    const uz = e * sn - n * c;
    for (let i = 0; i < radii; i++) {
      const r = (i / (radii - 1)) * reach * s.rMax;
      const w = windAt({ x: s.center.x + r * ux, y: 3, z: s.center.z + r * uz }, rest, terrain);
      out[i * bearings + j] = Math.hypot(w.x, w.z);
    }
  }
  return out;
}

/** REND-31: the ground dust layer's density at (e, n) m from the axis in the storm frame: the flux
 *  of the table's wind there (bilinear in distance and bearing), thinning out from
 *  fadeStart·R_max to fadeEnd·R_max. The storm shader's `groundDust` is this. */
export function groundDustAt(e: number, n: number, rMax: number, table: Float32Array): number {
  const { radii, bearings, reach, fadeStart, fadeEnd } = RENDER.groundDust;
  const d = Math.hypot(e, n);
  const fr = (d / (reach * rMax)) * (radii - 1);
  if (!(fr < radii - 1) || d >= fadeEnd * rMax) return 0;
  const i = Math.floor(fr);
  const ti = fr - i;
  let fa = (Math.atan2(n, e) / (2 * Math.PI)) * bearings;
  if (fa < 0) fa += bearings;
  const j = Math.min(Math.floor(fa), bearings - 1);
  const tj = fa - j;
  const j1 = j + 1 >= bearings ? 0 : j + 1;
  const at = (ii: number, jj: number) => table[ii * bearings + jj]!;
  const a = at(i, j) + (at(i, j1) - at(i, j)) * tj;
  const b = at(i + 1, j) + (at(i + 1, j1) - at(i + 1, j)) * tj;
  const u = Math.min(Math.max((d / rMax - fadeStart) / (fadeEnd - fadeStart), 0), 1);
  return dustFlux(a + (b - a) * ti) * (1 - u * u * (3 - 2 * u));
}

/** REND-20 (v1.28): the storm view's condensation cover 0..1 at distance d from a funnel of radius
 *  r (the shader's edge: full inside 1 − funnelEdge of it, none outside it; `rough`: the edge's
 *  roughening, ×1 ± 3 %). The shader's `cond` is this. */
export function funnelCover(d: number, r: number, rough = 1): number {
  const edge = r * rough;
  return 1 - smoothstepRange(edge * (1 - RENDER.funnelEdge), edge, d);
}

/** REND-20 (v1.28): a suction vortex's tube cover at distance dk from its centre, radius rk, its
 *  centre `orbit` from the axis, where the funnel's radius is r: where the tube lies inside the
 *  funnel its edge is as soft as the funnel's (funnelEdge of the funnel's radius, in metres) and
 *  roughened by as much, so it never covers more than the funnel does; where it stands apart from
 *  the funnel, as soft as its own (funnelEdge of its radius); in between, as much as it overlaps.
 *  The shader's tube `cond` is this. */
export function tubeCover(dk: number, rk: number, r: number, rough = 1, orbit = 0): number {
  if (!(rk > 0)) return 0;
  const inside = Math.min(Math.max((r - (orbit - rk)) / (2 * rk), 0), 1);
  const w = rk + (Math.max(r, rk) - rk) * inside;
  const edge = rk + (rough - 1) * w;
  return 1 - smoothstepRange(edge - RENDER.funnelEdge * w * rough, edge, dk);
}

function smoothstepRange(a: number, b: number, x: number): number {
  const u = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return u * u * (3 - 2 * u);
}

/** REND-27: the debris column's top (m): a low skirt (0.12·R_max) as dust starts to lift, rising
 *  with the strength while the funnel lowers into it, at full strength 80 m into the funnel's tip
 *  or up to R_max (the core's updraft lofts debris about the core's width before it is flung
 *  out), whichever is higher, at most 0.9 of the way to `top`. */
export function debrisTop(rMax: number, tip: number, top: number, strength: number): number {
  const meet = Math.min(Math.max(tip + 80, rMax), 0.9 * top);
  return 0.12 * rMax + (meet - 0.12 * rMax) * Math.min(Math.max(strength, 0), 1);
}

/** The debris column's radius at height h (m) under a top `topD` (m): the core's width with a skirt
 *  at the ground, narrowing to 0.7 of it at the top (the storm view's rule, Spec 11). */
export function debrisRadius(rMax: number, h: number, topD: number): number {
  const hl = Math.min(h / Math.max(topD, 1e-3), 1);
  return (0.95 * rMax + 0.6 * rMax * Math.exp(-h / (0.08 * rMax + 15))) * (1 - 0.3 * hl);
}

/** REND-25: how far a suction vortex's tube at height z (m) has turned back from its foot about
 *  the axis (rad, in its angle's sense: from +X toward +Z): rot·Ω·z / W_max. */
export function trailAngle(s: TornadoState, z: number): number {
  const sv = s.subvortices;
  if (!sv) return 0;
  return (s.rotation * sv.omega * z) / Math.max(s.updraftMax, 1);
}

/** A suction vortex's dust whirl strength 0..1 (Spec 06 v1.22): the lifting ramp for the wind on its
 *  outer edge aloft, the parent's on the ring plus its own, × its strength (v1.27, REND-27: only
 *  its own wind gathers dust into its whirl, and a dead vortex has none). */
export function vortexDust(s: TornadoState, i: number): number {
  const sv = s.subvortices;
  if (!sv || !(sv.weight > 0) || i >= sv.count) return 0;
  const a = sv.strength[i]!;
  return a * dustStrength(s.vMax * (1 - MULTI_VORTEX.share * sv.weight * (1 - a)));
}
