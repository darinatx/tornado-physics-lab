/**
 * The town's power lines (Spec 23): where the poles stand, and what the wind, their neighbors, falling trees
 * and flying pieces do to them. Seeded on their own stream, so nothing else in the town changes with them.
 */
import { DAMAGE_RANGE_RMAX } from "../config/buildings";
import { POLES } from "../config/poles";
import type { PoleClass } from "../config/poles";
import { MS_PER_MPH } from "../config/units";
import { footprint } from "../core/blocks/layout";
import type { BlockSpec } from "../core/blocks/types";
import type { Building } from "../core/damage/types";
import { hangingPull, loadPerSpeed, makePole, nextWind, poleLoad, poleMass, stepPole, wiresPart, WIRES_HOLD } from "../core/poles/load";
import type { PoleLoad, PoleSpec } from "../core/poles/load";
import { hotZoneWorld } from "../core/storm/surfaceSample";
import { ARM, pavedWithin } from "../core/terrain/paving";
import type { Paving } from "../core/terrain/paving";
import type { Terrain } from "../core/terrain/roughness";
import type { TreeSpec } from "../core/trees/tree";
import { WindRateBound } from "../core/wind/rateBound";
import type { TornadoState } from "../core/wind/types";
import { windAt } from "../core/wind/windField";
import { createRng } from "./rng";

/** Every pole of the town, line by line from the west. */
export function polesOf(seed: number, paving: Paving, houses: readonly Building[], blocks: readonly Pick<BlockSpec, "x" | "z" | "yaw" | "width" | "depth">[], trees: readonly Pick<TreeSpec, "x" | "z" | "dbh">[]): PoleSpec[] {
  const rng = createRng((seed ^ 0x510e527f) >>> 0);
  const out: PoleSpec[] = [];
  const feet = [...blocks.map((b) => footprint([b])), ...houses.map((b) => footprint([b]))];
  let line = 0;
  for (let j = 1; j < paving.nz; j += POLES.everyStreet) {
    const mid = paving.z0 + j * paving.blockZ;
    const side = rng() < 0.5 ? -1 : 1;
    const z = mid + side * POLES.fromMiddle;
    const trunks = trees.filter((t) => Math.abs(t.z - z) < 2);
    const walls = feet.filter((f) => f.z0 < z + POLES.wallClear && f.z1 > z - POLES.wallClear);
    // The street's stretches without a gap.
    for (let i = 0; i < paving.nx; i++) {
      const open = (k: number) => k < paving.nx && (paving.arms[k + j * (paving.nx + 1)]! & ARM.east) !== 0;
      if (!open(i)) continue;
      const first = i;
      while (open(i + 1)) i++;
      const cls: PoleClass = rng() < POLES.class4 ? 4 : 5;
      const from = paving.x0 + first * paving.blockX;
      const n = Math.round(((i + 1 - first) * paving.blockX) / POLES.step);
      const clear = (x: number) => !pavedWithin(paving, x, z, POLES.paveClear) && trunks.every((t) => Math.hypot(t.x - x, t.z - z) > t.dbh / 2 + POLES.trunkClear) && walls.every((f) => x < f.x0 - POLES.wallClear || x > f.x1 + POLES.wallClear);
      const ok = Array.from({ length: n + 1 }, (_, k) => clear(from + k * POLES.step));
      for (const xs of chains(ok, rng)) {
        xs.forEach((q, k) => out.push(makePole({ id: out.length, line, k, x: from + q * POLES.step, z, cls }, rng)));
        line++;
      }
    }
  }
  return out;
}

