/**
 * The land for homes in a tile, piece by piece (Spec 24, Slice B: tiles on a plan): each piece has its own pattern of streets, neighbors share a street,
 * and every group of them comes out on a main road.
 */
import { TILE, TOWN_STREETS as T } from "../../config/towns";
import type { Age } from "../../config/towns";
import { crossPaths, cutPath, joinPaths, nearestOnPath, pathAt, pathEnd, pathLength, pathStart, reversePath } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import type { Draws } from "./draws";
import type { Hood } from "./hoods";
import { layPattern } from "./patterns";
import { facing } from "./rows";
import type { Side } from "./rows";
import type { Laid } from "./streetGraph";

/** A rectangle of land for homes; `roomy`: mostly half-acre lots. */
export interface Plot extends Point {
  w: number;
  h: number;
  roomy: boolean;
}

/** The rectangles that a tile's pieces for homes make up, the largest first. `own`: by row and column, q to a side; `roomy` likewise. */
export function plotsOf(x: number, z: number, q: number, own: readonly boolean[], roomy: readonly boolean[]): Plot[] {
  const left = [...own];
  const c = TILE / q;
  const out: Plot[] = [];
  for (;;) {
    let best: [number, number, number, number] | null = null;
    let most = 0;
    for (let j = 0; j < q; j++)
      for (let i = 0; i < q; i++)
        for (let h = 1; j + h <= q; h++)
          for (let w = 1; i + w <= q; w++) {
            let all = true;
            for (let b = 0; b < h && all; b++) for (let a = 0; a < w && all; a++) all = left[(j + b) * q + i + a]!;
            if (!all) break;
            // (Of two as large the squarer.)
            const v = w * h - 0.01 * Math.abs(w - h);
            if (v > most) [best, most] = [[i, j, w, h], v];
          }
    if (!best) return out;
    const [i, j, w, h] = best;
    let had = 0;
    for (let b = 0; b < h; b++)
      for (let a = 0; a < w; a++) {
        left[(j + b) * q + i + a] = false;
        had += Number(roomy[(j + b) * q + i + a]);
      }
    out.push({ x: x + i * c, z: z + j * c, w: w * c, h: h * c, roomy: had * 2 > w * h });
  }
}

/** The four sides of a plot: where each runs, the way in from it, how long it is. */
const sideOf = (p: Plot, k: number): { x: number; z: number; h: number; along: number; l: number } =>
  [
    { x: p.x, z: p.z, h: 0, along: Math.PI / 2, l: p.h },
    { x: p.x + p.w, z: p.z, h: Math.PI, along: Math.PI / 2, l: p.h },
    { x: p.x, z: p.z, h: Math.PI / 2, along: 0, l: p.w },
    { x: p.x, z: p.z + p.h, h: -Math.PI / 2, along: 0, l: p.w },
  ][k]!;

