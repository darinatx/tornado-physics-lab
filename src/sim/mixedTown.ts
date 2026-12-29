/**
 * The mixed town (Spec 05 v1.1): a hand-planned small city on the houses-only town's street grid.
 * Zones are whole blocks; the rest keep their houses. Zones join as their types are built.
 */
import type { GeneratedId } from "./towns/townId";
import type { BlockTypeId, BuildingKind } from "../config/blockTypes";
import { BLOCK_TYPES, blockTypePlural } from "../config/blockTypes";
import { PARK_PATHS, PARKING, STREETS } from "../config/terrain";
import { buildingSpecs, footprint, isLead, randomBlockSpec } from "../core/blocks/layout";
import type { BlockSpec } from "../core/blocks/types";
import { STALL_PITCH } from "../core/terrain/paving";
import type { Paved } from "../core/terrain/paving";
import type { GroundCover } from "../core/terrain/roughness";
import { CITY, generateNeighborhood, pickClass, withTwoStoryHomes } from "./city";
import type { Neighborhood } from "./city";
import { createRng } from "./rng";
import { townPaving } from "./streets";
import { townCover } from "./terrain";

/** The two hand-planned towns (Spec 05), and the previews of generated ones (Spec 24; `previewTowns.ts`). */
export type HandTownId = "houses" | "mixed";
export type TownId = HandTownId | "ages" | "four" | GeneratedId;

/** The town the app opens on (the user's choice, 2026-12-21); the sim itself defaults to houses. */
export const APP_TOWN: TownId = "mixed";

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Zone extends Rect {
  id: "shopping" | "industrial" | "apartments" | "park" | "school" | "church" | "downtown" | "hospital" | "highSchool" | "mall";
  label: string;
}

/** A paved piece of ground: a store's or a yard's whole plot, a court behind apartments or main-street
 *  buildings, a church's, a school's or the hospital's lot, one of the mall's six,
 *  or the park's lane. */
export interface PavedLot extends Rect {
  use: "store" | "yard" | "court" | "lot" | "lane" | "mall";
  /** A lot whose street is to its south. */
  south?: true;
  /** The mall's: a lot on its east side; and one between two others, on no street to its north or south. */
  east?: true;
  inner?: true;
  /** The building in front of whose doors it lies (`blocks`' index): stores' and yards'. */
  block?: number;
}

/** A planted tree's place and the widest crown it has room for (m). */
export interface Planting {
  x: number;
  z: number;
  crown: number;
}

