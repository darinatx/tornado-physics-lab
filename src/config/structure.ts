/**
 * Structural detail constants (Spec 09). SI units.
 */
export const LUMBER = {
  density: 500,
  /** 2×4 actual size (m). */
  stud: [0.04, 0.09] as const,
  /** 2×6 actual size (m). */
  rafter: [0.04, 0.14] as const,
  /** Rafter (and ceiling joist) spacing, 24 in. o.c. (m). */
  spacing: 0.6,
  /** Stud spacing in walls and gable ends, 16 in. o.c. (m): what US houses are built with
   *  (Spec 09 v0.18). */
  studSpacing: 0.406,
} as const;

export const SHEET = {
  thickness: 0.012,
  density: 650,
  maxLong: 2.4,
  maxShort: 1.2,
  /** Shingles on roof sheathing (kg/m²). */
  shingleAreal: 10,
  /** Cut pieces narrower than this aren't hung; door and window trim covers the gap (m). */
  minPiece: 0.03,
} as const;

/** Annealed float glass; a broken pane falls apart into shards (a grid of cells, each split
 *  diagonally: 3 → 18 shards of ~0.4 m, the size of typical annealed-glass fragments). */
export const GLASS = { density: 2500, thickness: 0.006, shardGrid: 3 } as const;

/** Doors (m, kg/m²). Exterior: insulated steel, 36 × 80 in.; interior: hollow core, 30 × 80 in. */
export const DOOR = {
  exterior: { width: 0.91, height: 2.03, thickness: 0.045, areal: 17 },
  interior: { width: 0.76, height: 2.03, thickness: 0.035, areal: 7 },
  /** Rough opening clearance around a door leaf. */
  roughGap: 0.02,
  /** Doubled 2×10 header over openings. */
  headerDepth: 0.235,
} as const;

/**
 * Floor plan of a one-story ranch (m): garage at the front-left, living room and kitchen in
 * the middle, a bedroom wing with a hallway (2 bedrooms in front, primary bedroom, bathroom
 * and walk-in closet behind). Typical US 3-bed plan of ~150 m².
 */
export const FLOOR_PLAN = {
  /** Garage depth, capped at this share of the house depth. */
  garageDepth: 6.1,
  garageDepthShare: 0.55,
  /** Where the bedroom wing starts, as a share of the width from the left (garage) end. */
  wingStartShare: 0.61,
  hallWidth: 1.1,
  bathWidth: 2.1,
  bathDepth: 2.4,
  /** Door leaf centre from the room corner along the wall. */
  doorInset: 0.6,
  /** Wall thickness: 2×4 studs plus 12.7 mm drywall both sides. */
  wallThickness: 0.115,
} as const;
export const GARAGE_DOOR_AREAL = 12;

/**
 * Connection capacities for a standard house (Spec 09 table): mean *ultimate* strengths from
 * laboratory tests, not design (allowable) values, which are deliberately 2–3× lower.
 */
/**
 * Stud bending (Spec 09 v0.18). MOR: mean modulus of rupture of No. 2 SPF 2×4s (Pa), ~5,800 psi
 * (In-Grade Testing Program, Green & Evans 1987). systemFactor: repetitive-member factor for
 * studs sharing load through sheathing and plates (NDS).
 */
export const STUD_BENDING = { mor: 40e6, systemFactor: 1.15 } as const;

