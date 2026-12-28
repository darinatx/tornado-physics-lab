/**
 * Benchmark (Spec 18): three seeded scenes, ms per physics step by section, compared with a saved
 * baseline. Physics only; engines in-process.
 */
import { cpus } from "node:os";
import { MessageChannel, receiveMessageOnPort } from "node:worker_threads";
import { SIM_DEFAULTS } from "../config/sim";
import { createLocalBackend } from "../sim/detailBackend";
import { createSim } from "../sim/loop";
import type { Sim } from "../sim/loop";
import { SimHost, transferables } from "../sim/simMirror";
import { hostServices } from "../sim/simServices";
import { newStepTiming } from "../sim/types";
import type { SimTaps, StepTiming } from "../sim/types";
import { BENCH_ENGINES, BENCH_FOCUS, BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from "./scenes";
import type { BenchScene } from "./scenes";

export * from "./scenes";

/** Errors from shutting a scene's sim down (BL-013), reported, not fatal. */
export const disposeErrors: string[] = [];

/** Flag thresholds (CLAUDE.md rule 9; noise floor). */
export const BENCH_FLAG = { fraction: 0.1, ms: 0.05 } as const;

export const SECTIONS = ["damage", "debris", "heavy", "detail", "other"] as const;
export type Section = (typeof SECTIONS)[number];

/** Beside the sections and outside their sum, ms per physics step (v1.13): the work by the thread that does it in the app. */
export interface Beside {
  /** Of `heavy` and `detail`, what the sim's own thread does: looking for changes, making up a step, applying results. */
  handover: number;
  /** Of `heavy`, the engine's own time (the rest is handover). */
  heavyEngine: number;
  /** The storm recorder, and packing and sending the app's frame. */
  app: number;
  /** The slowest of the detail engines, step by step. */
  slowest: number;
}
export const BESIDE = ["handover", "heavyEngine", "app", "slowest"] as const satisfies readonly (keyof Beside)[];

export interface SceneResult {
  id: string;
  steps: number;
  /** ms per physics step. */
  ms: Record<Section | "total", number>;
  /** (Missing in results from before v1.13.) */
  beside?: Beside;
  counts: { flying: number; resting: number; heavy: number; damaged: number; detailed: number; typed: number; vehicles: number; poles: number; engines: number };
  fingerprint: string;
}

/** The value that a share `q` of a list is under (the 95th percentile: 0.95). */
export function quantile(list: readonly number[], q: number): number {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
}

/** FNV-1a over a string: a short, stable fingerprint. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** What the app's sim worker runs beside the steps (Spec 08 v1.11): the storm recorder, and the frame packed and sent. */
function appHost(sim: Sim, timing: StepTiming): { advance(dt: number): void; ms: number } {
  const { observe } = sim;
  // The recorder works inside the steps: its time is set aside, so that the sections stay the physics alone.
  sim.observe = (taps) => {
    const timed = Object.fromEntries(
      Object.entries(taps).map(([k, f]) => [
        k,
        (...a: unknown[]) => {
          const t0 = performance.now();
          (f as (...a: unknown[]) => void)(...a);
          timing.aside += performance.now() - t0;
        },
      ]),
    );
    return observe.call(sim, timed as SimTaps);
  };
  const host = new SimHost(sim, hostServices(sim));
  const { port1, port2 } = new MessageChannel();
  const out = {
    ms: 0,
    advance(dt: number) {
      const steps = timing.total;
      const t0 = performance.now();
      const frame = host.handle({ type: "advance", dt })!;
      port1.postMessage(frame, transferables(frame) as ArrayBuffer[]);
      out.ms += performance.now() - t0 - (timing.total - steps);
      // (Reading it is the main thread's work.)
      receiveMessageOnPort(port2);
    },
  };
  return out;
}

export interface RunOptions {
  warmupS?: number;
  measureS?: number;
  timing?: boolean;
  multiVortex?: boolean;
  lofting?: boolean;
  /** Detail engines (default BENCH_ENGINES). */
  engines?: number;
  /** Run the app's work beside the steps too (default: with the timing hook). */
  app?: boolean;
}

export function runScene(scene: BenchScene, o: RunOptions = {}): SceneResult {
  const warm = o.warmupS ?? BENCH_WARMUP_S;
  const meas = o.measureS ?? BENCH_MEASURE_S;
  const engines = scene.detail ? (o.engines ?? BENCH_ENGINES) : 0;
  const timing = newStepTiming();
  const sim = createSim(
    // Spec 18 v1.5: the storm's ground winds on (Spec 11 v2.0), straight tracks kept
    { town: scene.town, start: sceneStart(scene), stormWinds: true, multiVortex: o.multiVortex ?? true, lofting: o.lofting ?? true, ...(o.timing === false ? {} : { timing }) },
    scene.seed,
    scene.params,
    engines ? (_s, b) => createLocalBackend(b, engines) : undefined,
  );
  const app = o.timing !== false && o.app !== false ? appHost(sim, timing) : null;
  if (scene.detail) sim.setDetailFocus(BENCH_FOCUS);
  const chunk = 1 / 60;
  const advanceTo = (t: number) => {
    while (sim.time < t - 1e-9) (app ?? sim).advance(Math.min(chunk, t - sim.time));
  };
  advanceTo(warm);
  const before: StepTiming = { ...timing };
  const appBefore = app?.ms ?? 0;
  advanceTo(warm + meas);
  const steps = timing.steps - before.steps;
  const per = (k: keyof StepTiming) => (steps > 0 ? (timing[k] - before[k]) / steps : 0);
  const sec = { damage: per("damage"), debris: per("debris"), heavy: per("heavy"), detail: per("detail") };
  const total = per("total");
  const other = Math.max(0, total - sec.damage - sec.debris - sec.heavy - sec.detail);
  const beside: Beside = {
    handover: Math.max(0, sec.heavy + sec.detail - per("heavyEngine") - per("detailEngine")),
    heavyEngine: per("heavyEngine"),
    app: app && steps > 0 ? (app.ms - appBefore) / steps : 0,
    slowest: per("slowest"),
  };
  const pieces = sim.debris.pieces;
  const flying = pieces.filter((p) => !p.resting).length;
  const heavyN = pieces.filter((p) => p.rigid).length;
  const poses: number[] = [];
  for (const [i, h] of [...sim.detail.houses].sort((a, b) => a[0] - b[0])) {
    poses.push(i);
    for (let k = 0; k < h.poses.length; k += 7) poses.push(Math.round(h.poses[k]! * 1000), Math.round(h.poses[k + 1]! * 1000), Math.round(h.poses[k + 2]! * 1000));
  }
  const fingerprint = hash(
    JSON.stringify([sim.snapshot.damageHistogram, sim.snapshot.debris, sim.world.buildings.map((b) => b.dod), pieces.length, poses]),
  );
  const result: SceneResult = {
    id: scene.id,
    steps: o.timing === false ? Math.round(meas / SIM_DEFAULTS.dt) : steps,
    ms: { total: total, ...sec, other },
    beside,
    counts: {
      flying,
      resting: pieces.length - flying,
      heavy: heavyN,
      damaged: sim.world.buildings.filter((b) => b.dod > 0).length,
      detailed: sim.detail.houses.size,
      typed: sim.world.blocks.length,
      vehicles: sim.world.vehicles?.specs.length ?? 0,
      poles: sim.world.poles?.specs.length ?? 0,
      engines,
    },
    fingerprint,
  };
  try {
    sim.dispose();
  } catch (e) {
    // Freeing a detail-zone Rapier world after a full core passage can throw a borrow error
    // (BL-013); the measurement is complete, so it only leaks this run's worlds.
    disposeErrors.push(`${scene.id}: ${(e as Error).message}`);
  }
  return result;
}

export interface BenchReport {
  version: 1;
  commit: string;
  date: string;
  machine: { cpu: string; cores: number; node: string };
  runs: number;
  scenes: SceneResult[];
}

/** Runs of one scene combined: each figure is the minimum over the runs (noise only adds). The
 *  runs must have the same physics (fingerprint). */
export function minOfRuns(runs: readonly SceneResult[]): SceneResult {
  if (!runs.length) throw new Error("no runs");
  const best: SceneResult = { ...runs[0]!, ms: { ...runs[0]!.ms }, ...(runs[0]!.beside ? { beside: { ...runs[0]!.beside } } : {}) };
  for (const res of runs.slice(1)) {
    if (res.id !== best.id) throw new Error(`runs of different scenes: ${best.id}, ${res.id}`);
    if (res.fingerprint !== best.fingerprint) throw new Error(`${best.id}: runs differ (not deterministic)`);
    for (const k of ["total", ...SECTIONS] as const) best.ms[k] = Math.min(best.ms[k], res.ms[k]);
    if (best.beside && res.beside) for (const k of BESIDE) best.beside[k] = Math.min(best.beside[k], res.beside[k]);
  }
  return best;
}

/** Run the scenes `runs` times; each figure is the minimum over the runs (noise only adds). */
export function runBench(o: { runs?: number; scenes?: readonly string[]; commit?: string; log?: (s: string) => void } = {}): BenchReport {
  const runs = Math.max(1, o.runs ?? 2);
  const scenes = BENCH_SCENES.filter((s) => !o.scenes || o.scenes.includes(s.id));
  const out: SceneResult[] = [];
  for (const scene of scenes) {
    const all: SceneResult[] = [];
    for (let r = 0; r < runs; r++) {
      o.log?.(`${scene.id}: run ${r + 1} of ${runs}…`);
      all.push(runScene(scene));
    }
    out.push(minOfRuns(all));
  }
  return { version: 1, commit: o.commit ?? "unknown", date: new Date().toISOString(), machine: machine(), runs, scenes: out };
}

/**
 * Per-step budgets (ms per 1/120 s physics step, Spec 18 v1.3), on the reference machine (the
 * baseline's, an Apple M5). Spec 00's mid-range laptop is taken as half its speed, so these are
 * half of what that laptop may spend. Budgets are grouped by the thread the work runs on in the
 * app (Spec 08 v1.11): the sim worker (town damage and debris, the loop, handing over to the
 * engines, the app's recorder and frame), the heavy-debris worker and the detail-zone workers.
 * The main thread only draws and applies the sim's frames (measured in the browser, not here).
 * `before`: the sections each group counted up to v1.12, shown beside it until Phase 14 is closed.
 */
export const BENCH_BUDGET = {
  /** Sim worker: real time on the mid-range laptop with half of each step spare → 4 ms here. */
  sim: { of: (s: SceneResult, b: Beside) => s.ms.damage + s.ms.debris + s.ms.other + b.handover + b.app, before: ["damage", "debris", "other"], ms: 4 },
  /** Heavy-debris worker: the same → 4 ms per step here. */
  heavy: { of: (_: SceneResult, b: Beside) => b.heavyEngine, before: ["heavy"], ms: 4 },
  /** Detail zone: its engines run side by side and the sim waits for the slowest → 4 ms per step here. */
  detail: { of: (_: SceneResult, b: Beside) => b.slowest, before: ["detail"], ms: 4 },
} as const satisfies Record<string, { of: (s: SceneResult, b: Beside) => number; before: readonly Section[]; ms: number }>;
export type BudgetGroup = keyof typeof BENCH_BUDGET;

export interface BudgetUse {
  scene: string;
  group: BudgetGroup;
  ms: number;
  budget: number;
  over: boolean;
}

/** Each scene's spend per budget group, and whether it's over. `before`: counted as up to v1.12 (all that a result from then has). */
export function budgetUse(r: Pick<BenchReport, "scenes">, way: "now" | "before" = "now"): BudgetUse[] {
  const out: BudgetUse[] = [];
  for (const s of r.scenes)
    for (const g of Object.keys(BENCH_BUDGET) as BudgetGroup[]) {
      const b = BENCH_BUDGET[g];
      if (way === "now" && !s.beside) continue;
      const ms = way === "now" ? b.of(s, s.beside!) : b.before.reduce((a, k) => a + s.ms[k], 0);
      if (g === "detail" && ms === 0) continue;
      out.push({ scene: s.id, group: g, ms, budget: b.ms, over: ms > b.ms });
    }
  return out;
}

export function machine(): BenchReport["machine"] {
  const c = cpus();
  return { cpu: c[0]?.model ?? "unknown", cores: c.length, node: process.version };
}

export interface Change {
  scene: string;
  section: Section | "total" | keyof Beside;
  base: number;
  now: number;
  deltaMs: number;
  /** Fraction (0.1 = 10% slower). */
  change: number;
  flagged: boolean;
}

export interface Comparison {
  changes: Change[];
  flagged: Change[];
  /** Scenes whose physics differs from the baseline's. */
  physicsChanged: string[];
  missing: string[];
  machineChanged: boolean;
}

export function compareReports(base: BenchReport, now: BenchReport): Comparison {
  const changes: Change[] = [];
  const physicsChanged: string[] = [];
  const missing: string[] = [];
  for (const s of now.scenes) {
    const b = base.scenes.find((x) => x.id === s.id);
    if (!b) {
      missing.push(s.id);
      continue;
    }
    if (b.fingerprint !== s.fingerprint) physicsChanged.push(s.id);
    const add = (section: Change["section"], was: number, is: number) => {
      const deltaMs = is - was;
      const change = was > 0 ? deltaMs / was : deltaMs > 0 ? Infinity : 0;
      changes.push({ scene: s.id, section, base: was, now: is, deltaMs, change, flagged: change > BENCH_FLAG.fraction && deltaMs > BENCH_FLAG.ms });
    };
    for (const k of ["total", ...SECTIONS] as const) add(k, b.ms[k], s.ms[k]);
    if (b.beside && s.beside) for (const k of BESIDE) add(k, b.beside[k], s.beside[k]);
  }
  const machineChanged = base.machine.cpu !== now.machine.cpu || base.machine.cores !== now.machine.cores;
  return { changes, flagged: changes.filter((c) => c.flagged), physicsChanged, missing, machineChanged };
}

/** A plain-text table of a report, with the comparison when given. */
export function formatReport(r: BenchReport, cmp?: Comparison): string {
  const lines: string[] = [];
  /** One row per version, one column per figure. */
  const table = <K extends Change["section"]>(id: string, cols: readonly K[], now: (k: K) => number, width: number) => {
    const row = (name: string, cell: (k: K) => string) => lines.push(`  ${name.padEnd(10)} ${cols.map((k) => cell(k).padStart(width)).join(" ")}`);
    const ch = (k: K) => cmp?.changes.find((c) => c.scene === id && c.section === k);
    row("ms/step", (k) => k);
    row("now", (k) => now(k).toFixed(2));
    if (!cmp) return;
    row("baseline", (k) => ch(k)?.base.toFixed(2) ?? "–");
    row("change", (k) => {
      const c = ch(k);
      return c ? `${c.change >= 0 ? "+" : ""}${Number.isFinite(c.change) ? (c.change * 100).toFixed(0) : "∞"}%${c.flagged ? "!" : ""}` : "–";
    });
  };
  for (const s of r.scenes) {
    const scene = BENCH_SCENES.find((x) => x.id === s.id);
    lines.push(`${s.id} — ${scene?.label ?? ""} (${s.steps} steps, fingerprint ${s.fingerprint})`);
    table(s.id, ["total", ...SECTIONS] as const, (k) => s.ms[k], 7);
    if (s.beside) table(s.id, BESIDE, (k) => s.beside![k], 11);
    for (const [name, way] of [["budget", "now"], ["as before", "before"]] as const) {
      const use = budgetUse({ ...r, scenes: [s] }, way);
      if (use.length) lines.push(`  ${name.padEnd(10)} ${use.map((u) => `${u.group} ${u.ms.toFixed(2)}/${u.budget} ms${u.over ? ` (${(u.ms / u.budget).toFixed(1)}× over)` : ""}`).join(", ")}`);
    }
    const c = s.counts;
    lines.push(`  end state: ${c.flying} flying, ${c.resting} resting, ${c.heavy} heavy bodies, ${c.damaged} houses damaged, ${c.detailed} detailed`);
  }
  if (cmp) {
    if (cmp.flagged.length) lines.push(`FLAGGED (>${BENCH_FLAG.fraction * 100}% and >${BENCH_FLAG.ms} ms/step slower): ${cmp.flagged.map((c) => `${c.scene}/${c.section} ${c.base.toFixed(2)} → ${c.now.toFixed(2)} ms`).join("; ")}`);
    else lines.push("No section more than 10% slower than the baseline.");
    if (cmp.physicsChanged.length) lines.push(`Physics differs from the baseline (expected after a model change): ${cmp.physicsChanged.join(", ")}`);
    if (cmp.missing.length) lines.push(`Not in the baseline: ${cmp.missing.join(", ")}`);
    if (cmp.machineChanged) lines.push("Different machine from the baseline: timings don't compare.");
  }
  return lines.join("\n");
}
