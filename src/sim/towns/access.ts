/**
 * Ways on, off and across a generated town's highways (Spec 24, Roads: Access, Interchanges): the ramps where freeways meet and where main roads
 * have an exit, which main roads can cross, and the land all of it needs. Part of the plan: before any street is laid.
 */
import { FREEWAYS as F, TILE } from "../../config/towns";
import { awayFrom, biarc, crossPaths, cutPath, nearestOnPath, pathAt, pathBox, pathEnd, pathLength, pathStart, reversePath, seen, throughPoints, turnOf } from "../../core/terrain/paths";
import type { Along, Path, Piece, Seen } from "../../core/terrain/paths";
import type { Point } from "../../core/terrain/roads";
import type { RoadClassId } from "../../config/roads";
import type { Highway } from "./highways";

/** One way, in the direction one drives it. `exit`: to or from a main road; `loop`, `slip`: in a cloverleaf; `split`: where a freeway ends at another. */
export interface Ramp {
  kind: "exit" | "loop" | "slip" | "split";
  path: Path;
  /** The exit or junction it belongs to. */
  of: number;
}
/** Where two freeways meet: `cross`, a cloverleaf; `end`, the first ends at the second. s: how far along each (m). */
export interface Junction extends Point {
  kind: "cross" | "end";
  roads: [number, number];
  s: [number, number];
  /** How far along the freeways its ramps reach (m). */
  reach: number;
}
export interface Exit extends Point {
  /** The freeway it is on (its place in the list), and how far along (m). */
  road: number;
  s: number;
  /** The way the other road goes there. */
  h: number;
  town: boolean;
}
/** Where a highway or ramp crosses another road, for the bridges to come (Spec 24, Crossings for Phase 17): the upper one, how it goes, and the angle between them. */
export interface Overpass extends Point {
  over: "freeway" | "ramp";
  under: "freeway" | "ramp" | "road";
  h: number;
  angle: number;
}

/** A piece of a way: which, and the how-manieth of it. */
interface Part extends Seen {
  way: number;
  no: number;
}
/** Paths by the tiles they come near, cut into pieces of 300 m at most. */
class ByTile<T> {
  private readonly lists = new Map<number, Part[]>();
  readonly ways: T[] = [];
  constructor(
    private readonly x0: number,
    private readonly z0: number,
    private readonly n: number,
  ) {}
  /** `pad`: how near a tile it counts (m). */
  add(path: Path, pad: number, about: T): void {
    const way = this.ways.push(about) - 1;
    let no = 0;
    for (const q of path) {
      const parts = Math.max(1, Math.ceil(q.l / 300));
      for (let k = 0; k < parts; k++, no++) {
        const p: Piece = { ...pathAt([q], (k * q.l) / parts), k: q.k, l: q.l / parts };
        const part: Part = { ...seen(p), way, no };
        const b = pathBox([p]);
        const to = (v: number, o: number) => Math.floor((v - o) / TILE);
        for (let j = Math.max(0, to(b.z0 - pad, this.z0)); j <= Math.min(this.n - 1, to(b.z1 + pad, this.z0)); j++)
          for (let i = Math.max(0, to(b.x0 - pad, this.x0)); i <= Math.min(this.n - 1, to(b.x1 + pad, this.x0)); i++) {
            const l = this.lists.get(j * this.n + i);
            if (l) l.push(part);
            else this.lists.set(j * this.n + i, [part]);
          }
      }
    }
  }
  near(i: number, j: number): readonly Part[] {
    return this.lists.get(j * this.n + i) ?? [];
  }
  /** The stretches of each way near a tile, whole. */
  paths(i: number, j: number): { path: Piece[]; about: T }[] {
    const out: { path: Piece[]; about: T }[] = [];
    let [way, no] = [-1, -1];
    for (const q of this.near(i, j)) {
      const last = out[out.length - 1];
      if (last && q.way === way && q.no === no + 1) {
        const e = last.path[last.path.length - 1]!;
        // (Pieces of one arc or straight are one again.)
        if (e.k === q.p.k && Math.abs(turnOf(e.h + e.k * e.l - q.p.h)) < 1e-9) last.path[last.path.length - 1] = { ...e, l: e.l + q.p.l };
        else last.path.push(q.p);
      } else out.push({ path: [q.p], about: this.ways[q.way]! });
      [way, no] = [q.way, q.no];
    }
    return out;
  }
}

