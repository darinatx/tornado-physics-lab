/** Phase 14 validation: the storms that strain what waits for its wind (validate-waits.ts, validate-late.ts). */
import { PRESETS } from "../src/config/presets";
import type { SimConfig, TornadoParams } from "../src/sim/types";
import type { DETAIL_SPOTS } from "../tests/harness/detailSpot";

const preset = (id: string) => PRESETS.find((p) => p.id === id)!.params;
const mature = { tUp: 0, tMature: 600, tRope: 0 };
const middle: Partial<TornadoParams> = { vPeak: 48, rMax: 130, translationSpeed: 12, ...mature };

export interface Case {
  seed: number;
  params: Partial<TornadoParams>;
  seconds: number;
  /** Its core is over the town's middle at this time (s). */
  arrive: number;
  config?: Partial<SimConfig>;
  /** New settings, by time (s). */
  set?: [number, Partial<TornadoParams>][];
  detail?: keyof typeof DETAIL_SPOTS;
}
export const CASES: Record<string, Case> = {
  ef5: { seed: 31, params: { ...preset("ef5-extreme"), ...mature }, seconds: 32, arrive: 22 },
  fast: { seed: 32, params: { ...middle, vPeak: 62, rMax: 120, translationSpeed: 30 }, seconds: 32, arrive: 20 },
  // A wide core with a weak updraft: a high swirl ratio, so many strong suction vortices; the HP storm has the strongest rear-flank winds.
  vortices: { seed: 33, params: { ...middle, vPeak: 74, rMax: 320, updraftMax: 14, translationSpeed: 14, stormType: "HP" }, seconds: 30, arrive: 20 },
  life: { seed: 34, params: { ...preset("ef4-typical"), vPeak: 68, tUp: 7, tMature: 6, tRope: 9 }, seconds: 26, arrive: 10, config: { track: "storm" } },
  // The app's own EF4, touching down and growing over the town at its usual pace.
  grow: { seed: 43, params: preset("ef4-typical"), seconds: 60, arrive: 40, config: { track: "storm" } },
  // One change each, in the middle of the town.
  "set-wind": { seed: 35, params: middle, seconds: 14, arrive: 7, set: [[7, { vPeak: 88 }]] },
  "set-size": { seed: 36, params: { ...middle, vPeak: 62 }, seconds: 14, arrive: 7, set: [[7, { rMax: 420 }]] },
  "set-way": { seed: 37, params: { ...middle, vPeak: 62 }, seconds: 15, arrive: 7, set: [[7, { heading: 200, translationSpeed: 30 }]] },
  "set-spin": { seed: 38, params: { ...middle, vPeak: 62, translationSpeed: 24 }, seconds: 14, arrive: 7, set: [[7, { rotation: -1 }], [10, { overshoot: 1.6, inflowRatio: 0.7 }]] },
  "set-storm": { seed: 39, params: { ...middle, vPeak: 58, stormType: "LP" }, seconds: 14, arrive: 7, set: [[7, { stormType: "HP" }]] },
  again: { seed: 41, params: { ...middle, vPeak: 62 }, seconds: 14, arrive: 7 },
  detail: { seed: 42, params: { ...preset("ef4-typical"), ...mature, heading: 0 }, seconds: 28, arrive: 0, detail: "apartments", set: [[15, { vPeak: 72 }]] },
};
