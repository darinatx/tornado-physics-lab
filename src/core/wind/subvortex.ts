/**
 * Multi-vortex mode (Spec 01 v3.0): suction vortices orbiting inside a wide, high-swirl core.
 *
 * Prescribed, not solved: their number is held from the peak swirl, their weight m follows the
 * width-aware swirl S_v through the life cycle, and they orbit just inside the ring of maximum
 * wind with seeded phases. `windAt` stays a pure function of the state: the sim advances the
 * orbit (∫Ω dt) and puts each step's positions and strengths in `TornadoState.subvortices`.
 */
import { MULTI_VORTEX as MV, WIND_PARAMS } from "../../config/wind";
import { hashUniform } from "../math/rng";
import { tangentialProfile } from "./windField";
/** A seeded random source (src/core/math/rng.ts). */
type Rng = () => number;

/** The suction vortices this step (Spec 01 v3.0), in the world frame about the tornado's axis. */
export interface Subvortices {
  /** m: multi-vortex weight, 0..1, from the current swirl. */
  readonly weight: number;
  /** N: how many, 2..6 (from the peak swirl, held for the run). */
  readonly count: number;
  /** r_c: each vortex's core radius (m). */
  readonly coreRadius: number;
  /** r_v: their orbit radius (m), R_max − r_c (each vortex's outer edge on the ring of maximum wind). */
  readonly orbitRadius: number;
  /** Ω: their orbit rate (rad/s, ≥ 0; the sense is the tornado's rotation). */
  readonly omega: number;
  /** φ_i: each vortex's angle about the axis (rad, from +X toward +Z). */
  readonly angle: Float64Array;
  /** a_i: each vortex's strength, 0..1 (v3.1's steady vortices 0.5..1; v3.3 lives: 0 while dead). */
  readonly strength: Float64Array;
  /** Bound on |da_i / dθ| (per radian of orbit), for the screens that bound the wind's rate. */
  readonly strengthRate: number;
  /** The least angle between two living vortices, as a share of the even spacing 2π/N. */
  readonly spacing: number;
  /** Bound on d(m·a_i)/dm from the slots' gating (v3.3: N − 1; 1 for steady vortices). */
  readonly gateGain: number;
  /** Each vortex's centre relative to the axis (m): r_v·(cos φ_i, sin φ_i). */
  readonly x: Float64Array;
  readonly z: Float64Array;
  /** The parent's deficit lost to its weakened swirl (v3.1), per unit ρ·V_max², as 2c·I₁ − c²·I₂
   *  (c = A·m·fade): I₁, I₂ at r / R_max = k·RING_SPAN / RING_CELLS (shared per α and n_o). */
  readonly ring1: Float64Array;
  readonly ring2: Float64Array;
}

/** What the seeded RNG fixes when the tornado forms (rule 6). */
export interface SubvortexSeed {
  /** φ₀ (rad). */
  readonly phase: number;
  /** T_i / the orbit period, in [periodMin, periodMax]. */
  readonly period: Float64Array;
  /** ψ_i (rad). */
  readonly strengthPhase: Float64Array;
  /** v3.3: the vortices' lives (absent: v3.1's steady vortices). */
  readonly lives?: SubvortexLives;
}

/** v3.3: each slot's cycle of lives, and the key their draws are hashed from. */
export interface SubvortexLives {
  /** A uint32 from the seeded stream: each life's draws are hashUniform(key, slot, 3k + n). */
  readonly key: number;
  /** P_i: each slot's cycle, in orbits. */
  readonly cycle: Float64Array;
  /** o_i: each slot's offset into its first cycle, [0, 1). */
  readonly offset: Float64Array;
}

/** The parameters the swirl needs (a TornadoState has them all). */
export interface SwirlInputs {
  readonly vMax: number;
  readonly rMax: number;
  readonly updraftMax: number;
  readonly inflowDepth: number;
}

/** What `subvortexState` needs: the swirl's inputs, the rotation and the swirl's radial shape. */
export interface SubvortexInputs extends SwirlInputs {
  readonly rotation: 1 | -1;
  readonly alpha: number;
  readonly outerReach?: number;
}

