/**
 * Building types made of bays and cells (Spec 22): dimensions, masses, pressure coefficients,
 * capacities and damage rules. SI units; capacities are net pressures in Pa unless noted.
 */
import type { ConstructionClass } from "./buildings";
import { DAMAGE_INDICATORS } from "./damageIndicators";
import type { DiId } from "./damageIndicators";

export const BLOCK_TYPE_IDS = [
  "stripMall", "bigBox", "warehouse", "metalBuilding",
  "singleWide", "doubleWide", "apartments", "schoolWing", "schoolGym", "churchNave", "churchSteeple",
  "lowRise", "midRise", "highRise", "hospitalMain", "hospitalWing", "highWing", "highGym", "auditorium", "mallHall", "mallAnchor", "penthouse",
  "oldBrick",
  "barn", "machineShed", "farmBin", "commercialBin", "towerSilo",
] as const;
export type BlockTypeId = (typeof BLOCK_TYPE_IDS)[number];

/** Whole buildings, by the blocks they are made of; the first is the one a survey counts. */
export const BUILDING_KINDS = {
  stripMall: ["stripMall"],
  bigBox: ["bigBox"],
  warehouse: ["warehouse"],
  metalBuilding: ["metalBuilding"],
  singleWide: ["singleWide"],
  doubleWide: ["doubleWide"],
  apartments: ["apartments"],
  school: ["schoolWing", "schoolWing", "schoolGym"],
  church: ["churchNave", "churchSteeple"],
  lowRise: ["lowRise"],
  midRise: ["midRise", "penthouse"],
  highRise: ["highRise", "penthouse"],
  hospital: ["hospitalMain", "hospitalWing", "hospitalWing", "penthouse"],
  highSchool: ["highWing", "highWing", "highGym", "auditorium"],
  mall: ["mallHall", "mallAnchor", "mallAnchor", "mallHall", "mallAnchor", "mallHall", "mallAnchor"],
  oldBrick: ["oldBrick"],
  barn: ["barn"],
  machineShed: ["machineShed"],
  farmBin: ["farmBin"],
  commercialBin: ["commercialBin"],
  towerSilo: ["towerSilo"],
} as const satisfies Record<string, readonly BlockTypeId[]>;
export type BuildingKind = keyof typeof BUILDING_KINDS;
export const BUILDING_KIND_IDS = Object.keys(BUILDING_KINDS) as readonly BuildingKind[];

/** Component classes. `panel`, `purlin`, `anchorage`, `bracing` and `frame` are metal buildings';
 *  `slide` to `wreck` are what happens to a mobile home as one body; a grain bin buckles, goes over (`roll`) and folds
 *  (`wreck`), and a tower silo's `foot` is its full part (Spec 25). */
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
  "veneer",
  "floor",
  "spire",
  "slide",
  "roll",
  "shell",
  "chassis",
  "wreck",
  "buckle",
  "foot",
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
  veneer: "Brick veneer",
  floor: "Upper floors",
  spire: "Spire",
  slide: "Slid off its piers",
  roll: "Rolled over",
  shell: "Roof and walls torn off as it rolled",
  chassis: "Undercarriage torn off",
  wreck: "Broken apart",
  buckle: "Wall buckled",
  foot: "Full part down",
};

/** Framed buildings' (Spec 22 v1.11). */
const FRAMED_LABEL: Partial<Record<BlockPart, string>> = {
  trim: "Roof edge metal",
  glass: "Windows",
  roof: "Roof structure",
  wall: "Façade panels",
  crossWall: "Inside walls",
  hvac: "Rooftop units",
  frame: "Frame permanently deformed",
};

/** Barns' and machine sheds' (Spec 25). */
const BARN_LABEL: Partial<Record<BlockPart, string>> = { trim: "Edge trim", deck: "Roof panels", door: "Large door", roof: "Roof structure (trusses)", wall: "Walls (posts and siding)" };

/** Grain bins' (Spec 25). */
const BIN_LABEL: Partial<Record<BlockPart, string>> = { roof: "Roof", buckle: "Wall caved in", roll: "Torn off its pad", wreck: "Folded up" };

/** A part's name on a building whose own differs. */
export const BLOCK_TYPE_PART_LABEL: Partial<Record<BlockTypeId, Partial<Record<BlockPart, string>>>> = {
  singleWide: { trim: "Skirting", glass: "Windows", roof: "Roof structure" },
  doubleWide: { trim: "Skirting", glass: "Windows", roof: "Roof structure (trusses)", canopy: "Porch" },
  apartments: { trim: "Eaves and gutters", glass: "Windows", roof: "Roof structure (trusses)", crossWall: "Walls between units" },
  schoolWing: { glass: "Windows", door: "Exit doors", crossWall: "Walls between classrooms" },
  schoolGym: { glass: "Windows", door: "Exit doors", crossWall: "Walls between classrooms" },
  churchNave: { trim: "Eaves and gutters", glass: "Windows and louvers", roof: "Roof structure (trusses)" },
  churchSteeple: { trim: "Eaves and gutters", glass: "Windows and louvers", roof: "Roof structure (trusses)" },
  ...Object.fromEntries((["lowRise", "midRise", "highRise", "hospitalMain", "hospitalWing", "mallHall", "mallAnchor", "penthouse"] as const).map((k) => [k, FRAMED_LABEL])),
  highWing: { ...FRAMED_LABEL, door: "Exit doors", crossWall: "Walls between classrooms", wall: "Exterior walls" },
  highGym: { trim: "Eaves and gutters", crossWall: "Walls between classrooms" },
  auditorium: { trim: "Eaves and gutters", crossWall: "Walls between classrooms" },
  oldBrick: { trim: "Cornice", glass: "Windows", wall: "Brick walls", roof: "Roof structure (wooden joists)" },
  barn: BARN_LABEL,
  machineShed: BARN_LABEL,
  farmBin: BIN_LABEL,
  commercialBin: BIN_LABEL,
  towerSilo: { roof: "Cap", wall: "Empty part down", foot: "Full part down" },
};
/** A type's name for several: "churches". */
export const blockTypePlural = (type: BlockTypeId): string => {
  const s = BLOCK_TYPES[type].label.toLowerCase();
  return /(ch|s)$/.test(s) ? `${s}es` : `${s}s`;
};
export const blockPartLabel = (type: BlockTypeId, part: BlockPart): string => BLOCK_TYPE_PART_LABEL[type]?.[part] ?? BLOCK_PART_LABEL[part];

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
  veneer: "bays",
  floor: "sections",
  spire: "",
  slide: "",
  roll: "",
  shell: "",
  chassis: "",
  wreck: "",
  buckle: "",
  foot: "",
};

export interface BlockType {
  id: BlockTypeId;
  label: string;
  di: DiId;
  /** `framed`: a steel or concrete frame holds the floors, roof and façade panels (Spec 22 v1.11); `round`: a bin or silo (Spec 25). */
  family: "box" | "metal" | "framed" | "round";
  /** Plan ranges (m): along the front (local X), and front to back (local Z). */
  width: readonly [number, number];
  depth: readonly [number, number];
  /** Slab to roof diaphragm (m); of one story when there are several. */
  height: number;
  /** Stories, drawn per building (absent: one). */
  stories?: readonly [number, number];
  /** Rise over run of a gable roof whose ridge runs along X (absent: flat). */
  pitch?: number;
  /** Target bay length (m); the front's and sides' real ones divide the plan exactly. */
  bay: number;
  /** Bays per shop, drawn per shop; null: the whole block is one room. */
  shopBays: readonly [number, number] | null;
  /** Bays with glass: every n-th (0: none), the glass's size in the bay and its sill above the
   *  story's floor (m; absent: GLASS_SILL). */
  glassEvery: number;
  glass: { width: number; height: number; sill?: number };
  /** The ground story's glass along the front, where it is a storefront's. */
  shopFront?: { width: number; height: number; sill: number };
  /** Faces with glass (absent: the front only), and whether only the top story has it. */
  glassFaces?: readonly number[];
  glassTop?: true;
  /** Overhead doors: every n-th bay of a face, or a count spread along it. */
  doors: { face: 1 | 3; every?: number; count?: number } | null;
  door: { width: number; height: number };
  /** One large door wider than a bay, at the middle of a face, unless its site says otherwise (`BlockSpec.gate`; Spec 25). */
  gate?: Gate;
  /** Parapet height (m); 0: none. */
  parapet: number;
  /** Canopy depth along the front (m); 0: none. `canopyBays`: only the front's middle bays. */
  canopy: number;
  canopyBays?: number;
  /** One rooftop unit per this roof area (m²), or one per shop; 0: none. */
  hvacPer: number | "shop";
  /** Unit mass range (kg) and size (m). */
  hvacMass: readonly [number, number];
  /** Faces whose walls carry the roof: joists that no column holds span between them. */
  bearing: readonly number[];
  /** Steel columns at the inner corners of the roof cells carry what no wall does. Without them a
   *  box building's joists span from the front wall to the rear one. */
  columns: boolean;
  /** Bearing walls inside do the same (not drawn or hit). */
  innerWalls?: true;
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
  /** Weight of the walls inside (Pa), where they are light ones of studs and gypsum board. */
  partition?: number;
  /** A façade panel's name as debris, where its material's doesn't fit. */
  panelLabel?: string;
  /** It stands on another block's roof: a penthouse. */
  onRoof?: true;
  /** What the walls are made of: what they break into, and what sticks in them. */
  walls: "block" | "concrete" | "metal" | "wood";
  /** A farm building (Spec 25): roof panels right on the purlins, with no covering over them, and an earth floor. */
  farm?: true;
  /** Wooden floors and roof in brick walls, unlike a store's of steel (Spec 22 v1.26). */
  timber?: true;
  /** Dead load of an upper floor (Pa). */
  floorDead?: number;
  /** Brick veneer's weight (Pa). */
  veneerWeight?: number;
  /** A spire on the roof: height and width at its foot (m), mass (kg). */
  spire?: { height: number; width: number; mass: number };
  /** A mobile home as one body (Spec 22, Mobile homes). */
  unit?: UnitType;
  /** A grain bin or a tower silo (Spec 25). */
  round?: RoundType;
}

