/**
 * Streets, curbs and driveways on a regular block grid (Spec 05 v1.3). One description serves the
 * sim's ground cover, the roughness field and the drawing, each reading it in constant time.
 */
import { PARK_PATHS, PARKING, STREETS } from "../../config/terrain";
import { onRoadDrive, onRoadLot, onRoadStall, roadDistance, roadShare, roadSurface, roadWithin } from "./roads";
import type { RoadNet } from "./roads";

export interface Paving {
  /** The first north–south and east–west center lines (m), the blocks' pitch (m) and their count. */
  readonly x0: number;
  readonly z0: number;
  readonly blockX: number;
  readonly blockZ: number;
  readonly nx: number;
  readonly nz: number;
  /** Lots along a block: how far the first starts from the block's west center line (m), the width
   *  of each (m), and how many. */
  readonly lotStart: number;
  readonly lotWidth: number;
  readonly lots: number;
  /** Which streets leave each crossing (ARM bits), index i + j·(nx + 1). */
  readonly arms: Uint8Array;
  /**
   * One driveway per lot, 4 numbers each: center from the lot's middle (m, +X), distance of its
   * inner end from the street's center line there (m), half-width (m; 0 for none), and how fast that
   * distance grows with +X (–, the house's turn). Index (block·lots + lot) + row·(nx·lots), row
   * 2j for the lots south of line j's block edge (facing north), 2j + 1 for the block's other side.
   */
  readonly drives: Float32Array;
  /**
   * Painted parking stalls: one field per block, 8 numbers each, index i + j·nx (a superblock's blocks
   * share one). The field's rectangle x0, z0, x1, z1 (m; empty for none); 1 if its rows run along X, 0
   * along Z; where across them its first spine, the line two facing rows share, lies (m; the next every
   * `STALL_PITCH`); and the gap in the rows on each side of the middle, from and to (m from the middle; 0, 0:
   * none; from −1: the middle itself is open).
   */
  readonly stalls: Float32Array;
  /** A paved lot, court or lane on part of a block (Spec 05 v1.6), one per block at most: x0, z0, x1, z1
   *  (m; empty for none), index i + j·nx. Whole paved zones are the cover's (Spec 17). */
  readonly blockLots: Float32Array;
  /** A park with paths (Spec 05 v1.7): its rectangle out to the curbs (m); none when absent. */
  readonly park?: { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number };
}

/** The roads of a whole generated town (Spec 24, Slice C), a net for each tile of it: the net round a place in the world, which lies (dx, dz)
 *  from the net's own coordinates; null beyond the plan. */
export interface RoadMap {
  readonly dx: number;
  readonly dz: number;
  /** Nothing built in the town stands higher (m). */
  readonly top: number;
  netAt(x: number, z: number): RoadNet | null;
}

/** A town's streets: a block grid's, roads as lines and arcs (Spec 24), or a whole town of those. Each lookup below answers for all. */
export type Paved = Paving | RoadNet | RoadMap;
export const isRoads = (p: Paved): p is RoadNet => "cells" in p;
export const isRoadMap = (p: Paved): p is RoadMap => "netAt" in p;

/** From one double row's spine to the next: two stalls and an aisle (m). */
export const STALL_PITCH = 2 * PARKING.length + PARKING.aisle;

/** Directions a street leaves a crossing in: north −Z, south +Z, east +X, west −X. */
export const ARM = { north: 1, south: 2, east: 4, west: 8 } as const;

export type Surface = "asphalt" | "gutter" | "curb" | "drive" | "path" | "lot" | "pool" | "gravel";

/** Farther from a curb than any point asked about: no street on that side. */
const NO_STREET = 1e6;

/**
 * Signed distance from (x, z) to the nearest curb face (m, negative on the street). Streets meet in
 * arcs of the corner radius. The ground's shader (src/render/streets.ts) does the same.
 */
