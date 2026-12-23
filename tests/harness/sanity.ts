/**
 * The alarm for impossible values (Spec 08 v1.20, SIM-18): watches a run for hits, speeds and places nothing
 * physical explains. It only looks; the run is the same with and without it.
 *
 *   const alarm = new SanityMonitor(() => sim);
 *   const sim = createSim({ …, heavy: alarm.heavy });
 *   …each step: alarm.step(sim);
 *   expect(alarm.finish(sim)).toEqual([]);
 */
import { supportHeight } from "../../src/core/debris/piece";
import type { Piece } from "../../src/core/debris/piece";
import { touchesVehicle } from "../../src/core/impact/contact";
import type { VehicleBox } from "../../src/core/impact/envelope";
import type { Vec3 } from "../../src/core/math/vec";
import { createLocalHeavy } from "../../src/sim/heavyBackend";
import type { Sim } from "../../src/sim/loop";
import type { TownHit } from "../../src/sim/structureWorld";
import type { SimConfig } from "../../src/sim/types";

/** Limits. Speeds in m/s, lengths in m. */
export const SANITY = {
  /** Nothing flies faster: the strongest wind measured near the ground is about 135 m/s (Bridge Creek 1999). */
  speed: 150,
  /** No hit is faster: two things at top speed don't meet head on in one wind. */
  hit: 200,
  /** A hit against the piece's own speed (its middle's and its ends') over the last steps: this many times, and this much more. */
  times: 2,
  more: 5,
  steps: 6,
  /** Vehicles this deep into each other. */
  overlap: 0.25,
  /** Heavy pieces at rest with nothing at them: none this high, and at most this share over `low`. */
  hangs: 1,
  low: 0.3,
  share: 1 / 1000,
} as const;

/** What a body of the heavy engine was doing before a step. */
export interface Mover {
  label: string;
  mass: number;
  at: Vec3;
  speed: number;
  vehicle: boolean;
}

interface Body {
  mass: number;
  dims: readonly number[];
  vehicle?: object;
  p: Piece;
  body: { linvel(): Vec3; angvel(): Vec3; translation(): Vec3 };
}

export class SanityMonitor {
  private readonly found = new Map<string, { n: number; worst: number; text: string }>();
  private readonly past = new WeakMap<object, number[]>();
  /** Hits by heavy pieces (not vehicles), and those out of line with the piece's speed (BL-087). */
  hits = 0;
  odd = 0;
  /** Pieces left up where a tree that has come down held them (BL-085). */
  byTrees = 0;

  constructor(private readonly sim: () => Sim) {}

  /** The sim's own heavy engine, with each result looked over on its way to the sim. */
  readonly heavy: NonNullable<SimConfig["heavy"]> = (_seed, buildings, dt) => {
    const { world } = this.sim();
    const local = createLocalHeavy(buildings, dt, world.blocks, world.vehicles);
    const { post, drain } = local;
    const before = new Map<number, { time: number; movers: Mover[] }>();
    local.post = (step) => {
      before.set(step.n, { time: step.time, movers: this.movers((local.engine.debris as unknown as { bodies: Body[] }).bodies, step.time) });
      post(step);
    };
    local.drain = () => {
      const out = drain();
      for (const r of out) {
        const was = before.get(r.n);
        before.delete(r.n);
        if (was) for (const h of r.hits) this.hit(h, was.movers, was.time);
      }
      return out;
    };
    return local;
  };

  private alarm(what: string, worst: number, text: string): void {
    const f = this.found.get(what);
    if (!f) this.found.set(what, { n: 1, worst, text });
    else {
      f.n++;
      if (!(worst <= f.worst)) Object.assign(f, { worst, text });
    }
  }

  private movers(bodies: readonly Body[], time: number): Mover[] {
    return bodies.map((h) => {
      const [v, w, at] = [h.body.linvel(), h.body.angvel(), h.body.translation()];
      const own = Math.hypot(v.x, v.y, v.z);
      this.speed(h.p.def.label, own, at, time);
      const past = this.past.get(h) ?? [];
      past.push(own + (Math.hypot(w.x, w.y, w.z) * Math.hypot(...h.dims)) / 2);
      if (past.length > SANITY.steps) past.shift();
      this.past.set(h, past);
      return { label: h.p.def.label, mass: h.mass, at, speed: Math.max(...past), vehicle: !!h.vehicle };
    });
  }

  /** Something's speed and place. */
  speed(label: string, v: number, at: Vec3, time: number): void {
    if (!Number.isFinite(v + at.x + at.y + at.z)) this.alarm(`${label}: not a number`, Infinity, `${label} has a position or speed that isn't a number at ${time.toFixed(2)} s`);
    else if (v > SANITY.speed) this.alarm(`${label}: too fast`, v, `${label} at ${v.toFixed(0)} m/s at ${time.toFixed(2)} s, ${at.y.toFixed(1)} m up`);
  }

