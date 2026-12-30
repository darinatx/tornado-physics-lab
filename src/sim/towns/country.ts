/**
 * Trees in open country (Spec 24, Beyond the outline; Spec 15): rows along the lines between fields, woods along the creeks, here and there a grove, and the trees of a
 * park. Each tile's from its own numbers and its ground, never in a yard, on a farmstead's land or a road's.
 */
import { FARMS } from "../../config/farms";
import { COUNTRY_TREES as C, FIELDS, GROUND, GROUND_N as N } from "../../config/groundKinds";
import { TILE, TOWN_ROADS, USE } from "../../config/towns";
import { TREES } from "../../config/trees";
import type { TreeSetting } from "../../config/trees";
import { builtUp } from "./fields";
import type { Field, OpenLand } from "./fields";
import { kindOf, POINT } from "./tileGround";
import type { TilePlan } from "./tile";
import { draws, FOR } from "./draws";

export interface TreePlace {
  x: number;
  z: number;
  setting: TreeSetting;
}

/** The trees of tile (i, j) in open country and in its parks. `ground`: what covers it (tileGround.ts). */
export function countryPlaces(land: OpenLand, t: TilePlan, i: number, j: number, ground: Uint8Array): TreePlace[] {
  const p = land.plan;
  const { n, q, use, access } = p;
  const [x0, z0] = [p.x0 + i * TILE, p.z0 + j * TILE];
  const r = draws(p.number, FOR.trees, 97, i, j);
  const out: TreePlace[] = [];
  /** Off the strips of the roads round the tile, and off what highways keep clear. */
  const strip = (alongZ: boolean, a: number, b: number) => {
    const cls = t.roadAt(alongZ, a, b);
    return cls ? TOWN_ROADS.strip[cls] / 2 + TREES.beltOffRoad : 0;
  };
  const [west, east, north, south] = [strip(true, i, j), strip(true, i + 1, j), strip(false, i, j), strip(false, i, j + 1)];
  const point = (u: number, v: number) => ground[Math.min(N - 1, Math.max(0, Math.floor(v / POINT))) * N + Math.min(N - 1, Math.max(0, Math.floor(u / POINT)))]!;
  const useAt = (u: number, v: number) => use[(j * q + Math.min(q - 1, Math.floor((v / TILE) * q))) * n + i * q + Math.min(q - 1, Math.floor((u / TILE) * q))]!;
  const put = (u: number, v: number, setting: TreeSetting, park = false) => {
    if (u < west || v < north || u > TILE - east || v > TILE - south || access.cleared.at(x0 + u, z0 + v) < TREES.beltOffRoad) return;
    // (Never in a yard: whoever mows there has trees of their own.)
    if (!park && kindOf(point(u, v)) === GROUND.mowed) return;
    out.push({ x: x0 + u, z: z0 + v, setting });
  };
  const { fields, lines } = land.fields(i, j);
  const grazed = (f: Field | undefined) => !f || f.kind === GROUND.pasture || f.kind === GROUND.rough;
  const at = (u: number, v: number) => fields.find((f) => u >= f.x0 && u < f.x1 && v >= f.z0 && v < f.z1);
  for (const l of lines) {
    const [share, u0, u1, len, side] = [r(), r(), r(), r.in(...C.length), r.is(0.5) ? 1 : -1];
    const mid = (l.from + l.to) / 2;
    const place = (s: number, off: number): [number, number] => (l.alongZ ? [l.at + off, s] : [s, l.at + off]);
    const road = l.at === 0 && (l.alongZ ? west : north) > 0;
    const [a, b] = [at(...place(mid, 6)), at(...place(mid, -6))];
    const near = land.fromTown(x0 + place(mid, 0)[0], z0 + place(mid, 0)[1], FIELDS.near) < FIELDS.near;
    const chance = road ? C.rows.road : near ? C.rows.near : grazed(a) || grazed(l.at === 0 ? a : b) ? C.rows.grazed : C.rows.crops;
    if (share > chance) continue;
    const long = (l.to - l.from) * len;
    const from = l.from + u0 * (l.to - l.from - long);
    const off = road ? (l.alongZ ? west : north) + 0.5 : l.at === 0 ? TREES.beltBeside : side * TREES.beltBeside;
    for (let s = from + r.in(1, 2) * TREES.beltSpacing; s < from + long - TREES.beltSpacing; s += TREES.beltSpacing * (0.8 + 0.4 * u1)) if (!r.is(FARMS.belt.missing)) put(...place(s, off + r.in(-0.6, 0.6)), "belt");
  }
  // Woods along the creeks, by land that wouldn't be mown: thinner along the branches, open here and there.
  const step = 9;
  const m = Math.floor(TILE / step);
  for (let b = 0; b < m; b++)
    for (let a = 0; a < m; a++) {
      const [u, v, c] = [(a + r()) * (TILE / m), (b + r()) * (TILE / m), r()];
      if (kindOf(point(u, v)) !== GROUND.rough || builtUp(useAt(u, v))) continue;
      const wood = land.wood(x0 + u, z0 + v);
      if (wood > 0 && c < (step * step) / wood) put(u, v, "grove");
    }
  // Parks: trees here and there.
  const cell = TILE / q;
  for (let b = 0; b < q; b++)
    for (let a = 0; a < q; a++) {
      if (useAt((a + 0.5) * cell, (b + 0.5) * cell) !== USE.park) continue;
      const count = Math.round(((C.park * cell * cell) / 1e4) * r.in(0.7, 1.3));
      for (let k = 0; k < count; k++) put((a + r.in(0.04, 0.96)) * cell, (b + r.in(0.04, 0.96)) * cell, "lot", true);
    }
  if (!r.is(C.grovePerKm2 * (TILE / 1000) ** 2)) return out;
  const count = r.int(...TREES.groveTrees);
  const apart = r.in(...TREES.groveSpacing);
  const cols = Math.ceil(Math.sqrt(count));
  const [u, v] = [r.in(0.15, 0.85) * TILE, r.in(0.15, 0.85) * TILE];
  if (builtUp(useAt(u, v)) || land.fromTown(x0 + u, z0 + v, 80) < 80) return out;
  for (let k = 0; k < count; k++) put(u + ((k % cols) - (cols - 1) / 2) * apart + r.in(-1.5, 1.5), v + (Math.floor(k / cols) - (cols - 1) / 2) * apart + r.in(-1.5, 1.5), "grove");
  return out;
}
