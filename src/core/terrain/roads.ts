/**
 * Roads as chains of straight lines and circular arcs (Spec 24, Roads): how far a point is from the curb and what is paved there, from
 * short lists by map cell. The ground's shader (src/render/roads.ts) reads the same lists and follows the same rules. Pure.
 */
import { ROAD_CLASSES, ROADS } from "../../config/roads";
import type { RoadClassId } from "../../config/roads";
import { PARKING, STREETS } from "../../config/terrain";
import type { Surface } from "./paving";

export interface Point {
  x: number;
  z: number;
}

/** A straight piece of a middle line (of no length: a disc's middle), or an arc: its center, radius, the way from the center to its
 *  middle, and half its sweep (rad). */
export type Curve = { readonly kind: "line"; readonly a: Point; readonly b: Point } | { readonly kind: "arc"; readonly c: Point; readonly r: number; readonly mid: Point; readonly sweep: number };

/** A stretch of road: a piece of middle line and its width. */
export interface Stretch {
  readonly curve: Curve;
  readonly cls: RoadClassId;
  /** Half its width (m) where it isn't its class's: a turning circle's radius. */
  readonly half?: number;
}

/** A driveway (or a front walk by itself): from the middle of its door straight out along (dx, dz), half its width (m). */
export interface DriveLine {
  readonly x: number;
  readonly z: number;
  readonly dx: number;
  readonly dz: number;
  readonly half: number;
  /** The walk to the front door, whose middle lies `off` m to the left of the drive's, looking out: straight to the street, or along the
   *  wall to the drive. */
  readonly walk?: { readonly off: number; readonly straight: boolean };
  /** A lot's way in: of what the lot is there. */
  readonly lot?: "asphalt" | "concrete" | "gravel";
}

/** A straight strip of a lot (Spec 24, Slice D): from the middle of one end along (dx, dz), so long and half as wide (m). Plain ones of a lot don't
 *  overlap; stalls, islands and a pool lie on them. */
export interface Pad {
  readonly x: number;
  readonly z: number;
  readonly dx: number;
  readonly dz: number;
  readonly length: number;
  readonly half: number;
  readonly kind: PadKind;
  /** Stalls: the width of each along the strip, and how far left of its middle the line lies that they face (none: open at both ends). */
  readonly stall?: number;
  readonly spine?: number;
  /** Bare soil: only as far as a circle of this radius reaches, its middle `CLAY_IN` times that from the strip's first corner, on its left side; negative: the whole circle, the strip as
   *  wide as it. */
  readonly round?: number;
}
/** "track" is a running track's asphalt. The last three are marks on a playing field's grass, no pavement: bare soil, grass within that, and lines like those of stalls (Spec 24, Ball fields). */
export type PadKind = "asphalt" | "track" | "concrete" | "gravel" | "island" | "pool" | "stalls" | "clay" | "grass" | "chalk";
/** What stands in a strip's place for the kind; a positive number there is its stalls' width, or with `CHALK` more a field's lines. */
const PAD = { asphalt: 0, gravel: -0.25, track: -0.4, concrete: -1, island: -2, pool: -3, clay: -4, grass: -5 } as const;
export const CHALK = 1000;
export const CLAY_IN = 0.57;
/** No line that the stalls face. */
const OPEN = 1e3;

const CLASS_IDS = Object.keys(ROAD_CLASSES) as RoadClassId[];
export const KIND = { line: 0, arc: 1, corner: 2 } as const;
/** Numbers a piece and a drive take: three texels and two. */
export const PIECE = 12;
export const DRIVE = 8;
/** Farther from a curb than any point asked about. */
const NO_STREET = 1e6;

export interface RoadNet {
  /**
   * The pieces, 12 numbers each: kind (0 line, 1 arc, 2 corner), class, half-width, radius; then a line's ends, or the center and the unit
   * way to the middle of an arc's sweep or of a corner's wedge; then the cosine and sine of half that angle, and how far from its center
   * toward either curb a corner reaches (m).
   */
  readonly pieces: Float64Array;
  /** The driveways, 8 numbers each: the door's middle, the way out, length, half-width; then its walk: how far left of it the front door is
   *  (0: no walk), and the walk's length to the street (0: it runs to the drive); a lot's way in has 1 there if it is of asphalt, 2 if of concrete. Before them the strips of lots: the same first five, half the
   *  width with a minus, what it is (`PAD`), and where the line lies that its stalls face; plain ones first. */
  readonly drives: Float64Array;
  /** The lookup's first corner (m) and its cells. */
  readonly x0: number;
  readonly z0: number;
  readonly nx: number;
  readonly nz: number;
  /** Per cell: where its list starts, how many pieces it has and then how many drives. */
  readonly cells: Int32Array;
  readonly list: Int32Array;
}

