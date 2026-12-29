/**
 * Where the heavy-debris engine runs (Spec 04 v2.1): in a Web Worker in the app, or in-process
 * (tests, tools). Both process steps strictly in order with their own inputs, so results don't
 * depend on timing.
 */
import type { WholeTown } from "./towns/whole";
import type { TownId } from "./mixedTown";
import type { BlockBuilding, BlockSpec } from "../core/blocks/types";
import type { Building, HouseSpec } from "../core/damage/types";
import { HeavyEngine } from "./heavyEngine";
import type { HeavyResult, HeavyStep } from "./heavyEngine";
import type { Vec3 } from "../core/math/vec";
import type { ParkedTown } from "./vehicles";
import { atFloor, lyingOnSlab } from "../core/impact/envelope";
import { ALL_PARTS, blockShiftCarries } from "../core/blocks/contact";

/**
 * Sweeps the engine hasn't caught up with (Spec 04 v2.3, DEB-28): the engine carries off what
 * lies on a slab the step it learns of the sweep, but pieces it retired to the debris field in
 * the steps before that are still on their way back to the sim. Those are caught as they arrive.
 */
export class LagSweeps {
  /** `on`: whether a piece lay on what has gone (the slab; `lagFloors`: an upper floor). */
  constructor(private readonly on: (b: Building, pos: Vec3) => boolean = lyingOnSlab) {}
  private list: { house: Building; n: number }[] = [];
  /** `house` swept: the engine learns of it in step `n`. */
  sent(house: Building, n: number): void {
    this.list.push({ house, n });
  }
  /** A piece retired in step `n` at `pos`: the house whose slab it lay on, swept after that, or null. */
  catches(pos: Vec3, n: number): Building | null {
    for (const s of this.list) if (s.n > n && this.on(s.house, pos)) return s.house;
    return null;
  }
  /** Results through step `n` are applied: sweeps the engine saw by then can't catch more. */
  applied(n: number): void {
    if (this.list.length) this.list = this.list.filter((s) => s.n > n);
  }
  clear(): void {
    this.list = [];
  }
}

/** Upper floors that came down, likewise: what the engine retired on one falls after all. */
export const lagFloors = (): LagSweeps => new LagSweeps(atFloor);

/** A heavy piece as the lag rule reads it. */
export interface LagBody {
  pos: Vec3;
  q: readonly number[];
  def: { dims: readonly number[] };
}

/**
 * Mobile homes' slides off their piers (Spec 22 v1.7) that the engine hasn't caught up with: the home
 * carries the bodies on and against it the step the engine learns of it, but the sim sees the slide
 * at once and the engine's poses arrive HEAVY.lagSteps steps late. Until then the sim's own copies
 * follow the engine's rule by geometry (`blockShiftCarries`), in the sim now and in each pose
 * computed before the engine saw the slide. (A house slides on the engine's clock, Spec 04 v3.9.)
 */
export class LagShifts {
  private list: { before: BlockBuilding; after: BlockBuilding; dx: number; dz: number; n: number }[] = [];
  /** `home` slid from `prev` (null: on its piers): the engine learns of it in step `n`. The sim's
   *  `bodies` it carries go along now. */
  slid(home: BlockBuilding, prev: { x: number; z: number } | null, n: number, bodies: Iterable<LagBody>): void {
    const dx = (home.shift?.x ?? 0) - (prev?.x ?? 0);
    const dz = (home.shift?.z ?? 0) - (prev?.z ?? 0);
    if (dx === 0 && dz === 0) return;
    this.list.push({ before: { ...home, shift: prev }, after: { ...home, shift: home.shift ? { ...home.shift } : null }, dx, dz, n });
    // (By this slide alone: others in the same step have moved theirs.)
    for (const p of bodies) this.move(p, this.list.length - 1);
  }
  /** Move a body (as the engine posed it in step `n`) with every shift the engine hadn't seen. */
  carry(p: LagBody, n: number): void {
    for (let i = 0; i < this.list.length; i++) if (this.list[i]!.n > n) this.move(p, i);
  }
  /** Move a body with slide `i`, if that home carries it. */
  private move(p: LagBody, i: number): void {
    const s = this.list[i]!;
    const half = [p.def.dims[0]! / 2, p.def.dims[1]! / 2, p.def.dims[2]! / 2];
    // (cost, Phase 11 profiling) `blockShiftCarries` needs the piece within its reach (sum of
    // half-extents) of the walls' footprint before or after: outside a circle round both, it
    // can't carry. Exact, so the same pieces move.
    const reach = half[0]! + half[1]! + half[2]!;
    const R = Math.hypot(s.before.width / 2 + reach, s.before.depth / 2 + reach);
    const bx = s.before.x + (s.before.shift?.x ?? 0);
    const bz = s.before.z + (s.before.shift?.z ?? 0);
    const ax = s.after.x + (s.after.shift?.x ?? 0);
    const az = s.after.z + (s.after.shift?.z ?? 0);
    if ((p.pos.x - bx) ** 2 + (p.pos.z - bz) ** 2 > R * R && (p.pos.x - ax) ** 2 + (p.pos.z - az) ** 2 > R * R) return;
    if (!blockShiftCarries(s.before, s.after, p.pos, p.q, half)) return;
    p.pos.x += s.dx;
    p.pos.z += s.dz;
  }
  /** Results through step `n` are applied: the engine moved what it carries by then. */
  applied(n: number): void {
    if (this.list.length) this.list = this.list.filter((s) => s.n > n);
  }
  clear(): void {
    this.list = [];
  }
}

