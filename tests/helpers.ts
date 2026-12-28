import { WIND_PARAMS } from "../src/config/wind";
import type { TornadoState } from "../src/core/wind/types";
import type { SimSnapshot } from "../src/sim/types";

export function baseState(o: Partial<TornadoState> = {}): TornadoState {
  return {
    center: { x: 0, z: 0 },
    velocity: { x: 0, z: 0 },
    vMax: 60,
    rMax: 150,
    alpha: 0.6,
    inflowRatio: 0.5,
    inflowDepth: WIND_PARAMS.inflowLayer.default * (o.rMax ?? 150), // λ·R_max (Spec 01 v4.0)
    updraftMax: 30,
    overshoot: 1.3,
    zPeak: 20,
    rotation: 1,
    ...o,
  };
}

export const hspeed = (w: { x: number; z: number }) => Math.hypot(w.x, w.z);

/**
 * Advance a sim until `done()`, yielding to the event loop about once a second so the test
 * runner's worker can still report progress (a minutes-long synchronous loop makes Vitest's
 * worker time out with an "onTaskUpdate" error even when every test passes).
 */
export async function advanceUntil(sim: { advance(dt: number): unknown }, done: () => boolean, step = 0.25): Promise<void> {
  let last = performance.now();
  while (!done()) {
    sim.advance(step);
    if (performance.now() - last > 1000) {
      await new Promise((r) => setImmediate(r));
      last = performance.now();
    }
  }
}

/**
 * Leaves the ground damage track (Spec 19) out of a run: most of the cost of one without buildings, where nothing but the
 * track itself comes from it (INST-05 checks that). For tests of the wind, the storm and the instruments.
 */
export function noTrack<T extends { readonly snapshot: SimSnapshot }>(sim: T): T {
  const track = sim.snapshot.groundTrack;
  track.update = track.updateVortices = () => {};
  return sim;
}

/**
 * A check made tens of thousands of times in one test. Vitest's `expect` takes about 5 µs a call whatever it compares,
 * which was most of the time of the tests that walk a town point by point. A false comparison (or one with NaN) fails
 * the test as `expect` does, and `what` says what was wrong. Use `expect` everywhere else.
 */
export function check(ok: boolean, what: () => string): void {
  if (!ok) throw new Error(what());
}
