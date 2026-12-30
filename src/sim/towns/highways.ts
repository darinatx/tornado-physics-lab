/**
 * The highways of a generated town (Spec 24, How a town is made, step 2): each kind drawn as real ones are laid out, tried several times
 * against those already there, and all of them again where a rule doesn't hold. Straights and arcs, x east and z south, the main center at (0, 0).
 */
import { ROAD_NAMES } from "../../config/names";
import { HIGHWAYS as W, SECTION as S, TOWN_TYPES } from "../../config/towns";
import type { TownType } from "../../config/towns";
import { biarc, crossPaths, cutPath, nearestOnPath, pathAt, pathEnd, pathLength, pathStart, reversePath, throughPoints, turnOf } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import { draws, FOR } from "./draws";
import type { Draws } from "./draws";

export interface Highway {
  /** A freeway; a divided highway past a city; a two-lane one, on mile roads or its own way. */
  kind: "freeway" | "divided" | "highway";
  no: number;
  path: Path;
  /** Whether it comes back to its start. */
  loop: boolean;
}
/** Where a town, or one that a metro has grown over, began. */
export interface Center extends Point {
  /** A city's own middle, not that of a town it has grown over. */
  main: boolean;
  /** How much later it began than the first, as a way along local streets (m). */
  delay: number;
}
/** Where the survey's mile roads lie: x = ox + k · S, z = oz + k · S. */
export interface Survey {
  ox: number;
  oz: number;
}

type Corner = Point & { r?: number };
const PI = Math.PI;
const midway = (v: number, o: number) => o + (Math.round((v - o) / S - 0.5) + 0.5) * S;
const online = (v: number, o: number) => o + Math.round((v - o) / S) * S;
const swap = (l: Corner[], vert: boolean): Corner[] => (vert ? l.map((p) => ({ ...p, x: p.z, z: p.x })) : l);
const far = (p: Point) => Math.hypot(p.x, p.z);

/** A freeway inside a city, from u = lo to hi: straight for a few km halfway between two mile roads, then over to the next such line on a long curve.
 *  `want`: where it would like to be. */
function core(r: Draws, vert: boolean, u0: number, want: (u: number) => number, lo: number, hi: number, o: number): Corner[] {
  const R = r.in(2400, 4600);
  const run = (d: 1 | -1) => {
    let [u, v, flat] = [u0, midway(want(u0), o), r.is(0.5)];
    const l: Corner[] = [];
    for (;;) {
      if (flat) u += d * r.in(1500, 4600);
      else {
        const off = want(u) - v;
        const g = Math.abs(off) > S * 0.9 ? Math.sign(off) : r.is(0.5) ? 1 : -1;
        const by = (r.is(0.8) ? 1 : 2) * S;
        // (Two miles over in one go at a wider angle: no straight gets too long.)
        u += (d * by) / Math.tan(r.in(by > S ? 0.45 : 0.26, 0.62));
        v += g * by;
      }
      if (d > 0 ? u > hi : u < lo) return l;
      flat = !flat;
      l.push({ x: u, z: v + r.in(-240, 240), r: R });
    }
  };
  return swap([...run(-1).reverse(), { x: u0, z: midway(want(u0), o), r: R }, ...run(1)], vert);
}

/** On across the country: long straights that turn a little, all in one direction; shorter ones where a major metro's outer suburbs may reach them. */
function leg(r: Draws, from: Point, ang: number, reach: number): Corner[] {
  const l: Corner[] = [];
  let [p, g]: [Point, number] = [from, r.is(0.5) ? 1 : -1];
  while (far(p) < reach) {
    const [a, q] = [ang + g * r.in(0.03, 0.15), reach > 1e5 && far(p) < 9e4 ? r.in(5500, 9000) : r.in(8000, 17000)];
    p = { x: p.x + Math.cos(a) * q, z: p.z + Math.sin(a) * q };
    g = -g;
    l.push({ ...p, r: r.in(7000, 13000) });
  }
  return l;
}

/** Across the grid at an angle, never straight for long in the city. */
function slant(r: Draws, reach: number, ang: number, at: Point, R: number, lo: number, hi: number, city: number): Path {
  const run = (d: 1 | -1) => {
    const l: Corner[] = [];
    let [p, gone, g]: [Point, number, number] = [at, 0, r.is(0.5) ? 1 : -1];
    while (gone < city) {
      // (Half a step each way from the middle: no bend at the center, and no straight twice as long.)
      const [a, q] = [ang + g * (gone ? r.in(0.07, 0.34) : 0), r.in(lo, hi) * (gone ? 1 : 0.5)];
      p = { x: p.x + d * Math.cos(a) * q, z: p.z + d * Math.sin(a) * q };
      gone += q;
      g = -g;
      l.push({ ...p, r: R });
    }
    return [...l, ...leg(r, p, d > 0 ? ang : ang + PI, reach)];
  };
  return throughPoints([...run(-1).reverse(), ...run(1)], R);
}

