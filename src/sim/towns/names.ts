/**
 * The names of a generated town and its roads (Spec 24, Names): from the plan, the town's number and a tile's own streets, so that nothing hangs on what was named
 * before. An old grid's streets are named by the line they lie on, right across the town; each tile of newer neighborhoods has names of its own.
 */
import { ROAD_NAMES as R, TOWN_NAMES } from "../../config/names";
import { SMALL_TOWN, TILE, TOWN_STREETS, USE } from "../../config/towns";
import type { TownType } from "../../config/towns";
import { cutPath, nearestOnPath, pathAt, turnOf } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import { draws, FOR, mix } from "./draws";
import type { Highway } from "./highways";
import { TYPE_NO } from "./highways";
import { landAt } from "./plan";
import type { TownPlan } from "./plan";
import { edgeLine, roomOf } from "./tile";
import type { TilePlan } from "./tile";

/** A road, or a piece of one, by its name; in the plan's coordinates. */
export interface NamedRoad {
  name: string;
  path: Path;
}

const NEVER = new Set(TOWN_NAMES.never);
/** Beginnings and ends that can stand together: no known place, no letter three times, nothing said twice. */
export const townNamed = (begin: string, end: string): string | null => {
  const name = begin + end;
  return NEVER.has(name) || begin.toLowerCase() === end || /(.)\1\1/i.test(name) || (begin === "Wood" && end === "wood") ? null : name;
};
/** "3rd". */
export const ordinal = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
export const highwayName = (h: Pick<Highway, "kind" | "no">): string => (h.kind === "freeway" ? `Interstate ${h.no}` : `US Highway ${h.no}`);

const least = (l: readonly number[]) => l.reduce((a, b) => Math.min(a, b), Infinity);
const most = (l: readonly number[]) => l.reduce((a, b) => Math.max(a, b), -Infinity);
function shuffled<T>(l: readonly T[], r: () => number): T[] {
  const out = [...l];
  for (let k = out.length - 1; k > 0; k--) {
    const o = Math.floor(r() * (k + 1));
    [out[k], out[o]] = [out[o]!, out[k]!];
  }
  return out;
}

/** Names for so many towns of a plan. As long as there are enough beginnings no two begin alike. */
export function townsNamed(type: TownType, number: number, many: number): string[] {
  const r = draws(number, FOR.names, TYPE_NO[type], 1);
  const begins = shuffled(TOWN_NAMES.begin, r);
  const taken = new Set<string>();
  return Array.from({ length: many }, (_, k) => {
    for (;;) {
      const name = townNamed(begins[k % begins.length]!, r.of(TOWN_NAMES.end));
      if (name && !taken.has(name)) return taken.add(name), name;
    }
  });
}

/** An old town's grid: which of its streets have numbers, and the names of the others by their line. */
interface Grid {
  /** The first tile edge of its old streets, in lines. */
  first: number;
  numbered: boolean;
  named: Map<number, string>;
}

export class TownNames {
  /** The names of the plan's towns, one for each center, and that of the place itself. */
  readonly towns: string[];
  readonly town: string;
  readonly people: number;
  /** Which town each built-up tile belongs to, and which one it is of that town's. */
  private readonly of = new Map<number, { town: number; no: number }>();
  /** How many pieces of land for works lie in the tiles before each. */
  private readonly works = new Map<number, number>();
  /** The same of those for shops. */
  private readonly shops = new Map<number, number>();
  /** Names of the main roads' lines, in town and out: those along z first. */
  private readonly lines: [Map<number, string>, Map<number, string>] = [new Map(), new Map()];
  private readonly grids: Grid[];
  private readonly far: [number, number];
  /** The lines a small town's main streets lie on. */
  private readonly mains: string[];

