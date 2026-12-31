/**
 * A quarter section of a generated town (Spec 24, Slice B): its streets from the plan of its land and its edges' openings, its homes, and
 * everything that stands along them. From the plan alone: the same whichever tiles were made before it, on any thread.
 */
import { POLES } from "../../config/poles";
import { ROAD_CLASSES, ROADS } from "../../config/roads";
import type { RoadClassId } from "../../config/roads";
import { STREETS } from "../../config/terrain";
import { TREES } from "../../config/trees";
import { DOWNTOWN, TILE, TOWN_LOTS, TOWN_ROADS, TOWN_STREETS as T } from "../../config/towns";
import type { Age } from "../../config/towns";
import { blockToWorld, withBeside } from "../../core/blocks/layout";
import { columns, frontDoorX } from "../../core/damage/layout";
import type { HouseSpec } from "../../core/damage/types";
import type { PoleSpec } from "../../core/poles/load";
import type { BallField } from "./ballFields";
import { homeStream } from "./home";
import { curvesOf, nearestOnPath, pathAt, pathStart, turnOf } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import { cornerOf, roadNet, roadWithin } from "../../core/terrain/roads";
import type { Corner, DriveLine, Point, RoadNet, Stretch } from "../../core/terrain/roads";
import { rootPlate } from "../../core/trees/tree";
import type { TreeSpec } from "../../core/trees/tree";
import { polesAlong } from "../poles";
import { garageDoorWidth } from "../streets";
import { lotTrees, openTrees, rowTrees } from "../trees";
import { lotVehicles, roadVehicles } from "../vehicles";
import type { VehicleSpec } from "../vehicles";
import { draws, FOR, mix } from "./draws";
import type { TreePlace } from "./country";
import type { OpenLand } from "./fields";
import { layGround } from "./tileGround";
import { CurbIndex, homesOf, Places } from "./homes";
import type { Front, Ground, Home, HomeStreet, Paved } from "./homes";
import { fitTo } from "./land";
import type { TileLand } from "./land";
import { hoodsOf } from "./hoods";
import { layPattern } from "./patterns";
import type { Site } from "./sites";
import { layPlots } from "./plots";
import type { Plot } from "./plots";
import type { Side } from "./rows";
import { outOf, StreetGraph, waysOut } from "./streetGraph";
import type { Edge, Laid } from "./streetGraph";

/** What a tile and its neighbors need to know of a town: from the plan alone. Tile (i, j) starts at (x0 + i·TILE, z0 + j·TILE). */
export interface TilePlan {
  number: number;
  x0: number;
  z0: number;
  /** Tiles from west to east: numbers a tile. */
  nx: number;
  /** The age of a tile's homes; null where it has none. */
  ageAt(i: number, j: number): Age | null;
  /** The road on the line at x = x0 + i·TILE along tile row j (`alongZ`), or at z = z0 + j·TILE along tile column i. */
  roadAt(alongZ: boolean, i: number, j: number): RoadClassId | null;
  /** Whether the long streets of old grids here run north and south. */
  turned: boolean;
  /** Tiles with some of downtown on them, and whether a street here is one of downtown's (Spec 24, Slice F): whole blocks, wider streets, tighter corners. */
  downtown?: { in(i: number, j: number): boolean; at(p: Point): boolean };
  /** What highways and other uses leave of a tile for its streets; null: all of it. */
  landOf?(i: number, j: number): TileLand | null;
  /** Whether a street may come out on a main road here. */
  open?(x: number, z: number): boolean;
  /** Its land for homes, in rectangles; null: all of it. */
  plotsOf?(i: number, j: number): Plot[] | null;
  /** Where homes stand, and how close together. */
  ground?: Ground;
  /** Streets of a tile's own that lead into land for works. */
  worksOf?(i: number, j: number): Path[];
  /** The playing fields of its schools: marks on the ground. */
  fieldsOf?(i: number, j: number): readonly BallField[];
  /** Highways and ramps in a tile and close round it. */
  paving?(i: number, j: number): { path: Path; cls: RoadClassId }[];
  /** Its buildings that aren't homes, with their land and lots. */
  sitesOf?(i: number, j: number): Site[];
  /** The plan's pieces of land that farmsteads stand on. */
  farmland?: ReadonlySet<number>;
  /** Trees in open country. */
  countryOf?(i: number, j: number, ground: Uint8Array): TreePlace[];
  /** Fields, creeks and what grows there (Slice D2); a whole town's. */
  land?: OpenLand;
  /** A whole town's: its tiles round off the crossings of its main roads and carry the poles along them. (The four square miles lay their own.) */
  whole?: boolean;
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
  const at = cornerOfTile(p, i, j);
  const list = (l: number[]) => l.filter((d) => !p.open || p.open(at.x + (alongZ ? 0 : d), at.z + (alongZ ? d : 0))).sort((x, y) => x - y);
  return { before: list(out.before), after: list(out.after) };
}

