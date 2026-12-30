# Spec 25 — Farm Buildings

Status: Approved (v1.0) — Phase 16, slice E. The user agreed on 2026-12-23 that barns and grain silos are built with the rural settlements ([roadmap](../phases/ROADMAP.md)), and approved their look, their breakup and the farmsteads on 2026-12-30.

## Purpose

Outside the towns a tornado mostly meets farmsteads: a house, a barn or machine shed, a few steel grain bins, sometimes a tower silo. Barns are the EF scale's first damage indicator. Bins are light
for their size: an empty one buckles, tears off its bolts and rolls or flies across the fields.

## Types

| Type | Rated on | Size | Source |
|---|---|---|---|
| Old barn, timber frame (`barn`) | DI 1 (SBO) | 13–18 m along the ridge, 9.5–12.5 across, at most 232 m² (2,500 sq ft); walls 4.2 m, roof 9 in 12; a door 3.6 m wide and 3.7 high in one end | DI 1's typical construction; sizes estimated |
| Machine shed, post frame (`machineShed`) | DI 1 (SBO) | 15–19 × 10–12.2 m, the same limit; walls 4.1 m, roof 3.6 in 12; a door 6 × 3.5 m in the front or one end | the same |
| Large machine shed | DI 21 (MBS) | Spec 22's metal building, at its small end | exists |
| Grain bin, farm (`farmBin`) | C-5 (Canada) | 4.6–9.1 m across, walls 4.9–7.5; one documented farm bin is 14.6 m across with 12.8 m walls | Wittich & Praeuner 2022; Chief's sizes |
| Grain bin, commercial (`commercialBin`) | C-5 | 7.3–11 m across, walls 6.4–10.7, stiffened | the same |
| Tower silo, concrete staves (`towerSilo`) | C-5 | 4.3–6.1 m across, 11.4–20.6 tall | documented farm silos; C-5's typical construction goes to 10 × 50 m |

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

## Model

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

### Round buildings

Bins and silos are a family of their own beside Spec 22's box, metal and framed ones (`round`): the same building record, so waiting for the wind, debris, colliders, the inspector, the report and the drawing find them as they find any other, but its own shape, loads and failures.

- **Shape:** a regular polygon of 16 sides with its corners on the circle, a roof of one or two bands of 16 slopes, all of it convex. One list of planes gives the solid debris meets, the colliders and the drawing, so what is seen is what is hit.
- **Parts:** the wall is four quarters (one a face) on each level, the roof one cell. A bin has one level as high as its wall; a silo one level for every three staves, 2.29 m.
- **Wind:** one sample at the eave. Every load goes with the velocity pressure there, and none with the pressure inside, except where the roof is gone.

### Grain bins

A thin cylinder with a cone roof on a concrete pad. What was seen after the 2020 derecho, at one farm with winds over 100 mph: four empty farm bins destroyed (roof torn or caved in, the windward wall buckled, then bolts torn
out of the concrete; one of the four was crushed by the catwalk between them), and one commercial bin of the same size unharmed. The difference was vertical stiffeners and 3/4 in bolts instead of 1/2 in, both every 5 ft round the base (Wittich & Praeuner 2022).

| State | Part | What happens |
|---|---|---|
| roof | `roof` | the cone tears off in four sections |
| wall | `buckle` | the windward side caves in above the grain; it still stands |
| anchors | `roll` | the bolts give and it goes over: from then on one rigid body of all its mass |
| crushed | `wreck` | the body comes down hard and folds flat, its mass the same |

**Wall.** Buckles when the wind's pressure on its windward side beats its share of the shell's critical pressure:
- Load: `q · (1.0 + 0.6 if the roof is gone)`, the stagnation pressure of EN 1993-4-1's annex C and its suction inside an open bin.
- Strength: `η · p_cr(free height, radius, sheet)`, times 0.6 without the roof. `p_cr` is EN 1993-4-1 § 5.3.4.5's critical pressure of a corrugated wall, smallest over its waves round the wall, with the commercial bin's vertical stiffeners in it. The free height is the wall above the grain. `η` is calibrated.
- What it does: the facet facing the wind moves in at the eave by a quarter of the radius, leaning from the grain's surface (or the pad) up. The drag coefficient goes to 1.2 (a hollow turned to the wind), and the roof's strength to 0.6.

