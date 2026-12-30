/** Spec 24, Slice D, and Spec 25: farmsteads round 20 small towns and on 20 rural maps. */
import { describe, expect, test } from "vitest";
import { BLOCK_TYPES } from "../../src/config/blockTypes";
import { FARMS } from "../../src/config/farms";
import { TILE, TOWN_ROADS, USE } from "../../src/config/towns";
import { Farms } from "../../src/sim/towns/farms";
import { blockWallColor } from "../../src/core/blocks/pieces";
import { planTown } from "../../src/sim/towns/plan";
import { siteCorners } from "../../src/sim/towns/sites";
import type { Site } from "../../src/sim/towns/sites";
import { layTile } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import { lotVehicles } from "../../src/sim/vehicles";
import { WholeTown } from "../../src/sim/towns/whole";
import { farmFaults } from "../harness/farms";
import { mainRoadAt, shortWays } from "../harness/smallTown";

const TOWNS = (["small", "rural"] as const).flatMap((type) =>
  Array.from({ length: 20 }, (_, k) => {
    const p = planTown(type, k + 1);
    const t = townTiles(p);
    const farms = [...new Farms(p, t).places.keys()].map((key) => {
      const [i, j] = [key % t.nx, Math.floor(key / t.nx)];
      return { i, j, s: t.sitesOf!(i, j).find((o) => o.kind === "farm")! };
    });
    return { type, p, t, farms };
  }),
);

