# Phase 14 — Performance

Status: In progress. Started 2026-12-24 on branch `phase-14-performance`, from `main` at `phase-13-done`. Scope agreed with
the user 2026-12-23; this plan replaces the draft of that day (what changed is below). Slice A is done (its notes are below), and the user settled
the targets and BLDG-15 the same day. Slices B1, B2 and B3 are built, and
B2's target is met. Slice C is built: the same runs to the last bit, the sim's worker 15% faster. Slice D is built: every physics thread inside its 4 ms in all three
scenes, the size target met, results inside the limits set beforehand (notes at the end). The profiling slice (F) is done: one must target is missed, 2× in fast-forward with the core in the mixed town
(1.5–1.7×), which the user accepted the same day; the other must targets are met. Validation is done (2026-12-27), the user decided every open item the same day, and the two fixes chosen are in (notes at the end). Claude's walk of the demo turned up three more items: the user had the first fixed (sheets hanging on walls, BL-136). The other two (BL-137, BL-138) and one the fix's checks turned up (a tree pushes rubble into the ground, BL-139) are deferred. The user's demo and the sign-off are left. Slice E isn't needed.

## Goal

Two things, with equal weight:

1. **A smooth picture:** 60 fps without stutter while a violent tornado crosses the mixed town.
2. **A faster physics engine:** real time through the core passage on a mid-range laptop, and fast-forward that really runs fast
   on a better machine.

Both must also hold for the larger cities of Phase 16.

These are mostly separate problems. The physics runs in workers and the picture on the main thread and the graphics card, so a slow physics
step shows as slow motion and a slow frame as stutter. They meet in one place: the frame the sim's worker packs and the main thread
unpacks, which today carries every building each time.

## What the code says that the draft didn't

Read in the code on 2026-12-24, nothing run. "Lead" marks what slice A had to confirm by measuring; what it found is in its notes.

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

## Where it stood before slice A

On the reference machine (Apple M5), ms per 1/120 s step unless it says otherwise. A mid-range laptop is taken as half as fast on the
processor (Spec 18, decision 5) and 2–4 times slower on graphics (Spec 11). Neither has been checked on a real one. Today's figures are in slice A's notes.

| What | Last figure | Target | Source | **Now** (slice F, 2026-12-27) |
|---|---|---|---|---|
| Sim worker, mixed town EF4 pass | 4.44, plus what isn't measured (2); slice A, all it does: 7.06 | 4 | Phase 13, after the four fixes | **3.9–4.0** |
| Heavy-debris engine, mixed town | 4.03, before BL-108 (9); slice A: 5.22 | 4 | Phase 13 validation | **3.8–4.0** |
| Detail zone, slowest row of houses | 4.9; slice A, slowest engine: 6.13 | 4 | STR-30, Phase 13 validation (1) | **3.7** |
| Speed with the core in town, 4× asked, houses-only town | 1.3–1.8× | see Targets | Phase 12 | **2.5–2.6×** |
| The same, mixed town | 1.10–1.13× (slice A) | 2× | slice A | **1.5–1.7×** |
| Frame, EF4 over the mixed town, High | median 16.5 ms, 95th percentile 42 ms, worst 50–59, at 1732 × 1336 pixels | 16.7 ms | one look, Phase 13 slice P | **8.3, 8.3, 16.7 ms** at 1920 × 1080 (120 Hz screen) |
| The same without the cloud volume | 95th percentile 17.5 ms | | the same look | not measured again: with the clouds it is 8.3 |
| Load time, memory | not measured; slice A: 2.4–2.7 s, 1.5 GB after loading, 250 MB of it graphics | set after slice A | | **2.1 s**, graphics 249 MB; the page's own share 0.4–0.7 GB, the workers' not given by this browser |

## Targets (agreed by the user, 2026-12-24, with slice A's figures)

| | Must | Goal | How likely, after measuring |
|---|---|---|---|
| Picture | 95% of frames on time (at most 18 ms: 16.7 and the timer's jitter) on the M5 at High, 1920 × 1080, in each of the frame test's three views (now 95, 72 and 77%) | the same on a mid-range laptop at a tier the user finds good enough | must: very good; goal: unknown until one is measured |
| Movement | *(new)* flying debris moves in every drawn frame at 1× (now 22 times a second) | | good |
| Physics, town | every thread within 4 ms in the mixed town: real time on the laptop, 2× on the M5 | 2 ms: 4× holds through the core on the M5 | must: sim (now 7.1) good, heavy engine (now 5.2) fair; goal: unlikely |
| Physics, detail zone | its slowest engine within 4 ms (now 6.1) | | less likely than not |
| Size | a town of 4 times the area costs at most 10% more per step and per frame for the same tornado | the same for Phase 16's largest city | good |

**BLDG-15** was a ratio: the mixed town at most 1.10 times the houses-only town, last at 1.45. It got worse whenever the houses-only town got faster, and said nothing about
how fast either one is. The user replaced it (2026-12-24) by the budgets above in the mixed town (Spec 22 v1.18) and the size target (SIM-19, written in slice C).

**Verdicts (slice F, 2026-12-27, on the M5):**

| | Verdict |
|---|---|
| Picture, must | **Met.** 100% of frames on time in each of the three views (95, 72 and 77% before), worst frame 17.7 ms, 25 at the window's own size |
| Picture, goal | **Open:** no mid-range laptop has been measured |
| Movement, must | **Met** since B1: every flying piece moves in every drawn frame at 1× |
| Physics, town: every thread within 4 ms | **Met:** sim 3.86–3.99 ms, heavy engine 3.80–3.97 (slice D's run and this one, the same code): inside, with nothing to spare |
| – 2× on the M5 | **Missed:** 1.5–1.7× with the core in the mixed town. The houses-only town: 2.5–2.6×. **Accepted by the user, 2026-12-27** (Spec 08 v1.28). Why, and what would close it: slice F's notes, BL-121 |
| Physics, town, goal of 2 ms | **Not met,** as expected |
| Physics, detail zone: slowest engine within 4 ms | **Met:** 3.69 ms |
| Size | **Met** in slice D: a step 7% dearer in a town of 4 times the area, a frame 5% cheaper |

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
- *Done when:* the table above is filled with today's figures, and the user has seen them and settled the targets and BLDG-15. *Done 2026-12-24.*

### B — Smooth frames

- **B1, the same picture.** In this order, after slice A: only the changed houses sent to the graphics card (most of the stutter), and the same for typed buildings, trees, vehicles and debris;
  the card's name asked for once; flying debris moved smoothly between two states of the sim, as the tornado is (REND-26); the storm's grids rebuilt a part each frame
  instead of all every third; edges smoothed once; hidden dust not simulated; shaders built before they are needed; what is behind the camera not drawn.
- **B2, a cheaper picture the user judges,** only as far as B1 leaves a gap. Candidates, in order: fewer cloud rays a frame; the tornado's and the skylight's grids at lower rates (BL-039, BL-034);
  distant houses, trees and buildings in simpler shapes; far clouds painted on a backdrop and refreshed in slices.
- **B3, slower laptops.** With a mouse the app always draws at High (the user, 2026-12-14). With the figures in hand the user decides again.
- *Demo:* the default EF4 over the mixed town, before and after.

### C — Less work, same results

Everything here gives the same run to the last bit, checked by fingerprint.

- **Follow the storm, not the town:** buildings, vehicles and recorder sites looked up near the storm (houses and typed buildings still have no such rule; trees, poles and parked vehicles do); lists of what changed instead of
  scans; frames that carry changes only; the changed part of the roughness field rebuilt and sent (BL-018).
- **Not twice:** the town built once at startup, the snapshot made once a step, the detail zone's load scans shared, body state read once
  (what is left of BL-014), hit tests (what is left of BL-015).
- **Fast-forward's hand-over,** if A confirms lead 8.
- *Done when:* the size target is met on a town of 4 times the area (SIM-19), and the fingerprints of all three scenes are unchanged.

### D — Cheaper physics, results within tolerance

Three threads have to come down to 4 ms a step. From slice A's figures: the heavy engine from 5.2 (a quarter less), the detail zone's slowest engine from 6.1 (a third less),
and what C leaves of the sim's worker (7.1 before C). Planned in detail on 2026-12-24, with what holds up of an outside review the user brought (table further down). Nothing here is measured yet.

**Order** (2026-12-24, at the start of the slice; the user was told): D1, then D4's first item, then D2, D3, and D4's second item as far as the sim's worker still needs it. The waiting buildings come first because SIM-19's size target waits for them.

**D1, before any change: tools.**
- *Recorded input for the detail zone,* as `bench:heavy` has for the heavy engine: one pass recorded, played through old and new code in seconds. Both tools also give the 95th percentile and the worst step, not only the
  average: a house coming apart is a peak.
- *One count of what the bodies do:* how many of the heavy engine's 1,000 or so awake bodies fly free, touch something fixed, or touch each other, and which kinds they are. It sets the order in D2.
- *A fair comparison of results,* which the phase lacked. A change that alters results sets every piece on another path, so piece by piece nothing can be compared. Instead: the same short storm window with several seeds, old and new,
  compared on buildings by degree of damage, the survey's EF rating, trees and poles down, how far pieces land, and hits on buildings. A change passes if it moves none of them one way beyond what chance explains. Limits go into Spec 18
  before the first change is tried, so that they aren't fitted to it.

**D2, the heavy engine** (BL-051, BL-089, BL-099). 59% of its time is the physics library's own step, mostly contacts and sweeps, so the aim is fewer bodies and fewer contacts in it. In this order:
1. *What BL-108 added* (25%). First suspect: a hinged tree gets 16 extra solver rounds all the way down, and so does all it touches. It needs them when it lands, perhaps not while it falls free.
2. *Pieces high in the air.* Above the tallest thing nearby there is nothing fixed to hit, yet each is still checked for contacts and swept. Leave that out until it comes down again. Two pieces that meet up there would then
   pass each other: allowed only if the count shows such hits to be rare, and written into Spec 04.
3. *The limit of 400 bodies doesn't hold.* It retires only sleepers and slow creepers, so a violent core carries over 1,000. Find out what else could leave without being seen to: never a piece still falling or held up by another (BL-108's lesson).
4. *Full sweeps at typed buildings* only above 15 m/s, where each piece's path is checked anyway (6% in Phase 13's trial, left out then because it changes results).

