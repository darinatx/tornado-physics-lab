/**
 * Phase 13 validation: how much glass downtown's towers lose (Spec 22, slice C) against the Fort Worth tornado of 28 March 2000, which
 * the phase didn't use. A narrow (path at most 200 m), weakening tornado went through downtown: the ten-story, glass-faced Mallick
 * Tower lost most of its glass, the 35-story Bank One Tower 80% of its 3,000 windows, the UPR building beside its path 1,300 of 5,000,
 * to flying debris; no frame failed. (Marshall & Foster 2002, 21st Conf. on Severe Local Storms; NWS Fort Worth's ten-year review.)
 * Here a tornado of that size goes between the two towers: each framed building's share of glazed bays with broken glass or none,
 * with its distance from the track and the strongest 10 m gust it saw.
 *   npx tsx scripts/validate-tower-glass.ts <vPeak m/s> <rMax m> [z offset m] [seed]
 */
import { BLOCK_TYPES } from "../src/config/blockTypes";
import { MS_PER_MPH } from "../src/config/units";
import { BAY } from "../src/core/blocks/types";
import { windAt } from "../src/core/wind/windField";
import { createSim } from "../src/sim/loop";
import { createWorld } from "../src/sim/world";
import { initRapier } from "../src/sim/structureWorld";

const [vPeak = 38, rMax = 50, dz = 0, seed = 1] = process.argv.slice(2).map(Number);
await initRapier();
const towers = createWorld(seed, true, undefined, undefined, undefined, undefined, "mixed").blocks.filter((b) => b.type === "highRise");
const at = { x: (towers[0]!.x + towers[1]!.x) / 2, z: (towers[0]!.z + towers[1]!.z) / 2 };
const radius = 300;
const speed = 13;
const sim = createSim(
  { town: "mixed", start: { x: at.x - radius - 3 * rMax, z: at.z + dz }, stormWinds: true, multiVortex: true, lofting: true, area: { ...at, radius } },
  seed,
  { vPeak, rMax, translationSpeed: speed, updraftMax: 30, cloudBase: 450, tUp: 1, tMature: 300, heading: 0 },
);
const framed = sim.world.blocks.filter((b) => BLOCK_TYPES[b.type].family === "framed" && b.type !== "penthouse");
const peak = framed.map(() => 0);
const until = (2 * radius + 6 * rMax) / speed;
for (let n = 0; sim.time < until; n++) {
  sim.advance(1 / 60);
  if (n % 6) continue;
  const s = sim.snapshot.tornado;
  framed.forEach((b, i) => {
    const w = windAt({ x: b.x, y: 10, z: b.z }, s, "open");
    peak[i] = Math.max(peak[i]!, Math.hypot(w.x, w.z) / MS_PER_MPH);
  });
}
const rows = framed.map((b, i) => {
  const glazed = b.bays.map((w, k) => [w, b.bayState[k]!] as const).filter(([w]) => w.glass);
  const lost = glazed.filter(([, st]) => st & (BAY.glass | BAY.wall)).length;
  return { type: b.type, stories: b.stories, "from the track (m)": Math.round(b.z - at.z - dz), "10 m gust (mph)": Math.round(peak[i]!), glazed: glazed.length, "lost (%)": Math.round((100 * lost) / Math.max(1, glazed.length)), dod: b.dod };
});
console.log(`vPeak ${vPeak} m/s, rMax ${rMax} m, offset ${dz} m, seed ${seed}; towers at`, towers.map((t) => [Math.round(t.x), Math.round(t.z), t.stories]));
console.table(rows.filter((r) => r.type === "highRise"));
console.table(rows.filter((r) => r.type !== "highRise" && Math.abs(r["from the track (m)"]) < 200).sort((a, b) => b.stories - a.stories).slice(0, 14));
process.exit(0);
