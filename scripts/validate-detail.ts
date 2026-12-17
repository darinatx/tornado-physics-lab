/**
 * Validation of detailed houses against DI 2 (Spec 09 v0.24, STR-24): standard houses at random
 * sites of the default town, in its roughness field, each passed by a random preset tornado
 * (the component model's calibration stage 1 cases, Spec 03); Kaplan–Meier median 10 m
 * open-terrain peak (the EF scale's basis) at first reaching each DOD vs the DI 2 expected speed.
 *   VALIDATE_PRESETS=ef5-extreme …   only these presets (DOD 10 needs passes that sweep slabs)
 *   OPEN_SITES=1 …   the old measure (v0.22): strong passes over open ground, roof-height peak
 *   npx tsx scripts/validate-detail.ts [houses=40] [seed=100] [workers=8]
 *   DETAIL_LEVEL=2 npx tsx scripts/validate-detail.ts …   level 2 houses (Spec 14)
 * Runs houses in parallel child processes.
 */
import { fork } from "node:child_process";
import { DI2_DODS } from "../src/config/buildings";
import { createHouse } from "../src/core/damage/building";
import { kmMedian, samplePassCase } from "../src/core/damage/steadyRamp";
import { calibrationTown, sampleTownPassCase } from "../src/sim/calibrationTown";
import { randomHouseSpec } from "../src/sim/city";
import { detailPass } from "../src/sim/detailPass";
import { createRng } from "../src/sim/rng";
import { initRapier } from "../src/sim/structureWorld";

const [n = 40, seed = 100, workers = 8] = process.argv.slice(2).map(Number);

/** Case i of the sample (same houses and tornadoes for every run with this seed). */
function runCase(i: number) {
  const rng = createRng(seed + i * 7919);
  const level = (s: ReturnType<typeof randomHouseSpec>) => (process.env.DETAIL_LEVEL === "2" ? { ...s, detailLevel: 2 as const } : s);
  if (process.env.OPEN_SITES) {
    const spec = randomHouseSpec(i, rng, 0, 0, rng() * Math.PI * 2, "standard");
    const b = createHouse(level(spec), rng);
    const c = samplePassCase(rng);
    const r = detailPass(b, c.state, "open", c.offset);
    return { first: r.first, peak: r.peak, dod: r.dod, firstFail: r.firstFail };
  }
  const town = calibrationTown();
  const site = town.sites[Math.floor(rng() * town.sites.length)]!;
  const b = createHouse(level(randomHouseSpec(i, rng, site.x, site.z, site.yaw, "standard")), rng);
  const c = sampleTownPassCase(rng, process.env.VALIDATE_PRESETS ? process.env.VALIDATE_PRESETS.split(",") : undefined);
  const r = detailPass(b, c.state, town.terrain, c.offset, site);
  return { first: r.first10, peak: r.peak10, dod: r.dod, firstFail: r.firstFail };
}

if (process.env.VALIDATE_CHILD) {
  await initRapier();
  const ids = JSON.parse(process.env.VALIDATE_CHILD) as number[];
  for (const i of ids) {
    const t = Date.now();
    // Only what the report needs (the full failure log made messages large enough to be cut
    // off when the process exited).
    const { first, peak, dod, firstFail } = runCase(i);
    // Slow houses (over 2 minutes) are worth knowing about.
    if (Date.now() - t > 120000) process.stderr.write(`\n[case ${i}: ${((Date.now() - t) / 1000).toFixed(0)} s]\n`);
    await new Promise<void>((done) => process.send!({ i, r: { first, peak, dod, firstFail } }, () => done()));
  }
  process.exit(0);
} else {
  const results: ReturnType<typeof runCase>[] = [];
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: workers }, (_, w) => {
      const ids = Array.from({ length: n }, (_, i) => i).filter((i) => i % workers === w);
      return new Promise<void>((done) => {
        const child = fork(process.argv[1]!, process.argv.slice(2), { env: { ...process.env, VALIDATE_CHILD: JSON.stringify(ids) }, execArgv: process.execArgv });
        child.on("message", (m: { i: number; r: ReturnType<typeof runCase> }) => {
          results[m.i] = m.r;
          process.stderr.write(".");
        });
        child.on("exit", () => done());
      });
    }),
  );
  console.log(`\n${n} houses in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const done = results.filter(Boolean);
  if (process.env.VALIDATE_JSON) {
    // Machine-readable: KM median per DOD (for the STR-21 validation test).
    const medians = DI2_DODS.map((r) =>
      kmMedian(done.map((x) => (Number.isFinite(x.first[r.dod]!) ? { t: x.first[r.dod]!, observed: true } : { t: x.peak, observed: false }))),
    );
    console.log("JSON " + JSON.stringify({ houses: done.length, medians }));
  }
  for (const r of DI2_DODS) {
    const med = kmMedian(done.map((x) => (Number.isFinite(x.first[r.dod]!) ? { t: x.first[r.dod]!, observed: true } : { t: x.peak, observed: false })));
    const reached = done.filter((x) => Number.isFinite(x.first[r.dod]!)).length;
    console.log(
      `DOD ${String(r.dod).padStart(2)}: median ${Number.isFinite(med) ? med.toFixed(0).padStart(3) : "  –"} mph  expected ${r.expected} (${r.lower}–${r.upper})  ` +
        `${Number.isFinite(med) ? `${((med / r.expected - 1) * 100).toFixed(0).padStart(4)}%` : "     "}  reached ${reached}/${done.length}`,
    );
  }
  console.log("final DODs:", done.map((x) => x.dod).join(","));
  // Which connections go first: KM median peak wind at first failure, per kind.
  const labels = [...new Set(done.flatMap((x) => Object.keys(x.firstFail)))];
  const rows = labels.map((l) => {
    const med = kmMedian(done.map((x) => (x.firstFail[l] !== undefined ? { t: x.firstFail[l]!, observed: true } : { t: x.peak, observed: false })));
    return [med, `  ${l}: ${Number.isFinite(med) ? med.toFixed(0) : "–"} mph (${done.filter((x) => x.firstFail[l] !== undefined).length}/${done.length})`] as const;
  });
  console.log("first failure, median peak wind:\n" + rows.sort((a, b) => a[0] - b[0]).map((r) => r[1]).join("\n"));
}
