/**
 * Four square miles by age (Spec 24): homes from before 1950, the 1950s and 60s, the 1970s to 90s and since 2000, two by two, with main roads round
 * and between them. A town of generated tiles that all stand from the start, for tests of what they are made of.
 */
import { ROAD_CLASSES } from "../../src/config/roads";
import { SECTION, TILE, TOWN_ROADS } from "../../src/config/towns";
import type { Age } from "../../src/config/towns";
import { createHouse } from "../../src/core/damage/building";
import type { PoleSpec } from "../../src/core/poles/load";
import { roadNet } from "../../src/core/terrain/roads";
import type { Corner, Point, RoadNet, Stretch } from "../../src/core/terrain/roads";
import type { GroundCover } from "../../src/core/terrain/roughness";
import type { TreeSpec } from "../../src/core/trees/tree";
import { neighborhoodOf } from "../../src/sim/city";
import { polesAlong } from "../../src/sim/poles";
import { countryTrees } from "../../src/sim/trees";
import { worldOf } from "../../src/sim/world";
import type { TownLayout, World } from "../../src/sim/world";
import { draws, FOR } from "../../src/sim/towns/draws";
import { Places } from "../../src/sim/towns/homes";
import { cornersAt, homeRng, layTile, poleFree } from "../../src/sim/towns/tile";
import type { Leg, Tile, TileHome, TilePlan } from "../../src/sim/towns/tile";

export const AGES = {
  /** Tiles to a side; the town reaches a mile from its middle each way. */
  n: 4,
  half: SECTION,
  /** Its arterials run on to the haze as two-lane highways, over this much of a taper (m). */
  reach: 6000,
  taper: 120,
} as const;

export const agesPlan = (number: number): TilePlan => ({
  number,
  x0: -AGES.half,
  z0: -AGES.half,
  nx: AGES.n,
  ageAt: (i, j) => (i >= 0 && j >= 0 && i < AGES.n && j < AGES.n ? (((i >> 1) + 2 * (j >> 1)) as Age) : null),
  roadAt: (alongZ, i, j) => ((alongZ ? i : j) % 2 ? "collector" : "arterial"),
  turned: draws(number, FOR.survey).is(0.5),
});

/** The main roads: whole lines, their crossings' corners, and on into the country. */
function mainRoads(p: TilePlan): { stretches: Stretch[]; corners: Corner[]; lines: { alongZ: boolean; at: number }[] } {
  const stretches: Stretch[] = [];
  const corners: Corner[] = [];
  const lines: { alongZ: boolean; at: number }[] = [];
  const H = AGES.half;
  const [wide, thin] = [ROAD_CLASSES.arterial.half, ROAD_CLASSES.highway.half];
  for (const alongZ of [true, false])
    for (let k = 0; k <= AGES.n; k++) {
      const at = -H + k * TILE;
      const cls = p.roadAt(alongZ, k, k)!;
      const on = (s: number): Point => (alongZ ? { x: at, z: s } : { x: s, z: at });
      const piece = (a: number, b: number, c: Stretch["cls"], half?: number) => stretches.push({ curve: { kind: "line", a: on(a), b: on(b) }, cls: c, ...(half !== undefined && { half }) });
      if (cls !== "arterial") {
        piece(-H, H, cls);
        continue;
      }
      lines.push({ alongZ, at });
      const out = H + 40;
      piece(-out, out, cls);
      const n = 24;
      for (const s of [-1, 1]) {
        for (let q = 0; q < n; q++) piece(s * (out + (q * AGES.taper) / n), s * (out + ((q + 1) * AGES.taper) / n), "highway", wide + ((thin - wide) * (q + 1)) / n);
        piece(s * (out + AGES.taper), s * AGES.reach, "highway");
      }
    }
  for (let i = 0; i <= AGES.n; i++)
    for (let j = 0; j <= AGES.n; j++) {
      const c = { x: -H + i * TILE, z: -H + j * TILE };
      const legs: Leg[] = [];
      const [v, h] = [p.roadAt(true, i, j)!, p.roadAt(false, i, j)!];
      const leg = (cls: Leg["cls"], a: number, there: boolean) => there && legs.push({ cls, path: [{ ...c, h: a, k: 0, l: 40 }] });
      leg(v, -Math.PI / 2, j > 0 || v === "arterial");
      leg(v, Math.PI / 2, j < AGES.n || v === "arterial");
      leg(h, Math.PI, i > 0 || h === "arterial");
      leg(h, 0, i < AGES.n || h === "arterial");
      corners.push(...cornersAt(c, legs, TOWN_ROADS.corner));
    }
  return { stretches, corners, lines };
}

