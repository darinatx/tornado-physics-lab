/**
 * Which of a town's buildings changed, and where the storm has been (Spec 08 v1.25): what lets the engines, the
 * roughness field and the main thread's frame read what is new instead of walking the town.
 */

const NONE: readonly number[] = [];

/** Typed buildings are numbered from here on, homes from 0 (Spec 08 v1.35): homes that join while the storm runs move none of their numbers. Far more
 *  than a run can ever have homes. */
export const FIRST_BLOCK = 2 ** 20;

/** The buildings that changed, in the order they did, by their numbers (typed buildings' from `FIRST_BLOCK` on, as impacts number them).
 *  Each reader keeps its own place and may find one that is as it last saw it: it compares. */
export class ChangeLog {
  private readonly log: number[] = [];
  add(i: number): void {
    this.log.push(i);
  }
  /** The place of a reader that has read everything. */
  get end(): number {
    return this.log.length;
  }
  /** Changed since `at`, each once, lowest first (the order the town used to be walked in). */
  since(at: number): readonly number[] {
    if (at >= this.log.length) return NONE;
    return [...new Set(at ? this.log.slice(at) : this.log)].sort((a, b) => a - b);
  }
}

/** The tornado's axis and core radius at each damage step so far. A building's closest approach (Spec 03 DMG-14) is
 *  worked out from it when someone asks, not for every building at every step. */
export class StormPath {
  private a = new Float64Array(3 * 1024);
  /** Steps so far. */
  length = 0;
  private readonly known = new WeakMap<object, { n: number; edge: number }>();

  add(x: number, z: number, rMax: number): void {
    const o = this.length * 3;
    if (o === this.a.length) {
      const wider = new Float64Array(2 * o);
      wider.set(this.a);
      this.a = wider;
    }
    this.a[o] = x;
    this.a[o + 1] = z;
    this.a[o + 2] = rMax;
    this.length++;
  }
  /** The steps from `at` on, as a copy to send. */
  since(at: number): Float64Array {
    return this.a.slice(at * 3, this.length * 3);
  }
  receive(steps: Float64Array): void {
    for (let o = 0; o < steps.length; o += 3) this.add(steps[o]!, steps[o + 1]!, steps[o + 2]!);
  }

  /** The least distance to the core's edge so far (m; negative inside, +∞ before any), from a building's outline
   *  `reach` m around its middle. */
  edge(b: { x: number; z: number }, reach = 0): number {
    let k = this.known.get(b);
    if (!k) this.known.set(b, (k = { n: 0, edge: Infinity }));
    let { edge } = k;
    const { a } = this;
    for (let o = k.n * 3; o < this.length * 3; o += 3) {
      const dx = b.x - a[o]!;
      const dz = b.z - a[o + 1]!;
      // Too far to lower it, by squares (with room for rounding): nearly every step.
      const most = edge + a[o + 2]! + reach;
      if (most <= 0 || dx * dx + dz * dz > most * most * (1 + 1e-9)) continue;
      const r = reach ? Math.max(0, Math.hypot(dx, dz) - reach) : Math.hypot(dx, dz);
      if (r - a[o + 2]! < edge) edge = r - a[o + 2]!;
    }
    k.n = this.length;
    k.edge = edge;
    return edge;
  }
}
