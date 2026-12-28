/**
 * Phase 15 validation: crossings the pass-through checker can't see. `PassThroughMonitor` judges each step's move by itself and lets one pass that gets less than
 * 2 cm past a surface at its middle, so a piece pressed slowly through a standing roof or wall is never reported. Here every piece's middle is followed at the
 * surfaces of the houses near it: where it crossed a surface, and which, is kept, and once it is clear on the other side (6 cm in, or 2 cm out) the checker is asked about a
 * straight move through that very place: does a standing part close it? Houses only: typed buildings' surfaces are held against slow pushes (Spec 22 v1.11).
 */
import { TWO_STORY } from "../src/config/buildings";
import { SLAB_TOP } from "../src/config/structure";
import type { Building } from "../src/core/damage/types";
import { PassThroughMonitor } from "../src/sim/passThrough";
import type { Tracked, Violation } from "../src/sim/passThrough";

type P = { x: number; y: number; z: number };
const OUT = -0.02;
const IN = 0.06;
const CELL = 50;
const FLOOR_TOP = SLAB_TOP + TWO_STORY.storyHeight;

/** A piece at one house: which side it was clear on last, where it crossed since, and its last place (the house's frame). */
interface Way {
  side: "in" | "out" | null;
  floor: "over" | "under" | null;
  last: P;
  d: number;
  cross: { l: P; n: P } | null;
  floorAt: P | null;
  path: string[];
}

export class SlowCrossings {
  private readonly mon: PassThroughMonitor;
  private readonly grid = new Map<string, Building[]>();
  private readonly ways = new Map<string, Way>();
  private asked = 0;
  /** Each find's last steps in the house's frame, by the key it was asked with. */
  readonly paths = new Map<string, string[]>();
  constructor(houses: readonly Building[]) {
    this.mon = new PassThroughMonitor(houses);
    for (const b of houses) {
      const r = Math.hypot(b.width, b.depth) / 2 + 2;
      for (let i = Math.floor((b.x - r) / CELL); i <= Math.floor((b.x + r) / CELL); i++)
        for (let j = Math.floor((b.z - r) / CELL); j <= Math.floor((b.z + r) / CELL); j++) this.grid.set(`${i},${j}`, [...(this.grid.get(`${i},${j}`) ?? []), b]);
    }
  }

  /** Into each of the house's five surfaces (m, minus outside), with the way out through it. */
  private static depths(b: Building, l: P): { d: number; n: P }[] {
    const k = b.roofRise / (b.depth / 2);
    const m = Math.hypot(1, k);
    return [
      ...[1, -1].map((e) => ({ d: b.width / 2 - e * l.x, n: { x: e, y: 0, z: 0 } })),
      ...[1, -1].map((e) => ({ d: b.depth / 2 - e * l.z, n: { x: 0, y: 0, z: e } })),
      ...[1, -1].map((e) => ({ d: (SLAB_TOP + b.wallHeight + b.roofRise - k * e * l.z - l.y) / m, n: { x: 0, y: 1 / m, z: (e * k) / m } })),
    ];
  }

  /** Where a step goes in (the last surface it comes in by) or out (the first it leaves by), and that surface's way out. */
  private static through(b: Building, p: P, q: P, inward: boolean): { l: P; n: P } {
    const [from, to] = [SlowCrossings.depths(b, p), SlowCrossings.depths(b, q)];
    let best = { u: inward ? -1 : 2, n: from[0]!.n };
    from.forEach(({ d, n }, i) => {
      const e = to[i]!.d;
      if (d > 0 === e > 0 || e > 0 !== inward) return;
      const u = d / (d - e);
      if (inward ? u > best.u : u < best.u) best = { u, n };
    });
    const u = Math.min(Math.max(best.u, 0), 1);
    return { l: { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, z: p.z + (q.z - p.z) * u }, n: best.n };
  }

  /** The checker on a straight move of 20 cm through `l` along `n`. */
  private ask(time: number, t: Tracked, b: Building, l: P, n: P, outward: boolean, path: string[]): void {
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    const world = (e: number): P => {
      const [x, y, z] = [l.x + n.x * e, l.y + n.y * e, l.z + n.z * e];
      return { x: b.x + (b.shift?.x ?? 0) + x * c + z * s, y, z: b.z + (b.shift?.z ?? 0) - x * s + z * c };
    };
    const key = `${t.key}#${this.asked++}`;
    const before = this.mon.violations.length;
    this.mon.observe(time, [{ ...t, key, pos: world(outward ? -0.1 : 0.1) }]);
    this.mon.observe(time, [{ ...t, key, pos: world(outward ? 0.1 : -0.1) }]);
    if (this.mon.violations.length > before) this.paths.set(key, [...path]);
  }

  observe(time: number, things: readonly Tracked[]): void {
    for (const t of things)
      for (const b of this.grid.get(`${Math.floor(t.pos.x / CELL)},${Math.floor(t.pos.z / CELL)}`) ?? []) {
        const key = `${t.key}@${b.id}`;
        const dx = t.pos.x - b.x - (b.shift?.x ?? 0);
        const dz = t.pos.z - b.z - (b.shift?.z ?? 0);
        // (3 m round it: farther off, its way there is forgotten.)
        if (b.sweep.failed || Math.hypot(dx, dz) > Math.hypot(b.width, b.depth) / 2 + 3) {
          this.ways.delete(key);
          continue;
        }
        const l = { x: dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw), y: t.pos.y, z: dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw) };
        const d = Math.min(...SlowCrossings.depths(b, l).map((q) => q.d));
        let w = this.ways.get(key);
        if (!w) {
          w = { side: d >= IN ? "in" : d <= OUT ? "out" : null, floor: null, last: l, d, cross: null, floorAt: null, path: [] };
          this.ways.set(key, w);
        }
        w.path.push(`${time.toFixed(3)} (${l.x.toFixed(3)}, ${l.y.toFixed(3)}, ${l.z.toFixed(3)}) ${(100 * d).toFixed(1)} cm`);
        if (w.path.length > 24) w.path.shift();
        if (d > 0 !== w.d > 0) {
          w.cross = SlowCrossings.through(b, w.last, l, d > 0);
        }
        const side = d >= IN ? "in" : d <= OUT ? "out" : w.side;
        if (side !== w.side) {
          if (w.side && w.cross) this.ask(time, t, b, w.cross.l, w.cross.n, side === "out", w.path);
          w.side = side;
          w.cross = null;
        }
        if (b.floor && !b.floor.failed) {
          const e = l.y - FLOOR_TOP;
          if (d <= 0.1) w.floor = null;
          else {
            const floor = e > 0.02 ? "over" : e < -0.02 ? "under" : w.floor;
            if (w.floor && floor !== w.floor) this.ask(time, t, b, { x: l.x, y: FLOOR_TOP, z: l.z }, { x: 0, y: 1, z: 0 }, floor === "over", w.path);
            w.floor = floor;
          }
        }
        w.last = l;
        w.d = d;
      }
  }

  /** Through a wall, a roof or an upper floor, in or out. */
  get found(): Violation[] {
    return this.mon.violations.filter((v) => v.kind !== "below ground" && v.kind !== "inside slab");
  }
}
