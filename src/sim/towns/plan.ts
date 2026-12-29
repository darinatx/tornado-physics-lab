/**
 * The plan of a whole generated town (Spec 24, How a town is made, steps 1 to 5): section lines, highways, the outline it has grown to, when each
 * piece was built up and what it is for, and the main roads. All of it at once, before any street; the tiles follow from it.
 */
import { HOMES_PER_KM2, LAND, OUTLINE, SECTION as S, TILE, TOWN_TYPES, USE } from "../../config/towns";
import type { Age, TownType, Use } from "../../config/towns";
import { pathAt, pathLength } from "../../core/terrain/paths";
import { draws, FOR, mix } from "./draws";
import { layHighways, TYPE_NO } from "./highways";
import type { Center, Highway, Survey } from "./highways";

export type MainRoad = "arterial" | "collector" | "country";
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
  x0: number;
  z0: number;
  use: Uint8Array;
  age: Uint8Array;
  /** The built-up ones, in the order they were built up. */
  cells: number[];
  /** How many homes it has, and the area built up (km²). */
  homes: number;
  area: number;
  /** The main road along each tile edge: [along x, along z], (n/q + 1)² of them, by its lower end. */
  roads: [(MainRoad | null)[], (MainRoad | null)[]];
}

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
  const want = type === "rural" ? rg.int(3, 7) : Math.round(homes / rg.in(T.density[0], T.density[1]) / (c * c * 1e-6));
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
      if (towns.some((p) => Math.hypot(p.x - x, p.z - z) < (p.main ? (metro ? 2600 : 0) : 700))) e = 0;
      for (const k of own) age[k] = e;
    }

  shareOut();
  const plan: TownPlan = { type, number, survey, centers: towns, highways, c, n, q, x0, z0, use, age, cells, homes: 0, area: cells.length * c * c * 1e-6, roads: [[], []] };
  plan.homes = Math.round(cells.reduce((a, k) => a + homesOn(use[k] as Use, age[k] as Age), 0) * c * c * 1e-6);
  plan.roads = mainRoads(plan);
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
    const total = homes;
    const count = () => cells.reduce((a, k) => a + (free.has(k) ? 0 : homesOn(use[k] as Use, age[k] as Age)), 0) * A;
    /** The free pieces that suit best, until `left` says it is enough. */
    const give = (u: Use, suits: (k: number, o: ReturnType<typeof place>) => number, left: () => boolean) => {
      const l: [number, number][] = [];
      for (const k of free) {
        const v = suits(k, place(k));
        if (v > 0) l.push([v, k]);
      }
      l.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      for (const [, k] of l) {
        if (!left()) break;
        take(k, u);
      }
    };
    const land = (share: number) => {
      let left = Math.round(share * cells.length);
      return () => left-- > 0;
    };
    const people = (share: number, u: Use) => {
      // (Homes over old shops and downtown are flats too.)
      const same = (o: number) => o === u || (u === USE.flats && (o === USE.main || o === USE.downtown));
      let left = share * total - cells.reduce((a, k) => a + (!free.has(k) && same(use[k]!) ? homesOn(use[k] as Use, 0) : 0), 0) * A;
      return () => (left -= homesOn(u, 0) * A) > -0.5 * homesOn(u, 0) * A;
    };
    // How wide what lies together is (m, estimates): works, land along creeks, fields and large lots.
    const D = metro ? { works: 2600, creek: 3400, field: 1700 } : { works: 0.42 * R, creek: 0.55 * R, field: 0.3 * R };
    // Each likes a main road; what else it likes, and a part of chance.
    const by = (k: number) => road[k]! >= 2;
    // (Beside a tile's edge, where the half-mile roads run: a way out that is no neighborhood's street.)
    const out = (o: { i: number; j: number }) => o.i % q === 0 || o.j % q === 0 || o.i % q === q - 1 || o.j % q === q - 1;
    const crossing = (o: { i: number; j: number }) => (o.i % m === 0 || o.i % m === m - 1) && (o.j % m === 0 || o.j % m === m - 1);
    give(USE.industry, (k, o) => (out(o) && rank[k]! > 0.06 ? 1 + 0.9 * noise(sv ^ 3, o.x / D.works, o.z / D.works) + (road[k]! >= 3 ? 0.22 : 0) + 0.2 * chance(su ^ 1, o.i, o.j) : 0), land(L.industry));
    give(USE.shops, (k, o) => (by(k) ? 0.2 + (crossing(o) && age[k] ? 0.45 : 0) + (road[k]! === 3 ? 0.55 : 0) + 0.6 * chance(su ^ 2, o.i, o.j) : 0), land(L.shops));
    give(USE.mobile, (k, o) => (out(o) && rank[k]! > 0.4 ? 0.1 + 0.6 * rank[k]! + 0.6 * chance(su ^ 3, o.i, o.j) : 0), people(L.mobile, USE.mobile));
    give(USE.flats, (k, o) => (by(k) ? 0.1 + 0.2 * (1 - rank[k]!) + (road[k]! >= 3 ? 0.15 : 0) + 0.2 * noise(sv ^ 5, o.x / 4000, o.z / 4000) + 0.8 * chance(su ^ 4, o.i, o.j) : 0), people(L.flats, USE.flats));
    give(USE.park, (k, o) => 0.05 + chance(su ^ 5, o.i, o.j), land(L.park));
    // Open land along creeks and at the edge, large lots beyond the older parts; the rest are neighborhoods.
    let left = total - count() - [...free].reduce((a, k) => a + homesOn(USE.homes, age[k] as Age), 0) * A;
    const wish = (k: number, o: ReturnType<typeof place>) => 0.8 * rank[k]! + 0.75 * noise(sv ^ 7, o.x / D.creek + o.z / (2.6 * D.creek), o.z / (0.62 * D.creek)) + 0.45 * noise(sv ^ 8, o.x / D.field, o.z / D.field) + 0.14 * chance(su ^ 7, o.i, o.j);
    const l = [...free].map((k) => [wish(k, place(k)), k] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (const [, k] of l) {
      if (left >= 0) break;
      const o = place(k);
      const u = noise(sv ^ 9, o.x / D.field, o.z / D.field) + 0.4 * (chance(su ^ 8, o.i, o.j) - 0.5) > (type === "small" ? -0.3 : 0.05) && rank[k]! > (type === "small" ? 0.1 : 0.3) ? USE.roomy : USE.open;
      left += (homesOn(USE.homes, age[k] as Age) - homesOn(u, age[k] as Age)) * A;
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
  return use === USE.homes ? H.homes[age] : use === USE.roomy ? H.roomy : use === USE.flats ? H.flats : use === USE.mobile ? H.mobile : use === USE.main ? H.main : use === USE.downtown ? H.downtown : 0;
}

/** Main roads, tile edge by tile edge: arterials on the section lines and collectors halfway between them where the town is, country roads on the
 *  section lines outside. None ends on its own. */
function mainRoads(p: TownPlan): TownPlan["roads"] {
  const N = p.n / p.q;
  const W = N + 1;
  /** How much of a tile edge has the town beside it. */
  const beside = (v: 0 | 1, i: number, j: number) => {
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
  };
  const s = mix(p.number, FOR.roads, TYPE_NO[p.type], 99);
  const roads: TownPlan["roads"] = [new Array(W * W).fill(null), new Array(W * W).fill(null)];
  for (let j = 0; j < W; j++)
    for (let i = 0; i < W; i++)
      for (const v of [0, 1] as const) {
        if ((v ? j : i) === N) continue;
        const mile = (v ? i : j) % 2 === 0;
        // (Now and then a mile of country road was never built.)
        const there = chance(s + v, Math.floor(i / 2), Math.floor(j / 2)) >= 0.13;
        const by = beside(v, i, j);
        if (!mile) roads[v][j * W + i] = by >= 0.5 ? "collector" : null;
        else {
          // (A mile is built whole: where the town has reached one half of it, the other is there too.)
          const half = v ? beside(1, i, j ^ 1) : beside(0, i ^ 1, j);
          roads[v][j * W + i] = by ? "arterial" : there || half ? "country" : null;
        }
      }
  // An end that meets nothing: a collector goes on to the next section line; a country road that leads nowhere isn't there.
  const get = (v: 0 | 1, i: number, j: number) => (i < 0 || j < 0 || i >= W || j >= W ? null : roads[v][j * W + i]!);
  const legs = (i: number, j: number): [0 | 1, number, number][] => ([[0, i, j], [0, i - 1, j], [1, i, j], [1, i, j - 1]] as [0 | 1, number, number][]).filter(([v, a, b]) => get(v, a, b));
  // (One that was added to reach the next road stays, and goes on until it does: so this comes to an end.)
  const added = new Set<number>();
  const extend = (v: 0 | 1, i: number, j: number) => {
    roads[v][j * W + i] = (v ? i : j) % 2 ? "collector" : "country";
    added.add(2 * (j * W + i) + v);
  };
  const tidy = () => {
    for (let some = true; some; ) {
      some = false;
      for (let j = 1; j < N; j++)
        for (let i = 1; i < N; i++) {
          const l = legs(i, j);
          if (l.length !== 1) continue;
          const [v, a, b] = l[0]!;
          some = true;
          if (get(v, a, b) === "country" && !added.has(2 * (b * W + a) + v)) roads[v][b * W + a] = null;
          else if (v) extend(1, i, b === j ? j - 1 : j);
          else extend(0, a === i ? i - 1 : i, j);
        }
    }
  };
  tidy();
  // Each hangs together with the rest: where some don't, the miles of country road round them were built after all.
  for (let pass = 0; pass < 8; pass++) {
    const group = new Int32Array(W * W).fill(-1);
    const sizes: number[] = [];
    for (let k = 0; k < W * W; k++) {
      if (group[k]! >= 0 || !legs(k % W, Math.floor(k / W)).length) continue;
      const own = [k];
      group[k] = sizes.length;
      for (let e = 0; e < own.length; e++) {
        const [i, j] = [own[e]! % W, Math.floor(own[e]! / W)];
        for (const [v, a, b] of legs(i, j)) {
          const o = a === i && b === j ? (v ? own[e]! + W : own[e]! + 1) : b * W + a;
          if (group[o]! < 0) {
            group[o] = sizes.length;
            own.push(o);
          }
        }
      }
      sizes.push(own.length);
    }
    if (sizes.length < 2) break;
    const main = sizes.indexOf(Math.max(...sizes));
    for (let j = 0; j < W; j += 2)
      for (let i = 0; i < W; i += 2) {
        if (group[j * W + i]! < 0 || group[j * W + i] === main) continue;
        for (const [v, a, b] of [[0, i, j], [0, i + 1, j], [0, i - 1, j], [0, i - 2, j], [1, i, j], [1, i, j + 1], [1, i, j - 1], [1, i, j - 2]] as [0 | 1, number, number][])
          if (a >= 0 && b >= 0 && (v ? b : a) < N && !roads[v][b * W + a]) extend(v, a, b);
      }
    tidy();
  }
  return roads;
}
