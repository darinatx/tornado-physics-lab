/**
 * Phase 14 validation: does anything fail late because it was waiting for its wind? Buildings, trees, poles and parked vehicles (and, with a detail
 * spot, detailed houses' loads) are looked at only when the wind could have reached what breaks them (Spec 03 DMG-18, DMG-19, Spec 15 v1.21,
 * Spec 23, Spec 09 STR-43). Each storm here runs twice, as the app runs it and with everything looked at at every step and a tree's full load worked
 * out wherever its rough bound is passed, and every failure is compared by its step. Slice D did this for one EF4 pass; these are the tornadoes that strain a wait.
 * On the first of the two runs, besides:
 *   - everything that moves is checked against all standing walls, roofs, floors and slabs at each debris step (IMP-01), with the alarm for impossible values on;
 *   - the roughness field, updated in parts (TERR-32), against one built afresh from the town as it stands.
 *   npx tsx scripts/validate-waits.ts <case> [--seed=N] [--town=houses] [--list=20] [--seconds=N] [--off=buildings,trees,poles,vehicles,detail]
 * `--off` names what no longer waits in the second run (all of them if left out).
 * Cases: storm-cases.ts. `again`: a second storm after a reset against the same storm in a new sim.
 */
import { VEHICLE_MOTION } from "../src/config/vehicles";
import { DETAIL } from "../src/config/structure";
import { WAITING } from "../src/sim/buildingWait";
import { createLocalBackend } from "../src/sim/detailBackend";
import { createSim } from "../src/sim/loop";
import type { Sim } from "../src/sim/loop";
import { PassThroughMonitor } from "../src/sim/passThrough";
import type { Tracked } from "../src/sim/passThrough";
import { initRapier } from "../src/sim/structureWorld";
import { TownRoughness } from "../src/sim/terrain";
import { defaultParams } from "../src/sim/types";
import type { World } from "../src/sim/world";
import { DETAIL_SPOTS, movingThings } from "../tests/harness/detailSpot";
import { hanging, known, SanityMonitor } from "../tests/harness/sanity";
import { CASES } from "./storm-cases";

const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const name = args.find((a) => !a.startsWith("--")) ?? "";
const C = CASES[name];
if (!C) throw new Error(`cases: ${Object.keys(CASES).join(", ")}`);
if (opt("seconds")) C.seconds = Number(opt("seconds"));
const seed = Number(opt("seed") ?? C.seed);
const off = (what: string) => !opt("off") || opt("off")!.split(",").includes(what);
const town = (opt("town") ?? "mixed") as "mixed" | "houses";
await initRapier();

const heading = ((C.params.heading ?? defaultParams().heading) * Math.PI) / 180;
const back = (C.params.translationSpeed ?? 12) * C.arrive;
const spot = C.detail && DETAIL_SPOTS[C.detail];
const start = spot ? { x: spot.x - 1.6 * C.params.rMax!, z: spot.z - spot.north } : { x: -Math.cos(heading) * back, z: Math.sin(heading) * back };

interface Run {
  log: string[];
  peaks: number[];
  inside: number[];
  treePeaks: number[];
  ends: string;
  looks: string;
  notes: string[];
}

/** Each roughness update in parts, against a field built whole from the same town. */
const rough = { on: false, n: 0, worst: 0 };
{
  const real = TownRoughness.prototype.update;
  TownRoughness.prototype.update = function (this: TownRoughness, ...a: Parameters<typeof real>) {
    const changed = real.apply(this, a);
    if (!rough.on || !changed) return changed;
    const [buildings, track, trees, states] = a;
    const whole = new TownRoughness(this.cover, buildings, trees, (this as unknown as { blocks: ConstructorParameters<typeof TownRoughness>[3] }).blocks);
    real.call(whole, buildings, track, trees, states);
    rough.n++;
    const [f, g] = [this.field, whole.field];
    const pairs: [Float32Array, Float32Array][] = [[f.lnZ0, g.lnZ0], ...f.eff.map((e, i): [Float32Array, Float32Array] => [e, g.eff[i]!])];
    for (const [x, y] of pairs)
      for (let i = 0; i < x.length; i++) {
        const d = Math.abs(x[i]! - y[i]!);
        if (!(d <= rough.worst)) rough.worst = d;
      }
    return changed;
  };
}

