# Phase 10 — Mobile Friendly

Status: Done. Preliminary sign-off 2026-12-10 (tag `phase-10-prelim`); final sign-off 2026-12-17
(tag `phase-10-done`), with its backlog items (BL-039 to BL-044) deferred. Slices A to C built,
profiled; real-device checks dropped by the user's decision (added 2026-12-09 at the user's request, ahead of richer
houses and trees; Spec 21 approved 2026-12-09)

## Goal

The whole app works on phones and tablets, in portrait and landscape: the town sim, the storm
and radar, the inspectors, the storm report and the structure lab. Panels fit small screens,
everything works by touch, and the picture scales to what the device can hold. The physics
stays the same: a mobile run of a given seed and settings gives the same results as on a
laptop, and a device too slow for real time shows slow motion, as a slow laptop does.

Scope agreed with the user (2026-12-09): phones and tablets; everything reachable, scaled down
on weaker devices. The command-line wind tunnel has no UI, so it has nothing to adapt.

Starting point (measured 2026-12-09, in the browser's device emulation): on a 375 × 812 phone
the control panel covers most of the screen and overlaps the readout, radar and hints; the lab
panel the same. On a 768 × 1024 tablet the layout holds but the text is tiny and the key hint is
squeezed into a narrow column. Touch is pan and pinch only. The storm layer is 25–27.5 ms of GPU
per 1080p frame on an Apple M5 (BL-033).

## Slices

- **A — Layout:** `layoutMode` and the four modes (Wide, Medium, Compact, Landscape compact);
  the bottom sheet with its peek bar, the side drawer, the compact readout strip, the radar
  card; safe areas; lil-gui at touch size; ⓘ for tooltip help; the gesture hint in place of the
  key hint; the report reflowed to one column; the lab in the same modes. Wide unchanged.
  MOB-01 to MOB-04, MOB-15. Demo: every screen (sim, storm panel, radar, report, lab) on a phone
  and a tablet, both orientations, in device emulation.
- **B — Touch:** the gesture classifier (pan, pinch, twist, tilt) bound to the camera; tap to
  inspect and pin, tap to place the detail spot and fire the lab's launcher, double-tap to fly;
  pins in the peek area; exports through the share sheet. MOB-05 to MOB-07, MOB-16. Demo: a full
  run by touch alone.
- **C — Quality tiers and robustness:** the tier table, the renderer's knobs, the frame test
  and governor, the Quality control; the 30 fps cap on touch devices; WebGL context loss and
  restore; pausing while hidden; the GPU-bytes tally. MOB-08 to MOB-14, MOB-17. Demo: the
  default EF4 town pass with the storm on the reference phone and tablet, tier and frame rate
  shown; whether the phone holds real time, and if not, the scope question to the user.
- **D — Devices and profile:** the demo checklist on the real phone and tablet over the local
  network; the sustained 10-minute run; the mobile frame profile (top hotspots, estimated gains
  confirmed by measurement); `npm run bench` (desktop physics unchanged).

## Specs touched

- [21 — Mobile and touch](../specs/21-mobile.md): new (MOB-01 to MOB-17)
- [00 — Overview](../specs/00-overview.md) v0.2: the mobile goal
- [06 — Rendering](../specs/06-rendering.md) v1.21: tiers and the touch camera are Spec 21;
  this spec's picture is High
- [07 — Instruments](../specs/07-instruments.md) v1.21: the mobile layout is Spec 21; this
  spec's layout is Wide
- [18 — Benchmark](../specs/18-benchmark.md) v1.1: the mobile frame is measured in the
  browser, not as a bench scene
- [13 — Structure lab](../specs/13-structure-lab.md), [16 — Storm report](../specs/16-storm-report.md),
  [20 — Radar](../specs/20-radar.md): updated in their slices if the layout changes what they
  describe

## Exit criteria

Preliminary (before `phase-10-prelim`):

- [x] Spec 21 approved (scope agreed by the user 2026-12-09)
- [x] Slice A: MOB-01 to MOB-04, MOB-15 pass; layout demo reviewed by the user (2026-12-10, in
  device emulation)
- [x] Slice B: MOB-05 to MOB-07, MOB-16 pass; touch demo reviewed (2026-12-10: the user went on
  to slice C)
- [x] Slice C: MOB-08 to MOB-14, MOB-17 pass; existing tests pass unchanged (physics unchanged).
      ~~30 fps held at the chosen tier on the reference phone and tablet~~: dropped (below)
- [x] Slice D: ~~demo checklist walked on real devices; a 10-minute run without the tab being
      reloaded or killed~~: dropped by the user at the preliminary gate (2026-12-10), recorded
      as a limitation in Spec 21 v1.5's Simplifications; profile recorded (in emulation, at a
      phone's drawn size); `npm run bench` shows no physics change
- [x] `npm run verify:fast` passes
- [x] Specs updated, simplifications note and retro written; README describes mobile use
- [x] User preliminary sign-off (2026-12-10); tag `phase-10-prelim`; pull request into `main`

Final:
- [x] Validation run in its own session; every Phase 10 backlog item decided (2026-12-17: BL-039
      to BL-044 deferred, parked in `docs/backlog.md`)
- [x] User's final sign-off; tag `phase-10-done` on `main` (2026-12-17)

## Slice notes

- **A — Layout (2026-12-10).** Spec 21 v1.1.
  - `src/ui/layout.ts` (pure): `layoutMode` and `layoutFrame`, every panel's rectangle from the
    measured sizes and the panel state. `src/ui/layoutDom.ts` measures, calls it and places the
    panels on exactly those rectangles: the control panel in a host that is the right column,
    the bottom sheet (peek bar, handle) or the side drawer (edge tab, run controls in its head).
    `MOBILE` in `src/config/render.ts`. Tests: `tests/unit/mobile.test.ts` (MOB-01 to MOB-04,
    MOB-15; MOB-02 over 6 sizes × 2 pointers × 3 sheet heights × drawer × radar open × radar
    present, 288 layouts).
  - Touch sizing: lil-gui's own variables at 44 px (needs `!important`: lil-gui's touch rule for
    nested folders is more specific), the storm panel's buttons, menus and mode switch; text at
    least 12 px. ⓘ beside every control with help text. The gesture hint on touch, gone after the
    first touch, back for 6 s from a ? button.
  - The storm panel: `mountStormPanel` returns its parts (radar card, show button, Views menu,
    life-cycle play, the speed menu in use) for the layout and the peek bar; Hide instruments is
    a body class the layout reads. The report reflows to one column below 600 px; wide tables
    scroll in their own box.
  - Checked in the browser's device emulation with `auditAllStates()` (every panel state,
    every folder open, the panel scrolled through): 360 × 740, 375 × 812 (touch), 740 × 360
    (touch), 768 × 1024 and 1024 × 768 (`?touch`), 1920 × 1080 (mouse): no overlaps, nothing
    outside the safe area, no control under 44 px, no text under 12 px; the lab at 375 × 812 and
    740 × 360 the same; the report at 375 × 812 with nothing past the right edge. Wide at
    1920 × 1080 matches the old rectangles (panel x 1605, left column x 16 / w 290, bottom
    column x 318 / w 1275, radar 12 px from the corner, button 8 px left of the panel). Rotation
    375 × 812 → 812 × 375 → back kept the sheet height, the expanded readout, the camera pose
    exactly, and the sim running (14.2 → 20.2 s); the canvas matched each size.
  - Found and fixed on the way: the hidden-column measurement (a column the layout hid measured
    0 and stayed hidden); the radar card too tall for a phone held sideways (its Views menu moved
    to the run controls); the peek bar 12 px too wide at 375 px.
  - Left: at 360 px the peek bar scrolls by 11 px. In a background tab the browser runs ~1 frame
    a second, so a reflow can lag a second there (the audit reflows first); on a device it is
    one frame. Safe-area insets are 0 in emulation; real notches are checked in slice D.
  - Benchmark: two runs, `ef4-town` 8.30 and 9.87, `detail-core` 60.18 and 55.09 ms per step,
    fingerprints `5c3b9655` and `f42cb23d` as in Phase 9: the physics is unchanged (slice A
    changes only `src/ui`, `index.html`, CSS and a render config block nothing in `src/core`,
    `src/sim` or the bench imports). The flags (`ef4-town` +11% in the second run, `detail-core`
    +19% in the first) come and go between runs of the same code: ±10% machine noise (the first
    run shared the machine with the app running in the preview), not this slice; Phase 9's runs
    read 8.56–8.99 and 55.4–57.4. Baseline not updated.
  - `npm run verify:fast`: typecheck and trace pass; one unit test failed in the full run,
    TERR-13 (a timing ratio, as after the merge from `main`), and passes alone.
