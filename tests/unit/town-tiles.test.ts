/** Tiles of a generated town (Spec 24, Slice B): streets that lead somewhere, and homes, drives, trees, poles and cars that keep clear of each other. */
import { describe, expect, test } from "vitest";
import { ROADS } from "../../src/config/roads";
import { STREETS } from "../../src/config/terrain";
import { TILE, TOWN_LOTS } from "../../src/config/towns";
import type { Age } from "../../src/config/towns";
import { VEHICLES } from "../../src/config/vehicles";
import { nearestOnPath, pathAt, pathEnd, pathStart, throughPoints, turnOf } from "../../src/core/terrain/paths";
import { DRIVE, onRoadDrive, roadDistance, roadSurface, roadWithin } from "../../src/core/terrain/roads";
import { createHouse } from "../../src/core/damage/building";
import { townDoorX } from "../../src/core/damage/layout";
import { garageDoorWidth } from "../../src/sim/streets";
import { agesPlan } from "../../src/sim/towns/ages";
import { parted, Places, slab } from "../../src/sim/towns/homes";
import type { Slab } from "../../src/sim/towns/homes";
import { other, outOf, StreetGraph } from "../../src/sim/towns/streetGraph";
import { homeRng, layTile, openingsOf, tileStreets, wallDistance } from "../../src/sim/towns/tile";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";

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

