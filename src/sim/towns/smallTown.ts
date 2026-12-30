/**
 * What stands on the land of a small town, or a rural map's hamlet, that isn't for homes (Spec 24, Slice D: the small town): the blocks of its main street, shops with their lots, sheds and works,
 * apartments, a mobile home park, the school, the town hall, the fire station and churches. All of it is laid out together, from the plan alone, before any home:
 * whatever order the tiles are made in, each has the same.
 */
import { ROAD_CLASSES } from "../../config/roads";
import { STREETS } from "../../config/terrain";
import { LOTS, SMALL_TOWN as S, TILE, TOWN_ROADS, USE } from "../../config/towns";
import type { Use } from "../../config/towns";
import { nearestOnPath } from "../../core/terrain/paths";
import type { Draws } from "./draws";
import { draws, FOR, mix } from "./draws";
import type { TownPlan } from "./plan";
import { churchSite, cornerShop, fireSite, fromSite, hallSite, mainStreetSite, openCourt, parkSite, rearShed, ringSite, rowCourt, schoolSite, shopsSite, sideShed, storeSite, yardSite } from "./sites";
import type { Place, Site } from "./sites";
import { roomOf } from "./tile";
import type { Room, TilePlan } from "./tile";

/** One kind of site with its sizes, for a place it is given. */
type Maker = (r: Draws, p: Place) => Site;
const PAPER: Place = { x: 0, z: 0, yaw: 0, id: 1 };

/** A line that buildings face, their land behind it: where it begins, the way it runs (their left to their right), the way in from it, and how long it is. */
interface Front {
  room: TileRoom;
  x: number;
  z: number;
  ux: number;
  uz: number;
  len: number;
  /** A main road's: which side of the tile. */
  side: number;
  /** From this line to the road's curb. */
  verge: number;
}
interface TileRoom extends Room {
  i: number;
  j: number;
  sites: Site[];
  /** How many numbers its buildings have taken. */
  ids: number;
  /** Ways out on each main road, by their place along it. */
  outs: number[][];
}
const inward = (f: Front) => ({ x: -f.uz, z: f.ux });
const along = (f: Front, s: number, back = 0) => ({ x: f.x + s * f.ux - back * f.uz, z: f.z + s * f.uz + back * f.ux });

/** The pieces of land for shops that streets of the old grid don't run through: the newer ones, or else the first, so that every town with such land has room for one large store. */
export function storeLand(p: TownPlan): Set<number> {
  const shops = p.cells.filter((k) => p.use[k] === USE.shops);
  const newer = shops.filter((k) => p.age[k]! > 0);
  return new Set(newer.length ? newer : shops.slice(0, 1));
}

export class SmallTown {
  private readonly rooms = new Map<number, TileRoom>();
  private readonly stores: Set<number>;
  private readonly N: number;
  private made = false;

  constructor(
    private readonly p: TownPlan,
    private readonly t: TilePlan,
  ) {
    this.N = p.n / p.q;
    this.stores = storeLand(p);
  }

  /** The sites of a tile. */
  of(i: number, j: number): Site[] {
    if (!this.made) this.make();
    return this.rooms.get(j * this.N + i)?.sites ?? [];
  }

  private make(): void {
    this.made = true;
    const { p, t, N } = this;
    for (const k of [...p.cells].sort((a, b) => a - b)) {
      const [i, j] = [Math.floor((k % p.n) / p.q), Math.floor(Math.floor(k / p.n) / p.q)];
      if (!this.rooms.has(j * N + i)) this.rooms.set(j * N + i, { ...roomOf(t, i, j), i, j, sites: [], ids: 0, outs: [[], [], [], []] });
    }
    if (p.type === "rural") {
      this.crossing();
      return this.churches(1);
    }
    this.mainStreet();
    this.pieces();
    this.oldShops();
    this.churches(Math.max(2, Math.round((p.homes * S.people) / S.church.people)));
  }

  private readonly draw = (...keys: number[]) => draws(this.p.number, FOR.sites, ...keys);