/** S_v = (V_max / W_max)·(R_max / (2δ)): the swirl ratio with the vortex chamber's aspect ratio. */
export function widthSwirl(s: SwirlInputs): number {
  if (!(s.vMax > 0)) return 0;
  if (!(s.updraftMax > 0)) return Infinity;
  return (s.vMax / s.updraftMax) * (s.rMax / (2 * Math.max(s.inflowDepth, 1e-6)));
}

/** m = smoothstep((S_v − S_m1) / (S_m2 − S_m1)). */
export function multiVortexWeight(sv: number): number {
  const u = Math.min(Math.max((sv - MV.swirlStart) / (MV.swirlFull - MV.swirlStart), 0), 1);
  return u * u * (3 - 2 * u);
}

/** N = clamp(round(S_v,peak / 1.2), 2, 6). */
export function vortexCount(svPeak: number): number {
  if (!Number.isFinite(svPeak)) return MV.countMax;
  return Math.min(Math.max(Math.round(svPeak / MV.swirlPerVortex), MV.countMin), MV.countMax);
}

/** Ω = k_Ω·V_max / R_max (rad/s). */
export function orbitRate(s: { readonly vMax: number; readonly rMax: number }): number {
  return (MV.orbitK * Math.max(s.vMax, 0)) / Math.max(s.rMax, 1e-6);
}

/** r_c = clamp(c_r·R_max, 5 m, 50 m). */
export function coreRadius(rMax: number): number {
  return Math.min(Math.max(MV.coreK * rMax, MV.coreMin), MV.coreMax);
}

/** Draw the vortices' phases, periods and lives (always countMax of each, so N never changes the
 *  draws). */
export function seedSubvortices(rng: Rng): SubvortexSeed {
  const phase = rng() * 2 * Math.PI;
  const period = new Float64Array(MV.countMax);
  const strengthPhase = new Float64Array(MV.countMax);
  for (let i = 0; i < MV.countMax; i++) {
    period[i] = MV.periodMin + (MV.periodMax - MV.periodMin) * rng();
    strengthPhase[i] = rng() * 2 * Math.PI;
  }
  // v3.3 (drawn after v3.1's, which keep their values)
  const key = Math.floor(rng() * 4294967296) >>> 0;
  const cycle = new Float64Array(MV.countMax);
  const offset = new Float64Array(MV.countMax);
  for (let i = 0; i < MV.countMax; i++) {
    cycle[i] = MV.lifeCycleMin + (MV.lifeCycleMax - MV.lifeCycleMin) * rng();
    offset[i] = rng();
  }
  return { phase, period, strengthPhase, lives: { key, cycle, offset } };
}

function smoothstep01(x: number): number {
  const u = x < 0 ? 0 : x > 1 ? 1 : x;
  return u * u * (3 - 2 * u);
}

/** v3.3: the most a_i can change per radian of orbit: the steeper smoothstep (the rise, 1.5 over
 *  lifeRise·d of the cycle at the shortest d) over the shortest cycle (2π·P_min rad). */
const LIFE_RATE = 1.5 / (MV.lifeRise * MV.lifeAliveMin) / (2 * Math.PI * MV.lifeCycleMin);

/**
 * The suction vortices for a state, N of them, at `orbit` = ∫Ω dt (rad) since the tornado formed;
 * none where m = 0. They move with the parent's flow (cyclonic: counter-clockwise from above).
 * v3.3, with lives: slot i runs lives on the orbit's clock, each forming at its own place in the
 * slot's sector, rising, decaying and dead until the next (Spec 01 v3.3); slots past the first two
 * open as m rises. A seed without lives: v3.1's steady vortices, evenly spaced,
 * a_i = mean + amp·sin(2π t / T_i + ψ_i), with t / T_i taken as the orbit's turns over T_i / P
 * (the orbit period P changes with the life cycle).
 */
