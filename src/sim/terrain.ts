/**
 * The town's roughness field (Spec 17): built from the ground cover and the buildings, and
 * updated at fixed sim times as buildings lose height.
 */
import { BLOCK_BARE_FRAME, BLOCK_TYPES } from "../config/blockTypes";
import { riseOf, roofOn, storyOf, wallTop } from "../core/blocks/round";
import { TERRAIN } from "../config/terrain";
import { TREES } from "../config/trees";
import { RoughnessBuilder } from "../core/terrain/roughness";
import type { GroundCover, Obstacle, RoughnessField } from "../core/terrain/roughness";
import type { Building, HouseSpec } from "../core/damage/types";
import { blockToWorld } from "../core/blocks/layout";
import type { BlockBuilding, BlockSpec } from "../core/blocks/types";
import { panelHeight } from "../core/damage/layout";
import { BAY, CELL } from "../core/blocks/types";
import { TRACK_TILE_M } from "./groundTrack";
import { crownPlan, treeFrontal } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";
import type { TreeState } from "../core/trees/load";
import type { GroundTrack, TrackTile } from "./groundTrack";
import { isUntouched } from "./towns/home";
import { FIRST_BLOCK } from "./changes";

/** What a house adds to the roughness as it stands now (Spec 17). A detailed house reads its stand-in. */
export function obstacleOf(bIn: Building | HouseSpec): Obstacle {
  const footprint = bIn.width * bIn.depth;
  const fullH = bIn.wallHeight + bIn.roofRise / 2;
  // Mean projected width of a w × d rectangle over all wind directions: (2/π)(w + d).
  const projW = (2 / Math.PI) * (bIn.width + bIn.depth);
  // A spec (not yet built), or a home nothing has happened to, stands intact.
  if (!("panels" in bIn) || isUntouched(bIn)) return { x: bIn.x, z: bIn.z, footprint, frontal: projW * fullH, height: fullH, rubble: 0 };
  const b = bIn.detail && bIn.standIn ? bIn.standIn : bIn;
  if (b.sweep.failed) return { x: bIn.x, z: bIn.z, footprint: 0, frontal: 0, height: 0, rubble: 0 };
  let wl = 0;
  let wUp = 0;
  // (A two-story home's walls by their own heights, Spec 22.)
  for (const p of b.panels) {
    const l = b.floor ? p.len * panelHeight(b, p) : p.len;
    wl += l;
    if (!p.failed) wUp += l;
  }
  let ra = 0;
  let rUp = 0;
  for (const s of b.sections) {
    ra += s.area;
    if (!s.deck && !b.bays[s.col]!.failed) rUp += s.area;
  }
  const fw = wl > 0 ? wUp / wl : 0;
  const fr = ra > 0 ? rUp / ra : 0;
  const h = fw * b.wallHeight + fr * (b.roofRise / 2);
  const s = Math.min(1, h / fullH);
  if (h < TERRAIN.rubbleHeight) {
    // Down to rubble: a low pile over the whole slab.
    return { x: bIn.x, z: bIn.z, footprint, frontal: projW * TERRAIN.rubbleHeight, height: TERRAIN.rubbleHeight, rubble: footprint };
  }
  return { x: bIn.x, z: bIn.z, footprint: footprint * s, frontal: projW * h, height: h, rubble: footprint * (1 - s) };
}

/** What a typed building adds as it stands (Spec 22): its walls and roof at their height, or a
 *  low pile over its slab once they are down. A framed one keeps its floors and frame; a penthouse adds nothing. */
