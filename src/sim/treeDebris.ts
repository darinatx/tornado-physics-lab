/**
 * Tree debris into the sim's debris field (Spec 15 v1.2 §Debris): each tree event of a damage
 * step becomes its pieces, with the tree's wood and the tree as their source. An uprooted tree
 * whose fall reaches a house or slab is a hinged body in the heavy-debris world; one whose fall
 * reaches nothing is laid where the view's topple puts it.
 */
import { TREE_DEBRIS } from "../config/trees";
import type { Building } from "../core/damage/types";
import type { DebrisField } from "../core/debris/field";
import { slabHalf } from "../core/impact/envelope";
import type { Vec3 } from "../core/math/vec";
import { bodyMass, branchDef, crownPoint, fallenBody, shedWood, topBody, treeSource, twigDef, upright } from "../core/trees/debris";
import type { TreeBody } from "../core/trees/debris";
import { crownBase, crownLength, rootPlate } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";
import type { TreeState } from "../core/trees/load";
import { compact, HEAVY } from "../config/debris";
import { createRng } from "./rng";
import type { TreeHit, TreeStand } from "./trees";

type Q = [number, number, number, number];

/** The tree view's resting angle for a laid tree (rad; Spec 15 decision 10). */
const LAID = (82 * Math.PI) / 180;

/** One tree event's debris. `near` gives the houses near a point (the town's grid). */
export function shedTreeDebris(field: DebrisField, stand: TreeStand, h: TreeHit, near: (x: number, z: number) => readonly Building[]): void {
  const i = h.index;
  const t = stand.specs[i]!;
  const st = stand.states[i]!;
  const src = treeSource(i);
  const code = { limbs: 1, branches: 2, snapped: 3, uprooted: 4, debarked: 5 }[h.event];
  if (code === 5) return;
  // The tree's own draws for this event (not the field's stream).
  const rng = createRng((t.seed ^ Math.imul(code, 0x9e3779b1)) >>> 0);
  if (h.event === "limbs" || h.event === "branches") {
    const def = h.event === "limbs" ? twigDef() : branchDef(t, rng);
    const m = shedWood(t, h.event);
    field.shedTree(h.event === "limbs" ? "twig" : "branch", def, crownPoint(t, rng), randomQ(rng), h.time, m / def.mass, src);
    return;
  }
  const dir = st.fallDir;
  const q = upright(dir);
  if (h.event === "snapped") {
    const body = topBody(i, t, st);
    field.shedTree("treeTop", bodyDef("Tree top", body), { x: t.x, y: st.snapZ, z: t.z }, q, h.time, 1, src, { body });
    return;
  }
  const body = fallenBody(i, t, st);
  const rp = rootPlate(t);
  const d = { x: Math.cos(dir), z: Math.sin(dir) };
  const at = { x: t.x + rp * d.x, y: 0, z: t.z + rp * d.z };
  // The hinge axis: up × fall, the body's z.
  const axis = { x: d.z, y: 0, z: -d.x };
  if (fallReaches(t, st, at, near)) {
    body.hinge = { at, axis };
    // Tipping over as a wall panel does (Spec 04 v2.4): its top moving at HEAVY.toppleSpeed.
    const w = HEAVY.toppleSpeed / t.height;
    field.shedTree("fallenTree", bodyDef("Fallen tree", body), { x: t.x, y: 0, z: t.z }, q, h.time, 1, src, { body, angVel: { x: axis.x * w, y: 0, z: axis.z * w } });
    return;
  }
  // Laid where the topple puts it: turned about the hinge by the view's resting angle.
  const turn = axisAngle(axis, LAID);
  const base = rotate(turn, { x: t.x - at.x, y: 0, z: t.z - at.z });
  field.shedTree("fallenTree", bodyDef("Fallen tree", body), { x: at.x + base.x, y: base.y, z: at.z + base.z }, mul(turn, q), h.time, 1, src, { body, lay: true });
}

/**
 * Whether an uprooted tree's fall reaches a house: its lying stem and crown (two boxes along the
 * fall from the hinge, flat, TREE_DEBRIS.reachMargin wider) overlap a house's slab footprint.
 */
