/**
 * Pass-through check (Spec 10 IMP-01, IMP-15, IMP-16; Spec 09 slabs): watches every debris
 * piece step by step and reports any that go through a standing wall or roof, into a slab
 * (foundation), or below the ground.
 *
 * The geometry here is written independently of the impact code it checks (src/core/impact):
 * a house is the box |x| ≤ W/2, |z| ≤ D/2 from the slab top to the eaves under its two roof
 * planes, in the house frame (yaw, plus any shift off its foundation); its slab is the
 * foundation footprint (0.3 m wider than the walls each side) up to the slab top.
 *
 * Only certain violations are reported: a crossing counts only where the panel, gable or roof
 * section it crosses still stands (a broken pane, failed garage door, failed wall panel, failed
 * deck or bay is an opening anywhere on that panel or section). Detailed houses are judged
 * only while intact (DOD ≤ 2), where nothing is open.
 *
 * A two-story home (Spec 22) is the same box, its walls in two rows: windows, panels and the
 * garage door open only their own story, and its upper floor is a surface of its own, crossed
 * from above or below, with a rim round it that stands while it does.
 */
import { slabHalf } from "../core/impact/envelope";
import { BLOCK_TYPES, GLASS_SILL } from "../config/blockTypes";
import { LAYOUT, TWO_STORY } from "../config/buildings";
import { roundPlanes, roundSurfaceAt } from "../core/blocks/round";
import { noParapet } from "../core/blocks/types";
import type { BlockBuilding } from "../core/blocks/types";
import { SLAB_TOP } from "../config/structure";
import type { Building } from "../core/damage/types";
import type { Vec3 } from "../core/math/vec";
import { qconj, qrot } from "../core/structure/framing";
import type { Framing, Member } from "../core/structure/framing";

/** Slab overhang past the walls on each side (m, as drawn; Spec 10). */

/** Tolerances (m): a piece resting on a surface sits at most this far into it. */
const TOL = 0.02;

export type ViolationKind = "through wall" | "through roof" | "out through wall" | "out through roof" | "through floor" | "inside slab" | "below ground";

export interface Violation {
  kind: ViolationKind;
  /** The piece's key (one piece can be reported on several steps). */
  key: string;
  /** What moved: "debris" (component debris), "rubble", or "member" (detail zone). */
  source: string;
  label: string;
  house: number;
  time: number;
  /** Where, house-local (m). */
  at: Vec3;
  /** Depth into the slab or below ground (m), or the crossing's surface. */
  detail: string;
  /** House that shed the piece, if known. */
  from?: number;
}

export interface Tracked {
  key: string;
  source: string;
  label: string;
  pos: Vec3;
  /** House the piece belongs to (detail members: their own house, judged against its slab only). */
  own?: number;
  /** House that shed it (for the report). */
  from?: number;
}

/** A shape's point nearest `p`, in the member's frame (a prism's by its middle), and how far that is. */
function nearestOn(s: Member["collision"][number], p: Vec3): { p: Vec3; d: number } {
  const l = qrot(qconj(s.q), { x: p.x - s.pos.x, y: p.y - s.pos.y, z: p.z - s.pos.z });
  const within = (v: number, size: number) => Math.max(-size / 2, Math.min(size / 2, v));
  const side = s.tri?.mirror ? -1 : 1;
  const [u, v] = [(side * l.x) / s.size[0], l.y / s.size[1]];
  const z = within(l.z, s.size[2]);
  const n = !s.tri
    ? { x: within(l.x, s.size[0]), y: within(l.y, s.size[1]), z }
    : u >= 0 && v >= 0 && u + v <= 1
      ? { x: l.x, y: l.y, z }
      : { x: (side * s.size[0]) / 3, y: s.size[1] / 3, z };
  const o = qrot(s.q, n);
  return { p: { x: s.pos.x + o.x, y: s.pos.y + o.y, z: s.pos.z + o.z }, d: Math.hypot(n.x - l.x, n.y - l.y, n.z - l.z) };
}
/** Is a point (the member's frame) on the member, to within a millimetre? */
export const onSolid = (m: Member, p: Vec3): boolean => m.collision.some((s) => nearestOn(s, p).d < 1e-3);