const halfOf = (s: Stretch): number => s.half ?? ROAD_CLASSES[s.cls].half;

/** The end of an arc turned by ±its half sweep from its middle. */
function arcEnd(c: Curve & { kind: "arc" }, side: 1 | -1): Point {
  const [co, si] = [Math.cos(c.sweep), side * Math.sin(c.sweep)];
  return { x: c.c.x + c.r * (c.mid.x * co - c.mid.z * si), z: c.c.z + c.r * (c.mid.x * si + c.mid.z * co) };
}

/** The point of a curve nearest to p. */
export function nearestOn(c: Curve, p: Point): Point {
  if (c.kind === "line") {
    const [dx, dz] = [c.b.x - c.a.x, c.b.z - c.a.z];
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - c.a.x) * dx + (p.z - c.a.z) * dz) / l2)) : 0;
    return { x: c.a.x + t * dx, z: c.a.z + t * dz };
  }
  const [ux, uz] = [p.x - c.c.x, p.z - c.c.z];
  const l = Math.hypot(ux, uz);
  if (l > 0 && ux * c.mid.x + uz * c.mid.z >= l * Math.cos(c.sweep)) return { x: c.c.x + (c.r * ux) / l, z: c.c.z + (c.r * uz) / l };
  const [a, b] = [arcEnd(c, 1), arcEnd(c, -1)];
  return Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b;
}

// ---- Laying a middle line ----

/** A step of a middle line: so far ahead (m), or a turn by an angle (rad, positive toward +z from +x) on a radius (m). */
export type Step = { ahead: number } | { turn: number; radius: number };

/** The chain from a point along a heading (rad, from +x toward +z), each piece touching the next in one direction. */
export function layLine(from: Point, heading: number, steps: readonly Step[]): Curve[] {
  const out: Curve[] = [];
  let [p, h] = [from, heading];
  for (const s of steps) {
    if ("ahead" in s) {
      const b = { x: p.x + s.ahead * Math.cos(h), z: p.z + s.ahead * Math.sin(h) };
      out.push({ kind: "line", a: p, b });
      p = b;
      continue;
    }
    const side = Math.sign(s.turn);
    // The center lies to the side it turns to; the way back from it to the line is the normal.
    const c = { x: p.x - side * s.radius * Math.sin(h), z: p.z + side * s.radius * Math.cos(h) };
    const way = (a: number) => ({ x: side * Math.sin(a), z: -side * Math.cos(a) });
    out.push({ kind: "arc", c, r: s.radius, mid: way(h + s.turn / 2), sweep: Math.abs(s.turn) / 2 });
    h += s.turn;
    const e = way(h);
    p = { x: c.x + s.radius * e.x, z: c.z + s.radius * e.z };
  }
  return out;
}

const lengthOf = (s: Step): number => ("ahead" in s ? s.ahead : Math.abs(s.turn) * s.radius);
export const lineLength = (steps: readonly Step[]): number => steps.reduce((a, s) => a + lengthOf(s), 0);

/** Where a laid line is after s m, and its heading there; before its start and past its end straight on. */
export function alongLine(from: Point, heading: number, steps: readonly Step[], s: number): Point & { heading: number } {
  let [p, h, left] = [from, heading, s];
  if (left > 0)
    for (const q of steps) {
      const l = lengthOf(q);
      const t = Math.min(left, l);
      if ("ahead" in q) p = { x: p.x + t * Math.cos(h), z: p.z + t * Math.sin(h) };
      else {
        const side = Math.sign(q.turn);
        const c = { x: p.x - side * q.radius * Math.sin(h), z: p.z + side * q.radius * Math.cos(h) };
        h += (side * t) / q.radius;
        p = { x: c.x + side * q.radius * Math.sin(h), z: c.z - side * q.radius * Math.cos(h) };
      }
      left -= t;
      if (left <= 0) break;
    }
  return { x: p.x + left * Math.cos(h), z: p.z + left * Math.sin(h), heading: h };
}

// ---- Corners ----

export interface Corner {
  c: Point;
  r: number;
  mid: Point;
  sweep: number;
  limit: number;
  cls: RoadClassId;
}

