/**
 * Wind-field constants (Spec 01). All values SI unless noted.
 */

export interface ParamDef {
  label: string;
  unit: string;
  default: number;
  min: number;
  max: number;
  step: number;
  source: string;
}

/** User-tunable wind parameters. Every entry gets a UI control (INST-01). */
export const WIND_PARAMS = {
  vPeak: {
    label: "Peak wind (V_peak)", unit: "m/s", default: 60, min: 15, max: 128, step: 1,
    source:
      "Aloft speed. With the near-ground overshoot and a typical forward speed, 94 m/s matches the " +
      "strongest tornado winds ever measured (~135 m/s / 302 mph, mobile radar, Bridge Creek–Moore " +
      "1999 and El Reno 2013). Settings above that are hypothetical, up to ~400 mph at 10 m.",
  },
  rMax: {
    label: "Core radius (R_max)", unit: "m", default: 150, min: 20, max: 800, step: 5,
    source: "Rope to wedge; radar-observed R_max typically 50–500 m",
  },
  alpha: {
    label: "Outer decay (α)", unit: "–", default: 0.6, min: 0.5, max: 1.0, step: 0.01,
    source: "1.0 = classic Rankine; radar-observed 0.5–0.8",
  },
  outerReach: {
    label: "Outer reach (n_o)", unit: "× R_max", default: 1.5, min: 1, max: 4, step: 0.05,
    source:
      "Where the r^(−α) decay turns to a free vortex (1/r), as a multiple of R_max (Spec 01 v1.11). " +
      "Calibrated, not measured: 1.5 puts the presets' EF0 path widths at the top of surveyed " +
      "maximum widths (EF5 ~1.6–2.7 km; record 4.2 km, El Reno 2013).",
  },
  inflowRatio: {
    label: "Inflow ratio (k_r)", unit: "–", default: 0.5, min: 0, max: 1, step: 0.01,
    source: "Inflow over swirl at the core's edge, at the ground; radar 0.2 (Russell 2012) to nearly 1 (LaGrange 2009)",
  },
  inflowLayer: {
    label: "Inflow depth (λ)", unit: "× R_max", default: 0.2, min: 0.05, max: 1, step: 0.01,
    source:
      "Depth of the shallow inflow layer (86% of its inflow is below it): simulations about 0.2 (Lewellen et al. 2000); radar " +
      "70 m at R_max 350–400 m (Rozel 2013, Cermak et al. 2013), 10–14 m at 50–70 m (Russell 2012, Kosiba & Wurman 2013)",
  },
  updraftMax: {
    label: "Core updraft (W_max)", unit: "m/s", default: 30, min: 0, max: 80, step: 1,
    source: "Its speed at the cloud base (Spec 01 v4.0); radar-observed updrafts 30–80 m/s",
  },
  overshoot: {
    label: "Near-ground overshoot (S_peak)", unit: "–", default: 1.3, min: 1.0, max: 1.6, step: 0.01,
    source: "Lab vortex simulators and LES find ~1.2–1.6",
  },
  zPeak: {
    label: "Peak-wind height (z_p)", unit: "m", default: 20, min: 5, max: 60, step: 1,
    source: "Doppler-on-Wheels observations: peak winds ~10–50 m AGL",
  },
  translationSpeed: {
    label: "Forward speed (|V_trans|)", unit: "m/s", default: 12, min: 0, max: 30, step: 0.5,
    source: "Typical tornado forward speeds 10–20 m/s",
  },
} as const satisfies Record<string, ParamDef>;

export type WindParamKey = keyof typeof WIND_PARAMS;

/**
 * Outer decay (Spec 01 v1.10): beyond r_o = outerReach·R_max (WIND_PARAMS.outerReach) the
 * swirl decays as r^(−exponent). Free vortex: the inflow conserves angular momentum (1/r).
 */
export const OUTER_DECAY = {
  /** α_o, free-vortex decay exponent beyond r_o (–). */
  exponent: 1,
} as const;

/** The swirl above its peak (Spec 01). */
export const SWIRL_PROFILE = {
  /** H_a: how the near-ground overshoot fades above z_p (m, e-folding); with it the profile agrees with ASCE 7-22's for tornadoes. */
  fade: 50,
} as const;

