# Phase 16 — City generation

Status: Planning (since 2026-12-28). Phase 15 isn't closed (`phase-15-done` isn't on `main`), so this branch holds documents only: no code, no config values, no edits to existing specs. Branch
`phase-16-city-generation`, from `main` at `aab8692`. Draft specs: [24 Generated towns](../specs/24-generated-towns.md), [25 Farm buildings](../specs/25-farm-buildings.md).

## Goal

Pick rural, small town, medium city, large metro or major metro, press **New town**, and get a believable place that no one planned by hand: its own outline, roads, neighborhoods and names, on real ground scale, and
as sound for the physics as today's mixed town.

## What the user decided (2026-12-28)

| Question | Decision |
|---|---|
| How a big city fits | A true-scale piece on a map of 5.2 × 5.2 km, four times today's area. Small towns fit whole |
| Streets | Grids in old parts, winding streets and cul-de-sacs in newer suburbs |
| The mixed town | Stays in the list and as the reference for speed and damage. The app opens on a generated medium city |
| Controls | The type and a New town button; a name, and a number that brings the town back. No sliders |
| Shape | **Not squares.** Each town grows an outline of its own; the square is only the map's limit |

Agreed earlier: barns, outbuildings and grain silos come with the rural settlements (2026-12-23); highways are laid here and their crossings marked, and Phase 17 raises them.

## Where it stands

- **The town is one grid.** Streets, driveways, parking, poles, parked cars and the ground's shader all work out their place from "block i, j, lot k". Every house faces north or south. That
  is what makes lookups fast, and it can't describe a curve or a diagonal.
- **Buildings can already stand at any angle.** Hit tests, heavy debris and drawing turn with each building. Only the planning assumes the grid.
- **House damage may depend on it.** With all fronts facing two ways, one storm heading always meets the same walls. Streets in every direction even that out (TOWN-20 checks it).
- **Physics cost follows the storm, not the map:** four times the area costs 7% more a step (Phase 14, SIM-19). **What it costs to load, hold in memory and draw was never measured.**
- **There is no room per step.** The mixed town's sim worker is at 4.09 of its 4 ms (Phase 15's full benchmark; BL-142). A town denser under the core than the mixed town goes over.
- **Weak tornadoes are short.** An EF0's path is 3.8 km. Centered on a town 5 km wide, it would touch down among the houses.

## Rules for the phase

- **The two hand-made towns stay as they are,** to the last bit: they carry the calibration, the benchmark and 15 phases of tests.
- **Targets come from published figures** (Spec 24, Published data), set before anything is fitted to them.
- **Twenty towns, not one.** A generator is judged on what it makes most of the time and on its worst: layout rules are tested on 20 towns of each type, and the user sees a sheet of them.
- **Look first** (CLAUDE.md, Building a slice): each slice opens with one small piece for the user before the map is filled.

## Slices

### A — Can the app carry it, and one winding street

Two unknowns can sink the plan, so they come first.

1. **Load, memory and picture of a big town.** The test town of four mixed towns side by side, which exists, put in the app for a look: load time, memory, graphics memory, frames on time in the frame test's three views. The
   result sets the limits on buildings per type (Spec 24, Types) and names what must be built only when needed, or drawn simpler.
2. **Roads that aren't a grid.** The new road description, its lookup and its drawing, on one piece: a bent street with a cul-de-sac, some 20 houses with driveways and walks, trees, poles and cars.
3. **The rest of the sources** (Spec 24 and 25, Still to find).
- *Shown to the user:* that one street, and the four-town figures with what they mean for the biggest city. *If the biggest map can't be carried, the user chooses here:* fewer homes, or a smaller map for that type.
- *Done when:* the targets below have the user's OK, and the street stands in the app.

### B — Roads and neighborhoods

- Section lines, highway, growth of the outline, local streets by age, lots, houses at any angle, driveways, poles, trees and cars along any street.
- The mixed town moves onto the new road description only if its three fingerprints stay the same; otherwise its own stays beside the new one.
- *Shown first:* one square mile of each age side by side. *Then:* 20 outlines as a contact sheet.

### C — Small town and countryside

