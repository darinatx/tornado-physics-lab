/**
 * How fast the wind at a fixed point can rise (Spec 15 §Cost): what stands (trees, poles, parked vehicles)
 * is looked at again only when the wind there could have reached its next threshold. The field's steepest
 * gradient (the core's edge; its inflow's too, Spec 01 v4.0) times the core's speed, with a factor 2 for the direction-dependent β, plus the
 * life cycle's change in V_max and R_max since the last step; the suction vortices' orbit (Spec 01 v3.1); and
 * the storm's wind moving past (Spec 11 v2.1).
 */
import { AIR_DENSITY } from "../../config/atmosphere";
import { MULTI_VORTEX } from "../../config/wind";
import { isField } from "../terrain/roughness";
import type { Terrain } from "../terrain/roughness";
import { vortexRateBound } from "./subvortex";
import type { TornadoState } from "./types";
import { carriedWeight, inflowPerSwirl, inflowSteepness, outerReach, slowInflowShare, tangentialProfile } from "./windField";

/** Spec 15 v1.9 / Spec 11 v2.1: how fast the storm's ground wind changes at a fixed point as the
 *  storm moves past it. The steepest slope is the RFD's edge: its Gaussian (e-folding 1.58 km
 *  across the track) at most 0.54 /km of the swing from the base to the HP surge (≤ ~40 m/s),
 *  0.022 m/s per m; 0.025 with a margin. The field moves with the storm, and the tornado's drift
 *  adds ≤ ~5 m/s. Scaled by the storm's weight at the point (1 − g). The grid's own changes come in
 *  steps at its rebuilds; what skips sees one late by at most its longest wait. */
const STORM_RATE = { grad: 0.025, drift: 5 } as const;

