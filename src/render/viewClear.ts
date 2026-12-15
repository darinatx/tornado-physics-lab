/**
 * A start view that sees its subject past the trees (Spec 13 v1.2, LAB-21): the view turns about
 * the subject's vertical axis, and rises if it must, to the nearest one whose line to the subject
 * misses every standing tree's crown and stem.
 */
import type { Vec3 } from "../core/math/vec";
import { crownBase } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";

/** Clearance kept around a crown or stem (m). */
const MARGIN = 0.5;

/** Does the segment a→b pass through tree t (its crown as a cylinder of its width from its
 *  crown base to its top, its stem below)? */
export function treeBlocks(t: TreeSpec, a: Vec3, b: Vec3): boolean {
  const cb = crownBase(t);
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.max(2, Math.ceil(len / 0.5));
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const x = a.x + (b.x - a.x) * k;
    const y = a.y + (b.y - a.y) * k;
    const z = a.z + (b.z - a.z) * k;
    if (y < 0 || y > t.height + MARGIN) continue;
    const r = (y >= cb ? t.crownWidth / 2 : Math.max(t.dbh / 2, 0.15)) + MARGIN;
    if (Math.hypot(x - t.x, z - t.z) < r) return true;
  }
  return false;
}

/**
 * The nearest clear view to (eye, target) on `subject` (a point that must be visible): turned
 * about the subject by 0, ±8°, ±16°, … ±96°, at the eye's height and then 6, 12 and 24 m higher.
 * Only trees `standing` allows count. With none clear, the view is unchanged.
 */
export function clearView(
  eye: Vec3,
  target: Vec3,
  subject: Vec3,
  trees: readonly TreeSpec[],
  standing: (i: number) => boolean = () => true,
): { eye: Vec3; target: Vec3 } {
  // Only the trees near the line matter.
  const reach = Math.hypot(eye.x - subject.x, eye.z - subject.z) + 30;
  const near = trees.map((t, i) => ({ t, i })).filter(({ t, i }) => standing(i) && Math.hypot(t.x - subject.x, t.z - subject.z) < reach);
  const turn = (p: Vec3, a: number, lift: number): Vec3 => {
    const dx = p.x - subject.x;
    const dz = p.z - subject.z;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return { x: subject.x + dx * c - dz * s, y: p.y + lift, z: subject.z + dx * s + dz * c };
  };
  for (const lift of [0, 6, 12, 24])
    for (let k = 0; k <= 12; k++)
      for (const sign of k === 0 ? [1] : [1, -1]) {
        const a = (sign * k * 8 * Math.PI) / 180;
        const e = turn(eye, a, lift);
        if (near.some(({ t }) => treeBlocks(t, e, subject))) continue;
        return { eye: e, target: turn(target, a, 0) };
      }
  return { eye, target };
}
