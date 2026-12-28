/**
 * Tornado wind field (Spec 01): modified Rankine swirl, near-ground overshoot profile,
 * inflow and core updraft from one mass flow (v4.0), and translation.
 *
 * World frame: Y up, ground plane X–Z. Cyclonic rotation is positive rotation about +Y
 * (counter-clockwise viewed from above).
 */
import { CELL_STRUCTURE, ENV_REFERENCE_HEIGHT, ENV_SURFACE_WIND, INFLOW, MULTI_VORTEX, OUTER_DECAY, PROFILE_EPSILON, SWIRL_PROFILE, TERRAIN_BETA, WIND_PARAMS } from "../../config/wind";
import type { Vec3 } from "../math/vec";
import type { TerrainClass, TornadoState, TunnelFlow } from "./types";
import { TUNNEL } from "../../config/tunnel";
import { betaAt, isField } from "../terrain/roughness";
import { sampleSurfaceInto, SURF } from "../storm/surfaceSample";
import { ringFactor, SUB, subvortexWind, vortexFade } from "./subvortex";

/** The ring's width is half R_max, so its ψ is the overshoot's exp to the 4th (one exp saved). */
const RING_FROM_OVERSHOOT = MULTI_VORTEX.ringWidth === 0.5;
import type { RoughnessField, Terrain } from "../terrain/roughness";

/** n_o for a state: its outer reach, or the default (Spec 01 v1.11). At least 1. */
export function outerReach(s: { readonly outerReach?: number }): number {
  return Math.max(s.outerReach ?? WIND_PARAMS.outerReach.default, 1);
}

/**
 * Modified Rankine tangential speed aloft (no height factor): r^(−α) out to r_o = n_o·R_max,
 * then a free vortex (Spec 01 v1.10).
 */
export function tangentialProfile(
  r: number,
  vMax: number,
  rMax: number,
  alpha: number,
  reach: number = WIND_PARAMS.outerReach.default,
): number {
  const R = Math.max(rMax, 1e-6);
  if (r <= R) return vMax * (r / R);
  const n = Math.max(reach, 1);
  const ro = n * R;
  if (r <= ro) return vMax * Math.pow(R / r, alpha);
  return vMax * Math.pow(1 / n, alpha) * Math.pow(ro / r, OUTER_DECAY.exponent);
}

/** S(r): overshoot strength, strongest at r = R_max, falling to 1 far from the core. */
export function overshootFactor(r: number, s: TornadoState): number {
  const R = Math.max(s.rMax, 1e-6);
  const x = (r - R) / R;
  return 1 + (s.overshoot - 1) * Math.exp(-x * x);
}

/** h(r, z): vertical profile multiplier on tangential speed. Continuous at z = z_p. */
export function heightFactor(r: number, z: number, s: TornadoState, terrain: TerrainClass | number): number {
  const S = overshootFactor(r, s);
  if (z < s.zPeak) {
    return S * Math.pow(Math.max(z / s.zPeak, PROFILE_EPSILON), typeof terrain === "number" ? terrain : TERRAIN_BETA[terrain]);
  }
  return 1 + (S - 1) * Math.exp(-(z - s.zPeak) / SWIRL_PROFILE.fade);
}

/** Simplified swirl ratio S = V_max / W_max (rotation relative to updraft). */
export function swirlRatio(s: TornadoState): number {
  if (s.updraftMax <= 0) return s.vMax > 0 ? Infinity : 0;
  return s.vMax / s.updraftMax;
}

/** b in [0, 1]: 0 = one-cell (central updraft), 1 = two-cell (central downdraft, updraft ring). */
export function twoCellBlend(s: TornadoState): number {
  const { swirlOneCell: s1, swirlTwoCell: s2 } = CELL_STRUCTURE;
  const u = Math.min(Math.max((swirlRatio(s) - s1) / (s2 - s1), 0), 1);
  return u * u * (3 - 2 * u);
}

/** f(x): the core updraft's shape at the height D and above, blended between one-cell and two-cell. */
export function verticalShape(x: number, b: number): number {
  const u = x * x;
  const q = Math.exp(-u);
  const q2 = q * q;
  return (1 - b) * q + b * (E2 * u * u * q2 - CELL_STRUCTURE.downdraftRatio * q2 * q2);
}