export function blockObstacle(b: BlockBuilding): Obstacle {
  const T = BLOCK_TYPES[b.type];
  if (T.onRoof) return { x: b.x, z: b.z, footprint: 0, frontal: 0, height: 0, rubble: 0 };
  if (T.round) {
    // Round: as wide from everywhere.
    const plan = (Math.PI / 4) * b.width * b.depth;
    const h = b.rolledAt >= 0 ? 0 : wallTop(b) + (roofOn(b) ? b.rise / 2 : 0);
    return { x: b.x, z: b.z, footprint: h > 0 ? plan : 0, frontal: b.width * h, height: h, rubble: 0 };
  }
  const footprint = b.width * b.depth;
  const projW = (2 / Math.PI) * (b.width + b.depth);
  let len = 0;
  let up = 0;
  b.bays.forEach((w, i) => {
    len += w.len;
    if (!(b.bayState[i]! & BAY.wall)) up += w.len;
  });
  if (T.family === "framed") return { x: b.x, z: b.z, footprint, frontal: projW * b.height * (BLOCK_BARE_FRAME + (1 - BLOCK_BARE_FRAME) * (up / len)), height: b.height, rubble: 0 };
  let roof = 0;
  for (const s of b.cellState) if (!(s & CELL.roof)) roof++;
  const share = Math.max(up / len, roof / b.cells.length);
  // (A mobile home that rolled away leaves its piers and skirting.)
  const h = b.rolledAt >= 0 ? 0 : (b.height + b.rise / 2) * share;
  if (h < TERRAIN.rubbleHeight) return { x: b.x, z: b.z, footprint, frontal: projW * TERRAIN.rubbleHeight, height: TERRAIN.rubbleHeight, rubble: footprint };
  return { x: b.x, z: b.z, footprint: footprint * share, frontal: projW * h, height: b.height + b.rise / 2, rubble: footprint * (1 - share) };
}

/** A typed building's obstacle, shared out over the grid cells it covers (Spec 22 v1.11): a mall is longer
 *  than the window buildings are averaged over. */
export function blockObstacles(b: BlockBuilding): Obstacle[] {
  return shared(b, blockObstacle(b));
}

/** The same before anything has happened to it, from its specification alone. */
export function blockAsBuilt(b: BlockSpec): Obstacle[] {
  const T = BLOCK_TYPES[b.type];
  if (T.onRoof) return [];
  const footprint = (T.round ? Math.PI / 4 : 1) * b.width * b.depth;
  const height = (b.elevation ?? T.unit?.floor ?? 0) + (b.stories ?? 1) * storyOf(b);
  const mid = height + (T.pitch || T.round ? riseOf(b) / 2 : 0);
  if (T.round) return shared(b, { x: b.x, z: b.z, footprint, frontal: b.width * mid, height: mid, rubble: 0 });
  return shared(b, { x: b.x, z: b.z, footprint, frontal: (2 / Math.PI) * (b.width + b.depth) * (T.family === "framed" ? height : mid), height: T.family === "framed" ? height : mid, rubble: 0 });
}

function shared(b: Pick<BlockSpec, "x" | "z" | "yaw" | "width" | "depth">, o: Obstacle): Obstacle[] {
  const nx = Math.ceil(b.width / TERRAIN.cell);
  const nz = Math.ceil(b.depth / TERRAIN.cell);
  const n = nx * nz;
  return Array.from({ length: n }, (_, k) => {
    const { x, z } = blockToWorld(b, (((k % nx) + 0.5) / nx - 0.5) * b.width, 0, ((Math.floor(k / nx) + 0.5) / nz - 0.5) * b.depth);
    return { x, z, footprint: o.footprint / n, frontal: o.frontal / n, height: o.height, rubble: o.rubble / n };
  });
}

/**
 * What a tree adds to the roughness (Spec 17 v1.4, Spec 15 v1.1): standing, a porous element in
 * the Macdonald model as Kent et al. (2017) bring vegetation in: plan area (1 − P3D) × its crown
 * circle, frontal area from its crown's drag plus its stem, its height weighted by that plan area
 * like a building's; down, rubble the size of its crown.
 */
