/**
 * Scour calibration as the app runs (Spec 19 v1.6, TERR-19, BL-063 / BL-064). Two steps:
 *   npx tsx scripts/calibrate-scour.ts wind <preset> <speed factor> <out.json> [seed] [--single]
 *     one pass over open farmland; how long each of 300 core cells feels each 2 m wind (0.5 m/s bins)
 *   npx tsx scripts/calibrate-scour.ts fit <onset> <thinned> <stripped> <bare> <in.json>...
 *     the core's shares in each state for those constants, from the recorded winds (seconds)
 * The recorded wind includes the ground's own feedback (scoured ground is smoother) at the
 * constants the pass ran with, so a chosen set is confirmed with scripts/validate-scour-speed.ts.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { TRACK } from "../src/config/terrain";
import { PRESETS } from "../src/config/presets";
import { windAt } from "../src/core/wind/windField";
import { createSim } from "../src/sim/loop";

const BIN = 0.5;
const LO = 20;
const NB = 240;
interface Wind { preset: string; f: number; seed: number; mv: boolean; v: number; hist: number[][] }

const [mode, ...a] = process.argv.slice(2);
if (mode === "wind") {
  const [id, fs, out, sd] = a as [string, string, string, string?];
  const f = Number(fs), seed = Number(sd ?? 1) || 1, mv = !a.includes("--single");
  const pr = PRESETS.find((p) => p.id === id)!;
  const params = { ...pr.params, tUp: 0, tMature: 1e4, tRope: 0, heading: 0, turnRate: 0 };
  const v = (params.translationSpeed = params.translationSpeed! * f);
  const R = params.rMax!;
  const L = 1500;
  const sim = createSim({ buildings: false, multiVortex: mv, cover: { base: "farmland", rects: [] }, start: { x: -4 * R - L, z: 3000 } }, seed, params);
  const pts: { x: number; z: number; h: number[] }[] = [];
  for (let i = 0; i < 12; i++) for (let k = 0; k < 25; k++) pts.push({ x: -L + (i * L) / 12, z: 3000 - R + (k + 0.5) * ((2 * R) / 25), h: new Array<number>(NB).fill(0) });
  const dt = 1 / 60;
  const p = { x: 0, y: TRACK.sampleHeight, z: 0 };
  while (sim.snapshot.tornado.center.x < 2.5 * R - L / 12) {
    sim.advance(dt);
    const s = sim.snapshot.tornado, T = sim.snapshot.terrain;
    for (const q of pts) {
      if (Math.hypot(q.x - s.center.x, q.z - s.center.z) > 2.5 * R) continue;
      p.x = q.x;
      p.z = q.z;
      const w = windAt(p, s, T);
      const b = Math.floor((Math.hypot(w.x, w.z) - LO) / BIN);
      if (b >= 0) q.h[Math.min(b, NB - 1)]! += dt;
    }
  }
  sim.dispose();
  writeFileSync(out, JSON.stringify({ preset: id, f, seed, mv, v, hist: pts.map((q) => q.h) } satisfies Wind));
} else {
  const [us, d1, d2, d3] = a.slice(0, 4).map(Number) as [number, number, number, number];
  const rate = Array.from({ length: NB }, (_, b) => {
    const k = (LO + (b + 0.5) * BIN) / us;
    return k > 1 ? k * k * k * (1 - 1 / (k * k)) : 0;
  });
  console.log(`onset ${us} m/s, doses ${d1} / ${d2} / ${d3} s`);
  for (const f of a.slice(4)) {
    const w = JSON.parse(readFileSync(f, "utf8")) as Wind;
    const dose = w.hist.map((h) => h.reduce((s, t, b) => s + t * rate[b]!, 0));
    const peak = w.hist.map((h) => LO + (h.reduce((m, t, b) => (t > 0 ? b : m), -1) + 1) * BIN).sort((x, y) => x - y);
    const over = w.hist.map((h) => h.reduce((s, t, b) => s + (rate[b]! > 0 ? t : 0), 0));
    // each cell's soil strength is uniform in 1 ± TRACK.variation.soil: the share of cells past D
    const V = TRACK.variation.soil;
    const share = (D: number) => (100 * dose.reduce((s, x) => s + Math.min(1, Math.max(0, (x / D - (1 - V)) / (2 * V))), 0)) / dose.length;
    const mean = (x: number[]) => x.reduce((s, y) => s + y, 0) / x.length;
    console.log(
      `  ${w.preset.padEnd(11)} ×${w.f} (${w.v.toFixed(1)} m/s) seed ${w.seed}${w.mv ? "" : " single"}: thinned+ ${share(d1).toFixed(0)}%, stripped+ ${share(d2).toFixed(0)}%, bare ${share(d3).toFixed(0)}%; mean dose ${mean(dose).toFixed(1)} s, ${mean(over).toFixed(0)} s over the onset; peaks ${peak[Math.floor(peak.length / 10)]}–${peak[Math.floor(peak.length / 2)]}–${peak[Math.floor(0.9 * peak.length)]} m/s`,
    );
  }
}
