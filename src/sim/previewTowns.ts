/**
 * Towns the app can show beside the two of Spec 05 while generated ones are being built (Spec 24): four square miles of homes by age
 * (Slice B's preview), and four mixed towns side by side for the cost of a large town (Slice A's; Spec 08, SIM-19).
 */
import { createBlocks } from "../core/blocks/damage";
import type { Paved } from "../core/terrain/paving";
import type { GroundCover } from "../core/terrain/roughness";
import { CITY, neighborhoodOf } from "./city";
import { coverOf, mixedTownPlan } from "./mixedTown";
import type { HandTownId, TownId } from "./mixedTown";
import { agesCover, agesTown } from "./towns/ages";
import { isGenerated } from "./towns/townId";
import type { TownLayout } from "./world";

type PreviewId = "ages" | "four";
export const isPreview = (town: TownId | undefined): town is PreviewId => town === "ages" || town === "four";

/** A preview town's layout. `lay`: how a mixed town is laid. */
export function previewTown(seed: number, town: PreviewId, lay: (seed: number) => TownLayout, withTrees = true): TownLayout {
  return town === "ages" ? agesTown(seed, withTrees) : fourTowns(seed, lay);
}

/** Any town's ground cover. */
export function townCoverOf(town: TownId, seed: number, paving?: Paved | null): GroundCover {
  if (town === "ages") return agesCover(seed);
  if (isGenerated(town)) return { base: "farmland", rects: [], cells: { x0: 0, z0: 0, size: 1, n: 0, lawn: new Uint8Array(0) } };
  if (town !== "four") return coverOf(town, seed, paving);
  // (The streets of the first of them only: their lookup is one grid's.)
  const one = coverOf("mixed", seed, paving);
  const E = CITY.extent;
  const at = [0, 1, 2, 3].map((k) => ({ dx: (k % 2) * E, dz: Math.floor(k / 2) * E }));
  return { ...one, rects: at.flatMap(({ dx, dz }) => one.rects.map((r) => ({ ...r, x0: r.x0 + dx, x1: r.x1 + dx, z0: r.z0 + dz, z1: r.z1 + dz }))) };
}

/** A town of 4 times the area: the mixed town, and three more of it to the east, the south and between. */
export function fourTowns(seed: number, lay: (seed: number) => TownLayout): TownLayout {
  const E = CITY.extent;
  const towns = [0, 1, 2, 3].map((k) => {
    const t = lay(seed);
    const dx = (k % 2) * E;
    const dz = Math.floor(k / 2) * E;
    const move = <T extends { x: number; z: number }>(o: T): T => Object.assign(o, { x: o.x + dx, z: o.z + dz });
    const id = k * 1_000_000;
    for (const b of t.hood.buildings) move(b).id += id;
    // (Built where they stand: a typed building keeps the places its wind is sampled at.)
    const blocks = createBlocks(mixedTownPlan(seed).blocks.map((b) => move({ ...b, id: b.id + id, ...(b.group !== undefined ? { group: b.group + id } : {}) })));
    // Its trees; of the open country's round it, those that no other town stands on.
    const own = (x: number, z: number) => Math.abs(x - dx) <= E / 2 && Math.abs(z - dz) <= E / 2;
    const town = (x: number, z: number) => x >= -E / 2 && x <= 1.5 * E && z >= -E / 2 && z <= 1.5 * E;
    return {
      ...t,
      blocks,
      trees: t.trees!.map((o) => move({ ...o })).filter((o) => own(o.x, o.z) || !town(o.x, o.z)),
      poles: t.poles!.map((o) => move({ ...o, line: o.line + k * 1000 })),
      vehicles: t.vehicles!.map((o) => move({ ...o, ...(o.house !== undefined ? { house: o.house + id } : {}) })),
    } satisfies TownLayout;
  });
  const all = <T extends { id: number }>(f: (t: (typeof towns)[number]) => T[]) => towns.flatMap(f).map((o, id) => ({ ...o, id }));
  return {
    hood: neighborhoodOf(towns.flatMap((t) => t.hood.buildings)),
    blocks: towns.flatMap((t) => t.blocks),
    paving: towns[0]!.paving,
    trees: all((t) => t.trees),
    poles: all((t) => t.poles),
    vehicles: all((t) => t.vehicles),
  };
}
