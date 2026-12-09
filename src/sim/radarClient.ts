/**
 * Spec 20 (RADAR-11): hands radar scans to a worker, one at a time. A scan asked for while one is
 * running waits, and a newer one replaces it (the scope shows the latest state, never a backlog).
 * The main thread only copies the grids it sends (the storm keeps refilling its own).
 */
import { radarPixels, type RadarScan } from "../core/radar/products";

export interface RadarJob { id: number; scan: RadarScan }
export interface RadarResult { id: number; px: Uint8ClampedArray }

/** What the client needs of a worker (a real Worker, or a stand-in in tests). */
export interface RadarWorkerLike {
  postMessage(m: RadarJob): void;
  onmessage: ((e: MessageEvent<RadarResult>) => void) | null;
  terminate(): void;
}

export interface RadarClient {
  /** Ask for a scan; `done` gets the scope's pixels and the scan they show. */
  request(scan: RadarScan, done: (px: Uint8ClampedArray, scan: RadarScan) => void): void;
  readonly busy: boolean;
  dispose(): void;
}

const defaultWorker = (): RadarWorkerLike | null =>
  typeof Worker === "undefined" ? null : (new Worker(new URL("./radarWorker.ts", import.meta.url), { type: "module" }) as unknown as RadarWorkerLike);

/** Copy what the storm keeps refilling, so the worker gets a snapshot. */
function snapshot(scan: RadarScan): RadarScan {
  return {
    ...scan,
    echo: scan.echo.slice(),
    slot: scan.slot?.slice(),
    debris: scan.debris ? { ...scan.debris, grid: scan.debris.grid.slice() } : undefined,
  };
}

export function createRadarClient(make: () => RadarWorkerLike | null = defaultWorker): RadarClient {
  const worker = make();
  let nextId = 1;
  let running: { id: number; scan: RadarScan; done: (px: Uint8ClampedArray, scan: RadarScan) => void } | null = null;
  let waiting: { scan: RadarScan; done: (px: Uint8ClampedArray, scan: RadarScan) => void } | null = null;
  const start = (scan: RadarScan, done: (px: Uint8ClampedArray, scan: RadarScan) => void): void => {
    running = { id: nextId++, scan, done };
    worker!.postMessage({ id: running.id, scan });
  };
  if (worker)
    worker.onmessage = (e) => {
      const r = running;
      if (!r || e.data.id !== r.id) return;
      running = null;
      r.done(e.data.px, r.scan);
      if (waiting) {
        const w = waiting;
        waiting = null;
        start(w.scan, w.done);
      }
    };
  return {
    request(scan, done) {
      const snap = snapshot(scan);
      // no worker (tests, old browsers): scan here
      if (!worker) return done(radarPixels(snap), snap);
      if (running) waiting = { scan: snap, done };
      else start(snap, done);
    },
    get busy() {
      return running !== null;
    },
    dispose() {
      worker?.terminate();
      running = waiting = null;
    },
  };
}