/** Round a city: along the lines halfway between mile roads, sides that step in or out, wide cut corners. Ends where it starts. */
function beltway(r: Draws, c: Point, rad: number, s: Survey): Path {
  const side = (v: number, g: number, o: number) => {
    const base = midway(v + g * rad * r.in(0.88, 1.12), o);
    const n = Math.max(2, Math.round((2 * rad) / r.in(6500, 9000)));
    const l = [base];
    for (let k = 1; k < n; k++) l.push(l[k - 1] === base ? base + (r.is(0.5) ? S : -S) : base);
    return l;
  };
  const [n, e, d, w] = [side(c.z, 1, s.oz), side(c.x, 1, s.ox), side(c.z, -1, s.oz), side(c.x, -1, s.ox)];
  const end = (l: number[]) => l[l.length - 1]!;
  const l: { p: Point; corner?: true }[] = [];
  const go = (lev: number[], a: number, b: number, at: (u: number, v: number) => Point) => {
    l.push({ p: at(a, lev[0]!), corner: true });
    for (let k = 1; k < lev.length; k++) {
      if (lev[k] === lev[k - 1]) continue;
      const u = a + ((b - a) * (k + r.in(-0.08, 0.08))) / lev.length;
      const h = ((b - a) / lev.length) * r.in(0.2, 0.3);
      l.push({ p: at(u - h, lev[k - 1]!) }, { p: at(u + h, lev[k]!) });
    }
  };
  const [flat, up] = [(u: number, v: number) => ({ x: u, z: v }), (u: number, v: number) => ({ x: v, z: u })];
  go(n, end(w), e[0]!, flat);
  go(e, end(n), d[0]!, up);
  go(d, end(e), w[0]!, flat);
  go(w, end(d), n[0]!, up);
  const wide = l.flatMap((q, k) => {
    if (!q.corner) return [q.p];
    const cut = r.in(3000, 4800);
    const toward = (o: Point) => {
      const L = Math.hypot(o.x - q.p.x, o.z - q.p.z);
      const f = Math.min(cut, L * 0.45) / L;
      return { x: q.p.x + (o.x - q.p.x) * f, z: q.p.z + (o.z - q.p.z) * f };
    };
    return [toward(l[(k + l.length - 1) % l.length]!.p), toward(l[(k + 1) % l.length]!.p)];
  }).map((p) => ({ x: p.x + r.in(-120, 120), z: p.z + r.in(-120, 120) }));
  // (From the middle of its first straight round to there again.)
  const mid = { x: (wide[0]!.x + wide[1]!.x) / 2, z: (wide[0]!.z + wide[1]!.z) / 2 };
  return throughPoints([mid, ...wide.slice(1), wide[0]!, mid], r.in(2600, 4200));
}

/** A highway that is a town's own main road: on its mile road through the town; outside it steps over to other mile roads, or goes off at an angle. */
function mainRoad(r: Draws, reach: number, vert: boolean, town: number, angled: number, from: number, to: number, lo = 2500, hi = 7000): Path {
  const run = (d: 1 | -1) => {
    let [u, v] = [d * town * r.in(1, 1.25), 0];
    const l: Corner[] = [{ x: u, z: v }];
    while (Math.abs(u) < reach) {
      if (angled) {
        const [a, q] = [r.in(0.12, 0.75) * (r.is(0.7) ? angled : -angled), r.in(4500, 9500)];
        u += d * Math.cos(a) * q;
        v += Math.sin(a) * q * d;
      } else if (l.length % 2) u += d * r.in(lo, hi);
      else {
        u += (d * S) / Math.tan(r.in(0.5, 0.85));
        v += r.is(0.5) ? S : -S;
      }
      l.push({ x: u, z: v });
    }
    return l;
  };
  return throughPoints(swap([...(from < 0 ? run(-1).reverse() : []), { x: 0, z: 0 }, ...(to > 0 ? run(1) : [])], vert), r.in(1000, 2000));
}

/** A point and its heading every 800 m of a path within `reach` of the middle: for telling what runs beside it. */
interface Spot extends Point {
  h: number;
  /** How far along (m). */
  s: number;
}
const spots = (p: Path): Spot[] => Array.from({ length: Math.ceil(pathLength(p) / 800) }, (_, k) => ({ ...pathAt(p, 400 + 800 * k), s: 400 + 800 * k }));

/** The longest stretch (m) of one that has another beside it that goes the same way, within `reach` of the middle. */
function besideFor(a: readonly Spot[], others: readonly (readonly Spot[])[], reach: number): number {
  let [run, most] = [0, 0];
  const D = W.beside;
  for (const p of a) {
    const by = far(p) < reach && others.some((o) => o.some((q) => Math.abs(q.x - p.x) < D && Math.abs(q.z - p.z) < D && Math.hypot(q.x - p.x, q.z - p.z) < D && Math.abs(Math.sin(q.h - p.h)) < 0.3));
    run = by ? run + 800 : 0;
    most = Math.max(most, run);
  }
  return most;
}

