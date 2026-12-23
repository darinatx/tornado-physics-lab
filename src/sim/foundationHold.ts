/**
 * No loose body of the detail physics ends a step sunk into a slab (Spec 10 v0.26, IMP-31). Rapier takes a contact's points where they
 * are as the step begins, so a piece that turns while it lands swings another corner in, up to 0.4 m, and its soft contacts
 * let it out again only over the next steps. After each step, a solid more than `REST` in is set back to the slab's
 * surface, and what is left of that point's speed into the slab is taken out there.
 *
 * Kept cheap: a body's solids are kept in its own frame, so most bodies cost one pose read and a height; only a solid
 * that overlaps a slab's five faces is put to Rapier's exact query.
 */
import RAPIER from "./rapier";
import { SLAB_TOP } from "../config/structure";
import type { Vec3 } from "../core/math/vec";
import { stopPoint } from "./stopPoint";

/** This far into a slab (m) a piece still rests on it (Spec 10 IMP-16). */
const REST = 0.01;
/** Tries per body and step: one push can leave another of its solids in (a corner, a second slab). */
const TRIES = 4;

/** One of a body's solids in the body's frame: its box's center, half axes and turn. */
interface Solid {
  col: RAPIER.Collider;
  c: Vec3;
  a: [Vec3, Vec3, Vec3];
  /** Where its shape's own origin is (a prism's isn't its box's center), and how it's turned. */
  o: Vec3;
  q: RAPIER.Rotation;
  r: number;
}
interface Solids {
  list: Solid[];
  c: Vec3;
  r: number;
}
/** A slab in plan: its center, half sizes, and turn. */
interface Slab {
  col: RAPIER.Collider;
  x: number;
  z: number;
  hx: number;
  hz: number;
  cos: number;
  sin: number;
  r: number;
}
/** A solid in a slab: how deep, which way out (a unit vector), and the point that is deepest. */
interface Sunk {
  depth: number;
  n: Vec3;
  at: Vec3;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** A pose as a rotation matrix's rows and a translation. */
class Pose {
  x = { x: 1, y: 0, z: 0 };
  y = { x: 0, y: 1, z: 0 };
  z = { x: 0, y: 0, z: 1 };
  constructor(readonly t: Vec3, readonly q: RAPIER.Rotation) {
    const { x, y, z, w } = q;
    this.x = { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y - w * z), z: 2 * (x * z + w * y) };
    this.y = { x: 2 * (x * y + w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z - w * x) };
    this.z = { x: 2 * (x * z - w * y), y: 2 * (y * z + w * x), z: 1 - 2 * (x * x + y * y) };
  }
  at(p: Vec3): Vec3 {
    return { x: this.t.x + dot(this.x, p), y: this.t.y + dot(this.y, p), z: this.t.z + dot(this.z, p) };
  }
}

/** Height of a solid's lowest corner; of one that is higher than its reach above a slab, just something above it. */
function lowest(s: Solid, pose: Pose): number {
  const y = pose.t.y + dot(pose.y, s.c);
  if (y - s.r > SLAB_TOP) return y - s.r;
  return y - Math.abs(dot(pose.y, s.a[0])) - Math.abs(dot(pose.y, s.a[1])) - Math.abs(dot(pose.y, s.a[2]));
}

