# Spec 21 — Mobile and touch

Status: Approved (v1.12) — Phase 10, Phase 14. Requested by the user 2026-12-09 (phones and tablets; every
feature reachable, scaled down on weaker devices). Technical choices are made below
(CLAUDE.md rule 1).

## Purpose

The app works on phones and tablets, in portrait and landscape: the town sim with the storm and
radar, the inspectors, the storm report and the structure lab. Panels fit the screen, every
control works by touch, and the picture scales to what the device's GPU can hold. The
simulation does not change: a run on a phone gives the same results as the same run on a
laptop. A slower device shows it the way a slow laptop does, in slow motion with the sim-rate
readout, never with different physics.

Today (measured 2026-12-09): no layout rules for small screens (the lil-gui control panel covers
most of a 375 px phone and overlaps the readout, radar and hints); touch is one-finger pan and
two-finger pinch only, and the keyboard's turn, tilt and height keys have no touch equivalent;
inspection is by mouse hover; the storm layer takes 25–27.5 ms of GPU per 1080p frame on an
Apple M5 (BL-033), far beyond a phone.

## Model

### Layout modes

The mode comes from the viewport's CSS size and the primary pointer (`matchMedia`), never from
the user-agent string, and is recomputed on resize and orientation change.

| Mode | When | Layout |
|---|---|---|
| **Wide** | width ≥ 1024 px | Today's layout: left column (readout, pins), control panel on the right, bottom column (hint, status), radar bottom-left. One change: the left column ends 12 px above the radar card (it ran behind it, so a long pin list went under the radar). |
| **Medium** | 600 ≤ width < 1024 px, height ≥ 500 px | The same arrangement, narrower: left column 240 px, control panel 280 px. The bottom column runs along the bottom from the left edge to the panel (beside the left column there is too little room), the radar card sits above it, over room kept for one status line whether or not it is showing (v1.8: the card doesn't jump when the status appears), and the show-instruments button sits above the panel. |
| **Compact** | width < 600 px, height ≥ 500 px (phones in portrait) | Full-screen 3D view. A compact readout strip at the top (EF rating, wind, stage). The control panel lives in a **bottom sheet** with three heights (peek, half, full). Between strip and sheet, stacked up from the sheet: the status line, then the radar card (toggled from the peek bar); each is shown only where it fits. |
| **Landscape compact** | height < 500 px and width < 1024 px (phones sideways) | Full-screen 3D view; the compact readout top-left; the control panel in a **side drawer** on the right (min(340 px, 45% of the width)), opened from an edge tab, with the run controls in its head; the radar card top-right of the free area where it fits beside the readout (closed drawer: yes on phones; open: usually no); the show-instruments button bottom-left and the status line along the bottom. |

Rules in every mode:
- **No overlap.** Panels never cover each other (Spec 07 v1.10's columns). In the compact modes
  the sheet or drawer covers the 3D view only; the readout, radar card and hints move or hide to
  stay clear of it.
- **The peek bar** (compact) keeps the run controls always in reach: ▶/⏸, 🌪 Spawn or ↻ Restart,
  the speed, the camera Views menu, and buttons to open the radar card and the report. On
  phones the radar card is the scope alone (its Views menu moves to the peek bar), so it fits
  between the strip and the sheet. The peek bar fits a 375 px phone; narrower ones scroll it.
  The sheet's handle steps through its heights on a tap and snaps to the nearest on a drag.
- **Safe areas.** Content stays inside `env(safe-area-inset-*)` (notch, rounded corners, home
  bar), with `viewport-fit=cover`.
- **Touch sizing.** With a coarse primary pointer, every control's hit area is at least 44 ×
  44 CSS px (Apple HIG; WCAG 2.5.5), and text is at least 12 px. lil-gui is kept and resized
  through its CSS variables (row height, font size), not replaced.
- **No hover-only information.** Everything shown on hover (tooltips, the probe) is also
  reachable by tap (below). Panel help text that is a `title` tooltip on desktop gets an ⓘ tap
  target on touch.
- **The keyboard hint** (WASD, arrows) is replaced on touch by a short gesture hint, shown until
  the first touch on the view, and a ? button that shows it again for 6 s. The hint names only
  the gestures that work so far (slice A: drag, pinch, tap); slice B adds twist and tilt.
- **Dev checks.** `?touch` in the URL turns on touch sizing with a mouse (tablets can't be
  emulated with touch at ≥ 768 px). In dev builds `auditLayout()` and `auditAllStates()` check
  the page as laid out (overlaps, safe area, small controls, small text) in every panel state.
- **Orientation change** keeps the sim running, the camera pose and the panel state (open
  sections, sheet height); the view resizes within one frame.

The **storm report** is a scrolling page: one column below 600 px; wide tables scroll sideways
in their own box; the track map fits the width and can be pinch-zoomed inside the report.
The **structure lab** uses the same modes and the same sheet or drawer for its panel.

### Touch

On the 3D canvas, `touch-action: none` (the browser neither scrolls nor zooms the page); in the
sheet, drawer and report, the browser scrolls as usual.

| Gesture | Action | Desktop equivalent |
|---|---|---|
| One-finger drag | slide over the ground (pan) | left-drag |
| Pinch | move toward / away from the point between the fingers | wheel (zoom to cursor) |
| Two-finger twist | turn the camera in place (yaw): the scene turns with the fingers | right-drag sideways, ←/→ |
| Two-finger drag up/down (fingers moving together) | tilt the view (pitch): up looks up | right-drag up/down, Q/E |
| Three-finger drag up/down | camera height: up rises | ↑/↓ |
| Tap | inspect and pin (probe, house inspector) | hover + click |
| Tap in the lab after 🎯 fire | fire the launcher at that surface | click |
| Double-tap | fly the camera halfway to the tapped point (ground or house), looking at it | — |

- **One gesture at a time.** A two-finger gesture is classified by its first ~10 px of
  movement into pinch, twist or tilt from the change in finger spacing, angle and midpoint, then
  locked until the fingers lift (so a pinch doesn't also turn). Thresholds in `src/config`.
  A third finger before the two-finger gesture is classified makes it a height drag; after, it
  is ignored. Lifting some fingers ends nothing: the gesture holds its class, doing nothing more,
  until all have lifted (one remaining finger doesn't start a pan).
- **Same input, same change (MOB-07).** A twist of θ turns by θ, as ←/→ held for θ / turn rate;
  a two-finger drag of d px tilts by the right-drag's turn per pixel × d, as Q/E held for the
  matching time; a three-finger drag of d px changes height as ↑/↓ held for d / 200 s.
- **Tap vs drag.** A touch that moves less than 8 px and lifts within 300 ms is a tap; anything
  else is a drag and never probes or pins. A tap acts once the double-tap window (300 ms) has
  passed without a second tap, so a double tap doesn't also pin. A finger on the view shows no
  hover tooltip; the tap's pin card has the readings.
- **Double tap** flies over 0.6 s (eased) to halfway between the camera and the tapped point,
  looking at it, and stops follow.
- **Camera height:** pinch changes distance along the view ray, as the wheel does; the floors
  that keep the camera above ground apply as on desktop (Spec 06).
- **Moving the camera stops follow,** as on desktop.
- **Pins on touch.** A tap pins; the pinned card has a ✕. In Compact, a tap elsewhere moves the
  pin (one pin at a time) and the card shows just above the sheet's peek bar, inside the sheet,
  instead of over the view; in the other modes pins add up as with a mouse.
- **Exports** (report PDF, JSON, CSV; debris recordings): through the Web Share API with a file
  where the browser offers it (iOS, Android) and the pointer is coarse, else a normal download
  (a mouse keeps the download: desktop browsers that can share would otherwise open a share
  sheet where users expect a file). PDF is the browser's print
  sheet, as on desktop.

### Quality tiers

Render-only. A tier sets how the picture is drawn; it never changes the simulation, its
timestep, its random draws or what the report records about the storm. All tiers draw every
feature (no feature is switched off): they draw it at lower resolution or with fewer samples.

| Setting | High | Medium | Low |
|---|---|---|---|
| Pixel ratio (cap) | min(device, 2) | min(device, 1.5) | 1 |
| Cloud volume march resolution (× drawing buffer) | 0.35 | 0.25 | 0.18 |
| Cloud march steps (× High) | 1 | 0.75 | 0.5 |
| Density, light and skylight bakes | every frame | every 2nd frame | every 3rd frame |
| Dust tracers drawn (cap) | 40,000 | 20,000 | 10,000 |
| Tree shapes (Spec 15 v1.6) | today's | fewer sides | fewer sides, plain crowns |
| Stripped-leaf tracers (cap, Spec 15 v1.8) | 6,000 | 3,000 | 1,500 |
| Glass shards (cap, Spec 06 v1.52) | 4,000 | 4,000 | 2,500 |

Rain and hail are drawn inside the cloud march (there are no rain particles), so the march's
resolution and steps scale them with the cloud. The storm's shadow on the town is part of the
composite pass, at the volume's resolution (there are no shadow maps). The radar scope is a 2D
canvas of at most 300 px, not GPU memory, so it is the same at every tier.

- **High is today's picture,** unchanged. With a fine pointer, Auto starts at High and leaves it
  only when the graphics card can't keep up (v1.10, below).
  On touch devices the starting tier comes from a measured frame test.
- **Frame test:** the first ~2 s after the scene loads (after 0.5 s to settle), the storm drawn
  at High; the median frame interval picks the highest tier whose estimated frame fits the
  target. The estimate is High's median × the tier's cost share (Medium 0.64, Low 0.5 of High's
  frame: the storm's GPU time per frame at a phone's size, 750 × 1624 drawn at High, measured
  in Phase 10's profiling slice on a laptop GPU: High 19.9 ms, Medium 12.7, Low 9.9; v1.5). GPU timer queries aren't used: mobile browsers mostly don't offer them. A drawn frame's
  cost is the time from it to the next animation-frame callback, drawn or skipped: the browser
  holds callbacks back while the GPU is behind, so it reads the frame's real cost down to the
  display's refresh interval, even under the 30 fps cap (where drawn frames are always ~33 ms
  apart and their spacing says nothing about headroom).
- **Governor (touch devices):** keeps the target frame rate. If the frame's median over 3 s is more than 15%
  over the target, it steps down one tier; if it is under 60% of the target's frame time for
  10 s, it steps up one. At most one change per 10 s, so it doesn't oscillate.
- **With a mouse (v1.10, the user's decision of 2026-12-24):** Auto goes down one tier after 3 s in which
  frames took more than 15% over the target on average (more than 19.2 ms: under 52 fps), at most one
  change per 10 s, and only for a slow graphics card:
  - *Not for a slow processor.* A frame in which the main thread alone was busy for longer than the
    target would be late at any tier, so it doesn't count, unless the frame took over one refresh (the target, 16.7 ms) longer
    than that work: then the card was slower still. If fewer than half the frames are left, nothing changes.
  - *A step that gains nothing is taken back.* If frames in the 3 s after a step down aren't at least 5% shorter than
    in the last second before it, the picture wasn't the cause (a browser that saves power draws at most 30 frames a second, however
    little there is to draw). Auto goes back up, and doesn't try again until the next storm, or until
    frames take 15% longer than they did then.
  - *Never up in the middle of a storm.* On a 60 Hz screen a frame takes 16.7 ms however fast the card is,
    so the room for a better picture can't be seen from the frames, only tried. A new storm (a restart, a
    new preset or town) and a resized window (once its size stays) each try one tier higher, no sooner than 10 s after the last
    change; if that is too slow, it goes down again after 3 s.
  - A frame counts for at most three times the window's median, so that one hitch doesn't weigh as a slow picture.
- **Target frame rate:** 60 fps in Wide and Medium with a fine pointer (Spec 00); **30 fps** on
  touch devices, with the redraw capped at 30 fps there. Mobile GPUs throttle under sustained
  load and the battery and heat matter on a phone; 30 fps is the usual target for heavy 3D on
  phones. The fixed physics timestep is untouched: the sim advances by real time whatever the
  frame rate (Spec 08).
- **The user can override:** Quality (Auto, High, Medium, Low) in the Display section. A manual
  pick turns the governor off, with a mouse too.
- **Cost:** two clock readings a frame and a few additions; the frames of the last 3 s are looked through four times a second (at most
  360 of them, under 0.05 ms). Physics and random draws aren't touched.
- **Reduced drawing is honest:** fewer dust tracers drawn means each drawn one stands for more:
  its opacity, then (once opacity reaches 1) its size, scale so drawn count × opacity × area
  stays High's, and the curtain reads the same density. Never a different storm.
  Debris pieces are never culled by tier: every flying piece the sim has is drawn (Spec 06).

### Simulation cost on slower devices

The physics runs as it does on desktop (main thread, workers for heavy debris
and the radar). When a device can't keep real time, the sim slows down as it does today, and the
existing sim-rate readout says so.
Whether a real phone holds real time in the default EF4 town pass is not measured (v1.5, see
Simplifications); on a phone that can't, the sim runs in slow motion and the sim-rate readout
shows it.

### Device robustness

- **WebGL context loss** (common on mobile under memory pressure or after backgrounding): the
  page shows "Restoring the view…", and on `webglcontextrestored` rebuilds its GPU resources
  (textures, render targets, the storm's bakes) from the sim's state. The sim keeps running
  throughout; no reload, no lost run.
- **Backgrounding:** while the page is hidden the sim pauses (the sim clock doesn't jump when
  it returns), the radar worker stops requesting scans, and the camera and panels come back as
  they were.
- **Memory:** GPU textures and render targets are counted (an in-app tally of bytes allocated
  per tier). Working budget ≤ 300 MB GPU at Low (measured 134 MB in emulation; v1.5: not
  checked on a real phone, see Simplifications).

### Reference devices

- **Phone:** a mid-range phone from 2022–2024 (Apple A15/A16 class, e.g. iPhone 13–15; or a
  Pixel 7a-class Android). Safari on iOS and Chrome on Android.
- **Tablet:** a base iPad (A14, 10th generation) or an M1 iPad Air.
- The devices the tiers aim at. v1.5: not tested on them (the user's decision at the
  preliminary gate); layout and touch are checked in the browser's device emulation.
- **Whatever devices the user has** (v1.4): the user doesn't know their models, so the app
  reports what matters itself. **Display → Diagnostics** shows one block of text: viewport
  (CSS px) and pixel ratio, drawing-buffer size, layout mode and pointer, the GPU's name (where
  the browser tells it), drawn frames per second and the median frame cost, the quality tier
  and whether Auto chose it, GPU memory (the tally), and the sim rate (sim seconds per real
  second against the speed setting). A Copy button copies it. A screenshot or the copied text
  from a device is how its numbers get reported.

## Interface

- `src/ui/layout.ts`: `layoutMode({ width, height, coarse }) → "wide" | "medium" | "compact" |
  "landscape"`; applies the mode as a class on `<body>`; the sheet and drawer.
- `src/ui/touch.ts`: the gesture classifier (pure: touch points over time → pan, pinch, twist,
  tilt, tap, double-tap) and its binding to the renderer's camera.
- `src/render/quality.ts`: `QUALITY_TIERS` (the table above, in `src/config/render.ts`), the frame
  test and the governor (pure: frame times → tier), and `applyTier(view, tier)`.
- The renderer exposes the per-tier knobs (pixel ratio, storm volume scale and steps, bake rate,
  particle and tracer caps, shadow size, radar image size) and a GPU-bytes tally.
- Panel: Display → Quality (Auto, High, Medium, Low); the current tier shown beside Auto.

## Parameters

In `src/config/render.ts` (`MOBILE`, `QUALITY_TIERS`), each with unit and source:
breakpoints (600, 1024 px width; 500 px height), touch target 44 px (Apple HIG, WCAG 2.5.5),
tap slop 8 px and 300 ms, double tap 300 ms and 30 px apart, gesture lock 10 px, three-finger
height drag 200 px per second of ↑/↓, double-tap fly 0.6 s to half the distance, governor thresholds (+15% / 60%, 3 s and 10 s
windows, 10 s between changes), target frame rates (60, 30 fps), the tier table.

## Acceptance criteria

- **MOB-01**: `layoutMode` gives Wide at ≥ 1024 px width, Medium from 600 to 1023 px with height
  ≥ 500 px, Compact below 600 px, and Landscape compact below 500 px height, for both pointer
  types; the boundaries are exact.
- **MOB-02**: In each mode, at 360 × 740, 375 × 812, 740 × 360, 768 × 1024, 1024 × 768 and
  1920 × 1080, the laid-out panels (readout, control panel or sheet, radar card, hints, status)
  don't overlap each other and lie inside the safe area (checked on the layout's computed
  rectangles).
- **MOB-03**: With a coarse pointer, every interactive control in the main panel, storm panel,
  lab panel and peek bar has a hit area at least 44 × 44 px, and no text is below 12 px.
- **MOB-04**: Wide mode with a fine pointer produces today's layout at 1920 × 1080 and
  1280 × 800: the same rectangles as before this spec, except that the left column ends 12 px
  above the radar card (without a radar, as before); hidden instruments leave only the button,
  in the corner.
- **MOB-05**: The gesture classifier gives pan for one moving finger, and pinch, twist or tilt
  for two from their first 10 px of movement, then keeps that class until the fingers lift;
  recorded synthetic gestures of each kind classify correctly, and a pinch with a few degrees of
  incidental rotation does not turn the camera.
- **MOB-06**: A touch under 8 px of movement and 300 ms is a tap and pins; any longer or larger
  touch is a drag and never pins; a double tap flies to the point.
- **MOB-07**: Every keyboard-only camera action (turn, tilt, height) has a touch gesture that
  produces the same camera change as the key for the same amount of input (a twist of θ turns
  by the same yaw as the turn keys over the matching time).
- **MOB-08**: Quality tiers are render-only: the benchmark scenes' fingerprints are the same
  under High, Medium and Low, and a seeded run's storm record (Spec 16) is identical across tiers.
- **MOB-09**: The governor steps down after 3 s of median frames more than 15% over the target,
  steps up after 10 s under 60% of it, changes at most once per 10 s, and doesn't oscillate on
  a frame-time trace that sits at the boundary. (With a fine pointer: MOB-20.)
- **MOB-10**: The frame test picks the highest tier whose estimated frame time fits the target,
  from a recorded set of frame-time samples; a manual Quality pick turns the governor off.
- **MOB-11**: High's settings equal today's (pixel ratio cap 2, volume scale 0.35, today's step
  count, bake rates and caps); each lower tier lowers each setting or keeps it, never raises one.
- **MOB-12**: Fewer dust tracers drawn keeps the curtain's look: at each tier, drawn count ×
  per-tracer opacity × per-tracer area stays within 10% of High's.
- **MOB-13**: After a WebGL context loss and restore, the view redraws the current sim state
  (the same houses, debris, storm stage) and the sim's time and state are as if no loss had
  happened.
- **MOB-14**: While the page is hidden the sim doesn't advance; on return the sim clock resumes
  from where it stopped (no jump up to `maxFrameDt`, no catch-up burst).
- **MOB-15**: Orientation change or resize keeps the sim running, the camera pose, the open
  panel sections and the sheet height, and the canvas matches the new size by the next frame.
- **MOB-16**: Exports use the Web Share API with a file where it is available, and fall back to
  a download; the file's bytes are the same either way.
- **MOB-17**: The GPU-bytes tally is within 5% of the sum of the sizes of the textures and render
  targets the renderer creates, per tier, and drops when the tier goes down. (It counts at the
  WebGL calls that allocate them, so nothing the renderer creates is missed.)
- **MOB-18**: The diagnostics text gives every field above with its unit, rounds to readable
  precision, and says "unknown" for a GPU name or measurement the browser doesn't give.
- **MOB-19** (v1.8): In Medium, the radar card's rectangle is the same with the status line
  hidden and with it showing one line; the bottom column still doesn't overlap the radar.

- **MOB-20** (v1.10): With a fine pointer, Auto starts at High and goes down one tier after 3 s of
  frames averaging more than 15% over the target, at most once per 10 s (a try higher is given up after 3 s); frames whose main-thread
  work alone exceeds the target don't count unless they took over a target longer than it, and nothing changes when fewer than half do count.
  A step down that shortens frames by less than 5% is taken back within 4 s and none follows until the
  next storm or until frames are 15% longer still. It goes up only for a new storm or a resized window, one tier each. A manual pick turns it off.

Not checked on real devices (v1.5, the user's decision at the preliminary gate): the layout,
touch and tiers are checked in the browser's device emulation and on this laptop's GPU only.
See Simplifications.

## Simplifications / out of scope

- No native app or app-store build, no offline install (PWA) in this phase.
- No haptics, no device-motion camera.
- No separate mobile physics. A device too slow for real time runs in slow motion.
- No phone-specific redesign of the report's content; it reflows, it isn't shortened.
- With a mouse, the rule (MOB-20) was tried on an Apple M5 with its card overloaded on purpose, not on a slower laptop. What
  such laptops would get is estimated from a published graphics test (Phase 14, slice B3).
- A processor that is too slow isn't helped by the tiers: those frames stay late, and the storm runs in slow motion.
- The command-line wind tunnel (Spec 12) has no UI, so nothing to adapt.
- **No real-device checks** (v1.5, the user's decision at the preliminary gate). Everything is
  checked in the browser's device emulation and timed on a laptop GPU at a phone's drawn size.
  Not measured: whether a real phone or tablet holds 30 fps at the tier Auto picks, a sustained
  10-minute run (heat throttling, the browser killing the tab), real multi-touch feel (the
  gestures were checked with synthetic touches), and the cost shares on a phone's GPU, whose
  balance of fill rate to compute may differ. The frame test and governor measure on the device
  itself, so a slow phone still steps down; only the first guess may be off. Display →
  Diagnostics (MOB-18) stays, so anyone can report a device's numbers later.

## Decisions

Made by Claude (CLAUDE.md rule 1).

1. **Render-only tiers.** The user asked for the app scaled down, and the project's rule is that
   the physics is the physics. Lowering particle counts or resolution changes only the picture;
   changing the detail zone or the sim's step would give a phone different results from a
   laptop. A slow device shows slow motion, as a slow laptop already does.
2. **30 fps target on touch devices.** Mobile GPUs throttle within minutes at full load, and
   heat and battery matter on a phone. 30 fps is the common target for heavy 3D on phones and
   leaves room for the cloud march; 60 stays the target on laptops (Spec 00).
3. **Mode from size and pointer, not the user agent.** User-agent sniffing misreads iPads (they
   report as Macs) and foldables; the viewport and the pointer are what the layout depends on.
4. **Keep lil-gui, resize it.** Replacing the control panel would be a large rewrite of every
   panel; lil-gui's CSS variables give touch-sized rows, and the sheet or drawer gives it room.
5. **Bottom sheet in portrait, side drawer in landscape.** A sheet keeps the run controls under
   the thumb in portrait; in landscape a sheet would leave almost no view, so a drawer at the
   side keeps the view's full height.
6. **A gesture is locked to one class.** Pinch, twist and tilt combined in one gesture make the
   camera drift; locking after the first movement is the standard map-app behaviour.
7. **Tiers measured, not guessed from the device.** GPU names are hidden or vague in mobile
   browsers, and devices of one name throttle differently; the frame test and governor measure
   what this device does now.
8. **Context loss rebuilds, doesn't reload.** The sim lives outside the GL context, so the run
   continues and only the GPU resources are rebuilt.
9. **The layout is computed, then applied.** One pure function gives every panel's rectangle
   from the measured sizes and the user's panel state; the page places its panels on exactly
   those. The overlap and safe-area checks then test what the page does, in node, for every
   size and state, and media-query CSS only styles each mode.
10. **The left column stops above the radar** in Wide (v1.1): the only change to the desktop
    layout. A long pin list used to run under the radar card; no other rectangle moved.
11. **Panels between the strip and the sheet give way.** On a phone the 3D view comes first:
    the status line and radar card show only where they fit, and come back when the sheet is
    lowered, instead of shrinking the scope below legibility.

12. **Three fingers for height** (v1.2). Pinch moves along the view ray, which changes height
    only partly; ↑/↓ needs its own gesture, and two-finger drags are taken by tilt. A
    three-finger vertical drag is the free one; how well it works with system gestures is a
    real-device question, not checked (v1.5, see Simplifications).
13. **Double tap flies halfway** (v1.2): the map-app double-tap zoom, so repeated double taps
    close in on a point without overshooting it.
14. **One pin at a time in Compact** (v1.2): a phone has room for one card above the peek bar;
    with more room (tablets) pins add up as on desktop.

15. **Auto is High with a mouse** (v1.3; replaced by decision 22 in v1.10): the governor only runs on touch devices. On a laptop
    it would lower today's picture whenever the storm is heavy. The user kept it so on BL-033
    (2026-12-14).
16. **Tiers scale what the renderer has** (v1.3): the v1.0 table named rain particles, shadow
    maps and a radar image size, none of which this renderer has; the tiers scale the knobs that
    exist and carry the cost (resolution, march steps, bakes, dust).
17. **The GPU tally counts at the WebGL calls** (v1.3): wrapping the texture and renderbuffer
    allocation calls counts everything three.js makes, including its own targets, without a
    list to keep in step.

18. **A diagnostics readout instead of device names** (v1.4): the user doesn't know their phone's
    and tablet's models, and a model name wouldn't give the frame cost, tier or memory anyway;
    the device reports them itself.

19. **Measured cost shares from a laptop at a phone's size** (v1.5): with no real device, the
    storm's GPU time per tier at 750 × 1624 on this laptop's GPU is the best measurement
    available, and closer than the v1.0 pixel-count guesses (Low was 0.35 by pixels; measured
    0.5, since the fixed-size passes don't shrink with the screen).
20. **No splat on frames without a bake** (v1.5): only the density bake reads the splatted
    parcel grids, so on frames a lower tier skips the bake the splat is skipped too (Low's storm
    frame 11.6 → 9.9 ms). High bakes every frame, so High is unchanged.
21. **Medium keeps room for the status line under the radar** (v1.8): the status line comes and
    goes (slow motion, the detail zone, the end of a run), and a card that rides on it moves with
    every change; a fixed slot of one line keeps it still. A status that wraps to more lines
    still pushes it up, rather than covering it.
22. **With a mouse, Auto may lower the picture** (v1.10, the user, 2026-12-24, with Phase 14's figures: at High an Iris Xe laptop
    is estimated at 26–35 fps, at Low 41–59). On this Mac nothing changes in a window; full screen (3024 × 1700) close to the tornado High
    takes 20 ms and Medium 10, so it goes to Medium there.
23. **The average, not the median, with a mouse** (v1.10): on a 60 Hz screen a frame takes one refresh or two, so at 50 fps the median says 16.7 ms,
    on time. The average is what the frame rate is made of.
24. **No separate frame test with a mouse** (v1.10): it runs before there is a tornado, when the picture is cheapest, and a wrong pick would
    cost a fast laptop its picture. Starting at High costs a slow one a few rough seconds, once.
25. **Slow graphics told from a slow processor by the main thread's own time** (v1.10): graphics timers would say it outright, but Firefox and Safari
    don't offer them, and they cost time themselves. That time isn't the processor's alone: the main thread also waits for an overloaded card
    (900 m from an EF4, 6 ms of it at 640 × 360 and 17 at 5400 × 3040), hence the second half of the test.

## Changelog

- v1.12 (2026-12-28): a cap on flying glass shards per tier (Spec 06 v1.52, REND-48). Approved.

- v1.11 (2026-12-28, the user's decision): no detail spot to place in the storm (Spec 09 v0.32); its tap leaves the table and MOB-06. Approved.
- v1.10 (2026-12-24, Phase 14 slice B3): with a mouse, Auto lowers the picture when the graphics card can't keep up (MOB-20,
  decisions 22–25), by the user's decision; MOB-09 is about touch devices only. The tiers themselves are unchanged. Approved.
- v1.9 (2026-12-16, Phase 11 demo): a cap on stripped-leaf tracers per tier (Spec 15 v1.8).
- v1.8 (2026-12-16, Phase 11 demo): Medium keeps one status line's room under the radar card
  (decision 21, MOB-19); the user saw the card jump up each time the slow-motion line appeared.
- v1.7 (2026-12-14, Phase 11 slice C part 2c): tree shapes per tier (Spec 15 v1.6, TREE-14).

- v1.6 (2026-12-14, BL-033): Auto stays High with a mouse, by the user's decision (the storm's
  GPU cost on desktop); wording only, no behaviour change.

- v1.5 (2026-12-10, preliminary gate): real-device checks dropped by the user's decision,
  recorded in Simplifications; cost shares measured in the profiling slice (Medium 0.64, Low
  0.5); the splat skipped on frames without a bake. Decisions 19 and 20.

- v1.4 (2026-12-10, slice D prep): Display → Diagnostics, a readout of the device's measurements
  for the real-device checks (MOB-18), since the user's device models aren't known.

- v1.3 (2026-12-10, slice C): the tier table lists the renderer's real knobs (no rain particles,
  shadow maps or GPU radar image exist); MOB-12 is about dust only, with size taking over once
  opacity reaches 1; with a mouse Auto is High and the governor off; the frame test uses frame
  intervals and working cost shares; a frame's cost is measured to the next frame callback, so
  the 30 fps cap doesn't hide headroom; the GPU tally counts at the WebGL allocation calls and
  starts again from zero when the context is lost; `applyTier` is in `src/ui/qualityUi.ts` (it
  sets the storm layer's settings, which render code below ui shouldn't reach into).

- v1.2 (2026-12-10, slice B): three-finger drag for camera height (MOB-07 needs a gesture for
  ↑/↓); twist, tilt and height mappings stated; a locked gesture holds its class until all
  fingers lift; a tap waits out the double-tap window; double tap flies halfway to the point; in
  Compact a tap moves the one pin, shown above the peek bar; the share sheet only with a coarse
  pointer; no hover tooltip under a finger.

- v1.1 (2026-12-10, slice A): Wide's left column ends above the radar card (MOB-04); Medium's
  bottom column runs under the radar; Landscape compact needs width < 1024 px too, and places
  the show-instruments button bottom-left; on phones the radar card's Views menu moves to the
  peek bar; panels between the strip and the sheet show only where they fit; the hint names
  only the gestures that work so far; `?touch` and the layout audit for checks.
- v1.0 (2026-12-09): written for Phase 10 from the user's scope (phones and tablets, everything
  reachable, scaled down); approved.
