/**
 * Trees (Spec 15): placement, allometry, wood, wind load and failure. SI units; each value with
 * its source.
 */

export type TreeKind = "hardwood" | "pine";

/** Where a tree stands (placement rule and the view's grouping). */
export type TreeSetting = "lot" | "street" | "belt" | "grove";

export const TREES = {
  // ---- Placement (Spec 15 §Placement) ----
  /** Front-yard trees per house lot, inclusive range (DBH ≥ 0.2 m; Nowak et al. 2012: ~27/ha of
   *  this size on Kansas residential land, ~2.7 on the default lot). */
  frontPerLot: [0, 2] as const,
  /** Back-yard trees per house lot, inclusive range (same source). */
  backPerLot: [1, 3] as const,
  /** Street-tree spacing along a street (m; Plains city codes set 12–18 m for large trees). */
  streetSpacing: 15,
  /** Share of street sides that have street trees (look choice). */
  streetShare: 0.5,
  /** Street trees stand this far inside the lot from the street edge (m; a parkway's width). */
  streetSetback: 2,
  /** Clearance from a house wall to the root plate's edge (m; Spec 15). */
  wallClear: 1.5,
  /** Clearance from a fence line, the condenser pad and the porch to the trunk (m; look). */
  partClear: 1.0,
  /** Trunk-to-trunk spacing between yard trees, in crown radii of the larger (look: crowns may
   *  touch, trunks don't crowd). */
  crownSpacing: 0.8,
  /** Open country (Spec 15): within Spec 17's grid margin of the town. Field edges follow the
   *  ground's field patchwork (src/render/ground.ts: 125 m fields, edges on multiples of 125 m). */
  fieldEdge: 125,
  /** Share of field edges with a shelterbelt (single row): one belt every ~600 m, the spacing
   *  of Plains quarter-section fields (400–800 m), so the open country reads farmland with
   *  windbreaks (Wieringa 1993: z₀ 0.1–0.25 m). The fields here are the texture's 125 m. */
  beltShare: 0.1,
  /** Tree spacing in a shelterbelt row (m; Great Plains shelterbelt practice, 6 m in-row). */
  beltSpacing: 6,
  /** In generated towns (Spec 24): how far a row stands beside the line between two fields, on its owner's side, and how far trees keep off a
   *  road's strip (m; look). */
  beltBeside: 4,
  beltOffRoad: 6,
  /** Farmstead groves per km² of open country (look choice). */
  grovePerKm2: 1,
  /** Trees in a grove, inclusive range, and their spacing range (m). */
  groveTrees: [20, 60] as const,
  groveSpacing: [6, 8] as const,
  /** Hardwood share: lots and streets (Plains urban inventories: 10–17% conifer, Nowak et al.
   *  2012), and shelterbelts (cedar and pine rows are common). */
  hardwoodShare: 0.85,
  beltHardwoodShare: 0.5,

  // ---- Size (Spec 15 §Size) ----
  /** DBH range (m), drawn uniform in basal area. */
  dbh: [0.2, 0.7] as const,
  /** Height and crown width (m) from DBH in cm: a·D^b (USDA Urban Tree Database, McPherson, van
   *  Doorn & Peper 2016, PSW-GTR-253, Midwest and Lower Midwest reference cities). */
  allometry: {
    hardwood: { h: [1.44, 0.605], cw: [0.876, 0.662] },
    pine: { h: [0.72, 0.816], cw: [0.494, 0.759] },
  } as const,
  /** Seeded scatter on height, ± fraction as the p10–p90 span (uniform). */
  heightScatter: 0.3,
  /** Crown length as a fraction of height (the crown base 0.22 H up). */
  crownLength: 0.78,
  /** Root plate radius (m) = a·(D·50)^b with D the trunk diameter (m): the structural root zone
   *  of AS 4970-2009 (Protection of trees on development sites). DBH used for D. */
  rootPlate: [0.64, 0.42] as const,

  // ---- Wood (USDA Wood Handbook 2021, FPL-GTR-282, green values) ----
  wood: {
    hardwood: { density: 950, mor: 55e6, e: 9.0e9 },
    pine: { density: 900, mor: 45e6, e: 8.5e9 },
  } as const,
  /** MOR scatter per tree: lognormal COV (Wood Handbook Table 5-6, clear wood). */
  morCov: 0.16,
  /** Stem volume = formFactor·π/4·DBH²·H (Aguaron & McPherson 2012). */
  formFactor: 0.5,
  /** Whole-tree wood (stem and branches) as a share of the DBH cylinder (UTD broadleaf volume
   *  equation 0.77–0.96, McHale et al. 2007 0.9–1.3; pines: stem 0.5 plus branches, estimate). */
  wholeTree: { hardwood: 0.9, pine: 0.6 } as const,

  // ---- Wind load (Spec 15 §Wind load) ----
  /** Crown centre of pressure height, fraction of H. */
  pressureHeight: 0.6,
  /** ForestGALES reconfiguration C_D = C·U^(−N) for 10 ≤ U ≤ U_max (m/s), constant outside
   *  (Gardiner et al. 2000; Hale et al. 2015; Mayhead 1973; Vollsinger et al. 2005). */
  drag: {
    hardwood: { c: 2.66, n: 0.85, uMax: 20 },
    pine: { c: 2.48, n: 0.63, uMax: 25 },
  } as const,
  /** Below this the crown's C_D is held (m/s). */
  dragUMin: 10,
  /** Stem drag coefficient on its projected area (circular cylinder, supercritical-ish). */
  stemCd: 1.0,
  /** Roughness (Spec 17 v1.2): the crown's drag as the bluff-body C_D the Macdonald model uses. */
  macdonaldCd: 1.2,
  /** Aerodynamic (volumetric) porosity of a leaf-on crown (–): its plan area counts as
   *  (1 − P3D) × the crown's circle in λp (Kent, Grimmond & Gatey 2017, J. Wind Eng. Ind.
   *  Aerodyn. 169, the Macdonald method with vegetation). P3D = P2D^0.38 (the optical-to-
   *  aerodynamic relation they use, exponent 0.36–0.40; Guan et al. 2003) with a leaf-on crown's
   *  optical porosity P2D 0.15–0.25 → 0.49–0.59. */
  porosity3d: 0.54,

  // ---- Cost (Spec 15 §Cost) ----
  /** A tree whose wind is below its next threshold waits until the wind could have risen to it
   *  at the field's steepest rate (the core's edge gradient times its speed, ×2, plus the life
   *  cycle's changes), at most this many damage steps (15: 0.5 s). */
  maxSkip: 15,
  /** Added to that rate (m/s², gust and rounding allowance). */
  rateFloor: 1,

  // ---- Failure (Spec 15 §Failure) ----
  /** Uprooting: M_crit = C_reg × stem mass (N·m/kg; Nicoll et al. 2006; Peltola et al. 1999;
   *  ForestGALES table: oak/beech 176–231, pines 98–165), seeded scatter (lognormal COV). */
  creg: { hardwood: 190, pine: 135 } as const,
  cregCov: 0.25,
  /** Knot factor on MOR for trunk snap. */
  knot: { hardwood: 1.0, pine: 0.85 } as const,
  /** DI 27/28 (WSEC 2006, Appendix A, original values), m/s: DOD 1 small limbs and DOD 2 large
   *  branches as lognormal fragilities (median and 5–95% bounds); DOD 5 expected wind. */
  dod1: { hardwood: [26.8, 21.5, 32.2], pine: [26.8, 21.5, 32.2] } as const,
  dod2: { hardwood: [33.1, 27.3, 39.3], pine: [33.5, 27.7, 39.3] } as const,
  dod5: { hardwood: 63.9, pine: 58.6 } as const,
  /** Crown area lost at DOD 1 and DOD 2 (fractions of the still-air area). */
  limbLoss: 0.15,
  branchLoss: 0.3,
} as const;

