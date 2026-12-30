/**
 * The streets of a neighborhood from the 1950s and 60s or since 2000 (Spec 24, Slice B): six layouts for each, so that no two side by side look alike.
 * All are made of one thing, streets side by side (`bundle`): straight across, round a corner, or out and back; what they end on differs.
 */
import { TOWN_STREETS as T } from "../../config/towns";
import type { Age } from "../../config/towns";
import { crossPaths, cutPath, nearestOnPath, pathAt, pathEnd, pathLength, pathStart, throughPoints, turnOf } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import type { Draws } from "./draws";
import { ease, fitting, frame, rowsOf, spread } from "./rows";
import type { Frame, Land, Row, Side } from "./rows";
import { onto } from "./streetGraph";
import type { Laid } from "./streetGraph";

/** A corner of a street in a frame: along, across, and the radius it is rounded with. */
type Vert = readonly [u: number, v: number, r?: number];

/** A street of a bundle: where its lots begin and end along it (m), and where others meet it. */
interface Line {
  laid: Laid;
  from: number;
  to: number;
  met: number[];
}

/** What the streets of a bundle do at one end. */
interface Ends {
  /** Where each ends on a street behind the side, where it comes out (null: nowhere), and the middle of its turning circle. */
  at: Vert[];
  door: (Vert | null)[];
  tip: Vert[];
  /** The street that lies along this side, if one does: those that come out end on it. */
  on?: Laid;
  /** What those that come out hang on. */
  to: Laid | null;
  /** At most so many are joined by one street behind the side. */
  most: number;
  /** Chance that one that comes out isn't joined to others there; that one between others stops short in a circle; that a single one ends in a circle. */
  alone: number;
  short: number;
  dead: number;
}

/** A side that is a street of the neighborhood itself. */
interface Own extends Side {
  on?: Laid;
  /** Every street that reaches it ends on it. */
  every?: boolean;
}

const flip = (s: Side, L: number): Side => ({ ...s, doors: s.doors.map((d) => L - d).sort((a, b) => a - b) });
const swap = (f: Frame): Frame => ({ ...f, W: f.H, H: f.W, sides: [f.sides[2], f.sides[3], f.sides[0], f.sides[1]], at: (u, v) => f.at(v, u) });
const mirror = (f: Frame): Frame => ({ ...f, sides: [f.sides[1], f.sides[0], flip(f.sides[2], f.W), flip(f.sides[3], f.W)], at: (u, v) => f.at(f.W - u, v) });
const upturn = (f: Frame): Frame => swap(mirror(swap(f)));
/** Everything in it shifted by a field that is nothing at its edges. `slope`: by how much of their distance that brings two streets closer at most. It
 *  is lessened (`keep`, before anything is laid) until streets this far apart by plan still have room for homes on both sides between them. */
const warp = (f: Frame, du: (u: number, v: number) => number, dv: (u: number, v: number) => number, slope: number): Frame => {
  let m = 1;
  return { ...f, at: (u, v) => f.at(u + m * du(u, v), v + m * dv(u, v)), keep: (gap) => void (m = Math.min(m, Math.max(0, (1 - T.rowsTwo / gap) / slope))) };
};
/** 0 along both edges of 0 to L, to where homes back onto them, then evenly up to 1 in the middle. */
const ramp = (x: number, L: number): number => Math.max(0, (Math.min(x, L - x) - T.behindLots) / (L / 2 - T.behindLots));
/** The least distance between two of these places. */
const least = (l: readonly number[]): number => l.slice(1).reduce((m, v, k) => Math.min(m, Math.abs(v - l[k]!)), Infinity);
/** How widely a street may turn round the corner between two sides: away from the main roads others' corners may meet there, and beside a street of the
 *  neighborhood itself that street may end before it. */
const cornerOf = (a: Own, b: Own): number => (a.road || b.road ? Infinity : a.on || b.on ? T.corner : T.cornerIn);
const leastOf = (l: readonly Row[]): number => Math.min(least(l.map((o) => o.a)), least(l.map((o) => o.b)));
/** 0 at both ends of 0 to L, 1 from `far` m on. */
const inner = (x: number, L: number, far: number): number => ease((Math.min(x, L - x) - 18) / far);

/** A street through these corners: with points between, so that it follows the frame's bends. */
function trail(f: Frame, verts: readonly Vert[], step = 88): (Point & { r?: number })[] {
  const out: (Point & { r?: number })[] = [];
  verts.forEach(([u, v, r = 0], k) => {
    if (k) {
      const [a, b, q = 0] = verts[k - 1]!;
      const L = Math.hypot(u - a, v - b);
      const [lo, hi] = [q ? q + 12 : 0, L - (r ? r + 12 : 0)];
      const n = Math.round((hi - lo) / step);
      if (hi - lo > 40) for (let e = q ? 0 : 1; e <= (r ? Math.max(n, 1) : n - 1); e++) {
        const t = (lo + ((hi - lo) * e) / Math.max(n, 1)) / L;
        out.push(f.at(a + (u - a) * t, b + (v - b) * t));
      }
    }
    out.push({ ...f.at(u, v), ...(r && { r }) });
  });
  return out;
}

/** What a neighborhood's streets are laid with. */
interface Job {
  r: Draws;
  out: Laid[];
  circles: Point[];
  /** Which streets hang together, each with one of its group; those that come out on a road hang on `ROAD`. (One that
   *  comes out at a neighbor's hangs on nothing by that: whether the way leads on to a road isn't known here.) */
  up: Map<Laid, Laid>;
}
const ROAD: Laid = { path: [] };
/** What a street that comes out on this side hangs on. */
const beyond = (s: Own): Laid | null => s.on ?? (s.road ? ROAD : null);
const rootOf = (j: Job, l: Laid): Laid => {
  let o = l;
  for (let q = j.up.get(o); q; q = j.up.get(o)) o = q;
  return o;
};
const join = (j: Job, a: Laid, b: Laid | null): void => {
  if (!b) return;
  const [p, q] = [rootOf(j, a), rootOf(j, b)];
  if (p !== q) j.up.set(p, q);
};
/** Lays a street that meets this one. */
const add = (j: Job, path: Path, on: Laid): void => {
  const l = { path };
  j.out.push(l);
  join(j, l, on);
};
const clear = (j: Job, p: Point): boolean => j.circles.every((c) => Math.hypot(c.x - p.x, c.z - p.z) >= T.endsApart);

/** Which of n streets are joined at this end, from one to another; the rest come out alone or end in a circle. */
function groupsOf(j: Job, f: Frame, e: Ends, ended: readonly boolean[]): { groups: [number, number][]; circle: boolean[] } {
  const n = e.at.length;
  const lone = e.door.map((d) => d !== null && (e.on !== undefined || j.r.is(e.alone)));
  const circle = e.at.map(() => false);
  if (n > 1 && !e.on)
    for (let k = 0; k < n; k++) {
      if (lone[k] || (k > 0 && !lone[k - 1]) || (k < n - 1 && !lone[k + 1])) continue;
      const p = f.at(e.tip[k]![0], e.tip[k]![1]);
      if (j.r.is(e.dead) && !ended[k] && clear(j, p)) {
        circle[k] = lone[k] = true;
        j.circles.push(p);
      } else lone[k > 0 ? k - 1 : k + 1] = false;
    }
  const groups: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    if (lone[k]) continue;
    let to = k;
    while (to + 1 < n && !lone[to + 1]) to++;
    for (let left = to - k + 1; left > 1; ) {
      let g = Math.min(left, j.r.int(2, Math.max(2, Math.min(n, e.most))));
      if (left - g === 1) g = left > 3 && g > 2 ? g - 1 : left;
      groups.push([k, k + g - 1]);
      k += g;
      left -= g;
    }
    k = to;
  }
  return { groups, circle };
}