**Roof.** Lifted off when `q · C_L` beats its weight and its bolts: `C_L` 0.50 at half as tall as wide to 0.65 at as tall as wide (cone of 27° with ribs).

**Going over** about its leeward edge, moments about that edge:
- For: drag on the wall at half its height, `C_D = π/2 · (0.28 + 0.04 d/H)` from annex C's first cosine (0.50 at d = H), and the roof's lift at the middle.
- Against: the weight at the middle, the bolts (each `T`, one every 1.52 m round, together as if at the middle), and the grain's friction on the wall, `½ · K μ · ρ g h² · π d` (K μ = 0.2, corn 720 kg/m³).
- So an empty bin that isn't bolted down goes at about 70 mph by weight alone, where C-5 has 65 and nothing was calibrated; one a tenth full holds a few mph longer, and one half full no wind of the sim's can turn over.

**Loose.** The heavy engine's body is the bin's own shape, buckled or not, roof or not: a convex hull, a thin shell's inertia, plates for the wind of `0.6 · D · H` from the side (`1.2` with its hollow turned to it) and `0.9` of its circle end on, and its roof's lift while it is upright. It rolls against a resistance of 0.15 of its weight, 0.08 of it the soft ground's and 0.07 its thin wall's
own giving way at every turn *(estimate)*, or it would never stop on level ground, and doesn't snag as sliding panels do.

