/**
 * One tornado's pass over part of the mixed town (Spec 23's validation): what the vehicles beside its houses
 * and its power poles went through, any piece, pole or vehicle that crossed a building's standing wall or
 * roof, and what the heavy engine cost. Run as its own process (`streetPasses`), one per pass, side by side.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from "../../src/bench/bench";
import { PRESETS } from "../../src/config/presets";
import { MS_PER_MPH } from "../../src/config/units";
import { efFromDamage } from "../../src/core/damage/building";
import type { Building } from "../../src/core/damage/types";
import { stemProbes } from "../../src/core/trees/debris";
import { windAt } from "../../src/core/wind/windField";
import { supportHeight } from "../../src/core/debris/piece";
import type { Piece } from "../../src/core/debris/piece";
import { touchesVehicle } from "../../src/core/impact/contact";
import type { VehicleBox } from "../../src/core/impact/envelope";
import { createSim } from "../../src/sim/loop";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import type { Tracked } from "../../src/sim/passThrough";
import { initRapier } from "../../src/sim/structureWorld";
import { newStepTiming } from "../../src/sim/types";
import { vehicleFate } from "../../src/sim/vehicles";

export interface StreetPass {
  preset: string;
  x: number;
  z: number;
  /** Radius of the part of town (m). */
  radius: number;
  seed: number;
}

export interface StreetResult {
  pass: StreetPass;
  /** By the EF of the house beside it (−1: no damage): vehicles, moved over 1 m, over on their side or roof. */
  beside: Record<string, { n: number; moved: number; tipped: number }>;
  /** Per pole: highest 10 m open-terrain wind up to each DOD (mph; 0: not reached) and in all, and what broke it. */
  poles: { at: number[]; peak: number; by: string | null }[];
  lofted: number;
  /** Heavy pieces at rest over 0.3 m up with no building, vehicle or other heavy piece at them: what, how high,
   *  and how far from a vehicle that moved. */
  hanging: { what: string; low: number; car: number }[];
  /** Pieces that crossed something standing, by kind. */
  crossed: Record<string, number>;
  /** ms per step of the heavy engine, and in all; most vehicles moving at once. */
  heavyMs: number;
  totalMs: number;
  moving: number;
  wallS: number;
}

/** A vehicle belongs to the house within this of it (m; Schmidlin et al. 2002). */
const BESIDE = 10;

