/**
 * Phase 13 validation: one storm, start to end, as the app runs it (the default EF4 wedge over the whole mixed
 * town, seed 1, the storm's own track, winds, suction vortices and lofting; Specs 05, 08, 16, 22, 23). The phase's own passes were 8 to 20 s over
 * circles of 200 to 300 m; this is where they all meet. Three things, by mode:
 *   (default) the alarm for impossible values (SIM-18) on, and every moving piece, pole and vehicle checked against
 *             the standing walls, roofs, floors and slabs of all 3,780 buildings at every debris step, what lies still once a second;
 *             then pieces hanging, the mass ledger, the storm report against the live town, the live tally's counts beside the report's (BL-094),
 *             and the saved report's reload. Prints a hash of how it all ended.
 *   --plain   the same storm with nothing watching, in frames of uneven length: the hash must be the same. Then what lies where it
 *             can't, piece by piece: inside a slab, hanging, or a vehicle in another.
 *   npx tsx scripts/validate-whole-storm.ts [--plain] [--until=s] [--save=file.json]
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { PRESETS } from "../src/config/presets";
import type { Piece } from "../src/core/debris/piece";
import { stemProbes } from "../src/core/trees/debris";
import { createSim } from "../src/sim/loop";
import type { Sim } from "../src/sim/loop";
import { PassThroughMonitor } from "../src/sim/passThrough";
import type { Tracked } from "../src/sim/passThrough";
import { reportFromJson, reportJson } from "../src/sim/report/export";
import { buildReport } from "../src/sim/report/report";
import { buildSurvey } from "../src/sim/report/survey";
import { StormRecorder } from "../src/sim/stormRecord";
import { initRapier } from "../src/sim/structureWorld";
import { vehicleFate } from "../src/sim/vehicles";
import { computeTally } from "../src/ui/readout";
import { hanging, SanityMonitor } from "../tests/harness/sanity";

const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const plain = args.includes("--plain");
await initRapier();
const alarm = new SanityMonitor(() => sim);
const params = PRESETS.find((p) => p.id === "ef4-wedge")!.params;
const sim: Sim = createSim({ town: "mixed", ...(plain ? {} : { heavy: alarm.heavy }), track: "storm", stormWinds: true, multiVortex: true, lofting: true }, 1, params);
const recorder = new StormRecorder(sim);
const { buildings, blocks } = sim.world;
const V = sim.world.vehicles!;
const P = sim.world.poles!;
const monitor = new PassThroughMonitor(buildings, blocks);
const until = Number(opt("until") ?? sim.snapshot.lifetime + 3);
const t0 = performance.now();
let peak = 0;
let hung = 0;

const track = (list: readonly Piece[], source: string, still: boolean): Tracked[] => {
  const out: Tracked[] = [];
  for (const q of list) {
    if (q.hidden || (still ? false : q.resting)) continue;
    const own = { source: q.tree?.pole !== undefined ? "pole" : source, label: q.def.label, from: q.sourceId };
    if (q.tree) stemProbes(q.pos, q.q, q.tree.stemLen).forEach((pos, k) => out.push({ key: `${q.id}:${k}`, ...own, pos }));
    else out.push({ key: `${q.id}`, ...own, pos: q.pos });
  }
  return out;
};

const frames = [1 / 60, 1 / 30, 1 / 45, 1 / 144, 1 / 20];
for (let n = 0; sim.time < until; n++) {
  if (plain) {
    sim.advance(Math.min(frames[n % frames.length]!, until - sim.time + 1e-9));
    continue;
  }
  sim.advance(1 / 60);
  const moving = track(sim.debris.pieces, "debris", false);
  V.states.forEach((s, i) => {
    if (s.time !== Infinity && s.moving) moving.push({ key: `v${i}`, source: "vehicle", label: V.specs[i]!.kind, pos: { x: s.pos[0], y: s.pos[1], z: s.pos[2] } });
  });
  peak = Math.max(peak, moving.length);
  monitor.observe(sim.time, moving);
  alarm.step(sim);
  if (n % 60 === 0) monitor.observe(sim.time, track(sim.debris.settled, "rubble", true), { moveChecks: false });
  if (n % 1800 === 0) console.log(`${sim.time.toFixed(0)} s: ${sim.debris.pieces.length} pieces active, ${sim.debris.settled.length} settled, ${moving.length} tracked · ${((performance.now() - t0) / 1000).toFixed(0)} s wall`);
}

// How it ended.
const h = createHash("sha256");
const put = (...x: (number | string | null | undefined)[]) => h.update(x.join(",") + ";");
put(sim.snapshot.step);
for (const b of buildings) put(b.id, b.dod, b.shift?.x, b.shift?.z);
for (const b of blocks) put(b.id, b.dod, b.bayState.join(""), b.cellState.join(""), b.rolledAt);
for (const s of V.states) put(...s.pos, s.moved, s.rise, s.time);
for (const s of P.states) put(s.dod, s.by, s.mph);
for (const p of [...sim.debris.pieces, ...sim.debris.settled]) put(p.id, p.pos.x, p.pos.y, p.pos.z);
const hash = h.digest("hex").slice(0, 16);
console.log(`\n${plain ? "plain" : "watched"}: ${sim.time.toFixed(2)} s of storm, step ${sim.snapshot.step}, in ${((performance.now() - t0) / 1000).toFixed(0)} s · end state ${hash}`);

// The mass ledger.
const D = sim.debris;
const live = [...D.settled.filter((p) => !p.hidden), ...D.pieces].reduce((a, p) => a + p.def.mass * p.represents, 0);
const ledger = live + D.massAloft + D.massOffMapAloft + D.massUntracked + D.massSkipped + D.massSwept + D.massLeftMap + D.massLight + D.massLightOffMap + D.massLightUntracked;
console.log(`mass: ${(D.massSpawned / 1000).toFixed(0)} t released, accounted for ${((100 * ledger) / D.massSpawned).toFixed(3)}%`);
if (plain) {
  const near = (x: number, z: number) => buildings.map((b) => [Math.hypot(b.x - x, b.z - z), b] as const).sort((a, b) => a[0] - b[0])[0]!;
  const tell = (x: number, z: number) => {
    const [d, b] = near(x, z);
    return `nearest house #${b.id} at ${d.toFixed(1)} m, DOD ${b.dod}${b.shift ? `, shifted ${Math.hypot(b.shift.x, b.shift.z).toFixed(1)} m` : ""}${b.sweep.failed ? ", swept" : ""}`;
  };
  monitor.observe(sim.time, track(sim.debris.settled, "rubble", true), { moveChecks: false });
  for (const v of monitor.violations.filter((q) => q.kind === "inside slab")) {
    const q = sim.debris.settled.find((r) => `${r.id}` === v.key.split(":")[0]);
    const b = buildings.find((r) => r.id === v.house)!;
    console.log(`in a slab: ${v.label} (${q?.def.mass.toFixed(1)} kg, ${q?.def.dims.map((d) => d.toFixed(2)).join(" × ")} m) ${v.detail} of #${v.house}, local (${v.at.x.toFixed(2)}, ${v.at.y.toFixed(2)}, ${v.at.z.toFixed(2)}), house ${b.width.toFixed(1)} × ${b.depth.toFixed(1)} m; ${tell(b.x, b.z)}`);
  }
  for (const q of hanging(sim).up) {
    const by = [...sim.debris.settled, ...sim.debris.pieces].filter((r) => r !== q && !r.hidden && (r.tree || r.def.mass >= 40) && Math.hypot(r.pos.x - q.pos.x, r.pos.z - q.pos.z) < 8).sort((a, b) => Math.hypot(a.pos.x - q.pos.x, a.pos.y - q.pos.y, a.pos.z - q.pos.z) - Math.hypot(b.pos.x - q.pos.x, b.pos.y - q.pos.y, b.pos.z - q.pos.z)).slice(0, 3);
    const bl = blocks.filter((b) => Math.hypot(b.x - q.pos.x, b.z - q.pos.z) < Math.hypot(b.width, b.depth) / 2 + 3).map((b) => `${b.type} DOD ${b.dod}`);
    const tree = sim.world.trees?.specs.map((s) => Math.hypot(s.x - q.pos.x, s.z - q.pos.z)).sort((a, b) => a - b)[0];
    console.log(`hanging: ${q.def.label} ${q.def.mass.toFixed(0)} kg, middle ${q.pos.y.toFixed(1)} m up at (${q.pos.x.toFixed(0)}, ${q.pos.z.toFixed(0)}), from #${q.sourceId}; ${tell(q.pos.x, q.pos.z)}; typed: ${bl.join(", ") || "none"}; nearest trunk's place ${tree?.toFixed(1)} m; heavy pieces near: ${by.map((r) => `${r.def.label} ${Math.hypot(r.pos.x - q.pos.x, r.pos.y - q.pos.y, r.pos.z - q.pos.z).toFixed(1)} m`).join(", ") || "none"}`);
  }
  for (const text of alarm.finish(sim).filter((a) => a.includes("vehicles"))) {
    console.log(text);
    for (const id of (text.match(/\d+ and \d+/) ?? [""])[0].split(" and ").map(Number)) {
      const s = V.states[id]!;
      const [x, , z] = s.pos;
      console.log(`  ${id}: ${V.specs[id]!.kind}, ${V.specs[id]!.place}, now (${s.pos.map((v) => v.toFixed(2)).join(", ")}), moved ${s.moved.toFixed(1)} m, ${vehicleFate(s)}, set off at ${s.time.toFixed(1)} s; ${tell(x!, z!)}`);
    }
  }
  process.exit(0);
}

const s = monitor.summary(12);
console.log(`pass-through: ${monitor.checked.toLocaleString()} positions, up to ${peak} things moving`);
for (const k of Object.keys(s.counts).sort()) console.log(`  ${k}: ${s.pieces[k]} pieces (${s.counts[k]} steps)`);
if (!Object.keys(s.counts).length) console.log("  none");
for (const v of s.examples) console.log(`    e.g. ${v.source} "${v.label}" (from #${v.from}) ${v.kind} of #${v.house} at ${v.time.toFixed(2)} s, local (${v.at.x.toFixed(2)}, ${v.at.y.toFixed(2)}, ${v.at.z.toFixed(2)}) · ${v.detail}`);
const { heavy, up } = hanging(sim);
hung = up.length;
console.log(`hanging: ${hung} of ${heavy} heavy pieces at rest`);
for (const p of up.slice(0, 8)) console.log(`    ${p.def.label} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
console.log(`alarm (${alarm.hits} hits looked at):`, alarm.finish(sim));

// The report against the live town.
const record = recorder.record();
record.meta.preset = "ef4-wedge";
const survey = buildSurvey(record);
const report = buildReport(record, survey, { preliminary: false });
const bad: string[] = [];
const same = (what: string, a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${what}: report ${JSON.stringify(a)}, live ${JSON.stringify(b)}`);
};
const leads = new Map([...buildings, ...blocks].map((b) => [b.id, b]));
let dods = 0;
for (const r of record.buildings) if (leads.get(r.id)?.dod !== r.dod) dods++;
same("buildings whose DOD differs", dods, 0);
same("buildings", report.stats.total, record.buildings.length);
same("damaged", report.stats.damaged, record.buildings.filter((b) => b.dod >= 1).length);
const S = report.stats.street!;
same("poles by DOD", S.poles.rows.map((r) => r.count), [1, 2, 3, 4].map((d) => P.states.filter((x) => x.dod === d).length));
same("poles broken, by cause", S.poles.brokenBy.reduce((a, r) => a + r.count, 0), P.states.filter((x) => x.dod >= 4).length);
for (const f of ["moved", "tipped", "lofted"] as const) same(`vehicles ${f}`, S.vehicles.rows.reduce((a, r) => a + r[f], 0), V.states.filter((x) => vehicleFate(x) === f).length);
const text = reportJson(record, survey, false);
same("saved report reloads the same", JSON.stringify(reportFromJson(text)) === JSON.stringify(report), true);
const tally = computeTally(sim.snapshot);
same("damaged, by the live tally", report.stats.damaged, tally.damaged);
same("destroyed, by the live tally", report.stats.destroyed, tally.destroyed);
console.log("report against the live town:", bad.length ? bad : "agrees");
console.log("live tally", tally, "· report", { total: report.stats.total, damaged: report.stats.damaged, destroyed: report.stats.destroyed }, `· rating EF${report.event.rating} ${report.event.ratingMph} mph`);
console.table(report.stats.byType.map((t) => ({ kind: t.site, total: t.total, damaged: t.damaged, destroyed: t.destroyed, worst: t.worst, text: t.worstText })));
console.log("poles", S.poles.rows.map((r) => r.count), S.poles.brokenBy, "vehicles", S.vehicles.rows);
const file = opt("save");
if (file) writeFileSync(file, text);
process.exit(0);
