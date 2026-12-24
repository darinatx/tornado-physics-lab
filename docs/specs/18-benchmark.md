# Spec 18 — Benchmark

Status: Approved (v1.12) — Phase 6 slice D (CLAUDE.md rule 9). Scenes fixed by the user: two
only, an EF4 town pass and the 12-house detail-zone core passage; adding one needs the user's OK.

## Purpose

Measure how fast the physics runs, the same way every time, so a change can see what it cost
and the profiling pass can confirm its gains. `npm run bench` runs two seeded scenes and reports
ms per physics step, in total and by subsystem, against a saved baseline.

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
| `detail-core` | 12-house detail-zone core passage | 1 | default tornado, mature from t = 0 | as `ef4-town`, plus the detail zone at (0, 0) in-process with one engine (the STR-30 case) |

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
user accepts it; update the baseline only for an accepted, explained slowdown.

### The heavy engine by itself (v1.8)

`npm run bench:heavy -- [ref]` times a change to the heavy-debris engine in a minute or two, without running the sim around it. The
messages the engine got in `ef4-town`'s pass over the mixed town are recorded once at the base commit (kept in the temporary folder,
some 100 MB) and played through the base's engine and the working tree's, alternating. It reports ms per physics step over the last 6.7 s, in
all and by part, the minimum over the runs (default 2), and whether both gave the same results. It is for
trying optimizations, and measures the cost of a change to that engine alone (v1.12). It can't see a change to the sim around it: the
A/B runs below do.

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
- **Limits in ms or in speed go in `tests/validation`.** Files running side by side skew them, on GitHub's shared machines most of
  all. (TERR-13's ratio stays: it times both sides in turn, five times over.) `npm run verify` runs files side by side too, so a failure there counts once the test fails alone (`--timed`).

A test that needs more than about 15 s alone on the reference machine goes in `tests/validation` too, if the user agrees:
pull requests no longer check it there.

### Budgets

Each scene's spend is checked against a budget per thread it runs on in the app, in ms per
1/120 s step **on the reference machine** (the baseline's, an Apple M5). Spec 00's mid-range
laptop is taken as half as fast, so each budget is half what that laptop may spend:

| Group | Sections | Budget | Why |
|---|---|---|---|
| sim | damage + debris + other | 4 | the sim worker (Spec 08 v1.11) at real time with half of each step spare |
| heavy | heavy | 4 | the heavy-debris worker at real time with half of each step spare |
| detail | detail | 4 | the detail zone at real time on the laptop's workers (the bench runs one engine) |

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
const BENCH_SCENES: readonly BenchScene[];
function runScene(scene: BenchScene, o?: { warmupS?: number; measureS?: number; timing?: boolean }): SceneResult;
function runBench(o?: { runs?: number; scenes?: string[] }): BenchReport;
function compareReports(base: BenchReport, now: BenchReport): Comparison;

function minOfRuns(runs: SceneResult[]): SceneResult;          // min per section; same fingerprint
const BENCH_BUDGET: Record<"main" | "heavy" | "detail", { sections; ms }>;
function budgetUse(r: BenchReport): BudgetUse[];                 // per scene and group: ms, budget, over

// scripts/bench.ts     →  npm run bench [-- --save] [--runs N] [--scene id]
// scripts/bench-ab.ts  →  npm run bench:ab [-- ref] [--runs N] [--scene id]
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

## Acceptance criteria

- **BENCH-01**: There are exactly two scenes, `ef4-town` and `detail-core`, with fixed seeds and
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

- **BENCH-06**: Each scene's spend is reported per budget group (sim = damage + debris + other,
  heavy, and detail where the scene has a detail zone), with its budget and whether it is over;
  every section is in exactly one group.
- **BENCH-07**: A/B runs of a scene combine as the minimum per section and are refused if their
  fingerprints differ; the A/B run interleaves the two checkouts, alternating which goes first,
  and compares them like a baseline.
- **BENCH-08** *(v1.8)*: The messages one pass sends to the heavy engine, recorded once, give the same poses and hits
  each time they are played through it, with one fingerprint for them all; it differs when the messages do.
- **BENCH-09** *(v1.10)*: Runs that go through the queue start in the order they joined, two at once at most; a timed run overlaps
  no other, and two full test suites never overlap; a run's output and exit code pass through; a waiter that is killed doesn't hold up the ones behind it, and a run that is stopped takes what it started
  with it and frees the turn.

*(v1.5, Phase 12)* The two scenes are unchanged (the user fixed them). They keep their straight,
fixed-start passes (Spec 08, SIM-16) and run with the storm's ground winds and debris lofting on,
so their cost is measured. Both tornadoes are multi-vortex (WIND-28: the EF4 wedge fully, 4
suction vortices; the detail-zone scene's default tornado partly), so the scenes measure
multi-vortex mode's cost too; no extra benchmark is needed.

## Simplifications / out of scope

- Physics only: rendering is profiled in the browser (Phase loop, Verify and profile), not here. The mobile
  frame (Spec 21) is measured on the device in the browser, not as a bench scene.
- In-process engines: worker messaging cost isn't measured.
- Timings compare only on the same machine.

## Decisions

Made by Claude (CLAUDE.md rule 1).

1. **Mature from the start, placed to arrive at 25 s.** A full lifecycle would spend minutes of
   sim time before the core reaches town; this keeps the bench to a few minutes while the
   window still has a realistic debris load from the approach.
2. **Minimum over runs.** Noise is one-sided (other processes only add time).
3. **In-process, one detail engine.** Comparable across machines with different core counts and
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

## Changelog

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
