/** What the mixed town costs, in an EF4 pass (Spec 18's scene): the heavy engine (Spec 23), and the whole step (Spec 22). */
import { describe, expect, test } from "vitest";
import { BENCH_BUDGET } from "../../src/bench/bench";
import { sharedSetup } from "../harness/sharedSetup";
import { townCosts } from "../harness/streetPass";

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
