/** How far the rain leans (Spec 11 v2.13, STORM-36). Pure (no three.js); drawing only. */
import { STORM_LOOK } from "../../config/render";
import { STORM_MOTION } from "../../core/storm";
import type { SurfaceGrid } from "../../core/storm/surfaceSample";

/** How far a curtain drifts sideways per km of height (km/km; east, north) in the ground wind (u, v) m/s of the storm frame: the wind relative to the
 *  storm over the drops' fall speed, easing to at most `rainLeanMax`. */
export function rainLean(u: number, v: number): [number, number] {
  const a = (u - STORM_MOTION[0]) / STORM_LOOK.rainFall;
  const b = (v - STORM_MOTION[1]) / STORM_LOOK.rainFall;
  const l = Math.hypot(a, b);
  const k = l > 1e-6 ? (STORM_LOOK.rainLeanMax * Math.tanh(l / STORM_LOOK.rainLeanMax)) / l : 1;
  return [a * k, b * k];
}

/** Fill `out` (pairs, east by east, then north) with the lean over `leanMap.size` km round the storm, from the sim's ground wind. */
export function fillLean(grid: Pick<SurfaceGrid, "n" | "d" | "x0" | "y0" | "u" | "v">, out: (k: number, e: number, n: number) => void): void {
  const { n, size } = STORM_LOOK.leanMap;
  const near = (x: number, x0: number): number => Math.min(grid.n - 1, Math.max(0, Math.round((x - x0) / grid.d)));
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = near(((i + 0.5) / n - 0.5) * size, grid.x0);
      const b = near(((j + 0.5) / n - 0.5) * size, grid.y0);
      const [e, no] = rainLean(grid.u[b * grid.n + a]!, grid.v[b * grid.n + a]!);
      out(j * n + i, e, no);
    }
}
