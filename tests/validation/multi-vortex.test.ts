/**
 * Phase 12 validation: the suction vortices' damage streaks (Spec 01 v3.0–v3.6, WIND-31). An EF5
 * preset pass over open farmland, its 10 m wind sampled on a line parallel to the track inside
 * the core; a few hundred seconds of sim time with no houses, so a validation test
 * (`npm run verify`).
 *
 * Reference: Fujita 1981 (J. Atmos. Sci. 38), suction vortices carry the strongest wind along
 * curving paths, so the peak wind along a line through the core rises and falls from one streak to
 * the next; a single vortex moving steadily gives the same peak all along it. (That they also lay
 * the cycloidal ground marks is Fujita's hypothesis, and disputed: Spec 01 v3.7.)
 */
import { describe, expect, test } from "vitest";
import { PRESETS } from "../../src/config/presets";
import { windAt } from "../../src/core/wind/windField";
import { createSim } from "../../src/sim/loop";

/** Peak 10 m wind (m/s) at points 5 m apart along x ∈ [−1000, 1000], `cross`·R_max right of an
 *  eastward track (z = cross·R_max), over the whole pass. */
function peaksAlong(multiVortex: boolean, cross: number): number[] {
  const pr = PRESETS.find((p) => p.id === "ef5-extreme")!;
  const params = { ...pr.params, tUp: 0, tMature: 900, tRope: 0, heading: 0, turnRate: 0 };
  const R = params.rMax!;
  const v = params.translationSpeed!;
  const x0 = -1000 - 2 * R;
  const sim = createSim({ buildings: false, multiVortex, cover: { base: "farmland", rects: [] }, start: { x: x0, z: 0 } }, 1, params);
  const xs: number[] = [];
  for (let x = -1000; x <= 1000; x += 5) xs.push(x);
  const peak = new Array<number>(xs.length).fill(0);
  const p = { x: 0, y: 10, z: 0 };
  while (sim.time < (2000 + 4 * R) / v) {
    sim.advance(1 / 120);
    const s = sim.snapshot.tornado;
    const T = sim.snapshot.terrain;
    p.z = s.center.z + cross * R;
    for (let i = 0; i < xs.length; i++) {
      if (Math.abs(xs[i]! - s.center.x) > 2 * R) continue;
      p.x = xs[i]!;
      const w = windAt(p, s, T);
      peak[i] = Math.max(peak[i]!, Math.hypot(w.x, w.z));
    }
  }
  sim.dispose();
  return peak;
}

/** How much the peak varies along the track: (max − min) / mean. */
const variation = (a: number[]) => (Math.max(...a) - Math.min(...a)) / (a.reduce((s, x) => s + x, 0) / a.length);

describe("Spec 01 v3.6 — damage streaks (validation)", () => {
  test("WIND-31: in an EF5 pass over open ground the peak 10 m wind inside the core varies along the track by over 15% with suction vortices, under 3% without", () => {
    // half R_max right of the track, inside the core (measured 2026-12-21: 30% with, 0.0% without;
    // 22–38% at 0.25–1 R_max either side)
    const on = peaksAlong(true, 0.5);
    const off = peaksAlong(false, 0.5);
    expect(Math.min(...on)).toBeGreaterThan(0);
    expect(variation(on)).toBeGreaterThan(0.15);
    expect(variation(off)).toBeLessThan(0.03);
  }, 300_000);
});
