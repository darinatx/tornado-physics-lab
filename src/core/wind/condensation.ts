/**
 * Condensation funnel shape (Spec 06 v1.2). Air at height z condenses when the tornado's
 * pressure drop matches the drop it would get from being lifted to the cloud base:
 * Δp(r) ≥ ρ·g·(H − z).
 */
import { AIR_DENSITY, GRAVITY } from "../../config/atmosphere";
import { deficitTerms, pressureDeficit } from "./pressure";
import { MULTI_VORTEX } from "../../config/wind";
import { RING_SPAN, vortexDeficitShape, vortexSwirl } from "./subvortex";
import type { TornadoState } from "./types";

/** Pressure drop needed for condensation at height z (Pa). */
export function condensationDeficit(z: number, cloudBase: number): number {
  return AIR_DENSITY * GRAVITY * Math.max(cloudBase - z, 0);
}

/** Funnel radius at height z (m); 0 where there's no condensation. */
export function funnelRadius(z: number, s: TornadoState, cloudBase: number, maxRadius = Infinity): number {
  const need = condensationDeficit(z, cloudBase);
  const q = AIR_DENSITY * s.vMax * s.vMax;
  if (q <= 0) return need <= 0 ? maxRadius : 0;
  if (need <= 0) return maxRadius;
  const sv = s.subvortices;
  if (sv && sv.weight > 0) {
    // v3.1: the parent's deficit from its weakened swirl, solved numerically within the ring's
    // reach (it falls monotonically: the integrand ρ·v̄²/r is positive); the analytic tail beyond
    const span = RING_SPAN * Math.max(s.rMax, 1e-6);
    if (need >= pressureDeficit(0, s, z)) return 0;
    if (need >= pressureDeficit(span, s, z)) {
      let lo = 0;
      let hi = span;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        if (pressureDeficit(mid, s, z) >= need) lo = mid;
        else hi = mid;
      }
      return Math.min((lo + hi) / 2, maxRadius);
    }
  }
  // Invert the piecewise deficit (Spec 01 v1.10): core, r^(−α) ring, free-vortex tail.
  const { R, ro, ao, atRo, atR, center } = deficitTerms(s);
  if (need > center) return 0;
  let r: number;
  if (need >= atR) r = R * Math.sqrt(Math.max(1 - (2 * (need - atR)) / q, 0));
  else if (need >= atRo) {
    const x = ((need - atRo) * 2 * s.alpha) / q + Math.pow(R / ro, 2 * s.alpha); // (R / r)^(2α)
    r = R * Math.pow(x, -1 / (2 * s.alpha));
  } else r = ro * Math.pow(need / atRo, -1 / (2 * ao));
  return Math.min(r, maxRadius);
}

/** Height of the funnel's tip (m); 0 if it reaches the ground. */
export function funnelBottom(s: TornadoState, cloudBase: number): number {
  const sv = s.subvortices;
  if (sv && sv.weight > 0) {
    // v3.1: the centre's deficit grows with height as the weakening fades: where it meets ρ·g·(H − z)
    if (pressureDeficit(0, s, 0) >= condensationDeficit(0, cloudBase)) return 0;
    let lo = 0;
    let hi = cloudBase;
    for (let k = 0; k < 50; k++) {
      const mid = (lo + hi) / 2;
      if (pressureDeficit(0, s, mid) >= condensationDeficit(mid, cloudBase)) hi = mid;
      else lo = mid;
    }
    return hi;
  }
  const center = pressureDeficit(0, s);
  return Math.min(Math.max(cloudBase - center / (AIR_DENSITY * GRAVITY), 0), cloudBase);
}

