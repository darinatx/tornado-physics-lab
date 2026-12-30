/**
 * Debris against typed buildings (Spec 22, Debris; Spec 10's rules): the block as a solid (walls
 * under a flat or a pitched roof), what stands at each point of it, and what a hit does. Parapets,
 * the walls between shops and the floors are thin plates checked by themselves, and so is a spire.
 */
import { BLOCK_TYPES, GLASS_SILL } from "../../config/blockTypes";
import type { BlockPart } from "../../config/blockTypes";
import { IMPACT } from "../../config/impacts";
import { faceTangent, LOCAL_NORMALS } from "../damage/layout";
import { glassOf } from "./layout";
import { clipSolid, dirToWorld, pointToWorld, staysOut, toLocal } from "../impact/envelope";
import type { EnvelopeHit, Extent, Plane } from "../impact/envelope";
import { canPerforate, componentThreshold, drawThreshold, impulseForce } from "../impact/impact";
import type { Missile } from "../impact/impact";
import type { Vec3 } from "../math/vec";
import { heapTop, inRound, isRound, roofOn, roundBayAt, roundPlanes, roundSurfaceAt } from "./round";
import { BAY, CELL, noParapet } from "./types";
import type { BlockBuilding, BlockImpact, BlockSurface } from "./types";

export type BlockHit = Omit<EnvelopeHit<BlockSurface>, "plane"> & { plane: number };

/** (A bin's or silo's planes are its own: `round.ts`.) Plane ids past the solid's own (0–3 the faces, 4 the ground, 5 the roof, or 5 and 6 a pitched
 *  one's slopes): a parapet's and a spire's is this plus its face, a cross wall's this plus its index. */
export const ROOF_PLANE = 5;
export const PARAPET_PLANE = 7;
export const SPIRE_PLANE = 11;
export const FLOOR_PLANE = 15;
export const CROSS_PLANE = 16;
export const isRoofPlane = (plane: number): boolean => plane === ROOF_PLANE || plane === ROOF_PLANE + 1;
/** `floorCellUnder`: a mobile home's floor on its piers, and nothing. */
export const BASE_CELL = -2;
/** Thickness of a floor (m). */
export const FLOOR_T = 0.3;

const OPEN: BlockSurface = { kind: "opening", index: -1 };

/** A penthouse (Spec 22 v1.11): what is under it is the building it stands on. */
const onRoof = (b: Pick<BlockBuilding, "type">): boolean => !!BLOCK_TYPES[b.type].onRoof;
/** A mobile home's piers and floor hold it up. */
const onPiers = (b: Pick<BlockBuilding, "type" | "floorY">): boolean => b.floorY > 0 && !onRoof(b);

const planeCache = new WeakMap<BlockBuilding, Plane[]>();
export function blockPlanes(b: BlockBuilding): Plane[] {
  if (isRound(b)) return roundPlanes(b);
  let p = planeCache.get(b);
  if (!p) {
    const k = b.rise / (b.depth / 2);
    const m = Math.hypot(1, k);
    p = [
      { n: { x: 1, y: 0, z: 0 }, d: b.width / 2 },
      { n: { x: 0, y: 0, z: 1 }, d: b.depth / 2 },
      { n: { x: -1, y: 0, z: 0 }, d: b.width / 2 },
      { n: { x: 0, y: 0, z: -1 }, d: b.depth / 2 },
      { n: { x: 0, y: -1, z: 0 }, d: 0 },
      ...(b.rise > 0
        ? [{ n: { x: 0, y: 1 / m, z: k / m }, d: (b.height + b.rise) / m }, { n: { x: 0, y: 1 / m, z: -k / m }, d: (b.height + b.rise) / m }]
        : [{ n: { x: 0, y: 1, z: 0 }, d: b.height }]),
      // A penthouse's foot, on the roof that carries it.
      ...(onRoof(b) ? [{ n: { x: 0, y: -1, z: 0 }, d: -b.floorY }] : []),
    ];
    planeCache.set(b, p);
  }
  return p;
}

const sidesCache = new WeakMap<BlockBuilding, Plane[]>();
/** Its four walls' planes. */
function sidesOf(b: BlockBuilding): Plane[] {
  let p = sidesCache.get(b);
  if (!p) sidesCache.set(b, (p = blockPlanes(b).slice(0, 4)));
  return p;
}

