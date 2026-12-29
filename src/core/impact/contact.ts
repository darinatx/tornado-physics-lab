/**
 * Debris contact with houses and slabs (Spec 10): shared by the town debris field and the
 * detail zone's light pieces.
 */
import { IMPACT } from "../../config/impacts";
import type { Vec3 } from "../math/vec";
import { supportHeight } from "../debris/piece";
import type { Piece } from "../debris/piece";
import { blockUnder } from "../blocks/contact";
import { clipEnvelope, hasEnvelope, insideLocal, overFloor, overSlab, slabHalf, standingFloor, toLocal } from "./envelope";
import type { ImpactTargets, VehicleBox } from "./envelope";
import { qrot } from "../structure/framing";
import { crownHull, stemBox } from "../trees/debris";
import type { Building } from "../damage/types";

/** Half a piece's box extent along unit direction n (m). Box axes: X length, Y thickness, Z width. */
export function halfExtentAlong(p: Piece, n: Vec3): number {
  const q = p.q;
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const dims = p.def.dims;
  // The piece's axes in the world (rows of its rotation), each dotted with n. (Scalars, no
  // closure or objects per call: this runs for every piece near a slab every step.)
  const dx = Math.abs((1 - 2 * (y * y + z * z)) * n.x + 2 * (x * y + w * z) * n.y + 2 * (x * z - w * y) * n.z);
  const dy = Math.abs(2 * (x * y - w * z) * n.x + (1 - 2 * (x * x + z * z)) * n.y + 2 * (y * z + w * x) * n.z);
  const dz = Math.abs(2 * (x * z + w * y) * n.x + 2 * (y * z - w * x) * n.y + (1 - 2 * (x * x + y * y)) * n.z);
  return 0.5 * (dx * dims[0] + dy * dims[2] + dz * dims[1]);
}

const AXES = [
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: 0, z: 1 },
] as const;

/** Whether a point is inside a vehicle's box, or within `pad` of it along the box's axes (Spec 23). */
export function nearVehicle(v: VehicleBox, c: Vec3, pad: Vec3): boolean {
  const l = qrot([-v.q[0], -v.q[1], -v.q[2], v.q[3]], { x: c.x - v.pos.x, y: c.y - v.pos.y, z: c.z - v.pos.z });
  return Math.abs(l.x) <= v.half.x + pad.x && Math.abs(l.y) <= v.half.y + pad.y && Math.abs(l.z) <= v.half.z + pad.z;
}

/** Whether a piece's box and a vehicle's come within `gap` m (Spec 23, VEH-07): along the axes of either, which
 *  may call two boxes edge to edge touching that aren't quite, never the reverse. */
export function touchesVehicle(p: Piece, v: VehicleBox, gap: number): boolean {
  const d = { x: v.pos.x - p.pos.x, y: v.pos.y - p.pos.y, z: v.pos.z - p.pos.z };
  const box = AXES.map((a) => qrot(v.q as [number, number, number, number], a));
  const own = AXES.map((a) => qrot(p.q, a));
  const along = (n: Vec3) => Math.abs(d.x * n.x + d.y * n.y + d.z * n.z);
  const reach = (n: Vec3) => box.reduce((s, b, k) => s + Math.abs(b.x * n.x + b.y * n.y + b.z * n.z) * [v.half.x, v.half.y, v.half.z][k]!, 0);
  return [...box, ...own].every((n) => along(n) <= reach(n) + halfExtentAlong(p, n) + gap);
}

/** Whether a piece's box and a fallen tree's stem or crown (as drawn) come within `gap` m (Spec 04 v3.12). */
export function touchesTree(p: Piece, t: Piece, gap: number): boolean {
  const b = t.tree!;
  const far = b.stemLen + b.crownWidth / 2 + Math.hypot(...p.def.dims) / 2 + gap;
  const o = { x: p.pos.x - t.pos.x, y: p.pos.y - t.pos.y, z: p.pos.z - t.pos.z };
  if (o.x * o.x + o.y * o.y + o.z * o.z > far * far) return false;
  const stem = stemBox(b);
  const c = qrot(t.q, stem.c);
  if (touchesVehicle(p, { id: t.id, pos: { x: t.pos.x + c.x, y: t.pos.y + c.y, z: t.pos.z + c.z }, q: t.q, half: stem.h }, gap)) return true;
  // The crown, about the tree's foot in the world: a ring of four, and a tip at each end of it (a pine's: at its top).
  const hull = crownHull(b).map((v) => qrot(t.q, v));
  if (!hull.length) return false;
  const dot = (n: Vec3, v: Vec3) => n.x * v.x + n.y * v.y + n.z * v.z;
  const apart = (n: Vec3): boolean => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of hull) {
      const d = dot(n, v);
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    const e = halfExtentAlong(p, n) + gap;
    const at = dot(n, o);
    return at - e > hi || at + e < lo;
  };
  if (AXES.some((a) => apart(qrot(p.q, a)))) return false;
  // (`crownHull` gives the ring as two opposite pairs.)
  const [a1, a2, b1, b2] = (b.pine ? hull.slice(0, 4) : hull.slice(1, 5)) as [Vec3, Vec3, Vec3, Vec3];
  const round = [a1, b1, a2, b2];
  const tips = b.pine ? [hull[4]!] : [hull[0]!, hull[5]!];
  const less = (u: Vec3, v: Vec3): Vec3 => ({ x: u.x - v.x, y: u.y - v.y, z: u.z - v.z });
  // (No direction, if the two are parallel: nothing to learn along it.)
  const across = (u: Vec3, v: Vec3): boolean => {
    const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
    const k = Math.hypot(n.x, n.y, n.z);
    return k > 1e-6 && apart({ x: n.x / k, y: n.y / k, z: n.z / k });
  };
  const sides = round.map((v, i) => less(round[(i + 1) % 4]!, v));
  if (b.pine && across(sides[0]!, sides[1]!)) return false;
  // Its faces, then its edges against the box's.
  if (tips.some((tip) => round.some((v, i) => across(less(v, tip), sides[i]!)))) return false;
  const edges = [sides[0]!, sides[1]!, ...tips.flatMap((tip) => round.map((v) => less(v, tip)))];
  return !AXES.some((a) => edges.some((e) => across(qrot(p.q, a), e)));
}