const insetOf = (cls: RoadClassId | null): number => (cls === "arterial" ? T.behindArterial : cls ? T.behindCollector : T.behindLots);
const cornerOfTile = (p: TilePlan, i: number, j: number): Point => ({ x: p.x0 + i * TILE, z: p.z0 + j * TILE });

/** The streets of tile (i, j): those of its neighborhoods, and any into land for works. */
export function tileStreets(p: TilePlan, i: number, j: number): StreetGraph {
  const g = homeStreets(p, i, j);
  const { x, z } = cornerOfTile(p, i, j);
  // (Where the old grid runs along their land they join it: no turning circle right beside a street.)
  const reach = p.ageAt(i, j) === 0 ? T.joinOld : 0;
  for (const path of p.worksOf?.(i, j) ?? []) g.apart(path, "collector", (n) => [n.x - x, n.x - x - TILE, n.z - z, n.z - z - TILE].some((d) => Math.abs(d) < 0.05), reach);
  return g;
}
function homeStreets(p: TilePlan, i: number, j: number): StreetGraph {
  const age = p.ageAt(i, j);
  const { x, z } = cornerOfTile(p, i, j);
  const side = (alongZ: boolean, a: number, b: number, own: "before" | "after"): Side => {
    const cls = p.roadAt(alongZ, a, b);
    const o = cls ? openingsOf(p, alongZ, a, b) : { before: [], after: [] };
    const across = o[own === "after" ? "before" : "after"];
    const spare = Array.from({ length: 11 }, (_, k) => ((k + 1) * TILE) / 12).filter((d, k) => (k % 2 === 0) === (own === "after") && across.every((q) => Math.abs(q - d) >= T.opposite));
    return { inset: insetOf(cls), road: cls !== null, doors: o[own], across, spare };
  };
  const sides = [side(true, i, j, "after"), side(true, i + 1, j, "before"), side(false, i, j, "after"), side(false, i, j + 1, "before")] as const;
  const r = draws(p.number, FOR.tile, i, j);
  // (An old grid runs through the whole tile and stops where other land begins; newer neighborhoods are laid out each on its own land.)
  let laid = age === null ? [] : age ? layPlots(age, hoodsOf(p, i, j), x, z, sides, r) : layPattern(age, { x, z, w: TILE, h: TILE, sides }, r, { layout: 0, turned: p.turned, whole: p.downtown?.in(i, j) ? p.downtown.at : undefined });
  const land = age === null ? null : (p.landOf?.(i, j) ?? null);
  if (land) laid = fitTo(laid, land);
  const on = (n: Point) => (sides[0].road && Math.abs(n.x - x) < 0.05) || (sides[1].road && Math.abs(n.x - x - TILE) < 0.05) || (sides[2].road && Math.abs(n.z - z) < 0.05) || (sides[3].road && Math.abs(n.z - z - TILE) < 0.05);
  const lay = (l: readonly Laid[]) => {
    const g = new StreetGraph(l, on);
    if (!land) {
      g.prune();
      g.mend();
      g.smooth();
      return g;
    }
    const deep = (q: Point) => land.deep(q);
    g.settle(deep);
    g.prune();
    g.mend();
    g.smooth();
    g.widen(T.blockLeast, { x, z, size: TILE }, deep);
    g.mend();
    g.smooth();
    const moved = g.square();
    if (g.trim(deep) || moved) {
      g.widen(T.blockLeast, { x, z, size: TILE }, deep);
      g.mend();
      g.smooth();
    }
    // (What the last of these cut off from every main road goes: its land gets a street of its own below.)
    g.prune();
    g.ease();
    return g;
  };
  let g = lay(laid);
  if (land) {
    // Land for homes that no street comes to gets one of its own from the main road.
    for (const m of land.spots) {
      const near = (o: StreetGraph) => o.edges.some((e) => nearestOnPath(e.path, m.x, m.z).d < T.reachLeast);
      if (near(g)) continue;
      for (const w of land.waysIn(sides, m)) {
        const more = lay([...laid, w]);
        if (!near(more)) continue;
        [g, laid] = [more, [...laid, w]];
        break;
      }
    }
  }
  return g;
}

