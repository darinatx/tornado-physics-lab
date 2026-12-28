/** Spec 13 — Structure lab: how fast an EF3 direct hit runs (LAB-11). */
import { expect, test } from "vitest";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { DETAIL } from "../../src/config/structure";
import { createLocalBackend } from "../../src/sim/detailBackend";
import type { DetailBackend } from "../../src/sim/detailBackend";
import { createLab } from "../../src/sim/lab";
import { ef3Hit, runPast, setup } from "../harness/labPass";

test("LAB-11: the costliest second of an EF3 direct hit runs at ≥ 0.5× real time with 4 lab houses and ≥ 0.25× with 12", async () => {
  // In the worker setup the detail engine runs beside the sim, so a second of sim takes as long
  // as the engine's costliest physics group needs for that second (the lab is one group).
  for (const [n, floor] of [[4, 0.5], [12, 0.25]] as const) {
    const perStep: { t: number; ms: number }[] = [];
    const make = (_s: number, b: Parameters<typeof createLocalBackend>[0]): DetailBackend => {
      const be = createLocalBackend(b, 1);
      const drain = be.drain.bind(be);
      be.drain = () => {
        const rs = drain();
        for (const x of rs) perStep.push({ t: x.n * DETAIL.stepEvery * SIM_DEFAULTS.dt, ms: x.groupMs });
        return rs;
      };
      return be;
    };
    const lab = await createLab(setup({ houses: n }), ef3Hit, { detail: make, passThrough: false });
    await runPast(lab, 1.5 * 170);
    const bySecond = new Map<number, number>();
    for (const p of perStep) bySecond.set(Math.floor(p.t), (bySecond.get(Math.floor(p.t)) ?? 0) + p.ms);
    const worst = Math.max(...bySecond.values());
    const speed = 1000 / worst;
    console.log(`LAB-11: ${n} houses, costliest second ${worst.toFixed(0)} ms of physics → ${speed.toFixed(2)}× real time`);
    expect(speed).toBeGreaterThanOrEqual(floor);
    lab.dispose();
  }
}, 1800000);
