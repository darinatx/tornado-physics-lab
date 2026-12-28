/**
 * The boxes of a loose chunk (Spec 09 v0.26). A torn-off piece of roof is some rafters, a dozen sheets of
 * sheathing and fifty shingles, each a box of its own; the physics library's cost goes with the pairs of
 * boxes that come near each other. Boxes that together fill one larger box are that box, and a thin layer
 * lying on a box is part of it: the shape stays, to within CHUNK.gap.
 */
import type { Vec3 } from "../math/vec";
import { CHUNK } from "../../config/structure";
import { qconj, qmul, qrot, shapePoints, shapeVolume } from "./framing";
import type { Member, Q, Shape } from "./framing";

type Three = [number, number, number];
export interface ChunkPart {
  id: number;
  mass: number;
  /** The part's own box, along the chunk box's axes, from the house's origin (m). */
  lo: Three;
  hi: Three;
}
export interface ChunkBox {
  /** In the house's axes: its middle, how it is turned, and its sides (m). */
  pos: Vec3;
  q: Q;
  size: Three;
  parts: ChunkPart[];
}

interface Work extends ChunkPart {
  glass: boolean;
  parts: ChunkPart[];
}

/** Along which axis of `frame` each axis of a box turned by `q` runs, if they are parallel. */
function along(frame: Q, q: Q): Three | null {
  const r = qmul(qconj(frame), q);
  const out: number[] = [];
  for (const e of [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }]) {
    const v = qrot(r, e);
    const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
    const k = a.findIndex((x) => x > 1 - 1e-5);
    if (k < 0) return null;
    out.push(k);
  }
  return out as Three;
}

const AXES = [[0, 1, 2], [1, 0, 2], [2, 0, 1]] as const;
const near = (a: number, b: number) => Math.abs(a - b) <= CHUNK.gap;

/** Two boxes that share a whole side, one box: until there are none left. */
function join(list: Work[]): Work[] {
  for (let again = true; again; ) {
    again = false;
    for (const [a, b, c] of AXES) {
      list.sort((p, q) => p.lo[a] - q.lo[a] || p.lo[b] - q.lo[b] || p.lo[c] - q.lo[c] || p.id - q.id);
      const gone = new Set<Work>();
      for (let i = 0; i < list.length; i++) {
        const p = list[i]!;
        if (gone.has(p)) continue;
        for (let j = i + 1; j < list.length && list[j]!.lo[a] <= p.hi[a] + CHUNK.gap; j++) {
          const o = list[j]!;
          if (gone.has(o) || o.glass !== p.glass || o.lo[a] < p.hi[a] - CHUNK.gap) continue;
          if (!near(o.lo[b], p.lo[b]) || !near(o.hi[b], p.hi[b]) || !near(o.lo[c], p.lo[c]) || !near(o.hi[c], p.hi[c])) continue;
          take(p, o);
          gone.add(o);
          again = true;
        }
      }
      if (gone.size) list = list.filter((p) => !gone.has(p));
    }
  }
  return list;
}

function take(p: Work, o: Work): void {
  for (let k = 0; k < 3; k++) {
    p.lo[k] = Math.min(p.lo[k]!, o.lo[k]!);
    p.hi[k] = Math.max(p.hi[k]!, o.hi[k]!);
  }
  p.parts.push(...o.parts);
}

/** A thin layer lying flat on a box, within its edges, is part of it; the box is as much thicker if the layers cover most of that side. */
function absorb(list: Work[]): Work[] {
  const gone = new Set<Work>();
  for (const o of list) {
    const a = [0, 1, 2].find((k) => o.hi[k]! - o.lo[k]! <= CHUNK.layer);
    if (a === undefined || o.glass) continue;
    const [, b, c] = AXES[a]!;
    const area = (p: Work) => (p.hi[b] - p.lo[b]) * (p.hi[c] - p.lo[c]);
    const on = list.find(
      (p) => p !== o && !p.glass && !gone.has(p) && (near(o.lo[a]!, p.hi[a]!) || near(o.hi[a]!, p.lo[a]!)) && area(p) >= area(o) &&
        o.lo[b] >= p.lo[b] - CHUNK.gap && o.hi[b] <= p.hi[b] + CHUNK.gap && o.lo[c] >= p.lo[c] - CHUNK.gap && o.hi[c] <= p.hi[c] + CHUNK.gap,
    );
    if (!on) continue;
    if (area(o) > 0.5 * area(on)) {
      on.lo[a] = Math.min(on.lo[a]!, o.lo[a]!);
      on.hi[a] = Math.max(on.hi[a]!, o.hi[a]!);
    }
    on.parts.push(...o.parts);
    gone.add(o);
  }
  return gone.size ? list.filter((p) => !gone.has(p)) : list;
}