/** The land that no street enters. */
export class Cleared {
  private readonly tiles: ByTile<{ half: number; edge: boolean }>;
  constructor(
    private readonly x0: number,
    private readonly z0: number,
    n: number,
  ) {
    this.tiles = new ByTile(x0, z0, n);
  }
  /** Farther than this from it, how far no longer matters (m). */
  static readonly MOST = 90;
  /** `edge`: a street may run along it. */
  add(path: Path, half: number, edge: boolean): void {
    this.tiles.add(path, half + Cleared.MOST, { half, edge });
  }
  /** Whether any of it lies in or near a tile. */
  near(i: number, j: number): boolean {
    return this.tiles.near(i, j).length > 0;
  }
  /** The strips near a tile that streets may run along. */
  strips(i: number, j: number): { path: Path; half: number }[] {
    return this.tiles.paths(i, j).flatMap((o) => (o.about.edge ? [{ path: o.path, half: o.about.half }] : []));
  }
  /** How far a point is from it (m, negative inside; no more than MOST). */
  at(x: number, z: number): number {
    const l = this.tiles.near(Math.floor((x - this.x0) / TILE), Math.floor((z - this.z0) / TILE));
    let d: number = Cleared.MOST;
    for (let k = 0; k < l.length; k++) {
      const { half } = this.tiles.ways[l[k]!.way]!;
      d = Math.min(d, awayFrom(l[k]!, x, z, d + half) - half);
    }
    return d;
  }
}

/** Roads this near to a tile count for what is paved in it (m). */
const PAVED = 40;
const unit = (a: Point, b: Point): Point => {
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
};
const way = (h: number): Point => ({ x: Math.cos(h), z: Math.sin(h) });
const headOf = (v: Point): number => Math.atan2(v.z, v.x);
/** `off` m to the right of the way one goes. */
const right = (p: Along, off: number): Along => ({ x: p.x - off * Math.sin(p.h), z: p.z + off * Math.cos(p.h), h: p.h });
const turned = (p: Along): Along => ({ ...p, h: p.h + Math.PI });

/** Everything about a town's highways that main roads and streets have to know. */
export class Access {
  readonly ramps: Ramp[] = [];
  readonly junctions: Junction[] = [];
  readonly exits: Exit[] = [];
  readonly overpasses: Overpass[] = [];
  readonly cleared: Cleared;
  private readonly paved: ByTile<RoadClassId>;
  /** The part of each highway that is built as such (m along): a freeway that ends at another goes over into ramps before it. */
  readonly built: [number, number][];
  private readonly lens: number[];

  constructor(
    readonly highways: readonly Highway[],
    x0: number,
    z0: number,
    /** Tiles to a side. */
    n: number,
    /** Whether a highway lies on the grid of main roads so far along it, and shares their land. */
    onGrid: (highway: number, s: number) => boolean,
  ) {
    this.cleared = new Cleared(x0, z0, n);
    this.lens = highways.map((h) => pathLength(h.path));
    this.built = this.lens.map((l) => [0, l]);
    this.paved = new ByTile(x0, z0, n);
    this.meet();
    for (const [k, h] of highways.entries()) {
      this.paved.add(cutPath(h.path, ...this.built[k]!), PAVED, h.kind);
      if (h.kind !== "highway") {
        this.cleared.add(h.path, h.kind === "freeway" ? F.land : F.landDivided, true);
        continue;
      }
      // Only where it has left its mile road.
      const L = this.lens[k]!;
      let from = -1;
      for (let s = 0; s < L + 50; s += 50) {
        const off = s < L && !onGrid(k, s + 25);
        if (off && from < 0) from = s;
        if (!off && from >= 0) {
          this.cleared.add(cutPath(h.path, from, Math.min(s, L)), F.landHighway, true);
          from = -1;
        }
      }
    }
  }
  /** What is paved for highways and ramps in a tile and close round it. */
  paving(i: number, j: number): { path: Path; cls: RoadClassId }[] {
    return this.paved.paths(i, j).map((o) => ({ path: o.path, cls: o.about }));
  }

  /** A place on a highway, `off` m to its right, looking the way it goes (`way` 1) or back. */
  at(k: number, s: number, dir: 1 | -1, off: number): Along {
    const h = this.highways[k]!;
    const L = this.lens[k]!;
    const p = pathAt(h.path, h.loop ? ((s % L) + L) % L : s);
    return right(dir > 0 ? p : turned(p), off);
  }

