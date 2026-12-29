/**
 * Which tiles of a generated town the sim needs now (Spec 24, Slice C): those the storm's reach touches, and those under anything flying low
 * enough to come down there. It goes by the run's own state at a damage step, never by the clock, so that every run of a seed is the same.
 */
import { DAMAGE_RANGE_RMAX } from "../../config/buildings";
import { TILE, TOWN_TILES } from "../../config/towns";
import type { DebrisField } from "../../core/debris/field";
import { hotZoneWorld } from "../../core/storm/surfaceSample";
import type { Terrain } from "../../core/terrain/roughness";
import type { TornadoState } from "../../core/wind/types";
import type { World } from "../world";
import { TownHome } from "./home";
import type { TownTile, WholeTown } from "./whole";

/** What the storm's wind can damage, as circles: the damage range, and its hot zone if it has one. */
export function reachOf(s: TornadoState): { x: number; z: number; r: number }[] {
  const hot = hotZoneWorld(s.storm);
  return [{ ...s.center, r: DAMAGE_RANGE_RMAX * s.rMax }, ...(hot ? [hot] : [])];
}

export class TilesComing {
  /** The number in the list of joined tiles, by tile key. */
  private readonly at = new Map<number, number>();
  private looks = 0;
  private turn = 0;
  /** Homes made ready before their tile joins, by tile key; the last is `making`'s, a few at a time. */
  private readonly ready = new Map<number, TownHome[]>();

  /** `keep`: tests, see SimConfig.keepTiles. */
  constructor(
    private readonly town: WholeTown,
    private readonly world: World,
    private readonly keep?: "parts" | "all",
  ) {}

  /** The keys of tiles within r m of (x, z). */
  private touch(x: number, z: number, r: number, out: Set<number>): void {
    const { x0, z0 } = this.town;
    const a = this.town.at(x - r, z - r);
    const b = this.town.at(x + r, z + r);
    for (let j = a.j; j <= b.j; j++)
      for (let i = a.i; i <= b.i; i++) {
        const k = this.town.key(i, j);
        if (k < 0 || out.has(k)) continue;
        const dx = Math.max(x0 + i * TILE - x, x - x0 - (i + 1) * TILE, 0);
        const dz = Math.max(z0 + j * TILE - z, z - z0 - (j + 1) * TILE, 0);
        if (dx * dx + dz * dz <= r * r) out.add(k);
      }
  }

  /** The tiles within `more` m of what the storm's wind reaches. */
  private reached(s: TornadoState, more: number, out = new Set<number>()): Set<number> {
    for (const c of reachOf(s)) this.touch(c.x, c.z, c.r + more, out);
    return out;
  }

  /** The tiles under what flies low, and round what drives or rolls; `quick`: those of them where something moves in earnest. */
  private under(debris: DebrisField): { all: Set<number>; quick: Set<number> } {
    const { low, side, slow } = TOWN_TILES;
    const [all, quick] = [new Set<number>(), new Set<number>()];
    for (const p of debris.pieces) if (!p.resting && p.pos.y < low) this.touch(p.pos.x, p.pos.z, side, p.vel.x ** 2 + p.vel.y ** 2 + p.vel.z ** 2 < slow * slow ? all : quick);
    for (const p of debris.aloft) if (p.pos.y < low && !p.held) this.touch(p.pos.x, p.pos.z, side, quick);
    const V = this.world.vehicles;
    if (V) for (const i of V.gone) if (V.states[i]!.moving) this.touch(V.states[i]!.pos[0], V.states[i]!.pos[2], side, quick);
    // A home there was hit all the same.
    this.world.tiles.forEach((t, n) => {
      if (t.left && this.world.hit(n)) quick.add(this.town.key(t.i, t.j));
    });
    for (const k of quick) all.add(k);
    return { all, quick };
  }

  /** One damage step (`now`: also what is only looked at now and then). Lets in what is needed, in order of the tiles' numbers, and leaves behind what isn't. */
  step(s: TornadoState, terrain: Terrain, debris: DebrisField, now = false): void {
    const due = this.reached(s, TOWN_TILES.ahead);
    const look = now || this.looks++ % TOWN_TILES.pieceEvery === 0;
    const low = look ? this.under(debris) : null;
    if (low) for (const k of low.all) if (low.quick.has(k) || !this.at.has(k)) due.add(k);
    for (const k of [...due].sort((a, b) => a - b)) this.need(k, s);
    if (!low || this.keep === "all") return;
    // (Each tile in its turn, by its number, so that it doesn't matter which others are there.)
    const turn = this.turn++ % TOWN_TILES.leaveEvery;
    const near = this.reached(s, TOWN_TILES.behind);
    this.world.tiles.forEach((t, n) => {
      const k = this.town.key(t.i, t.j);
      if (k % TOWN_TILES.leaveEvery !== turn) return;
      if (t.left || (!near.has(k) && !low.quick.has(k) && this.world.quiet(n, s, terrain))) this.world.leave(n, !this.keep);
    });
  }

  /** The tile of this key is needed: it joins, or comes back. */
  need(k: number, s: TornadoState): void {
    const n = this.at.get(k);
    if (n !== undefined) return this.world.back(n, s);
    this.at.set(k, this.world.tiles.length);
    const t = this.town.tile(k % this.town.n, Math.floor(k / this.town.n));
    const homes = this.ready.get(k) ?? [];
    this.ready.delete(k);
    this.make(t, homes, Infinity);
    this.world.join(t, homes);
  }

  /** Tests (TOWN-22): these tiles are there from the start, in this order, and left to themselves until the storm needs them. */
  beforehand(list: readonly (readonly [number, number])[], s: TornadoState): void {
    for (const [i, j] of list) {
      this.need(this.town.key(i, j), s);
      this.world.leave(this.world.tiles.length - 1, !this.keep);
    }
  }

  /** Make up to `most` more of a tile's homes. */
  private make(t: TownTile, homes: TownHome[], most: number): void {
    for (const h of t.homes.slice(homes.length, homes.length + most)) homes.push(new TownHome(h, this.town.plan.number).ready());
  }

  /** Lay out a tile the storm will soon reach (or have `ask` do it), or make some of its homes; false if there is none to do. (Whether it is done
   *  early changes nothing.) */
  prepare(s: TornadoState, ask?: (key: number) => void): boolean {
    let best = -1;
    let least = Infinity;
    for (const k of this.reached(s, TOWN_TILES.ahead + TOWN_TILES.prepare)) {
      const had = this.ready.get(k);
      if (this.at.has(k) || (had && this.town.has(k) && had.length === this.town.tile(k % this.town.n, Math.floor(k / this.town.n)).homes.length)) continue;
      const dx = this.town.x0 + ((k % this.town.n) + 0.5) * TILE - s.center.x - s.velocity.x * 10;
      const dz = this.town.z0 + (Math.floor(k / this.town.n) + 0.5) * TILE - s.center.z - s.velocity.z * 10;
      const d = dx * dx + dz * dz;
      if (d < least) [least, best] = [d, k];
    }
    if (best < 0) return false;
    const laid = this.town.has(best);
    if (!laid && ask) {
      ask(best);
      return false;
    }
    const t = this.town.tile(best % this.town.n, Math.floor(best / this.town.n));
    let homes = this.ready.get(best);
    if (!homes) this.ready.set(best, (homes = []));
    // (Laying it out was enough for one step.)
    if (laid) this.make(t, homes, TOWN_TILES.homes);
    return true;
  }
}