/** The point each member is watched by, in its own frame: null for its origin, else the nearest point that is on it (a plate
 *  with a doorway in it or a notched sheet has its origin in the gap, up to 2 m from anything solid; Spec 10 v0.26). */
const points = new WeakMap<Framing, (Vec3 | null)[]>();
function pointsOf(f: Framing): (Vec3 | null)[] {
  let p = points.get(f);
  if (p) return p;
  const zero = { x: 0, y: 0, z: 0 };
  p = f.members.map((m) => (!m.collision.length || onSolid(m, zero) ? null : m.collision.map((s) => nearestOn(s, zero)).reduce((a, b) => (b.d < a.d ? b : a)).p));
  points.set(f, p);
  return p;
}

/** A detailed house's members that have moved (`stamps`) and aren't gone, each at the point it is watched by. `i`: the house's index. */
export function membersAt(i: number, h: { building: Building; framing: Framing; poses: ArrayLike<number> }, stamps: ArrayLike<number>): Tracked[] {
  const out: Tracked[] = [];
  const on = pointsOf(h.framing);
  for (let m = 0; m < stamps.length; m++) {
    const o = m * 7;
    if (!stamps[m] || h.poses[o + 1]! < -1000) continue; // never moved; lost or never built
    const pos = { x: h.poses[o]!, y: h.poses[o + 1]!, z: h.poses[o + 2]! };
    if (on[m]) {
      const d = qrot([h.poses[o + 3]!, h.poses[o + 4]!, h.poses[o + 5]!, h.poses[o + 6]!], on[m]!);
      pos.x += d.x;
      pos.y += d.y;
      pos.z += d.z;
    }
    out.push({ key: `m${i}:${m}`, source: "member", label: h.framing.members[m]!.kind, own: h.building.id, pos });
  }
  return out;
}

/** A house in its local frame. */
interface Frame {
  b: Building;
  c: number;
  s: number;
  ox: number;
  oz: number;
  hw: number;
  hd: number;
  eave: number;
  rise: number;
}

const frames = new WeakMap<Building, Frame & { planes: { n: Vec3; d: number; tag: PlaneTag; len: number }[] }>();
/** A house's frame and planes, cached (a shift off the foundation changes them: rebuilt then). */
function frameOf(b: Building): Frame & { planes: { n: Vec3; d: number; tag: PlaneTag; len: number }[] } {
  const f = frames.get(b);
  if (f && f.ox === b.x + (b.shift?.x ?? 0) && f.oz === b.z + (b.shift?.z ?? 0)) return f;
  const g = frame(b);
  const out = { ...g, planes: planes(g).map((p) => ({ ...p, len: Math.hypot(p.n.x, p.n.y, p.n.z) })) };
  frames.set(b, out);
  return out;
}

function frame(b: Building): Frame {
  return {
    b,
    c: Math.cos(b.yaw),
    s: Math.sin(b.yaw),
    ox: b.x + (b.shift?.x ?? 0),
    oz: b.z + (b.shift?.z ?? 0),
    hw: b.width / 2,
    hd: b.depth / 2,
    eave: SLAB_TOP + b.wallHeight,
    rise: b.roofRise,
  };
}

function local(f: Frame, p: Vec3, ox = f.ox, oz = f.oz): Vec3 {
  const dx = p.x - ox;
  const dz = p.z - oz;
  return { x: dx * f.c - dz * f.s, y: p.y, z: dx * f.s + dz * f.c };
}

/** Planes of the solid as n·p ≤ d (local), with what they are. */
type PlaneTag = { face: number } | { roof: -1 | 1 } | { floor: true };
function planes(f: Frame): { n: Vec3; d: number; tag: PlaneTag }[] {
  const k = f.rise / f.hd;
  return [
    { n: { x: 1, y: 0, z: 0 }, d: f.hw, tag: { face: 0 } },
    { n: { x: 0, y: 0, z: 1 }, d: f.hd, tag: { face: 1 } },
    { n: { x: -1, y: 0, z: 0 }, d: f.hw, tag: { face: 2 } },
    { n: { x: 0, y: 0, z: -1 }, d: f.hd, tag: { face: 3 } },
    // y + k·|z| ≤ eave + rise, one plane per slope.
    { n: { x: 0, y: 1, z: k }, d: f.eave + f.rise, tag: { roof: 1 } },
    { n: { x: 0, y: 1, z: -k }, d: f.eave + f.rise, tag: { roof: -1 } },
    { n: { x: 0, y: -1, z: 0 }, d: -SLAB_TOP, tag: { floor: true } },
  ];
}

