# Spec 24 — Generated Towns

Status: Draft (v0.1) — Phase 16. Written while Phase 15 was in validation, so nothing here is built or approved. What the user decided is marked;
the rest is Claude's proposal, to be settled in the slice that builds it ([phase doc](../phases/phase-16-city-generation.md)).

## Purpose

Both of today's towns are planned by hand on one grid of identical streets (Spec 05). This spec makes towns from a type and a number: rural, small town,
medium city, large metro and major metro, each with its own roads, land use, buildings, names and outline. Roughness, ground cover, damage and the storm
report follow from what is generated, as they do now.

**Decided by the user (2026-12-28):**

1. A map of up to 5.2 km × 5.2 km. Small towns fit on it whole. Medium cities and metros are a piece at true scale and real density, not a miniature.
2. Old centers have grids; newer suburbs have winding streets and cul-de-sacs, with houses facing every way.
3. The app opens on a generated medium city. The mixed town (Spec 05) stays in the list, and stays the reference for speed and damage checks.
4. The controls are the type and a **New town** button. Each town has a name and a number that brings the same town back.
5. **Towns aren't squares.** The square is only the limit of the simulated map; each town has an outline of its own inside it.

## Model

### Types

| | Rural | Small town | Medium city | Large metro | Major metro |
|---|---|---|---|---|---|
| Stands for | farmland and a crossroads hamlet | 2,000–5,000 people | about 50,000 | about a million | several million |
| Modelled on | Adair Co. IA, Kingfisher and Grady Co. OK | Sulphur OK, Grundy Center IA, Greensburg KS | Enid OK, Joplin MO | Oklahoma City, Moore OK, Wichita KS | Dallas TX |
| On the map | all of it | the whole town and the farms round it | downtown out to the edge, with fields beyond | downtown's side, suburbs, the edge | downtown and its neighborhoods, one edge |
| Homes per km² | 2–8, whole map | 140–180 | about 300 | about 440 | about 670 |
| Homes on the map, about | 60–200 | 900–1,800 | 5,000–6,500 | 9,000–11,000 | 15,000–17,000 |
| Tallest | grain bins | 2–3 stories | one or two towers | a downtown of towers | a larger one |
| Highway | two-lane | two-lane, its main street | divided highway at the edge | freeway | two freeways that cross |

Densities and housing are under "Published data". Homes on the map are the density times the part of the map the town covers. No type may hold more than the
test town of Spec 08 SIM-19 does (four mixed towns: 14,000 houses, 1,200 typed buildings, 31,000 vehicles, 46,000 trees in town) until slice A has shown what
the app can carry.

**The major metro is a Sun Belt one.** Chicago's homes are 27% in buildings of two to four flats, and the sim has no such building (nor rowhouses). Dallas needs only types that exist.

### How a town is made

In this order, each step from a random stream of its own, so that a change in a later step leaves the earlier ones as they were:

1. **Section lines.** The Plains were surveyed in square miles, and roads follow the lines: a road every 1,609 m, arterials in the city and country
   roads outside it. Their position on the map is drawn, so the center isn't always at a crossing.
2. **Highway.** By type, as in the table. It may run at an angle to the section lines. A small town's is also its main street.
3. **Center and outline.** The town grows from its center in cells of about 400 m (a sixteenth of a section, 40 acres, the unit land is sold and built up in).
   The next cell is the one with the best score: near the center *along the roads*, beside the highway or an arterial, next to what is built, plus a
   random part. Growth stops when the type's number of homes is reached. This gives what real towns have: a small town strung along its road, subdivisions
   that push out and leave farmland between them, and an old middle with newer rings round it. The order of growth is each cell's **age**.
4. **A metro is off center.** Its center is placed so that growth passes the map's limit on one or two sides and leaves the uneven edge on the side the tornado comes from.
5. **Land use.** Downtown at the center; shops along arterials and at their crossings; warehouses and metal buildings along the highway; mobile home parks at the
   edge; apartments near arterials; schools, churches and a hospital by the number of residents; a mall only from the medium city up; parks. Downtown, the
   hospital, the schools, the mall and the apartment courts reuse the mixed town's layouts (Spec 05 v1.5 to v1.7), turned to their street.
6. **Local streets** in each cell, by its age (below).
7. **Lots and buildings.** Lots along each street, with the house facing it at any angle. The share of two-story homes follows age, and its mean over the town stays the sourced 22%.
   Construction classes keep Spec 03's shares everywhere: no source was found for how they vary with age.
