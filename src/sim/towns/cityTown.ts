/**
 * What stands on the land of a medium city that isn't for homes (Spec 24, Slice F: downtown blocks and shops along main roads). A tile at a time, from the plan and
 * the tile's own number alone: a city has hundreds, and only those the storm or the camera comes near are laid out.
 */
import { ROAD_CLASSES } from "../../config/roads";
import { CITY_SHOPS as C, DOWNTOWN as D, SMALL_TOWN as S, TILE, TOWN_STREETS as T, USE } from "../../config/towns";
import { downtownOf } from "./downtown";
import type { OldBlock } from "./downtown";
import { draws, FOR, mix } from "./draws";
import type { Draws } from "./draws";
import type { TownPlan } from "./plan";
import { downtownBlock } from "./siteDowntown";
import { cornerShop, loneSite, officeSite, plazaSite, shopsSite, storeSite } from "./sites";
import type { Site } from "./sites";
import { along as spot, Siting, PAPER, trimmed } from "./siting";
import type { Front, Maker, TileRoom } from "./siting";
import { skylineOf } from "./skyline";
import type { TilePlan } from "./tile";

export class CityTown extends Siting {
  private readonly made = new Map<number, Site[]>();
  /** Tiles that have any. */
  private readonly has = new Set<number>();
  /** The blocks of downtown and round it, by tile, numbered from its first corner. */
  private readonly old = new Map<number, OldBlock[]>();
  private readonly N: number;

  constructor(p: TownPlan, t: TilePlan) {
    super(p, t);
    this.N = p.n / p.q;
    for (const k of p.cells) if (p.use[k] === USE.shops) this.has.add(this.tileOf(k));
    const down = downtownOf(p)!;
    const [nu, nv] = [Math.round(TILE / down.bw), Math.round(TILE / down.bd)];
    const [I, J] = [Math.round((down.mid.x - p.x0) / TILE), Math.round((down.mid.z - p.z0) / TILE)];
    for (const b of down.blocks) {
      const [i, j] = [I + Math.floor(b.u / nu), J + Math.floor(b.v / nv)];
      const key = j * this.N + i;
      this.has.add(key);
      this.old.set(key, [...(this.old.get(key) ?? []), { ...b, u: b.u - (i - I) * nu, v: b.v - (j - J) * nv }]);
    }
  }
  private tileOf(k: number): number {
    const { p, N } = this;
    return Math.floor(Math.floor(k / p.n) / p.q) * N + Math.floor((k % p.n) / p.q);
  }

  /** The sites of a tile. */
  of(i: number, j: number): Site[] {
    const key = j * this.N + i;
    if (!this.has.has(key)) return [];
    let sites = this.made.get(key);
    if (!sites) this.made.set(key, (sites = this.lay(i, j)));
    return sites;
  }

  private lay(i: number, j: number): Site[] {
    const { p } = this;
    const room = this.bare(i, j);
    this.blocks(room, this.old.get(j * this.N + i) ?? []);
    for (let k = 0; k < p.q * p.q; k++) {
      const cell = (j * p.q + Math.floor(k / p.q)) * p.n + i * p.q + (k % p.q);
      if (p.use[cell] === USE.shops) this.shops(room, cell);
    }
    this.belt(room);
    return room.sites;
  }

