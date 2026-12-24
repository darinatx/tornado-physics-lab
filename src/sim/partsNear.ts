/**
 * The parts of buildings a heavy body could reach (Spec 04 v3.16). A building is made of up to several hundred
 * colliders, and the physics library pays for each of them every step, near anything or not. Those that no body can
 * get to before they are looked at again are switched off: the library treats them as if they weren't there.
 */
import type RAPIER from "./rapier";
import { HEAVY } from "../config/debris";

interface Part {
  c: RAPIER.Collider;
  /** The world box it fills (m). */
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  on: boolean;
  /** Not looked at again before this step. */
  until: number;
}
interface Group {
  parts: Part[];
  /** Where bodies near it may get to before the next look: six numbers each, as a part's box. */
  boxes: number[];
  /** It moves: all of it stays. */
  whole: boolean;
  /** Something new since the last look. */
  fresh: boolean;
  /** How many of its parts are on. */
  on: number;
}

export class PartsNear {
  private readonly groups = new Map<number, Group>();

  /** Building `i` is made of these colliders now. New ones are off until the next `update`, unless it moves (`whole`). */
  set(i: number, colliders: readonly RAPIER.Collider[], whole: boolean): void {
    const had = this.groups.get(i);
    const old = new Map(had?.parts.map((p) => [p.c.handle, p]));
    const parts = colliders.map((c) => old.get(c.handle) ?? partOf(c));
    this.groups.set(i, { parts, boxes: had?.boxes ?? [], whole, fresh: true, on: parts.reduce((n, p) => n + +p.on, 0) });
  }

  drop(i: number): void {
    this.groups.delete(i);
  }

  /** Forget where the bodies were (before each is told again). */
  clear(): void {
    for (const g of this.groups.values()) g.boxes.length = 0;
  }

  /** A body near building `i` may be anywhere in this box before the next look. */
  reach(i: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    let g = this.groups.get(i);
    if (!g) this.groups.set(i, (g = { parts: [], boxes: [], whole: false, fresh: true, on: 0 }));
    g.boxes.push(x0, y0, z0, x1, y1, z1);
    g.fresh = true;
  }

  /** Switch on what a body could reach, and (`all`) off what none has been near for HEAVY.partKeep steps. */
  update(step: number, all: boolean): void {
    for (const [i, g] of this.groups) {
      if (!all && !g.fresh) continue;
      g.fresh = false;
      const { parts, boxes, whole } = g;
      if (!parts.length && !boxes.length) {
        this.groups.delete(i);
        continue;
      }
      if (!boxes.length && !g.on && !whole) continue;
      // (All of them together first: most parts of a tall building are far from any.)
      let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let k = 0; k < boxes.length; k += 6) {
        x0 = Math.min(x0, boxes[k]!);
        y0 = Math.min(y0, boxes[k + 1]!);
        z0 = Math.min(z0, boxes[k + 2]!);
        x1 = Math.max(x1, boxes[k + 3]!);
        y1 = Math.max(y1, boxes[k + 4]!);
        z1 = Math.max(z1, boxes[k + 5]!);
      }
      for (const p of parts) {
        if (p.on && (!all || p.until > step)) continue;
        let near = whole;
        if (p.y0 < y1 && p.y1 > y0 && p.x0 < x1 && p.x1 > x0 && p.z0 < z1 && p.z1 > z0) for (let k = 0; k < boxes.length && !near; k += 6)
          near = p.x0 < boxes[k + 3]! && p.x1 > boxes[k]! && p.z0 < boxes[k + 5]! && p.z1 > boxes[k + 2]! && p.y0 < boxes[k + 4]! && p.y1 > boxes[k + 1]!;
        if (near) p.until = step + HEAVY.partKeep;
        if (near !== p.on) {
          p.c.setEnabled((p.on = near));
          g.on += near ? 1 : -1;
        }
      }
    }
  }

  /** The colliders of building `i` that are off (tests). */
  off(i: number): RAPIER.Collider[] {
    return (this.groups.get(i)?.parts ?? []).filter((p) => !p.on).map((p) => p.c);
  }
}

/** A collider with the world box it fills, switched off. */
function partOf(c: RAPIER.Collider): Part {
  const t = c.translation();
  const { x, y, z, w } = c.rotation();
  const m = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const corners = c.vertices?.() ?? null;
  const h = corners ? null : c.halfExtents();
  const pts: number[][] = [];
  if (h) for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) pts.push([a * h.x, b * h.y, d * h.z]);
  else for (let k = 0; k < corners!.length; k += 3) pts.push([corners![k]!, corners![k + 1]!, corners![k + 2]!]);
  for (const p of pts)
    for (let k = 0; k < 3; k++) {
      const v = m[3 * k]! * p[0]! + m[3 * k + 1]! * p[1]! + m[3 * k + 2]! * p[2]!;
      lo[k] = Math.min(lo[k]!, v);
      hi[k] = Math.max(hi[k]!, v);
    }
  c.setEnabled(false);
  return { c, x0: t.x + lo[0]!, y0: t.y + lo[1]!, z0: t.z + lo[2]!, x1: t.x + hi[0]!, y1: t.y + hi[1]!, z1: t.z + hi[2]!, on: false, until: 0 };
}
