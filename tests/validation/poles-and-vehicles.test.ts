/** Spec 23 against published data: DI 24's wind speeds, and what surveys found of vehicles beside damaged houses. */
import { describe, expect, test } from "vitest";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import { BENCH_BUDGET } from "../../src/bench/bench";
import { POLES } from "../../src/config/poles";
import { MS_PER_MPH } from "../../src/config/units";
import { kmMedian } from "../../src/core/damage/steadyRamp";
import { createRng } from "../../src/core/math/rng";
import { makePole, poleLoad, stepPole } from "../../src/core/poles/load";
import { tunnelWind } from "../../src/core/wind/windField";
import { sharedSetup } from "../harness/sharedSetup";
import { streetPasses, townCosts } from "../harness/streetPass";

const DI24 = DAMAGE_INDICATORS[24].rows;

describe("validation — power poles against DI 24", () => {
  test("UTIL-03 (validation): in a rising wind across the line, the median pole reaches each DOD within ±10% of DI 24's expected speed", () => {
    const rng = createRng(3);
    // 3-s gusts at 10 m over open terrain, the scale's own basis.
    const shape = POLES.heights.map((y) => Math.abs(tunnelWind({ x: 0, y, z: 0 }, { u10: 1, dirDeg: 0, w: 0, deficit: 0 }, "open").x));
    const reached: number[][] = [[], [], [], []];
    for (let i = 0; i < 4000; i++) {
      const p = makePole({ id: i, line: 0, k: 0, x: 0, z: 0, cls: rng() < POLES.class4 ? 4 : 5 }, rng);
      const s = { dod: 0, lean: 0, leanDir: 0 };
      const at = [999, 999, 999, 999];
      for (let mph = 40; mph < 260 && s.dod < 4; mph += 0.5) {
        stepPole(p, s, poleLoad(p, shape.flatMap((k) => [0, k * mph * MS_PER_MPH]), (POLES.spacing[0] + POLES.spacing[1]) / 2, s.dod >= 2));
        for (let d = 0; d < 4; d++) if (s.dod > d && at[d] === 999) at[d] = mph;
      }
      at.forEach((v, d) => reached[d]!.push(v));
    }
    const median = reached.map((a) => a.sort((x, y) => x - y)[a.length / 2]!);
    console.log("UTIL-03: medians across the line (mph)", median, "expected", DI24.map((r) => r.expected));
    DI24.forEach((r, d) => expect(Math.abs(median[d]! / r.expected - 1), `DOD ${r.dod}: ${median[d]}`).toBeLessThan(0.1));
  });
});

