/**
 * A tree (Spec 15): size from its DBH by urban allometry, wood, crown, and what it adds to the
 * ground's roughness (Spec 17 v1.2). Pure: no Three.js, no shared random stream.
 */
import { LEAVES, TREES } from "../../config/trees";
import { createRng } from "../math/rng";
import type { TreeKind, TreeSetting } from "../../config/trees";

export interface TreeSpec {
  id: number;
  /** World position of the trunk's base (m). */
  x: number;
  z: number;
  kind: TreeKind;
  setting: TreeSetting;
  /** Diameter at breast height (m). */
  dbh: number;
  /** Height (m). */
  height: number;
  /** Crown width (m, still air). */
  crownWidth: number;
  /** Modulus of rupture (Pa), this tree's draw. */
  mor: number;
  /** Uprooting coefficient (N·m/kg of stem mass), this tree's draw. */
  creg: number;
  /** DOD 1 and DOD 2 winds at the crown (m/s), this tree's draws from the EF fragilities. */
  uLimbs: number;
  uBranches: number;
  /** Seed for the tree's own later draws (fall, debris). */
  seed: number;
  /** Leaf-stripping median (m/s, crown wind; Spec 15 v1.8), from the seed. */
  uLeaves: number;
}

/** Standard normal from two uniforms (Box–Muller, one value). */
export function normal(rng: () => number): number {
  const u = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** A lognormal draw with this median and COV. */
export function lognormal(rng: () => number, median: number, cov: number): number {
  const s = Math.sqrt(Math.log(1 + cov * cov));
  return median * Math.exp(s * normal(rng));
}

/** A lognormal fragility's draw from its median and 5–95% bounds (σ from the wider side). */
function fragility(rng: () => number, b: readonly [number, number, number]): number {
  const [m, lo, hi] = b;
  const s = Math.max(Math.log(m / lo), Math.log(hi / m)) / 1.645;
  return m * Math.exp(s * normal(rng));
}

/** Height and crown width (m) for a DBH (m), before scatter. */
export function allometry(kind: TreeKind, dbh: number): { height: number; crownWidth: number } {
  const a = TREES.allometry[kind];
  const d = dbh * 100;
  return { height: a.h[0] * Math.pow(d, a.h[1]), crownWidth: a.cw[0] * Math.pow(d, a.cw[1]) };
}

/** A tree of this kind at (x, z), every property drawn from rng (Spec 15). */
export function makeTree(id: number, x: number, z: number, kind: TreeKind, setting: TreeSetting, rng: () => number): TreeSpec {
  return treeThatFits(id, x, z, kind, setting, rng, () => true)!;
}

/** Draws of a tree beyond its size: two each for its wood's two strengths and its two fragilities, and its seed. */
const MORE_DRAWS = 9;
/** A tree, or null where one of its size doesn't fit: the rest of it isn't worked out then, only its draws are taken. */
export function treeThatFits(id: number, x: number, z: number, kind: TreeKind, setting: TreeSetting, rng: () => number, fits: (t: Pick<TreeSpec, "x" | "z" | "dbh" | "height" | "crownWidth">) => boolean): TreeSpec | null {
  const [d0, d1] = TREES.dbh;
  // Uniform in basal area: D² uniform.
  const dbh = Math.sqrt(d0 * d0 + rng() * (d1 * d1 - d0 * d0));
  const al = allometry(kind, dbh);
  const height = al.height * (1 + TREES.heightScatter * (rng() * 2 - 1));
  if (!fits({ x, z, dbh, height, crownWidth: al.crownWidth })) {
    for (let k = 0; k < MORE_DRAWS; k++) rng();
    return null;
  }
  const w = TREES.wood[kind];
  const mor = lognormal(rng, w.mor, TREES.morCov);
  const creg = lognormal(rng, TREES.creg[kind], TREES.cregCov);
  const uLimbs = fragility(rng, TREES.dod1[kind]);
  const uBranches = fragility(rng, TREES.dod2[kind]);
  const seed = Math.floor(rng() * 2 ** 31);
  return {
    id,
    x,
    z,
    kind,
    setting,
    dbh,
    height,
    crownWidth: al.crownWidth,
    mor,
    creg,
    uLimbs,
    uBranches,
    seed,
    uLeaves: leafMedian(kind, seed),
  };
}

/** A tree's leaf-stripping median (m/s, Spec 15 v1.8), from its seed on a stream no other draw
 *  uses (so adding it moved no other draw). */
export function leafMedian(kind: TreeKind, seed: number): number {
  return lognormal(createRng((seed ^ 0x1eaf5eed) >>> 0), LEAVES.median[kind], LEAVES.medianCov);
}

/** Crown length and the crown base's height (m). */
export const crownLength = (t: Pick<TreeSpec, "height">): number => TREES.crownLength * t.height;
export const crownBase = (t: Pick<TreeSpec, "height">): number => (1 - TREES.crownLength) * t.height;

/** Still-air frontal area of the crown (m², Spec 15 v1.7): a hardwood's rounded crown is an
 *  ellipse, π/4 × width × length; a pine's cone a triangle, ½ × width × length (i-Tree's crown
 *  shapes: broadleaves as ellipsoids, conifers as cones; Nowak 1996). */
export const crownArea = (t: Pick<TreeSpec, "kind" | "height" | "crownWidth">): number =>
  (t.kind === "pine" ? 0.5 : Math.PI / 4) * t.crownWidth * crownLength(t);

/** Plan area of the crown (m²): its circle. */
export const crownPlan = (t: Pick<TreeSpec, "crownWidth">): number => (Math.PI / 4) * t.crownWidth * t.crownWidth;

/** Projected area of the stem (m²), tapering linearly from DBH to zero at the top. */
export const stemArea = (t: Pick<TreeSpec, "dbh" | "height">): number => 0.5 * t.dbh * t.height;

/** Stem mass (kg): form factor × the DBH cylinder × green density. */
export const stemMass = (t: Pick<TreeSpec, "kind" | "dbh" | "height">): number =>
  TREES.formFactor * (Math.PI / 4) * t.dbh * t.dbh * t.height * TREES.wood[t.kind].density;

/** Whole-tree wood mass (kg): stem and branches, for the debris ledger. */
export const treeMass = (t: Pick<TreeSpec, "kind" | "dbh" | "height">): number =>
  TREES.wholeTree[t.kind] * (Math.PI / 4) * t.dbh * t.dbh * t.height * TREES.wood[t.kind].density;

/** Root plate radius (m): AS 4970's structural root zone from the trunk diameter. */
export const rootPlate = (t: Pick<TreeSpec, "dbh">): number => TREES.rootPlate[0] * Math.pow(t.dbh * 50, TREES.rootPlate[1]);

/** The crown's drag coefficient at wind speed U (m/s): ForestGALES, held outside 10–U_max. */
export function crownCd(kind: TreeKind, u: number): number {
  const d = TREES.drag[kind];
  const uu = Math.min(Math.max(u, TREES.dragUMin), d.uMax);
  return d.c * Math.pow(uu, -d.n);
}

/**
 * What a standing tree adds to the roughness (Spec 17 v1.2): frontal area C_D(10 m/s)·A_crown/1.2
 * plus its stem, no plan area; its height enters the mean height weighted by that frontal area.
 * `crownLeft` is the share of the crown still on it (limbs and branches lost).
 */
export function treeFrontal(t: Pick<TreeSpec, "kind" | "dbh" | "height" | "crownWidth">, crownLeft = 1): number {
  return (crownCd(t.kind, 10) * crownArea(t) * crownLeft) / TREES.macdonaldCd + stemArea(t);
}
