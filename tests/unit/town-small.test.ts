/** Spec 24, Slice D: whole small towns, every tile of 20 of them. */
import { describe, expect, test } from "vitest";
import { LOTS, SMALL_TOWN, TILE } from "../../src/config/towns";
import { planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";
import { layTile } from "../../src/sim/towns/tile";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import type { SiteKind } from "../../src/sim/towns/sites";
import { openEnds, walkFaults } from "../harness/lotEnds";
import { countOf, siteFaults } from "../harness/lots";
import { mainStreetOf, placed, shortWays, townFaults, waysApart } from "../harness/smallTown";
import type { Placed } from "../harness/smallTown";
import { clashes } from "../harness/towns";

interface Town {
  p: TownPlan;
  t: TilePlan;
  all: Placed[];
}
const TOWNS: Town[] = Array.from({ length: 20 }, (_, k) => {
  const p = planTown("small", k + 1);
  const t = townTiles(p);
  return { p, t, all: placed(t) };
});
const many = (o: Town, kind: SiteKind) => o.all.filter((s) => s.kind === kind).length;

describe("Spec 24 — whole small towns", () => {
  test("TOWN-34, TOWN-35, TOWN-39: a town spoiled on purpose is found out", () => {
    const { p, t, all } = TOWNS[0]!;
    const say = (l: readonly Placed[]) => townFaults(p, t, l).join("; ");
    expect(say(all)).toBe("");
    const without = (kind: SiteKind) => say(all.filter((s) => s.kind !== kind));
    expect(without("school")).toMatch(/empty land for school/);
    expect(without("store")).toMatch(/no large store/);
    expect(without("court")).toMatch(/empty land for flats/);
    expect(without("park")).toMatch(/empty land for mobile/);
    const one = (kind: SiteKind) => all.find((s) => s.kind === kind)!;
    const put = (kind: SiteKind, by: Partial<Placed>) => say(all.map((s) => (s === one(kind) ? { ...s, ...by } : s)));
    expect(put("church", { x: one("school").x, z: one("school").z, i: one("school").i, j: one("school").j })).toMatch(/on (church|school)/);
    expect(put("school", { x: one("school").x + TILE })).toMatch(/over its tile's edge/);
    const court = one("court");
    expect(put("court", { ways: court.ways.map((w) => ({ ...w, x: w.x - 60 * w.dx, z: w.z - 60 * w.dz })) })).toMatch(/court with no way onto a main road/);
    const park = one("park");
    const [a, b] = [-Math.sin(park.yaw) * 15, -Math.cos(park.yaw) * 15];
    expect(put("park", { pads: park.pads.map((q) => ({ ...q, x: q.x + a, z: q.z + b })) })).toMatch(/a park's lane \d+ m from a main road/);
    expect(put("school", { blocks: one("court").blocks })).toMatch(/two buildings of one id/);
    // A way in that doesn't reach its road, and a home on a shop's land.
    const s = one("shops");
    const tile = layTile(t, s.i, s.j);
    const own = tile.sites.findIndex((q) => q.kind === "shops");
    const ways = tile.sites[own]!.ways.map((w) => ({ ...w, dx: -w.dx, dz: -w.dz }));
    expect(shortWays(tile)).toEqual([]);
    expect(shortWays({ ...tile, sites: tile.sites.map((q, k) => (k === own ? { ...q, ways } : q)) }).length).toBeGreaterThan(0);
    const h = tile.homes[0]!;
    expect(() => clashes({ ...tile, sites: tile.sites.map((q, k) => (k === own ? { ...q, x: h.x, z: h.z } : q)) }, "here")).toThrow(/on the land of a building/);
  });

  test("TOWN-34, TOWN-35, TOWN-39: in 20 small towns every piece of land with a purpose has what it is for, each building's land lies whole in its tile and on no other's, and courts, works, parks and the school come out on a main road", () => {
    for (const { p, t, all } of TOWNS) expect(townFaults(p, t, all), `small ${p.number}`).toEqual([]);
  });

  test("TOWN-06, TOWN-43: a small town has one school, one town hall, one fire station, a church to some 500 people, apartments, a mobile home park, works and a large store", () => {
    for (const o of TOWNS) {
      const say = `small ${o.p.number}`;
      for (const kind of ["school", "hall", "fire"] as const) expect(many(o, kind), `${say} ${kind}`).toBe(1);
      for (const kind of ["court", "park", "store"] as const) expect(many(o, kind), `${say} ${kind}`).toBeGreaterThan(0);
      expect(many(o, "shed") + many(o, "yard"), say).toBeGreaterThan(2);
      expect(Math.abs(many(o, "church") - (o.p.homes * SMALL_TOWN.people) / SMALL_TOWN.church.people), say).toBeLessThanOrEqual(1);
    }
  });

  test("TOWN-34, TOWN-45: the middle of a small town is brick shops wall to wall at the sidewalk, on both sides of its main street, with a lot behind each block", () => {
    for (const { p, t, all } of TOWNS) {
      const street = mainStreetOf(p, t, all);
      const first = street.slice(0, 4);
      const say = `small ${p.number}`;
      expect(first.length, say).toBe(4);
      expect(new Set(first.map((o) => o.side)).size, say).toBe(2);
      for (const o of street) {
        expect(Math.abs(o.curb), say).toBeLessThan(0.1);
        // (But for the drive to the lot and the sidewalk round the corners.)
        expect(o.front, say).toBeGreaterThan(0.75);
        expect(o.site.needs, say).toBeGreaterThanOrEqual(LOTS.main.least - 2);
      }
      for (const o of first) expect(o.far, say).toBeLessThan(140);
    }
  });

  test("TOWN-02, TOWN-03, TOWN-44: in 20 small towns nothing of any tile lies on another or on a building's land, and every way in reaches its street", () => {
    let sites = 0;
    for (const { p, t, all } of TOWNS) {
      const tiles = new Set(all.map((s) => s.i + s.j * t.nx));
      for (const k of tiles) {
        const tile: Tile = layTile(t, k % t.nx, Math.floor(k / t.nx));
        const say = `small ${p.number}, tile ${tile.i}, ${tile.j}`;
        clashes(tile, say);
        expect(shortWays(tile), say).toEqual([]);
        sites += tile.sites.length;
      }
    }
    expect(sites).toBeGreaterThan(450);
  });

  test("TOWN-43, TOWN-44, TOWN-45, TOWN-54, TOWN-55: in whole towns too every lot can be used and has as many stalls as the table says", () => {
    // (Every lot by the quick checks, one in four of each town by those that go over its ground.)
    // (Farms have no lot; they have checks of their own.)
    for (const { p, all } of TOWNS)
      all.filter((s) => s.kind !== "farm").forEach((s, k) => expect(countOf([...siteFaults(s), ...(k % 4 === p.number % 4 ? [...openEnds(s), ...walkFaults(s)] : [])]), `small ${p.number}: ${s.kind} at (${s.x.toFixed(0)}, ${s.z.toFixed(0)})`).toEqual({}));
  });

  test("TOWN-44: ways out onto a main road lie well apart from the next lot's, but for those on the short blocks of main street", () => {
    const all = TOWNS.flatMap(({ t, all }) => waysApart(t, all)).filter(Number.isFinite);
    expect(all.length).toBeGreaterThan(200);
    const near = all.filter((d) => d < LOTS.waysApart - 0.01).length / all.length;
    expect(near, `${(100 * near).toFixed(0)}% nearer than ${LOTS.waysApart} m`).toBeLessThan(0.1);
  });

  test("TOWN-01, TOWN-21: a town's buildings are the same whichever tile is asked for first, and another town's are others", () => {
    for (const { p, all } of TOWNS.slice(0, 5)) {
      const t = townTiles(planTown("small", p.number));
      const last = all[all.length - 1]!;
      t.sitesOf!(last.i, last.j);
      layTile(t, last.i, last.j);
      expect(JSON.stringify(placed(t))).toBe(JSON.stringify(all));
    }
    expect(new Set(TOWNS.map((o) => JSON.stringify(o.all.map((s) => [s.kind, Math.round(s.w)])))).size).toBe(20);
  });
});