/** Runs of places 40–45 m apart among those free: as few runs, and as many poles in them, as the places allow. */
function chains(ok: readonly boolean[], rng: () => number): number[][] {
  const [a, b] = [Math.round(POLES.spacing[0] / POLES.step), Math.round(POLES.spacing[1] / POLES.step)];
  const out: number[][] = [];
  let start = 0;
  while (start < ok.length) {
    // The farthest a run from anywhere in the first span gets, and the way there.
    const from = new Int32Array(ok.length).fill(-2);
    let far = -1;
    for (let k = start; k < ok.length; k++) {
      if (!ok[k]) continue;
      if (k < start + b) from[k] = -1;
      else {
        const back: number[] = [];
        for (let d = a; d <= b; d++) if (k - d >= start && from[k - d]! > -2) back.push(k - d);
        if (!back.length) continue;
        from[k] = back[Math.floor(rng() * back.length)]!;
      }
      far = k;
    }
    if (far < 0) break;
    const run: number[] = [];
    for (let k = far; k >= 0; k = from[k]!) run.push(k);
    run.reverse();
    if (run.length >= POLES.least) out.push(run);
    start = far + a;
  }
  return out;
}

export interface PoleStateNow {
  /** DI 24: 0 whole, 1 a conductor off its insulator, 2 its arm broken, 3 leaning, 4 broken. */
  dod: number;
  lean: number;
  /** Way it leans, or fell (rad, from +x toward +z). */
  leanDir: number;
  /** When it broke (s; Infinity: stands), and the wind at its wires then (mph) and before (peak). */
  brokenAt: number;
  mph: number;
  peak: number;
  /** What broke it, when not the wind on it alone. */
  by: "wind" | "row" | "tree" | "debris";
  /** It fell where it reached nothing: laid down at once, drawn falling. */
  laid: boolean;
  /** Its body once broken: where its foot is and how it lies. */
  pos: [number, number, number];
  q: [number, number, number, number];
}

/** The wires from a pole to the next one in its line. */
export const SPAN = { strung: 0, down: 1 } as const;

/** Floats per pole in a drain. */
export const POLE_STRIDE = 16;
const BY = ["wind", "row", "tree", "debris"] as const;

export interface PoleBreak {
  index: number;
  time: number;
  /** Way it falls (rad, from +x toward +z). */
  dir: number;
}

export class PoleStand {
  readonly states: PoleStateNow[];
  /** By pole: the wires from it to the next in its line (`down` at a line's end). */
  readonly spans: Uint8Array;
  version = 0;
  /** Look at every pole every step (tests). */
  everyStep = false;
  checks = 0;
  private readonly due: Int32Array;
  private readonly bound = new WindRateBound(POLES.rateFloor);
  private n = 0;
  /** Broken ones still on their wires. */
  private hanging = new Set<number>();
  /** Loads on their way: a falling tree's, a piece's. */
  private pulls: { at: number; index: number; x: number; z: number; by: "tree" | "debris" }[] = [];
  private readonly touched = new Set<number>();
  private readonly view = new Set<number>();
  /** Lines by their z, for what flies through. */
  private readonly lines: { z: number; x0: number; x1: number; first: number; last: number }[] = [];
  private readonly per: { m: number; c: number }[];
  private readonly wind = new Float64Array(2 * POLES.heights.length);
  private readonly load: PoleLoad = { mx: 0, mz: 0, conductor: 0 };

  constructor(readonly specs: readonly PoleSpec[]) {
    this.states = specs.map((p) => ({ dod: 0, lean: 0, leanDir: 0, brokenAt: Infinity, mph: 0, peak: 0, by: "wind", laid: false, pos: [p.x, 0, p.z], q: [0, 0, 0, 1] }));
    this.spans = new Uint8Array(specs.length);
    this.due = new Int32Array(specs.length);
    this.per = specs.map((p) => loadPerSpeed(p, 1));
    specs.forEach((p, i) => {
      if (this.next(i) < 0) this.spans[i] = SPAN.down;
      const l = this.lines[this.lines.length - 1];
      if (l && specs[l.first]!.line === p.line) {
        l.x1 = p.x;
        l.last = i;
      } else this.lines.push({ z: p.z, x0: p.x, x1: p.x, first: i, last: i });
    });
  }

