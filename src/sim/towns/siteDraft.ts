/**
 * What sites are made with (Spec 24, Slice D): a piece of land on paper, with X along its front and Z back from it, and the parts every layout uses:
 * rows of stalls with their islands, closed lane ends, walks, buildings, trees. Turned to its road, and mirrored, only at the end.
 */
import { ENTRY } from "../../config/blockTypes";
import type { BuildingKind } from "../../config/blockTypes";
import { PARKING, STREETS } from "../../config/terrain";
import { LOTS } from "../../config/towns";
import { bayCenter, blockToWorld, buildingSpecs, entryPlace, footprint, worldToBlock } from "../../core/blocks/layout";
import type { BlockSpec } from "../../core/blocks/types";
import type { HouseSpec } from "../../core/damage/types";
import { faceLength, faceTangent, LOCAL_NORMALS } from "../../core/damage/layout";
import type { DriveLine, Pad, PadKind } from "../../core/terrain/roads";
import { pickClass } from "../city";
import type { Draws } from "./draws";

export type SiteKind = "store" | "shops" | "main" | "court" | "shed" | "yard" | "church" | "school" | "fire" | "hall" | "park" | "farm";

/** A barn, a machine shed or a steel bin on a farmstead: only drawn, until Slice E makes it a building that can be damaged. Its ridge runs along its own X (`width`); a bin is as wide as
 *  deep. `wall`: to the eaves, `rise`: from there to the ridge or the tip; `door`: in its front (3) or its end toward +X (0). */
export interface Shed {
  kind: "barn" | "machine" | "bin";
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  wall: number;
  rise: number;
  color: number;
  roof: number;
  door?: { face: 0 | 3; width: number; height: number };
}

/** A strip of a lot; stalls with who parks there: how many of them are taken at the building's end of the lot and at the far one, and whether by
 *  trailers. */
export interface LotPad extends Pad {
  readonly taken?: readonly [near: number, far: number];
  readonly trailers?: true;
  /** For people on foot: no car drives there. */
  readonly walk?: true;
  /** School buses stand along it, one behind the other. */
  readonly buses?: true;
  /** The share of such places by a mobile home with a car on it, its nose along the strip. */
  readonly car?: number;
}

/** A stretch of the road's curb with cars along it: where it begins, the way they point, how long it is. */
export interface CurbRow {
  x: number;
  z: number;
  dx: number;
  dz: number;
  length: number;
}

export interface Site {
  kind: SiteKind;
  /** The middle of its front line, its turn (as a building's: its front looks along −Z at 0), its size along and back from the front (m). */
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  blocks: BlockSpec[];
  pads: LotPad[];
  /** Ways in, from the lot's edge toward the road. */
  ways: DriveLine[];
  /** Where trees stand on its lawns: never in a lot. */
  trees: { x: number; z: number }[];
  /** Where cars stand at the road's own curb. */
  curbside?: CurbRow[];
  /** A farmstead's house and what else stands there. */
  house?: HouseSpec;
  sheds?: Shed[];
  /** Homes in it, and the stalls it needs by the table in Spec 24. */
  homes: number;
  needs: number;
}

/** Where a site goes: the middle of its front line, its turn, its first building's id. */
export interface Place {
  x: number;
  z: number;
  yaw: number;
  id: number;
}

export const { width: STALL, length: DEEP, aisle: AISLE } = PARKING;
/** Two rows and the aisle between them. */
export const MODULE = 2 * DEEP + AISLE;
const EPS = 1e-9;
/** Which way a building's front looks: toward the road, away from it, along the road to smaller or to larger X. */
export const FACE = { road: 0, back: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 } as const;

/** A site on paper: its front line lies along X at Z = 0, its land behind it. */
export class Draft {
  readonly blocks: BlockSpec[] = [];
  readonly pads: LotPad[] = [];
  readonly ways: DriveLine[] = [];
  readonly trees: { x: number; z: number }[] = [];
  readonly curbside: CurbRow[] = [];
  /** Stalls so far, trailers' places not among them. */
  stalls = 0;
  /** Stalls in a row before an island. */
  constructor(
    private readonly r: Draws,
    readonly w: number,
    readonly d: number,
    private readonly run: number = Math.round(r.in(...LOTS.run)),
  ) {}

