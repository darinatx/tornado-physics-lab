/**
 * Calibrates one kind of building's capacities (Spec 22, BLDG-09) so standard buildings reach each
 * DOD at the EF scale's expected wind, then reports the ratio of each to its engineering value. A
 * building of several blocks is calibrated whole: its blocks' parts move together.
 *   npx tsx scripts/calibrate-blocks.ts stripMall [buildings] [rounds]
 */
import { BLOCK_CALIBRATION_DOD, BLOCK_CAPACITY, BLOCK_ENGINEERING, BLOCK_TYPES, BUILDING_KINDS } from "../src/config/blockTypes";
import type { BlockCapacities, BlockTypeId, BuildingKind, CapacityKey } from "../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../src/config/damageIndicators";
import { blockMedians } from "../src/sim/blockCalibration";

const kind = process.argv[2] as BuildingKind;
const n = Number(process.argv[3] ?? 160);
const rounds = Number(process.argv[4] ?? 12);
const types = [...new Set<BlockTypeId>(BUILDING_KINDS[kind])];
const rows = DAMAGE_INDICATORS[BLOCK_TYPES[types[0]!].di].rows;
const caps = Object.fromEntries(types.map((t) => [t, { ...BLOCK_CAPACITY[t] }])) as Record<BlockTypeId, BlockCapacities>;
const line = (m: number[]) => rows.map((r) => `${m[r.dod]!.toFixed(0)}/${r.expected}`).join("  ");

for (let k = 0; k < rounds; k++) {
  // The same buildings and tornadoes every round, so the iteration converges.
  const m = blockMedians(kind, n, 100, "standard", caps, 4);
  console.log(`${kind} ${k}: ${line(m)}`);
  for (const t of types)
    for (const [p, d] of Object.entries(BLOCK_CALIBRATION_DOD[t]) as [CapacityKey, number][]) {
      if (!d) continue;
      const got = m[d]!;
      const e = BLOCK_ENGINEERING[t][p]!;
      const f = Number.isFinite(got) ? (rows[d - 1]!.expected / got) ** (k < rounds / 2 ? 1.4 : 0.8) : 0.75;
      // Beyond 0.5–2 × the engineering value the loads are wrong, not the capacity (Spec 22).
      caps[t][p] = Math.min(2 * e, Math.max(0.5 * e, caps[t][p]! * f));
    }
}
console.log(`${kind} check: ${line(blockMedians(kind, n * 2, 7, "standard", caps, 4))}`);
for (const t of types)
  console.log(
    `${t}\n${Object.entries(caps[t])
      .map(([p, v]) => `  ${p}: ${v! < 10 ? v!.toFixed(3) : Math.round(v!)}, // ${(v! / BLOCK_ENGINEERING[t][p as CapacityKey]!).toFixed(2)}×`)
      .join("\n")}`,
  );