export const CONNECTION = {
  /** 8d nails at 6/12 in.: mean failure ~80 psf. */
  roofSheetPa: 4900,
  wallSheetPa: 6000,
  /** Annealed glass, 1.2 m pane. */
  glazingPa: 2500,
  /** Standard non-reinforced door. */
  garageDoorPa: 1300,
  /** Inswing entry door: latch and hinges, mean failure ~50 psf (outward, the stop bears). */
  extDoorPa: 2400,
  /** Interior door: three hinges screwed into the jamb. */
  interiorDoorN: 1500,
  /** 3 × 16d toe-nails, mean uplift failure. Tests span ~400–700 lbf (1.8–3.1 kN); 2.5 kN
   *  (~560 lbf) calibrated in tornado passes against DI 2 (roof structure loss, DOD 6). */
  rafterToWallN: 2500,
  /** Hurricane strap (H2.5-type), mean ultimate. */
  strapN: 6000,
  /** 1/2 in. anchor bolt with washer, sill-plate pull-through. */
  boltN: 10000,
  boltSpacing: 1.83,
  /** Each stud end-nailed into the sill plate (2 × 16d, withdrawal and shear). */
  studToPlateN: 1000,
  /** Wall sheathing nailed along the sill plate, per metre: 8d common at 6 in. (6.56 per metre),
   *  each ~1.0 kN mean ultimate in lateral load through 7/16 in. OSB into SPF lumber (NDS design
   *  value ~0.4 kN × the usual 2.5–3 ultimate-to-design ratio). Was 4 kN/m (a design-level
   *  value), which let walls tear off their sills before the roof's toe-nails let go. */
  sheathingToSillNPerM: 6500,
  /** First and last bolt within 12 in of the plate ends (IRC R403.1.6). */
  boltEndDistance: 0.3,
  /** Gable-end bottom plate to the end wall's top plate: 16d face nails at 16 in. (0.4 m),
   *  ~0.7 kN lateral each, per metre of shared length. */
  gablePlateNPerM: 1750,
  /** Ceiling joist toe-nailed to each bearing wall's top plate (3 × 8d, ~200–350 lbf),
   *  beside the rafter's own toe-nails; scaled with the rafter toe-nails' calibration. */
  joistToWallN: 1200,
  /** (Roof-to-wall load sharing is modeled directly: see DETAIL.rafterSharing.) */
  roofSystemFactor: 1,
  /**
   * Asphalt shingles, mean uplift failure of a sealed patch (~38 psf; sealed architectural
   * shingles test ~30–80 psf, aged ones lower). Each patch also scatters (Spec 09 v0.7), so the
   * first to go are the weak ones. Validated in tornado passes: covering loss (DOD 2) near 79 mph.
   */
  shinglePa: 1800,
  /** Drywall screws holding the ceiling to the joists (pull-through). */
  ceilingScrewPa: 600,
  /** Interior partition to the slab: powder-actuated pins at 24 in. (~1.5 kN each in shear)
   *  plus nailing at wall intersections, per metre of wall. */
  partitionNPerM: 2500,
} as const;

/** Insulation carried by the ceiling joists (kg/m²); the drywall is its own member. */
export const CEILING_AREAL = 3;
/** 12.7 mm gypsum ceiling drywall (kg/m²). */
export const CEILING_DRYWALL_AREAL = 10;

/** Interior partition walls: studs plus drywall both sides (kg/m²). */
export const PARTITION_AREAL = 20;
export const DRYWALL_COLOR = 0xd9d4c7;
/**
 * Vinyl lap siding over the wall sheathing (m, kg/m²): the outer layer, the first thing wind
 * strips off a wall (DI 2 DOD 1). The space behind it is vented to the outside, so it feels
 * only the outside pressure (no internal pressure or tornado pressure drop). Aged siding
 * (brittle locks, loose nailing) commonly comes off in 60–70 mph gusts: mean blow-off
 * ~0.4 kPa, calibrated to DI 2 DOD 1.
 */
export const SIDING = { thickness: 0.003, areal: 1.5, pa: 400 } as const;

/** Exterior casing around windows and doors: 1×4 boards (m), white, nailed through the sheathing. */
export const TRIM = { width: 0.09, thickness: 0.02, color: 0xf4f2ec, nailN: 800 } as const;
/** 1/2 in. gypsum board on the inside of exterior walls (m). */
export const DRYWALL_THICKNESS = 0.0127;
export const OSB_COLOR = 0xb8935a;

/** Class factors (Spec 09, mirroring Spec 03). */
export const STRUCT_CLASS = {
  weak: { rafter: 0.7, anchorage: 0.6, glazing: 1, sheet: 0.85 },
  standard: { rafter: 1, anchorage: 1, glazing: 1, sheet: 1 },
  strong: { rafter: 1, anchorage: 1.6, glazing: 1.4, sheet: 1.3 },
} as const;

/** Flat-plate aerodynamics for detached members. */
export const PLATE = { normalCoeff: 1.2, frictionCoeff: 0.05 } as const;

/** Drag on exposed framing lumber (studs, rafters) once a house is open: 2.0 for a single
 *  sharp-edged member, ~0.6 shielding for members standing in line behind each other. */
export const FRAMING_DRAG_CD = 1.2;

/** Slab top height (m) — matches the Phase 4 renderer. */
export const SLAB_TOP = 0.3;

/** Structure lab block (Spec 09, STR-23). */
export const LAB = {
  /** Lot spacing between house centers (m): typical suburban frontage is ~20–30 m. */
  lotSpacing: 28,
  /** Most houses (–): measured, 12 run at ~0.5× in the worst second of an EF3 hit (Apple M5). */
  maxHouses: 12,
};

/** The boxes of a loose chunk (Spec 09 v0.26): boxes meeting within `gap` (m) at a whole side are one, and a layer up to `layer` (m) thick lying on one is part of it. */
export const CHUNK = { gap: 0.02, layer: 0.025 } as const;

/**
 * Variability of a detailed house's connections (Spec 09 v0.7), lognormal β: most of it is
 * shared by the whole house (one builder, one age); individual connections scatter less.
 */