/** Streets side by side, each from its place at one end through its corners to its place at the other. */
function bundle(j: Job, f: Frame, mids: readonly (readonly Vert[])[], ends: readonly [Ends, Ends]): Line[] {
  const first = groupsOf(j, f, ends[0], []);
  const tied = [first, groupsOf(j, f, ends[1], first.circle)];
  const back = ends.map((e, w) => {
    const of: ({ laid: Laid; inside: boolean } | undefined)[] = e.at.map(() => undefined);
    for (const [a, b] of tied[w]!.groups) {
      const laid: Laid = { path: [] };
      for (let k = a; k <= b; k++) of[k] = { laid, inside: k > a && k < b };
    }
    return of;
  });
  const [A, B] = ends;
  const start = (e: Ends, w: number, k: number): Vert[] => (tied[w]!.circle[k] ? [e.tip[k]!] : e.door[k] && (e.on || back[w]![k]?.inside || !back[w]![k] || e.alone > 0) ? [e.door[k]!, e.at[k]!] : [e.at[k]!]);
  const plan = mids.map((mid, k) => {
    const [a, b] = [start(A, 0, k), start(B, 1, k)];
    return { a, b, pts: trail(f, [...a, ...mid, ...[...b].reverse()]) };
  });
  // The streets behind the sides: each from the one that is first in its group to the last, on the bend that these really take there.
  ends.forEach((e, w) => {
    for (const [a, b] of tied[w]!.groups) {
      const { laid } = back[w]![a]!;
      laid.path = throughPoints(
        e.at.slice(a, b + 1).map(([u, v], i) => {
          const p = f.at(u, v);
          const k = a + i;
          return (k === a || k === b) && (w ? plan[k]!.b : plan[k]!.a).length === 2 ? onto({ path: throughPoints(plan[k]!.pts, T.sweep) }, p) : p;
        }),
        T.sweep,
      );
      j.out.push(laid);
    }
  });
  return plan.map(({ a, b, pts }, k) => {
    if (a.length === 1 && back[0]![k]?.inside) pts[0] = onto(back[0]![k]!.laid, pts[0]!);
    if (b.length === 1 && back[1]![k]?.inside) pts[pts.length - 1] = onto(back[1]![k]!.laid, pts[pts.length - 1]!);
    let path = throughPoints(pts, T.sweep);
    // (Drawn a little past a street of its own and cut where it meets it.)
    if (A.on && a.length === 2) path = cutPath(path, crossPaths(path, A.on.path).reduce((s, c) => (c.s < 60 ? Math.max(s, c.s) : s), 0), pathLength(path));
    if (B.on && b.length === 2) {
      const L = pathLength(path);
      path = cutPath(path, 0, crossPaths(path, B.on.path).reduce((s, c) => (c.s > L - 60 ? Math.min(s, c.s) : s), L));
    }
    let circle: Laid["circle"] = tied[0]!.circle[k] ? "start" : tied[1]!.circle[k] ? "end" : undefined;
    let [from, to] = [0, pathLength(path)];
    // Now and then one of those between others stops short of the street they end on.
    const free = [0, 1].filter((w) => (back[w]![k]?.inside && (w ? b : a).length === 1) || ends[w]!.on);
    if (!circle && free.length && to > 270) {
      const w = j.r.of(free);
      const s = w ? to - T.shortBy : T.shortBy;
      const p = pathAt(path, s);
      if (j.r.is(ends[w]!.short) && clear(j, p)) {
        j.circles.push(p);
        path = w ? cutPath(path, 0, s) : cutPath(path, s, to);
        circle = w ? "end" : "start";
        to = pathLength(path);
      }
    }
    const laid: Laid = { path, ...(circle && { circle }) };
    const whole = to;
    if (circle === "start") from = 50;
    else if (a.length === 2 && !A.on) from = nearestOnPath(path, f.at(A.at[k]![0], A.at[k]![1]).x, f.at(A.at[k]![0], A.at[k]![1]).z).s;
    if (circle === "end") to = whole - 50;
    else if (b.length === 2 && !B.on) to = nearestOnPath(path, f.at(B.at[k]![0], B.at[k]![1]).x, f.at(B.at[k]![0], B.at[k]![1]).z).s;
    j.out.push(laid);
    [a, b].forEach((e, w) => {
      if (w === 0 ? circle === "start" : circle === "end") return;
      const own = back[w]![k];
      if (own) join(j, laid, own.laid);
      if (e.length === 2) join(j, laid, ends[w]!.to);
    });
    return { laid, from, to, met: [] };
  });
}

/** Where a street may meet another near here: well away from all that do, or (`cross`) right where one does; else null. */
function placeOn(l: Line, s: number, cross: 0 | 1): number | null {
  const by = l.met.find((o) => Math.abs(o - s) < T.jog + 8);
  return by === undefined ? s : cross ? by : null;
}

