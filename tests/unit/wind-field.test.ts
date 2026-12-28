import { describe, expect, test } from "vitest";
import { efRating, mphToMs, msToMph } from "../../src/core/wind/efScale";
import { lifecycle } from "../../src/core/wind/lifecycle";
import { AIR_DENSITY } from "../../src/config/atmosphere";
import { CELL_STRUCTURE, INFLOW, OUTER_DECAY, SWIRL_PROFILE, WIND_PARAMS } from "../../src/config/wind";
import { PRESETS } from "../../src/config/presets";
import { defaultParams } from "../../src/sim/types";
import { peakGroundSpeed } from "../../src/core/wind/peak";
import { pressureDeficit } from "../../src/core/wind/pressure";
import { carriedFactors, carriedWeight, envFactor, heightFactor, inflowBound, swirlRatio, twoCellBlend, updraftDepthFor, verticalShape, windAt, windComponents } from "../../src/core/wind/windField";
import { baseState, check, hspeed, noTrack } from "../helpers";
import { makeStormSurface } from "../../src/core/storm/surfaceSample";
import { MULTI_VORTEX } from "../../src/config/wind";
import { multiVortexWeight, orbitRate, subvortexState, vortexCount, widthSwirl } from "../../src/core/wind/subvortex";
import type { SubvortexSeed } from "../../src/core/wind/subvortex";
import type { TornadoState } from "../../src/core/wind/types";
import { SPARE_RATE, WindRateBound } from "../../src/core/wind/rateBound";
import { createSim } from "../../src/sim/loop";
import { SIM_DEFAULTS } from "../../src/config/sim";