  /** The main road on a tile's west, east, north or south side as a front, at the edge of its strip; null where there is none. */
  private front(room: TileRoom, side: number): Front | null {
    const [alongZ, a, b] = ([[true, room.i, room.j], [true, room.i + 1, room.j], [false, room.i, room.j], [false, room.i, room.j + 1]] as const)[side]!;
    const cls = this.t.roadAt(alongZ, a, b);
    if (!cls) return null;
    const back = TOWN_ROADS.strip[cls] / 2;
    const [ux, uz] = ([[0, -1], [0, 1], [1, 0], [-1, 0]] as const)[side]!;
    const [x, z] = [room.x + (side === 1 || side === 3 ? TILE : 0) + (side === 0 ? back : side === 1 ? -back : 0), room.z + (side === 0 || side === 3 ? TILE : 0) + (side === 2 ? back : side === 3 ? -back : 0)];
    return { room, x, z, ux, uz, len: TILE, side, verge: back - ROAD_CLASSES[cls].half };
  }

  private cell(x: number, z: number): number {
    const { p } = this;
    return Math.floor((z - p.z0) / p.c) * p.n + Math.floor((x - p.x0) / p.c);
  }

  /** How far back from a front the land is free at `s` m along it, at most `most` m. `ok`: whether a piece of land may be used. */
  private deep(f: Front, s: number, most: number, ok: (k: number) => boolean): number {
    const { room } = f;
    const [x1, z1] = [room.x + TILE, room.z + TILE];
    let d = 0.4;
    while (d < most) {
      const q = along(f, s, d);
      const edge = Math.min(q.x - room.x, x1 - q.x, q.z - room.z, z1 - q.z) - 1;
      let v = Math.min(room.curbs.at(q.x, q.z) - S.verge + 0.01, this.t.ground!.clear(q.x, q.z), edge);
      if (v < 0 || !ok(this.cell(q.x, q.z))) return Math.max(0, d - 0.5);
      for (const o of room.sites) v = Math.min(v, fromSite(o, q.x, q.z) - S.apart);
      if (v < 0) return Math.max(0, d - 0.5);
      d += Math.min(4, Math.max(0.5, v));
    }
    return most;
  }
  /** The same for every step from `a` to `b`. */
  private depths(f: Front, a: number, b: number, most: number, ok: (k: number) => boolean): Depths {
    const n = Math.max(1, Math.round((b - a) / S.step));
    const of = Array.from({ length: n + 1 }, (_, k) => this.deep(f, a + ((b - a) * k) / n, most, ok));
    const step = (b - a) / n;
    return { a, b, step, of, least: (u, v) => Math.min(...of.slice(Math.max(0, Math.floor((u - a) / step + 1e-6)), Math.min(n, Math.ceil((v - a) / step - 1e-6)) + 1)) };
  }

  /** Stands a site with its middle `s` m along a front, `out` m before its line. */
  private place(f: Front, s: number, out: number, seed: number, make: Maker): Site {
    const { room } = f;
    const { x: ix, z: iz } = inward(f);
    const ids = Math.max(...make(draws(seed), PAPER).blocks.map((b) => b.id));
    room.ids += ids;
    return make(draws(seed), { ...along(f, s, -out), yaw: Math.atan2(ix, iz), id: (room.i + room.j * this.t.nx) * 1000 + 1000 - room.ids });
  }
  private add(f: Front, site: Site): void {
    f.room.sites.push(site);
    if (f.side >= 0) f.room.outs[f.side]!.push(...outsOf(f, site));
  }

