/**
 * How local streets were laid, by age (Spec 24, Local streets by age), for a piece of land with a road or other lots on each side: old grids and the
 * suburbs of the 1970s to 90s here, the five layouts each of the 1950s and 60s and since 2000 in layouts.ts. Each is written along u and across v, and
 * turned to either direction of the map.
 */
import { TOWN_STREETS as T } from "../../config/towns";
import type { Age } from "../../config/towns";
import { pathEnd, pathLength, throughPoints, turnOf } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import type { Draws } from "./draws";
import { layLayout } from "./layouts";
import type { Look } from "./layouts";
import { ease, frame, spread } from "./rows";
import type { Frame, Land } from "./rows";
import { onto } from "./streetGraph";
import type { Laid } from "./streetGraph";

/** Before 1950: blocks in lines, now and then a street left out or a row of blocks half a block out of line. */
function grid(f: Frame, r: Draws, out: Laid[], whole?: Look["whole"]): void {
  const nx = Math.max(1, Math.round(f.W / T.blockShort));
  const ny = Math.max(1, Math.round(f.H / T.blockLong));
  const [bx, bz] = [f.W / nx, f.H / ny];
  // Bands that stand out of line: inside the land only, for the others' streets come out on the roads.
  const off = new Array<boolean>(ny).fill(false);
  if (ny >= 5 && nx >= 4 && r.is(T.shifted)) {
    const from = r.int(1, ny - 3);
    for (let j = from; j <= Math.min(ny - 2, from + r.int(0, 1)); j++) off[j] = !whole;
  }
  const cross = off.map((o) => Array.from({ length: nx + 1 }, (_, i) => (o ? i >= 1 && i < nx - 1 : i > 0 && i < nx)));
  const row = Array.from({ length: ny + 1 }, (_, j) => new Array<boolean>(nx).fill(j > 0 && j < ny));
  const four = (i: number, j: number) => i > 0 && i < nx && j > 0 && j < ny && !off[j - 1] && !off[j] && cross[j - 1]![i]! && cross[j]![i]! && row[j]![i - 1]! && row[j]![i]!;
  for (let j = 1; j < ny; j++)
    for (let i = 1; i < nx; i++) {
      if (r.is(T.skipped) && four(i, j) && four(i, j + 1) && !whole?.(f.at(i * bx, (j + 0.5) * bz))) cross[j]![i] = false;
      if (r.is(T.skipped) && four(i, j) && four(i + 1, j) && !whole?.(f.at((i + 0.5) * bx, j * bz))) row[j]![i] = false;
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
  const on: { u: number; from: Point & { h: number }; laid?: Laid }[][] = Array.from({ length: n }, () => []);
  for (let s = 0; s + 1 < n; s++) on[s]!.push({ u: lo + (hi - lo) * r.in(0.3, 0.7), from: { x: NaN, z: NaN, h: 0 } });
  /** Side streets that turn into the one beside them, or found no room for an end of their own: from their way to this point, and on to the street beside them once all are laid. */
  const loose: { from: Point & { h: number }; tip: Point; beside: () => (Laid | undefined)[] }[] = [];
  ways.forEach((way, s) => {
    const start = (u: number) => onto(way.laid, f.at(u, way.V(u)));
    /** Off the way at `u` toward a point: nearly square to it, whatever its slope there. */
    const off = (u: number, to: Point): Point[] => leave(start(u), to);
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
      let all = spread(lo, hi, fixed, had.length ? T.rows * 1.12 : T.rows);
      // (Whether the other side's have places of their own to come out at: then these give way.)
      const held = (d < 0 ? s === n - 1 && sides[3].doors.some((u) => u >= lo && u <= hi) : s === 0 && sides[2].doors.some((u) => u >= lo && u <= hi)) || (d < 0 ? s < n - 1 : s > 0);
      // (On short land as many as on the first side don't fit between those: one fewer where that leaves no gap, or some right across from one.)
      if (all.length > 2 && (had.length ? all.length === had.length : held && !fixed.length)) {
        const less = spread(lo + T.fewerIn, hi - T.fewerIn, fixed, T.rows * 1.12);
        if (less[0]! < lo + T.fewerIn + 1 && less[less.length - 1]! > hi - T.fewerIn - 1 && less.every((v, k) => k === 0 || v - less[k - 1]! <= T.rowsMost)) all = less;
      }
      // The second side's leave halfway between the first's: three ways meet there, not four. (One that finds no place on the way isn't laid.)
      const from = had.length ? starts(all, had, lo, hi, T.crossCost) : all;
      const tips = all.filter((_, k) => Number.isFinite(from[k]));
      const leaves = from.filter(Number.isFinite);
      had = leaves;
      const loopAt = line - d * (side ? side.inset : T.behindLots);
      const tipAt = line - d * (side ? side.inset - 7.5 - 34 + T.endBack - 1 : T.endBack);
      const tip = (k: number, v: number): Point => f.at(tips[k]! + lean(tips[k]!), v);
      const taken = new Set<number>();
      /** What was laid from each. */
      const own: (Laid | undefined)[] = tips.map(() => undefined);
      const lay = (k: number, l: Laid) => {
        out.push(l);
        own[k] = l;
      };
      const dead = (k: number): boolean => {
        const [a, u] = [start(leaves[k]!), leaves[k]!];
        for (const less of [0, 22, 44]) {
          const v = tipAt - d * less;
          const end = tip(k, v);
          if (!clear(end) || Math.hypot(end.x - a.x, end.z - a.z) < T.endLeast) continue;
          const q = tips[k]! + lean(tips[k]!);
          lay(k, { path: throughPoints([...leave(a, end), f.at(u + 0.6 * (q - u), way.V(u) + 0.55 * (v - way.V(u))), end], 120), circle: "end" });
          circles.push(end);
          return true;
        }
        return false;
      };
      /** Whether the last one laid that isn't a way out is a dead end: two never stand side by side. */
      let ended = false;
      /** Ways out and through that a street beside them turns into: one each, so that none meet a few steps apart. */
      const joined = new Set<number>();
      tips.forEach((t, k) => {
        if (taken.has(k)) return;
        taken.add(k);
        const u = leaves[k]!;
        if (doors.includes(t)) return lay(k, { path: throughPoints([...off(u, f.at(t, line - d * 40)), f.at(t, line - d * 40), f.at(t, line)], 90) });
        const go = through.find((o) => o.u === t);
        if (go) {
          if (d > 0) go.from = start(u);
          const up = d > 0 ? go.from : start(u);
          // (Laid once both ends are known: the way after it comes later, whichever of its sides is first.)
          if (d < 0) lay(k, (go.laid = { path: throughPoints([...leave(go.from, f.at(t, line)), f.at(t, line), ...leave(up, f.at(t, line)).reverse()], 90) }));
          return;
        }
        const next = k + 1;
        const pair = next < tips.length && !fixed.includes(tips[next]!);
        const loop = (a = k, b = next) => {
          taken.add(b);
          ended = false;
          lay(a, { path: throughPoints([...off(leaves[a]!, tip(a, loopAt)), tip(a, loopAt), tip(b, loopAt), ...off(leaves[b]!, tip(b, loopAt)).reverse()], T.corner) });
          own[b] = own[a];
        };
        const by = (q: number) => own[q] ?? through.find((o) => o.u === tips[q])?.laid;
        if (pair && (ended || r.is(T.loops))) return loop();
        const into = pair ? undefined : [k - 1, k + 1].find((q) => fixed.includes(tips[q]!) && !joined.has(q));
        if (into !== undefined && (ended || r.is(T.turnsIn))) {
          joined.add(into);
          ended = false;
          loose.push({ from: start(u), tip: tip(k, loopAt), beside: () => [by(into)] });
          return;
        }
        if (dead(k)) return void (ended = true);
        if (pair) return loop();
        // One with the dead end before it, or joined to a street beside it.
        const was = own[k - 1];
        if (was?.circle) {
          const end = pathEnd(was.path);
          out.splice(out.indexOf(was), 1);
          circles.splice(circles.findIndex((c) => Math.hypot(c.x - end.x, c.z - end.z) < 1), 1);
          return loop(k - 1, k);
        }
        loose.push({ from: start(u), tip: tip(k, loopAt), beside: () => [by(k - 1), by(k + 1)] });
      });
    }
  });
  /** Where they meet the streets beside them: two on one street a few steps apart share a point. */
  const met: Point[] = [];
  for (const l of loose) {
    const ends = l.beside().flatMap((o) => (o ? [onto(o, l.tip)] : [])).sort((a, b) => Math.hypot(a.x - l.tip.x, a.z - l.tip.z) - Math.hypot(b.x - l.tip.x, b.z - l.tip.z));
    if (!ends[0]) continue;
    const end = met.find((q) => Math.hypot(q.x - ends[0]!.x, q.z - ends[0]!.z) < T.jog) ?? ends[0];
    met.push(end);
    // (Straight to its corner where a square start would leave it no room to turn.)
    const ways = [leave(l.from, l.tip), [l.from]].map((o) => throughPoints([...o, l.tip, end], T.corner));
    out.push({ path: ways.find((q) => q.every((o) => Math.abs(o.k) * T.cornerLeast <= 1)) ?? ways[1]! });
  }
}

