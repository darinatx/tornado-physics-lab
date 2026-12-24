/**
 * No loose body of the detail physics ends a step sunk into a slab (Spec 10 v0.26, IMP-31), nor a heavy one into a standing wall, roof or
 * floor of the town's buildings (v0.28, IMP-33). Rapier takes a contact's points where they
 * are as the step begins, so a piece that turns while it lands swings another corner in, up to 0.4 m, and its soft contacts
 * let it out again only over the next steps. After each step, a solid more than `REST` in is set back to the
 * surface, and what is left of that point's speed into it is taken out there.
 *
 * Kept cheap: a body's solids are kept in its own frame, so most bodies cost one pose read and a height; only a solid
 * that overlaps a slab's five faces is put to Rapier's exact query. At the buildings, only a body near one that has moved since the last look.
 */
import RAPIER from "./rapier";
import { SLAB_TOP } from "../config/structure";
import type { Vec3 } from "../core/math/vec";
import { stopPoint } from "./stopPoint";

/** This far into a slab (m) a piece still rests on it (Spec 10 IMP-16). */
const REST = 0.01;
/** Tries per body and step: one push can leave another of its solids in (a corner, a second slab). */
const TRIES = 4;

/** A body is looked at again near a building once a point of it may have moved this far (m). */
const MOVED = 0.01;
/** How far off (m) a solid's side of a wall is still told by its last pose. */
const SIDE = 3;