describe("Spec 01 — wind field", () => {
  test("WIND-01: |v_t| peaks at R_max aloft", () => {
    const s = baseState();
    let bestR = 0;
    let best = -1;
    for (let r = 5; r <= 800; r += 0.5) {
      const v = hspeed(windAt({ x: r, y: 300, z: 0 }, s, "open"));
      if (v > best) {
        best = v;
        bestR = r;
      }
    }
    expect(Math.abs(bestR - s.rMax) / s.rMax).toBeLessThan(0.01);
  });

  test("WIND-02: axisymmetric without translation", () => {
    const s = baseState();
    for (const r of [30, 150, 400]) {
      for (const z of [2, 20, 100]) {
        const speeds = Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return hspeed(windAt({ x: r * Math.cos(a), y: z, z: r * Math.sin(a) }, s, "suburban"));
        });
        for (const v of speeds) expect(Math.abs(v - speeds[0]!)).toBeLessThan(1e-9);
      }
    }
  });

  test("WIND-03: right side faster than left by 2·|V_trans|", () => {
    const vt = 12;
    const s = baseState({ velocity: { x: vt, z: 0 } }); // moving +X; right of path is +Z
    const right = hspeed(windAt({ x: 0, y: 300, z: s.rMax }, s, "open"));
    const left = hspeed(windAt({ x: 0, y: 300, z: -s.rMax }, s, "open"));
    expect(Math.abs(right - left - 2 * vt) / (2 * vt)).toBeLessThan(0.01);
  });

  test("WIND-04: the shallow layer's inflow at two layer depths is < 5% of its surface value (v4.0)", () => {
    const s = baseState({ updraftMax: 0 });
    for (const r of [80, 150, 400]) {
      const surface = windComponents(r, 0, s, "open").radial;
      const aloft = windComponents(r, 2 * s.inflowDepth, s, "open").radial;
      expect(Math.abs(aloft / surface)).toBeLessThan(0.05);
    }
  });

  test("WIND-05: in a one-cell vortex the radial flow is inward near the ground (v4.0)", () => {
    const s = baseState({ vMax: 30 }); // S = 1 ≤ S₁
    for (let r = 1; r <= 1500; r += 7) {
      const w = windAt({ x: r, y: 2, z: 0 }, s, "open");
      expect(w.x).toBeLessThan(0); // radial direction is +X here
    }
  });

  test("WIND-06: one-cell updraft in the core; |v_z| < 5% of W_max at 2·R_max in every regime", () => {
    const oneCell = baseState({ vMax: 60, updraftMax: 80 }); // S = 0.75 ≤ S₁
    expect(swirlRatio(oneCell)).toBeLessThanOrEqual(CELL_STRUCTURE.swirlOneCell);
    for (const r of [0, 30, 75, 120]) {
      expect(windAt({ x: r, y: 50, z: 0 }, oneCell, "open").y).toBeGreaterThan(0);
    }
    for (const updraftMax of [80, 40, 30, 20, 10]) {
      const s = baseState({ updraftMax });
      for (const z of [10, 50, 500]) {
        expect(Math.abs(windAt({ x: 2 * s.rMax, y: z, z: 0 }, s, "open").y)).toBeLessThan(0.05 * s.updraftMax);
      }
    }
  });

  const decaySlope = (s: ReturnType<typeof baseState>, rs: number[]) => {
    const pts = rs.map((r) => [Math.log(r), Math.log(windComponents(r, 300, s, "open").tangential)] as const);
    const n = pts.length;
    const mx = pts.reduce((a, p) => a + p[0], 0) / n;
    const my = pts.reduce((a, p) => a + p[1], 0) / n;
    return pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  };

  test("WIND-07: between R_max and r_o the decay follows r^(−α)", () => {
    const s = baseState(); // R_max 150, r_o = 1.5·R_max = 225
    const ro = WIND_PARAMS.outerReach.default * s.rMax;
    const slope = decaySlope(s, [1.02, 1.1, 1.2, 1.35, 1.5].map((k) => Math.min(k * s.rMax, ro)));
    expect(Math.abs(-slope - s.alpha) / s.alpha).toBeLessThan(0.02);
  });

  test("WIND-23: beyond r_o the decay is a free vortex, continuous at r_o", () => {
    const s = baseState();
    const ro = WIND_PARAMS.outerReach.default * s.rMax;
    const slope = decaySlope(s, [ro * 1.2, ro * 2, ro * 4, ro * 8, ro * 16]);
    expect(Math.abs(-slope - OUTER_DECAY.exponent) / OUTER_DECAY.exponent).toBeLessThan(0.02);
    const v = (r: number) => windComponents(r, 300, s, "open").tangential;
    expect(Math.abs(v(ro * (1 + 1e-12)) - v(ro)) / v(ro)).toBeLessThan(1e-9);
    // A user-set outer reach moves the switch point.
    const wide = baseState({ outerReach: 3 });
    const roW = 3 * wide.rMax;
    const slopeIn = decaySlope(wide, [160, 250, 350, 450]);
    expect(Math.abs(-slopeIn - wide.alpha) / wide.alpha).toBeLessThan(0.02);
    const slopeOut = decaySlope(wide, [roW * 1.2, roW * 4, roW * 16]);
    expect(Math.abs(-slopeOut - OUTER_DECAY.exponent)).toBeLessThan(0.02);
  });

  test("WIND-08: deterministic", () => {
    const s = baseState({ velocity: { x: 7, z: -3 } });
    const p = { x: 123.4, y: 17, z: -56.7 };
    expect(windAt(p, s, "urban")).toEqual(windAt(p, s, "urban"));
  });

  test("WIND-09: finite everywhere, including r = 0 and z = 0", () => {
    const states = [baseState(), baseState({ rMax: 1e-9 }), baseState({ vMax: 0 }), baseState({ velocity: { x: 5, z: 5 } })];
    const pts = [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 500, z: 0 },
      { x: 1e-12, y: 0, z: 0 },
      { x: 150, y: 0, z: 0 },
      { x: 1e5, y: 1e4, z: -1e5 },
      { x: 10, y: -5, z: 10 },
    ];
    for (const s of states)
      for (const p of pts)
        for (const t of ["open", "suburban", "urban"] as const) {
          const w = windAt(p, s, t);
          expect(Number.isFinite(w.x) && Number.isFinite(w.y) && Number.isFinite(w.z)).toBe(true);
        }
  });

  test("WIND-10: EF bounds map correctly", () => {
    const cases: [number, number | null][] = [
      [0, null], [64, null], [65, 0], [85, 0], [86, 1], [110, 1], [111, 2],
      [135, 2], [136, 3], [165, 3], [166, 4], [200, 4], [201, 5], [320, 5],
    ];
    for (const [mph, ef] of cases) expect(efRating(mphToMs(mph)), `${mph} mph`).toBe(ef);
  });

  test("WIND-11: rotation = −1 mirrors the field (left side stronger)", () => {
    const vt = 12;
    const s = baseState({ velocity: { x: vt, z: 0 }, rotation: -1 });
    const right = hspeed(windAt({ x: 0, y: 300, z: s.rMax }, s, "open"));
    const left = hspeed(windAt({ x: 0, y: 300, z: -s.rMax }, s, "open"));
    expect(left).toBeGreaterThan(right);
    // Mirror: the cyclonic field at (x, z) equals the anticyclonic one at (x, −z), reflected.
    const cyc = baseState({ velocity: { x: vt, z: 0 } });
    const a = windAt({ x: 40, y: 15, z: 90 }, cyc, "open");
    const b = windAt({ x: 40, y: 15, z: -90 }, s, "open");
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(b.z).toBeCloseTo(-a.z, 9);
    expect(b.y).toBeCloseTo(a.y, 9);
  });

  test("WIND-12: lifecycle spins up, matures and ropes out", () => {
    const p = { vPeak: 70, rMax: 200, tUp: 60, tMature: 180, tRope: 90 };
    expect(lifecycle(0, p).vMax).toBe(0);
    const mature = lifecycle(150, p);
    expect(mature.vMax).toBe(70);
    expect(mature.phase).toBe("mature");
    const end = lifecycle(330, p);
    expect(end.vMax).toBe(0);
    expect(end.rMax).toBeLessThan(mature.rMax);
    expect(lifecycle(300, p).phase).toBe("rope-out");
    expect(lifecycle(30, p).phase).toBe("spin-up");
    // v3.2: the core forms narrow and broadens behind the strength, R_max from 1.5·T_up
    expect(lifecycle(0, p).rMax).toBeCloseTo(0.35 * 200, 9);
    const W = (t: number) => {
      const u = Math.min(Math.max((t / 60 - 0.4) / 1.1, 0), 1);
      return u * u * (3 - 2 * u);
    };
    let prev = 0;
    for (let t = 0; t < 240; t += 0.5) {
      const r = lifecycle(t, p).rMax;
      expect(r).toBeCloseTo(200 * (0.35 + 0.65 * W(t)), 9);
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
    expect(lifecycle(90, p).rMax).toBeCloseTo(200, 9);
    expect(lifecycle(24, p).rMax).toBeCloseTo(70, 9); // not broadening before 0.4·T_up
    // continuous into rope-out, from whatever width it has then
    expect(Math.abs(lifecycle(240 + 1e-6, p).rMax - lifecycle(240 - 1e-6, p).rMax)).toBeLessThan(1e-3);
    const short = { ...p, tMature: 10 }; // rope-out starting before it is full width
    expect(Math.abs(lifecycle(70 + 1e-6, short).rMax - lifecycle(70 - 1e-6, short).rMax)).toBeLessThan(1e-3);
    expect(lifecycle(160, short).rMax).toBeCloseTo(0.3 * 200, 9);
  });

  test("WIND-13: peak tangential speed at z_p equals S_peak·V_max, → V_max aloft", () => {
    const s = baseState();
    let bestZ = 0;
    let best = -1;
    for (let z = 0; z <= 400; z += 0.25) {
      const v = windComponents(s.rMax, z, s, "open").tangential;
      if (v > best) {
        best = v;
        bestZ = z;
      }
    }
    expect(Math.abs(bestZ - s.zPeak)).toBeLessThanOrEqual(0.25);
    expect(Math.abs(best - s.overshoot * s.vMax) / (s.overshoot * s.vMax)).toBeLessThan(0.01);
    const aloft = windComponents(s.rMax, s.zPeak + 5 * SWIRL_PROFILE.fade, s, "open").tangential;
    expect(Math.abs(aloft - s.vMax) / s.vMax).toBeLessThan(0.01);
  });

  test("WIND-14: urban terrain slows near-ground wind more than open terrain", () => {
    const s = baseState();
    const p = { x: 150, y: 5, z: 0 };
    expect(hspeed(windAt(p, s, "urban"))).toBeLessThan(hspeed(windAt(p, s, "open")));
  });

  test("WIND-16: two-cell vortex has a central downdraft and an updraft ring, at R_max from the height D up and inside it below (v4.0)", () => {
    const s = baseState({ vMax: 90, updraftMax: 30 }); // S = 3 ≥ S₂
    expect(twoCellBlend(s)).toBe(1);
    const ring = (y: number) => {
      let bestR = 0;
      let best = -Infinity;
      for (let r = 0; r <= 3 * s.rMax; r += 0.5) {
        const w = windAt({ x: r, y, z: 0 }, s, "open").y;
        if (w > best) (best = w), (bestR = r);
      }
      return bestR / s.rMax;
    };
    for (const y of [2, 10, 30, 100, 300, 500, 900]) {
      expect(windAt({ x: 0, y, z: 0 }, s, "open").y).toBeLessThan(0);
      expect(windAt({ x: s.rMax, y, z: 0 }, s, "open").y).toBeGreaterThan(0);
      if (y >= 500) expect(Math.abs(ring(y) - 1)).toBeLessThan(0.02);
      else {
        expect(ring(y)).toBeGreaterThan(0.6);
        expect(ring(y)).toBeLessThan(1);
      }
    }
  });

  test("WIND-17: axis vertical flow falls smoothly from updraft to downdraft as swirl rises (v4.0: monotonically from D up)", () => {
    const { swirlOneCell: s1, swirlTwoCell: s2 } = CELL_STRUCTURE;
    const w = 30;
    for (const y of [20, 100, 300, INFLOW.updraftDepth, 1200]) {
      const at = (S: number) => windAt({ x: 0, y, z: 0 }, baseState({ vMax: S * w, updraftMax: w }), "open").y;
      let prev = Infinity;
      for (let i = 0; i <= 300; i++) {
        const v = at(s1 + ((s2 - s1) * i) / 300);
        if (y >= INFLOW.updraftDepth) expect(v).toBeLessThanOrEqual(prev + 1e-12);
        if (Number.isFinite(prev)) expect(Math.abs(prev - v)).toBeLessThan(0.01 * w); // no jumps
        prev = v;
      }
      expect(at(s1)).toBeGreaterThan(0);
      expect(prev).toBeLessThan(0);
    }
  });

  test("WIND-18: center pressure deficit = ρ·V²·((1 − m)/(2α) + m/(2α_o) + ½)", () => {
    const ao = OUTER_DECAY.exponent;
    for (const [vMax, alpha] of [[60, 0.6], [30, 1.0], [90, 0.5]] as const) {
      const s = baseState({ vMax, alpha });
      const m = Math.pow(WIND_PARAMS.outerReach.default, -2 * alpha);
      // At outer reach 1 the decay is 1/r from the core edge (the classic Rankine deficit with α_o).
      const s1 = baseState({ vMax, alpha, outerReach: 1 });
      const e1 = AIR_DENSITY * vMax * vMax * (1 / (2 * ao) + 0.5);
      expect(Math.abs(pressureDeficit(0, s1) - e1) / e1).toBeLessThan(1e-9);
      const expected = AIR_DENSITY * vMax * vMax * ((1 - m) / (2 * alpha) + m / (2 * ao) + 0.5);
      if (alpha === ao) expect(Math.abs(expected / (AIR_DENSITY * vMax * vMax * (1 / (2 * alpha) + 0.5)) - 1)).toBeLessThan(1e-12);
      expect(Math.abs(pressureDeficit(0, s) - expected) / expected).toBeLessThan(1e-9);
    }
  });

  test("WIND-19: pressure deficit is continuous, monotone, and in cyclostrophic balance", () => {
    const s = baseState();
    const R = s.rMax;
    expect(Math.abs(pressureDeficit(R - 1e-9, s) - pressureDeficit(R, s)) / pressureDeficit(R, s)).toBeLessThan(1e-6);
    const ro = WIND_PARAMS.outerReach.default * R;
    expect(Math.abs(pressureDeficit(ro - 1e-9, s) - pressureDeficit(ro, s)) / pressureDeficit(ro, s)).toBeLessThan(1e-6);
    let prev = Infinity;
    for (let r = 0; r <= 3000; r += 5) {
      const p = pressureDeficit(r, s);
      expect(p).toBeLessThanOrEqual(prev);
      prev = p;
    }
    for (const r of [20, 75, 140, 160, 250, 299, 301, 900, 2500]) {
      const h = 1e-3;
      const dpdr = (pressureDeficit(r + h, s) - pressureDeficit(r - h, s)) / (2 * h);
      const vt = windComponents(r, 300, s, "open").tangential;
      const expected = -(AIR_DENSITY * vt * vt) / r;
      expect(Math.abs(dpdr - expected) / Math.abs(expected)).toBeLessThan(0.005);
    }
  });

  test("WIND-21: the strongest setting stays within measured tornado winds", () => {
    const at = (v: number) => peakGroundSpeed(baseState({ vMax: v, rMax: 300, velocity: { x: 15, z: 0 } }), "open", 10);
    expect(at(94)).toBeLessThanOrEqual(135);
    const maxMph = msToMph(at(WIND_PARAMS.vPeak.max));
    expect(maxMph).toBeGreaterThanOrEqual(380);
    expect(maxMph).toBeLessThanOrEqual(400);
  });

  test("WIND-20: environmental wind follows the surface layer below 10 m", () => {
    const s = baseState({ vMax: 0, velocity: { x: 15, z: 0 } }); // no vortex: environment only
    for (const z of [10, 50, 300]) expect(hspeed(windAt({ x: 0, y: z, z: 0 }, s, "open"))).toBeCloseTo(15, 9);
    const at1 = hspeed(windAt({ x: 0, y: 1, z: 0 }, s, "open"));
    expect(at1).toBeLessThan(15);
    expect(at1).toBeCloseTo(15 * envFactor(1, "open"), 9);
    expect(hspeed(windAt({ x: 0, y: 1, z: 0 }, s, "urban"))).toBeLessThan(at1);
  });

  test("WIND-22: translation is carried with the vortex; far away the wind is the environment's", () => {
    // Swirl removed (vMax 0) to see the carried wind alone, at 10 m.
    for (const fwd of [5, 15, 30]) {
      const s = baseState({ vMax: 0, rMax: 300, alpha: 0.6, velocity: { x: fwd, z: 0 } });
      const at = (r: number) => windAt({ x: 0, y: 10, z: r }, s, "open");
      const env = Math.min(fwd, 10);
      for (const r of [0, 150, 300, 600, 1500, 6000, 15000]) {
        const ro = WIND_PARAMS.outerReach.default * 300;
        const g =
          r <= 300 ? 1 : r <= ro ? Math.pow(300 / r, 0.6) : Math.pow(300 / ro, 0.6) * Math.pow(ro / r, OUTER_DECAY.exponent);
        const want = g * fwd + (1 - g) * env;
        const w = at(r);
        expect(Math.abs(w.x - want) / want).toBeLessThan(1e-9);
        expect(w.z).toBeCloseTo(0, 12); // along the motion
      }
      let prev = Infinity;
      for (let r = 300; r <= 15000; r += 300) {
        const u = hspeed(at(r));
        expect(u).toBeLessThanOrEqual(prev + 1e-9);
        prev = u;
      }
      if (fwd > env) expect((hspeed(at(50 * 300)) - env) / (fwd - env)).toBeLessThan(0.15);
    }
  });

  test("WIND-24: preset EF0 path widths match damage surveys (the typical EF4, v3.5)", () => {
    const EF0 = mphToMs(65);
    // as the app runs it: in its storm's wind, here 10 m/s everywhere (v4.0)
    const n = 5;
    const wind = makeStormSurface({ version: 1, x0: -40, y0: -40, d: 20, n, u: new Float32Array(n * n).fill(8), v: new Float32Array(n * n).fill(6), kind: new Uint8Array(n * n), hot: null, nearMax: 10 }, 0, 0, 1, 0);
    const width = (id: string, outerReach?: number) => {
      const q = { ...defaultParams(), ...PRESETS.find((p) => p.id === id)!.params };
      const s = baseState({
        outerReach,
        vMax: q.vPeak, rMax: q.rMax, alpha: q.alpha, inflowRatio: q.inflowRatio, inflowDepth: q.inflowLayer * q.rMax,
        updraftMax: q.updraftMax, overshoot: q.overshoot, zPeak: q.zPeak, velocity: { x: q.translationSpeed, z: 0 },
        updraftDepth: updraftDepthFor(q.cloudBase), storm: wind,
      });
      // Peak 10 m wind over the pass at each lateral offset; the EF0 edge on each side.
      const edge = (side: 1 | -1) => {
        let last = 0;
        for (let y = 10; y < 15000; y += 10) {
          let m = 0;
          for (let x = -4 * y - 2000; x <= 4 * y + 2000; x += 20) m = Math.max(m, hspeed(windAt({ x, y: 10, z: side * y }, s, "open")));
          if (m >= EF0) last = y;
          else if (y > 3 * q.rMax) break;
        }
        return last;
      };
      return edge(1) + edge(-1);
    };
    const ef3 = width("ef3-strong"), ef4 = width("ef4-wedge"), ef5 = width("ef5-extreme"), ef4t = width("ef4-typical");
    expect(ef3).toBeGreaterThanOrEqual(300);
    expect(ef3).toBeLessThanOrEqual(1000);
    expect(ef4).toBeGreaterThanOrEqual(800);
    expect(ef4).toBeLessThanOrEqual(2400); // Tuscaloosa–Birmingham 2011 (EF4): up to 2.4 km
    // the typical EF4 (v3.5): EF-era EF4 widths (Spec 07 decision 6)
    expect(ef4t).toBeGreaterThanOrEqual(500);
    expect(ef4t).toBeLessThanOrEqual(1000);
    expect(ef5).toBeGreaterThanOrEqual(1600);
    expect(ef5).toBeLessThanOrEqual(2800);
    // A larger outer reach widens the path.
    expect(width("ef5-extreme", 3)).toBeGreaterThan(ef5);
    expect(width("ef5-extreme", 1)).toBeLessThan(ef5);
  });

  test("WIND-15: vertical profile is continuous at z_p", () => {
    const s = baseState();
    for (const t of ["open", "suburban", "urban"] as const) {
      for (const r of [50, 150, 600]) {
        const below = heightFactor(r, s.zPeak - 1e-9, s, t);
        const at = heightFactor(r, s.zPeak, s, t);
        expect(Math.abs(below - at) / at).toBeLessThan(1e-6);
      }
    }
  });
});