  /** How many stalls this lays out, on scrap paper: this site's own rows, and nothing kept. */
  count(lay: (s: Draft) => void): number {
    const s = new Draft(this.r, this.w, this.d, this.run);
    lay(s);
    return s.stalls;
  }

  /** A strip over this rectangle. */
  fill(kind: PadKind, x0: number, z0: number, x1: number, z1: number, more: Pick<LotPad, "walk" | "buses" | "car"> = {}): void {
    if (x1 - x0 < EPS || z1 - z0 < EPS) return;
    this.pads.push(
      x1 - x0 > z1 - z0
        ? { kind, x: x0, z: (z0 + z1) / 2, dx: 1, dz: 0, length: x1 - x0, half: (z1 - z0) / 2, ...more }
        : { kind, x: (x0 + x1) / 2, z: z0, dx: 0, dz: 1, length: z1 - z0, half: (x1 - x0) / 2, ...more },
    );
  }

  walk(x0: number, z0: number, x1: number, z1: number): void {
    this.fill("concrete", x0, z0, x1, z1, { walk: true });
  }

  /** A walk along the heads of stalls: it ends with the last of them, or where the last path or walk joins it (the user, 2026-12-29). */
  heads(x0: number, z0: number, x1: number, z1: number): void {
    this.walk(x0, z0, x1, z1);
    this.loose.add(this.pads[this.pads.length - 1]!);
  }
  private readonly loose = new Set<LotPad>();
  private trim(): void {
    const NEAR = 0.05;
    /** From where to where along x or z, and across it. */
    const span = (p: LotPad, alongX: boolean) => {
      const [x, z] = [[p.x - p.half * p.dz, p.x + p.length * p.dx + p.half * p.dz], [p.z - p.half * p.dx, p.z + p.length * p.dz + p.half * p.dx]] as const;
      return alongX ? { u: x, v: z } : { u: z, v: x };
    };
    for (const p of this.loose) {
      const alongX = p.dx > 0.5;
      const own = span(p, alongX);
      let [from, to] = [Infinity, -Infinity];
      for (const q of this.pads) {
        if (q === p || !((q.kind === "stalls" && !q.trailers) || q.buses || q.walk)) continue;
        const o = span(q, alongX);
        const [a, b] = [Math.max(own.u[0], o.u[0]), Math.min(own.u[1], o.u[1])];
        const across = Math.min(own.v[1], o.v[1]) - Math.max(own.v[0], o.v[0]);
        // (Beside it; or another walk straight on from its end.)
        if (b - a > NEAR ? across < -NEAR : !q.walk || b - a < -NEAR || across < NEAR) continue;
        from = Math.min(from, a);
        to = Math.max(to, b);
      }
      const at = this.pads.indexOf(p);
      if (to - from < NEAR) this.pads.splice(at, 1);
      else this.pads[at] = { ...p, ...(alongX ? { x: from } : { z: from }), length: to - from };
    }
    this.loose.clear();
  }

