# Spec 20 — Radar

Status: Approved (v1.9) — Phases 9 and 12. Requested by the user 2026-12-09. Technical choices are made
below (CLAUDE.md rule 1).

Describes the radar the proof of concept built (`poc/storm/radar.ts`, local branch
`poc/phase-10-storm`), which Phase 9 moves into the sim. The storm it scans is
[Spec 11](11-storm-structure.md).

## Purpose

A radar scope the way a forecaster sees the storm: reflectivity with the hook echo, velocity and
storm-relative velocity with the tornado's couplet, and correlation coefficient with a debris
signature made from the sim's own flying debris. Every product comes from the sim's state
(the storm's precipitation and wind, the sim's tornado and debris), measured the way a WSR-88D
measures it.

## Model

### Site and scan

- **Site:** put down ~50 km south-west of the storm when the storm starts (storm frame
  (−30, −40) km), then **fixed on the ground**: as the storm moves, its range and bearing change.
  The scope's label gives the radar's direction and range from the storm.
- **Lowest tilt:** 0.5° elevation; beam height over a 4/3-earth (standard refraction).
- **Bins:** 0.5° × 250 m (super-resolution), drawn in polar geometry.
- **Beam:** 0.95° half-power width (~1.0° effective while turning), Gaussian across; the pulse
  averages its 250 m along. Each bin's value is the echo-weighted mean over that volume (5
  azimuth × 3 range samples).
- **Scope:** 32 km square, north-up, 10 km grid; updated every 0.4 s.
- **Sensitivity:** the weakest detectable echo is ~−7.5 dBZ at 50 km, falling off as r².

### Reflectivity

- From the storm's precipitation grid: dBZ = 8 + 62 (1 − e^(−1.5 P)), with a few dB of bin-to-bin
  speckle.
- *(v1.9)* **The hook.** While a Classic storm's tornado is mature its hook reaches round to the south and its south-east side is open; it wraps on round the tornado as the storm occludes. An HP storm's wraps all the way, as before. Rain in
  the rear-flank downdraft's dry air is thinner. The rain that is drawn comes from this same echo; the hook's few large drops block a third of the light other rain of the same echo does (extinction goes with N·D², echo with N·D⁶).
- Three-body scatter spike: a 60+ dBZ hail core throws a faint 5–20 dBZ spike radially beyond it.
- Lofted debris adds its own echo (the debris ball), below. It is the only debris echo: the
  precipitation grid has no debris term, so a tornado with nothing lofted adds no echo.
- Displayed from 5 dBZ on the standard scale.

### Clear-air echo

Insects in the warm boundary layer (~1.5 km deep), everywhere and before the storm forms:
about −3 to +7 dBZ, a patchy texture fixed to the ground, weighted by how much of the beam is
still inside the layer, with a mild dip in the RFD's clear slot. Velocity and CC show echo above
the noise floor (+3 dB), so at the storm's range the scope has data everywhere.

### Velocity

