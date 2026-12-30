# Spec 25 — Farm Buildings

Status: Draft (v0.3) — Phase 16, slice E. **Approved so far:** barns and machine sheds (types, damage table, model, weights, strengths, cost, and FARM-02 and FARM-07 as far as they speak of them). Grain bins, tower silos and the farmstead's layout are still a draft. The user agreed on 2026-12-23 that barns and grain silos are built with the rural settlements ([roadmap](../phases/ROADMAP.md)).

## Purpose

Outside the towns a tornado mostly meets farmsteads: a house, a barn or machine shed, a few steel grain bins, sometimes a tower silo. Barns are the EF scale's first damage indicator. Bins are light
for their size: an empty one buckles, tears off its bolts and rolls or flies across the fields.

## Types

| Type | Rated on | Size | Source |
|---|---|---|---|
| Old barn, timber frame (`barn`) | DI 1 (SBO) | 13–18 m along the ridge, 9.5–12.5 across, at most 232 m² (2,500 sq ft); walls 4.2 m, roof 9 in 12; a door 3.6 m wide and 3.7 high in one end | DI 1's typical construction; sizes estimated |
| Machine shed, post frame (`machineShed`) | DI 1 (SBO) | 15–19 × 10–12.2 m, the same limit; walls 4.1 m, roof 3.6 in 12; a door 6 × 3.5 m in the front or one end | the same |
| Large machine shed | DI 21 (MBS) | Spec 22's metal building, at its small end | exists |
| Grain bin, farm | C-5 (Canada) | drawn from the survey below; one documented farm bin is 14.6 m across with 12.8 m walls | Wittich & Praeuner 2022 |
| Grain bin, commercial | C-5 | the same with stiffened walls | the same |
| Tower silo, concrete staves | C-5 | 4–10 m across, 20–50 m tall | C-5's typical construction |

The US scale has no indicator for bins and silos. Canada's has (C-5), on the same basis: 3-second gusts at 10 m. The church is rated on Canada's scale for the same reason (Spec 22).

**Bin sizes:** of 717 bins surveyed in Iowa, 307 were up to 25 ft across, 330 between 25 and 50 ft, 37 between 50 and 75 and 36 larger (Troulis et al. 2022). Farms get the first two groups.

### Damage tables

