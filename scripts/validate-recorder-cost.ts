/**
 * Phase 12 validation: what the storm recorder adds to the EF4 town pass's physics step (REP-15,
 * under 5%), measured side by side: a run with the recorder and one without start together, each in
 * its own process, so both meet the same machine. REP-15's own test runs them one after another in
 * one process, and other work on the machine shifts its result.
 *   npx tsx scripts/validate-recorder-cost.ts [pairs = 3]     (about a minute a pair)
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from "../src/bench/bench";
import { createSim } from "../src/sim/loop";
import { StormRecorder } from "../src/sim/stormRecord";
import { initRapier } from "../src/sim/structureWorld";

const arg = process.argv[2] ?? "3";

/** ms per physics step over the benchmark's window (as REP-15's test). */
async function run(record: boolean): Promise<number> {
  await initRapier();
  const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
  const sim = createSim({ start: sceneStart(scene) }, scene.seed, scene.params);
  if (record) new StormRecorder(sim);
  const to = (t: number) => {
    while (sim.time < t - 1e-9) sim.advance(Math.min(1 / 60, t - sim.time));
  };
  to(BENCH_WARMUP_S);
  const s0 = sim.snapshot.step;
  const t0 = performance.now();
  to(BENCH_WARMUP_S + BENCH_MEASURE_S);
  return (performance.now() - t0) / (sim.snapshot.step - s0);
}

const child = (mode: string) =>
  new Promise<number>((ok, fail) => {
    const p = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), mode], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("close", () => {
      const ms = Number(/^ms (\S+)$/m.exec(out)?.[1]);
      if (Number.isFinite(ms)) ok(ms);
      else fail(new Error(`${mode}: no result\n${out}`));
    });
  });

if (arg === "on" || arg === "off") console.log(`ms ${await run(arg === "on")}`);
else
  for (let i = 1; i <= Number(arg); i++) {
    const [off, on] = await Promise.all([child("off"), child("on")]);
    console.log(`pair ${i}: ${off.toFixed(3)} ms/step without the recorder, ${on.toFixed(3)} with it (${(100 * (on / off - 1)).toFixed(1)}%)`);
  }
