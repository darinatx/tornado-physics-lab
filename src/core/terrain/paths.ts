/**
 * Middle lines of roads (Spec 24, Slice B): chains of straights and arcs that run into each other, cut, joined and crossed exactly. Pure.
 */
import type { Curve, Point } from "./roads";

/** From (x, z) along heading h (rad, from +x toward +z), l m long, turning by k rad a meter (0: straight). */
export interface Piece {
  readonly x: number;
  readonly z: number;
  readonly h: number;
  readonly k: number;
  readonly l: number;
}
export type Path = readonly Piece[];
export interface Along extends Point {
  /** Heading there (rad). */
  h: number;
}
export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

const TAU = 2 * Math.PI;
/** An angle from −π to π. */
export const turnOf = (a: number): number => a - TAU * Math.round(a / TAU);

function on(p: Piece, s: number): Along {
  if (!p.k) return { x: p.x + s * Math.cos(p.h), z: p.z + s * Math.sin(p.h), h: p.h };
  const h = p.h + p.k * s;
  // (By the chord: exact, and no loss where the radius is large.)
  const c = (2 * Math.sin((p.k * s) / 2)) / p.k;
  const m = p.h + (p.k * s) / 2;
  return { x: p.x + c * Math.cos(m), z: p.z + c * Math.sin(m), h };
}

export const pathLength = (path: Path): number => {
  let l = 0;
  for (const p of path) l += p.l;
  return l;
};

/** The point s m along (before its start and past its end: straight on). */
export function pathAt(path: Path, s: number): Along {
  let left = s;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    if (left <= p.l || i === path.length - 1) {
      if (left >= 0 && left <= p.l) return on(p, left);
      const e = on(p, left < 0 ? 0 : p.l);
      const d = left < 0 ? left : left - p.l;
      return { x: e.x + d * Math.cos(e.h), z: e.z + d * Math.sin(e.h), h: e.h };
    }
    left -= p.l;
  }
  throw new Error("an empty path");
}
export const pathStart = (path: Path): Along => on(path[0]!, 0);
export const pathEnd = (path: Path): Along => on(path[path.length - 1]!, path[path.length - 1]!.l);

/** What lies between a and b m along it. */
export function cutPath(path: Path, a: number, b: number): Path {
  const out: Piece[] = [];
  let s = 0;
  for (const p of path) {
    const [u, v] = [Math.max(a - s, 0), Math.min(b - s, p.l)];
    s += p.l;
    if (v - u <= 1e-9) continue;
    out.push(u > 0 ? { ...on(p, u), k: p.k, l: v - u } : { x: p.x, z: p.z, h: p.h, k: p.k, l: v - u });
  }
  return out;
}

export function reversePath(path: Path): Path {
  const out: Piece[] = [];
  for (let i = path.length - 1; i >= 0; i--) {
    const p = path[i]!;
    const e = on(p, p.l);
    out.push({ x: e.x, z: e.z, h: e.h + Math.PI, k: -p.k, l: p.l });
  }
  return out;
}

export function pathBox(path: Path): Box {
  const b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const p of path) {
    // (An arc by its chord and how far it bulges.)
    const e = on(p, p.l);
    const pad = p.k ? Math.min(2 / Math.abs(p.k), (p.l * p.l * Math.abs(p.k)) / 8) : 0;
    b.x0 = Math.min(b.x0, Math.min(p.x, e.x) - pad);
    b.x1 = Math.max(b.x1, Math.max(p.x, e.x) + pad);
    b.z0 = Math.min(b.z0, Math.min(p.z, e.z) - pad);
    b.z1 = Math.max(b.z1, Math.max(p.z, e.z) + pad);
  }
  return b;
}
export const boxesMeet = (a: Box, b: Box, pad = 0): boolean => a.x0 <= b.x1 + pad && b.x0 <= a.x1 + pad && a.z0 <= b.z1 + pad && b.z0 <= a.z1 + pad;

