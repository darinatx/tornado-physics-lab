/**
 * Which tiles of the look-only city are drawn, and which are made in this draw (Spec 24, REND-50). Pure: no Three.js.
 */
import { CITY_VIEW } from "../config/render";
import { CITY } from "../sim/city";

/** The part of the town that is repeated (m): whole blocks, so that its last street is the next one's first. */
const period = (block: number) => Math.floor(CITY.extent / block) * block;
export const PERIOD = { x0: -CITY.extent / 2, z0: -CITY.extent / 2, x: period(CITY.blockX), z: period(CITY.blockZ) } as const;
/** A tile's size, and the middle of the town's middle one. */
export const TILE = { x: PERIOD.x / CITY_VIEW.split, z: PERIOD.z / CITY_VIEW.split, cx: PERIOD.x0 + PERIOD.x / 2, cz: PERIOD.z0 + PERIOD.z / 2 } as const;
/** The middle of the tile at this place (m). */
export const middleOf = (ix: number, iz: number) => ({ x: TILE.cx + ix * TILE.x, z: TILE.cz + iz * TILE.z });

export interface TileEye {
  x: number;
  y: number;
  z: number;
  /** From how far on simple shapes do (m). */
  far: number;
}
/** Is any of what stands on this rectangle in view? It is a tile of the town's (`slot`), or one cell of it. */
export type InView = (x0: number, z0: number, x1: number, z1: number, slot: number, cell?: number) => boolean;

export interface Tile {
  /** Its place, counted from the town's middle tile: the town itself stands on those from −1 to 1. */
  ix: number;
  iz: number;
  /** Is it made in full? (Its simple shapes are its town's.) */
  full: boolean;
  /** Its nearest point's distance from the camera (m), and whether it's in view. */
  d: number;
  seen: boolean;
  /** As what each of its cells is drawn now, row by row. */
  draw: Uint8Array;
}
/** How a cell is drawn. */
export const NOT = 0;
export const SIMPLE = 1;
export const FULL = 2;
/** Cells in a tile. */
export const CELLS = CITY_VIEW.cells ** 2;
const CELL = { x: TILE.x / CITY_VIEW.cells, z: TILE.z / CITY_VIEW.cells } as const;
/** Which cell of its tile a place is in, given from the tile's middle (m). */
export function cellOf(dx: number, dz: number): number {
  const n = CITY_VIEW.cells;
  const at = (d: number, size: number) => Math.max(0, Math.min(n - 1, Math.floor(d / size + n / 2)));
  return at(dx, CELL.x) + n * at(dz, CELL.z);
}

/** One repeat of the town: its simple shapes are made, kept and given up together, and drawn a run of tiles at a time. */
export interface Town {
  ix: number;
  iz: number;
  /** Its tiles by slot (row by row), those within reach. */
  tiles: (Tile | null)[];
  simple: boolean;
}
/** Which town a tile is in, and its slot there. */
export function townOf(ix: number, iz: number): { ix: number; iz: number; slot: number } {
  const n = CITY_VIEW.split;
  const [tx, tz] = [Math.floor((ix + 1) / n), Math.floor((iz + 1) / n)];
  return { ix: tx, iz: tz, slot: ix + 1 - n * tx + n * (iz + 1 - n * tz) };
}
/** The cells of these tiles drawn as `how`, counted through all of them, as runs [from, to): each is one draw. */
export function runsOf(tiles: readonly (Tile | null)[], how: typeof SIMPLE | typeof FULL): [number, number][] {
  const out: [number, number][] = [];
  tiles.forEach((tile, k) => {
    if (!tile?.seen) return;
    for (let c = 0; c < CELLS; c++) {
      if (tile.draw[c] !== how) continue;
      const at = k * CELLS + c;
      const last = out.at(-1);
      if (last?.[1] === at) last[1]++;
      else out.push([at, at + 1]);
    }
  });
  return out;
}

export interface TileWork {
  /** To make now, and to give up. */
  simple: Town[];
  full: Tile[];
  dropSimple: Town[];
  dropFull: Tile[];
}

/** Again in full only when nearer than the limit by this share of it. */
const MARGIN = 0.05;

export class TileField {
  readonly tiles = new Map<string, Tile>();
  readonly towns = new Map<string, Town>();
  /** Where the camera was when the tiles round it were last listed. */
  private at: TileEye | null = null;

  /** Nothing is made any more: a lost graphics context. */
  forget(): void {
    this.tiles.clear();
    this.towns.clear();
    this.at = null;
  }

