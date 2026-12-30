/** Spec 24, Where town meets country: trees between the fields of all five types of town, and how rough that country is (TOWN-59). */
import { describe, expect, test } from "vitest";
import { GROUND, GROUND_N as N } from "../../src/config/groundKinds";
import { TILE, USE } from "../../src/config/towns";
import type { TornadoState } from "../../src/core/wind/types";
import { layTile } from "../../src/sim/towns/tile";
import type { Tile } from "../../src/sim/towns/tile";
import { kindOf, POINT } from "../../src/sim/towns/tileGround";
import { WholeTown } from "../../src/sim/towns/whole";
import { TownWindow } from "../../src/sim/towns/window";
import type { World } from "../../src/sim/world";
import { treeFaults } from "../harness/townEdge";
import { baseState, check } from "../helpers";

const TYPES = ["rural", "small", "medium", "large", "major"] as const;
const TOWNS = TYPES.flatMap((type) => [1, 2].map((no) => new WholeTown(`${type}:${no}`)));

/** Has a tile only open land? */
const open = (w: WholeTown, i: number, j: number): boolean => {
  const { q, n, use } = w.plan;
  return w.key(i, j) >= 0 && Array.from({ length: q * q }, (_, c) => use[(j * q + Math.floor(c / q)) * n + i * q + (c % q)]).every((u) => u === USE.none);
};

describe("Spec 24 — trees in open country", () => {
  test("TOWN-59: trees put in the wrong place on purpose are found out", () => {
    const w = TOWNS.find((o) => o.id === "small:1")!;
    const { plan: p, tiles: t } = w;
    const say = (i: number, j: number, tile: Tile, u: number, v: number, setting: "belt" | "grove") => treeFaults(p, t, i, j, { ground: tile.ground, trees: [{ x: p.x0 + i * TILE + u, z: p.z0 + j * TILE + v, setting }] as Tile["trees"] }).join("; ");
    const all = Array.from({ length: w.n ** 2 }, (_, k) => [k % w.n, Math.floor(k / w.n)] as const);
    const [i, j] = all.find(([a, b]) => open(w, a, b) && t.roadAt(true, a, b) === "country")!;
    const tile = layTile(t, i, j);
    const { fields } = t.land!.fields(i, j);
    const f = fields.reduce((a, b) => ((b.x1 - b.x0) * (b.z1 - b.z0) > (a.x1 - a.x0) * (a.z1 - a.z0) ? b : a));
    const [u, v] = [(f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2];
    expect(say(i, j, tile, u, v, "grove")).toBe("");
    expect(say(i, j, tile, u, v, "belt")).toMatch(/in the middle of a field/);
    expect(say(i, j, tile, 6, 300, "grove")).toMatch(/a road's strip/);
    expect(say(i, j, tile, -5, 300, "grove")).toMatch(/another tile/);
    const [a, b] = all.find(([c, d]) => t.ageAt(c, d) !== null)!;
    const town = layTile(t, a, b);
    const k = town.ground!.findIndex((o, m) => kindOf(o) === GROUND.mowed && m % N > 20 && m > 20 * N);
    expect(say(a, b, town, ((k % N) + 0.5) * POINT, (Math.floor(k / N) + 0.5) * POINT, "grove")).toMatch(/mowed land/);
  });

  test("TOWN-59: round towns of all types trees stand along the fields' lines, by creeks and in groves, clear of yards, roads and highways and of each other", () => {
    for (const w of TOWNS) {
      let [rows, woods] = [0, 0];
      const step = Math.max(1, Math.floor(w.n ** 2 / 90));
      for (let k = Math.floor(step / 2); k < w.n ** 2; k += step) {
        const [i, j] = [k % w.n, Math.floor(k / w.n)];
        const tile = layTile(w.tiles, i, j);
        expect(treeFaults(w.plan, w.tiles, i, j, tile), `${w.id} tile ${i}, ${j}`).toEqual([]);
        const own = tile.trees.filter((o) => o.setting !== "lot");
        rows += own.filter((o) => o.setting === "belt").length;
        woods += own.filter((o) => o.setting === "grove").length;
        const sorted = [...tile.trees].sort((a, b) => a.x - b.x);
        for (let a = 0; a < sorted.length; a++) for (let b = a + 1; b < sorted.length && sorted[b]!.x - sorted[a]!.x < 0.8; b++) check(Math.abs(sorted[b]!.z - sorted[a]!.z) > 0.8, () => `${w.id} tile ${i}, ${j}: two trunks in one place`);
      }
      expect(rows, w.id).toBeGreaterThan(100);
      expect(woods, w.id).toBeGreaterThan(100);
    }
  });

  test("TOWN-59: there are 130 to 260 trees a km² of open country, and it is as rough as farmland with a few rows of trees (z₀ 0.03 to 0.1 m)", () => {
    const bare = { buildings: [], blocks: [], tiles: [], trees: null } as unknown as World;
    for (const w of TOWNS) {
      // The first place with 7 × 7 tiles of open country.
      const R = 3;
      const at = Array.from({ length: w.n ** 2 }, (_, k) => ({ i: k % w.n, j: Math.floor(k / w.n) })).find(({ i, j }) => Array.from({ length: 49 }, (_, k) => open(w, i + (k % 7) - R, j + Math.floor(k / 7) - R)).every(Boolean))!;
      let trees = 0;
      for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) trees += w.tile(at.i + a, at.j + b).trees.length;
      const density = trees / 49 / (TILE / 1000) ** 2;
      expect(density, w.id).toBeGreaterThan(130);
      expect(density, w.id).toBeLessThan(260);
      const c = { x: w.x0 + (at.i + 0.5) * TILE, z: w.z0 + (at.j + 0.5) * TILE };
      const win = new TownWindow(w, bare);
      win.follow(baseState({ center: c, velocity: { x: 0.1, z: 0 }, vMax: 40, rMax: 60 }) as TornadoState);
      const f = win.field;
      let [ln, n] = [0, 0];
      for (let z = c.z - 1600; z < c.z + 1600; z += f.cell)
        for (let x = c.x - 1600; x < c.x + 1600; x += f.cell) {
          ln += f.lnZ0[Math.round((z - f.originZ) / f.cell) * f.nx + Math.round((x - f.originX) / f.cell)]!;
          n++;
        }
      expect(Math.exp(ln / n), w.id).toBeGreaterThan(0.03);
      expect(Math.exp(ln / n), w.id).toBeLessThan(0.1);
    }
  });
});
