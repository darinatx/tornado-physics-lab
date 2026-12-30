/**
 * Trees in open country (Spec 24, Beyond the outline; Spec 15): rows along the edges of the fields the ground shows, and here and there a grove.
 * Each tile's from its own numbers, between pieces of land that are both open: never on built-up land, a farmstead's or a road's.
 */
import { FARMS } from "../../config/farms";
import { TILE, TOWN_ROADS, USE } from "../../config/towns";
import { TREES } from "../../config/trees";
import type { TreeSetting } from "../../config/trees";
import type { TownPlan } from "./plan";
import type { TilePlan } from "./tile";
import { draws, FOR } from "./draws";

export interface TreePlace {
  x: number;
  z: number;
  setting: TreeSetting;
}

/** The trees of tile (i, j) in open country. `farm`: whether a farmstead stands on it, with its own. */
export function countryPlaces(p: TownPlan, t: TilePlan, i: number, j: number, farm: boolean): TreePlace[] {
  const { n, q, c, use, access } = p;
  const open = (a: number, b: number) => a >= 0 && b >= 0 && a < n && b < n && use[b * n + a] === USE.none && !t.farmland?.has(b * n + a);
  const [a0, b0] = [i * q, j * q];
  const [x0, z0] = [p.x0 + a0 * c, p.z0 + b0 * c];
  const r = draws(p.number, FOR.trees, 97, i, j);
  const out: TreePlace[] = [];
  /** Off the strips of the roads round the tile, and off what highways keep clear. */
  const strip = (alongZ: boolean, a: number, b: number) => {
    const cls = t.roadAt(alongZ, a, b);
    return cls ? TOWN_ROADS.strip[cls] / 2 + TREES.beltOffRoad : 0;
  };
  const [west, east, north, south] = [strip(true, i, j), strip(true, i + 1, j), strip(false, i, j), strip(false, i, j + 1)];
  const put = (u: number, v: number, setting: TreeSetting) => {
    if (u < west || v < north || u > TILE - east || v > TILE - south || access.cleared.at(x0 + u, z0 + v) < TREES.beltOffRoad) return;
    out.push({ x: x0 + u, z: z0 + v, setting });
  };
  // As many trees a square kilometer as where fields are smaller, though roads take every line at a section's edge and some trees are missing.
  const share = (TREES.beltShare * c) / TREES.fieldEdge / (1 - 1 / (2 * q)) / (1 - FARMS.belt.missing);
  for (const alongZ of [true, false])
    for (let e = 0; e < q; e++) {
      // (Along a road at the tile's own edge there is none: the field ends at its ditch.)
      const road = e === 0 && (alongZ ? west : north) > 0;
      for (let k = 0; k < q; k++) {
        // (Its first and last crown don't reach round the field's corners.)
        const [has, first] = [r.is(share), r.in(1, 2) * TREES.beltSpacing];
        const [a, b] = alongZ ? [a0 + e, b0 + k] : [a0 + k, b0 + e];
        if (!has || road || !open(a, b) || !(alongZ ? open(a - 1, b) : open(a, b - 1))) continue;
        for (let s = k * c + first; s < (k + 1) * c - TREES.beltSpacing; s += TREES.beltSpacing)
          if (!r.is(FARMS.belt.missing)) alongZ ? put(e * c + TREES.beltBeside, s, "belt") : put(s, e * c + TREES.beltBeside, "belt");
      }
    }
  const spots: [number, number][] = [];
  for (let b = 0; b < q; b++) for (let a = 0; a < q; a++) if (open(a0 + a, b0 + b)) spots.push([a, b]);
  if (farm || !spots.length || !r.is(TREES.grovePerKm2 * ((TILE / 1000) ** 2 * (spots.length / (q * q))))) return out;
  const [a, b] = r.of(spots);
  const count = r.int(...TREES.groveTrees);
  const apart = r.in(...TREES.groveSpacing);
  const cols = Math.ceil(Math.sqrt(count));
  // (Whole on its field, clear of the rows round it.)
  const free = Math.max(0, c / 2 - (cols / 2) * apart - TREES.beltBeside - 12);
  const [u, v] = [(a + 0.5) * c + r.in(-free, free), (b + 0.5) * c + r.in(-free, free)];
  for (let k = 0; k < count; k++) put(u + ((k % cols) - (cols - 1) / 2) * apart + r.in(-0.5, 0.5), v + (Math.floor(k / cols) - (cols - 1) / 2) * apart + r.in(-0.5, 0.5), "grove");
  return out;
}
