/**
 * Where the detail engine runs (Spec 09 slice B): in Web Workers in the app, or in-process
 * (tests, or as a fallback). Both process steps strictly in order with their own inputs, so
 * results don't depend on timing. Street rows (physics groups) are spread over several
 * engines (Spec 09 performance); each row is its own world, so results don't depend on how
 * many engines there are either.
 */
import type { TownId } from "./mixedTown";
import { blockShiftCarries, solidOverlaps } from "../core/blocks/contact";
import type { BlockBuilding, BlockSpec } from "../core/blocks/types";
import type { Building, HouseSpec } from "../core/damage/types";
import type { Vec3 } from "../core/math/vec";
import { qrot, shapePoints } from "../core/structure/framing";
import type { Framing, Q } from "../core/structure/framing";
import { streetRowOf } from "./city";
import { DetailEngine } from "./detailZone";
import type { DetailResult, DetailStep } from "./detailZone";

export interface DetailBackend {
  /** Queue one detail step. */
  post(step: DetailStep): void;
  /** Results finished since the last call, in order. */
  drain(): DetailResult[];
  /** Number of the last step finished (−1 if none). */
  readonly done: number;
  /** Start over for a new neighborhood. */
  /** `town`: which generated town (Spec 05 v1.1); the engines rebuild it. */
  reset(seed: number, buildings: readonly Building[], town?: TownId, blocks?: readonly BlockBuilding[]): void;
  dispose(): void;
}

/** Spreads street rows over k engines: a row goes to the engine with the fewest houses when
 *  its first house enters; its houses stay there. */
export class DetailSplit {
  private readonly engineOfRow = new Map<string, number>();
  private readonly engineOfHouse = new Map<number, number>();
  private readonly count: number[];

  constructor(
    private readonly buildings: readonly Building[],
    readonly k: number,
  ) {
    this.count = new Array<number>(k).fill(0);
  }

  /** The step as each engine sees it (same tornado, its own houses entering and leaving). */
  split(step: DetailStep): DetailStep[] {
    const parts = Array.from({ length: this.k }, () => ({ ...step, enter: [] as DetailStep["enter"], exit: [] as number[] }));
    for (const e of step.enter) {
      const row = e.group ?? streetRowOf(this.buildings[e.index]!);
      let k = this.engineOfRow.get(row);
      if (k === undefined) {
        k = this.count.indexOf(Math.min(...this.count));
        this.engineOfRow.set(row, k);
      }
      this.count[k]!++;
      this.engineOfHouse.set(e.index, k);
      parts[k]!.enter.push(e);
    }
    for (const i of step.exit) {
      const k = this.engineOfHouse.get(i);
      if (k !== undefined) parts[k]!.exit.push(i);
    }
    // A tree goes to its house's engine (one no engine has: the first, which sends it back).
    if (step.trees?.length)
      for (let k = 0; k < this.k; k++) {
        const mine = step.trees.filter((t) => (this.engineOfHouse.get(t.index) ?? 0) === k);
        if (mine.length) parts[k]!.trees = mine;
        else delete parts[k]!.trees;
      }
    return parts;
  }
}

/** One step's results from every engine, as one result. */
export function mergeResults(rs: readonly DetailResult[]): DetailResult {
  if (rs.length === 1) return rs[0]!;
  const cat = <T extends Float32Array | Int32Array>(make: new (n: number) => T, get: (r: DetailResult) => T): T => {
    const out = new make(rs.reduce((a, r) => a + get(r).length, 0));
    let o = 0;
    for (const r of rs) {
      out.set(get(r), o);
      o += get(r).length;
    }
    return out;
  };
  return {
    n: rs[0]!.n,
    poses: cat(Float32Array, (r) => r.poses),
    dods: cat(Int32Array, (r) => r.dods),
    failures: cat(Int32Array, (r) => r.failures),
    frozen: rs.flatMap((r) => r.frozen),
    trees: cat(Float32Array, (r) => r.trees),
    laid: cat(Float32Array, (r) => r.laid),
    back: rs.flatMap((r) => r.back),
    failLog: rs.flatMap((r) => r.failLog),
    ...(rs.some((r) => r.inspect) ? { inspect: rs.flatMap((r) => r.inspect ?? []) } : {}),
    townHits: rs.flatMap((r) => r.townHits),
    opened: rs.flatMap((r) => r.opened),
    handed: rs.flatMap((r) => r.handed),
    ms: Math.max(...rs.map((r) => r.ms)),
    allMs: rs.reduce((a, r) => a + r.ms, 0),
    groupMs: Math.max(...rs.map((r) => r.groupMs)),
  };
}

