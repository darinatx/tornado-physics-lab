/**
 * A generated town as the sim and the picture use it (Spec 24, Slice C): its plan, its tiles in the world's coordinates, one lookup for all its
 * roads, and its ground cover. A pure function of the town's type and number: every thread makes its own, and no layout is ever sent.
 */
import { COVER_OF_GROUND, GROUND_N } from "../../config/groundKinds";
import type { CoverKind } from "../../config/terrain";
import { TILE, TOWN_TILES, TOWN_TYPES, USE } from "../../config/towns";
import type { BlockSpec } from "../../core/blocks/types";
import type { HouseSpec } from "../../core/damage/types";
import type { PoleSpec } from "../../core/poles/load";
import type { RoadMap } from "../../core/terrain/paving";
import type { RoadNet } from "../../core/terrain/roads";
import type { GroundCover, Land } from "../../core/terrain/roughness";
import type { TreeSpec } from "../../core/trees/tree";
import type { VehicleSpec } from "../vehicles";
import { example } from "./example";
import { startBefore } from "./start";
import { originOf, partsOf, townOf } from "./townId";
import type { GeneratedId, TownPlace } from "./townId";
import { planTown } from "./plan";
import type { TownPlan } from "./plan";
import { homeStream } from "./home";
import { TownNames } from "./names";
import { layTile } from "./tile";
import type { TilePlan } from "./tile";
import { kindOf, POINT } from "./tileGround";
import { townTiles } from "./townTiles";

/** One tile of the town, in the world's coordinates. Trees, poles and cars are numbered within the tile, homes in the whole town. */
export interface TownTile {
  i: number;
  j: number;
  homes: HouseSpec[];
  /** Typed buildings (Spec 22). */
  blocks: BlockSpec[];
  trees: TreeSpec[];
  poles: PoleSpec[];
  cars: VehicleSpec[];
  /** What covers its ground, a byte a point (tileGround.ts); an example's: none. */
  ground: Uint8Array | null;
  /** Its roads, in the plan's coordinates: they lie (dx, dz) from the world's. */
  net: RoadNet;
}

/** Where the town's own coordinates begin, in the plan's: the tile corner nearest to its middle; in a metro, until its path is set for it (slice G), the one with the most homes within reach. */
function openingPlace(p: TownPlan): { x: number; z: number } {
  const main = p.centers.find((c) => c.main) ?? p.centers[0]!;
  if (!TOWN_TYPES[p.type].opensInside) return { x: Math.round((main.x - p.x0) / TILE) * TILE + p.x0, z: Math.round((main.z - p.z0) / TILE) * TILE + p.z0 };
  const N = p.n / p.q;
  // Homes' share of each tile, and its sums from the first corner on.
  const sum = new Float64Array((N + 1) ** 2);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      let own = 0;
      for (let k = 0; k < p.q * p.q; k++) if (p.use[(j * p.q + Math.floor(k / p.q)) * p.n + i * p.q + (k % p.q)] === USE.homes) own++;
      sum[(j + 1) * (N + 1) + i + 1] = own / (p.q * p.q) + sum[j * (N + 1) + i + 1]! + sum[(j + 1) * (N + 1) + i]! - sum[j * (N + 1) + i]!;
    }
  const R = 4;
  let best = { v: -Infinity, x: main.x, z: main.z };
  for (let j = R; j <= N - R; j++)
    for (let i = R; i <= N - R; i++) {
      const at = (a: number, b: number) => sum[b * (N + 1) + a]!;
      const share = (at(i + R, j + R) - at(i - R, j + R) - at(i + R, j - R) + at(i - R, j - R)) / (4 * R * R);
      const [x, z] = [p.x0 + i * TILE, p.z0 + j * TILE];
      const v = share - Math.hypot(x - main.x, z - main.z) / 60_000;
      if (v > best.v) best = { v, x, z };
    }
  return best;
}

export class WholeTown implements RoadMap, Land {
  /** A piece of country with sites to look at, no town. */
  readonly example: boolean;
  readonly plan: TownPlan;
  readonly tiles: TilePlan;
  /** Tiles to a side. */
  readonly n: number;
  /** The world's origin in the plan's coordinates. */
  readonly dx: number;
  readonly dz: number;
  readonly top: number;
  /** The first tile's corner in the world. */
  readonly x0: number;
  readonly z0: number;
  /** Its ground: what each tile's map says (Spec 24, Where town meets country), roads over it. */
  readonly cover: GroundCover;
  /** Which of the plan's pieces are built up (1), row by row: what is known of the ground before its tiles are. */
  readonly builtUp: Uint8Array;
  private readonly laid = new Map<number, TownTile>();
  private named: TownNames | null = null;

  /** Its coordinates' beginning in the plan's, wherever the world's origin lies. */
  private readonly first: { x: number; z: number };

  /** `same`: this town with its origin elsewhere, whose plan and names it takes over. */
  constructor(readonly id: GeneratedId, same: WholeTown | null = null) {
    const { type, number } = partsOf(id);
    const made = !same && number === 0 && (type === "small" || type === "rural") ? example(type === "rural") : null;
    this.example = same ? same.example : made !== null;
    this.plan = same?.plan ?? made?.plan ?? planTown(type, number);
    this.tiles = same?.tiles ?? made?.tiles ?? townTiles(this.plan);
    this.named = same?.named ?? null;
    this.top = TOWN_TYPES[type].tallest;
    this.n = this.plan.n / this.plan.q;
    this.first = same?.first ?? made?.at ?? openingPlace(this.plan);
    const o = originOf(id);
    [this.dx, this.dz] = [this.first.x + o.x, this.first.z + o.z];
    [this.x0, this.z0] = [this.plan.x0 - this.dx, this.plan.z0 - this.dz];
    const { n, c, use } = this.plan;
    const size = n * c;
    this.builtUp = Uint8Array.from(use, (u, k) => (u === USE.none && !this.tiles.farmland?.has(k) ? 0 : 1));
    this.cover = {
      base: "farmland",
      rects: [],
      laid: true,
      land: this,
      bounds: { x0: this.x0, z0: this.z0, x1: this.x0 + size, z1: this.z0 + size },
      paving: this,
    };
  }

