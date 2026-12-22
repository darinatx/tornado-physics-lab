/**
 * The mixed town (Spec 05 v1.1): a hand-planned small city on the houses-only town's street grid.
 * Zones are whole blocks; the rest keep their houses. Zones join as their types are built.
 */
import type { BlockTypeId } from "../config/blockTypes";
import { BLOCK_TYPES, blockTypePlural } from "../config/blockTypes";
import { PARKING, STREETS } from "../config/terrain";
import { buildingSpecs, footprint, isLead, randomBlockSpec } from "../core/blocks/layout";
import type { BlockSpec } from "../core/blocks/types";
import { STALL_PITCH } from "../core/terrain/paving";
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
  id: "shopping" | "industrial" | "apartments" | "park" | "school" | "church";
  label: string;
}

/** A paved piece of ground: a store's or a yard's whole plot, an apartment court, a church's or the
 *  school's lot, or the park's lane. */
export interface PavedLot extends Rect {
  use: "store" | "yard" | "court" | "lot" | "lane";
  /** The building in front of whose doors it lies (`blocks`' index): stores' and yards'. */
  block?: number;
}

export interface TownPlan {
  zones: Zone[];
  blocks: BlockSpec[];
  /** Paved lots, the stores' and yards' first, in `blocks`' order. */
  pavement: PavedLot[];
  /** Plots of more than one block: the streets inside them are closed. */
  superblocks: Rect[];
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
/** Slice B's zones (m; look only): a building's yard to its street; how far an apartment building's middle
 *  is from its block's; between the school and its lot, and the lot's width; the park's lane, its spaces and
 *  how far a unit's end stands from the lane. */
const YARD = { apartment: 7, church: 6, school: 12, side: 10 } as const;
const APARTMENT_OFF = 50;
const SCHOOL_LOT = 64;
const PARK = { lane: 6, space: 14, perSide: 13, setback: 3, empty: 0.1, double: 0.1 } as const;
/** Rows of a lot's stalls behind its aisle along the street: its depth for so many spines (m). */
const lotDepth = (spines: number): number => PARKING.aisle + PARKING.length + (spines - 1) * STALL_PITCH + PARKING.edge;
/** Half the depth of an apartment court: two aisles, each between two rows. */
const COURT_HALF = STALL_PITCH + PARKING.edge;

const ZONES: readonly { id: Zone["id"]; label: string; i: readonly [number, number]; j: readonly [number, number] }[] = [
  { id: "shopping", label: "Shopping strip", i: [4, 7], j: [15, 16] },
  { id: "industrial", label: "Industrial edge", i: [0, 2], j: [19, 22] },
];

/** The apartments' blocks (Spec 05 decision 6: seven complexes on ten blocks). */
const APARTMENTS: readonly (readonly [i: number, j0: number, j1: number])[] = [
  [8, 5, 5],
  [4, 8, 9],
  [1, 12, 12],
  [8, 12, 13],
  [5, 14, 14],
  [9, 16, 16],
  [4, 18, 19],
];
/** The mobile home park (Spec 05 decision 7: on the default EF4's path; moving it is this line). */
const PARK_AT = { i: [3, 4], j: [20, 21] } as const;
const SCHOOL_AT = { i: [9, 10], j: 5 } as const;
/** Churches: block, and the first of the three lots on its north row; the church stands on that one. */
const CHURCHES: readonly { i: number; j: number; lot: number }[] = [
  { i: 2, j: 7, lot: 2 },
  { i: 9, j: 2, lot: 3 },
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
  const pavement: PavedLot[] = [];
  for (const p of PLOTS) {
    const r = blockRect(...p.at);
    // Fronts face −Z (north) at yaw 0; the back stands a yard off the far edge of the plot.
    const spec = randomBlockSpec(p.type, BLOCK_ID_BASE + blocks.length, rng, 0, 0, p.front === "north" ? 0 : Math.PI, pickClass(rng));
    const room = r.x1 - r.x0 - spec.width - 2 * REAR_YARD;
    spec.x = (r.x0 + r.x1) / 2 + (rng() - 0.5) * 0.5 * Math.max(0, room);
    const back = REAR_YARD + spec.depth / 2;
    spec.z = p.front === "north" ? r.z1 - back : r.z0 + back;
    pavement.push({ ...r, use: BLOCK_TYPES[p.type].glassEvery > 0 ? "store" : "yard", block: blocks.length });
    blocks.push(spec);
  }
  const zones: Zone[] = ZONES.map((z) => ({ id: z.id, label: z.label, ...blockRect(z.i[0], z.j[0], z.i[1], z.j[1]) }));
  const superblocks: Rect[] = PLOTS.filter((p) => p.at[0] !== p.at[2] || p.at[1] !== p.at[3]).map((p) => blockRect(...p.at));

  // Slice B's (v1.6) draw from a stream of their own, so nothing above changes with them.
  const more = createRng(seed ^ 0x2b7e1516);
  const add = (list: BlockSpec[]) => blocks.push(...list);
  const nextId = () => BLOCK_ID_BASE + blocks.length;

  for (const [i, j0, j1] of APARTMENTS) {
    zones.push({ id: "apartments", label: "Apartments", ...blockRect(i, j0, i, j1) });
    for (let j = j0; j <= j1; j++) {
      const r = blockRect(i, j);
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      for (const north of [true, false])
        for (const side of [-1, 1]) {
          const [b] = buildingSpecs("apartments", nextId(), more, cx + side * APARTMENT_OFF, 0, north ? 0 : Math.PI, pickClass(more)) as [BlockSpec];
          b.z = north ? r.z0 + YARD.apartment + b.depth / 2 : r.z1 - YARD.apartment - b.depth / 2;
          add([b]);
        }
      pavement.push({ use: "court", x0: r.x0 + PARKING.aisle, x1: r.x1 - PARKING.aisle, z0: cz - COURT_HALF, z1: cz + COURT_HALF });
    }
  }

  zones.push({ id: "park", label: "Mobile home park", ...blockRect(PARK_AT.i[0], PARK_AT.j[0], PARK_AT.i[1], PARK_AT.j[1]) });
  for (let j = PARK_AT.j[0]; j <= PARK_AT.j[1]; j++)
    for (let i = PARK_AT.i[0]; i <= PARK_AT.i[1]; i++) {
      const r = blockRect(i, j);
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      // Its lane runs through the block, from one side street's curb to the other's.
      const out = CITY.street / 2 - STREETS.half;
      pavement.push({ use: "lane", x0: r.x0 - out, x1: r.x1 + out, z0: cz - PARK.lane / 2, z1: cz + PARK.lane / 2 });
      for (const side of [-1, 1])
        for (let k = 0; k < PARK.perSide; k++) {
          const empty = more() < PARK.empty;
          const kind = more() < PARK.double ? "doubleWide" : "singleWide";
          const [b] = buildingSpecs(kind, nextId(), more, cx + (k + 0.5 - PARK.perSide / 2) * PARK.space, 0, (side * Math.PI) / 2, pickClass(more)) as [BlockSpec];
          b.z = cz + side * (PARK.lane / 2 + PARK.setback + b.width / 2);
          if (!empty) add([b]);
        }
    }

  {
    const r = blockRect(SCHOOL_AT.i[0], SCHOOL_AT.j, SCHOOL_AT.i[1], SCHOOL_AT.j);
    zones.push({ id: "school", label: "Elementary school", ...r });
    superblocks.push(r);
    const list = buildingSpecs("school", nextId(), more, 0, 0, 0, pickClass(more));
    const f = footprint(list);
    for (const b of list) {
      b.x += r.x0 + YARD.side - f.x0;
      b.z += r.z0 + YARD.school - f.z0;
    }
    add(list);
    const x0 = footprint(list).x1 + YARD.side;
    pavement.push({ use: "lot", x0, x1: x0 + SCHOOL_LOT, z0: r.z0, z1: r.z0 + lotDepth(3) });
  }

  for (const c of CHURCHES) {
    const r = blockRect(c.i, c.j);
    const lots = (k: number) => (r.x0 + r.x1) / 2 + (c.lot + k - CITY.lotsPerRow / 2) * CITY.lotWidth;
    zones.push({ id: "church", label: "Church", x0: lots(0), x1: lots(3), z0: r.z0, z1: (r.z0 + r.z1) / 2 });
    // Its length runs back from the street, the steeple first.
    const list = buildingSpecs("church", nextId(), more, lots(0.5), 0, Math.PI / 2, pickClass(more));
    const f = footprint(list);
    for (const b of list) b.z += r.z0 + YARD.church - f.z0;
    add(list);
    pavement.push({ use: "lot", x0: lots(1) + PARKING.edge, x1: lots(3) - PARKING.edge, z0: r.z0, z1: r.z0 + lotDepth(2) });
  }
  return {
    zones,
    blocks,
    pavement,
    superblocks,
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
 *  shopping and industrial zones are paved, courts, lots and lanes too (`Paving.blockLots`), and its streets and driveways laid (`paving`: the world's, when there is one). */
export function coverOf(town: TownId, seed: number, paving?: Paving | null): GroundCover {
  const base = townCover(CITY.extent);
  if (town === "houses") return base;
  const plan = mixedTownPlan(seed);
  return {
    ...base,
    rects: [...base.rects, ...plan.zones.filter((z) => z.id === "shopping" || z.id === "industrial").map(({ x0, z0, x1, z1 }) => ({ x0, z0, x1, z1, kind: "pavement" as const }))],
    paving: paving ?? townPaving(plan, townHouses(seed, town).buildings),
  };
}

/** What stands in the mixed town, for the panel: "4 strip malls, 2 big-box stores, …". */
export function planSummary(blocks: readonly Pick<BlockSpec, "type" | "id" | "group">[]): string {
  const n = new Map<BlockTypeId, number>();
  for (const b of blocks) if (isLead(b)) n.set(b.type, (n.get(b.type) ?? 0) + 1);
  return [...n].map(([t, k]) => `${k} ${k > 1 ? blockTypePlural(t) : BLOCK_TYPES[t].label.toLowerCase()}`).join(", ");
}
