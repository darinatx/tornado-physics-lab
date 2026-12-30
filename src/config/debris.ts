/**
 * Debris constants (Spec 04). Sizes in m, masses in kg.
 * Tumble-averaged aerodynamics (Wills, Lee & Wyatt 2002; Tachikawa 1983):
 *   sheets & rods: C_D·A = 0.7·L·W; sheets also C_L·A = 0.2·L·W; compact: C_D·A = 0.8·L·W.
 */
import type { Part } from "./buildings";
import { CEILING_AREAL } from "./structure";

export type DebrisFamily = "sheet" | "rod" | "compact";

export interface DebrisKindDef {
  label: string;
  family: DebrisFamily;
  /** Length, width, thickness (m). */
  dims: readonly [number, number, number];
  mass: number;
  /** Drag coefficient × reference area (m²). */
  cda: number;
  /** Lift coefficient × reference area (m²); 0 for non-lifting pieces. */
  cla: number;
  /** Autorotation: ω = spinRate · |v_rel| / L. */
  spinRate: number;
  /** A box as thick as it is wide: as a rigid body the wind presses on all its faces, not just
   *  its broad one (Spec 22: a rolled mobile home, a spire). */
  bulky?: true;
  /** What it is as a rigid body, where that isn't a box (Spec 25: a loose grain bin). */
  shape?: RigidShape;
}

/** A rigid body of another shape than its box, in its own frame about its center of mass. */
export interface RigidShape {
  /** Its convex hull's points (m): x, y, z after each other. */
  readonly hull: readonly number[];
  /** Moments of inertia about its own axes (kg·m²), and the plate areas the wind presses on along each (m²). */
  readonly inertia: readonly [number, number, number];
  readonly plates: readonly [number, number, number];
  /** The radius it rolls on (m); 0: it doesn't roll. */
  readonly roll: number;
  /** Its roof's lift along its own +Y while that points up, a coefficient times an area (m²). */
  readonly lift: number;
}

export const sheet = (label: string, L: number, W: number, T: number, mass: number): DebrisKindDef => ({
  label, family: "sheet", dims: [L, W, T], mass, cda: 0.7 * L * W, cla: 0.2 * L * W, spinRate: 0.6,
});
export const rod = (label: string, L: number, W: number, T: number, mass: number): DebrisKindDef => ({
  label, family: "rod", dims: [L, W, T], mass, cda: 0.7 * L * W, cla: 0, spinRate: 0.4,
});
export const compact = (label: string, L: number, W: number, T: number, mass: number): DebrisKindDef => ({
  label, family: "compact", dims: [L, W, T], mass, cda: 0.8 * L * W, cla: 0, spinRate: 0.3,
});