/** Segment a→b (local) against the solid: the entry and exit planes and points, if it meets it. */
function clip(f: ReturnType<typeof frameOf>, a: Vec3, b: Vec3): { tIn: number; tOut: number; inTag: PlaneTag | null; outTag: PlaneTag | null } | null {
  let tIn = 0;
  let tOut = 1;
  let inTag: PlaneTag | null = null;
  let outTag: PlaneTag | null = null;
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  for (const pl of f.planes) {
    const num = pl.d - (pl.n.x * a.x + pl.n.y * a.y + pl.n.z * a.z);
    const den = pl.n.x * d.x + pl.n.y * d.y + pl.n.z * d.z;
    if (Math.abs(den) < 1e-12) {
      if (num < 0) return null; // parallel and outside
      continue;
    }
    const t = num / den;
    if (den < 0) {
      if (t > tIn) {
        tIn = t;
        inTag = pl.tag;
      }
    } else if (t < tOut) {
      tOut = t;
      outTag = pl.tag;
    }
    if (tIn > tOut) return null;
  }
  return { tIn, tOut, inTag, outTag };
}

/** Is the surface at local point l on plane `tag` still standing (no opening there)? */
function standing(b: Building, tag: PlaneTag, l: Vec3, eave: number): boolean {
  if (b.floor && "face" in tag) {
    // Near a story's edge, either reading being open counts (never a false alarm).
    for (const dy of [-EDGE, 0, EDGE]) if (!wallStands(b, tag, { ...l, y: l.y + dy }, eave)) return false;
    return true;
  }
  return wallStands(b, tag, l, eave);
}

/** The upper floor's top and underside, above the ground (m). */
const FLOOR_TOP = SLAB_TOP + TWO_STORY.storyHeight;
const FLOOR_UNDER = FLOOR_TOP - TWO_STORY.floorDepth;

function wallStands(b: Building, tag: PlaneTag, l: Vec3, eave: number): boolean {
  if ("floor" in tag) return true;
  if ("roof" in tag) {
    const oh = LAYOUT.overhang;
    const colW = (b.width + 2 * oh) / b.nx;
    const col = Math.min(b.nx - 1, Math.max(0, Math.floor((l.x + b.width / 2 + oh) / colW)));
    if (b.bays[col]?.failed) return false;
    const row = Math.abs(l.z) > (b.depth / 2 + oh) / 2 ? 0 : 1;
    const sec = b.sections.find((s) => s.col === col && s.slope === tag.roof && s.row === row);
    return !sec?.deck;
  }
  // Walls (and gables above the eaves on end faces): the panel at this position along the
  // face, whichever way `u` runs (an opening under either reading counts: never a false alarm).
  const u = tag.face === 0 || tag.face === 2 ? l.z : l.x;
  const low = !!b.floor && l.y < FLOOR_TOP;
  if (low && l.y > FLOOR_UNDER) return !b.floor!.failed;
  const near = b.panels
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.face === tag.face && !!p.ground === low && (Math.abs(u - p.u) <= p.len / 2 + 1e-6 || Math.abs(-u - p.u) <= p.len / 2 + 1e-6));
  if (!near.length) return false; // can't place it: don't accuse
  // A gable (above the eaves on an end face) goes with its end roof bay and stands on the whole
  // end wall: it's gone once the bay or any panel on that face has fallen (as drawn, Spec 10).
  if (l.y > eave && (tag.face === 0 || tag.face === 2)) {
    const col = tag.face === 0 ? b.nx - 1 : 0;
    if (b.bays[col]?.failed || b.panels.some((p) => p.face === tag.face && p.failed)) return false;
  }
  for (const { p, i } of near) {
    if (p.failed) return false;
    if (l.y <= eave) {
      // A pane broken by a debris hit this step is open, though the house records it at its
      // next damage evaluation (Spec 10 timing).
      if (b.panes.some((q, k) => q.panel === i && (q.failed || b.impacts.some((m) => m.surface === "pane" && m.index === k && m.broke)))) return false;
      // A detailed house's panes as the town's debris meets them: its stand-in (Spec 10 v0.7),
      // where a debris hit breaks a pane at once (the detail engine breaks it a step later).
      const si = b.detail ? b.standIn : undefined;
      if (si && si.panes.some((q, k) => q.panel === i && (q.failed || si.impacts.some((m) => m.surface === "pane" && m.index === k && m.broke)))) return false;
      if (b.garage && b.garage.panel === i && b.garage.failed) return false;
    }
  }
  return true;
}