  /** Downtown's blocks on a tile, and the old ones round it. */
  private blocks(room: TileRoom, list: readonly OldBlock[]): void {
    if (!list.length) return;
    const { p } = this;
    const { bw, bd, mid } = downtownOf(p)!;
    const key = room.j * this.N + room.i;
    const towers = skylineOf(p).filter((h) => this.tileOf(h.cell) === key);
    /** Half the width of the street or road on the line `n` blocks from the tile's first corner, and whether it is a main road. */
    const line = (alongZ: boolean, n: number, step: number): { half: number; main: boolean } => {
      const last = Math.round(TILE / step);
      if (n > 0 && n < last) return { half: ROAD_CLASSES.main.half, main: false };
      const cls = alongZ ? this.t.roadAt(true, room.i + (n ? 1 : 0), room.j) : this.t.roadAt(false, room.i, room.j + (n ? 1 : 0));
      return { half: cls ? ROAD_CLASSES[cls].half : 0, main: true };
    };
    for (const { u, v, out } of list) {
      const [west, east, north, south] = [line(true, u, bw), line(true, u + 1, bw), line(false, v, bd), line(false, v + 1, bd)];
      // (From curb to curb.)
      const [x0, x1, z0, z1] = [room.x + u * bw + west.half, room.x + (u + 1) * bw - east.half, room.z + v * bd + north.half, room.z + (v + 1) * bd - south.half];
      const tower = towers.find((h) => h.block[0] === u && h.block[1] === v);
      const turned = z1 - z0 > x1 - x0;
      const plan = {
        w: turned ? z1 - z0 : x1 - x0,
        d: turned ? x1 - x0 : z1 - z0,
        out,
        lots: Math.hypot((x0 + x1) / 2 - mid.x, (z0 + z1) / 2 - mid.z) > D.gap.from,
        // (Its front is the north side, or turned the west side: the sides from there on, clockwise as its X runs.)
        curbs: (turned ? [west, north, east, south] : [north, east, south, west]).map((q) => !q.main) as [boolean, boolean, boolean, boolean],
        tower: tower && (turned
          ? { x0: (z0 + z1) / 2 - tower.z - tower.d / 2, x1: (z0 + z1) / 2 - tower.z + tower.d / 2, z0: tower.x - tower.w / 2 - x0, z1: tower.x + tower.w / 2 - x0, stories: tower.stories }
          : { x0: tower.x - tower.w / 2 - (x0 + x1) / 2, x1: tower.x + tower.w / 2 - (x0 + x1) / 2, z0: tower.z - tower.d / 2 - z0, z1: tower.z + tower.d / 2 - z0, stories: tower.stories }),
      };
      const make: Maker = (q, o) => downtownBlock(q, o, plan);
      room.sites.push(this.numbered(room, mix(p.number, FOR.sites, 20, key, u, v), make, turned ? { x: x0, z: (z0 + z1) / 2, yaw: Math.PI / 2 } : { x: (x0 + x1) / 2, z: z0, yaw: 0 }));
    }
  }
  /** Between downtown and the neighborhoods: along every street's long blocks and the main roads small shops and offices on lots of their own, houses between them. */
  private belt(room: TileRoom): void {
    const { p } = this;
    const down = downtownOf(p)!;
    if (!this.t.downtown!.in(room.i, room.j)) return;
    const long = down.bw > down.bd;
    const ok = (k: number) => p.use[k] === USE.homes || p.use[k] === USE.roomy || p.use[k] === USE.downtown || p.use[k] === USE.main;
    const faces = [
      ...[0, 1, 2, 3].flatMap((side) => {
        const f = this.front(room, side);
        return f ? this.blocksOf(f).map((o) => ({ f, a: o.a + o.verges[0], b: o.b - o.verges[1] })) : [];
      }),
      ...this.streetFronts(room).filter((f) => Math.abs(f.ux) > 0.5 === long).map((f) => ({ f, a: 0, b: f.len })),
    ];
    const B = D.belt;
    const key = room.j * this.N + room.i;
    faces.forEach(({ f, a, b }, k) => {
      const q = spot(f, (a + b) / 2, 20);
      const far = down.belt(q.x, q.z);
      if (!far) return;
      const r = draws(p.number, FOR.sites, 23, key, k);
      const d = trimmed(this.depths(f, a, b, C.lone.deep, ok));
      const make: Maker = (o, on) => loneSite(o, on);
      const list: { seed: number; at: number; w: number; d: number }[] = [];
      let at = d.a;
      while (at + S.least / 2 < d.b) {
        const seed = mix(p.number, FOR.sites, 24, key, k, list.length, Math.round(at * 10));
        const { w, d: deep } = make(draws(seed), PAPER);
        if (r.is(B.share[far - 1]!) && at + w <= d.b && deep <= d.least(at, at + w)) {
          list.push({ seed, at, w, d: deep });
          at += w + B.apart;
        } else at += r.int(B.houses[0], B.houses[1]) * B.house + B.more;
      }
      // (What is left over at the end, too little for a house, goes before the last of them: it stands on the corner.)
      const last = list[list.length - 1];
      if (last && d.b - last.at - last.w < B.house + B.more && last.d <= d.least(d.b - last.w, d.b)) last.at = d.b - last.w;
      for (const o of list) this.add(f, this.place(f, o.at + o.w / 2, 0, o.seed, make));
    });
  }
  /** A site right here, its buildings numbered. */
  private numbered(room: TileRoom, seed: number, make: Maker, at: { x: number; z: number; yaw: number }): Site {
    room.ids += Math.max(...make(draws(seed), PAPER).blocks.map((b) => b.id));
    return make(draws(seed), { ...at, id: (room.i + room.j * this.t.nx) * 1000 + 1000 - room.ids });
  }