8. **Driveways, walks, parking, trees, poles and vehicles** by the rules of Specs 05, 15 and 23, along streets in any direction.
9. **Names.**

### Local streets by age

| Built | Pattern | 4-way crossings | Dead ends |
|---|---|---|---|
| before 1950 | grid, alleys left out | 32% | 13–15% |
| 1950s–1960s | bent, roughly parallel streets | 19–24% | 16–20% |
| 1970s–1990s | loops and cul-de-sacs, few ways in | 12–15% | 25–28% |
| since 2000 | winding but connected | 14–21% | 18–25% |

Shares of all street nodes, from Boeing (2020), table A3 (all US tracts by decade). Blocks: an urban street segment averages about 125 m in tracts from before 1940 and 150 m in those of the
1990s (worked out from the paper's "20% greater … a 25-meter increase").

### Roads

| Class | Width | Source |
|---|---|---|
| Local | 7.92 m between curbs, 15 m strip | Spec 05 |
| Cul-de-sac | the same, ending in a paved circle | *to source: the usual fire-code turnaround* |
| Collector | 11 m between curbs, 18 m strip | an Oklahoma city's code (36 ft and 60 ft); *which city to be confirmed* |
| Arterial | four lanes and a turning lane, 18 m; 36.6 m strip | the same code (120 ft); lanes *estimate* |
| Country road | two lanes, no curb; every other one gravel | *estimate* |
| Two-lane highway | two 3.66 m lanes and paved shoulders | *to source* |
| Freeway | 3.66 m lanes, 3.05 m right and 1.22 m left shoulders, a 15–18 m median | FHWA's summary of the Interstate standards; median from a secondary source, *to confirm* |

- **Shape.** Every centerline is a chain of straight lines and circular arcs, as roads are laid out. Curbs run at a fixed distance from it, and corners are rounded as now.
- **Lookup.** The map is cut into cells of about 32 m, each with the short list of road pieces near it. "What is paved here?" looks only at that list, so it takes the
  same time in any town. The ground's shader reads the same lists and follows the same rule: what is drawn is what the sim uses (REND-35).
- **Crossings for Phase 17.** Where a highway crosses another road the town records it: place, both roads, angle and widths. In this phase they cross at ground level.
- **Flat, no traffic.** As now: curbs have no height in the physics, and vehicles are parked.

### Beyond the outline

- **Farmland** with country roads, farmsteads (Spec 25), shelterbelts and groves (Spec 15), its fields lined up with the section lines.
- **Where a metro runs off the map** its ground, streets and roughness go on for the 1.5 km margin the wind needs (Spec 17), so the wind at the limit is a city's, not a
  field's. No buildings stand there: ones that a tornado could reach without hurting them would be false. How that looks is shown to the user before it is built.

### Names

Each town has a seeded name and population, and every road has a name. Grids get numbered streets one way and trees, presidents or local words the other; suburbs get a theme each, with
Court, Lane, Drive and Circle by shape; country roads and highways get numbers. Numbers and tree names are the commonest in the Census Bureau's list of US street names (Second, Third,
First, Fourth; Main is seventh). Highway numbers are ones no real road of that kind has, and the towns hit by well-known tornadoes aren't used as names. The storm report uses the names
(Spec 16): "near Oak Street and 3rd Avenue, 1.2 km WSW of the town center".

### The town's number, and the storm's path

- **The town has its own number,** apart from the storm's seed. The same storm can cross many towns, and many storms the same town. A type and a number give the same town on every machine.
- **The tornado starts outside the outline.** Today the middle of its path lies on the town's center (INST-24). A weak preset lives for only about 3.8 km, so in a town 5 km wide it would start
  among the houses. New rule: the path's line still passes through the town's middle, but if half its length is less than the distance from there to the
  outline, the start moves back to just outside it. A weak tornado then dies in the suburbs, as most do.

## Interface

Proposal; the names may change in slice A.

```ts
// src/core/terrain/roads.ts (pure)
interface RoadNet { pieces; cells; classes }           // lines and arcs, and the lists by map cell
function curbDistance(n: RoadNet, x: number, z: number): number;      // m, negative on the road
function surfaceAt(n: RoadNet, x: number, z: number): Surface | null;
// src/sim/towns/ : one file per step above
type SettlementId = "rural" | "smallTown" | "mediumCity" | "largeMetro" | "majorMetro";
function generateTown(type: SettlementId, number: number): TownPlan;
interface TownPlan { name; population; outline; roads; parcels; blocks; crossings; … }
type TownId = "houses" | "mixed" | { type: SettlementId; number: number };
```

