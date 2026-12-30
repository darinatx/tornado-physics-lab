/**
 * The ground round the two towns that were planned by hand, as it is drawn (Spec 24, Slice D2): the same kinds of ground, yards and fields as a generated town's.
 * A picture only. The sim keeps treating their open country as one kind of farmland (Spec 17), as it did when it was painted with a pattern, so the fields are
 * fitted to the rows of trees that stand there and nothing else moves.
 */
import { FIELDS, GROUND, GROUND_N } from "../config/groundKinds";
import type { GroundKind } from "../config/groundKinds";
import { TILE } from "../config/towns";
import { TREES } from "../config/trees";
import type { HouseSpec } from "../core/damage/types";
import { CITY } from "../sim/city";
import { draws, mix } from "../sim/towns/draws";
import type { Draws } from "../sim/towns/draws";
import { noiseAt, ORDER, pick, Waterways } from "../sim/towns/fields";
import { groundByte, POINT, stampYard, wet } from "../sim/towns/tileGround";
import { FAR, FAR_LEVEL, groundColors, NEAR } from "./groundLook";

/** What it follows from. Places as x, z, x, z, … */
export interface HandTown {
  /** Half the side of the town's square (m). */
  half: number;
  homes: Pick<HouseSpec, "id" | "x" | "z" | "yaw" | "lot">[];
  /** Trees in rows, and in groves. */
  rows: number[];
  groves: number[];
  /** Sheds and halls. */
  works: number[];
}

/** Tiles from the maps' first corner to the town's middle; the first one kept to 4 m a point, and how many to a side. */
export const HALF_FAR = FAR / 2;
export const FIRST_NEAR = HALF_FAR - NEAR / 2;

/** Side of a square of the land fields are put together from: the one the rows of trees stand on the edges of. */
const E = TREES.fieldEdge;
const SQUARES = 2 * Math.ceil((HALF_FAR * TILE) / E);
const S0 = SQUARES / 2;
/** Fields are cut from blocks of this many squares a side. */
const BLOCK = 8;
const SEED = 2402;
/** The town's blocks, from its first corner; what is left at the far side is open. */
const [BLOCKS_X, BLOCKS_Z] = [Math.floor(CITY.extent / CITY.blockX + 1e-6), Math.floor(CITY.extent / CITY.blockZ + 1e-6)];

export class HandLand {
  /** Each square's field, as a byte of the ground; and whether uncut grass lies along its west and north edge. */
  private readonly byte = new Uint8Array(SQUARES * SQUARES);
  private readonly west = new Uint8Array(SQUARES * SQUARES);
  private readonly north = new Uint8Array(SQUARES * SQUARES);
  private readonly works = new Set<number>();
  private readonly seed: number;
  private readonly ways: Waterways;

  constructor(private readonly town: HandTown) {
    this.seed = mix(SEED, town.homes.length, Math.round(town.rows[0] ?? 0), Math.round(town.rows[1] ?? 0));
    this.ways = new Waterways(this.seed);
    // A row of trees stands on the west (1) or north (1) edge of these squares.
    for (let k = 0; k < town.rows.length; k += 2) {
      const [x, z] = [town.rows[k]!, town.rows[k + 1]!];
      const [u, v] = [x / E, z / E];
      if (Math.abs(u - Math.round(u)) < 1e-6) this.west[this.at(Math.round(u) + S0, Math.floor(v) + S0)] = 2;
      else this.north[this.at(Math.floor(u) + S0, Math.round(v) + S0)] = 2;
    }
    for (let k = 0; k < town.works.length; k += 2) this.works.add(this.block(town.works[k]!, town.works[k + 1]!));
    this.fields();
  }

  private at(i: number, j: number): number {
    return Math.max(0, Math.min(SQUARES - 1, j)) * SQUARES + Math.max(0, Math.min(SQUARES - 1, i));
  }
  /** The town's block at a place; −1: none. */
  private block(x: number, z: number): number {
    const { half } = this.town;
    const [i, j] = [Math.floor((x + half) / CITY.blockX), Math.floor((z + half) / CITY.blockZ)];
    return i >= 0 && j >= 0 && i < BLOCKS_X && j < BLOCKS_Z ? j * BLOCKS_X + i : -1;
  }