/** How far along a piece the point nearest to (x, z) lies. */
export function nearestS(p: Piece, x: number, z: number): number {
  const [c, s] = [Math.cos(p.h), Math.sin(p.h)];
  const [dx, dz] = [x - p.x, z - p.z];
  if (!p.k) return Math.min(p.l, Math.max(0, dx * c + dz * s));
  // From the middle of its circle: the heading there is square to the way out.
  const [ux, uz] = [dx * p.k + s, dz * p.k - c];
  const a = turnOf(Math.atan2(ux, -uz) - p.h - (p.k * p.l) / 2) / p.k + p.l / 2;
  return Math.min(p.l, Math.max(0, a));
}

/** A piece with what asking how far away it is needs each time: its middle, and the way it starts (cosine and sine). */
export interface Seen {
  p: Piece;
  mid: Point;
  c: number;
  s: number;
}
export const seen = (p: Piece): Seen => ({ p, mid: on(p, p.l / 2), c: Math.cos(p.h), s: Math.sin(p.h) });
/** Distance from (x, z) to a piece (m), or any number over `most` where it is farther than that. */
export function awayFrom(o: Seen, x: number, z: number, most: number): number {
  const { p, mid } = o;
  // (No point of a piece is farther from its middle than half its length.)
  const [mx, mz, far] = [mid.x - x, mid.z - z, p.l / 2 + most + 1e-6];
  if (far < 0 || mx * mx + mz * mz >= far * far) return Infinity;
  if (!p.k) {
    const t = Math.min(p.l, Math.max(0, (x - p.x) * o.c + (z - p.z) * o.s));
    return Math.hypot(p.x + t * o.c - x, p.z + t * o.s - z);
  }
  const q = on(p, nearestS(p, x, z));
  return Math.hypot(q.x - x, q.z - z);
}

export interface Nearest extends Along {
  /** Distance (m), and how far along (m). */
  d: number;
  s: number;
}
/** The point of a path nearest to (x, z). */
export function nearestOnPath(path: Path, x: number, z: number): Nearest {
  let best: Nearest = { x: 0, z: 0, h: 0, d: Infinity, s: 0 };
  let s = 0;
  for (const p of path) {
    const t = nearestS(p, x, z);
    const q = on(p, t);
    const d = Math.hypot(q.x - x, q.z - z);
    if (d < best.d) best = { ...q, d, s: s + t };
    s += p.l;
  }
  return best;
}

/** How far along a piece a point of its own line or circle lies, or NaN past its ends. */
function sOf(p: Piece, x: number, z: number, eps: number): number {
  const [c, s] = [Math.cos(p.h), Math.sin(p.h)];
  const [dx, dz] = [x - p.x, z - p.z];
  const t = p.k ? turnOf(Math.atan2(dx * p.k + s, c - dz * p.k) - p.h - (p.k * p.l) / 2) / p.k + p.l / 2 : dx * c + dz * s;
  return t < -eps || t > p.l + eps ? NaN : Math.min(p.l, Math.max(0, t));
}

/** Where the lines or circles of two pieces meet. */
function meets(p: Piece, q: Piece): Point[] {
  if (!p.k && !q.k) {
    const [ax, az, bx, bz] = [Math.cos(p.h), Math.sin(p.h), Math.cos(q.h), Math.sin(q.h)];
    const det = ax * bz - az * bx;
    if (Math.abs(det) < 1e-9) return [];
    const t = ((q.x - p.x) * bz - (q.z - p.z) * bx) / det;
    return [{ x: p.x + t * ax, z: p.z + t * az }];
  }
  if (!p.k) return meets(q, p);
  const r = 1 / Math.abs(p.k);
  const m = { x: p.x - Math.sin(p.h) / p.k, z: p.z + Math.cos(p.h) / p.k };
  if (!q.k) {
    const [bx, bz] = [Math.cos(q.h), Math.sin(q.h)];
    const t = (m.x - q.x) * bx + (m.z - q.z) * bz;
    const f = { x: q.x + t * bx, z: q.z + t * bz };
    const h2 = r * r - (f.x - m.x) ** 2 - (f.z - m.z) ** 2;
    if (h2 < 0) return [];
    const h = Math.sqrt(h2);
    return [{ x: f.x + h * bx, z: f.z + h * bz }, { x: f.x - h * bx, z: f.z - h * bz }];
  }
  const R = 1 / Math.abs(q.k);
  const n = { x: q.x - Math.sin(q.h) / q.k, z: q.z + Math.cos(q.h) / q.k };
  const d = Math.hypot(n.x - m.x, n.z - m.z);
  if (d < 1e-9 || d > r + R || d < Math.abs(r - R)) return [];
  const a = (d * d + r * r - R * R) / (2 * d);
  const h = Math.sqrt(Math.max(0, r * r - a * a));
  const [ux, uz] = [(n.x - m.x) / d, (n.z - m.z) / d];
  return [{ x: m.x + a * ux - h * uz, z: m.z + a * uz + h * ux }, { x: m.x + a * ux + h * uz, z: m.z + a * uz - h * ux }];
}

