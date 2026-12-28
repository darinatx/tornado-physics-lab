/**
 * The detail zone's engines by themselves (Spec 18 v1.15, BENCH-15): the steps one pass sends each of them, recorded once and
 * played through any version of them, as scripts/heavy-replay.ts does for the heavy-debris engine.
 */
import { deserialize, serialize } from "node:v8";
import type { DetailEngine, DetailResult, DetailStep } from "../src/sim/detailZone";
import type { Sim } from "../src/sim/loop";

export interface DetailKit {
  DetailEngine: typeof DetailEngine;
  /** The pass, from its start, its spot set. */
  makeSim: () => Sim;
  /** The sim's steps per detail step. */
  every: number;
}

/** One pass: per engine, its steps in order. */
export type DetailRecord = Uint8Array[][];

export interface DetailReplay {
  /** ms per physics step of the sim, over the last `last` detail steps: the slowest engine of each step (what the sim waits for). */
  ms: number;
  /** The same for each of those steps. */
  each: number[];
  /** Every engine's own mean, and by the phases of a step, all engines together. */
  engines: number[];
  parts: Record<string, number>;
  steps: number;
  /** Over every pose, failure, hit and piece handed over. */
  fingerprint: string;
}

/** Every step the engines get in the pass's first `seconds`. */
export function recordDetail(kit: DetailKit, seconds: number): DetailRecord {
  const of = new Map<DetailEngine, Uint8Array[]>();
  const proto = kit.DetailEngine.prototype;
  const { step } = proto;
  proto.step = function (this: DetailEngine, m: DetailStep) {
    const list = of.get(this) ?? of.set(this, []).get(this)!;
    list.push(serialize(m));
    return step.call(this, m);
  };
  try {
    const sim = kit.makeSim();
    while (sim.time < seconds) sim.advance(1 / 60);
  } finally {
    proto.step = step;
  }
  return [...of.values()];
}

/** Everything a step's result says but its times. */
const values = function* (r: DetailResult): Iterable<number> {
  for (const l of [r.poses, r.dods, r.failures, r.trees, r.laid]) yield* l;
  for (const f of r.frozen) yield f.index + (f.undamaged ? 0.5 : 0);
  for (const f of r.failLog) yield* [f.house, f.con, f.load];
  for (const h of r.townHits) yield* [h.house, h.plane, h.vn, h.mass];
  for (const o of r.opened) yield* [o.house, o.pos.x, o.pos.y, o.pos.z];
  for (const h of r.handed) yield* [h.source, h.member, h.pos.x, h.pos.y, h.pos.z];
  for (const t of r.back) yield* [t.id, t.pos.x, t.pos.y, t.pos.z];
};

/** Play them through fresh engines for the same town, one engine after the other (each has a thread of its own in the app). */
export function replayDetail(kit: DetailKit, record: DetailRecord, last = Infinity): DetailReplay {
  const { buildings, blocks } = kit.makeSim().world;
  const steps = Math.max(...record.map((l) => l.length));
  const from = Math.max(0, steps - last);
  const each = new Array<number>(steps - from).fill(0);
  const parts: Record<string, number> = {};
  let f = 0x811c9dc5;
  const engines = record.map((list) => {
    // (Read before the clock starts.)
    const messages = list.map((m) => deserialize(m) as DetailStep);
    const engine = new kit.DetailEngine(buildings, blocks);
    let own = 0;
    let before: Record<string, number> = {};
    // (A version from before v1.15 doesn't count its phases.)
    const phases = (): Record<string, number> => ({ ...(engine as { ms?: Record<string, number> }).ms });
    messages.forEach((m, i) => {
      if (i === from) before = phases();
      const t0 = performance.now();
      const r = engine.step(m);
      const took = (performance.now() - t0) / kit.every;
      if (i >= from) {
        own += took;
        each[i - from] = Math.max(each[i - from]!, took);
      }
      for (const v of values(r)) f = Math.imul(f ^ Math.round(v * 1000), 0x01000193);
    });
    for (const [k, v] of Object.entries(phases())) parts[k] = (parts[k] ?? 0) + (v - (before[k] ?? 0)) / (steps - from) / kit.every;
    try {
      engine.dispose();
    } catch {
      // (Freeing its worlds after a full passage can throw a borrow error, BL-013; all is measured by then.)
    }
    return own / (steps - from);
  });
  return { ms: each.reduce((a, b) => a + b, 0) / each.length, each, engines, parts, steps, fingerprint: (f >>> 0).toString(16).padStart(8, "0") };
}
