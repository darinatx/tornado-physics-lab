/**
 * Point measurement for the inspect probe (Spec 07, INST-04). Pure.
 */
import { AIR_DENSITY } from "../../config/atmosphere";
import type { Vec3 } from "../math/vec";
import { efRating, msToMph } from "./efScale";
import type { EFRating } from "./efScale";
import { pressureAt } from "./pressure";
import type { TerrainClass, TornadoState } from "./types";
import { carriedWind, envFactor, fetchDirection, windAt, windBeta } from "./windField";
import { KIND_NAMES, sampleSurface, surfaceKindAt } from "../storm/surfaceSample";
import { effZ0At, terrainClassOf, z0At } from "../terrain/roughness";
import type { Terrain } from "../terrain/roughness";

export interface ProbeReading {
  point: Vec3;
  /** Ground-relative horizontal speed (m/s). */
  speed: number;
  mph: number;
  ef: EFRating | null;
  /** Direction the wind blows FROM, degrees clockwise from north (meteorological). */
  fromDeg: number;
  /** Storm-relative swirl around the axis (m/s); positive = cyclonic. */
  tangential: number;
  /** Storm-relative radial flow (m/s); negative = inward. */
  radial: number;
  /** Vertical flow (m/s); positive = up. */
  vertical: number;
  /** Pressure drop below ambient (Pa). */
  pressureDeficit: number;
  /** Dynamic pressure ½ρV² from the full 3D ground-relative wind (Pa). */
  dynamicPressure: number;
  /** Distance from the vortex axis (m). */
  distance: number;
  inCore: boolean;
  side: "left" | "right" | "center";
  /** Local terrain (Spec 17): what stands here, the upwind-weighted value the wind feels, its
   *  class and the power-law exponent. */
  terrain: { z0: number; z0Eff: number; cls: TerrainClass; beta: number };
  /** Spec 07 INST-22: the storm's 10 m wind here (Spec 11 v2.0) and its kind; none without it. */
  storm?: { speed: number; fromDeg: number; kind: (typeof KIND_NAMES)[number] };
  /** Spec 07 INST-22: the tornado's suction vortices (Spec 01 v3.0), when it has them: how many
   *  and their orbit period (s). */
  subvortices?: { count: number; periodS: number };
}

export function probeAt(p: Vec3, s: TornadoState, terrain: Terrain): ProbeReading {
  const w = windAt(p, s, terrain);
  const speed = Math.hypot(w.x, w.z);
  const dx = p.x - s.center.x;
  const dz = p.z - s.center.z;
  const r = Math.hypot(dx, dz);

  // Storm-relative components in the cylindrical frame (the carried wind removed).
  const beta = windBeta(p, s, terrain);
  const e = envFactor(p.y, beta);
  const cw = carriedWind(r, p.x, p.z, s);
  const sx = w.x - e * cw.x;
  const sz = w.z - e * cw.z;
  let tangential = 0;
  let radial = 0;
  if (r > 1e-9) {
    const ux = dx / r;
    const uz = dz / r;
    radial = sx * ux + sz * uz;
    tangential = (sx * uz - sz * ux); // projection on the cyclonic unit (uz, −ux)
  }

  // North is −Z, east is +X. Bearing the wind blows toward, then flip to "from".
  const fromOf = (x: number, z: number) => ((((Math.atan2(x, -z) * 180) / Math.PI + 180) % 360) + 360) % 360;
  const fromDeg = fromOf(w.x, w.z);
  let storm: ProbeReading["storm"];
  if (s.storm && !s.tunnel) {
    const sw = sampleSurface(s.storm, p.x, p.z);
    storm = { speed: Math.hypot(sw.x, sw.z), fromDeg: fromOf(sw.x, sw.z), kind: KIND_NAMES[surfaceKindAt(s.storm, p.x, p.z)] };
  }

  // Side of the path: right = velocity × up = (−v.z, v.x) on the ground plane.
  const vmag = Math.hypot(s.velocity.x, s.velocity.z);
  let side: ProbeReading["side"] = "center";
  if (vmag > 1e-9 && r > 1e-6) {
    const rightDot = (dx * -s.velocity.z + dz * s.velocity.x) / vmag;
    side = Math.abs(rightDot) < 1e-6 ? "center" : rightDot > 0 ? "right" : "left";
  }

  return {
    point: { ...p },
    speed,
    mph: msToMph(speed),
    ef: efRating(speed),
    fromDeg,
    tangential,
    radial,
    vertical: w.y,
    pressureDeficit: pressureAt(p.x, p.z, s, Math.max(p.y, 0)),
    dynamicPressure: 0.5 * AIR_DENSITY * (w.x * w.x + w.y * w.y + w.z * w.z),
    distance: r,
    inCore: r < s.rMax,
    side,
    ...(storm ? { storm } : {}),
    ...(s.subvortices && s.subvortices.weight > 0 && !s.tunnel
      ? { subvortices: { count: s.subvortices.count, periodS: s.subvortices.omega > 0 ? (2 * Math.PI) / s.subvortices.omega : Infinity } }
      : {}),
    terrain: (() => {
      const dir = s.tunnel ? (-s.tunnel.dirDeg * Math.PI) / 180 : fetchDirection(p, s);
      const z0Eff = effZ0At(terrain, p.x, p.z, dir);
      return { z0: z0At(terrain, p.x, p.z), z0Eff, cls: terrainClassOf(z0Eff), beta };
    })(),
  };
}
