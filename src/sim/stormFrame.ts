/**
 * Spec 11: the storm frame's heading. The storm moves along the tornado's track as the tornado
 * starts, then keeps that orientation: a tornado's track can curve (often left late in life) while
 * the parent storm keeps going. Re-taken when the tornado restarts (the sim's clock goes back) or
 * its direction of travel is changed. Moved from the storm POC (simStorm.ts) unchanged.
 */
import { STORM_MOTION } from "../core/storm/structure";

/** Ground speed (m/s) above which the tornado's own motion gives the track. */
const MOVING = 0.5;

export class StormHeading {
  /** World → storm rotation about +Y (rad; three.js `makeRotationY`). */
  angle = 0;
  set = false;
  private lastT = 0;
  private dirParam: number | undefined;

  /** `vel`: the tornado's ground velocity (m/s, world x and z); `dirDeg`: the sim's direction-of-
   *  travel setting (deg); `time`: the sim's clock (s). Returns the heading. */
  update(vel: { x: number; z: number }, dirDeg: number, time: number): number {
    const sp = Math.hypot(vel.x, vel.z);
    // before the tornado moves (life cycle), the direction-of-travel setting gives the track
    const dRad = (dirDeg * Math.PI) / 180;
    const vx = sp > MOVING ? vel.x : Math.cos(dRad);
    const vz = sp > MOVING ? vel.z : -Math.sin(dRad);
    if (!this.set || time < this.lastT || dirDeg !== this.dirParam) {
      this.angle = -(Math.atan2(-STORM_MOTION[1], STORM_MOTION[0]) - Math.atan2(vz, vx));
      this.set = true;
      this.dirParam = dirDeg;
    }
    this.lastT = time;
    return this.angle;
  }
}

/**
 * Spec 11 v2.0: the storm frame's angle (world → storm rotation about +Y, rad; three.js
 * `makeRotationY`) for a storm moving at ground velocity `vel` (m/s, world x and z): its motion
 * points along the storm model's `STORM_MOTION`. The same rotation StormHeading takes (v1.x).
 */
export function stormFrameAngle(vel: { x: number; z: number }): number {
  return -(Math.atan2(-STORM_MOTION[1], STORM_MOTION[0]) - Math.atan2(vel.z, vel.x));
}

/** A world offset (m, x east, z south) in the storm frame at angle `a` (km, east and north), as the
 *  storm layer's world → storm matrix maps it (rotation about +Y, then (e, −n)). */
export function worldToStormKm(dx: number, dz: number, a: number): [number, number] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [(c * dx + s * dz) / 1000, -(-s * dx + c * dz) / 1000];
}