  /** The next pole in its line (+1 east, −1 west), or −1. */
  next(i: number, way: 1 | -1 = 1): number {
    const o = this.specs[i + way];
    return o && o.line === this.specs[i]!.line ? i + way : -1;
  }
  stands(i: number): boolean {
    return this.states[i]!.dod < 4;
  }
  private strung(i: number, way: 1 | -1): boolean {
    return (way > 0 ? this.spans[i] : this.next(i, -1) < 0 ? SPAN.down : this.spans[i - 1]) === SPAN.strung;
  }

  /** What a standing pole holds on one side: length of wire to the next thing that holds it (m), and the mass
   *  of broken poles that hang between (kg). */
  private side(i: number, way: 1 | -1): { gap: number; mass: number } {
    let k = i;
    let mass = 0;
    while (this.strung(k, way)) {
      k = this.next(k, way);
      if (!this.hanging.has(k)) break;
      mass += poleMass(this.specs[k]!);
    }
    return { gap: Math.abs(this.specs[k]!.x - this.specs[i]!.x), mass };
  }

  /** Wire it holds now (m): half of what is on each side. */
  held(i: number): number {
    return (this.side(i, 1).gap + this.side(i, -1).gap) / 2;
  }

  private spanDown(i: number): void {
    if (this.spans[i] === SPAN.down) return;
    this.spans[i] = SPAN.down;
    this.touch(i);
    // Its two poles carry less from now on.
    for (const k of [i, i + 1]) if (k < this.specs.length) this.due[k] = 0;
  }
  private touch(i: number): void {
    this.touched.add(i);
    this.view.add(i);
    this.version++;
  }

  /** One damage step. `onBreak` hears each pole whose wood breaks. */
  update(s: TornadoState, terrain: Terrain, time: number, onBreak?: (b: PoleBreak) => void): void {
    const n = this.n++;
    // Down off their wires, and wires that can't take a gap's wind.
    for (const i of this.hanging) {
      if (time - this.states[i]!.brokenAt >= POLES.hang) {
        this.hanging.delete(i);
        if (this.next(i, -1) >= 0) this.spanDown(i - 1);
        this.spanDown(i);
        continue;
      }
      let a = i;
      while (this.strung(a, -1) && (a === i || this.hanging.has(a))) a--;
      let b = i;
      while (this.strung(b, 1) && (b === i || this.hanging.has(b))) b++;
      const p = this.specs[i]!;
      const w = windAt({ x: p.x, y: POLES.arm.y, z: p.z }, s, terrain);
      if (wiresPart(this.specs[b]!.x - this.specs[a]!.x, w.z)) for (let k = a; k < b; k++) this.spanDown(k);
    }
    const pulled = new Map<number, { x: number; z: number; by: "tree" | "debris" }>();
    if (this.pulls.length) {
      for (const p of this.pulls) if (p.at <= time) pulled.set(p.index, { x: (pulled.get(p.index)?.x ?? 0) + p.x, z: (pulled.get(p.index)?.z ?? 0) + p.z, by: p.by });
      this.pulls = this.pulls.filter((p) => p.at > time);
      for (const i of pulled.keys()) this.due[i] = 0;
    }
    // Neighbors of what hangs are looked at every step.
    const busy = new Set<number>(pulled.keys());
    for (const i of this.hanging) for (const way of [1, -1] as const) {
      let k = i;
      while (this.strung(k, way)) {
        k = this.next(k, way);
        if (!this.hanging.has(k)) break;
      }
      if (this.stands(k)) busy.add(k);
    }
    const active = s.vMax > 0;
    if (!active && !busy.size) return;
    if (!this.bound.begin(s, terrain, time)) this.due.fill(0);
    const skip = !this.everyStep && this.bound.known;
    const range = DAMAGE_RANGE_RMAX * s.rMax;
    const hz = active ? hotZoneWorld(s.storm) : null;
    const broke: number[] = [];
    for (let i = 0; i < this.specs.length; i++) {
      const own = busy.has(i);
      if (!own && ((skip && this.due[i]! > n) || !active)) continue;
      const st = this.states[i]!;
      if (st.dod >= 4) continue;
      const p = this.specs[i]!;
      const far = (p.x - s.center.x) ** 2 + (p.z - s.center.z) ** 2 > range * range;
      if (!own && far && !(hz && (p.x - hz.x) ** 2 + (p.z - hz.z) ** 2 <= hz.r * hz.r)) continue;
      this.checks++;
      const at = { x: p.x, y: POLES.heights[4], z: p.z };
      const w = windAt(at, s, terrain);
      const u = Math.hypot(w.x, w.z);
      st.peak = Math.max(st.peak, u / MS_PER_MPH);
      const [e, o] = [this.side(i, 1), this.side(i, -1)];
      const held = (e.gap + o.gap) / 2;
      const per = this.per[i]!;
      const pole = loadPerSpeed(p, 0).m;
      const next = nextWind(p, st, held, { m: pole + (per.m - pole) * held, c: per.c * held });
      const extra = pulled.get(i);
      const mass = e.mass - o.mass;
      // (Below there the wind is no stronger; 3% for the wires just above.)
      if (u < 0.97 * next && !extra && !mass) {
        if (skip) this.due[i] = n + this.bound.wait(p.x, p.z, 0.97 * next - u, POLES.maxSkip, far);
        continue;
      }
      POLES.heights.forEach((h, k) => {
        const v = k === 4 ? w : windAt({ x: p.x, y: h, z: p.z }, s, terrain);
        this.wind[2 * k] = v.x;
        this.wind[2 * k + 1] = v.z;
      });
      const before = st.dod;
      const lean = st.lean;
      const pull = { x: hangingPull(mass) + (extra?.x ?? 0), z: extra?.z ?? 0 };
      if (stepPole(p, st, poleLoad(p, this.wind, held, st.dod >= 2, this.load), pull)) {
        st.brokenAt = time;
        st.mph = u / MS_PER_MPH;
        st.by = extra ? extra.by : e.mass || o.mass ? "row" : "wind";
        broke.push(i);
      }
      if (st.dod !== before || st.lean !== lean) this.touch(i);
    }
    // (After the step: one pole's break is the next one's load only from the next step on.)
    for (const i of broke) {
      this.hanging.add(i);
      for (const way of [1, -1] as const) if (this.next(i, way) >= 0) this.due[this.next(i, way)] = 0;
      onBreak?.({ index: i, time, dir: this.states[i]!.leanDir });
    }
  }

