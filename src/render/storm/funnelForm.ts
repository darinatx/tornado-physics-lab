/**
 * How the storm view's funnel forms (Spec 06 v1.68, REND-71 to REND-73): from the condensation rule's funnel
 * (../funnelAir.ts) to the one that is drawn, with its inner vortices' tubes and the debris cloud's top. Pure (no
 * three.js); drawing only: nothing here feeds the sim.
 */
import { FUNNEL_FORM as F, RENDER } from "../../config/render";
import { funnelBottom } from "../../core/wind/condensation";
import type { TornadoState } from "../../core/wind/types";
import { debrisTop, dustStrength, funnelAir, funnelFlare, stormFunnelProfile } from "../funnelAir";
import type { FunnelAir } from "../funnelAir";
import { emptyTubes, lowestTubeTip, TUBE_LEVELS, tubeInputs } from "./subvortexTubes";
import type { TubeInputs } from "./subvortexTubes";

const ease = (x: number): number => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};

/** How far the damp, rain-cooled air has reached the tornado, 0..1, `t` s into its life. */
export const dampness = (t: number): number => ease((t - F.dampFrom) / F.dampOver);
/** How unsettled the funnel still is, 1..0, `t` s into its life. */
export const unsettledAt = (t: number): number => 1 - ease((t - F.settleFrom) / F.settleOver);
/** How far the dying funnel is bent, 0..1. */
export const bendAt = (t: number, lifetime: number): number => ease((t - (lifetime - F.bendBefore)) / F.bendOver);
/** An LP storm: next to no rain-cooled air for its tornado (`inflow`: the preset's). */
export const isDry = (inflow: number): boolean => inflow < F.dryInflow;

/**
 * The dew-point spread (°C) of the air the drawn funnel condenses from: at first the storm's ordinary inflow, which
 * condenses at the wall cloud's base `H` (m), then the damp air of the setting `dpd` (at least `dryDpd` in an LP
 * storm); while it is unsettled it surges and slackens over 7 to 15 s (it doesn't flicker).
 */
export function inflowSpread(t: number, H: number, dpd: number, dry: boolean): number {
  const damp = dry ? Math.max(dpd, F.dryDpd) : dpd;
  const surge = 0.6 * Math.sin(t * 0.62 + 0.4) + 0.4 * Math.sin(t * 0.93 + 1.3) + 0.35 * Math.sin(t * 0.41 + 4);
  return Math.max(F.minDpd, damp + Math.max(H / RENDER.lclPerDpd - damp, 0) * (1 - dampness(t)) + F.surge * unsettledAt(t) * surge);
}

/** REND-28 (v1.68): how much wider the funnel's reach is at height z (m) than at the wall cloud's base `H`: it opens like a
 *  trumpet from `flare` m under it on up to the storm's base. The shader's `funWide` is this. */
export function flareWiden(z: number, H: number, base: number): number {
  const u = Math.min(1, Math.max(0, (z - H + F.flare) / Math.max(base - H + F.flare, F.flare)));
  return 1 + u * u;
}

/** REND-73: an LP storm's reach at height z (m) as a share of a Classic storm's. */
export const dryReach = (z: number, H: number): number => F.dryFoot + (F.dryTop - F.dryFoot) * Math.min(1, Math.max(0, z / H));

/** REND-71: the drawn funnel follows the rule's at the speed its cloud can form. */
export class FunnelGrowth {
  /** The tip's height (m). */
  tip = NaN;
  private at = NaN;
  private dt = 0;
  private readonly r = new Float32Array(48).fill(-1); // radius (m) at even heights from the ground to `top`
  private top = 1;
  private dustTop = NaN;
  private dustAt = NaN;

  /** On to `t` (s) with the rule's tip at `to` and the funnel's top at `top` (m). Returns the drawn tip. */
  advance(t: number, to: number, top: number): number {
    const dt = t - this.at;
    if (dt === 0 && !Number.isNaN(this.tip)) {
      this.dt = 0;
      return this.tip;
    }
    this.at = t;
    this.dt = dt > 0 && dt <= F.jump ? dt : 0;
    if (this.dt === 0 || Number.isNaN(this.tip)) {
      this.tip = to;
      this.r.fill(-1);
    } else this.tip = to < this.tip ? Math.max(to, this.tip - F.tipDown * dt) : Math.min(to, this.tip + F.tipUp * dt);
    this.top = top;
    this.tip = Math.min(this.tip, top);
    return this.tip;
  }

  /** The drawn radius (m) by height (m), on its way to the rule's `target`. Call once after each `advance`. */
  radius(target: (z: number) => number): (z: number) => number {
    const { r, top } = this;
    const n = r.length;
    if (this.dt > 0 || r[n - 1]! < 0)
      for (let k = 0; k < n; k++) {
        const z = (top * k) / (n - 1);
        const was = r[k]!;
        const to = Math.max(0, target(z));
        if (was < 0) r[k] = to;
        else if (z < this.tip) r[k] = Math.min(was, F.rope); // (not there yet: it will start as a rope)
        else if (to > was) r[k] = Math.min(to, Math.max(was, F.rope) + (F.thicken + F.thickenShare * was) * this.dt);
        else r[k] = Math.max(to, was - (F.thin + F.thinShare * was) * this.dt);
      }
    return (z) => {
      const f = Math.min(Math.max(z / top, 0), 1) * (n - 1);
      const k = Math.min(Math.floor(f), n - 2);
      return r[k]! + (r[k + 1]! - r[k]!) * (f - k);
    };
  }