- **B — Touch (2026-12-10).** Spec 21 v1.2.
  - `src/ui/touch.ts`: `GestureTracker` (pure: finger positions over time → pan, pinch, twist,
    tilt, three-finger height, tap, double tap; a two-finger gesture is classed by its first
    10 px and keeps the class until every finger lifts) and `bindTouch`, which feeds the view's
    touch pointers to it. `touchCameraStep` (in `src/render/cameraFly.ts`, as render may not
    import ui) applies twist, tilt and height with the same `lookStep` and `flyStep` the keys
    use. The renderer: `touchCamera` (pinch zooms toward the ground under the fingers, as the
    wheel does, or straight at the core while following), `flyTo` (double tap, 0.6 s eased,
    halfway to the point), and one-finger pan held off while a multi-finger gesture is on
    (OrbitControls' own two-finger dolly-and-pan is off). `TOUCH` in `src/config/render.ts`.
  - Taps go out as a `sim-tap` event on the view; the probe (pins, detail spot) and the lab
    (aim, member inspector) take them as they take a click; a finger shows no hover tooltip. In
    Compact a tap moves the one pin, and its card sits in the sheet above the peek bar (the
    sheet's peek height includes it). Exports (report JSON and CSV, debris recordings, the lab's
    files) go through `src/ui/share.ts`: the share sheet with a file on touch, else a download.
  - Tests: `tests/unit/touch.test.ts` (MOB-05 to MOB-07, MOB-16), recorded synthetic gestures.
  - Checked in the browser at 375 × 812 with synthetic touch pointers: a twist of 0.6 rad turned
    0.600 rad; a two-finger drag of 100 px tilted 0.400 rad (as a 100 px right-drag); a
    three-finger drag of 200 px rose 228 m (1 s of ↑ at that height); a pinch doubling the
    finger spacing halved the distance and didn't turn despite 4.6° of rotation; a tap pinned
    only after the double-tap window, a second tap moved the pin, a drag didn't pin, a double
    tap flew from 710 to 355 m without pinning. Layout audit clean at each sheet height with a
    pin showing; the lab's tap pins and its card moves into the sheet; with a mouse, clicks
    still add pins in the left column.
  - Found and fixed on the way: the sheet's peek height left out the pin card's margin (the peek
    bar ran 5 px off the screen); the lab's member card shares the dock's class, so the probe's
    dock now has its own marker. The phone's Views menu shows 📷 alone (it read "📷 Vie").
  - Left for slice D (real devices): how the three-finger drag sits with system gestures, and
    the feel of the thresholds.
  - Benchmark: `ef4-town` 8.60, `detail-core` 55.00 ms per step, the same fingerprints
    (`5c3b9655`, `f42cb23d`): physics unchanged. The flags (`detail-core` detail 48.2 ms, +11%;
    the small "other" columns) match slice A's quiet run (48.3 ms) and come from the old
    baseline, not this slice. Baseline not updated.
  - `npm run verify:fast`: typecheck and all 309 unit tests pass; the trace lists MOB-08 to
    MOB-14 and MOB-17 (slice C) as not yet tested, as expected mid-phase.
- **C — Quality tiers and robustness (2026-12-10).** Spec 21 v1.3.
  - The spec's tier table named rain particles, shadow maps and a GPU radar image, none of which
    this renderer has (rain is drawn inside the cloud march; the storm's shadow is part of the
    composite; the scope is a small 2D canvas). v1.3 scales what exists: pixel ratio cap,
    cloud volume resolution, march steps, the storm's bakes, the dust tracer cap.
  - `QUALITY_TIERS` and `QUALITY` in `src/config/render.ts`. `src/render/quality.ts` (pure):
    `pickTier` (frame test), `Governor`, `QualityController` (Auto or a fixed tier; with a mouse
    Auto is High and nothing changes it, decision 15), `dustDraw` (fewer tracers drawn, each
    more opaque, then larger: count × opacity × area stays High's). `src/ui/qualityUi.ts`: the
    Display → Quality menu (Auto shows the tier in use) and `applyTier`. The storm layer reads
    `stormParams.marchSteps` and `bakeEvery`; the dust layer and tracers take a cap.
  - `src/ui/frameClock.ts`: a hidden page gives no sim time and coming back doesn't jump; touch
    redraws at most 30 fps; a drawn frame's cost is measured to the next frame callback (under
    the 30 fps cap the drawn frames' spacing is always ~33 ms, which would have pinned the frame
    test at the High/Medium edge and stopped the governor ever stepping up: found in the
    browser check, fixed, spec updated). Main and the lab use it.
  - `src/render/contextGuard.ts`: on a lost WebGL context the view shows "Restoring the view…"
    and stops drawing while the sim runs on; on restore the storm rebuilds its bakes and clouds
    (`stormParams.restore`) and drawing resumes. `src/render/gpuTally.ts` counts textures and
    renderbuffers at the WebGL calls that allocate them; `view.gpuBytes()`.
  - Tests: `tests/unit/quality.test.ts` (MOB-08 to MOB-14, MOB-17).
  - Checked in the browser: the Quality menu switches tiers (storm settings 0.25 / 0.75 / every
    2nd frame at Medium, 0.18 / 0.5 / every 3rd at Low); GPU tally at this window 232.5 MB High,
    173.7 Medium, 134.0 Low, back to 232.5; the storm at Low looks nearly the same, slightly
    softer at the cloud edges. Context lost and restored three times with `WEBGL_lose_context`:
    the sim ran on through it (1.8 → 6.3 → 12.1 s), the overlay came and went, the view redrew
    the running storm, and the tally came back to 241–243 MB (it first double-counted the lost
    context's memory: now it resets on loss). Hidden page: the sim held at 3.0 s for 5 s, then
    advanced 2 s in 2 s. At 375 × 812 with touch: 30 fps cap held (180 frames in 6 s), frames
    measured 8.3 ms, the frame test kept High. Layout audit clean in every panel state.
  - Left for slice D (real devices): the cost shares (Medium 0.6, Low 0.35) and the GPU budget
    measured on the reference phone; whether the phone holds real time in the EF4 town pass
    (a scope question for the user if not, as the spec says); whether a lower tier is needed on
    the tablet.
  - Benchmark: `ef4-town` 8.44, `detail-core` 57.82 ms per step, the same fingerprints
    (`5c3b9655`, `f42cb23d`): physics unchanged (MOB-08's test checks that nothing in
    `src/core`, `src/sim` or the bench can reach the tiers). `detail-core` sits within this
    phase's spread of runs of unchanged physics (55.0 to 60.2); the flags are against the old
    baseline, as in slices A and B. Baseline not updated.
  - `npm run verify:fast` passes: typecheck, 319 unit tests, and the trace (Spec 21: 17 of 17
    criteria tested).
- **D — Devices and profile, prep (2026-12-10).** Spec 21 v1.4.
  - The user doesn't know their phone and tablet models, so the app reports what slice D
    needs itself: **Display → Diagnostics** (`src/ui/diagnostics.ts`, MOB-18): device and OS
    from the user agent, viewport and pixel ratio, drawing buffer, layout mode and pointer, GPU
    name, drawn fps and median frame cost, quality tier (Auto or chosen), GPU memory, sim rate.
    A Copy button copies it. A screenshot or the copied text from each device is the
    measurement.
  - Fixed on the way: the Quality menu's help text sat on the whole Display folder, and on touch
    its ⓘ was missing (the help buttons were added before the menu existed).
  - Checked at 375 × 812 in emulation: the readout fills in and fits the sheet; layout audit
    clean.
  - Benchmark: `ef4-town` 9.55, `detail-core` 60.21 ms per step, the same fingerprints
    (`5c3b9655`, `f42cb23d`): physics unchanged (this change is UI only). Within this phase's
    spread for unchanged physics (`ef4-town` 8.30 to 9.87, `detail-core` 55.0 to 60.2); the
    flags are against the old baseline. Baseline not updated.
  - Checks: typecheck, trace (Spec 21: 18 of 18) and all 320 unit tests pass. Two of three
    `verify:fast` runs ended with a Vitest "Timeout calling onTaskUpdate" error and one file
    counted as failed, with every test passing; the third run was clean. That's the test
    runner's worker missing a progress message during the long physics tests, not a failing
    test. If it keeps happening it's worth a backlog item (the runner's RPC timeout).
- **Profiling slice (2026-12-10, preliminary gate).** Spec 21 v1.5.
  - The user dropped the real-device checks (asked at the gate: move to the final gate, test
    now, or drop; they chose drop). Recorded in Spec 21's Simplifications; Diagnostics stays.
  - Method: phone emulation (375 × 812, drawn 750 × 1624 at High), the Chaser view on a running
    EF4 with the storm, the storm layer's frame profile (`stormParams.profile`, STORM-14) with
    queue-drained GPU timing (the timer queries read high on this Mac's Metal backend), 6 s per
    tier. CPU per frame 1.6 ms at every tier, so the frame is GPU-bound.
  - Storm GPU per frame, before: High 19.9 ms, Medium 13.6, Low 11.6. The timer-query split at
    Low: bake 35%, tornado bake 24%, splat 19%, volume 7%, composite 6%, scene 6%.
  - Hotspots and what was done:
    1. **The parcel splat runs every frame though only the bake reads it.** Lower tiers bake
       every 2nd or 3rd frame, so most splats were thrown away. Estimated 0.5–1 ms at Low.
       Done: the splat now runs only on bake frames. Measured: Low 11.6 → 9.9 ms (−1.7), Medium
       13.6 → 12.7 (−0.9), High unchanged (it bakes every frame). Same picture: the bake reads
       the same splat it would have.
    2. **The tornado bake runs every frame at every tier** (~24% at Low). Estimated 1–2.5 ms at
       Low. Not done: it changes how the funnel moves (a stale bake may stutter), so it needs a
       look. Logged as **BL-039** (perf, low).
    3. **High's composite** (16 ms of 19.9 by queue-drained timing, 8% by timer queries: the two
       methods disagree on this pass, so its real share is uncertain). It scales with the drawn
       pixels, which the tiers already cut. Nothing further this phase; the storm's desktop
       cost is BL-033.
  - Cost shares now measured (Medium 0.64, Low 0.5 of High; were guesses 0.6 and 0.35): the
    frame test's estimate for a lower tier was optimistic before, so Auto could have picked a
    tier that missed 30 fps and had the governor step down after.
  - Benchmark: `ef4-town` 9.22, `detail-core` 57.54 ms per step, the same fingerprints
    (`5c3b9655`, `f42cb23d`): physics unchanged (the change is in the storm's rendering). Within
    this phase's spread; the flags are against the old baseline, as in every slice. Baseline not
    updated.
  - `npm run verify:fast` passes: typecheck, 320 unit tests, trace (Spec 21: 18 of 18).

## Validation

Run 2026-12-10 on `validate-phase-10`, from `phase-10-prelim` (`8e92431`); it records, it changes
no code. Full record: `docs/backlog.md`, "Phase 10 validation run".

- **Run:** `npm run verify` (typecheck; 360 of 366 tests pass; the 6 failures are the known
  BL-002, BL-003, BL-007, BL-012 and BL-025 ×2, nothing new since Phase 9); `npm run trace`
  (Spec 21: 18 of 18); `npm run bench` (fingerprints `5c3b9655`, `f42cb23d`, the same as
  Phase 9: physics unchanged); a grep that nothing in `src/core` or `src/sim` reads tiers or
  layout; each MOB criterion read against its test; in the browser's device emulation at
  375 × 812, 812 × 375, 740 × 360, 768 × 1024, 1024 × 768 and 1440 × 900: the layout audit in
  every sheet and drawer state, the radar enlarged, the report and the lab; synthetic twist,
  tilt, pinch, three-finger, tap and double-tap gestures; rotation; the GPU tally per tier;
  context loss and restore; the hidden-page pause; Display → Diagnostics; Wide at 1440 × 900
  with a mouse (Auto High, governor off).
- **Passed:** layout audits clean; gestures match the keys (45° twist → 45°, a pinch with 5° of
  rotation doesn't turn); rotation keeps the run, pose, open sections and sheet height; tiers
  177 / 144 / 121 MB (High / Medium / Low) and back without a leak; the context restores with
  the sim running throughout; hidden, the sim doesn't move and doesn't jump on return; the
  desktop layout matches Spec 07 / MOB-04.
- **Found:** BL-040 (medium: the radar can't be reached in Landscape compact at 740 × 360, or
  after enlarging it at 812 × 375); BL-041 (low: the enlarged radar overflows its card in every
  mode, desktop included); BL-042 (low: the report isn't touch-sized); BL-043 (low: six MOB
  tests prove less than their criteria); BL-044 (low: Diagnostics reads 0.00× before the
  tornado spawns).
- **Not measured:** frame times, the frame test and governor in the app (the browser pane was
  hidden, so the page ran as a background page; MOB-09 and MOB-10 pass as unit tests), real
  safe-area insets, pinch-zoom of the report map, and the real-device checks already dropped
  (Simplifications).

## Simplifications note

The physics doesn't change on a phone; what's simplified is how the app was checked and how the
picture scales (Spec 21's Simplifications):
- **No real-device checks** (the user's decision at the preliminary gate). Layout and touch were
  checked in the browser's device emulation with synthetic touches; tiers were timed on a laptop
  GPU at a phone's drawn size. Not measured: 30 fps on a real phone or tablet, a 10-minute run
  (heat, the browser killing the tab), real multi-touch feel, the cost shares on a phone's GPU.
  Auto still measures on the device itself, so a slow phone steps down; only its first guess
  could be off. Display → Diagnostics reports a device's numbers if anyone checks one later.
- **The tiers scale the picture only:** pixel ratio, the storm's volume resolution, march steps
  and bake rate, the dust tracers. A phone too slow for real time runs in slow motion, as a slow
  laptop does; no separate mobile physics.
- **Auto is High with a mouse.** Desktop is untouched; whether desktop should step down too is
  BL-033.
- **No native app, offline install, haptics or device-motion camera.** The report reflows to one
  column but isn't shortened.

## Retro

**Emulation got the layout right, but it couldn't settle the questions the phase was built to
answer.** Device emulation with a layout audit (targets, overlaps, off-screen elements, tiny text)
found every layout problem quickly and reliably: the misplaced pin card, the clipped Views menu,
the help button on the wrong element. But the phase's real questions (does a phone hold 30 fps,
does it survive ten minutes, do three-finger drags fight the system) only a device answers. The
user chose to go without; the honest outcome is a spec that says what wasn't measured, rather
than criteria quietly marked done. Lesson: when a phase depends on hardware the user may not
have, ask at the spec step, not at the gate.

**Measuring the timing basis mattered more than the timing.** The first frame test timed the
gaps between drawn frames; under the 30 fps cap those are always ~33 ms, so every device would
have looked borderline and the governor could never step up. Timing a frame to the next frame
callback fixed it. The same lesson from the profile: the two GPU timing methods disagree by 2×
on the composite pass, so only changes measured both ways are trusted.

**The cheapest win was work thrown away.** Lower tiers baked less often but still splatted every
frame for bakes that never came. Skipping it saved 15% of Low's storm frame with no change to the
picture. Checking what reads a pass's output before tuning the pass found it.

**Keeping tiers render-only kept the physics safe.** A test that nothing in `src/core`, `src/sim`
or the benchmark can reach the tiers, plus unchanged bench fingerprints every slice, made "a
phone run gives the same results" a checked fact, not a promise.