/** A road that leaves a crossing: its middle line from there on, and what road it is. */
export interface Leg {
  path: Path;
  cls: RoadClassId;
  half?: number;
}

/** The rounded corners between the roads that meet at a point. */
export function cornersAt(n: Point, legs: readonly Leg[], r: number): Corner[] {
  const all = legs.map((l) => ({ ...l, h: pathStart(l.path).h, half: l.half ?? ROAD_CLASSES[l.cls].half })).sort((a, b) => turn(a.h) - turn(b.h));
  const out: Corner[] = [];
  if (all.length < 2) return out;
  all.forEach((a, k) => {
    const b = all[(k + 1) % all.length]!;
    const gap = turn(b.h - a.h);
    // (Straight on, or nearly: no corner on that side.)
    if (gap > 2.85 || gap < 0.3) return;
    const far = (Math.max(a.half, b.half) + r) / Math.sin(gap / 2);
    const toward = { x: n.x + far * Math.cos(a.h + gap / 2), z: n.z + far * Math.sin(a.h + gap / 2) };
    // On whichever pieces of the two it touches: most often the first.
    for (const p of near(a.path))
      for (const q of near(b.path)) {
        const c = cornerOf({ curve: p, cls: a.cls, half: a.half }, { curve: q, cls: b.cls, half: b.half }, r, toward);
        if (!c || Math.hypot(c.c.x - toward.x, c.c.z - toward.z) > 0.6 * far) continue;
        const off = (l: typeof a) => Math.abs(nearestOnPath(l.path, c.c.x, c.c.z).d - l.half - r);
        if (off(a) < 0.01 && off(b) < 0.01) return void out.push(c);
      }
  });
  return out;
}
const TAU = 2 * Math.PI;
const turn = (h: number): number => ((h % TAU) + TAU) % TAU;
/** A path's pieces within a corner's reach of its start. */
function near(path: Path): Stretch["curve"][] {
  let l = 0;
  const own = path.filter((p) => (l += p.l) - p.l < 45);
  return curvesOf(own);
}

/** The same path with pieces that go on exactly as the one before made one with it. */
export function plain(path: Path): Path {
  const out: { x: number; z: number; h: number; k: number; l: number }[] = [];
  for (const p of path) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.k - p.k) < 1e-9 && Math.abs(p.k * (q.l + p.l)) < 3 && Math.abs(turnOf(q.h + q.k * q.l - p.h)) < 1e-7) q.l += p.l;
    else out.push({ ...p });
  }
  return out;
}

/** The main road along a tile's edge, from its first corner. */
export function edgeLine(p: TilePlan, alongZ: boolean, i: number, j: number): Path {
  const a = cornerOfTile(p, i, j);
  return [{ ...a, h: alongZ ? Math.PI / 2 : 0, k: 0, l: TILE }];
}

/** A home, and what its place needs of it beyond its specification. */
export interface TileHome extends Home {
  /** The garage door's panel. */
  garage: { u: number; len: number };
  drive: DriveLine;
}

