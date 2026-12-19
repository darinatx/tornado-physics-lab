/**
 * The suction vortices' condensation tubes and dust whirls for the storm volume (Spec 06 v1.22,
 * REND-20): from the sim's vortices and the condensation rule, the inputs the tornado's density
 * function draws them from. Pure, so a test can check the shader gets exactly the physics.
 */
import { MULTI_VORTEX } from "../../config/wind";
import { subvortexTubeRadius } from "../../core/wind/condensation";
import type { TornadoState } from "../../core/wind/types";

/** Heights per tube, as the funnel's radius profile: (j / (LEVELS − 1))·cloud base. */
export const TUBE_LEVELS = 24;
/** At most this many (Spec 01 v3.0). */
export const TUBE_MAX = MULTI_VORTEX.countMax;

export interface TubeInputs {
  /** How many vortices (0: none). */
  n: number;
  /** Per vortex: centre relative to the axis (e, n km, the storm frame), dust strength 0..1 and
   *  the dust whirl's top (km). */
  sub: Float32Array; // 4·TUBE_MAX
  /** Per vortex, per height: the tube's radius (km); 0 where it has none. */
  radius: Float32Array; // TUBE_MAX·TUBE_LEVELS
  /** r_c (km). */
  core: number;
}

export function emptyTubes(): TubeInputs {
  return { n: 0, sub: new Float32Array(4 * TUBE_MAX), radius: new Float32Array(TUBE_MAX * TUBE_LEVELS), core: 0 };
}

/**
 * Fill `out` for the tornado `s` (world frame) seen in a storm frame turned `heading` (rad) about
 * the vertical (three.js's rotation about +Y; storm (e, n) = (x′, −z′) / 1000). `parent` is the
 * state the funnel's deficit uses, `H` its condensation level and `cloudBase` the top of the
 * height profile (m); `on`: whether the funnel shows at all.
 */
export function tubeInputs(s: TornadoState, parent: TornadoState, H: number, cloudBase: number, heading: number, on: boolean, out: TubeInputs): TubeInputs {
  const sv = s.subvortices;
  out.sub.fill(0);
  out.radius.fill(0);
  out.n = 0;
  out.core = 0;
  if (!on || !sv || !(sv.weight > 0)) return out;
  out.n = sv.count;
  out.core = sv.coreRadius / 1000;
  const c = Math.cos(heading);
  const sn = Math.sin(heading);
  for (let i = 0; i < sv.count; i++) {
    const x = sv.x[i]!;
    const z = sv.z[i]!;
    out.sub[4 * i] = (x * c + z * sn) / 1000;
    out.sub[4 * i + 1] = -(-x * sn + z * c) / 1000;
    let bottom = Infinity;
    for (let j = 0; j < TUBE_LEVELS; j++) {
      const zj = (j / (TUBE_LEVELS - 1)) * cloudBase;
      // up to the condensation level: above it the cloud is the cloud
      const r = zj <= H ? subvortexTubeRadius(zj, s, i, H, parent) : 0;
      out.radius[i * TUBE_LEVELS + j] = r / 1000;
      if (r > 0) bottom = Math.min(bottom, zj);
    }
    // its dust whirl: as the main debris cloud's strength, for the wind on the vortex's outer edge
    // aloft (the parent on the ring plus the vortex), rising to meet its tube
    const v = s.vMax * (1 - MULTI_VORTEX.share * sv.weight * (1 - sv.strength[i]!));
    out.sub[4 * i + 2] = Math.min(1, Math.max(0, (v - 25) / 35));
    out.sub[4 * i + 3] = (Number.isFinite(bottom) ? Math.min(bottom + 30, 0.9 * cloudBase) : 4 * sv.coreRadius) / 1000;
  }
  return out;
}
