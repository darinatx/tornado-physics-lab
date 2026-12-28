/**
 * What the storm recorder adds to the EF4 town pass's physics step (REP-15), measured side by side:
 * a run with the recorder and one without start together, each in its own process, so other work on
 * the machine slows both alike. (One after the other, it reads as the recorder's cost: BL-069.)
 * Used by tests/validation/storm-report.timing.test.ts and scripts/validate-recorder-cost.ts.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from "../../src/bench/bench";
import { createSim } from "../../src/sim/loop";
import { buildReport } from "../../src/sim/report/report";
import { buildSurvey } from "../../src/sim/report/survey";
import { StormRecorder } from "../../src/sim/stormRecord";
import { initRapier } from "../../src/sim/structureWorld";

interface RunCost {
  /** Wall ms per physics step over the benchmark's window (Spec 18). */
  ms: number;
  /** With the recorder: ms to build the report from its record, and the survey's points. */
  buildMs?: number;
  points?: number;
}
export interface PairCost {
  off: RunCost;
  on: Required<RunCost>;
  /** The recorder's share of the step: on / off − 1. */
  extra: number;
}

async function run(record: boolean): Promise<RunCost> {
  await initRapier();
  const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
  const sim = createSim({ start: sceneStart(scene) }, scene.seed, scene.params);
  const rec = record ? new StormRecorder(sim) : null;
  const to = (t: number) => {
    while (sim.time < t - 1e-9) sim.advance(Math.min(1 / 60, t - sim.time));
  };
  to(BENCH_WARMUP_S);
  const s0 = sim.snapshot.step;
  const t0 = performance.now();
  to(BENCH_WARMUP_S + BENCH_MEASURE_S);
  const ms = (performance.now() - t0) / (sim.snapshot.step - s0);
  if (!rec) return { ms };
  const t1 = performance.now();
  const r = rec.record();
  const report = buildReport(r, buildSurvey(r), { preliminary: false });
  return { ms, buildMs: performance.now() - t1, points: report.survey.points.length };
}

const TAG = "recorder-cost ";
const child = (mode: "on" | "off") =>
  new Promise<RunCost>((ok, fail) => {
    const p = spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url), mode], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", fail);
    p.on("close", (code) => {
      const line = out.split("\n").find((l) => l.startsWith(TAG));
      if (code === 0 && line) ok(JSON.parse(line.slice(TAG.length)) as RunCost);
      else fail(new Error(`recorder ${mode}: exit ${code}, no result\n${out}${err}`));
    });
  });

/** One pair of runs, side by side (about a minute on a quiet machine). */
export async function recorderPair(): Promise<PairCost> {
  const [off, on] = await Promise.all([child("off"), child("on")]);
  return { off, on: on as Required<RunCost>, extra: on.ms / off.ms - 1 };
}

// As a child process: one run, its result on one line.
const mode = process.argv[2];
if (process.argv[1] === fileURLToPath(import.meta.url) && (mode === "on" || mode === "off")) {
  void run(mode === "on").then((r) => console.log(TAG + JSON.stringify(r)));
}
