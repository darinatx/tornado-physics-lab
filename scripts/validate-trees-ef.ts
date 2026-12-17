/**
 * Phase 11 validation (measurement only, no model change): TREE-04's DI 27/28 check on the EF
 * scale's basis. TREE-04's test (`tests/validation/trees.test.ts`) ramps each tree's own crown
 * wind and compares it with the WSEC 2006 speeds; the EF speeds are 3-s gusts at 10 m over open
 * terrain (the basis BL-029 / BL-048 put both house models on). Here each lot and street tree
 * of the calibration town (Spec 03 v2.10's treed roughness) is passed by a calibration tornado
 * (`sampleTownPassCase`, the presets the house calibration uses), loaded as the sim loads it
 * (`TreeStand`: the wind at its centre of pressure in the town's roughness), and each DOD's
 * first occurrence is read from the 10 m open-terrain wind at the tree, as `tornadoPass` reads
 * houses. Kaplan–Meier medians (censored at the pass's 10 m peak), against DI 27/28.
 *   npx tsx scripts/validate-trees-ef.ts [trees=1500] [seed=11]
 */
import { SIM_DEFAULTS } from "../src/config/sim";
import { DAMAGE_STEP_INTERVAL } from "../src/config/buildings";
import { REPORT } from "../src/config/report";
import { failBound, newTreeState, pressureZ, stepTree, compliance } from "../src/core/trees/load";
import type { TreeEvent } from "../src/core/trees/load";
import { kmMedian } from "../src/core/damage/steadyRamp";
import { windAt, windBeta } from "../src/core/wind/windField";
import { calibrationTown, sampleTownPassCase } from "../src/sim/calibrationTown";
import { createRng } from "../src/sim/rng";
import { CALIBRATION } from "../src/config/buildings";
import { createWorld } from "../src/sim/world";

const MPH = 0.44704;
const [n = 1500, seed = 11] = process.argv.slice(2).map(Number);

/** WSEC 2006 Appendix A (pp. A-66, A-69), mph: expected, lower and upper bound, per DOD. */
const EF: Record<string, Record<number, [number, number, number]>> = {
  hardwood: { 1: [60, 48, 72], 2: [74, 61, 88], 3: [94, 76, 118], 4: [107, 93, 134] },
  pine: { 1: [60, 48, 72], 2: [75, 62, 88], 3: [87, 73, 113], 4: [104, 88, 128] },
};

const town = calibrationTown();
const world = createWorld(CALIBRATION.townSeed, true);
const trees = world.trees!.specs.filter((t) => t.setting === "lot" || t.setting === "street");
const rng = createRng(seed);
const dt = SIM_DEFAULTS.dt * DAMAGE_STEP_INTERVAL;

type Rec = { kind: string; first: number[]; peak10: number; ratio: number[] };
const recs: Rec[] = [];
const t0 = Date.now();
for (let k = 0; k < n; k++) {
  const t = trees[Math.floor(rng() * trees.length)]!;
  const c = sampleTownPassCase(rng);
  const s = c.state;
  const speed = Math.hypot(s.velocity.x, s.velocity.z);
  const dir = { x: s.velocity.x / speed, z: s.velocity.z / speed };
  const right = { x: -dir.z, z: dir.x };
  const cx = t.x - right.x * c.offset;
  const cz = t.z - right.z * c.offset;
  const span = 8 * s.rMax;
  const p = { x: t.x, y: pressureZ(t), z: t.z };
  const p10 = { x: t.x, y: REPORT.height, z: t.z };
  const st = newTreeState();
  const bound = failBound(t);
  const comp = compliance(t);
  const out: TreeEvent[] = [];
  const first = [Infinity, Infinity, Infinity, Infinity, Infinity];
  const ratio = [NaN, NaN, NaN, NaN, NaN];
  let peak10 = 0;
  for (let time = 0, x = -span; x <= span; time += dt, x += speed * dt) {
    const state = { ...s, center: { x: cx + dir.x * x, z: cz + dir.z * x } };
    const w = windAt(p, state, town.terrain);
    const u = Math.hypot(w.x, w.z);
    const w10 = windAt(p10, state, "open");
    peak10 = Math.max(peak10, Math.hypot(w10.x, w10.z) / MPH);
    const beta = u >= bound && st.mode === "standing" ? windBeta(p, state, town.terrain) : 0;
    out.length = 0;
    stepTree(t, st, w.x, w.z, beta, bound, time, out, comp);
    const dods = [st.dod >= 1, st.dod >= 2, st.mode === "uprooted", st.mode === "snapped"];
    dods.forEach((hit, i) => {
      if (hit && first[i + 1] === Infinity) {
        first[i + 1] = peak10;
        ratio[i + 1] = peak10 / (st.peakWind / MPH);
      }
    });
    if (st.mode !== "standing") break;
  }
  recs.push({ kind: t.kind, first, peak10, ratio });
}

