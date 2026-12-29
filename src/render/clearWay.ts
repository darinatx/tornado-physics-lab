/**
 * Where a body may be drawn between two states of the sim (Spec 06 v1.45, REND-40): not through a standing wall, roof, floor or
 * slab, and not in a building that slid since. Judged by the sim's own hit tests (Spec 10, Spec 22) on the buildings as drawn, the
 * newest state's. Reads them; pure otherwise.
 */
import { DISPLAY } from "../config/render";
import { IMPACT } from "../config/impacts";
import { clipBlock, nearBlock } from "../core/blocks/contact";
import type { BlockBuilding } from "../core/blocks/types";
import type { Building } from "../core/damage/types";
import type { Piece } from "../core/debris/piece";
import { halfExtentAlong } from "../core/impact/contact";
import { clipEnvelope, clipSlab, hasEnvelope } from "../core/impact/envelope";
import type { Vec3 } from "../core/math/vec";

/** Cells of the town's grid (m), and how far from a building a body's middle may be to reach it. */
const CELL = 40;
const MARGIN = 25;
/** m: how far most bodies reach from their middle, at most. */
const SMALL = 5;
/** More than a standing wall's or parapet's plate reaches out of its building's outline (m). */
const PLATE = 0.5;
const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);

interface Site {
  house: Building | null;
  block: BlockBuilding | null;
  x: number;
  z: number;
  /** Half its diagonal, and its height (m). */
  r: number;
  top: number;
  /** Its shift as last seen, when it last changed (sim s), and how far it went since it began to (m). */
  sx: number;
  sz: number;
  slidAt: number;
  slid: number;
}

/** The buildings a body in a cell of the grid may reach, and the top of the tallest (m). */
interface Cell {
  sites: Site[];
  top: number;
}

const UP: Vec3 = { x: 0, y: 1, z: 0 };
const corner = { q: [0, 0, 0, 1], def: { dims: [0, 0, 0] } } as unknown as Piece;
/** `Way.offGround` for a box with its middle at the pose. */
export function boxOffGround(dims: readonly [number, number, number], P: Float64Array, a: number, b: number, out: Float64Array, o: number): void {
  // (Higher than its half diagonal.)
  const y = out[o + 1]!;
  if (y > 0 && 4 * y * y > dims[0] * dims[0] + dims[1] * dims[1] + dims[2] * dims[2]) return;
  for (let i = 0; i < 3; i++) (corner.def.dims as unknown as number[])[i] = dims[i]!;
  const low = (S: Float64Array, at: number) => {
    for (let i = 0; i < 4; i++) corner.q[i] = S[at + 3 + i]!;
    return S[at + 1]! - halfExtentAlong(corner, UP);
  };
  const now = low(out, o);
  if (now >= 0) return;
  out[o + 1]! += Math.max(0, Math.min(0, low(P, a), low(P, b)) - now);
}

/** What a point meets on its way (REND-48). */
export interface WayHit {
  /** Fraction of the way (0–1), and where (m). */
  t: number;
  point: Vec3;
  /** Which way the surface it met faces, against its way. */
  normal: Vec3;
  /** The building it met. */
  site: Building | BlockBuilding;
}

export interface ClearWay {
  /** The buildings of the newest state, at sim time `t`: call it before the bodies' states are taken. `touched`: the houses that may have
   *  slid, by number, where it is known (a generated town, whose list also grows). */
  note(houses: readonly Building[], blocks: readonly BlockBuilding[], t: number, touched?: readonly number[]): void;
  /** May a box (length, width, thickness) be drawn anywhere on its way from the pose at `a` to that at `b`? */
  clear(dims: readonly [number, number, number], P: Float64Array, a: number, b: number): boolean;
  /** The first standing wall, roof, floor or slab a point meets from `a` to `b` (at most 2·MARGIN m apart), by the same tests; null: none. */
  hit(a: Vec3, b: Vec3): WayHit | null;
  /** Has any building slid after sim time `t`? */
  stirred(t: number): boolean;
  /** Does a body reaching `reach` m from the pose at `o` come near a building that slid after sim time `t`? */
  beside(reach: number, P: Float64Array, o: number, t: number): boolean;
}

