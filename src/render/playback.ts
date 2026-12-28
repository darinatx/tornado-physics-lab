/**
 * Bodies drawn smoothly between the sim's states (Spec 06 v1.45, REND-40). New states of flying pieces, vehicles and trees reach the
 * page about 22 times a second (9 at 4×); drawn as they come, everything stands still for several draws and then jumps. Here each
 * body is drawn at the drawn moment of REND-26 (the tornado's), on the straight way between the sim's two states around it, unless
 * that way isn't one the sim could have taken: then at the nearer of the two. Pure (the caller gives the times).
 * Every draw goes through some thousand bodies (REND-46): so by their rows, in the order the sim lists them, not by looking each one
 * up; and a state's poses lie together, for a draw reads only the two states around its moment.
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
  /** Has anything it could be beside moved after sim time `t`? (Asked once a draw.) */
  stirred(t: number): boolean;
  /** Is it, at the pose at `o`, beside something that is drawn at the newest state and moved after sim time `t`? */
  beside(body: K, P: Float64Array, o: number, t: number): boolean;
  /** Raise the pose at `o` of `out`, between those at `a` and `b`, if a corner would go deeper into the ground than at either. */
  offGround?(body: K, P: Float64Array, a: number, b: number, out: Float64Array, o: number): void;
}

export class Playback<K> {
  /** The times of the states kept, by number modulo `kept`. */
  private readonly times: Float64Array;
  private readonly kept: number = DISPLAY.statesKept;
  /** States taken so far. */
  private n = 0;
  /** Each body's row, for those who ask by the body. */
  private readonly rows = new Map<K, number>();
  /** The newest state's bodies in its order, and their rows (as many as there are bodies). */
  private bodies: K[] = [];
  private order = new Int32Array(0);
  /** The same of the state before, to be written over next. */
  private spareBodies: K[] = [];
  private spareOrder = new Int32Array(0);
  /** Per row: its place in the order, and the last call of `state` it was in. */
  private spot = new Int32Array(0);
  private seen = new Float64Array(0);
  private calls = 0;
  private free: number[] = [];
  private room = 0;
  /** Kept × row × 7: the poses. */
  private poses = new Float64Array(0);
  /** Kept × row: may it be drawn between this state and the one before? */
  private open = new Uint8Array(0);
  /** Per row: the first state it was in, and the moment it is drawn at. */
  private first = new Float64Array(0);
  private own = new Float64Array(0);
  /** Per row: where it is drawn now, and how often that has changed. */
  private out = new Float64Array(0);
  private moves = new Uint32Array(0);
  /** Per row: the last state in which it wasn't where it had been, and whether it is drawn there by now (then there is nothing to do). */
  private movedIn = new Float64Array(0);
  private there = new Uint8Array(0);
  private shown = -Infinity;

  constructor(private readonly way: Way<K>) {
    this.times = new Float64Array(this.kept);
  }

  get size(): number {
    return this.rows.size;
  }

  clear(): void {
    this.rows.clear();
    this.bodies.length = 0;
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
    const again = this.n > 0 && t <= last + 1e-9;
    if (again) this.n--;
    const s = this.n % this.kept;
    this.times[s] = t;
    const { rows, bodies: was, order: wasOrder, spareBodies: now } = this;
    const before = (this.n + this.kept - 1) % this.kept;
    const call = ++this.calls;
    let order = this.spareOrder;
    if (order.length < bodies.length) order = new Int32Array(Math.max(64, 2 * bodies.length));
    now.length = bodies.length;
    // (Nearly every body is where it was in the list, or as far along as the last one.)
    let next = 0;
    for (let i = 0; i < bodies.length; i++) {
      const k = bodies[i]!;
      let r: number | undefined;
      if (next < was.length && was[next] === k) r = wasOrder[next++]!;
      else {
        r = rows.get(k);
        if (r !== undefined) next = this.spot[r]! + 1;
      }
      const isNew = r === undefined;
      if (r === undefined) {
        r = this.take();
        rows.set(k, r);
        this.first[r] = this.n;
        this.own[r] = t;
      }
      now[i] = k;
      order[i] = r;
      this.spot[r] = i;
      this.seen[r] = call;
      const at = (s * this.room + r) * N;
      read(k, this.poses, at);
      if (isNew) {
        this.open[s * this.room + r] = 0;
        this.movedIn[r] = this.n;
        this.there[r] = 0;
        continue;
      }
      // (Only one state so far, and it was this one.)
      if (this.first[r]! >= this.n) this.first[r] = this.n;
      const from = (before * this.room + r) * N;
      const known = this.first[r]! < this.n;
      const P = this.poses;
      let same = known && !again;
      for (let c = 0; same && c < N; c++) same = P[at + c] === P[from + c];
      if (same) {
        this.open[s * this.room + r] = 1;
        continue;
      }
      this.movedIn[r] = this.n;
      this.there[r] = 0;
      this.open[s * this.room + r] = known && this.fits(k, from, at, t - this.times[before]!) ? 1 : 0;
    }
    if (rows.size > bodies.length)
      for (let i = 0; i < was.length; i++) {
        const r = wasOrder[i]!;
        if (this.seen[r] === call) continue;
        rows.delete(was[i]!);
        this.free.push(r);
      }
    [this.bodies, this.spareBodies, this.order, this.spareOrder] = [now, was, order, wasOrder];
    was.length = 0;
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
    // (`each` numbers a row, in `lots` lots of all rows.)
    const grow = <T extends Float64Array | Uint8Array | Uint32Array | Int32Array>(a: T, each: number, lots = 1): T => {
      const b = new (a.constructor as new (n: number) => T)(now * each * lots);
      for (let l = 0; l < lots; l++) b.set(a.subarray(l * was * each, (l + 1) * was * each) as never, l * now * each);
      return b;
    };
    this.poses = grow(this.poses, N, this.kept);
    this.open = grow(this.open, 1, this.kept);
    this.spot = grow(this.spot, 1);
    this.seen = grow(this.seen, 1);
    this.first = grow(this.first, 1);
    this.own = grow(this.own, 1);
    this.out = grow(this.out, N);
    this.moves = grow(this.moves, 1);
    this.movedIn = grow(this.movedIn, 1);
    this.there = grow(this.there, 1);
    this.room = now;
    for (let k = now - 1; k > was; k--) this.free.push(k);
    return was;
  }

