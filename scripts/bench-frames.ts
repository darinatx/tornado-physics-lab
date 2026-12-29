/**
 * The frame test (Spec 18 v1.13, BENCH-11): how evenly the app draws one fixed storm. Builds the app with the test switched on,
 * serves it on this machine and prints an address; the page opened there runs by itself and sends its figures back.
 *   npm run bench:frames                    the working tree
 *   npm run bench:frames -- abc1234         that commit and the working tree, in turns (A B, B A)
 *   npm run bench:frames -- --runs 2        the page this many times (each version, with a commit; default 1, or 2 with a commit)
 *   npm run bench:frames -- --city          with the look-only city all round, from two cameras more (100 m above it; quick turns and jumps)
 *   npm run bench:frames -- --town four     load time and memory with another town (the Start view only)
 *   npm run bench:frames -- --views chaser,above   only these cameras, for trying things out (with --city --passes: what the city costs from each)
 *   npm run bench:frames -- --passes        what each pass and each part of the town costs
 *   npm run bench:frames -- --profile       which functions the main thread's time goes to (unminified build)
 *   npm run bench:frames -- --json out.json also keep every frame's figures
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { cpus, loadavg, tmpdir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { FRAME_TEST } from "../src/config/frameTest";
import { frameStats, passCost, traceShare } from "../src/ui/frameTest";
import type { FrameReport, FrameRun, FrameStats } from "../src/ui/frameTest";
import { baseCheckout } from "./bench-lib";

const repo = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const take = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const has = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 && !!args.splice(i, 1);
};
const json = take("--json");
const port = Number(take("--port") ?? 5195);
const wantedRuns = take("--runs");
const passes = has("--passes");
const profile = has("--profile");
const city = has("--city");
const town = take("--town");
const views = take("--views");
const ref = args[0];
const runs = Math.max(1, Number(wantedRuns ?? (ref ? 2 : 1)));

/** Build the checkout at `root` with the test in it, to be served under /`id`/. */
function build(root: string, id: string): string {
  if (!existsSync(join(root, "src", "ui", "frameTest.ts"))) throw new Error(`${root} is from before the frame test: it can't be measured`);
  const out = mkdtempSync(join(tmpdir(), `tornado-frames-${id}-`));
  console.error(`Building ${id === "a" ? `the base ${ref}` : "the working tree"}…`);
  execFileSync(join(repo, "node_modules", ".bin", "vite"), ["build", `--base=/${id}/`, `--outDir=${out}`, "--emptyOutDir", "--logLevel=error", ...(profile ? ["--minify=false"] : [])], { cwd: root, env: { ...process.env, FRAME_TEST: "1" }, stdio: ["ignore", "ignore", "inherit"] });
  return out;
}

