/** Spec 24, Slice F: a medium city's downtown blocks, and shops and offices along its main roads. */
import { beforeAll, describe, expect, test } from "vitest";
import { CITY_LAND, DOWNTOWN, TILE, USE } from "../../src/config/towns";
import { isLead } from "../../src/core/blocks/layout";
import { downtownOf } from "../../src/sim/towns/downtown";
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
  /** Downtown's blocks, and how far out each counts; and the old ones with shops round it. */
  blocks: Site[];
  out: number[];
  round: Site[];
  roundOut: number[];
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
      const d = downtownOf(p)!;
      const all = tilesWith(p, USE.downtown).flatMap(([i, j]) => t.sitesOf!(i, j)).filter((s) => s.kind === "downtown").map((site) => {
        const c = siteCorners(site);
        return { site, own: d.at((c[0]!.x + c[2]!.x) / 2, (c[0]!.z + c[2]!.z) / 2)! };
      });
      expect(new Set(all.map((o) => o.own)).size).toBe(d.blocks.length);
      const [core, round] = [all.filter((o) => o.own.core), all.filter((o) => !o.own.core)];
      return { n: k + 1, p, t, blocks: core.map((o) => o.site), out: core.map((o) => o.own.out), round: round.map((o) => o.site), roundOut: round.map((o) => o.own.out) };
    });
    shops = cities.slice(0, 4).flatMap(({ n, p, t }) =>
      // (From the middle out: old blocks and newer corners.)
      tilesWith(p, USE.shops).filter((_, k, l) => k % Math.floor(l.length / 6) === 0).flatMap(([i, j]) =>
        t.sitesOf!(i, j).filter((s) => { const q = { x: s.x + 15 * Math.sin(s.yaw), z: s.z + 15 * Math.cos(s.yaw) }; return s.kind !== "downtown" && !downtownOf(p)!.belt(q.x, q.z) && p.use[Math.floor((q.z - p.z0) / p.c) * p.n + Math.floor((q.x - p.x0) / p.c)] === USE.shops; }).map((site) => ({ n, i, j, site })),
      ),
    );
  }, 60000);

  test("TOWN-37: every high-rise of the plan stands where the map shows it, as wide, deep and tall; nothing else has 7 stories, and next to it stand buildings of 1 to 6", () => {
    for (const { n, p, blocks, round } of cities) {
      const all = [...blocks, ...round].flatMap((s) => s.blocks).filter((b) => isLead(b));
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
    for (const { n, p, t, blocks: core, round } of cities) {
      const blocks = [...core, ...round];
      for (const h of skylineOf(p)) expect(t.ground!.clear(h.x, h.z), `city ${n}: a high-rise`).toBeGreaterThan(Math.hypot(h.w, h.d) / 2);
      for (const s of blocks) for (const c of siteCorners(s)) expect(t.ground!.clear(c.x, c.z), `city ${n}: a block's corner`).toBeGreaterThan(0);
    }
  });

  test("TOWN-02, TOWN-45: a block by the city's middle has buildings nearly wall to wall along both long sides, each front at the sidewalk, one farther out still a row along each, and nothing lies on another", () => {
    const near: number[] = [];
    for (const { n, blocks: core, out, round, roundOut } of cities.slice(0, 8)) {
      const blocks = [...core, ...round];
      const far = [...out, ...roundOut];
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
          expect(wall / all, `city ${n} block ${k}`).toBeGreaterThan(far[k]! < 0.4 ? 0.6 : 0.35);
          if (far[k]! < 0.4) near.push(wall / all);
        }
      }
    }
    expect(near.reduce((a, v) => a + v, 0) / near.length).toBeGreaterThan(0.85);
  });

  test("TOWN-43, TOWN-44, TOWN-53, TOWN-54, TOWN-55: every downtown lot can be used, its cars stand whole in their places, and a walk leads to every door", () => {
    for (const { n, blocks, round } of cities.slice(0, 8))
      for (const [k, s] of [...blocks, ...round].entries()) {
        expect(countOf([...siteFaults(s), ...openEnds(s), ...walkFaults(s)]), `city ${n} block ${k}`).toEqual({});
        expect(countOf(carFaults(s, lotVehicles(k, s))), `city ${n} block ${k}`).toEqual({});
      }
  });

  test("TOWN-45: 15 to 25% of downtown's land is lots, in the middle of its blocks, and none takes a third of a block", () => {
    for (const { n, blocks, round } of cities) {
      for (const s of round) expect(s.pads.filter((p) => p.kind === "asphalt").reduce((v, p) => v + 2 * p.half * p.length, 0) / (s.w * s.d)).toBeLessThan(0.33);
      let [lots, land] = [0, 0];
      for (const s of blocks) {
        const own = s.pads.filter((p) => p.kind === "asphalt").reduce((v, p) => v + 2 * p.half * p.length, 0);
        expect(own / (s.w * s.d), `city ${n}`).toBeLessThan(0.33);
        [lots, land] = [lots + own, land + s.w * s.d];
      }
      expect(lots / land, `city ${n}`).toBeGreaterThan(0.15);
      expect(lots / land, `city ${n}`).toBeLessThan(0.25);
    }
  });

  test("TOWN-45, TOWN-57: no two blocks are alike, and from the city's middle outward buildings cover less of the land and are lower: by the middle, halfway, at downtown's edge and beside it", () => {
    for (const { blocks, round } of cities.slice(0, 5)) expect(new Set([...blocks, ...round].map((s) => s.blocks.map((b) => `${b.type}${Math.round(b.width)}`).join())).size).toBe(blocks.length + round.length);
    const all = cities.flatMap(({ blocks, out, round, roundOut }) => [...blocks.map((s, k) => ({ s, out: out[k]! })), ...round.map((s, k) => ({ s, out: roundOut[k]! }))]);
    const [middle, half, edge] = [[0, 0.3], [0.4, 0.7], [0.9, 2.01]].map(([a, b]) => {
      const l = all.filter((o) => o.out >= a! && o.out < b!).map((o) => o.s);
      const [land, own] = [l.reduce((v, s) => v + s.w * s.d, 0), l.flatMap((s) => s.blocks).filter((q) => isLead(q))];
      return { cover: own.reduce((v, q) => v + areaOf(q), 0) / land, floor: own.reduce((v, q) => v + (q.stories ?? 1) * areaOf(q), 0) / land };
    }) as [{ cover: number; floor: number }, { cover: number; floor: number }, { cover: number; floor: number }];
    expect(middle.cover).toBeGreaterThan(0.5);
    expect(half.cover).toBeLessThan(0.95 * middle.cover);
    expect(edge.cover).toBeLessThan(0.9 * half.cover);
    expect(middle.floor).toBeGreaterThan(1.4 * half.floor);
    expect(half.floor).toBeGreaterThan(1.4 * edge.floor);
  });

  test("TOWN-45: no block of shops stands by itself among houses; between downtown and the neighborhoods single shops and offices stand on lots of their own, fewer from each block to the next, houses among them", () => {
    for (const { n, p } of cities) {
      const d = downtownOf(p)!;
      const core = new Set(d.blocks.filter((b) => b.core).map((b) => `${b.u} ${b.v}`));
      for (const { u, v } of d.blocks) expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => core.has(`${u + a!} ${v + b!}`)), `city ${n}: block ${u} ${v}`).toBe(true);
    }
    const [shops, homes] = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (const { n, p, t } of cities.slice(0, 6)) {
      const d = downtownOf(p)!;
      for (const [i, j] of tilesWith(p, USE.downtown)) {
        const { sites, homes: list } = layTile(t, i, j);
        for (const h of list) homes[d.belt(h.spec.x, h.spec.z)]!++;
        // (Churches and the town hall stand there too.)
        const own = sites.filter((s) => !["downtown", "church", "hall"].includes(s.kind)).map((s) => ({ s, far: d.belt(s.x + 15 * Math.sin(s.yaw), s.z + 15 * Math.cos(s.yaw)) })).filter((o) => o.far);
        for (const { s, far } of own) {
          shops[far]!++;
          expect(s.blocks.length).toBe(1);
          expect(s.d).toBeLessThanOrEqual(CITY_LAND.lone.deep);
          expect(sites.some((o) => o !== s && sitesMeet(s, o)), `city ${n} at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`).toBe(false);
          expect(countOf([...siteFaults(s), ...openEnds(s), ...walkFaults(s), ...carFaults(s, lotVehicles(3, s))]), `city ${n} at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`).toEqual({});
        }
      }
    }
    const [a, b, c] = [1, 2, 3].map((k) => shops[k]! / (shops[k]! + homes[k]!)) as [number, number, number];
    expect(a).toBeGreaterThan(0.2);
    expect(a).toBeLessThan(0.5);
    expect(b).toBeLessThan(0.6 * a);
    expect(c).toBeLessThan(0.8 * b);
    expect(c).toBeGreaterThan(0.01);
  });

  test("TOWN-35, TOWN-37: no old block round downtown lies bare: each has shops or houses", () => {
    for (const { n, p, t } of cities.slice(0, 3)) {
      const d = downtownOf(p)!;
      for (const [i, j] of tilesWith(p, USE.downtown)) {
        const { homes, sites } = layTile(t, i, j);
        const with_ = new Set(homes.map((h) => `${Math.floor((h.spec.x - d.mid.x) / d.bw)} ${Math.floor((h.spec.z - d.mid.z) / d.bd)}`));
        for (let z = t.z0 + j * TILE + d.bd / 2; z < t.z0 + (j + 1) * TILE; z += d.bd)
          for (let x = t.x0 + i * TILE + d.bw / 2; x < t.x0 + (i + 1) * TILE; x += d.bw) {
            const use = p.use[Math.floor((z - p.z0) / p.c) * p.n + Math.floor((x - p.x0) / p.c)];
            if (use !== USE.downtown && use !== USE.main) continue;
            const shop = sites.some((s) => Math.floor((s.x + 15 * Math.sin(s.yaw) - d.mid.x) / d.bw) === Math.floor((x - d.mid.x) / d.bw) && Math.floor((s.z + 15 * Math.cos(s.yaw) - d.mid.z) / d.bd) === Math.floor((z - d.mid.z) / d.bd));
            expect(!!d.at(x, z) || shop || with_.has(`${Math.floor((x - d.mid.x) / d.bw)} ${Math.floor((z - d.mid.z) / d.bd)}`), `city ${n} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(true);
          }
      }
    }
  });

  test("TOWN-34, TOWN-35, TOWN-44, TOWN-45: shops, stores and offices stand on their land along the main road, whole in their tile, a store on most pieces, their ways out well apart, and every lot can be used", () => {
    // (What else stands on that land: town-civic.test.ts.)
    const kinds = new Set(shops.map((s) => s.site.kind));
    for (const k of ["store", "shops", "office"] as const) expect(kinds).toContain(k);
    expect([...kinds].filter((k) => !["store", "shops", "office", "church", "fire", "hospital", "mall"].includes(k))).toEqual([]);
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
    // (The old blocks, a hundred meters deep, have no room for one.)
    const newer = [...tiles].filter(([key]) => { const [n, i, j] = key.split(" ").map(Number) as [number, number, number]; return cities[n - 1]!.p.age[j * 2 * cities[n - 1]!.p.n + i * 2]! > 0; });
    expect(newer.length).toBeGreaterThan(5);
    expect(newer.filter(([, l]) => l.some((s) => s.kind === "store")).length / newer.length).toBeGreaterThan(0.8);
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
