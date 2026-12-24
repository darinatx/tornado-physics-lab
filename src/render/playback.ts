/**
 * Bodies drawn smoothly between the sim's states (Spec 06 v1.45, REND-40). New states of flying pieces, vehicles and trees reach the
 * page about 22 times a second (9 at 4×); drawn as they come, everything stands still for several draws and then jumps. Here each
 * body is drawn at the drawn moment of REND-26 (the tornado's), on the straight way between the sim's two states around it, unless
 * that way isn't one the sim could have taken: then at the nearer of the two. Pure (the caller gives the times).
 */
import { DISPLAY } from "../config/render";
import type { Vec3 } from "../core/math/vec";
import { JUMP } from "./displaySmoother";

/** Position and turn (x, y, z, qx, qy, qz, qw). */
const N = 7;

/** What a body's way between two states may not do. */
export interface Way<K> {
  /** May it be drawn anywhere on the straight way from one state to the next? (`P`: poses, 7 numbers each, at `a` and at `b`.) */
  clear(body: K, P: Float64Array, a: number, b: number): boolean;
  /** Is it, at the pose at `o`, beside something that is drawn at the newest state and moved after sim time `t`? */
  beside(body: K, P: Float64Array, o: number, t: number): boolean;
}

export class Playback<K> {
  /** The times of the states kept, by number modulo `kept`. */
  private readonly times: Float64Array;
  private readonly kept: number = DISPLAY.statesKept;
  /** States taken so far. */
  private n = 0;
  private rows = new Map<K, number>();
  private free: number[] = [];
  private room = 0;
  /** Row × kept × 7: the poses. */
  private poses = new Float64Array(0);
  /** Row × kept: may it be drawn between this state and the one before? */
  private open = new Uint8Array(0);
  /** Per row: the first state it was in, and the moment it is drawn at. */
  private first = new Float64Array(0);
  private own = new Float64Array(0);
  /** Per row: where it is drawn now. */
  private out = new Float64Array(0);
  private shown = -Infinity;

  constructor(private readonly way: Way<K>) {
    this.times = new Float64Array(this.kept);
  }

  get size(): number {
    return this.rows.size;
  }

  clear(): void {
    this.rows.clear();
    this.free = [];
    for (let r = this.room - 1; r >= 0; r--) this.free.push(r);
    this.n = 0;
    this.shown = -Infinity;
  }

  /** A new state of the sim at time `t`: the bodies there are, and each one's pose. */
  state(t: number, bodies: readonly K[], read: (body: K, P: Float64Array, o: number) => void): void {
    const last = this.n ? this.times[(this.n - 1) % this.kept]! : -Infinity;
    if (t < last - 1e-9 || t > last + JUMP) this.clear();
    // (The same time again: paused, or changed by hand. Its latest state.)
    else if (t <= last + 1e-9) this.n--;
    const s = this.n % this.kept;
    this.times[s] = t;
    const { rows } = this;
    const now = new Map<K, number>();
    for (const k of bodies) {
      let r = rows.get(k);
      const isNew = r === undefined;
      if (r === undefined) {
        r = this.take();
        this.first[r] = this.n;
        this.own[r] = t;
      } else rows.delete(k);
      now.set(k, r);
      const at = (r * this.kept + s) * N;
      read(k, this.poses, at);
      if (isNew) {
        this.open[r * this.kept + s] = 0;
        continue;
      }
      // (Only one state so far, and it was this one.)
      if (this.first[r]! >= this.n) this.first[r] = this.n;
      const before = (r * this.kept + ((this.n + this.kept - 1) % this.kept)) * N;
      this.open[r * this.kept + s] = this.first[r]! < this.n && this.fits(k, before, at, t - this.times[(this.n + this.kept - 1) % this.kept]!) ? 1 : 0;
    }
    for (const r of rows.values()) this.free.push(r);
    this.rows = now;
    this.n++;
  }