interface Way extends Highway {
  spots: Spot[];
  /** Where freeways and exits are on it (m along). */
  meets: number[];
}
interface Landing {
  s: number;
  t: number;
  o: Way;
}
/** This number, or the next one up in its range that no real road of the kind has and no other highway here (Spec 24, Names). */
function unused(kind: Highway["kind"], no: number, given: Set<string>): number {
  const free = kind === "freeway";
  const real: readonly number[] = free ? ROAD_NAMES.interstates : ROAD_NAMES.usHighways;
  const [a, b] = free && no >= 240 ? [240, 299] : free ? [141, 199] : [100 * Math.floor(no / 100) + 1, 100 * Math.floor(no / 100) + 99];
  let own = no;
  while (real.includes(own) || given.has(`${free}${own}`)) own = own === b ? a : own + 1;
  given.add(`${free}${own}`);
  return own;
}

/** The highways laid so far, and where other freeways meet each. */
class Laid {
  readonly all: Way[] = [];
  private readonly nos = new Set<number>();
  constructor(
    readonly r: Draws,
    /** How far the plan reaches. */
    readonly half: number,
    /** Whether a place is about in town. */
    readonly town: (p: Point) => boolean,
  ) {}
  number(a: number, b: number): number {
    for (;;) {
      const n = this.r.int(a, b);
      if (!this.nos.has(n)) return this.nos.add(n), n;
    }
  }
  add(kind: Highway["kind"], path: Path, no: number, loop = false): Path {
    const own: number[] = [];
    if (kind === "freeway")
      for (const o of this.all)
        if (o.kind === "freeway")
          for (const c of crossPaths(path, o.path)) {
            own.push(c.s);
            o.meets.push(c.t);
          }
    this.all.push({ kind, path, no, loop, spots: spots(path), meets: own });
    return path;
  }
  get freeways() {
    return this.all.filter((o) => o.kind === "freeway");
  }
  /** How well a freeway fits those there: at least 1 where every rule holds. */
  fits(path: Path, twice: boolean): number {
    const L = pathLength(path);
    const met: Landing[] = [];
    let v = 1;
    for (const o of this.freeways) {
      const c = crossPaths(path, o.path);
      if (!twice && c.length > 1) v *= 0.5;
      for (const q of c) {
        for (const d of o.meets) v = Math.min(v, Math.abs(d - q.t) / W.apart);
        if (q.s > 5 && q.s < L - 5 && q.angle < W.angle) v = Math.min(v, q.angle / W.angle);
        met.push({ s: q.s, t: q.t, o });
      }
    }
    for (const a of met) for (const b of met) if (a !== b) v = Math.min(v, Math.abs(a.s - b.s) / W.apart, a.o === b.o ? Math.abs(a.t - b.t) / W.apart : 1);
    for (const p of path) if (p.k) v = Math.min(v, 1 / Math.abs(p.k) / W.bend);
    for (const p of path) if (!p.k && p.l > W.straight && this.town(pathAt([p], p.l / 2))) v = Math.min(v, W.straight / p.l);
    if (v > 0.5) v = Math.min(v, W.besideMost / Math.max(1, besideFor(spots(path), this.freeways.map((o) => o.spots), this.half * 1.6)));
    if (crossPaths(path, path).some((c) => Math.abs(c.s - c.t) > 5 && Math.abs(Math.abs(c.s - c.t) - L) > 5)) v *= 0.3;
    return v;
  }
  /** The first of up to 80 tries that keeps every rule, else the best of them. */
  fit(make: () => Path, twice = false): Path {
    let [best, top]: [Path | null, number] = [null, -1];
    for (let k = 0; k < 80 && top < 1; k++) {
      const l = make();
      const v = this.fits(l, twice);
      if (v > top) [best, top] = [l, v];
    }
    return best!;
  }
  /** Where a highway along `path` may end: at another one, at a freeway only where an exit has room. In order along it. */
  landings(path: Path): Landing[] {
    return this.all
      .flatMap((o) => {
        const L = pathLength(o.path);
        const room = (t: number) => o.meets.every((d) => Math.min(Math.abs(d - t), o.loop ? L - Math.abs(d - t) : Infinity) > W.room) && (o.loop || (t > W.room && t < L - W.room));
        return crossPaths(path, o.path).filter((c) => o.kind !== "freeway" || (c.angle > 0.52 && room(c.t))).map((c) => ({ s: c.s, t: c.t, o }));
      })
      .sort((a, b) => a.s - b.s);
  }
}