/** The point `da` m from one middle line and `db` from another, found from a guess on the right side of both. */
function between(a: Curve, da: number, b: Curve, db: number, guess: Point): Point | null {
  let p = guess;
  for (let k = 0; k < 40; k++) {
    const [fa, fb] = [nearestOn(a, p), nearestOn(b, p)];
    const [la, lb] = [Math.hypot(p.x - fa.x, p.z - fa.z), Math.hypot(p.x - fb.x, p.z - fb.z)];
    const [ax, az, bx, bz] = [(p.x - fa.x) / la, (p.z - fa.z) / la, (p.x - fb.x) / lb, (p.z - fb.z) / lb];
    const det = ax * bz - az * bx;
    if (!(Math.abs(det) > 1e-6)) return null;
    const [ea, eb] = [da - la, db - lb];
    p = { x: p.x + (ea * bz - eb * az) / det, z: p.z + (ax * eb - bx * ea) / det };
    if (Math.hypot(ea, eb) < 1e-10) return p;
  }
  return null;
}

/** The corner between two stretches on the side of `toward`, an arc of radius r that touches both curbs; null where none fits. */
export function cornerOf(a: Stretch, b: Stretch, r: number, toward: Point): Corner | null {
  const [ha, hb] = [halfOf(a), halfOf(b)];
  const c = between(a.curve, ha + r, b.curve, hb + r, toward);
  if (!c) return null;
  const way = (s: Curve) => {
    const f = nearestOn(s, c);
    const l = Math.hypot(f.x - c.x, f.z - c.z);
    return { x: (f.x - c.x) / l, z: (f.z - c.z) / l };
  };
  const [u, v] = [way(a.curve), way(b.curve)];
  const m = Math.hypot(u.x + v.x, u.z + v.z);
  if (m < 1e-6) return null;
  const mid = { x: (u.x + v.x) / m, z: (u.z + v.z) / m };
  // It fills the ground between its arc and the two curbs, and on into both streets to the middle of the narrower one, past where a gutter
  // could show.
  return { c, r, mid, sweep: Math.acos(Math.min(1, u.x * v.x + u.z * v.z)) / 2, limit: r + Math.min(ha, hb), cls: b.cls };
}

// ---- Looking up ----

/** Distance from (x, z) to piece q's edge (m, negative on it). */
function pieceDistance(P: Float64Array, q: number, x: number, z: number): number {
  const kind = P[q]!;
  if (kind === KIND.line) {
    const [ax, az] = [P[q + 4]!, P[q + 5]!];
    const [dx, dz] = [P[q + 6]! - ax, P[q + 7]! - az];
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    return Math.hypot(x - ax - t * dx, z - az - t * dz) - P[q + 2]!;
  }
  const [ux, uz] = [x - P[q + 4]!, z - P[q + 5]!];
  const [mx, mz] = [P[q + 6]!, P[q + 7]!];
  const [co, si] = [P[q + 8]!, P[q + 9]!];
  const l = Math.hypot(ux, uz);
  const on = ux * mx + uz * mz;
  const r = P[q + 3]!;
  const side = Math.abs(uz * mx - ux * mz);
  // (How far it is toward the nearer of a corner's two curbs.)
  if (kind === KIND.corner) return on >= l * co && on * co + side * si <= P[q + 10]! ? r - l : NO_STREET;
  if (on >= l * co) return Math.abs(l - r) - P[q + 2]!;
  // Past its end: the end on that side.
  return Math.hypot(on - r * co, side - r * si) - P[q + 2]!;
}

/** The cell of (x, z) as its place in `cells`, or −1. */
function cellAt(n: RoadNet, x: number, z: number): number {
  const i = Math.floor((x - n.x0) / ROADS.cell);
  const j = Math.floor((z - n.z0) / ROADS.cell);
  return i < 0 || j < 0 || i >= n.nx || j >= n.nz ? -1 : 3 * (i + j * n.nx);
}

/** The class of the last road found: `nearest` answers often, and without making an object each time. */
let found = 0;

function nearest(n: RoadNet, c: number, x: number, z: number): number {
  const from = n.cells[c]!;
  const to = from + n.cells[c + 1]!;
  let d = NO_STREET;
  for (let k = from; k < to; k++) {
    const q = n.list[k]! * PIECE;
    const e = pieceDistance(n.pieces, q, x, z);
    if (e < d) {
      d = e;
      found = n.pieces[q + 1]!;
    }
  }
  return d <= ROADS.reach ? d : NO_STREET;
}

/** Signed distance from (x, z) to the nearest curb face (m, negative on the street); beyond `ROADS.reach` a number larger than any. */
export function roadDistance(n: RoadNet, x: number, z: number): number {
  const c = cellAt(n, x, z);
  return c < 0 ? NO_STREET : nearest(n, c, x, z);
}

