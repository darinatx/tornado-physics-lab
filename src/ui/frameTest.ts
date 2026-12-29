/**
 * The frame test (Spec 18 v1.13, BENCH-11): one fixed storm, seen from fixed cameras, and how evenly it is drawn. The schedule
 * and the statistics here are plain functions; `createFrameTest` runs them in the page, in a build made for it
 * (scripts/bench-frames.ts), and sends the figures to the server it came from.
 */
import { BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from "../bench/scenes";
import { FRAME_TEST } from "../config/frameTest";
import type { ScenePart, SimRenderer } from "../render/renderer";
import type { stormParams as StormParams } from "../render/storm/stormLayer";
import { defaultParams } from "../sim/types";
import type { TownId } from "../sim/mixedTown";
import type { TornadoParams } from "../sim/types";

// ---------------------------------------------------------------------------------------------
// The storm and the schedule

const scene = BENCH_SCENES.find((s) => s.id === FRAME_TEST.scene)!;

/** The storm, for the sim's worker, and its window (sim s). */
export const TEST_RUN: { seed: number; start: { x: number; z: number }; params: TornadoParams; from: number; to: number } = {
  seed: scene.seed,
  start: sceneStart(scene),
  params: { ...defaultParams(), ...scene.params },
  from: BENCH_WARMUP_S,
  to: BENCH_WARMUP_S + BENCH_MEASURE_S,
};

export type TestView = "start" | "chaser" | "street" | "above" | "moves";

/** What `--passes` switches off, one at a time, and from which camera: the storm's own passes from the Start view, the town's
 *  parts (bringing them up to date and drawing them) from the street. */
export const FRAME_PASSES = [
  { id: "storm", view: "start" },
  { id: "volume", view: "start" },
  { id: "tornado", view: "start" },
  { id: "grids", view: "start" },
  { id: "sky", view: "start" },
  { id: "precip", view: "start" },
  { id: "houses", view: "street" },
  { id: "buildings", view: "street" },
  { id: "trees", view: "street" },
  { id: "street", view: "street" },
  { id: "debris", view: "street" },
  { id: "dust", view: "street" },
] as const satisfies readonly { id: string; view: TestView }[];
export type FramePass = (typeof FRAME_PASSES)[number]["id"] | "city";

export interface PlannedRun {
  view: TestView;
  /** The reference size, or the window's own. */
  size: "reference" | "window";
  /** Speed asked for in the window (×). */
  speed: number;
  /** Switched off in every second block. */
  pass?: FramePass;
}

/** What is asked of a page: `passes`; `city`: the look-only city all round (REND-50), with two cameras more; `town`: another town, from the Start view only;
 *  `views`: only these cameras (while trying things out). With the city and `passes`, what the city costs from each camera. */
export function frameSchedule(passes: boolean, city = false, town = false, views: readonly string[] = []): PlannedRun[] {
  if (views.length) return frameSchedule(passes, city, town).filter((r) => views.includes(r.view) && r.size === "reference" && r.speed === 1);
  if (town) return [{ view: "start", size: "reference", speed: 1 }];
  if (city) return (["start", "chaser", "street", "above", "moves"] as const).map((view) => ({ view, size: "reference", speed: 1, ...(passes ? { pass: "city" as const } : {}) }));
  if (passes) return FRAME_PASSES.map((p) => ({ view: p.view, size: "reference", speed: 1, pass: p.id }));
  return [
    { view: "start", size: "reference", speed: 1 },
    { view: "chaser", size: "reference", speed: 1 },
    { view: "street", size: "reference", speed: 1 },
    { view: "start", size: "window", speed: 1 },
    { view: "start", size: "reference", speed: 4 },
  ];
}

interface Pose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
}

/** Where the Moves camera is `t` s into the window: it stands, turns quickly, stands again, and now and then is somewhere else at once. */
export function movesPose(t: number): Pose {
  const { everyS, turnS, turn, jumpEvery, places } = FRAME_TEST.moves;
  const k = Math.max(0, Math.floor(t / everyS));
  const jumps = Math.floor(k / jumpEvery);
  const turned = k - jumps;
  const jump = k > 0 && k % jumpEvery === 0;
  const now = k === 0 || jump ? turned : turned - 1 + Math.min(1, (t - k * everyS) / turnS);
  const [x, z] = places[jumps % places.length]!;
  const a = (now * turn * Math.PI) / 180;
  const { position, target } = FRAME_TEST.above;
  const far = position.z - target.z;
  return { position: { x, y: position.y, z }, target: { x: x + far * Math.sin(a), y: target.y, z: z - far * Math.cos(a) } };
}

