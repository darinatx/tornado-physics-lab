/**
 * When the storm's grids are rebuilt (Spec 11 v1.6, STORM-19): the parcel splat and the density,
 * sunlight and skylight bakes run once the fastest cloud could have moved STORM_BAKE.lag since the
 * last rebuild (and at most STORM_BAKE.maxEvery frames apart), never more often than the quality
 * tier's step. Off: every tier step, as before.
 */
import { STORM_BAKE } from "../../config/render";

export class BakePacer {
  private moved = 0; // m the fastest cloud could have moved since the last rebuild
  private since = 0; // frames since the last rebuild

  /** Whether frame `frame` rebuilds. `stormDt`: storm seconds this frame; `tierEvery`: the tier's
   *  step (frames). Call once per frame. */
  due(frame: number, stormDt: number, tierEvery: number, on: boolean): boolean {
    this.moved += STORM_BAKE.fastestCloud * Math.max(0, stormDt);
    this.since++;
    let bake: boolean;
    if (frame === 0) bake = true;
    else if (!on) bake = frame % tierEvery === 0;
    else bake = this.since >= tierEvery && (this.moved >= STORM_BAKE.lag - 1e-9 || this.since >= STORM_BAKE.maxEvery);
    if (bake) {
      this.moved = 0;
      this.since = 0;
    }
    return bake;
  }
}
