/**
 * Phase 12 validation: the RFD's straight-line wind beside the tornado's track (Spec 11 v2.0–v2.4)
 * against field measurements. A mature storm over open ground (no houses): the peak 10 m wind at
 * each distance from the track, with the storm's winds and with the vortex's own, and the swath
 * where the storm's part alone passes damage thresholds.
 * References: surge peaks of 48 to at least 63 m/s in three high-end supercells (Lee & Finley 2022,
 * Wea. Forecasting 37), one with non-tornadic wind damage at least a mile south of the tornado;
 * Spec 11's own range for RFD 3-s gusts, 25–40 m/s.
 * Records only.
 *   npx tsx scripts/validate-rfd-swath.ts [--preset ef4-wedge] [--storm Classic|LP|HP]
 */
import { PRESETS } from "../src/config/presets";
import { windAt } from "../src/core/wind/windField";
import { createSim } from "../src/sim/loop";

const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const id = opt("--preset") ?? "ef4-wedge";
const type = (opt("--storm") ?? "Classic") as "Classic" | "LP" | "HP";
const pr = PRESETS.find((p) => p.id === id)!;
const params = { ...pr.params, tUp: 0, tMature: 60, tRope: 0, heading: 0, turnRate: 0, stormType: type };
const sim = createSim({ buildings: false, stormWinds: true, cover: { base: "farmland", rects: [] }, start: { x: 0, z: 0 } }, 1, params);
const zs = Array.from({ length: 121 }, (_, i) => -6000 + i * 100); // + right (south) of the track
const both = zs.map(() => 0), own = zs.map(() => 0), storm = zs.map(() => 0), when = zs.map(() => 0);
const p = { x: 0, y: 10, z: 0 };
// The storm moves steadily and changes over minutes, so the peak over a pass at a distance from the
// track is the largest along the track in a snapshot: taken at several stages of the mature life.
for (const t of [5, 20, 40, 58]) {
  while (sim.time < t) sim.advance(0.25);
  const s = sim.snapshot.tornado, T = sim.snapshot.terrain;
  const bare = { ...s, storm: undefined };
  const calm = { ...s, vMax: 0, updraftMax: 0, subvortices: undefined };
  zs.forEach((z, i) => {
    p.z = z;
    const h = (w: { x: number; z: number }) => Math.hypot(w.x, w.z);
    for (let x = -6000; x <= 6000; x += 50) {
      p.x = s.center.x + x;
      both[i] = Math.max(both[i]!, h(windAt(p, s, T)));
      own[i] = Math.max(own[i]!, h(windAt(p, bare, T)));
      const q = h(windAt(p, calm, T));
      if (q > storm[i]!) { storm[i] = q; when[i] = -x / 1000; }
    }
  });
}
sim.dispose();
const swath = (min: number) => {
  // beside the tornado: the storm's part over `min`, the vortex's own under it
  const k = zs.filter((_, i) => storm[i]! >= min && own[i]! < min);
  return k.length ? `${(Math.min(...k) / 1000).toFixed(1)} to ${(Math.max(...k) / 1000).toFixed(1)} km right (${(k.length * 0.1).toFixed(1)} km)` : "none";
};
const top = Math.max(...storm);
console.log(`${pr.name}, ${type}: the storm's peak 10 m gust ${top.toFixed(1)} m/s, ${(zs[storm.indexOf(top)]! / 1000).toFixed(1)} km right of the track, the tornado then ${when[storm.indexOf(top)]!.toFixed(1)} km past`);
for (const [m, n] of [[24, "DOD 1 on houses"], [29.06, "EF0, 65 mph"], [38.4, "EF1, 86 mph"]] as const) console.log(`  swath outside the vortex's own, storm >= ${m} m/s (${n}): ${swath(m)}`);
console.log("  right km: both / vortex / storm m/s: " + zs.filter((z) => z % 500 === 0 && Math.abs(z) <= 5000).map((z) => { const i = zs.indexOf(z); return `${z / 1000}: ${both[i]!.toFixed(0)}/${own[i]!.toFixed(0)}/${storm[i]!.toFixed(0)}`; }).join(", "));
