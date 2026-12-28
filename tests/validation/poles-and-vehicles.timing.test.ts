/** What the mixed town costs in Spec 18's EF4 pass: the heavy engine (Spec 23), and every thread (Spec 22). */
import { describe, expect, test } from "vitest";
import { sharedSetup } from "../harness/sharedSetup";
import { mixedTownCost } from "../harness/streetPass";

/** Over the budget by this much still passes: the same code runs at 3.80 to 4.38 ms from one time to the next (Spec 18 v1.18). */
const SPREAD = 1.1;

describe("validation — cost", () => {
  const cost = sharedSetup("the cost of an EF4 pass over the mixed town", 1200, mixedTownCost);

  test("VEH-05 (validation): heavy debris stays within Spec 18's budget in an EF4 pass over the mixed town", { timeout: cost.timeout }, async () => {
    const heavy = (await cost()).find((u) => u.group === "heavy")!;
    console.log("VEH-05: ms per step", heavy);
    expect(heavy.ms).toBeLessThanOrEqual(heavy.budget * SPREAD);
  });

  test("BLDG-15 (validation): in an EF4 pass over the mixed town each of the app's threads stays within Spec 18's budget", { timeout: cost.timeout }, async () => {
    const uses = await cost();
    console.log("BLDG-15: ms per step", uses);
    expect(uses.map((u) => u.group)).toEqual(["sim", "heavy"]);
    expect(uses.filter((u) => u.ms > u.budget * SPREAD)).toEqual([]);
  });
});