export interface Tile {
  i: number;
  j: number;
  graph: StreetGraph;
  streets: ReturnType<StreetGraph["streets"]>;
  /** Its own streets, and the corners where they meet each other and the main roads. */
  stretches: Stretch[];
  corners: Corner[];
  homes: TileHome[];
  /** Buildings other than homes, each with its land, its lot and its ways in. */
  sites: Site[];
  /** Its schools' playing fields. */
  fields: readonly BallField[];
  /** What is paved in it and round it. */
  net: RoadNet;
  /** What covers its ground (tileGround.ts); without fields and creeks: none. */
  ground: Uint8Array | null;
  trees: TreeSpec[];
  poles: PoleSpec[];
  cars: VehicleSpec[];
}

/** Homes in one tile are numbered from here on: its own thousand. */
export const homeId = (p: TilePlan, i: number, j: number): number => (i + j * p.nx) * 1000;
/** A home's own stream: what it is made of. */
export const homeRng = (p: TilePlan, id: number): (() => number) => homeStream(p.number, id);

const garageOf = (b: HouseSpec): TileHome["garage"] => {
  const len = b.width / columns(b.width);
  return { u: (len - b.width) / 2, len };
};
/** Its garage's door with a drive's margins, and its front door (m from the front's middle). */
export const doorsOf = (b: HouseSpec, rng: () => number): { garage: { u: number; half: number }; door: number } => {
  const { u, len } = garageOf(b);
  return { garage: { u, half: garageDoorWidth(len) / 2 + STREETS.driveMargin }, door: frontDoorX(b, rng) };
};
/** Its drive, from the whole garage door, and its walk: before 1950 to the street, since then to the drive. */
function frontOf(p: TilePlan, b: HouseSpec, age: Age): Front {
  const { garage, door } = doorsOf(b, homeRng(p, b.id));
  return { ...garage, door, straight: age === 0 };
}
function withDrive(p: TilePlan, h: Home, age: Age): TileHome {
  const b = h.spec;
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const { u, half, door, straight } = frontOf(p, b, age);
  return { ...h, garage: garageOf(b), drive: { x: b.x + u * c - (b.depth / 2) * s, z: b.z - u * s - (b.depth / 2) * c, dx: -s, dz: -c, half, walk: { off: u - door, straight } } };
}

/** A tile's streets and main roads, before anything stands along them. */
export function roomOf(p: TilePlan, i: number, j: number) {
  const graph = tileStreets(p, i, j);
  const streets = graph.streets().map((s) => ({ ...s, path: plain(s.path) }));
  // Downtown's streets are as wide as a small town's main street, piece by piece from crossing to crossing.
  const wide = p.downtown?.in(i, j) ? p.downtown.at : null;
  const clsOf = (e: Edge): RoadClassId => e.cls ?? (wide?.(pathAt(e.path, e.len / 2)) ? "main" : "local");
  const pieces: { path: Path; cls: RoadClassId }[] = wide ? graph.edges.map((e) => ({ path: plain(e.path), cls: clsOf(e) })) : streets.map((s) => ({ path: s.path, cls: s.cls ?? "local" }));
  const { x, z } = cornerOfTile(p, i, j);
  const circles = graph.nodes.filter((n) => n.circle).map((n) => ({ x: n.x, z: n.z, h: pathStart(outOf(n.edges[0]!, n)).h + Math.PI, edge: n.edges[0]!, node: n }));
  // The main roads round it.
  // (Each with the side this tile lies on.)
  const edges = ([[true, i, j, -1], [true, i + 1, j, 1], [false, i, j, 1], [false, i, j + 1, -1]] as const).flatMap(([alongZ, a, b, inward]) => {
    const cls = p.roadAt(alongZ, a, b);
    return cls ? [{ cls, path: edgeLine(p, alongZ, a, b), inward }] : [];
  });
  const ways = p.paving?.(i, j) ?? [];
  const crossings = p.whole ? mainCrossings(p, i, j) : [];
  const stretches: Stretch[] = [
    ...pieces.flatMap((s) => curvesOf(s.path).map((curve): Stretch => ({ curve, cls: s.cls }))),
    ...circles.map((c): Stretch => ({ curve: { kind: "line", a: { x: c.x, z: c.z }, b: { x: c.x, z: c.z } }, cls: "local", half: ROADS.circle })),
  ];
  const corners = graph.nodes.flatMap((n) => {
    if (n.circle) return circleCorners(n, outOf(n.edges[0]!, n), clsOf(n.edges[0]!));
    const legs: Leg[] = waysOut(n).map((path, k) => ({ path, cls: clsOf(n.edges[k]!) }));
    const tight = legs.some((l) => l.cls === "main");
    if (n.road)
      for (const e of edges) {
        const at = nearestOnPath(e.path, n.x, n.z);
        if (at.d < 0.05) for (const h of [at.h, at.h + Math.PI]) legs.push({ path: [{ x: at.x, z: at.z, h, k: 0, l: 60 }], cls: e.cls });
      }
    // (Trucks turn into streets with works.)
    return cornersAt(n, legs, tight ? DOWNTOWN.corner : n.edges.some((e) => e.cls) ? TOWN_ROADS.corner : STREETS.cornerRadius);
  });
  // Homes keep off the main roads' strips, not only their curbs: those round the tile, and where the next ones begin.
  const keep: Paved[] = [...pieces.map((s) => ({ path: s.path, half: ROAD_CLASSES[s.cls].half })), ...[...edges, ...crossings.flatMap((c) => c.legs)].map((e) => ({ path: e.path, half: TOWN_ROADS.strip[e.cls] / 2 - TOWN_LOTS.behindStrip }))];
  // (The rounded corners where main roads cross: a disc from where the two curbs would meet out to the arc.)
  const rounded = crossings.flatMap((c) => c.corners).map((c) => {
    const out = c.r / Math.max(0.3, Math.cos(c.sweep));
    return { x: c.c.x + c.mid.x * out, z: c.c.z + c.mid.z * out, r: out - c.r };
  });
  const curbs = new CurbIndex(x, z, TILE, keep, [...circles.map((c) => ({ x: c.x, z: c.z, r: ROADS.circle })), ...rounded]);
  return { x, z, graph, streets, circles, edges, ways, crossings, stretches, corners, curbs };
}
export type Room = ReturnType<typeof roomOf>;

