/**
 * How local streets were laid, by age (Spec 24, Local streets by age): four patterns for a piece of land with a road or other lots on each
 * side. Each is written along u and across v, and turned to either direction of the map.
 */
import { TOWN_STREETS as T } from "../../config/towns";
import type { Age } from "../../config/towns";
import { crossPaths, cutPath, pathAt, pathEnd, pathLength, throughPoints } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import type { Draws } from "./draws";
import { onto } from "./streetGraph";
import type { Laid } from "./streetGraph";

/** One side of a piece of land: how far in its first street lies when homes back onto the side, and where streets may come out (m from the side's
 *  first corner). `line`: an old grid beyond has its street right on it. */
export interface Side {
  inset: number;
  doors: readonly number[];
  road: boolean;
  line?: boolean;
}
/** A piece of land: its first corner, its size, its sides west, east, north and south. */
export interface Land extends Point {
  w: number;
  h: number;
  sides: readonly [Side, Side, Side, Side];
}

interface Frame {
  W: number;
  H: number;
  /** At u = 0, u = W, v = 0, v = H. */
  sides: readonly [Side, Side, Side, Side];
  at(u: number, v: number): Point;
}
function frame(l: Land, turned: boolean): Frame {
  const [w, e, n, s] = l.sides;
  return turned
    ? { W: l.h, H: l.w, sides: [n, s, w, e], at: (u, v) => ({ x: l.x + v, z: l.z + u }) }
    : { W: l.w, H: l.h, sides: [w, e, n, s], at: (u, v) => ({ x: l.x + u, z: l.z + v }) };
}

/** Places from lo to hi, these among them, the rest about `pitch` apart. */
function spread(lo: number, hi: number, fixed: readonly number[], pitch: number = T.rows): number[] {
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
    for (let k = 1; k <= n; k++) out.push(a + ((b - a) * k) / n);
  }
  return out;
}

