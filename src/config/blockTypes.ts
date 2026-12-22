/**
 * Building types made of bays and cells (Spec 22): dimensions, masses, pressure coefficients,
 * capacities and damage rules. SI units; capacities are net pressures in Pa unless noted.
 */
import type { ConstructionClass } from "./buildings";
import { DAMAGE_INDICATORS } from "./damageIndicators";
import type { DiId } from "./damageIndicators";

export type BlockTypeId = "stripMall" | "bigBox" | "warehouse" | "metalBuilding";
export const BLOCK_TYPE_IDS: readonly BlockTypeId[] = ["stripMall", "bigBox", "warehouse", "metalBuilding"];

/** Component classes. `panel`, `purlin`, `anchorage`, `bracing` and `frame` are metal buildings'. */
export const BLOCK_PARTS = [
  "trim",
  "cover",
  "glass",
  "door",
  "deck",
  "parapet",
  "canopy",
  "hvac",
  "roof",
  "wall",
  "endWall",
  "crossWall",
  "panel",
  "purlin",
  "anchorage",
  "bracing",
  "frame",
] as const;
export type BlockPart = (typeof BLOCK_PARTS)[number];

export const BLOCK_PART_LABEL: Record<BlockPart, string> = {
  trim: "Edge trim and signs",
  cover: "Roof covering",
  glass: "Storefront glass",
  door: "Overhead doors",
  deck: "Roof deck",
  parapet: "Parapet",
  canopy: "Covered walkway",
  hvac: "Rooftop units",
  roof: "Roof structure (joists)",
  wall: "Exterior walls",
  endWall: "End walls",
  crossWall: "Walls between shops",
  panel: "Metal panels",
  purlin: "Roof purlins",
  anchorage: "Column anchorage",
  bracing: "X-bracing",
  frame: "Rigid frames",
};

/** What a part is counted in ("" for one-offs). */
export const BLOCK_PART_UNIT: Record<BlockPart, string> = {
  trim: "bays",
  cover: "sections",
  glass: "windows",
  door: "doors",
  deck: "sections",
  parapet: "bays",
  canopy: "bays",
  hvac: "units",
  roof: "sections",
  wall: "bays",
  endWall: "bays",
  crossWall: "walls",
  panel: "sections",
  purlin: "sections",
  anchorage: "frames",
  bracing: "",
  frame: "frames",
};

export interface BlockType {
  id: BlockTypeId;
  label: string;
  di: DiId;
  family: "box" | "metal";
  /** Plan ranges (m): along the front (local X), and front to back (local Z). */
  width: readonly [number, number];
  depth: readonly [number, number];
  /** Slab to roof diaphragm (m). */
  height: number;
  /** Target bay length (m); the front's and sides' real ones divide the plan exactly. */
  bay: number;
  /** Bays per shop, drawn per shop; null: the whole block is one room. */
  shopBays: readonly [number, number] | null;
  /** Front bays with glass: every n-th (0: none), and the glass's size in the bay (m). */
  glassEvery: number;
  glass: { width: number; height: number };
  /** Overhead doors: every n-th bay of a face, or a count spread along it. */
  doors: { face: 1 | 3; every?: number; count?: number } | null;
  door: { width: number; height: number };
  /** Parapet height (m); 0: none. */
  parapet: number;
  /** Canopy depth along the front (m); 0: none. */
  canopy: number;
  /** One rooftop unit per this roof area (m²), or one per shop; 0: none. */
  hvacPer: number | "shop";
  /** Unit mass range (kg) and size (m). */
  hvacMass: readonly [number, number];
  /** Faces whose walls carry the roof. */
  bearing: readonly number[];
  /** Steel columns at the inner corners of the roof cells carry what no wall does. Without them a
   *  box building's joists span from the front wall to the rear one. */
  columns: boolean;
  /** Dead load of the roof structure, deck and covering (Pa), against uplift. */
  roofDead: number;
  /** Deck and covering alone (Pa). */
  deckDead: number;
  /** Wall weight (Pa) and thickness (m). */
  wallWeight: number;
  wallThickness: number;
  /** Share of the wall's bending strength its base connection has. */
  baseStrength: number;
  /** Parapet weight (Pa): the wall itself, or a light façade. */
  parapetWeight: number;
}

