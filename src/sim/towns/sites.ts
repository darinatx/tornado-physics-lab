/**
 * Sites (Spec 24, Slice D): a piece of land with its buildings, its lot and its ways in, planned together: building, then its floor, then the
 * stalls that needs, then the land. Each is laid out along axes of its own, X along its front and Z back from it, and turned to its road at the end.
 */
import { BLOCK_TYPES } from "../../config/blockTypes";
import type { BuildingKind } from "../../config/blockTypes";
import { PARKING } from "../../config/terrain";
import { LOTS } from "../../config/towns";
import { blockToWorld, buildingSpecs } from "../../core/blocks/layout";
import type { BlockSpec } from "../../core/blocks/types";
import type { DriveLine, Pad, PadKind } from "../../core/terrain/roads";
import { pickClass } from "../city";
import type { Draws } from "./draws";

export type SiteKind = "store" | "court" | "shed";

/** A strip of a lot; stalls with who parks there: how many of them are taken at the building's end of the lot and at the far one, and whether by
 *  trailers. */
export interface LotPad extends Pad {
  readonly taken?: readonly [near: number, far: number];
  readonly trailers?: true;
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

const { width: STALL, length: DEEP, aisle: AISLE } = PARKING;
/** Two rows and the aisle between them. */
const MODULE = 2 * DEEP + AISLE;
const EPS = 1e-9;

/** A site on paper: its front line lies along X at Z = 0, its land behind it. */
class Draft {
  readonly blocks: BlockSpec[] = [];
  readonly pads: LotPad[] = [];
  readonly ways: DriveLine[] = [];
  readonly trees: { x: number; z: number }[] = [];
  constructor(
    readonly w: number,
    readonly d: number,
  ) {}

  /** A plain strip or an island over this rectangle. */
  fill(kind: PadKind, x0: number, z0: number, x1: number, z1: number): void {
    if (x1 - x0 < EPS || z1 - z0 < EPS) return;
    this.pads.push(
      x1 - x0 > z1 - z0
        ? { kind, x: x0, z: (z0 + z1) / 2, dx: 1, dz: 0, length: x1 - x0, half: (z1 - z0) / 2 }
        : { kind, x: (x0 + x1) / 2, z: z0, dx: 0, dz: 1, length: z1 - z0, half: (x1 - x0) / 2 },
    );
  }

  /**
   * Rows of stalls along X (`alongX`) or Z, from `a` to `b`, their middle at `mid`: two that share a line, or one that faces a line on its side of
   * larger (1) or smaller (−1) coordinates. An island at each end and one after at most `LOTS.run` stalls. How many stalls there are.
   */
  rows(alongX: boolean, a: number, b: number, mid: number, faces: 0 | 1 | -1, taken: readonly [number, number], ends = true): number {
    const half = faces ? DEEP / 2 : DEEP;
    const isle = LOTS.island;
    const room = b - a - (ends ? 2 * isle : 0);
    let n = Math.floor(room / STALL + EPS);
    let runs = Math.max(1, Math.ceil(n / LOTS.run));
    while (runs > 1 && n * STALL + (runs - 1) * isle > room + EPS) runs = Math.max(1, Math.ceil(--n / LOTS.run));
    if (n < 1) return 0;
    // (What is left over goes to the islands at the two ends.)
    const spare = (b - a - n * STALL - (runs - 1) * isle) / 2;
    const island = (from: number, to: number) => {
      if (to - from < LOTS.leastIsland) return;
      // (By the lawn, beside the row or at its end, it reaches past the pavement: grass to grass, no curb between.)
      const [lo, hi] = [mid - half - (faces < 0 ? LOTS.islandPast : 0), mid + half + (faces > 0 ? LOTS.islandPast : 0)];
      if (alongX) this.fill("island", from, lo, to, hi);
      else this.fill("island", lo, from, hi, to);
    };
    if (ends && spare >= LOTS.leastIsland) island(a - LOTS.islandPast, a + spare);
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
    if (ends && spare >= LOTS.leastIsland) island(at, b + LOTS.islandPast);
    return n * (faces ? 1 : 2);
  }