  /** Something loads the wires at (x, z of the line) at `at` s with `force` N: its two poles hold it. */
  private strike(first: number, x: number, force: number, at: number, by: "tree" | "debris"): void {
    let i = first;
    while (this.next(i) >= 0 && this.specs[i + 1]!.x < x) i++;
    if (this.next(i) < 0 || this.spans[i] !== SPAN.strung) return;
    const [a, b] = [this.specs[i]!, this.specs[i + 1]!];
    const share = (x - a.x) / (b.x - a.x);
    // A tree hangs on the wires and draws its two poles together; a piece pushes them the way it flies.
    const f = force * POLES.arm.y;
    if (by === "debris") this.pulls.push({ at, index: i, x: 0, z: f * (1 - share), by }, { at, index: i + 1, x: 0, z: f * share, by });
    else {
      const t = Math.min(f, WIRES_HOLD * POLES.arm.y);
      this.pulls.push({ at, index: i, x: t * (1 - share), z: 0, by }, { at, index: i + 1, x: -t * share, z: 0, by });
      if (force > WIRES_HOLD) this.spanDown(i);
    }
  }

  /** A tree (or its top) that comes down from (x, z) toward `dir`: does it land on a line's wires? `height` m
   *  from the ground to its tip, `mass` kg, at time `at`. */
  treeFalls(x: number, z: number, dir: number, height: number, mass: number, at: number): void {
    const [dx, dz] = [Math.cos(dir), Math.sin(dir)];
    if (Math.abs(dz) < 1e-3) return;
    for (const l of this.lines) {
      const s = (l.z - z) / dz;
      // It swings through the wires' height there if it is long enough to.
      if (s < 0 || Math.hypot(s, POLES.band[0]) > height) continue;
      const at_ = x + s * dx;
      if (at_ > l.x0 && at_ < l.x1) this.strike(l.first, at_, mass * 9.81, at, "tree");
    }
  }