  /**
   * Sites side by side along a front from a to b, each whole on free land, as many as fit. `next`: what may come next, the most wanted first, given the room left
   * and what stands there already. Of several tries the one that fills the front best with ways out far enough apart; what is left over goes between them.
   */
  private pack(f: Front, d: Depths, seed: number, next: (r: Draws, left: number, had: number) => Maker[], { ways = true, tries = S.tries }: { ways?: boolean; tries?: number } = {}): number {
    let [best, most]: [{ s: number; seed: number; make: Maker }[], number] = [[], 0];
    const span = d.b - d.a;
    for (let t = 0; t < tries && most < 0.85 * span; t++) {
      const r = draws(seed, t);
      const list: (Sized & { make: Maker; outs: number[]; from: number })[] = [];
      let at = d.a;
      for (let k = 0; k < 8; k++) {
        const found = next(r, d.b - at, list.length).some((make) => {
          const own = r.int(0, 2 ** 30);
          const paper = make(draws(own), PAPER);
          if (paper.w > d.b - at + 1e-6 || paper.d > d.least(at, at + paper.w)) return false;
          // (On paper its front runs along x.)
          list.push({ from: at, w: paper.w, d: paper.d, seed: own, make, outs: paper.ways.filter((v) => v.dz < -0.9).map((v) => v.x) });
          at += paper.w + S.between;
          return true;
        });
        if (found) continue;
        // (Past what stands in the way.)
        while (at < d.b && d.least(at, at + S.least) < S.shallow) at += S.step;
        if (at + S.least > d.b || k === 7) break;
        at += S.step;
      }
      if (!list.length) continue;
      const filled = list.reduce((v, o) => v + o.w, 0);
      const spare = Math.max(0, d.b - (at - S.between)) / (list.length + 1);
      // (Where what is left over can't go between them, each where it was found to fit.)
      let u = d.a;
      const even = list.map((o, k) => {
        u += (k ? S.between : 0) + spare;
        u += o.w;
        return { s: u - o.w / 2, seed: o.seed, make: o.make, outs: o.outs, fits: o.d <= d.least(u - o.w, u) };
      });
      const spread = even.every((o) => o.fits) ? even : list.map((o) => ({ ...o, s: o.from + o.w / 2 }));
      let crowded = 0;
      if (ways && f.side >= 0) {
        const outs = [...f.room.outs[f.side]!];
        for (const o of spread) {
          const own = o.outs.map((v) => o.s + v);
          for (const v of own) if (outs.some((q) => Math.abs(q - v) < LOTS.waysApart)) crowded++;
          outs.push(...own);
        }
      }
      const score = filled * (1 - 0.4 * crowded);
      if (score > most) [best, most] = [spread, score];
    }
    for (const o of best) this.add(f, this.place(f, o.s, 0, o.seed, o.make));
    return best.length;
  }

  /** The blocks along a tile's side: from curb to curb between the streets that come out there, and whether a street runs at each end. */
  private blocksOf(f: Front): Block[] {
    const { room } = f;
    const cuts = room.graph.nodes.filter((n) => n.road && this.onSide(f, n)).map((n) => ({ s: (n.x - f.x) * f.ux + (n.z - f.z) * f.uz, half: STREETS.half as number, verge: S.verge as number }));
    // (The main roads that cross at its two ends.)
    const at = (end: 0 | 1): (typeof cuts)[number] => {
      const across = ([[3, 2], [2, 3], [0, 1], [1, 0]] as const)[f.side]![end];
      const [alongZ, a, b] = ([[true, room.i, room.j], [true, room.i + 1, room.j], [false, room.i, room.j], [false, room.i, room.j + 1]] as const)[across]!;
      const cls = this.t.roadAt(alongZ, a, b);
      return { s: end ? TILE : 0, half: cls ? ROAD_CLASSES[cls].half : 0, verge: cls ? TOWN_ROADS.strip[cls] / 2 - ROAD_CLASSES[cls].half : 0 };
    };
    cuts.push(at(0), at(1));
    cuts.sort((u, v) => u.s - v.s);
    return cuts.slice(1).map((c, k) => ({ a: cuts[k]!.s + cuts[k]!.half, b: c.s - c.half, ends: [cuts[k]!.half > 0, c.half > 0] as [boolean, boolean], verges: [cuts[k]!.verge, c.verge] as [number, number] })).filter((o) => o.b - o.a > 20);
  }
  private onSide(f: Front, n: { x: number; z: number }): boolean {
    const { x, z } = f.room;
    return Math.abs([n.x - x, n.x - x - TILE, n.z - z, n.z - z - TILE][f.side]!) < 0.1;
  }

