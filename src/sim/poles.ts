/**
 * The town's power lines (Spec 23): where the poles stand, and what the wind, their neighbors, falling trees
 * and flying pieces do to them. Seeded on their own stream, so nothing else in the town changes with them.
 */
import { grown } from "../core/math/grow";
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
import { ViewChanges } from "./viewChanges";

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

/** Lines along any street (Spec 24): from the first free place on, each pole the farthest on that is free and keeps the wires near the row; a
 *  new line where one can't go on. `at`: the row's point s m along. Poles are numbered from `id0`, lines from `line0`. */
export function polesAlong(rng: () => number, at: (s: number) => Place, length: number, free: (p: Place) => boolean, id0 = 0, line0 = 0): PoleSpec[] {
  const out: PoleSpec[] = [];
  const long: number = POLES.spacing[1];
  let line = line0;
  for (let from = 0; from <= length - 2 * POLES.shortest; ) {
    if (!free(at(from))) {
      from += POLES.step;
      continue;
    }
    // (On the outside of a bend the row is longer than the street.)
    const spans = (s: number, l: number) => {
      const [p, m, e] = [at(s), at(s + l / 2), at(s + l)];
      return Math.hypot(e.x - p.x, e.z - p.z) <= long && Math.hypot(m.x - (p.x + e.x) / 2, m.z - (p.z + e.z) / 2) <= POLES.bow && free(e);
    };
    // Where the farthest place leads nowhere, a nearer one: back to where the line can go on.
    let best: number[] = [from];
    const row: number[] = [from];
    const dead = new Set<number>();
    const go = (s: number): boolean => {
      if (s > best[best.length - 1]!) best = [...row];
      for (let l = long; l >= POLES.shortest; l -= POLES.step) {
        if (s + l > length || dead.has(s + l) || !spans(s, l)) continue;
        row.push(s + l);
        if (go(s + l)) return true;
        row.pop();
        dead.add(s + l);
      }
      return s + long > length;
    };
    go(from);
    if (best.length >= POLES.least) out.push(...held(rng, best.map(at), free, id0 + out.length, line++));
    from = best[best.length - 1]! + POLES.shortest;
  }
  return out;
}

/** A line's poles at these places, each with the way its wires run and a guy or a brace where they pull it to one side. */
function held(rng: () => number, row: readonly Place[], free: (p: Place) => boolean, id0: number, line: number): PoleSpec[] {
  const cls: PoleClass = rng() < POLES.class4 ? 4 : 5;
  const toward = (k: number): [number, number] => {
    const [a, b] = [row[k]!, row[k + 1]!];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    return [(b.x - a.x) / l, (b.z - a.z) / l];
  };
  return row.map((p, k) => {
    const way: [number, number, number, number] = [...toward(Math.max(0, k - 1)), ...toward(Math.min(row.length - 2, k))];
    // The way its wires pull: into the bend, or back along the line from its end.
    let [px, pz] = k === 0 ? [way[0], way[1]] : k === row.length - 1 ? [-way[0], -way[1]] : [way[2] - way[0], way[3] - way[1]];
    const l = Math.hypot(px, pz);
    const pole = { id: id0 + k, line, k, x: p.x, z: p.z, cls, way };
    if (l < POLES.guy.from) return makePole(pole, rng);
    [px, pz] = [px / l, pz / l];
    // A guy, or where a street or drive is in its way a steeper one, or a brace. (Else the pole stands by itself, set deeper.)
    const at = ([out, brace]: readonly [number, boolean]) => ({ x: p.x - out * px, z: p.z - out * pz, brace });
    const stay = ([[POLES.guy.out, false], [POLES.guy.steep, false], [-POLES.guy.brace, true], [-POLES.guy.steep, true]] as const).map(at).find(free);
    return makePole({ ...pole, ...(stay && { stay }) }, rng);
  });
}
interface Place {
  x: number;
  z: number;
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

/** What a piece flying into `met` wires pushes the line with (N), as a steady push that bends the poles as much. */
function flight(speed: number, mass: number, met: number): number {
  const brief = Math.min(1, (4 * 2 * POLES.give) / (Math.max(speed, 1) * POLES.sway));
  return brief * Math.min((mass * speed * speed) / (2 * POLES.give), met * POLES.stops);
}

export interface PoleBreak {
  index: number;
  time: number;
  /** Way it falls (rad, from +x toward +z). */
  dir: number;
}

/** Cells the spans are looked up by (m): a couple of spans long. */
const CELL = 100;
const NONE: readonly number[] = [];
const newPoleState = (p: PoleSpec): PoleStateNow => ({ dod: 0, lean: 0, leanDir: 0, brokenAt: Infinity, mph: 0, peak: 0, by: "wind", laid: false, pos: [p.x, 0, p.z], q: [0, 0, 0, 1] });

export class PoleStand {
  readonly states: PoleStateNow[];
  /** By pole: the wires from it to the next in its line (`down` at a line's end). */
  spans: Uint8Array;
  version = 0;
  /** Look at every pole every step (tests). */
  everyStep = false;
  checks = 0;
  private due: Int32Array;
  private readonly bound = new WindRateBound(POLES.rateFloor);
  private n = 0;
  /** Broken ones still on their wires. */
  private hanging = new Set<number>();
  /** Loads on their way: a falling tree's, a piece's. */
  private pulls: { at: number; index: number; x: number; z: number; by: "tree" | "debris" }[] = [];
  private readonly touched = new Set<number>();
  private readonly view = new ViewChanges();
  /** The spans of lines that don't run along x, by the cells they pass and in each by their first pole. */
  private readonly loose = new Map<number, number[]>();
  /** Lines by their z, for what flies through. */
  private readonly lines: { z: number; x0: number; x1: number; first: number; last: number }[] = [];
  private readonly per: { m: number; c: number }[];
  private readonly wind = new Float64Array(2 * POLES.heights.length);
  private readonly load: PoleLoad = { mx: 0, mz: 0, conductor: 0 };

