/**
 * The plan of a whole generated town (Spec 24, How a town is made, steps 1 to 5): section lines, highways, the outline it has grown to, when each
 * piece was built up and what it is for, and the main roads. All of it at once, before any street; the tiles follow from it.
 */
import { FREEWAYS as F, HOMES_PER_KM2, LAND, OUTLINE, SECTION as S, TILE, TOWN_TYPES, USE } from "../../config/towns";
import type { Age, TownType, Use } from "../../config/towns";
import { crossPaths, nearestOnPath, pathAt, pathEnd, pathLength, pathStart } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import { Access } from "./access";
import { draws, FOR, mix } from "./draws";
import { layHighways, TYPE_NO } from "./highways";
import type { Center, Highway, Survey } from "./highways";

export type MainRoad = "arterial" | "collector" | "country" | "highway";
export interface TownPlan {
  type: TownType;
  number: number;
  survey: Survey;
  /** Its main centers and the older towns it has grown over. */
  centers: Center[];
  highways: Highway[];
  /** The pieces of land: n × n of them, c m a side, from (x0, z0); q of them to the side of a tile. */
  c: number;
  n: number;
  q: number;
  readonly x0: number;
  readonly z0: number;
  use: Uint8Array;
  age: Uint8Array;
  /** The built-up ones, in the order they were built up. */
  cells: number[];
  /** How many homes it has, and the area built up (km²). */
  homes: number;
  readonly area: number;
  /** The main road along each tile edge: [along x, along z], (n/q + 1)² of them, by its lower end. */
  roads: [(MainRoad | null)[], (MainRoad | null)[]];
  /** How much of each cell's land highways and ramps leave (0 to 1). */
  room: Float32Array;
  /** The ways on, off and across its highways, and the land they need. */
  access: Access;
}

/**
 * A plan's fractional numbers: its corner (m) and its area (km²), read from an array of their own. Written as plain fields of an object literal, two
 * plans now and then came to share one stored number, and planning the next town moved an earlier one's corner: a fault of V8 14.1's Maglev compiler
 * (Node 25.8), in about one run of five that planned 26 towns, and in none with that compiler off or with the numbers kept like this.
 */
interface Measured {
  measures: Float64Array;
}
const FRACTIONS: PropertyDescriptorMap = {
  x0: { enumerable: true, get(this: Measured) { return this.measures[0]; } },
  z0: { enumerable: true, get(this: Measured) { return this.measures[1]; } },
  area: { enumerable: true, get(this: Measured) { return this.measures[2]; } },
};

/** A number from 0 to 1 that belongs to a place. */
const chance = (s: number, i: number, j: number) => mix(s, i, j) / 4294967296;
/** Smooth noise from −1 to 1. */
function noise(s: number, x: number, z: number): number {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [x - i, z - j];
  const [a, b] = [u * u * (3 - 2 * u), v * v * (3 - 2 * v)];
  const [p, q, r, t] = [chance(s, i, j), chance(s, i + 1, j), chance(s, i, j + 1), chance(s, i + 1, j + 1)];
  return 2 * (p + (q - p) * a + (r - p) * b + (p - q - r + t) * a * b) - 1;
}

/** The least first. */
class Heap {
  private readonly k: number[] = [];
  private readonly v: number[] = [];
  get size(): number {
    return this.k.length;
  }
  push(key: number, value: number): void {
    let i = this.k.length;
    while (i) {
      const p = (i - 1) >> 1;
      if (this.k[p]! <= key) break;
      this.k[i] = this.k[p]!;
      this.v[i] = this.v[p]!;
      i = p;
    }
    this.k[i] = key;
    this.v[i] = value;
  }
  pop(): [number, number] {
    const top: [number, number] = [this.k[0]!, this.v[0]!];
    const [key, value] = [this.k.pop()!, this.v.pop()!];
    const n = this.k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let q = 2 * i + 1;
        if (q >= n) break;
        if (q + 1 < n && this.k[q + 1]! < this.k[q]!) q++;
        if (this.k[q]! >= key) break;
        this.k[i] = this.k[q]!;
        this.v[i] = this.v[q]!;
        i = q;
      }
      this.k[i] = key;
      this.v[i] = value;
    }
    return top;
  }
}

/** How long a meter takes to grow along: away from roads, beside a main road, a highway, a freeway (estimates). */
const SLOW = { metro: [0, 1, 0.88, 0.74, 0.68], medium: [0, 1, 0.84, 0.5, 0.5], small: [0, 1, 0.85, 0.42, 0.4] } as const;

