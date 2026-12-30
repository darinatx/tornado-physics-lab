import { describe, expect, test } from "vitest";
import { BLOCK_TYPES, BUILDING_KIND_IDS, BUILDING_KINDS } from "../../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import { blockMedians } from "../../src/sim/blockCalibration";

describe("Spec 22 — building types against the EF scale", () => {
  // Seeds of its own: not the calibration's (100, 7). Few metal buildings reach their last rows,
  // so they take more passes.
  // (Barns, bins and silos are held to theirs by Spec 25's FARM-08.)
  const kinds = BUILDING_KIND_IDS.filter((k) => !BLOCK_TYPES[BUILDING_KINDS[k][0]].farm && !BLOCK_TYPES[BUILDING_KINDS[k][0]].round);
  test.each(kinds)("BLDG-09: %s reaches each DOD at the scale's wind", (type) => {
    const di = BLOCK_TYPES[BUILDING_KINDS[type][0]!].di;
    const m = blockMedians(type, type === "metalBuilding" ? 900 : 240, 2024, "standard", undefined, 2);
    const rows = DAMAGE_INDICATORS[di].rows;
    console.log(`${type}: ${rows.map((r) => `${m[r.dod]!.toFixed(0)}/${r.expected}`).join("  ")}`);
    for (const r of rows) {
      const at = m[r.dod]!;
      // The scale gives an apartment building's last row no speed ("at least" the row below's), and too few
      // passes reach it for a median: it only has to come after that row (Spec 22, Calibration).
      if (r.noSpeed) {
        expect(at, `DOD ${r.dod}`).toBeGreaterThan(m[r.dod - 1]!);
        continue;
      }
      expect(at, `DOD ${r.dod}`).toBeGreaterThanOrEqual(r.lower);
      expect(at, `DOD ${r.dod}`).toBeLessThanOrEqual(r.upper);
      // Inside the bounds only (Spec 22, Calibration): a big box's destruction follows its roof's loss
      // closely, and the first corner of a mall's roof takes its deck along; glass keeps its engineering
      // strength (debris breaks it first).
      if ((type === "bigBox" && r.dod === 7) || (type === "mall" && r.dod === 4) || r.glass) continue;
      expect(Math.abs(at / r.expected - 1), `DOD ${r.dod}: ${at.toFixed(0)} against ${r.expected}`).toBeLessThanOrEqual(0.1);
    }
  }, 120_000);
});
