/**
 * Phase 15 validation: every preset's EF rating and EF0 path width with seeds the phase didn't use (Spec 07 INST-05, Spec 01 WIND-24, WIND-21), as the app
 * runs it: the storm's track and winds, suction vortices. Runs on the code of two commits (copy it into the other checkout). Records only.
 *   npx tsx scripts/validate-presets.ts <preset id,...|all> [seeds=11,12,13,14]
 * The rating: the readout every 2 s over the mature phase's first 120 s. The width: where the 10 m wind over open ground reaches 65 mph as the tornado and its storm
 * go by as they are 30 s into the mature phase, both sides together, leaving out places where the storm's own wind makes up more than half (Spec 16 v1.13).
 */
import { PRESETS } from "../src/config/presets";
import { mphToMs } from "../src/core/wind/efScale";
import { carriedWeight, windAt } from "../src/core/wind/windField";
import { sampleSurface } from "../src/core/storm/surfaceSample";
import type { TornadoState } from "../src/core/wind/types";
import { createSim } from "../src/sim/loop";
import { computeReadout } from "../src/ui/readout";

const [which = "all", list = "11,12,13,14"] = process.argv.slice(2);
const EF0 = mphToMs(65);

function width(s: TornadoState): number {
  const v = Math.hypot(s.velocity.x, s.velocity.z);
  const [dx, dz] = [s.velocity.x / v, s.velocity.z / v];
  const edge = (side: 1 | -1): number => {
    let last = 0;
    for (let y = 10; y < 8000; y += 10) {
      let hit = false;
      for (let x = -2 * y - 1500; x <= 2 * y + 1500 && !hit; x += 25) {
        const p = { x: s.center.x + x * dx - side * y * dz, y: 10, z: s.center.z + x * dz + side * y * dx };
        const w = windAt(p, s, "open");
        const u = Math.hypot(w.x, w.z);
        if (u < EF0) continue;
        const o = sampleSurface(s.storm!, p.x, p.z);
        hit = (1 - carriedWeight(Math.hypot(p.x - s.center.x, p.z - s.center.z), s)) * Math.hypot(o.x, o.z) <= u / 2;
      }
      if (hit) last = y;
      else if (y > 3 * s.rMax) break;
    }
    return last;
  };
  return edge(1) + edge(-1);
}

for (const p of PRESETS) {
  if (which !== "all" && !which.split(",").includes(p.id)) continue;
  for (const seed of list.split(",").map(Number)) {
    const sim = createSim({ buildings: false, track: "storm", stormWinds: true, multiVortex: true }, seed, p.params);
    const track = sim.snapshot.groundTrack;
    track.update = track.updateVortices = () => {};
    const { tUp, tMature } = sim.params;
    const end = tUp + Math.min(tMature, 120);
    const mph: number[] = [];
    const efs: number[] = [];
    let wide = NaN;
    for (let k = 1; ; k++) {
      sim.advance(0.25);
      if (sim.time >= end - 1e-9) break;
      if (sim.time <= tUp || k % 8) continue;
      if (Number.isNaN(wide) && sim.time >= tUp + 30) wide = width(sim.snapshot.tornado);
      const r = computeReadout(sim.snapshot);
      mph.push(r.mph);
      efs.push(r.ef ?? -1);
    }
    const sorted = [...mph].sort((a, b) => a - b);
    efs.sort((a, b) => a - b);
    const ef = efs[Math.floor((efs.length - 1) / 2)]!;
    console.log(`${p.id} seed ${seed}: median ${sorted[Math.floor((sorted.length - 1) / 2)]!.toFixed(1)} mph EF${ef}${ef === p.ef ? "" : `  NOT EF${p.ef}`}, ${sorted[0]!.toFixed(0)}-${sorted[sorted.length - 1]!.toFixed(0)} mph, EF0 path ${wide} m`);
    sim.dispose();
  }
}
process.exit(0);
