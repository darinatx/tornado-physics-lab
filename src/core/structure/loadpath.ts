/**
 * Load-path solver (Spec 09): external forces flow from each member to its intact supports,
 * split equally; connections fail when their non-compressive load exceeds capacity.
 */
import type { Vec3 } from "../math/vec";
import type { Framing } from "./framing";

export interface LoadPathResult {
  /** Load magnitude on each connection (N), tension/shear only (of the failed ones alone where the caller gave the list). */
  loads: Float64Array;
  /** Connections whose load exceeds capacity. */
  failed: number[];
  /** Total force delivered to the slab (or to group roots when solving a subset). */
  toRoots: Vec3;
}

/**
 * Solve over `subset` (member ids; all members if omitted). Members with no intact support
 * inside the subset (or the slab, when `slabIsSupport`) are roots: their accumulated load is
 * balanced elsewhere (by the ground or by the group's inertia).
 */
export function solveLoadPath(
  f: Framing,
  forces: Vec3[],
  intact: boolean[],
  subset?: number[],
  slabIsSupport = true,
  /** Optional: adjust a member's accumulated load before it goes to its supports (e.g. the
   *  share a braced wall sends into the roof diaphragm instead). Returns the load it keeps. */
  relieve?: (id: number, t: Vec3) => Vec3,
  /** Optional, for who asks only what fails: a list of all connections in which the failed ones' loads are written, the others left as they were. */
  failedInto?: Float64Array,
): LoadPathResult {
  const n = f.members.length;
  const order = levelOrder(f);
  // Running totals per member (x, y, z), seeded with its own external force; and who is in the set: those marked with this call's number.
  const { T, mark: inSet } = order;
  const now = ++order.calls;
  if (subset) for (const id of subset) inSet[id] = now;
  else inSet.fill(now);
  // A subset (a loose group of a few members) is walked alone, in the same level order the
  // whole house would be (so its sums are the same, term for term): no pass over every member.
  let ids: readonly number[] = order.desc;
  if (subset && subset.length * 8 < n) {
    const sorted = [...subset].sort((a, b) => order.rank[a]! - order.rank[b]!);
    ids = sorted.filter((id, i) => i === 0 || id !== sorted[i - 1]);
  }
  for (const id of ids) {
    if (inSet[id] !== now) continue;
    const F = forces[id]!;
    T[3 * id] = F.x;
    T[3 * id + 1] = F.y;
    T[3 * id + 2] = F.z;
  }
  const loads = failedInto ?? new Float64Array(f.connections.length);
  const failed: number[] = [];
  const toRoots: Vec3 = { x: 0, y: 0, z: 0 };
  const sup: number[] = [];
  // Highest level first: supports always sit at a lower level.
  for (const id of ids) {
    if (inSet[id] !== now) continue;
    sup.length = 0;
    for (const c of f.supportsOf[id]!) {
      const to = f.connections[c]!.to;
      if (intact[c] && (to === -1 ? slabIsSupport : inSet[to] === now)) sup.push(c);
    }
    let tx = T[3 * id]!;
    let ty = T[3 * id + 1]!;
    let tz = T[3 * id + 2]!;
    if (relieve) {
      const kept = relieve(id, { x: tx, y: ty, z: tz });
      toRoots.x += tx - kept.x;
      toRoots.y += ty - kept.y;
      toRoots.z += tz - kept.z;
      tx = kept.x;
      ty = kept.y;
      tz = kept.z;
    }
    if (sup.length === 0) {
      toRoots.x += tx;
      toRoots.y += ty;
      toRoots.z += tz;
      continue;
    }
    const k = 1 / sup.length;
    const sx = tx * k;
    const sy = ty * k;
    const sz = tz * k;
    for (const c of sup) {
      const con = f.connections[c]!;
      // Compression into the support is carried by bearing, not by the fasteners.
      const along = sx * con.axis.x + sy * con.axis.y + sz * con.axis.z;
      const comp = along < 0 ? along : 0;
      const lx = sx - comp * con.axis.x;
      const ly = sy - comp * con.axis.y;
      const lz = sz - comp * con.axis.z;
      // (Far from failing, by more than any rounding: `hypot` is the dear part.)
      if (!failedInto || !(lx * lx + ly * ly + lz * lz < 0.999 * con.capacity * con.capacity)) {
        const l = Math.hypot(lx, ly, lz);
        if (l > con.capacity) failed.push(c);
        if (!failedInto || l > con.capacity) loads[c] = l;
      }
      if (con.to === -1) {
        toRoots.x += sx;
        toRoots.y += sy;
        toRoots.z += sz;
      } else {
        const j = 3 * con.to;
        T[j] = T[j]! + sx;
        T[j + 1] = T[j + 1]! + sy;
        T[j + 2] = T[j + 2]! + sz;
      }
    }
  }
  return { loads, failed, toRoots };
}

interface Order {
  /** Member ids by load-path level, and each member's place in the descending order. */
  asc: number[];
  desc: number[];
  rank: Int32Array;
  /** The solver's working lists: a running total (x, y, z) and a mark per member, and how often it has run. */
  T: Float64Array;
  mark: Float64Array;
  calls: number;
}
const orders = new WeakMap<Framing, Order>();
/** Cached per framing: the graph never changes. */
function levelOrder(f: Framing): Order {
  let o = orders.get(f);
  if (!o) {
    const asc = f.members.map((m) => m.id).sort((a, b) => f.members[a]!.level - f.members[b]!.level || a - b);
    const desc = [...asc].reverse();
    const rank = new Int32Array(f.members.length);
    desc.forEach((id, i) => (rank[id] = i));
    o = { asc, desc, rank, T: new Float64Array(3 * asc.length), mark: new Float64Array(asc.length), calls: 0 };
    orders.set(f, o);
  }
  return o;
}

/** Members with an intact path to the slab. */
export function attachedToSlab(f: Framing, intact: boolean[]): boolean[] {
  const att = f.members.map(() => false);
  for (const id of levelOrder(f).asc) {
    const m = f.members[id]!;
    att[m.id] = f.supportsOf[m.id]!.some((c) => {
      const con = f.connections[c]!;
      return intact[c] && (con.to === -1 || att[con.to]!);
    });
  }
  return att;
}

/** Group members (from `candidates`) that are still connected to each other by intact connections. */
export function groupsOf(f: Framing, intact: boolean[], candidates: number[]): number[][] {
  const inSet = new Set(candidates);
  const parent = new Map<number, number>();
  for (const id of candidates) parent.set(id, id);
  const find = (x: number): number => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  for (const c of f.connections) {
    if (!intact[c.id] || c.to < 0) continue;
    if (inSet.has(c.from) && inSet.has(c.to)) parent.set(find(c.from), find(c.to));
  }
  const groups = new Map<number, number[]>();
  for (const id of candidates) {
    const r = find(id);
    const g = groups.get(r);
    if (g) g.push(id);
    else groups.set(r, [id]);
  }
  return [...groups.values()];
}
