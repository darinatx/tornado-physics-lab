/**
 * Which tiles of a generated town are drawn, how, and which are wanted next (Spec 24, Slice C; REND-50). Pure: no Three.js, no threads.
 */
import { TOWN_VIEW } from "../config/render";
import { TILE } from "../config/towns";

/** The town's tiles: n × n of them, `TILE` m a side, from (x0, z0). */
export interface TileGrid {
  x0: number;
  z0: number;
  n: number;
}
export interface TileEye {
  x: number;
  y: number;
  z: number;
  /** From how far on simple shapes do (m). */
  far: number;
}
/** Is any of what stands on this rectangle in view? It is a tile, or one cell of it. */
export type InView = (x0: number, z0: number, x1: number, z1: number, tile: Tile, cell?: number) => boolean;

/** How far something of a tile or block is on its way. */
export const NONE = 0;
export const ASKED = 1;
export const READY = 2;
type Stage = typeof NONE | typeof ASKED | typeof READY;

/** How a cell is drawn: with parked cars in full (`NEAR`) or without. */
export const NOT = 0;
export const SIMPLE = 1;
export const FULL = 2;
export const NEAR = 3;

export interface Tile {
  i: number;
  j: number;
  block: Block;
  /** Its parts in full. (Its simple shapes are its block's.) */
  full: Stage;
  /** Its nearest point's distance from the camera (m), and whether it's in view. */
  d: number;
  seen: boolean;
  /** It has joined the sim, whose own layers draw its trees, poles and cars, and the homes something has happened to. */
  live: boolean;
  /** As what each of its cells is drawn now, row by row. */
  draw: Uint8Array;
}
/** Tiles whose simple shapes are made, kept and given up together, and drawn a run of cells at a time. */
export interface Block {
  bi: number;
  bj: number;
  /** Its tiles row by row, those within reach. */
  tiles: (Tile | null)[];
  simple: Stage;
}

/** Cells in a tile. */
export const CELLS = TOWN_VIEW.cells ** 2;
const CELL = TILE / TOWN_VIEW.cells;
/** Which cell of its tile a place is in, given from the tile's middle (m). */
export function cellOf(dx: number, dz: number): number {
  const n = TOWN_VIEW.cells;
  const at = (d: number) => Math.max(0, Math.min(n - 1, Math.floor(d / CELL + n / 2)));
  return at(dx) + n * at(dz);
}
/** The middle of a cell, from its tile's. */
export const cellMiddle = (c: number): { x: number; z: number } => ({ x: ((c % TOWN_VIEW.cells) + 0.5) * CELL - TILE / 2, z: (Math.floor(c / TOWN_VIEW.cells) + 0.5) * CELL - TILE / 2 });

