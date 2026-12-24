/**
 * What a tree sheds and drops (Spec 15 v1.2 §Debris): twigs, branches, a snapped top and an
 * uprooted tree, each with the tree's own wood, so the debris ledger balances (TREE-07). Pure:
 * no Three.js, no shared random stream (draws come from the tree's own seed).
 */
import { PLATE } from "../../config/structure";
import { TREES, TREE_DEBRIS } from "../../config/trees";
import { rod } from "../../config/debris";
import type { DebrisKindDef } from "../../config/debris";
import type { Vec3 } from "../math/vec";
import { qrot } from "../structure/framing";
import { crownArea, crownBase, crownLength, stemMass, treeMass } from "./tree";
import type { TreeSpec } from "./tree";
import type { TreeState } from "./load";

/** Pieces a tree sheds get this source id: below every house's (−2 − the tree's index). */
export const treeSource = (index: number): number => -2 - index;
/** The tree index of a source id, or −1 for a house or the launcher. */
export const treeOfSource = (source: number): number => (source <= -2 && source > POLE_SOURCE ? -2 - source : -1);
/** Power poles' (Spec 23): below every tree's. */
const POLE_SOURCE = -1e8;
export const poleSource = (index: number): number => POLE_SOURCE - index;

/** Branch wood (kg): the tree's wood less its stem. */
export const branchWood = (t: Pick<TreeSpec, "kind" | "dbh" | "height">): number => treeMass(t) - stemMass(t);

/** Wood shed at DOD 1 (limbs) and DOD 2 (branches) (kg): the share of crown area each removes. */
export function shedWood(t: Pick<TreeSpec, "kind" | "dbh" | "height">, event: "limbs" | "branches"): number {
  const share = event === "limbs" ? TREES.limbLoss : TREES.branchLoss - TREES.limbLoss;
  return branchWood(t) * share;
}

/** Share of the stem's mass above height z (its taper a cone: (1 − z/H)³). */
export const stemAbove = (H: number, z: number): number => Math.pow(Math.max(0, 1 - z / H), 3);

/**
 * A tree or top as a rigid body (Spec 15 v1.2): body frame x along the stem from its foot (the
 * trunk's base, or the break), two boxes, and the hinge of an uprooted tree. Masses in kg, m.
 */
export interface TreeBody {
  /** Tree index (for the view); −1 for a power pole (Spec 23), which has its own. */
  tree: number;
  pole?: number;
  /** Stem: length, diameter at its foot, mass. */
  stemLen: number;
  stemDia: number;
  stemMass: number;
  /** Crown: from `crownFrom` along the stem for `crownLen`, `crownWidth` across, mass. */
  crownFrom: number;
  crownLen: number;
  crownWidth: number;
  crownMass: number;
  /** Crown drag area (m², C_D at U_max × frontal area left). */
  crownCda: number;
  /** Crown shape: a cone (pine) or a diamond (hardwood), as drawn. */
  pine: boolean;
  /** An uprooted tree's hinge: the root plate's lee edge (world point) and the hinge axis
   *  (world, horizontal, across the fall). */
  hinge?: { at: Vec3; axis: Vec3 };
}

/** The stem's box in the body frame (x along the stem from its foot): center, half extents. */
export function stemBox(b: TreeBody): { c: Vec3; h: Vec3 } {
  return { c: { x: b.stemLen / 2, y: 0, z: 0 }, h: { x: b.stemLen / 2, y: b.stemDia / 2, z: b.stemDia / 2 } };
}

/** The crown's hull in the body frame, as drawn: a diamond (hardwood: tips on the stem, widest
 *  at mid-crown) or a cone (pine: widest at its base); empty with no crown left. */
export function crownHull(b: TreeBody): Vec3[] {
  if (!(b.crownLen > 0 && b.crownMass > 0)) return [];
  const r = b.crownWidth / 2;
  const x0 = b.crownFrom;
  const x1 = b.crownFrom + b.crownLen;
  const xr = b.pine ? x0 : (x0 + x1) / 2;
  const ring = [{ x: xr, y: r, z: 0 }, { x: xr, y: -r, z: 0 }, { x: xr, y: 0, z: r }, { x: xr, y: 0, z: -r }];
  return b.pine ? [...ring, { x: x1, y: 0, z: 0 }] : [{ x: x0, y: 0, z: 0 }, ...ring, { x: x1, y: 0, z: 0 }];
}