/** A freeway that ends at another at a sharp angle swings round over its last mile to come in more squarely. */
function squareUp(l: readonly Way[]): void {
  for (const o of l) {
    if (o.kind !== "freeway" || o.loop) continue;
    for (const last of [true, false]) {
      const P = last ? o.path : reversePath(o.path);
      const L = pathLength(P);
      const end = pathEnd(P);
      const q = l.find((w) => w !== o && w.kind === "freeway" && nearestOnPath(w.path, end.x, end.z).d < 5);
      if (!q || L < 3500) continue;
      const at = nearestOnPath(q.path, end.x, end.z);
      // Along the other one, the way it comes in, and from which side.
      const t = at.h + (Math.cos(at.h - end.h) < 0 ? PI : 0);
      const turn = turnOf(end.h - t);
      if (Math.abs(Math.sin(turn)) > 0.85) continue;
      const s = L - Math.min(1700, 0.4 * L);
      const bent = [...cutPath(P, 0, s), ...biarc(pathAt(P, s), { x: at.x, z: at.z, h: t + Math.sign(turn) * 1.137 })];
      o.path = last ? bent : reversePath(bent);
    }
  }
}

const firstOf = <T>(l: readonly T[]): T => l[0]!;
const lastOf = <T>(l: readonly T[]): T => l[l.length - 1]!;

/** Round a center: whole, or a part of it from one freeway to another; `side`: a freeway that is one side of it. */
function belt(n: Laid, c: Point, rad: number, s: Survey, part: number, side?: Path): void {
  const r = n.r;
  const l = n.fit(() => beltway(r, c, rad, s), true);
  const L = pathLength(l);
  const twice = [...l, ...l];
  const between = (a: number, f: number) => cutPath(twice, a, a + f);
  const round = (a: number, b: number) => (((b - a) % L) + L) % L;
  if (side) {
    const x = crossPaths(l, side).map((q) => q.s);
    const arcs = x.map((a, k) => ({ a, f: round(a, x[(k + 1) % x.length]!) }));
    if (x.length > 1) {
      const long = arcs.reduce((p, q) => (q.f > p.f ? q : p));
      n.add("freeway", between(long.a, long.f), n.number(240, 299));
      return;
    }
  } else if (part < 1) {
    const x = n.freeways.flatMap((o) => crossPaths(l, o.path)).map((q) => q.s);
    const arcs = x.flatMap((a) => x.map((b) => ({ a, f: round(a, b) }))).filter((q) => q.f > 0.1 * L);
    if (arcs.length) {
      const like = arcs.reduce((p, q) => (Math.abs(q.f / L - part) < Math.abs(p.f / L - part) ? q : p));
      n.add("freeway", between(like.a, like.f), n.number(240, 299));
      return;
    }
  }
  n.add("freeway", l, n.number(240, 299), true);
}

/** The highways past or through one town: its main street, now and then a second one, and round a city a bypass. */
function townRoads(n: Laid, type: "rural" | "small" | "medium", ew: boolean, angled: number, second: boolean): void {
  const r = n.r;
  const reach = n.half * 1.3 + 12000;
  if (type !== "medium") {
    const town = type === "small" ? 1900 : 700;
    n.add("highway", mainRoad(r, reach, !ew, town, angled, -1, 1), n.number(301, 399));
    if (second) {
      const h = r.is(0.5);
      n.add("highway", mainRoad(r, reach, ew, town, 0, h ? -1 : 0, h ? 0 : 1), n.number(301, 399));
    }
    return;
  }
  const main = n.add("highway", mainRoad(r, reach, !ew, r.in(4600, 6800), angled, -1, 1), n.number(201, 299));
  if (second) {
    // The other may share the main one for a mile before it goes on.
    const g = r.is(0.55) ? (r.is(0.5) ? S : -S) : 0;
    n.add("highway", throughPoints(swap(g ? [{ x: -reach, z: 0 }, { x: 0, z: 0 }, { x: 0, z: g }, { x: reach, z: g }] : [{ x: -reach, z: 0 }, { x: reach, z: 0 }], ew), 45), n.number(201, 299));
  }
  // The bypass leaves the main highway outside the city and comes back to it on the other side.
  const along = (s: number): Point => {
    const p = pathAt(main, s);
    return ew ? p : { x: p.z, z: p.x };
  };
  const mid = nearestOnPath(main, 0, 0).s;
  for (let k = 0; k < 200; k++) {
    const side = r.is(0.5) ? 1 : -1;
    const q = r.is(0.55) ? 2 : 1;
    const [v, w] = [side * (q + 0.5) * S, side * (3.5 - q) * S];
    const [a, b] = [along(mid - r.in(8000, 11500)), along(mid + r.in(8000, 11500))];
    const f = () => r.in(-150, 150);
    const a1 = a.x + Math.abs(v - a.z) / Math.tan(r.in(0.5, 0.85));
    const b1 = b.x - Math.abs(w - b.z) / Math.tan(r.in(0.5, 0.85));
    const [lo, hi] = [a1 + 2600, b1 - 2600];
    if (hi - lo < -1500 || Math.abs(v - a.z) < S || Math.abs(w - b.z) < S) continue;
    const m = lo < hi ? r.in(lo, hi) : (a1 + b1) / 2;
    const h = Math.min(1700, (b1 - a1) * 0.3);
    const l = throughPoints(swap([a, { x: a1, z: v + f() }, { x: m - h, z: v + f() }, { x: m + h, z: w + f() }, { x: b1, z: w + f() }, b].map((p) => ({ x: p.x, z: p.z })), !ew), r.in(1500, 2600));
    const L = pathLength(l);
    if (l.some((p) => p.k && 1 / Math.abs(p.k) < W.bend) || crossPaths(l, main).some((c) => c.s > 60 && c.s < L - 60)) continue;
    n.add("divided", l, n.number(401, 499));
    return;
  }
}