export const DEBRIS_KINDS = {
  shingle: sheet("Shingle", 1.0, 0.33, 0.005, 1.0),
  siding: sheet("Siding strip", 3.8, 0.25, 0.003, 1.5),
  osb: sheet("OSB sheathing", 2.4, 1.2, 0.012, 16),
  garagePanel: sheet("Garage door panel", 2.4, 0.55, 0.04, 12),
  rafter: rod("Rafter (2×6)", 3.6, 0.14, 0.04, 8),
  stud: rod("Stud (2×4)", 2.4, 0.09, 0.04, 4.5),
  glass: compact("Glass shard", 0.15, 0.15, 0.005, 0.25),
  chunk: compact("Wall chunk", 0.5, 0.5, 0.15, 18),
  // Component-shaped pieces (Phase 4): size and mass come from the failed component.
  wallPanel: sheet("Wall panel", 4, 2.9, 0.15, 290),
  roofPanel: sheet("Roof section", 4, 3.5, 0.25, 250),
  deckSheet: sheet("Roof deck section", 4, 1.8, 0.05, 70),
  garageDoor: sheet("Garage door", 4.9, 2.2, 0.05, 130),
  // Spec 14's level 2 parts (Phase 11).
  /** A few bricks still mortared together (6 × 2.3 kg; Spec 14 veneer and chimney). */
  brick: compact("Brick chunk", 0.4, 0.2, 0.09, 14),
  /** A 0.5 m course of the hollow chimney stack (530 kg/m). */
  chimneyCourse: compact("Chimney course", 0.6, 0.45, 0.5, 265),
  /** A 3 m length of 5" K-gutter (0.6 kg/m). */
  gutter: rod("Gutter length", 3, 0.127, 0.127, 1.8),
  fencePanel: sheet("Fence panel", 2.4, 1.75, 0.05, 40),
  porchPost: rod("Porch post (4×4)", 2.6, 0.089, 0.089, 10),
  condenser: compact("AC condenser", 0.8, 0.74, 0.74, 75),
  /** Component-shaped: size and mass from the porch. */
  porchRoof: sheet("Porch roof", 3, 2, 0.2, 180),
  // Contents (Spec 14 v1.3): sizes and masses from the house's own inventory where it releases
  // them; these are typical items.
  cabinet: compact("Cabinet", 1.0, 0.61, 0.6, 85),
  appliance: compact("Appliance", 0.9, 0.75, 0.7, 75),
  furniture: compact("Furniture", 1.2, 0.8, 0.6, 35),
  mattress: sheet("Mattress", 2.0, 1.45, 0.25, 33),
  fixture: compact("Bathroom fixture", 1.5, 0.76, 0.5, 45),
  contentBox: compact("Box of small contents", 0.4, 0.38, 0.37, 13),
  /**
   * Fines (Spec 14 v1.3): the small missiles a house's contents become (papers, books, clothes,
   * kitchenware, toys), here the opened boxes' contents. A representative piece: a 0.2 × 0.15 m
   * plate of 0.15 kg (a paperback, a plate, a folded garment), each standing for many.
   */
  fines: sheet("Small contents (fines)", 0.2, 0.15, 0.01, 0.15),
  // Tree debris (Spec 15 v1.2): typical pieces; each is sized from its own tree.
  /** A leafy twig spray (Spec 15 v1.2). */
  twig: rod("Twigs", 0.8, 0.3, 0.02, 0.3),
  /** A branch, 25–75 mm × 2–4 m, green wood. */
  branch: rod("Branch", 3, 0.05, 0.05, 5.6),
  /** A snapped top and an uprooted tree: rigid bodies of a stem box and a crown box (sized from
   *  the tree; drawn by the tree layer). Length, crown width, stem diameter. */
  treeTop: compact("Tree top", 8, 8, 0.3, 600),
  fallenTree: compact("Fallen tree", 14, 10, 0.45, 1500),
  /** A broken power pole (Spec 23): a tree body without a crown, sized from the pole; drawn by the pole layer. */
  utilityPole: compact("Power pole", 10.4, 0.26, 0.26, 370),
  // Typed buildings (Spec 22): sizes and masses are one real piece's; each stands for its share
  // of the failed part's mass.
  /** 22 ga steel deck or 26 ga wall panel, 6 × 0.9 m at ~8 kg/m². */
  metalSheet: sheet("Steel deck or panel sheet", 6, 0.9, 0.04, 45),
  /** A bar joist or purlin, ~12 kg/m; its open web catches wind as a 0.2 m deep solid bar. */
  joist: rod("Steel joist", 8, 0.2, 0.1, 96),
  /** 200 × 200 × 400 mm hollow concrete block. */
  block: compact("Concrete block", 0.4, 0.2, 0.2, 16),
  /** A 1.2 × 2.4 m, 50 mm roof insulation board with its membrane. */
  insulationBoard: sheet("Roof insulation board", 2.4, 1.2, 0.05, 12),
  /** 3 m of roof-edge metal and its cleat. */
  flashing: sheet("Roof edge metal", 3, 0.3, 0.02, 6),
  /** Component-shaped: mass from the building's own unit. */
  rooftopUnit: compact("Rooftop unit", 2.2, 1.4, 1.2, 600),
  /** Component-shaped: a bay of covered walkway. */
  canopy: sheet("Covered walkway section", 6, 3, 0.2, 630),
  /** Component-shaped, sizes and masses from the building: a mobile home rolled off its piers,
   *  what is left of one as it comes apart, a church's spire. */
  mobileHome: { ...compact("Mobile home", 20, 4.3, 2.6, 8000), bulky: true },
  /** A grain bin torn off its pad (Spec 25), round or folded up: sized from the bin. */
  grainBin: { ...compact("Grain bin", 7, 7, 6, 2500), bulky: true },
  floorSection: sheet("Floor section", 5, 4, 0.3, 1500),
  spire: { ...compact("Spire", 8, 2.3, 2.3, 1500), bulky: true },
  /** Half a wood roof truss with its share of the ceiling (2×4 chords and webs, ~9 kg/m). */
  truss: rod("Roof truss", 7, 0.6, 0.04, 63),
  // Light debris (Spec 04 v3.2): tracers from the house to wherever they end up.
  /** A letter sheet: 0.28 × 0.22 m, 80 g/m² (5 g); falls at ~1.4 m/s. */
  paper: sheet("Paper", 0.28, 0.22, 0.0001, 0.005),
  /** A tuft of fiberglass insulation: 5 × 5 × 4 cm at 10 kg/m³ (1 g); falls at ~2.9 m/s. */
  insulation: compact("Insulation", 0.05, 0.05, 0.04, 0.001),
} as const satisfies Record<string, DebrisKindDef>;