// ---------------------------------------------------------------------------------------------
// The figures

export interface FrameRun extends PlannedRun {
  /** Every frame of the window: when it began (ms of real time into the window), how long after the last one, and the main thread's time for it with the sim's
   *  messages before it (ms). With a pass, `main` also waits for the graphics card, so that a pass shows its cost in a frame that is on time anyway. */
  frames: { t: number; interval: number; main: number }[];
  /** The page was hidden, if only for a moment: the run doesn't count. */
  hidden: boolean;
  /** Per frame, on average. */
  calls: number;
  triangles: number;
  /** What the window took, in sim time and in real time (s). */
  simS: number;
  realS: number;
  /** New states of the sim that reached the screen. The tornado and its dust are smoothed between two of them (REND-26); debris, trees and buildings aren't. */
  updates: number;
  /** `--profile`: what this thread was doing, sampled. */
  trace?: CallTrace;
}

/** Chrome's own sampled call stacks (JS Self-Profiling): a sample without a stack is time outside the page's code. */
export interface CallTrace {
  frames: { name: string; line?: number; resourceId?: number }[];
  stacks: { frameId: number; parentId?: number }[];
  samples: { timestamp: number; stackId?: number }[];
}
declare class Profiler {
  constructor(o: { sampleInterval: number; maxBufferSize: number });
  stop(): Promise<CallTrace>;
}

export interface FrameStats {
  frames: number;
  /** Time between frames (ms). */
  median: number;
  p95: number;
  worst: number;
  /** Share of frames at most FRAME_TEST.onTimeMs long. */
  onTime: number;
  /** The main thread's time per frame (ms): median and 95th percentile. */
  main: number;
  mainP95: number;
  /** Sim seconds per real second. */
  held: number;
  /** New states of the sim per real second. */
  updates: number;
  calls: number;
  triangles: number;
}