  constructor(
    readonly p: TownPlan,
    readonly t: TilePlan,
  ) {
    const own = (...k: number[]) => draws(p.number, FOR.names, TYPE_NO[p.type], ...k);
    const main = p.centers.findIndex((c) => c.main);
    this.people = Math.round((p.homes * SMALL_TOWN.people) / 10) * 10;
    this.towns = townsNamed(p.type, p.number, p.centers.length);
    this.town = this.towns[main]!;

    const old = p.centers.map((): { i: number; j: number }[] => []);
    const count = p.centers.map(() => 0);
    let [works, shops] = [0, 0];
    const near = [new Set<number>(), new Set<number>()] as const;
    for (let j = 0; j < t.nx; j++)
      for (let i = 0; i < t.nx; i++) {
        if (!this.built(i, j)) continue;
        this.works.set(j * t.nx + i, works);
        this.shops.set(j * t.nx + i, shops);
        works += pieces(p, i, j).filter((k) => p.use[k] === USE.industry).length;
        shops += pieces(p, i, j).filter((k) => p.use[k] === USE.shops).length;
        near[0].add(i).add(i + 1);
        near[1].add(j).add(j + 1);
        const [x, z] = [t.x0 + (i + 0.5) * TILE, t.z0 + (j + 0.5) * TILE];
        let town = 0;
        p.centers.forEach((c, k) => {
          const d = p.centers[town]!;
          if (Math.hypot(c.x - x, c.z - z) < Math.hypot(d.x - x, d.z - z)) town = k;
        });
        this.of.set(j * t.nx + i, { town, no: count[town]!++ });
        // (The old town's first and last built-up pieces, in tiles.)
        if (t.ageAt(i, j) === 0) pieces(p, i, j).forEach((cell, k) => p.use[cell] !== USE.none && old[town]!.push({ i: i + (k % p.q) / p.q, j: j + Math.floor(k / p.q) / p.q }));
      }

    // The main roads' lines, the nearest to the middle first.
    const mid = p.centers[main]!;
    const [a, b] = [(mid.x - t.x0) / TILE, (mid.z - t.z0) / TILE];
    const l = [...[...near[0]].map((k) => ({ k, axis: 0 as const, d: Math.abs(k - a) })), ...[...near[1]].map((k) => ({ k, axis: 1 as const, d: Math.abs(k - b) }))];
    l.sort((u, v) => u.d - v.d || u.axis - v.axis || u.k - v.k);
    const words = shuffled(R.main, own(2));
    const suffix = own(3).of(R.mainSuffix);
    l.slice(0, words.length).forEach(({ k, axis }, n) => this.lines[axis].set(k, `${words[n]} ${suffix[axis]}`));
    // Its main street, the longest first.
    const streets = new Map<string, number>();
    for (const o of this.of.keys())
      for (const [alongZ, k] of [[true, 0], [true, 1], [false, 0], [false, 1]] as const) {
        const [i, j] = [(o % t.nx) + (alongZ ? k : 0), Math.floor(o / t.nx) + (alongZ ? 0 : k)];
        if (t.roadAt(alongZ, i, j) === "main") streets.set(`${alongZ} ${alongZ ? i : j}`, (streets.get(`${alongZ} ${alongZ ? i : j}`) ?? 0) + 1);
      }
    this.mains = [...streets].sort((u, v) => v[1] - u[1] || (u[0] < v[0] ? -1 : 1)).map((o) => o[0]);
    const f = own(4);
    this.far = [f.int(2, 40), f.int(2, 40)];

    this.grids = old.map((tiles, town): Grid => {
      const q = own(5, town);
      // Numbers across the main street in most towns, along it in the others.
      const numbered = q.is(0.5);
      const at = tiles.map((o) => (numbered ? o.i : o.j));
      const across = tiles.map((o) => (numbered ? o.j : o.i));
      const named = new Map<number, string>();
      if (tiles.length) {
        const per = this.per(!numbered);
        const [low, high] = [Math.floor(least(across) * per), Math.ceil((most(across) + 1 / p.q) * per)];
        const all = Array.from({ length: high - low + 1 }, (_, k) => low + k);
        const c = p.centers[town]!;
        const from = ((numbered ? c.z - t.z0 : c.x - t.x0) / TILE) * per;
        // The commonest near the middle, in no strict order.
        const list = R.grid.map((w, k) => ({ w, v: k + q.in(0, 24) })).sort((u, v) => u.v - v.v).map((o) => o.w);
        all.sort((u, v) => Math.abs(u - from) - Math.abs(v - from) || u - v);
        all.forEach((line, k) => named.set(line, [R.again[Math.floor(k / list.length)], list[k % list.length]].filter(Boolean).join(" ")));
      }
      return { first: Math.floor(least(at) * this.per(numbered) + 1e-6), numbered, named };
    });
  }

