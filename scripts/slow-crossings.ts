/**
 * Phase 15 validation: crossings the pass-through checker can't see. `PassThroughMonitor` judges each step's move by itself and lets one pass that gets less than
 * 2 cm past a surface on either side, so a piece pressed slowly through a standing roof or wall is never reported. Here the same checker gets a piece's middle only
 * while it is clear of a house's surfaces (2 cm outside, or 6 cm inside), so the whole way through is one move. Houses only: typed buildings' surfaces are held
 * against slow pushes already (Spec 22 v1.11). Every crossing the checker reports by itself is found here too.
 */
import { TWO_STORY } from "../src/config/buildings";
import { SLAB_TOP } from "../src/config/structure";
import type { Building } from "../src/core/damage/types";
import { PassThroughMonitor } from "../src/sim/passThrough";
import type { Tracked, Violation } from "../src/sim/passThrough";

const OUT = -0.02;
const IN = 0.06;
const CELL = 50;
/** Slid farther than this along a surface (m): where it goes in may be an opening, so its way is forgotten. */
const SLID = 1;

export class SlowCrossings {
  private readonly mon: PassThroughMonitor;
  private readonly grid = new Map<string, Building[]>();
  private readonly held = new Map<string, { x: number; y: number; z: number; turn: number; near: boolean }>();
  constructor(houses: readonly Building[]) {
    this.mon = new PassThroughMonitor(houses);
    for (const b of houses) {
      const r = Math.hypot(b.width, b.depth) / 2 + 2;
      for (let i = Math.floor((b.x - r) / CELL); i <= Math.floor((b.x + r) / CELL); i++)
        for (let j = Math.floor((b.z - r) / CELL); j <= Math.floor((b.z + r) / CELL); j++) this.grid.set(`${i},${j}`, [...(this.grid.get(`${i},${j}`) ?? []), b]);
    }
  }

  /** Is a point at a surface of one of the houses near it: neither clear outside nor clear inside? */
  private at(p: { x: number; y: number; z: number }): boolean {
    for (const b of this.grid.get(`${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`) ?? []) {
      if (b.sweep.failed) continue;
      const dx = p.x - b.x - (b.shift?.x ?? 0);
      const dz = p.z - b.z - (b.shift?.z ?? 0);
      const x = Math.abs(dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw));
      const z = Math.abs(dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw));
      const k = b.roofRise / (b.depth / 2);
      const d = Math.min(b.width / 2 - x, b.depth / 2 - z, (SLAB_TOP + b.wallHeight + b.roofRise - k * z - p.y) / Math.hypot(1, k));
      if (d > OUT && d < IN) return true;
      if (d > 0 && b.floor && !b.floor.failed && Math.abs(p.y - SLAB_TOP - TWO_STORY.storyHeight) < 0.03) return true;
    }
    return false;
  }

  observe(time: number, things: readonly Tracked[]): void {
    const clear: Tracked[] = [];
    for (const t of things) {
      const h = this.held.get(t.key) ?? { ...t.pos, turn: 0, near: false };
      const near = this.at(t.pos);
      if (near && Math.hypot(t.pos.x - h.x, t.pos.y - h.y, t.pos.z - h.z) > SLID) h.turn++, Object.assign(h, t.pos);
      if (!near) Object.assign(h, t.pos);
      this.held.set(t.key, h);
      if (!near) clear.push({ ...t, key: `${t.key}#${h.turn}` });
    }
    this.mon.observe(time, clear);
  }

  /** Through a wall, a roof or an upper floor, in or out. */
  get found(): Violation[] {
    return this.mon.violations.filter((v) => v.kind !== "below ground" && v.kind !== "inside slab");
  }
}