export type DebrisKind = keyof typeof DEBRIS_KINDS;

/** Full-size component pieces: never drawn enlarged (they're already big and visible). */
/** Tree bodies: drawn by the tree layer (Spec 15), not as boxes. */
export const TREE_BODY_KINDS: ReadonlySet<DebrisKind> = new Set(["treeTop", "fallenTree", "utilityPole"]);

export const COMPONENT_KINDS: ReadonlySet<DebrisKind> = new Set(["wallPanel", "roofPanel", "deckSheet", "garageDoor", "porchRoof", "cabinet", "appliance", "furniture", "mattress", "fixture", "metalSheet", "joist", "rooftopUnit", "canopy", "mobileHome", "floorSection", "spire", "truss"]);

/** Drawn with the typed buildings (Spec 22), not as boxes. */
export const BLOCK_BODY_KINDS: ReadonlySet<DebrisKind> = new Set(["mobileHome", "spire", "grainBin"]);

/**
 * Representative pieces released per failure (Spec 04 v1.4). Component-shaped pieces (wall
 * panels, roof sections, deck sections, garage doors) are added by the debris field itself.
 */
export const SPAWN_TABLE: Record<Part, [DebrisKind, number][]> = {
  siding: [["siding", 1]],
  roofCover: [["shingle", 2]],
  window: [["glass", 2]],
  garage: [],
  roofDeck: [],
  anchorage: [],
  roofBay: [],
  wallPanel: [],
  partition: [["stud", 2], ["chunk", 2]],
  coreRoom: [["stud", 2], ["chunk", 3]],
  sweep: [["stud", 4], ["chunk", 6]],
  veneer: [["brick", 6]],
  // The porch roof itself is added by the debris field, sized from the porch.
  porch: [["porchPost", 2]],
  chimney: [["chimneyCourse", 2]],
  gutter: [["gutter", 1]],
  condenser: [["condenser", 1]],
  fence: [["fencePanel", 3]],
  // Each group's pieces are sized from the house's inventory by the debris field (Spec 14 v1.3).
  contents: [],
  // A two-story home's upper floor, in sections the debris field sizes from the house (Spec 22).
  floor: [],
};