**Folding.** Its wall lasts for 120 J/kg, as if dropped at 15.5 m/s, and then it folds: 0.35 as thick, a little wider, the mass the same. It no longer rolls: it slides, tumbles and comes to rest.
- As it goes over: a blow of that much at once (its fall over its edge, and the wind's work on the way, as for a mobile home).
- On its way: what the wall takes up adds up, 0.07 of its weight for every meter rolled (175 m of smooth rolling) and all of each knock harder than 8 J/kg (4 m/s) *(estimate)*; softer ones it springs back from. A knock is what the body loses of its energy (speed, spin and height) in a step while it can touch the ground.

In three EF4 passes over 32 farmsteads the 26 loose bins came to rest 9 to 1,090 m off, half of them within 130. Surveys tell of 37 to 457 m, in weaker winds and for the notable ones. Without the wear on the way they circled with the tornado for minutes, or rolled for 1 to 2 km in the storm's ordinary 25 m/s wind.

**Farm or commercial** is the type; Spec 03's weak, standard and strong don't fit a bin.

| | Farm bin (`farmBin`) | Commercial bin (`commercialBin`) |
|---|---|---|
| Across | 4.6–9.1 m | 7.3–11 |
| Wall | 4.9–7.5 m, at most as tall as 1.2 × its width | 6.4–10.7 |
| Sheet | 0.95 mm (20 gauge): what buckles is the thinnest ring *(estimate)* | 1.21, 1.52 (16) from 9.5 m |
| Stiffeners | none | hat section every 1.52 m, 400 mm², 40 cm⁴, 44 mm outside the wall *(estimate)* |
| Bolts | ½ in: 10 kN each before it tears out *(estimate)* | ¾ in: 22.5, by their area |
| Bolted down | four in five *(estimate)* | all |
| Weight | wall 10.1 kg/m² a mm of sheet, roof 14.2 kg/m² | the same and 5 for the stiffeners |

Corrugation 67.6 × 12.7 mm. The weights give Chief's tables within 10%, and the documented farm bin.

**How full:** half are empty, three in ten hold 15–85%, two in ten are full: a third of all capacity, which is what April and May have.

**Drawing.** All bins and silos of a view are one mesh, each with room for 900 corners, rewritten only when its state changes; rings, corrugation, stiffeners, hoops, the door and the chute are painted by the shader. A bin gone over leaves its pad and is drawn at its body's place.

**What the strengths give** (steady wind raised 1 mph at a time, 200 empty bolted farm bins; half of them by, one in ten to nine in ten): the wall caves in at 66 mph (53–88) and the bolts give at 98 (82–132); on nearly half of them the roof goes first, at 93. A commercial one: 97, 136, and the roof first on three in four, at 109. So a farm bin is
usually buckled and then gone at about 100 mph, and a commercial one beside it still stands, as in the 2020 derecho.

### Tower silos

Concrete staves held by hoops. The cap goes first, then the empty part from the top, by overturning at the level of the silage. It breaks into rubble; it doesn't roll.

| Part | What it is |
|---|---|
| `roof` | the cap: a light steel dome |
| `wall` | the empty part above the silage: all its levels together, half its staves in slabs of about 2 m that still hold together and half loose *(estimate)* |
| `foot` | the full part, once the empty one is down |

- **Size:** 4.3–6.1 m across, five to nine levels (11.4–20.6 m), staves 64 mm thick, 150 kg/m². C-5 describes silos up to 50 m; farms' were 11–21.
- **Empty part:** drag `0.65 · D · h` at half the free height against `η · W · D/2`: staves stand on each other, and only the hoops make them one piece, so of its weight's moment about the edge it has a calibrated share.
- **Full part:** its weight alone would hold it in any wind. C-5 has it down at 121 mph all the same: rusted hoops, which no figure describes. So it has a strength in Pa, calibrated to that row and marked as the table's, not the model's.
- **Silage:** 10 to 70% of its height *(estimate: filled in autumn, fed out until summer)*. It isn't debris; what is left of a fallen silo is a mound of it.

**DOD:** a bin 1 when buckled, or gone over without bolts; 2 when gone over with them, or its roof is off. A silo 1 cap, 2 empty part, 3 full part. Row 2 on counts as destroyed, and so does a bin that wasn't bolted down and went over (row 1).

**Strengths, engineering values** (then calibrated):

| Part | Farm bin | Commercial | Silo | From |
|---|---|---|---|---|
| roof | 850 Pa | 1,200 | 400 | *(estimate)*: bin roofs are sold for 35–45 m/s, about 590 Pa of lift at 40 m/s, and give at 1.4 times that; the silo's cap is held by a few clips, half as well |
| buckle | 0.45 | 0.45 | – | EN 1993-4-1: 0.5 for imperfections over a safety factor of 1.1 |
| bolts | 7.5 kN | 16.9 | – | above; the windward ones carry most, so all together hold three quarters of their sum |
| wreck | 120 J/kg | 120 | – | *(estimate)* |
| wall | – | – | 0.5 | *(estimate)* |
| foot | – | – | 1,800 Pa | row 3 of C-5 |

### The farmstead

A house (Spec 03), one or two barns, none to five bins in a row, a tower silo on a few, a windbreak on the north and west (Spec 15), a gravel yard and a lane to the country road, a pickup or two (Spec 23). One farm for every 1.9 to 3.3 km². Where each stands is in Spec 24 (Slice D); what each is:

- **Barns:** 60% of the barns behind the yard are timber barns, the rest machine sheds; two farms in three have a second beside the yard *(look)*. In their type's own sizes, the large door toward the yard: a timber barn's in its end, a shed's in its long side or its end.
- **Bins:** 4.6 to 11 m across, half the farms with small ones (up to 7.6 m), about as in Iowa's survey (307 of 717 up to 7.6 m, 330 from there to 15). **Over 9.1 m a bin is the stiffened commercial type**, whose sizes those are; the rest are farm bins. The walls of a row are as high as each other, within their types' limits.
- **Tower silos:** on one farm in twelve *(estimate)*, 1.5 m behind the far end of a timber barn, where the cattle were fed; one in five of those has two, side by side. No count by farm was found. In 1914 Kansas had a sixth of Wisconsin's silos; in 2011 the country had 130,515 towers for about 2.1 million farms, six in a hundred, most of them in dairy country. But they are still there long after the cattle, and a farmstead today stands for several of that time.
- Their numbers, seeds, fill and bolts come from a stream of their own, so every farm's house, yard, barns and bins stand where slice D put them. Only the windbreak behind a silo lies farther back.

**In tiles that haven't joined** they are drawn as they stand, from the same faces and with the same paint as after joining, so nothing changes when a tile joins; far away each is one box (Spec 24, Slice C).

## Acceptance criteria

Barns have the framework's own criteria too (BLDG-01 to 34): its tests run over every type.

- **FARM-01**: Layout is deterministic; no farm building overlaps another, a tree's trunk or a road. One farm in 9 to 16 has a tower silo, each behind a timber barn; bins over 9.1 m across are the commercial type; every size is one its type allows.
- **FARM-02**: A barn's DOD follows DI 1's table for every part state tested; a bin's and a silo's follow C-5's. DOD never falls.
- **FARM-03**: Wind pressure on a bin's wall and cone roof matches the chosen published coefficients all the way round.
- **FARM-04**: A bin comes loose exactly when overturning and uplift beat bolts and weight; a full one never does in any wind the sim can make.
- **FARM-05**: A commercial bin outlasts a farm bin of the same size, by the ratio its bolts and stiffeners give.
- **FARM-06**: A loose bin is one rigid body of the bin's mass; it goes through no wall, slab, silo, vehicle or other bin, and none goes through it.
- **FARM-07**: Pieces have the failed part's mass, and nothing stays up where nothing holds it (as BLDG-13 and BLDG-28). A loose bin folds once its wall has taken up its energy, on the open field within 200 m.
- **FARM-08** *(validation)*: Median winds for each DOD within ±5% of DI 1's and C-5's expected speeds for standard construction, over open country. A barn's rows 6 and 7 (its walls, which go with the roof whatever they would hold) within ±10%, as every type's (BLDG-09), and row 8 inside the table's bounds.
- **FARM-09** *(validation)*: Under steady straight winds spread as in the counties of the Iowa survey, the share of bins lost (collapsed, or breached at the roof or anchors) is within ±10 points of the surveyed 27%.
- **FARM-10** *(validation)*: Nothing impossible happens (SIM-18) and nothing heavy goes through a farm building in EF4 passes over rural maps across at least 20 farmsteads; light pieces through a wall at most one a pass.

## Cost

- State is one byte and one capacity a part, as in Spec 22; a barn has about 16 wall bays and 12 roof cells, a tenth of a metal building, a bin five. They wait for their wind as other buildings do (BLDG-32).
- **Bins and silos:** one collider each while the roof is on (a hull of 33 points), one check of three or four products a step in the wind that can hurt them. Loose, a bin is one body with one hull; a silo breaks into about 20 slabs. Drawn from one mesh a tile.
- **Barns add no new kind of work**: box colliders, wind at one sample (under 40 m long), pieces as Spec 22's. Nothing is computed for one while its wind is calm. The door is one flag on two or three bays.
- A rural map has a farm for every 1.9 to 3.3 km², so far fewer buildings are under the core than in any town.
- **Measured** (Apple M5, EF4 wedge, TOWN-18's test): over two farmsteads side by side with 15 barns, bins and silos, the most within 350 m on 20 rural maps, 1.04 ms a step on the sim worker and 0.19 on the heavy engine, 0.1 more on each than with the plain shapes. With a farm at a small town's edge and the town after it, 2.98 and 2.06. The budget is 4 each.

## What it can meet

Each pair gets a direct test of about a second when both exist: ground without a slab, streets and gravel; standing walls and the farmhouse; trees of the windbreak; poles and vehicles; light and heavy debris; another farm building against it (`beside`); tiles that join, wait or are left behind; the detail zone (the lab); a full engine; saved reports.

## Decisions

1. Barns are box buildings of Spec 22, not a family of their own (v0.3): posts, trusses and panels map onto its bays, cells and deck, so waiting, debris, colliders, the report and their tests come along at no extra cost.
2. Two types instead of one (v0.3): an old timber barn weighs more than twice as much as a post-frame shed and breaks into heavy boarded wall, not sheet metal. Both are rated on DI 1, which covers both.
3. Wall height and pitch are fixed per type, the plan is drawn (v0.3): 25 cm of wall is less than a ring of siding and would cost every building fields of its own.
4. A door is one part over several bays (v0.3): 3.6 to 6 m doors don't fit a 2.44 m bay, and a wider bay would tear the roof off in slabs of 5 × 6 m.
5. The soil gives way before the post (v0.3): the usual embedment formula (non-constrained post, 1.2 m deep, average clay) gives about 1.4 kN·m per m of wall at failure against the post's 4.5, so a wall without its roof keeps 0.3.
6. Wall collapse comes from the roof's loss (v0.3), so their row sets the roof's strength or theirs, whichever governs, as for a big box.
7. Bins and silos are a family of their own inside Spec 22's framework (v0.4), not boxes with a round look: their loads (stagnation, buckling, going over) have nothing in common with a wall bay's, but everything around them does.
8. A polygon of 16 sides (v0.4): 2% off the circle at most, 9 cm on a 9 m bin. The drawing has the same 16, so nothing stops short of what is seen or sinks into it.
9. The cone's lift is Andrade and Calil's (v0.4). Kebeli's measurements are a third of it; theirs is the higher and the one with totals, and with it an unbolted bin goes over at C-5's own speed.
10. Buckling by the Eurocode's formula times one calibrated share (v0.4), so size, sheet, stiffeners and grain act as they should and only the imperfections are fitted.
11. The dent is one flat plane that leans in (v0.4): a real one is a hollow with folds. A flat one keeps the shape convex, one hull and one drawing for it.
12. A bin folds in one step (v0.4) at an energy, as a mobile home breaks up: nothing published says at which. The energy adds up on its way (v0.6): a wall of 1 mm that has been tumbled over the fields isn't as good as new.
13. The roof's strength is the engineering value and only the bolts are fitted to the table's second row (v0.4). Fitted together, every bin lost its roof first, and without that lift stood to 150 mph, against what the derecho showed.
14. Rolling resistance (v0.4) belongs to round bodies alone: boxes stop by friction. A higher one alone doesn't bring bins to rest (tried up to 0.3 of the weight): the wind beats it as long as the bin is round, so it is the folding that stops them (v0.6).
15. A tower silo on one farm in twelve, at a timber barn (v0.5): an estimate between Kansas's few and dairy country's many. Placed behind the barn it moves nothing else on the farm.
16. The commercial type begins where the farm type's published sizes end (v0.5), so size alone decides, and a farm's largest bins are its strongest, as in the survey.
17. Bins in tiles not joined are triangles like the joined ones (v0.5), not simpler shapes: a change of looks when the storm comes near would be seen, and only a few near tiles have any.
18. A light piece set off from one bin stops short of the next (v0.6): rows stand 1.2 m apart, less than a long piece reaches, and it was pushed from one into the other.

## Simplifications / out of scope

- No hayloft or floor over a barn, no stalls or lean-tos; machinery and hay inside aren't debris.

- No livestock, center pivots (Phase 18), hoop barns or grain elevators; catwalks between bins aren't modelled, though one crushed a bin in the survey.
- Grain spilled from a torn bin isn't debris: a full bin or silo that comes down leaves a mound where it stood. Scraps that fall into an open one lie on what is in it.
- A bin buckles in steps (whole, buckled, folded), not as a deforming shell; the unloading tube and ladder aren't modelled, and a silo's chute is only painted on.
- A loose bin meets trees that lie or lean on the ground, not standing ones: those aren't colliders for any debris (Spec 15).
- Bins in a row are loaded as if each stood alone: annex C's grouped bins have less suction and the same push in front.

## Published figures

Read for slice A; all of them, with how each was seen, in [Phase 16's sources](../phases/phase-16-sources.md).

- **Wind on a round wall:** the Eurocode for silos, EN 1993-4-1, annex C, equation C.1. The pressure coefficient round the wall from the windward side, C<sub>p</sub>(θ), is a sum of cosines that depends on height over diameter: for a bin as tall as it is wide +1.00 in front,
  −1.35 at most near 85° and −0.26 behind, which makes a drag of 0.50 on the bin's outline *(worked out)*. A wind tunnel test of a squatter tank (Portela & Godoy 2005) agrees: 0.90, −0.81, −0.25, 0.46. ASCE 7-16's force coefficient for a bin on the ground is 0.63, a code's safe side.
- **Without its roof** a bin has suction inside as well (annex C: 0.6 more pressure inward, all round), and its wall keeps 60% of its strength against buckling (§ 5.3.2.5, table 5.2).
- **Weights**, wall and roof, stiffened tanks (Chief CHT06): 4.6 m across and 5.3 m tall 1.6 t, 7.3 × 7.5 m 3.1 t, 9.1 × 7.5 m 4.2 t, 9.1 × 10.7 m 6.3 t. The roof alone 0.26 t at 4.6 m and 0.9 at 9.1. Farm bins have no stiffeners and weigh less: 0.95 t for one 4.5 m across.
- **Walls:** 18 gauge in every ring of the small tanks; 14 gauge at the top to 9 at the foot of a 27 m commercial bin, with stiffeners. Steel of 275–340 MPa yield.
- **Iowa derecho, 10 August 2020** (Troulis et al. 2022, read whole on 2026-12-30): of 717 bins 119 collapsed, 74 were breached (roof torn off or buckled, wall buckled, anchors pulled out), 40 had minor damage and 484 none. By county: Benton 210, Tama 116, Story 108, Dallas 75, Cedar 74, Hardin 42, Linn 42, four others about 50. Gusts reported
  there (mph, US National Weather Service, Des Moines and Quad Cities offices): Dallas 65–70, Story 62–70 (one tower 104 for an instant), Hardin 70–77, Tama 70–90, Benton 70–126, Linn 68–112 and up to 140 estimated, Cedar 61–70 with 110 and more estimated in places. The paper gives no winds.
- **How far bins went:** seven surveyed cases, 37 to 457 m, most 180–460 m, in EF0 to EF2 winds (36–49 m/s where one was given). Surveys tell of the notable ones, so the usual distance is shorter. None found for EF3 and up.
- **How full in spring:** farms in Iowa, Kansas and Missouri held 39–46% of their capacity on 1 March 2025 and 20–28% on 1 June (USDA). As farmers empty one bin after another, many are empty then and some are full *(inferred)*.
- **Barns:** posts of 6 × 6 in or three plies, 2.44 m apart, 1.07–1.22 m in the ground with a concrete collar against uplift (Portage MI's standard; NFBA's worked example). 29-gauge roofing 2.8 kg/m², allowed 2.7 kPa of uplift with its screws on purlins 0.61 m apart, 4.5 with more screws. Designed for 40–47 m/s.
- **Stave silos:** staves of 762 × 254 × 64 mm, so an empty wall of about 150 kg/m² *(worked out)*. One hoop a stave (0.76 m) in the upper 6–8 m, two below, three at the foot; rods of 14–17 mm (Minnesota 1937, silos of 11–15 m).

- **Lift on a cone roof** (27°, wind tunnel): 0.50 of its plan with ribs and 0.55 smooth on a bin half as tall as wide, 0.65 and 0.75 at as tall as wide; no drag to speak of (Andrade Júnior & Calil Júnior 2004, table 6). Kebeli's cones of 30° had means of −0.20 to −0.25 (in Rodrigues et al. 2024).
- **Buckling of a corrugated wall:** EN 1993-4-1 § 5.3.4.5 and § 4.4: 1.7 kPa for 1.2 mm, 9.1 m across and 7.5 m tall *(worked out)*.
- **Tower silos on the Plains:** in 1914 Kansas had 6,510 and Nebraska 3,240, Wisconsin 41,535 and Iowa 16,236. In 2011 281,787 silos were in use in the country, 130,515 of them towers over 30 ft. No figure by farm.

**Not found,** so estimated: the strength of a barn's tie from truss to post and of its door, what a bin's bolt holds in its pad, a bin roof's fasteners, a stave silo's resistance to wind, at what blow a bin folds, how full single bins are.
Two papers that may have some of it have to be fetched by hand: Ruder's thesis on wind damage to bins (University of Nebraska, 2022) and the Natural Resources Conservation Service's design guide PA-12 for post-frame buildings.

**The model against the survey** (FARM-09): 28% lost against 27. But another 28% have their wall caved in, against 6% with minor damage. C-5 has half of all empty bins buckled at 65 mph; the survey found two in three unharmed in 60 to 126. The table rates the sim's damage, so it sets the strength, and the difference stays.

## Sources

- McDonald, J. R. & Mehta, K. C. (2006), *A Recommendation for an Enhanced Fujita Scale*, Texas Tech University ([PDF](https://www.depts.ttu.edu/nwi/pubs/fscale/efscale.pdf)).
- *Enhanced Fujita Scale, Damage Indicators and Degrees of Damage (Canadian implementation)*, revision 3d, 2026 ([PDF](https://www.uwo.ca/ntp/docs/EFscale_DI-DOD-Guide_Revision3d.pdf)).
- Wittich, C. E. & Praeuner, B. (2022), "Case Study Evaluation of Farm and Commercial Grain Bins during the August 2020 Iowa Derecho Windstorm" ([PDF](https://par.nsf.gov/servlets/purl/10385016)).
- Troulis, E. et al. (2022), "Functionality Recovery of Steel Grain Bins in Rural Communities Following the August 2020 Iowa Derecho" ([PDF](https://par.nsf.gov/servlets/purl/10398303)).

- National Weather Service, Des Moines, *August 10, 2020 Derecho* ([page](https://www.weather.gov/dmx/2020derecho)), and Quad Cities, *Midwest Derecho, August 10, 2020* ([page](https://www.weather.gov/dvn/summary_081020)); preliminary figures.
- Andrade Júnior, L. J. & Calil Júnior, C. (2004), wind pressures on low cylindrical silos with cone roofs, *Engenharia Agrícola* 24(3), 512–526 ([PDF](https://www.scielo.br/pdf/eagri/v24n3/a04v24n3.pdf)).
- Rodrigues, F. et al. (2024), *Engenharia Agrícola* 44, e20240050 ([page](https://www.scielo.br/j/eagri/a/5XpcSyptggPQspJMDmcv36n/)).
- EN 1993-4-1:2007, *Design of steel structures, Part 4-1: Silos*.

Read for this spec: the parts used of the two scales, the case study whole, and the results of the second survey.

## Changelog

- v1.0 (2026-12-30, Phase 16 slice E): the whole spec approved; FARM-08 to FARM-10 pass; the measured cost; "What the strengths give" from the calibrated strengths. The user watched an EF4 over a farmstead and liked it.
- v0.6 (2026-12-30, Phase 16 slice E): strengths calibrated in open country; FARM-08 to FARM-10 worded as they are tested; the survey's winds; a loose bin wears out on its way and folds (FARM-07; decisions 12, 14, 18); its rolling resistance 0.15; light pieces are no longer pushed from one bin of a row into the next. The farmstead's layout is approved.
- v0.5 (2026-12-30, Phase 16 slice E): the farmstead settled and approved: which farms have a silo, which bins are commercial, how they are drawn before their tile joins (FARM-01; decisions 15 to 17). The user liked the bins and the silo.
- v0.4 (2026-12-30, Phase 16 slice E): grain bins and tower silos settled and approved: the round family, its shape, the bins' buckling, lift, bolts and rolling, the silo's three parts, sizes, weights, strengths, how full they are. The user liked the barns' look and breakup.
- v0.3 (2026-12-30, Phase 16 slice E): barns and machine sheds settled and approved: two types of Spec 22's box family, their parts, weights, strengths, DOD rules and cost. Bins, silos and the farmstead stay a draft.
- v0.2 (2026-12-28, Phase 16 slice A): "Still to find" is replaced by what was found, and by what wasn't. Nothing in the model changed; a bin that has lost its roof now has figures for how much sooner its wall gives. Still a draft.
- v0.1 (2026-12-28): first draft.
