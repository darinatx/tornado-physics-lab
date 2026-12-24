/**
 * Spec 08, SIM-20: the full walk of the town that the engines' hand-over used to be, run beside the change log at every step.
 * It keeps what each engine has been sent and says where the message names other buildings than the walk finds.
 */
import type { DetailBackend } from "../../src/sim/detailBackend";
import { createLocalHeavy, type HeavyBackend } from "../../src/sim/heavyBackend";
import type { Building } from "../../src/core/damage/types";
import type { Sim } from "../../src/sim/loop";
import type { SimConfig } from "../../src/sim/types";

const key = (b: Building) => (b.detail && b.standIn ? -1 - b.standIn.rev : b.rev);

export function watchHandover(simOf: () => Sim) {
  const wrong: string[] = [];
  /** Messages looked at, and buildings named in them. */
  const seen = { heavy: 0, detail: 0, houses: 0, blocks: 0 };
  const compare = (what: string, n: number, got: readonly number[], want: readonly number[]) => {
    if (got.join() !== want.join()) wrong.push(`${what} ${n}: ${got.join()} for ${want.join()}`);
  };
  const blocksLeft = (sent: number[]) => {
    const out: number[] = [];
    simOf().world.blocks.forEach((b, j) => {
      if ((sent[j] ?? 0) === b.rev) return;
      sent[j] = b.rev;
      out.push(j);
    });
    return out;
  };
  const watchHeavy = (h: HeavyBackend): HeavyBackend => {
    const sent: number[] = [];
    const blocks: number[] = [];
    const post = h.post.bind(h);
    h.post = (m) => {
      const want: number[] = [];
      simOf().world.buildings.forEach((b, i) => {
        const k = key(b) - (b.detail ? 0 : (b.slide?.steps ?? 0));
        if ((sent[i] ?? 0) === k) return;
        sent[i] = k;
        want.push(i);
      });
      seen.heavy++;
      seen.houses += want.length;
      compare("heavy, houses", m.n, m.town.map((t) => t.index), want);
      const left = blocksLeft(blocks);
      seen.blocks += left.length;
      compare("heavy, typed buildings", m.n, (m.blocks ?? []).map((t) => t.index), left);
      post(m);
    };
    return h;
  };
  const heavy: SimConfig["heavy"] = (_seed, buildings, dt) => watchHeavy(createLocalHeavy(buildings, dt, simOf().world.blocks, simOf().world.vehicles));
  const watchDetail = (d: DetailBackend): DetailBackend => {
    const sent = new Map<number, number>();
    const blocks: number[] = [];
    const post = d.post.bind(d);
    const reset = d.reset.bind(d);
    d.reset = (...a) => {
      sent.clear();
      blocks.length = 0;
      reset(...a);
    };
    d.post = (m) => {
      const { world, detailFocus } = simOf();
      // (A house that enters in this step has changed since the message was made up; the next one is compared again.)
      const enters = new Set(m.enter.map((e) => e.index));
      const want = detailFocus ? [...world.buildings.keys()].filter((i) => !enters.has(i) && sent.get(i) !== key(world.buildings[i]!)) : [];
      seen.detail++;
      compare("detail, houses", m.n, (m.town ?? []).map((t) => t.index).filter((i) => !enters.has(i)), want);
      for (const t of m.town ?? []) sent.set(t.index, key(world.buildings[t.index]!));
      compare("detail, typed buildings", m.n, (m.blocks ?? []).map((t) => t.index), blocksLeft(blocks));
      post(m);
    };
    return d;
  };
  return { wrong, seen, heavy, watchDetail };
}
