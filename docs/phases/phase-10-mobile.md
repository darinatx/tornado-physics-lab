# Phase 10 — Mobile Friendly

Status: Ready to build (added 2026-12-09 at the user's request, ahead of richer houses and
trees; Spec 21 approved 2026-12-09)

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
- [ ] Slice A: MOB-01 to MOB-04, MOB-15 pass; layout demo reviewed by the user
- [ ] Slice B: MOB-05 to MOB-07, MOB-16 pass; touch demo reviewed
- [ ] Slice C: MOB-08 to MOB-14, MOB-17 pass; existing tests pass unchanged (physics unchanged);
      30 fps held at the chosen tier on the reference phone and tablet
- [ ] Slice D: demo checklist walked on real devices; a 10-minute run without the tab being
      reloaded or killed; profile recorded; `npm run bench` shows no regression
- [ ] `npm run verify:fast` passes
- [ ] Specs updated, simplifications note and retro written; README describes mobile use
- [ ] User preliminary sign-off; tag `phase-10-prelim`; pull request into `main`

Final (`phase-10-done`): validation run in its own session, every backlog item from it decided.

## Slice notes

(none yet)
