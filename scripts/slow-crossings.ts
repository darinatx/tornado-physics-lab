/**
 * Phase 15 validation: crossings the pass-through checker can't see. `PassThroughMonitor` judges each step's move by itself and lets one pass that gets less than
 * 2 cm past a surface at its middle, so a piece pressed slowly through a standing roof or wall is never reported. Here every piece's middle is followed at the
 * surfaces of the houses near it: where it crossed a surface is kept, and once it is clear on the other side (6 cm in, or 2 cm out) the checker is asked about a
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

  /** Into the house (m, minus outside), and the way out through the surface nearest to that. */
  private static depth(b: Building, l: P): { d: number; n: P } {
    const k = b.roofRise / (b.depth / 2);
    const m = Math.hypot(1, k);
    const all: [number, P][] = [
      [b.width / 2 - Math.abs(l.x), { x: Math.sign(l.x) || 1, y: 0, z: 0 }],
      [b.depth / 2 - Math.abs(l.z), { x: 0, y: 0, z: Math.sign(l.z) || 1 }],
      [(SLAB_TOP + b.wallHeight + b.roofRise - k * Math.abs(l.z) - l.y) / m, { x: 0, y: 1 / m, z: ((Math.sign(l.z) || 1) * k) / m }],
    ];
    const [d, n] = all.reduce((p, q) => (q[0] < p[0] ? q : p));
    return { d, n };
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
        const { d } = SlowCrossings.depth(b, l);
        let w = this.ways.get(key);
        if (!w) {
          w = { side: d >= IN ? "in" : d <= OUT ? "out" : null, floor: null, last: l, d, cross: null, floorAt: null, path: [] };
          this.ways.set(key, w);
        }
        w.path.push(`${time.toFixed(3)} (${l.x.toFixed(3)}, ${l.y.toFixed(3)}, ${l.z.toFixed(3)}) ${(100 * d).toFixed(1)} cm`);
        if (w.path.length > 24) w.path.shift();
        if (d > 0 !== w.d > 0) {
          const u = w.d / (w.d - d);
          const at = { x: w.last.x + (l.x - w.last.x) * u, y: w.last.y + (l.y - w.last.y) * u, z: w.last.z + (l.z - w.last.z) * u };
          w.cross = { l: at, n: SlowCrossings.depth(b, at).n };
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
