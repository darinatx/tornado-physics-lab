/** Checks of the land where a generated town meets the country (Spec 24, TOWN-59, 62 to 64): what is wrong with a tile's ground and trees, in words and figures. */
import { GROUND, GROUND_N as N } from "../../src/config/groundKinds";
import { TILE, TOWN_ROADS, USE } from "../../src/config/towns";
import { TREES } from "../../src/config/trees";
import { roadDistance } from "../../src/core/terrain/roads";
import { builtUp } from "../../src/sim/towns/fields";
import type { TownPlan } from "../../src/sim/towns/plan";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { kindOf, POINT } from "../../src/sim/towns/tileGround";
import { mainRoadAt } from "./smallTown";

/** Land that ends at the plan's own lines because it is somebody's: parks, schools, parks of mobile homes, and city land in lots. */
const KEPT = new Set<number>([USE.park, USE.school, USE.mobile, USE.industry, USE.downtown, USE.flats]);
const kept = (p: TownPlan, u: number) => KEPT.has(u) || (p.type !== "small" && (u === USE.shops || u === USE.main));

/** Is a place in this rectangle, `more` m wider all round, square to `o`? */
function within(o: { x: number; z: number; yaw: number }, r: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number, more: number): boolean {
  const [c, s, dx, dz] = [Math.cos(o.yaw), Math.sin(o.yaw), x - o.x, z - o.z];
  const [u, v] = [dx * c - dz * s, dx * s + dz * c];
  return u > r.x0 - more && u < r.x1 + more && v > r.z0 - more && v < r.z1 + more;
}

/** Stretches along the sides of the plan's pieces inside tile (i, j) where built-up land meets open land and the cover changes right there for no reason one could see:
 *  where (points from the tile's corner), how long (m), and what lies on either side. */
export function sides(p: TownPlan, t: TilePlan, i: number, j: number, tile: Pick<Tile, "homes" | "sites" | "ground" | "net">): { alongZ: boolean; at: number; from: number; m: number; town: number; inside: number; outside: number }[] {
  const { q, n, use } = p;
  const g = tile.ground!;
  const cell = N / q;
  const useAt = (a: number, b: number) => use[(j * q + Math.floor(b / cell)) * n + i * q + Math.floor(a / cell)]!;
  const { lines } = t.land!.fields(i, j);
  const x0 = p.x0 + i * TILE;
  const z0 = p.z0 + j * TILE;
  const out: ReturnType<typeof sides> = [];
  for (const alongZ of [true, false])
    for (let c = 1; c < q; c++) {
      let run = 0;
      for (let s = 0; s < N; s++) {
        const at = c * cell;
        const [a, b] = alongZ ? [[at - 1, s], [at, s]] : [[s, at - 1], [s, at]];
        const [ua, ub] = [useAt(a![0]!, a![1]!), useAt(b![0]!, b![1]!)];
        const [ka, kb] = [g[a![1]! * N + a![0]!]!, g[b![1]! * N + b![0]!]!].map(kindOf);
        const why = () => {
          const [u, v] = [(b![0]! + (alongZ ? 0 : 0.5)) * POINT, (b![1]! + (alongZ ? 0.5 : 0)) * POINT];
          if (lines.some((l) => l.alongZ === alongZ && Math.abs(l.at - at * POINT) < 2.5 * POINT)) return true;
          const [x, z] = [x0 + u, z0 + v];
          const road = mainRoadAt(t, x, z, 60);
          if (road && road.d < TOWN_ROADS.strip[road.cls] / 2 + 2 * POINT) return true;
          // (A creek's bank or a waterway's happens to cross here.)
          if (Math.min(Math.abs(t.land!.creek(x, z)), Math.abs(t.land!.waterway(x, z))) < POINT) return true;
          // (Along a street the verge ends.)
          if (roadDistance(tile.net, x, z) < 9 + POINT) return true;
          // (A large lot's land goes back farther than its yard.)
          if ((builtUp(ua) ? ua : ub) === USE.roomy && tile.homes.some((h) => within(h.spec, { x0: -36, x1: 36, z0: -20, z1: 74 }, x, z, POINT))) return true;
          return tile.homes.some((h) => within(h.spec, h.spec.lot ?? { x0: -15, x1: 15, z0: -17, z1: 34.5 }, x, z, 8 + POINT)) || tile.sites.some((o) => within(o, { x0: -o.w / 2, x1: o.w / 2, z0: 0, z1: o.d }, x, z, 4 + POINT));
        };
        const bad = builtUp(ua) !== builtUp(ub) && ka !== kb && !kept(p, builtUp(ua) ? ua : ub) && !why();
        if (!bad) run = 0;
        else if (run++) out.at(-1)!.m += POINT;
        else out.push({ alongZ, at, from: s, m: POINT, ...(builtUp(ua) ? { town: ua, inside: ka!, outside: kb! } : { town: ub, inside: kb!, outside: ka! }) });
      }
    }
  return out;
}
/** The longest of them (m). */
export const bareSides = (...a: Parameters<typeof sides>): number => Math.max(0, ...sides(...a).map((s) => s.m));

/** What is wrong with the trees of a tile that belong to no lot. */
export function treeFaults(p: TownPlan, t: TilePlan, i: number, j: number, tile: Pick<Tile, "trees" | "ground">): string[] {
  const out: string[] = [];
  const [x0, z0] = [p.x0 + i * TILE, p.z0 + j * TILE];
  const { lines } = t.land!.fields(i, j);
  for (const o of tile.trees) {
    if (o.setting !== "belt" && o.setting !== "grove") continue;
    const [u, v] = [o.x - x0, o.z - z0];
    const at = `${o.setting} at ${u.toFixed(0)}, ${v.toFixed(0)}`;
    if (u < 0 || v < 0 || u > TILE || v > TILE) {
      out.push(`${at}: in another tile`);
      continue;
    }
    const kind = kindOf(tile.ground![Math.min(N - 1, Math.floor(v / POINT)) * N + Math.min(N - 1, Math.floor(u / POINT))]!);
    if (kind === GROUND.mowed) out.push(`${at}: on mowed land`);
    const road = mainRoadAt(t, o.x, o.z, 60);
    if (road && road.d < TOWN_ROADS.strip[road.cls] / 2 + 1) out.push(`${at}: on a road's strip`);
    if (p.access.cleared.at(o.x, o.z) < 1) out.push(`${at}: on a highway's land`);
    if (o.setting === "belt") {
      const off = Math.min(...lines.map((l) => (l.alongZ ? (v < l.from - 1 || v > l.to + 1 ? Infinity : Math.abs(u - l.at)) : u < l.from - 1 || u > l.to + 1 ? Infinity : Math.abs(v - l.at))));
      const beside = Math.min(u, v, TILE - u, TILE - v) < 40;
      if (off > TREES.beltBeside + 1 && !beside) out.push(`${at}: in the middle of a field`);
    }
  }
  return [...new Set(out)];
}

/** A linear sRGB color as lightness, green to red and blue to yellow (OKLab; Ottosson 2020). */
export function oklab([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt) as [number, number, number];
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.4505937099 * m - 0.4309417 * s];
}