interface Row {
  /** Its place at either end, and whether it comes out there. */
  a: number;
  b: number;
  outA: boolean;
  outB: boolean;
}
/** Rows from one end of the land to the other: as many at both, meeting the openings on either side where they can. */
function rowsOf(lo: number, hi: number, doorsA: readonly number[], doorsB: readonly number[]): Row[] {
  const near = (l: readonly number[], v: number) => l.some((d) => Math.abs(d - v) < 0.01);
  const a = spread(lo, hi, doorsA);
  const n = a.length;
  const b: (number | null)[] = a.map(() => null);
  b[0] = a[0]!;
  b[n - 1] = a[n - 1]!;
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

const ease = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Short streets between rows, so that no block is longer than `most`: near one in the next gap they are one with it or clearly apart. */
function links(r: Draws, gaps: number[][], uA: (k: number) => number, uB: (k: number) => number, most: number, cross: number): { k: number; u: number }[] {
  const out: { k: number; u: number }[] = [];
  gaps.forEach((own, k) => {
    for (let guard = 0; guard < 8; guard++) {
      const cuts = [uA(k), ...own, uB(k)].sort((a, b) => a - b);
      let i = 1;
      for (let q = 2; q < cuts.length; q++) if (cuts[q]! - cuts[q - 1]! > cuts[i]! - cuts[i - 1]!) i = q;
      const [a, b] = [cuts[i - 1]!, cuts[i]!];
      if (b - a <= most) return;
      const beside = [...(gaps[k - 1] ?? []), ...(gaps[k + 1] ?? [])];
      let u = NaN;
      for (let t = 0; t < 12 && Number.isNaN(u); t++) {
        const v = a + (b - a) * r.in(0.34, 0.66);
        const by = beside.find((o) => Math.abs(o - v) < T.jog + 12);
        if (by === undefined) u = v;
        else if (r.is(cross) && by - a > 90 && b - by > 90) u = by;
      }
      if (Number.isNaN(u)) return;
      own.push(u);
      out.push({ k, u });
    }
  });
  return out;
}

/** Before 1950: blocks in lines, now and then a street left out or a row of blocks half a block out of line. */
function grid(f: Frame, r: Draws, out: Laid[]): void {
  const nx = Math.max(1, Math.round(f.W / T.blockShort));
  const ny = Math.max(1, Math.round(f.H / T.blockLong));
  const [bx, bz] = [f.W / nx, f.H / ny];
  // Bands that stand out of line: inside the land only, for the others' streets come out on the roads.
  const off = new Array<boolean>(ny).fill(false);
  if (ny >= 5 && nx >= 4 && r.is(T.shifted)) {
    const from = r.int(1, ny - 3);
    for (let j = from; j <= Math.min(ny - 2, from + r.int(0, 1)); j++) off[j] = true;
  }
  const cross = off.map((o) => Array.from({ length: nx + 1 }, (_, i) => (o ? i >= 1 && i < nx - 1 : i > 0 && i < nx)));
  const row = Array.from({ length: ny + 1 }, (_, j) => new Array<boolean>(nx).fill(j > 0 && j < ny));
  const four = (i: number, j: number) => i > 0 && i < nx && j > 0 && j < ny && !off[j - 1] && !off[j] && cross[j - 1]![i]! && cross[j]![i]! && row[j]![i - 1]! && row[j]![i]!;
  for (let j = 1; j < ny; j++)
    for (let i = 1; i < nx; i++) {
      if (r.is(T.skipped) && four(i, j) && four(i, j + 1)) cross[j]![i] = false;
      if (r.is(T.skipped) && four(i, j) && four(i + 1, j)) row[j]![i] = false;
    }
  for (let j = 1; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if (!row[j]![i]) continue;
      const from = i;
      while (i + 1 < nx && row[j]![i + 1]) i++;
      out.push({ path: throughPoints([f.at(from * bx, j * bz), f.at((i + 1) * bx, j * bz)], 1) });
    }
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j < ny; j++) {
      if (!cross[j]![i]) continue;
      const from = j;
      while (j + 1 < ny && cross[j + 1]![i] && off[j + 1] === off[from]) j++;
      const u = (i + (off[from] ? 0.5 : 0)) * bx;
      out.push({ path: throughPoints([f.at(u, from * bz), f.at(u, (j + 1) * bz)], 1) });
    }
  // Its own street where other homes lie beyond.
  f.sides.forEach((s, k) => {
    if (s.road) return;
    const [a, b] = ([[f.at(0, 0), f.at(0, f.H)], [f.at(f.W, 0), f.at(f.W, f.H)], [f.at(0, 0), f.at(f.W, 0)], [f.at(0, f.H), f.at(f.W, f.H)]] as const)[k]!;
    out.push({ path: throughPoints([a, b], 1) });
  });
}

