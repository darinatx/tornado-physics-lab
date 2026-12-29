/**
 * The simulated world (Spec 08 v1.2): the neighborhood and its damage state.
 */
import { DAMAGE_RANGE_RMAX } from "../config/buildings";
import { TOWN_TILES } from "../config/towns";
import { MS_PER_MPH } from "../config/units";
import { calmFromCaps, quietRise, updateBuilding, ventHouse } from "../core/damage/building";
import type { Building, FailureRecord } from "../core/damage/types";
import { pressureAt } from "../core/wind/pressure";
import type { TornadoState } from "../core/wind/types";
import type { VehicleBox } from "../core/impact/envelope";
import { windAt } from "../core/wind/windField";
import { hotZoneWorld } from "../core/storm/surfaceSample";
import { generateNeighborhood, neighborhoodOf, withTwoStoryHomes } from "./city";
import type { Neighborhood } from "./city";
import type { HouseSpec } from "../core/damage/types";
import { createHouse } from "../core/damage/building";
import { createRng } from "./rng";
import type { Terrain } from "../core/terrain/roughness";
import { lotTrees, plantedTrees, townTrees, TreeStand } from "./trees";
import type { TreeSpec } from "../core/trees/tree";
import type { DiId } from "../config/damageIndicators";
import { blockQuietRise, createBlocks, rateBuilding, updateBlockBuilding, ventBlock } from "../core/blocks/damage";
import { blockGrid } from "../core/blocks/contact";
import { sampleWinds } from "../core/blocks/passes";
import { equivalentHouseDod, isDestroyed } from "../core/blocks/rating";
import type { BlockSpec, BlockBuilding, BlockFailure } from "../core/blocks/types";
import { isLead, worldToBlock } from "../core/blocks/layout";
import { mixedTownPlan } from "./mixedTown";
import type { TownId } from "./mixedTown";
import { isPreview, previewTown } from "./previewTowns";
import { isGenerated } from "./towns/townId";
import { townPaving } from "./streets";
import { pavedWithin } from "../core/terrain/paving";
import type { Paved } from "../core/terrain/paving";
import { UNIT } from "../config/blockTypes";
import { TREES } from "../config/trees";
import { parkedVehicles, VehicleYard } from "./vehicles";
import type { VehicleSpec } from "./vehicles";
import { polesOf, PoleStand } from "./poles";
import type { PoleSpec } from "../core/poles/load";
import { ChangeLog, StormPath } from "./changes";
import { grown } from "../core/math/grow";
import { TownHome } from "./towns/home";
import { HomeGrid } from "./towns/homeGrid";
import { wholeTown } from "./towns/whole";
import type { TownTile, WholeTown } from "./towns/whole";
import type { GeneratedId } from "./towns/townId";
import { BuildingWait } from "./buildingWait";

/** A tile of a generated town that has joined (Spec 24), and where what stands in it is in the lists: from, up to. */
export interface JoinedTile {
  readonly i: number;
  readonly j: number;
  readonly homes: readonly [number, number];
  readonly trees: readonly [number, number];
  readonly poles: readonly [number, number];
  readonly cars: readonly [number, number];
  /** The storm has left it behind: its homes are folded up and nobody looks at them. */
  left: boolean;
}

