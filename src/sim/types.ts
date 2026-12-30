import { ATMOSPHERE_PARAMS } from "../config/atmosphere";
import { SIM_DEFAULTS } from "../config/sim";
import { LIFECYCLE_DEFAULTS, WIND_PARAMS } from "../config/wind";
import type { DebrisStats, LightEvent } from "../core/debris/field";
import type { Phase } from "../core/wind/lifecycle";
import type { TerrainClass, TornadoState, TunnelFlow } from "../core/wind/types";
import type { GroundCover, Terrain } from "../core/terrain/roughness";
import type { HouseSpec, QueuedImpact } from "../core/damage/types";
import type { Vec2 } from "../core/math/vec";
import type { DebrisField } from "../core/debris/field";
import type { Piece } from "../core/debris/piece";
import type { DetailLaunch } from "./detailZone";

/** Everything the user can tune about the tornado and its path. */
export interface TornadoParams {
  vPeak: number;
  rMax: number;
  alpha: number;
  outerReach: number;
  inflowRatio: number;
  /** λ: the shallow inflow layer's depth over R_max (Spec 01 v4.0). */
  inflowLayer: number;
  updraftMax: number;
  overshoot: number;
  zPeak: number;
  translationSpeed: number;
  /** deg, 0 = +X, counter-clockwise from above. */
  heading: number;
  /** deg/s. */
  turnRate: number;
  rotation: 1 | -1;
  /** Terrain (Spec 17): "auto" = the roughness field built from the buildings and ground cover;
   *  a class = that class everywhere (the lab's override, tests). */
  terrain: TerrainClass | "auto";
  /** Cloud base / lifting condensation level (m). Shapes the condensation funnel. */
  cloudBase: number;
  tUp: number;
  tMature: number;
  tRope: number;
  /** Spec 11 v2.0: the parent storm's type for its winds at the ground ("off": no storm, the
   *  v2.1 environmental wind). Read only when the sim runs with `stormWinds`. */
  stormType: "off" | "LP" | "Classic" | "HP";
}

export function defaultParams(): TornadoParams {
  const w = WIND_PARAMS;
  return {
    vPeak: w.vPeak.default,
    rMax: w.rMax.default,
    alpha: w.alpha.default,
    outerReach: w.outerReach.default,
    inflowRatio: w.inflowRatio.default,
    inflowLayer: w.inflowLayer.default,
    updraftMax: w.updraftMax.default,
    overshoot: w.overshoot.default,
    zPeak: w.zPeak.default,
    translationSpeed: w.translationSpeed.default,
    heading: SIM_DEFAULTS.heading,
    turnRate: SIM_DEFAULTS.turnRate,
    rotation: 1,
    terrain: "auto",
    cloudBase: ATMOSPHERE_PARAMS.cloudBase.default,
    ...LIFECYCLE_DEFAULTS,
    stormType: "Classic",
  };
}

/** Immutable state after a physics step. */
export interface SimSnapshot {
  readonly time: number;
  readonly step: number;
  readonly tornado: TornadoState;
  /** The terrain the wind blows over now: a class, or the roughness field (Spec 17). */
  readonly terrain: Terrain;
  /** What the ground is covered with, for drawing it (Spec 17); stable while unchanged. */
  readonly groundCover: GroundCover | null;
  /** Ground damage tracks (Spec 19); read-only to callers. */
  readonly groundTrack: import("./groundTrack").GroundTrack;
  /** Cloud base height (m). */
  readonly cloudBase: number;
  readonly phase: Phase;
  /** Total lifecycle duration (s). */
  readonly lifetime: number;
  /** Increases whenever any building's damage changes. */
  readonly damageVersion: number;
  /** Count of buildings at each DOD 0–10. */
  readonly damageHistogram: readonly number[];
  /** Buildings destroyed, each on its own damage table (Spec 22 v1.15). */
  readonly destroyed: number;
  /** Debris pool stats (Spec 04). */
  readonly debris: Readonly<DebrisStats>;
  /** The storm steering the tornado (Spec 11 v2.0, SIM-15); absent on a straight track. */
  readonly storm?: StormSnapshot;
}