/** Everything in tile (i, j). */
export function layTile(p: TilePlan, i: number, j: number): Tile {
  const { graph, streets, circles, edges, ways, crossings, stretches, corners, curbs } = roomOf(p, i, j);
  // Buildings with lots of their own come first: homes keep off them.
  const planned = p.sitesOf?.(i, j) ?? [];
  // (Copies: the plan stays as it is, whichever tile is laid first.)
  const blocks = withBeside(planned.flatMap((s) => s.blocks));
  let taken = 0;
  const sites = planned.map((s) => ({ ...s, blocks: blocks.slice(taken, (taken += s.blocks.length)) }));
  const fields = p.fieldsOf?.(i, j) ?? [];
  const age = p.ageAt(i, j);
  // Before 1950 homes face the main roads too.
  const faced: HomeStreet[] =
    age !== 0 ? [] : edges.map((e) => ({ path: e.path, len: TILE, meets: graph.nodes.filter((n) => n.road && nearestOnPath(e.path, n.x, n.z).d < 0.05).map(() => 0), main: { side: e.inward, setback: TOWN_ROADS.strip[e.cls] / 2 + TOWN_LOTS.front, half: ROAD_CLASSES[e.cls].half } }));
  /** Its neighborhoods' (those with works come after them). */
  const lived = streets.filter((s) => !s.cls);
  const homes = age === null ? [] : homesOf([...lived, ...faced], circles, curbs, age, draws(p.number, FOR.lots, i, j), homeId(p, i, j), (b) => frontOf(p, b, age), p.ground, sites).map((h) => withDrive(p, h, age));
  const net = roadNet([...stretches, ...edges.flatMap((e) => curvesOf(e.path).map((curve): Stretch => ({ curve, cls: e.cls }))), ...ways.flatMap((w) => curvesOf(w.path).map((curve): Stretch => ({ curve, cls: w.cls }))), ...crossings.flatMap((c) => c.stretches)], [...corners, ...crossings.flatMap((c) => c.corners)], [...homes.map((h) => h.drive), ...sites.flatMap((s) => s.ways)], [...sites.flatMap((s) => s.pads), ...fields.flatMap((o) => o.pads)]);
  const walls: Walls = new Places(30);
  for (const h of homes) walls.add(h);
  for (const s of sites) for (const b of [...s.blocks, ...(s.house ? [s.house] : [])]) for (const q of inPieces(b)) walls.add({ x: q.x, z: q.z, spec: q });
  const ground = p.land ? layGround(p.land, p, i, j, { homes: [...homes.map((h) => h.spec), ...sites.flatMap((s) => s.house ?? [])], sites, fields, net }) : null;
  const trees = treesOf(p, i, j, lived, homes, sites, fields, walls, net, ground);
  const cars = carsOf(p, i, j, lived, homes, net);
  const parked = sites.flatMap((s, k) => lotVehicles(mix(p.number, FOR.cars, i, j, k + 1), s));
  return { i, j, graph, streets, stretches, corners, homes, sites, fields, net, ground, trees, poles: polesIn(p, i, j, streets, walls, trees, net), cars: [...cars, ...parked].map((c, id) => ({ ...c, id })) };
}

