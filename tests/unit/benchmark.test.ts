/**
 * Spec 18 — benchmark. Short windows keep these fast; the full scenes run in `npm run bench`.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { BENCH_BUDGET, BENCH_FLAG, BENCH_SCENES, budgetUse, compareReports, formatReport, machine, minOfRuns, runScene, sceneStart, SECTIONS } from "../../src/bench/bench";
import type { BenchReport, BenchScene, SceneResult } from "../../src/bench/bench";
import { DEBRIS } from "../../src/config/debris";
import { HeavyEngine } from "../../src/sim/heavyEngine";
import { createSim } from "../../src/sim/loop";
import { initRapier } from "../../src/sim/structureWorld";
import { COMPARE, judge } from "../../src/bench/compare";
import type { Figures } from "../../src/bench/compare";
import { DETAIL } from "../../src/config/structure";
import { createLocalBackend } from "../../src/sim/detailBackend";
import { DetailEngine } from "../../src/sim/detailZone";
import { recordDetail, replayDetail } from "../../scripts/detail-replay";
import { recordHeavy, replayHeavy } from "../../scripts/heavy-replay";
import { checks, look } from "../../scripts/same-run-kit";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import { QUICK_PASS } from "../harness/runPassthrough";
import plainConfig from "../../vite.config";
import timingConfig from "../../vitest.timing.config";

const SHORT = { warmupS: 0.2, measureS: 0.2 }; // (the core stands over houses from the first step: BENCH-03 checks)
const scene = (id: string) => BENCH_SCENES.find((s) => s.id === id)!;
/** Each scene's short run with the timing hook, once for the tests that read it. */
const timed = new Map<string, SceneResult>();
const timedRun = (s: BenchScene): SceneResult => timed.get(s.id) ?? timed.set(s.id, runScene(s, SHORT)).get(s.id)!;