  /** Main street, block by block from the middle of town out: the first ones shops wall to wall; among the next the town hall, the fire station and newer shops. */
  private mainStreet(): void {
    const { p } = this;
    const middle = p.centers.find((c) => c.main)!;
    const main = (k: number) => p.use[k] === USE.main;
    const old = (k: number) => main(k) || ((p.use[k] === USE.homes || p.use[k] === USE.roomy) && p.age[k] === 0);
    const blocks: (Block & { f: Front; far: number; first: boolean })[] = [];
    for (const room of this.rooms.values())
      for (let side = 0; side < 4; side++) {
        const f = this.front(room, side);
        if (!f) continue;
        const way = this.t.roadAt(side < 2, side === 1 ? room.i + 1 : room.i, side === 3 ? room.j + 1 : room.j);
        if (way !== "main") continue;
        const on = nearestOnPath(p.highways[0]!.path, along(f, TILE / 2).x, along(f, TILE / 2).z).d < 60;
        for (const o of this.blocksOf(f)) {
          // (No farther than its land.)
          let { a, b } = o;
          const [ends, verges]: [[boolean, boolean], [number, number]] = [[...o.ends], [...o.verges]];
          const fine = (s: number) => old(this.cell(along(f, s, 20).x, along(f, s, 20).z));
          while (a < b && !fine(a + 1)) (a += 2), (ends[0] = false), (verges[0] = 0);
          while (a < b && !fine(b - 1)) (b -= 2), (ends[1] = false), (verges[1] = 0);
          let own = 0;
          for (let s = a + 1; s < b; s += 2) if (main(this.cell(along(f, s, 20).x, along(f, s, 20).z))) own += 2;
          if (own < S.main.own) continue;
          const q = along(f, (a + b) / 2);
          blocks.push({ f, a, b, ends, verges, far: Math.hypot(q.x - middle.x, q.z - middle.z), first: on });
        }
      }
    blocks.sort((u, v) => Number(v.first) - Number(u.first) || u.far - v.far);
    const r = this.draw(1);
    const firsts = blocks.filter((o) => o.first);
    const wall = Math.min(firsts.length, Math.max(4, Math.round(p.homes / S.main.homes)));
    const civic: Maker[] = r.is(0.5) ? [(q, at) => hallSite(q, at), (q, at) => fireSite(q, at)] : [(q, at) => fireSite(q, at), (q, at) => hallSite(q, at)];
    blocks.forEach((o, k) => {
      const seed = mix(p.number, FOR.sites, 2, k);
      const own = draws(seed);
      if (o.first && k < wall && this.shopfronts(o, seed)) return;
      // The rest of its blocks on the edge of the strip, each with a lot before or beside it.
      const d = this.depths(o.f, o.a + o.verges[0], o.b - o.verges[1], 72, old);
      const next = (q: Draws, left: number, had: number): Maker[] => [
        ...(had === 0 && civic.length ? [civic[0]!] : []),
        ...shopMakers(q, left),
      ];
      const before = o.f.room.sites.length;
      if (!o.first && !own.is(0.6) && !civic.length) return;
      this.pack(o.f, d, seed, next, { ways: false });
      const got = o.f.room.sites.slice(before).map((s) => s.kind);
      if (got.includes("hall") || got.includes("fire")) civic.shift();
    });
    // Those that found no room there: beside a street near the middle.
    for (const make of civic) this.near(make, middle, 700, old);
  }
  /** One block of old shops from curb to curb, in two pieces where it is long. Whether it has room. */
  private shopfronts(o: Block & { f: Front }, seed: number): boolean {
    const { f } = o;
    const [a, b] = [Math.max(o.a, 0.5), Math.min(o.b, TILE - 0.5)];
    // (The strip along its road is its sidewalk's; behind that the land has to be free, but for the corners.)
    const d = this.depths(f, a + o.verges[0], b - o.verges[1], 60, () => true);
    if (b - a < 30 || d.least(d.a, d.b) + f.verge < 56) return false;
    const site = this.place(f, (a + b) / 2, f.verge, seed, (r, p) => mainStreetSite(r, p, b - a, o.ends));
    this.add(f, site);
    return true;
  }