const spireCache = new WeakMap<BlockBuilding, Plane[]>();
/** A spire's four sides; its foot stands on the roof. */
function spirePlanes(b: BlockBuilding): Plane[] {
  let p = spireCache.get(b);
  if (!p) {
    const s = BLOCK_TYPES[b.type].spire!;
    const k = s.width / 2 / s.height;
    const m = Math.hypot(1, k);
    const d = (s.width / 2 + k * b.height) / m;
    p = [
      ...LOCAL_NORMALS.map((n) => ({ n: { x: n.x / m, y: k / m, z: n.z / m }, d })),
      // (`clipSolid` leaves plane 4 to the ground.)
      { n: { x: 0, y: -1, z: 0 }, d: 0 },
      { n: { x: 0, y: -1, z: 0 }, d: -b.height },
    ];
    spireCache.set(b, p);
  }
  return p;
}
const SPIRE: BlockSurface = { kind: "spire", index: 0 };

const clampIndex = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));

/** The first index of the bays (and, over the plan's cells, the lid) of the story at a height. */
const storyAt = (b: BlockBuilding, y: number): number => (b.stories === 1 ? 0 : b.stories - 1 - Math.min(b.stories - 1, Math.max(0, Math.floor((y - b.floorY) / b.storyHeight))));
const ringOf = (b: BlockBuilding): number => 2 * (b.nx + b.nz);
/** The plan cell at a local point (of the top lid; a lower one's is `story` lids on). */
const planCell = (b: BlockBuilding, x: number, z: number): number => clampIndex(z / b.depth + 0.5, b.nz) * b.nx + clampIndex(x / b.width + 0.5, b.nx);

/** The wall bay on `face` at a local point. */
export function bayAt(b: BlockBuilding, face: number, l: Vec3): number {
  if (isRound(b)) return roundBayAt(b, l);
  const t = faceTangent(face);
  const n = face % 2 === 0 ? b.nz : b.nx;
  const len = face % 2 === 0 ? b.depth : b.width;
  const first = [0, b.nz, b.nz + b.nx, 2 * b.nz + b.nx][face]!;
  return storyAt(b, l.y) * ringOf(b) + first + clampIndex((t.x * l.x + t.z * l.z) / len + 0.5, n);
}

/** Half widths and heights of a bay's opening (m), its middle `u` along the face from the bay's (a wide door's part may lie to one side); null: none. */
export function bayOpening(b: BlockBuilding, i: number): { u: number; half: number; y0: number; y1: number } | null {
  const w = b.bays[i]!;
  const t = BLOCK_TYPES[b.type];
  if (w.glass) {
    const g = glassOf(t, w.face, w.story === b.stories - 1, b.plain);
    const sill = w.y0 + (g.sill ?? GLASS_SILL);
    return { u: 0, half: w.glassArea / g.height / 2, y0: sill, y1: sill + g.height };
  }
  if (w.gate) return { u: (w.gate.from + w.gate.to) / 2, half: (w.gate.to - w.gate.from) / 2, y0: w.y0, y1: w.y0 + w.gate.size.height };
  if (w.door) return { u: 0, half: t.door.width / 2, y0: w.y0, y1: w.y0 + t.door.height };
  return null;
}

const BASE: BlockSurface = { kind: "base", index: 0 };

/** What stands at a local point on plane 0–3 or the roof. */
export function blockSurfaceAt(b: BlockBuilding, plane: number, l: Vec3): BlockSurface {
  if (isRound(b)) return roundSurfaceAt(b, plane, l);
  if (b.rolledAt >= 0) return OPEN;
  if (plane === ROOF_PLANE + 1 && !b.rise) return OPEN; // a penthouse's foot
  if (isRoofPlane(plane)) {
    const c = b.rise > 0 ? (plane === ROOF_PLANE ? b.nx : 0) + clampIndex(l.x / b.width + 0.5, b.nx) : planCell(b, l.x, l.z);
    return b.cellState[c]! & (CELL.roof | CELL.deck) ? OPEN : { kind: "roof", index: c };
  }
  if (plane > 3) return OPEN;
  if (l.y < b.floorY) return BASE; // a mobile home's skirted piers and undercarriage
  if (b.rise > 0 && l.y > b.height) {
    // A gable end is the end truss, sheathed: it stands as long as that roof does.
    const c = planCell(b, plane === 0 ? b.width : plane === 2 ? -b.width : l.x, l.z);
    return b.cellState[c]! & CELL.roof ? OPEN : { kind: "roof", index: c };
  }
  const i = bayAt(b, plane, l);
  const st = b.bayState[i]!;
  if (st & BAY.wall) return OPEN;
  const w = b.bays[i]!;
  const o = bayOpening(b, i);
  if (o) {
    const t = faceTangent(plane);
    if (Math.abs(t.x * l.x + t.z * l.z - w.u - o.u) <= o.half && l.y >= o.y0 && l.y <= o.y1) {
      if (st & (w.glass ? BAY.glass : BAY.door)) return OPEN;
      return { kind: w.glass ? "glass" : "door", index: i };
    }
  }
  return { kind: "wall", index: i };
}

