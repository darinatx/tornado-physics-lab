/**
 * Test geometry: members' shapes as convex solids in house-local axes, and a separating-axis
 * overlap test (boxes and right-triangle prisms).
 */
import { qmul, qrot, shapePoints, type Member, type Shape } from "../src/core/structure/framing";
import type { Vec3 } from "../src/core/math/vec";

export interface Solid {
  pts: Vec3[];
  normals: Vec3[];
  edges: Vec3[];
  center: Vec3;
  radius: number;
}

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

export function solidOf(m: Pick<Member, "pos" | "q">, s: Shape): Solid {
  const pts = shapePoints(s).map((p) => {
    const r = qrot(m.q, p);
    return { x: m.pos.x + r.x, y: m.pos.y + r.y, z: m.pos.z + r.z };
  });
  const q = qmul(m.q, s.q);
  const ax = qrot(q, { x: 1, y: 0, z: 0 });
  const ay = qrot(q, { x: 0, y: 1, z: 0 });
  const az = qrot(q, { x: 0, y: 0, z: 1 });
  const normals = [ax, ay, az];
  const edges = [ax, ay, az];
  if (s.tri) {
    const a = s.tri.mirror ? -s.size[0] : s.size[0];
    const b = s.size[1];
    // Hypotenuse from (a, 0) to (0, b).
    const hyp = unit({ x: -a * ax.x + b * ay.x, y: -a * ax.y + b * ay.y, z: -a * ax.z + b * ay.z });
    edges.push(hyp);
    normals.push(unit(cross(hyp, az)));
  }
  const n = pts.length;
  const center = pts.reduce((c, p) => ({ x: c.x + p.x / n, y: c.y + p.y / n, z: c.z + p.z / n }), { x: 0, y: 0, z: 0 });
  const radius = Math.max(...pts.map((p) => Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)));
  return { pts, normals, edges, center, radius };
}

/** How deep two solids overlap along their least-overlapping axis (m); ≤ 0 if apart. */
export function overlapDepth(a: Solid, b: Solid): number {
  if (Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y, a.center.z - b.center.z) > a.radius + b.radius) return 0;
  const axes = [...a.normals, ...b.normals];
  for (const ea of a.edges) for (const eb of b.edges) {
    const c = cross(ea, eb);
    if (Math.hypot(c.x, c.y, c.z) > 1e-6) axes.push(unit(c));
  }
  let least = Infinity;
  for (const ax of axes) {
    let a0 = Infinity;
    let a1 = -Infinity;
    let b0 = Infinity;
    let b1 = -Infinity;
    for (const p of a.pts) {
      const d = dot(p, ax);
      a0 = Math.min(a0, d);
      a1 = Math.max(a1, d);
    }
    for (const p of b.pts) {
      const d = dot(p, ax);
      b0 = Math.min(b0, d);
      b1 = Math.max(b1, d);
    }
    const o = Math.min(a1, b1) - Math.max(a0, b0);
    if (o <= 0) return 0;
    least = Math.min(least, o);
  }
  return least;
}

/** Pairs of members (one of them in `which`) whose shapes overlap deeper than `tol` (m). */
export function memberOverlaps(members: readonly Member[], which: (m: Member) => boolean, tol = 0.002, skip?: (a: Member, b: Member) => boolean): { a: Member; b: Member; depth: number }[] {
  const solids = members.map((m) => m.collision.map((s) => solidOf(m, s)));
  const out: { a: Member; b: Member; depth: number }[] = [];
  for (const a of members) {
    if (!which(a)) continue;
    for (const b of members) {
      if (b.id === a.id || (which(b) && b.id < a.id) || skip?.(a, b)) continue;
      let worst = 0;
      for (const sa of solids[a.id]!) for (const sb of solids[b.id]!) worst = Math.max(worst, overlapDepth(sa, sb));
      if (worst > tol) out.push({ a, b, depth: worst });
    }
  }
  return out;
}