/** Short streets from each street of a bundle to the next, so that no block is longer than `most` and every street is reached. `gaps`: where ways in cross already (m along the first). */
function rungs(j: Job, pairs: readonly (readonly [Line, Line])[], gaps: Map<Line, number[]>, most: number, cross: number): void {
  const { r } = j;
  for (const [a, b] of pairs) {
    const own = gaps.get(a) ?? [];
    for (let guard = 0; guard < 8; guard++) {
      const cuts = [a.from, ...own, a.to].sort((x, y) => x - y);
      let i = 1;
      for (let q = 2; q < cuts.length; q++) if (cuts[q]! - cuts[q - 1]! > cuts[i]! - cuts[i - 1]!) i = q;
      const [lo, hi] = [cuts[i - 1]!, cuts[i]!];
      if (hi - lo < 110 || (hi - lo <= most && rootOf(j, a.laid) === rootOf(j, b.laid))) break;
      let found = false;
      const lay = (s: number, tight: boolean): boolean => {
        const [end, square] = tight ? [45, 0.84] : [55, 0.86];
        if (s - lo < end || hi - s < end) return false;
        const p = pathAt(a.laid.path, s);
        const q = nearestOnPath(b.laid.path, p.x, p.z);
        if (q.d < 45 || q.d > (tight ? 200 : 150) || q.s < b.from + T.corner + 6 || q.s > b.to - T.corner - 6) return false;
        const h = Math.atan2(q.z - p.z, q.x - p.x);
        if (Math.abs(Math.sin(h - p.h)) < square || Math.abs(Math.sin(h - q.h)) < square) return false;
        const to = placeOn(b, q.s, tight ? 1 : 0);
        if (to === null) return false;
        add(j, throughPoints([p, to === q.s ? q : pathAt(b.laid.path, to)], 1), a.laid);
        own.push(s);
        if (!a.met.includes(s)) a.met.push(s);
        if (!b.met.includes(to)) b.met.push(to);
        join(j, a.laid, b.laid);
        return true;
      };
      for (let t = 0; t < 12 && !found; t++) {
        const wide = t < 8 ? 0.17 : 0.28;
        const s = placeOn(a, lo + (hi - lo) * r.in(0.5 - wide, 0.5 + wide), r.is(cross) ? 1 : 0);
        found = s !== null && lay(s, false);
      }
      // One that hangs on nothing yet: wherever there is a place, from the middle out.
      if (!found && rootOf(j, a.laid) !== rootOf(j, b.laid))
        for (let e = 0; e < (hi - lo) / 2 && !found; e += 9)
          for (const s of [(lo + hi) / 2 + e, (lo + hi) / 2 - e]) {
            const at = placeOn(a, s, 1);
            if (at !== null && lay(at, true)) {
              found = true;
              break;
            }
          }
      if (!found) break;
    }
  }
}
/** The ways in from a side that the streets run along: straight to the first of them, some on through a few more. `lines`: from that side inward. */
function waysIn(j: Job, f: Frame, side: 0 | 1 | 2 | 3, lines: readonly Line[], gaps: Map<Line, number[]>, deep: number): void {
  const { r } = j;
  const at = (d: number, e: number): Point => (side === 0 ? f.at(e, d) : side === 1 ? f.at(f.W - e, d) : side === 2 ? f.at(d, e) : f.at(d, f.H - e));
  const own = f.sides[side] as Own;
  if (own.every) return;
  for (const d of own.doors) {
    let p = at(d, 0);
    if (own.on) p = onto(own.on, p);
    const i = at(d, 45);
    const h = Math.atan2(i.z - p.z, i.x - p.x);
    const ray: Path = [{ x: p.x, z: p.z, h, k: 0, l: 900 }];
    const hits = lines.flatMap((l, k) => crossPaths(ray, l.laid.path).map((c) => ({ k, s: c.s, t: c.t, angle: c.angle }))).sort((a, b) => a.s - b.s);
    const first = hits[0];
    if (first && first.k === 0 && first.s < 200 && first.angle > 1.15 && first.t > lines[0]!.from + 45 && first.t < lines[0]!.to - 45 && placeOn(lines[0]!, first.t, 0) !== null) {
      const go = r.is(0.5) ? 0 : r.int(1, deep);
      let last = first;
      lines[0]!.met.push(first.t);
      join(j, lines[0]!.laid, beyond(own));
      for (let q = 1; q <= go; q++) {
        const c = hits[q];
        const l = lines[q];
        if (!c || !l || c.k !== q || c.angle < 1.15 || c.t < l.from + 60 || c.t > l.to - 60 || placeOn(l, c.t, 0) === null) break;
        // (Between the two, counted along the one that comes first in its bundle.)
        l.met.push(c.t);
        join(j, l.laid, lines[0]!.laid);
        gaps.set(lines[q - 1]!, [...(gaps.get(lines[q - 1]!) ?? []), last.t]);
        gaps.set(l, [...(gaps.get(l) ?? [])]);
        last = c;
      }
      add(j, cutPath(ray, 0, last.s), lines[0]!.laid);
      continue;
    }
    enter(j, p, at(d, own.on ? 25 : 36), lines, beyond(own));
  }
}
/** Ways in between the ends of two streets, for openings that none of them comes out at: to the street behind the side if they are joined there, else to the nearer
 *  of the two. */
function between(j: Job, f: Frame, side: 0 | 1 | 2 | 3, lines: readonly Line[], had: readonly number[]): void {
  const own = f.sides[side] as Own;
  const at = (d: number, e: number): Point => (side === 0 ? f.at(e, d) : side === 1 ? f.at(f.W - e, d) : side === 2 ? f.at(d, e) : f.at(d, f.H - e));
  for (const d of own.every ? [] : own.doors) {
    if (had.some((o) => Math.abs(o - d) < 0.01)) continue;
    const [p, i] = [at(d, 0), at(d, own.inset + 34)];
    const ray: Path = [{ x: p.x, z: p.z, h: Math.atan2(i.z - p.z, i.x - p.x), k: 0, l: own.inset + 24 }];
    let hit: { l: Laid; s: number; t: number } | null = null;
    for (const l of j.out) for (const c of crossPaths(ray, l.path)) if (!hit || c.s < hit.s) hit = c.angle > 1 ? { l, s: c.s, t: c.t } : hit;
    if (hit) {
      if (hit.t < 24 || hit.t > pathLength(hit.l.path) - 24) continue;
      join(j, hit.l, beyond(own));
      add(j, cutPath(ray, 0, hit.s), hit.l);
    } else enter(j, p, i, lines, beyond(own), 1.75);
  }
}
/** Whether a street turns a corner here: a street that met it there would leave the corner no room. */
const bends = (path: Path, s: number): boolean => Math.abs(turnOf(pathAt(path, s + T.corner / 3).h - pathAt(path, s - T.corner / 3).h)) > 0.35;
/** A way in that turns to meet the nearest street squarely. */
function enter(j: Job, p: Point, i: Point, lines: readonly Line[], on: Laid | null, most = 1.3): boolean {
  let best: { l: Line; q: ReturnType<typeof nearestOnPath> } | null = null;
  for (const l of lines) {
    const q = nearestOnPath(l.laid.path, i.x, i.z);
    if (!best || q.d < best.q.d) best = { l, q };
  }
  if (!best || best.q.d < 8 || best.q.d > 170 || best.q.s < best.l.from + 20 || best.q.s > best.l.to - 20) return false;
  const { l, q: near } = best;
  // Right across from a street that ends there, if one does, or else well beside it: squarely either way.
  const by = l.met.find((o) => Math.abs(o - near.s) < T.jog + 8);
  for (const s of by === undefined ? [near.s, ...[16, 32, 48].flatMap((d) => [near.s - d, near.s + d])] : [by, ...(near.s < by ? [-1, 1] : [1, -1]).map((d) => by + d * (T.jog + 9))]) {
    // (A street's corner at its end needs its length.)
    if (s < l.from + T.corner + 6 || s > l.to - T.corner - 6 || (s !== by && (bends(l.laid.path, s) || l.met.some((o) => Math.abs(o - s) < T.jog + 8)))) continue;
    const q = s === near.s ? near : pathAt(l.laid.path, s);
    const h = Math.atan2(q.z - i.z, q.x - i.x);
    const bend = Math.abs(turnOf(h - Math.atan2(i.z - p.z, i.x - p.x)));
    if (bend > most || Math.abs(Math.sin(h - q.h)) < 0.83 || (0.98 * Math.min(Math.hypot(i.x - p.x, i.z - p.z), Math.hypot(q.x - i.x, q.z - i.z))) / Math.tan(bend / 2) < T.bend) continue;
    if (s !== by) l.met.push(s);
    join(j, l.laid, on);
    add(j, throughPoints([p, i, q], T.corner), l.laid);
    return true;
  }
  return false;
}

