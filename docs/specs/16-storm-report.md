# Spec 16 — Storm Report

Status: Approved (v1.27) — Phase 8; v1.12–v1.17 Phase 12; v1.18–v1.20 Phase 13; v1.21: the run goes on until its debris is down; v1.22–v1.27 Phase 16. Requested by the user 2026-11-26.

## Purpose

When a run is over, the user gets the report a real tornado gets: a **damage survey** in the
form of a National Weather Service (NWS) survey (summary block, narrative, track map with EF
contours, survey points rated by the EF method), followed by an **engineering assessment**
like the studies written after major tornadoes (intensity over time, how the houses failed,
debris, statistics, methods). A **one-page summary** opens the report and prints on its own.

The sim knows what a survey team can't: the true wind everywhere. The report rates the storm
the way a survey would, from damage alone, and shows the true wind beside each rating, so the
user can see where the standard method rates too high or too low.

## Model

### Ending a run

- A **Stop & Report** control in the Run panel. It stops the sim (no more physics steps), keeps
  the frozen scene viewable (camera, inspector and probe still work) and opens the report.
- When the tornado's lifecycle ends (Spec 08), the run goes on until its debris is down, then stops by itself and
  the report is offered (an Open report button, not a pop-up). Repeat mode (Spec 07) skips both: the next
  tornado starts 3 s after the last one died.
- **Debris is down** *(v1.21)* when, for 5 s of sim time, nothing has been in the air above the town (the aloft pool, paper and
  insulation included, Spec 04), no loose piece or vehicle has got more than 0.5 m from where it was, and no building's damage has
  changed. It is looked at once a second of sim time. What only twitches in place doesn't hold the run up. The run stops
  3 s after the tornado's end at the soonest and 20 min after it at the latest; what is in the air then is
  counted as still in the air.
- *(v1.21)* While it waits, the status line says how many pieces are still on the move, and that Stop & Report ends the run now.
- *(v1.21)* **Lying still counts as landed:** when a run ends this way, a piece that never came fully to rest (a heavy one twitching in
  a pile) is recorded as landed where it lies. Otherwise it would be missing from the landing points and the travel distances.
- *(v1.21)* **In the app only.** The rule is the app's (`hostServices` with `untilSettled`), not the sim's: the sim runs until it is told to
  stop, as before. The benchmark, the validation storms, the lab, the frame test and the tests end their runs as they did.
- **Restart** after a report starts a new run; the report stays open until closed, and can be
  saved first.
- The report can also be built mid-run without stopping (**Preview report**), labeled
  "preliminary", as real surveys issue preliminary findings.

### Storm record (sim)