  /** What it and its roads are called: made when first asked for. */
  get names(): TownNames {
    return (this.named ??= new TownNames(this.plan, this.tiles));
  }
  /** Its name and how many live there; null: it is no town. */
  get place(): TownPlace | null {
    return this.example ? null : { town: this.names.town, people: this.names.people };
  }
  /** Its middle, in the world's coordinates. */
  get middle(): { x: number; z: number } {
    const c = this.plan.centers.find((o) => o.main) ?? this.plan.centers[0]!;
    return { x: c.x - this.dx, z: c.z - this.dz };
  }

  /**
   * Where a tornado begins that goes this way (a unit vector) and lives for a path of `half` twice over (m), in the world's coordinates; null: its path's middle
   * lies in the world's. Through the town's middle, and if half the path is less than from there to the outline, from just outside that.
   */
  startOf(d: { x: number; z: number }, half: number): { x: number; z: number } | null {
    if (this.example || TOWN_TYPES[this.plan.type].opensInside) return null;
    const { plan: p, x0, z0 } = this;
    return startBefore({ n: p.n, c: p.c, x0, z0, cells: p.cells }, this.middle, d, half);
  }

  /** A tile's number, or −1 past the plan's edge. */
  key(i: number, j: number): number {
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i;
  }
  /** The tile a place is in. */
  at(x: number, z: number): { i: number; j: number } {
    return { i: Math.floor((x - this.x0) / TILE), j: Math.floor((z - this.z0) / TILE) };
  }
  /** …and its number. */
  keyAt(x: number, z: number): number {
    return this.key(Math.floor((x - this.x0) / TILE), Math.floor((z - this.z0) / TILE));
  }
  /** Whether homes or streets of a neighborhood are in it. */
  built(i: number, j: number): boolean {
    return this.tiles.ageAt(i, j) !== null;
  }

  /** Is this tile laid out and kept? */
  has(key: number): boolean {
    return this.laid.has(key);
  }

  /** What stands in tile (i, j). The last ones asked for are kept. */
  tile(i: number, j: number): TownTile {
    // (Nearly always the one asked for last: whoever asks for the ground under something asks again beside it.)
    if (this.latest?.i === i && this.latest.j === j) return this.latest;
    return (this.latest = this.find(i, j));
  }
  private latest: TownTile | null = null;
  private find(i: number, j: number): TownTile {
    const key = this.key(i, j);
    const had = this.laid.get(key);
    if (had) {
      // (The one used longest ago goes first.)
      this.laid.delete(key);
      this.laid.set(key, had);
      return had;
    }
    const t = layTile(this.tiles, i, j);
    const { dx, dz } = this;
    const move = <T extends { x: number; z: number }>(o: T): T => ({ ...o, x: o.x - dx, z: o.z - dz });
    const tile: TownTile = {
      i,
      j,
      homes: [...t.homes.map((h) => h.spec), ...t.sites.flatMap((s) => s.house ?? [])].map(move),
      blocks: t.sites.flatMap((s) => s.blocks).map(move),
      trees: t.trees.map(move),
      poles: t.poles.map((p) => (p.stay ? { ...move(p), stay: { ...p.stay, x: p.stay.x - dx, z: p.stay.z - dz } } : move(p))),
      cars: t.cars.map(move),
      ground: t.ground,
      net: t.net,
    };
    this.give(key, tile);
    return tile;
  }

  /** Keep a tile that was laid out here or by another thread. */
  give(key: number, tile: TownTile): void {
    this.laid.set(key, tile);
    if (this.laid.size > TOWN_TILES.keep) this.laid.delete(this.laid.keys().next().value!);
  }

  /** The stream a home is made from. */
  rngOf(id: number): () => number {
    return homeStream(this.plan.number, id);
  }

  /** What covers the ground at a place, but for its roads; farmland past the plan's edge. */
  kindAt(x: number, z: number): CoverKind {
    const { i, j } = this.at(x, z);
    if (this.key(i, j) < 0) return "farmland";
    const { ground } = this.tile(i, j);
    const [u, v] = [x - this.x0, z - this.z0];
    // (An example has no fields: lawn where something stands.)
    if (!ground) return this.builtUp[Math.floor(v / this.plan.c) * this.plan.n + Math.floor(u / this.plan.c)] ? "lawn" : "farmland";
    return COVER_OF_GROUND[kindOf(ground[Math.min(GROUND_N - 1, Math.floor((v - j * TILE) / POINT)) * GROUND_N + Math.min(GROUND_N - 1, Math.floor((u - i * TILE) / POINT))]!)]!;
  }

  /** The roads round a place in the world: ask them at (x + dx, z + dz). */
  netAt(x: number, z: number): RoadNet | null {
    const { i, j } = this.at(x, z);
    return this.key(i, j) < 0 ? null : this.tile(i, j).net;
  }
}

let last: WholeTown | null = null;
/** The town of this name. (The last one is kept.) */
export function wholeTown(id: GeneratedId): WholeTown {
  return last?.id === id ? last : (last = new WholeTown(id, last && townOf(last.id) === townOf(id) ? last : null));
}
