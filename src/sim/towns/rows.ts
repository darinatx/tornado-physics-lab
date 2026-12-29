/** What the patterns of local streets share (Spec 24, Slice B): a piece of land and its sides, and streets side by side across it. */
import { TOWN_STREETS as T } from "../../config/towns";
import type { Point } from "../../core/terrain/roads";

/** One side of a piece of land: how far in its first street lies when homes back onto the side, and where streets may come out (m from the side's
 *  first corner). `line`: an old grid beyond has its street right on it. */
export interface Side {
  inset: number;
  doors: readonly number[];
  road: boolean;
  line?: boolean;
  /** Where streets come out on the main road from its other side: one from here right across from it, or well away. */
  across?: readonly number[];
  /** Where else one may come out: other places than the tile across the road takes for its own, so that the two never come out a few steps apart. */
  spare?: readonly number[];
}
/** Whether a street may come out here for those of the other side. */
export const facing = (side: Side, d: number): boolean => (side.across ?? []).every((o) => Math.abs(o - d) < 0.5 || Math.abs(o - d) >= T.opposite);

/** A piece of land: its first corner, its size, its sides west, east, north and south. */
export interface Land extends Point {
  w: number;
  h: number;
  sides: readonly [Side, Side, Side, Side];
}

export interface Frame {
  W: number;
  H: number;
  /** At u = 0, u = W, v = 0, v = H. */
  sides: readonly [Side, Side, Side, Side];
  at(u: number, v: number): Point;
  /** Told the least distance of two streets on it before any is laid: it bends no more than leaves room between them for homes on both sides. */
  keep?(gap: number): void;
}
export function frame(l: Land, turned: boolean): Frame {
  const [w, e, n, s] = l.sides;
  return turned
    ? { W: l.h, H: l.w, sides: [n, s, w, e], at: (u, v) => ({ x: l.x + v, z: l.z + u }) }
    : { W: l.w, H: l.h, sides: [w, e, n, s], at: (u, v) => ({ x: l.x + u, z: l.z + v }) };
}

/** Places from lo to hi, these among them, the rest about `pitch` apart. */
export function spread(lo: number, hi: number, fixed: readonly number[], pitch: number = T.rows): number[] {
  const pts = [lo];
  for (const f of [...fixed].sort((a, b) => a - b)) {
    if (f <= lo || f >= hi) continue;
    if (f - pts[pts.length - 1]! < T.rowsLeast) {
      if (pts.length > 1) continue;
      pts[0] = f;
    } else pts.push(f);
  }
  if (hi - pts[pts.length - 1]! >= T.rowsLeast) pts.push(hi);
  else if (!fixed.includes(pts[pts.length - 1]!)) pts[pts.length - 1] = hi;
  const out = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const n = Math.max(1, Math.min(Math.round((b - a) / pitch), Math.floor((b - a) / T.rowsLeast)));
    // (The given places themselves, to the last bit: they are looked for by it.)
    for (let k = 1; k < n; k++) out.push(a + ((b - a) * k) / n);
    out.push(b);
  }
  return out;
}

/** Those of these places that leave no two streets farther apart than homes on both can use: all of them, or as many as do. */
export function fitting(lo: number, hi: number, doors: readonly number[]): readonly number[] {
  const wide = (l: readonly number[]) => {
    const at = spread(lo, hi, l);
    // (Nor any land behind the first or the last that is much deeper than their lots.)
    const over = Math.max(at[0]! - lo, hi - at[at.length - 1]!) - T.rowsIn;
    return at.reduce((m, v, k) => (k ? Math.max(m, v - at[k - 1]!) : m), over > 0 ? T.rowsMost + over : 0);
  };
  let own = doors;
  while (own.length && wide(own) > T.rowsMost) {
    let best = own.slice(1);
    for (let k = 1; k < own.length; k++) {
      const less = own.filter((_, i) => i !== k);
      if (wide(less) < wide(best)) best = less;
    }
    own = best;
  }
  return own;
}

export interface Row {
  /** Its place at either end, and whether it comes out there. */
  a: number;
  b: number;
  outA: boolean;
  outB: boolean;
}
/** Rows from one end of the land to the other: as many at both, meeting the openings on either side where they can. */
export function rowsOf(lo: number, hi: number, doorsA: readonly number[], doorsB: readonly number[], loB = lo, hiB = hi, pitch: number = T.rows): Row[] {
  const near = (l: readonly number[], v: number) => l.some((d) => Math.abs(d - v) < 0.01);
  const a = spread(lo, hi, doorsA, pitch);
  const n = a.length;
  const b: (number | null)[] = a.map(() => null);
  b[0] = loB;
  b[n - 1] = hiB;
  for (const d of doorsB) {
    let k = 1;
    for (let i = 2; i < n - 1; i++) if (Math.abs(a[i]! - d) < Math.abs(a[k]! - d)) k = i;
    if (k < n - 1 && b[k] === null) {
      // (Only where the rows between keep room for their homes.)
      let p = k - 1;
      while (b[p] === null) p--;
      let q = k + 1;
      while (b[q] === null) q++;
      if ((d - b[p]!) / (k - p) >= T.rowsLeast && (b[q]! - d) / (q - k) >= T.rowsLeast) b[k] = d;
    }
  }
  for (let i = 1, p = 0; i < n; i++) {
    if (b[i] === null) continue;
    for (let k = p + 1; k < i; k++) b[k] = b[p]! + ((b[i]! - b[p]!) * (k - p)) / (i - p);
    p = i;
  }
  return a.map((v, i) => ({ a: v, b: b[i]!, outA: near(doorsA, v), outB: near(doorsB, b[i]!) }));
}

export const ease = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
