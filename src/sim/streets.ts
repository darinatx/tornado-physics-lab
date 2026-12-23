/**
 * The mixed town's streets, driveways, lot entrances and parking stalls (Spec 05 v1.4), worked out
 * from its plan and its houses' own specs: no random draws, so nothing else in the town changes with
 * them.
 */
import { LAYOUT } from "../config/buildings";
import { BLOCK_TYPES } from "../config/blockTypes";
import { PARKING, STREETS } from "../config/terrain";
import type { BlockSpec } from "../core/blocks/types";
import { townDoorX } from "../core/damage/layout";
import type { Building } from "../core/damage/types";
import { ARM, STALL_PITCH } from "../core/terrain/paving";
import type { Paving } from "../core/terrain/paving";
import { CITY } from "./city";
import type { PavedLot, Rect, TownPlan } from "./mixedTown";

/** A garage door's drawn width (m), from its wall panel's length. */
export const garageDoorWidth = (panelLen: number): number => Math.min(LAYOUT.garageWidth, panelLen * 0.9);

/** The stalls in front of a building on its lot (`Paving.stalls`' 8 numbers), or null for no room. */
export function stallField(lot: Rect, b: BlockSpec): number[] | null {
  const { width: w, length, aisle } = PARKING;
  const north = Math.cos(b.yaw) > 0; // the front faces −Z
  const street = north ? lot.z0 : lot.z1;
  const into = north ? 1 : -1;
  const yard = Math.abs(b.z - into * (b.depth / 2) - street);
  const mid = (lot.x0 + lot.x1) / 2;
  const span = (z: number, len: number) => (north ? [z, z + len] : [z - len, z]) as [number, number];
  const half = (lot.x1 - lot.x0) / 2 - PARKING.edge;
  if (BLOCK_TYPES[b.type].glassEvery > 0) {
    // A store: double rows from the street's aisle to the drive lane along the shops.
    const room = yard - aisle - (PARKING.walkway + aisle);
    const n = Math.floor(room / w);
    const rows = Math.floor((2 * half - aisle) / STALL_PITCH);
    if (n < 1 || rows < 1) return null;
    const [z0, z1] = span(street + into * (aisle + (room - n * w) / 2), n * w);
    const spine = mid - ((rows - 1) / 2) * STALL_PITCH;
    const reach = ((rows - 1) / 2) * STALL_PITCH + length;
    return [mid - reach, z0, mid + reach, z1, 0, spine, 0, 0];
  }
  // One row along the street, a second across the aisle where trucks still have their yard, open at the
  // entrances; the stalls are counted from the lot's middle.
  if (yard < PARKING.edge + length + aisle) return null;
  const from = (k: number) => Math.abs(CITY.blockX / 2 - ((CITY.blockX - CITY.lotsPerRow * CITY.lotWidth) / 2 + (k + 0.5) * CITY.lotWidth));
  const clear = STREETS.entranceHalf + PARKING.entranceClear;
  const inner = Math.floor((Math.min(...STREETS.entranceLots.map(from)) - clear) / w) * w;
  const outer = Math.ceil((Math.max(...STREETS.entranceLots.map(from)) + clear) / w) * w;
  const reach = Math.floor(half / w) * w;
  const spine = street + into * PARKING.edge;
  const [z0, z1] = span(spine, yard >= PARKING.edge + STALL_PITCH + PARKING.truckYard ? STALL_PITCH : length);
  return [mid - reach, z0, mid + reach, z1, 1, spine, inner, outer];
}

/** An apartment court's stalls: a row along each side and a double one in the middle, open where the drives
 *  come in from both streets. */
export function courtStalls(r: Rect): number[] {
  const { width: w, aisle } = PARKING;
  const mx = (r.x0 + r.x1) / 2;
  const mz = (r.z0 + r.z1) / 2;
  const reach = Math.floor(((r.x1 - r.x0) / 2 - aisle) / w) * w;
  return [mx - reach, mz - STALL_PITCH, mx + reach, mz + STALL_PITCH, 1, mz, -1, Math.ceil((aisle / 2 + PARKING.entranceClear / 2) / w) * w];
}