/** Runs k engines in-process, right away (needs `initRapier()` first). */
export function createLocalBackend(buildings: readonly Building[], k = 1, blocks?: readonly BlockBuilding[]): DetailBackend & { engines: DetailEngine[] } {
  let engines = Array.from({ length: k }, () => new DetailEngine(buildings, blocks));
  let split = new DetailSplit(buildings, k);
  let out: DetailResult[] = [];
  let done = -1;
  return {
    get engines() {
      return engines;
    },
    post(step) {
      const parts = split.split(step);
      out.push(mergeResults(engines.map((e, i) => e.step(parts[i]!))));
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
    reset(_seed, b, _town, bl) {
      for (const e of engines) e.dispose();
      engines = Array.from({ length: k }, () => new DetailEngine(b, bl));
      split = new DetailSplit(b, k);
      out = [];
      done = -1;
    },
    dispose() {
      for (const e of engines) e.dispose();
    },
  };
}

/**
 * In-process, but steps run only when `run(k)` is called: stands in for a worker that lags
 * behind by a varying amount (STR-18).
 */
export function createDeferredBackend(buildings: readonly Building[]): DetailBackend & { run(k: number): void; readonly pending: number } {
  const local = createLocalBackend(buildings);
  let queue: DetailStep[] = [];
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
    reset(seed, b) {
      queue = [];
      local.reset(seed, b);
    },
    dispose: () => local.dispose(),
  };
}

/** Messages to the worker. */
export type ToWorker = { type: "reset"; seed: number; houses?: readonly HouseSpec[]; blocks?: readonly BlockSpec[]; town?: TownId } | { type: "step"; step: DetailStep };
/** Messages from the worker. */
export type FromWorker = { type: "ready" } | { type: "result"; result: DetailResult } | { type: "error"; message: string };

/** Workers to use: as many as the CPU allows, leaving two cores for the page, up to 6. */
export function detailWorkerCount(cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : 4): number {
  return Math.max(1, Math.min(6, (cores || 4) - 2));
}

/** Runs the engines in Web Workers (browser only), one per worker. */
export function createWorkerBackend(seed: number, buildings: readonly Building[], k = detailWorkerCount(), houses?: readonly HouseSpec[], town?: TownId, blocks?: readonly BlockSpec[]): DetailBackend {
  const workers = Array.from({ length: k }, () => new Worker(new URL("./detailWorker.ts", import.meta.url), { type: "module" }));
  let split = new DetailSplit(buildings, k);
  let out: DetailResult[] = [];
  let done = -1;
  let epoch = 0;
  let resultEpoch = 0;
  /** Results per step number until every worker has delivered it. */
  let pending = new Map<number, (DetailResult | undefined)[]>();
  workers.forEach((worker, w) => {
    worker.onmessage = (e: MessageEvent<FromWorker & { epoch?: number }>) => {
      const m = e.data;
      if (m.type === "result" && m.epoch === resultEpoch) {
        const n = m.result.n;
        const got = pending.get(n) ?? new Array<DetailResult | undefined>(k).fill(undefined);
        got[w] = m.result;
        pending.set(n, got);
        // Steps complete in order (each worker processes its queue in order).
        while (pending.get(done + 1)?.every(Boolean)) {
          out.push(mergeResults(pending.get(done + 1) as DetailResult[]));
          pending.delete(done + 1);
          done++;
        }
      } else if (m.type === "error") {
        console.error("detail worker:", m.message);
      }
    };
  });
  const send = (w: number, m: ToWorker) => workers[w]!.postMessage({ ...m, epoch });
  for (let w = 0; w < k; w++) send(w, { type: "reset", seed, ...(houses ? { houses } : {}), ...(blocks ? { blocks } : {}), ...(town ? { town } : {}) });
  return {
    post(step) {
      split.split(step).forEach((part, w) => send(w, { type: "step", step: part }));
    },
    drain() {
      const r = out;
      out = [];
      return r;
    },
    get done() {
      return done;
    },
    reset(s, b, t = town) {
      epoch++;
      resultEpoch = epoch;
      out = [];
      done = -1;
      pending = new Map();
      split = new DetailSplit(b, k);
      for (let w = 0; w < k; w++) send(w, { type: "reset", seed: s, ...(houses ? { houses } : {}), ...(blocks ? { blocks } : {}), ...(t ? { town: t } : {}) });
    },
    dispose() {
      for (const w of workers) w.terminate();
    },
  };
}