/** Masses the dead loads don't give (Spec 22, Debris): kg/m², trim kg/m. */
export const BLOCK_MASS = {
  /** 22 ga, 38 mm steel deck (~1.7 psf); the covering is the rest of `deckDead`. */
  deck: 8.3,
  /** 6 mm glass. */
  glass: 15,
  /** Insulated sectional steel door (~3.5 psf). */
  door: 17,
  /** Steel posts and beams, deck, soffit (estimate). */
  canopy: 35,
  /** Edge metal and its nailer (estimate, kg/m). */
  trim: 4,
  /** 200 mm Z-purlins at 1.5 m (~1 psf); the frames are the rest of a metal building's dead load. */
  purlin: 5,
} as const;

/** Glass starts this high above the floor (m). */
export const GLASS_SILL = 0.3;

const HVAC_MASS = [400, 900] as const;

export const BLOCK_TYPES: Record<BlockTypeId, BlockType> = {
  stripMall: {
    id: "stripMall",
    label: "Strip mall",
    di: 10,
    family: "box",
    width: [120, 170],
    depth: [20, 26],
    height: 4.5,
    bay: 6,
    shopBays: [1, 2],
    glassEvery: 1,
    glass: { width: 4.5, height: 2.7 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1.0,
    canopy: 3,
    hvacPer: "shop",
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false,
    roofDead: 350,
    deckDead: 200,
    wallWeight: 2300,
    wallThickness: 0.2,
    baseStrength: 0.4,
    parapetWeight: 600, // stud and stucco
  },
  bigBox: {
    id: "bigBox",
    label: "Big-box store",
    di: 12,
    family: "box",
    width: [80, 130],
    depth: [60, 100],
    height: 7,
    bay: 9,
    shopBays: null,
    glassEvery: 4,
    glass: { width: 7, height: 3.5 },
    doors: { face: 1, count: 2 },
    door: { width: 3.6, height: 4.2 },
    parapet: 0.8,
    canopy: 0,
    hvacPer: 500,
    hvacMass: HVAC_MASS,
    bearing: [0, 1, 2, 3],
    columns: true,
    roofDead: 350,
    deckDead: 200,
    wallWeight: 2300,
    wallThickness: 0.2,
    baseStrength: 0.4,
    parapetWeight: 2300,
  },
  warehouse: {
    id: "warehouse",
    label: "Warehouse",
    di: 23,
    family: "box",
    width: [60, 120],
    depth: [40, 70],
    height: 8.5,
    bay: 8,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: { face: 3, every: 3 },
    door: { width: 3.6, height: 4.2 },
    parapet: 0.6,
    canopy: 0,
    hvacPer: 1500,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: true,
    roofDead: 400,
    deckDead: 200,
    wallWeight: 4200,
    wallThickness: 0.18,
    baseStrength: 0,
    parapetWeight: 4200,
  },
  metalBuilding: {
    id: "metalBuilding",
    label: "Metal building",
    di: 21,
    family: "metal",
    width: [60, 100],
    depth: [30, 45],
    height: 7.3,
    bay: 7.5,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: { face: 3, every: 4 },
    door: { width: 3.6, height: 4.2 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: false, // its frames
    roofDead: 250,
    deckDead: 80,
    wallWeight: 100,
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 0,
  },
};

/** External pressure coefficients for these buildings; walls use Spec 02's `CP`. Roofs: ASCE 7-10
 *  Fig. 30.4-2A (low-slope, h ≤ 18 m) at each part's tributary area; [corner, edge, field]. */
export const BLOCK_CP = {
  cover: [-2.8, -1.8, -1.0],
  deck: [-1.94, -1.45, -0.95],
  roof: [-1.1, -1.1, -0.9],
  /** A hole in the roof sees the roof's average suction, not its edges': Fig. 27.4-1 (θ < 10°,
   *  h/L ≤ 0.5: −0.9 to h from the windward edge, −0.5 to 2h, −0.3 beyond), over plans 4–12 h
   *  deep. */
  roofOpening: -0.4,
  /** Edge trim: Fig. 30.4-1 wall zones 5 (end bays) and 4. */
  trimEnd: 1.4,
  trim: 1.1,
  /** Parapets, §27.4.5: windward 1.5, leeward 1.0; along the wind an estimate. */
  parapet: { windward: 1.5, leeward: 1.0, side: 0.7 },
  /** Rooftop units, §29.5.1, on their side. */
  hvac: 1.9,
  /** Front canopy, net uplift: wind on the front, otherwise (engineering estimate). */
  canopy: { front: 1.2, other: 0.8 },
  /** Bare frame members' share of a clad wall's load (estimate: 0.3 m columns at 7.5 m, C_D 2,
   *  two faces). */
  bareFrame: 0.15,
  /** A bay that lost cladding has lost some of its sheets, not all; its girts and the sheets left
   *  still catch this share of the wind (estimate). */
  strippedBay: 0.5,
} as const;

/** Capacity multipliers. */
export const BLOCK_FACTORS = {
  /** Per lost neighbor roof cell (Spec 03's progressive rule). */
  neighbor: 0.85,
  /** A wall held on its base and one side only, against one spanning base to roof (estimate). */
  sideBraced: 0.45,
  /** A frame whose anchorage has failed. */
  unanchored: 0.5,
  /** Per fallen neighbor frame, once the bracing is gone. */
  fallenNeighbor: 0.6,
} as const;

/** Largest wind-sample spacing in plan (m) (Spec 22). */
export const BLOCK_SAMPLE_SPACING = 40;

/**
 * Capacities (Pa; walls: bending strength M in N·m per m). `null`: the type has no such part.
 * Engineering values: estimates from ordinary design strengths × typical overstrength; the
 * calibration must stay within 0.5–2 of them.
 */
export type BlockCapacities = Partial<Record<BlockPart, number>>;

export const BLOCK_ENGINEERING: Record<BlockTypeId, BlockCapacities> = {
  stripMall: {
    trim: 900, // field-formed light-gauge edge metal, ~19 psf
    cover: 2900, // FM 1-60 membrane, 60 psf
    glass: 1500, // tempered storefront, ~30 psf
    deck: 2400, // steel deck, arc-spot welds or screws, ~50 psf
    parapet: 2800, // stud-and-stucco façade above the roof, ~58 psf
    canopy: 1500, // light steel walkway cover, ~31 psf
    hvac: 2700, // curb straps, on the unit's side
    // joist seats, net uplift: q 17.6 psf (90 mph, exposure C, ASCE 7-98 to 7-05) × 1.28 less
    // 60% of the dead load, × 2 to ultimate: ~35 psf
    roof: 1700,
    wall: 7500, // N·m/m: 200 mm block, #5 bars at 1.2 m, expected (not nominal) steel strength
    endWall: 7500,
    crossWall: 2000, // 200 mm block between shops, held by front and rear walls only
  },
  bigBox: {
    trim: 900,
    cover: 2900,
    glass: 1500,
    door: 1200, // commercial sectional door, ~25 psf
    deck: 2400,
    parapet: 4000, // block, 0.8 m, partly reinforced
    hvac: 2700,
    roof: 1700,
    wall: 11000, // N·m/m: 200 mm block, #5 bars at 0.8 m, expected steel strength
  },
  warehouse: {
    trim: 900,
    cover: 2900,
    door: 1200,
    deck: 2400,
    parapet: 6000, // the panel's own top, 180 mm concrete
    hvac: 2700,
    roof: 1700,
    wall: 21000, // N·m/m: 180 mm tilt-up, #5 bars at 0.3 m, expected strength less 15% for its own sway
    endWall: 14000, // bars at 0.45 m
  },
  metalBuilding: {
    trim: 900,
    door: 1200,
    panel: 2400, // 26-gauge panels on screws, ~50 psf
    purlin: 2000, // cold-formed Z purlins, uplift, ~42 psf
    anchorage: 2000, // anchor bolts, on the frame's roof
    bracing: 2200, // rod bracing, on the end wall
    frame: 2300, // rigid frame, sway, on its wall
  },
};

/** Capacities in use: calibrated (scripts/calibrate-blocks.ts) against each type's damage table. */
export const BLOCK_CAPACITY: Record<BlockTypeId, BlockCapacities> = {
  stripMall: { ...BLOCK_ENGINEERING.stripMall, trim: 569, cover: 2292, deck: 2717, parapet: 2178, canopy: 973, roof: 1448, wall: 8153, endWall: 8153, crossWall: 1660 },
  bigBox: { ...BLOCK_ENGINEERING.bigBox, trim: 678, cover: 2480, deck: 2600, roof: 1260 },
  warehouse: { ...BLOCK_ENGINEERING.warehouse, trim: 788, cover: 3170, door: 686, deck: 2280, roof: 1495, endWall: 15305 },
  metalBuilding: { ...BLOCK_ENGINEERING.metalBuilding, trim: 776, door: 775, panel: 1957, purlin: 1511, anchorage: 1211, bracing: 2386, frame: 2400 }, // frame: DOD 7 and 8 together
};

/** What a damage rule measures: the lost share of a part, or one of these. */
export type DamageMeasure =
  | BlockPart
  /** Roof cells down, for any reason. */
  | "roofDown"
  /** Roof cells lifted off (not brought down by a wall). */
  | "roofLifted"
  /** All exterior wall bays. */
  | "anyWall";

/** All of these shares must be lost (share 0: any at all): of the whole building, or of its
 *  worst-hit third along the front ("all or a large section", as the scale words these rows). */
export interface DamageRule {
  all: readonly { of: DamageMeasure; share: number }[];
  section?: true;
}

const any = (of: DamageMeasure): DamageRule => ({ all: [{ of, share: 0 }] });
const whole = (of: DamageMeasure, share: number): DamageRule => ({ all: [{ of, share }] });
const section = (...all: [DamageMeasure, number][]): DamageRule => ({ all: all.map(([of, share]) => ({ of, share })), section: true });
const deckRules: readonly DamageRule[] = [any("deck"), any("hvac"), whole("cover", 0.2)];

/** Parts of the building "a large section" is judged over: thirds of its length. */
export const DAMAGE_SECTIONS = 3;

/** Spec 22's DOD table: for each DI, DOD d holds when any rule of row d − 1 does. */
export const DOD_RULES: Partial<Record<DiId, readonly (readonly DamageRule[])[]>> = {
  10: [
    [any("trim")],
    [any("cover")],
    [any("glass")],
    [any("deck")],
    [any("parapet")],
    [any("canopy")],
    [section(["roofDown", 0.5])],
    [section(["anyWall", 0.5])],
    [section(["anyWall", 0.9], ["roofDown", 0.9], ["crossWall", 1])],
  ],
  12: [
    [any("trim")],
    [any("cover")],
    deckRules,
    [section(["roofDown", 0.1])],
    [section(["roofLifted", 0.5])],
    [section(["anyWall", 0.5])],
    [section(["anyWall", 0.9], ["roofDown", 0.9])],
  ],
  21: [
    [any("trim")],
    [any("door")],
    [any("panel")],
    [any("anchorage")],
    [any("purlin")],
    [any("bracing")],
    [any("frame")],
    [whole("frame", 0.75)],
  ],
  23: [
    [any("trim")],
    [any("cover")],
    [any("door")],
    deckRules,
    [any("endWall")],
    [section(["wall", 0.25])],
    [section(["anyWall", 0.9], ["roofDown", 0.9])],
  ],
};

/** The DOD each part's capacity is calibrated to (0: fixed at its engineering value). */
export const BLOCK_CALIBRATION_DOD: Record<BlockTypeId, Partial<Record<BlockPart, number>>> = {
  // Glass breaks mostly from debris: engineering strength, checked in full town passes.
  stripMall: { trim: 1, cover: 2, glass: 0, deck: 4, parapet: 5, canopy: 6, roof: 7, wall: 8, endWall: 8, crossWall: 9 },
  // Walls fall because the roof has gone, so their row sets the roof, not the wall.
  bigBox: { trim: 1, cover: 2, deck: 3, roof: 5, wall: 0 },
  warehouse: { trim: 1, cover: 2, door: 3, deck: 4, endWall: 5, roof: 6, wall: 0 },
  metalBuilding: { trim: 1, door: 2, panel: 3, anchorage: 4, purlin: 5, bracing: 6, frame: 7 },
};

/**
 * Class factors: weak buildings reach a part's DOD at the scale's lower bound and strong ones at
 * its upper (as the survey assumes), so, load going with V², the wind ratio squared.
 */
export function blockClassFactor(type: BlockTypeId, part: BlockPart, cls: ConstructionClass): number {
  if (cls === "standard") return 1;
  const t = BLOCK_TYPES[type];
  const rows = DAMAGE_INDICATORS[t.di].rows;
  // Parts without a DOD of their own follow the roof structure's.
  const dod = BLOCK_CALIBRATION_DOD[type][part] || BLOCK_CALIBRATION_DOD[type].roof || rows.length;
  const r = rows[dod - 1]!;
  return ((cls === "weak" ? r.lower : r.upper) / r.expected) ** 2;
}

/** The construction classes (Spec 03) in words that fit these types: a house's name toe-nails and
 *  hurricane straps. */
export const BLOCK_CLASS_LABEL: Record<ConstructionClass, string> = {
  weak: "Weak (older or below-code connections)",
  standard: "Standard construction",
  strong: "Strong (above-code connections)",
};
