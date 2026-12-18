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
 */
export const STORM_LIFE = { formation: 0.22, occlusion: 0.62, end: 0.9 } as const;

/**
 * Spec 11 v2.0: the occlusion drift. During the rope-out the tornado moves rearward and to the
 * left relative to the storm at `speed` × the storm's speed (dimensionless), ramping in
 * (smoothstep) over the first `ramp` of the rope-out (fraction of T_rope), along the storm model's
 * occlusion direction `dirKm` (storm frame, km: only its direction is used). Source: Spec 11 v2.0
 * Decisions: 0.75 gives a late left turn of ~47° at ~85 % of the storm's speed, inside observed
 * occluding-tornado tracks (turning 20–90° left and slowing, e.g. Dowell & Bluestein 2002).
 */
export const STORM_OCCLUSION = { speed: 0.75, ramp: 0.2, dirKm: [-1.6, 0.9] as const };
