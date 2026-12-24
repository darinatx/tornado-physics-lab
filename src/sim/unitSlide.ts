/**
 * A mobile home that slides off its piers (Spec 22 v1.17, BLDG-31), among the loose pieces of a detail group: it goes 1.2 m in one step, so
 * what lies on it, in it or against it goes along, and what its walls pass over or come to stand in is pushed ahead by as much, with what
 * that runs into. The heavy engine does the same for the town's bodies (`HeavyDebris.carry`).
 *
 * By exact shapes at both places, not by the engine's contacts: resting rubble is fixed, and Rapier keeps no contacts between two fixed things.
 */
import type RAPIER from "./rapier";
import { insideBlock } from "../core/blocks/contact";
import { worldToBlock } from "../core/blocks/layout";
import type { Vec3 } from "../core/math/vec";
import type { BlockColliders } from "./blockColliders";

/** A shape where it is, and how far it reaches from its origin (m). */
export interface Solid {
  shape: RAPIER.Shape;
  t: Vec3;
  r: RAPIER.Rotation;
  reach: number;
}
/** A loose piece as the slide finds it. */
export interface Loose {
  /** Its middle. */
  at: Vec3;
  solids: readonly Solid[];
  /** It touches what is this close to it (m). */
  touch: number;
  /** A rigid body, which meets others. (A piece on the light model meets only what stands.) */
  body: boolean;
  /** Bring it to life where it is. */
  wake(): void;
  move(by: Vec3): void;
}

/** This far into something (m) a piece still rests on it (Spec 10 IMP-16). */
const REST = 0.01;
/** Lifts per piece at most: onto a slab, over a wall, its roof, what stands on that. */
const LIFTS = 8;

export function solidOf(shape: RAPIER.Shape, t: Vec3, r: RAPIER.Rotation): Solid {
  const h = (shape as RAPIER.Cuboid).halfExtents;
  if (h) return { shape, t, r, reach: Math.hypot(h.x, h.y, h.z) };
  const v = (shape as RAPIER.ConvexPolyhedron).vertices;
  let far = 0;
  for (let k = 0; k < v.length; k += 3) far = Math.max(far, Math.hypot(v[k]!, v[k + 1]!, v[k + 2]!));
  return { shape, t, r, reach: far };
}
export const colliderSolid = (c: RAPIER.Collider): Solid => solidOf(c.shape, c.translation(), c.rotation());

/** Its lowest and its highest point (m). */
function span({ shape, t, r }: Solid): { lo: number; hi: number } {
  const up = [2 * (r.x * r.y + r.w * r.z), 1 - 2 * (r.x * r.x + r.z * r.z), 2 * (r.y * r.z - r.w * r.x)] as const;
  const h = (shape as RAPIER.Cuboid).halfExtents;
  if (h) {
    const half = Math.abs(up[0]) * h.x + Math.abs(up[1]) * h.y + Math.abs(up[2]) * h.z;
    return { lo: t.y - half, hi: t.y + half };
  }
  const v = (shape as RAPIER.ConvexPolyhedron).vertices;
  let [lo, hi] = [Infinity, -Infinity];
  for (let k = 0; k < v.length; k += 3) {
    const y = t.y + up[0] * v[k]! + up[1] * v[k + 1]! + up[2] * v[k + 2]!;
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return { lo, hi };
}

/** The gap between two solids (m; negative: how deep they are in each other), if within `most`. */
function gap(a: Solid, b: Solid, most: number): number {
  if (Math.hypot(a.t.x - b.t.x, a.t.y - b.t.y, a.t.z - b.t.z) > a.reach + b.reach + most) return Infinity;
  return a.shape.contactShape(a.t, a.r, b.shape, b.t, b.r, most)?.distance ?? Infinity;
}
const touches = (a: readonly Solid[], b: readonly Solid[], within: number): boolean => a.some((p) => b.some((q) => gap(p, q, within) <= within));
const into = (a: readonly Solid[], b: readonly Solid[]): boolean => a.some((p) => b.some((q) => gap(p, q, 0) < -REST));
const shifted = (s: readonly Solid[], d: Vec3): Solid[] => s.map((p) => ({ ...p, t: { x: p.t.x + d.x, y: p.t.y + d.y, z: p.t.z + d.z } }));

/**
 * Bring these units' walls to where they stand now (`place`), with what is theirs of the pieces `loose`. `standing`: what stands, other
 * than these units, where a piece would come to be. Returns whether any piece went.
 */
export function slideUnits(sets: readonly BlockColliders[], loose: readonly Loose[], place: () => void, standing: (at: readonly Solid[]) => Solid[]): boolean {
  const units = sets.map((set) => {
    const { x, z } = set.behind()!;
    const { b } = set;
    return { set, b, before: { ...b, shift: { x: (b.shift?.x ?? 0) - x, z: (b.shift?.z ?? 0) - z } }, by: { x, y: 0, z }, was: set.colliders.map(colliderSolid), now: [] as Solid[] };
  });
  /** What goes along, each with one unit. */
  const goes = new Map<Loose, (typeof units)[number]>();
  const others = () => loose.filter((l) => !goes.has(l));
  for (const u of units) {
    for (const l of others()) if (touches(l.solids, u.was, l.touch)) goes.set(l, u);
    // A pile stays a pile: over the unit, what lies on what goes along.
    const pile = others().filter((l) => {
      const p = worldToBlock(u.before, l.at.x, l.at.y, l.at.z);
      return Math.abs(p.x) <= u.b.width / 2 && Math.abs(p.z) <= u.b.depth / 2 && p.y >= u.b.floorY;
    });
    for (const [m, w] of goes) if (w === u) for (const l of pile) if (!goes.has(l) && touches(l.solids, m.solids, l.touch)) goes.set(l, u);
  }
  place();
  for (const u of units) u.now = u.set.colliders.map(colliderSolid);
  for (const u of units) for (const l of others()) if (insideBlock(u.b, l.at) !== insideBlock(u.before, l.at) || touches(l.solids, u.now, 0)) goes.set(l, u);
  // (A Map's loop also takes what is added on the way: a row of pieces goes to its end.)
  for (const [l, u] of goes) if (l.body) for (const m of others()) if (m.body && into(shifted(l.solids, u.by), m.solids)) goes.set(m, u);
  // What stays, and lay on or against what goes, falls.
  const left = others().filter((l) => [...goes.keys()].some((m) => touches(l.solids, m.solids, l.touch)));
  for (const l of [...goes.keys(), ...left]) l.wake();
  for (const [l, u] of goes) {
    const to = { ...u.by };
    for (let k = 0; k < LIFTS; k++) {
      const at = shifted(l.solids, to);
      const met = [...standing(at), ...units.flatMap((o) => (o === u ? [] : o.now))].filter((s) => into(at, [s]));
      if (!met.length) break;
      // No room: up, until it is clear.
      to.y += Math.max(...met.map((s) => span(s).hi)) - Math.min(...at.map((s) => span(s).lo)) + REST;
    }
    l.move(to);
  }
  return goes.size > 0;
}