const base = ref ? baseCheckout(ref) : null;
const dirs: Record<string, string> = { ...(base ? { a: build(base.dir, "a") } : {}), b: build(repo, "b") };
// A B, then B A: alternate which goes first.
const order = Array.from({ length: runs }, (_, i) => (!base ? ["b"] : i % 2 ? ["b", "a"] : ["a", "b"])).flat();
const got: { version: string; report: FrameReport }[] = [];
const address = (k: number) => `/${order[k]}/?run=${k + 1}${passes ? "&passes" : ""}${profile ? "&profile" : ""}${city ? "&city" : ""}${town ? `&town=${town}` : ""}${views ? `&views=${views}` : ""}`;

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".md": "text/plain" };
const server = createServer((req, res) => {
  const url = new URL(req.url!, "http://localhost");
  // (Isolated, so that the page may measure the memory of all its threads.)
  const head = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cache-Control": "no-store", ...(profile ? { "Document-Policy": "js-profiling" } : {}) };
  if (req.method === "POST" && url.pathname === "/figures") {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const m = JSON.parse(body) as { page: string; report: FrameReport };
      const version = m.page.split("/")[1]!;
      // (A page opened a second time doesn't count.)
      if (version === order[got.length]) got.push({ version, report: m.report });
      const next = got.length < order.length ? address(got.length) : null;
      console.error(`Run ${got.length} of ${order.length} is in.`);
      res.writeHead(200, { ...head, "Content-Type": "application/json" }).end(JSON.stringify({ next }), () => {
        if (!next) finish();
      });
    });
    return;
  }
  if (url.pathname === "/") return void res.writeHead(302, { Location: address(got.length) }).end();
  const [, id, ...rest] = decodeURIComponent(url.pathname).split("/");
  const dir = dirs[id!];
  const file = dir && normalize(join(dir, rest.join(sep) || "index.html"));
  if (!file || !file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404, head).end();
  res.writeHead(200, { ...head, "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});

const f1 = (v: number) => v.toFixed(1);
const MB = (v: number | null) => (v === null ? "–" : `${Math.round(v / 2 ** 20)} MB`);
const name = (r: FrameRun) => `${r.view}${r.size === "window" ? ", window" : ""}${r.speed === 1 ? "" : ` ${r.speed}×`}`;
const label = (v: string) => (v === "a" ? `base ${base!.sha}` : "working tree");

function row(what: string, s: FrameStats | null): string {
  if (!s) return `  ${what.padEnd(32)} the page was hidden or covered: doesn't count`;
  return `  ${what.padEnd(32)} ${[f1(s.median), f1(s.p95), f1(s.worst), `${Math.round(100 * s.onTime)}%`, f1(s.main), f1(s.mainP95), `${s.held.toFixed(2)}×`, s.updates.toFixed(0), s.calls.toFixed(0), `${(s.triangles / 1e6).toFixed(2)}M`].map((v) => v.padStart(9)).join("")}`;
}

/** The functions the samples of a run were in, ms per frame: by themselves, and with all they call. */
function profileRows(r: FrameRun): string[] {
  const { frames, stacks, samples } = r.trace!;
  const share = traceShare(r)!;
  const [self, total] = [new Map<string, number>(), new Map<string, number>()];
  const title = (id: number) => `${frames[id]!.name || "(anonymous)"}${frames[id]!.line ? `:${frames[id]!.line}` : " (browser)"}`;
  const msPer = (1000 * r.realS) / samples.length / r.frames.length;
  let inside = 0;
  for (const s of samples) {
    if (s.stackId === undefined) continue;
    inside++;
    const seen = new Set<string>();
    for (let k: number | undefined = s.stackId; k !== undefined; k = stacks[k]!.parentId) {
      const t = title(stacks[k]!.frameId);
      if (!seen.size) self.set(t, (self.get(t) ?? 0) + msPer);
      if (!seen.has(t)) total.set(t, (total.get(t) ?? 0) + msPer);
      seen.add(t);
    }
  }
  const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  const [bySelf, byTotal] = [top(self, 28), top(total, 28)];
  return [
    `${name(r)}: ${samples.length} samples, ${Math.round((100 * inside) / samples.length)}% in the page's code; ms per frame`,
    `  The samples found ${share.found.toFixed(1)} of the ${share.timed.toFixed(1)} ms a frame that this thread worked by the test's own timers${share.found < 0.8 * share.timed ? ": take what follows as a hint only" : ""}.`,
    `  ${"by itself".padEnd(56)}with what it calls`,
    ...bySelf.map(([t, v], i) => `  ${v.toFixed(2).padStart(5)} ${t.slice(0, 46).padEnd(50)}${byTotal[i] ? `${byTotal[i][1].toFixed(2).padStart(5)} ${byTotal[i][0].slice(0, 60)}` : ""}`),
  ];
}

function finish(): void {
  server.close();
  server.closeAllConnections();
  const { gpu, window: w } = got[0]!.report;
  console.log(`\nFrame test: ${gpu ?? "unknown graphics card"}, ${cpus()[0]?.model}; window ${w.w} × ${w.h} at ${w.dpr}×, drawn at ${FRAME_TEST.size.w} × ${FRAME_TEST.size.h}; load average ${loadavg()[0]!.toFixed(1)}`);
  if (passes) {
    console.log(`\nWhat each costs, ms per frame drawn to the end (blocks of ${FRAME_TEST.blockS} s with and without it):`);
    console.log(`  ${"".padEnd(32)}${["with", "without", "costs", "at p95"].map((v) => v.padStart(9)).join("")}`);
    for (const { version, report } of got)
      for (const r of report.runs) {
        const c = passCost(r);
        console.log(`  ${`${r.pass} (${r.view})${base ? `, ${label(version)}` : ""}`.padEnd(32)}${c ? [c.on, c.off, c.cost, c.costP95].map((v) => v.toFixed(2).padStart(9)).join("") : "  the page was hidden or covered: doesn't count"}`);
      }
  } else {
    console.log(`\n  ${"ms".padEnd(32)} ${["median", "p95", "worst", "on time", "main", "main p95", "speed", "states/s", "calls", "tri."].map((v) => v.padStart(9)).join("")}`);
    const count = got[0]!.report.runs.length;
    for (let k = 0; k < count; k++) {
      for (const { version, report } of got) console.log(row(`${name(report.runs[k]!)}${got.length > 1 ? `, ${label(version)}` : ""}`, frameStats(report.runs[k]!)));
      if (!base) continue;
      const mean = (v: string, f: (s: FrameStats) => number) => {
        const xs = got.filter((g) => g.version === v).flatMap((g) => frameStats(g.report.runs[k]!) ?? []).map(f);
        return xs.reduce((a, b) => a + b, 0) / xs.length;
      };
      const change = (f: (s: FrameStats) => number) => `${f1(mean("a", f))} → ${f1(mean("b", f))} ms`;
      console.log(`  ${"".padEnd(32)} median ${change((s) => s.median)}, p95 ${change((s) => s.p95)}, on time ${Math.round(100 * mean("a", (s) => s.onTime))}% → ${Math.round(100 * mean("b", (s) => s.onTime))}%`);
    }
  }
  if (profile) for (const { report } of got) for (const r of report.runs) if (r.trace) console.log(`\n${profileRows(r).join("\n")}`);
  console.log(`\nLoad and memory:`);
  for (const { version, report: r } of got) console.log(`  ${label(version).padEnd(32)} first picture after ${(r.loadMs / 1000).toFixed(1)} s; all threads ${MB(r.memory.all)}, the page's own ${MB(r.memory.heap)}, graphics ${MB(r.memory.gpu)}${r.city ? `; the city's buffers ${MB(r.city.bytes)} (${r.city.tiles} tiles held, ${r.city.full} in full)` : ""}`);
  if (json) {
    writeFileSync(json, JSON.stringify(got));
    console.log(`\nEvery frame: ${json}`);
  }
}

server.listen(port, "127.0.0.1", () => console.error(`\nOpen http://localhost:${port}/ and leave it in view: about ${Math.ceil((order.length * (views ? 0.7 * views.split(",").length : passes ? 9 : profile ? 3 : town ? 1.5 : 4)))} minutes.`));