export function treeObstacle(t: TreeSpec, s?: TreeState): Obstacle {
  if (s && s.mode !== "standing") return { x: t.x, z: t.z, footprint: 0, frontal: 0, height: 0, rubble: crownPlan(t) };
  const left = s?.crownLeft ?? 1;
  const front = treeFrontal(t, left);
  const plan = (1 - TREES.porosity3d) * crownPlan(t) * left;
  return { x: t.x, z: t.z, footprint: plan, frontal: front, height: t.height, rubble: 0 };
}

/** The neighborhood's cover (Spec 05): lawn over the town's square, farmland around it. */
export function townCover(extent: number): GroundCover {
  const h = extent / 2;
  return { base: "farmland", rects: [{ x0: -h, z0: -h, x1: h, z1: h, kind: "lawn" }] };
}

/** Cover for an explicit layout (Spec 13): lawn over the houses' area (plus a lot), or none. */
export function layoutCover(buildings: readonly { x: number; z: number }[], lawn: boolean, pad = 25): GroundCover {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const b of buildings) {
    x0 = Math.min(x0, b.x);
    z0 = Math.min(z0, b.z);
    x1 = Math.max(x1, b.x);
    z1 = Math.max(z1, b.z);
  }
  if (!buildings.length) x0 = z0 = x1 = z1 = 0;
  const bounds = { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
  return { base: "farmland", rects: lawn && buildings.length ? [{ ...bounds, kind: "lawn" }] : [], bounds };
}

/** A building's damage revision (its stand-in's when detailed); −1 for a spec. */
const revOf = (b: Building | HouseSpec): number => ("panels" in b ? (b.detail && b.standIn ? -2 - b.standIn.rev : b.rev) : -1);

const same = (a: Obstacle, b: Obstacle) => a.footprint === b.footprint && a.frontal === b.frontal && a.height === b.height && a.rubble === b.rubble;

/** The ground's tracks as part of a roughness field (Spec 19 → Spec 17). */
export class TrackOnGround {
  /** Track tiles as last looked at: their versions, and how often their states had changed (Spec 19). */
  private readonly seen = new Map<TrackTile, { version: number; restated: number }>();

  /** Fold changed track tiles into the nodes' cover roughness (Spec 19 → Spec 17). */
  apply(builder: RoughnessBuilder, track: GroundTrack): boolean {
    const g = builder.grid;
    const half = g.cell / 2;
    let changed = false;
    for (const t of track.list) {
      const seen = this.seen.get(t);
      if (seen?.version === t.version) continue;
      const restated = track.restated.get(t) ?? t.version;
      this.seen.set(t, { version: t.version, restated });
      const x0 = t.ti * TRACK_TILE_M;
      const z0 = t.tj * TRACK_TILE_M;
      const i0 = Math.max(0, Math.floor((x0 - half - g.originX) / g.cell));
      const i1 = Math.min(g.nx - 1, Math.ceil((x0 + TRACK_TILE_M + half - g.originX) / g.cell));
      const j0 = Math.max(0, Math.floor((z0 - half - g.originZ) / g.cell));
      const j1 = Math.min(g.nz - 1, Math.ceil((z0 + TRACK_TILE_M + half - g.originZ) / g.cell));
      // Wind on it makes a new field even where no cell's state changed (what waits for its wind looks again then).
      changed ||= i0 <= i1 && j0 <= j1;
      if (seen && seen.restated === restated) continue;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const q = i + j * g.nx;
          const x = g.originX + i * g.cell;
          const z = g.originZ + j * g.cell;
          const ln = track.coverLnZ0(x - half, z - half, x + half, z + half, builder.baseCover[q]!);
          if (ln !== null) builder.setCover(q, ln);
        }
      }
    }
    return changed;
  }
}

export class TownRoughness {
  private readonly builder: RoughnessBuilder;
  private readonly obstacles: (Obstacle | null)[];
  /** Each building's damage revision when last read (−1: a spec, never changes). */
  private readonly revs: number[];
  readonly cover: GroundCover;

  /** Each tree's obstacle and the state it was read from (mode and crown). */
  private readonly treeObs: Obstacle[] = [];
  private readonly treeKey: number[] = [];

