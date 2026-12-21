/**
 * Phase 12 validation: the storm's winds at the ground (Spec 11 v2.0–v2.4, STORM-27). A Classic
 * mature storm's EF3 pass along the north side of the town, so its rear-flank downdraft sweeps the
 * houses south of the track: minutes of sim time over the whole town, so a validation test
 * (`npm run verify`).
 *
 * References: damage surveys find straight-line (RFD) damage alongside tornado tracks, on the
 * right (south) side, usually EF0–EF1 (NWS Damage Assessment Toolkit practice; Marion &
 * Trapp 2019, "The dynamical coupling of convective updrafts, downdrafts, and cold pools in
 * simulated supercell thunderstorms", JGR 124: RFD surges of 20–35 m/s). The EF scale's DI 2 rows
 * (WSEC 2006) give what each degree of damage means in wind.
 */
import { describe, expect, test } from "vitest";
import { PRESETS } from "../../src/config/presets";
import { DI2_DODS } from "../../src/config/buildings";
import { efRating } from "../../src/core/wind/efScale";
import { MS_PER_MPH } from "../../src/config/units";
import { createSim } from "../../src/sim/loop";
import { StormRecorder, windBound } from "../../src/sim/stormRecord";
import { defaultParams } from "../../src/sim/types";

describe("Spec 11 v2.4 — RFD damage (validation)", () => {
  test("STORM-27: in a Classic mature-storm EF3 town pass, houses outside the tornado's EF0 swath south of the track reach DOD 2+ from the RFD; in the RFD alone nothing beyond EF1-level damage, its 10 m wind at most 40 m/s", () => {
    const pr = PRESETS.find((p) => p.id === "ef3-strong")!;
    const params = { ...pr.params, tUp: 0, tMature: 1500, tRope: 0 };
    const a = ((params.heading ?? defaultParams().heading) * Math.PI) / 180;
    const f = { x: Math.cos(a), z: -Math.sin(a) };
    const left = { x: f.z, z: -f.x };
    // 900 m left (north) of the town's middle: the core over the town's north side, the RFD's surge
    // (~0.6–2.5 km right-rear of the tornado) over its south side
    const start = { x: 900 * left.x - 2600 * f.x, z: 900 * left.z - 2600 * f.z };
    const sim = createSim({ stormWinds: true, multiVortex: true, start }, 1, params);
    const rec = new StormRecorder(sim);
    while (sim.time < 5200 / params.translationSpeed!) sim.advance(0.25);
    const s = sim.snapshot.tornado;
    expect(s.storm).toBeTruthy();
    const r = rec.record();
    sim.dispose();

    // Outside the tornado's EF0 swath: its own wind (no storm) at the house's closest approach, an
    // upper bound that falls away from R_max (so taken at R_max for a house the core crossed),
    // under EF0's 65 mph. "The RFD alone": outside it, with the storm's share of the peak over half.
    const own = { ...s, storm: undefined };
    const EF0 = 65 * MS_PER_MPH;
    const R = s.rMax;
    const rfd = r.buildings
      .map((b) => ({ ...b, cross: (b.x - start.x) * left.x + (b.z - start.z) * left.z, rMin: b.closestEdge === null ? Infinity : R + b.closestEdge }))
      .filter((b) => (Number.isFinite(b.rMin) ? windBound(Math.max(R, b.rMin), own, 10) : 0) < EF0 && (b.stormShare ?? 0) > 0.5);
    const south = rfd.filter((b) => b.cross < 0 && b.dod >= 2);
    const byDod = new Array<number>(11).fill(0);
    for (const b of rfd) byDod[b.dod]!++;
    const damaged = rfd.filter((b) => b.dod > 0);
    const row = (dod: number) => DI2_DODS.find((d) => d.dod === dod)!;
    const top = Math.max(...rfd.map((b) => b.peak10));
    // above EF1-level by the DOD's expected wind (DI 2: DOD 5 and up, 121 mph or more)
    const above = damaged.filter((b) => (efRating(row(b.dod).expected * MS_PER_MPH) ?? 0) > 1);
    console.log(
      `STORM-27: ${rfd.length} houses in the RFD alone (DOD 0–10: ${byDod.join(" ")}), ${south.length} south of the track at DOD 2+; ` +
        `peak 10 m wind ${top.toFixed(1)} m/s; above EF1-level by the expected wind: ${above.map((b) => `#${b.index} DOD ${b.dod} ${b.cls} ${b.peak10.toFixed(1)} m/s`).join(", ") || "none"}`,
    );
    // straight-line damage alongside the tornado, on its south (right) side (measured 2026-12-21:
    // 791 houses at DOD 2–5 in this pass; 788 and 783 in EF2 and EF4-typical passes)
    expect(south.length).toBeGreaterThan(50);
    expect(south.length).toBeGreaterThan(5 * rfd.filter((b) => b.cross > 0 && b.dod >= 2).length);
    // EF1-level at most: the RFD's 3-s gust at most 40 m/s (measured 32.6; 31.0 and 33.2 in the
    // EF2 and EF4-typical passes); every house's damage within what EF1 winds can do (its DOD's
    // lower bound at most EF1's 110 mph: measured DOD 5 at most); and all but a tail within EF1 by
    // the DOD's expected wind (DOD 4 or less: measured all but one weak house of 1,240 damaged,
    // which shifted off its foundation after losing its roof)
    expect(top).toBeLessThanOrEqual(40);
    expect(efRating(top) ?? 0).toBeLessThanOrEqual(1);
    for (const b of damaged) expect(row(b.dod).lower, `house ${b.index}: DOD ${b.dod}, ${b.cls}`).toBeLessThanOrEqual(110);
    expect(above.length).toBeLessThanOrEqual(0.01 * damaged.length);
  }, 900_000);
});