export function planTown(type: TownType, number: number): TownPlan {
  const T = TOWN_TYPES[type];
  const no = TYPE_NO[type];
  const metro = type === "large" || type === "major";
  const rg = draws(number, FOR.growth, no);
  const homes = rg.int(T.homes[0], T.homes[1]);
  const c = T.cell;
  const want = Math.max(2, Math.round(homes / rg.in(T.density[0], T.density[1]) / (c * c * 1e-6)));
  // About how far it reaches from a main center.
  const R = Math.sqrt((want * c * c) / Math.PI);
  const Rc = type === "major" ? R * 0.72 : R;
  const { survey, centers, highways } = layHighways(type, number, Rc);

  const q = Math.round(TILE / c);
  const n = 4 * q * Math.ceil(T.half / S);
  // (The whole miles nearest to the middle.)
  const x0 = survey.ox - (n / 2) * c;
  const z0 = survey.oz - (n / 2) * c;
  const at = (x: number, z: number) => {
    const [i, j] = [Math.floor((x - x0) / c), Math.floor((z - z0) / c)];
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  };
  const m = 2 * q;
  // 1 away from main roads, 2 beside one, 3 a highway, 4 a freeway.
  const road = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) road[j * n + i] = i % m === 0 || j % m === 0 || i % m === m - 1 || j % m === m - 1 ? 2 : 1;
  for (const h of highways)
    for (let s = 0, L = pathLength(h.path); s <= L; s += c / 3) {
      const p = pathAt(h.path, s);
      // (The land on both sides: a highway on a section line runs between two pieces.)
      for (const o of [-40, 40]) {
        const k = at(p.x - o * Math.sin(p.h), p.z + o * Math.cos(p.h));
        if (k >= 0) road[k] = Math.max(road[k]!, h.kind === "freeway" ? 4 : 3);
      }
    }

  // How far each piece is from a center, along the roads.
  const slow = SLOW[metro ? "metro" : type === "medium" ? "medium" : "small"];
  const time = new Float64Array(n * n).fill(Infinity);
  const heap = new Heap();
  for (const p of centers) {
    const k = at(p.x, p.z);
    if (k >= 0 && p.delay < time[k]!) heap.push((time[k] = p.delay), k);
  }
  while (heap.size) {
    const [t, k] = heap.pop();
    if (t > time[k]!) continue;
    const [i, j] = [k % n, Math.floor(k / n)];
    for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++)
      for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) {
        const o = b * n + a;
        if (o === k) continue;
        const w = t + (c * (a !== i && b !== j ? 1.414 : 1) * (slow[road[k]!]! + slow[road[o]!]!)) / 2;
        if (w < time[o]!) heap.push((time[o] = w), o);
      }
  }

  let grown = grow(0);
  for (let k = 1; k < 8 && grown.fill > OUTLINE.fill; k++) {
    const g = grow(k);
    if (g.fill < grown.fill) grown = g;
  }
  const { use, cells, towns } = grown;

  // When each quarter section was built up: by its pieces' place in line. Old towns keep their old middles.
  const age = new Uint8Array(n * n);
  const rank = new Float32Array(n * n);
  cells.forEach((k, i) => (rank[k] = (i + 0.5) / cells.length));
  const N = n / q;
  const L = LAND[type];
  for (let J = 0; J < N; J++)
    for (let I = 0; I < N; I++) {
      let [sum, had] = [0, 0];
      const own: number[] = [];
      for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) own.push((J * q + b) * n + I * q + a);
      for (const k of own) if (use[k]) [sum, had] = [sum + rank[k]!, had + 1];
      const f = had ? sum / had : 1;
      let e = L.ages.findIndex((l) => f < l);
      if (e < 0) e = 3;
      const [x, z] = [x0 + (I + 0.5) * TILE, z0 + (J + 0.5) * TILE];
      // (A small town's main street and a hamlet's crossing have the old grid round them on all sides.)
      if (towns.some((p) => Math.hypot(p.x - x, p.z - z) < (p.main ? (metro ? 2600 : type === "small" || type === "rural" ? 0.72 * TILE : 0) : 700))) e = 0;
      for (const k of own) age[k] = e;
    }

  const measures = Float64Array.of(x0, z0, cells.length * c * c * 1e-6);
  const rest: Omit<TownPlan, "x0" | "z0" | "area"> = { type, number, survey, centers: towns, highways, c, n, q, use, age, cells, homes: 0, roads: [[], []], room: new Float32Array(n * n).fill(1), access: null! };
  const plan = Object.defineProperties(Object.assign(rest, { measures }), FRACTIONS) as unknown as TownPlan;
  const ways = new MainRoads(plan);
  plan.access = ways.access;
  plan.roads = ways.roads;
  // How much of each piece is left beside highways and ramps, and what no main road comes to.
  const room = plan.room;
  for (const k of cells) {
    const [i, j] = [k % n, Math.floor(k / n)];
    const [I, J] = [Math.floor(i / q), Math.floor(j / q)];
    if (!ways.reached(I, J)) room[k] = 0;
    else if (plan.access.cleared.near(I, J)) {
      let had = 0;
      for (let b = 0; b < 6; b++) for (let a = 0; a < 6; a++) if (plan.access.cleared.at(x0 + (i + (a + 0.5) / 6) * c, z0 + (j + (b + 0.5) / 6) * c) > 20) had++;
      room[k] = had / 36;
    }
  }
  /** Homes a km² that a piece holds, less what a highway takes. */
  const holds = (k: number, u: Use = use[k] as Use) => homesOn(u, age[k] as Age) * room[k]!;
  shareOut();
  ways.thin();
  plan.homes = Math.round(cells.reduce((a, k) => a + holds(k), 0) * c * c * 1e-6);
  return plan;

  /** Growth: always the best piece beside what is built; now and then one that starts on its own beside a road. `fill`: how much of the box round it it fills. */
  function grow(attempt: number): { use: Uint8Array; cells: number[]; towns: Center[]; fill: number } {
    const [s1, s2, s3] = [mix(number, FOR.growth, no, 11, attempt), mix(number, FOR.growth, no, 12, attempt), mix(number, FOR.growth, no, 13, attempt)];
    const [big, fine] = [metro ? 7000 : R * 0.8, metro ? 1900 : R * 0.3];
    // One side grows faster than the other: nothing says which (a river, a railway, better land).
    const [lean, to] = [(metro ? 0.22 : 0.42) * chance(s1, 1, 1), 2 * Math.PI * chance(s1, 1, 2)];
    const score = (k: number) => {
      const [i, j] = [k % n, Math.floor(k / n)];
      const [x, z, t] = [x0 + (i + 0.5) * c, z0 + (j + 0.5) * c, time[k]!];
      // (Some square miles are held back for long; a quarter section goes together.)
      const held = chance(s3, Math.floor(i / m), Math.floor(j / m)) < 0.07 ? 0.3 : 0;
      const quarter = chance(s2, Math.floor(i / q), Math.floor(j / q)) - 0.5;
      return t * (1 - lean * Math.cos(Math.atan2(z, x) - to) + (metro ? 0.34 : 0.46) * noise(s1, x / big, z / big) + 0.2 * noise(s2, x / fine, z / fine)) + Rc * ((metro ? 0.13 : 0.2) * quarter + held * Math.min(1, t / (0.5 * Rc)) + 0.05 * (chance(s1, i, j) - 0.5));
    };
    const line = new Heap();
    const seen = new Uint8Array(n * n);
    const offer = (k: number, more = 0) => {
      const [i, j] = [k % n, Math.floor(k / n)];
      if (seen[k] || i < 2 || j < 2 || i > n - 3 || j > n - 3) return;
      seen[k] = 1;
      line.push(score(k) + more, k);
    };
    const towns = centers.filter((p) => {
      const k = at(p.x, p.z);
      if (k < 0 || !(p.main || score(k) < Rc * 1.05)) return false;
      seen[k] = 1;
      line.push(p.main ? -1e9 : score(k), k);
      return true;
    });
    if (type !== "rural") for (let k = 0; k < n * n; k++) if (road[k]! >= 2 && time[k]! < Rc && chance(s1 ^ 77, k % n, Math.floor(k / n)) < 0.006) offer(k, Rc * 0.04);
    const use = new Uint8Array(n * n);
    let cells: number[] = [];
    const build = (k: number) => {
      use[k] = USE.homes;
      cells.push(k);
      for (const o of [k - 1, k + 1, k - n, k + n]) offer(o);
    };
    while (cells.length < want && line.size) build(line.pop()[1]);
    if (type !== "rural") {
      // A straight edge toward the fields gets a notch or a piece more, until none is long.
      const most = Math.floor(OUTLINE.straight / c + 1e-6);
      const keep = new Set(towns.map((p) => at(p.x, p.z)));
      const at8 = [1, 1 - n, -n, -n - 1, -1, n - 1, n, n + 1];
      const loose = (k: number) => {
        // (Taking it away cuts nothing in two: what is built round it hangs together without it.)
        let turns = 0;
        for (let e = 0; e < 8; e++) if (use[k + at8[e]!] && !use[k + at8[(e + 1) % 8]!]) turns++;
        return turns === 1 && !keep.has(k);
      };
      for (let pass = 0; pass < 12; pass++) {
        let some = false;
        for (const v of [0, 1])
          for (const g of [-1, 1])
            for (let j = 3; j < n - 3; j++)
              for (let i = 3, run = 0; i < n - 3; i++) {
                const k = v ? i * n + j : j * n + i;
                const o = v ? k + g : k + g * n;
                run = use[k] && !use[o] ? run + 1 : 0;
                if (run <= most) continue;
                some = true;
                const back = v ? n : 1;
                const h = chance(s1 ^ 55, k, pass) < 0.5 ? 0 : back;
                if (cells.length > want && loose(k - h)) use[k - h] = 0;
                else {
                  use[o - h] = USE.homes;
                  cells.push(o - h);
                }
                cells = cells.length > want ? cells.filter((q) => use[q]) : cells;
                run = 0;
              }
        if (!some) break;
      }
      // A piece or two on their own in the fields are farms, not town.
      const seenBy = new Uint8Array(n * n);
      for (const k of cells) {
        if (!use[k] || seenBy[k]) continue;
        const own = [k];
        seenBy[k] = 1;
        for (let e = 0; e < own.length; e++)
          for (const o of at8.map((d) => own[e]! + d))
            if (use[o] && !seenBy[o]) {
              seenBy[o] = 1;
              own.push(o);
            }
        if (own.length < 3) for (const o of own) use[o] = 0;
      }
      cells = cells.filter((k) => use[k]);
    }
    // (An old town the metro has not reached yet, or hardly, is none of its centers.)
    const grownRound = (p: Center) => {
      const [i, j] = [Math.floor((p.x - x0) / c), Math.floor((p.z - z0) / c)];
      let m = 0;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (use[(j + b) * n + i + a]) m++;
      return use[j * n + i]! > 0 && m >= 16;
    };
    let [a, b, d, e] = [n, n, 0, 0];
    for (const k of cells) {
      const [i, j] = [k % n, Math.floor(k / n)];
      [a, b, d, e] = [Math.min(a, i), Math.min(b, j), Math.max(d, i + 1), Math.max(e, j + 1)];
    }
    return { use, cells, towns: towns.filter((p) => p.main || grownRound(p)), fill: type === "rural" ? 0 : cells.length / ((d - a) * (e - b)) };
  }

  /** What each piece is for: the city's middle, then each use its share, where it would like to be; homes, large lots and open land make up the
   *  rest, so that the town has the number of homes it should. */
  function shareOut(): void {
    const [su, sv] = [mix(number, FOR.use, no, 1), mix(number, FOR.use, no, 2)];
    const A = c * c * 1e-6;
    if (type === "rural") {
      for (const k of cells) use[k] = USE.roomy;
      return;
    }
    const free = new Set(cells);
    const take = (k: number, u: Use) => {
      use[k] = u;
      free.delete(k);
    };
    const place = (k: number) => ({ i: k % n, j: Math.floor(k / n), x: x0 + ((k % n) + 0.5) * c, z: z0 + (Math.floor(k / n) + 0.5) * c });
    // Middles.
    for (const p of towns)
      for (const k of cells) {
        const o = place(k);
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        const [down, ring] = p.main ? [type === "major" && p !== towns[0] ? 760 : L.downtown, L.ring] : [0, 330];
        if (d > ring || !free.has(k)) continue;
        if (d < down) take(k, USE.downtown);
        else if (type === "small" ? road[k]! >= 3 : !p.main || chance(su, o.i, o.j) < 0.35) take(k, USE.main);
        else if (type !== "small" && chance(sv, o.i, o.j) < 0.45) take(k, USE.flats);
      }
    /** In small towns: that a main road does run beside it. (The half-mile roads aren't all built.) */
    const onRoad = (k: number): boolean => {
      if (type !== "small") return true;
      const [i, j] = [k % n, Math.floor(k / n)];
      const e = Math.floor(j / q) * (n / q + 1) + Math.floor(i / q);
      return !!((i % q === 0 && plan.roads[1][e]) || (i % q === q - 1 && plan.roads[1][e + 1]) || (j % q === 0 && plan.roads[0][e]) || (j % q === q - 1 && plan.roads[0][e + n / q + 1]));
    };
    const total = homes;
    const count = () => cells.reduce((a, k) => a + (free.has(k) ? 0 : holds(k)), 0) * A;
    // What a highway leaves too little of, or no main road comes to, is grass.
    for (const k of cells) if (room[k]! < 0.3) take(k, USE.open);
    /** The free pieces that suit best, until `left` says it is enough. */
    const give = (u: Use, suits: (k: number, o: ReturnType<typeof place>) => number, left: (k: number) => boolean) => {
      const l: [number, number][] = [];
      for (const k of free) {
        const v = suits(k, place(k));
        if (v > 0) l.push([v, k]);
      }
      l.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      for (const [, k] of l) {
        if (!left(k)) break;
        take(k, u);
      }
    };
    const land = (share: number) => {
      let left = Math.round(share * cells.length);
      return () => left-- > 0;
    };
    const people = (share: number, u: Use) => {
      // (Homes over old shops and downtown are flats too.)
      // (A small town's old middle has mostly houses behind its shops: its courts are counted by themselves.)
      const same = (o: number) => o === u || (u === USE.flats && type !== "small" && (o === USE.main || o === USE.downtown));
      let left = share * total - cells.reduce((a, k) => a + (!free.has(k) && same(use[k]!) ? holds(k) : 0), 0) * A;
      return (k: number) => (left -= holds(k, u) * A) > -0.5 * homesOn(u, 0) * A;
    };
    // How wide what lies together is (m, estimates): works, land along creeks, fields and large lots.
    const D = metro ? { works: 2600, creek: 3400, field: 1700 } : { works: 0.42 * R, creek: 0.55 * R, field: 0.3 * R };
    // Each likes a main road; what else it likes, and a part of chance.
    const by = (k: number) => road[k]! >= 2 && onRoad(k);
    // (Beside a tile's edge, where the half-mile roads run: a way out that is no neighborhood's street.)
    const out = (o: { i: number; j: number }) => (o.i % q === 0 || o.j % q === 0 || o.i % q === q - 1 || o.j % q === q - 1) && onRoad(o.j * n + o.i);
    const crossing = (o: { i: number; j: number }) => (o.i % m === 0 || o.i % m === m - 1) && (o.j % m === 0 || o.j % m === m - 1);
    give(USE.industry, (k, o) => (out(o) && rank[k]! > 0.06 ? 1 + 0.9 * noise(sv ^ 3, o.x / D.works, o.z / D.works) + (road[k]! >= 3 ? 0.22 : 0) + 0.2 * chance(su ^ 1, o.i, o.j) : 0), land(L.industry));
    give(USE.shops, (k, o) => (by(k) ? 0.2 + (crossing(o) && age[k] ? 0.45 : 0) + (road[k]! === 3 ? 0.55 : 0) + 0.6 * chance(su ^ 2, o.i, o.j) : 0), land(L.shops));
    give(USE.mobile, (k, o) => (out(o) && rank[k]! > 0.4 ? 0.1 + 0.6 * rank[k]! + 0.6 * chance(su ^ 3, o.i, o.j) : 0), people(L.mobile, USE.mobile));
    give(USE.flats, (k, o) => (by(k) ? 0.1 + 0.2 * (1 - rank[k]!) + (road[k]! >= 3 ? 0.15 : 0) + 0.2 * noise(sv ^ 5, o.x / 4000, o.z / 4000) + 0.8 * chance(su ^ 4, o.i, o.j) : 0), people(L.flats, USE.flats));
    if (type === "small") {
      // One school, on a piece of its own by a main road, not out at the edge nor on the highway where another will do.
      let one = 1;
      give(USE.school, (k, o) => (out(o) && room[k] === 1 ? 2 - Math.abs(rank[k]! - 0.35) - (road[k]! >= 3 ? 0.5 : 0) + 0.3 * chance(su ^ 6, o.i, o.j) : 0), () => one-- > 0);
    }
    give(USE.park, (k, o) => 0.05 + chance(su ^ 5, o.i, o.j), land(L.park));
    // Open land along creeks and at the edge, large lots beyond the older parts; the rest are neighborhoods.
    let left = total - count() - [...free].reduce((a, k) => a + holds(k, USE.homes), 0) * A;
    const wish = (k: number, o: ReturnType<typeof place>) => 0.8 * rank[k]! + 0.75 * noise(sv ^ 7, o.x / D.creek + o.z / (2.6 * D.creek), o.z / (0.62 * D.creek)) + 0.45 * noise(sv ^ 8, o.x / D.field, o.z / D.field) + 0.14 * chance(su ^ 7, o.i, o.j);
    const l = [...free].map((k) => [wish(k, place(k)), k] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (const [, k] of l) {
      if (left >= 0) break;
      const o = place(k);
      const u = noise(sv ^ 9, o.x / D.field, o.z / D.field) + 0.4 * (chance(su ^ 8, o.i, o.j) - 0.5) > (type === "small" ? -0.3 : 0.05) && rank[k]! > (type === "small" ? 0.1 : 0.3) ? USE.roomy : USE.open;
      left += (holds(k, USE.homes) - holds(k, u)) * A;
      take(k, u);
    }
  }
}

