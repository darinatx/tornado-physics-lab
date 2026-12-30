/** Spec 24, Beyond the outline: trees in the open country round 20 small towns and on 20 rural maps. */
import { describe, expect, test } from "vitest";
import { TILE, USE } from "../../src/config/towns";
import { TREES } from "../../src/config/trees";
import { macdonaldZ0 } from "../../src/core/terrain/roughness";
import { Farms } from "../../src/sim/towns/farms";
import { planTown } from "../../src/sim/towns/plan";
import { layTile } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import { WholeTown } from "../../src/sim/towns/whole";
import { sumsOfTile } from "../../src/sim/towns/window";
import { countryFaults } from "../harness/country";

const TOWNS = (["small", "rural"] as const).flatMap((type) =>
  Array.from({ length: 20 }, (_, k) => {
    const p = planTown(type, k + 1);
    return { type, p, t: townTiles(p) };
  }),
);

describe("Spec 24 — trees in open country", () => {
  test("TOWN-59: trees put in the wrong place on purpose are found out", () => {
    const { p, t } = TOWNS[0]!;
    const say = (x: number, z: number, setting: "belt" | "grove" = "grove") => countryFaults(p, t, Math.floor((x - p.x0) / TILE), Math.floor((z - p.z0) / TILE), [{ x, z, setting }]).join("; ");
    const middle = (k: number) => [p.x0 + ((k % p.n) + 0.5) * p.c, p.z0 + (Math.floor(k / p.n) + 0.5) * p.c] as const;
    const open = p.use.findIndex((u, k) => u === USE.none && !t.farmland!.has(k) && p.access.cleared.at(...middle(k)) > 60);
    expect(say(...middle(open))).toBe("");
    expect(say(...middle(open), "belt")).toMatch(/in the middle of a field/);
    expect(say(...middle(p.cells[0]!))).toMatch(/built-up land/);
    expect(say(...middle([...t.farmland!][0]!))).toMatch(/a farm's land/);
    const [i, j] = Array.from({ length: t.nx ** 2 }, (_, k) => [k % t.nx, Math.floor(k / t.nx)] as const).find(([a, b]) => t.roadAt(true, a, b) === "country")!;
    expect(say(p.x0 + i * TILE + 6, p.z0 + (j + 0.4) * TILE)).toMatch(/a road's strip/);
    expect(countryFaults(p, t, 0, 0, [{ x: p.x0 + 2 * TILE, z: p.z0, setting: "grove" }]).join()).toMatch(/another tile/);
  });

  test("TOWN-59: on 40 maps rows of trees stand along the edges of open fields and groves on them, none on built-up land, a farm's, a road's or a highway's", () => {
    for (const { type, p, t } of TOWNS) {
      let [rows, groves, open] = [0, 0, 0];
      const farms = new Farms(p, t).places;
      for (let j = 0; j < t.nx; j++)
        for (let i = 0; i < t.nx; i++) {
          const l = t.countryOf!(i, j, layTile(t, i, j).ground!);
          expect(countryFaults(p, t, i, j, l), `${type} ${p.number} tile ${i}, ${j}`).toEqual([]);
          rows += l.filter((o) => o.setting === "belt").length;
          groves += Number(l.some((o) => o.setting === "grove") || farms.has(j * t.nx + i));
        }
      for (const u of p.use) open += u === USE.none ? (p.c / 1000) ** 2 : 0;
      // A row every 600 m or so (Spec 15), less what roads and farms take; a grove or a farm's windbreak a square kilometer.
      const km = (rows * TREES.beltSpacing) / 1000 / open;
      expect(km, `${type} ${p.number}`).toBeGreaterThan(1);
      expect(km, `${type} ${p.number}`).toBeLessThan(1.8);
      expect(groves / open, `${type} ${p.number}`).toBeGreaterThan(0.8);
      expect(groves / open, `${type} ${p.number}`).toBeLessThan(1.3);
    }
  });

  test("TOWN-59: laid out with their tile they stand clear of each other and of pavement, and open country is as rough as farmland with windbreaks (z₀ 0.1 to 0.25 m)", () => {
    for (const type of ["small", "rural"] as const) {
      const w = new WholeTown(`${type}:4`);
      const { p, t } = TOWNS.find((o) => o.type === type && o.p.number === 4)!;
      const all = { foot: 0, front: 0, hFoot: 0 };
      let [asked, stand, tiles] = [0, 0, 0];
      for (let j = 1; j < t.nx - 1; j++)
        for (let i = 1; i < t.nx - 1; i++) {
          if ((i + 2 * j) % 5 || Array.from({ length: 16 }, (_, k) => p.use[(j * 4 + (k >> 2)) * p.n + i * 4 + (k & 3)]).some((u) => u !== USE.none)) continue;
          asked += t.countryOf!(i, j, layTile(t, i, j).ground!).length;
          stand += layTile(t, i, j).trees.filter((o) => o.setting === "belt" || o.setting === "grove").length;
          const s = sumsOfTile(w, i, j);
          for (const k of ["foot", "front", "hFoot"] as const) all[k] += s[k].reduce((a, b) => a + b, 0);
          tiles++;
        }
      expect(tiles).toBeGreaterThan(40);
      expect(stand / asked).toBeGreaterThan(0.95);
      const area = tiles * TILE ** 2;
      const z0 = macdonaldZ0(all.foot / area, all.front / area, all.hFoot / all.foot);
      expect(z0, type).toBeGreaterThan(0.1);
      expect(z0, type).toBeLessThan(0.25);
    }
  });
});