/** Does what stood at a plane's local point no longer stand? (`blockSurfaceAt`, thin plates too.) */
export function blockPlaneOpen(b: BlockBuilding, plane: number, l: Vec3): boolean {
  if (b.rolledAt >= 0) return true;
  if (plane < PARAPET_PLANE || isRound(b)) return blockSurfaceAt(b, plane, l).kind === "opening";
  if (plane < SPIRE_PLANE) return standsNot(b, bayAt(b, plane - PARAPET_PLANE, l));
  if (plane < FLOOR_PLANE) return b.spireDown;
  if (plane >= CROSS_PLANE) return !!b.crossDown[plane - CROSS_PLANE];
  // A floor: the lid nearest its height.
  if (b.floorY > 0) return false;
  const story = b.stories - Math.round((l.y - b.floorY) / b.storyHeight);
  return story < 1 || story >= b.stories || (b.cellState[story * b.nx * b.nz + planCell(b, l.x, l.z)]! & CELL.roof) !== 0;
}

/** Is there no parapet over this bay? */
const standsNot = (b: BlockBuilding, i: number): boolean => noParapet(b.bays[i]!, b.bayState[i]!);

/** The first thin plate (parapet, wall between shops, floor) a step runs into before `tMax`. */
function clipThin(b: BlockBuilding, from: Vec3, to: Vec3, tMax: number, ext?: Extent): BlockHit | null {
  const t = BLOCK_TYPES[b.type];
  const lo = Math.min(from.y, to.y);
  const hi = Math.max(from.y, to.y);
  // None at this height.
  if (!(t.parapet > 0 && hi > b.height && lo < b.height + t.parapet) && !(b.crossWalls.length && lo < b.height) && b.stories === 1 && !onPiers(b)) return null;
  const a = toLocal(b, from);
  const e = toLocal(b, to);
  const d = { x: e.x - a.x, y: e.y - a.y, z: e.z - a.z };
  let best: BlockHit | null = null;
  const half = t.wallThickness / 2;
  // `at`: the wall's plane along local axis `ax`; `stands`: is it there at that point? `flush`: its outer face, on this
  // side of the plane, lies in the plane itself, and all of its thickness behind it.
  const test = (ax: "x" | "z", at: number, plane: number, stands: (l: Vec3) => BlockSurface | null, flush = 0) => {
    const side = a[ax] >= at ? 1 : -1;
    const face = half - side * flush * half;
    if (d[ax] * side >= 0) return;
    const n: Vec3 = { x: ax === "x" ? side : 0, y: 0, z: ax === "z" ? side : 0 };
    const nw = dirToWorld(b, n);
    // Where its box touches, and (a long or steeply falling piece can touch clear of the wall's
    // edge and still cross it) where its center gets there, or, falling onto its top edge, to its
    // middle.
    for (const reach of ext ? [ext(nw), 0, -face] : [0, -face]) {
      const k = Math.max((at + side * (face + reach) - a[ax]) / d[ax], 0);
      if (k > 1 || k >= tMax || (best && k >= best.t)) return;
      const l = { x: a.x + d.x * k, y: a.y + d.y * k, z: a.z + d.z * k };
      const s = stands(l);
      if (!s) continue;
      l[ax] = at + side * face;
      best = { t: k, entering: true, plane, point: pointToWorld(b, l), normal: nw, local: l, surface: s };
      return;
    }
  };
  if (t.parapet > 0 && hi > b.height && lo < b.height + t.parapet)
    for (let face = 0; face < 4; face++) {
      const n = LOCAL_NORMALS[face]!;
      const ax = face % 2 === 0 ? "x" : "z";
      const along = ax === "x" ? "z" : "x";
      const size = ax === "x" ? b.width : b.depth;
      const span = (ax === "x" ? b.depth : b.width) / 2;
      const out = n.x + n.z;
      // (Where another block stands against it, inside its own outline, as it is drawn: a plate about the outline
      // would reach into the neighbor, and set what touches it down in there.)
      const flush = b.beside && b.bays.some((w) => w.face === face && ((w.inner ?? 0) & BAY.wall) !== 0) ? out : 0;
      test(ax, (out * size) / 2, PARAPET_PLANE + face, (l) => {
        if (l.y <= b.height || l.y >= b.height + t.parapet || Math.abs(l[along]) > span) return null;
        const i = bayAt(b, face, l);
        return standsNot(b, i) ? null : { kind: "parapet", index: i };
      }, flush);
    }
  if (b.crossWalls.length && lo < b.height) {
    // (Of the stories the step passes only.)
    const per = b.crossWalls.length / b.stories;
    const last = storyAt(b, lo);
    for (let i = storyAt(b, hi) * per; i < (last + 1) * per; i++) {
      if (b.crossDown[i]) continue;
      const w = b.crossWalls[i]!;
      const top = w.y0 + b.storyHeight;
      test("x", w.x, CROSS_PLANE + i, (l) => (l.y < top && (!w.y0 || l.y >= w.y0) && Math.abs(l.z) < b.depth / 2 ? { kind: "crossWall", index: i } : null));
    }
  }
  if (b.stories > 1 || onPiers(b)) {
    // What is over a floor lies on it this step (`floorUnder`): not a hit on it from above.
    const on = floorCellUnder(b, from);
    const floor = (y: number, surface: (l: Vec3) => BlockSurface | null) => {
      if (lo < y && hi > y - FLOOR_T) edge(y, surface);
      if (d.y === 0 || lo - (ext ? ext(UP) : 0) > y || hi + (ext ? ext(UP) : 0) < y - FLOOR_T) return;
      const above = a.y > y - FLOOR_T / 2;
      if (above === d.y > 0 || (ext && above && on !== -1 && floorY(b, on) === y)) return;
      const side = above ? 1 : -1;
      for (const reach of ext ? [ext(UP), 0] : [0]) {
        const at = above ? y + reach : y - FLOOR_T - reach;
        const k = Math.max((at - a.y) / d.y, 0);
        if (k > 1 || k >= tMax || (best && k >= best.t)) return;
        const l = { x: a.x + d.x * k, y: above ? y : y - FLOOR_T, z: a.z + d.z * k };
        const s = Math.abs(l.x) <= b.width / 2 && Math.abs(l.z) <= b.depth / 2 ? surface(l) : null;
        if (!s) continue;
        best = { t: k, entering: true, plane: FLOOR_PLANE, point: pointToWorld(b, l), normal: { x: 0, y: side, z: 0 }, local: l, surface: s };
        return;
      }
    };
    /** Into a floor's own thickness from the side, where a wall or the floor beside it is gone: its edge. */
    const over = (l: Vec3) => Math.abs(l.x) <= b.width / 2 && Math.abs(l.z) <= b.depth / 2;
    const edge = (y: number, surface: (l: Vec3) => BlockSurface | null) => {
      for (const ax of ["x", "z"] as const) {
        if (d[ax] === 0) continue;
        const [size, n] = ax === "x" ? [b.width, b.nx] : [b.depth, b.nz];
        const step = size / n;
        const s = Math.sign(d[ax]);
        // The first cell boundary ahead of it, and those after.
        const from = Math.max(0, Math.min(n, s > 0 ? Math.ceil((a[ax] + size / 2) / step) : Math.floor((a[ax] + size / 2) / step)));
        for (let j = from; j >= 0 && j <= n; j += s) {
          const at = j * step - size / 2;
          const k = (at - a[ax]) / d[ax];
          if (k > 1 || k >= tMax || (best && k >= best.t)) break;
          if (k < 0) continue;
          const l = { x: a.x + d.x * k, y: a.y + d.y * k, z: a.z + d.z * k };
          if (l.y >= y || l.y <= y - FLOOR_T) continue;
          const past = { ...l, [ax]: at + s * 1e-3 };
          const before = { ...l, [ax]: at - s * 1e-3 };
          const hit = over(past) ? surface(past) : null;
          if (!hit || (over(before) && surface(before))) continue;
          const nl: Vec3 = { x: ax === "x" ? -s : 0, y: 0, z: ax === "z" ? -s : 0 };
          best = { t: k, entering: true, plane: FLOOR_PLANE, point: pointToWorld(b, l), normal: dirToWorld(b, nl), local: l, surface: hit };
          break;
        }
      }
    };
    const lid = b.nx * b.nz;
    // (The floors its box can reach on the way.)
    const r = ext ? ext(UP) : 0;
    const end = Math.min(b.stories - 1, storyAt(b, lo - r) + 1);
    for (let story = Math.max(1, storyAt(b, hi + r + FLOOR_T)); story <= end; story++)
      floor(b.floorY + (b.stories - story) * b.storyHeight, (l) => {
        const c = story * lid + planCell(b, l.x, l.z);
        return b.cellState[c]! & CELL.roof ? null : { kind: "floor", index: c };
      });
    if (onPiers(b)) floor(b.floorY, () => BASE);
  }
  return best;
}
const UP: Vec3 = { x: 0, y: 1, z: 0 };

