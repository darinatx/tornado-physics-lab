/**
 * When a building is looked at again (Spec 03 v2.18, Spec 22 v1.19): once wind and pressure together could break the weakest part it has left,
 * wherever the storm is. Each look says how much the wind may rise first; how fast it and the pressure can is WindRateBound's.
 */
import { BUILDING_WAIT } from "../config/buildings";
import { grown } from "../core/math/grow";
import { isField, type Terrain } from "../core/terrain/roughness";
import { sampleSurfaceInto, SURF, type StormSurface } from "../core/storm/surfaceSample";
import { SPARE_RATE, WindRateBound } from "../core/wind/rateBound";
import type { TornadoState } from "../core/wind/types";

/** For tests (DMG-18, BLDG-32): false looks at every building at every damage step. */
export const WAITING = { on: true };

/** Where the ground's roughness differs between two fields. */
class FreshGround {
  private field: Terrain | null = null;
  private nodes = new Uint8Array(0);
  /** False: they don't cover the same ground, so all of it may differ. */
  between(a: Terrain, b: Terrain): boolean {
    if (!isField(a) || !isField(b) || a.nx !== b.nx || a.nz !== b.nz || a.originX !== b.originX || a.originZ !== b.originZ || a.cell !== b.cell || a.outsideLn !== b.outsideLn) return false;
    this.field = b;
    const { nodes } = this.nodes.length === a.lnZ0.length ? this : (this.nodes = new Uint8Array(a.lnZ0.length), this);
    nodes.fill(0);
    for (let k = 0; k < a.eff.length; k++) {
      const [was, now] = [a.eff[k]!, b.eff[k]!];
      for (let q = 0; q < now.length; q++) if (was[q] !== now[q]) nodes[q] = 1;
    }
    return true;
  }
  /** Does it at (x, z)? */
  at(x: number, z: number): boolean {
    const f = this.field;
    if (!f || !isField(f)) return true;
    const [i, j] = [Math.floor((x - f.originX) / f.cell), Math.floor((z - f.originZ) / f.cell)];
    for (let b = Math.max(j, 0); b <= Math.min(j + 1, f.nz - 1); b++) for (let a = Math.max(i, 0); a <= Math.min(i + 1, f.nx - 1); a++) if (this.nodes[a + b * f.nx]) return true;
    return false;
  }
}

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
  /** By home of a generated town: its place, and how much more its wind may rise during its wait than the wait allows for (m/s; −1: not known). */
  private place = new Float64Array(0);
  private left = new Float32Array(0);
  private storm: StormSurface | null = null;
  private ground: Terrain | null = null;
  private readonly fresh = new FreshGround();

  /** `apart`: a generated town's homes, thousands of them (Spec 03 v2.22): new wind or new ground ends only the waits it could make wrong, and homes looked
   *  at in one step don't all come due in one step again. */
  constructor(count: number, private readonly apart = false) {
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
    if (!this.apart) return;
    this.place = grown(this.place, 2 * count);
    this.left = grown(this.left, count, -1);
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
    const known = this.bound.begin(s, terrain, time);
    const smooth = (known || (this.apart && this.ground !== null)) && !this.bound.jumped;
    // The storm's wind grid is renewed in one step (Spec 11), here and there by more than its passing by explains.
    const grid = s.storm?.grid ?? null;
    if (!smooth || this.again || (!this.apart && grid !== this.grid)) this.due.fill(0);
    else if (this.apart && (grid !== this.grid || terrain !== this.ground)) this.renewed(s.storm ?? null, terrain);
    this.grid = grid;
    this.again = false;
    this.storm = s.storm ?? null;
    this.ground = terrain;
    // (In a wind tunnel the flow is whatever the caller says.)
    this.waits = WAITING.on && this.bound.known && !s.tunnel;
  }

  /** The storm's wind grid, the roughness of the ground or both are new: who still waits, and could it be wrong to? */
  private renewed(storm: StormSurface | null, ground: Terrain): void {
    const { due, left, place, n } = this;
    const rough = ground !== this.ground;
    const all = rough && !this.fresh.between(this.ground!, ground);
    const moved = storm?.grid !== this.storm?.grid;
    if (all || (moved && !(storm && this.storm))) return void due.fill(0);
    for (let i = 0; i < due.length; i++) {
      if (due[i]! <= n) continue;
      const [x, z] = [place[2 * i]!, place[2 * i + 1]!];
      if (moved) {
        sampleSurfaceInto(this.storm!, x, z);
        const [wx, wz] = [SURF.x, SURF.z];
        sampleSurfaceInto(storm!, x, z);
        // (All of it, though the vortex's share of the carried wind is steady, and the wind at a roof is less than at 10 m.)
        left[i]! -= Math.hypot(SURF.x - wx, SURF.z - wz);
      }
      if (left[i]! < 0 || (rough && this.fresh.at(x, z))) due[i] = 0;
    }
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
  looked(i: number, x: number, z: number, deficit: number, apc: number, rise: ((apc: number) => number) | null, far: boolean, reach = 0, id = 0): void {
    this.last[i] = this.n;
    this.out[i] = deficit;
    let k = 1;
    if (this.waits && rise)
      for (const most of BUILDING_WAIT.tries) {
        const add = this.bound.pressureStep(x, z, deficit, most, reach) * SPARE_RATE * most;
        const margin = add < Infinity ? rise(apc + add) : -1;
        if (margin <= 0) continue;
        k = this.bound.wait(x, z, margin / SPARE_RATE, most, far, reach);
        if (this.apart) {
          // (Its own step of the fifteen from then on, whoever else was looked at with it.)
          if (k === BUILDING_WAIT.tries[0]) k -= (((this.n + id) % k) + k) % k;
          this.left[i] = reach ? -1 : margin - this.bound.rise * SPARE_RATE * k;
          this.place[2 * i] = x;
          this.place[2 * i + 1] = z;
        }
        break;
      }
    this.due[i] = this.n + k;
    this.given[i] = k;
  }
}
