/** Spec 12 — Wind tunnel: how fast it runs (TUN-10). */
import { describe, expect, test } from "vitest";
import type { TunnelScenario } from "../../src/sim/tunnel";
import { runTunnel } from "../harness/tunnel";

describe("Spec 12 wind tunnel: speed", () => {
  test("TUN-10: 10 s runs at ≥ 10× real time with a component target and ≥ 1× with a detailed one", async () => {
    const shot = (model: "component" | "detail"): TunnelScenario => ({
      name: `speed/${model}`,
      seconds: 10,
      target: { model, cls: "standard" },
      wind: [{ t: 0, mph: 90, dirDeg: 0 }],
      launches: [
        { t: 1, source: "town", kind: "stud", aim: { pane: 0 }, standoff: 6, speed: 30 },
        { t: 2, source: model === "detail" ? "detail-same" : "town", ...(model === "detail" ? { member: "siding" } : { kind: "osb" }), aim: { wall: 1 }, standoff: 6, speed: 25 } as never,
      ],
    });
    const c = await runTunnel(shot("component"));
    const d = await runTunnel(shot("detail"));
    expect(c.problems).toEqual([]);
    expect(d.problems).toEqual([]);
    expect(c.perf.speed).toBeGreaterThanOrEqual(10);
    expect(d.perf.speed).toBeGreaterThanOrEqual(1);
  }, 300_000);
});