/** A large metro's freeways: one each way, often a third at an angle, a loop. */
function largeRoads(n: Laid, s: Survey): void {
  const r = n.r;
  const reach = n.half * 1.9;
  const sign = () => (r.is(0.5) ? 1 : -1);
  const through = (vert: boolean) =>
    n.fit(() => {
      const at = r.in(700, 2600) * sign();
      const c = core(r, vert, 0, () => at, -27000, 27000, vert ? s.ox : s.oz);
      const a = vert ? PI / 2 : 0;
      return throughPoints([...leg(r, firstOf(c), a + PI + r.in(-0.2, 0.2), reach).reverse(), ...c, ...leg(r, lastOf(c), a + r.in(-0.2, 0.2), reach)], 3000);
    });
  const first = n.add("freeway", through(false), n.number(141, 199));
  n.add("freeway", through(true), n.number(141, 199));
  if (r.is(0.7)) {
    // Right across, or out from the first.
    const [half, g, side] = [r.is(0.5), sign(), r.is(0.5)];
    n.add(
      "freeway",
      n.fit(() => {
        const l = slant(r, reach, g * r.in(0.6, 0.95), { x: r.in(-5000, 5000), z: r.in(-5000, 5000) }, r.in(3000, 5000), 3000, 6500, 20000);
        const c = half ? crossPaths(l, first)[0] : undefined;
        return c ? (side ? cutPath(l, 0, c.s) : cutPath(l, c.s, pathLength(l))) : l;
      }),
      n.number(141, 199),
    );
  }
  belt(n, { x: r.in(-1500, 1500), z: r.in(-1500, 1500) }, r.in(9500, 13000), s, r.is(0.7) ? 1 : r.in(0.5, 0.8));
}

/** A major metro's: two through both its cities, 12 km or more apart, that join outside it on one side and part on the other; one across each city,
 *  which join north and south of it, or part; one at an angle; a loop round each city, with a through freeway as one side. */