  /** A building of a kind with its middle at (x, z), its front toward the road or turned from that. */
  stand(kind: BuildingKind, r: Draws, id: number, x: number, z: number, turn: number, size: { width?: number; depth?: number; stories?: number }): BlockSpec {
    const list = buildingSpecs(kind, id, r, x, z, turn, pickClass(r));
    Object.assign(list[0]!, size);
    this.blocks.push(...list);
    return list[0]!;
  }

  /** Trees here and there on a lawn, clear of the buildings there are by now. */
  lawn(r: Draws, x0: number, z0: number, x1: number, z1: number): void {
    const { greenTrees: step, greenClear: clear } = LOTS;
    const [nx, nz] = [Math.floor((x1 - x0) / step), Math.floor((z1 - z0) / step)];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const [x, z, on] = [x0 + ((i + r.in(0.2, 0.8)) * (x1 - x0)) / nx, z0 + ((j + r.in(0.2, 0.8)) * (z1 - z0)) / nz, r.is(0.6)];
        const away = (b: BlockSpec) => {
          const [c, s] = [Math.abs(Math.cos(b.yaw)), Math.abs(Math.sin(b.yaw))];
          return Math.max(Math.abs(x - b.x) - (b.width * c + b.depth * s) / 2, Math.abs(z - b.z) - (b.width * s + b.depth * c) / 2);
        };
        if (on && this.blocks.every((b) => away(b) > clear)) this.trees.push({ x, z });
      }
  }

  /** A way in at x, from the lot's edge `from` m behind the front line. */
  way(x: number, from: number): void {
    this.ways.push({ x, z: from, dx: 0, dz: -1, half: LOTS.wayHalf });
  }

  /** Turned to its road. */
  at(kind: SiteKind, x: number, z: number, yaw: number, homes: number, needs: number): Site {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const put = <T extends { x: number; z: number }>(o: T): T => {
      const p = blockToWorld({ x, z, yaw }, o.x, 0, o.z);
      return { ...o, x: p.x, z: p.z };
    };
    const turn = <T extends { x: number; z: number; dx: number; dz: number }>(o: T): T => ({ ...put(o), dx: o.dx * c + o.dz * s, dz: -o.dx * s + o.dz * c });
    return { kind, x, z, yaw, w: this.w, d: this.d, blocks: this.blocks.map((b) => ({ ...put(b), yaw: b.yaw + yaw })), pads: this.pads.map(turn), ways: this.ways.map(turn), trees: this.trees.map(put), homes, needs };
  }
}

/** Where a site goes: the middle of its front line, its turn, its first building's id. */
export interface Place {
  x: number;
  z: number;
  yaw: number;
  id: number;
}

/**
 * A large store at the back of a deep strip, its field of parking between it and the road (Spec 24, Parking): rows that lead to the doors, between
 * a lane along the doors and one by the road, a small shop at the road, and a lane for deliveries round one side. `modules`: pairs of rows.
 */
