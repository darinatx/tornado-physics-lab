/**
 * What the storm record keeps of every piece of debris (Spec 16, REP-20): a row of numbers each, by the piece's id, in pages that are made as ids
 * come up. An object each would take two and a half times the room, and a long path sheds a million of them (Spec 24, Cost).
 */
import type { DebrisFate, DebrisRecordEntry } from "./stormRecord";

const PAGE = 4096;
/** Numbers a row holds: mass, real pieces, launch (time, x, z), greatest height, end (x, z, time). */
const ROW = 9;
const [MASS, REAL, T, X, Z, TOP, END_X, END_Z, END_T] = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
const FATES: readonly DebrisFate[] = ["flying", "landed", "lofted", "leftMap", "removed"];
const ALOFT_ENDS = ["returned", "leftMap", "untracked"] as const;

interface Page {
  num: Float64Array | Float32Array;
  /** Building it came from. */
  source: Int32Array;
  /** Its kind's number in `kinds`, and 1 more; 0: no such piece. */
  kind: Uint16Array;
  /** Fate, and 8 if it was ever lofted, and 16 times how its time aloft ended. */
  fate: Uint8Array;
}

export class PieceLog {
  private readonly pages: (Page | undefined)[] = [];
  private readonly kinds: string[] = [];
  private readonly kindNo = new Map<string, number>();
  private page!: Page;
  private k = 0;

  /** `short`: numbers to seven figures (2 mm at 25 km from the path's middle), in half the room: a generated town's, whose storm may shed two million. */
  constructor(private readonly short = false) {}

  /** This piece's row, or null. One is looked at at a time: the next call moves this one on. */
  get(id: number): this | null {
    const page = this.pages[Math.floor(id / PAGE)];
    const k = id % PAGE;
    if (!page || !page.kind[k]) return null;
    [this.page, this.k] = [page, k];
    return this;
  }

  add(e: DebrisRecordEntry): this {
    const n = Math.floor(e.id / PAGE);
    const page = (this.pages[n] ??= { num: new (this.short ? Float32Array : Float64Array)(ROW * PAGE), source: new Int32Array(PAGE), kind: new Uint16Array(PAGE), fate: new Uint8Array(PAGE) });
    [this.page, this.k] = [page, e.id % PAGE];
    let kind = this.kindNo.get(e.kind);
    if (kind === undefined) this.kindNo.set(e.kind, (kind = this.kinds.push(e.kind)));
    page.kind[this.k] = kind;
    page.source[this.k] = e.source;
    page.fate[this.k] = 0;
    page.num.set([e.mass, e.represents, e.t, e.x, e.z, e.maxHeight, e.endX, e.endZ, e.endT], ROW * this.k);
    this.fate = e.fate;
    return this;
  }

  get maxHeight(): number {
    return this.page.num[ROW * this.k + TOP]!;
  }
  set maxHeight(v: number) {
    this.page.num[ROW * this.k + TOP] = v;
  }
  get fate(): DebrisFate {
    return FATES[this.page.fate[this.k]! & 7]!;
  }
  set fate(v: DebrisFate) {
    this.page.fate[this.k] = (this.page.fate[this.k]! & ~7) | FATES.indexOf(v);
  }
  /** It went into the storm; `end`: and how that ended (null: it is up there). */
  aloft(end: DebrisRecordEntry["aloftEnd"] | null): void {
    this.page.fate[this.k] = (this.page.fate[this.k]! & 7) | 8 | (end ? 16 * (ALOFT_ENDS.indexOf(end) + 1) : 0);
  }
  /** Where and when it came to rest, or left. */
  end(x: number, z: number, t: number): void {
    const { num } = this.page;
    const o = ROW * this.k;
    [num[o + END_X], num[o + END_Z], num[o + END_T]] = [x, z, t];
  }

  /** All of them as the record gives them, by id. */
  entries(): DebrisRecordEntry[] {
    const out: DebrisRecordEntry[] = [];
    this.pages.forEach((page, n) => {
      if (!page) return;
      for (let k = 0; k < PAGE; k++) {
        if (!page.kind[k]) continue;
        const v = (c: number) => page.num[ROW * k + c]!;
        const f = page.fate[k]!;
        const end = ALOFT_ENDS[(f >> 4) - 1];
        out.push({
          id: n * PAGE + k, kind: this.kinds[page.kind[k]! - 1]!, source: page.source[k]!, mass: v(MASS), represents: v(REAL), t: v(T), x: v(X), z: v(Z), maxHeight: v(TOP),
          fate: FATES[f & 7]!, endX: v(END_X), endZ: v(END_Z), endT: v(END_T), ...(f & 8 ? { lofted: true } : {}), ...(end ? { aloftEnd: end } : {}),
        });
      }
    });
    return out;
  }
}
