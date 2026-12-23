import { describe, expect, test } from "vitest";
import { DETAIL } from "../../src/config/structure";
import { runPassThrough } from "../harness/runPassthrough";

describe("validation — detail-zone pieces and the houses around them", () => {
  test("IMP-17 (validation): detail members hit other houses' walls, roofs and slabs instead of passing through", async () => {
    const r = await runPassThrough({ seconds: 12, detail: true });
    const s = r.monitor.summary(3);
    const members = Object.entries(s.pieces)
      .filter(([k]) => k.startsWith("member:") && !k.endsWith("below ground"))
      .reduce((a, [, n]) => a + n, 0);
    console.log(`IMP-17: ${members} detail members crossed another house or entered its slab`, s.pieces);
    expect(members).toBe(0);
    expect(r.alarms).toEqual([]); // SIM-18
  }, 300000);

  test("IMP-19 (validation): a long town pass: no debris or rubble goes through any house or into any slab", async () => {
    const r = await runPassThrough({ seconds: 20, cap: 3000 });
    const s = r.monitor.summary(3);
    const bad = Object.entries(s.pieces).filter(([k]) => !k.endsWith("below ground"));
    console.log("IMP-19:", s.pieces);
    expect(bad).toEqual([]);
    expect(r.alarms).toEqual([]); // SIM-18
  }, 300000);

  test("HSE-12 (validation): level 2 parts and contents in the detail zone hit other houses instead of passing through (IMP-17 at level 2; LAB-10 is level 2 already)", async () => {
    const level = DETAIL.level;
    (DETAIL as { level: 1 | 2 }).level = 2;
    try {
      const r = await runPassThrough({ seconds: 12, detail: true });
      const s = r.monitor.summary(3);
      const members = Object.entries(s.pieces)
        .filter(([k]) => k.startsWith("member:") && !k.endsWith("below ground"))
        .reduce((a, [, n]) => a + n, 0);
      console.log(`HSE-12: ${members} level 2 detail members crossed another house or entered its slab`, s.pieces);
      expect(members).toBe(0);
      expect(r.alarms).toEqual([]); // SIM-18
    } finally {
      (DETAIL as { level: 1 | 2 }).level = level;
    }
  }, 300000);
});