  /** Does a step between these heights come by the wires, for a piece of this size (m)? */
  atWires(y0: number, y1: number, size: number): boolean {
    const lo = POLES.band[0] - size / 2;
    const hi = POLES.band[1] + size / 2;
    return !((y0 < lo && y1 < lo) || (y0 > hi && y1 > hi));
  }

  /** A heavy piece (or vehicle) `size` m across that went from `a` to `b` in a step: did it meet a line's wires? */
  pieceFlies(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, size: number, mass: number, speed: number, at: number): void {
    if (!this.atWires(a.y, b.y, size) || a.z === b.z) return;
    const lo = POLES.band[0] - size / 2;
    const hi = POLES.band[1] + size / 2;
    for (const l of this.lines) {
      const t = (l.z - a.z) / (b.z - a.z);
      if (t < 0 || t >= 1) continue;
      const y = a.y + t * (b.y - a.y);
      const x = a.x + t * (b.x - a.x);
      if (y < lo || y > hi || x <= l.x0 || x >= l.x1) continue;
      const met = POLES.wires.filter((w) => Math.abs(w.y - y) < size / 2).length;
      if (!met) continue;
      const brief = Math.min(1, (4 * 2 * POLES.give) / (Math.max(speed, 1) * POLES.sway));
      this.strike(l.first, x, Math.sign(b.z - a.z) * brief * Math.min((mass * speed * speed) / (2 * POLES.give), met * POLES.stops), at, "debris");
    }
  }

  /** A broken pole's body moved. */
  moveBody(i: number, pos: { x: number; y: number; z: number }, q: readonly number[]): void {
    const st = this.states[i];
    if (!st) return;
    if (Math.hypot(pos.x - st.pos[0], pos.y - st.pos[1], pos.z - st.pos[2]) < 0.01 && Math.abs(q[0]! * st.q[0] + q[1]! * st.q[1] + q[2]! * st.q[2] + q[3]! * st.q[3]) > 0.99999) return;
    st.pos = [pos.x, pos.y, pos.z];
    st.q = [q[0]!, q[1]!, q[2]!, q[3]!];
    this.touch(i);
  }

  /** It lies here from the end of its fall on. */
  lay(i: number, pos: { x: number; y: number; z: number }, q: readonly [number, number, number, number]): void {
    const st = this.states[i]!;
    st.laid = true;
    st.pos = [pos.x, pos.y, pos.z];
    st.q = [...q];
    this.touch(i);
  }

  drain(): { idx: Int32Array; data: Float32Array } {
    const idx = Int32Array.from(this.touched);
    const data = new Float32Array(idx.length * POLE_STRIDE);
    idx.forEach((i, k) => {
      const s = this.states[i]!;
      data.set([s.dod, s.lean, s.leanDir, s.brokenAt, s.mph, s.peak, BY.indexOf(s.by), ...s.pos, ...s.q, this.spans[i]!, s.laid ? 1 : 0], k * POLE_STRIDE);
    });
    this.touched.clear();
    return { idx, data };
  }
  receive(idx: Int32Array, data: Float32Array): void {
    idx.forEach((i, k) => {
      const d = data.subarray(k * POLE_STRIDE, (k + 1) * POLE_STRIDE);
      Object.assign(this.states[i]!, { dod: d[0]!, lean: d[1]!, leanDir: d[2]!, brokenAt: d[3]!, mph: d[4]!, peak: d[5]!, by: BY[d[6]!]!, pos: [d[7]!, d[8]!, d[9]!], q: [d[10]!, d[11]!, d[12]!, d[13]!], laid: d[15]! > 0 });
      this.spans[i] = d[14]!;
      this.view.add(i);
    });
    if (idx.length) this.version++;
  }
  takeViewChanges(): number[] {
    const out = [...this.view];
    this.view.clear();
    return out;
  }
}