describe("Spec 18 — benchmark", () => {
  // Run twice, once with the hook and once without: the same result shows that a run repeats, and that neither the hook nor
  // the app's work beside the sim (recorder and frame, only in the timed run) touches it.
  test("BENCH-01, BENCH-02: exactly three seeded scenes; a scene run twice gives the same fingerprint, with the timing hook or without", () => {
    expect(BENCH_SCENES.map((s) => s.id)).toEqual(["ef4-town", "detail-core", "mixed-ef4"]);
    for (const s of BENCH_SCENES) expect(Number.isInteger(s.seed)).toBe(true);
    for (const s of BENCH_SCENES) expect(runScene(s, { ...SHORT, timing: false }).fingerprint).toBe(timedRun(s).fingerprint);
  }, 300000);

  test("BENCH-03: steps in the window, every section ≥ 0 and summing to the total; detail only in detail-core", () => {
    for (const s of BENCH_SCENES) {
      const r = timedRun(s);
      expect(r.steps).toBe(Math.round(SHORT.measureS / SIM_DEFAULTS.dt));
      for (const k of ["total", ...SECTIONS] as const) expect(r.ms[k]).toBeGreaterThanOrEqual(0);
      const sum = SECTIONS.reduce((a, k) => a + r.ms[k], 0);
      expect(Math.abs(sum - r.ms.total)).toBeLessThan(1e-9 + r.ms.total * 1e-9);
      expect(r.ms.total).toBeGreaterThan(0);
      expect(r.counts.damaged).toBeGreaterThan(20);
      if (s.detail) {
        expect(r.counts.detailed).toBeGreaterThan(0);
        expect(r.ms.detail).toBeGreaterThan(0);
      } else expect(r.counts.detailed).toBe(0);
    }
  }, 300000);

  test("BENCH-10: mixed-ef4 is ef4-town's storm over the mixed town, with typed buildings, vehicles and poles; detail-core gives the same with four engines as with one", () => {
    const { id: _a, label: _b, town, ...mixed } = scene("mixed-ef4");
    const { id: _c, label: _d, town: houses, ...plain } = scene("ef4-town");
    expect([town, houses, scene("detail-core").town]).toEqual(["mixed", "houses", "houses"]);
    expect(mixed).toEqual(plain);
    expect(sceneStart(scene("mixed-ef4"))).toEqual(sceneStart(scene("ef4-town")));
    const { counts } = timedRun(scene("mixed-ef4"));
    for (const k of ["typed", "vehicles", "poles"] as const) expect(counts[k], k).toBeGreaterThan(0);
    for (const k of ["typed", "vehicles", "poles"] as const) expect(timedRun(scene("ef4-town")).counts[k], k).toBe(0);
    const core = timedRun(scene("detail-core"));
    expect(core.counts.engines).toBe(4);
    expect(runScene(scene("detail-core"), { ...SHORT, engines: 1 }).fingerprint).toBe(core.fingerprint);
  }, 300000);

  test("BENCH-12: handover, app and slowest are at least 0 and outside the total; handover at most heavy + detail; slowest at most detail, and 0 without a detail zone", () => {
    for (const s of BENCH_SCENES) {
      const { ms, beside } = timedRun(s);
      for (const [k, v] of Object.entries(beside!)) expect(v, `${s.id} ${k}`).toBeGreaterThanOrEqual(0);
      expect(beside!.app).toBeGreaterThan(0);
      expect(beside!.handover).toBeGreaterThan(0);
      expect(beside!.handover).toBeLessThanOrEqual(ms.heavy + ms.detail);
      expect(beside!.heavyEngine).toBeLessThanOrEqual(ms.heavy);
      if (s.detail) expect(beside!.slowest).toBeGreaterThan(0);
      else expect(beside!.slowest).toBe(0);
      expect(beside!.slowest).toBeLessThanOrEqual(ms.detail);
      // (Outside the total: BENCH-03 has the sections alone summing to it.)
    }
  }, 300000);

  const result = (id: string, ms: Partial<SceneResult["ms"]>, fingerprint = "aaaa", beside?: SceneResult["beside"]): SceneResult => ({
    id,
    steps: 2400,
    ms: { total: 10, damage: 2, debris: 3, heavy: 1, detail: 3, other: 1, ...ms },
    ...(beside ? { beside } : {}),
    counts: { flying: 0, resting: 0, heavy: 0, damaged: 0, detailed: 0, typed: 0, vehicles: 0, poles: 0, engines: 0 },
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

  test("BENCH-06: budgets per thread group: sim = damage + debris + other + handover + app, heavy less its handover, the slowest detail engine (only where there's a detail zone); over when above", () => {
    const r = report([
      result("ef4-town", { damage: 1.5, debris: 1.6, other: 0.3, heavy: 4.5, detail: 0 }, "a", { handover: 0.4, heavyEngine: 4.1, app: 0.1, slowest: 0 }),
      result("detail-core", { damage: 2, debris: 1, other: 0.1, heavy: 1, detail: 9 }, "a", { handover: 0.5, heavyEngine: 0.8, app: 0.5, slowest: 3.5 }),
    ]);
    const at = (s: string, g: string, way?: "before") => budgetUse(r, way).find((u) => u.scene === s && u.group === g);
    expect(at("ef4-town", "sim")!.ms).toBeCloseTo(3.9, 9);
    expect(at("ef4-town", "sim")!.over).toBe(false);
    expect(at("ef4-town", "heavy")!.ms).toBeCloseTo(4.1, 9);
    expect(at("ef4-town", "heavy")!.over).toBe(true);
    expect(at("ef4-town", "detail")).toBeUndefined();
    expect(at("detail-core", "sim")!.over).toBe(true);
    expect(at("detail-core", "detail")!.ms).toBeCloseTo(3.5, 9);
    expect(at("detail-core", "detail")!.over).toBe(false);
    expect(at("detail-core", "detail")!.budget).toBe(BENCH_BUDGET.detail.ms);
    // The way it was counted up to v1.12, shown beside it until Phase 14 is closed: every section in exactly one group.
    expect(at("ef4-town", "sim", "before")!.ms).toBeCloseTo(3.4, 9);
    expect(at("ef4-town", "heavy", "before")!.ms).toBeCloseTo(4.5, 9);
    expect(at("detail-core", "detail", "before")!.ms).toBeCloseTo(9, 9);
    expect(Object.values(BENCH_BUDGET).flatMap((g) => [...g.before]).sort()).toEqual([...SECTIONS].sort());
    const text = formatReport(r);
    expect(text).toMatch(/budget +sim 3\.90\/4 ms, heavy 4\.10\/4 ms \(1\.0× over\)/);
    expect(text).toMatch(/as before +sim 3\.40\/4 ms, heavy 4\.50\/4 ms/);
    // A result from before v1.13 has only the old way.
    const old = report([result("ef4-town", {})]);
    expect(budgetUse(old)).toEqual([]);
    expect(budgetUse(old, "before")).toHaveLength(3);
  });

  test("BENCH-07: A/B runs combine as the minimum per section, refuse runs whose physics differ, and compare like a baseline", () => {
    const a = minOfRuns([result("ef4-town", { total: 12, damage: 3 }), result("ef4-town", { total: 11, damage: 3.5 })]);
    expect(a.ms.total).toBe(11);
    expect(a.ms.damage).toBe(3);
    expect(() => minOfRuns([result("ef4-town", {}), result("ef4-town", {}, "bbbb")])).toThrow(/not deterministic/);
    const b = minOfRuns([result("ef4-town", { total: 9, damage: 2 })]);
    // The figures beside the sections combine and compare the same way, where both sides have them.
    const beside = { handover: 0.4, heavyEngine: 0.6, app: 0.5, slowest: 2 };
    const m = minOfRuns([result("detail-core", {}, "a", beside), result("detail-core", {}, "a", { ...beside, app: 0.3 })]);
    expect(m.beside).toEqual({ ...beside, app: 0.3 });
    const appOf = (x: SceneResult, y: SceneResult) => compareReports(report([x]), report([y])).changes.find((q) => q.section === "app");
    expect(appOf(result("detail-core", {}, "a", beside), m)!.deltaMs).toBeCloseTo(-0.2, 9);
    expect(appOf(result("detail-core", {}), m)).toBeUndefined();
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
    expect(a.bodies).toBeGreaterThan(15);
    expect(a.ms).toBeGreaterThan(0);
    const parts = Object.values(a.parts).reduce((x, y) => x + y, 0);
    expect(parts).toBeGreaterThan(0.5 * a.ms);
    expect(parts).toBeLessThanOrEqual(1.01 * a.ms);
    expect(replayHeavy(kit, messages, 60).fingerprint).toBe(a.fingerprint);
    // One message short: other results.
    expect(replayHeavy(kit, messages.slice(0, -1), 60).fingerprint).not.toBe(a.fingerprint);
  });

  test("BENCH-15: what a passage sends the detail zone's engines, recorded once, plays back to the same results every time, and to others when it differs", async () => {
    await initRapier();
    const { step } = DetailEngine.prototype;
    const makeSim = () => {
      const sim = createSim({ area: { x: 0, z: 0, radius: 32 }, start: { x: -60, z: 0 }, trees: false }, 1, { vPeak: 90, rMax: 80, tUp: 0 }, (_, b) => createLocalBackend(b, 2));
      sim.setDetailFocus({ x: 0, z: 0 });
      return sim;
    };
    const kit = { DetailEngine, makeSim, every: DETAIL.stepEvery };
    const record = recordDetail(kit, 0.4);
    expect(DetailEngine.prototype.step).toBe(step); // left as it was
    expect(record.length).toBeGreaterThan(0);
    const a = replayDetail(kit, record, 12);
    expect(a.each).toHaveLength(12);
    expect(a.ms).toBeGreaterThan(0);
    expect(a.ms).toBeLessThanOrEqual(1.000001 * a.engines.reduce((x, y) => x + y, 0));
    expect(Object.values(a.parts).reduce((x, y) => x + y, 0)).toBeGreaterThan(0.5 * a.ms);
    expect(replayDetail(kit, record, 12).fingerprint).toBe(a.fingerprint);
    expect(replayDetail(kit, record.map((l) => l.slice(0, -1)), 12).fingerprint).not.toBe(a.fingerprint);
  }, 60000);

  test("BENCH-16: the comparison over seeds passes what moves less than its limit, says when that is more than chance, fails what moves further, and finds a run the same as itself", () => {
    const seeds = [0, 1, 2, 3, 4, 5, 6, 7];
    // (A figure with no limit of its own: the general one.)
    const base: Figures[] = seeds.map((i) => ({ thing: 100 + 10 * i }));
    const limit = COMPARE.limit.share * 135;
    const by = (f: (i: number) => number): Figures[] => base.map((b, i) => ({ thing: b.thing! + f(i) }));
    const chance = [1, -1, 2, -2, 1.5, -1.5, 0.5, -0.5];
    const twin = by((i) => chance[i]!);
    const of = (now: Figures[]) => judge(base, twin, now);
    expect(of(by((i) => -chance[i]!)).rows[0]).toMatchObject({ before: 135, now: 135, shift: 0, verdict: "same" });
    const small = of(by(() => 0.8 * limit));
    expect(small.passed).toBe(true);
    expect(small.rows[0]).toMatchObject({ verdict: "shifted", limit });
    const far = of(by(() => -1.2 * limit));
    expect(far.passed).toBe(false);
    expect(far.rows[0]!.verdict).toBe("too far");
    // Held against the mean of the base's two runs, and the same as itself where they agree.
    expect(judge(base, by(() => 2), base).rows[0]!.shift).toBeCloseTo(-1, 9);
    expect(judge(base, base, base)).toMatchObject({ passed: true, rows: [{ shift: 0, err: 0, verdict: "same" }] });
    // Every figure with a limit of its own has one above 0, and both windows of the comparison are set.
    for (const l of Object.values(COMPARE.of)) expect(Math.max(l.share, l.least)).toBeGreaterThan(0);
    for (const id of ["mixed-ef4", "detail-core"]) expect(COMPARE.window[id]!.seconds).toBeGreaterThan(0);
  });

  test("BENCH-14: the same-run check finds two runs of one seed the same, and one last digit's difference in the part that has it", () => {
    const makeSim = () => createSim({ area: { x: 0, z: 0, radius: 150 }, start: { x: -40, z: 0 } }, 1, { vPeak: 90, rMax: 80, tUp: 0 });
    const [a, b] = [0, 1].map(() => checks({ SimHost, SimMirror, makeSim }, 1, 0.5));
    expect(a!.length).toBe(2);
    expect(b).toEqual(a);
    const sim = makeSim();
    for (let i = 0; i < 30; i++) sim.advance(1 / 30);
    expect(sim.debris.pieces.length).toBeGreaterThan(0);
    const differ = (change: () => void, mirror = false) => {
      const was = look(sim, mirror);
      expect(look(sim, mirror)).toEqual(was);
      change();
      const now = look(sim, mirror);
      return Object.keys(was).filter((k) => was[k] !== now[k]);
    };
    const up = (v: number) => v * (1 + Number.EPSILON);
    expect(differ(() => (sim.world.buildings[3]!.peakMph = up(sim.world.buildings[3]!.peakMph)))).toEqual(["peaks"]);
    expect(differ(() => (sim.world.buildings[3]!.deficitIn = up(sim.world.buildings[3]!.deficitIn)))).toEqual(["pressures"]);
    expect(differ(() => (sim.debris.pieces[0]!.pos.y = up(sim.debris.pieces[0]!.pos.y)), true)).toEqual(["pieces"]);
    sim.dispose();
  });
  test("BENCH-13: every validation test with a limit in ms or in speed is in a *.timing.test.ts file; `test` runs none of them, `verify` runs them last, one file at a time", () => {
    const root = join(import.meta.dirname, "../..");
    const dir = join(root, "tests/validation");
    const files = readdirSync(dir).filter((f) => f.endsWith(".test.ts"));
    const timing = files.filter((f) => f.endsWith(".timing.test.ts"));
    const names = (f: string) => [...readFileSync(join(dir, f), "utf8").matchAll(/^\s*test(?:\.\w+)?\(\s*(["'`])(.*?)\1/gm)].map((m) => m[2]!);
    const timed = timing.flatMap(names).join("\n");
    for (const id of ["VEH-05", "BLDG-15", "STR-30", "HSE-13", "LAB-11", "TUN-10", "TERR-13", "TERR-24", "RADAR-11", "REP-15", "IMP-13", "SIM-19", "TOWN-18", "TOWN-24"]) expect(timed, id).toMatch(new RegExp(`\\b${id}\\b`));
    // Elsewhere, no name promises a time or a cost, and no expectation compares one with a limit.
    const limit = /expect\([^;]*\b(\w*Ms|ms|wallS|perf\.speed)\b[^;]*\.toBe(Less|Greater)Than\w*\((?!0\))/;
    for (const f of files.filter((x) => !timing.includes(x))) {
      expect(names(f).filter((n) => /\bms\b|real time|\bcosts?\b|\bbudget/.test(n)), f).toEqual([]);
      expect(readFileSync(join(dir, f), "utf8").split("\n").filter((l) => limit.test(l)), f).toEqual([]);
    }
    const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(scripts.test).toBe("vitest run");
    expect(scripts["test:timing"]).toBe("vitest run --config vitest.timing.config.ts");
    expect(scripts.verify!.split("&&").map((x) => x.trim())).toEqual(["npm run typecheck", "npm run test", "npm run trace", "npm run test:timing"]);
    const pick = (c: { test?: { include?: string[]; exclude?: string[]; fileParallelism?: boolean } }) => c.test!;
    expect(pick(plainConfig).exclude).toContain("**/*.timing.test.ts");
    expect(pick(timingConfig).include).toEqual(["tests/validation/*.timing.test.ts"]);
    expect(pick(timingConfig).exclude).not.toContain("**/*.timing.test.ts");
    expect(pick(timingConfig).fileParallelism).toBe(false);
  });

  // The queue uses POSIX file locks, so it doesn't run on Windows.
  test.skipIf(process.platform === "win32")("BENCH-09: queued runs start in the order they joined, two at once; a timed run goes alone, two full suites never together; output and exit code pass through; a killed or stopped run frees its turn", async () => {
    const dir = mkdtempSync(join(tmpdir(), "queue-"));
    const script = join(import.meta.dirname, "../../scripts/queue.py");
    /** Runs the queue script on a line of its own; `joined` resolves once it is waiting or running. */
    const queue = (...args: string[]) => {
      const child = spawn("python3", [script, ...args], { env: { ...process.env, QUEUE_DIR: dir, QUEUE_QUIET_WAIT: "0" } });
      let out = "";
      const joined = new Promise<void>((ok) => {
        child.stderr.on("data", () => ok());
        child.on("close", () => ok());
      });
      child.stdout.on("data", (d) => (out += d));
      const done = new Promise<{ code: number | null; out: string }>((ok) => child.on("close", (code) => ok({ code, out })));
      return { child, joined, done, out: () => out };
    };
    /** A job that notes when it starts and ends; with a gate, it ends once that file exists. */
    const job = (name: string, o: { gate?: string; s?: number; as?: string } = {}) => ["--label", name, "--", "sh", "-c",
      `echo +${name} >> "$0/events"; ${o.gate ? `while [ ! -e "$0/${o.gate}" ]; do sleep 0.05; done` : `sleep ${o.s ?? 0.1}`}; echo -${name} >> "$0/events"`, dir, ...(o.as ?? "").split(" ")];
    /** What the jobs noted: the starts in order, the most at once, and who ran beside whom. */
    const events = () => {
      const now = new Set<string>();
      const beside = new Set<string>();
      const starts: string[] = [];
      let most = 0;
      for (const e of readFileSync(join(dir, "events"), "utf8").trim().split("\n")) {
        const name = e.slice(1);
        if (e[0] === "-") { now.delete(name); continue; }
        for (const other of now) beside.add(`${other} ${name}`).add(`${name} ${other}`);
        now.add(name);
        starts.push(name);
        most = Math.max(most, now.size);
      }
      return { starts, most, beside };
    };
    try {
      // a and b fill the machine; behind them a waiter that gets killed, one more, a timed run, two suites and a last one.
      const suite = { as: "npm run verify:fast" }; // extra words the job ignores; the queue reads them as the command's
      const runs = [];
      for (const args of [job("a", { gate: "go" }), job("b", { gate: "go" }), job("killed"), job("c"), ["--timed", ...job("timed")], job("suite1", suite), job("suite2", suite), job("last")]) {
        const r = queue(...args);
        await r.joined;
        runs.push(r);
      }
      const seen = (await queue("status").done).out;
      expect(seen).toMatch(/^running: a .*\nrunning: b .*\n {2}1\. killed .*\n {2}2\. c .*\n {2}3\. timed .*timed\).*\n {2}4\. suite1 .*\n {2}5\. suite2 .*\n {2}6\. last .*\n$/);
      runs[2]!.child.kill("SIGKILL");
      await runs[2]!.done;
      writeFileSync(join(dir, "go"), "");
      await Promise.all(runs.map((r) => r.done));
      const e = events();
      expect(e.starts.slice(0, 5)).toEqual(["a", "b", "c", "timed", "suite1"]);
      expect([...e.starts].sort()).toEqual(["a", "b", "c", "last", "suite1", "suite2", "timed"]);
      expect(e.most).toBe(2);
      expect(e.beside).toContain("a b");
      expect([...e.beside].filter((x) => x.includes("timed"))).toEqual([]);
      expect(e.beside).not.toContain("suite1 suite2");

      // Many joining in the same instant.
      const many = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => queue(...job(`m${i}`, { s: 0.05 })).done));
      expect(many.map((r) => r.code)).toEqual([0, 0, 0, 0, 0, 0]);
      expect(events().most).toBe(2);

      // Output and exit code; a run inside a run doesn't wait for itself.
      const inner = await queue("--timed", "--label", "outer", "--", "sh", "-c", `python3 "$0" --label inner -- echo two words; exit 7`, script).done;
      expect(inner).toEqual({ code: 7, out: "two words\n" });

      // Stopped: what it started goes too, and the turn is free.
      const long = queue("--timed", "--label", "long", "--", "sh", "-c", "sleep 60 & echo $!; wait");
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