A recorder in `src/sim/` observes the sim and never changes it (like Spec 12's run record):

- **Track**, every 1 s of sim time: center position, heading, forward speed, V_max, R_max,
  peak ground-relative wind at 10 m (the EF readout's, Spec 01 and INST-02, which includes the
  near-ground overshoot), EF of that peak, lifecycle phase.
- **True wind swath:** a sparse grid of 10 m cells in tiles (like Spec 19's), created only
  where the tornado passed, each holding the peak ground-relative horizontal wind at 10 m
  above ground seen at the cell center, on the EF scale's basis: the open-terrain wind
  (`windAt` with the open class, as the EF readout uses since Spec 17 v1.1, TERR-25).
  The field's speeds are already 3-second-gust equivalent (Spec 01), so the peak is taken
  directly, with no further averaging. Cells are sampled within the **active radius**, as often
  as the peak needs: a fixed point's wind changes only as the core moves past it (the field is
  steady in the storm's frame, apart from the slow lifecycle), so between samples Δt apart it
  misses at most about v·Δt / (2·R_max) of the peak. Δt is the largest whole number of damage
  steps (30 Hz) that keeps that under 0.5%, at most 8 (0.27 s). The **active radius** is where an upper bound on the 10 m wind (tangential profile at that radius
  plus forward speed, with the overshoot and radial factors at their largest) can exceed EF0
  (29 m/s); a cell is skipped when the bound at its distance can't beat the peak it already
  holds. Beyond 1.5·R_max cells are sampled every 4th time, beyond 3·R_max every 8th (their
  wind changes more slowly; staggered so each sample covers a share of them).
  *(v1.14)* **Suction vortices** (Spec 01 v3.1) aren't steady in the storm's frame: each sweeps a
  point in about a second, its peak a cusp at r_c from its centre. Between those passes, every
  damage step samples the cells and buildings within 2·r_c of a vortex plus its travel to the
  next damage step (Ω·r_v + v times 1/30 s); beyond 2·r_c its wind is a smooth 1/ρ tail the passes
  above catch. Every pass samples out to that sweep (not every 4th). The bound adds the vortices'
  greatest speed at the radius (the nearest at |r − r_v|, every other at least half their
  spacing away), and leaves out the parent's weakening on the ring so it still falls away from
  R_max. Measured in an EF4 wedge pass: the swath holds each cell's peak of the wind every damage
  step saw within 0.2 % (2.1 % without the vortices' samples), at +0.06 ms per step on the
  worker (REP-22).
  *(v1.13)* With the storm's winds (Spec 11 v2.0) the swath is the tornado's: a cell keeps a
  sample only where the storm's share of it is at most half (below). Then the 10 m wind is at
  most twice the tornado's own part (the swirl, inflow and g·V_trans), so the bound is
  min(2·B_v, B_v + (1 − g)·S_near), with B_v the v1.5 bound on the tornado's part and S_near the
  storm wind's largest speed within 10·R_max of the axis (from the grid at each rebuild).
- *(v1.13)* **The storm's share** of a 10 m wind w at a point: the part along w of the storm's
  part of the carried wind, s = e·(1 − g)·V_storm (Spec 01 v3.0): share = (s · w) / |w|²
  (the vortex's share is 1 − share). Over half: the storm's (straight-line) wind made the peak.
- **Per building:** peak wind at 10 m at its center (sampled like the swath, on the same
  open-terrain basis, every damage update while it's within 6·R_max, or, v1.13, in the storm's
  hot zone, Spec 11 v2.1) and the storm's share at that peak (v1.13), the existing peak at
  roof height (Spec 03 `peakMph`, the local wind that loaded it),
  closest approach to the core, time of first and last failure, DOD over time (each change
  with its time, read by the recorder after each damage update; Spec 03 is unchanged), and the
  failure list (Spec 03, and Spec 09 connection failures for detailed houses), with impact
  failures marked (Spec 10).
- **Debris:** pieces launched (by kind and source building), lofted mass, the heaviest piece
  lofted, each piece's landing point and travel from its source, the farthest travel, impacts
  by surface and result (window broken, wall perforated, siding or covering torn).
- **Run metadata:** seed, preset or custom parameters, terrain class, physics step, sim time,
  app version, and the version of every spec in use.

### Survey (EF method)

Built from the record by pure functions in `src/sim/report/`, the way survey teams rate:

- **Survey points:** every building with DOD ≥ 1 is a point: DI (DI 2 for today's houses),
  DOD, construction class, and the Spec 03 survey speed (lower, expected or upper bound by
  construction quality) with its EF. Buildings in the true swath with no damage are "no damage"
  points (shown on the map, not rated).
- **Debris-damage points (v1.11, BL-030):** a survey point none of whose failures was caused
  by the wind (only debris impacts, and roof bays that fell with a wall) is marked **debris
  damage**. It stays on the map, in the table and CSV (marked) and in the counts by DOD and
  the damaged total, with its own DOD and speed, but the survey doesn't use it for the
  rating or its corroboration, the path length and width, the contours, the start and end,
  or the bias statistics: debris can damage a house far outside the damaging wind, so
  surveyors note such damage without rating the wind from it. A point with no recorded
  failure counts as wind damage.
- **Rating (corroborated, v1.9):** the highest survey speed that two survey points within
  100 m of each other both reach, i.e. the largest, over every pair of points within 100 m, of
  the lower of their two speeds (debris-damage points excluded); its EF is the rating and that speed the estimated peak wind.
  A single house can't set the rating alone: surveyors weigh one structure against its
  neighbours and rate the highest EF supported by more than one damage indicator (Edwards et
  al. 2013). The **rating point** is the pair's lower point, the **corroborating point** the
  other one. If no two points are within 100 m (an isolated house or farmstead), the highest
  point rates it alone and the report says the rating is uncorroborated. A tornado that only
  crosses open ground at its peak is rated by what it hit, as in real surveys. The report
  states the rating and, separately, the **true peak** (the swath's maximum and its EF).
- **Uncorroborated points:** points whose own EF is above the rating stay in the table, on
  the map and in the bias statistics with their own DOD and speed; the table marks them
  "not corroborated", and the summary block and Methods list them (point, DOD, class, speed,
  EF) under the rating, as a survey notes a lone structure it didn't rate on.
- **Path length:** along-track distance from the first to the last wind-damage survey point
  rated EF0 or more (DOD ≥ 1, not debris damage, survey speed ≥ 65 mph: the points the EF0
  contour outlines), projected on the track; a point the survey rates below EF0 (DI 2's DOD 1
  and 2 lower bounds, 53 and 63 mph) stays on the map and in the table. **Maximum width:** the widest
  cross-track span of those points in any 50 m along-track section. Both also given for the true swath (EF0 wind or more).
- **EF contours:** for each EF level, in 50 m along-track sections, the cross-track span of
  wind-damage survey points rated at or above it, joined into a polygon (the way NWS survey maps outline
  each rating). A point counts for the contours at its EF or the rating, whichever is lower,
  so no contour is drawn above the rating (v1.9). True-wind contours from the swath are drawn the same way, toggled on the map.
- **Start and end:** time and position of the first and last of those points, given as distance
  and compass direction from the town center (e.g. "1.2 km WSW of the town center").
- **Survey bias:** for each point, the survey speed minus the true 10 m peak; the report gives
  the mean and spread over the wind-damage points, and lists those outside the DOD's bounds.

### Full report

In order (the summary page first):

1. **Summary** (one page, below), which holds the **event summary block**: rating, estimated
   peak wind (survey), true peak wind, path length, maximum width, start and end time and
   position, forward speed and heading, duration. Deaths and injuries are left out (no people
   are simulated), with a line saying so. The block appears once, as in a survey statement.
2. **Narrative:** generated from the record by fixed sentence rules (no randomness): where it
   formed, how it grew, where the worst damage was and what it was, what it did to the
   neighborhood, how it ended.
3. **Track map:** top-down map of the town with the track, EF contours, survey points colored
   by DOD (Spec 06 colors), debris landing points (toggle), the true-wind swath (toggle).
   Click a point for its row in the survey table.
4. **Damage survey table:** one row per survey point: ID, position, DI, DOD and its
   description, construction class, survey speed and EF with the DOD's range, true peak at
   10 m and at roof height, bias, time first damaged. Sortable.
5. **Intensity timeline:** charts of peak wind with EF bands, R_max, forward speed and
   lifecycle phase over time, and damaged buildings over time.
6. **How the houses failed:** for the most damaged houses (every wind-damage house at the rated EF,
   up to 10), the failure sequence in order: time, part, roof-height wind, load against capacity,
   cause (wind: the net pressure beat the part's capacity; debris impact, with its missile;
   or a roof bay that fell with its bearing wall, which no wind load broke). Then the failure modes across the town: how often each part was
   the first to fail, and which cascades led to the highest DODs (Spec 03).
7. **Debris:** counts by kind, lofted mass, heaviest piece lofted, farthest travel and its
   piece, a travel-distance histogram, impacts by surface and result (tallied in the record,
   not kept one by one: a strong pass resolves millions of impacts), buildings damaged by
   debris alone. An impact is a piece arriving at a surface, counting its representative
   copies (Spec 10 v0.18): a piece held against a wall by the wind counts once, not once per
   step.
8. **Statistics:** buildings by DOD, by EF, share destroyed (*v1.20*: Spec 22's rule; houses from DOD 7), damaged area.
9. **Methods and limitations:** how the survey was rated, the true-wind definition, the
   model's simplifications (from each spec's Simplifications section), and the run metadata,
   enough to rerun the same storm.

### Summary

One page: the event summary block, a small track map with EF contours, a 3–5 sentence
narrative (the rating, path, worst damage and end sentences of the full narrative), and four
headline numbers (rating, peak wind, buildings destroyed, path length). The maps frame the
damage (the survey points; the swath when nothing was hit, the track when the swath is empty
too), so the contours and points are big enough to read; contour outlines are drawn over the
points with a light casing, and the contours, points, true swath and debris landings each
have a checkbox. Path widths are given in
yards with metres, as surveys give them; *(v1.15)* from half a mile (805 m) in miles and
kilometres too, as the path length is ("2,360 yd (1.34 mi, 2.16 km)"; "760 yd (695 m)").
Printing the report puts the summary on page 1; **Print summary** prints it alone.

### Look and labeling

- Laid out like an NWS damage survey statement (summary block first, plain text narrative,
  survey map) with the engineering sections after it. Speeds in mph with m/s alongside,
  distances in miles and km, as in US reports (SI internally; converted at the UI boundary).
- Marked on every page as a **simulated storm report**. No NWS logo, office name or product
  header, so it can't be taken for an official statement if shared.

### Export

- **Print / Save as PDF** through the browser, with a print stylesheet (page breaks between
  sections, maps and charts as vector graphics).
- **Data:** JSON (the record and the survey) and CSV (the survey table: a header row of the
  column names, then one row per survey point with every column). **📂 Open saved report** in
  the Run panel reloads a JSON into the same report; the survey is rebuilt from the record and
  must match the saved one, so a changed file is refused.
- **Print layout:** each section starts a new page; collapsed sections open for printing; the
  survey table prints on landscape pages in small type so every column fits; the browser's own
  print (Cmd/Ctrl+P) prints the whole report.

## Interface

```ts
// src/sim/stormRecord.ts — observes the sim through its taps (Spec 08: step, impact,
// detailFailure, debrisStep, debrisGone) and snapshot
class StormRecorder {
  constructor(sim: Sim, opts?: { appVersion?: string; specs?: Record<string, string>; townCenter?: { x: number; z: number } });
  record(): StormRecord;        // a snapshot, safe mid-run; plain data (JSON round-trips it)
  dispose(): void;              // stop observing
}

// src/sim/report/ — pure
function buildSurvey(record: StormRecord): Survey;
function surveyRows(survey: Survey, center?: { x: number; z: number }): SurveyRow[];
function buildReport(record: StormRecord, survey: Survey, opts: { preliminary: boolean; specs?: SpecDoc[] }): Report;
function narrative(record: StormRecord, survey: Survey): string[];
function summaryNarrative(record: StormRecord, survey: Survey): string[];
function reportJson(record: StormRecord, survey: Survey, preliminary: boolean): string;
function reportFromJson(text: string, specs?: SpecDoc[]): Report;   // throws on a changed file
function surveyCsv(survey: Survey, center?: { x: number; z: number }): string;
function parseSpecDoc(file: string, markdown: string): SpecDoc;     // Methods: versions, simplifications

// src/ui/report/ — the page, the Run panel's control, print and downloads
function renderReport(report: Report): string;                      // HTML with inline SVG
function showReport(report: Report, opts?: { onClose?: () => void }): { readonly open: boolean; close(): void };
function createReportControl(sim: Sim, o: { autoRepeat: () => boolean; specs?: SpecDoc[] }): ReportControl;
//   stopAndReport(), preview(), current(), tick() (stops the run when the lifecycle ends), reset()

// src/sim/settling.ts — is the debris down? (v1.21; read by hostServices with `untilSettled`)
class SettleWatch { look(sim: Sim): boolean; readonly moving: number; readonly twitching: readonly Piece[]; reset(): void }
```

## Parameters

| Name | Value | Unit | Source |
|---|---|---|---|
| Track sample interval | 1 | s | enough for the timeline; a 10 min run is 600 samples |
| Swath cell size | 10 | m | about a house width, so each house has its own cell |
| Swath and building sample interval | 1–8 | damage steps (1/30 s) | Δt ≤ 0.01·R_max / v: under 0.5% of a peak missed (a 300 m wedge at 15 m/s: 0.2 s; a 40 m rope at 8 m/s: 1/30 s) |
| Full debris scan | 0.25 | s | heights and landings; new pieces are caught every debris step |
| Swath threshold | 29 | m/s | EF0 lower bound (65 mph) |
| Survey section length | 50 | m | about two lots along the track |
| Corroboration radius | 100 | m | a block (about four lots): neighbours a surveyor compares one structure with, and inside the peak-wind core of an EF2 or stronger tornado (R_max ≥ 110 m in the presets) |
| Houses in failure sequences | 10 | — | keeps the section readable |
| Debris is down: still for | 5 | s | long enough for a piece at the top of a bounce, or creeping at 0.1 m/s (half the speed at which a held piece comes to rest, Spec 04), to show |
| Debris is down: moved | 0.5 | m | above what a piece twitches in place, below any travel the report shows |
| Longest wait for it | 1200 | s | twice what the default EF4 takes (about 610 s, v1.21) |

## Acceptance criteria

- **REP-01**: Stop & Report stops the sim (no further physics steps), keeps the scene, camera
  and inspector working, and opens the report; the end of the tornado's lifecycle stops the
  run and offers the report.
- **REP-02**: The recorder never changes the sim: the same seed with and without it gives the
  same state at every step.
- **REP-03**: Determinism: the same seed and inputs give an identical report (record, survey
  and narrative text).
- **REP-04**: The true swath matches an analytic check: a steady vortex passing cells at known
  offsets and forward speed gives, in each cell, the peak of its ground-relative 10 m wind
  computed by hand from the profile (within 1%), and no cell outside the active radius ever
  held EF0 wind.
- **REP-05**: Survey points: every building with DOD ≥ 1 is a point, with the Spec 03 survey
  speed and EF for its DOD and construction class; no other building is rated.
- **REP-06**: The rating is the EF of the corroborated speed (REP-16); a scripted track whose
  peak is over open ground is rated below its true peak, and the report shows both.
- **REP-07**: Path length and maximum width match hand-computed values for a scripted set of
  survey points (wind damage rated EF0 or more), for both the survey and the true swath.
- **REP-08**: EF contours: every wind-damage survey point rated EFn (capped at the rating) lies inside
  the EFn contour; no contour section spans a gap with no point at or above its level; no
  contour is above the rating.
- **REP-09**: The survey table matches the buildings: DOD, description, survey speed, range,
  true peaks and bias, one row per point.
- **REP-10**: Failure sequences list each chosen house's failures in time order, matching
  Spec 03 and Spec 09 failure records (load > capacity for wind-caused failures, impact
  failures marked with their missile).
- **REP-11**: Debris figures match the record: counts by kind, heaviest lofted, farthest
  travel, impacts by surface and result.
- **REP-12**: The narrative names the rating, peak wind, path length, worst-hit area and the
  end, each matching the survey, and uses no randomness.
- **REP-13**: The summary page holds the summary block, map, narrative and four headline
  numbers, and they match the full report.
- **REP-14**: Exports: the JSON reloads into an identical report; the CSV has one row per
  survey point with the table's columns; print puts the summary on page 1 and every page says
  "simulated storm report".
- **REP-16**: Corroborated rating: on scripted points, the rating speed is the largest
  lower-of-two speed over pairs within 100 m, matching a hand computation; a lone point above
  it doesn't raise the rating (a pair 101 m apart doesn't corroborate, one 100 m apart does);
  with no pair within 100 m the highest point rates alone and the survey marks the rating
  uncorroborated; the rating and corroborating points are the pair.
- **REP-17**: Uncorroborated points: every point whose EF is above the rating is listed
  (and only those), keeps its own DOD, speed and bias in the table and the statistics, is
  marked "not corroborated" in the table and CSV, and is named in the summary block and
  Methods.
- **REP-18**: Debris-damage points: a point whose failures include no wind-caused one is
  marked debris damage (and only those; a point with no failures is wind damage); it stays in
  the table, CSV, map and the counts by DOD, marked in the table and CSV; on scripted points,
  adding debris-damage points far off the track, at a higher DOD than any other, or next to the
  highest point, or a wind-damage point rated below EF0 far off the track, changes none of the rating, its corroboration, the path length and width, the
  contours, the start and end, or the bias statistics; the report's "damaged by debris alone"
  count equals the number of debris-damage points.
- **REP-15**: Cost: the recorder adds under 5% to physics step time on an EF4 town pass, and
  the report builds in under 2 s.

- **REP-19** *(v1.12, Phase 12; the user's choice 2026-12-18)*: RFD damage apart: the record keeps,
  for each building's peak wind, the storm's (straight-line) share and the vortex's; a damaged
  survey point whose peak came mainly from the storm's wind (its share over half) is marked
  "RFD / straight-line", listed apart and not rated as the tornado's (as NWS surveys do), and
  the track map shows those points in their own symbol outside the EF contours.
- **REP-20** *(v1.12)*: Lofted debris: the engineering assessment tallies debris lofted into the
  storm (pieces and real objects, mass), the highest it reached, what fell back to the ground
  (where, and the farthest from its house), and what was carried off the map, by kind; it equals
  Spec 04's ledger (DEB-16).
- **REP-21** *(v1.12)*: The narrative and track map describe the storm-steered track: its heading,
  the left turn at occlusion (where and how far) and where the tornado roped out.
- **REP-22** *(v1.14)*: With suction vortices, each swath cell holds its peak of the 10 m wind
  over every damage step within 0.5 % (never above it), and `windBound` holds the wind round the
  ring for N = 2–6 and the presets' sizes.
- **REP-24** *(v1.16)*: Paper and insulation (Spec 04 v3.2) are tallied apart in the engineering
  assessment, by kind: objects and mass released; lofted into the storm and the highest any
  reached; resting (where their mass's centre lies from the town centre, and the farthest from
  its house); held on houses; still flying; carried off the map. Each equals Spec 04's light
  ledger (±1e-9 relative); REP-20's lofted tally doesn't count them.
- **REP-25** *(v1.17)*: Wet paper and insulation (Spec 04 v3.3), by kind in the same rows: how
  many were wet (holding at least a tenth of their own mass in water, at their most: they don't
  dry), how many soaked (holding all they can) and the water they carried (kg); each equals the
  sum over the pieces (±1e-9 relative).
- **REP-26** *(v1.18)*: Every building type (Spec 22) is surveyed on its own damage indicator: its
  points carry its DI, DOD, that table's text and speeds, and count for the rating as houses do. DOD
  counts and map colors use the DI 2-equivalent DOD; *(v1.20)* "destroyed" is each building's own table's (Spec 22, BLDG-30), the
  same number as the live tally's at that moment (INST-09). A table gives each kind's number, damaged, destroyed, the DOD
  it counts as destroyed from, and worst DOD. In a town of houses only, the record, survey and CSV are as before, so saved reports still open;
  one saved before v1.20 opens with its record and survey unchanged and "destroyed" counted by the new rule.
- **REP-27** *(v1.19)*: The report's "Power poles and vehicles" section counts the poles at each DOD of DI 24, with that
  table's speeds and what broke them, and each kind of vehicle by what became of it (stood, slid, tipped,
  lofted) with the farthest. They count neither for the rating nor among the buildings (Spec 23, decision 9). A town
  without them has no such section.
- **REP-28** *(v1.21)*: In the app a run ends once its debris is down: not while a piece is aloft, paper is in the air, a loose piece
  or vehicle moves or damage changes, and 5 s after the last of them; a piece that only twitches in place doesn't hold it up, and is
  recorded as landed where it lies; with no debris it ends 3 s after the tornado, and it never waits over 20 min. The number still on the
  move reaches the page. Without the app's option a run ends 3 s after the tornado, as before v1.21.
- **REP-29** *(v1.22)*: The report is of the run and the town on screen, whichever town was there before and however often the run was begun again, also when the storm had not started yet: the same record as that of a sim
  that began with that town and seed. A report that can't be built says so on the page and why; the button never just does nothing.
- **REP-31** *(v1.26)*: Over a generated town a place is said by its roads: the one nearest to it if it is within 150 m, with the nearest road that meets that one within 260 m; else how far it is from the nearest road and on which side, up to 1.5 km. What is named is the nearest at 200 places over a small town. The hand-made towns' text is as before.
- **REP-30** *(v1.23)*: Over a generated town (Spec 24) the record grows with it: a home is in it from the step its tile joins the storm, with
  its peak wind, its damage history and its failures, as a home of any other town. The report then says how many buildings stood where the storm
  came near, not in the whole town: most of it is never laid out.
- **REP-23** *(v1.15)*: Widths read as surveys give them: yards (to the nearest 10, with thousands
  separators) with metres, and from half a mile also miles and kilometres to two decimals; the
  summary block and the narrative give the same text.

## Simplifications / out of scope

- No people: no deaths, injuries, warnings or shelter outcomes.
- No real places: generated towns and their streets have made-up names (v1.26); in the two hand-made towns positions are relative to the town center only.
- No radar section until Phase 9 (storm structure) adds radar.
- One damage indicator (DI 2) until Phases 9 and 11 add trees and building types; each adds
  its indicators to the survey.
- The survey has no human judgment beyond the Spec 03 construction-class rule and the
  corroboration rule (no surveyor disagreement, no missed buildings, no inspection of why a
  lone house failed: an uncorroborated point is set aside, never re-rated).
- A dense survey can rate one EF high where the true peak is just above a DOD's lower bound
  (accepted by the user, 2026-11-27, BL-028). DI 2's lower bounds fall in lower EF bands than
  its expected speeds (DOD 9: 142 mph, in EF3, against 170, in EF4). Standard houses reach a
  DOD with σ ≈ 0.095 in ln speed, so DI 2's range is about their 5–95% band (Spec 03), and about
  5% of them reach DOD 9 by 146 mph. A town has hundreds of houses near the peak, so in an EF3
  pass peaking at 148.6 mph, clusters of standard houses reach DOD 9, corroborate each other
  and rate EF4 (170 mph); the same happens for weak houses in an EF2 pass. A surveyor might lower
  these from context; the survey doesn't (no surveyor judgment, above). Narrowing the scatter
  enough to remove them (σ ≲ 0.04) would make the houses more alike than real ones.
  On 12 records (EF2–EF5, seeds 1, 3, 7) this affects 4: EF2 seed 1 and EF3 seeds 1, 3, 7.
- The survey's maximum width can run wider than the true EF0 swath (accepted by the user,
  2026-11-27, BL-030): at the swath's edge, standard houses that lose some siding (DOD 1,
  rated 65 mph, EF0) at true 10 m winds of 40–64 mph count for the path, the low tail of the
  capacity scatter (σ ≈ 0.095 in ln speed, Spec 03) over thousands of houses near the edge. The
  survey rates them as a real one would; it can't know their wind. On 12 records (seeds 1, 3,
  7) survey ÷ true width is −4 to +8% (EF2), +13 to +24% (EF3), +12 to +17% (EF4), 0 to +5%
  (EF5). Requiring a second damaged house within 100 m barely changes it (EF4 seed 1: 1,846 →
  1,786 m, true 1,578 m).
- No saved-run library or replay from the report (Phase 21).
- The track is sampled once a second; the timeline charts show those samples.
- The true wind is sampled, not integrated: a peak can be missed by up to 0.5% between samples
  (the sampling bound), and houses are sampled at their center only. *(v1.14)* With suction
  vortices the finest sampling is the damage step (as the damage itself): a vortex's cusp can
  fall up to (Ω·r_v + v)/(2·30 Hz·r_c)·A of the peak between two (≈0.6 % in the EF4 wedge,
  0.7 % in the EF5, against the wind the damage steps saw: 0.2 %).
- Debris landings are read every 0.25 s, so a landing time is known to within that; a piece
  that lands and lifts again between reads keeps its earlier landing.
- Contours are drawn section by section (stepped edges), not smoothed as a surveyor would draw
  them by hand.
- Impact counts are every contact the impact model resolves, including glancing and repeated
  ones (Spec 10), so they run far above the number of pieces.
- The report page is built for a desktop browser and US Letter paper.
- *(v1.21)* In the full life cycle (Spec 11) the storm's time-lapse resumes when the tornado dies, as before, while the debris comes
  down in the sim's own time: the storm on screen ages faster than the one that carries the debris.

## Decisions

- **True wind is the field's 10 m peak, not a further 3-second mean:** the EF scale rates the
  3-second gust at 10 m, and Spec 01's speeds are already 3-second-gust equivalent, so a second
  running mean would average twice and bias the true wind low. The roof-height peak is shown
  too, since that's what loaded the house.
- **Bias is measured against the 10 m wind, on the same basis as the calibration (v1.8):**
  since Spec 03 v2.5 the capacities are calibrated so each DOD's expected speed matches the
  median 10 m open-terrain peak at town houses, the basis the survey assigns, so the bias
  measures the EF method itself, not the height or the town's roughness. The Methods section
  says so and still gives the mean 10 m ÷ roof-height ratio over the survey points, as the
  difference between the wind that rates a house and the local wind that loaded it. (v1.0–v1.6:
  the calibration was at roof height and the ratio explained part of the bias, BL-029.)
- **True 10 m wind on the open-terrain basis (v1.1, after BL-021):** the DOD speeds the survey
  assigns are open-terrain 10 m gusts, and the EF readout reports that basis (Spec 17 v1.1), so
  the true wind beside each rating is on it too; otherwise town roughness would show up as a
  survey bias. The roof-height peak stays the local wind, since that's what loaded the house.
- **Swath sampled within an active radius, as often as the peak needs (v1.5):** the interval
  follows from the missed-peak bound (v·Δt / 2·R_max ≤ 0.5%), which keeps REP-04's 1%;
  sampling every damage step regardless cost 0.40 ms per step on the EF4 pass (12.8% with the
  debris scan, over REP-15's 5%). Skipping rings that can't raise any peak is Spec 19's trick
  and changes no result.
- **Spec versions in the metadata read from `docs/specs` at build time:** they can't drift
  from the documents.
- **Corroborated rating: two points within 100 m, the lower speed (v1.9, BL-028):** the
  rating was the highest of 500–3,700 points, so the low tail of the construction scatter set
  it: even with every class median on DI 2's bounds (Spec 03 v2.6), EF2–EF4 rated one EF
  above the true 10 m peak, each time from a strong house at its DOD's upper bound that failed
  well below its median. Surveyors rate the highest EF supported by more than one damage
  indicator and weigh one structure against its neighbours (Edwards et al. 2013), so the
  rating needs a second point at that speed nearby. Chosen over a count anywhere in the path
  (3 points), which treats points kilometres apart, in different winds, as corroboration, and
  over giving strong houses only the expected speed for the rating, which throws away the
  class judgment the table makes (Spec 03) instead of checking it. The lower speed of the pair
  is the one both support. The isolated-house exception keeps a tornado that hit one farmstead
  rated, as real surveys rate it.
- **Debris-damage points kept but not rated (v1.11, BL-030):** on 12 seeded records the
  survey's maximum width exceeded the true EF0 swath's in 9, by up to 23% (EF4 seed 1: 1,940 m
  against 1,578 m, set by one house 1,186 m off the track whose 28 mph wind broke nothing; its
  wall panels were broken by debris). Real debris travels that far, so the damage is real, but
  it says nothing about the wind there; survey guidance rates the wind from wind damage and
  notes debris damage separately. Chosen over a wind-speed cut (only points with EF0 wind),
  which a survey can't make because it doesn't know the wind, and over dropping the points,
  which would hide real damage from the table and the counts. The test is the failure record's
  cause, which a surveyor reads from the damage (impact marks). Bays that fell with a wall
  count with the cause that brought the wall down, so a house whose only failures are debris
  impacts and the bays they dropped is debris damage.
- **Contours capped at the rating (v1.9):** a contour above the headline EF would contradict
  it; the lone point keeps its own DOD colour on the map and its row in the table.
- **Rate only from damage, like real surveys:** it reproduces their known low bias over open
  ground, which is the point of the true-wind comparison.
- **Contours from 50 m along-track sections:** simple, deterministic, and close to how survey
  maps outline each rating; no smoothing that would draw a rating where nothing was damaged.
- **Narrative from fixed rules, not a language model:** deterministic and testable (rule 6),
  and every sentence traces to a number in the record.
- **Report builder in `src/sim/report/`, page in `src/ui/report/`:** keeps the dependency rule
  (`ui → render → sim → core`) and makes the whole report testable without a browser.
- **Browser print for PDF:** no PDF library to bundle, and vector maps and charts print sharply.

- **Positions as distance and direction from the town center (user's choice, 2026-11-26):**
  the town has no named streets yet. Phase 16 (city generation) adds a seeded town name and
  street names with the road network, and the report then uses them ("near Oak St and 3rd
  Ave"), as real reports do.
- **Wide paths in miles too (v1.15, the user asked whether to):** US surveys and Storm Data give
  widths in yards, so yards stay first. But a 2,360 yd figure is hard to picture beside a path
  length in miles, and statements for very wide tornadoes give miles too ("1.3 mi wide"). From
  half a mile, the width adds miles and kilometres; below it, miles would read "0.2 mi" and add
  nothing.

- **"Destroyed" is counted when the report is made, not saved (v1.20, BL-094):** a saved file holds the record and the survey,
  each building with its own DI and DOD, so an older file needs no conversion and the same storm gives one number whenever
  its report was saved. The rule is Spec 22's (decision 23).

- **The run waits for its debris (v1.21, the user, 2026-12-28):** 3 s was meant to let the last debris land, but it dates from before
  debris was carried by the storm (Spec 04 v3.0). Measured in the mixed town: 3 s after the default EF4 (seed 1), 1,429 pieces were aloft, 1,893
  bundles of paper and insulation in the air and 110 pieces flying near the ground; the last came down, or left the map, about 610 s after the tornado.
  After a short EF2 (seed 3) it was 380 s. Those steps cost 0.3 to 0.8 ms each, a tenth of the core's.
- **Judged by distance moved, not by being at rest (v1.21):** 29 to 33 heavy pieces of those storms never came to rest in the engine: they twitched in place for the 20 minutes and more
  they were watched. Waiting for all to rest would never end.

## Open questions

- None.

## Changelog

- v1.27 (2026-12-30, Phase 16 slice E): farm buildings are surveyed as the other types are, barns and machine sheds on DI 1, bins and silos on C-5 (REP-26, Spec 25). A bin that wasn't bolted down and rolled off counts as destroyed, though its row is the scale's first. **Cost:** none a step. Approved.
- v1.26 (2026-12-30, Phase 16 slice D): street names over a generated town (REP-31): "near Oak Street and 3rd Avenue, 1.2 km (0.7 mi) WSW of the town center" in the narrative and for the start and end; the summary names the town and how many live there. The record keeps the names of the roads round those few places. Distances there are
  from the town's middle, no longer from the middle of the path. **Cost:** nothing a step; about 10 ms when a report is made (a small town, 7 places). A sentence says "an apartment building", not "a". Approved.
- v1.25 (2026-12-29, Phase 16 slice C): in a generated town that row's numbers have seven figures (2 mm at 25 km from the path's middle), in half the room (43 bytes a piece): a 50 km path sheds about two million. The hand-made towns' stay as they were. Approved.
- v1.24 (2026-12-29, Phase 16 slice C): the record keeps each piece as a row of numbers (79 bytes in place of about 200; REP-20), since a long path through a city sheds pieces by the hundred thousand. The report gets the same entries. Approved.
- v1.23 (2026-12-29, Phase 16): over a generated town the record grows as tiles join, and the report counts what stood near the storm
  (REP-30). **Cost:** the tiles left behind aren't looked at, so a step costs by what is near, not by the length of the path; at the end only
  homes that something happened to are opened. Approved.
- v1.22 (2026-12-28, Phase 16; found by the user in the four towns): the record begins anew with every run and town (REP-29). It had told a new run by the sim's clock going back, which it doesn't when a run is begun again before its storm has started: after a change of town
  the report couldn't be built and nothing showed, or it was of the town before; in the same town it lacked when each building was damaged. **Cost:** none in a step. Approved.
- v1.21 (2026-12-28, the user's request): in the app a run goes on after the tornado until its debris is down, 20 min at most, instead of 3 s;
  what only twitches in place is recorded as landed (REP-28). Runs outside the app end as before. Approved.
- v1.20 (2026-12-23): "destroyed" is Spec 22's one rule, by building, shared with the live tally; it was house DOD 8 or its
  equal in wind (REP-26; BL-094). Approved.
- v1.19 (2026-12-22, Phase 13 slice D): power poles and vehicles (REP-27). Approved.
- v1.18 (2026-12-21, Phase 13 slice A): more than one damage indicator (REP-26); the text says
  "buildings" where it said "houses". Approved.
- v1.17 (2026-12-21, Phase 12 slice D3): wet paper and insulation in the engineering assessment
  (REP-25), since the radar's debris signature depends on it. Approved.
- v1.16 (2026-12-20, Phase 12 slice D2): paper and insulation tallied apart (REP-24), since a
  piece of paper standing for 2,000 sheets would swamp the lofted tally's objects and its
  "farthest". Approved.
- v1.15 (2026-12-20, Phase 12): widths from half a mile also in miles and kilometres; the summary
  block and the narrative share one width text, with thousands separators (REP-23). Approved.

- v1.14 (2026-12-18, Phase 12 slice C): suction vortices in the swath (REP-22): the cells and
  buildings within 2·r_c of a vortex sampled every damage step, the bound with the vortices'
  speed. Approved.
- v1.13 (2026-12-18, Phase 12 slice B, building REP-19): the storm's share defined (its part of
  the carried wind, projected on the wind); the swath is the tornado's (cells where the storm's
  share is over half keep no sample) with its bound for the storm's wind; buildings in the
  storm's hot zone are sampled too. Approved.
- v1.12 (2026-12-18, Phase 12): RFD / straight-line damage listed apart (REP-19, the user's choice); lofted debris tally (REP-20); the storm-steered track in the narrative and map (REP-21). Approved.

- v1.11 (BL-030, closed): debris-damage points (no wind-caused failure) are marked and kept in the
  table, map and DOD counts, but left out of the rating, path, contours, start and end, and
  bias, and from the failure sequences and the map's framing; the path (length, width, start
  and end) counts only wind-damage points rated EF0 or more, like the EF0 contour. "Damaged by
  debris alone" now uses the same rule (debris impacts and the bays they dropped, not debris
  impacts only). REP-18 added; REP-07 and REP-08 now over the points the path and contours use. The remaining
  extra width at the swath's edge accepted as a documented limitation (Simplifications).

- v1.10 (BL-028 closed): the remaining one-EF-high ratings were accepted as a documented
  limitation (Simplifications), after a recheck found the DOD 9 capacity scatter matches DI 2's
  bounds (`scripts/dod-scatter.ts`). No rule or criterion changed.

- v1.9 (BL-028 part 2): the rating needs corroboration, two survey points within 100 m (the
  lower speed of the pair); points above it are listed as uncorroborated and kept in the table,
  map and statistics; contours capped at the rating. REP-06 and REP-08 reworded; REP-16 and
  REP-17 added. On 12 records (EF2–EF5, seeds 1, 3, 7) ratings one EF above the true peak's
  went from 7 to 4: EF2 seeds 3 and 7 and EF4 seed 7 now match; EF2 seed 1 (two weak DOD 9
  houses 62 m apart) and EF3 seeds 1, 3, 7 (clusters of standard DOD 9 houses at 142–146 mph
  true) stay one high, corroborated by their neighbours (BL-028).

- v1.8 (BL-029): Methods and the bias decision follow Spec 03 v2.5's calibration on the 10 m
  open basis; the 10 m ÷ roof ratio is now context, not a correction to the bias.
- v1.7 (BL-031): the impact table counts arrivals (Spec 10 v0.18), so pieces pinned against
  walls no longer dominate it. The table itself is unchanged.

- v1.6 (2026-11-26, the user's demo review): the maps frame the survey points (not the whole
  swath, which squeezed the damage into a corner); contour outlines over the points with a
  light casing, smaller points, checkboxes for contours and points.
- v1.5 (2026-11-26, slice C, REP-15): the wind sampling interval follows the missed-peak bound
  instead of every damage step; debris heights and landings read every 0.25 s (new pieces every
  debris step). The recorder went from 12.8% to about 1% of the EF4 pass's physics step.
- v1.4 (2026-11-26, slice C): Open saved report; the CSV's layout; the print layout (from
  the user's review: collapsed sections and the clipped survey table).
- v1.3 (2026-11-26, the user's demo review): the event summary block is on the summary page
  only; its separate page repeated it word for word. Sections renumbered 1–9.
- v1.2 (2026-11-26, slice B): the run stops 3 s after the lifecycle ends (the repeat wait, so
  debris lands); failure causes are wind, debris impact or a bay falling with its wall (the
  model has no separate "pressure" failure: wind failures are net pressure); impacts tallied;
  summary narrative sentences and map framing stated; widths in yards.
- v1.1 (2026-11-26, slice A, after merging BL-021 from `main`): the track peak, swath and
  building 10 m peaks are on the open-terrain basis, like the EF readout (Spec 17 v1.1).
- v1.0 (2026-11-26, Phase 8 start): approved. The true wind is the field's 10 m peak with no
  second 3-second mean (Spec 01 speeds are already gust equivalent); the swath is a sparse
  tiled grid sampled at 30 Hz within an EF0 active radius instead of a fixed ± 3·R_max band
  (which misses EF0 wind beyond it on strong tornadoes); DOD history is read by the recorder,
  so Spec 03 doesn't change; bias explained against the roof-height calibration. REP-04
  rewritten to match.
- v0.1: draft at the user's request (2026-11-26): Stop & Report, storm record, EF-method
  survey with the true-wind comparison, full report and one-page summary, exports.