  private meet(): void {
    const free = this.highways.flatMap((h, k) => (h.kind === "freeway" ? [k] : []));
    const found: Omit<Junction, "reach">[] = [];
    for (const a of free)
      for (const b of free) {
        const [p, q] = [this.highways[a]!, this.highways[b]!];
        if (a === b) continue;
        if (!p.loop)
          for (const [e, s] of [[pathStart(p.path), 0], [pathEnd(p.path), this.lens[a]!]] as const) {
            const o = nearestOnPath(q.path, e.x, e.z);
            if (o.d < 5) found.push({ x: o.x, z: o.z, kind: "end", roads: [a, b], s: [s, o.s] });
          }
        if (a < b)
          for (const c of crossPaths(p.path, q.path)) {
            const ends = (k: number, s: number) => !this.highways[k]!.loop && (s < 60 || s > this.lens[k]! - 60);
            if (!ends(a, c.s) && !ends(b, c.t)) found.push({ x: c.x, z: c.z, kind: "cross", roads: [a, b], s: [c.s, c.t] });
          }
      }
    // (As far along each as leaves room for the next.)
    const gap = (j: (typeof found)[number]) => {
      let g = Infinity;
      for (const o of found)
        for (const e of [0, 1] as const)
          for (const f of [0, 1] as const) {
            if (o.roads[f] !== j.roads[e]) continue;
            const v = Math.abs(o.s[f] - j.s[e]);
            const d = this.highways[j.roads[e]]!.loop ? Math.min(v, this.lens[j.roads[e]]! - v) : v;
            if (d > 1) g = Math.min(g, d);
          }
      return g;
    };
    for (const j of found) {
      const J: Junction = { ...j, reach: Math.min(F.junction, 0.44 * gap(j)) };
      this.junctions.push(J);
      if (j.kind === "cross") this.cloverleaf(J, this.junctions.length - 1);
      else this.split(J, this.junctions.length - 1);
    }
  }

  private ramp(kind: Ramp["kind"], path: Path, of: number, from: Point | null): void {
    this.ramps.push({ kind, path, of });
    this.cleared.add(path, kind === "exit" ? F.landRamp : F.landJunction, kind !== "loop");
    this.paved.add(path, PAVED, "ramp");
    // (And what lies between it and the middle of the junction.)
    if (from) for (let s = 0, L = pathLength(path); s <= L; s += 70) this.cleared.add([{ ...from, h: headOf(unit(from, pathAt(path, s))), k: 0, l: Math.hypot(pathAt(path, s).x - from.x, pathAt(path, s).z - from.z) }], F.landJunction, false);
  }

  /** Two that cross: in each quarter a loop for the left turn and, outside it, a slip road for the right one. */
  private cloverleaf(j: Junction, of: number): void {
    const [a, b] = j.roads;
    const [ha, hb] = [this.at(a, j.s[0], 1, 0).h, this.at(b, j.s[1], 1, 0).h];
    this.overpasses.push({ x: j.x, z: j.z, over: "freeway", under: "freeway", h: ha, angle: Math.abs(turnOf(ha - hb)) });
    for (const da of [1, -1] as const)
      for (const db of [1, -1] as const) {
        // The quarter between two arms, u and, to its right, w: each a freeway and which way along it.
        const left = Math.sin(turnOf(hb + (db < 0 ? Math.PI : 0) - ha - (da < 0 ? Math.PI : 0))) > 0;
        const [u, w] = left ? [{ k: a, s: j.s[0], d: da }, { k: b, s: j.s[1], d: db }] : [{ k: b, s: j.s[1], d: db }, { k: a, s: j.s[0], d: da }];
        const arm = (o: typeof u, l: number, off: number, out: boolean) => {
          const p = this.at(o.k, o.s + o.d * l, o.d, 0);
          return right(out ? p : turned(p), off);
        };
        let [far, R]: [number, number] = [110, F.loop];
        let [e, f, half] = [way(0), way(0), 1];
        for (let k = 0; k < 6; k++) {
          [e, f] = [unit(j, arm(u, far, 0, true)), unit(j, arm(w, far, 0, true))];
          half = Math.acos(Math.max(-1, Math.min(1, e.x * f.x + e.z * f.z))) / 2;
          R = Math.min(F.loop, (0.62 * j.reach - 28 - F.lane / Math.sin(half)) / (1 + 1 / Math.sin(half)));
          far = (R + F.lane) / Math.tan(half);
        }
        // The loop: past the crossing, right round, and out along the other one toward it.
        const from: Along = { ...right({ x: j.x + e.x * far, z: j.z + e.z * far, h: headOf(e) }, F.lane) };
        const round: Piece = { ...from, k: 1 / R, l: (Math.PI + 2 * half) * R };
        const to = pathAt([round], round.l);
        // (Its lane begins on the bridge where the loop itself starts close to the crossing.)
        const near = far - 75;
        this.ramp("loop", [...biarc(arm(u, near, F.outer, true), from), round, ...biarc(to, arm(w, near, F.outer, false))], of, null);
        // The slip road, round the outside of it.
        const bl = Math.hypot(e.x + f.x, e.z + f.z);
        const m = { x: (e.x + f.x) / bl, z: (e.z + f.z) / bl };
        const D = (R + F.lane) / Math.sin(half) + R + 24;
        const mid: Along = { x: j.x + m.x * D, z: j.z + m.z * D, h: headOf(m) - Math.PI / 2 };
        this.ramp("slip", [...biarc(arm(w, j.reach, F.outer, false), mid), ...biarc(mid, arm(u, j.reach, F.outer, true))], of, j);
      }
    this.cleared.add([{ x: j.x, z: j.z, h: 0, k: 0, l: 0 }], F.landCross, false);
  }

