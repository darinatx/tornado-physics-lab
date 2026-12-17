/**
 * Spec 21 (mobile) slice C: quality tiers, the frame test and governor, the dust's look across
 * tiers, context loss, the hidden page and the GPU-bytes tally.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { QUALITY, QUALITY_TIERS, RENDER } from "../../src/config/render";
import { dustDraw, Governor, pickTier, QualityController, TIER_ORDER, type TierName } from "../../src/render/quality";
import { installGpuTally } from "../../src/render/gpuTally";
import { ContextGuard } from "../../src/render/contextGuard";
import { FrameClock } from "../../src/ui/frameClock";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });

describe("Spec 21 — quality tiers", () => {
  test("MOB-08: tiers are render-only: the physics, the sim, its storm record and the benchmark never see them", () => {
    for (const f of [...files("src/core"), ...files("src/sim"), ...files("src/bench"), "scripts/bench.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/QUALITY_TIERS|render\/quality|from "\.\.\/render|from "\.\.\/\.\.\/render/);
    }
    // The tier settings are all drawing knobs.
    for (const t of TIER_ORDER) expect(Object.keys(QUALITY_TIERS[t]).sort()).toEqual(["bakeEvery", "costShare", "dustCap", "leafCap", "marchSteps", "pixelRatioCap", "treeDetail", "volumeScale"]);
  });

  test("MOB-11: High is today's picture; each lower tier lowers or keeps every setting", () => {
    const h = QUALITY_TIERS.high;
    expect(h.pixelRatioCap).toBe(2); // renderer: min(devicePixelRatio, 2) before this spec
    expect(h.volumeScale).toBe(0.35); // stormParams.volumeScale before this spec
    expect(h.marchSteps).toBe(1);
    expect(h.bakeEvery).toBe(1);
    expect(h.dustCap).toBe(RENDER.tracerCap);
    expect(h.treeDetail).toBe(2); // the tree shapes before Spec 15 v1.6
    const renderer = readFileSync("src/render/renderer.ts", "utf8");
    expect(renderer).toMatch(/QUALITY_TIERS\.high\.pixelRatioCap/);
    const storm = readFileSync("src/render/storm/stormLayer.ts", "utf8");
    expect(storm).toMatch(/volumeScale: QUALITY_TIERS\.high\.volumeScale/);
    for (let i = 1; i < TIER_ORDER.length; i++) {
      const a = QUALITY_TIERS[TIER_ORDER[i - 1]!];
      const b = QUALITY_TIERS[TIER_ORDER[i]!];
      expect(b.pixelRatioCap).toBeLessThanOrEqual(a.pixelRatioCap);
      expect(b.volumeScale).toBeLessThanOrEqual(a.volumeScale);
      expect(b.marchSteps).toBeLessThanOrEqual(a.marchSteps);
      expect(b.bakeEvery).toBeGreaterThanOrEqual(a.bakeEvery); // bakes less often
      expect(b.dustCap).toBeLessThanOrEqual(a.dustCap);
      expect(b.treeDetail).toBeLessThanOrEqual(a.treeDetail);
      expect(b.costShare).toBeLessThan(a.costShare);
    }
  });

  test("MOB-12: fewer dust tracers drawn keep the curtain's density (count × opacity × area)", () => {
    const base = { opacity: 0.7, size: 3 };
    for (const want of [300, 8_600, 15_000, 25_000, 40_000]) {
      const high = dustDraw(want, QUALITY_TIERS.high.dustCap, base);
      const ref = high.count * high.opacity * high.size ** 2;
      expect(high).toEqual({ count: want, opacity: 0.7, size: 3 });
      for (const t of TIER_ORDER) {
        const d = dustDraw(want, QUALITY_TIERS[t].dustCap, base);
        expect(d.count).toBeLessThanOrEqual(QUALITY_TIERS[t].dustCap);
        expect(d.opacity).toBeLessThanOrEqual(1);
        expect(Math.abs(d.count * d.opacity * d.size ** 2 - ref) / ref).toBeLessThan(0.1);
      }
    }
  });
});

describe("Spec 21 — frame test and governor", () => {
  const target = 1000 / 30;
  /** Feed frames of `ms(t, tier)` for `secs` seconds; returns the changes [time, tier]. */
  function run(g: { sample(t: number, ms: number): TierName | null; tier: TierName }, secs: number, ms: (t: number, tier: TierName) => number, t0 = 0) {
    const changes: [number, TierName][] = [];
    let t = t0;
    while (t < t0 + secs) {
      const f = ms(t, g.tier);
      t += f / 1000;
      const c = g.sample(t, f);
      if (c) changes.push([t, c]);
    }
    return changes;
  }

  test("MOB-09: steps down after 3 s over target +15%, up after 10 s under 60%, at most once per 10 s", () => {
    const down = run(new Governor(target, "high"), 20, () => 1.3 * target);
    expect(down[0]![1]).toBe("medium");
    expect(down[0]![0]).toBeGreaterThanOrEqual(QUALITY.downWindow);
    expect(down[0]![0]).toBeLessThan(QUALITY.downWindow + 0.1);

    const up = run(new Governor(target, "low"), 12, () => 0.5 * target);
    expect(up[0]![1]).toBe("medium");
    expect(up[0]![0]).toBeGreaterThanOrEqual(QUALITY.upWindow);
    expect(up[0]![0]).toBeLessThan(QUALITY.upWindow + 0.1);

    // far too slow: down at 3 s, the next no sooner than 10 s later
    const slow = run(new Governor(target, "high"), 30, () => 3 * target);
    expect(slow.map((c) => c[1])).toEqual(["medium", "low"]);
    expect(slow[1]![0] - slow[0]![0]).toBeGreaterThanOrEqual(QUALITY.minBetween);
  });

  test("MOB-09: doesn't oscillate: a device whose Medium sits between the thresholds settles once", () => {
    const share = (t: TierName) => QUALITY_TIERS[t].costShare;
    // High at 1.25× the target → Medium at 0.75×: inside the band
    expect(run(new Governor(target, "high"), 120, (_t, tier) => 1.25 * target * (share(tier) / share("high")))).toHaveLength(1);
    // High at 2.5× → Medium 1.5× → Low 0.875×: two steps down, then still
    const two = run(new Governor(target, "high"), 120, (_t, tier) => 2.5 * target * (share(tier) / share("high")));
    expect(two.map((c) => c[1])).toEqual(["medium", "low"]);
    // traces sitting just inside each boundary, with jitter, never change
    for (const level of [1.14, 0.61]) {
      const jitter = (t: number) => level * target * (1 + 0.01 * Math.sin(t * 7));
      expect(run(new Governor(target, "medium"), 60, jitter)).toEqual([]);
    }
  });

  test("MOB-09: with a fine pointer, Auto stays High", () => {
    const q = new QualityController({ coarse: false });
    expect(q.tier).toBe("high");
    expect(run(q, 60, () => 4 * (1000 / 60))).toEqual([]);
    expect(q.tier).toBe("high");
  });

  test("MOB-10: the frame test picks the highest tier whose estimate fits; a manual pick turns the governor off", () => {
    // a recorded set with outliers (a hitch, a fast frame); the median is what counts
    const rec = (m: number) => [m, m, m * 0.97, m * 1.03, m, 4 * m, m, m * 0.5, m, m * 1.01, m];
    expect(pickTier(rec(30), target)).toBe("high");
    expect(pickTier(rec(45), target)).toBe("medium"); // 45 × 0.64 = 28.8 ≤ 33.3
    expect(pickTier(rec(60), target)).toBe("low"); // 60 × 0.64 = 38.4; × 0.5 = 30
    expect(pickTier(rec(300), target)).toBe("low"); // nothing fits: the lowest

    const q = new QualityController({ coarse: true });
    expect(q.testing).toBe(true);
    const changes = run(q, QUALITY.testSettle + QUALITY.testLength + 0.2, () => 45);
    expect(q.testing).toBe(false);
    expect(changes.at(-1)![1]).toBe("medium");
    q.set("high");
    expect(q.tier).toBe("high");
    expect(run(q, 60, () => 200)).toEqual([]);
    q.set("auto");
    expect(run(q, 20, () => 200).length).toBeGreaterThan(0);
  });
});