/** Whether a vehicle's box and a fallen tree's stem or crown come within `gap` m (Spec 15 v1.19, decision 34). */
export const vehicleTouchesTree = (v: VehicleBox, t: Piece, gap: number): boolean =>
  touchesTree({ ...t, tree: undefined, pos: v.pos, q: v.q as Piece["q"], def: { ...t.def, dims: [2 * v.half.x, 2 * v.half.z, 2 * v.half.y] } }, t, gap);

/** How far a heavy piece reaches from its place (m): a tree's is its foot. */
export const reachOf = (p: Piece): number => (p.tree ? p.tree.stemLen + p.tree.crownWidth / 2 : Math.sqrt(p.def.dims[0] ** 2 + p.def.dims[1] ** 2 + p.def.dims[2] ** 2) / 2);

/** Whether two heavy pieces come within `gap` m of each other (Spec 04 v3.12); of two trees, one's stem and the other's
 *  stem or crown. */
export function touchesPiece(a: Piece, b: Piece, gap: number): boolean {
  // (Too far apart, most often.)
  const far = reachOf(a) + reachOf(b) + gap;
  const [x, y, z] = [a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z];
  if (x * x + y * y + z * z > far * far) return false;
  if (a.tree && b.tree) return touchesTree(stemAsPiece(a), b, gap) || touchesTree(stemAsPiece(b), a, gap);
  if (a.tree || b.tree) return a.tree ? touchesTree(b, a, gap) : touchesTree(a, b, gap);
  return touchesVehicle(a, { id: b.id, pos: b.pos, q: b.q, half: { x: b.def.dims[0] / 2, y: b.def.dims[2] / 2, z: b.def.dims[1] / 2 } }, gap);
}
function stemAsPiece(t: Piece): Piece {
  const { c, h } = stemBox(t.tree!);
  const d = qrot(t.q, c);
  return { ...t, pos: { x: t.pos.x + d.x, y: t.pos.y + d.y, z: t.pos.z + d.z }, def: { ...t.def, dims: [2 * h.x, 2 * h.z, 2 * h.y] } };
}

/** Would a move take a piece through a standing wall of the house (Spec 10 v0.23)? A detailed one's
 *  is its stand-in's. */
export function wallBetween(site: Building, from: Vec3, to: Vec3): boolean {
  const b = site.detail ? site.standIn : site;
  if (!b || !hasEnvelope(b)) return false;
  const h = clipEnvelope(b, from, to);
  return !!h && h.surface.kind !== "opening";
}

/** The shortest way out past a slab's side for a piece whose box reaches over it (its direction
 *  and distance, m), and how far each side is; null if it doesn't reach over the slab. */
function pastSide(b: Building, p: Piece): { x: number; z: number; d: number; over: boolean } | null {
  const h = slabHalf(b);
  const c = Math.cos(b.yaw);
  const sn = Math.sin(b.yaw);
  const dx = p.pos.x - b.x;
  const dz = p.pos.z - b.z;
  const lx = dx * c - dz * sn;
  const lz = dx * sn + dz * c;
  // Slab-local axes in the world.
  const ax = { x: c, y: 0, z: -sn };
  const az = { x: sn, y: 0, z: c };
  const outX = h.x - Math.abs(lx) + halfExtentAlong(p, ax);
  const outZ = h.z - Math.abs(lz) + halfExtentAlong(p, az);
  // Its box doesn't reach under this slab.
  if (outX <= 0.01 || outZ <= 0.01) return null;
  const s = outX < outZ ? Math.sign(lx || 1) : Math.sign(lz || 1);
  const a = outX < outZ ? ax : az;
  return { x: s * a.x, z: s * a.z, d: Math.min(outX, outZ), over: Math.abs(lx) <= h.x && Math.abs(lz) <= h.z };
}

/** Lying across the slab's edge inside a house that is off its slab, a standing wall in the way
 *  out: the edge props it at the slab's height (Spec 10 v0.23, IMP-29). */