/** The crown in slices along the stem, world: each one's middle, and the half extents of a box round it in the body's axes
 *  (what a fallen tree's crown lies on: Spec 15 v1.19, decision 34). */
export function crownSlices(pos: Vec3, q: [number, number, number, number], b: TreeBody): { at: Vec3; half: Vec3 }[] {
  if (!(b.crownLen > 0 && b.crownMass > 0)) return [];
  const n = 6;
  const wide = (k: number): number => (b.crownWidth / 2) * (b.pine ? 1 - k / n : 1 - Math.abs((2 * k) / n - 1));
  return Array.from({ length: n }, (_, k) => {
    const c = qrot(q, { x: b.crownFrom + (b.crownLen * (k + 0.5)) / n, y: 0, z: 0 });
    // (The ring's corners are on the body's y and z axes. The widest ring is where two slices meet.)
    const r = Math.max(wide(k), wide(k + 1));
    return { at: { x: pos.x + c.x, y: pos.y + c.y, z: pos.z + c.z }, half: { x: b.crownLen / n / 2, y: r, z: r } };
  });
}

/** The crown hull's volume (m³): an octahedron cl·cw²/6, or a square pyramid cl·cw²/6. */
export const crownVolume = (b: TreeBody): number => (b.crownLen * b.crownWidth * b.crownWidth) / 6;

/** The body's mass (kg). */
export const bodyMass = (b: TreeBody): number => b.stemMass + b.crownMass;

/** Crown drag area for the wind (m²): ForestGALES C_D at U_max on the frontal area left. */
function crownCdaOf(t: Pick<TreeSpec, "kind" | "height" | "crownWidth">, share: number): number {
  const d = TREES.drag[t.kind];
  return d.c * Math.pow(d.uMax, -d.n) * crownArea(t) * share;
}

/** An uprooted tree as a body: the whole stem and the branch wood still on it. */
export function fallenBody(index: number, t: TreeSpec, s: Pick<TreeState, "crownLeft">): TreeBody {
  const cl = crownLength(t);
  return {
    tree: index,
    stemLen: t.height,
    stemDia: t.dbh,
    stemMass: stemMass(t),
    crownFrom: crownBase(t),
    crownLen: cl,
    crownWidth: t.crownWidth,
    crownMass: branchWood(t) * s.crownLeft,
    crownCda: crownCdaOf(t, s.crownLeft),
    pine: t.kind === "pine",
  };
}

/** A snapped top as a body: the stem above the break and the crown's wood above it; the stub
 *  and the crown below the break stay standing. */
export function topBody(index: number, t: TreeSpec, s: Pick<TreeState, "crownLeft" | "snapZ">): TreeBody {
  const z = s.snapZ;
  const H = t.height;
  const cb = crownBase(t);
  const cl = crownLength(t);
  const above = Math.min(1, Math.max(0, (H - z) / cl));
  return {
    tree: index,
    stemLen: H - z,
    stemDia: t.dbh * (1 - z / H),
    stemMass: stemMass(t) * stemAbove(H, z),
    crownFrom: Math.max(0, cb - z),
    crownLen: cl * above,
    crownWidth: t.crownWidth,
    crownMass: branchWood(t) * s.crownLeft * above,
    crownCda: crownCdaOf(t, s.crownLeft * above),
    pine: t.kind === "pine",
  };
}

/** What stays standing of a snapped tree (kg): the stub and the crown below the break. */
export function stubMass(t: TreeSpec, s: Pick<TreeState, "crownLeft" | "snapZ">): number {
  return stemMass(t) * (1 - stemAbove(t.height, s.snapZ)) + branchWood(t) * s.crownLeft * (1 - Math.min(1, Math.max(0, (t.height - s.snapZ) / crownLength(t))));
}

/**
 * The body's wind plates (Spec 15 v1.2, decision 14), body frame: the stem's two long faces at
 * its C_D, and the crown as three orthogonal plates each of its drag area, all as `rigidAero`
 * plates (whose force is PLATE.normalCoeff × ½ρ v_n² × area).
 */
