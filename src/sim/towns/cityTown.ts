/**
 * What stands on the land of a medium city that isn't for homes (Spec 24, Slice F: downtown blocks and shops along main roads). A tile at a time, from the plan and
 * the tile's own number alone: a city has hundreds, and only those the storm or the camera comes near are laid out.
 */
import { ROAD_CLASSES } from "../../config/roads";
import { CITY_LAND as C, DOWNTOWN as D, LOTS, SMALL_TOWN as S, TILE, TOWN_ROADS, TOWN_STREETS as T, USE } from "../../config/towns";
import { ballFields } from "./ballFields";
import type { BallField } from "./ballFields";
import { civicOf } from "./civic";
import type { Civic } from "./civic";
import { downtownOf } from "./downtown";
import type { OldBlock } from "./downtown";
import { draws, FOR, mix } from "./draws";
import type { Draws } from "./draws";
import type { TownPlan } from "./plan";
import { downtownBlock } from "./siteDowntown";
import { churchSite, cornerShop, fireSite, fromSite, hallSite, highSchoolSite, hospitalSite, loneSite, mallSite, officeSite, openCourt, parkSite, plazaSite, rearShed, ringSite, rowCourt, schoolSite, shopsSite, sideShed, smallFlats, storeSite, truckYard, walkUpSite, yardSite } from "./sites";
import type { Site } from "./sites";
import { along as spot, inward, Siting, PAPER, trimmed } from "./siting";
import type { Depths, Front, Maker, TileRoom } from "./siting";
import { skylineOf } from "./skyline";
import type { TilePlan } from "./tile";

/** Land whose buildings are placed here. */
const BUILT = new Set<number>([USE.shops, USE.flats, USE.mobile, USE.industry]);

export class CityTown extends Siting {
  private readonly made = new Map<number, Site[]>();
  private readonly fields = new Map<number, BallField[]>();
  /** Tiles that have any. */
  private readonly has = new Set<number>();
  /** The blocks of downtown and round it, by tile, numbered from its first corner. */
  private readonly old = new Map<number, OldBlock[]>();
  private readonly N: number;
  /** Which pieces of land have a school, the hospital and so on. */
  private readonly civic: ReadonlyMap<number, Civic>;

