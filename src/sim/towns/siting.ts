/**
 * How sites are given their places on a tile (Spec 24, Slices D and F): the lines buildings face, how deep the land behind them is free, and sites side by side
 * along one, each whole on free land. What goes where is the small town's (smallTown.ts) and the city's (cityTown.ts).
 */
import { ROAD_CLASSES } from "../../config/roads";
import type { RoadClassId } from "../../config/roads";
import { STREETS } from "../../config/terrain";
import { LOTS, SMALL_TOWN as S, TILE, TOWN_ROADS } from "../../config/towns";
import { pathAt } from "../../core/terrain/paths";
import type { Draws } from "./draws";
import { draws, mix } from "./draws";
import type { TownPlan } from "./plan";
import { fromSite } from "./sites";
import type { Place, Site } from "./sites";
import { roomOf } from "./tile";
import type { Room, TilePlan } from "./tile";

/** One kind of site with its sizes, for a place it is given. */
export type Maker = (r: Draws, p: Place) => Site;
export const PAPER: Place = { x: 0, z: 0, yaw: 0, id: 1 };

/** A line that buildings face, their land behind it: where it begins, the way it runs (their left to their right), the way in from it, and how long it is. */
export interface Front {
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
  /** What street it is, where it isn't a neighborhood's. */
  cls?: RoadClassId;
}
export interface TileRoom extends Room {
  i: number;
  j: number;
  sites: Site[];
  /** How many numbers its buildings have taken. */
  ids: number;
  /** Ways out on each main road, by their place along it. */
  outs: number[][];
}
export const inward = (f: Front) => ({ x: -f.uz, z: f.ux });
export const along = (f: Front, s: number, back = 0) => ({ x: f.x + s * f.ux - back * f.uz, z: f.z + s * f.uz + back * f.ux });

export class Siting {
  constructor(
    protected readonly p: TownPlan,
    protected readonly t: TilePlan,
  ) {}

  /** A tile with nothing on it yet. */
  protected bare(i: number, j: number): TileRoom {
    return { ...roomOf(this.t, i, j), i, j, sites: [], ids: 0, outs: [[], [], [], []] };
  }

  /** The main road on a tile's west, east, north or south side as a front, at the edge of its strip; null where there is none. */
  protected front(room: TileRoom, side: number): Front | null {
    const [alongZ, a, b] = ([[true, room.i, room.j], [true, room.i + 1, room.j], [false, room.i, room.j], [false, room.i, room.j + 1]] as const)[side]!;
    const cls = this.t.roadAt(alongZ, a, b);
    if (!cls) return null;
    const back = TOWN_ROADS.strip[cls] / 2;
    const [ux, uz] = ([[0, -1], [0, 1], [1, 0], [-1, 0]] as const)[side]!;
    const [x, z] = [room.x + (side === 1 || side === 3 ? TILE : 0) + (side === 0 ? back : side === 1 ? -back : 0), room.z + (side === 0 || side === 3 ? TILE : 0) + (side === 2 ? back : side === 3 ? -back : 0)];
    return { room, x, z, ux, uz, len: TILE, side, verge: back - ROAD_CLASSES[cls].half };
  }

  protected cell(x: number, z: number): number {
    const { p } = this;
    return Math.floor((z - p.z0) / p.c) * p.n + Math.floor((x - p.x0) / p.c);
  }