  /** The tiles round this eye: every one in view within reach has at least its town's simple shapes made in this draw; others follow, nearest first. */
  update(eye: TileEye, inView: InView): TileWork {
    const { tiles, towns } = this;
    const { reach, keep, step } = CITY_VIEW;
    const work: TileWork = { simple: [], full: [], dropSimple: [], dropFull: [] };
    const awayFrom = (x: number, z: number, size: { x: number; z: number }) =>
      Math.hypot(Math.max(0, Math.abs(x - eye.x) - size.x / 2), eye.y, Math.max(0, Math.abs(z - eye.z) - size.z / 2));
    const away = (ix: number, iz: number) => {
      const m = middleOf(ix, iz);
      return awayFrom(m.x, m.z, TILE);
    };
    for (const [key, t] of tiles) {
      t.d = away(t.ix, t.iz);
      if (t.d <= reach + keep) continue;
      if (t.full) work.dropFull.push(t);
      tiles.delete(key);
      const at = townOf(t.ix, t.iz);
      const home = towns.get(`${at.ix},${at.iz}`)!;
      home.tiles[at.slot] = null;
      if (home.tiles.some(Boolean)) continue;
      if (home.simple) work.dropSimple.push(home);
      towns.delete(`${at.ix},${at.iz}`);
    }
    if (!this.at || Math.hypot(eye.x - this.at.x, eye.y - this.at.y, eye.z - this.at.z) > step) {
      this.at = { ...eye };
      const [nx, nz] = [Math.ceil((reach + step) / TILE.x) + 1, Math.ceil((reach + step) / TILE.z) + 1];
      const [cx, cz] = [Math.round((eye.x - TILE.cx) / TILE.x), Math.round((eye.z - TILE.cz) / TILE.z)];
      for (let iz = cz - nz; iz <= cz + nz; iz++)
        for (let ix = cx - nx; ix <= cx + nx; ix++) {
          // (The town itself is the sim's.)
          if (Math.abs(ix) <= 1 && Math.abs(iz) <= 1) continue;
          const d = away(ix, iz);
          const key = `${ix},${iz}`;
          if (d > reach + step || tiles.has(key)) continue;
          const t: Tile = { ix, iz, full: false, d, seen: false, draw: new Uint8Array(CELLS) };
          tiles.set(key, t);
          const at = townOf(ix, iz);
          const name = `${at.ix},${at.iz}`;
          const home = towns.get(name) ?? towns.set(name, { ix: at.ix, iz: at.iz, tiles: Array<Tile | null>(CITY_VIEW.split ** 2).fill(null), simple: false }).get(name)!;
          home.tiles[at.slot] = t;
        }
    }
    const near: Tile[] = [];
    for (const t of tiles.values()) {
      const m = middleOf(t.ix, t.iz);
      t.seen = t.d <= reach && inView(m.x - TILE.x / 2, m.z - TILE.z / 2, m.x + TILE.x / 2, m.z + TILE.z / 2, townOf(t.ix, t.iz).slot);
      if (t.full ? t.d > eye.far : t.d < (1 - MARGIN) * eye.far) {
        if (t.full) {
          t.full = false;
          work.dropFull.push(t);
        } else near.push(t);
      }
    }
    const wait: { t: Town; d: number }[] = [];
    for (const t of towns.values()) {
      if (t.simple) continue;
      if (t.tiles.some((o) => o?.seen)) work.simple.push(t);
      else wait.push({ t, d: Math.min(...t.tiles.map((o) => o?.d ?? Infinity)) });
    }
    wait.sort((a, b) => a.d - b.d);
    work.simple.push(...wait.slice(0, CITY_VIEW.simple).map((o) => o.t));
    near.sort((a, b) => +b.seen - +a.seen || a.d - b.d);
    work.full.push(...near.slice(0, CITY_VIEW.full));
    for (const t of work.simple) t.simple = true;
    for (const t of work.full) t.full = true;
    for (const t of tiles.values()) {
      // (A far tile is drawn whole: its shapes cost less than one more draw.)
      t.draw.fill(!t.seen ? NOT : SIMPLE);
      if (!t.seen || !t.full) continue;
      const m = middleOf(t.ix, t.iz);
      const { slot } = townOf(t.ix, t.iz);
      for (let c = 0; c < CELLS; c++) {
        const x = m.x + ((c % CITY_VIEW.cells) + 0.5) * CELL.x - TILE.x / 2;
        const z = m.z + (Math.floor(c / CITY_VIEW.cells) + 0.5) * CELL.z - TILE.z / 2;
        t.draw[c] = !inView(x - CELL.x / 2, z - CELL.z / 2, x + CELL.x / 2, z + CELL.z / 2, slot, c) ? NOT : awayFrom(x, z, CELL) <= eye.far ? FULL : SIMPLE;
      }
    }
    return work;
  }
}
