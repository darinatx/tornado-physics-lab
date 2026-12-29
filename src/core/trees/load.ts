/**
 * A tree's wind load and failure (Spec 15 §Wind load, §Failure): crown drag with ForestGALES
 * reconfiguration at the crown's centre of pressure, stem drag along the Spec 01 profile, the
 * base moment with P-Δ, bending stress up a linearly tapered stem, and the four damage modes.
 * Quasi-static. Pure.
 */
import { AIR_DENSITY } from "../../config/atmosphere";
import { LEAVES, TREES } from "../../config/trees";
import { leavesLeftAt, nextLeafWind } from "./leaves";
import { crownArea, crownCd, stemMass, treeMass } from "./tree";
import type { TreeSpec } from "./tree";

const G = 9.81;

/** Crown centre of pressure height (m). */
export const pressureZ = (t: Pick<TreeSpec, "height">): number => TREES.pressureHeight * t.height;

/** Crown drag force (N) at crown wind U (m/s), with `crownLeft` of the crown still on. */
export function crownForce(t: Pick<TreeSpec, "kind" | "height" | "crownWidth">, u: number, crownLeft = 1): number {
  return 0.5 * AIR_DENSITY * crownCd(t.kind, u) * crownArea(t) * crownLeft * u * u;
}

/**
 * Stem drag moment (N·m) about height z of the stem above it, for wind U(s) = Uc·(s/zc)^β
 * (Spec 01's profile below z_p) on a stem tapering linearly from DBH at the ground to 0 at H,
 * C_D 1.0: ∫_z^H ½ρ C_D d(s) U(s)² (s − z) ds, in closed form.
 */
export function stemMoment(t: Pick<TreeSpec, "dbh" | "height">, uc: number, beta: number, z = 0): number {
  const H = t.height;
  if (z >= H) return 0;
  const zc = pressureZ(t);
  const p = 2 * beta;
  // q(s) = a·(1 − s/H)·s^p, a = ½ρ C_D D Uc² zc^−p
  const a = 0.5 * AIR_DENSITY * TREES.stemCd * t.dbh * uc * uc * Math.pow(zc, -p);
  // ∫ (1 − s/H) s^p (s − z) ds = ∫ s^(p+1) − z s^p − s^(p+2)/H + z s^(p+1)/H
  const I = (k: number) => (Math.pow(H, k) - Math.pow(z, k)) / k; // ∫_z^H s^(k−1) ds
  return a * (I(p + 2) - z * I(p + 1) - I(p + 3) / H + (z * I(p + 2)) / H);
}

/** Moments and stresses at the tree's base and up its stem for one wind. */
export interface TreeLoad {
  /** Crown drag (N) and its moment at the base (N·m). */
  crownForce: number;
  crownMoment: number;
  /** Stem drag moment at the base (N·m). */
  stemMoment: number;
  /** P-Δ moment at the base (N·m): the tree's weight on its bent shape. */
  pDelta: number;
  /** Total base moment (N·m). */
  baseMoment: number;
  /** Peak bending stress on the stem (Pa) and its height (m). */
  peakStress: number;
  peakZ: number;
  /** Deflection at the crown's centre (m). */
  deflection: number;
}

// Scratch arrays for the step profile (reused: the load is computed one tree at a time).
let cap = 0;
let zs = new Float64Array(0);
let mw = new Float64Array(0);
let mp = new Float64Array(0);
let ys = new Float64Array(0);
let ms = new Float64Array(0);
function ensure(n: number): void {
  if (n <= cap) return;
  cap = n;
  zs = new Float64Array(n);
  mw = new Float64Array(n);
  mp = new Float64Array(n);
  ys = new Float64Array(n);
  ms = new Float64Array(n);
}

/** Mass of a cone stem (mass mStem, height H) below height z: m(1 − (1 − z/H)³). */
function coneBelow(mStem: number, H: number, z: number): number {
  return mStem * (1 - Math.pow(1 - Math.min(z, H) / H, 3));
}

/** Deflection ys of nodes zs under moments mw + mp: θ' = κ = M / EI, y' = θ (trapezoid),
 *  clamped base, with EI per node from the tree's geometry. (Module functions, not closures per
 *  tree: slice C cost.) */