const E2 = Math.exp(2);
/** k_d/8: the two-celled downdraft's share of G (Spec 01 v4.0; its radius is ½·R_max, x_d). */
const DOWN = CELL_STRUCTURE.downdraftRatio / 8;

// What the mass flow needs of the tornado alone (Spec 01 v4.0), kept while its numbers stay the same: the wind is worked out for
// every building, tree and piece of debris, millions of times a second.
let mV = NaN;
let mR = NaN;
let mW = NaN;
let mK = NaN;
let mL = NaN;
let mD = NaN;
let mZ = NaN;
/** b, and 1 − b. */
let cell2 = 0;
let cell1 = 1;
/** d (m) and D (m). */
let layer = 1;
let depth = 1;
/** k_r·V_max; times d/D; times d/R_max. */
let push = 0;
let pushBack = 0;
let lift = 0;
/** W·R_max/D, W. */
let slow = 0;
let core = 0;
/** G far out. */
let gOut = 0;
/** The radial wind at z_p: what F/x and G/x are multiplied by there. */
let peakF = 0;
let peakFSlow = 0;

/** D for a cloud base (m): where the core updraft reaches W_max, and how deep the slow inflow is. */
export const updraftDepthFor = (cloudBase: number): number => Math.min(cloudBase, INFLOW.updraftDepth);

/** W: the core updraft at the height D and above (m/s): W_max, fading with a vortex weaker than V_w. */
export const coreUpdraft = (s: { readonly updraftMax: number; readonly vMax: number }): number => s.updraftMax * Math.min(1, Math.max(s.vMax, 0) / INFLOW.updraftSwirl);

function flowOf(s: TornadoState): void {
  const D = s.updraftDepth ?? INFLOW.updraftDepth;
  if (s.vMax === mV && s.rMax === mR && s.updraftMax === mW && s.inflowRatio === mK && s.inflowDepth === mL && D === mD && s.zPeak === mZ) return;
  mV = s.vMax;
  mR = s.rMax;
  mW = s.updraftMax;
  mK = s.inflowRatio;
  mL = s.inflowDepth;
  mD = D;
  mZ = s.zPeak;
  const R = Math.max(s.rMax, 1e-6);
  cell2 = twoCellBlend(s);
  cell1 = 1 - cell2;
  layer = Math.max(s.inflowDepth / 2, 1e-6);
  depth = Math.max(D, 1e-6);
  push = s.inflowRatio * s.vMax;
  pushBack = (push * layer) / depth;
  lift = (push * layer) / R;
  core = coreUpdraft(s);
  slow = (core * R) / depth;
  gOut = cell1 * 0.5 + cell2 * (E2 / 8 - DOWN);
  if (s.zPeak < depth) {
    const e = Math.exp(-s.zPeak / layer);
    peakF = push * e * (1 - s.zPeak / depth);
    peakFSlow = pushBack * (1 - e);
  } else peakF = peakFSlow = NaN;
}

// The shapes at x, set by `shapesAt`: F(x)/x and G(x)/x, H = F′(x)/x and f(x).
let shF = 0;
let shG = 0;
let shH = 0;
let shf = 0;
function shapesAt(x: number): void {
  if (x > INFLOW.shapeReach) {
    shF = 1 / x;
    shG = gOut / x;
    shH = 0;
    shf = 0;
    return;
  }
  const u = x * x;
  const q = Math.exp(-u);
  const q2 = q * q;
  const q4 = q2 * q2;
  const inv = x > 1e-9 ? 1 / x : 0;
  if (cell2 === 0) {
    shF = (1 - q4) * inv;
    shG = 0.5 * (1 - q) * inv;
    shH = 8 * q4;
    shf = q;
    return;
  }
  const q3 = q2 * q;
  shF = (cell1 * (1 - q4) + cell2 * (1 - q3 * (1 + 4 * u))) * inv;
  shG = (cell1 * 0.5 * (1 - q) + cell2 * (E2 * 0.5 * (0.25 - q2 * (0.5 * u * u + 0.5 * u + 0.25)) - DOWN * (1 - q4))) * inv;
  shH = cell1 * 8 * q4 + cell2 * 2 * q3 * (12 * u - 1);
  shf = cell1 * q + cell2 * (E2 * u * u * q2 - CELL_STRUCTURE.downdraftRatio * q4);
}

