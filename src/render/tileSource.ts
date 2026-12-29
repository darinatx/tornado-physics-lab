/** Where a generated town's tiles come from: threads of their own in the app, this one in tests. */
import { TOWN_VIEW } from "../config/render";
import { wholeTown } from "../sim/towns/whole";
import type { GeneratedId } from "../sim/towns/townId";
import { TilePacker } from "./tilePack";
import type { Pack, TownHead } from "./tilePack";
import type { TileAsk, ToTileWorker } from "./tileWorker";

export interface TileSource {
  /** What has to be known first; null until it is there. */
  readonly head: TownHead | null;
  /** Can another tile be asked for now? */
  readonly free: boolean;
  ask(what: TileAsk): void;
  /** The next finished one. */
  take(): Pack | undefined;
  dispose(): void;
}

/** Threads, each with a plan of its own. */
export function threadSource(town: GeneratedId, make: () => Worker = () => new Worker(new URL("./tileWorker.ts", import.meta.url), { type: "module" })): TileSource {
  const done: Pack[] = [];
  let head: TownHead | null = null;
  const threads = Array.from({ length: TOWN_VIEW.threads }, (_, k) => {
    const o = { worker: make(), asked: 0 };
    o.worker.onmessage = (e: MessageEvent<Pack | TownHead>) => {
      if (e.data.kind === "head") {
        head = e.data;
        return;
      }
      o.asked--;
      done.push(e.data);
    };
    o.worker.onerror = (e) => console.error("tile worker:", e.message);
    o.worker.postMessage({ kind: "town", town, head: k === 0 } satisfies ToTileWorker);
    return o;
  });
  const idle = () => threads.reduce((a, b) => (b.asked < a.asked ? b : a));
  return {
    get head() {
      return head;
    },
    get free() {
      return idle().asked < TOWN_VIEW.asked;
    },
    ask(what) {
      const o = idle();
      o.asked++;
      o.worker.postMessage(what satisfies ToTileWorker);
    },
    take: () => done.shift(),
    dispose() {
      for (const o of threads) o.worker.terminate();
    },
  };
}

/** In this thread, as they are taken: for tests. */
export function directSource(town: GeneratedId): TileSource {
  const packer = new TilePacker(wholeTown(town));
  const asked: TileAsk[] = [];
  return {
    head: packer.head(),
    get free() {
      return asked.length < TOWN_VIEW.asked * TOWN_VIEW.threads;
    },
    ask: (what) => void asked.push(what),
    take() {
      const a = asked.shift();
      return a && packer.make(a);
    },
    dispose() {},
  };
}
