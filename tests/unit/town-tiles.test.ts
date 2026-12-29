/** Tiles of a generated town (Spec 24, Slice B): streets that lead somewhere, and homes, drives, trees, poles and cars that keep clear of each other. */
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { ROADS } from "../../src/config/roads";
import { STREETS } from "../../src/config/terrain";
import { TILE } from "../../src/config/towns";
import type { Age } from "../../src/config/towns";
import { crossPaths, nearestOnPath, pathAt, throughPoints } from "../../src/core/terrain/paths";
import { DRIVE, roadDistance, roadSurface } from "../../src/core/terrain/roads";
import { createHouse } from "../../src/core/damage/building";
import { townDoorX } from "../../src/core/damage/layout";
import { garageDoorWidth } from "../../src/sim/streets";
import { agesPlan } from "../../src/sim/towns/ages";
import { Places } from "../../src/sim/towns/homes";
import { hoodsOf } from "../../src/sim/towns/hoods";
import { LAYOUTS } from "../../src/sim/towns/layouts";
import { outOf, StreetGraph } from "../../src/sim/towns/streetGraph";
import { homeRng, layTile, openingsOf, tileStreets, wallDistance } from "../../src/sim/towns/tile";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { layTown } from "../../src/sim/world";
import { clashes, faultsOf } from "../harness/towns";

const AGE_NAMES = ["before 1950", "1950s and 60s", "1970s to 90s", "since 2000"];
/** The four tiles of each age in a town of the preview. */
const tilesOf = (age: number) => [0, 1, 2, 3].map((k) => [(age % 2) * 2 + (k % 2), (age >> 1) * 2 + (k >> 1)] as const);
const plans = new Map<number, TilePlan>();
const plan = (n: number): TilePlan => plans.get(n) ?? plans.set(n, agesPlan(n)).get(n)!;
const laid = new Map<string, Tile>();
const tile = (n: number, i: number, j: number): Tile => {
  const k = `${n}:${i}:${j}`;
  return laid.get(k) ?? laid.set(k, layTile(plan(n), i, j)).get(k)!;
};
const TOWNS = [1, 2, 3, 4, 5];
const MANY = Array.from({ length: 20 }, (_, k) => k + 1);

