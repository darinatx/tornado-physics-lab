/**
 * Building constants (Specs 02, 03 v2). Pressures in Pa, speeds in mph where noted.
 */

/** EF-scale Damage Indicator 2 (one- or two-family residences). Speeds in mph (3-s gust). */
export const DI2_DODS = [
  { dod: 1, lower: 53, expected: 65, upper: 80, text: "Threshold of visible damage" },
  { dod: 2, lower: 63, expected: 79, upper: 97, text: "Loss of roof covering (< 20%), gutters, siding" },
  { dod: 3, lower: 79, expected: 96, upper: 114, text: "Broken glass in doors and windows", glass: true },
  { dod: 4, lower: 81, expected: 97, upper: 116, text: "Roof deck uplifted; garage door collapsed" },
  { dod: 5, lower: 103, expected: 121, upper: 141, text: "Entire house shifted off foundation" },
  { dod: 6, lower: 104, expected: 122, upper: 142, text: "Large sections of roof structure removed" },
  { dod: 7, lower: 113, expected: 132, upper: 153, text: "Exterior walls collapsed", destroyed: true },
  { dod: 8, lower: 127, expected: 152, upper: 178, text: "Most walls collapsed except small interior rooms", destroyed: true },
  { dod: 9, lower: 142, expected: 170, upper: 198, text: "All walls collapsed", destroyed: true },
  { dod: 10, lower: 165, expected: 200, upper: 220, text: "Slab swept clean", destroyed: true },
] as const;

/** External pressure coefficients (ASCE 7 low-rise, approximate). */
export const CP = {
  windward: 0.8,
  leeward: -0.5,
  side: -0.7,
  roofAverage: -0.9,
  deckEdge: -1.2,
  deckField: -0.8,
  coverEdge: -1.8,
  coverField: -1.0,
} as const;

/** Internal pressure. */
export const CPI = {
  enclosed: 0.18,
  dominantOpeningFactor: 0.75,
} as const;

/** Atmospheric-pressure-change venting time constants (s). */
export const APC_TAU = {
  sealed: 2,
  breached: 0.05,
} as const;

/** How long a building can go unlooked-at (Spec 03 v2.18). */
export const BUILDING_WAIT = {
  /** The longest waits tried, in damage steps (1/30 s), the first that leaves the wind room to rise is used: 0.5 s at most, so that the highest
   *  wind it has seen, and its inside pressure, stay right in between (DMG-18). */
  tries: [15, 5, 2],
  /** Added to the rate the wind can rise at (m/s², gust and rounding allowance; as TREES.rateFloor). */
  rateFloor: 1,
} as const;

/** Dead loads resisting uplift (Pa). */
export const DEAD_LOAD = {
  deck: 100,
  roof: 600,
} as const;

/** Wall-panel bracing from the roof bay above it. */
export const ROOF_BRACING_FACTOR = 1.6;
/** Bay capacity multiplier per failed neighboring bay (progressive roof failure). */
export const BAY_NEIGHBOR_FACTOR = 0.85;
/**
 * Net pressure coefficient on a free-standing wall (ASCE 7 free-standing walls, ~1.2–1.8).
 * Once a house is open (half its walls or all its roof gone), standing panels take wind on
 * both faces like a free-standing wall.
 */
export const CP_FREESTANDING = 1.3;
/** Corner panels are braced by the perpendicular wall while its corner panel stands. */
export const CORNER_BRACING_FACTOR = 1.4;
/** Wall-panel capacity multiplier per failed neighboring panel on the same wall. */
export const PANEL_NEIGHBOR_FACTOR = 0.8;

/** Component types (Spec 03 v2). */
export const PARTS = [
  "siding",
  "roofCover",
  "window",
  "garage",
  "roofDeck",
  "anchorage",
  "roofBay",
  "wallPanel",
  "partition",
  "coreRoom",
  "sweep",
  // Spec 14's level 2 parts (Spec 03 v2.9): engineering capacities of their own
  // (src/core/damage/extras.ts), not drawn from BASE_CAPACITY.
  "veneer",
  "porch",
  "chimney",
  "gutter",
  "condenser",
  "fence",
  "contents",
  // A two-story home's upper floor (Spec 22): it comes down with the walls under it.
  "floor",
] as const;
export type Part = (typeof PARTS)[number];
/** The parts whose capacities are calibrated against DI 2 (Spec 03 v2.5): all but Spec 14's. */
export const CALIBRATED_PARTS = PARTS.slice(0, 11) as readonly CalibratedPart[];
export type CalibratedPart = Exclude<Part, "veneer" | "porch" | "chimney" | "gutter" | "condenser" | "fence" | "contents" | "floor">;