/** The first thing a moving body meets on its step past this building, or null. */
export function clipBlock(b: BlockBuilding, from: Vec3, to: Vec3, ext?: Extent): BlockHit | null {
  if (b.rolledAt >= 0) return null;
  // A long piece can overlap one wall while moving away from it: not a hit, and it must not hide
  // one on another wall.
  const toward = (h: BlockHit) => ((to.x - from.x) * h.normal.x + (to.y - from.y) * h.normal.y + (to.z - from.z) * h.normal.z) * (h.entering ? -1 : 1) > 0;
  const stops = (h: BlockHit | null): BlockHit | null => (h && toward(h) && h.surface.kind !== "opening" ? h : null);
  const spire = b.top > b.height && !b.spireDown && !!BLOCK_TYPES[b.type].spire;
  // Beside it for the whole step: its thin plates stand within its outline, half a wall's thickness out at most.
  if (isRound(b)) return stops(clipSolid(b, blockPlanes(b), blockSurfaceAt, from, to, ext));
  if (!spire && staysOut(b, sidesOf(b), toLocal(b, from), toLocal(b, to), ext, BLOCK_TYPES[b.type].wallThickness / 2)) return null;
  const h = clipSolid(b, blockPlanes(b), blockSurfaceAt, from, to, ext);
  let solid = stops(h);
  if (spire) {
    const s = clipSolid(b, spirePlanes(b), () => SPIRE, from, to, ext);
    // (Under the roof a piece can overlap the spire's foot while it falls away from it.)
    if (s && s.entering && toward(s) && (!solid || s.t < solid.t)) solid = { ...s, plane: SPIRE_PLANE + Math.min(s.plane, 3) };
  }
  return clipThin(b, from, to, solid ? solid.t : Infinity, ext) ?? solid;
}

