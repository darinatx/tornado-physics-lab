/** Interpolation between physics snapshots (REND-03). Pure. */
import type { TornadoState } from "../core/wind/types";
import type { Subvortices } from "../core/wind/subvortex";

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function interpolateTornado(prev: TornadoState, curr: TornadoState, alpha: number): TornadoState {
  return {
    ...curr,
    center: { x: lerp(prev.center.x, curr.center.x, alpha), z: lerp(prev.center.z, curr.center.z, alpha) },
    vMax: lerp(prev.vMax, curr.vMax, alpha),
    rMax: lerp(prev.rMax, curr.rMax, alpha),
    inflowDepth: lerp(prev.inflowDepth, curr.inflowDepth, alpha),
    ...(curr.subvortices ? { subvortices: interpolateSubvortices(prev.subvortices, curr.subvortices, alpha) } : {}),
  };
}

/** The suction vortices between two steps (Spec 01 v3.0): their angles, strengths and sizes,
 *  the centres placed again from them. A vortex set that just appeared is shown as it is. */
export function interpolateSubvortices(prev: Subvortices | undefined, curr: Subvortices, alpha: number): Subvortices {
  if (!prev || prev.count !== curr.count) return curr;
  const n = curr.count;
  const angle = new Float64Array(n);
  const strength = new Float64Array(n);
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  const rv = lerp(prev.orbitRadius, curr.orbitRadius, alpha);
  for (let i = 0; i < n; i++) {
    // REND-26 (v1.27): dead in either frame (between lives), take the living frame's angle: it
    // forms at its new place rather than sweeping round the ring from where its last life died
    const deadP = !(prev.strength[i]! > 0);
    const deadC = !(curr.strength[i]! > 0);
    angle[i] = deadP !== deadC ? (deadP ? curr.angle[i]! : prev.angle[i]!) : lerp(prev.angle[i]!, curr.angle[i]!, alpha);
    strength[i] = lerp(prev.strength[i]!, curr.strength[i]!, alpha);
    x[i] = rv * Math.cos(angle[i]!);
    z[i] = rv * Math.sin(angle[i]!);
  }
  return {
    weight: lerp(prev.weight, curr.weight, alpha),
    count: n,
    coreRadius: lerp(prev.coreRadius, curr.coreRadius, alpha),
    orbitRadius: rv,
    omega: lerp(prev.omega, curr.omega, alpha),
    angle,
    strength,
    strengthRate: curr.strengthRate,
    spacing: curr.spacing,
    gateGain: curr.gateGain,
    x,
    z,
    ring1: curr.ring1,
    ring2: curr.ring2,
  };
}