/** What the land at a place is for (USE; 0 outside the town and beyond the plan). */
export function landAt(p: TownPlan, x: number, z: number): Use {
  const [i, j] = [Math.floor((x - p.x0) / p.c), Math.floor((z - p.z0) / p.c)];
  return i < 0 || j < 0 || i >= p.n || j >= p.n ? 0 : (p.use[j * p.n + i] as Use);
}

/** Homes a km² on land of a kind and age. */
export function homesOn(use: Use, age: Age): number {
  const H = HOMES_PER_KM2;
  return use === USE.homes ? H.homes[age] : use === USE.roomy ? H.roomy[age] : use === USE.flats ? H.flats : use === USE.mobile ? H.mobile : use === USE.main ? H.main : use === USE.downtown ? H.downtown : 0;
}

/** Main roads, tile edge by tile edge: arterials on the section lines and collectors halfway between them where the town is, country roads on the
 *  section lines outside. None ends on its own: one that can't cross a highway squarely, clear of a junction, isn't built. */
class MainRoads {
  readonly roads: TownPlan["roads"];
  readonly access: Access;
  private readonly N: number;
  private readonly W: number;
  /** Where none can be: 1 for each tile edge a highway's land takes. */
  private readonly shut: [Uint8Array, Uint8Array];
  /** Added to reach the next road: these stay, and go on until they do. */
  private readonly added = new Set<number>();
  /** Which highway lies along an edge or at a corner (its place in the list + 1). */
  private readonly along: [Uint8Array, Uint8Array];
  private readonly corner: Uint8Array;
  private readonly crossings: { v: 0 | 1; i: number; a: number; b: number; road: number; s: number; at: Point; angle: number }[] = [];

