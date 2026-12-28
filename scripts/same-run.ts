/**
 * Is it still the same run (Spec 18, "The same run")? A benchmark scene at a base commit and in the working tree, everything it
 * holds and all that the main thread's mirror shows of it compared to the last bit, with the time and the part where they first differ.
 *   npm run same                               base: HEAD if src has uncommitted changes, else HEAD~1; the mixed town's first 12 s
 *   npm run same -- 9f99440 --scene ef4-town --seconds 35 --every 5
 * Both run at once. The base's hashes are kept, so that it runs once for a base, scene and length.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseCheckout, bundle, nodeRunBeside } from "./bench-lib";
import type { Check } from "./same-run-kit";

const repo = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (name: string, or: string) => {
  const i = args.indexOf(name);
  return i < 0 ? or : args.splice(i, 2)[1]!;
};
const scene = opt("--scene", "mixed-ef4");
const seconds = opt("--seconds", "12");
const every = opt("--every", "1");
const base = baseCheckout(args[0]);
const kit = join(repo, "scripts", "same-run-kit.ts");

const entry = (root: string) => {
  const src = (p: string) => JSON.stringify(join(root, "src", p));
  return bundle(
    root,
    `import { BENCH_ENGINES, BENCH_FOCUS, BENCH_SCENES, sceneStart } from ${src("bench/scenes.ts")};
import { createLocalBackend } from ${src("sim/detailBackend.ts")};
import { createSim } from ${src("sim/loop.ts")};
import { SimHost, SimMirror } from ${src("sim/simMirror.ts")};
import { initRapier } from ${src("sim/structureWorld.ts")};
import { checks } from ${JSON.stringify(kit)};
await initRapier();
const [id, seconds, every] = process.argv.slice(2);
const s = BENCH_SCENES.find((x) => x.id === id);
const makeSim = () => createSim({ town: s.town, start: sceneStart(s), stormWinds: true, multiVortex: true, lofting: true }, s.seed, s.params, s.detail ? (_, b) => createLocalBackend(b, BENCH_ENGINES) : undefined);
console.log("\\n" + JSON.stringify(checks({ SimHost, SimMirror, makeSim }, Number(seconds), Number(every), s.detail ? BENCH_FOCUS : undefined)));
process.exit(0);
`,
  );
};
const run = async (root: string): Promise<Check[]> => JSON.parse(await nodeRunBeside(entry(root), [scene, seconds, every]));

const t0 = performance.now();
const kitId = createHash("sha1").update(readFileSync(kit)).digest("hex").slice(0, 8);
const kept = join(tmpdir(), `tornado-same-${base.sha}-${scene}-${seconds}-${every}-${kitId}.json`);
const known = existsSync(kept);
if (!known) console.error(`${scene} at ${base.sha} too (once)…`);
const [a, b] = await Promise.all([known ? (JSON.parse(readFileSync(kept, "utf8")) as Check[]) : run(base.dir), run(repo)]);
if (!known) writeFileSync(kept, JSON.stringify(a));
const differs = (x: Check, y: Check | undefined) => Object.keys(x.parts).filter((k) => x.parts[k] !== y?.parts[k]);
const first = a.findIndex((x, i) => differs(x, b[i]).length);
console.log(`${scene}, ${a.length} checks over ${seconds} s, ${base.sha} against the working tree (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
if (first < 0) console.log("The same run, to the last bit.");
else {
  console.log(`DIFFERENT from t = ${a[first]!.t.toFixed(2)} s: ${differs(a[first]!, b[first]).join(", ")}`);
  process.exitCode = 1;
}