/** The streets of a tile's plots. `sides`: the tile's own, west, east, north, south. */
export function layPlots(age: Age, plots: readonly Hood[], x0: number, z0: number, sides: readonly [Side, Side, Side, Side], r: Draws): Laid[] {
  const out: Laid[] = [];
  /** Which of the tile's sides a plot's side lies on, or −1. */
  const onTile = (p: Plot, k: number): boolean => [Math.abs(p.x - x0), Math.abs(p.x + p.w - x0 - TILE), Math.abs(p.z - z0), Math.abs(p.z + p.h - z0 - TILE)][k]! < 1;
  // Where two of them lie side by side: a street from one to the other.
  const shared: { a: number; b: number; ka: number; at: Point; h: number }[] = [];
  plots.forEach((p, a) =>
    plots.forEach((o, b) => {
      for (const k of [1, 3]) {
        const beside = k === 1 ? Math.abs(p.x + p.w - o.x) < 1 : Math.abs(p.z + p.h - o.z) < 1;
        if (!beside) continue;
        const [u, v] = k === 1 ? [Math.max(p.z, o.z), Math.min(p.z + p.h, o.z + o.h)] : [Math.max(p.x, o.x), Math.min(p.x + p.w, o.x + o.w)];
        if (v - u < 150) continue;
        // (Near the middle, where a street of either's would run: they all stand in line with the tile's own sides.)
        const from = (k === 1 ? z0 : x0) + sides[k === 1 ? 2 : 0]!.inset;
        const at = from + Math.round(((u + v) / 2 - from) / T.rows) * T.rows;
        const m = at > u + 100 && at < v - 100 ? at : (u + v) / 2;
        shared.push({ a, b, ka: k, at: k === 1 ? { x: o.x, z: m } : { x: m, z: o.z }, h: k === 1 ? 0 : Math.PI / 2 });
      }
    }),
  );
  const own = plots.map((p, n): Laid[] => {
    const [w, h] = [p.w, p.h];
    // (Half-acre lots, where there is room for streets that far apart.)
    const f = p.roomy && Math.min(w, h) > 210 * T.roomy ? T.roomy : 1;
    // (A small piece has room for one street round it and little else, whatever its age. None comes out where that street bends.)
    const small = Math.min(w, h) / f < 300;
    const ends = age === 2 && !small ? 0 : T.corners;
    const land = [0, 1, 2, 3].map((k): Side => {
      const s = sideOf(p, k);
      const doors = shared.flatMap((o) => (o.a === n && o.ka === k) || (o.b === n && o.ka - 1 === k) ? [k < 2 ? o.at.z - p.z : o.at.x - p.x] : []);
      if (onTile(p, k) && sides[k]!.road) {
        const from = k < 2 ? p.z - z0 : p.x - x0;
        return { inset: sides[k]!.inset, road: true, doors: sides[k]!.doors.map((d) => d - from).filter((d) => d > ends && d < s.l - ends).map((d) => d / f) };
      }
      return { inset: T.behindLots, road: false, doors: doors.map((d) => d / f) };
    }) as [Side, Side, Side, Side];
    const laid = layPattern(small ? 3 : age, { x: p.x, z: p.z, w: w / f, h: h / f, sides: land }, r, small ? { layout: 0, turned: h > w } : p.look);
    return f === 1 ? laid : laid.map((l) => ({ ...l, path: l.path.map((q) => ({ x: p.x + (q.x - p.x) * f, z: p.z + (q.z - p.z) * f, h: q.h, k: q.k / f, l: q.l * f })) }));
  });
  for (const l of own) out.push(...l);

  /** A straight street from a point to the first of a plot's streets it meets squarely enough. */
  const reach = (n: number, at: Point, h: number, least = 0.95): Path | null => {
    const line: Path = [{ x: at.x, z: at.z, h, k: 0, l: 240 }];
    let best: { s: number } | null = null;
    // (Squarely, not on the bend where a street goes on as another, and not close before its own circle.)
    const fair = (l: Laid, c: { t: number; angle: number }) => {
      const left = pathLength(l.path) - c.t;
      return c.angle > least && c.t > 24 && left > 24 && (!l.circle || (l.circle === "end" ? left : c.t) > T.endLeast);
    };
    for (const l of own[n]!) for (const c of crossPaths(line, l.path)) if (!best || c.s < best.s) best = fair(l, c) ? c : { s: Infinity };
    if (!best || !Number.isFinite(best.s) || best.s <= 5) return null;
    // (Not along another street with no room for homes between.)
    for (let s = 12; s < best.s - 38; s += 13) {
      const q = pathAt(line, s);
      if (own[n]!.some((l) => nearestOnPath(l.path, q.x, q.z).d < T.beside)) return null;
    }
    return cutPath(line, 0, best.s);
  };
  const ends = (n: number, ok: (q: Point) => boolean) => own[n]!.some((l) => ok(pathStart(l.path)) || ok(pathEnd(l.path)));
  const up = plots.map((_, k) => k);
  const root = (k: number): number => (up[k] === k ? k : (up[k] = root(up[k]!)));
  const near = (a: Point) => (q: Point) => Math.hypot(a.x - q.x, a.z - q.z) < 0.6;
  const open = plots.map((p, n) => [0, 1, 2, 3].some((k) => onTile(p, k) && sides[k]!.road && ends(n, (q) => Math.abs((k < 2 ? q.x : q.z) - (k < 2 ? sideOf(p, k).x : sideOf(p, k).z)) < 0.1)));
  for (const o of shared) {
    if (!ends(o.a, near(o.at)) && !ends(o.b, near(o.at))) continue;
    // (One came out there: the other meets it.)
    const more: Laid[] = [];
    if (!ends(o.a, near(o.at))) more.push(...[reach(o.a, o.at, o.h + Math.PI)].flatMap((path) => (path ? [{ path }] : [])));
    if (!ends(o.b, near(o.at))) more.push(...[reach(o.b, o.at, o.h)].flatMap((path) => (path ? [{ path }] : [])));
    if (more.length || (ends(o.a, near(o.at)) && ends(o.b, near(o.at)))) up[root(o.a)] = root(o.b);
    else stop(ends(o.a, near(o.at)) ? o.a : o.b, o.at);
    out.push(...more);
  }
  // Each group without a way out gets one: to its own main road, to its neighbor, or over other land.
  for (let guard = 0; guard < plots.length; guard++) {
    const n = plots.findIndex((_, k) => !plots.some((_, o) => root(o) === root(k) && open[o]));
    if (n < 0) break;
    const group = plots.map((_, k) => k).filter((k) => root(k) === root(n));
    if (!byRoad(group) && !byNeighbor(group) && !across(group)) for (const k of group) open[k] = true;
  }
  return out;

  /** A street that comes out where no other can meet it stops in a circle short of there if that is worth having, or turns into the street beside it. */
  function stop(n: number, at: Point): void {
    const k = own[n]!.findIndex((l) => !l.circle && (near(at)(pathStart(l.path)) || near(at)(pathEnd(l.path))));
    if (k < 0) return;
    const l = own[n]![k]!;
    // (From where it leaves its street to where it comes out.)
    const path = near(at)(pathStart(l.path)) ? reversePath(l.path) : l.path;
    const L = pathLength(path);
    const others = own[n]!.filter((o) => o !== l);
    const met = others.flatMap((o) => [...crossPaths(path, o.path).map((c) => c.s), ...[pathStart(o.path), pathEnd(o.path)].map((q) => nearestOnPath(path, q.x, q.z)).filter((q) => q.d < 1).map((q) => q.s)]);
    const last = Math.max(0, ...met);
    const instead = (now: Laid) => {
      own[n]![k] = now;
      out[out.indexOf(l)] = now;
    };
    const middle = (o: Laid) => pathAt(o.path, o.circle === "end" ? pathLength(o.path) : 0);
    for (const back of [T.endBack, T.endBack + 22, T.endBack + 44]) {
      const tip = pathAt(path, Math.max(0, L - back));
      if (L - back - last >= T.endLeast && !own.flat().some((o) => o.circle && Math.hypot(middle(o).x - tip.x, middle(o).z - tip.z) < T.endsApart)) return instead({ path: cutPath(path, 0, L - back), circle: "end" });
    }
    // (Where the one beside it bends just there, a little before.)
    for (const from of [0, 24, 48].map((less) => L - T.behindLots - less)) if (into(from)) return;
    function into(from: number): boolean {
      if (from - last < 60) return false;
      const p = pathAt(path, from);
      let best: Path | null = null;
      for (const h of [p.h + Math.PI / 2, p.h - Math.PI / 2]) {
        const ray: Path = [{ x: p.x, z: p.z, h, k: 0, l: 135 }];
        let first: { s: number; ok: boolean } | null = null;
        for (const o of others)
          for (const c of crossPaths(ray, o.path)) {
            const left = pathLength(o.path) - c.t;
            if (!first || c.s < first.s) first = { s: c.s, ok: c.s > 55 && c.angle > 0.95 && Math.min(c.t, left) > 24 && (!o.circle || (o.circle === "end" ? left : c.t) > T.endLeast) };
          }
        if (first?.ok && (!best || first.s < pathLength(best))) best = cutPath(ray, 0, first.s);
      }
      if (!best) return false;
      instead({ path: joinPaths(cutPath(path, 0, from), best, T.corner, 0.9 * (from - last), 0.9 * pathLength(best)) });
      return true;
    }
  }
  /** Where a street may come out on a road along `l` m of a tile's side from `from` on: right across from the other side's, or well away from them. */
  function places(k: number, from: number, l: number): number[] {
    const end = Math.min(T.corners, 0.3 * l);
    const across = (sides[k]!.across ?? []).map((d) => d - from).filter((d) => d > end && d < l - end);
    const spare = (sides[k]!.spare ?? []).map((d) => d - from).filter((d) => d > end && d < l - end);
    const free = [0.5, 0.4, 0.6, 0.3, 0.7].map((e) => e * l).filter((d) => facing(sides[k]!, d + from));
    return [...[...across, ...spare].sort((a, b) => Math.abs(a - l / 2) - Math.abs(b - l / 2)), ...free];
  }
  function byRoad(group: readonly number[]): boolean {
    for (const n of group)
      for (const k of [0, 1, 2, 3]) {
        const p = plots[n]!;
        if (!onTile(p, k) || !sides[k]!.road) continue;
        const s = sideOf(p, k);
        const from = k < 2 ? p.z - z0 : p.x - x0;
        // (At one of the road's own openings if one lies here.)
        const end = Math.min(T.corners, 0.3 * s.l);
        const gates = sides[k]!.doors.map((d) => d - from).filter((d) => d > end && d < s.l - end);
        for (const d of [...gates, ...places(k, from, s.l)]) {
          const path = reach(n, { x: s.x + d * Math.cos(s.along), z: s.z + d * Math.sin(s.along) }, s.h);
          if (!path) continue;
          out.push({ path });
          return (open[n] = true);
        }
        // Or one that ends facing the road goes on to it.
        for (const l of own[n]!)
          for (const q of l.circle ? [] : [pathEnd(l.path), { ...pathStart(l.path), h: pathStart(l.path).h + Math.PI }]) {
            const square = -Math.cos(q.h - s.h);
            const far = ((q.x - s.x) * Math.cos(s.h) + (q.z - s.z) * Math.sin(s.h)) / square;
            const d = (q.x + far * Math.cos(q.h) - s.x) * Math.cos(s.along) + (q.z + far * Math.sin(q.h) - s.z) * Math.sin(s.along);
            if (square < 0.9 || far < 5 || far > 150 || d < 60 || d > s.l - 60 || !facing(sides[k]!, d + from)) continue;
            out.push({ path: [{ x: q.x, z: q.z, h: q.h, k: 0, l: far }] });
            return (open[n] = true);
          }
      }
    return false;
  }
  function byNeighbor(group: readonly number[]): boolean {
    for (const o of shared) {
      if (group.includes(o.a) === group.includes(o.b)) continue;
      const [a, b] = [reach(o.a, o.at, o.h + Math.PI), reach(o.b, o.at, o.h)];
      if (!a || !b) continue;
      out.push({ path: a }, { path: b });
      up[root(o.a)] = root(o.b);
      return true;
    }
    return false;
  }
  function across(group: readonly number[]): boolean {
    const ways: { path: Path; n: number; l: number }[] = [];
    for (const n of group)
      for (const k of [0, 1, 2, 3]) {
        const p = plots[n]!;
        if (!sides[k]!.road || onTile(p, k)) continue;
        const s = sideOf(p, k);
        const l = [p.x - x0, x0 + TILE - p.x - p.w, p.z - z0, z0 + TILE - p.z - p.h][k]!;
        for (const d of places(k, k < 2 ? p.z - z0 : p.x - x0, s.l)) {
          const at = { x: s.x + d * Math.cos(s.along), z: s.z + d * Math.sin(s.along) };
          const end = pathEnd([{ ...at, h: s.h + Math.PI, k: 0, l }]);
          // (Not over another's land for homes.)
          const steps = Math.ceil(l / 40);
          const free = Array.from({ length: steps }, (_, e) => ({ x: at.x + (end.x - at.x) * ((e + 0.5) / steps), z: at.z + (end.z - at.z) * ((e + 0.5) / steps) })).every((q) => !plots.some((o) => q.x > o.x && q.x < o.x + o.w && q.z > o.z && q.z < o.z + o.h));
          const into = free ? reach(n, at, s.h) : null;
          if (!into) continue;
          ways.push({ n, l, path: [{ ...end, h: s.h, k: 0, l: l + pathLength(into) }] });
          break;
        }
      }
    const best = ways.sort((a, b) => a.l - b.l)[0];
    if (!best) return false;
    out.push({ path: best.path, over: true });
    return (open[best.n] = true);
  }
}
