/**
 * The calibration setting for typed buildings (Spec 22): each type at its own sites in the mixed
 * town, over the town's intact roughness, passed by the EF1–EF5 presets as Spec 03's houses are.
 */
import { BLOCK_TYPES, BUILDING_KINDS } from "../config/blockTypes";
import type { BlockCapacities, BlockTypeId, BuildingKind } from "../config/blockTypes";
import { CALIBRATION } from "../config/buildings";
import type { ConstructionClass } from "../config/buildings";
import { DAMAGE_INDICATORS } from "../config/damageIndicators";
import { createBlockBuilding, shareWalls } from "../core/blocks/damage";
import { buildingSpecs, isLead } from "../core/blocks/layout";
import { blockTornadoPass } from "../core/blocks/passes";
import { kmMedian } from "../core/damage/steadyRamp";
import type { RoughnessField, Terrain } from "../core/terrain/roughness";
import { sampleTownPassCase } from "./calibrationTown";
import type { ReachSample } from "./calibrationTown";
import { coverOf } from "./mixedTown";
import { createRng } from "./rng";
import { TownRoughness } from "./terrain";
import { createWorld } from "./world";
import type { World } from "./world";

let cached: { terrain: RoughnessField; world: World } | null = null;
export function mixedCalibrationTown(): { terrain: RoughnessField; world: World } {
  if (cached) return cached;
  const seed = CALIBRATION.townSeed;
  const world = createWorld(seed, true, undefined, undefined, undefined, undefined, "mixed");
  return (cached = { world, terrain: new TownRoughness(coverOf("mixed", seed, world.paving), world.buildings, world.trees?.specs, world.blocks).field });
}

/** `n` buildings of a kind at its sites, each passed by a random preset tornado: per DOD, the
 *  10 m open-terrain wind at first reach (censored at the pass's peak). */
export function blockPassSamples(kind: BuildingKind, n: number, seed: number, cls: ConstructionClass = "standard", caps?: Partial<Record<BlockTypeId, BlockCapacities>>, stride = 1): ReachSample[][] {
  // (A farm building stands in open country, whichever way its farm looks: Spec 25.)
  const { farm: barn, round } = BLOCK_TYPES[BUILDING_KINDS[kind][0]];
  const farm = !!barn || !!round;
  const { terrain, world } = farm ? { terrain: "open" as Terrain, world: null } : mixedCalibrationTown();
  // (The mixed town has no old brick buildings: they are passed where its main street stands.)
  const type = kind === "oldBrick" ? "lowRise" : BUILDING_KINDS[kind][0];
  const sites: readonly { x: number; z: number; yaw: number }[] = !world ? Array.from({ length: 16 }, (_, k) => ({ x: 0, z: 0, yaw: (k * Math.PI) / 8 })) : world.blocks.filter((b) => b.type === type && isLead(b));
  const rng = createRng(seed);
  const samples: ReachSample[][] = [];
  for (let i = 0; i < n; i++) {
    const s = sites[Math.floor(rng() * sites.length)]!;
    const specs = buildingSpecs(kind, i, rng, s.x, s.z, s.yaw, cls);
    // (The table's bins are empty ones, and those it has in the wind of its second row are bolted down.)
    if (round?.kind === "bin") for (const k of specs) Object.assign(k, { fill: 0, unbolted: undefined });
    const b = specs.map((k) => createBlockBuilding(k, caps?.[k.type]));
    shareWalls(b);
    const c = sampleTownPassCase(rng);
    const r = blockTornadoPass(b, c.state, terrain, c.offset, stride);
    for (let d = 1; d <= DAMAGE_INDICATORS[b[0]!.di].rows.length; d++)
      (samples[d] ??= []).push(Number.isFinite(r.first[d]!) ? { t: r.first[d]!, observed: true } : { t: r.peak10Mph, observed: false });
  }
  return samples;
}

/** Median 10 m open-terrain wind (mph) at first reaching each DOD; index = DOD. */
export const blockMedians = (...a: Parameters<typeof blockPassSamples>): number[] => blockPassSamples(...a).map((s) => (s ? kmMedian(s) : 0));
