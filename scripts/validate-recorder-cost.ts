/**
 * What the storm recorder adds to the EF4 town pass's physics step (REP-15, under 5%), one pair of
 * runs at a time, side by side (tests/harness/recorderCost.ts, as REP-15's own test measures it).
 *   npx tsx scripts/validate-recorder-cost.ts [pairs = 3]     (about a minute a pair)
 */
import { recorderPair } from "../tests/harness/recorderCost";

for (let i = 1; i <= Number(process.argv[2] ?? 3); i++) {
  const { off, on, extra } = await recorderPair();
  console.log(`pair ${i}: ${off.ms.toFixed(3)} ms/step without the recorder, ${on.ms.toFixed(3)} with it (${(100 * extra).toFixed(1)}%); report built in ${on.buildMs.toFixed(0)} ms`);
}