DI 1, mph, expected / lower / upper (McDonald & Mehta 2006, the EF scale's report, page A-2; read 2026-12-28):

| DOD | Damage | Speed |
|---|---|---|
| 1 | Threshold of visible damage | 62 / 53 / 78 |
| 2 | Loss of wood or metal roof panels | 74 / 61 / 91 |
| 3 | Collapse of doors | 83 / 68 / 102 |
| 4 | Major loss of roof panels | 90 / 78 / 110 |
| 5 | Uplift or collapse of roof structure | 93 / 77 / 114 |
| 6 | Collapse of walls | 97 / 81 / 119 |
| 7 | Overturning or sliding of entire structure | 99 / 83 / 118 |
| 8 | Total destruction of building | 112 / 94 / 131 |

C-5, farm silos or grain bins, Canadian revision 3d (2026; read 2026-12-28), km/h, and in mph by conversion:

| DOD | Damage | km/h | mph |
|---|---|---|---|
| 1 | Silo cap blown off; empty unanchored bin lofted, toppled or rolled; empty anchored or half-full bin buckled | 105 / 90 / 120 | 65 / 56 / 75 |
| 2 | Empty part of a concrete stave silo blown down; empty anchored bin lofted, toppled or rolled; roof off a half-full or full bin | 150 / 120 / 180 | 93 / 75 / 112 |
| 3 | Full part of a concrete stave silo blown down | 195 / 145 / none given | 121 / 90 / – |

The 2014 edition had a fourth row (up to 260 km/h). Revision 3d took it out, so bins and silos can no longer rate a tornado EF3. For full bins it asks for an engineering analysis instead of a table speed.

## Model (outline)

### Barns

Two types of Spec 22's box family, with its bays, cells, inside pressure, waiting, debris and colliders. A bay is one post spacing, 2.44 m; a roof cell is one bay of one slope.

| Part | In the framework | What it is |
|---|---|---|
| edge trim | `trim` | ridge caps, eave and corner trim |
| roof panels | `deck` | metal sheets on purlins, or on an old barn's spaced boards. There is no covering over them |
| large door | `door` | one sliding or overhead door, wider than a bay: it covers part of several and goes as a whole |
| roof structure | `roof` | the trusses: both slopes of a bay go together, since a truss spans from wall to wall |
| walls | `wall` | posts, girts and siding |

- **Order of failure** as in the table: panels at the roof's edges, the door, then more panels and trusses lifted off, then walls that have lost their roof fall.
- **An open door** lets the wind in and helps the roof go. That is Spec 02's rule for a dominant opening, and nothing new is needed.
- **Walls** span from the ground to the trusses. Once the roof is gone the posts stand free, held by the soil alone: that is about 0.3 of what the post itself can bend (below). An old barn's posts stand on a stone foundation: 0.1.
- **No slab:** an earth floor. It is only drawn differently. The ground inside is the ground: debris lands on it as on the field, no edge to catch on.

**DOD rules** (whole building; shares of all its parts):

| DOD | Holds when |
|---|---|
| 1 | any trim lost |
| 2 | any roof panels lost |
| 3 | the door gone |
| 4 | 30% of the roof panels lost |
| 5 | any roof structure lost |
| 6 | a quarter of the walls down |
| 7 | half of the roof and half of the walls down |
| 8 | 90% of both |

Rows 7 and 8 count as destroyed: half the walls and half the roof down is a total loss, as for the other box buildings (Spec 22).

Row 7 is "overturning or sliding of the entire structure". Posts set in the ground don't slide; a barn that goes over as a whole leaves its roof and walls down together, and that is what the rule measures.

**Weights** (Pa): machine shed, roof 140 of which panels 30, walls 100; old barn, roof 350 of which the sheet 35, walls 220 *(worked out: 2.8 kg/m² of 29-gauge sheet, 38 × 89 mm purlins and girts 0.61 m apart, trusses 2.44 m apart; 19–25 mm boards on heavy timber)*.

**Strengths, engineering values** (then calibrated, as in Spec 22):

| Part | Machine shed | Old barn | From |
|---|---|---|---|
| trim | 900 Pa | 900 | light-gauge edge metal, as Spec 22's |
| roof panels | 2,700 Pa | 2,000 | allowed uplift of 29-gauge sheet on screws, 2.68 kPa: its purlins' wood is old, so nothing is added for overstrength; an old barn's sheet is on nails *(estimate)* |
| door | 850 Pa | 850 | *(estimate)*: a light sliding door, about 18 psf; none found |
| roof structure | 1,400 Pa | 1,400 | *(estimate)*: designed for 40–47 m/s, about 700 Pa net on a truss, twice that at failure; no tests of the tie found |
| walls | 4,500 N·m/m | 5,000 | 6 × 6 in post, 24 MPa at failure, every 2.44 m; old barn: heavier posts farther apart *(estimate)* |

### Grain bins

A thin cylinder with a cone roof on a concrete pad. What was seen after the 2020 derecho, at one farm with winds over 100 mph: four empty farm bins destroyed (roof torn or caved in, the windward wall buckled, then bolts torn
out of the concrete; one of the four was crushed by the catwalk between them), and one commercial bin of the same size unharmed. The difference was vertical stiffeners and 3/4 in bolts instead of 1/2 in, both every 5 ft round the base (Wittich & Praeuner 2022).

| State | What happens |
|---|---|
| roof | the cone tears off or caves in |
| wall | the windward side buckles; without its roof the rim has no hoop and gives sooner |
| anchors | the sum of overturning and uplift against the bolts and the weight |
| loose | a rigid cylinder in the heavy-debris engine, flattened once buckled: rolls, flies, lands on things |

- **Grain holds it down.** An empty bin weighs a few tonnes, a full one hundreds: how full each is comes from a draw. A full bin can lose its roof, not its footing.
- **Farm or commercial** is the construction class: Spec 03's weak, standard and strong don't fit a bin.
- **Calibration:** median winds at C-5's expected speeds for anchored, empty bins, then checked against the survey of all 717: in winds of under 80 to over 120 mph, 119 collapsed, 74 were breached, 40 had minor damage and 484 none.

### Tower silos

Staves held by hoops: the cap goes first, then the empty part from the top, by overturning at the level of the silage. It breaks into rubble; it doesn't roll.

### The farmstead

A house (Spec 03), one or two barns, none to five bins in a row, a grove on the north and west (Spec 15), a gravel yard and a drive to the country road, a pickup or two (Spec 23). One farm for every 1.9 to 3.3 km² (Spec 24).

## Acceptance criteria

Barns have the framework's own criteria too (BLDG-01 to 34): its tests run over every type.

- **FARM-01**: Layout is deterministic; no farm building overlaps another, a tree's trunk or a road.
- **FARM-02**: A barn's DOD follows DI 1's table for every part state tested; a bin's and a silo's follow C-5's. DOD never falls.
- **FARM-03**: Wind pressure on a bin's wall and cone roof matches the chosen published coefficients all the way round.
- **FARM-04**: A bin comes loose exactly when overturning and uplift beat bolts and weight; a full one never does in any wind the sim can make.
- **FARM-05**: A commercial bin outlasts a farm bin of the same size, by the ratio its bolts and stiffeners give.
- **FARM-06**: A loose bin is one rigid body of the bin's mass; it goes through no wall, slab, silo, vehicle or other bin, and none goes through it.
- **FARM-07**: Pieces have the failed part's mass, and nothing stays up where nothing holds it (as BLDG-13 and BLDG-28).
- **FARM-08** *(validation)*: Median winds for each DOD within ±5% of DI 1's and C-5's expected speeds for standard construction, over open country.
- **FARM-09** *(validation)*: Under steady straight winds spread as in the Iowa survey, the share of bins lost is within ±10 points of the surveyed 27%.
- **FARM-10** *(validation)*: Nothing impossible happens (SIM-18) in an EF4 pass over a rural map with 20 farmsteads.

## Cost

- State is one byte and one capacity a part, as in Spec 22; a barn has about 16 wall bays and 12 roof cells, a tenth of a metal building, a bin a dozen parts. They wait for their wind as other buildings do (BLDG-32).
- **Barns add no new kind of work**: box colliders, wind at one sample (under 40 m long), pieces as Spec 22's. Nothing is computed for one while its wind is calm. The door is one flag on two or three bays.
- A rural map has 10 to 20 farmsteads, so far fewer buildings under the core than any town. A loose bin is one more heavy body with one collider.

## What it can meet

Each pair gets a direct test of about a second when both exist: ground without a slab, streets and gravel; standing walls and the farmhouse; trees of the windbreak; poles and vehicles; light and heavy debris; another farm building against it (`beside`); tiles that join, wait or are left behind; the detail zone (the lab); a full engine; saved reports.

## Decisions

1. Barns are box buildings of Spec 22, not a family of their own (v0.3): posts, trusses and panels map onto its bays, cells and deck, so waiting, debris, colliders, the report and their tests come along at no extra cost.
2. Two types instead of one (v0.3): an old timber barn weighs more than twice as much as a post-frame shed and breaks into heavy boarded wall, not sheet metal. Both are rated on DI 1, which covers both.
3. Wall height and pitch are fixed per type, the plan is drawn (v0.3): 25 cm of wall is less than a ring of siding and would cost every building fields of its own.
4. A door is one part over several bays (v0.3): 3.6 to 6 m doors don't fit a 2.44 m bay, and a wider bay would tear the roof off in slabs of 5 × 6 m.
5. The soil gives way before the post (v0.3): the usual embedment formula (non-constrained post, 1.2 m deep, average clay) gives about 1.4 kN·m per m of wall at failure against the post's 4.5, so a wall without its roof keeps 0.3.
6. Wall collapse comes from the roof's loss (v0.3), so their row sets the roof's strength or theirs, whichever governs, as for a big box.

## Simplifications / out of scope

- No hayloft or floor over a barn, no stalls or lean-tos; machinery and hay inside aren't debris.

- No livestock, center pivots (Phase 18), hoop barns or grain elevators; catwalks between bins aren't modelled, though one crushed a bin in the survey.
- Grain spilled from a torn bin isn't debris.
- A bin buckles in steps (whole, buckled, flattened), not as a deforming shell.

## Published figures

Read for slice A; all of them, with how each was seen, in [Phase 16's sources](../phases/phase-16-sources.md).

- **Wind on a round wall:** the Eurocode for silos, EN 1993-4-1, annex C, equation C.1. The pressure coefficient round the wall from the windward side, C<sub>p</sub>(θ), is a sum of cosines that depends on height over diameter: for a bin as tall as it is wide +1.00 in front,
  −1.35 at most near 85° and −0.26 behind, which makes a drag of 0.50 on the bin's outline *(worked out)*. A wind tunnel test of a squatter tank (Portela & Godoy 2005) agrees: 0.90, −0.81, −0.25, 0.46. ASCE 7-16's force coefficient for a bin on the ground is 0.63, a code's safe side.
- **Without its roof** a bin has suction inside as well (annex C: 0.6 more pressure inward, all round), and its wall keeps 60% of its strength against buckling (§ 5.3.2.5, table 5.2).
- **Weights**, wall and roof, stiffened tanks (Chief CHT06): 4.6 m across and 5.3 m tall 1.6 t, 7.3 × 7.5 m 3.1 t, 9.1 × 7.5 m 4.2 t, 9.1 × 10.7 m 6.3 t. The roof alone 0.26 t at 4.6 m and 0.9 at 9.1. Farm bins have no stiffeners and weigh less: 0.95 t for one 4.5 m across.
- **Walls:** 18 gauge in every ring of the small tanks; 14 gauge at the top to 9 at the foot of a 27 m commercial bin, with stiffeners. Steel of 275–340 MPa yield.
- **How far bins went:** seven surveyed cases, 37 to 457 m, most 180–460 m, in EF0 to EF2 winds (36–49 m/s where one was given). Surveys tell of the notable ones, so the usual distance is shorter. None found for EF3 and up.
- **How full in spring:** farms in Iowa, Kansas and Missouri held 39–46% of their capacity on 1 March 2025 and 20–28% on 1 June (USDA). As farmers empty one bin after another, many are empty then and some are full *(inferred)*.
- **Barns:** posts of 6 × 6 in or three plies, 2.44 m apart, 1.07–1.22 m in the ground with a concrete collar against uplift (Portage MI's standard; NFBA's worked example). 29-gauge roofing 2.8 kg/m², allowed 2.7 kPa of uplift with its screws on purlins 0.61 m apart, 4.5 with more screws. Designed for 40–47 m/s.
- **Stave silos:** staves of 762 × 254 × 64 mm, so an empty wall of about 150 kg/m² *(worked out)*. One hoop a stave (0.76 m) in the upper 6–8 m, two below, three at the foot; rods of 14–17 mm (Minnesota 1937, silos of 11–15 m).

**Not found, to decide in slice E:** pressures on a bin's cone roof; the buckling pressure of a corrugated wall without stiffeners, and what such a bin weighs; the strength of a barn's tie from truss to post and of its door; wind bracing of stave silos, and hoops for those of 20–50 m; how full single bins are.
Two papers that may have them have to be fetched by hand: Ruder's thesis on wind damage to bins (University of Nebraska, 2022) and the Natural Resources Conservation Service's design guide PA-12 for post-frame buildings.

## Sources

- McDonald, J. R. & Mehta, K. C. (2006), *A Recommendation for an Enhanced Fujita Scale*, Texas Tech University ([PDF](https://www.depts.ttu.edu/nwi/pubs/fscale/efscale.pdf)).
- *Enhanced Fujita Scale, Damage Indicators and Degrees of Damage (Canadian implementation)*, revision 3d, 2026 ([PDF](https://www.uwo.ca/ntp/docs/EFscale_DI-DOD-Guide_Revision3d.pdf)).
- Wittich, C. E. & Praeuner, B. (2022), "Case Study Evaluation of Farm and Commercial Grain Bins during the August 2020 Iowa Derecho Windstorm" ([PDF](https://par.nsf.gov/servlets/purl/10385016)).
- Troulis, E. et al. (2022), "Functionality Recovery of Steel Grain Bins in Rural Communities Following the August 2020 Iowa Derecho" ([PDF](https://par.nsf.gov/servlets/purl/10398303)).

Read for this draft: the parts used of the two scales, the case study whole, and the results of the second survey.

## Changelog

- v0.3 (2026-12-30, Phase 16 slice E): barns and machine sheds settled and approved: two types of Spec 22's box family, their parts, weights, strengths, DOD rules and cost. Bins, silos and the farmstead stay a draft.
- v0.2 (2026-12-28, Phase 16 slice A): "Still to find" is replaced by what was found, and by what wasn't. Nothing in the model changed; a bin that has lost its roof now has figures for how much sooner its wall gives. Still a draft.
- v0.1 (2026-12-28): first draft.