/** The cells of these tiles drawn so, counted through all of them, as runs [from, to): each is one draw. */
export function runsOf(tiles: readonly (Tile | null)[], how: (d: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  tiles.forEach((tile, k) => {
    if (!tile?.seen) return;
    for (let c = 0; c < CELLS; c++) {
      if (!how(tile.draw[c]!)) continue;
      const at = k * CELLS + c;
      const last = out.at(-1);
      if (last?.[1] === at) last[1]++;
      else out.push([at, at + 1]);
    }
  });
  return out;
}

/** What to lay out next. */
export type Want = { kind: "block"; block: Block } | { kind: "full"; tile: Tile };

/** Made in full only when nearer than the limit by this share of it. */
const MARGIN = 0.05;

export class TileField {
  readonly tiles = new Map<number, Tile>();
  readonly blocks = new Map<number, Block>();
  /** Where the camera was when the tiles round it were last listed. */
  private at: TileEye | null = null;
  private eye: TileEye = { x: 0, y: 0, z: 0, far: 0 };

  constructor(readonly grid: TileGrid) {}

  /** Nothing is made any more: a lost graphics context. */
  forget(): void {
    this.tiles.clear();
    this.blocks.clear();
    this.at = null;
  }
  tileAt(i: number, j: number): Tile | undefined {
    return this.tiles.get(i + j * this.grid.n);
  }
  blockAt(bi: number, bj: number): Block | undefined {
    return this.blocks.get(bi + bj * this.grid.n);
  }

  /** The tiles round this eye, as they are to be drawn in this very picture. `live`: the sim's own. Returns what was given up. */
  update(eye: TileEye, inView: InView, live: (i: number, j: number) => boolean = () => false): { blocks: Block[]; full: Tile[] } {
    const { tiles, blocks, grid } = this;
    const { reach, keep, step, block: B } = TOWN_VIEW;
    const gone: { blocks: Block[]; full: Tile[] } = { blocks: [], full: [] };
    this.eye = { ...eye };
    const off = (at: number, from: number, size: number) => Math.max(0, from - at, at - from - size);
    const away = (i: number, j: number) => Math.hypot(off(eye.x, grid.x0 + i * TILE, TILE), eye.y, off(eye.z, grid.z0 + j * TILE, TILE));
    for (const [key, t] of tiles) {
      t.d = away(t.i, t.j);
      if (t.d <= reach + keep) continue;
      if (t.full !== NONE) gone.full.push(t);
      tiles.delete(key);
      const b = t.block;
      b.tiles[(t.i % B) + B * (t.j % B)] = null;
      if (b.tiles.some(Boolean)) continue;
      if (b.simple !== NONE) gone.blocks.push(b);
      blocks.delete(b.bi + b.bj * grid.n);
    }
    if (!this.at || Math.hypot(eye.x - this.at.x, eye.y - this.at.y, eye.z - this.at.z) > step) {
      this.at = { ...eye };
      const r = reach + step;
      const to = (v: number) => Math.max(0, Math.min(grid.n - 1, Math.floor(v / TILE)));
      for (let j = to(eye.z - r - grid.z0); j <= to(eye.z + r - grid.z0); j++)
        for (let i = to(eye.x - r - grid.x0); i <= to(eye.x + r - grid.x0); i++) {
          const key = i + j * grid.n;
          if (tiles.has(key)) continue;
          const d = away(i, j);
          if (d > r) continue;
          const [bi, bj] = [Math.floor(i / B), Math.floor(j / B)];
          const name = bi + bj * grid.n;
          const block = blocks.get(name) ?? blocks.set(name, { bi, bj, tiles: Array<Tile | null>(B * B).fill(null), simple: NONE }).get(name)!;
          const t: Tile = { i, j, block, full: NONE, d, seen: false, live: false, draw: new Uint8Array(CELLS) };
          block.tiles[(i % B) + B * (j % B)] = t;
          tiles.set(key, t);
        }
    }
    for (const t of tiles.values()) {
      const [x0, z0] = [grid.x0 + t.i * TILE, grid.z0 + t.j * TILE];
      t.live = live(t.i, t.j);
      t.seen = t.d <= reach && inView(x0, z0, x0 + TILE, z0 + TILE, t);
      if (t.full !== NONE && t.d > eye.far) {
        t.full = NONE;
        gone.full.push(t);
      }
      const simple = t.block.simple === READY ? SIMPLE : NOT;
      t.draw.fill(!t.seen ? NOT : simple);
      // (A far tile is drawn whole: its shapes cost less than one more draw.)
      if (!t.seen || t.full !== READY) continue;
      for (let c = 0; c < CELLS; c++) {
        const m = cellMiddle(c);
        const [x, z] = [x0 + TILE / 2 + m.x - CELL / 2, z0 + TILE / 2 + m.z - CELL / 2];
        const d = Math.hypot(off(eye.x, x, CELL), eye.y, off(eye.z, z, CELL));
        t.draw[c] = !inView(x, z, x + CELL, z + CELL, t, c) ? NOT : d <= TOWN_VIEW.cars ? NEAR : d <= eye.far ? FULL : simple;
      }
    }
    return gone;
  }

  /** What is wanted most, marked as asked for: the simple shapes of what is in view, nearest first, near tiles in full, then what isn't in view. */
  next(): Want | null {
    const { eye } = this;
    let best: Want | null = null;
    let least = Infinity;
    const look = (want: Want, score: number) => {
      if (score < least) [best, least] = [want, score];
    };
    for (const b of this.blocks.values()) {
      if (b.simple !== NONE) continue;
      let [d, seen] = [Infinity, false];
      for (const t of b.tiles) {
        if (!t) continue;
        d = Math.min(d, t.d);
        seen ||= t.seen;
      }
      look({ kind: "block", block: b }, seen ? d : 1e6 + d);
    }
    for (const t of this.tiles.values()) if (t.full === NONE && t.d < (1 - MARGIN) * eye.far) look({ kind: "full", tile: t }, (t.seen ? 0 : 1e6) + t.d + TOWN_VIEW.fullAfter);
    const w = best as Want | null;
    if (w?.kind === "block") w.block.simple = ASKED;
    else if (w) w.tile.full = ASKED;
    return w;
  }
}