/** The boxes these members make together, and the shapes that aren't boxes (gable triangles), each with its member. */
export function chunkBoxes(members: readonly Member[]): { boxes: ChunkBox[]; rest: { m: Member; shape: Shape }[] } {
  const rest: { m: Member; shape: Shape }[] = [];
  const frames: { q: Q; list: Work[] }[] = [];
  const panes = new Map<number, { m: Member; shape: Shape }[]>();
  /** The frame a box turned by `q` is along, and how. */
  const frameOf = (q: Q): { frame: { q: Q; list: Work[] }; axes: Three } => {
    for (const frame of frames) {
      const axes = along(frame.q, q);
      if (axes) return { frame, axes };
    }
    const frame = { q, list: [] };
    frames.push(frame);
    return { frame, axes: [0, 1, 2] };
  };
  for (const m of members) {
    const vol = m.collision.reduce((a, s) => a + shapeVolume(s), 0);
    for (const s of m.collision) {
      if (s.tri) {
        if (m.pane === undefined) rest.push({ m, shape: s });
        else panes.set(m.pane, [...(panes.get(m.pane) ?? []), { m, shape: s }]);
        continue;
      }
      const { frame, axes } = frameOf(qmul(m.q, s.q));
      const p = qrot(m.q, s.pos);
      const c = qrot(qconj(frame.q), { x: m.pos.x + p.x, y: m.pos.y + p.y, z: m.pos.z + p.z });
      const half: Three = [0, 0, 0];
      axes.forEach((k, i) => (half[k] = s.size[i]! / 2));
      const lo: Three = [c.x - half[0], c.y - half[1], c.z - half[2]];
      const hi: Three = [c.x + half[0], c.y + half[1], c.z + half[2]];
      const part: ChunkPart = { id: m.id, mass: (m.mass * shapeVolume(s)) / vol, lo, hi };
      frame.list.push({ ...part, lo: [...lo], hi: [...hi], glass: m.kind === "pane", parts: [part] });
    }
  }
  // A window's shards are one box while all of them are there.
  for (const shards of panes.values()) {
    const { frame } = frameOf(shards[0]!.m.q);
    const parts = shards.map(({ m, shape }): ChunkPart => {
      const pts = shapePoints(shape).map((v) => {
        const p = qrot(m.q, v);
        const c = qrot(qconj(frame.q), { x: m.pos.x + p.x, y: m.pos.y + p.y, z: m.pos.z + p.z });
        return [c.x, c.y, c.z];
      });
      const ends = (f: (...x: number[]) => number) => [0, 1, 2].map((k) => f(...pts.map((p) => p[k]!))) as Three;
      return { id: m.id, mass: m.mass, lo: ends(Math.min), hi: ends(Math.max) };
    });
    const lo = [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.lo[k]!))) as Three;
    const hi = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.hi[k]!))) as Three;
    const volume = shards.reduce((a, { shape }) => a + shapeVolume(shape), 0);
    if (volume > 0.98 * (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2])) frame.list.push({ ...parts[0]!, lo, hi, glass: true, parts });
    else rest.push(...shards);
  }
  const boxes: ChunkBox[] = [];
  for (const { q, list } of frames)
    for (const { lo, hi, parts } of join(absorb(join(list)))) {
      const pos = qrot(q, { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2 });
      boxes.push({ pos, q, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], parts });
    }
  return { boxes, rest };
}

/** The part of a chunk box nearest a point (house axes). */
export function partAt(box: ChunkBox, at: Vec3): number {
  const p = qrot(qconj(box.q), at);
  const c = [p.x, p.y, p.z];
  let best = Infinity;
  let id = box.parts[0]!.id;
  for (const o of box.parts) {
    let d = 0;
    for (let k = 0; k < 3; k++) d += Math.max(o.lo[k]! - c[k]!, c[k]! - o.hi[k]!, 0) ** 2;
    if (d < best) [best, id] = [d, o.id];
  }
  return id;
}

/** How far past the outermost points a contact is taken to reach (m), and into the box. */
const PATCH = 0.01;
/**
 * The parts of a chunk box under a contact's points (house axes) and their shares of its force, the largest first: by how much
 * of the area the points span each covers. A chunk landing flat loads all it lands on, one that lands on a corner what is there.
 */
export function partsAt(box: ChunkBox, points: readonly Vec3[]): [id: number, share: number][] {
  const inv = qconj(box.q);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const at of points) {
    const p = qrot(inv, at);
    [p.x, p.y, p.z].forEach((v, k) => ((lo[k] = Math.min(lo[k]!, v - PATCH)), (hi[k] = Math.max(hi[k]!, v + PATCH))));
  }
  const share = new Map<number, number>();
  let sum = 0;
  for (const o of box.parts) {
    let w = 1;
    for (let k = 0; k < 3; k++) w *= Math.max(0, Math.min(hi[k]!, o.hi[k]!) - Math.max(lo[k]!, o.lo[k]!));
    if (w > 0) share.set(o.id, (share.get(o.id) ?? 0) + w);
    sum += w;
  }
  if (!(sum > 0)) return [[partAt(box, qrot(box.q, { x: (lo[0]! + hi[0]!) / 2, y: (lo[1]! + hi[1]!) / 2, z: (lo[2]! + hi[2]!) / 2 })), 1]];
  return [...share].map(([id, w]): [number, number] => [id, w / sum]).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}