function majorRoads(n: Laid, s: Survey, centers: readonly Center[]): void {
  const r = n.r;
  const reach = n.half * 1.9;
  const k = (centers[0]!.z - centers[1]!.z) / (centers[0]!.x - centers[1]!.x);
  const [m, e] = [r.is(0.5) ? 1 : -1, r.is(0.5) ? 1 : -1];
  const [c1, c2] = [e * r.in(2500, 5200), -e * r.in(9500, 12500)];
  const lay = (c: Corner[], neg: Corner[], pos: Corner[]) => throughPoints([...[...neg].reverse(), ...c, ...pos], 3500);
  const ends = (c: Corner[], d: number) => (d > 0 ? lastOf(c) : firstOf(c));
  /** The part of a path up to where it last meets another, or from where it first does. */
  const onto = (l: Path, o: Path, back: boolean): Path => {
    const x = crossPaths(l, o);
    return !x.length ? l : back ? cutPath(l, x[0]!.s, pathLength(l)) : cutPath(l, 0, lastOf(x).s);
  };
  /** Two bends on the way from one point to another, and a little past it. */
  const via = (p: Point, j: Point, past: number): Corner[] => {
    const q = Math.hypot(j.x - p.x, j.z - p.z);
    const [ux, uz, w] = [(j.x - p.x) / q, (j.z - p.z) / q, r.is(0.5) ? 1 : -1];
    const bend = (f: number, g: number): Corner => {
      const o = g * r.in(900, 2100);
      return { x: p.x + ux * q * f - uz * o, z: p.z + uz * q * f + ux * o, r: 8000 };
    };
    return [bend(0.34, w), bend(0.68, -w), { x: j.x + ux * past, z: j.z + uz * past }];
  };
  const A = n.add(
    "freeway",
    n.fit(() => {
      const a = core(r, false, 0, (u) => k * u + c1, -58000, 58000, s.oz);
      return lay(a, leg(r, firstOf(a), PI - (m < 0 ? e * r.in(0.1, 0.3) : 0), reach), leg(r, lastOf(a), m > 0 ? e * r.in(0.1, 0.3) : 0, reach));
    }),
    n.number(141, 199),
  );
  const B = n.add(
    "freeway",
    n.fit(() => {
      const b = core(r, false, 0, (u) => k * u + c2, m > 0 ? -44000 : -58000, m > 0 ? 58000 : 44000, s.oz);
      const at = -m * 74000;
      const j = crossPaths(A, throughPoints([{ x: at, z: -9e4 }, { x: at, z: 9e4 }], 1))[0] ?? pathAt(A, m > 0 ? 0 : pathLength(A));
      const on = via(ends(b, -m), j, 4000);
      const away = leg(r, ends(b, m), (m > 0 ? 0 : PI) - m * e * r.in(0.3, 0.5), reach);
      return onto(m > 0 ? lay(b, on, away) : lay(b, away, on), A, m > 0);
    }),
    n.number(141, 199),
  );
  const south = { x: r.in(-7000, 7000), z: r.in(74000, 84000) };
  const north = r.is(0.6) ? { x: r.in(-7000, 7000), z: -r.in(74000, 84000) } : null;
  let main: Path | null = null;
  for (const p of centers.filter((c) => c.main)) {
    const first: Path | null = main;
    const path = n.fit(() => {
      const at = p.x + r.in(900, 2400) * (r.is(0.5) ? 1 : -1);
      const c = core(r, true, p.z, () => at, -36000, 36000, s.ox);
      const way = (d: 1 | -1): Corner[] => {
        const [j, from] = [d > 0 ? south : north, ends(c, d)];
        if (!j) return leg(r, from, -PI / 2 + Math.sign(p.x) * r.in(0.2, 0.36), reach);
        if (first) return via(from, j, 9000);
        return [...via(from, j, 0).slice(0, 2), { ...j, r: 9000 }, ...leg(r, j, (d * PI) / 2 + r.in(-0.1, 0.1), reach)];
      };
      let l = lay(c, way(-1), way(1));
      if (first) {
        const half = pathLength(first) / 2;
        l = onto(l, cutPath(first, half, 2 * half), false);
        if (north) l = onto(l, cutPath(first, 0, half), true);
      }
      return l;
    });
    n.add("freeway", path, n.number(141, 199));
    main ??= path;
  }
  const g = r.is(0.5) ? 1 : -1;
  const c0 = centers[0]!;
  n.add("freeway", n.fit(() => slant(r, reach, r.in(0.7, 0.95) * g, { x: c0.x + r.in(-6000, 6000), z: c0.z + r.in(-6000, 6000) }, 4500, 3500, 8000, 34000)), n.number(141, 199));
  for (const p of centers.filter((c) => c.main)) belt(n, p, r.in(14500, 17500), s, 1, B);
}

/** State highways from a metro's center to towns it has grown over: on the mile roads, turning at their corners; now and then an old one goes across
 *  the grid. Each comes in to the center and goes on through it, and ends at another highway or runs on across the country. */
