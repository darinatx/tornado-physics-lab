/** Spec 09 and Spec 14: what the detail zone's costliest street row costs. */
import { describe, expect, test } from "vitest";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { DETAIL } from "../../src/config/structure";
import { createLocalBackend } from "../../src/sim/detailBackend";
import { createSim } from "../../src/sim/loop";

const dt = SIM_DEFAULTS.dt;

/** STR-30's case: the default tornado through the detail zone around a spot on its path (the
 *  profile case: scripts/profile-detail.ts), averaged from the first connection failure over
 *  30 s. The costliest physics group's mean and max ms per detail step, with houses at `level`. */
function zoneCost(level: 1 | 2): { mean: number; max: number } {
  const was = DETAIL.level;
  (DETAIL as { level: 1 | 2 }).level = level;
  try {
    const groupMs: number[] = [];
    let firstFail = -1;
    const sim = createSim({}, 1, {}, (_s, b) => {
      const be = createLocalBackend(b, 1);
      const drain = be.drain.bind(be);
      be.drain = () => {
        const rs = drain();
        for (const r of rs) {
          if (firstFail < 0 && r.failures.length) firstFail = groupMs.length;
          groupMs.push(r.groupMs);
        }
        return rs;
      };
      return be;
    });
    sim.setDetailFocus({ x: -650, z: 1130 });
    const perStep = DETAIL.stepEvery * dt;
    for (let n = 0; n < 60 * 300 && (firstFail < 0 || groupMs.length < firstFail + 30 / perStep); n++) sim.advance(1 / 60);
    expect(firstFail).toBeGreaterThanOrEqual(0);
    const core = groupMs.slice(firstFail, firstFail + Math.round(30 / perStep));
    return { mean: core.reduce((a, b) => a + b, 0) / core.length, max: Math.max(...core) };
  } finally {
    (DETAIL as { level: 1 | 2 }).level = was;
  }
}

describe("Spec 09 — detail zone cost", () => {
  test("STR-30: over a core passage the costliest physics group averages under 16 ms per detail step", () => {
    const { mean, max } = zoneCost(DETAIL.level);
    console.log(`STR-30: costliest group ${mean.toFixed(1)} ms per detail step (max ${max.toFixed(0)}), level ${DETAIL.level}`);
    expect(mean).toBeLessThan(16);
  }, 900000);

  test("HSE-13: level 2's cost in the detail zone is measured and meets STR-30; the zone stays at level 1 (the user's choice)", () => {
    const one = zoneCost(1);
    const two = zoneCost(2);
    console.log(`HSE-13: costliest group ${one.mean.toFixed(1)} ms (level 1), ${two.mean.toFixed(1)} ms (level 2) per detail step; ×${(two.mean / one.mean).toFixed(2)}`);
    expect(two.mean).toBeLessThan(16);
    // Spec 14 decision 15: level 2's benchmark cost (+39% on the detail-zone core passage) wasn't
    // accepted; the zone runs at level 1 until the user says otherwise.
    expect(DETAIL.level).toBe(1);
  }, 1800000);
});
