import { describe, expect, test } from "vitest";
import { ALIGNMENT_PATCHES, runPaired, summarize } from "../harness/alignment";
import type { Paired } from "../harness/alignment";

describe("Spec 14 slice D — town houses vs detailed level 2 houses", () => {
  test("HSE-10: in each wind band, median DOD within 1 and median wall and roof shares within 25 points", async () => {
    // The check's patches (houses out to 130 m as debris sources, the central 60 m compared),
    // at offsets that put houses in all three bands with the EF4 preset (Spec 14 decision 14).
    const rows: Paired[] = [];
    for (const offset of [0, 260, 420, 520, 620, 720, 820]) rows.push(...(await runPaired({ ...ALIGNMENT_PATCHES[0]!, offset }, { level: 2 })));
    const bands = summarize(rows);
    for (const b of bands)
      console.log(`HSE-10 ${b.label}: n=${b.n} DOD ${b.dod.join("|")} wall ${b.wall.map((v) => Math.round(v * 100)).join("|")}% roof ${b.roof.map((v) => Math.round(v * 100)).join("|")}%`);
    for (const b of bands) {
      expect(b.n, `${b.label}: houses`).toBeGreaterThanOrEqual(5);
      expect(Math.abs(b.dod[0] - b.dod[1]), `${b.label}: DOD`).toBeLessThanOrEqual(1);
      expect(Math.abs(b.wall[0] - b.wall[1]), `${b.label}: walls standing`).toBeLessThanOrEqual(0.25);
      expect(Math.abs(b.roof[0] - b.roof[1]), `${b.label}: roof on`).toBeLessThanOrEqual(0.25);
    }
  }, 3600000);
});