describe("Spec 24 — the streets of a tile", () => {
  test("TOWN-04, TOWN-38: a loose end, a kink, an island, two circles together put there on purpose are all found", () => {
    const line = (...p: [number, number][]) => ({ path: throughPoints(p.map(([x, z]) => ({ x, z })), 40) });
    const edge = (x: number, _z: number) => Math.abs(x) < 0.01;
    const make = (...l: ConstructorParameters<typeof StreetGraph>[0]) => new StreetGraph(l, (p) => edge(p.x, p.z));
    const main = line([0, 0], [400, 0]);
    expect(faultsOf(make(main), edge)).toEqual(["stops short (400, 0)"]);
    expect(faultsOf(make({ ...main, circle: "end" }), edge)).toEqual([]);
    expect(faultsOf(make({ ...main, circle: "end" }, line([200, 1], [200, 200])), edge)).toEqual(expect.arrayContaining(["stops short (200, 200)", "island (200, 200)"]));
    expect(faultsOf(make({ ...main, circle: "end" }, { ...line([200, 0], [200, 200], [380, 200], [380, 30]), circle: "end" }), edge)).toEqual(expect.arrayContaining(["circles together (380, 30)"]));
    expect(faultsOf(make({ path: [...throughPoints([{ x: 0, z: 0 }, { x: 200, z: 0 }], 1), ...throughPoints([{ x: 200, z: 0 }, { x: 300, z: 60 }], 1)], circle: "end" }), edge)).toEqual(["kink (200, 0)"]);
    // And taking back what leads nowhere leaves the rest.
    const g = make({ ...main, circle: "end" }, line([200, 0], [200, 200]), line([300, 100], [300, 300]));
    g.prune();
    expect(faultsOf(g, edge)).toEqual([]);
    expect(g.edges.length).toBe(2);
  });

  test("TOWN-04, TOWN-38, TOWN-40: in 20 towns every street of every age leads to a main road, ends on another or in a circle worth having, and runs without a kink", () => {
    for (const n of MANY)
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) {
          const p = plan(n);
          const near = (v: number, o: number) => Math.abs(((v - o) / TILE) % 1) < 1e-4 || Math.abs((((v - o) / TILE) % 1) - 1) < 1e-4;
          const g = tileStreets(p, i, j);
          expect(g.edges.length).toBeGreaterThan(20);
          expect(faultsOf(g, (x, z) => near(x, p.x0) || near(z, p.z0)), `town ${n}, tile ${i}, ${j}`).toEqual([]);
        }
  });

  test("TOWN-07: crossings, dead ends and blocks are those of their age", () => {
    // Four-way crossings and dead ends of all street nodes (%), the middles of Spec 24's ranges by when a place was built, and segments (m; 125 before
    // 1940, 150 in the 1990s) (Boeing 2020).
    const real = [[32, 14, 125], [21.5, 18, 137], [13.5, 26.5, 150], [17.5, 21.5, 150]] as const;
    const is = real.map((_, age) => {
      let [nodes, four, ends, length, edges] = [0, 0, 0, 0, 0];
      for (const n of MANY)
        for (const [i, j] of tilesOf(age)) {
          const g = tileStreets(plan(n), i, j);
          for (const q of g.nodes) if (!q.road) [nodes, four, ends] = [nodes + 1, four + Number(q.edges.length > 3), ends + Number(q.circle)];
          for (const e of g.edges) [length, edges] = [length + e.len, edges + 1];
        }
      return [(100 * four) / nodes, (100 * ends) / nodes, length / edges] as const;
    });
    real.forEach(([four, ends, length], age) => {
      expect(Math.abs(is[age]![0] - four), `four-way, ${AGE_NAMES[age]}: ${is[age]![0].toFixed(1)}`).toBeLessThanOrEqual(10);
      expect(is[age]![1], `dead ends, ${AGE_NAMES[age]}`).toBeLessThanOrEqual(ends + 6);
      expect(is[age]![2] / length, `segments, ${AGE_NAMES[age]}: ${is[age]![2].toFixed(0)} m`).toBeGreaterThan(0.8);
      expect(is[age]![2] / length).toBeLessThan(1.2);
    });
  });

  test("TOWN-47: neighborhoods side by side differ, every layout is used, few quarters have a street all round, and the two ages with rows can be told apart", () => {
    const whole = (n: number, age: Age): TilePlan => ({ ...agesPlan(n), nx: 4, x0: 0, z0: 0, ageAt: (i, j) => (i >= 0 && j >= 0 && i < 4 && j < 4 ? age : null) });
    // (More than a corner of it: 40 m.)
    const over = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 40;
    const next = (a0: number, a1: number, b0: number, b1: number) => Math.abs(a1 - b0) < 1 || Math.abs(b1 - a0) < 1;
    const ends = ([1, 3] as const).map((age) => {
      const count = LAYOUTS[age].map(() => 0);
      let [all, same, round, circles, nodes, tiles] = [0, 0, 0, 0, 0, 0];
      for (const n of MANY) {
        const p = whole(n, age);
        const hoods = Array.from({ length: 16 }, (_, k) => hoodsOf(p, k % 4, k >> 2)).flat();
        for (const [k, a] of hoods.entries()) {
          count[a.look.layout]!++;
          all++;
          for (const b of hoods.slice(k + 1)) {
            const beside = (next(a.x, a.x + a.w, b.x, b.x + b.w) && over(a.z, a.z + a.h, b.z, b.z + b.h)) || (next(a.z, a.z + a.h, b.z, b.z + b.h) && over(a.x, a.x + a.w, b.x, b.x + b.w));
            if (beside && a.look.layout === b.look.layout && a.look.turned === b.look.turned) same++;
          }
        }
        for (const [i, j] of [[0, 0], [2, 1]] as const) {
          const g = tileStreets(p, i, j);
          tiles++;
          nodes += g.nodes.filter((q) => !q.road).length;
          circles += g.nodes.filter((q) => q.circle).length;
          // A street along a side: at nine in ten places of the line where the first street behind a main road lies, but for the corners.
          const along = [0, 1, 2, 3].filter((k) => {
            const e = k % 2 ? TILE - 66 : 66;
            const at = Array.from({ length: 36 }, (_, m) => 135 + m * 15).map((d) => (k < 2 ? [i * TILE + e, j * TILE + d] : [i * TILE + d, j * TILE + e]) as [number, number]);
            const on = at.filter(([x, z]) => g.edges.some((s) => [nearestOnPath(s.path, x, z)].some((q) => q.d < 30 && Math.abs(k < 2 ? Math.sin(q.h) : Math.cos(q.h)) > 0.8)));
            return on.length > 0.9 * at.length;
          });
          if (along.length === 4) round++;
        }
      }
      expect(same, `${AGE_NAMES[age]}: side by side with the same layout in the same direction`).toBe(0);
      count.forEach((c, k) => expect(c / all, `${AGE_NAMES[age]}: ${LAYOUTS[age][k]!.name}`).toBeGreaterThan(1 / 15));
      expect(round / tiles, `${AGE_NAMES[age]}: a street along all four sides`).toBeLessThanOrEqual(0.1);
      return circles / nodes;
    });
    expect(ends[1]! / ends[0]!, `dead ends since 2000 against the 1950s and 60s: ${ends.map((e) => (100 * e).toFixed(1)).join(" and ")}%`).toBeGreaterThan(2);
  });

  test("TOWN-41: streets that meet a main road from its two sides are one or clearly apart", () => {
    let [met, close] = [0, 0];
    for (const n of MANY)
      for (const alongZ of [true, false])
        for (let k = 0; k < 4; k++)
          for (let m = 1; m < 4; m++) {
            const o = openingsOf(plan(n), alongZ, alongZ ? m : k, alongZ ? k : m);
            met += o.before.length + o.after.length;
            for (const a of o.before) for (const b of o.after) if (Math.abs(a - b) > 0.01 && Math.abs(a - b) < 60) close++;
          }
    expect(met).toBeGreaterThan(1000);
    expect(close / met).toBeLessThanOrEqual(0.01);
  });

  test("TOWN-01, TOWN-21: a tile is the same whichever were made before it, another town's is another, and its streets come out where its neighbor's plan says", () => {
    const plain = (t: Tile) => JSON.stringify([t.homes, t.trees, t.poles, t.cars, [...t.net.pieces], [...t.net.drives]]);
    for (const [i, j] of [[0, 0], [3, 1], [1, 2], [2, 3]] as const) {
      const first = plain(layTile(plan(7), i, j));
      for (let k = 0; k < 4; k++) layTile(plan(7), 3 - k, k);
      expect(plain(layTile(agesPlan(7), i, j))).toBe(first);
      expect(plain(layTile(plan(8), i, j))).not.toBe(first);
    }
    // Two tiles side by side: every street that comes out on the road between lies at one of the edge's openings.
    for (const n of TOWNS)
      for (let i = 1; i < 4; i++) {
        const x = plan(n).x0 + i * TILE;
        for (const [t, own] of [[tile(n, i - 1, 1), "before"], [tile(n, i, 1), "after"]] as const)
          for (const q of t.graph.nodes) if (q.road && Math.abs(q.x - x) < 0.01) expect(Math.min(...openingsOf(plan(n), true, i, 1)[own].map((d) => Math.abs(plan(n).z0 + TILE + d - q.z)))).toBeLessThan(0.001);
      }
  });
});