export interface World {
  /** (A generated town's list grows as tiles join.) */
  readonly buildings: readonly Building[];
  /** The other building types (Spec 22); none in the houses-only town. */
  readonly blocks: readonly BlockBuilding[];
  blockAt(x: number, z: number): BlockBuilding | null;
  buildingAt(x: number, z: number): Building | null;
  /** Houses near a point, for debris hit tests (Spec 10). */
  near(x: number, z: number, y?: number): readonly Building[];
  /** Typed buildings near a point, likewise (Spec 22); absent in a town without them. */
  blocksNear?(x: number, z: number): readonly BlockBuilding[];
  /** Vehicles that may reach within `r` m of a point (Spec 23); absent in a town without them. */
  vehiclesNear?(x: number, z: number, r: number): readonly VehicleBox[];
  /** Increases whenever any building's damage changes. */
  readonly version: number;
  /** Count of buildings at each DOD 0–10; other types at their DI 2-equivalent (Spec 22). */
  readonly histogram: readonly number[];
  /** Buildings destroyed, each on its own damage table (Spec 22 v1.15). */
  readonly destroyed: number;
  /** The trees and their damage (Spec 15); null for explicit layouts and runs without trees. */
  readonly trees: TreeStand | null;
  /** Streets and driveways (Spec 05 v1.3); null in a town without them. */
  readonly paving: Paved | null;
  /** The power lines (Spec 23); null but in the mixed town. */
  readonly poles: PoleStand | null;
  /** Parked vehicles and what became of them (Spec 23); null but in the mixed town. */
  readonly vehicles: VehicleYard | null;
  /** A generated town's tiles that have joined, in the order they did (Spec 24); none in a hand-made town. */
  readonly tiles: readonly JoinedTile[];
  /** Homes of a generated town that something has happened to, in that order, and their numbers: the page's copy keeps them, for the drawing. */
  readonly altered: { readonly homes: Building[]; readonly at: number[] };
  /** A tile joins: what stands in it goes to the end of the lists. `homes`: its homes, if they have been made already. */
  join(t: TileThings, homes?: readonly TownHome[]): void;
  /** The storm has left the k-th joined tile behind: its homes keep what became of them, and nobody looks at them any more. */
  leave(k: number, put?: boolean): void;
  /** Something comes back to it. */
  back(k: number, s: TornadoState): void;
  /** Was a home of the k-th joined tile hit by something that hasn't been looked at yet? */
  hit(k: number): boolean;
  /** Is nothing going on in the k-th joined tile's homes, and would nothing even in a somewhat stronger wind (TOWN_TILES.calm)? */
  quiet(k: number, s: TornadoState, terrain: Terrain): boolean;
  /** Questions about places in tiles that hadn't joined (SIM-18: none). */
  readonly missed: number;
  /** Set a detailed house's surveyed DOD (Spec 09 slice B). */
  setDod(b: Building, dod: number): void;
  /** Which buildings changed (Spec 08 v1.25), by their number: the houses, then the typed buildings. */
  readonly changes: ChangeLog;
  /** Something of this building changed that someone may keep a copy of. (`update` and `setDod` say so themselves.) It is looked at at the next damage step. */
  touch(b: Building | BlockBuilding): void;
  /** The tornado's settings changed: every building is looked at at the next damage step (Spec 03 v2.18). */
  lookAgain(): void;
  /** How often a building has been looked at (a building and damage step each counts one). */
  readonly looks: number;
  /** Where the tornado has been, for closest approaches. */
  readonly path: StormPath;
  /** A building's closest approach to the core's edge so far: the least over the damage steps of (distance to the axis − R_max)
   *  (m, negative inside the core, +∞ before any; Spec 03 v2.2, DMG-14). For a typed building the least of its blocks', from their outlines. */
  closestEdge(b: Building | BlockBuilding): number;
  /** The buildings whose peak wind has risen since the last call: their numbers and peaks (mph), as arrays to send. */
  drainPeaks(): { idx: Int32Array; mph: Float64Array };
  update(
    dt: number,
    s: TornadoState,
    terrain: Terrain,
    time: number,
    onFail?: (b: Building, rec: FailureRecord) => void,
    onBlockFail?: (b: BlockBuilding, rec: BlockFailure) => void,
  ): void;
}

/** An explicit layout's houses (Spec 08 v1.5): these specs, drawing from the seed's stream in
 *  order (or each from its own `drawSeed`, Spec 13). Workers rebuild the same houses with it. */
export function layoutHouses(seed: number, houses: readonly HouseSpec[]): Building[] {
  const rng = createRng(seed ^ 0x9e3779b9);
  return houses.map((s) => createHouse(s, s.drawSeed !== undefined ? createRng(s.drawSeed) : rng));
}

/** Trees whose crowns keep clear of these buildings' walls (Spec 13 v1.3), renumbered. */
function clearOfBlocks(trees: TreeSpec[], blocks: readonly BlockBuilding[]): TreeSpec[] {
  if (!blocks.length) return trees;
  const clear = (t: TreeSpec) =>
    blocks.every((b) => {
      const l = worldToBlock(b, t.x, 0, t.z);
      return Math.hypot(Math.max(0, Math.abs(l.x) - b.width / 2), Math.max(0, Math.abs(l.z) - b.depth / 2)) > t.crownWidth / 2;
    });
  return trees.filter(clear).map((t, id) => ({ ...t, id }));
}