**D3, the detail zone** (BL-002, BL-052, BL-061). 65% of its time is our own code, so most of it can go without changing a result:
1. *Read each piece once a step,* and keep its mass, plates and members in one record. The heavy engine got this in Phases 11 and 13 (11% from the records alone); the detail zone still asks the library for each value and looks the rest up in tables.
2. *An intact house waits until it matters.* Above 55 mph every connection of every house is worked out 30 times a second. Its last result says how far its most loaded connection is from failing, so it needn't be worked out again until the
   wind or the pressure could have closed that gap. At once after a hit, a failure or a new opening.
3. *Light pieces* cast only when they could reach something, and overlap tests kept for pieces at rest.
4. *The wind at a loose piece* every other step, as in the heavy engine (it changes over tenths of a second).

**D4, the sim's worker.**
1. *Houses and typed buildings wait for their wind,* as trees, poles and parked vehicles already do (`WindRateBound`): the next check comes when the wind there, with the pressure difference between outside and
   inside, could first break the weakest thing left in that building. Today all 3,800 are worked out 30 times a second wherever the storm is: the rule that should skip far ones waits for 1 Pa, which reaches 8 to 16 km
   (found in slice C). The user pointed out (2026-12-24) that pressure that far out breaks nothing, so the building's own strength decides, not a distance or a fixed pressure. The peak wind the inspector and the report show and the
   pressure leaking into a building have to come out within the tolerances without the steps between.
2. *Wind shared* between nearby pieces and steps (BL-019).

- **Rules.** Same-result changes before the others. Each is tried on recorded input and dropped if it gains under 3% of its thread. A thread that is inside its budget is left alone. Every shortcut gets its line in the wake-up table.
- *Done when:* every thread is within its budget, or the user has decided what to do about what isn't.

### E — More cores, only if D leaves a gap

Spec 08 (decision 1) keeps the sim's step on one core, because damage and debris change the same houses in the same step. What can move out with identical
results: the recorder's wind samples, the roughness field's 16 directions, the houses' damage checks with failures applied in order. The site's
host can't turn on shared memory, so everything has to be copied between threads, which may eat the gain. Skipped if the targets are met without it.
In reserve beside it: our own build of the physics library that hands over all bodies' positions in one call instead of one by one. It would have to be maintained, so only if D's profile shows those calls to be a large share.

### F — Close

Profiling slice, full benchmark, then validation in its own session, the review, the fixes and the sign-off (CLAUDE.md, Phase loop steps 5 to 9).
The frame test on a real mid-range laptop, if one is available.

## Slice A: what was measured (2026-12-24)

Reference machine, quiet, everything through the queue. Physics in ms per 1/120 s step; 8.33 is real time.

**The picture** (`bench:frames`: EF4 over the mixed town, High, 1920 × 1080, 1×, on the M5's 120 Hz screen):

| View | Between frames: median / 95% / worst | On time (18 ms) | Main thread per frame: median / 95% | New states of the sim |
|---|---|---|---|---|
| Start | 8.3 / 17 / 27–33 | 95–96% | 5.4 / 24 | 22 a second |
| Chaser | 8.4 / 42 / 60–66 | **71–73%** | 5.9 / 48 | 22 a second |
| Street | 8.3 / 33 / 58–65 | **77%** | 5.7 / 39 | 21 a second |
| Start, the window's own size (1732 × 1336) | 8.3 / 17 / 35 | 96% | 5.0 / 25 | 22 a second |
| Start at 4× (it holds 1.10–1.13×) | 8.3 / 25 / 35–42 | 94% | 4.8 / 28 | **9 a second** |

- **Late frames come from the main thread, not the graphics card.** Every 50 ms or so it is busy for 15–50 ms, and nearly all late frames are in or right after
  such a one (lead 3 has the rhythm right and the cause wrong).
- **What it does then is resend the town.** When one house changes, `houses.ts` marks its eleven drawing buffers as changed, whole: 282,000 parts, 21 MB, with
  nearly every new state of the sim. With the rest that is 670–810 MB a second, and it blocks the main thread for 190 ms of every second in the
  Start view, 420 in Chaser and 360 in Street. Of the main thread's time in the page's code it is half (Start) to three quarters (Chaser).
- **Debris, trees, vehicles and buildings move only about 22 times a second,** 9 at 4×, however many frames are drawn: that is how often the sim's worker, busy 85% of the time, gets round to sending a
  new state. The tornado and its dust are smoothed between two states (REND-26); these aren't.
- **Asking for the graphics card's name** costs 10–40 ms each time, twice a second (`gpuName` in the readout).
- **What each part costs** (`--passes`, processor and card together, ms of a fully drawn frame of 18 to 22 ms): the storm's layer 6.1 (its grids 3.0, 6.5 at the 95th
  percentile; the tornado 1.9; the volume 1.1; the sky 1.0; rain nothing measurable). In the street: houses 1.9, dust 1.8, trees 1.5, typed buildings 1.3, debris 1.2, poles and
  vehicles 1.1. No single one stands out.
- **Repeatability:** two runs 80 minutes apart agree within 1% on the median and the 95th percentile, and within 4% on the main thread's time.

**The physics** (`bench`, minimum of two runs):

| Thread | Houses-only town, EF4 | Mixed town, EF4 | 12 detailed houses | Budget |
|---|---|---|---|---|
| Sim worker, all it does in the app | 5.90 | **7.06** | 5.03 | 4 |
| – of it the frame for the main thread and the recorder | 1.79 | 2.03 | 1.48 | |
| Heavy-debris engine | 3.06 | **5.22** | 1.53 | 4 |
| Detail zone, slowest of four engines | – | – | **6.13** | 4 |
| All of the step on one thread (the old total) | 7.18 | 10.27 | 17.31 | |

- **The app agrees.** At 1× in the mixed town the sim's worker is busy 83–89% of the time and the heavy engine's 77–86%. The benchmark says 85% and 63%: in the app the
  engine is about a quarter slower than alone, with the other threads and the graphics beside it.
- **Real time holds on the M5, just. 4× gives 1.10–1.13×,** because both workers are full (94% and 89%). The hand-over (lead 8) isn't what limits it today; it
  could be once the steps are twice as fast. On a laptop half as fast the same storm would run at about 0.55×, in slow motion.
- **BL-108 cost more than was noted.** Of Phase 13's fixes after its validation it alone made the heavy engine slower, 2.33 → 2.91 ms in the houses-only town: 25%, not 16%.
- **The packed frame is the surprise in the sim's worker:** 19% of its time in the mixed town and 25% in the detail scene, nearly all of it going through every building to see what changed.
  The recorder is under 1% (REP-15). Then: loose debris 31%, the houses' and buildings' damage 19%, trees 10%.
- **In the heavy engine** 59% is the physics library's own step (contacts), 41% ours. **In the detail zone** 35% and 65%.
- **Cost follows the town.** The mixed town cut to what lies within 700, 1,100 and 1,500 m of the passage, and whole: damage and frame together 1.92, 3.00, 3.72 and 3.94 ms, in step
  with the number of buildings, while debris and the heavy engine hardly change (5.00 → 5.31). A town of 4 times the area would add up to 12 ms at this rate. This storm's winds reach
  most of the town, so not all of it is wasted.
- **Load** 2.4–2.7 s to the first picture. **Memory** 1.5 GB for the page with its workers after loading, 3.0 GB after five storms in a row; 250 MB of it on the graphics card.

**Tests with a time limit,** by themselves (`test:timing`, 13.7 minutes): 9 of 11 pass, among them those that used to fail beside others: LAB-11 (1.13× and 0.36×) and IMP-13 (209 s of 300).
STR-30 passes and HSE-13 too (11.7 and 15.8 of 16 ms). VEH-05 (5.35 of 4 ms) and BLDG-15 (1.45 against 1.10, before it was replaced) fail as known.

**Built:** BENCH-10 to BENCH-13. The two older scenes give the same run as at `phase-13-done` (same fingerprint for `ef4-town`), at the same speed (+2%), and the app's work beside the steps
slows them by 1–3%. No benchmark of the slice's cost was needed beyond that: it adds nothing to the published app.

### What it changes in the plan

1. **B1 starts with sending only the houses that changed.** It is most of the stutter, a small change, and the picture stays the same. Then the card's name asked for once,
   then the storm's grids rebuilt in parts, which is a third of the graphics time but no longer the main suspect.
2. **B gets a new item: debris has to move as often as the picture is drawn.** The tornado is already smoothed between two states of the sim; flying debris can be the same way, at the
   price of showing it one state late, as the tornado is. C's shorter steps then make the states themselves come more often.
3. **C goes first for the sim's worker:** the frame and the damage checks, which follow the town's size, are 4 of its 7 ms.
4. **D is mostly the heavy engine, starting with what BL-108 added.**

## What could reach a shortcut

Most late bugs in Phase 13 were a shortcut that something reached unnoticed. Each new one gets a direct test per line, and one whole pass in
which the old full scan runs beside it and must agree.

