/**
 * Running bench scenes as the app runs its code (Spec 18 v1.2): each checkout's engine is bundled
 * with esbuild the way Vite builds the app (ES2022, no keepNames: tsx's keepNames wraps every
 * closure created in a hot loop in a `__name` call, which cost ~25% of a step and isn't in the
 * app), and each run is its own Node process (no JIT or heap carried from one run to the next).
 */
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SceneResult } from "../src/bench/bench";

const repo = join(import.meta.dirname, "..");

/** The base to measure against: `ref`, or HEAD if src has uncommitted changes, else HEAD~1. Its checkout is a
 *  detached worktree outside the repo, sharing its node_modules. */
export function baseCheckout(ref?: string): { dir: string; sha: string; dirty: boolean } {
  const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, encoding: "utf8" }).trim();
  const dirty = git("status", "--porcelain", "--", "src") !== "";
  const sha = git("rev-parse", "--short", `${ref ?? (dirty ? "HEAD" : "HEAD~1")}^{commit}`);
  const dir = join(tmpdir(), `tornado-bench-ab-${sha}`);
  // (--force: git may still list one whose folder was cleaned up.)
  if (!existsSync(dir)) git("worktree", "add", "--force", "--detach", dir, sha);
  if (!existsSync(join(dir, "node_modules"))) symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
  return { dir, sha, dirty };
}

/** Bundle `code` (TypeScript that imports the checkout at `root`) as the app is; returns the bundle's path. */
export function bundle(root: string, code: string): string {
  const dir = mkdtempSync(join(tmpdir(), "tornado-bench-"));
  const entry = join(dir, "entry.ts");
  writeFileSync(entry, code);
  const out = join(dir, "bench.mjs");
  execFileSync(join(repo, "node_modules", ".bin", "esbuild"), [entry, "--bundle", "--platform=node", "--format=esm", "--target=es2022", `--outfile=${out}`, "--log-level=error", `--define:__APP_VERSION__="bench"`], { cwd: root });
  return out;
}

/** Run a bundle in its own process; returns the last line it prints. */
export function nodeRun(file: string, args: readonly string[]): string {
  const r = spawnSync(process.execPath, [file, ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${args.join(" ")} failed:\n${r.stderr}`);
  return r.stdout.trim().split("\n").pop()!;
}

/** The same without waiting, so that two versions can run side by side (what is timed runs alone: `nodeRun`). */
export const nodeRunBeside = (file: string, args: readonly string[]): Promise<string> =>
  new Promise((done, fail) =>
    execFile(process.execPath, [file, ...args], { encoding: "utf8", maxBuffer: 1 << 26 }, (e, out, err) => (e ? fail(new Error(`${args.join(" ")} failed:\n${err}`)) : done(out.trim().split("\n").pop()!))),
  );

/** Bundle the bench entry for the checkout at `root`; returns the bundle's path. */
export function bundleFor(root: string): string {
  const src = (p: string) => JSON.stringify(join(root, "src", p));
  return bundle(
    root,
    `import { initRapier } from ${src("sim/structureWorld.ts")};
import { BENCH_SCENES, runScene } from ${src("bench/bench.ts")};
if (process.argv[2] === "scenes") {
  console.log("\\n" + JSON.stringify(BENCH_SCENES.map((s) => s.id)));
  process.exit(0);
}
await initRapier();
const scene = BENCH_SCENES.find((s) => s.id === process.argv[2]);
if (!scene) throw new Error("no scene " + process.argv[2]);
console.log("\\n" + JSON.stringify(runScene(scene)));
process.exit(0);
`,
  );
}

/** The scenes a bundle knows. */
export const scenesIn = (file: string): string[] => JSON.parse(nodeRun(file, ["scenes"]));

/** One run of one scene from a bundle, in its own process. */
export const runIn = (file: string, scene: string): SceneResult => JSON.parse(nodeRun(file, [scene]));