  constructor(readonly specs: readonly PoleSpec[]) {
    this.states = specs.map(newPoleState);
    this.spans = new Uint8Array(specs.length);
    this.due = new Int32Array(specs.length);
    this.per = specs.map((p) => loadPerSpeed(p, 1));
    specs.forEach((_, i) => this.string(i));
  }

  /** Pole i's place in its line, and its wires to the next. */
  private string(i: number): void {
    const p = this.specs[i]!;
    const next = this.next(i);
    if (next < 0) this.spans[i] = SPAN.down;
    if (p.way) {
      if (next < 0) return;
      const q = this.specs[next]!;
      this.cells(p.x, p.z, q.x, q.z, (k) => {
        const l = this.loose.get(k);
        if (l) l.push(i);
        else this.loose.set(k, [i]);
      });
      return;
    }
    const l = this.lines[this.lines.length - 1];
    if (l && this.specs[l.first]!.line === p.line) {
      l.x1 = p.x;
      l.last = i;
    } else this.lines.push({ z: p.z, x0: p.x, x1: p.x, first: i, last: i });
  }

  /** The cells a box from one corner to the other touches. */
  private cells(xa: number, za: number, xb: number, zb: number, f: (k: number) => void): void {
    const at = (v: number) => Math.floor(v / CELL);
    for (let i = at(Math.min(xa, xb)); i <= at(Math.max(xa, xb)); i++) for (let j = at(Math.min(za, zb)); j <= at(Math.max(za, zb)); j++) f((i + 32768) * 65536 + (j + 32768));
  }

  /** The loose spans that may pass this box, in order. */
  private looseIn(xa: number, za: number, xb: number, zb: number): readonly number[] {
    if (!this.loose.size) return NONE;
    let out: number[] | null = null;
    let more = false;
    this.cells(xa, za, xb, zb, (k) => {
      const l = this.loose.get(k);
      if (!l) return;
      if (out) {
        out = [...out, ...l];
        more = true;
      } else out = l;
    });
    return more ? [...new Set(out!)].sort((a, b) => a - b) : (out ?? NONE);
  }

  /** A tile's poles join (Spec 24), numbered on from those there are; their lines are their own. The stand was made with a list of its own. */
  join(more: readonly PoleSpec[]): void {
    const specs = this.specs as PoleSpec[];
    const from = specs.length;
    const lines = from ? specs[from - 1]!.line + 1 : 0;
    this.spans = grown(this.spans, from + more.length);
    this.due = grown(this.due, from + more.length);
    for (const p of more) {
      specs.push({ ...p, id: specs.length, line: lines + p.line });
      this.states.push(newPoleState(p));
      this.per.push(loadPerSpeed(p, 1));
    }
    for (let i = from; i < specs.length; i++) this.string(i);
  }

