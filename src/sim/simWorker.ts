/// <reference lib="webworker" />
/**
 * Web Worker running the whole sim (Spec 08 v1.11): the loop, damage and light debris here; the
 * heavy-debris engine in a worker it starts, as the main thread used to. No detail engine: the
 * storm's houses all run on the component model (Spec 09 v0.32). Posts
 * a frame after every advance for the main thread's mirror (simMirror.ts).
 */
import { createWorkerHeavy } from "./heavyBackend";
import { createSim } from "./loop";
import { APP_TOWN } from "./mixedTown";
import type { SpecDoc } from "./report/specDocs";
import { SimHost, transferables } from "./simMirror";
import type { FromHost, ToHost } from "./simMirror";
import { hostServices } from "./simServices";
import type { RecorderOptions } from "./stormRecord";
import { initRapier } from "./structureWorld";
import type { TownId } from "./mixedTown";
import { threadLaying } from "./towns/laying";
import type { TornadoParams } from "./types";

export interface SimWorkerInit {
  type: "init";
  specs: readonly SpecDoc[];
  recorder: RecorderOptions;
  /** The frame test's storm (Spec 18, BENCH-11): this seed and tornado from this point on a straight track, as in the benchmark. */
  run?: { seed: number; start: { x: number; z: number }; params: Partial<TornadoParams>; town?: TownId };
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
    const { run } = m;
    const sim = createSim(
      { town: run?.town ?? APP_TOWN, heavy: (seed, _buildings, dt, town) => createWorkerHeavy(seed, dt, undefined, town), laying: (town) => threadLaying(town), ...(run ? { track: "straight", start: run.start } : { track: "storm" }), stormWinds: true, multiVortex: true, lofting: true, ropeEnding: !run },
      run?.seed,
      run?.params ?? {},
    );
    host = new SimHost(sim, hostServices(sim, { specs: m.specs, recorder: m.recorder, untilSettled: !run }));
    post(host.frame());
    for (const q of queue.splice(0)) handle(q);
    return;
  }
  if (!host) queue.push(m);
  else handle(m);
};