/** The parent storm's ground state (Spec 11 v2.0). World metres and m/s (x east, z south). */
export interface StormSnapshot {
  /** The low-level mesocyclone's ground position. */
  readonly meso: Vec2;
  /** The storm's ground velocity (steady: the Direction setting at the preset's speed). */
  readonly vel: Vec2;
  /** The tornado's offset from the mesocyclone (center = meso + offset). */
  readonly offset: Vec2;
  /** The storm's `life` through the tornado stage (0.22 formation, 0.62 occlusion, 0.9 end). */
  readonly life: number;
}

export interface SimConfig {
  /** Where the heavy-debris engine runs (Spec 04 v2.1): default in-process; a worker in the app. */
  heavy?: (seed: number, buildings: readonly import("../core/damage/types").Building[], dt: number, town: import("./mixedTown").TownId) => import("./heavyBackend").HeavyBackend;
  dt: number;
  maxFrameDt: number;
  /** Generate the neighborhood (default true). Tests of the wind alone can turn it off. */
  buildings: boolean;
  /** Trees (Spec 15): the town's (default on; off reproduces a treeless town, Phase 4–10 runs),
   *  or, for explicit houses, trees on their lots by the lot rule (default off; the lab turns
   *  them on, Spec 15 v1.5). */
  trees?: boolean;
  /** Explicit houses: the ones whose lots get trees (default all). Each lot draws its own, so
   *  leaving one out changes no other. */
  treeLots?: readonly number[];
  /** Which town stands there (Spec 05 v1.1): houses only (default: tests, the benchmark, the house
   *  calibration) or the mixed town (the app). */
  town?: import("./mixedTown").TownId;
  /** A generated town's tiles (i, j) that join at the start, in this order (tests; Spec 24, TOWN-22). */
  tilesFirst?: readonly (readonly [number, number])[];
  /** A thread that lays out a generated town's tiles ahead of the storm (the app's; default: this one does). It changes no result. */
  laying?: (town: import("./towns/townId").GeneratedId) => import("./towns/laying").Laying;
  /** Tests (TOWN-29): what the storm leaves behind of a generated town keeps all its parts at hand ("parts"), or nothing is left behind at all ("all"). */
  keepTiles?: "parts" | "all";
  /** Tests (TOWN-28): a generated town's debris map stays where it is. */
  stillMap?: boolean;
  /** Tests (TOWN-28): how far a generated town's roughness window reaches beyond what the storm can damage (m). */
  fetch?: number;
  /** Validation runs: only the houses within this circle (SIM-10). */
  area?: { x: number; z: number; radius: number };
  /** Validation runs: where the tornado starts (default: its path centered on the origin). */
  start?: { x: number; z: number };
  /** The tornado's track (Spec 08 v1.12, SIM-16): "storm" (the main sim: the storm steers it,
   *  Spec 11 v2.0) or "straight" (default: heading, speed and turn rate, as v1.11). */
  track?: "storm" | "straight";
  /** Spec 11 v2.0 (SIM-16): the storm's winds at the ground as the carried wind's far field (the
   *  app and the benchmark); off (default) is v2.1's environmental wind. */
  stormWinds?: boolean;
  /** Spec 01 v3.0 (SIM-15): suction vortices where the width-aware swirl calls for them (the app,
   *  the benchmark and the validation passes); off (default) is the single vortex, as v2.1. */
  multiVortex?: boolean;
  /** Spec 01 v4.2 (WIND-41): the dying tornado narrows to a rope first and weakens after (the app's own runs only); off (default), both
   *  together, as before. */
  ropeEnding?: boolean;
  /** Spec 04 v3.0 (Spec 08 v1.15): lofted debris carried up and downstream by the storm's winds
   *  aloft (the app and the benchmark); off (default), pieces reaching the cloud base leave as
   *  lofted and untracked, as v1.14. */
  lofting?: boolean;
  /** Validation runs: how many houses the detail zone takes (default DETAIL.maxHouses). */
  detailHouses?: number;
  /** Wind tunnel (Spec 12): these houses instead of the generated town. */
  houses?: readonly HouseSpec[];
  /** A town of the caller's own, made at each reset, instead of the generated one (SIM-19: a larger town). */
  world?: () => import("./world").World;
  /** Typed buildings (Spec 22) beside explicit `houses` (the lab, Spec 13 v1.3). */
  blocks?: readonly import("../core/blocks/types").BlockSpec[];
  /** Ground cover for the roughness field (Spec 17). Default: the town's (lawn over the
   *  neighborhood, farmland around), or farmland for explicit houses. */
  cover?: GroundCover;
  /** The lab's replay in recorded wind (Spec 17): the terrain at sim time t, replacing any other. */
  terrainAt?: (t: number) => Terrain;
  /** Wind tunnel: the flow at sim time t, replacing the tornado everywhere. */
  tunnel?: (t: number) => TunnelFlow;
  /** Wind tunnel: exactly these houses enter the detail zone (once a spot is set), each in the
   *  named physics group (default: its street row), `stripped` = with every member removed. */
  detailSet?: readonly { index: number; group?: string; stripped?: boolean }[];
  /** The lab (Spec 13): the detail set enters at the first detail step, all at once, wherever
   *  the tornado is, and never leaves. */
  detailPinned?: boolean;
  /** Benchmark timing (Spec 18): wall-clock ms per section, accumulated. Read-only: nothing in
   *  the physics reads it. */
  timing?: StepTiming;
  /** Read-only observers (Spec 08 v1.5). More can be added with `sim.observe`. */
  taps?: SimTaps;
  /** Turbulent debris dispersion (Spec 13; default on). Off: gusts held at zero (replay tests). */
  dispersion?: boolean;
  /** Detailed houses whose connection loads come back with every detail step (Spec 13, the
   *  lab's member inspector). */
  inspect?: readonly number[];
  /** Launches (Spec 12): called at every debris step before the debris moves, and at every
   *  detail step for the launches it carries. */
  inject?: {
    debris?(time: number, field: DebrisField): void;
    detail?(time: number): DetailLaunch[];
  };
}