/** One of a body's solids in the body's frame: its box's center, half axes and turn. */
interface Solid {
  col: RAPIER.Collider;
  c: Vec3;
  a: [Vec3, Vec3, Vec3];
  /** Where its shape's own origin is (a prism's isn't its box's center), and how it's turned. */
  o: Vec3;
  q: RAPIER.Rotation;
  r: number;
  /** A prism's corners. */
  pts: Vec3[] | null;
}
interface Solids {
  list: Solid[];
  c: Vec3;
  r: number;
  /** Its box in its own frame: center and shape. */
  mid: Vec3;
  box: RAPIER.Cuboid;
  /** Its farthest point from its origin (m). */
  reach: number;
  /** Its pose when it was last looked at, or away from every building. */
  was: { t: Vec3; q: RAPIER.Rotation } | null;
}
/** A box or a hull in the world: its center and half axes, or its corners. */
interface Shape {
  c: Vec3;
  a: Vec3[] | null;
  pts: Vec3[] | null;
}
/** A standing part of a building. */
interface Part extends Shape {
  col: RAPIER.Collider;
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
  turn(p: Vec3): Vec3 {
    return { x: dot(this.x, p), y: dot(this.y, p), z: dot(this.z, p) };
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

/** How far a box or a hull reaches along `n`. */
function along(n: Vec3, { c, a, pts }: Shape): number {
  if (a) return dot(n, c) + Math.abs(dot(n, a[0]!)) + Math.abs(dot(n, a[1]!)) + Math.abs(dot(n, a[2]!));
  let most = -Infinity;
  for (const q of pts!) most = Math.max(most, dot(n, q));
  return most;
}
/** How far `b` would have to go along `n` to be clear of `a` that way (m). */
const into = (n: Vec3, a: Shape, b: Shape): number => along(n, a) + along({ x: -n.x, y: -n.y, z: -n.z }, b);

function times(a: RAPIER.Rotation, b: RAPIER.Rotation): RAPIER.Rotation {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** One of a body's solids with the body at this pose. */
const placed = (s: Solid, pose: Pose): Shape => ({ c: pose.at(s.c), a: s.pts ? null : s.a.map((v) => pose.turn(v)), pts: s.pts && s.pts.map((v) => pose.at(v)) });

/** The point of a box or a hull farthest along `n`; of a flat side or an edge square to it, its middle. */
function tip(n: Vec3, s: Shape): Vec3 {
  const { c, a, pts } = s;
  const out = { x: 0, y: 0, z: 0 };
  if (a) {
    Object.assign(out, c);
    for (const v of a) {
      const d = dot(n, v);
      const s = Math.abs(d) < 0.002 ? 0 : Math.sign(d);
      (out.x += s * v.x), (out.y += s * v.y), (out.z += s * v.z);
    }
    return out;
  }
  const most = along(n, s) - 0.002;
  const top = pts!.filter((q) => dot(n, q) >= most);
  for (const q of top) (out.x += q.x / top.length), (out.y += q.y / top.length), (out.z += q.z / top.length);
  return out;
}

/** A fixed collider's box or hull, as it stands now. */
function partOf(col: RAPIER.Collider): Part {
  const pose = new Pose(col.translation(), col.rotation());
  const h = (col.shape as RAPIER.Cuboid).halfExtents;
  if (h) return { col, c: pose.t, a: [pose.turn({ x: h.x, y: 0, z: 0 }), pose.turn({ x: 0, y: h.y, z: 0 }), pose.turn({ x: 0, y: 0, z: h.z })], pts: null };
  const v = (col.shape as RAPIER.ConvexPolyhedron).vertices;
  const pts: Vec3[] = [];
  for (let k = 0; k < v.length; k += 3) pts.push(pose.at({ x: v[k]!, y: v[k + 1]!, z: v[k + 2]! }));
  return { col, c: pose.t, a: null, pts };
}

export class FoundationHold {
  private readonly bodies = new Map<number, Solids>();
  private readonly plans = new WeakMap<RAPIER.Collider, Slab>();

  /** `slabs`: the world's slab colliders now. `inside`: is a point within the walls of the house on this slab? `skip`: bodies left alone
   *  (trees). `moved` is told of each body set back. */
  constructor(
    private readonly world: RAPIER.World,
    private readonly on: { slabs(each: (col: RAPIER.Collider) => void): void; inside(slab: RAPIER.Collider, p: Vec3): boolean; skip(handle: number): boolean; moved(handle: number): void },
    /** The buildings' standing parts (Spec 10 v0.28): is a building within `r` of here; each part a box touches; the bodies kept out of
     *  them another way (the light ones). */
    private readonly walls: {
      near(p: Vec3, r: number): boolean;
      parts(pos: Vec3, q: RAPIER.Rotation, box: RAPIER.Cuboid, each: (col: RAPIER.Collider) => void): void;
      skip(handle: number): boolean;
    },
  ) {}

  /** A body was removed: its handle may be used again. */
  forget(handle: number): void {
    this.bodies.delete(handle);
  }

  /** A body was set down somewhere else, clear of everything: which side of a wall it is on counts from there. */
  placed(body: RAPIER.RigidBody): void {
    this.solidsOf(body).was = { t: body.translation(), q: body.rotation() };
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
    const by: { body: RAPIER.RigidBody; s: Solids }[] = [];
    this.world.forEachActiveRigidBody((body) => {
      if (this.on.skip(body.handle)) return;
      const s = this.solidsOf(body);
      const t = body.translation();
      const q = body.rotation();
      const { x, y, z, w } = q;
      if (!this.walls.skip(body.handle)) {
        const p = s.was;
        const gone = p ? Math.hypot(t.x - p.t.x, t.y - p.t.y, t.z - p.t.z) + 2 * s.reach * Math.hypot(x - p.q.x, y - p.q.y, z - p.q.z, w - p.q.w) : Infinity;
        if (gone > MOVED) {
          if (this.walls.near(t, s.reach)) by.push({ body, s });
          else s.was = { t, q };
        }
      }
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
    let n = 0;
    if (low.length) {
      const slabs = this.slabs();
      for (const { body, pose } of low) if (this.hold(body, pose, slabs)) n++;
    }
    for (const { body, s } of by) if (body.isDynamic() && this.holdOut(body, s)) n++;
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

  /**
   * Set a body back out of the walls, roofs and floors it went into this step, toward the side each of its solids was on before it. One that
   * can't be freed (squeezed between two of them, or a wall and a slab) goes back to where it was, and stops.
   */
  private holdOut(body: RAPIER.RigidBody, s: Solids): boolean {
    let pose = new Pose(body.translation(), body.rotation());
    const was = s.was && new Pose(s.was.t, s.was.q);
    let most = this.deepest(s, pose, was);
    if (!most) {
      s.was = { t: pose.t, q: pose.q };
      return false;
    }
    for (let k = 0; most && k < TRIES; k++) {
      const { depth, n, at }: Sunk = most;
      const t = { x: pose.t.x + n.x * depth, y: pose.t.y + n.y * depth, z: pose.t.z + n.z * depth };
      body.setTranslation(t, true);
      stopPoint(body, body.mass(), n, { x: at.x + n.x * depth, y: at.y + n.y * depth, z: at.z + n.z * depth });
      pose = new Pose(t, pose.q);
      most = this.deepest(s, pose, was);
    }
    if (was && (most || this.sinks(body))) {
      body.setTranslation(was.t, true);
      body.setRotation(was.q, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      pose = was;
    }
    s.was = { t: pose.t, q: pose.q };
    this.on.moved(body.handle);
    return true;
  }

  /** The solid of a body that is deepest in a standing part, by more than it may rest, and its way out. */
  private deepest(s: Solids, pose: Pose, was: Pose | null): Sunk | null {
    const parts: Part[] = [];
    this.walls.parts(pose.at(s.mid), pose.q, s.box, (col) => parts.push(partOf(col)));
    let most: Sunk | null = null;
    if (!parts.length) return most;
    for (const solid of s.list) {
      const now = placed(solid, pose);
      let then: Shape | null = null;
      for (const part of parts) {
        if (part.a && part.a.some((a) => Math.abs(dot(a, now.c) - dot(a, part.c)) > dot(a, a) + (solid.r - REST) * Math.sqrt(dot(a, a)))) continue;
        const hit = part.col.contactShape(solid.col.shape, pose.at(solid.o), times(pose.q, solid.q), 0);
        if (!hit || hit.distance > -REST) continue;
        // Out is through the face it was wholly outside of before the step, the nearest of them now.
        let n: Vec3 = hit.normal1;
        let depth = Infinity;
        if (was) {
          then ??= placed(solid, was);
          for (const a of part.a ?? []) {
            const l = Math.sqrt(dot(a, a));
            for (const d of [1 / l, -1 / l]) {
              const face = { x: a.x * d, y: a.y * d, z: a.z * d };
              const deep = into(face, part, now);
              if (deep < depth && into(face, part, then) <= REST) (n = face), (depth = deep);
            }
          }
          // Past an edge or a corner, or a hull (a gable's end): along the line between the two then.
          if (depth === Infinity) {
            const from = part.col.contactShape(solid.col.shape, was.at(solid.o), times(was.q, solid.q), SIDE);
            if (from && from.distance > -REST) n = from.normal1;
          }
        }
        if (depth === Infinity) depth = into(n, part, now);
        if (depth <= REST || (most && most.depth >= depth)) continue;
        most = { depth, n: { x: n.x, y: n.y, z: n.z }, at: tip({ x: -n.x, y: -n.y, z: -n.z }, now) };
      }
    }
    return most;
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
      let pts: Vec3[] | null = null;
      let h = (col.shape as RAPIER.Cuboid).halfExtents;
      if (!h) {
        const v = (col.shape as RAPIER.ConvexPolyhedron).vertices;
        const lo = [Infinity, Infinity, Infinity];
        const hi = [-Infinity, -Infinity, -Infinity];
        v.forEach((e, k) => ((lo[k % 3] = Math.min(lo[k % 3]!, e)), (hi[k % 3] = Math.max(hi[k % 3]!, e))));
        pts = [];
        for (let k = 0; k < v.length; k += 3) pts.push(pose.at({ x: v[k]!, y: v[k + 1]!, z: v[k + 2]! }));
        mid = { x: (lo[0]! + hi[0]!) / 2, y: (lo[1]! + hi[1]!) / 2, z: (lo[2]! + hi[2]!) / 2 };
        h = { x: hi[0]! - mid.x, y: hi[1]! - mid.y, z: hi[2]! - mid.z } as RAPIER.Vector3;
      }
      const axis = (k: "x" | "y" | "z"): Vec3 => ({ x: pose.x[k] * h[k], y: pose.y[k] * h[k], z: pose.z[k] * h[k] });
      list.push({ col, c: pose.at(mid), a: [axis("x"), axis("y"), axis("z")], o: { x: o.x, y: o.y, z: o.z }, q: { x: q.x, y: q.y, z: q.z, w: q.w } as RAPIER.Rotation, r: Math.hypot(h.x, h.y, h.z), pts });
    }
    const c = { x: 0, y: 0, z: 0 };
    for (const s of list) (c.x += s.c.x / list.length), (c.y += s.c.y / list.length), (c.z += s.c.z / list.length);
    const r = list.reduce((m, s) => Math.max(m, Math.hypot(s.c.x - c.x, s.c.y - c.y, s.c.z - c.z) + s.r), 0);
    const lo = { x: Infinity, y: Infinity, z: Infinity };
    const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const s of list)
      for (const k of ["x", "y", "z"] as const) {
        const half = Math.abs(s.a[0][k]) + Math.abs(s.a[1][k]) + Math.abs(s.a[2][k]);
        lo[k] = Math.min(lo[k], s.c[k] - half);
        hi[k] = Math.max(hi[k], s.c[k] + half);
      }
    const mid = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 };
    const out: Solids = { list, c, r, mid, box: new RAPIER.Cuboid((hi.x - lo.x) / 2, (hi.y - lo.y) / 2, (hi.z - lo.z) / 2), reach: Math.hypot(c.x, c.y, c.z) + r, was: null };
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
