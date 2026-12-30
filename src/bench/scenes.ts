/**
 * The benchmark's storms (Spec 18): seeds, tornadoes, start points and the measured window. Apart from bench.ts so that the
 * frame test's page (src/ui/frameTest.ts) can use them in a browser.
 */
import { PRESETS } from "../config/presets";
import type { TownId } from "../sim/mixedTown";
import { defaultParams } from "../sim/types";
import type { TornadoParams } from "../sim/types";

export interface BenchScene {
  readonly id: string;
  readonly label: string;
  readonly seed: number;
  readonly params: Partial<TornadoParams>;
  /** Which town stands there (Spec 05 v1.1). */
  readonly town: TownId;
  /** Where its core gets to at BENCH_ARRIVE_S, if not the town's middle (m). */
  readonly focus?: { readonly x: number; readonly z: number };
  /** Detail zone at the focus (in-process, its rows over BENCH_ENGINES engines), or none. */
  readonly detail: boolean;
}

/** Core reaches the focus (the town centre) at this sim time (s). */
export const BENCH_ARRIVE_S = 25;
export const BENCH_WARMUP_S = 15;
export const BENCH_MEASURE_S = 20;
export const BENCH_FOCUS = { x: 0, z: 0 } as const;
/** Detail engines (–): what a laptop with 8 cores has left beside the page, the sim, heavy debris and the radar (Spec 18). */
export const BENCH_ENGINES = 4;

const mature = { tUp: 0, tMature: 600, tRope: 0 };
const ef4 = { seed: 1, params: { ...PRESETS.find((p) => p.id === "ef4-wedge")!.params, ...mature }, detail: false };

export const BENCH_SCENES: readonly BenchScene[] = [
  { id: "ef4-town", label: "EF4 town pass", town: "houses", ...ef4 },
  { id: "detail-core", label: "12-house detail-zone core passage", town: "houses", seed: 1, params: { ...mature }, detail: true },
  { id: "mixed-ef4", label: "EF4 pass over the mixed town", town: "mixed", ...ef4 },
];

/** Where the tornado starts so its core reaches the focus at BENCH_ARRIVE_S. */
export function sceneStart(scene: BenchScene): { x: number; z: number } {
  const p = { ...defaultParams(), ...scene.params };
  const a = (p.heading * Math.PI) / 180;
  const d = { x: Math.cos(a), z: -Math.sin(a) };
  const back = p.translationSpeed * BENCH_ARRIVE_S;
  const to = scene.focus ?? BENCH_FOCUS;
  return { x: to.x - d.x * back, z: to.z - d.z * back };
}