/** The mass flow through the core (Spec 01 v4.0). */
export const INFLOW = {
  /** D: how deep the slow inflow under the storm's updraft is, at most (m; the cloud base when lower), and so where the core
   *  updraft reaches W_max. Radar: 250 m near Rozel 2013 (Cermak et al. 2013), 0.6–1 km at Mulhall 1999 (Lee & Wurman). */
  updraftDepth: 500,
  /** V_w: the swirl below which the core updraft fades out with the vortex (m/s); half the weakest preset's. */
  updraftSwirl: 10,
  /** Beyond this many e-foldings of the layer (z / d) its inflow is left out (–): under 1e-5 of the ground's. */
  layerReach: 12,
  /** Beyond this many R_max the core's shapes are left out (–): e^(−x²) under 2e-9. */
  shapeReach: 4.5,
} as const;

/** Power-law exponent β by terrain roughness (standard wind-engineering values). */
export const TERRAIN_BETA = {
  open: 0.11,
  suburban: 0.22,
  urban: 0.33,
} as const;

/**
 * Numerical floor for z / z_p so speed stays nonzero at z = 0 (0.1 m with z_p = 20 m).
 * Was 0.05 (a 1 m floor), which held wind at ground level near 94% of the peak and made
 * resting debris far too mobile (Spec 01 v1.5).
 */
export const PROFILE_EPSILON = 0.005;

/**
 * One-cell → two-cell vortex structure (Spec 01 v1.2).
 * Thresholds are calibrated so, at the default W_max, EF0–2 tornadoes are one-celled, EF3
 * transitional and EF4–5 two-celled, matching mobile-radar observations of intense tornadoes.
 */
export const CELL_STRUCTURE = {
  /** Swirl ratio below which the vortex is fully one-celled. */
  swirlOneCell: 1.1,
  /** Swirl ratio above which the vortex is fully two-celled. */
  swirlTwoCell: 1.7,
  /** Central downdraft strength as a fraction of W_max (observed weaker than the updraft ring). */
  downdraftRatio: 0.5,
  /** Downdraft radius as a fraction of R_max. */
  downdraftRadius: 0.5,
} as const;

/**
 * The far-field (environmental) wind equals V_trans at and above this height and follows the
 * terrain power law below it (Spec 01 v1.4).
 */
export const ENV_REFERENCE_HEIGHT = 10;

/**
 * Environmental surface wind far from the tornado (m/s at 10 m, Spec 01 v1.8): at most this,
 * along the motion. Tornadic environments typically have 10 m winds of ~5–15 m/s, while storm
 * motion follows the 0–6 km mean wind (often 15–25 m/s); the vortex carries the full
 * translation only within its own circulation.
 */
export const ENV_SURFACE_WIND = 10;

/** Strongest tornado wind ever measured near the ground (m/s): ~302 mph, mobile radar. */
export const RECORD_WIND_MS = 135;

/** Height at which the EF rating is evaluated (m). Standard 10 m anemometer height. */
export const EF_REFERENCE_HEIGHT = 10;

/** Lifecycle durations (s). Gameplay-scaled; real lifetimes range from minutes to over an hour. */
export const LIFECYCLE_DEFAULTS = {
  tUp: 60,
  tMature: 180,
  tRope: 90,
} as const;

/**
 * Multi-vortex mode (Spec 01 v3.0): suction vortices orbiting inside a wide, high-swirl core.
 * Sources: vortex chambers (Ward 1972, Church et al. 1979), LES (Lewellen et al. 2000), mobile
 * radar (Wurman 2002, Wurman & Kosiba 2013). Not Fujita's cycloidal ground marks, whose cause is
 * disputed (Spec 01 v3.7).
 */