function stateRoads(n: Laid, type: "large" | "major", s: Survey, centers: readonly Center[]): void {
  const r = n.r;
  const H = n.half;
  const mains = centers.filter((c) => c.main);
  const had: { way: string; at: number }[] = [];
  const turned = new Set<string>();
  // (Nor through a junction or another's exit.)
  const alone = (l: Path) =>
    besideFor(spots(l), n.all.map((o) => o.spots), H * 2.6) <= 15000 &&
    n.freeways.every((o) => {
      const L = pathLength(l);
      return crossPaths(l, o.path).every((c) => c.s < 5 || c.s > L - 5 || o.meets.every((d) => Math.abs(d - c.t) > W.clear));
    });
  const ended = (z: Landing) => z.o.kind === "freeway" && z.o.meets.push(z.t);
  centers
    .filter((c) => !c.main)
    .slice(0, type === "large" ? 3 : 8)
    .forEach((p, k) => {
      const h = [...mains].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]!;
      const a = Math.atan2(p.z - h.z, p.x - h.x);
      if (!k && r.is(0.55) && Math.abs(Math.sin(2 * a)) > 0.5) {
        const l = slant(r, H * 1.9, a, h, 1500, 2600, 5000, 20000);
        const m = nearestOnPath(l, h.x, h.z).s;
        const at = n.landings(l).filter((q) => q.s > m - 7000 && q.s < m + 14000).sort((x, y) => Math.abs(x.s - m - 1500) - Math.abs(y.s - m - 1500))[0];
        if (!at) return;
        const old = cutPath(l, at.s, pathLength(l));
        if (!alone(old)) return;
        n.add("highway", old, n.number(401, 499));
        ended(at);
        return;
      }
      // `u` along the way out, `v` across it.
      const wide = Math.abs(p.x - h.x) >= Math.abs(p.z - h.z);
      const [ou, ov] = wide ? [s.ox, s.oz] : [s.oz, s.ox];
      const U = (q: Point) => (wide ? q.x : q.z);
      const V = (q: Point) => (wide ? q.z : q.x);
      const g = Math.sign(U(p) - U(h));
      const [v0, v1] = [online(V(h), ov), online(V(p), ov)];
      const way = wide ? "z" : "x";
      const key = way + (type === "major" ? h.x : "");
      if (had.some((q) => q.way === way && Math.abs(q.at - v1) < 4 * S - 1)) return;
      const corner = v1 !== v0 && !turned.has(key);
      const doors: Landing[] = [];
      let l: Path;
      if (corner) {
        const um = online(U(h) + (U(p) - U(h)) * r.in(0.3, 0.7), ou);
        l = throughPoints(swap([{ x: online(U(h), ou) - g * 16000, z: v0 }, { x: um, z: v0 }, { x: um, z: v1 }, { x: U(p) + g * H * 2, z: v1 }], !wide), 45);
        // Through the center to the nearest highway, never just to a street.
        const x = n.landings(l).filter((q) => q.s > 4000 && q.s < 26000).sort((x, y) => Math.abs(x.s - 16000) - Math.abs(y.s - 16000))[0];
        if (!x) return;
        doors.push(x);
        l = cutPath(l, x.s, pathLength(l));
      } else l = mainRoad(r, H * 1.5, !wide, type === "large" ? r.in(9000, 15000) : r.in(22000, 36000), 0, -1, 1, 11000, 26000).map((q) => (wide ? { ...q, z: q.z + v1 } : { ...q, x: q.x + v1 }));
      // Outside the city it goes on only where no other highway heads the same way; else it ends at the last freeway it meets.
      const Rm = type === "large" ? 24000 : 60000;
      const bearing = (o: Path, d: number): number | null => {
        const q = d > 0 ? pathEnd(o) : pathStart(o);
        return far(q) > Rm * 1.7 ? Math.atan2(q.z, q.x) : null;
      };
      const taken = n.all.flatMap((o) => (o.no >= 240 && o.no <= 299 ? [] : [bearing(o.path, 1), bearing(o.path, -1)])).filter((b) => b !== null);
      for (const d of [1, -1]) {
        const b = bearing(l, d);
        if (b === null || !taken.some((q) => Math.abs(Math.atan2(Math.sin(b - q), Math.cos(b - q))) < 0.4)) continue;
        const L = pathLength(l);
        const x = n.landings(l).filter((q) => far(pathAt(l, q.s)) < Rm * 1.15);
        if (!x.length) return;
        const z = d > 0 ? lastOf(x) : firstOf(x);
        if (d > 0 ? z.s < 9000 : L - z.s < 9000) return;
        doors.push(z);
        l = d > 0 ? cutPath(l, 0, z.s) : cutPath(l, z.s, L);
      }
      if (pathLength(l) < 9000 || !alone(l)) return;
      had.push({ way, at: v1 });
      if (corner) turned.add(key);
      n.add("highway", l, n.number(401, 499));
      doors.forEach(ended);
    });
}

/** What is wrong with a town's highways, in words (TOWN-32 and 33): nothing, if all is well. `built`: whether a place is in town. */
export function highwayFaults(type: TownType, l: readonly Highway[], built: (x: number, z: number) => boolean = () => false): string[] {
  const out: string[] = [];
  const half = TOWN_TYPES[type].half;
  const at = (p: Point) => `(${(p.x / 1000).toFixed(1)}, ${(p.z / 1000).toFixed(1)}) km`;
  const all = l.map((o) => spots(o.path));
  l.forEach((o, i) => {
    const L = pathLength(o.path);
    const [a, b] = [pathStart(o.path), pathEnd(o.path)];
    if (o.loop ? Math.hypot(a.x - b.x, a.z - b.z) > 1 : false) out.push(`${o.no}: a loop that isn't closed`);
    if (!o.loop) for (const p of [a, b]) if (Math.max(Math.abs(p.x), Math.abs(p.z)) < half && !l.some((q) => q !== o && nearestOnPath(q.path, p.x, p.z).d < 5)) out.push(`${o.no}: stops at ${at(p)}`);
    if (crossPaths(o.path, o.path).some((c) => Math.abs(c.s - c.t) > 5 && Math.abs(Math.abs(c.s - c.t) - L) > 5)) out.push(`${o.no}: crosses itself`);
    if (o.kind === "freeway") {
      // (Tighter over the last mile before it ends at another: one slows down there.)
      let s0 = 0;
      for (const p of o.path) {
        const last = !o.loop && (s0 + p.l < 1710 || s0 > L - 1710);
        s0 += p.l;
        if (p.k && 1 / Math.abs(p.k) < (last ? W.bendLast : W.bend) - 0.5) out.push(`${o.no}: bends at ${(1 / Math.abs(p.k)).toFixed(0)} m, ${at(p)}`);
      }
      for (const p of o.path) {
        if (p.k || p.l <= 10000) continue;
        let run = 0;
        for (let s = 0; s <= p.l; s += 400) {
          const q = pathAt([p], s);
          run = built(q.x, q.z) ? run + 400 : 0;
          if (run > 10000) {
            out.push(`${o.no}: straight for ${(p.l / 1000).toFixed(1)} km in town, ${at(p)}`);
            break;
          }
        }
      }
      const met = l.filter((q) => q !== o && q.kind === "freeway").flatMap((q) => crossPaths(o.path, q.path)).sort((x, y) => x.s - y.s);
      met.forEach((c, k) => {
        if (k && c.s - met[k - 1]!.s < 2200 && Math.max(Math.abs(c.x), Math.abs(c.z)) < half) out.push(`${o.no}: two junctions ${(c.s - met[k - 1]!.s).toFixed(0)} m apart at ${at(c)}`);
      });
    }
    // (A bypass runs beside the road it goes round: that is what it is for.)
    const run = o.kind === "divided" || type === "rural" || type === "small" ? 0 : besideFor(all[i]!, all.filter((_, k) => k !== i && l[k]!.kind !== "divided"), half * 1.6);
    if (run > 18000) out.push(`${o.no}: beside another for ${run / 1000} km`);
  });
  return out;
}

