/**
 * Tiles laid out ahead of the storm by a thread of their own (Spec 24, Slice C). When one arrives changes nothing but who did the work: a tile is the
 * same whoever lays it out (TOWN-21), and one that is needed before it is here the sim lays out itself.
 */
import type { LaidTile, ToLayWorker } from "./layWorker";
import type { GeneratedId } from "./townId";

export interface Laying {
  /** Lay out the tile of this key, if it hasn't been asked for lately. */
  ask(key: number): void;
  /** The next finished one. */
  take(): LaidTile | undefined;
  dispose(): void;
}

/** Tiles asked for and not taken yet, at most. */
const ASKED = 4;

export function threadLaying(town: GeneratedId, make: () => Worker = () => new Worker(new URL("./layWorker.ts", import.meta.url), { type: "module" })): Laying {
  const worker = make();
  const done: LaidTile[] = [];
  const asked = new Set<number>();
  worker.onmessage = (e: MessageEvent<LaidTile>) => void done.push(e.data);
  worker.onerror = (e) => console.error("tiles ahead:", e.message);
  worker.postMessage({ town } satisfies ToLayWorker);
  return {
    ask(key) {
      if (asked.size >= ASKED || asked.has(key)) return;
      asked.add(key);
      worker.postMessage({ key } satisfies ToLayWorker);
    },
    take() {
      const t = done.shift();
      if (t) asked.delete(t.key);
      return t;
    },
    dispose: () => worker.terminate(),
  };
}
