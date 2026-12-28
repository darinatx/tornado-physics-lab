import type { Vec2 } from "../math/vec";

export type TerrainClass = "open" | "suburban" | "urban";

/**
 * Wind tunnel flow (Spec 12): a power-law boundary-layer wind, uniform in plan, with a vertical
 * wind ramping up from the ground and a uniform pressure deficit.
 */
export interface TunnelFlow {
  /** Mean wind at 10 m over the terrain (m/s). */
  readonly u10: number;
  /** Direction the wind blows toward (deg, 0 = +X, counter-clockwise from above). */
  readonly dirDeg: number;
  /** Vertical wind above the ramp height (m/s, + up). */
  readonly w: number;
  /** Pressure deficit (Pa). */
  readonly deficit: number;
}

/** Instantaneous tornado state: everything windAt needs (Spec 01). */
export interface TornadoState {
  /** Wind tunnel (Spec 12): when set, the wind and deficit are the tunnel's, not the vortex's. */
  readonly tunnel?: TunnelFlow;
  /** Spec 01 v3.0: the storm's 10 m wind (Spec 11 v2.0), the carried wind's far field when set. */
  readonly storm?: import("../storm/surfaceSample").StormSurface;
  /** Spec 01 v3.0: the suction vortices this step (absent, or weight 0: a single vortex). */
  readonly subvortices?: import("./subvortex").Subvortices;
  /** Ground position of the vortex axis (m). */
  readonly center: Vec2;
  /** Translation velocity (m/s). */
  readonly velocity: Vec2;
  /** Current peak tangential speed aloft, after the lifecycle (m/s). */
  readonly vMax: number;
  /** Current core radius, after the lifecycle (m). */
  readonly rMax: number;
  /** Outer decay exponent. */
  readonly alpha: number;
  /** n_o = r_o / R_max, where the decay turns to a free vortex (Spec 01 v1.11); default when absent. */
  readonly outerReach?: number;
  /** k_r: inflow over swirl at the core's edge, at the ground. */
  readonly inflowRatio: number;
  /** λ·R_max: the shallow inflow layer's depth now (m; Spec 01 v4.0). */
  readonly inflowDepth: number;
  /** W_max: core updraft at the height D and the cloud base (m/s). */
  readonly updraftMax: number;
  /** D: where the core updraft reaches W_max, and how deep the slow inflow that feeds it is (m; INFLOW.updraftDepth when absent). */
  readonly updraftDepth?: number;
  /** S_peak: near-ground overshoot factor. */
  readonly overshoot: number;
  /** z_p: height of peak winds (m). */
  readonly zPeak: number;
  /** 1 = cyclonic (counter-clockwise viewed from above). */
  readonly rotation: 1 | -1;
}
