/**
 * Spec 25 — farm buildings against published damage: the EF scale's barns and Canada's bins and silos, the bins of the August 2020 Iowa derecho, and EF4s across farmsteads.
 */
import { describe, expect, test } from "vitest";
import { BLOCK_TYPES } from "../../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import { blockRamp } from "../../src/core/blocks/passes";
import { blockMedians } from "../../src/sim/blockCalibration";
import { createRng } from "../../src/sim/rng";
import { farmLine, farmPasses } from "../harness/farmPass";
import { sharedSetup } from "../harness/sharedSetup";

describe("validation — farm buildings against the damage tables", () => {
  // (A commercial bin is a farm bin with stiffeners and larger bolts: no row of its own.)
  test.each(["barn", "machineShed", "farmBin", "towerSilo"] as const)("FARM-08: %s reaches each DOD at its table's wind", (type) => {
    // Seeds of its own: not the calibration's (100, 7).
    const m = blockMedians(type, 600, 2024, "standard", undefined, 2);
    const { rows } = DAMAGE_INDICATORS[BLOCK_TYPES[type].di];
    // (A bin has two rows; the third is a silo's.)
    const own = rows.filter((r) => type !== "farmBin" || r.dod < 3);
    console.log(`${type}: ${own.map((r) => `${m[r.dod]!.toFixed(0)}/${r.expected}`).join("  ")}`);
    for (const r of own) {
      const at = m[r.dod]!;
      // A barn's walls go with its roof, whatever they would hold: those rows as every building type's (BLDG-09), and the total loss, which comes
      // soon after, inside its bounds only, as a big box's.
      const near = r.dod > 5 ? 0.1 : 0.05;
      expect(at, `DOD ${r.dod}`).toBeGreaterThanOrEqual(r.dod === 8 ? r.lower : (1 - near) * r.expected);
      expect(at, `DOD ${r.dod}`).toBeLessThanOrEqual(r.dod === 8 ? r.upper : (1 + near) * r.expected);
    }
  }, 120_000);
});

/** Bins surveyed after the August 2020 derecho by county (Troulis et al. 2022), and the gusts reported there (mph; US National Weather Service). */
const SURVEY = [
  { county: "Dallas", bins: 75, gusts: [60, 75] },
  { county: "Story", bins: 108, gusts: [62, 80] },
  { county: "Hardin", bins: 42, gusts: [65, 80] },
  { county: "Tama", bins: 116, gusts: [70, 90] },
  { county: "Benton", bins: 210, gusts: [70, 126] },
  { county: "Linn", bins: 42, gusts: [74, 130] },
  { county: "Cedar", bins: 74, gusts: [60, 110] },
  { county: "four others", bins: 50, gusts: [60, 85] },
] as const;

describe("validation — the Iowa derecho's bins", () => {
  test("FARM-09: in gusts spread as in the surveyed counties, as many bins are lost as were: 27% of 717, within 10 points", () => {
    const rng = createRng(2020);
    let [n, lost, dented] = [0, 0, 0];
    for (const { bins, gusts } of SURVEY)
      for (let i = 0; i < 4 * bins; i++) {
        // Six in ten in the farm type's sizes, and in August nine in ten empty.
        const s = randomBlockSpec(rng() < 0.58 ? "farmBin" : "commercialBin", i, rng);
        if (rng() < 0.9) s.fill = 0;
        const parts = new Set<string>();
        blockRamp(createBlockBuilding(s), 2 * Math.PI * rng(), 30, gusts[0] + rng() * (gusts[1] - gusts[0]), (r) => parts.add(r.part));
        n++;
        // Lost: collapsed, or breached at the roof or the anchors.
        if (parts.has("roof") || parts.has("roll")) lost++;
        else if (parts.has("buckle")) dented++;
      }
    console.log(`FARM-09: ${((100 * lost) / n).toFixed(0)}% lost (surveyed 27), ${((100 * dented) / n).toFixed(0)}% with the wall caved in only (6% with minor damage)`);
    expect(Math.abs(lost / n - 0.27)).toBeLessThanOrEqual(0.1);
  });
});

describe("validation — an EF4 across farmsteads", () => {
  const passes = sharedSetup("three EF4 passes along the farmsteads of rural maps", 1200, (stop) =>
    farmPasses(
      ([[1, "ef4-typical"], [4, "ef4-wedge"], [7, "ef4-typical"]] as const).map(([n, preset]) => {
        const { near: _, ...line } = farmLine(`rural:${n}`, 2500);
        return { farms: `rural:${n}` as const, preset, reach: 2500, seed: n, ...line };
      }),
      stop,
    ),
  );

  test("FARM-10: over 20 farmsteads and more nothing impossible happens, and nothing goes through a farm building", { timeout: passes.timeout }, async () => {
    const R = await passes();
    let scraps = 0;
    for (const { typed: _, bins: __, examples, ...r } of R) {
      console.log(JSON.stringify(r));
      const where = `${r.pass.farms}, ${r.pass.preset}`;
      expect(r.alarms, where).toEqual([]);
      expect([r.missed, r.hanging], where).toEqual([0, 0]);
      // Light pieces along a wall: known, and counted (BL-147, BL-154).
      const light = Object.entries(r.crossed).filter(([kind]) => kind.startsWith("debris"));
      expect(Object.keys(r.crossed).length, `${where}: ${JSON.stringify(examples)}`).toBe(light.length);
      scraps += light.reduce((a, [, k]) => a + k, 0);
    }
    expect(R.reduce((a, r) => a + r.farms, 0)).toBeGreaterThanOrEqual(20);
    console.log(`FARM-10: ${scraps} light pieces through a wall`);
    expect(scraps).toBeLessThanOrEqual(R.length);
    // It was a storm: every type broke.
    for (const type of ["barn", "machineShed", "farmBin", "commercialBin", "towerSilo"]) expect(R.some((r) => r.typed.some((b) => b.type === type && b.dod > 0)), type).toBe(true);
  });

  test("FARM-06, FARM-07 (validation): loose bins fold and come to rest about as far off as surveyed ones, not kilometers on", { timeout: passes.timeout }, async () => {
    const bins = (await passes()).flatMap((r) => r.bins);
    const far = bins.map((b) => b.far).sort((a, b) => a - b);
    console.log(`FARM-06: ${far.length} loose bins, ${far.map((x) => x.toFixed(0)).join(" ")} m`);
    expect(far.length).toBeGreaterThan(12);
    // Surveyed: 37–457 m, the notable ones, in EF0 to EF2 winds.
    expect(far[Math.floor(far.length / 2)]!).toBeGreaterThan(37);
    expect(far[Math.floor(far.length / 2)]!).toBeLessThan(457);
    // (Right under an EF4 one may go farther; without the wear on the way one in three went on for 0.9 to 2 km.)
    expect(far.filter((x) => x > 1500)).toEqual([]);
    expect(far.filter((x) => x > 800).length).toBeLessThanOrEqual(0.1 * far.length);
    expect(bins.filter((b) => b.far > 200 && !b.folded)).toEqual([]);
  });
});