function deflect(n: number, EI: Float64Array, dz: number): void {
  let th = 0;
  let y = 0;
  let kPrev = 0;
  ys[0] = 0;
  for (let i = 0; i < n; i++) {
    const k = (mw[i]! + mp[i]!) / EI[i]!;
    if (i > 0) {
      const thNew = th + 0.5 * (k + kPrev) * dz;
      y += 0.5 * (th + thNew) * dz;
      th = thNew;
      ys[i] = y;
    }
    kPrev = k;
  }
}

/** P-Δ at node i: the weight above on its offset from node i, Σ_{j>i} m_j (y_j − y_i), from
 *  suffix sums of m and m·y. */
function pDelta(n: number): void {
  let s0 = 0;
  let s1 = 0;
  for (let i = n - 1; i >= 0; i--) {
    mp[i] = G * (s1 - ys[i]! * s0);
    s0 += ms[i]!;
    s1 += ms[i]! * ys[i]!;
  }
}

/** A tree's stem nodes, fixed by its geometry (Spec 15 §Cost, v1.10): heights, lumped masses,
 *  EI and πd³ per node. Kept for the trees whose full load was computed last (most never are): those the storm has passed long ago go. */
interface StemNodes {
  n: number;
  dz: number;
  zs: Float64Array;
  ms: Float64Array;
  EI: Float64Array;
  pid3: Float64Array;
}
const MOST_NODES = 8192;
/** This many of the last ones, and those before them that were asked for again. */
let nodes = new Map<object, StemNodes>();
let older = new Map<object, StemNodes>();
function keepNodes(t: object, g: StemNodes): StemNodes {
  if (nodes.size >= MOST_NODES) [older, nodes] = [nodes, new Map()];
  nodes.set(t, g);
  return g;
}

function stemNodes(t: Pick<TreeSpec, "kind" | "dbh" | "height" | "crownWidth">): StemNodes {
  const had = nodes.get(t);
  if (had) return had;
  const old = older.get(t);
  if (old) return keepNodes(t, old);
  const H = t.height;
  const D = t.dbh;
  const zc = pressureZ(t);
  const E = TREES.wood[t.kind].e;
  // Nodes every 1 m from the ground to the crown's centre (the deflection is followed to z_c;
  // above it the stem and crown move with z_c's slope).
  const n = Math.max(2, Math.ceil(zc) + 1);
  const zs = new Float64Array(n);
  const ms = new Float64Array(n);
  const EI = new Float64Array(n);
  const pid3 = new Float64Array(n);
  for (let i = 0; i < n; i++) zs[i] = (zc * i) / (n - 1);
  // Weights: the stem as a cone scaled to its form-factor mass, lumped at the nodes; the stem
  // above z_c and the branches (whole-tree wood less the stem) at z_c.
  const mStem = stemMass(t);
  const mBranch = Math.max(0, treeMass(t) - mStem);
  // Mass of the cone stem below height z: m(1 − (1 − z/H)³).
  for (let i = 0; i < n; i++) {
    const za = i === 0 ? 0 : (zs[i]! + zs[i - 1]!) / 2;
    const zb = i === n - 1 ? zs[i]! : (zs[i]! + zs[i + 1]!) / 2;
    ms[i] = coneBelow(mStem, H, zb) - coneBelow(mStem, H, za);
  }
  ms[n - 1] = ms[n - 1]! + (mStem - coneBelow(mStem, H, zc)) + mBranch;
  for (let i = 0; i < n; i++) {
    const d = D * (1 - zs[i]! / H);
    EI[i] = E * ((Math.PI * d ** 4) / 64);
    pid3[i] = Math.PI * d * d * d;
  }
  return keepNodes(t, { n, dz: zc / (n - 1), zs, ms, EI, pid3 });
}

/**
 * The full load at crown wind Uc (m/s) and stem profile exponent β: moments at 1 m steps up the
 * stem, deflection by integrating the curvature M/EI twice (two passes, the second with P-Δ),
 * and σ(z) = 32M/(πd³).
 */
