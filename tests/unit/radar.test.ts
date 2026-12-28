/**
 * Spec 20 — radar: the scan (src/core/radar), its worker client, the ground-fixed site and the
 * scope (Phase 9 slice C).
 */
import { describe, expect, test } from "vitest";
import {
  BEAM,
  debrisEcho,
  foldVelocity,
  GATE,
  RADAR_CENTER,
  RADAR_SPAN_KM,
  radarPixels,
  unfoldVelocity,
  V_NYQ,
  type RadarMode,
  type RadarScan,
} from "../../src/core/radar";
import { radarDebris, reflectivity, wetReflectivity, type RadarPiece } from "../../src/core/radar/debris";
import { DebrisField } from "../../src/core/debris/field";
import { DEBRIS_KINDS, LIGHT, WET, type DebrisKind } from "../../src/config/debris";
import type { AloftStorm } from "../../src/core/storm/aloft";
import type { TornadoState } from "../../src/core/wind/types";
import { baseState, check } from "../helpers";
import { growthSimple, PGRID, precipGrid, PRESETS, RADAR_SITE, sampleGrid, STORM_MOTION, stormAt } from "../../src/core/storm";
import { createRadarClient, runRadarJob, type RadarJob, type RadarResult, type RadarWorkerLike, type RainGrids } from "../../src/sim/radarClient";
import { RadarSite } from "../../src/sim/radarSite";
import { compassArrow, drawScope } from "../../src/render/storm/radarScope";

const W = 300;
const km = RADAR_SPAN_KM / W;
const N = PGRID.n * PGRID.n;
const SITE: [number, number] = [-30, -40];

/** A Classic storm at minute `min`, with the sim's tornado at `torV` (m/s, 0: none). */
function storm(min: number, torV = 0, rMax = 200) {
  const g = growthSimple(min, 6, min >= 58 && min < 64 ? 0.5 : null);
  const { st } = stormAt(g, g.life, PRESETS.Classic, 1.2, 300);
  st.torV = torV;
  st.tor = { rMax, alpha: 0.6, reach: 1.5, rotation: 1 };
  const vis = new Float32Array(N);
  const slot = new Float32Array(N);
  const echo = new Float32Array(N);
  precipGrid(st, 0, vis, slot, echo);
  return { st, echo, slot };
}
const scanOf = (s: ReturnType<typeof storm>, mode: RadarMode, extra: Partial<RadarScan> = {}): RadarScan => ({ ...s, mode, site: SITE, rot: 0, W, H: W, ...extra });
/** The product's value per pixel (NaN: no data). */
function values(scan: RadarScan): Float32Array {
  const v = new Float32Array(scan.W * scan.H);
  radarPixels(scan, undefined, v);
  return v;
}
/** The pixel at storm-frame (x, y) km, north-up with rot 0. */
const px = (x: number, y: number): number => Math.floor((RADAR_CENTER[1] - y) / km + W / 2) * W + Math.floor((x - RADAR_CENTER[0]) / km + W / 2);
const range = (v: Float32Array, cx: number, cy: number, r: number): [number, number] => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = cy - r; y <= cy + r; y += km)
    for (let x = cx - r; x <= cx + r; x += km) {
      const q = v[px(x, y)]!;
      if (!isNaN(q)) {
        lo = Math.min(lo, q);
        hi = Math.max(hi, q);
      }
    }
  return [lo, hi];
};
const dbzOf = (p: number): number => 8 + 62 * (1 - Math.exp(-1.5 * p));
const S60 = storm(60, 40);