  constructor(private readonly p: TownPlan) {
    const N = (this.N = p.n / p.q);
    const W = (this.W = N + 1);
    this.roads = [new Array(W * W).fill(null), new Array(W * W).fill(null)];
    this.shut = [new Uint8Array(W * W), new Uint8Array(W * W)];
    this.along = [new Uint8Array(W * W), new Uint8Array(W * W)];
    this.corner = new Uint8Array(W * W);
    const at = p.highways.map((h) => this.gridOf(h));
    this.access = new Access(p.highways, p.x0, p.z0, N, (k, s) => at[k]!(s));
    this.ends();
    this.cross();
    this.lay();
    this.tidy();
    this.join();
    this.exits();
  }

  /** Whether a tile has a main road on any side. */
  reached(i: number, j: number): boolean {
    const [k, W] = [j * this.W + i, this.W];
    return !!(this.roads[0][k] || this.roads[1][k] || this.roads[0][k + W] || this.roads[1][k + 1]);
  }

  /** Where a highway keeps to section and half-section lines, corners included; notes the edges and corners it takes. */
  private gridOf(h: Highway): (s: number) => boolean {
    if (h.kind !== "highway") return () => false;
    const { x0, z0 } = this.p;
    const no = this.p.highways.indexOf(h) + 1;
    const off = (v: number, o: number) => v - o - Math.round((v - o) / TILE) * TILE;
    const L = pathLength(h.path);
    const on: boolean[] = [];
    for (let s = 0; s <= L + 25; s += 25) {
      const q = pathAt(h.path, Math.min(s, L));
      on.push((Math.abs(Math.sin(q.h)) < 0.08 && Math.abs(off(q.z, z0)) < 8) || (Math.abs(Math.cos(q.h)) < 0.08 && Math.abs(off(q.x, x0)) < 8));
    }
    // (Round a corner of the grid: on it before and after.)
    const all = on.map((o, k) => o || ([1, 2, 3, 4].some((e) => on[k - e]) && [1, 2, 3, 4].some((e) => on[k + e])));
    const had = [new Uint8Array(this.W * this.W), new Uint8Array(this.W * this.W)];
    /** Which edge each stretch lies along; none right at a corner. */
    const edge: ([number, number] | null)[] = all.map(() => null);
    all.forEach((o, k) => {
      if (!o) return;
      const q = pathAt(h.path, Math.min(k * 25, L));
      const v = Math.abs(Math.sin(q.h)) > 0.7 ? 1 : 0;
      const [i, j] = v ? [Math.round((q.x - x0) / TILE), Math.floor((q.z - z0) / TILE)] : [Math.floor((q.x - x0) / TILE), Math.round((q.z - z0) / TILE)];
      if (i < 0 || j < 0 || i >= this.W || j >= this.W) return;
      if (++had[v]![j * this.W + i]! >= 28) this.along[v]![j * this.W + i] = no;
      edge[k] = [v, j * this.W + i];
      const [a, b] = [Math.round((q.x - x0) / TILE), Math.round((q.z - z0) / TILE)];
      if (a >= 0 && b >= 0 && a < this.W && b < this.W && Math.hypot(q.x - x0 - a * TILE, q.z - z0 - b * TILE) < 40) {
        this.corner[b * this.W + a] = no;
        edge[k] = null;
      }
    });
    // An edge it lies along for only part of its length has no main road: that would lie on the highway.
    for (const v of [0, 1] as const) had[v]!.forEach((n, k) => n >= 5 && n < 28 && (this.shut[v][k] = 1));
    // At a corner the edge nearer along it counts.
    const nearest = edge.map((e, k) => {
      for (let d = 0; !e && d < 6; d++) e = edge[k - d] ?? edge[k + d] ?? null;
      return e;
    });
    // (Along an edge for only part of its length it isn't that edge's road: it has its own land there, as off the grid.)
    return (s) => {
      const k = Math.round(s / 25);
      const e = nearest[k];
      return (all[k] ?? false) && (!e || this.along[e[0]]![e[1]] === no);
    };
  }