function times(a: RAPIER.Rotation, b: RAPIER.Rotation): RAPIER.Rotation {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export class FoundationHold {
  private readonly bodies = new Map<number, Solids>();
  private readonly plans = new WeakMap<RAPIER.Collider, Slab>();

  /** `slabs`: the world's slab colliders now. `inside`: is a point within the walls of the house on this slab? `skip`: bodies left alone
   *  (trees). `moved` is told of each body set back. */
  constructor(
    private readonly world: RAPIER.World,
    private readonly on: { slabs(each: (col: RAPIER.Collider) => void): void; inside(slab: RAPIER.Collider, p: Vec3): boolean; skip(handle: number): boolean; moved(handle: number): void },
  ) {}

  /** A body was removed: its handle may be used again. */
  forget(handle: number): void {
    this.bodies.delete(handle);
  }

  /** The world's slabs now. */
  private slabs(): Slab[] {
    const out: Slab[] = [];
    // (Rapier crashes on a question about a collider that is gone.)
    this.on.slabs((col) => col.isValid() && out.push(this.planOf(col)));
    return out;
  }
  private around(s: Solids, pose: Pose, all: readonly Slab[]): Slab[] {
    const c = pose.at(s.c);
    return all.filter((f) => (c.x - f.x) ** 2 + (c.z - f.z) ** 2 < (s.r + f.r) ** 2);
  }

  /** Is one of a body's solids in a slab now, farther than it may rest? */
  sinks(body: RAPIER.RigidBody): boolean {
    const s = this.solidsOf(body);
    const pose = new Pose(body.translation(), body.rotation());
    if (pose.at(s.c).y - s.r > SLAB_TOP - REST) return false;
    const near = this.around(s, pose, this.slabs());
    return s.list.some((solid) => this.sunk(solid, pose, near) !== null);
  }

  /** After the physics step. Returns how many bodies it set back. */
  step(): number {
    const low: { body: RAPIER.RigidBody; pose: Pose }[] = [];
    this.world.forEachActiveRigidBody((body) => {
      if (this.on.skip(body.handle)) return;
      const s = this.solidsOf(body);
      const t = body.translation();
      const q = body.rotation();
      const { x, y, z, w } = q;
      const up = t.y + 2 * (x * y + w * z) * s.c.x + (1 - 2 * (x * x + z * z)) * s.c.y + 2 * (y * z - w * x) * s.c.z;
      if (up - s.r > SLAB_TOP - REST) return;
      // (Most of what is that low lies on a slab or on the ground: only one with a solid under a slab's top is looked at.)
      const pose = new Pose(t, q);
      for (const solid of s.list)
        if (lowest(solid, pose) < SLAB_TOP - REST) {
          if (body.isDynamic()) low.push({ body, pose });
          return;
        }
    });
    if (!low.length) return 0;
    const slabs = this.slabs();
    let n = 0;
    for (const { body, pose } of low) if (this.hold(body, pose, slabs)) n++;
    // (Colliders follow their body only at the next step: the checks after this one need them now.)
    if (n) this.world.propagateModifiedBodyPositionsToColliders();
    return n;
  }

  private hold(body: RAPIER.RigidBody, pose: Pose, all: readonly Slab[]): boolean {
    const s = this.solidsOf(body);
    const near = this.around(s, pose, all);
    if (!near.length) return false;
    let moved = false;
    for (let k = 0; k < TRIES; k++) {
      let most: Sunk | null = null;
      for (const solid of s.list) {
        const d = this.sunk(solid, pose, near);
        if (d && !(most && most.depth >= d.depth)) most = d;
      }
      if (!most) break;
      const { depth, n, at } = most;
      const t = { x: pose.t.x + n.x * depth, y: pose.t.y + n.y * depth, z: pose.t.z + n.z * depth };
      body.setTranslation(t, true);
      stopPoint(body, body.mass(), n, { x: at.x + n.x * depth, y: at.y + n.y * depth, z: at.z + n.z * depth });
      pose = new Pose(t, pose.q);
      moved = true;
    }
    if (moved) this.on.moved(body.handle);
    return moved;
  }

  /** How a solid is sunk into the slab it is deepest in, if by more than it may rest. */
  private sunk(s: Solid, pose: Pose, slabs: readonly Slab[]): Sunk | null {
    const low = lowest(s, pose);
    if (low > SLAB_TOP - REST) return null;
    const [a, b, d] = s.a;
    const cy = pose.t.y + dot(pose.y, s.c);
    const cx = pose.t.x + dot(pose.x, s.c);
    const cz = pose.t.z + dot(pose.z, s.c);
    let most: Sunk | null = null;
    for (const f of slabs) {
      const dx = cx - f.x;
      const dz = cz - f.z;
      if (dx * dx + dz * dz > (s.r + f.r) ** 2) continue;
      // Along the slab's own two axes in plan: a gap there, and it's beside it.
      const u = { x: f.cos * pose.x.x - f.sin * pose.z.x, y: f.cos * pose.x.y - f.sin * pose.z.y, z: f.cos * pose.x.z - f.sin * pose.z.z };
      if (Math.abs(f.cos * dx - f.sin * dz) > f.hx - REST + Math.abs(dot(u, a)) + Math.abs(dot(u, b)) + Math.abs(dot(u, d))) continue;
      const v = { x: f.sin * pose.x.x + f.cos * pose.z.x, y: f.sin * pose.x.y + f.cos * pose.z.y, z: f.sin * pose.x.z + f.cos * pose.z.z };
      if (Math.abs(f.sin * dx + f.cos * dz) > f.hz - REST + Math.abs(dot(v, a)) + Math.abs(dot(v, b)) + Math.abs(dot(v, d))) continue;
      const hit = f.col.contactShape(s.col.shape, pose.at(s.o), times(pose.q, s.q), 0);
      if (!hit || hit.distance > -REST || (most && most.depth >= -hit.distance)) continue;
      const n = hit.normal1;
      // From within the walls the way out is up, never sideways under one; and never down.
      if (n.y < 0.5 && this.on.inside(f.col, { x: cx, y: Math.max(cy, SLAB_TOP + REST), z: cz })) most = { depth: SLAB_TOP - low, n: { x: 0, y: 1, z: 0 }, at: hit.point2 };
      else {
        const flat = n.y < 0 ? 0 : n.y;
        const l = Math.hypot(n.x, flat, n.z);
        most = { depth: -hit.distance, n: l > 1e-6 ? { x: n.x / l, y: flat / l, z: n.z / l } : { x: 0, y: 1, z: 0 }, at: hit.point2 };
      }
    }
    return most;
  }

  /** A body's solids in its own frame, read once: a loose body that loses some is made anew. */
  private solidsOf(body: RAPIER.RigidBody): Solids {
    const had = this.bodies.get(body.handle);
    if (had) return had;
    const count = body.numColliders();
    const list: Solid[] = [];
    for (let i = 0; i < count; i++) {
      const col = body.collider(i);
      const o = col.translationWrtParent()!;
      const q = col.rotationWrtParent()!;
      const pose = new Pose(o, q);
      let mid = { x: 0, y: 0, z: 0 };
      let h = (col.shape as RAPIER.Cuboid).halfExtents;
      if (!h) {
        const v = (col.shape as RAPIER.ConvexPolyhedron).vertices;
        const lo = [Infinity, Infinity, Infinity];
        const hi = [-Infinity, -Infinity, -Infinity];
        v.forEach((e, k) => ((lo[k % 3] = Math.min(lo[k % 3]!, e)), (hi[k % 3] = Math.max(hi[k % 3]!, e))));
        mid = { x: (lo[0]! + hi[0]!) / 2, y: (lo[1]! + hi[1]!) / 2, z: (lo[2]! + hi[2]!) / 2 };
        h = { x: hi[0]! - mid.x, y: hi[1]! - mid.y, z: hi[2]! - mid.z } as RAPIER.Vector3;
      }
      const axis = (k: "x" | "y" | "z"): Vec3 => ({ x: pose.x[k] * h[k], y: pose.y[k] * h[k], z: pose.z[k] * h[k] });
      list.push({ col, c: pose.at(mid), a: [axis("x"), axis("y"), axis("z")], o: { x: o.x, y: o.y, z: o.z }, q: { x: q.x, y: q.y, z: q.z, w: q.w } as RAPIER.Rotation, r: Math.hypot(h.x, h.y, h.z) });
    }
    const c = { x: 0, y: 0, z: 0 };
    for (const s of list) (c.x += s.c.x / list.length), (c.y += s.c.y / list.length), (c.z += s.c.z / list.length);
    const r = list.reduce((m, s) => Math.max(m, Math.hypot(s.c.x - c.x, s.c.y - c.y, s.c.z - c.z) + s.r), 0);
    const out = { list, c, r };
    this.bodies.set(body.handle, out);
    return out;
  }

  private planOf(col: RAPIER.Collider): Slab {
    let p = this.plans.get(col);
    if (p) return p;
    const [t, q, h] = [col.translation(), col.rotation(), (col.shape as RAPIER.Cuboid).halfExtents];
    // (Turned about the vertical only.)
    p = { col, x: t.x, z: t.z, hx: h.x, hz: h.z, cos: 1 - 2 * q.y * q.y, sin: 2 * q.y * q.w, r: Math.hypot(h.x, h.z) };
    this.plans.set(col, p);
    return p;
  }
}
