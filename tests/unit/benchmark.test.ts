/**
 * Spec 18 — benchmark. Short windows keep these fast; the full scenes run in `npm run bench`.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { BENCH_BUDGET, BENCH_FLAG, BENCH_SCENES, budgetUse, compareReports, machine, minOfRuns, runScene, SECTIONS } from "../../src/bench/bench";
import type { BenchReport, SceneResult } from "../../src/bench/bench";
import { DEBRIS } from "../../src/config/debris";
import { HeavyEngine } from "../../src/sim/heavyEngine";
import { createSim } from "../../src/sim/loop";
import { initRapier } from "../../src/sim/structureWorld";
import { recordHeavy, replayHeavy } from "../../scripts/heavy-replay";
import { QUICK_PASS } from "../harness/runPassthrough";

const SHORT = { warmupS: 0.5, measureS: 0.5 };
const scene = (id: string) => BENCH_SCENES.find((s) => s.id === id)!;

describe("Spec 18 — benchmark", () => {
  test("BENCH-01: exactly two seeded scenes; a scene run twice gives the same fingerprint", () => {
    expect(BENCH_SCENES.map((s) => s.id)).toEqual(["ef4-town", "detail-core"]);
    for (const s of BENCH_SCENES) expect(Number.isInteger(s.seed)).toBe(true);
    for (const s of BENCH_SCENES) expect(runScene(s, SHORT).fingerprint).toBe(runScene(s, SHORT).fingerprint);
  }, 300000);

  test("BENCH-02: the timing hook changes no physics", () => {
    for (const s of BENCH_SCENES) expect(runScene(s, { ...SHORT, timing: false }).fingerprint).toBe(runScene(s, SHORT).fingerprint);
  }, 300000);

  test("BENCH-03: steps in the window, every section ≥ 0 and summing to the total; detail only in detail-core", () => {
    for (const s of BENCH_SCENES) {
      const r = runScene(s, SHORT);
      expect(r.steps).toBe(Math.round(SHORT.measureS / SIM_DEFAULTS.dt));
      for (const k of ["total", ...SECTIONS] as const) expect(r.ms[k]).toBeGreaterThanOrEqual(0);
      const sum = SECTIONS.reduce((a, k) => a + r.ms[k], 0);
      expect(Math.abs(sum - r.ms.total)).toBeLessThan(1e-9 + r.ms.total * 1e-9);
      expect(r.ms.total).toBeGreaterThan(0);
      if (s.detail) {
        expect(r.counts.detailed).toBeGreaterThan(0);
        expect(r.ms.detail).toBeGreaterThan(0);
      } else expect(r.counts.detailed).toBe(0);
    }
  }, 300000);

  const result = (id: string, ms: Partial<SceneResult["ms"]>, fingerprint = "aaaa"): SceneResult => ({
    id,
    steps: 2400,
    ms: { total: 10, damage: 2, debris: 3, heavy: 1, detail: 3, other: 1, ...ms },
    counts: { flying: 0, resting: 0, heavy: 0, damaged: 0, detailed: 0 },
    fingerprint,
  });
  const report = (scenes: SceneResult[], cpu = "cpu"): BenchReport => ({ version: 1, commit: "x", date: "2026-11-26T00:00:00Z", machine: { cpu, cores: 8, node: "v1" }, runs: 2, scenes });

  test("BENCH-04: changes in ms and percent; flags exactly >10% and >0.05 ms slower; reports physics and machine changes", () => {
    const base = report([result("ef4-town", {}), result("detail-core", { debris: 0.2 })]);
    const now = report([result("ef4-town", { total: 11.2, damage: 2.19, heavy: 1.06 }, "bbbb"), result("detail-core", { debris: 0.24 })], "other cpu");
    const c = compareReports(base, now);
    const at = (s: string, k: string) => c.changes.find((x) => x.scene === s && x.section === k)!;
    expect(at("ef4-town", "total").deltaMs).toBeCloseTo(1.2, 9);
    expect(at("ef4-town", "total").change).toBeCloseTo(0.12, 9);
    // total +12% and +1.2 ms: flagged. damage +9.5%: not. heavy +6%: not. detail-core debris +20% but +0.04 ms: below the noise floor.
    expect(c.flagged.map((x) => `${x.scene}/${x.section}`)).toEqual(["ef4-town/total"]);
    expect(at("detail-core", "debris").change).toBeGreaterThan(BENCH_FLAG.fraction);
    expect(c.physicsChanged).toEqual(["ef4-town"]);
    expect(c.machineChanged).toBe(true);
    expect(compareReports(base, base).flagged).toEqual([]);
  });

  test("BENCH-05: a saved baseline carries report, commit, date, machine and Node version, and reads back the same", () => {
    const r = { ...report([result("ef4-town", {})]), machine: machine(), commit: "abc1234" };
    expect(r.machine.node).toBe(process.version);
    expect(r.machine.cores).toBeGreaterThan(0);
    const dir = mkdtempSync(join(tmpdir(), "bench-"));
    const p = join(dir, "baseline.json");
    writeFileSync(p, JSON.stringify(r, null, 2));
    const back = JSON.parse(readFileSync(p, "utf8")) as BenchReport;
    expect(back).toEqual(r);
    for (const k of ["commit", "date", "machine", "scenes"] as const) expect(back[k]).toBeDefined();
    // The CLI writes exactly this shape (scripts/bench.ts).
    const cli = readFileSync(join(import.meta.dirname, "../../scripts/bench.ts"), "utf8");
    expect(cli).toMatch(/writeFileSync\(baselinePath, JSON\.stringify\(report/);
  });

  test("BENCH-06: budgets per thread group: sim = damage + debris + other, heavy, detail (only where there's a detail zone); over when above", () => {
    const r = report([result("ef4-town", { damage: 1.5, debris: 1.6, other: 0.3, heavy: 4.5, detail: 0 }), result("detail-core", { damage: 2, debris: 2, other: 0.1, detail: 3 })]);
    const use = budgetUse(r);
    const at = (s: string, g: string) => use.find((u) => u.scene === s && u.group === g);
    expect(at("ef4-town", "sim")!.ms).toBeCloseTo(3.4, 9);
    expect(at("ef4-town", "sim")!.over).toBe(false);
    expect(at("ef4-town", "heavy")!.over).toBe(true);
    expect(at("ef4-town", "detail")).toBeUndefined();
    expect(at("detail-core", "sim")!.over).toBe(true);
    expect(at("detail-core", "detail")!.budget).toBe(BENCH_BUDGET.detail.ms);
    // Every section but the total is in exactly one group.
    const grouped = Object.values(BENCH_BUDGET).flatMap((g) => [...g.sections]).sort();
    expect(grouped).toEqual([...SECTIONS].sort());
  });

  test("BENCH-07: A/B runs combine as the minimum per section, refuse runs whose physics differ, and compare like a baseline", () => {
    const a = minOfRuns([result("ef4-town", { total: 12, damage: 3 }), result("ef4-town", { total: 11, damage: 3.5 })]);
    expect(a.ms.total).toBe(11);
    expect(a.ms.damage).toBe(3);
    expect(() => minOfRuns([result("ef4-town", {}), result("ef4-town", {}, "bbbb")])).toThrow(/not deterministic/);
    const b = minOfRuns([result("ef4-town", { total: 9, damage: 2 })]);
    const c = compareReports(report([a]), report([b]));
    expect(c.changes.find((x) => x.section === "total")!.deltaMs).toBeCloseTo(-2, 9);
    expect(c.flagged).toEqual([]);
    // The CLI interleaves the two checkouts and alternates which runs first (scripts/bench-ab.ts).
    const cli = readFileSync(join(import.meta.dirname, "../../scripts/bench-ab.ts"), "utf8");
    expect(cli).toMatch(/\["b", "a"\]/);
    expect(cli).toMatch(/minOfRuns/);
  });

  test("BENCH-08: what a pass sends the heavy engine, recorded once, plays back to the same results every time, and to others when it differs", async () => {
    await initRapier();
    const { step } = HeavyEngine.prototype;
    const kit = { HeavyEngine, makeSim: () => createSim({}, 3, QUICK_PASS), every: DEBRIS.stepInterval, dt: SIM_DEFAULTS.dt };
    const messages = recordHeavy(kit, 3);
    expect(HeavyEngine.prototype.step).toBe(step); // left as it was
    const a = replayHeavy(kit, messages, 60);
    expect(a.messages).toBe(messages.length);
    expect(a.messages).toBeGreaterThan(60);
    expect(a.bodies).toBeGreaterThan(20);
    expect(a.ms).toBeGreaterThan(0);
    const parts = Object.values(a.parts).reduce((x, y) => x + y, 0);
    expect(parts).toBeGreaterThan(0.5 * a.ms);
    expect(parts).toBeLessThanOrEqual(1.01 * a.ms);
    expect(replayHeavy(kit, messages, 60).fingerprint).toBe(a.fingerprint);
    // One message short: other results.
    expect(replayHeavy(kit, messages.slice(0, -1), 60).fingerprint).not.toBe(a.fingerprint);
  });

  // The queue uses POSIX file locks, so it doesn't run on Windows.
  test.skipIf(process.platform === "win32")("BENCH-09: queued runs take turns in the order they joined, pass their output and exit code through, and free the turn when killed or stopped", async () => {
    const dir = mkdtempSync(join(tmpdir(), "queue-"));
    /** Runs the queue script on a line of its own; `joined` resolves once it is waiting or running. */
    const queue = (...args: string[]) => {
      const child = spawn("python3", [join(import.meta.dirname, "../../scripts/queue.py"), ...args], { env: { ...process.env, QUEUE_DIR: dir } });
      let out = "";
      let err = "";
      const joined = new Promise<void>((ok) => {
        child.stderr.on("data", (d) => { err += d; ok(); });
        child.on("close", () => ok());
      });
      child.stdout.on("data", (d) => (out += d));
      const done = new Promise<{ code: number | null; out: string; err: string }>((ok) => child.on("close", (code) => ok({ code, out, err })));
      return { child, joined, done, out: () => out };
    };
    // A job that notices company: it makes a folder, and only one at a time can.
    const job = (name: string, s: number) => ["--label", name, "--", "sh", "-c", `mkdir "$0/in" || touch "$0/overlap"; sleep ${s}; rmdir "$0/in"; echo ${name} >> "$0/order"`, dir];
    try {
      // In order, with one waiter killed on the way.
      const runs = [];
      for (const [name, s] of [["a", 1], ["b", 0.1], ["killed", 0.1], ["c", 0.1]] as const) {
        const r = queue(...job(name, s));
        await r.joined;
        runs.push({ name, ...r });
      }
      expect((await queue("status").done).out).toMatch(/running: a[^]*1\. b[^]*2\. killed[^]*3\. c/);
      runs[2]!.child.kill("SIGKILL");
      await Promise.all(runs.map((r) => r.done));
      expect(readFileSync(join(dir, "order"), "utf8")).toBe("a\nb\nc\n");

      // All at once.
      const many = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => queue(...job(`m${i}`, 0.05)).done));
      expect(many.map((r) => r.code)).toEqual([0, 0, 0, 0, 0, 0]);
      expect(existsSync(join(dir, "overlap"))).toBe(false);

      // Output and exit code; a run inside a run doesn't wait for itself.
      const script = join(import.meta.dirname, "../../scripts/queue.py");
      const inner = await queue("--label", "outer", "--", "sh", "-c", `python3 "$0" --label inner -- echo two words; exit 7`, script).done;
      expect(inner.out).toBe("two words\n");
      expect(inner.code).toBe(7);

      // Stopped: what it started goes too, and the turn is free.
      const long = queue("--label", "long", "--", "sh", "-c", "sleep 60 & echo $!; wait");
      while (!long.out()) await new Promise((ok) => setTimeout(ok, 20));
      long.child.kill("SIGTERM");
      expect((await long.done).code).toBe(143);
      expect(() => process.kill(Number(long.out()), 0)).toThrow();
      expect((await queue("status").done).out).toBe("running: nothing\nwaiting: nobody\n");

      // A label is required, so that the others can see whose run it is.
      expect((await queue("--", "true").done).code).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
});
