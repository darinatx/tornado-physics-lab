/**
 * Phase 11 validation: the pass-through check (`check-passthrough.ts`) for one chosen seed, so
 * the 20 s town pass and the detail-zone run can be repeated over seeds (that script runs seed 3).
 *   npx tsx scripts/passthrough-seeds.ts <seed> [seconds=20] [--detail] [--level=2] [--cap=N]
 * --detail: the detail zone on (IMP-17); --level=2: its houses at level 2 (HSE-12).
 * Prints one summary line per crossing kind and exits non-zero on any crossing that isn't
 * "below ground" in a member-only (--detail) run, or any crossing at all otherwise.
 */
import { DETAIL } from "../src/config/structure";
import { runPassThrough } from "../tests/harness/runPassthrough";

const args = process.argv.slice(2);
const nums = args.filter((a) => /^\d/.test(a)).map(Number);
const seed = nums[0] ?? 3;
const seconds = nums[1] ?? 20;
const detail = args.includes("--detail");
if (args.includes("--level=2")) (DETAIL as { level: 1 | 2 }).level = 2;
const capArg = args.find((a) => a.startsWith("--cap="));
const cap = capArg ? Number(capArg.slice(6)) : detail ? 1000 : 3000;
const r = await runPassThrough({ seconds, detail, cap, seed });
const s = r.monitor.summary(5);
console.log(
  `seed ${seed}: ${r.simS.toFixed(0)} s of sim in ${r.wallS.toFixed(0)} s · ${r.monitor.checked.toLocaleString()} piece-steps · up to ${r.peakPieces} pieces${detail ? ` · detail zone level ${DETAIL.level}` : ""}`,
);
const kinds = Object.keys(s.counts).sort();
if (!kinds.length) console.log("  No pass-through found.");
for (const k of kinds) console.log(`  ${k}: ${s.pieces[k]} pieces (${s.counts[k]} steps)`);
for (const v of s.examples)
  console.log(
    `    e.g. ${v.source} "${v.label}"${v.from === undefined ? "" : v.from === v.house ? " (its own house)" : ` (from #${v.from})`} ${v.kind} of house #${v.house} at t=${v.time.toFixed(2)} s, local (${v.at.x.toFixed(2)}, ${v.at.y.toFixed(2)}, ${v.at.z.toFixed(2)}) · ${v.detail}`,
  );
process.exit(kinds.filter((k) => !k.endsWith("below ground")).length ? 1 : 0);