export interface Crossing extends Point {
  /** How far along each (m), and the angle between them (rad, 0 to π/2). */
  s: number;
  t: number;
  angle: number;
}
/** Where two paths cross or touch, in order along the first. */
export function crossPaths(a: Path, b: Path, eps = 1e-6): Crossing[] {
  const out: Crossing[] = [];
  const boxes = b.map((q) => pathBox([q]));
  let s = 0;
  for (const p of a) {
    const bp = pathBox([p]);
    let t = 0;
    for (let j = 0; j < b.length; j++) {
      const q = b[j]!;
      if (boxesMeet(bp, boxes[j]!, eps))
        for (const m of meets(p, q)) {
          const [u, v] = [sOf(p, m.x, m.z, eps), sOf(q, m.x, m.z, eps)];
          if (Number.isNaN(u) || Number.isNaN(v)) continue;
          if (out.some((o) => Math.abs(o.s - s - u) < 0.01 && Math.abs(o.t - t - v) < 0.01)) continue;
          const g = Math.abs(turnOf(p.h + p.k * u - q.h - q.k * v));
          out.push({ x: m.x, z: m.z, s: s + u, t: t + v, angle: Math.min(g, Math.PI - g) });
        }
      t += q.l;
    }
    s += p.l;
  }
  return out.sort((x, y) => x.s - y.s);
}

/** The path through these points: straights, joined at each by an arc of radius r (its own where the point has one), as wide as the
 *  straights beside it allow. */
export function throughPoints(points: readonly (Point & { r?: number })[], r: number): Path {
  const out: Piece[] = [];
  const n = points.length;
  const heading = (i: number) => Math.atan2(points[i + 1]!.z - points[i]!.z, points[i + 1]!.x - points[i]!.x);
  const length = (i: number) => Math.hypot(points[i + 1]!.z - points[i]!.z, points[i + 1]!.x - points[i]!.x);
  let from: Point = points[0]!;
  let h = heading(0);
  for (let i = 1; i < n; i++) {
    const p = points[i]!;
    const straight = (to: Point) => {
      const l = (to.x - from.x) * Math.cos(h) + (to.z - from.z) * Math.sin(h);
      if (l > 1e-6) out.push({ x: from.x, z: from.z, h, k: 0, l });
    };
    if (i === n - 1) {
      straight(p);
      break;
    }
    const next = heading(i);
    const turn = turnOf(next - h);
    const tan = Math.tan(Math.abs(turn) / 2);
    // (Half of a straight for each of its two ends; all of the first and the last.)
    const t = Math.min((p.r ?? r) * tan, length(i - 1) * (i === 1 ? 0.98 : 0.5), length(i) * (i === n - 2 ? 0.98 : 0.5));
    if (Math.abs(turn) < 1e-4 || t < 1e-3) {
      straight(p);
      from = p;
    } else {
      const a = { x: p.x - t * Math.cos(h), z: p.z - t * Math.sin(h) };
      straight(a);
      const k = (Math.sign(turn) * tan) / t;
      out.push({ x: a.x, z: a.z, h, k, l: turn / k });
      from = { x: p.x + t * Math.cos(next), z: p.z + t * Math.sin(next) };
    }
    h = next;
  }
  return out;
}