/** How much a driveway is wider on each side this far from the curb (m); a front walk isn't. */
export const flareAt = (half: number, d: number): number => (half < 1 ? 0 : STREETS.flare * Math.min(1, Math.max(0, 1 - d / STREETS.flareLength)));

/** How far from the wall a walk to the driveway reaches (m). */
const WALK_OUT = ROADS.walkBed + 2 * STREETS.walkHalf;

/** Is a point `s` m out from the wall and `v` m left of drive `q`'s middle on its walk, or within `margin` m of it? */
function onWalk(n: RoadNet, q: number, s: number, v: number, margin: number): boolean {
  const [off, length] = [n.drives[q + 6]!, n.drives[q + 7]!];
  if (off === 0 || s < -margin || s > (length || WALK_OUT) + margin) return false;
  if (Math.abs(v - off) <= STREETS.walkHalf + margin) return true;
  return !length && s >= ROADS.walkBed - margin && v >= Math.min(0, off) - margin && v <= Math.max(0, off) + margin;
}

/** Is (x, z) on a strip of a lot, within `margin` m? */
function onPad(D: Float64Array, q: number, x: number, z: number, margin: number): boolean {
  const [dx, dz] = [D[q + 2]!, D[q + 3]!];
  const [ux, uz] = [x - D[q]!, z - D[q + 1]!];
  const s = ux * dx + uz * dz;
  return s >= -margin && s <= D[q + 4]! + margin && Math.abs(ux * dz - uz * dx) <= margin - D[q + 5]!;
}

/** The strip of a lot at (x, z) that counts there: an island or a pool before the pavement round it. "stalls" are only paint. */
function padIn(n: RoadNet, c: number, x: number, z: number, margin: number): "asphalt" | "concrete" | "gravel" | "island" | "pool" | null {
  const from = n.cells[c]! + n.cells[c + 1]!;
  const to = from + n.cells[c + 2]!;
  let on: ReturnType<typeof padIn> = null;
  for (let k = from; k < to; k++) {
    const q = n.list[k]! * DRIVE;
    if (n.drives[q + 5]! >= 0) break;
    const kind = n.drives[q + 6]!;
    if (kind > 0 || kind < PAD.pool || !onPad(n.drives, q, x, z, kind === PAD.island ? -margin : margin)) continue;
    if (kind === PAD.island) return "island";
    if (kind === PAD.pool) return "pool";
    on = kind === PAD.concrete ? "concrete" : kind === PAD.gravel ? "gravel" : "asphalt";
  }
  return on;
}

/** Is (x, z) on a lot, within `margin` m? */
export function onRoadLot(n: RoadNet, x: number, z: number, margin = 0): boolean {
  const c = cellAt(n, x, z);
  const on = c < 0 ? null : padIn(n, c, x, z, margin);
  return on !== null && on !== "island";
}

/** Is (x, z) on a painted stall line of a lot? */
export function onRoadStall(n: RoadNet, x: number, z: number): boolean {
  const c = cellAt(n, x, z);
  if (c < 0) return false;
  const from = n.cells[c]! + n.cells[c + 1]!;
  const h = PARKING.line / 2;
  for (let k = from; k < from + n.cells[c + 2]!; k++) {
    const q = n.list[k]! * DRIVE;
    if (n.drives[q + 5]! >= 0) break;
    const w = n.drives[q + 6]!;
    if (w <= 0 || w >= CHALK || !onPad(n.drives, q, x, z, h)) continue;
    const [ux, uz] = [x - n.drives[q]!, z - n.drives[q + 1]!];
    const s = ux * n.drives[q + 2]! + uz * n.drives[q + 3]!;
    const v = ux * n.drives[q + 3]! - uz * n.drives[q + 2]!;
    if (Math.abs(s - w * Math.round(s / w)) <= h || Math.abs(v - n.drives[q + 7]!) <= h) {
      // (Half of a line at the lot's edge would lie on the grass.)
      const on = padIn(n, c, x, z, 0);
      return on !== null && on !== "island";
    }
  }
  return false;
}

/** …and of what it is (a lot's way in: asphalt "lot", concrete "court", "gravel"); the same as in the shader. `gutter`: how wide the street's is there (m);
 *  a lot's way in runs over it to the street's asphalt. */