`TownPlan` keeps the parts that `world.ts` reads today, so that trees, poles, vehicles, roughness, tracks and the engines take either kind of town.

## Published data

**Homes, by kind** (US Census Bureau, American Community Survey 2024 5-year, tables B25024 and B01003, through Census Reporter; land areas TIGER 2024; read 2026-12-28)

| | People | Homes per km² | Detached | Attached | 2–4 units | 5 or more | Mobile |
|---|---|---|---|---|---|---|---|
| Kiowa Co. KS (Greensburg's) | 2,422 | 0.6 | 85% | | | | 6% |
| Adair Co. IA | 7,460 | 2.4 | 87% | | | | 2% |
| Kingfisher Co. OK | 15,430 | 2.8 | 77% | | | | 16% |
| Grady Co. OK | 56,606 | 8.3 | 79% | | | | 12% |
| Greensburg KS | 722 | 79 | 75% | 0% | 15% | 6% | 4% |
| Grundy Center IA | 2,809 | 182 | 84% | | | | 0% |
| Sulphur OK | 4,874 | 143 | 79% | | | | 6% |
| Mayfield KY | 9,868 | 272 | 81% | 2% | 10% | 3% | 3% |
| Enid OK | 50,653 | 121 (city limits) | 79% | 2% | 7% | 9% | 2% |
| Joplin MO | 52,593 | 258 | 71% | 2% | 10% | 15% | 2% |
| Moore OK | 63,420 | 437 | 85% | 2% | 3% | 10% | 1% |
| Wichita KS | 397,945 | 413 | 66% | 5% | 9% | 17% | 3% |
| Oklahoma City OK | 697,125 | 195 (city limits) | 67% | 4% | 6% | 20% | 3% |
| Dallas TX | 1,307,930 | 671 | 41% | 4% | 7% | 47% | 1% |
| Chicago IL | 2,711,226 | 2,165 | 26% | 4% | 27% | 43% | 0% |

- City limits can take in a lot of farmland (Enid, Oklahoma City). Enid's *urban area* has 654 people per km² (Census Reporter), so about 300 homes: the medium city's figure.
- **By kind of place** (EIA RECS 2020, table HC2.1, millions of homes): urbanized areas 89.24, of them 57% detached and 24% in buildings of 5 or more; towns ("urban clusters") 11.20, 70% and 10%, 7% mobile; rural
  23.09, 79% and 2%, 15% mobile.

**Streets:** Boeing 2020, "Off the Grid… and Back Again?" (arXiv 2010.04771), table A3 and section 4.2 (read). Boeing 2017, "A Multi-Scale Analysis of 27,000 Urban Street Networks"
(arXiv 1705.02198), table 3: US cities and towns have a median of 25 crossings per km² and segments of 145 m (read).
**Section lines:** "most of our major through streets are on a grid of section lines" (Oklahoma City's plan, planokc.org; search excerpt).
**Farms:** 804 acres on average in Kansas and 467 in Oklahoma (USDA Census of Agriculture 2022, state profiles; search excerpt), so a farm for every 3.3 and 1.9 km².
**Freeways:** [FHWA](https://www.fhwa.dot.gov/programadmin/interstate.cfm) (search excerpt).

**Still to find (slice A):** schools, churches and hospitals per resident; shop and office floor area per resident; setbacks and lot sizes by decade; the cul-de-sac's circle; collector and arterial
sections from a named city; two-story share by decade; how tall downtowns are by city size.

## Acceptance criteria

Limits marked * are proposals to be set when the first towns exist, before anything is fitted to them.

- **TOWN-01**: The same type and number give an identical town, on both threads that build it; another number gives another town. The storm's seed changes nothing in it.
- **TOWN-02**: No two footprints overlap, and no building, trunk, pole or parked vehicle stands on a road, curb or driveway that isn't its own, in 20 towns of each type.
- **TOWN-03**: Every building's front faces a street it can be reached from, and every house with a garage door has a driveway from the whole door to the curb, at any angle.
- **TOWN-04**: Every road is connected to the highway: nobody lives on an island.
- **TOWN-05**: No town is a square: over 20 towns of a type, the built-up area fills at most 80%* of the smallest rectangle round it, the outline differs from town to town, and where it meets the fields no straight run is
  longer than 800 m*. (Sides cut by the map's limit don't count.)
- **TOWN-06**: Homes by kind are within ±5 points* of the type's reference places, and homes per km² of built-up area within ±20%*.
- **TOWN-07**: Four-way crossings and dead ends in the cells of each age are within ±6 points* of Boeing's shares; segment lengths within ±20%*.
- **TOWN-08**: Houses face every way: in suburbs from after 1960 no 45° sector holds more than a quarter* of the fronts.
- **TOWN-09**: `surfaceAt` agrees with the analytic distance to every road piece on random points (±1 mm), and the drawn surface with `surfaceAt` (pixel test, as REND-35).
- **TOWN-10**: The paved share of the roughness field's cells equals the area measured point by point (±3%, as TERR-29), for streets at any angle.
- **TOWN-11**: Roughness follows: fields read open, suburbs suburban, downtown urban; at a side cut by the map the wind blowing in from it is a city's.
- **TOWN-12**: Every preset at every Direction starts outside the outline and reaches the town, in towns of every type (replaces INST-24 for them).
- **TOWN-13**: Every highway crossing is recorded with its place, roads, angle and widths, and none is missing.
- **TOWN-14**: Every road has a name, no two different roads of a town share one, and the report names the streets nearest its rating point, start and end.
- **TOWN-15**: The mixed and the houses-only town are as before: all three benchmark scenes keep their fingerprints.
- **TOWN-16**: The app opens on a generated medium city; the Town control lists the five types and the mixed town; New town changes the number, and typing a number back brings its town back.
- **TOWN-17** *(validation)*: Nothing goes through a building or a slab, and nothing impossible happens (SIM-18), in an EF4 pass over a town of each type.
- **TOWN-18** *(validation, timed)*: In the default EF4 wedge's pass through each type's densest stretch, every one of the app's threads stays within its budget (Spec 18, with BLDG-15's 10% for spread).
- **TOWN-19** *(validation, timed)*: Load time, memory and frames on time stay within the phase doc's targets in the largest town.
- **TOWN-20** *(validation)*: In ten towns of a type, the same EF4 gives houses facing across and along its wind the damage the calibration gives them: turning the streets changes who is hit harder, not the mean DOD
  at a given wind (±0.3 DOD*).

## Cost

- **Per step:** nothing new. The generator runs once. A lookup of what is paved reads one cell's list, 1 to 6 pieces, against today's one crossing; it is used by the ground track, vehicles and loose debris at rest.
  What a town costs follows what stands under the core (SIM-19), so density sets the price, and TOWN-18 watches it.
- **At startup:** the town is built on several threads. Today's takes 1.5 s in a cold test process (measured 2026-12-28: 3,510 houses, 298 typed buildings, 18,854 trees, 664 poles, 7,771 vehicles, 78 MB). Four times
  that is too long to wait for if it stays in proportion: slice A measures it in the app and finds what can be built when first needed.
- **Drawing:** the house parts alone are 282,000 today; four times the houses need the simple far shapes (Spec 06) sooner. The road lists are two small textures.
- **Roughness field:** 411 × 411 nodes instead of 281 × 281, 11 MB instead of 5. Only what changed is rebuilt (TERR-32).

## Simplifications / out of scope

- Flat ground, no rivers, lakes or railways; no sidewalks, traffic lights, signs or road markings beyond a highway's lines *(to be judged in the app)*.
- No overpasses until Phase 17: a freeway crosses other roads at ground level.
- No two-to-four-flat buildings, rowhouses or residential towers: apartments stand for all homes in shared buildings.
- One region: the central Plains' survey grid, densities and house types, whatever the town's name.
- Construction classes don't vary with a neighborhood's age.

## Decisions

Made by Claude (CLAUDE.md rule 1) unless noted; those of the user are at the top.

1. **Grown, not drawn.** One rule of growth gives the outline, the age of each part and the density, so they agree with each other. A drawn outline filled with streets would need each of them set by hand.
2. **Same map limit for every type.** What a step costs follows the storm, not the map (SIM-19), and a small town with real farmland round it shows more than one cut out of it.
3. **Roads as lines and arcs with short lists by map cell,** not a picture of the distance to the curb: a picture sharp enough for a 15 cm curb over 5.2 km would take tens of MB and still be blurred up close.
4. **The town's number is not the storm's seed,** so that a town can be kept while the storm changes, which is how one compares storms.
5. **Reference places are Plains cities with surveyed tornadoes** where the figures exist (Greensburg, Joplin, Moore, Mayfield), so the sim's towns are ones such storms really hit.

## Changelog

- v0.1 (2026-12-28): first draft, with the user's five decisions of that day.