/** How a layout's streets end and cross. */
interface How {
  /** At either end: see `Ends`. */
  most: [number, number];
  alone: number;
  short: number;
  dead: number;
  /** The longest block (m), how often a short street goes straight on, and through how many streets a way in may go. */
  block: number;
  cross: number;
  deep: number;
}
const tipIn = (s: Side): number => s.inset - 7.5 - 34 + T.endBack - 1;
const past = (s: Own): number => (s.on ? -14 : 0);

function pairsOf(lines: readonly Line[]): [Line, Line][] {
  return lines.slice(1).map((l, k) => [lines[k]!, l]);
}

/** The openings on a side that streets across it can come out at without leaving land between two of them that neither reaches. */
const s0 = (s: Own, lo: number, hi: number): readonly number[] => (s.every ? s.doors : fitting(lo, hi, s.doors));

/** Where streets across the land from its first side to its second lie. */
function rowsIn(f: Frame): Row[] {
  const [A, B, N, S] = f.sides as readonly [Own, Own, Side, Side];
  const [lo, hi] = [N.inset, f.H - S.inset];
  return rowsOf(lo, hi, s0(A, lo, hi), s0(B, lo, hi));
}
/** These streets. */
function rows(j: Job, f: Frame, how: How, list: readonly Row[] = rowsIn(f)): void {
  const [A, B] = f.sides as readonly [Own, Own, Side, Side];
  f.keep?.(leastOf(list));
  const [uA, uB] = [A.inset, f.W - B.inset];
  const end = (s: Own, w: 0 | 1): Ends => ({
    at: list.map((o) => (w ? [uB, o.b] : [uA, o.a])),
    door: list.map((o) => (s.every || (w ? o.outB : o.outA) ? (w ? [f.W - past(s), o.b] : [past(s), o.a]) : null)),
    tip: list.map((o) => (w ? [f.W - tipIn(s), o.b] : [tipIn(s), o.a])),
    ...(s.on && s.every && { on: s.on }),
    to: beyond(s),
    most: how.most[w],
    alone: how.alone,
    short: how.short,
    dead: how.dead,
  });
  const lines = bundle(j, f, list.map((o) => (Math.abs(o.a - o.b) < 1 ? [] : [0.25, 0.5, 0.75].map((t): Vert => [uA + (uB - uA) * t, o.a + (o.b - o.a) * ease(t)]))), [end(A, 0), end(B, 1)]);
  between(j, f, 0, lines, list.filter((o) => o.outA).map((o) => o.a));
  between(j, f, 1, lines, list.filter((o) => o.outB).map((o) => o.b));
  finish(j, f, lines, how, [[2, lines], [3, [...lines].reverse()]]);
}
function finish(j: Job, f: Frame, lines: readonly Line[], how: How, sides: readonly (readonly [0 | 1 | 2 | 3, readonly Line[]])[]): void {
  const gaps = new Map<Line, number[]>();
  for (const [s, l] of sides) waysIn(j, f, s, l, gaps, how.deep);
  // (A way in from the far side is counted along the later street of two: carried over to the earlier one.)
  const order = new Map(lines.map((l, k) => [l, k]));
  const own = new Map<Line, number[]>();
  for (const [l, list] of gaps)
    for (const s of list) {
      const k = order.get(l)!;
      const p = pathAt(l.laid.path, s);
      const next = [k - 1, k + 1].flatMap((q) => (lines[q] ? [{ q, n: nearestOnPath(lines[q]!.laid.path, p.x, p.z) }] : [])).find(({ q, n }) => lines[q]!.met.some((m) => Math.abs(m - n.s) < 25));
      if (!next) continue;
      const [e, at] = next.q < k ? [lines[next.q]!, next.n.s] : [l, s];
      own.set(e, [...(own.get(e) ?? []), at]);
    }
  rungs(j, pairsOf(lines), own, how.block, how.cross);
}

/** Streets round the corner between the first side and the third, one inside the other, and one in the corner itself. `sweep`: the outermost one's radius. */
function corner(j: Job, f: Frame, how: How, sweep: number): void {
  const [A, B, N, S] = f.sides;
  const [a0, a1, b0, b1] = [A.inset + T.rows, f.W - B.inset, N.inset + T.rows, f.H - S.inset];
  // (As many as the longer way has room for, where the shorter way has too.)
  const [byN, byA] = [fitting(a0, a1, N.doors), fitting(b0, b1, A.doors)];
  const pitch = Math.max(T.rows, (T.rowsLeast * Math.max(a1 - a0, b1 - b0)) / Math.min(a1 - a0, b1 - b0));
  const list = a1 - a0 >= b1 - b0 ? rowsOf(a0, a1, byN, byA, b0, b1, pitch) : rowsOf(b0, b1, byA, byN, a0, a1, pitch).map((o) => ({ a: o.b, b: o.a, outA: o.outB, outB: o.outA }));
  const n = list.length;
  f.keep?.(leastOf(list));
  const wide = (k: number) => Math.max(T.corner, Math.min(sweep - (n - 1 - k) * T.rows, k === n - 1 ? cornerOf(B, S) : Infinity, list[k]!.a - A.inset - 38, list[k]!.b - N.inset - 38));
  const more = { alone: how.alone, short: how.short, dead: how.dead };
  // (The one in the corner lies along both sides, and is no longer than its bend.)
  const [e, bend] = [T.rows / 2 + 2, j.r.in(T.corner, 1.6 * T.corner)];
  const lines = bundle(j, f, [[[A.inset, N.inset, bend]], ...list.map((o, k): Vert[] => [[o.a, o.b, wide(k)]])], [
    { at: [[A.inset + e, N.inset], ...list.map((o): Vert => [o.a, N.inset])], door: [null, ...list.map((o): Vert | null => (o.outA ? [o.a, 0] : null))], tip: [[A.inset + e, N.inset], ...list.map((o): Vert => [o.a, tipIn(N)])], most: how.most[0], to: beyond(N), ...more },
    { at: [[A.inset, N.inset + e], ...list.map((o): Vert => [A.inset, o.b])], door: [null, ...list.map((o): Vert | null => (o.outB ? [0, o.b] : null))], tip: [[A.inset, N.inset + e], ...list.map((o): Vert => [tipIn(A), o.b])], most: how.most[1], to: beyond(A), ...more },
  ]);
  const inward = [...lines].reverse();
  between(j, f, 2, lines, list.filter((o) => o.outA).map((o) => o.a));
  between(j, f, 0, lines, list.filter((o) => o.outB).map((o) => o.b));
  finish(j, f, lines, how, [[1, inward], [3, inward]]);
}