describe("Spec 01 v3.0 — the storm's wind as the far field", () => {
  // a uniform storm wind: 12 m/s storm-frame east, 5 m/s north, in a frame turned by 0.7 rad
  const n = 5;
  const grid = { version: 1, x0: -40, y0: -40, d: 20, n, u: new Float32Array(n * n).fill(12), v: new Float32Array(n * n).fill(5), kind: new Uint8Array(n * n), hot: null, nearMax: 13 };
  const a = 0.7;
  const storm = makeStormSurface(grid, 300, -200, Math.cos(a), Math.sin(a));
  const S = { x: Math.cos(a) * 12 + Math.sin(a) * 5, z: Math.sin(a) * 12 - Math.cos(a) * 5 };
  const V = { x: 14, z: -6 };
  const s0 = baseState({ velocity: V });
  const s1 = { ...s0, storm };

  test("WIND-30: with a storm the carried wind is g·V_trans + (1 − g)·V_storm at 10 m, slowed below by the power law", () => {
    for (const r of [0, 50, 150, 300, 900, 3000, 20000]) {
      const p = { x: r, y: 10, z: 0 };
      const g = carriedWeight(r, s0);
      const w0 = windAt(p, s0, "open");
      const w1 = windAt(p, s1, "open");
      // the same vortex; only the carried part differs: g·V + (1 − g)·S instead of k·V
      const k = carriedFactors(r, s0);
      // (and the slow inflow, which gives way to the storm's wind as well: v4.0, WIND-39)
      const slow = windComponents(r, 10, s0, "open", g).radial - windComponents(r, 10, s0, "open").radial;
      const ex = w0.x - k * V.x + g * V.x + (1 - g) * S.x + slow;
      const ez = w0.z - k * V.z + g * V.z + (1 - g) * S.z;
      expect(Math.abs(w1.x - ex)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(ex)));
      expect(Math.abs(w1.z - ez)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(ez)));
      expect(w1.y).toBe(w0.y);
    }
    // inside the core: the full translation; far away: the storm's wind
    expect(windAt({ x: 100, y: 300, z: 0 }, s1, "open")).toEqual(windAt({ x: 100, y: 300, z: 0 }, s0, "open"));
    const far = { x: 30000, y: 10, z: 0 };
    const wf = windAt(far, s1, "open");
    expect(Math.hypot(wf.x - S.x, wf.z - S.z)).toBeLessThan(0.05 * Math.hypot(S.x, S.z) + 0.5);
    // below 10 m the carried part slows by the terrain's power law
    const lo = windAt({ x: 30000, y: 2, z: 0 }, s1, "urban");
    const hi = windAt({ x: 30000, y: 10, z: 0 }, s1, "urban");
    expect(Math.hypot(lo.x, lo.z)).toBeLessThan(Math.hypot(hi.x, hi.z));
    // the storm's share at 2 m is envFactor(2) of its share at 10 m
    // (the slow inflow's own change with a storm taken off: v4.0)
    const g = carriedWeight(30000, s0);
    const slow = (y: number) => windComponents(30000, y, s0, "urban", g).radial - windComponents(30000, y, s0, "urban").radial;
    const d2 = windAt({ x: 30000, y: 2, z: 0 }, s1, "urban").x - windAt({ x: 30000, y: 2, z: 0 }, s0, "urban").x - slow(2);
    const d10 = hi.x - windAt({ x: 30000, y: 10, z: 0 }, s0, "urban").x - slow(10);
    expect(d2 / d10).toBeCloseTo(envFactor(2, "urban"), 9);
  });
});

