/**
 * Debris against typed buildings (Spec 22, Debris; Spec 10's rules): the block as a solid (walls
 * under a flat roof), what stands at each point of it, and what a hit does. Parapets and the walls
 * between shops are thin walls checked by themselves.
 */
import { BLOCK_TYPES, GLASS_SILL } from "../../config/blockTypes";
import type { BlockPart } from "../../config/blockTypes";
import { IMPACT } from "../../config/impacts";
import { faceTangent, LOCAL_NORMALS } from "../damage/layout";
import { clipSolid, dirToWorld, pointToWorld, toLocal } from "../impact/envelope";
import type { EnvelopeHit, Extent, Plane } from "../impact/envelope";
import { canPerforate, componentThreshold, drawThreshold, impulseForce } from "../impact/impact";
import type { Missile } from "../impact/impact";
import type { Vec3 } from "../math/vec";
import { BAY, CELL } from "./types";
import type { BlockBuilding, BlockImpact, BlockSurface } from "./types";

export type BlockHit = Omit<EnvelopeHit<BlockSurface>, "plane"> & { plane: number };

/** Plane ids past the solid's own (0–3 the faces, 4 the ground, 5 the roof): a parapet's is this
 *  plus its face, a cross wall's this plus its index. */
export const PARAPET_PLANE = 6;
export const CROSS_PLANE = 10;
export const ROOF_PLANE = 5;

const OPEN: BlockSurface = { kind: "opening", index: -1 };

const planeCache = new WeakMap<BlockBuilding, Plane[]>();
export function blockPlanes(b: BlockBuilding): Plane[] {
  let p = planeCache.get(b);
  if (!p) {
    p = [
      { n: { x: 1, y: 0, z: 0 }, d: b.width / 2 },
      { n: { x: 0, y: 0, z: 1 }, d: b.depth / 2 },
      { n: { x: -1, y: 0, z: 0 }, d: b.width / 2 },
      { n: { x: 0, y: 0, z: -1 }, d: b.depth / 2 },
      { n: { x: 0, y: -1, z: 0 }, d: 0 },
      { n: { x: 0, y: 1, z: 0 }, d: b.height },
    ];
    planeCache.set(b, p);
  }
  return p;
}

const clampIndex = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));

/** The wall bay on `face` at a local point. */
export function bayAt(b: BlockBuilding, face: number, l: Vec3): number {
  const t = faceTangent(face);
  const n = face % 2 === 0 ? b.nz : b.nx;
  const len = face % 2 === 0 ? b.depth : b.width;
  const first = [0, b.nz, b.nz + b.nx, 2 * b.nz + b.nx][face]!;
  return first + clampIndex((t.x * l.x + t.z * l.z) / len + 0.5, n);
}

/** Half widths and heights of a bay's opening (m), centered on the bay; null: none. */
export function bayOpening(b: BlockBuilding, i: number): { half: number; y0: number; y1: number } | null {
  const w = b.bays[i]!;
  const t = BLOCK_TYPES[b.type];
  if (w.glass) return { half: w.glassArea / t.glass.height / 2, y0: GLASS_SILL, y1: GLASS_SILL + t.glass.height };
  if (w.door) return { half: t.door.width / 2, y0: 0, y1: t.door.height };
  return null;
}

/** What stands at a local point on plane 0–3 or the roof. */
export function blockSurfaceAt(b: BlockBuilding, plane: number, l: Vec3): BlockSurface {
  if (plane === ROOF_PLANE) {
    const c = clampIndex(l.z / b.depth + 0.5, b.nz) * b.nx + clampIndex(l.x / b.width + 0.5, b.nx);
    return b.cellState[c]! & (CELL.roof | CELL.deck) ? OPEN : { kind: "roof", index: c };
  }
  if (plane > 3) return OPEN;
  const i = bayAt(b, plane, l);
  const st = b.bayState[i]!;
  if (st & BAY.wall) return OPEN;
  const w = b.bays[i]!;
  const o = bayOpening(b, i);
  if (o) {
    const t = faceTangent(plane);
    if (Math.abs(t.x * l.x + t.z * l.z - w.u) <= o.half && l.y >= o.y0 && l.y <= o.y1) {
      if (st & (w.glass ? BAY.glass : BAY.door)) return OPEN;
      return { kind: w.glass ? "glass" : "door", index: i };
    }
  }
  return { kind: "wall", index: i };
}

