/**
 * Pressure deficit from cyclostrophic balance (Spec 01 v1.3, v1.10): dp/dr = ρ·v_t²/r with the
 * Rankine swirl aloft and its free-vortex tail beyond r_o. Height-independent near the ground
 * (imposed from above).
 */
import { AIR_DENSITY } from "../../config/atmosphere";
import { MULTI_VORTEX, OUTER_DECAY } from "../../config/wind";
import { ringDeficitCut, vortexDeficitShape, vortexSwirl } from "./subvortex";
import { outerReach } from "./windField";
import type { TornadoState } from "./types";

/** The deficit's pieces for a state, in Pa: q = ρ·V_max², at R_max, at r_o, at the center. */
export function deficitTerms(s: TornadoState) {
  const R = Math.max(s.rMax, 1e-6);
  const n = outerReach(s);
  const ro = n * R;
  const ao = OUTER_DECAY.exponent;
  const q = AIR_DENSITY * s.vMax * s.vMax;
  const m = Math.pow(n, -2 * s.alpha);
  const atRo = (q * m) / (2 * ao);
  const atR = (q * (1 - m)) / (2 * s.alpha) + atRo;
  return { R, ro, ao, q, atRo, atR, center: atR + q / 2 };
}

/**
 * The vortex's pressure drop below the far-field value at radius r (Pa, ≥ 0): axisymmetric, the
 * parent's alone with suction vortices (v3.1: from its weakened mean swirl, which fades above z_p
 * with them; near the ground, z ≤ z_p, independent of height). `pressureAt` adds the vortices.
 */
export function pressureDeficit(r: number, s: TornadoState, z = 0): number {
  if (s.tunnel) return s.tunnel.deficit;
  const { R, ro, ao, q, atRo, atR } = deficitTerms(s);
  let d: number;
  if (r >= ro) d = atRo * Math.pow(ro / r, 2 * ao);
  else if (r >= R) d = atRo + ((q / (2 * s.alpha)) * (Math.pow(R / r, 2 * s.alpha) - Math.pow(R / ro, 2 * s.alpha)));
  else d = atR + 0.5 * q * (1 - (r * r) / (R * R));
  const sv = s.subvortices;
  if (sv && sv.weight > 0) d -= q * ringDeficitCut(r, R, sv, z, s.zPeak);
  return d;
}

/**
 * The pressure drop at world (x, z) and height `height` (Pa, ≥ 0): the parent's, plus each suction
 * vortex's own within 4·r_c of it (v3.1: ρ·v_i²·D(ρ / r_c), its tapered Rankine swirl in
 * cyclostrophic balance). Without suction vortices, `pressureDeficit` at the distance.
 */
export function pressureAt(x: number, z: number, s: TornadoState, height = 0): number {
  const dx = x - s.center.x;
  const dz = z - s.center.z;
  const r = Math.hypot(dx, dz);
  const base = pressureDeficit(r, s, height);
  const sv = s.subvortices;
  if (s.tunnel || !sv || !(sv.weight > 0)) return base;
  const rc = sv.coreRadius;
  const reach = MULTI_VORTEX.taperEnd * rc;
  if (Math.abs(r - sv.orbitRadius) >= reach) return base;
  let d = base;
  const reach2 = reach * reach;
  for (let i = 0; i < sv.count; i++) {
    const ex = dx - sv.x[i]!;
    const ez = dz - sv.z[i]!;
    const rho2 = ex * ex + ez * ez;
    if (rho2 >= reach2) continue;
    const v = vortexSwirl(sv, i, s.vMax, height, s.zPeak);
    d += AIR_DENSITY * v * v * vortexDeficitShape(Math.sqrt(rho2) / rc);
  }
  return d;
}

export function centralDeficit(s: TornadoState): number {
  return pressureDeficit(0, s);
}