  /** Blocks of a kilometer cut into fields along the rows of trees that stand there: small ones next to town, whole ones farther out, as round a generated town. */
  private fields(): void {
    const { seed, town, west, north } = this;
    const crops = 0.55;
    /** Edges with trees on the line across a piece, `d` squares from its west (alongZ) or north side. */
    const trees = (i: number, j: number, w: number, h: number, alongZ: boolean, d: number): number => {
      let n = 0;
      for (let s = 0; s < (alongZ ? h : w); s++) if ((alongZ ? west[(j + s) * SQUARES + i + d] : north[(j + d) * SQUARES + i + s]) === 2) n++;
      return n;
    };
    const cut = (r: Draws, i: number, j: number, w: number, h: number): void => {
      const [x, z] = [(i + w / 2 - S0) * E, (j + h / 2 - S0) * E];
      const d = Math.max(Math.abs(x) - (w * E) / 2, Math.abs(z) - (h * E) / 2) - town.half;
      const near = d < FIELDS.near ? 0 : d < FIELDS.middle ? 1 : 2;
      const zone = near < 2 && noiseAt(seed ^ 5, x / 1100, z / 1100) < -1 + 2 * FIELDS.sharp ? near + 1 : near;
      const most = (r.of(FIELDS.sizes[zone]!) * 1.15e4) / E ** 2;
      // The best line to cut along: one with trees, else near the middle of the longer side.
      let best = { score: -Infinity, alongZ: true, at: 0, trees: 0 };
      for (const alongZ of [true, false]) {
        const [long, across] = alongZ ? [w, h] : [h, w];
        for (let k = 1; k < long; k++) {
          const t = trees(i, j, w, h, alongZ, k);
          const score = (t ? 1 + (2.2 * t) / across : 0) + 1.4 * Math.min(1, long / across) - 1.6 * Math.abs(k / long - 0.5) - (k === 1 || k === long - 1 ? (long > 3 ? 0.6 : 0) : 0) + r.in(0, 0.3);
          if (score > best.score) best = { score, alongZ, at: k, trees: t };
        }
      }
      if (best.at && (w * h > most || (best.trees > 0 && w * h > 2))) {
        const { alongZ, at } = best;
        cut(r, i, j, alongZ ? at : w, alongZ ? h : at);
        cut(r, alongZ ? i + at : i, alongZ ? j : j + at, alongZ ? w - at : w, alongZ ? h : h - at);
        return;
      }
      const c = crops + 0.2 * noiseAt(seed ^ 6, x / 3500, z / 3500);
      const kind = ORDER[pick(r, zone === 0 ? FIELDS.nearKinds : zone === 1 ? FIELDS.middleKinds : [0.03, 0.97 * (1 - c), ...FIELDS.cropKinds.map((s) => s * c)])]!;
      const byte = groundByte(kind, r.int(0, 7), r.is(0.85) ? h > w : h <= w, r.is(kind === GROUND.wheat ? 0.4 : 0.3));
      const [mw, mn] = [r.is(FIELDS.margin), r.is(FIELDS.margin)];
      for (let b = j; b < j + h; b++)
        for (let a = i; a < i + w; a++) {
          const k = b * SQUARES + a;
          this.byte[k] = byte;
          if (a === i && !west[k] && mw) west[k] = 1;
          if (b === j && !north[k] && mn) north[k] = 1;
        }
    };
    for (let j = 0; j < SQUARES; j += BLOCK) for (let i = 0; i < SQUARES; i += BLOCK) cut(draws(seed, 3, i, j), i, j, Math.min(BLOCK, SQUARES - i), Math.min(BLOCK, SQUARES - j));
  }

  /** What is at a place, before yards, creeks and strips. */
  private land(x: number, z: number): number {
    const { half } = this.town;
    const k = this.block(x, z);
    if (k >= 0) {
      const u = mix(this.seed, 8, k);
      // (An empty lot, or a corner nobody fences off.)
      return groundByte(this.works.has(k) || u % 100 < 35 ? GROUND.rough : GROUND.mowed, (u >>> 8) & 7);
    }
    const byte = this.byte[this.at(Math.floor(x / E) + S0, Math.floor(z / E) + S0)]!;
    // (Its square is grass to the sim, so what is left of it beside the last blocks is grazed.)
    return Math.max(Math.abs(x), Math.abs(z)) < half ? groundByte(GROUND.pasture, (byte >> 3) & 7) : byte;
  }

