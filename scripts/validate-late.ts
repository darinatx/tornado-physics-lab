/**
 * Phase 14 validation: exactly how late does anything break because it was waiting for its wind, and how far is the roughness field off that is updated in parts?
 * Two copies of one town stand in the same wind: one waits, the other is looked at at every damage step, with each tree's full load worked out. No debris
 * flies, so nothing but the wait can set them apart (in validate-waits.ts one late piece changes all that follows). Told: every part that failed at another
 * step, by how many steps (1/30 s each), and which buildings, trees and poles end up differently.
 * The first town's failures and the scoured ground feed the roughness field that both stand in; each update of it is held against a field built whole
 * (TERR-32): how many nodes differ, by how much, where, and what that does to the wind 10 m up.
 * Not looked at: parked vehicles, which move in the heavy engine, and what a hit wakes.
 * `--field`: nothing waits in either town, and the second stands in the field built whole instead: what the difference in the roughness changes in the damage.
 *   npx tsx scripts/validate-late.ts <case> [--seed=N] [--seconds=N] [--list=12] [--field]
 */
import { SIM_DEFAULTS } from "../src/config/sim";
import { TERRAIN } from "../src/config/terrain";
import { WAITING } from "../src/sim/buildingWait";
import { createSim } from "../src/sim/loop";
import { coverOf } from "../src/sim/mixedTown";
import { initRapier } from "../src/sim/structureWorld";
import { TownRoughness } from "../src/sim/terrain";
import { defaultParams } from "../src/sim/types";
import { layTown, worldOf } from "../src/sim/world";
import type { World } from "../src/sim/world";
import { CASES } from "./storm-cases";

const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const name = args.find((a) => !a.startsWith("--")) ?? "";
const C = CASES[name]!;
if (!C || C.detail) throw new Error("a case of storm-cases.ts, not the detail zone's");
const seed = Number(opt("seed") ?? C.seed);
const seconds = Number(opt("seconds") ?? C.seconds);
const STEP = 4 * SIM_DEFAULTS.dt;
await initRapier();

const make = (): World => worldOf(layTown(seed, true, undefined, undefined, undefined, undefined, "mixed"));
const [A, B] = [make(), make()];
const byField = args.includes("--field");
let whole = null as TownRoughness | null;
for (const w of byField ? [A, B] : [B]) {
  (w.trees as unknown as { sharp: Uint8Array }).sharp.fill(1);
  w.trees!.everyStep = true;
  w.poles!.everyStep = true;
}

const heading = ((C.params.heading ?? defaultParams().heading) * Math.PI) / 180;
const back = (C.params.translationSpeed ?? 12) * C.arrive;
const cover = coverOf("mixed", seed, A.paving);
const wind = createSim({ buildings: false, cover, start: { x: -Math.cos(heading) * back, z: Math.sin(heading) * back }, stormWinds: true, multiVortex: true, ...C.config }, seed, C.params);
const rough = new TownRoughness(cover, A.buildings, A.trees!.specs, A.blocks);
let read = A.changes.end;

type Log = Map<string, number>;
const run = (w: World, waits: boolean, n: number, time: number, log: Log, field = rough.field) => {
  WAITING.on = waits;
  const say = (k: string) => void (log.has(k) || log.set(k, n));
  const s = wind.snapshot.tornado;
  const poles = w.poles!;
  const dods = poles.states.map((p) => p.dod);
  w.update(STEP, s, field, time, (b, r) => say(`house ${b.id} ${r.part} ${r.index}`), (b, r) => say(`${b.type} ${b.id} ${r.part} ${r.index}`));
  w.trees!.update(s, field, time, (h) => say(`tree ${h.index} ${h.event}`));
  poles.update(s, field, time);
  poles.states.forEach((p, i) => p.dod !== dods[i] && say(`pole ${i} DOD ${p.dod}`));
};

