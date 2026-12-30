# Spec 08 — Simulation Loop

Status: Approved (v1.36) — v1.12–v1.17: the storm in the sim (Phase 12); v1.18–v1.19: typed buildings, poles and vehicles (Phase 13); v1.20–v1.23: the alarm for impossible values; v1.24: counts right at every step (BL-105, BL-106); v1.25: less work for the same run (Phase 14 slice C)

## Purpose

Advance the world in fixed physics steps independent of frame rate, own all simulation state,
and provide deterministic, replayable runs.

## Model

- **Fixed timestep:** physics runs at dt = 1/120 s. Each frame adds real elapsed time to an
  accumulator and runs as many steps as fit. Real elapsed time per frame is clamped to 0.25 s
  to avoid a "spiral of death" after a stall. The leftover fraction (alpha = accumulator / dt)
  is passed to the renderer for interpolation.
- **Time scale:** a sim-speed multiplier (0, 0.25, 0.5, 1, 2, 4) scales elapsed time before it
  enters the accumulator. 0 pauses.
- **Start position:** chosen so the full lifecycle path is centered on the map origin.
- **Tornado motion:** the center moves along a path, either a straight heading or a gentle
  curve (constant turn rate), at the translation speed. `TornadoState.velocity` is the path
  tangent × speed.
- **Lifecycle:** each step evaluates `lifecycle(t)` (Spec 01) to set vMax and rMax.
- **Randomness:** one seeded PRNG (mulberry32), owned by the sim. Nothing else may use
  `Math.random`.
- **World:** the sim owns the neighborhood (Spec 05). It's generated from the seed on reset and
  updated by the damage model (Spec 03) every 4th step. Snapshots carry a `damageVersion`
  counter and the DOD histogram (count of houses at each DOD), so the renderer and UI can tell
  when anything changed without the snapshot copying every house.
- **Debris:** the sim owns a seeded debris pool (Spec 04). Failures reported by the damage
  model spawn pieces; airborne pieces advance every step, and resting pieces are re-checked
  every 4th step. Snapshots carry the debris stats.
- **Snapshots:** after each step, an immutable `SimSnapshot` (time, tornado state) is made
  available to the renderer and UI.

- **Stopped (Spec 16):** `stop()` ends the run: no further physics steps run, whatever the
  time scale, and the last snapshot stays current, so the scene, camera, inspector and probe
  keep working on the frozen state. Only `reset` leaves it. Observers (`observe`) also get a
  `step` call after every physics step, once its snapshot is made (Spec 16's recorder). When
  the lifecycle ends, the app stops the run once its debris is down (Spec 16 v1.21) unless repeat is on; the loop itself only
  provides `stop`, so it stays free of UI settings.

- **Test area (validation):** a sim can be limited to the houses within a radius of a point
  (`area`), and the tornado can start at a given point (`start`) instead of halfway back along
  its path. With `tUp = 0` it is mature from the first step. Validation runs use this to pass a
  mature tornado over a small patch of houses without building or simulating the whole town.

- **Storm clock (v1.10, Spec 11):** the parent storm has its own clock (`src/sim/stormClock.ts`,
  storm minutes) beside the sim's. In the full life cycle it runs time-lapse until the tornado
  stage, starts the sim's tornado there, and then follows the sim's time 1:1 while the tornado
  runs; the sim's fixed timestep and its time scale are never changed by it (the storm clock
  reads the sim's time; it doesn't drive it). As the mature storm it follows the sim's tornado.
  The storm frame's heading (`src/sim/stormFrame.ts`) is taken from the tornado's track when it
  starts and held after (STORM-07, STORM-08, STORM-12).

### The sim in a worker (v1.11, Phase 11 slice P)

In the app the whole sim runs in a worker, so the main thread only draws (Spec 18's main-thread
budget). The heavy-debris engine is a worker it starts, as before. *(v1.30)* The app's storm starts no detail engine (Spec 09 v0.32); what is said
of one below holds for a sim that is given one.

- **Host (worker):** owns the `Sim`, the storm recorder (Spec 16) and debris recorders
  (Spec 13). It runs the sim's `advance` for the real time the main thread sends, then posts a
  frame: the previous and current snapshots and alpha, and what changed for drawing.