  private built(i: number, j: number): boolean {
    return pieces(this.p, i, j).some((k) => this.p.use[k] !== USE.none);
  }
  /** An old grid's lines to a tile: of streets along z, or along x. */
  private per(alongZ: boolean): number {
    return Math.round(TILE / (this.t.turned === alongZ ? TOWN_STREETS.blockLong : TOWN_STREETS.blockShort));
  }

  /** The main road along a tile's edge. */
  road(alongZ: boolean, i: number, j: number): string | null {
    const { t, p } = this;
    const cls = t.roadAt(alongZ, i, j);
    if (!cls) return null;
    if (cls === "main") return R.mainStreet[this.mains.indexOf(`${alongZ} ${alongZ ? i : j}`) % R.mainStreet.length]!;
    const m = { x: t.x0 + (i + (alongZ ? 0 : 0.5)) * TILE, z: t.z0 + (j + (alongZ ? 0.5 : 0)) * TILE };
    if (cls !== "country" && cls !== "collector" && cls !== "arterial") {
      const h = p.highways.find((o) => nearestOnPath(o.path, m.x, m.z).d < 5);
      if (h) return highwayName(h);
    }
    const inTown = this.of.has(j * t.nx + i) || (alongZ ? i > 0 && this.of.has(j * t.nx + i - 1) : j > 0 && this.of.has((j - 1) * t.nx + i));
    const own = inTown ? this.lines[alongZ ? 0 : 1].get(alongZ ? i : j) : undefined;
    // (Even numbers for those east and west, odd ones for the others.)
    return own ?? `County Road ${alongZ ? 2 * (i + this.far[0]) + 1 : 2 * (j + this.far[1])}`;
  }

  /** Every road in a tile and along its edges. */
  roads(i: number, j: number): NamedRoad[] {
    const { t, p } = this;
    const out: NamedRoad[] = [];
    const c = { x: t.x0 + (i + 0.5) * TILE, z: t.z0 + (j + 0.5) * TILE };
    for (const h of p.highways) {
      const n = nearestOnPath(h.path, c.x, c.z);
      if (n.d > 0.75 * TILE) continue;
      // (Those along a tile's edge come with the main roads.)
      const at = pathAt(h.path, n.s);
      const off = Math.abs(Math.cos(at.h)) > Math.abs(Math.sin(at.h)) ? at.z - t.z0 : at.x - t.x0;
      if (h.kind === "highway" && Math.abs(off / TILE - Math.round(off / TILE)) * TILE < 5) continue;
      out.push({ name: highwayName(h), path: cutPath(h.path, Math.max(0, n.s - TILE), n.s + TILE) });
    }
    for (const [alongZ, a, b] of [[true, i, j], [true, i + 1, j], [false, i, j], [false, i, j + 1]] as const) {
      const name = this.road(alongZ, a, b);
      if (name) out.push({ name, path: edgeLine(t, alongZ, a, b) });
    }
    return [...out, ...this.streets(i, j)];
  }

