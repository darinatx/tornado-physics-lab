/** The structure lab's EF3 direct hit (Spec 13), for the validation of what happens in it and of what it costs. */
import type { Lab, LabSetup, LabWind } from "../../src/sim/lab";

export const ef3Hit: LabWind = { kind: "pass", presetId: "ef3-strong", headingDeg: 0, offset: 0, lifecycle: "mature" };
export const setup = (p: Partial<LabSetup> = {}): LabSetup => ({ houses: 4, cls: "standard", surroundings: "neighborhood", seed: 3, donors: false, ...p });

/** Run until the tornado is `past` m beyond the block center (or the pass ends). */
export async function runPast(lab: Lab, past: number): Promise<void> {
  const s0 = lab.sim.snapshot.tornado;
  const v = Math.hypot(s0.velocity.x, s0.velocity.z);
  const toCenter = Math.hypot(s0.center.x, s0.center.z);
  const end = Math.min((toCenter + past) / v, lab.sim.snapshot.lifetime);
  let last = performance.now();
  while (lab.sim.time < end - 1e-9) {
    lab.advance(0.25);
    if (performance.now() - last > 1000) {
      await new Promise((r) => setImmediate(r));
      last = performance.now();
    }
  }
}
