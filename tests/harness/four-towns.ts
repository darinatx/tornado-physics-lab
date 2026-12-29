/** A town of 4 times the area (Spec 08, SIM-19): the mixed town, and three more of it to the east, the south and between. */
import { createBlocks } from "../../src/core/blocks/damage";
import { CITY, neighborhoodOf } from "../../src/sim/city";
import { mixedTownPlan } from "../../src/sim/mixedTown";
import { layTown, worldOf } from "../../src/sim/world";
import type { TownLayout, World } from "../../src/sim/world";

function layout(seed: number): TownLayout {
  const E = CITY.extent;
  const towns = [0, 1, 2, 3].map((k) => {
    const t = layTown(seed, true, undefined, undefined, undefined, undefined, "mixed");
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

export const fourTowns = (seed = 1): World => worldOf(layout(seed));