function circleCorners(c: Point, out: Path, cls: RoadClassId): Corner[] {
  const disc: Stretch = { curve: { kind: "line", a: { x: c.x, z: c.z }, b: { x: c.x, z: c.z } }, cls: "local", half: ROADS.circle };
  const found: Corner[] = [];
  for (const side of [1, -1]) {
    const q = pathAt(out, 20);
    const toward = { x: q.x - 13 * side * Math.sin(q.h), z: q.z + 13 * side * Math.cos(q.h) };
    for (const curve of near(out)) {
      const k = cornerOf(disc, { curve, cls }, ROADS.circleCorner, toward);
      if (k && Math.hypot(k.c.x - toward.x, k.c.z - toward.z) < 12 && Math.abs(nearestOnPath(out, k.c.x, k.c.z).d - ROAD_CLASSES[cls].half - ROADS.circleCorner) < 0.01) {
        found.push(k);
        break;
      }
    }
  }
  return found;
}

/** The walls in a tile by place: homes, and typed buildings in pieces no wider than a large home. */
type Outline = Pick<HouseSpec, "x" | "z" | "yaw" | "width" | "depth">;
type Walls = Places<Point & { spec: Outline }>;
const PIECE = 20;
function inPieces(b: Outline): Outline[] {
  const [n, m] = [Math.ceil(b.width / PIECE), Math.ceil(b.depth / PIECE)];
  const [width, depth] = [b.width / n, b.depth / m];
  return Array.from({ length: n * m }, (_, k) => {
    const { x, z } = blockToWorld(b, ((k % n) + 0.5) * width - b.width / 2, 0, (Math.floor(k / n) + 0.5) * depth - b.depth / 2);
    return { x, z, yaw: b.yaw, width, depth };
  });
}

/** Distance from a point to a home's walls (m, 0 inside). */
export function wallDistance(b: Pick<HouseSpec, "x" | "z" | "yaw" | "width" | "depth">, x: number, z: number): number {
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const [dx, dz] = [x - b.x, z - b.z];
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.width / 2), Math.max(0, Math.abs(dx * s + dz * c) - b.depth / 2));
}