/** The first thin wall (parapet, wall between shops) a step runs into before `tMax`. */
function clipThin(b: BlockBuilding, from: Vec3, to: Vec3, tMax: number, ext?: Extent): BlockHit | null {
  const t = BLOCK_TYPES[b.type];
  const a = toLocal(b, from);
  const e = toLocal(b, to);
  const d = { x: e.x - a.x, y: e.y - a.y, z: e.z - a.z };
  const lo = Math.min(a.y, e.y);
  const hi = Math.max(a.y, e.y);
  let best: BlockHit | null = null;
  const half = t.wallThickness / 2;
  // `at`: the wall's plane along local axis `ax`; `stands`: is it there at that point?
  const test = (ax: "x" | "z", at: number, plane: number, stands: (l: Vec3) => BlockSurface | null) => {
    const side = a[ax] >= at ? 1 : -1;
    if (d[ax] * side >= 0) return;
    const n: Vec3 = { x: ax === "x" ? side : 0, y: 0, z: ax === "z" ? side : 0 };
    const nw = dirToWorld(b, n);
    // Where its box touches, and (a long or steeply falling piece can touch clear of the wall's
    // edge and still cross it) where its center gets there, or, falling onto its top edge, to its
    // middle.
    for (const reach of ext ? [ext(nw), 0, -half] : [0, -half]) {
      const k = Math.max((at + side * (half + reach) - a[ax]) / d[ax], 0);
      if (k > 1 || k >= tMax || (best && k >= best.t)) return;
      const l = { x: a.x + d.x * k, y: a.y + d.y * k, z: a.z + d.z * k };
      const s = stands(l);
      if (!s) continue;
      l[ax] = at + side * half;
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
      test(ax, ((n.x + n.z) * size) / 2, PARAPET_PLANE + face, (l) => {
        if (l.y <= b.height || l.y >= b.height + t.parapet || Math.abs(l[along]) > span) return null;
        const i = bayAt(b, face, l);
        return b.bayState[i]! & BAY.parapet ? null : { kind: "parapet", index: i };
      });
    }
  if (b.crossWalls.length && lo < b.height)
    b.crossWalls.forEach((w, i) => {
      if (b.crossDown[i]) return;
      test("x", w.x, CROSS_PLANE + i, (l) => (l.y < b.height && Math.abs(l.z) < b.depth / 2 ? { kind: "crossWall", index: i } : null));
    });
  return best;
}

/** The first thing a moving body meets on its step past this building, or null. */
export function clipBlock(b: BlockBuilding, from: Vec3, to: Vec3, ext?: Extent): BlockHit | null {
  const h = clipSolid(b, blockPlanes(b), blockSurfaceAt, from, to, ext);
  // A long piece can overlap one wall while moving away from it: not a hit, and it must not hide
  // one on another wall.
  const toward = h && ((to.x - from.x) * h.normal.x + (to.y - from.y) * h.normal.y + (to.z - from.z) * h.normal.z) * (h.entering ? -1 : 1) > 0;
  const solid = h && toward && h.surface.kind !== "opening" ? h : null;
  return clipThin(b, from, to, solid ? solid.t : Infinity, ext) ?? solid;
}

/** Is a point close enough to this building for a body of `reach` (m) to touch it? */
export function nearBlock(b: BlockBuilding, x: number, y: number, z: number, reach: number): boolean {
  if (y - reach > b.height + BLOCK_TYPES[b.type].parapet) return false;
  const l = toLocal(b, { x, y, z });
  return Math.abs(l.x) <= b.width / 2 + reach && Math.abs(l.z) <= b.depth / 2 + reach;
}

/** The standing roof cell a point at or above the roof is over, or −1. (Never one below it: a
 *  piece under the ceiling isn't on the roof.) */
export function roofCellUnder(b: BlockBuilding, p: Vec3): number {
  if (p.y < b.height) return -1;
  const l = toLocal(b, p);
  if (Math.abs(l.x) > b.width / 2 || Math.abs(l.z) > b.depth / 2) return -1;
  const s = blockSurfaceAt(b, ROOF_PLANE, l);
  return s.kind === "roof" ? s.index : -1;
}

/** A box is on or against a part when it comes this close to it (m): a resting body's contact gap,
 *  and the difference between a part's colliders and its plane. */
const TOUCH = 0.15;

/** The parts of this building a box is on, against or through, standing or not, as the debris
 *  field's keys ("r": roof cell, "w": wall bay with its parapet, "x": wall between shops). `half`:
 *  the box's half extents along the building's axes. */
export function blockPartsTouched(b: BlockBuilding, at: Vec3, half: Vec3): string[] {
  const l = toLocal(b, at);
  const t = BLOCK_TYPES[b.type];
  const hx = half.x + TOUCH;
  const hy = half.y + TOUCH;
  const hz = half.z + TOUCH;
  const X = b.width / 2;
  const Z = b.depth / 2;
  if (l.x - hx > X || l.x + hx < -X || l.z - hz > Z || l.z + hz < -Z || l.y - hy > b.height + t.parapet) return [];
  const out: string[] = [];
  const range = (lo: number, hi: number, size: number, n: number) => [clampIndex(lo / size + 0.5, n), clampIndex(hi / size + 0.5, n)] as const;
  const [x0, x1] = range(l.x - hx, l.x + hx, b.width, b.nx);
  const [z0, z1] = range(l.z - hz, l.z + hz, b.depth, b.nz);
  if (l.y + hy >= b.height && l.y - hy <= b.height) for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) out.push(`r:${j * b.nx + i}`);
  const th = t.wallThickness;
  // Face by face: its bays run toward +z on 0, −x on 1, −z on 2, +x on 3.
  const first = [0, b.nz, b.nz + b.nx, 2 * b.nz + b.nx] as const;
  if (l.x + hx >= X - th) for (let k = z0; k <= z1; k++) out.push(`w:${first[0] + k}`);
  if (l.z + hz >= Z - th) for (let k = x0; k <= x1; k++) out.push(`w:${first[1] + b.nx - 1 - k}`);
  if (l.x - hx <= -X + th) for (let k = z0; k <= z1; k++) out.push(`w:${first[2] + b.nz - 1 - k}`);
  if (l.z - hz <= -Z + th) for (let k = x0; k <= x1; k++) out.push(`w:${first[3] + k}`);
  if (l.y - hy <= b.height) b.crossWalls.forEach((w, i) => Math.abs(l.x - w.x) <= hx + th / 2 && out.push(`x:${i}`));
  return out;
}