export const PART_LABEL: Record<Part, string> = {
  siding: "Siding",
  roofCover: "Roof covering",
  window: "Windows",
  garage: "Garage door",
  roofDeck: "Roof deck",
  anchorage: "Foundation anchorage",
  roofBay: "Roof structure (rafters)",
  wallPanel: "Exterior wall panels",
  partition: "Interior walls",
  coreRoom: "Interior core room (closet/bath)",
  sweep: "Slab swept clean",
  veneer: "Brick veneer",
  porch: "Front porch",
  chimney: "Chimney",
  gutter: "Gutters",
  condenser: "AC condenser",
  fence: "Fence",
  contents: "Contents",
  floor: "Upper floor",
};

/** Units for "N of M ..." in the inspector. */
export const PART_UNIT: Record<Part, string> = {
  siding: "panels",
  roofCover: "sections",
  window: "panes",
  garage: "",
  roofDeck: "sections",
  anchorage: "",
  roofBay: "bays",
  wallPanel: "panels",
  partition: "walls",
  coreRoom: "",
  sweep: "",
  veneer: "panels",
  porch: "",
  chimney: "",
  gutter: "lengths",
  condenser: "",
  fence: "runs",
  contents: "groups",
  floor: "",
};

/**
 * Base capacities (Pa) for a standard house's components. Calibrated by
 * scripts/calibrate-houses.ts against simulated tornado passes over town house sites, on the
 * EF scale's basis: the 10 m open-terrain peak at first reaching each DOD (Spec 03 v2.5, DMG-04).
 * Refitted in the treed town (Spec 03 v2.10, Phase 11 slice D).
 * Refitted to the balanced wind (Spec 03 v2.21, Phase 15 slice D): its inflow hugs the ground, so a house feels more wind for the
 * same speed at 10 m.
 */
export const BASE_CAPACITY: Record<CalibratedPart, number> = {
  siding: 365,
  roofCover: 1584,
  window: 3193,
  /** Fixed, not calibrated: standard non-reinforced garage door, ~27 psf. */
  garage: 1300,
  /** Fixed, not calibrated: 8d nails at typical spacing, ~56 psf. */
  roofDeck: 2700,
  anchorage: 1814,
  roofBay: 841,
  wallPanel: 764,
  partition: 2148,
  coreRoom: 3419,
  sweep: 5016,
};

/**
 * Calibration target: which DOD each part's capacity is tuned to (0 = fixed at an engineering
 * value; garage doors and roof deck would otherwise drift, since DOD 4 is usually reached
 * through covering loss first).
 */
export const PART_CALIBRATION_DOD: Record<CalibratedPart, number> = {
  siding: 1,
  roofCover: 2,
  window: 3,
  garage: 0,
  roofDeck: 0,
  anchorage: 5,
  roofBay: 6,
  wallPanel: 7,
  partition: 8,
  coreRoom: 9,
  sweep: 10,
};

/** Calibration setting (Spec 03 v2.5): the town whose house sites and intact roughness field
 *  the calibration passes use (seed 1 is the default town, Spec 05), and the passes: the
 *  EF1–EF5 presets at mature strength, houses within ±offsetRmax·R_max of the track (–), out
 *  to about where EF5's outer flow falls under DOD 1's lower bound (r ∝ V^(−1/α): 175 → 53 mph
 *  at α 0.6 is ≈ 7·R_max at the ground; past 4·R_max few houses reach DOD 1 and are censored). */
export const CALIBRATION = {
  townSeed: 1,
  presets: ["ef1-small", "ef2-cone", "ef3-strong", "ef4-wedge", "ef5-extreme"],
  offsetRmax: 4,
} as const;

/** Fragility: lognormal dispersion (β = σ of ln). */
export const FRAGILITY = {
  houseQuality: 0.12,
  partScatter: 0.18,
  /** Roof covering varies more (nailing, sealing, age). */
  coverScatter: 0.35,
} as const;