- **True radial velocity:** the storm wind (Spec 11: environment, cold pool, mesocyclone, RFD,
  the sim's tornado) averaged over the beam volume, plus turbulence the pulse volume resolves
  (1–5 km eddies, ~2 m/s in the inflow, more in the outflow and near the mesocyclone).
- **Measurement noise:** ~1 m/s in strong echo, rising to several m/s as the echo nears the noise
  floor.
- **Folding:** Nyquist 27 m/s; a measured value folds into ±27 m/s.
- **Unfolding:** by continuity with the neighbouring bins (along and across the beam): the
  unfolding closest to a neighbour wins, so a couplet that changes by less than V_N between bins
  is recovered, and one that jumps more than that from every neighbour keeps its fold.
- **Storm-relative velocity:** the storm's motion's radial part removed.
- **Display:** the standard green-to-red scale, read continuously (no banding).

### Correlation coefficient (ρhv)

- **Rain:** 0.985, smooth; the hail shaft (≥ 57 dBZ) dips to ~0.93 in patches.
- **Non-weather** (insects, the TBSS spike, speckle): low and noisy, 0.15–0.9.
- **Debris:** 0.3–0.4 on its own; a mixed volume weights rain and debris by their echo.
- **Estimate noise:** grows as the signal nears the noise floor, so weak echo and echo edges
  speckle, some above 1.
- **Display:** the standard dual-pol scale (blues low, green 0.75–0.8, yellow 0.85–0.9, orange to
  red 0.93–0.95, dark red to magenta for rain, pink at 1).

### Debris signature

From the sim's own airborne debris pieces (Spec 04), each counted as the real objects it stands
for, binned on a 100 m grid round the tornado:

- **Backscatter per piece:** its tumbling mean, a quarter of its surface times its power
  reflectivity |R|² at 10.7 cm: the bulk dielectric value (√ε − 1)/(√ε + 1), or less for a sheet
  much thinner than the wavelength (π t (ε − 1)/λ); steel reflects fully. Permittivity: vinyl
  siding and shingles 3, glass 6, wall chunks 4, wood and panels 2.5, garage doors steel.
- **Wet paper and insulation** *(v1.8)*: their water (Spec 04 v3.3) is what reflects. Paper: the
  sheet and its free water (what it holds beyond the 0.3 of its mass bound in its fibres) as thin
  layers, which add for a field along the sheet: `|R| = π·(t_p(ε_p − 1) + t_w(ε_w − 1))/λ`, with
  t_w the free water's volume over the sheet's area (at most water's bulk value, 0.8).
  Insulation: the water as randomly oriented needles in the tuft,
  `ε = ε_dry + (f/3)(ε_w − 1)(1 + 4/(ε_w + 1))` (Polder–van Santen, dilute; f its volume
  fraction), then the bulk or thin-sheet rule as before. Liquid water ε_w = 81 (|ε − 1| of
  80 − 17i, S band at ~10 °C); above the melting level (4 km) ice, ε 3.17 at 917 kg/m³. A sheet
  holding its own mass of water reflects ~980× its dry value (~3.6× frozen); a tuft ~460×
  (~5× frozen).
- **Beam weighting:** each piece weighted by where it sits in the beam's vertical pattern at its
  range, so only debris lofted to the beam's height shows.
- **Reflectivity:** Ze from the backscatter per volume (S band, |K|² 0.93), added to the rain's.

## Acceptance criteria

- **RADAR-01** The site is fixed on the ground: the storm's range and bearing from it change as
  the storm moves, and the scope's label reports them.
- **RADAR-02** Bins are 0.5° × 250 m in polar geometry; a bin's value is the echo-weighted mean
  over the 0.95° beam and the 250 m pulse.
- **RADAR-03** Reflectivity follows the precipitation grid by the stated mapping; a 60+ dBZ core
  throws a TBSS spike beyond it.
- **RADAR-04** The tornado on velocity is the sim's own (peak speed, core radius, decay, spin),
  changes with it, and is absent before the tornado is spawned.
- **RADAR-05** Velocity folds at ±27 m/s and is unfolded by continuity; where the field changes by
  more than V_N between a bin and every neighbour, the fold stays.
- **RADAR-06** Storm-relative velocity equals velocity minus the storm motion's radial part.
- **RADAR-07** Clear-air echo exists before the storm forms (under 20 dBZ, not shaped like the
  storm), covering over 99 % of the scope (the insects are patchy: a few small gaps where they dip
  under the noise floor); with the mature storm, velocity and CC have data everywhere (no voids).
- **RADAR-08** CC: rain 0.97–0.99, hail shaft lower, non-weather echo low and noisy, noise growing
  as SNR falls.
- **RADAR-09** Debris signature: computed from the sim's airborne pieces by the stated
  backscatter and beam weighting (pieces low in the beam's pattern count for less); with no
  airborne debris, there is none (reflectivity at the tornado is the rain's alone, whatever the
  tornado's strength); over a destroyed town the tornado shows a coherent low-CC area
  (< 0.5 at its core) with reflectivity raised by over 10 dB.
- **RADAR-10** Velocity texture: turbulence and estimate noise as stated; the noise grows as SNR
  falls.
- **RADAR-11** Off the main thread: the radar computes in a worker from a snapshot of the state it
  needs, one scan at a time (a newer request replaces one waiting); the main thread's cost per
  update (binning the debris, copying and posting the scan) is under 1 ms. Asked for it, the worker
  also fills the storm's rain grid (Spec 11, ~60 ms) at the scan's time, scans that echo, and
  returns the grids with the pixels, identical to the grid computed on the main thread.
- **RADAR-12** Determinism: the same state gives the same scope.

- **RADAR-13** *(v1.5, Phase 12, BL-038; v1.6)*: The debris signature counts the aloft pieces
  (Spec 04 v3.0) with the flying ones, by the same binning. With a violent tornado lofting debris
  at a steady rate (as through a town) under a Classic storm's winds aloft: at 95 km (beam centre
  ~1.3 km) the area with CC < 0.8 and Z > 45 dBZ is larger than with v1.4's cloud-base removal;
  over 5 min of lofting the debris's centroid moves downstream (along the winds aloft) and the
  area at 50 km grows; once lofting stops (the tornado has left the town) the aloft debris's area
  at 50 km shrinks as it spreads and falls out.
- **RADAR-14** *(v1.7, Phase 12 slice D2)*: Paper and insulation (Spec 04 v3.2) are binned with the
  other debris by the same rule: paper as a 0.1 mm sheet (ε 2.5), insulation as fiberglass in
  air (ε 1.012: 0.4% glass by volume, Maxwell Garnett). Dry, one real sheet or tuft has a
  cross-section under 1e-6 m², so a whole tracer (2,000 sheets, or 100,000 tufts) adds less than
  one shingle (0.012 m²).
- **RADAR-15** *(v1.8, Phase 12 slice D3)*: Wet paper and insulation: a dry piece reflects as
  RADAR-14; a sheet holding its own mass of water has the layer rule's |R|² (±1e-9 relative),
  500–2,000× its dry value, and frozen (above the melting level) under 10×; a tuft holding its
  own mass the mixing rule's, over 100×; in the debris echo a wet tracer adds its quarter
  surface × |R|² × the objects it stands for, by its water and height.

- **RADAR-16** *(v1.9)*: The drawn hook: with a mature Classic storm the echo 1.0–1.6 km south-east of the tornado is under half of what it is without the rule, and west of it at least 0.6 of it; by the end of the occlusion it has
  wrapped on round, to over a quarter of it there. Wherever there is rain to see there is echo, and the other way round (over 15 dBZ). The field the sim reads (Spec 11's cold pool, wet debris) is the one without the rule, bit for bit.

## Simplifications

- One tilt (0.5°); no volume scans or higher tilts.
- The beam reads the storm's low-level wind and rain at every range (one wind level).
- Fixed scan settings: Nyquist 27 m/s, one beam width, no range folding (second-trip echoes).
- Debris permittivities are representative values, not measured per material; the debris
  signature's size follows how high the sim lofts its debris (v1.5: the storm carries it to
  kilometres, Spec 04 v3.0; v1.4 removed it at the cloud base, BL-038).
- No ZDR or other dual-pol products beyond CC.
- *(v1.8)* Wet debris's water is a layer (paper) or needles (insulation) at |ε − 1| (water's loss
  part left out: ~2% in |R|); its phase follows the melting level at once.

## Decisions

- **Measured like a WSR-88D, from the sim's state:** every feature on the scope (couplet, folding,
  debris signature, clear air) comes from physics the sim already has, not from drawn shapes.
- **In a worker:** the POC computed it on the main thread at 15–27 ms per update (every 0.4 s), a
  visible frame hitch against the 16.7 ms frame. The computation moves to a worker unchanged.
- **The rain grid in the same worker** (v1.2): the radar reads the grid's echo channel, so the
  worker that scans it fills it too, at the scan's time, and sends the grids back (transferred)
  for the storm's clouds. Computed on the main thread it was a ~60 ms stall every 0.4 s
  (Spec 11, STORM-14). After a jump in time the storm still fills it at once (its clouds' rebuild
  needs it), and a grid asked for before the jump is dropped.
- **North-up scope:** the POC drew the scope in the storm frame, which is turned to the storm's
  heading; real scopes are north-up, so the moved code rotates the drawing (one change from the
  POC).
- **No drawn debris ball** (v1.4, BL-037): the storm POC's precipitation field added a ~40 dBZ
  ball at the tornado from the storm's own tornado stage, with or without debris, and with rain's
  CC. Removed: the sim's airborne pieces make the debris ball and its low CC (Debris signature),
  so an open-country tornado shows no ball, as real ones over open country show little.
- **Continuity unfolding over reference-wind unfolding:** unfolding toward the storm-scale wind
  erased the couplet in the POC; continuity is what operational dealiasing does.

- **One echo for the eye and the radar (v1.9):** the hook's curtain was drawn at half its echo's share, by a factor of its own, so rain on the scope could be missing outside. It now follows from the echo by the curtains' own rule, with
  the large drops' smaller share of extinction the only difference. A closed ring round a mature Classic tornado was the radar's most unusual feature: hooks close as the storm occludes.

## Changelog

- v1.9 (2026-12-30, with Spec 11 v2.13): a mature Classic storm's hook is open to the south-east, the rear-flank downdraft dries the rain in it, and the rain one sees follows from the echo (RADAR-16). The picture and the scope only. **Cost:** none to speak of. Approved.
- v1.8 (2026-12-21, Phase 12 slice D3): wet paper and insulation (RADAR-15): rain-soaked, a sheet
  reflects ~980× and a tuft ~460× their dry values. (v1.7's "~150×" was for a sheet holding about
  a fifth of its mass in free water.) Decisions: the layer rule for paper because water and paper
  are both far thinner than the wavelength, so their contributions add; the needle mixing rule
  for fiberglass because its water sits as films along fibres. Approved.
- v1.5 (2026-12-18, Phase 12, BL-038): lofted debris stays in the sim, so the debris signature grows in height and spreads downstream (RADAR-13). Approved.
- v1.6 (2026-12-20, Phase 12, slice D): RADAR-13 restated as measured. Its area grows only while the tornado keeps lofting: in the unit test the area at 50 km went 1.0 → 1.65 km² over 5 min of steady lofting, and with lofting stopped after a minute it fell 1.54 → 0.87 km² in the next 4 min; 4 min after lofting stops the aloft debris's area is 0 (1.33 km² before), most of its mass having fallen out (35 → 88 t returned, 10 t off the map). The criterion now says both, from a steady lofting rate (a unit test in seconds), not the full EF4 town pass, whose run belongs to the validation script (`scripts/validate-tds.ts`). Approved.

- v1.4 (2026-12-09, BL-037): the precipitation grid's drawn debris ball removed; the debris echo
  comes only from the sim's airborne pieces (RADAR-09 states it). Phase 9 validation found a
  ~40 dBZ ball at the tornado with no debris, rain-like CC (`tests/validation/storm-radar.test.ts`).

- v1.3 (2026-12-10, Phase 9 pull request): RADAR-11's 1 ms main-thread budget is checked alone
  in `tests/validation/radar.timing.test.ts` (as TERR-13's budgets are); the unit test checks that
  the main thread's cost is under 5% of the scan the worker does (~1% measured). On the shared
  CI runner the wall-clock check read 1.6 ms. No change to the criterion or the code.

- v1.2 (2026-12-09, Phase 9 slice E): RADAR-11 adds the rain grid: the worker fills it when asked
  and returns it with the scan.

- v1.1 (2026-12-09, slice C): criteria state the moved code's measured behaviour: before the
  storm the clear-air echo has a few small gaps (under 1 % of the scope), none with the storm;
  debris low in the beam counts for less rather than nothing (the beam's Gaussian tail reaches
  the ground at 50 km). Code layout: the scan is `src/core/radar` (pure), the worker and its
  client `src/sim/radarWorker.ts`, `radarClient.ts`, the ground-fixed site `src/sim/radarSite.ts`,
  the scope's drawing `src/render/storm/radarScope.ts` (render, not ui: the storm layer draws it,
  and render may not import ui).

- v1.0 (2026-12-09): written from the POC (`poc/phase-10-storm`, commit 9b5a1b9); approved.
- v1.7 (2026-12-20, Phase 12, slice D2): paper and insulation in the debris signature (RADAR-14). At S band a dry sheet of paper is too thin, and fiberglass too sparse, to reflect much: they barely change the signature, as the radar's own scattering rule says. Wet (soaked by the storm's rain) paper would reflect ~150× more; pieces aren't wetted (Spec 04's simplifications). Approved.