  /** A tile's own streets. */
  streets(i: number, j: number): NamedRoad[] {
    const { t, p } = this;
    const own = this.of.get(j * t.nx + i);
    if (!own) return [];
    const { streets } = roomOf(t, i, j);
    const had = { works: this.works.get(j * t.nx + i)!, behindShops: this.shops.get(j * t.nx + i)! };
    const works = streets.filter((s) => s.cls).map((s): NamedRoad => {
      // (By what the land is halfway along it.)
      const m = pathAt(s.path, s.len / 2);
      const kind = [1, -1].some((e) => landAt(p, m.x + e, m.z + e) === USE.shops) ? "behindShops" : "works";
      return { name: this.worksStreet(kind, had[kind]++), path: s.path };
    });
    if (t.ageAt(i, j) === null) return works;
    const grid = this.grids[own.town]!;
    const old = t.ageAt(i, j) === 0;
    // This tile's words: a theme, and a stretch of what its first and second words make.
    const n = R.themes.length;
    const start = draws(p.number, FOR.names, TYPE_NO[p.type], 6, own.town).int(0, n - 1);
    const theme = R.themes[(start + own.no) % n]!;
    const pool = shuffled(theme.flatMap((w) => R.second.map((s) => (s ? `${w} ${s}` : w))), draws(mix(p.number, FOR.names, TYPE_NO[p.type], 7, own.town), (start + own.no) % n));
    const rows = Math.floor(pool.length / R.perTile);
    const block = Math.floor(own.no / n);
    const again = R.again[Math.floor(block / rows) % R.again.length]!;
    let used = 0;
    const seen = new Map<string, number>();
    const homes = streets.filter((s) => !s.cls).map((s): NamedRoad => {
      if (old) {
        const name = this.line(grid, s.path, s.len);
        const at = name ? (Math.abs(Math.cos(s.path[0]!.h)) > 0.5 ? s.path[0]!.z : s.path[0]!.x) : 0;
        // (One line, one street: another beside it that comes out on the same one has a name of its own.)
        if (name && Math.abs((seen.get(name) ?? at) - at) < 8) return seen.set(name, at), { name, path: s.path };
      }
      const word = pool[(block % rows) * R.perTile + (used++ % R.perTile)]!;
      return { name: `${again ? `${again} ` : ""}${word} ${suffixOf(s, t.ageAt(i, j)!)}`, path: s.path };
    });
    return [...homes, ...works];
  }
  /** The city's `n`th street into land for works, or behind shops. */
  private worksStreet(kind: "works" | "behindShops", n: number): string {
    const { p } = this;
    const words = shuffled(R[kind], draws(p.number, FOR.names, TYPE_NO[p.type], kind === "works" ? 8 : 9));
    const round = Math.floor(n / words.length);
    const again = R.again[Math.floor(round / R.worksEnd.length) % R.again.length]!;
    return [again, words[n % words.length], R.worksEnd[(round + (n % words.length)) % R.worksEnd.length]].filter(Boolean).join(" ");
  }

  /** The name of an old grid's street by the line it lies on; null: it lies on none. */
  private line(g: Grid, path: Path, len: number): string | null {
    const m = pathAt(path, len / 2);
    const alongZ = Math.abs(Math.sin(m.h)) > Math.abs(Math.cos(m.h));
    // (Straight all along, in the grid's direction.)
    if (path.some((q) => Math.abs(Math.sin(2 * q.h)) > 0.02 || Math.abs(q.k) > 1e-6)) return null;
    const per = this.per(alongZ);
    const v = ((alongZ ? m.x - this.t.x0 : m.z - this.t.z0) / TILE) * per;
    const half = Math.round(2 * v) / 2;
    if (Math.abs(half - v) * (TILE / per) > 6) return null;
    const line = Math.floor(half);
    const base = alongZ === g.numbered ? (line - g.first > 0 ? ordinal(line - g.first) : line === g.first && half > line ? "Front" : null) : (g.named.get(line) ?? null);
    // Half a block on: "3rd Place" lies between 3rd and 4th.
    return base && `${base} ${half > line ? "Place" : alongZ ? "Avenue" : "Street"}`;
  }
}

/** A tile's pieces of land. */
const pieces = (p: TownPlan, i: number, j: number): number[] => Array.from({ length: p.q * p.q }, (_, k) => (j * p.q + Math.floor(k / p.q)) * p.n + i * p.q + (k % p.q));
/** What a newer street is called for its shape. */
function suffixOf(s: { path: Path; len: number; ends: readonly { circle: boolean; x: number; z: number }[] }, age: number): string {
  const [a, b] = [s.ends[0]!, s.ends[1]!];
  if (a.circle || b.circle) return "Court";
  const turned = s.path.reduce((v, q) => v + q.k * q.l, 0) + s.path.slice(1).reduce((v, q, k) => v + turnOf(q.h - s.path[k]!.h - s.path[k]!.k * s.path[k]!.l), 0);
  if (Math.hypot(a.x - b.x, a.z - b.z) < 1 || (Math.abs(turned) > 2.6 && s.len > R.lane)) return "Circle";
  if (s.len < R.lane) return "Lane";
  return age === 1 && Math.abs(turned) < 0.2 ? "Street" : "Drive";
}