  /** A highway that ends at a freeway has its exit there, before any main road is laid. */
  private ends(): void {
    const { highways } = this.p;
    highways.forEach((h) => {
      if (h.kind !== "highway") return;
      for (const e of [pathStart(h.path), pathEnd(h.path)])
        highways.forEach((f, k) => {
          if (f.kind !== "freeway") return;
          const o = nearestOnPath(f.path, e.x, e.z);
          if (o.d < 5) this.access.exit({ x: o.x, z: o.z, road: k, s: o.s, h: e.h }, this.town(o), F.apart.town, () => false, true);
        });
    });
  }

  private town(q: Point): boolean {
    const c = this.p.c;
    return [[0, 0], [c, 0], [-c, 0], [0, c], [0, -c]].some(([a, b]) => landAt(this.p, q.x + a!, q.z + b!) > 0);
  }
  private line(v: 0 | 1, i: number): Path {
    const { x0, z0 } = this.p;
    return [v ? { x: x0 + i * TILE, z: z0, h: Math.PI / 2, k: 0, l: this.N * TILE } : { x: x0, z: z0 + i * TILE, h: 0, k: 0, l: this.N * TILE }];
  }
  private edge = (v: 0 | 1, i: number, e: number) => (v ? e * this.W + i : i * this.W + e);