describe("Spec 24 — farmsteads", () => {
  test("TOWN-58: a farmstead spoiled on purpose is found out", () => {
    const { p, farms } = TOWNS[0]!;
    const { s } = farms.find((f) => ["barn", "farmBin", "towerSilo"].every((type) => f.s.blocks.some((b) => b.type === type)))!;
    const say = (o: Partial<Site>, cars: Parameters<typeof farmFaults>[2] = []) => farmFaults({ ...s, ...o }, p.number, cars).join("; ");
    expect(say({})).toBe("");
    const [house, barn, bin, silo] = [s.house!, s.blocks[0]!, s.blocks.find((b) => b.type === "farmBin")!, s.blocks.find((b) => b.type === "towerSilo")!];
    const change = (b: typeof barn, by: Partial<typeof barn>) => say({ blocks: s.blocks.map((o) => (o === b ? { ...o, ...by } : o)) });
    expect(change(barn, { x: house.x, z: house.z })).toMatch(/house on barn/);
    expect(change(barn, { yaw: barn.yaw + Math.PI })).toMatch(/away from the gravel/);
    expect(change(bin, { x: bin.x + 200 })).toMatch(/farmBin away from the gravel/);
    expect(change(silo, { x: silo.x + 200 })).toMatch(/a silo by itself/);
    expect(say({ trees: [{ x: house.x, z: house.z }] })).toMatch(/a tree in the house/);
    expect(say({ ways: [] })).toMatch(/no lane to the road/);
    expect(say({ pads: s.pads.filter((q) => !q.walk) })).toMatch(/no walk at the front door/);
    expect(say({ house: { ...house, yaw: house.yaw + Math.PI } })).toMatch(/no drive at the garage/);
    const car = lotVehicles(3, { blocks: [], pads: [{ ...s.pads.find((q) => q.car)!, car: 1 }] })[0]!;
    expect(say({}, [{ ...car, x: barn.x, z: barn.z }])).toMatch(/in the barn/);
  });

  test("TOWN-58: on 40 maps each farmstead has a house, a barn and a gravel yard with a lane to its country road, every large door opens onto gravel, a walk leads to the front door, and nothing stands in anything else", () => {
    let [n, barns, bins] = [0, 0, 0];
    for (const { type, p, farms } of TOWNS)
      for (const { i, j, s } of farms) {
        const cars = lotVehicles(i * 1000 + j, s);
        expect(farmFaults(s, p.number, cars), `${type} ${p.number} tile ${i}, ${j}`).toEqual([]);
        n++;
        barns += s.blocks.filter((b) => b.gate).length;
        bins += s.blocks.filter((b) => b.type.endsWith("Bin")).length;
        expect(s.blocks.some((b) => b.gate)).toBe(true);
        expect(s.w).toBeLessThan(FARMS.wide);
      }
    expect(n).toBeGreaterThan(5000);
    expect(barns / n).toBeLessThan(2);
    expect(bins / n).toBeGreaterThan(1);
    expect(bins / n).toBeLessThan(5);
  });

  test("FARM-01: every barn, bin and silo of 40 maps has a size its type allows and a number of its own; bins over 9.1 m across are the commercial type; one farm in 9 to 16 has a silo, at a timber barn, and barns come in every color", () => {
    let [n, silos] = [0, 0];
    const colors = new Set<number>();
    for (const { type, p, t, farms } of TOWNS)
      for (const { i, j, s } of farms) {
        const at = `${type} ${p.number} tile ${i}, ${j}`;
        n++;
        silos += s.blocks.some((b) => b.type === "towerSilo") ? 1 : 0;
        const ids = [s.house!.id, ...t.sitesOf!(i, j).flatMap((o) => o.blocks.map((b) => b.id))];
        expect(new Set(ids).size, at).toBe(ids.length);
        for (const id of ids) expect(Math.floor(id / 1000), at).toBe(i + j * t.nx);
        for (const b of s.blocks) {
          const k = BLOCK_TYPES[b.type];
          expect(b.width, at).toBeGreaterThanOrEqual(k.width[0]);
          expect(b.width, at).toBeLessThanOrEqual(k.width[1]);
          if (b.type === "barn") colors.add(blockWallColor(b));
          if (!k.round) {
            expect(b.depth, at).toBeGreaterThanOrEqual(k.depth[0]);
            expect(b.depth, at).toBeLessThanOrEqual(k.depth[1]);
            continue;
          }
          expect(b.depth, at).toBe(b.width);
          if (k.round.kind === "silo") continue;
          expect(b.type, at).toBe(b.width > 9.1 ? "commercialBin" : "farmBin");
          expect(b.wall!, at).toBeGreaterThanOrEqual(Math.min(k.round.wall![0], k.round.tall! * b.width) - 1e-9);
          expect(b.wall!, at).toBeLessThanOrEqual(k.round.wall![1]);
        }
      }
    expect(n / silos).toBeGreaterThan(9);
    expect(n / silos).toBeLessThan(16);
    expect(colors.size).toBe(3);
  });

  test("TOWN-58: a farm for every 1.9 to 3.3 km² of country, each on open land along a country road, whole in its tile, with no built-up land beside it", () => {
    for (const { type, p, t, farms } of TOWNS) {
      const open = p.use.reduce((a, u) => a + (u === USE.none ? 1 : 0), 0) * p.c * p.c * 1e-6;
      expect(open / farms.length, `${type} ${p.number}`).toBeGreaterThan(1.9);
      expect(open / farms.length, `${type} ${p.number}`).toBeLessThan(3.3);
      for (const { i, j, s } of farms) {
        const at = `${type} ${p.number} tile ${i}, ${j}`;
        for (const c of siteCorners(s, -0.01)) {
          expect([Math.floor((c.x - t.x0) / TILE), Math.floor((c.z - t.z0) / TILE)], at).toEqual([i, j]);
          // (Within half a piece of land round it nothing is built up.)
          for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const [a, b] = [Math.floor((c.x + (u! * p.c) / 2 - p.x0) / p.c), Math.floor((c.z + (v! * p.c) / 2 - p.z0) / p.c)];
            if (a >= 0 && b >= 0 && a < p.n && b < p.n) expect(p.use[b * p.n + a], at).toBe(USE.none);
          }
        }
        const road = mainRoadAt(t, s.x, s.z, 20)!;
        expect(road.cls, at).toBe("country");
        expect(road.d, at).toBeCloseTo(TOWN_ROADS.strip.country / 2, 6);
      }
    }
  });

  test("TOWN-58: laid out with its tile: its lane reaches the road, its house is a home of the storm's and its barns, bins and silos are its buildings, and its ground isn't a field", () => {
    for (const type of ["small", "rural"] as const) {
      const w = new WholeTown(`${type}:3`);
      const { t, farms } = TOWNS.find((o) => o.type === type && o.p.number === 3)!;
      for (const { i, j, s } of farms.slice(0, 40)) {
        const own = layTile(t, i, j);
        expect(shortWays(own)).toEqual([]);
        const tile = w.tile(i, j);
        expect(tile.homes.length).toBe(1);
        expect(tile.homes[0]!.x).toBeCloseTo(s.house!.x - w.dx, 6);
        expect(tile.homes[0]!.id).toBe((i + j * w.n) * 1000);
        expect(tile.blocks.map((b) => b.id)).toEqual(s.blocks.map((b) => b.id));
        expect(tile.trees.length).toBeGreaterThan(3);
        // (Grass round its yard, mowed at the house.)
        expect(w.kindAt(s.house!.x - w.dx, s.house!.z - w.dz)).toBe("lawn");
        for (const o of s.blocks) expect(["pasture", "lawn"]).toContain(w.kindAt(o.x - w.dx, o.z - w.dz));
      }
    }
  });
});
