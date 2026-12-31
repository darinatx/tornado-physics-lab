/** Tiles of whole towns (Spec 24, Slice B: tiles on a plan): streets and homes on what highways and other land leave, in 20 towns of each type. */
import { describe, expect, test } from "vitest";
import { TILE, USE } from "../../src/config/towns";
import type { Age, TownType, Use } from "../../src/config/towns";
import { pathAt, throughPoints } from "../../src/core/terrain/paths";
import { downtownOf } from "../../src/sim/towns/downtown";
import { homesOn, planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";
import { storeLand } from "../../src/sim/towns/smallTown";
import { StreetGraph } from "../../src/sim/towns/streetGraph";
import { layTile, tileStreets } from "../../src/sim/towns/tile";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import { clashes, faultsOf, squeezes } from "../harness/towns";

/** How many tiles of each town are looked at: spread over all of it. */
const LOOK: Record<TownType, number> = { rural: 2, small: 6, medium: 8, large: 8, major: 8 };
const TYPES = Object.keys(LOOK) as TownType[];

interface Seen {
  p: TownPlan;
  t: TilePlan;
  i: number;
  j: number;
  tile: Tile;
  name: string;
}
const towns = new Map<TownType, Seen[]>();
/** The tiles looked at, of 20 towns of a type. */
function seen(type: TownType): Seen[] {
  const had = towns.get(type);
  if (had) return had;
  const out: Seen[] = [];
  for (let n = 1; n <= 20; n++) {
    const p = planTown(type, n);
    const t = townTiles(p);
    const all: [number, number][] = [];
    for (let j = 0; j < t.nx; j++) for (let i = 0; i < t.nx; i++) if (t.ageAt(i, j) !== null) all.push([i, j]);
    for (let k = 0; k < Math.min(LOOK[type], all.length); k++) {
      const [i, j] = all[Math.floor(((k + (n % 7) / 7) * all.length) / Math.min(LOOK[type], all.length))]!;
      out.push({ p, t, i, j, tile: layTile(t, i, j), name: `${type} ${n}, tile ${i}, ${j}` });
    }
  }
  towns.set(type, out);
  return out;
}
const box = (s: Seen) => ({ x: s.t.x0 + s.i * TILE, z: s.t.z0 + s.j * TILE, size: TILE });
/** Whether a point lies on one of a tile's main roads. */
const onRoad = (s: Seen) => (x: number, z: number) => {
  const b = box(s);
  const near = (v: number) => Math.abs(v) < 0.06;
  const { t, i, j } = s;
  return (near(x - b.x) && t.roadAt(true, i, j) !== null) || (near(x - b.x - TILE) && t.roadAt(true, i + 1, j) !== null) || (near(z - b.z) && t.roadAt(false, i, j) !== null) || (near(z - b.z - TILE) && t.roadAt(false, i, j + 1) !== null);
};
/** Streets, homes, trees, poles and cars on land highways keep clear, or homes on other land than that for homes. */
function trespass(s: Pick<Seen, "p" | "tile">): string[] {
  const { p, tile } = s;
  const clear = (x: number, z: number) => p.access.cleared.at(x, z);
  const at = (q: { x: number; z: number }) => `(${q.x.toFixed(0)}, ${q.z.toFixed(0)})`;
  const out: string[] = [];
  for (const e of tile.graph.edges)
    for (let l = 0; l <= e.len; l += 6) {
      const q = pathAt(e.path, l);
      if (clear(q.x, q.z) > -0.2) continue;
      out.push(`street ${at(q)}`);
      break;
    }
  for (const h of tile.homes) {
    const b = h.spec;
    const lot = b.lot!;
    const [c, n] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    for (const [u, v] of [[lot.x0, -b.depth / 2], [lot.x1, -b.depth / 2], [lot.x0, lot.z1], [lot.x1, lot.z1]] as const) if (clear(b.x + u * c + v * n, b.z - u * n + v * c) < -0.5) out.push(`lot ${at(b)}`);
    const at0 = (o: { x: number; z: number }) => Math.floor((o.z - p.z0) / p.c) * p.n + Math.floor((o.x - p.x0) / p.c);
    const use = p.use[at0(b)] as Use;
    // (In a small town homes stand behind the shops of its old blocks too.)
    // (And in a medium city on those of its old blocks that aren't downtown or shops, also between apartments; none ever on one that is, whatever the land round it is for.)
    const down = downtownOf(p);
    if (down?.at(b.x, b.z)) out.push(`home among downtown's shops ${at(b)}`);
    if (use !== USE.homes && use !== USE.roomy && !(down && (use === USE.main || use === USE.downtown || (use === USE.flats && p.age[at0(b)] === 0))) && !(p.type === "small" && (use === USE.main || (use === USE.shops && !storeLand(p).has(at0(b)))))) out.push(`home on land of kind ${use} ${at(b)}`);
  }
  // (A street along the edge has its trees and poles on both sides, within its own strip and a step beyond.)
  for (const q of [...tile.trees, ...tile.poles, ...tile.cars]) if (clear(q.x, q.z) < -12) out.push(`something ${at(q)}`);
  return out;
}

describe("Spec 24 — tiles of whole towns", () => {
  test("TOWN-31, TOWN-40: a street and a home on a freeway's land, two streets side by side, a street that turns back along itself and a narrow block put there on purpose are all found", () => {
    const s = seen("large").find((o) => o.p.access.cleared.strips(o.i, o.j).length && o.tile.homes.length > 50)!;
    const strip = s.p.access.cleared.strips(s.i, s.j)[0]!.path;
    const on = pathAt(strip, 1);
    const h = s.tile.homes[0]!;
    const graph = new StreetGraph([{ path: [{ ...on, k: 0, l: 100 }] }], () => false);
    expect(trespass({ p: s.p, tile: { ...s.tile, graph, homes: [{ ...h, spec: { ...h.spec, x: on.x, z: on.z } }], trees: [], poles: [], cars: [] } }).map((o) => o.split(" ")[0])).toEqual(expect.arrayContaining(["street", "lot"]));
    const lay = (...l: [number, number][][]) => squeezes(new StreetGraph(l.map((p) => ({ path: throughPoints(p.map(([x, z]) => ({ x, z })), 12) })), (q) => q.x < 0.01), { x: 0, z: 0, size: 400 });
    expect(lay([[0, 100], [300, 100]], [[0, 200], [300, 200]])).toEqual([]);
    expect(lay([[0, 100], [300, 100]], [[0, 130], [300, 130]]).join()).toMatch(/side by side/);
    expect(lay([[0, 100], [300, 100], [300, 130], [50, 130]]).join()).toMatch(/side by side/);
    expect(lay([[0, 100], [300, 100]], [[0, 125], [100, 125], [100, 100]]).join()).toMatch(/narrow block/);
  });

  test.each(TYPES)("TOWN-04, TOWN-38, TOWN-40: in 20 %s towns every street leads to a main road and ends on another or in a circle worth having, and hardly any two crowd each other", (type) => {
    const mild: string[] = [];
    let streets = 0;
    for (const s of seen(type)) {
      streets += s.tile.graph.edges.length;
      const soft = /^(sharp corner|tight bend|a street just past)/;
      const all = faultsOf(s.tile.graph, onRoad(s));
      expect(all.filter((f) => !soft.test(f)), s.name).toEqual([]);
      const crowd = [...all.filter((f) => soft.test(f)), ...squeezes(s.tile.graph, box(s))];
      if (crowd.length) mild.push(`${s.name}: ${crowd.join(", ")}`);
    }
    expect(streets).toBeGreaterThan(type === "rural" ? 60 : 400);
    // (Left where a highway or other land cuts a tile badly: one in fifty tiles at most.)
    expect(mild.length / seen(type).length, mild.join("; ")).toBeLessThanOrEqual(0.02);
  });

  test.each(TYPES)("TOWN-49: in 20 %s towns poles stand along side streets only in neighborhoods built before the 1970s, and along main roads at any age", (type) => {
    const n = { oldSide: 0, newMain: 0 };
    for (const s of seen(type)) {
      const b = box(s);
      const { t, i, j } = s;
      const main = ([x, z]: [number, number]) =>
        (x - b.x < 20 && t.roadAt(true, i, j)) || (b.x + TILE - x < 20 && t.roadAt(true, i + 1, j)) || (z - b.z < 20 && t.roadAt(false, i, j)) || (b.z + TILE - z < 20 && t.roadAt(false, i, j + 1));
      const side = s.tile.poles.filter((o) => !main([o.x, o.z]));
      if (t.ageAt(i, j)! >= 2) {
        expect([s.name, side.length]).toEqual([s.name, 0]);
        n.newMain += s.tile.poles.length;
      } else n.oldSide += side.length;
    }
    // (Both kinds were looked at; a hamlet is old, all of it.)
    expect(n.oldSide).toBeGreaterThan(20);
    if (type !== "rural") expect(n.newMain).toBeGreaterThan(20);
  });

  test.each(TYPES)("TOWN-31: in 20 %s towns no street, lot, home, tree, pole or car lies on land a highway keeps clear, and homes only on land for homes", (type) => {
    for (const s of seen(type)) expect(trespass(s), s.name).toEqual([]);
  });

  test.each(TYPES)("TOWN-02: in 20 %s towns nothing of a tile lies on another, or on pavement that isn't its own", (type) => {
    for (const s of seen(type)) clashes(s.tile, s.name);
  });

  test("TOWN-35, TOWN-06: no land for homes is empty, and as many homes stand on it as the plan counts", () => {
    for (const type of TYPES) {
      let [cells, empty, laid, planned] = [0, 0, 0, 0];
      for (const { p, i, j, tile } of seen(type)) {
        const on = new Map<number, number>();
        for (const h of tile.homes) {
          const k = Math.floor((h.z - p.z0) / p.c) * p.n + Math.floor((h.x - p.x0) / p.c);
          on.set(k, (on.get(k) ?? 0) + 1);
        }
        for (let e = 0; e < p.q * p.q; e++) {
          const k = (j * p.q + Math.floor(e / p.q)) * p.n + i * p.q + (e % p.q);
          const use = p.use[k] as Use;
          if (use !== USE.homes && use !== USE.roomy) continue;
          cells++;
          if (!on.has(k)) empty++;
          laid += on.get(k) ?? 0;
          planned += homesOn(use, p.age[k] as Age) * p.room[k]! * p.c * p.c * 1e-6;
        }
      }
      expect(cells, type).toBeGreaterThan(20);
      expect(empty / cells, `${type}: ${empty} of ${cells}`).toBeLessThanOrEqual(0.01);
      expect(laid / planned, `${type}: ${laid} homes, ${planned.toFixed(0)} planned`).toBeGreaterThan(0.85);
      expect(laid / planned, `${type}: ${laid} homes, ${planned.toFixed(0)} planned`).toBeLessThan(1.15);
    }
  });

  test("TOWN-41, TOWN-21: streets that meet a main road from its two sides are one or clearly apart, and a tile is the same whichever were laid before it", () => {
    let [met, close] = [0, 0];
    for (const type of TYPES)
      for (const s of seen(type).filter((_, k) => k % 3 === 0)) {
        const { t, i, j } = s;
        for (const alongZ of [true, false]) {
          const [a, b] = alongZ ? [i + 1, j] : [i, j + 1];
          if (a >= t.nx || b >= t.nx || t.ageAt(a, b) === null || t.roadAt(alongZ, a, b) === null) continue;
          const line = alongZ ? t.x0 + a * TILE : t.z0 + b * TILE;
          const out = (g: StreetGraph) => g.nodes.filter((q) => q.road && Math.abs((alongZ ? q.x : q.z) - line) < 0.06).map((q) => (alongZ ? q.z : q.x));
          const [one, two] = [out(s.tile.graph), out(tileStreets(t, a, b))];
          met += one.length + two.length;
          for (const u of one) for (const v of two) if (Math.abs(u - v) > 0.5 && Math.abs(u - v) < 58) close++;
        }
        const plain = (q: Tile) => JSON.stringify([q.homes, q.trees, q.poles, q.cars, [...q.net.pieces], [...q.net.drives]]);
        if (s.p.number === 3) expect(plain(layTile(townTiles(planTown(type, 3)), i, j)), s.name).toBe(plain(s.tile));
      }
    expect(met).toBeGreaterThan(400);
    expect(close / met, `${close} of ${met}`).toBeLessThanOrEqual(0.01);
  });
});
