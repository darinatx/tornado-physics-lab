/**
 * Homes along a tile's streets (Spec 24, Slice B): each as soon as it has room, facing its street at any angle, and the lot round it.
 */
import { ROADS } from "../../config/roads";
import { STREETS } from "../../config/terrain";
import { TOWN_LOTS as L } from "../../config/towns";
import type { Age } from "../../config/towns";
import type { HouseSpec } from "../../core/damage/types";
import { awayFrom, pathAt, pathBox, seen } from "../../core/terrain/paths";
import type { Path, Seen } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import { randomHouseSpec, twoStorySpec } from "../city";
import type { Draws } from "./draws";
import { fromSite } from "./sites";
import type { Site } from "./sites";

/** A road or street and half the width one has to keep off it (m). */
export interface Paved {
  path: Path;
  half: number;
}

interface Curb extends Seen {
  half: number;
}
/** How far a point is from the nearest curb: exact up to `REACH` m, more beyond. */
export class CurbIndex {
  private readonly n: number;
  private readonly lists: Curb[][];
  constructor(private readonly x0: number, private readonly z0: number, size: number, roads: readonly Paved[], discs: readonly (Point & { r: number })[]) {
    this.n = Math.ceil((size + 2 * CurbIndex.PAD) / CurbIndex.CELL);
    this.lists = Array.from({ length: this.n * this.n }, () => []);
    for (const { path, half } of roads) for (const p of path) this.add(p, half);
    for (const d of discs) this.add({ x: d.x, z: d.z, h: 0, k: 0, l: 0 }, d.r);
  }
  static readonly CELL = 40;
  static readonly PAD = 40;
  static readonly REACH = 24;
  private add(p: Path[number], half: number): void {
    const o: Curb = { ...seen(p), half };
    const b = pathBox([p]);
    const { CELL, PAD, REACH } = CurbIndex;
    const to = (v: number, from: number) => Math.min(this.n - 1, Math.max(0, Math.floor((v - from + PAD) / CELL)));
    const r = half + REACH;
    const near = r + CELL * Math.SQRT1_2;
    for (let j = to(b.z0 - r, this.z0); j <= to(b.z1 + r, this.z0); j++)
      for (let i = to(b.x0 - r, this.x0); i <= to(b.x1 + r, this.x0); i++) {
        const [cx, cz] = [this.x0 - PAD + (i + 0.5) * CELL, this.z0 - PAD + (j + 0.5) * CELL];
        if (awayFrom(o, cx, cz, near) <= near) this.lists[i + j * this.n]!.push(o);
      }
  }
  /** Distance to the nearest curb (m, negative on a street). */
  at(x: number, z: number): number {
    const { CELL, PAD, REACH } = CurbIndex;
    const [i, j] = [Math.floor((x - this.x0 + PAD) / CELL), Math.floor((z - this.z0 + PAD) / CELL)];
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return REACH;
    let d = REACH;
    const l = this.lists[i + j * this.n]!;
    for (let k = 0; k < l.length; k++) {
      const { half } = l[k]!;
      d = Math.min(d, awayFrom(l[k]!, x, z, d + half) - half);
    }
    return d;
  }
}
/** A rectangle at any angle: its middle, the way of its width (cosine and sine of its yaw), half its width and depth. */
export interface Slab {
  x: number;
  z: number;
  c: number;
  s: number;
  w: number;
  d: number;
}
/** The part of a house's own frame from x0 to x1 and z0 to z1. */
export const slab = (b: Pick<HouseSpec, "x" | "z" | "yaw">, x0: number, x1: number, z0: number, z1: number): Slab => {
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  return { x: b.x + mx * c + mz * s, z: b.z - mx * s + mz * c, c, s, w: (x1 - x0) / 2, d: (z1 - z0) / 2 };
};
/** Whether two of them keep `gap` m apart along one of their sides' directions. */
export const parted = (a: Slab, b: Slab, gap: number): boolean => between(a, b) >= gap;
/** The most room there is between two of them along one of their sides' directions (m, negative: they overlap by that much). */
function between(a: Slab, b: Slab): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const c = Math.abs(a.c * b.c + a.s * b.s);
  const s = Math.abs(a.s * b.c - a.c * b.s);
  return Math.max(
    Math.abs(dx * a.c - dz * a.s) - (a.w + b.w * c + b.d * s),
    Math.abs(dx * a.s + dz * a.c) - (a.d + b.w * s + b.d * c),
    Math.abs(dx * b.c - dz * b.s) - (b.w + a.w * c + a.d * s),
    Math.abs(dx * b.s + dz * b.c) - (b.d + a.w * s + a.d * c),
  );
}