- **Mirror (main thread):** the same town built from the same seed (`createWorld` is
  deterministic), updated from each frame message, and the `Sim` interface the app reads. It
  never runs physics. On a new run (a reset) it rebuilds the town.
- **Pacing:** the main thread never waits. Each frame adds its real elapsed time to a pending
  total; when the host has posted its last frame, the pending time goes to it, clamped to
  `maxFrameDt` (SIM-02). A sim slower than real time runs in slow motion (as on one thread)
  and never builds a backlog. The app draws the newest frame it has, one frame behind the
  sim at most.
- **Commands** (`setParams`, `setTimeScale`, `reset`, `stop`, the detail spot, recordings)
  go to the host in order. The values the app reads back (`params`, `timeScale`, `stopped`,
  `detailFocus`) change in the mirror at once.
- **What a frame carries:**
  - every piece's position, orientation and resting/hidden flags (typed arrays), with a new
    piece's fixed fields (kind, shape, color, multiplicity) once;
  - settled pieces once each, and *(v1.27)* the number of each that is hidden, once;
  - *(v1.25)* each building that changed: a house's state without its layout and strengths, which both sides build from the seed,
    and each part's failure once; a detailed house's stand-in (Spec 10) whole the first time, then its new failures;
  - *(v1.25)* the peak wind of the buildings where it rose, and the tornado's axis and core radius at each damage step, from which a
    closest approach (DMG-14) is worked out when someone looks at it. The pressure inside isn't sent: nothing on the main thread shows it;
  - detailed houses' framing once and their poses when they moved;
  - ground-track tiles that changed, *(v1.27)* each at most every sixth frame (0.1 s; the tiles take turns): its peaks, directions, doses, states and marks.
    Its cover and its cells' own strengths never change and go once. The drawing looks for changed tiles four times a second and spreads them over 0.2 s more;
  - the roughness field when it changed (`TerrainSender`);
  - *(v1.13)* the storm's surface-wind grid (Spec 11 v2.0) once per rebuild (`SurfaceSender`), a
    reference to it otherwise; the same to the heavy-debris and detail workers, which keep the
    last grid received (`SurfaceCache`). The tornado state carries the grid and the storm's
    position now (`TornadoState.storm`: plain data, since it is cloned across workers).
- **Reports and recordings** are built in the worker from its recorders and posted back
  (asynchronously).
- **Determinism:** the host is the same `Sim`; given the same real-time steps it gives the same
  run as one thread. Only how the real time is split into `advance` calls depends on timing,
  which SIM-01 already allows.

**Cost:** packing a frame (worker) and applying it (main thread), ~0.1–0.5 ms each at the
EF4 core (3,000 pieces, ~50 changed houses a frame); measured in the browser in slice P.
*(v1.25)* By then it had grown to about 2 ms a step in the mixed town: every frame walked all 3,800 buildings and copied each changed
house with its layout. Now it grows with what changed, not with the town.
*(v1.27)* What was left was mostly waste, 100 tiles of 20 kB in every frame and a flag for every settled piece: 60% of the packing, and memory to clear away whose cost follows the size of
the town (SIM-19).

### What changed (v1.25, Phase 14 slice C)

Several readers keep a copy of the town or of part of it: the main thread's mirror, the heavy-debris and detail engines, the roughness field.
Each used to walk every building to find what was new.

- **The change log** (`World.changes`): whoever changes a building adds its number: the damage step, a debris hit applied in it, a surveyed DOD, a slide, the
  detail zone taking a house or giving it back, a stand-in losing a part. Each reader keeps its place in the log and goes through what was added since, each
  building once and lowest number first, the order of the old walk.
- **It says where to look, not what changed.** A reader compares as before, so a building logged for nothing costs one comparison and
  changes nothing. A change that isn't logged would be a bug: SIM-11 and SIM-20 walk every building beside the log.
- *(v1.26)* **It wakes the building** too: one that waits for its wind (Spec 03, Waiting) is looked at at the next damage step. New tornado settings wake them all (`World.lookAgain`).
- **The engines' hand-over** reads it too. The heavy engine reads from the start of the run when its first piece makes it; the detail engine gets every house
  with its first step and what changed after that, and nothing is counted as read while there is no spot to send it for.
- **The storm's path** (`World.path`): the tornado's axis and core radius at each damage step, instead of a closest approach kept for each building
  at each step.
