/**
 * Benchmark (Spec 18): three seeded scenes, ms per physics step by section, against the baseline.
 *   npm run bench                 run and compare with bench/baseline.json
 *   npm run bench -- --save       run and save as the new baseline
 *   npm run bench -- --runs 3     more runs per scene (each figure is the minimum)
 *   npm run bench -- --scene ef4-town
 */
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BENCH_SCENES, compareReports, formatReport, machine, minOfRuns } from "../src/bench/bench";
import type { BenchReport, SceneResult } from "../src/bench/bench";
import { bundleFor, runIn } from "./bench-lib";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const save = args.includes("--save");
const baselinePath = join(import.meta.dirname, "..", "bench", "baseline.json");
let commit = "unknown";
try {
  commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim() + (execSync("git status --porcelain -- src", { encoding: "utf8" }).trim() ? " (with uncommitted src changes)" : "");
} catch {
  /* not a git checkout */
}
const t0 = performance.now();
// Built like the app and run one process per run (Spec 18 v1.2, scripts/bench-lib.ts).
const runs = Math.max(1, Number(opt("--runs") ?? 2));
const bundle = bundleFor(join(import.meta.dirname, ".."));
const scenes: SceneResult[] = [];
for (const scene of BENCH_SCENES.filter((s) => !opt("--scene") || s.id === opt("--scene"))) {
  const all: SceneResult[] = [];
  for (let r = 0; r < runs; r++) {
    console.error(`${scene.id}: run ${r + 1} of ${runs}…`);
    all.push(runIn(bundle, scene.id));
  }
  scenes.push(minOfRuns(all));
}
const report: BenchReport = { version: 1, commit, date: new Date().toISOString(), machine: machine(), runs, scenes };
const base: BenchReport | null = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : null;
console.log(`\nBenchmark at ${commit}, ${report.machine.cpu} (${report.machine.cores} cores), Node ${report.machine.node}, ${report.runs} runs per scene, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
if (base) console.log(`Baseline: ${base.commit}, ${base.date.slice(0, 10)}\n`);
console.log(formatReport(report, base ? compareReports(base, report) : undefined));
if (save) {
  writeFileSync(baselinePath, JSON.stringify(report, null, 2) + "\n");
  console.log(`\nSaved as the baseline: ${baselinePath}`);
} else if (!base) console.log("\nNo baseline yet: run with --save to make one.");