  /** Which main roads could cross what highways and ramps take, and which can't be there. */
  private cross(): void {
    const { N, access } = this;
    const step = 20;
    for (const v of [0, 1] as const)
      for (let i = 0; i <= N; i++) {
        const line = this.line(v, i);
        const near = (e: number) => [i - 1, i].some((o) => o >= 0 && o < N && (v ? access.cleared.near(o, e) : access.cleared.near(e, o)));
        let from = -1;
        const close = (to: number) => {
          if (from < 0) return;
          const [a, b] = [Math.max(0, from - step), Math.min(N * TILE, to)];
          const c = access.crossing(line, a, b);
          if (c) this.crossings.push({ v, i, a, b, ...c });
          else this.block(v, i, a, b);
          from = -1;
        };
        for (let e = 0; e < N; e++) {
          if (!near(e)) {
            close(e * TILE);
            continue;
          }
          for (let s = e * TILE; s < (e + 1) * TILE - 1; s += step) {
            const q = v ? { x: line[0]!.x, z: line[0]!.z + s } : { x: line[0]!.x + s, z: line[0]!.z };
            if (access.cleared.at(q.x, q.z) < 0) from = from < 0 ? s : from;
            else close(s);
          }
        }
        close(N * TILE);
      }
    // No two cross each other under a highway: the lesser one isn't there.
    for (const o of this.crossings) {
      if (o.v || !this.free(o)) continue;
      for (const q of this.crossings) {
        if (!q.v || !this.free(q)) continue;
        const [x, z] = [q.i * TILE, o.i * TILE];
        if (x > o.a && x < o.b && z > q.a && z < q.b) this.block(...((o.i % 2 || !(q.i % 2) ? [0, o.i, o.a, o.b] : [1, q.i, q.a, q.b]) as [0 | 1, number, number, number]));
      }
    }
  }
  private free(o: { v: 0 | 1; i: number; a: number; b: number }): boolean {
    for (let e = Math.floor(o.a / TILE); e * TILE < o.b && e < this.N; e++) if (this.shut[o.v][this.edge(o.v, o.i, e)]) return false;
    return true;
  }
  private block(v: 0 | 1, i: number, a: number, b: number): void {
    // (A highway's own road is always there.)
    for (let e = Math.floor(a / TILE); e * TILE < b && e < this.N; e++) if (!this.along[v][this.edge(v, i, e)]) this.shut[v][this.edge(v, i, e)] = 1;
  }

  /** How much of a tile edge has the town beside it. */
  private beside(v: 0 | 1, i: number, j: number): number {
    const p = this.p;
    let m = 0;
    for (let e = 0; e < p.q; e++)
      for (const o of [-1, 0]) {
        const [a, b] = v ? [i * p.q + o, j * p.q + e] : [i * p.q + e, j * p.q + o];
        if (a >= 0 && b >= 0 && a < p.n && b < p.n && p.use[b * p.n + a]) {
          m++;
          break;
        }
      }
    return m / p.q;
  }

  private lay(): void {
    const { N, W, p } = this;
    const s = mix(p.number, FOR.roads, TYPE_NO[p.type], 99);
    const small = p.type === "rural" || p.type === "small";
    for (let j = 0; j < W; j++)
      for (let i = 0; i < W; i++)
        for (const v of [0, 1] as const) {
          const k = j * W + i;
          if ((v ? j : i) === N || this.shut[v][k]) continue;
          const mile = (v ? i : j) % 2 === 0;
          const by = this.beside(v, i, j);
          // (A state highway is an arterial where it runs through a city; a small town's main street keeps two lanes.)
          if (this.along[v][k]) this.roads[v][k] = by && !small ? "arterial" : "highway";
          else if (!mile) this.roads[v][k] = by >= 0.5 ? "collector" : null;
          else {
            // Now and then a mile of country road was never built. (A mile is built whole: where the town has reached one half, the other is there too.)
            const half = v ? this.beside(1, i, j ^ 1) : this.beside(0, i ^ 1, j);
            this.roads[v][k] = by ? "arterial" : half || chance(s + v, Math.floor(i / 2), Math.floor(j / 2)) >= 0.13 ? "country" : null;
          }
        }
  }

  private get(v: 0 | 1, i: number, j: number): MainRoad | null {
    return i < 0 || j < 0 || i >= this.W || j >= this.W ? null : this.roads[v][j * this.W + i]!;
  }
  /** The main roads at a corner. */
  private legs(i: number, j: number): [0 | 1, number, number][] {
    return ([[0, i, j], [0, i - 1, j], [1, i, j], [1, i, j - 1]] as [0 | 1, number, number][]).filter(([v, a, b]) => this.get(v, a, b));
  }
  /** One more piece on the way to the next road, if it can be there. */
  private extend(v: 0 | 1, i: number, j: number): boolean {
    const k = j * this.W + i;
    if (i < 0 || j < 0 || (v ? j : i) >= this.N || this.shut[v][k]) return false;
    this.roads[v][k] = (v ? i : j) % 2 ? "collector" : "country";
    this.added.add(2 * k + v);
    return true;
  }
  /** An end that meets nothing goes on to the next road; where it can't, and where a country road leads nowhere, it isn't there. */
  private tidy(): void {
    const { N, W } = this;
    for (let some = true; some; ) {
      some = false;
      for (let j = 1; j < N; j++)
        for (let i = 1; i < N; i++) {
          if (this.corner[j * W + i]) continue;
          const l = this.legs(i, j);
          if (l.length !== 1) continue;
          const [v, a, b] = l[0]!;
          const k = b * W + a;
          some = true;
          const lone = this.get(v, a, b) === "country" && !this.added.has(2 * k + v);
          if (lone || !(v ? this.extend(1, i, b === j ? j - 1 : j) : this.extend(0, a === i ? i - 1 : i, j))) {
            this.roads[v][k] = null;
            this.shut[v][k] = 1;
          }
        }
    }
  }