/** Is a point close enough to this building for a body of `reach` (m) to touch it? */
export function nearBlock(b: BlockBuilding, x: number, y: number, z: number, reach: number): boolean {
  if (b.rolledAt >= 0 || y - reach > b.top || (b.floorY > 0 && y + reach < b.floorY && onRoof(b))) return false;
  const hx = b.width / 2 + reach;
  const hz = b.depth / 2 + reach;
  const dx = x - (b.x + (b.shift?.x ?? 0));
  const dz = z - (b.z + (b.shift?.z ?? 0));
  // (Well outside a circle round it.)
  if (dx * dx + dz * dz > (hx + hz) * (hx + hz)) return false;
  const l = toLocal(b, { x, y, z });
  return Math.abs(l.x) <= hx && Math.abs(l.z) <= hz;
}

/** The standing flat roof or floor a point is over, the highest below it: its cell, `BASE_CELL`
 *  for a mobile home's floor (nothing can be under that), or −1. A pitched roof is none. */
export function floorCellUnder(b: BlockBuilding, p: Vec3): number {
  if (b.rolledAt >= 0) return -1;
  const bin = isRound(b);
  // (An open bin's or silo's floor is what is in it.)
  if (bin ? roofOn(b) || heapTop(b) <= 0 : b.stories === 1 && !b.floorY && (b.rise > 0 || p.y < b.height)) return -1;
  const dx = p.x - (b.x + (b.shift?.x ?? 0));
  const dz = p.z - (b.z + (b.shift?.z ?? 0));
  const round = b.width / 2 + b.depth / 2;
  if (dx * dx + dz * dz > round * round) return -1;
  const l = toLocal(b, p);
  if (Math.abs(l.x) > b.width / 2 || Math.abs(l.z) > b.depth / 2) return -1;
  if (bin) return inRound(b, l.x, l.z) ? BASE_CELL : -1;
  const c = planCell(b, l.x, l.z);
  if (!b.rise && p.y >= b.height && !(b.cellState[c]! & (CELL.roof | CELL.deck))) return c;
  const lid = b.nx * b.nz;
  for (let story = Math.max(1, storyAt(b, p.y)); story < b.stories; story++) {
    const k = story * lid + c;
    if (p.y >= b.cells[k]!.y && !(b.cellState[k]! & CELL.roof)) return k;
  }
  return onPiers(b) ? BASE_CELL : -1;
}