interface Laid {
  number: number;
  plan: TilePlan;
  tiles: Tile[];
  net: RoadNet;
  lines: { alongZ: boolean; at: number }[];
}
let last: Laid | null = null;
export function agesTiles(number: number): Laid {
  if (last?.number === number) return last;
  const plan = agesPlan(number);
  const tiles = Array.from({ length: AGES.n * AGES.n }, (_, k) => layTile(plan, k % AGES.n, Math.floor(k / AGES.n)));
  const main = mainRoads(plan);
  const net = roadNet([...main.stretches, ...tiles.flatMap((t) => t.stretches)], [...main.corners, ...tiles.flatMap((t) => t.corners)], tiles.flatMap((t) => t.homes.map((h) => h.drive)));
  return (last = { number, plan, tiles, net, lines: main.lines });
}

export function agesCover(number: number): GroundCover {
  const h = AGES.half + TOWN_ROADS.strip.arterial / 2;
  const box = { x0: -h, z0: -h, x1: h, z1: h };
  return { base: "farmland", rects: [{ ...box, kind: "lawn" }], bounds: box, paving: agesTiles(number).net };
}

/** The four square miles with all that stands on them. `withTrees`: their trees too. */
export function agesTown(number: number, withTrees = true): TownLayout {
  const { plan, tiles, net, lines } = agesTiles(number);
  const hood = neighborhoodOf(tiles.flatMap((t) => t.homes.map((h) => createHouse(h.spec, homeRng(plan, h.spec.id)))));
  const all = <T extends { id: number }>(l: T[]): T[] => l.map((o, id) => ({ ...o, id }));
  const country = countryTrees(number, AGES.half, []).filter((t) => lines.every((l) => Math.abs((l.alongZ ? t.x : t.z) - l.at) > TOWN_ROADS.strip.highway / 2 + t.crownWidth / 2));
  const trees = all([...tiles.flatMap((t) => t.trees), ...country]);
  const poles: PoleSpec[] = tiles.flatMap((t, k) => t.poles.map((o) => ({ ...o, line: o.line + k * 1000 })));
  // Along the main roads, clear of everything and of each other.
  const [walls, trunks, row] = [new Places<TileHome>(30), new Places<TreeSpec>(12), new Places<PoleSpec>(30)];
  for (const t of tiles) for (const h of t.homes) walls.add(h);
  for (const t of trees) trunks.add(t);
  for (const o of poles) row.add(o);
  const clear = poleFree(net, walls, trunks);
  lines.forEach((l, k) => {
    const r = draws(number, FOR.poles, -1, k);
    const off = (r.is(0.5) ? 1 : -1) * (ROAD_CLASSES.arterial.half + TOWN_ROADS.poleBehind);
    const at = (s: number) => (l.alongZ ? { x: l.at + off, z: s - AGES.reach } : { x: s - AGES.reach, z: l.at + off });
    const own = polesAlong(r, at, 2 * AGES.reach, (q) => clear(q) && row.every(q.x, q.z, 8, (o) => Math.hypot(o.x - q.x, o.z - q.z) > 8), poles.length, (tiles.length + k) * 1000);
    for (const o of own) row.add(o);
    poles.push(...own);
  });
  return { hood, blocks: [], paving: net, trees: withTrees ? trees : null, poles: all(poles), vehicles: all(tiles.flatMap((t) => t.cars)) };
}

let world: World | null = null;
/** They, built once per test file, for the tests that only read them. */
export const sharedAges = (): World => (world ??= worldOf(agesTown(1)));
