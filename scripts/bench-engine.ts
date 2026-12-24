/**
 * Times a change to one of the two rigid-body engines in a minute or two (Spec 18 v1.8, v1.15; BENCH-08, BENCH-15): what it got in a
 * storm, recorded once at the base commit, played through the base's engine and the working tree's.
 *   npm run bench:heavy                  the heavy-debris engine, in the EF4 pass over the mixed town
 *   npm run bench:detail                 the detail zone's engines, in the core's passage over 12 detailed houses
 *   … -- dfd7cff                         base: that commit (default: HEAD if src has uncommitted changes, else HEAD~1)
 *   … -- --runs 3
 *   … -- --from 5bf07d7                  the input as recorded at another commit (default: the base)
 *   npm run bench:heavy -- --count       what its awake bodies do, instead of the times
 */
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { BENCH_BUDGET, quantile } from "../src/bench/bench";
import { baseCheckout, bundle, nodeRun } from "./bench-lib";

const repo = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const which = args.shift();
if (which !== "heavy" && which !== "detail") throw new Error("heavy or detail?");
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const flag = (name: string): boolean => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const runs = Math.max(1, Number(opt("--runs") ?? 2));
const recordedAt = opt("--from");
const count = flag("--count");
const base = baseCheckout(args[0]);
const input = recordedAt ? baseCheckout(recordedAt) : base;

/** What both kinds of replay report. */
interface Timed {
  ms: number;
  parts: Record<string, number>;
  each: number[];
  fingerprint: string;
  messages?: number;
  bodies?: number;
  steps?: number;
  engines?: number[];
}

/** This file's engine room, over the code of the checkout at `root`. */
const entry = (root: string) => {
  const src = (p: string) => JSON.stringify(join(root, "src", p));
  const own = (p: string) => JSON.stringify(join(repo, "scripts", p));
  const heavy = `
import { DEBRIS } from ${src("config/debris.ts")};
import { SIM_DEFAULTS } from ${src("config/sim.ts")};
import { HeavyEngine } from ${src("sim/heavyEngine.ts")};
import { recordHeavy, replayHeavy } from ${own("heavy-replay.ts")};
import { BodyCount } from ${own("heavy-count.ts")};
const scene = BENCH_SCENES.find((s) => s.id === "ef4-town");
const makeSim = () => createSim({ town: "mixed", start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: true }, scene.seed, scene.params);
const kit = { HeavyEngine, makeSim, every: DEBRIS.stepInterval, dt: SIM_DEFAULTS.dt };
const record = () => recordHeavy(kit, BENCH_WARMUP_S + BENCH_MEASURE_S);
const replay = (m) => replayHeavy(kit, m, 400);
const count = (m) => { const c = new BodyCount(); replayHeavy(kit, m, 1200, (e) => c.look(e.debris)); return c.report(); };`;
  const detail = `
import { DETAIL } from ${src("config/structure.ts")};
import { createLocalBackend } from ${src("sim/detailBackend.ts")};
import { DetailEngine } from ${src("sim/detailZone.ts")};
import { BENCH_ENGINES, BENCH_FOCUS } from ${src("bench/scenes.ts")};
import { recordDetail, replayDetail } from ${own("detail-replay.ts")};
const scene = BENCH_SCENES.find((s) => s.id === "detail-core");
const makeSim = () => {
  const sim = createSim({ town: scene.town, start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: true }, scene.seed, scene.params, (_, b) => createLocalBackend(b, BENCH_ENGINES));
  sim.setDetailFocus(BENCH_FOCUS);
  return sim;
};
const kit = { DetailEngine, makeSim, every: DETAIL.stepEvery };
const record = () => recordDetail(kit, BENCH_WARMUP_S + BENCH_MEASURE_S);
const replay = (m) => replayDetail(kit, m, BENCH_MEASURE_S * 60);
const count = () => "(only for the heavy engine)";`;
  return bundle(
    root,
    `import { readFileSync, writeFileSync } from "node:fs";
import { deserialize, serialize } from "node:v8";
import { BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from ${src("bench/scenes.ts")};
import { createSim } from ${src("sim/loop.ts")};
import { initRapier } from ${src("sim/structureWorld.ts")};${which === "heavy" ? heavy : detail}
await initRapier();
const [what, file] = process.argv.slice(2);
if (what === "record") writeFileSync(file, serialize(record()));
else console.log("\\n" + JSON.stringify((what === "count" ? count : replay)(deserialize(readFileSync(file)))));
process.exit(0);
`,
  );
};