/** Streets out from the third side and back to it, one inside the other. */
function horseshoe(j: Job, f: Frame, how: How, sweep: number): void {
  const [A, B, N, S] = f.sides;
  const [lo, hi] = [A.inset, f.W - B.inset];
  const doors = fitting(lo, hi, N.doors);
  let at = spread(lo, hi, doors);
  for (const p of at.length % 2 ? [96, 78, 110] : []) {
    const even = spread(lo, hi, doors, p);
    if (even.length % 2 || even.some((u, k) => k > 0 && u - even[k - 1]! > T.rowsMost)) continue;
    at = even;
    break;
  }
  f.keep?.(least(at));
  // (Of an odd number the middle one comes from the innermost street's far end.)
  const mid = at.length % 2 ? at[at.length >> 1]! : null;
  if (mid !== null) at = at.filter((u) => u !== mid);
  const end = f.H - S.inset;
  const most = Math.max(1, Math.floor((end - N.inset - 105) / T.rows) + 1);
  const m = Math.min(at.length / 2, most);
  const legs = Array.from({ length: m }, (_, k) => [at[k]!, at[at.length - 1 - k]!, end - k * T.rows] as const);
  const door = (u: number): Vert | null => (doors.some((d) => Math.abs(d - u) < 0.01) ? [u, 0] : null);
  const more = { alone: how.alone, short: how.short, dead: how.dead };
  const side = (w: 0 | 1): Ends => ({ at: legs.map((l) => [l[w], N.inset]), door: legs.map((l) => door(l[w])), tip: legs.map((l) => [l[w], tipIn(N)]), most: how.most[w], to: beyond(N), ...more });
  const wide = (k: number, by: Side) => Math.max(T.corner, Math.min(sweep - k * T.rows, k ? Infinity : cornerOf(by, S), (legs[k]![1] - legs[k]![0]) / 2 - 14, legs[k]![2] - N.inset - 38));
  // (Its circle comes first: the streets beside it then don't end in one.)
  const out = mid !== null && door(mid) !== null;
  const far = mid === null || legs[m - 1]![2] - tipIn(N) < T.endLeast + 10 ? undefined : out ? 0 : [0, 24, 48, 72].map((less) => tipIn(N) + less).find((v) => clear(j, f.at(mid, v)));
  if (far !== undefined && !out) j.circles.push(f.at(mid!, far));
  const lines = bundle(j, f, legs.map(([a, b, v], k): Vert[] => [[a, v, wide(k, A)], [b, v, wide(k, B)]]), [side(0), side(1)]);
  if (mid !== null && far !== undefined) {
    const l = lines[m - 1]!;
    const p = onto(l.laid, f.at(mid, legs[m - 1]![2]));
    const laid: Laid = { path: throughPoints(trail(f, [[mid, legs[m - 1]![2]], [mid, far]]).map((q, k) => (k ? q : p)), T.sweep), ...(!out && { circle: "end" }) };
    j.out.push(laid);
    l.met.push(nearestOnPath(l.laid.path, p.x, p.z).s);
    join(j, laid, l.laid);
    if (out) join(j, laid, beyond(N));
  }
  between(j, f, 2, lines, doors);
  finish(j, f, lines, how, [[0, lines], [1, lines], [3, lines]]);
}