- The whole small town: main street on the highway, church, school, a few shops, mobile homes at the edge, farms round it. The rural map: country roads, farmsteads, the hamlet. Barns and bins stand as plain shapes until D.
- Names, the town picker with New town and the number, the tornado's start outside the outline, street names in the storm report.
- *Why now:* the picker makes everything after it easy to look at, and these towns are the cheap ones.

### D — Farm buildings

- Barns, then bins, then silos (Spec 25). One farmstead in the structure lab first. Then layout, calibration and cost, in that order.

### E — Medium city, the new opening view

- Downtown, shops along arterials, industry, apartments, mall, hospital and schools placed by rule, with the mixed town's layouts turned to their streets.
- The app opens on it. *The user chooses which one:* a sheet of ten, and its number becomes the default.

### F — Large and major metro

- Suburbs in rings of age, a downtown of towers, freeways and their recorded crossings, the sides that run off the map.
- *Shown first:* two or three pictures of how a cut side can look, since bare streets without houses may look odd.
- Cost: the EF4 through the densest downtown, before the rest is filled in.

### G — Profile and close

- Rechecks on whole storms, the full benchmark, the demo checklist, README, simplifications.

## Targets (proposed; settled with the user after slice A)

| | Today, mixed town | Largest town |
|---|---|---|
| Each physics thread, EF4 wedge over the densest stretch | 4.09 ms of 4 (sim worker), 3.98 (heavy engine) | 4 ms; tests allow 4.4 for spread, as BLDG-15 does |
| Frames on time on the M5, High, 1920 × 1080 | 100% in the three views | at least 95% |
| Load to the first picture on the M5 | 2.1 s | at most 5 s |
| Page memory after loading | 1.5 GB (Phase 14, slice A) | at most 2.5 GB |
| Graphics memory | 249 MB | at most 500 MB |
| The three benchmark scenes | | within 10% of the phase's start, same fingerprints |

**Benchmark scenes:** none is added; that needs the user's OK. The generated towns' passes are timed by a validation test, as the four-town size target is. Phones get a type they can carry as their opening town; slice A's figures say which.

## What it can meet

| Where | What must hold |
|---|---|
| Houses, typed buildings, debris at every angle | hits, resting, sliding and pass-through as at 0° and 180°: one direct test at 0°, 30°, 45°, 90° and 137° for each kind of pair |
| The ground's surfaces (`paving.ts`, `streets.ts`, `ground.ts`) | drawn and simulated surface agree at curves, joints, corners at odd angles, cul-de-sacs and where a highway crosses |
| Ground tracks (Spec 19) | no crop lodged on a road, no soil scoured from one; rows line up with the fields |
| Roughness (Spec 17) | the paved share of slanted roads; the uneven outline; a city's roughness beyond a cut side |
| Trees (Spec 15) | shelterbelts and groves stay outside an uneven outline, off roads and yards; the edge of town isn't a square any more |
| Poles and wires (Spec 23) | lines that bend: a pole at a bend carries a sideways pull even in calm air, which the model doesn't have yet |
| Parked vehicles | stalls, curbs and driveways at any angle; none on a highway |
| Buildings that wait for their wind, the frame's change log, SIM-19 | ids and lookups with four times as many of everything. **Wake-up test:** what is built or drawn only when needed is there before the wind or a piece reaches it |
| Barns without a slab, bins that roll | debris landing in and under them, a loose bin against houses, trees, cars, poles and other bins |
| The storm's track (Spec 11), its start (INST-24) | outside the outline for every preset, heading and type; the storm's rear downdraft reaches houses the tornado doesn't |
| The storm report (Spec 16) | a village and a metro; farm buildings as survey points far apart (an uncorroborated rating); reports saved before this phase still open |
| Seeds, share and save | a report and a CSV name the town's type and number |
| Structure lab, wind tunnel, radar | unchanged: the lab keeps its own surroundings; the radar's debris signature over a bigger town |
| Phones (Spec 21) | memory; a town picker reachable by touch |

## Changes wanted in existing specs

They wait for `phase-15-done`; Phase 15's fixes may still edit the same files.

