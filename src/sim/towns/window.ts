/**
 * The roughness of a generated town round the storm (Spec 24, The map that moves; Spec 17): a window of whole tiles that reaches everything the
 * storm's wind can damage and the fetch upwind of it, and moves with the storm. What stands in a tile comes from its layout, whether it has joined
 * the world or not, so that nothing changes when it does; what the storm did to it is laid over that.
 */
import { COVER_OF_GROUND, GROUND_N } from "../../config/groundKinds";
import { TERRAIN } from "../../config/terrain";
import { TILE, TOWN_TILES } from "../../config/towns";
import { macdonaldZ0, RoughnessBuilder } from "../../core/terrain/roughness";
import type { GroundCover, Obstacle, RoughnessField } from "../../core/terrain/roughness";
import { roadShare } from "../../core/terrain/roads";
import type { TornadoState } from "../../core/wind/types";
import type { GroundTrack } from "../groundTrack";
import { FIRST_BLOCK } from "../changes";
import { blockAsBuilt, blockObstacles, obstacleOf, TrackOnGround, treeObstacle } from "../terrain";
import type { World } from "../world";
import { reachOf } from "./coming";
import { isUntouched } from "./home";
import type { WholeTown } from "./whole";

/** What a tile as laid out adds to the nodes from (i, j) on, counted from the world's origin in cells. */
export interface TileSums {
  i: number;
  j: number;
  nx: number;
  nz: number;
  foot: Float64Array;
  front: Float64Array;
  hFoot: Float64Array;
  rubble: Float64Array;
  /** The paved share of each node's cell that is this tile's. */
  share: Float32Array;
  /** What its ground adds to the mean ln z₀ of each node's cell, over farmland's. */
  ground: Float32Array;
  /** ln z₀ of the tile as a whole. */
  ln: number;
}

/** Tiles from (i0, j0) to (i1, j1), both counted in. */
interface TileBox {
  i0: number;
  j0: number;
  i1: number;
  j1: number;
}

const { cell } = TERRAIN;
const FARMLAND = Math.log(TERRAIN.z0Cover.farmland);
/** ln z₀ of each kind of ground, over farmland's, by the low bits of its byte. */
const OVER = Float64Array.from({ length: 8 }, (_, k) => (COVER_OF_GROUND[k] ? Math.log(TERRAIN.z0Cover[COVER_OF_GROUND[k]]) - FARMLAND : 0));

/** The mean over each node's cell, by area, of a tile's ground whose first corner lies `x`, `z` m from the first node; and over the tile. */
function groundMeans(ground: Uint8Array | null, x: number, z: number, nx: number, nz: number, out: Float32Array): number {
  if (!ground) return 0;
  const point = TILE / GROUND_N;
  /** The node each point is in along one axis, and how much of the point is in that cell and in the next. */
  const along = (from: number) =>
    Array.from({ length: GROUND_N }, (_, a) => {
      const [p, q] = [(from + a * point) / cell + 0.5, (from + (a + 1) * point) / cell + 0.5];
      const i = Math.floor(p);
      return { i, own: Math.min(q, i + 1) - p, next: Math.max(0, q - i - 1) };
    });
  const [cols, rows] = [along(x), along(z)];
  let sum = 0;
  const row = new Float64Array(nx + 1);
  const all = new Float64Array(nx * (nz + 1));
  for (let b = 0; b < GROUND_N; b++) {
    row.fill(0);
    for (let a = 0, k = b * GROUND_N; a < GROUND_N; a++, k++) {
      const v = OVER[ground[k]! & 7]!;
      const c = cols[a]!;
      row[c.i]! += v * c.own;
      row[c.i + 1]! += v * c.next;
      sum += v;
    }
    const { i: j, own, next } = rows[b]!;
    for (let i = 0; i < nx; i++) {
      all[j * nx + i]! += row[i]! * own;
      all[(j + 1) * nx + i]! += row[i]! * next;
    }
  }
  for (let k = 0; k < out.length; k++) out[k] = all[k]!;
  return sum / GROUND_N ** 2;
}