/** Where the streets across the inside of a loop lie, with its own two sides. */
function across(f: Frame): Row[] {
  const [A, B, N, S] = f.sides as readonly [Own, Own, Own, Own];
  const [lo, hi] = [N.inset, f.H - S.inset];
  return rowsOf(lo, hi, A.every ? [] : fitting(lo, hi, A.doors), B.every ? [] : fitting(lo, hi, B.doors));
}
/** One street round the land, its corners cut each in its own way, and streets across inside it. */
function loop(j: Job, f: Frame, how: How, list: readonly Row[] = across(f)): void {
  const { r, out } = j;
  const [A, B, N, S] = f.sides as readonly [Own, Own, Own, Own];
  const [x0, x1, z0, z1] = [A.inset, f.W - B.inset, N.inset, f.H - S.inset];
  const [w, h] = [x1 - x0, z1 - z0];
  const small = Math.min(w, h);
  // How far each corner may be cut before a way in would miss the street: from the doors on the two sides that meet there.
  const near = (s: Side, L: number, last: boolean) => Math.min(Infinity, ...s.doors.map((d) => (last ? L - d : d)));
  const room = [
    Math.min(near(A, f.H, false) - z0, near(N, f.W, false) - x0),
    Math.min(near(N, f.W, true) - (f.W - x1), near(B, f.H, false) - z0),
    Math.min(near(B, f.H, true) - (f.H - z1), near(S, f.W, true) - (f.W - x1)),
    Math.min(near(S, f.W, false) - x0, near(A, f.H, true) - (f.H - z1)),
  ];
  const cut = room.map(() => Math.min(r.in(40, 110), 0.42 * small));
  const wide = [0, 1, 2, 3].sort((a, b) => Math.min(room[b]!, 330) - Math.min(room[a]!, 330) || r() - 0.5).slice(0, r.int(1, 2));
  for (const k of wide) cut[k] = Math.max(cut[k]!, Math.min(room[k]! - 8, r.in(0.5, 0.9) * small, 320));
  // (Two corners share a side.)
  for (let k = 0; k < 4; k++) {
    const l = k % 2 ? h : w;
    const over = cut[k]! + cut[(k + 1) % 4]! + 40 - l;
    const more = cut[k]! > cut[(k + 1) % 4]! ? k : (k + 1) % 4;
    if (over > 0) cut[more] = Math.max(T.corner, cut[more]! - over);
  }
  // (Between these two the land outside a corner is too deep for the homes along the street, and too shallow for a street of its own.)
  for (const k of [0, 1, 2, 3]) {
    if (cut[k]! > T.cornerDeep[0] && cut[k]! < T.cornerDeep[1]) cut[k] = T.cornerDeep[0];
    if (cut[k]! <= T.cornerDeep[0]) cut[k] = Math.min(cut[k]!, cornerOf(k % 3 ? B : A, k < 2 ? N : S));
  }
  // (The two that run along the streets inside come no closer to them than half of what there is to spare; what is left the bends may have.)
  // (With no street inside there is any amount.)
  const spare = Math.min(small, Math.max(0, 0.5 * (leastOf(list) - T.rowsTwo)));
  f.keep?.(leastOf(list) - spare);
  const c: [number, number][] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const into: [number, number][] = [[0, 1], [-1, 0], [0, -1], [1, 0]];
  const verts: Vert[] = [];
  for (let k = 0; k < 4; k++) {
    const [a, b] = [c[k]!, c[(k + 1) % 4]!];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [lo, hi] = [cut[k]! + 25, L - cut[(k + 1) % 4]! - 25];
    const m = hi - lo > 60 ? Math.max(1, Math.round((hi - lo) / 130)) : 0;
    const pull = Math.min(r.in(0, 0.07 * small), k % 2 ? Infinity : spare);
    verts.push([a[0], a[1], cut[k]!]);
    for (let e = 0; e <= m; e++) {
      const s = m ? lo + ((hi - lo) * e) / m : (lo + hi) / 2;
      const o = pull * Math.sin((Math.PI * s) / L);
      verts.push([a[0] + ((b[0] - a[0]) * s) / L + into[k]![0] * o, a[1] + ((b[1] - a[1]) * s) / L + into[k]![1] * o]);
    }
  }
  // (From the middle of its longest straight round and back.)
  const pts = verts.map(([u, v, q]) => ({ ...f.at(u, v), ...(q && { r: q }) }));
  const next = (k: number) => pts[(k + 1) % pts.length]!;
  const long = pts.map((q, k) => Math.hypot(next(k).x - q.x, next(k).z - q.z));
  const k0 = long.indexOf(Math.max(...long));
  const from = { x: (pts[k0]!.x + next(k0).x) / 2, z: (pts[k0]!.z + next(k0).z) / 2 };
  const ring: Laid = { path: throughPoints([from, ...pts.slice(k0 + 1), ...pts.slice(0, k0 + 1), from], T.sweep) };
  out.push(ring);
  const round: Line = { laid: ring, from: 0, to: pathLength(ring.path), met: [] };
  // A dead end into a corner that is cut widely.
  const corners: Line[] = [];
  wide.forEach((k) => {
    const [a, b] = [k === 0 || k === 3 ? tipIn(A) : f.W - tipIn(B), k < 2 ? tipIn(N) : f.H - tipIn(S)];
    const p = f.at(a, b);
    const q = nearestOnPath(ring.path, p.x, p.z);
    if (q.d < T.endLeast || !r.is(0.8) || !clear(j, p)) return;
    j.circles.push(p);
    round.met.push(q.s);
    const l = { path: throughPoints([q, p], 1), circle: "end" as const };
    out.push(l);
    join(j, l, ring);
    corners.push({ laid: l, from: 0, to: q.d, met: [] });
  });
  // Streets across, from one side of it to the other.
  const lines: Line[] = [];
  const used = new Set<string>();
  for (const o of list.slice(1, -1)) {
    const verts: Vert[] = [[past(A) + (o.outA ? 0 : x0 - 40), o.a], [x0 + 0.3 * w, o.a + (o.b - o.a) * 0.22], [x0 + 0.7 * w, o.a + (o.b - o.a) * 0.78], [o.outB ? f.W - past(B) : x1 + 40, o.b]];
    let path = throughPoints(trail(f, verts), T.sweep);
    let hits = crossPaths(path, ring.path);
    if (hits.length < 2) continue;
    const [p, q] = [hits[0]!, hits[hits.length - 1]!];
    // (Comes out where it crosses the street round it squarely; else that way in finds its own place.)
    const outA = o.outA && p.angle > 1.1 && !A.on;
    const outB = o.outB && q.angle > 1.1 && !B.on;
    let [a, b] = [outA ? 0 : p.s, outB ? pathLength(path) : q.s];
    let circle: Laid["circle"];
    const free = [!outA && p.angle > 0.5, !outB && q.angle > 0.5];
    const flat = [!outA && p.angle < 1.05, !outB && q.angle < 1.05];
    const at = flat[0] ? 0 : flat[1] ? 1 : r.int(0, 1);
    if (b - a > 250 && free[at] && (flat[at] || r.is(how.short))) {
      const back = T.shortBy / Math.max(0.6, Math.sin(at ? q.angle : p.angle));
      const s = at ? b - back : a + back;
      const m = pathAt(path, s);
      if (clear(j, m)) {
        j.circles.push(m);
        circle = at ? "end" : "start";
        if (at) b = s;
        else a = s;
      }
    }
    path = cutPath(path, a, b);
    hits = [];
    const laid: Laid = { path, ...(circle && { circle }) };
    out.push(laid);
    if (circle !== "start") round.met.push(p.t);
    if (circle !== "end") round.met.push(q.t);
    join(j, laid, ring);
    if (outA) join(j, laid, beyond(A));
    if (outB) join(j, laid, beyond(B));
    if (outA) used.add(`0 ${o.a}`);
    if (outB) used.add(`1 ${o.b}`);
    lines.push({ laid, from: circle === "start" ? 50 : p.s - a, to: circle === "end" ? b - a - 50 : q.s - a, met: [] });
  }
  for (const s of [0, 1, 2, 3] as const) {
    const own = f.sides[s] as Own;
    for (const d of own.doors) {
      if (used.has(`${s} ${d}`)) continue;
      const at = (e: number): Point => (s === 0 ? f.at(e, d) : s === 1 ? f.at(f.W - e, d) : s === 2 ? f.at(d, e) : f.at(d, f.H - e));
      enter(j, own.on ? onto(own.on, at(0)) : at(0), at(own.on ? 25 : 36), [round], beyond(own));
    }
  }
  const all = lines.length ? [[lines[0]!, round] as [Line, Line], ...pairsOf(lines), [lines[lines.length - 1]!, round] as [Line, Line]] : [];
  // (The gap to the street round it and the one to the next street are two: each has its own list.)
  const first = all.slice(0, 1);
  const rest = all.slice(1);
  rungs(j, first, new Map(), how.block, how.cross);
  rungs(j, rest, new Map(), how.block, how.cross);
  // (It begins where a street meets it: a beginning anywhere else would be a meeting of its own, a few steps from another.)
  const s = round.met[0];
  if (s !== undefined && s > 1 && s < round.to - 1) ring.path = [...cutPath(ring.path, s, round.to), ...cutPath(ring.path, 0, s)];
}

/** Streets that hang together but on no road: a short street to the nearest of the others, square to both. */
function tie(j: Job): void {
  if (!j.out.some((l) => rootOf(j, l) === rootOf(j, ROAD))) return;
  for (let guard = 0; guard < 4; guard++) {
    const apart = j.out.filter((l) => l.path.length && rootOf(j, l) !== rootOf(j, ROAD) && pathLength(l.path) > 90);
    if (!apart.length) return;
    let best: { p: Point; q: Point; d: number; a: Laid; b: Laid } | null = null;
    for (const a of apart) {
      const L = pathLength(a.path);
      for (let s = 45; s < L - 45; s += 12) {
        const p = pathAt(a.path, s);
        for (const b of j.out) {
          if (rootOf(j, b) === rootOf(j, a) || pathLength(b.path) < 90) continue;
          const q = nearestOnPath(b.path, p.x, p.z);
          if (q.d < 45 || q.d > 200 || (best && q.d >= best.d) || q.s < 45 || q.s > pathLength(b.path) - 45) continue;
          if (Math.abs(Math.sin(Math.atan2(q.z - p.z, q.x - p.x) - p.h)) < 0.84 || bends(a.path, s) || bends(b.path, q.s)) continue;
          best = { p, q, d: q.d, a, b };
        }
      }
    }
    if (!best) return;
    add(j, throughPoints([best.p, best.q], 1), best.a);
    join(j, best.a, best.b);
  }
}

