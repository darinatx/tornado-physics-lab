/**
 * When a building is looked at again (Spec 03 v2.18, Spec 22 v1.19): once wind and pressure together could break the weakest part it has left,
 * wherever the storm is. Each look says how much the wind may rise first; how fast it and the pressure can is WindRateBound's.
 */
import { BUILDING_WAIT } from "../config/buildings";
import { grown } from "../core/math/grow";
import type { Terrain } from "../core/terrain/roughness";
import { SPARE_RATE, WindRateBound } from "../core/wind/rateBound";
import type { TornadoState } from "../core/wind/types";

/** For tests (DMG-18, BLDG-32): false looks at every building at every damage step. */
export const WAITING = { on: true };

export class BuildingWait {
  private readonly bound = new WindRateBound(BUILDING_WAIT.rateFloor);
  /** Damage steps so far. */
  private n = 0;
  /** By building: the step of its next look, of its last one (−1: none that its inside pressure can go on from), and the pressure deficit outside then (Pa). */
  private due: Int32Array;
  /** The steps its last look gave it. */
  private given: Uint8Array;
  private last: Int32Array;
  private out: Float64Array;
  private grid: unknown = null;
  private again = true;
  private waits = false;
  /** Looks so far (for tests and measurements). */
  looks = 0;

  constructor(count: number) {
    this.due = new Int32Array(count);
    this.given = new Uint8Array(count);
    this.last = new Int32Array(count).fill(-1);
    this.out = new Float64Array(count);
  }

  /** There are `count` buildings now (Spec 24: a tile joined). */
  grow(count: number): void {
    this.due = grown(this.due, count);
    this.given = grown(this.given, count);
    this.last = grown(this.last, count, -1);
    this.out = grown(this.out, count);
  }

  /** Was its last look one after which it can be left alone for the longest there is? */
  long(i: number): boolean {
    return this.given[i]! >= BUILDING_WAIT.tries[0];
  }

  /** Is it nobody's for now: far from the storm, its inside pressure standing still? */
  isAway(i: number): boolean {
    return this.last[i]! < 0;
  }

  /** A damage step begins. */
  begin(s: TornadoState, terrain: Terrain, time: number): void {
    this.n++;
    const smooth = this.bound.begin(s, terrain, time) && !this.bound.jumped;
    // The storm's wind grid is renewed in one step (Spec 11), here and there by more than its passing by explains.
    const grid = s.storm?.grid ?? null;
    if (!smooth || this.again || grid !== this.grid) this.due.fill(0);
    this.grid = grid;
    this.again = false;
    // (In a wind tunnel the flow is whatever the caller says.)
    this.waits = WAITING.on && this.bound.known && !s.tunnel;
  }

  /** Is this one still waiting? */
  waiting(i: number): boolean {
    return this.due[i]! > this.n;
  }

  /** Something touched it: look at the next step. */
  wake(i: number): void {
    this.due[i] = 0;
  }

  /** The tornado's settings changed: look at everything. */
  wakeAll(): void {
    this.again = true;
  }

  /** It is someone else's for now (the detail zone's): its inside pressure stands still, and goes on from there. */
  away(i: number): void {
    this.due[i] = 0;
    this.last[i] = -1;
  }

  /** The steps it missed since its last look, this one not counted, and the deficit outside at that look (`from`). */
  missed(i: number): number {
    this.looks++;
    return this.last[i]! < 0 ? 0 : this.n - this.last[i]! - 1;
  }
  from(i: number): number {
    return this.out[i]!;
  }

  /**
   * It was looked at. `rise`: how much the wind may rise (m/s) before anything of it could fail with at most `apc` Pa between inside and outside
   * (null: something is under way, look at the next step). `apc`: now. The place stands for all within `reach` m of it.
   */
  looked(i: number, x: number, z: number, deficit: number, apc: number, rise: ((apc: number) => number) | null, far: boolean, reach = 0): void {
    this.last[i] = this.n;
    this.out[i] = deficit;
    let k = 1;
    if (this.waits && rise)
      for (const most of BUILDING_WAIT.tries) {
        const add = this.bound.pressureStep(x, z, deficit, most, reach) * SPARE_RATE * most;
        const margin = add < Infinity ? rise(apc + add) : -1;
        if (margin <= 0) continue;
        k = this.bound.wait(x, z, margin / SPARE_RATE, most, far, reach);
        break;
      }
    this.due[i] = this.n + k;
    this.given[i] = k;
  }
}