  /** Shops on a piece of land at the corner of a tile: large stores along the busier of its roads, rows of shops, small ones and offices along the other. */
  private shops(room: TileRoom, cell: number): void {
    const { p } = this;
    const [a, b] = [(cell % p.n) % p.q, Math.floor(cell / p.n) % p.q];
    const rank = { arterial: 0, highway: 0, collector: 1 } as Record<string, number>;
    const fronts = ([[a === 0, 0], [a === p.q - 1, 1], [b === 0, 2], [b === p.q - 1, 3]] as const)
      .flatMap(([on, side]) => {
        const f = on ? this.front(room, side) : null;
        return f ? [{ f, rank: rank[this.classOf(f)] ?? 2 }] : [];
      })
      .sort((u, v) => u.rank - v.rank);
    const r = draws(p.number, FOR.sites, 21, cell);
    if (fronts.length > 1 && fronts[0]!.rank === fronts[1]!.rank && r.is(0.5)) fronts.reverse();
    fronts.forEach(({ f }, k) => {
      const from = this.start(f, cell);
      const d = trimmed(this.depths(f, from + S.edge, from + p.c - S.edge, k ? C.shallow : C.deep, (q) => q === cell));
      this.pack(f, d, mix(p.number, FOR.sites, 22, cell, k), (q, left, had) => (k === 0 && had === 0 ? stores(q, left) : along(q, left)));
    });
  }
  /** Where a piece of land begins along a front (m). */
  private start(f: Front, cell: number): number {
    const { p } = this;
    const [x, z] = [p.x0 + (cell % p.n) * p.c, p.z0 + Math.floor(cell / p.n) * p.c];
    return Math.min((x - f.x) * f.ux + (z - f.z) * f.uz, (x + p.c - f.x) * f.ux + (z + p.c - f.z) * f.uz);
  }
}

/** A large store with as many rows as the land has room for; the smaller ones next. */
const stores = (r: Draws, left: number): Maker[] => (left > 150 && r.is(0.7) ? [7, 6, 5] : [6, 5]).map((m): Maker => (q, p) => storeSite(q, p, m));
/** What stands along a main road beside those: anything, the wider ones only where there is room. */
function along(r: Draws, left: number): Maker[] {
  const plaza: Maker = (q, p) => plazaSite(q, p, q.int(...C.plaza.modules));
  const row: Maker = (q, p) => shopsSite(q, p, Math.min(112, left, q.in(56, 90)));
  const corner: Maker = (q, p) => cornerShop(q, p, q.in(26, 42));
  const office: Maker = (q, p) => officeSite(q, p);
  const v = r();
  const first = v < 0.3 ? [plaza, office] : v < 0.5 ? [row, office] : v < 0.75 ? [office, corner] : [corner, office];
  return left >= 48 ? [...first, corner] : [corner];
}