  /** The ground of tile (i, j) at `side` points a side. */
  tile(i: number, j: number, side: number = GROUND_N): Uint8Array {
    const out = new Uint8Array(side * side);
    const [ox, oz] = [(i - HALF_FAR) * TILE, (j - HALF_FAR) * TILE];
    const p = TILE / side;
    for (let b = 0; b < side; b++) for (let a = 0; a < side; a++) out[b * side + a] = this.land(ox + (a + 0.5) * p, oz + (b + 0.5) * p);
    if (side !== GROUND_N) return out;
    const rough = (k: number) => groundByte(GROUND.rough as GroundKind, mix(this.seed, 9, k) & 7);
    const { half, homes, groves } = this.town;
    wet({ waterway: (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < half + 30 ? 1e3 : this.ways.at(x, z)), creek: () => 1e3 }, ox, oz, out, rough(1));
    // Strips of uncut grass along the lines between fields: wider under trees.
    const strip = (x0: number, z0: number, x1: number, z1: number, byte: number) => {
      const [a0, a1, b0, b1] = [(x0 - ox) / p, (x1 - ox) / p, (z0 - oz) / p, (z1 - oz) / p].map((v) => Math.max(0, Math.min(side, Math.round(v)))) as [number, number, number, number];
      for (let b = b0; b < b1; b++) out.fill(byte, b * side + a0, b * side + a1);
    };
    for (let v = Math.floor(oz / E) - 1; v <= Math.floor((oz + TILE) / E) + 1; v++)
      for (let u = Math.floor(ox / E) - 1; u <= Math.floor((ox + TILE) / E) + 1; u++) {
        const k = this.at(u + S0, v + S0);
        const [x, z] = [u * E, v * E];
        const inTown = (a: number, b: number) => Math.max(Math.abs(a), Math.abs(b)) < half;
        const wide = (m: number) => (m === 2 ? 1.6 * p : 0.5 * p);
        if (this.west[k] && !inTown(x, z + E / 2)) strip(x - wide(this.west[k]!), z, x + wide(this.west[k]!), z + E, rough(k));
        if (this.north[k] && !inTown(x + E / 2, z)) strip(x, z - wide(this.north[k]!), x + E, z + wide(this.north[k]!), rough(k + 7));
      }
    // Nobody plows round the trees of a grove.
    const [far, r] = [12, 7];
    for (let k = 0; k < groves.length; k += 2) {
      const [x, z] = [groves[k]!, groves[k + 1]!];
      if (x > ox - far && x < ox + TILE + far && z > oz - far && z < oz + TILE + far) strip(x - r, z - r, x + r, z + r, rough(3));
    }
    for (const h of homes) if (h.x > ox - 60 && h.x < ox + TILE + 60 && h.z > oz - 60 && h.z < oz + TILE + 60) stampYard(out, ox, oz, h, mix(this.seed, 10, h.id));
    return out;
  }
}

/** A finished part: a tile to 4 m a point, or a row of all tiles to 17 m. */
export type LandPart = { kind: "near"; i: number; j: number; ground: Uint8Array; colors: Uint8Array[] } | { kind: "row"; j: number; colors: Uint8Array[] };

/** All of it, a part at a time, the town's middle first. */
export function* landParts(town: HandTown): Generator<LandPart> {
  const land = new HandLand(town);
  const nearFar = new Map<number, Uint8Array[]>();
  for (let j = FIRST_NEAR; j < FIRST_NEAR + NEAR; j++)
    for (let i = FIRST_NEAR; i < FIRST_NEAR + NEAR; i++) {
      const ground = land.tile(i, j);
      const colors = groundColors(ground);
      nearFar.set(j * FAR + i, colors.slice(FAR_LEVEL));
      yield { kind: "near", i, j, ground, colors };
    }
  const side = GROUND_N >> FAR_LEVEL;
  for (let j = 0; j < FAR; j++) {
    const rows: Uint8Array[] = [];
    for (let i = 0; i < FAR; i++)
      (nearFar.get(j * FAR + i) ?? groundColors(land.tile(i, j, side), side)).forEach((data, k) => {
        const n = side >> k;
        rows[k] ??= new Uint8Array(4 * n * n * FAR);
        for (let b = 0; b < n; b++) rows[k]!.set(data.subarray(4 * b * n, 4 * (b + 1) * n), 4 * (b * n * FAR + i * n));
      });
    yield { kind: "row", j, colors: rows };
  }
}