/** 1950s and 60s: long streets that bow together, one behind the main road at either end, short ones across. */
function bent(f: Frame, r: Draws, out: Laid[]): void {
  const { W, H, sides } = f;
  const rows = rowsOf(sides[2].inset, H - sides[3].inset, sides[0].doors, sides[1].doors);
  const n = rows.length;
  const [bowA, bowB] = [r.in(3, 16), r.in(3, 16)];
  const mid = (k: number) => Math.sin((Math.PI * k) / Math.max(1, n - 1));
  const uA = (k: number) => sides[0].inset + bowA * mid(k);
  const uB = (k: number) => W - sides[1].inset - bowB * mid(k);
  const size = Math.min(1, W / 700);
  const [A, B] = [r.in(16, 34) * (r.is(0.5) ? 1 : -1) * size, r.in(-20, 20) * size];
  const V = (k: number, u: number) => {
    const t = Math.min(1, Math.max(0, (u - uA(k)) / (uB(k) - uA(k))));
    const o = rows[k]!;
    return o.a + (o.b - o.a) * ease(t) + (0.25 + 0.75 * mid(k)) * (A * Math.sin(Math.PI * t) + B * Math.sin(2 * Math.PI * t));
  };
  const back = (u: (k: number) => number, end: "a" | "b"): Laid => ({ path: throughPoints(rows.map((o, k) => f.at(u(k), o[end])), T.sweep) });
  const [west, east] = [back(uA, "a"), back(uB, "b")];
  const laid: Laid[] = rows.map((o, k) => {
    const steps = Math.max(3, Math.round((uB(k) - uA(k)) / 95));
    const pts: Point[] = [];
    if (o.outA) pts.push(f.at(0, o.a));
    for (let e = 0; e <= steps; e++) {
      const u = uA(k) + ((uB(k) - uA(k)) * e) / steps;
      const p = f.at(u, V(k, u));
      pts.push(e === 0 && !o.outA ? onto(west, p) : e === steps && !o.outB ? onto(east, p) : p);
    }
    if (o.outB) pts.push(f.at(W, o.b));
    return { path: throughPoints(pts, T.sweep) };
  });
  out.push(west, east, ...laid);
  // Ways out to the roads the streets run along, some of them on through a few rows.
  const gaps: number[][] = Array.from({ length: n - 1 }, () => []);
  for (const [s, doors] of [[0, sides[2].doors], [1, sides[3].doors]] as const)
    for (const d of doors) {
      if (d < uA(0) + 60 || d > uB(0) - 60) {
        // (Beside the end street: it goes out itself.)
        continue;
      }
      const deep = Math.min(n - 1, r.is(0.5) ? 0 : r.int(1, Math.max(1, Math.floor(n / 2))));
      const pts: Point[] = [f.at(d, s ? H : 0)];
      let u = d;
      for (let q = 0; q <= deep; q++) {
        const k = s ? n - 1 - q : q;
        if (q > 0) {
          const g = s ? k : k - 1;
          if (gaps[g]!.some((o) => Math.abs(o - u) < 90)) break;
          gaps[g]!.push(u);
        }
        const p = f.at(u, V(k, u));
        pts.push(onto(laid[k]!, p));
        u += r.in(-9, 9);
      }
      out.push({ path: throughPoints(pts, 90) });
    }
  for (const { k, u } of links(r, gaps, uA, uB, 300, 0.2)) out.push({ path: throughPoints([onto(laid[k]!, f.at(u, V(k, u))), onto(laid[k + 1]!, f.at(u, V(k + 1, u)))], 1) });
}