export const DETAIL_FRAGILITY = {
  /** Whole house (workmanship): every connection. */
  houseQuality: 0.12,
  /** Whole roof covering (shingle age and sealing): every shingle of the house. */
  coveringCondition: 0.3,
  /** Each shingle patch on its own. */
  shingle: 0.15,
  /** Each other connection on its own. */
  connection: 0.1,
  /** As built against the lab (–): every fastened connection's median capacity, on top of the
   *  scatter (Spec 09 v0.24, BL-048). The table's capacities are laboratory mean ultimates; on
   *  the EF scale's basis (10 m open-terrain wind, at town sites with the town's trees) houses
   *  reach DI 2's degrees of damage at ~0.65 of them, as the component model's calibration found
   *  (Spec 03 v2.5). Field surveys find what it stands for: missing and missed nails, shallow
   *  toe-nails, aged fasteners. Fitted so isolated detailed passes match the component model's
   *  stage 1 on the same cases. Masonry and friction holds keep their own values. */
  asBuilt: 0.65,
} as const;

/** Detail zone in town (Spec 09 slice B). */
export const DETAIL = {
  /** Each physics group builds solid stand-ins up front for the houses within this distance of
   *  its own houses (m), and more near moving pieces as they fly (Spec 10 v0.6). Heavy pieces
   *  (wall frames, roof chunks) seldom go over ~100 m. */
  townReach: 100,
  /** Entering houses' colliders built per detail step, in entry order (a house has ~1,150;
   *  ~7 ms each in Node, so 400 ≈ 2–3 ms a step instead of a ~30 ms spike per house). */
  buildCollidersPerStep: 400,
  /** Resting rubble (Spec 09 performance): a rigid piece still below these speeds (m/s, rad/s)
   *  for rubbleAfterS (s), touching only fixed things, becomes fixed in place; its wind is
   *  checked every rubbleWindEvery steps (4 Hz, as for resting light pieces). Rapier's own
   *  sleep (0.4 m/s for 2 s) never triggers for pieces the wind keeps nudging. */
  rubbleSpeed: 0.1,
  rubbleSpin: 0.1,
  rubbleAfterS: 0.5,
  rubbleWindEvery: 15,
  /** Houses enter within enterRmax·R_max + enterLeadS × translation speed of the center (m). */
  enterRmax: 4,
  enterLeadS: 20,
  /** …and leave once behind the tornado beyond exitRmax·R_max. */
  exitRmax: 6,
  /** Houses detailed around the chosen spot (Spec 09 v0.22: the user's choice, for cost; the
   *  zone's work scales with the houses being torn apart at once). */
  maxHouses: 12,
  /** A moving light piece farther than this (m, horizontally) outside every detailed house of
   *  its group goes to the town's debris field (Spec 09 v0.22): more than it travels in the
   *  0.25 s lead at 50 m/s. */
  handOffClearM: 15,
  /** One in this many handed-off pieces (per house and member kind) goes on, standing for this
   *  many: the town's own representative resolution (Spec 09 v0.22). */
  handOffKeep: 8,
  /** A house that left the zone freezes once its pieces rest, or after this long (s) once
   *  every piece has been down and only creeping for creepForS (s): under creepSpeed (m/s) and
   *  creepSpin (rad/s), with something under it (Spec 09 v0.15). A piece falling, toppling or
   *  sliding off a pile moves faster than this (or pauses for less than a second); one the wind
   *  nudges along the ground, slower. */
  settleTimeout: 20,
  creepSpeed: 0.2,
  creepSpin: 0.2,
  creepForS: 1,
  /** A light piece that stays within heldDrift (m) and heldTurnDeg (°) of where it was for
   *  heldAfterS (s) while touching something is held there at rest (Spec 09 v0.16). */
  heldDrift: 0.03,
  heldTurnDeg: 2,
  heldAfterS: 0.5,
  /** …or at once, after this many steps in a row that something stopped it at and it didn't move (m) or turn (°) at all. */
  stuckSteps: 6,
  stuckDrift: 0.001,
  stuckTurnDeg: 0.1,
  /** One held so time and again without getting away is let go in the wind half as often each time, down to 1/2^this of the usual 4 times a second. */
  stuckTries: 2,
  /** A surface that a light piece touches carries it if its normal leans up more than this; steeper than about 75° it is a wall's side, and only the wind's push against it
   *  times IMPACT.friction holds the piece up (Spec 09 v0.31). */
  wallNormalY: 0.25,
  /** One that doesn't slide down a wall although friction carries less than this share of its weight is caught there by something else. */
  caughtShare: 0.5,
  /** Calm skip: no load solve below this roof-height wind (mph) and APC push (Pa). Nothing can
   *  fail below 64 mph in any class or direction (first: aged shingles on a weak house at
   *  66 mph); 55 mph leaves ~30% margin on load. */
  calmMph: 55,
  calmApcPa: 100,
  /** A wall braced at the top by the roof framing sends this share of its out-of-plane load
   *  into the ceiling/roof diaphragm (a wall spans floor to ceiling: half each end). */
  diaphragmShare: 0.5,
  /** Roof sheathing ties each rafter to its neighbors (sheets run 2.4 m along the ridge,
   *  spanning ~4–5 rafters at 0.6 m): a
   *  rafter's hold-down fails when the mean demand/capacity over itself and this many
   *  neighbors each side (on the same wall) exceeds 1. */
  rafterSharing: 3,
  /** A gable end braced by its end rafter sends this share of its out-of-plane load into the
   *  roof diaphragm (a triangular wall under uniform load: one third reacts at the top). */
  gableDiaphragmShare: 1 / 3,
  /** An end wall's top is tied into the ceiling diaphragm: braced while any of this many
   *  outermost rafter pairs on its side (~2.4 m of ceiling) stands. */
  endWallBraceRafters: 4,
  /** A gable's top is braced while either of its nearest rafter pairs stands. */
  gableBraceRafters: 2,
  /** An unbraced wall (its roof gone) is a cantilever from its bottom plate: base moment
   *  capacity per metre of wall (N·m/m) from the bottom-plate and sheathing nailing and the
   *  corner ties. Calibrated against DI 2 DOD 7 (walls collapse soon after the roof goes). */
  wallBaseMomentNmPerM: 2500,
  /** A roofless wall panel leans on its neighbors (lapped top plates) and corner posts: its
   *  overturning capacity grows by this much per standing neighbor on the same wall… */
  wallNeighborBrace: 0.5,
  /** …and by this much while the perpendicular wall's panel at its corner stands. */
  wallCornerBrace: 1,
  /** The small bathroom box is sheltered by the walls around it: its walls feel this share of
   *  the wind reaching the other interior walls. */
  coreShelter: 0.5,
  /** Rooms work as boxes: while at least two walls of a group (the bathroom's, or the other
   *  interior walls) stand, the walls they meet at corners and T-junctions take most of each
   *  wall's broadside load in-plane, leaving it this share. */
  interiorBoxShare: 0.3,
  /** Intact structure is checked at 30 Hz (houses alternate steps); every step after an impact. */
  solveEvery: 2,
  /** …and an unhurt one not before the wind there could have closed the gap between its most loaded part and that part's strength (Spec 09 v0.26):
   *  at most this many detail steps later, and this many degrees of turning wind times the gap (as a share of the strength). */
  waitSteps: 15,
  waitDeg: 8,
  /** The sim may run at most this far ahead of the detail physics (s). */
  maxLeadS: 0.25,
  /** Detail steps run every N sim steps (60 Hz at the 120 Hz sim step). */
  stepEvery: 2,
  /** Roof external pressures in a tornado vs straight-line wind (–), the atmospheric pressure
   *  change aside (modeled on its own): tornado peaks average ~13% higher (Roueche, Prevatt & Haan
   *  2020); ASCE 7-22's tornado vertical-wind factor K_vT is 1.05–1.2 on roofs. */
  tornadoRoofFactor: 1.15,
  /** Loose pieces (a member or a nailed-together chunk) lighter than this (kg) leave Rapier
   *  for the Spec 04 debris model… */
  lightKg: 40,
  /** …once they've been loose this long (s): the tear-off itself stays fully simulated. */
  lightAfterS: 0.5,
  /** …and are airborne, high enough to tumble freely (center above half their length plus
   *  this, m), or at rest. */
  lightClearance: 0.5,
  /** Pieces shorter than this (m) hand off even near the ground: laying them flat is barely visible. */
  smallPieceM: 1.0,
  /** A piece sliding on its face hands off when tilted less than this (rad). */
  flatTiltRad: 0.09,
  /** Most houses entering per detail step (spreads the build cost). */
  maxEnterPerStep: 3,
  /** Detail level of town houses (Spec 14): 1 (decision 15, the user, 2026-12-16: level 2 meets
   *  STR-30 but costs the detail-zone benchmark +39%). The lab always builds level 2. */
  level: 1 as 1 | 2,
} as const;