const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b);
const median = (xs: readonly number[]) => {
  const s = sorted(xs);
  return (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2;
};
/** The smallest value that at least 95% of them don't exceed. */
const p95 = (xs: readonly number[]) => sorted(xs)[Math.ceil(0.95 * xs.length) - 1]!;

/** Did the browser hold the page back, as it does behind another window, though it calls it visible? Then frames are far apart for a while and this thread has
 *  nothing to do in between. One long frame is a stutter, and a slow machine's thread is busy: both count. */
function heldBack(frames: FrameRun["frames"]): boolean {
  let [idle, before] = [0, 0];
  for (const f of frames) {
    // (A gap is filled by the frame before it and by the messages since, which are in this one's time.)
    idle = f.interval >= FRAME_TEST.heldGapMs && before + f.main < f.interval / 2 ? idle + f.interval : 0;
    if (idle >= 1000 * FRAME_TEST.heldS) return true;
    before = f.main;
  }
  return false;
}

export function frameStats(r: FrameRun): FrameStats | null {
  if (r.hidden || !r.frames.length || heldBack(r.frames)) return null;
  const gaps = r.frames.map((f) => f.interval);
  const main = r.frames.map((f) => f.main);
  return {
    frames: gaps.length,
    median: median(gaps),
    p95: p95(gaps),
    worst: Math.max(...gaps),
    onTime: gaps.filter((g) => g <= FRAME_TEST.onTimeMs).length / gaps.length,
    main: median(main),
    mainP95: p95(main),
    held: r.simS / r.realS,
    updates: r.updates / r.realS,
    calls: r.calls,
    triangles: r.triangles,
  };
}

/** Whether a pass is switched off `t` ms into the window: in every second block. */
const offAt = (t: number) => Math.floor(t / 1000 / FRAME_TEST.blockS) % 2 === 1;

export interface PassCost {
  /** Mean time of a frame, drawn to the end (ms): with the pass, without it, and the difference. */
  on: number;
  off: number;
  cost: number;
  /** The same at the 95th percentile: work that comes in bursts. */
  costP95: number;
}

export function passCost(r: FrameRun): PassCost | null {
  if (r.hidden || heldBack(r.frames)) return null;
  const kept = r.frames.filter((f) => (f.t / 1000) % FRAME_TEST.blockS >= FRAME_TEST.blockSkipS);
  const [on, off] = [false, true].map((w) => kept.filter((f) => offAt(f.t) === w).map((f) => f.main)) as [number[], number[]];
  if (!on.length || !off.length) return null;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return { on: mean(on), off: mean(off), cost: mean(on) - mean(off), costP95: p95(on) - p95(off) };
}

/** How much of this thread's time a profile found: ms a frame in the page's code by its samples, and by the test's own timers. */
export function traceShare(r: FrameRun): { found: number; timed: number } | null {
  if (!r.trace?.samples.length || !r.frames.length) return null;
  const inside = r.trace.samples.filter((s) => s.stackId !== undefined).length / r.trace.samples.length;
  return { found: (inside * 1000 * r.realS) / r.frames.length, timed: r.frames.reduce((a, f) => a + f.main, 0) / r.frames.length };
}

/** What a page sends back. */
export interface FrameReport {
  gpu: string | null;
  window: { w: number; h: number; dpr: number };
  /** From opening the page to the first picture (ms). */
  loadMs: number;
  /** Bytes at the end: this thread's heap, all threads' memory (null where the browser doesn't tell), and the graphics card's textures. */
  memory: { heap: number | null; all: number | null; gpu: number };
  /** The look-only city's tiles and their buffers. */
  city: ReturnType<SimRenderer["testing"]["cityStats"]>;
  runs: FrameRun[];
}

// ---------------------------------------------------------------------------------------------
// The page

/** The app, as the test drives it: through the panel's own controls. */
export interface FrameTestApp {
  sim: { readonly time: number; readonly resetting: boolean; readonly params: Readonly<TornadoParams>; setParams(p: Partial<TornadoParams>): void };
  panel: { speed: number; restart(): void; spawn(): void };
  view: SimRenderer;
  storm: { readonly params: typeof StormParams; startPose(): Pose | null };
  /** Draw at the High tier. */
  high(): void;
  /** The look-only city all round. */
  city(): void;
}

export interface FrameTest {
  /** The storm for the sim's worker. */
  readonly run: { seed: number; start: { x: number; z: number }; params: TornadoParams; town?: TownId };
  /** Work on this thread between frames (a message from the sim): counted to the next frame. */
  time(work: () => void): void;
  /** One animation frame: `draw` is the app's. */
  frame(now: number, draw: (now: number) => void): void;
  /** Run the schedule and send the figures. */
  start(app: FrameTestApp): Promise<void>;
}

export function createFrameTest(): FrameTest {
  const asked = new URLSearchParams(location.search);
  const [passes, profile, city] = [asked.has("passes"), asked.has("profile"), asked.has("city")];
  const town = (asked.get("town") as TownId | null) ?? undefined;
  let app: FrameTestApp | null = null;
  let last: number | null = null;
  let between = 0;
  let hidden = document.visibilityState === "hidden";
  let drain = false;
  let over = false;
  let loadMs = 0;
  let onFrame: ((f: { now: number; interval: number; main: number }) => void) | null = null;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hidden = true;
  });
  const note = document.createElement("div");
  note.style.cssText = "position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:2000;padding:4px 10px;border-radius:4px;background:#0b0e12;color:#cfd6de;font:12px system-ui";

  /** Resolves at the first frame for which `ready` holds. */
  const until = (ready: (now: number) => boolean) =>
    new Promise<number>((done) => {
      onFrame = ({ now }) => {
        if (!ready(now)) return;
        onFrame = null;
        done(now);
      };
    });
  /** Switch a pass or a part of the town off, and on again. */
  const setPass = (a: FrameTestApp, id: FramePass, off: boolean) => {
    const p = a.storm.params;
    if (id === "storm") p.enabled = !off;
    else if (id === "volume" || id === "tornado" || id === "grids" || id === "sky" || id === "precip") p.skip[id] = off;
    else a.view.testing.skip(id satisfies ScenePart, off);
  };

  const measure = async (a: FrameTestApp, r: PlannedRun): Promise<FrameRun> => {
    a.view.testing.setBuffer(r.size === "reference" ? FRAME_TEST.size : null);
    a.panel.speed = FRAME_TEST.warmSpeed;
    a.panel.restart();
    a.panel.spawn();
    await until(() => !a.sim.resetting && a.sim.time >= TEST_RUN.from - FRAME_TEST.settleS && a.sim.time < TEST_RUN.from);
    a.panel.speed = r.speed;
    const pose = r.view === "street" || r.view === "above" ? FRAME_TEST[r.view] : r.view === "moves" ? movesPose(0) : r.view === "chaser" ? a.storm.params.chaserView!() : a.storm.startPose()!;
    a.view.setView(pose.position, pose.target);
    drain = !!r.pass;
    // Once off and on before the window, so that what is built for either is there.
    if (r.pass) {
      setPass(a, r.pass, true);
      await until(() => a.sim.time >= TEST_RUN.from - FRAME_TEST.settleS / 2);
      setPass(a, r.pass, false);
    }
    const t0 = await until(() => a.sim.time >= TEST_RUN.from);
    const s0 = a.sim.time;
    a.view.testing.takeDrawStats();
    hidden = document.visibilityState === "hidden";
    const frames: FrameRun["frames"] = [];
    const profiler = profile ? new Profiler({ sampleInterval: 10, maxBufferSize: 20_000 }) : null;
    let [calls, triangles, off, updates, state] = [0, 0, false, 0, s0];
    const end = await new Promise<number>((done) => {
      onFrame = ({ now, interval, main }) => {
        frames.push({ t: now - t0, interval, main });
        const d = a.view.testing.takeDrawStats();
        calls += d.calls;
        triangles += d.triangles;
        if (a.sim.time !== state) {
          state = a.sim.time;
          updates++;
        }
        if (r.view === "moves") {
          const p = movesPose((now - t0) / 1000);
          a.view.setView(p.position, p.target);
        }
        if (r.pass && offAt(now - t0) !== off) setPass(a, r.pass, (off = !off));
        if (a.sim.time < TEST_RUN.to) return;
        onFrame = null;
        done(now);
      };
    });
    if (r.pass) setPass(a, r.pass, false);
    drain = false;
    const trace = profiler ? { trace: await profiler.stop() } : {};
    return { ...r, ...trace, frames, hidden, calls: calls / frames.length, triangles: triangles / frames.length, simS: a.sim.time - s0, realS: (end - t0) / 1000, updates };
  };

  const memory = async (view: SimRenderer): Promise<FrameReport["memory"]> => {
    const p = performance as Performance & { memory?: { usedJSHeapSize: number }; measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }> };
    const all = await Promise.race([p.measureUserAgentSpecificMemory?.().then((m) => m.bytes).catch(() => null) ?? null, new Promise<null>((r) => setTimeout(() => r(null), 30_000))]);
    return { heap: p.memory?.usedJSHeapSize ?? null, all, gpu: view.gpuBytes() };
  };

  return {
    run: { seed: TEST_RUN.seed, start: TEST_RUN.start, params: TEST_RUN.params, ...(town ? { town } : {}) },
    time(work) {
      const t0 = performance.now();
      work();
      between += performance.now() - t0;
    },
    frame(now, draw) {
      // (Finished: nothing more is drawn, so the page is quiet for whatever is measured next.)
      if (over) return;
      const t0 = performance.now();
      draw(now);
      if (!loadMs || drain) app?.view.testing.finish();
      if (!loadMs) loadMs = performance.now();
      const main = between + performance.now() - t0;
      between = 0;
      const interval = last === null ? 0 : now - last;
      last = now;
      onFrame?.({ now, interval, main });
    },
    async start(a) {
      app = a;
      a.high();
      if (city) a.city();
      document.body.append(note);
      // (The cloud base is the storm's above it, as in the app.)
      a.sim.setParams({ ...TEST_RUN.params, cloudBase: a.sim.params.cloudBase });
      const plan = frameSchedule(passes, city, !!town, asked.get("views")?.split(",") ?? []).filter((r) => !profile || (r.size === "reference" && r.speed === 1));
      const runs: FrameRun[] = [];
      for (const r of plan) {
        note.textContent = `Frame test, ${runs.length + 1} of ${plan.length}. Please leave this page in view.`;
        runs.push(await measure(a, r));
      }
      a.panel.speed = 0;
      note.textContent = "Frame test: sending the figures…";
      const report: FrameReport = { gpu: a.view.gpuName(), window: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio }, loadMs, memory: await memory(a.view), city: a.view.testing.cityStats(), runs };
      const { next } = (await (await fetch("/figures", { method: "POST", body: JSON.stringify({ page: location.pathname, report }) })).json()) as { next: string | null };
      over = true;
      if (next) location.replace(next);
      else note.textContent = "Frame test done. You can close this page.";
    },
  };
}
