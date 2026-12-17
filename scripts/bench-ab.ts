/**
 * A/B benchmark (Spec 18 v1.2): the bench scenes at a base commit and at the working tree, on this
 * machine, interleaved (A B B A …) so drift in the machine's load hits both alike; each figure is
 * the minimum over the runs. Both run as bundles built like the app (scripts/bench-lib.ts).
 *   npm run bench:ab                      base: HEAD if src has uncommitted changes, else HEAD~1
 *   npm run bench:ab -- dfd7cff           base: that commit
 *   npm run bench:ab -- --runs 3 --scene ef4-town
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { BENCH_SCENES, budgetUse, compareReports, formatReport, machine, minOfRuns } from "../src/bench/bench";
import type { BenchReport, SceneResult } from "../src/bench/bench";
import { bundleFor, runIn } from "./bench-lib";

const repo = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, encoding: "utf8" }).trim();
const dirty = git("status", "--porcelain", "--", "src") !== "";
const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1]!.startsWith("--")));
const baseRef = positional[0] ?? (dirty ? "HEAD" : "HEAD~1");
const baseSha = git("rev-parse", "--short", baseRef);
const runs = Math.max(1, Number(opt("--runs") ?? 3));
const scenes = BENCH_SCENES.filter((s) => !opt("--scene") || s.id === opt("--scene")).map((s) => s.id);

// The base commit's checkout: a detached worktree outside the repo, sharing its node_modules.
const baseDir = join(tmpdir(), `tornado-bench-ab-${baseSha}`);
if (!existsSync(baseDir)) {
  mkdirSync(join(baseDir, ".."), { recursive: true });
  git("worktree", "add", "--detach", baseDir, baseSha);
}
if (!existsSync(join(baseDir, "node_modules"))) symlinkSync(join(repo, "node_modules"), join(baseDir, "node_modules"));

const bundles = { a: bundleFor(baseDir), b: bundleFor(repo) };

const loads: number[] = [];
const got: Record<"a" | "b", Record<string, SceneResult[]>> = { a: {}, b: {} };
const t0 = performance.now();
for (const scene of scenes) {
  got.a[scene] = [];
  got.b[scene] = [];
  for (let i = 0; i < runs; i++) {
    // A B, then B A: alternate which goes first.
    const order: ("a" | "b")[] = i % 2 === 0 ? ["a", "b"] : ["b", "a"];
    for (const w of order) {
      loads.push(loadavg()[0]!);
      console.error(`${scene}: run ${i + 1} of ${runs}, ${w === "a" ? `base ${baseSha}` : "working tree"}…`);
      got[w][scene]!.push(runIn(bundles[w], scene));
    }
  }
}
const report = (w: "a" | "b", commit: string): BenchReport => ({ version: 1, commit, date: new Date().toISOString(), machine: machine(), runs, scenes: scenes.map((s) => minOfRuns(got[w][s]!)) });
const a = report("a", baseSha);
const b = report("b", git("rev-parse", "--short", "HEAD") + (dirty ? " + working tree" : ""));
const cmp = compareReports(a, b);
console.log(`\nA/B benchmark: base ${a.commit} vs ${b.commit}, ${a.machine.cpu} (${a.machine.cores} cores), ${runs} interleaved runs per scene each, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
const maxLoad = Math.max(...loads);
console.log(`Load average (1 min) at each run's start: ${Math.min(...loads).toFixed(1)}–${maxLoad.toFixed(1)}${maxLoad > a.machine.cores / 4 ? "  — the machine was busy: treat small changes as noise" : ""}\n`);
console.log(formatReport(b, cmp).replace(/^  baseline /gm, "  base     ").replaceAll("the baseline", "the base"));
const over = budgetUse(b).filter((u) => u.over);
if (over.length) console.log(`\nOver budget (Spec 18): ${over.map((u) => `${u.scene}/${u.group} ${u.ms.toFixed(2)} of ${u.budget} ms`).join("; ")}`);