| Shortcut | What must wake it |
|---|---|
| *(D: slice C found no such rule that changes nothing)* A building far from the storm isn't looked at | wind in range; the storm's rear-flank winds, which reach farther; a debris hit; inside pressure still leaking out; a slide; the detail zone taking or giving it back; new tornado settings mid-run; a reset |
| Only changed buildings are sent | a change that doesn't raise the building's revision number (lost siding may be one); a house handed back by the detail zone; a reset or another town |
| Only part of the roughness field is rebuilt | a flattened house, fallen trees, scoured ground, and all that lies downwind of them |
| *(D, built: DMG-19)* A building in town waits until wind and pressure together could break the weakest part it has left | a debris hit; anything of it failing; a window breaking or another opening; a neighbor or tree falling on it; a new roughness field; suction vortices; the storm's rear-flank winds; a slide; a reset |
| *(D, built: DEB-54)* The parts of a building that no body can reach are out of the heavy engine's world | a body thrown at it at any speed; one at rest that is hit or wakes; one made beside it; one coming down from high up; **a parked car that may be pushed into it**; the building losing a part and being built anew; its sliding |
| *(D, built: DEB-55)* A heavy piece below 40 m/s isn't swept to its first contact | its path having crossed a wall, roof or floor (checked after every step, and it is set back); a parked car in its way (swept at any speed) |
| *(D, built: TREE-22)* A hinged tree gets 6 solver rounds more, not 16, and a stop keeps the ground from throwing it back up | the stop holds it only against what it landed on: wind that lifts it, a blow from a loose piece and its hinge breaking move it as before |
| *(D, built: STR-41)* A loose chunk's boxes are put together in the detail zone | a part of it breaking off (both sides get boxes of their own); a hit on one part (the members struck are found from the area where the two touch); one shard leaving a whole window |
| *(D, built: STR-42)* A light piece that can't move is at rest after 6 steps, and is tried less and less often | the wall it leans on going or changing (4 looks a second whatever the wind does); the wind no longer strong enough to hold it up a wall (the same looks; STR-44, 2026-12-28); the wind letting it go, once a second at least; a blow or a new body beside it; nothing within reach: then it doesn't rest, it goes on without turning |
| *(D, built: STR-43)* A detailed house's loads aren't worked out again until something in it could fail | wind or pressure changed by a sixth of the gap to its next failure, wind turned, a quarter of a second gone; a hit, a hole, a failure, a part coming loose: at once; parts that feel the wind where they stand: it doesn't wait at all |
| *(D, built: SIM-11)* A changed ground tile goes to the page at most every sixth frame, and a hidden settled piece once | a new tile (at once); a tile that has stopped changing, or a paused sim: all of them are there after six more frames; a piece hidden, let go and settled again (it gets a new number); a restart |
| *(D, built: DEB-56)* A loose piece slower than 7.5 m/s is stepped every other step, near the core too | the wind taking hold of it (every step again as soon as it is faster); a wall in its way, a house sliding at it (its path is checked over the whole double step); one pinned to a wall still makes one hit |
| *(F, built: TREE-17)* A flying leaf's wind is looked up every 0.05 s, not at every draw | a leaf let loose (at once, whatever its turn); its place taken by a new leaf; a pause, a slow frame or 4× (the turns go by the leaves' own clock, so none waits longer than 0.05 s of flight) |
| A ground tile isn't read again for the roughness | a cell's state changing; the tile being new; wind alone still makes a new field, so what waits for its wind looks again |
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
| D | seconds-long replays while building; after its last change, once: old against new over several seeds (D1), and the pass-through and calibration checks its changes can touch |
| F | the full benchmark and the full validation, once |

## Backlog items in this phase

Taken in by the user on 2026-12-23.

| Items | Slice | What to expect |
|---|---|---|
| BL-012 | A | speed tests that fail when the machine is busy |
| BL-027, BL-061 | A, D | old or busy-machine figures, measured again first. BL-061 passed twice alone in Phase 13's validation (13.7 and 13.8 of 16 ms), so it may simply close. *BL-061 closed 2026-12-24* |
| BL-089, BL-099 | A, C, D | the mixed town's extra cost, and the heavy engine at its limit. *Closed 2026-12-24* |
| BL-034, BL-039 | B | graphics time against a possible lag in the storm's light or stutter in the funnel: the user judges |
| BL-014, BL-015 | C | both partly done in Phase 13; what is left is small. *Closed 2026-12-24* |
| BL-018 | C | the rebuild, and the copying, which the item doesn't mention. *Closed 2026-12-24* |
| BL-051 | D | the heavy engine's contacts: the largest single cost. *Closed 2026-12-24* |
| BL-019 | D | a smaller speedup that may change the last digit. *Closed 2026-12-24: too small now* |
| BL-002, BL-052 | D | the detail zone; BL-002's own test passes on a quiet M5 (9.8 of 16 ms), but that is real time on the M5, not on a laptop. *Closed 2026-12-24* |

BL-016 (the benchmark ran through `tsx`) has been fixed since Spec 18 v1.2; to close at the review. All other open items stay parked.

## Left out, and why

- **Computing the storm ahead of what is shown,** like a video buffer. It would hide slow physics instead of speeding it up, needs save points and
  much memory, and belongs with Phase 21's replays. It is the fallback if slice D can't bring the detail zone or 4× within reach; the user decides then.
- **Coarser time steps, freezing moving debris, simpler physics where the camera isn't looking.** The first two were tried and left pieces in the ground and in the
  air; the last would make the damage depend on where you look.
- **WebAssembly or flat arrays for the debris field.** Its own step is about 7% of the pass, so even twice as fast saves little.

## An outside review of the physics (2026-12-24)

The user brought a list of 14 proposals from another AI model and asked what of it belongs in slice D. It read the repository as it was before slice A. Its main idea is right and is this phase's too: work should follow what the storm touches.
But much of it is built already, and its estimate of 2 to 4 times faster assumes it isn't. Judged from the code; nothing was measured for it.

| Proposal | Verdict | Where it stands |
|---|---|---|
| 1. Profiling | done | Slice A. New from it: the worst steps, not only the average (D1) |
| 2. Levels of physics by exposure | mostly built | far debris every other step, sleeping bodies checked 10 times a second, trees, poles and vehicles waiting. Missing: buildings (C, D4) and pieces high in the air (D2) |
| 3. Waking things ahead of the storm | **taken** | built for trees, poles, vehicles and the detail zone's entry; extended to buildings (C, D4) |
| 4. Structure in steps of detail | mostly built | a house is one solid body until a connection fails, and its pieces go back to simple ones at rest or far away. **Taken:** not working out an intact house again until it matters (D3). Not taken: levels by fixed load shares, which would only add steps to what exists |
| 5. A rate for each process | mostly built | rigid bodies already run at 60 steps a second, not 120. 30 was tried: thin sheets sank 2 to 40 cm into the ground. **Taken:** the wind at the detail zone's pieces (D3) |
| 6. Reusing the wind | planned | BL-019 (D4). A grid of wind values isn't taken: the formula is direct, and a grid blurs the core's edge, where the damage is |
| 7. Damage checked by event | **taken** | with 3 and 4: the most useful of the list (D3, D4) |
| 8. Contacts and sleep | mostly built | **taken:** which contacts are needed at all (D2) |
| 9. Debris in bulk | built as far as it should go | small pieces already stand for several, and fines are followed by mass. Further would take away pieces that are seen and that hit |
| 10. Solver effort where needed | partly built | fewer rounds everywhere gained 3% in Phase 13. **Taken:** the hinged trees' extra rounds (D2) |
| 11. Smaller time steps in places | no | adds work, and fast pieces are already swept along their path |
| 12. Data laid out for speed | partly built | done for the heavy engine and the debris field. **Taken:** the detail zone (D3) |
| 13. More WebAssembly | in reserve | see E |
| 14. More workers, or the graphics card | E, or no | physics on the graphics card would break "same seed, same run" |
| Its limits for "same results" | **taken as an idea** | a comparison over several seeds (D1), with our own limits |
| Lower the picture before the physics when overloaded | built | quality steps down first (MOB-20), then slow motion; the physics never changes |
| Keep the mixed town within 1.10 times the houses-only town | no | the user replaced that on 2026-12-24 (BLDG-15) |

## Specs this phase touches

| Spec | Change | When |
|---|---|---|
| [18 — Benchmark](../specs/18-benchmark.md) | v1.13: third scene, frame test, budgets as the app runs, tests with a time limit (BENCH-10 to BENCH-13) | written, for A |
| [11 — Storm structure](../specs/11-storm-structure.md) | STORM-14 measured by the frame test; STORM-17 to STORM-19, how the grids are rebuilt | A, B |
| [06 — Rendering](../specs/06-rendering.md) | what is drawn and sent when (new from REND-38) | B |
| [21 — Mobile](../specs/21-mobile.md) | tiers, and Auto with a mouse if the user changes it | B |
| [08 — Sim loop](../specs/08-sim-loop.md) | SIM-19, cost and town size; what a frame carries; the hand-over | C |
| [17 — Terrain](../specs/17-terrain.md) | rebuilding and sending part of the field | C |
| [04](../specs/04-debris.md), [09](../specs/09-structure.md), [10](../specs/10-impacts.md), [15](../specs/15-trees.md) | what D2 and D3 change in the engines | D |
| [03](../specs/03-damage.md), [22](../specs/22-building-types.md) | when a building's wind is looked at (D4) | C, D |
| [18 — Benchmark](../specs/18-benchmark.md) | the detail zone's replay, and how results are compared over several seeds (D1) | D |
| [22 — Building types](../specs/22-building-types.md) | BLDG-15 as a budget per thread (v1.18) | done, A |

## Demo checklist

One walk of the whole phase, about a quarter of an hour. **Walked by Claude 2026-12-27** at `2d99543` (what it showed is under "The demo walk" at the end); the user's own walk is still to come. The times
in step 4 are from Phase 13's walk (2026-12-23), on the storm's own clock; the physics has shifted slightly since.

