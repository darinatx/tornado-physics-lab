/**
 * What the awake bodies of the heavy-debris engine do (Spec 18 v1.15; Phase 14 slice D): fly free, touch something fixed, or touch each
 * other, by kind. `npm run bench:heavy -- --count`.
 */
import { HEAVY } from "../src/config/debris";
import type { HeavyDebris } from "../src/sim/heavyDebris";

/** What it reads of a body (private to the engine). */
interface Seen {
  p: { def: { label: string }; pos: { y: number }; tree?: object; restedAt: number };
  body: { isSleeping(): boolean; isCcdEnabled(): boolean; linvel(): { x: number; y: number; z: number }; additionalSolverIterations(): number };
  colliders: { handle: number }[];
  hinge?: object;
  vehicle?: object;
  houses: number[] | null;
  extent?: number;
  bornAt: number;
}
interface Inside {
  bodies: Seen[];
  byCollider: Map<number, Seen>;
  world: HeavyDebris["world"];
  highY: number;
  houseY: number;
}

const newRow = () => ({ awake: 0, free: 0, high: 0, over10: 0, fixed: 0, each: 0, both: 0, ccd: 0, slow: 0, pairs: 0, near: 0 });

export class BodyCount {
  private steps = 0;
  private all = 0;
  private asleep = 0;
  private hinged = 0;
  private highHits = 0;
  private hits = 0;
  private readonly kinds = new Map<string, ReturnType<typeof newRow>>();

  look(debris: HeavyDebris): void {
    const D = debris as unknown as Inside;
    this.steps++;
    for (const h of D.bodies) {
      this.all++;
      if (h.body.isSleeping()) {
        this.asleep++;
        continue;
      }
      const label = h.hinge ? "tree on its hinge" : h.p.tree ? "tree or top, loose" : h.vehicle ? "vehicle" : h.p.def.label;
      const k = this.kinds.get(label) ?? this.kinds.set(label, newRow()).get(label)!;
      k.awake++;
      if (h.hinge) this.hinged++;
      let [fixed, each] = [false, false];
      for (const c of h.colliders)
        D.world.contactPairsWith(c as never, (o) => {
          k.pairs++;
          const other = D.byCollider.get(o.handle);
          let met = false;
          D.world.contactPair(c as never, o, (m) => {
            for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) <= HEAVY.touchGap) met = true;
          });
          if (!met) {
            k.near++;
            return;
          }
          if (!other) fixed = true;
          else {
            each = true;
            this.hits++;
            if (low(h) > HEAVY.highY && low(other) > HEAVY.highY) this.highHits++;
          }
        });
      if (!fixed && !each) {
        k.free++;
        if (low(h) > D.highY) k.high++;
        if (low(h) > HEAVY.highY) k.over10++;
      }
      if (fixed && !each) k.fixed++;
      if (each && !fixed) k.each++;
      if (each && fixed) k.both++;
      if (h.body.isCcdEnabled()) k.ccd++;
      const v = h.body.linvel();
      if (Math.hypot(v.x, v.y, v.z) < HEAVY.creepSpeed) k.slow++;
    }
  }

  report(): string {
    const cols = Object.keys(newRow()) as (keyof ReturnType<typeof newRow>)[];
    const sum = newRow();
    for (const r of this.kinds.values()) for (const c of cols) sum[c] += r[c];
    const line = (name: string, r: ReturnType<typeof newRow>) => `  ${name.padEnd(30)} ${cols.map((c) => (r[c] / this.steps).toFixed(1).padStart(8)).join("")}`;
    return [
      `Bodies a step, over ${this.steps} steps: ${(this.all / this.steps).toFixed(0)} in the engine, ${(this.asleep / this.steps).toFixed(0)} asleep, ${(this.hinged / this.steps).toFixed(1)} trees or poles on a hinge and awake`,
      `  ${"awake, by what they do".padEnd(30)} ${["awake", "free", "·highest", "·>10 m", "on fixed", "on each", "on both", "swept", "<3 m/s", "pairs", "·not met"].map((c) => c.padStart(8)).join("")}`,
      line("all", sum),
      ...[...this.kinds].sort((a, b) => b[1].awake - a[1].awake).map(([k, r]) => line(k, r)),
      `  touches between two bodies a step: ${(this.hits / 2 / this.steps).toFixed(1)}, of them both over ${HEAVY.highY} m: ${(this.highHits / 2 / this.steps).toFixed(2)}`,
    ].join("\n");
  }
}
/** Its lowest point, at least (m). */
const low = (h: Seen): number => h.p.pos.y - (h.extent ?? 0);