  /** A hit on a building, against what the thing that hit was doing. */
  hit(h: TownHit, movers: readonly Mover[], time: number): void {
    let own: Mover | null = null;
    // (Where it was a step before: a few meters off at most.)
    let near = 3;
    for (const m of movers) {
      if (Math.abs(m.mass - h.mass) > 1e-6 * h.mass) continue;
      const d = Math.hypot(m.at.x - h.point.x, m.at.y - h.point.y, m.at.z - h.point.z);
      if (d < near) [near, own] = [d, m];
    }
    const over = !!own && h.vn > SANITY.times * own.speed + SANITY.more;
    if (!(h.vn <= SANITY.hit) && (!over || own!.vehicle)) this.alarm(`${h.label}: impossible hit`, h.vn, `${h.label} hits building ${h.house} at ${h.vn.toFixed(0)} m/s at ${time.toFixed(2)} s`);
    if (!own) return;
    if (own.vehicle) {
      if (over) this.alarm(`${h.label}: hits harder than it moves`, h.vn, `${h.label} hits building ${h.house} at ${h.vn.toFixed(0)} m/s at ${time.toFixed(2)} s, itself moving at ${own.speed.toFixed(1)}`);
      return;
    }
    this.hits++;
    if (over) this.odd++;
  }

  /** After each of the sim's steps. */
  step(sim: Sim): void {
    for (const p of sim.debris.pieces) if (!p.hidden && !p.resting) this.speed(p.def.label, Math.hypot(p.vel.x, p.vel.y, p.vel.z), p.pos, sim.time);
  }

  /** At the end: what lies where it can't. Returns every alarm, a line each. */
  finish(sim: Sim): string[] {
    const V = sim.world.vehicles;
    const boxes = (V?.states ?? []).flatMap((s, i) => (s.time < Infinity ? V!.near(s.pos[0], s.pos[2], 10).filter((b) => b.id === i) : []));
    for (const a of boxes) for (const b of V!.near(a.pos.x, a.pos.z, 20)) if (b.id !== a.id && (b.id > a.id || !(V!.states[b.id]!.time < Infinity))) this.vehicles(a, b);
    const { heavy, up, byTrees } = hanging(sim);
    this.byTrees = byTrees.length;
    this.hangs(up.map((p) => ({ label: p.def.label, up: heightUnder(p) })), heavy);
    return this.report();
  }

  /** Two vehicles near each other. */
  vehicles(a: VehicleBox, b: VehicleBox): void {
    const box = { pos: a.pos, q: a.q, def: { dims: [2 * a.half.x, 2 * a.half.z, 2 * a.half.y] } } as unknown as Piece;
    if (touchesVehicle(box, b, -SANITY.overlap)) this.alarm("vehicles in one place", 0, `vehicles ${a.id} and ${b.id} are more than ${SANITY.overlap} m into each other`);
  }

  /** Pieces at rest with nothing at them, of `heavy` at rest in all. */
  hangs(list: readonly { label: string; up: number }[], heavy: number): void {
    for (const p of list) if (p.up > SANITY.hangs) this.alarm("hanging", p.up, `${p.label} hangs ${p.up.toFixed(1)} m up with nothing at it`);
    if (list.length > Math.max(1, SANITY.share * heavy)) this.alarm("hovering", list.length, `${list.length} of ${heavy} heavy pieces at rest hover over ${SANITY.low} m up with nothing at them`);
  }

  report(): string[] {
    return [...this.found.values()].map((f) => (f.n > 1 ? `${f.text} (the worst of ${f.n})` : f.text));
  }
}

const heightUnder = (p: Piece): number => p.pos.y - supportHeight(p);

/** The heavy pieces at rest, and those of them over `SANITY.low` up with no building, vehicle or other heavy piece at
 *  them; apart from these, those within reach of a tree that has come down. */
export function hanging(sim: Sim): { heavy: number; up: Piece[]; byTrees: Piece[] } {
  const { buildings, blocks, vehicles: V } = sim.world;
  const heavy = [...sim.debris.settled, ...sim.debris.pieces.filter((p) => p.resting)].filter((p) => !p.hidden && !p.tree && p.def.mass >= 40);
  const asBox = (p: Piece): VehicleBox => ({ id: p.id, pos: p.pos, q: p.q, half: { x: p.def.dims[0] / 2, y: p.def.dims[2] / 2, z: p.def.dims[1] / 2 } });
  const cells = new Map<string, Piece[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 15)},${Math.floor(z / 15)}`;
  for (const p of heavy) {
    const k = cell(p.pos.x, p.pos.z);
    const list = cells.get(k);
    if (list) list.push(p);
    else cells.set(k, [p]);
  }
  const trees = [...sim.debris.settled, ...sim.debris.pieces].filter((p) => p.tree && !p.hidden);
  const byTree = (p: Piece) => trees.some((t) => Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) < t.tree!.stemLen + t.tree!.crownWidth / 2);
  const all = heavy
    .filter((p) => heightUnder(p) > SANITY.low)
    .filter((p) => ![...buildings, ...blocks].some((b) => Math.hypot(b.x - p.pos.x, b.z - p.pos.z) < Math.hypot(b.width, b.depth) / 2 + 4))
    .filter((p) => !V?.near(p.pos.x, p.pos.z, 10).some((v) => touchesVehicle(p, v, 0.2)))
    .filter((p) => ![-15, 0, 15].some((i) => [-15, 0, 15].some((j) => cells.get(cell(p.pos.x + i, p.pos.z + j))?.some((q) => q !== p && touchesVehicle(p, asBox(q), 0.2)))));
  return { heavy: heavy.length, up: all.filter((p) => !byTree(p)), byTrees: all.filter(byTree) };
}