/**
 * Leaf stripping (Spec 15 v1.8, TREE-15). The share of a tree's leaves lost is a lognormal in its
 * peak crown wind, Φ(ln(U/U_L)/spread), in eighths. U_L is the tree's own median, drawn about
 * `median` with COV `medianCov`. Anchors (no curve is published for temperate trees): Hurricane
 * Hugo, damage from ~17 m/s gusts rising fastest to ~36 m/s (Francis & Gillespie 1993); leaves
 * torn off branches past ~30 m/s in a tunnel (Li et al. 2021); hardwoods by EF2 houses (50–60 m/s)
 * severely defoliated in Moore 2013 (Peterson & Godfrey). Population: 5% lost at ~22 m/s, half at
 * 35, 90% at ~50 (hardwood). Pines +20% (estimate: no data; needles hold more firmly).
 */
export const LEAVES = {
  /** Median of the tree medians (m/s, crown wind, 3-s gust). */
  median: { hardwood: 35, pine: 42 } as const,
  /** Tree-to-tree scatter of the median (lognormal COV). */
  medianCov: 0.12,
  /** Within one tree, the lognormal spread of its leaf loss in wind (σ of ln U). */
  spread: 0.25,
  /** Leaves are lost in steps of 1/levels (decision 25). */
  levels: 8,
  /** Leaf tracers per m² of crown area stripped (a 60 m² crown: 24 in all). Each stands for its
   *  share of the leaves; at a tier's cap (High 6,000) they are thinned, each standing for
   *  more. The lab's trees release ~3,000. */
  tracersPerM2: 0.4,
  /** Settling speed of a falling leaf (m/s): √(2·LMA·g/(ρ·C_D)), LMA 70 g/m² (deciduous leaves
   *  50–100, Poorter et al. 2009), C_D 1.2 (a flat plate broadside): ≈ 1 m/s. */
  fallSpeed: 1,
  /** Drawn size of a tracer (m): a cluster of leaves (each tracer stands for many). */
  size: 1.5,
} as const;

/**
 * Tree debris (Spec 15 v1.2 §Debris). Twigs: a leafy spray (estimate: a 0.8 m twig of 20 mm
 * with its leaves, 0.3 kg; Spec 04's rod family gives C_D·A 0.17 m² and a fall at ~5 m/s).
 * Branches: Spec 15's DOD 2 sizes, bare green wood.
 */
export const TREE_DEBRIS = {
  twig: { dims: [0.8, 0.3, 0.02] as const, mass: 0.3 },
  /** Branch diameter and length ranges (m), drawn uniform. */
  branchDia: [0.025, 0.075] as const,
  branchLen: [2, 4] as const,
  /** An uprooted tree's fall reaches a house when its lying stem or crown comes within this of
   *  the house's slab footprint (m): the view's topple stops at 82° and the plate's soil heaves. */
  reachMargin: 0.5,
} as const;
