/** Spec 24, Slice D: the hamlets of 20 rural maps, every tile of them. */
import { describe, expect, test } from "vitest";
import { SMALL_TOWN, TILE, TOWN_TYPES } from "../../src/config/towns";
import { planTown } from "../../src/sim/towns/plan";
import { layTile } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import { openEnds, walkFaults } from "../harness/lotEnds";
import { countOf, siteFaults } from "../harness/lots";
import { mainRoadAt, placed, shortWays, townFaults, waysApart } from "../harness/smallTown";
import type { Placed } from "../harness/smallTown";
import { clashes } from "../harness/towns";

const MAPS = Array.from({ length: 20 }, (_, k) => {
  const p = planTown("rural", k + 1);
  const t = townTiles(p);
  const on = new Set(p.cells.map((c) => Math.floor((c % p.n) / p.q) + Math.floor(Math.floor(c / p.n) / p.q) * t.nx));
  const tiles = [...on].map((c) => layTile(t, c % t.nx, Math.floor(c / t.nx)));
  return { p, t, tiles, all: placed(t).filter((s) => s.kind !== "farm"), middle: p.centers.find((c) => c.main)! };
});
/** What a hamlet lacks, or has in the wrong place. */
function faults(o: (typeof MAPS)[number], all: readonly Placed[] = o.all, homes = o.tiles.reduce((n, t) => n + t.homes.length, 0)): string[] {
  const { p, t, middle } = o;
  const out = townFaults(p, t, all);
  const [least, most] = TOWN_TYPES.rural.homes;
  if (homes < least * 0.8 || homes > most * 1.1) out.push(`${homes} homes`);
  const shops = all.filter((s) => s.kind === "shops");
  if (shops.length < SMALL_TOWN.hamlet.shops[0] || shops.length > SMALL_TOWN.hamlet.shops[1]) out.push(`${shops.length} shops`);
  if (all.filter((s) => s.kind === "church").length !== 1) out.push("not one church");
  for (const s of shops) {
    if (Math.hypot(s.x - middle.x, s.z - middle.z) > SMALL_TOWN.hamlet.reach) out.push("a shop far from the crossing");
    if (!s.ways.some((w) => mainRoadAt(t, w.x + 9 * w.dx, w.z + 9 * w.dz, 20))) out.push("a shop with no way onto a main road");
  }
  return out;
}

describe("Spec 24 — the hamlet of a rural map", () => {
  test("TOWN-60: a hamlet spoiled on purpose is found out", () => {
    const one = MAPS.find((o) => o.all.filter((s) => s.kind === "shops").length === 1)!;
    const say = (all: readonly Placed[], homes?: number) => faults(one, all, homes).join("; ");
    const shop = one.all.find((s) => s.kind === "shops")!;
    expect(say(one.all)).toBe("");
    expect(say(one.all.filter((s) => s !== shop))).toMatch(/0 shops/);
    expect(say(one.all.filter((s) => s.kind !== "church"))).toMatch(/not one church/);
    expect(say(one.all, 90)).toMatch(/90 homes/);
    expect(say(one.all.map((s) => (s === shop ? { ...s, z: s.z + 2 * TILE, j: s.j + 2 } : s)))).toMatch(/far from the crossing/);
    expect(say(one.all.map((s) => (s === shop ? { ...s, ways: [] } : s)))).toMatch(/no way onto a main road/);
  });

  test("TOWN-60: each of 20 rural maps has a hamlet of 24 to 60 homes at its crossing, give or take a few, with one church and a shop or two whose lots open onto a main road", () => {
    for (const o of MAPS) expect(faults(o), `rural ${o.p.number}`).toEqual([]);
    // (Both occur.)
    expect(new Set(MAPS.map((o) => o.all.length)).size).toBe(2);
    expect(Math.min(...MAPS.flatMap((o) => waysApart(o.t, o.all)))).toBeGreaterThan(60);
  });

  test("TOWN-02, TOWN-44, TOWN-60: nothing of a hamlet's tiles lies on another, every way in reaches its road, and every lot can be used", () => {
    for (const { p, tiles, all } of MAPS) {
      for (const tile of tiles) {
        const say = `rural ${p.number}, tile ${tile.i}, ${tile.j}`;
        clashes(tile, say);
        expect(shortWays(tile), say).toEqual([]);
      }
      for (const s of all) expect(countOf([...siteFaults(s), ...openEnds(s), ...walkFaults(s)]), `rural ${p.number}: ${s.kind}`).toEqual(countOf([]));
    }
  });
});
