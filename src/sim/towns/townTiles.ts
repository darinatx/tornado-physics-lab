/** The tiles of a whole town from its plan (Spec 24, Slice B: tiles on a plan). */
import { TILE, TOWN_LOTS as L, USE } from "../../config/towns";
import type { Age, Use } from "../../config/towns";
import { CityTown } from "./cityTown";
import { countryPlaces } from "./country";
import { downtownOf } from "./downtown";
import { Farms } from "./farms";
import { OpenLand } from "./fields";
import { TileLand } from "./land";
import type { Other } from "./land";
import type { TownPlan } from "./plan";
import { plotsOf } from "./plots";
import { SmallTown, storeLand } from "./smallTown";
import { homeId } from "./tile";
import type { TilePlan } from "./tile";
import { worksStreets } from "./worksStreets";

export function townTiles(p: TownPlan): TilePlan {
  const { n, q, c, x0, z0, access } = p;
  const N = n / q;
  const small = p.type === "small";
  const stores = small ? storeLand(p) : new Set<number>();
  const cellAt = (x: number, z: number) => Math.floor((z - z0) / c) * n + Math.floor((x - x0) / c);
  /** Whether the streets of a neighborhood run here. (Downtown, old main streets, the flats round them and a medium city's old shops have the old grid's.) */
  const own = (k: number): boolean => {
    const u = p.use[k] as Use;
    // (In a small town its courts have land of their own, and shops along the old blocks have the grid behind them.)
    if (small) return u === USE.homes || u === USE.roomy || u === USE.main || (u === USE.shops && !stores.has(k));
    return u === USE.homes || u === USE.roomy || u === USE.downtown || u === USE.main || ((u === USE.flats || (u === USE.shops && p.type === "medium")) && p.age[k] === 0);
  };
  const cells = (i: number, j: number) => Array.from({ length: q * q }, (_, k) => (j * q + Math.floor(k / q)) * n + i * q + (k % q));
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N;
  /** Whether a tile's edge lies along a small town's main street. */
  const main = (alongZ: boolean, i: number, j: number): boolean =>
    small && Array.from({ length: q }, (_, e) => (alongZ ? [[i * q - 1, j * q + e], [i * q, j * q + e]] : [[i * q + e, j * q - 1], [i * q + e, j * q]])).some((l) => l.some(([a, b]) => p.use[b! * n + a!] === USE.main));
  const land = new OpenLand(p);
  const down = downtownOf(p);
  const tiles: TilePlan = {
    number: p.number,
    x0,
    z0,
    nx: N,
    turned: p.number % 2 === 1,
    ageAt: (i, j) => (inside(i, j) && cells(i, j).some(own) ? (p.age[j * q * n + i * q] as Age) : null),
    roadAt: (alongZ, i, j) => {
      const cls = i < 0 || j < 0 || i > N || j > N ? null : p.roads[alongZ ? 1 : 0][j * (N + 1) + i]!;
      return cls === "highway" && main(alongZ, i, j) ? "main" : cls;
    },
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
        // (Behind a small town's shops there are homes as in the blocks round them.)
        if (small && (p.use[k] === USE.main || (p.use[k] === USE.shops && !stores.has(k)))) return L.gap[0];
        // (Nor are all of a medium city's old blocks shops.)
        if (down && (p.use[k] === USE.main || p.use[k] === USE.downtown)) return down.at(x, z) ? null : L.gap[0];
        // (Between its old blocks' apartments the houses still stand.)
        if (down && p.use[k] === USE.flats && p.age[k] === 0) return L.gap[0];
        return p.use[k] === USE.homes ? L.gap[p.age[k]!]! : p.use[k] === USE.roomy ? (c < 300 ? L.gapRoomySmall : L.gapRoomy) : null;
      },
      clear: (x, z) => access.cleared.at(x, z),
    },
    paving: (i, j) => access.paving(i, j),
    whole: true,
    land,
    countryOf: (i, j, ground) => countryPlaces(land, tiles, i, j, ground),
  };
  if (down) {
    // The streets between downtown's blocks and the old ones round it, and those along their edge.
    const [I, J] = [Math.round((down.mid.x - x0) / TILE), Math.round((down.mid.z - z0) / TILE)];
    tiles.downtown = { in: (i, j) => (i === I || i === I - 1) && (j === J || j === J - 1), at: (q) => [-1, 1].some((a) => [-1, 1].some((b) => down.at(q.x + a, q.z + b))) };
    const city = new CityTown(p, tiles);
    tiles.sitesOf = (i, j) => city.of(i, j);
    tiles.fieldsOf = (i, j) => city.fieldsOf(i, j);
    tiles.worksOf = (i, j) => worksStreets(p, tiles, i, j);
  }
  const town = small || p.type === "rural" ? new SmallTown(p, tiles) : null;
  // (The country round the larger towns comes with them.)
  const farms = small || p.type === "rural" ? new Farms(p, tiles) : null;
  if (farms) {
    tiles.farmland = farms.land;
    // (A farm's tile has no other homes, so its house is its first.)
    tiles.sitesOf = (i, j) => {
      const farm = farms.of(i, j, homeId(tiles, i, j));
      return [...(town?.of(i, j) ?? []), ...(farm ? [farm] : [])];
    };
  }
  return tiles;
}
