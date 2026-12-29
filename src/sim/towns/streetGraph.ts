/**
 * A tile's streets as a graph (Spec 24, Slice B): each is cut where another meets it, and both share that point. So an end lies on another
 * street, in a turning circle or on a main road, and nothing else can come of it.
 */
import { TOWN_STREETS as T } from "../../config/towns";
import { boxesMeet, crossPaths, cutPath, joinPaths, nearestOnPath, pathBox, pathEnd, pathLength, pathStart, reversePath, turnOf } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";

export interface Node extends Point {
  /** It lies on a main road. */
  road: boolean;
  /** A turning circle. */
  circle: boolean;
  edges: Edge[];
}
export interface Edge {
  a: Node;
  b: Node;
  /** From a to b. */
  path: Path;
  len: number;
  /** The street it was cut from: pieces of one run straight on into each other. */
  street: number;
}
/** A street as a pattern lays it; `circle`: it may end in a turning circle there. */
export interface Laid {
  path: Path;
  circle?: "start" | "end";
}

export const other = (e: Edge, n: Node): Node => (e.a === n ? e.b : e.a);
/** An edge's path away from one of its nodes. */
export const outOf = (e: Edge, n: Node): Path => (e.a === n ? e.path : reversePath(e.path));

export class StreetGraph {
  nodes: Node[] = [];
  edges: Edge[] = [];

