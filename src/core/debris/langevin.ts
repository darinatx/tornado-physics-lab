/**
 * Light debris's vertical turbulence (Spec 04 v3.4, DEB-48): one step of the Langevin model
 * (Thomson 1987) for a turbulent vertical velocity w′ of spread σ_w and Lagrangian time scale
 * T_L, solved exactly over the step as an Ornstein–Uhlenbeck process (Gillespie 1996): the new
 * velocity and the displacement are jointly Gaussian given the old velocity. The random-
 * displacement model's drift (dK/dz)·Δt is added weighted by φ = 1 − T_L(1 − a)/Δt, so where
 * T_L ≪ Δt the step is v3.2's `(dK/dz)·Δt + √(2K·Δt)·ξ` (K = σ_w²·T_L), and where T_L ≫ Δt a
 * smooth path at about σ_w.
 */

/** From velocity `w0` (m/s), spread `sigma` (m/s), time scale `TL` (s), dK/dz `dK` (m/s), step
 *  `dt` (s) and standard normals `xi1`, `xi2`: the displacement `dz` (m) and new velocity `w`. */
export function turbulentStep(w0: number, sigma: number, TL: number, dK: number, dt: number, xi1: number, xi2: number): { dz: number; w: number } {
  if (!(sigma > 0) || !(TL > 0)) return { dz: 0, w: 0 };
  const x = dt / TL;
  const a = Math.exp(-x);
  const b = -Math.expm1(-x); // 1 − a, exact for small x
  const s1 = Math.sqrt(b * (1 + a)); // √(1 − a²)
  const c = (sigma * TL * b * b) / s1;
  const d = Math.sqrt(Math.max(0, sigma * sigma * TL * TL * (2 * x - b * (3 - a)) - c * c));
  const phi = 1 - b / x;
  return { dz: TL * b * w0 + c * xi1 + d * xi2 + phi * dK * dt, w: a * w0 + sigma * s1 * xi1 };
}
