/**
 * Frame benchmark (Spec 11 v1.6, STORM-14), from the console in a dev build: `await frameBench()`.
 * With a run going (the tornado over the town is the case that matters), it pauses the sim, puts
 * the camera at each fixed view in turn, and times the storm's GPU work by draining the queue
 * (`stormParams.profile` in sync mode: the one measure that holds on Chrome's Metal backend, where
 * timer queries read high and frames snap to the display's refresh). The volume march's share is
 * the difference with it switched off. The camera, speed and switches are put back after.
 */
import type { SimRenderer } from "../render/renderer";
import { stormParams } from "../render/storm/stormLayer";

export interface FrameBenchHooks {
  view: Pick<SimRenderer, "cameraPose" | "setView">;
  /** Choose a camera view from the Views menu by its index. */
  selectView(index: number): void;
  /** The speed now, and set it (0: paused). */
  speed(): number;
  setSpeed(k: number): void;
}

export interface FrameBenchRow {
  view: string;
  /** Mean GPU time per frame, all the storm's passes and the scene (ms). */
  gpu: number;
  /** The same with the volume march switched off (ms). */
  gpuNoVolume: number;
  /** The volume march's share (ms). */
  volume: number;
  /** Mean time between drawn frames (ms; snaps to the display's refresh). */
  frame: number;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function frameInterval(ms: number): Promise<number> {
  const ts: number[] = [];
  const t0 = performance.now();
  await new Promise<void>((done) => {
    const f = (t: number) => {
      ts.push(t);
      if (performance.now() - t0 < ms) requestAnimationFrame(f);
      else done();
    };
    requestAnimationFrame(f);
  });
  return ts.length > 1 ? (ts[ts.length - 1]! - ts[0]!) / (ts.length - 1) : NaN;
}

async function gpuTotal(ms: number): Promise<number> {
  const p = stormParams.profile;
  if (!p) return NaN;
  p.sync = true;
  p.report(); // clears
  p.on = true;
  await wait(ms);
  const r = p.report();
  p.on = false;
  p.sync = false;
  return r.gpuTotal?.mean ?? NaN;
}

export async function frameBench(h: FrameBenchHooks, opts: { views?: [string, number][]; settleMs?: number; sampleMs?: number } = {}): Promise<FrameBenchRow[]> {
  const views = opts.views ?? [["Start view", 0], ["Chaser", 1]];
  const settle = opts.settleMs ?? 1500;
  const sample = opts.sampleMs ?? 4000;
  const pose = h.view.cameraPose();
  const speed = h.speed();
  const skipVol = stormParams.skip.volume;
  h.setSpeed(0);
  const rows: FrameBenchRow[] = [];
  try {
    for (const [name, i] of views) {
      h.selectView(i);
      await wait(settle);
      const frame = await frameInterval(sample);
      const gpu = await gpuTotal(sample);
      stormParams.skip.volume = true;
      await wait(500);
      const gpuNoVolume = await gpuTotal(sample);
      stormParams.skip.volume = skipVol;
      const r = (x: number) => Math.round(x * 100) / 100;
      rows.push({ view: name, gpu: r(gpu), gpuNoVolume: r(gpuNoVolume), volume: r(gpu - gpuNoVolume), frame: r(frame) });
    }
  } finally {
    stormParams.skip.volume = skipVol;
    h.view.setView(pose.position, pose.target);
    h.setSpeed(speed);
  }
  return rows;
}
