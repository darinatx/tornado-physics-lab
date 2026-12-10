# Phase 9 — Storm Structure

Status: Done. Preliminary sign-off 2026-12-09 (tag `phase-9-prelim`); final sign-off 2026-12-09
(tag `phase-9-done`). Moved ahead of richer houses and trees at the user's request, 2026-12-09.

## Goal

The parent supercell in the real sim: its clouds, rain and life cycle, LP/Classic/HP storms, and
a radar with reflectivity, velocity, storm-relative velocity and correlation coefficient (the
debris signature from the sim's own debris). All of it already works in the proof of concept
(`poc/storm/`, `storm-sim.html`, local branch `poc/phase-10-storm`, commit 9b5a1b9), reviewed by
the user over many rounds.

**This phase moves that code into the sim; it does not rewrite it.** Algorithms, constants and
tuning stay as they are. What changes is only what the project's rules require: each piece goes
to its layer (`core` → `sim` → `render` → `ui`), the hacks become proper hooks (`window.sim`, the
renderer's `outputColorSpace` setter), values crossing into the sim are SI, randomness stays
seeded, and each acceptance criterion gets a test written against the moved code. Where the
spec asks for something the POC doesn't do yet, it is called out below.

## Where the POC's code goes

| POC file (lines) | Goes to | Notes |
|---|---|---|
| `model.ts` (485): structure, presets, precipitation field, storm wind | `src/core/storm/structure.ts`, `precip.ts`, `wind.ts` | pure; km inside, SI at the boundary |
| `lifecycle.ts` (188): `growthSimple`, `MATURE` | `src/core/storm/lifecycle.ts` | `growthAt` (the volume renderer's first life cycle) not carried over |
| `radar.ts` (470): products, beam, folding, CC, debris | `src/core/radar/` (computation), `src/sim/radarWorker.ts`, `src/render/storm/radarScope.ts` (drawing) | computation unchanged, moved to a worker; scope drawn north-up |
| `simpleClouds.ts` (1,195): parcels | `src/render/storm/parcels.ts` | "puffs" mode not carried over |
| `shaders.ts` (1,421), `noise3d.ts`, `torBake.ts`, `skeletonUniforms.ts` | `src/render/storm/` | analytic-volume shapes not carried over (parcels feed the grids) |
| `simStorm.ts` (1,538): glue, render wrap, panels, views | `src/render/storm/stormLayer.ts` (render hook, composite), `src/sim/stormClock.ts` (storm clock, two speeds), `src/ui/stormPanel.ts`, `src/ui/radarPanel.ts`, `src/ui/views.ts` | the setter hack becomes a render hook in `renderer.ts`; `window.sim` reads become the sim handle |
| `simEntry.ts`: camera range 120 km, cloud base up to 2.5 km | `src/config` | |
| `storm-sim.html` | the app (`index.html`) | `storm-poc.html` and `main.ts` (standalone page) dropped |

The POC branch stays local until the phase is done, as the reference to compare against.

## Slices

- **A — Storm model and life cycle** into `src/core/storm` (with the cold pool, which is the
  storm's wind): tests for STORM-01, STORM-03 to STORM-06, STORM-09 to STORM-11. No visible
  change yet. Demo: none (tests only).
- **B — The storm in the app:** parcels, shaders and the tornado bake into `src/render/storm`; a
  render hook in `renderer.ts` (STORM-13); the storm clock and the storm frame in `src/sim`
  (STORM-07, STORM-08, STORM-12); the parcels' tail cloud and determinism (STORM-02, STORM-11).
  Demo: the app opens with the storm; Mature storm and Full life cycle; LP/Classic/HP.
- **C — Radar:** computation into `src/core/radar` and a worker (RADAR-11), the scope in `src/ui`
  north-up, every product (RADAR-01 to RADAR-12), the Structure overlay (STORM-15). Demo: the
  scope through a life cycle and a tornado through town (couplet, folding, debris signature).
- **D — Controls and instruments:** the storm panel, the two speeds, Hide instruments, Views with
  Start view; Spec 07 and Spec 08 updated. The POC files are then removed from the working tree.
  Demo: the full walkthrough below.
- **E — Profiling:** the frame budget (STORM-14) at the Start and chaser views; benchmark; the top
  hotspots with estimated and confirmed gains; before/after numbers.

## Specs touched

- [11 — Storm structure](../specs/11-storm-structure.md): new, approved v1.0 (STORM-01 to STORM-15)
- [20 — Radar](../specs/20-radar.md): new, approved v1.0 (RADAR-01 to RADAR-12)
- [06 — Rendering](../specs/06-rendering.md): the render hook and the storm layer (slice B)
- [07 — Instruments & UI](../specs/07-instruments.md): the storm panel, radar panel, Hide
  instruments, Views (slice D)
- [08 — Sim loop](../specs/08-sim-loop.md): the storm clock and its two speeds (slice B)

## Demo checklist

Walked by Claude in the app before the gate (2026-12-09, at the slice E code plus the INST-20 fix):

- [x] The app opens with the Mature storm over the town; Start view
- [x] Full life cycle from towering cumulus to dissipation, time-lapse; Jump to tornado
      (minute 8 cumulus, 24 anvil, 100 mature decay, 133 breaking up; Jump lands at 57)
- [x] The tornado runs at the tornado speed; the storm resumes its speed after (spawned at
      minute 58, the clock then follows the sim's time; at the tornado's end, 370 s, the
      time-lapse resumes at 1 storm minute per second)
- [x] LP, Classic and HP: structure and radar echo differ as in Spec 11 (LP narrow tower, rain
      from the anvil, weak small echo, 1.9 km base; Classic hook; HP huge, low, rain-wrapped,
      0.9 km base)
- [x] Radar: reflectivity hook, velocity couplet that scales with the tornado, folding for a
      violent tornado, SR velocity, CC with the debris signature over a destroyed town (the
      couplet within 2 km: 70, 77, 84 m/s across for 0, 16, 33 m/s of tornado; an EF5 at 50 km
      keeps 6 folded bins where neighbours jump > 40 m/s, small at scope size; CC lowered next
      to the tornado with 150+ houses destroyed; a high-dBZ debris spot on reflectivity)
- [x] No rotation on the radar before the storm organises (minutes 12 and 30: no couplet).
      **Found and fixed here:** a tornado spawned in Mature storm kept running after switching
      to Full life cycle (funnel hidden, damage and couplet not) until minute 58. A seek outside
      the tornado stage now puts a tornado on the ground back to waiting (Spec 07 v1.20,
      INST-20); the waiting hint in the life cycle now says the storm spawns it.
- [x] Hide instruments hides every instrument; Views → Start view
- [x] Frame rate at the Start view and the chaser view, mature stage (slice E: 1920 × 1080,
      Apple M5, 25–27.5 ms GPU per frame, ~28–37 fps; over the GPU budget, BL-033)

Noticed for the user's review (no change made): bright white rounded scud fragments under the
dark base at the Start and chaser views (lit by the low sun; unchanged since slice D).

## Slice notes

(Filled in as each slice ends: what was moved, benchmark against the baseline, any change from
the POC and why.)

- **Slice A — storm model and life cycle (2026-12-09).**
  - Moved into `src/core/storm`: `structure.ts` (presets, structure, storm state, storm motion,
    inflow bands, radar site), `precip.ts` (precipitation field and grid), `wind.ts` (storm wind
    and the tornado's swirl), `noise.ts`, `coldPool.ts` (from `radar.ts`: it is the storm's wind),
    `lifecycle.ts` (`growthSimple`, `MATURE`, `LCS`), `state.ts` (`stormAt`, the POC's
    `buildState` without its shader uniform). Code unchanged except `stormAt` takes the tornado's
    core radius (m) as an argument instead of reading `window.sim`.
  - Equivalence: the moved functions give bit-identical results to the POC's over 893,172 sample
    points (three presets, seven stages; precipitation, slot, rain and wind) and every quarter
    minute of the life cycle.
  - The POC page (`storm-sim.html`) now imports the moved code (its `model.ts` and `lifecycle.ts`
    are shims; the volume renderer's `growthAt` stays in the POC, not carried over); checked in the
    sim view: storm and radar draw, no console errors.
  - Tests: `tests/unit/storm-structure.test.ts`, STORM-01, -03 to -06, -09 to -11 (8 tests).
    Measuring the moved model refined three criteria (Spec 11 v1.1, no model change): the cold
    pool's forward-flank edge is ~1 km wide, up to 2 km (the spec said ≤ 1.5 km); HP's clear slot
    is hidden in its wrapping rain. STORM-02 (the tail cloud is parcels) and STORM-12 (the storm
    frame is set from the sim's tornado) moved to slice B, where that code lands.
  - Benchmark: `ef4-town` 8.86, `detail-core` 56.85 ms per step. No existing `src` file changed
    (nothing in the sim imports the storm yet), so this is `main` as merged: within run-to-run
    spread of Phase 8's last run (8.16, 57.89). The flags are against the Phase 6 baseline and the
    fingerprints changed with the Phase 8 fixes merged since (BL-001, BL-028, BL-030); baseline
    not updated.
- **Slice B — the storm in the app (2026-12-09).**
  - Moved into `src/render/storm`: `simpleClouds.ts` (parcels), `shaders.ts`, `noise3d.ts`,
    `torBake.ts`, `skeletonUniforms.ts`, and `simStorm.ts` as `stormLayer.ts`; `radar.ts` sits
    there too until slice C moves it. Code unchanged except:
    - the renderer setter hack is gone: `renderer.ts` has a render hook (`setRenderHook`, Spec 06
      v1.20) and `installStorm` takes a host (the view, the sim's params and debris) instead of
      `window.sim` / `window.view`;
    - the storm clock (`lcStep`, `lcSeek`) is `src/sim/stormClock.ts` and the storm frame's heading
      `src/sim/stormFrame.ts` (Spec 08 v1.10), with real time passed in;
    - not carried over: the "detailed" analytic-volume and "puffs" cloud modes, the first life
      cycle (`growthAt`), the sky dome; the shaders' analytic-volume branches stay (dead, behind
      `uParcels = 1`) for removal in slice D, with the puff drawing in `simpleClouds.ts`.
  - The app (`index.html`) opens with the Mature storm, Classic, base 1.2 km; the camera reaches
    120 km and the cloud base control 2.5 km (config, from the POC page's overrides).
  - Checked against a clean copy of the POC (slice A's commit with the POC files, on its own port):
    the same picture at the Start view, the same parcel counts by kind (8,959) and storm frame.
    In the app: Mature storm, Off, Full life cycle (Jump to tornado, Play: the sim's tornado
    spawns at 58 min and the clock follows the sim), HP, Classic; no console errors. The POC page
    in the main checkout (`storm-sim.html`) now installs the storm twice (its own and the app's),
    so it is no longer a reference; it goes in slice D.
  - Tests: STORM-02, -07, -08, -11 (parcels), -12, -13 (6 tests). STORM-02 corrected (Spec 11
    v1.2): the tail cloud runs from the wall cloud toward the rain core and so reaches over it, in
    the code and in real storms; the "never inside the core" clause came from the POC's draft.
  - Benchmark: `ef4-town` 8.99, `detail-core` 56.97 ms per step, same fingerprints as slice A
    (`5c3b9655`, `f42cb23d`): the sim's physics is unchanged. Flags as in slice A (against the
    Phase 6 baseline); baseline not updated. The storm's frame cost is measured in slice E.
- **Slice C — the radar (2026-12-09).**
  - The scan is `src/core/radar` (pure): `products.ts` (`radarPixels`, the POC's `drawRadar` pixel
    loop and its tables, beam, folding, CC, three-body spike) and `debris.ts` (the debris binning,
    from `simStorm.ts`, with the world → storm transform passed in). The scan runs in a worker
    (`src/sim/radarWorker.ts`) through a client that keeps one scan in flight and replaces a
    waiting one (`radarClient.ts`); the ground-fixed site is `src/sim/radarSite.ts`. The scope's
    drawing (grid, camera ring, label, Structure overlay) is `src/render/storm/radarScope.ts`:
    the storm layer draws it, and render may not import ui.
  - North-up: pixels map from (east, north) into the storm frame and bins are cut in true azimuth,
    so the scope turns with nothing but the frame. With the storm frame unturned it is the POC's
    scope exactly: 24 scans (4 products × Classic/HP × minutes 12, 50, 62, with debris) match
    `drawRadar` to the last channel value.
  - In the app: reflectivity (hook), velocity (couplet), CC (debris signature over the town);
    no console errors.
  - Tests: RADAR-01 to RADAR-12, STORM-15 (13 tests). Spec 20 v1.1: RADAR-07 states the clear
    air's few small gaps before the storm (under 1 % of the scope), RADAR-09 that low debris
    counts for less (the beam's tail reaches the ground at 50 km), RADAR-11 the one-in-flight
    client.
  - Benchmark: `ef4-town` 8.95, `detail-core` 57.40 ms per step, same fingerprints; the sim's
    physics is unchanged (flags against the Phase 6 baseline, as before). `verify:fast`: one
    run failed TERR-13 (a timing ratio) with the app running alongside; it passes alone.
- **Slice D — controls and clean-up (2026-12-09).**
  - The storm's panels (Storm section, the two speeds, radar box, Views, Hide instruments) move
    from the storm layer to `src/ui/stormPanel.ts`. They drive the sim through the controls
    panel's own hooks (`spawn`, `restart`, `speed`, `setParam("cloudBase")`, `showTornadoButtons`,
    `showSpeedControl`, `mountTop`) instead of finding its rows and buttons by their text and
    clicking them; the storm layer reports to the panel through `StormControl` (`seek`,
    `rebuild`, `onFrame`, `onRadar`, `startPose`). Spec 07 v1.19 ("Storm panels", INST-18,
    INST-19, Decision 4).
  - Two visible fixes from that: the tornado preset no longer flips to "Custom" when the storm
    sets the cloud base (the POC set it by faking the slider's input), and when the life cycle
    reaches its tornado with one already running, it restarts and spawns it (the POC's button
    lookup restarted it and left it waiting).
  - Dead code removed: the shaders' analytic-volume branches (everything behind `uParcels < 0.5`,
    the analytic cloud shapes, `lowCloud`, `inflowCloud` and their helpers, the light bake's own
    skylight march, 13 unused uniforms) and the puff and rain-shaft meshes in `simpleClouds.ts`
    (its CPU lighting and sorting). `shaders.ts` 1421 → 971 lines, `simpleClouds.ts` 1147 → 824. Checked against frames captured before the change (time frozen, four views):
    mean difference 0.04–0.22 of 255, the same as two captures of the unchanged code
    (0.03–0.19), so the picture is unchanged.
  - The POC files (`poc/`, `storm-sim.html`) are removed from the working tree; they stay on the
    local `poc/phase-10-storm` branch. The clean reference worktree is removed.
  - In the app: Mature storm, HP (900 m base, kept through an EF2 tornado preset), Full life
    cycle (Jump to tornado, Play: the tornado spawns at minute 58; restart), Off, Hide
    instruments (H), Views → Start view, the Structure overlay, the enlarged scope; no errors.
  - Benchmark: `ef4-town` 8.56, `detail-core` 55.41 ms per step, same fingerprints (physics
    unchanged; flags against the Phase 6 baseline as before). `verify:fast` passes (292 tests).

- **Slice E — profiling (2026-12-09).**
  - The frame profile (`src/render/storm/frameProfile.ts`, `stormParams.profile` in the console)
    times each stage of the storm's frame on the CPU and each pass on the GPU, and checks
    STORM-14's budget (`STORM_FRAME` in `src/config/render.ts`: 6 ms CPU, 8 ms GPU at a
    1920 × 1080 drawing buffer). STORM-14's test covers its timing and budget check.
  - GPU timing: Chrome's timer queries read 2–3× the frame time on its Metal backend, and
    `gl.finish` doesn't block there. The total is timed by draining the GPU queue around the
    storm's passes (`profile.sync`); each pass's share by switching it off (`stormParams.skip`,
    now with `dens`, `light`, `sky`) and taking the difference. The CPU's "scene" stage includes
    the main thread waiting on a busy GPU (5–12 ms, following the GPU load; the plain render is
    0.8 ms), so the storm's own CPU work is the other stages.
  - Measured at 1920 × 1080 on Apple M5 (high-end; a mid-range laptop GPU is likely 2–4× slower),
    Classic, mature, EF4 running. Hotspots, with the estimate made before each change and the
    measured result:

    | Hotspot | Before | Estimate | After |
    |---|---|---|---|
    | Rain grid (`precipGrid`, 400 × 400) on the main thread every 0.4 s | 61 ms stall, CPU 6.4–7.1 ms mean | 5–6 ms mean, the stall gone | 0 ms on the main thread (in the radar worker); CPU 1.3–2.3 ms |
    | Density bake, noise read in clear air | ~10 ms GPU | 3–6 ms saved | ~5 ms (5 saved) |
    | Skylight bake, whole grid every frame | ~10 ms GPU | 4–5.5 ms saved | ~6 ms (4 saved) |
    | Whole frame, chaser view | ~35 ms GPU | | 25.0 ms |
    | Whole frame, Start view | ~35 ms GPU | | 27.5 ms |

    The sim's own render is 4–5 ms of that, so the storm's share is ~20 ms against the 8 ms
    budget: over (BL-033, medium). CPU is within budget. What's left, by pass (chaser): volume
    march ~6 ms, skylight ~6, density ~5, sun-light bakes ~1, tornado bake ~1, the rest ~2–3.
    The bigger wins are logged for the user: BL-033 (the structural list, for the performance
    phase), BL-034 (skylight at a quarter rate, a visible lag to judge), BL-035 (bakes scissored
    to the parcels).
  - Same picture: frames captured with the clock frozen at the chaser and two reference views
    differ from slice D's by a mean of 0.06–0.23 of 255 (the noise floor). The Start view differed
    from the stored capture by the same amount for the committed slice D code (its band
    brightness matches this slice's to 0.1), so that capture predated a later slice D change to
    the view; the captures are re-taken from this slice.
  - Rain grid in the worker: Spec 20 v1.2 (RADAR-11 test: the worker's grid equals
    `precipGrid`'s, and the job carries no grids to copy). The first frame and jumps in time
    still fill it at once for the clouds' rebuild; a grid asked for before a jump is dropped.
  - Specs: Spec 11 v1.3 (STORM-14, the measurements and the optimizations in Decisions), Spec 20
    v1.2.
  - Benchmark (run with the app idle; a first run beside the app's storm captures read 30–38 %
    slower, from machine load): `ef4-town` 8.18, `detail-core` 55.11 ms per step, the same
    fingerprints (`5c3b9655`, `f42cb23d`): the sim's physics is unchanged (slice E touches only
    the storm layer and the radar worker). Flags against the Phase 6 baseline as in slice A.
    `verify:fast` passes (294 tests; trace: 0 missing in approved specs, STORM-14 now covered).

## Exit criteria

Preliminary:
- [x] Specs 11 and 20 approved (v1.0)
- [x] Slice A: STORM-01, STORM-03 to STORM-06, STORM-09 to STORM-11 pass
- [x] Slice B: STORM-02, STORM-07, STORM-08, STORM-12, STORM-13 pass; Specs 06 and 08 updated
- [x] Slice C: RADAR-01 to RADAR-12 and STORM-15 pass
- [x] Slice D: Spec 07 updated; POC files removed from the working tree
- [x] Benchmark run at the end of every slice; regressions over 10% explained
- [x] Slice E, profiling: STORM-14 measured; hotspots with estimated and confirmed gains
- [x] `npm run verify:fast` passes
- [x] Specs updated to match, simplifications note and retro written; README updated
- [x] User's preliminary sign-off (2026-12-09, after a guided walk of the demo); tag
      `phase-9-prelim`; pull request into `main`, merged when the user says so

Final:
- [x] Validation (`validate-phase-9`) merged; every Phase 9 backlog item decided; "fix" items
      merged (2026-12-09: validation PR #30; BL-036 fixed in PR #33, BL-037 in PR #32; BL-038
      deferred to Phase 12; BL-033 to BL-035 deferred to Phase 14)
- [x] User's final sign-off; tag `phase-9-done` on `main` (2026-12-09)

## Simplifications note

The storm (Spec 11) and the radar (Spec 20) are moved from the proof of concept the user reviewed;
their simplifications are listed in the specs. In short:
- **Prescribed, not simulated:** a kinematic storm. Its structure (updraft, mesocyclone, gust
  fronts, rain core, hook) is set by the life cycle, and parcels drift through it; there is no
  cloud microphysics or dynamics. One storm, no mergers or cyclic mesocyclones, no lightning.
- **One rain field, at low level:** the rain aloft follows it.
- **One-way for now:** the storm doesn't steer the tornado, and its RFD and outflow winds don't
  reach the damage model (Phase 12). The tornado on the radar is the sim's own.
- **Radar:** one 0.5° tilt reading the low-level wind and rain at every range; fixed Nyquist
  27 m/s and beam width; no range folding, no ZDR; debris permittivities representative, not per
  material.
- **Km and storm minutes inside the storm module** (an exception to SI, converted at the
  boundary; Spec 11 Decisions).
- **Over its GPU budget:** the storm layer costs ~20 ms of GPU per frame at 1080p on a high-end
  laptop GPU against 8 ms (BL-033); the cheap wins are done, the structural ones are listed.
- **Visual smoothing, not physics:** the skylight is averaged over ~0.4 s and the volume over a
  few frames (temporal accumulation); a fast time-lapse blurs slightly.

## Retro

**Moving code instead of rewriting it worked, and equivalence checks made it safe.** Each slice
moved the POC's code into its layer with as few changes as the project's rules needed, then
compared against the POC: bit-identical results over 893,172 sample points (slice A), the same
picture and parcel counts against a clean POC copy on its own port (slice B), zero pixel
difference over 24 radar scans (slice C), and frames captured with the clock frozen before and
after each clean-up (slices D, E). The tuning the user signed off on survived the move. Lesson:
when the requirement is "what this code does", measure sameness, don't argue it.

**Writing tests against the moved code turned up the draft spec's errors, not the code's.**
STORM-02 said the tail cloud never reaches the rain core; it does, in the code and in real
storms. Several thresholds (the cold-pool edge, the radar's bins, the debris weighting low in
the beam) were set to measured behaviour and the specs corrected. A spec drafted from a POC is a
description to check, not a contract that the POC already meets.

**Replacing the POC's UI shortcuts fixed bugs nobody had reported.** The POC drove the sim's
panel by finding buttons by their text and faking input events; with real hooks, the tornado
preset stopped flipping to Custom and the life cycle stopped leaving its tornado waiting. The
demo walk then found one more in the same seam: a tornado spawned in Mature storm kept running,
unseen, after switching to the life cycle (INST-20). The joins between the storm's clock and the
sim's are where this phase's bugs lived.

**Profiling needed its own tools.** Chrome's WebGL timer queries read longer than the frame on
Metal, and `gl.finish` doesn't wait there, so the first per-pass numbers were wrong. Draining
the queue for the total and switching passes off for their shares gave numbers that agree with
the frame rate. The largest single win wasn't on the GPU at all: a 60 ms rain grid on the main
thread every 0.4 s, which had been read as GPU stutter. Still, the storm is ~2.5× over its GPU
budget on a fast laptop: realism at this scale costs more than the budget the spec guessed, and
the performance phase has to decide between quality settings and structural work (BL-033).

**Run the benchmark on a quiet machine.** A run beside the app's frame captures read 30–38 %
slower with identical fingerprints; rerun with the app idle, it matched the previous slice.