/** From a point of a street (with its heading there) toward another point: a step within some 20° of square to it first, where the other lies
 *  farther round than that. */
function leave(from: Point & { h: number }, to: Point): Point[] {
  const want = Math.atan2(to.z - from.z, to.x - from.x);
  const side = Math.sin(want - from.h) > 0 ? 1 : -1;
  const square = from.h + (side * Math.PI) / 2;
  const by = turnOf(want - square);
  if (Math.abs(by) < 0.35) return [from];
  const h = square + 0.3 * Math.sign(by);
  return [from, { x: from.x + 30 * Math.cos(h), z: from.z + 30 * Math.sin(h) }];
}

/** Where streets to these places leave their way, on which others leave to the far side at `others`: in order, as far apart as homes on both sides of
 *  each need, near what they lead to, and each either right across from one of the others (at a cost of `cross`) or well away from all. NaN: no place. */
function starts(tips: readonly number[], others: readonly number[], lo: number, hi: number, cross: number): number[] {
  const at: { u: number; own: number }[] = others.map((u) => ({ u, own: cross }));
  // (Halfway between two of them is well away.)
  others.slice(1).forEach((u, k) => u - others[k]! > T.rowsTwo && at.push({ u: (u + others[k]!) / 2, own: 0 }));
  const n = Math.max(1, Math.round((hi - lo) / 6));
  for (let k = 0; k <= n; k++) {
    const u = lo + ((hi - lo) * k) / n;
    if (others.every((o) => Math.abs(o - u) >= T.jog)) at.push({ u, own: 0 });
  }
  at.sort((a, b) => a.u - b.u);
  const cost = (u: number, t: number) => Math.abs(u - t) / T.behindLots;
  let sums = at.map((c) => c.own + cost(c.u, tips[0]!));
  const from: number[][] = [];
  for (let k = 1; k < tips.length; k++) {
    const by: number[] = [];
    const next = at.map((c, i) => {
      let [best, m] = [Infinity, -1];
      for (let e = i - 1; e >= 0; e--) {
        const gap = c.u - at[e]!.u;
        if (gap < T.startsLeast) continue;
        const v = sums[e]! + (gap < T.rowsTwo ? T.startsNear * (1 - gap / T.rowsTwo) : 0);
        if (v < best) [best, m] = [v, e];
      }
      by.push(m);
      return best + c.own + cost(c.u, tips[k]!);
    });
    from.push(by);
    sums = next;
  }
  let i = sums.indexOf(Math.min(...sums));
  if (!Number.isFinite(sums[i]!)) return tips.map(() => NaN);
  const out = [at[i]!.u];
  for (let k = from.length - 1; k >= 0; k--) out.unshift(at[(i = from[k]![i]!)]!.u);
  return out;
}

/** The streets of a piece of land from this age, in this layout. */
export function layPattern(age: Age, land: Land, r: Draws, look: Look): Laid[] {
  const out: Laid[] = [];
  if (age === 0) grid(frame(land, look.turned), r, out, look.whole);
  else if (age === 2) winding(frame(land, look.turned), r, out);
  else layLayout(age, land, r, look, out);
  return out.filter((l) => l.path.length && pathLength(l.path) > 3 && pathEnd(l.path));
}
