/**
 * Phase 12 validation: debris lofted into the storm (Spec 04 v3.0–v3.5, DEB-40). The benchmark's
 * EF4 town pass (cloud base 400 m, lofting and the storm's winds on), run 10 min past the core's
 * passage so the lofted debris comes down or leaves the map: minutes of sim time, so a validation
 * test (`npm run verify`).
 *
 * References: Bodine et al. 2013 (Wea. Forecasting 28, 139–158), tornadic debris signatures
 * over violent tornadoes reach 2–8 km; Snow et al. 1995 (Bull. Amer. Meteor. Soc. 76) and Knox
 * et al. 2013 (BAMS 94), debris carried tens to hundreds of km downstream along the winds aloft,
 * the lightest (paper, insulation) farthest and the heavier pieces nearer the track.
 */
import { describe, expect, test } from "vitest";
import { BENCH_ARRIVE_S, BENCH_SCENES, sceneStart } from "../../src/bench/bench";
import { terminalSpeed, type Piece } from "../../src/core/debris/piece";
import { createSim } from "../../src/sim/loop";
import { defaultParams } from "../../src/sim/types";

/** Spearman's rank correlation. */
function spearman(x: number[], y: number[]): number {
  const rank = (a: number[]) => {
    const r = new Array<number>(a.length);
    a.map((v, i) => [v, i] as const)
      .sort((p, q) => p[0] - q[0])
      .forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const rx = rank(x);
  const ry = rank(y);
  const m = (x.length - 1) / 2;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (rx[i]! - m) * (ry[i]! - m);
    sxx += (rx[i]! - m) ** 2;
    syy += (ry[i]! - m) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}
const median = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)]!;

describe("Spec 04 v3.5 — lofting (validation)", () => {
  test("DEB-40: in the EF4 town pass lofted debris reaches 2–8 km within 5 min of the core's passage, the highest pieces the slowest falling; it falls out downstream along the winds aloft, the lightest carried farthest", () => {
    const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
    const P = { ...defaultParams(), ...scene.params };
    const a = (P.heading * Math.PI) / 180;
    const left = { x: -Math.sin(a), z: -Math.cos(a) };
    const sim = createSim({ start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: true }, scene.seed, scene.params);
    expect(P.cloudBase).toBe(400);

    // each lofted piece: where it went up from (its house), its highest point, how it ended
    type Fate = { from: { x: number; z: number }; top: number; left?: boolean };
    const fate = new Map<Piece, Fate>();
    const born = new Map<Piece, { x: number; z: number }>();
    let topBy5 = 0;
    let ue = 0;
    let un = 0;
    let steps = 0;
    sim.observe({
      debrisGone: (p, why) => {
        if (why === "lofted" && !fate.has(p)) fate.set(p, { from: p.origin ?? { x: p.pos.x, z: p.pos.z }, top: p.pos.y });
      },
      debrisAloft: (p, why) => {
        if (why === "leftMap") fate.get(p)!.left = true;
      },
      debrisLight: (p, why) => {
        if (why === "born") born.set(p, { x: p.pos.x, z: p.pos.z });
        if (why === "lofted") fate.set(p, { from: born.get(p) ?? { x: p.pos.x, z: p.pos.z }, top: p.pos.y });
        if (why === "leftMap" && fate.has(p)) fate.get(p)!.left = true;
      },
      step: () => {
        // the aloft pool steps every 0.1 s
        if (++steps % 12) return;
        for (const p of sim.debris.aloft) {
          const f = fate.get(p);
          if (f && p.pos.y > f.top) f.top = p.pos.y;
          // the winds aloft that carry the heavier debris, over half a km above the cloud base
          if (!p.light && p.pos.y > P.cloudBase + 500) {
            ue += p.vel.x;
            un += p.vel.z;
          }
        }
      },
    });
    const core = BENCH_ARRIVE_S;
    while (sim.time < core + 600 - 1e-9) {
      sim.advance(1 / 60);
      if (sim.time <= core + 300) for (const f of fate.values()) topBy5 = Math.max(topBy5, f.top);
    }
    sim.dispose();

    const all = [...fate];
    const vt = (p: Piece) => terminalSpeed(p) * (p.fall ?? 1);
    const heavy = all.filter(([p]) => !p.light);
    // 2–8 km within 5 min of the core's passage (measured 2026-12-21: shingles, siding and twigs
    // to 4.4 km, paper and insulation to 5.4 km)
    expect(heavy.length).toBeGreaterThan(500);
    expect(topBy5).toBeGreaterThan(2000);
    expect(topBy5).toBeLessThan(8000);
    expect(Math.max(...all.map(([, f]) => f.top))).toBeLessThan(8000);
    // the highest are the slowest falling (measured: rank correlation −0.79, −0.43 without paper
    // and insulation; the top tenth's median fall speed 1.4 m/s against 5.4 for all)
    expect(spearman(all.map(([p]) => vt(p)), all.map(([, f]) => f.top))).toBeLessThan(-0.5);
    expect(spearman(heavy.map(([p]) => vt(p)), heavy.map(([, f]) => f.top))).toBeLessThan(-0.2);
    const byTop = [...all].sort((p, q) => q[1].top - p[1].top).slice(0, Math.ceil(all.length / 10));
    expect(median(byTop.map(([p]) => vt(p)))).toBeLessThan(0.5 * median(heavy.map(([p]) => vt(p))));

    // falls out downstream: each piece that came down on the map lies along the winds aloft from
    // its house, on the side of the track those winds blow toward (measured: 189 landed, all
    // downstream, a median 4.7 km along the track and 1.0 km to its right)
    const U = Math.hypot(ue, un);
    const u = { x: ue / U, z: un / U };
    const landed = all.filter(([p, f]) => p.resting && !f.left);
    expect(landed.length).toBeGreaterThan(50);
    const along = landed.map(([p, f]) => (p.pos.x - f.from.x) * u.x + (p.pos.z - f.from.z) * u.z);
    expect(along.filter((d) => d > 0).length).toBeGreaterThanOrEqual(0.9 * landed.length);
    const side = Math.sign(u.x * left.x + u.z * left.z);
    expect(side * median(landed.map(([p, f]) => (p.pos.x - f.from.x) * left.x + (p.pos.z - f.from.z) * left.z))).toBeGreaterThan(0);

    // the lightest farthest: the share carried past the map's edge (6 km from the town's middle)
    // falls with the fall speed (measured: paper and insulation 99.7%, 4–9 m/s 80%, over 9 m/s 25%)
    const offMap = (lo: number, hi: number) => {
      const g = all.filter(([p]) => vt(p) >= lo && vt(p) < hi);
      return g.filter(([, f]) => f.left).length / g.length;
    };
    const light = offMap(0, 4);
    const mid = offMap(4, 9);
    const heavier = offMap(9, Infinity);
    expect(light).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(heavier);
  }, 1_200_000);
});