// The radial and vertical wind (m/s), set by `flowAt` from the shapes at the point. `g`: the slow inflow's weight.
let floR = 0;
let floW = 0;
function flowAt(z: number, g: number): void {
  if (z >= depth) {
    floR = 0;
    floW = core * shf;
    return;
  }
  const e = z < INFLOW.layerReach * layer ? Math.exp(-z / layer) : 0;
  const up = z / depth;
  floR = -push * shF * e * (1 - up) + g * (pushBack * shF * (1 - e) - slow * shG);
  floW = lift * shH * (1 - e) * (1 - up) + core * shf * up;
}

/** The radial wind at z_p over the point whose shapes are set. */
function radialAtPeak(g: number): number {
  return peakF === peakF ? -peakF * shF + g * (peakFSlow * shF - slow * shG) : 0;
}

/** The largest F/x and G/x can be anywhere (–): one-celled 1.28 and 0.32, two-celled 0.77 and 0.48. */
const F_MOST = 1.28;
const G_MOST = 0.48;
/**
 * No height has a radial wind above this at radius r (m/s; WIND-40); it falls away from the core. For whoever must know how strong the
 * wind can be without looking at every height. The slow inflow is taken whole.
 */
export function inflowBound(r: number, s: TornadoState): number {
  flowOf(s);
  const x = r / Math.max(s.rMax, 1e-6);
  const inv = x > 0 ? 1 / x : Infinity;
  // the layer's inflow at the ground, or what it gives back above itself: never both in full; the slow inflow beside it
  return Math.max(push, pushBack) * Math.min(F_MOST, inv) + slow * Math.min(G_MOST, 0.8612 * inv);
}

/** The slow inflow outside the core, as a share of the swirl's V_max (–; for `WindRateBound`): at most this over x. */
export function slowInflowShare(s: TornadoState): number {
  flowOf(s);
  return (slow * 0.8612) / Math.max(s.vMax, 1e-6);
}

/** How much the radial wind can change per m/s of V_max (–; for `WindRateBound`): the layer's with V_max, the slow inflow's only while the core updraft
 *  still grows with it. */
export function inflowPerSwirl(s: TornadoState): number {
  const D = s.updraftDepth ?? INFLOW.updraftDepth;
  const back = Math.max(1, s.inflowDepth / 2 / D);
  return s.inflowRatio * back * F_MOST + (s.vMax < 1.5 * INFLOW.updraftSwirl ? (s.updraftMax * s.rMax * G_MOST) / (D * INFLOW.updraftSwirl) : 0);
}

/** How steeply the radial wind can change along the ground, times R_max (m/s; for `WindRateBound`): the largest slopes of F/x and G/x
 *  are 4 and 0.5 one-celled, 1.79 and 0.77 two-celled, and never more than their blend. */
export function inflowSteepness(s: TornadoState): number {
  flowOf(s);
  return Math.max(push, pushBack) * (4 * cell1 + 1.79 * cell2) + slow * (0.5 * cell1 + 0.77 * cell2);
}

export interface WindComponents {
  /** Storm-relative tangential speed, including the height factor (m/s, ≥ 0). */
  tangential: number;
  /** Radial speed (m/s); negative = inward. */
  radial: number;
  /** Vertical speed (m/s); positive = up. */
  vertical: number;
}

/** Storm-relative cylindrical components at radius r and height z (terrain: a class or β). `slowWeight`: the slow inflow's weight,
 *  g where the storm's own wind takes over outside the core (Spec 01 v4.0). */
export function windComponents(
  r: number,
  z: number,
  s: TornadoState,
  terrain: TerrainClass | number,
  slowWeight = 1,
): WindComponents {
  const zz = Math.max(z, 0);
  const R = Math.max(s.rMax, 1e-6);
  const vt = tangentialProfile(r, s.vMax, R, s.alpha, outerReach(s));
  flowOf(s);
  shapesAt(r / R);
  flowAt(zz, slowWeight);
  const sv = s.subvortices;
  return {
    // v3.0: the parent's mean swirl weakens on the ring by what the suction vortices carry
    tangential: sv && sv.weight > 0 ? vt * heightFactor(r, zz, s, terrain) * ringFactor(r, R, sv.weight, zz, s.zPeak) : vt * heightFactor(r, zz, s, terrain),
    radial: floR,
    vertical: floW,
  };
}