- **Once, not twice:** the town is built once at startup (it was built and thrown away, then built again by the first reset), and the snapshot a step
  ends with is the one it began with, its damage and debris counts renewed: nothing else in it changes during a step.

### Towns that grow while the sim runs (v1.33, Phase 16 slice C)

A generated town (Spec 24) has a number of its own beside the run's seed, and is named by both, as `medium:12`. Its homes, trees, poles and cars join the world tile by tile as the storm comes near. The lists only ever grow, at their end: a number once given stays. Which tile joins is decided at damage steps from the storm's place and what flies, so runs repeat (rule 6), whatever
the frame rate or the threads' load. The frame message and the heavy engine's step each carry the tiles that joined since the last one, and each thread lays them out itself before it reads anything else of that message. Spec 24's Slice C has the rules.

## Interface

```ts
// src/sim/loop.ts
function createSim(config: SimConfig, seed: number): Sim;
interface SimConfig {
  dt: number; maxFrameDt: number; buildings: boolean;
  area?: { x: number; z: number; radius: number };   // only houses within (validation)
  start?: { x: number; z: number };                  // tornado start (default: path centered on the origin)
  timing?: StepTiming;                               // benchmark (Spec 18): ms per section, read-only
}
interface Sim {
  advance(realDtSeconds: number): { prev: SimSnapshot; curr: SimSnapshot; alpha: number };
  setParams(p: Partial<TornadoParams>): void;   // applied at the next step
  setTimeScale(k: number): void;
  reset(seed?: number, town?: TownId, middle?: Vec2 | null): void;   // another town; where its path's middle lies (Spec 24, TOWN-27)
  stop(): void;                                 // Spec 16: no further steps until reset
  readonly stopped: boolean;
  readonly time: number;
}

// src/sim/simMirror.ts (v1.11)
class SimHost  { constructor(sim: Sim, o); handle(msg: ToHost): FromHost | null; frame(): FrameMsg; }
class SimMirror { constructor(post: (m: ToHost) => void, seed: number); receive(m: FromHost): void; }
// SimMirror implements the app's view of Sim: advance, setParams, setTimeScale, reset, stop,
// stopped, time, params, snapshot, timeScale, world, detail, detailFocus, setDetailFocus,
// detailSpotRadius, debris; reports and recordings resolve as promises.
// src/sim/simWorker.ts: the worker that runs a SimHost.

// src/sim/rng.ts
function createRng(seed: number): () => number;   // uniform in [0, 1)
```

## Parameters

| Name | Unit | Default | Note |
|---|---|---|---|
| dt | s | 1/120 | physics step |
| maxFrameDt | s | 0.25 | clamp on elapsed real time |
| heading | deg | 60 | 0 = +X, counter-clockwise; typical real tornado tracks run southwest → northeast |
| turnRate | deg/s | 0 | 0 = straight path |

## Acceptance criteria

- **SIM-01**: Advancing by 0.25 s in one call or in 15 calls of 1/60 s yields the same state
  (within 1e-9). (A single 1 s call would be clamped by SIM-02.)
- **SIM-02**: Elapsed real time per frame is clamped to `maxFrameDt`.
- **SIM-03**: alpha is always in [0, 1).
- **SIM-04**: Two sims with the same seed and inputs produce identical snapshots; different
  seeds produce different RNG sequences.
- **SIM-05**: Parameter changes from `setParams` take effect at the next step, not mid-step.
- **SIM-06**: With turnRate = 0 the center moves in a straight line at the translation speed
  (distance after t seconds = speed · t, ±1e-6).
- **SIM-09**: Every new failure spawns its debris in the same step; reset empties the pool;
  snapshot debris stats match the pool, *(v1.24)* at every step, the fines spilled in it included.
- **SIM-08**: Reset restores the neighborhood to undamaged; the damage version increases
  whenever any house's damage changes; the histogram always sums to the number of houses.
- **SIM-10**: With an `area`, the world holds exactly the town's houses whose centers lie within
  it (same houses, same ids and properties as in the full town); with a `start`, the tornado
  starts there; with tUp = 0 it is at full strength from the first step.