describe("Spec 21 — device robustness", () => {
  test("MOB-13: a lost context skips drawing while the sim runs on; on restore the view rebuilds once and draws the current state", () => {
    const canvas = new EventTarget();
    let rebuilt = 0;
    const g = new ContextGuard(canvas, { rebuild: () => rebuilt++ });
    let simTime = 0;
    const drawn: number[] = [];
    const frame = () => {
      simTime += 1 / 60; // the sim advances whatever the view does
      if (g.beforeDraw()) drawn.push(simTime);
    };
    for (let i = 0; i < 60; i++) frame();
    const lost = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true); // asks the browser to restore it
    expect(g.lost).toBe(true);
    for (let i = 0; i < 120; i++) frame();
    expect(drawn).toHaveLength(60);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    frame();
    expect(rebuilt).toBe(1);
    expect(drawn).toHaveLength(61);
    expect(drawn.at(-1)).toBeCloseTo(181 / 60, 9); // the current state, not where it stopped
    frame();
    expect(rebuilt).toBe(1);
  });

  test("MOB-14: hidden, the sim doesn't advance; back, it resumes without a jump; touch redraw caps at 30 fps", () => {
    const c = new FrameClock();
    let sim = 0;
    let now = 0;
    const tick = () => {
      const dt = c.tick(now);
      if (dt !== null) sim += dt;
    };
    for (let i = 0; i < 600; i++) {
      now += 1000 / 60;
      tick();
    }
    expect(sim).toBeCloseTo(10, 1);
    c.setHidden(true);
    for (let i = 0; i < 60; i++) {
      now += 1000; // a background tab's ~1 frame a second
      tick();
    }
    expect(sim).toBeCloseTo(10, 1);
    now += 3_600_000; // an hour away, no frames at all
    c.setHidden(false);
    now += 1000 / 60;
    tick();
    expect(sim).toBeLessThan(10 + 0.02); // no jump up to maxFrameDt, no catch-up
    for (let i = 0; i < 300; i++) {
      now += 1000 / 60;
      tick();
    }
    expect(sim).toBeCloseTo(15, 1);

    // 30 fps cap: every other 60 Hz frame is skipped, and sim time still follows real time
    const cap = new FrameClock(1000 / QUALITY.targetFpsTouch);
    let t = 0;
    let frames = 0;
    let adv = 0;
    for (let i = 0; i <= 600; i++) {
      const dt = cap.tick(t);
      if (dt !== null) {
        frames++;
        adv += dt;
      }
      t += 1000 / 60 + (i % 3 === 0 ? 0.3 : -0.15); // rAF jitter
    }
    expect(frames).toBeGreaterThan(290);
    expect(frames).toBeLessThan(310);
    expect(adv).toBeCloseTo(t / 1000 - (1000 / 60 + 0.3) / 1000, 1);

    // the cost of a drawn frame is the time to the next callback: under the cap, a fast device
    // shows the display's 16.7 ms (room to step up), a slow one its own frame time
    const costs = (every: number) => {
      const k = new FrameClock(1000 / QUALITY.targetFpsTouch);
      const out: number[] = [];
      for (let i = 0; i < 100; i++) {
        k.tick(i * every);
        const c = k.takeCost();
        if (c !== null) out.push(c);
      }
      return out;
    };
    const fast = costs(1000 / 60);
    expect(Math.max(...fast)).toBeCloseTo(1000 / 60, 6);
    expect(fast.length).toBeGreaterThan(45); // one per drawn frame
    const slow = costs(45);
    expect(Math.min(...slow)).toBeCloseTo(45, 6);
  });

  test("MOB-17: the GPU tally counts the textures and render targets allocated, and drops when they shrink", () => {
    // a fake WebGL2 context: only the calls the tally wraps
    const gl = {
      TEXTURE_2D: 0x0de1, TEXTURE_3D: 0x806f, TEXTURE_CUBE_MAP: 0x8513, TEXTURE_CUBE_MAP_POSITIVE_X: 0x8515, RENDERBUFFER: 0x8d41, TEXTURE0: 0x84c0,
      createTexture: () => ({}), createRenderbuffer: () => ({}),
      bindTexture() {}, activeTexture() {}, bindRenderbuffer() {}, deleteTexture() {}, deleteRenderbuffer() {},
      texImage2D() {}, texImage3D() {}, texStorage2D() {}, texStorage3D() {}, renderbufferStorage() {}, renderbufferStorageMultisample() {},
    };
    const tally = installGpuTally(gl as unknown as WebGL2RenderingContext);
    const RGBA8 = 0x8058, RGBA16F = 0x881a, R8 = 0x8229, DEPTH24_STENCIL8 = 0x88f0;
    const g = gl as unknown as WebGL2RenderingContext;
    // the screen-sized scene target (half float, MSAA 4 colour + depth), a volume target, a 3D grid
    const W = 1170, H = 2532; // a phone at 3× (capped 2× → 780 × 1688 drawn)
    let expected = 0;
    const scene = g.createRenderbuffer();
    g.bindRenderbuffer(g.RENDERBUFFER, scene);
    g.renderbufferStorageMultisample(g.RENDERBUFFER, 4, RGBA16F, W, H);
    expected += 4 * 8 * W * H;
    const depth = g.createRenderbuffer();
    g.bindRenderbuffer(g.RENDERBUFFER, depth);
    g.renderbufferStorage(g.RENDERBUFFER, DEPTH24_STENCIL8, W, H);
    expected += 4 * W * H;
    const vol = g.createTexture();
    g.activeTexture(g.TEXTURE0 + 3);
    g.bindTexture(g.TEXTURE_2D, vol);
    g.texStorage2D(g.TEXTURE_2D, 1, RGBA16F, 410, 886);
    expected += 8 * 410 * 886;
    const grid = g.createTexture();
    g.bindTexture(g.TEXTURE_3D, grid);
    g.texStorage3D(g.TEXTURE_3D, 1, R8, 128, 64, 128);
    expected += 128 * 64 * 128;
    // a mipmapped image texture: level 0 and its chain (×4/3 in all)
    const img = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, img);
    g.texStorage2D(g.TEXTURE_2D, 9, RGBA8, 256, 256);
    let mip = 0;
    for (let s = 256; s >= 1; s >>= 1) mip += 4 * s * s;
    expected += mip;
    // the old-style call, re-specifying level 0 of an image texture (replaces, doesn't add)
    const t2 = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, t2);
    g.texImage2D(g.TEXTURE_2D, 0, RGBA8, 64, 64, 0, 0x1908, 0x1401, null);
    g.texImage2D(g.TEXTURE_2D, 0, RGBA8, 64, 64, 0, 0x1908, 0x1401, null);
    expected += 4 * 64 * 64;
    expect(Math.abs(tally.bytes() - expected) / expected).toBeLessThan(0.05);

    // a lower tier: the volume target remade smaller, the scene target at a lower pixel ratio
    const before = tally.bytes();
    g.deleteTexture(vol);
    const vol2 = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, vol2);
    g.texStorage2D(g.TEXTURE_2D, 1, RGBA16F, 211, 456);
    g.bindRenderbuffer(g.RENDERBUFFER, scene);
    g.renderbufferStorageMultisample(g.RENDERBUFFER, 4, RGBA16F, 780, 1688);
    expected += 8 * (211 * 456 - 410 * 886) + 4 * 8 * (780 * 1688 - W * H);
    expect(tally.bytes()).toBeLessThan(before);
    expect(Math.abs(tally.bytes() - expected) / expected).toBeLessThan(0.05);
    // a lost context frees it all
    tally.reset();
    expect(tally.bytes()).toBe(0);
    g.deleteTexture(vol2); // (three.js deleting what the lost context held: nothing to subtract)
    expect(tally.bytes()).toBe(0);
  });
});

