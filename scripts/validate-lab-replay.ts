/**
 * Phase 14 validation: LAB-14's second half over seeds of one's own (BL-022). The test takes three seeds (3, 5, 7) and allows 10% between the recorded pieces that
 * reach the house in the storm they were recorded in and in the replay: about 150 of each, so chance alone is about 12%. More seeds tell a replay that is off from
 * one that scatters. The passes and the counts are the test's own.
 *   npx tsx scripts/validate-lab-replay.ts 3 5 7 ...
 * It uses nothing newer than `phase-13-done`, so it runs there too.
 */
import type { Piece } from "../src/core/debris/piece";
import { createLab } from "../src/sim/lab";
import type { Lab, LabSetup, LabWind } from "../src/sim/lab";
import { initRapier } from "../src/sim/structureWorld";

await initRapier();
const wind: LabWind = { kind: "pass", presetId: "ef3-strong", headingDeg: 0, offset: 0, lifecycle: "mature" };
const setup = (seed: number): LabSetup => ({ houses: 1, model: "component", dispersion: true, cls: "standard", surroundings: "neighborhood", seed, donors: false }) as LabSetup;

/** Until the tornado is 1.5 core radii past the block, as the test does. */
function runPast(lab: Lab, past: number): void {
  const s = lab.sim.snapshot.tornado;
  const end = Math.min((Math.hypot(s.center.x, s.center.z) + past) / Math.hypot(s.velocity.x, s.velocity.z), lab.sim.snapshot.lifetime);
  while (lab.sim.time < end - 1e-9) lab.advance(0.25);
}

for (const seed of process.argv.slice(2).map(Number)) {
  const t0 = performance.now();
  const lab = await createLab(setup(seed), wind, { passThrough: false });
  const target = lab.block[0]!;
  const rec = lab.recordDebris(target);
  const firstVn = new Map<Piece, number>();
  lab.sim.observe({
    impact: (house, q, _path, p) => {
      if (p && house === target && !firstVn.has(p)) firstVn.set(p, q.missile.speed);
    },
  });
  runPast(lab, 1.5 * 170);
  const recording = rec.stop();
  const sources = rec.sources;
  lab.dispose();

  const again = await createLab(setup(seed), wind, { passThrough: false, replay: { recording, house: 0, wind: "recorded" } });
  const launchOf = new Map<Piece, number>();
  const repVn = new Map<number, number>();
  again.sim.observe({
    impact: (house, q, _path, p) => {
      if (house !== 0 || !p) return;
      if (!launchOf.has(p)) for (const l of again.launcher.launched) if (l.piece) launchOf.set(l.piece, l.i);
      const i = launchOf.get(p);
      if (i !== undefined && !repVn.has(i)) repVn.set(i, q.missile.speed);
    },
  });
  again.advance(recording.seconds);
  again.dispose();

  const n = { rec: 0, rep: 0, both: 0 };
  let [vRec, vRep] = [0, 0];
  recording.pieces.forEach((_p, k) => {
    const src = sources[k];
    const v = src ? firstVn.get(src) : undefined;
    const w = repVn.get(k);
    if (v !== undefined) (n.rec++, (vRec += v));
    if (w !== undefined) (n.rep++, (vRep += w));
    if (v !== undefined && w !== undefined) n.both++;
  });
  console.log(JSON.stringify({ seed, pieces: recording.pieces.length, ...n, vRec: +vRec.toFixed(2), vRep: +vRep.toFixed(2), s: +((performance.now() - t0) / 1000).toFixed(0) }));
}
process.exit(0);