export function curbDistance(p: Paved, x: number, z: number): number {
  if (isRoads(p)) return roadDistance(p, x, z);
  if (isRoadMap(p)) {
    const n = p.netAt(x, z);
    return n ? roadDistance(n, x + p.dx, z + p.dz) : NO_STREET;
  }
  const gx = (x - p.x0) / p.blockX;
  const gz = (z - p.z0) / p.blockZ;
  const i = Math.round(gx);
  const j = Math.round(gz);
  if (i < 0 || j < 0 || i > p.nx || j > p.nz) return NO_STREET;
  const a = p.arms[i + j * (p.nx + 1)]!;
  const dx = x - (p.x0 + i * p.blockX);
  const dz = z - (p.z0 + j * p.blockZ);
  const { half, cornerRadius: R } = STREETS;
  const u = a & (dz > 0 ? ARM.south : ARM.north) ? Math.abs(dx) - half : NO_STREET;
  const v = a & (dx > 0 ? ARM.east : ARM.west) ? Math.abs(dz) - half : NO_STREET;
  // A bend's outer corner: no street on either side of this quarter, but the crossing itself is paved.
  if (u === NO_STREET && v === NO_STREET) return a ? Math.max(Math.abs(dx), Math.abs(dz)) - half : NO_STREET;
  return R - Math.hypot(Math.max(R - u, 0), Math.max(R - v, 0));
}

/** How much a driveway widens at the curb (m); a front walk doesn't. */
const flareOf = (halfWidth: number): number => (halfWidth < 1 ? 0 : STREETS.flare);

/** Is (x, z) on a driveway or front walk (from the curb face in), or within `margin` m of one? */
export function onDrive(p: Paved, x: number, z: number, margin = 0): boolean {
  if (isRoads(p)) return onRoadDrive(p, x, z, margin);
  if (isRoadMap(p)) {
    const n = p.netAt(x, z);
    return !!n && onRoadDrive(n, x + p.dx, z + p.dz, margin);
  }
  const gx = (x - p.x0) / p.blockX;
  const gz = (z - p.z0) / p.blockZ;
  const bi = Math.floor(gx);
  const j = Math.round(gz);
  if (bi < 0 || bi >= p.nx || j < 0 || j > p.nz) return false;
  const dz = z - (p.z0 + j * p.blockZ);
  const lx = x - p.x0 - bi * p.blockX - p.lotStart;
  const lot = Math.floor(lx / p.lotWidth);
  if (lot < 0 || lot >= p.lots) return false;
  const row = dz > 0 ? 2 * j : 2 * j - 1;
  if (row < 0 || row >= 2 * p.nz) return false;
  const q = 4 * (bi * p.lots + lot + row * p.nx * p.lots);
  const hw = p.drives[q + 2]!;
  if (hw <= 0) return false;
  const off = lx - (lot + 0.5) * p.lotWidth - p.drives[q]!;
  const s = Math.abs(dz);
  if (s < STREETS.half - margin || s > p.drives[q + 1]! + off * p.drives[q + 3]! + margin) return false;
  const flare = flareOf(hw) * Math.min(1, Math.max(0, 1 - (s - STREETS.half) / STREETS.flareLength));
  return Math.abs(off) <= hw + flare + margin;
}

/** Is (x, z) on a block's own paved lot, or within `margin` m of it? */
export function onLot(p: Paved, x: number, z: number, margin = 0): boolean {
  if (isRoads(p)) return onRoadLot(p, x, z, margin);
  if (isRoadMap(p)) {
    const n = p.netAt(x, z);
    return !!n && onRoadLot(n, x + p.dx, z + p.dz, margin);
  }
  const bi = Math.floor((x - p.x0) / p.blockX);
  const bj = Math.floor((z - p.z0) / p.blockZ);
  if (bi < 0 || bj < 0 || bi >= p.nx || bj >= p.nz) return false;
  const q = 4 * (bi + bj * p.nx);
  const r = p.blockLots;
  return r[q + 2]! > r[q]! && x >= r[q]! - margin && x <= r[q + 2]! + margin && z >= r[q + 1]! - margin && z <= r[q + 3]! + margin;
}

/**
 * Signed distance from (x, z) to the edge of the park's nearest path (m, negative on one): a loop walk, two
 * diagonals between its corners, a round walk where they cross, and a way in from the middle of each side.
 * The ground's shader (src/render/streets.ts) does the same.
 */