export interface RoundType {
  readonly kind: "bin" | "silo";
  /** Its roof's outline from the eave to the middle: shares of the radius, and heights over the eave in radii. */
  readonly roof: readonly (readonly [out: number, up: number])[];
  /** A bin's wall height range (m), and at most how many times its width. */
  readonly wall?: readonly [number, number];
  readonly tall?: number;
  /** A bin's sheet (m), by the width it is good for (m). */
  readonly sheet?: readonly (readonly [width: number, thick: number])[];
  /** Vertical stiffeners round its wall. */
  readonly stiffened?: true;
  /** Share of them that aren't bolted down. */
  readonly loose?: number;
}

/** Bins and silos (Spec 25): lengths in m. */
export const ROUND = {
  /** Sides of the polygon they are. */
  sides: 16,
  /** Bolts (or a commercial bin's stiffeners) are this far apart round the foot: 5 ft (Wittich & Praeuner 2022). */
  spacing: 1.52,
  /** Lift on a cone roof with ribs, of its plan, at half as tall as wide and at as tall as wide (Andrade Júnior & Calil Júnior 2004, table 6). */
  lift: [0.5, 0.65],
  /** More pressure inward, all round, where the roof is gone, and what the wall keeps of its strength against buckling (EN 1993-4-1 annex C, table 5.2). */
  openSuction: 0.6,
  openStrength: 0.6,
  /** Buckled: how far the windward side comes in at the eave (of the radius), its drag from then on (a hollow turned to the wind), and what the roof keeps of its strength (estimates). */
  dent: 0.25,
  dentDrag: 1.2,
  dentRoof: 0.6,
  /** Corrugation: wave length and depth from crest to trough (EN 1993-4-1's l and d). */
  wave: 0.0676,
  depth: 0.0127,
  /** Steel: Young's modulus, shear modulus (Pa), Poisson's ratio, density (kg/m³). */
  E: 210e9,
  G: 80.8e9,
  nu: 0.3,
  steel: 7850,
  /** A stiffener: area (m²), second moment (m⁴), its middle outside the wall's (m), torsion constant (m⁴) (estimate: a 75 mm hat of 1.9 mm). */
  stiffener: { A: 4e-4, I: 4e-7, e: 0.044, J: 5e-10 },
  /** Wall weight: more sheet than its own area for the waves and laps, and for bolts, doors and ladders; and the stiffeners' (kg/m²). */
  lap: 1.29,
  stiffenerMass: 5,
  /** Roof weight on its plan (kg/m²; Chief's tables: 13.4–15.6), and a silo cap's (estimate). */
  roofMass: 14.2,
  capMass: 12,
  /** Corn: density (kg/m³), and its pressure on the wall times its friction there (of the weight above; EN 1991-4's K 0.4–0.5 and µ 0.4–0.5). */
  grain: 720,
  grip: 0.2,
  /** A bin's fill (Spec 25): empty this often, else partly full (in this range), else full. */
  empty: 0.5,
  part: 0.3,
  partial: [0.15, 0.85],
  full: 0.95,
  /** Loose, the body's drag from the side and end on, of its outline. */
  bodyDrag: 0.6,
  endDrag: 0.9,
  /** Folded: how thick, how wide and how long, of what it was. */
  fold: [0.35, 1.15, 0.92],
  /** Rolling resistance, of its weight: soft ground (a hard wheel on a field: 0.05–0.15), and of that `flex` its thin wall's own giving way at every turn
   *  (an estimate: about half). */
  rolling: 0.15,
  flex: 0.07,
  /** The knocks its wall springs back from (J/kg: 4 m/s; an estimate). Harder ones it takes up whole. */
  knock: 8,
  /** Least time after it went over at which it can fold (s): its fall over its edge. */
  fallTime: 1.2,
  /** A silo: three staves to a level, drag on its outline, silage in it (shares of its height). */
  level: 2.29,
  siloDrag: 0.65,
  silage: [0.1, 0.7],
} as const;

/** A large door: the face it is in the middle of, and its size (m). */
export interface Gate {
  readonly face: 0 | 1 | 2 | 3;
  readonly width: number;
  readonly height: number;
}

export interface UnitType {
  /** Floor above the ground on its piers, and the depth of the floor itself (m). */
  floor: number;
  floorDepth: number;
  /** Weight of the whole unit over its plan (Pa); less roof and walls it is the floor's and the
   *  undercarriage's. */
  weight: number;
  /** The undercarriage's share of that rest. */
  chassisShare: number;
  /** From its middle to each outer line of piers (m). */
  pierLine: number;
}

/** Mobile homes as rigid bodies (Spec 22): coefficients on the velocity pressure at the eave. */
export const UNIT = {
  /** Drag on the box's side and uplift on its plan, windward and leeward halves (ASCE 7's in
   *  NISTIR 5189 §5.3.1, taken off the 3-s gust pressure). */
  drag: 1.3,
  lift: [0.9, 0.7],
  /** Uplift on a floor left bare on its piers, the wind under it too: windward and leeward halves
   *  (ASCE 7-10 Fig. 27.4-4, an open flat roof in clear flow, case B). */
  plate: [1.1, 0.1],
  /** Drag on that floor's plan as it tumbles: a flat plate's 1.2, averaged over a turn. */
  tumble: 0.6,
  /** Friction on the piers (concrete block on steel and soil; NISTIR 5664 designs with 0.3). */
  friction: 0.4,
  /** What one anchor carries before it pulls out (N; NISTIR 5370: 80% of 14.01 kN), and their
   *  spacing (m; its Zone I: 3.9–5.5). The straps run at 45°. */
  tie: 11_200,
  tieSpacing: 4.6,
  /** How far a unit ends up from its piers when it slides (m) (estimate: a pier's height or so). */
  slide: 1.2,
  /** Least wind evaluation after it went over at which it can break up (s): the time it takes to
   *  fall on its side (√(2h/g) for its own height and the piers', and turning). */
  fallTime: 1.2,
  /** Share of straps that hold by class, on the standard one's (Spec 22): none, some, most. */
  tieClass: { weak: 0, standard: 1, strong: 2.27 },
  /** Weight by class, on the type's: 857 Pa for the older homes NIST weighed, 1,200 for newer ones
   *  (NISTIR 5370). */
  weightClass: { weak: 0.9, standard: 1, strong: 1.26 },
} as const;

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
  /** Wood sheathing (12 mm OSB) under shingles; the covering is the rest of `deckDead`. */
  osb: 8,
  /** 200 mm Z-purlins at 1.5 m (~1 psf); the frames are the rest of a metal building's dead load. */
  purlin: 5,
} as const;

/** An entry door's leaf: 3 ft wide, a pair twice that, and 7 ft high (m; SDI A250.8's usual hollow metal door), and the least wall between it and a window. */
export const ENTRY = { width: 0.91, height: 2.13, beside: 0.12 } as const;

/** Glass starts this high above the floor (m), unless its type says otherwise. */
export const GLASS_SILL = 0.3;

const HVAC_MASS = [400, 900] as const;