describe("Spec 01 v3.0 — multi-vortex mode", () => {
  // A seed that puts every vortex at full strength at orbit 0 (a_i = 0.75 + 0.25·sin(π/2) = 1).
  const fullSeed = (phase = 0.3): SubvortexSeed => ({ phase, period: new Float64Array(6).fill(1), strengthPhase: new Float64Array(6).fill(Math.PI / 2) });
  // V 60, W 30, δ 50: S_v = 2·R/100, so R 400 is fully multi-vortex (m = 1) and R 145 half (m = 0.5).
  const multi = (N: number, o: Partial<TornadoState> = {}, orbit = 0, seed = fullSeed()) => {
    const s = baseState({ rMax: 400, ...o });
    return { single: s, multi: { ...s, subvortices: subvortexState(s, N, orbit, seed)! } };
  };
  const angDiff = (a: number, b: number) => Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

  test("WIND-25: with no subvortex state, or m = 0, windAt gives the single vortex's field exactly (v4.0)", () => {
    const { single, multi: m } = multi(5);
    const zero = { ...single, subvortices: { ...m.subvortices, weight: 0 } };
    for (const terrain of ["open", "suburban", "urban"] as const)
      for (let k = 0; k < 4000; k++) {
        const a = k * 2.399;
        const r = 3 * single.rMax * ((k * 0.618) % 1);
        const p = { x: r * Math.cos(a), y: [0, 1, 3, 10, 20, 60, 600][k % 7]!, z: r * Math.sin(a) };
        const w0 = windAt(p, single, terrain);
        const w1 = windAt(p, zero, terrain);
        expect([w1.x, w1.y, w1.z]).toEqual([w0.x, w0.y, w0.z]);
        expect(windComponents(r, p.y, zero, terrain)).toEqual(windComponents(r, p.y, single, terrain));
      }
    // the sim's state has none where the swirl calls for none (the EF0–EF2 presets, all their life)
    for (const id of ["ef0-rope", "ef1-small", "ef2-cone"]) {
      const p = { ...defaultParams(), ...PRESETS.find((x) => x.id === id)!.params };
      for (let t = 0; t <= p.tUp + p.tMature + p.tRope; t += 0.5) expect(subvortexState({ ...lifecycle(t, p), updraftMax: p.updraftMax, rotation: 1, alpha: p.alpha }, 2, 0, fullSeed())).toBeUndefined();
    }
  });

  test("WIND-26: round R_max at z_p the speed peaks at each suction vortex; the peak holds; the mean drops; aloft they fade", () => {
    const A = MULTI_VORTEX.share;
    for (const [N, R, mExp] of [[2, 400, 1], [3, 400, 1], [4, 400, 1], [5, 400, 1], [6, 400, 1], [3, 145, 0.5]] as const) {
      const { single, multi: s } = multi(N, { rMax: R });
      const sv = s.subvortices!;
      expect(sv.weight).toBeCloseTo(mExp, 2);
      const speeds: number[] = [];
      const n = 3600;
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * k) / n;
        speeds.push(hspeed(windAt({ x: R * Math.cos(a), y: single.zPeak, z: R * Math.sin(a) }, s, "open")));
      }
      const peak1 = hspeed(windAt({ x: R, y: single.zPeak, z: 0 }, single, "open"));
      const top = Math.max(...speeds);
      // N maxima, one at each vortex's angle (above halfway from the ring's level to the top)
      const level = (1 - A * sv.weight) * peak1;
      const maxima: number[] = [];
      for (let k = 0; k < n; k++) if (speeds[k]! > speeds[(k + n - 1) % n]! && speeds[k]! >= speeds[(k + 1) % n]! && speeds[k]! > (level + top) / 2) maxima.push((2 * Math.PI * k) / n);
      expect(maxima.length).toBe(N);
      for (const a of sv.angle) expect(Math.min(...maxima.map((b) => angDiff(a, b)))).toBeLessThan((2 * Math.PI) / 180);
      // the highest, on the circle and anywhere near the core, is the single vortex's peak
      expect(Math.abs(top / peak1 - 1)).toBeLessThan(0.03);
      let anywhere = 0;
      let anywhere1 = 0;
      for (let r = 0.5 * R; r <= 1.5 * R; r += 2)
        for (let k = 0; k < 720; k++) {
          const a = (2 * Math.PI * k) / 720;
          const p = { x: r * Math.cos(a), y: single.zPeak, z: r * Math.sin(a) };
          anywhere = Math.max(anywhere, hspeed(windAt(p, s, "open")));
          anywhere1 = Math.max(anywhere1, hspeed(windAt(p, single, "open")));
        }
      expect(Math.abs(anywhere / anywhere1 - 1)).toBeLessThan(0.03);
      // the mean drops by between A·m/2 and A·m of the peak (the vortices carry the rest)
      const mean = speeds.reduce((x, y) => x + y) / n;
      expect(mean / peak1).toBeGreaterThan(1 - A * sv.weight);
      expect(mean / peak1).toBeLessThan(1 - (A * sv.weight) / 2);
      // above z_p + 3·H_s the field is the single vortex's within 3 % of V_max
      for (const z of [single.zPeak + 3 * MULTI_VORTEX.fadeHeight, 900])
        for (let r = 0.5 * R; r <= 1.5 * R; r += 5)
          for (let k = 0; k < 90; k++) {
            const a = (2 * Math.PI * k) / 90;
            const p = { x: r * Math.cos(a), y: z, z: r * Math.sin(a) };
            const w = windAt(p, s, "open");
            const w1 = windAt(p, single, "open");
            expect(Math.hypot(w.x - w1.x, w.y - w1.y, w.z - w1.z)).toBeLessThan(0.03 * single.vMax);
          }
    }
  });

  test("WIND-27: the suction vortices orbit at k_Ω·V_max/R_max with strengths in 0.5–1; seeded", () => {
    const p = { ...defaultParams(), ...PRESETS.find((x) => x.id === "ef5-extreme")!.params };
    const run = (seed: number, until: number) => {
      const sim = noTrack(createSim({ buildings: false, multiVortex: true, start: { x: 0, z: 0 }, maxFrameDt: 10 }, seed, p));
      const out: { t: number; angle: number[]; strength: number[] }[] = [];
      const dt = SIM_DEFAULTS.dt;
      for (let k = 0; k < Math.round(until / dt); k++) {
        sim.advance(dt);
        const sv = sim.snapshot.tornado.subvortices;
        if (sv) out.push({ t: sim.snapshot.time, angle: [...sv.angle], strength: [...sv.strength] });
      }
      return out;
    };
    const a = run(7, 1.5 * p.tUp + 3); // (v3.2: full width from 1.5·T_up)
    expect(a.length).toBeGreaterThan(100);
    // (v3.3: with lives, within 0–1)
    for (const e of a) for (const v of e.strength) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    // in the mature stage: each step turns them by Ω·dt, with the parent's flow (cyclonic: −φ)
    // (v3.3: a living vortex, within its life: alive at both steps)
    const omega = (MULTI_VORTEX.orbitK * p.vPeak) / p.rMax;
    expect(orbitRate({ vMax: p.vPeak, rMax: p.rMax })).toBeCloseTo(omega, 12);
    const mature = a.filter((e) => e.t > 1.5 * p.tUp + 0.5);
    expect(mature.length).toBeGreaterThan(100);
    let turned = 0;
    for (let k = 1; k < mature.length; k++)
      for (let i = 0; i < mature[k]!.angle.length; i++) {
        if (!(mature[k]!.strength[i]! > 0 && mature[k - 1]!.strength[i]! > 0)) continue;
        turned++;
        const d = mature[k]!.angle[i]! - mature[k - 1]!.angle[i]!;
        expect(Math.abs(d + p.rotation * omega * SIM_DEFAULTS.dt) / (omega * SIM_DEFAULTS.dt)).toBeLessThan(1e-9);
      }
    expect(turned).toBeGreaterThan(100);
    // the same seed gives the same vortices, a different seed different phases
    expect(run(7, 1.5 * p.tUp + 3)).toEqual(a);
    const b = run(8, 60); // (v3.2: a violent tornado forms narrow, its vortices come as it broadens)
    expect(b.length).toBeGreaterThan(0);
    expect(b[0]!.t).toBe(a[0]!.t);
    expect(b[0]!.angle[0]).not.toBe(a[0]!.angle[0]);
  });

  test("WIND-28: N and m from the width-aware swirl, for the presets (the typical EF4, v3.5), a weak wide tornado and the life cycle", () => {
    const at = (id: string) => {
      const p = { ...defaultParams(), ...PRESETS.find((x) => x.id === id)!.params };
      const sv = widthSwirl({ vMax: p.vPeak, rMax: p.rMax, updraftMax: p.updraftMax });
      return { m: multiVortexWeight(sv), N: vortexCount(sv), p };
    };
    for (const id of ["ef0-rope", "ef1-small", "ef2-cone"]) expect(at(id).m).toBe(0);
    const ef3 = at("ef3-strong");
    expect(ef3.m).toBeGreaterThan(0);
    expect(ef3.m).toBeLessThan(0.2);
    expect(ef3.N).toBe(2);
    expect(at("ef4-wedge").m).toBeGreaterThan(0.95);
    expect(at("ef4-wedge").N).toBe(5); // V_peak 59 (Spec 07 v1.24)
    expect(at("ef5-extreme").m).toBeGreaterThan(0.95);
    expect(at("ef5-extreme").N).toBe(6);
    // the typical EF4 (v3.5): borderline, like the EF3
    const ef4t = at("ef4-typical");
    expect(ef4t.m).toBeGreaterThan(0);
    expect(ef4t.m).toBeLessThan(0.2);
    expect(ef4t.N).toBe(2);
    // wider is more: monotonic in R_max at the same V_max and W_max, rising through the transition
    let last = -1;
    for (let R = 20; R <= 800; R += 5) {
      const m = multiVortexWeight(widthSwirl({ vMax: 42, rMax: R, updraftMax: 32 }));
      expect(m).toBeGreaterThanOrEqual(last);
      if (last > 0 && last < 1) expect(m).toBeGreaterThan(last);
      last = m;
    }
    const wide = multiVortexWeight(widthSwirl({ vMax: 26, rMax: 300, updraftMax: defaultParams().updraftMax }));
    expect(wide).toBeGreaterThan(0.2);
    expect(wide).toBeLessThan(0.5);
    // through the life cycle (EF4 wedge): none at formation, rising through the spin-up, full in the
    // mature stage, falling through the rope-out, none at its end
    const { p } = at("ef4-wedge");
    const mAt = (t: number) => multiVortexWeight(widthSwirl({ ...lifecycle(t, p), updraftMax: p.updraftMax }));
    expect(mAt(0)).toBe(0);
    expect(mAt(p.tUp + p.tMature + p.tRope)).toBe(0);
    expect(mAt(p.tUp + p.tMature / 2)).toBeGreaterThan(0.95);
    for (let t = 0; t < p.tUp; t += 0.5) expect(mAt(t + 0.5)).toBeGreaterThanOrEqual(mAt(t));
    for (let t = p.tUp + p.tMature; t < p.tUp + p.tMature + p.tRope; t += 0.5) expect(mAt(t + 0.5)).toBeLessThanOrEqual(mAt(t));
    // and the sim's own state follows it: none at formation
    const sim = createSim({ buildings: false, multiVortex: true, start: { x: 0, z: 0 } }, 1, p);
    expect(sim.snapshot.tornado.subvortices).toBeUndefined();
  });

  test("WIND-29: the field stays finite and continuous with suction vortices", () => {
    for (const N of [2, 4, 6]) {
      const { multi: s } = multi(N, {}, 1.234, { ...fullSeed(), strengthPhase: new Float64Array([0.1, 1, 2, 3, 4, 5]) });
      const sv = s.subvortices!;
      const rc = sv.coreRadius;
      const eps = 1e-6;
      const jump = (x: number, z: number, y: number) => {
        for (const [ex, ez] of [[eps, 0], [0, eps], [eps, eps]] as const) {
          const a = windAt({ x: x - ex, y, z: z - ez }, s, "open");
          const b = windAt({ x: x + ex, y, z: z + ez }, s, "open");
          const c = windAt({ x, y, z }, s, "open");
          for (const v of [c.x, c.y, c.z]) expect(Number.isFinite(v)).toBe(true);
          expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / Math.max(Math.hypot(c.x, c.y, c.z), 1)).toBeLessThan(1e-6);
        }
      };
      for (let i = 0; i < N; i++)
        for (const y of [2, 20, 300])
          for (const d of [0, rc, 2 * rc, 4 * rc])
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI) / 4;
              jump(sv.x[i]! + d * Math.cos(a), sv.z[i]! + d * Math.sin(a), y);
            }
      // the edge of their reach round the ring, and the axis
      for (let k = 0; k < 360; k++) {
        const a = (2 * Math.PI * k) / 360;
        for (const r of [sv.orbitRadius - 4 * rc, sv.orbitRadius + 4 * rc]) jump(r * Math.cos(a), r * Math.sin(a), 10);
      }
      jump(0, 0, 10);
    }
  });
});