/** A street from the third side to the fourth; the land on its first side as a frame of its own, with the street along its second. */
function split(j: Job, f: Frame, sway: number, tips = false): { draw(): void; lay(): void; half(mirrored: boolean, side: Partial<Own>): Frame; narrow(mirrored: boolean): number; ends(v: number): boolean } {
  const { r } = j;
  const [, , N, S] = f.sides;
  const near = (s: Side) => s.doors.filter((d) => d > 0.36 * f.W && d < 0.64 * f.W);
  const pick = (l: readonly number[]) => (l.length ? r.of(l) : undefined);
  const [dN, dS] = [pick(near(N)), pick(near(S))];
  const mid = r.in(0.42, 0.58) * f.W;
  const [a, b] = [dN ?? (dS === undefined ? mid : dS + r.in(-30, 30)), dS ?? (dN === undefined ? mid + r.in(-30, 30) : dN + r.in(-30, 30))];
  const [g, ph] = [r.in(0.7, 1.15) * Math.max(0.5, f.H / 800), r.in(0, 6.3)];
  const at = (v: number) => a + (b - a) * ease((v - 25) / (f.H - 50)) + sway * inner(v, f.H, 110) * Math.sin((2 * Math.PI * g * v) / f.H + ph);
  // (A little past the outermost streets that end on it: what is left over goes.)
  const [v0, v1] = [dN === undefined ? (tips ? tipIn(N) : N.inset - 8) : 0, dS === undefined ? f.H - (tips ? tipIn(S) : S.inset - 8) : f.H];
  const n = Math.max(3, Math.round((v1 - v0) / 78));
  const laid: Laid = { path: [] };
  let L = 0;
  /** Its course, once it is settled how much the land may bend. */
  const draw = () => {
    laid.path = throughPoints(Array.from({ length: n + 1 }, (_, e) => v0 + ((v1 - v0) * e) / n).map((v) => f.at(at(v), v)), T.sweep);
    L = pathLength(laid.path);
    if (tips) for (const [d, at] of [[dN, 0], [dS, L]] as const) if (d === undefined) j.circles.push(pathAt(laid.path, at));
  };
  /** Lays it once both sides are: where it doesn't come out it ends in a circle, if that is worth having. */
  const lay = () => {
    if (!tips) return void j.out.push(laid);
    const met = j.out.flatMap((l) => [pathStart(l.path), pathEnd(l.path)]).map((p) => nearestOnPath(laid.path, p.x, p.z)).filter((q) => q.d < 0.1).map((q) => q.s);
    if (!met.length) return;
    const [lo, hi] = [Math.min(...met), Math.max(...met)];
    const parts: Laid[] = [];
    if (dN !== undefined || lo > T.endLeast) parts.push({ path: cutPath(laid.path, 0, lo), ...(dN === undefined && { circle: "start" }) });
    if (hi > lo) parts.push({ path: cutPath(laid.path, lo, hi) });
    if (dS !== undefined || L - hi > T.endLeast) parts.push({ path: cutPath(laid.path, hi, L), ...(dS === undefined && { circle: "end" }) });
    for (const l of parts) {
      j.out.push(l);
      join(j, l, laid);
    }
  };
  if (dN !== undefined) join(j, laid, beyond(N));
  if (dS !== undefined) join(j, laid, beyond(S));
  const half = (mirrored: boolean, side: Partial<Own>): Frame => {
    const m = mirrored ? mirror(f) : f;
    const line = (v: number) => (mirrored ? f.W - at(v) : at(v));
    const W = (line(0) + line(f.H)) / 2;
    // (Its far side is the street, bend for bend; toward the other it straightens.)
    const shift = (u: number, v: number) => (u * line(v)) / W;
    const back = (d: number, v: number) => (d * W) / line(v);
    const own = (s: Side, v: number): Side => ({ ...s, doors: s.doors.filter((d) => d < line(v) - T.opposite).map((d) => back(d, v)) });
    const last: Own = { inset: T.rows, road: false, doors: [], on: laid, ...side };
    return { ...m, W, H: f.H, sides: [m.sides[0], last, own(m.sides[2], 0), own(m.sides[3], f.H)], at: (u, v) => m.at(u > W ? line(v) + u - W : shift(u, v), v) };
  };
  /** Where one side is narrowest, as a part of its width: so much closer streets along this one come there. */
  const narrow = (mirrored: boolean): number => {
    const line = Array.from({ length: 17 }, (_, e) => at((f.H * e) / 16)).map((u) => (mirrored ? f.W - u : u));
    return Math.min(...line) / ((line[0]! + line[16]!) / 2);
  };
  /** Whether a street that meets this one here leaves it, at an end where it doesn't come out, the length of a dead end or nothing. */
  const ends = (v: number): boolean => (dN !== undefined || v - v0 > T.endLeast + 5) && (dS !== undefined || v1 - v > T.endLeast + 5);
  return { draw, lay, half, narrow, ends };
}
/** Two or three places on a street for the ways in of its other side: at some of these, or halfway between two. */
function placesBy(r: Draws, at: readonly number[], H: number): number[] {
  const out: number[] = [];
  for (const [lo, hi] of H > 620 ? [[0.2, 0.42], [0.58, 0.8]] : [[0.33, 0.67]]) {
    const own = at.filter((v) => v > lo! * H && v < hi! * H);
    if (!own.length) continue;
    const v = r.of(own);
    out.push(r.is(0.5) ? v : v + T.rows / 2);
  }
  return out;
}

/** The layouts of an age, in order: what each needs at least (along, across), and how it is laid. */
interface Layout {
  name: string;
  least: [number, number];
  /** At most this much longer one way than the other. */
  flat?: number;
  lay(j: Job, f: Frame): void;
}
const often = (r: Draws, list: readonly (readonly [number, number])[]): [number, number] => {
  const [a, b] = r.of(list);
  return r.is(0.5) ? [a, b] : [b, a];
};
const EARLY = { short: 0.04, dead: 0.35, block: 290, cross: 0.3, deep: 4 };
const LATE = { short: 0.42, dead: 0.85, block: 330, cross: 0.12, deep: 1 };

/** Streets that bow together, a little. */
function bowed(f: Frame, r: Draws, most: number): Frame {
  const [A, B, C] = [r.in(0.35, 1) * most * (r.is(0.5) ? 1 : -1), r.in(-0.45, 0.45) * most, r.in(-0.4, 0.4) * most];
  const size = Math.min(1, f.W / 700) * Math.min(1, f.H / 500);
  return warp(
    f,
    (u, v) => size * C * ramp(u, f.W) * inner(v, f.H, 90) * Math.sin((Math.PI * v) / f.H),
    (u, v) => size * ramp(v, f.H) * inner(u, f.W, 60) * (A * Math.sin((Math.PI * u) / f.W) + B * Math.sin((2 * Math.PI * u) / f.W)),
    size * Math.max((Math.abs(A) + Math.abs(B)) / (f.H / 2 - T.behindLots), Math.abs(C) / (f.W / 2 - T.behindLots)),
  );
}
/** Streets that wind together: never straight for long. */
function wound(f: Frame, r: Draws, most: number): Frame {
  const wave = (L: number) => ({ A: r.in(0.65, 1) * most * Math.min(1, L / 520), k: (2 * Math.PI) / r.in(430, 640), ph: r.in(0, 6.3), lean: r.in(-0.0016, 0.0016) });
  const [a, b] = [wave(f.W), wave(f.H)];
  return warp(
    f,
    (u, v) => 0.6 * ramp(u, f.W) * inner(v, f.H, 90) * b.A * Math.sin(b.k * v + b.ph + b.lean * u),
    (u, v) => ramp(v, f.H) * inner(u, f.W, 90) * a.A * Math.sin(a.k * u + a.ph + a.lean * v),
    Math.max(a.A * (1 / (f.H / 2 - T.behindLots) + Math.abs(a.lean)), 0.6 * b.A * (1 / (f.W / 2 - T.behindLots) + Math.abs(b.lean))),
  );
}