export interface Network {
  survey: Survey;
  centers: Center[];
  highways: Highway[];
}
/** Section lines, centers and highways. `reach`: about how far the built-up land goes from a main center (m), for the towns a metro grows over. */
export function layHighways(type: TownType, number: number, reach: number): Network {
  let best: Network | null = null;
  let least = Infinity;
  for (let k = 0; k < 12 && least; k++) {
    const n = attempt(type, number, reach, k);
    const f = highwayFaults(type, n.highways, (x, z) => n.centers.some((c) => c.main && Math.hypot(x - c.x, z - c.z) < 1.3 * reach)).length;
    if (f < least) [best, least] = [n, f];
  }
  return best!;
}
function attempt(type: TownType, number: number, reach: number, k0: number): Network {
  const rs = draws(number, FOR.survey, TYPE_NO[type]);
  const metro = type === "large" || type === "major";
  const [ew, angled] = [rs.is(0.5), rs.is(0.4) ? (rs.is(0.5) ? 1 : -1) : 0];
  const second = rs.is(type === "small" ? 0.65 : type === "rural" ? 0.35 : type === "medium" ? 0.9 : 0);
  // Old main roads lie on section lines, so the center does too; now and then away from their crossing.
  const apart = !second && rs.is(0.4);
  const survey = { ox: metro || (apart && ew) ? -rs() * S : 0, oz: metro || (apart && !ew) ? -rs() * S : 0 };
  const centers: Center[] = [{ x: 0, z: 0, main: true, delay: 0 }];
  if (type === "major") {
    const [t, D] = [rs.in(-0.22, 0.22), rs.in(43000, 54000)];
    centers[0]!.x = (Math.cos(t) * D) / 2;
    centers[0]!.z = (Math.sin(t) * D) / 2;
    centers.push({ x: -centers[0]!.x, z: -centers[0]!.z, main: true, delay: 5200 });
  }
  if (metro) {
    const rt = draws(number, FOR.growth, TYPE_NO[type], 1);
    const want = type === "large" ? rt.int(5, 8) : rt.int(24, 32);
    const mains = centers.length;
    for (let k = 0; centers.length < want + mains && k < 4000; k++) {
      const h = centers[rt.int(0, mains - 1)]!;
      const [a, d] = [rt.in(0, 2 * PI), reach * Math.sqrt(rt.in(0.06, type === "major" ? 1.7 : 1.5))];
      const p = { x: h.x + Math.cos(a) * d, z: h.z + Math.sin(a) * d * 0.85 };
      if (centers.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > (q.main ? 9500 : 7200))) centers.push({ ...p, main: false, delay: rt.in(0.38, 0.74) * reach });
    }
  }
  const n = new Laid(draws(number, FOR.roads, TYPE_NO[type], k0), TOWN_TYPES[type].half, (p) => centers.some((c) => c.main && Math.hypot(p.x - c.x, p.z - c.z) < 1.3 * reach));
  if (type === "large") largeRoads(n, survey);
  else if (type === "major") majorRoads(n, survey, centers);
  else townRoads(n, type, ew, angled, second);
  if (type === "large" || type === "major") stateRoads(n, type, survey, centers);
  squareUp(n.all);
  const given = new Set<string>();
  return { survey, centers, highways: n.all.map(({ kind, no, path, loop }) => ({ kind, no: unused(kind, no, given), path, loop })) };
}
export const TYPE_NO: Record<TownType, number> = { rural: 0, small: 1, medium: 2, large: 3, major: 4 };