/**
 * Spec 06 v1.26 (REND-20): the pressure deficit at height z on suction vortex i's outer side,
 * ρ_d metres out from its centre (Pa): the parent's there, (orbit + ρ_d)·k from the axis, plus the
 * vortex's own (Spec 01 v3.1, ρ·v_i²·D(ρ_d / r_c)). `parent`: the state whose deficit the funnel
 * uses (the storm view's "inflow" funnel takes the near-ground swirl); the vortex's swirl scales
 * with its V_max. `k` (≥ 1): the drawn funnel's easing as a radial stretch (REND-28), 1 for none.
 * (v1.22 took the parent's deficit at the vortex's centre across the whole tube: where the parent
 * alone condensed there, every tube was drawn 4·r_c in radius, from near the ground to the cloud
 * base, standing out of the funnel like a ring of tornadoes round it.)
 */
export function subvortexDeficit(i: number, rho: number, z: number, s: TornadoState, parent: TornadoState = s, k = 1): number {
  const sv = s.subvortices;
  if (!sv || !(sv.weight > 0)) return pressureDeficit(0, parent, z);
  const v = vortexSwirl(sv, i, parent.vMax, z, s.zPeak);
  return pressureDeficit((sv.orbitRadius + rho) * k, parent, z) + AIR_DENSITY * v * v * vortexDeficitShape(rho / sv.coreRadius);
}

/**
 * Spec 06 v1.26 (REND-20): the radius of suction vortex i's condensation tube at height z (m),
 * where `subvortexDeficit` (on its outer side) reaches the condensation deficit, by the same rule
 * as the funnel: 0 where it doesn't at its centre, at most 4·r_c (where its swirl ends; there the
 * tube is inside the parent's funnel).
 */
export function subvortexTubeRadius(z: number, s: TornadoState, i: number, cloudBase: number, parent: TornadoState = s, k = 1): number {
  const sv = s.subvortices;
  if (!sv || !(sv.weight > 0) || i >= sv.count) return 0;
  const reach = MULTI_VORTEX.taperEnd * sv.coreRadius;
  const need = condensationDeficit(z, cloudBase);
  const v = vortexSwirl(sv, i, parent.vMax, z, s.zPeak);
  const q = AIR_DENSITY * v * v;
  const kk = Number.isFinite(k) ? k : 1e6;
  const f = (rho: number) => pressureDeficit((sv.orbitRadius + rho) * kk, parent, z) + q * vortexDeficitShape(rho / sv.coreRadius) - need;
  let fa = f(0);
  if (!(fa >= 0)) return 0;
  let fb = f(reach);
  if (fb >= 0) return reach;
  // the root by false position, Illinois-modified (~10 evaluations to 1e-12 of the deficit; 40
  // bisections cost 0.25 ms a frame for six vortices)
  let a = 0;
  let b = reach;
  let side = 0;
  const tol = 1e-12 * Math.max(need, 1);
  for (let it = 0; it < 100; it++) {
    const c = (a * fb - b * fa) / (fb - fa);
    const fc = f(c);
    if (Math.abs(fc) <= tol || b - a < 1e-9) return c;
    if (fc > 0) {
      a = c;
      fa = fc;
      if (side === 1) fb /= 2;
      side = 1;
    } else {
      b = c;
      fb = fc;
      if (side === -1) fa /= 2;
      side = -1;
    }
  }
  return (a + b) / 2;
}

/** Whether suction vortex i condenses at height z (its tube's radius there is > 0), without
 *  finding the radius (REND-22's tip search). */
export function subvortexCondenses(z: number, s: TornadoState, i: number, cloudBase: number, parent: TornadoState = s, k = 1): boolean {
  const sv = s.subvortices;
  if (!sv || !(sv.weight > 0) || i >= sv.count) return false;
  const v = vortexSwirl(sv, i, parent.vMax, z, s.zPeak);
  const kk = Number.isFinite(k) ? k : 1e6;
  return pressureDeficit(sv.orbitRadius * kk, parent, z) + AIR_DENSITY * v * v * vortexDeficitShape(0) >= condensationDeficit(z, cloudBase);
}