/** Trees whose trunks keep clear of streets and driveways (Spec 15 v1.12), renumbered. */
function clearOfPaving(trees: TreeSpec[], paving: Paved | null): TreeSpec[] {
  if (!paving) return trees;
  return trees.filter((t) => !pavedWithin(paving, t.x, t.z, t.dbh / 2 + TREES.partClear)).map((t, id) => ({ ...t, id }));
}

/** A tile as it joins: homes with their numbers in the whole town; trees, poles and cars numbered within it. */
export type TileThings = Pick<TownTile, "i" | "j" | "homes" | "trees" | "poles" | "cars">;

/** A generated town before any of its tiles has joined. `whole`: its plan (null: the page's copy, which is told what joins and lays out nothing). */
export function emptyTown(id: GeneratedId, whole: WholeTown | null): TownLayout {
  return { hood: new HomeGrid(whole), blocks: [], paving: whole, trees: [], poles: [], vehicles: [], number: Number(id.split(":")[1]) };
}

/** What stands in a town and where, before anything happens to it. */
export interface TownLayout {
  /** A generated town's number: its tiles join later. */
  number?: number;
  hood: Neighborhood;
  blocks: BlockBuilding[];
  paving: Paved | null;
  trees: TreeSpec[] | null;
  poles: PoleSpec[] | null;
  vehicles: VehicleSpec[] | null;
}

export const createWorld = (...town: Parameters<typeof layTown>): World => worldOf(layTown(...town));

export function layTown(seed: number, withBuildings = true, area?: { x: number; z: number; radius: number }, houses?: readonly HouseSpec[], withTrees?: boolean, treeLots?: readonly number[], town: TownId = "houses", blockSpecs: readonly BlockSpec[] = []): TownLayout {
  if (withBuildings && !houses && isPreview(town)) return previewTown(seed, town, (s) => layTown(s, true, undefined, undefined, undefined, undefined, "mixed"), withTrees !== false);
  if (withBuildings && !houses && isGenerated(town)) return { ...emptyTown(town, wholeTown(town)), ...(withTrees === false ? { trees: null } : {}) };
  const plan = withBuildings && !houses && town === "mixed" ? mixedTownPlan(seed) : null;
  const inArea = (b: { x: number; z: number }) => !area || Math.hypot(b.x - area.x, b.z - area.z) <= area.radius;
  const keep = area || plan ? (b: Building) => inArea(b) && (!plan || plan.houseAt(b.x, b.z)) : undefined;
  const blocks = createBlocks(plan ? plan.blocks.filter(inArea) : withBuildings && houses ? blockSpecs : []);
  // An explicit layout (the wind tunnel, Spec 08 v1.5): these houses, their draws from the seed.
  const hood = !withBuildings
    ? { buildings: [] as Building[], buildingAt: () => null, near: () => [] as readonly Building[] }
    : houses
      ? neighborhoodOf(layoutHouses(seed, houses))
      : plan
        ? withTwoStoryHomes(seed, generateNeighborhood(seed, keep))
        : generateNeighborhood(seed, keep);
  const paving = plan ? townPaving(plan, hood.buildings) : null;
  // The town's trees (Spec 15): on its lots and streets and in the open country around it. An
  // explicit layout's: on its lots by the lot rule, when asked (the lab, Spec 15 v1.5).
  const trees = !withBuildings
    ? null
    : houses
      ? withTrees === true
        ? clearOfBlocks(lotTrees(seed, treeLots ? treeLots.map((i) => hood.buildings[i]!) : hood.buildings), blocks)
        : null
      : withTrees !== false
        ? [
            ...clearOfPaving(townTrees(seed, hood.buildings, area ? (t) => Math.hypot(t.x - area.x, t.z - area.z) <= area.radius : undefined), paving),
            ...(plan ? plantedTrees(seed, plan.planting, (x, z, r) => !!paving && !pavedWithin(paving, x, z, r)).filter(inArea) : []),
          ].map((t, id) => (t.id === id ? t : { ...t, id }))
        : null;
  const poles = plan && paving ? polesOf(seed, paving, hood.buildings, blocks, trees ?? []).filter(inArea).map((p, id) => (p.id === id ? p : { ...p, id })) : null;
  const vehicles = plan && paving ? parkedVehicles(seed, plan, hood.buildings, blocks, paving).filter(inArea).map((v, id) => (v.id === id ? v : { ...v, id })) : null;
  return { hood, blocks, paving, trees, poles, vehicles };
}

