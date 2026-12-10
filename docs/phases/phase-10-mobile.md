# Phase 10 — Mobile Friendly

Status: Not started (added 2026-12-09 at the user's request, ahead of richer houses and trees)

## Goal

The whole app works on phones and tablets, in portrait and landscape: the town sim, the storm
and radar, the storm report, the structure lab and the wind tunnel. Panels fit small screens,
everything works by touch, and the app picks a quality level that the device can hold at a
steady frame rate. The physics stays the same: a mobile run of a given seed and settings gives
the same results as on a laptop, and any setting that does change what is simulated is the
user's choice, shown in the UI and recorded in the report.

Scope agreed with the user (2026-12-09): phones and tablets; everything reachable, scaled down
on weaker devices.

## Slices

- **A — Layout:** responsive layout from ~360 px phones to tablets. On phones the panels
  become collapsible drawers or a bottom sheet over a full-screen 3D view; on tablets they stay
  beside it, narrower. Safe areas (notch, home bar), orientation changes, readable text sizes,
  touch targets at least 44 px, no information that only appears on hover. Demo: each screen
  (sim, storm panel, radar, report, lab, tunnel) on a phone and a tablet, both orientations.
- **B — Touch:** camera gestures (one finger to orbit or pan, pinch to zoom, two-finger twist
  and tilt), tap and long-press in place of hover for the probe and inspectors, tapping to
  place the detail spot and aim the lab's debris launcher, sliders and timelines that work
  with a thumb, no page scroll or browser zoom fighting the canvas. The report scrolls and its
  PDF, JSON and CSV exports work on mobile (share sheet where the browser has one). Demo: a full
  run done by touch alone.
- **C — Quality tiers:** a quality level chosen at start-up from a short measured frame test
  (not from the device's name), then held by a frame-time governor. Rendering scales first:
  pixel ratio, shadows, cloud resolution and steps, rain and hail particles, how many debris
  pieces are drawn, radar image size. Anything that changes the simulation itself (detail-zone
  size, sim rate) is never changed silently: it is a visible setting with the device's
  suggestion, and the report's reproducibility section records it. Memory stays inside mobile
  browser limits (iOS Safari especially) with the physics and radar workers running. Demo: the
  default EF4 town pass with the storm on a mid-range phone and a tablet, frame rate shown.
- **D — Device check and profile:** walk the demo checklist on a real phone and tablet (the
  dev server reached over the local network), a sustained 10-minute run for heat throttling,
  and the phase's profiling slice for the mobile frame. Desktop behaviour and benchmark
  results unchanged.

## Specs touched

- 21 — Mobile and touch: new (layout breakpoints, gestures, quality tiers, mobile frame
  target, memory budget). Written and approved in the phase's spec step.
- [00 — Overview](../specs/00-overview.md): mobile performance target beside the laptop one
- [06 — Rendering](../specs/06-rendering.md): quality tiers, pixel ratio, cloud and particle scaling
- [07 — Instruments](../specs/07-instruments.md): touch interaction for the probe, panels and readouts
- [13 — Structure lab](../specs/13-structure-lab.md), [16 — Storm report](../specs/16-storm-report.md),
  [20 — Radar](../specs/20-radar.md): small-screen layouts; the report records any sim-changing
  quality setting
- [18 — Benchmark](../specs/18-benchmark.md): how the mobile frame is measured (a browser-side
  check, not a new bench scene unless the user agrees to one)

## Exit criteria (whole phase)

- [ ] Spec 21 approved (scope agreed by the user); the mobile frame target set by measurement
- [ ] Slice A: layout criteria pass; demo reviewed by the user on a phone and a tablet
- [ ] Slice B: touch criteria pass; a full run done by touch reviewed
- [ ] Slice C: the target frame rate held on the reference devices; physics results unchanged
      (existing tests pass unchanged); sim-changing settings shown and recorded
- [ ] Slice D: demo checklist walked on real devices; profile recorded; desktop `npm run bench`
      shows no regression
- [ ] All tests pass; `npm run verify:fast` passes
- [ ] Specs updated, simplifications note and retro written; README describes mobile use
- [ ] User sign-off; commit tagged `phase-10-prelim`