export interface TownPlan {
  zones: Zone[];
  blocks: BlockSpec[];
  /** Paved lots, the stores' and yards' first, in `blocks`' order. */
  pavement: PavedLot[];
  /** Downtown's paved plots, one a block at most, and the green pockets in them, alike about a block's middle. */
  grounds: Rect[];
  greens: Rect[];
  /** Downtown's park, out to the curbs round it: the streets' shader and cover lay its paths (Spec 05 v1.7). */
  park?: Rect;
  /** Downtown's trees, the hospital's and the schools'. */
  planting: Planting[];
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
 *  is from its block's; between the school and its lot, the hospital or high school and its own, and the school lot's width; the park's lane, its spaces and
 *  how far a unit's end stands from the lane. */
const YARD = { apartment: 7, church: 6, school: 12, side: 10, walk: 3 } as const;
const APARTMENT_OFF = 50;
const PARK = { lane: 6, space: 14, perSide: 13, setback: 3, empty: 0.1, double: 0.1 } as const;
/** Places every `step` m, centered between `a` and `b`. */
const evenly = (a: number, b: number, step: number): number[] => {
  const n = Math.max(0, Math.floor((b - a) / step));
  return Array.from({ length: n + 1 }, (_, k) => (a + b) / 2 + (k - n / 2) * step);
};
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
const SCHOOL_AT = { i: 9, j: 5 } as const;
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

/** Downtown (Spec 05 v1.7): 3 × 4 blocks with buildings on all four sides. Half of a block's north or south
 *  side: main-street buildings ("L"; "5L": the corner one has five stories, which the EF scale counts as a
 *  mid-rise), a mid-rise on the corner or a tower of so many stories, the church, or the green (null). An open
 *  block has no buildings beside its drives, only at its corners. */
type Half = "L" | "5L" | "church" | { mid: number } | { tower: number } | null;
const DOWNTOWN: readonly { i: number; j: number; open?: true; north: readonly [Half, Half]; south: readonly [Half, Half] }[] = [
  { i: 5, j: 10, north: ["L", "L"], south: ["L", "5L"] },
  { i: 6, j: 10, open: true, north: ["L", "L"], south: [{ mid: 6 }, "L"] },
  { i: 7, j: 10, north: ["L", "L"], south: ["5L", "L"] },
  { i: 5, j: 11, north: [{ mid: 12 }, "L"], south: ["L", "L"] },
  { i: 6, j: 11, north: [{ tower: 38 }, { mid: 8 }], south: ["5L", "church"] },
  { i: 7, j: 11, north: ["L", "L"], south: ["L", { mid: 10 }] },
  { i: 5, j: 12, north: ["L", "L"], south: ["L", "L"] },
  { i: 6, j: 12, north: [null, "L"], south: [null, { tower: 24 }] },
  { i: 7, j: 12, north: ["L", { mid: 14 }], south: ["L", "L"] },
  { i: 5, j: 13, open: true, north: ["L", "L"], south: ["5L", "L"] },
  { i: 6, j: 13, open: true, north: ["L", "L"], south: ["L", "L"] },
  { i: 7, j: 13, open: true, north: ["L", "L"], south: ["L", "L"] },
];
/** Downtown's measures (m; look only). Along a north or south side, from the block's middle: the drive's half
 *  width, a building's room beside it, a green pocket, then the corner's buildings. */
const MAIN_STREET = {
  /** Between main-street buildings' side walls. */
  gap: 0.15,
  alley: 5,
  inner: 33,
  pocket: 57,
  /** How often a corner has two buildings instead of a wide one. */
  pair: 0.5,
  /** A front from its plot's edge: the sidewalk, and a tower's plaza. */
  front: 3,
  towerFront: 6,
  /** A side street's building: how deep, how wide at least, and clear of the corners' backs. */
  sideDepth: 22,
  sideWidth: 15,
  sideClear: 4,
  /** Kept between a building's back and the court. */
  back: 1,
} as const;
/** Downtown's trees, the hospital's and the schools' (m; look only): along the curbs, how far from the street's middle and from the block's
 *  corners; in a pocket, about its middle; in a row on the lawn through a tower's plaza, how far from its ends and the walls, and no lawn narrower than `least` each side; on a school's or the hospital's lawns, in from the edge; in the park, along the diagonal walks from the middle, how far beside them and short of their ends, and a clump, from the middle.
 *  `crown`: the widest crown each has room for; `least`: no tree with less. */
const PLANTING = {
  least: 5,
  street: { spacing: 15, off: 5.9, corner: 8, crown: 8.5 },
  pocket: { step: 9, crown: 10 },
  plaza: { spacing: 13, end: 8, wall: 1.5, least: 2, crown: 10 },
  green: { inset: 9, spacing: 13, crown: 11 },
  park: { from: 16, step: 11, beside: 5, clear: 10, clump: [[24, -6], [31, 2], [22, 6]], crown: 9 },
} as const;
/** Slice C's other plots (blocks), and their yards (m; look only). */
const HOSPITAL_AT = { i: 8, j: 11 } as const;
const HIGH_SCHOOL_AT = { i: 3, j: 12 } as const;
const MALL_AT: Record<"i" | "j", readonly [number, number]> = { i: [10, 11], j: [15, 17] };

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
  /** Move a building made at the origin to (x, z) by its footprint's north-west corner, and add it. */
  const place = (list: BlockSpec[], x: number, z: number): Rect => {
    const f = footprint(list);
    for (const b of list) {
      b.x += x - f.x0;
      b.z += z - f.z0;
    }
    add(list);
    return footprint(list);
  };
  /** A school or the hospital on its one block, its lot a walk's width from its doors; planted below. */
  const lawns: { r: Rect; g: Rect; lot: Rect }[] = [];
  const besideLot = (r: Rect, list: BlockSpec[]): void => {
    const g = place(list, r.x0 + YARD.side, r.z0 + YARD.school);
    const lot = { x0: g.x1 + YARD.walk, x1: r.x1, z0: r.z0, z1: r.z0 + lotDepth(4) };
    pavement.push({ use: "lot", ...lot });
    lawns.push({ r, g, lot });
  };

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
    const r = blockRect(SCHOOL_AT.i, SCHOOL_AT.j);
    zones.push({ id: "school", label: "Elementary school", ...r });
    besideLot(r, buildingSpecs("school", nextId(), more, 0, 0, 0, pickClass(more)));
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

