/**
 * What sites are made with (Spec 24, Slice D): a piece of land on paper, with X along its front and Z back from it, and the parts every layout uses:
 * rows of stalls with their islands, closed lane ends, walks, buildings, trees. Turned to its road, and mirrored, only at the end.
 */
import type { BuildingKind } from "../../config/blockTypes";
import { PARKING } from "../../config/terrain";
import { LOTS } from "../../config/towns";
import { blockToWorld, buildingSpecs, footprint } from "../../core/blocks/layout";
import type { BlockSpec } from "../../core/blocks/types";
import type { DriveLine, Pad, PadKind } from "../../core/terrain/roads";
import { pickClass } from "../city";
import type { Draws } from "./draws";

export type SiteKind = "store" | "shops" | "main" | "court" | "shed" | "yard" | "church" | "school" | "fire" | "hall";

/** A strip of a lot; stalls with who parks there: how many of them are taken at the building's end of the lot and at the far one, and whether by
 *  trailers. */
export interface LotPad extends Pad {
  readonly taken?: readonly [near: number, far: number];
  readonly trailers?: true;
  /** For people on foot: no car drives there. */
  readonly walk?: true;
  /** School buses stand along it, one behind the other. */
  readonly buses?: true;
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
  fill(kind: PadKind, x0: number, z0: number, x1: number, z1: number, more: Pick<LotPad, "walk" | "buses"> = {}): void {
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

  /** A curbed strip across the far end of an aisle along X (`alongX`) or Z that has no other way out; `lawn`: beyond it is lawn, not a walk. */
  cap(alongX: boolean, at: number, from: number, to: number, lawn = true): void {
    const [lo, hi] = [at - LOTS.cap, at + (lawn ? LOTS.islandPast : 0)];
    if (alongX) this.fill("island", lo, from, hi, to);
    else this.fill("island", from, lo, to, hi);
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
  stand(kind: BuildingKind, id: number, x: number, z: number, turn: number, size: { width?: number; depth?: number; stories?: number; docks?: number }): BlockSpec {
    const list = buildingSpecs(kind, id, this.r, x, z, turn, pickClass(this.r));
    Object.assign(list[0]!, size);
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

  /** Trees here and there on its lawns, clear of what there is by now: walls, pavement, walks. */
  green(): void {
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
    const all = [...walls, ...paved, ...this.ways.map((v) => ({ x: v.x, z: 0, a: v.half + greenPaved, b: LOTS.lawn + greenPaved }))];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const [x, z, on] = [-w / 2 + ((i + r.in(0.15, 0.85)) * w) / nx, ((j + r.in(0.15, 0.85)) * d) / nz, r.is(thick)];
        if (on && z > 1.5 && !all.some((o) => Math.abs(x - o.x) < o.a && Math.abs(z - o.z) < o.b)) this.trees.push({ x, z });
      }
  }

  /** A way in at x, from the lot's edge `from` m behind the front line. */
  way(x: number, half: number = LOTS.wayHalf, from: number = LOTS.lawn): void {
    this.ways.push({ x, z: from, dx: 0, dz: -1, half });
  }

  /** Turned to its road, its left and right changed over if `mirror`. */
  at(kind: SiteKind, { x, z, yaw }: Place, mirror: boolean, homes: number, needs: number): Site {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const m = mirror ? -1 : 1;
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
      blocks: this.blocks.map((b) => ({ ...put(b), yaw: m * b.yaw + yaw, ...(b.docks ? { docks: m * b.docks } : {}) })),
      // (What was left of the way along is right of it then.)
      pads: this.pads.map((p) => ({ ...turn(p), ...(p.spine ? { spine: m * p.spine } : {}) })),
      ways: this.ways.map(turn),
      trees: this.trees.map(put),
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
  s.walk(x, from, x0, end);
  return end;
}

/** A lot behind buildings, its near edge at `z`, between `a` and `b`: one aisle along the road with a row on both sides, the near one parted by the drive that
 *  comes to it at `way`. As long as `needs` stalls take, about the drive as far as there is land on both sides. How many there are. */
export function rearLot(s: Draft, way: number, z: number, needs: number, a: number, b: number, taken: Taken): number {
  const before = s.stalls;
  const place = (span: number) => Math.min(Math.max(a, way - span / 2), b - span);
  const rows = (from: number, to: number) => (t: Draft) => {
    for (const [u, v] of [[from, way - LOTS.wayHalf], [way + LOTS.wayHalf, to]] as const)
      if (v - u > 3 * STALL) t.rows(true, u, v, z + DEEP / 2, -1, taken);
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
  return s.stalls - before;
}