  /** No curb between an island and the lawn or the next island: there it reaches a hand past the pavement's edge (the user, 2026-12-29). */
  private curbs(): void {
    const PAST = LOTS.islandPast;
    const on = (p: LotPad, x: number, z: number, less: number): boolean => {
      const [u, v] = [(x - p.x) * p.dx + (z - p.z) * p.dz, (x - p.x) * p.dz - (z - p.z) * p.dx];
      return u > less && u < p.length - less && Math.abs(v) < p.half - less;
    };
    const box = (p: LotPad) => {
      const [u, v] = [Math.abs(p.dx) * p.half + p.length * Math.abs(p.dz), Math.abs(p.dz) * p.half + p.length * Math.abs(p.dx)];
      return { x0: p.x - v, x1: p.x + v, z0: p.z - u, z1: p.z + u };
    };
    const boxed = (kinds: readonly PadKind[]) => this.pads.filter((p) => kinds.includes(p.kind)).map((p) => ({ p, b: box(p) }));
    const [paved, green] = [boxed(["asphalt", "concrete"]), boxed(["island"])];
    for (const { p, b: own } of green) {
      // (Only what lies at its edge can matter.)
      const near = (l: typeof paved) => l.filter(({ b }) => b.x0 < own.x1 + 0.5 && b.x1 > own.x0 - 0.5 && b.z0 < own.z1 + 0.5 && b.z1 > own.z0 - 0.5).map((o) => o.p);
      const [plain, isles] = [near(paved), near(green)];
      const [cx, cz] = [p.x + (p.length / 2) * p.dx, p.z + (p.length / 2) * p.dz];
      // How far each side goes on: ahead, back, to the left, to the right.
      const past = [0, 0, 0, 0];
      ([[p.dx, p.dz, p.length / 2, p.half], [-p.dx, -p.dz, p.length / 2, p.half], [p.dz, -p.dx, p.half, p.length / 2], [-p.dz, p.dx, p.half, p.length / 2]] as const).forEach(([nx, nz, far, reach], k) => {
        const at = (u: number, v: number) => [cx + u * nx + v * nz, cz + u * nz - v * nx] as const;
        /** Green beyond the side there, and its curb on pavement? (An edge that is past already has none.) */
        const bare = (v: number) => {
          const [x, z] = at(far + 0.2, v);
          return plain.some((q) => on(q, ...at(far - 0.05, v), 0)) && !(plain.some((q) => on(q, x, z, 0)) && !isles.some((q) => q !== p && on(q, x, z, STREETS.curb)));
        };
        const [n, step] = [Math.max(1, Math.ceil((2 * reach) / 0.1)), (2 * reach) / Math.max(1, Math.ceil((2 * reach) / 0.1))];
        const list = Array.from({ length: n }, (_, m) => bare(-reach + (m + 0.5) * step));
        // (Its last hand's breadths lie beside what is round the corner.)
        const corner = Math.min(Math.ceil(0.35 / step), Math.floor((n - 1) / 2));
        if (list.slice(corner, n - corner).every(Boolean)) past[k] = PAST;
        else
          for (let a = 0; a < n; a++) {
            if (!list[a]) continue;
            let b = a;
            while (b < n && list[b]) b++;
            const [v0, v1] = [-reach + a * step, -reach + b * step];
            // Only part of it: a piece of its own over that. (One no wider than its own two curbs would be all curb.)
            if (v1 - v0 > 2 * STREETS.curb) {
              const [x, z] = at(far - Math.min(1, 2 * far), (v0 + v1) / 2);
              this.pads.push({ kind: "island", x, z, dx: nx, dz: nz, length: Math.min(1, 2 * far) + PAST, half: (v1 - v0) / 2 });
            }
            a = b;
          }
      });
      const [h, t, l, r] = past as [number, number, number, number];
      if (h + t + l + r === 0) continue;
      const side = (l - r) / 2;
      this.pads[this.pads.indexOf(p)] = { ...p, x: p.x - t * p.dx + side * p.dz, z: p.z - t * p.dz - side * p.dx, length: p.length + h + t, half: p.half + (l + r) / 2 };
    }
  }

  /** A curbed strip across the far end of an aisle along X (`alongX`) or Z that has no other way out; `lawn`: beyond it is lawn, not a walk. */
  cap(alongX: boolean, at: number, from: number, to: number, lawn = true): void {
    const [lo, hi] = [at - LOTS.cap, at + (lawn ? LOTS.islandPast : 0)];
    // (Into the rows' end islands on both sides of it: grass to grass, no curb between.)
    const [a, b] = [from - LOTS.islandPast, to + LOTS.islandPast];
    if (alongX) this.fill("island", lo, a, hi, b);
    else this.fill("island", a, lo, b, hi);
  }

