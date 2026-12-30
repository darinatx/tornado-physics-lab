# Spec 18 — Benchmark

Status: Approved (v1.24) — Phase 6 slice D (CLAUDE.md rule 9); v1.13–v1.18: Phase 14; v1.19: Phase 15; v1.20–v1.23: Phase 16. Scenes fixed by the user: an EF4 pass
over the houses-only town, the 12-house detail-zone core passage and, since v1.13, the same EF4 pass over the mixed town
(the user's OK, 2026-12-23); adding one needs the user's OK.

## Purpose

Measure how fast the physics runs, the same way every time, so a change can see what it cost
and the profiling pass can confirm its gains. `npm run bench` runs three seeded scenes and reports
ms per physics step, in total and by subsystem, against a saved baseline. *(v1.13)* `npm run bench:frames` measures the picture:
how evenly the app draws the same storm.

## Model

### Scenes

Each scene is a fixed sim setup: seed, tornado parameters, start point and window. The tornado
is mature from the start (no spin-up) and placed so its core reaches the scene's focus point,
the town centre (0, 0), at `arriveS` = 25 s. The sim runs a warm-up of 15 s (debris builds up
as the core approaches, as in a real pass), then the **measured window** of 20 s, which
centres the core passage (t = 15 to 35 s).

| ID | What | Seed | Tornado | Engines |
|---|---|---|---|---|
| `ef4-town` | EF4 town pass | 1 | EF4 preset (`ef4-wedge`), mature from t = 0 | component model, heavy debris in-process |
| `detail-core` | 12-house detail-zone core passage | 1 | default tornado, mature from t = 0 | as `ef4-town`, plus the detail zone at (0, 0) in-process, its rows split over four engines run one after the other *(v1.13; one engine before)* |
| `mixed-ef4` *(v1.13)* | EF4 pass over the mixed town, the town the app opens on | 1 | as `ef4-town` | as `ef4-town` |

All engines run in-process on one thread, so every millisecond is counted once, in the section
that spends it, and runs don't depend on worker scheduling. (The app runs the detail zone and
heavy debris in workers; the bench measures the work itself.)

### What it measures

A read-only timing hook in the sim loop (`SimConfig.timing`) adds wall-clock time per section
of each physics step:

- **damage**: component-house damage, including the debris it spawns;
- **debris**: the light-debris step;
- **heavy**: the heavy-debris engine (rigid bodies);
- **detail**: the detail zone (sending a step, running it, applying its results);
- **total**: the whole step and the detail results applied after it; **other** = total minus
  the four sections (the loop, snapshots, stand-ins, town hits).

*(v1.13)* Three more figures, beside the sections and not in their sum, so that totals still compare with older results. They
put the work on the thread that does it in the app:

- **handover**: the part of *heavy* and *detail* that the sim's own thread does (looking for what changed in the town, sending a step, applying
  the results);
- **app**: what the app's sim worker does after the steps and no scene had measured: the storm recorder (Spec 16), and packing and copying the frame
  for the main thread (Spec 08 v1.11), once per 1/60 s;
- **slowest**: of the detail zone's four engines, the one that takes longest in each step, averaged over the steps. The sim waits for that one.

The report gives, per scene, ms per physics step for each (mean over the window), the steps
measured, and context counts at the end: flying and resting debris, heavy bodies, damaged
houses, detailed houses. A **fingerprint** of the final state (damage histogram, debris stats,
every house's DOD, detail poses) shows whether the physics is the same as another run's.

### Built like the app

The scenes run as the app's code runs (v1.2): `npm run bench` and `bench:ab` bundle the engine
with esbuild the way Vite builds the app (ES2022, no `keepNames`) and run each scene's run in its
own Node process. Run through `tsx`, every closure created in a hot loop went through a
`__name` call (`keepNames`), which cost about a quarter of `ef4-town`'s step and isn't in the app.
The unit tests still run the scenes in-process (BENCH-01 to BENCH-03).

### Runs and noise

Each scene runs `--runs` times (default 2) and each figure is the minimum over the runs. The
minimum is the standard robust estimate for timing: noise only ever adds time.

### Baseline and comparison

`npm run bench -- --save` writes `bench/baseline.json`: the report plus the commit, date,
machine (CPU model, cores) and Node version. A plain `npm run bench` compares against it: for
each scene and section, the change in ms per step and in percent. A figure is **flagged** when
it is more than 10% slower *and* more than 0.05 ms per step slower (below that it is noise).
When the fingerprint differs from the baseline's, the report says the physics changed (expected
after a model change; the timing still compares the same scene). A different machine is
reported too, since timings only compare on one machine.

When to run which: the table in CLAUDE.md, rule 9 (v1.12). A slowdown is fixed in the slice unless the
user accepts it; update the baseline only for an accepted, explained slowdown, or at the end of a phase's profiling slice (v1.16),
so that the next phase is held to the speed this one reached.

### One engine by itself (v1.8, v1.15)