export function pathDistance(p: Paving, x: number, z: number): number {
  const r = p.park;
  if (!r) return NO_STREET;
  const { edge, half, ring } = PARK_PATHS;
  const u = Math.abs(x - (r.x0 + r.x1) / 2);
  const v = Math.abs(z - (r.z0 + r.z1) / 2);
  const a = (r.x1 - r.x0) / 2 - edge;
  const b = (r.z1 - r.z0) / 2 - edge;
  const out = Math.max(u - a, v - b);
  if (out > edge) return NO_STREET;
  const middle = Math.hypot(u, v);
  const loop = Math.abs(out) - half;
  const round = Math.max(ring[0] - middle, middle - ring[1]);
  const diagonal = Math.max(Math.abs(u * b - v * a) / Math.hypot(a, b) - half, ring[0] - middle, out);
  const entry = Math.max(Math.min(u, v) - half, -out);
  return Math.min(loop, round, diagonal, entry);
}

/** What is paved at (x, z) by the streets, or null: exactly what is drawn there (REND-35). */
export function surfaceAt(p: Paved, x: number, z: number): Surface | null {
  if (isRoads(p)) return roadSurface(p, x, z);
  if (isRoadMap(p)) {
    const n = p.netAt(x, z);
    return n && roadSurface(n, x + p.dx, z + p.dz);
  }
  const d = curbDistance(p, x, z);
  if (d <= -STREETS.gutter) return "asphalt";
  if (d <= 0) return "gutter";
  if (onDrive(p, x, z)) return "drive";
  if (d <= STREETS.curb) return "curb";
  return pathDistance(p, x, z) <= 0 ? "path" : null;
}

/** Is (x, z) on a painted stall line? The ground's shader (src/render/streets.ts) does the same. */
export function onStallLine(p: Paved, x: number, z: number): boolean {
  if (isRoads(p)) return onRoadStall(p, x, z);
  if (isRoadMap(p)) {
    const n = p.netAt(x, z);
    return !!n && onRoadStall(n, x + p.dx, z + p.dz);
  }
  const bi = Math.floor((x - p.x0) / p.blockX);
  const bj = Math.floor((z - p.z0) / p.blockZ);
  if (bi < 0 || bj < 0 || bi >= p.nx || bj >= p.nz) return false;
  const q = 8 * (bi + bj * p.nx);
  const [x0, z0, x1, z1, alongX, spine, gap0, gap1] = p.stalls.subarray(q, q + 8) as unknown as [number, number, number, number, number, number, number, number];
  const h = PARKING.line / 2;
  if (x1 <= x0 || x < x0 - h || x > x1 + h || z < z0 - h || z > z1 + h) return false;
  const s = alongX ? x - x0 : z - z0;
  const mid = Math.abs(s - (alongX ? x1 - x0 : z1 - z0) / 2);
  if (mid > gap0 + h && mid < gap1 - h) return false;
  const nearest = (a: number, pitch: number) => Math.abs(a - pitch * Math.round(a / pitch));
  const d = nearest((alongX ? z : x) - spine, STALL_PITCH);
  return d <= h || (d <= PARKING.length && nearest(s, PARKING.width) <= h);
}

/** Is any street, curb, driveway, path or paved lot of a block within `margin` m of (x, z)? */
export function pavedWithin(p: Paved, x: number, z: number, margin: number): boolean {
  if (isRoads(p)) return roadWithin(p, x, z, margin);
  if (isRoadMap(p)) {
    const n = p.netAt(x, z);
    return !!n && roadWithin(n, x + p.dx, z + p.dz, margin);
  }
  return curbDistance(p, x, z) <= STREETS.curb + margin || onDrive(p, x, z, margin) || onLot(p, x, z, margin) || pathDistance(p, x, z) <= margin;
}

/**
 * The paved share of the square cell around each node of a grid (Spec 17 v1.6): streets with their
 * curbs, crossings, driveways and the blocks' own paved lots, by area, and the park's paths, counted on a
 * fine grid. Left out: the pavement inside rounded corners.
 */
