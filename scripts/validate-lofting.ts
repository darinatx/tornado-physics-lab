/**
 * Phase 15 (wind balance): what a tornado lifts, how high and how far, by kind of piece. Run on the code of two commits to compare
 * them. A preset's pass over the houses-only town (the storm's winds, suction vortices and lofting on, mature from the start, the
 * core over the town's middle at 25 s). Records only.
 *   npx tsx scripts/validate-lofting.ts [--preset ef4-wedge] [--seed 1] [--s 325]
 */
import { sceneStart } from "../src/bench/bench";
import { PRESETS } from "../src/config/presets";
import { terminalSpeed, type Piece } from "../src/core/debris/piece";
import { createSim } from "../src/sim/loop";
import { initRapier } from "../src/sim/structureWorld";

await initRapier();
const args = process.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(n) ? args[args.indexOf(n) + 1]! : d);
const id = opt("--preset", "ef4-wedge");
const seed = Number(opt("--seed", "1"));
const until = Number(opt("--s", "325"));
const params = { ...PRESETS.find((p) => p.id === id)!.params, tUp: 0, tMature: 600, tRope: 0 };
const sim = createSim({ start: sceneStart({ id, label: id, seed, params, town: "houses", detail: false }), stormWinds: true, multiVortex: true, lofting: true }, seed, params);

interface Fate { p: Piece; from: { x: number; z: number }; top: number; lofted: boolean }
const fate = new Map<Piece, Fate>();
const of = (p: Piece): Fate => {
  let f = fate.get(p);
  if (!f) fate.set(p, (f = { p, from: p.origin ?? { x: p.pos.x, z: p.pos.z }, top: p.pos.y, lofted: false }));
  return f;
};
let n = 0;
sim.observe({
  debrisGone: (p, why) => {
    if (why === "lofted") of(p).lofted = true;
  },
  debrisLight: (p, why) => {
    if (why === "born") of(p);
    if (why === "lofted") of(p).lofted = true;
  },
  step: () => {
    if (++n % 12) return;
    for (const p of sim.debris.pieces) if (!p.resting) { const f = of(p); if (p.pos.y > f.top) f.top = p.pos.y; }
    for (const p of sim.debris.aloft) { const f = of(p); if (p.pos.y > f.top) f.top = p.pos.y; }
  },
});
while (sim.time < until - 1e-9) sim.advance(1 / 60);

const q = (a: number[], s: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(s * a.length))]! : 0);
const all = [...fate.values()];
const rows = (name: string, g: Fate[]) => {
  const tops = g.map((f) => f.top);
  const far = g.filter((f) => f.p.resting).map((f) => Math.hypot(f.p.pos.x - f.from.x, f.p.pos.z - f.from.z));
  return { kind: name, pieces: g.length, objects: Math.round(g.reduce((a, f) => a + f.p.represents, 0)), lofted: g.filter((f) => f.lofted).length, topMedian: Math.round(q(tops, 0.5)), top90: Math.round(q(tops, 0.9)), top99: Math.round(q(tops, 0.99)), topMax: Math.round(q(tops, 1)), landed: far.length, farMedian: Math.round(q(far, 0.5)), far90: Math.round(q(far, 0.9)) };
};
const vt = (f: Fate) => terminalSpeed(f.p) * (f.p.fall ?? 1);
const heavy = all.filter((f) => !f.p.light);
const table = [
  rows("paper, insulation", all.filter((f) => f.p.light)),
  rows("falls under 5 m/s", heavy.filter((f) => vt(f) < 5)),
  rows("falls at 5-9 m/s", heavy.filter((f) => vt(f) >= 5 && vt(f) < 9)),
  rows("falls at 9-15 m/s", heavy.filter((f) => vt(f) >= 9 && vt(f) < 15)),
  rows("falls over 15 m/s", heavy.filter((f) => vt(f) >= 15)),
];
for (const k of [...new Set(heavy.map((f) => f.p.kind))].sort()) table.push(rows(`· ${k}`, heavy.filter((f) => f.p.kind === k)));
console.log(`${id}, seed ${seed}, to ${until} s`);
console.table(table);
console.log(JSON.stringify({ id, seed, until, table }));
sim.dispose();
process.exit(0);
