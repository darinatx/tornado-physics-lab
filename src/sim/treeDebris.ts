/**
 * Tree debris into the sim's debris field (Spec 15 v1.2 §Debris): each tree event of a damage
 * step becomes its pieces, with the tree's wood and the tree as their source. An uprooted tree
 * whose fall reaches a house or slab is a hinged body in the heavy-debris world; one whose fall
 * reaches nothing is laid where the view's topple puts it.
 */
import { nearBlock } from "../core/blocks/contact";
import type { BlockBuilding } from "../core/blocks/types";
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
import type { DetailTree } from "./detailZone";
import type { Piece } from "../core/debris/piece";

type Q = [number, number, number, number];

/** The tree view's resting angle for a laid tree (rad; Spec 15 decision 10). */
const LAID = (82 * Math.PI) / 180;

/** Where trees near detailed houses go (Spec 15 v1.5): a detailed house's index (undefined for
 *  a house the detail zone doesn't have), and the engine's queue. */
export interface TreeRoute {
  index(b: Building): number | undefined;
  send(t: DetailTree, p: Piece): void;
}

/** One tree event's debris. `near` gives the houses near a point (the town's grid); `detail`
 *  sends a body that reaches a detailed house to its structure world. */
export function shedTreeDebris(field: DebrisField, stand: TreeStand, h: TreeHit, near: (x: number, z: number) => readonly Building[], detail?: TreeRoute, blocksNear?: (x: number, z: number) => readonly BlockBuilding[]): void {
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
    const pos = { x: t.x, y: st.snapZ, z: t.z };
    // Near a detailed house it could reach: a body in that house's world.
    const to = detail ? nearestWithin(t, body.stemLen + HEAVY.houseReach, near, (b) => detail.index(b) !== undefined) : null;
    const p = field.shedTree("treeTop", bodyDef("Tree top", body), pos, q, h.time, 1, src, { body, detail: to !== null });
    if (to && p.rigid) detail!.send({ index: detail!.index(to)!, id: p.id, body, pos: { ...pos }, q: [...q], vel: { x: 0, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 } }, p);
    return;
  }
  const body = fallenBody(i, t, st);
  const rp = rootPlate(t);
  const d = { x: Math.cos(dir), z: Math.sin(dir) };
  const at = { x: t.x + rp * d.x, y: 0, z: t.z + rp * d.z };
  // The hinge axis: up × fall, the body's z.
  const axis = { x: d.z, y: 0, z: -d.x };
  const reached = fallReach(t, st, at, near);
  if (reached.length || (blocksNear && fallReachesBlock(t, st, at, blocksNear))) {
    body.hinge = { at, axis };
    // Tipping over as a wall panel does (Spec 04 v2.4): its top moving at HEAVY.toppleSpeed.
    const w = HEAVY.toppleSpeed / t.height;
    const angVel = { x: axis.x * w, y: 0, z: axis.z * w };
    // Onto a detailed house: a body in its world.
    const to = detail ? reached.find((b) => detail.index(b) !== undefined) : undefined;
    const pos = { x: t.x, y: 0, z: t.z };
    const p = field.shedTree("fallenTree", bodyDef("Fallen tree", body), pos, q, h.time, 1, src, { body, angVel, detail: to !== undefined });
    if (to && p.rigid) detail!.send({ index: detail!.index(to)!, id: p.id, body, pos: { ...pos }, q: [...q], vel: { x: 0, y: 0, z: 0 }, angVel }, p);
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
  return fallReach(t, st, at, near, true).length > 0;
}

/** Whether its fall reaches a typed building (Spec 22), by points a metre apart along it. */
export function fallReachesBlock(t: TreeSpec, st: Pick<TreeState, "fallDir">, at: Vec3, near: (x: number, z: number) => readonly BlockBuilding[]): boolean {
  const cb = crownBase(t);
  for (let s = 0; s <= t.height; s++) {
    const x = at.x + Math.cos(st.fallDir) * s;
    const z = at.z + Math.sin(st.fallDir) * s;
    const r = (s < cb ? t.dbh : t.crownWidth) / 2 + TREE_DEBRIS.reachMargin;
    for (const b of near(x, z)) if (nearBlock(b, x, 0, z, r)) return true;
  }
  return false;
}

/** The houses an uprooted tree's fall reaches (as `fallReaches`), in the order found; only the
 *  first with `first`. */
export function fallReach(t: TreeSpec, st: Pick<TreeState, "fallDir">, at: Vec3, near: (x: number, z: number) => readonly Building[], first = false): Building[] {
  const out: Building[] = [];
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
      if (boxes.some((bx) => rectsOverlap(bx.c, d, bx.a, bx.b, { x: b.x, z: b.z }, u, hs.x, hs.z))) {
        out.push(b);
        if (first) return out;
      }
    }
  }
  return out;
}

/** The nearest house (by its slab) within `reach` of a point, among those `ok` accepts. */
function nearestWithin(p: { x: number; z: number }, reach: number, near: (x: number, z: number) => readonly Building[], ok: (b: Building) => boolean): Building | null {
  let best: Building | null = null;
  let bd = reach;
  const seen = new Set<Building>();
  // The grid's cells hold the houses within 3 m of them: look in the cells around, 25 m apart.
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++)
      for (const b of near(p.x + i * 25, p.z + j * 25)) {
        if (seen.has(b) || !ok(b)) continue;
        seen.add(b);
        const hs = slabHalf(b);
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const c = Math.cos(b.yaw);
        const sn = Math.sin(b.yaw);
        const lx = dx * c - dz * sn;
        const lz = dx * sn + dz * c;
        const d = Math.hypot(Math.max(Math.abs(lx) - hs.x, 0), Math.max(Math.abs(lz) - hs.z, 0));
        if (d < bd) (bd = d), (best = b);
      }
  return best;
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
export function bodyDef(label: string, b: TreeBody) {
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

export function axisAngle(a: Vec3, th: number): Q {
  const s = Math.sin(th / 2);
  return [a.x * s, a.y * s, a.z * s, Math.cos(th / 2)];
}

export function mul(a: Q, b: Q): Q {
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
