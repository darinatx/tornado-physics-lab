/** What the wide EF4 costs a step over the busiest places of generated towns (Spec 24, TOWN-18), and over one place in a metro against a town that ends round it (TOWN-24). */
import { describe, expect, test } from "vitest";
import { budgetUse } from "../../src/bench/bench";
import { sharedSetup } from "../harness/sharedSetup";
import { townCosts } from "../harness/townCost";
import type { TownCost } from "../harness/townCost";

/** Over the budget by this much still passes (BLDG-15). */
const SPREAD = 1.1;
/** Over that and accepted by the user (2026-12-30; Spec 24 v0.49): the heavy engine across small town 10's main street, whose old brick comes down whole, and over small town 11. 5.04 and 4.63 ms when accepted. */
const ACCEPTED: Record<string, number> = { "small:10 90 heavy": 5.1, "small:11 60 heavy": 4.7 };

/** The same homes, once in a major metro (216 tiles across) and once in a town that ends past the storm's reach and the ground its wind depends on: it asks for tiles up to six out, and seven are left. */
const PLACE = { cost: true, town: "major:1", heading: 60, focus: { x: 0, z: 0 } } as const;
const METRO: TownCost[] = [{ ...PLACE }, { ...PLACE, ends: 5000 }];

/** Of 20 small towns and 20 rural maps, the places with most homes, typed buildings and cars within 350 m; the first across main street, where it costs most (along it, and at the default 60°, less). */
const BUSIEST: TownCost[] = [
  { cost: true, town: "small:10", heading: 90, focus: { x: -200, z: 0 } },
  { cost: true, town: "small:11", heading: 60, focus: { x: 0, z: 100 } },
  { cost: true, town: "rural:18", heading: 90, focus: { x: 0, z: 100 } },
  // Two farmsteads side by side, 15 barns, bins and silos (Spec 25), and a farm at a small town's edge with the town ahead.
  { cost: true, town: "rural:3", heading: 60, focus: { x: 13_771, z: -85 } },
  { cost: true, town: "small:8", heading: 90, focus: { x: -83, z: 700 } },
];

describe("validation — what a storm over a generated town costs", () => {
  const cost = sharedSetup("an EF4 wedge over the busiest places of five towns", 1200, (stop) => townCosts(BUSIEST, 2, stop));

  test("TOWN-18 (validation): over each type's busiest place every one of the app's threads stays within its budget", { timeout: cost.timeout }, async () => {
    const uses = budgetUse({ scenes: await cost() });
    console.log("TOWN-18: ms per step", uses.map((u) => `${u.scene}: ${u.group} ${u.ms.toFixed(2)}`));
    expect(uses.length).toBe(2 * BUSIEST.length);
    expect(uses.filter((u) => u.ms > (ACCEPTED[`${u.scene} ${u.group}`] ?? u.budget * SPREAD))).toEqual([]);
  });

  const metro = sharedSetup("one storm in a metro and in a town that ends round it", 1200, (stop) => townCosts(METRO, 3, stop));

  test("TOWN-24 (validation): the same storm over the same homes costs at most 5% more a step in a major metro than in a town that ends round it", { timeout: metro.timeout }, async () => {
    const [far, near] = await metro();
    console.log(`TOWN-24: ${near!.ms.total.toFixed(2)} ms a step in the town, ${far!.ms.total.toFixed(2)} in the metro`);
    // The same storm, to the last bit: so what differs is only the size of the town.
    expect(far!.fingerprint).toBe(near!.fingerprint);
    expect(far!.ms.total / near!.ms.total).toBeLessThanOrEqual(1.05);
  });
});