/**
 * Main wind-force-resisting-system pressure coefficients on a gable roof (ASCE 7-16 Fig.
 * 27.3-1, θ ≈ 20°, h/L ≤ 0.5), for the detailed model's framing checks. Wind across the ridge:
 * windward and leeward slopes; along the ridge: by distance from the windward gable edge in
 * units of the mean roof height h. Blended by the wind's angle to the ridge.
 */
export const ROOF_MWFRS = {
  normalWindward: -0.7,
  normalLeeward: -0.6,
  /** [up to distance (× h), Cp] from the windward gable edge. */
  parallel: [
    [1, -0.9],
    [2, -0.5],
    [Infinity, -0.3],
  ] as const,
} as const;

/**
 * Detail level 2 (Spec 14): the extra components a furnished house has, each house's share and
 * the members' sizes, masses and mean ultimate connection capacities. Design values converted
 * to ultimate as Spec 14 names (NDS withdrawal and toe-nails ×5, NDS lateral ×3.2, tested
 * metal connectors ×~2.5–3; NAHB Research Center 2008, p. 10).
 */
export const LEVEL2 = {
  /** Share of houses with each part (–). Porch: Census SOC via NAHB 2022–24 (63–68%); masonry
   *  chimney: fireplaces in ~45% of new homes, >75% of them factory-built (Census CNH 2017,
   *  HPBA); brick: 22% nationally, 34% South, 58% WSC (Census CNH 2017), 30% for a Plains town;
   *  central AC 88–93% (EIA RECS 2020). Trusses (industry ~75% of new homes), gutters and
   *  fences: estimates, no survey found (Spec 14 simplifications). */
  share: { truss: 0.7, porch: 0.65, chimney: 0.15, veneer: 0.3, gutters: 0.8, condenser: 0.9, fence: 0.6 },
} as const;