/** Whether the circles round two of them don't meet: then they are parted, and it is told in a moment. */
function apart(a: Slab, b: Slab): boolean {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const r = a.w + a.d + b.w + b.d;
  return dx * dx + dz * dz >= r * r;
}

/** Things by place, for whoever asks what is near. */
export class Places<T extends Point> {
  private readonly cells = new Map<number, T[]>();
  constructor(private readonly cell: number) {}
  add(o: T): void {
    const k = Math.floor(o.x / this.cell) * 1048576 + Math.floor(o.z / this.cell);
    const l = this.cells.get(k);
    if (l) l.push(o);
    else this.cells.set(k, [o]);
  }
  /** Whether all within `r` m pass. */
  every(x: number, z: number, r: number, ok: (o: T) => boolean): boolean {
    const c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const l = this.cells.get(i * 1048576 + j);
        if (l) for (let k = 0; k < l.length; k++) if (!ok(l[k]!)) return false;
      }
    return true;
  }
}

/** A home: its house, and where it stands along which street (m along, on its right 1 or left −1); round a turning circle 0. */
export interface Home extends Point {
  spec: HouseSpec;
  street: number;
  s: number;
  side: 1 | -1 | 0;
  /** What it keeps for itself: the walls with a yard behind and room at the sides. */
  own: Slab;
  /** Its drive from the wall to the curb, and its walk. */
  strips: Slab[];
}
/** Where a home's drive leaves its front wall (m from the wall's middle) and half its width; where its front door is, and whether the walk
 *  from there runs straight to the street or to the drive. */
export interface Front {
  u: number;
  half: number;
  door: number;
  straight: boolean;
}
export interface HomeStreet {
  path: Path;
  len: number;
  meets: readonly number[];
  /** A main road that homes face from this tile's side: that side, and how far from its middle a home's is (m). */
  main?: { side: 1 | -1; setback: number; half: number };
}

const OUT = L.setback - STREETS.half;

/** Where homes may stand on a town's plan. */
export interface Ground {
  /** Clear ground between two homes here: least and most (m); null: none stands here. */
  gap(x: number, z: number): readonly [number, number] | null;
  /** How far from what highways keep clear (m, negative on it). */
  clear(x: number, z: number): number;
}