  /** One that ends at another: two right turns on the near side; two left turns that cross each other and swing over the other freeway. */
  private split(j: Junction, of: number): void {
    const [a, b] = j.roads;
    const back = j.s[0] < 1 ? 1 : -1;
    const t = j.reach;
    /** On the one that ends, l m before its end, going there. */
    const stem = (l: number) => this.at(a, j.s[0] + back * l, back > 0 ? -1 : 1, 0);
    const [B1, B2, C] = [stem(t), stem(0.7 * t), stem(0.3 * t)];
    const on = way(C.h);
    this.built[a] = back > 0 ? [j.s[0] + 0.7 * t, this.built[a]![1]] : [this.built[a]![0], j.s[0] - 0.7 * t];
    /** From heading p, part of the way to heading q. */
    const toward = (p: number, q: number, f: number) => p + turnOf(q - p) * f;
    const over: Path[] = [];
    for (const d of [1, -1] as const) {
      const arm = (l: number) => this.at(b, j.s[1] + d * l, d, 0);
      // Whether this arm lies to the right of the one that ends: then one drives off that way, else in from there.
      const w = way(arm(0.39 * t).h);
      const r = on.x * w.z - on.z * w.x > 0;
      const g = r ? 1 : -1;
      const Z = arm(t);
      const nearSide = [...biarc(right(B1, g * F.outer), right(Z, g * F.outer))];
      this.ramp("split", r ? nearSide : reversePath(nearSide), of, j);
      const dc = toward(C.h, headOf(w), 0.34);
      const Q = arm(0.39 * t);
      const dq = toward(Q.h, C.h, 0.33);
      const far = [...biarc(right(B2, -g * 7), { x: C.x, z: C.z, h: dc }), ...biarc({ x: C.x, z: C.z, h: dc }, { x: Q.x, z: Q.z, h: dq }), ...biarc({ x: Q.x, z: Q.z, h: dq }, right(Z, -g * F.outer))];
      this.ramp("split", r ? reversePath(far) : far, of, j);
      over.push(far);
      this.overpasses.push({ x: Q.x, z: Q.z, over: "ramp", under: "freeway", h: dq, angle: Math.abs(turnOf(dq - Q.h)) });
    }
    const x = crossPaths(over[0]!, over[1]!)[0];
    if (x) this.overpasses.push({ x: x.x, z: x.z, over: "ramp", under: "ramp", h: C.h, angle: x.angle });
  }