describe("Spec 20 — radar", () => {
  test("RADAR-01: the site stays fixed on the ground; the storm's range and bearing from it change, and the scope says so", () => {
    const site = new RadarSite();
    expect(site.inStorm(() => [0, 0])).toEqual(RADAR_SITE); // before the storm frame is set
    // storm frame → world: the storm at origin O (km east, km north), not turned
    let O = [0, 0];
    const toWorld = (e: number, n: number) => ({ x: (e + O[0]!) * 1000, z: -(n + O[1]!) * 1000 });
    const toStorm = (x: number, z: number): [number, number] => [x / 1000 - O[0]!, -z / 1000 - O[1]!];
    site.place(toWorld);
    expect(site.inStorm(toStorm)).toEqual(RADAR_SITE);
    // the storm moves 20 km toward the ENE: the site stays put, so it is farther behind
    O = [18, 9];
    site.place(toWorld); // (once only)
    const s1 = site.inStorm(toStorm);
    expect(s1[0]).toBeCloseTo(RADAR_SITE[0] - 18, 9);
    expect(s1[1]).toBeCloseTo(RADAR_SITE[1] - 9, 9);
    expect(Math.hypot(...s1)).toBeGreaterThan(Math.hypot(...RADAR_SITE) + 15);
    // the scope's label: bearing (compass, north-up) and range from the storm
    const texts: string[] = [];
    drawScope(recorder(texts) as unknown as CanvasRenderingContext2D, new Uint8ClampedArray(W * W * 4), scanOf(S60, "Reflectivity", { site: s1 }), { x: 0, y: 0, yaw: 0 }, false);
    expect(texts.join(" ")).toContain(`radar ${compassArrow(s1[0], s1[1])} ${Math.round(Math.hypot(...s1))} km`);
    expect(compassArrow(-1, -1)).toBe("↙");
    expect(compassArrow(0, -1)).toBe("↓");
  });

  test("RADAR-02: polar bins of 0.5° × 250 m; each bin shows one value, averaged over the beam", () => {
    const v = values(scanOf(S60, "Velocity"));
    const byBin = new Map<number, number>();
    for (let j = 0; j < W; j++)
      for (let i = 0; i < W; i++) {
        const q = v[j * W + i]!;
        if (isNaN(q)) continue;
        const x = RADAR_CENTER[0] + (i - W / 2) * km - SITE[0];
        const y = RADAR_CENTER[1] - (j - W / 2) * km - SITE[1];
        const key = Math.floor(Math.atan2(y, x) / BEAM) * 4096 + Math.floor(Math.hypot(x, y) / GATE);
        const seen = byBin.get(key);
        if (seen === undefined) byBin.set(key, q);
        else expect(q).toBe(seen);
      }
    expect(byBin.size).toBeGreaterThan(5000);
    // the beam (0.95°, ~0.8 km across at 50 km) averages a small tornado: a 60 m core at 90 m/s
    // reads far below its peak
    const small = storm(60, 90, 60);
    const [lo, hi] = range(values(scanOf(small, "Storm-relative velocity")), small.st.torPos[0], small.st.torPos[1], 0.4);
    expect(hi - lo).toBeLessThan(2 * 90 * 0.7);
  });

  test("RADAR-03: reflectivity follows the precipitation grid; a hail core throws a three-body spike", () => {
    const z = values(scanOf(S60, "Reflectivity"));
    let n = 0;
    for (let k = 0; k < z.length; k += 97) {
      if (isNaN(z[k]!)) continue;
      const i = k % W;
      const j = Math.floor(k / W);
      const x = RADAR_CENTER[0] + (i - W / 2) * km - SITE[0];
      const y = RADAR_CENTER[1] - (j - W / 2) * km - SITE[1];
      // the bin reads the grid at its centre
      const rq = (Math.floor(Math.hypot(x, y) / GATE) + 0.5) * GATE;
      const aq = (Math.floor(Math.atan2(y, x) / BEAM) + 0.5) * BEAM;
      const P = sampleGrid(S60.echo, SITE[0] + rq * Math.cos(aq), SITE[1] + rq * Math.sin(aq));
      if (P < 0.3) continue;
      expect(Math.abs(z[k]! - dbzOf(P))).toBeLessThanOrEqual(4.5 + 1e-4); // ± 4.5 dB speckle
      n++;
    }
    expect(n).toBeGreaterThan(100);
    // a lone 2.0 (≈ 66 dBZ) hail core: a faint spike beyond it, radially away from the radar
    const echo = new Float32Array(N);
    const core: [number, number] = [3, 4];
    for (let j = 0; j < PGRID.n; j++)
      for (let i = 0; i < PGRID.n; i++) {
        const x = PGRID.x0 + (i + 0.5) * (PGRID.size / PGRID.n);
        const y = PGRID.y0 + (j + 0.5) * (PGRID.size / PGRID.n);
        if (Math.hypot(x - core[0], y - core[1]) < 0.8) echo[j * PGRID.n + i] = 2;
      }
    const zs = values({ ...scanOf(storm(2), "Reflectivity"), echo, slot: new Float32Array(N) });
    const ux = (core[0] - SITE[0]) / Math.hypot(core[0] - SITE[0], core[1] - SITE[1]);
    const uy = (core[1] - SITE[1]) / Math.hypot(core[0] - SITE[0], core[1] - SITE[1]);
    let spike = 0;
    for (let d = 2; d <= 8; d += 0.5) {
      const q = zs[px(core[0] + ux * d, core[1] + uy * d)]!;
      if (q >= 5 && q <= 24) spike++;
    }
    expect(spike).toBeGreaterThanOrEqual(10);
    // not beside it
    let side = 0;
    for (let d = 2; d <= 8; d += 0.5) if (zs[px(core[0] - uy * d, core[1] + ux * d)]! >= 5) side++;
    expect(side).toBeLessThanOrEqual(1);
  });

  test("RADAR-04: the tornado on velocity is the sim's own: none before it spawns, stronger with its speed", () => {
    const shear = (torV: number): number => {
      const s = storm(60, torV);
      const [lo, hi] = range(values(scanOf(s, "Velocity")), s.st.torPos[0], s.st.torPos[1], 1.5);
      return hi - lo;
    };
    const [d0, d20, d40, d80] = [shear(0), shear(20), shear(40), shear(80)];
    // (a weak 200 m core adds little through a ~830 m beam at 50 km: 41.8, 46.4, 51.1, 67.0 m/s
    // across with the app's outer reach, 1.5 core radii)
    expect(d20).toBeGreaterThan(d0 + 3);
    expect(d40).toBeGreaterThan(d20 + 3);
    expect(d80).toBeGreaterThan(d40 + 10);
    // a wider core spreads the couplet: the same speed over more bins
    const wide = storm(60, 40, 600);
    const v = values(scanOf(wide, "Velocity"));
    const narrow = values(scanOf(storm(60, 40, 150), "Velocity"));
    const strong = (a: Float32Array) => {
      let n = 0;
      for (let y = -2; y <= 2; y += km) for (let x = -2; x <= 2; x += km) if (Math.abs(a[px(wide.st.torPos[0] + x, wide.st.torPos[1] + y)]!) > 35) n++;
      return n;
    };
    expect(strong(v)).toBeGreaterThan(strong(narrow));
  });

  test("RADAR-05: velocity folds at ±27 m/s and is unfolded by continuity; a jump of more than V_N keeps its fold", () => {
    expect(V_NYQ).toBe(27);
    expect(foldVelocity(30)).toBeCloseTo(-24, 9);
    expect(foldVelocity(-60)).toBeCloseTo(-6, 9);
    expect(foldVelocity(20)).toBe(20);
    // a smooth field: the unfolding matching a neighbour recovers it
    expect(unfoldVelocity(foldVelocity(40), [36, 38, 41, 44])).toBeCloseTo(40, 9);
    expect(unfoldVelocity(foldVelocity(-50), [-45, -48, -52, -40])).toBeCloseTo(-50, 9);
    // a violent couplet: 75 m/s next to bins near 0 in every direction stays folded
    expect(unfoldVelocity(foldVelocity(75), [0, 5, -3, 2])).toBeCloseTo(21, 9);
  });

  test("RADAR-06: storm-relative velocity is velocity minus the storm motion's radial part", () => {
    const v = values(scanOf(S60, "Velocity"));
    const sr = values(scanOf(S60, "Storm-relative velocity"));
    let n = 0;
    for (let k = 0; k < v.length; k += 53) {
      if (isNaN(v[k]!)) continue;
      const x = RADAR_CENTER[0] + ((k % W) - W / 2) * km - SITE[0];
      const y = RADAR_CENTER[1] - (Math.floor(k / W) - W / 2) * km - SITE[1];
      const aq = (Math.floor(Math.atan2(y, x) / BEAM) + 0.5) * BEAM;
      expect(sr[k]!).toBeCloseTo(v[k]! - (STORM_MOTION[0] * Math.cos(aq) + STORM_MOTION[1] * Math.sin(aq)), 4);
      n++;
    }
    expect(n).toBeGreaterThan(1000);
  });

  test("RADAR-07: clear-air echo before the storm, not shaped like it; at the storm's range no voids", () => {
    const young = storm(2);
    const z = values(scanOf(young, "Reflectivity"));
    for (const q of z) if (!isNaN(q)) check(q < 20, () => `${q} dBZ before the storm`); // insects and speckle only
    for (const mode of ["Velocity", "Correlation coefficient"] as RadarMode[]) {
      const v = values(scanOf(young, mode));
      let empty = 0;
      for (const q of v) if (isNaN(q)) empty++;
      expect(empty / v.length).toBeLessThan(0.01); // patchy insects: a few small gaps
      for (const q of values(scanOf(S60, mode))) check(!isNaN(q), () => `${mode}: a void in the mature storm`); // the mature storm: none
    }
  });

  test("RADAR-08: CC: rain 0.97–0.99, lower in the hail shaft, non-weather low and noisy", () => {
    const z = values(scanOf(S60, "Reflectivity"));
    const c = values(scanOf(S60, "Correlation coefficient"));
    const rain: number[] = [];
    const hail: number[] = [];
    const clear: number[] = [];
    for (let k = 0; k < z.length; k++) {
      const q = c[k]!;
      if (isNaN(q)) continue;
      if (z[k]! >= 30 && z[k]! < 50) rain.push(q);
      else if (z[k]! >= 60) hail.push(q);
      else if (isNaN(z[k]!)) clear.push(q);
    }
    const median = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1]!;
    const sd = (a: number[]) => {
      const m = a.reduce((p, q) => p + q, 0) / a.length;
      return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / a.length);
    };
    expect(median(rain)).toBeGreaterThanOrEqual(0.97);
    expect(median(rain)).toBeLessThanOrEqual(0.99);
    expect(median(hail)).toBeLessThan(median(rain) - 0.015);
    expect(median(clear)).toBeLessThan(0.8);
    expect(sd(clear)).toBeGreaterThan(0.15);
    // the estimate's noise grows as the signal nears the noise floor
    expect(sd(clear)).toBeGreaterThan(10 * sd(rain));
  });

  test("RADAR-09: the debris signature comes from the sim's airborne pieces", () => {
    const s = storm(60, 60);
    const [tx, ty] = s.st.torPos;
    // with nothing lofted the tornado adds no echo of its own (Spec 20 v1.4, BL-037): the rain grid
    // is the same whatever the storm's tornado stage, so reflectivity there is the rain's alone
    expect(s.st.torStrength).toBeGreaterThan(0.5);
    const calm = { ...s.st, torStrength: 0 };
    const echo0 = new Float32Array(N);
    precipGrid(calm, 0, new Float32Array(N), new Float32Array(N), echo0);
    expect(echo0).toEqual(s.echo);
    // pieces at the tornado, lofted into the beam (~0.6 km at 50 km), as km in the storm frame
    const piece = (i: number, y: number, extra: object = {}) => ({ pos: { x: tx + 0.12 * Math.cos(i), y, z: ty + 0.12 * Math.sin(i) }, resting: false, represents: 20, kind: "shingle", ...extra });
    const toStorm = (x: number, _y: number, z: number): [number, number] => [x, z];
    expect(debrisEcho([], toStorm, SITE, [tx, ty])).toBeUndefined();
    expect(debrisEcho([piece(0, 400, { resting: true }), piece(1, 1)], toStorm, SITE, [tx, ty])).toBeUndefined(); // on the ground
    // a destroyed town's worth (4,000 pieces, each 20 real ones)
    const D = debrisEcho(Array.from({ length: 4000 }, (_, i) => piece(i, 300 + (i % 400))), toStorm, SITE, [tx, ty]);
    expect(D).toBeDefined();
    const c0 = values(scanOf(s, "Correlation coefficient"));
    const c1 = values(scanOf(s, "Correlation coefficient", { debris: D }));
    const z0 = values(scanOf(s, "Reflectivity"));
    const z1 = values(scanOf(s, "Reflectivity", { debris: D }));
    expect(c0[px(tx, ty)]!).toBeGreaterThan(0.9);
    expect(c1[px(tx, ty)]!).toBeLessThan(0.5);
    expect(z1[px(tx, ty)]!).toBeGreaterThan(z0[px(tx, ty)]! + 10);
    // weighted by the beam's vertical pattern: the same pieces near the ground count for less
    const sum = (d: typeof D) => d!.grid.reduce((a, b) => a + b, 0);
    const low = debrisEcho(Array.from({ length: 4000 }, (_, i) => piece(i, 3)), toStorm, SITE, [tx, ty]);
    expect(sum(low)).toBeLessThan(0.5 * sum(debrisEcho(Array.from({ length: 4000 }, (_, i) => piece(i, 580)), toStorm, SITE, [tx, ty])));
  });

  test("RADAR-10: velocity texture: turbulence in the true wind, noise growing as the SNR falls", () => {
    const z = values(scanOf(S60, "Reflectivity"));
    const v = values(scanOf(S60, "Velocity"));
    /** Bin-to-bin velocity differences (m/s, rms) where the echo is strong or weak. */
    const rough = (strong: boolean): number => {
      let s = 0;
      let n = 0;
      for (let k = W; k < v.length - W; k += 7) {
        const a = v[k]!;
        const b = v[k + 3]!; // ~0.3 km east: usually the next bin
        if (isNaN(a) || isNaN(b) || a === b) continue;
        const zz = z[k]!;
        if (strong ? zz >= 35 : !isNaN(zz) ? false : true) {
          s += (a - b) ** 2;
          n++;
        }
      }
      return Math.sqrt(s / n);
    };
    expect(rough(true)).toBeGreaterThan(1);
    expect(rough(false)).toBeGreaterThan(1.3 * rough(true));
  });

  test("RADAR-11: the scan runs in a worker; the main thread's cost per update is a small share of a scan (ratio; the 1 ms budget is in tests/validation)", () => {
    const posted: RadarJob[] = [];
    const fake: RadarWorkerLike = { postMessage: (m) => posted.push(m), onmessage: null, terminate: () => {} };
    const client = createRadarClient(() => fake);
    const shown: number[] = [];
    const scan = scanOf(S60, "Velocity");
    // one in flight; a newer request replaces the one waiting
    client.request(scan, () => shown.push(1));
    client.request(scan, () => shown.push(2));
    client.request(scan, () => shown.push(3));
    expect(posted.length).toBe(1);
    expect(client.busy).toBe(true);
    const reply = (id: number) => fake.onmessage!({ data: { id, px: new Uint8ClampedArray(4) } as RadarResult } as MessageEvent<RadarResult>);
    reply(posted[0]!.id);
    expect(shown).toEqual([1]);
    expect(posted.length).toBe(2);
    reply(posted[1]!.id);
    expect(shown).toEqual([1, 3]);
    expect(client.busy).toBe(false);
    // the worker gets a snapshot: the storm refilling its grid afterwards doesn't change it
    expect(posted[1]!.scan.echo).not.toBe(scan.echo);
    expect(posted[1]!.scan.echo).toEqual(scan.echo);
    // main-thread cost (binning the debris and posting the scan) against the scan the worker
    // does, medians of 15: ~1% on a laptop. A ratio, so a slow or busy machine doesn't fail it;
    // the 1 ms wall-clock budget is checked alone in tests/validation/radar.timing.test.ts.
    const pieces = Array.from({ length: 4000 }, (_, i) => ({ pos: { x: Math.cos(i), y: 400, z: Math.sin(i) }, resting: false, represents: 10, kind: "siding" }));
    const main: number[] = [];
    const full: number[] = [];
    for (let r = 0; r < 15; r++) {
      let t0 = performance.now();
      const D = debrisEcho(pieces, (x, _y, z) => [x, z], SITE, [0, 0]);
      client.request({ ...scan, debris: D }, () => {});
      main.push(performance.now() - t0);
      reply(posted[posted.length - 1]!.id);
      t0 = performance.now();
      radarPixels({ ...scan, debris: D });
      full.push(performance.now() - t0);
    }
    const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
    expect(median(main)).toBeLessThan(0.05 * median(full));
  });

  test("RADAR-11: the worker also computes the rain grid the storm and radar share, and returns it", () => {
    const posted: RadarJob[] = [];
    const fake: RadarWorkerLike = { postMessage: (m) => posted.push(m), onmessage: null, terminate: () => {} };
    const client = createRadarClient(() => fake);
    const scan = scanOf(S60, "Reflectivity");
    const got: RainGrids[] = [];
    // asking for the grid at t: the job carries t and no grids to copy (the worker makes them)
    client.request(scan, (_px, _scan, g) => got.push(g!), 12);
    expect(posted[0]!.gridT).toBe(12);
    expect(posted[0]!.scan.echo.length).toBe(0);
    // the worker's job, run here: the grids match precipGrid's, and the scan reads that echo
    const r = runRadarJob(posted[0]!);
    const rain = new Float32Array(N), slot = new Float32Array(N), echo = new Float32Array(N);
    precipGrid(S60.st, 12, rain, slot, echo);
    expect(r.grids!.rain).toEqual(rain);
    expect(r.grids!.slot).toEqual(slot);
    expect(r.grids!.echo).toEqual(echo);
    expect(r.px).toEqual(radarPixels({ ...scan, echo, slot }));
    fake.onmessage!({ data: r } as MessageEvent<RadarResult>);
    expect(got[0]!.rain).toEqual(rain);
    // no worker: the same, computed here
    const local: RainGrids[] = [];
    createRadarClient(() => null).request(scan, (_px, sc, g) => {
      local.push(g!);
      expect(sc.echo).toEqual(echo);
    }, 12);
    expect(local[0]!.slot).toEqual(slot);
  });

  test("RADAR-12: determinism: the same state gives the same scope", () => {
    for (const mode of ["Reflectivity", "Velocity", "Correlation coefficient"] as RadarMode[]) {
      expect(radarPixels(scanOf(S60, mode))).toEqual(radarPixels(scanOf(S60, mode)));
    }
  });
});

