/**
 * Calibrates one building type's capacities (Spec 22, BLDG-09) so standard buildings reach each
 * DOD at the EF scale's expected wind, then reports the ratio of each to its engineering value.
 *   npx tsx scripts/calibrate-blocks.ts stripMall [buildings] [rounds]
 */
import { BLOCK_CALIBRATION_DOD, BLOCK_CAPACITY, BLOCK_ENGINEERING, BLOCK_TYPES } from "../src/config/blockTypes";
import type { BlockPart, BlockTypeId } from "../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../src/config/damageIndicators";
import { blockMedians } from "../src/sim/blockCalibration";

const type = process.argv[2] as BlockTypeId;
const n = Number(process.argv[3] ?? 160);
const rounds = Number(process.argv[4] ?? 12);
const rows = DAMAGE_INDICATORS[BLOCK_TYPES[type].di].rows;
const caps = { ...BLOCK_CAPACITY[type] };
const dods = BLOCK_CALIBRATION_DOD[type];
const line = (m: number[]) => rows.map((r) => `${m[r.dod]!.toFixed(0)}/${r.expected}`).join("  ");

for (let k = 0; k < rounds; k++) {
  // The same buildings and tornadoes every round, so the iteration converges.
  const m = blockMedians(type, n, 100, "standard", caps, 4);
  console.log(`${type} ${k}: ${line(m)}`);
  for (const [p, d] of Object.entries(dods) as [BlockPart, number][]) {
    if (!d) continue;
    const got = m[d]!;
    const e = BLOCK_ENGINEERING[type][p]!;
    const f = Number.isFinite(got) ? (rows[d - 1]!.expected / got) ** (k < rounds / 2 ? 1.4 : 0.8) : 0.75;
    // Beyond 0.5–2 × the engineering value the loads are wrong, not the capacity (Spec 22).
    caps[p] = Math.min(2 * e, Math.max(0.5 * e, caps[p]! * f));
  }
}
console.log(`${type} check: ${line(blockMedians(type, n * 2, 7, "standard", caps, 4))}`);
console.log(
  Object.entries(caps)
    .map(([p, v]) => `${p}: ${Math.round(v!)}, // ${(v! / BLOCK_ENGINEERING[type][p as BlockPart]!).toFixed(2)}×`)
    .join("\n"),
);
