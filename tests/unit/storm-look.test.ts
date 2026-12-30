/**
 * The storm's look (Spec 06 v1.68, Spec 11 v2.13, Spec 20 v1.9) and the app's rope ending (Spec 01 v4.2): the parts of
 * it that are rules. How it looks is checked by eye.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { FUNNEL_FORM, STORM_LOOK } from "../../src/config/render";
import { PRESETS as TORNADOES } from "../../src/config/presets";
import { createRng } from "../../src/core/math/rng";
import { growthSimple, LCS, precipFields, precipGrid, PGRID, PRESETS, sampleGrid, STORM_MOTION, stormAt, type PresetName, type StormState } from "../../src/core/storm";
import { echoDbz } from "../../src/core/storm/precip";
import { funnelBottom } from "../../src/core/wind/condensation";
import { lifecycle, lifetime } from "../../src/core/wind/lifecycle";
import { orbitRate, seedSubvortices, subvortexState, vortexCount, widthSwirl } from "../../src/core/wind/subvortex";
import type { TornadoState } from "../../src/core/wind/types";
import { funnelAir, funnelFlare, groundWindPeak, profileHeight } from "../../src/render/funnelAir";
import { FunnelGrowth, StormFunnel } from "../../src/render/storm/funnelForm";
import { rainLean } from "../../src/render/storm/rainLean";
import { createSimpleClouds, lowSpin } from "../../src/render/storm/simpleClouds";
import { TUBE_LEVELS } from "../../src/render/storm/subvortexTubes";
import { StormClock } from "../../src/sim/stormClock";
import { defaultParams } from "../../src/sim/types";
import { baseState } from "../helpers";

const N = PGRID.n * PGRID.n;
const terrain = "open" as const;

/** A preset's tornado at each `dt` of its life, with its inner vortices, as the app runs it. */
function* life(id: string, dt: number): Generator<{ t: number; tor: TornadoState; base: number }> {
  const p = { ...defaultParams(), ...TORNADOES.find((q) => q.id === id)!.params };
  const seed = seedSubvortices(createRng(5));
  let orbit = 0;
  const peak = baseState({ ...p, vMax: p.vPeak });
  const count = vortexCount(widthSwirl(peak));
  for (let t = 0; t < lifetime(p); t += dt) {
    const l = lifecycle(t, p, true);
    const s = baseState({ ...p, vMax: l.vMax, rMax: l.rMax });
    const sub = subvortexState(s, count, orbit, seed);
    yield { t, base: p.cloudBase, tor: sub ? { ...s, subvortices: sub } : s };
    orbit += orbitRate(l) * dt;
  }
}
const funnelOf = (f: StormFunnel, { t, tor, base }: { t: number; tor: TornadoState; base: number }, dry = false): StormFunnel =>
  f.update({ tor, time: t, base, wallBase: base - Math.min(450, 0.45 * base), room: 900, dpd: 2, dry, heading: 0.4, show: true, groundWind: groundWindPeak(tor, terrain) });

