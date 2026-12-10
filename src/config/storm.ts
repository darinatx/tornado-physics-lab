/** Storm constants (Spec 11). Storm-frame quantities are in km and m/s (Spec 11 Decisions). */

/**
 * The low-level mesocyclone at the radar's lowest tilt (~0.6 km), fully developed, as a fraction
 * of the mesocyclone's rotation aloft (28 m/s at 2 km): ~14 m/s at 2 km (dimensionless).
 * Source: Spec 11 v1.4 Decisions (BL-036): set so the radar's couplet with no tornado reads Vrot
 * under 20 m/s at 50 km, the non-tornadic range of Thompson et al. 2017 (Wea. Forecasting 32), and
 * an EF4 over 30 m/s; low-level mesocyclones are observed weaker than the mesocyclone aloft.
 */
export const STORM_LOW_MESO = 0.5;