/** How far outside an opening a piece's center may pass and still be going through it (m): the
 *  physics judges the opening where the piece touches the wall, a step's drift before its center. */
const EDGE = 0.05;
/** A spire is a solid 3.4 m across, not a plate: a body whose middle gets this deep into it (m) went
 *  through. A fast thin sheet can sink up to 16 cm into its sharp edge before the contact pushes it back
 *  out the way it came. */
const SPIRE_DEEP = 0.2;

/** The same for a bin or silo (Spec 25): its sides, slopes and dent, each where it is the solid's own face. */
function crossesRound(b: BlockBuilding, a: Vec3, c: Vec3): { kind: ViolationKind; at: Vec3; detail: string } | null {
  const planes = roundPlanes(b);
  const far = (l: Vec3, i: number) => planes[i]!.n.x * l.x + planes[i]!.n.y * l.y + planes[i]!.n.z * l.z - planes[i]!.d;
  for (let i = 0; i < planes.length; i++) {
    if (i === 4) continue;
    const p = far(a, i);
    const q = far(c, i);
    if (p * q >= 0 || Math.abs(p) <= TOL || Math.abs(q) <= TOL) continue;
    const u = p / (p - q);
    const l = { x: a.x + (c.x - a.x) * u, y: a.y + (c.y - a.y) * u, z: a.z + (c.z - a.z) * u };
    if (l.y < 0 || planes.some((_, k) => k !== i && k !== 4 && far(l, k) > -TOL)) continue;
    const s = roundSurfaceAt(b, i, l);
    if (s.kind === "opening") continue;
    const roof = s.kind === "roof";
    return { kind: p > 0 ? (roof ? "through roof" : "through wall") : roof ? "out through roof" : "out through wall", at: l, detail: `${roof ? "roof" : "wall"} plane ${i}` };
  }
  return null;
}

/** The part of a typed building (Spec 22) that a move from `a` to `c` (its local frame) went
 *  through while it stood, or null. Every flat part is tested by itself: the four walls (their
 *  openings left out) story by story, parapets, roof cells (a gable's slopes and its ends), floors,
 *  the walls between shops, a spire, and the piers and floor of a mobile home. */