export async function streetPass(pass: StreetPass): Promise<StreetResult> {
  await initRapier();
  const p = PRESETS.find((q) => q.id === pass.preset)!.params;
  const [rMax, speed] = [p.rMax!, p.translationSpeed!];
  const timing = newStepTiming();
  const sim = createSim(
    { town: "mixed", start: { x: pass.x - pass.radius - 3 * rMax, z: pass.z }, stormWinds: true, multiVortex: true, lofting: true, timing, area: { x: pass.x, z: pass.z, radius: pass.radius } },
    pass.seed,
    { ...p, tUp: 1, tMature: 300, heading: 0 },
  );
  const t0 = performance.now();
  const { buildings, blocks } = sim.world;
  const P = sim.world.poles!;
  const V = sim.world.vehicles!;
  const monitor = new PassThroughMonitor(buildings, blocks);
  const poles = P.specs.map(() => ({ at: [0, 0, 0, 0], peak: 0 }));
  let moving = 0;
  const until = (2 * pass.radius + 6 * rMax) / speed;
  for (let n = 0; sim.time < until; n++) {
    sim.advance(1 / 60);
    const tracked: Tracked[] = [];
    for (const q of sim.debris.pieces) {
      if (q.hidden || q.resting) continue;
      const own = { source: q.tree?.pole !== undefined ? "pole" : "debris", label: q.def.label, from: q.sourceId };
      if (q.tree) stemProbes(q.pos, q.q, q.tree.stemLen).forEach((pos, k) => tracked.push({ key: `${q.id}:${k}`, ...own, pos }));
      else tracked.push({ key: `${q.id}`, ...own, pos: q.pos });
    }
    let now = 0;
    V.states.forEach((s, i) => {
      if (s.time === Infinity) return;
      if (s.moving) now++;
      const [x, y, z] = s.pos;
      tracked.push({ key: `v${i}`, source: "vehicle", label: V.specs[i]!.kind, pos: { x, y, z } });
    });
    moving = Math.max(moving, now);
    monitor.observe(sim.time, tracked);
    if (n % 15) continue;
    const s = sim.snapshot.tornado;
    P.specs.forEach((q, i) => {
      const w = windAt({ x: q.x, y: 10, z: q.z }, s, "open");
      const r = poles[i]!;
      r.peak = Math.max(r.peak, Math.hypot(w.x, w.z) / MS_PER_MPH);
      for (let d = 0; d < 4; d++) if (P.states[i]!.dod > d && !r.at[d]) r.at[d] = r.peak;
    });
  }
  const beside: StreetResult["beside"] = {};
  V.specs.forEach((v, i) => {
    // (The survey's cars stood outside, by houses.)
    if (v.place === "garage" || v.place === "stall") return;
    let house: Building | null = null;
    let d = BESIDE;
    for (const b of buildings) {
      const [dx, dz, c, s] = [v.x - b.x, v.z - b.z, Math.cos(b.yaw), Math.sin(b.yaw)];
      const gap = Math.hypot(Math.max(Math.abs(dx * c - dz * s) - b.width / 2, 0), Math.max(Math.abs(dx * s + dz * c) - b.depth / 2, 0));
      if (gap < d) [d, house] = [gap, b];
    }
    if (!house) return;
    const r = (beside[efFromDamage(house.dod, house.cls).ef ?? -1] ??= { n: 0, moved: 0, tipped: 0 });
    r.n++;
    if (V.states[i]!.moved > 1) r.moved++;
    if (V.states[i]!.tipped) r.tipped++;
  });
  const heavy = [...sim.debris.settled, ...sim.debris.pieces.filter((p) => p.resting)].filter((p) => !p.hidden && !p.tree && p.def.mass >= 40);
  const low = (p: Piece) => p.pos.y - supportHeight(p);
  const asBox = (p: Piece): VehicleBox => ({ id: p.id, pos: p.pos, q: p.q, half: { x: p.def.dims[0] / 2, y: p.def.dims[2] / 2, z: p.def.dims[1] / 2 } });
  const cells = new Map<string, Piece[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 15)},${Math.floor(z / 15)}`;
  for (const p of heavy) cells.set(cell(p.pos.x, p.pos.z), [...(cells.get(cell(p.pos.x, p.pos.z)) ?? []), p]);
  const hanging = heavy
    .filter((p) => low(p) > 0.3)
    .filter((p) => ![...buildings, ...blocks].some((b) => Math.hypot(b.x - p.pos.x, b.z - p.pos.z) < Math.hypot(b.width, b.depth) / 2 + 4))
    .filter((p) => !V.near(p.pos.x, p.pos.z, 10).some((v) => touchesVehicle(p, v, 0.2)))
    .filter((p) => ![-15, 0, 15].some((i) => [-15, 0, 15].some((j) => cells.get(cell(p.pos.x + i, p.pos.z + j))?.some((q) => q !== p && touchesVehicle(p, asBox(q), 0.2)))))
    .map((p) => ({ what: p.def.label, low: low(p), car: Math.min(...V.states.map((s, i) => (s.moved > 0.2 ? Math.min(Math.hypot(V.specs[i]!.x - p.pos.x, V.specs[i]!.z - p.pos.z), Math.hypot(s.pos[0] - p.pos.x, s.pos[2] - p.pos.z)) : Infinity))) }));
  const crossed: Record<string, number> = {};
  for (const [k, n] of Object.entries(monitor.summary(3).pieces)) if (!k.endsWith("below ground")) crossed[k] = n as number;
  return {
    pass,
    beside,
    poles: poles.map((q, i) => ({ ...q, by: P.states[i]!.dod >= 4 ? P.states[i]!.by : null })),
    lofted: V.states.filter((s) => vehicleFate(s) === "lofted").length,
    hanging,
    crossed,
    heavyMs: timing.heavy / timing.steps,
    totalMs: timing.total / timing.steps,
    moving,
    wallS: (performance.now() - t0) / 1000,
  };
}

/** ms per physics step of Spec 18's EF4 town pass, over the mixed town: in all, and the heavy engine's (VEH-05). */
export interface TownCost {
  total: number;
  heavy: number;
}

export async function townCost(): Promise<TownCost> {
  await initRapier();
  const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
  const timing = newStepTiming();
  const sim = createSim({ town: "mixed", start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: true, timing }, scene.seed, scene.params);
  while (sim.time < BENCH_WARMUP_S) sim.advance(1 / 60);
  const before = { ...timing };
  while (sim.time < BENCH_WARMUP_S + BENCH_MEASURE_S) sim.advance(1 / 60);
  const steps = timing.steps - before.steps;
  return { total: (timing.total - before.total) / steps, heavy: (timing.heavy - before.heavy) / steps };
}

/** Several passes at once, each in its own process. */
export const streetPasses = (passes: readonly StreetPass[]): Promise<StreetResult[]> => runAll<StreetResult>(passes);

/** The cost, in a process of its own with nothing beside it. */
export const mixedTownCost = async (): Promise<TownCost> => (await runAll<TownCost>(["cost"]))[0]!;

/** Bundled as the app is (Spec 18 v1.2). */
async function runAll<T>(args: readonly unknown[]): Promise<T[]> {
  const repo = join(import.meta.dirname, "..", "..");
  const dir = mkdtempSync(join(tmpdir(), "tornado-street-"));
  const out = join(dir, "pass.mjs");
  execFileSync(join(repo, "node_modules", ".bin", "esbuild"), [join(repo, "tests", "harness", "streetPassRun.ts"), "--bundle", "--platform=node", "--format=esm", "--target=es2022", `--outfile=${out}`, "--log-level=error", `--define:__APP_VERSION__="test"`]);
  try {
    return await Promise.all(
      args.map(
        (p) =>
          new Promise<T>((done, fail) => {
            const c = spawn(process.execPath, [out, JSON.stringify(p)]);
            let text = "";
            let err = "";
            c.stdout.on("data", (d) => (text += d));
            c.stderr.on("data", (d) => (err += d));
            c.on("close", (code) => (code === 0 ? done(JSON.parse(text.trim().split("\n").pop()!) as T) : fail(new Error(err || `exit ${code}`))));
          }),
      ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
