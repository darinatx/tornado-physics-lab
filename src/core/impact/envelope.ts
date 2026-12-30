/**
 * Component house envelope (Spec 10): a convex solid (walls under two roof planes) clipped
 * against a debris piece's step, and the surface each point on it belongs to.
 */
import { LAYOUT, TWO_STORY } from "../../config/buildings";
import { IMPACT } from "../../config/impacts";
import { HEAVY } from "../../config/debris";
import type { Vec3 } from "../math/vec";
import { faceTangent, floorLevel, lowerWall, panelBase, panelHeight } from "../damage/layout";
import type { BlockBuilding } from "../blocks/types";
import type { Part } from "../../config/buildings";
import type { Building, SurfaceKind } from "../damage/types";

/** Plane ids: 0–3 the wall faces (Spec 03 face numbers), 4 the ground, 5 back slope (+z), 6 front
 *  slope (−z), 7 a two-story home's upper floor (Spec 22; not one of the solid's own). */
export type PlaneId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const FLOOR_PLANE = 7;

export interface Surface {
  /** "floor": the upper floor, or its rim over a ground wall that's gone (it takes no harm). */
  kind: SurfaceKind | "opening" | "floor";
  index: number;
  /** Face 0–3, or 4 for the roof. */
  face: number;
}

export interface EnvelopeHit<S = Surface> {
  /** Fraction of the step at the crossing (0–1). */
  t: number;
  /** True: entering from outside; false: leaving from inside. */
  entering: boolean;
  plane: PlaneId;
  /** Crossing point (world) and the plane's outward unit normal (world). */
  point: Vec3;
  normal: Vec3;
  /** Crossing point in the house's local frame. */
  local: Vec3;
  surface: S;
  /** Leaving after coming in through an opening in the same step (a corner cut, v0.13): the
   *  crossing point is the center's own, on its path. */
  cut?: boolean;
}

export interface Plane {
  n: Vec3;
  d: number;
}

/** Where a building stands: its plan center, turn about +Y, and shift off its foundation. */
export interface Placed {
  x: number;
  z: number;
  yaw: number;
  shift?: { x: number; z: number } | null | undefined;
}

/** Eave height (m above ground): slab top plus wall height. */
export const eaveY = (b: Pick<Building, "wallHeight">) => IMPACT.slabTop + b.wallHeight;

/** The solid's planes in local axes: inside where n·p ≤ d. */
export function envelopePlanes(b: Pick<Building, "width" | "depth" | "wallHeight" | "roofRise">): Plane[] {
  const ye = eaveY(b);
  const k = b.roofRise / (b.depth / 2);
  const m = Math.hypot(1, k);
  return [
    { n: { x: 1, y: 0, z: 0 }, d: b.width / 2 },
    { n: { x: 0, y: 0, z: 1 }, d: b.depth / 2 },
    { n: { x: -1, y: 0, z: 0 }, d: b.width / 2 },
    { n: { x: 0, y: 0, z: -1 }, d: b.depth / 2 },
    { n: { x: 0, y: -1, z: 0 }, d: 0 },
    // y + k·z ≤ ye + rise, normalized.
    { n: { x: 0, y: 1 / m, z: k / m }, d: (ye + b.roofRise) / m },
    { n: { x: 0, y: 1 / m, z: -k / m }, d: (ye + b.roofRise) / m },
  ];
}

const planeCache = new WeakMap<Building, Plane[]>();
export function planesOf(b: Building): Plane[] {
  let p = planeCache.get(b);
  if (!p) {
    p = envelopePlanes(b);
    planeCache.set(b, p);
  }
  return p;
}

// The last yaw asked for, its cosine and sine: one building is asked about many times in a row (Spec 18 v1.9).
const TURN = { yaw: NaN, c: 0, s: 0 };
const turn = (yaw: number): typeof TURN => {
  if (yaw !== TURN.yaw) {
    TURN.yaw = yaw;
    TURN.c = Math.cos(yaw);
    TURN.s = Math.sin(yaw);
  }
  return TURN;
};

/** World → house local (applies the shift and inverse yaw). */
export function toLocal(b: Placed, p: Vec3): Vec3 {
  const dx = p.x - (b.x + (b.shift?.x ?? 0));
  const dz = p.z - (b.z + (b.shift?.z ?? 0));
  const { c, s } = turn(b.yaw);
  return { x: dx * c - dz * s, y: p.y, z: dx * s + dz * c };
}