describe("Spec 11 — storm structure overlay", () => {
  test("STORM-15: the Structure overlay draws the structure, the low cloud features and the clear slot", () => {
    const ops: string[] = [];
    drawScope(recorder(ops) as unknown as CanvasRenderingContext2D, new Uint8ClampedArray(W * W * 4), scanOf(S60, "Reflectivity"), { x: 0, y: 0, yaw: 0 }, true);
    const s = ops.join(" ");
    for (const colour of ["#4aa3ff", "#ff5a5a", "#ffffff", "#ffa94d", "#ffd27a", "#e0e0e0", "#ff3df0"]) expect(s).toContain(colour); // gust fronts, wall, towers, inflow, tail, tornado
    expect(s).toMatch(/fillStyle=rgba\(255,235,80/); // the clear slot
    const none: string[] = [];
    drawScope(recorder(none) as unknown as CanvasRenderingContext2D, new Uint8ClampedArray(W * W * 4), scanOf(S60, "Reflectivity"), { x: 0, y: 0, yaw: 0 }, false);
    expect(none.join(" ")).not.toContain("#4aa3ff");
  });
});

/** A 2D context stand-in that records what is drawn (styles set, text written). */
function recorder(log: string[]): object {
  const target: Record<string, unknown> = {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    fillText: (t: string) => log.push(t),
  };
  return new Proxy(target, {
    get: (t, k) => (k in t ? t[k as string] : () => {}),
    set: (_t, k, v) => {
      log.push(`${String(k)}=${String(v)}`);
      return true;
    },
  });
}

describe("Spec 20 v1.6 — the debris signature with lofted debris", () => {
  test("RADAR-13: the signature counts the aloft pieces with the flying ones: at 95 km its area (CC < 0.8, Z > 45 dBZ) is larger than with cloud-base removal; over 5 min of lofting the centroid moves downstream along the winds aloft and the area at 50 km grows; once lofting stops it shrinks (v1.6)", () => {
    // A violent tornado lofting debris at a steady rate along its path (as through a town) under a
    // mature Classic storm moving east-north-east (storm frame = world axes: east +x, north −z).
    // It starts in the map's south-west, so the debris drifting north-east stays on the map.
    const W = 320;
    const km = RADAR_SPAN_KM / W;
    const N = PGRID.n * PGRID.n;
    const g = growthSimple(60, 6, 0.22 + 0.68 * (2 / 6));
    const { st } = stormAt(g, g.life, PRESETS.Classic, 0.45, 300);
    const echo = new Float32Array(N), slot = new Float32Array(N), vis = new Float32Array(N);
    precipGrid(st, 0, vis, slot, echo);
    st.tor = { rMax: 300, alpha: 0.6, reach: 1.5, rotation: 1 };
    const [tx, ty] = st.torPos;
    const vs = { x: STORM_MOTION[0], z: -STORM_MOTION[1] };
    const S: AloftStorm = { mx: -4500, mz: 4500, c: 1, s: 0, vx: vs.x, vz: vs.z, k: 1, meso: 28, wu: 40, ru: 3000, ue: 1600, un: -500, te: 0.29, tn: 0.13, zb: 450, tx: -4500, tz: 4500, tvx: vs.x, tvz: vs.z, rMax: 300, wCore: 30, b: 1 };
    const tor = (): TornadoState => ({ ...baseState({ vMax: 75, rMax: 300, updraftMax: 30, velocity: vs }), center: { x: S.tx, z: S.tz } });
    const f = new DebrisField(13);
    f.aloftOn = true;
    const kinds: DebrisKind[] = ["twig", "siding", "shingle", "siding", "osb", "glass"];
    let id = 0;
    const loftSome = (t: number) => {
      for (let i = 0; i < 10; i++, id++) {
        const a = (id * 2.399963) % (2 * Math.PI);
        const r = S.rMax * (0.7 + 0.6 * ((id * 0.618034) % 1));
        f.loft({
          id, kind: kinds[id % kinds.length]!, def: DEBRIS_KINDS[kinds[id % kinds.length]!], pos: { x: S.tx + r * Math.cos(a), y: S.zb + 1, z: S.tz + r * Math.sin(a) },
          vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: t, restedAt: Infinity,
          represents: 10, color: 0, sourceId: 0, maxWindMet: 0, liftOn: true, liftRoll: 0, gust: { x: 0, y: 0, z: 0 },
        });
      }
    };
    // the low debris cloud round the tornado (what cloud-base removal leaves): 600 pieces to 400 m
    const low = (): RadarPiece[] =>
      Array.from({ length: 600 }, (_, i) => {
        const a = i * 2.399963;
        const r = S.rMax * (0.3 + 1.2 * ((i * 0.618034) % 1));
        return { pos: { x: S.tx + r * Math.cos(a), y: 5 + 395 * ((i * 0.381966) % 1), z: S.tz + r * Math.sin(a) }, resting: false, represents: 10, kind: kinds[i % kinds.length]! };
      });
    const look = (range: number, pieces: Iterable<RadarPiece>) => {
      const b = Math.atan2(-40, -30);
      const site: [number, number] = [tx + range * Math.cos(b), ty + range * Math.sin(b)];
      const toStorm = (x: number, _y: number, z: number): [number, number] => [tx + (x - S.tx) / 1000, ty - (z - S.tz) / 1000];
      const D = debrisEcho(pieces, toStorm, site, [tx, ty]);
      const scan = (mode: RadarMode) => {
        const v = new Float32Array(W * W);
        radarPixels({ echo, slot, st, mode, site, rot: 0, W, H: W, ...(D ? { debris: D } : {}) }, undefined, v);
        return v;
      };
      const cc = scan("Correlation coefficient");
      const z = scan("Reflectivity");
      const px = (x: number, y: number) => Math.floor((RADAR_CENTER[1] - y) / km + W / 2) * W + Math.floor((x - RADAR_CENTER[0]) / km + W / 2);
      let n = 0;
      for (let y = ty - 6; y <= ty + 6; y += km) for (let x = tx - 6; x <= tx + 6; x += km) if (cc[px(x, y)]! < 0.8 && z[px(x, y)]! > 45) n++;
      return n * km * km;
    };
    /** The aloft debris's centre, weighted as the radar weights it (real objects × area), world m. */
    const centre = () => {
      let w = 0, x = 0, z = 0;
      for (const p of f.aloft) {
        const a = p.represents * p.def.dims[0]! * p.def.dims[1]!;
        w += a;
        x += a * p.pos.x;
        z += a * p.pos.z;
      }
      return { x: x / w, z: z / w };
    };
    const advance = (to: number, t0: number, lofting = true) => {
      for (let t = t0; t < to - 1e-9; t += 0.1) {
        if (lofting && Math.abs(t - Math.round(t)) < 1e-6) loftSome(t);
        f.stepAloft(0.1, S, tor(), "open", t + 0.1);
        S.mx += vs.x * 0.1;
        S.mz += vs.z * 0.1;
        S.tx += vs.x * 0.1;
        S.tz += vs.z * 0.1;
      }
    };
    advance(60, 0);
    const c1 = centre();
    const a50at1 = look(50, radarDebris(low(), f.aloft));
    const with95 = look(95, radarDebris(low(), f.aloft));
    const without95 = look(95, low());
    advance(360, 60);
    const c5 = centre();
    const a50at5 = look(50, radarDebris(low(), f.aloft));
    // then nothing more is lofted (the tornado has left the town): the debris aloft spreads and
    // falls out, and its signature shrinks
    const aloftAt5 = look(50, [...f.aloft]);
    advance(600, 360, false);
    const aloftAt9 = look(50, [...f.aloft]);
    expect(with95).toBeGreaterThan(without95);
    // downstream: along the ground-relative wind aloft (the hodograph's mean over 1–6 km)
    const [he, hn] = [(1.5 + 10 + 18) / 3, (15 + 10 + 8) / 3];
    expect((c5.x - c1.x) * he + (c5.z - c1.z) * -hn).toBeGreaterThan(0);
    expect(a50at5).toBeGreaterThan(a50at1);
    expect(aloftAt9).toBeLessThan(aloftAt5);
  });
});

describe("Spec 20 v1.7 — paper and insulation in the debris signature", () => {
  test("RADAR-14: paper and insulation are binned with the other debris: paper a 0.1 mm sheet (ε 2.5), insulation fiberglass in air (ε 1.012); one real sheet or tuft is under 1e-6 m², a whole tracer less than one shingle", () => {
    const sigma = (kind: DebrisKind) => {
      const [L, W, T] = DEBRIS_KINDS[kind].dims;
      return 0.5 * L * W * reflectivity(kind, T);
    };
    expect(sigma("paper")).toBeLessThan(1e-6);
    expect(sigma("insulation")).toBeLessThan(1e-6);
    // insulation by its own permittivity, not the default (2.5 would make a 4 cm tuft reflect like a shingle)
    const e = 1.012;
    expect(reflectivity("insulation", 0.04)).toBeCloseTo(((Math.sqrt(e) - 1) / (Math.sqrt(e) + 1)) ** 2, 12);
    const shingle = sigma("shingle");
    expect(sigma("paper") * (LIGHT.quantum.paper / DEBRIS_KINDS.paper.mass)).toBeLessThan(shingle);
    expect(sigma("insulation") * (LIGHT.quantum.insulation / DEBRIS_KINDS.insulation.mass)).toBeLessThan(shingle);
    // binned like the rest: a tracer in the pool adds σ × the objects it stands for to its cell
    const f = new DebrisField(3);
    f.aloftOn = true;
    const p = f.addLight("paper", { x: 0, y: 800, z: 0 }, 2000, 0)!;
    const site: [number, number] = [-40, -30];
    const toStorm = (x: number, _y: number, z: number): [number, number] => [x / 1000, -z / 1000];
    const D = debrisEcho(radarDebris([] as RadarPiece[], f.lightBorn), toStorm, site, [0, 0])!;
    expect(D).toBeDefined();
    const sum = D.grid.reduce((a, v) => a + v, 0);
    expect(sum).toBeGreaterThan(0);
    expect(sum).toBeLessThanOrEqual(sigma("paper") * p.represents * (1 + 1e-9));
  });

  test("RADAR-15: wet paper and insulation: dry as RADAR-14; a sheet holding its own mass the layer rule's |R|² (500–2,000× dry), frozen under 10×; a tuft the mixing rule's (over 100×); a wet tracer in the debris echo by its water and height", () => {
    const lam = 0.107;
    const P = DEBRIS_KINDS.paper.dims;
    const I = DEBRIS_KINDS.insulation.dims;
    const mp = DEBRIS_KINDS.paper.mass;
    const mi = DEBRIS_KINDS.insulation.mass;
    const rel = (a: number, e: number) => Math.abs(a - e) / e;
    const low = 200;
    const high = WET.meltingLevel + 1;
    // dry: RADAR-14's values
    const dryP = reflectivity("paper", P[2]);
    const dryI = reflectivity("insulation", I[2]);
    expect(wetReflectivity("paper", P, 0, low)).toBe(dryP);
    expect(wetReflectivity("insulation", I, 0, low)).toBe(dryI);
    // paper: the sheet and its free water (beyond 0.3 of its mass, bound) as thin layers
    const layer = (W: number, eps: number, rho: number) => {
      const tw = Math.max(0, W - 0.3 * mp) / (rho * P[0] * P[1]);
      return Math.min(0.8, (Math.PI * (P[2] * 1.5 + tw * (eps - 1))) / lam) ** 2;
    };
    const soaked = wetReflectivity("paper", P, mp, low);
    expect(rel(soaked, layer(mp, 81, 1000))).toBeLessThanOrEqual(1e-9);
    expect(soaked / dryP).toBeGreaterThan(500);
    expect(soaked / dryP).toBeLessThan(2000);
    // bound water alone: as dry
    expect(rel(wetReflectivity("paper", P, 0.3 * mp, low), dryP)).toBeLessThanOrEqual(1e-9);
    const frozen = wetReflectivity("paper", P, mp, high);
    expect(rel(frozen, layer(mp, 3.17, 917))).toBeLessThanOrEqual(1e-9);
    expect(frozen / dryP).toBeGreaterThan(1);
    expect(frozen / dryP).toBeLessThan(10);
    // insulation: water as randomly oriented needles in the tuft (Polder–van Santen, dilute)
    const f = mi / 1000 / (I[0] * I[1] * I[2]);
    const e = 1.012 + (f / 3) * 80 * (1 + 4 / 82);
    const r = Math.min((Math.sqrt(e) - 1) / (Math.sqrt(e) + 1), (Math.PI * I[2] * (e - 1)) / lam);
    const tuft = wetReflectivity("insulation", I, mi, low);
    expect(rel(tuft, r * r)).toBeLessThanOrEqual(1e-9);
    expect(tuft / dryI).toBeGreaterThan(100);
    expect(wetReflectivity("insulation", I, mi, high) / dryI).toBeLessThan(10);
    // in the debris echo: a wet tracer adds a quarter of its surface × |R|² × its objects
    const piece = (water: number, y: number): RadarPiece => ({ pos: { x: 0, y, z: 0 }, resting: false, represents: 2000, kind: "paper", def: { dims: P }, water });
    const toStorm = (x: number, _y: number, z: number): [number, number] => [x / 1000, -z / 1000];
    const sum = (pc: RadarPiece) => debrisEcho([pc], toStorm, [-40, -30], [0, 0])!.grid.reduce((a, v) => a + v, 0);
    expect(rel(sum(piece(mp, 800)) / sum(piece(0, 800)), soaked / dryP)).toBeLessThanOrEqual(1e-6);
  });
});
