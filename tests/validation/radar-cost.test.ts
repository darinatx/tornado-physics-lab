/**
 * Spec 20 RADAR-11: the main thread's wall-clock budget per radar update. Run alone (npm run
 * verify), where timings aren't skewed by the unit suite's parallel files.
 */
import { expect, test } from "vitest";
import { debrisEcho, type RadarScan } from "../../src/core/radar";
import { growthSimple, PGRID, precipGrid, PRESETS, stormAt } from "../../src/core/storm";
import { createRadarClient, type RadarJob, type RadarResult, type RadarWorkerLike } from "../../src/sim/radarClient";

const BUDGET_MS = 1;
const SITE: [number, number] = [-30, -40];

test("RADAR-11: binning the debris and posting the scan costs the main thread under 1 ms (median)", () => {
  const n = PGRID.n * PGRID.n;
  const g = growthSimple(60, 6, 0.5);
  const { st } = stormAt(g, g.life, PRESETS.Classic, 1.2, 300);
  const rain = new Float32Array(n);
  const slot = new Float32Array(n);
  const echo = new Float32Array(n);
  precipGrid(st, 0, rain, slot, echo);
  const scan = { st, echo, slot, mode: "Velocity", site: SITE, rot: 0, W: 300, H: 300 } as RadarScan;
  const posted: RadarJob[] = [];
  const fake: RadarWorkerLike = { postMessage: (m) => posted.push(m), onmessage: null, terminate: () => {} };
  const client = createRadarClient(() => fake);
  const pieces = Array.from({ length: 4000 }, (_, i) => ({ pos: { x: Math.cos(i), y: 400, z: Math.sin(i) }, resting: false, represents: 10, kind: "siding" }));
  const times: number[] = [];
  for (let r = 0; r < 30; r++) {
    const t0 = performance.now();
    const D = debrisEcho(pieces, (x, _y, z) => [x, z], SITE, [0, 0]);
    client.request({ ...scan, debris: D }, () => {});
    times.push(performance.now() - t0);
    fake.onmessage!({ data: { id: posted[posted.length - 1]!.id, px: new Uint8ClampedArray(4) } as RadarResult } as MessageEvent<RadarResult>);
  }
  times.sort((a, b) => a - b);
  expect(times[15]!).toBeLessThan(BUDGET_MS);
});