/** House-local direction → world. */
export function dirToWorld(b: Placed, v: Vec3): Vec3 {
  const { c, s } = turn(b.yaw);
  return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
}

/** Local point → world. */
export function pointToWorld(b: Placed, l: Vec3): Vec3 {
  const w = dirToWorld(b, l);
  return { x: w.x + b.x + (b.shift?.x ?? 0), y: l.y, z: w.z + b.z + (b.shift?.z ?? 0) };
}

/** Houses near a point, for hit tests (the town's spatial grid). */
export interface ImpactTargets {
  /** `y`: how high above the ground the question is (m; the lowest point it is about). Above every house a town may answer with none (Spec 24). */
  near(x: number, z: number, y?: number): readonly Building[];
  /** Typed buildings near a point (Spec 22); absent where there are none. */
  blocksNear?(x: number, z: number): readonly BlockBuilding[];
  /** None of them reaches higher (m; absent: not known). */
  readonly blockTop?: number;
  /** Vehicles whose middle may be within `r` m of a point, plus their own reach (Spec 23); absent where there are none. */
  vehiclesNear?(x: number, z: number, r: number): readonly VehicleBox[];
}

/** A vehicle as a box: length along x, height y, width z, turned by `q`. */
export interface VehicleBox {
  id: number;
  pos: Vec3;
  q: readonly [number, number, number, number];
  half: Vec3;
}

