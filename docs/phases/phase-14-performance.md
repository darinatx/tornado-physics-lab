# Phase 14 — Performance

Status: Not started. Scope agreed with the user 2026-12-23; the targets are proposed and settled once slice A has
measured. Until Phase 13 is closed (tag `phase-13-done`) this phase only
plans: no code, no test code and no measuring, slice A included (CLAUDE.md, Phase loop step 1).

## Goal

Two things, with equal weight:

1. **A smooth picture:** 60 fps without stutter while a violent tornado crosses the mixed town.
2. **A faster physics engine:** the sim keeps real time through the core passage on a mid-range laptop, and
   fast-forward really runs fast on a better machine.

It also makes sure that both hold for the larger cities of Phase 15.

These are separate problems. The physics runs in workers and the picture on the main thread and the GPU, so a slow
physics step doesn't lower the frame rate: it shows as slow motion. A slow frame shows as stutter.

## Where it stands

Measured on the reference machine (Apple M5). A mid-range laptop is taken as half as fast on the CPU
(Spec 18, decision 5) and 2–4 times slower on the GPU (Spec 11); neither has been checked on a real one.

| What | Now | Target | Source |
|---|---|---|---|
| Sim worker, houses-only EF4 pass (ms per step) | 3.73 | 4 | Phase 13 slice P |
| Sim worker, mixed town EF4 pass | 4.44 | 4 | Phase 13, after the four fixes |
| Heavy-debris engine, mixed town | 3.97 | 4 | Phase 13, after the four fixes |
| Mixed town against houses-only, EF4 pass (BLDG-15) | 1.44× | 1.10× | Phase 13, after the four fixes |
| Detail zone, one engine | 11.8 | 4 | Phase 13 slice D |
| Speed while the core crosses town, 4× asked | 1.3–1.6× | see Targets | Phase 12 demo, houses-only town |
| Frame, EF4 over the houses-only town | median 8.4–16.6 ms, 90th percentile 33–47 ms | 16.7 ms | Phase 12 demo and slice P |
| Storm's GPU time at 1080p, High / Medium / Low | 20.1 / 11.1 / 8.3 ms | 8 | Spec 11, STORM-14 |
| Frame, EF4 over the mixed town (3,780 buildings, 7,771 vehicles, 664 poles) | median 16.5 ms, 95th percentile 42 ms | 16.7 ms | one look, Phase 13 slice P |
| Time to load the town, memory | not measured | set in slice A | |

What this says:

- The typical frame is fine on the M5; the **slow frames** are the problem (one in ten takes 33 ms or more), and
  they come from the GPU. So the target is the slow frames, not the average.
- The benchmark runs only the houses-only town. **The town the app opens on isn't in it.**
- Frame rate has no repeatable test. It has been read by hand, on different views, sometimes in a throttled page.

## Targets (proposed)

| | Must | Goal |
|---|---|---|
| Physics | every thread within its Spec 18 budget (4 ms a step) in the mixed town, detail zone included: real time on a mid-range laptop, 2× on the M5 | sim and heavy engine at 2 ms a step in the town pass: the 4× setting holds through the core on the M5 |
| Picture | 95% of frames within 16.7 ms on the M5 at High, EF4 over the mixed town | the same on a mid-range laptop at a tier the user finds good enough |
| Scale | a town 4 times the area costs at most 10% more per step and per frame for the same tornado | the same for Phase 15's largest city |

Whether the goals can be reached isn't known yet; slice A's profile says.

## Rules for the phase

- Realism is not traded for speed. A change that alters results stays inside the tolerances the tests set, and the
  spec records it (CLAUDE.md rule 9).
- **Changes that keep results to the last bit come first,** since they need no new validation. Those that change
  results are collected and validated once, together, at the end.
- Anything that changes the picture is shown to the user side by side with its gain in ms; the user decides.
- The physics stays on the CPU. GPUs differ in their arithmetic, so the same seed would give different runs on
  different machines (rule 6).