/** Fink roof trusses (Spec 14): 2×4 chords and webs at the rafter spacing; each truss is one
 *  rigid group (tests fail them at the heel toe-nails with the plates intact: NAHB 2008; Wolfe
 *  1991, FPL-RP-499). Heel: 3 toe-nails at today's rafter value (2.5 kN; NAHB 2008 truss system
 *  3.0 kN, Shanmugam et al. 2009 in-situ 1.52 kN), or a clip in the strong class. */
export const TRUSS = {
  chord: [0.04, 0.09] as const,
  /** Heel toe-nails against a rafter position's calibrated connections (rafter and ceiling
   *  joist toe-nails, which the heel replaces): NAHB 2008 system tests, trusses 671 lbf against
   *  rafters 710 lbf per connection. */
  heelRatio: 671 / 710,
  /** Truss plates per joint, mean ultimate (N): engineering estimate (MT20 tooth holding ×3);
   *  they don't govern. */
  plateN: 15000,
} as const;

/** Front porch (Spec 14): shed roof over the front door on a ledger, a doubled beam on 4×4
 *  posts standing on a concrete stoop. */
export const PORCH = {
  /** Width along the front wall and depth out from it (m). */
  width: [2.4, 3.6] as const,
  depth: [1.5, 1.8] as const,
  /** 2:12, the least slope for shingles (IRC R905.2.2). */
  pitch: Math.atan(2 / 12),
  /** Porch rafters (2×6) at 0.6 m; beam (2 × 2×8); posts 4×4 (3.5 in). */
  rafter: [0.04, 0.14] as const,
  beam: [0.08, 0.184] as const,
  post: 0.089,
  /** Top of the porch roof below the main roof's soffit (m): the ledger then clears the
   *  window casings (2.29 m) on the lowest eaves. */
  soffitGap: 0.03,
  /** Stoop slab under the porch (m). */
  stoopTop: 0.15,
  /** Ledger to wall: 16d common face nails, 2 per stud, each 1.6 kN in vertical shear (NDS
   *  Table 12N, Z ≈ 120 lbf × 3.2) and 0.85 kN in withdrawal (NDS 12.2-3 × 5); or ½" lag screws
   *  at 0.4 m, 3.5 kN shear each (strong class). */
  ledgerNailShearN: 1600,
  ledgerNailWithdrawN: 850,
  lagShearN: 3500,
  lagSpacing: 0.4,
  /** Lag withdrawal, ½" × 2 in. of thread (NDS 12.2-1, 291 lbf/in × 5) (N). */
  lagWithdrawN: 13000,
  /** A porch roof that has lost its beam or posts hangs off its ledger as a cantilever: the
   *  ledger resists that moment only by its fasteners' withdrawal over this lever arm (about
   *  the ledger's depth less its edge distances) (m). */
  ledgerLever: 0.15,
  /** Beam on post: toe-nails 2.0 kN uplift (as roof toe-nail tests); strong: post cap (Simpson
   *  BC4, 2.7 kN allowable × 2.5) 7 kN. */
  postTopN: 2000,
  postCapN: 7000,
  /** Post base: weak class unanchored (friction only, see REST); others a pin or drift bolt
   *  ~2 kN (strong: ABU44 base, capped by the anchor, ~10 kN). */
  postBaseN: 2000,
  postBaseStrongN: 10000,
} as const;

/** Masonry chimney (Spec 14): single-flue stack, hollow (100 mm brick round a clay liner),
 *  through the roof at the ridge between two trusses (2 in. clearance to framing, IRC R1003.18),
 *  0.9 m above the ridge (IRC R1003.9). */
