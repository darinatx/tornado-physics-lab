/**
 * The mixed town (Spec 05 v1.1): a hand-planned small city on the houses-only town's street grid.
 * Zones are whole blocks; the rest keep their houses. Zones join as their types are built.
 */
import type { BlockTypeId } from "../config/blockTypes";
import { BLOCK_TYPES } from "../config/blockTypes";
import { randomBlockSpec } from "../core/blocks/layout";
import type { BlockSpec } from "../core/blocks/types";
import type { Paving } from "../core/terrain/paving";
import type { GroundCover } from "../core/terrain/roughness";
import { CITY, generateNeighborhood, pickClass, withTwoStoryHomes } from "./city";
import type { Neighborhood } from "./city";
import { createRng } from "./rng";
import { townPaving } from "./streets";
import { townCover } from "./terrain";

export type TownId = "houses" | "mixed";

/** The town the app opens on (the user's choice, 2026-12-21); the sim itself defaults to houses. */
export const APP_TOWN: TownId = "mixed";

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Zone extends Rect {
  id: "shopping" | "industrial";
  label: string;
}

export interface TownPlan {
  zones: Zone[];
  blocks: BlockSpec[];
  /** Each building's paved lot, in `blocks`' order (m). */
  pavement: Rect[];
  /** Does this point's block keep its houses? */
  houseAt(x: number, z: number): boolean;
}

/** Blocks (i, j), west to east and north to south, without the streets around them. */
export function blockRect(i0: number, j0: number, i1 = i0, j1 = j0): Rect {
  const h = CITY.extent / 2;
  const s = CITY.street / 2;
  return { x0: -h + i0 * CITY.blockX + s, x1: -h + (i1 + 1) * CITY.blockX - s, z0: -h + j0 * CITY.blockZ + s, z1: -h + (j1 + 1) * CITY.blockZ - s };
}

/** Typed buildings' ids start here, clear of the houses'. */
export const BLOCK_ID_BASE = 100_000;

/** Yard kept between a building's back and its plot's edge (m). */
const REAR_YARD = 7;

const ZONES: readonly { id: Zone["id"]; label: string; i: readonly [number, number]; j: readonly [number, number] }[] = [
  { id: "shopping", label: "Shopping strip", i: [4, 7], j: [15, 16] },
  { id: "industrial", label: "Industrial edge", i: [0, 2], j: [19, 22] },
];

/** The plots: which type stands on which blocks, and the way its front faces. */
const PLOTS: readonly { type: BlockTypeId; at: readonly [number, number, number, number]; front: "north" | "south" }[] = [
  { type: "bigBox", at: [4, 15, 4, 16], front: "north" },
  { type: "stripMall", at: [5, 15, 5, 15], front: "north" },
  { type: "stripMall", at: [5, 16, 5, 16], front: "south" },
  { type: "stripMall", at: [6, 15, 6, 15], front: "north" },
  { type: "stripMall", at: [6, 16, 6, 16], front: "south" },
  { type: "bigBox", at: [7, 15, 7, 16], front: "south" },
  ...[0, 1, 2].flatMap((i) =>
    [19, 20, 21, 22].map((j) => ({ type: ((i + j) % 2 ? "warehouse" : "metalBuilding") as BlockTypeId, at: [i, j, i, j] as const, front: (j % 2 ? "north" : "south") as "north" | "south" })),
  ),
];

export function mixedTownPlan(seed: number): TownPlan {
  const rng = createRng(seed ^ 0x51f15e3d);
  const blocks: BlockSpec[] = [];
  const pavement: Rect[] = [];
  for (const p of PLOTS) {
    const r = blockRect(...p.at);
    // Fronts face −Z (north) at yaw 0; the back stands a yard off the far edge of the plot.
    const spec = randomBlockSpec(p.type, BLOCK_ID_BASE + blocks.length, rng, 0, 0, p.front === "north" ? 0 : Math.PI, pickClass(rng));
    const room = r.x1 - r.x0 - spec.width - 2 * REAR_YARD;
    spec.x = (r.x0 + r.x1) / 2 + (rng() - 0.5) * 0.5 * Math.max(0, room);
    const back = REAR_YARD + spec.depth / 2;
    spec.z = p.front === "north" ? r.z1 - back : r.z0 + back;
    blocks.push(spec);
    pavement.push(r);
  }
  const zones = ZONES.map((z) => ({ id: z.id, label: z.label, ...blockRect(z.i[0], z.j[0], z.i[1], z.j[1]) }));
  return {
    zones,
    blocks,
    pavement,
    houseAt: (x, z) => !zones.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1),
  };
}

/** A town's houses. The mixed town keeps the houses-only town's outside its zones: the same
 *  houses, with the same ids and draws (CITY-07), but for its two-story homes (CITY-10). */
export function townHouses(seed: number, town: TownId = "houses"): Neighborhood {
  if (town === "houses") return generateNeighborhood(seed);
  const plan = mixedTownPlan(seed);
  return withTwoStoryHomes(seed, generateNeighborhood(seed, (b) => plan.houseAt(b.x, b.z)));
}

/** A town's ground cover (Spec 17): lawn over its square and farmland around; in the mixed town the
 *  zones are paved and its streets and driveways laid (`paving`: the world's, when there is one). */
export function coverOf(town: TownId, seed: number, paving?: Paving | null): GroundCover {
  const base = townCover(CITY.extent);
  if (town === "houses") return base;
  const plan = mixedTownPlan(seed);
  return {
    ...base,
    rects: [...base.rects, ...plan.zones.map(({ x0, z0, x1, z1 }) => ({ x0, z0, x1, z1, kind: "pavement" as const }))],
    paving: paving ?? townPaving(plan, townHouses(seed, town).buildings),
  };
}

/** What stands in the mixed town, for the panel: "4 strip malls, 2 big-box stores, …". */
export function planSummary(blocks: readonly Pick<BlockSpec, "type">[]): string {
  const n = new Map<BlockTypeId, number>();
  for (const b of blocks) n.set(b.type, (n.get(b.type) ?? 0) + 1);
  return [...n].map(([t, k]) => `${k} ${BLOCK_TYPES[t].label.toLowerCase()}${k > 1 ? "s" : ""}`).join(", ");
}