  /** Typed buildings (Spec 22): their obstacles and revisions. */
  private readonly blockObs: Obstacle[][];
  private readonly blockRevs: number[];

  constructor(cover: GroundCover, buildings: readonly (Building | HouseSpec)[], trees: readonly TreeSpec[] = [], private readonly blocks: readonly BlockBuilding[] = []) {
    this.cover = cover;
    let bx = cover.bounds;
    if (!bx) {
      bx = { x0: 0, z0: 0, x1: 0, z1: 0 };
      for (const r of cover.rects) bx = { x0: Math.min(bx.x0, r.x0), z0: Math.min(bx.z0, r.z0), x1: Math.max(bx.x1, r.x1), z1: Math.max(bx.z1, r.z1) };
      for (const b of buildings) bx = { x0: Math.min(bx.x0, b.x), z0: Math.min(bx.z0, b.z), x1: Math.max(bx.x1, b.x), z1: Math.max(bx.z1, b.z) };
    }
    this.builder = new RoughnessBuilder(cover, bx);
    this.revs = buildings.map(revOf);
    this.obstacles = buildings.map((b) => {
      const o = obstacleOf(b);
      this.builder.apply(o, 1);
      return o;
    });
    for (const t of trees) {
      const o = treeObstacle(t);
      this.builder.apply(o, 1);
      this.treeObs.push(o);
      this.treeKey.push(0);
    }
    this.blockObs = blocks.map((b) => {
      const o = blockObstacles(b);
      for (const p of o) this.builder.apply(p, 1);
      return o;
    });
    this.blockRevs = blocks.map((b) => b.rev);
    this.builder.rebuild();
  }

  get field(): RoughnessField {
    return this.builder.field;
  }

  private readonly ground = new TrackOnGround();

  /** Re-read the buildings and the ground track; rebuild if anything changed. Returns whether the field changed.
   *  `touched`: the buildings that may have changed since the last update, houses first, lowest first (Spec 08 v1.25);
   *  without it, all. */
  update(buildings: readonly (Building | HouseSpec)[], track?: GroundTrack, trees?: readonly TreeSpec[], treeStates?: readonly TreeState[], touched?: readonly number[]): boolean {
    let changed = track ? this.ground.apply(this.builder, track) : false;
    if (trees && treeStates) {
      for (let i = 0; i < this.treeObs.length; i++) {
        const st = treeStates[i]!;
        // A tree's roughness changes only with its DOD (crown losses, failure).
        if (st.dod === this.treeKey[i]) continue;
        this.treeKey[i] = st.dod;
        const o = treeObstacle(trees[i]!, st);
        this.builder.apply(this.treeObs[i]!, -1);
        this.builder.apply(o, 1);
        this.treeObs[i] = o;
        changed = true;
      }
    }
    for (const n of touched ?? [...buildings.keys(), ...this.blocks.map((_, j) => FIRST_BLOCK + j)]) {
      const b = buildings[n];
      if (b) {
        const rev = revOf(b);
        if (rev === this.revs[n]) continue;
        this.revs[n] = rev;
        const o = obstacleOf(b);
        const old = this.obstacles[n];
        if (old && same(old, o)) continue;
        if (old) this.builder.apply(old, -1);
        this.builder.apply(o, 1);
        this.obstacles[n] = o;
        changed = true;
        continue;
      }
      const i = n - FIRST_BLOCK;
      const k = this.blocks[i];
      if (!k || k.rev === this.blockRevs[i]) continue;
      this.blockRevs[i] = k.rev;
      const o = blockObstacles(k);
      if (same(this.blockObs[i]![0]!, o[0]!)) continue;
      for (const p of this.blockObs[i]!) this.builder.apply(p, -1);
      for (const p of o) this.builder.apply(p, 1);
      this.blockObs[i] = o;
      changed = true;
    }
    if (changed) this.builder.rebuild();
    return changed;
  }
}