function onDriveIn(n: RoadNet, c: number, x: number, z: number, d: number, margin: number, gutter = 0): "drive" | "lot" | "court" | "gravel" | null {
  if (d < -margin - gutter) return null;
  const from = n.cells[c]! + n.cells[c + 1]!;
  const to = from + n.cells[c + 2]!;
  for (let k = from; k < to; k++) {
    const q = n.list[k]! * DRIVE;
    const half = n.drives[q + 5]!;
    if (half < 0) continue;
    const lot = n.drives[q + 6] === 0 ? n.drives[q + 7]! : 0;
    if (d < -margin && !lot) continue;
    const [dx, dz] = [n.drives[q + 2]!, n.drives[q + 3]!];
    const [ux, uz] = [x - n.drives[q]!, z - n.drives[q + 1]!];
    const s = ux * dx + uz * dz;
    const v = ux * dz - uz * dx;
    if (s >= -margin && s <= n.drives[q + 4]! + margin && Math.abs(v) <= half + flareAt(half, d) + margin) return lot === 1 ? "lot" : lot === 3 ? "gravel" : lot ? "court" : "drive";
    if (onWalk(n, q, s, v, margin)) return "drive";
  }
  return null;
}

/** Is (x, z) on a driveway or front walk (from the curb face in), or within `margin` m of one? */
export function onRoadDrive(n: RoadNet, x: number, z: number, margin = 0): boolean {
  const c = cellAt(n, x, z);
  return c >= 0 && onDriveIn(n, c, x, z, nearest(n, c, x, z), margin) !== null;
}

/** What is paved at (x, z), or null: exactly what is drawn there. */
export function roadSurface(n: RoadNet, x: number, z: number): Surface | null {
  const c = cellAt(n, x, z);
  if (c < 0) return null;
  const d = nearest(n, c, x, z);
  const curb = d < NO_STREET && ROAD_CLASSES[CLASS_IDS[found]!].curb;
  if (d <= (curb ? -STREETS.gutter : 0)) return "asphalt";
  const way = onDriveIn(n, c, x, z, d, 0, STREETS.gutter);
  if (way) return way === "court" ? "drive" : way;
  if (d <= 0) return "gutter";
  const lot = padIn(n, c, x, z, 0);
  if (lot && lot !== "island") return lot === "asphalt" ? "lot" : lot === "concrete" ? "drive" : lot;
  return curb && d <= STREETS.curb ? "curb" : null;
}

/** Is any road, curb, driveway or walk within `margin` m (at most `ROADS.reach` less a curb) of (x, z)? */
export function roadWithin(n: RoadNet, x: number, z: number, margin: number): boolean {
  const c = cellAt(n, x, z);
  if (c < 0) return false;
  const d = nearest(n, c, x, z);
  if (d <= STREETS.curb + margin || onDriveIn(n, c, x, z, d, margin)) return true;
  const lot = padIn(n, c, x, z, margin);
  return lot !== null && lot !== "island";
}

/** The paved share of the square cell around each node of a grid (Spec 17): counted at points `ROADS.shareStep` apart, each by how much of the
 *  square round it is paved. `within`: only the points in this rectangle count (a tile's own ground, Spec 24). */