export function treeLoad(t: Pick<TreeSpec, "kind" | "dbh" | "height" | "crownWidth">, uc: number, beta: number, crownLeft = 1): TreeLoad {
  const H = t.height;
  const D = t.dbh;
  const zc = pressureZ(t);
  const F = crownForce(t, uc, crownLeft);
  const g = stemNodes(t);
  const n = g.n;
  const dz = g.dz;
  ensure(n);
  zs.set(g.zs);
  ms.set(g.ms);
  // Wind moment at each node: the crown's, and the stem's in closed form (stemMoment, with
  // H's powers once and one pow per node).
  const p = 2 * beta;
  const a = 0.5 * AIR_DENSITY * TREES.stemCd * D * uc * uc * Math.pow(zc, -p);
  const k1 = p + 1;
  const k2 = p + 2;
  const k3 = p + 3;
  const Hp = Math.pow(H, p);
  const H1 = Hp * H;
  const H2 = H1 * H;
  const H3 = H2 * H;
  for (let i = 0; i < n; i++) {
    const z = zs[i]!;
    const zp = z > 0 ? Math.pow(z, p) : p === 0 ? 1 : 0;
    const z1 = zp * z;
    const z2 = z1 * z;
    const z3 = z2 * z;
    const I1 = (H1 - z1) / k1;
    const I2 = (H2 - z2) / k2;
    const I3 = (H3 - z3) / k3;
    mw[i] = F * (zc - z) + a * (I2 - z * I1 - I3 / H + (z * I2) / H);
    mp[i] = 0;
  }
  deflect(n, g.EI, dz);
  pDelta(n);
  deflect(n, g.EI, dz);
  pDelta(n);
  let peak = 0;
  let peakZ = 0;
  const pid3 = g.pid3;
  for (let i = 0; i < n; i++) {
    const s = (32 * (mw[i]! + mp[i]!)) / pid3[i]!;
    if (s > peak) {
      peak = s;
      peakZ = zs[i]!;
    }
  }
  const stem0 = mw[0]! - F * zc;
  return {
    crownForce: F,
    crownMoment: F * zc,
    stemMoment: stem0,
    pDelta: mp[0]!,
    baseMoment: F * zc + stem0 + mp[0]!,
    peakStress: peak,
    peakZ,
    deflection: ys[n - 1]!,
  };
}

/** Uprooting capacity (N·m): C_reg × stem mass. */
export const uprootCapacity = (t: Pick<TreeSpec, "kind" | "dbh" | "height" | "creg">): number => t.creg * stemMass(t);

/** Snapping capacity (Pa): MOR × knot factor. */
export const snapCapacity = (t: Pick<TreeSpec, "kind" | "mor">): number => t.mor * TREES.knot[t.kind];

export type TreeMode = "standing" | "uprooted" | "snapped";

/** A tree's damage state (Spec 15 §Failure). */
export interface TreeState {
  /** DI 27/28 DOD 0–5. */
  dod: number;
  mode: TreeMode;
  /** Share of the still-air crown area still on it. */
  crownLeft: number;
  /** Share of its leaves still on it, in eighths (Spec 15 v1.8; view only, decision 24). */
  leafLeft: number;
  /** Wind at failure (m/s, crown centre), direction the tree fell (rad, from +X toward +Z), time
   *  (s); snap height (m). */
  failWind: number;
  fallDir: number;
  failTime: number;
  snapZ: number;
  /** Peak crown wind seen (m/s). */
  peakWind: number;
  /** Lean at the crown centre in the last load (m; view). */
  lean: number;
  leanDir: number;
  /** A fallen tree or snapped top moving as a rigid body (Spec 15 v1.2): its pose (body origin
   *  at the stem's foot: x, y, z, then the quaternion), or null. */
  body: [number, number, number, number, number, number, number] | null;
}

export function newTreeState(): TreeState {
  return { dod: 0, mode: "standing", crownLeft: 1, leafLeft: 1, failWind: 0, fallDir: 0, failTime: -1, snapZ: 0, peakWind: 0, lean: 0, leanDir: 0, body: null };
}

/**
 * A lower bound on the crown wind at which this tree can fail mechanically (m/s): below it the
 * full load needn't be computed. The load at the bound is checked against both capacities with
 * the stem profile most severe for each (β 0: all the stem sees the crown wind), less a margin
 * for P-Δ (ForestGALES: ≤ 1.136 at failure; 1.3 here, checked by TREE-02), and with the whole
 * crown (losses only lower the load).
 */
export function failBound(t: TreeSpec): number {
  const L = treeLoad(t, 30, 0);
  // Above U_max the drag coefficient is constant, so the load scales with U².
  const uUp = Math.sqrt(uprootCapacity(t) / ((1.3 * L.baseMoment) / 900));
  const uSnap = Math.sqrt(snapCapacity(t) / ((1.3 * L.peakStress) / 900));
  const b = Math.min(uUp, uSnap);
  // Below U_max the crown's load grows only as U^(2−N) (reconfiguration) and the stem's as U²:
  // the load at U is at most the load at U_max × (U/U_max)^(2−N), which bounds U from below.
  const { uMax, n } = TREES.drag[t.kind];
  return b >= uMax ? b : uMax * Math.pow(b / uMax, 2 / (2 - n));
}