describe("Spec 01 v3.3 — suction vortex lives", () => {
  test("WIND-33: each suction vortex lives and dies: its strength follows its lives, it forms unevenly placed, more open as m rises; bounds hold", async () => {
    const { createRng, hashUniform } = await import("../../src/core/math/rng");
    const { seedSubvortices, subvortexWind, SUB, vortexSpeedBound, vortexRateBound } = await import("../../src/core/wind/subvortex");
    const MV = MULTI_VORTEX;
    const ss = (x: number) => {
      const u = Math.min(Math.max(x, 0), 1);
      return u * u * (3 - 2 * u);
    };
    const angDiff = (a: number, b: number) => Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    const seed = seedSubvortices(createRng(11));
    const lv = seed.lives!;
    expect(lv).toBeDefined();
    for (let i = 0; i < MV.countMax; i++) {
      expect(lv.cycle[i]).toBeGreaterThanOrEqual(MV.lifeCycleMin);
      expect(lv.cycle[i]).toBeLessThanOrEqual(MV.lifeCycleMax);
      expect(lv.offset[i]).toBeGreaterThanOrEqual(0);
      expect(lv.offset[i]).toBeLessThan(1);
    }
    // the rule, written out
    const life = (i: number, theta: number, m: number, N: number) => {
      const x = theta / (2 * Math.PI * lv.cycle[i]!) + lv.offset[i]!;
      const k = Math.floor(x);
      const u = x - k;
      const d = MV.lifeAliveMin + (MV.lifeAliveMax - MV.lifeAliveMin) * hashUniform(lv.key, i, 3 * k);
      const peak = MV.lifePeakMin + (1 - MV.lifePeakMin) * hashUniform(lv.key, i, 3 * k + 1);
      const j = MV.lifePlaceMin + (MV.lifePlaceMax - MV.lifePlaceMin) * hashUniform(lv.key, i, 3 * k + 2);
      const g = i < MV.countMin ? 1 : Math.min(Math.max(MV.countMin + (N - MV.countMin) * m - i, 0), 1);
      const env = u < d ? ss(u / (MV.lifeRise * d)) * ss((d - u) / (MV.lifeDecay * d)) : 0;
      return { a: g * peak * env, k, d, peak, j };
    };
    // m = 1 (R 400), N = 5, over 30 orbits (a life's plateau is at least 0.24 rad: sampled)
    const N = 5;
    const s = baseState({ rMax: 400 });
    const dTheta = 0.01;
    let prev: ReturnType<typeof subvortexState> | undefined;
    const counts = new Set<number>();
    let uneven = 0;
    const lives: number[] = []; // each finished life's length (rad of orbit)
    const born = new Float64Array(N).fill(-1);
    const peaks = new Float64Array(N);
    for (let theta = 0; theta < 30 * 2 * Math.PI; theta += dTheta) {
      const sv = subvortexState(s, N, theta, seed)!;
      expect(sv.weight).toBe(1);
      let alive = 0;
      const living: number[] = [];
      for (let i = 0; i < N; i++) {
        const want = life(i, theta, 1, N);
        const a = sv.strength[i]!;
        check(Math.abs(a - want.a) < 0.5e-12, () => `vortex ${i} at ${theta} rad: strength ${a}, not ${want.a}`);
        check(a >= 0 && a <= 1, () => `vortex ${i} at ${theta} rad: strength ${a}`);
        if (a > 0) {
          alive++;
          living.push(sv.angle[i]!);
          // placed at j_k of its sector, moving with the flow
          check(angDiff(sv.angle[i]!, seed.phase + (2 * Math.PI * (i + want.j)) / N - s.rotation * theta) < 1e-9, () => `vortex ${i} at ${theta} rad: not in its place`);
          if (prev && prev.strength[i]! > 0) check(angDiff(sv.angle[i]! - prev.angle[i]!, -s.rotation * dTheta) < 1e-9, () => `vortex ${i} at ${theta} rad: not moving with the flow`);
          if (born[i]! === -1) born[i] = theta === 0 ? -2 : theta; // (-2: alive at the start, a part life)
          peaks[i] = Math.max(peaks[i]!, a);
        } else if (born[i]! === -2) {
          born[i] = -1;
          peaks[i] = 0;
        } else if (born[i]! >= 0) {
          lives.push(theta - born[i]!);
          // its peak: a_k (the plateau is reached), in [0.6, 1]
          expect(peaks[i]).toBeGreaterThanOrEqual(MV.lifePeakMin - 1e-6);
          expect(peaks[i]).toBeLessThanOrEqual(1);
          born[i] = -1;
          peaks[i] = 0;
        }
        // continuous in θ, within the state's rate bound
        if (prev) check(Math.abs(a - prev!.strength[i]!) <= sv.strengthRate * dTheta * (1 + 1e-9) + 1e-12, () => `vortex ${i} at ${theta} rad: its strength jumps`);
      }
      counts.add(alive);
      // two living vortices never closer than 0.3 of the even spacing
      living.sort((x, y) => x - y);
      for (let p = 0; p < living.length; p++)
        for (let q = p + 1; q < living.length; q++) check(angDiff(living[p]!, living[q]!) >= MV.lifeSpacing * ((2 * Math.PI) / N) - 1e-9, () => `at ${theta} rad: two living vortices too close`);
      if (alive >= 3) {
        const g = living.map((x) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).sort((x, y) => x - y);
        const gaps = g.map((x, q) => (q + 1 < g.length ? g[q + 1]! - x : g[0]! + 2 * Math.PI - x));
        if (Math.max(...gaps) > 1.5 * Math.min(...gaps)) uneven++;
      }
      prev = sv;
    }
    // the number living varies; the spacing is uneven
    expect(counts.size).toBeGreaterThanOrEqual(3);
    expect(uneven).toBeGreaterThan(100);
    // lives at the EF4 preset's mature orbit: 10–60 s (Ω = k_Ω·V/R)
    const ef4 = PRESETS.find((x) => x.id === "ef4-wedge")!.params;
    const omega4 = orbitRate({ vMax: ef4.vPeak!, rMax: ef4.rMax! });
    expect(lives.length).toBeGreaterThan(50);
    for (const L of lives) {
      expect(L / omega4).toBeGreaterThan(10);
      expect(L / omega4).toBeLessThan(60);
    }
    // the same seed, the same lives; another seed, other lives
    expect(subvortexState(s, N, 7.3, seedSubvortices(createRng(11)))).toEqual(subvortexState(s, N, 7.3, seed));
    expect(subvortexState(s, N, 7.3, seedSubvortices(createRng(12)))!.strength).not.toEqual(subvortexState(s, N, 7.3, seed)!.strength);
    // a seed without lives: v3.1's steady vortices, exactly
    const steady = { phase: seed.phase, period: seed.period, strengthPhase: seed.strengthPhase };
    for (const theta of [0, 1.3, 17.9]) {
      const sv = subvortexState(s, N, theta, steady)!;
      for (let i = 0; i < N; i++) {
        expect(sv.strength[i]).toBe(MV.strengthMean + MV.strengthAmp * Math.sin(theta / steady.period[i]! + steady.strengthPhase[i]!));
        expect(sv.angle[i]).toBe(steady.phase + (2 * Math.PI * i) / N - s.rotation * theta);
      }
    }
    // more open as m rises: slot i ≥ 2 is 0 while m ≤ (i − 2)/(N − 2); slots 0–1 are not gated
    const N6 = 6;
    for (const R of [95, 120, 145, 170, 200, 260]) {
      const sm = baseState({ rMax: R });
      const m = multiVortexWeight(widthSwirl(sm));
      for (let theta = 0; theta < 6 * 2 * Math.PI; theta += 0.05) {
        const sv = subvortexState(sm, N6, theta, seed);
        if (!sv) continue;
        for (let i = 0; i < N6; i++) {
          expect(sv.strength[i]).toBeCloseTo(life(i, theta, m, N6).a, 12);
          if (i >= 2 && m <= (i - 2) / (N6 - 2)) expect(sv.strength[i]).toBe(0);
          if (i < 2) expect(sv.strength[i]).toBeCloseTo(life(i, theta, 1, N6).a, 12);
        }
      }
    }
    // the speed and rate bounds hold with uneven, living and dead vortices
    const sb = baseState({ rMax: 400 });
    const omega = orbitRate(sb);
    const dt = 0.02;
    let worstSpeed = 0;
    let worstRate = 0;
    for (let theta = 0.3; theta < 12; theta += 0.37) {
      const sv = subvortexState(sb, N, theta, seed)!;
      const sv2 = subvortexState(sb, N, theta + omega * dt, seed)!;
      for (let k = 0; k < 400; k++) {
        const r = sv.orbitRadius + (k % 20 - 10) * 0.45 * sv.coreRadius;
        const ang = (2 * Math.PI * Math.floor(k / 20)) / 20 + theta;
        const dx = r * Math.cos(ang);
        const dz = r * Math.sin(ang);
        subvortexWind(sv, dx, dz, r, 0, sb.zPeak, sb.vMax, 1);
        const w1 = { x: SUB.x, z: SUB.z };
        const sp = Math.hypot(w1.x, w1.z) / sb.vMax;
        worstSpeed = Math.max(worstSpeed, sp / Math.max(vortexSpeedBound(r, sv), 1e-12));
        subvortexWind(sv2, dx, dz, r, 0, sb.zPeak, sb.vMax, 1);
        const rate = Math.hypot(SUB.x - w1.x, SUB.z - w1.z) / dt / sb.vMax;
        worstRate = Math.max(worstRate, rate / Math.max(vortexRateBound(sv, 0), 1e-12));
      }
    }
    expect(worstSpeed).toBeLessThanOrEqual(1 + 1e-9);
    expect(worstSpeed).toBeGreaterThan(0.1); // (the bound is not vacuous)
    expect(worstRate).toBeLessThanOrEqual(1);
  });
});

