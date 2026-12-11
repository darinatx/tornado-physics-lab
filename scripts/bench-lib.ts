/**
 * Running bench scenes as the app runs its code (Spec 18 v1.2): each checkout's engine is bundled
 * with esbuild the way Vite builds the app (ES2022, no keepNames: tsx's keepNames wraps every
 * closure created in a hot loop in a `__name` call, which cost ~25% of a step and isn't in the
 * app), and each run is its own Node process (no JIT or heap carried from one run to the next).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SceneResult } from "../src/bench/bench";

const repo = join(import.meta.dirname, "..");

/** Bundle the bench entry for the checkout at `root`; returns the bundle's path. */
export function bundleFor(root: string): string {
  const dir = mkdtempSync(join(tmpdir(), "tornado-bench-"));
  mkdirSync(dir, { recursive: true });
  const entry = join(dir, "entry.ts");
  const src = (p: string) => JSON.stringify(join(root, "src", p));
  writeFileSync(
    entry,
    `import { initRapier } from ${src("sim/structureWorld.ts")};
import { BENCH_SCENES, runScene } from ${src("bench/bench.ts")};
await initRapier();
const scene = BENCH_SCENES.find((s) => s.id === process.argv[2]);
if (!scene) throw new Error("no scene " + process.argv[2]);
console.log("\\n" + JSON.stringify(runScene(scene)));
process.exit(0);
`,
  );
  const out = join(dir, "bench.mjs");
  execFileSync(join(repo, "node_modules", ".bin", "esbuild"), [entry, "--bundle", "--platform=node", "--format=esm", "--target=es2022", `--outfile=${out}`, "--log-level=error", `--define:__APP_VERSION__="bench"`], { cwd: root });
  return out;
}

/** One run of one scene from a bundle, in its own process. */
export function runIn(bundle: string, scene: string): SceneResult {
  const r = spawnSync(process.execPath, [bundle, scene], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${scene} failed:\n${r.stderr}`);
  return JSON.parse(r.stdout.trim().split("\n").pop()!);
}
