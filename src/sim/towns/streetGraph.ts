/**
 * A tile's streets as a graph (Spec 24, Slice B): each is cut where another meets it, and both share that point. So an end lies on another
 * street, in a turning circle or on a main road, and nothing else can come of it.
 */
import type { RoadClassId } from "../../config/roads";
import { TOWN_STREETS as T } from "../../config/towns";
import { biarc, boxesMeet, crossPaths, cutPath, joinPaths, nearestOnPath, pathAt, pathBox, pathEnd, pathLength, pathStart, reversePath, turnOf } from "../../core/terrain/paths";
import type { Box, Path } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";

export interface Node extends Point {
  /** It lies on a main road. */
  road: boolean;
  /** A turning circle. */
  circle: boolean;
  /** Where a street was cut off. */
  cut?: boolean;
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
  /** 1: along the edge of the land for homes; 2: only for where there is no other way (land.ts). */
  kind: 0 | 1 | 2;
  /** What road it is, where it isn't a neighborhood's street. */
  cls?: RoadClassId;
}
/** A street as a pattern lays it; `circle`: it may end in a turning circle there. */
export interface Laid {
  path: Path;
  circle?: "start" | "end";
  kind?: Edge["kind"];
  /** It may cross other land: a neighborhood's only way out. */
  over?: boolean;
  /** Whether it was cut off at its start, at its end. */
  cut?: [boolean, boolean];
}

/** A whole street: its path, where others meet it (m along), its two ends, and what road it is where it isn't a neighborhood's. */
export interface Street {
  path: Path;
  len: number;
  meets: number[];
  ends: [Node, Node];
  cls?: RoadClassId;
}

export const other = (e: Edge, n: Node): Node => (e.a === n ? e.b : e.a);
/** An edge's path away from one of its nodes. */
export const outOf = (e: Edge, n: Node): Path => (e.a === n ? e.path : reversePath(e.path));

