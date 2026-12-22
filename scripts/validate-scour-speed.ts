/**
 * Phase 12 validation: does a slower tornado still scour more once it has suction vortices (Spec 19,
 * TERR-18, TERR-19)? A preset crosses open farmland at a share of its forward speed; over 2 km of
 * its path, the core's cells by state, and, at 300 of them, the ground track's scour dose against
 * the wind's own at 2 m integrated every physics step.
 * Records only.
 *   npx tsx scripts/validate-scour-speed.ts [--preset ef4-wedge] [--speed 1] [--seed 1] [--single] [--vpeak 59]
 */
import { TRACK } from "../src/config/terrain";
import { PRESETS } from "../src/config/presets";
import { windAt } from "../src/core/wind/windField";
import { scourRate, TRACK_STATE } from "../src/sim/groundTrack";
import { createSim } from "../src/sim/loop";

const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const id = opt("--preset") ?? "ef4-wedge", f = Number(opt("--speed") ?? 1), seed = Number(opt("--seed") ?? 1);
const mv = !args.includes("--single");
const pr = PRESETS.find((p) => p.id === id)!;
const params = { ...pr.params, ...(opt("--vpeak") ? { vPeak: Number(opt("--vpeak")) } : {}), tUp: 0, tMature: 900, tRope: 0, heading: 0, turnRate: 0 };
params.translationSpeed = params.translationSpeed! * f;
const v = params.translationSpeed, R = params.rMax!;
const sim = createSim({ buildings: false, multiVortex: mv, cover: { base: "farmland", rects: [] }, start: { x: -4 * R - 2000, z: 3000 } }, seed, params);
// the check cells: a 12 × 25 grid over the path's middle and the core's width, at cell centres
const pts: { x: number; z: number; dose: number; peak: number; over: number }[] = [];
for (let a = 0; a < 12; a++) for (let b = 0; b < 25; b++) pts.push({ x: 2 * Math.floor((-2000 + a * 97) / 2) + 1, z: 2 * Math.floor((3000 - R + (b + 0.5) * ((2 * R) / 25)) / 2) + 1, dose: 0, peak: 0, over: 0 });
const dt = 1 / 60;
const p = { x: 0, y: TRACK.sampleHeight, z: 0 };
while (sim.time < (8 * R + 2000) / v) {
  sim.advance(dt);
  const s = sim.snapshot.tornado, T = sim.snapshot.terrain;
  for (const q of pts) {
    if (Math.hypot(q.x - s.center.x, q.z - s.center.z) > 1.6 * R) continue;
    p.x = q.x;
    p.z = q.z;
    const w = windAt(p, s, T);
    const u = Math.hypot(w.x, w.z);
    q.peak = Math.max(q.peak, u);
    q.dose += scourRate(u, 0) * dt;
    if (u > TRACK.scourOnset) q.over += dt;
  }
}
const tr = sim.snapshot.groundTrack;
const core: number[] = [];
for (let x = -2400; x <= -400; x += 4) for (let dz = -R; dz <= R; dz += 2) core.push(tr.cellAt(x, 3000 + dz)?.state ?? 0);
const share = (n: number) => ((100 * core.filter((s) => s >= n).length) / core.length).toFixed(0);
const mean = (g: (q: (typeof pts)[number]) => number) => pts.reduce((s, q) => s + g(q), 0) / pts.length;
console.log(
  `${pr.name} at ${v.toFixed(1)} m/s, V_peak ${params.vPeak}, seed ${seed}, ${mv ? "suction vortices" : "single vortex"}: core thinned or more ${share(TRACK_STATE.thinned)}%, stripped or bare ${share(TRACK_STATE.stripped)}%, bare ${share(TRACK_STATE.bare)}%; ` +
    `300 cells: mean dose ${mean((q) => tr.cellAt(q.x, q.z)?.dose ?? 0).toFixed(2)} s, the wind's own ${mean((q) => q.dose).toFixed(2)} s; mean peak at 2 m ${mean((q) => q.peak).toFixed(1)} m/s (onset ${TRACK.scourOnset}), ${mean((q) => q.over).toFixed(1)} s over the onset`,
);
sim.dispose();