/** Whether the house still has an envelope to hit (component model, not swept). */
export function hasEnvelope(b: Building): boolean {
  return !b.detail && !b.sweep.failed;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Rounding's room in `staysOut` (m). */
const CLEAR = 1e-6;
/** Does a body stay beyond one of these planes, size and all, for its whole step (local, `a` to `e`)? Then it meets
 *  nothing behind it: most steps near a building end here, before the clip and every plane's extent (Spec 18 v1.9).
 *  `more`: how far things stick out past the plane (m). */
export function staysOut(b: Placed, planes: readonly Plane[], a: Vec3, e: Vec3, ext: Extent | undefined, more = 0): boolean {
  for (let i = 0; i < planes.length; i++) {
    const { n, d } = planes[i]!;
    const out = Math.min(dot(n, a), dot(n, e)) - d - more - CLEAR;
    if (i !== 4 && out > 0 && (!ext || out > ext(dirToWorld(b, n)))) return true;
  }
  return false;
}

/** True if a local point is inside (or on) the solid, within `eps`. */
export function insideLocal(b: Building, l: Vec3, eps = 1e-9, skip = -1): boolean {
  const planes = planesOf(b);
  for (let i = 0; i < planes.length; i++) {
    if (i === skip) continue;
    if (dot(planes[i]!.n, l) > planes[i]!.d + eps) return false;
  }
  return true;
}

/** Half a body's extent along a world unit direction (m): makes the hit test see its size. */
export type Extent = (n: Vec3) => number;

interface Clip {
  t: number;
  entering: boolean;
  plane: number;
  /** Center at the crossing and its projection onto the real plane (the contact point), local. */
  center: Vec3;
  contact: Vec3;
}

/**
 * Clip a moving body (center a → a + dir, local) against a convex solid of planes, accounting
 * for the body's size (Spec 10 v0.2): from outside, the solid grown by the body's half-extent
 * along each plane normal; from inside (center in the real solid), shrunk by it. A body already
 * overlapping at the start is a crossing at t = 0 on its least-penetrated plane.
 */
function clipConvex(planes: readonly Plane[], a: Vec3, dir: Vec3, off: readonly number[]): Clip | null {
  let inside = true;
  for (let i = 0; i < planes.length && inside; i++) if (dot(planes[i]!.n, a) > planes[i]!.d) inside = false;
  const sign = inside ? -1 : 1;
  let tIn = 0;
  let tOut = 1;
  let pin = -1;
  let pout = -1;
  let overlapPlane = -1;
  let overlapDepth = Infinity;
  let allIn = true;
  for (let i = 0; i < planes.length; i++) {
    const { n } = planes[i]!;
    const d = planes[i]!.d + sign * off[i]!;
    const num = d - dot(n, a);
    if (num < 0) allIn = false;
    if (inside ? num < overlapDepth : num < overlapDepth) {
      overlapDepth = num;
      overlapPlane = i;
    }
    const den = dot(n, dir);
    if (Math.abs(den) < 1e-12) {
      if (num < 0 && !inside) return null; // parallel and outside this plane
      continue;
    }
    const t = num / den;
    if (den < 0) {
      if (t > tIn) {
        tIn = t;
        pin = i;
      }
    } else if (t < tOut) {
      tOut = t;
      pout = i;
    }
  }
  let t: number;
  let plane: number;
  if (inside) {
    if (!allIn) {
      // Already touching a surface from inside.
      t = 0;
      plane = overlapPlane;
    } else {
      if (pout < 0 || tOut >= 1) return null; // stays inside
      t = tOut;
      plane = pout;
    }
  } else if (allIn) {
    // Overlapping already (it turned into the surface, or started that way): the face its
    // center is outside of (the farthest outside, at a corner).
    t = 0;
    let best = -Infinity;
    plane = overlapPlane;
    for (let i = 0; i < planes.length; i++) {
      const out = dot(planes[i]!.n, a) - planes[i]!.d;
      if (out > best) {
        best = out;
        plane = i;
      }
    }
  } else {
    if (tIn > tOut || pin < 0 || tIn > 1) return null;
    t = tIn;
    plane = pin;
  }
  const center = { x: a.x + dir.x * t, y: a.y + dir.y * t, z: a.z + dir.z * t };
  const { n, d } = planes[plane]!;
  const k = dot(n, center) - d;
  return { t, entering: !inside, plane, center, contact: { x: center.x - n.x * k, y: center.y - n.y * k, z: center.z - n.z * k } };
}

/**
 * Clip a step from `from` to `to` (world) against the envelope. Returns the first crossing of
 * the solid's boundary along the step, or null: entering if the step starts outside, leaving
 * if it starts inside. With `ext`, the moving body's size counts (it touches when its box
 * reaches the surface).
 */
export function clipEnvelope(b: Building, from: Vec3, to: Vec3, ext?: Extent): EnvelopeHit | null {
  const h = clipSolid(b, planesOf(b), surfaceAt, from, to, ext);
  if (!b.floor || b.floor.failed) return h;
  const f = clipFloor(b, from, to);
  if (!f || !h || h.surface.kind === "opening" || f.t < h.t) return f ?? h;
  // (A wall its box overlaps while moving away from it stops nothing.)
  const d = (to.x - from.x) * h.normal.x + (to.y - from.y) * h.normal.y + (to.z - from.z) * h.normal.z;
  return h.entering === d < 0 ? h : f;
}

/** Height of a standing upper floor's top above the ground (m; Spec 22), or 0 with none. */
export const standingFloor = (b: Building): number => (b.floor && !b.floor.failed && hasEnvelope(b) ? IMPACT.slabTop + TWO_STORY.storyHeight : 0);

/** Is a world point over a house's standing upper floor? */
export const overFloor = (b: Building, p: Vec3): boolean => !!standingFloor(b) && atFloor(b, p);

/** …where the floor is or was, standing or not. */
export function atFloor(b: Building, p: Vec3): boolean {
  if (!b.floor || p.y < IMPACT.slabTop + TWO_STORY.storyHeight) return false;
  const l = toLocal(b, p);
  return Math.abs(l.x) <= b.width / 2 && Math.abs(l.z) <= b.depth / 2;
}

/** A step's crossing of the upper floor, from above (as if entering) or below. */
function clipFloor(b: Building, from: Vec3, to: Vec3): EnvelopeHit | null {
  const y = IMPACT.slabTop + TWO_STORY.storyHeight;
  if (from.y >= y === to.y >= y) return null;
  const t = (from.y - y) / (from.y - to.y);
  const point = { x: from.x + (to.x - from.x) * t, y, z: from.z + (to.z - from.z) * t };
  const local = toLocal(b, point);
  if (Math.abs(local.x) > b.width / 2 || Math.abs(local.z) > b.depth / 2) return null;
  return { t, entering: from.y >= y, plane: FLOOR_PLANE, point, normal: { x: 0, y: 1, z: 0 }, local, surface: { kind: "floor", index: -1, face: -1 } };
}

/** `clipEnvelope` for any convex solid whose plane 4 is the ground: `surfaceOf` names what
 *  stands at a point of a plane ("opening": nothing). */
export function clipSolid<B extends Placed, S extends { kind: string }>(b: B, planes: readonly Plane[], surfaceOf: (b: B, plane: PlaneId, l: Vec3) => S, from: Vec3, to: Vec3, ext?: Extent): EnvelopeHit<S> | null {
  const a = toLocal(b, from);
  const e = toLocal(b, to);
  if (staysOut(b, planes, a, e, ext)) return null;
  const dir = { x: e.x - a.x, y: e.y - a.y, z: e.z - a.z };
  const hit = (c: Clip | null): EnvelopeHit<S> | null =>
    !c || c.plane === 4 // the ground is the ground's business
      ? null
      : {
          t: c.t,
          entering: c.entering,
          plane: c.plane as PlaneId,
          point: pointToWorld(b, c.contact),
          normal: dirToWorld(b, planes[c.plane]!.n),
          local: c.contact,
          surface: surfaceOf(b, c.plane as PlaneId, c.contact),
        };
  const center = hit(clipConvex(planes, a, dir, ZERO_OFF));
  if (!ext) return throughAndOut(b, a, dir, planes, surfaceOf, center) ?? center;
  // The box touching a surface, and the center itself crossing one (a long piece moving along a
  // wall can touch it beside an opening yet cross standing wall): the first that isn't an opening.
  const box = hit(clipConvex(planes, a, dir, planes.map((p, i) => (i !== 4 ? ext(dirToWorld(b, p.n)) : 0))));
  // Only surfaces it is moving into (from outside: against the outward normal; from inside:
  // along it). A long piece can overlap one wall while moving away from it toward another.
  const into = (h: EnvelopeHit<S>) => {
    const n = planes[h.plane]!.n;
    const d = n.x * dir.x + n.y * dir.y + n.z * dir.z;
    return h.entering ? d < 0 : d > 0;
  };
  const solid = [box, center].filter((h): h is EnvelopeHit<S> => !!h && h.surface.kind !== "opening" && into(h));
  if (solid.length) return solid.reduce((x, y) => (y.t < x.t ? y : x));
  return throughAndOut(b, a, dir, planes, surfaceOf, center) ?? box ?? center;
}

/**
 * A step that enters through an opening can leave through a standing surface before it ends
 * (a fast piece cutting a corner: in through a fallen end wall, out through the front wall
 * beside it). A straight step crosses a convex solid at most twice, so after the center passes
 * in through an opening, clip the rest of the step from inside (Spec 10 v0.13).
 */
function throughAndOut<B extends Placed, S extends { kind: string }>(b: B, a: Vec3, dir: Vec3, planes: readonly Plane[], surfaceOf: (b: B, plane: PlaneId, l: Vec3) => S, center: EnvelopeHit<S> | null): EnvelopeHit<S> | null {
  if (!center || !center.entering || center.surface.kind !== "opening") return null;
  const t0 = center.t + 1e-6;
  if (t0 >= 1) return null;
  const start = { x: a.x + dir.x * t0, y: a.y + dir.y * t0, z: a.z + dir.z * t0 };
  const rest = { x: dir.x * (1 - t0), y: dir.y * (1 - t0), z: dir.z * (1 - t0) };
  const c = clipConvex(planes, start, rest, ZERO_OFF);
  if (!c || c.entering || c.plane === 4) return null;
  const surface = surfaceOf(b, c.plane as PlaneId, c.contact);
  if (surface.kind === "opening") return null;
  return {
    t: t0 + (1 - t0) * c.t,
    entering: false,
    plane: c.plane as PlaneId,
    point: pointToWorld(b, c.contact),
    normal: dirToWorld(b, planes[c.plane]!.n),
    local: c.contact,
    surface,
    cut: true,
  };
}

const ZERO_OFF: readonly number[] = new Array<number>(64).fill(0);

/** Half-size of a house's slab footprint (m), as drawn: wider than the walls for component houses. */
export function slabHalf(b: Building): { x: number; z: number } {
  const m = b.detail || b.standInFor !== undefined ? IMPACT.detailSlabMargin : IMPACT.slabMargin;
  return { x: b.width / 2 + m, z: b.depth / 2 + m };
}

/** World → slab local (the slab never shifts). */
function toSlabLocal(b: Building, p: Vec3): Vec3 {
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const { c, s } = turn(b.yaw);
  return { x: dx * c - dz * s, y: p.y, z: dx * s + dz * c };
}

/** Is a world point over the house's slab? */
/** Lying on a slab (Spec 04 v2.3): over its footprint and less than HEAVY.sweptHeight above its
 *  top. A swept slab carries off what lies on it. */
export function lyingOnSlab(b: Building, p: Vec3): boolean {
  return p.y < IMPACT.slabTop + HEAVY.sweptHeight && overSlab(b, p);
}

export function overSlab(b: Building, p: Vec3): boolean {
  const m = b.detail || b.standInFor !== undefined ? IMPACT.detailSlabMargin : IMPACT.slabMargin;
  const hx = b.width / 2 + m;
  const hz = b.depth / 2 + m;
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  // (Well outside a circle round it: most of the houses near a piece.)
  if (dx * dx + dz * dz > (hx + hz) * (hx + hz)) return false;
  const { c, s } = turn(b.yaw);
  return Math.abs(dx * c - dz * s) <= hx && Math.abs(dx * s + dz * c) <= hz;
}

const SIDES: readonly Vec3[] = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }];