/** The ways out of a crossing, one for each of its edges; of a loop that comes back to it both. */
export const waysOut = (n: Node): Path[] => n.edges.map((e, k) => (e.a === e.b && n.edges.indexOf(e) !== k ? reversePath(e.path) : outOf(e, n)));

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
        this.link(nodeAt(pathStart(path)), nodeAt(pathEnd(path)), path, i, l.kind);
      }
      if (l.cut?.[0]) nodeAt(pathStart(l.path)).cut = true;
      if (l.cut?.[1]) nodeAt(pathEnd(l.path)).cut = true;
      if (l.circle) nodeAt(l.circle === "end" ? pathEnd(l.path) : pathStart(l.path)).circle = true;
    });
    for (const n of this.nodes) if (n.edges.length !== 1) n.circle = false;
  }

  link(a: Node, b: Node, path: Path, street: number, kind: Edge["kind"] = 0): Edge {
    const e: Edge = { a, b, path, len: pathLength(path), street, kind };
    this.edges.push(e);
    a.edges.push(e);
    b.edges.push(e);
    return e;
  }
  /** A street by itself, from a main road to another or to a turning circle; where another street crosses its way within `reach` m of its end, it runs on to that. */
  apart(path: Path, cls: RoadClassId, onRoad: (p: Point) => boolean, reach = 0): void {
    const [a, b] = [pathStart(path), pathEnd(path)];
    const from: Node = { x: a.x, z: a.z, road: true, circle: false, edges: [] };
    const street = this.edges.reduce((v, e) => Math.max(v, e.street), -1) + 1;
    const on = onRoad(b) || !reach ? null : this.meet({ x: b.x, z: b.z, h: b.h, k: 0, l: reach });
    const to: Node = on ? on.node : { x: b.x, z: b.z, road: onRoad(b), circle: !onRoad(b), edges: [] };
    this.nodes.push(from, ...(on ? [] : [to]));
    this.link(from, to, on ? [...path, { x: b.x, z: b.z, h: b.h, k: 0, l: on.s }] : path, street).cls = cls;
  }
  /** The first street that a straight line meets: where, as a crossing of its own if there is none, and how far along the line. */
  private meet(line: Path[number]): { node: Node; s: number } | null {
    let first: { e: Edge; s: number; t: number } | null = null;
    for (const e of this.edges) for (const c of crossPaths([line], e.path)) if (!first || c.s < first.s) first = { e, s: c.s, t: c.t };
    if (!first) return null;
    const { e, s, t } = first;
    const near = t < 1 ? e.a : e.len - t < 1 ? e.b : null;
    if (near) return { node: near, s };
    const q = pathAt(e.path, t);
    const node: Node = { x: q.x, z: q.z, road: false, circle: false, edges: [] };
    this.nodes.push(node);
    this.remove(e);
    for (const [u, v, c] of [[e.a, node, cutPath(e.path, 0, t)], [node, e.b, cutPath(e.path, t, e.len)]] as const) this.link(u, v, c, e.street, e.kind);
    return { node, s };
  }
  remove(e: Edge): void {
    this.edges.splice(this.edges.indexOf(e), 1);
    for (const n of [e.a, e.b]) n.edges.splice(n.edges.indexOf(e), 1);
    if (e.a === e.b) e.a.cut = true;
  }

  /** The nodes one can reach a main road from. */
  private reached(): Set<Node> {
    const seen = new Set<Node>();
    const next = this.nodes.filter((n) => n.road && n.edges.length);
    for (const n of next) seen.add(n);
    while (next.length) {
      const n = next.pop()!;
      for (const e of n.edges) {
        const o = other(e, n);
        if (seen.has(o)) continue;
        seen.add(o);
        next.push(o);
      }
    }
    return seen;
  }

  /** After cutting: streets of the last kind only where a part has no other way to a main road (the shortest); ends on nothing get a circle where that is
   *  worth having, and go back to the last crossing where it isn't. */
  settle(deep: (p: Point) => number): void {
    const lost = new Set<Node>();
    const spare = this.edges.filter((e) => e.kind === 2);
    for (const e of spare) this.remove(e);
    this.ends(deep);
    const near = new Map<Node, Edge[]>();
    for (const e of spare) for (const n of [e.a, e.b]) near.set(n, [...(near.get(n) ?? []), e]);
    for (let k = 0; k < 6; k++) {
      const seen = this.reached();
      const from = this.nodes.find((n) => n.edges.length && !seen.has(n) && !lost.has(n));
      if (!from) break;
      // The part it belongs to, and the shortest way from it over what was left out.
      const part = new Set([from]);
      for (const n of part) for (const e of n.edges) part.add(other(e, n));
      const dist = new Map<Node, { d: number; by: Edge | null }>([...part].map((n) => [n, { d: 0, by: null }]));
      const open = new Set(part);
      let goal: Node | null = null;
      while (open.size) {
        let n: Node | null = null;
        for (const o of open) if (!n || dist.get(o)!.d < dist.get(n)!.d) n = o;
        open.delete(n!);
        if (!part.has(n!) && (n!.road || seen.has(n!))) {
          goal = n;
          break;
        }
        for (const e of near.get(n!) ?? []) {
          const o = other(e, n!);
          const d = dist.get(n!)!.d + e.len;
          if (d < (dist.get(o)?.d ?? Infinity)) {
            dist.set(o, { d, by: e });
            open.add(o);
          }
        }
      }
      if (!goal) {
        for (const n of part) lost.add(n);
        continue;
      }
      for (let n = goal; !part.has(n); ) {
        const e = dist.get(n)!.by!;
        this.restore(e);
        n = other(e, n);
      }
    }
    this.nodes = this.nodes.filter((n) => n.edges.length);
  }

  /** `deep`: how much room there is round a point for a circle and the homes on it (m, negative: too little). */
  private ends(deep: (p: Point) => number): void {
    for (let again = true; again; ) {
      again = false;
      // (Streets along the edge of the land first: what they joined may then still lead somewhere.)
      for (const kind of [1, 0])
        for (const n of this.nodes) {
          const e = n.edges[0];
          if (n.edges.length !== 1 || n.road || (n.circle && e!.len >= T.stub) || !e || Number(e.kind === 1) !== kind) continue;
          again = true;
          const end = n.cut && !kind ? this.circleAt(e, n, deep) : null;
          if (end === null) {
            this.remove(e);
            continue;
          }
          e.path = e.b === n ? cutPath(e.path, 0, end) : cutPath(e.path, e.len - end, e.len);
          e.len = end;
          const p = e.b === n ? pathEnd(e.path) : pathStart(e.path);
          [n.x, n.z, n.circle] = [p.x, p.z, true];
        }
    }
  }
  /** How long a street that ends on nothing is with a circle at its end; null where that isn't worth having. */
  private circleAt(e: Edge, n: Node, deep: (p: Point) => number): number | null {
    for (let l = e.len; l >= T.endLeast; l -= 4) {
      const p = pathAt(e.path, e.b === n ? l : e.len - l);
      if (deep(p) < 0) continue;
      if (this.nodes.some((o) => o.circle && Math.hypot(o.x - p.x, o.z - p.z) < T.endsApart)) return null;
      // (Nor with its homes on another street's lots.)
      if (this.edges.some((o) => o !== e && nearestOnPath(o.path, p.x, p.z).d < T.endBack)) continue;
      return l;
    }
    return null;
  }

  /** What is wrong at a crossing: streets that leave it side by side, or another that passes close by. The streets concerned. */
  private wrongAt(n: Node, boxes: Map<Edge, Box>): Set<Edge> | null {
    const out = new Set<Edge>();
    const ways = waysOut(n);
    for (let i = 0; i < ways.length; i++)
      for (let j = 0; j < i; j++)
        if (Math.abs(turnOf(pathStart(ways[i]!).h - pathStart(ways[j]!).h)) < T.sharp) {
          out.add(n.edges[i]!);
          out.add(n.edges[j]!);
        }
    // (Where two only run into each other there is nothing to pass by.)
    if (n.edges.length !== 2 || n.road)
      for (const e of this.edges) {
        if (e.a === n || e.b === n) continue;
        let b = boxes.get(e);
        if (!b) boxes.set(e, (b = pathBox(e.path)));
        if (n.x < b.x0 - T.passBy || n.x > b.x1 + T.passBy || n.z < b.z0 - T.passBy || n.z > b.z1 + T.passBy || nearestOnPath(e.path, n.x, n.z).d >= T.passBy) continue;
        out.add(e);
        for (const o of n.edges) out.add(o);
      }
    return out.size ? out : null;
  }

  /** Where cutting left two streets almost along each other, or two crossings close together: whichever street costs least to leave out and settles it goes. */
  mend(): void {
    const boxes = new Map<Edge, Box>();
    const given = new Set<Node>();
    const kept = new Set<Edge>();
    for (let k = 0; k < 40; k++) {
      let [at, wrong]: [Node | null, Set<Edge> | null] = [null, null];
      for (const n of this.nodes) if (!given.has(n) && (wrong = this.wrongAt(n, boxes))) {
        at = n;
        break;
      }
      if (!at || !wrong) {
        // Then streets side by side with no room for homes between them: the one that costs less goes.
        const pair = this.sideBySide(boxes, kept);
        if (!pair) return;
        const [a, b] = pair.map((e) => this.without(e)) as [Edge[], Edge[]];
        const len = (l: Edge[]) => l.reduce((t, o) => t + o.len, 0);
        const less = len(a) < len(b) ? a : b;
        if (len(less) > T.mendMost) {
          kept.add(pair[0]);
          continue;
        }
        for (const e of less) this.remove(e);
        this.nodes = this.nodes.filter((n) => n.edges.length);
        continue;
      }
      let [best, least]: [Edge[] | null, number] = [null, Infinity];
      for (const e of wrong) {
        const gone = this.without(e);
        const cost = gone.reduce((a, o) => a + o.len, 0);
        if (cost >= least) continue;
        for (const o of gone) this.remove(o);
        const left = at.edges.length ? this.wrongAt(at, boxes) : null;
        for (const o of gone) this.restore(o);
        if (!left || left.size < wrong.size) [best, least] = [gone, cost];
      }
      if (!best || least > T.mendMost) {
        given.add(at);
        continue;
      }
      for (const e of best) this.remove(e);
      this.nodes = this.nodes.filter((n) => n.edges.length);
    }
  }
  /** Two streets that run along each other closer than a row of homes needs. */
  private sideBySide(boxes: Map<Edge, Box>, kept: ReadonlySet<Edge>): [Edge, Edge] | null {
    const box = (e: Edge) => {
      let b = boxes.get(e);
      if (!b) boxes.set(e, (b = pathBox(e.path)));
      return b;
    };
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i]!;
      if (kept.has(e) || e.len < 40) continue;
      for (let j = 0; j < this.edges.length; j++) {
        const o = this.edges[j]!;
        if (i === j || o.len < e.len || !boxesMeet(box(e), box(o), T.beside)) continue;
        let run = 0;
        for (let s = 6; s < e.len; s += 12) {
          const p = pathAt(e.path, s);
          const n = nearestOnPath(o.path, p.x, p.z);
          run = n.d < T.beside && n.s > 0.1 && n.s < o.len - 0.1 && Math.abs(Math.sin(n.h - p.h)) < 0.3 ? run + 1 : 0;
          if (run === 4) return [e, o];
        }
      }
    }
    return null;
  }
  private restore(e: Edge): void {
    this.edges.push(e);
    e.a.edges.push(e);
    e.b.edges.push(e);
  }
  /** Everything that goes with a street if it isn't there: what then ends on nothing, and what no longer has a way to a main road. */
  private without(e: Edge): Edge[] {
    const gone = [e];
    const cut = e.a.cut;
    this.remove(e);
    for (let k = 0; k < gone.length; k++)
      for (const n of [gone[k]!.a, gone[k]!.b])
        if (n.edges.length === 1 && !n.road && !n.circle) {
          const o = n.edges[0]!;
          this.remove(o);
          gone.push(o);
        }
    const seen = this.reached();
    for (const o of [...this.edges]) if (!seen.has(o.a)) {
      this.remove(o);
      gone.push(o);
    }
    for (const o of gone) this.restore(o);
    e.a.cut = cut;
    return gone;
  }

  /** Blocks with no room for a circle of `least` m radius lose their longest street that nothing else needs. `box`: the tile. */
  widen(least: number, box: { x: number; z: number; size: number }, deep: (p: Point) => number): void {
    for (let k = 0; k < 12; k++) {
      const seen = this.reached();
      const slim = facesOf(this, box).filter((f) => !roomIn(f.outline, least));
      let done = true;
      for (const f of slim) {
        for (const e of [...f.edges].sort((a, b) => b.len - a.len)) {
          // (A loop goes whole: what led to it then ends there, or in a circle.)
          if (e.a !== e.b && ![e.a, e.b].every((n) => n.edges.length > 2 || (n.road && n.edges.length === 1))) continue;
          this.remove(e);
          const now = this.reached();
          if ([...seen].every((n) => now.has(n) || !n.edges.length)) {
            done = false;
            break;
          }
          this.restore(e);
        }
        if (!done) break;
      }
      if (done) return;
      this.ends(deep);
      this.nodes = this.nodes.filter((n) => n.edges.length);
      this.smooth();
    }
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
    const seen = this.reached();
    for (const e of [...this.edges]) if (!seen.has(e.a)) this.remove(e);
    this.nodes = this.nodes.filter((n) => n.edges.length);
  }

  /** Where only two streets meet they become one, on a curve. */
  smooth(): void {
    // (As much of each as leaves room for the corner at its other end.)
    const most = (len: number) => Math.max(0.45 * len, Math.min(0.75 * len, len - 16));
    const bendAt = (n: Node): number => Math.abs(turnOf(pathStart(outOf(n.edges[0]!, n)).h - pathStart(outOf(n.edges[1]!, n)).h - Math.PI));
    const two = this.nodes.filter((n) => n.edges.length === 2 && !n.road && n.edges[0] !== n.edges[1]);
    // (Where they run nearly straight on first: a corner then has all of the street's length to round it with.)
    for (const n of [...two.filter((o) => bendAt(o) < 0.3), ...two.filter((o) => bendAt(o) >= 0.3)]) {
      const [e, f] = n.edges as [Edge, Edge];
      if (e === f) continue;
      const [a, b] = [other(e, n), other(f, n)];
      const into = reversePath(outOf(e, n));
      const out = outOf(f, n);
      const bend = bendAt(n);
      const path = bend < 0.01 ? [...into, ...out] : joinPaths(into, out, T.corner, most(e.len), most(f.len));
      this.remove(e);
      this.remove(f);
      this.link(a, b, path, e.street, Math.min(e.kind, f.kind) as Edge["kind"]);
      this.nodes.splice(this.nodes.indexOf(n), 1);
    }
  }

  /** A street that turns back along itself with no room for homes between turns round before that. */
  trim(deep: (p: Point) => number): boolean {
    let changed = false;
    for (const e of [...this.edges]) {
      if (e.len < 100 || !this.edges.includes(e)) continue;
      const pts = Array.from({ length: Math.floor(e.len / 8) + 1 }, (_, k) => ({ ...pathAt(e.path, 8 * k), s: 8 * k }));
      let tongue: [number, number] | null = null;
      for (let a = 0; a < pts.length && !tongue; a++)
        for (let b = pts.length - 1; b > a + 7; b--) {
          const [p, q] = [pts[a]!, pts[b]!];
          if (Math.hypot(p.x - q.x, p.z - q.z) > T.tongue || Math.cos(p.h - q.h) > -0.85) continue;
          tongue = [p.s, q.s];
          break;
        }
      // (Or a loop with no room for homes inside.)
      const small = e.a === e.b && e.len < T.loopLeast;
      if (!tongue && !small) continue;
      let [best, least]: [Path | null, number] = [null, 1 / T.bendLeast];
      for (let m = 0; m <= 72; m += 8)
        for (let n = 0; n <= 72; n += 8) {
          const [s, t] = [(tongue?.[0] ?? 0) - m, (tongue?.[1] ?? 0) + n];
          if (small || s < 0 || t > e.len) continue;
          const arc = biarc(pathAt(e.path, s), pathAt(e.path, t));
          // (The widest turn, and of two as wide the one nearer to the end.)
          const k = Math.max(...arc.map((o) => Math.abs(o.k)), 1 / T.corner) + (m + n) * 2e-5;
          if (pathLength(arc) < 220 && k < least) [best, least] = [[...cutPath(e.path, 0, s), ...arc, ...cutPath(e.path, t, e.len)], k];
        }
      const thin = small || (best ? pathLength(best) < 110 : tongue![0] + e.len - tongue![1] < 130);
      if (!thin && (!best || pathLength(best) > e.len - 10)) continue;
      changed = true;
      if (thin) {
        // (All of it is that thin: one street up to a circle instead of a loop; without room for that none.)
        const [a, half] = [e.a, cutPath(e.path, 0, e.len / 2)];
        this.remove(e);
        const n: Node = { ...pathEnd(half), road: false, circle: false, cut: true, edges: [] };
        this.nodes.push(n);
        this.link(a, n, half, e.street);
        this.ends(deep);
        this.nodes = this.nodes.filter((o) => o.edges.length);
        continue;
      }
      e.path = best!;
      e.len = pathLength(e.path);
    }
    if (changed) this.smooth();
    return changed;
  }

  /** Where three streets meet and one leaves another almost along it: two of them run on into each other, and the third meets them squarely. Whether anything changed. */
  square(): boolean {
    let changed = false;
    for (const n of [...this.nodes]) {
      if (n.road || n.edges.length !== 3) continue;
      const ways = waysOut(n);
      const off = (i: number, j: number) => Math.abs(turnOf(pathStart(ways[i]!).h - pathStart(ways[j]!).h));
      if (Math.min(off(0, 1), off(0, 2), off(1, 2)) >= T.sharp) continue;
      let [best, least]: [{ from: number; x: number; y: number; on: Path; arc: Path; s: number; u: number } | null, number] = [null, Infinity];
      for (const [from, x, y] of [[0, 1, 2], [1, 0, 2], [2, 0, 1]] as const) {
        const bend = Math.PI - off(x, y);
        if (bend > 1.9) continue;
        const [e, X, Y] = [n.edges[from]!, n.edges[x]!, n.edges[y]!];
        // (Of a loop only so much from either end as leaves its middle alone.)
        const most = (o: Edge) => (n.edges.filter((q) => q === o).length > 1 ? 0.3 : 0.8) * o.len;
        const [lx, ly, le] = [Math.min(150, most(X)), Math.min(150, most(Y)), Math.min(150, most(e))];
        const on = joinPaths(reversePath(cutPath(ways[x]!, 0, lx)), cutPath(ways[y]!, 0, ly), T.corner, 0.7 * lx, 0.7 * ly);
        const L = pathLength(on);
        const un = nearestOnPath(on, n.x, n.z).s;
        for (let s = 12; s <= le; s += 6) {
          const p = pathAt(ways[from]!, s);
          for (let u = 6; u <= L - 6; u += 6) {
            const cost = s + Math.abs(u - un) + 25 * bend;
            if (cost >= least) continue;
            const q = pathAt(on, u);
            const side = Math.sin(Math.atan2(p.z - q.z, p.x - q.x) - q.h) > 0 ? 1 : -1;
            const arc = biarc({ ...p, h: p.h + Math.PI }, { x: q.x, z: q.z, h: q.h - (side * Math.PI) / 2 });
            if (arc.some((o) => Math.abs(o.k) > 1 / 20) || pathLength(arc) > 1.3 * Math.hypot(p.x - q.x, p.z - q.z)) continue;
            [best, least] = [{ from, x, y, on, arc, s, u }, cost];
          }
        }
      }
      if (!best) continue;
      const { from, x, y, on, arc, s, u } = best;
      const [e, X, Y] = [n.edges[from]!, n.edges[x]!, n.edges[y]!];
      const q = pathAt(on, u);
      const m: Node = { x: q.x, z: q.z, road: false, circle: false, edges: [] };
      const [one, two] = [reversePath(cutPath(on, 0, u)), cutPath(on, u, pathLength(on))];
      const three = reversePath(arc);
      const lens = [0, 0, 0];
      lens[from] = s;
      lens[x] = Math.min(150, (X === Y || X === e ? 0.3 : 0.8) * X.len);
      lens[y] = Math.min(150, (X === Y || Y === e ? 0.3 : 0.8) * Y.len);
      const heads = [three, one, two];
      const which = [from, x, y];
      this.nodes.push(m);
      const done = new Set<Edge>();
      for (const k of [0, 1, 2]) {
        const w = which[k]!;
        const o = n.edges[w]!;
        if (done.has(o)) continue;
        done.add(o);
        const l = [0, 1, 2].find((v) => v !== k && n.edges[which[v]!] === o);
        // (A loop: out by one of them and back by the other.)
        if (l !== undefined) this.link(m, m, [...heads[k]!, ...cutPath(ways[w]!, lens[w]!, o.len - lens[which[l]!]!), ...reversePath(heads[l]!)], o.street, o.kind);
        else this.link(m, other(o, n), [...heads[k]!, ...cutPath(ways[w]!, lens[w]!, o.len)], o.street, o.kind);
      }
      for (const o of done) this.remove(o);
      this.nodes.splice(this.nodes.indexOf(n), 1);
      changed = true;
    }
    if (changed) this.smooth();
    return changed;
  }

  /** Bends too tight for a car become as wide as the street beside them allows. */
  ease(): void {
    for (const e of this.edges)
      for (let guard = 0; guard < 6; guard++) {
        let [s, at] = [0, -1];
        for (const p of e.path) {
          if (Math.abs(p.k) > 1 / T.bendLeast && p.l > 0.3) {
            at = s + p.l / 2;
            break;
          }
          s += p.l;
        }
        if (at < 0) break;
        let done = false;
        for (let d = 12; d <= 72 && !done; d += 6) {
          const [a, b] = [Math.max(0, at - d), Math.min(e.len, at + d)];
          if (b - a < 1.6 * d) break;
          const arc = biarc(pathAt(e.path, a), pathAt(e.path, b));
          if (arc.some((p) => Math.abs(p.k) > 1 / T.bendLeast)) continue;
          e.path = [...cutPath(e.path, 0, a), ...arc, ...cutPath(e.path, b, e.len)];
          e.len = pathLength(e.path);
          done = true;
        }
        if (!done && !this.straighten(e, at)) break;
      }
  }
  /** A tight bend a few steps from where the street meets others: it leaves them in one wide curve instead, if that is still apart from each of them. */
  private straighten(e: Edge, at: number): boolean {
    const last = at > e.len / 2;
    const n = last ? e.b : e.a;
    const [path, from] = last ? [reversePath(e.path), e.len - at] : [e.path, at];
    if (from > 26 || n.road || n.edges.length < 3) return false;
    const p = pathStart(path);
    const others = waysOut(n).map((o) => pathStart(o).h).filter((h) => Math.abs(turnOf(h - p.h)) > 1e-6);
    for (let d = 12; d <= 60 && from + d < 0.6 * e.len; d += 6) {
      const q = pathAt(path, from + d);
      const h = 2 * Math.atan2(q.z - p.z, q.x - p.x) - q.h;
      if (others.some((o) => Math.abs(turnOf(o - h)) < T.sharp)) continue;
      const arc = biarc({ ...p, h }, q);
      if (arc.some((o) => Math.abs(o.k) > 1 / T.bendLeast)) continue;
      const now = [...arc, ...cutPath(path, from + d, e.len)];
      e.path = last ? reversePath(now) : now;
      e.len = pathLength(e.path);
      return true;
    }
    return false;
  }

  /** Whole streets: edges that run straight on into each other, as one path each, with where others meet it (m along). */
  streets(): Street[] {
    const done = new Set<Edge>();
    const onward = (e: Edge, n: Node): Edge | null => {
      if (n.edges.length < 2) return null;
      const h = pathStart(outOf(e, n)).h + Math.PI;
      let best: Edge | null = null;
      let least = 0.1;
      for (const o of n.edges) {
        if (o === e || done.has(o) || o.cls !== e.cls) continue;
        const d = Math.abs(turnOf(pathStart(outOf(o, n)).h - h));
        if (d < least) [best, least] = [o, d];
      }
      return best;
    };
    const out: Street[] = [];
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
      out.push({ path, len: pathLength(path), meets, ends: [run[0]!.from, other(last.e, last.from)], ...(first.cls && { cls: first.cls }) });
    }
    return out;
  }
}