describe("Spec 01 v3.1 — pressure with suction vortices", () => {
  test("WIND-32: the parent's deficit is its weakened swirl's, each suction vortex adds its own; m = 0 is v2.1's", async () => {
    const { pressureAt, pressureDeficit } = await import("../../src/core/wind/pressure");
    const { AIR_DENSITY } = await import("../../src/config/atmosphere");
    const { tangentialProfile, outerReach } = await import("../../src/core/wind/windField");
    const seed: SubvortexSeed = { phase: 0.2, period: new Float64Array(6).fill(1), strengthPhase: new Float64Array([0.3, 1, 2, 3, 4, 5]) };
    const s0 = baseState({ vMax: 60, rMax: 400 });
    const s = { ...s0, subvortices: subvortexState(s0, 5, 0.4, seed)! };
    const sv = s.subvortices;
    // m = 0: exactly v2.1's
    const zero = { ...s, subvortices: { ...sv, weight: 0 } };
    for (let k = 0; k < 500; k++) {
      const x = -1500 + 6 * k;
      const z = 37 - 3 * k;
      expect(pressureAt(x, z, zero)).toBe(pressureDeficit(Math.hypot(x, z), s0));
      expect(pressureDeficit(Math.hypot(x, z), zero, 300)).toBe(pressureDeficit(Math.hypot(x, z), s0));
    }
    // the parent's: ρ∫ v̄²/r dr of the weakened swirl v̄ = v·(1 − A·m·ψ), near the ground (±0.5 %)
    const A = MULTI_VORTEX.share;
    const R = s.rMax;
    const integral = (r: number, c: number) => {
      let sum = 0;
      for (let x = Math.max(r, 1e-3); x < 200 * R; ) {
        const dx = Math.max(5e-4 * R, 2e-3 * x);
        const xm = x + dx / 2;
        const u = (xm - R) / (MULTI_VORTEX.ringWidth * R);
        const v = tangentialProfile(xm, s.vMax, R, s.alpha, outerReach(s)) * (1 - c * Math.exp(-u * u));
        sum += ((v * v) / xm) * dx;
        x += dx;
      }
      return AIR_DENSITY * sum;
    };
    for (const r of [0, 0.3 * R, 0.8 * R, R, 1.3 * R, 2 * R, 3.5 * R]) {
      expect(Math.abs(pressureDeficit(r, s) / integral(r, A * sv.weight) - 1)).toBeLessThan(0.005);
      expect(Math.abs(pressureDeficit(r, s, s.zPeak / 2) / pressureDeficit(r, s) - 1)).toBeLessThan(1e-12);
    }
    expect(pressureDeficit(0, s)).toBeLessThan(0.75 * pressureDeficit(0, s0));
    // aloft the weakening fades with the vortices
    const high = s.zPeak + 3 * MULTI_VORTEX.fadeHeight;
    for (const r of [0, R, 2 * R]) expect(Math.abs(pressureDeficit(r, s, high) / pressureDeficit(r, s0) - 1)).toBeLessThan(0.03);
    // each vortex adds ρ·v_i²·D(ρ/r_c), D the cyclostrophic integral of its tapered Rankine swirl
    const rc = sv.coreRadius;
    const D = (x0: number) => {
      let sum = 0;
      const n = 20000;
      const dx = (MULTI_VORTEX.taperEnd - x0) / n;
      for (let k = 0; k < n; k++) {
        const x = x0 + (k + 0.5) * dx;
        let f = x < 1 ? x : 1 / x;
        if (x > MULTI_VORTEX.taperStart) {
          const u = (x - MULTI_VORTEX.taperStart) / (MULTI_VORTEX.taperEnd - MULTI_VORTEX.taperStart);
          f *= 1 - u * u * (3 - 2 * u);
        }
        sum += ((f * f) / x) * dx;
      }
      return sum;
    };
    for (let i = 0; i < sv.count; i++) {
      const cx = s.center.x + sv.x[i]!;
      const cz = s.center.z + sv.z[i]!;
      const vi = A * sv.weight * s.vMax * sv.strength[i]!;
      for (const x of [0, 0.5, 1, 2, 3]) {
        const px = cx + x * rc;
        const own = pressureAt(px, cz, s) - pressureDeficit(Math.hypot(px - s.center.x, cz - s.center.z), s);
        expect(Math.abs(own / (AIR_DENSITY * vi * vi * D(x)) - 1)).toBeLessThan(0.005);
      }
      // continuous at the edge of its reach, nothing beyond
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        const at = (d: number) => pressureAt(cx + d * Math.cos(a), cz + d * Math.sin(a), s);
        const edge = MULTI_VORTEX.taperEnd * rc;
        expect(Math.abs(at(edge - 1e-6) - at(edge + 1e-6)) / at(edge)).toBeLessThan(1e-6);
      }
    }
    // round their orbit the pressure is lowest at each suction vortex
    const n = 3600;
    const ring = Array.from({ length: n }, (_, k) => pressureAt(sv.orbitRadius * Math.cos((2 * Math.PI * k) / n), sv.orbitRadius * Math.sin((2 * Math.PI * k) / n), s));
    const lows: number[] = [];
    for (let k = 0; k < n; k++) if (ring[k]! > ring[(k + n - 1) % n]! && ring[k]! >= ring[(k + 1) % n]! && ring[k]! > pressureDeficit(sv.orbitRadius, s) * 1.01) lows.push((2 * Math.PI * k) / n);
    expect(lows.length).toBe(sv.count);
    for (const a of sv.angle) expect(Math.min(...lows.map((b) => Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI)))).toBeLessThan((2 * Math.PI) / 180);
  });
});