export const DEBRIS = {
  /** Maximum active (simulated) pieces at once. */
  cap: 3000,
  /**
   * Maximum pieces kept in the permanent debris field. Resting pieces away from the tornado
   * move here: drawn, never simulated again, never recycled (unless this fills).
   */
  settledCap: 150000,
  /** Sliding (kinetic) friction coefficient. */
  friction: 0.5,
  /**
   * Holding (static) coefficient for landed debris: pieces snag on grass, crops, fences and
   * other debris, so starting them moving takes more than keeping them moving.
   */
  holdFriction: 1.2,
  /**
   * Mean sliding distance before a piece snags on an obstacle (m), by terrain. A snagged
   * piece is pinned against the obstacle by the wind: it's released only when the wind
   * swings around to pull it back the way it came (and drag beats the holding friction), or
   * when the wind lifts it over.
   */
  snagDistance: { open: 30, suburban: 15, urban: 8 },
  /**
   * Rough ground (Spec 04 v1.7): mean distance a sliding piece travels between bumps (clods,
   * furrows, tufts, ruts, curbs, other debris), and the steepest bump (ramp slope tan θ).
   */
  bumpSpacing: { open: 1, suburban: 1.5, urban: 2 },
  bumpMaxSlope: 0.4,
  /**
   * A piece starts tumbling (autorotating) only when its lowest point is this many of its own
   * lengths above the ground; lower down it keeps its attitude (Spec 04 v1.7).
   */
  tumbleClearance: 0.5,
  /** Pieces longer than a bump (m) pivot over it on their trailing edge. */
  bumpLength: 1,
  /**
   * Resting pieces farther than this many R_max from the tornado move to the permanent
   * debris field; ground-level wind out there can no longer move them.
   */
  settleRangeRmax: 3,
  /** Flying pieces beyond this many core radii from the center are advanced every other
   *  debris step (30 Hz; Spec 04 v2.2): the wind out there changes over seconds. */
  farStepRmax: 1.5,
  /** …and nearer ones slower than this (m/s): 0.25 m in two steps (Spec 04 v3.17). */
  slowStep: 7.5,
  /** Bounce restitution on landing (only above minBounceSpeed). */
  restitution: 0.2,
  minBounceSpeed: 2,
  /** Below this horizontal speed (m/s), a held piece comes to rest. */
  restSpeed: 0.2,
  /** Pieces beyond this |x| or |z| (m) leave the map. */
  mapHalf: 6000,
  /** Debris is stepped every N physics steps (60 Hz at dt = 1/120). */
  stepInterval: 2,
  /** Height at which resting pieces sample the wind (m). */
  restSampleHeight: 0.2,
} as const;

/**
 * Spec 04 v3.0–v3.1: lofted debris aloft. `cap`: the aloft pool's size (pieces); `stepS`: its step
 * (s; a tracer's step in winds that vary over hundreds of metres); `rejoinRmax`: within this many
 * core radii of the tornado a piece below the cloud base rejoins the active pool at once (the
 * tornado's reach for debris, as `DEBRIS.settleRangeRmax`); `rejoinHeight`: anywhere else it
 * rejoins within this height of the ground (m), above rooftops and trees, where it can hit things.
 */
export const ALOFT = {
  cap: 4000,
  stepS: 0.1,
  rejoinRmax: 3,
  rejoinHeight: 30,
} as const;

