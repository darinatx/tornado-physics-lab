# Phase 13 — Building Types

Status: Done (2026-12-24; preliminary sign-off 2026-12-23). Started 2026-12-21 on branch `phase-13-building-types`; Specs 22 and 05
approved 2026-12-21, Spec 23 on 2026-12-22. Slice A built 2026-12-21, slices B, C and D 2026-12-22, slices P and E 2026-12-23.

## Goal

A town with more than houses in it. Mobile homes, apartments, shops, schools, offices, hospitals,
churches, warehouses and towers each fail in their own way at their own winds and are rated on their
own EF-scale damage indicator. The app opens on a small city that has all of them; power poles go
down in rows, and parked vehicles slide, tip and fly.

## Scope decisions (user, 2026-12-21)

- **Town:** the app opens on a mixed town, planned by hand. The houses-only town stays selectable,
  so the benchmark and the house calibration stay comparable. Generated cities come in Phase 15.
- **Skyline:** a small city. A few blocks of 2–5 story buildings, a few mid-rises, and one or two
  towers over 20 stories.
- **Detail:** houses only. The new types break part by part, not nail by nail; a detail spot there
  takes only its houses to full detail.
- **Apartments** (2026-12-22): seven separate complexes spread over the town, not one district (Spec 05
  v1.5, decision 6).
- **Two-story homes** (added by the user on 2026-12-21, after the others): among the mixed town's houses, rated as
  houses (DI 2), built in slice B.
- **Phase 12 validation:** continues in its own worktree, on the signed-off Phase 12 code, while
  this phase changes `src/core/damage`, `src/config/buildings.ts`, `src/sim/city.ts` and
  `src/render`.
- **Vehicles:** parked only, no traffic (2026-12-22).
- **Mobile home park:** it stays on the south edge, beside the metal buildings (blocks 3–4, 20–21), where
  the default EF4 crosses it (2026-12-22).
- **Weak tornadoes** (2026-12-22): EF0–EF2 stay at full strength longer by default, so they start outside
  the town and cross it (Spec 07 v1.29, decision 7).
- **BL-080** (2026-12-22): fix.
- **BL-032**, then **BL-081** (2026-12-22): fix next, on this branch.

## Specs touched

Versions as at the preliminary gate (checked in slice E). Two are new:

- [22 — Building types](../specs/22-building-types.md) v1.14 (BLDG-01 to BLDG-29)
- [23 — Power poles and vehicles](../specs/23-poles-and-vehicles.md) v1.7 (UTIL-01 to UTIL-05, VEH-01 to VEH-11)

| Spec | Version | What this phase changed |
|---|---|---|
| [03 — Damage](../specs/03-damage.md) | v2.16 | two-story homes; a house slides off its foundation instead of jumping (BL-032) |
| [04 — Debris](../specs/04-debris.md) | v3.12 | the new types' pieces; nothing left hanging, bounded gusts (DEB-35, DEB-49 to DEB-53) |
| [05 — City](../specs/05-city.md) | v1.9 | the mixed town, its streets, driveways, parking and zones (CITY-05 to CITY-15) |
| [06 — Rendering](../specs/06-rendering.md) | v1.42 | buildings, streets, poles, vehicles (REND-34 to REND-37) |
| [07 — Instruments](../specs/07-instruments.md) | v1.30 | cards for all of them, the Town control, weak tornadoes start outside the town (INST-23 to INST-25) |
| [08 — Sim loop](../specs/08-sim-loop.md) | v1.21 | all of them in the world and its mirror; the alarm for impossible values (SIM-17, SIM-18) |
| [09 — Structural mechanics](../specs/09-structure.md) | v0.25 | two-story homes stay out of the detail zone |
| [10 — Debris impacts](../specs/10-impacts.md) | v0.25 | hits on the new types; how hard a heavy piece hits (IMP-29, IMP-30) |
| [11 — Storm structure](../specs/11-storm-structure.md) | v2.5 | small things in the air lose their pale halo |
| [13 — Structure lab](../specs/13-structure-lab.md) | v1.5 | a building beside the houses (LAB-22) |
| [14 — House detail](../specs/14-house-detail.md) | v1.8 | two-story homes have no member-level detail |
| [15 — Trees](../specs/15-trees.md) | v1.17 | leaves in the air, stems held out of buildings, downtown's trees, trees on power lines (TREE-08, TREE-17) |
| [16 — Storm report](../specs/16-storm-report.md) | v1.19 | every damage indicator; poles and vehicles (REP-26, REP-27) |
| [17 — Terrain](../specs/17-terrain.md) | v1.8 | streets and pavement; no displacement height downtown (TERR-29) |
| [18 — Benchmark](../specs/18-benchmark.md) | v1.9 | `bench:heavy` (BENCH-08); cheaper records and lookups |
| [19 — Ground tracks](../specs/19-ground-tracks.md) | v1.6 | pavement doesn't scour (TERR-30, its v1.5) |

## Slices

- **A — Box buildings:** the bay-and-cell framework, the damage tables, and strip malls, big-box
  stores, warehouses and metal buildings, calibrated.
  - A1: loads, failures and DOD in `src/core/blocks` (BLDG-01 to BLDG-08, BLDG-10, BLDG-11,
    BLDG-16, BLDG-20)
  - A2: the mixed town and the sim: placement, wind sampling, roughness, the Town control (CITY-05
    to CITY-08, BLDG-14); calibration at the town's sites (BLDG-09)
  - A3: debris from and against them (BLDG-12, BLDG-13)
  - A4: drawing, inspector, report and lab (REND-34, INST-23, REP-26, LAB-22)
  - A5 (added by the user, 2026-12-21): streets, curbs and driveways in the mixed town, and pavement
    that doesn't scour (CITY-11 to CITY-13, TERR-29, TERR-30, REND-35). Road networks and street names
    stay in Phase 15.
  - Demo: an EF3 and an EF4 over the shopping strip and the industrial edge; a big box in the lab.
- **B — Light and masonry types:** mobile homes, two-story homes, apartments, the elementary school,
  churches (BLDG-17, BLDG-19, BLDG-21, CITY-10). Demo: an EF2 through the mobile home park, an EF4 over the school.
- **C — Framed buildings:** low-, mid- and high-rise, hospital, high school, shopping mall
  (BLDG-18); displacement height downtown. Demo: an EF4 through downtown.
- **D — Poles and vehicles:** Spec 23, its open sources settled first. Demo: poles down along a
  street, cars out of a parking lot.
- **P — Profiling:** the bench scenes and the mixed-town pass (BLDG-15); before/after below.
- **E — Validation and demo:** `verify:fast`, one demo for the whole phase, README, specs, retro. (The validation tests ran with the four
  fixes before it.)

Each slice ends with one `npm run bench:ab` against its start commit (CLAUDE.md rule 9). Expected
costs (to confirm): both bench scenes unchanged, since they stay in the houses-only town; the mixed
town within 10% of it. The largest risk is slice D's vehicles in the heavy-debris budget.

The trace lists criteria of unbuilt slices as missing until they are built; it must be clean at the
preliminary gate.

## Demo checklist

One walk of the whole phase, about a quarter of an hour, in place of the four slices' own (in this file's history up to `651aa86`).
Walked in the app on 2026-12-23; times are the storm's own clock. Distances are from the town's middle, the green park at the foot
of the two towers.

**1. The town in calm air.** The app opens above downtown, looking south over the shopping strip. It has 3,780 buildings, 664 power poles
and 7,771 parked vehicles. Fly round it:
- *Downtown,* in the middle: brick buildings of 2–4 stories on every side of the blocks, nine mid-rises, a 24-story and a 38-story
  glass tower, a church, parking courts behind the buildings, and the park.
- *The shopping strip,* 460 m south: four strip malls and two big-box stores, cars parked thickest near the doors.
- *South-west corner:* six warehouses, six metal buildings; just east of them the mobile home park, 98 homes along narrow lanes.
- *East of downtown* the hospital, *west* the high school with its buses, *south-east* the mall (four department stores round a
  cross of halls), *north-east* the elementary school. Seven apartment complexes; one house in five has two stories.
- *Down at a street corner:* curbs, a driveway at every garage, a power line behind the curb, cars on driveways and at the curb.