function swap(b: RoughnessBuilder, from: Obstacle, to: Obstacle): void {
  b.apply(from, -1);
  b.apply(to, 1);
}

/** One place of the window: its tiles, and the field over them. */
interface Pane {
  box: TileBox;
  builder: RoughnessBuilder;
  ground: TrackOnGround;
  /** What is left to do of its field (null: nothing). */
  work: Generator<void> | null;
  /** Something changed since its field was begun. */
  stale: boolean;
}

const holds = (w: TileBox, b: TileBox): boolean => b.i0 >= w.i0 && b.j0 >= w.j0 && b.i1 <= w.i1 && b.j1 <= w.j1;

/** What tile (i, j) adds to the roughness as laid out. */
export function sumsOfTile(town: WholeTown, i: number, j: number): TileSums {
  const x0 = town.x0 + i * TILE;
  const z0 = town.z0 + j * TILE;
  const at = { i: Math.floor(x0 / cell), j: Math.floor(z0 / cell) };
  const nx = Math.ceil((x0 + TILE) / cell) - at.i + 1;
  const nz = Math.ceil((z0 + TILE) / cell) - at.j + 1;
  const field = () => new Float64Array(nx * nz);
  const s: TileSums = { ...at, nx, nz, foot: field(), front: field(), hFoot: field(), rubble: field(), share: new Float32Array(nx * nz), ground: new Float32Array(nx * nz), ln: FARMLAND };
  const t = town.tile(i, j);
  const all = { foot: 0, front: 0, hFoot: 0 };
  const add = (o: Obstacle) => {
    const q = Math.round(o.x / cell) - at.i + (Math.round(o.z / cell) - at.j) * nx;
    s.foot[q]! += o.footprint;
    s.front[q]! += o.frontal;
    s.hFoot[q]! += o.height * o.footprint;
    all.foot += o.footprint;
    all.front += o.frontal;
    all.hFoot += o.height * o.footprint;
  };
  for (const h of t.homes) add(obstacleOf(h));
  for (const b of t.blocks) for (const o of blockAsBuilt(b)) add(o);
  for (const w of t.trees) add(treeObstacle(w));
  // (Its roads are kept in the plan's coordinates.)
  const own = { x0: x0 + town.dx, z0: z0 + town.dz, x1: x0 + town.dx + TILE, z1: z0 + town.dz + TILE };
  s.share = roadShare(t.net, { cell, originX: at.i * cell + town.dx, originZ: at.j * cell + town.dz, nx, nz }, TOWN_TILES.shareStep, own);
  s.ln += groundMeans(t.ground, x0 - at.i * cell, z0 - at.j * cell, nx, nz, s.ground);
  if (all.foot > 0) s.ln = Math.max(s.ln, Math.log(macdonaldZ0(all.foot / TILE ** 2, all.front / TILE ** 2, all.hFoot / all.foot)));
  return s;
}

export class TownWindow {
  private now!: Pane;
  /** The next one, made a part at a time before it is needed. */
  private next: Pane | null = null;
  private readonly sums = new Map<number, TileSums>();
  /** What homes and trees that aren't as laid out any more add now, by their number in the world. */
  private readonly homes = new Map<number, Obstacle>();
  private readonly blocks = new Map<number, Obstacle[]>();
  private readonly trees = new Map<number, { dod: number; o: Obstacle }>();
  readonly cover: GroundCover;

  constructor(
    private readonly town: WholeTown,
    private readonly world: World,
    /** How far beyond the storm's reach it goes (m; tests: farther). */
    private readonly fetch: number = TOWN_TILES.fetch,
  ) {
    // (Who draws the ground asks the tiles for their roads.)
    this.cover = { ...town.cover, paving: undefined, land: undefined };
  }

  get field(): RoughnessField {
    return this.now.builder.field;
  }

  /** What tile (i, j) adds as laid out; null past the plan's edge. */
  private sumsOf(i: number, j: number): TileSums | null {
    const k = this.town.key(i, j);
    if (k < 0) return null;
    const had = this.sums.get(k);
    if (had) return had;
    const s = sumsOfTile(this.town, i, j);
    this.sums.set(k, s);
    return s;
  }