/** Surface-layer factor for the environmental (translation) wind: 1 at ≥ 10 m, power law below
 *  (terrain: a class or β). */
export function envFactor(z: number, terrain: TerrainClass | number): number {
  if (z >= ENV_REFERENCE_HEIGHT) return 1;
  return Math.pow(Math.max(z / ENV_REFERENCE_HEIGHT, PROFILE_EPSILON), typeof terrain === "number" ? terrain : TERRAIN_BETA[terrain]);
}

/**
 * The carried wind as a multiple of V_trans (Spec 01 v1.8): g·V_trans + (1 − g)·V_env with
 * g = 1 inside R_max and the swirl's shape v_t / V_max beyond (v1.10), and V_env = V_trans·min(1, U_env / |V_trans|).
 */
/** The carried wind's vortex weight g (Spec 01): 1 inside R_max, the swirl's shape v_t / V_max beyond. */
export function carriedWeight(r: number, s: TornadoState): number {
  return r <= s.rMax ? 1 : tangentialProfile(r, 1, s.rMax, s.alpha, outerReach(s));
}

export function carriedFactors(r: number, s: TornadoState): number {
  const g = r <= s.rMax ? 1 : tangentialProfile(r, 1, s.rMax, s.alpha, outerReach(s));
  const speed = Math.hypot(s.velocity.x, s.velocity.z);
  const env = speed > ENV_SURFACE_WIND ? ENV_SURFACE_WIND / speed : 1;
  return g + (1 - g) * env;
}

// The carried wind at a point (m/s), set by `carriedAt` (no allocation: windAt is the hottest path).
let carX = 0;
let carZ = 0;
/**
 * The carried wind at world (px, pz), r from the axis (Spec 01): k·V_trans without a storm (v2.1,
 * unchanged); with one (v3.0), g·V_trans + (1 − g)·V_storm, the storm's 10 m wind (Spec 11 v2.0).
 */
function carriedAt(r: number, px: number, pz: number, s: TornadoState): void {
  if (!s.storm) {
    const k = carriedFactors(r, s);
    carX = k * s.velocity.x;
    carZ = k * s.velocity.z;
    return;
  }
  carriedBy(carriedWeight(r, s), px, pz, s);
}

/** The same with a storm, the vortex's weight g known. */
function carriedBy(g: number, px: number, pz: number, s: TornadoState): void {
  if (g >= 1) {
    carX = s.velocity.x;
    carZ = s.velocity.z;
    return;
  }
  sampleSurfaceInto(s.storm!, px, pz);
  carX = g * s.velocity.x + (1 - g) * SURF.x;
  carZ = g * s.velocity.z + (1 - g) * SURF.z;
}

/** The carried wind at world (px, pz), r from the axis (m/s; the probe, the report). */
export function carriedWind(r: number, px: number, pz: number, s: TornadoState): { x: number; z: number } {
  carriedAt(r, px, pz, s);
  return { x: carX, z: carZ };
}

/**
 * β at p for a roughness field (Spec 17): read for the direction of the horizontal wind at z_p,
 * above the friction layer, where roughness doesn't turn it.
 */
function localBeta(p: Vec3, s: TornadoState, f: Terrain, r: number, dx: number, dz: number): number {
  if (!isField(f)) return TERRAIN_BETA[f];
  return betaAt(f, p.x, p.z, windDirAtPeak(s, r, dx, dz));
}