export function roadShare(n: RoadNet, g: { cell: number; originX: number; originZ: number; nx: number; nz: number }, step: number = ROADS.shareStep, within?: { x0: number; z0: number; x1: number; z1: number }): Float32Array {
  const out = new Float32Array(g.nx * g.nz);
  const m = Math.max(1, Math.round(g.cell / step));
  const h = g.cell / m;
  const cover = (d: number) => Math.min(1, Math.max(0, 0.5 - d / h));
  const at = (x: number, z: number): number => {
    if (within && !(x >= within.x0 && x < within.x1 && z >= within.z0 && z < within.z1)) return 0;
    const c = cellAt(n, x, z);
    if (c < 0 || !(n.cells[c + 1]! + n.cells[c + 2]!)) return 0;
    const d = nearest(n, c, x, z);
    const road = d < NO_STREET ? cover(d - (ROAD_CLASSES[CLASS_IDS[found]!].curb ? STREETS.curb : 0)) : 0;
    let drive = 0;
    let lot = 0;
    const from = n.cells[c]! + n.cells[c + 1]!;
    for (let k = from; k < from + n.cells[c + 2]!; k++) {
      const q = n.list[k]! * DRIVE;
      const [dx, dz] = [n.drives[q + 2]!, n.drives[q + 3]!];
      const [ux, uz] = [x - n.drives[q]!, z - n.drives[q + 1]!];
      const s = ux * dx + uz * dz;
      const half = n.drives[q + 5]!;
      const v = ux * dz - uz * dx;
      const span = (a: number, lo: number, hi: number) => Math.max(0, Math.min(a + h / 2, hi) - Math.max(a - h / 2, lo)) / h;
      if (half < 0) {
        const kind = n.drives[q + 6]!;
        if (kind <= 0 && kind > PAD.pool) lot += (kind === PAD.island ? -1 : 1) * span(s, 0, n.drives[q + 4]!) * span(v, half, -half);
        continue;
      }
      const w = half + flareAt(half, d);
      let own = span(s, 0, n.drives[q + 4]!) * span(v, -w, w);
      const [off, length] = [n.drives[q + 6]!, n.drives[q + 7]!];
      if (off !== 0) {
        own += span(s, 0, length || WALK_OUT) * span(v, off - STREETS.walkHalf, off + STREETS.walkHalf);
        // (Between the drive's edge and the way out of the door.)
        const [a, b] = [half, Math.abs(off) - STREETS.walkHalf];
        if (!length && b > a) own += span(s, ROADS.walkBed, WALK_OUT) * span(off > 0 ? v : -v, a, b);
      }
      drive = Math.max(drive, own);
    }
    return Math.min(1, road + Math.max(drive, Math.min(1, lot)) * (1 - road));
  };
  // (Only the grid's cells that a cell of the lookup with something in it touches.)
  const due = new Uint8Array(out.length);
  for (let j = 0; j < n.nz; j++)
    for (let i = 0; i < n.nx; i++) {
      const c = 3 * (i + j * n.nx);
      if (!(n.cells[c + 1]! + n.cells[c + 2]!)) continue;
      const node = (v: number, o: number, most: number) => Math.min(most - 1, Math.max(0, Math.round((v - o) / g.cell)));
      const [x, z] = [n.x0 + i * ROADS.cell, n.z0 + j * ROADS.cell];
      for (let b = node(z, g.originZ, g.nz); b <= node(z + ROADS.cell, g.originZ, g.nz); b++)
        for (let a = node(x, g.originX, g.nx); a <= node(x + ROADS.cell, g.originX, g.nx); a++) due[a + b * g.nx] = 1;
    }
  for (let b = 0; b < g.nz; b++)
    for (let a = 0; a < g.nx; a++) {
      if (!due[a + b * g.nx]) continue;
      let sum = 0;
      for (let q = 0; q < m; q++) for (let p = 0; p < m; p++) sum += at(g.originX + (a - 0.5) * g.cell + (p + 0.5) * h, g.originZ + (b - 0.5) * g.cell + (q + 0.5) * h);
      out[a + b * g.nx] = sum / (m * m);
    }
  return out;
}

// ---- Building a net ----

/**
 * The lookup over these roads, their corners and what leads to them. A drive's length follows from the streets: straight out from its door
 * until its whole width is past the curb.
 */
export function roadNet(stretches: readonly Stretch[], corners: readonly Corner[], drives: readonly DriveLine[], pads: readonly Pad[] = []): RoadNet {
  const pieces = new Float64Array(PIECE * (stretches.length + corners.length));
  stretches.forEach((s, k) => {
    const c = s.curve;
    const cls = CLASS_IDS.indexOf(s.cls);
    pieces.set(
      c.kind === "line" ? [KIND.line, cls, halfOf(s), 0, c.a.x, c.a.z, c.b.x, c.b.z, 1, 0, 0, 0] : [KIND.arc, cls, halfOf(s), c.r, c.c.x, c.c.z, c.mid.x, c.mid.z, Math.cos(c.sweep), Math.sin(c.sweep), 0, 0],
      k * PIECE,
    );
  });
  corners.forEach((c, k) => pieces.set([KIND.corner, CLASS_IDS.indexOf(c.cls), 0, c.r, c.c.x, c.c.z, c.mid.x, c.mid.z, Math.cos(c.sweep), Math.sin(c.sweep), c.limit, 0], (stretches.length + k) * PIECE));
  const bare = gridded(pieces, new Float64Array(0));
  const lines = new Float64Array(DRIVE * (pads.length + drives.length));
  // (Whoever only wants the pavement stops at the first that isn't plain.)
  const plain = (p: Pad) => p.kind === "asphalt" || p.kind === "track" || p.kind === "concrete" || p.kind === "gravel";
  const mark = (p: Pad) => p.kind === "clay" || p.kind === "grass" || p.kind === "chalk";
  [...pads.filter(plain), ...pads.filter((p) => p.kind === "island" || p.kind === "pool"), ...pads.filter((p) => p.kind === "stalls"), ...pads.filter(mark)].forEach((p, k) => {
    const lined = p.kind === "stalls" ? p.stall! : p.kind === "chalk" ? CHALK + p.stall! : null;
    lines.set([p.x, p.z, p.dx, p.dz, p.length, -p.half, lined ?? PAD[p.kind as keyof typeof PAD], lined === null ? (p.round ?? 0) : (p.spine ?? OPEN)], k * DRIVE);
  });
  /** From (x, z) straight out until this much on either side is past the curb; a lot's way in goes on over the gutter. */
  const out = (v: DriveLine, k: number, x: number, z: number, half: number): number => {
    const over = ROADS.driveOver + (v.lot ? STREETS.gutter : 0);
    // (In steps of 5 cm, over as many at once as its farthest edge still is from being past.)
    const step = 0.05;
    let n = 0;
    for (let more = 1; more > 0 && n * step < ROADS.driveMost; n += more) {
      let far = -Infinity;
      for (let e = -1; e <= 1; e++) far = Math.max(far, Math.min(ROADS.reach, roadDistance(bare, x + n * step * v.dx - e * half * v.dz, z + n * step * v.dz + e * half * v.dx)));
      more = far <= -over ? 0 : Math.max(1, Math.floor((far + over) / step));
    }
    if (n * step >= ROADS.driveMost) throw new Error(`driveway or walk ${k} at (${x.toFixed(1)}, ${z.toFixed(1)}) reaches no street`);
    return n * step;
  };
  drives.forEach((v, k) => {
    const w = v.walk;
    lines.set([v.x, v.z, v.dx, v.dz, out(v, k, v.x, v.z, v.half + (v.half < 1 ? 0 : STREETS.flare)), v.half, w?.off ?? 0, w?.straight ? out(v, k, v.x + w.off * v.dz, v.z - w.off * v.dx, STREETS.walkHalf) : !w && v.lot ? (v.lot === "asphalt" ? 1 : v.lot === "gravel" ? 3 : 2) : 0], (pads.length + k) * DRIVE);
  });
  return lines.length ? gridded(pieces, lines, bare) : bare;
}