  /** The pieces of land with a purpose of their own that no street runs through. */
  private pieces(): void {
    const { p } = this;
    const uses: Use[] = [USE.shops, USE.industry, USE.flats, USE.mobile, USE.school];
    const done = new Set<number>();
    for (const k of p.cells) {
      const use = p.use[k] as Use;
      if (done.has(k) || !uses.includes(use) || (use === USE.shops && !this.stores.has(k))) continue;
      const [i, j] = [k % p.n, Math.floor(k / p.n)];
      const room = this.rooms.get(Math.floor(j / p.q) * this.N + Math.floor(i / p.q))!;
      const [a, b] = [i % p.q, j % p.q];
      const sides = [a === 0, a === p.q - 1, b === 0, b === p.q - 1].flatMap((on, side) => {
        const f = on ? this.front(room, side) : null;
        if (!f) return [];
        const cls = this.t.roadAt(side < 2, side === 1 ? room.i + 1 : room.i, side === 3 ? room.j + 1 : room.j)!;
        const busy = cls === "highway" || cls === "main" ? 1 : 0;
        // (Shops and works like the highway, a school the quieter road.)
        return [{ f, side, busy: use === USE.shops || use === USE.industry ? -busy : busy }];
      });
      if (!sides.length) continue;
      const { f, side } = sides.sort((u, v) => u.busy - v.busy || u.side - v.side)[0]!;
      // With the pieces of the same use next to it along that road.
      const own = [k];
      const by = side < 2 ? p.n : 1;
      if (use === USE.industry)
        for (const g of [-by, by])
          for (let o = k + g; p.use[o] === use && !done.has(o) && Math.floor((o % p.n) / p.q) === room.i && Math.floor(Math.floor(o / p.n) / p.q) === room.j; o += g) own.push(o);
      for (const o of own) done.add(o);
      const from = (o: number) => {
        const [x, z] = [p.x0 + (o % p.n) * p.c, p.z0 + Math.floor(o / p.n) * p.c];
        return Math.min((x - f.x) * f.ux + (z - f.z) * f.uz, (x + p.c - f.x) * f.ux + (z + p.c - f.z) * f.uz);
      };
      const at = own.map(from).sort((u, v) => u - v);
      const land = new Set(own);
      const d = this.depths(f, at[0]! + S.edge, at[at.length - 1]! + p.c - S.edge, p.c, (o) => land.has(o));
      const seed = mix(p.number, FOR.sites, 3, k);
      this.fill(use, f, trimmed(d), seed);
    }
  }
  private fill(use: Use, f: Front, d: Depths, seed: number): void {
    if (use === USE.shops)
      this.pack(f, d, seed, (r, left, had) =>
        had === 0 ? [7, 6, 5].filter(() => r.is(0.75)).concat(5).map((m): Maker => (q, p) => storeSite(q, p, m)) : shopMakers(r, left));
    else if (use === USE.industry)
      this.pack(f, d, seed, (r) => {
        const shed: Maker[] = [(q, p) => sideShed(q, p, q.in(60, 105), q.in(42, 62)), (q, p) => rearShed(q, p, q.in(66, 100), q.in(42, 58))];
        const yard: Maker = (q, p) => yardSite(q, p);
        const large = r.is(0.5) ? shed : shed.reverse();
        return r.is(0.6) ? [...large, yard, yard] : [yard, ...large, yard];
      });
    else if (use === USE.flats)
      this.pack(f, d, seed, (r, left, had) => {
        const small: Maker[] = [(q, p) => openCourt(q, p, q.int(1, 2), q.in(32, 58)), (q, p) => rowCourt(q, p, q.int(1, 2), q.in(38, 45))];
        const ring: Maker = (q, p) => ringSite(q, p, Math.min(178, left, q.in(150, 178)), q.in(126, 164));
        return had === 0 && left > 130 && r.is(0.7) ? [ring, ...small] : r.is(0.5) ? small : small.reverse();
      });
    else if (use === USE.mobile) {
      // Its lanes keep off the main roads at its sides too.
      const back = LOTS.park.clear - (TOWN_ROADS.strip[this.classOf(f)] / 2);
      const ends = [d.a, TILE - d.b].map((v) => Math.max(0, LOTS.park.clear - v));
      this.pack(f, d, seed, (_, left, had) => (had ? [] : [1, 0.92, 0.84].map((v): Maker => (q, p) => parkSite(q, p, v * left, 0.98 * d.least(d.a, d.b), [back, ends[0]!, ends[1]!]))));
    } else if (use === USE.school) this.pack(f, d, seed, (_, _left, had) => (had ? [] : [0, 1, 2, 3].map((): Maker => (q, p) => schoolSite(q, p))));
  }
  private classOf(f: Front) {
    const { i, j } = f.room;
    return this.t.roadAt(f.side < 2, f.side === 1 ? i + 1 : i, f.side === 3 ? j + 1 : j)!;
  }
  /** Shops of the years since along the main road, on the old grid's blocks: a strip as deep as half a block; homes stand behind. */
  private oldShops(): void {
    const { p } = this;
    const ok = (k: number) => p.use[k] === USE.shops && !this.stores.has(k);
    let n = 0;
    for (const room of this.rooms.values())
      for (const side of [0, 1, 2, 3]) {
        const f = this.front(room, side);
        if (!f) continue;
        for (const { a, b, verges } of this.blocksOf(f)) {
          const d = trimmed(this.depths(f, a + verges[0], b - verges[1], LOTS.shallow + 14, ok));
          if (d.b - d.a < 24) continue;
          this.pack(f, d, mix(p.number, FOR.sites, 4, n++), shopMakers, { ways: false });
        }
      }
  }