function treesOf(p: TilePlan, i: number, j: number, streets: Tile["streets"], homes: readonly TileHome[], sites: readonly Site[], fields: readonly BallField[], walls: Walls, net: RoadNet, ground: Uint8Array | null): TreeSpec[] {
  const r = draws(p.number, FOR.trees, i, j);
  const row = TOWN_ROADS.strip.local / 2 + TREES.streetSetback;
  const places: Point[] = [];
  for (const s of streets)
    for (const side of [1, -1]) {
      const from = r.in(12, 12 + TREES.streetSpacing);
      if (!r.is(TREES.streetShare)) continue;
      for (let d = from; d < s.len - 12; d += TREES.streetSpacing) {
        const q = pathAt(s.path, d);
        places.push({ x: q.x - side * row * Math.sin(q.h), z: q.z + side * row * Math.cos(q.h) });
      }
    }
  const seed = mix(p.number, FOR.trees, i, j, 1);
  const out: TreeSpec[] = [];
  const stand = new Places<TreeSpec>(12);
  for (const t of [...rowTrees(seed, places), ...lotTrees(seed, homes.map((h) => h.spec), [], false), ...rowTrees(mix(p.number, FOR.trees, i, j, 2), sites.flatMap((s) => s.trees)), ...openTrees(mix(p.number, FOR.trees, i, j, 3), (ground && p.countryOf?.(i, j, ground)) ?? [])]) {
    if (roadWithin(net, t.x, t.z, t.dbh / 2 + TREES.partClear)) continue;
    const half = t.crownWidth / 2;
    if (fields.some((o) => t.x > o.x0 - half && t.x < o.x1 + half && t.z > o.z0 - half && t.z < o.z1 + half)) continue;
    const plate = rootPlate(t) + TREES.wallClear;
    if (!walls.every(t.x, t.z, 16 + plate, (h) => wallDistance(h.spec, t.x, t.z) >= plate)) continue;
    if (!stand.every(t.x, t.z, 12, (o) => Math.hypot(o.x - t.x, o.z - t.z) >= (TREES.crownSpacing * Math.max(o.crownWidth, t.crownWidth)) / 2)) continue;
    t.id = out.length;
    out.push(t);
    stand.add(t);
  }
  return out;
}

/** Whether a pole may stand here: off all pavement, walls and trunks. */
export const poleFree = (net: RoadNet, walls: Walls, trunks: Places<TreeSpec>) => (q: Point): boolean =>
  !roadWithin(net, q.x, q.z, POLES.paveClear) &&
  walls.every(q.x, q.z, 12 + POLES.wallClear, (h) => wallDistance(h.spec, q.x, q.z) > POLES.wallClear) &&
  trunks.every(q.x, q.z, 3, (t) => Math.hypot(t.x - q.x, t.z - q.z) > t.dbh / 2 + POLES.trunkClear);

/** The main roads that meet at each corner of a tile: the first few meters of those that lead away from it, and the corners between them all. So
 *  every tile at a crossing has the whole of it. */
function mainCrossings(p: TilePlan, i: number, j: number): { legs: Leg[]; stretches: Stretch[]; corners: Corner[] }[] {
  return ([[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]] as const).map(([a, b]) => {
    const c = cornerOfTile(p, a, b);
    const legs = ([[true, a, b - 1, -Math.PI / 2], [true, a, b, Math.PI / 2], [false, a - 1, b, Math.PI], [false, a, b, 0]] as const).flatMap(([alongZ, x, z, h]): Leg[] => {
      const cls = p.roadAt(alongZ, x, z);
      return cls ? [{ cls, path: [{ ...c, h, k: 0, l: 40 }] }] : [];
    });
    return { legs, stretches: legs.flatMap((l) => curvesOf(l.path).map((curve): Stretch => ({ curve, cls: l.cls }))), corners: legs.length > 1 ? cornersAt(c, legs, legs.some((l) => l.cls === "main") || p.downtown?.at(c) ? STREETS.cornerRadius : TOWN_ROADS.corner) : [] };
  });
}

/** Whether a line of poles runs along the main road on a tile's west (`alongZ`) or north edge: beside built-up land, and along every arterial. */
const mainLine = (p: TilePlan, alongZ: boolean, i: number, j: number): boolean => {
  const cls = p.roadAt(alongZ, i, j);
  return cls !== null && (cls === "arterial" || p.ageAt(i, j) !== null || (alongZ ? p.ageAt(i - 1, j) : p.ageAt(i, j - 1)) !== null);
};
/**
 * The lines along a tile's own two main roads, west and north, on the side toward the tile. Each begins behind the crossing it starts at; where
 * the next tile's goes on, it ends just before that one's first pole, across the crossing: two poles side by side, each held by its guy.
 */