  /**
   * Rows of stalls along X (`alongX`) or Z, from `a` to `b`, their middle at `mid`: two that share a line, or one that faces a line on its side of
   * larger (1) or smaller (−1) coordinates. An island at each end and one after every so many stalls.
   * `reach`: where the end islands end, farther out over a lane's end that leads nowhere. `lawn`: what they face is lawn, not a walk.
   */
  rows(
    alongX: boolean,
    a: number,
    b: number,
    mid: number,
    faces: 0 | 1 | -1,
    taken: readonly [number, number],
    { reach = [a - LOTS.islandPast, b + LOTS.islandPast], lawn = true }: { reach?: readonly [number, number]; lawn?: boolean } = {},
  ): number {
    const half = faces ? DEEP / 2 : DEEP;
    const isle = LOTS.island;
    const room = b - a - 2 * isle;
    let n = Math.floor(room / STALL + EPS);
    let runs = Math.max(1, Math.ceil(n / this.run));
    while (runs > 1 && n * STALL + (runs - 1) * isle > room + EPS) runs = Math.max(1, Math.ceil(--n / this.run));
    if (n < 1) return 0;
    // (What is left over goes to the islands at the two ends.)
    const spare = (b - a - n * STALL - (runs - 1) * isle) / 2;
    const past = lawn ? LOTS.islandPast : 0;
    const island = (from: number, to: number) => {
      // (By the lawn, beside the row or at its end, it reaches past the pavement: grass to grass, no curb between.)
      const [lo, hi] = [mid - half - (faces < 0 ? past : 0), mid + half + (faces > 0 ? past : 0)];
      if (alongX) this.fill("island", from, lo, to, hi);
      else this.fill("island", lo, from, hi, to);
    };
    island(reach[0], a + spare);
    let at = a + spare;
    for (let k = 0, left = n; k < runs; k++) {
      const own = Math.ceil(left / (runs - k));
      left -= own;
      // The line they face lies left of the way along: looking along +X that is −Z, looking along +Z it is +X.
      const spine = faces * half * (alongX ? -1 : 1);
      const at_ = alongX ? { x: at, z: mid, dx: 1, dz: 0 } : { x: mid, z: at, dx: 0, dz: 1 };
      this.pads.push({ kind: "stalls", ...at_, length: own * STALL, half, stall: STALL, spine, taken });
      at += own * STALL;
      if (k < runs - 1) island(at, (at += isle));
    }
    island(at, reach[1]);
    this.stalls += n * (faces ? 1 : 2);
    return n * (faces ? 1 : 2);
  }

  /** A row of places for trailers that ends at `b` and begins at `a` or a little after, along X or Z, their fronts out; they stand against the line at `line`, on its side of larger (1) or smaller (−1)
   *  coordinates. */
  trailers(alongX: boolean, a: number, b: number, line: number, side: 1 | -1): void {
    const { trailer, trailerLong } = LOTS.court;
    const n = Math.floor((b - a) / trailer + EPS);
    if (n < 1) return;
    const mid = line + (side * trailerLong) / 2;
    const spine = side * (alongX ? 1 : -1) * (trailerLong / 2);
    const from = b - n * trailer;
    const at = alongX ? { x: from, z: mid, dx: 1, dz: 0 } : { x: mid, z: from, dx: 0, dz: 1 };
    this.pads.push({ kind: "stalls", ...at, length: n * trailer, half: trailerLong / 2, stall: trailer, spine, taken: LOTS.taken.trailers, trailers: true });
  }

  /** A building of a kind with its middle at (x, z), its front toward the road or turned from that. */
  stand(kind: BuildingKind, id: number, x: number, z: number, turn: number, size: { width?: number; depth?: number; stories?: number; docks?: number; plain?: true }): BlockSpec {
    const list = buildingSpecs(kind, id, this.r, x, z, turn, pickClass(this.r));
    Object.assign(list[0]!, size);
    // (Old brick is weak but for the few made fast since: by its own number.)
    if (kind === "oldBrick") list[0]!.cls = list[0]!.seed / 2 ** 32 < LOTS.main.weak ? "weak" : "standard";
    this.blocks.push(...list);
    return list[0]!;
  }

