/**
 * The heavy-debris engine by itself (Spec 18 v1.8, BENCH-08): the messages one pass sends it, recorded once, and
 * played through any version of it. What it runs is handed to it (`Kit`), so one version of this file can drive
 * the code of two commits (scripts/bench-engine.ts).
 */
import { deserialize, serialize } from "node:v8";
import type { HeavyEngine } from "../src/sim/heavyEngine";
import type { HeavyStep } from "../src/sim/heavyEngine";
import type { Sim } from "../src/sim/loop";

export interface Kit {
  HeavyEngine: typeof HeavyEngine;
  /** The pass, from its start. */
  makeSim: () => Sim;
  /** The sim's steps per heavy step, and its physics step (s). */
  every: number;
  dt: number;
}

export interface Replay {
  /** ms per physics step of the sim, over the last `last` messages: in all and by the engine's own parts. */
  ms: number;
  parts: Record<string, number>;
  /** The same for each of those messages (v1.15): the 95th percentile and the worst come from them. */
  each: number[];
  bodies: number;
  messages: number;
  /** Over every pose, hit, dent and vehicle of every message. */
  fingerprint: string;
}

/** Every message the engine gets in the pass's first `seconds`. */
export function recordHeavy(kit: Kit, seconds: number): Uint8Array[] {
  const messages: Uint8Array[] = [];
  const proto = kit.HeavyEngine.prototype;
  const { step } = proto;
  proto.step = function (this: HeavyEngine, m: HeavyStep) {
    messages.push(serialize(m));
    return step.call(this, m);
  };
  try {
    const sim = kit.makeSim();
    while (sim.time < seconds) sim.advance(1 / 60);
  } finally {
    proto.step = step;
  }
  return messages;
}

/** Play them through a fresh engine for the same town. `look`: asked after each timed message, outside the clock. */
export function replayHeavy(kit: Kit, messages: readonly Uint8Array[], last = messages.length, look?: (engine: HeavyEngine) => void): Replay {
  const { buildings, blocks, vehicles } = kit.makeSim().world;
  // (Read before the clock starts.)
  const steps = messages.map((m) => deserialize(m) as HeavyStep);
  const engine = new kit.HeavyEngine(buildings, kit.every * kit.dt, blocks, vehicles);
  const from = steps.length - last;
  let before: Record<string, number> = {};
  let [ms, bodies, f] = [0, 0, 0x811c9dc5];
  const each: number[] = [];
  const add = (v: number) => (f = Math.imul(f ^ Math.round(v * 1000), 0x01000193));
  steps.forEach((m, i) => {
    if (i === from) before = { ...engine.debris.ms };
    const t0 = performance.now();
    const r = engine.step(m);
    if (i >= from) {
      const took = performance.now() - t0;
      ms += took;
      each.push(took / kit.every);
      bodies += engine.debris.count;
      look?.(engine);
    }
    for (const list of [r.poses, r.vehicles, r.dents]) if (list) for (const v of list) add(v);
    for (const h of r.hits) [h.house, h.plane, h.vn].forEach(add);
  });
  const per = last * kit.every;
  const parts = Object.fromEntries(Object.entries(engine.debris.ms).map(([k, v]) => [k, (v - (before[k] ?? 0)) / per]));
  engine.dispose();
  return { ms: ms / per, parts, each, bodies: bodies / last, messages: steps.length, fingerprint: (f >>> 0).toString(16).padStart(8, "0") };
}
