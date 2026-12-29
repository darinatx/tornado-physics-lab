/**
 * A quarter section of a generated town (Spec 24, Slice B): its streets from the plan of its land and its edges' openings.
 */
import { ROAD_CLASSES } from "../../config/roads";
import type { RoadClassId } from "../../config/roads";
import { TILE, TOWN_STREETS as T } from "../../config/towns";
import type { Age } from "../../config/towns";
import { draws, FOR } from "./draws";
import { layPattern } from "./patterns";
import type { Side } from "./patterns";
import { StreetGraph } from "./streetGraph";

/** What a tile and its neighbors need to know of a town: from the plan alone. Tile (i, j) starts at (x0 + i·TILE, z0 + j·TILE). */
export interface TilePlan {
  number: number;
  x0: number;
  z0: number;
  /** The age of a tile's homes; null where it has none. */
  ageAt(i: number, j: number): Age | null;
  /** The road on the line at x = x0 + i·TILE along tile row j (`alongZ`), or at z = z0 + j·TILE along tile column i. */
  roadAt(alongZ: boolean, i: number, j: number): RoadClassId | null;
  /** Whether the long streets of old grids here run north and south. */
  turned: boolean;
}

/** Where streets may come out on a tile's edge (m from its first corner): the tile before it (west, north) and the one after. */
export interface Openings {
  before: number[];
  after: number[];
}

/** An edge's openings, from its own stream: the same for both tiles, whichever is made first. */
export function openingsOf(p: TilePlan, alongZ: boolean, i: number, j: number): Openings {
  const [a, b] = [alongZ ? p.ageAt(i - 1, j) : p.ageAt(i, j - 1), p.ageAt(i, j)];
  const r = draws(p.number, FOR.edge, Number(alongZ), i, j);
  // An old grid comes out at every block: the ends of its long streets on one pair of sides, of the short ones on the other.
  const step = p.turned !== alongZ ? T.blockLong : T.blockShort;
  const every = Array.from({ length: Math.round(TILE / step) - 1 }, (_, k) => (k + 1) * step);
  const out: Openings = { before: a === 0 ? every : [], after: b === 0 ? every : [] };
  const old = a === 0 || b === 0;
  for (const half of [0, 1]) {
    const from = (half * TILE) / 2;
    const places = old ? every.filter((d) => d > from + 95 && d < from + TILE / 2 - 60) : T.openings.map((o) => (half ? TILE - (o * TILE) / 2 : (o * TILE) / 2));
    if (!places.length) continue;
    const first = r.of(places);
    const far = places.filter((d) => Math.abs(d - first) > 150);
    const [share, two, u] = [r.is(T.shared) || old, r.is(T.second), r.of(far.length ? far : places)];
    for (const [side, age] of [[out.before, a], [out.after, b]] as const) {
      if (age === null || age === 0) continue;
      const own = share || side === out.before ? first : u;
      side.push(own);
      if (two && share && far.length) side.push(u);
    }
  }
  out.before.sort((x, y) => x - y);
  out.after.sort((x, y) => x - y);
  return out;
}

const insetOf = (cls: RoadClassId | null): number => (cls === "arterial" ? T.behindArterial : cls ? T.behindCollector : T.behindLots);

/** The streets of tile (i, j). */
export function tileStreets(p: TilePlan, i: number, j: number): StreetGraph {
  const age = p.ageAt(i, j);
  const [x, z] = [p.x0 + i * TILE, p.z0 + j * TILE];
  const side = (alongZ: boolean, a: number, b: number, own: "before" | "after"): Side => {
    const cls = p.roadAt(alongZ, a, b);
    return { inset: insetOf(cls), road: cls !== null, doors: cls ? openingsOf(p, alongZ, a, b)[own] : [] };
  };
  const sides = [side(true, i, j, "after"), side(true, i + 1, j, "before"), side(false, i, j, "after"), side(false, i, j + 1, "before")] as const;
  const laid = age === null ? [] : layPattern(age, { x, z, w: TILE, h: TILE, sides }, draws(p.number, FOR.tile, i, j), p.turned);
  const g = new StreetGraph(laid, (n) => Math.min(Math.abs(n.x - x), Math.abs(n.x - x - TILE), Math.abs(n.z - z), Math.abs(n.z - z - TILE)) < 0.05);
  g.prune();
  g.smooth();
  return g;
}
export { ROAD_CLASSES };