/** One of the mall's lots: double rows from north to south, side by side from an aisle along the side street in, as
 *  many as fit; whole stalls from an aisle at the street it lies on, or about its middle where it lies on none. */
export function mallStalls(r: PavedLot): number[] | null {
  const { width: w, length, aisle, edge } = PARKING;
  const n = Math.floor((r.z1 - r.z0 - (r.inner ? 0 : aisle)) / w);
  const rows = Math.floor((r.x1 - r.x0 - edge) / STALL_PITCH);
  if (n < 1 || rows < 1) return null;
  const z0 = r.inner ? (r.z0 + r.z1 - n * w) / 2 : r.south ? r.z1 - aisle - n * w : r.z0 + aisle;
  const first = r.east ? r.x1 - edge - aisle - length : r.x0 + edge + aisle + length;
  const last = first + (r.east ? -1 : 1) * (rows - 1) * STALL_PITCH;
  return [Math.min(first, last) - length, z0, Math.max(first, last) + length, z0 + n * w, 0, first, 0, 0];
}

/** A lot's stalls beside its building: an aisle along its street, then double rows and a last single one,
 *  with an aisle at each end of them. */
export function lotStalls(r: Rect & { south?: true }): number[] | null {
  if (r.south) {
    // The same, seen from the other side.
    const f = lotStalls({ x0: r.x0, x1: r.x1, z0: -r.z1, z1: -r.z0 });
    return f && [f[0]!, -f[3]!, f[2]!, -f[1]!, f[4]!, -f[5]!, f[6]!, f[7]!];
  }
  const { width: w, length, aisle, edge } = PARKING;
  const mid = (r.x0 + r.x1) / 2;
  const reach = (Math.floor((r.x1 - r.x0 - 2 * aisle) / w) * w) / 2;
  const first = r.z0 + aisle + length;
  const more = Math.floor((r.z1 - edge - first) / STALL_PITCH + 1e-6);
  if (reach <= 0 || more < 0) return null;
  return [mid - reach, r.z0 + aisle, mid + reach, first + more * STALL_PITCH, 1, first, 0, 0];
}

const stallsOf = (r: PavedLot, blocks: readonly BlockSpec[]): number[] | null =>
  r.use === "court" ? courtStalls(r) : r.use === "lot" ? lotStalls(r) : r.use === "mall" ? mallStalls(r) : r.use === "lane" || r.block === undefined ? null : stallField(r, blocks[r.block]!);

