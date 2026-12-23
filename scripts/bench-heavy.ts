/**
 * Times a change to the heavy-debris engine in a minute or two (Spec 18 v1.8, BENCH-08): what it got in the EF4 pass
 * over the mixed town, recorded once at the base commit, played through the base's engine and the working tree's.
 *   npm run bench:heavy                  base: HEAD if src has uncommitted changes, else HEAD~1
 *   npm run bench:heavy -- dfd7cff       base: that commit
 *   npm run bench:heavy -- --runs 3
 */
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { BENCH_BUDGET } from "../src/bench/bench";
import { baseCheckout, bundle, nodeRun } from "./bench-lib";
import type { Replay } from "./heavy-replay";

const repo = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const at = args.indexOf("--runs");
const runs = Math.max(1, Number(at < 0 ? 2 : args.splice(at, 2)[1]));
const base = baseCheckout(args[0]);

/** This file's engine room, over the code of the checkout at `root`. */
const entry = (root: string) => {
  const src = (p: string) => JSON.stringify(join(root, "src", p));
  return bundle(
    root,
    `import { readFileSync, writeFileSync } from "node:fs";
import { deserialize, serialize } from "node:v8";
import { BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from ${src("bench/bench.ts")};
import { SIM_DEFAULTS } from ${src("config/sim.ts")};
import { DEBRIS } from ${src("config/debris.ts")};
import { HeavyEngine } from ${src("sim/heavyEngine.ts")};
import { createSim } from ${src("sim/loop.ts")};
import { initRapier } from ${src("sim/structureWorld.ts")};
import { recordHeavy, replayHeavy } from ${JSON.stringify(join(repo, "scripts", "heavy-replay.ts"))};
await initRapier();
const [what, file] = process.argv.slice(2);
const scene = BENCH_SCENES.find((s) => s.id === "ef4-town");
const makeSim = () => createSim({ town: "mixed", start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: true }, scene.seed, scene.params);
const kit = { HeavyEngine, makeSim, every: DEBRIS.stepInterval, dt: SIM_DEFAULTS.dt };
if (what === "record") writeFileSync(file, serialize(recordHeavy(kit, BENCH_WARMUP_S + BENCH_MEASURE_S)));
else console.log("\\n" + JSON.stringify(replayHeavy(kit, deserialize(readFileSync(file)), 400)));
process.exit(0);
`,
  );
};

const t0 = performance.now();
const code = { base: entry(base.dir), now: entry(repo) };
const file = join(tmpdir(), `tornado-heavy-${base.sha}.bin`);
if (!existsSync(file)) {
  console.error(`Recording the pass at ${base.sha} (once)…`);
  nodeRun(code.base, ["record", file]);
}
const got: Record<"base" | "now", Replay[]> = { base: [], now: [] };
const loads: number[] = [];
for (let i = 0; i < runs; i++)
  for (const w of i % 2 ? (["now", "base"] as const) : (["base", "now"] as const)) {
    loads.push(loadavg()[0]!);
    console.error(`run ${i + 1} of ${runs}, ${w === "base" ? `base ${base.sha}` : "working tree"}…`);
    got[w].push(JSON.parse(nodeRun(code[w], ["replay", file])) as Replay);
  }
const least = (r: Replay[], f: (q: Replay) => number) => Math.min(...r.map(f));
const [a, b] = [got.base[0]!, got.now[0]!];
const row = (name: string, x: number, y: number) => console.log(`  ${name.padEnd(10)} ${x.toFixed(3).padStart(8)} ${y.toFixed(3).padStart(8)}   ${(y / x - 1 >= 0 ? "+" : "") + ((y / x - 1) * 100).toFixed(1)}%`);
const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
console.log(`\nHeavy engine alone, ms per physics step: base ${base.sha} vs ${head}${base.dirty ? " + working tree" : ""}, least of ${runs}, ${((performance.now() - t0) / 1000).toFixed(0)} s in all`);
console.log(`  ${a.messages} messages (${(statSync(file).size / 1e6).toFixed(0)} MB), ${Math.round(a.bodies)} and ${Math.round(b.bodies)} bodies in the timed part\n  ${"".padEnd(10)} ${"base".padStart(8)} ${"now".padStart(8)}`);
row("all", least(got.base, (q) => q.ms), least(got.now, (q) => q.ms));
for (const k of Object.keys(b.parts)) if (k in a.parts) row(`  ${k}`, least(got.base, (q) => q.parts[k]!), least(got.now, (q) => q.parts[k]!));
console.log(`  budget ${BENCH_BUDGET.heavy.ms} ms, judged in a whole pass (npm run bench; VEH-05 for the mixed town)`);
const same = a.fingerprint === b.fingerprint;
console.log(same ? "  Same results, to the last pose and hit." : `  The results differ (${a.fingerprint} and ${b.fingerprint}): expected only if the physics was meant to change.`);
const busy = Math.max(...loads);
if (busy > cpus().length / 4) console.log(`  The machine was busy (load ${busy.toFixed(1)}): trust the comparison, not the ms, and no difference under about 5%.`);
