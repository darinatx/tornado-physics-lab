/**
 * Test neighborhood (Spec 05 v0.5): seeded suburban grid of DI 2 houses.
 */
import { CLASS_SHARES, TWO_STORY } from "../config/buildings";
import type { ConstructionClass } from "../config/buildings";
import { createHouse } from "../core/damage/building";
import type { Building, HouseSpec, Lot } from "../core/damage/types";
import { DEFAULT_LOT, rngFor } from "../core/structure/features";
import { createRng } from "./rng";

export const CITY = {
  extent: 2600,
  blockX: 200,
  blockZ: 110,
  street: 15,
  lotWidth: 23,
  lotsPerRow: 8,
  emptyShare: 0.1,
  garageShare: 0.6,
  /** Two-story homes among the mixed town's houses (Spec 05 v1.6): 2.29 of 10.23 million
   *  single-family homes in the West South Central states (EIA RECS 2020, table HC2.8). */
  twoStoryShare: 0.22,
  cell: 50,
} as const;

const WALL_COLORS = [0xe8e2d4, 0xd9d4c7, 0xcfd6dc, 0xe3d3b8, 0xbfc7b5, 0xd8c7b3, 0xf0ede6];
const ROOF_COLORS = [0x4a4d52, 0x5a4f46, 0x3e4349, 0x6b5a4c, 0x55585e];

export function pickClass(rng: () => number): ConstructionClass {
  const u = rng();
  if (u < CLASS_SHARES.weak) return "weak";
  if (u < CLASS_SHARES.weak + CLASS_SHARES.standard) return "standard";
  return "strong";
}

/**
 * The part of a lot (given in the street's frame, relative to the house centre) that lies inside
 * it in the house's own slightly turned frame (Spec 14: fences stay on their own lot).
 */
export function lotInHouseFrame(lot: Lot, turn: number): Lot {
  const s = Math.abs(Math.sin(turn));
  const dx = s * Math.max(Math.abs(lot.z0), Math.abs(lot.z1));
  const dz = s * Math.max(Math.abs(lot.x0), Math.abs(lot.x1));
  return { x0: lot.x0 + dx, x1: lot.x1 - dx, z0: lot.z0 + dz, z1: lot.z1 - dz };
}

/** A random house at (x, z) facing the street on its local −Z side when yaw = 0, on `lot`
 *  (street frame, relative to the house; the town's by default). */
export function randomHouseSpec(
  id: number,
  rng: () => number,
  x = 0,
  z = 0,
  baseYaw = 0,
  cls?: ConstructionClass,
  lot: Lot = DEFAULT_LOT,
): HouseSpec {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rng() * a.length)]!;
  const turn = ((rng() - 0.5) * 6 * Math.PI) / 180;
  return {
    id,
    x,
    z,
    yaw: baseYaw + turn,
    lot: lotInHouseFrame(lot, turn),
    width: 11 + rng() * 5,
    depth: 9 + rng() * 4,
    wallHeight: 2.8 + rng() * 0.4,
    roofRise: 1.5 + rng() * 1.0,
    cls: cls ?? pickClass(rng),
    frontFace: 3,
    hasGarage: rng() < CITY.garageShare,
    wallColor: pick(WALL_COLORS),
    roofColor: pick(ROOF_COLORS),
  };
}

/** The two-story home on a house's lot (Spec 22): its lot, place, facing, class, garage and colors,
 *  on a footprint of its own, all draws from `rng`. */
export function twoStorySpec(on: HouseSpec, rng: () => number): HouseSpec {
  const between = ([a, b]: readonly [number, number]) => a + rng() * (b - a);
  return {
    id: on.id, x: on.x, z: on.z, yaw: on.yaw, ...(on.lot ? { lot: on.lot } : {}),
    width: between(TWO_STORY.width),
    depth: between(TWO_STORY.depth),
    wallHeight: TWO_STORY.storyHeight + TWO_STORY.upperWall,
    roofRise: between(TWO_STORY.roofRise),
    cls: on.cls, frontFace: on.frontFace, hasGarage: on.hasGarage, wallColor: on.wallColor, roofColor: on.roofColor,
    stories: 2,
  };
}

/** The mixed town's houses with its share of two-story homes (CITY-10): each house's draw is its
 *  own, by the seed and its id, so every other house stays as it was. */
export function withTwoStoryHomes(seed: number, town: Neighborhood): Neighborhood {
  return neighborhoodOf(
    town.buildings.map((b) => {
      const rng = rngFor((Math.imul(seed ^ 0x3c6ef372, 0x9e3779b1) + b.id) >>> 0);
      return rng() < CITY.twoStoryShare ? createHouse(twoStorySpec(b, rng), rng) : b;
    }),
  );
}