/** Roof outlines of round buildings: a bin's cone of 27°, a silo's dome in two bands. */
const CONE = [[1, 0], [0, 0.51]] as const;
const DOME = [[1, 0], [0.68, 0.42], [0, 0.62]] as const;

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
    walls: "block",
  },
  bigBox: {
    id: "bigBox",
    label: "Big-box store",
    di: 12,
    family: "box",
    width: [145, 165],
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
    walls: "block",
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
    walls: "concrete",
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
    walls: "metal",
  },
  singleWide: {
    id: "singleWide",
    label: "Single-wide mobile home",
    di: 3,
    family: "box",
    width: [18, 23],
    depth: [4.3, 4.3],
    height: 2.2,
    bay: 3.6,
    shopBays: null,
    glassEvery: 2,
    glass: { width: 1.2, height: 1.1, sill: 0.8 },
    glassFaces: [1, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false, // trusses from side to side
    roofDead: 290, // 6 psf
    deckDead: 140,
    wallWeight: 240, // 5 psf
    wallThickness: 0.1,
    baseStrength: 0.1,
    parapetWeight: 0,
    walls: "wood",
    // NISTIR 5370: 857 Pa for a 14 ft wide older home, 1,200 for newer ones; CBD-188: 7–9 t
    unit: { floor: 0.9, floorDepth: 0.3, weight: 950, chassisShare: 0.35, pierLine: 1.07 },
  },
  doubleWide: {
    id: "doubleWide",
    label: "Double-wide mobile home",
    di: 4,
    family: "box",
    width: [18, 23],
    depth: [8.5, 8.5],
    height: 2.2,
    pitch: 0.25,
    bay: 3.6,
    shopBays: null,
    glassEvery: 2,
    glass: { width: 1.2, height: 1.1, sill: 0.8 },
    glassFaces: [1, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 2.4,
    canopyBays: 1,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false, // trusses from side to side
    roofDead: 290, // 6 psf
    deckDead: 140,
    wallWeight: 240, // 5 psf
    wallThickness: 0.1,
    baseStrength: 0.1,
    parapetWeight: 0,
    walls: "wood",
    // NISTIR 5370: 857 Pa for a 14 ft wide older home, 1,200 for newer ones; CBD-188: 7–9 t
    unit: { floor: 0.9, floorDepth: 0.3, weight: 950, chassisShare: 0.35, pierLine: 3.2 },
  },
  apartments: {
    id: "apartments",
    label: "Apartment building",
    di: 5,
    family: "box",
    width: [35, 60],
    depth: [12, 16],
    height: 2.75,
    stories: [2, 3],
    pitch: 0.33,
    bay: 4.5,
    shopBays: [2, 3], // a unit
    glassEvery: 1,
    glass: { width: 1.8, height: 1.4, sill: 0.8 },
    glassFaces: [1, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false,
    innerWalls: true,
    roofDead: 600,
    deckDead: 250,
    wallWeight: 550,
    wallThickness: 0.15,
    baseStrength: 0.1,
    parapetWeight: 0,
    walls: "wood",
    floorDead: 1100, // joists, sheathing, gypsum topping and ceiling
  },
  schoolWing: {
    id: "schoolWing",
    label: "Elementary school",
    di: 15,
    family: "box",
    width: [60, 80],
    depth: [18, 18],
    height: 3.66,
    bay: 7.2,
    shopBays: [1, 1], // a classroom
    glassEvery: 1,
    glass: { width: 4.8, height: 1.5, sill: 0.9 },
    glassFaces: [1, 3],
    doors: { face: 1, count: 2 },
    door: { width: 1.8, height: 2.2 },
    parapet: 0,
    canopy: 0,
    hvacPer: 260,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false,
    innerWalls: true, // the hall's
    roofDead: 350,
    deckDead: 200,
    wallWeight: 2300,
    wallThickness: 0.2,
    baseStrength: 0.4,
    parapetWeight: 0,
    walls: "block",
    veneerWeight: 1860, // 190 kg/m²
  },
  schoolGym: {
    id: "schoolGym",
    label: "School gym",
    di: 15,
    family: "box",
    width: [28, 34],
    depth: [22, 26],
    height: 8,
    bay: 6,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 400,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false, // joists from wall to wall
    roofDead: 350,
    deckDead: 200,
    wallWeight: 3400,
    wallThickness: 0.3,
    baseStrength: 0.4,
    parapetWeight: 0,
    walls: "block",
    veneerWeight: 1860,
  },
  churchNave: {
    id: "churchNave",
    label: "Church",
    di: "C-3",
    family: "box",
    width: [25, 35],
    depth: [12, 16],
    height: 5.5,
    pitch: 0.83,
    bay: 4.5,
    shopBays: null,
    glassEvery: 1,
    glass: { width: 1.2, height: 3, sill: 1.2 },
    glassFaces: [1, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false, // trusses from wall to wall
    roofDead: 600, // shingles and boards on timber trusses, ~12 psf
    deckDead: 250,
    wallWeight: 4000,
    wallThickness: 0.3,
    baseStrength: 0.7, // its buttresses are cantilevers
    parapetWeight: 0,
    walls: "block",
  },
  churchSteeple: {
    id: "churchSteeple",
    label: "Steeple",
    di: "C-3",
    family: "box",
    width: [3.6, 3.6],
    depth: [3.6, 3.6],
    height: 3.3,
    stories: [3, 3],
    bay: 1.8,
    shopBays: null,
    glassEvery: 1,
    glass: { width: 1.0, height: 1.8, sill: 0.8 },
    glassFaces: [0, 1, 2, 3],
    glassTop: true, // the belfry's louvers
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [0, 1, 2, 3],
    columns: false,
    innerWalls: true,
    roofDead: 800,
    deckDead: 300,
    wallWeight: 4000,
    wallThickness: 0.3,
    baseStrength: 0.4,
    parapetWeight: 0,
    walls: "block",
    floorDead: 1500,
    spire: { height: 8, width: 3.4, mass: 1500 }, // sheathed frame, ~10 psf of its sides and its framing
  },
  lowRise: {
    id: "lowRise",
    panelLabel: "Brick wall section",
    label: "Low-rise building",
    di: 17,
    family: "framed",
    width: [12, 40],
    depth: [18, 30],
    height: 4,
    stories: [2, 4],
    bay: 6,
    shopBays: [2, 3], // rooms between its inside walls
    glassEvery: 1,
    glass: { width: 3.6, height: 1.6, sill: 0.9 },
    shopFront: { width: 4.6, height: 2.7, sill: 0.3 },
    glassFaces: [1, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0.9,
    canopy: 0,
    hvacPer: 350,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 500,
    deckDead: 250,
    wallWeight: 1900, // brick on steel studs, ~40 psf
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 1900,
    walls: "block",
    floorDead: 3600, // concrete on steel deck, 75 psf
    partition: 400, // steel studs, gypsum both sides, ~8 psf
  },
  midRise: {
    id: "midRise",
    panelLabel: "Façade panel",
    label: "Mid-rise building",
    di: 18,
    family: "framed",
    width: [25, 45],
    depth: [20, 35],
    height: 3.8,
    stories: [5, 14],
    bay: 7.5,
    shopBays: [2, 3],
    glassEvery: 1,
    glass: { width: 6, height: 1.8, sill: 0.9 },
    glassFaces: [0, 1, 2, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1,
    canopy: 0,
    hvacPer: 300,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 900,
    deckDead: 500,
    wallWeight: 1400, // precast and metal spandrels, ~30 psf
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 1400,
    walls: "metal",
    floorDead: 3600,
    partition: 400,
  },
  highRise: {
    id: "highRise",
    panelLabel: "Curtain wall panel",
    label: "High-rise tower",
    di: 19,
    family: "framed",
    width: [34, 44],
    depth: [32, 40],
    height: 3.9,
    stories: [24, 38],
    bay: 8,
    shopBays: [2, 3],
    glassEvery: 1,
    glass: { width: 7.6, height: 2.7, sill: 0.6 },
    glassFaces: [0, 1, 2, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1.2,
    canopy: 0,
    hvacPer: 300,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 1200,
    deckDead: 700,
    wallWeight: 700, // metal and glass curtain wall, ~15 psf
    wallThickness: 0.15,
    baseStrength: 0,
    parapetWeight: 700,
    walls: "metal",
    floorDead: 3600,
    partition: 400,
  },
  hospitalMain: {
    id: "hospitalMain",
    panelLabel: "Stud wall section",
    label: "Hospital",
    di: 20,
    family: "framed",
    width: [60, 75],
    depth: [22, 26],
    height: 4.2,
    stories: [6, 8],
    bay: 7.5,
    shopBays: [2, 3],
    glassEvery: 1,
    glass: { width: 4.5, height: 1.5, sill: 0.9 },
    glassFaces: [0, 1, 2, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1,
    canopy: 0,
    hvacPer: 250,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 900, // metal deck with concrete fill
    deckDead: 500,
    wallWeight: 700, // steel studs, sheathing and gypsum
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 1400,
    walls: "metal",
    floorDead: 3600,
    partition: 400,
    veneerWeight: 1860,
  },
  hospitalWing: {
    id: "hospitalWing",
    panelLabel: "Stud wall section",
    label: "Hospital wing",
    di: 20,
    family: "framed",
    width: [38, 46],
    depth: [30, 36],
    height: 4.2,
    stories: [2, 3],
    bay: 7.5,
    shopBays: [2, 3],
    glassEvery: 1,
    glass: { width: 4.5, height: 1.5, sill: 0.9 },
    glassFaces: [0, 1, 2, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1,
    canopy: 0,
    hvacPer: 250,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 1900, // precast concrete slabs
    deckDead: 1400,
    wallWeight: 700,
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 1400,
    walls: "metal",
    floorDead: 3600,
    partition: 400,
    veneerWeight: 1860,
  },
  highWing: {
    id: "highWing",
    label: "High school",
    di: 16,
    family: "framed",
    width: [70, 85],
    depth: [20, 20],
    height: 4,
    stories: [2, 2],
    bay: 7.5,
    shopBays: [1, 1], // a classroom
    glassEvery: 1,
    glass: { width: 4.8, height: 1.5, sill: 0.9 },
    glassFaces: [1, 3],
    doors: { face: 1, count: 2 },
    door: { width: 1.8, height: 2.2 },
    parapet: 0,
    canopy: 0,
    hvacPer: 260,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 500,
    deckDead: 250,
    wallWeight: 1700, // block between the columns, ungrouted
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 0,
    walls: "block",
    floorDead: 3600,
    veneerWeight: 1860,
  },
  highGym: {
    id: "highGym",
    label: "High school gym",
    di: 16,
    family: "box",
    width: [36, 42],
    depth: [30, 34],
    height: 9,
    bay: 6,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 400,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false, // joists from wall to wall
    roofDead: 350,
    deckDead: 200,
    wallWeight: 3400,
    wallThickness: 0.3,
    baseStrength: 0.4,
    parapetWeight: 0,
    walls: "block",
    veneerWeight: 1860,
  },
  auditorium: {
    id: "auditorium",
    label: "High school auditorium",
    di: 16,
    family: "box",
    width: [28, 32],
    depth: [26, 30],
    height: 10.5,
    bay: 6,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 400,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false,
    roofDead: 350,
    deckDead: 200,
    wallWeight: 3400,
    wallThickness: 0.3,
    baseStrength: 0.4,
    parapetWeight: 0,
    walls: "block",
    veneerWeight: 1860,
  },
  mallHall: {
    id: "mallHall",
    panelLabel: "Stud wall section",
    label: "Shopping mall",
    di: 11,
    family: "framed",
    width: [115, 130],
    depth: [48, 56],
    height: 5.2,
    stories: [2, 2],
    bay: 9,
    shopBays: [1, 2], // a shop
    glassEvery: 3,
    glass: { width: 6, height: 3, sill: 0.3 },
    glassFaces: [1, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1,
    canopy: 0,
    hvacPer: 400,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 450,
    deckDead: 250,
    wallWeight: 700, // steel studs and sheathing
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 700,
    walls: "metal",
    floorDead: 3600,
    partition: 400,
    veneerWeight: 700, // stucco on foam, and brick
  },
  mallAnchor: {
    id: "mallAnchor",
    panelLabel: "Stud wall section",
    label: "Mall department store",
    di: 11,
    family: "framed",
    width: [54, 60],
    depth: [68, 80],
    height: 5.2,
    stories: [2, 2],
    bay: 9,
    shopBays: null,
    glassEvery: 4,
    glass: { width: 6, height: 3, sill: 0.3 },
    glassFaces: [1, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1,
    canopy: 0,
    hvacPer: 500,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 450,
    deckDead: 250,
    wallWeight: 700,
    wallThickness: 0.2,
    baseStrength: 0,
    parapetWeight: 700,
    walls: "metal",
    floorDead: 3600,
    partition: 400,
    veneerWeight: 700,
  },
  penthouse: {
    id: "penthouse",
    panelLabel: "Louvered wall panel",
    label: "Penthouse",
    di: 18,
    family: "framed",
    width: [15, 15], // whole cells of the roof it stands on (`buildingSpecs`)
    depth: [15, 15],
    height: 4.5,
    bay: 7.5,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: true,
    roofDead: 350,
    deckDead: 200,
    wallWeight: 200, // louvers and metal panels
    wallThickness: 0.1,
    baseStrength: 0,
    parapetWeight: 0,
    walls: "metal",
    onRoof: true,
  },
  // Before 1940: brick walls that carry wooden floors and a wooden roof, and no steel (v1.26).
  oldBrick: {
    id: "oldBrick",
    panelLabel: "Brick wall section",
    label: "Old brick building",
    di: 9,
    family: "box",
    width: [9, 18],
    depth: [18, 28],
    height: 4,
    stories: [1, 3],
    bay: 4,
    shopBays: null,
    glassEvery: 1,
    glass: { width: 1.1, height: 2, sill: 0.8 },
    shopFront: { width: 3.2, height: 2.5, sill: 0.4 },
    glassFaces: [0, 1, 2, 3],
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 1,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [0, 2], // joists the short way
    columns: false,
    roofDead: 700, // joists, boards, felt and a plaster ceiling, ~15 psf
    deckDead: 300,
    wallWeight: 5500, // three wythes, 115 psf (ASCE 7 Table C3-1)
    wallThickness: 0.3,
    baseStrength: 0.2,
    parapetWeight: 5500,
    walls: "block",
    timber: true,
    floorDead: 1000, // joists, two layers of boards, plaster, ~20 psf
  },
  // Farm buildings (Spec 25): posts, trusses and panels; at most the 232 m² of the scale's first damage indicator.
  barn: {
    id: "barn",
    panelLabel: "Barn wall section",
    label: "Barn",
    di: 1,
    family: "box",
    width: [13, 18],
    depth: [9.5, 12.5],
    height: 4.2,
    pitch: 0.75,
    bay: 2.44,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    gate: { face: 0, width: 3.6, height: 3.7 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false, // trusses from wall to wall
    roofDead: 350, // sheet metal on spaced boards and heavy rafters, ~7 psf
    deckDead: 35, // the sheet
    wallWeight: 220, // 25 mm boards on timber posts and girts
    wallThickness: 0.2,
    baseStrength: 0.1, // its posts stand on a stone foundation
    parapetWeight: 0,
    walls: "wood",
    farm: true,
  },
  machineShed: {
    id: "machineShed",
    panelLabel: "Shed wall section",
    label: "Machine shed",
    di: 1,
    family: "box",
    width: [15, 19],
    depth: [10, 12.2],
    height: 4.1,
    pitch: 0.3,
    bay: 2.44, // post spacing, 8 ft
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    gate: { face: 3, width: 6, height: 3.5 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [1, 3],
    columns: false,
    roofDead: 140, // 29-gauge sheet 2.8 kg/m², purlins and trusses, ~3 psf
    deckDead: 30,
    wallWeight: 100, // sheet, girts and 6 × 6 posts
    wallThickness: 0.15,
    baseStrength: 0.3, // the soil round its posts, against the posts (Spec 25, decision 5)
    parapetWeight: 0,
    walls: "metal",
    farm: true,
  },
  farmBin: {
    id: "farmBin",
    label: "Farm grain bin",
    di: "C-5",
    family: "round",
    width: [4.6, 9.1],
    depth: [4.6, 9.1],
    height: 6, // drawn (`round.wall`)
    bay: 5,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: false,
    roofDead: ROUND.roofMass * 9.81,
    deckDead: 0,
    wallWeight: 0, // by its sheet (`round.ts`)
    wallThickness: 0.08,
    baseStrength: 1,
    parapetWeight: 0,
    walls: "metal",
    round: { kind: "bin", roof: CONE, wall: [4.9, 7.5], tall: 1.2, sheet: [[Infinity, 0.00095]], loose: 0.2 },
  },
  commercialBin: {
    id: "commercialBin",
    label: "Commercial grain bin",
    di: "C-5",
    family: "round",
    width: [7.3, 11],
    depth: [7.3, 11],
    height: 8.5,
    bay: 5,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: false,
    roofDead: ROUND.roofMass * 9.81,
    deckDead: 0,
    wallWeight: 0,
    wallThickness: 0.08,
    baseStrength: 1,
    parapetWeight: 0,
    walls: "metal",
    round: { kind: "bin", roof: CONE, wall: [6.4, 10.7], tall: 1.2, sheet: [[9.5, 0.00121], [Infinity, 0.00152]], stiffened: true },
  },
  towerSilo: {
    id: "towerSilo",
    label: "Tower silo",
    di: "C-5",
    family: "round",
    width: [4.3, 6.1],
    depth: [4.3, 6.1],
    height: ROUND.level,
    stories: [5, 9],
    bay: 5,
    shopBays: null,
    glassEvery: 0,
    glass: { width: 0, height: 0 },
    doors: null,
    door: { width: 0, height: 0 },
    parapet: 0,
    canopy: 0,
    hvacPer: 0,
    hvacMass: HVAC_MASS,
    bearing: [],
    columns: false,
    roofDead: ROUND.capMass * 9.81,
    deckDead: 0,
    wallWeight: 1470, // 64 mm staves, 150 kg/m²
    wallThickness: 0.064,
    baseStrength: 1,
    parapetWeight: 0,
    walls: "concrete",
    round: { kind: "silo", roof: DOME },
  },
};

/** External pressure coefficients for these buildings; walls use Spec 02's `CP`. Roofs: ASCE 7-10
 *  Fig. 30.4-2A (low-slope, h ≤ 18 m) at each part's tributary area; [corner, edge, field]. */
export const BLOCK_CP = {
  cover: [-2.8, -1.8, -1.0],
  deck: [-1.94, -1.45, -0.95],
  roof: [-1.1, -1.1, -0.9],
  /** Gable roofs, 7–27° and 27–45°: Fig. 30.4-2B and C; the same three parts and zones (the field
   *  is unused by the two-cell-deep roofs here). */
  gable: {
    low: { cover: [-2.6, -1.7, -0.9], deck: [-2.3, -1.45, -0.85], roof: [-2.0, -1.2, -0.8] },
    steep: { cover: [-1.2, -1.2, -1.0], deck: [-1.15, -1.15, -0.95], roof: [-1.0, -1.0, -0.8] },
  },
  /** Veneer on a face's end bays and between them: wall zones 5 and 4 at a bay's area, outward. */
  veneerEnd: 1.4,
  veneer: 1.1,
  /** A spire on its side: a square tapering tower (§29.5, C_f ≈ 1.3). */
  spire: 1.3,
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

/** Steepest pitch (rise over run) of the lower gable table: tan 27°. */
const STEEP = 0.51;
type RoofCp = Record<"cover" | "deck" | "roof", readonly [number, number, number]>;
/** Roof coefficients of a type by its pitch. */
export const roofCps = (t: Pick<BlockType, "pitch">): RoofCp => (!t.pitch ? BLOCK_CP : t.pitch <= STEEP ? BLOCK_CP.gable.low : BLOCK_CP.gable.steep);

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

/** The share of a framed building's side that its floor edges and columns fill once its façade is gone (–):
 *  0.3 m in 3.9 m, and 0.45 m in 7.5 m (this model's own frame). */
export const BLOCK_BARE_FRAME = 0.13;
/** Framed buildings with walls closer than this share them (m; main-street rows stand 0.1–0.2 m apart). */
export const PARTY_GAP = 0.3;

/** Largest wind-sample spacing in plan, and in height on a framed building (m) (Spec 22). */
export const BLOCK_SAMPLE_SPACING = 40;
export const BLOCK_SAMPLE_HEIGHT = 12;

/**
 * Capacities (Pa; walls: bending strength M in N·m per m; a mobile home's `ties`, `shell`, `chassis`
 * and `wreck` as noted). Absent: the type has no such part.
 * Engineering values: estimates from ordinary design strengths × typical overstrength; the
 * calibration must stay within 0.5–2 of them.
 */
export type BlockCapacities = Partial<Record<CapacityKey, number>>;
/** A part's strength; or the share of a mobile home's straps that hold; or the share of its weight that
 *  holds it down as it drops off its piers and trips. */
export type CapacityKey = BlockPart | "ties" | "trip";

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
  singleWide: {
    trim: 450, // vinyl or metal skirting on a light frame, ~9 psf
    cover: 1500, // shingles or thin metal, stapled, ~31 psf
    glass: 1200,
    deck: 1700, // stapled 11 mm sheathing
    roof: 1000, // staples and light straps, net
    wall: 900, // N·m/m: 2×4 studs, by their end nails
    ties: 0.3, // share of the straps that hold (–)
    trip: 0.8, // dropping 0.6 m off its piers, moving, it holds on with less than its weight (–, estimate)
    shell: 36, // J/kg of landing: the roof and walls from the floor
    chassis: 41, // …the undercarriage
    wreck: 45, // …the floor itself
  },
  doubleWide: {
    trim: 450,
    cover: 1500,
    glass: 1200,
    deck: 1700,
    canopy: 900, // a porch on light posts, ~19 psf
    roof: 1000,
    wall: 900,
    ties: 0.3,
    trip: 0.8,
    shell: 55,
    chassis: 60,
    wreck: 65,
  },
  apartments: {
    trim: 900,
    cover: 2000, // asphalt shingles, ~42 psf
    glass: 1500,
    deck: 2900, // 8d nails at 150/300 mm, ~60 psf
    roof: 1700, // hurricane ties, net
    wall: 2600, // N·m/m: 2×6 studs at 0.4 m, by their end nails
    crossWall: 1500, // stud wall between units, both sides boarded, held by its ends and the walls across it
    floor: 1500, // joists' toe-nails and hangers, net
  },
  schoolWing: {
    trim: 900,
    cover: 2900,
    glass: 1500,
    door: 1700, // steel double doors on their latches, ~35 psf
    deck: 2400,
    veneer: 1800, // corrugated ties, ~38 psf
    hvac: 2700,
    roof: 1700,
    wall: 5000, // N·m/m: 200 mm block, bars at 1.8 m or more
    endWall: 5000,
    crossWall: 2000,
  },
  schoolGym: {
    trim: 900,
    cover: 2900,
    deck: 2400,
    veneer: 1800,
    hvac: 2700,
    roof: 1700,
    wall: 23000, // N·m/m: 300 mm block, for the wings' pressure at its height
    endWall: 23000,
  },
  churchNave: {
    trim: 900,
    cover: 2000,
    glass: 1000, // leaded panels, ~21 psf
    deck: 2900,
    roof: 1000, // timber trusses in pockets of the wall, a bolt or two each, net of their weight
    wall: 20000, // N·m/m: 300 mm brick and block, reinforced, with a buttress at every bay
  },
  churchSteeple: {
    trim: 900,
    cover: 2000,
    glass: 1500, // louvers in their frames
    deck: 2900,
    roof: 2400,
    wall: 9000,
    floor: 2500,
    spire: 1700, // its anchorage, as wind on its side
  },
  // Framed buildings (v1.11): net pressures, façade panels' too; they grow with the design wind at the
  // building's roof (Spec 22, Strengths). `frame`: mean pressure on a side at which the
  // frame sways for good (its design base shear × 1.6 × ASCE 7's overstrength of 3).
  lowRise: {
    trim: 900,
    cover: 2900, // FM 1-60
    glass: 1200, // big single panes, many of them old plate
    deck: 2400,
    parapet: 2800,
    hvac: 2700,
    roof: 1700,
    wall: 2400,
    crossWall: 1200, // steel studs in their tracks, both sides boarded
    frame: 3400,
  },
  midRise: {
    trim: 1200,
    cover: 4300, // FM 1-90
    glass: 2400,
    deck: 3600,
    parapet: 3600,
    hvac: 2700,
    roof: 2600,
    wall: 2600,
    crossWall: 1200,
    frame: 4700,
  },
  highRise: {
    trim: 1500,
    cover: 5700, // FM 1-120
    glass: 3000,
    deck: 4800,
    parapet: 4500,
    hvac: 3600,
    roof: 3400,
    wall: 3200,
    crossWall: 1200,
    frame: 6100,
  },
  hospitalMain: {
    trim: 900,
    cover: 3600, // FM 1-75
    glass: 2000,
    deck: 3600,
    parapet: 3200,
    hvac: 2700,
    roof: 2600,
    veneer: 1800,
    wall: 2600,
    crossWall: 1200,
    frame: 4700,
  },
  hospitalWing: {
    trim: 900,
    cover: 3600,
    glass: 2000,
    deck: 3600,
    parapet: 3200,
    hvac: 2700,
    roof: 2600,
    veneer: 1800,
    wall: 2600,
    crossWall: 1200,
    frame: 4700,
  },
  highWing: {
    trim: 900,
    cover: 2900,
    glass: 1500,
    door: 1700,
    deck: 2400,
    veneer: 1800,
    hvac: 2700,
    roof: 1700,
    wall: 3000,
    crossWall: 2000, // block
    frame: 3400,
  },
  highGym: {
    trim: 900,
    cover: 2900,
    deck: 2400,
    veneer: 1800,
    hvac: 2700,
    roof: 1700,
    wall: 29000, // N·m/m: 300 mm block, for the elementary gym's pressure at its height
    endWall: 29000,
  },
  auditorium: {
    trim: 900,
    cover: 2900,
    deck: 2400,
    veneer: 1800,
    hvac: 2700,
    roof: 1700,
    wall: 39000,
    endWall: 39000,
  },
  mallHall: {
    trim: 900,
    cover: 2900,
    glass: 1500,
    deck: 2400,
    parapet: 2800,
    hvac: 2700,
    roof: 1700,
    veneer: 1800,
    wall: 2400,
    crossWall: 1200,
    frame: 3400,
  },
  mallAnchor: {
    trim: 900,
    cover: 2900,
    glass: 1500,
    deck: 2400,
    parapet: 2800,
    hvac: 2700,
    roof: 1700,
    veneer: 1800,
    wall: 2400,
    frame: 3400,
  },
  penthouse: {
    trim: 900,
    cover: 2900,
    deck: 2400,
    roof: 1700,
    wall: 2000, // louvers and light panels
  },
  oldBrick: {
    trim: 900, // pressed metal cornice
    cover: 2000, // old built-up felt
    glass: 1200, // old plate
    deck: 5000, // boards, two nails a joist
    parapet: 2000, // its weight about its foot, 1,650, and a little mortar
    roof: 1500, // the parapet on the joists' ends, 1,200, and iron anchors at one in five
    wall: 4500, // N·m/m: 2,500 by the weight on it at half height, 2,000 by a bond of 0.13 MPa
    floor: 1500, // the wall on the joists' ends
  },
  // Spec 25: with their sources there.
  barn: {
    trim: 900,
    deck: 2000, // sheet on old nails, 0.61 m between boards
    door: 850, // a light sliding door, ~18 psf
    roof: 1400, // the tie from truss to post, net
    wall: 5000, // N·m/m
  },
  machineShed: {
    trim: 900,
    deck: 2700, // 29-gauge sheet on screws, 0.61 m between purlins
    door: 850,
    roof: 1400,
    wall: 4500, // N·m/m: 6 × 6 posts at 2.44 m, 24 MPa
  },
  // Bins (Spec 25): roof Pa, `buckle` a share of the wall's critical pressure, `ties` N a bolt, `wreck` J/kg.
  farmBin: { roof: 850, buckle: 0.45, ties: 7500, wreck: 120 },
  commercialBin: { roof: 1200, buckle: 0.45, ties: 16_900, wreck: 120 },
  // `wall`: a share of the empty part's own weight's moment; `foot` Pa.
  towerSilo: { roof: 400, wall: 0.5, foot: 1800 },
};

/** Capacities in use: calibrated (scripts/calibrate-blocks.ts) against each type's damage table. */
export const BLOCK_CAPACITY: Record<BlockTypeId, BlockCapacities> = {
  stripMall: { ...BLOCK_ENGINEERING.stripMall, trim: 569, cover: 2292, deck: 2717, parapet: 2178, canopy: 973, roof: 1448, wall: 8153, endWall: 8153, crossWall: 1660 },
  bigBox: { ...BLOCK_ENGINEERING.bigBox, trim: 678, cover: 2480, deck: 2600, roof: 1260 },
  warehouse: { ...BLOCK_ENGINEERING.warehouse, trim: 788, cover: 3170, door: 686, deck: 2280, roof: 1495, endWall: 15305 },
  metalBuilding: { ...BLOCK_ENGINEERING.metalBuilding, trim: 776, door: 775, panel: 1957, purlin: 1511, anchorage: 1211, bracing: 2386, frame: 2400 }, // frame: DOD 7 and 8 together
  singleWide: { ...BLOCK_ENGINEERING.singleWide, trim: 465, cover: 1813, ties: 0.210, trip: 0.795, shell: 29, chassis: 43, wreck: 71 },
  doubleWide: { ...BLOCK_ENGINEERING.doubleWide, trim: 480, cover: 2354, glass: 2400, deck: 3400, canopy: 773, roof: 918, wall: 1539, ties: 0.279, chassis: 96, wreck: 118 },
  apartments: { ...BLOCK_ENGINEERING.apartments, trim: 871, cover: 3456, deck: 5800, roof: 2253, wall: 5200, floor: 1414 },
  schoolWing: { ...BLOCK_ENGINEERING.schoolWing, trim: 601, cover: 2387, door: 1311, deck: 3090, veneer: 1703, roof: 1120, wall: 9000, endWall: 10000, crossWall: 1870 },
  schoolGym: { ...BLOCK_ENGINEERING.schoolGym, trim: 601, cover: 2387, deck: 3090, veneer: 1703, roof: 2963 },
  churchNave: { ...BLOCK_ENGINEERING.churchNave, trim: 549, cover: 1000, deck: 5800, roof: 720, wall: 24500 },
  churchSteeple: { ...BLOCK_ENGINEERING.churchSteeple, trim: 549, glass: 2900, spire: 1650 },
  lowRise: {
    trim: 644, // 0.72×
    cover: 2944, // 1.02×
    glass: 1200, // 1.00×
    deck: 4800, // 2.00×
    parapet: 2800, // 1.00×
    hvac: 3975, // 1.47×
    roof: 2377, // 1.40×
    wall: 1270, // 0.53×
    crossWall: 1200, // 1.00×
    frame: 2588, // 0.76×
  },
  midRise: {
    trim: 1538, // 1.28×
    cover: 6385, // 1.48×
    glass: 2400, // 1.00×
    deck: 5097, // 1.42×
    parapet: 2173, // 0.60×
    hvac: 5400, // 2.00×
    roof: 1708, // 0.66×
    wall: 3397, // 1.31×
    crossWall: 1200, // 1.00×
    frame: 4600, // 0.98×
  },
  highRise: {
    trim: 1688, // 1.13×
    cover: 7840, // 1.38×
    glass: 3000, // 1.00×
    deck: 9600, // 2.00×
    parapet: 2252, // 0.50×
    hvac: 3104, // 0.86×
    roof: 1983, // 0.58×
    wall: 3126, // 0.98×
    crossWall: 1200, // 1.00×
    frame: 5980, // 0.98×
  },
  hospitalMain: {
    trim: 1196, // 1.33×
    cover: 4466, // 1.24×
    glass: 2000, // 1.00×
    deck: 6098, // 1.69×
    parapet: 3200, // 1.00×
    hvac: 3043, // 1.13×
    roof: 2630, // 1.01×
    veneer: 3483, // 1.93×
    wall: 2877, // 1.11×
    crossWall: 1200, // 1.00×
    frame: 4722, // 1.00×
  },
  hospitalWing: {
    trim: 1196, // 1.33×
    cover: 4466, // 1.24×
    glass: 2000, // 1.00×
    deck: 6098, // 1.69×
    parapet: 3200, // 1.00×
    hvac: 3043, // 1.13×
    roof: 1628, // 0.63×
    veneer: 3483, // 1.93×
    wall: 2877, // 1.11×
    crossWall: 1200, // 1.00×
    frame: 4722, // 1.00×
  },
  highWing: {
    trim: 787, // 0.87×
    cover: 2922, // 1.01×
    glass: 1500, // 1.00×
    door: 3400, // 2.00×
    deck: 4800, // 2.00×
    veneer: 3449, // 1.92×
    hvac: 5400, // 2.00×
    roof: 850, // 0.50×
    wall: 1518, // 0.51×
    crossWall: 1718, // 0.86×
    frame: 2268, // 0.67×
  },
  highGym: {
    trim: 787, // 0.87×
    cover: 2922, // 1.01×
    deck: 4800, // 2.00×
    veneer: 3449, // 1.92×
    hvac: 5400, // 2.00×
    roof: 1660, // 0.98×
    wall: 29000, // 1.00×
    endWall: 29000, // 1.00×
  },
  auditorium: {
    trim: 787, // 0.87×
    cover: 2922, // 1.01×
    deck: 4800, // 2.00×
    veneer: 3449, // 1.92×
    hvac: 5400, // 2.00×
    roof: 1660, // 0.98×
    wall: 39000, // 1.00×
    endWall: 39000, // 1.00×
  },
  mallHall: {
    trim: 679, // 0.75×
    cover: 3381, // 1.17×
    glass: 1500, // 1.00×
    deck: 4800, // 2.00×
    parapet: 2800, // 1.00×
    hvac: 5400, // 2.00×
    roof: 1097, // 0.65×
    veneer: 1806, // 1.00×
    wall: 2361, // 0.98×
    crossWall: 1800, // 1.50×
    frame: 4366, // 1.28×
  },
  mallAnchor: {
    trim: 679, // 0.75×
    cover: 3381, // 1.17×
    glass: 1500, // 1.00×
    deck: 4800, // 2.00×
    parapet: 2800, // 1.00×
    hvac: 5400, // 2.00×
    roof: 1097, // 0.65×
    veneer: 1806, // 1.00×
    wall: 2361, // 0.98×
    frame: 4366, // 1.28×
  },
  penthouse: {
    trim: 1154, // 1.28×
    cover: 4306, // 1.48×
    deck: 2400, // 1.00×
    roof: 3400, // 2.00×
    wall: 4000, // 2.00×
  },
  oldBrick: {
    trim: 691, // 0.77×
    cover: 2445, // 1.22×
    glass: 1200, // 1.00×
    deck: 5000, // 1.00× (kept: they go with their joists, so no row sets them)
    parapet: 1808, // 0.90×
    roof: 846, // 0.56×
    wall: 6227, // 1.38×
    floor: 1500, // 1.00×
  },
  // (Spec 25: a first pass, in open country; the final one comes with the farms' layout.)
  barn: {
    trim: 720, // 0.80×
    deck: 1040, // 0.52×
    door: 584, // 0.69×
    roof: 1126, // 0.80×
    wall: 2500, // 0.50×
  },
  machineShed: {
    trim: 715, // 0.79×
    deck: 1758, // 0.65×
    door: 601, // 0.71×
    roof: 1824, // 1.30×
    wall: 2964, // 0.66×
  },
  farmBin: { roof: 850, buckle: 0.23, ties: 3800, wreck: 120 },
  // (The farm bin's shares: Spec 25.)
  commercialBin: { roof: 1200, buckle: 0.23, ties: 8560, wreck: 120 },
  towerSilo: { roof: 237, wall: 0.291, foot: 1763 },
};

/** What a damage rule measures: the lost share of a part, or one of these. */
export type DamageMeasure =
  | BlockPart
  /** Roof cells down, for any reason. */
  | "roofDown"
  /** Roof cells lifted off (not brought down by a wall). */
  | "roofLifted"
  /** All exterior wall bays. */
  | "anyWall"
  /** Those of the top story, and of the top two. */
  | "topWall"
  | "topTwoWalls"
  /** Walls inside the top story. */
  | "topCross";

/** All of these shares must be lost (share 0: any at all): of the whole building, or of its
 *  worst-hit third along the front ("all or a large section", as the scale words these rows). */
export interface DamageRule {
  all: readonly { of: DamageMeasure; share: number }[];
  section?: true;
  /** Only for buildings of this many stories or more. */
  minStories?: number;
}

const any = (of: DamageMeasure): DamageRule => ({ all: [{ of, share: 0 }] });
const whole = (of: DamageMeasure, share: number): DamageRule => ({ all: [{ of, share }] });
const section = (...all: [DamageMeasure, number][]): DamageRule => ({ all: all.map(([of, share]) => ({ of, share })), section: true });
const deckRules: readonly DamageRule[] = [any("deck"), any("hvac"), whole("cover", 0.2)];

/** Parts of the building "a large section" is judged over: thirds of its length. */
export const DAMAGE_SECTIONS = 3;

/** "Significant" damage to a façade of hundreds of panels, and "some" of a hospital's top story walls: several
 *  panels (–). A tenth of a tower's façade is a hundred of them, at winds far past the row's. */
const FACADE_SHARE = 0.02;
const destroyed = section(["anyWall", 0.9], ["roofDown", 0.9], ["crossWall", 1]);
const schoolWing: readonly (readonly DamageRule[])[] = [
  [any("trim")],
  [any("cover")],
  [any("glass")],
  [any("door")],
  deckRules,
  [any("veneer")],
  [section(["roofDown", 0.5])],
  [any("endWall"), section(["crossWall", 0.25])],
  [section(["wall", 0.25])],
  [destroyed],
];

/** The hospital's wings have the precast roof slabs of row 8, its main block row 9's deck and concrete. */
const hospital = (part: "main" | "wing"): readonly (readonly DamageRule[])[] => [
  [any("trim")],
  [any("cover")],
  [any("hvac")],
  [any("glass")],
  [any("deck"), whole("cover", 0.2)],
  [any("veneer")],
  [any("anyWall")],
  part === "wing" ? [any("roofDown")] : [],
  part === "main" ? [any("roofDown")] : [],
  [whole("topWall", FACADE_SHARE)],
  [whole("anyWall", 0.5), any("frame")],
];
const tallHall: readonly (readonly DamageRule[])[] = [[any("trim")], [any("cover")], [], [], deckRules, [any("veneer")], [any("anyWall")], [], [], [], []];
const mall: readonly (readonly DamageRule[])[] = [
  [any("trim")],
  [any("cover")],
  [any("glass")],
  deckRules,
  [any("veneer")],
  [section(["roofDown", 0.25])],
  [section(["topWall", 0.5])],
  [section(["topCross", 0.5])],
  [destroyed, any("frame")],
];

/** Barns' and machine sheds' (Spec 25). */
const barn: readonly (readonly DamageRule[])[] = [
  [any("trim")],
  [any("deck")],
  [any("door")],
  [whole("deck", 0.3)],
  [any("roof")],
  [whole("anyWall", 0.25)],
  [{ all: [{ of: "roofDown", share: 0.5 }, { of: "anyWall", share: 0.5 }] }],
  [{ all: [{ of: "roofDown", share: 0.9 }, { of: "anyWall", share: 0.9 }] }],
];

/** Spec 22's DOD table: for each block type, DOD d holds when any rule of row d − 1 does (an empty
 *  row: this block alone never reaches it). */
export const DOD_RULES: Record<BlockTypeId, readonly (readonly DamageRule[])[]> = {
  stripMall: [
    [any("trim")],
    [any("cover")],
    [any("glass")],
    [any("deck")],
    [any("parapet")],
    [any("canopy")],
    [section(["roofDown", 0.5])],
    [section(["anyWall", 0.5])],
    [destroyed],
  ],
  bigBox: [
    [any("trim")],
    [any("cover")],
    deckRules,
    [section(["roofDown", 0.1])],
    [section(["roofLifted", 0.5])],
    [section(["anyWall", 0.5])],
    [section(["anyWall", 0.9], ["roofDown", 0.9])],
  ],
  metalBuilding: [
    [any("trim")],
    [any("door")],
    [any("panel")],
    [any("anchorage")],
    [any("purlin")],
    [any("bracing")],
    [any("frame")],
    [whole("frame", 0.75)],
  ],
  warehouse: [
    [any("trim")],
    [any("cover")],
    [any("door")],
    deckRules,
    [any("endWall")],
    [section(["wall", 0.25])],
    [section(["anyWall", 0.9], ["roofDown", 0.9])],
  ],
  singleWide: [
    [any("trim")],
    [any("cover")],
    [any("slide")],
    [whole("roofLifted", 0.5)],
    [any("roll")],
    [{ all: [{ of: "roofDown", share: 0.9 }, { of: "anyWall", share: 0.9 }] }],
    [any("shell")],
    [any("chassis")],
    [any("wreck")],
  ],
  doubleWide: [
    [any("trim")],
    [any("cover")],
    [any("canopy")],
    [any("glass")],
    deckRules,
    [whole("roofDown", 0.25)],
    [any("slide")],
    [whole("roofDown", 0.75)],
    [{ all: [{ of: "roofDown", share: 0.9 }, { of: "anyWall", share: 0.9 }] }],
    [any("roll")],
    [any("chassis")],
    [any("wreck")],
  ],
  apartments: [
    [any("trim")],
    [any("cover")],
    deckRules,
    [section(["roofDown", 0.5])],
    [section(["topWall", 0.5])],
    [section(["topTwoWalls", 0.9])],
    [{ all: [{ of: "anyWall", share: 0.9 }, { of: "roofDown", share: 0.9 }], minStories: 3 }],
  ],
  schoolWing,
  // A gym is a quarter of its school's plan: less than a large section, so it never makes the last row.
  schoolGym: [...schoolWing.slice(0, 8), [whole("anyWall", 0.25)], []],
  churchNave: [
    [any("trim")],
    [any("cover")],
    [whole("cover", 0.2)],
    [whole("roofDown", 0.5)],
    [{ all: [{ of: "roofDown", share: 0.8 }, { of: "anyWall", share: 0 }] }],
    [{ all: [{ of: "roofDown", share: 0.9 }, { of: "anyWall", share: 0.5 }] }],
    [{ all: [{ of: "roofDown", share: 0.9 }, { of: "anyWall", share: 0.9 }] }],
  ],
  churchSteeple: [[any("trim")], [any("cover")], [any("glass")], [any("spire")], [any("anyWall")], [], []],
  lowRise: [
    [any("trim")],
    [any("cover")],
    deckRules,
    [any("glass")],
    [whole("roofDown", 0.1)],
    [{ all: [{ of: "anyWall", share: 0.2 }, { of: "crossWall", share: 0 }] }],
    [destroyed, any("frame")],
  ],
  midRise: [
    [any("trim")],
    [any("cover")],
    [any("hvac")],
    [any("parapet")],
    [any("glass")],
    [any("deck"), whole("cover", 0.2)],
    [any("anyWall")],
    [whole("roofDown", 0.1)],
    [{ all: [{ of: "anyWall", share: FACADE_SHARE }, { of: "crossWall", share: 0 }] }],
    [any("frame")],
  ],
  highRise: [
    [any("trim")],
    [any("cover")],
    [any("hvac")],
    [any("glass")],
    [any("parapet")],
    [any("anyWall")],
    [any("deck"), whole("cover", 0.2)],
    [{ all: [{ of: "anyWall", share: FACADE_SHARE }, { of: "crossWall", share: 0 }] }],
    [whole("roofDown", 0.1)],
    [any("frame")],
  ],
  hospitalMain: hospital("main"),
  hospitalWing: hospital("wing"),
  highWing: [
    [any("trim")],
    [any("cover")],
    [any("glass")],
    [any("door")],
    deckRules,
    [any("veneer")],
    [],
    [section(["roofDown", 0.25])],
    [section(["topWall", 0.25])],
    [whole("topCross", 0.5)],
    [destroyed, any("frame")],
  ],
  // Tall halls beside them: a row of their own, and none of the last.
  highGym: tallHall,
  auditorium: tallHall,
  mallHall: mall,
  mallAnchor: mall,
  oldBrick: [
    [any("trim")],
    [any("cover")],
    [any("glass")],
    [],
    [any("deck"), whole("cover", 0.2)],
    [any("parapet")],
    [whole("roofDown", 0.5)],
    [whole("anyWall", 0.5)],
    [{ all: [{ of: "roofDown", share: 0.9 }, { of: "anyWall", share: 0.9 }] }],
  ],
  barn,
  machineShed: barn,
  // Row 3 of all three tables it is rated on.
  penthouse: [[any("trim")], [any("cover")], [any("deck"), any("anyWall"), any("roofDown")], [], [], [], [], [], [], []],
  // Bins' and silos' are their own (`roundDod`).
  farmBin: [[], [], []],
  commercialBin: [[], [], []],
  towerSilo: [[any("roof")], [any("wall")], [any("foot")]],
};

/** The DOD each part's capacity is calibrated to (0: fixed at its engineering value). */
export const BLOCK_CALIBRATION_DOD: Record<BlockTypeId, Partial<Record<CapacityKey, number>>> = {
  // Glass breaks mostly from debris: engineering strength, checked in full town passes.
  stripMall: { trim: 1, cover: 2, glass: 0, deck: 4, parapet: 5, canopy: 6, roof: 7, wall: 8, endWall: 8, crossWall: 9 },
  // Walls fall because the roof has gone, so their row sets the roof, not the wall.
  bigBox: { trim: 1, cover: 2, deck: 3, roof: 5, wall: 0 },
  warehouse: { trim: 1, cover: 2, door: 3, deck: 4, endWall: 5, roof: 6, wall: 0 },
  metalBuilding: { trim: 1, door: 2, panel: 3, anchorage: 4, purlin: 5, bracing: 6, frame: 7 },
  // Most roll before their roof or walls go, as they do: those keep their engineering strengths.
  singleWide: { trim: 1, cover: 2, glass: 0, deck: 0, roof: 0, wall: 0, ties: 3, trip: 5, shell: 7, chassis: 8, wreck: 9 },
  doubleWide: { trim: 1, cover: 2, canopy: 3, glass: 4, deck: 5, roof: 6, ties: 7, trip: 0, wall: 9, shell: 0, chassis: 11, wreck: 12 },
  apartments: { trim: 1, cover: 2, glass: 0, deck: 3, roof: 4, wall: 5, crossWall: 0, floor: 6 },
  // Glass breaks from debris first, as a store's does.
  schoolWing: { trim: 1, cover: 2, glass: 0, door: 4, deck: 5, hvac: 0, veneer: 6, roof: 7, endWall: 8, wall: 9, crossWall: 10 },
  // Its walls fall because its roof has gone, as a big box's do.
  schoolGym: { trim: 1, cover: 2, deck: 5, hvac: 0, veneer: 6, roof: 9, endWall: 0, wall: 0 },
  // (Row 4 is the steeple's spire.)
  churchNave: { trim: 1, cover: 2, glass: 0, deck: 3, roof: 5, wall: 6 },
  churchSteeple: { trim: 1, cover: 0, glass: 3, deck: 0, roof: 0, spire: 4, wall: 0, floor: 0 },
  // Offices', the hospital's and the high school's glass breaks from debris first, as a store's does.
  lowRise: { trim: 1, cover: 2, deck: 3, hvac: 3, parapet: 0, glass: 0, roof: 5, wall: 6, crossWall: 0, frame: 7 },
  midRise: { trim: 1, cover: 2, hvac: 3, parapet: 4, glass: 0, deck: 6, wall: 7, roof: 8, crossWall: 0, frame: 10 },
  highRise: { trim: 1, cover: 2, hvac: 3, glass: 0, parapet: 5, wall: 6, deck: 7, crossWall: 0, roof: 9, frame: 10 },
  hospitalMain: { trim: 1, cover: 2, hvac: 3, glass: 0, parapet: 0, deck: 5, veneer: 6, wall: 7, roof: 9, crossWall: 0, frame: 11 },
  hospitalWing: { trim: 1, cover: 2, hvac: 3, glass: 0, parapet: 0, deck: 5, veneer: 6, wall: 7, roof: 8, crossWall: 0, frame: 11 },
  highWing: { trim: 1, cover: 2, glass: 0, door: 4, deck: 5, hvac: 5, veneer: 6, roof: 8, wall: 9, crossWall: 10, frame: 11 },
  // Their walls fall because their roof has gone, as a big box's do.
  highGym: { trim: 1, cover: 2, deck: 5, hvac: 5, veneer: 6, roof: 7, endWall: 0, wall: 0 },
  auditorium: { trim: 1, cover: 2, deck: 5, hvac: 5, veneer: 6, roof: 7, endWall: 0, wall: 0 },
  mallHall: { trim: 1, cover: 2, glass: 0, deck: 4, hvac: 4, parapet: 0, veneer: 5, roof: 6, wall: 7, crossWall: 8, frame: 9 },
  mallAnchor: { trim: 1, cover: 2, glass: 0, deck: 4, hvac: 4, parapet: 0, veneer: 5, roof: 6, wall: 7, frame: 9 },
  penthouse: { trim: 1, cover: 2, deck: 0, roof: 3, wall: 3 },
  // Its glass breaks from debris first, as a store's does.
  oldBrick: { trim: 1, cover: 2, glass: 0, deck: 0, parapet: 6, roof: 7, wall: 8, floor: 0 },
  // Their walls fall because their roof has gone (Spec 25, decision 6).
  barn: { trim: 1, deck: 2, door: 3, roof: 5, wall: 6 },
  machineShed: { trim: 1, deck: 2, door: 3, roof: 5, wall: 6 },
  farmBin: { roof: 0, buckle: 1, ties: 2, wreck: 0 },
  // As built stronger than the table's: only its bolts and stiffeners tell it from a farm's.
  commercialBin: { roof: 0, buckle: 0, ties: 0, wreck: 0 },
  towerSilo: { roof: 1, wall: 2, foot: 3 },
};

/**
 * Class factors: weak buildings reach a part's DOD at the scale's lower bound and strong ones at
 * its upper (as the survey assumes), so, load going with V², the wind ratio squared.
 */
export function blockClassFactor(type: BlockTypeId, part: CapacityKey, cls: ConstructionClass): number {
  if (part === "ties") return UNIT.tieClass[cls];
  if (part === "trip") return 1; // its weight has its own (`weightClass`)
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