function propped(b: Building, p: Piece): boolean {
  if (!hasEnvelope(b) || !insideLocal(b, toLocal(b, p.pos))) return false;
  const o = pastSide(b, p);
  return !!o && wallBetween(b, p.pos, { x: p.pos.x + o.x * (o.d + 0.01), y: p.pos.y, z: p.pos.z + o.z * (o.d + 0.01) });
}

/** Height of the ground under a piece (m): a slab top (or the upper floor over it) if its center is
 *  over one (nothing can be under a slab: pieces reach it only from above, and any found low there
 *  sit on it), else 0. */
export function floorUnder(p: Piece, targets: ImpactTargets): number {
  for (const b of targets.near(p.pos.x, p.pos.z, p.pos.y)) {
    // A two-story home's upper floor, for what is above it (Spec 22), overhanging the slab once
    // the house has shifted.
    if (b.floor && overFloor(b, p.pos)) return standingFloor(b);
    if (overSlab(b, p.pos) || (b.shift && propped(b, p))) return IMPACT.slabTop;
  }
  // A typed building's flat roof or floor, for what is above it (Spec 22): it lands, slides and
  // rests there.
  const blocks = targets.blocksNear?.(p.pos.x, p.pos.z);
  return (blocks && blockUnder(blocks, p.pos)?.y) || 0;
}
/**
 * A piece whose box ends up inside a slab is pushed out the shortest way: up onto the top, or
 * out past the nearest side (Spec 10 v0.3), losing its speed into the slab. It takes the piece for its box in plan: `most` is as
 * far as it may move one that its own shape shows clear of the slab (m; Spec 10 v0.26).
 */
export function unbury(p: Piece, targets: ImpactTargets, most = Infinity): void {
  const bottom = p.pos.y - supportHeight(p);
  const top = IMPACT.slabTop;
  // Within 1 cm of the top is resting on it, but never with its center below the top (a sheet
  // thinner than 2 cm could otherwise sit with its center in the slab: Spec 10 v0.19).
  if (bottom >= top - 0.01 && p.pos.y >= top) return;
  for (const b of targets.near(p.pos.x, p.pos.z)) {
    const n = pastSide(b, p);
    if (!n) continue;
    const up = top - bottom;
    // Center over the slab: onto the top if that's shortest. Center off it: out past the side
    // (it can't hang half on the slab and half in the air). Never through a standing wall of the
    // house: up, then, propped on the slab's edge if need be (Spec 10 v0.23).
    const d = n.d + 0.01;
    const onto = (n.over && up <= n.d) || wallBetween(b, p.pos, { x: p.pos.x + n.x * d, y: p.pos.y, z: p.pos.z + n.z * d });
    if ((onto ? up : d) > most) return;
    if (onto) {
      p.pos.y += Math.max(up, 0);
      if (p.vel.y < 0) p.vel.y = 0;
    } else {
      p.pos.x += n.x * d;
      p.pos.z += n.z * d;
      const vn = p.vel.x * n.x + p.vel.z * n.z;
      if (vn < 0) {
        p.vel.x -= vn * n.x;
        p.vel.z -= vn * n.z;
      }
    }
    return;
  }
}
/**
 * Is this contact an arrival (Spec 10 v0.18, IMP-25)? True when the piece's last contact was
 * with another house or plane, or more than IMPACT.episodeGap before `t`: a new episode, to be
 * resolved as an impact. Otherwise it is a press in the current episode. Either way the
 * episode moves to this contact.
 */
export function arrives(p: { contact?: Piece["contact"] }, house: number, plane: number, t: number): boolean {
  const c = p.contact;
  if (!c) {
    p.contact = { house, plane, t };
    return true;
  }
  const fresh = c.house !== house || c.plane !== plane || t - c.t > IMPACT.episodeGap + 1e-9;
  c.house = house;
  c.plane = plane;
  c.t = t;
  return fresh;
}

/** Bounce off a surface (normal n toward the piece): v_n reversed × e, friction on the rest.
 *  IMP-08. A press in a sustained contact (Spec 10 v0.18) is e = 0: no rebound. */
export function bounce(p: Piece, point: Vec3, n: Vec3, vn: number, e: number = IMPACT.restitution): void {
  const v = p.vel;
  // Normal part −vn → +e·vn.
  v.x += (1 + e) * vn * n.x;
  v.y += (1 + e) * vn * n.y;
  v.z += (1 + e) * vn * n.z;
  const un = v.x * n.x + v.y * n.y + v.z * n.z;
  const tx = v.x - un * n.x;
  const ty = v.y - un * n.y;
  const tz = v.z - un * n.z;
  const vt = Math.hypot(tx, ty, tz);
  const keep = vt > 1e-9 ? Math.max(vt - IMPACT.friction * (1 + e) * vn, 0) / vt : 0;
  v.x = un * n.x + tx * keep;
  v.y = un * n.y + ty * keep;
  v.z = un * n.z + tz * keep;
  const ext = halfExtentAlong(p, n) + 0.01;
  p.pos = { x: point.x + n.x * ext, y: Math.max(point.y + n.y * ext, 0), z: point.z + n.z * ext };
}