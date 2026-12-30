/**
 * Terrain roughness and ground cover (Spec 17). Every value has its unit and source.
 */

/** Ground cover kinds (Spec 17, Spec 05 layout); from `rough` on those of generated towns' land (Spec 24), which has no plain farmland. In the order of the ground marks' codes. */
export const COVERS = ["farmland", "lawn", "pavement", "rough", "pasture", "hay", "wheat", "rows", "bare"] as const;
export type CoverKind = (typeof COVERS)[number];
/** What the wind does to each (Spec 19): crops lodge and snap, turf is pushed over, on soil nothing stands that would lie flat; all of them scour. */
export const MARKS_AS: Record<CoverKind, "crop" | "turf" | "soil" | "none"> = {
  farmland: "crop",
  lawn: "turf",
  pavement: "none",
  rough: "crop",
  pasture: "turf",
  hay: "crop",
  wheat: "crop",
  rows: "soil",
  bare: "soil",
};

export const TERRAIN = {
  /** Grid cell (m). Resolves a lot. */
  cell: 20,
  /** Side of the square window buildings are averaged over (m): one block (Spec 05: 200 m ×
   *  110 m); morphometric roughness maps use 100–500 m. A 100 m window read street crossings as
   *  near-open (z₀ 0.05 m among suburban 0.19 m). */
  window: 200,
  /** Grid margin beyond the buildings and cover (m): past the ~1 km fetch, so the edge is resolved. */
  margin: 1500,
  /** Roughness length of each ground cover (m). Wieringa (1993) roughness classes; the kinds of generated towns' land about a tenth of the plants' height (estimate),
   *  within WMO No. 8's classes (bare soil 0.005, open grass 0.03, low crops 0.10): grazed 0.2 m, uncut or before the first cut 0.4, wheat in ear 0.8, young rows 0.15. */
  z0Cover: { farmland: 0.03, lawn: 0.008, pavement: 0.001, rough: 0.04, pasture: 0.02, hay: 0.04, wheat: 0.08, rows: 0.015, bare: 0.005 } as Record<CoverKind, number>,
  /** Roughness length of a rubble- and debris-strewn lot (m): Wieringa's "rough open, scattered
   *  obstacles" class (0.03–0.1). */
  z0Rubble: 0.05,
  /** Rubble covering this fraction of the window counts as fully rubble-rough (–). */
  rubbleFullFraction: 0.1,
  /** Height of a fallen house's rubble (m), Spec 04 rubble. */
  rubbleHeight: 1.0,
  /** Macdonald, Griffiths & Hall (1998) constants for staggered arrays. */
  macdonald: { A: 4.43, betaM: 1.0, cd: 1.2, kappa: 0.4 },
  /** β(z₀) = β_ref + perDecade·log10(z₀ / z0Ref): through Spec 01's 0.11 / 0.22 / 0.33 at
   *  z₀ = 0.03 / 0.3 / 3 m (Davenport–Wieringa classes). */
  beta: { z0Ref: 0.3, ref: 0.22, perDecade: 0.11, min: 0.08, max: 0.4 },
  /** The z₀ each terrain class stands for (m), one decade apart. */
  classZ0: { open: 0.03, suburban: 0.3, urban: 3 },
  /** Class boundaries (m): geometric midpoints between the class z₀ values. */
  classBounds: { suburban: 0.1, urban: 1.0 },
  /** e-folding length of the upwind fetch weight (m): internal-boundary-layer growth
   *  (Elliott 1958, Wood 1982); ~95% adjusted after 3L = 750 m, near ASCE 7's 800 m fetch. */
  fetchLength: 250,
  /** Wind directions the fetch is precomputed for (22.5° sectors). */
  directions: 16,
  /** Sim time between roughness updates as buildings fail (s). */
  updateInterval: 2,
  /** Ground-cover blend at boundaries (m), drawing only. */
  coverBlend: 5,
} as const;

/** The mixed town's streets, curbs and driveways (Spec 05 v1.3). Lengths in m. */
export const STREETS = {
  /** Street center line to curb face: 26 ft between curb faces (Oklahoma City's local residential
   *  typical section; Enid OK's minimum for two-way residential streets). */
  half: 3.96,
  /** Corner radius at the curb face: 25 ft (West Sacramento's local residential standard; codes
   *  run 15–30 ft). */
  cornerRadius: 7.6,
  /** Curb width, outside the curb face: 6 in (look only). */
  curb: 0.15,
  /** Concrete gutter, inside the curb face: 18 in (look only). */
  gutter: 0.45,
  /** A driveway's width beyond its garage door on each side (look only). */
  driveMargin: 0.3,
  /** A driveway's widening on each side at the curb, and the length it takes (3 ft over 6 ft; look only). */
  flare: 0.9,
  flareLength: 1.8,
  /** A front walk's half-width: 4 ft wide in all (look only). */
  walkHalf: 0.6,
  /** A paved lot's entrances: half-width, and which of the block's 8 lots they face (look only). */
  entranceHalf: 4.5,
  entranceLots: [2, 5],
} as const;