function mainPoles(p: TilePlan, i: number, j: number, free: (q: Point) => boolean, id0: number, line0: number): PoleSpec[] {
  const at = cornerOfTile(p, i, j);
  const out: PoleSpec[] = [];
  let line = line0;
  for (const alongZ of [true, false]) {
    if (!mainLine(p, alongZ, i, j)) continue;
    const next = alongZ ? ([i, j + 1] as const) : ([i + 1, j] as const);
    /** From a crossing's middle to the first pole behind it. */
    const back = (a: number, b: number) => {
      const cross = ([[!alongZ, a, b], [!alongZ, alongZ ? a - 1 : a, alongZ ? b : b - 1]] as const).map(([z, x, y]) => p.roadAt(z, x, y));
      return Math.max(0, ...cross.map((c) => (c ? ROAD_CLASSES[c].half + TOWN_ROADS.corner + TOWN_ROADS.poleOff : 0)));
    };
    const from = back(i, j);
    const to = TILE + (mainLine(p, alongZ, ...next) ? back(...next) - TOWN_ROADS.polePair : -back(...next));
    const off = ROAD_CLASSES[p.roadAt(alongZ, i, j)!].half + TOWN_ROADS.poleBehind;
    const r = draws(p.number, FOR.poles, -1 - Number(alongZ), i, j);
    const row = polesAlong(r, (s) => (alongZ ? { x: at.x + off, z: at.z + from + s } : { x: at.x + from + s, z: at.z + off }), to - from, free, id0 + out.length, line);
    out.push(...row);
    if (row.length) line = row[row.length - 1]!.line + 1;
  }
  return out;
}

/** Lines along every other longer street, underground (none) since the 1970s, and in a whole town along the main roads. */
function polesIn(p: TilePlan, i: number, j: number, streets: Tile["streets"], walls: Walls, trees: readonly TreeSpec[], net: RoadNet): PoleSpec[] {
  const r = draws(p.number, FOR.poles, i, j);
  const trunks = new Places<TreeSpec>(12);
  for (const t of trees) trunks.add(t);
  // (Downtown's lines lie underground.)
  const off = poleFree(net, walls, trunks);
  const free = (q: Point) => off(q) && !p.downtown?.at(q);
  const out: PoleSpec[] = [];
  let line = 0;
  for (const s of (p.ageAt(i, j) ?? 0) < TOWN_ROADS.buried ? streets : []) {
    if (s.len < TOWN_ROADS.lineLeast || !r.is(1 / POLES.everyStreet)) continue;
    const off = (r.is(0.5) ? 1 : -1) * (s.cls ? ROAD_CLASSES[s.cls].half + TOWN_ROADS.poleBehind : POLES.fromMiddle);
    const [a, b] = s.ends.map((n) => (n.circle ? ROADS.circle + 6 : 9)) as [number, number];
    const row = polesAlong(
      r,
      (d) => {
        const q = pathAt(s.path, a + d);
        return { x: q.x - off * Math.sin(q.h), z: q.z + off * Math.cos(q.h) };
      },
      s.len - a - b,
      free,
      out.length,
      line,
    );
    out.push(...row);
    if (row.length) line = row[row.length - 1]!.line + 1;
  }
  if (!p.whole) return out;
  // (Clear of the lines along its streets, and of the land highways keep: a line ends on one side of it and goes on on the other.)
  const clear = (q: Point) => free(q) && (p.ground?.clear?.(q.x, q.z) ?? 1) > 0 && out.every((o) => Math.hypot(o.x - q.x, o.z - q.z) > 8);
  return [...out, ...mainPoles(p, i, j, clear, out.length, line)];
}

function carsOf(p: TilePlan, i: number, j: number, streets: Tile["streets"], homes: readonly TileHome[], net: RoadNet): VehicleSpec[] {
  const curb = (k: number, ds: number, in_: number) => {
    const h = homes[k]!;
    // (None round a turning circle, none on a main road.)
    if (!h.side || h.street >= streets.length) return null;
    const q = pathAt(streets[h.street]!.path, h.s + ds);
    const off = h.side * (STREETS.half - in_);
    // (Cars stand on the right-hand side, nose the way they go.)
    return { x: q.x - off * Math.sin(q.h), z: q.z + off * Math.cos(q.h), heading: q.h + (h.side > 0 ? 0 : Math.PI) };
  };
  return roadVehicles(mix(p.number, FOR.cars, i, j), homes.map((h) => ({ ...h.spec, panels: [{ isGarage: true, ...h.garage }] })), net, curb);
}