  /** Whether a straight main road along `line` can cross what is cleared from a to b m along it: only one highway, squarely enough, and no
   *  loop of a junction in the way. The crossing if so. */
  crossing(line: Path, a: number, b: number): { road: number; s: number; at: Point; angle: number } | null {
    const p = [{ ...pathAt(line, a), k: 0, l: b - a }];
    const box = pathBox(p);
    const hits = this.highways.flatMap((h, k) => {
      const q = pathBox(h.path);
      if (q.x0 > box.x1 || q.x1 < box.x0 || q.z0 > box.z1 || q.z1 < box.z0) return [];
      return crossPaths(h.path, p).map((c) => ({ road: k, s: c.s, t: c.t, at: { x: c.x, z: c.z }, angle: c.angle }));
    });
    const c = hits[0];
    if (hits.length !== 1 || !c || c.angle < F.least) return null;
    for (const r of this.ramps) {
      const m = r.path[0]!;
      if (Math.abs(m.x - c.at.x) > 1500 || Math.abs(m.z - c.at.z) > 1500) continue;
      if (r.kind === "exit") {
        for (let s = 0, L = pathLength(r.path); s <= L; s += 10) {
          const o = pathAt(r.path, s);
          if (nearestOnPath(p, o.x, o.z).d < F.roadToRamp) return null;
        }
      } else if (r.kind === "loop") {
        for (let s = 0, L = pathLength(r.path); s <= L; s += 15) {
          const o = pathAt(r.path, s);
          if (nearestOnPath(p, o.x, o.z).d < 20) return null;
        }
      } else for (const x of crossPaths(p, r.path)) if (Math.abs(x.s - c.t) * Math.sin(c.angle) > 45) return null;
    }
    return c;
  }

  /** The four ramps of an exit for a road along heading h, from `len` m before to `len` m after it. */
  private four(e: { road: number; s: number; x: number; z: number; h: number }, len: number): Path[] {
    const out: Path[] = [];
    for (const d of [1, -1] as const) {
      // On the right of either direction: off before the road, on again after it.
      const here = this.at(e.road, e.s, d, 0);
      const r = way(e.h);
      const sin = -Math.sin(here.h) * r.x + Math.cos(here.h) * r.z;
      const far = (F.land + 4) / sin;
      const Z = { x: e.x + r.x * far, z: e.z + r.z * far };
      // (How far along the freeway that lies: at a slanted road the ramps shift with it.)
      const a = (r.x * Math.cos(here.h) + r.z * Math.sin(here.h)) * far;
      for (const u of [-1, 1] as const) {
        const [P0, P, Q] = [this.at(e.road, e.s + d * (a + u * (len + 30)), d, F.outer), this.at(e.road, e.s + d * (a + u * len), d, F.outer), this.at(e.road, e.s + d * (a + u * 0.3 * len), d, F.land - 12)];
        const path = throughPoints([P0, { ...P, r: 300 }, { ...Q, r: 90 }, Z], 90);
        out.push(u < 0 ? path : reversePath(path));
      }
    }
    return out;
  }

  /** An exit where a main road crosses a freeway, if it has room there: clear of the others and of every road `beside` but its own (`must`: at the end
   *  of a highway, whatever is in the way). `apart`: how far from the next one (m). */
  exit(e: Omit<Exit, "town">, town: boolean, apart: number, clash: (p: Point, d: number) => boolean, must = false): boolean {
    const L = this.lens[e.road]!;
    const loop = this.highways[e.road]!.loop;
    const [lo, hi] = this.built[e.road]!;
    if (!loop && (e.s < lo + 400 || e.s > hi - 400)) return false;
    const gap = (s: number) => (loop ? Math.min(Math.abs(s - e.s), L - Math.abs(s - e.s)) : Math.abs(s - e.s));
    if (this.exits.some((o) => o.road === e.road && gap(o.s) < apart)) return false;
    if (this.junctions.some((j) => j.roads.some((k, q) => k === e.road && gap(j.s[q]!) < apart))) return false;
    for (const len of F.exit) {
      const l = this.four(e, len);
      const last = must && len === F.exit[F.exit.length - 1];
      if (!last && l.some((p) => Array.from({ length: Math.ceil(pathLength(p) / 8) }, (_, k) => pathAt(p, k * 8)).some((q) => clash(q, F.roadToRamp)))) continue;
      this.exits.push({ ...e, town });
      for (const p of l) this.ramp("exit", p, this.exits.length - 1, null);
      return true;
    }
    return false;
  }
  /** How far a point of a freeway is from the nearest exit or junction (m). */
  toNext(road: number, s: number): number {
    const L = this.lens[road]!;
    const loop = this.highways[road]!.loop;
    let d = Infinity;
    for (const o of [...this.exits.filter((e) => e.road === road).map((e) => e.s), ...this.junctions.flatMap((j) => j.roads.flatMap((k, q) => (k === road ? [j.s[q]!] : [])))]) d = Math.min(d, loop ? Math.min(Math.abs(o - s), L - Math.abs(o - s)) : Math.abs(o - s));
    return d;
  }
}