export function createClearWay(): ClearWay {
  let houses: readonly Building[] | null = null;
  let blocks: readonly BlockBuilding[] | null = null;
  /** The houses' in their order, and the blocks'. */
  let sites: Site[] = [];
  let others: Site[] = [];
  let grid = new Map<number, Cell>();
  let sliding: Site[] = [];
  /** Those that a body reaching at most `SMALL` may be beside, by its cell. */
  const slidingBy = new Map<number, Site[]>();
  let lastT = -Infinity;
  const from: Vec3 = { x: 0, y: 0, z: 0 };
  const to: Vec3 = { x: 0, y: 0, z: 0 };
  // The box as the hit tests see it at either end; in between it reaches no farther than it can turn.
  const box = { q: [0, 0, 0, 1], def: { dims: [0, 0, 0] } } as unknown as Piece;
  let P: Float64Array;
  let ia = 0;
  let ib = 0;
  let turning = 0;
  let reach = 0;
  const along = (o: number, n: Vec3) => {
    for (let i = 0; i < 4; i++) box.q[i] = P[o + 3 + i]!;
    return halfExtentAlong(box, n);
  };
  const ext = (n: Vec3) => Math.max(0, Math.min(reach, Math.max(along(ia, n), along(ib, n)) + turning) - DISPLAY.still);

  function build(h: readonly Building[], b: readonly BlockBuilding[]): void {
    [houses, blocks] = [h, b];
    [sites, others] = [[], []];
    grid = new Map();
    sliding = [];
    add(h, b);
  }
  function add(h: readonly Building[], b: readonly BlockBuilding[]): void {
    const site = (house: Building | null, block: BlockBuilding | null, top: number): Site => {
      const at = (house ?? block)!;
      return { house, block, x: at.x, z: at.z, r: Math.hypot(at.width, at.depth) / 2 + IMPACT.slabMargin, top, sx: at.shift?.x ?? 0, sz: at.shift?.z ?? 0, slidAt: -Infinity, slid: 0 };
    };
    const [own, other] = [h.map((k) => site(k, null, IMPACT.slabTop + k.wallHeight + k.roofRise)), b.map((k) => site(null, k, k.top))];
    for (const s of own) sites.push(s);
    others.push(...other);
    for (const s of [...own, ...other]) {
      const R = s.r + MARGIN;
      for (let i = Math.floor((s.x - R) / CELL); i <= Math.floor((s.x + R) / CELL); i++)
        for (let j = Math.floor((s.z - R) / CELL); j <= Math.floor((s.z + R) / CELL); j++) {
          const k = key(i, j);
          const l = grid.get(k);
          if (l) {
            l.sites.push(s);
            l.top = Math.max(l.top, s.top);
          } else grid.set(k, { sites: [s], top: s.top });
        }
    }
  }

  return {
    note(h, b, t, touched) {
      // (A view without buildings may hand over a new empty list each time.)
      if ((h !== houses && (h.length || houses?.length !== 0)) || (b !== blocks && (b.length || blocks?.length !== 0)) || t < lastT) build(h, b);
      else if (h.length > sites.length) add(h.slice(sites.length), []);
      lastT = t;
      if (sliding.length) sliding = sliding.filter((s) => s.slidAt > t - 1);
      const look = (s: Site): void => {
        const shift = (s.house ?? s.block)!.shift;
        if (!shift || (shift.x === s.sx && shift.z === s.sz)) return;
        if (!sliding.includes(s)) {
          sliding.push(s);
          s.slid = 0;
        }
        s.slid += Math.hypot(shift.x - s.sx, shift.z - s.sz);
        [s.sx, s.sz, s.slidAt] = [shift.x, shift.z, t];
      };
      if (touched) for (const i of touched) look(sites[i]!);
      else sites.forEach(look);
      others.forEach(look);
      slidingBy.clear();
      for (const s of sliding) {
        const R = s.r + SMALL + s.slid + 1;
        const [x, z] = [s.x + s.sx, s.z + s.sz];
        for (let i = Math.floor((x - R) / CELL); i <= Math.floor((x + R) / CELL); i++)
          for (let j = Math.floor((z - R) / CELL); j <= Math.floor((z + R) / CELL); j++) {
            const l = slidingBy.get(key(i, j));
            if (l) l.push(s);
            else slidingBy.set(key(i, j), [s]);
          }
      }
    },
    clear(dims, poses, a, b) {
      P = poses;
      [ia, ib] = [a, b];
      from.x = P[a]!;
      from.y = P[a + 1]!;
      from.z = P[a + 2]!;
      to.x = P[b]!;
      to.y = P[b + 1]!;
      to.z = P[b + 2]!;
      const x = (from.x + to.x) / 2;
      const z = (from.z + to.z) / 2;
      const near = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (!near) return true;
      const half = Math.sqrt((to.x - from.x) ** 2 + (to.z - from.z) ** 2) / 2;
      reach = Math.sqrt(dims[0] ** 2 + dims[1] ** 2 + dims[2] ** 2) / 2;
      const low = Math.min(from.y, to.y) - reach;
      // (Above all of them.)
      if (low > near.top) return true;
      let ready = false;
      for (const s of near.sites) {
        if (low > s.top) continue;
        const R = s.r + reach + half;
        const ex = x - s.x;
        const ez = z - s.z;
        if (ex * ex + ez * ez > R * R && (ex - s.sx) ** 2 + (ez - s.sz) ** 2 > R * R) continue;
        if (!ready) {
          // (Farther than the grid looks: drawn at the states.)
          if (reach + half > MARGIN) return false;
          ready = true;
          for (let i = 0; i < 3; i++) (box.def.dims as unknown as number[])[i] = dims[i]!;
          let dot = 0;
          for (let i = 3; i < 7; i++) dot += P[a + i]! * P[b + i]!;
          turning = reach * Math.acos(Math.min(1, Math.abs(dot)));
        }
        if (s.house) {
          if (clipSlab(s.house, from, to, ext)) return false;
          const e = s.house.detail ? s.house.standIn : s.house;
          if (!e || !hasEnvelope(e)) continue;
          const h = clipEnvelope(e, from, to, ext);
          if (h && h.surface.kind !== "opening") return false;
        } else if (nearBlock(s.block!, x, Math.min(from.y, to.y), z, reach + half)) {
          const h = clipBlock(s.block!, from, to, ext);
          if (h) return false;
        }
      }
      return true;
    },
    hit(a, b) {
      const x = (a.x + b.x) / 2;
      const z = (a.z + b.z) / 2;
      const near = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      const low = Math.min(a.y, b.y);
      if (!near || low > near.top) return null;
      const half = Math.hypot(b.x - a.x, b.z - a.z) / 2;
      let best: WayHit | null = null;
      const take = (h: { t: number; point: Vec3; normal: Vec3 }, site: Building | BlockBuilding) => {
        if (best && best.t <= h.t) return;
        const n = h.normal;
        // (A wall met from inside faces in.)
        const f = (b.x - a.x) * n.x + (b.y - a.y) * n.y + (b.z - a.z) * n.z > 0 ? -1 : 1;
        best = { t: h.t, point: h.point, normal: { x: f * n.x, y: f * n.y, z: f * n.z }, site };
      };
      for (const s of near.sites) {
        if (low > s.top) continue;
        const R = s.r + half;
        const [dx, dz] = [x - s.x - s.sx, z - s.z - s.sz];
        const [ex, ez] = [x - s.x, z - s.z];
        if (dx * dx + dz * dz > R * R && ex * ex + ez * ez > R * R) continue;
        if (s.house) {
          const slab = clipSlab(s.house, a, b);
          const long = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
          if (slab) take({ ...slab, t: long > 0 ? Math.hypot(slab.point.x - a.x, slab.point.y - a.y, slab.point.z - a.z) / long : 0 }, s.house);
          const e = s.house.detail ? s.house.standIn : s.house;
          const h = e && hasEnvelope(e) ? clipEnvelope(e, a, b) : null;
          if (h && h.surface.kind !== "opening") take(h, s.house);
        } else if (nearBlock(s.block!, x, low, z, half + PLATE)) {
          const h = clipBlock(s.block!, a, b);
          if (h) take(h, s.block!);
        }
      }
      return best;
    },
    stirred: (t) => sliding.some((s) => s.slidAt > t),
    beside(r, poses, o, t) {
      const x = poses[o]!;
      const z = poses[o + 2]!;
      const low = poses[o + 1]! - r;
      // (In the middle of a city some hundred homes slide at once: a small body looks only at those by its cell.)
      const near = r <= SMALL ? slidingBy.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) : sliding;
      if (!near) return false;
      for (const s of near) {
        if (s.slidAt <= t || low > s.top) continue;
        const R = s.r + r + s.slid + 1;
        const dx = x - s.x - s.sx;
        const dz = z - s.z - s.sz;
        if (dx * dx + dz * dz < R * R) return true;
      }
      return false;
    },
  };
}
