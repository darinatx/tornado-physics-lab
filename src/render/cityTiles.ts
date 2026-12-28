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
/** Is any of this box (x0, z0 to x1, z1, from the ground to `top`) in view? */
export type InView = (x0: number, z0: number, x1: number, z1: number) => boolean;

export interface Tile {
  /** Its place, counted from the town's middle tile: the town itself stands on those from −1 to 1. */
  ix: number;
  iz: number;
  /** What is made of it. */
  simple: boolean;
  full: boolean;
  /** Its nearest point's distance from the camera (m), whether it's in view, and as what it is drawn now. */
  d: number;
  seen: boolean;
  draw: "none" | "simple" | "full";
}

export interface TileWork {
  /** To make now, and to give up. */
  simple: Tile[];
  full: Tile[];
  dropSimple: Tile[];
  dropFull: Tile[];
}

/** Again in full only when nearer than the limit by this share of it. */
const MARGIN = 0.05;

export class TileField {
  readonly tiles = new Map<string, Tile>();
  /** Where the camera was when the tiles round it were last listed. */
  private at: TileEye | null = null;

  /** Nothing is made any more: a lost graphics context. */
  forget(): void {
    this.tiles.clear();
    this.at = null;
  }

  /** The tiles round this eye: every one in view within reach has at least its simple shapes made in this draw; others follow, nearest first. */
  update(eye: TileEye, inView: InView): TileWork {
    const { tiles } = this;
    const { reach, keep, step } = CITY_VIEW;
    const work: TileWork = { simple: [], full: [], dropSimple: [], dropFull: [] };
    const away = (ix: number, iz: number) => {
      const m = middleOf(ix, iz);
      const dx = Math.max(0, Math.abs(m.x - eye.x) - TILE.x / 2);
      const dz = Math.max(0, Math.abs(m.z - eye.z) - TILE.z / 2);
      return Math.hypot(dx, eye.y, dz);
    };
    for (const [key, t] of tiles) {
      t.d = away(t.ix, t.iz);
      if (t.d <= reach + keep) continue;
      if (t.simple) work.dropSimple.push(t);
      if (t.full) work.dropFull.push(t);
      tiles.delete(key);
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
          if (d <= reach + step && !tiles.has(key)) tiles.set(key, { ix, iz, simple: false, full: false, d, seen: false, draw: "none" });
        }
    }
    const wait: Tile[] = [];
    const near: Tile[] = [];
    for (const t of tiles.values()) {
      const m = middleOf(t.ix, t.iz);
      t.seen = t.d <= reach && inView(m.x - TILE.x / 2, m.z - TILE.z / 2, m.x + TILE.x / 2, m.z + TILE.z / 2);
      if (!t.simple) {
        if (t.seen) work.simple.push(t);
        else wait.push(t);
      }
      if (t.full ? t.d > eye.far : t.d < (1 - MARGIN) * eye.far) {
        if (t.full) {
          t.full = false;
          work.dropFull.push(t);
        } else near.push(t);
      }
    }
    wait.sort((a, b) => a.d - b.d);
    work.simple.push(...wait.slice(0, CITY_VIEW.simple));
    near.sort((a, b) => +b.seen - +a.seen || a.d - b.d);
    work.full.push(...near.slice(0, CITY_VIEW.full));
    for (const t of work.simple) t.simple = true;
    for (const t of work.full) t.full = true;
    for (const t of tiles.values()) t.draw = !t.seen ? "none" : t.full ? "full" : "simple";
    return work;
  }
}