/** The point of a laid street nearest to here: where another may start. */
export const onto = (l: Laid, p: Point): Point & { s: number; h: number } => {
  const n = nearestOnPath(l.path, p.x, p.z);
  return { x: n.x, z: n.z, s: n.s, h: n.h };
};

/** A block: the streets round it, and its outline through their middles. */
export interface Face {
  edges: Edge[];
  outline: Point[];
}

/** The blocks between a tile's streets and its sides. */
export function facesOf(g: StreetGraph, box: { x: number; z: number; size: number }): Face[] {
  interface Half {
    from: Node;
    to: Node;
    h: number;
    edge: Edge | null;
    pts: Point[];
    twin: Half;
    done: boolean;
  }
  const at = new Map<Node, Half[]>();
  const add = (a: Node, b: Node, pts: Point[], ha: number, hb: number, edge: Edge | null) => {
    const p = { from: a, to: b, h: ha, edge, pts, done: false } as unknown as Half;
    const q = { from: b, to: a, h: hb, edge, pts: [...pts].reverse(), done: false } as unknown as Half;
    [p.twin, q.twin] = [q, p];
    for (const o of [p, q]) {
      const l = at.get(o.from);
      if (l) l.push(o);
      else at.set(o.from, [o]);
    }
  };
  for (const e of g.edges) {
    const pts: Point[] = [];
    for (const p of e.path) {
      const n = p.k ? Math.max(1, Math.ceil(Math.abs(p.k * p.l) / 0.25)) : 1;
      for (let k = 0; k < n; k++) pts.push(pathAt([p], (k * p.l) / n));
    }
    pts.push(pathEnd(e.path));
    add(e.a, e.b, pts, pathStart(e.path).h, pathEnd(e.path).h + Math.PI, e);
  }
  // The tile's sides, from corner to corner by way of where streets come out.
  const { x, z, size } = box;
  const corner = (a: number, b: number): Node => ({ x: x + a * size, z: z + b * size, road: true, circle: false, edges: [] });
  const c = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
  c.forEach((a, k) => {
    const b = c[(k + 1) % 4]!;
    const h = (k * Math.PI) / 2;
    const s = (n: Point) => (n.x - a.x) * Math.cos(h) + (n.z - a.z) * Math.sin(h);
    const on = [a, ...g.nodes.filter((n) => n.road && Math.abs(-(n.x - a.x) * Math.sin(h) + (n.z - a.z) * Math.cos(h)) < 0.06).sort((p, q) => s(p) - s(q)), b];
    for (let e = 1; e < on.length; e++) add(on[e - 1]!, on[e]!, [on[e - 1]!, on[e]!], h, h + Math.PI, null);
  });
  const turn = (h: number) => ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  for (const l of at.values()) l.sort((a, b) => turn(a.h) - turn(b.h));
  const out: Face[] = [];
  for (const l of at.values())
    for (const first of l) {
      if (first.done) continue;
      const edges = new Set<Edge>();
      const outline: Point[] = [];
      for (let o = first; !o.done; ) {
        o.done = true;
        if (o.edge) edges.add(o.edge);
        outline.push(...o.pts.slice(0, -1));
        const next = at.get(o.to)!;
        o = next[(next.indexOf(o.twin) + 1) % next.length]!;
      }
      let area = 0;
      outline.forEach((p, k) => (area += p.x * outline[(k + 1) % outline.length]!.z - outline[(k + 1) % outline.length]!.x * p.z));
      // (Going round the other way: what lies outside all of them.)
      if (area < 0) out.push({ edges: [...edges], outline });
    }
  return out;
}

/** Whether a circle of radius r fits into an outline. */
export function roomIn(l: readonly Point[], r: number): boolean {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of l) [x0, x1, z0, z1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(z0, p.z), Math.max(z1, p.z)];
  if (x1 - x0 < 2 * r || z1 - z0 < 2 * r) return false;
  const fits = (x: number, z: number): boolean => {
    let inside = false;
    for (let k = 0, j = l.length - 1; k < l.length; j = k++) {
      const [a, b] = [l[j]!, l[k]!];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(a.x + t * dx - x, a.z + t * dz - z) < r) return false;
      if (a.z > z !== b.z > z && x < a.x + ((z - a.z) / dz) * dx) inside = !inside;
    }
    return inside;
  };
  const step = r / 3;
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const [nx, nz] = [Math.floor((x1 - x0) / 2 / step), Math.floor((z1 - z0) / 2 / step)];
  // (From the middle outward.)
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) if (fits(cx + a * i * step, cz + b * j * step)) return true;
  return false;
}
