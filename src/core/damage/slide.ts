/**
 * A house off its foundation (Spec 03, DOD 5; Spec 04 v3.9): it slides `SLIDE.distance` downwind in
 * `SLIDE.time`, half speeding up and half slowing down, a step at a time. Its slab stays.
 */
import { SLIDE } from "../../config/buildings";
import type { Vec2, Vec3 } from "../math/vec";
import type { Building } from "./types";

export interface HouseSlide {
  /** Where it ends up (m, from where it stood). */
  x: number;
  z: number;
  /** Steps before it starts (the sim's house waits for the engine's results), and steps done. */
  wait: number;
  steps: number;
}

/** The slide of a house whose anchorage failed in this wind. */
export function newSlide(wind: Vec3): HouseSlide {
  const h = Math.hypot(wind.x, wind.z) || 1;
  return { x: (SLIDE.distance * wind.x) / h, z: (SLIDE.distance * wind.z) / h, wait: 0, steps: 0 };
}

/** How far it has slid after `steps` steps of `dt` s (m). */
export function slideAt(s: HouseSlide, steps: number, dt: number): Vec2 {
  const u = Math.min((steps * dt) / SLIDE.time, 1);
  const f = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
  return { x: s.x * f, z: s.z * f };
}

/** How far ahead of the sim's house the heavy engine's is (m), `lag` steps ahead in the slide. */
export function slideLead(b: Building, lag: number, dt: number): Vec2 {
  const s = b.slide;
  if (!s) return { x: 0, z: 0 };
  const at = slideAt(s, s.steps + lag - s.wait, dt);
  return { x: at.x - (b.shift?.x ?? 0), z: at.z - (b.shift?.z ?? 0) };
}

/** Steps a slide takes. */
export const slideSteps = (dt: number): number => Math.ceil(SLIDE.time / dt - 1e-9);

/** Move a sliding house one step on (`shift`, and `moving`: how far this step). Returns false once it
 *  has stopped. */
export function stepSlide(b: Building, dt: number): boolean {
  const s = b.slide;
  if (!s || s.steps >= slideSteps(dt)) {
    b.moving = null;
    return false;
  }
  if (s.wait > 0) {
    s.wait--;
    return true;
  }
  const was = b.shift ?? { x: 0, z: 0 };
  b.shift = slideAt(s, ++s.steps, dt);
  b.moving = { x: b.shift.x - was.x, z: b.shift.z - was.z, dt };
  return true;
}

/** This house with another shift: a copy that shares its parts. */
export const shifted = (b: Building, shift: Vec2): Building => Object.assign(Object.create(Object.getPrototypeOf(b) as object) as Building, b, { shift });