export function storeSite(r: Draws, p: Place, modules: number, d: number = LOTS.strip): Site {
  const L = LOTS;
  const w = modules * MODULE + 2 * L.side;
  const [x0, x1] = [-w / 2 + L.side, w / 2 - L.side];
  const back = d - L.side - AISLE;
  // The field: single rows along its two sides, double ones between, each an aisle from the next.
  const corner = r.is(0.5) ? -1 : 1;
  const shop = { w: r.in(...L.smallShop.width), d: r.in(...L.smallShop.depth) };
  /** The small shop takes the road's end of its corner's rows: so far along the front and back. */
  const [sx, sz] = [DEEP + AISLE + 2 * DEEP, L.lawn + shop.d + 2 * L.shopWalk + L.island];
  const small = shop.w * shop.d;
  const most = x1 - x0 - AISLE;
  /** The field before a store this deep, and as wide a store as its stalls are for, less the small shop's. */
  const plan = (depth: number) => {
    const s = new Draft(w, d);
    const front = back - depth;
    let stalls = 0;
    for (let k = 0; k <= modules; k++) {
      const outer = k === 0 ? -1 : k === modules ? 1 : 0;
      const beside = corner < 0 ? k < 2 : k > modules - 2;
      stalls += s.rows(false, beside ? sz + AISLE : L.lawn + AISLE, front - L.walkway - AISLE, x0 + k * MODULE - (outer * DEEP) / 2, outer, L.taken.shops);
    }
    return { s, depth, front, width: Math.max(L.storeLeast, (stalls - small * L.rate.shop) / L.rate.store / depth) };
  };
  // (Deeper where it would be wider than its land.)
  let q = plan(r.in(...L.storeDepth));
  while (q.width > most) q = plan(q.depth + 2);
  const { s, depth, front, width } = q;
  const away = -corner as 1 | -1;
  // (Its lane for deliveries runs behind the small shop's side of the lot, so that shoppers at the far end have none to cross.)
  const mid = away > 0 ? x1 - width / 2 : x0 + width / 2;
  s.stand("bigBox", r, p.id, mid, front + depth / 2, 0, { width, depth });
  const sxMid = corner < 0 ? x0 + sx / 2 : x1 - sx / 2;
  s.stand("stripMall", r, p.id + 1, sxMid, L.lawn + L.shopWalk + shop.d / 2, 0, { width: shop.w, depth: shop.d });
  // Pavement: the field and its two lanes, less the small shop's corner; the walk along the store; the lane round it.
  const cut = corner < 0 ? x0 + sx : x1 - sx;
  if (corner < 0) s.fill("asphalt", cut, L.lawn, x1, sz);
  else s.fill("asphalt", x0, L.lawn, cut, sz);
  s.fill("asphalt", x0, sz, x1, front - L.walkway);
  s.fill("concrete", mid - width / 2, front - L.walkway, mid + width / 2, front);
  if (away > 0) s.fill("concrete", x0, front - L.walkway, x0 + AISLE, back + AISLE);
  else s.fill("concrete", x1 - AISLE, front - L.walkway, x1, back + AISLE);
  if (away > 0) s.fill("concrete", x0 + AISLE, back, x1, back + AISLE);
  else s.fill("concrete", x0, back, x1 - AISLE, back + AISLE);
  // In at the two outermost aisles that reach the lane by the road.
  const aisle = (k: number) => x0 + DEEP + AISLE / 2 + k * MODULE;
  const [a, b] = corner < 0 ? [aisle(1), aisle(modules - 1)] : [aisle(0), aisle(modules - 2)];
  s.way(a, L.lawn);
  if (b - a >= L.waysApart) s.way(b, L.lawn);
  return s.at("store", p.x, p.z, p.yaw, 0, Math.round(width * depth * L.rate.store + small * L.rate.shop));
}

/** A court of apartments (Spec 24, Parking): one way in, a drive all the way round with stalls on both sides, buildings outside it and round the
 *  lawn inside it. */
