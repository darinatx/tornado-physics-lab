# Phase 12 — Storm-Driven Tornado

Status: In progress. Started 2026-12-17 on branch `phase-12-storm-driven-tornado`; specs approved
2026-12-18.

## Goal

The parent storm runs the tornado. The storm's motion steers it; it forms under the wall cloud,
moves with the storm, and as the storm occludes it turns left, slows and ropes out. The storm's
own winds reach the ground: warm-sector inflow, forward-flank outflow and the rear-flank
downdraft's damaging surge, whose straight-line damage the report lists apart. Strong, wide
tornadoes break into suction vortices that carry the peak winds in narrow streaks. Debris lofted
above the cloud base rides the storm's updraft to kilometres and falls out downstream, so a
violent tornado's debris signature on the radar grows and spreads as real ones do (BL-038).

## Scope decisions (user, 2026-12-18)

- **Track:** the storm steers. Direction sets the storm's motion; the Turn rate control goes
  away (the curve comes from the storm). The lab and benchmark keep their straight tracks.
- **Multi-vortex:** visible. Each suction vortex is drawn as its own condensation/dust tube
  from the funnel's condensation physics, with streaks in the ground tracks and a probe readout.
- **RFD in the report:** separate. Survey points damaged mainly by the storm's straight-line
  wind are marked RFD and not rated as the tornado's, as NWS surveys do.
- **Lofting:** radar, view and report. The radar's signature grows and spreads, light debris is
  seen falling out ahead, and the report tallies where it fell and what left the map.

## Specs touched

- [01 — Wind field](../specs/01-wind-field.md) v3.0: multi-vortex mode (WIND-25 to WIND-29,
  WIND-31); the storm's surface wind as the far field (WIND-30)
- [11 — Storm structure](../specs/11-storm-structure.md) v2.0: the storm steers the tornado
  (STORM-20 to STORM-23, STORM-12); storm winds at the ground with the RFD surge (STORM-24,
  STORM-25, STORM-27); winds aloft (STORM-26)
- [04 — Debris](../specs/04-debris.md) v3.0: the aloft pool (DEB-09, DEB-36 to DEB-40, DEB-16)
- [20 — Radar](../specs/20-radar.md) v1.5: the debris signature with lofted debris (RADAR-13)
- [06 — Rendering](../specs/06-rendering.md) v1.22: suction-vortex tubes, debris aloft (REND-20, REND-21)
- [07 — Instruments](../specs/07-instruments.md) v1.22: Direction = storm motion, Turn rate
  removed, probe readouts (INST-21, INST-22)
- [08 — Sim loop](../specs/08-sim-loop.md) v1.12: the storm in the sim, track modes (SIM-15, SIM-16)
- [16 — Storm report](../specs/16-storm-report.md) v1.12: RFD damage apart, lofted debris tally,
  the steered track (REP-19 to REP-21)
- [18 — Benchmark](../specs/18-benchmark.md) v1.5: scenes unchanged; storm winds and lofting on;
  both scenes' tornadoes are multi-vortex, so they measure its cost

## Slices

- **A — The storm steers the tornado:** the storm's ground motion and the tornado's track and
  life in the sim (SIM-15, SIM-16); formation, mature, the occlusion's left turn and rope-out;
  one life for storm and tornado; the renderer and storm clock read the sim's storm; Direction =
  storm motion, Turn rate removed (INST-21). Demo: Mature storm and Full life cycle passes over
  the town, the left turn and rope-out under the occluding storm.
- **B — Storm winds at the ground:** the surface-wind grid (inflow, forward-flank outflow, RFD
  surge) as Spec 01's far field (STORM-24, STORM-25, WIND-30); probe readout (INST-22); RFD
  damage listed apart in the report (REP-19, REP-21). Demo: an EF2–EF3 pass with RFD damage south
  of the track; the report's RFD points.
- **C — Multi-vortex:** suction vortices in `windAt` (WIND-25 to WIND-29), their seeded state in
  the sim, the tubes (REND-20), the probe; the width-aware swirl and its thresholds
  checked against the presets (WIND-28). Demo: EF4 wedge and EF5 passes from the chaser view, an
  EF3 for contrast; the ground tracks' streaks (WIND-31).
- **D — Debris lofting:** the aloft pool and the storm's winds aloft (DEB-09, DEB-36 to DEB-39,
  STORM-26); drawing aloft and fallout (REND-21); the radar's signature (RADAR-13, BL-038); the
  report's tally (REP-20). Demo: EF4 pass, the radar's CC and reflectivity at 50 and 95 km, debris
  raining out ahead of the storm.