export function subvortexState(
  s: SubvortexInputs,
  count: number,
  orbit: number,
  seed: SubvortexSeed,
): Subvortices | undefined {
  const m = multiVortexWeight(widthSwirl(s));
  if (!(m > 0)) return undefined;
  const rc = coreRadius(s.rMax);
  const rv = Math.max(s.rMax - rc, 0);
  const angle = new Float64Array(count);
  const strength = new Float64Array(count);
  const x = new Float64Array(count);
  const z = new Float64Array(count);
  const lv = seed.lives;
  const turns = orbit / (2 * Math.PI);
  for (let i = 0; i < count; i++) {
    // the parent's flow turns from +X toward −Z for cyclonic rotation (Spec 01: t̂ = rot·(u_z, −u_x))
    let place = 0;
    if (lv) {
      const xc = turns / lv.cycle[i]! + lv.offset[i]!;
      const k = Math.floor(xc);
      const u = xc - k;
      const d = MV.lifeAliveMin + (MV.lifeAliveMax - MV.lifeAliveMin) * hashUniform(lv.key, i, 3 * k);
      const peak = MV.lifePeakMin + (1 - MV.lifePeakMin) * hashUniform(lv.key, i, 3 * k + 1);
      place = MV.lifePlaceMin + (MV.lifePlaceMax - MV.lifePlaceMin) * hashUniform(lv.key, i, 3 * k + 2);
      const g = i < MV.countMin ? 1 : Math.min(Math.max(MV.countMin + (count - MV.countMin) * m - i, 0), 1);
      strength[i] = u < d ? g * peak * smoothstep01(u / (MV.lifeRise * d)) * smoothstep01((d - u) / (MV.lifeDecay * d)) : 0;
    } else strength[i] = MV.strengthMean + MV.strengthAmp * Math.sin(orbit / seed.period[i]! + seed.strengthPhase[i]!);
    const a = seed.phase + (2 * Math.PI * (i + place)) / count - s.rotation * orbit;
    angle[i] = a;
    x[i] = rv * Math.cos(a);
    z[i] = rv * Math.sin(a);
  }
  const t = ringTables(s.alpha, s.outerReach ?? WIND_PARAMS.outerReach.default);
  return {
    weight: m,
    count,
    coreRadius: rc,
    orbitRadius: rv,
    omega: orbitRate(s),
    angle,
    strength,
    strengthRate: lv ? LIFE_RATE : MV.strengthAmp / MV.periodMin,
    spacing: lv ? MV.lifeSpacing : 1,
    gateGain: lv ? Math.max(count - 1, 1) : 1,
    x,
    z,
    ring1: t.i1,
    ring2: t.i2,
  };
}

/** The ring tables reach RING_SPAN·R_max (ψ there is e^(−16)); RING_CELLS cells. */
export const RING_SPAN = 3;
export const RING_CELLS = 240;
const RING_CACHE = new Map<string, { i1: Float64Array; i2: Float64Array }>();

/**
 * I₁(x) = ∫ₓ^span v̂²·ψ / x′ dx′ and I₂(x) = ∫ₓ^span v̂²·ψ² / x′ dx′ (x = r / R_max, v̂ the parent's
 * swirl per V_max): the cyclostrophic deficit of the weakened swirl v̂·(1 − c·ψ) is the single
 * vortex's less ρ·V_max²·(2c·I₁ − c²·I₂). Simpson per cell, from the outer end in; computed once
 * per α and outer reach (independent of m, so the life cycle costs nothing).
 */
export function ringTables(alpha: number, reach: number): { i1: Float64Array; i2: Float64Array } {
  const key = `${alpha}|${reach}`;
  const hit = RING_CACHE.get(key);
  if (hit) return hit;
  const n = RING_CELLS;
  const dx = RING_SPAN / n;
  const i1 = new Float64Array(n + 1);
  const i2 = new Float64Array(n + 1);
  const f = (x: number, p: 1 | 2) => {
    if (x <= 0) return 0;
    const v = tangentialProfile(x, 1, 1, alpha, reach);
    const u = (x - 1) / MV.ringWidth;
    const psi = Math.exp(-u * u);
    return (v * v * (p === 1 ? psi : psi * psi)) / x;
  };
  for (let k = n - 1; k >= 0; k--) {
    const a = k * dx;
    const b = a + dx;
    const mid = a + dx / 2;
    i1[k] = i1[k + 1]! + (dx / 6) * (f(a, 1) + 4 * f(mid, 1) + f(b, 1));
    i2[k] = i2[k + 1]! + (dx / 6) * (f(a, 2) + 4 * f(mid, 2) + f(b, 2));
  }
  const out = { i1, i2 };
  RING_CACHE.set(key, out);
  return out;
}

