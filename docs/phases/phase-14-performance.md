# Phase 14 — Performance

Status: Spec review. Started 2026-12-24 on branch `phase-14-performance`, from `main` at `phase-13-done`. Scope agreed with
the user 2026-12-23; this plan replaces the draft of that day (what changed is below). Nothing is built or measured yet.

## Goal

Two things, with equal weight:

1. **A smooth picture:** 60 fps without stutter while a violent tornado crosses the mixed town.
2. **A faster physics engine:** real time through the core passage on a mid-range laptop, and fast-forward that really runs fast
   on a better machine.

Both must also hold for the larger cities of Phase 15.

These are mostly separate problems. The physics runs in workers and the picture on the main thread and the graphics card, so a slow physics
step shows as slow motion and a slow frame as stutter. They meet in one place: the frame the sim's worker packs and the main thread
unpacks, which today carries every building each time.

## What the code says that the draft didn't

Read in the code on 2026-12-24, nothing run. "Lead" marks what slice A has to confirm by measuring.

1. **The detail zone is nearer 1.2 times over its budget than three times.** The draft set 11.8 ms, all house rows added up on one thread,
   against a budget of 4. The app runs the rows side by side on up to 6 workers and waits for the slowest. The slowest row took 9.8 ms
   per 1/60 s step on a quiet M5 (STR-30, 2026-12-23), or 4.9 ms per 1/120 s step. On a laptop half as fast that is about 0.85 times real time.
   A worker that has two rows takes longer than its slowest row, so slice A measures the slowest worker.
2. **The sim worker costs more than the benchmark says.** The storm recorder and packing the frame run on it in the app and are in no
   benchmark. The other way round, the benchmark counts the sim's side of the heavy engine (looking for changed buildings, applying results) as "heavy".
3. **Slow frames come in a rhythm.** The storm's grids are rebuilt all at once every third frame, up to 308 extra layer draws on top of the
   usual 72. Three in ten frames took over 18 ms in Phase 13's look, which fits. *(Lead)*
4. **The graphics times per pass can't be trusted.** Phase 11 found that Chrome on a Mac charges one pass's work to another. The storm's bakes
   that seemed ten times dearer since Phase 12 (6.2 and 5.5 ms against under 1) have the same code as then, so they probably aren't. What
   worked was switching a pass off in alternating 2 s blocks of a running storm.
5. **`frameBench` mixes its samples.** It calls `report()` to clear them, which doesn't (`src/ui/frameBench.ts:53`), and it measures with the sim paused, when
   the storm's grids aren't being rebuilt.
6. **Work nobody sees.** Dust that the storm view hides is still simulated every frame, up to 40,000 particles. Edges are smoothed (4×) in the scene
   and again on the final copy to the screen, which is one flat picture. One changed house sends the drawing data of all houses to the graphics card again.
7. **Work that follows the town, not the storm.** Every damage step, heavy step and frame goes through all buildings; the roughness field is rebuilt whole
   every 2 s and then copied whole (about 5 MB) to every thread that uses it. The town is built twice in the sim's worker at startup.
8. **Fast-forward may have a ceiling of its own.** The sim may lead the heavy engine by 16 steps, and results only arrive between two
   advances, so one advance does at most about 16 steps and drops the rest of the time. At 4× that bites as soon as an advance takes over 33 ms, however
   fast the steps are. *(Lead)*
9. **BL-108 came after the figures below.** It made the heavy engine 16% slower in the houses-only town; the mixed town wasn't measured since. It was at 4.03 of 4 ms.

## Where it stands

On the reference machine (Apple M5), ms per 1/120 s step unless it says otherwise. A mid-range laptop is taken as half as fast on the
processor (Spec 18, decision 5) and 2–4 times slower on graphics (Spec 11). Neither has been checked on a real one.

| What | Last figure | Target | Source |
|---|---|---|---|
| Sim worker, mixed town EF4 pass | 4.44, plus what isn't measured (2) | 4 | Phase 13, after the four fixes |
| Heavy-debris engine, mixed town | 4.03, before BL-108 (9) | 4 | Phase 13 validation |
| Detail zone, slowest row of houses | 4.9 | 4 | STR-30, Phase 13 validation (1) |
| Speed with the core in town, 4× asked, houses-only town | 1.3–1.8× | see Targets | Phase 12 |
| Frame, EF4 over the mixed town, 1732 × 1336 pixels, High | median 16.5 ms, 95th percentile 42 ms, worst 50–59 | 16.7 ms | one look, Phase 13 slice P |
| The same without the cloud volume | 95th percentile 17.5 ms | | the same look |
| Load time, memory | not measured | set after slice A | |

## Targets (proposed; the user confirms them after slice A)