/** Light debris (Spec 04 v3.2): paper and insulation, tracers from the house on. */
export type LightKind = "paper" | "insulation";
export const LIGHT_KINDS: ReadonlySet<DebrisKind> = new Set(["paper", "insulation"]);
export const LIGHT = {
  /** Light pieces the tracer pool holds besides ALOFT.cap lofted ones. */
  cap: 4000,
  /** Mass one tracer carries (kg): a destroyed house emits ~5 insulation and ~3 paper tracers. */
  quantum: { insulation: 100, paper: 10 } as Record<LightKind, number>,
  /** Attic insulation over the ceiling (kg/m² of floor): Spec 09's ceiling load (R-38 blown
   *  fiberglass, ~0.34 m at ~10 kg/m³). */
  attic: CEILING_AREAL,
  /** Wall batts (kg/m² of wall): R-13 fiberglass, 89 mm at ~10 kg/m³, ~90% of the wall's area. */
  wall: 0.85,
  /** A house's loose paper (kg/m² of floor): mail, documents, magazines, photographs, packaging;
   *  ~25 kg in a 170 m² house (engineering estimate). */
  paper: 0.15,
  /** Depth of floor behind a failed wall panel whose paper it releases (m). */
  paperDepth: 3,
  /** Emitted this far outside the opening (m). */
  offset: 0.5,
  /** The falling-speed factor's range (log-uniform): flat to crumpled, small to large. */
  fall: [0.7, 1.5] as const,
  /** Midpoint steps within this many R_max of the tornado (an Euler step spirals outward). */
  midpointReach: 8,
  /** The vertical turbulence's spread, σ_w/u* (Spec 04 v3.4): the neutral surface layer's
   *  (Panofsky & Dutton 1984). */
  sigmaW: 1.25,
  /** A light piece rides this far above the ground or slab it moves along (m). */
  ride: 0.05,
  /** Under this wind at a light piece on the ground beyond 3·R_max it rests at once (m/s). */
  pickup: 3,
  /** Below this height a step is checked against houses (m; the tallest roof is lower). */
  houseTop: 15,
  /** A piece held at a surface sits this far off it, on the side it came from (m). */
  standoff: 0.02,
  /** Light pieces' ids start here (the other pieces' ids never reach it; Int32 for the mirror). */
  id0: 1_000_000_000,
} as const;

/** Rain on paper and insulation (Spec 04 v3.3). */
export const WET = {
  /** The WSR-88D's convective Z–R relation, Z = a·R^b (mm⁶/m³, mm/h), and its hail cap (dBZ):
   *  Fulton et al. 1998. */
  zr: { a: 300, b: 1.4, capDbz: 53 },
  /** Marshall–Palmer drop sizes, Λ = lambda·R^exp (mm⁻¹, R in mm/h), with Atlas et al. (1973)'s
   *  fall speeds v(D) = a − b·exp(−c·D) (m/s, D in mm): the mass-weighted fall speed. */
  mp: { lambda: 4.1, exp: -0.21 },
  atlas: { a: 9.65, b: 10.3, c: 0.6 },
  /** The 0 °C level above the ground (m): a typical Plains supercell sounding's, 3.5–4.5 km. */
  meltingLevel: 4000,
  /** Water each kind holds at most, × its own mass: paper in its fibres' walls, pores and faces;
   *  fiberglass as films between the fibres, ~1% of a tuft's volume (engineering estimates). */
  capacity: { paper: 1, insulation: 1 } as Record<LightKind, number>,
  /** Of the capacity, bound in the fibres' walls (× its mass): paper's fibre-saturation point;
   *  glass doesn't absorb. Bound water barely changes the permittivity (Spec 20 v1.8). */
  bound: { paper: 0.3, insulation: 0 } as Record<LightKind, number>,
  /** Liquid water's density (kg/m³). */
  rhoWater: 1000,
} as const;

/**
 * Drag on a piece lying or sliding on the ground (Spec 04 v1.8): blunt-body C_D on the area its
 * box shows the flow, plus skin friction on its top face (flat plate along the flow).
 */
export const GROUND_DRAG = { cd: 1.2, skin: 0.05 } as const;

/**
 * Turbulent dispersion (Spec 04 v1.3). The wind field is a smooth mean flow; real near-ground
 * wind gusts by 15–40% depending on terrain. Each flying piece feels its own gust, a
 * first-order (Ornstein–Uhlenbeck) random process, so debris from one house fans out instead
 * of following one streamline.
 */
