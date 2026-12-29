/** The tiles of a whole town from its plan (Spec 24, Slice B: tiles on a plan). */
import { TILE, TOWN_LOTS as L, USE } from "../../config/towns";
import type { Age, Use } from "../../config/towns";
import { TileLand } from "./land";
import type { Other } from "./land";
import type { TownPlan } from "./plan";
import { plotsOf } from "./plots";
import type { TilePlan } from "./tile";

export function townTiles(p: TownPlan): TilePlan {
  const { n, q, c, x0, z0, access } = p;
  const N = n / q;
  const cellAt = (x: number, z: number) => Math.floor((z - z0) / c) * n + Math.floor((x - x0) / c);
  /** Whether the streets of a neighborhood run here. (Downtown, old main streets and the flats round them have the old grid's; what stands there comes later.) */
  const own = (k: number): boolean => {
    const u = p.use[k] as Use;
    return u === USE.homes || u === USE.roomy || u === USE.downtown || u === USE.main || (u === USE.flats && p.age[k] === 0);
  };
  const cells = (i: number, j: number) => Array.from({ length: q * q }, (_, k) => (j * q + Math.floor(k / q)) * n + i * q + (k % q));
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N;
  return {
    number: p.number,
    x0,
    z0,
    nx: N,
    turned: p.number % 2 === 1,
    ageAt: (i, j) => (inside(i, j) && cells(i, j).some(own) ? (p.age[j * q * n + i * q] as Age) : null),
    roadAt: (alongZ, i, j) => (i < 0 || j < 0 || i > N || j > N ? null : p.roads[alongZ ? 1 : 0][j * (N + 1) + i]!),
    landOf: (i, j) => {
      const all = cells(i, j);
      const near = access.cleared.near(i, j);
      if (!near && all.every(own)) return null;
      const square = (k: number): Other => ({ x: x0 + (k % n) * c, z: z0 + Math.floor(k / n) * c, size: c });
      return new TileLand(x0 + i * TILE, z0 + j * TILE, all.filter((k) => !own(k)).map(square), all.filter(own).map(square), near ? access.cleared : null, near ? access.cleared.strips(i, j) : [], p.age[all[0]!] === 0);
    },
    open: (x, z) => access.cleared.at(x, z) > 12,
    plotsOf: (i, j) => {
      const all = cells(i, j);
      return all.every((k) => p.use[k] === USE.homes) ? null : plotsOf(x0 + i * TILE, z0 + j * TILE, q, all.map(own), all.map((k) => p.use[k] === USE.roomy));
    },
    ground: {
      gap: (x, z) => {
        const k = cellAt(x, z);
        return p.use[k] === USE.homes ? L.gap[p.age[k]!]! : p.use[k] === USE.roomy ? (c < 300 ? L.gapRoomySmall : L.gapRoomy) : null;
      },
      clear: (x, z) => access.cleared.at(x, z),
    },
    paving: (i, j) => access.paving(i, j),
    whole: true,
  };
}
