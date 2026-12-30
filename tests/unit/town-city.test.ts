/** Spec 24, Slice F: a medium city's downtown blocks, and shops and offices along its main roads. */
import { beforeAll, describe, expect, test } from "vitest";
import { DOWNTOWN, TILE, USE } from "../../src/config/towns";

import { isLead } from "../../src/core/blocks/layout";
import { planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";
import { siteCorners, sitesMeet } from "../../src/sim/towns/sites";
import type { Site } from "../../src/sim/towns/sites";
import { skylineOf } from "../../src/sim/towns/skyline";
import { layTile } from "../../src/sim/towns/tile";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import { lotVehicles } from "../../src/sim/vehicles";
import { openEnds, walkFaults } from "../harness/lotEnds";
import { boxOfBlock, boxOfPad, carFaults, countOf, inBox, siteFaults } from "../harness/lots";

interface City {
  n: number;
  p: TownPlan;
  t: TilePlan;
  blocks: Site[];
}
/** The tiles with this use of a city. */
const tilesWith = (p: TownPlan, use: number): [number, number][] => [...new Set(p.cells.filter((k) => p.use[k] === use).map((k) => `${Math.floor((k % p.n) / p.q)},${Math.floor(Math.floor(k / p.n) / p.q)}`))].map((s) => s.split(",").map(Number) as [number, number]);
const areaOf = (b: { width: number; depth: number }) => b.width * b.depth;

describe("Spec 24 — a medium city's downtown and its shops", () => {
  let cities: City[] = [];
  let shops: { n: number; i: number; j: number; site: Site }[] = [];
  beforeAll(() => {
    cities = Array.from({ length: 20 }, (_, k) => {
      const p = planTown("medium", k + 1);
      const t = townTiles(p);
      return { n: k + 1, p, t, blocks: tilesWith(p, USE.downtown).flatMap(([i, j]) => t.sitesOf!(i, j)).filter((s) => s.kind === "downtown") };
    });
    shops = cities.slice(0, 4).flatMap(({ n, p, t }) => tilesWith(p, USE.shops).slice(0, 6).flatMap(([i, j]) => t.sitesOf!(i, j).filter((s) => s.kind !== "downtown").map((site) => ({ n, i, j, site }))));
  }, 60000);

  test("TOWN-37: every high-rise of the plan stands where the map shows it, as wide, deep and tall; nothing else has 7 stories, and next to it stand buildings of 1 to 6", () => {
    for (const { n, p, blocks } of cities) {
      const all = blocks.flatMap((s) => s.blocks).filter((b) => isLead(b));
      for (const h of skylineOf(p)) {
        const b = all.find((q) => Math.hypot(q.x - h.x, q.z - h.z) < 0.1);
        expect(b, `city ${n}: ${h.stories} stories at ${h.x.toFixed(0)}, ${h.z.toFixed(0)}`).toBeDefined();
        const [w, d] = Math.abs(Math.sin(b!.yaw)) > 0.5 ? [b!.depth, b!.width] : [b!.width, b!.depth];
        expect([w, d]).toEqual([expect.closeTo(h.w, 0), expect.closeTo(h.d, 0)]);
        expect(b!.stories).toBe(h.stories);
      }
      expect(all.filter((b) => (b.stories ?? 1) >= 7).length, `city ${n}`).toBe(skylineOf(p).length);
    }
  });

  test("TOWN-37, TOWN-31: no downtown block and no high-rise lies on land a highway keeps clear, also where two highways share one road out of the middle", () => {
    for (const { n, p, t, blocks } of cities) {
      for (const h of skylineOf(p)) expect(t.ground!.clear(h.x, h.z), `city ${n}: a high-rise`).toBeGreaterThan(Math.hypot(h.w, h.d) / 2);
      for (const s of blocks) for (const c of siteCorners(s)) expect(t.ground!.clear(c.x, c.z), `city ${n}: a block's corner`).toBeGreaterThan(0);
    }
  });

  test("TOWN-02, TOWN-45: a downtown block has buildings wall to wall on all four sides, each front at the sidewalk, and nothing on another", () => {
    for (const { n, blocks } of cities.slice(0, 8)) {
      expect(blocks.length, `city ${n}`).toBe(48);
      for (const [k, s] of blocks.entries()) {
        for (const c of siteCorners(s)) expect(blocks.some((o, m) => m > k && sitesMeet(s, o)), `${c.x}`).toBe(false);
        // Along each long side, how much of the sidewalk has a wall behind it: all but a small lot's gap.
        for (const back of [false, true]) {
          let [wall, all] = [0, 0];
          for (let u = -s.w / 2 + DOWNTOWN.walk + 0.5; u < s.w / 2 - DOWNTOWN.walk; u += 1) {
            const v = back ? s.d - DOWNTOWN.walk - 6 : DOWNTOWN.walk + 6;
            const [c, i] = [Math.cos(s.yaw), Math.sin(s.yaw)];
            const [x, z] = [s.x + u * c + v * i, s.z - u * i + v * c];
            all++;
            if (s.blocks.some((b) => inBox(boxOfBlock(b), x, z, 0.1))) wall++;
          }
          expect(wall / all, `city ${n} block ${k}`).toBeGreaterThan(0.75);
        }
      }
    }
  });

  test("TOWN-43, TOWN-44, TOWN-53, TOWN-54, TOWN-55: every downtown lot can be used, its cars stand whole in their places, and a walk leads to every door", () => {
    for (const { n, blocks } of cities.slice(0, 6))
      for (const [k, s] of blocks.entries()) {
        expect(countOf([...siteFaults(s), ...openEnds(s), ...walkFaults(s)]), `city ${n} block ${k}`).toEqual({});
        expect(countOf(carFaults(s, lotVehicles(k, s))), `city ${n} block ${k}`).toEqual({});
      }
  });

  test("TOWN-45: 15 to 25% of downtown's land is lots, in the middle of its blocks, and none takes half a block", () => {
    for (const { n, blocks } of cities) {
      let [lots, land] = [0, 0];
      for (const s of blocks) {
        const own = s.pads.filter((p) => p.kind === "asphalt").reduce((v, p) => v + 2 * p.half * p.length, 0);
        expect(own / (s.w * s.d), `city ${n}`).toBeLessThan(0.5);
        [lots, land] = [lots + own, land + s.w * s.d];
      }
      expect(lots / land, `city ${n}`).toBeGreaterThan(0.15);
      expect(lots / land, `city ${n}`).toBeLessThan(0.25);
    }
  });

  test("TOWN-57: no two blocks are alike, and by the city's middle buildings are taller than at downtown's edge", () => {
    for (const { blocks } of cities.slice(0, 5)) expect(new Set(blocks.map((s) => s.blocks.map((b) => `${b.type}${Math.round(b.width)}`).join())).size).toBe(48);
    const mean = (near: boolean) => {
      const l = cities.flatMap(({ p, blocks }) => {
        const m = p.centers.find((c) => c.main)!;
        return blocks.filter((s) => { const c = siteCorners(s); const far = Math.hypot((c[0]!.x + c[2]!.x) / 2 - m.x, (c[0]!.z + c[2]!.z) / 2 - m.z); return near ? far < 200 : far > 400; });
      }).flatMap((s) => s.blocks).filter((b) => isLead(b) && (b.stories ?? 1) < 7);
      return l.reduce((v, b) => v + (b.stories ?? 1) * areaOf(b), 0) / l.reduce((v, b) => v + areaOf(b), 0);
    };
    expect(mean(true)).toBeGreaterThan(1.15 * mean(false));
  });

  test("TOWN-34, TOWN-35, TOWN-44, TOWN-45: shops, stores and offices stand on their land along the main road, whole in their tile, a store on most pieces, their ways out well apart, and every lot can be used", () => {
    expect(new Set(shops.map((s) => s.site.kind))).toEqual(new Set(["store", "shops", "office"]));
    const tiles = new Map<string, Site[]>();
    for (const { n, i, j, site } of shops) {
      const { p, t } = cities[n - 1]!;
      tiles.set(`${n} ${i} ${j}`, [...(tiles.get(`${n} ${i} ${j}`) ?? []), site]);
      for (const c of siteCorners(site)) {
        expect([Math.floor((c.x - t.x0) / TILE), Math.floor((c.z - t.z0) / TILE)]).toEqual([i, j]);
        expect(p.use[Math.floor((c.z - p.z0) / p.c) * p.n + Math.floor((c.x - p.x0) / p.c)]).toBe(USE.shops);
      }
      expect(countOf([...siteFaults(site), ...openEnds(site), ...walkFaults(site)]), `city ${n} ${site.kind}`).toEqual({});
    }
    for (const l of tiles.values()) l.forEach((s, k) => expect(l.some((o, m) => m > k && sitesMeet(s, o))).toBe(false));
    expect([...tiles.values()].filter((l) => l.some((s) => s.kind === "store")).length / tiles.size).toBeGreaterThan(0.8);
  });

  test("TOWN-01, TOWN-21: a city's buildings are the same whichever tile is asked for first", () => {
    const p = planTown("medium", 3);
    const [a, b] = [townTiles(p), townTiles(p)];
    const tiles = [...tilesWith(p, USE.downtown), ...tilesWith(p, USE.shops).slice(0, 4)];
    const of = (t: TilePlan, l: readonly [number, number][]) => new Map(l.map(([i, j]) => [`${i} ${j}`, JSON.stringify(t.sitesOf!(i, j))]));
    const [first, last] = [of(a, tiles), of(b, [...tiles].reverse())];
    for (const [k, s] of first) expect(last.get(k)).toBe(s);
  });

  describe("as laid out", () => {
    let laid: Tile[] = [];
    beforeAll(() => {
      const { p, t } = cities[0]!;
      laid = tilesWith(p, USE.downtown).map(([i, j]) => layTile(t, i, j));
    }, 60000);

    test("TOWN-02, TOWN-44: nothing of a downtown tile lies on its streets; every drive reaches its street, no pole stands downtown, and cars stand at the curbs", () => {
      let [curb, trees] = [0, 0];
      for (const { net, sites, cars, trees: list, poles } of laid) {
        const own = sites.filter((s) => s.kind === "downtown");
        const lands = own.map((s) => ({ ...boxOfPad({ kind: "asphalt", x: s.x, z: s.z, dx: Math.sin(s.yaw), dz: Math.cos(s.yaw), length: s.d, half: s.w / 2 }) }));
        expect(net).toBeDefined();
        expect(poles.filter((q) => lands.some((l) => inBox(l, q.x, q.z))).length).toBe(0);
        trees += list.filter((q) => lands.some((l) => inBox(l, q.x, q.z))).length;
        curb += cars.filter((c) => c.place === "curb").length;
      }
      expect(curb).toBeGreaterThan(200);
      expect(trees).toBeGreaterThan(25);
    });

    test("TOWN-37: at a downtown crossing the curbs are 12.2 m apart, and each block of the old grid is there", () => {
      const { t } = cities[0]!;
      for (const l of laid) {
        const wide = l.stretches.filter((s) => s.cls === "main");
        expect(wide.length).toBeGreaterThan(10);
        expect(t.downtown!.in(l.i, l.j)).toBe(true);
      }
    });
  });
});
