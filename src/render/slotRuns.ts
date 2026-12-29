/**
 * Slots of one instanced mesh for things whose number of parts changes (Spec 06 v1.48, REND-44): each thing has a run of slots with some
 * room to spare and moves to another when it outgrows it; a run left behind is used again.
 */
import { grown } from "../core/math/grow";

const STEP = 4;

export class SlotRuns {
  private at: Int32Array;
  private has: Int32Array;
  private readonly free = new Map<number, number[]>();
  /** Slots from the first to the end of the last run. */
  end = 0;
  /** Slots in the runs in use. */
  held = 0;

  /** `step`: a run has a multiple of this many slots, and at least that. */
  constructor(
    private things: number,
    private readonly step = STEP,
  ) {
    this.at = new Int32Array(things).fill(-1);
    this.has = new Int32Array(things);
  }

  /** There are `n` things now. */
  grow(n: number): void {
    this.at = grown(this.at, n, -1);
    this.has = grown(this.has, n);
    this.things = n;
  }

  start(i: number): number {
    return this.at[i]!;
  }

  room(i: number): number {
    return this.has[i]!;
  }

  /** Room for `n` parts of thing `i` (and no more than that, if `tight`). Returns the start of the run it left behind (with the room it had),
   *  or null if it stays where it is. */
  fit(i: number, n: number, tight = false): { start: number; room: number } | null {
    const [start, room] = [this.at[i]!, this.has[i]!];
    const need = Math.max(1, Math.ceil(n / this.step)) * this.step;
    if (start >= 0 && n <= room && !(tight && need < room)) return null;
    this.held += need - room;
    const again = this.free.get(need)?.pop();
    this.at[i] = again ?? this.end;
    this.has[i] = need;
    if (again === undefined) this.end += need;
    if (start < 0) return null;
    (this.free.get(room) ?? this.free.set(room, []).get(room)!).push(start);
    return { start, room };
  }

  /** All runs one after the other again, without the ones left behind. `move(from, to, room)` is called for each, in the order of the things. */
  pack(move: (from: number, to: number, room: number) => void): void {
    this.free.clear();
    this.end = 0;
    for (let i = 0; i < this.things; i++) {
      move(this.at[i]!, this.end, this.has[i]!);
      this.at[i] = this.end;
      this.end += this.has[i]!;
    }
  }
}