export function fallReaches(t: TreeSpec, st: Pick<TreeState, "fallDir">, at: Vec3, near: (x: number, z: number) => readonly Building[]): boolean {
  const d = { x: Math.cos(st.fallDir), z: Math.sin(st.fallDir) };
  const m = TREE_DEBRIS.reachMargin;
  const H = t.height;
  const cb = crownBase(t);
  const cl = crownLength(t);
  const boxes = [
    { c: { x: at.x + (d.x * H) / 2, z: at.z + (d.z * H) / 2 }, a: H / 2 + m, b: t.dbh / 2 + m },
    { c: { x: at.x + d.x * (cb + cl / 2), z: at.z + d.z * (cb + cl / 2) }, a: cl / 2 + m, b: t.crownWidth / 2 + m },
  ];
  const seen = new Set<Building>();
  // The houses near points along the fall and to either side of the crown (the grid's cells
  // hold the houses within 3 m of them).
  const side = t.crownWidth / 2 + m;
  const pts: { x: number; z: number }[] = [];
  for (let s = 0; s <= H + 5; s += 5) for (const o of [-side, 0, side]) pts.push({ x: at.x + d.x * s - d.z * o, z: at.z + d.z * s + d.x * o });
  for (const pt of pts) {
    for (const b of near(pt.x, pt.z)) {
      if (seen.has(b)) continue;
      seen.add(b);
      const hs = slabHalf(b);
      // The slab's axes in world: local x = (cos yaw, −sin yaw), local z = (sin yaw, cos yaw).
      const u = { x: Math.cos(b.yaw), z: -Math.sin(b.yaw) };
      for (const bx of boxes) if (rectsOverlap(bx.c, d, bx.a, bx.b, { x: b.x, z: b.z }, u, hs.x, hs.z)) return true;
    }
  }
  return false;
}

/** Two rectangles in the plane (center, unit axis, half lengths along it and across) overlap. */
function rectsOverlap(c1: { x: number; z: number }, u1: { x: number; z: number }, a1: number, b1: number, c2: { x: number; z: number }, u2: { x: number; z: number }, a2: number, b2: number): boolean {
  const dx = c2.x - c1.x;
  const dz = c2.z - c1.z;
  for (const n of [u1, { x: -u1.z, z: u1.x }, u2, { x: -u2.z, z: u2.x }]) {
    const r1 = a1 * Math.abs(u1.x * n.x + u1.z * n.z) + b1 * Math.abs(-u1.z * n.x + u1.x * n.z);
    const r2 = a2 * Math.abs(u2.x * n.x + u2.z * n.z) + b2 * Math.abs(-u2.z * n.x + u2.x * n.z);
    if (Math.abs(dx * n.x + dz * n.z) > r1 + r2) return false;
  }
  return true;
}

/** A body's piece def: its bounding box (length, crown width, stem diameter), its mass, and for
 *  the point model (no heavy world) its stem's and crown's drag. */
function bodyDef(label: string, b: TreeBody) {
  const def = compact(label, b.stemLen, b.crownWidth, b.stemDia, bodyMass(b));
  return { ...def, cda: b.crownCda + b.stemLen * b.stemDia };
}

function randomQ(rng: () => number): Q {
  const u1 = rng();
  const u2 = rng();
  const u3 = rng();
  const a = Math.sqrt(1 - u1);
  const c = Math.sqrt(u1);
  return [a * Math.sin(2 * Math.PI * u2), a * Math.cos(2 * Math.PI * u2), c * Math.sin(2 * Math.PI * u3), c * Math.cos(2 * Math.PI * u3)];
}

function axisAngle(a: Vec3, th: number): Q {
  const s = Math.sin(th / 2);
  return [a.x * s, a.y * s, a.z * s, Math.cos(th / 2)];
}

function mul(a: Q, b: Q): Q {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function rotate(q: Q, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v.z - z * v.y);
  const ty = 2 * (z * v.x - x * v.z);
  const tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + w * tx + (y * tz - z * ty), y: v.y + w * ty + (z * tx - x * tz), z: v.z + w * tz + (x * ty - y * tx) };
}