export function pavedShare(p: Paved, g: { cell: number; originX: number; originZ: number; nx: number; nz: number }): Float32Array {
  if (isRoads(p)) return roadShare(p, g);
  // (A whole town's is worked out tile by tile: src/sim/towns/window.ts.)
  if (isRoadMap(p)) throw new Error("a whole town has no single field");
  const out = new Float32Array(g.nx * g.nz);
  const add = (x0: number, z0: number, x1: number, z1: number) => {
    const edge = (o: number, k: number) => o + (k - 0.5) * g.cell;
    const i1 = Math.min(g.nx - 1, Math.floor((x1 - g.originX) / g.cell + 0.5));
    const j1 = Math.min(g.nz - 1, Math.floor((z1 - g.originZ) / g.cell + 0.5));
    for (let j = Math.max(0, Math.floor((z0 - g.originZ) / g.cell + 0.5)); j <= j1; j++) {
      const h = Math.min(z1, edge(g.originZ, j + 1)) - Math.max(z0, edge(g.originZ, j));
      if (h <= 0) continue;
      for (let i = Math.max(0, Math.floor((x0 - g.originX) / g.cell + 0.5)); i <= i1; i++) {
        const w = Math.min(x1, edge(g.originX, i + 1)) - Math.max(x0, edge(g.originX, i));
        if (w > 0) out[i + j * g.nx]! += (w * h) / (g.cell * g.cell);
      }
    }
  };
  const h = STREETS.half + STREETS.curb;
  for (let j = 0; j <= p.nz; j++) {
    for (let i = 0; i <= p.nx; i++) {
      const a = p.arms[i + j * (p.nx + 1)]!;
      const x = p.x0 + i * p.blockX;
      const z = p.z0 + j * p.blockZ;
      if (a) add(x - h, z - h, x + h, z + h);
      if (a & ARM.south) add(x - h, z + h, x + h, z + p.blockZ - h);
      if (a & ARM.east) add(x + h, z - h, x + p.blockX - h, z + h);
    }
  }
  const perRow = p.nx * p.lots;
  for (let k = 0; k < p.drives.length / 4; k++) {
    const hw = p.drives[4 * k + 2]!;
    if (hw <= 0) continue;
    const row = Math.floor(k / perRow);
    const col = k % perRow;
    const x = p.x0 + Math.floor(col / p.lots) * p.blockX + p.lotStart + ((col % p.lots) + 0.5) * p.lotWidth + p.drives[4 * k]!;
    const line = p.z0 + Math.ceil(row / 2) * p.blockZ;
    const s = row % 2 ? -1 : 1;
    // (A drive is drawn on its own lot only: a wide one is two lots' halves.)
    const lx = p.x0 + Math.floor(col / p.lots) * p.blockX + p.lotStart + (col % p.lots) * p.lotWidth;
    const strip = (from: number, to: number, w: number) => add(Math.max(lx, x - w), Math.min(line + s * from, line + s * to), Math.min(lx + p.lotWidth, x + w), Math.max(line + s * from, line + s * to));
    // The flare as a strip of its mean width.
    const f = STREETS.half + STREETS.flareLength;
    strip(h, f, hw + flareOf(hw) / 2);
    strip(f, p.drives[4 * k + 1]!, hw);
  }
  for (let k = 0; k < p.blockLots.length; k += 4) if (p.blockLots[k + 2]! > p.blockLots[k]!) add(p.blockLots[k]!, p.blockLots[k + 1]!, p.blockLots[k + 2]!, p.blockLots[k + 3]!);
  if (p.park) {
    const d = PARK_PATHS.half / 2;
    for (let x = p.park.x0 + d / 2; x < p.park.x1; x += d)
      for (let z = p.park.z0 + d / 2; z < p.park.z1; z += d) if (pathDistance(p, x, z) <= 0) add(x - d / 2, z - d / 2, x + d / 2, z + d / 2);
  }
  for (let q = 0; q < out.length; q++) if (out[q]! > 1) out[q] = 1;
  return out;
}