/** The same among the buildings near a point: the highest under it (a penthouse stands on another's
 *  roof), or null. */
export function blockUnder(blocks: readonly BlockBuilding[], p: Vec3): { b: BlockBuilding; cell: number; y: number } | null {
  let best: { b: BlockBuilding; cell: number; y: number } | null = null;
  for (const b of blocks) {
    const cell = floorCellUnder(b, p);
    if (cell !== -1 && (!best || floorY(b, cell) > best.y)) best = { b, cell, y: floorY(b, cell) };
  }
  return best;
}

/** The height of what `floorCellUnder` found (m; 0 for nothing). */
export const floorY = (b: BlockBuilding, cell: number): number => (cell >= 0 ? b.cells[cell]!.y : cell !== BASE_CELL ? 0 : isRound(b) ? heapTop(b) : b.floorY);

/** A box is on or against a part when it comes this close to it (m): a resting body's contact gap,
 *  and the difference between a part's colliders and its plane. */
const TOUCH = 0.15;

/** The parts of this building a resting box is on, against or through, standing or not, as the debris
 *  field's keys. One higher over a roof lies on something that lies there, so it counts as on it too: it
 *  goes when that roof does ("r": roof or floor cell, "w": wall bay with its parapet, "x": wall between shops,
 *  "s": spire, "b": a mobile home's floor on its piers). `half`: the box's half extents along the
 *  building's axes. */
export function blockPartsTouched(b: BlockBuilding, at: Vec3, half: Vec3): string[] {
  const l = toLocal(b, at);
  const t = BLOCK_TYPES[b.type];
  const hx = half.x + TOUCH;
  const hy = half.y + TOUCH;
  const hz = half.z + TOUCH;
  const X = b.width / 2;
  const Z = b.depth / 2;
  if (l.x - hx > X || l.x + hx < -X || l.z - hz > Z || l.z + hz < -Z) return [];
  const out: string[] = [];
  const range = (lo: number, hi: number, size: number, n: number) => [clampIndex(lo / size + 0.5, n), clampIndex(hi / size + 0.5, n)] as const;
  const [x0, x1] = range(l.x - hx, l.x + hx, b.width, b.nx);
  const [z0, z1] = range(l.z - hz, l.z + hz, b.depth, b.nz);
  // (The stories its box reaches, and the one over them.)
  const s0 = Math.max(0, storyAt(b, l.y + hy) - 1);
  const s1 = Math.min(b.stories - 1, storyAt(b, l.y - hy) + 1);
  for (let story = s0; story <= s1; story++) {
    const y = b.cells[story * b.nx * b.nz]!.y;
    if (l.y + hy >= y && (!story || l.y - hy <= y + b.storyHeight)) for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) out.push(`r:${(story * b.nz + j) * b.nx + i}`);
  }
  if (onPiers(b) && l.y - hy <= b.floorY) out.push("b:0");
  if (isRound(b)) {
    if (l.y - hy <= heapTop(b)) out.push("b:0");
    for (let story = s0; story <= s1; story++) for (let k = 0; k < 4; k++) out.push(`w:${story * 4 + k}`);
    return out;
  }
  if (l.y + hy >= b.height && t.spire) out.push("s:0");
  const th = t.wallThickness;
  // Face by face: its bays run toward +z on 0, −x on 1, −z on 2, +x on 3.
  const first = [0, b.nz, b.nz + b.nx, 2 * b.nz + b.nx] as const;
  for (let story = s0; story <= s1; story++) {
    const y0 = b.floorY + (b.stories - 1 - story) * b.storyHeight;
    if (l.y + hy < y0 || l.y - hy > y0 + b.storyHeight + (story ? 0 : t.parapet)) continue;
    const s = story * ringOf(b);
    if (l.x + hx >= X - th) for (let k = z0; k <= z1; k++) out.push(`w:${s + first[0] + k}`);
    if (l.z + hz >= Z - th) for (let k = x0; k <= x1; k++) out.push(`w:${s + first[1] + b.nx - 1 - k}`);
    if (l.x - hx <= -X + th) for (let k = z0; k <= z1; k++) out.push(`w:${s + first[2] + b.nz - 1 - k}`);
    if (l.z - hz <= -Z + th) for (let k = x0; k <= x1; k++) out.push(`w:${s + first[3] + k}`);
  }
  if (l.y - hy <= b.height) b.crossWalls.forEach((w, i) => Math.abs(l.x - w.x) <= hx + th / 2 && l.y - hy <= w.y0 + b.storyHeight && l.y + hy >= w.y0 && out.push(`x:${i}`));
  return out;
}

