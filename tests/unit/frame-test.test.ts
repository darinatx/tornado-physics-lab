/**
 * Spec 18 — the frame test (BENCH-11): its storm, cameras and schedule, and what it makes of a list of frames. How evenly the
 * app draws is measured by `npm run bench:frames`, in a page.
 */
import { describe, expect, test } from "vitest";
import plainConfig from "../../vite.config";
import { BENCH_MEASURE_S, BENCH_SCENES, BENCH_WARMUP_S, sceneStart } from "../../src/bench/scenes";
import { FRAME_TEST } from "../../src/config/frameTest";
import { defaultParams } from "../../src/sim/types";
import { FRAME_PASSES, frameSchedule, frameStats, movesPose, passCost, TEST_RUN, traceShare } from "../../src/ui/frameTest";
import type { FrameRun } from "../../src/ui/frameTest";
import { sharedTown } from "../towns";

const scene = BENCH_SCENES.find((s) => s.id === "mixed-ef4")!;
const run = (intervals: number[], o: Partial<FrameRun> = {}): FrameRun => {
  let t = 0;
  const frames = intervals.map((interval, i) => ({ t: (t += interval), interval, main: i % 2 ? 4 : 6 }));
  return { view: "start", size: "reference", speed: 1, frames, hidden: false, calls: 900, triangles: 2e6, simS: 20, realS: 25, updates: 750, ...o };
};