/** 1970s to 90s: ways that wind through, and off them on both sides loops, dead ends and a few streets that go on. */
function winding(f: Frame, r: Draws, out: Laid[]): void {
  const { W, H, sides } = f;
  const n = Math.max(1, Math.round(H / 402));
  const zone = H / n;
  const circles: Point[] = [];
  const clear = (p: Point) => circles.every((c) => Math.hypot(c.x - p.x, c.z - p.z) >= T.endsApart);
  const lo = sides[0].inset + 4;
  const hi = W - sides[1].inset - 4;
  const ways: { V: (u: number) => number; laid: Laid }[] = [];
  for (let s = 0; s < n; s++) {
    const want = (s + 0.5) * zone;
    const door = (l: readonly number[]) => l.filter((d) => Math.abs(d - want) < 0.24 * zone).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
    const [dA, dB] = [door(sides[0].doors), door(sides[1].doors)];
    const [A, g, ph] = [r.in(16, 30), r.in(0.8, 1.35) * Math.max(1, W / 620), r.in(0, 6.3)];
    // From where it comes in to the middle of its land, so that the side streets have as much room on either side.
    const V = (u: number) => {
      const taper = Math.min(1, Math.max(0, Math.min(u, W - u) - 25) / 90);
      return want + ((dA ?? want) - want) * (1 - ease((u - 20) / 160)) + ((dB ?? want) - want) * (1 - ease((W - u - 20) / 160)) + A * taper * Math.sin((2 * Math.PI * g * u) / W + ph);
    };
    const [from, to] = [dA === undefined ? lo : 0, dB === undefined ? hi : W];
    const steps = Math.max(4, Math.round((to - from) / 80));
    const pts = Array.from({ length: steps + 1 }, (_, e) => from + ((to - from) * e) / steps).map((u) => f.at(u, V(u)));
    const laid = { path: throughPoints(pts, T.sweep) };
    ways.push({ V, laid });
    out.push(laid);
  }
  const [L, g, ph] = [r.in(8, 20), r.in(0.7, 1.4), r.in(0, 6.3)];
  const lean = (u: number) => L * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - lo) / (hi - lo)))) * Math.sin((2 * Math.PI * g * u) / W + ph);
  /** Streets that go on from one way to the next: where they cross the line between, and where they leave the first. */
  const on: { u: number; from: Point }[][] = Array.from({ length: n }, () => []);
  for (let s = 0; s + 1 < n; s++) on[s]!.push({ u: lo + (hi - lo) * r.in(0.3, 0.7), from: { x: NaN, z: NaN } });
  ways.forEach((way, s) => {
    const start = (u: number) => onto(way.laid, f.at(u, way.V(u)));
    const first = r.is(0.5) ? -1 : 1;
    /** Where the side streets leave the way on the side laid first. */
    let had: number[] = [];
    for (const d of [first, -first]) {
      const edge = d < 0 ? s === 0 : s === n - 1;
      const line = d < 0 ? s * zone : (s + 1) * zone;
      const side = edge ? sides[d < 0 ? 2 : 3] : null;
      const doors = (side?.doors ?? []).filter((u) => u >= lo && u <= hi);
      const through = side ? [] : on[d < 0 ? s - 1 : s]!;
      const fixed = [...doors, ...through.map((t) => t.u)];
      const tips = spread(lo, hi, fixed, had.length ? T.rows * 1.12 : T.rows);
      // The second side's leave halfway between the first's: three ways meet there, not four.
      const starts = had.length ? between(tips, had) : tips;
      had = starts;
      const loopAt = line - d * (side ? side.inset : T.behindLots);
      const tipAt = line - d * (side ? side.inset - 7.5 - 34 + T.endBack - 1 : T.endBack);
      const tip = (k: number, v: number): Point => f.at(tips[k]! + lean(tips[k]!), v);
      const taken = new Set<number>();
      let last: Laid | null = null;
      const lay = (l: Laid) => {
        out.push(l);
        last = l;
      };
      const dead = (k: number): boolean => {
        const [a, u] = [start(starts[k]!), starts[k]!];
        for (const less of [0, 22, 44]) {
          const v = tipAt - d * less;
          const end = tip(k, v);
          if (!clear(end) || Math.hypot(end.x - a.x, end.z - a.z) < T.endLeast) continue;
          const q = tips[k]! + lean(tips[k]!);
          lay({ path: throughPoints([a, f.at(u + 0.4 * (q - u), way.V(u) + 0.5 * (v - way.V(u))), end], 120), circle: "end" });
          circles.push(end);
          return true;
        }
        return false;
      };
      tips.forEach((t, k) => {
        if (taken.has(k)) return;
        taken.add(k);
        const u = starts[k]!;
        if (doors.includes(t)) return lay({ path: throughPoints([start(u), f.at(u + 0.4 * (t - u), way.V(u) + 0.35 * (line - way.V(u))), f.at(t, line - d * 40), f.at(t, line)], 120) });
        const go = through.find((o) => o.u === t);
        if (go) {
          if (d > 0) go.from = start(u);
          const up = d > 0 ? go.from : start(u);
          // (Laid once both ends are known: the way after it comes later, whichever of its sides is first.)
          if (d < 0) lay({ path: throughPoints([go.from, f.at(t, line), up], 140) });
          else last = null;
          return;
        }
        const next = k + 1;
        const pair = next < tips.length && !fixed.includes(tips[next]!);
        const loop = () => {
          taken.add(next);
          lay({ path: throughPoints([start(u), tip(k, loopAt), tip(next, loopAt), start(starts[next]!)], T.corner) });
        };
        if (pair && r.is(0.55)) return loop();
        if (dead(k)) return;
        if (pair) return loop();
        // On from the street before, round to the way.
        if (last && k > 0) {
          const [e, was] = [onto(last, tip(k - 1, loopAt)), tip(k - 1, loopAt)];
          if (Math.hypot(e.x - was.x, e.z - was.z) < 30) return lay({ path: throughPoints([start(u), tip(k, loopAt), e], T.corner) });
        }
        last = null;
      });
    }
  });
}