  /** From one pole of a line to another: the way (unit x, z) and how far (m). */
  private between(a: number, b: number): { tx: number; tz: number; gap: number } {
    const [p, q] = [this.specs[a]!, this.specs[b]!];
    if (!p.way) return { tx: 1, tz: 0, gap: Math.abs(q.x - p.x) };
    const gap = Math.hypot(q.x - p.x, q.z - p.z);
    return { tx: gap ? (q.x - p.x) / gap : 1, tz: gap ? (q.z - p.z) / gap : 0, gap };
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
    return { gap: this.between(i, k).gap, mass };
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
      const g = this.between(a, b);
      if (wiresPart(g.gap, g.tx * w.z - g.tz * w.x)) for (let k = a; k < b; k++) this.spanDown(k);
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
      const mass = p.way ? e.mass + o.mass : e.mass - o.mass;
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
      if (p.way) {
        // What hangs on either side pulls along that side.
        const [ax, az, bx, bz] = p.way;
        const h = hangingPull(1);
        pull.x = h * (e.mass * bx - o.mass * ax) + (extra?.x ?? 0);
        pull.z = h * (e.mass * bz - o.mass * az) + (extra?.z ?? 0);
      }
      if (stepPole(p, st, poleLoad(p, this.wind, held, st.dod >= 2, this.load, e.gap / 2), pull)) {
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
    this.strikeAt(i, (x - a.x) / (b.x - a.x), force, at, by);
  }

  /** The same `share` of the way from pole i to the next. */
  private strikeAt(i: number, share: number, force: number, at: number, by: "tree" | "debris"): void {
    if (this.spans[i] !== SPAN.strung) return;
    const { tx, tz } = this.between(i, i + 1);
    // A tree hangs on the wires and draws its two poles together; a piece pushes them the way it flies.
    const f = force * POLES.arm.y;
    if (by === "debris") this.pulls.push({ at, index: i, x: -tz * f * (1 - share), z: tx * f * (1 - share), by }, { at, index: i + 1, x: -tz * f * share, z: tx * f * share, by });
    else {
      const t = Math.min(f, WIRES_HOLD * POLES.arm.y);
      this.pulls.push({ at, index: i, x: tx * t * (1 - share), z: tz * t * (1 - share), by }, { at, index: i + 1, x: -tx * t * share, z: -tz * t * share, by });
      if (force > WIRES_HOLD) this.spanDown(i);
    }
  }

  /** A tree (or its top) that comes down from (x, z) toward `dir`: does it land on a line's wires? `height` m
   *  from the ground to its tip, `mass` kg, at time `at`. */
  treeFalls(x: number, z: number, dir: number, height: number, mass: number, at: number): void {
    const [dx, dz] = [Math.cos(dir), Math.sin(dir)];
    for (const i of this.looseIn(x, z, x + dx * height, z + dz * height)) {
      const c = this.cross(i, x, z, dx, dz);
      if (c && Math.hypot(c.s, POLES.band[0]) <= height) this.strikeAt(i, c.share, mass * 9.81, at, "tree");
    }
    if (Math.abs(dz) < 1e-3) return;
    for (const l of this.lines) {
      const s = (l.z - z) / dz;
      // It swings through the wires' height there if it is long enough to.
      if (s < 0 || Math.hypot(s, POLES.band[0]) > height) continue;
      const at_ = x + s * dx;
      if (at_ > l.x0 && at_ < l.x1) this.strike(l.first, at_, mass * 9.81, at, "tree");
    }
  }

  /** Where the way from (x, z) along (dx, dz) crosses the span from pole i: how many times (dx, dz) on, and the share of the span. */
  private cross(i: number, x: number, z: number, dx: number, dz: number): { s: number; share: number } | null {
    const [a, b] = [this.specs[i]!, this.specs[i + 1]!];
    const [ex, ez] = [b.x - a.x, b.z - a.z];
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-9) return null;
    const s = ((a.x - x) * ez - (a.z - z) * ex) / det;
    const share = ((a.x - x) * dz - (a.z - z) * dx) / det;
    return s >= 0 && share > 0 && share < 1 ? { s, share } : null;
  }

  /** Does a step between these heights come by the wires, for a piece of this size (m)? */
  atWires(y0: number, y1: number, size: number): boolean {
    const lo = POLES.band[0] - size / 2;
    const hi = POLES.band[1] + size / 2;
    return !((y0 < lo && y1 < lo) || (y0 > hi && y1 > hi));
  }

  /** A heavy piece (or vehicle) `size` m across that went from `a` to `b` in a step: did it meet a line's wires? */
  pieceFlies(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, size: number, mass: number, speed: number, at: number): void {
    if (!this.atWires(a.y, b.y, size)) return;
    const lo = POLES.band[0] - size / 2;
    const hi = POLES.band[1] + size / 2;
    for (const i of this.looseIn(a.x, a.z, b.x, b.z)) {
      const c = this.cross(i, a.x, a.z, b.x - a.x, b.z - a.z);
      if (!c || c.s >= 1) continue;
      const y = a.y + c.s * (b.y - a.y);
      const met = y < lo || y > hi ? 0 : POLES.wires.filter((w) => Math.abs(w.y - y) < size / 2).length;
      if (!met) continue;
      const { tx, tz } = this.between(i, i + 1);
      this.strikeAt(i, c.share, Math.sign(tx * (b.z - a.z) - tz * (b.x - a.x)) * flight(speed, mass, met), at, "debris");
    }
    if (a.z === b.z) return;
    for (const l of this.lines) {
      const t = (l.z - a.z) / (b.z - a.z);
      if (t < 0 || t >= 1) continue;
      const y = a.y + t * (b.y - a.y);
      const x = a.x + t * (b.x - a.x);
      if (y < lo || y > hi || x <= l.x0 || x >= l.x1) continue;
      const met = POLES.wires.filter((w) => Math.abs(w.y - y) < size / 2).length;
      if (!met) continue;
      this.strike(l.first, x, Math.sign(b.z - a.z) * flight(speed, mass, met), at, "debris");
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
    return this.view.take(this.version);
  }

  /** Those changed after this version, or null: the view has taken some of them since. */
  changedSince(version: number): Iterable<number> | null {
    return this.view.since(version);
  }
}