function crossesBlock(b: BlockBuilding, a: Vec3, c: Vec3): { kind: ViolationKind; at: Vec3; detail: string } | null {
  const T = BLOCK_TYPES[b.type];
  const top = b.height + T.parapet;
  if (b.rolledAt >= 0 || Math.min(a.y, c.y) > Math.max(top, b.height + b.rise, b.height + (T.spire?.height ?? 0))) return null;
  if (T.round) return crossesRound(b, a, c);
  const pieces: { kind: ViolationKind; at: Vec3; detail: string }[] = [];
  /** Where the move crosses `axis` = `at`, if it gets more than TOL past it on both sides. */
  const cross = (axis: "x" | "y" | "z", at: number): Vec3 | null => {
    const p = a[axis] - at;
    const q = c[axis] - at;
    if (p * q >= 0 || Math.abs(p) <= TOL || Math.abs(q) <= TOL) return null;
    const u = p / (p - q);
    return { x: a.x + (c.x - a.x) * u, y: a.y + (c.y - a.y) * u, z: a.z + (c.z - a.z) * u };
  };
  const open = (i: number, bit: number, surface: string) => (b.bayState[i]! & bit) !== 0 || b.impacts.some((m) => m.surface === surface && m.index === i && m.broke);
  for (const [face, axis, at] of [[0, "x", b.width / 2], [1, "z", b.depth / 2], [2, "x", -b.width / 2], [3, "z", -b.depth / 2]] as const) {
    const l = cross(axis, at);
    if (!l || l.y < 0) continue;
    const kind = Math.abs(a[axis]) > Math.abs(at) ? "through wall" : "out through wall";
    if (T.onRoof && l.y < b.floorY) continue; // the building under it answers for that
    if (l.y < b.floorY - TOL) {
      if (Math.abs(axis === "x" ? l.z : l.x) < (axis === "x" ? b.depth : b.width) / 2) pieces.push({ kind, at: l, detail: `piers on face ${face}` });
      continue;
    }
    if (b.rise > 0 && l.y > b.height) {
      // A gable's end, under its slopes.
      if (axis !== "x" || l.y > b.height + b.rise * (1 - Math.abs(l.z) / (b.depth / 2)) - TOL) continue;
      const cell = b.cells.findIndex((k) => k.story === 0 && k.ix === (at > 0 ? b.nx - 1 : 0) && k.z * l.z >= 0);
      if (cell >= 0 && !(b.cellState[cell]! & 8)) pieces.push({ kind, at: l, detail: `gable on face ${face}` });
      continue;
    }
    if (l.y > top) continue;
    // Along the face: its bays run toward +z on 0, −x on 1, −z on 2, +x on 3.
    const u = face === 0 ? l.z : face === 1 ? -l.x : face === 2 ? -l.z : l.x;
    const i = b.bays.findIndex((w) => w.face === face && Math.abs(u - w.u) <= w.len / 2 && (l.y < w.y0 + b.storyHeight || w.story === 0) && l.y >= w.y0 - TOL);
    if (i < 0) continue;
    const w = b.bays[i]!;
    const st = b.bayState[i]!;
    // Over the wall's (or its parapet's) top edge, a piece on it at most TOL into it: not through it.
    const bare = noParapet(w, st);
    if (l.y > (bare ? b.height : top) - TOL) continue;
    // Through its own opening only: not beside, over or under it.
    const inside = (half: number, y0: number, y1: number) => Math.abs(u - w.u) <= half + EDGE && l.y >= y0 - EDGE && l.y <= y1 + EDGE;
    const pane = T.shopFront && !b.plain && face === 3 && w.story === b.stories - 1 ? T.shopFront : T.glass;
    const opening =
      (w.glass && open(i, 2, "glass") && inside(w.glassArea / pane.height / 2, w.y0 + (pane.sill ?? GLASS_SILL), w.y0 + (pane.sill ?? GLASS_SILL) + pane.height)) ||
      (w.gate && open(i, 4, "door") && l.y <= w.y0 + w.gate.size.height + EDGE && u - w.u >= w.gate.from - EDGE && u - w.u <= w.gate.to + EDGE) ||
      (w.door && !w.gate && open(i, 4, "door") && inside(T.door.width / 2, w.y0, w.y0 + T.door.height));
    const stands = !(st & 1) && (l.y > b.height ? !bare : !opening);
    if (stands) pieces.push({ kind, at: l, detail: l.y > b.height ? "parapet" : `wall on face ${face}` });
  }
  // The flat roof, and each floor (its top, and its underside 0.3 m down: either is a crossing).
  const flat = (y: number, story: number, gone: number, what: string) => {
    const r = cross("y", y);
    if (!r || Math.abs(r.x) >= b.width / 2 || Math.abs(r.z) >= b.depth / 2) return;
    const cell = b.cells.findIndex((k) => k.story === story && Math.abs(r.x - k.x) <= b.width / b.nx / 2 && Math.abs(r.z - k.z) <= b.depth / b.nz / 2);
    if (cell >= 0 && !(b.cellState[cell]! & gone)) pieces.push({ kind: a.y > c.y ? "through roof" : "out through roof", at: r, detail: `${what} cell ${cell}` });
  };
  if (!b.rise) flat(b.height, 0, 2 | 8, "roof");
  for (let story = 1; story < b.stories; story++) flat(b.floorY + (b.stories - story) * b.storyHeight, story, 8, "floor");
  if (b.floorY > 0 && !T.onRoof) {
    const r = a.y > c.y ? cross("y", b.floorY) : null;
    if (r && Math.abs(r.x) < b.width / 2 && Math.abs(r.z) < b.depth / 2) pieces.push({ kind: "through roof", at: r, detail: "mobile home floor" });
  }
  if (b.rise > 0) {
    const k = b.rise / (b.depth / 2);
    const m = Math.hypot(1, k);
    for (const side of [1, -1]) {
      const over = (p: Vec3) => (p.y + side * k * p.z - b.height - b.rise) / m;
      const p = over(a);
      const q = over(c);
      if (p * q >= 0 || Math.abs(p) <= TOL || Math.abs(q) <= TOL) continue;
      const u = p / (p - q);
      const r = { x: a.x + (c.x - a.x) * u, y: a.y + (c.y - a.y) * u, z: a.z + (c.z - a.z) * u };
      if (r.z * side < 0 || Math.abs(r.z) >= b.depth / 2 || Math.abs(r.x) >= b.width / 2) continue;
      const cell = b.cells.findIndex((e) => e.story === 0 && Math.abs(r.x - e.x) <= b.width / b.nx / 2 && e.z * side > 0);
      if (cell >= 0 && !(b.cellState[cell]! & (2 | 8))) pieces.push({ kind: p > 0 ? "through roof" : "out through roof", at: r, detail: `roof slope cell ${cell}` });
    }
  }
  if (T.spire && !b.spireDown) {
    // A square pyramid: inside where it is within its half width at that height.
    const s = T.spire;
    const depth = (p: Vec3) => Math.min(p.y - b.height, (s.width / 2) * (1 - (p.y - b.height) / s.height) - Math.max(Math.abs(p.x), Math.abs(p.z)));
    for (let k = 1; k < 40; k++) {
      const p = { x: a.x + ((c.x - a.x) * k) / 40, y: a.y + ((c.y - a.y) * k) / 40, z: a.z + ((c.z - a.z) * k) / 40 };
      if (depth(p) <= SPIRE_DEEP || depth(a) > 0) continue;
      pieces.push({ kind: "through wall", at: p, detail: "spire" });
      break;
    }
  }
  b.crossWalls.forEach((w, i) => {
    const l = b.crossDown[i] ? null : cross("x", w.x);
    if (l && l.y > w.y0 && l.y < w.y0 + b.storyHeight && Math.abs(l.z) < b.depth / 2) pieces.push({ kind: "through wall", at: l, detail: `wall between shops ${i}` });
  });
  return pieces[0] ?? null;
}