describe("Spec 01 v4.0 — the wind balances", () => {
  /** A preset's state at time t of its life (default: mature). */
  const at = (id: string, t?: number): TornadoState => {
    const p = { ...defaultParams(), ...PRESETS.find((x) => x.id === id)!.params };
    const lc = lifecycle(t ?? p.tUp * 1.5, p);
    return baseState({ vMax: lc.vMax, rMax: lc.rMax, updraftMax: p.updraftMax, inflowDepth: p.inflowLayer * lc.rMax, updraftDepth: Math.min(p.cloudBase, INFLOW.updraftDepth), velocity: { x: p.translationSpeed, z: 0 } });
  };
  /** Air in through the side of the cylinder (r, z) and up through its top (m³/s per radian), Simpson's rule. */
  const flows = (s: TornadoState, r: number, z: number) => {
    const simpson = (a: number, b: number, n: number, f: (v: number) => number) => {
      const h = (b - a) / n;
      let t = f(a) + f(b);
      for (let i = 1; i < n; i++) t += (i % 2 ? 4 : 2) * f(a + i * h);
      return (t * h) / 3;
    };
    // (the layer is thin: its own share of the steps)
    const zd = Math.min(z, 3 * s.inflowDepth);
    const radial = (y: number) => -windComponents(r, y, s, "open").radial * r;
    const D = Math.min(s.updraftDepth ?? INFLOW.updraftDepth, z);
    const air = simpson(0, Math.min(zd, D), 200, radial) + (D > zd ? simpson(zd, D * (1 - 1e-12), 200, radial) : 0);
    return { air, up: simpson(0, r, 400, (x) => windComponents(x, z, s, "open").vertical * x) };
  };
  /** The largest mismatch, as a share of the larger of the core's updraft and the layer's inflow. */
  const mismatch = (s: TornadoState): number => {
    const all = Math.max(s.updraftMax * s.rMax ** 2 * 0.3, s.inflowRatio * s.vMax * s.rMax * (s.inflowDepth / 2));
    let worst = 0;
    for (const x of [0.2, 0.5, 1, 1.5, 3])
      for (const z of [2, 10, 50, 150, s.updraftDepth ?? 500, 900]) {
        const { air, up } = flows(s, x * s.rMax, z);
        const own = Math.max(Math.abs(air), Math.abs(up));
        // 1% of what passes there; where next to nothing does (an eye's edge), of the core's flow
        worst = Math.max(worst, Math.abs(air - up) / Math.max(own, 0.02 * all));
      }
    return worst;
  };

  test("WIND-34: air in equals air up within 1%, for every preset, at its peak and while it grows and shrinks", () => {
    for (const p of PRESETS) {
      const q = { ...defaultParams(), ...p.params };
      for (const t of [0.3 * q.tUp, 0.7 * q.tUp, 1.5 * q.tUp, q.tUp + q.tMature, q.tUp + q.tMature + 0.8 * q.tRope]) expect(mismatch(at(p.id, t)), `${p.id} at ${t} s`).toBeLessThan(0.01);
    }
  });

  test("WIND-34: and at the settings' extremes", () => {
    const base = baseState({ vMax: 60, rMax: 150 });
    const cases: Partial<TornadoState>[] = [
      { updraftMax: 0 }, { updraftMax: 80 }, { inflowRatio: 0 }, { inflowRatio: 1 },
      { rMax: 20, inflowDepth: 4 }, { rMax: 800, inflowDepth: 160 }, { rMax: 800, inflowDepth: 800, updraftDepth: 250 },
      { inflowDepth: 0.05 * 150 }, { inflowDepth: 150 }, { updraftDepth: 250 }, { updraftDepth: 500, vMax: 128 }, { vMax: 5 }, { alpha: 1, outerReach: 1 }, { outerReach: 4, alpha: 0.5 },
    ];
    for (const c of cases) expect(mismatch({ ...base, ...c }), JSON.stringify(c)).toBeLessThan(0.01);
  });

  test("WIND-34: with a storm it still holds inside R_max, where the slow inflow is whole (and WIND-39: beyond, it gives way by g)", () => {
    // a storm with a uniform wind: its own part has no net flow through any circle
    const storm = { sample: () => ({ x: 0, z: 0 }) };
    const s = at("ef4-wedge");
    const calm = { ...s, velocity: { x: 0, z: 0 } };
    const slow = (r: number, withStorm: boolean) => {
      const w = windComponents(r, 0.4 * s.updraftDepth!, calm, "open", withStorm ? carriedWeight(r, s) : 1).radial;
      return w;
    };
    for (const x of [0.3, 0.7, 1]) expect(slow(x * s.rMax, true)).toBe(slow(x * s.rMax, false));
    for (const x of [1.5, 3, 10]) expect(slow(x * s.rMax, true) / slow(x * s.rMax, false)).toBeCloseTo(carriedWeight(x * s.rMax, s), 2);
    void storm;
  });

  test("WIND-35: a layer's depth above the ground the shallow inflow is under 15% of its value there", () => {
    for (const p of PRESETS) {
      const s = { ...at(p.id), updraftMax: 0, updraftDepth: 1e9 };
      for (const x of [0.8, 1, 2]) {
        const [low, high] = [0, s.inflowDepth].map((z) => windComponents(x * s.rMax, z, s, "open").radial);
        expect(high! / low!, p.id).toBeLessThan(0.15);
        expect(low!).toBeLessThan(0);
      }
    }
  });

  test("WIND-36: under a two-celled tornado's eye the ground wind blows outward, and inward outside it", () => {
    for (const id of ["ef4-typical", "ef4-wedge", "ef5-extreme"]) {
      const s = at(id);
      expect(twoCellBlend(s)).toBeGreaterThan(0.99);
      const radial = (x: number) => windComponents(x * s.rMax, 1, s, "open").radial;
      let out = 0;
      for (let x = 0.02; x <= 0.3; x += 0.02) {
        expect(radial(x), `${id} at ${x}`).toBeGreaterThan(0);
        out = Math.max(out, radial(x));
      }
      for (let x = 0.6; x <= 5; x += 0.05) expect(radial(x), `${id} at ${x}`).toBeLessThan(0);
      expect(out).toBeGreaterThan(0.05 * s.vMax);
      expect(out).toBeLessThan(-radial(1));
    }
  });

  test("WIND-37: from the height D up the updraft is W_max times its shape, without inflow, and continuous at D", () => {
    for (const vMax of [20, 42, 90])
      for (const D of [250, 400, 500]) {
        const s = baseState({ vMax, updraftMax: 30, updraftDepth: D });
        for (const x of [0, 0.3, 0.7, 1, 1.6]) {
          const want = 30 * verticalShape(x, twoCellBlend(s));
          for (const z of [D, D + 1, 1000, 2500]) {
            const c = windComponents(x * s.rMax, z, s, "open");
            expect(Math.abs(c.vertical - want)).toBeLessThan(1e-9);
            expect(Math.abs(c.radial)).toBe(0);
          }
          expect(Math.abs(windComponents(x * s.rMax, D - 1e-6, s, "open").vertical - want)).toBeLessThan(1e-5);
        }
      }
  });

  test("WIND-38: Russell, KS 2012: the inflow at 5, 8 and 14 m is within 3 m/s of the radar's", () => {
    // Kosiba & Wurman 2013: core radius 50–70 m, swirl about 40 m/s, about 7, 5 and 1 m/s of inflow
    const s = baseState({ vMax: 40, rMax: 60, updraftMax: 34, updraftDepth: 450 });
    for (const [z, v] of [[5, 7], [8, 5], [14, 1]] as const) expect(Math.abs(-windComponents(60, z, s, "open").radial - v), `${z} m`).toBeLessThan(3);
  });

  test("WIND-40: inflowBound is above the radial wind everywhere, one- and two-celled, and falls away from R_max", () => {
    for (const vMax of [4, 12, 20, 36, 42, 90])
      for (const [rMax, updraftMax, D] of [[40, 25, 500], [300, 30, 400], [800, 80, 250], [150, 0, 500]] as const) {
        const s = baseState({ vMax, rMax, updraftMax, updraftDepth: D });
        let last = Infinity;
        for (let x = 0.01; x < 8; x += 0.03) {
          const b = inflowBound(x * rMax, s);
          for (const z of [0, 1, 2, 5, 10, 30, 100, 400]) check(Math.abs(windComponents(x * rMax, z, s, "open").radial) <= b * (1 + 1e-9), () => `V ${vMax}, R ${rMax}, x ${x}, z ${z}: over ${b}`);
          if (x > 1) check(b <= last + 1e-9, () => `rises at ${x}`);
          last = b;
        }
      }
  });

  test("WIND-40: what waits for the wind never waits too long: every preset passing by, growing and shrinking, from 1 to 40 m up", () => {
    let waits = 0;
    let long = 0;
    for (const p of PRESETS) {
      const q = { ...defaultParams(), ...p.params };
      const v = q.translationSpeed;
      for (const from of [0, 0.4 * q.tUp, q.tUp + q.tMature, q.tUp + q.tMature + 0.6 * q.tRope]) {
        const state = (i: number) => ({ ...at(p.id, from + i / 30), center: { x: (v * i) / 30, z: 0 } });
        const bound = new WindRateBound(1);
        bound.begin(state(0), "open", 0);
        const s0 = state(1);
        bound.begin(s0, "open", 1 / 30);
        const after = Array.from({ length: 16 }, (_, i) => state(1 + i));
        for (const x of [0, 0.1, 0.25, 0.4, 0.6, 0.8, 0.95, 1.05, 1.3, 1.6, 2.5, 5])
          for (const a of [0, 0.9, 1.6, 2.4, Math.PI, 4, 4.7, 5.6])
            for (const y of [1, 4, 12, 40]) {
              const pt = { x: s0.center.x + x * s0.rMax * Math.cos(a), y, z: x * s0.rMax * Math.sin(a) };
              const speed = (s: TornadoState) => {
                const w = windAt(pt, s, "open");
                return Math.hypot(w.x, w.y, w.z);
              };
              const now = speed(s0);
              for (const margin of [1.5, 6]) {
                const wait = bound.wait(pt.x, pt.z, margin / SPARE_RATE, 15);
                waits++;
                if (wait > 1) long++;
                for (let i = 1; i < wait; i++) check(speed(after[i]!) - now <= margin, () => `${p.id} from ${from} s, x ${x}, a ${a}, ${y} m: ${speed(after[i]!) - now} over ${margin} at step ${i} of ${wait}`);
              }
            }
      }
    }
    expect(long).toBeGreaterThan(waits / 4);
  });
});
