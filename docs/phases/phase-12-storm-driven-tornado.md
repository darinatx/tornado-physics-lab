# Phase 12 — Storm-Driven Tornado

Status: Done. Preliminary sign-off 2026-12-21 (tag `phase-12-prelim`); final sign-off 2026-12-21
(tag `phase-12-done`), with BL-062 to BL-064 and BL-067 to BL-069 fixed, and BL-065 and BL-066
deferred. Started 2026-12-17 on branch `phase-12-storm-driven-tornado`; specs approved 2026-12-18.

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

- [01 — Wind field](../specs/01-wind-field.md) v3.0–v3.6: multi-vortex mode (WIND-25 to WIND-29,
  WIND-31, its measure stated in v3.6); the storm's surface wind as the far field (WIND-30)
- [11 — Storm structure](../specs/11-storm-structure.md) v2.0–v2.4: the storm steers the tornado
  (STORM-20 to STORM-23, STORM-12); storm winds at the ground with the RFD surge (STORM-24,
  STORM-25, STORM-27, read as measured in v2.4); winds aloft (STORM-26)
- [04 — Debris](../specs/04-debris.md) v3.0–v3.5: the aloft pool (DEB-09, DEB-36 to DEB-40,
  DEB-16); paper and insulation (DEB-41 to DEB-45), wetted by rain (DEB-46, DEB-47), carried by
  turbulence with memory (DEB-48); DEB-40 restated as measured (v3.5, slice E)
- [20 — Radar](../specs/20-radar.md) v1.5–v1.8: the debris signature with lofted debris
  (RADAR-13); paper and insulation, dry and wet (RADAR-14, RADAR-15)
- [06 — Rendering](../specs/06-rendering.md) v1.24: suction-vortex tubes, debris aloft (REND-20, REND-21);
  the tornado's look before slice D: the inflow's condensation level, smooth tip, dust sheath,
  trailing tubes (REND-22 to REND-25); v1.33: paper and insulation drawn as puffs (REND-32);
  v1.34: the debris field drawn incrementally (REND-33, slice P)
- [07 — Instruments](../specs/07-instruments.md) v1.22: Direction = storm motion, Turn rate
  removed, probe readouts (INST-21, INST-22)
- [08 — Sim loop](../specs/08-sim-loop.md) v1.12–v1.17: the storm in the sim, track modes (SIM-15,
  SIM-16); the aloft pool, paper and insulation and their water in the mirror (SIM-11)
- [16 — Storm report](../specs/16-storm-report.md) v1.12–v1.17: RFD damage apart, lofted debris
  tally, the steered track (REP-19 to REP-21); paper and insulation (REP-24), wet (REP-25)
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
- **D2 — Paper and insulation (the user's choice, 2026-12-20):** the lightest debris as tracers
  from the house (DEB-41 to DEB-45), held at houses, in the radar (RADAR-14), the report (REP-24)
  and the readout (INST-10). Demo: with slice D's.
- **D3 — Wet paper and insulation (the user's choice, 2026-12-21):** the storm's rain wets them
  (DEB-46, DEB-47), and the radar sees their water (RADAR-15); the report tallies it (REP-25); the
  mirror carries it (SIM-11). Paper and insulation drawn as puffs of what each tracer stands for
  (REND-32; the user's choice, 2026-12-21: they couldn't be seen), and carried by turbulence
  with memory (DEB-48; the user saw them jitter). Demo: with slices D and D2.
- **P — Profiling:** profile the bench scenes and the browser frame with the phase's work in;
  cheap large wins in the slice, the rest to the backlog (`perf`). Before/after numbers below.
- **E — Validation and demo:** STORM-27, WIND-31, DEB-40, RADAR-13 and the regression passes;
  `verify:fast`; the demo checklist.

Each slice ends with `npm run bench:ab` against its start commit and `npm run bench` against the
saved baseline (CLAUDE.md rule 9). Expected costs (to confirm): steering nil; the ground-wind
grid ~1–3 ms a second plus a bilinear sample per `windAt` (~5 % of a query); suction vortices
only near the ring (both bench scenes are multi-vortex, so they measure it); aloft pool
< 0.05 ms a step.

## Demo checklist

Walked by Claude in the app (2026-12-21, at the slice E code; Browser pane 1280 × 817, Auto
tier, Mature Classic storm, seed 1):

- [x] EF4 violent wedge at 4×: the condensation funnel reaches the ground as it spins up and
      broadens as it matures, with its dust skirt; two-cell with suction vortices by 98 s
      (swirl 2.0)
- [x] The storm steers it (report): heading the storm's motion (NNE, 32 mph), the occlusion's 47°
      left turn 4 min 42 s in, 1.8 km NE of the town centre (marked on the map), the rope-out
      2.5 km NNE at 6 min 09 s
- [x] Lofting in the readout: 138 pieces lofted into the storm at 137 s (highest 2,462 m), 1,584
      by the end (highest 6,720 m, a twig); paper and insulation in the air (718 → 1,919 tracers)
- [x] Radar CC: the debris signature (lowered CC) at the hook's tip through the pass
- [x] Report: EF4 from the damage (200 mph; the true peak 194 mph, EF4); 309 "RFD / straight-line"
      survey points listed apart from the rating; the lofted tally (219 objects fell back, the
      farthest a shingle 3.88 km NNE of its house; 2,053 carried off the map aloft); paper and
      insulation (lofted to 6,580 m; on the ground, in the air, off the map; 52 million wetted by
      the rain, carrying 46 t of water); the path 3.42 km long, up to 1.75 km wide
- [x] EF5 extreme: a thin funnel at spin-up widening into a wedge; six suction vortices at full
      weight by 77 s, their tubes coming and going as lobes on the funnel
- [x] Frame rate in the chaser view during the EF4 town pass: 57.6 fps (median frame 8.4 ms, 90th
      percentile 41.7 ms). The sim kept 1.3–1.6× real time against the 4× asked while the core
      crossed the town (the physics' cost: BL-051, BL-052), 3–4× outside it
- [x] No console errors

## Exit criteria

### Preliminary

- [x] Specs approved (scope agreed by the user 2026-12-18)
- [x] Slice A: STORM-12, STORM-20 to STORM-23, SIM-15, SIM-16, INST-21 pass (2026-12-18); demo reviewed (2026-12-18)
- [x] Slice B: STORM-24, STORM-25, STORM-28, STORM-29, WIND-30, INST-22, REP-19, REP-21, DMG-17 pass (2026-12-18); demo reviewed (2026-12-18)
- [x] Slice C: WIND-25 to WIND-29, WIND-32, REND-20, INST-22's vortex part, REP-22, TREE-10 and TERR-15 with vortices, TERR-26 pass (2026-12-18); demo reviewed (user, 2026-12-20)
- [x] The tornado's look (user's request before slice D): REND-20 to REND-29, WIND-12 and WIND-33 pass (2026-12-19); demo reviewed (user, 2026-12-20)
- [x] Slice D: DEB-09, DEB-36 to DEB-39, STORM-26, REND-21, RADAR-13, REP-20 pass (2026-12-21); demo reviewed (user, 2026-12-21)
- [x] Slice D2: DEB-41 to DEB-45, RADAR-14, REP-24, INST-10 (v1.27) pass (2026-12-21); demo reviewed with slice D's (user, 2026-12-21)
- [x] Slice D3: DEB-46, DEB-47, DEB-48, RADAR-15, REP-25, SIM-11 (v1.17), REND-32 pass (2026-12-21); demo reviewed with slices D and D2 (user, 2026-12-21)
- [x] Slice E: WIND-31, STORM-27, DEB-40 pass (validation tests, 2026-12-21); RADAR-13's unit test passes; the trace has no criterion missing; demo checklist walked (below)
- [x] Every slice within 10 % on both bench scenes and within Spec 18's budgets, or the cost
      accepted by the user (the EF4 recalibration's +17 %, accepted 2026-12-19; the detail zone was over
      its budget before the phase, BL-002 and BL-052, unchanged by it)
- [x] Profiling slice done, before/after recorded (2026-12-21)
- [x] `npm run verify:fast` passes (460 unit tests, the trace's 424 criteria); README updated; retro and
      simplifications note written (2026-12-21)
- [x] User's preliminary sign-off (2026-12-21); tag `phase-12-prelim`; pull request into `main`

### Final

- [x] Validation run in its own session (`validate-phase-12`): STORM-27, WIND-31, DEB-40,
      RADAR-13 and `npm run verify`; findings in `docs/backlog.md` (2026-12-21, BL-063 to BL-069)
- [x] Every Phase 12 backlog item decided by the user; "fix" items merged
      (decided 2026-12-21: fix BL-062, BL-063 with BL-064, BL-067, BL-068, BL-069; defer BL-065 and
      BL-066. Fixed: BL-063 and BL-064, `fix/BL-063-scour-calibration`; BL-062,
      `fix/BL-062-survey-debris-windows`; BL-068, `fix/BL-068-imp13-trees`; BL-069,
      `fix/BL-069-rep15-side-by-side`; BL-067, `fix/BL-067-citations`)
- [x] User's final sign-off; tag `phase-12-done` on `main` (2026-12-21)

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

### Slice B — storm winds at the ground (2026-12-18)

**Built.** `src/core/storm/surface.ts`: the storm's 10 m wind from its structure: the inflow (10
m/s, 80° left of the motion), the forward-flank outflow where the cold pool lies (8 m/s outward
plus 3 m/s toward the mesocyclone; `coldFromEcho`, split out of the radar's `coldPool`, on its own
0.4 km grid 44 km square), and the RFD's surge (30 m/s × LP 0.7 / Classic 1 / HP 1.2 × its
development, in the radar's RFD footprint, from the west-south-west). Each grid node keeps its
kind (inflow, outflow, RFD). The grid is 36 km square at 250 m round the mesocyclone, rebuilt by
the sim every 1 s of sim time (`stormWinds`: the app's worker and the bench on), and sampled by
`windAt` (`surfaceSample.ts`) at the storm's position now: the carried wind is g·V_trans +
(1 − g)·V_storm, so the environmental 15 m/s cap is gone wherever the storm's wind is set. The
grid reaches the mirror and the heavy and detail workers once per rebuild (`SurfaceSender` /
`SurfaceCache`). The storm panel sets the sim's `stormType` (off with the storm off).

**Found building it** (spec changes in the slice):
- *The RFD's wind never reached a house.* Houses and trees are checked only within 6·R_max of
  the tornado, and the RFD's surge lies ~2 km behind it, so STORM-27's RFD damage could not
  happen. Spec 11 v2.1 adds the **hot zone** (the circle round every grid node at 17 m/s or
  more, the lowest damaging wind modelled): houses and trees there are checked too (STORM-28);
  ~4.3 km across at full development, only the RFD. The settled debris field is not re-lofted
  (a simplification).
- *The grid was too small:* 24 km did not reach the 12 km map's far corners from a mesocyclone on
  it; 36 km does (Spec 11 v2.1).
- *The report's bounds:* the swath's ring bound assumed the wind falls away from R_max; the
  storm's share grows outward, so each ring now bounds the storm's part at its far edge (Spec 16
  v1.13). The swath is the tornado's (cells where the storm's share is over half keep nothing);
  each building keeps the storm's share at its peak; buildings in the hot zone are sampled.

**Report and probe.** Survey points whose peak was mainly the storm's wind are "RFD /
straight-line": in the table and CSV (`straightLine`), drawn as diamonds, counted in the
statistics and explained in Methods, but not in the rating, path, contours or ends (they stay in
the bias, which is the survey method's). The narrative gives a storm-steered track's heading
(the storm's motion), the occlusion's left turn (how far, where, when, how fast after) and where
it roped out; the map marks the turn. The probe shows the storm's wind at the point, its
direction and kind; its swirl and radial flow stay the vortex's.

**Tests:** STORM-24, STORM-25, STORM-28 (`storm-structure.test.ts`), WIND-30
(`wind-field.test.ts`), INST-22's storm part (`instruments.test.ts`; the suction vortices'
part in slice C), REP-19 (scripted survey, and a town pass with the RFD over it), REP-21
(`storm-report.test.ts`), DMG-17 (`damage.test.ts`, from the cost recovery below).
`verify:fast`: 391 unit tests pass; the trace lists only slices C–E's criteria (STORM-27 is slice
E's validation run).

**Cost.** First `bench:ab` against 5144816: damage +22 % (ef4-town) and +43 % (detail-core),
detail-core +11 % in all. Found and bought back in the slice:
- the grid rebuild was ~9 ms a second (the spec guessed 1–3): the cold pool now every 5 s, and
  nodes away from the rain and the RFD left at the inflow: ~2.7 ms a second (0.02 ms a step);
- `windAt`'s grid sample allocated a vector per query and redid the frame transform: now folded
  into six coefficients per step, no allocation: ~7 ns, 9 % of a query outside the core;
- the trees' storm-wind rate bound was loose (0.04 m/s per m plus a 1.2 m/s² rise, for every
  tree): now the RFD's measured steepest slope (0.025), × the storm's weight at the tree, and the
  hot zone's trees beyond the damage range take the vortex's outer-flow rate there instead of the
  core edge's: detail-core's tree checks 2.16 M → 1.49 M (0.76 M without the storm's winds).

That left damage +24 % (ef4-town) and +36 % (detail-core): the storm's wind doing damage. In both
scenes the RFD's hot zone (4.1 km across) lies over the town. With the storm's winds 2,147 houses
are damaged in ef4-town (1,836 without) and 1,035 in detail-core (679). The user asked to buy it
back before committing ("Recover it first"). A CPU profile of ef4-town with the storm's winds off
and on, and counts of the damage step's work, found three more savings:
- *Houses evaluated in full for nothing.* The RFD keeps many houses above the global calm bound
  (2.6 q + |p_APC| under the weakest part) but below every capacity. 1.96 M of ef4-town's 2.56 M
  house evaluations ran in full (1.77 M without the storm), and 99.7 % found nothing. Spec 03
  v2.11 adds a second screen, by part class: each class's largest load, from the evaluation's
  own pressure coefficients, against its weakest intact part. It passes 0.58 M (ef4-town) and
  0.56 M (detail-core) of those evaluations. It is exact: same fingerprints, and DMG-17 compares
  the screen with full evaluations in 120 ramped houses whose part classes are scaled at random
  (removing any one of its checks, or loosening its margin by 2 %, fails the test).
- *The trees' full load redid fixed geometry.* Trees in the RFD pass their failure bound, and the
  full load (deflection, P-Δ) ran about twice as often. Each tree's stem nodes (heights, lumped
  masses, EI, πd³) are now kept after its first full load (Spec 15 v1.10).
- *The hot zone's tree search* scanned ~7,000 grid cells every step. A kept candidate list, 250
  m wider than the zone and rebuilt when the zone leaves it, does the same (Spec 15 v1.10).
  Both tree changes leave every tree's state identical (hashed over both scenes, old code
  against new), with the same check counts.

Final `bench:ab` against 5144816 (3 interleaved runs, load 1.8–4.6): ef4-town 6.86 vs 6.82
ms/step (+1 %), damage 1.91 vs 1.91 (+0 %); detail-core 14.76 vs 14.54 (+2 %), damage 1.18 vs
1.29 (−8 %); heavy +3–4 % (more damage, more heavy debris); other +0.03–0.05 ms (the grid's
rebuild). `bench` against the baseline (b1a75b3): ef4-town 7.07 vs 7.40 (−5 %), detail-core
15.05 vs 14.75 (+2 %); nothing flagged. ef4-town's sim group is 3.92 of 4 ms (4.24 at the
slice's start). Over budget as before: detail-core's detail, 9.8 of 4 ms (the performance
phase's).

**In the app** (EF4 wedge, Classic mature storm, the worker's sim with the storm's winds): the
probe shows the storm's wind and its kind (8–10 m/s from the north-west, forward-flank outflow,
1.2–2 km left of the path); no console errors.

**Found at the demo** (the user, 2026-12-18): "I can't find anywhere that says rear flank
downdraft. All I see is forward flank outflow." Within ~1.5 km of the tornado every node read
forward-flank outflow, the warm inflow sector included, and the RFD began ~1.5 km right of the
tornado. Two causes:
- The echo's cold pool, smoothed over 1.2 km, spread the hook's rain all round the mesocyclone.
- The surge's Gaussian (the radar's RFD, centre (−0.5, −2.2) km) straddled the rear-flank gust
  front instead of lying behind it.