export interface SlabHit {
  entering: boolean;
  /** The slab's top (true) or a side. */
  top: boolean;
  point: Vec3;
  normal: Vec3;
}

/**
 * A body's step against a house's slab (a 0.3 m concrete box every house keeps, swept or not):
 * hitting a side stops it like a curb; the top is ground to land on (Spec 10 v0.2).
 */
export function clipSlab(b: Building, from: Vec3, to: Vec3, ext?: Extent): SlabHit | null {
  const h = slabHalf(b);
  const a = toSlabLocal(b, from);
  const e = toSlabLocal(b, to);
  // Over a side for the whole step, by more than its box reaches: it meets none of it (as `staysOut`).
  for (let i = 0; i < 4; i++) {
    const n = SIDES[i]!;
    const out = Math.min(dot(n, a), dot(n, e)) - (i % 2 ? h.z : h.x) - CLEAR;
    if (out > 0 && (!ext || out > ext(dirToWorld(b, n)))) return null;
  }
  const planes: Plane[] = [
    { n: { x: 1, y: 0, z: 0 }, d: h.x },
    { n: { x: 0, y: 0, z: 1 }, d: h.z },
    { n: { x: -1, y: 0, z: 0 }, d: h.x },
    { n: { x: 0, y: 0, z: -1 }, d: h.z },
    { n: { x: 0, y: 1, z: 0 }, d: IMPACT.slabTop },
  ];
  const dir = { x: e.x - a.x, y: e.y - a.y, z: e.z - a.z };
  const off = planes.map((p) => (ext ? ext(dirToWorld(b, p.n)) : 0));
  // The ground is the slab's bottom: nothing passes under it.
  const c = clipConvex(planes, a, dir, off);
  if (!c || !c.entering) return null;
  const n = planes[c.plane]!.n;
  return {
    entering: true,
    top: c.plane === 4,
    point: { ...dirToWorld(b, c.contact), x: dirToWorld(b, c.contact).x + b.x, z: dirToWorld(b, c.contact).z + b.z, y: c.contact.y },
    normal: dirToWorld(b, n),
  };
}

