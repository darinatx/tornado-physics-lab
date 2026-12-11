/**
 * Detail level 2 parts of a house (Spec 14): which components it has and their sizes, drawn once
 * from the house's own seed, so the component model, the detail zone and the lab build the same
 * house (HSE-14). Pure: no Three.js, no shared random stream.
 */
import { LEVEL2, PORCH } from "../../config/structure";
import type { HouseSpec, Lot } from "../damage/types";

export interface HouseFeatures {
  truss: boolean;
  /** Front porch: width along the front wall, depth out from it (m), or null. */
  porch: { width: number; depth: number } | null;
  chimney: boolean;
  /** Brick veneer instead of vinyl siding on the walls (gable ends keep siding). */
  veneer: boolean;
  gutters: boolean;
  condenser: boolean;
  fence: boolean;
}

/** Default lot when a spec has none: the town's (Spec 05: 23 m frontage, 47.5 m deep, house
 *  centre 13 m back from the street). */
export const DEFAULT_LOT: Lot = { x0: -11.5, x1: 11.5, z0: -13, z1: 34.5 };

export function lotOf(spec: Pick<HouseSpec, "lot">): Lot {
  return spec.lot ?? DEFAULT_LOT;
}

/** mulberry32 on the house's own seed, mixed first (murmur3 finalizer) so that neighbouring
 *  seeds' streams are independent. */
export function rngFor(seed: number): () => number {
  let h = (seed ^ 0x14a7c3d5) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The house's level 2 parts (Spec 14), from its draw seed (explicit layouts) or its id. */
export function houseFeatures(spec: Pick<HouseSpec, "id" | "drawSeed" | "width" | "depth" | "lot">): HouseFeatures {
  const rng = rngFor(spec.drawSeed ?? spec.id);
  const S = LEVEL2.share;
  const has = (p: number) => rng() < p;
  const truss = has(S.truss);
  const porch = has(S.porch);
  const porchW = PORCH.width[0] + rng() * (PORCH.width[1] - PORCH.width[0]);
  const porchD = PORCH.depth[0] + rng() * (PORCH.depth[1] - PORCH.depth[0]);
  const chimney = has(S.chimney);
  const veneer = has(S.veneer);
  const gutters = has(S.gutters);
  const condenser = has(S.condenser);
  // A fence needs a side yard to return to the house through (and a back yard).
  const lot = lotOf(spec);
  const roomy = Math.min(-spec.width / 2 - lot.x0, lot.x1 - spec.width / 2) > 1.5 && lot.z1 - spec.depth / 2 > 4;
  const fence = has(S.fence) && roomy;
  return { truss, porch: porch ? { width: porchW, depth: porchD } : null, chimney, veneer, gutters, condenser, fence };
}