  /** A hamlet's shop or two, each with its lot, on the corners where its main roads cross. */
  private crossing(): void {
    const { p } = this;
    const middle = p.centers.find((c) => c.main)!;
    const from = (q: { x: number; z: number }) => Math.hypot(q.x - middle.x, q.z - middle.z);
    const r = this.draw(8);
    const many = r.int(...S.hamlet.shops);
    const ends = [...this.rooms.values()].flatMap((room) =>
      [0, 1, 2, 3].flatMap((side) => {
        const f = this.front(room, side);
        if (!f) return [];
        return this.blocksOf(f).map((o) => {
          const [a, b] = [o.a + o.verges[0], o.b - o.verges[1]];
          const last = from(along(f, b)) < from(along(f, a));
          // (The highway's before the other road's; of the corners themselves none before another.)
          return { f, a, b, last, far: from(along(f, last ? b : a)) + (this.classOf(f) === "highway" ? 0 : 40) + r.in(0, 25) };
        });
      }),
    );
    const at: { x: number; z: number }[] = [];
    const make: Maker = (q, o) => cornerShop(q, o, q.in(24, 36));
    for (const { f, a, b, last, far } of ends.sort((u, v) => u.far - v.far)) {
      if (at.length === many || far > S.hamlet.reach) break;
      const site = this.shallow(make, mix(p.number, FOR.sites, 9, at.length), S.church.deep);
      const s = this.corner(f, site, last, (k) => p.use[k] === USE.homes || p.use[k] === USE.roomy, a, b);
      if (s === null || at.some((o) => Math.hypot(o.x - along(f, s).x, o.z - along(f, s).z) < S.hamlet.apart)) continue;
      this.add(f, this.place(f, s, 0, site.seed, make));
      at.push(along(f, s));
    }
  }

  /** Churches on corners of the old streets, far apart. */
  private churches(many: number): void {
    const { p } = this;
    const ok = (k: number) => p.use[k] === USE.homes || p.use[k] === USE.main || (p.type === "rural" && p.use[k] === USE.roomy);
    const make: Maker = (q, o) => churchSite(q, o);
    const r = this.draw(5);
    const at: { x: number; z: number }[] = [];
    // (Sides of blocks in an order of their own, the first of them that have room and lie well apart.)
    const fronts = this.oldFronts().map((f) => ({ f, v: r() })).sort((u, v) => u.v - v.v).map((o) => o.f);
    for (let n = 0; n < many; n++) {
      const site = this.shallow(make, mix(p.number, FOR.sites, 6, n), S.church.deep);
      let best: { f: Front; s: number; near: number } | null = null;
      for (const f of fronts) {
        const c = along(f, f.len / 2);
        const near = Math.min(S.church.apart, ...at.map((o) => Math.hypot(o.x - c.x, o.z - c.z)));
        if (best && near <= best.near) continue;
        const s = this.corner(f, site, r.is(0.5), ok);
        if (s === null) continue;
        best = { f, s, near };
        if (near === S.church.apart) break;
      }
      if (!best) continue;
      this.add(best.f, this.place(best.f, best.s, 0, site.seed, make));
      at.push(along(best.f, best.f.len / 2));
    }
  }
  /** A site of this kind no deeper than this: its seed and its size. */
  private shallow(make: Maker, seed: number, most: number): Sized {
    let best: Sized | null = null;
    for (let t = 0; t < 12; t++) {
      const own = mix(seed, t);
      const { w, d } = make(draws(own), PAPER);
      if (!best || d < best.d) best = { seed: own, w, d };
      if (best.d <= most) break;
    }
    return best!;
  }