/** The panel on face `face` at position u along it (the nearest one at a corner), or −1: of the
 *  upper story, or with `ground` of a two-story home's ground story. */
function panelAt(b: Building, face: number, u: number, ground = false): number {
  let best = -1;
  let gap = Infinity;
  for (let i = 0; i < b.panels.length; i++) {
    const p = b.panels[i]!;
    if (p.face !== face || !p.ground === ground) continue;
    const g = Math.abs(u - p.u) - p.len / 2;
    if (g <= 1e-9) return i;
    if (g < gap) {
      gap = g;
      best = i;
    }
  }
  return gap < 0.5 ? best : -1;
}

/** The surface (component) at a local point on plane `plane` (Spec 10 table). */
export function surfaceAt(b: Building, plane: PlaneId, l: Vec3): Surface {
  const open = (face: number): Surface => ({ kind: "opening", index: -1, face });
  if (plane === 4) return open(-1);
  if (plane === FLOOR_PLANE) return standingFloor(b) ? { kind: "floor", index: -1, face: -1 } : open(-1);
  if (plane <= 3) {
    const face = plane;
    const t = faceTangent(face);
    const u = t.x * l.x + t.z * l.z;
    const ground = b.floor !== undefined && l.y < IMPACT.slabTop + floorLevel(b);
    const pi = panelAt(b, face, u, ground);
    if (pi < 0) return open(face);
    const panel = b.panels[pi]!;
    // (Between the stories: the floor's rim, which goes with the floor.)
    if (ground && l.y > IMPACT.slabTop + lowerWall(b)) return b.floor!.failed ? open(face) : panel.failed ? { kind: "floor", index: -1, face } : { kind: "wall", index: pi, face };
    if (panel.failed) return open(face);
    const h = l.y - IMPACT.slabTop - panelBase(b, panel);
    if (l.y > eaveY(b)) {
      // Gable: sits on its end wall and goes with the end bay (as drawn).
      const col = face === 0 ? b.nx - 1 : 0;
      if (b.bays[col]!.failed || b.panels.some((p) => p.face === face && p.failed)) return open(face);
      return { kind: "gable", index: pi, face };
    }
    if (panel.isGarage && b.garage) {
      const gw = Math.min(LAYOUT.garageWidth, panel.len * 0.9);
      if (Math.abs(u - panel.u) <= gw / 2 && h <= LAYOUT.garageHeight) {
        return b.garage.failed ? open(face) : { kind: "garage", index: pi, face };
      }
    }
    if (panel.hasWindow && Math.abs(u - panel.u) <= LAYOUT.paneSize / 2 && h >= LAYOUT.paneSill && h <= LAYOUT.paneSill + LAYOUT.paneSize) {
      const k = b.panes.findIndex((p) => p.panel === pi);
      if (k >= 0) return b.panes[k]!.failed ? open(face) : { kind: "pane", index: k, face };
    }
    return { kind: "wall", index: pi, face };
  }
  // Roof planes: 5 = back slope (+z), 6 = front slope (−z).
  const slope = plane === 5 ? 1 : -1;
  const oh = LAYOUT.overhang;
  const colW = (b.width + 2 * oh) / b.nx;
  const col = Math.min(b.nx - 1, Math.max(0, Math.floor((l.x + b.width / 2 + oh) / colW)));
  const halfRun = b.depth / 2 + oh;
  const row = Math.abs(l.z) > halfRun / 2 ? 0 : 1;
  const si = b.sections.findIndex((s) => s.col === col && s.slope === slope && s.row === row);
  const s = b.sections[si]!;
  if (b.bays[col]!.failed || s.deck) return open(4);
  return { kind: "roof", index: si, face: 4 };
}