export function townPaving(plan: Pick<TownPlan, "pavement" | "blocks" | "superblocks" | "park">, houses: readonly Building[]): Paving {
  const x0 = -CITY.extent / 2;
  const z0 = x0;
  const nx = Math.floor(CITY.extent / CITY.blockX + 1e-9);
  const nz = Math.floor(CITY.extent / CITY.blockZ + 1e-9);
  const lots = CITY.lotsPerRow;
  const lotStart = (CITY.blockX - lots * CITY.lotWidth) / 2;
  /** Is the street along this stretch of a center line closed: strictly inside a superblock's plot? */
  const shut = (x: number, z: number) => plan.superblocks.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  const arms = new Uint8Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * CITY.blockX;
      const z = z0 + j * CITY.blockZ;
      let a = 0;
      if (j > 0 && !shut(x, z - CITY.blockZ / 2)) a |= ARM.north;
      if (j < nz && !shut(x, z + CITY.blockZ / 2)) a |= ARM.south;
      if (i < nx && !shut(x + CITY.blockX / 2, z)) a |= ARM.east;
      if (i > 0 && !shut(x - CITY.blockX / 2, z)) a |= ARM.west;
      arms[i + j * (nx + 1)] = a;
    }
  }
  const drives = new Float32Array(4 * nx * lots * 2 * nz);
  const set = (bi: number, lot: number, row: number, d: readonly [number, number, number, number]) => drives.set(d, 4 * (bi * lots + lot + row * nx * lots));
  for (const b of houses) {
    const g = b.panels.find((p) => p.isGarage);
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    // A garage's driveway, or else the front door's walk.
    const u = g ? g.u : townDoorX(b, 3);
    const half = g ? garageDoorWidth(g.len) / 2 + STREETS.driveMargin : STREETS.walkHalf;
    // The door's middle on the front wall, and the street it faces (row 0 north, row 1 south).
    const x = b.x + u * c - (b.depth / 2) * s;
    const z = b.z - u * s - (b.depth / 2) * c;
    const bi = Math.floor((b.x - x0) / CITY.blockX);
    const bj = Math.floor((b.z - z0) / CITY.blockZ);
    const north = c > 0;
    const line = z0 + (north ? bj : bj + 1) * CITY.blockZ;
    const lot = Math.floor((b.x - x0 - bi * CITY.blockX - lotStart) / CITY.lotWidth);
    const mid = x0 + bi * CITY.blockX + lotStart + (lot + 0.5) * CITY.lotWidth;
    const slope = (north ? -1 : 1) * (s / c);
    set(bi, lot, north ? 2 * bj : 2 * bj + 1, [x - mid, Math.abs(z - line), half, slope]);
  }
  const stalls = new Float32Array(8 * nx * nz);
  const blockLots = new Float32Array(4 * nx * nz);
  const E = STREETS.entranceHalf;
  const toEdge = CITY.street / 2 + 0.5;
  for (const r of plan.pavement) {
    const i = Math.floor(((r.x0 + r.x1) / 2 - x0) / CITY.blockX);
    const j0 = Math.floor((r.z0 - z0) / CITY.blockZ);
    const j1 = Math.floor((r.z1 - z0) / CITY.blockZ);
    const f = stallsOf(r, plan.blocks);
    // (A superblock's blocks share one field.)
    const i0 = Math.floor((r.x0 - x0) / CITY.blockX);
    const i1 = Math.floor((r.x1 - x0) / CITY.blockX);
    if (f) for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) stalls.set(f, 8 * (k + j * nx));
    const first = 2 * j0;
    const last = 2 * j1 + 1;
    if (r.use === "store" || r.use === "yard") {
      for (const row of [first, last]) for (const lot of STREETS.entranceLots) set(i, lot, row, [0, toEdge, E, 0]);
      continue;
    }
    if (r.use === "mall") {
      // (Its ground is paved as a zone.) Two entrances from the street a corner lot lies on.
      if (!r.inner) for (const lot of STREETS.entranceLots) set(i, lot, r.south ? last : first, [0, toEdge, E, 0]);
      continue;
    }
    blockLots.set([r.x0, r.z0, r.x1, r.z1], 4 * (i + j0 * nx));
    const west = x0 + i * CITY.blockX;
    if (r.use === "court") {
      // One drive from each street, down the middle of the block: two lots' halves.
      const reach = r.z0 - (z0 + j0 * CITY.blockZ) + 0.5;
      for (const row of [first, last]) for (const [lot, off] of [[lots / 2 - 1, CITY.lotWidth / 2], [lots / 2, -CITY.lotWidth / 2]] as const) set(i, lot, row, [off, reach, PARKING.aisle / 2, 0]);
    } else if (r.use === "lot") {
      // Two entrances from the street it lies on, on the first and last house lots wholly inside it.
      const at = (x: number) => (x - west - lotStart) / CITY.lotWidth;
      const a = Math.ceil(at(r.x0 - 2 * PARKING.edge));
      const b = Math.floor(at(r.x1 + 2 * PARKING.edge)) - 1;
      for (const lot of [Math.max(0, a), Math.min(lots - 1, b)]) set(i, lot, r.south ? last : first, [0, toEdge, E, 0]);
    }
  }
  return { x0, z0, blockX: CITY.blockX, blockZ: CITY.blockZ, nx, nz, lotStart, lotWidth: CITY.lotWidth, lots, arms, drives, stalls, blockLots, ...(plan.park && { park: plan.park }) };
}