const from = A.blocks.map((b) => ({ x: b.x, z: b.z }));
const size = { some: 0, percent: 0, one: 0 };
const off = { updates: 0, differing: 0, nodes: 0, worst: 0, wind: 0, notes: [] as string[] };
/** Wind 10 m up over a roughness length (m), as a share of the wind far above it. */
const share = (lnZ0: number) => Math.log(10 / Math.exp(lnZ0)) / Math.log(500 / Math.exp(lnZ0));
function checkRough(time: number): void {
  whole = new TownRoughness(cover, A.buildings, A.trees!.specs, A.blocks);
  whole.update(A.buildings, wind.snapshot.groundTrack, A.trees!.specs, A.trees!.states);
  const [f, g] = [rough.field, whole.field];
  off.updates++;
  let [nodes, worst, at, felt] = [0, 0, -1, 0];
  const pairs: [Float32Array, Float32Array][] = [[f.lnZ0, g.lnZ0], ...f.eff.map((e, i): [Float32Array, Float32Array] => [e, g.eff[i]!])];
  const which = new Set<number>();
  const z0off = new Float64Array(f.lnZ0.length);
  pairs.forEach(([x, y]) => {
    for (let i = 0; i < x.length; i++) {
      const d = Math.abs(x[i]! - y[i]!);
      if (!(d > 0)) continue;
      which.add(i);
      z0off[i] = Math.max(z0off[i]!, d);
      if (d > worst) [worst, at] = [d, i];
      felt = Math.max(felt, Math.abs(share(x[i]!) / share(y[i]!) - 1));
    }
  });
  nodes = which.size;
  if (!nodes) return;
  off.differing++;
  size.some = Math.max(size.some, z0off.filter((d) => d > 1e-4).length);
  size.percent = Math.max(size.percent, z0off.filter((d) => d > 1e-3).length);
  size.one = Math.max(size.one, z0off.filter((d) => d > 1e-2).length);
  off.nodes = Math.max(off.nodes, nodes);
  off.worst = Math.max(off.worst, worst);
  off.wind = Math.max(off.wind, felt);
  const grid = (rough as unknown as { builder: { grid: { nx: number; cell: number; originX: number; originZ: number } } }).builder.grid;
  if (off.notes.length < 8) {
    // Whose obstacle differs: what one field has read and the other hasn't.
    const o = (r: TownRoughness) => r as unknown as { obstacles: unknown[]; blockObs: unknown[]; treeObs: unknown[]; builder: { baseCover: Float32Array } };
    const [p, q] = [o(rough), o(whole)];
    const who = (what: string, x: unknown[], y: unknown[]) => x.flatMap((v, i) => (JSON.stringify(v) === JSON.stringify(y[i]) ? [] : [`${what} ${i}`]));
    const names = [...who("house", p.obstacles, q.obstacles), ...who("block", p.blockObs, q.blockObs).map((k) => `${k} ${A.blocks[Number(k.split(" ")[1])]!.type}`), ...who("tree", p.treeObs, q.treeObs)];
    off.notes.push(`${time.toFixed(1)} s: ${nodes} of ${f.lnZ0.length} nodes, most ${worst.toExponential(1)} at (${(grid.originX + (at % grid.nx) * grid.cell).toFixed(0)}, ${(grid.originZ + Math.floor(at / grid.nx) * grid.cell).toFixed(0)}), wind there ${(100 * felt).toFixed(3)}% off; read differently: ${names.length ? names.slice(0, 6).join(", ") + (names.length > 6 ? ` and ${names.length - 6} more` : "") : "nothing standing (so the ground, or the sums themselves)"}`);
    const moved = names.filter((k) => k.startsWith("block")).map((k) => Number(k.split(" ")[1])).map((i) => Math.hypot(A.blocks[i]!.x - from[i]!.x, A.blocks[i]!.z - from[i]!.z));
    const what = (r: TownRoughness, i: number) => (o(r).blockObs[i] as { footprint: number; frontal: number; height: number; rubble: number }[]).map((x) => [x.footprint, x.frontal, x.height, x.rubble]);
    const only = names.filter((k) => k.startsWith("block")).every((k) => JSON.stringify(what(rough, Number(k.split(" ")[1]))) === JSON.stringify(what(whole!, Number(k.split(" ")[1]))));
    if (moved.length) off.notes.push(`   those buildings have moved ${Math.min(...moved).toFixed(2)} to ${Math.max(...moved).toFixed(2)} m from where they stood; everything but their place is ${only ? "the same" : "NOT the same"}`);
  }
}