/** A box is on or against a house part when it comes this close to it (m): a resting body's contact
 *  gap, and the difference between a part's colliders and its plane (as a typed building's). */
const PART_TOUCH = 0.15;
/** Half a wall's thickness as drawn (m). */
const WALL_HALF = 0.075;
/** The roof bay a house's gable goes with (−1: this face has no gable). */
const gableBay = (b: Building, face: number): number => (face === 0 ? b.nx - 1 : face === 2 ? 0 : -1);

/**
 * The parts of this house a resting box is on, against or through, standing or not (Spec 04 v3.8,
 * DEB-49): "r": roof section, "w": wall panel, "d": a garage wall while its door is up, "g": gable, "floor": a two-story
 * home's upper floor (v3.13).
 * One higher over a roof lies on something that lies there, so it counts as on it too. `half`: the
 * box's half extents along the house's axes. (Its slab has its own rule, and so does what lies over its upper floor.)
 */
export function housePartsTouched(b: Building, at: Vec3, half: Vec3): string[] {
  const l = toLocal(b, at);
  const hx = half.x + PART_TOUCH;
  const hy = half.y + PART_TOUCH;
  const hz = half.z + PART_TOUCH;
  const oh = LAYOUT.overhang;
  if (Math.abs(l.x) - hx > b.width / 2 + oh || Math.abs(l.z) - hz > b.depth / 2 + oh) return [];
  const out: string[] = [];
  const eave = eaveY(b);
  // The eave's edge hangs below the eave by the overhang's fall.
  if (l.y + hy >= eave - (oh * b.roofRise) / (b.depth / 2)) {
    const colW = (b.width + 2 * oh) / b.nx;
    const run = (b.depth / 2 + oh) / 2;
    b.sections.forEach((s, i) => {
      const x0 = s.col * colW - b.width / 2 - oh;
      if (l.x + hx < x0 || l.x - hx > x0 + colW) return;
      const z = s.slope * l.z;
      const z0 = s.row ? 0 : run;
      if (z + hz >= z0 && z - hz <= z0 + run) out.push(`r:${i}`);
    });
  }
  b.panels.forEach((p, i) => {
    const n = p.face === 0 ? l.x : p.face === 1 ? l.z : p.face === 2 ? -l.x : -l.z;
    const end = p.face % 2 === 0;
    const hn = end ? hx : hz;
    const face = (end ? b.width : b.depth) / 2;
    if (n - hn > face + WALL_HALF || n + hn < face - WALL_HALF) return;
    const t = faceTangent(p.face);
    if (Math.abs(t.x * l.x + t.z * l.z - p.u) > p.len / 2 + (end ? hz : hx)) return;
    const y0 = IMPACT.slabTop + panelBase(b, p);
    if (l.y + hy >= y0 && l.y - hy <= y0 + panelHeight(b, p)) {
      out.push(`w:${i}`);
      if (p.isGarage && b.garage) out.push(`d:${i}`);
    }
  });
  // (On the upper floor or its edge, not under it.)
  const top = IMPACT.slabTop + TWO_STORY.storyHeight;
  if (b.floor && l.y > top - TWO_STORY.floorDepth && l.y - hy <= top && Math.abs(l.x) - hx <= b.width / 2 + WALL_HALF && Math.abs(l.z) - hz <= b.depth / 2 + WALL_HALF) out.push("floor");
  if (l.y + hy >= eave && l.y - hy <= eave + b.roofRise)
    for (const face of [0, 2]) if (Math.abs((face ? -1 : 1) * l.x - b.width / 2) <= hx + WALL_HALF) out.push(`g:${face}`);
  return out;
}