/** A mobile home's slide that the engine sees from its step `n` on. */
interface LagSlide {
  before: BlockBuilding;
  after: BlockBuilding;
  by: { x: number; z: number };
  n: number;
  /** The members it has taken along (house:member): they go on standing to it as the engine has them, until the engine has seen it. */
  took: Set<string>;
}
/** A member's box in its own frame: its middle, and half its length, width and thickness. */
interface MemberBox {
  c: Vec3;
  half: readonly [number, number, number];
}
const memberBoxes = new WeakMap<Framing, Map<number, MemberBox>>();
function boxOf(f: Framing, member: number): MemberBox {
  const had = memberBoxes.get(f) ?? memberBoxes.set(f, new Map()).get(f)!;
  let box = had.get(member);
  if (!box) {
    const pts = f.members[member]!.shapes.flatMap(shapePoints);
    const [x, y, z] = (["x", "y", "z"] as const).map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))] as const) as [[number, number], [number, number], [number, number]];
    box = { c: { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, z: (z[0] + z[1]) / 2 }, half: [(x[1] - x[0]) / 2, (z[1] - z[0]) / 2, (y[1] - y[0]) / 2] };
    had.set(member, box);
  }
  return box;
}
/** A member at most this high over a unit's top (m) lies on it, or on a pile there; one higher is flying. */
const LIES_ON = 0.3;
/** One farther than this outside a unit's corners (m) has nothing to do with it: the longest is 15 m. */
const SLIDE_REACH = 20;

/** Member poses of the detailed houses, kept in the sim for the renderer (read-only there). */
export class DetailView {
  /** House index → its framing and current member poses (7 floats each: pos, quat). */
  readonly houses = new Map<number, { framing: Framing; poses: Float32Array; building: Building }>();
  /** Increases on any change: houses added/removed or poses moved. */
  version = 0;
  /** Per house, increases when its poses change. */
  readonly houseVersion = new Map<number, number>();
  /** Per house, per member: the house version at which that member last moved. */
  readonly stamps = new Map<number, Uint32Array>();
  /** Inspected houses (Spec 13): connection loads (N) and attached members at detail step `n`. */
  readonly inspection = new Map<number, { loads: Float32Array; attached: Uint8Array; n: number }>();
  /** Per house: failed connections, when (sim s), in what roof wind (mph) and at what load (N). */
  readonly failedAt = new Map<number, Map<number, { time: number; mph: number; load: number }>>();

  inspected(index: number, loads: Float32Array, attached: Uint8Array, n: number): void {
    if (this.houses.has(index)) this.inspection.set(index, { loads, attached, n });
  }

  failed(index: number, con: number, at: { time: number; mph: number; load: number }): void {
    let m = this.failedAt.get(index);
    if (!m) this.failedAt.set(index, (m = new Map()));
    if (!m.has(con)) m.set(con, at);
  }

  add(index: number, building: Building, framing: Framing): void {
    const poses = new Float32Array(framing.members.length * 7);
    const q = [0, Math.sin(building.yaw / 2), 0, Math.cos(building.yaw / 2)] as const;
    const c = Math.cos(building.yaw);
    const s = Math.sin(building.yaw);
    framing.members.forEach((m, i) => {
      // World pose of an intact member: rotate by the house yaw, then translate.
      poses[i * 7] = building.x + m.pos.x * c + m.pos.z * s;
      poses[i * 7 + 1] = m.pos.y;
      poses[i * 7 + 2] = building.z - m.pos.x * s + m.pos.z * c;
      // q_house ⊗ q_member
      const [ax, ay, az, aw] = q;
      const [bx, by, bz, bw] = m.q;
      poses[i * 7 + 3] = aw * bx + ax * bw + ay * bz - az * by;
      poses[i * 7 + 4] = aw * by - ax * bz + ay * bw + az * bx;
      poses[i * 7 + 5] = aw * bz + ax * by - ay * bx + az * bw;
      poses[i * 7 + 6] = aw * bw - ax * bx - ay * by - az * bz;
    });
    this.houses.set(index, { framing, poses, building });
    this.frozen.delete(index);
    this.houseVersion.set(index, 0);
    this.stamps.set(index, new Uint32Array(framing.members.length));
    this.version++;
  }

  remove(index: number): void {
    this.houses.delete(index);
    this.froze(index);
    this.inspection.delete(index);
    this.failedAt.delete(index);
    this.houseVersion.delete(index);
    this.stamps.delete(index);
    this.version++;
  }