const t0 = performance.now();
const code = { base: entry(base.dir), now: entry(repo) };
const file = join(tmpdir(), `tornado-${which}-${input.sha}.bin`);
if (!existsSync(file)) {
  console.error(`Recording the pass at ${input.sha} (once)…`);
  nodeRun(input.sha === base.sha ? code.base : entry(input.dir), ["record", file]);
}
if (count) {
  console.log(JSON.parse(nodeRun(code.now, ["count", file])));
  process.exit(0);
}
const got: Record<"base" | "now", Timed[]> = { base: [], now: [] };
const loads: number[] = [];
for (let i = 0; i < runs; i++)
  for (const w of i % 2 ? (["now", "base"] as const) : (["base", "now"] as const)) {
    loads.push(loadavg()[0]!);
    console.error(`run ${i + 1} of ${runs}, ${w === "base" ? `base ${base.sha}` : "working tree"}…`);
    got[w].push(JSON.parse(nodeRun(code[w], ["replay", file])) as Timed);
  }
const least = (r: Timed[], f: (q: Timed) => number) => Math.min(...r.map(f));
/** Each step's least time over the runs: what else the machine did shows in one of them. */
const steps = (r: Timed[]) => r[0]!.each.map((_, i) => least(r, (q) => q.each[i]!));
const [a, b] = [got.base[0]!, got.now[0]!];
const row = (name: string, x: number, y: number) => console.log(`  ${name.padEnd(12)} ${x.toFixed(3).padStart(8)} ${y.toFixed(3).padStart(8)}   ${(y / x - 1 >= 0 ? "+" : "") + ((y / x - 1) * 100).toFixed(1)}%`);
const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
console.log(`\n${which === "heavy" ? "Heavy engine alone" : "Detail zone's engines, the slowest of each step"}, ms per physics step: base ${base.sha} vs ${head}${base.dirty ? " + working tree" : ""}, least of ${runs}, ${((performance.now() - t0) / 1000).toFixed(0)} s in all`);
console.log(`  ${a.messages ?? a.steps} steps recorded at ${input.sha} (${(statSync(file).size / 1e6).toFixed(0)} MB), ${a.each.length} timed${a.bodies ? `, ${Math.round(a.bodies)} and ${Math.round(b.bodies!)} bodies in them` : ""}\n  ${"".padEnd(12)} ${"base".padStart(8)} ${"now".padStart(8)}`);
row("all", least(got.base, (q) => q.ms), least(got.now, (q) => q.ms));
const [sa, sb] = [steps(got.base), steps(got.now)];
row("95% under", quantile(sa, 0.95), quantile(sb, 0.95));
row("worst step", Math.max(...sa), Math.max(...sb));
for (const [i] of (b.engines ?? []).entries()) row(`engine ${i + 1}`, least(got.base, (q) => q.engines![i]!), least(got.now, (q) => q.engines![i]!));
for (const k of Object.keys(b.parts)) {
  const now = least(got.now, (q) => q.parts[k]!);
  if (k in a.parts) row(`  ${k}`, least(got.base, (q) => q.parts[k]!), now);
  else console.log(`  ${`  ${k}`.padEnd(12)} ${"–".padStart(8)} ${now.toFixed(3).padStart(8)}`);
}
if (which === "detail") console.log("  (The parts are all engines' together.)");
console.log(`  budget ${BENCH_BUDGET[which].ms} ms on average, judged in a whole pass (npm run bench)`);
const same = a.fingerprint === b.fingerprint;
console.log(same ? "  Same results, to the last pose and hit." : `  The results differ (${a.fingerprint} and ${b.fingerprint}): expected only if the physics was meant to change.`);
const busy = Math.max(...loads);
if (busy > cpus().length / 4) console.log(`  The machine was busy (load ${busy.toFixed(1)}): trust the comparison, not the ms, and no difference under about 5%.`);