/** For each place the nearest one halfway between two others', in order and apart; where none is left, right across from one. */
function between(tips: readonly number[], others: readonly number[]): number[] {
  const mids = others.slice(1).map((o, i) => (o + others[i]!) / 2);
  let last = -Infinity;
  return tips.map((t) => {
    const pick = (l: readonly number[]) => l.filter((m) => m - last >= T.rowsLeast - 8).reduce((a, m) => (Math.abs(m - t) < Math.abs(a - t) ? m : a), Infinity);
    const [m, o] = [pick(mids), pick(others)];
    last = Math.abs(m - t) < 62 ? m : Math.abs(o - t) < 62 ? o : Math.max(t, last + T.rowsLeast);
    return last;
  });
}

/** Since 2000: one street round it all, winding rows that end on it, some of them short. */
function round(f: Frame, r: Draws, out: Laid[]): void {
  const { W, H, sides } = f;
  const [x0, x1, z0, z1] = [sides[0].inset, W - sides[1].inset, sides[2].inset, H - sides[3].inset];
  const c = Math.min(95, 0.24 * Math.min(x1 - x0, z1 - z0));
  const wob = () => r.in(0, 20) * Math.min(1, W / 700);
  // (From the middle of its first side round and back.)
  const line = (a: Point, b: Point, inward: Point): Point[] => {
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const k = Math.max(2, Math.round(l / 150));
    return Array.from({ length: k - 1 }, (_, i) => (i + 1) / k).map((t) => {
      const w = wob();
      return { x: a.x + (b.x - a.x) * t + inward.x * w, z: a.z + (b.z - a.z) * t + inward.z * w };
    });
  };
  const uv: (Point & { r?: number })[] = [];
  const corner = (x: number, z: number) => uv.push({ x, z, r: c });
  corner(x0, z0);
  uv.push(...line({ x: x0, z: z0 }, { x: x1, z: z0 }, { x: 0, z: 1 }));
  corner(x1, z0);
  uv.push(...line({ x: x1, z: z0 }, { x: x1, z: z1 }, { x: -1, z: 0 }));
  corner(x1, z1);
  uv.push(...line({ x: x1, z: z1 }, { x: x0, z: z1 }, { x: 0, z: -1 }));
  corner(x0, z1);
  uv.push(...line({ x: x0, z: z1 }, { x: x0, z: z0 }, { x: 1, z: 0 }));
  const first = { x: (uv[1]!.x + uv[2]!.x) / 2, z: (uv[1]!.z + uv[2]!.z) / 2 };
  const all = [first, ...uv.slice(2), uv[0]!, uv[1]!, first];
  const loop: Laid = { path: throughPoints(all.map((p) => ({ ...f.at(p.x, p.z), ...("r" in p ? { r: p.r as number } : {}) })), T.sweep) };
  out.push(loop);
  const rows = rowsOf(z0, z1, sides[0].doors, sides[1].doors);
  const n = rows.length;
  const [A, g, ph] = [r.in(20, 42) * Math.min(1, H / 600), r.in(0.8, 1.5) * Math.max(1, W / 700), r.in(0, 6.3)];
  const mid = (k: number) => Math.sin((Math.PI * k) / Math.max(1, n - 1));
  const V = (k: number, u: number) => {
    const o = rows[k]!;
    const taper = Math.min(1, Math.max(0, Math.min(u - x0, x1 - u) + 10) / 90);
    return o.a + (o.b - o.a) * ease((u - x0) / (x1 - x0)) + mid(k) * A * taper * Math.sin((2 * Math.PI * g * u) / W + ph);
  };
  const circles: Point[] = [];
  const laid: (Laid | null)[] = rows.map(() => null);
  const span: [number, number][] = rows.map(() => [x0, x1]);
  for (let k = 1; k < n - 1; k++) {
    const o = rows[k]!;
    const steps = Math.max(4, Math.round((x1 - x0 + 60) / 90));
    const pts: Point[] = o.outA ? [f.at(0, o.a), f.at(x0 - 20, o.a)] : [f.at(x0 - 30, o.a)];
    for (let e = 1; e < steps; e++) {
      const u = x0 - 30 + ((x1 - x0 + 60) * e) / steps;
      pts.push(f.at(u, V(k, u)));
    }
    pts.push(...(o.outB ? [f.at(x1 + 20, o.b), f.at(W, o.b)] : [f.at(x1 + 30, o.b)]));
    const path: Path = throughPoints(pts, T.sweep);
    const hits = crossPaths(path, loop.path);
    if (hits.length < 2) continue;
    let [a, b] = [o.outA ? 0 : hits[0]!.s, o.outB ? pathLength(path) : hits[hits.length - 1]!.s];
    let circle: Laid["circle"];
    const ends = [!o.outA, !o.outB];
    const at = r.int(0, 1);
    if (ends[at] && b - a > 260 && r.is(0.6)) {
      const s = at ? b - 86 : a + 86;
      const p = pathAt(path, s);
      if (circles.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= T.endsApart)) {
        circles.push(p);
        circle = at ? "end" : "start";
        if (at) [b, span[k]] = [s, [x0, x1 - 86 - T.endLeast - 6]];
        else [a, span[k]] = [s, [x0 + 86 + T.endLeast + 6, x1]];
      }
    }
    laid[k] = { path: cutPath(path, a, b), ...(circle && { circle }) };
    out.push(laid[k]!);
  }
  const gaps: number[][] = Array.from({ length: n - 1 }, () => []);
  // The outer rows are the street round it.
  const row = (k: number) => laid[k] ?? loop;
  for (const [s, doors] of [[0, sides[2].doors], [1, sides[3].doors]] as const)
    for (const d of doors) {
      if (d < x0 + c * 0.7 || d > x1 - c * 0.7) continue;
      const hit = crossPaths(throughPoints([f.at(d, s ? H : 0), f.at(d, s ? H - 160 : 160)], 1), loop.path)[0];
      if (!hit) continue;
      const pts: Point[] = [f.at(d, s ? H : 0), hit];
      const [k, k2] = s ? [n - 1, n - 2] : [0, 1];
      const g2 = s ? n - 2 : 0;
      if (r.is(0.3) && laid[k2] && d > span[k2]![0] + 60 && d < span[k2]![1] - 60 && k !== k2) {
        gaps[g2]!.push(d);
        pts.push(onto(laid[k2]!, f.at(d, V(k2, d))));
      }
      out.push({ path: throughPoints(pts, 90) });
    }
  const [uA, uB] = [(k: number) => Math.max(span[k]![0], span[k + 1]![0]), (k: number) => Math.min(span[k]![1], span[k + 1]![1])];
  for (const { k, u } of links(r, gaps, uA, uB, 330, 0.3)) {
    const [p, q] = [onto(row(k), f.at(u, k === 0 ? z0 : V(k, u))), onto(row(k + 1), f.at(u, k + 1 === n - 1 ? z1 : V(k + 1, u)))];
    if (Math.hypot(p.x - q.x, p.z - q.z) < 150) out.push({ path: throughPoints([p, q], 1) });
  }
}

/** The streets of a piece of land from this age. `turned`: an old grid's long streets run north and south. */
export function layPattern(age: Age, land: Land, r: Draws, turned: boolean): Laid[] {
  const out: Laid[] = [];
  if (age === 0) grid(frame(land, turned), r, out);
  else {
    const f = frame(land, land.w === land.h ? r.is(0.5) : land.h > land.w);
    (age === 1 ? bent : age === 2 ? winding : round)(f, r, out);
  }
  return out.filter((l) => l.path.length && pathLength(l.path) > 3 && pathEnd(l.path));
}
