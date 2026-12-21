/// <reference lib="webworker" />
/**
 * Web Worker running the whole sim (Spec 08 v1.11): the loop, damage and light debris here; the
 * heavy-debris and detail-zone engines in workers it starts, as the main thread used to. Posts
 * a frame after every advance for the main thread's mirror (simMirror.ts).
 */
import { createWorkerBackend } from "./detailBackend";
import { createWorkerHeavy } from "./heavyBackend";
import { createSim } from "./loop";
import { APP_TOWN } from "./mixedTown";
import type { SpecDoc } from "./report/specDocs";
import { SimHost, transferables } from "./simMirror";
import type { FromHost, ToHost } from "./simMirror";
import { hostServices } from "./simServices";
import type { RecorderOptions } from "./stormRecord";
import { initRapier } from "./structureWorld";

export interface SimWorkerInit {
  type: "init";
  specs: readonly SpecDoc[];
  recorder: RecorderOptions;
}

let host: SimHost | null = null;
const queue: ToHost[] = [];

const post = (m: FromHost | { type: "error"; message: string }) => (self as unknown as Worker).postMessage(m, "epoch" in m ? transferables(m) : []);

function handle(m: ToHost): void {
  try {
    const r = host!.handle(m);
    if (r) post(r);
  } catch (e) {
    post({ type: "error", message: (e as Error).stack ?? (e as Error).message });
  }
}

self.onmessage = async (e: MessageEvent<ToHost | SimWorkerInit>) => {
  const m = e.data;
  if (m.type === "init") {
    await initRapier();
    const sim = createSim({ town: APP_TOWN, heavy: (seed, _buildings, dt, town) => createWorkerHeavy(seed, dt, undefined, town), track: "storm", stormWinds: true, multiVortex: true, lofting: true }, undefined, {}, (seed, buildings, town) => createWorkerBackend(seed, buildings, undefined, undefined, town));
    host = new SimHost(sim, hostServices(sim, { specs: m.specs, recorder: m.recorder }));
    post(host.frame());
    for (const q of queue.splice(0)) handle(q);
    return;
  }
  if (!host) queue.push(m);
  else handle(m);
};