/** Deflection at the crown centre per newton of crown drag (m/N), from the full load at 30 m/s. */
export function compliance(t: Pick<TreeSpec, "kind" | "dbh" | "height" | "crownWidth">): number {
  const L = treeLoad(t, 30, 0.2);
  return L.deflection / L.crownForce;
}

/** Crown loss at each DOD (Spec 15): DOD 1 −15%, DOD 2 −30% of the still-air area in all. */
export const crownLeftAt = (dod: number): number => (dod >= 2 ? 1 - TREES.branchLoss : dod >= 1 ? 1 - TREES.limbLoss : 1);

/** What happened to a tree in one step (for debris and the record). */
export type TreeEvent = "limbs" | "branches" | "uprooted" | "snapped" | "debarked";

/**
 * One damage step for a standing (or failed, for DOD 5) tree: crown wind w (m/s, horizontal
 * components), stem exponent β, the tree's precomputed bound. Returns the events, in order.
 */
/**
 * The crown wind at which this tree fails mechanically with its whole crown (m/s), 0.5% on the safe side, for the wind profile most severe for it (v1.21).
 * `from`: a wind that can't break it (`failBound`). Its load is convex in β, so one end of β's range is the worst.
 */
export function failWind(t: TreeSpec, from: number): number {
  const up = uprootCapacity(t);
  const snap = snapCapacity(t);
  const holds = (u: number) =>
    [0, FAIL_BETA].every((beta) => {
      const L = treeLoad(t, u, beta);
      return L.baseMoment <= up && L.peakStress <= snap;
    });
  let lo = from;
  let hi = 2 * from;
  if (holds(hi)) return hi;
  while (hi - lo > 0.002 * from) {
    const m = (lo + hi) / 2;
    if (holds(m)) lo = m;
    else hi = m;
  }
  return Math.max(from, 0.995 * lo);
}
/** Steeper than any wind profile near the ground (–; Spec 17's β stays below it). */
const FAIL_BETA = 0.6;

export function stepTree(t: TreeSpec, s: TreeState, wx: number, wz: number, beta: number, bound: number, time: number, out: TreeEvent[], compliance = 0): void {
  const u = Math.hypot(wx, wz);
  if (u > s.peakWind) s.peakWind = u;
  // Leaves (v1.8): by the peak, an eighth at a time.
  if (s.leafLeft > 0 && u >= nextLeafWind(t, Math.round((1 - s.leafLeft) * LEAVES.levels))) s.leafLeft = leavesLeftAt(t, s.peakWind);
  if (s.mode !== "standing") {
    if (s.dod < 5 && u >= TREES.dod5[t.kind]) {
      s.dod = 5;
      s.leafLeft = 0;
      out.push("debarked");
    }
    return;
  }
  if (s.dod < 1 && u >= t.uLimbs) {
    s.dod = 1;
    s.crownLeft = crownLeftAt(1);
    out.push("limbs");
  }
  if (s.dod < 2 && u >= t.uBranches) {
    if (s.dod < 1) out.push("limbs");
    s.dod = 2;
    s.crownLeft = crownLeftAt(2);
    out.push("branches");
  }
  if (u < bound) {
    // Below the bound only the lean is wanted (view): the deflection scales with the crown's
    // drag (the stem's and P-Δ's shares change little), from the tree's compliance.
    s.lean = compliance * crownForce(t, u, s.crownLeft);
    s.leanDir = Math.atan2(wz, wx);
    return;
  }
  const L = treeLoad(t, u, beta, s.crownLeft);
  s.lean = L.deflection;
  s.leanDir = Math.atan2(wz, wx);
  const ru = L.baseMoment / uprootCapacity(t);
  const rs = L.peakStress / snapCapacity(t);
  if (ru <= 1 && rs <= 1) return;
  // Whichever load passed its capacity further fails first.
  s.mode = ru >= rs ? "uprooted" : "snapped";
  s.dod = s.mode === "uprooted" ? 3 : 4;
  s.failWind = u;
  s.fallDir = Math.atan2(wz, wx);
  s.failTime = time;
  s.snapZ = s.mode === "snapped" ? L.peakZ : 0;
  s.lean = 0;
  out.push(s.mode);
}