/** Beyond this many R_max the local slope is used: the overshoot's own slope, largest at 1.7 R_max, is then well inside the factor 2. */
const NEAR_EDGE = 1.5;
/** How much faster than now the wind may come to change while something waits (–): see `jumped`. */
export const SPARE_RATE = 1.25;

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
  /** Beyond the core's edge, per step: the vortex's own terms, to be scaled by its flow there. */
  private amp = 0;
  private dV = 0;
  private dR = 0;
  private everywhere = 0;
  /** The least rate since `jumped` was last true. */
  private lowest = Infinity;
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
    const S = Math.max(s.overshoot, 1);
    const grad = (2 * Math.hypot(S * s.vMax, inflowSteepness(s))) / Math.max(s.rMax, 1);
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
        2 * Math.hypot(S, inflowPerSwirl(s)) * Math.abs(s.vMax - L.vMax) +
        weightRate +
        this.floor * dt
      : Infinity;
    // beyond the core's edge both inflows go as 1/r (Spec 01 v4.0)
    this.amp = 2 * Math.hypot(S, s.inflowRatio + slowInflowShare(s));
    this.dV = L ? Math.abs(s.vMax - L.vMax) : 0;
    this.dR = L ? Math.abs(s.rMax - L.rMax) : 0;
    this.everywhere = weightRate + this.floor * dt;
    this.stormRate = s.storm && L ? STORM_RATE.grad * (speed + STORM_RATE.drift) * dt : 0;
    this.jumped = this.rate > this.lowest * SPARE_RATE;
    this.lowest = this.jumped ? this.rate : Math.min(this.lowest, this.rate);
    this.last = { vMax: s.vMax, rMax: s.rMax, time, field: fieldV, weight: m };
    return !!L && L.field === fieldV;
  }

  /** How near the axis can have come to (x, z) in `steps` steps, the core's growth taken off as well (m). */
  closest(x: number, z: number, steps: number): number {
    return Math.hypot(x - this.s.center.x, z - this.s.center.z) - (this.speed * this.dt + this.dR) * steps;
  }

  /** The most the outside pressure at (x, z) can change in each of the next `steps` steps (Pa; Spec 03 v2.18): dp/dr = ρ·v_t²/r where the
   *  core's edge can have come to by then, times the way it goes in a step, the life cycle's change in the deficit there now, and `floor` Pa/s
   *  to spare. Infinite where a suction vortex can come by. */
  pressureStep(x: number, z: number, deficit: number, steps: number, reach = 0): number {
    const { s } = this;
    if (this.orbitRateHere > 0 && Math.abs(Math.hypot(x - s.center.x, z - s.center.z) - this.bandR) - this.bandHalf - reach <= this.bandStep * steps) return Infinity;
    const r = Math.max(this.closest(x, z, steps) - reach, s.rMax);
    const v = tangentialProfile(r, s.vMax, s.rMax, s.alpha, outerReach(s));
    // (Both grow with V_max² and the core's size, compounded over the wait.)
    const grow = ((1 + (this.dV / Math.max(s.vMax, 1e-6)) * steps) * (1 + (this.dR / Math.max(s.rMax, 1e-6)) * steps)) ** 2;
    return ((AIR_DENSITY * v * v) / Math.max(r, 1)) * this.speed * this.dt * grow + (deficit * (grow - 1)) / steps + this.floor * this.dt;
  }

  /** The state changes `SPARE_RATE` times as fast as at some step since this was last true, or more: the tornado is growing, or its settings changed. Who
   *  looks at everything then, and divides its margins by `SPARE_RATE`, never waits too long (poles and vehicles don't: their waits are short). */
  jumped = false;

  /** Whether a wait can be given this step (not the first). */
  get known(): boolean {
    return Number.isFinite(this.rate);
  }

  /** The most the wind can rise in each step (m/s) where `wait` was last asked. */
  rise = 0;

  /** Steps the point (x, z) can wait before its wind could be `margin` m/s higher, 1 to `maxSkip`. `far`:
   *  it is beyond the damage range. `reach`: the point stands for all within this distance of it (m). */
  wait(x: number, z: number, margin: number, maxSkip: number, far = false, reach = 0): number {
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
        rateHere = this.amp * ((1 + s.alpha) * (vt / r) * speed * dt + (vt / Math.max(s.vMax, 1e-6)) * Math.abs(s.vMax - L!.vMax)) + this.floor * dt;
      }
      rateHere += stormRate * (1 - carriedWeight(r, s));
    }
    // Outside the core the swirl is flatter than at its edge (Spec 15 v1.21): |∇v| ≤ (1 + α)·v_t(r)/r, taken where the core's edge can have come to by
    // the end of the longest wait, with the same factor 2 and the overshoot
    const close = this.closest(x, z, maxSkip) - reach;
    if (!far && close > s.rMax * NEAR_EDGE) {
      const vt = tangentialProfile(close, s.vMax, s.rMax, s.alpha, outerReach(s));
      // (and the carried wind takes over from the vortex as its weight g = v_t/V_max falls)
      const carried = s.storm ? s.storm.grid.nearMax : speed;
      const here = this.amp * vt * (((1 + s.alpha) * (1 + carried / Math.max(s.vMax, 1)) * speed * dt) / close + this.dR / s.rMax + this.dV / Math.max(s.vMax, 1e-6)) + this.everywhere;
      rateHere = Math.min(rateHere, here + (stormRate > 0 ? stormRate * (1 - carriedWeight(close + 2 * (Math.hypot(x - cx, z - cz) - close), s)) : 0));
    }
    let kMax = maxSkip;
    if (orbitRateHere > 0) {
      const gap = Math.abs(Math.hypot(x - cx, z - cz) - this.bandR) - this.bandHalf - reach;
      if (gap <= 0) rateHere += orbitRateHere;
      else kMax = Math.min(kMax, Math.floor(gap / this.bandStep));
    }
    this.rise = rateHere;
    return Math.max(1, Math.min(Math.floor(margin / Math.max(rateHere, 1e-9)), kMax));
  }
}
