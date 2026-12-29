/// <reference lib="webworker" />
/**
 * Web Worker running the heavy-debris engine (Spec 04 v2.1). It rebuilds the same town from the
 * seed (generation is deterministic), then processes steps in order.
 */
import { workerBlocks } from "./blockColliders";
import { townHouses } from "./mixedTown";
import type { HandTownId } from "./mixedTown";
import { isGenerated } from "./towns/townId";
import { wholeTown } from "./towns/whole";
import { townVehicles } from "./vehicles";
import { layoutHouses, layTown } from "./world";
import type { FromHeavyWorker, ToHeavyWorker } from "./heavyBackend";
import { HeavyEngine } from "./heavyEngine";
import { initRapier } from "./structureWorld";

let engine: HeavyEngine | null = null;
let queue: (ToHeavyWorker & { epoch: number })[] = [];
let ready = false;

const post = (m: FromHeavyWorker & { epoch?: number }, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

function handle(m: ToHeavyWorker & { epoch: number }): void {
  if (m.type === "reset") {
    engine?.dispose();
    const { town } = m;
    if (!m.houses && isGenerated(town)) {
      // (Its tiles come with the steps.)
      engine = new HeavyEngine([], m.dt, [], null, wholeTown(town));
      return;
    }
    const hand = town as HandTownId | undefined;
    const houses = m.houses ? layoutHouses(m.seed, m.houses) : townHouses(m.seed, hand).buildings;
    const blocks = workerBlocks({ ...m, town: hand });
    engine = new HeavyEngine(houses, m.dt, blocks, m.houses ? null : townVehicles(m.seed, hand, houses, blocks));
    return;
  }
  if (!engine) return;
  try {
    const result = engine.step(m.step);
    post({ type: "result", result, epoch: m.epoch }, [result.poses.buffer, ...(result.vehicles ? [result.vehicles.buffer] : []), ...(result.dents ? [result.dents.buffer] : [])]);
  } catch (e) {
    post({ type: "error", message: (e as Error).message });
  }
}

self.onmessage = (e: MessageEvent<ToHeavyWorker & { epoch: number }>) => {
  if (!ready) {
    queue.push(e.data);
    return;
  }
  handle(e.data);
};

initRapier().then(() => {
  ready = true;
  for (const m of queue) handle(m);
  queue = [];
  post({ type: "ready" });
});