/** The path `off` m to the right of another (left where negative): straights and arcs again. Where an arc's inside is narrower than that, nothing. */
export function offsetPath(path: Path, off: number): Path {
  const out: Piece[] = [];
  for (const p of path) {
    const f = 1 - p.k * off;
    if (f < 0.05) continue;
    out.push({ x: p.x - off * Math.sin(p.h), z: p.z + off * Math.cos(p.h), h: p.h, k: p.k / f, l: p.l * f });
  }
  return out;
}

/** The arc that joins the end of one path to the start of another where they meet at an angle, of radius r or as wide as `most` m of each
 *  allow; the two paths shortened, with it between them. */
export function joinPaths(a: Path, b: Path, r: number, mostA: number, mostB: number): Path {
  const [e, s] = [pathEnd(a), pathStart(b)];
  const turn = turnOf(s.h - e.h);
  if (Math.abs(turn) < 0.01) return [...a, ...b];
  // On straights the corner is exact; on arcs the two sides are cut back alike until an arc fits.
  const tan = Math.tan(Math.min(Math.abs(turn), 2.9) / 2);
  const t = Math.min(r * tan, mostA, mostB);
  const [la, lb] = [pathLength(a), pathLength(b)];
  const [p, q] = [pathAt(a, la - t), pathAt(b, t)];
  return [...cutPath(a, 0, la - t), ...biarc(p, q), ...cutPath(b, t, lb)];
}

/** Two arcs from one point and heading to another, touching both and each other. */
export function biarc(p: Along, q: Along): Piece[] {
  const v = { x: q.x - p.x, z: q.z - p.z };
  const [t1, t2] = [{ x: Math.cos(p.h), z: Math.sin(p.h) }, { x: Math.cos(q.h), z: Math.sin(q.h) }];
  const t = { x: t1.x + t2.x, z: t1.z + t2.z };
  const [vt, vv, tt] = [v.x * t.x + v.z * t.z, v.x * v.x + v.z * v.z, 2 * (1 - t1.x * t2.x - t1.z * t2.z)];
  let d: number;
  if (tt < 1e-9) {
    const w = v.x * t2.x + v.z * t2.z;
    d = Math.abs(w) < 1e-9 ? Infinity : vv / (4 * w);
  } else d = (-vt + Math.sqrt(Math.max(0, vt * vt + tt * vv))) / tt;
  if (!Number.isFinite(d) || d <= 0) return [{ x: p.x, z: p.z, h: Math.atan2(v.z, v.x), k: 0, l: Math.sqrt(vv) }];
  const m = { x: (p.x + q.x + d * (t1.x - t2.x)) / 2, z: (p.z + q.z + d * (t1.z - t2.z)) / 2 };
  const arc = (a: Along, to: Point): Piece => {
    const [dx, dz] = [to.x - a.x, to.z - a.z];
    const c = Math.hypot(dx, dz);
    const half = turnOf(Math.atan2(dz, dx) - a.h);
    if (Math.abs(half) < 1e-7) return { x: a.x, z: a.z, h: a.h, k: 0, l: c };
    const k = (2 * Math.sin(half)) / c;
    return { x: a.x, z: a.z, h: a.h, k, l: (2 * half) / k };
  };
  const one = arc(p, m);
  const two = arc({ ...m, h: one.h + one.k * one.l }, q);
  return [one, two].filter((o) => o.l > 1e-6);
}

/** A path as the road lookup's lines and arcs. */
export function curvesOf(path: Path): Curve[] {
  return path.map((p) => {
    const e = on(p, p.l);
    if (!p.k) return { kind: "line", a: { x: p.x, z: p.z }, b: { x: e.x, z: e.z } };
    const c = { x: p.x - Math.sin(p.h) / p.k, z: p.z + Math.cos(p.h) / p.k };
    const m = on(p, p.l / 2);
    const r = 1 / Math.abs(p.k);
    return { kind: "arc", c, r, mid: { x: (m.x - c.x) / r, z: (m.z - c.z) / r }, sweep: Math.abs(p.k * p.l) / 2 };
  });
}