  /** Another thread worked it out. */
  give(k: number, s: TileSums): void {
    if (!this.sums.has(k)) this.sums.set(k, s);
  }
  /** The tiles within `more` m of what the storm can damage, as a rectangle. */
  private boxOf(s: TornadoState, more: number): TileBox {
    const { town } = this;
    const c = reachOf(s);
    const least = (f: (o: { x: number; z: number; r: number }) => number) => Math.min(...c.map(f)) - more;
    const most = (f: (o: { x: number; z: number; r: number }) => number) => Math.max(...c.map(f)) + more;
    const a = town.at(least((o) => o.x - o.r), least((o) => o.z - o.r));
    const b = town.at(most((o) => o.x + o.r), most((o) => o.z + o.r));
    return { i0: a.i, j0: a.j, i1: b.i, j1: b.j };
  }

  /**
   * The storm is here now: go over to the next window if this one no longer reaches far enough. The next is begun `TOWN_TILES.early` m sooner, with
   * all there is to know then, and a part of its field is worked out at each call; when each happens depends on the storm's place alone.
   */
  follow(s: TornadoState, track?: GroundTrack): void {
    const first = !this.now;
    const need = this.boxOf(s, this.fetch);
    if (first || (!this.next && !holds(this.now.box, this.boxOf(s, this.fetch + TOWN_TILES.early)))) this.next = this.pane(this.boxOf(s, this.fetch + TOWN_TILES.spare), track);
    if (this.next?.work?.next().done) this.next.work = null;
    if (!first && holds(this.now.box, need)) return;
    // (It turned another way meanwhile.)
    if (!this.next || !holds(this.next.box, need)) this.next = this.pane(this.boxOf(s, this.fetch + TOWN_TILES.spare), track);
    const { builder, work, stale } = this.next;
    if (work) for (const _ of work) void _;
    if (stale) builder.rebuild();
    // (Each window's versions go on from the last one's.)
    builder.field.version = builder.nextVersion = first ? 1 : this.now.builder.nextVersion;
    builder.nextVersion++;
    this.now = { ...this.next, work: null, stale: false };
    this.next = null;
  }

  /** Work out one more tile that the next window will hold, if there is one to do (or have `ask` do it). */
  prepare(s: TornadoState, ask?: (key: number) => void): boolean {
    const b = this.boxOf(s, this.fetch + TOWN_TILES.spare + TOWN_TILES.prepare);
    for (let j = b.j0; j <= b.j1; j++)
      for (let i = b.i0; i <= b.i1; i++) {
        const k = this.town.key(i, j);
        if (k < 0 || this.sums.has(k)) continue;
        if (ask) ask(k);
        else this.sumsOf(i, j);
        return true;
      }
    return false;
  }