  /** A building of several parts, of its kind's own sizes, not standing anywhere yet: its middle at (0, 0), and how far it reaches from there. */
  make(kind: BuildingKind, id: number, turn: number): { blocks: BlockSpec[]; wide: number; deep: number } {
    const blocks = buildingSpecs(kind, id, this.r, 0, 0, turn, pickClass(this.r));
    const f = footprint(blocks);
    for (const b of blocks) (b.x -= (f.x0 + f.x1) / 2), (b.z -= (f.z0 + f.z1) / 2);
    return { blocks, wide: f.x1 - f.x0, deep: f.z1 - f.z0 };
  }

  /** Stands it with its middle at (x, z). */
  put(blocks: readonly BlockSpec[], x: number, z: number): void {
    this.blocks.push(...blocks.map((b) => ({ ...b, x: b.x + x, z: b.z + z })));
  }

  /**
   * An entry door in the wall nearest to (x, z), as close to that as the windows leave room (Spec 22 v1.24). Where it is now: the path goes there. A pair
   * (`wide`) only where one fits about there. `within`: the only places along the wall (paper X or Z) where a path gets to it.
   */
  door(x: number, z: number, wide = false, within: readonly [number, number] = [-Infinity, Infinity]): { x: number; z: number; old?: true } {
    let [on, face, best] = [this.blocks[0]!, 0, Infinity];
    for (const b of this.blocks)
      for (let f = 0; f < 4; f++) {
        const [l, n, t] = [worldToBlock(b, x, 0, z), LOCAL_NORMALS[f]!, faceTangent(f)];
        const away = Math.abs(l.x * n.x + l.z * n.z - faceLength(b, f + 1) / 2) + Math.max(0, Math.abs(l.x * t.x + l.z * t.z) - faceLength(b, f) / 2);
        if (away < best) [on, face, best] = [b, f, away];
      }
    const t = faceTangent(face);
    const at = (near: number, width: number) => {
      const l = worldToBlock(on, x, 0, z);
      const { u, glass } = entryPlace(on, face, l.x * t.x + l.z * t.z + near, width);
      const c = bayCenter(on, { face, u }, 0);
      const p = blockToWorld(on, c.x, 0, c.z);
      const v = Math.abs(Math.sin(on.yaw)) > 0.5 === (face % 2 === 1) ? p.z : p.x;
      return { u, glass, p, width, off: Math.hypot(p.x - x, p.z - z), ok: v >= within[0] - EPS && v <= within[1] + EPS };
    };
    const pair = at(0, 2 * ENTRY.width);
    const tries = wide && pair.ok && pair.off < 1.5 && !(pair.glass && !at(0, ENTRY.width).glass) ? [pair] : [0, 1, -1, 2, -2, 3, -3].map((near) => at(near, ENTRY.width));
    const is = tries.find((q) => q.ok) ?? tries[0]!;
    // (One is enough where two would come to about the same place.)
    const has = on.entries?.find((e) => e.face === face && Math.abs(e.u - is.u) < LOTS.doorsApart);
    if (has) return { ...blockToWorld(on, bayCenter(on, has, 0).x, 0, bayCenter(on, has, 0).z), old: true };
    on.entries = [...(on.entries ?? []), { face, u: is.u, width: is.width }];
    return { x: is.p.x, z: is.p.z };
  }

  /** And one in the middle of every wall that a walk or sidewalk runs along, where its building has none yet. */
  private fronts(): void {
    for (const b of this.blocks) {
      if (b.entries || !["warehouse", "oldBrick", "schoolWing"].includes(b.type)) continue;
      for (const p of this.pads) {
        if (!p.walk) continue;
        const [px, pz] = [[p.x - p.half * p.dz, p.x + p.length * p.dx + p.half * p.dz], [p.z - p.half * p.dx, p.z + p.length * p.dz + p.half * p.dx]] as const;
        const f = footprint([b]);
        const [x0, x1, z0, z1] = [Math.max(px[0]!, f.x0), Math.min(px[1]!, f.x1), Math.max(pz[0]!, f.z0), Math.min(pz[1]!, f.z1)];
        // (It touches the wall along x.)
        if (x1 - x0 < 3 || Math.abs(z1 - z0) > 0.1) continue;
        this.door((x0 + x1) / 2, (z0 + z1) / 2, b.type === "schoolWing");
        break;
      }
    }
  }