export function worldOf(town: TownLayout): World {
  const { hood, blocks, paving } = town;
  const trees = town.trees && new TreeStand(town.trees);
  const poles = town.poles && new PoleStand(town.poles);
  const vehicles = town.vehicles && new VehicleYard(town.vehicles, paving);
  const histogram = new Array<number>(11).fill(0);
  histogram[0] = hood.buildings.length + blocks.filter(isLead).length;
  let destroyed = 0;
  let version = 0;
  /** A building's DOD changed: its place in the histogram, and whether it is destroyed (Spec 22 v1.15). */
  function recount(di: DiId, before: number, now: number): void {
    histogram[equivalentHouseDod(di, before)]!--;
    histogram[equivalentHouseDod(di, now)]!++;
    destroyed += Number(isDestroyed(di, now)) - Number(isDestroyed(di, before));
  }
  const p = { x: 0, y: 0, z: 0 };
  const changes = new ChangeLog();
  const path = new StormPath();
  const all: readonly (Building | BlockBuilding)[] = [...hood.buildings, ...blocks];
  const numbers = new Map(all.map((b, i) => [b, i]));
  const tiles: JoinedTile[] = [];
  /** The houses the damage step looks at, from and up to: a hand-made town's all, a generated one's in the tiles the storm hasn't left behind. */
  let awake: (readonly [number, number])[] = [[0, hood.buildings.length]];
  /** Buildings whose peak wind rose since the frame last took them, with a flag and that peak (mph) for each: noted
   *  while the building is at hand, so that a frame needn't fetch thousands of them for one number. */
  const wait = new BuildingWait(all.length);
  const peaks: number[] = [];
  let peaked = new Uint8Array(all.length);
  let peakNow = new Float64Array(all.length);
  const rose = (i: number, mph: number) => {
    peakNow[i] = mph;
    if (peaked[i]) return;
    peaked[i] = 1;
    peaks.push(i);
  };
  const reachOf = (b: Building | BlockBuilding) => ("samples" in b ? Math.hypot(b.width, b.depth) / 2 : 0);
  const winds = new Float64Array(blocks.reduce((m, b) => Math.max(m, b.samples.length), 0));

  /** The typed buildings' damage step (Spec 22): as the houses', each with its own wind samples. */
  function updateBlocks(dt: number, s: TornadoState, terrain: Terrain, time: number, onFail?: (b: BlockBuilding, rec: BlockFailure) => void): boolean {
    const range = DAMAGE_RANGE_RMAX * s.rMax;
    const active = s.vMax > 0;
    const hz = active ? hotZoneWorld(s.storm) : null;
    let changed = false;
    for (let j = 0; j < blocks.length; j++) {
      const b = blocks[j]!;
      const i = hood.buildings.length + j;
      if (!b.impacts.length && wait.waiting(i)) continue;
      const reach = Math.hypot(b.width, b.depth) / 2;
      const r = Math.max(0, Math.hypot(b.x - s.center.x, b.z - s.center.z) - reach);
      const hot = hz !== null && Math.hypot(b.x - hz.x, b.z - hz.z) <= hz.r + reach;
      if ((!active || (r > range && !hot)) && !b.impacts.length && b.deficitIn.every((d) => d < 1)) {
        wait.away(i);
        continue;
      }
      // A building of several blocks has one rating and counts once (Spec 22 v1.7).
      const lead = b.members?.[0] ?? b;
      const before = lead.dod;
      const peak = b.peakMph;
      sampleWinds(b, s, terrain, winds);
      const deficit = pressureAt(b.x, b.z, s);
      const missed = wait.missed(i);
      if (missed) ventBlock(b, wait.from(i), deficit, missed, dt);
      const failed = updateBlockBuilding(b, winds, deficit, dt, time, onFail ? (rec) => onFail(b, rec) : undefined);
      // (A mobile home on its side comes apart on a clock of its own.)
      const busy = failed || (b.rolledAt >= 0 && time - b.rolledAt < UNIT.fallTime + dt);
      wait.looked(i, b.x, b.z, deficit, b.deficitIn.reduce((m, d) => Math.max(m, Math.abs(deficit - d)), 0), busy ? null : (apc) => blockQuietRise(b, winds, apc), r > range, reach);
      if (failed) {
        changed = true;
        if (b.members) rateBuilding(b.members);
        for (const m of b.members ?? [b]) changes.add(numbers.get(m)!);
        if (lead.dod !== before) recount(lead.di, before, lead.dod);
      }
      if (b.peakMph !== peak) rose(i, b.peakMph);
    }
    return changed;
  }

  const awaken = (k: number, left: boolean) => {
    tiles[k]!.left = left;
    awake = tiles.filter((t) => !t.left && t.homes[1] > t.homes[0]).map((t) => t.homes);
  };

  return {
    buildings: hood.buildings,
    blocks,
    tiles,
    altered: { homes: [], at: [] },
    join({ i, j, homes, trees: more, poles: lines, cars }, made = homes.map((h) => new TownHome(h, town.number!))) {
      if (!(hood instanceof HomeGrid) || !poles || !vehicles) throw new Error("only a generated town's tiles join");
      const from = hood.buildings.length;
      const n = from + homes.length;
      hood.join(i, j, made);
      wait.grow(n);
      peaked = grown(peaked, n);
      peakNow = grown(peakNow, n);
      for (let k = from; k < n; k++) numbers.set(hood.buildings[k]!, k);
      histogram[0]! += homes.length;
      const [w, p, v] = [trees?.specs.length ?? 0, poles.specs.length, vehicles.specs.length];
      trees?.join(more);
      poles.join(lines);
      vehicles.join(cars);
      tiles.push({ i, j, homes: [from, n], trees: [w, trees?.specs.length ?? 0], poles: [p, poles.specs.length], cars: [v, vehicles.specs.length], left: false });
      awaken(tiles.length - 1, false);
    },
    leave(k, put = true) {
      if (tiles[k]!.left) return;
      const [from, to] = tiles[k]!.homes;
      for (let i = from; i < to; i++) {
        if (put) (hood.buildings[i] as TownHome).fold();
        wait.away(i);
      }
      awaken(k, true);
    },
    back(k, s) {
      if (!tiles[k]!.left) return;
      const [from, to] = tiles[k]!.homes;
      // (Inside pressure follows the outside's within seconds, and it was away for longer.)
      for (let i = from; i < to; i++) hood.buildings[i]!.deficitIn = pressureAt(hood.buildings[i]!.x, hood.buildings[i]!.z, s);
      awaken(k, false);
    },
    hit(k) {
      const [from, to] = tiles[k]!.homes;
      for (let i = from; i < to; i++) if (hood.buildings[i]!.impacts.length) return true;
      return false;
    },
    quiet(k, s, terrain) {
      const [from, to] = tiles[k]!.homes;
      for (let i = from; i < to; i++) {
        const b = hood.buildings[i]!;
        if (b.impacts.length || b.moving || (b.slide && b.slide.wait > 0)) return false;
        if (b.dod >= 10 || wait.isAway(i)) continue;
        const wind = windAt({ x: b.x, y: b.roofHeight, z: b.z }, s, terrain);
        if (quietRise(b, wind, Math.abs(pressureAt(b.x, b.z, s) - b.deficitIn)) < TOWN_TILES.calm) return false;
      }
      return true;
    },
    get missed() {
      return hood instanceof HomeGrid ? hood.missed : 0;
    },
    blockAt(x, z) {
      return (
        blocks.find((b) => {
          const l = worldToBlock(b, x, 0, z);
          return Math.abs(l.x) <= b.width / 2 && Math.abs(l.z) <= b.depth / 2;
        }) ?? null
      );
    },
    buildingAt: hood.buildingAt,
    near: hood.near,
    ...(blocks.length ? { blocksNear: blockGrid(blocks)! } : {}),
    ...(vehicles ? { vehiclesNear: vehicles.near } : {}),
    get version() {
      return version;
    },
    histogram,
    get destroyed() {
      return destroyed;
    },
    trees,
    paving,
    poles,
    vehicles,
    setDod(b, dod) {
      if (dod === b.dod) return;
      recount(2, b.dod, dod);
      b.dod = dod;
      b.rev++;
      version++;
      this.touch(b);
    },
    changes,
    touch(b) {
      const i = numbers.get(b);
      if (i === undefined) return;
      changes.add(i);
      wait.wake(i);
    },
    lookAgain: () => wait.wakeAll(),
    get looks() {
      return wait.looks;
    },
    path,
    closestEdge(b) {
      return Math.min(...(("samples" in b && b.members) || [b]).map((m) => path.edge(m, reachOf(m))));
    },
    drainPeaks() {
      const idx = new Int32Array(peaks.length);
      const mph = new Float64Array(peaks.length);
      for (let k = 0; k < idx.length; k++) {
        const i = (idx[k] = peaks[k]!);
        mph[k] = peakNow[i]!;
        peaked[i] = 0;
      }
      peaks.length = 0;
      return { idx, mph };
    },
    update(dt, s, terrain, time, onFail, onBlockFail) {
      const range = DAMAGE_RANGE_RMAX * s.rMax;
      const active = s.vMax > 0;
      // Spec 11 v2.1: the storm's hot zone (its RFD) reaches houses beyond the damage range
      const hz = active ? hotZoneWorld(s.storm) : null;
      const hr2 = hz ? hz.r * hz.r : 0;
      let changed = false;
      if (active) path.add(s.center.x, s.center.z, s.rMax);
      wait.begin(s, terrain, time);
      const { buildings } = hood;
      for (const [from, to] of awake) for (let i = from; i < to; i++) {
        const b = buildings[i]!;
        if (!b.impacts.length && wait.waiting(i)) continue;
        const r = Math.hypot(b.x - s.center.x, b.z - s.center.z);
        if (b.dod >= 10 && !b.detail) continue;
        if (b.detail) {
          wait.away(i);
          // The detail engine owns its damage; the inspector still shows its peak wind.
          if (active && r <= range) {
            p.x = b.x;
            p.y = b.roofHeight;
            p.z = b.z;
            const w = windAt(p, s, terrain);
            const mph = Math.hypot(w.x, w.y, w.z) / MS_PER_MPH;
            if (mph > b.peakMph) {
              b.peakMph = mph;
              rose(i, b.peakMph);
            }
          }
          continue;
        }
        // Far houses feel only the translation wind; keep updating only while venting.
        // Debris impacts are applied wherever they land.
        const hot = hz !== null && (b.x - hz.x) ** 2 + (b.z - hz.z) ** 2 <= hr2;
        if ((!active || (r > range && !hot)) && b.deficitIn < 1 && !b.impacts.length) {
          wait.away(i);
          continue;
        }
        p.x = b.x;
        p.y = b.roofHeight;
        p.z = b.z;
        const before = b.dod;
        const peak = b.peakMph;
        // (A hit can take siding or shingles off without anything failing.)
        const hit = b.impacts.length > 0;
        const cb = onFail ? (rec: FailureRecord) => onFail(b, rec) : undefined;
        const wind = windAt(p, s, terrain);
        const deficit = pressureAt(b.x, b.z, s);
        const missed = wait.missed(i);
        if (missed) ventHouse(b, wait.from(i), deficit, missed, dt);
        // (A generated town's home may be closed: Spec 24.)
        const home = b instanceof TownHome ? b : null;
        const was = !home || home.open;
        const failed = !(!was && calmFromCaps(b, wind, deficit, dt)) && updateBuilding(b, wind, deficit, dt, time, cb);
        wait.looked(i, b.x, b.z, deficit, Math.abs(deficit - b.deficitIn), failed ? null : (apc) => quietRise(b, wind, apc), r > range);
        if (home && !failed && !hit && wait.long(i)) home.rest(was);
        if (failed) {
          changed = true;
          if (b.dod !== before) recount(2, before, b.dod);
          changes.add(i);
        } else if (hit) changes.add(i);
        if (b.peakMph !== peak) rose(i, b.peakMph);
      }
      if (blocks.length && updateBlocks(dt, s, terrain, time, onBlockFail)) changed = true;
      if (changed) version++;
    },
  };
}