  /** Place every body for the drawn moment `t` (sim time, s). */
  show(t: number): void {
    const { n, kept, room, times, poses: P, out, own, first, way, there, movedIn, moves, bodies, order } = this;
    if (!n) return;
    const passed = Math.max(0, t - this.shown);
    this.shown = t;
    const newest = n - 1;
    const end = times[newest % kept]!;
    const oldest = Math.max(0, n - kept);
    const stirred = way.stirred(t);
    for (let i = 0; i < bodies.length; i++) {
      const r = order[i]!;
      if (there[r]) continue;
      const k = bodies[i]!;
      moves[r]!++;
      const from = Math.max(first[r]!, oldest);
      // Ahead of the drawn moment (new, or just beside something moving): half as fast until it has caught up; never back.
      let at = Math.max(t, Math.min(own[r]!, end));
      if (own[r]! > t) at = Math.max(t, own[r]! + DISPLAY.catchUp * passed);
      at = Math.min(Math.max(at, times[from % kept]!), end);
      this.place(k, r, from, newest, at);
      if (at < end && stirred && way.beside(k, out, r * N, at)) {
        at = end;
        const o = ((newest % kept) * room + r) * N;
        for (let c = 0; c < N; c++) out[r * N + c] = P[o + c]!;
      }
      own[r] = at;
      if (at >= times[Math.max(movedIn[r]!, oldest) % kept]!) there[r] = 1;
    }
  }

  /** Is it drawn where its newest state has it, and still there? (Also for one there isn't.) */
  settled(k: K): boolean {
    const r = this.rows.get(k);
    return r === undefined || this.there[r] === 1;
  }

  /** The row of the newest state's body `i`: its own until it is gone. */
  row(i: number): number {
    return this.order[i]!;
  }

  /** How often the place has changed where the body in this row is drawn. */
  moved(r: number): number {
    return this.moves[r]!;
  }

  private place(k: K, r: number, from: number, newest: number, at: number): void {
    const { kept, room, times, poses: P, out } = this;
    let j = newest;
    while (j > from && times[(j - 1) % kept]! >= at) j--;
    const b = ((j % kept) * room + r) * N;
    const o = r * N;
    let s = 1;
    let a = b;
    if (j > from) {
      const [t0, t1] = [times[(j - 1) % kept]!, times[j % kept]!];
      s = Math.min(1, Math.max(0, (at - t0) / (t1 - t0)));
      a = (((j - 1) % kept) * room + r) * N;
      if (!this.open[(j % kept) * room + r]) s = s < 0.5 ? 0 : 1;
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
    if (s > 0 && s < 1) this.way.offGround?.(k, P, a, b, out, o);
  }

  /** Where a body is drawn, or false for one there isn't. */
  at(k: K, pos: Vec3, q: [number, number, number, number]): boolean {
    const r = this.rows.get(k);
    if (r === undefined) return false;
    this.pose(r, pos, q);
    return true;
  }

  /** Where the body in this row is drawn. */
  pose(r: number, pos: Vec3, q: [number, number, number, number]): void {
    const { out } = this;
    const o = r * N;
    pos.x = out[o]!;
    pos.y = out[o + 1]!;
    pos.z = out[o + 2]!;
    q[0] = out[o + 3]!;
    q[1] = out[o + 4]!;
    q[2] = out[o + 5]!;
    q[3] = out[o + 6]!;
  }
}