// TREE-05 on the same basis: Virot et al.'s 42 m/s is a 10 m station gust (all failure modes).
{
  const s = recs.map((r) => {
    const f = Math.min(r.first[3]!, r.first[4]!);
    return Number.isFinite(f) ? { t: f, observed: true } : { t: r.peak10, observed: false };
  });
  const m = kmMedian(s) * MPH;
  console.log(`TREE-05 on the 10 m open basis: half failed (KM) at ${m.toFixed(1)} m/s (Virot 42, ${((m / 42 - 1) * 100).toFixed(0)}%; ±15% allowed) · ${s.filter((x) => x.observed).length}/${s.length} failed in their pass`);
}
console.log(`${n} tree passes (seed ${seed}, ${trees.length} lot/street trees in the calibration town) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
const names = ["", "DOD 1 small limbs", "DOD 2 large branches", "DOD 3 uprooted", "DOD 4 snapped"];
for (const kind of ["hardwood", "pine"]) {
  const rs = recs.filter((r) => r.kind === kind);
  for (const d of [1, 2, 3, 4]) {
    // Uprooting and snapping are exclusive: a tree that failed the other way is censored at the
    // wind it failed at (it can no longer show this mode), as is a tree the pass never broke.
    const other = d === 3 ? 4 : d === 4 ? 3 : 0;
    const samples = rs.map((r) =>
      Number.isFinite(r.first[d]!)
        ? { t: r.first[d]!, observed: true }
        : { t: other && Number.isFinite(r.first[other]!) ? r.first[other]! : r.peak10, observed: false },
    );
    const m = kmMedian(samples);
    const reached = samples.filter((x) => x.observed).length;
    const rat = rs.map((r) => r.ratio[d]!).filter(Number.isFinite).sort((a, b) => a - b);
    const ratMed = rat.length ? rat[Math.floor(rat.length / 2)]! : NaN;
    const [exp, lo, hi] = EF[kind]![d]!;
    const inside = (v: number) => (v >= lo && v <= hi ? "inside" : "OUTSIDE");
    // TREE-04's own statistic: the median wind among the trees that reached it (no censoring).
    const obs = samples.filter((x) => x.observed).map((x) => x.t).sort((a, b) => a - b);
    const cm = obs.length ? obs[Math.floor(obs.length / 2)]! : NaN;
    console.log(
      `${kind.padEnd(8)} ${names[d]!.padEnd(22)} 10 m open: median of those reached ${Number.isFinite(cm) ? cm.toFixed(0) : "–"} mph (${inside(cm)}, ${((cm / exp - 1) * 100).toFixed(0)}%) · KM ${Number.isFinite(m) ? m.toFixed(0) : "–"} mph (${inside(m)}) · EF ${exp} (${lo}–${hi}) · ${reached}/${rs.length} reached · 10 m open ÷ crown ${ratMed.toFixed(2)}`,
    );
  }
}
