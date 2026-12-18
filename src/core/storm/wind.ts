/**
 * Spec 11: the storm's low-level wind (m/s) at a storm-frame point (km): environment, cold pool,
 * mesocyclone, RFD surge, and the sim's tornado. Moved from the storm POC (model.ts) unchanged.
 */
import { tangentialProfile } from "../wind/windField";
import type { StormState } from "./structure";
import { STORM_LOW_MESO } from "../../config/storm";

export function wind(x: number, y: number, s: StormState): [number, number] {
  const [u, v] = windBase(x, y, s);
  const [ut, vt] = windTor(x, y, s);
  return [u + ut, v + vt];
}

/** The tornado's own swirl (m/s) at a storm-relative point (km): the sim tornado's modified-Rankine
 *  profile aloft (core radius, outer decay, live strength) when it is set, else a 0.2 km Rankine. */
export function windTor(x: number, y: number, s: StormState): [number, number] {
  const dx = x - s.torPos[0];
  const dy = y - s.torPos[1];
  const rt = Math.hypot(dx, dy) + 1e-6;
  let vtt: number;
  let sign = 1;
  if (s.tor) {
    vtt = tangentialProfile(rt * 1000, s.torV, s.tor.rMax, s.tor.alpha, s.tor.reach);
    sign = s.tor.rotation;
  } else {
    const Rt = 0.2;
    vtt = s.torV * (rt < Rt ? rt / Rt : Rt / rt);
  }
  return [(-dy / rt) * vtt * sign, (dx / rt) * vtt * sign];
}

/** The RFD surge's footprint (0..1) at a storm-frame point (km): behind the hook, south of the
 *  mesocyclone (~1.7 × 1.1 km). The radar's RFD (windBase) and the ground's (surface.ts) share it. */
export function rfdShape(x: number, y: number): number {
  return Math.exp(-(((x + 0.5) ** 2) / 6 + ((y + 2.2) ** 2) / 2.5));
}
/** The RFD surge's direction (storm frame, unnormalized): from the west-south-west. */
export const RFD_DIR: readonly [number, number] = [1, 0.2];

/** The storm's wind without the tornado (m/s): environment, mesocyclone, RFD, forward-flank outflow. */
export function windBase(x: number, y: number, s: StormState, cold?: (x: number, y: number) => [number, number, number]): [number, number] {
  // Environment at the lowest tilt's height (0.4-0.9 km at 35-70 km range): a tornado-day
  // low-level jet, ~15 m/s from about 185 deg (with the storm's motion, a storm-relative inflow of
  // ~14 m/s from the east-southeast).
  const envU = 1.5, envV = 15;
  // Rain-cooled outflow (the cold pool, `cold`, from the rain that cools it: radar.ts): inside
  // it the outflow replaces the environment's flow (it does not add to it).
  let u = envU, v = envV;
  if (cold) {
    const [cp, ou, ov] = cold(x, y);
    u = (1 - cp) * envU + cp * ou;
    v = (1 - cp) * envV + cp * ov;
  }
  // Mesocyclone: Rankine vortex, R = 2 km, cyclonic, slightly convergent. At this height (the radar's
  // lowest tilt) it turns at STORM_LOW_MESO of the rotation aloft when fully developed (Spec 11 v1.4).
  const r = Math.hypot(x, y) + 1e-6;
  const R = 2.0;
  const vt = s.mesoV * STORM_LOW_MESO * (s.lowMesoK ?? 1) * (r < R ? r / R : R / r);
  const vr = -4 * (r < R ? r / R : R / r);
  u += (-y / r) * vt + (x / r) * vr;
  v += (x / r) * vt + (y / r) * vr;
  // RFD surge wrapping around the south side of the meso (westerly behind the hook).
  const rfd = 14 * rfdShape(x, y) * (s.rfdWindK ?? 0.4 + 0.6 * s.wallGrow);
  u += rfd;
  v += rfd * 0.2;
  return [u, v];
}