Spec 11 v2.2 bounds the ground's air masses by the structure's own gust fronts (the lines the
radar's Structure overlay draws):
- cold air only on a front's cold side, with a 1 km transition, the radar's gust-front shift,
  which the 250 m grid resolves (STORM-25; a 0.5 km one erred by 3 m/s);
- the cold air behind the rear-flank front is the RFD's;
- the surge lies along that front, peaking 1.5 km down it and 0.6 km behind it.

The surge is placed in the front's first leg's coordinates. The nearest point's distance along
the front jumps behind a bend, and that broke STORM-25. That first version also made the
rebuild's box reach far down the bent front: a first A/B flagged "other" at +0.08 ms a step
(1.75 → 4.0 ms per rebuild, mostly a `Math.hypot` per segment per node). With the leg's
rectangle as the box and the fronts' segments prepared once per rebuild, it is 2.2 ms per
second of sim time (+0.007 ms a step). The second A/B flagged detail-core's damage section
(1.16 → 1.32 ms, +14%) under the new winds. To buy it back, Spec 03 v2.12 tightens the screen's wall-panel and roof-bay bounds to the full check's own
capacities (bracing, corner, fallen neighbors at the evaluation's start), still exact. DMG-17 now
starts half its houses with an earlier gust's damage, so unbraced panels are screened; every
mutant of the new bounds fails it. (A first set of mutants also changed the full check's
identical line and so passed; mutated on the screen's line alone, all fail.)

Measured for the fix (Spec 11 v2.2 with Spec 03 v2.12):
- `bench:ab` against `ef21c95`: ef4-town 6.39 against 6.75 ms (−5%; damage −13%); detail-core
  14.73 against 14.47 (+2%; damage +4%). Nothing flagged. The fingerprints (4d9c1809, d99c9346)
  match the run before the screen change, so the screen changes no results.
- `bench` against the baseline `b1a75b3`: ef4-town −14%, detail-core +1%. Nothing flagged
  ("other" +0.03–0.05 ms, under the bench's 0.05 ms floor).
- `verify:fast`: 392 tests pass. STORM-24 now uses the new peak;
STORM-29 is new; REP-19's "far from the vortex" moved from 6 to 10 R_max, since buildings next to
the RFD can now have both winds at their peak. The probe spells out "rear-flank downdraft
(RFD)". In the app (EF3, Classic mature storm, t = 14–31 s) the probe reads:
- right-rear, 1.5 km from the centre: "29 m/s from SW · rear-flank downdraft (RFD)";
- right-front: "10 m/s from SE · inflow";
- left-front: "10 m/s from NW · forward-flank outflow".

The grid round the tornado shows the three meeting at it, the RFD at 20–30 m/s from 0.5–1.5 km
right-rear. No console errors.

### Slice C — multi-vortex (2026-12-18)

**Built.** `src/core/wind/subvortex.ts`: the width-aware swirl, the weight m, the count N (from
the settings' peak swirl, held), the orbit rate and core radius (Spec 01 v3.0), the vortices'
seed (their own RNG stream) and their state for a step (`subvortexState`); `windAt` (both
paths) adds each vortex within 4·r_c of it and weakens the parent's swirl on the ring. The sim
integrates the orbit θ = ∫Ω dt on the fixed step and carries the vortices in the snapshot
(`multiVortex`: the app's worker and the bench on); the renderer interpolates them between
snapshots. Each vortex is drawn as its own condensation tube (REND-20): in the storm volume from
24 heights of tube radius per vortex (uniforms), and in the storm-off view as meshes under the
funnel, with a dust whirl at its foot. The probe shows their number and orbit period (INST-22).

**Found building it** (Spec 01 v3.1, the same slice):
- *The peak sat outside the ring.* With the centres on R_max, a vortex's strongest wind (r_c out,
  on its outer side) fell where the parent is weaker. Orbiting at R_max − r_c puts it on the ring:
  the peak is the single vortex's (+0.6 % on the ring, +1.0 % anywhere), at the vortices' angles.
- *The mean is higher than the spec said.* The vortices carry circulation of their own: at m = 1
  the ring's mean is 0.71 (N = 2) to 0.79 (N = 6) of the peak, not 0.65. WIND-26 now asks for
  between (1 − A·m) and (1 − A·m/2); A is kept (it sets the peak's share, which is the point).
- *Ω·t jumped.* Ω follows the life cycle, so Ω·t moved the vortices round the core as V_max and
  R_max changed. The orbit is integrated in the sim, and the strengths cycle on it.
- *The pressure didn't follow the swirl.* Under a 35 % weaker ring swirl the parent kept the
  single vortex's deficit (half again too deep at the centre), and the tubes had nothing to stand
  on. Now the parent's deficit is the cyclostrophic integral of its weakened swirl (tabulated
  once per α and n_o) and each vortex adds its own (WIND-32); loads, the detail zone, the
  records and the probe read the deficit at the point (`pressureAt`). The EF4 wedge's centre
  deficit is 25.0 hPa (36.6), its funnel tip 188 m above the ground at a 400 m base (89 m).
- *The screens' bounds.* Three screens took the single vortex as an upper bound or its rate as
  the fastest change. The report's swath ring bound and the ground track's reach add the
  vortices' greatest speed at the radius; the trees' skip adds their rate within their band
  (and makes trees outside it wait no longer than the band takes to reach them). The report
  samples the cells and buildings within 2·r_c of a vortex every damage step between its passes
  (REP-22: the swath within 0.2 % of the wind every damage step saw; 2.1 % without), and the
  ground track updates round each vortex every 4 m it moves (TERR-26: peaks within 1.0 %; 3.8 %
  without, which drew the streaks as beads). The trees' test with a core standing still fails
  without the vortices' rate (TREE-10).

**Tests:** WIND-25 to WIND-29, WIND-32 (`wind-field.test.ts`), REND-20 (`rendering.test.ts`),
INST-22's vortex part (`instruments.test.ts`), REP-22 (`storm-report.test.ts`), TREE-10 with
vortices (`trees.test.ts`), TERR-15 with vortices and TERR-26 (`ground-tracks.test.ts`).
`verify:fast`: 407 unit tests pass; the trace lists only slices D–E's criteria and WIND-31
(slice E's validation).

**Cost.** Per query, the vortices first added 41 ns to `windAt` over the town's roughness field
(137 ns without) and 33 ns to `pressureAt`. Now: the vortices' height factor is computed only
where one reaches, the profile's height part is shared, and the ring's weakening reuses the
overshoot's exponential (its 4th power). That brings them to +14 ns (+10 %) and +13 ns
(Spec 01 v3.1's Cost). The report's extra sampling round the vortices costs +0.064 ms a step on
the worker (0.120 → 0.184; the bench doesn't run the recorder).

First `bench:ab` against `da61647`, two runs (load 2–8, "treat small changes as noise"):
- **ef4-town −20 % and −29 %** (heavy −48 %, −56 %).
  - The EF4 wedge, at full weight with 4 vortices, levels fewer houses in the window:
    DOD 8–10 in 134 houses against 474 with the vortices off.
  - Between the vortices the ring is a third weaker; the worst damage falls in their streaks.
  - So it makes 400 heavy bodies instead of 731, about half of them awake.
- **detail-core +13 % and +12 %**, flagged (15.39 → 17.34 ms; the detail section 10.15 → 11.83,
  +17 %).

The cause is physical too:
- The 12 detail houses come apart more slowly in the window: about 8,900 failed connections by
  t = 18–26 s, against 10,300 without the vortices.
- So more of each house stands, is loaded and is stepped: 1,845 wind samples a step against
  1,370.
- The wind queries themselves are 2 % of the section. The rest is the structure world's work on
  what still stands.
- In one process, vortices on against off: total +5–8 %, detail +10–12 %. Over the whole passage
  (0–50 s) the detail zone's work is +7 %; the bench's window (15–35 s) is where it is largest
  (+15 %).
- With the vortices off, slice C gives slice B's fingerprint (d99c9346), so it changes nothing
  else. That A/B read −11 %, the bench's noise on this loaded machine.

**Bought back** (the user chose to buy it back first, 2026-12-18). A profile of the bundled
detail-core scene put a third of the detail zone in Rapier's step and a quarter in the light
pieces' own sweeps and overlap tests, both already on Rapier's raw interface. Around them, five
changes that compute the same numbers in the same order:
- the quaternion helpers `qmul` and `qrot`, `supportHeight` and the debris model's `quatMul` read
  their arrays by index, not by destructuring (5.5 % of the detail zone's self time; ~30 %
  faster alone);
- `checkGroups` reads each body's pose once, not once per member;
- the aero loop reuses the velocities it already read (the spin is read again only when it was
  capped), and a sleeping small piece reuses the wind it already sampled;
- member poses go straight into the output, with no temporary vector and quaternion per member;
- each house's inverse rotation is made once.

Interleaved, the same bundled code before and after (min of 3): detail-core 16.54 → 15.55 ms a
step (−6 %; the detail zone 11.30 → 10.37, −8 %), faster in every pair, same fingerprint
(18ec5e48).

Measured for the slice as committed:
- `bench:ab` against `da61647` (load 2.3–4.0): **ef4-town −20 %** (5.30 against 6.62 ms; heavy −47 %),
  **detail-core +2 %** (15.43 against 15.17; the detail zone +3 %). Nothing flagged; the
  fingerprints (0ee12aed, 18ec5e48) are the ones before the buy-back, so it changes no results.
- `bench` against the baseline `b1a75b3`: ef4-town −31 %, detail-core +2 %.
  - "Other" is flagged: 0.24 → 0.32 ms (ef4-town) and 0.14 → 0.19 ms (detail-core). That has
    built up over slices A–C. Slice C's share in the A/B is +0.04 and +0.02 ms, under the bench's
    0.05 ms floor: the orbit, the vortices' state each step and the ground track's passes round
    them.
  - Left for the phase's profiling slice.
- The detail zone was over Spec 18's 4 ms before the phase (9.57 ms at the baseline); it is
  10.29 ms now.
- `verify:fast`: 407 unit tests pass.

**In the app** (EF4 wedge, Classic mature storm, 4×, chaser view):
- At t = 68 s it is two-celled with 4 vortices at full weight (r_c 36 m, orbit 264 m,
  Ω 0.087 rad/s, a turn in 72 s), and their tubes stand under the wedge.
- The ground track's peaks swing along the path, 56–72 m/s 140 m off its centre, about every
  275 m: the spacing four vortices orbiting at that rate leave at 15 m/s.
- No console errors.

### The tornado's look (2026-12-18, before slice D)

At the user's request: most funnels stopped well short of the ground, the funnel came down in
jumps, and the suction vortices were straight, uniform pipes that stood out, with clean ground at
their feet. Render-side only (`src/render`): no sim or core code changed, so the sim bench
doesn't apply; the user asked for no long benchmark runs.
- **The inflow's condensation level (REND-23):** a Display setting, Inflow humidity (the
  inflow's dew-point depression, default 2 °C → it condenses at 250 m). The needed deficit falls
  from ρ·g·H_f at the ground to 0 at the base, with the corner-flow swirl in both views. Tips at
  the default (no vortices): EF0 ~2/3 of the way up, EF1 ~1/2, EF2 a few tens of metres, EF3–EF5
  on the ground. In the storm view the EF2 tip is 70 m (wall cloud at 700 m); the EF4 is on
  the ground with its vortices inside its column.
  A first try condensed everything above H_f; it made a straight column from 250 m up to a
  1.2 km base in the storm-off view and was replaced (Spec 06 decision 8).
- **Smooth descent (REND-22):** the storm view's profile has 24 fixed levels (~52 m apart under
  a 1.2 km base) and zeroed every level under the tip, so the drawn tip jumped a level at a
  time. The level under the tip now carries the radius extrapolated to 0 at the exact tip; the
  tubes do the same. In the app the tip comes down a metre at a time.
- **Dust sheath (REND-24):** the debris cloud's strength now comes from the ground wind at 3 m
  (the tracers' lifting rule) in both views; the storm-off view gains a dust shell (one lathe
  mesh) and a whirl at each vortex's foot.
- **Trailing tubes (REND-25):** each tube trails its foot by Ω·z/W_max (a twist of ~1 rad over
  400 m for the EF4), in both views.
- **Cost:** CPU stays at 0.09 ms for the storm layer's state stage, which now holds the tip
  profiles, the tubes and the 24 ground-wind samples. The storm view (EF4 mature, vortices on,
  pane visible) runs at a median frame of 8.4 ms, the display's 120 Hz. One check, no bench
  runs.
- `verify:fast`: 411 unit tests pass.
- **Still choppy (user, after the above; Spec 06 v1.25, REND-26):** the profile fix was real but
  not the main cause. Measured at 4× under load: the worker posts a frame every 58 ms (up to
  100), 133 ms of sim time each, against 56 draws a second, so the whole tornado stood still
  for 3–6 draws and jumped (the plain view's interpolation only spans one 1/120 s step, and the
  storm view had none). The tornado is now played back on a steady clock ~1.5 frame intervals
  behind the newest frame, interpolated between the last frames: in the app the drawn time
  advanced on 214 of 214 draws while the worker posted 88 frames, and the tip came down
  ~0.3 m a draw. `verify:fast`: 412 unit tests pass.
- **A clean descent (user's choices 2026-12-19; Spec 06 v1.26, REND-27):** a smooth,
  sharp-edged funnel surface in the storm view (no billow erosion or billow relief, which read
  as lumpy cloud; one noise fetch fewer per sample), and the debris column rising to the
  funnel's tip once dust lifts (it stood as a separate spot on the ground). In the app an EF2
  now comes down as one smooth cone from the wall cloud while its dust rises to meet it; the
  EF4 is a smooth wedge. The lumpy bright lobes still seen at the base are the wall cloud's
  own cloud (Spec 11), there before the funnel forms.
- **Up close (user's review 2026-12-19: a fat cylinder with a cone under it, a choppy EF4
  descent, dust too early, then "each vortex looks like a giant tornado dancing round a centre
  one" and "strong tornadoes should start thin on the ground and widen"; Spec 06 v1.26, Spec 01
  v3.2):**
  - The funnel flares smoothly into the wall cloud (REND-28) and its profile heights follow the
    tip (REND-29), so it comes down as one cone without steps.
  - Dust from the vortex's own wind, rising with strength (REND-24, REND-27): the EF4's starts at
    tip ~340 m (was 600 m); a grounded wedge's debris cloud stands ~R_max high; the debris is
    lit as dust (brown-grey, lighter than the storm's underside), not blended to white at its
    top.
  - The tubes: their radius was set by the parent's deficit at the vortex's centre, so wherever
    the parent alone condensed there every tube was 4·r_c (290 m) wide up to the base, a ring of
    tornadoes round the funnel. Now from the deficit on the tube's outer side, read through the
    funnel's easing (REND-20): at the EF4's mature stage they are 50–120 m ropes on the
    funnel's flank in the lowest ~200 m and inside it above.
  - The core forms at 0.35·R_max and broadens behind the strength to R_max at 1.5·T_up (Spec 01
    v3.2; it formed at 1.5·R_max and tightened, so a violent tornado came down as its widest
    wedge). Filmed from 2 km: the EF4 and EF5 come down as a narrow funnel, touch down as a slim
    column and broaden into a wide cone over the next ~40 s, their suction vortices appearing as
    they widen. Peak winds, path width and EF ratings come from the mature stage, unchanged.
  - Tried and dropped: tubes 1.6× as dense as the funnel (white pillars in a low sun);
    striated, see-through funnel rims (user: awful).
  - Cost: shader-side none (one noise fetch fewer per funnel sample than v1.24); the tube
    radius is now a bisection per profile height on the CPU (4 tubes × 24 heights a frame).
- **Suction vortices live and die (user: "they all appear at once, evenly spaced and always
  there; shouldn't they spin up and go away?"; Spec 01 v3.3, WIND-33, Spec 06 v1.27):** yes,
  observed suction vortices are transient. The N vortices are now N slots, each running seeded
  lives on the orbit's clock: a life forms at an uneven place in its slot's sector, rises over
  35 % of it, decays over 45 %, peaks at 0.6–1, and is alive 55–90 % of a 0.35–0.8-orbit cycle
  (14–52 s at the EF4 preset's 72 s orbit). Slots past the first two open as m rises, so they
  appear one at a time as the tornado broadens. Two living vortices stay ≥ 0.3 of the even
  spacing apart (the speed bound keeps a floor). Over 20 seeds with N = 6: 4–5 alive most of the
  time, 2–4 strong enough to see (a > 0.3). Dead vortices are skipped in `windAt`; a dead
  vortex raises no dust whirl, and a reborn one takes its new place between frames rather than
  sweeping round. In the app (EF5 from 1.6 km): ropes form and fade on the wedge's flanks, a
  different set in each frame. Cost (`bench:ab` vs 27d9e17, 2 runs, M5, load 2–6): EF4 town
  5.24 vs 5.27 ms/step (−0%), detail-core 15.61 vs 15.54 (+0%); no section over 10%. The
  detail zone's 10.5 of 4 ms was already over budget before this change.
- **What the vortices and the dust show (user: "are the vortices actually coming and going? …
  they jitter back and forth"; "damage on the sides … but no dust cloud over there"; "the
  vortices should have some condensation funnel that shows and goes"; Spec 06 v1.28,
  REND-20/26/31, decision 14):** measured in the app first.
  - Every tube, alive or dead, drew a sharp line in the funnel's soft rim (its edge was soft
    over 15 % of its own radius, the funnel's over 15 % of the funnel's), and a reborn vortex's
    line jumped 5–9° to its new place. A tube's edge is now as soft as the funnel's (in metres)
    where it lies inside the funnel, its own where it stands apart: a dead vortex draws nothing,
    a living one only what it pushes past the funnel.
  - The playback clock stalled on 7 % of draws at 1× and then lurched (steps 0 to 3.8× the
    median): it now runs behind the largest recent gap between frames at the rate measured over
    a second, correcting by at most a quarter of it. The old clock fails the new test.
  - The EF5's ground wind reaches the scour onset 2.5·R_max out on its right flank, where no
    dust was drawn: a ground dust layer from the saltation flux of the same wind (table of 96
    samples per frame, 0.06 ms), a third as dense as the column, deeper where the wind is
    stronger.
  - Physics of the vortices' condensation: each one's own pressure drop is 400–900 Pa against
    the 2.9 kPa the storm's inflow needs at the ground (it condenses at 250 m), so it condenses
    only where the parent supplies the rest and extends the funnel locally: in the EF5's wedge the
    ring (308 m) is inside the funnel (361 m) and hidden, as in real wedges; on the EF4 a strong
    vortex's tube hangs to ~100 m on the flank and lowers as it strengthens. Drawing the lower
    funnel at its true width (fourth-power easing) let full-strength EF4 tubes reach the ground
    but made a wide wedge a fat bulb, so it was dropped.
  - Cost: render-only (no sim change), so no bench:ab; frame check EF5 at 1.6 km: median
    14.5 ms, 95th percentile 33.8 ms.
- **The suction vortices against mobile radar (user: "check the radar data"; Spec 01 v3.3
  text):** Wurman (2002), Doppler on Wheels: Mulhall 1999's vortices ±40–50 m/s on a 70–80 m/s
  mean (0.31–0.45 of the peak), Spencer 1998's 20–30 m/s on 85–95 m/s (0.16–0.29). The model's
  0.21–0.35 lies between them; the orbit speed and the core size match too. No change: raising
  the share to make separate condensation funnels isn't supported by the measurements.
- **The tubes under the funnel's easing (user: "yes, try it"; Spec 06 v1.29, REND-20, decision
  15):** a full-strength EF4 vortex's condensation reaches the ground (31 m wide there), but the
  drawing read the parent's deficit at k = √(1 + (r_c / r_cap)²) times a tube's distance, moving
  the vortex outward where the parent is weaker: at 0.6–0.8 strength its tube started 100–150 m
  up, at full strength an 11 m sliver stood apart from the funnel. Now the tubes are drawn as
  the funnel is, centre and radius at 1/k of the rule's: at 0.6–1 strength a tube reaches the
  ground 25–43 m past the drawn funnel's edge and draws back as the vortex dies; a dead vortex's
  still lies inside the funnel. Its dust whirl moves with it. In the app, side-on to a vortex at
  0.78: the funnel's foot bulges about 35 m on that side down to the ground. Cost: 24 scales a
  frame and fewer funnel-radius solves (the tips need none); frame check EF4 at 1 km: median
  10.8 ms (95th percentile 65 ms, from the town's debris in view).
- **The vortices' dust at their place, on top of the column (user: "I don't see any of the
  suction vortices at all"; Spec 06 v1.30, REND-20, REND-27, decision 16):** v1.29 grounded the
  tubes, and with them each whirl's top (capped 30 m into its tube) fell to 30 m, and the whirl
  moved 40 m inward with the funnel's easing, inside the debris column (drawn at the sim's
  scale); it only showed where denser than the column. Now a whirl stands at the vortex's own
  place, reaches 80 m into its tube (the column's own rule) and adds to the column. In the app,
  side-on at 700 m to an EF4 vortex at 0.95: a dust bulge stands out of the base's debris cloud
  on its side. Cost: one distance per whirl sample.
- **Scour depth drawn (user: "am I supposed to see marks where the vortices were?"; Spec 19
  v1.2, TERR-23, decision 7):** the track records each vortex's loop (peaks 60–68 m/s against
  50–56 beside it, a third more dose where it crosses the core), but past the stripped dose the
  ground drew one brown. Now the soil darkens with the dose up to the bare dose (40%). From
  above, the core's middle is darkest and the loops add darker bands to it; they don't stand out
  as clean loops. Crop shredding toward straw was tried for the loops beside the core and
  dropped: the cells' ±20% strength patches drew blotches. Lay-direction shading (mowing
  stripes, lighter lying away from the viewer and the sun) was tried next at 20% and 40% and
  dropped: in the app, A/B against it off, the loops did not show (a loop's edge turns the lay
  14–70°, mostly near the sun's direction here, a few percent of brightness). Cost: none.
- **Peak-wind layer (user: "yes, add it"; Spec 19 v1.3, TERR-27, decision 8; Spec 07 v1.23):**
  a Display toggle, off by default, colours the track by each 2 m cell's peak 2 m wind (plasma,
  20–80 m/s, 85% over the ground) with a legend in m/s and mph marking crop lodging, lawn
  flattening, crop snapping and scour onset. In the app on the EF4 path, the suction vortices'
  loops show as clear curved yellow-orange swaths across the path. Cost: render only; with the
  layer off, one byte per changed cell and no upload. **Found with it:** the track's recorded
  area ends in a 32–64 m staircase where the 2 m wind is still 28–32 m/s (median 28.6 at the
  edge). *(Corrected in the next-but-one note: the main cause was a cut at 28 m/s, below which
  no cell kept a wind; the storm's wind missing from the active radius is a second cause, which
  binds on the EF3.)*
- **EF4 preset recalibrated with its vortices (user: "barely any EF4 damage"; Spec 07 v1.24,
  INST-05, decision 5; Spec 01 v3.4):** the report of the user's run rated EF4 from two houses;
  12 of 2,699 damaged houses felt EF4 winds (each got DOD 8–9: the damage model was right), peak
  176 mph. Since the vortices, the parent is held so parent plus a full-strength vortex is the
  preset's peak (WIND-21): the EF4's mature readout had a median of 149 mph (EF3), peak 175,
  EF4 for 11% of the phase; INST-05 ran without vortices and didn't see it. INST-05 now runs the
  presets as the app does (storm, vortices; median in band, peak not past it; seeds 1–3 for EF4
  and EF5, the first 120 s of the mature phase). Only the EF4 failed it: V_peak 52 → 59 m/s gives
  a median of 169–177 mph and a peak of 192–199 (seeds 1–5), EF4 for 56–75% of the phase; its
  stronger swirl gives 5 vortices, not 4 (WIND-28), and its EF0 path 1.75 km (WIND-24's EF4
  range widened to 2.4 km after Tuscaloosa–Birmingham 2011). The same town pass in the app,
  same seed, before → after: destroyed (DOD 8+) 358 → 677; survey EF4 36 → 157, EF3 338 → 578;
  houses that felt EF4 winds 12 → 98; DOD 10 14 → 61; true peak 176 → 194 mph, survey estimate
  178 → 200 mph (EF4). **Cost:** `ef4-town` 9.62 → 11.24 ms per step (+17%, the scene's
  workload, minimum of two interleaved runs each): heavy debris 2.87 → 4.36 ms with 564 → 808
  pieces (the same cost per piece), damage 2.81 → 3.22 ms; more houses fail.
  Those two runs overlapped a test run, so their absolute times are high; the ratio and the
  piece counts hold. Accepted by the user. The baseline (b1a75b3, ef4-town 7.40 ms) was kept: the
  slice D measure of ef4-town was 5.24 ms, so +17% puts it near 6.1, still under the baseline
  (nothing flags). A `bench --save` at bd3ca9e was discarded: the app's preview, drawing the
  storm while paused, loaded the machine (detail-core, which this change doesn't touch, read
  20.0 against 15.6 ms).
- **The track's edge (user: "explain this track stopping issue", then "fix it"; Spec 19 v1.4,
  TERR-28, decision 9; TERR-17 amended):** two causes. (1) No cell kept a wind below 28 m/s,
  crop lodging for the average plant, and blocks under it were skipped, though the cells' ±20%
  strength lets the weakest lodge from 22.4 m/s: no plant ever lodged below 28 and the track
  ended where half the cells had. (2) With a storm, the active radius bounded the carried wind
  by V_trans, but beyond R_max it blends toward the storm's outflow (~30 m/s at 10 m): on the
  EF3 it cut the track at 731 m where the 2 m wind was still over 28 m/s. Now the cut is the
  weakest plant's 22.4 m/s everywhere, and the bound takes the storm's part at its largest
  surface wind within 10·R_max (as the report's swath does), so with a storm the radius is
  10·R_max. On open ground the band added reaches, on the strong side: EF2 220 → ~1,100 m
  (capped at 10·R_max; the storm's 22.4 m/s reaches 1,660), EF3 731 → 1,700 m, EF4 1,580 →
  2,060 m, EF5 1,900 → 2,200 m; on the weak side 100–380 m more. In the app (EF4, seed 1,
  t = 205 s): the track keeps peaks down to 22.4 m/s (was 28); 990,000 of 2.73 million recorded
  cells are in the new 22.4–28 m/s band and 185,000 of them lodged; across the path the peak
  falls smoothly from 43 m/s at 500 m to 23 m/s at ~1 km, then stops. Track tiles at t = 196 s:
  1,852 → 2,878 (+55%), so the track atlas grows from 2,048 to 4,096 rows (8 → 16 MB); one
  upload of either measured 1.4 ms on this machine (WebGL, same page), at most 4 a second.
  TERR-17's EF1 one-sidedness fell from 2.5× to 2.0× (the weak side's winds lie in the new band),
  so its criterion is 1.5×. **Cost:** frame check, EF4 at t = 196 s, 1×, 8 s, fix against the
  old code: 63 fps both, median frame 8.8 against 8.4 ms, 95th percentile 33.4 against 33.8 ms
  (those slow frames come from elsewhere). `bench:ab` against 20196c6 (3 interleaved runs, load
  2.5–4.3): ef4-town 6.44 against 6.47 ms (−0%); its "other" (the track) 0.45 against 0.38 ms
  (+0.07 ms, flagged), which puts its sim section at 4.00 of Spec 18's 4 ms (3.96 before; it
  was 4.16 at the saved baseline); detail-core 16.30 against 15.57 (+5%, all in the detail zone,
  which the track doesn't touch: noise). The +0.07 ms was accepted by the user (2026-12-20);
  the baseline is kept (nothing flags against it).
- **A typical-size EF4 and wide widths in miles (user: "should we have another EF4 preset that
  makes it more average in terms of width?", "should we include the width in miles as well? You
  tell me"; Spec 07 v1.25 decision 6, Spec 01 v3.5, Spec 16 v1.15 REP-23):** the wedge surveys
  2,360 yd (2.16 km), the widest end of real EF4s. Brooks (2004, Table 2) gives F4 widths a mean
  of 461 m (1950–2001, mostly mean widths); Edwards et al. (2021) find EF-era widths 40–68%
  larger by rating; so a typical EF4 surveys ~650–800 m. "EF4 · Typical": R_max 130 m, V_peak
  54 m/s (measured: R_max 120/150/180 at 55 m/s give EF0 paths of 650/810/970 m on open ground;
  130 at 54 gives 690 m, a readout of 181 mph median and 185 peak for seeds 1–3, barely
  multi-vortex: m 0.08, N = 2). In the app (seed 1): a thick column to the ground; rated EF4
  (200 mph estimated, from two houses 73 m apart), true peak 185 mph; 3.03 km long and
  770 yd (705 m) wide; 381 destroyed; 884 houses damaged mainly by the storm's own wind and left
  out of the rating (55 for the wedge, whose own swath covers most of them). Widths now read
  "2,360 yd (1.34 mi, 2.16 km)" from half a mile, "770 yd (705 m)" below it, the same in the
  summary block and the narrative (the summary had thousands separators, the narrative didn't).
  Cost: none in the sim (a new preset; the benchmark scenes use the wedge) and none in the
  report (text).

### Slice D — debris lofting (2026-12-20)

- **What it does:** debris rising past the cloud base is no longer removed (Spec 04 v3.0–v3.1).
  It joins an aloft pool of up to 4,000 tracers carried by the storm's winds aloft (Spec 11's
  `windAloft`: the hodograph, the updraft, the mesocyclone, and the tornado's core updraft fading
  above the base), each falling at its terminal speed scaled for the thinner air. It's stepped
  every 0.1 s (every sixth debris step). Below the cloud base a tracer falls in `windAt`'s wind
  and rejoins the full model within 3·R_max of the tornado or 30 m of the ground, so no tracer
  ever lands (a tracer landing on a house would sit inside it). Past the map's ±6 km edge it's
  counted off the map by mass and kind. The ledger: lofted = aloft + returned + off the map +
  untracked (DEB-39; DEB-16's mass balance now takes those terms). The app's worker and the
  benchmark run with lofting on; the lab, the tunnel and the tests keep v2's removal unless a
  test turns it on.
- **The storm's winds aloft had to change (Spec 11 v2.3, measured):** as first written (the
  updraft starting at the cloud base, the air outside the columns moving with the environment),
  the lightest pieces lofted to a median 0.5–0.8 km and never above 1.4 km. Observed debris
  signatures over violent tornadoes reach 2–8 km (Bodine et al. 2013). Two corrections: the
  updraft starts at the ground (w = W_u·sin(πz/12 km), zero at the ground and the tropopause, as
  a deep convective updraft does), and the air near the columns moves with them, so the
  tornado's air at the cloud base moves with the tornado and the updraft's air with the updraft.
  With both, the lightest pieces reach 2–4.6 km and shingles 1–2.6 km. In a steady storm
  (DEB-37) the peaks by kind: twig 3.7 km, siding 3.3, shingle 1.9, gutter 1.3, OSB 1.3 (all
  still aloft after the test's window), glass 1.2, stud and brick 0.45 (back down). Paper and
  insulation (1–3 m/s) aren't debris kinds, so the lightest observed debris is missing (Spec 04's
  simplifications).
- **Drawn (REND-21, Spec 06 v1.31):** a second instanced layer under the flying-debris toggle,
  rewritten when the sim steps the pool (10 times a second), in the same depth buffer the storm
  volume composites with, so cloud in front of a piece hides it.
- **The radar (RADAR-13, Spec 20 v1.6):** the debris signature bins the aloft pieces with the
  flying ones. Unit test, a violent tornado lofting at a steady rate under a Classic storm: at
  95 km the CC < 0.8, Z > 45 dBZ area is 0.64 km² (0 with cloud-base removal: the beam's centre
  at 1.3 km is above all the low debris); over 5 min the area at 50 km grows from 1.0 to
  1.65 km² and the debris's centre moves 4.7 km east-north-east (the tornado 4.0 km), ending
  ~1.4 km east-south-east of the tornado, over the updraft that carries it. The spec had said the area grows
  over the 5 min *after* the core passes, but measured it shrinks once lofting stops: 1.54 →
  0.87 km² in 4 min with lofting stopped after one minute, and the aloft debris's own area went
  1.33 → 0 in 4 min (35 → 88 t fallen back, 10 t off the map), the remaining 1,227 pieces too
  spread out to make the threshold. The criterion now says both.
- **The report (REP-20):** the engineering assessment's debris facts add the lofted tally,
  equal to the ledger: all told (objects, kg, tracked pieces) and the highest, still aloft at the
  end, what fell back (where the landed ones lie from the town centre, the farthest from its
  house) and what left the map aloft by kind. "Heaviest piece lofted" now counts pieces that came
  back down too. In the test run (40 pieces lofted at the cloud base, 6 high over the map's corner)
  the landed ones centred 1.0 km ESE of the town centre, the farthest a stud 1.57 km from where it
  was launched.
- **The mirror (SIM-11, Spec 08 v1.15):** the worker sends the aloft pool (ids, positions, and
  each new piece's static data) only when it has stepped, as transferable buffers.
- **The readout (Spec 07 v1.26, INST-10):** in the app the debris line read "highest 1,198 m"
  under the 1,200 m cloud base while debris aloft was at 3 km: its height covered only the active
  pool. It now includes the aloft pool's highest piece (taken in the loop that steps the pool) and
  says how many are still aloft: "170 lofted into the storm, 169 still aloft · highest 2,510 m".
- **In the app (EF4 violent wedge, Classic mature storm, seed 1):** lofting starts as the core
  reaches the town (~100 s): 44 pieces aloft at 126 s (twigs, siding, shingles; median 1.3 km, top
  2.3 km), 525 at 179 s (23 t lofted, median 1.6 km, top 3.0 km). From the ground, pieces a few
  metres across a kilometre or more up can't be seen, and above the base the cloud hides them;
  the radar's CC shows the signature at the hook's tip. The browser was throttling the page to one
  frame a second (the app window wasn't in front: no long tasks, frames 1,000 ms apart, the
  frames that ran took 7–9 ms), so no fps reading was possible; the sim, driven by a timer, kept
  3.6× real time against 4×.
- **Cost:** `bench:ab` against ab3e3ff (3 interleaved runs, load 1.3–4.3; the benchmark now runs
  with lofting on): ef4-town 6.22 against 6.13 ms per step (+1%; debris 1.52 against 1.48),
  detail-core 15.81 against 15.80 (+0%). Nothing over 10%; the sim section 3.88 of Spec 18's
  4 ms. Against the saved baseline (b1a75b3, ef4-town 7.40 ms) nothing flags; detail-core's
  detail zone is 2.7× its budget at the base too (unchanged by this slice). The spec's estimate
  was under 0.1 ms per step averaged; measured +0.04 ms on ef4-town.

### Slice D2 — paper and insulation (2026-12-20)

- **Why:** the user asked, at slice D's demo, what happens to a house's paper and insulation.
  They're what violent tornadoes loft highest and carry farthest (the 27 April 2011 outbreak's
  recovered debris was mostly paper and photographs, much of it tens to hundreds of kilometres
  away: Knox et al. 2013), and slice D had no debris kind light enough.
- **What it does (Spec 04 v3.2, DEB-41 to DEB-45):** two kinds, a letter sheet (5 g, falls at
  ~1.4 m/s) and a fiberglass tuft (1 g, ~2.9 m/s), each piece's falling speed × a seeded
  0.7–1.5. A lifted roof section lets out the attic insulation over its floor (3 kg/m², Spec 09's
  ceiling load) and the house's loose paper there (0.15 kg/m²); a failed wall panel its batts
  (0.85 kg/m²) and the paper of a 3 m strip behind it; a bay that collapses buries its attic. A
  house's paper goes once (0.15 kg/m² of its floor in all). Releases are emitted as tracers of
  fixed mass (insulation 100 kg, paper 10 kg; a destroyed house ~5 and ~3), 0.5 m outside the
  opening; what's short of a quantum waits for the house's next release.
- **Tracers all the way:** a light piece lives in slice D's tracer pool from release on, never in
  the full model (its response time is a few tracer steps): the storm's winds aloft at or above the
  cloud base, `windAt` below, with the midpoint rule within 8·R_max (an Euler step there spirals a
  tracer outward, by a third per orbit in a 50 m vortex). Counted lofted once, in its own tally.
- **No pass-through:** a step that would cross a standing wall, roof or slab side stops 2 cm off
  it and the piece is held there, as paper and insulation plaster against walls and catch on
  roofs. Openings let it through, so it can blow into a house and be held inside its far wall.
  It's released when the surface opens or its motion (the wind less its fall) pulls it off, and it
  moves with a house that shifts. Tested by blowing 300 pieces at a house: none ever inside it.
- **Ground:** beyond 3·R_max of the tornado it rests after a seeded slide (the terrain's snag
  distance), at once under 3 m/s, and joins the permanent debris field; held pieces join it once
  the tornado is past.
- **Turbulence, found in the app (DEB-45):** as first built, a tracer near the ground had nothing
  to lift it: in the EF4 wedge's pass, at 208 s, 1,142 of the 1,398 light tracers in the pool
  sat at ground level against slab curbs, 289 were in the air and 20 of ~2,900 had been lofted.
  Real paper and insulation fall more slowly than tornadic winds' friction velocity (u* ≈ 3–5 m/s
  at 40–50 m/s), so the boundary layer's turbulence keeps them suspended (Rouse number below
  1–2). Added below the cloud base: the random-displacement model, `Δz = K′Δt + √(2KΔt)·ξ` with
  `K = κu*z(1 − z/h)²`, h the cloud base and u* by the log law from the wind at the piece; near
  the tornado the ground reflects a piece where u* beats its falling speed (Bagnold's criterion).
  Its test holds paper on the analytic steady profile: the 20 m / 80 m concentration ratio 5.94
  against 5.99 (P = 0.76); insulation (P = 1.57) sits at a mean 1.9 m against paper's 19.7 m.
- **In the app (EF4 violent wedge, Classic mature storm), with turbulence:** at 207 s, 2,375
  light tracers in the pool (156 t released): 1,548 in the air (944 above 300 m), 827 caught on
  houses, 467 resting; 515 lofted (22 t), the highest at 3,375 m. By 249 s: 205 t released, 876
  lofted (38 t), the highest 4,251 m, 933 resting. The readout read "paper and insulation: 1,508
  in the air". The page was again throttled to a frame a second (no fps reading); driven by a
  timer with the core in town (221–249 s) the sim kept 1.84× real time against 4×, which is what
  the bench's ~6.3 ms per step there allows.
- **Its own ledger and stream:** released = in the air + held + resting + off the map + untracked
  (up to 4,000 light pieces besides the 4,000 lofted). Its own random stream and ids, so the rest
  of the debris is bitwise the same with it or without it: REP-20 first failed with 48 lofted
  pieces against its 46, because light pieces taking ids from the shared counter shifted other
  pieces' half-rate steps (their phase is the id's parity).
- **The mirror (SIM-11, Spec 08 v1.16):** a light piece released between the pool's steps first
  went straight into the pool, so the worker's view (sent when the pool steps) was a piece short.
  Released pieces now join the pool at its next step (≤ 0.1 s), still counted in the air.
- **Radar (RADAR-14, Spec 20 v1.7):** dry paper and fiberglass barely reflect at S band: one sheet
  or tuft is under 1e-6 m², a whole tracer (2,000 sheets, 100,000 tufts) less than one shingle.
  The signature doesn't grow taller from them; wet paper would reflect ~150× more (not modelled).
- **Report (REP-24) and readout (INST-10 v1.27):** the report's debris facts add a "Paper and
  insulation" row, in all and by kind: released, lofted and the highest, on the ground (centre,
  farthest from where it was released), caught on houses, still in the air, off the map. The
  readout adds "paper and insulation: N in the air".
- **Drawn (REND-21, Spec 06 v1.32):** with the aloft pieces, off-white sheets and pink tufts; the
  layer holds the whole pool (8,000).
- **Cost:** `bench:ab` against 2c44247 (slice D), before the turbulence (3 interleaved runs, load
  1.3–3.6): ef4-town 6.32 against 6.15 ms per step (+3%; debris 1.62 against 1.49, +9%),
  detail-core 15.84 against 15.75 (+1%). With the turbulence, ef4-town alone (2 runs, load
  2.0–5.3): 6.29 against 6.15 (+2%; debris 1.62 against 1.49). Nothing over 10%; the sim section
  3.95 of Spec 18's 4 ms; detail-core's detail zone 2.7× its budget at the base too (unchanged).
  The spec's estimate was ≤ 0.1 ms per step; measured +0.13 ms on the debris section (Spec 04's
  Cost now says so).

### Slice D3 — wet paper and insulation (2026-12-21)

- **Why:** the user asked how paper and insulation would show on the radar. Dry, at S band, they
  barely reflect (RADAR-14); nearly all their echo would come from rain they hold, and Spec 04
  v3.2 left them dry.
- **Rain (Spec 04 v3.3, DEB-46):** the storm's low-level echo, which the ground's cold pool
  already samples on a 0.4 km grid every 5 s (the grid now keeps the raw echo: its smoothing
  works in place), read through Spec 20's dBZ mapping (now one shared function, `echoDbz`) and
  the WSR-88D's convective Z–R relation, Z = 300·R^1.4, capped at 53 dBZ (104 mm/h). Rain from
  the ground to the melting level (4 km); none within R_max of the axis (the weak-echo hole);
  none without the storm's ground winds. Sampled for the presets at mid-life, the mean rain on
  rings round the tornado: LP none within 3 km; Classic 5 mm/h at 0.5 km, 14 at 1 km, 30 at 2 km,
  48 at 3 km; HP 62–68 at 0.5–3 km (the 53 dBZ cap, 104 mm/h, reached in places in both).
- **Wetting (DEB-47):** a light piece that isn't held collects `ρ_w·R·(1 − v/V_r)⁺·S/4` (the
  rain's flux relative to it, on a quarter of its surface; V_r the rain's mass-weighted fall
  speed, 3.7–6.9 m/s), up to its own mass. Wet, it falls at √(1 + W/m) times its dry speed, so
  the turbulence keeps it up less. At 30 mm/h a sheet soaks in ~25 s, a tuft in ~70 s. Frozen
  above the melting level; no drying (20–40 min in the inflow, longer than its flight).
- **Radar (RADAR-15, Spec 20 v1.8):** paper as thin layers of sheet and free water (beyond the
  0.3 of its mass its fibres bind); insulation by a needle mixing rule. A soaked sheet reflects
  ~980× its dry value (~3.6× frozen), a tuft ~460× (~5× frozen). Spec 20 v1.7's "~150×" was for
  a fifth of the mass in water; corrected in its changelog.
- **Report (REP-25, Spec 16 v1.17):** each kind's row adds how many were wet (a tenth of their
  mass in water), how many soaked, and the water they carried. **Mirror (SIM-11, Spec 08 v1.17):**
  a 32-bit water per aloft piece with its position, for the radar on the main thread.
- **Spec fix in passing:** DEB-45's formula restated as the (1 − z/h)² profile the test uses.
- **In the app (EF4 violent wedge, mature storm, at ~190 s):** the airborne debris's radar
  cross-section, summed over the pieces with the radar's own rules:

  | Storm | Paper wet / soaked of in the air | Insulation wet / soaked | Paper and insulation, dry → wet | Heavy debris |
  |---|---|---|---|---|
  | Classic (184 s) | 240 / 6 of 783 | 51 / 0 of 514 | 1.5 → 19 m² | 1,323 m² |
  | HP (194 s) | 587 / 298 of 849 | 328 / 86 of 563 | 1.6 → 469 m² | 1,408 m² |

  Under the Classic the rain at the tornado is light (~5 mm/h within 0.5 km), so wet paper and
  insulation add ~1.5% to the debris signature. Under the rain-wrapped HP they add a third
  (+1.2 dB), and above 500 m, where the beam meets them at range, half (379 against 797 m²). An
  LP storm has no rain near the tornado, so they stay dry.
- **Cost:** `bench:ab` against 784f486 (slice D2), 2 interleaved runs, load 2.2–4.1: ef4-town
  9.60 against 9.59 ms per step (+0%; debris 2.69 against 2.65, +2%), detail-core 15.95 against
  15.99 (−0%). Nothing over 10%. The absolute times ran high on both sides (the same D2 code
  measured 6.29 ms on ef4-town on 2026-12-20): the machine's load, not this slice, puts ef4-town's
  sim section at 5.91 of 4 ms in this run; detail-core's detail zone is 2.7× its budget, as
  before.
- **Paper and insulation as puffs (Spec 06 v1.33, REND-32, decision 17):** the user asked whether
  paper and insulation could be seen; they couldn't. Each tracer (2,000 sheets, 100,000 tufts) was
  drawn as one sheet or tuft, smaller than a pixel from anywhere but close by. Now each is 16
  particles spread round it by Taylor's diffusion (σ = √(2·K·age), K = 100 m²/s, 2–60 m, kept
  above 8 m so none is drawn inside a house), each a dot that covers on screen what its share of
  the objects would (one object's size near, a 1.5 px dot kept less often far away). Lit as the
  boxes are, depth-tested, one instanced draw, the GPU doing the spread; a tracer glides between
  pool steps instead of jumping 10 times a second. Heavy pieces aloft stay boxes.
  - **Found while checking it:** the scene's depth buffer is logarithmic, and a shader that
    doesn't write it that way fails the depth test against everything but the sky. The dots
    showed only against the sky until the shader wrote log depth (now tested).
  - **In the app (EF4 violent wedge, Classic, ~86 s):** a swarm of specks round the tornado, pale
    against the dark funnel and dark against the bright sky, as debris shows in real footage.
    Inside the dense debris cloud at the base they're hidden, as they should be. At 6 m a tuft
    reads dusky pink (84, 61, 65) and a sheet grey-white (95, 100, 95) under the storm's light.
    From the chaser view, 6.4 km off, they can't be made out (nor could the real thing).
  - **Cost:** one frame-rate check in the start view at 1×, 464 tracers (7,400 dots): 60.4 fps
    with the puffs, 60.4 without, 61.4 with again (the display's rate). No physics change, so no
    bench run.
- **Turbulence with memory (Spec 04 v3.4, DEB-48):** the user saw the puffs "bounce around
  quite a bit, not very smooth". The cause was physical, not the drawing: below the cloud base
  each tracer took a fresh random vertical jump every 0.1 s step (v3.2's random-displacement
  model), 4–5 m near the tornado, an apparent ±45 m/s up and down. That model is right only over
  times much longer than the Lagrangian time scale; real air at tens of metres moves vertically
  at about σ_w = 1.25·u* (4–7 m/s near a tornado) and holds its direction for T_L = 1–3 s. Now
  each light piece carries its turbulent vertical velocity from step to step (the Langevin
  model, stepped exactly), with the same K, so it is suspended exactly as before over longer
  times (DEB-45 passes unchanged) and moves smoothly within them.
  - **Measured (a 75 m/s tornado wind, 400 tracers, 30 s, 10–900 m up):** the step-to-step
    change in a tracer's vertical move fell from 7.4 m to 0.09 m, and steps that reverse its
    vertical direction from 46% to 1%; about as many samples stayed in that height band (53,108
    against 52,324), so the spread is the same.
  - **In the app (EF4 violent wedge, Classic, ~91 s):** 192 paper and insulation tracers round
    the funnel, no console errors.
  - **Cost (`bench:ab` against 8e06722, 3 interleaved runs, machine busy, load 1.8–5.5):**
    ef4-town 6.32 against 6.36 ms per step (−1%; debris +1%); detail-core 15.86 against 19.48
    (−19%, load noise: the change doesn't touch the detail zone). Nothing more than 10% slower;
    detail-core's detail zone over its budget as before (10.73 of 4 ms).

### Slice P — profiling (2026-12-21)

CPU profiles of both bench scenes (`node --cpu-prof --import tsx scripts/profile-bench.ts
<scene>`, the two at once, so their wall times run high; the shares are what count), inclusive
time:

| Scene | Hotspot | Share of the run | Phase 12's? |
|---|---|---|---|
| ef4-town | the heavy-debris world (Rapier's own step 24%) | 45% | no: BL-051 |
| ef4-town | the debris field's step (collisions 7%: `clipEnvelope` 5%) | 18% | no |
| ef4-town | trees (loads, their wind, steps), already screened (TREE-10) | 8% | no |
| ef4-town | component houses (`updateBuilding`; its calm screen 2%) | 8% | no |
| ef4-town | `windAt` (the storm's ground winds and the suction vortices inside it: 0.4%) | 7.6% | partly |
| ef4-town | ground tracks (scour, lay, peak wind) | 2.3% | partly |
| ef4-town | the aloft pool (lofted debris, paper and insulation, rain) | 1.4% | yes |
| detail-core | the detail zone (Rapier 26%; light pieces against houses 17.5%) | 64% | no: BL-052, BL-002 |
| detail-core | the aloft pool | 0.3% | yes |

Outside the heavy world `ef4-town`'s profile is flat: no function in the sim section above 3%
of the run on its own. Phase 12's physics costs little (the aloft pool 1.4%, its wind additions
under 1%), and has no cheap large win.

Browser frame (the built-in browser, 1046 × 668 CSS px at device pixel ratio 2, High tier, EF4
violent wedge under a Classic storm, Start view, 1×):
- **GPU** (queue-drained, `stormParams.profile`, 60–97 s): composite 15.1–15.7 ms (it carries
  the volume march, Phase 11's finding), scene 1.8–2.0, bakes 0.8, splat 0.6, the tornado's bake
  0.4–0.7, depth 0.1. The frame is GPU-bound, as in Phase 11; Phase 12's own GPU work is the
  tornado bake (BL-039 has its per-tier rate) and its share of the scene pass.
- **Frames:** median 16.6 ms, mean 18–21 ms, 90th percentile 33–47 ms. In the slow frames the
  draw call blocks 40–60 ms while the GPU catches up (the sim's messages take 1–2 ms), as Phase
  11 traced.
- **Main thread:** the debris field's layer rewrote all of its pieces 6.8 times a second late in
  the pass (38,000–44,000), and uploaded its whole buffer on ~18 frames a second. Fixed:

| Change | Estimate | Measured | Kept |
|---|---|---|---|
| The debris field drawn incrementally (Spec 06 v1.34, REND-33, decision 18): paper and insulation coming to rest append (the field's version is no longer bumped by them), uploads cover only what was written, and pieces a sweep or a shifting house hides shrink to nothing in place | −60 to −100 ms of the page's time per second late in the pass (6–7 full rewrites a second at 11–13 ms, ~18 full uploads at ~1 ms) | In the page, 40,800 pieces: a full rewrite 11–13 ms; a hide in place 0.6 ms; a 50-piece append's upload 0.1 ms (19 MB in full: ~1 ms). Full rewrites in the pass 6.8 a second → 0 (the 2.6–3.3 a second left are sweeps, now hidden in place). `bench:ab` against 0e137d7 (3 interleaved runs, machine busy, load 2.7–5.2): ef4-town 9.40 against 9.36 ms per step (+0%), detail-core 15.93 against 15.95 (−0%), the same fingerprints (ac06e86d, 88eb3e63): no physics change. The sim section's 5.76 of 4 ms is the load (the base reads the same); detail-core's detail zone over its budget as before (10.78 of 4 ms) | yes |

The frame rate isn't this fix's measure: the frames are GPU-bound and vary run to run. At
123–129 s, before: 51.8 fps, 15 main-thread tasks over 50 ms (808 ms in 6 s); after, two runs:
58.3 fps with 2 (107 ms), and 53.8 fps with 11 (599 ms), the latter the draw call blocked on the
GPU (no frame wrote more than 9,400 instances, against 24,000–44,000 for a full rewrite). Not
logged: a hide still checks every piece's flag (1.5–3 ms, 2–3 times a second late in the pass);
sending the hidden pieces' indices would cut ~5 ms a second.

### Slice E — validation and demo (2026-12-21)

The phase's three validation criteria had no tests (the trace's only gaps); each now has one in
`tests/validation/`, written from a measurement first. All three pass. Validation tests run in
`npm run verify`, not `verify:fast`.

| Criterion | Test | Run | Measured |
|---|---|---|---|
| WIND-31, damage streaks | `multi-vortex.test.ts` | 39 s | EF5 preset over farmland, 10 m peak at half R_max right of the track over 2 km: varies 30 % with suction vortices, 0.0 % without (22–38 % at 0.25–1 R_max either side; first recorded as 34 % and 23–39 %, corrected by BL-067) |
| STORM-27, RFD damage | `storm-winds.test.ts` | 4.4 min | EF3 preset 900 m north of the town's middle, Classic mature storm: 2,960 houses outside the tornado's EF0 swath in the RFD alone, 791 south of the track at DOD 2–5 (8 north); its 10 m peak 32.6 m/s; all DOD 4 or less but one weak house at DOD 5. EF2 and EF4-typical passes (measured by script): 783 and 788 south, peaks 31.0 and 33.2 m/s, the same one weak house pattern |
| DEB-40, lofting | `lofting.test.ts` | 6.6 min | The bench's EF4 town pass to 10 min after the core: 1,999 debris pieces and 1,821 paper and insulation tracers lofted; top 4.4 km (paper 5.4 km) within 5 min, first above 2 km 89 s after the core; peak height against fall speed rank −0.79 (−0.43 without paper and insulation); 189 pieces landed on the map, all downstream along the winds aloft (a median 4.7 km along the track, 1.0 km to its right); carried past the map's edge: 99.7 % of paper and insulation, 80 % of pieces falling at 4–9 m/s, 25 % of heavier ones |

(The two long runs ran side by side with the app open, so their times are high.)

**What the measurements changed** (specs restated as measured, no model change):
- *STORM-27 (Spec 11 v2.4).* "Outside the EF0 swath" is the vortex's own wind bounded at the
  house's closest approach, and never nearer than R_max. My first filter took the bound at the
  closest approach itself, which for a house the core crossed is the small wind near the axis, so
  it counted core houses as outside. "EF1-level damage" is read from each DOD's own wind range,
  not the survey's construction rule. The survey rates a strong house at its DOD's upper bound,
  so a strong house with broken windows (DOD 3, 114 mph) rates EF2. In the RFD those 46 houses had
  windows broken mostly by debris (27 with no wind failure at all), which says nothing about the
  wind: **BL-062** (low) for the survey. One weak house per pass shifted off its foundation (DOD 5,
  lower bound 103 mph) at a 32–33 m/s peak after the RFD took its roof: a tail, inside what EF1
  winds can do.
- *DEB-40 (Spec 04 v3.5).* Fall-out is read over 10 min: in 5 min only 14 pieces had come down.
  "Light pieces farthest" is read from what leaves the map. Paper and insulation fall at
  1.4–3.2 m/s from 3–5 km, so the winds aloft (24 m/s) carry nearly all of them past the edge;
  the pieces that land on the map are the ones that came down early, so their distances don't
  rank by weight (rank +0.16).
- *WIND-31 (Spec 01 v3.6):* states its distance (half R_max) and measure (max − min over the mean).

**RADAR-13** passes its unit test (slice D: a steady lofting rate). The full town pass through
`scripts/validate-tds.ts` belongs to the validation session, with `npm run verify` (as Phase 11).

**Checks:** `verify:fast` passes (460 unit tests; the trace's 424 criteria, none missing). The
three new validation tests pass alone. `scripts/validate-tds.ts` now runs the pass as the
benchmark does (the storm's winds, suction vortices, lofting) and bins the aloft pool with the
flying pieces, as the app's radar does (RADAR-13). A 10 s check gave a CC < 0.8 area within 1 km
of 3.15–3.31 km². The full `npm run verify` runs in the validation session at the tag, as in
Phase 11. No model code changed, so no `bench:ab`.

## Validation (2026-12-21, `validate-phase-12`)

Run at `phase-12-prelim` in its own session; the full record is in `docs/backlog.md` ("Phase 12
validation run"). `npm run verify`: typecheck passes, 498 of 515 tests pass (17 fail), trace 424
criteria with none missing. WIND-31, STORM-27 and DEB-40 pass, and slice E's figures reproduce but
for WIND-31's (30.1 % against 34 % recorded; it needs over 15 %).
RADAR-13 holds in the real town pass: the low-CC, high-Z area at 95 km is there only with lofted
debris (peak 2.7 km²), its centroid moves downstream, and the area at 50 km grows to 2.6 km² and is
gone by 345 s. Against published data, the signature's height, the far fallout's distance and side,
the suction vortices' lives and ordinary RFD gusts agree. New items BL-063 to BL-069: TERR-19 fails
since the EF4 preset went to 59 m/s; with suction vortices on, a slower EF4 scours less, the
reverse of Spec 19; near the storm, debris drifts right of the track where observations have it
left; the RFD can't make high-end surges; two citations and two stale figures; and two tests at
fault while their criteria hold (IMP-13 reads tree tops as buried, REP-15's timing). Rechecks added
to BL-003, BL-012, BL-032, BL-049, BL-053 (LAB-10: 273 steps), BL-056 and BL-061.

## Retro and simplifications

### Simplifications

What Phase 12 leaves out or approximates (each spec's Simplifications has the detail):
- **The storm is prescribed, not solved** (Spec 11). Its motion is steady: no right-moving
  deviation, splits or cyclic tornadoes (one tornado per storm). The track follows the storm and
  the occlusion's drift only, with no short wobbles or loops about the mesocyclone. The
  tornado's life is the preset's few minutes, so the occlusion's left turn (5–15 min in real
  storms) is compressed into the rope-out.
- **The storm's ground winds** are a 10 m gust field from the prescribed structure, with one RFD
  surge region: no gust-front dynamics, internal surges or downbursts. The RFD doesn't re-loft
  debris that has already settled, and detail-zone houses feel it only while in the zone.
- **Suction vortices are prescribed from the swirl** (count, orbit, size, strength, seeded
  lives), not solved (Spec 01). They don't merge or split; they ride the parent's inflow and
  updraft. Their pressure deficits add to the parent's. The one-/two-cell blend keeps its own
  calibration, so a weak, very wide tornado can carry vortices while drawn one-celled.
- **Lofted debris is tracers** (Spec 04): no inertia, lift, rotation, icing or break-up aloft,
  and heavy tracers get no turbulent spread. Paper and insulation come only from houses
  opening up (not spilled contents, detailed houses or trees; no fabric). Their turbulence is
  vertical only and stops at the cloud base. They're caught by every surface they meet and not
  re-lifted once resting. Only paper and insulation get wet. The rain is the low-level echo at
  every height below the melting level, and nothing dries.
- **The radar** reads one wind level at every range; wet paper's water is a layer and
  insulation's needles (Spec 20).
- **The funnel's look** takes its condensation level from a Display setting (Inflow humidity),
  not from the storm's own thermodynamics (Spec 06). The suction-vortex tubes and the dust
  are drawn from the sim's vortex state and ground wind, not from a cloud or particle
  simulation of their own.
- **The survey rated a strong house's broken windows at the DOD's upper bound** (EF2), though
  debris breaks most of them: BL-062, fixed at the final gate (expected value, EF1; Spec 03 v2.13).
- **What the gate leaves to validation:** the full `npm run verify` and RADAR-13's town pass
  (`scripts/validate-tds.ts`) run in the validation session at the tag.

### Retro

**Look from where the user looks.** The tornado's look took a dozen rounds of the user's review,
several of them frustrated ("a pretzel stick", "a big fat cylinder", one shader "really awful").
Too often I judged a change from a far view, a number or a single frame, and the user saw
something else up close in the chaser view. What worked was screenshotting the user's own view
at the user's distance, tying each oddity to a physical cause (the condensation level, the
profile's fixed levels, the vortices' lives) and fixing that cause rather than the picture.

**Write criteria from a measurement or a source, and expect to restate them.** Four criteria
were wrong as first written, and each was restated with its measurement:
- The winds aloft as first built left lofted debris below 1.4 km; the updraft has to start at the
  ground.
- RADAR-13 expected the signature to keep growing after the core passed; it shrinks as the debris
  falls out.
- DEB-40's "light pieces farthest" holds only counting what leaves the map.
- STORM-27 needed its EF0 swath and "EF1-level" defined.

None was a model bug hidden by widening a tolerance, but each would have been cheaper to write
from a quick measurement up front.

**A check that contradicts itself is the check's bug first.** In slice E my "outside the EF0
swath" filter counted houses the core crossed as outside, because it read the wind bound at the
closest approach (near the axis, small). The contradiction (houses outside EF0 with 76 m/s
peaks) showed it within one run. In slice P I first blamed slow frames on the debris layer; an
instrumented frame showed the GPU. Measure before attributing.

**Cheap signals across the worker boundary aren't free.** Slice D2 bumped the debris field's
version for every paper tracer that came to rest: one line in the sim, but on the page it
meant 6–7 full rewrites of 40,000 pieces a second. The sim benchmark can't see that cost; the
browser profile found it. Profile the page for any change to what the mirror sends.

**Short checks, as the user asked.** After the user objected to long benchmark runs, render-only
work got one frame check and model slices one `bench:ab` in the background. Costs still came
with numbers: the ground-wind grid (9 ms/s against an estimated 1–3) and slice C's detail-zone
+13% were bought back in their slices, and the EF4 recalibration's +17% went to the user, who
accepted it.