  /** How far back from a front the land is free at `s` m along it, at most `most` m. `ok`: whether a piece of land may be used. */
  protected deep(f: Front, s: number, most: number, ok: (k: number) => boolean): number {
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
  protected depths(f: Front, a: number, b: number, most: number, ok: (k: number) => boolean): Depths {
    const n = Math.max(1, Math.round((b - a) / S.step));
    const of = Array.from({ length: n + 1 }, (_, k) => this.deep(f, a + ((b - a) * k) / n, most, ok));
    const step = (b - a) / n;
    return { a, b, step, of, least: (u, v) => Math.min(...of.slice(Math.max(0, Math.floor((u - a) / step + 1e-6)), Math.min(n, Math.ceil((v - a) / step - 1e-6)) + 1)) };
  }

  /** Stands a site with its middle `s` m along a front, `out` m before its line. */
  protected place(f: Front, s: number, out: number, seed: number, make: Maker): Site {
    const { room } = f;
    const { x: ix, z: iz } = inward(f);
    const ids = Math.max(...make(draws(seed), PAPER).blocks.map((b) => b.id));
    room.ids += ids;
    return make(draws(seed), { ...along(f, s, -out), yaw: Math.atan2(ix, iz), id: (room.i + room.j * this.t.nx) * 1000 + 1000 - room.ids });
  }
  protected add(f: Front, site: Site): void {
    f.room.sites.push(site);
    if (f.side >= 0) f.room.outs[f.side]!.push(...outsOf(f, site));
  }

  /**
   * Sites side by side along a front from a to b, each whole on free land, as many as fit. `next`: what may come next, the most wanted first, given the room left
   * and what stands there already. Of several tries the one that fills the front best with ways out far enough apart; what is left over goes between them. `empty`: the share
   * of them left out again.
   */
  protected pack(f: Front, d: Depths, seed: number, next: (r: Draws, left: number, had: number) => Maker[], { ways = true, tries = S.tries, empty = 0 }: { ways?: boolean; tries?: number; empty?: number } = {}): number {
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
    // (Some of the lots still to be sold.)
    const built = best.filter((o) => !empty || draws(o.seed, 1)() >= empty);
    for (const o of built) this.add(f, this.place(f, o.s, 0, o.seed, o.make));
    return built.length;
  }

  /** The blocks along a tile's side: from curb to curb between the streets that come out there, and whether a street runs at each end. */
  protected blocksOf(f: Front): Block[] {
    const { room } = f;
    // (A street into land for works parts no old block.)
    const cuts = room.graph.nodes.filter((n) => n.road && !n.edges.some((e) => e.cls) && this.onSide(f, n)).map((n) => ({ s: (n.x - f.x) * f.ux + (n.z - f.z) * f.uz, half: STREETS.half as number, verge: S.verge as number }));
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
  protected onSide(f: Front, n: { x: number; z: number }): boolean {
    const { x, z } = f.room;
    return Math.abs([n.x - x, n.x - x - TILE, n.z - z, n.z - z - TILE][f.side]!) < 0.1;
  }

  protected classOf(f: Front) {
    const { i, j } = f.room;
    return this.t.roadAt(f.side < 2, f.side === 1 ? i + 1 : i, f.side === 3 ? j + 1 : j)!;
  }
  /** A site of this kind no deeper than this: its seed and its size. */
  protected shallow(make: Maker, seed: number, most: number): Sized {
    let best: Sized | null = null;
    for (let t = 0; t < 12; t++) {
      const own = mix(seed, t);
      const { w, d } = make(draws(own), PAPER);
      if (!best || d < best.d) best = { seed: own, w, d };
      if (best.d <= most) break;
    }
    return best!;
  }

  /** Both sides of a tile's straight streets, block by block. */
  protected streetFronts(room: TileRoom): Front[] {
    const wide = this.t.downtown?.in(room.i, room.j) ? this.t.downtown.at : null;
    return room.graph.edges.flatMap((e) => {
      const back = (e.cls ? ROAD_CLASSES[e.cls].half : wide?.(pathAt(e.path, e.len / 2)) ? ROAD_CLASSES.main.half : STREETS.half) + S.verge;
      return e.path.filter((q) => !q.k && q.l > 60).flatMap((q) =>
        [1, -1].map((side): Front => {
          // (Seen from the street, the land is on its right or its left; the front runs from the buildings' left to their right.)
          const [ux, uz] = [side * Math.cos(q.h), side * Math.sin(q.h)];
          const s0 = side > 0 ? 0 : q.l;
          return { room, x: q.x + s0 * Math.cos(q.h) - back * uz, z: q.z + s0 * Math.sin(q.h) + back * ux, ux, uz, len: q.l, side: -1, verge: S.verge, ...(e.cls && { cls: e.cls }) };
        }),
      );
    });
  }
  /** Where a site has room as near as can be to one end of a front, or of the stretch of it from a to b: its place along it. */
  protected corner(f: Front, site: Sized, last: boolean, ok: (k: number) => boolean, a = 0, b = f.len): number | null {
    if (site.w > b - a) return null;
    const d = this.depths(f, a, b, site.d, ok);
    for (let u = 0; u < S.corner && u + site.w <= b - a; u += 1) {
      const s = last ? b - u - site.w / 2 : a + u + site.w / 2;
      if (d.least(s - site.w / 2, s + site.w / 2) >= site.d) return s;
    }
    return null;
  }
}

/** A site drawn on paper: its seed and its size. */
export interface Sized {
  seed: number;
  w: number;
  d: number;
}
/** Land along a main road between two streets, from curb to curb; whether one runs at each end, and how far its strip reaches in from its curb there. */
export interface Block {
  a: number;
  b: number;
  ends: [boolean, boolean];
  verges: [number, number];
}
/** Free depth along a front, from a to b. */
export interface Depths {
  a: number;
  b: number;
  step: number;
  of: number[];
  least(u: number, v: number): number;
}
/** Without the ends where there is next to no room. */
export function trimmed(d: Depths): Depths {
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
