/**
 * The mixed town's streets, driveways and lot entrances (Spec 05 v1.3), worked out from its plan and
 * its houses' own specs: no random draws, so nothing else in the town changes with them.
 */
import { LAYOUT } from "../config/buildings";
import { STREETS } from "../config/terrain";
import type { Building } from "../core/damage/types";
import { ARM } from "../core/terrain/paving";
import type { Paving } from "../core/terrain/paving";
import { CITY } from "./city";
import type { TownPlan } from "./mixedTown";

/** A garage door's drawn width (m), from its wall panel's length. */
export const garageDoorWidth = (panelLen: number): number => Math.min(LAYOUT.garageWidth, panelLen * 0.9);

export function townPaving(plan: Pick<TownPlan, "pavement">, houses: readonly Building[]): Paving {
  const x0 = -CITY.extent / 2;
  const z0 = x0;
  const nx = Math.floor(CITY.extent / CITY.blockX + 1e-9);
  const nz = Math.floor(CITY.extent / CITY.blockZ + 1e-9);
  const lots = CITY.lotsPerRow;
  const lotStart = (CITY.blockX - lots * CITY.lotWidth) / 2;
  /** Is the street along this stretch of a center line closed: strictly inside a superblock's plot? */
  const shut = (x: number, z: number) => plan.pavement.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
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
    if (!g) continue;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    // The door's middle on the front wall, and the street it faces (row 0 north, row 1 south).
    const x = b.x + g.u * c - (b.depth / 2) * s;
    const z = b.z - g.u * s - (b.depth / 2) * c;
    const bi = Math.floor((b.x - x0) / CITY.blockX);
    const bj = Math.floor((b.z - z0) / CITY.blockZ);
    const north = c > 0;
    const line = z0 + (north ? bj : bj + 1) * CITY.blockZ;
    const lot = Math.floor((b.x - x0 - bi * CITY.blockX - lotStart) / CITY.lotWidth);
    const mid = x0 + bi * CITY.blockX + lotStart + (lot + 0.5) * CITY.lotWidth;
    const slope = (north ? -1 : 1) * (s / c);
    set(bi, lot, north ? 2 * bj : 2 * bj + 1, [x - mid, Math.abs(z - line), garageDoorWidth(g.len) / 2 + STREETS.driveMargin, slope]);
  }
  for (const r of plan.pavement) {
    const bi = Math.floor((r.x0 - x0) / CITY.blockX);
    const first = 2 * Math.floor((r.z0 - z0) / CITY.blockZ);
    const last = 2 * Math.floor((r.z1 - z0) / CITY.blockZ) + 1;
    for (const row of [first, last]) for (const lot of STREETS.entranceLots) set(bi, lot, row, [0, CITY.street / 2 + 0.5, STREETS.entranceHalf, 0]);
  }
  return { x0, z0, blockX: CITY.blockX, blockZ: CITY.blockZ, nx, nz, lotStart, lotWidth: CITY.lotWidth, lots, arms, drives };
}
