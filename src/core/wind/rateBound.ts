/**
 * How fast the wind at a fixed point can rise (Spec 15 §Cost): what stands (trees, poles, parked vehicles)
 * is looked at again only when the wind there could have reached its next threshold. The field's steepest
 * gradient (the core's edge) times the core's speed, with a factor 2 for the direction-dependent β, plus the
 * life cycle's change in V_max and R_max since the last step; the suction vortices' orbit (Spec 01 v3.1); and
 * the storm's wind moving past (Spec 11 v2.1).
 */
import { MULTI_VORTEX } from "../../config/wind";
import { isField } from "../terrain/roughness";
import type { Terrain } from "../terrain/roughness";
import { vortexRateBound } from "./subvortex";
import type { TornadoState } from "./types";
import { carriedWeight, outerReach, tangentialProfile } from "./windField";

/** Spec 15 v1.9 / Spec 11 v2.1: how fast the storm's ground wind changes at a fixed point as the
 *  storm moves past it. The steepest slope is the RFD's edge: its Gaussian (e-folding 1.58 km
 *  across the track) at most 0.54 /km of the swing from the base to the HP surge (≤ ~40 m/s),
 *  0.022 m/s per m; 0.025 with a margin. The field moves with the storm, and the tornado's drift
 *  adds ≤ ~5 m/s. Scaled by the storm's weight at the point (1 − g). The grid's own changes come in
 *  steps at its rebuilds; what skips sees one late by at most its longest wait. */
const STORM_RATE = { grad: 0.025, drift: 5 } as const;

export class WindRateBound {
  /** `floor`: added to the rate (m/s², gust and rounding allowance). */
  constructor(private readonly floor: number) {}
  /** The last step's state. */
  private last: {
    vMax: number;
    rMax: number;
    time: number;
    field: number;
    /** The suction vortices' weight m (Spec 01 v3.1; 0 without them). */
    weight: number;
  } | null = null;
  private s!: TornadoState;
  private L: WindRateBound["last"] = null;
  private dt = 0;
  private speed = 0;
  private rate = Infinity;
  private stormRate = 0;
  private orbitRateHere = 0;
  private bandR = 0;
  private bandHalf = 0;
  private bandStep = 0;

  /** One step's state, before its points. False: everything is to be looked at again (the first step, or a
   *  new roughness field, which may change β anywhere). */
  begin(s: TornadoState, terrain: Terrain, time: number): boolean {
    const fieldV = isField(terrain) ? terrain.version : -1;
    const L = (this.L = this.last);
    const dt = (this.dt = L ? Math.max(time - L.time, 1e-6) : 0);
    this.s = s;
    const grad =
      (2 * Math.hypot(Math.max(s.overshoot, 1), s.inflowRatio) * s.vMax) /
      Math.max(s.rMax, 1);
    const speed = (this.speed = Math.hypot(s.velocity.x, s.velocity.z));
    // Spec 01 v3.1: the suction vortices orbit through a point far faster than the core moves
    // past it; with them, their rate, and the change in their weight m (and the ring's weakening)
    const sv = s.subvortices;
    const m = sv ? sv.weight : 0;
    const hMax = 2 * Math.hypot(Math.max(s.overshoot, 1), s.inflowRatio);
    // their weight's change reaches everywhere on the ring's weakening; their orbit only the band
    // within 4·r_c of r_v, which moves at most `bandStep` a step (the core's speed, the life cycle's
    // ΔR_max: Δr_v + 4·Δr_c ≤ 1.5·ΔR_max): a point outside it waits no longer than the band takes
    // (v3.3: slots past the first two open as m rises, ×gateGain on the vortices' share)
    const gain = sv ? sv.gateGain : 1;
    const weightRate = L && (m > 0 || L.weight > 0) ? hMax * MULTI_VORTEX.share * gain * (Math.abs(m * s.vMax - L.weight * L.vMax) + s.vMax * Math.abs(m - L.weight)) : 0;
    this.orbitRateHere = L && sv && m > 0 ? hMax * s.vMax * vortexRateBound(sv, speed) * dt : 0;
    this.bandR = sv ? sv.orbitRadius : 0;
    this.bandHalf = sv ? MULTI_VORTEX.taperEnd * sv.coreRadius : 0;
    this.bandStep = speed * dt + 1.5 * (L ? Math.abs(s.rMax - L.rMax) : 0) + 1e-9;
    this.rate = L
      ? grad * (speed * dt + Math.abs(s.rMax - L.rMax)) +
        2 *
          Math.hypot(Math.max(s.overshoot, 1), s.inflowRatio) *
          Math.abs(s.vMax - L.vMax) +
        weightRate +
        this.floor * dt
      : Infinity;
    // the storm's wind moving past (per point: × its weight there, 1 − g)
    this.stormRate = s.storm && L ? STORM_RATE.grad * (speed + STORM_RATE.drift) * dt : 0;
    this.last = { vMax: s.vMax, rMax: s.rMax, time, field: fieldV, weight: m };
    return !!L && L.field === fieldV;
  }

  /** Whether a wait can be given this step (not the first). */
  get known(): boolean {
    return Number.isFinite(this.rate);
  }

  /** Steps the point (x, z) can wait before its wind could be `margin` m/s higher, 1 to `maxSkip`. `far`:
   *  it is beyond the damage range. */
  wait(x: number, z: number, margin: number, maxSkip: number, far = false): number {
    const { s, L, dt, speed, stormRate, orbitRateHere } = this;
    const cx = s.center.x;
    const cz = s.center.z;
    let rateHere = this.rate;
    if (stormRate > 0) {
      const r = Math.hypot(x - cx, z - cz);
      // beyond the damage range (the storm's hot zone, Spec 11 v2.1) the vortex's own wind changes
      // as its outer flow does: |∂v/∂r| ≤ (1 + α)·v_t(r)/r, at the core's speed, and with the
      // life cycle's change in V_max scaled by v_t(r)/V_max
      if (far) {
        const vt = tangentialProfile(r, s.vMax, s.rMax, s.alpha, outerReach(s));
        const amp = 2 * Math.hypot(Math.max(s.overshoot, 1), s.inflowRatio);
        rateHere = amp * ((1 + s.alpha) * (vt / r) * speed * dt + (vt / Math.max(s.vMax, 1e-6)) * Math.abs(s.vMax - L!.vMax)) + this.floor * dt;
      }
      rateHere += stormRate * (1 - carriedWeight(r, s));
    }
    let kMax = maxSkip;
    if (orbitRateHere > 0) {
      const gap = Math.abs(Math.hypot(x - cx, z - cz) - this.bandR) - this.bandHalf;
      if (gap <= 0) rateHere += orbitRateHere;
      else kMax = Math.min(kMax, Math.floor(gap / this.bandStep));
    }
    return Math.max(1, Math.min(Math.floor(margin / Math.max(rateHere, 1e-9)), kMax));
  }
}