  // Slice C's (v1.7), from a third stream.
  const last = createRng(seed ^ 0x3c6ef372);
  const grounds: Rect[] = [];
  const greens: Rect[] = [];
  const planting: Planting[] = [];
  let park: Rect | undefined;
  zones.push({ id: "downtown", label: "Downtown", ...blockRect(5, 10, 7, 13) });
  for (const d of DOWNTOWN) {
    const M = MAIN_STREET;
    const r = blockRect(d.i, d.j);
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const half = { x: (r.x1 - r.x0) / 2, z: (r.z1 - r.z0) / 2 };
    const halves = [...d.north, ...d.south];
    const court = !halves.some((h) => h && typeof h === "object" && "tower" in h);
    // A court fits between two rows no deeper than this.
    const maxDepth = court ? half.z - M.front - COURT_HALF - M.back : half.z - 4;
    // The open ground between the two rows' backs.
    const clear = [r.z0, r.z1];
    /** Move a building made at the origin: its footprint's middle, along the street, to `at`, its front to the sidewalk. */
    const stand = (list: BlockSpec[], face: "north" | "south" | "west" | "east", at: number, front: number): Rect => {
      const f = footprint(list);
      const side = face === "west" || face === "east";
      const dx = side ? (face === "west" ? r.x0 + front - f.x0 : r.x1 - front - f.x1) : at - (f.x0 + f.x1) / 2;
      const dz = side ? at - (f.z0 + f.z1) / 2 : face === "north" ? r.z0 + front - f.z0 : r.z1 - front - f.z1;
      for (const b of list) {
        b.x += dx;
        b.z += dz;
      }
      add(list);
      const at0 = footprint(list);
      if (face === "north") clear[0] = Math.max(clear[0]!, at0.z1);
      if (face === "south") clear[1] = Math.min(clear[1]!, at0.z0);
      return at0;
    };
    const lowRise = (width: number, depth: number, yaw: number): BlockSpec[] => {
      const list = buildingSpecs("lowRise", nextId(), last, 0, 0, yaw, pickClass(last), { maxDepth: depth });
      list[0]!.width = width;
      return list;
    };
    // The corners' backs, for the side streets' buildings between them.
    const backs = { west: [r.z0, r.z1], east: [r.z0, r.z1] };
    for (const face of ["north", "south"] as const)
      for (const side of [-1, 1] as const) {
        const what = d[face][side < 0 ? 0 : 1];
        const yaw = face === "north" ? 0 : Math.PI;
        const x = (u: number) => cx + side * u;
        if (what === null) continue;
        if (what === "church") {
          stand(buildingSpecs("church", nextId(), last, 0, 0, face === "north" ? Math.PI / 2 : -Math.PI / 2, pickClass(last)), face, x(half.x / 2), YARD.church);
          continue;
        }
        if (typeof what === "object" && "tower" in what) {
          pickClass(last); // the towers don't use theirs (Spec 05 decision 15); drawn, so the buildings after them keep their own
          stand(buildingSpecs("highRise", nextId(), last, 0, 0, yaw, "standard", { stories: what.tower, maxDepth }), face, x(half.x / 2), M.towerFront);
          continue;
        }
        // (Its side wall is on the side street's sidewalk.)
        const end = half.x - M.front;
        const room = end - M.pocket;
        const back = (f: Rect) => {
          const b = backs[side < 0 ? "west" : "east"];
          if (face === "north") b[0] = Math.max(b[0]!, f.z1);
          else b[1] = Math.min(b[1]!, f.z0);
        };
        if (what === "L") {
          // One wide building on the corner, or two side by side.
          const cut = last() < M.pair ? 0.4 + 0.2 * last() : 0;
          let from = end;
          for (const w of cut ? [cut * (room - M.gap), (1 - cut) * (room - M.gap)] : [room]) {
            back(stand(lowRise(w, maxDepth, yaw), face, x(from - w / 2), M.front));
            from -= w + M.gap;
          }
        } else {
          const list = buildingSpecs("midRise", nextId(), last, 0, 0, yaw, pickClass(last), { stories: what === "5L" ? 5 : what.mid, maxDepth, maxWidth: room });
          back(stand(list, face, x(end - list[0]!.width / 2), M.front));
        }
        if (!d.open) stand(lowRise(M.inner - M.alley, maxDepth, yaw), face, x((M.inner + M.alley) / 2), M.front);
      }
    if (!court) {
      // Paved but for the green: the half with nothing on it.
      const green = d.north[0] === null && d.south[0] === null;
      grounds.push(green ? { ...r, x0: cx - M.alley } : r);
      // A strip of lawn with a row of trees through the middle, as wide as the rows' backs leave (alike about the
      // block's middle, as the pockets are; on the green's half it is lawn already).
      const { plaza } = PLANTING;
      const [X, Z] = [half.x - plaza.end, Math.min(cz - clear[0]!, clear[1]! - cz) - plaza.wall];
      if (Z >= plaza.least) {
        for (const [x0, x1] of [[cx - X, cx], [cx, cx + X]] as const) for (const [z0, z1] of [[cz - Z, cz], [cz, cz + Z]] as const) greens.push({ x0, x1, z0, z1 });
        for (const x of evenly(green ? cx + plaza.spacing / 2 : cx - X, cx + X, plaza.spacing)) planting.push({ x, z: cz, crown: plaza.crown });
      }
      if (green) {
        // Its park, out to the curbs: trees in pairs along the diagonal walks, one in the round bed, and a clump on
        // the lawns to the west and east; the other two lawns stay open.
        const verge = CITY.street / 2 - STREETS.half - STREETS.curb;
        park = { x0: r.x0 - verge, x1: cx - M.alley, z0: r.z0 - verge, z1: r.z1 + verge };
        const [mx, mz] = [(park.x0 + park.x1) / 2, (park.z0 + park.z1) / 2];
        const [a, b] = [(park.x1 - park.x0) / 2 - PARK_PATHS.edge, (park.z1 - park.z0) / 2 - PARK_PATHS.edge];
        const L = Math.hypot(a, b);
        const { from, step, beside, clear: end, crown } = PLANTING.park;
        planting.push({ x: mx, z: mz, crown: 2 * PARK_PATHS.ring[0] });
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1])
            for (let s = from; s <= L - end; s += step)
              for (const o of [-beside, beside]) planting.push({ x: mx + sx * ((s * a - o * b) / L), z: mz + sz * ((s * b + o * a) / L), crown });
          for (const [u, v] of PLANTING.park.clump) planting.push({ x: mx + sx * u, z: mz + v, crown });
        }
      }
      continue;
    }
    for (const face of ["west", "east"] as const) {
      const [z0, z1] = backs[face];
      const wide = Math.min(z1! - z0! - 2 * M.sideClear, M.sideWidth + last() * (BLOCK_TYPES.lowRise.width[1] - M.sideWidth));
      stand(lowRise(wide, M.sideDepth, face === "west" ? Math.PI / 2 : -Math.PI / 2), face, (z0! + z1!) / 2, M.front);
    }
    const reach = half.x - M.front - M.sideDepth - M.back;
    pavement.push({ use: "court", x0: cx - reach, x1: cx + reach, z0: cz - COURT_HALF, z1: cz + COURT_HALF });
    grounds.push(r);
    // Its four pockets, alike about the block's middle (the ground's shader keeps one band per block).
    const [g0, g1] = [d.open ? M.alley + 2 : M.inner + 1, M.pocket - 1];
    const [h0, h1] = [COURT_HALF + M.back, half.z - M.front];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const [mx, mz] = [cx + (sx * (g0 + g1)) / 2, cz + (sz * (h0 + h1)) / 2];
        greens.push({ x0: mx - (g1 - g0) / 2, x1: mx + (g1 - g0) / 2, z0: mz - (h1 - h0) / 2, z1: mz + (h1 - h0) / 2 });
        const { step, crown } = PLANTING.pocket;
        for (let k = d.open ? -2 : -0.5; k <= (d.open ? 2 : 0.5); k++) planting.push({ x: mx + k * step, z: mz + (Math.abs(k * 2) % 4 === 0 ? 1 : -1) * sz * 4, crown });
      }
  }
  /** Street trees in the grass strip along every curb of a block. */
  const lineStreets = (r: Rect) => {
    const { spacing, off, corner, crown } = PLANTING.street;
    const out = CITY.street / 2 - off;
    for (const x of evenly(r.x0 + corner, r.x1 - corner, spacing)) for (const z of [r.z0 - out, r.z1 + out]) planting.push({ x, z, crown });
    for (const z of evenly(r.z0 + corner, r.z1 - corner, spacing)) for (const x of [r.x0 - out, r.x1 + out]) planting.push({ x, z, crown });
  };
  for (const d of DOWNTOWN) lineStreets(blockRect(d.i, d.j));
  for (const [kind, label, at] of [["hospital", "Hospital", HOSPITAL_AT], ["highSchool", "High school", HIGH_SCHOOL_AT]] as const) {
    const r = blockRect(at.i, at.j);
    zones.push({ id: kind, label, ...r });
    besideLot(r, buildingSpecs(kind, nextId(), last, 0, 0, 0, pickClass(last)));
  }
  // Trees along their streets, and on the lawns before and behind the building and behind the lot.
  for (const { r, g, lot } of lawns) {
    lineStreets(r);
    const { inset, spacing, crown } = PLANTING.green;
    for (const x of evenly(g.x0, g.x1, spacing)) planting.push({ x, z: (g.z1 + r.z1) / 2, crown }, { x, z: (r.z0 + g.z0) / 2, crown });
    for (const x of evenly(lot.x0 + inset, lot.x1 - inset, spacing)) planting.push({ x, z: (lot.z1 + r.z1) / 2, crown });
  }
  {
    // The mall in the middle of its plot, with a lot on each of its blocks, an aisle between one and the next, in to
    // the drive lane along the nearest walls.
    const { i, j } = MALL_AT;
    const r = blockRect(i[0], j[0], i[1], j[1]);
    zones.push({ id: "mall", label: "Shopping mall", ...r });
    superblocks.push(r);
    const list = buildingSpecs("mall", nextId(), last, 0, 0, 0, pickClass(last));
    const f = footprint(list);
    place(list, (r.x0 + r.x1 - f.x1 + f.x0) / 2, (r.z0 + r.z1 - f.z1 + f.z0) / 2);
    const lane = PARKING.walkway + PARKING.aisle;
    const half = (CITY.street - PARKING.aisle) / 2;
    for (const east of [false, true])
      for (let k = j[0]; k <= j[1]; k++) {
        const cell = blockRect(i[0], k);
        const [north, south] = [k === j[0], k === j[1]];
        const z0 = north ? r.z0 : cell.z0 - half;
        const z1 = south ? r.z1 : cell.z1 + half;
        const beside = footprint(list.filter((b) => footprint([b]).z0 < z1 && footprint([b]).z1 > z0));
        const [x0, x1] = east ? [beside.x1 + lane, r.x1] : [r.x0, beside.x0 - lane];
        pavement.push({ use: "mall", x0, x1, z0, z1, ...(east && { east }), ...(south && { south }), ...(!north && !south && { inner: true }) });
      }
  }
  // Each crown as wide as its place allows, clear of the walls; no tree where that is under a small one's.
  const walls = blocks.map((b) => footprint([b]));
  for (const q of planting) for (const f of walls) q.crown = Math.min(q.crown, 1.95 * Math.hypot(Math.max(f.x0 - q.x, 0, q.x - f.x1), Math.max(f.z0 - q.z, 0, q.z - f.z1)));
  return {
    zones,
    blocks,
    pavement,
    grounds,
    greens,
    park,
    planting: planting.filter((q) => q.crown >= PLANTING.least),
    superblocks,
    houseAt: (x, z) => !zones.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1),
  };
}