/** The parts of a house (as `housePartsTouched`'s keys) that a failure takes. */
export function failedHouseKeys(b: Building, part: Part, index: number): string[] {
  switch (part) {
    case "wallPanel": return [`w:${index}`, `d:${index}`, `g:${b.panels[index]!.face}`];
    case "garage": return b.garage ? [`d:${b.garage.panel}`] : [];
    case "roofDeck": return [`r:${index}`];
    case "floor": return ["floor"];
    case "roofBay": {
      const out = b.sections.flatMap((s, i) => (s.col === index ? [`r:${i}`] : []));
      for (const f of [0, 2]) if (gableBay(b, f) === index) out.push(`g:${f}`);
      return out;
    }
    case "sweep": return [ALL_HOUSE];
    default: return [];
  }
}
/** Every part of a house: its slab's sweep takes them all. */
export const ALL_HOUSE = "*";

/** Is this part (a key as above, "floor" or "slab") still there? The heavy world's colliders' rule. */
export function housePartStands(b: Building, key: string): boolean {
  if (key === "slab") return true;
  if (b.sweep.failed) return false;
  if (key === "floor") return !!b.floor && !b.floor.failed;
  const i = Number(key.slice(2));
  switch (key[0]) {
    case "r": return !b.bays[b.sections[i]!.col]!.failed && !b.sections[i]!.deck;
    case "w": return !b.panels[i]!.failed;
    case "d": return !b.panels[i]!.failed && !!b.garage && !b.garage.failed;
    default: return !b.bays[gableBay(b, i)]!.failed && !b.panels.some((p) => p.face === i && p.failed);
  }
}

/** A box (centre, quaternion [x, y, z, w], half extents) overlaps the house's solid: no plane
 *  of the envelope separates them (the house's planes only: exact but for corners, where it
 *  errs toward overlap). */
export function boxOverlaps(b: Building, pos: Vec3, q: readonly number[], half: readonly number[]): boolean {
  const qx = q[0]!, qy = q[1]!, qz = q[2]!, qw = q[3]!;
  // The box's axes in the world (columns of the rotation matrix).
  const ax = [
    [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy + qw * qz), 2 * (qx * qz - qw * qy)],
    [2 * (qx * qy - qw * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz + qw * qx)],
    [2 * (qx * qz + qw * qy), 2 * (qy * qz - qw * qx), 1 - 2 * (qx * qx + qy * qy)],
  ];
  const l = toLocal(b, pos);
  for (const pl of planesOf(b)) {
    const n = dirToWorld(b, pl.n);
    let sup = 0;
    for (let i = 0; i < 3; i++) sup += half[i]! * Math.abs(n.x * ax[i]![0]! + n.y * ax[i]![1]! + n.z * ax[i]![2]!);
    if (pl.n.x * l.x + pl.n.y * l.y + pl.n.z * l.z - pl.d > sup) return false;
  }
  return true;
}