function windDirAtPeak(s: TornadoState, r: number, dx: number, dz: number): number {
  let hx = 0;
  let hz = 0;
  if (r > 1e-9) {
    const R = Math.max(s.rMax, 1e-6);
    const vt = tangentialProfile(r, s.vMax, R, s.alpha, outerReach(s)) * overshootFactor(r, s);
    flowOf(s);
    shapesAt(r / R);
    const vr = radialAtPeak(s.storm ? carriedWeight(r, s) : 1);
    const ux = dx / r;
    const uz = dz / r;
    hx = vt * s.rotation * uz + vr * ux;
    hz = -vt * s.rotation * ux + vr * uz;
  }
  carriedAt(r, s.center.x + dx, s.center.z + dz, s);
  hx += carX;
  hz += carZ;
  return Math.atan2(hz, hx);
}

/** Direction (rad, from +X toward +Z) of the horizontal wind at z_p over p: the direction the
 *  roughness fetch is read for (Spec 17). */
export function fetchDirection(p: Vec3, s: TornadoState): number {
  const dx = p.x - s.center.x;
  const dz = p.z - s.center.z;
  return windDirAtPeak(s, Math.hypot(dx, dz), dx, dz);
}

/** β the wind at p feels (Spec 17): the class value, or the field's for the wind's direction. */
export function windBeta(p: Vec3, s: TornadoState, terrain: Terrain): number {
  if (s.tunnel) return isField(terrain) ? betaAt(terrain, p.x, p.z, (-s.tunnel.dirDeg * Math.PI) / 180) : TERRAIN_BETA[terrain];
  const dx = p.x - s.center.x;
  const dz = p.z - s.center.z;
  return localBeta(p, s, terrain, Math.hypot(dx, dz), dx, dz);
}

/** Ground-relative wind velocity at world point p (m/s). Pure and deterministic. */
export function windAt(p: Vec3, s: TornadoState, terrain: Terrain): Vec3 {
  if (s.tunnel) return tunnelWind(p, s.tunnel, terrain);
  if (isField(terrain)) return windOverField(p, s, terrain);
  const dx = p.x - s.center.x;
  const dz = p.z - s.center.z;
  const r = Math.hypot(dx, dz);
  const c = windComponents(r, p.y, s, terrain, s.storm ? carriedWeight(r, s) : 1);

  let hx = 0;
  let hz = 0;
  if (r > 1e-9) {
    const ux = dx / r; // radial unit vector (outward)
    const uz = dz / r;
    // Tangential unit for rotation about +Y: ω × r̂ = (uz, -ux), sign by rotation sense.
    const tx = s.rotation * uz;
    const tz = -s.rotation * ux;
    hx = c.tangential * tx + c.radial * ux;
    hz = c.tangential * tz + c.radial * uz;
  }
  const sv = s.subvortices;
  if (sv && sv.weight > 0) {
    // v3.0: the suction vortices, on the parent's height profile at the ring (h(R_max, z))
    const zz = Math.max(p.y, 0);
    if (subvortexWind(sv, dx, dz, r, zz, s.zPeak, s.vMax, s.rotation)) {
      const hR = heightFactor(s.rMax, zz, s, terrain);
      hx += hR * SUB.x;
      hz += hR * SUB.z;
    }
  }
  const e = envFactor(p.y, terrain);
  carriedAt(r, p.x, p.z, s);
  return { x: hx + e * carX, y: c.vertical, z: hz + e * carZ };
}

/**
 * windAt over a roughness field (Spec 17): the same components as windComponents, with β read
 * for the direction of the wind at z_p over p (above the friction layer, where roughness doesn't
 * turn it), each shared factor computed once.
 */
// the swirl's shape at r_o depends only on the state: kept while its numbers stay the same (BL-025)
let ofN = NaN;
let ofAlpha = NaN;
let atRo = 0;

