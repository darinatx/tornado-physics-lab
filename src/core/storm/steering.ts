/**
 * Spec 11 v2.0: the storm steers the tornado. Pure functions of the tornado's life cycle (Spec 01)
 * and the storm's motion: the storm's `life` through the tornado stage, the occlusion drift and
 * the tornado's ground velocity. The sim integrates them on its fixed step (Spec 08, SIM-15).
 */
import { STORM_LIFE, STORM_OCCLUSION } from "../../config/storm";
import type { Vec2 } from "../math/vec";
import { STORM_MOTION } from "./structure";

export interface SteerTiming {
  tUp: number; // s
  tMature: number; // s
  tRope: number; // s
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smoothstep = (x: number): number => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};

/** The storm's `life` `s` seconds after its tornado has gone (STORM-32), in the mature storm and the full life cycle. */
export const lifeAfter = (s: number): number => STORM_LIFE.end + (STORM_LIFE.after - STORM_LIFE.end) * smoothstep(s / STORM_LIFE.afterS);

/** The storm's `life` at tornado time t (s): formation → occlusion onset over spin-up and mature,
 *  occlusion onset → end over the rope-out (STORM-22), and on from there after the tornado. */
export function stormLife(t: number, p: SteerTiming): number {
  const { formation: F, occlusion: O, end: E } = STORM_LIFE;
  const a = p.tUp + p.tMature;
  if (t >= a + p.tRope) return lifeAfter(t - a - p.tRope);
  if (t < a) return F + (O - F) * clamp01(t / a);
  return O + (E - O) * clamp01((t - a) / p.tRope);
}

/** The occlusion drift's ramp k(t), 0 → 1 over the first fifth of the rope-out (STORM-21), and back to 0 over as long once the
 *  tornado has gone (STORM-32): what is left of the old circulation stays where it is in the storm. */
export function occlusionK(t: number, p: SteerTiming): number {
  if (p.tRope <= 0) return 0;
  const a = p.tUp + p.tMature;
  const ramp = STORM_OCCLUSION.ramp * p.tRope;
  return smoothstep((t - a) / ramp) * (1 - smoothstep((t - a - p.tRope) / ramp));
}

/** The drift direction in the storm's motion frame: its components along the motion and to its left. */
export const DRIFT_LOCAL: { fwd: number; left: number } = (() => {
  const ml = Math.hypot(STORM_MOTION[0], STORM_MOTION[1]);
  const mx = STORM_MOTION[0] / ml;
  const my = STORM_MOTION[1] / ml;
  const [dx0, dy0] = STORM_OCCLUSION.dirKm;
  const dl = Math.hypot(dx0, dy0);
  const dx = dx0 / dl;
  const dy = dy0 / dl;
  return { fwd: dx * mx + dy * my, left: dx * -my + dy * mx };
})();

/** Unit drift direction in world (x east, z south) for a storm moving along unit `f`. Left of the
 *  motion (counter-clockwise seen from above) is (f.z, −f.x). */
export function driftDir(f: Vec2): Vec2 {
  return { x: DRIFT_LOCAL.fwd * f.x + DRIFT_LOCAL.left * f.z, z: DRIFT_LOCAL.fwd * f.z - DRIFT_LOCAL.left * f.x };
}

/** The tornado's storm-relative velocity (m/s) at time t: the occlusion drift (zero before the rope-out). */
export function driftVelocity(t: number, p: SteerTiming, f: Vec2, stormSpeed: number): Vec2 {
  const u = STORM_OCCLUSION.speed * stormSpeed * occlusionK(t, p);
  const d = driftDir(f);
  return { x: u * d.x, z: u * d.z };
}

/** The drift's whole displacement over a life (m), for centring the path: ∫k dt = (1 − ramp/2)·T_rope. */
export function driftTotal(p: SteerTiming, f: Vec2, stormSpeed: number): Vec2 {
  const s = STORM_OCCLUSION.speed * stormSpeed * (p.tRope > 0 ? (1 - STORM_OCCLUSION.ramp / 2) * p.tRope : 0);
  const d = driftDir(f);
  return { x: s * d.x, z: s * d.z };
}