export class PassThroughMonitor {
  readonly violations: Violation[] = [];
  /** Observations made (piece-steps). */
  checked = 0;
  private readonly last = new Map<string, Vec3 & { t: number }>();
  /** Where each shifted house's frame stood since when (a shift moves the house and what it
   *  carries: a move is judged relative to the house as it stood at each end). */
  private readonly moves = new Map<Building | BlockBuilding, { from: number; ox: number; oz: number }[]>();
  private readonly grid = new Map<string, Building[]>();
  private readonly blockGrid = new Map<string, BlockBuilding[]>();
  private readonly cell = 50;

  constructor(
    private readonly buildings: readonly Building[],
    private readonly blocks: readonly BlockBuilding[] = [],
  ) {
    this.index();
  }

  /** Buildings in the grids so far: in a generated town more join on the way. */
  private indexed = 0;
  private indexedBlocks = 0;
  private index(): void {
    for (; this.indexedBlocks < this.blocks.length; this.indexedBlocks++) {
      const b = this.blocks[this.indexedBlocks]!;
      // (As far as it is looked at below.)
      const r = Math.hypot(b.width, b.depth) / 2 + 5;
      for (let i = Math.floor((b.x - r) / this.cell); i <= Math.floor((b.x + r) / this.cell); i++)
        for (let j = Math.floor((b.z - r) / this.cell); j <= Math.floor((b.z + r) / this.cell); j++) {
          const k = `${i},${j}`;
          (this.blockGrid.get(k) ?? this.blockGrid.set(k, []).get(k)!).push(b);
        }
    }
    for (; this.indexed < this.buildings.length; this.indexed++) {
      const b = this.buildings[this.indexed]!;
      const r = Math.hypot(b.width, b.depth) / 2 + 2;
      for (let i = Math.floor((b.x - r) / this.cell); i <= Math.floor((b.x + r) / this.cell); i++)
        for (let j = Math.floor((b.z - r) / this.cell); j <= Math.floor((b.z + r) / this.cell); j++) {
          const k = `${i},${j}`;
          (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(b);
        }
    }
  }

  private near(p: Vec3): Building[] {
    return this.grid.get(`${Math.floor(p.x / this.cell)},${Math.floor(p.z / this.cell)}`) ?? [];
  }

  /** Judge each piece's move since its last observation. */
  observe(time: number, pieces: readonly Tracked[], opts: { moveChecks?: boolean } = {}): void {
    const moveChecks = opts.moveChecks ?? true;
    this.index();
    for (const b of [...this.buildings, ...this.blocks]) {
      if (!b.shift && !this.moves.has(b)) continue;
      const ox = b.x + (b.shift?.x ?? 0);
      const oz = b.z + (b.shift?.z ?? 0);
      const m = this.moves.get(b) ?? this.moves.set(b, [{ from: -Infinity, ox: b.x, oz: b.z }]).get(b)!;
      const cur = m[m.length - 1]!;
      if (cur.ox !== ox || cur.oz !== oz) m.push({ from: time, ox, oz });
    }
    for (const t of pieces) {
      this.checked++;
      const p = t.pos;
      const prev = this.last.get(t.key);
      this.last.set(t.key, { x: p.x, y: p.y, z: p.z, t: time });
      if (p.y < -TOL) this.add("below ground", t, -1, time, p, `${(-p.y).toFixed(2)} m down`);
      if (prev && moveChecks)
        for (const b of this.blockGrid.get(`${Math.floor(p.x / this.cell)},${Math.floor(p.z / this.cell)}`) ?? []) {
          const R = Math.hypot(b.width, b.depth) / 2 + 5;
          if (Math.abs(p.x - b.x) > R || Math.abs(p.z - b.z) > R) continue;
          const c = Math.cos(b.yaw);
          const s = Math.sin(b.yaw);
          const at = (q: Vec3, o: { ox: number; oz: number }): Vec3 => ({ x: (q.x - o.ox) * c - (q.z - o.oz) * s, y: q.y, z: (q.x - o.ox) * s + (q.z - o.oz) * c });
          const m = this.moves.get(b) ?? [{ from: -Infinity, ox: b.x, oz: b.z }];
          const now = m[m.length - 1]!;
          let was = now;
          for (let k = m.length - 1; k > 0 && m[k]!.from > prev.t; k--) was = m[k - 1]!;
          const v = crossesBlock(b, at(prev, was), at(p, now));
          if (v) this.add(v.kind, t, b.id, time, v.at, v.detail);
        }
      const cands = new Set(this.near(p));
      if (prev && moveChecks) for (const b of this.near(prev)) cands.add(b);
      for (const b of cands) {
        const f = frameOf(b);
        // Foundation: the slab stays at the house's site (it doesn't shift).
        const s = local(f, p, b.x, b.z);
        // The slab as built: 0.3 m past the walls for component houses, flush with the wall
        // frames for detailed ones (Spec 10 slabHalf).
        const sh = slabHalf(b);
        /** Is a point of the house's (as `l`) over the slab, by more than TOL? */
        const onSlab = (l: Vec3) => {
          const w = local(f, { x: f.ox + l.x * f.c + l.z * f.s, y: l.y, z: f.oz - l.x * f.s + l.z * f.c }, b.x, b.z);
          return Math.abs(w.x) < sh.x - TOL && Math.abs(w.z) < sh.z - TOL;
        };
        // (Its sides by the same tolerance as its top.)
        if (Math.abs(s.x) < sh.x - TOL && Math.abs(s.z) < sh.z - TOL && p.y < SLAB_TOP - TOL && p.y > -1) {
          this.add("inside slab", t, b.id, time, s, `${(SLAB_TOP - p.y).toFixed(2)} m below the slab top`);
        }
        // (Its own walls it tore off from: only the slab stops it for certain.)
        if (b.id === t.own) continue;
        if (!prev || !moveChecks) continue;
        // Walls and roof of a house that has them.
        if (b.sweep.failed || (b.detail && b.dod > 2)) continue;
        // The house as it stood at the last observation (it may have shifted since).
        const m = this.moves.get(b);
        let o = m ? m[m.length - 1]! : null;
        if (m) for (let k = m.length - 1; k >= 0 && m[k]!.from > prev.t; k--) o = m[k - 1] ?? o;
        const a = o ? local(f, prev, o.ox, o.oz) : local(f, prev);
        const c = local(f, p);
        // A two-story home's upper floor: more than TOL past it on both sides.
        if (b.floor && !b.floor.failed && Math.min(Math.abs(a.y - FLOOR_TOP), Math.abs(c.y - FLOOR_TOP)) > TOL && a.y > FLOOR_TOP !== c.y > FLOOR_TOP) {
          const u = (a.y - FLOOR_TOP) / (a.y - c.y);
          const l = { x: a.x + (c.x - a.x) * u, y: FLOOR_TOP, z: a.z + (c.z - a.z) * u };
          if (Math.abs(l.x) < f.hw - TOL && Math.abs(l.z) < f.hd - TOL) this.add("through floor", t, b.id, time, l, a.y > c.y ? "down" : "up");
        }
        const hit = clip(f, a, c);
        if (!hit) continue;
        const at = (u: number) => ({ x: a.x + (c.x - a.x) * u, y: a.y + (c.y - a.y) * u, z: a.z + (c.z - a.z) * u });
        // Only a real crossing: the path gets more than TOL inside (not a graze along a plane).
        if (depthInside(f, at((hit.tIn + hit.tOut) / 2)) <= TOL) continue;
        // Entered through a standing surface (from outside: the segment starts outside).
        // (Not off the floor it lay on, up to TOL into it, nor down onto it that far.)
        if (hit.inTag && hit.tIn > 0 && !("floor" in hit.inTag && a.y > SLAB_TOP - TOL)) {
          const l = at(hit.tIn);
          // Up through the floor only where the slab is (a shifted house stands partly on bare
          // ground), as for leaving below.
          const bare = "floor" in hit.inTag && !onSlab(l);
          if (!bare && standing(b, hit.inTag, l, f.eave)) this.add("roof" in hit.inTag ? "through roof" : "through wall", t, b.id, time, l, describe(hit.inTag));
        }
        // Left through a standing surface (debris inside a house stays in until an opening).
        if (hit.outTag && hit.tOut < 1 && !("floor" in hit.outTag && c.y > SLAB_TOP - TOL)) {
          const l = at(hit.tOut);
          // The floor is the slab top only where the slab is: a house shifted off its
          // foundation stands partly on the bare ground (Spec 03 shift, Spec 10 slabs).
          if ("floor" in hit.outTag && !onSlab(l)) continue;
          if (standing(b, hit.outTag, l, f.eave)) this.add("roof" in hit.outTag ? "out through roof" : "out through wall", t, b.id, time, l, describe(hit.outTag));
        }
      }
    }
  }

  private add(kind: ViolationKind, t: Tracked, house: number, time: number, at: Vec3, detail: string): void {
    this.violations.push({ kind, key: t.key, source: t.source, label: t.label, house, time, at, detail, from: t.from });
  }

  /** Counts by source and kind, and a few examples of each. */
  summary(examples = 3): { counts: Record<string, number>; pieces: Record<string, number>; examples: Violation[] } {
    const counts: Record<string, number> = {};
    const keys = new Map<string, Set<string>>();
    const shown = new Map<string, number>();
    const ex: Violation[] = [];
    for (const v of this.violations) {
      const k = `${v.source}: ${v.kind}`;
      counts[k] = (counts[k] ?? 0) + 1;
      (keys.get(k) ?? keys.set(k, new Set()).get(k)!).add(v.key);
      if ((shown.get(k) ?? 0) < examples) {
        shown.set(k, (shown.get(k) ?? 0) + 1);
        ex.push(v);
      }
    }
    const pieces: Record<string, number> = {};
    for (const [k, s] of keys) pieces[k] = s.size;
    return { counts, pieces, examples: ex };
  }
}

/** How far a local point is inside the solid (m; negative outside). */
function depthInside(f: ReturnType<typeof frameOf>, l: Vec3): number {
  let d = Infinity;
  for (const pl of f.planes) d = Math.min(d, (pl.d - (pl.n.x * l.x + pl.n.y * l.y + pl.n.z * l.z)) / pl.len);
  return d;
}

function describe(tag: PlaneTag): string {
  if ("roof" in tag) return tag.roof > 0 ? "back roof slope" : "front roof slope";
  if ("floor" in tag) return "floor";
  return ["+X end wall", "back wall", "−X end wall", "front wall"][tag.face]!;
}
