/**
 * Phase 11 validation (measurement only): DEB-12 / DEB-16 as `tests/validation/debris-field.test.ts`
 * checks them, after an EF4 full lifecycle (seed 1). That test reads `buildings[p.sourceId]` for
 * every grounded piece and crashes on tree debris, whose source ids are negative
 * (`treeSource(i) = −2 − i`, Spec 15); here house debris and tree debris are measured apart, so
 * the criteria are read for houses as the test meant, and the trees' share is reported.
 *   npx tsx scripts/validate-debris-field.ts [seed=1]
 */
import { PRESETS } from "../src/config/presets";
import { createSim } from "../src/sim/loop";
import { initRapier } from "../src/sim/structureWorld";

await initRapier();

const seed = Number(process.argv[2] ?? 1);
const ef4 = PRESETS.find((p) => p.id === "ef4-wedge")!;
const sim = createSim({}, seed, ef4.params);
const v0 = sim.snapshot.tornado.velocity;
const sp = Math.hypot(v0.x, v0.z);
const right = { x: -v0.z / sp, z: v0.x / sp };
const lat = (x: number, z: number) => x * right.x + z * right.z;
const t0 = Date.now();
while (!(sim.snapshot.phase === "dissipated" && sim.snapshot.debris.airborne <= 50)) {
  sim.advance(0.25);
  if (Date.now() - t0 > 1_500_000) throw new Error("time limit");
}
sim.advance(0.25);
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const iqr = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length * 0.75)]! - s[Math.floor(s.length * 0.25)]!;
};
const B = sim.world.buildings;
const ground = [...sim.debris.settled, ...sim.debris.pieces.filter((p) => p.resting)];
const fromHouse = ground.filter((p) => p.sourceId >= 0 && B[p.sourceId]);
const fromTree = ground.filter((p) => p.sourceId < 0);
console.log(`seed ${seed}: ${ground.length} grounded pieces (${fromHouse.length} from houses, ${fromTree.length} from trees) after ${sim.time.toFixed(0)} s of sim, ${((Date.now() - t0) / 1000).toFixed(0)} s wall`);

// DEB-12: lateral spread (house debris, as the test meant it).
const landed = fromHouse.map((p) => lat(p.pos.x, p.pos.z));
const sources = fromHouse.map((p) => lat(B[p.sourceId]!.x, B[p.sourceId]!.z));
console.log(`DEB-12 spread: IQR landed ${iqr(landed).toFixed(0)} m vs 0.6 × sources ${(0.6 * iqr(sources)).toFixed(0)} m → ${iqr(landed) > 0.6 * iqr(sources) ? "pass" : "FAIL"}`);
const travel = (kinds: string[]) => median(fromHouse.filter((p) => kinds.includes(p.kind)).map((p) => Math.hypot(p.pos.x - B[p.sourceId]!.x, p.pos.z - B[p.sourceId]!.z)));
const heavy = travel(["wallPanel", "stud", "rafter", "chunk"]);
const sheets = travel(["shingle", "siding"]);
console.log(`DEB-12 travel: heavy median ${heavy.toFixed(0)} m (< 150: ${heavy < 150 ? "pass" : "FAIL"}), sheets ${sheets.toFixed(0)} m (> heavy: ${sheets > heavy ? "pass" : "FAIL"})`);

// DEB-16: the ledger over every piece (trees included), and destroyed houses' mass nearby.
const d = sim.debris;
const all = [...d.settled.filter((p) => !p.hidden), ...d.pieces];
const onMap = all.reduce((a, p) => a + p.def.mass * p.represents, 0);
const ledger = onMap + d.massLofted + d.massSkipped + d.massSwept + d.massLeftMap;
console.log(`DEB-16 ledger: ${(ledger / 1000).toFixed(1)} t of ${(d.massSpawned / 1000).toFixed(1)} t spawned, ${((ledger / d.massSpawned - 1) * 100).toFixed(2)}% (±1%: ${Math.abs(ledger / d.massSpawned - 1) < 0.01 ? "pass" : "FAIL"}); tree debris on the map ${(all.filter((p) => p.sourceId < 0).reduce((a, p) => a + p.def.mass * p.represents, 0) / 1000).toFixed(1)} t`);
const byId = new Map(B.map((b) => [b.id, b]));
const near = new Map<number, number>();
for (const p of all) {
  const b = byId.get(p.sourceId);
  if (!b) continue;
  if (Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < 50) near.set(b.id, (near.get(b.id) ?? 0) + p.def.mass * p.represents);
}
const destroyed = B.filter((b) => b.dod >= 7);
const fracs = destroyed.map((b) => (near.get(b.id) ?? 0) / (d.massBySource.get(b.id) ?? 1));
console.log(`DEB-16 near: median ${(median(fracs) * 100).toFixed(0)}% of a destroyed house's mass within 50 m (≥ 35%: ${median(fracs) >= 0.35 ? "pass" : "FAIL"}), ${destroyed.length} houses at DOD ≥ 7`);
process.exit(0);
