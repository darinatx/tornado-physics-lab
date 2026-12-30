/** Checks of the trees in open country (Spec 24, TOWN-59): what is wrong with a tile's rows and groves, in words. */
import { TILE, TOWN_ROADS, USE } from "../../src/config/towns";
import { TREES } from "../../src/config/trees";
import type { TreePlace } from "../../src/sim/towns/country";
import type { TownPlan } from "../../src/sim/towns/plan";
import type { TilePlan } from "../../src/sim/towns/tile";
import { mainRoadAt } from "./smallTown";

export function countryFaults(p: TownPlan, t: TilePlan, i: number, j: number, places: readonly TreePlace[]): string[] {
  const out: string[] = [];
  const cell = (x: number, z: number) => [Math.floor((x - p.x0) / p.c), Math.floor((z - p.z0) / p.c)] as const;
  for (const o of places) {
    const at = `${o.setting} at ${(o.x - p.x0).toFixed(0)}, ${(o.z - p.z0).toFixed(0)}`;
    if (Math.floor((o.x - p.x0) / TILE) !== i || Math.floor((o.z - p.z0) / TILE) !== j) out.push(`${at}: in another tile`);
    // (A row's crowns reach over the line beside it.)
    for (const [u, v] of [[0, 0], [-5, 0], [0, -5]] as const) {
      const [a, b] = cell(o.x + (o.setting === "belt" ? u : 0), o.z + (o.setting === "belt" ? v : 0));
      if (a < 0 || b < 0 || a >= p.n || b >= p.n) continue;
      if (p.use[b * p.n + a] !== USE.none) out.push(`${at}: on built-up land`);
      if (t.farmland?.has(b * p.n + a)) out.push(`${at}: on a farm's land`);
    }
    const road = mainRoadAt(t, o.x, o.z, 60);
    if (road && road.d < TOWN_ROADS.strip[road.cls] / 2 + 3) out.push(`${at}: on a road's strip`);
    if (p.access.cleared.at(o.x, o.z) < 3) out.push(`${at}: on a highway's land`);
    if (o.setting === "belt") {
      const off = Math.min(...[o.x - p.x0, o.z - p.z0].map((d) => Math.abs(d - Math.round(d / p.c) * p.c)));
      if (off > TREES.beltBeside + 0.01) out.push(`${at}: in the middle of a field`);
    }
  }
  return [...new Set(out)];
}