  /** Trees here and there on its lawns, clear of what there is by now: walls, pavement, walks. */
  green(): void {
    this.trim();
    const { greenTrees: step, greenClear, greenPaved } = LOTS;
    const { r, w, d } = this;
    const thick = r.in(0.35, 0.8);
    const [nx, nz] = [Math.floor(w / step), Math.floor(d / step)];
    const walls = this.blocks.map((b) => {
      const [c, s] = [Math.abs(Math.cos(b.yaw)), Math.abs(Math.sin(b.yaw))];
      return { x: b.x, z: b.z, a: (b.width * c + b.depth * s) / 2 + greenClear, b: (b.width * s + b.depth * c) / 2 + greenClear };
    });
    const paved = this.pads
      .filter((p) => p.kind === "asphalt" || p.kind === "concrete")
      .map((p) => ({ x: p.x + (p.dx * p.length) / 2, z: p.z + (p.dz * p.length) / 2, a: (Math.abs(p.dx) * p.length) / 2 + Math.abs(p.dz) * p.half + greenPaved, b: (Math.abs(p.dz) * p.length) / 2 + Math.abs(p.dx) * p.half + greenPaved }));
    // (And of its ways in, across the lawn before the lot.)
    const all = [...walls, ...paved, ...this.ways.map((v) => (v.dx ? { x: v.x + LOTS.lawn * v.dx, z: v.z, a: LOTS.lawn, b: v.half + greenPaved } : { x: v.x, z: 0, a: v.half + greenPaved, b: LOTS.lawn + greenPaved }))];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const [x, z, on] = [-w / 2 + ((i + r.in(0.15, 0.85)) * w) / nx, ((j + r.in(0.15, 0.85)) * d) / nz, r.is(thick)];
        if (on && z > 1.5 && !all.some((o) => Math.abs(x - o.x) < o.a && Math.abs(z - o.z) < o.b)) this.trees.push({ x, z });
      }
  }

  /** A way in at x, from the lot's edge `from` m behind the front line, of what the lot is there. */
  way(x: number, half: number = LOTS.wayHalf, from: number = LOTS.lawn): void {
    const [u, v] = [x, from + 0.5];
    const on = this.pads.find((p) => (p.kind === "asphalt" || p.kind === "concrete" || p.kind === "gravel") && !p.walk && Math.abs((u - p.x) * p.dz - (v - p.z) * p.dx) < p.half && (u - p.x) * p.dx + (v - p.z) * p.dz > 0 && (u - p.x) * p.dx + (v - p.z) * p.dz < p.length);
    if (!on) throw new Error(`a way in at ${x.toFixed(1)} that leads to no pavement`);
    // (From a little way into the lot, so that no seam shows.)
    this.ways.push({ x, z: from + LOTS.islandPast, dx: 0, dz: -1, half, lot: on.kind as "asphalt" | "concrete" | "gravel" });
  }
  /** One on the side street at its left (−1) or right (1) edge, from a lot of asphalt whose lane comes there `z` m back from the front line. */
  sideWay(side: 1 | -1, z: number): void {
    this.ways.push({ x: side * (this.w / 2 - LOTS.lawn - LOTS.islandPast), z, dx: side, dz: 0, half: LOTS.wayHalf, lot: "asphalt" });
  }

  /** Turned to its road, its left and right changed over if `mirror`. */
  at(kind: SiteKind, { x, z, yaw }: Place, mirror: boolean, homes: number, needs: number): Site {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const m = mirror ? -1 : 1;
    this.trim();
    this.fronts();
    this.curbs();
    const put = <T extends { x: number; z: number }>(o: T): T => {
      const p = blockToWorld({ x, z, yaw }, m * o.x, 0, o.z);
      return { ...o, x: p.x, z: p.z };
    };
    const turn = <T extends { x: number; z: number; dx: number; dz: number }>(o: T): T => ({ ...put(o), dx: m * o.dx * c + o.dz * s, dz: -m * o.dx * s + o.dz * c });
    return {
      kind,
      x,
      z,
      yaw,
      w: this.w,
      d: this.d,
      blocks: this.blocks.map((b) => ({ ...put(b), yaw: m * b.yaw + yaw, ...(b.docks ? { docks: m * b.docks } : {}), ...(b.entries ? { entries: b.entries.map((e) => ({ ...e, u: m * e.u, face: m < 0 && e.face % 2 === 0 ? 2 - e.face : e.face })) } : {}) })),
      // (What was left of the way along is right of it then.)
      pads: this.pads.map((p) => ({ ...turn(p), ...(p.spine ? { spine: m * p.spine } : {}) })),
      ways: this.ways.map(turn),
      trees: this.trees.map(put),
      ...(this.curbside.length ? { curbside: this.curbside.map(turn) } : {}),
      homes,
      needs,
    };
  }
}