export function courtSite(r: Draws, p: Place, w: number, d: number): Site {
  const L = LOTS;
  const s = new Draft(w, d);
  const deep = r.in(...L.flats.depth);
  /** From the land's edge to the ring's outer row, its lane and its inner row. */
  const o = L.flats.edge + deep + L.flats.walk;
  const [a, b, c] = [o + DEEP, o + DEEP + AISLE, o + 2 * DEEP + AISLE];
  const X = (v: number) => v - w / 2;
  const gate = AISLE / 2 + L.island;
  // The drive.
  s.fill("asphalt", X(a), a, X(w - a), b);
  s.fill("asphalt", X(a), d - b, X(w - a), d - a);
  s.fill("asphalt", X(a), b, X(b), d - b);
  s.fill("asphalt", X(w - b), b, X(w - a), d - b);
  // Rows along it, clear of its corners and, in front, of the way in.
  let stalls = 0;
  const row = (alongX: boolean, from: number, to: number, mid: number, faces: 1 | -1) => {
    if (to - from < 4 * STALL) return;
    if (alongX) s.fill("asphalt", from, mid - DEEP / 2, to, mid + DEEP / 2);
    else s.fill("asphalt", mid - DEEP / 2, from, mid + DEEP / 2, to);
    stalls += s.rows(alongX, from, to, mid, faces, L.taken.flats);
  };
  const [m0, m1] = [o + DEEP / 2, b + DEEP / 2];
  row(true, X(b), -gate, m0, -1);
  row(true, gate, X(w - b), m0, -1);
  row(true, X(b), X(w - b), d - m0, 1);
  row(false, b, d - b, X(m0), -1);
  row(false, b, d - b, X(w - m0), 1);
  row(true, X(c), X(w - c), m1, 1);
  row(true, X(c), X(w - c), d - m1, -1);
  row(false, c, d - c, X(m1), 1);
  row(false, c, d - c, X(w - m1), -1);
  // The way in.
  s.fill("asphalt", -AISLE / 2, L.lawn, AISLE / 2, a);
  s.way(0, L.lawn);
  // Buildings: along the four sides, then inside.
  const walls: { x: number; z: number; turn: number; width: number }[] = [];
  const line = (from: number, to: number, at: (u: number) => { x: number; z: number; turn: number }) => {
    const n = Math.max(1, Math.round((to - from + L.flats.gap) / (L.flats.width + L.flats.gap)));
    const width = (to - from - (n - 1) * L.flats.gap) / n;
    if (width < L.flats.least) return;
    for (let k = 0; k < n; k++) walls.push({ ...at(from + (k + 0.5) * width + k * L.flats.gap), width });
  };
  const e = L.flats.edge;
  const side = e + deep + L.flats.gap;
  line(X(e), -gate - 2, (x) => ({ x, z: e + deep / 2, turn: Math.PI }));
  line(gate + 2, X(w - e), (x) => ({ x, z: e + deep / 2, turn: Math.PI }));
  line(X(e), X(w - e), (x) => ({ x, z: d - e - deep / 2, turn: 0 }));
  line(side, d - side, (z) => ({ x: X(e + deep / 2), z, turn: -Math.PI / 2 }));
  line(side, d - side, (z) => ({ x: X(w - e - deep / 2), z, turn: Math.PI / 2 }));
  const outside = walls.length;
  // Inside: rows along the longer way of the lawn, as many as leave a green between them.
  const [i0, i1, j0, j1] = [X(c + L.flats.walk), X(w - c - L.flats.walk), c + L.flats.walk, d - c - L.flats.walk];
  if (j1 - j0 >= deep) {
    const two = j1 - j0 >= 2 * deep + L.flats.green;
    for (const z of two ? [j0 + deep / 2, j1 - deep / 2] : [(j0 + j1) / 2]) line(i0, i1, (x) => ({ x, z, turn: z < d / 2 ? 0 : Math.PI }));
  }
  // As much floor as the stalls are for: in two stories or three, else with a building inside less, then with shorter ones.
  const floor = (stalls / L.rate.flat) * L.homeFloor;
  const planOf = () => walls.reduce((t, q) => t + q.width * deep, 0);
  while (walls.length > outside && 2 * planOf() > 1.05 * floor) walls.pop();
  const fit = Math.min(1, floor / 2 / planOf());
  for (const q of walls) q.width *= fit;
  const plan = planOf();
  const third = Math.min(1, Math.max(0, floor / plan - 2));
  let homes = 0;
  let owed = 0.5;
  walls.forEach((q, k) => {
    owed += third;
    const stories = owed >= 1 ? 3 : 2;
    if (stories === 3) owed -= 1;
    s.stand("apartments", r, p.id + k, q.x, q.z, q.turn, { width: q.width, depth: deep, stories });
    homes += Math.round((q.width * deep * stories) / L.homeFloor);
  });
  // The lawn inside: a clubhouse where there are no homes, and trees.
  if (walls.length === outside && i1 - i0 > 2 * L.clubhouse && j1 - j0 > 2 * deep) s.stand("apartments", r, p.id + walls.length, 0, (j0 + j1) / 2, 0, { width: L.clubhouse, depth: deep, stories: 1 });
  s.lawn(r, i0 - L.flats.walk, j0 - L.flats.walk, i1 + L.flats.walk, j1 + L.flats.walk);
  return s.at("court", p.x, p.z, p.yaw, homes, Math.round(homes * L.rate.flat));
}

/** A shed with a truck court (Spec 24, Parking): cars in front by the street, docks along one side, room to turn before them and trailers parked
 *  opposite. Cars and trucks each have a way in of their own. */