const t0 = performance.now();
const [a, b]: [Log, Log] = [new Map(), new Map()];
const todo = [...(C.set ?? [])];
const every = Math.round(TERRAIN.updateInterval / STEP);
let n = 0;
while (wind.time < seconds - 1e-9) {
  if (todo.length && wind.time >= todo[0]![0] - 1e-9) {
    wind.setParams(todo.shift()![1]);
    A.lookAgain();
    B.lookAgain();
  }
  wind.advance(STEP);
  n++;
  if (n % every === 0) {
    rough.update(A.buildings, wind.snapshot.groundTrack, A.trees!.specs, A.trees!.states, A.changes.since(read));
    read = A.changes.end;
    checkRough(wind.time);
  }
  run(A, !byField, n, wind.time, a);
  run(B, false, n, wind.time, b, byField && whole ? whole.field : rough.field);
}

const by: Record<string, { all: number; late: Record<number, number>; never: number; extra: number }> = {};
const kindOf = (k: string) => (/^(house|tree|pole) /.test(k) ? k.split(" ")[0]! : "typed building");
const list: string[] = [];
for (const [k, at] of b) {
  const r = (by[kindOf(k)] ??= { all: 0, late: {}, never: 0, extra: 0 });
  r.all++;
  const mine = a.get(k);
  if (mine === undefined) r.never++;
  else if (mine !== at) r.late[mine - at] = (r.late[mine - at] ?? 0) + 1;
  if (mine !== at) list.push(`${(at * STEP).toFixed(3).padStart(8)} s ${k}: ${mine === undefined ? "never, waiting" : `${mine - at} step${Math.abs(mine - at) === 1 ? "" : "s"} late`}`);
}
for (const k of a.keys()) if (!b.has(k)) (by[kindOf(k)] ??= { all: 0, late: {}, never: 0, extra: 0 }).extra++;
console.log(`\n${name}, mixed town, seed ${seed}, ${seconds} s, no debris${byField ? ", nothing waiting, the second in the field built whole" : ""} (${((performance.now() - t0) / 1000).toFixed(0)} s): ${b.size} failures, each step ${(1000 * STEP).toFixed(0)} ms`);
for (const [k, r] of Object.entries(by)) console.log(`  ${k}: ${r.all} failures; at another step: ${Object.values(r.late).reduce((m, v) => m + v, 0)} ${JSON.stringify(r.late)} (steps late: how many); never when waiting ${r.never}, only when waiting ${r.extra}`);
for (const l of list.sort().slice(0, Number(opt("list") ?? 12))) console.log(`    ${l}`);
const ends = (w: World) => ({ building: [...w.buildings, ...w.blocks].map((x) => x.dod), tree: w.trees!.states.map((x) => x.dod), pole: w.poles!.states.map((x) => x.dod) });
const [ea, eb] = [ends(A), ends(B)];
console.log(`  end up differently: ${(["building", "tree", "pole"] as const).map((k) => `${ea[k].filter((v, i) => v !== eb[k][i]).length} of ${ea[k].length} ${k}s`).join(", ")}`);
console.log(`  roughness: ${off.updates} updates in parts, ${off.differing} differ from a field built whole; at most ${off.nodes} nodes, by ${off.worst.toExponential(1)} in ln z0 (z0 ${(100 * (Math.exp(off.worst) - 1)).toFixed(2)}%), and ${(100 * off.wind).toFixed(3)}% in the wind 10 m up; nodes with z0 off by over 0.01%: ${size.some}, 0.1%: ${size.percent}, 1%: ${size.one}`);
for (const l of off.notes) console.log(`    ${l}`);
process.exit(0);