  /** The debris cloud's drawn top (m) on its way to `to`: a low whirl first, that climbs as the wind grows. */
  dust(t: number, to: number): number {
    const dt = t - this.dustAt;
    this.dustAt = t;
    if (!(dt >= 0 && dt <= F.jump) || Number.isNaN(this.dustTop)) this.dustTop = to;
    else this.dustTop = to > this.dustTop ? Math.min(to, this.dustTop + F.dustRise * dt) : Math.max(to, this.dustTop - F.dustFall * dt);
    return this.dustTop;
  }
}

/** REND-72: the tubes kept inside the drawn funnel (`funnel`: its profile, km, at the tubes' levels), coming in with it while it is
 *  `unsettled`; none in a dry storm's. */
export function keepInside(tubes: TubeInputs, funnel: ArrayLike<number>, unsettled: number, dry: boolean): void {
  const grown = dry ? 0 : unsettled > 0 ? ease((0.55 - unsettled) / 0.45) : 1;
  for (let i = 0; i < tubes.n; i++) {
    const orbit = Math.hypot(tubes.sub[4 * i]!, tubes.sub[4 * i + 1]!);
    tubes.sub[4 * i + 2]! *= grown; // its dust whirl
    for (let j = 0; j < TUBE_LEVELS; j++) {
      const q = i * TUBE_LEVELS + j;
      const room = Math.max(0, F.tubeReach * funnel[j]! - orbit * tubes.scale[j]!);
      tubes.radius[q] = Math.min(tubes.radius[q]! * grown, room);
    }
  }
  if (dry) tubes.n = 0;
}

export interface FunnelInput {
  /** The drawn tornado, `time` s into its life. */
  tor: TornadoState;
  time: number;
  /** The storm's base, and the wall cloud's (m). */
  base: number;
  wallBase: number;
  /** How wide the wall cloud leaves room for the funnel (m). */
  room: number;
  /** The Display setting "Inflow humidity" (°C). */
  dpd: number;
  dry: boolean;
  /** The storm frame's turn (rad). */
  heading: number;
  /** Whether a tornado may show now. */
  show: boolean;
  /** The peak ground wind round its core (m/s, `groundWindPeak`). */
  groundWind: number;
  /** false: the funnel from the swirl aloft and the storm's base (console checks). */
  inflow?: boolean;
}

/** The storm view's tornado: what the shaders draw it from. */
export class StormFunnel {
  /** The funnel's radius (km) at REND-29's heights from `z0` to `z1` (m). */
  readonly profile = new Float32Array(TUBE_LEVELS);
  readonly tubes: TubeInputs = emptyTubes();
  z0 = 0;
  z1 = 1;
  /** The height (m) it runs on to inside the wall cloud. */
  top = 1;
  on = false;
  tip = 0;
  /** The narrowest and widest it is drawn (m). */
  narrow = 0;
  wide = 0;
  unsettled = 0;
  /** The debris cloud's top (m) and strength (0..1). */
  dustTop = 0;
  dust = 0;
  /** Where the inflow condenses (m). */
  lcl = 0;
  private readonly growth = new FunnelGrowth();
  private readonly tips: number[] = [];

  update(i: FunnelInput): this {
    const { tor, time, base, dry } = i;
    const R = Math.max(tor.rMax, 1);
    const inflow = i.inflow !== false;
    const H = inflow ? i.wallBase : base;
    const unsettled = (this.unsettled = unsettledAt(time));
    const air: FunnelAir = inflow ? funnelAir(tor, H, inflowSpread(time, H, i.dpd, dry)) : { parent: tor, level: H, lcl: H };
    this.lcl = air.lcl;
    const tip = (this.tip = this.growth.advance(time, funnelBottom(air.parent, H), H));
    const on = (this.on = i.show && tor.vMax > 1 && tip < H - 10);
    // REND-28: the wall cloud's reach (1.3 R, never past its edge); narrow while the funnel is new
    const cap = inflow ? Math.max(50, Math.min(1.3 * R, i.room)) * (F.neck + (1 - F.neck) * dampness(time)) : 2.2 * R;
    // REND-29: from the lowest tip, the funnel's or (once they come in) a tube's
    const tubeTip = on ? lowestTubeTip(tor, H, air.parent, this.tips) : Infinity;
    this.z1 = H;
    this.z0 = Math.min(tip, on && unsettled <= 0.55 && !dry ? tubeTip : Infinity, H - 1);
    this.top = base;
    const reach = (z: number): number => cap * flareWiden(z, H, base) * (dry ? dryReach(z, H) : 1);
    const radiusAt = this.growth.radius((z) => funnelFlare(z, air, reach(z)));
    stormFunnelProfile(this.profile, air, this.z0, H, cap, on, { tip, radiusAt });
    let narrow = 1e9;
    let wide = 0;
    for (const r of this.profile) {
      if (r > 0) narrow = Math.min(narrow, r * 1000);
      wide = Math.max(wide, r * 1000);
    }
    this.narrow = narrow;
    this.wide = (wide * flareWiden(base, H, base)) / flareWiden(H, H, base);
    // REND-20: the tubes by the funnel's own rule, then kept inside it
    tubeInputs(tor, air.parent, H, this.z0, H, i.heading, on, this.tubes, cap, on ? this.tips : undefined);
    keepInside(this.tubes, this.profile, unsettled, dry);
    // the debris cloud: a low whirl at first, before the wind lifts dust everywhere
    const w = F.whirl;
    this.dust = Math.max(dustStrength(i.groundWind), w.strength * ease((i.groundWind - w.from) / w.over));
    this.dustTop = this.growth.dust(time, debrisTop(R, on ? tip : base, base, this.dust) * (1 - F.dustLow * unsettled));
    return this;
  }
}
