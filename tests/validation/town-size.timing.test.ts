/** What a larger town costs (Spec 08, SIM-19). */
import { beforeAll, describe, expect, test } from "vitest";
import { CITY } from "../../src/sim/city";
import { createSim } from "../../src/sim/loop";
import { SimHost, SimMirror, type FromHost } from "../../src/sim/simMirror";
import { initRapier } from "../../src/sim/structureWorld";
import { newStepTiming } from "../../src/sim/types";
import { createWorld, type World } from "../../src/sim/world";
import { fourTowns } from "../harness/four-towns";

const WARMUP_S = 3;
const MEASURE_S = 4;
const SPEED = 15;
/** What the other three towns may add to a step, ms (Spec 08 v1.31; accepted by the user, 2026-12-28). */
const MAX_EXTRA_STEP_MS = 1;

/** The default tornado through the middle of the first town, the same path in both: ms per step and part. */
function cost(world: World): Record<string, number> {
  const timing = newStepTiming();
  const sim = createSim({ town: "mixed", world: () => world, start: { x: -SPEED * (WARMUP_S + MEASURE_S / 2), z: 0 }, stormWinds: true, multiVortex: true, lofting: true, timing }, 1, { heading: 0, translationSpeed: SPEED, tUp: 0, tMature: 600 });
  const host = new SimHost(sim);
  const mirror = new SimMirror(() => {}, sim.seed);
  mirror.receive(structuredClone(host.frame()) as FromHost);
  Object.assign(mirror, { townWorld: world });
  let steps = 0;
  let total = 0;
  let frame = 0;
  while (sim.time < WARMUP_S + MEASURE_S) {
    const on = sim.time >= WARMUP_S;
    if (!on) Object.assign(timing, newStepTiming());
    const n = sim.snapshot.step;
    const t0 = performance.now();
    sim.advance(1 / 60);
    const t1 = performance.now();
    mirror.receive(structuredClone(host.frame()) as FromHost);
    if (!on) continue;
    steps += sim.snapshot.step - n;
    total += t1 - t0;
    frame += performance.now() - t1;
  }
  // (The other towns only stand there: nothing in them is hurt.)
  const far = (o: { x: number; z: number }) => Math.max(o.x, o.z) > CITY.extent / 2 + 200;
  expect([...world.buildings, ...world.blocks].filter((b) => b.dod > 0 && far(b))).toEqual([]);
  sim.dispose();
  const per = (ms: number) => ms / steps;
  return { step: per(total), frame: per(frame), damage: per(timing.damage), debris: per(timing.debris), "heavy engine": per(timing.heavyEngine) };
}

describe("validation — cost by town size", () => {
  beforeAll(initRapier);

  test("SIM-19 (validation): a town of 4 times the area costs at most 1 ms more a step and 10% more a frame for the same tornado", { timeout: 600_000 }, () => {
    const least = (a: Record<string, number> | null, b: Record<string, number>) => (a ? Object.fromEntries(Object.keys(b).map((k) => [k, Math.min(a[k]!, b[k]!)])) : b);
    let one: Record<string, number> | null = null;
    let four: Record<string, number> | null = null;
    // In turns, the least of each: load lands on both alike.
    for (let r = 0; r < 2; r++) {
      one = least(one, cost(createWorld(1, true, undefined, undefined, undefined, undefined, "mixed")));
      four = least(four, cost(fourTowns()));
    }
    const text = Object.keys(one!).map((k) => `${k} ${one![k]!.toFixed(2)} → ${four![k]!.toFixed(2)}`);
    console.log("SIM-19: ms per step, one town → four:", text.join(", "));
    expect(four!.step! - one!.step!).toBeLessThanOrEqual(MAX_EXTRA_STEP_MS);
    expect(four!.frame! / one!.frame!).toBeLessThanOrEqual(1.1);
  });
});