export const MULTI_VORTEX = {
  /** H_c: the depth in the width-aware swirl S_v = (V_max / W_max)·(R_max / 2H_c) (m): the calibration's (Spec 01 v4.0), not the
   *  inflow layer's own, which grows with the core. */
  swirlDepth: 50,
  /** S_m1 / S_m2: width-aware swirl S_v where suction vortices start / are fully developed (–).
   *  Calibrated against observed structure (WIND-28): EF0–EF2 presets single, EF3 borderline,
   *  the EF4 wedge and EF5 fully multi-vortex. */
  swirlStart: 1.8,
  swirlFull: 4.0,
  /** N = round(S_v,peak / this), clamped to [countMin, countMax] (–). */
  swirlPerVortex: 1.2,
  countMin: 2,
  countMax: 6,
  /** A: suction-vortex share of the peak (–); LES: a multi-vortex tornado's mean swirl is ~0.6–0.7
   *  of its local peak (Lewellen et al. 2000). Checked against mobile radar (2026-12-19): Mulhall
   *  1999, ±40–50 m/s vortex perturbations on a 70–80 m/s azimuthal mean, peaks 110–130 m/s, so
   *  0.31–0.45 of the peak; Spencer 1998, 20–30 m/s on 85–95 m/s, 0.16–0.29 (Wurman 2002); here
   *  0.21–0.35 over the vortices' lives. */
  share: 0.35,
  /** k_Ω: orbit rate / (V_max / R_max) (–); suction vortices orbit at about half the parent's
   *  tangential speed (Fujita 1981); Mulhall 1999's moved at 0.5–0.9 of the parent's mean
   *  (Wurman 2002); here Ω·r_v is 0.56–0.62 of the ring's mean. */
  orbitK: 0.5,
  /** c_r: core radius / R_max (–), clamped to [coreMin, coreMax] (m); observed cores are tens of
   *  metres (Wurman 2002). */
  coreK: 0.12,
  coreMin: 5,
  coreMax: 50,
  /** Taper: the vortex's term falls smoothly to 0 between taperStart and taperEnd core radii (–). */
  taperStart: 2,
  taperEnd: 4,
  /** ψ(r): the parent's swirl weakens on the ring, over this half-width / R_max (–). */
  ringWidth: 0.5,
  /** H_s: fade of the suction vortices above z_p (m); observed in the lowest few hundred metres. */
  fadeHeight: 200,
  /** a_i(t) = mean + amp·sin(…): each vortex's strength (–), in [0.5, 1]. */
  strengthMean: 0.75,
  strengthAmp: 0.25,
  /** T_i: each vortex's strength period, this range × the orbit period (–) (v3.1's steady vortices). */
  periodMin: 0.7,
  periodMax: 1.3,
  /** v3.3 lives (Spec 01): suction vortices form, circle for seconds to about a minute and decay
   *  while others form (Fujita 1981; Wurman 2002; Wurman & Kosiba 2013; LES: Lewellen et al. 2000,
   *  secondary vortices lasting about an orbit or less). Calibrated to those: at the EF4 preset's
   *  ~64 s orbit a life is 12–46 s, a slot's gap 2–23 s (~72 s, 14–52 s and 3–26 s at its earlier
   *  V_peak of 52 m/s).
   *  A slot's cycle, in orbits (–). */
  lifeCycleMin: 0.35,
  lifeCycleMax: 0.8,
  /** The share of its cycle a life is alive (–). */
  lifeAliveMin: 0.55,
  lifeAliveMax: 0.9,
  /** A life's peak strength a_k, up to 1 (–). */
  lifePeakMin: 0.6,
  /** The shares of a life it takes to rise and to decay (smoothstep each; –). */
  lifeRise: 0.35,
  lifeDecay: 0.45,
  /** Where in its slot's sector a life forms, as a share of the sector (–); two living vortices are
   *  then at least lifeSpacing = 1 − (max − min) of the even spacing apart. */
  lifePlaceMin: 0.15,
  lifePlaceMax: 0.85,
  lifeSpacing: 0.3,
} as const;

/**
 * Spec 01 v4.2 (WIND-41): the rope ending of the app's own runs. Over the first `narrowBy` of the rope-out the core narrows to `radius`·R_max; the strength holds for `holdTo` of it, then falls to 0 (all –).
 * Source: set by eye in the mock-up the user reviewed (decision 14).
 */
export const ROPE_ENDING = { radius: 0.16, narrowBy: 0.62, holdTo: 0.3 } as const;
