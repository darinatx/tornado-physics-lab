import type { TownId } from "../src/sim/mixedTown";
import { createWorld } from "../src/sim/world";
import type { World } from "../src/sim/world";

const built = new Map<string, World>();

/**
 * A town built once per test file, for the tests that only read it: building one takes about a second. A test that
 * changes a building, a tree or a pole builds its own with `createWorld`.
 */
export function sharedTown(town: TownId, seed = 1): World {
  const k = `${town} ${seed}`;
  let w = built.get(k);
  if (!w) built.set(k, (w = createWorld(seed, true, undefined, undefined, undefined, undefined, town)));
  return w;
}
