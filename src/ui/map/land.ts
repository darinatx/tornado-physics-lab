/** What the land is for at a place of a town's map (Spec 24, Slice F): downtown's blocks and the shops round it by blocks, everything else by the plan's pieces. */
import { USE } from "../../config/towns";
import type { Use } from "../../config/towns";
import type { TownMapData } from "../../sim/towns/mapData";

const known = new WeakMap<TownMapData, Map<number, Use>>();
const key = (u: number, v: number) => (v + 2048) * 4096 + u + 2048;
/** The blocks the map knows by themselves: downtown's and, of a medium city, the old ones round it with shops. */
function blocksOf(t: TownMapData): Map<number, Use> {
  let m = known.get(t);
  if (!m) {
    known.set(t, (m = new Map()));
    const b = t.old.blocks;
    for (let k = 0; k < b.length; k += 3) m.set(key(b[k]!, b[k + 1]!), b[k + 2] ? USE.downtown : USE.shops);
  }
  return m;
}
export function landAt(t: TownMapData, x: number, z: number): Use {
  const { old } = t;
  const own = blocksOf(t).get(key(Math.floor((x - old.x) / old.w), Math.floor((z - old.z) / old.d)));
  if (own !== undefined) return own;
  const [i, j] = [Math.floor((x - t.x0) / t.c), Math.floor((z - t.z0) / t.c)];
  return i < 0 || j < 0 || i >= t.n || j >= t.n ? USE.none : (t.use[j * t.n + i] as Use);
}
/** Its downtown blocks, by their places on their grid. */
export function downtownBlocks(t: TownMapData): [u: number, v: number][] {
  return Array.from({ length: t.old.blocks.length / 3 }, (_, k) => 3 * k).flatMap((k): [number, number][] => (t.old.blocks[k + 2] ? [[t.old.blocks[k]!, t.old.blocks[k + 1]!]] : []));
}
/** One of them as a box. */
export const blockBox = (t: TownMapData, u: number, v: number) => ({ x0: t.old.x + u * t.old.w, z0: t.old.z + v * t.old.d, x1: t.old.x + (u + 1) * t.old.w, z1: t.old.z + (v + 1) * t.old.d });
