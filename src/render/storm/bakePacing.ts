/**
 * When the storm's grids are rebuilt (Spec 11 v1.6, STORM-19): the parcel splat and the density,
 * sunlight and skylight bakes begin once the fastest cloud could have moved STORM_BAKE.lag since the
 * last rebuild began (and at most STORM_BAKE.maxEvery frames apart), never more often than the quality
 * tier's step. Off: every tier step, as before. v2.7: a rebuild is spread over the frames until the next.
 * v2.8: the tornado's own grid keeps the same kind of pace, by its own wind and cells (torBake.ts, STORM-30).
 */
import { STORM_BAKE } from "../../config/render";

export class BakePacer {
  /** What moves how fast (m/s), how far it may before the next rebuild (m), and the most frames between two. */
  constructor(private rule: { fastestCloud: number; lag: number; maxEvery: number } = STORM_BAKE) {}

  private moved = 0; // m the fastest cloud could have moved since the last rebuild
  private since = 0; // frames since the last rebuild

  /** Whether frame `frame` begins a rebuild. `stormDt`: storm seconds this frame; `tierEvery`: the tier's
   *  step (frames). Call once per frame. */
  due(frame: number, stormDt: number, tierEvery: number, on: boolean): boolean {
    this.moved += this.rule.fastestCloud * Math.max(0, stormDt);
    this.since++;
    let bake: boolean;
    if (frame === 0) bake = true;
    else if (!on) bake = frame % tierEvery === 0;
    else bake = this.since >= tierEvery && (this.moved >= this.rule.lag - 1e-9 || this.since >= this.rule.maxEvery);
    if (bake) {
      this.moved = 0;
      this.since = 0;
    }
    return bake;
  }

  /** How much of the rebuild under way should be done by the end of this frame (0–1; call after `due`): in step with the cloud's
   *  way to the next one, all of it if that begins in the next frame, should that take as long as this one. */
  share(stormDt: number, tierEvery: number, on: boolean): number {
    const next = this.since + 1;
    const tier = Math.min(1, next / tierEvery);
    if (!on) return tier;
    return Math.min(tier, Math.max((this.moved + this.rule.fastestCloud * Math.max(0, stormDt) + 1e-9) / this.rule.lag, next / this.rule.maxEvery));
  }
}

/** One layer of one grid. */
export interface BakeJob {
  /** What it takes, roughly (µs on the reference machine: STORM_BAKE.cost). */
  cost: number;
  run(): void;
}

/** A rebuild's layers, in their order, some of them each frame. */
export class BakeWork {
  private jobs: BakeJob[] = [];
  private at = 0;
  private done = 0;
  private total = 0;

  /** Layers left to do. */
  get left(): number {
    return this.jobs.length - this.at;
  }

  /** A new rebuild. What is left of the last one must have been done (`finish`) before anything it reads changed. */
  begin(jobs: BakeJob[]): void {
    this.jobs = jobs;
    this.at = this.done = 0;
    this.total = jobs.reduce((a, j) => a + j.cost, 0);
  }

  /** Go on until `share` of it is done, to the nearest layer. */
  run(share: number): void {
    const until = share >= 1 ? Infinity : share * this.total;
    while (this.at < this.jobs.length) {
      const job = this.jobs[this.at]!;
      if (this.done + job.cost / 2 > until) return;
      this.at++;
      this.done += job.cost;
      job.run();
    }
  }

  finish(): void {
    this.run(1);
  }

  /** Forget the rest (its targets are gone, or all is about to be rebuilt). */
  drop(): void {
    this.begin([]);
  }
}