## Slices

- **A — Measure first.** Nothing is optimized yet.
  - A repeatable frame test in the app: fixed seed, camera and time window; median, 95th percentile and worst
    frame, main-thread and GPU time, triangles and draw calls, and the speed the sim really held.
  - A mixed-town EF4 scene in `npm run bench`, beside the two there are (the user, 2026-12-23; Spec 18 is changed first).
    The benchmark takes longer with it, so a small change runs only the scene it affects (`--scene`).
  - The timing tests run on their own, so the machine's load doesn't fail them (BL-012).
  - Load time and memory. Old figures measured again: BL-002, BL-027 and BL-061 predate the 12-house zone or were
    read on a busy machine.
  - A profile of each thread and of the GPU, and from it the order of the work below.
- **B — Faster physics, same results.** Checked by replaying recorded input through old and new code
  (`bench:heavy`, and the same for the damage model and the debris field).
  - Flat typed arrays where the profile says so. (One layout per record is done, in Phase 13's slice P: the debris
    field gained from it, and the damage model's and the detail zone's records were already close.)
  - Each body's position read once a step (BL-014); far houses skipped in the hit test (BL-015); only the changed
    part of the roughness field rebuilt (BL-018).
- **C — Faster physics, larger changes.** Each within tolerance, validated once at the end.
  - Fewer awake bodies and cheaper contacts in the heavy engine (BL-051); wind lookups shared between nearby pieces and steps (BL-019).
  - The sim's own step over more than one core. Spec 08 decision 1 kept it on one, because damage and debris change the
    same houses in the same step; a split that gives identical results with any number of workers is worth a try.
- **D — Detail zone at real time:** BL-002, BL-052, BL-061. The largest gap: three times its budget.
- **E — Smooth frames.**
  - *Storm on the GPU:* the volume march, density and skylight passes (BL-034, BL-039).
  - *Distant things drawn simply:* level of detail and culling for houses, typed buildings, vehicles, poles, trees and
    debris.
  - *Stutter:* large uploads and rewrites spread over frames; no pauses from garbage collection or shader builds.
  - *Quality on slower laptops:* with a mouse the app always draws at High (the user, 2026-12-14). A mid-range laptop
    probably can't hold 60 fps there, so the user decides again with the measurements in hand.
- **F — Ready for larger cities.** The same tornado over a town 4 times the area: cost per step, per frame, load
  time and memory. Work must follow what the storm touches, not the size of the town.
- **G — Validation and demo.** The full validation once, for everything in C and D; the frame test on a real
  mid-range laptop if one is available; before and after for every row above.

## Backlog items in this phase

Taken in by the user on 2026-12-23. The slices above say where each goes.

| Items | What to expect |
|---|---|
| BL-002, BL-052, BL-051 | most of the gain: the detail zone and the heavy-debris engine |
| BL-089 | the mixed town's extra cost, 1.44× against 1.10×: BL-051, BL-015 and BL-019 are estimated to cover part of it, so slice A also asks whether 1.10 is the right target |
| BL-014, BL-015, BL-018 | smaller speedups, same results |
| BL-019 | a smaller speedup that may change the last digit, so it gets its own check |
| BL-034, BL-039 | graphics time against a possible lag in the storm's lighting or stutter in the funnel: the user judges before and after |
| BL-027, BL-061 | old or busy-machine figures: measured again first, and may simply close |
| BL-012 | speed tests that fail when the machine is busy |

BL-016 (the benchmark ran through `tsx`) appears to be fixed since Spec 18 v1.2 and can probably be closed.

## Stays in Phase 13

Slice P there brought the heavy engine back inside its budget (VEH-05) and measured the mixed town against the
houses-only town (BLDG-15: 1.43 against 1.10, 1.44 after the four fixes, BL-089). The cheap wins are taken; the
user deferred the rest to this phase (2026-12-23), so BLDG-15 fails until then.

## Exit criteria

Written when the phase starts, from the targets above as the user confirms them.