describe("Spec 24 — homes along a tile's streets", () => {
  const all = <T>(f: (t: Tile, name: string) => T): T[] => TOWNS.flatMap((n) => Array.from({ length: 16 }, (_, k) => f(tile(n, k % 4, k >> 2), `town ${n}, tile ${k % 4}, ${k >> 2}`)));
  test("TOWN-02: a home, a tree, a pole and a car moved onto something else on purpose are all found", () => {
    const t = tile(1, 0, 0);
    const [a, b] = [t.homes[10]!, t.homes[11]!];
    const moved = (h: Tile["homes"][number], x: number, z: number) => ({ ...h, x: h.x + x, z: h.z + z, spec: { ...h.spec, x: h.spec.x + x, z: h.spec.z + z } });
    const curb = t.streets[0]!.path[0]!;
    const cars = t.cars.filter((v) => v.place !== "garage");
    expect(() => clashes(t, "as laid")).not.toThrow();
    expect(() => clashes({ ...t, homes: t.homes.map((h) => (h === b ? moved(b, a.x - b.x + 6, a.z - b.z) : h)) }, "")).toThrow(/home/);
    expect(() => clashes({ ...t, trees: [{ ...t.trees[0]!, x: curb.x, z: curb.z }] }, "")).toThrow(/tree/);
    expect(() => clashes({ ...t, trees: [{ ...t.trees[0]!, x: a.x, z: a.z }] }, "")).toThrow(/tree/);
    expect(() => clashes({ ...t, poles: [{ ...t.poles[0]!, x: a.x, z: a.z }] }, "")).toThrow(/pole/);
    expect(() => clashes({ ...t, cars: [{ ...cars[0]!, x: a.x, z: a.z }] }, "")).toThrow(/car 0 in a home/);
    expect(() => clashes({ ...t, cars: [cars[0]!, { ...cars[1]!, x: cars[0]!.x + 0.5, z: cars[0]!.z }] }, "")).toThrow(/cars 0, 1/);
  });

  test("TOWN-02: no home, drive, lot, tree, pole or car lies on another, or on pavement that isn't its own", () => {
    all(clashes);
  });

  test("TOWN-03: every home faces its street and has a garage, with a drive from the whole door to the curb", () => {
    all((t, name) =>
      t.homes.forEach((h, k) => {
        const [length, d] = [t.net.drives[DRIVE * k + 4]!, h.drive];
        expect(d.dx).toBeCloseTo(-Math.sin(h.spec.yaw), 9);
        expect(length, `${name}, home ${k}`).toBeGreaterThan(5);
        expect(length, `${name}, home ${k}`).toBeLessThan(26);
        expect(h.spec.hasGarage, `${name}, home ${k}`).toBe(true);
        const wide = garageDoorWidth(h.garage.len) / 2;
        for (let s = 0.1; s < length; s += 1)
          for (const v of [-wide, 0, wide]) if (!roadSurface(t.net, d.x + d.dx * s - v * d.dz, d.z + d.dz * s + v * d.dx)) throw new Error(`${name}, home ${k}: no drive ${s} m from its wall`);
        // Over its own yard up to the curb it faces.
        for (let s = 0; s < length - 4; s += 0.5) expect(roadDistance(t.net, d.x + d.dx * s, d.z + d.dz * s), `${name}, home ${k}`).toBeGreaterThan(0);
      }),
    );
  });

  test("TOWN-46: from every front door a walk runs to the home's own drive, or before 1950 to the street", () => {
    all((t, name) => {
      const old = plan(1).ageAt(t.i, t.j) === 0;
      const n = Number(name.match(/town (\d+)/)![1]);
      t.homes.forEach((h, k) => {
        // The door of the house as it is built.
        const b = createHouse(h.spec, homeRng(plan(n), h.spec.id));
        const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
        const door = townDoorX(b, 3);
        const paved = (u: number, out: number) => roadSurface(t.net, b.x + u * c - (b.depth / 2 + out) * s, b.z - u * s - (b.depth / 2 + out) * c) !== null;
        const [length, drive] = [t.net.drives[DRIVE * k + 7]!, h.garage.u];
        expect(length > 0, `${name}, home ${k}`).toBe(old);
        if (old) for (let o = 0.1; o < length; o += 0.5) for (const v of [-0.5, 0, 0.5]) if (!paved(door + v, o)) throw new Error(`${name}, home ${k}: no walk ${o} m from its door`);
        if (!old) for (let o = 0.1; o < 2.3; o += 0.2) if (!paved(door, o)) throw new Error(`${name}, home ${k}: no walk at its door`);
        if (!old) for (let u = drive; u < door; u += 0.3) if (!paved(u, 1.8)) throw new Error(`${name}, home ${k}: its walk doesn't reach the drive`);
      });
    });
  });

  test("TOWN-48: streets side by side leave room for a row of homes along each, and hardly any land lies far from every home and street", () => {
    const whole = (n: number, age: Age): TilePlan => ({ ...agesPlan(n), nx: 2, x0: 0, z0: 0, ageAt: (i, j) => (i >= 0 && j >= 0 && i < 2 && j < 2 ? age : null) });
    for (const age of [1, 2, 3] as const) {
      let [homes, single, land, far] = [0, 0, 0, 0];
      for (const n of MANY)
        for (const [i, j] of [[0, 0], [1, 1]] as const) {
          const t = layTile(whole(n, age), i, j);
          const places = new Places<Tile["homes"][number]>(40);
          for (const h of t.homes) places.add(h);
          for (const h of t.homes) {
            homes++;
            // From the street it faces straight back: another street within 72 m that runs the same way, and no other home before it.
            const front = t.streets.map((q) => nearestOnPath(q.path, h.x, h.z)).reduce((a, b) => (b.d < a.d ? b : a));
            const back = Math.atan2(h.z - front.z, h.x - front.x);
            const ray = [{ x: h.x, z: h.z, h: back, k: 0, l: 72 - front.d }];
            const behind = t.streets.flatMap((q) => crossPaths(ray, q.path).map((c) => ({ s: c.s, h: pathAt(q.path, c.t).h }))).sort((a, b) => a.s - b.s)[0];
            if (!behind || Math.abs(Math.sin(behind.h - front.h)) > 0.5) continue;
            const alone = places.every(h.x, h.z, 80, (o) => {
              const [x, z] = [o.x - h.x, o.z - h.z];
              const u = x * Math.cos(back) + z * Math.sin(back);
              return o === h || u < 8 || u > behind.s || Math.abs(z * Math.cos(back) - x * Math.sin(back)) > 16;
            });
            if (alone) single++;
          }
          for (let u = 54; u < TILE - 50; u += 12)
            for (let v = 54; v < TILE - 50; v += 12) {
              const [x, z] = [i * TILE + u, j * TILE + v];
              land++;
              if (places.every(x, z, 44, (h) => wallDistance(h.spec, x, z) > 32) && t.streets.every((q) => nearestOnPath(q.path, x, z).d > 32)) far++;
            }
        }
      expect(single / homes, `${AGE_NAMES[age]}: homes alone between two streets, ${((100 * single) / homes).toFixed(2)}%`).toBeLessThanOrEqual(0.01);
      expect(far / land, `${AGE_NAMES[age]}: land far from homes and streets, ${((100 * far) / land).toFixed(2)}%`).toBeLessThanOrEqual(0.015);
    }
  });

  test("TOWN-40: every circle has homes on both sides, and no strip of land between streets is left without", () => {
    all((t, name) => {
      for (const q of t.graph.nodes) {
        if (!q.circle) continue;
        const e = q.edges[0]!;
        const line = outOf(e, q);
        const sides = [0, 0];
        for (const h of t.homes) {
          const p = nearestOnPath(line, h.x, h.z);
          if (p.d < 40 && p.s < e.len) sides[Math.sin(Math.atan2(h.z - p.z, h.x - p.x) - pathAt(line, p.s).h) > 0 ? 0 : 1]!++;
        }
        expect(Math.min(...sides), `${name}, circle at (${q.x.toFixed(0)}, ${q.z.toFixed(0)})`).toBeGreaterThanOrEqual(2);
      }
      // From any point of the tile a home, a street or a main road's strip is near.
      const places = new Places<Tile["homes"][number]>(40);
      for (const h of t.homes) places.add(h);
      const [x0, z0] = [plan(1).x0 + t.i * TILE, plan(1).z0 + t.j * TILE];
      for (let u = 60; u < TILE - 60; u += 12)
        for (let v = 60; v < TILE - 60; v += 12)
          if (places.every(x0 + u, z0 + v, 62, (h) => wallDistance(h.spec, x0 + u, z0 + v) > 62) && t.streets.every((s) => nearestOnPath(s.path, x0 + u, z0 + v).d > 62)) throw new Error(`${name}: empty land round (${u}, ${v})`);
    });
  });

  test("TOWN-08: in suburbs homes face every way", () => {
    for (const age of [2, 3]) {
      const by = new Array<number>(8).fill(0);
      for (const n of MANY.slice(0, 5)) for (const [i, j] of tilesOf(age)) for (const h of tile(n, i, j).homes) by[Math.floor((((h.spec.yaw / Math.PI) * 4) % 8 + 8) % 8)]!++;
      expect(Math.max(...by) / by.reduce((a, b) => a + b, 0), `${AGE_NAMES[age]}: ${by.join(" ")}`).toBeLessThanOrEqual(0.25);
    }
  });

  test("TOWN-06: homes a km² and two-story homes are those of their age", () => {
    const two = [0.25, 0.07, 0.23, 0.32];
    two.forEach((share, age) => {
      let [homes, high] = [0, 0];
      for (const n of TOWNS) for (const [i, j] of tilesOf(age as Age)) for (const h of tile(n, i, j).homes) [homes, high] = [homes + 1, high + Number(h.spec.stories === 2)];
      const km2 = (homes / (TOWNS.length * 4 * TILE * TILE)) * 1e6;
      expect(km2, AGE_NAMES[age]).toBeGreaterThan(600);
      expect(km2, AGE_NAMES[age]).toBeLessThan(1100);
      expect(Math.abs(high / homes - share), AGE_NAMES[age]).toBeLessThan(0.03);
    });
    expect(ROADS.circle).toBeGreaterThan(STREETS.half);
  });
});

describe("Spec 24 — the hand-made towns beside the generated ones", () => {
  // Hashes of where and what everything is, from before the first generated tile (commit b74a6c9). A change here changes the benchmark's scenes:
  // only on purpose, with their new baseline.
  test.each([
    ["mixed", "c93a9e05bbf27f2a"],
    ["houses", "ca23b39352d09e8b"],
  ] as const)("TOWN-15: the %s town is laid out as before", (id, hash) => {
    const t = layTown(1, true, undefined, undefined, undefined, undefined, id);
    const kept = ["x", "z", "yaw", "width", "depth", "height", "dbh", "cls", "di", "kind", "hasGarage"];
    const plain = (o: object) => kept.map((k) => (o as Record<string, unknown>)[k]).map((v) => (typeof v === "number" ? v.toFixed(6) : String(v))).join();
    const all: (readonly object[])[] = [t.hood.buildings, t.blocks ?? [], t.trees ?? [], t.poles ?? [], t.vehicles ?? []];
    expect(createHash("sha256").update(all.map((l) => l.map(plain).join("\n")).join("\n\n")).digest("hex").slice(0, 16)).toBe(hash);
  });
});