Until this phase lands, [the public site](https://darinatx.github.io/tornado-physics-lab/) still runs Phase 13: open it beside this version for a before and after, one at a time. Keep the window in view with nothing over it, as a covered page is slowed
down. **Display → Diagnostics** shows the frame rate and the speed held.

**1. Smooth frames.** **EF4 · Violent wedge**, **🌪 Spawn tornado**. Watch from *Start view (town)*, then *Chaser (wall cloud)* (**📷 Views…**), then fly down to a street beside the track.
- The picture shouldn't hitch while houses come apart. Before, 72 to 95% of frames were on time in these three views early in the storm, now 100%. Two minutes in, with the core among houses, a street view still misses 7 to 14% (BL-137).
- Flying debris, cars and falling trees move in every frame; before, about 22 times a second.

**2. Fast-forward.** **Sim speed** 4×. The line at the bottom says "slow motion" and the speed held when it can't keep up. On this Mac: 1.5–1.7× with the core in the mixed town (1.1× before; accepted, BL-121), and 2.5–2.6× with
**Town** set to houses only.

**3. The view from afar.** From the Chaser view, and from high over the edge of town with the storm switched off: houses and trees beyond about 3 km are drawn in simpler shapes. Then look at sunlit cloud close to the tornado, whose grids are
now worked out less often. You approved both looks on 2026-12-24.

**4. The same storm.** The default EF4 again, stopping where Phase 13's demo did: the mobile home park (1 to 2 minutes), the shopping strip (1½ to 2¾), the hospital (3), the elementary school (3¾). Damage should look as it did. Set
**Sim speed** to Paused afterwards and click a wrecked house, one far from the track, a pole and a moved car: each has its card, with peak wind and what failed. Then **📋 Preview report**.

**5. Detailed houses,** where the physics changed most. **📍 Pick detail spot** on a street the tornado will cross, spawn it, **🎥 View detail spot**. Roofs come off in larger pieces that are now a few boxes each.
- Look for: pieces that lie on what they hit; nothing through a floor or a slab. (Very rarely a light piece still goes through a wall: BL-132.)
- Sheets the wind presses against a wall slide down as it drops (BL-136, fixed 2026-12-28).

**6. Trees and heavy pieces coming to rest.** In a street just after the core: fallen trees lie still and don't bounce or shiver; pieces against a wall stay there until the wind lets go.

**7. Again.** **↻ Restart tornado** in the middle of a storm, change **Tornado strength**, spawn; then the other town and back. Nothing of the last storm is left.

**8. If a mid-range laptop is at hand:** none has been measured. **Display → Quality** on Auto starts at High and steps down if the graphics can't hold 60 fps. **Copy** in Diagnostics gives the figures to send.

**What you may notice that is known:** white beads along the edges of trees seen through dust while the camera moves (BL-117); after a lost graphics context the storm looks a little different (BL-116).

## Exit criteria (proposed)

- [x] Slice A: BENCH-10 to BENCH-13 pass; figures recorded; targets and BLDG-15 settled by the user (2026-12-24)
- [x] Slice B: the picture and movement targets (measured in slice F, 2026-12-27); every change of look approved by the user (2026-12-24)
- [x] Slice C: the size target (SIM-19): met with slice D (2026-12-24). All three scenes' fingerprints unchanged by the slice: done 2026-12-24
- [x] Slice D: results compared over several seeds inside the limits set beforehand; every thread within its budget in all three scenes (2026-12-24)
- [x] Every shortcut's wake-up tests pass (slices C and D, 2026-12-24)
- [x] No new pass-through, and no criterion that passed at `phase-13-done` fails (2026-12-27: TERR-24 did, by a share of a cheaper step; the user accepted a limit in ms, which it meets)
- [x] Every backlog item above closed, or decided by the user (2026-12-27)
- [x] Profiling slice done; before and after for every row of "Where it stands" (2026-12-27). One must target is missed, 2× in the mixed town: accepted by the user, 2026-12-27 (BL-121)
- [ ] `npm run verify:fast` passes; README, specs, retro and simplifications written (the documents: 2026-12-27; `verify:fast` runs once more after the review's fixes)
- [ ] Validation done, every item decided and the fixes in (2026-12-27); the demo walk's findings decided (BL-136 fixed; BL-137, BL-138 and BL-139, which the fix's checks turned up, deferred, 2026-12-28); demo with the user; sign-off; `phase-14-done`

## Retro and simplifications

### Simplifications

What this phase leaves out or approximates to be fast. Each spec's Simplifications has the detail.
- **Buildings wait for their wind** (Spec 03, Spec 22): one that nothing could break isn't looked at for up to 0.5 s. In the storm where every step was checked, all 72,663 failures came at the same steps; the peak wind shown may be off by up to 0.25 mph.
- **Loose chunks of a detailed house are a few boxes** (Spec 09), up to 2.5 cm off their members' shape, and light pieces pressed to a wall rest there as long as the wind holds them. Detailed houses lose about 5% fewer connections, where chance alone gives about 4%.
- **Slow loose pieces move 30 times a second, not 60,** near the core too (Spec 04). Heavy pieces below 40 m/s have no full sweep along their path: the library's look-ahead and a check of the path keep them out of walls.
- **Falling trees get 6 extra solver rounds instead of 16,** and a stop that keeps the ground from throwing them back up (Spec 15).
- **What moves is drawn one state of the sim late,** at most 0.2 s, and straight between two states (Spec 06).
- **Far houses and trees are simpler shapes, and the cloud's grids are rebuilt less often** (Spec 06, Spec 11). The user compared both with the old picture and kept them.

What the phase leaves open:
- **Fast-forward misses its target:** 1.5–1.7× with the core in the mixed town, 2× agreed (accepted by the user, 2026-12-27, BL-121).
- **There is no room to spare.** The sim's worker and the heavy engine take 3.8 to 4.4 ms in the mixed town from one run of the same code to the next, against a budget of 4 (accepted by the user, 2026-12-27, BL-134). Whatever Phases 15 (wind balance) and 16 (city generation) add has to buy its cost back.
- **No mid-range laptop and no phone has been measured.** What this phase says about them is worked out from the M5 and published graphics tests.
- **Ten tests still fail, all of them before this phase too:** the wind tunnel's window shots from a detailed house (TUN-06 on two paths, TUN-08: BL-054), the median tree failure wind's spread (TREE-05, BL-045), two of four parked-vehicle figures
  (VEH-03, BL-083), a test that asks for more than 20 detailed houses where the zone now holds 12 (STR-14, BL-055), the wind that sweeps a detailed house's slab clean (HSE-09 at DOD 10, BL-050), the wind that breaks a weak house's windows (DMG-15, BL-049), a run's 600 s limit (DEB-12/16, BL-056) and the lab's replay of recorded debris
  (LAB-14, BL-022). Slice D's notes named four of them. The three speed tests that failed at validation have the limits the user accepted (BL-134, BL-135).
- **Light pieces still go through walls near the detailed houses,** about one in 16,000 (BL-132, deferred by the user). Up and down through the upper floors of two-story homes is fixed.
- **Parked by the user:** BL-116 to BL-120, BL-128, BL-130 and BL-133, and the ideas for more speed, BL-122 to BL-124.

### Retro

**Measuring first turned the plan round.** The plan put the slow frames down to the storm's grids on the graphics card. The frame test showed the main thread sending the whole town again whenever one house changed: a small fix, and the largest single step in two of the three views. In the sim, a fifth of the time went into
packing the frame, which nobody had suspected.

**Counting beat guessing.** The large wins came from counts, not from the list of ideas: half of the moving light pieces were stuck at every step, 11,000 of 17,000 building parts could be reached by nothing, and of 20,000 pairs of boxes 1,000 touched. The same counts struck out ideas that
had sounded good, such as leaving pieces high in the air out of the contacts.

**Set the limits before the first try.** Slice D fixed how far each result may shift, from what chance alone does, before any change was made. It caught a version that moved 5% more parked cars, and behind it a real mistake: a car could be pushed into a house, because the wall beside it wasn't in the engine's world.

**A thread alone isn't the app.** The heavy engine takes 3.8 to 4.0 ms by itself and 5.0 in the app at 4×, where the other threads want the same fast cores. So a third less work in the threads gave less speed than hoped, and a page saving put at 30 to 45% came to 13%. Measure in the app before promising a speed.

**Measuring tools were wrong as often as the code.** A covered page called itself visible, the browser's profiler found under half of the page's time, a check read 2.3 cm where there were 0.9, and the first test of four towns damaged all four alike. Each looked like a result. Ask what a tool would show if it were
wrong, and test that.

## Slice notes

### Slice B1 — smooth frames, the same picture (2026-12-24)

Specs: 06 v1.43–v1.47 (REND-38 to REND-43), 11 v2.7 (STORM-19). Nothing in `src/sim` or `src/core` changed, so no physics benchmark was needed.

**The figures** (`bench:frames -- a62b3cb`: slice A's end against slice B1's, in turns, two runs each, the page in view, the machine otherwise idle; High, 1920 × 1080):

| View | On time (18 ms) | Between frames: median / 95% / worst | Main thread per frame: median / 95% | Frames drawn a second |
|---|---|---|---|---|
| Start | 97–98% → **100%** | 8.3 / 16.7 / 25–33 → 8.3 / 10.3 / 19–25 | 5.4 / 23 → 5.7 / 15 | 101 → 115 |
| Chaser | 72% → **94%** | 8.4 / 42 / 58–60 → 16.7 / 18–25 / 26–33 | 6.1 / 46 → 11.0 / 15 | 59 → 63 |
| Street | 78% → **97–98%** | 8.3 / 33 / 58 → 16.2 / 17 / 25 | 5.7 / 38 → 6.4 / 15 | 71 → 78 |
| Start, the window's own size (636 × 1336) | 100% → 100% | 8.3 / 9.7 / 18–25 → 8.3 / 8.4 / 17 | 4.8 / 17 → 5.5 / 14 | 116 → 119 |
| Start at 4× (it holds 1.12–1.15×) | 94% → **100%** | 8.3 / 25 / 33–35 → 8.3 / 16.7 / 18–25 | 4.8 / 27 → 5.4 / 16 | 102 → 112 |

- **Picture target (95% on time in all three views): met in Start and Street, missed by one point in Chaser** (94% in both runs).
- **Movement target: met.** Flying debris, moving vehicles, trees and poles move in every drawn frame. The sim's own states still come 24–42 times a second, 11 at 4×; that is slice C's.
- **More even, not faster on a 120 Hz screen.** Chaser and Street used to draw 51 and 62% of their frames at 120 a second and stall in between; now it is 13 and 42%, and nearly all the others come at 60. The
  grids' work, which fell on one frame in three, is in every frame, and with it a frame often no longer fits into 8.3 ms. On a 60 Hz screen there is only the gain.
- Load time (2.4–2.5 s) and graphics memory (249 MB) are unchanged.

**What was built, and what each step gave** (one run of the frame test after each step, with its profile on but for the debris row, so a point or two between rows means nothing):

| Step | Start | Chaser | Street | What it was |
|---|---|---|---|---|
| Slice A | 95–96% | 71–73% | 77% | |
| Only what changed is sent (REND-38), the card's name asked for once (REND-39) | 99% | 80% | 88% | houses, typed buildings, trees, poles, vehicles, detailed houses, flying pieces |
| Debris and moving bodies in every frame (REND-40) | 98% | 80% | 87% | drawn between the sim's two latest states, one state late, as the tornado is |
| The storm's grids in parts (STORM-19) | 97% | 91% | 95% | the same layers, spread over the frames until the next rebuild |
| Lying debris left alone (REND-40), hidden dust and funnel too (REND-41), edges smoothed once (REND-42) | 100% | 94% | 97% | |
| The ground track in rows (REND-43) | 100% | 93% | 98% | not in the plan: found by looking at what the page did during each long frame. The worst frame fell from 58 ms to 26 |

- **Debris and walls.** Between two states a piece is drawn on the straight way from one to the other. Where that way would lead through a wall, roof or slab, it keeps to one of the sim's own
  two places instead and changes over at once. In REND-40's test over a town with an EF4 there is no crossing; without the rule there were 239 of a piece's corner. 404 of 404 pieces away from houses move in every frame, 1,187 of 1,317 at one.
- **Nothing in a draw may ask the graphics card anything.** The first version of the ground track's rows used three.js's own function for it, which asks for five settings each time; every answer
  waits until the card has caught up. The Chaser view fell to 38%. The card's name (slice A) was the same thing.
- **Caught by looking in the app, not by a test:** with the storm switched off the screen was black after REND-42. Fixed; the test now checks the cause.

**Not built, and why:**

- **Shaders before they are needed.** Three are made during a whole pass through the town, the longest frame at one of them is 33 ms. Nothing to gain while the storm plays. The first switch from the storm to
  the plain view takes 0.7 s (19 shaders), once, at a click, as before.
- **What is behind the camera.** In the Chaser view, the only one below the target, the whole town is in front of the camera, so it would save nothing. In the Street view two thirds of the houses are out of sight, but it is
  on target, and splitting every layer into parts that can be left out costs draw calls on the main thread in all views. Worth another look in B3, for slow graphics cards.

**What the Chaser view costs now** (each part off and on in the app, ms of a fully drawn frame of about 32): the cloud 6.7, the storm's grids 5.1, the tornado 2.9, trees 2.1, houses 1.8, poles and vehicles 1.1; typed
buildings and rain nothing measurable. It is the graphics card now, no longer the main thread: of its 117 frames over 18.5 ms in the two runs, 25 came after a busy main thread (of slice
A's 660, 640). Closing the last point takes a cheaper picture, which is B2's and the user's to judge.

**Recommended for B2,** in this order, until Chaser is at 95% with something to spare: (1) far houses and trees drawn in simpler shapes: beyond a few km a house is 2–3 pixels high and is still drawn with all its parts, inside
walls and bolts too; a good part of the 3.9 ms the two cost there, and it should hardly show; (2) the storm's grids rebuilt less often in views from far away (part of 5.1 ms); (3) fewer cloud rays (6.7 ms), the most
visible of the three.

**Found on the way, not part of this slice:** a tree top that snaps off without becoming a heavy body is stopped at 90° by `toppleAngle` while its resting angle is
larger, so it hangs level at the height of the break and is placed again at every draw (`src/render/trees.ts`).

### Slice B2, step 1: simpler far-off houses and trees (2026-12-24)

Spec 06 v1.48 (REND-44, REND-45, decisions 25 and 26). The user compared old and new pictures and kept both changes.

| Chaser view, EF4 at 150 s, 1920 × 1080 | Triangles (all passes) | A fully drawn frame: average / median |
|---|---|---|
| Before | 7.1 million | 25.6 / 24.2 ms |
| Houses in fewer boxes (REND-44, same picture) | 4.9 | 24.6 / 23.3 |
| And far houses and trees in simpler shapes (REND-45) | 3.6 | 22.3 / 21.4 |

- **Frame test** (one run, against B1's two): Chaser 62–63 → 75 frames a second; frames over 20 ms 4–5% → 0.7%; 95th percentile 18–25 → 18.2 ms. **On time (18 ms) stays at 94%:** about 5% of the frames
  now miss the limit by less than 1 ms instead of by a whole refresh. Street 96% (97–98% before; its frames over 20 ms are as rare, 0.4%), 78 → 82 frames a second. Start 100%.
- **The picture:** in the Chaser view 800 of 2 million pixels differ by more than 8 of 255 levels (43 flicker anyway). The hardest case, storm off and the camera just past the limit: 25,000 (1.2%), mostly tree
  crowns, at the same overall brightness. Close up, houses in fewer boxes differ in 83 pixels, where surfaces nearly touch.
- **Still open for Chaser's last point** (done in step 2): the storm's grids less often from afar, then fewer cloud rays.
- **The storm keeps its speed:** Chaser and Street at real time, Start 0.98× (0.98–1.00× before), 4× 1.09× (1.08–1.15×). No `bench:*` of the physics: nothing in `src/sim` or `src/core` changed.

### Slice B2, step 2: clouds and tornado recalculated less often (2026-12-24)

Spec 11 v2.8 (STORM-19, STORM-30; BL-034 and BL-039 closed). The user asked for the clouds, and whether anything else was in the way; compared old and new, moving; and kept both changes.

**What the storm costs in Chaser,** by switching one part off at a time (frames drawn back to back, ms of 12.8): the cloud's rays 4.6; the clouds' grids and the tornado's own grid together 4.0. The rays make the picture; the grids mostly
repeated work on a cloud that had hardly moved. So the grids now wait until the cloud could have moved 8 m instead of 2, and the tornado's until its air could have moved half a cell instead of every frame.

| Frame test, one run each | On time (18 ms) | Frames a second | Frames over 20 ms |
|---|---|---|---|
| Chaser | 94.0 → 100% | 75 → 97 | 10 of 1,497 → 0 of 1,948 |
| Street | 95.7 → 100% | 82 → 107 | 6 of 1,644 → 1 of 2,160 |
| Start | 99.7 → 100% | 118 → 120 | 0 → 0 |
| Start, 4× | 99.9 → 100% | 119 → 120 | 0 → 0 |

- **A frame's work:** Chaser 12.8 → 9.4 ms, at 4× 19.5 → 13.1; close to the tornado 12.4 → 8.8.
- **The picture:** under a dark storm at most 0.01% of the pixels differ visibly. In sunlit cloud close to the tornado up to 0.7% do, as a slight, steady lag that moves as evenly as before; the tornado itself doesn't differ. How that was
  measured, and what was tried and dropped, is in Spec 11, "Grids rebuilt less often".
- **Found on the way, not part of this step:** after a lost graphics context the storm comes back looking different (BL-116).
- **The storm keeps its speed:** 1.00× real time in Start and Chaser, 0.99× in Street; at 4× the physics reaches 1.12× real time (1.09× before), as it is the physics that sets the pace there. No `bench:*` of the physics: nothing in `src/sim` or `src/core` changed.
- **B2's target is met** (Chaser 95% "with something to spare"), so fewer cloud rays and a painted backdrop are not needed on this machine. They stay in reserve for B3.

## Slice B3: slower laptops (2026-12-24)

**Decided by the user, 2026-12-24:** with a mouse too, the app may lower the quality by itself. It replaces the decision of 2026-12-14 (Spec 21, decisions 15 and 22). What was measured
for it comes first, then what was built.

**What each level costs** on the M5 at 1920 × 1080, Chaser, EF4 (blocks of frames back to back, processor and card together, two runs; the processor's part is about 2 ms at every level):

| | High | Medium | Low |
|---|---|---|---|
| ms a frame | 9.7, 9.2 | 7.5, 7.0 | 6.4, 5.7 |
| Street | 9.7 | 7.3 | 6.5 |
| Full screen (3024 × 1700; Medium and Low draw fewer pixels there) | 13.5 | 9.5 | 7.2 |
| Full screen, 900 m from the tornado | **19.8** | 10.3 | |

- **The levels make only the storm cheaper:** 5.2 ms at High, 2.0 at Low. The town costs the same (1.4 and 1.6), and so does the rest (about 2.5).
- **On a 1920 × 1080 screen without scaling the levels don't draw fewer pixels** (the cap is on the screen's pixel ratio, which is 1 there). Drawing Low at three quarters of the size would save only 0.6 ms more: not worth the blur.
- **How it looks:** Medium is hard to tell from High. Low has simpler trees up close and coarser cloud edges.

**Other laptops' graphics,** from one published test (3DMark Steel Nomad Light, Notebookcheck's figures): M5 5,084; Radeon 890M 3,294; Radeon 780M 2,816–3,196; Iris Xe (96 units, in a
mini PC) 1,283. That is 1.5, 1.6–1.8 and 4.0 times slower, not the 2–4 taken before. Scaled by that, the card's part of a Chaser frame. An estimate: another test's ratio, and no such laptop was measured.

| | High | Medium | Low |
|---|---|---|---|
| Radeon 890M, 780M | 11–17 ms: about 60 fps | 8–13 | 6–11 |
| Iris Xe | 29–38 ms: 26–35 fps | 20–29 ms: 35–49 fps | 17–24 ms: 41–59 fps |

**Quality is only half of it.** In the frame test after B2 a quarter of the frames keep the main thread busy for 11 ms or more: those that take in a new state of the sim. On a processor half as fast they take over 22 ms and are late at any level:
69–80% of frames would be on time at 1×, however fast the card is. And the physics would run in slow motion there, at about 0.55× (slice A). Both are slice C's and D's work, not the picture's.

**Built:** Spec 21 v1.10, MOB-20. Auto starts at High and steps down when the graphics card is what is too slow, never for a slow processor (a lower level would cost looks and gain nothing). It goes up only for a new storm or a
resized window. A level picked in the menu stays. The levels themselves are unchanged.

**Tried in the app,** on the M5, with the card overloaded by drawing far more pixels than the screen has:

| Case | Auto | Average frame |
|---|---|---|
| Chaser, 1920 × 1080 | stays at High | 8.3 ms |
| Chaser, 5400 × 3040 | Medium after 3 s, Low 10 s later | 27.5 → 20.3 → 16.0 ms |
| – then a new storm | tries Medium, back to Low after 4 s | |
| 900 m from the EF4, 3024 × 1700 (this Mac's full screen) | Medium | 22.4 → 17.4 ms |
| 900 m from the EF4, 5400 × 3040 (a card about 4 times slower) | Medium, then Low | 54 → 36 → 25 ms |
| Page held to 30 frames a second, as a browser saving power does | tries Medium, back to High after 4 s | 33.3 ms |
| 22 ms of extra work on the main thread in every frame | stays at High | 23.3 ms |

- **Trying it found two mistakes the first tests had missed.** It judged a step's gain against an average that reached back to before the picture turned slow, so a good step was taken back. And the main thread's time also holds its
  waiting for an overloaded card (6 ms at 640 × 360, 17 at 5400 × 3040), so a very slow card passed for a slow processor. Both have a test now.
- **A change of level costs one frame of about 50 ms.**
- **No benchmark was needed:** nothing is added to a step, and to a frame two clock readings (Spec 21, Cost).

- **Found on the way, not part of this step:** white beads along the edges of trees seen through the dust while the camera moves, at every level (BL-117).

Sources: Notebookcheck, [Apple M5 GPU](https://www.notebookcheck.net/Apple-M5-GPU-Benchmarks-and-Specs.1139076.0.html) and
[Radeon 890M analysis](https://www.notebookcheck.net/AMD-Zen-5-Strix-Point-iGPU-analysis-Radeon-890M-versus-Intel-Arc-Graphics-Apple-M3-and-Qualcomm-Adreno-X1-85.868475.0.html), read 2026-12-24.

## Slice C: less work, same results (2026-12-24)

Specs: 08 v1.25 (what a frame carries, the change log, SIM-19, SIM-20, SIM-11 extended), 17 v1.9 (TERR-32), 01 v3.8, 03 v2.17, 18 v1.14 (BENCH-14).

**The same run to the last bit:** all three scenes against `9f99440` (`npm run same`, new in this slice: two versions side by side, everything the sim holds and all that the mirror shows,
about a minute): `mixed-ef4` 12 s, `ef4-town` 16 s, `detail-core` 18 s.

**The figures** (`bench:ab -- 9f99440 --scene mixed-ef4`, two runs each, in turns):

| ms a step | Before | After | Budget |
|---|---|---|---|
| **Sim worker, all it does in the app** | 6.87 | **5.82** (−15%) | 4 |
| – the frame for the main thread and the recorder | 1.97 | 1.16 (−41%) | |
| – loose debris | 2.23 | 2.11 | |
| – damage (houses, typed buildings, trees, poles) | 1.96 | 2.03 | |
| – the rest (tracks, roughness, snapshot, hand-over) | 0.71 | 0.52 | |
| **Heavy-debris engine** | 5.11 | 5.14 | 4 |

Both threads are still over. All this slice had for the heavy engine was its repeated reads (below), which weren't worth a change. The detail zone wasn't timed: nothing of it was changed but the wind formula and what it is sent.

**What was built,** in order of what it saves:

- **A frame for the main thread carries only what changed** (SIM-11). It used to go through every part of every building to see. A log of changes says which buildings to look at, and every part has its own number.
  A closest approach is worked out when someone asks, from the storm's path.
- **The roughness field is updated only where a change can reach** (TERR-32, BL-018), once in 2 s of an EF4 pass: 60 → 10 ms once the code is warm, 55 → 30 for a run's first few. More than half of it was the ground's scars, read again whenever wind touched a tile; now only when
  a cell's state changes.
- **The wind over the field** takes one power instead of two: 12–14% less time a call, on every thread.
- **Not twice:** the town was built twice at startup (0.3–0.5 s) and the snapshot twice a step. The engines' hand-over reads the same log of changes (SIM-20); houses near a point are found by number, not by a text key.

**A town of 4 times the area** (SIM-19; four mixed towns side by side, the default tornado through one of them, ms a step):

| | One town | Four | |
|---|---|---|---|
| Step, all on one thread | 11.55 | 14.68 | **+27%**, target 10% |
| – damage | 2.40 | 5.12 | twice |
| – loose debris | 1.51 | 1.61 | |
| – heavy engine | 7.15 | 7.30 | |
| Frame, packed, copied and received | 1.29 | 1.75 | **+36%**, target 10% |

Neither is met. (These run through the test runner, slower than the benchmark: only the ratios count.) Loose debris and the heavy engine follow the storm. The damage checks don't: every building is worked out at every damage step, wherever the storm is. The rule meant to skip far ones waits for 1 Pa of
pressure drop, and this tornado still has that 8 km out (the EF4 wedge 16 km). Skipping them changes last digits (the highest wind each has seen, the pressure leaking in), so it is D4's first item.
The user's rule for it is written there: a building waits until wind and pressure together could break its weakest part.
**The frame's part isn't explained.** It carries only what changed, and left without the peak winds, the one thing in it that grows with the town, it costs no less. Runs differ by 0.5 ms a frame. Cold memory after a walk over
15,000 buildings is a guess; D4 takes that walk away, so measure it again then.

**Tried or measured, and not built:**

| What | Why not |
|---|---|
| Looking up only the buildings near the storm | no rule that changes nothing exists (above) |
| Looking up only the recorder's sites near the storm | its walks cost 0.01 ms a step |
| A typed building's openings worked out only when something may fail | 0.02 ms a step |
| Sending only the changed part of the roughness field | the whole field copies in 0.9 ms, once in 2 s, and 35–47% of it changes each time |
| Reading each body once in the heavy engine (BL-014) | all such reads are 2.2% of the pass, those made twice under 1% |
| Sharing the scans between the two load solves of a detailed house | the whole load check is 4.9% of that scene, sharing would save under 1%. The records of D3 are the way |
| Fast-forward's hand-over (lead 8) | slice A found both workers full at 4×, and both are still over their budget. Not measured again |

- **The first four-town test was wrong, not the sim:** the copies' typed buildings kept the places their wind is sampled at, so all four towns were damaged alike and the heavy engine tripled. The test now fails if
  anything in the other three is hurt.

**In the app** (`tornado-sim-alt`, the default EF4): over the mixed town, restarted, over the houses-only town, and over the mixed town again. Damage, debris and the inspector as before, a restart leaves nothing of the last storm, no console
errors. Asked for 4×, it ran at 1.7–2.1× with the core in the mixed town.

**For slice D:** the damage checks (D4) are what the size target waits for, and with loose debris what the sim's worker still has to lose 1.8 ms from. The heavy engine has 1.1 ms to lose.

## Slice D: cheaper physics (from 2026-12-24)

Against `5bf07d7`, always.

**Where it ended** (`bench:ab` against `5bf07d7`, three runs each in turns, 2026-12-24; ms a 1/120 s step on the M5, each thread's budget 4):

| Scene | Sim's worker | Heavy engine | Slowest detail engine |
|---|---|---|---|
| EF4 over the mixed town | 5.55 → **3.86** | 4.85 → **3.80** | |
| Detail zone, core passage | 3.72 → **2.65** | 1.46 → **1.13** | 5.86 → **3.75** |
| EF4 over the houses-only town (new code only, two runs) | **2.95** | **2.08** | |

Every thread is inside its budget in every scene, by 3 to 6% where it is tightest. The whole step: 9.29 → 7.17 ms in the mixed town (−23%), 16.29 → 10.73 in the detail zone's scene (−34%).
The tests with a time limit pass: VEH-05 (3.87 of 4 ms) and BLDG-15 (sim 3.89, heavy 3.87), which failed at slice A, STR-30 (7.2 of 16) and HSE-13 (11.7 of 16).

**The same storm** (`compare`, 16 seeds in each scene, the final code): inside every limit. One figure moved by more than chance: the mean peak wind at buildings in the detail zone's scene, by 0.02 mph of 38 (limit 0.19), because a waiting
building's peak is filled in at its next look. The largest shifts after it: the detailed houses lose 5% fewer connections (limit 12.5%, chance about 4%), and light pieces lie 0.1 to 0.8 m nearer of 16 to 18 (limit 1.1 to 1.3).

**Checked once at the end:** the fast suite (1,000 tests) and the trace; nothing through a building or a slab in 30 s of an EF4 over three detail spots in both towns, in a 20 s town pass, and with level 2 houses (IMP-17, IMP-19, IMP-31, HSE-12);
the detailed houses' calibration (STR-24, all ten degrees); poles, vehicles and trees against their published data (UTIL-03, VEH-04, SIM-18, TREE-04, DEB-24, IMP-20). What still fails failed before: VEH-03 (BL-083), TREE-05 (BL-045), HSE-09 at DOD 10 (BL-050), STR-14 (BL-055).
- *VEH-03 misses a second figure now:* 18% of vehicles moved beside EF1–2 houses on its two seeds, 23% before, 28% surveyed. Over the 16 seeds above as many vehicles move as before, so most likely chance (BL-083).
- *IMP-31's check was wrong once, not the sim:* the library gave 2.3 cm for a panel 0.9 cm into a slab's edge, and either answer when the panel moved by a micrometer. The check asks again now (Spec 10 v0.30).

**In the app** (`tornado-sim-alt`, the default EF4 over the mixed town, then over the houses-only town): damage, debris, readout and radar as before, no console errors. Asked for 4×, it ran at 1.6–2.2× with the core in the mixed town and 1.3–1.9× in the
houses-only one: no faster than slice C's look, though the threads take a third less. The Claude window was covered, and macOS holds a covered page back (it drew one frame a second until that was worked around), so this isn't a
measurement. **For the profiling slice:** the speed held at 4× with the window in view, and if it is still under 2×, what the threads wait for.

### D1: the tools

- *`npm run bench:detail`* (BENCH-15): recorded input for the detail zone, 96 s for old and new code. Both replays also give the 95th percentile and the worst step.
- *`npm run compare`* (BENCH-16): the same storms with 8 seeds, old against new, with the limits in Spec 18 v1.15. They were set from the old code against itself (the tornado started 1 and 2 mm aside) and committed before the first
  change was tried. Chance alone passes both scenes. It found two impossible values in the old code: BL-118 and BL-119.
- *What the heavy engine's bodies do* (`bench:heavy -- --count`), below.

| ms a step, on recorded input | Average | 95% of steps under | Worst step |
|---|---|---|---|
| Heavy engine | 5.32 | 6.23 | 14.8 |
| Detail zone, the slowest engine | 4.75 | 6.03 | 10.3 to 16.3 |

The detail zone's own engines take 4.63, 3.86, 0.62 and 0. Slice A's 6.13 was the same scene inside the whole benchmark. By part, all engines together: the physics library 3.12, light pieces 2.67, wind loads on pieces 0.84, connection loads 0.77,
clearing 0.51, groups 0.46, results 0.35, events 0.21, the town 0.17.

**What the heavy engine's bodies do** (a step, over 1,200 steps): 1,243 in it, 143 asleep, 1,099 awake.

| Of the awake | Bodies |
|---|---|
| Touch nothing | 414, of them 178 above 10 m and 37 above the tallest building |
| Touch only something fixed / only each other / both | 308 / 137 / 240 |
| Swept along their path | 359 |
| Slower than 3 m/s | 507 |
| Trees and poles on a hinge | 22, of them 8 touching nothing |

3,349 pairs are checked for contact, and 1,738 of them don't touch. Of the 321 touches between two bodies, 24 (7%) have both above 10 m: not rare, which speaks against D2's second item as planned.

### D4, first item: buildings and trees wait for their wind

A building is looked at only when wind and pressure together could break the weakest part it has left (Spec 03 v2.18, Spec 22 v1.19: the user's rule). Trees wait longer and their full load is worked out far less often (Spec 15 v1.21).

| ms a physics step, EF4 over the mixed town, old and new in turn | Before | Now |
|---|---|---|
| Houses and typed buildings | 1.24 | 0.80 |
| Trees | 0.71 | 0.43 |
| Poles | 0.05 | 0.04 |
| Damage in all | 2.00 | 1.27 |

- *Looks at buildings:* 3,800 a damage step before, about 800 now. A third of those left are in the band of the suction vortices, where the wind changes too fast for any wait.
- *The same storm:* with buildings waiting or not, all 72,663 failures in 35 s of the EF4 pass come at the same steps, in the same order. Peak winds differ by at most 0.23 mph and inside pressures by at most 0.17 Pa. Parked vehicles set off
  at the same steps too. A run isn't the same to the last bit, since the peaks and pressures differ in the last digits, so it went through the comparison over 8 seeds: inside every limit in both scenes.
- *Found on the way:* the calm screen took a fence as square to the wind whichever way it ran, so 450 houses with one run of fence left were worked out in full at every step (fixed, no result changes).
- *What wakes them* (DMG-19): the row in the table above, each with its test.
- *A town of 4 times the area* (SIM-19): a step costs 8% more (9.63 → 10.41 ms with the heavy engine in line), inside the 10% (27% before). A frame costs 13% more (1.30 → 1.47 ms; 36% before): not yet.

### D2: the heavy engine

| ms a physics step, on recorded input | Before | Now |
|---|---|---|
| All (in the whole benchmark: 4.85 → 3.80) | 4.81 | 4.05 |
| 95% of steps under | 5.26 | 4.85 |
| Worst step | 13.3 | 9.9 |
| The physics library's own step | 3.37 | 2.41 |

At 1,414 bodies before and 1,474 now: the paths differ, so the numbers do too.

Built:
- *Falling trees* (Spec 15 v1.22, TREE-22): 6 solver rounds more for a hinged tree instead of 16, and a stop where it lands. With fewer rounds alone the trees shivered and stayed awake.
- *Building parts out of reach* (Spec 04 v3.16, DEB-54): of about 17,000 wall bays, roof cells and floors built around the pieces, 11,000 can't be reached by any before the next look. They are out of the library's world until one could.
- *Full sweeps only above 40 m/s* (Spec 04 v3.16, DEB-55), by houses too: 1,600 random throws at up to 120 m/s, none through, with the sweep or without.

What the comparison over seeds caught: the first version moved 5% more parked cars (754 against 718, the limit is 29). Two causes. A parked car didn't count as something that needs the wall beside it, so a hit pushed it into the house (37 cm in the test
that now covers it). And the wind's push held for a second step moved more of them. The first is fixed, the second is out. Now 731, inside the limit, as is everything else in both scenes.

Tried and dropped, each under 3% of the thread:
- The wind's push on a flying piece held for a second step: 0.1 ms less in one place, as much more in others.
- Pieces still in balance on a roof retired early; lists of the buildings round each body; three solver iterations for four (about 2%).

Left out of the plan, after the count:
- *Pieces high in the air meeting nothing:* 7% of the hits between two pieces happen up there, and only 37 of 1,099 awake bodies are above the tallest building.
- *A higher weight for what counts as heavy:* hardly any of these pieces is under 80 kg.

### D3: the detail zone

| ms a physics step, the slowest engine | Before | Now |
|---|---|---|
| On recorded input | 4.76 | 3.06 |
| In the whole benchmark | 5.86 | 3.75 |
| The physics library's own step, on recorded input | 1.45 | 0.87 |
| Light pieces, on recorded input | 1.81 | 1.03 |

Built (Spec 09 v0.26 and v0.27):
- *A loose chunk is a few boxes, not fifty* (STR-41): sheets that tile a roof slope are one box, and so are the shingles on them, a whole window's shards, and a gable's frame. Loose boxes went from 2,600 to about 1,400. The library had checked 18,600 pairs
  of boxes to find 1,070 that touch, most of them parts of the same chunk. The shape is the same to 2.5 cm, the mass the same, and a hit still loads the parts it struck.
  The first version put a whole landing on the one part nearest its middle; over 16 seeds the detailed houses then lost 9% fewer connections. Shared out by area (v0.27) it is 5%, of which chance is about 4.
- *A light piece that can't move is at rest* (STR-42): of 885 moving light pieces 457 were stopped at every step, and 96% of those didn't move at all: shingles pressed to a wall by the wind.
- *A house's loads wait until something in it could fail* (STR-43): the same results to the last bit, two in three load solutions saved.

Found on the way and fixed: a quarter of the stuck pieces hung in the air. Their turning ran into something, and the whole step was taken back, fall included, for good.

*The same storm:* inside every limit over 8 seeds in both scenes. The calibration of the detailed houses (STR-24, 20 minutes) passes at all ten damage levels, the highest too, which failed before (250 mph; 258 before; the limit is 253: BL-050).
Level 2 houses, which only the lab uses, still miss that one level (260 mph, as before), and STR-14 still stops at its outdated precondition (BL-055).

Tried and dropped: building parts out of reach, as in the heavy engine (6% of the library's step at best); looking for what is in a light piece's way only when something is near (3%). Not needed: the wind on pieces every other step.

### D4, second item: the rest of the sim's worker

| ms a physics step, EF4 over the mixed town, by itself on a quiet machine | Slice C's end | After D4's first item | Now |
|---|---|---|---|
| Damage | 2.03 | 1.2 | 1.21 |
| Loose debris | 2.11 | 1.97 | 1.69 |
| Frame and recorder | 1.16 | about 1 | 0.66 |
| The rest | 0.52 | 0.32 | 0.32 |
| **Sim's worker** | **5.82** | about 4.5 | **3.89** (3.86 in the final benchmark) |

Built:
- *A leaner frame* (Spec 08 v1.27, SIM-11): about 100 ground tiles of 20 kB went to the page in every frame, and a flag for every settled piece. Now each tile goes at most every sixth time and each flag once. The storm is the same to the last bit.
- *Slow loose pieces every other step* (Spec 04 v3.17, DEB-56), as those far from the core already were: half of the loose pieces near the core move slower than 7.5 m/s. 0.3 ms a step.
- *Loose pieces lying on heavy ones* are looked up once a step, not for each piece: the same results.

**A town of 4 times the area** (SIM-19) now passes: a step costs 7% more (8.83 → 9.48 ms with the heavy engine in line), a frame 5% less (0.59 → 0.56 ms), against 10%.

*The same storm:* inside every limit in both scenes, over 16 seeds each.

Tried or measured, and not built:
- *Shared wind for loose pieces* (BL-019, what this item was meant to be): the wind at loose pieces is 2–3% of this thread now, so sharing it could save less than the 3% a change must gain.
- *A piece with room round it not looking at buildings until it could reach one:* the same results, but it saved 38% of the looks for 18% more of another kind: about 3%.
- *Friction of a slow sliding piece worked out in two halves:* no nearer to stepping it every time (12 seeds, three kinds of piece, three winds).

## Slice F: profiling (2026-12-27)

From `2f69b2c`. All figures on the M5, the machine otherwise idle, the page in view.

### What the phase came to

`bench:ab` against `phase-13-done`, three runs each in turns; ms a 1/120 s step. The old code can't tell its threads apart nor run the mixed town's scene, so its figures by thread are slice A's.

| Scene | What | `phase-13-done` | Now | Change |
|---|---|---|---|---|
| EF4 over the mixed town | sim's worker | 7.06 | **3.99** | −43% |
| | heavy engine | 5.22 | **3.97** | −24% |
| | all of the step | 10.27 | 7.41 | −28% |
| Detail zone, core passage | slowest detail engine | 6.13 | **3.69** | −40% |
| | sim's worker | 5.03 | 2.71 | −46% |
| | heavy engine | 1.53 | 1.17 | −24% |
| | all of the step, side by side | 16.92 | 10.67 | −37% |
| EF4 over the houses-only town | sim's worker | 5.90 | 3.05 | −48% |
| | heavy engine | 3.06 | 2.17 | −29% |
| | all of the step, side by side | 6.68 | 4.78 | −28% |

No section of any scene is slower than at the phase's start. The mixed town's two threads are at their limit: slice D's run gave 3.86 and 3.80 for the same code, so the runs differ by up to 4%, and that is all the room there is. **Whatever the next
phase adds to either has to buy its cost back at once.** `bench/baseline.json` is saved from this code (`46168ce`), the first with the mixed town in it: everything got faster in this phase, and the old one (2026-12-16) would let the next phase lose it again.
Against that old one a single line is slower, "other" in the houses-only town, 0.24 → 0.32 ms: Phase 13's tracks and terrain, which came after it (0.48 at the phase's start).

**The picture** (`bench:frames`, final code, page in view, 1920 × 1080 at High, 120 Hz screen; ms):

| View | Median | 95% under | Worst | On time | Main thread |
|---|---|---|---|---|---|
| Start | 8.3 | 8.3 | 16.7 | 100% | 5.6 |
| Chaser | 8.3 | 16.7 | 17.7 | 100% | 8.0 |
| Street | 8.3 | 16.7 | 17.7 | 100% | 7.3 |
| Start, the window's own size | 8.3 | 9.3 | 25.0 | 100% | 5.7 |
| Start, 4× asked: held 1.49× (1.57× before this slice) | 8.3 | 9.3 | 16.7 | 100% | 4.5 |

First picture after 2.1 s. The window was covered for the first run's lead-in, before anything was measured.

### What holds 4× back

With timers in every thread of the app (a copy of it; the published code has none):

- **The heavy engine.** It is busy 99% of the time, and 96–100% of the sim's advances end because it lags. The sim's worker is busy 84%, the page 88% before this slice and 79% now.
- **It is a quarter to a third slower in the app than alone:** 5.0 ms a step against 3.8–4.0. This Mac has four fast cores, and at 4× the page, the heavy engine, the sim, the radar, the browser's drawing and the screen's together want 4.1 to 4.3.
- **It goes by how much is drawn:** nothing drawn 2.42× (the engine then needs 3.35 ms), 60 frames a second 1.79–1.86×, the usual 120 frames 1.6–1.7×. Without the radar 1.68×: nothing.
- **Slice E wouldn't help:** what it would move to other cores is the sim's worker's, which isn't what lags, and there is no fast core to move it to.
- What would: 60 frames a second while the storm can't keep up (visible on a 120 Hz screen, so it was the user's decision, and they kept the smooth picture: BL-121), a heavy engine 16% cheaper (nothing cheap found), or a heavy engine on two cores (BL-123).

### Hotspots

| Thread | Largest shares |
|---|---|
| Page, 4×, 7.6 ms a frame before this slice | flying pieces kept out of walls 1.9 ms, the storm's layer and passes 1.5, where each body is drawn 1.5, leaves 0.9, pieces' instances 0.8, frames received 0.5, buildings 0.4, trees 0.3 |
| Heavy engine, mixed town | the library's step 47% (finding contacts 1.0 ms of the 2.2, solving 0.7, sweeps 0.2, islands 0.15), looking for buildings near 10%, our own loop over the bodies 7%, parked vehicles 4%, path checks 4%, wind loads 3% |
| Sim's worker, mixed town | loose debris 39%, buildings 15%, trees 8%, the frame 5%, ground track 4.5%, clearing memory 4.6%; of all of it 11% is working out the wind |
| Detail zone, slowest engine | the library's step 28%, light pieces 23%, wind loads 12%, keeping pieces out of walls 7%, loose chunks' checks 7%, houses' loads 7%, contact forces 5% |

### What was built

| | Estimate | Confirmed | Results |
|---|---|---|---|
| Moving bodies drawn by their row in the sim's list; a leaf's wind every 0.05 s (`05c3c4d`: REND-46, TREE-17) | page 30–45% less work a frame, 4× 0–8% faster | replayed without a picture 3.5 → 2.2 ms (−36%); **in the app 7.6 → 6.6 ms a frame (−13%), and 4× no faster** (1.66 and 1.68× before, 1.60 and 1.66× after: within what runs differ by) | pieces the same to the last digit; leaves fly within a few cm |
| A loose chunk's check asks the load-path solver only for what fails (`46168ce`: STR-04) | detail zone 2–4% | **4.8%** on recorded input | the same to the last pose and hit |

The first estimate was too high for the app, probably because the page shares cores and memory with five busy threads there. `npm run same` against `2f69b2c`:
the first 12 s of all three scenes the same to the last bit; the detail zone's whole core passage is the same in the replay above. `verify:fast` passes (1,006 tests).

### Tried and dropped

- *The heavy engine looking for buildings near every third or fourth step, not every second:* the look got cheaper, but more building parts stayed in the library's world: 0.5 and 1.8% slower.
- *That look on flat arrays, a tree's box handed in once:* the same results, 0.4%.
- *The library's bookkeeping of objects switched off:* it already is.
- *A shorter look-ahead for contacts:* goes by speed already, so its floor of 0.5 m costs nothing.
- *The recorder's wind samples:* 4.5% of the sim's worker, within REP-15's 5% and already thinned out.
- *A circle round sliding buildings before their boxes are tested* when a piece is drawn: no gain that could be measured.

Larger ones are in the backlog with their estimates, all deferred by the user (2026-12-27): BL-122 (our own build of the library), BL-123 (the heavy engine on two cores), BL-124 (placing flying pieces on the graphics card, if a mid-range laptop falls short).

### Two traps in measuring

- **A covered page calls itself visible.** The browser drew 3 to 4 frames a second, or held the page back for minutes, and the frame test's guard didn't notice. *Fixed 2026-12-27 (BL-125, Spec 18 v1.17):*
  such a run doesn't count any more. The rule is built on what was seen; no covered run was recorded to try it on.
- **The browser's sampled profile misses most of the page's time:** 3.0 of 7.8 ms a frame, where timers and the system's own sampler found about 90%. The figures above are from timers. *Since
  BL-125 the report says how much it found:* 37 to 48% in this phase's fifteen profiles.

## Validation

2026-12-27, once, at `a128365`, on branch `validate-phase-14`; nothing in `src` changed. Every check with its reason and figures: `docs/backlog.md`, "Phase 14 validation run".

**What ran:** all four parts of `npm run verify`; slice D's comparison again with eight new seeds; eleven storms with every wait against looking at every step, and how late a wait makes a failure, exactly; a whole storm with a new seed, watched and
through the page's mirror; three detail spots with seeds 2 to 5, here and at `phase-13-done`; two more town passes; the lab's replay over 24 seeds on both versions.

| | Result |
|---|---|
| **No new pass-through** | **Yes.** In the town nothing goes through a building. In the detail zone light pieces do, as often as at `phase-13-done`: 12 pieces in 12 runs of 30 s, there 11 (BL-132, high; the tests run seed 1 only, which is clean). |
| **No criterion that passed at `phase-13-done` fails** | **No: one does.** TERR-24, the ground track's share of the physics step: 3.77 and 3.99% of 3.5%, there 2.59%. The track costs the same as before (0.29 ms a step, there 0.28); the step got a third cheaper (BL-135). |
| `typecheck`, `trace` | Pass; 543 criteria, none without a test. |
| `test` | 1,068 of 1,078 pass. |
| `test:timing` | 9 of 12 pass. |
| The same storms as before slice D | Yes, every figure within the limits set beforehand; heavy pieces' far distance is 7% shorter, a small real effect. One impossible hit in 16 passes (BL-130). |
| Waiting | A few failures come 1/30 s late, in detailed houses up to 0.1 s; no building ends up different in an ordinary storm (BL-127, BL-131). After a change of settings in mid-storm trees and poles can be late by more (BL-128). |
| A whole storm | Nothing through a building, nothing heavy hanging, mass 100.000%, no alarm; the same run twice, and the page shows what the sim holds. |

**What still fails, and since when:**

| Test | Since |
|---|---|
| TUN-06, TUN-08 (BL-054), DMG-15 (BL-049), HSE-09 at DOD 10 (BL-050), STR-14 (BL-055), TREE-05 (BL-045), DEB-12/16's time limit (BL-056) | before Phase 13 |
| VEH-03 (BL-083) | Phase 13 |
| LAB-14 (BL-022) | Phase 13's last fixes: it passed at that phase's validation and fails at `phase-13-done` |
| VEH-05 and BLDG-15 (BL-134) | Phase 13; now 4.20 to 4.38 and 4.13 to 4.35 of 4 ms (5.22 and 7.06 at the phase's start). Slice F measured them just under |
| **TERR-24 (BL-135)** | **Phase 14** |

**New in the backlog:** BL-127 to BL-135, all decided by the user on 2026-12-27. Accepted, each still to be written into its spec: BL-127 (Spec 03), BL-129 (Spec 17), BL-131 (Spec 09), BL-134 (Spec 18) and BL-135 (Spec 19, TERR-24's limit
in ms). Deferred: BL-128, BL-130, BL-132 and BL-133. Nothing found here is to be fixed before the sign-off; BL-126, from slice B1, is.

## After validation: the fixes (2026-12-27)

The user decided on BL-132 twice that evening: "defer" in validation's session, then here, a minute later, to fix the floors now and leave the walls. The later one holds.

- **Pieces through the upper floors of two-story homes (BL-132, its floors):** `9b71c63`, Spec 10 v0.31, IMP-34. The 12 storms validation ran (three spots, seeds 2 to 5) again: nothing through a floor, 4 light pieces through a wall. The four pass-through
  tests pass (IMP-17, IMP-19, IMP-31, HSE-12). No benchmark: no objects and no work per step added.
- **The snapped tree top (BL-126):** `df4865e`, Spec 15 v1.24, TREE-23. Drawing only, so no benchmark. It hardly ever showed: every top broken in an EF4 pass over the town is heavy enough for a body.
- **Accepted items written into the specs:** `98cf311`. The three speed tests that failed pass with the accepted limits: the ground track 0.264 ms a step of 0.37, the sim's worker 4.22 and the heavy engine 4.18 of 4.4 (budget 4).
- **Found on the way:** what probably takes pieces through walls, noted at BL-132: a piece stuck in a wall is pushed up to 40 cm outward in one step, whichever side it came from. Deferred with it.

## The demo walk (2026-12-27)

Claude, in the app's browser pane on the M5, at `2d99543`: the default EF4 over the mixed town from start to rope-out, once more over a detail spot, then an EF2 and the houses-only town. No page errors.

| Step | Result |
|---|---|
| 1. Smooth frames | Start view 99.1–99.8% on time, Chaser 99.9%, a street beside the core two minutes in 86–93% (BL-137). Real time held in all three |
| 2. Fast-forward | 4× while the storm spins up, 2.4–3.1× as it reaches the town, 1.64–1.65× with the core in the mixed town. The slow-motion line shows. The houses-only town was only run at the start of a storm |
| 3. From afar | From high over the town's edge with the storm off, and from the Chaser: as approved |
| 4. The same storm | Mobile home park, shopping strip, hospital and elementary school looked at once the storm was over: damage as in Phase 13's demo. The cards of a wrecked house, one far off, a car and a pole open; the pole's says "peak 0 mph" (BL-138). The report opens: EF4, 200 mph |
| 5. Detailed houses | Nothing through a floor seen, and pieces on the ground and on roofs lie flat. **Light sheets hang on walls after the wind has gone (BL-136)** |
| 6. Trees and heavy pieces | Lie still |
| 7. Again | Restart, another strength, the other town and back: no damage, debris or moved cars left over |

**The hanging sheets, measured** (30 s of an EF4 over a spot, then 6 s without wind; one seed): light pieces over 0.3 m up that only something at their side holds.

| Spot | `phase-13-done` | At the walk (`2d99543`) | Fixed |
|---|---|---|---|
| Beside the mobile home park | 164 of 588 | 331 of 743 | 0 of 734 |
| Beside the shops | 1 of 18 | 122 of 201 | 0 of 11 |

So the fault is older than this phase, and slice D's rule that a stuck piece rests at once (STR-42) made it much more common. Validation's check took a wall at a piece's side for something that holds it.

**The fix** (BL-136, the user's choice, 2026-12-27; built 2026-12-28; Spec 09 v0.31, STR-44). A wall at a piece's side holds it up only while the wind's push times friction carries its weight; otherwise it slides down. It took three changes: the look
at a resting piece weighs the wind's push; a piece that slides goes the rest of its step along the wall (before, touching one lost it the whole step, its fall too); and a house isn't frozen while the wind alone holds one of its pieces up.
- Ten more storms over the mixed town (three spots, seeds 2 to 5): 0 to 5 pieces left at a wall's side each; five over the houses-only town: 3 to 9. Nearly all of them are caught in something.
- Through walls and roofs: 1 of the 12 mixed storms has any, and 1 of the 5 houses-only ones (before: 3 of 12, and 2 of 5). The two light ones in the mixed storm weren't sliding: `keepClear` pushed them through (BL-132, parked). The one in the houses-only storm wasn't traced.
- **One validation test fails with it** (IMP-17, IMP-31, SIM-18: `homes`, houses-only town, seed 1): a falling tree pushes a pile of rubble into the ground. That fault is older, and the same at the commit before in a direct test; this storm now runs into it.
  Deferred by the user (2026-12-28, BL-139), so the full `npm run verify` fails on this one test until it is fixed.
- Cost: the detail engines 7.6% slower in the core's passage (`bench:detail`; limit 10%), because more pieces move; no difference in the two minutes after it.