/** `bare`: the same roads without their drives, if they are laid out already. */
function gridded(pieces: Float64Array, drives: Float64Array, bare?: RoadNet): RoadNet {
  const { cell, reach } = ROADS;
  /** Rough boxes round each piece's middle line, and what has to be added to them. */
  const boxes: { x0: number; z0: number; x1: number; z1: number }[] = [];
  const box = (xs: number[], zs: number[], pad: number) => boxes.push({ x0: Math.min(...xs) - pad, z0: Math.min(...zs) - pad, x1: Math.max(...xs) + pad, z1: Math.max(...zs) + pad });
  const P = pieces;
  for (let q = 0; q < P.length; q += PIECE) {
    if (P[q] === KIND.line) box([P[q + 4]!, P[q + 6]!], [P[q + 5]!, P[q + 7]!], P[q + 2]! + reach);
    else if (P[q] === KIND.corner) box([P[q + 4]!], [P[q + 5]!], P[q + 10]! / P[q + 8]!);
    else {
      // The arc's two ends, and wherever it runs straight along x or z between them: not its whole circle, which for a highway is kilometers wide.
      const [cx, cz, mx, mz, co, si, r] = [P[q + 4]!, P[q + 5]!, P[q + 6]!, P[q + 7]!, P[q + 8]!, P[q + 9]!, P[q + 3]!];
      const [xs, zs] = [[cx + r * (mx * co - mz * si), cx + r * (mx * co + mz * si)], [cz + r * (mz * co + mx * si), cz + r * (mz * co - mx * si)]];
      for (const e of [1, -1]) {
        if (e * mx >= co) xs.push(cx + e * r);
        if (e * mz >= co) zs.push(cz + e * r);
      }
      box(xs, zs, P[q + 2]! + reach);
    }
  }
  const D = drives;
  for (let q = 0; q < D.length; q += DRIVE) {
    if (D[q + 5]! < 0) {
      box([D[q]!, D[q]! + D[q + 4]! * D[q + 2]!], [D[q + 1]!, D[q + 1]! + D[q + 4]! * D[q + 3]!], (D[q + 6]! <= PAD.island || D[q + 6]! > 0 ? 1 : reach) - D[q + 5]!);
      continue;
    }
    const l = Math.max(D[q + 4]!, D[q + 7]!);
    box([D[q]!, D[q]! + l * D[q + 2]!], [D[q + 1]!, D[q + 1]! + l * D[q + 3]!], Math.max(D[q + 5]! + STREETS.flare, Math.abs(D[q + 6]!) + STREETS.walkHalf) + reach);
  }
  // (Open country may have no road at all.)
  if (!boxes.length) boxes.push({ x0: 0, z0: 0, x1: 0, z1: 0 });
  const x0 = Math.floor(Math.min(...boxes.map((b) => b.x0)) / cell) * cell;
  const z0 = Math.floor(Math.min(...boxes.map((b) => b.z0)) / cell) * cell;
  const nx = Math.ceil((Math.max(...boxes.map((b) => b.x1)) - x0) / cell);
  const nz = Math.ceil((Math.max(...boxes.map((b) => b.z1)) - z0) / cell);
  const np = P.length / PIECE;
  // Whether it comes within reach of a square: by the distance from its middle where that settles it, else by its four quarters, down to 4 m,
  // with those last ones' distance to spare.
  const comes = (x: number, z: number, h: number, dist: (x: number, z: number) => number, within: number): boolean => {
    const d = dist(x, z);
    if (d <= within) return true;
    if (d > within + h * Math.SQRT2) return false;
    if (h <= 2) return true;
    const q = h / 2;
    return comes(x - q, z - q, q, dist, within) || comes(x + q, z - q, q, dist, within) || comes(x - q, z + q, q, dist, within) || comes(x + q, z + q, q, dist, within);
  };
  /** Cell and entry, in pairs: every piece before every drive. */
  const pairs: number[] = [];
  const cells = new Int32Array(3 * nx * nz);
  // (What is laid out already: the same squares, somewhere in this grid.)
  const at0 = bare ? Math.round((bare.x0 - x0) / cell) + Math.round((bare.z0 - z0) / cell) * nx : 0;
  if (bare) for (let j = 0; j < bare.nz; j++) for (let i = 0; i < bare.nx; i++) cells[3 * (at0 + i + j * nx) + 1] = bare.cells[3 * (i + j * bare.nx) + 1]!;
  boxes.forEach((b, k) => {
    if (bare && k < np) return;
    const q = k < np ? k * PIECE : (k - np) * DRIVE;
    // (A corner by its disc: it says how far a point is only inside its wedge.)
    const dist =
      k >= np
        ? (x: number, z: number) => {
            const s = (x - D[q]!) * D[q + 2]! + (z - D[q + 1]!) * D[q + 3]!;
            const v = (x - D[q]!) * D[q + 3]! - (z - D[q + 1]!) * D[q + 2]!;
            if (D[q + 5]! < 0) return Math.hypot(Math.max(0, -s, s - D[q + 4]!), Math.max(0, Math.abs(v) + D[q + 5]!));
            const drive = Math.hypot(Math.max(0, -s, s - D[q + 4]!), Math.max(0, Math.abs(v) - D[q + 5]! - STREETS.flare));
            const [off, length] = [D[q + 6]!, D[q + 7]!];
            return off === 0 ? drive : Math.min(drive, Math.hypot(Math.max(0, -s, s - (length || WALK_OUT)), Math.max(0, Math.abs(v - off) - STREETS.walkHalf)));
          }
        : P[q] === KIND.corner
          ? (x: number, z: number) => Math.hypot(x - P[q + 4]!, z - P[q + 5]!) - P[q + 10]! / P[q + 8]!
          : (x: number, z: number) => pieceDistance(P, q, x, z);
    // (Paint and islands are only looked at where they lie.)
    const within = k < np ? (P[q] === KIND.corner ? 0 : reach) : D[q + 5]! < 0 && (D[q + 6]! > 0 || D[q + 6]! <= PAD.island) ? 1 : reach;
    for (let j = Math.max(0, Math.floor((b.z0 - z0) / cell)); j <= Math.min(nz - 1, Math.floor((b.z1 - z0) / cell)); j++)
      for (let i = Math.max(0, Math.floor((b.x0 - x0) / cell)); i <= Math.min(nx - 1, Math.floor((b.x1 - x0) / cell)); i++)
        if (comes(x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell, cell / 2, dist, within)) {
          const c = i + j * nx;
          pairs.push(c, k < np ? k : k - np);
          cells[3 * c + (k < np ? 1 : 2)]!++;
        }
  });
  const list = new Int32Array(pairs.length / 2 + (bare ? bare.list.length : 0));
  const next = new Int32Array(nx * nz);
  for (let c = 0, at = 0; c < nx * nz; c++) {
    cells[3 * c] = next[c] = at;
    at += cells[3 * c + 1]! + cells[3 * c + 2]!;
  }
  if (bare)
    for (let j = 0; j < bare.nz; j++)
      for (let i = 0; i < bare.nx; i++) {
        const from = bare.cells[3 * (i + j * bare.nx)]!;
        for (let k = 0; k < bare.cells[3 * (i + j * bare.nx) + 1]!; k++) list[next[at0 + i + j * nx]!++] = bare.list[from + k]!;
      }
  for (let k = 0; k < pairs.length; k += 2) list[next[pairs[k]!]!++] = pairs[k + 1]!;
  return { pieces, drives, x0, z0, nx, nz, cells, list };
}