**2. A weak tornado through the mobile home park.** **EF2 · Cone tornado**, **Spawn tornado**, and fly to the park. The first
skirting goes at 50 s and the core crosses at about 1 minute. Units slide off their piers, roll and break open; 36 of the 98 roll, while homes a lane away
keep their roofs.

**3. The default EF4.** **EF4 · Violent wedge**, **Spawn tornado**. Set **Speed** to 4× between places. The dust hides what the core is over, so look
just before and after, or turn **Dust** off.
- *1 to 2 minutes, the mobile home park:* hardly a home is left whole.
- *1½ to 2¾, the shopping strip:* edge trim and roof covering first, from the windward corners, then storefronts, roof deck and the
  walls that lost their roof. What roof is left stands on its columns.
- *2 to 3, the apartments beside the mall:* roofs, then walls. In the lot's west end, 26 of 79 cars leave their stalls and jam together, dented, windows
  broken, wall panels over them.
- *3 minutes, the hospital:* right under the center. Windows, brick, the penthouse's roof; the frame stands.
- *3¾, the elementary school:* the roof goes, then the walls it was holding.

**4. What it left.** Set **Speed** to Paused at about 4¾ minutes.
- *Poles down in a row:* two streets north of the hospital's, from 650 m east to the edge of town, 16 poles in an unbroken run, nine of them pulled
  over by a broken neighbor on the wires.
- *Cars:* on their sides and roofs along the wrecked streets, some standing where their garage was. Two of nine trailers have tipped.
- *Lawns* are scoured to soil; streets, lots and driveways are not.
- *Click* the hospital, a wrecked mobile home, a pole, a car that moved: each has its card.
- **Preview report**, section 8: every kind of building on its own damage indicator, then 155 poles by what broke them and 647
  vehicles by what became of them. Its "destroyed" counts are the live tally's (BL-094).

**5. An EF4 past downtown.** Set **Direction of travel** to 345, **Restart tornado**, **Spawn tornado**. The high school at 2¼ minutes: its gym and auditorium come
down on their floors. Downtown's south-west side at 2¾: panes first, then brick and panels off the façades, offices open to the wind, street trees
stripped or uprooted. The mall at 4: its roof goes and the frame is left standing over the shops. (A new preset keeps this heading: set 60 again for the default track.)

**6. Up close.** **Structure lab**, "Building beside them": High-rise tower, or any of the 15 kinds; then **Send tornado**.

**7. The old town.** **Town**: Houses only, and back.

## Exit criteria

### Preliminary

- [x] Scope agreed (user, 2026-12-21); Specs 22 and 05 approved
- [x] Spec 23 approved, its open sources settled (2026-12-22)
- [x] Slice A: BLDG-01 to BLDG-14, BLDG-16, BLDG-20, BLDG-22, BLDG-23, CITY-05 to CITY-08, CITY-11, CITY-12, TERR-29,
      TERR-30, REND-34, REND-35, INST-23, REP-26 and LAB-22 pass; demo reviewed (the user, confirmed 2026-12-23)
- [x] Slice B: BLDG-17, BLDG-19, BLDG-21, CITY-10, and BLDG-09 for its types pass; demo reviewed
      (user, 2026-12-22)
- [x] Slice C: BLDG-18, CITY-09 (it needs every type built), and BLDG-09 for its types pass; demo reviewed (the user, 2026-12-22)
- [x] Slice D: UTIL-01 to UTIL-05, VEH-01 to VEH-11, DEB-51, REND-36, REND-37, INST-25, SIM-17, SIM-18, BENCH-08 and REP-27 pass; demo reviewed (the user, 2026-12-23).
      (All but VEH-03, which fails on one of its four figures: deferred by the user, 2026-12-23, BL-083. SIM-18 passes since the four
      fixes, and VEH-05 since slice P, at 3.97 of 4 ms now)
