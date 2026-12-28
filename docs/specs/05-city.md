# Spec 05 — City Generation

Status: Approved (v1.10) — two hand-planned towns: the houses-only neighborhood (Phase 2) and the
mixed town (Phase 13). Generated towns are [Spec 24](24-generated-towns.md) (Phase 16).

## Purpose

Place buildings in the world, deterministically from a seed.

## Model

Phase 2 scope:

- **Neighborhood:** a suburban street grid covering a 2.6 km × 2.6 km square centered on the
  origin (where every tornado path is centered). Blocks are 200 m × 110 m including 15 m
  streets. Each block has two rows of lots facing the streets, 23 m wide, 8 lots per row.
  About 10% of lots are empty.
- **Houses:** one-story DI 2 houses. Footprint 11–16 m × 9–13 m, wall height 2.8–3.2 m, gable
  roof rising 1.5–2.5 m. Each house faces its street with ±3° jitter. 60% have an attached
  garage door on the front face.
- **Construction classes** are assigned per Spec 03 shares.
- **Lookup:** a 50 m spatial grid answers "which house is at (x, z)?" for the inspector.

### Mixed town (v1.0, Phase 13)

The town the app opens on (the user's choice, 2026-12-21): a small city with every Spec 22 building
type, inside the same 2.6 km square and on the same street grid (13 × 23 blocks). Chosen in the panel
as **Town: Mixed / Houses only**; changing it rebuilds the town.

Zones are whole blocks. Where a zone needs a bigger plot, the streets inside it close (a superblock).
Blocks are counted from the northwest corner: column i = 0–12 west to east, row j = 0–22 north to
south.

| Zone | Blocks (i, j) | What stands there |
|---|---|---|
| Downtown (v1.7) | 5–7, 10–13 | about 100 main-street and office buildings of 2–4 stories and four of 5, 5 mid-rises (6–14 stories), one 24-story and one 38-story tower, a church |
| Hospital (v1.7) | 8, 11 | the hospital and its parking |
| High school (v1.7) | 3, 12 | wings, gym and auditorium, and their parking |
| Apartments (v1.5) | seven complexes: 8, 5; 4, 8–9; 1, 12; 8, 12–13; 5, 14; 9, 16; 4, 18–19 | 2–3 story apartment buildings around parking |
| Shopping strip | 4–7, 15–16 | 4 strip malls and 2 big-box stores behind parking lots |
| Shopping mall (v1.7) | 10–11, 15–17 | the mall in its parking |
| Elementary school | 9, 5 *(v1.7; was 9–10, 5)* | wings and gym, and their parking |
| Industrial edge | 0–2, 19–22 | 6 tilt-up warehouses, 6 metal buildings |
| Mobile home park (v1.6) | 3–4, 20–21 | single- and double-wides on 14 × 30 m spaces |
| Churches (v1.6) | three house lots each at 2, 7 and 9, 2 | a church and its parking; the rest of the block keeps its houses |
| Houses | all other blocks | the houses-only town's houses, unchanged: same lots, same draws |

The tornado's track is centered on the town, its late left turn included, so the default storm's center passes
over the hospital, about 370 m east of downtown's middle: downtown is on its weaker left side. A heading of 345°
takes it past the high school, downtown's edge and the mall.

- **Houses keep their own draws.** A one-story house in the mixed town is the same house (spec, layout
  and capacities) as on that lot in the houses-only town of the same seed.
- **Two-story homes** (Spec 22, slice B) stand on a share of the house lots, drawn from a stream of
  their own so that no other house changes. The share is **22%** *(v1.6)*: of the single-family
  homes in the West South Central states (Oklahoma, Texas, Arkansas, Louisiana), 7.77 million have one story,
  2.29 million two, and 0.17 million three or a split level (EIA RECS 2020, table HC2.8). The houses-only town
  stays one-story.
- **Ground cover** (Spec 17): pavement on parking lots, downtown's plots but for their green pockets, the mall's plot and
  the industrial edge; streets and driveways (below); lawn elsewhere.
- **Trees** (Spec 15) stay on house lots and house streets, and downtown has its own (below); the other zones have
  none. A tree of the houses-only town that would stand on a driveway isn't planted here; the others are the same trees.
- A zone whose types aren't built yet keeps its houses until they are.

**Slice B's zones** *(v1.6)*. Their streets stay open.

- **Apartments:** four buildings on a block, two along each long street with their fronts to it, around a
  paved court with stalls. The outer yards are lawn.
- **Mobile home park:** a 6 m paved lane down the middle of each block, and on each side a row of 13 spaces, 14 m
  wide, the unit's end to the lane. One space in ten is empty (as house lots) and one unit in ten is a
  double-wide: between the 3 in 66 surveyed in an Evansville park (Texas Tech, 2006) and the half or so of new
  units nationwide (estimate). About 94 units.
- **Elementary school:** the wings and gym on the west of the block, their lot a 3 m walk east of them, trees round it *(v1.7; it
  had a second block as a playing field, which read as an empty field)*.
- **Churches:** the church stands across three lots of the block's north row, its steeple to the street, with
  a paved lot beside it.

**Slice C's zones** *(v1.7)*. Their buildings draw from a third stream, so the zones built before them don't
change.

- **Downtown:** 12 blocks with buildings on all four sides, their fronts to their streets behind a 3 m sidewalk.
  - *The corners* have one wide main-street building or two side by side (a joint apart). Four have a 5-story
    building, which the EF scale counts as a mid-rise, and five a *mid-rise* of 6–14 stories. On most blocks one more building
    stands on each side of the drive, and one in the middle of each side street.
  - *The two towers* are on neighboring blocks near the zone's middle, behind a 6 m plaza, both of standard construction; those two blocks have no
    parking, and a strip of lawn with a row of trees through the middle. The church stands on one of them. Half of the other is
    the *park*: a lawn out to the curbs with concrete walks 2.4 m wide, a loop 6 m in from its edges, two diagonals between the
    loop's corners, a round walk where they cross, and a way in from the middle of each side. Trees stand in pairs along the
    diagonals, one in the round bed, and in clumps on the west and east lawns; the other two lawns are open.
  - *Parking* is a court in the middle of each of the other ten blocks, out of sight behind the buildings, with
    stalls on both sides of a drive through it. No tree stands on a lot (the user, 2026-12-22).
  - *Between the buildings* are four green pockets a block, lawn with trees. Four blocks have wider ones in place of the
    buildings by the drives.
  - *Street trees* stand every 15 m in the grass strip along every curb, clear of drives and corners. Each tree
    downtown is a hardwood whose crown fits its place, clear of the walls (8.5 m wide at most on the streets), drawn from a stream of
    its own.
- **Hospital:** one block. The two wings stand along the north street, 12 m back, with the main building behind them, and
  its lot is right beside it, a 3 m walk from the doors. Street trees on all four sides, and trees on the lawns in front and behind.
- **High school:** one block, laid out the same way: two wings, the gym and the auditorium, their lot a walk's width beside them,
  trees round it.
- **Mall:** six blocks as one plot, all paved. The mall lies in the middle: a cross of a long hall, a wing out of each side
  of it and a department store at each of the four ends, covering about a quarter of the plot. It has six lots, one on each
  block, with aisles between them; the four at the corners have two entrances each from their street.

**Is that the right number of homes?** Per home, not per building: an apartment building has two units back to
back for each stretch between its inside walls, on each floor. The table is measured from the built plan (seeds
1–3: about 3,500 houses *(v1.7: slice C's zones took the place of some 300)*, 900 apartments in 40 buildings, 95
mobile homes).

| Share of homes | This town | West South Central states (RECS 2020) | Enid, OK (city-data.com) |
|---|---|---|---|
| Houses | 78% | 70% | 81% |
| Apartments, 5 or more units | 20% | 17% | 9% |
| Buildings of 2–4 units | none | 5% | 7% |
| Mobile homes | 2% | 8% | 2% |

### Streets, curbs and driveways (v1.3, mixed town only)

The user asked for streets (2026-12-21). They fill the 15 m gaps the grid has always left between
blocks; nothing else moves.

- **Streets** run along every block edge, the town's outer edge included, except where a superblock
  closes them. Each is 7.92 m (26 ft) of asphalt between curb faces, centered in its 15 m (49 ft)
  strip, with a 0.45 m concrete gutter inside each curb face and a 0.15 m curb outside it. The rest of
  the strip, 3.4 m on each side, is grass verge (pavement inside a paved zone).
- **Corners** are rounded to a 7.6 m (25 ft) radius at the curb face.
- **Driveways:** every house with a garage door has one: concrete, as wide as the door plus 0.3 m on
  each side, straight out from the garage wall to the curb, flared by 0.9 m on each side at the curb.
  Its place follows from the house's own spec, so it takes no random draw.
- **Front walks** *(v1.7)*: a house without a garage has no driveway but a concrete walk instead, 1.2 m wide, from its front
  door straight to the curb. (About four houses in ten: garage share 0.60, below. A garage house's front door is beside its driveway.)
- **Entrances:** a paved lot has two 9 m entrances through the curb on each street it fronts.
- **No street markings:** local streets have none. No sidewalks, signs, drains or street lights.
- **Parking stalls** *(v1.4)* are painted on every paved lot, in the yard in front of its building:
  90° stalls 2.74 × 5.49 m (9 × 18 ft) off 7.32 m (24 ft) aisles, in 0.10 m (4 in) lines.
  - *Stores* (strip malls, big boxes): double rows running from the street to the storefront, one every
    18.3 m, so shoppers walk down the aisles. An aisle runs along the street behind the entrances, and a
    drive lane along the walkway in front of the shops.
  - *Warehouses and metal buildings:* one row along the street, and a second facing it across an aisle
    where at least 22 m of yard stays clear for trucks at the overhead doors. Both are open at the two
    entrances.
  - They follow from the lot and its building, so they take no random draw. Spec 23's parked vehicles
    stand in them.
- **Poles and vehicles** *(v1.8)*: power lines run along the streets behind the curb, and vehicles stand in the
  stalls, on the driveways and in the garages. Spec 23 places them, on random streams of their own: nothing else moves.
- The houses-only town keeps its grass strips, so the house calibration (Spec 03) and the benchmark
  (Spec 18) stay comparable with earlier phases.

## Interface

```ts
// src/core/terrain/paving.ts
interface Paving { … }   // the street grid, its open arms at each crossing, one driveway per lot
function surfaceAt(p: Paving, x: number, z: number): "asphalt" | "gutter" | "curb" | "drive" | null;
// src/sim/streets.ts
function townPaving(plan: TownPlan, houses: readonly Building[]): Paving;
// src/sim/city.ts
function generateNeighborhood(seed: number): Neighborhood;
// src/sim/mixedTown.ts
function mixedTownPlan(seed: number): TownPlan;   // zones, blocks, paved lots, downtown's grounds, greens and park, planting, superblocks, houseAt(x, z)
SimConfig.town?: "houses" | "mixed";   // default "houses" (tests, benchmark); the app passes "mixed"
interface Neighborhood {
  buildings: Building[];
  buildingAt(x: number, z: number): Building | null;
}
```

## Parameters

| Name | Unit | Value |
|---|---|---|
| extent | m | 2600 (square) |
| block | m | 200 × 110, including 15 m streets |
| lot width | m | 23 |
| empty-lot share | – | 0.10 |
| garage share | – | 0.60 |
| street, curb face to curb face | m | 7.92 (26 ft): Oklahoma City's local residential typical section; Enid OK's minimum for two-way residential streets |
| street strip | m | 15 (49 ft); Weatherford OK asks 50 ft |
| corner radius at the curb | m | 7.6 (25 ft): West Sacramento's local residential standard; codes run 15–30 ft |
| curb / gutter width | m | 0.15 / 0.45 (6 in / 18 in, the usual section; look only) |
| driveway side margin / flare | m | 0.3 / 0.9 over 1.8 m (look only) |
| paved lot entrance | m | 9, two per street front (look only) |
| stall *(v1.4)* | m | 2.743 × 5.486 (9 × 18 ft): an option in Oklahoma City's zoning code, whose basic stall is 8.5 × 18 ft |
| parking aisle *(v1.4)* | m | 7.315 (24 ft), beside 9 × 18 ft stalls at 90° (Medford WI's code) |
| stall line / walkway and drive lane at a storefront / truck yard *(v1.4)* | m | 0.10 / 3 + 7.3 / 22 (look only) |

Street values from search excerpts of the cities' published standards (2026-12-21); the codes' own
pages could not be opened. `STREETS` in `src/config/terrain.ts`.

## Acceptance criteria

- **CITY-01**: The same seed produces an identical neighborhood; a different seed produces a
  different one.
- **CITY-02**: No two house footprints overlap, and no house sits in a street.
- **CITY-03**: Construction-class shares are within ±3% of 25 / 55 / 20%.
- **CITY-04**: `buildingAt` returns the house whose footprint contains the point, and null in
  streets.
- **CITY-05**: The mixed town is deterministic from its seed, and has every built Spec 22 type in the
  counts its zone table gives.
- **CITY-06**: In the mixed town no two footprints overlap (houses and other buildings), and none
  sits in an open street or outside its zone.
- **CITY-07**: Every one-story house in the mixed town is identical to the house on that lot in the
  houses-only town of the same seed.
- **CITY-08**: The town defaults to houses-only in the sim (tests, benchmark) and to mixed in the app;
  switching rebuilds the town and keeps the storm's settings.
- **CITY-10**: Two-story homes stand on their sourced share of the mixed town's house lots, inside the
  lot, and the houses-only town has none.
- **CITY-14** *(v1.6)*: Slice B's zones: seven apartment complexes on ten blocks, each around a paved court with
  whole stalls; every mobile home inside its own space, none on a lane; the school's blocks touch but don't
  overlap; each church inside its three lots, and the block's other houses kept.
- **CITY-15** *(v1.7)*: Slice C's zones: two towers of 24 and 38 stories, both of standard construction, mid-rises of 5–14 and low-rises of 2–4
  downtown, each on its street's sidewalk or plaza and at least a joint from the next, buildings on all four sides of
  every block with a court; no more than a quarter of downtown is parking; its trees stand on grass, their crowns clear of its walls; the hospital, the
  schools and the mall clear of their lots, all but the mall a walk's width beside theirs on one block, whose stalls are whole, with an aisle at the street;
  the park's walks meet the curb on all four sides and each other, and no tree stands on one.
- **CITY-09**: The mixed town's roughness follows from what stands there: with every type built,
  downtown reads urban (z₀ ≥ 1 m), house blocks as before, and open parking smoother than either.

- **CITY-11**: The mixed town's streets: every point of a street's center line is asphalt except inside a
  superblock, where there is none; no house, typed building or tree trunk stands on a street, curb or
  driveway. The houses-only town has no streets: its cover, trees and roughness are unchanged.
- **CITY-12**: In the mixed town every house with a garage door has one driveway, reaching from the
  whole width of its door to the curb without a gap; a house without one has a front walk from its door to the curb
  *(v1.7)* and nothing else paved; each paved lot has
  two entrances on each open street it fronts.
- **CITY-13** *(v1.4)*: Every paved lot has painted stalls in front of its building, all whole and of the
  stated size, on the lot and clear of its building's drive lane or truck yard; none crosses an entrance's
  way in. Lots without a typed building, and the houses-only town, have none.

## Cost (v1.3)

Built once with the town. Streets are looked up in constant time from the block grid (no list to
search), so the ground track's cover lookup stays constant-time; the roughness field folds them in once
when it is built. Nothing is added per physics step. Drawing: Spec 06 REND-35.

## Simplifications / out of scope

- Every street is the same local street: no wider arterials, and no road leaves the town. Curbs have no
  height in the physics (15 cm in reality), so nothing trips on them.
- Both towns are planned by hand on one street grid; road networks, names, zoning rules and
  settlement types come with generated towns (Spec 24, Phase 16). The mixed town stays a choice beside them, and the reference for
  speed and damage (the user, 2026-12-28).
- Power poles and vehicles: Spec 23.
- Ground cover (Spec 17) of the houses-only town: lawn over the neighborhood's square, lots and streets
  alike, farmland around it. In both towns the terrain roughness is worked out from the buildings and this
  cover (Spec 17), not set for the whole map.

## Decisions

Made by Claude (CLAUDE.md rule 1) unless noted.

1. **Mixed town by default, a small city's center** (the user, 2026-12-21).
2. **The sim still defaults to houses-only.** The two benchmark scenes, fixed by the user, and the
   house calibration (Spec 03) were set in that town; keeping it as the default keeps them comparable.
3. **Houses keep their draws,** so swapping a block for a school changes no other house, and the two
   towns can be compared house by house.

4. **Streets now, in the mixed town only** (the user asked for streets, 2026-12-21; keeping them out of
   the houses-only town is Claude's choice): that town is the reference for calibration and benchmark.
   Road networks and street names stay in Phase 16.
5. **26 ft between curbs, not the whole 15 m strip:** the strip is a right-of-way, and the two Plains
   standards found agree on 26 ft for local streets.
6. **Apartments in seven complexes, not one district** (the user, 2026-12-22: complexes "are generally
   spread out in town"). Ten blocks: five complexes near the school, downtown, the hospital, the shops and
   the mall, and two among the houses. The default EF4's center crosses three (8, 5; 5, 14; 4, 18–19),
   passes 270–360 m from two and 660–710 m from the other two, so one run shows them hit head-on, from
   the side and brushed. The share of homes this gives is checked against a sourced figure in slice B, and
   the first complexes' cost is measured before the rest go in.

7. **The mobile home park on the south edge, beside the industrial blocks** *(v1.6)*, not on the east side:
   parks are often zoned next to industry, and the default storm's track crosses it, where the east side is
   about 1 km from it. Proposed to the user with slice B's demo; moving it is one line.
8. **Two-story homes at the regional share, 22%** *(v1.6)*, the same for every block. Real towns cluster them
   by age of neighborhood; the generated cities (Phase 16) can.
9. **Ten apartment blocks fit** *(v1.6)*: the share of homes in apartments matches the region's 17% for
   buildings of five or more units, though it is about twice what a city like Enid has. The town stands for one
   with more offices than Enid, so the plan stays as the user asked for it.
10. **Main-street rows, not towers in lots, make up most of downtown** *(v1.7)*. The user asked for a small
   city's skyline: a few blocks of 2–5 stories, a few mid-rises, one or two towers. Towns of this size have
   continuous street fronts of narrow lots with parking behind them.
11. **Buildings on all four sides, small courts and trees, not rows and open lots** *(v1.7)*. The first layout put the
   same buildings in solid rows, with five half blocks left as parking lots. The user found the lots ugly
   (2026-12-22) and approved spreading the buildings out, with small courts behind them, planting and a park.
   The number of buildings stays about the same, so it costs about the same.
12. **The hospital and the schools on one block each** *(v1.7)*, not two, two and four. Their first plots had the lot apart from
   the building and a field of lawn between or behind, which the user found weird (2026-12-22). So the schools have no sports field. The other blocks keep their houses.
13. **The park has walks** *(v1.7)*. A plain lawn with a ring of trees didn't look like a park to the user (2026-12-22). The walks
   are a rule in x and z, as the streets are: no texture, mesh or draw call, and the sim's ground cover has the same ones.
14. **A mall of seven parts on six blocks** *(v1.7)*, not three parts on eight. The user found its parking massive and the mall too
   small (2026-12-22). It had some 14 stalls per 1,000 sq ft of its floors; it now has about 4, in the range
   malls are planned for (4 to 5, an estimate from common practice). The big-box stores are longer for the same reason (Spec 22): bare paving lay beside them.
15. **Both towers are of standard construction** *(v1.7)*, not drawn. In the default town the 38-story one had drawn weak, a quarter's
   chance from shares meant for houses (Spec 03), and the user didn't want it so (2026-12-22). A tower's design is engineered and reviewed.

## Changelog

- v1.10 (2026-12-28, Phase 16 slice A): generated towns have a spec of their own and don't replace the mixed town. Neither town changes. Approved.
- v1.9 (2026-12-23, Phase 13 slice E): the interface names what `mixedTownPlan` returns since slice C (`TownPlan`). No change to the town. Approved.
- v1.8 (2026-12-22, Phase 13 slice D): power poles and parked vehicles in the mixed town (Spec 23). Approved.
- v1.7 (2026-12-22, Phase 13 slice C): downtown, the hospital, the high school and the mall laid out (CITY-15,
  decisions 10 to 15); front walks for the houses without a garage (CITY-12); with every type built, the town's roughness is checked (CITY-09); homes table updated. Approved.
- v1.6 (2026-12-22): slice B's zones laid out; two-story share sourced (22%); the park moved to the south edge;
  churches on three lots; the share of homes in apartments compared with surveys (decisions 7–9, CITY-14).
  Approved.
- v1.5 (2026-12-22): apartments spread over the town in seven complexes, ten blocks (decision 6), in place
  of two clusters on six. Not built yet (slice B). Approved.
- v1.4 (2026-12-21, Phase 13 slice A): painted parking stalls on the paved lots (CITY-13), at the user's
  request. Paint only: cover, roughness and scour don't change. Approved.
- v1.3 (2026-12-21, Phase 13 slice A): streets, curbs, driveways and lot entrances in the mixed town
  (CITY-11, CITY-12), at the user's request. Approved.
- v1.2 (2026-12-21, Phase 13 slice A): the streets inside a zone are paved too: seen in the app, they
  were grass strips between parking lots. Interface: `houseAt`, as built. Approved.
- v1.1 (2026-12-21): two-story homes on some house lots (the user's request; CITY-10).
- v1.0 (2026-12-21, Phase 13): the mixed town (CITY-05 to CITY-09).
- v0.6 (Phase 7): the layout's ground cover for Spec 17 (`townCover`).
- v0.5: Phase 2 test neighborhood.