/** What is wrong with a tile's streets, in words: nothing, if all is well. */
function faultsOf(g: StreetGraph, onRoad: (x: number, z: number) => boolean): string[] {
  const out: string[] = [];
  const at = (p: { x: number; z: number }) => `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`;
  for (const n of g.nodes) {
    if (n.road !== onRoad(n.x, n.z)) out.push(`main road ${at(n)}`);
    if (n.edges.length === 1 && !n.circle && !n.road) out.push(`stops short ${at(n)}`);
    if (n.circle && n.edges[0]!.len < 60) out.push(`short dead end ${at(n)}`);
    if (n.circle) for (const o of g.nodes) if (o !== n && o.circle && Math.hypot(o.x - n.x, o.z - n.z) < 45) out.push(`circles together ${at(n)}`);
    const ways = n.edges.map((e) => pathStart(outOf(e, n)).h);
    ways.forEach((a, i) => ways.slice(0, i).forEach((b) => Math.abs(turnOf(a - b)) < 0.9 && out.push(`sharp corner ${at(n)}`)));
    for (const e of g.edges) if (e.a !== n && e.b !== n && nearestOnPath(e.path, n.x, n.z).d < 28) out.push(`a street just past another's end ${at(n)}`);
  }
  for (const e of g.edges) {
    for (const [n, p] of [[e.a, pathStart(e.path)], [e.b, pathEnd(e.path)]] as const) if (Math.hypot(n.x - p.x, n.z - p.z) > 0.61) out.push(`gap ${at(p)}`);
    for (let k = 1; k < e.path.length; k++) {
      const [p, q] = [pathEnd([e.path[k - 1]!]), pathStart([e.path[k]!])];
      if (Math.hypot(p.x - q.x, p.z - q.z) > 0.01 || Math.abs(turnOf(p.h - q.h)) > 0.02) out.push(`kink ${at(q)}`);
    }
    for (const p of e.path) if (Math.abs(p.k) > 1 / 12 && p.l > 0.5) out.push(`tight bend ${at(p)}`);
  }
  // From any street to a main road.
  const seen = new Set(g.nodes.filter((n) => n.road));
  for (const n of seen) for (const e of n.edges) seen.add(other(e, n));
  for (const n of g.nodes) if (!seen.has(n)) out.push(`island ${at(n)}`);
  return out;
}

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
  const walls = (b: Tile["homes"][number]["spec"]): Slab => slab(b, -b.width / 2, b.width / 2, -b.depth / 2, b.depth / 2);
  /** Each home's drive, and its walk (as far out as it runs, from the drive's middle to the door's far side). */
  const strips = (t: Tile): [Slab, Slab][] =>
    t.homes.map((h, k) => {
      const [length, half, off, walk] = [4, 5, 6, 7].map((q) => t.net.drives[DRIVE * k + q]!) as [number, number, number, number];
      const d = h.drive;
      const box = (a: number, b: number, out: number): Slab => {
        const v = (a + b) / 2;
        return { x: d.x + (d.dx * out) / 2 + v * d.dz, z: d.z + (d.dz * out) / 2 - v * d.dx, c: Math.cos(h.spec.yaw), s: Math.sin(h.spec.yaw), w: Math.abs(b - a) / 2, d: out / 2 };
      };
      return [box(-half, half, length), box(0, off + Math.sign(off) * STREETS.walkHalf, walk || 2.4)];
    });

  test("TOWN-02: no home, drive, lot, tree, pole or car lies on another, or on pavement that isn't its own", () => {
    all((t, name) => {
      const n = t.net;
      const near = new Places<{ x: number; z: number; i: number; walls: Slab; strips: [Slab, Slab] }>(40);
      const strip = strips(t);
      const items = t.homes.map((h, i) => ({ x: h.x, z: h.z, i, walls: walls(h.spec), strips: strip[i]! }));
      for (const o of items) {
        near.every(o.x, o.z, 60, (q) => {
          if (!parted(o.walls, q.walls, TOWN_LOTS.apart - 0.01)) throw new Error(`${name}: homes ${q.i}, ${o.i} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`);
          if (o.strips.some((p) => !parted(p, q.walls, 0.5)) || q.strips.some((p) => !parted(p, o.walls, 0.5))) throw new Error(`${name}: a drive or walk and home ${q.i}, ${o.i} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`);
          if (o.strips.some((p) => q.strips.some((p2) => !parted(p, p2, 0.2)))) throw new Error(`${name}: drives or walks ${q.i}, ${o.i} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`);
          return true;
        });
        near.add(o);
        const b = t.homes[o.i]!.spec;
        const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
        for (const [u, v] of [[-0.5, 0.5], [0.5, 0.5], [0, 0.5], [-0.5, 0], [0.5, 0], [-0.5, -0.5], [0.5, -0.5]] as const) {
          const [x, z] = [b.x + u * b.width * c + v * b.depth * s, b.z - u * b.width * s + v * b.depth * c];
          if (roadDistance(n, x, z) < TOWN_LOTS.sideCurb - 0.05) throw new Error(`${name}: home ${o.i} by a curb`);
        }
        const l = b.lot!;
        if (l.x0 > -b.width / 2 || l.x1 < b.width / 2 || l.z1 < b.depth / 2) throw new Error(`${name}: home ${o.i} over its lot`);
      }
      for (const q of t.trees) if (roadWithin(n, q.x, q.z, q.dbh / 2) || !near.every(q.x, q.z, 20, (o) => wallDistance(t.homes[o.i]!.spec, q.x, q.z) > 1)) throw new Error(`${name}: tree ${q.id}`);
      for (const q of t.poles)
        for (const at of [q, ...(q.stay ? [q.stay] : [])]) if (roadWithin(n, at.x, at.z, 0.1) || !near.every(at.x, at.z, 20, (o) => wallDistance(t.homes[o.i]!.spec, at.x, at.z) > 0.5)) throw new Error(`${name}: pole ${q.id}`);
      const cars = new Places<{ x: number; z: number; box: Slab; k: number }>(20);
      t.cars.forEach((v, k) => {
        const [c, s] = [Math.cos(v.yaw), Math.sin(v.yaw)];
        const box: Slab = { x: v.x, z: v.z, c, s, w: VEHICLES[v.kind].length / 2, d: VEHICLES[v.kind].width / 2 };
        cars.every(v.x, v.z, 12, (o) => {
          if (!parted(o.box, box, 0.2)) throw new Error(`${name}: cars ${o.k}, ${k}`);
          return true;
        });
        cars.add({ x: v.x, z: v.z, box, k });
        if (v.place === "garage") return;
        if (!near.every(v.x, v.z, 25, (o) => parted(o.walls, box, 0.4))) throw new Error(`${name}: car ${k} in a home`);
        for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const [x, z] = [v.x + p * box.w * c + q * box.d * s, v.z - p * box.w * s + q * box.d * c];
          if (roadDistance(n, x, z) > 0.01 && !(v.place === "driveway" && onRoadDrive(n, x, z, 0.35))) throw new Error(`${name}: car ${k} off the pavement`);
        }
      });
    });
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