  /** Half-mile roads with nothing but grass on both sides aren't there, once it is known what the land is for. One stays all the same where another road
   *  would stop short or be cut off without it, and where a park or a neighborhood has no other; across a highway's land it stays or goes as a whole. */
  thin(): void {
    const { N, W, p, roads } = this;
    const q = p.q;
    const use = (a: number, b: number): number => (a < 0 || b < 0 || a >= p.n || b >= p.n ? USE.none : p.use[b * p.n + a]!);
    const grass = (u: number) => u === USE.none || u === USE.open || u === USE.park;
    /** Those taken out, as 2 × edge + direction. */
    const out = new Set<number>();
    for (let k = 0; k < W * W; k++)
      for (const v of [0, 1] as const) {
        if (roads[v][k] !== "collector") continue;
        const [i, j] = [(k % W) * q, Math.floor(k / W) * q];
        let idle = true;
        for (let e = 0; e < q; e++) for (const o of [-1, 0]) if (!grass(v ? use(i + o, j + e) : use(i + e, j + o))) idle = false;
        if (idle) out.add(2 * k + v);
      }
    const on = (v: 0 | 1, k: number) => roads[v][k] !== null && !out.has(2 * k + v);
    const across = this.crossings.map((c) => {
      const l: number[] = [];
      for (let e = Math.floor(c.a / TILE); e * TILE < c.b && e < N; e++) l.push(2 * this.edge(c.v, c.i, e) + c.v);
      return l;
    });
    for (let had = -1; had !== out.size; ) {
      had = out.size;
      for (const l of across) if (l.some((o) => out.has(o)) && l.some((o) => on((o % 2) as 0 | 1, o >> 1))) for (const o of l) out.delete(o);
      // None stops short: it goes on, straight if it can.
      for (let j = 1; j < N; j++)
        for (let i = 1; i < N; i++) {
          if (this.corner[j * W + i]) continue;
          const at = this.legs(i, j).map(([v, a, b]) => 2 * (b * W + a) + v);
          const left = at.filter((o) => !out.has(o));
          if (left.length === 1 && at.length > 1) out.delete(at.find((o) => out.has(o) && o % 2 === left[0]! % 2) ?? at.find((o) => out.has(o))!);
        }
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const k = j * W + i;
          const [north, south, west, east] = [2 * k, 2 * (k + W), 2 * k + 1, 2 * (k + 1) + 1];
          const round = [north, south, west, east];
          if (!round.some((o) => out.has(o))) continue;
          for (let b = 0; b < q; b++)
            for (let a = 0; a < q; a++) {
              const u = use(i * q + a, j * q + b);
              if (u === USE.none || u === USE.open) continue;
              const by = [...(b ? [] : [north]), ...(b < q - 1 ? [] : [south]), ...(a ? [] : [west]), ...(a < q - 1 ? [] : [east])];
              const there = (o: number) => on((o % 2) as 0 | 1, o >> 1);
              if (by.some(there)) continue;
              // (A neighborhood without one of its own along it has its way out somewhere round its quarter section.)
              if (u !== USE.park) for (const o of round) out.delete(o);
              else if (!round.some(there)) out.delete((by.find((o) => out.has(o)) ?? round.find((o) => out.has(o)))!);
            }
        }
      if (had !== out.size) continue;
      // (Once nothing else changes: whether all of them still hang together.)
      const { root, on: met, main, size } = this.parts(on);
      if (size > 1)
        for (const o of [...out]) {
          const [k, v] = [o >> 1, o % 2];
          if ([k, v ? k + W : k + 1].some((e) => met(e) && root(e) !== main)) out.delete(o);
        }
    }
    for (const o of out) roads[(o % 2) as 0 | 1][o >> 1] = null;
    // (Nor the bridges over them.)
    const { overpasses } = this.access;
    this.crossings.forEach((c, n) => {
      if (!across[n]!.some((o) => out.has(o))) return;
      const k = overpasses.findIndex((o) => o.under === "road" && o.x === c.at.x && o.z === c.at.z);
      if (k >= 0) overpasses.splice(k, 1);
    });
  }

  /** The parts that hang together, by way of highways too: the part a corner belongs to, whether it has a road, the largest part, and how many there are. */
  private parts(there: (v: 0 | 1, k: number) => boolean) {
    const { W } = this;
    const up = Array.from({ length: W * W + this.p.highways.length + 1 }, (_, k) => k);
    const root = (k: number): number => {
      while (up[k] !== k) k = up[k] = up[up[k]!]!;
      return k;
    };
    const hw = (no: number) => W * W + no;
    for (const v of [0, 1] as const)
      for (let k = 0; k < W * W; k++) if (there(v, k)) up[root(k)] = root(v ? k + W : k + 1);
    for (let k = 0; k < W * W; k++) if (this.corner[k]) up[root(k)] = root(hw(this.corner[k]!));
    // (By way of a highway they cross, but not a freeway.)
    for (const c of this.crossings) {
      const k = this.edge(c.v, c.i, Math.floor((c.v ? c.at.z - this.p.z0 : c.at.x - this.p.x0) / TILE));
      if (this.p.highways[c.road]!.kind !== "freeway" && there(c.v, k)) up[root(k)] = root(hw(c.road + 1));
    }
    this.p.highways.forEach((h, a) => this.p.highways.forEach((o, b) => a < b && h.kind !== "freeway" && o.kind !== "freeway" && [pathStart(h.path), pathEnd(h.path)].some((e) => nearestOnPath(o.path, e.x, e.z).d < 5) && (up[root(hw(a + 1))] = root(hw(b + 1)))));
    const size = new Map<number, number>();
    const on = (k: number) => there(0, k) || there(1, k) || (k % W > 0 && there(0, k - 1)) || (k >= W && there(1, k - W));
    for (let k = 0; k < W * W; k++) if (on(k)) size.set(root(k), (size.get(root(k)) ?? 0) + 1);
    const main = size.size ? [...size].reduce((a, b) => (b[1] > a[1] ? b : a))[0] : -1;
    return { root, on, main, size: size.size };
  }

  /** All of them hang together: where some don't, the miles of country road round them were built after all; what still doesn't isn't built. */
  private join(): void {
    const { N, W } = this;
    for (let pass = 0; ; pass++) {
      const { root, on, main, size } = this.parts((v, k) => this.roads[v][k] !== null);
      if (size < 2) return;
      if (pass < 8) {
        for (let j = 0; j < W; j += 2)
          for (let i = 0; i < W; i += 2) {
            if (!on(j * W + i) || root(j * W + i) === main) continue;
            for (const [v, a, b] of [[0, i, j], [0, i + 1, j], [0, i - 1, j], [0, i - 2, j], [1, i, j], [1, i, j + 1], [1, i, j - 1], [1, i, j - 2]] as [0 | 1, number, number][]) if (a >= 0 && b >= 0 && !this.get(v, a, b)) this.extend(v, a, b);
          }
      } else {
        for (const v of [0, 1] as const)
          for (let k = 0; k < W * W; k++)
            if (this.roads[v][k] && root(k) !== main && !this.along[v][k]) {
              this.roads[v][k] = null;
              this.shut[v][k] = 1;
            }
        if (pass > 10) return;
      }
      this.tidy();
    }
  }

  /** Exits: highways first, then main roads a mile or so apart in town; in the country now and then, at roads that go on both ways. */
  private exits(): void {
    const { access, p, N } = this;
    const spots: { road: number; s: number; x: number; z: number; h: number; town: boolean; rank: number }[] = [];
    const inside = (q: Point) => q.x > p.x0 && q.z > p.z0 && q.x < p.x0 + N * TILE && q.z < p.z0 + N * TILE;
    p.highways.forEach((h) => {
      if (h.kind !== "highway") return;
      p.highways.forEach((f, k) => {
        if (f.kind === "freeway") for (const c of crossPaths(f.path, h.path)) if (c.angle > 0.42 && inside(c)) spots.push({ road: k, s: c.s, x: c.x, z: c.z, h: pathAt(h.path, c.t).h, town: this.town(c), rank: 1 });
      });
    });
    for (const c of this.crossings) {
      const e = Math.floor((c.v ? c.at.z - p.z0 : c.at.x - p.x0) / TILE);
      if (p.highways[c.road]!.kind !== "freeway" || c.i % 2 || !this.roads[c.v][this.edge(c.v, c.i, e)] || this.along[c.v][this.edge(c.v, c.i, e)]) continue;
      const town = this.town(c.at);
      if (!town && ![-2, -1, 1, 2].every((d) => e + d >= 0 && e + d < N && this.roads[c.v][this.edge(c.v, c.i, e + d)])) continue;
      spots.push({ road: c.road, s: c.s, ...c.at, h: c.v ? Math.PI / 2 : 0, town, rank: 0 });
    }
    spots.sort((a, b) => b.rank - a.rank || a.road - b.road || a.s - b.s);
    const put = (o: (typeof spots)[number], apart: number) =>
      access.exit({ road: o.road, s: o.s, x: o.x, z: o.z, h: o.h }, o.town, apart, (q, d) => this.clash(q, d, o));
    const A = F.apart;
    for (const o of spots) if (o.town) put(o, o.rank ? A.highway : A.town);
    for (const o of spots) if (!o.town) put(o, o.rank ? A.countryHighway : A.country);
    for (const o of spots) if (!o.town && access.toNext(o.road, o.s) > A.gap / 2) put(o, A.countryHighway);
    // Where the freeways go over main roads.
    for (const c of this.crossings) {
      const e = Math.floor((c.v ? c.at.z - p.z0 : c.at.x - p.x0) / TILE);
      if (p.highways[c.road]!.kind === "freeway" && this.roads[c.v][this.edge(c.v, c.i, e)]) access.overpasses.push({ ...c.at, over: "freeway", under: "road", h: pathAt(p.highways[c.road]!.path, c.s).h, angle: c.angle });
    }
  }
  /** Whether a main road other than the exit's own comes within d m of a point. */
  private clash(q: Point, d: number, own: { x: number; z: number; h: number }): boolean {
    const { x0, z0, highways } = this.p;
    for (const v of [0, 1] as const) {
      const [u, w] = v ? [q.x - x0, q.z - z0] : [q.z - z0, q.x - x0];
      const i = Math.round(u / TILE);
      if (Math.abs(u - i * TILE) > d) continue;
      const at = (v ? own.x - x0 : own.z - z0) - i * TILE;
      if (Math.abs(at) < 40 && Math.abs(Math.sin(own.h - (v ? Math.PI / 2 : 0))) < 0.2) continue;
      for (const e of [Math.floor((w - d) / TILE), Math.floor((w + d) / TILE)]) if (e >= 0 && e < this.N && this.roads[v][this.edge(v, i, e)]) return true;
    }
    return highways.some((h) => h.kind !== "freeway" && nearestOnPath(h.path, own.x, own.z).d > 40 && nearestOnPath(h.path, q.x, q.z).d < d);
  }
}