describe("Spec 06 v1.68 — how the storm view's funnel forms", () => {
  test("REND-71: the tip and the width follow the rule at the speed cloud can form; given time they are the rule's", () => {
    const air = funnelAir(baseState({ vMax: 60, rMax: 300 }), 700, 2);
    const rule = (z: number): number => funnelFlare(z, air, 390);
    const to = funnelBottom(air.parent, 700);
    expect(to).toBeLessThan(100);
    const LEVELS = [4, 13, 27, 40].map((k) => (700 * k) / 47); // (its own levels: between them it is read off a line)
    const run = (fps: number, secs: number): { tip: number; r: (z: number) => number; g: FunnelGrowth } => {
      const g = new FunnelGrowth();
      g.advance(0, 690, 700); // nothing condenses yet but at the wall cloud
      g.radius(() => 0);
      let tip = 690;
      let r = (_: number): number => 0;
      for (let k = 1; k <= secs * fps; k++) {
        const dt = 1 / fps;
        const was = LEVELS.map((z) => r(z));
        const now = g.advance(k / fps, to, 700);
        r = g.radius(rule);
        expect(tip - now).toBeLessThanOrEqual(FUNNEL_FORM.tipDown * dt + 1e-9);
        LEVELS.forEach((z, i) => expect(r(z) - Math.max(was[i]!, FUNNEL_FORM.rope)).toBeLessThanOrEqual((2.5 + 0.06 * (was[i]! + 8)) * dt + 1e-6));
        tip = now;
      }
      return { tip, r, g };
    };
    const early = run(60, 8);
    expect(early.tip).toBeCloseTo(690 - 8 * 45, 0);
    expect(early.r(early.tip + 30)).toBeLessThan(25); // a rope where it has just got to
    expect(early.r(early.tip + 30)).toBeGreaterThan(5);
    const slow = run(10, 20);
    const fast = run(60, 20);
    for (const z of [200, 400, 600]) expect(slow.r(z) / fast.r(z)).toBeCloseTo(1, 1.3 as number);
    const late = run(20, 120);
    expect(late.tip).toBeCloseTo(to, 6);
    for (const z of [100, 200, 400, 650]) expect(Math.abs(late.r(z) / rule(z) - 1)).toBeLessThan(0.03); // (read between levels 15 m apart)
    // it draws up slower than it came down; a jump in time shows the rule's at once
    const up = late.g.advance(120.5, 700, 700);
    expect(up - late.tip).toBeCloseTo(11, 6);
    expect(late.g.advance(50, 333, 700)).toBe(333);
    expect(late.g.radius(rule)(500)).toBeCloseTo(rule(500), -1);
    expect(late.g.advance(60, 100, 700)).toBe(100);
  });

  test("REND-72: no inner vortex reaches out of the drawn funnel, at any moment of any preset's life", () => {
    let tubes = 0;
    for (const p of TORNADOES) {
      const f = new StormFunnel();
      for (const s of life(p.id, 0.5)) {
        funnelOf(f, s);
        for (let i = 0; i < f.tubes.n; i++) {
          const d = Math.hypot(f.tubes.sub[4 * i]!, f.tubes.sub[4 * i + 1]!);
          for (let j = 0; j < TUBE_LEVELS; j++) {
            const r = f.tubes.radius[i * TUBE_LEVELS + j]!;
            if (r <= 0) continue;
            tubes++;
            expect(d * f.tubes.scale[j]! + r).toBeLessThanOrEqual(1.05 * f.profile[j]! + 1e-6);
          }
        }
      }
    }
    expect(tubes).toBeGreaterThan(1000);
    const lp = new StormFunnel();
    for (const s of life("ef4-wedge", 2)) expect(funnelOf(lp, s, true).tubes.n).toBe(0);
  });

  test("REND-73: an LP storm's funnel is slender, narrowest at its foot; the others follow the setting", () => {
    for (const id of ["ef2-cone", "ef3-strong", "ef4-wedge"].filter((q) => TORNADOES.some((p) => p.id === q))) {
      const [a, b] = [new StormFunnel(), new StormFunnel()];
      let seen = 0;
      for (const s of life(id, 0.5)) {
        funnelOf(a, s);
        funnelOf(b, s, true);
        if (s.t < 100 || s.t > 160 || !b.on) continue;
        seen++;
        let prev = 0;
        for (let j = 1; j < TUBE_LEVELS; j++) {
          const z = profileHeight(j, TUBE_LEVELS, b.z0, b.z1);
          const r = b.profile[j]! * 1000;
          expect(r).toBeGreaterThanOrEqual(prev - 0.5);
          prev = r;
          const reach = Math.min(1.3 * s.tor.rMax, 900) * 2;
          expect(r).toBeLessThanOrEqual((0.22 + 0.4 * Math.min(1, z / b.z1)) * reach + 1);
        }
        expect(b.wide).toBeLessThan(0.7 * a.wide);
      }
      expect(seen).toBeGreaterThan(50);
    }
  });
});