/** A town's houses. The mixed town keeps the houses-only town's outside its zones: the same
 *  houses, with the same ids and draws (CITY-07), but for its two-story homes (CITY-10). */
export function townHouses(seed: number, town: HandTownId = "houses"): Neighborhood {
  if (town === "houses") return generateNeighborhood(seed);
  const plan = mixedTownPlan(seed);
  return withTwoStoryHomes(seed, generateNeighborhood(seed, (b) => plan.houseAt(b.x, b.z)));
}

/** Zones paved from edge to edge. */
const PAVED_ZONES: ReadonlySet<Zone["id"]> = new Set(["shopping", "industrial", "mall"]);

/** A town's ground cover (Spec 17): lawn over its square and farmland around; in the mixed town the
 *  shopping and industrial zones, the mall's and downtown's plots are paved but for its green pockets, courts, lots and lanes too (`Paving.blockLots`), and its streets and driveways laid (`paving`: the world's, when there is one). */
export function coverOf(town: HandTownId, seed: number, paving?: Paved | null): GroundCover {
  const base = townCover(CITY.extent);
  if (town === "houses") return base;
  const plan = mixedTownPlan(seed);
  return {
    ...base,
    rects: [...base.rects, ...plan.zones.filter((z) => PAVED_ZONES.has(z.id)).map(({ x0, z0, x1, z1 }) => ({ x0, z0, x1, z1, kind: "pavement" as const })), ...plan.grounds.map((r) => ({ ...r, kind: "pavement" as const })), ...plan.greens.map((r) => ({ ...r, kind: "lawn" as const, green: true as const }))],
    paving: paving ?? townPaving(plan, townHouses(seed, town).buildings),
  };
}

/** What stands in the mixed town, for the panel: "4 strip malls, 2 big-box stores, …". */
export function planSummary(blocks: readonly Pick<BlockSpec, "type" | "id" | "group">[]): string {
  const n = new Map<BlockTypeId, number>();
  for (const b of blocks) if (isLead(b)) n.set(b.type, (n.get(b.type) ?? 0) + 1);
  return [...n].map(([t, k]) => `${k} ${k > 1 ? blockTypePlural(t) : BLOCK_TYPES[t].label.toLowerCase()}`).join(", ");
}