  /** Those of the old grid's streets. */
  private oldFronts(): Front[] {
    return [...this.rooms.values()].filter((room) => this.t.ageAt(room.i, room.j) === 0).flatMap((room) => this.streetFronts(room));
  }
  /** Both sides of a tile's straight streets, block by block. */
  private streetFronts(room: TileRoom): Front[] {
    return room.graph.edges.flatMap((e) =>
      e.path.filter((q) => !q.k && q.l > 60).flatMap((q) =>
        [1, -1].map((side): Front => {
          const back = TOWN_ROADS.strip.local / 2;
          // (Seen from the street, the land is on its right or its left; the front runs from the buildings' left to their right.)
          const [ux, uz] = [side * Math.cos(q.h), side * Math.sin(q.h)];
          const s0 = side > 0 ? 0 : q.l;
          return { room, x: q.x + s0 * Math.cos(q.h) - back * uz, z: q.z + s0 * Math.sin(q.h) + back * ux, ux, uz, len: q.l, side: -1, verge: back - STREETS.half };
        }),
      ),
    );
  }
  /** Where a site has room as near as can be to one end of a front, or of the stretch of it from a to b: its place along it. */
  private corner(f: Front, site: Sized, last: boolean, ok: (k: number) => boolean, a = 0, b = f.len): number | null {
    if (site.w > b - a) return null;
    const d = this.depths(f, a, b, site.d, ok);
    for (let u = 0; u < S.corner && u + site.w <= b - a; u += 1) {
      const s = last ? b - u - site.w / 2 : a + u + site.w / 2;
      if (d.least(s - site.w / 2, s + site.w / 2) >= site.d) return s;
    }
    return null;
  }
  /** On the side of an old street as near to a place as there is room. */
  private near(make: Maker, to: { x: number; z: number }, most: number, ok: (k: number) => boolean): void {
    const far = (f: Front) => Math.hypot(along(f, f.len / 2).x - to.x, along(f, f.len / 2).z - to.z);
    const site = this.shallow(make, mix(this.p.number, FOR.sites, 7), S.church.deep);
    for (const f of this.oldFronts().filter((o) => far(o) < most).sort((u, v) => far(u) - far(v))) {
      const s = this.corner(f, site, false, ok);
      if (s !== null) return this.add(f, this.place(f, s, 0, site.seed, make));
    }
  }
}

/** A site drawn on paper: its seed and its size. */
interface Sized {
  seed: number;
  w: number;
  d: number;
}
/** Land along a main road between two streets, from curb to curb; whether one runs at each end, and how far its strip reaches in from its curb there. */
interface Block {
  a: number;
  b: number;
  ends: [boolean, boolean];
  verges: [number, number];
}
/** Free depth along a front, from a to b. */
interface Depths {
  a: number;
  b: number;
  step: number;
  of: number[];
  least(u: number, v: number): number;
}
/** Without the ends where there is next to no room. */
function trimmed(d: Depths): Depths {
  let [i, j] = [0, d.of.length - 1];
  while (i < j && d.of[i]! < S.shallow) i++;
  while (j > i && d.of[j]! < S.shallow) j--;
  return { ...d, a: d.a + i * d.step, b: d.a + j * d.step };
}
/** Where a site's ways come out on the road it faces, by their place along it. */
function outsOf(f: Front, s: Site): number[] {
  const { x, z } = inward(f);
  return s.ways.filter((v) => v.dx * x + v.dz * z < -0.9).map((v) => (v.x - f.x) * f.ux + (v.z - f.z) * f.uz);
}
/** Small shops for a front with so much room left. */
function shopMakers(r: Draws, left: number): Maker[] {
  const w = left > 130 ? r.in(56, 80) : left > 112 ? left - r.in(48, 56) : left;
  const row: Maker[] = w >= 48 ? [(q, p) => shopsSite(q, p, Math.min(112, w - (left > 112 ? 0 : q.in(0, 4))))] : [];
  const corner: Maker = (q, p) => cornerShop(q, p, q.in(24, 40));
  return r.is(0.75) ? [...row, corner, corner] : [corner, ...row];
}
