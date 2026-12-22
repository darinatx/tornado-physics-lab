/**
 * Phase 12 validation: which pieces IMP-13's "nothing left inside a slab" check finds after the EF4
 * preset's full pass (its own scene: seed 1, no storm, no lofting), and how deep they lie. The check
 * reads a piece as inside a slab when its lowest point (`supportHeight`, a flat plate) is over 2 cm
 * below the slab's top and its position is over the slab. A tree's or top's position is its stem's
 * foot, so each is also read as the pass-through checks read it, at nine points along the stem
 * (`stemProbes`, TREE-08). Then the test's remaining checks, its mass ledger among them.
 * Records only.
 *   npx tsx scripts/validate-buried-debris.ts [seed]
 */
import { IMPACT } from "../src/config/impacts";
import { PRESETS } from "../src/config/presets";
import { supportHeight, type Piece } from "../src/core/debris/piece";
import { overSlab } from "../src/core/impact/envelope";
import { allFailures } from "../src/core/damage/building";
import { stemProbes } from "../src/core/trees/debris";
import { createSim } from "../src/sim/loop";
import { initRapier } from "../src/sim/structureWorld";

await initRapier();
const seed = Number(process.argv[2] ?? 1);
const ef4 = PRESETS.find((p) => p.id === "ef4-wedge")!;
const sim = createSim({}, seed, ef4.params);
// the first time each piece is seen inside a slab at rest or moving, sampled once a second
const seen = new Map<Piece, { t: number; resting: boolean }>();
const under = () => {
  const out: { p: Piece; house: number; depth: number }[] = [];
  for (const p of [...sim.debris.pieces, ...sim.debris.settled]) {
    if (p.hidden || p.lodgedIn) continue;
    const low = p.pos.y - supportHeight(p);
    if (low >= IMPACT.slabTop - 0.02) continue;
    const b = sim.world.near(p.pos.x, p.pos.z).find((q) => overSlab(q, p.pos));
    if (b) out.push({ p, house: b.id, depth: IMPACT.slabTop - low });
  }
  return out;
};
let next = 0;
while (!(sim.snapshot.phase === "dissipated" && sim.snapshot.debris.airborne <= 50)) {
  sim.advance(0.25);
  if (sim.time < next) continue;
  next = sim.time + 5;
  for (const { p } of under()) if (!seen.has(p)) seen.set(p, { t: sim.time, resting: p.resting });
}
const all = under();
console.log(`EF4 wedge (V_peak ${ef4.params.vPeak ?? "?"}), seed ${seed}, ${sim.time.toFixed(0)} s: ${all.length} pieces inside a slab at the end; ${seen.size} at any 5 s sample`);
const by = (f: (r: (typeof all)[number]) => string) => {
  const m = new Map<string, number>();
  for (const r of all) m.set(f(r), (m.get(f(r)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ");
};
console.log(`  by label: ${by((r) => r.p.def.label)}`);
console.log(`  from: ${by((r) => (r.p.sourceId < 0 ? "trees" : r.p.sourceId === r.house ? "the slab's own house" : "another house"))}`);
console.log(`  by house: ${by((r) => `#${r.house}`)}`);
for (const r of all.slice(0, 40)) {
  const p = r.p, s = seen.get(p);
  console.log(
    `  ${p.def.label} (${p.def.mass.toFixed(1)} kg, ×${p.represents}, ${p.def.dims.map((d) => d.toFixed(2)).join("×")} m) ${r.depth.toFixed(2)} m below #${r.house}'s slab top, centre at y ${p.pos.y.toFixed(2)}; from ${p.sourceId < 0 ? "a tree" : `#${p.sourceId}`}; ${p.resting ? "resting" : "moving"}${p.rigid ? ", rigid" : ""}${p.tree ? ", tree body" : ""}${p.snagged ? ", snagged" : ""}; born ${p.bornAt.toFixed(1)} s, at rest ${Number.isFinite(p.restedAt) ? p.restedAt.toFixed(1) : "-"} s, first seen inside ${s ? s.t.toFixed(0) : "-"} s`,
  );
}
// as the pass-through checks see them: points along the stem, under a slab's top by over 2 cm
const held = [...sim.debris.pieces, ...sim.debris.settled].filter((p) => !p.hidden && !p.lodgedIn);
const trees = held.filter((p) => p.tree);
let deep = 0;
const stems = trees.filter((p) => {
  let d = 0;
  for (const q of stemProbes(p.pos, p.q, p.tree!.stemLen))
    if (q.y < IMPACT.slabTop - 0.02 && sim.world.near(q.x, q.z).some((b) => overSlab(b, q))) d = Math.max(d, IMPACT.slabTop - q.y);
  deep = Math.max(deep, d);
  return d > 0;
});
console.log(`  by the pass-through checks' stem points: ${stems.length} of ${trees.length} trees and tops inside a slab (deepest ${deep.toFixed(2)} m); of the ${all.length} above, ${all.filter((r) => stems.includes(r.p)).length}; pieces that aren't trees: ${all.filter((r) => !r.p.tree).length}`);
const d = sim.debris;
const onMap = held.concat([...d.pieces, ...d.settled].filter((p) => !p.hidden && p.lodgedIn)).reduce((a, p) => a + p.def.mass * p.represents, 0);
const ledger = onMap + d.massAloft + d.massOffMapAloft + d.massUntracked + d.massSkipped + d.massSwept + d.massLeftMap + d.massLight + d.massLightOffMap + d.massLightUntracked;
const first = sim.world.buildings.filter((b) => {
  const w = allFailures(b).filter((r) => r.part === "window").sort((a, c) => a.time - c.time);
  return w.length > 0 && w[0]!.cause === "debris";
});
console.log(`  the test's other checks: ${first.length} houses lost their first window to debris; ${d.stats.impacts} impacts; ${d.stats.lodgedTotal} lodged (${d.stats.lodged} still stuck); mass ledger ${(100 * (ledger / d.massSpawned - 1)).toFixed(2)}% (within 1%)`);
sim.dispose();
