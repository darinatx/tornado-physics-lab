/**
 * Did a change that may shift results shift the storm (Spec 18 v1.15, "Results that may shift"; BENCH-16)? The same storms with several
 * seeds at a base commit and in the working tree, and at the base once more with the tornado started 1 mm aside, which shows
 * what chance alone does. Always against the commit the slice started from, so that small shifts can't add up unseen.
 *   npm run compare -- 5bf07d7                         both scenes, seeds 2 to 9
 *   npm run compare -- 5bf07d7 --scene mixed-ef4 --seeds 10-17
 *   npm run compare -- 5bf07d7 --chance                the base against itself, started 2 mm aside: what must pass
 * Three runs at once. What a commit gave is kept, so the base runs once.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { COMPARE, judge } from "../src/bench/compare";
import type { Outcome } from "./compare-kit";
import { baseCheckout, bundle, nodeRunBeside } from "./bench-lib";

const repo = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const flag = (name: string): boolean => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const chance = flag("--chance");
const scenes = (opt("--scene") ?? "mixed-ef4,detail-core").split(",");
const [first, last] = (opt("--seeds") ?? "2-9").split("-").map(Number) as [number, number?];
const seeds = Array.from({ length: (last ?? first) - first + 1 }, (_, i) => first + i);
const window = (scene: string) => COMPARE.window[scene]!;
const base = baseCheckout(args[0]);
const kit = join(repo, "scripts", "compare-kit.ts");
const kitId = createHash("sha1").update(readFileSync(kit)).digest("hex").slice(0, 8);

const entry = (root: string) => {
  const src = (p: string) => JSON.stringify(join(root, "src", p));
  const harness = JSON.stringify(join(root, "tests", "harness", "sanity.ts"));
  return bundle(
    root,
    `import { BENCH_ARRIVE_S, BENCH_FOCUS, BENCH_SCENES, sceneStart } from ${src("bench/scenes.ts")};
import { createSim } from ${src("sim/loop.ts")};
import { buildSurvey } from ${src("sim/report/survey.ts")};
import { StormRecorder } from ${src("sim/stormRecord.ts")};
import { initRapier } from ${src("sim/structureWorld.ts")};
import { known, SanityMonitor } from ${harness};
import { outcome } from ${JSON.stringify(kit)};
await initRapier();
const [id, seed, lead, seconds, nudge] = process.argv.slice(2);
const s = BENCH_SCENES.find((x) => x.id === id);
const far = sceneStart(s);
const start = { x: BENCH_FOCUS.x + ((far.x - BENCH_FOCUS.x) * Number(lead)) / BENCH_ARRIVE_S, z: BENCH_FOCUS.z + ((far.z - BENCH_FOCUS.z) * Number(lead)) / BENCH_ARRIVE_S };
const makeSim = (alarm) => {
  const sim = createSim({ town: s.town, start: { x: start.x + Number(nudge), z: start.z }, stormWinds: true, multiVortex: true, lofting: true, heavy: alarm.heavy }, Number(seed), s.params, s.detail ? alarm.detail : undefined);
  if (s.detail) sim.setDetailFocus(BENCH_FOCUS);
  return sim;
};
console.log("\\n" + JSON.stringify(outcome({ makeSim, SanityMonitor, StormRecorder, buildSurvey, known }, Number(seconds))));
process.exit(0);
`,
  );
};

type Who = "base" | "twin" | "chance" | "now";
const NUDGE = { base: 0, twin: 0.001, chance: 0.002, now: 0 } as const;
const bundles = new Map<string, string>();
const codeOf = (who: Who) => {
  const root = who === "now" ? repo : base.dir;
  return bundles.get(root) ?? bundles.set(root, entry(root)).get(root)!;
};
const one = async (who: Who, scene: string, seed: number): Promise<Outcome> => {
  const { lead, seconds } = window(scene);
  const kept = who === "now" ? null : join(tmpdir(), `tornado-compare-${base.sha}-${who}-${scene}-${seed}-${lead}-${seconds}-${kitId}.json`);
  if (kept && existsSync(kept)) return JSON.parse(readFileSync(kept, "utf8")) as Outcome;
  const out = JSON.parse(await nodeRunBeside(codeOf(who), [scene, seed, lead, seconds, NUDGE[who]].map(String))) as Outcome;
  if (kept) writeFileSync(kept, JSON.stringify(out));
  return out;
};

const t0 = performance.now();
const whos: Who[] = ["base", "twin", chance ? "chance" : "now"];
const jobs = scenes.flatMap((scene) => seeds.flatMap((seed) => whos.map((who) => ({ who, scene, seed }))));
const got = new Map<string, Outcome>();
const next = jobs.values();
await Promise.all(
  Array.from({ length: Math.min(3, cpus().length) }, async () => {
    for (const { who, scene, seed } of next) got.set(`${who} ${scene} ${seed}`, await one(who, scene, seed));
  }),
);
let bad = false;
for (const scene of scenes) {
  const list = (who: Who) => seeds.map((seed) => got.get(`${who} ${scene} ${seed}`)!);
  const b = list(chance ? "chance" : "now");
  console.log(`\n${scene}, ${seeds.length} seeds (${seeds[0]}–${seeds.at(-1)}), ${window(scene).seconds} s: ${base.sha} against ${chance ? "itself, started 2 mm aside" : "the working tree"}`);
  const { rows, passed } = judge(list("base").map((o) => o.figures), list("twin").map((o) => o.figures), b.map((o) => o.figures));
  console.log(`  ${"".padEnd(48)}${["before", "now", "change", "± chance", "limit"].map((c) => c.padStart(11)).join("")}`);
  for (const r of rows) console.log(`  ${r.name.padEnd(48)}${[r.before.toFixed(2), r.now.toFixed(2), (r.shift >= 0 ? "+" : "") + r.shift.toFixed(2), r.err.toFixed(2), r.limit.toFixed(2)].map((c) => c.padStart(11)).join("")}  ${r.verdict === "same" ? "" : r.verdict}`);
  // An impossible value fails the change, unless the base has the same kind too: that is a bug of its own (docs/backlog.md).
  const kind = (alarm: string) => alarm.replace(/-?\d+(\.\d+)?/g, "#");
  const old = new Set([...list("base"), ...list("twin")].flatMap((o) => o.alarms.map(kind)));
  const alarms = b.flatMap((o, i) => o.alarms.map((text) => ({ text: `seed ${seeds[i]}: ${text}`, fresh: !old.has(kind(text)) })));
  for (const a of alarms) console.log(`  impossible: ${a.text}${a.fresh ? "  NOT IN THE BASE" : " (the base has this kind too)"}`);
  bad ||= !passed || alarms.some((a) => a.fresh);
}
console.log(`\n${bad ? "NOT within the limits." : "Within the limits."} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
if (bad) process.exitCode = 1;