- **P — Profiling:** profile the bench scenes and the browser frame with the phase's work in;
  cheap large wins in the slice, the rest to the backlog (`perf`). Before/after numbers below.
- **E — Validation and demo:** STORM-27, WIND-31, DEB-40, RADAR-13 and the regression passes;
  `verify:fast`; the demo checklist.

Each slice ends with `npm run bench:ab` against its start commit and `npm run bench` against the
saved baseline (CLAUDE.md rule 9). Expected costs (to confirm): steering nil; the ground-wind
grid ~1–3 ms a second plus a bilinear sample per `windAt` (~5 % of a query); suction vortices
only near the ring (both bench scenes are multi-vortex, so they measure it); aloft pool
< 0.05 ms a step.

## Exit criteria

### Preliminary

- [x] Specs approved (scope agreed by the user 2026-12-18)
- [ ] Slice A: STORM-12, STORM-20 to STORM-23, SIM-15, SIM-16, INST-21 pass (2026-12-18); demo reviewed
- [ ] Slice B: STORM-24, STORM-25, WIND-30, INST-22, REP-19, REP-21 pass; demo reviewed
- [ ] Slice C: WIND-25 to WIND-29, REND-20 pass; demo reviewed
- [ ] Slice D: DEB-09, DEB-36 to DEB-39, STORM-26, REND-21, RADAR-13, REP-20 pass; demo reviewed
- [ ] Every slice within 10 % on both bench scenes and within Spec 18's budgets, or the cost
      accepted by the user
- [ ] Profiling slice done, before/after recorded
- [ ] `npm run verify:fast` passes; README updated; retro and simplifications note written
- [ ] User's preliminary sign-off; tag `phase-12-prelim`; pull request into `main`

### Final

- [ ] Validation run in its own session (`validate-phase-12`): STORM-27, WIND-31, DEB-40,
      RADAR-13 and `npm run verify`; findings in `docs/backlog.md`
- [ ] Every Phase 12 backlog item decided by the user; "fix" items merged
- [ ] Tag `phase-12-done` on `main`

## Slice notes

### Slice A — the storm steers the tornado (2026-12-18)

**Built.** `src/core/storm/steering.ts`: the storm's `life` through the tornado stage (0.22 →
0.62 over spin-up and mature, 0.62 → 0.9 over the rope-out), the occlusion ramp and drift
velocity, and the drift's whole displacement (for centring the path); constants in
`src/config/storm.ts` (`STORM_LIFE`, `STORM_OCCLUSION`). The sim loop has a `track` option:
`"storm"` (the app's worker) moves the mesocyclone steadily at the preset's speed along
Direction and the tornado at its offset, drifting rear-left in the rope-out; the snapshot
carries `storm` (mesocyclone, velocity, offset, life). `"straight"` (the default: lab, tunnel,
bench, validation) is v1.11's track, unchanged. The storm layer takes its frame from the sim's
storm (angle from its motion, origin at its mesocyclone, the tornado at the sim's offset, which
the wall cloud follows), extrapolates the storm along its steady motion before and after the
tornado in the full life cycle, and puts the radar down ~50 km from the storm at tornadogenesis.
The storm clock follows the sim's `life`; the life cycle's headline names the tornado's stage.
The main sim's controls: Direction and Forward speed describe the storm's motion; Turn rate is
gone (the lab's list keeps it).

**Tests:** STORM-12, STORM-20 to STORM-23 (`storm-structure.test.ts`), SIM-15, SIM-16
(`sim-loop.test.ts`), INST-21 (`instruments.test.ts`). `verify:fast`: 382 unit tests pass; the
trace lists only slices B–D's criteria.

**Cost.** `bench:ab` against 0491d14 (3 interleaved runs, load 2.1–5.4): ef4-town 7.00 vs 7.01
ms/step (−0 %), detail-core 14.75 vs 14.79 (−0 %); the scenes keep their straight tracks, so
same results (same fingerprints). `bench` against the baseline (b1a75b3): ef4-town 7.07 vs 7.40
(−4 %), detail-core 14.67 vs 14.75 (−0 %); nothing flagged. Over budget as before this slice:
detail-core's detail 9.5 of 4 ms (the performance phase's), ef4-town's sim group at 4.05 of 4 ms
(4.17 at the baseline).

**In the app** (EF4 wedge, Classic mature storm, 1.7–2× real time in the pane): the tornado
forms under the wall cloud and rides with the storm (offset 0 through t = 280 s); in the rope-out
it drifts 945 m rear-left (storm frame (−0.82, 0.46) km, along the structure's occlusion
direction), its track turned 47.0° left at 12.7 m/s (85 % of 15); the radar's stage reads
"Rope-out". No console errors.

## Retro and simplifications

(At the preliminary gate.)