  /** A window of these tiles, with what stands in them now; its field is yet to be worked out. */
  private pane(b: TileBox, track?: GroundTrack): Pane {
    const { town, world } = this;
    const tiles: TileSums[] = [];
    let ln = 0;
    let rim = 0;
    for (let j = b.j0; j <= b.j1; j++)
      for (let i = b.i0; i <= b.i1; i++) {
        const s = this.sumsOf(i, j);
        const edge = i === b.i0 || i === b.i1 || j === b.j0 || j === b.j1;
        if (edge) {
          ln += s?.ln ?? FARMLAND;
          rim++;
        }
        if (s) tiles.push(s);
      }
    const bounds = { x0: town.x0 + b.i0 * TILE, z0: town.z0 + b.j0 * TILE, x1: town.x0 + (b.i1 + 1) * TILE, z1: town.z0 + (b.j1 + 1) * TILE };
    const [oi, oj] = [Math.floor(bounds.x0 / cell), Math.floor(bounds.z0 / cell)];
    const nx = Math.ceil((bounds.x1 - oi * cell) / cell) + 1;
    const nz = Math.ceil((bounds.z1 - oj * cell) / cell) + 1;
    const share = new Float32Array(nx * nz);
    // (Farmland, and what each tile's ground makes of it: two tiles may each have a part of a cell.)
    const ground = new Float32Array(nx * nz).fill(FARMLAND);
    for (const s of tiles)
      for (let j = 0, k = 0; j < s.nz; j++)
        for (let i = 0, q = (s.j - oj + j) * nx + s.i - oi; i < s.nx; i++, k++, q++) {
          if (s.i - oi + i >= nx || s.j - oj + j >= nz) continue;
          share[q]! += s.share[k]!;
          ground[q]! += s.ground[k]!;
        }
    // (Beyond the window the ground goes on as it is along its edge.)
    const builder = new RoughnessBuilder(this.cover, bounds, { outsideLn: ln / rim, ground, share });
    for (const s of tiles) builder.addSums(s.i - oi, s.j - oj, s.nx, s);
    for (const [n, o] of this.homes) swap(builder, this.intact(n), o);
    for (const [n, l] of this.blocks) blockAsBuilt(world.blocks[n - FIRST_BLOCK]!).forEach((o, k) => swap(builder, o, l[k]!));
    for (const [n, { o }] of this.trees) swap(builder, treeObstacle(world.trees!.specs[n]!), o);
    const marks = new TrackOnGround();
    if (track) marks.apply(builder, track);
    // What it has left far behind can be worked out again.
    if (this.sums.size > 2 * tiles.length) {
      const near = new Set(tiles);
      for (const [k, s] of this.sums) if (!near.has(s)) this.sums.delete(k);
    }
    return { box: b, builder, ground: marks, work: builder.rebuilding(), stale: false };
  }

  /** What a home added before anything happened to it. */
  private intact(n: number): Obstacle {
    const { x, z, width, depth, wallHeight, roofRise } = this.world.buildings[n]!;
    return obstacleOf({ x, z, width, depth, wallHeight, roofRise } as Parameters<typeof obstacleOf>[0]);
  }

  /** What has changed since the last update: `touched` homes, trees of tiles the storm hasn't left, and the ground's tracks. Whether the field did. */
  update(track: GroundTrack | undefined, touched: readonly number[]): boolean {
    const { world, now, next } = this;
    let changed = track ? now.ground.apply(now.builder, track) : false;
    if (track && next?.ground.apply(next.builder, track)) next.stale = true;
    const put = (from: Obstacle, to: Obstacle) => {
      swap(now.builder, from, to);
      if (next) {
        swap(next.builder, from, to);
        next.stale = true;
      }
      changed = true;
    };
    if (world.trees) {
      const { specs, states } = world.trees;
      for (const t of world.tiles) {
        if (t.left) continue;
        for (let n = t.trees[0]; n < t.trees[1]; n++) {
          const { dod } = states[n]!;
          const had = this.trees.get(n);
          if (dod === (had?.dod ?? 0)) continue;
          const o = treeObstacle(specs[n]!, states[n]!);
          put(had?.o ?? treeObstacle(specs[n]!), o);
          this.trees.set(n, { dod, o });
        }
      }
    }
    for (const n of touched) {
      if (n >= FIRST_BLOCK) {
        const b = world.blocks[n - FIRST_BLOCK]!;
        const [old, l] = [this.blocks.get(n) ?? blockAsBuilt(b), blockObstacles(b)];
        if (!old.length || (old[0]!.footprint === l[0]!.footprint && old[0]!.frontal === l[0]!.frontal && old[0]!.height === l[0]!.height && old[0]!.rubble === l[0]!.rubble)) continue;
        old.forEach((o, k) => put(o, l[k]!));
        this.blocks.set(n, l);
        continue;
      }
      const b = world.buildings[n]!;
      if (isUntouched(b)) continue;
      const o = obstacleOf(b);
      const old = this.homes.get(n) ?? this.intact(n);
      if (old.footprint === o.footprint && old.frontal === o.frontal && old.height === o.height && old.rubble === o.rubble) continue;
      put(old, o);
      this.homes.set(n, o);
    }
    if (changed) now.builder.rebuild();
    return changed;
  }
}