/** The homes of a tile. `ground`: the plan's land, where there is one; `sites`: the land of its other buildings, which homes, their lots, drives and walks keep off. */
export function homesOf(streets: readonly HomeStreet[], circles: readonly (Point & { h: number })[], curbs: CurbIndex, age: Age, r: Draws, id0: number, frontOf: (b: HouseSpec) => Front, ground?: Ground, sites: readonly Site[] = []): Home[] {
  const out: Home[] = [];
  const placed = new Places<Home>(40);
  const lands = sites.map((s) => ({ s, land: slab({ x: s.x, z: s.z, yaw: s.yaw }, -s.w / 2, s.w / 2, 0, s.d) }));
  // (Every home has a garage: the user's decision, Spec 24.)
  const draw = (): HouseSpec => {
    const one = { ...randomHouseSpec(id0 + out.length, r), hasGarage: true };
    return r.is(L.twoStory[age]!) ? twoStorySpec(one, r) : one;
  };
  const stand = (b: HouseSpec, x: number, z: number, toX: number, toZ: number): HouseSpec => ({ ...b, x, z, yaw: b.yaw + Math.atan2(-toX, -toZ) });
  let [drawn, front]: [number, Front] = [-1, { u: 0, half: 0, door: 0, straight: false }];
  /** How far it would at least have to move to have room, where it hasn't (m). */
  let miss = 0;
  const put = (b: HouseSpec, street: number, s: number, side: Home["side"], out_ = OUT): boolean => {
    miss = 0;
    if (ground && !ground.gap(b.x, b.z)) return false;
    const [w, d] = [b.width / 2, b.depth / 2];
    const [c, n] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    // Its corners, front ones first, clear of every curb.
    for (const [u, v, least] of [[-w, -d, L.frontCurb], [w, -d, L.frontCurb], [-w, d, L.sideCurb], [0, d, L.sideCurb], [w, d, L.sideCurb], [-w, 0, L.sideCurb], [w, 0, L.sideCurb]] as const) {
      const [x, z] = [b.x + u * c + v * n, b.z - u * n + v * c];
      miss = Math.max(least - curbs.at(x, z), ground ? L.apart - ground.clear(x, z) : 0);
      if (miss > 0) return false;
    }
    const own = slab(b, -w - L.apart / 2, w + L.apart / 2, -d - L.apart / 2, d + L.yard);
    if (!placed.every(b.x, b.z, 46, (o) => apart(own, o.own) || (miss = -between(own, o.own)) <= 0)) return false;
    // Drives and walks cross no home and no other drive or walk: only where the two don't stand side by side.
    if (drawn !== b.width) [drawn, front] = [b.width, frontOf(b)];
    // (Round a circle the curb falls away to the sides.)
    const far = -out_ - (side ? 1 : 4);
    const strips = [slab(b, front.u - front.half, front.u + front.half, far, -d), slab(b, front.u, front.door + STREETS.walkHalf, front.straight ? far : -d - ROADS.walkBed - 2 * STREETS.walkHalf, -d)];
    for (const { s, land } of lands) {
      if (!parted(own, land, L.fromSite) || !strips.every((p) => parted(p, land, L.fromSite))) return false;
      // (Nor on a way in, between its lot and the road.)
      for (const v of s.ways) if (!parted(own, wayOf(v), 0) || !strips.every((p) => parted(p, wayOf(v), 1))) return false;
    }
    const past = (o: Home) => Math.abs(o.own.c * own.c + o.own.s * own.s) > 0.995 || (strips.every((p) => parted(p, o.own, 0) && o.strips.every((q) => parted(p, q, L.driveApart))) && o.strips.every((q) => parted(q, own, 0)));
    if (!placed.every(b.x, b.z, 46, past)) return false;
    const h: Home = { x: b.x, z: b.z, spec: b, street, s, side, own, strips };
    out.push(h);
    placed.add(h);
    return true;
  };
  for (const e of circles) {
    const far = ROADS.circle + OUT;
    const at = (b: HouseSpec, a: number) => stand(b, e.x + far * Math.cos(e.h + a), e.z + far * Math.sin(e.h + a), -Math.cos(e.h + a), -Math.sin(e.h + a));
    put(at(draw(), r.in(-0.08, 0.08)), -1, 0, 0);
    for (const side of [1, -1]) {
      let b = draw();
      for (let a = 0.7; a < 2.3; a += 0.03) if (put(at(b, side * a), -1, 0, 0)) [b, a] = [draw(), a + 0.55];
    }
  }
  // The streets with the longest blocks first: the short sides of a block get what is left.
  const block = (s: HomeStreet) => s.len / (s.meets.length + 1);
  const order = streets.map((_, i) => i).sort((a, b) => block(streets[b]!) - block(streets[a]!) || a - b);
  for (const i of order) {
    const { path, len, main } = streets[i]!;
    const setback = main?.setback ?? L.setback;
    // (How much faster than along its street a home may move past another where the street bends.)
    const faster = 1 + 100 * path.reduce((m, p) => Math.max(m, Math.abs(p.k)), 0);
    for (const side of [1, -1] as const) {
      if (main && main.side !== side) continue;
      let b = draw();
      for (let s = 8 + 4 * r(); s < len - 6; ) {
        const p = pathAt(path, s);
        const [nx, nz] = [-side * Math.sin(p.h), side * Math.cos(p.h)];
        if (!put(stand(b, p.x + nx * setback, p.z + nz * setback, -nx, -nz), i, s, side, main ? setback - main.half : OUT)) {
          // (Not where it can't have room yet.)
          for (let k = Math.max(1, Math.floor(miss / (2 * faster))); k > 0; k--) s += 2;
          continue;
        }
        const was = b.width;
        const [g0, g1] = ground?.gap(p.x + nx * setback, p.z + nz * setback) ?? L.gap[age]!;
        b = draw();
        s += (was + b.width) / 2 + r.in(g0, g1);
        if (r.is(L.empty)) s += b.width + g0;
      }
    }
  }
  lotsOf(out, placed, curbs, ground, sites);
  return out;
}

