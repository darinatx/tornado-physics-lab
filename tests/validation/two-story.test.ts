/**
 * Spec 22, two-story homes: the DOD medians of isolated passes against DI 2's speeds (BLDG-21),
 * the way DMG-04 checks one-story houses (scripts/calibrate-houses.ts two-story fits them).
 */
import { describe, expect, test } from "vitest";
import { DI2_DODS } from "../../src/config/buildings";
import { kmMedian } from "../../src/core/damage/steadyRamp";
import { townPassSamples } from "../../src/sim/calibrationTown";

describe("Spec 22 — two-story homes against DI 2", () => {
  test("BLDG-21: each DOD's median first reach is within 10% of DI 2's expected speed, and inside its bounds", () => {
    // Homes and tornadoes the fit didn't see.
    const { samples } = townPassSamples(1500, 2026, "standard", undefined, undefined, 2);
    const rows = DI2_DODS.map((r) => ({ ...r, got: kmMedian(samples[r.dod]!) }));
    console.log(rows.map((r) => `DOD ${r.dod}: ${r.got.toFixed(0)}/${r.expected} mph (${(r.got / r.expected).toFixed(2)})`).join("\n"));
    for (const r of rows) {
      expect(Math.abs(r.got / r.expected - 1), `DOD ${r.dod}: ${r.got.toFixed(0)} mph, expected ${r.expected}`).toBeLessThanOrEqual(0.1);
      expect(r.got).toBeGreaterThanOrEqual(r.lower);
      expect(r.got).toBeLessThanOrEqual(r.upper);
    }
    // Damage comes in the scale's order.
    for (let k = 1; k < rows.length; k++) expect(rows[k]!.got).toBeGreaterThanOrEqual(rows[k - 1]!.got);
  });
});