/**
 * Buildings' parts the engine hasn't seen fail yet (Spec 22 v1.3, BLDG-23; houses': Spec 04 v3.8,
 * DEB-49; ids are unique across both): a body it retired
 * at rest on or against one, in a step before it learned of the failure, has nothing there any more.
 */
export class LagBlocks {
  private list: { id: number; key: string; n: number }[] = [];
  /** A part of building `id` failed: the engine learns of it in step `n`. */
  sent(id: number, key: string, n: number): void {
    this.list.push({ id, key, n });
  }
  get size(): number {
    return this.list.length;
  }
  /** Did any of these parts of building `id` fail after step `n`? */
  catches(id: number, keys: readonly string[], n: number): boolean {
    return this.list.some((s) => s.n > n && s.id === id && (s.key === ALL_PARTS || keys.includes(s.key)));
  }
  applied(n: number): void {
    if (this.list.length) this.list = this.list.filter((s) => s.n > n);
  }
  clear(): void {
    this.list = [];
  }
}

export interface HeavyBackend {
  /** Queue one step. */
  post(step: HeavyStep): void;
  /** Results finished since the last call, in order. */
  drain(): HeavyResult[];
  /** Number of the last step finished (−1 if none). */
  readonly done: number;
  /** Start over for a new town. */
  reset(seed: number, buildings: readonly Building[], blocks?: readonly BlockBuilding[], vehicles?: ParkedTown | null): void;
  dispose(): void;
}

/** Runs the engine in-process, right away (needs `initRapier()` first). */
export function createLocalHeavy(buildings: readonly Building[], dt: number, blocks?: readonly BlockBuilding[], vehicles?: ParkedTown | null, whole?: WholeTown | null): HeavyBackend & { readonly engine: HeavyEngine } {
  let engine = new HeavyEngine(buildings, dt, blocks, vehicles, whole);
  let out: HeavyResult[] = [];
  let done = -1;
  return {
    get engine() {
      return engine;
    },
    post(step) {
      out.push(engine.step(step));
      done = step.n;
    },
    drain() {
      const r = out;
      out = [];
      return r;
    },
    get done() {
      return done;
    },
    reset(_seed, b, k, v) {
      engine.dispose();
      engine = new HeavyEngine(b, dt, k, v);
      out = [];
      done = -1;
    },
    dispose() {
      engine.dispose();
    },
  };
}

/** In-process, but steps run only when `run(k)` is called: stands in for a worker that lags
 *  behind by a varying amount (DEB-26). */
export function createDeferredHeavy(buildings: readonly Building[], dt: number, blocks?: readonly BlockBuilding[], vehicles?: ParkedTown | null, whole?: WholeTown | null): HeavyBackend & { run(k: number): void; readonly pending: number } {
  const local = createLocalHeavy(buildings, dt, blocks, vehicles, whole);
  let queue: HeavyStep[] = [];
  return {
    post(step) {
      queue.push(step);
    },
    run(k) {
      for (const s of queue.splice(0, k)) local.post(s);
    },
    get pending() {
      return queue.length;
    },
    drain: () => local.drain(),
    get done() {
      return local.done;
    },
    reset(seed, b, k, v) {
      queue = [];
      local.reset(seed, b, k, v);
    },
    dispose: () => local.dispose(),
  };
}

/** Messages to the worker. */
export type ToHeavyWorker = { type: "reset"; seed: number; dt: number; houses?: readonly HouseSpec[]; blocks?: readonly BlockSpec[]; town?: TownId } | { type: "step"; step: HeavyStep };
/** Messages from the worker. */
export type FromHeavyWorker = { type: "ready" } | { type: "result"; result: HeavyResult } | { type: "error"; message: string };

/** Runs the engine in a Web Worker (browser only). The worker rebuilds the town from the seed. */
export function createWorkerHeavy(seed: number, dt: number, houses?: readonly HouseSpec[], town?: TownId, blocks?: readonly BlockSpec[]): HeavyBackend {
  const worker = new Worker(new URL("./heavyWorker.ts", import.meta.url), { type: "module" });
  let out: HeavyResult[] = [];
  let done = -1;
  let epoch = 0;
  worker.onmessage = (e: MessageEvent<FromHeavyWorker & { epoch?: number }>) => {
    const m = e.data;
    if (m.type === "result" && m.epoch === epoch) {
      out.push(m.result);
      done = m.result.n;
    } else if (m.type === "error") console.error("heavy debris worker:", m.message);
  };
  const send = (m: ToHeavyWorker) => worker.postMessage({ ...m, epoch });
  send({ type: "reset", seed, dt, ...(houses ? { houses } : {}), ...(blocks ? { blocks } : {}), ...(town ? { town } : {}) });
  return {
    post(step) {
      send({ type: "step", step });
    },
    drain() {
      const r = out;
      out = [];
      return r;
    },
    get done() {
      return done;
    },
    reset(s) {
      epoch++;
      out = [];
      done = -1;
      send({ type: "reset", seed: s, dt, ...(houses ? { houses } : {}), ...(blocks ? { blocks } : {}), ...(town ? { town } : {}) });
    },
    dispose() {
      worker.terminate();
    },
  };
}
