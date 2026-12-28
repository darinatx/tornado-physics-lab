/**
 * Wood distribution poles and their wires (Spec 23): sizes, strength, loads and failure. SI units; each
 * value with its source, "estimate" and "calibrated" where there is none.
 */

/** ANSI O5.1 classes on town lines. */
export type PoleClass = 4 | 5;

export const POLES = {
  // ---- Placement ----
  /** Distance between poles along a line (m), and what the search for places steps by. */
  spacing: [40, 45] as const,
  step: 0.5,
  /** From the street's middle (m): in the grass 1 m behind the curb. */
  fromMiddle: 5,
  /** Every other east–west street has a line. */
  everyStreet: 2,
  /** Kept between a pole and pavement, a trunk's side and a wall (m; look). */
  paveClear: 0.4,
  trunkClear: 1.5,
  wallClear: 1,
  /** Along a street that bends: how far the wires may leave the poles' row in the middle of a span, and the shortest span (m). */
  bow: 2,
  shortest: 18,
  /** A guy at a bend or an end: from this height, its foot this far out (m), and the least bend that has one (rad); its diameter (3/8 in
   *  strand; look). Where a street is in its way, one with its foot at `steep`; else a
   *  brace pole on the other side, its foot this far in. */
  guy: { y: 8.4, out: 4.5, steep: 2.4, from: 0.06, d: 0.0095, brace: 3.2 },
  /** Fewest poles in a line. */
  least: 3,

  // ---- The pole ----
  /** 40 ft southern pine set 1.8 m deep: length above ground (m). */
  height: 10.4,
  length: 12.2,
  /** Share of lines of class 4, the rest 5 (17% and 46% of 694,314 poles: Mohammadi Darestani & Shafieezadeh). */
  class4: 0.27,
  /** Circumference at the groundline: its class's least and the next class's (m), and at the top (ANSI O5.1). */
  girth: { 4: { ground: [0.851, 0.914], top: 0.533 }, 5: { ground: [0.787, 0.851], top: 0.483 } } as const satisfies Record<PoleClass, unknown>,
  /** Treated southern pine (kg/m³; estimate: a 40 ft class 5 pole is sold at about 1,100 lb). */
  density: 800,
  /** Bending strength: 5% value 1.1·0.91·3.482e7·C^−0.320 Pa (Wolfe et al. 2001); mean 1.319 of it, lognormal,
   *  COV 0.169 (ANSI O5.1-2008). */
  strength: { a: 1.1 * 0.91 * 3.482e7, b: -0.32, mean: 1.319, cov: 0.169 },
  /** Decay by age t (years): with probability 0.00013·t^1.846 it has lost 0.014418·t − 0.10683 (Li et al. 2005). */
  decay: { p: [0.00013, 1.846], loss: [0.014418, 0.10683] } as const,
  /** Ages are uniform up to this (years; estimate). */
  oldest: 50,

  // ---- The arm and the wires ----
  /** Cross-arm: length, depth, and height above ground (m); its mass with insulators (kg; estimate). */
  arm: { length: 2.4, depth: 0.11, y: 9.9, mass: 40 },
  /** Heights and offsets across the line (m), diameters (m), and breaking strength (N). `arm`: it is tied there. */
  wires: [
    { id: "a", y: 10.0, off: -1.1, d: 0.0174, breaks: 38_600, arm: true },
    { id: "b", y: 10.6, off: 0, d: 0.0174, breaks: 38_600, arm: false },
    { id: "c", y: 10.0, off: 1.1, d: 0.0174, breaks: 38_600, arm: true },
    { id: "neutral", y: 8.6, off: 0.14, d: 0.0143, breaks: 37_100, arm: false },
    { id: "tv", y: 7.2, off: 0.14, d: 0.025, breaks: Infinity, arm: false },
    { id: "phone", y: 6.9, off: -0.14, d: 0.038, breaks: Infinity, arm: false },
  ],
  /** Where a conductor hangs once its arm has broken (m): on the neutral. */
  dropped: 8.8,
  /** Sag over span (estimate: 0.7 m in 42.5 m). */
  sag: 0.0165,

  // ---- Load ----
  /** Drag: a rough round pole, h/D ≥ 25 (ASCE 7-16); a wire (ASCE 74). */
  poleCd: 0.9,
  wireCd: 1,
  /** Heights the wind is sampled at (m), and the length of pole each is the middle of. */
  heights: [1.6, 4.5, 6.8, 8.6, 9.9] as const,
  lengths: [3.25, 2.5, 2.05, 1.6, 1] as const,

  // ---- DOD 1–3 (DI 24): median capacities, calibrated to the scale's expected speeds; COV 0.2 ----
  /** Wind force of one conductor that takes it off its insulator (N). */
  tie: 617,
  /** Wind force of the arm's two conductors that breaks it at its bolt (N). */
  crossArm: 1860,
  /** Groundline moment at which the soil gives way (N·m). */
  soil: 78_700,
  cov: 0.2,
  /** Lean (rad) as the moment passes the soil's capacity by this share of it, and most (rad). */
  leanPer: 0.35 / 0.3,
  leanMost: (20 * Math.PI) / 180,

  // ---- Rows ----
  /** s a broken pole hangs on its wires: what its fall takes. */
  hang: 1.5,
  /** A heavy piece that flies into a wire: how far the wire gives (m), and the most it pushes back with before it
   *  parts (N). In the middle of a 42.5 m span with a sag of 0.7 m the slack alone gives 0.8 m; at 38.6 kN an ACSR
   *  conductor (E·A 12 MN) is 0.32% longer, which makes it 1.9 m, where it pushes back with 4·T·1.9/42.5. */
  give: 1.9,
  stops: 6900,
  /** s: how long a pole takes to sway once with its wires on (a tapered pine cantilever by itself about 1 s,
   *  E 12 GPa; the wires' 200 kg at its top double it). A push much shorter than that bends it less: by 4·t/T,
   *  a half-sine push's response. */
  sway: 2,
  /** Wires stand between these heights (m) for what flies into them. */
  band: [6.5, 10.6] as const,
  /** Look again at least every this many damage steps; m/s² added to the wind's rate (rounding, gusts). */
  maxSkip: 30,
  rateFloor: 1,
} as const;

/** Weathered wood, look only. */
export const POLE_COLORS = { pole: 0x6f5a44, arm: 0x7d6a52, insulator: 0x8f979c, wire: 0x2a2c2e } as const;