/** The parent's deficit lost to its weakened swirl at r, height z, per unit ρ·V_max² (v3.1). */
export function ringDeficitCut(r: number, rMax: number, sv: Subvortices, z: number, zPeak: number): number {
  const x = (r / Math.max(rMax, 1e-6)) * (RING_CELLS / RING_SPAN);
  if (!(x < RING_CELLS)) return 0;
  const k = Math.floor(x);
  const w = x - k;
  const i1 = sv.ring1[k]! + (sv.ring1[k + 1]! - sv.ring1[k]!) * w;
  const i2 = sv.ring2[k]! + (sv.ring2[k + 1]! - sv.ring2[k]!) * w;
  const c = MV.share * sv.weight * vortexFade(z, zPeak);
  return 2 * c * i1 - c * c * i2;
}

/**
 * D(x), x = ρ / r_c: a suction vortex's own deficit per unit ρ·v_i² (v3.1), the cyclostrophic
 * integral of its tapered Rankine swirl, ∫ₓ^4 f²/x′ dx′ (0 from 4·r_c out; D(0) = 0.930).
 */
const D_CELLS = 800;
const D_TABLE = (() => {
  const t = new Float64Array(D_CELLS + 1);
  const end = MV.taperEnd;
  const dx = end / D_CELLS;
  const f = (x: number) => {
    if (x <= 0) return 0;
    let v = x < 1 ? x : 1 / x;
    if (x > MV.taperStart) {
      const u = (x - MV.taperStart) / (MV.taperEnd - MV.taperStart);
      v *= 1 - u * u * (3 - 2 * u);
    }
    return (v * v) / x;
  };
  for (let k = D_CELLS - 1; k >= 0; k--) {
    const a = k * dx;
    t[k] = t[k + 1]! + (dx / 6) * (f(a) + 4 * f(a + dx / 2) + f(a + dx));
  }
  return t;
})();

export function vortexDeficitShape(x: number): number {
  const u = (x / MV.taperEnd) * D_CELLS;
  if (!(u < D_CELLS)) return 0;
  if (u <= 0) return D_TABLE[0]!;
  const k = Math.floor(u);
  return D_TABLE[k]! + (D_TABLE[k + 1]! - D_TABLE[k]!) * (u - k);
}

/** x where D(x) = d (0 < d ≤ D(0)): D falls monotonically. */
export function vortexDeficitRadius(d: number): number {
  if (d >= D_TABLE[0]!) return 0;
  if (d <= 0) return MV.taperEnd;
  let lo = 0;
  let hi = D_CELLS;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (D_TABLE[mid]! >= d) lo = mid;
    else hi = mid;
  }
  const a = D_TABLE[lo]!;
  const b = D_TABLE[hi]!;
  return ((lo + (a - d) / (a - b)) / D_CELLS) * MV.taperEnd;
}

/** A suction vortex's swirl scale for its deficit (m/s): A·m·V·a_i, fading above z_p (the swirl
 *  just above the corner flow, as the parent's deficit takes V_max). */
export function vortexSwirl(sv: Subvortices, i: number, vMax: number, z: number, zPeak: number): number {
  return MV.share * sv.weight * vMax * sv.strength[i]! * vortexFade(Math.max(z, zPeak), zPeak);
}

/** The suction vortices' fade with height (v3.1): 1 up to z_p, e^(−(z − z_p) / H_s) above. */
export function vortexFade(z: number, zPeak: number): number {
  return z > zPeak ? Math.exp(-(z - zPeak) / MV.fadeHeight) : 1;
}

/** The parent's swirl factor on the ring: 1 − A·m·ψ(r)·fade(z), ψ(r) = exp(−((r − R_max) /
 *  (0.5·R_max))²); it fades with the vortices (v3.1), so aloft the parent is whole. */
export function ringFactor(r: number, rMax: number, weight: number, z: number, zPeak: number): number {
  const R = Math.max(rMax, 1e-6);
  const x = (r - R) / (MV.ringWidth * R);
  return 1 - MV.share * weight * Math.exp(-x * x) * vortexFade(z, zPeak);
}

/** F(x): the largest |f| at ρ ≥ x·r_c, f the vortices' tapered Rankine shape (1 inside r_c). */
function shapeEnvelope(x: number): number {
  if (x <= 1) return 1;
  if (x >= MV.taperEnd) return 0;
  if (x <= MV.taperStart) return 1 / x;
  const u = (x - MV.taperStart) / (MV.taperEnd - MV.taperStart);
  return (1 - u * u * (3 - 2 * u)) / x;
}