/** The key of the part a failure took, or null for one nothing rests on or leans against. */
export function failedPartKey(b: BlockBuilding, part: BlockPart, index: number): string | null {
  const bays = b.bays.length;
  switch (part) {
    case "deck":
    case "roof":
    case "purlin": return `r:${index}`;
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

/** A grid of typed buildings for `ImpactTargets.blocksNear`; undefined for none, so a town
 *  without them runs none of this. */
export function blockGrid(blocks: readonly BlockBuilding[]): ((x: number, z: number) => readonly BlockBuilding[]) | undefined {
  if (!blocks.length) return undefined;
  const grid = new Map<number, BlockBuilding[]>();
  for (const b of blocks) {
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
  return (x, z) => grid.get(gridKey(Math.floor(x / GRID), Math.floor(z / GRID))) ?? NO_BLOCKS;
}

const GLASS_SALT = { compact: 101, sheet: 102, rod: 105 } as const;

/** A shop window's breaking momentum (kg·m/s): Spec 10's fragilities at the thicker glass's factor. */
export function blockGlassThreshold(b: BlockBuilding, bay: number, family: Missile["family"]): number {
  return componentThreshold(IMPACT.glass[family], b.id, bay, GLASS_SALT[family]) * IMPACT.strongGlazing;
}

/**
 * One hit on a standing surface, at normal speed `vn` (m/s): glass breaks by momentum; light rods
 * and compact pieces stick in thin steel (doors, metal walls and roofs, steel deck); block and
 * concrete turn everything away; walls, doors and glass take the push.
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
  const steel = s.kind === "door" || s.kind === "roof" || (s.kind === "wall" && BLOCK_TYPES[b.type].family === "metal");
  const lodges = steel && canPerforate(m) && 0.5 * m.mass * vn * vn > drawThreshold(IMPACT.perforate.garage, rng);
  return { impact: q.force > 0 ? q : null, response: lodges ? "lodge" : "bounce" };
}
