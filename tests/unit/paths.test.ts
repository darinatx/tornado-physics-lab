/** Middle lines of roads (Spec 24, Slice B): cutting, joining and crossing chains of straights and arcs. */
import { describe, expect, test } from "vitest";
import { biarc, crossPaths, curvesOf, cutPath, joinPaths, nearestOnPath, pathAt, pathEnd, pathLength, pathStart, reversePath, throughPoints, turnOf } from "../../src/core/terrain/paths";
import type { Path } from "../../src/core/terrain/paths";
import { nearestOn } from "../../src/core/terrain/roads";
import { createRng } from "../../src/sim/rng";

const wavy = (seed: number, z = 0): Path => {
  const r = createRng(seed);
  return throughPoints(Array.from({ length: 9 }, (_, i) => ({ x: i * 90, z: z + (r() - 0.5) * 70 })), 60);
};
/** The pieces run into each other: no gap, no corner. */
const smooth = (p: Path) => {
  for (let i = 1; i < p.length; i++) {
    const [e, s] = [pathEnd([p[i - 1]!]), pathStart([p[i]!])];
    expect(Math.hypot(e.x - s.x, e.z - s.z)).toBeLessThan(1e-6);
    expect(Math.abs(turnOf(e.h - s.h))).toBeLessThan(1e-6);
  }
};

describe("Spec 24 — middle lines", () => {
  test("TOWN-38: a path cut, turned round or joined has no gap and no corner, and keeps its length", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const p = wavy(seed);
      smooth(p);
      const l = pathLength(p);
      const [a, b] = [cutPath(p, 0, 0.37 * l), cutPath(p, 0.37 * l, l)];
      expect(pathLength(a) + pathLength(b)).toBeCloseTo(l, 6);
      smooth([...a, ...b]);
      const r = reversePath(p);
      for (const f of [0, 0.2, 0.5, 0.9, 1]) {
        const [u, v] = [pathAt(p, f * l), pathAt(r, (1 - f) * l)];
        expect(Math.hypot(u.x - v.x, u.z - v.z)).toBeLessThan(1e-6);
      }
      const e = pathEnd(p);
      const on = throughPoints([e, { x: e.x + 40, z: e.z + 130 }, { x: e.x + 60, z: e.z + 260 }], 50);
      const j = joinPaths(p, on, 40, 60, 60);
      smooth(j);
      expect(Math.hypot(pathEnd(j).x - pathEnd(on).x, pathEnd(j).z - pathEnd(on).z)).toBeLessThan(1e-6);
    }
  });

  test("TOWN-38: where two paths cross is on both, and none is missed", () => {
    let found = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const [a, b] = [wavy(seed), wavy(seed + 100)];
      const hits = crossPaths(a, b);
      for (const c of hits) {
        const [u, v] = [pathAt(a, c.s), pathAt(b, c.t)];
        expect(Math.hypot(u.x - v.x, u.z - v.z)).toBeLessThan(1e-6);
      }
      // Counted another way: how often one changes sides of the other (both run from west to east).
      let last = 0;
      let turns = 0;
      const l = pathLength(a);
      for (let s = 0.05; s < l; s += 0.1) {
        const p = pathAt(a, s);
        const q = nearestOnPath(b, p.x, p.z);
        if (q.s < 0.2 || q.s > pathLength(b) - 0.2) continue;
        const side = Math.sign((p.x - q.x) * -Math.sin(q.h) + (p.z - q.z) * Math.cos(q.h));
        if (last && side && side !== last) turns++;
        if (side) last = side;
      }
      expect(Math.abs(hits.length - turns), `seed ${seed}`).toBeLessThanOrEqual(1);
      found += hits.length;
    }
    expect(found).toBeGreaterThan(40);
  });

  test("TOWN-09: the lookup's lines and arcs are the path itself", () => {
    const p = wavy(3);
    const c = curvesOf(p);
    for (let s = 0; s < pathLength(p); s += 7) {
      const q = pathAt(p, s);
      expect(Math.min(...c.map((o) => (([n]) => Math.hypot(n!.x - q.x, n!.z - q.z))([nearestOn(o, q)])))).toBeLessThan(1e-6);
    }
    const two = biarc({ x: 0, z: 0, h: 0.4 }, { x: 80, z: 30, h: -0.7 });
    smooth(two);
    expect(pathEnd(two).x).toBeCloseTo(80, 6);
    expect(Math.abs(turnOf(pathEnd(two).h + 0.7))).toBeLessThan(1e-6);
  });
});