export interface Neighborhood {
  readonly buildings: Building[];
  buildingAt(x: number, z: number): Building | null;
  /** Houses whose footprint (plus 3 m) reaches the grid cell at (x, z): debris hit tests (Spec 10). */
  near(x: number, z: number, y?: number): readonly Building[];
}

/**
 * The street row a house is in: the houses on one side of one street within a block (up to
 * 8, all at the same setback). Detail-zone physics groups (Spec 09). Deterministic from the
 * house's position alone.
 */
export function streetRowOf(b: Pick<Building, "x" | "z">): string {
  const block = Math.floor((b.x + CITY.extent / 2) / CITY.blockX);
  return `${block}:${b.z.toFixed(2)}`;
}

export function containsPoint(b: Building, x: number, z: number): boolean {
  const ox = b.shift?.x ?? 0;
  const oz = b.shift?.z ?? 0;
  const dx = x - (b.x + ox);
  const dz = z - (b.z + oz);
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  // Inverse of the yaw rotation: world → local.
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  return Math.abs(lx) <= b.width / 2 && Math.abs(lz) <= b.depth / 2;
}

const NONE: readonly Building[] = [];

/** The town's houses (optionally only those `keep` accepts: same houses, ids and properties). */
export function generateNeighborhood(seed: number, keep?: (b: Building) => boolean): Neighborhood {
  const rng = createRng(seed ^ 0x9e3779b9);
  const half = CITY.extent / 2;
  const buildings: Building[] = [];
  const innerX = CITY.blockX - CITY.street;
  const innerZ = CITY.blockZ - CITY.street;
  const lotsSpan = CITY.lotsPerRow * CITY.lotWidth;
  const lotMargin = (innerX - lotsSpan) / 2;

  for (let bx = -half; bx + CITY.blockX <= half + 1e-6; bx += CITY.blockX) {
    for (let bz = -half; bz + CITY.blockZ <= half + 1e-6; bz += CITY.blockZ) {
      const x0 = bx + CITY.street / 2 + lotMargin;
      const z0 = bz + CITY.street / 2;
      for (let row = 0; row < 2; row++) {
        // Row 0 faces the street at −Z (yaw 0, front face local −Z); row 1 faces +Z (yaw π).
        const yaw = row === 0 ? 0 : Math.PI;
        for (let i = 0; i < CITY.lotsPerRow; i++) {
          if (rng() < CITY.emptyShare) continue;
          const x = x0 + CITY.lotWidth * (i + 0.5);
          // Set back toward the street: 8 m from the street edge to the house center line.
          const setback = row === 0 ? z0 + 13 : z0 + innerZ - 13;
          const spec = randomHouseSpec(buildings.length, rng, x, setback, yaw);
          buildings.push(createHouse(spec, rng));
        }
      }
    }
  }

  if (keep) {
    const kept = buildings.filter(keep);
    buildings.length = 0;
    buildings.push(...kept);
  }
  return neighborhoodOf(buildings);
}

/** Lookups over a given list of houses (the town's, or an explicit layout: Spec 08 v1.5). */
export function neighborhoodOf(buildings: Building[]): Neighborhood {
  // Spatial grid for lookups: a list for each cell of the square the buildings take up (by number, not by a text key:
  // each flying piece asks several times a step).
  const cellOf = (v: number) => Math.floor(v / CITY.cell);
  const cells = buildings.map((b) => {
    const r = Math.hypot(b.width, b.depth) / 2 + 3;
    return { b, i0: cellOf(b.x - r), i1: cellOf(b.x + r), j0: cellOf(b.z - r), j1: cellOf(b.z + r) };
  });
  const least = (f: (c: (typeof cells)[number]) => number) => cells.reduce((m, c) => Math.min(m, f(c)), Infinity);
  const i0 = least((c) => c.i0);
  const j0 = least((c) => c.j0);
  const ni = cells.length ? 1 - least((c) => -c.i1) - i0 : 0;
  const nj = cells.length ? 1 - least((c) => -c.j1) - j0 : 0;
  const grid = new Array<Building[]>(ni * nj).fill(NONE as Building[]);
  for (const c of cells)
    for (let i = c.i0; i <= c.i1; i++)
      for (let j = c.j0; j <= c.j1; j++) {
        const k = (i - i0) * nj + j - j0;
        if (grid[k] === NONE) grid[k] = [c.b];
        else grid[k]!.push(c.b);
      }
  const near = (x: number, z: number): readonly Building[] => {
    const i = cellOf(x) - i0;
    const j = cellOf(z) - j0;
    return i >= 0 && j >= 0 && i < ni && j < nj ? grid[i * nj + j]! : NONE;
  };

  return {
    buildings,
    buildingAt: (x, z) => near(x, z).find((b) => containsPoint(b, x, z)) ?? null,
    near,
  };
}
