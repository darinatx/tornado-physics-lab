/**
 * The simulated world (Spec 08 v1.2): the neighborhood and its damage state.
 */
import { DAMAGE_RANGE_RMAX } from "../config/buildings";
import { MS_PER_MPH } from "../config/units";
import { updateBuilding } from "../core/damage/building";
import type { Building, FailureRecord } from "../core/damage/types";
import { pressureAt } from "../core/wind/pressure";
import type { TornadoState } from "../core/wind/types";
import type { VehicleBox } from "../core/impact/envelope";
import { windAt } from "../core/wind/windField";
import { hotZoneWorld } from "../core/storm/surfaceSample";
import { generateNeighborhood, neighborhoodOf, withTwoStoryHomes } from "./city";
import type { HouseSpec } from "../core/damage/types";
import { createHouse } from "../core/damage/building";
import { createRng } from "./rng";
import type { Terrain } from "../core/terrain/roughness";
import { lotTrees, plantedTrees, townTrees, TreeStand } from "./trees";
import type { TreeSpec } from "../core/trees/tree";
import type { DiId } from "../config/damageIndicators";
import { createBlocks, rateBuilding, updateBlockBuilding } from "../core/blocks/damage";
import { blockGrid } from "../core/blocks/contact";
import { sampleWinds } from "../core/blocks/passes";
import { equivalentHouseDod, isDestroyed } from "../core/blocks/rating";
import type { BlockSpec, BlockBuilding, BlockFailure } from "../core/blocks/types";
import { isLead, worldToBlock } from "../core/blocks/layout";
import { mixedTownPlan } from "./mixedTown";
import type { TownId } from "./mixedTown";
import { townPaving } from "./streets";
import { pavedWithin } from "../core/terrain/paving";
import type { Paving } from "../core/terrain/paving";
import { TREES } from "../config/trees";
import { parkedVehicles, VehicleYard } from "./vehicles";
import { polesOf, PoleStand } from "./poles";