type Taken = readonly [number, number];
/** A lot beside a building: one aisle back from the road, a row on both sides, a walk `path` m wide along the heads of the stalls on the building's side
 *  (that of smaller X). `x`: the walk's far edge. As long as `needs` stalls take, at most as long as a dead end may be. Where it ends. */
export function sideLot(s: Draft, x: number, needs: number, taken: Taken, path: number, from: number = LOTS.lawn): number {
  const x0 = x + path;
  const rows = (end: number) => (t: Draft) => {
    t.rows(false, from, end, x0 + DEEP / 2, -1, taken, { lawn: false });
    t.rows(false, from, end, x0 + MODULE - DEEP / 2, 1, taken);
  };
  let end = from + 3 * STALL + 2 * LOTS.island;
  while (end + STALL / 2 <= from + LOTS.deadEnd && s.count(rows(end)) < needs) end += STALL / 2;
  rows(end)(s);
  s.fill("asphalt", x0, from, x0 + MODULE, end);
  s.cap(false, end, x0 + DEEP, x0 + DEEP + AISLE);
  s.heads(x, from, x0, end);
  return end;
}

/** A lot behind buildings, its near edge at `z`, between `a` and `b`: one aisle along the road with a row on both sides, the near one parted by the drive that
 *  comes to it at `way`. As long as `needs` stalls take, about the drive as far as there is land on both sides; `walk`: along the
 *  heads of those before the drive, up to it. How many stalls there are. */
export function rearLot(s: Draft, way: number, z: number, needs: number, a: number, b: number, taken: Taken, walk = false): number {
  const before = s.stalls;
  const place = (span: number) => Math.min(Math.max(a, way - span / 2), b - span);
  const rows = (from: number, to: number) => (t: Draft) => {
    for (const [u, v] of [[from, way - LOTS.wayHalf], [way + LOTS.wayHalf, to]] as const)
      if (v - u > 3 * STALL) t.rows(true, u, v, z + DEEP / 2, -1, taken, { lawn: !(walk && v < way) });
      else if (v > u) t.fill("island", u, z - LOTS.islandPast, v, z + DEEP);
    t.rows(true, from, to, z + MODULE - DEEP / 2, 1, taken);
  };
  let span = 2 * LOTS.wayHalf + 6 * STALL;
  while (span + STALL < b - a && s.count(rows(place(span), place(span) + span)) < needs) span += STALL / 2;
  const [from, to] = [place(span), place(span) + span];
  rows(from, to)(s);
  s.fill("asphalt", from, z, to, z + MODULE);
  if (way - from > LOTS.wayHalf + 0.5) s.cap(true, from + LOTS.cap - LOTS.islandPast, z + DEEP, z + DEEP + AISLE);
  if (to - way > LOTS.wayHalf + 0.5) s.cap(true, to, z + DEEP, z + DEEP + AISLE);
  if (walk) s.heads(from, z - 2 * LOTS.pathHalf, way - LOTS.wayHalf, z);
  return s.stalls - before;
}