/** Downtown's park (Spec 05 v1.7; m, look only): its loop walk's middle from the park's edge (the curbs), the paths'
 *  half-width, and the round walk in the middle, from and to. */
export const PARK_PATHS = { edge: 6, half: 1.2, ring: [4, 8] } as const;

/** Painted parking stalls on the mixed town's paved lots (Spec 05 v1.4). Lengths in m. */
export const PARKING = {
  /** A 90° stall: 9 × 18 ft (an option in Oklahoma City's zoning code; its basic stall is 8.5 × 18). */
  width: 2.743,
  length: 5.486,
  /** Two-way aisle beside them: 24 ft (Medford WI's code, for 9 × 18 ft stalls at 90°). */
  aisle: 7.315,
  /** Line width: 4 in (look only). */
  line: 0.1,
  /** Between a storefront and its drive lane: the covered walkway (look only). */
  walkway: 3,
  /** Kept between a lot's edge and a row along it (look only). */
  edge: 0.5,
  /** Yard kept clear in front of overhead doors before a second row is painted (estimate, look only). */
  truckYard: 22,
  /** Kept clear on each side of an entrance's way in, beyond its half-width (look only). */
  entranceClear: 1.5,
} as const;

/** Ground damage tracks (Spec 19). */
export const TRACK = {
  /** Cell and tile size (m); a tile is tile × tile cells. */
  cell: 2,
  tile: 32,
  /** Sim time between updates (s). The wind at a point changes over ~R_max / forward speed
   *  (tens of seconds), so peaks are still caught. */
  updateInterval: 0.5,
  /** A tile this far (m) beyond the storm's reach for this long (s) keeps only what the wind did to it (Spec 19 v1.10). Longer than any
   *  pass's interval (8 × 0.5 s), so that no cell's dose can tell. */
  awayBeyond: 200,
  awayAfter: 10,
  /** Wind is sampled on this lattice (m), aligned with the tiles, and interpolated to cells:
   *  smooth on the core's scale. */
  lattice: 8,
  /** Sample height (m): canopy and turf (lodging studies measure at 1–2 m). */
  sampleHeight: 2,
  /** Crop lodging onset (m/s at 2 m, 3-s gust): canopy failure is 16–30 m/s in sustained wind
   *  (Berry et al. 2021; Baker et al. 2014); the sim's winds are 3-s gusts, so lodging starts at the
   *  top of that range. Calibrated (TERR-19): EF0–1 lodge in patches, EF2 across the path. */
  cropLodge: 28,
  /** Crop stems snapped and shredded (m/s at 2 m): calibrated so EF3 (51–62 m/s at 2 m) snaps
   *  them and EF2 (41–50) only lodges them. */
  cropSnap: 48,
  /** Mowed lawn pushed over (m/s at 2 m). Decision: short, stiff turf low in the surface layer;
   *  no data; above crop lodging. */
  lawnFlatten: 35,
  /** Scour onset u_s (m/s at 2 m): where the wind starts to take soil and torn plants. Calibrated
   *  with the dose thresholds, suction vortices on (Spec 19 v1.6, TERR-19; scripts/calibrate-scour.ts):
   *  the highest onset at which no preset scours less for moving slower. */
  scourOnset: 40,
  /** Debris weight k_d (m²/kg) on the scour rate; set by TERR-19 calibration. */
  debrisWeight: 2,
  /** Dose thresholds (s of scour-rate time) for thinned, stripped, bare soil; TERR-19 calibration
   *  (v1.6): thinned lies past the EF2's largest dose (4.4) for the weakest soil; stripped and
   *  bare put the EF4 wedge's core at 61% and 17%. */
  dose: { thinned: 6, stripped: 16, bare: 50 },
  /** Roughness length of each state (m), Wieringa (1993) classes. */
  z0: { lodged: 0.01, snapped: 0.015, pushedOver: 0.006, thinned: 0.005, stripped: 0.002, bare: 0.001 },
  /** Patch-to-patch variation (±fraction, uniform per cell, seeded by position): plant
   *  strength scales the lodging and snapping thresholds, soil erodibility the dose thresholds.
   *  Real fields and lawns aren't uniform; it gives tracks their ragged, patchy edges. */
  variation: { plants: 0.2, soil: 0.2 },
  /** Slides slower than this (m/s) leave no streak (a piece creeping or settling). */
  streakSpeed: 2,
  /** Landings faster than this (m/s) gouge the ground. */
  gougeSpeed: 5,
  /** Debris below this height (m) counts toward the debris load. */
  debrisHeight: 3,
} as const;
