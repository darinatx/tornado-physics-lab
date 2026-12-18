/**
 * The simulated world (Spec 08 v1.2): the neighborhood and its damage state.
 */
import { DAMAGE_RANGE_RMAX } from "../config/buildings";
import { MS_PER_MPH } from "../config/units";
import { updateBuilding } from "../core/damage/building";
import type { Building, FailureRecord } from "../core/damage/types";
import { pressureDeficit } from "../core/wind/pressure";
import type { TornadoState } from "../core/wind/types";
import { windAt } from "../core/wind/windField";
import { hotZoneWorld } from "../core/storm/surfaceSample";
import { generateNeighborhood, neighborhoodOf } from "./city";
import type { HouseSpec } from "../core/damage/types";
import { createHouse } from "../core/damage/building";
import { createRng } from "./rng";
import type { Terrain } from "../core/terrain/roughness";
import { lotTrees, townTrees, TreeStand } from "./trees";

export interface World {
  readonly buildings: readonly Building[];
  buildingAt(x: number, z: number): Building | null;
  /** Houses near a point, for debris hit tests (Spec 10). */
  near(x: number, z: number): readonly Building[];
  /** Increases whenever any building's damage changes. */
  readonly version: number;
  /** Count of buildings at each DOD 0–10. */
  readonly histogram: readonly number[];
  /** The trees and their damage (Spec 15); null for explicit layouts and runs without trees. */
  readonly trees: TreeStand | null;
  /** Set a detailed house's surveyed DOD (Spec 09 slice B). */
  setDod(b: Building, dod: number): void;
  update(
    dt: number,
    s: TornadoState,
    terrain: Terrain,
    time: number,
    onFail?: (b: Building, rec: FailureRecord) => void,
  ): void;
}

/** An explicit layout's houses (Spec 08 v1.5): these specs, drawing from the seed's stream in
 *  order (or each from its own `drawSeed`, Spec 13). Workers rebuild the same houses with it. */
export function layoutHouses(seed: number, houses: readonly HouseSpec[]): Building[] {
  const rng = createRng(seed ^ 0x9e3779b9);
  return houses.map((s) => createHouse(s, s.drawSeed !== undefined ? createRng(s.drawSeed) : rng));
}

export function createWorld(seed: number, withBuildings = true, area?: { x: number; z: number; radius: number }, houses?: readonly HouseSpec[], withTrees?: boolean, treeLots?: readonly number[]): World {
  const keep = area ? (b: Building) => Math.hypot(b.x - area.x, b.z - area.z) <= area.radius : undefined;
  // An explicit layout (the wind tunnel, Spec 08 v1.5): these houses, their draws from the seed.
  const hood = !withBuildings
    ? { buildings: [] as Building[], buildingAt: () => null, near: () => [] as readonly Building[] }
    : houses
      ? neighborhoodOf(layoutHouses(seed, houses))
      : generateNeighborhood(seed, keep);
  // The town's trees (Spec 15): on its lots and streets and in the open country around it. An
  // explicit layout's: on its lots by the lot rule, when asked (the lab, Spec 15 v1.5).
  const trees = !withBuildings
    ? null
    : houses
      ? withTrees === true
        ? new TreeStand(lotTrees(seed, treeLots ? treeLots.map((i) => hood.buildings[i]!) : hood.buildings))
        : null
      : withTrees !== false
        ? new TreeStand(townTrees(seed, hood.buildings, area ? (t) => Math.hypot(t.x - area.x, t.z - area.z) <= area.radius : undefined))
        : null;
  const histogram = new Array<number>(11).fill(0);
  histogram[0] = hood.buildings.length;
  let version = 0;
  const p = { x: 0, y: 0, z: 0 };

  return {
    buildings: hood.buildings,
    buildingAt: hood.buildingAt,
    near: hood.near,
    get version() {
      return version;
    },
    histogram,
    trees,
    setDod(b, dod) {
      if (dod === b.dod) return;
      histogram[b.dod]!--;
      histogram[dod]!++;
      b.dod = dod;
      b.rev++;
      version++;
    },
    update(dt, s, terrain, time, onFail) {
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
        if (updateBuilding(b, windAt(p, s, terrain), pressureDeficit(r, s), dt, time, cb)) {
          changed = true;
          if (b.dod !== before) {
            histogram[before]!--;
            histogram[b.dod]!++;
          }
        }
      }
      if (changed) version++;
    },
  };
}