  /** The engine's poses from its step `n`. */
  apply(poses: Float32Array, n = Infinity): void {
    const bumped = new Set<number>();
    const moved = (i: number, member: number) => {
      if (!bumped.has(i)) this.houseVersion.set(i, (this.houseVersion.get(i) ?? 0) + 1);
      bumped.add(i);
      this.stamps.get(i)![member] = this.houseVersion.get(i)!;
    };
    // It has seen these slides now: where it has a member counts, also where it moved nothing.
    if (this.lag.some((s) => s.n <= n)) {
      this.lag = this.lag.filter((s) => s.n > n);
      for (const [i, at] of this.engineAt)
        for (const [member, p] of [...at]) {
          this.place(i, member, p);
          moved(i, member);
        }
    }
    for (let k = 0; k < poses.length; k += 9) {
      const i = poses[k]!;
      const h = this.houses.get(i);
      if (!h) continue;
      const member = poses[k + 1]!;
      moved(i, member);
      const o = member * 7;
      for (let j = 0; j < 7; j++) h.poses[o + j] = poses[k + 2 + j]!;
      if (this.lag.length) this.place(i, member, { x: poses[k + 2]!, z: poses[k + 4]! });
    }
    if (bumped.size) this.version++;
  }

  /** Mobile homes' slides the engine hasn't seen yet (Spec 22 v1.17). */
  private lag: LagSlide[] = [];
  /** Per house: the members shown elsewhere for it, and where the engine has them. */
  private readonly engineAt = new Map<number, Map<number, { x: number; z: number }>>();
  /** Houses the engine is done with. */
  private readonly frozen = new Set<number>();

  /**
   * A mobile home slid off its piers (BLDG-31). It stands there now, but the engine learns of it in its step `n`, up to 0.25 s from now: until
   * its poses from then on arrive, the loose members that the unit encloses or has on it are shown going along. Those of a frozen house go for good.
   */
  slid(b: BlockBuilding, n: number): void {
    if (!b.shift || !this.houses.size) return;
    const s: LagSlide = { before: { ...b, shift: null }, after: { ...b, shift: { ...b.shift } }, by: { ...b.shift }, n, took: new Set() };
    this.lag.push(s);
    for (const [i, { poses }] of this.houses) {
      const stamps = this.stamps.get(i)!;
      const v = this.houseVersion.get(i)! + 1;
      stamps.forEach((stamp, m) => {
        // (Never moved: it stands on its house.)
        if (!stamp) return;
        const [x, z] = [poses[m * 7]!, poses[m * 7 + 2]!];
        if (this.frozen.has(i)) this.along(s, i, m);
        else this.place(i, m, this.engineAt.get(i)?.get(m) ?? { x, z });
        if (poses[m * 7] === x && poses[m * 7 + 2] === z) return;
        stamps[m] = v;
        this.houseVersion.set(i, v);
      });
    }
    this.version++;
  }
  /** Show a member where the engine has it, or along with the slides it hasn't seen. */
  private place(i: number, member: number, at: { x: number; z: number }): void {
    const { poses } = this.houses.get(i)!;
    poses[member * 7] = at.x;
    poses[member * 7 + 2] = at.z;
    let went = false;
    for (const s of this.lag) if (this.along(s, i, member)) went = true;
    if (went) (this.engineAt.get(i) ?? this.engineAt.set(i, new Map()).get(i)!).set(member, at);
    else this.engineAt.get(i)?.delete(member);
  }
  /** Take a member along with a slide, if it is the unit's to take, by its own box: what the town's engine would carry, and what leaned on it. */
  private along(s: LagSlide, i: number, member: number): boolean {
    const { framing, poses } = this.houses.get(i)!;
    const o = member * 7;
    const p = { x: poses[o]!, y: poses[o + 1]!, z: poses[o + 2]! };
    if (!s.took.has(`${i}:${member}`)) {
      if (Math.hypot(p.x - s.after.x, p.z - s.after.z) > Math.hypot(s.after.width, s.after.depth) / 2 + SLIDE_REACH) return false;
      const { c, half } = boxOf(framing, member);
      const q: Q = [poses[o + 3]!, poses[o + 4]!, poses[o + 5]!, poses[o + 6]!];
      const d = qrot(q, c);
      const mid = { x: p.x + d.x, y: p.y + d.y, z: p.z + d.z };
      if (!blockShiftCarries(s.before, s.after, mid, q, half, LIES_ON) && !solidOverlaps(s.before, mid, q, half)) return false;
      s.took.add(`${i}:${member}`);
    }
    poses[o] = p.x + s.by.x;
    poses[o + 2] = p.z + s.by.z;
    return true;
  }
  /** The engine is done with a house: its pieces stay where they are shown. */
  froze(index: number): void {
    this.frozen.add(index);
    this.engineAt.delete(index);
  }

  clear(): void {
    this.houses.clear();
    this.lag = [];
    this.engineAt.clear();
    this.frozen.clear();
    this.houseVersion.clear();
    this.stamps.clear();
    this.inspection.clear();
    this.failedAt.clear();
    this.version++;
  }
}
