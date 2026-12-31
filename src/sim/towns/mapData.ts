/**
 * What a generated town's map is drawn from (Spec 24, Slice F: the map), in the town's coordinates: once for the whole town from its plan, and tile by
 * tile what stands there. Made on a thread of its own; the page only draws it.
 */
import { ROAD_CLASSES } from "../../config/roads";
import { TILE, TOWN_TYPES, USE } from "../../config/towns";
import type { TownType } from "../../config/towns";
import { pathAt, pathLength } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import type { Pad, PadKind } from "../../core/terrain/roads";
import { downtownOf } from "./downtown";
import { highwayName } from "./names";
import { skylineOf } from "./skyline";
import { layTile } from "./tile";
import type { WholeTown } from "./whole";

export type MapRoad = "freeway" | "divided" | "highway" | "arterial" | "collector" | "country" | "ramp" | "street";
export interface TownMapData {
  type: TownType;
  name: string;
  /** Whether a path it opens with starts in the fields before it (TOWN-12). */
  outside: boolean;
  /** Its middle. */
  middle: { x: number; z: number };
  /** The pieces of land: n to a side, c m each, from (x0, z0); what each is for and its age; the built-up ones. */
  n: number;
  c: number;
  x0: number;
  z0: number;
  use: Uint8Array;
  /** Downtown, and round a medium city's the old blocks with shops: a grid of blocks w by d m from (x, z), and of each its column, its row and whether it is downtown.
   *  (The other old blocks have houses, and `use` says so.) */
  old: { x: number; z: number; w: number; d: number; blocks: Int16Array };
  age: Uint8Array;
  cells: Int32Array;
  /** Main roads and highways as lines: [x, z, x, z, …]. */
  roads: { kind: MapRoad; name?: string; line: Float32Array }[];
  /** Its centers: the city's own, and the towns it has grown over. */
  centers: { name: string; main: boolean; x: number; z: number }[];
  /** The high-rises of its downtown: x, z, width, depth, stories of each. */
  highs: Float32Array;
}
/** One tile seen from close by. */
export interface TileMapData {
  i: number;
  j: number;
  /** Its streets as lines, and what half their paving is wide (m). */
  streets: { half: number; line: Float32Array }[];
  /** Homes, then other buildings: x, z, width, depth, turn (rad), stories of each. */
  homes: Float32Array;
  blocks: Float32Array;
  /** What is paved round its buildings, in strips: both ends of the middle line, half the width of each. */
  lots: Float32Array;
}

/** A path as a line that strays no more than `off` m from it. */
export function lineOf(path: Path, off: number, dx = 0, dz = 0): Float32Array {
  const out: number[] = [];
  const push = (p: { x: number; z: number }) => out.push(p.x - dx, p.z - dz);
  let from = 0;
  for (const q of path) {
    // (An arc of radius r cut into chords of angle a strays r·a²/8.)
    const parts = q.k ? Math.max(1, Math.ceil(q.l * Math.sqrt(Math.abs(q.k) / (8 * off)))) : 1;
    for (let e = 0; e < parts; e++) push(pathAt(path, from + (e * q.l) / parts));
    from += q.l;
  }
  push(pathAt(path, pathLength(path)));
  return Float32Array.from(out);
}

export function townMap(w: WholeTown): TownMapData {
  const { plan: p, dx, dz, tiles } = w;
  const N = p.n / p.q;
  const roads: TownMapData["roads"] = [];
  // Main roads, each run of tile edges of one kind as one line.
  for (const alongZ of [false, true])
    for (let l = 0; l <= N; l++) {
      let from = 0;
      let kind: MapRoad | null = null;
      for (let e = 0; e <= N; e++) {
        const cls = e < N ? (alongZ ? tiles.roadAt(true, l, e) : tiles.roadAt(false, e, l)) : null;
        const now = cls === "main" ? "highway" : (cls as MapRoad | null);
        if (now === kind) continue;
        if (kind) {
          const [a, b, o] = [from * TILE, e * TILE, l * TILE];
          const at = alongZ ? [p.x0 + o, p.z0 + a, p.x0 + o, p.z0 + b] : [p.x0 + a, p.z0 + o, p.x0 + b, p.z0 + o];
          roads.push({ kind, line: Float32Array.from(at, (v, k) => v - (k % 2 ? dz : dx)) });
        }
        [from, kind] = [e, now];
      }
    }
  for (const r of p.access.ramps) roads.push({ kind: "ramp", line: lineOf(r.path, 4, dx, dz) });
  for (const h of p.highways) roads.push({ kind: h.kind, name: highwayName(h), line: lineOf(h.path, 8, dx, dz) });
  const names = w.example ? null : w.names;
  const down = downtownOf(p);
  const old = down
    ? { x: down.mid.x - dx, z: down.mid.z - dz, w: down.bw, d: down.bd, blocks: Int16Array.from(down.blocks.flatMap((b) => [b.u, b.v, Number(b.core)])) }
    : { x: w.x0, z: w.z0, w: p.c, d: p.c, blocks: Int16Array.from(p.cells.flatMap((k) => (p.use[k] === USE.downtown ? [k % p.n, Math.floor(k / p.n), 1] : []))) };
  return {
    type: p.type,
    name: names?.town ?? "",
    outside: !w.example && !TOWN_TYPES[p.type].opensInside,
    middle: w.middle,
    n: p.n,
    c: p.c,
    x0: w.x0,
    z0: w.z0,
    use: Uint8Array.from(p.use, (u) => (down && (u === USE.downtown || u === USE.main) ? USE.homes : u)),
    old,
    age: Uint8Array.from(p.age),
    cells: Int32Array.from(p.cells),
    roads,
    centers: p.centers.map((c, k) => ({ name: names?.towns[k] ?? "", main: c.main, x: c.x - dx, z: c.z - dz })),
    highs: Float32Array.from(skylineOf(p).flatMap((o) => [o.x - dx, o.z - dz, o.w, o.d, o.stories])),
  };
}

/** What counts as paved there: a school's track too. */
const PAVED = new Set<PadKind>(["asphalt", "track", "concrete", "gravel"]);
/** What stands in a tile. */
export function tileMap(w: WholeTown, i: number, j: number): TileMapData {
  const t = layTile(w.tiles, i, j);
  const { dx, dz } = w;
  type Box = { x: number; z: number; width: number; depth: number; yaw: number; stories?: number };
  const boxes = (l: readonly Box[]) => Float32Array.from(l.flatMap((b) => [b.x - dx, b.z - dz, b.width, b.depth, b.yaw, b.stories ?? 1]));
  return {
    i,
    j,
    streets: t.streets.map((s) => ({ half: ROAD_CLASSES[s.cls ?? "local"].half, line: lineOf(s.path, 1.5, dx, dz) })),
    homes: boxes([...t.homes.map((h) => h.spec), ...t.sites.flatMap((s) => s.house ?? [])]),
    blocks: boxes(t.sites.flatMap((s) => s.blocks)),
    lots: Float32Array.from([...t.sites, ...t.fields].flatMap((s) => (s.pads as readonly Pad[]).filter((q) => PAVED.has(q.kind)).flatMap((q) => [q.x - dx, q.z - dz, q.x + q.dx * q.length - dx, q.z + q.dz * q.length - dz, q.half]))),
  };
}
