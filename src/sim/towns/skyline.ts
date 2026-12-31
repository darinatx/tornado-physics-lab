/**
 * The high-rises of a downtown (Spec 24, How a town is made, step 5; TOWN-37): how many, how tall and where, from the plan alone, so that the map shows the
 * very ones that stand there.
 */
import { SKYLINE, TILE, TOWN_STREETS as T, USE } from "../../config/towns";
import { downtownOf } from "./downtown";
import { draws, FOR } from "./draws";
import { TYPE_NO } from "./highways";
import type { TownPlan } from "./plan";

/** One of them, in the plan's coordinates: the middle of its footprint, its width along x and depth along z (m). */
export interface HighRise {
  x: number;
  z: number;
  w: number;
  d: number;
  stories: number;
  /** The piece of land it stands on, and which block of its tile: from the west, from the north. */
  cell: number;
  block: [number, number];
}

const known = new WeakMap<TownPlan, HighRise[]>();
/** Tallest first. (Medium cities' so far; metros' come with slice G.) */
export function skylineOf(p: TownPlan): HighRise[] {
  let list = known.get(p);
  if (!list) known.set(p, (list = p.type === "medium" ? made(p, SKYLINE.medium) : []));
  return list;
}

function made(p: TownPlan, S: (typeof SKYLINE)["medium"]): HighRise[] {
  const r = draws(p.number, FOR.skyline, TYPE_NO[p.type]);
  const [count, top] = [r.int(S.count[0], S.count[1]), r.int(S.top[0], S.top[1])];
  const mid = p.centers.find((o) => o.main)!;
  // An old grid's blocks: the long way north and south where its long streets run east and west.
  const [bw, bd] = p.number % 2 === 1 ? [T.blockLong, T.blockShort] : [T.blockShort, T.blockLong];
  const down = downtownOf(p)!;
  const all: (Omit<HighRise, "stories"> & { far: number })[] = [];
  const cells = p.cells.filter((k) => p.use[k] === USE.downtown).sort((a, b) => a - b);
  for (const cell of cells) {
    const [cx, cz] = [p.x0 + (cell % p.n) * p.c, p.z0 + Math.floor(cell / p.n) * p.c];
    const [tx, tz] = [p.x0 + Math.floor((cx - p.x0) / TILE + 1e-6) * TILE, p.z0 + Math.floor((cz - p.z0) / TILE + 1e-6) * TILE];
    for (let b = 0; b < Math.round(p.c / bd); b++)
      for (let a = 0; a < Math.round(p.c / bw); a++) {
        const block: [number, number] = [Math.round((cx - tx) / bw) + a, Math.round((cz - tz) / bd) + b];
        const [w, d] = [r.in(S.width[0], S.width[1]), r.in(S.depth[0], S.depth[1])];
        // At one of its corners, on whole meters of its streets.
        const [u, v] = [r.is(0.5) ? 1 : -1, r.is(0.5) ? 1 : -1];
        const front = (k: number, side: number, step: number) => ((k + (side > 0 ? 1 : 0)) % Math.round(TILE / step) === 0 ? S.behindMain : S.behind);
        const x = tx + (block[0] + 0.5) * bw + u * (bw / 2 - front(block[0], u, bw) - w / 2);
        const z = tz + (block[1] + 0.5) * bd + v * (bd / 2 - front(block[1], v, bd) - d / 2);
        const far = (Math.hypot(x - mid.x, z - mid.z) + 60) * r.in(S.off[0], S.off[1]);
        // (On downtown's own blocks only: its outline is by blocks.)
        if (down.at(x, z)?.core) all.push({ x, z, w, d, cell, block, far });
      }
  }
  all.sort((a, b) => a.far - b.far);
  // One in each quarter round the middle first, then wherever they stand nearest.
  const first = cells.map((k) => all.find((o) => o.cell === k)!);
  const rest = all.filter((o) => !first.includes(o)).slice(0, Math.max(0, count - first.length));
  return [...first, ...rest]
    .sort((a, b) => a.far - b.far)
    .map(({ far: _, ...o }, i, l) => ({ ...o, stories: Math.round(S.low + (top - S.low) * (i + 1) ** -S.bend * (1 - i / (l.length + 1))) }));
}