/** Every part of a building: a mobile home that rolls takes them all along. */
export const ALL_PARTS = "*";

/** Is a world point inside the building's solid (its walls under its roof)? */
export function insideBlock(b: BlockBuilding, p: Vec3): boolean {
  const l = toLocal(b, p);
  for (const { n, d } of blockPlanes(b)) if (n.x * l.x + n.y * l.y + n.z * l.z > d) return false;
  return true;
}

/** Does a mobile home sliding from `before` to `after` carry this body along (Spec 22 v1.7, by Spec
 *  04 v2.15's rule for a shifted house)? What lies on it, what its walls passed over, and what they
 *  now run into. `over`: how high over its top something still lies on it (m). */
export function blockShiftCarries(before: BlockBuilding, after: BlockBuilding, pos: Vec3, q: readonly number[], half: readonly number[], over = 1.5): boolean {
  const l0 = toLocal(before, pos);
  const la = toLocal(after, pos);
  const r = half[0]! + half[1]! + half[2]!;
  const X = before.width / 2;
  const Z = before.depth / 2;
  const far = (l: Vec3) => Math.abs(l.x) > X + r || Math.abs(l.z) > Z + r;
  if (far(l0) && far(la)) return false;
  if (Math.abs(l0.x) <= X && Math.abs(l0.z) <= Z && pos.y >= before.floorY && pos.y <= before.top + over) return true;
  if (insideBlock(before, pos) !== insideBlock(after, pos)) return true;
  return solidOverlaps(after, pos, q, half) && !solidOverlaps(before, pos, q, half);
}

/** Does a box reach into the building's solid (by the solid's own planes)? */
export function solidOverlaps(b: BlockBuilding, pos: Vec3, q: readonly number[], half: readonly number[]): boolean {
  const l = toLocal(b, pos);
  const [x, y, z, w] = q as [number, number, number, number];
  // The box's axes in the world: X length, Y thickness, Z width.
  const ax = { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) };
  const ay = { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) };
  const az = { x: 2 * (x * z + w * y), y: 2 * (y * z - w * x), z: 1 - 2 * (x * x + y * y) };
  for (const { n, d } of blockPlanes(b)) {
    const m = dirToWorld(b, n);
    const e = Math.abs(ax.x * m.x + ax.y * m.y + ax.z * m.z) * half[0]! + Math.abs(ay.x * m.x + ay.y * m.y + ay.z * m.z) * half[2]! + Math.abs(az.x * m.x + az.y * m.y + az.z * m.z) * half[1]!;
    if (n.x * l.x + n.y * l.y + n.z * l.z - e > d) return false;
  }
  return true;
}

/** The keys of the parts a failure took: a wide door is in several bays. */
export function failedPartKeys(b: BlockBuilding, part: BlockPart, index: number): readonly string[] {
  // (A silo's part is many bays, its cap one cell.)
  if (isRound(b) && (part === "wall" || part === "foot")) return ["r:0", "b:0", ...b.bays.flatMap((_, i) => (b.bayState[i]! & BAY.wall ? [`w:${i}`] : []))];
  // What leaned on or stuck in the side that caved in.
  if (part === "buckle") return b.bays.map((_, i) => `w:${i}`);
  const gate = part === "door" ? b.bays[index]!.gate : undefined;
  if (gate) return gate.bays.map((i) => `w:${i}`);
  const key = failedPartKey(b, part, index);
  return key ? [key] : NONE;
}
const NONE: readonly string[] = [];

/** The key of the part a failure took, or null for one nothing rests on or leans against. */
function failedPartKey(b: BlockBuilding, part: BlockPart, index: number): string | null {
  const bays = b.bays.length;
  switch (part) {
    case "deck":
    case "roof":
    case "floor":
    case "purlin": return `r:${index}`;
    case "spire": return "s:0";
    case "roll": return ALL_PARTS;
    case "panel": return index < bays ? `w:${index}` : `r:${index - bays}`;
    case "wall":
    case "endWall":
    case "door":
    case "parapet": return `w:${index}`;
    case "crossWall": return `x:${index}`;
    default: return null;
  }
}

