/**
 * Spec 20 (RADAR-11): hands radar scans to a worker, one at a time. A scan asked for while one is
 * running waits, and a newer one replaces it (the scope shows the latest state, never a backlog).
 * The main thread only copies the grids it sends (the storm keeps refilling its own).
 *
 * A request can also ask the worker for the storm's rain grid at a time (`gridT`): it computes the
 * grid (precipGrid, ~60 ms; on the main thread it stalled a frame every update), scans that echo
 * and returns the grids with the pixels, for the storm to use (Spec 20 v1.2).
 */
import { radarPixels, type RadarScan } from "../core/radar/products";
import { PGRID, precipGrid } from "../core/storm";

/** The storm's rain grids (PGRID): visible rain, clear slot, and the echo the radar sees. */
export interface RainGrids { rain: Float32Array; slot: Float32Array; echo: Float32Array }
export interface RadarJob { id: number; scan: RadarScan; gridT?: number }
export interface RadarResult { id: number; px: Uint8ClampedArray; grids?: RainGrids }
type Done = (px: Uint8ClampedArray, scan: RadarScan, grids?: RainGrids) => void;

/** What the client needs of a worker (a real Worker, or a stand-in in tests). */
export interface RadarWorkerLike {
  postMessage(m: RadarJob): void;
  onmessage: ((e: MessageEvent<RadarResult>) => void) | null;
  terminate(): void;
}

export interface RadarClient {
  /** Ask for a scan; `done` gets the scope's pixels and the scan they show. With `gridT`, the rain
   *  grid at that time is computed first (the scan's echo and slot are then ignored) and returned. */
  request(scan: RadarScan, done: Done, gridT?: number): void;
  readonly busy: boolean;
  dispose(): void;
}

/** The worker's job (also run here when there is no worker). Fills in the scan's echo and slot
 *  when it makes the grid. */
export function runRadarJob(job: RadarJob): RadarResult {
  let grids: RainGrids | undefined;
  if (job.gridT !== undefined) {
    const n = PGRID.n * PGRID.n;
    grids = { rain: new Float32Array(n), slot: new Float32Array(n), echo: new Float32Array(n) };
    precipGrid(job.scan.st, job.gridT, grids.rain, grids.slot, grids.echo);
    job.scan.echo = grids.echo;
    job.scan.slot = grids.slot;
  }
  return { id: job.id, px: radarPixels(job.scan), grids };
}

const defaultWorker = (): RadarWorkerLike | null =>
  typeof Worker === "undefined" ? null : (new Worker(new URL("./radarWorker.ts", import.meta.url), { type: "module" }) as unknown as RadarWorkerLike);

/** Copy what the storm keeps refilling, so the worker gets a snapshot (not the grids it will make). */
function snapshot(scan: RadarScan, grid: boolean): RadarScan {
  return {
    ...scan,
    echo: grid ? new Float32Array(0) : scan.echo.slice(),
    slot: grid ? undefined : scan.slot?.slice(),
    debris: scan.debris ? { ...scan.debris, grid: scan.debris.grid.slice() } : undefined,
  };
}

export function createRadarClient(make: () => RadarWorkerLike | null = defaultWorker): RadarClient {
  const worker = make();
  let nextId = 1;
  let running: { id: number; scan: RadarScan; done: Done } | null = null;
  let waiting: { scan: RadarScan; done: Done; gridT?: number } | null = null;
  const start = (scan: RadarScan, done: Done, gridT?: number): void => {
    running = { id: nextId++, scan, done };
    worker!.postMessage({ id: running.id, scan, gridT });
  };
  if (worker)
    worker.onmessage = (e) => {
      const r = running;
      if (!r || e.data.id !== r.id) return;
      running = null;
      const g = e.data.grids;
      r.done(e.data.px, g ? { ...r.scan, echo: g.echo, slot: g.slot } : r.scan, g);
      if (waiting) {
        const w = waiting;
        waiting = null;
        start(w.scan, w.done, w.gridT);
      }
    };
  return {
    request(scan, done, gridT) {
      const snap = snapshot(scan, gridT !== undefined);
      // no worker (tests, old browsers): scan here
      if (!worker) {
        const r = runRadarJob({ id: 0, scan: snap, gridT });
        return done(r.px, snap, r.grids);
      }
      if (running) waiting = { scan: snap, done, gridT };
      else start(snap, done, gridT);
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