describe("Spec 18 — frame test", () => {
  test("BENCH-11: the storm is mixed-ef4's, and the cameras, picture and window are fixed", () => {
    expect(FRAME_TEST.scene).toBe(scene.id);
    expect(TEST_RUN).toEqual({ seed: scene.seed, start: sceneStart(scene), params: { ...defaultParams(), ...scene.params }, from: BENCH_WARMUP_S, to: BENCH_WARMUP_S + BENCH_MEASURE_S });
    expect(FRAME_TEST.size).toEqual({ w: 1920, h: 1080 });
    // Three cameras at 1×; one more at the window's own size, and one at 4×.
    expect(frameSchedule(false).map((r) => `${r.view} ${r.size} ${r.speed}`)).toEqual(["start reference 1", "chaser reference 1", "street reference 1", "start window 1", "start reference 4"]);
    // With --passes: each pass by itself, at the reference size and 1×.
    const passes = frameSchedule(true);
    expect(passes.map((r) => r.pass)).toEqual(FRAME_PASSES.map((p) => p.id));
    for (const r of passes) expect([r.size, r.speed]).toEqual(["reference", 1]);
    // With the look-only city all round: the same three, 100 m above it, and quick turns and jumps. Another town: the Start view.
    expect(frameSchedule(false, true).map((r) => `${r.view} ${r.size} ${r.speed}`)).toEqual(["start", "chaser", "street", "above", "moves"].map((v) => `${v} reference 1`));
    expect(frameSchedule(false, false, true).map((r) => r.view)).toEqual(["start"]);
    // Some of the cameras only; with --passes, the city off in every second block.
    expect(frameSchedule(false, false, false, ["start", "street"]).map((r) => `${r.view} ${r.size} ${r.speed}`)).toEqual(["start reference 1", "street reference 1"]);
    expect(frameSchedule(true, true, false, ["above"])).toEqual([{ view: "above", size: "reference", speed: 1, pass: "city" }]);
  });

  test("BENCH-11: the Moves camera stands, turns by 120° within a quarter of a second, and jumps every third second", () => {
    const at = (t: number) => {
      const { position: p, target: q } = movesPose(t);
      return { x: p.x, z: p.z, a: (Math.atan2(q.x - p.x, p.z - q.z) * 180) / Math.PI };
    };
    const turned = (a: number, b: number) => (((b - a) % 360) + 360) % 360;
    expect(movesPose(0)).toEqual(FRAME_TEST.above);
    for (let k = 1; k < BENCH_MEASURE_S; k++) {
      const [before, start, half, after, stays] = [k - 0.001, k + 1e-6, k + 0.125, k + 0.26, k + 0.9].map(at) as [ReturnType<typeof at>, ReturnType<typeof at>, ReturnType<typeof at>, ReturnType<typeof at>, ReturnType<typeof at>];
      const moved = Math.hypot(after.x - before.x, after.z - before.z);
      if (k % 3 === 0) expect(moved).toBeGreaterThan(3000);
      else {
        expect(moved).toBe(0);
        expect(turned(before.a, start.a)).toBeLessThan(0.1);
        expect(turned(before.a, half.a)).toBeCloseTo(60, 6);
        expect(turned(before.a, after.a)).toBeCloseTo(120, 6);
      }
      expect(stays).toEqual(after);
    }
  });

  test("BENCH-11: the Street camera stands 12 m over a street 250 m beside the track, looking across it at the core's passage", () => {
    const { position: p, target } = FRAME_TEST.street;
    const { heading, translationSpeed } = TEST_RUN.params;
    const a = (heading * Math.PI) / 180;
    const d = { x: Math.cos(a), z: -Math.sin(a) };
    const from = TEST_RUN.start;
    const beside = (q: { x: number; z: number }) => Math.abs(-(q.x - from.x) * d.z + (q.z - from.z) * d.x);
    expect(p.y).toBe(12);
    expect(Math.abs(beside(p) - 250)).toBeLessThan(10);
    expect(beside(target)).toBeLessThan(1);
    // Straight across, and the tornado is there during the window.
    const look = { x: target.x - p.x, z: target.z - p.z };
    expect(Math.abs(look.x * d.x + look.z * d.z) / Math.hypot(look.x, look.z)).toBeLessThan(0.01);
    const at = ((p.x - from.x) * d.x + (p.z - from.z) * d.z) / translationSpeed;
    expect(at).toBeGreaterThan(TEST_RUN.from + 2);
    expect(at).toBeLessThan(TEST_RUN.to - 2);
    // Over a street: nothing stands under or right beside the camera, and there is plenty close by.
    const { buildings, blocks } = sharedTown("mixed", scene.seed);
    const near = (r: number) => [...buildings, ...blocks].filter((b) => Math.abs(b.x - p.x) < b.width / 2 + r && Math.abs(b.z - p.z) < b.depth / 2 + r).length;
    expect(near(5)).toBe(0);
    expect(near(150)).toBeGreaterThan(8);
  });

  test("BENCH-11: median, 95th percentile, worst and share on time from a list of frames, with the speed held and how often the storm moved; a hidden run gives nothing", () => {
    // 100 frames: 90 on time at 16, nine at 30, one at 60.
    const r = run([...Array<number>(90).fill(16), ...Array<number>(9).fill(30), 60]);
    const s = frameStats(r)!;
    expect(s.frames).toBe(100);
    expect(s.median).toBe(16);
    expect(s.p95).toBe(30);
    expect(s.worst).toBe(60);
    expect(s.onTime).toBeCloseTo(0.9, 9);
    expect(s.main).toBe(5);
    expect(s.mainP95).toBe(6);
    expect(s.held).toBeCloseTo(0.8, 9);
    expect(s.updates).toBeCloseTo(30, 9);
    expect([s.calls, s.triangles]).toEqual([900, 2e6]);
    // On time: up to 18 ms.
    expect(frameStats(run([18, 18.1]))!.onTime).toBeCloseTo(0.5, 9);
    expect(frameStats({ ...r, hidden: true })).toBeNull();
    expect(frameStats(run([]))).toBeNull();
  });

  test("BENCH-11: a run held back behind another window gives nothing, though the page calls itself visible; stutters and a busy thread count", () => {
    const smooth = Array<number>(600).fill(8.3);
    const at = (gaps: number[]) => run([...smooth, ...gaps, ...smooth]);
    // As seen: 3.5 frames a second, or nothing for minutes.
    expect(frameStats(at(Array<number>(4).fill(286)))).toBeNull();
    expect(frameStats(at([180_000]))).toBeNull();
    expect(frameStats(run(Array<number>(60).fill(1000)))).toBeNull();
    expect(passCost({ ...at([180_000]), pass: "volume" })).toBeNull();
    // Stutters: one long frame, some apart, or a second of merely slow ones.
    for (const gaps of [[600], [400, 8, 400, 8, 400, 8], Array<number>(20).fill(100)]) expect(frameStats(at(gaps))!.worst).toBe(Math.max(...gaps));
    // A slow machine: the thread was busy all along, in the frame before the gap or with a message in it.
    for (const late of [0, 1]) {
      const r = at(Array<number>(10).fill(300));
      const frames = r.frames.map((f, i) => ((late ? f : (r.frames[i + 1] ?? f)).interval === 300 ? { ...f, main: 280 } : f));
      expect(frameStats({ ...r, frames })!.worst).toBe(300);
    }
  });

  test("BENCH-11: a profile says how much of the thread's time it found", () => {
    // 100 frames of 10 ms, 5 ms of them worked; 100 samples, 20 of them in the page's code: 2 ms a frame.
    const samples = Array.from({ length: 100 }, (_, i) => ({ timestamp: i * 10, ...(i % 5 ? {} : { stackId: 0 }) }));
    const r = run(Array<number>(100).fill(10), { realS: 1, trace: { frames: [{ name: "draw" }], stacks: [{ frameId: 0 }], samples } });
    const s = traceShare(r)!;
    expect(s.found).toBeCloseTo(2, 9);
    expect(s.timed).toBeCloseTo(5, 9);
    expect(traceShare(run([10]))).toBeNull();
  });

  test("BENCH-11: a pass's cost is the difference between blocks with it and without, without the frames right after a switch", () => {
    // 10 ms frames for 8 s: the pass costs 3 ms where it is on (blocks 0 and 2), and each switch has a slow frame.
    const frames = Array.from({ length: 800 }, (_, i) => {
      const t = i * 10;
      const block = Math.floor(t / 1000 / FRAME_TEST.blockS);
      return { t, interval: 10, main: t % 2000 === 0 ? 400 : block % 2 ? 5 : 8 };
    });
    const c = passCost({ ...run([]), frames, pass: "volume" })!;
    expect(c.on).toBeCloseTo(8, 9);
    expect(c.off).toBeCloseTo(5, 9);
    expect(c.cost).toBeCloseTo(3, 9);
    expect(passCost({ ...run([]), frames, pass: "volume", hidden: true })).toBeNull();
  });

  test("BENCH-11: the published app doesn't have the test: it takes a build flag", () => {
    expect(process.env.FRAME_TEST).toBeUndefined();
    expect(plainConfig.define!.__FRAME_TEST__).toBe("false");
  });
});