/** Waits off: what the code did before there were any. */
function every(sim: Sim): void {
  const { trees, poles } = sim.world;
  if (trees && off("trees")) {
    trees.everyStep = true;
    (trees as unknown as { sharp: Uint8Array }).sharp.fill(1); // (its own failure wind is never worked out: the full load, from the rough bound on)
  }
  if (poles && off("poles")) poles.everyStep = true;
}

function run(waits: boolean, opts: { first?: number } = {}): Run {
  WAITING.on = waits || !off("buildings");
  (VEHICLE_MOTION as { maxSkip: number }).maxSkip = waits || !off("vehicles") ? 15 : 1;
  (DETAIL as { waitSteps: number }).waitSteps = waits || !off("detail") ? 15 : 0;
  const watch = waits && !opts.first;
  rough.on = watch;
  const alarm = new SanityMonitor(() => sim);
  const sim: Sim = createSim(
    { town, heavy: alarm.heavy, start, stormWinds: true, multiVortex: true, lofting: true, ...(spot ? { area: { x: spot.x, z: spot.z, radius: 300 } } : {}), ...C!.config },
    opts.first ?? seed,
    C!.params,
    spot ? (_s, b, _t, blocks) => createLocalBackend(b, 1, blocks) : undefined,
  );
  const log: string[] = [];
  const hook = () => {
    const w = sim.world as World;
    const say = (t: number, text: string) => log.push(`${t.toFixed(4).padStart(9)} ${text}`);
    const { update } = w;
    w.update = (dt, s, terrain, time, f, g) =>
      update.call(w, dt, s, terrain, time, (b, r) => (say(time, `house ${b.id} ${r.part} ${r.index}`), f?.(b, r)), (b, r) => (say(time, `${b.type} ${b.id} ${r.part} ${r.index}`), g?.(b, r)));
    if (w.trees) {
      const T = w.trees;
      const u = T.update.bind(T);
      T.update = (s, terrain, time, f) => u(s, terrain, time, (h) => (say(time, `tree ${h.index} ${h.event}`), f?.(h)));
    }
    if (w.vehicles) {
      const V = w.vehicles;
      const st = V.start.bind(V);
      V.start = (i, time, mph) => {
        if (V.states[i]!.time === Infinity) say(time, `vehicle ${i} ${V.specs[i]!.kind} set off by ${mph ? "the wind" : "a hit"}`);
        st(i, time, mph);
      };
    }
    if (!waits) every(sim);
  };
  hook();
  sim.observe({ detailFailure: (h, f, t) => void log.push(`${t.toFixed(4).padStart(9)} detailed house ${h} ${f.label} ${f.con ?? ""}`) });
  if (spot) sim.setDetailFocus({ x: spot.x, z: spot.z });
  const notes: string[] = [];
  if (opts.first !== undefined) {
    while (sim.time < 10) sim.advance(1 / 60);
    sim.reset(seed, town);
    hook();
    log.length = 0;
  }
  const monitor = watch ? new PassThroughMonitor(sim.world.buildings, sim.world.blocks) : null;
  const dods = sim.world.poles?.states.map((p) => p.dod) ?? [];
  const todo = [...(C!.set ?? [])];
  let peak = 0;
  let vortices = 0;
  while (sim.time < C!.seconds - 1e-9) {
    if (todo.length && sim.time >= todo[0]![0] - 1e-9) sim.setParams(todo.shift()![1]);
    sim.advance(1 / 60);
    sim.world.poles?.states.forEach((p, i) => {
      if (p.dod !== dods[i]) log.push(`${sim.time.toFixed(4).padStart(9)} pole ${i} at ${p.dod}`);
      dods[i] = p.dod;
    });
    const sv = sim.snapshot.tornado.subvortices;
    if (sv) vortices = Math.max(vortices, sv.weight);
    if (!monitor) continue;
    const moving: Tracked[] = movingThings(sim);
    sim.world.vehicles?.states.forEach((s, i) => {
      if (s.time !== Infinity && s.moving) moving.push({ key: `v${i}`, source: "vehicle", label: sim.world.vehicles!.specs[i]!.kind, pos: { x: s.pos[0], y: s.pos[1], z: s.pos[2] } });
    });
    peak = Math.max(peak, moving.length);
    monitor.observe(sim.time, moving);
    alarm.step(sim);
  }
  const all = [...sim.world.buildings, ...sim.world.blocks];
  if (monitor) {
    const s = monitor.summary(6);
    const kinds = Object.keys(s.counts).sort();
    notes.push(`tornado: vortices' weight up to ${vortices.toFixed(2)}, ${sim.snapshot.tornado.subvortices?.count ?? "–"} of them · DODs ${(sim.world as World).histogram.join(" ")}`);
    notes.push(`pass-through: ${monitor.checked.toLocaleString()} positions, up to ${peak} things moving: ${kinds.length ? kinds.map((k) => `${k} ${s.pieces[k]} (${s.counts[k]} steps)`).join(", ") : "none"}`);
    for (const v of s.examples) notes.push(`   ${v.source} "${v.label}" (from #${v.from}) ${v.kind} of #${v.house} at ${v.time.toFixed(2)} s, local (${v.at.x.toFixed(2)}, ${v.at.y.toFixed(2)}, ${v.at.z.toFixed(2)}) · ${v.detail}`);
    const alarms = alarm.finish(sim);
    notes.push(`alarm (${alarm.hits} hits looked at): ${JSON.stringify(alarms.filter((a) => !known(a)))}, known kinds ${alarms.filter(known).length}`);
    const { heavy, up } = hanging(sim);
    notes.push(`hanging: ${up.length} of ${heavy} heavy pieces at rest${up.map((p) => `; ${p.def.label} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`).join("")}`);
    notes.push(`roughness: ${rough.n} updates in parts, at most ${rough.worst.toExponential(1)} from a field built whole`);
  }
  let h = 0;
  const mix = (x: number) => (h = (Math.imul(h ^ Math.round(x * 1e4), 0x01000193) + 0x9e3779b9) | 0);
  for (const p of [...sim.debris.pieces, ...sim.debris.settled]) mix(p.pos.x), mix(p.pos.y), mix(p.pos.z);
  for (const s of sim.world.vehicles?.states ?? []) s.pos.forEach(mix);
  const w = sim.world as World;
  const out: Run = {
    log,
    peaks: all.map((b) => b.peakMph),
    inside: all.map((b) => ("samples" in b ? Math.max(...b.deficitIn) : b.deficitIn)),
    treePeaks: sim.world.trees?.states.map((t) => t.peakWind) ?? [],
    ends: (h >>> 0).toString(16),
    looks: `${w.looks} at buildings, ${sim.world.trees?.checks ?? 0} at trees, ${sim.world.poles?.checks ?? 0} at poles`,
    notes,
  };
  if (!spot) sim.dispose(); // (closing a detail zone can crash the physics library: BL-100)
  return out;
}