`npm run bench:heavy -- [ref]` times a change to the heavy-debris engine in a minute or two, without running the sim around it. The
messages the engine got in `ef4-town`'s pass over the mixed town are recorded once at the base commit (kept in the temporary folder,
some 100 MB) and played through the base's engine and the working tree's, alternating. It reports ms per physics step over the last 6.7 s, in
all and by part, the minimum over the runs (default 2), and whether both gave the same results. It is for
trying optimizations, and measures the cost of a change to that engine alone (v1.12). It can't see a change to the sim around it: the
A/B runs below do.

*(v1.15)* `npm run bench:detail -- [ref]` does the same for the detail zone: `detail-core`'s whole window with its four engines, one after the other (some 460 MB). Its figure
is the slowest engine's of each step, as in the budget, and each engine's own; its parts are all engines' together.

Both also give the time 95% of the steps stay under and the worst step: a building coming apart is a peak that an average hides. Each step counts with its least time over the runs, so what else the machine did
drops out. `--from <commit>` plays the input recorded at another commit, so that a slice's changes are all tried on the same one.

`npm run bench:heavy -- --count` prints what the awake bodies do instead: how many touch nothing, something fixed, or each other, how high, how slow, and of which kind.

### Results that may shift (v1.15)

A change that alters a result by a hair sends every later piece on another path, so two versions can't be compared piece by piece. `npm run compare -- <ref>` compares what a survey, or someone
watching, would notice: the same short storms with 8 seeds (2 to 9: not the benchmark's own), at the base and in the working tree.

- **Chance.** The base runs twice, the second time with the tornado started 1 mm aside. Between those two nothing differs but chance. The new code's run is held against the mean of the two, seed by seed, and the scatter
  of those differences over the seeds says how far chance alone carries their mean (its standard error).
- **Windows.** `mixed-ef4`: the scene's first 8 s, in which the core goes over the edge of the town. `detail-core`: 10 s, starting 6 s before the core reaches the detailed houses. More seeds say more than longer storms.
- **The verdict.** Each figure has a limit on how far its mean may move, set before the first change was tried and never loosened to let one through. Beyond it the change fails. A shift that is
  inside the limit but more than chance (3.5 standard errors) passes, is printed as such, and goes in the phase doc. An impossible value (Spec 08 SIM-18) fails it too, unless the base shows the same kind: that is
  a bug of its own, for the backlog.
- **Always against the commit the slice started from,** not the last change, so small shifts can't add up unseen.

The limits (2026-12-24, from the base `5bf07d7` against its twins; each is about three times what chance alone moves the mean):

| Figure | Before, `mixed-ef4` / `detail-core` | Chance alone (standard error) | Limit |
|---|---|---|---|
| houses: mean degree of damage | 1.16 / 0.66 | 0.00 / 0.00 | 1%, at least 0.01 |
| houses: damaged at all | 1,199 / 978 | 1.8 / 2.2 | 1% |
| houses: roof gone or worse | 235 / 124 | 1.5 / 1.3 | 4% |
| houses: destroyed | 42 / 18 | 0.26 / 0.24 | 5%, at least 1 |
| trees down | 952 / 519 | 0.4 / 0.2 | 1% |
| survey's top speed (mph) | 183 / 170 | 3.2 / 1.5 | 6% |
| heavy pieces landed | 644 / 340 | 7.4 / 4.3 | 5% |
| heavy pieces: middle distance (m) | 20.8 / 22.1 | 0.39 / 0.41 | 6% |
| heavy pieces: far distance (m, 9 of 10 nearer) | 56.6 / 37.1 | 2.4 / 0.86 | 12.5% |
| light pieces: middle distance (m) | 18.2 / 16.1 | 0.41 / 0.23 | 7% |
| hits on buildings | 48,521 / 61,615 | 244 / 624 | 3.5% |
| hits that broke or pierced something | 524 / 699 | 9.8 / 20 | 9% |
| buildings hit | 700 / 807 | 3.3 / 2.9 | 2% |
| peak wind at buildings, mean (mph) | 48.9 / 37.8 | 0.00 / 0.00 | 0.5% |
| pressure inside buildings, mean (Pa) | 408 / 173 | 0.06 / 0.08 | 1% |
| typed buildings: mean degree of damage | 4.59 / – | 0.02 / – | 2% |
| typed buildings: damaged at all | 234 / – | 0.4 / – | 1% |
| poles damaged | 84 / – | 0.7 / – | 4% |
| vehicles moved | 718 / – | 6.2 / – | 4% |
| vehicles: mean distance (m) | 2.14 / – | 0.06 / – | 10% |
| detailed houses: mean degree of damage | – / 3.81 | – / 0.08 | 7% |
| detailed houses: connections failed | – / 1,889 | – / 77 | 12.5% |

Heavy pieces are those of 40 kg and more. A figure not in the table has 5%.

Three storms run at once. The base's runs are kept, so a later try runs the new code only: under 2 minutes a scene.

### A/B runs

`npm run bench:ab -- [ref]` measures one change fairly: the scenes at a base commit (default:
`HEAD` when `src` has uncommitted changes, else `HEAD~1`) and at the working tree, on the same
machine in the same session. The base runs in a detached worktree outside the repo with its own
code. Runs are interleaved and alternate which goes first (A B, B A, …) so drift in the
machine's load hits both; each figure is the minimum over the runs (default 3). The report is
the comparison above with the base in place of the baseline, plus the load average at each
run's start; when it passed a quarter of the cores the report warns that small changes are
noise. This is the measure of the cost of a change outside the heavy engine, with `--scene` when it touches one scene only, and of
a phase's (CLAUDE.md, rule 9).

### The same run (v1.14)

`npm run same -- [ref]` answers whether a change that should change nothing did: one scene (`--scene`, default `mixed-ef4`) runs through host and mirror at the
base commit (as for A/B runs) and in the working tree, side by side, and everything the sim holds and the mirror shows is hashed at regular times
(`--seconds` 12, `--every` 1). It says "the same run, to the last bit" or gives the first time and the parts that differ: buildings, peak winds,
closest approaches, pressures inside, pieces, trees, poles, vehicles, detailed houses, ground track, roughness. *(v1.24)* Of a building's losses it takes the kinds of part of which some are gone, so a kind a change adds is no difference by itself. It isn't timed, so it can share the machine. The
base's hashes are kept, so a second try runs one version only. The benchmark's fingerprint covers less and tells only that something differs.

### The frame test (v1.13)

`npm run bench:frames [-- ref]` measures how evenly the app draws. It builds the app as it is published, with the test switched on by a build
flag (the published site doesn't have it), serves it on this machine and prints an address. The page opened there runs by itself, sends its figures back
and the command ends. With a `ref`, both versions are built and run in turns (A B, B A). In Claude Code's browser pane it is started as `frame-test` (or `frame-test-passes`) from
`.claude/launch.json`: the pane lets a worker start another worker only on servers it started itself, and without the heavy-debris worker the storm stands still.

- **The storm** is `mixed-ef4`'s: seed, tornado, start point and window (t = 15 to 35 s), at 1×, with the mature Classic storm above it. It
  passes the same way each time because the start is fixed (Spec 08, SIM-16). Up to 3 s before the window it runs at 4×, or as fast as the machine
  manages; then the camera is set and it goes on at the window's speed. The cloud base is the storm's own, as in the app (1,200 m for Classic).
- **The picture** is High, 1920 × 1080 pixels whatever the window's size, the panels as the app opens. One more run at the window's own size
  is for information.
- **Three cameras,** one run each, held still: *Start view* and *Chaser* (Spec 11's two), and *Street*, 12 m over a street 250 m beside the
  track, looking across it at the core's passage: the most buildings, vehicles and debris at close range.
- **What is reported,** per camera: the time between frames (median, 95th percentile, worst, and the share of frames on time, at
  most 18 ms: 16.7 and the timer's jitter); the main thread's time per frame, with the sim's messages; draw calls and triangles; the speed the sim held; and
  how many new states of the sim reached the screen per second. The tornado and its dust are smoothed between two of them (Spec 06, REND-26); debris, trees, vehicles and
  buildings aren't, so that is how often they really move, however many frames are drawn.
- **A run counts only if the page was in view all along.** Browsers slow hidden pages down. A run that was hidden, even for a moment, is thrown away and says so.
  *(v1.17)* A page behind another window may still call itself visible while the browser holds its frames back, so a run is thrown away too when that shows: frames 0.2 s or more apart with the page's own thread idle for over half of each gap,
  for 1 s or more on end. One long frame is a stutter and counts, and so do long frames in which the thread was working (a slow machine). It can't tell a covered page from a graphics card that draws fewer than 5 frames a second.
- **`--profile` says how much it missed** *(v1.17)*: beside the browser's samples it prints the time a frame that the test's own timers found on that thread. The sampler can miss most of it (it found 37 to 48% in
  Phase 14's fifteen profiles), and then its list is a hint, not a measure.
- **Fast-forward:** one more run of the Start view at 4×, for the speed held.
- **What a pass costs** (`--passes`): the pass is switched off in alternating blocks of 2 s while the storm runs, and the frames of the two kinds of block are
  compared. Each frame then waits until the graphics card has drawn it, so that a pass shows its cost in frames that are on time anyway; the figures are
  the processor's and the card's time together. The storm's passes are measured from the Start view, and from the Street view what the town's parts cost
  (houses, typed buildings, trees, poles with vehicles, debris, dust): bringing them up to date and drawing them. Timing passes one by one isn't used: on a
  Mac, Chrome charges one pass's work to another (Phase 11).
- **Load and memory:** the time from opening the page to its first picture, and the memory of all the page's threads and of its textures at the end.
- **Another town** (`--town large:1`, v1.22): the same storm over a generated town (Spec 24), from the three cameras and two more: *Above*, 100 m over the city 3 km south of the town's middle, looking across it at the storm and on to the
  horizon; and *Moves*, which stands there, turns by 120° in a quarter of a second once a second, and every third time is at another place kilometres away instead. It shows what a turn or a jump costs, in the worst frame and the share on time. It
  also prints how many tiles are held and what their buffers take.
- **Some cameras only** (`--views chaser,above`, v1.20), for trying things out in under a minute a camera; `--town large:1 --passes` switches the town's tiles off in every second block, so what they cost is measured in one run.

It goes through the queue with `--timed`. `frameBench()` (Spec 11, STORM-14) is replaced by it: that one paused the sim, when the storm's grids aren't being
rebuilt, and never cleared its samples between two measurements.

### Tests with a time limit (v1.13)

A test that fails when something takes too long is in a file named `*.timing.test.ts` in `tests/validation`. `npm run test:timing` runs those files one at
a time, with nothing beside them, and through the queue with `--timed`. `npm run test` leaves them out, and `npm run verify` runs them after
the rest. They are: VEH-05, BLDG-15, STR-30, HSE-13, LAB-11, TUN-10, TERR-13's limits in ms, TERR-24, RADAR-11, REP-15, SIM-19, TOWN-18 and TOWN-24. IMP-13 goes with them: it
runs out of time when others run beside it (BL-003). They have their own configuration (`vitest.timing.config.ts`), so one of them alone is
`npm run test:timing -- tests/validation/<file>.timing.test.ts`.

### Taking turns (v1.10)

Several sessions, each in its own worktree, work on one machine. `npm run queue` keeps their heavy runs in line, first come,
first served: two at once at most, and a timed one alone, so that its times can be trusted.

```
npm run queue -- --label "BL-053 LAB-10" -- npx vitest run tests/validation/structure-lab.test.ts -t LAB-10
npm run queue -- --timed --label "BL-053 bench" -- npm run bench:ab -- origin/main
npm run queue -- status      # who is running, who is waiting
npm run queue -- log         # the last 30 runs
```

- **What goes through it:** every `bench*`, `verify`, `verify:fast`, `test`, `test:fast`, anything in `tests/validation`, the storm,
  lab and detail-zone scripts, and anything else over about 30 s of a full core. Not the typecheck, `trace` or one or two
  small unit test files; and not the dev server, which would hold the turn until it's closed.
- **Two untimed runs go at once.** Two full test suites (`verify`, `verify:fast`, `test`, `test:fast`) don't: each takes every
  core, and side by side they time out. The queue sees that from the command. Nobody is overtaken: whoever is first in
  line and can't start yet holds up the rest, so a timed run always gets its turn.
- **`--timed`** is for every `bench*` and any test with a limit in ms or in speed. It runs alone. Once it's its turn it waits, 3 minutes at
  most, until the processor is at least 75% idle (the A/B run's busy-machine limit, a quarter of the cores). If that
  doesn't happen it runs anyway and says NOT QUIET: its times then prove nothing. (Idle time is read on macOS only;
  elsewhere it says it wasn't checked.)
- **A turn may hold several untimed runs side by side** (`-- bash -c 'a & b & wait'`), three at most: with two turns at once that
  is six, on the reference machine's ten cores. Keep it under about 10 minutes where the work can be split, so that others get in between.
- **The command's output and exit code pass through.** A run started from inside a turn goes straight ahead.
- **Nothing has to be cleaned up.** A turn is a lock the operating system holds for the process, so a waiter or a run that
  crashes or is stopped gives up its place by itself. If only the wrapper is killed, the turn lasts until what it started ends.
- The line is kept in the repo's shared git folder, so all worktrees of one clone share it.

It can't stop a session that doesn't use it (CLAUDE.md rule 10 asks for it), and it doesn't see a storm open in the browser.

### Unit tests stay short (v1.11)

`verify:fast` runs on every pull request, so what its tests cost is everybody's wait. A unit test proves its criterion with
the least storm that shows it:

- **A small core over the town from the first step** (80 to 100 m, `tUp: 0`, a start point beside the houses) instead of a preset
  arriving from outside. What a storm costs goes with the houses in its core: six seconds of the EF4 preset's 300 m core
  over the town took 36 s of processor time, and of an 80 m one 10 s.
- **A town that is only read is built once per file** (`sharedTown`, `tests/towns.ts`): building one takes about a second.
- **One run for the tests that read the same one**, made when the first of them asks.
- **`noTrack` (`tests/helpers.ts`) where only the wind is read:** without buildings, the ground damage track (Spec 19) is more than
  half of a run. INST-05 checks that the tornado is the same without it. It isn't for runs with a town, whose
  roughness reads the track.
- **`check` instead of `expect` in a loop over a grid.** An `expect` costs about 5 µs whatever it compares; some loops made
  millions.
- **Limits in ms or in speed go in a `tests/validation/*.timing.test.ts`** (above). Files running side by side skew them, on GitHub's shared machines most of
  all. (TERR-13's ratio stays: it times both sides in turn, five times over.)

A test that needs more than about 15 s alone on the reference machine goes in `tests/validation` too, if the user agrees:
pull requests no longer check it there.

### Budgets

Each scene's spend is checked against a budget per thread it runs on in the app, in ms per
1/120 s step **on the reference machine** (the baseline's, an Apple M5). Spec 00's mid-range
laptop is taken as half as fast, so each budget is half what that laptop may spend:

| Group | Figures *(v1.13)* | Budget | Why |
|---|---|---|---|
| sim | damage + debris + other + handover + app | 4 | the sim worker (Spec 08 v1.11) at real time with half of each step spare |
| heavy | heavy, less its handover | 4 | the heavy-debris worker at real time with half of each step spare |
| detail | slowest | 4 | the detail zone at real time on the laptop's workers, which run its engines side by side |

Up to v1.12 the sim's group was damage + debris + other, heavy's was all of *heavy*, and detail's all of *detail*: every row of houses added up as if one
thread ran them. The sim's group is stricter now, the other two are nearer the app. The report shows both ways of counting until Phase 14 is closed.

The main thread only draws and applies the sim's frames (Spec 08 v1.11); that cost is measured
in the browser, against 3 ms of each 16.7 ms frame here (6 ms on the mid-range laptop), the
rest for rendering. (v1.2's 1.5 ms main-thread group held the town's damage and debris while
they ran on the main thread.)

The report shows each group's spend against its budget. Budgets are the performance work's
targets: a section over budget can't get more expensive (CLAUDE.md rule 9), and the
performance slices bring it under.

## Interface

```ts
// src/sim/types.ts
interface StepTiming { steps; total; damage; debris; heavy; detail: number }   // ms, accumulated
SimConfig.timing?: StepTiming;

// src/bench/bench.ts
const BENCH_SCENES: readonly BenchScene[];                       // src/bench/scenes.ts since v1.13: the frame test reads them in the browser
function runScene(scene: BenchScene, o?: { warmupS?; measureS?; timing?; multiVortex?; lofting?; engines?: number; app?: boolean }): SceneResult;
interface Beside { handover; heavyEngine; app; slowest: number }  // SceneResult.beside (v1.13): ms per step, outside the total
function runBench(o?: { runs?: number; scenes?: string[] }): BenchReport;
function compareReports(base: BenchReport, now: BenchReport): Comparison;

function minOfRuns(runs: SceneResult[]): SceneResult;          // min per section; same fingerprint
const BENCH_BUDGET: Record<"sim" | "heavy" | "detail", { of(sections, beside): number; before: sections; ms }>;
function budgetUse(r: BenchReport, way?: "now" | "before"): BudgetUse[];   // per scene and group: ms, budget, over

// src/ui/frameTest.ts (v1.13): the frame test's schedule and statistics (pure), and its page
interface FrameRun { view; size; speed: number; pass?; frames: { t: number; interval: number; main: number }[]; hidden: boolean; calls; triangles; simS; realS; updates: number }
function frameSchedule(passes: boolean): PlannedRun[];
function frameStats(r: FrameRun): FrameStats | null;             // null: the page was hidden, the run doesn't count
function passCost(r: FrameRun): PassCost | null;                 // --passes: a frame with the pass, without it, and the difference
// src/render/renderer.ts: SimRenderer.testing (a fixed picture size, draw counts, waiting for the card, leaving a part out), for this test only

// scripts/bench.ts     →  npm run bench [-- --save] [--runs N] [--scene id]
// scripts/bench-frames.ts → npm run bench:frames [-- ref] [--passes]
// scripts/bench-ab.ts  →  npm run bench:ab [-- ref] [--runs N] [--scene id]
// scripts/bench-engine.ts → npm run bench:heavy | bench:detail [-- ref] [--runs N] [--from ref] [--count]
// src/bench/compare.ts (v1.15): the comparison's windows and limits, and its verdict (pure)
function judge(base: Figures[], twin: Figures[], now: Figures[]): { rows: CompareRow[]; passed: boolean };   // one entry a seed
// scripts/compare-runs.ts → npm run compare [-- ref] [--scene id] [--seeds 2-9] [--chance]
// scripts/same-run.ts  →  npm run same [-- ref] [--scene id] [--seconds N] [--every N]
// scripts/queue.py     →  npm run queue -- [--timed] --label <text> -- <command> | status | log
```

## Parameters

| Name | Unit | Value | Note |
|---|---|---|---|
| arrival | s | 25 | core at the focus point |
| warm-up / window | s | 15 / 20 | window centred on the passage |
| runs | – | 2 | minimum over runs |
| flag threshold | % / ms per step | 10 / 0.05 | CLAUDE.md rule 9; noise floor |
| A/B runs | – | 3 | interleaved, alternating order |
| busy-machine warning | load average | > cores / 4 | |
| quiet machine (`--timed`) | % idle / s | 75 / 180 | at least this idle, waited for at most this long |
| untimed runs at once | – | 2 | see Taking turns |
| budgets (sim / heavy / detail) | ms per step | 4 / 4 / 4 | reference machine; see Budgets |
| main thread (browser) | ms per frame | 3 | applying frames and drawing's share; see Budgets |
| detail engines | – | 4 | what a laptop with 8 cores has left beside the page, the sim, heavy debris and the radar |
| comparison: seeds | – | 2 to 9 | 8; v1.15 |
| comparison: windows | s | 8 / 10 | `mixed-ef4` / `detail-core`; v1.15 |
| comparison: more than chance | standard errors | 3.5 | Student's t, 7 degrees of freedom, 1% two-sided |
| frame test: picture | pixels | 1920 × 1080 | Spec 11's reference size |
| frame test: on time | ms | 18 | one 60 Hz frame and the timer's jitter |
| frame test: blocks | s | 2 | `--passes`; Phase 11's length; the first 0.3 s of each is left out |

## Acceptance criteria

- **BENCH-01**: There are exactly three scenes, `ef4-town`, `detail-core` and *(v1.13)* `mixed-ef4`, with fixed seeds and
  parameters; running a scene twice gives the same fingerprint.
- **BENCH-02**: The timing hook changes no physics: a scene run with and without timing gives
  the same fingerprint.
- **BENCH-03**: A scene's result has the steps in its window (window ÷ dt), ms per step for
  total, damage, debris, heavy, detail and other, each ≥ 0, with the sections summing to the
  total; `detail-core` has detailed houses and `ef4-town` has none.
- **BENCH-04**: The comparison gives each scene's and section's change in ms and percent, flags
  exactly the figures more than 10% and more than 0.05 ms per step slower, and reports a
  changed fingerprint or machine.
- **BENCH-05**: `--save` writes a baseline with the report, commit, date, machine and Node
  version, and reading it back gives the same report.

- **BENCH-06**: Each scene's spend is reported per budget group (*(v1.13)* sim = damage + debris + other + handover + app, heavy less
  its handover, and the slowest detail engine where the scene has a detail zone), with its budget and whether it is over.
- **BENCH-07**: A/B runs of a scene combine as the minimum per section and are refused if their
  fingerprints differ; the A/B run interleaves the two checkouts, alternating which goes first,
  and compares them like a baseline.
- **BENCH-08** *(v1.8)*: The messages one pass sends to the heavy engine, recorded once, give the same poses and hits
  each time they are played through it, with one fingerprint for them all; it differs when the messages do.
- **BENCH-09** *(v1.10)*: Runs that go through the queue start in the order they joined, two at once at most; a timed run overlaps
  no other, and two full test suites never overlap; a run's output and exit code pass through; a waiter that is killed doesn't hold up the ones behind it, and a run that is stopped takes what it started
  with it and frees the turn.

- **BENCH-10** *(v1.13)*: `mixed-ef4` runs `ef4-town`'s storm over the mixed town, with typed buildings, vehicles and poles in it. The other two scenes
  keep their fingerprints, `detail-core` with four engines as with one.
- **BENCH-11** *(v1.13)*: The frame test's storm is `mixed-ef4`'s, and its cameras (the moving one's way too, *v1.20*), picture size and window are fixed. From a list of frames it gives the median, 95th
  percentile, worst and share on time; a run in which the page was hidden, or its frames held back as behind another window *(v1.17)*, gives nothing, and one with stutters or a busy thread
  gives its figures. A profile gives the share of the thread's time it found *(v1.17)*. Two runs of one version differ by at most 10% in
  the median and the 95th percentile (checked on the reference machine when it is built; a wider spread is recorded, and no smaller gain claimed). *Checked 2026-12-24, 80 minutes apart:* within 1%
  in all five runs, and the main thread's 95th percentile within 4%. The worst frame differs by up to 20%.
- **BENCH-12** *(v1.13)*: *handover*, *app* and *slowest* are at least 0 and outside the total; *handover* is at most heavy + detail; *slowest* is at most
  *detail*, and 0 without a detail zone.
- **BENCH-13** *(v1.13)*: Every validation test with a limit in ms or in speed is in a `*.timing.test.ts` file; `npm run test` runs none of them, and `npm run verify` runs
  them last, one file at a time.
- **BENCH-14** *(v1.14)*: The same-run check finds two runs of one seed the same, and a difference in the last digit of one building's peak wind or inside
  pressure or of one piece's position in the part that has it, and in no other.
- **BENCH-15** *(v1.15)*: The messages one passage sends to the detail zone's engines, recorded once, give the same poses, failures and hits each time they are played through them, with one fingerprint; it differs when the
  messages do. The slowest engine of each step is at most all of them together.
- **BENCH-16** *(v1.15)*: The comparison passes a figure that moves by less than its limit, and says when that is more than chance; it fails one that moves further. The new run is held against the mean of the
  base's two. A run compared with its own code passes with every figure unchanged.

*(v1.5, Phase 12)* The two scenes are unchanged (the user fixed them). They keep their straight,
fixed-start passes (Spec 08, SIM-16) and run with the storm's ground winds and debris lofting on,
so their cost is measured. Both tornadoes are multi-vortex (WIND-28: the EF4 wedge fully, 4
suction vortices; the detail-zone scene's default tornado partly), so the scenes measure
multi-vortex mode's cost too; no extra benchmark is needed.

## Simplifications / out of scope

- The scenes are physics only; the picture has its own test *(v1.13)*. The mobile
  frame (Spec 21) is measured on the device in the browser, not as a bench scene.
- In-process engines: what a message costs to arrive isn't measured. Packing and copying the app's frame is *(v1.13, app)*.
- In the app every thread is slower than in the benchmark, by about a quarter for the heavy engine in the mixed town (Phase 14, slice A): the other threads and the graphics
  share the machine's caches and power. The budgets don't include that; the frame test's speed held does.
- The frame test can't run by itself on a server: it needs a real graphics card and a page in view. It isn't part of `verify`.
- What the threads cost each other when a machine has fewer cores than the app has threads shows only in the app: the frame test's speed held.
- Timings compare only on the same machine.
- *(v1.18)* Accepted (2026-12-27, the user; BL-134): in the EF4 pass over the mixed town the sim's worker and the heavy engine sit at their 4 ms, not below it: 3.80 to 4.38 ms from one run of
  the same code to the next. The budget stays 4 ms; the tests that watch it (VEH-05, BLDG-15) allow 10% over, 4.4 ms, for that spread. The larger ways to get under it are parked (BL-122, BL-123).
- *(v1.19)* Accepted (2026-12-28, the user; BL-142): with Phase 15's balanced wind the sim's worker takes all of its 4 ms in that pass: 4.09 ms measured side by side with the code before the phase (3.86), 3.96 in a
  run of its own. The weaker lift near the ground keeps 17% more loose pieces below 10 m, where they meet buildings, and checking those meetings is most of the difference. The budget and the tests' 10% stay as they are.

## Decisions

Made by Claude (CLAUDE.md rule 1).

1. **Mature from the start, placed to arrive at 25 s.** A full lifecycle would spend minutes of
   sim time before the core reaches town; this keeps the bench to a few minutes while the
   window still has a realistic debris load from the approach.
2. **Minimum over runs.** Noise is one-sided (other processes only add time).
3. **In-process, one detail engine** (four since v1.13, one after the other: decision 13). Comparable across machines with different core counts and
   matches STR-30's measurement.

4. **Budgets by thread, not by scene total.** What drops frames in the app is the busiest
   thread, so the budget follows the app's threads (main, heavy worker, detail workers).
5. **Reference machine at twice a mid-range laptop.** The bench runs on the maintainer's M5;
   measuring on a real mid-range laptop each slice isn't practical. The factor of two is a
   conservative estimate (single-thread scores), to be checked in the performance phase's
   60 fps test on a real one.
6. **Interleaved A/B over a saved baseline for a slice's cost.** A saved baseline goes stale as
   the machine's load and thermals change (Phase 11 slice B saw a 34-minute run against an
   11-minute one); two checkouts measured side by side see the same machine.
7. **Measure the bundle, not tsx.** Measured on `ef4-town` at 0cb8f1e: 9.35 ms per step under
   tsx, 7.06 bundled, same fingerprint. A bench that times the dev runner's overhead points the
   performance work at the wrong code.

8. **Rapier without finalizers (v1.6).** Its glue registers every vector it hands out with the garbage collector, tens of
   thousands a second; its API frees each at once, so nothing is left to finalize. `src/sim/rapier`
   loads it with that bookkeeping off. Same results; the only objects left live are the world's own, which
   `free` frees.

9. **One layout per record (v1.7).** The heavy engine's body records, and its stand-ins for the sim's pieces, are made with
   every field in place. Fields added as things happened gave them dozens of layouts, and each access in the step
   had to look its field up. That, one read saved per box and lengths that are only compared taken without `Math.hypot`'s overflow
   guard: 11% off the heavy step, the same results to the last bit (every pose of 1,620 recorded steps of the
   mixed town's EF4 pass).

10. **Look before clipping, and reuse what a step already worked out (v1.9).** Results stay the same to the last bit (both
    towns' EF4 pass, `detail-core`, and the recorded engine input). What changed:
    - A body that stays beyond one of a building's planes for the whole step, its size included, can't touch the
      building, so it is turned away before its path is clipped. The planes and the turn of the last house are kept.
    - A piece of debris has its later fields in place from the start and none is deleted. (Pieces had 11 layouts, and
      some were in V8's slow dictionary form.)
    - Lengths that are only compared skip `Math.hypot`; the gust's two factors are worked out once per step length;
      vehicles are looked up by number rather than by text; the engine's poses are written straight into the array it sends.

    Rejecting early is only safe when it can't lose a contact, so the test errs toward clipping by a small margin.

11. **A lock, not a coordinator (v1.10).** A session that hands out turns has to be awake, and can miss a crash. A file lock is held by
    the operating system, which frees it when the process ends. Node has no file locks, so the script is Python 3 (standard
    library only), which macOS's developer tools and CI's Linux both have. Nothing else in the project needs it.

12. **Two at once, not one (v1.10, the user).** One at a time left two thirds of the processor idle during a whole storm (one core
    each for its two copies) with nine runs in line. Two full suites together did fail: at a load of 40 one test file lost
    contact with the test runner.

13. **Budgets on what the app's threads do** (v1.13). *Detail* added up every row of houses and was read as three times over its budget; the app runs the rows
    side by side and waits for the slowest. The sim's group left out the recorder and the frame, which the app's sim worker does as well. Four engines, not the app's six: a
    laptop's other cores are busy. Everything new is outside the totals, so older results still compare.
14. **The frame test runs in a page someone has open** (v1.13), not in a browser started without a window: that one draws without the display's rhythm, and often
    without the real graphics card. Late frames are what is being measured.
15. **Limits on means over seeds, not on chance alone** (v1.15). "No more than chance explains" would let a large shift through if a figure scatters a lot, and would fail a shift of a thousandth in one that hardly scatters.
    So the limit is a size that a survey wouldn't notice, and chance only decides how many seeds it takes to see it. With 17 to 20 figures a scene, one false "more than chance" in every few comparisons is expected.
16. **A twin 1 mm aside** (v1.15). Seeds differ in their towns, so their scatter says nothing about chance in one town. A nudge that means nothing physically gives it directly.

## Changelog

- v1.24 (2026-12-30, Phase 16 slice E): the same-run check leaves out kinds of part of which nothing was lost: farm buildings added two, and every building's record then looked different. Approved.
- v1.23 (2026-12-30, Phase 16 slice D): a pass's core can get to another place than the town's middle (`BenchScene.focus`), for the timed checks of generated towns (TOWN-18 and TOWN-24). The three scenes are as before. **Cost:** none. Approved.
- v1.22 (2026-12-29, Phase 16 slice C): the frame test's city is a generated town (`--town large:1`); the look-only city and the four mixed towns have left the app. **Cost:** none. Approved.
- v1.21 (2026-12-28, Phase 16 slice A): another town is measured from all five cameras, moving too (BENCH-11). **Cost:** none in the app; that run takes 4 minutes instead of 1. Approved.
- v1.20 (2026-12-28, Phase 16 slice A): the frame test can run with the look-only city all round, from two cameras more, and with another town (BENCH-11). The plain test is unchanged, so its figures stay comparable. **Cost:** none in the app. Approved.
- v1.19 (2026-12-28, BL-142, accepted by the user): the sim's worker stands at its budget in the mixed town with the balanced wind (Simplifications). Text only: budgets, scenes and tests' limits unchanged. Approved.
- v1.18 (2026-12-27, BL-134, accepted by the user): the two tests of the threads' budgets in the mixed town allow 10% over 4 ms (Simplifications). Budgets and scenes unchanged. Approved.
- v1.17 (2026-12-27, Phase 14, BL-125): the frame test throws away a run whose frames the browser held back, though it called the page visible, and `--profile` prints how much of the thread's time it found (BENCH-11). **Cost:** none, it is worked
  out after a run from what was recorded. Approved.
- v1.16 (2026-12-27, Phase 14 slice F): a new baseline at the end of a phase's profiling slice, the first with the mixed town, because everything got faster in Phase 14; two traps of the frame test. No change to scenes, budgets or
  tools. Approved.
- v1.15 (2026-12-24, Phase 14 slice D): `npm run bench:detail`, recorded input for the detail zone (BENCH-15); 95% and worst step in both tools; the count of what the heavy engine's bodies do; `npm run compare`
  and its limits, set before any change that shifts results was tried (BENCH-16, decisions 15 and 16). Scenes and budgets unchanged. Approved.
- v1.14 (2026-12-24, Phase 14 slice C): `npm run same`, the check that a change leaves a run the same to the last bit (BENCH-14). Scenes and budgets unchanged. Approved.
- v1.13 (2026-12-24, Phase 14): the mixed town as a third scene (BENCH-10, the user's OK of 2026-12-23); the frame test (BENCH-11), in place of `frameBench()`; budgets on
  what the app's threads do (BENCH-06, BENCH-12, decision 13); tests with a time limit run by themselves (BENCH-13). Budgets' sizes unchanged. Approved.
- v1.12 (2026-12-24): which benchmark to run, and when, is a table in CLAUDE.md's rule 9, at the user's request: none for a change that adds no
  objects or work per step, the shortest run that covers it for one that does, the full one at a phase's end. Scenes and budgets unchanged. Approved.
- v1.11 (2026-12-23): how unit tests stay short, at the user's request. Scenes and budgets unchanged. Approved.
- v1.10 (2026-12-23): `npm run queue` (BENCH-09): heavy runs of all sessions take turns, at the user's request. Scenes and budgets unchanged. Approved.
- v1.9 (2026-12-23, Phase 13 slice P): cheaper hit tests, debris records and lookups, same results (decision 10). Scenes and budgets unchanged. Approved.
- v1.8 (2026-12-23, Phase 13): `bench:heavy` (BENCH-08), at the user's request to time the code on recorded input. Scenes and budgets unchanged. Approved.
- v1.7 (2026-12-23, Phase 13 slice D): the heavy engine's records have one layout (decision 9). Scenes and budgets unchanged. Approved.
- v1.6 (2026-12-22, Phase 13 slice D): Rapier loaded without finalizers (decision 8). Scenes and budgets unchanged. Approved.
- v1.5 (2026-12-18, Phase 12): the scenes run with the storm's ground winds and lofting on, straight tracks kept; both scenes' tornadoes are multi-vortex, so the scenes measure its cost.

- v1.4 (2026-12-11): `detail-core` runs the zone's 12 houses (Spec 09 v0.22, the user's choice);
  its numbers before this are for 30.
- v1.3 (2026-12-11): the sim runs in a worker (Spec 08 v1.11): the main-thread group becomes
  the sim worker's (4 ms per step); the main thread's frame-applying cost is measured in the
  browser against 3 ms a frame.
- v1.2 (2026-12-11): performance as a top priority (the user): per-thread budgets (BENCH-06) and
  the A/B run (BENCH-07, `npm run bench:ab`); scenes run as app-style bundles, one process
  per run (Decision 7). The baseline is re-saved on the bundle (timings 20–30% lower).

- v1.1 (2026-12-09): the mobile frame (Spec 21) is measured in the browser, not here.
- v1.0 (2026-11-26): initial version, approved (Phase 6 slice D).
