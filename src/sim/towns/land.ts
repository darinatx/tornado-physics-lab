/**
 * The land of a tile that its streets and homes may use (Spec 24, Slice B: tiles on a plan): what highways and other uses leave. Streets are cut
 * where it ends, with a street along that line where it joins two or more of them.
 */
import { TILE, TOWN_STREETS as T } from "../../config/towns";
import { biarc, boxesMeet, cutPath, nearestOnPath, offsetPath, pathAt, pathBox, pathLength, reversePath, turnOf } from "../../core/terrain/paths";
import type { Along, Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import type { Cleared } from "./access";
import { facing } from "./rows";
import type { Side } from "./rows";
import type { Laid } from "./streetGraph";

/** A square piece of land that isn't for homes: its first corner and its side. */
export interface Other extends Point {
  size: number;
}

export class TileLand {
  /** Lines a street may run along: everywhere on them `at` is 0, or less where something else is in the way. */
  readonly borders: Path[] = [];
  constructor(
    private readonly x0: number,
    private readonly z0: number,
    readonly others: readonly Other[],
    private readonly homes: readonly Other[],
    private readonly cleared: Cleared | null,
    strips: readonly { path: Path; half: number }[],
    old: boolean,
  ) {
    const lines: Path[] = strips.flatMap(({ path, half }) => [offsetPath(path, half), offsetPath(path, -half)].filter((p) => p.length > 0));
    // (An old grid runs right along other land. Newer neighborhoods have their own land from the start and turn their backs to it.)
    if (old)
      for (const o of others) {
        const side = (x: number, z: number, h: number): Path => [{ x, z, h, k: 0, l: o.size }];
        lines.push(side(o.x, o.z, 0), side(o.x + o.size, o.z, Math.PI / 2), side(o.x, o.z + o.size, 0), side(o.x, o.z, Math.PI / 2));
      }
    const box = { x0, z0, x1: x0 + TILE, z1: z0 + TILE };
    for (const l of lines) if (boxesMeet(pathBox(l), box)) this.borders.push(l);
  }

  /** The tile's first corner. */
  get box0(): Point {
    return { x: this.x0, z: this.z0 };
  }

  /** How far a point lies from what highways keep clear (m, negative inside). */
  clear(x: number, z: number): number {
    return this.cleared ? this.cleared.at(x, z) : 1e3;
  }
  /** How much room there is round a point for a turning circle and the homes on it (m, negative: too little). */
  deep(p: Point): number {
    let d = this.clear(p.x, p.z) - T.endBack + 6;
    for (const o of this.others) d = Math.min(d, away(o, p.x, p.z) - T.endBack + 4);
    return d;
  }
  /** Straight ways in from the tile's sides by a point of land that no street comes to: to where it ends; the longest first. */
  waysIn(sides: readonly Side[], p: Point): Laid[] {
    const [x1, z1] = [this.x0 + TILE, this.z0 + TILE];
    const by = (places: (side: Side, at: number) => readonly number[]): Laid[] => {
    const out: Laid[] = [];
    sides.forEach((side, k) => {
      if (!side.road) return;
      const at = k < 2 ? p.z - this.z0 : p.x - this.x0;
      for (const d of places(side, at)) {
        if (Math.abs(d - at) > 75) continue;
        const line: Path = [{ x: [this.x0, x1, this.x0 + d, this.x0 + d][k]!, z: [this.z0 + d, this.z0 + d, this.z0, z1][k]!, h: [0, Math.PI, Math.PI / 2, -Math.PI / 2][k]!, k: 0, l: TILE / 2 }];
        const own = parts(line, (u, v) => this.at(u, v))[0];
        if (own && own[0] < 1 && own[1] > T.endLeast && nearestOnPath(line, p.x, p.z).s < own[1] + 30) out.push({ path: cutPath(line, 0, own[1]), cut: [false, true] });
      }
    });
    return out.sort((a, b) => pathLength(b.path) - pathLength(a.path));
    };
    const first = by((side) => [...(side.across ?? []), ...(side.spare ?? [])]);
    // (Where none of those leads there, right by the point.)
    return [...first, ...by((side, at) => [0, 30, -30, 60, -60].map((d) => at + d).filter((d) => facing(side, d)))];
  }
  /** The point of each piece of land for homes that has the most room round it, where that is enough for a street with homes. */
  get spots(): Point[] {
    return this.homes.flatMap((o) => {
      let [best, most]: [Point | null, number] = [null, T.behindLots];
      for (let j = 1; j < 8; j++)
        for (let i = 1; i < 8; i++) {
          const p = { x: o.x + (i * o.size) / 8, z: o.z + (j * o.size) / 8 };
          const d = Math.min(this.clear(p.x, p.z), o.size / 2 - Math.max(Math.abs(p.x - o.x - o.size / 2), Math.abs(p.z - o.z - o.size / 2)) + 1);
          if (d > most) [best, most] = [p, d];
        }
      return best ? [best] : [];
    });
  }

  /** How far a street's middle is inside the land it may use (m; negative outside it). */
  at(x: number, z: number): number {
    // (The tile's own side is no edge to turn at: a street may run right along it.)
    const box = Math.min(x - this.x0, this.x0 + TILE - x, z - this.z0, this.z0 + TILE - z) + 0.01;
    if (box < 0) return box;
    const d = this.clear(x, z);
    if (d < 0 || !this.others.length) return d;
    // (Along other land is still in its own.)
    let near = 1e3;
    for (const o of this.homes) near = Math.min(near, away(o, x, z));
    return Math.min(d, 0.05 - near);
  }
}
/** Distance from a square (m, negative inside). */
function away(o: Other, x: number, z: number): number {
  const [dx, dz] = [Math.max(o.x - x, x - o.x - o.size), Math.max(o.z - z, z - o.z - o.size)];
  return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
}

/** The parts of a path where `f` is at least `least`, to the millimeter. */
function parts(path: Path, f: (x: number, z: number) => number, least = 0, step = 8): [number, number][] {
  const L = pathLength(path);
  const g = (s: number) => {
    const p = pathAt(path, s);
    return f(p.x, p.z) - least;
  };
  const out: [number, number][] = [];
  const n = Math.max(1, Math.ceil(L / step));
  let [s0, v0] = [0, g(0)];
  let from = v0 >= 0 ? 0 : -1;
  for (let k = 1; k <= n; k++) {
    const s = (k * L) / n;
    const v = g(s);
    if (v >= 0 !== v0 >= 0) {
      let [a, b] = [s0, s];
      for (let e = 0; e < 14; e++) {
        const m = (a + b) / 2;
        if (g(m) >= 0 === v0 >= 0) a = m;
        else b = m;
      }
      if (v0 >= 0) out.push([from, a]);
      else from = b;
    }
    [s0, v0] = [s, v];
  }
  if (v0 >= 0) out.push([from, L]);
  return out;
}

/** How far from the edge of its land a street turns to meet it squarely, or stops if it runs almost along it (m); and how near a tile's side a street along
 *  the edge is only a last resort. */
const [TURN, SIDE] = [36, 45];

/** A street's end where its land ends, going there: squarely into the line along it, or not at all (null) where it runs almost along that line. */
function square(path: Path, land: TileLand): Path | null {
  const L = pathLength(path);
  const e = pathAt(path, L);
  // (Where it runs along one line and ends at another: the one it meets most squarely.)
  const off = Math.min(...land.borders.map((b) => nearestOnPath(b, e.x, e.z)).filter((n) => n.d < 1 && land.at(n.x, n.z) > -0.05).map((n) => Math.abs(turnOf(e.h - headingOut(land, n)))));
  if (!Number.isFinite(off)) return path;
  if (off < 0.5) return path;
  // Back to where there is room to turn.
  let s = L;
  while (s > 0 && land.at(pathAt(path, s).x, pathAt(path, s).z) < TURN) s -= 4;
  if (s <= 0) return null;
  const p = pathAt(path, s);
  if (off > 1.2) return cutPath(path, 0, s);
  const foot = nearestBorder(land, p, TURN + 6);
  if (!foot) return cutPath(path, 0, s);
  // A little on from the point straight across.
  const ahead = Math.sign(Math.cos(e.h - foot.h)) * TURN * Math.tan(off / 2);
  const q = nearestBorder(land, { x: foot.x + ahead * Math.cos(foot.h), z: foot.z + ahead * Math.sin(foot.h) }, 3);
  if (!q) return cutPath(path, 0, s);
  const bend = biarc(p, { x: q.x, z: q.z, h: headingOut(land, q) });
  return bend.some((o) => Math.abs(o.k) > 1 / 20) ? cutPath(path, 0, s) : [...cutPath(path, 0, s), ...bend];
}
function nearestBorder(land: TileLand, p: Point, most: number): Along | null {
  let [best, d]: [Along | null, number] = [null, most];
  for (const b of land.borders) {
    const n = nearestOnPath(b, p.x, p.z);
    if (n.d < d && land.at(n.x, n.z) > -0.05) [best, d] = [n, n.d];
  }
  return best;
}
/** Straight out over a line. */
function headingOut(land: TileLand, on: Along): number {
  const r = { x: on.x - 2 * Math.sin(on.h), z: on.z + 2 * Math.cos(on.h) };
  return on.h + (land.at(r.x, r.z) < 0 ? 1 : -1) * (Math.PI / 2);
}

/** A tile's streets on the land there is: cut where it ends (`kind` 1: along its edge; 2: over other land or out beside a highway, for where there is no other way). */
export function fitTo(laid: readonly Laid[], land: TileLand): Laid[] {
  const out: Laid[] = [];
  const at = (x: number, z: number) => land.at(x, z);
  const clear = (x: number, z: number) => land.clear(x, z);
  for (const l of laid) {
    const L = pathLength(l.path);
    const own = parts(l.path, l.over ? clear : at);
    if (own.length === 1 && own[0]![0] === 0 && own[0]![1] === L) {
      out.push(l);
      continue;
    }
    for (const [a, b] of own) {
      if (b - a < 12) continue;
      let p: Path | null = cutPath(l.path, a, b);
      if (b < L) p = square(p, land);
      if (p && a > 0) p = square(reversePath(p), land);
      if (!p) continue;
      if (a > 0) p = reversePath(p);
      const circle = (l.circle === "end" && b === L) || (l.circle === "start" && a === 0) ? l.circle : undefined;
      if (pathLength(p) > 12) out.push({ path: p, ...(circle && { circle }), cut: [a > 0, b < L] });
    }
    let s = 0;
    for (const [a, b] of [...own, [L, L] as [number, number]]) {
      if (a - s > 3) {
        const over = cutPath(l.path, s, a);
        for (const [c, d] of parts(over, clear)) if (d - c > 3) out.push({ path: cutPath(over, c, d), kind: 2 });
      }
      s = b;
    }
  }
  const streets = out.filter((l) => !l.kind);
  for (const line of land.borders)
    for (const [a0, b0] of parts(line, at, -0.03))
      // (An old grid mostly has its street there already.)
      for (const [a, b] of apart(line, a0, b0, streets)) {
        if (b - a < 2) continue;
        const p = cutPath(line, a, b);
        const inner = parts(p, (x, z) => Math.min(x - land.box0.x, land.box0.x + TILE - x, z - land.box0.z, land.box0.z + TILE - z), SIDE);
        let s = 0;
        const M = pathLength(p);
        for (const [c, d] of [...inner, [M, M] as [number, number]]) {
          if (c - s > 0.5) out.push({ path: cutPath(p, s, c), kind: 2 });
          if (d - c > 0.5) out.push({ path: cutPath(p, c, d), kind: 1 });
          s = d;
        }
      }
  return out;
}
/** The parts of a line from a to b that no straight street runs right along. */
function apart(line: Path, a: number, b: number, streets: readonly Laid[]): [number, number][] {
  const p = line[0]!;
  if (line.length > 1 || p.k) return [[a, b]];
  const taken: [number, number][] = [];
  const [c, s] = [Math.cos(p.h), Math.sin(p.h)];
  for (const l of streets)
    for (const q of l.path) {
      if (q.k || Math.abs(Math.sin(q.h - p.h)) > 0.02 || Math.abs(-(q.x - p.x) * s + (q.z - p.z) * c) > 3) continue;
      const u = (q.x - p.x) * c + (q.z - p.z) * s;
      const v = u + q.l * Math.cos(q.h - p.h);
      taken.push([Math.min(u, v), Math.max(u, v)]);
    }
  const out: [number, number][] = [];
  let from = a;
  for (const [u, v] of taken.sort((x, y) => x[0] - y[0])) {
    if (u > from) out.push([from, Math.min(u, b)]);
    from = Math.max(from, v);
    if (from >= b) return out;
  }
  out.push([from, b]);
  return out;
}