const t0 = performance.now();
const a = run(true, name === "again" ? { first: 40 } : {});
const b = run(name === "again");
const by = (r: Run) => [...r.log].sort();
const [x, y] = [by(a), by(b)];
const [sx, sy] = [new Set(x), new Set(y)];
const only = [...x.filter((l) => !sy.has(l)).map((l) => `${l}   ${name === "again" ? "after the reset" : "waiting"} only`), ...y.filter((l) => !sx.has(l)).map((l) => `${l}   ${name === "again" ? "new sim" : "every step"} only`)].sort();
const most = (p: number[], q: number[]) => p.reduce((m, v, i) => Math.max(m, Math.abs(v - q[i]!)), 0);
console.log(`\n${name}, ${town} town, seed ${seed}, ${C.seconds} s (${((performance.now() - t0) / 1000).toFixed(0)} s): ${name === "again" ? "after a reset against a new sim" : "waiting against every step"}${opt("off") ? `, only ${opt("off")} not waiting` : ""}`);
const kinds: Record<string, number> = {};
for (const l of x) {
  const k = l.trim().split(" ")[1]!;
  kinds[k] = (kinds[k] ?? 0) + 1;
}
console.log(`  failures: ${x.length} and ${y.length}; ${only.length ? `${only.length} DIFFER` : "all at the same steps"} · in the same order: ${JSON.stringify(a.log) === JSON.stringify(b.log)} · ${JSON.stringify(kinds)}`);
for (const l of only.slice(0, Number(opt("list") ?? 16))) console.log(`    ${l}`);
console.log(`  largest difference: peak wind at a building ${most(a.peaks, b.peaks).toFixed(3)} mph, at a tree ${most(a.treePeaks, b.treePeaks).toFixed(3)} m/s, pressure inside ${most(a.inside, b.inside).toFixed(3)} Pa`);
console.log(`  where everything ended: ${a.ends} and ${b.ends}`);
console.log(`  looks: ${a.looks} · every step: ${b.looks}`);
for (const n of a.notes) console.log(`  ${n}`);
process.exit(0);