/** A site's way in as far as a road may be from its lot. */
const wayOf = (v: Site["ways"][number]): Slab => ({ x: v.x + (v.dx * ROADS.driveMost) / 4, z: v.z + (v.dz * ROADS.driveMost) / 4, c: v.dx, s: -v.dz, w: ROADS.driveMost / 4, d: v.half + STREETS.flare });

/** The lots: to the sides half the way to the homes there, behind half the way to whatever stands or runs there. */
function lotsOf(homes: Home[], placed: Places<Home>, curbs: CurbIndex, ground?: Ground, sites: readonly Site[] = []): void {
  for (const h of homes) {
    const b = h.spec;
    const [w, d] = [b.width / 2, b.depth / 2];
    const [c, n] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    const lot: { x0: number; x1: number; z0: number; z1: number } = { x0: -L.wide, x1: L.wide, z0: -OUT + 3.5, z1: L.deep };
    placed.every(h.x, h.z, 78, (o) => {
      if (o === h) return true;
      const [dx, dz] = [o.x - h.x, o.z - h.z];
      const [u, v] = [dx * c - dz * n, dx * n + dz * c];
      const t = o.spec.yaw - b.yaw;
      const [ct, st] = [Math.abs(Math.cos(t)), Math.abs(Math.sin(t))];
      const [ow, od] = [o.spec.width / 2, o.spec.depth / 2];
      const [hu, hv] = [ow * ct + od * st, ow * st + od * ct];
      // Beside it: a line between the two. Behind it: another.
      const [gu, gv] = [Math.abs(u) - hu - w, v - hv - d];
      if (gu > 0 && gu >= gv) {
        if (Math.abs(v) < hv + 34) u > 0 ? (lot.x1 = Math.min(lot.x1, w + gu / 2)) : (lot.x0 = Math.max(lot.x0, -w - gu / 2));
      } else if (gv > 0) lot.z1 = Math.min(lot.z1, d + gv / 2);
      return true;
    });
    // No farther than the strip of a road behind or beside it.
    const strip = L.setback - 13 - STREETS.half;
    // (Where a point has this much room, so have all nearer to it than that.)
    const known: [number, number, number][] = [];
    const clear = (u: number, v: number) => {
      for (let k = 0; k < known.length; k++) {
        const [a, e, room] = known[k]!;
        if ((u - a) ** 2 + (v - e) ** 2 < room * room) return true;
      }
      const [x, z] = [b.x + u * c + v * n, b.z - u * n + v * c];
      let room = Math.min(curbs.at(x, z) - strip, ground ? ground.clear(x, z) : Infinity);
      for (const s of sites) room = Math.min(room, fromSite(s, x, z) || -1);
      if (room > 1) known.push([u, v, room - 1e-6]);
      return room >= 0;
    };
    clear(0, 0);
    for (const k of [0.25, 0.5, 0.75, 1]) {
      while (lot.z1 > d + 1 && !clear(0, d + (lot.z1 - d) * k)) lot.z1 -= 1;
      while (lot.x1 > w + 0.5 && !clear(w + (lot.x1 - w) * k, 0)) lot.x1 -= 0.5;
      while (lot.x0 < -w - 0.5 && !clear(-w + (lot.x0 + w) * k, 0)) lot.x0 += 0.5;
    }
    // (Its front corners to the side, its rear ones forward.)
    while (lot.x1 > w + 0.5 && !clear(lot.x1, -d)) lot.x1 -= 0.5;
    while (lot.x0 < -w - 0.5 && !clear(lot.x0, -d)) lot.x0 += 0.5;
    for (const u of ["x0", "x1"] as const) while (lot.z1 > d + 1 && !clear(lot[u], lot.z1)) lot.z1 -= 1;
    while (lot.x1 > w + 0.5 && !clear(lot.x1, lot.z1)) lot.x1 -= 0.5;
    while (lot.x0 < -w - 0.5 && !clear(lot.x0, lot.z1)) lot.x0 += 0.5;
    h.spec = { ...b, lot };
  }
}