- **SIM-07**: Time scale 0 pauses (state unchanged); time scale 2 advances twice as far as 1.
- **SIM-11**: After a run through the EF4 core, the mirror shows what the host's sim holds: the
  snapshot (time, tornado, phase, damage histogram and version, debris stats), every house's
  damage state, every piece (id, kind, position, orientation, resting, hidden) in the pool's
  order, the settled pieces, the detailed houses' poses and the ground-track tiles; *(v1.15)*
  and every piece aloft (id, kind, position) in the aloft pool's order, as of its last step;
  *(v1.16)* the pool's paper and insulation with them, and the light ledger's masses (a light
  piece released between the pool's steps joins it at its next, so the pool changes only when it
  steps); *(v1.17)* and each aloft piece's water (Spec 04 v3.3), for the radar.
  *(v1.24)* The detailed houses' failed connections (the inspector's list) match at every frame of the run.
  *(v1.25)* So does every house, walked in full through the run and not only at the end: revision, DOD, failures (its stand-in's too),
  siding and roofing torn off, holes, shift, peak wind and closest approach.
  *(v1.27)* A ground-track tile is as the sim had it at most six frames before, and as it is once it has stopped changing, paused or not. Every settled piece's hidden flag matches in every frame.
- **SIM-12**: The mirror never runs physics and never waits: real time that passes while the host
  works goes with the next advance, clamped to `maxFrameDt`; a host fed the same advances as a
  `Sim` on one thread ends in the same state.
- **SIM-13**: Commands reach the host in order; `params`, `timeScale`, `stopped` and `detailFocus`
  read back the new values at once; a reset rebuilds the mirror's town and empties its pieces.
- **SIM-14**: A report (Spec 16) and a debris recording (Spec 13) built in the host equal those
  built on one thread from the same run.

- **SIM-15** *(v1.12, Phase 12)*: The storm in the sim: the storm's ground motion, the tornado's
  storm-steered track and life, the suction vortices' state and the storm's surface-wind grid are
  advanced on the fixed physics step in the sim (the worker), from the seed and settings only,
  and reach the renderer in the snapshot (storm position, heading, life, the tornado's offset,
  subvortices). The renderer's storm clock reads them; it never moves the tornado.
- **SIM-16** *(v1.12)*: Track modes: the main sim uses the storm's track; a run given a fixed start
  and heading (the lab, the wind tunnel, the benchmark's scenes, the validation passes) keeps the
  straight track of v1.11, with the storm placed round the tornado. With the storm's winds and
  lofting off, a straight-track run is identical (bitwise) to v1.11.

- **SIM-17** *(v1.19, Phase 13)*: The mirror's poles, wires and vehicles (Spec 23) are the host's: each pole's damage
  and lean, each span's state and each vehicle's pose and what happened to it, sent when they change.
- **SIM-18** *(v1.21)*: An alarm watches the test runs that cross a town (`tests/harness/sanity.ts`) for values nothing
  physical explains, and changes nothing in them. It reports: a position or speed that isn't a number, or a speed over
  150 m/s (the strongest wind measured near the ground is about 135 m/s, Bridge Creek 1999); a hit over
  200 m/s; a heavy piece's or vehicle's hit at more than twice its own speed in the last six steps, the one it set off with
  included, and 5 m/s; two vehicles more than 0.25 m into each other (by their solid boxes, which leave out the air under the bumpers); a heavy piece at rest over 1 m up with nothing
  at it (a floor or a standing part of a building, a vehicle, another heavy piece, or a fallen tree's stem or crown within 0.2 m), or more than one in a
  thousand over 0.3 m up. The passes report nothing; what an open or accepted backlog item explains is counted and printed instead
  (`known` in the harness: BL-091's detail pieces that hit harder than they moved,
  BL-098's rare pair of thrown vehicles and, *v1.35*, a piece that broke off within the last half second and is pushed out of its own house at up to 10 m/s, BL-157; hanging pieces no more, v1.23). *(v1.22)* It watches the detail engine too: the speed of every loose body, tree and light piece
  there, a middle that moves farther in a step than 150 m/s takes it (a body set somewhere else shows no speed), and their hits on the
  buildings around by the same two limits.

- **SIM-19** *(v1.25, validation; v1.31: the step's limit in ms)*: For the same tornado, a town of 4 times the area costs at most 1 ms more a step on the reference machine, and at most 10% more a frame. Measured with the default tornado
  through the middle of the mixed town, by itself and with three more of it beside it (a town for tests), in turns on a quiet machine; nothing in the
  other three may be hurt. The cost of drawing a larger town isn't in it. *Met since Phase 14's slice D* (2026-12-24: a step 7% more, a frame 5% less;
  27% and 36% more before it): buildings wait for their wind (Spec 03 v2.18) and a frame leaves out what nobody has changed (v1.27).
  *v1.31*: 0.7 to 0.9 ms a step more (7.01 → 7.71, 7.25 → 8.05, 7.15 → 8.05 and 7.29 → 8.21), a frame the same but for chance.
- *(v1.33)* Tiles of a generated town join a running sim on every thread, and are left behind: TOWN-22, 23, 28 and 29 (Spec 24).
- **SIM-20** *(v1.25)*: At every step of a pass through each town, the heavy and detail engines are sent exactly the buildings that a full walk of
  the town finds changed since they were last sent.

## Simplifications / out of scope

- Path is a simple straight line or arc. Steering by the parent storm is out of scope.
- **Fast-forward runs as fast as the machine can, which may be less than asked (v1.28; accepted by the user, 2026-12-27, BL-121).** Asked for 4×, an Apple M5 holds 1.5–1.7× with a violent tornado's core in the mixed town and
  2.5–2.6× over the houses-only one; Phase 14 aimed at 2×. The heavy-debris engine sets the pace, and the picture competes with it for the fast cores. The storm is the same, only slower to watch, and the app shows the speed it holds. Considered
  and not taken: drawing at most 60 frames a second while the storm can't keep up (1.8–1.9×), which would show on a 120 Hz screen.

## Decisions

1. **The whole sim in a worker, not parts of it** (v1.11). Damage, light debris and the
   detail zone's town side all read and write the houses and the pool in the same step;
   splitting them across threads would need locks or a step of lag between them (a change in
   the physics). Moving the whole loop changes nothing in it.
2. **A mirror built from the seed, updated by changes** (v1.11). The town (~1,700 houses) is
   generated identically on both sides, so only what changes crosses: a few dozen houses a frame
   at the core, not the town.
3. **Pace by the host, not by the frame** (v1.11). Sending every frame's time as its own
   message would queue work when the sim is slower than real time; handing over the pending time
   when the host is free keeps one advance in flight, as one thread does.
4. **Changes are logged where they are made** (v1.25). Comparing revision numbers needs a walk of the town, and some changes don't raise them
   (siding torn off by a hit). A log costs one entry per change.
5. **Every standing building is still worked out at every damage step, wherever the storm is** (v1.25; *replaced in v1.26:* buildings wait for their wind, Spec 03 v2.18, and SIM-19 is met). The rule that skips far ones waits for their inside
   pressure to fall under 1 Pa of the far field, but the tornado's own pressure drop is still 1 Pa at 8 km (the default) to 16 km (the EF4 wedge), so in
   a town it never applies. The highest wind each has seen and the pressure leaking into it both depend on every step, so leaving steps out changes
   last digits. That is why the rule went by what can break the building instead, and was compared over several storms (Spec 18, BENCH-16).
6. **The ground's marks reach the page a tenth of a second later at most** (v1.27). Nobody reads them faster: the drawing takes up to half a second over them already
   (Spec 06, REND-43), and the report is built in the worker.

## Changelog

- v1.36 (2026-12-30, Phase 16 slice F): a restart may name the place of the path's middle; it stays there until another town is chosen or it is taken back (Spec 24, TOWN-27). Without one every run is as before. Approved.
- v1.35 (2026-12-30, Phase 16 slice D): one more known problem that the alarm (SIM-18) counts instead of failing on: a piece just broken off, pushed out of a part of its own house it was still in (BL-157). Only that house, only in the half second in which a piece may still pass its parts, and only up to 10 m/s; anything else fails as before, and no limit has changed. **Cost:** none. Approved.
- v1.34 (2026-12-29, Phase 16 slice D): typed buildings have numbers of their own, from 2²⁰ on (`FIRST_BLOCK`), so homes and typed buildings can both join a running sim and none is ever renumbered; homes still come first wherever numbers are sorted. They join, leave and come back with their tile (Spec 24, TOWN-51). The hand-made towns run as before, to the last bit. **Cost:** none in the step. Approved.
- v1.33 (2026-12-29, Phase 16 slice C): tiles that join a running sim, on every thread. The hand-made towns are unchanged. **Cost** (Spec 24): a tile's layout, 6 ms on each of three threads, 0.08 tiles a second at an EF4's speed. Approved.
- v1.32 (2026-12-28, Phase 16 slice A): SIM-19's town of four mixed towns can be chosen in the app, so that its loading and memory can be measured there; its layout moved from the test harness into the sim (`src/sim/previewTowns.ts`). Only the first of the four has its streets laid. No model code changed. **Cost:** none in the other towns. Approved.
- v1.31 (2026-12-28, BL-149, accepted by the user): SIM-19's limit for a step is in ms, 1 ms more for four towns, about what 10% of a step was during Phase 14 (0.9 to 1.2 ms of 8.8 to 11.6). As a share it
  failed after Phase 15 (10 to 13%). One town's step got a fifth cheaper with this tornado (9.03 → 7.25 ms), so the same extra counts for more: the damage checks of the other three towns take
  0.54 ms, as before. New is 0.2 to 0.3 ms spread over loose debris and the heavy engine, not traced. The frame's limit stays 10%. No model code changed. Approved.
- v1.30 (2026-12-28, the user's decision): the app's worker starts no detail engine (Spec 09 v0.32). The host, the mirror and their messages are unchanged. Approved.
- v1.29 (2026-12-27, Phase 14): decision 5 says that it has been replaced. Text only: no rule, limit or code changed. Approved.
- v1.28 (2026-12-27, Phase 14 slice F): the speed fast-forward holds, accepted by the user as a limitation (BL-121). No change to the code. Approved.
- v1.27 (2026-12-24, Phase 14 slice D): a frame sends a ground-track tile at most every sixth time and only what can change in it, and each hidden settled piece once (SIM-11). Physics unchanged. Approved.
- v1.26 (2026-12-24, Phase 14 slice D): a building's log entry ends its wait, and new settings end every wait (Spec 03 v2.18). Approved.
- v1.25 (2026-12-24, Phase 14 slice C): the same run to the last bit for less work. A frame carries only what changed; the change log and the storm's
  path; the engines' hand-over from the log (SIM-20); the town and the snapshot made once; what a larger town may cost
  (SIM-19). A sim can be given a ready-made town. Approved.
- v1.24 (2026-12-23, BL-105 and BL-106): two counts were behind the sim. Fines spilled in a step weren't in its debris counts, and a
  connection that failed in the detail zone didn't send its house to the mirror. Physics unchanged. Approved.
- v1.23 (2026-12-23, BL-096): a hanging piece fails the three-spot test too: what it explained away is fixed (Spec 04 v3.13). Approved.
- v1.22 (2026-12-23, BL-102): the alarm watches the detail engine, and jumps. A tree recorded as hitting a house at 35,113 m/s there (BL-053) had
  gone unseen: the alarm followed the heavy engine and the town's debris only. Approved.
- v1.21 (2026-12-23, Phase 13): the alarm's two exceptions are gone with what they covered (BL-085, BL-087). It judges every heavy
  piece's hit as it does a vehicle's, knows the speed a piece sets off with, and tells a piece caught in a tree from one
  that hangs near it. A building counts only by what still stands of it: a wall section 1.9 m up where a mobile home had rolled away had
  gone unseen. Approved.
- v1.20 (2026-12-23, at the user's request): the alarm for impossible values (SIM-18). A "sedan's hit" at 359 m/s had gone unnoticed in
  the results of a pass until someone read them. Nothing in the sim changes. Approved.
- v1.19 (2026-12-22, Phase 13 slice D): poles, wires and vehicles in the world, the heavy engine and the
  mirror (SIM-17). Approved.
- v1.18 (2026-12-21, Phase 13 slice A): typed buildings (Spec 22) in the world, the engines (their
  states sent when they change, as houses' are) and the mirror (SIM-11); `town` in the config and
  `reset`. Approved.
- v1.17 (2026-12-21, Phase 12 slice D3): the aloft pool's step takes the storm's low-level echo
  (the cold pool's grid) for the rain, and the mirror carries each aloft piece's water (SIM-11).
  Approved.
- v1.16 (2026-12-20, Phase 12 slice D2): the tracer pool carries paper and insulation (Spec 04
  v3.2); the mirror shows them with the aloft pieces, and the light ledger (SIM-11). Approved.
- v1.15 (2026-12-20, Phase 12 slice D, building it): debris lofting as a sim option (`lofting`:
  the app's worker and the benchmark on; the lab, tunnel and tests off, where pieces reaching the
  cloud base leave as v1.14's do; Spec 04 v3.1); the aloft pool stepped every sixth debris step
  (0.1 s) from the storm's frame and life cycle, and sent to the mirror when it steps (SIM-11).
  Approved.

- v1.14 (2026-12-18, Phase 12 slice C): suction vortices as a sim option (`multiVortex`: the
  app's worker and the benchmark on; the lab, tunnel and tests off, where the snapshot carries
  none and the field is Spec 01 v2.1's). Their orbit θ = ∫Ω dt is integrated on the fixed step
  from the life cycle's V_max and R_max, their seed drawn from their own stream (seed ^
  0x5b7e1d29) so no other draw moves, both reset with the run; the snapshot carries their state
  (SIM-15), and the renderer interpolates their angles between snapshots. Approved.
- v1.13 (2026-12-18, Phase 12 slice B, building it): the storm's winds as a sim option
  (`stormWinds`: the app's worker and the benchmark on; the lab, tunnel and tests off) and the
  storm's type a sim parameter (`stormType`: LP, Classic, HP, or off with the storm off; set by
  the storm panel); the grid rebuilt on the fixed step every 1 s of sim time and sent once per
  rebuild to the mirror and the workers. Approved.
- v1.12 (2026-12-18, Phase 12): the storm's kinematics, the storm-steered track, subvortices and the surface-wind grid run in the sim on the fixed step (SIM-15); straight tracks kept for the lab, tunnel, bench and validation (SIM-16). Approved.

- v1.11 (2026-12-11, Phase 11 slice P): the sim in a worker, with a main-thread mirror
  (SIM-11 to SIM-14). The main thread only draws (Spec 18's budgets).

- v1.10 (Phase 9 slice B): the storm clock and the storm frame's heading (Spec 11), beside the
  sim's loop; neither changes the sim's stepping.

- v1.9 (Phase 8): a stopped state (`stop()`, `stopped`) for Stop & Report; the app stops the
  run at the end of the lifecycle unless repeat is on (Spec 16, REP-01); a `step` observer tap.
- v1.8 (Phase 6 slice D): an optional, read-only timing hook (`SimConfig.timing`, Spec 18)
  adds wall-clock ms per section of each step (damage, debris, heavy, detail, total). Nothing
  in the physics reads it (BENCH-02).
- v1.7: at the start of a run every house's inside pressure equals the outside (it stood in the
  far field while the storm built up), as a detailed house's does on entry (Spec 09). Only a
  tornado that starts at full strength has a deficit at time 0: the structure lab's mature
  pass put an EF5's far-field deficit on every house at once, and every house lost siding in
  the first second (found by the user).
- v1.6: for the structure lab (Spec 13): any number of read-only observers (`sim.observe`,
  with a hook after every debris step); `dispose` stops its workers; `detailPinned` (the detail
  set enters at once and never leaves); `inspect` (connection loads back from the detail
  engine for the member inspector); `dispersion`. An explicit layout's houses can each draw
  from their own seed (`HouseSpec.drawSeed`), and the detail and heavy-debris workers now
  build an explicit layout's houses (they rebuilt the town from the seed, so the tunnel could
  only run in-process).
- v1.5: for the wind tunnel (Spec 12): an explicit house layout (`houses`) instead of the generated
  town, a tunnel flow schedule (`tunnel`) that replaces the tornado, the houses the detail zone takes
  (`detailSet`: with each one's physics group and whether it enters stripped), read-only
  observers (`taps`: impacts on houses, detailed failures) and launch injection (`inject`: called
  at each debris step and each detail step).
- v1.4: test area and start point for fast validation runs (SIM-10), at the user's request
  (paired detail/component checks without a whole town or a forming tornado).

- v1.3: debris in the loop (SIM-09).
- v1.2: world, damage version and DOD histogram (SIM-08).
- v1.1: SIM-01 uses 0.25 s (a 1 s call conflicts with the SIM-02 clamp); start position and
  setTimeScale documented.
- v1.0: written and approved.