| Spec | Change |
|---|---|
| 00 Overview | specs 24 and 25 in the list |
| 05 City | its Phase 16 notes point to Spec 24: the mixed town stays a choice and isn't replaced; the sim still defaults to houses-only |
| 06 Rendering | roads as lines and arcs in the ground's shader (REND-35); simpler shapes for a bigger town; barns, bins, silos; highway lines |
| 07 Instruments | the Town control, New town, name and number; INST-24 for generated towns |
| 08 Sim loop | the town's own number beside the seed; the size target measured on the largest generated town (SIM-19) |
| 11 Storm structure | where the path lies on a town with an outline |
| 15 Trees | country trees round any outline; street trees along any road |
| 16 Storm report | town and street names; "no real places" reworded; farm indicators |
| 17 Terrain | cover by parcel instead of rectangles; slanted roads' paved share (TERR-29); beyond a cut side; its note on road networks |
| 18 Benchmark | the timed test of the generated towns; budgets unchanged |
| 19 Ground tracks | country roads and fields lined up with section lines |
| 21 Mobile | the opening town on a phone |
| 22 Building types | farm buildings share its framework; parking and layouts at any angle; the size limits per type |
| 23 Poles and vehicles | lines along any street, the pull at a bend; the farmstead's vehicles |

## Tests it will need

| File | What |
|---|---|
| `tests/unit/generated-towns.test.ts` | TOWN-01 to 08, 12 to 14: layout rules on 20 towns of each type. To stay short, most run on the plan alone, without building the houses |
| `tests/unit/roads.test.ts` | TOWN-09 and 10: lookup against the exact distance; paved area; bends, joints, corners at odd angles |
| `tests/unit/farm-buildings.test.ts` | FARM-01 to 07 |
| existing unit files | TOWN-11 (terrain), 15 (benchmark fingerprints), 16 (instruments); one test for each pair in "What it can meet" |
| `tests/validation/generated-towns.test.ts` | TOWN-17 and 20: an EF4 over a town of each type, with the alarm for impossible values and the pass-through check |
| `tests/validation/farm-buildings.test.ts` | FARM-08 to 10 |
| `tests/validation/generated-towns.timing.test.ts` | TOWN-18 and 19 |
| a script | the contact sheet: outlines, streets and housing shares of 20 towns, as one picture for the user |

## Risks

1. **A big town may be too heavy to load or draw.** Nobody has measured it. Slice A does, before any generator exists.
2. **Winding suburbs are the largest single piece** (the user chose them knowing that). If lots along curves come out badly, bent parallel streets and cul-de-sacs off a grid give most of the look; that would be put to the user.
3. **A dense downtown may go over the physics budget,** and there is nothing to spare. Then towers stand farther apart, or it goes to the user with its figure.
4. **It is a big phase.** After slice E the app already has everything but the metros, so it could be closed there and the metros made a phase of their own, if the user prefers.
5. **Generated towns can look generated.** The contact sheet and the user's eye after every slice are the check; the figures alone aren't.

## Left out

- Overpasses and ramps above ground (Phase 17). Gas stations, fast food, motels, parking garages, water towers, substations, center pivots, a grain elevator (Phase 18's list; the last is a new suggestion for it).
- Moving traffic, rivers, lakes, railways, hills, sidewalks, real places, and the sliders the user didn't want.
- Rowhouses and two-to-four-flat buildings, so the major metro is modelled on Dallas and not on Chicago.
- Deferred backlog items stay parked.

## Exit criteria (proposed)

1. TOWN-01 to 20 and FARM-01 to 10 pass.
2. The mixed and the houses-only town are unchanged: same fingerprints, and no scene more than 10% slower.
3. The targets above are met in the largest town, or the user has accepted the figure.
4. The user has seen the contact sheet of each type, has picked the opening town, and signs off.

## When Phase 15 closes

1. Check for the tag, merge `main`, and expect one conflict in the roadmap's table (rows 15 and 16 lie side by side).
2. Read what its fixes changed: Specs 01, 03, 04 and 22, and its decision on the mixed town's budget (BL-142), which sets how much room there is.
3. Correct this plan, make the changes above in the existing specs, approve slice A's part of Spec 24, and start.