/**
 * Upper bound on the suction vortices' horizontal speed anywhere at radius r, per unit of
 * V_max·h·fade (Spec 01 v3.1, for the screens that bound the wind): the nearest vortex is at
 * least |r − r_v| away and every other at least half the closest spacing, r_v·sin(π/N) (two
 * within that of one point would be closer than the spacing). 0 beyond the ring's reach. Falls
 * away from r_v on both sides, and is 1·A·m·a_max over |r − r_v| ≤ r_c.
 */
export function vortexSpeedBound(r: number, sv: Subvortices): number {
  if (!(sv.weight > 0)) return 0;
  const rc = sv.coreRadius;
  const d = Math.abs(r - sv.orbitRadius) / rc;
  if (d >= MV.taperEnd) return 0;
  let aMax = 0;
  for (let i = 0; i < sv.count; i++) aMax = Math.max(aMax, sv.strength[i]!);
  // (v3.3: living vortices are at least `spacing` of the even spacing apart)
  const apart = (sv.orbitRadius * Math.sin((Math.PI * sv.spacing) / sv.count)) / rc;
  return MV.share * sv.weight * aMax * (shapeEnvelope(d) + (sv.count - 1) * shapeEnvelope(Math.max(d, apart)));
}

/**
 * Upper bound on how fast the suction vortices' wind at a fixed point changes (m/s per s, per
 * unit of V_max·h): the field's slope is at most peak / r_c (Rankine core; the 1/ρ tail and its
 * taper are gentler) and its centres move at Ω·r_v plus the parent's speed; the strengths change
 * at most `strengthRate`·Ω (v3.1's cycle 0.25·Ω / T_i; v3.3's lives' rise and decay); at most
 * every vortex reaches the point (×N, a safe allowance).
 */
export function vortexRateBound(sv: Subvortices, translation: number): number {
  if (!(sv.weight > 0)) return 0;
  const peak = MV.share * sv.weight;
  const move = (sv.omega * sv.orbitRadius + translation) / sv.coreRadius;
  const cycle = sv.strengthRate * sv.omega;
  return sv.count * peak * (move + cycle);
}

// The suction vortices' horizontal wind at a point (m/s), set by `addSubvortexWind` (no allocation).
export const SUB = { x: 0, z: 0 };

/**
 * The suction vortices' horizontal wind at (dx, dz) from the axis, r = |(dx, dz)|, height z (m),
 * per unit of h = h(R_max, z), the parent's height factor on the ring (Spec 01 v3.0), into `SUB`;
 * false (SUB zero) where no vortex reaches, so the caller computes h only where one does. Each
 * vortex is Rankine inside r_c and r_c/ρ outside, tapered to exactly 0 between 2·r_c and 4·r_c.
 */
export function subvortexWind(sv: Subvortices, dx: number, dz: number, r: number, z: number, zPeak: number, vMax: number, rotation: 1 | -1): boolean {
  SUB.x = 0;
  SUB.z = 0;
  const rc = sv.coreRadius;
  const reach = MV.taperEnd * rc;
  if (Math.abs(r - sv.orbitRadius) >= reach) return false;
  const r2 = reach * reach;
  const t0 = MV.taperStart * rc;
  const tw = (MV.taperEnd - MV.taperStart) * rc;
  let any = false;
  for (let i = 0; i < sv.count; i++) {
    if (!(sv.strength[i]! > 0)) continue; // (v3.3: dead between lives)
    const ex = dx - sv.x[i]!;
    const ez = dz - sv.z[i]!;
    const d2 = ex * ex + ez * ez;
    if (d2 >= r2 || d2 < 1e-18) continue;
    if (!any) any = true;
    const d = Math.sqrt(d2);
    let f = d < rc ? d / rc : rc / d;
    if (d > t0) {
      const u = (d - t0) / tw;
      f *= 1 - u * u * (3 - 2 * u);
    }
    // tangential about the vortex's own centre, the parent's sense: rot·(e_z, −e_x) / ρ
    const v = (sv.strength[i]! * f * rotation) / d;
    SUB.x += v * ez;
    SUB.z -= v * ex;
  }
  if (!any) return false;
  const peak = MV.share * sv.weight * vMax * vortexFade(z, zPeak);
  SUB.x *= peak;
  SUB.z *= peak;
  return true;
}
