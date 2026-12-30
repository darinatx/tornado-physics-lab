/** What an EF4 wedge costs a step over a chosen place of a generated town (Spec 24, TOWN-18 and TOWN-24), each run in a process of its own, one after the other. */
import { minOfRuns, runScene } from "../../src/bench/bench";
import type { SceneResult } from "../../src/bench/bench";
import { PRESETS } from "../../src/config/presets";
import { initRapier } from "../../src/sim/structureWorld";
import { TILE } from "../../src/config/towns";
import type { GeneratedId } from "../../src/sim/towns/townId";
import { wholeTown } from "../../src/sim/towns/whole";
import type { TownTile } from "../../src/sim/towns/whole";
import { runAll } from "./streetPass";

export interface TownCost {
  cost: true;
  town: GeneratedId;
  heading: number;
  /** Where its core gets to after 25 s, in the middle of what is timed (m, in the world). */
  focus: { x: number; z: number };
  /** The town ends this far from there (m): tiles beyond it have roads only. */
  ends?: number;
}

export async function townCostOf(o: TownCost): Promise<SceneResult> {
  await initRapier();
  if (o.ends) {
    const w = wholeTown(o.town);
    const real = w.tile.bind(w);
    const bare = new Map<string, TownTile>();
    const c = w.at(o.focus.x, o.focus.z);
    const n = Math.ceil(o.ends / TILE);
    w.tile = (i, j) => {
      if (Math.max(Math.abs(i - c.i), Math.abs(j - c.j)) <= n) return real(i, j);
      const k = `${i},${j}`;
      const t = real(i, j);
      return bare.get(k) ?? bare.set(k, { ...t, homes: [], blocks: [], sheds: [], trees: [], poles: [], cars: [] }).get(k)!;
    };
  }
  const params = { ...PRESETS.find((p) => p.id === "ef4-wedge")!.params, tUp: 0, tMature: 600, tRope: 0, heading: o.heading };
  return runScene({ id: `${o.town} ${o.heading}${o.ends ? " cut" : ""}`, label: "", town: o.town, seed: 1, params, focus: o.focus, detail: false });
}

/** The least of `runs` rounds for each, taken in turns so that load lands on all alike. */
export async function townCosts(list: readonly TownCost[], runs = 2, stop?: AbortSignal): Promise<SceneResult[]> {
  const all: SceneResult[][] = list.map(() => []);
  for (let r = 0; r < runs; r++) (await runAll<SceneResult>(list, stop, 1)).forEach((x, i) => all[i]!.push(x));
  return all.map(minOfRuns);
}