/** Wall-clock time per section of the physics step (ms, accumulated; Spec 18). `steps` counts
 *  physics steps; `total` covers each step and the detail results applied after it. */
export interface StepTiming {
  steps: number;
  total: number;
  damage: number;
  debris: number;
  heavy: number;
  detail: number;
  /** Within `heavy` and `detail`, the engines' own time (all detail engines together): the rest of the two is what
   *  the sim's thread does to hand over the work (Spec 18 v1.13). */
  heavyEngine: number;
  detailEngine: number;
  /** The slowest detail engine of each step, summed over the steps. */
  slowest: number;
  /** Time spent during a step on what isn't the step's (the app's recorder): whoever spends it adds it here, and it is
   *  left out of every figure above. */
  aside: number;
}

export function newStepTiming(): StepTiming {
  return { steps: 0, total: 0, damage: 0, debris: 0, heavy: 0, detail: 0, heavyEngine: 0, detailEngine: 0, slowest: 0, aside: 0 };
}

/** Observers: they see what happens and must not change it. */
export interface SimTaps {
  /** An impact on a house (index into the buildings), by the town's debris field ("debris")
   *  or a detail-zone piece's hit applied in the sim ("detail"). */
  impact?(house: number, q: QueuedImpact, path: "debris" | "detail", piece: Piece | null, time: number): void;
  /** A connection failure in a detailed house, as the sim receives it. */
  detailFailure?(house: number, f: { label: string; load: number; capacity: number; mph: number; con?: number }, time: number): void;
  /** After every debris step (`time` = the step's start), once the debris has moved (Spec 13). */
  debrisStep?(time: number): void;
  /** A debris piece left the pool for good: lofted above the cloud base or off the map. */
  debrisGone?(piece: Piece, why: "lofted" | "leftMap", time: number): void;
  /** Spec 04 v3.0: a lofted piece back in the active pool, carried off the map while aloft, or
   *  untracked (the aloft pool full). */
  debrisAloft?(piece: Piece, why: "returned" | "leftMap" | "untracked", time: number): void;
  /** Spec 04 v3.2: a light piece (paper, insulation) born, untracked, lofted, held or released at
   *  a house, come to rest, or off the map. */
  debrisLight?(piece: Piece, why: LightEvent, time: number): void;
  /** After every physics step, once its snapshot is made (Spec 16's storm recorder). */
  step?(): void;
  /** A new run has begun: its town stands, nothing has stepped yet. */
  reset?(): void;
}

export interface SimFrame {
  prev: SimSnapshot;
  curr: SimSnapshot;
  /** Fraction of a step left in the accumulator, for render interpolation. In [0, 1). */
  alpha: number;
}