export const LAYOUTS: Record<1 | 3, readonly Layout[]> = {
  1: [
    { name: "rows", least: [290, 200], lay: (j, f) => void rows(j, bowed(f, j.r, 34), { ...EARLY, most: often(j.r, [[99, 2], [99, 3], [99, 4], [99, 99]]), alone: 0.5 }) },
    { name: "two ways", least: [560, 300], lay: twoWays },
    { name: "corner", least: [330, 330], flat: 45, lay: (j, f) => corner(j, bowed(f, j.r, 14), { ...EARLY, most: often(j.r, [[2, 3], [2, 2], [99, 2], [3, 4]]), alone: 0.7 }, j.r.is(0.4) ? T.corner : j.r.in(0.15, 0.4) * Math.min(f.W, f.H)) },
    { name: "open rows", least: [290, 200], lay: (j, f) => void rows(j, bowed(f, j.r, 58), { ...EARLY, most: often(j.r, [[2, 2], [2, 3], [2, 4], [3, 3]]), alone: 0.9 }) },
    { name: "horseshoe", least: [340, 300], flat: 130, lay: (j, f) => horseshoe(j, bowed(f, j.r, 12), { ...EARLY, most: often(j.r, [[2, 2], [2, 3], [99, 2]]), alone: 0.8 }, j.r.is(0.35) ? 60 : j.r.in(120, 300)) },
    { name: "cross street", least: [560, 300], lay: (j, f) => ladder(j, bowed(f, j.r, 30), { ...EARLY, most: often(j.r, [[2, 2], [2, 3], [2, 5], [3, 4]]), alone: 0.6 }, j.r.in(0, 12)) },
  ],
  3: [
    { name: "loop", least: [300, 300], lay: (j, f) => loop(j, wound(f, j.r, 30), { ...LATE, most: [99, 99], alone: 0 }) },
    { name: "spine", least: [520, 300], lay: (j, f) => ladder(j, wound(f, j.r, 28), { ...LATE, most: often(j.r, [[2, 3], [3, 4], [2, 4]]), alone: 0.8 }, j.r.in(22, 38)) },
    { name: "crescent", least: [330, 330], flat: 45, lay: (j, f) => corner(j, wound(f, j.r, 26), { ...LATE, most: often(j.r, [[2, 3], [2, 2], [3, 4]]), alone: 0.8 }, j.r.in(0.3, 0.55) * Math.min(f.W, f.H, 600)) },
    { name: "bends", least: [290, 200], lay: (j, f) => void rows(j, wound(f, j.r, 42), { ...LATE, most: often(j.r, [[2, 2], [2, 3], [3, 4], [99, 2]]), alone: 0.9 }) },
    { name: "two loops", least: [620, 330], lay: twoLoops },
    { name: "long crescent", least: [340, 300], flat: 130, lay: (j, f) => horseshoe(j, wound(f, j.r, 24), { ...LATE, most: often(j.r, [[2, 2], [2, 3]]), alone: 0.8 }, j.r.in(0.3, 0.55) * Math.min(f.W, f.H, 600)) },
  ],
};

/** Rows that end on a street, and rows along its other side. */
function twoWays(j: Job, f: Frame): void {
  const { r } = j;
  const g = bowed(f, r, 26);
  const { draw, half, lay, narrow } = split(j, g, r.in(0, 14));
  const how = { ...EARLY, alone: 0.6 };
  const one = half(false, { every: true });
  const a = rowsIn(one);
  const other = swap(half(true, { doors: placesBy(r, a.map((o) => o.b).slice(1, -1), f.H) }));
  const b = rowsIn(other);
  g.keep?.(Math.min(leastOf(a), leastOf(b) * narrow(true)));
  draw();
  rows(j, one, { ...how, most: r.of([[2, 99], [3, 99], [99, 99]] as [number, number][]) }, a);
  rows(j, other, { ...how, most: often(r, [[2, 2], [2, 3], [99, 2]]) }, b);
  lay();
}
/** Rows on both sides of a street. */
function ladder(j: Job, f: Frame, how: How, sway: number): void {
  const { draw, half, lay } = split(j, f, sway);
  const one = half(false, { every: true });
  const a = rowsIn(one);
  const other = half(true, { every: true, doors: a.map((o) => o.b) });
  const b = rowsIn(other);
  f.keep?.(Math.min(leastOf(a), leastOf(b)));
  draw();
  rows(j, one, { ...how, most: [how.most[0], 99] }, a);
  rows(j, other, { ...how, most: [how.most[1], 99] }, b);
  lay();
}
/** A loop on either side of a street. */
function twoLoops(j: Job, f: Frame): void {
  const { r } = j;
  const g = wound(f, r, 24);
  const { draw, ends, half, lay, narrow } = split(j, g, r.in(20, 36), true);
  const how = { ...LATE, most: [99, 99] as [number, number], alone: 0 };
  const places = f.H > 620 ? [0.3, 0.7] : [0.5];
  /** The first of these that leaves the ends of the street between long enough, else the first. */
  const fit = (l: readonly number[]): number => l.find(ends) ?? l[0]!;
  const at = places.map((p) => fit([p * f.H + r.in(-40, 40), p * f.H]));
  const one = half(false, { doors: at });
  const other = swap(half(true, { doors: at.map((v) => {
        const by = (r.is(0.5) ? 1 : -1) * r.in(65, 85);
        return r.is(0.4) ? v : fit([v + by, v - by, v]);
      }),
     }));
  const [a, b] = [across(one), across(other)];
  g.keep?.(Math.min(leastOf(a), leastOf(b) * narrow(true)));
  draw();
  loop(j, one, how, a);
  loop(j, other, how, b);
  lay();
}

/** One of an age's layouts, and whether it runs the other way. */
export interface Look {
  layout: number;
  turned: boolean;
  /** An old grid's tile with some of downtown on it: there no street is left out, and no row of blocks stands out of line. */
  whole?: ((p: Point) => boolean) | undefined;
}

/** Which layouts have room on this land. (Those of the 1970s to 90s have one, along or across.) */
export function looksFor(age: Age, w: number, h: number): Look[] {
  if (age === 0 || age === 2) return [false, true].map((turned) => ({ layout: 0, turned }));
  return LAYOUTS[age].flatMap((l, layout) =>
    [false, true].flatMap((turned) => {
      const [a, b] = turned ? [h, w] : [w, h];
      return a >= l.least[0] && b >= l.least[1] && (l.flat === undefined || Math.abs(a - b) <= l.flat) ? [{ layout, turned }] : [];
    }),
  );
}

export const needsRoom = (age: Age, l: Look): boolean => (age === 1 || age === 3) && LAYOUTS[age][l.layout]!.least[0] > 500;

/** The streets of a neighborhood in this layout; which way it faces is drawn. */
export function layLayout(age: 1 | 3, land: Land, r: Draws, look: Look, out: Laid[]): void {
  let f = frame(land, look.turned);
  if (r.is(0.5)) f = mirror(f);
  if (r.is(0.5)) f = upturn(f);
  const j: Job = { r, out, circles: [], up: new Map() };
  LAYOUTS[age][look.layout]!.lay(j, f);
  tie(j);
}