- [x] BLDG-15 passes; every slice within 10% on both bench scenes and within Spec 18's budgets, or
      the cost accepted by the user. (Measured after the four fixes: BLDG-15 is 1.44 against 1.10, BL-089; over budget are the sim part in the mixed
      town, 4.44 of 4 ms, and the detail zone. The user deferred the mixed town's cost to Phase 14, 2026-12-23; the detail
      zone, BL-002, was already there. BLDG-15's test keeps its limit and fails until then. Closed 2026-12-23 as a cost the user accepted until Phase 14: slice E changed only which card a click opens, so it has no cost to measure)
- [x] Profiling slice done, before/after recorded (2026-12-23)
- [x] `npm run verify:fast` passes; README updated; retro and simplifications note written (2026-12-23)
- [x] User's preliminary sign-off (2026-12-23); tag `phase-13-prelim`; pull request into `main`

### Final

- [x] Validation run in its own session (`validate-phase-13`): BLDG-09, BLDG-15, UTIL-03, VEH-03 and
      `npm run verify`; findings in `docs/backlog.md` (2026-12-23, BL-095 to BL-102; BL-053 found in the town)
- [x] Every backlog item from the phase decided by the user; "fix" items fixed (2026-12-24)
      - Fixed, from the validation: BL-053, BL-094, BL-095, BL-096, BL-101, BL-102. Found while fixing those, and fixed: BL-105 to BL-109, BL-111.
      - Deferred: BL-083, BL-089, BL-091, BL-093, BL-097, BL-099, BL-100, BL-103, BL-104, BL-110, BL-112 to BL-115.
      - Accepted: BL-098 (Spec 23 v1.8).
      - No last full run or full benchmark after the fixes (the user, 2026-12-24): each fix's checks are in its pull request. The whole storm
        with the alarm and the pass-through check ran before BL-108's last commit, and the three-spot test before BL-108 and BL-111 were together.
- [x] User's final sign-off, by merging the pull request that closes the phase; tag `phase-13-done` on its merge commit; README status updated

## Slice notes

### Slice A — box buildings (2026-12-21)

**Built.** Typed buildings ("blocks", `src/core/blocks/`): walls in bays and roofs in cells, one state
byte and one capacity each. Loads by zone with internal pressure, load paths (a wall loses its brace
with its roof deck; a metal building's frames fall in turn), and a DOD read from the EF scale's own
table for each type (`src/config/damageIndicators.ts`). Strip malls (DI 10), big-box stores (DI 12),
warehouses (DI 23) and metal buildings (DI 21), calibrated at their sites in the mixed town
(`src/sim/mixedTown.ts`, the app's default; tests, benchmark and house calibration stay on the
houses-only town). They shed debris, are hit by it, stop it and carry it on their roofs, in the light
field and in both rigid-body engines. Drawn in one draw call (`src/render/blocks.ts`); in the
inspector, the tally, the storm report and, as a building beside the houses, the lab.

**Found on the way.**
- *Pass-through.* The first test over 24 buildings counted 47 crossings, from three causes: thin walls
  tested only where a piece's box first touched; a piece leaving one wall hiding its hit on another;
  and pieces just under a roof lifted through it. All fixed.
- *The checker itself* was too lenient: it let a move through a standing wall if the mirror-image bay
  was open, or anywhere in a bay whose window was broken. It now judges the true bay and the true
  opening (within 5 cm), and a test shows it catches a crossing of every standing part. With it: 0
  crossings in 5.5 million piece moves over 160 ruined buildings, 40 of each type.
- *Saved reports.* A new field in the survey would have made every saved report refuse to open (the
  file is checked against a rebuilt survey). The house-equivalent DOD is worked out when shown instead.
- *In-process detail engine.* It was not told of typed buildings until the first restart. The app
  wasn't affected (its workers rebuild the town), the lab and tests were.
- *Seen in the app:* grass streets between parking lots (now paved), "toe-nailed roof" on a strip
  mall's card, "houses destroyed" in the report's headline.

**A5, after the user's look at the demo (2026-12-21).**
- *Streets* (user's request): streets, curbs, driveways and lot entrances, in the cover the roughness
  uses and in the ground's drawing (Spec 05 v1.3, 06 v1.36, 17 v1.6). Trees standing on them are left out.
  In the standing town they change the near-ground wind at under 1% of the interior's nodes: the
  buildings' roughness dominates until they are flattened.
- *Pavement scoured like a field* (seen by the user): paved cells summed a scour dose, and the drawing
  read soil from it. None is summed there now; debris still marks pavement (Spec 19 v1.5, TERR-30).
- *Roofs standing on nothing* (seen by the user): only a cell right on a fallen wall came down. Now
  columns or joists carry the rest and the walls must brace it, or the patch falls (Spec 22 v1.3,
  BLDG-22). The columns are drawn.
- *Rooftop units in the air* (seen by the user): two causes. Units at rest on a roof are handed from the
  rigid-body world to the debris field, which didn't tell heavy pieces when their roof went; and a body
  woken as its support went could be put back to sleep before it moved. In a big-box pass (V_peak 80 m/s,
  45 s) 12 units hung at roof height before and none after (BLDG-23).
- *Strip malls too small* (the user): 120–170 m long instead of 50–100.
- *Recalibrated* (BLDG-09): all four types pass. The strip mall's roof went from 0.50 to 0.85 of its
  engineering strength, so the missing joist rule had been hidden in the calibration. Strip mall DOD 3
  (glass) now comes 16% over its expected wind, inside its bounds, and joins big-box DOD 7 as a stated
  exception: glass keeps its engineering strength.
- *The pass-through checker* counted a door that slid flat over a parapet's top edge, its center 8 mm
  below that edge, as through it. Its 2 cm allowance for a piece resting on a surface now covers top
  edges, and a test shows 5 cm lower is still caught.
- *Debris vanished when a house shifted* (since Phase 11, on `main` too): what lay on a house or was
  stuck in it was copied to its new place still marked hidden, so it left the scene with its mass, and
  a piece stuck in the leading wall stayed behind in the air. Both now go with the house (Spec 04 v3.7,
  DEB-35). It showed once BL-063's scour calibration came in from `main` and changed the run: BLDG-13's
  mass check failed by 91 kg. That check had also counted released pieces' old records, which would
  have hidden the loss; it counts only pieces in sight now, as the houses' checks do.
- *Metal buildings too small* (the user): 60–100 × 30–45 m instead of 30–60 × 18–30, 7.3 m at the eave
  instead of 6, and recalibrated. The new size still passed BLDG-09 with the old strengths, 2–8% early at
  nearly every DOD; with the new ones DOD 1–6 are within 5% and DOD 7 and 8 within 7% (Spec 22 v1.5).
- *No parking lines* (the user): 9 × 18 ft stalls on every paved lot, in double rows up to the stores and
  in one or two rows along the street at the warehouses and metal buildings (Spec 05 v1.4, CITY-13;
  REND-35). Paint only: nothing in the physics reads it. Slice D's parked vehicles will use the stalls. The
  lots are darker so the lines read, and the pavement's round stains are gone (both the user's requests).
- **Roof and wall pieces at their real size** (the user: roofs and walls "just show like they're missing, or
  they fly off looking like they're just studs"). A failed roof cell of 40–80 m² left as one joist and
  a few narrow strips, each standing for dozens: right mass, 2–27% of the area. Now roof
  sections, lapped sheets, wall slabs, parapet lengths and frame members keep their size (Spec 22 v1.6,
  BLDG-24): 95–100% of the area, same mass. Cost, old and new code alternated twice on an EF4 pass:
  big box 10.2 → 10.1 s, strip mall 10.1 → 10.3 s for 30 simulated seconds.
- **Leaves in the air** (the user never saw any). Four faults in the drawing: the storm view hid the leaf
  layer along with the sim's dust; the leaf sprite's cut-out dropped every cluster beyond ~80 m; at the
  cap, flying leaves were recycled 2–3 s after leaving their tree, so none rose; and small things in the
  air wore a pale halo (Spec 15 v1.13, TREE-17; Spec 11 v2.5). In an EF4 pass half the leaves are now
  within ~160 m of the core, up to 500 m high. Branches do fly (about 50 pieces at once, each standing for
  ~46) but are 25–75 mm thick, so they show only close up.
- *Stores' broken windows* (the user's decision): rated at the expected value, as houses' are (Spec 22
  v1.4, BLDG-10).
- *The storm report had lost BL-062's rule* when `main` was merged: on this branch the survey reads the
  damage tables itself, so a strong house with broken windows was EF1 in the inspector and EF2 in the
  report. The two report tests that compare them had no such house in their scene. The rule is now a mark
  on the table's row, and a test covers it (Spec 03 v2.14, DMG-08).
- *No benchmark was run* for A5 (the user's instruction); slice P measures it.

**Known limits.** BLDG-09's stated exceptions: big-box DOD 7 comes about 14% below the expected wind and
strip-mall DOD 3 about 16% above.
In the lab the launcher aims at houses only.

**Tests.** `building-types`, `mixed-town`, `block-debris`, `block-views`, `lab-building` (unit) and
`building-types` (validation, BLDG-09). The trace lists only later slices' criteria and BLDG-15
(slice P).

**Cost.** `bench:ab` against f227f01, interleaved, minimum of runs: ef4-town 7.12 vs 7.80 ms/step (3
runs, load 3.1–4.9), detail-core 18.20 vs 17.92 (+2 %, 2 runs); same fingerprints in both, so the
houses-only town is unchanged (BLDG-14). A first ef4-town measurement read +11 %, in every section
alike, while tests were running on the same machine; the figure above is the rerun with nothing else
running. Read it as "no slowdown": nothing in the slice should make that scene faster. Still over
Spec 18's budgets, as before the slice: ef4-town's sim part (4.46 of 4 ms) and detail-core's detail
zone (12.46 of 4 ms).
The mixed town, the same EF4 with its core over the shopping strip (15 s window, 2 interleaved runs
each): 7.41 vs 7.87 ms/step for the houses-only town (−6 %), since a store replaces about 20 houses.
A first look at BLDG-15, whose own test comes in slice P.

### Slice B — light and masonry types (2026-12-22)

**Built.** The framework grew stories (floors that fall with the walls under them), pitched roofs with gable
ends, wood walls, brick veneer, and buildings of several blocks with one card, one rating and one row in the
report. On it: single- and double-wide mobile homes (DI 3 and 4), apartments (DI 5), the elementary school
(DI 15: two classroom wings and a gym) and churches (Canada's C-3: nave, steeple and spire). A mobile home
also slides, rolls and breaks up as one body: a force balance against its weight and the straps that hold
(BLDG-17, BLDG-26). Two-story homes are houses on 22% of the mixed town's house lots (BLDG-21; Specs 03, 09
and 10). The town has all seven apartment complexes, a 98-home park, the school and two churches; streets,
lanes, drives, stalls and trees follow their plots (CITY-10).

**Decided on the way** (Spec 22 decisions 10–16, Spec 05 decisions 7–9).
- *Apartments' share of homes:* 19% in the mixed town. 17% of the region's homes are in buildings of five or
  more units, so the ten blocks stay, though a city like Enid has about half that.
- *The park's place:* on the south edge beside the metal buildings, where the default storm crosses it. The user
  has yet to confirm it; moving it is one line (`PARK_AT`).
- *The school's broken windows* rate at the expected value, as the stores' do.
- *Party walls and floors come down in larger pieces* than slice A's block walls: see Cost.

**Found on the way.**
- *Invisible walls.* A mobile home that rolled left its walls in the rigid-body world for up to 60 steps, and
  debris bounced off nothing. They go in the same step now.
- *Rooftop units in the air again:* two hung over a big box whose whole roof was down, because they lay on other
  debris rather than on the roof itself. What lies on debris over a roof now goes with that roof.
- *The pass-through checker* called a sheet that sank 16 cm into a spire's sharp edge, and came out on the same
  side, a crossing. A spire is solid and 3.4 m across, so it now takes 20 cm.
- *Flicker* (seen in the app): the floor's edge through mobile homes' skirting, and brick through the school's
  roof edge. Surfaces that shared a plane are now a few centimeters apart.
- *Piers through a floor* (seen in the app): where a unit broke up on its own site, its floor lay on the ground
  with the block piers standing up through it. They are knocked down with the unit now.
- *Small changes to slice A's types:* light debris resting against a parapet or cross wall is let go when that
  falls, and driveways stop at their lot line.

**Checks for debris through buildings.** 16 passes over the mixed town (six seeds, V_peak 62–90 m/s, over
houses, apartments, the park, the school and both churches; the last four with the larger pieces): no crossing
in 75 million checked moves, tree trunks included, and the released mass balances in every one.

**Watched in the app** (2026-12-22): an EF2 through the park, and the violent EF4 over the east church, the school,
the north apartments and two-story homes on both sides of its track. The demo's own EF4 track, run without the
drawing, takes both school wings and the gym to DOD 9; the EF2 leaves the park's homes at every stage from
untouched to wrecked.

**After the demo** (the user's decisions, 2026-12-22):
- *Weak tornadoes start outside the town.* EF0–EF2 stay at full strength for 420, 310 and 240 s (60, 90 and
  120 before), the least that puts their start outside at every Direction and brings them to the town's edge
  at full strength. Watched in the app: an EF1 had damaged 23 buildings at 66 s; an EF0 none at 40 s, still
  outside, and 97 at 166 s. The EF2 was only checked by its test.
- *BL-080, debris left hanging over destroyed houses,* is fixed for houses as slice A fixed it for typed
  buildings (Spec 04 v3.8). Three violent passes over 220 m of the houses-only town left 3, 5 and 4 roof
  sections about 3 m up; now none. Two faults: the permanent field didn't know what its heavy pieces lay on,
  and a piece the wind pinned to a wall was put back to sleep the step the wall went.
  In the app, the violent EF4 over the houses-only town left nothing hanging in the two views taken along its path.
- *Checks:* 636 unit tests. Pass-through, seeds 1–12, 20 s: 7 pieces crossed with the fix against 5 without,
  each of the 7 at a house shifted off its foundation (BL-032), none of them a piece the fix handed back.
- *Cost,* `bench:ab` against 33ff523 (2 interleaved runs, a busy machine: load 3.4–6.0): ef4-town 9.56 vs
  9.17 ms/step (+4%; heavy pieces +8%), detail-core 22.49 vs 24.46 (−8%, noise). Both fingerprints change, as
  expected; the saved baseline stays, since no slowdown needed accepting. Over budget as before the change:
  ef4-town's sim (5.71 of 4 ms), detail-core's sim (4.65 of 4) and detail zone (15.65 of 4).
- *BL-032, debris through houses that shift off their foundations,* is fixed (Specs 03 v2.16, 04 v3.9, 10 v0.23,
  15 v1.14). The 7 crossings above had three causes. Four came of the house jumping 2 m in one step while the
  heavy-debris engine runs 8 steps behind the sim: each had the house in a different place. It now slides, 2 m in
  1.5 s, on one clock for both, and pushes or carries what it meets. Two were pieces lying across the slab's
  edge inside a shifted house, put out sideways through its wall; they now go up onto the slab. One was a
  ground snag that set a body back 12 m along its path, into a slab.
  Three faults turned up in the repeats and are fixed: a tree still on its root hinge, pushed by a sliding house,
  was thrown at 10⁵ m/s and hung the engine (seed 7), so the house now tears it loose; a gutter stuck low in
  a wall was carried into the slab (seed 18). The third was slice B's own: when several mobile homes slid in the
  same step, a roof section on one was moved once for each, 4.8 m instead of 1.2 m, through a wall (Spec 22 v1.10).
  *Pass-through after it:* none in seeds 1–24 of the 20 s town pass (cap 3,000), seeds 1–8 of a violent pass over
  the mobile home park (20 s, 90–98 homes each, mass balanced), or a 12 s detail-zone pass (seed 3). The park and
  detail runs came after the mobile-home fix, the 24 town runs just before it (that town has no mobile homes).
  Six more town seeds (25–30) gave two crossings of another kind, both treetops at houses on their foundations:
  one speared a gable at 29 m/s and stopped 0.5 m inside, one pressed 2.7 cm through a roof for a step. Logged as
  BL-081, fixed next (below).
  Nothing hanging in three violent passes; nothing faster than 150 m/s in three more town passes. In the app, the
  EF4 over the mixed town: a two-story home slid 2 m off its slab in 1.6 s, watched frame by frame.
  *Validation:* IMP-17, IMP-19, HSE-12 and DEB-24 pass.
  *Cost:* the first `bench:ab` against 5a2802c read ef4-town +18%. The slide's fields were added to and deleted
  from house objects, which made them slow to read everywhere; they are now there from the start, with the same
  end state. After that, old and new side by side over the bench's window (one run each): ef4-town 10.88 vs
  10.64 ms/step (+2%), detail-core 25.86 vs 24.35 (+6%, its untouched detail section +7%). The saved baseline
  stays. Over budget as before the change: ef4-town's sim, detail-core's sim and detail zone; ef4-town's heavy
  debris (4.59 of 4 ms) reads over for old (4.33) and new alike.
- *BL-081, treetops through houses on their foundations,* is fixed (Spec 15 v1.15, TREE-08, decision 28). It
  wasn't tunnelling. A top caught by two surfaces in one step (a slab stops its crown, the wind drives on its
  butt) spins, and the contact solver lets a stem end through. In seed 30 the top came in through an end wall
  that was already down, and its butt flicked up through the roof. After each step the stem's nine points are
  now held on their side of every standing surface, as its hull points already were against slabs.
  Throwing tops at single buildings in 35–75 m/s winds showed the size of it. Before: 2 of 70,000 at a house,
  and 16 of 5,500 at the other building types (up to 12 cm), which the seeded passes had not shown. After: 0 of
  40,000 and 0 of 33,000.
  *Pass-through after it:* none in seeds 1–30 of the 20 s town pass (cap 3,000), seeds 1–3 of the violent pass over the
  mobile home park (284 homes, 180 of them slid, mass balanced), or a 12 s detail-zone pass (seed 3).
  *Cost:* old (9402244) and new side by side: ef4-town 11.44 vs 11.31 ms/step (+1%, minimum of 2
  pairs; heavy debris +3%), detail-core 26.87 vs 26.81 (0%, one pair). The saved baseline stays.

**Known limits.** BLDG-09's furthest rows: single-wide DOD 4 9% late, school DOD 3 (glass) 13% late (in passes
without debris), church DOD 3 8% and apartments DOD 5 8% early; all inside their bounds. Apartments' DOD 7 has
no wind in the scale, and only 10–14 of 240 passes reach it; the validation test had held it to the row below's
upper bound, which passed or failed by the seed, and now checks its order, as the spec says.

**Tests.** `building-types`, `block-debris`, `block-views`, `lab-building`, `mixed-town`, `streets` and
`two-story` (unit); `building-types` and `two-story` (validation, BLDG-09, BLDG-21).

**Cost.**
- *Under the core,* an EF4 pass with its core over each new zone against the houses it replaced (18 s, minimum
  of 2–3 runs): park +6%, school +2%, apartments +19 to +25%. All of the apartments' extra was in the
  rigid-body engine, from about 1,400 wall and floor pieces of six buildings. Their party walls and floors now
  come down in larger pieces (decision 16): +13 to +14%.
- *The whole town,* the violent EF4 near the middle of its track (20 s, minimum of 2 runs): 19.67 against 18.75
  ms/step for the houses-only town, +4.9%, inside BLDG-15's 10%. Its own test comes in slice P.
- *The houses-only benchmark,* `bench:ab` against 20f96d1 (2 interleaved runs, load 1.2–1.8): ef4-town 6.37 vs
  6.35 ms/step, detail-core 18.15 vs 18.17; same fingerprints, so that town is unchanged (BLDG-14). Still over
  budget as before the slice: detail-core's detail zone (12.95 of 4 ms).

### Slice C — framed buildings (2026-12-22)

**Built.** A family of buildings whose frame stands while the envelope comes off: low-rise (DI 17), mid-rise (DI 18) and high-rise
(DI 19), the hospital (DI 20: a main block and two wings), the high school (DI 16: wings, gym and auditorium) and
the shopping mall (DI 11: a hall and two anchors), with penthouses, curtain walls and inside walls (BLDG-18, BLDG-27). It is slice
A's framework with bays and cells carried by a frame, not a second one. Every type of the plan now stands in the town
(CITY-09), with its lots, stalls, walks and trees (Spec 05 v1.7, CITY-15).

**Decided on the way** (Spec 22 decisions 17–22, Spec 17 decision 9).
- *Displacement height downtown:* none. Buildings cover 26–29% of the downtown blocks. The usual formulas would lift the wind profile by 7–9 m
  over the low-rise blocks and 19–22 m beside the towers (5–7 m in the low-rise blocks of the final layout), but they hold for wide, even canopies under a deep boundary layer, not for a few blocks
  under a tornado's inflow. With it, main-street buildings would hardly be damaged by any tornado, but in downtown Nashville in
  1998 some older buildings collapsed and 35 were red-tagged ([NWS](https://www.weather.gov/ohx/19980416)).
- *Broken glass* in offices, the hospital and the high school rates at the expected value, as the stores' does: debris breaks
  58–100% of the panes lost in an EF2 or EF3, 25–72% in an EF4.
- *Damage rows by small shares of large façades* (1/50, not 1/10): 1/10 of a tower's is 40–75 panels, far more
  than its row describes, and it came too late.
- *Walls against a neighbor don't fail* (BLDG-29): 275 of the low-rises' 4,460 bays in the final layout.
- *Downtown on all four sides of its blocks* (the user's look at the first version, 2026-12-22: the giant parking lots were
  ugly). The same buildings, spread out: ten small courts behind them instead of lots, street trees, green pockets and a
  park by the towers (Spec 05 decision 11). About 100 low-rises instead of 88.

**After the user's look at the town** (2026-12-22; Spec 05 decisions 12–14):
- *The hospital and both schools* each stand on one block with their lot a 3 m walk from the doors. They had two, four and two
  blocks, mostly lawn. The other blocks have their houses back.
- *Doors and front walks:* every town house has a front and a back door, drawn while its wall stands (REND-08), and a house without a
  garage has a walk from its door to the curb (CITY-12). About 40% have no garage, as before.
- *No tree on paving:* the courts' and plazas' trees are gone or on lawn (CITY-15).
- *The green is a park* with walks: a loop, two diagonals, a round bed, a way in on each side.
- *The mall* is seven blocks instead of three (28,000 m² of ground instead of 15,000) on six town blocks instead of eight: about 2,300
  stalls instead of 4,600.
- *Big-box stores* are 145–165 m long instead of 80–130, so no bare paving lies beside them.
- *Both towers* are of standard construction; the 38-story one had drawn weak (Spec 05 decision 15).
- *Recalibrated* (BLDG-09): the mall's frames, 0.95 to 1.28 of their engineering strength; with seven blocks the first came 12% early.
- *Debris through the new buildings:* EF4 passes (seed 1, 12 s each) over the mall and a big-box store: 12.9 million piece moves, no crossing.
- No benchmark was run for these changes (the user's choice): they move buildings and add four blocks far from the benchmarks'
  houses-only town, and the paths cost one short branch per ground pixel.

**Found on the way.**
- *Debris hanging on the buildings* (seen in the app): dark panels flat on a tower's side, four floors up. After an EF4, some 450
  heavy pieces of 4,500 were off the ground downtown with nothing under them. Four causes:
  - a failed wall was as large as its bay, so it stuck between the slab above, the wall below and the walls beside it, and stood there
    as if whole. It was so for slice A's and B's types too: 4 of 7 big-box walls that failed in still air stayed upright. Walls now
    fit where they fall;
  - walls between row buildings failed as if they stood in the open;
  - a body asleep in a strong wind slept on when the wind dropped;
  - Rapier puts slowly rocking bodies to sleep by itself, and they were then kept for good where the wind had pressed them.
  Now 5–15 pieces of 800–3,200 are left up in a pass, on ledges, roof edges and other debris (BLDG-28; Spec 04 v3.10).
- *Rigid bodies through floors and walls:* eight roof sections in full passes, pushed through by the contact solver where many lay
  on one floor. A body's center is now set back, as a tree's stem was (BLDG-12).
- *Light debris through a roof:* a hit on the roof was skipped for a piece over any floor, not just the top one.
- *A parapet on every story* of a framed building; only the top one has it now.

- *A new layout moves the calibration:* the passes run at the buildings' own sites. With downtown rearranged, low-rise DOD 6 came at
  164 mph against 143 (BLDG-09); their walls are set again.

**Checks for debris through buildings.** EF4 passes on the final code (seed 1, 10 s each) over downtown, the hospital, the mall and
the high school: 21.8 million piece moves, no crossing; downtown again on its final layout: 5.7 million, no crossing. 600 bodies thrown at each of five
of the types: none.

**Watched in the app** (2026-12-22): the default EF4 over the hospital, and one on a heading of 345° past the high school, downtown
and the mall; downtown once more on its final layout. Panes go first and in patches, then façade panels near the towers' tops, brick and
parapets, roof covering from the corners. The high school's gym and auditorium come down on their floors; frames and
floors stand everywhere. Street trees are stripped, snapped and uprooted. Nothing was left hanging on a wall.

**Known limits.** BLDG-09's exceptions: every broken-glass row, the big box's DOD 7 and the mall's DOD 4 (Spec 22). Frames never
fail, so the last row of each scale is only what its envelope shows. No displacement height downtown. The default storm's center
misses downtown by about 370 m.

**Tests.** `building-types`, `block-debris`, `block-views`, `mixed-town`, `streets`, `heavy-debris` (unit) and `building-types`
(validation, BLDG-09). The trace lists only slice D's criteria and BLDG-15 (slice P).

**Cost.**
- *The houses-only benchmark,* `bench:ab` against 88607fa (3 interleaved runs): ef4-town 7.33 vs 7.93 ms/step (−8%, noise),
  detail-core 18.43 vs 18.21 (+1%). Still over Spec 18's budgets, as before the slice: ef4-town's sim part (4.35 of
  4 ms) and detail-core's detail zone (12.75 of 4 ms).
- *Its results:* detail-core's fingerprint is the last commit's; ef4-town's differs only by the wake rule (Spec 04 v3.10).
- *The mixed town,* the EF4 through downtown (8 s around the core): 7.66 ms/step against 7.31 for the houses-only town (+4.8%)
  and 7.44 before the slice (+3.0%), on the first layout; on the final one, a single run of each, 8.95 against 9.19.

### Slice D — power poles and vehicles (2026-12-22)

**Built.** 664 wood poles along the streets of the mixed town and the wires between them (DI 24), and 7,771 parked vehicles: sedans, SUVs,
pickups, minivans, school buses and semi-trailers (Spec 23). A pole breaks when the wind on it and on its wires, or what falls or flies into
them, passes its own strength; a broken one drags on its neighbors, so rows go. A vehicle slides, tips, rolls or flies as a rigid body with
its own mass, stops against what stands, and shoves what doesn't. Poles and vehicles are drawn as they lie, have cards in the inspector and a
section in the storm report.

**Measured first.** One lot and one street in an EF4 pass, before filling the town. What came of it: a parked vehicle is a number until the wind can move it or something
comes its way; the first 10 cm of a slide are worked out without a body; a stopped car is parked again at once.

**Decided on the way** (Spec 23 decisions 1–10). The mixed town only; telephone and TV lines on the poles, or they would outlast the
damage scale; what holds a car differs by direction, ground and car; poles don't rate the tornado; nothing tuned to make a check pass.

**Found on the way.**
- *Panels frozen while tipping over.* When the heavy engine is full it retires what creeps, and a panel falling over creeps: 1 to 11 in a pass
  stayed standing on edge with nothing at them, before this slice too. They now fall first (Spec 04, DEB-51).
- *Debris left leaning where a car had been:* goes back to the engine when the car leaves (VEH-07).
- *Cars froze in a full engine,* since every vehicle starts slowly. They are never retired on their way.
- *Rapier's garbage-collector bookkeeping* took 5% of the heavy engine's step. It is off now, and what the sim makes by hand it frees by hand
  (checked: nothing left after a detail zone closes).
- *One hit in five by heavy debris is recorded too weak,* since long before this slice: BL-082. Not changed here, because it would move
  the buildings' calibration.
- *A few pieces hover* up to 0.65 m, about 1 in 5,000, before this slice too: BL-085.

**Checks against published data** (validation, seeds 1 and 2):

| Check | Sim | Published | |
|---|---|---|---|
| UTIL-03: median wind at DOD 1–4 of DI 24, across the line | 84, 100, 109, 119 mph | 83, 99, 108, 118 | passes |
| UTIL-03: the same in town passes | 93, 100, 102, 104 mph | inside the bounds | passes |
| VEH-02: wind that lifts a wheel, by angle; a trailer overturned | within 5% | wind-tunnel and field tests | passes |
| VEH-03: beside EF1–EF2 houses, moved / tipped | 22% / 3% | 28% / 4% (±10) | passes |
| VEH-03: beside EF3–EF4 houses, moved / tipped | **76%** / 20% | **50%** / 18% (±10) | **moved fails** (BL-083) |
| VEH-04: vehicles, poles or debris through a building | 0 | 0 | passes |

**Watched in the app** (2026-12-22): the default EF4 to 262 s. 158 poles down, 601 vehicles more than 1 m away or over, the farthest 240 m.
Cars jammed together in two apartment lots; pickups and sedans on their sides beside driveways; two of nine trailers tipped, one slid 26 m; two buses shoved
2 m to the curb, where the lawn stopped them; an SUV standing where its garage had been.

**Dents and broken windows** (2026-12-23, asked for by the user after the demo; Spec 23 v1.2, VEH-08 and VEH-09). Each hit the engine has
on a vehicle pushes in the side it landed on, by a crash model's crush law, and breaks the windows there. Only how a vehicle looks changes: over 400
replayed steps every pose is the same to the last bit, and the engine's step 1% longer, within the noise. A damaged vehicle near the camera is 1,100 to 2,400 triangles, a whole one
as before. In the default EF4 at 156 s: 535 damaged (half of them by 18 cm or more), 365 moved, and no two vehicles into each other by more than 9 cm.
- *Found with it: vehicles hit buildings too hard.* A hit spread over two or three solver steps was counted again each step: 1.8 times
  the momentum on average, up to 3. Fixed (decision 12); VEH-03 stays where it was (71% against 72%).
- *BL-082 probably has the same cause* as the double counting.

**Cars hit house walls** (2026-12-23, asked for by the user; Spec 23 v1.3, VEH-10, BL-086). A car on its wheels stopped at the edge of a house's slab and the wall
took no hit. Its bumpers now overhang its wheels, as they are drawn: over 100 crashes nose or tail first at 8 to 25 m/s the wall is hit every time, at 0.85 to
1.08 times the speed lost. Typed buildings were hit already. No cost: 12.7 against 13.0 ms per heavy step on the same input (a busy machine, both alike).
VEH-03 moved by 3 points on two figures, within chance for so few cars. Nothing passes through a building.

**Sliding houses and the cars in their garages** (2026-12-23, found while watching the above; Spec 23 v1.4, VEH-11). A house that slid off its foundation was solid only while a loose
piece was near: it could slide over its own car, or turn solid around it and hit it at hundreds of m/s, which broke the house too. There since the vehicles came in. In 252 slides with
a piece flying by late, 106 had such a hit; now none has, and the car goes along at the walls' speed (under 3 m/s). VEH-03 after it: the table above.
*Cost of the dents, the bumpers and this together:* the heavy engine takes 6.82 ms a step against 6.59 before the three, in full EF4 passes run side by side on a busy machine: 3.5% more, so
an estimated 3.96 ms on a quiet one, where it was 3.82 (budget 4). Measured later on a quieter machine: **4.17 ms, 4% over its budget, so VEH-05 fails**. For slice P.

**Safeguards for the next slices** (2026-12-23, asked for by the user after this slice).
- *An alarm for impossible values* watches every test run that crosses a town (Spec 08 v1.20, SIM-18): speeds, hits, overlaps and hanging
  pieces. On its first run it found that wedged pieces' hits are recorded far too hard (BL-087), and that a few pieces stay up to 16 m in the
  air where a tree that came down had caught them (BL-085).
- *`npm run bench:heavy`* times the heavy engine alone on one pass's recorded input (Spec 18 v1.8, BENCH-08). Against `5a4e158` (before
  the dents, the bumpers and the sliding houses): 3.82 against 3.69 ms per step, +3.5%, as the full passes had said.
- *How a slice is built,* in `CLAUDE.md`: the order of work and the checks that would have saved most of this phase's rework.

**Known limits.** Spec 23's simplifications: vehicles are boxes that dent only in how they look and don't break up; light debris breaks no car windows; no traffic; no service drops; standing poles
and trees don't stop debris.

**Tests.** `poles-and-vehicles` (unit and validation). The trace lists only BLDG-15 (slice P).

**Cost** (ms per step).

| Scene | Before (`3307aba`) | Now | |
|---|---|---|---|
| Mixed town, EF4 bench pass | 8.78 | 8.74 | 0% |
| – its heavy engine (budget 4) | 4.00 | 3.82 | −4%, inside its budget (VEH-05) |
| – bodies in the engine | 922 | 1,061 | +15% |
| Houses-only `ef4-town` (`bench:ab`, 2 runs) | 7.08 | 6.60 | −7% |
| – its heavy engine | 2.87 | 2.42 | −16% |
| `detail-core` | 17.79 | 17.06 | −4% |

The mixed town was first +4.9% (three track positions: 8.74 to 9.17) with the heavy engine 6% over its budget (4.24 ms), and the user asked for
that to be cut (BL-084). One pass's input to the engine was recorded and replayed through the old and new engine, about 15 s a run, with a fingerprint of every pose.
Giving its records one layout took 11% off it with the fingerprint unchanged, so nothing was revalidated; the two houses-only rows are from before that. `ef4-town`'s sim part
(4.17 of 4 ms) and the detail zone (11.77 of 4) were over before the slice and are a little lower now. Both scenes' results changed with DEB-51.

**First in slice P** (the user, 2026-12-23; done, see its notes): the heavy engine back inside its budget. It takes 4.17 ms a step of its 4 in the mixed
town's EF4 pass (VEH-05). Try changes with `npm run bench:heavy`; the leads are below. The three detail-zone passes in
`detail-passthrough` (validation) have the alarm (SIM-18) but haven't been run with it yet.

**For slice P** (as it stood before it). BLDG-15 asks for the mixed town within 10% of the houses-only town. In the EF4 bench pass it is far from that: +23% before
this slice (8.74 against 7.08) and about +35% now (8.74 against 6.60, which itself got faster; its engine shares the last cut, so somewhat more).
Slice C's +4.8% was an 8 s window over downtown. Leads from the heavy engine's cut:
- The debris field's and the damage model's records may have the same many layouts; nobody has looked. Such a fix changes no result.
- Rapier's own timers, per heavy step of 7 ms: finding pairs 0.9, contact geometry 1.1, full CCD's sweeps 0.95, solving 0.5. At typed buildings, where
  `holdCenter` checks each body's center anyway, full CCD only above 15 m/s saved another 6% with contacts as deep as before; it was left out because
  results change with it and would need validating again.
- No gain: fewer solver iterations (3%), dropping unused buildings sooner, looking for nearby buildings every other step (1%).

### Slice P — profiling (2026-12-23)

**Result.** The heavy-debris engine is back inside its budget: 3.93 ms a step of its 4 in the mixed town's EF4 pass (VEH-05 passes), with
a margin of about 2%. BLDG-15 has its test and fails it: the mixed town costs 1.43 times the houses-only town, where the limit is 1.10. No
result changed, to the last bit: both towns' EF4 pass, `detail-core` and the recorded engine input keep their fingerprints, so nothing was
validated again.

**Before and after** (ms per step, on an M5 with nothing else heavy running; one run of each for the mixed town).

| Scene | Before (`aa34440`) | After | |
|---|---|---|---|
| Mixed town, EF4 bench pass | 9.26 | 8.36, 8.33 | −10% |
| – its heavy engine (budget 4, VEH-05) | 4.15 | 3.95, 3.93 | −5% |
| – its sim part: damage, debris, the rest (budget 4) | 5.11 | 4.41 | −14%, still 10% over |
| The engine alone, last 400 recorded steps (`bench:heavy`) | 3.62 | 3.53 | −2.4% |
| Houses-only `ef4-town` (`bench:ab`, 3 runs) | 6.63 | 5.83 | −12%; sim 3.71 and heavy 2.12, both inside their budgets |
| `detail-core` (`bench:ab`, 3 runs) | 17.42 | 16.72 | −4%; its detail zone 12.16 of 4 ms, untouched |

**BLDG-15.** The same 20 s over each town: 8.33 against 5.84 ms. Of the 2.49 ms more, 1.81 (73%) is the heavy engine: vehicles, poles and the
large pieces of big buildings. The other 0.68 is spread over the sim's step. The limit allows 0.58 ms in all, so no cheap change gets there; it
takes fewer awake bodies or cheaper contacts, which is Phase 14's slice C. **For the user:** accept the cost until then, or not.

**What was done** (Spec 18, decision 10). The first lead was right: a piece of debris had 11 layouts, some of them in V8's slow dictionary form. It has
one now. The damage model's records and the detail zone's were counted too: at most 6 layouts, and 4 or fewer where the time goes, so nothing to
gain. The rest: bodies clear of a building turned away before their path is clipped, cheaper lookups, and lengths that are only compared.

**Tried, no gain.** Full CCD only for bodies that could reach something standing in the step: a third fewer bodies swept (421 to 267), but the
sweeps got only 3% cheaper, the step no faster, and results changed. Taken out again. The last idea in reserve, full CCD at typed buildings
only above 15 m/s, stays in Phase 14's plan: it changes results, and the budget is met without it.

**Hotspots** (own time, new code; the gains are estimates from the profile, to be confirmed by measuring).

| Where | Share | Could save | Item |
|---|---|---|---|
| Mixed pass: Rapier's step in the heavy engine (contact shapes 28%, full-CCD sweeps 24%, finding pairs 21%, solving 15%) | 34% | 3–7% of the pass | BL-051, BL-088 |
| Mixed pass: hit tests against houses and typed buildings | 10% | 2–4% | BL-015 |
| Mixed pass: the heavy engine's own code | 9% | 1–3% | BL-014 |
| Mixed pass: wind at a point and the roughness it reads | 9% | 3–6% | BL-019 |
| Mixed pass: the debris field's step | 7% | 1–2% | none: flat |
| Houses-only pass: the same list; Rapier's step is 28%, wind and roughness 13% | | | |
| `detail-core`: Rapier's step in the detail zone | 32% | 5–10% of the scene | BL-002 |
| `detail-core`: the zone's own code, flat | 14% | 1–3% | BL-002 |
| `detail-core`: light pieces cast against detailed houses | 12% | 3–6% | BL-052 |

**The picture, one look** (the built-in browser, 1732 × 1336 pixels, High, EF4 violent wedge over the mixed town at 1×, Start view, sim 93 to 130 s).
Measured only; the work is Phase 14's.
- The sim keeps real time (0.99–1.00×), at 55–59 frames a second. The median frame takes 16.5 ms, but three in ten take over 18 ms, one in
  twenty 42 ms or more, and the worst 50–59.
- The graphics card is the limit, as before. With the storm's cloud volume off, one frame in 25 is over 18 ms and the 95th percentile is 17.5 ms.
- The main thread spends 8.3 ms a frame on average, 6.6 of it handing the scene over, which includes waiting for the graphics card.
- The passes timed one by one (which slows them down) add up to 33 ms: compositing 9.6, the tornado's bake 6.2, the storm's bakes 5.5, the
  cloud volume 3.9, the scene 3.4, depth 2.8, splats 1.4. The two bakes were 0.4–0.8 ms in Phase 12, so Phase 14 should measure them again first.

**The detail-zone passes with the alarm** (SIM-18, `detail-passthrough`, once). Nothing goes through a house or into a slab in any of the three. The
long town pass is clean. The other two fail on the alarm's speed limit of 150 m/s: twigs at 155 and a shingle at 152. Traced: no collision is
involved. A light piece's random gust has no upper bound, and now and then one of 80–90 m/s is added to a wind of 90–100. The code before this
slice does exactly the same. Logged as BL-090, not fixed: it changes results.

**Checks.** `verify:fast`: 809 tests pass, no criterion without a test. Validation run for this slice only: VEH-05 (passes), BLDG-15 (fails, as above) and
`detail-passthrough`.

### The four fixes before slice E (2026-12-23, asked for by the user)

BL-082, BL-087, BL-090 and BL-085, fixed together and validated once. Houses break as before; what changes is what the records say, and what was
left in the air.

| | Before | After |
|---|---|---|
| A thrown panel's hit, against the momentum it lost at the wall (337 throws): median, lowest tenth | 0.80, 0.24 | 1.00, 0.93 |
| Heavy pieces' hits on buildings recorded in a pass (four storms, EF3–EF4) | 7,600–17,700 | 970–1,840 |
| – of those, harder than the piece moved | 27–37% | 0 |
| Fastest light piece in the storms that showed it | 150–173 m/s | under 150 |
| Heavy pieces at rest over 0.3 m up with nothing at them | 1–3 a pass | 0 in ten passes, of 23,000 |
| Mean DOD of the 23 to 187 houses in those four storms | 7.55, 8.20, 6.03, 8.83 | 7.47, 8.16, 6.09, 8.83 |

- *How hard a heavy piece hits* (Spec 10 v0.25, IMP-30): the first three steps' impulse, at most what the piece's own speed changed by. One rule for
  pieces and vehicles. Damage hardly changes, probably because the hits that were too weak and those counted again and again about cancelled out, and wind and light debris
  break most walls.
- *Gusts* (Spec 04 v3.12, DEB-52): what a light piece feels is at most 1.5 times the field's wind there.
- *Hanging pieces were two things* (Spec 04 v3.12, DEB-53, DEB-51). The high ones, up to 16 m, are caught in the crowns of trees that still stand or
  lean; that is right, and the alarm now knows it. The low ones lay on another heavy piece that moved on after they were retired; they are let go now. A third
  kind turned up: in a full world a slow piece was laid to rest while it still fell. And a fourth, since slice B: a mobile home that rolled away left invisible roofs
  behind while a piece slept beside it, more every step (BL-092). The park's own test caught it: a wall section 1.9 m up. The alarm had missed it, because it
  skipped everything near a building, wrecked or not.
- *A car turned in place* by a slow push was still shown as it had stood, 0.35 m into the car that had turned it (Spec 23 v1.5, VEH-04). Found by the alarm.
- *What it cost, and buying it back.* As first built the fixes made the mixed town's pass 43% slower (8.0 → 11.4 ms a step, on the same machine in turns), nearly all of it
  looking for what lies on what. Now only pieces that something holds up are looked for, by place in a grid (checked against a search of all of them: the same in
  10,409 look-ups); a sleeping pile retires whole, not piece by piece; and BL-088 went in with it.
- *The alarm* (Spec 08 v1.21, SIM-18) has no exceptions left, and counts a building only by what still stands. It also took two cars wedged nose under bumper for one inside the other; it goes by their solid
  parts now, with the same 0.25 m limit.
- *Logged, not fixed:* the detail zone reads its own pieces' hits the old way (BL-091); about one light piece in 1,000 rests a little too high (BL-093).

**Cost,** on a quiet M5, against `3017818` in turns: `ef4-town` 5.64 → 5.82 ms a step (+3%), `detail-core` 16.20 → 14.83 (−8%, the detail zone 11.72 → 10.31; its
scenes break differently now, so part of that is a different storm). Mixed town: 8.41 ms, the heavy engine 3.97 of its 4 (VEH-05 passes, with 1% to spare), the rest of the
sim 4.44 of 4 (4.41 before). BLDG-15 1.44 (1.43 before), so it fails as before (BL-089).

**Checks on the final code.** 823 unit tests pass, and no criterion is without a test. Ten storms of 200 to 300 m circles over downtown, the hospital, the mobile home park and
houses, EF2 to EF5, with every heavy piece's path checked (17 million positions): nothing through a building, nothing hanging, no alarm. Validation:

| Check | Result |
|---|---|
| BLDG-09, all 15 building types | passes; nothing recalibrated |
| IMP-17, IMP-19, HSE-12 (the detail zone's passes; two failed on gusts before), IMP-20, DEB-24 | pass |
| UTIL-03, SIM-18, VEH-04, VEH-05 | pass |
| VEH-03 | **fails on one of four, as before:** 78% moved beside EF3–EF4 houses against 50% (BL-083) |
| BLDG-15 | **fails, as before** (BL-089) |

Run before the cost was bought back, and not again: DMG-04 (passes); DMG-15 (fails on weak DOD 3 at −6.9%, as before, BL-049); IMP-12 (passes); IMP-13 (passes given
more than its 300 s, BL-003); the debris field's spread and mass (DEB-12, DEB-16, by script; the test itself runs out of time, BL-056).
The damage hardly changed since then either: the table above is the final code.

### Slice E — ready for the preliminary gate (2026-12-23)

No model code changed: `src/core`, `src/sim`, `src/config` and `scripts` are as in `77d6d2a`, whose validation is the table above. So nothing was validated again, no
`bench:ab` was run, and the slice adds nothing to a step or a frame.

**Fixed: a click dead on a pole could miss it** (INST-25). Rounding can leave the squared distance from such a ray to the pole a hair below zero (−4e-11 m²); its root is
NaN, the pole was skipped and the ground's card opened. Four in ten dead-on rays missed; one 1 cm to the side never did. `poleGap` (`src/render/poles.ts`) holds it at
zero, with a test that fails on the old code. Found by opening the pole's card in the app, the last of the cards to be opened.

**The demo** is one walk now (Demo checklist), gone through in the app: the default EF4 to 285 s, an EF4 on a heading of 345° to 290 s, an EF2 to
120 s, the lab and the houses-only town. Nothing hung in the air in the places looked at, and the report's sections and the cards (hospital, mobile home, car, pole) were there. Two things looked wrong and
weren't: a sedan 1.9 m up had come to rest on a pickup, and small blocks along the mall's walls were cladding that had fallen there.
- *Corrected:* the shopping strip is south of the middle, not west; 3,780 buildings, not 4,042. The best row of broken poles is now 16 long, two streets
  north of the hospital's; the street in slice D's step has 21 down and no more than 7 in a row since the four fixes. The EF2 comes first, because a preset keeps the heading set before
  it: after the 345° pass it misses the park.
- *Logged:* "destroyed" means two things, and the live tally and the report disagree (1,037 against 686 in one storm); wrecked mobile homes never count (BL-094).

**The final EF4, seed 1, at 285 s:** 2,449 of 3,780 buildings damaged; 155 poles down (6 by the wind, 42 pulled over with a broken neighbor, 42 by trees, 65 by debris); 647
vehicles more than 1 m away or over, the farthest 300 m.

**Specs** read against the code. Three were behind it and are corrected, with no change to the model: 05 v1.9 and 13 v1.5 (interfaces), 23 v1.7 (the heavy engine's cost).

**Checks.** with the fix in, `verify:fast`'s three parts pass: typecheck, 824 of 824 unit tests in 34 files, and 503 criteria with none without a test, in about 4½ minutes on the M5 with the app closed.

## Validation (2026-12-23, `validate-phase-13`)

Run at `phase-13-prelim` in its own session; the full record is in `docs/backlog.md` ("Phase 13 validation run"). `npm run verify`:
typecheck passes, 881 of 903 tests pass, 15 fail (all known items), 6 are skipped, trace 503 criteria with none missing. Alone on a quiet
machine, four of the failures pass (TERR-13, STR-30, HSE-13, IMP-13), and so do three of the skipped tests.

- **The phase's criteria:** BLDG-09, BLDG-21, UTIL-03, SIM-18 and VEH-04 pass. BLDG-15 (1.41 against 1.10, BL-089) and VEH-03 (78% against 50%,
  BL-083) fail as known. VEH-05 fails by under 1% (4.03 of 4 ms, BL-099).
- **A whole storm** over the mixed town: nothing goes through a building while it moves, the mass ledger closes, the report agrees with the
  live town, and the storm repeats bit for bit. Left over: 5 scraps of insulation and paper inside slabs (BL-095), 6 heavy pieces at rest in the air
  (BL-096), two wrecked vehicles in each other (BL-098).
- **The detail zone in town** is where the errors are. Fallen trees handed to it can jump underground and drag house pieces through walls and slabs: the
  lab's BL-053, now seen in the app's town, with and without the new buildings. With another kind of hinge the trees don't jump. Pieces of
  detailed houses fly through parked vehicles (BL-097).
- **BL-091 measured:** its impossible hits come from those trees; the other hits are about right in the middle and scatter widely.
- **Published data the phase hadn't used:** power poles agree with fragility curves by class and age, and the glass lost downtown is in the range of
  Fort Worth 2000.
- **Tests:** LAB-11 crashes while closing the lab (BL-100), verify can skip six tests quietly (BL-101), and the alarm doesn't watch the detail zone
  (BL-102).

## Retro and simplifications

### Simplifications

What Phase 13 leaves out or approximates (each spec's Simplifications has the detail):
- **Buildings break part by part, not nail by nail** (Spec 22). Walls are in bays and roofs in cells of 40–80 m²; the detail zone still takes one-story houses only.
  Blocks are rectangles; interiors are walls and floors, not rooms with contents.
- **Frames and floors of the framed buildings never fail** (Spec 22). An office, tower or mall can lose everything on its frame, but it doesn't
  collapse or lean, so the scale's last rows are only what the envelope shows.
- **Buildings don't change the wind around them** (Spec 22, Spec 01): no channeling between towers, no shelter but for walls against each other. No displacement
  height downtown (Spec 17, decision 9).
- **Debris ignores some things:** standing poles and trees, frames and rooftop units don't stop it; block walls fall as slabs and don't break up
  on landing; block walls aren't punctured (Spec 22, Spec 23).
- **Vehicles are parked boxes** (Spec 23): no traffic or people, no suspension, no breaking up; dents and broken windows change only their looks.
  Debris under 40 kg doesn't meet them.
- **Poles** are wood distribution lines only: no steel towers, transformers, service drops or power outage. The jerk along a line when a wire parts is left out.
- **The town is planned by hand** on one grid of identical streets (Spec 05); Phase 15 generates cities.
- **Calibration's exceptions:** broken-glass rows, big-box DOD 7 and mall DOD 4 miss their expected wind by more than the usual tolerance, each stated in Spec 22.

What the gate leaves open:
- **BLDG-15 fails:** the mixed town costs 1.44 times the houses-only town, limit 1.10 (deferred to Phase 14, BL-089).
- **VEH-03 fails on one of four figures:** 78% of the cars beside EF3–EF4 houses move, surveys say 50% (deferred, BL-083).
- **VEH-05 failed by under 1% at the validation** (4.03 of 4 ms, deferred to Phase 14, BL-099). BL-108 has since made the heavy engine's step
  16% longer in the houses-only town; the mixed town wasn't measured again.
- **The detail zone is over its budget,** 10.3 of 4 ms, as before the phase (BL-002).
- **Two known or possible breaks of zero pass-through** (deferred, 2026-12-24): a piece stuck low in a wall can end up partly in the ground (BL-104),
  and in the detail zone a house that shifts may not push a light piece lying in its way (BL-114, not confirmed).

### Retro

How to build a slice came out of this phase and is in [CLAUDE.md](../../CLAUDE.md), "Building a slice". What it doesn't say:

**Give a criterion its own test in the first slice that touches it.** BLDG-15's limit was set on day one, and slices A to C each read it from a short window of their
own: −6%, +4.9%, +4.8%, all fine. Its real test came in slice P and said 1.43. By then the town was full and the cost was in how it is built, so the
only choices left were to accept it or to wait for Phase 14.

**A check can be wrong in the quiet direction.** The pass-through checker let pieces through standing walls when the mirror-image bay was open. The alarm skipped everything near a
building, wrecked or not, and so missed hundreds of invisible roofs holding debris up. Both had been reporting zero. A checker needs a test that shows it catching the thing it is for.

**Recorded numbers go unread for a long time.** Heavy debris had recorded some hits at a fiftieth of their real momentum since long before this phase, and slice D's vehicles added a "sedan" at 359 m/s. No
test failed, probably because the errors cancelled in the damage. Comparing one record with what physically happened (momentum lost at the wall) found it at once.

**Fixes have a cost too.** The last four made the pass 43% slower as first built, which was noticed only after they had been validated. Time a fix before validating it.

**Read the result, not the exit code.** In slice E a first `verify:fast` looked passed: its exit code was that of the `tail` after it. The log said 800 of 823, because one test file had lost
its runner while the app ran a storm on the same machine. Run the suite with the app closed, and read the count.
