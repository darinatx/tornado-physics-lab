/** Storm constants (Spec 11). Storm-frame quantities are in km and m/s (Spec 11 Decisions). */

/**
 * The low-level mesocyclone at the radar's lowest tilt (~0.6 km), fully developed, as a fraction
 * of the mesocyclone's rotation aloft (28 m/s at 2 km): ~14 m/s at 2 km (dimensionless).
 * Source: Spec 11 v1.4 Decisions (BL-036): set so the radar's couplet with no tornado reads Vrot
 * under 20 m/s at 50 km, the non-tornadic range of Thompson et al. 2017 (Wea. Forecasting 32), and
 * an EF4 over 30 m/s; low-level mesocyclones are observed weaker than the mesocyclone aloft.
 */
export const STORM_LOW_MESO = 0.5;

/**
 * Spec 11 v2.0: the storm steers the tornado. The tornado stage of the storm's `life` (the value
 * every storm feature reads) at formation, at the start of the rope-out (the occlusion's onset)
 * and at the end of the rope-out. Source: the storm model's own stages (structure.ts: the funnel
 * descends from 0.2, occlusion runs 0.62 → 0.9); Spec 11 v2.0 ties them to the tornado's life.
 * v2.12: after the tornado it goes on to `after` within `afterS` seconds (the full life cycle's own values, from the POC).
 */
export const STORM_LIFE = { formation: 0.22, occlusion: 0.62, end: 0.9, after: 0.97, afterS: 600 } as const;

/**
 * Spec 11 v2.0: the occlusion drift. During the rope-out the tornado moves rearward and to the
 * left relative to the storm at `speed` × the storm's speed (dimensionless), ramping in
 * (smoothstep) over the first `ramp` of the rope-out (fraction of T_rope), along the storm model's
 * occlusion direction `dirKm` (storm frame, km: only its direction is used). Source: Spec 11 v2.0
 * Decisions: 0.75 gives a late left turn of ~47° at ~85 % of the storm's speed, inside observed
 * occluding-tornado tracks (turning 20–90° left and slowing, e.g. Dowell & Bluestein 2002).
 */
export const STORM_OCCLUSION = { speed: 0.75, ramp: 0.2, dirKm: [-1.6, 0.9] as const };

/**
 * Spec 11 v2.0: the storm's wind at the ground (10 m, 3-s gust, ground-relative, m/s).
 * - inflow: the warm sector's surface wind, `inflow` m/s blowing `inflowLeftDeg` left of the
 *   storm's motion (backed south-easterly flow, typically 5–12 m/s in tornado environments).
 * - forward-flank outflow: `ffdOut` m/s outward from the heavier rain plus `ffdDrift` m/s toward
 *   the mesocyclone (weaker than aloft, 9 and 4 m/s, Spec 11's cold pool; FFD outflow is weaker
 *   than the RFD's).
 * - RFD surge: peak `rfdGust` m/s (Classic; × the preset's `rfdK`) at full development. Mesonet
 *   probes in RFDs measure 3-s gusts of 25–40 m/s (Marquis et al. 2008; Lee et al. 2012) and
 *   surveys rate RFD damage EF0–EF1, rarely EF2.
 * - grid: storm-relative, `size` km square round the mesocyclone at `d` km (the 12 km map reaches
 *   ~17 km from a mesocyclone on it), rebuilt every `rebuildS` s of sim time; the cold pool on its
 *   own `coldD` km grid `coldSize` km square (3 km smoothing margin).
 */
export const STORM_SURFACE = {
  inflow: 10,
  inflowLeftDeg: 80,
  ffdOut: 8,
  ffdDrift: 3,
  rfdGust: 30,
  size: 36,
  d: 0.25,
  coldSize: 44,
  coldD: 0.4,
  rebuildS: 1,
  /** v2.1: the cold pool (the rain's shape, which changes over minutes) is rebuilt every
   *  `coldRebuildS` s; the wind grid (the RFD's development) every `rebuildS`. */
  coldRebuildS: 5,
  /** v2.1, the hot zone: the lowest wind that damages anything modelled (m/s): leaves start to
   *  tear at ~17 m/s (Spec 15, Francis & Gillespie 1993); houses' DOD 1 at ~24 m/s. */
  hot: 17,
  /** v2.2: a gust front's half-width (km): the cold air's and the surge's transition across it,
   *  1 km in all, as the radar's gust-front shift (STORM-10; mesonet transects find 0.1–2 km), and
   *  resolved by the 250 m grid (STORM-25). */
  front: 0.5,
  /** v2.2: the RFD surge's place along its gust front (km): its peak `rfdAlong` down the front
   *  from the mesocyclone and `rfdBehind` behind it, e-folding over `rfdAlongL` along it and
   *  `rfdBehindL` across it (strongest near the hook's tip, just behind the leading edge:
   *  Markowski 2002; Lee et al. 2012). */
  rfdAlong: 1.5,
  rfdBehind: 0.6,
  rfdAlongL: 2.5,
  rfdBehindL: 1.2,
} as const;

/**
 * Spec 11 v2.3: the storm's winds aloft, which carry lofted debris (Spec 04 v3.0). SI.
 * - `hodograph`: the environment wind [height m, east, north m/s] in the storm frame's axes,
 *   ground-relative, at the Classic storm's motion (STORM_MOTION, 13.4 m/s), linear between keys
 *   and held beyond them: the low-level jet at 1 km (the radar's), a typical veering supercell
 *   hodograph, the anvil-level wind along the shear (28 m/s) from 10 km (the anvil's). Scaled
 *   with the storm's speed, whose motion is this wind's mean.
 * - Mesocyclone: Rankine, `mesoR` radius, `mesoV` × the life cycle's spin, from `mesoBottom` to
 *   `mesoTop` (supercell mesocyclones: 2–10 km wide, 20–30 m/s, 1–8 km deep; Markowski &
 *   Richardson 2010, ch. 8).
 * - Updraft: `updraftW` peak × the life cycle's updraft (supercell updrafts are observed at
 *   30–60 m/s), `updraftR` radius × the preset's tower scale, sin(π z / `tropopause`) from the
 *   ground (10–20 m/s at 1–2 km, as dual-Doppler analyses of tornadic supercells find).
 * - `coreFade`: the tornado's core updraft and column above the cloud base fade over it (e-folding).
 * - `rho0`, `scaleHeight`: ρ(z) = rho0 · exp(−z / scaleHeight) (the standard atmosphere's ~8.5 km).
 */
export const STORM_ALOFT = {
  hodograph: [[1000, 1.5, 15], [3000, 10, 10], [6000, 18, 8], [10000, 26, 11.7]] as readonly (readonly [number, number, number])[],
  mesoR: 2000,
  mesoV: 28,
  mesoBottom: 1000,
  mesoTop: 8000,
  updraftW: 40,
  updraftR: 3000,
  tropopause: 12000,
  coreFade: 2000,
  rho0: 1.2,
  scaleHeight: 8500,
} as const;