export function shedSite(r: Draws, p: Place, side: 1 | -1, long: number, deep: number): Site {
  const L = LOTS;
  const floor = long * deep;
  const needs = Math.ceil(Math.min(floor, L.rate.shedFirst) / L.rate.shed + Math.max(0, floor - L.rate.shedFirst) / L.rate.shedMore);
  // One row by the street; a second across the lane where that isn't enough.
  const [c0, c1] = [L.side, L.side + deep];
  const [row0, row1] = [c0 + 2 * L.wayHalf, Math.min(c1, c0 + 2 * L.wayHalf + needs * STALL + (Math.ceil(needs / L.run) + 1) * L.island)];
  const two = Math.floor((row1 - row0 - 2 * L.island) / STALL) < needs;
  const cars = L.lawn + DEEP + AISLE + (two ? DEEP : 0);
  const [z0, z1] = [cars + L.shopWalk, cars + L.shopWalk + long];
  const w = 2 * L.side + deep + L.court.deep;
  const s = new Draft(w, z1 + L.side);
  // On paper the docks look to +X; `side` −1 is its mirror image.
  const M = (x: number) => side * (x - w / 2);
  const fill = (kind: PadKind, x0: number, a: number, x1: number, b: number) => s.fill(kind, Math.min(M(x0), M(x1)), a, Math.max(M(x0), M(x1)), b);
  const row = (a: number, b: number, mid: number, faces: 1 | -1) => s.rows(true, Math.min(M(a), M(b)), Math.max(M(a), M(b)), mid, faces, L.taken.yards);
  const wall = L.side + deep;
  s.stand("warehouse", r, p.id, M(L.side + deep / 2), (z0 + z1) / 2, side > 0 ? -Math.PI / 2 : Math.PI / 2, { width: long, depth: deep });
  fill("asphalt", c0, L.lawn, row1, cars);
  let n = row(row0, row1, L.lawn + DEEP / 2, -1);
  // (The second is as long as it takes.)
  if (two) n += row(row0, Math.min(row1, row0 + (needs - n) * STALL + 2 * L.island), cars - DEEP / 2, 1);
  s.way(M(c0 + L.wayHalf), L.lawn);
  // Trucks: concrete from the docks to beyond the trailers, a strip of lawn away from the cars.
  const t0 = wall + L.lawn;
  fill("concrete", wall, z0, w - L.side, z1);
  fill("concrete", t0, L.lawn, t0 + 2 * L.court.wayHalf, z0);
  s.ways.push({ x: M(t0 + L.court.wayHalf), z: L.lawn, dx: 0, dz: -1, half: L.court.wayHalf });
  const { trailer, trailerLong } = L.court;
  const m = Math.floor((z1 - z0) / trailer);
  s.pads.push({ kind: "stalls", x: M(w - L.side - trailerLong / 2), z: z0, dx: 0, dz: 1, length: m * trailer, half: trailerLong / 2, stall: trailer, spine: (side * trailerLong) / 2, taken: L.taken.trailers, trailers: true });
  return s.at("shed", p.x, p.z, p.yaw, 0, needs);
}

/** Its corners, `margin` m farther out on all sides. */
export function siteCorners(s: Pick<Site, "x" | "z" | "yaw" | "w" | "d">, margin = 0): { x: number; z: number }[] {
  return ([[-1, 0], [1, 0], [1, 1], [-1, 1]] as const).map(([a, b]) => {
    const p = blockToWorld(s, a * (s.w / 2 + margin), 0, b ? s.d + margin : -margin);
    return { x: p.x, z: p.z };
  });
}

/** How far (x, z) is from its land (m, 0 on it). */
export function fromSite(s: Pick<Site, "x" | "z" | "yaw" | "w" | "d">, x: number, z: number): number {
  const [c, i] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  const [dx, dz] = [x - s.x, z - s.z];
  const [lx, lz] = [dx * c - dz * i, dx * i + dz * c];
  return Math.hypot(Math.max(0, Math.abs(lx) - s.w / 2), Math.max(0, -lz, lz - s.d));
}

/** The height of a block's roof (m), for what is drawn as a plain shape. */
export const blockHeight = (b: BlockSpec): number => (b.stories ?? 1) * BLOCK_TYPES[b.type].height;