  constructor(laid: readonly Laid[], onRoad: (p: Point) => boolean) {
    const boxes = laid.map((l) => pathBox(l.path));
    const lens = laid.map((l) => pathLength(l.path));
    const cuts = lens.map((l) => [0, l]);
    for (let i = 0; i < laid.length; i++)
      for (let j = i + 1; j < laid.length; j++) {
        if (!boxesMeet(boxes[i]!, boxes[j]!, 0.1)) continue;
        const [a, b] = [laid[i]!.path, laid[j]!.path];
        for (const c of crossPaths(a, b)) {
          cuts[i]!.push(c.s);
          cuts[j]!.push(c.t);
        }
        // (An end that was laid on the other one: found also where rounding leaves it a hair short.)
        for (const [p, q, k] of [[a, b, j], [b, a, i]] as const)
          for (const e of [pathStart(p), pathEnd(p)]) {
            const n = nearestOnPath(q, e.x, e.z);
            if (n.d < 0.05) cuts[k]!.push(n.s);
          }
      }
    const at = new Map<number, Node[]>();
    const nodeAt = (p: Point): Node => {
      const [i, j] = [Math.round(p.x), Math.round(p.z)];
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const n of at.get((i + u) * 65536 + j + v) ?? []) if (Math.hypot(n.x - p.x, n.z - p.z) < 0.6) return n;
      const n: Node = { x: p.x, z: p.z, road: onRoad(p), circle: false, edges: [] };
      this.nodes.push(n);
      const key = i * 65536 + j;
      at.set(key, [...(at.get(key) ?? []), n]);
      return n;
    };
    laid.forEach((l, i) => {
      const list = cuts[i]!.sort((a, b) => a - b).filter((s, k, all) => k === 0 || s - all[k - 1]! > 0.6);
      if (lens[i]! - list[list.length - 1]! < 0.7) list[list.length - 1] = lens[i]!;
      for (let k = 1; k < list.length; k++) {
        const path = cutPath(l.path, list[k - 1]!, list[k]!);
        this.link(nodeAt(pathStart(path)), nodeAt(pathEnd(path)), path, i);
      }
      if (l.circle) nodeAt(l.circle === "end" ? pathEnd(l.path) : pathStart(l.path)).circle = true;
    });
    for (const n of this.nodes) if (n.edges.length !== 1) n.circle = false;
  }

  link(a: Node, b: Node, path: Path, street: number): Edge {
    const e: Edge = { a, b, path, len: pathLength(path), street };
    this.edges.push(e);
    a.edges.push(e);
    b.edges.push(e);
    return e;
  }
  remove(e: Edge): void {
    this.edges.splice(this.edges.indexOf(e), 1);
    for (const n of [e.a, e.b]) n.edges.splice(n.edges.indexOf(e), 1);
  }

  /** Everything that leads nowhere is taken back to the last crossing, and what no main road can be reached from goes. */
  prune(): void {
    for (let again = true; again; ) {
      again = false;
      for (const n of this.nodes) {
        if (n.edges.length !== 1 || n.road || n.circle) continue;
        this.remove(n.edges[0]!);
        again = true;
      }
    }
    const seen = new Set<Node>();
    const next = this.nodes.filter((n) => n.road && n.edges.length);
    for (const n of next) seen.add(n);
    while (next.length) {
      const n = next.pop()!;
      for (const e of n.edges) {
        const o = other(e, n);
        if (!seen.has(o)) {
          seen.add(o);
          next.push(o);
        }
      }
    }
    for (const e of [...this.edges]) if (!seen.has(e.a)) this.remove(e);
    this.nodes = this.nodes.filter((n) => n.edges.length);
  }

  /** Where only two streets meet they become one, on a curve. */
  smooth(): void {
    // (As much of each as leaves room for the corner at its other end.)
    const most = (len: number) => Math.max(0.45 * len, Math.min(0.75 * len, len - 16));
    for (const n of [...this.nodes]) {
      if (n.edges.length !== 2 || n.road) continue;
      const [e, f] = n.edges as [Edge, Edge];
      if (e === f) continue;
      const [a, b] = [other(e, n), other(f, n)];
      const into = reversePath(outOf(e, n));
      const out = outOf(f, n);
      const bend = Math.abs(turnOf(pathStart(out).h - pathEnd(into).h));
      const path = bend < 0.01 ? [...into, ...out] : joinPaths(into, out, T.corner, most(e.len), most(f.len));
      this.remove(e);
      this.remove(f);
      this.link(a, b, path, e.street);
      this.nodes.splice(this.nodes.indexOf(n), 1);
    }
  }

  /** Whole streets: edges that run straight on into each other, as one path each, with where others meet it (m along). */
  streets(): { path: Path; len: number; meets: number[]; ends: [Node, Node] }[] {
    const done = new Set<Edge>();
    const onward = (e: Edge, n: Node): Edge | null => {
      if (n.edges.length < 2) return null;
      const h = pathStart(outOf(e, n)).h + Math.PI;
      let best: Edge | null = null;
      let least = 0.1;
      for (const o of n.edges) {
        if (o === e || done.has(o)) continue;
        const d = Math.abs(turnOf(pathStart(outOf(o, n)).h - h));
        if (d < least) [best, least] = [o, d];
      }
      return best;
    };
    const out: { path: Path; len: number; meets: number[]; ends: [Node, Node] }[] = [];
    for (const first of this.edges) {
      if (done.has(first)) continue;
      done.add(first);
      const run: { e: Edge; from: Node }[] = [{ e: first, from: first.a }];
      for (const back of [false, true])
        for (;;) {
          const tip = back ? run[0]! : run[run.length - 1]!;
          const n = back ? tip.from : other(tip.e, tip.from);
          const o = onward(tip.e, n);
          if (!o) break;
          done.add(o);
          if (back) run.unshift({ e: o, from: other(o, n) });
          else run.push({ e: o, from: n });
        }
      const path = run.flatMap((r) => outOf(r.e, r.from));
      const meets: number[] = [];
      let s = 0;
      for (const r of run.slice(0, -1)) meets.push((s += r.e.len));
      const last = run[run.length - 1]!;
      out.push({ path, len: pathLength(path), meets, ends: [run[0]!.from, other(last.e, last.from)] });
    }
    return out;
  }
}

/** The point of a laid street nearest to here: where another may start. */
export const onto = (l: Laid, p: Point): Point & { s: number; h: number } => {
  const n = nearestOnPath(l.path, p.x, p.z);
  return { x: n.x, z: n.z, s: n.s, h: n.h };
};