export const CHIMNEY = {
  /** Outside size along the ridge, across it (m). */
  size: [0.45, 0.6] as const,
  wall: 0.1,
  /** Mass per metre of height: brick shell + clay liner (kg/m), ~530 (Spec 14). */
  perM: 530,
  aboveRidge: 0.9,
  course: 0.5,
  /** Flexural tensile strength normal to bed joints, in service (Pa): TMS 402 MOR 0.69–0.92 MPa,
   *  test means 0.89–1.13 MPa (ASTM C1357), discounted for workmanship and weathering. */
  flexPa: 0.5e6,
  /** Its own dispersion (COV 0.4 → lognormal β ≈ 0.39), replacing the connection scatter. */
  flexBeta: 0.39,
  /** Drag on a square-ish stack (ASCE 7 Fig. 29.4-1, square chimney h/D ~ 1–7). */
  cd: 1.3,
  color: 0x8e4a3a,
} as const;

/** Brick veneer (Spec 14): 90 mm wythe, ~2,000 kg/m³ (BIA TN 28: 180–195 kg/m²) on a 25 mm air
 *  space, corrugated ties one per 0.25 m² (TMS 402), each 0.6 kN in tension (8d nail pull-out;
 *  Reneckis & LaFave 2008/2012, Choi & LaFave 2004). It stands on the foundation ledge. */
export const VENEER = {
  thickness: 0.09,
  gap: 0.025,
  density: 2000,
  tieArea: 0.25,
  tieN: 600,
  /** Eave walls' veneer stops this far under the soffit (a frieze molding closes the joint) (m). */
  soffitGap: 0.01,
  color: 0x9b4f3c,
} as const;

/** Aluminum 5 in. K-gutter (Spec 14): 0.6 kg/m (coil × gauge × 2,700 kg/m³), in 3 m lengths on
 *  hidden hangers at 0.6 m, each 1.0 kN pull-off (#10 screw withdrawal, NDS 12.2-2 × 5).
 *  Downspouts: 2×3 in., ~0.5 kg/m, two straps to the wall (estimate 0.5 kN each). */
export const GUTTER = {
  size: [0.127, 0.127] as const,
  perM: 0.6,
  length: 3,
  hangerSpacing: 0.6,
  hangerN: 1000,
  downspout: [0.076, 0.051] as const,
  downspoutPerM: 0.5,
  strapN: 500,
  color: 0xf0eee8,
} as const;

/** 3-ton split AC condenser (Spec 14): 0.74 × 0.74 × 0.8 m, ~75 kg (manufacturer data), on a
 *  0.9 m pad 0.3 m off the back wall; unanchored by default (strapping is a coastal practice,
 *  FEMA 549); strong class: two straps, 2 × #14 screws each end (~1 kN each, estimate). */
export const CONDENSER = {
  size: [0.74, 0.8, 0.74] as const,
  mass: 75,
  pad: [0.9, 0.08, 0.9] as const,
  clearance: 0.3,
  friction: 0.45,
  strapsN: 4000,
  cd: 1.2,
  color: 0xb9bcb8,
} as const;

/** Wood privacy fence (Spec 14): 1.8 m, 2.4 m panels (~40 kg), 4×4 posts in concrete plugs.
 *  Post base moment 1.5 kN·m (footing rotation, IBC 1807.3.2.1 with Table 1806.2, to ultimate),
 *  under the post's own 3.0 kN·m (4×4 SP No. 2): posts go over with their plugs. Rails to posts
 *  2 × 16d per rail end, 3 rails (~1 kN each). */
export const FENCE = {
  height: 1.8,
  bay: 2.4,
  panelMass: 40,
  post: 0.089,
  postBaseNm: 1500,
  railEndN: 1000,
  rails: 3,
  /** Inside its own lot line (m), so neighbors' fences never overlap. */
  lotInset: 0.15,
  /** The gate's width beside the house (m): a narrow panel between a post on the wall and the
   *  gate post, hung on the same rails rule. */
  gate: 1.0,
  /** How far ahead of the back wall the fence's returns meet the house (m). */
  returnAhead: 1.0,
  color: 0xa88a64,
} as const;

/** Unanchored items resting on the slab or ground: friction holds them until the wind beats it
 *  (Spec 14 contents, condensers, unanchored porch posts). */
export const REST = { woodOnConcrete: 0.5 } as const;

/**
 * House contents (Spec 14 v1.3, slice B): room by room, each item a rigid box with its real size
 * (w along the wall it backs onto, d out from it, h; m) and mass (kg, with what it holds).
 * Sizes and masses: manufacturer data (refrigerators, ranges, dishwashers, washers, dryers,
 * tubs, water heaters) and catalogue furniture; cabinets per metre of run. Room masses: Issen
 * 1980, NBSIR 80-2155 (200 US houses: kitchens ~60 kg/m², living rooms and bedrooms 30–40,
 * whole house 48 mean; movable contents plus cabinets and built-ins, no garage).
 */
