import { describe, expect, test } from "vitest";
import { DETAIL } from "../../src/config/structure";
import { DETAIL_SPOTS, detailSpots } from "../harness/detailSpot";
import type { SpotName } from "../harness/detailSpot";
import { runPassThrough } from "../harness/runPassthrough";
import { known } from "../harness/sanity";

describe("validation — detail-zone pieces and the houses around them", () => {
  test("IMP-17 (validation): detail members hit other houses' walls, roofs and slabs instead of passing through", async () => {
    const r = await runPassThrough({ seconds: 12, detail: true });
    const s = r.monitor.summary(3);
    const members = Object.entries(s.pieces)
      .filter(([k]) => k.startsWith("member:") && !k.endsWith("below ground"))
      .reduce((a, [, n]) => a + n, 0);
    console.log(`IMP-17: ${members} detail members crossed another house or entered its slab`, s.pieces);
    console.log("IMP-17, known:", r.alarms.filter(known));
    expect(members).toBe(0);
    expect(r.alarms.filter((a) => !known(a))).toEqual([]); // SIM-18
  }, 300000);

  test("IMP-17, IMP-31, SIM-18 (validation): nothing goes through a building or into a slab, and nothing impossible happens, in 30 s of an EF4 over each of three detail spots, in both towns", async () => {
    const R = await detailSpots((Object.keys(DETAIL_SPOTS) as SpotName[]).flatMap((spot) => (["mixed", "houses"] as const).map((town) => ({ spot, town }))));
    const off: string[] = [];
    for (const r of R) {
      const name = `${r.run.spot}, ${r.run.town} town`;
      const alarms = r.alarms.filter((a) => !known(a));
      console.log(`IMP-17 ${name}: ${r.houses} houses, ${r.trees} trees handed in, ${r.checked.toLocaleString()} positions, ${r.members.toLocaleString()} detail bodies, ${r.wallS.toFixed(0)} s, digest ${r.digest}`, JSON.stringify({ crossed: r.crossed, under: r.under, sunk: r.sunk, alarms, known: r.alarms.filter(known) }));
      expect(r.houses, name).toBe(DETAIL.maxHouses);
      expect(r.members, name).toBeGreaterThan(10_000);
      if (Object.keys(r.crossed).length || Object.keys(r.under).length) off.push(`${name}: ${JSON.stringify(r.crossed)}, underground ${JSON.stringify(r.under)}`, ...r.examples.map((e) => `  ${e}`));
      if (r.sunk.steps) off.push(`${name}: solids over 2 cm into a slab (IMP-31) for ${r.sunk.steps} body-steps, the worst ${r.sunk.what}`);
      off.push(...alarms.map((a) => `${name}: ${a}`));
    }
    expect(R.some((r) => r.trees > 3)).toBe(true); // trees did fall on detailed houses
    expect(off, off.join("\n")).toEqual([]);
  }, 900000);

  test("IMP-19 (validation): a long town pass: no debris or rubble goes through any house or into any slab", async () => {
    const r = await runPassThrough({ seconds: 20, cap: 3000 });
    const s = r.monitor.summary(3);
    const bad = Object.entries(s.pieces).filter(([k]) => !k.endsWith("below ground"));
    console.log("IMP-19:", s.pieces);
    expect(bad).toEqual([]);
    expect(r.alarms).toEqual([]); // SIM-18
  }, 900000); // six runs of about 100 s, three at a time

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
      console.log("HSE-12, known:", r.alarms.filter(known));
      expect(members).toBe(0);
      expect(r.alarms.filter((a) => !known(a))).toEqual([]); // SIM-18
    } finally {
      (DETAIL as { level: 1 | 2 }).level = level;
    }
  }, 300000);
});