const GRID = 60;
/** Farther than a rigid body's reach for buildings to build (m), a tree's crown included. */
const GRID_MARGIN = 20;
const NO_BLOCKS: readonly BlockBuilding[] = [];
const gridKey = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);

/** Typed buildings by place, for `ImpactTargets.blocksNear`. */
export class BlockGrid {
  private readonly grid = new Map<number, BlockBuilding[]>();
  /** Nothing of them stands higher (m). */
  top = 0;

  add(b: BlockBuilding): void {
    const { grid } = this;
    this.top = Math.max(this.top, b.top + 1);
    const c = Math.abs(Math.cos(b.yaw));
    const s = Math.abs(Math.sin(b.yaw));
    const hx = (c * b.width + s * b.depth) / 2 + GRID_MARGIN;
    const hz = (s * b.width + c * b.depth) / 2 + GRID_MARGIN;
    for (let i = Math.floor((b.x - hx) / GRID); i <= Math.floor((b.x + hx) / GRID); i++)
      for (let j = Math.floor((b.z - hz) / GRID); j <= Math.floor((b.z + hz) / GRID); j++) {
        const k = gridKey(i, j);
        const list = grid.get(k);
        if (list) list.push(b);
        else grid.set(k, [b]);
      }
  }

  readonly near = (x: number, z: number): readonly BlockBuilding[] => this.grid.get(gridKey(Math.floor(x / GRID), Math.floor(z / GRID))) ?? NO_BLOCKS;
}

/** The same for a list that stays as it is; undefined for none, so a town without them runs none of this. */
export function blockGrid(blocks: readonly BlockBuilding[]): ((x: number, z: number) => readonly BlockBuilding[]) | undefined {
  if (!blocks.length) return undefined;
  const g = new BlockGrid();
  for (const b of blocks) g.add(b);
  return g.near;
}

const GLASS_SALT = { compact: 101, sheet: 102, rod: 105 } as const;

/** A shop window's breaking momentum (kg·m/s): Spec 10's fragilities at the thicker glass's factor. */
export function blockGlassThreshold(b: BlockBuilding, bay: number, family: Missile["family"]): number {
  return componentThreshold(IMPACT.glass[family], b.id, bay, GLASS_SALT[family]) * IMPACT.strongGlazing;
}

/**
 * One hit on a standing surface, at normal speed `vn` (m/s): glass breaks by momentum; light rods
 * and compact pieces stick in thin steel (doors, metal walls and roofs, steel deck) and in wood walls
 * and roofs; block and concrete turn everything away; walls, doors and glass take the push.
 */
export function resolveBlockImpact(b: BlockBuilding, s: BlockSurface, m: Missile, vn: number, rng: () => number, withForce = true): { impact: BlockImpact | null; response: "through" | "lodge" | "bounce" } {
  const info = (measure: BlockImpact["missile"]["measure"]) => ({ label: m.label, mass: m.mass, speed: vn, measure });
  const q: BlockImpact = { surface: s.kind, index: s.index, broke: false, force: 0, measure: 0, threshold: 0, missile: info("pressure") };
  if (s.kind === "glass") {
    const p = m.mass * vn;
    const th = blockGlassThreshold(b, s.index, m.family);
    if (p > th) {
      q.broke = true;
      q.measure = p;
      q.threshold = th;
      q.missile = info("momentum");
      return { impact: q, response: "through" };
    }
  }
  if (withForce && (s.kind === "glass" || s.kind === "door" || s.kind === "wall")) q.force = impulseForce(m, vn);
  const { walls, timber } = BLOCK_TYPES[b.type];
  const boards = walls === "wood" || timber;
  const steel = s.kind === "door" || (s.kind === "roof" && !boards) || (s.kind === "wall" && walls === "metal");
  const wood = (boards && s.kind === "roof") || (walls === "wood" && s.kind === "wall");
  const lodges = (steel || wood) && canPerforate(m) && 0.5 * m.mass * vn * vn > drawThreshold(IMPACT.perforate[steel ? "garage" : s.kind === "roof" ? "roof" : "wall"], rng);
  return { impact: q.force > 0 ? q : null, response: lodges ? "lodge" : "bounce" };
}