export const TURBULENCE = {
  /** Turbulence intensity σ_u / U by terrain (typical near-ground values). */
  intensity: { open: 0.2, suburban: 0.3, urban: 0.4 },
  /** Vertical gust σ as a fraction of the horizontal σ. */
  verticalRatio: 0.5,
  /** Gust correlation time (s). */
  timeScale: 2,
  /** The most wind a piece feels, gust and all, over the field's wind there. The field's is a 3-s gust already (Spec 01),
   *  so only shorter ones exceed it: by 1.1–1.2 over open land (Durst's curve, ASCE 7-22 C26.5); more among buildings. */
  most: 1.5,
  /** Tumbling sheets' lift is rolled up to ± this angle (rad) about the relative wind. */
  maxLiftRoll: Math.PI / 2,
} as const;

/**
 * Settled flying debris could be drawn as several jittered copies (by `represents`). Set to 1:
 * copies made one landing piece look like several, and component rubble now supplies the
 * real density (Spec 04 v1.4).
 */
export const SETTLED_COPIES_MAX = 1;

export const DEBRIS_COLORS: Partial<Record<DebrisKind, number>> = {
  paper: 0xf1eee4,
  insulation: 0xe9a3b0,
  osb: 0xb8935a,
  garagePanel: 0xe6e2da,
  rafter: 0xc9a36b,
  stud: 0xc9a36b,
  glass: 0x9fc4d8,
  chunk: 0x8f8a82,
  brick: 0x9b4f3c,
  chimneyCourse: 0x8e4a3a,
  gutter: 0xf0eee8,
  fencePanel: 0xa88a64,
  porchPost: 0xd9d4c7,
  condenser: 0xb9bcb8,
  cabinet: 0x8a6a48,
  appliance: 0xeeeeea,
  furniture: 0x6b7f99,
  mattress: 0xece6da,
  fixture: 0xf4f4f2,
  contentBox: 0xb08f62,
  fines: 0xd8d2c4,
  twig: 0x5f7a3a,
  branch: 0x6b543f,
  treeTop: 0x5b4636,
  fallenTree: 0x5b4636,
  utilityPole: 0x6f5a44,
  metalSheet: 0xa9b0b5,
  joist: 0x7a4b3a,
  block: 0x9d9a93,
  insulationBoard: 0xd9c9a0,
  flashing: 0xc7ccd0,
  rooftopUnit: 0xc4c8c4,
  canopy: 0xb7b9b6,
  floorSection: 0x9a7b55,
  truss: 0xc9a36b,
};

/**
 * Heavy pieces as rigid bodies (Spec 04 v2.0): pieces of at least `minKg` standing for one real
 * object move in the heavy-debris world (Rapier) instead of the point model.
 */
