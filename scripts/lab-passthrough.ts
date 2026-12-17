/**
 * Phase 11 validation (BL-053): LAB-10's lab pass (the EF3 direct hit on 4 houses, seed 3 by
 * default) with its crossings broken down by kind and piece, from the lab's own pass-through
 * monitor. Measurement only: it changes no model code.
 *   npx tsx scripts/lab-passthrough.ts [seed=3] [--hinge=multibody]
 * --hinge=multibody: build the trees handed into structure worlds with a multibody hinge instead
 * of the impulse hinge Spec 15 decision 19 gives them there. The comparison is how BL-053's
 * jump was measured; the run diverges after the change, so the counts don't split it cleanly.
 */
import { initRapier, DetailHouse } from "../src/sim/structureWorld";
import { createLab } from "../src/sim/lab";
import { PassThroughMonitor } from "../src/sim/passThrough";
import { buildTreeBody } from "../src/sim/treeBody";
import { bodyPlates } from "../src/core/trees/debris";
import type { TreeBody } from "../src/core/trees/debris";

const args = process.argv.slice(2);
const seed = Number(args.find((a) => /^\d/.test(a)) ?? 3);
const multibody = args.includes("--hinge=multibody");
await initRapier();

let mon: PassThroughMonitor | null = null;
const summary = PassThroughMonitor.prototype.summary;
PassThroughMonitor.prototype.summary = function (this: PassThroughMonitor, n?: number) {
  mon = this;
  return summary.call(this, n);
};
if (multibody) {
  // The same body and the same settings as DetailHouse.addTree, but a multibody hinge.
  type Sw = { world: Parameters<typeof buildTreeBody>[0]; trees: Map<number, unknown> };
  const proto = DetailHouse.prototype as unknown as { addTree: (id: number, tree: TreeBody, pose: Parameters<typeof buildTreeBody>[2]) => void };
  proto.addTree = function (this: { sw: Sw; trees: Map<number, unknown> }, id, tree, pose) {
    const built = buildTreeBody(this.sw.world, tree, pose, { friction: 0.6, restitution: 0.1, softCcd: 0.5, threshold: 500, hooks: false, joint: "multibody" });
    const rec = { id, house: this, tree, built, plates: bodyPlates(tree), reported: false };
    this.trees.set(built.body.handle, rec);
    this.sw.trees.set(built.body.handle, rec);
  };
}

const t0 = Date.now();
const lab = await createLab(
  { houses: 4, cls: "standard", surroundings: "neighborhood", seed, donors: false },
  { kind: "pass", presetId: "ef3-strong", headingDeg: 0, offset: 0, lifecycle: "mature" },
);
const s0 = lab.sim.snapshot.tornado;
const v = Math.hypot(s0.velocity.x, s0.velocity.z);
const end = Math.min((Math.hypot(s0.center.x, s0.center.z) + 1.5 * 170) / v, lab.sim.snapshot.lifetime);
while (lab.sim.time < end - 1e-9) lab.advance(0.25);
const r = lab.record();
console.log(`seed ${seed}${multibody ? " (multibody tree hinges)" : ""}: ${r.passThrough.total} crossings in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
const m = mon as PassThroughMonitor | null;
if (m) {
  const s = m.summary(4);
  for (const k of Object.keys(s.counts).sort()) console.log(`  ${k}: ${s.pieces[k]} pieces (${s.counts[k]} steps)`);
  const byKey = new Map<string, (typeof m.violations)[number][]>();
  for (const x of m.violations) if (x.kind !== "below ground") (byKey.get(x.key) ?? byKey.set(x.key, []).get(x.key)!).push(x);
  for (const [k, xs] of [...byKey].slice(0, 12)) {
    const a = xs[0]!, b = xs[xs.length - 1]!;
    console.log(`  ${k} ${a.source} "${a.label}" ${a.kind} of #${a.house} t ${a.time.toFixed(2)}–${b.time.toFixed(2)} s (${xs.length} steps) · ${a.detail}`);
  }
}
for (const i of lab.block) console.log(`  house #${lab.sim.world.buildings[i]!.id}: DOD ${lab.sim.world.buildings[i]!.dod}`);
lab.dispose();
process.exit(0);