describe("validation — streets in EF2–EF4 passes over the mixed town", () => {
  // (VEH-12: one of these took 229 to 318 s on a busy machine.)
  const passes = sharedSetup("five EF2–EF4 passes over the mixed town", 1800, async (stop) => {
    const R = await streetPasses(
      [
        { preset: "ef2-cone", x: 50, z: -600, radius: 330, seed: 1 },
        { preset: "ef3-strong", x: 50, z: -600, radius: 330, seed: 1 },
        { preset: "ef4-typical", x: 50, z: -600, radius: 330, seed: 1 },
        { preset: "ef3-strong", x: 1000, z: -300, radius: 300, seed: 2 },
        { preset: "ef4-typical", x: 1000, z: -300, radius: 300, seed: 2 },
      ],
      stop,
    );
    for (const r of R) console.log(r.pass.preset, r.pass.seed, JSON.stringify({ beside: r.beside, lofted: r.lofted, crossed: r.crossed, heavyMs: +r.heavyMs.toFixed(2), totalMs: +r.totalMs.toFixed(2), moving: r.moving, hanging: r.hanging, hits: r.hits, alarms: r.alarms, wallS: Math.round(r.wallS) }));
    return R;
  });

  test("UTIL-03 (validation): in town, with trees, debris and falling neighbors, each DOD's median wind is inside DI 24's bounds", { timeout: passes.timeout }, async () => {
    const R = await passes();
    const all = R.flatMap((r) => r.poles);
    const by: Record<string, number> = {};
    for (const p of all) if (p.by) by[p.by] = (by[p.by] ?? 0) + 1;
    const median = DI24.map((_, d) => kmMedian(all.map((p) => ({ t: p.at[d] || p.peak, observed: p.at[d]! > 0 }))));
    console.log("UTIL-03: medians in town (mph)", median.map((m) => +m.toFixed(1)), "poles", all.length, "broken by", by);
    DI24.forEach((r, d) => {
      expect(median[d], `DOD ${r.dod}`).toBeGreaterThanOrEqual(r.lower);
      expect(median[d], `DOD ${r.dod}`).toBeLessThanOrEqual(r.upper);
    });
  });

  test("VEH-03 (validation): the shares of vehicles moved and tipped beside houses match Schmidlin et al. (2002) within 10 points", { timeout: passes.timeout }, async () => {
    const R = await passes();
    // Percent moved over 1 m and tipped, beside houses rated F1–F2 and F3–F4: 291 vehicles, nine tornadoes.
    const off: string[] = [];
    for (const [efs, moved, tipped] of [[["1", "2"], 28, 4], [["3", "4"], 50, 18]] as const) {
      const sum = { n: 0, moved: 0, tipped: 0 };
      for (const r of R) for (const e of efs) for (const k of ["n", "moved", "tipped"] as const) sum[k] += r.beside[e]?.[k] ?? 0;
      const share = (k: "moved" | "tipped") => (100 * sum[k]) / sum.n;
      console.log(`VEH-03: EF${efs.join("–")}: ${sum.n} vehicles, ${share("moved").toFixed(0)}% moved (surveyed ${moved}%), ${share("tipped").toFixed(1)}% tipped (${tipped}%)`);
      expect(sum.n).toBeGreaterThan(100);
      for (const [k, v] of [["moved", moved], ["tipped", tipped]] as const) if (Math.abs(share(k) - v) > 10) off.push(`EF${efs.join("–")} ${k}: ${share(k).toFixed(0)}% against ${v}%`);
    }
    expect(off).toEqual([]);
  });

  test("SIM-18 (validation): the alarm finds no impossible speed, hit, overlap or hanging piece in any pass", { timeout: passes.timeout }, async () => {
    const R = await passes();
    expect(R.flatMap((r) => r.alarms.map((a) => `${r.pass.preset} ${r.pass.seed}: ${a}`))).toEqual([]);
    // (It had hits to look at.)
    for (const r of R) expect(r.hits, r.pass.preset).toBeGreaterThan(100);
  });

  test("VEH-04 (validation): no vehicle, pole or piece goes through a standing wall or roof", { timeout: passes.timeout }, async () => {
    const R = await passes();
    expect(R.map((r) => r.crossed)).toEqual(R.map(() => ({})));
  });
});

describe("validation — cost", () => {
  const costs = sharedSetup("the cost of an EF4 pass over each town", 1200, townCosts);

  test("VEH-05 (validation): heavy debris stays within Spec 18's budget in an EF4 pass over the mixed town", { timeout: costs.timeout }, async () => {
    const c = await costs();
    console.log("VEH-05: ms per step", c.mixed, "heavy budget", BENCH_BUDGET.heavy.ms);
    expect(c.mixed.heavy).toBeLessThanOrEqual(BENCH_BUDGET.heavy.ms);
  });

  test("BLDG-15 (validation): an EF4 pass over the mixed town costs at most 1.10 times the same pass over the houses-only town", { timeout: costs.timeout }, async () => {
    const c = await costs();
    console.log("BLDG-15: ms per step", c, "ratio", +(c.mixed.total / c.houses.total).toFixed(3));
    expect(c.mixed.total / c.houses.total).toBeLessThanOrEqual(1.1);
  });
});