export const HEAVY = {
  /** kg; the detail zone's own cutoff between rigid and light pieces (DETAIL.lightKg). */
  minKg: 40,
  /** Contact friction with the ground, slabs, houses and each other (as Spec 09's members). */
  friction: 0.6,
  /** Bounce on landing: wood and drywall panels hardly bounce. */
  restitution: 0.1,
  /** s: no contact with its own house's walls and roof it overlaps while it tears away. */
  separationS: 0.5,
  /** m: overlaps are judged with the piece this much smaller at its edges (touching neighbors
   *  aren't overlaps). */
  edgeShrink: 0.1,
  /** m: an own-house surface it overlaps is passed only while it tears away: once its center
   *  comes this much closer to that surface than it has been, the surface stops it (Spec 04
   *  v2.8; rounding and a body's wobble stay well under it). */
  separationSlack: 0.02,
  /** m: look-ahead of Rapier's soft CCD (Spec 10: as the detail zone's loose bodies). */
  softCcd: 0.5,
  /** …and at least this many times how far the body can move in a step (as the detail zone). */
  ccdMargin: 2,
  /** m/s: a slower body is swept by soft CCD alone, which looks at least twice as far ahead as it moves in a step, and its center's path is
   *  checked at every building besides (Spec 04 v3.16; at typed ones since v3.12, BL-088). Of 1,600 throws at up to 120 m/s none got through with no full
   *  sweep at all; above this it still keeps the odd corner out. */
  fullCcd: 40,
  /** Contact solver iterations (Rapier's default). Thin sheets landing hard sank a few cm until
   *  full CCD went on for bodies moving more than half their thickness a step; 8 didn't help. */
  solverIterations: 4,
  /** Solver rounds more for a hinged tree and what it touches (Spec 15 v1.22, decisions 19 and 35; with fewer it shivers where it lies, and stays awake). */
  hingeIterations: 6,
  /** rad/s: beyond its bounce and what the wind gives it in a step, a hinged tree comes back up off what it fell on no faster than this (Spec 15 v1.22). */
  backUp: 0.02,
  /** m, rad/s: how far a blow may pull its foot off the hinge, and how fast turn it across the hinge's axis, before both are set right. */
  hingeGive: [0.01, 0.2],
  /** m: a body's lowest corner sunk more than this into the ground or a slab is set back on it. */
  sinkTolerance: 0.005,
  /** m: a tree's stem point that crossed a building's surface is set back this far clear of it
   *  (Spec 15 decision 28: only so that rounding can't leave it on the wrong side). */
  holdGap: 0.001,
  /** m: …and it is checked against the buildings within this much of its stem's reach (more than
   *  half a wall's thickness, and than a point gets past a surface in a step). */
  holdReach: 1,
  /** m: houses within this distance of a moving body (beyond its footprint) are built as
   *  colliders; a sleeping body keeps only those within restReach (what it lies on or against). */
  houseReach: 10,
  restReach: 2,
  /** m: above this a body meets no house (roofs are below ~7 m): none are built for it. */
  highY: 10,
  /** Which houses are within reach is looked up every this many debris steps (Spec 04 v3.16: at 100 m/s that is 3.3 m of the 10). */
  houseEvery: 2,
  /** A building's part is in the physics world while a body could come within this of it (m) before the next look, going on as it does; and for this
   *  many debris steps after (Spec 04 v3.16). One that was hit and goes farther is looked at again at once. */
  partReach: 1,
  partKeep: 20,
  /** Debris steps a built house is kept after nothing wants it (moving in and out rebuilt it). */
  keepHouseSteps: 60,
  /** Hits below this many times the body's weight are resting contact, not impacts. */
  hitWeights: 3,
  /** A tree body touches a surface when a contact is within this (m; Spec 15 v1.2): its
   *  episodes are per surface. */
  touchGap: 0.01,
  /** A hinged tree at rest wakes when the wind's moment about its hinge, beyond its weight's,
   *  grows by this fraction over what it was when it came to rest (Spec 15 v1.2). */
  hingeWake: 0.1,
  /** A still body at a typed building with its lowest point more than `heldUpM` (m) over any floor (Spec
   *  04 v3.10): it isn't retired while the wind's force on it is over `heldShare` of its weight; with no
   *  floor under its middle, gusts pull it off the wall with `gustShare` of its weight, for `gustS` (s)
   *  after that, before it may rest there. (Engineering estimates: suction on a wall swings by more than its
   *  mean, and the wind here is the mean one.) */
  heldUpM: 0.5,
  heldShare: 0.25,
  gustShare: 0.3,
  gustS: 3,
  /** A sleeping body is checked against the wind every this many debris steps. */
  wakeEvery: 6,
  /** s: a body asleep this long, once the tornado has passed it (behind its center, beyond
   *  retireRmax·R_max), is retired to the permanent debris field: the wind behind the core
   *  falls off, and a heavy piece that settled there stays (cost: Phase 6 profile). */
  retireAfterS: 2,
  /** …and looked at every this many debris steps: piles whole, so that none is woken by a part of it going. */
  retireEvery: 8,
  retireRmax: 1.5,
  /** In a generated town (Spec 24) also one that isn't asleep but got no farther than this (m) in this long (s), once the tornado is
   *  settleRangeRmax·R_max away: one roof section trembling under a fallen tree kept a whole pile of debris awake for good. */
  trembleM: 0.5,
  trembleS: 10,
  /** Most bodies in the world at once: past this the longest-resting sleepers are retired,
   *  then the slowest pieces creeping on the ground (below creepSpeed m/s, under creepY m). */
  maxBodies: 400,
  creepSpeed: 3,
  creepY: 1,
  /** In a generated town the engine looks at each of its homes once in this many steps (1 s), to fold up those nothing is near. */
  putAway: 60,
  /** A piece isn't at rest while every face it can lie on leans more than acos(`flatUp`) = 6° from level, until
   *  something props it. It can't lie with a side upright whose `thinShare` is over the narrower of the other two: a
   *  plate on edge, a post on end (Spec 04 v3.11, all shapes v3.13; DEB-51). */
  thinShare: 0.35,
  flatUp: 0.995,
  /** m: what props it touches it more than this above its lowest point (Spec 04 v3.13; estimate: well over the
   *  contact's own give, well under a slab's 0.3 m). */
  propM: 0.05,
  /** The sine of the angle up to which a loose tree's stem lies on its crown (Spec 04 v3.15; estimate: 45°, where the widest
   *  crown on the shortest bare stem gives 39°). Steeper, with its weight past all that touches it, it is still falling. */
  steepUp: 0.7,
  /** m: a piece off the floor whose middle is more than this past all that touches it is still falling off that (Spec
   *  04 v3.13; estimate: a contact point's own error). */
  balanceM: 0.01,
  /** m: a tree's crown this far into a building or a loose piece when either is made doesn't push on it (Spec 15 v1.19,
   *  decision 31; estimate: well over what a resting contact gives, well under the 0.4 m that threw a pine). */
  crownIn: 0.05,
  /** The sine of the lean up to which a hinged tree stands on its foot (Spec 15 v1.19, decision 33; estimate: 0.6°). */
  upright: 0.01,
  /** Debris steps after its step that the heavy-debris engine's results are applied (Spec 04
   *  v2.1): 0.13 s, room for 4× sim speed at 60 frames a second. (It steps at the debris
   *  rate, 60 Hz: at 30 Hz contacts went soft and thin sheets sank 2–40 cm into the ground.) */
  lagSteps: 8,
  /** m: a piece lies on a slab when over its footprint and below this above its top (Spec 04
   *  v2.3; Spec 09's DOD 10 survey uses the same height). A swept slab carries such pieces off,
   *  heavy ones moving slower than creepSpeed included. */
  sweptHeight: 1.5,
  /** s: a swept slab's heavy pieces are woken and left to the wind this long before what still
   *  lies there is carried off (Spec 04 v2.4): toppling walls and moving pieces settle first. */
  sweepGraceS: 2,
  /** m/s: a failing wall panel or garage door's top edge starts tipping over at this speed (the
   *  point model's fall speed, Spec 04). */
  toppleSpeed: 1.5,
  /** Snagging (Spec 04 v2.4, the point model's mean free paths `DEBRIS.snagDistance`): a body
   *  slides on the ground while its lowest corner is within `snagGap` m of it; a pinned one is
   *  free once lifted `snagClear` m clear (over its obstacle) or moving away faster than
   *  `snagRelease` m/s. */
  snagGap: 0.05,
  snagClear: 0.5,
  snagRelease: 0.05,
  /** m: a pinned body pushed this far past its snag in one step is free (Spec 04 v2.15). With
   *  its velocity into the snag removed, the wind moves it ~a·dt² (millimetres) a step; more is
   *  a contact pushing it (a wall it leans on), which a ground snag doesn't hold against. */
  snagPush: 0.02,
} as const;