describe("Spec 21 — diagnostics", () => {
  test("MOB-18: the diagnostics give every field with units, rounded, and 'unknown' where the browser is silent", async () => {
    const { diagnosticsText, deviceFromUA } = await import("../../src/ui/diagnostics");
    const full = diagnosticsText({
      device: "iPhone; CPU iPhone OS 17_5 like Mac OS X",
      viewport: { w: 390, h: 844 },
      dpr: 3,
      buffer: { w: 780, h: 1688 },
      mode: "compact",
      coarse: true,
      gpu: "Apple GPU",
      fps: 29.7,
      frameMs: 21.349,
      tier: "medium",
      auto: true,
      gpuBytes: 140.4 * 2 ** 20,
      simRate: 0.9849,
      speed: 1,
    });
    expect(full).toBe(
      [
        "Device: iPhone; CPU iPhone OS 17_5 like Mac OS X",
        "Screen: 390 × 844 CSS px at 3×; drawn 780 × 1688 px",
        "Layout: compact, touch",
        "GPU: Apple GPU",
        "Frames: 30 fps; frame cost 21.3 ms (median)",
        "Quality: Medium (Auto)",
        "GPU memory: 140 MB",
        "Sim rate: 0.98× real time (speed 1×)",
      ].join("\n"),
    );
    const bare = diagnosticsText({
      device: null, viewport: { w: 1280, h: 800 }, dpr: 1.5, buffer: null, mode: "wide", coarse: false, gpu: null,
      fps: null, frameMs: null, tier: "high", auto: false, gpuBytes: null, simRate: null, speed: 2,
    });
    expect(bare).toContain("Device: unknown");
    expect(bare).toContain("at 1.5×; drawn unknown");
    expect(bare).toContain("GPU: unknown");
    expect(bare).toContain("Frames: unknown; frame cost unknown");
    expect(bare).toContain("Quality: High (chosen)");
    expect(bare).toContain("GPU memory: unknown");
    expect(bare).toContain("Sim rate: unknown");
    expect(deviceFromUA("Mozilla/5.0 (Linux; Android 14; Pixel 7a) AppleWebKit/537.36")).toBe("Linux; Android 14; Pixel 7a");
    expect(deviceFromUA("curl")).toBeNull();
  });
});