/** The parcel storm warmed up as the storm layer does it, with the storm held as it is ready for a tornado. */
const parcels = (name: PresetName, neck = true) => {
  const c = createSimpleClouds(neck ? {} : { neck: false });
  c.reset(1);
  const base = PRESETS[name].baseH;
  const vis = new Float32Array(N);
  const slot = new Float32Array(N);
  const at = (min: number) => {
    const g = growthSimple(min, 6, min >= LCS.torStart ? 0.22 : null);
    const s = stormAt(g, g.life, PRESETS[name], base, 300);
    s.st.drawn = true;
    return { g, ...s };
  };
  const min = LCS.torStart;
  precipGrid(at(min).st, 0, vis, slot);
  const step = (t: number, dt: number): void => {
    const { g, pm, st } = at(t);
    const wallLower = STORM_LOOK.wallHang * 0.5 * st.wallGrow * Math.min(1, 0.9 * st.preset.baseH) * (1 - Math.min(1, g.decay * 2));
    c.step(dt, { g, st, baseH: base, wallLower, flank: pm.flank, precip: vis, slot });
  };
  for (let t = min - 40; t < min; t += 0.1) step(t, 6);
  return { c, step, st: at(min).st, base, min };
};

describe("Spec 11 v2.13 — the clouds and the rain", () => {
  /** The share of the wall cloud within 1.8 km of the tornado's axis with a layer of clear air between it and cloud above it, up to 4.2 km. */
  const gaps = (name: PresetName, neck: boolean): number => {
    const { c, step, st, min } = parcels(name, neck);
    let open = 0;
    let all = 0;
    for (let look = 0; look < 4; look++) {
      for (let k = 0; k < 10; k++) step(min, 6);
      const P = c.parcels();
      expect(P.n).toBeLessThanOrEqual(STORM_LOOK.pieces);
      for (let a = -1.8; a <= 1.8; a += 0.2)
        for (let b = -1.8; b <= 1.8; b += 0.2) {
          if (Math.hypot(a, b) > 1.8) continue;
          const [x, y] = [st.torPos[0] + a, st.torPos[1] + b];
          const spans: [number, number][] = []; // the heights each piece covers over this spot
          for (let i = 0; i < P.n; i++) {
            const r = 0.7 * P.r[i]!; // where its cover, (1 − q²)², is a quarter of its middle's
            const d2 = (P.x[i]! - x) ** 2 + (P.y[i]! - y) ** 2;
            if (d2 >= r * r || P.op[i]! * P.env[i]! < 0.2) continue;
            const h = Math.sqrt(r * r - d2) * P.squash[i]!;
            spans.push([P.h[i]! - h, P.h[i]! + h]);
          }
          spans.sort((p, q) => p[0] - q[0]);
          if (!spans.length || spans[0]![0] > 1.95) continue; // no low cloud here
          all++;
          let top = spans[0]![1];
          for (const [lo, hi] of spans) {
            if (lo > top + 0.15) {
              if (lo < 4.2) open++;
              break;
            }
            top = Math.max(top, hi);
          }
        }
    }
    expect(all).toBeGreaterThan(200);
    return open / all;
  };

  test("STORM-34: the wall cloud and the tower are one cloud: no clear air between them, in every storm type", () => {
    for (const name of ["LP", "Classic", "HP"] as const) {
      expect(gaps(name, true), name).toBeLessThan(0.15);
    }
    expect(gaps("Classic", false)).toBeGreaterThan(0.2); // what the neck is for
  });

  test("STORM-35: the waiting storm goes on turning at the chosen speed; the tornado takes its time on from there", () => {
    const c = new StormClock();
    const none = (): void => {};
    c.step(0, 370, 0.05, none);
    expect(c.animT).toBe(0); // (no speed given: it stands still, as the tests' and the frame test's)
    c.idleRate = 2;
    for (let i = 0; i < 100; i++) c.step(0, 370, 0.05, none);
    expect(c.animT).toBeCloseTo(10, 9);
    expect(c.stormDt).toBeCloseTo(0.1, 9);
    c.idleRate = 0; // paused
    c.step(0, 370, 0.05, none);
    expect(c.animT).toBeCloseTo(10, 9);
    expect(c.stormDt).toBe(0);
    c.idleRate = 2;
    let last = c.animT;
    for (let t = 0.1; t < 20; t += 0.1) {
      c.step(t, 370, 0.05, none);
      expect(c.animT - last).toBeCloseTo(0.1, 6);
      last = c.animT;
    }
    c.step(0, 370, 0, none); // a new run looks the same each time
    expect(c.animT).toBe(0);
  });

  test("STORM-35: the wall cloud's middle circles the tornado's axis, before there is a tornado", () => {
    const { c, step, st, min } = parcels("Classic");
    const [ax, ay] = [st.torPos[0] * 0.4, st.torPos[1] * 0.4];
    const P = c.parcels();
    const before = Array.from({ length: P.n }, (_, i) => [P.kind[i]!, P.x[i]! - ax, P.y[i]! - ay, P.age[i]!]);
    step(min, 1);
    const Q = c.parcels();
    let turned = 0;
    let want = 0;
    let n = 0;
    for (let i = 0; i < Math.min(before.length, Q.n); i++) {
      const [kind, x, y, age] = before[i]! as [number, number, number, number];
      const r = Math.hypot(x, y);
      if (kind !== 4 || Q.kind[i] !== 4 || Math.abs(Q.age[i]! - age - 1) > 1e-3 || r > 1 || r < 0.15) continue; // WALL, the same piece
      const [x1, y1] = [Q.x[i]! - ax, Q.y[i]! - ay];
      turned += Math.atan2(x * y1 - y * x1, x * x1 + y * y1);
      want += lowSpin(r, 1, 0, 0.2);
      n++;
    }
    expect(n).toBeGreaterThan(40);
    expect(turned / want).toBeGreaterThan(0.6);
    expect(turned / want).toBeLessThan(1.4);
  });

  test("STORM-36: rain leans with the wind it falls through, by the wind over its fall speed, at most 1.1 km a km", () => {
    const [mu, mv] = STORM_MOTION;
    expect(rainLean(mu, mv)).toEqual([0, 0]);
    const [e, n] = rainLean(mu + 2, mv);
    expect(e).toBeCloseTo(2 / 8, 2);
    expect(n).toBeCloseTo(0, 12);
    let last = 0;
    for (let w = 1; w < 60; w++) {
      const [a, b] = rainLean(mu - 0.6 * w, mv + 0.8 * w);
      const l = Math.hypot(a, b);
      expect(l).toBeGreaterThan(last);
      expect(l).toBeLessThan(1.1);
      expect(a / l).toBeCloseTo(-0.6, 9);
      last = l;
    }
  });
});