export interface World {
  readonly buildings: readonly Building[];
  /** The other building types (Spec 22); none in the houses-only town. */
  readonly blocks: readonly BlockBuilding[];
  blockAt(x: number, z: number): BlockBuilding | null;
  buildingAt(x: number, z: number): Building | null;
  /** Houses near a point, for debris hit tests (Spec 10). */
  near(x: number, z: number): readonly Building[];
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
  readonly paving: Paving | null;
  /** The power lines (Spec 23); null but in the mixed town. */
  readonly poles: PoleStand | null;
  /** Parked vehicles and what became of them (Spec 23); null but in the mixed town. */
  readonly vehicles: VehicleYard | null;
  /** Set a detailed house's surveyed DOD (Spec 09 slice B). */
  setDod(b: Building, dod: number): void;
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
function clearOfPaving(trees: TreeSpec[], paving: Paving | null): TreeSpec[] {
  if (!paving) return trees;
  return trees.filter((t) => !pavedWithin(paving, t.x, t.z, t.dbh / 2 + TREES.partClear)).map((t, id) => ({ ...t, id }));
}

export function createWorld(seed: number, withBuildings = true, area?: { x: number; z: number; radius: number }, houses?: readonly HouseSpec[], withTrees?: boolean, treeLots?: readonly number[], town: TownId = "houses", blockSpecs: readonly BlockSpec[] = []): World {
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
        ? new TreeStand(clearOfBlocks(lotTrees(seed, treeLots ? treeLots.map((i) => hood.buildings[i]!) : hood.buildings), blocks))
        : null
      : withTrees !== false
        ? new TreeStand(
            [
              ...clearOfPaving(townTrees(seed, hood.buildings, area ? (t) => Math.hypot(t.x - area.x, t.z - area.z) <= area.radius : undefined), paving),
              ...(plan ? plantedTrees(seed, plan.planting, (x, z, r) => !!paving && !pavedWithin(paving, x, z, r)).filter(inArea) : []),
            ].map((t, id) => (t.id === id ? t : { ...t, id })),
          )
        : null;
  const poles = plan && paving ? new PoleStand(polesOf(seed, paving, hood.buildings, blocks, trees?.specs ?? []).filter(inArea).map((p, id) => (p.id === id ? p : { ...p, id }))) : null;
  const vehicles = plan && paving ? new VehicleYard(parkedVehicles(seed, plan, hood.buildings, blocks, paving).filter(inArea).map((v, id) => (v.id === id ? v : { ...v, id })), paving) : null;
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
  const winds = new Float64Array(blocks.reduce((m, b) => Math.max(m, b.samples.length), 0));

  /** The typed buildings' damage step (Spec 22): as the houses', each with its own wind samples. */
  function updateBlocks(dt: number, s: TornadoState, terrain: Terrain, time: number, onFail?: (b: BlockBuilding, rec: BlockFailure) => void): boolean {
    const range = DAMAGE_RANGE_RMAX * s.rMax;
    const active = s.vMax > 0;
    const hz = active ? hotZoneWorld(s.storm) : null;
    let changed = false;
    for (const b of blocks) {
      const reach = Math.hypot(b.width, b.depth) / 2;
      const r = Math.max(0, Math.hypot(b.x - s.center.x, b.z - s.center.z) - reach);
      if (active && r - s.rMax < b.closestEdge) b.closestEdge = r - s.rMax;
      const hot = hz !== null && Math.hypot(b.x - hz.x, b.z - hz.z) <= hz.r + reach;
      if ((!active || (r > range && !hot)) && !b.impacts.length && b.deficitIn.every((d) => d < 1)) continue;
      // A building of several blocks has one rating and counts once (Spec 22 v1.7).
      const lead = b.members?.[0] ?? b;
      const before = lead.dod;
      sampleWinds(b, s, terrain, winds);
      if (updateBlockBuilding(b, winds, pressureAt(b.x, b.z, s), dt, time, onFail ? (rec) => onFail(b, rec) : undefined)) {
        changed = true;
        if (b.members) rateBuilding(b.members);
        if (lead.dod !== before) recount(lead.di, before, lead.dod);
      }
    }
    return changed;
  }

  return {
    buildings: hood.buildings,
    blocks,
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
    },
    update(dt, s, terrain, time, onFail, onBlockFail) {
      const range = DAMAGE_RANGE_RMAX * s.rMax;
      const active = s.vMax > 0;
      // Spec 11 v2.1: the storm's hot zone (its RFD) reaches houses beyond the damage range
      const hz = active ? hotZoneWorld(s.storm) : null;
      const hr2 = hz ? hz.r * hz.r : 0;
      let changed = false;
      for (const b of hood.buildings) {
        const r = Math.hypot(b.x - s.center.x, b.z - s.center.z);
        // Closest approach to the core edge, for the inspector (DMG-14).
        if (active && r - s.rMax < b.closestEdge) b.closestEdge = r - s.rMax;
        if (b.dod >= 10 && !b.detail) continue;
        if (b.detail) {
          // The detail engine owns its damage; the inspector still shows its peak wind.
          if (active && r <= range) {
            p.x = b.x;
            p.y = b.roofHeight;
            p.z = b.z;
            const w = windAt(p, s, terrain);
            b.peakMph = Math.max(b.peakMph, Math.hypot(w.x, w.y, w.z) / MS_PER_MPH);
          }
          continue;
        }
        // Far houses feel only the translation wind; keep updating only while venting.
        // Debris impacts are applied wherever they land.
        const hot = hz !== null && (b.x - hz.x) ** 2 + (b.z - hz.z) ** 2 <= hr2;
        if ((!active || (r > range && !hot)) && b.deficitIn < 1 && !b.impacts.length) continue;
        p.x = b.x;
        p.y = b.roofHeight;
        p.z = b.z;
        const before = b.dod;
        const cb = onFail ? (rec: FailureRecord) => onFail(b, rec) : undefined;
        if (updateBuilding(b, windAt(p, s, terrain), pressureAt(b.x, b.z, s), dt, time, cb)) {
          changed = true;
          if (b.dod !== before) recount(2, before, b.dod);
        }
      }
      if (blocks.length && updateBlocks(dt, s, terrain, time, onBlockFail)) changed = true;
      if (changed) version++;
    },
  };
}
