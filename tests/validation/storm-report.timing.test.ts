/**
 * Spec 16, REP-15 (cost): the storm recorder adds under 5% to the physics step on the EF4 town
 * pass (the benchmark's scene and window, Spec 18), and the report builds in under 2 s. Each pair of
 * runs, with and without the recorder, goes side by side in two processes, so other work on the
 * machine slows both alike (BL-069).
 */
import { describe, expect, test } from "vitest";
import { recorderPair } from "../harness/recorderCost";

describe("Spec 16 — storm report cost", () => {
  test("REP-15: the recorder adds under 5% to the EF4 town pass's physics step; the report builds in under 2 s", async () => {
    // The median of three pairs; the third runs only when the first two disagree about the limit.
    const LIMIT = 0.05;
    const pairs = [await recorderPair(), await recorderPair()];
    if ((pairs[0]!.extra < LIMIT) !== (pairs[1]!.extra < LIMIT)) pairs.push(await recorderPair());
    for (const p of pairs) {
      console.log(
        `REP-15: ${p.off.ms.toFixed(3)} ms/step without the recorder, ${p.on.ms.toFixed(3)} with it (${(p.extra * 100).toFixed(1)}%); ` +
          `report built in ${p.on.buildMs.toFixed(0)} ms (${p.on.points} survey points)`,
      );
    }
    const sorted = pairs.map((p) => p.extra).sort((a, b) => a - b);
    expect(sorted[1]!).toBeLessThan(LIMIT);
    for (const p of pairs) expect(p.on.points).toBeGreaterThan(500);
    expect(Math.min(...pairs.map((p) => p.on.buildMs))).toBeLessThan(2000);
  }, 600_000);
});