| | Must | Goal | How likely, before measuring |
|---|---|---|---|
| Picture | 95% of frames on time (at most 18 ms: 16.7 and the timer's jitter) on the M5 at High, 1920 × 1080, in each of the frame test's three views | the same on a mid-range laptop at a tier the user finds good enough | must: good; goal: unknown until one is measured |
| Physics, town | every thread within 4 ms in the mixed town: real time on the laptop, 2× on the M5 | 2 ms: 4× holds through the core on the M5 | must: good; goal: less likely than not |
| Physics, detail zone | its slowest engine within 4 ms | | fair |
| Size | a town of 4 times the area costs at most 10% more per step and per frame for the same tornado | the same for Phase 15's largest city | good |

**BLDG-15** (the mixed town at most 1.10 times the houses-only town, now 1.44) is probably the wrong yardstick: it gets worse whenever the
houses-only town gets faster. I expect to recommend replacing it by the budgets above and the size target. The user decides at the end of slice A, with the figures.

## Rules for the phase

- **Realism is not traded for speed.** A change that alters results stays inside the tolerances the tests set, and the spec records it (CLAUDE.md rule 9).
- **Changes that keep results to the last bit come first.** They need no new validation. Those that change results are collected in one slice
  and validated once, together.
- **Anything that changes the picture is shown to the user side by side,** with its gain in ms. The user decides.
- **An idea is tried on the smallest thing that shows it** and dropped if it gains nothing. What was tried and dropped is written down, as in Phases 11 and 13.
- **The physics stays on the processor.** Graphics cards differ in their arithmetic, so the same seed would give different runs (rule 6).
- **Every shortcut has a wake-up test** (table below).

## Slices

The picture goes first after measuring: it is what the user notices most, it touches no physics, and it needs no validation.

### A — Measure

Nothing is optimized. Spec 18 v1.13 has the details.

- **A repeatable frame test** (BENCH-11): fixed storm, three fixed cameras, fixed size, the sim running; two versions in turns.
- **The mixed town in the benchmark** (BENCH-10, the user's OK of 2026-12-23), and the budgets on what the app really runs (BENCH-12): items 1 and 2 above.
- **Tests with a time limit run by themselves** (BENCH-13; BL-012).
- **Measured once:** load time, memory, the 4× speed and what holds it back (lead 8), what the part of the town that the storm never reaches costs, and BL-027 and
  BL-061 again.
- **A profile** of each thread, and of the graphics by switching passes off, and from it the order of the work in B to E.
- *Done when:* the table above is filled with today's figures, and the user has seen them and settled the targets and BLDG-15.

### B — Smooth frames

- **B1, the same picture.** The storm's grids rebuilt a part each frame instead of all every third; edges smoothed once; hidden dust not simulated; only
  changed houses, vehicles and debris sent to the graphics card; shaders built before they are needed; what is behind the camera not drawn.
- **B2, a cheaper picture the user judges,** only as far as B1 leaves a gap. Candidates, in order: fewer cloud rays a frame; the tornado's and the skylight's grids at lower rates (BL-039, BL-034);
  distant houses, trees and buildings in simpler shapes; far clouds painted on a backdrop and refreshed in slices.
- **B3, slower laptops.** With a mouse the app always draws at High (the user, 2026-12-14). With the figures in hand the user decides again.
- *Demo:* the default EF4 over the mixed town, before and after.

### C — Less work, same results

Everything here gives the same run to the last bit, checked by fingerprint.

- **Follow the storm, not the town:** buildings, vehicles and recorder sites looked up near the storm; lists of what changed instead of
  scans; frames that carry changes only; the changed part of the roughness field rebuilt and sent (BL-018).
- **Not twice:** the town built once at startup, the snapshot made once a step, the detail zone's load scans shared, body state read once
  (what is left of BL-014), hit tests (what is left of BL-015).
- **Fast-forward's hand-over,** if A confirms lead 8.
- *Done when:* the size target is met on a town of 4 times the area (SIM-19), and the fingerprints of all three scenes are unchanged.

### D — Cheaper physics, results within tolerance

- **Heavy engine** (BL-051, BL-089, BL-099): fewer awake bodies, cheaper contacts and sweeps. Phase 13 tried sweeping only bodies that could reach something: no gain, so not again.
- **Wind** shared between nearby pieces and steps (BL-019).
- **Detail zone** (BL-002, BL-052, BL-061): light pieces cast only when they could reach something, overlap tests kept for pieces at rest.
- Each is timed on recorded input before it is kept. `bench:heavy` does this for the heavy engine; the detail zone gets the same at the start of this slice.
- *Done when:* every thread is within its budget, or the user has decided what to do about what isn't.

### E — More cores, only if D leaves a gap

Spec 08 (decision 1) keeps the sim's step on one core, because damage and debris change the same houses in the same step. What can move out with identical
results: the recorder's wind samples, the roughness field's 16 directions, the houses' damage checks with failures applied in order. The site's
host can't turn on shared memory, so everything has to be copied between threads, which may eat the gain. Skipped if the targets are met without it.

### F — Close

Profiling slice, full benchmark, then validation in its own session, the review, the fixes and the sign-off (CLAUDE.md, Phase loop steps 5 to 9).
The frame test on a real mid-range laptop, if one is available.

## What could reach a shortcut

Most late bugs in Phase 13 were a shortcut that something reached unnoticed. Each new one gets a direct test per line, and one whole pass in
which the old full scan runs beside it and must agree.

| Shortcut | What must wake it |
|---|---|
| A building far from the storm isn't looked at | wind in range; the storm's rear-flank winds, which reach farther; a debris hit; inside pressure still leaking out; a slide; the detail zone taking or giving it back; new tornado settings mid-run; a reset |
| Only changed buildings are sent | a change that doesn't raise the building's revision number (lost siding may be one); a house handed back by the detail zone; a reset or another town |
| Only part of the roughness field is rebuilt | a flattened house, fallen trees, scoured ground, and all that lies downwind of them |
| Vehicles and poles wait for their time | a new roughness field; a neighbor pole; a sliding house; debris; a car pushed by a car |
| Things behind the camera or far off are drawn simply or not at all | a fast turn, a jump to another view, follow mode, the inspector's highlight, debris thrown toward the camera |
| The storm's grids are rebuilt in parts | the life cycle's time-lapse, 4× speed, a new storm type, a reset, a lost graphics context |

## Heavy runs

Kept few on purpose. While building, only the small tests that cover the change and replays of recorded input.

| When | What |
|---|---|
| A | the benchmark once (three scenes, two runs), the frame test once, the tests with a time limit once |
| End of B | the frame test, old against new. No physics benchmark: nothing in the sim changes |
| End of C, D and E | the shortest benchmark that covers the slice (CLAUDE.md rule 9), old against new, once |
| D | after its last change, once: the pass-through and calibration checks its changes can touch |
| F | the full benchmark and the full validation, once |

## Backlog items in this phase

Taken in by the user on 2026-12-23.

| Items | Slice | What to expect |
|---|---|---|
| BL-012 | A | speed tests that fail when the machine is busy |
| BL-027, BL-061 | A, D | old or busy-machine figures, measured again first. BL-061 passed twice alone in Phase 13's validation (13.7 and 13.8 of 16 ms), so it may simply close |
| BL-089, BL-099 | A, C, D | the mixed town's extra cost, and the heavy engine at its limit |
| BL-034, BL-039 | B | graphics time against a possible lag in the storm's light or stutter in the funnel: the user judges |
| BL-014, BL-015 | C | both partly done in Phase 13; what is left is small |
| BL-018 | C | the rebuild, and the copying, which the item doesn't mention |
| BL-051 | D | the heavy engine's contacts: the largest single cost |
| BL-019 | D | a smaller speedup that may change the last digit |
| BL-002, BL-052 | D | the detail zone; BL-002's own test passes on a quiet M5 (9.8 of 16 ms), but that is real time on the M5, not on a laptop |

BL-016 (the benchmark ran through `tsx`) has been fixed since Spec 18 v1.2; to close at the review. All other open items stay parked.

## Left out, and why

- **Computing the storm ahead of what is shown,** like a video buffer. It would hide slow physics instead of speeding it up, needs save points and
  much memory, and belongs with Phase 20's replays. It is the fallback if slice D can't bring the detail zone or 4× within reach; the user decides then.
- **Coarser time steps, freezing moving debris, simpler physics where the camera isn't looking.** The first two were tried and left pieces in the ground and in the
  air; the last would make the damage depend on where you look.
- **WebAssembly or flat arrays for the debris field.** Its own step is about 7% of the pass, so even twice as fast saves little.

## Specs this phase touches

| Spec | Change | When |
|---|---|---|
| [18 — Benchmark](../specs/18-benchmark.md) | v1.13: third scene, frame test, budgets as the app runs, tests with a time limit (BENCH-10 to BENCH-13) | written, for A |
| [11 — Storm structure](../specs/11-storm-structure.md) | STORM-14 measured by the frame test; STORM-17 to STORM-19, how the grids are rebuilt | A, B |
| [06 — Rendering](../specs/06-rendering.md) | what is drawn and sent when (new from REND-38) | B |
| [21 — Mobile](../specs/21-mobile.md) | tiers, and Auto with a mouse if the user changes it | B |
| [08 — Sim loop](../specs/08-sim-loop.md) | SIM-19, cost and town size; what a frame carries; the hand-over | C |
| [17 — Terrain](../specs/17-terrain.md) | rebuilding and sending part of the field | C |
| [04](../specs/04-debris.md), [09](../specs/09-structure.md), [10](../specs/10-impacts.md) | whatever D changes in the engines | D |
| [22 — Building types](../specs/22-building-types.md) | BLDG-15, as the user decides | A |

## Exit criteria (proposed)

- [ ] Slice A: BENCH-10 to BENCH-13 pass; figures recorded; targets and BLDG-15 settled by the user
- [ ] Slice B: the picture target; every change of look approved by the user
- [ ] Slice C: the size target (SIM-19); all three scenes' fingerprints unchanged by the slice
- [ ] Slice D: every thread within its budget in all three scenes, or the user's decision on what isn't
- [ ] Every shortcut's wake-up tests pass
- [ ] No new pass-through, and no criterion that passed at `phase-13-done` fails
- [ ] Every backlog item above closed, or decided by the user
- [ ] Profiling slice done; before and after for every row of "Where it stands"
- [ ] `npm run verify:fast` passes; README, specs, retro and simplifications written
- [ ] Validation done; review with the user; fixes; sign-off; `phase-14-done`

## Slice notes

(None yet.)