export const CONTENTS = {
  /** Friction on the slab (–): wood or fabric on concrete or vinyl, appliance feet, cardboard
   *  (Spec 14). */
  mu: { wood: 0.5, feet: 0.4, cardboard: 0.5, fabric: 0.5 },
  /** Drag coefficient of a content box (–; Spec 14). */
  cd: 1.2,
  /** Contents of the small interior room (bathroom and its closet) while two of its walls
   *  stand: only the flow through the doorway reaches them, ~20% of the outside speed, so ~5%
   *  of its dynamic pressure (engineering estimate, Spec 14 v1.3). */
  enclosed: 0.05,
  /** #10 screw into a stud (N, mean ultimate in shear: NDS 12.3, Z 73 lbf SPF × 3.2), two per
   *  stud at 16 in. */
  screwN: 1000,
  screwsPerStud: 2,
  studSpacing: 0.406,
  /** Toilet: two closet bolts into the flange; the china around them governs (N, engineering
   *  estimate, ~2 × 1.5 kN). */
  toiletN: 3000,
  /** Tub: nailing flange screwed to each stud along its back (one screw per stud, as above); the
   *  mortar bed and drain add little in uplift (engineering estimate). */
  tubScrewsPerStud: 1,
  /** Water heater: two seismic straps, each two screws into the studs (N, as above). */
  heaterStrapN: 4000,
  /** Closet rod and shelf: brackets at each end and the middle, screwed to the studs (screws in
   *  all, at `screwN` each; Spec 14 v1.4). */
  rodBrackets: 6,
  /** Kitchen: base cabinets with counter and contents (kg per m of run; 0.61 deep, 0.91 high),
   *  upper cabinets with dishes (kg/m; 0.33 deep, 0.76 high, bottom 1.37 above the floor).
   *  Modules of at most this length (m). */
  base: { perM: 85, d: 0.61, h: 0.91 },
  upper: { perM: 35, d: 0.33, h: 0.76, bottom: 1.37 },
  module: 1.2,
  /** Items: [w, d, h] (m), mass (kg). */
  item: {
    refrigerator: { size: [0.9, 0.75, 1.75], mass: 110 },
    range: { size: [0.76, 0.66, 0.91], mass: 65 },
    dishwasher: { size: [0.6, 0.6, 0.86], mass: 35 },
    table: { size: [1.5, 0.9, 0.75], mass: 30 },
    chair: { size: [0.45, 0.45, 0.9], mass: 6 },
    sofa: { size: [2.1, 0.9, 0.85], mass: 55 },
    armchair: { size: [0.9, 0.9, 0.95], mass: 30 },
    coffeeTable: { size: [1.2, 0.6, 0.45], mass: 15 },
    tvStand: { size: [1.5, 0.45, 1.2], mass: 25 },
    bookcase: { size: [0.9, 0.35, 1.8], mass: 100 },
    queenFrame: { size: [1.6, 2.1, 0.35], mass: 25 },
    queenMattress: { size: [1.52, 2.03, 0.25], mass: 35 },
    fullFrame: { size: [1.42, 1.97, 0.35], mass: 20 },
    fullMattress: { size: [1.37, 1.9, 0.25], mass: 30 },
    dresser: { size: [1.5, 0.5, 0.8], mass: 80 },
    nightstand: { size: [0.5, 0.4, 0.6], mass: 12 },
    tub: { size: [1.52, 0.76, 0.5], mass: 30 },
    toilet: { size: [0.5, 0.7, 0.75], mass: 40 },
    vanity: { size: [0.9, 0.55, 0.85], mass: 40 },
    waterHeater: { size: [0.56, 0.56, 1.5], mass: 250 },
    washer: { size: [0.69, 0.71, 0.97], mass: 75 },
    dryer: { size: [0.69, 0.71, 0.97], mass: 55 },
    shelving: { size: [1.2, 0.45, 1.8], mass: 60 },
  },
  /** Tub material shares and masses (kg): fiberglass 60%, enameled steel 25%, cast iron 15%. */
  tubs: [
    { share: 0.6, mass: 30 },
    { share: 0.25, mass: 40 },
    { share: 0.15, mass: 150 },
  ],
  /** Closet contents (kg): each secondary bedroom's closet (clothes and shelf, as its own piece
   *  against a wall), the primary's walk-in (hanging clothes, then stored boxes on its shelves);
   *  the garage's stored boxes and tools. */
  closet: 60,
  walkIn: 150,
  garageBoxes: 200,
  /**
   * Goods held in the listed items (kg; part of their mass, Spec 14 v1.4): dishes and food in
   * the kitchen cabinets (per m of run) and the refrigerator, books on the bookcase, clothes in
   * the dresser and nightstand, towels in the vanity. Spilled as fines on a hard impact.
   */
  goods: { basePerM: 40, upperPerM: 20, refrigerator: 25, bookcase: 70, dresser: 40, nightstand: 5, vanity: 10, tvStand: 10, shelving: 40 },
  /**
   * Storage furniture (Spec 14 v1.4): what holds a room's small goods in a real house, in the
   * order a room gets them, cycling. Size [w, d, h] (m), frame mass and the most goods it holds
   * (kg). Shelf loads: books ~25 kg per m of shelf (5 shelves of 0.9 m ≈ 110 kg); drawers
   * ~0.1 m³ of clothes at ~200 kg/m³; pantry shelves of cans and boxed food (engineering
   * estimates from household inventories, Issen 1980's room totals set how many).
   */
  storage: {
    pantry: { item: "Pantry cabinet", size: [0.75, 0.6, 2.1], frame: 50, goods: 150 },
    bookcase: { item: "Bookcase", size: [0.9, 0.35, 1.8], frame: 30, goods: 110 },
    media: { item: "Media cabinet", size: [1.6, 0.5, 0.8], frame: 45, goods: 50 },
    sideboard: { item: "Sideboard", size: [1.5, 0.45, 0.85], frame: 40, goods: 60 },
    display: { item: "Display cabinet", size: [1.0, 0.45, 1.9], frame: 45, goods: 70 },
    chest: { item: "Chest of drawers", size: [0.9, 0.5, 1.3], frame: 40, goods: 60 },
    desk: { item: "Desk", size: [1.2, 0.6, 0.76], frame: 30, goods: 25 },
    shelf: { item: "Bookshelf", size: [0.8, 0.3, 1.1], frame: 15, goods: 45 },
    closet: { item: "Closet clothes and shelf", size: [1.5, 0.6, 2.0], frame: 10, goods: 80 },
    rack: { item: "Hanging clothes", size: [1.2, 0.6, 1.9], frame: 10, goods: 70 },
    linen: { item: "Linen cabinet", size: [0.5, 0.35, 1.7], frame: 20, goods: 30 },
    // The rest of a living, dining and family area's furniture (frames are most of their mass).
    hutch: { item: "China hutch", size: [1.4, 0.45, 1.95], frame: 70, goods: 60 },
    loveseat: { item: "Loveseat", size: [1.5, 0.9, 0.85], frame: 40, goods: 0 },
    recliner: { item: "Recliner", size: [0.9, 1.0, 1.05], frame: 45, goods: 0 },
    endTable: { item: "End table", size: [0.55, 0.55, 0.6], frame: 10, goods: 5 },
    toyChest: { item: "Toy chest", size: [0.9, 0.45, 0.5], frame: 15, goods: 30 },
  },
  /** Storage per room type, in order (cycled while the room's goods last). */
  storageOf: {
    kitchen: ["pantry", "hutch"],
    living: ["bookcase", "media", "loveseat", "endTable", "endTable", "hutch", "recliner", "display", "desk", "toyChest", "sideboard", "shelf"],
    bedroom: ["chest", "shelf", "desk", "bookcase"],
    bath: ["linen"],
  },
  /** Each room's surveyed contents per floor area (kg/m², Issen 1980): the listed items plus
   *  small contents (boxes) up to it. The hallway holds none. */
  roomPa: { kitchen: 60, living: 35, bedroom: 38, bath: 25 },
  /** Per-house scatter of the small contents (uniform ±, –). */
  scatter: 0.15,
  /** Stored boxes (Spec 14 v1.4: the walk-in's shelves and the garage only): cardboard
   *  0.3–0.5 m, 5–20 kg (packed household goods ~200–300 kg/m³, 250 here), on a 0.5 m grid
   *  along the walls first, stacked up to `stackStored`. A box opens, and any storage piece
   *  spills its goods, on an impact harder than `openSpeed` (m/s): the goods go on as fines. */
  box: { side: [0.3, 0.46] as const, height: [0.3, 0.45] as const, mass: [5, 20] as const, density: 250, cell: 0.5, stack: 2, stackStored: 3, openSpeed: 5 },
  /** Clearance kept in front of every doorway, both sides (m), and from the walls (m). */
  doorClear: 0.9,
  gap: 0.02,
  colors: {
    cabinet: 0x8a6a48,
    counter: 0xcfc8bb,
    appliance: 0xeeeeea,
    wood: 0x7a5a3c,
    fabric: 0x6b7f99,
    mattress: 0xece6da,
    porcelain: 0xf4f4f2,
    box: 0xb08f62,
    metal: 0x9aa1a6,
  },
} as const;
