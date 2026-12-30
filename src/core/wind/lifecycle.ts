/**
 * Tornado lifecycle (Spec 01): spin-up → mature → rope-out, with smoothstep ramps.
 */
import { ROPE_ENDING } from "../../config/wind";

export type Phase = "spin-up" | "mature" | "rope-out" | "dissipated";

export interface LifecycleParams {
  vPeak: number;
  rMax: number;
  tUp: number;
  tMature: number;
  tRope: number;
}

export interface LifecycleState {
  vMax: number;
  rMax: number;
  phase: Phase;
}

function smoothstep(u: number): number {
  const x = Math.min(Math.max(u, 0), 1);
  return x * x * (3 - 2 * x);
}

export function lifetime(p: LifecycleParams): number {
  return p.tUp + p.tMature + p.tRope;
}

/** Spec 01 v3.2 (WIND-12): the core's radius until rope-out: it forms at 0.35·R_max and
 *  broadens behind the strength, from 0.4·T_up to R_max at 1.5·T_up. */
function growingRadius(t: number, p: LifecycleParams): number {
  const w = p.tUp > 0 ? smoothstep((t / p.tUp - 0.4) / 1.1) : 1;
  return p.rMax * (0.35 + 0.65 * w);
}

/** `ropeEnding` (Spec 01 v4.2, WIND-41; the app's own runs): it narrows to a rope first and weakens after. */
export function lifecycle(t: number, p: LifecycleParams, ropeEnding = false): LifecycleState {
  const endUp = p.tUp;
  const endMature = endUp + p.tMature;
  const end = endMature + p.tRope;

  if (t < endUp) {
    const k = smoothstep(p.tUp > 0 ? t / p.tUp : 1);
    return { vMax: p.vPeak * k, rMax: growingRadius(t, p), phase: "spin-up" };
  }
  if (t < endMature) {
    return { vMax: p.vPeak, rMax: growingRadius(t, p), phase: "mature" };
  }
  if (t < end) {
    const r0 = growingRadius(endMature, p);
    if (ropeEnding) {
      const { radius, narrowBy, holdTo } = ROPE_ENDING;
      const u = (t - endMature) / p.tRope;
      return { vMax: p.vPeak * (1 - smoothstep((u - holdTo) / (1 - holdTo))), rMax: r0 + (radius * p.rMax - r0) * smoothstep(u / narrowBy), phase: "rope-out" };
    }
    const k = smoothstep(p.tRope > 0 ? (t - endMature) / p.tRope : 1);
    // Rope-out: weakens and narrows from its width then to 0.3·R_max.
    return { vMax: p.vPeak * (1 - k), rMax: r0 + (0.3 * p.rMax - r0) * k, phase: "rope-out" };
  }
  return { vMax: 0, rMax: p.rMax * (ropeEnding ? ROPE_ENDING.radius : 0.3), phase: "dissipated" };
}