export function bodyPlates(b: TreeBody): { id: number; pos: Vec3; n: Vec3; area: number; ext: { a: Vec3; b: Vec3; la: number; lb: number } | null }[] {
  const k = 1 / PLATE.normalCoeff;
  const sc = { x: b.stemLen / 2, y: 0, z: 0 };
  const stem = b.stemLen * b.stemDia * TREES.stemCd * k;
  const X = { x: 1, y: 0, z: 0 };
  const Y = { x: 0, y: 1, z: 0 };
  const Z = { x: 0, y: 0, z: 1 };
  type Plate = { id: number; pos: Vec3; n: Vec3; area: number; ext: { a: Vec3; b: Vec3; la: number; lb: number } | null };
  const out: Plate[] = [
    { id: 0, pos: sc, n: Y, area: stem, ext: { a: X, b: Z, la: b.stemLen, lb: b.stemDia } },
    { id: 1, pos: sc, n: Z, area: stem, ext: { a: X, b: Y, la: b.stemLen, lb: b.stemDia } },
  ];
  if (b.crownCda > 0) {
    const cc = { x: b.crownFrom + b.crownLen / 2, y: 0, z: 0 };
    const a = b.crownCda * k;
    out.push({ id: 2, pos: cc, n: X, area: a, ext: null }, { id: 3, pos: cc, n: Y, area: a, ext: null }, { id: 4, pos: cc, n: Z, area: a, ext: null });
  }
  return out;
}

/** The leafy twig spray (Spec 15 v1.2). */
export const twigDef = (): DebrisKindDef => rod("Twigs", TREE_DEBRIS.twig.dims[0], TREE_DEBRIS.twig.dims[1], TREE_DEBRIS.twig.dims[2], TREE_DEBRIS.twig.mass);

/** A branch of seeded diameter and length (green wood, bare). */
export function branchDef(t: Pick<TreeSpec, "kind">, rng: () => number): DebrisKindDef {
  const [d0, d1] = TREE_DEBRIS.branchDia;
  const [l0, l1] = TREE_DEBRIS.branchLen;
  const d = d0 + rng() * (d1 - d0);
  const L = l0 + rng() * (l1 - l0);
  return rod("Branch", L, d, d, (Math.PI / 4) * d * d * L * TREES.wood[t.kind].density);
}

/** A seeded point in the crown (world): within its radius about the stem, along its length. */
export function crownPoint(t: TreeSpec, rng: () => number): Vec3 {
  const r = (t.crownWidth / 2) * Math.sqrt(rng());
  const a = 2 * Math.PI * rng();
  return { x: t.x + r * Math.cos(a), y: crownBase(t) + crownLength(t) * rng(), z: t.z + r * Math.sin(a) };
}

/**
 * Orientation of a tree body at failure (x, y, z, w): body x up, body y along the fall
 * direction `dir` (rad, from +X toward +Z), body z = up × fall (the hinge axis).
 */
export function upright(dir: number): [number, number, number, number] {
  // Rotation matrix columns: x' = (0,1,0), y' = (c,0,s), z' = (s,0,−c).
  const c = Math.cos(dir);
  const s = Math.sin(dir);
  const m00 = 0, m01 = c, m02 = s;
  const m10 = 1, m11 = 0, m12 = 0;
  const m20 = 0, m21 = s, m22 = -c;
  const tr = m00 + m11 + m22;
  let x: number, y: number, z: number, w: number;
  if (tr > 0) {
    const S = Math.sqrt(tr + 1) * 2;
    w = 0.25 * S;
    x = (m21 - m12) / S;
    y = (m02 - m20) / S;
    z = (m10 - m01) / S;
  } else if (m00 > m11 && m00 > m22) {
    const S = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / S;
    x = 0.25 * S;
    y = (m01 + m10) / S;
    z = (m02 + m20) / S;
  } else if (m11 > m22) {
    const S = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / S;
    x = (m01 + m10) / S;
    y = 0.25 * S;
    z = (m12 + m21) / S;
  } else {
    const S = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / S;
    x = (m02 + m20) / S;
    y = (m12 + m21) / S;
    z = 0.25 * S;
  }
  return [x, y, z, w];
}

/**
 * Points along a tree body's stem (its foot to its tip, nine), world: what the pass-through
 * checks follow for a tree or top (TREE-08), whose own position is only its foot.
 */
export function stemProbes(pos: Vec3, q: readonly number[], stemLen: number): Vec3[] {
  const [x, y, z, w] = q as [number, number, number, number];
  // The body's x axis in world.
  const ax = 1 - 2 * (y * y + z * z);
  const ay = 2 * (x * y + w * z);
  const az = 2 * (x * z - w * y);
  const out: Vec3[] = [];
  for (let k = 0; k <= 8; k++) {
    const s = (stemLen * k) / 8;
    out.push({ x: pos.x + s * ax, y: pos.y + s * ay, z: pos.z + s * az });
  }
  return out;
}