function windOverField(p: Vec3, s: TornadoState, f: RoughnessField): Vec3 {
  const dx = p.x - s.center.x;
  const dz = p.z - s.center.z;
  const r = Math.hypot(dx, dz);
  const zz = Math.max(p.y, 0);
  const R = Math.max(s.rMax, 1e-6);
  const n = outerReach(s);
  if (n !== ofN || s.alpha !== ofAlpha) {
    ofN = n;
    ofAlpha = s.alpha;
    atRo = Math.pow(1 / n, s.alpha);
  }
  flowOf(s);
  shapesAt(r / R);
  // tangentialProfile(r, …) for the swirl and for the carried wind's weight g, their power worked out once
  let vt: number;
  let g = 1;
  if (r <= R) vt = s.vMax * (r / R);
  else {
    const ro = n * R;
    if (r <= ro) {
      g = Math.pow(R / r, s.alpha);
      vt = s.vMax * g;
    } else {
      const tail = Math.pow(ro / r, OUTER_DECAY.exponent);
      g = atRo * tail;
      vt = s.vMax * atRo * tail;
    }
  }
  // overshootFactor(r, s), its exp kept: the ring's ψ = exp(−((r − R)/(0.5·R))²) is its 4th power
  const xo = (r - R) / R;
  const E = Math.exp(-xo * xo);
  const S = 1 + (s.overshoot - 1) * E;
  if (s.storm && r > s.rMax) carriedBy(g, p.x, p.z, s);
  else carriedAt(r, p.x, p.z, s);
  const cx = carX;
  const cz = carZ;
  // the slow inflow gives way to the storm's own wind as the carried wind does
  const gs = s.storm ? g : 1;
  const ux = r > 1e-9 ? dx / r : 0;
  const uz = r > 1e-9 ? dz / r : 0;
  const tx = s.rotation * uz;
  const tz = -s.rotation * ux;
  // Roughness only matters below z_p (vortex) and 10 m (carried wind).
  let beta = 0;
  if (zz < s.zPeak || zz < ENV_REFERENCE_HEIGHT) {
    const vtp = vt * S;
    const vrp = radialAtPeak(gs);
    const hx = vtp * tx + vrp * ux + cx;
    const hz = vtp * tz + vrp * uz + cz;
    beta = betaAt(f, p.x, p.z, Math.atan2(hz, hx));
  }
  // the profile's height part, shared with the suction vortices' h(R_max, z)
  const shape = zz < s.zPeak ? Math.pow(Math.max(zz / s.zPeak, PROFILE_EPSILON), beta) : Math.exp(-(zz - s.zPeak) / SWIRL_PROFILE.fade);
  const h = zz < s.zPeak ? S * shape : 1 + (S - 1) * shape;
  flowAt(zz, gs);
  const radial = floR;
  const vertical = floW;
  const sv = s.subvortices;
  const multi = !!sv && sv.weight > 0;
  let tangential = vt * h;
  if (multi) {
    const E2 = E * E;
    tangential *= RING_FROM_OVERSHOOT ? 1 - MULTI_VORTEX.share * sv!.weight * (E2 * E2) * vortexFade(zz, s.zPeak) : ringFactor(r, R, sv!.weight, zz, s.zPeak);
  }
  const e = p.y >= ENV_REFERENCE_HEIGHT ? 1 : Math.pow(Math.max(p.y / ENV_REFERENCE_HEIGHT, PROFILE_EPSILON), beta);
  let hx = r > 1e-9 ? tangential * tx + radial * ux : 0;
  let hz = r > 1e-9 ? tangential * tz + radial * uz : 0;
  if (multi) {
    // v3.0: the suction vortices, on the parent's height profile at the ring, with this β
    if (subvortexWind(sv!, dx, dz, r, zz, s.zPeak, s.vMax, s.rotation)) {
      const So = s.overshoot;
      const hR = zz < s.zPeak ? So * shape : 1 + (So - 1) * shape;
      hx += hR * SUB.x;
      hz += hR * SUB.z;
    }
  }
  return { x: hx + e * cx, y: vertical, z: hz + e * cz };
}

/** Wind tunnel wind at p (Spec 12): U10·envFactor(z) along the direction, plus the ramped vertical
 *  wind. Over a roughness field, β is read at p for the tunnel's direction (Spec 17). */
export function tunnelWind(p: Vec3, f: TunnelFlow, terrain: Terrain): Vec3 {
  const a = (f.dirDeg * Math.PI) / 180;
  const beta = isField(terrain) ? (p.y < ENV_REFERENCE_HEIGHT ? betaAt(terrain, p.x, p.z, -a) : 0) : terrain;
  const u = f.u10 * envFactor(p.y, beta);
  return { x: u * Math.cos(a), y: f.w * Math.min(Math.max(p.y, 0) / TUNNEL.wRampHeight, 1), z: -u * Math.sin(a) };
}
