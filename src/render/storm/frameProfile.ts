/**
 * The storm layer's frame profile (Spec 11 STORM-14): CPU time per stage, timed on the main thread,
 * and GPU time per pass from WebGL2 timer queries (EXT_disjoint_timer_query_webgl2), read back a few
 * frames later when they are ready. Off unless switched on; costs nothing then.
 *
 * `sync` times each GPU pass instead by draining the GPU's queue before and after it, on the CPU
 * clock: a one-pixel readPixels from the screen waits for all queued work (Chrome's gl.finish
 * returns at once). Slower (it stalls the pipeline), but true where the timer queries aren't: on
 * Chrome's Metal backend (ANGLE) they read 2–3× the frame time, longer than the frame itself.
 */
import { STORM_FRAME } from "../../config/render";

export interface StageStats {
  mean: number;
  p95: number;
}
export interface ProfileReport {
  frames: number;
  cpu: Record<string, StageStats>;
  gpu: Record<string, StageStats>;
  cpuTotal: StageStats;
  gpuTotal: StageStats | null;
  /** Within STORM_FRAME's budget, by the mean (null: no GPU timing on this device). */
  cpuOk: boolean;
  gpuOk: boolean | null;
}

/** Mean and 95th percentile of the samples (ms). */
export function stats(xs: readonly number[]): StageStats {
  if (xs.length === 0) return { mean: 0, p95: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { mean, p95: s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]! };
}

/** Per-frame stage times (ms) → the report. A stage missing from a frame counts as 0 there. */
export function summarize(cpuFrames: Record<string, number>[], gpuFrames: Record<string, number>[], budget = STORM_FRAME): ProfileReport {
  const per = (frames: Record<string, number>[]) => {
    const names = [...new Set(frames.flatMap((f) => Object.keys(f)))];
    const out: Record<string, StageStats> = {};
    for (const n of names) out[n] = stats(frames.map((f) => f[n] ?? 0));
    return { out, total: stats(frames.map((f) => Object.values(f).reduce((a, b) => a + b, 0))) };
  };
  const c = per(cpuFrames);
  const g = gpuFrames.length ? per(gpuFrames) : null;
  return {
    frames: cpuFrames.length,
    cpu: c.out,
    gpu: g?.out ?? {},
    cpuTotal: c.total,
    gpuTotal: g?.total ?? null,
    cpuOk: c.total.mean <= budget.cpuMs,
    gpuOk: g ? g.total.mean <= budget.gpuMs : null,
  };
}

type Ext = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

export class FrameProfile {
  on = false;
  /** Time GPU passes with gl.finish instead of timer queries (see above). */
  sync = false;
  private cpuFrames: Record<string, number>[] = [];
  private gpuFrames: Record<string, number>[] = [];
  private cur: Record<string, number> = {};
  private t0 = 0;
  private stage = "";
  private ext: Ext | null;
  private pending: { frame: Record<string, number>; left: number; qs: { name: string; q: WebGLQuery }[] }[] = [];
  private gq: { name: string; q: WebGLQuery }[] = [];
  private gpuSync: Record<string, number> = {};

  constructor(private gl: WebGL2RenderingContext | null, private now: () => number = () => performance.now()) {
    this.ext = (gl?.getExtension("EXT_disjoint_timer_query_webgl2") as Ext | null) ?? null;
  }

  /** CPU: time from here to the next mark (or the frame's end) counts to `name`. */
  mark(name: string): void {
    if (!this.on) return;
    const t = this.now();
    if (this.stage) this.cur[this.stage] = (this.cur[this.stage] ?? 0) + t - this.t0;
    this.stage = name;
    this.t0 = t;
  }

  /** GPU: time the GL work issued inside fn as `name`. */
  gpu<T>(name: string, fn: () => T): T {
    const gl = this.gl;
    if (this.on && this.sync && gl) {
      this.drain(gl);
      const t = this.now();
      const r = fn();
      this.drain(gl);
      this.gpuSync[name] = (this.gpuSync[name] ?? 0) + this.now() - t;
      this.t0 += this.now() - t; // (the CPU stage it ran in doesn't count the wait)
      return r;
    }
    if (!this.on || !this.ext || !gl) return fn();
    const q = gl.createQuery()!;
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    try {
      return fn();
    } finally {
      gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.gq.push({ name, q });
    }
  }

  private px = new Uint8Array(4);
  private drain(gl: WebGL2RenderingContext): void {
    const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  }

  beginFrame(): void {
    if (!this.on) return;
    this.cur = {};
    this.stage = "";
    this.gq = [];
    this.gpuSync = {};
    this.poll();
  }

  endFrame(): void {
    if (!this.on) return;
    this.mark("");
    this.cpuFrames.push(this.cur);
    if (this.sync && this.gl) this.gpuFrames.push(this.gpuSync);
    if (this.gq.length) this.pending.push({ frame: {}, left: this.gq.length, qs: this.gq });
  }

  /** Collect finished timer queries; a frame counts once all its queries are in. */
  private poll(): void {
    const gl = this.gl;
    if (!gl || !this.ext) return;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length) {
      const p = this.pending[0]!;
      if (!p.qs.every((x) => gl.getQueryParameter(x.q, gl.QUERY_RESULT_AVAILABLE))) break;
      for (const x of p.qs) {
        p.frame[x.name] = (p.frame[x.name] ?? 0) + (gl.getQueryParameter(x.q, gl.QUERY_RESULT) as number) / 1e6;
        gl.deleteQuery(x.q);
      }
      if (!disjoint) this.gpuFrames.push(p.frame);
      this.pending.shift();
    }
  }

  reset(): void {
    this.cpuFrames = [];
    this.gpuFrames = [];
  }

  report(): ProfileReport {
    return summarize(this.cpuFrames, this.gpuFrames);
  }

  get hasGpuTimer(): boolean {
    return this.ext !== null;
  }
}