export type ConstructionClass = "weak" | "standard" | "strong";

export const CLASS_SHARES: Record<ConstructionClass, number> = {
  weak: 0.25,
  standard: 0.55,
  strong: 0.2,
};

export const CLASS_LABEL: Record<ConstructionClass, string> = {
  weak: "Weak (older, toe-nailed roof, few anchors)",
  standard: "Standard construction",
  strong: "Strong (hurricane straps, anchor bolts, impact windows)",
};

export const CLASS_FACTORS: Record<ConstructionClass, Partial<Record<Part, number>>> = {
  // Calibrated in full town runs (Spec 03 v2.6; refitted in the treed town, v2.10; scripts/calibrate-town.ts): weak houses reach
  // each DOD at DI 2's lower bound, strong houses at its upper bound, as the survey assumes
  // (DMG-08, DMG-15). Garage door and deck factors are fixed engineering ratios (not calibrated).
  weak: { siding: 0.631, roofCover: 0.582, window: 1.017, anchorage: 0.546, roofBay: 0.424, wallPanel: 0.609, partition: 0.621, coreRoom: 0.605, sweep: 0.622 },
  standard: {},
  strong: { siding: 1.523, roofCover: 1.658, window: 1.843, garage: 1.5, roofDeck: 1.3, anchorage: 1.551, roofBay: 1.656, wallPanel: 1.378, partition: 1.506, coreRoom: 1.416, sweep: 1.182 },
};

/** Layout geometry (m). */
/** A house whose anchorage fails slides off its foundation (Spec 03 v2.16, DOD 5). */
export const SLIDE = {
  /** How far (m) (estimate: photographed houses lie from a foot or two to a few metres off). */
  distance: 2,
  /** How long it takes (s): 3.6 m/s², speeding up, then slowing down. Wind at the anchorage's capacity
   *  (1.6 kPa on some 42 m² of wall, 70 kN) less friction on a 15–20 t frame gives 3–4 m/s². */
  time: 1.5,
} as const;

export const LAYOUT = {
  panelTarget: 4,
  windowShare: 0.6,
  paneSize: 1.2,
  paneSill: 1.0,
  garageWidth: 4.9,
  garageHeight: 2.2,
  overhang: 0.4,
  partitions: 2,
} as const;

/**
 * Two-story homes (Spec 22 v1.7, decision 10): Spec 03's house as the upper story, on a ground
 * story of its own.
 */
export const TWO_STORY = {
  /** Floor to floor (m): 9 ft studs under a floor of 2×10 joists, subfloor and ceiling. */
  storyHeight: 3.0,
  /** The floor's depth (m), its rim included: the ground story's walls reach its underside. */
  floorDepth: 0.3,
  /** The upper story's walls (m): 8 ft studs. */
  upperWall: 2.4,
  /** Footprint (m) and roof rise (m; the ridge about 8 m up). */
  width: [10, 14],
  depth: [8, 11],
  roofRise: [1.9, 2.7],
  /** The floor's mass (kg/m²): 10 psf, the dead load the IRC's joist spans assume (R502.3.1). */
  floorAreal: 49,
  /** Capacities against a one-story house's (–), by part: fitted to the DI 2 speeds in isolated
   *  passes (`scripts/calibrate-houses.ts two-story`, Spec 22; 1,200 homes). The anchorage holds
   *  two stories' load, so nearly twice a one-story house's. */
  factors: { siding: 1.28, roofCover: 1.09, window: 1.1, roofBay: 1.5, wallPanel: 1.1, partition: 0.7, coreRoom: 0.58, anchorage: 1.93, sweep: 0.8 } as Partial<Record<CalibratedPart, number>>,
  /** The ground story's walls against the upper one's (–), same fit: taller, and they carry the
   *  upper story's racking too. */
  groundWall: 0.78,
} as const;

/** Areal masses (kg/m²) for component debris (Spec 04 v1.4). */
export const AREAL_MASS = {
  wallPanel: 25,
  roofPanel: 18,
  deckSection: 10,
  garageDoor: 12,
  partition: 15,
} as const;

/** Damage is evaluated every N physics steps (30 Hz at dt = 1/120). */
export const DAMAGE_STEP_INTERVAL = 4;

/** Houses farther than this many R_max from the axis are skipped. */
export const DAMAGE_RANGE_RMAX = 6;