  private fits(k: K, a: number, b: number, dt: number): boolean {
    const P = this.poses;
    const [x, y, z] = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!];
    const d2 = x * x + y * y + z * z;
    let turn = 0;
    for (let i = 3; i < N; i++) turn += P[a + i]! * P[b + i]!;
    // Hardly moved or turned: nothing to cross.
    if (d2 < DISPLAY.still ** 2 && Math.abs(turn) > 1 - 1e-6) return true;
    if (d2 > (DISPLAY.fastest * dt + DISPLAY.still) ** 2) return false;
    return this.way.clear(k, P, a, b);
  }

  private take(): number {
    const r = this.free.pop();
    if (r !== undefined) return r;
    const [was, now] = [this.room, Math.max(64, 2 * this.room)];
    const grow = <T extends Float64Array | Uint8Array>(a: T, each: number): T => {
      const b = new (a.constructor as new (n: number) => T)(now * each);
      b.set(a as never);
      return b;
    };
    this.poses = grow(this.poses, this.kept * N);
    this.open = grow(this.open, this.kept);
    this.first = grow(this.first, 1);
    this.own = grow(this.own, 1);
    this.out = grow(this.out, N);
    this.room = now;
    for (let k = now - 1; k > was; k--) this.free.push(k);
    return was;
  }

  /** Place every body for the drawn moment `t` (sim time, s). */
  show(t: number): void {
    const { n, kept, times, poses: P, out, own, first, way } = this;
    if (!n) return;
    const passed = Math.max(0, t - this.shown);
    this.shown = t;
    const newest = n - 1;
    const end = times[newest % kept]!;
    const oldest = Math.max(0, n - kept);
    for (const [k, r] of this.rows) {
      const from = Math.max(first[r]!, oldest);
      // Ahead of the drawn moment (new, or just beside something moving): half as fast until it has caught up; never back.
      let at = Math.max(t, Math.min(own[r]!, end));
      if (own[r]! > t) at = Math.max(t, own[r]! + DISPLAY.catchUp * passed);
      at = Math.min(Math.max(at, times[from % kept]!), end);
      this.place(r, from, newest, at);
      if (at < end && way.beside(k, out, r * N, at)) {
        at = end;
        const o = (r * kept + (newest % kept)) * N;
        for (let i = 0; i < N; i++) out[r * N + i] = P[o + i]!;
      }
      own[r] = at;
    }
  }

  private place(r: number, from: number, newest: number, at: number): void {
    const { kept, times, poses: P, out } = this;
    let j = newest;
    while (j > from && times[(j - 1) % kept]! >= at) j--;
    const b = (r * kept + (j % kept)) * N;
    const o = r * N;
    let s = 1;
    let a = b;
    if (j > from) {
      const [t0, t1] = [times[(j - 1) % kept]!, times[j % kept]!];
      s = Math.min(1, Math.max(0, (at - t0) / (t1 - t0)));
      a = (r * kept + ((j - 1) % kept)) * N;
      if (!this.open[r * kept + (j % kept)]) s = s < 0.5 ? 0 : 1;
    }
    for (let i = 0; i < 3; i++) out[o + i] = P[a + i]! + (P[b + i]! - P[a + i]!) * s;
    // The shorter way round.
    let dot = 0;
    for (let i = 3; i < N; i++) dot += P[a + i]! * P[b + i]!;
    const w = dot < 0 ? -s : s;
    let len = 0;
    for (let i = 3; i < N; i++) {
      const v = P[a + i]! * (1 - s) + P[b + i]! * w;
      out[o + i] = v;
      len += v * v;
    }
    const f = 1 / Math.sqrt(len || 1);
    for (let i = 3; i < N; i++) out[o + i]! *= f;
  }

  /** Where a body is drawn, or false for one there isn't. */
  at(k: K, pos: Vec3, q: [number, number, number, number]): boolean {
    const r = this.rows.get(k);
    if (r === undefined) return false;
    const { out } = this;
    const o = r * N;
    pos.x = out[o]!;
    pos.y = out[o + 1]!;
    pos.z = out[o + 2]!;
    for (let i = 0; i < 4; i++) q[i] = out[o + 3 + i]!;
    return true;
  }
}