describe("Spec 20 v1.9 — the drawn hook", () => {
  const storm = (life01: number, name: PresetName, drawn: boolean): StormState => {
    const g = growthSimple(LCS.torStart + 3, 6, life01);
    const { st } = stormAt(g, life01, PRESETS[name], PRESETS[name].baseH, 300);
    if (drawn) st.drawn = true;
    return st;
  };
  /** Mean echo 1.0-1.6 km from the tornado, between two bearings (deg, 0 = east, counter-clockwise). */
  const echo = (st: StormState, a0: number, a1: number): number => {
    let sum = 0;
    let n = 0;
    for (let a = a0; a <= a1; a += 5)
      for (let r = 1; r <= 1.6; r += 0.1) {
        const t = (a * Math.PI) / 180;
        sum += precipFields(st.torPos[0] + r * Math.cos(t), st.torPos[1] + r * Math.sin(t), st, 0)[0];
        n++;
      }
    return sum / n;
  };

  test("RADAR-16: a mature Classic storm's hook is open to the south-east and wraps on round as the storm occludes; the sim's field is untouched", () => {
    const [was, now] = [storm(0.4, "Classic", false), storm(0.4, "Classic", true)];
    expect(echo(now, 290, 345)).toBeLessThan(0.5 * echo(was, 290, 345));
    expect(echo(now, 150, 210)).toBeGreaterThan(0.6 * echo(was, 150, 210));
    const [end0, end1] = [storm(0.9, "Classic", false), storm(0.9, "Classic", true)];
    expect(echo(end1, 290, 345)).toBeGreaterThan(0.25 * echo(end0, 290, 345));
    // the sim never asks for the drawn one
    for (const f of ["src/sim/loop.ts", "src/core/storm/surface.ts", "src/core/debris/wet.ts", "src/core/storm/index.ts"])
      expect(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8")).not.toMatch(/\bdrawn\b\s*[:=]\s*true|\.drawn\b/);
  });

  test("RADAR-16: where there is rain to see there is echo, and the other way round", () => {
    for (const name of ["Classic", "HP"] as const) {
      const [rain, slot, all] = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
      precipGrid(storm(0.4, name, true), 0, rain, slot, all);
      let both = 0;
      let echoOnly = 0;
      for (let k = 0; k < N; k++) {
        if (rain[k]! > 0) expect(all[k]).toBeGreaterThan(0);
        if (echoDbz(all[k]!) < 25) continue;
        if (rain[k]! > 0) both++;
        else echoOnly++;
      }
      expect(both).toBeGreaterThan(1000);
      expect(echoOnly / both).toBeLessThan(0.02);
      expect(sampleGrid(all, 0, 0)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("Spec 01 v4.2 — the app's rope ending", () => {
  test("WIND-41: it narrows to a rope while it still has most of its wind; nothing changes without the option, or before", () => {
    for (const q of TORNADOES) {
      const p = { ...defaultParams(), ...q.params };
      const end = p.tUp + p.tMature;
      for (let t = 0; t < end; t += 1.7) expect(lifecycle(t, p, true)).toEqual(lifecycle(t, p));
      const before = lifecycle(end, p);
      let last = lifecycle(end, p, true);
      expect(last.vMax).toBeCloseTo(before.vMax, 9);
      expect(last.rMax).toBeCloseTo(before.rMax, 9);
      expect(lifecycle(end + 0.3 * p.tRope, p, true).vMax).toBeCloseTo(p.vPeak, 9);
      const thin = lifecycle(end + 0.62 * p.tRope, p, true);
      expect(thin.rMax).toBeCloseTo(0.16 * p.rMax, 9);
      expect(thin.vMax).toBeGreaterThan(0.5 * p.vPeak);
      for (let u = 0; u < 1; u += 0.005) {
        const now = lifecycle(end + u * p.tRope, p, true);
        expect(now.phase).toBe("rope-out");
        expect(now.rMax).toBeLessThanOrEqual(last.rMax + 1e-9);
        expect(now.vMax).toBeLessThanOrEqual(last.vMax + 1e-9);
        expect(last.vMax - now.vMax).toBeLessThan(0.02 * p.vPeak);
        last = now;
      }
      expect(lifecycle(lifetime(p) - 1e-6, p, true).vMax).toBeCloseTo(0, 6);
      expect(lifecycle(lifetime(p) + 1, p, true)).toEqual({ vMax: 0, rMax: 0.16 * p.rMax, phase: "dissipated" });
    }
    // only the app's own runs turn it on
    const worker = readFileSync(new URL("../../src/sim/simWorker.ts", import.meta.url), "utf8");
    expect(worker).toMatch(/ropeEnding: !run/);
    for (const f of ["src/bench/bench.ts", "src/sim/debrisRecorder.ts"]) expect(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8")).not.toMatch(/ropeEnding/);
  });
});