  constructor(p: TownPlan, t: TilePlan) {
    super(p, t);
    this.N = p.n / p.q;
    for (const k of p.cells) if (BUILT.has(p.use[k]!)) this.has.add(this.tileOf(k));
    this.civic = civicOf(p, t);
    for (const k of this.civic.keys()) this.has.add(this.tileOf(k));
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

  /** The playing fields of a tile's schools. */
  fieldsOf(i: number, j: number): readonly BallField[] {
    this.of(i, j);
    return this.fields.get(j * this.N + i) ?? [];
  }

  private lay(i: number, j: number): Site[] {
    const { p } = this;
    const room = this.bare(i, j);
    this.blocks(room, this.old.get(j * this.N + i) ?? []);
    for (const cell of this.cells(room)) {
      const [use, role] = [p.use[cell], this.civic.get(cell)];
      if (role === "mall") this.mall(room, cell);
      else if (role === "school" || role === "highSchool") this.school(room, cell, role === "school" ? schoolSite : highSchoolSite);
      else if (role && use === USE.open) this.alone(room, cell, role);
      else if (use === USE.shops) p.age[cell] ? this.shops(room, cell) : this.oldShops(room, cell);
      else if (use === USE.flats && p.age[cell]) this.courts(room, cell);
      else if (use === USE.mobile) this.park(room, cell);
      else if (use === USE.industry) this.works(room, cell);
    }
    this.walkUps(room);
    this.belt(room);
    this.churches(room);
    return room.sites;
  }
  /** Its pieces of land. */
  private cells({ i, j }: Pick<TileRoom, "i" | "j">): number[] {
    const { q, n } = this.p;
    return Array.from({ length: q * q }, (_, k) => (j * q + Math.floor(k / q)) * n + i * q + (k % q));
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
  /** The faces of a tile's old blocks: those on its main roads, from corner to corner, and both sides of its long streets. */
  private faces(room: TileRoom): { f: Front; a: number; b: number }[] {
    const long = downtownOf(this.p)!.bw > downtownOf(this.p)!.bd;
    return [
      ...[0, 1, 2, 3].flatMap((side) => {
        const f = this.front(room, side);
        return f ? this.blocksOf(f).map((o) => ({ f, a: o.a + o.verges[0], b: o.b - o.verges[1] })) : [];
      }),
      ...this.streetFronts(room).filter((f) => !f.cls && Math.abs(f.ux) > 0.5 === long).map((f) => ({ f, a: 0, b: f.len })),
    ];
  }
  /** Between downtown and the neighborhoods: along every street's long blocks and the main roads small shops and offices on lots of their own, houses between them. */
  private belt(room: TileRoom): void {
    const { p } = this;
    const down = downtownOf(p)!;
    if (!this.t.downtown!.in(room.i, room.j)) return;
    const ok = (k: number) => p.use[k] === USE.homes || p.use[k] === USE.roomy || p.use[k] === USE.downtown || p.use[k] === USE.main;
    this.faces(room).forEach((o, k) => {
      const q = spot(o.f, (o.a + o.b) / 2, 20);
      const far = down.belt(q.x, q.z);
      if (far) this.among(o, [23, 24], k, D.belt.share[far - 1]!, C.lone.deep, ok, (r, on) => loneSite(r, on));
    });
  }
  /** Apartments near a city's middle: on the old blocks set aside for them one building after another, each on a lot of its own, with the houses that are still there between them. */
  private walkUps(room: TileRoom): void {
    const { p } = this;
    if (this.t.ageAt(room.i, room.j) !== 0) return;
    const ok = (k: number) => p.use[k] === USE.flats;
    if (!this.cells(room).some(ok)) return;
    const F = C.oldFlats;
    const make: Maker = (r, on) => {
      const v = r();
      return v < F.small ? smallFlats(r, on) : v < F.small + F.court ? (r.is(0.5) ? openCourt(r, on, 1, r.in(...F.long)) : rowCourt(r, on, 1, r.in(...F.long))) : walkUpSite(r, on);
    };
    this.faces(room).forEach((o, k) => {
      const q = spot(o.f, (o.a + o.b) / 2, 20);
      if (ok(this.cell(q.x, q.z))) this.among(o, [25, 26], k, F.share, F.deep, ok, make);
    });
  }
  /** Sites along the face of a block, houses between them: how often the next lot has one is `share`. `keys`: of their random streams. */
  private among({ f, a, b }: { f: Front; a: number; b: number }, keys: readonly [number, number], k: number, share: number, most: number, ok: (k: number) => boolean, make: Maker): void {
    const { p } = this;
    const B = D.belt;
    const key = f.room.j * this.N + f.room.i;
    const r = draws(p.number, FOR.sites, keys[0], key, k);
    const d = trimmed(this.depths(f, a, b, most, ok));
    const list: { seed: number; at: number; w: number; d: number }[] = [];
    let at = d.a;
    while (at + S.least / 2 < d.b) {
      const seed = mix(p.number, FOR.sites, keys[1], key, k, list.length, Math.round(at * 10));
      const { w, d: deep } = make(draws(seed), PAPER);
      if (r.is(share) && at + w <= d.b && deep <= d.least(at, at + w)) {
        list.push({ seed, at, w, d: deep });
        at += w + B.apart;
      } else at += r.int(B.houses[0], B.houses[1]) * B.house + B.more;
    }
    // (What is left over at the end, too little for a house, goes before the last of them: it stands on the corner.)
    const last = list[list.length - 1];
    if (last && d.b - last.at - last.w < B.house + B.more && last.d <= d.least(d.b - last.w, d.b)) last.at = d.b - last.w;
    for (const o of list) this.add(f, this.place(f, o.at + o.w / 2, 0, o.seed, make));
  }
  /** A site right here, its buildings numbered. */
  private numbered(room: TileRoom, seed: number, make: Maker, at: { x: number; z: number; yaw: number }): Site {
    room.ids += Math.max(...make(draws(seed), PAPER).blocks.map((b) => b.id));
    return make(draws(seed), { ...at, id: (room.i + room.j * this.t.nx) * 1000 + 1000 - room.ids });
  }

  /** The main roads a piece of land at the corner of a tile lies on, the busier first. */
  private sides(room: TileRoom, cell: number, r: Draws): Front[] {
    const { p } = this;
    const [a, b] = [(cell % p.n) % p.q, Math.floor(cell / p.n) % p.q];
    const rank = { arterial: 0, highway: 0, collector: 1 } as Record<string, number>;
    const fronts = ([[a === 0, 0], [a === p.q - 1, 1], [b === 0, 2], [b === p.q - 1, 3]] as const)
      .flatMap(([on, side]) => {
        const f = on ? this.front(room, side) : null;
        return f ? [{ f, rank: rank[this.classOf(f)] ?? 2 }] : [];
      })
      .sort((u, v) => u.rank - v.rank);
    if (fronts.length > 1 && fronts[0]!.rank === fronts[1]!.rank && r.is(0.5)) fronts.reverse();
    return fronts.map((o) => o.f);
  }
  /** How deep a piece of land is free along one of its roads. */
  private own(f: Front, cell: number, most: number): Depths {
    const from = this.start(f, cell);
    return trimmed(this.depths(f, from + S.edge, from + this.p.c - S.edge, most, (q) => q === cell));
  }

  /** Shops: large stores along the busier of its roads, or the hospital; rows of shops, small ones and offices along the other, or among them a church or a fire station. */
  private shops(room: TileRoom, cell: number): void {
    const { p } = this;
    const role = this.civic.get(cell);
    const hospital: Maker[] = Array.from({ length: 6 }, () => (q, o) => hospitalSite(q, o));
    const roads = this.sides(room, cell, draws(p.number, FOR.sites, 21, cell));
    // (Large stores go along the road that the street behind them doesn't leave.)
    const own = (f: Front) => room.graph.nodes.some((n) => n.road && n.edges.some((e) => e.cls) && this.onSide(f, n) && this.cell(n.x + 5 * inward(f).x + f.ux, n.z + 5 * inward(f).z + f.uz) === cell);
    if (roads.length > 1 && own(roads[0]!) && !own(roads[1]!)) roads.reverse();
    roads.forEach((f, k) => {
      if (k === 1 && (role === "church" || role === "fire")) this.one(f, this.own(f, cell, C.civic.churches.deep), mix(p.number, FOR.sites, 33, cell), role === "church" ? churchSite : fireSite, true);
      const large = role === "hospital" && k === 0;
      this.pack(f, this.own(f, cell, k ? C.shallow : large ? C.civic.land : C.deep), mix(p.number, FOR.sites, 22, cell, k), (q, left, had) => (k || had ? along(q, left) : large ? hospital : stores(q, left)));
    });
    const B = C.behindShops;
    this.inner(room, cell, B.deep).forEach(({ f, d }, k) =>
      this.pack(f, d, mix(p.number, FOR.sites, 44, cell, k), (r) => {
        const v = r();
        const [office, lone, plaza]: Maker[] = [(q, o) => officeSite(q, o), (q, o) => loneSite(q, o), (q, o) => plazaSite(q, o, q.int(...C.plaza.modules))];
        return v < B.office ? [office!, lone!] : v < B.office + B.plaza ? [plaza!, office!, lone!] : [lone!];
      }, { empty: B.empty }),
    );
  }
  /** Shops on old land: the grid's streets run on through it, and each of its blocks is full: along the main roads as anywhere, then along both sides of its long streets offices and rows of
   *  shops from street to street, small ones back to back. */
  private oldShops(room: TileRoom, cell: number): void {
    const { p } = this;
    const O = C.oldShops;
    const role = this.civic.get(cell);
    const own = (k: number) => k === cell;
    const on = (o: { f: Front; a: number; b: number }) => { const m = spot(o.f, (o.a + o.b) / 2, 20); return own(this.cell(m.x, m.z)); };
    const roads = this.sides(room, cell, draws(p.number, FOR.sites, 21, cell)).flatMap((f) => this.blocksOf(f).map((o) => ({ f, a: o.a + o.verges[0], b: o.b - o.verges[1] }))).filter(on);
    const long = downtownOf(p)!.bw > downtownOf(p)!.bd;
    const streets = this.streetFronts(room).filter((f) => !f.cls && Math.abs(f.ux) > 0.5 === long).map((f) => ({ f, a: 0, b: f.len })).filter(on);
    const free = (o: (typeof roads)[number], most: number) => trimmed(this.depths(o.f, o.a, o.b, most, own));
    if (role === "church" || role === "fire") [...roads].reverse().some((o, k) => this.one(o.f, free(o, C.civic.churches.deep), mix(p.number, FOR.sites, 33, cell, k), role === "church" ? churchSite : fireSite, true));
    roads.forEach((o, k) => this.pack(o.f, free(o, C.shallow), mix(p.number, FOR.sites, 22, cell, k), (r, left) => along(r, left)));
    streets.forEach((o, k) =>
      this.pack(o.f, free(o, C.shallow), mix(p.number, FOR.sites, 45, cell, k), (r, left) => {
        const v = r();
        const [office, row, lone]: Maker[] = [(q, s) => officeSite(q, s), (q, s) => shopsSite(q, s, Math.min(left, q.in(56, 80))), (q, s) => loneSite(q, s)];
        return v < O.office ? [office!, lone!] : v < O.office + O.row && left >= 48 ? [row!, lone!] : [lone!];
      }),
    );
  }
  /** Both sides of the street of a piece of land's own (worksStreets.ts), as far as they lie on it. */
  private inner(room: TileRoom, cell: number, most: number): { f: Front; d: Depths }[] {
    return this.streetFronts(room).flatMap((f) => {
      if (!f.cls) return [];
      const [a, b] = [Math.max(0, this.start(f, cell)), Math.min(f.len, this.start(f, cell) + this.p.c)];
      const m = spot(f, (a + b) / 2, 20);
      return b - a > S.least && this.cell(m.x, m.z) === cell ? [{ f, d: trimmed(this.depths(f, a, b, most, (q) => q === cell)) }] : [];
    });
  }
  /** One site of a kind somewhere along a front, or at one of its ends, where its land is free. */
  private one(f: Front, d: Depths, seed: number, make: Maker, end = false): boolean {
    for (let t = 0; t < 2 * S.tries; t++) {
      const [own, r] = [mix(seed, t), draws(seed, t, 1)];
      const { w, d: deep, ways } = make(draws(own), PAPER);
      if (w > d.b - d.a) continue;
      const s = end ? (r.is(0.5) ? d.a + w / 2 : d.b - w / 2) : r.in(d.a + w / 2, d.b - w / 2);
      if (deep > d.least(s - w / 2, s + w / 2)) continue;
      const outs = ways.filter((v) => v.dz < -0.9).map((v) => s + v.x);
      if (f.side >= 0 && t < S.tries && f.room.outs[f.side]!.some((o) => outs.some((v) => Math.abs(o - v) < LOTS.waysApart))) continue;
      this.add(f, this.place(f, s, 0, own, make));
      return true;
    }
    return false;
  }
  /** The mall on a piece of land of its own, its front to the busier road. */
  private mall(room: TileRoom, cell: number): void {
    const { p } = this;
    const f = this.sides(room, cell, draws(p.number, FOR.sites, 34, cell))[0]!;
    const d = this.own(f, cell, p.c);
    this.one(f, d, mix(p.number, FOR.sites, 35, cell), (r, o) => mallSite(r, o, d.b - d.a, d.least(d.a, d.b)));
  }
  /** A school by the quieter of its park's roads, the rest of the park its playing fields. */
  private school(room: TileRoom, cell: number, make: Maker): void {
    const { p } = this;
    const stands = this.sides(room, cell, draws(p.number, FOR.sites, 36, cell)).reverse().some((f) => this.one(f, this.own(f, cell, C.civic.land), mix(p.number, FOR.sites, 37, cell), make));
    const school = room.sites[room.sites.length - 1];
    if (!stands || !school) return;
    const F = C.fields;
    const key = room.j * this.N + room.i;
    const free = (x: number, z: number): number => {
      let v = Math.min(room.curbs.at(x, z) - F.curb, this.t.ground!.clear(x, z) - F.apart);
      for (const s of room.sites) v = Math.min(v, fromSite(s, x, z) - F.apart / 2);
      return v;
    };
    const fields = ballFields(make === highSchoolSite ? F.high : F.other, draws(p.number, FOR.sites, 46, cell), p.x0 + (cell % p.n) * p.c, p.z0 + Math.floor(cell / p.n) * p.c, p.c, free, (x, z) => fromSite(school, x, z));
    this.fields.set(key, [...(this.fields.get(key) ?? []), ...fields]);
  }
  /** A church or a fire station on open land by a neighborhood. */
  private alone(room: TileRoom, cell: number, role: Civic): void {
    const { p } = this;
    for (const f of this.sides(room, cell, draws(p.number, FOR.sites, 38, cell)).reverse()) if (this.one(f, this.own(f, cell, C.civic.churches.deep), mix(p.number, FOR.sites, 39, cell), role === "fire" ? fireSite : churchSite)) return;
  }
  /** Churches among the houses of the old blocks, at a block's end; the town hall with the police as near downtown as there is room. */
  private churches(room: TileRoom): void {
    const { p } = this;
    const ok = (k: number) => p.use[k] === USE.homes || p.use[k] === USE.main;
    const put = (list: { f: Front; a: number; b: number }[], seed: number, make: Maker): boolean =>
      list.some((o, k) => {
        const site = this.shallow(make, mix(seed, k), S.church.deep);
        const s = this.corner(o.f, site, draws(seed, k, 1).is(0.5), ok, o.a, o.b);
        if (s !== null) this.add(o.f, this.place(o.f, s, 0, site.seed, make));
        return s !== null;
      });
    for (const cell of this.cells(room)) {
      if (this.civic.get(cell) !== "church" || p.use[cell] !== USE.homes || p.age[cell] !== 0) continue;
      const r = draws(p.number, FOR.sites, 40, cell);
      const here = this.faces(room).filter((o) => { const q = spot(o.f, (o.a + o.b) / 2, 20); return this.cell(q.x, q.z) === cell; });
      put(here.map((o) => ({ o, v: r() })).sort((u, v) => u.v - v.v).map((u) => u.o), mix(p.number, FOR.sites, 41, cell), churchSite);
    }
    // (Downtown's middle is where four tiles meet: the hall is in the one with the most land for it.)
    const { mid } = downtownOf(p)!;
    const [I, J] = [Math.round((mid.x - p.x0) / TILE), Math.round((mid.z - p.z0) / TILE)];
    const four = [0, 1, 2, 3].map((q) => ({ i: I - (q % 2), j: J - (q >> 1), v: mix(p.number, FOR.sites, 42, q) / 2 ** 32 }));
    const most = four.map((o) => ({ ...o, v: o.v + this.cells(o).filter(ok).length })).sort((u, v) => v.v - u.v)[0]!;
    if (most.i !== room.i || most.j !== room.j) return;
    const far = (o: { f: Front; a: number; b: number }) => { const m = spot(o.f, (o.a + o.b) / 2); return Math.hypot(m.x - mid.x, m.z - mid.z); };
    put(this.faces(room).sort((u, v) => far(u) - far(v)), mix(p.number, FOR.sites, 43), hallSite);
  }
  /** Newer apartments: courts along both of its roads, each with its own way out. */
  private courts(room: TileRoom, cell: number): void {
    const { p } = this;
    const { ring, ringDeep, least } = C.courts;
    this.sides(room, cell, draws(p.number, FOR.sites, 27, cell)).forEach((f, k) => {
      const d = this.own(f, cell, ringDeep[1] + 1);
      this.pack(f, d, mix(p.number, FOR.sites, 28, cell, k), (r, left) => {
        const w = Math.min(left, r.in(...ring));
        const large: Maker[] = w >= least ? [(q, o) => ringSite(q, o, w, q.in(...ringDeep)), (q, o) => ringSite(q, o, w, ringDeep[0])] : [];
        const small: Maker[] = [(q, o) => openCourt(q, o, q.int(1, 3), q.in(36, 58)), (q, o) => rowCourt(q, o, q.int(1, 2), q.in(38, 45))];
        return [...large, ...(r.is(0.5) ? small : small.reverse())];
      });
    });
  }
  /** Works: large sheds along the busier of its roads and along the street in from the other (worksStreets.ts), small ones and trucks' yards between them, some lots still empty. */
  private works(room: TileRoom, cell: number): void {
    const { p } = this;
    const W = C.works;
    const kinds = (sheds: number) => (r: Draws): Maker[] => {
      const large: Maker[] = [(q, o) => sideShed(q, o, q.in(60, 108), q.in(42, 66)), (q, o) => rearShed(q, o, q.in(66, 108), q.in(42, 60))];
      const [yard, trucks]: [Maker, Maker] = [(q, o) => yardSite(q, o), (q, o) => truckYard(q, o)];
      if (r.is(0.5)) large.reverse();
      const v = r();
      return v < sheds ? [...large, yard] : v < sheds + W.trucks ? [trucks, yard] : [yard];
    };
    const roads = this.sides(room, cell, draws(p.number, FOR.sites, 31, cell));
    const fill = (list: { f: Front; d: Depths; sheds: number }[], first: number) =>
      list.forEach(({ f, d, sheds }, k) => this.pack(f, d, mix(p.number, FOR.sites, 32, cell, first + k), kinds(sheds), { empty: W.empty }));
    // (Along its road the lots go in first, then on both sides of the street; along the road the street leaves, what is left.)
    fill(roads.slice(0, 1).map((f) => ({ f, d: this.own(f, cell, W.deep), sheds: W.sheds[0] })), 0);
    fill(this.inner(room, cell, W.deep).map((o) => ({ ...o, sheds: W.sheds[1] })), 1);
    fill(roads.slice(1).map((f) => ({ f, d: this.own(f, cell, W.deep), sheds: 0 })), 3);
  }
  /** A mobile home park along the quieter of its roads. */
  private park(room: TileRoom, cell: number): void {
    const { p } = this;
    const f = this.sides(room, cell, draws(p.number, FOR.sites, 29, cell)).pop();
    if (!f) return;
    const d = this.own(f, cell, C.park.deep[1]);
    // (Its lanes keep off the main roads at its sides too.)
    const back = LOTS.park.clear - TOWN_ROADS.strip[this.classOf(f)] / 2;
    const ends = [d.a, TILE - d.b].map((v) => Math.max(0, LOTS.park.clear - v));
    this.pack(f, d, mix(p.number, FOR.sites, 30, cell), (r, left, had) => {
      if (had) return [];
      const deep = r.in(...C.park.deep);
      return [1, 0.92, 0.84, 0.7, 0.5].map((v): Maker => (q, o) => parkSite(q, o, v * left, 0.98 * d.least(d.a, d.b), [back, ends[0]!, ends[1]!], deep));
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
