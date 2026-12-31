# Spec 22 — Building Types

Status: Approved (v1.29) — Phase 13; the cost criterion, Phase 14. Scope agreed with the user 2026-12-21 (see the phase doc).
The framework, the box buildings (slice A), slice B's homes, apartments, school and churches, and the
framed buildings (slice C) are complete below.

## Purpose

Until now every building is a one-story wood house (Damage Indicator 2). Towns also have mobile
homes, apartments, shops, schools, offices, hospitals, churches and warehouses, and they fail in
different ways at different winds: a big-box store loses its roof and then its walls fall over; a
mobile home rolls; a tower loses its glass and stands. This spec adds those types, each loaded by
the same wind, broken part by part, and rated on its own Damage Indicator.

One-story houses (Spec 03) don't change; two-story homes join them (the user, 2026-12-21). The detail zone (Spec 09) stays houses-only (the user's choice).

## Types

| Type | DI | Family | Stories | Plan (m) | Slice |
|---|---|---|---|---|---|
| Strip mall | 10 (SM) | box | 1 | 120–170 × 20–26 | A |
| Big-box store | 12 (LIRB) | box | 1 | 145–165 × 60–100 *(v1.11; was 80–130 long)* | A |
| Warehouse (tilt-up) | 23 (WHB) | box | 1 | 60–120 × 40–70 | A |
| Metal building | 21 (MBS) | metal frame | 1 | 60–100 × 30–45 | A |
| Mobile home, single-wide / double-wide | 3 / 4 (MHSW, MHDW) | manufactured | 1 | 18–23 × 4.3 / 8.5 | B |
| Two-story home | 2 (FR12) | wood frame | 2 | 10–14 × 8–11 | B |
| Apartments | 5 (ACT) | wood frame | 2–3 | 35–60 × 12–16 | B |
| Elementary school | 15 (ES) | box, several blocks | 1 | wings 60–80 × 18 | B |
| Church | C-3 (C-HC, Canada) | masonry with steeple | 1 (tall) | 25–35 × 12–16 | B |
| Low-rise office or main-street building | 17 (LRB) | framed | 2–4 | 12–40 × 18–30 | C |
| Old brick building *(v1.26)* | 9 (SPB) | box, unreinforced brick | 1–3 | 9–18 × 18–28 | Phase 16 D |
| Mid-rise | 18 (MROB) | framed | 5–14; up to 18 where a town's plan asks (Spec 24; DI 18 goes to 20) | 25–45 × 20–35 | C |
| High-rise, skyscraper | 19 (HROB) | framed | 24 and 38 | 34–44 × 32–40 | C |
| Hospital | 20 (IB) | framed, several blocks | 6–8, wings 2–3 | up to 120 × 90 | C |
| High school | 16 (JHSH) | framed wings, box gym and auditorium | 2, halls 1 (tall) | wings 70–85 × 20 | C |
| Shopping mall | 11 (LSM) | framed *(v1.11; was box)*, several blocks | 2 | up to 250 × 270: a cross of a hall, two wings and four department stores | C |

A strip mall's floor area, 2,400–4,400 m² *(v1.3; it was 900–2,400)*, runs from the largest strip
centers to small neighborhood centers in ICSC's US classes (split at 2,800 m², 30,000 sq ft); its
length is what fits one 185 m block with its yards. Depth and joist span are estimates.

A metal building's plan *(v1.5; it was 30–60 × 18–30 m)* is about 200–330 × 100–150 ft with a 24 ft
eave. Makers have no standard sizes; their guides give 30–300 ft wide, 30–500 ft long and 8–30 ft at the
eave, with clear spans to 150 ft as a standard order. Which sizes a town has is an estimate.

The US EF scale has no church indicator. Canada's version does (C-3, "Heritage Churches": brick or
stone, solid roof structure, may have a bell tower), on the same basis (3-s gust at 10 m).

### Damage tables

Expected / lower / upper wind speed in mph (3-s gust, 10 m, open terrain). Transcribed 2026-12-21
from the scanned pages of the WSEC 2006 report at spc.noaa.gov/efscale (DI 3–23), and from
Environment Canada's table 28 (C-3, km/h, converted). They live in `src/config/damageIndicators.ts`.

| DOD | 3 MHSW | 4 MHDW | 5 ACT | 10 SM | 11 LSM | 12 LIRB | 15 ES |
|---|---|---|---|---|---|---|---|
| 1 | 61/51/76 | 61/51/76 | 76/63/95 | 65/54/81 | 71/59/86 | 68/57/83 | 65/47/80 |
| 2 | 74/61/92 | 76/62/88 | 99/82/121 | 80/66/100 | 85/69/105 | 81/68/103 | 79/66/99 |
| 3 | 87/72/103 | 78/67/96 | 124/107/146 | 88/72/105 | 92/75/114 | 103/87/123 | 87/71/106 |
| 4 | 89/73/112 | 83/68/95 | 138/120/158 | 101/84/122 | 108/92/128 | 122/103/144 | 99/85/118 |
| 5 | 98/84/114 | 88/75/108 | 158/138/184 | 103/85/125 | 111/94/131 | 134/114/157 | 101/82/121 |
| 6 | 105/87/123 | 93/77/110 | 180/155/205 | 103/86/125 | 128/108/150 | 137/118/158 | 108/92/127 |
| 7 | 109/96/128 | 94/78/109 | none given | 122/103/143 | 144/124/166 | 173/147/201 | 125/108/148 |
| 8 | 118/101/136 | 97/80/117 | | 140/117/165 | 160/139/185 | | 139/117/162 |
| 9 | 127/110/148 | 113/93/131 | | 171/147/198 | 204/176/247 | | 153/130/180 |
| 10 | | 114/82/130 | | | | | 176/152/203 |
| 11 | | 127/109/145 | | | | | |
| 12 | | 134/119/154 | | | | | |

| DOD | 16 JHSH | 17 LRB | 18 MROB | 19 HROB | 20 IB | 21 MBS | 23 WHB | C-3 church |
|---|---|---|---|---|---|---|---|---|
| 1 | 68/55/83 | 68/55/83 | 70/58/86 | 70/58/86 | 72/59/88 | 67/54/83 | 68/55/83 | 56/43/68 |
| 2 | 79/66/99 | 80/67/103 | 83/68/103 | 86/69/107 | 86/72/109 | 89/75/108 | 83/69/105 | 71/56/87 |
| 3 | 87/71/106 | 101/83/120 | 92/75/113 | 93/75/111 | 92/75/111 | 95/78/120 | 88/75/107 | 90/71/109 |
| 4 | 101/83/121 | 101/83/122 | 99/83/118 | 101/83/120 | 95/78/115 | 117/96/135 | 103/88/122 | 115/93/137 |
| 5 | 101/85/119 | 133/114/157 | 101/83/120 | 104/87/122 | 114/95/136 | 118/95/138 | 114/93/126 | 140/118/162 |
| 6 | 108/92/127 | 143/122/167 | 119/98/140 | 129/110/157 | 118/97/140 | 138/118/158 | 124/102/144 | 168/143/193 |
| 7 | 114/94/136 | 188/161/221 | 129/110/150 | 143/115/165 | 131/110/152 | 143/120/168 | 158/131/186 | 196/171/221 |
| 8 | 125/108/148 | | 136/118/158 | 145/123/172 | 142/119/163 | 155/132/178 | | |
| 9 | 139/121/153 | | 145/120/167 | 159/123/183 | 146/118/170 | | | |
| 10 | 158/133/186 | | 210/181/268 | 228/190/290 | 148/127/172 | | | |
| 11 | 192/163/224 | | | | 210/178/268 | | | |

DI 9 *(v1.26)*, small professional building (its picture at spc.noaa.gov/efscale, read 2026-12-30), DOD 1 to 9: 65/54/81, 78/65/98, 89/74/107, 100/82/118,
100/84/117, 103/85/123, 124/105/145, 144/123/165, 157/148/200.

## Model

### Bays and cells

A building is one or more rectangular **blocks** in its own frame (as Spec 03: X along the
width, Z along the depth, Y up; faces 0:+X, 1:+Z, 2:−X, 3:−Z, the front). A block has:

- **wall bays**: each face, each story, split into bays of the type's bay length. A bay is one
  wall panel with, by type, glazing, an overhead or entry door, cladding and a parapet above it;
- **roof cells**: the plan split into n_x × n_z cells, each with its covering, its deck and the
  structure under it (a joist bay, purlin bay or truss bay);
- the type's **extras**: edge trim, canopy, rooftop HVAC units, cross walls, frames, anchorage.

Each part has a capacity and fails permanently the first time its load exceeds it. Capacities are
drawn as a house's are (Spec 03): base × class factor × building quality (β 0.12) × part scatter
(β 0.18; covering 0.35). The same construction classes and shares apply, and the survey rates weak
buildings at the DOD's lower bound, standard at the expected value and strong at the upper one.

**A store's broken glass is the exception** *(v1.4)*, as a house's windows are (Spec 03 v2.14): a strong
strip mall's DOD 3, and a shopping mall's, are rated at the expected value. Debris breaks the glass, so it
says nothing of how the store was built. *(v1.7)* The schools' windows (elementary, DOD 3; high school,
DOD 3) and a double-wide's (DOD 4) follow the same rule. *(v1.11)* So do the offices' and the hospital's:
low-rise DOD 4, mid-rise DOD 5, high-rise DOD 4 and hospital DOD 4 (decision 17).

### Wind

A house takes one wind sample. These buildings are up to 250 m long and 160 m tall, against a core
radius of 50–300 m, so the wind differs across them. Each block is sampled on a grid no coarser
than 40 m in plan and 12 m in height, and each part uses its nearest sample. A one-story block is
sampled at roof height, which the pressure coefficients refer to (as houses are); so are the box buildings of
two and three stories. *(v1.11)* A framed building has a layer of samples at its roof, for the roof's parts,
and one at the middle of every group of stories no more than 12 m high, for their walls. The internal pressure lag (Spec 02) uses the pressure at the block's center.

### Pressure

Walls use Spec 02's coefficients (+0.8 windward, −0.7 side, −0.5 leeward). Flat roofs use ASCE 7-10's
low-slope components and cladding coefficients (Fig. 30.4-2A), which fall with the area a part
collects load from:

| Roof part (tributary area) | Corner | Edge | Field |
|---|---|---|---|
| Covering (≤ 1 m²) | −2.8 | −1.8 | −1.0 |
| Deck sheet (3 m²) | −1.94 | −1.45 | −0.95 |
| Joist or purlin bay (≥ 9 m²) | −1.1 | −1.1 | −0.9 |

A cell on two outside faces is a corner cell, on one an edge cell, otherwise a field cell.

Smaller exterior parts carry no internal pressure: edge trim −1.4 on a face's end bays and −1.1
between them (Fig. 30.4-1, wall zones 5 and 4); a parapet 1.5 windward, 1.0 leeward (§27.4.5) and
0.7 along the wind; rooftop units 1.9 on their side (§29.5.1); a front canopy 1.2 with the wind on
the front and 0.8 otherwise (engineering estimate).

**Internal pressure** follows Spec 02's dominant-opening rule, per **compartment**: a box building
is one compartment, a strip mall has one per shop, and a framed building one per story. Broken
glass, failed doors, lost deck and fallen walls are the openings. A hole in the roof sees the average
suction over a wide flat roof, −0.4 (Fig. 27.4-1: −0.9 near the windward edge, −0.5, then −0.3 beyond
two heights), not the −0.9 used for a house's.

### Box buildings (strip mall, big-box store, warehouse)

Masonry or tilt-up concrete walls around a steel-joist roof with metal deck, which is also the
diaphragm that holds the tops of the walls. NIST's investigation of the 2011 Joplin tornado found
that these buildings' collapses typically began with roof uplift, at the deck-to-joist or
joist-to-wall connections, which took away the walls' lateral support; the walls then fell by
rotating about their bases. The model follows that sequence:

- **Roof cell.** Net uplift q·(−C_p + C_pi) + p_APC − dead load, against the joist seats. A cell
  lifted off takes its deck and covering with it. Each lost neighbor cell lowers its capacity by
  15% (Spec 03's progressive rule: lost bridging and diaphragm).
- **Bearing.** A roof cell on a bearing wall falls when the wall bay under it falls. All four walls
  of a big box bear; strip malls and warehouses bear on the front and rear, and their end walls don't.
- **Under the rest of the roof** *(v1.3)*. A big box and a warehouse have steel columns at the inner
  corners of their roof cells (a warehouse along its end walls too), which carry the cells no wall
  does. A strip mall has none: its joists span from the front wall to the rear one, so its roof goes a
  whole front-to-back line at a time, when either end or any cell between is lost.
- **Bracing the roof** *(v1.3)*. The columns are pinned at both ends and carry weight only; what keeps
  a roof from swaying over is the walls, through the deck. A flat plate is held against pushing and
  twisting only by **three wall lines or more, not all parallel** (two lines that cross leave it free
  to turn about the crossing). So each connected patch of roof stands while standing walls attached to
  it lie on at least three of the building's wall lines, both ways among them (walls between shops
  count); when they don't, the whole patch comes down, with its units and columns.
- **Openings.** A wall bay whose glass or door is gone carries the wind on the wall left.
- **Wall bay with its roof.** It spans from the slab to the roof diaphragm and carries
  p_top = 8·M/h² (M its bending strength per meter, h its height).
- **Wall bay without its roof** (the cell behind it is gone). A cantilever off its base, held by
  its own weight and what its base connection gives:
  `p_free = (w·t·h/2 + M_base) · 2/h²` (w its weight per m², t its thickness). For a 7.3 m tilt-up
  panel this is 5% of p_top or less; so it falls almost at once, as they do.
- **Side bracing.** A bay without its roof next to a standing cross wall or corner, within one wall
  height of it, keeps 0.45·p_top (a plate held on its base and one side, against a one-way span;
  estimate). Strip malls have a cross wall between shops and so keep walls after their roof goes
  (DI 10: roof 122 mph, walls 140); big boxes have none (DI 12: 134 and 137).
- **Open building.** Once half the roof is gone, standing walls take the free-standing load
  (1.3·q·|cos θ|, Spec 02).

| Part | Strip mall | Big box | Warehouse | Source or note |
|---|---|---|---|---|
| Wall | 200 mm reinforced block, h 4.5 m | 200 mm reinforced block, h 7 m | 180 mm tilt-up, h 8.5 m | DI descriptions |
| w (kPa) | 2.3 | 2.3 | 4.2 | density × thickness |
| Bay length (m) | 6 | 9 | 8 | |
| Wall bending strength M (kN·m/m) | 7.5 | 11 | 21 (end walls 14) | reinforced sections at expected steel strength: #5 bars at 1.2 m, 0.8 m, 0.3 m (0.45 m); tilt-up less 15% for its own sway |
| Base strength M_base (share of M) | 0.4 | 0.4 | 0 | lapped dowels; tilt-up panels are only pinned |
| Front glazing | every front bay | 1 bay in 4 | none | DI descriptions |
| Overhead doors | none | 2, rear | 1 bay in 3, one long side | DI descriptions |
| Roof dead load (Pa) | 350 | 350 | 400 | deck, insulation, membrane, joists (~7–8 psf) |
| HVAC units | 1 per shop | 1 per 500 m² | 1 per 1,500 m² | 400–900 kg each |
| Parapet (m) | 1.0 | 0.8 | 0.6 | DI 12: 2–3 ft |
| Canopy | front walkway, 3 m deep | none | none | DI 10 |

### Old brick buildings *(v1.26)*

The buildings of an old main street, from before 1940: **brick walls of three wythes, without a bar of steel in them, that carry wooden floors and a wooden roof.** The user, 2026-12-30, on the storm over a small town: its downtown
buildings "should not be steel reinforced", should look like old brick ones and come down more easily. They had been the low-rise office of the mixed town's downtown, whose steel frame stands in any wind it meets.

What the surveys found: in Mayfield, Kentucky (EF4, December 10, 2021) shops of one and two stories, with bearing walls of brick, wooden floors and roof joists and large windows along the front, fell into heaps; the surveyors rated
them on DI 9, whose list of constructions names bearing masonry with a wooden roof (Marshall and others, *AMS 30th Conference on Severe Local Storms*, 2022, §3.4). Loads worked out for that town's post office put the start at the roof, lifted off
walls that nothing ties it to, and then at the walls, which had only the roof to hold their tops (Kaushal and others 2024, par.nsf.gov 10532631; the same after Joplin 2011 and Nashville 2020). So they are box buildings, with these differences:

- **Floors and roof span from side wall to side wall,** the short way, their joists' ends in pockets of the brick. The side walls bear; the front and rear walls only stand. So a roof goes a line from side to side at a time, and a side wall that falls
  takes its line of every floor above it along. (Where a building is wider than about 8 m a beam on wooden posts stands under the middle; it goes with its line and isn't drawn.)
- **Nothing ties the roof down** but its weight, the parapet on top of the joists' ends and a few iron anchors.
- **The walls** have no bending strength but what their weight and old lime mortar give. Once the roof is off, a wall stands by its weight: 4 m of it falls in 23 m/s square on it.
- **Side by side** (attached shops, "Buildings of several blocks"): a wall bay that a neighbor's wall stands against isn't loaded by the wind **as long as that wall stands with its own floor or roof on it.** When the neighbor goes, or its roof, the bay is an outside wall
  like any other. So a row is eaten from its open end or from above, and two walls left standing back to back don't hold each other up for good. The calm screen and the waiting (BLDG-11, 32) leave that shelter out, which only makes them look sooner:
  nothing has to be woken when a neighbor falls.
- **Openings:** storefront windows along the ground story of the front, narrower ones above and in every wall that is free. `plain` gives a building ordinary windows on its ground story too: the town hall, and *(v1.29)* old apartments. Such a building shows the street the wall its first door is in, whichever of the four that is, and has its cornice there.
- **Rooftop units** it has none.

| Part | Value | Source or note |
|---|---|---|
| Story height; bay (m) | 4; 4 | shop floors of 12–14 ft; a window to a bay. (Bays of 3.2 m gave half again as many pieces: see Cost) |
| Wall | 300 mm, 5,500 Pa | three wythes, 115 psf (ASCE 7 Table C3-1) |
| Wall bending M (N·m/m) | 4,500 | at half height N·t/2 of the wall and parapet above it, 2,500, and 2,000 for a bond of 0.13 MPa: old lime mortar's tests give 0.05–0.3 *(estimate)* |
| Base strength (share of M) | 0.2 | the bond at its foot, half gone *(estimate)* |
| Parapet | 1 m, the same wall | 2,000 Pa: 1,650 of weight about its foot, the rest mortar |
| Roof structure, net (Pa) | 1,500 | the parapet's weight over half a 9 m span is 1,200; anchors at a joist in five |
| Floors' joists (Pa) | 1,500 | the same, under a story's wall |
| Deck (Pa) | 5,000 | boards, two nails a joist |
| Covering (Pa) | 2,000 | built-up felt, old |
| Roof; its deck and covering; floor (Pa) | 700; 300; 1,000 | joists, boards, plaster |
| Glass (Pa); cornice (Pa) | 1,200; 900 | old plate; pressed metal |

**How well built.** An old brick building is the weak end of what DI 9 covers (it also has steel frames, studs and reinforced block), and the scale gives its lower bound for that. Surveyors thought even the wind of DOD 8 too high for one of Mayfield's
shops: a maple beside it stood, so 100 mph rather than 144. In a generated town three in four are **weak** and one in four, tied back and repointed since, **standard** *(estimate)*; none is strong.

### Metal buildings

Rigid steel frames across the width, 7.5 m apart, with purlins, girts and metal panels, X-bracing
along the length and anchor bolts at each column (DI 21).

- **Panels** (roof and walls) fail at their fasteners under suction and open the building.
- **Overhead doors** fail inward or outward and usually come first. In generated towns they can stand side by side, one bay from a corner of their wall *(v1.23)*: a store's or shed's docks, a fire station's doors.
- **Purlin bays** buckle under net uplift. Each lost panel cell unbraces its purlins (−15%).
- **Column anchorage**: net uplift and shear at a frame's base, from its tributary roof and walls.
- **X-bracing** carries the wind along the ridge, in proportion to the end wall still clad. It stands
  in the second bay from each end; a frame that falls there takes it along.
- **A frame** collapses when its sway load passes its strength. The bays it held then hang from the
  frames beside it, which keep carrying their wind. A frame whose anchorage failed keeps
  half its strength; once the bracing is gone, each fallen neighbor frame takes 40% off it, so
  collapse runs down the building (DOD 7, "progressive collapse of rigid frames").
- Metal buildings are 7.3 m *(v1.5; was 6)* at the eave with a 250 Pa roof, an overhead door in one front bay in four.
- Lost panels unload the frames: a stripped bay still catches half its wind on its girts and the
  sheets left (estimate).

### Stories, floors and gables *(v1.7)*

- **Stories.** A block has one or more equal stories. Each has its own ring of wall bays and its own
  **lid**: the roof over the top one, a floor over each other one, split into the same n_x × n_z cells.
  A wall bay stands on the bay below it and holds up the bay above; its top is braced by its lid's cell.
  Slice A's "roof cell behind the bay" is the lid of a one-story building, so nothing changes for them.
- **What falls with what.** A bay takes along the bays above it and, where it bears, the cell of its lid. A
  wall between units goes with the one below it, or when no floor is left on either side of it.
- **A floor under an open story is a roof.** Once the walls and the lid above a floor cell are gone, it takes
  a roof's net uplift against its own dead load and its joists' nailing. While the story above stands, the
  wind can't get at it. That, and the floor bracing the walls under it, is why these buildings come down from
  the top: nothing in the model says so directly.
- **Weight helps lower walls.** Each story above presses on the wall, which adds N·t/2 to its bending
  strength (N the weight per meter, t the wall's thickness).
- **Gables.** A pitched roof has its ridge along X over the middle of the plan and two cells front to back,
  one per slope. A gable end's triangle belongs to the roof cell behind it (it is the end truss, sheathed)
  and goes with it. Suction by zone, ASCE 7-10 Fig. 30.4-2B and C, at each part's area:

| Pitch | Part | Corner | Edge | Field |
|---|---|---|---|---|
| 7–27° | covering / deck / truss bay | −2.6 / −2.3 / −2.0 | −1.7 / −1.45 / −1.2 | −0.9 / −0.85 / −0.8 |
| 27–45° | covering / deck / truss bay | −1.2 / −1.15 / −1.0 | −1.2 / −1.15 / −1.0 | −1.0 / −0.95 / −0.8 |

- **Inside walls** carry the inner edge of the cells in wood buildings and school wings, as columns do in a
  big box; they are not drawn or hit.

### Buildings of several blocks *(v1.7)*

A school's wings and gym, and a church's nave and steeple, are blocks of one building: each is loaded,
breaks, stops debris and is drawn by itself, and they share an id. **The building gets one rating, the
highest of its blocks'** (each by its own rules below): a survey rates a school once, on its worst part, and
"a large section" of one is a wing. The tally, report, inspector and map count it once, with every
block's losses added up.

*(v1.25)* In a generated town each block knows what stands right against it (within 0.5 m): another block of its building, or on main street the attached shop next door.
Where one stands behind any of a wall bay, up to 0.25 m from it (as far out as anything on a wall starts), the bay has no glass, gutter or brick of its own, and where the neighbor is taller no parapet *(v1.26; up to then one that couldn't blow off)*: a low roof runs up to the taller wall. A parapet stood 5 cm before it, half in front of its upper windows, and splinters caught between the two came out inside one of them.
The wall falls into its own building, whichever way it was loaded. (A framed shop's wall there never falls at all: BLDG-29.) The hand-made towns keep theirs as they were, and their runs.

### Mobile homes (slice B)

A light wood box on a steel undercarriage, on block piers, tied by diagonal straps to ground anchors. It is
a rigid body first. Per unit, with q the velocity pressure at its eave, L its length, D its width, H = 2.6 m
the box's height, φ the wind's angle to its long side's normal:

- **Drag** 1.3·q·H·(L·|cos φ| + D·|sin φ|), **uplift** 0.8·q·L·D (0.9 on the windward half of the roof and
  0.7 on the leeward one). These are ASCE 7's coefficients in NIST's checks; on a
  full-size single-wide in natural wind the measured drag was 6% below that table's and the uplift 16% above
  (NISTIR 5189 §5.3.1). Both
  shrink with the share of walls and roof still on, and the weight with the parts lost.
- **It slides** when the drag beats friction on the piers (μ = 0.4 on what weight is left) plus the straps:
  `F_D > μ·(W − F_L + T·sin 45°) + T·cos 45°`. T is the straps' strength on the windward side: 11.2 kN per
  tie, 4.6 m apart, times the share of them that hold. It ends up 1.2 m downwind on its toppled piers, its
  straps broken.
- **It rolls** about its leeward pier line (1.07 m off center for a single-wide, 3.2 m for a double-wide)
  when the drag's and the uplift's moments beat the weight's and the straps'. Once off its piers it is loose
  on the ground, and rolls about its lower edge, D/2 off center, against a share of its weight alone
  *(v1.8)*: it is moving and has just dropped off its piers, so it holds on with less than all of it (0.8
  by estimate; 0.75 calibrated, on DI 3's DOD 5). A double-wide, on piers so far apart, always slides first.
- **A floor left bare** *(v1.8)* on its piers, its walls and roof gone, has the wind under it too: uplift 1.1·q
  on its windward half and 0.1·q on its leeward one (ASCE 7-10 Fig. 27.4-4, an open flat roof in clear flow).
  It rolls as a floor alone, with nothing left to shed.
- **The share of straps that hold, by class:** weak none (untied, or anchors rusted through), standard a
  few (loose or partial), strong most. After the 2005 Evansville tornado 28% of 66 surveyed homes had no ties
  and only 39% had tight ones (Texas Tech, 2006). NIST found shallow anchors reach about 80% of their
  required *working* load before they pull out (NISTIR 5370), hence 11.2 kN.
- **Rolled, it is one heavy body** (Spec 04) of its real size and what is left of its mass: the wind takes it from there. How it lands decides whether it
  holds together: the energy per kg when it comes down on its side is
  `e = g·Δh + F_D·(D + H)/(2m)`, Δh the rise of its center over its edge, F_D the drag on its side or, if
  that is more, 0.6·q on its plan (a flat plate's 1.2, averaged over a turn *(v1.8)*). Past one strength the **roof and
  walls** break from the floor, past the next the **undercarriage** tears off and past the last the whole unit
  is **wrecked**. Then the body becomes those pieces where it is. In stronger wind it is thrown over again, so
  this is checked every evaluation from 1.2 s after it went (about the time a unit takes to fall over).
- **Still on its feet**, its covering, deck, roof, windows and walls fail as any block's.

| | Single-wide | Double-wide | Source or note |
|---|---|---|---|
| Plan (m) | 18–23 × 4.3 | 18–23 × 8.5 | |
| Weight (Pa of plan) | 950 | 950 | weak × 0.9, strong × 1.26 *(v1.8)*: NIST has 857 (14 ft wide, older homes) to 1,200 (newer): 7.4–9.4 t for a single-wide; Canada's CBD-188: 7–9 t |
| Of which roof / walls (Pa of their area) | 290 / 240 | 290 / 240 | 6 psf / 5 psf; the rest is floor and undercarriage |
| Floor above ground (m) | 0.9, skirted | 0.9, skirted | |
| Roof | flat (bowed 1 in 20) | gable, 3:12 | |
| Porch | none | 1 bay, 2.4 m deep | DI 4 DOD 3 |

### Two-story homes (slice B)

A two-story home is one of Spec 03's houses with a ground story under it. The upper story is the house as it
is: panels, windows, siding, rafter bays, gables. The ground story is a second ring of panels and windows
under it, with the garage door, porch and entry. 10–14 × 8–11 m, 3.0 m from floor to floor, eave at about
5.7 m, the ridge about 8 m up.

- **Load path.** A ground panel that fails takes the panel above it along, and the roof bay that panel carried
  (Spec 03's rule). The upper floor braces the tops of the ground panels as the roof does the upper ones; it
  holds while half of them stand and comes down when they don't, with everything on it. Until then a house that
  loses its upper story still has a lid on its ground one.
- **Wind** is taken at its own mean roof height, about 7 m, so it is faster than a one-story house's.
- **Foundation.** The anchorage carries the wind on both stories' walls (DOD 5).
- **Rating.** DI 2, by Spec 03's rules, with both stories' walls counted together (DOD 7–9); the last standing
  rooms (DOD 8) are on the ground story.
- Contents, driveway, fence and yard come with the house. It stays out of the detail zone, whose member model
  is one-story.
- Its own capacity factors (one per part, on Spec 03's strengths) are calibrated to the same DI 2 speeds.

**Calibration.** Isolated passes at town sites, as for the houses (`scripts/calibrate-houses.ts two-story`),
standard class; the medians below are of 1,500 homes the fit didn't see (`tests/validation/two-story.test.ts`).

| DOD | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Median (mph) | 66 | 79 | 96 | 96 | 117 | 118 | 128 | 162 | 184 | 195 |
| Expected (mph) | 65 | 79 | 96 | 97 | 121 | 122 | 132 | 152 | 170 | 200 |
| Ratio | 1.01 | 1.00 | 1.00 | 0.99 | 0.97 | 0.97 | 0.97 | 1.07 | 1.08 | 0.98 |

Factors on a one-story house's capacities: siding 1.28, roof cover 1.09, windows 1.10, roof bays 1.5, upper walls
1.1, ground walls 0.86 (0.78 of the upper ones'), partitions 0.70, small interior room 0.58, anchorage 1.93, sweep
0.80. The anchorage's is mostly its load, 1.8 times one story's.

**Decisions.**
- The ground walls have a factor of their own: with one factor for both stories, DOD 8 and 9 came 15–17% late.
  They are taller than the upper ones and carry the upper story's racking too.
- The anchorage's load is the lateral load × the walls standing, summed over the stories by their height: 1 for the
  ground story and 2.4/3.0 for the upper one, so 1.8 with everything up.
- Losing more than half of the ground panels drops the floor. The upper walls then fall downwind, the roof with them.
- The floor is 0.3 m deep and 49 kg/m² (10 psf dead load). It comes down in one piece per roof column, inside the
  walls. Debris bounces off it from both sides; what lies on it falls with it, and shifts with the house.
- The floor's rim counts as wall: a hit there does no harm and breaks nothing.
- Interior walls and contents are the ground story's only (a simplification): nothing on the upper floor is
  modeled, though its rooms add half the paper light debris of a house.
- In the roughness field its walls count by their own story's height.

**Cost.** A damage evaluation takes about 1.25 times a one-story house's while damage goes on, and no more
when the calm screen passes it; at 22% of the lots, about 5% on the houses' damage step. One-story houses'
results are bit for bit what they were.

### Apartments (slice B)

Wood framing, two or three stories of 2.75 m, 35–60 × 12–16 m, in units two or three 4.5 m bays wide with a
wall between them, windows front and rear in every bay, a gable roof at 4:12. Floors and roof bear on the
front and rear walls and on inside walls.

### Elementary school (slice B)

One story, three blocks: two classroom wings 60–80 × 18 m in an L and a gym, 28–34 × 22–26 m and 8 m high, in
its corner. **Wings:** 200 mm block with a brick veneer, a wall between classrooms every 7 m or so, windows
along both sides, a steel-joist roof bearing on the long walls and the hall's; the end walls don't bear. Two
double exit doors at the rear. **Gym:** taller, stronger walls, no windows, and joists that span wall to wall.
After the 2013 Moore tornado engineers found walls at one of the two destroyed schools under-reinforced and
roof beams not tied to them, so the walls here have the lighter reinforcement.

### Churches (slice B)

A **nave**, 25–35 × 12–16 m, with 5.5 m brick-faced block walls, a tall window in every side bay and a steep
truss roof (10:12), its gable end to the street; and a **steeple** in front of it: a 3.6 m square tower of
three 3.3 m stages with louvers in the top one, and a spire 8 m high on it (1.5 t). Its walls stand on
buttresses, so with the roof off they hold 0.7 of their strength as cantilevers *(v1.8)*, not a plain wall's
0.4. The spire is held by its anchorage at
the tower's top against the wind on its side; the tower's stages fail as stories do, from the top.

### Wood and masonry strengths (slice B)

Engineering values, Pa of net pressure unless noted; the calibrated ones are in `src/config/blockTypes.ts`.

| Part | Mobile home | Apartments | School wing / gym | Nave / steeple | Source or note |
|---|---|---|---|---|---|
| Trim | 450 | 900 | 900 | 900 | skirting; gutters and edge metal |
| Covering | 1,500 | 2,000 | 2,900 | 2,000 | shingles, older light metal, membrane |
| Deck | 1,700 | 2,900 | 2,400 | 2,900 | staples; 8d nails at 150/300 mm; welds or screws |
| Roof structure, net | 1,000 | 1,700 | 1,700 | 1,000 / 2,400 | straps and staples; hurricane ties; joist seats; timber trusses in wall pockets *(v1.8)*, the tower's anchored |
| Wall bending M (N·m/m) | 900 | 2,600 | 5,000 / 23,000 | 20,000 / 9,000 | studs by their end nails; reinforced block, the gym's for the same pressure at its height; the nave's with a buttress at every bay *(v1.8)* |
| Base strength (share of M) | 0.1 | 0.1 | 0.4 | 0.7 / 0.4 | nailed plate; lapped dowels; buttresses |
| Wall weight (Pa) / thickness (m) | 240 / 0.10 | 550 / 0.15 | 2,300 / 0.20, gym 3,400 / 0.30 | 4,000 / 0.30 | ASCE 7 Table C3-1 |
| Roof dead load / deck and covering (Pa) | 290 / 140 | 600 / 250 | 350 / 200 | 600 / 250, tower 800 / 300 | |
| Floor dead load (Pa) / nailing (Pa) | – | 1,100 / 1,500 | – | tower stages 1,500 / 2,500 | wood floor with gypsum topping; joists' toe-nails |
| Brick veneer | – | – | 1,800; 190 kg/m² | – | corrugated ties |
| Windows | 1,200 | 1,500 | 1,500 | 1,000 / 1,500 | leaded panels; louvers |
| Walls between units or rooms | – | 1,500 | 2,000 | – | held by their ends and the walls across them |
| Exit doors | – | – | 1,700 | – | |

Veneer, trim and spire carry no internal pressure: veneer −1.4 on a face's end bays and −1.1 between them;
a spire 1.3 on its side.

### Framed buildings (slice C) *(v1.11)*

Low-, mid- and high-rise buildings, the hospital, the high school's classroom wings and the mall have an
engineered steel or concrete frame. **The envelope fails and the frame stands.** They use the same bays,
cells, stories and lids as the others, with these differences:

- **The frame carries everything.** Façade panels hang from the floors' edges and the roof rests on beams, so
  losing a panel takes nothing else along, neither the one above it nor the floor. A façade panel is held at its
  head and foot whether the roof is on or not, so its strength is one pressure (Pa), not a bending strength.
- **Floors stay.** They are concrete on steel deck (3.6 kPa, 75 psf); the wind can't lift that.
- **Wind by height.** Each story's walls take the wind at their own height, so a tower's upper stories, up in
  the strongest part of a tornado's wind (Spec 01's z_p), go before its lower ones.
- **A wall against the next building** (both framed, less than 0.3 m apart, as along a main-street row) takes no wind
  and nothing can fall from it, as long as the neighbor's roof is higher than the wall's middle. A frame never goes,
  so it stays that way. The stories that stand above a lower neighbor are open to the wind as any other.
- **One compartment per story.** Slabs seal the stories from each other; the light walls inside don't.
- **Inside walls** (steel studs and gypsum board, or the school's block) divide each story every few bays. They
  feel the wind that gets in: 1.3·q·|cos θ| times the open share of their story: the area of its lost bays, broken
  glass and, under the roof, lost roof deck, over its façade's area, at most 1 (estimate: what blows through grows
  with the holes).
- **The frame is checked as a whole, in both directions.** Its base shear is the sum over the stories of
  `q·|cos θ|·(0.8·c_w + 0.5·c_l + 0.15)·A`: q at the story's height, A the story's side, c_w and c_l the share of
  that story's windward and leeward façade still there (a stripped bay counts for half, as a metal building's
  does) and 0.15 for the bare members. Over the whole side's area it is compared with the frame's sway strength (Pa), at which hinges have formed all through it.
  Past it the frame is **permanently deformed**: the last row of the mid- and high-rise tables. It stays up.
- **Penthouse.** Mid-rises, towers and the hospital have one on the roof, over the elevators: a block of its own
  (light steel frame, louvers and metal panels, a metal deck) standing on its building's roof, over whole roof
  cells. The roof under it is the elevator shaft's concrete, which the wind can't reach. It is one of its
  building's blocks, so it is rated and counted with it: any wall, deck or roof lost is DOD 3 of all three tables.

| | Low-rise | Mid-rise | High-rise | Hospital, main / wings | High school wing | Mall, hall / anchors | Penthouse |
|---|---|---|---|---|---|---|---|
| Story height (m) | 4.0 | 3.8 | 3.9 | 4.2 | 4.0 | 5.2 | 4.5 |
| Bay (m) | 6 | 7.5 | 8 | 7.5 | 7.5 | 9 | as below it |
| Façade | brick on studs, 0.2 m | precast and metal panels, 0.2 m | metal and glass curtain wall, 0.15 m | brick veneer on studs, 0.2 m | block with brick veneer, 0.2 m | stucco or brick on studs, 0.2 m | louvers |
| Façade weight (Pa) | 1,900 | 1,400 | 700 | 700, veneer 1,860 | 1,700, veneer 1,860 | 700, veneer 700 | 200 |
| Glass per bay (m) | 3.6 × 1.6; storefront 4.6 × 2.7 | 6 × 1.8 | 7.6 × 2.7 | 4.5 × 1.5 | 4.8 × 1.5 | hall entrances 6 × 3 | – |
| Parapet (m) | 0.9 | 1.0 | 1.2 | 1.0 | – | 1.0 | – |
| Roof dead load / deck and covering (Pa) | 500 / 250 | 900 / 500 | 1,200 / 700 | 900 / 500, wings 1,900 / 1,400 | 500 / 250 | 450 / 250 | 350 / 200 |

**Strengths** (engineering values, Pa of net pressure). Unlike a store's these grow with the building, because
its design wind does: ASCE 7's velocity pressure at 90 mph in exposure B is 0.64, 0.89 and 1.15 kPa at roof
heights of 12, 45 and 110 m. A façade panel is designed for about 1.35 times that at its building's **roof**
height on every story (the suction on the sides and rear is taken there), and holds about twice its design load.

| Part | Low-rise | Mid-rise | High-rise | Hospital | School wing | Mall | Penthouse | Basis |
|---|---|---|---|---|---|---|---|---|
| Trim | 900 | 1,200 | 1,500 | 900 | 900 | 900 | 900 | coping and edge metal |
| Covering | 2,900 | 4,300 | 5,700 | 3,600 | 2,900 | 2,900 | 2,900 | FM 1-60, 1-90, 1-120, 1-75 |
| Glass | 1,200 | 2,400 | 3,000 | 2,000 | 1,500 | 1,500 | – | median break at 2 × the design pressure; a main street's is big single panes, many of them old plate |
| Deck | 2,400 | 3,600 | 4,800 | 3,600 | 2,400 | 2,400 | 2,400 | welds or screws |
| Roof structure, net | 1,700 | 2,600 | 3,400 | 2,600 | 1,700 | 1,700 | 1,700 | beam and joist seats |
| Parapet | 2,800 | 3,600 | 4,500 | 3,200 | – | 2,800 | – | |
| Rooftop units | 2,700 | 2,700 | 3,600 | 2,700 | 2,700 | 2,700 | – | curb straps |
| Façade panel | 2,400 | 2,600 | 3,200 | 2,600 | 3,000 | 2,400 | 2,000 | clip angles and embeds |
| Veneer | – | – | – | 1,800 | 1,800 | 1,800 | – | corrugated ties |
| Inside walls | 1,200 | 1,200 | 1,200 | 1,200 | 2,000 | 1,200 | – | steel studs in their tracks; block |
| Exit doors | – | – | – | – | 1,700 | – | – | |
| Frame, sway | 3,400 | 4,700 | 6,100 | 4,700 | 3,400 | 3,400 | – | design base shear 0.85·1.3·q × 1.6 load factor × 3, ASCE 7's overstrength of a moment frame from its design strength to a full sway mechanism |

**The high school's gym and auditorium** are box buildings, as the elementary school's gym is: 300 mm
block walls, 9 and 10.5 m high, joists from wall to wall. Their walls fall because their roof goes, and that is DOD 7.

### Degree of damage

Each DI's DOD is the highest of its rows whose rule holds. A rule is the share of a part that is
gone. *Any* means one is enough. *In a section* means in the worst-hit third of the building's
length: the scale words these rows "all or a large section", and a survey rates the worst part of a
100 m building. "Destroyed" is 90% of a section's walls and roof structure, with its cross walls down.

| DI | DOD 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| 10 strip mall | any trim | any covering | any glass | any deck | any parapet | any canopy | roof ≥ 1/2 in a section | walls ≥ 1/2 in a section | destroyed |
| 9 old brick *(v1.26)* | any trim (cornice) | any covering | any glass | – (doors have no strength of their own) | any deck, covering ≥ 1/5 | any parapet | roof ≥ 1/2 | walls ≥ 1/2 | walls and roof ≥ 0.9 |
| 12 big box | any trim | any covering | any deck, any HVAC, covering ≥ 1/5 | roof down ≥ 1/10 in a section (a long span) | roof lifted off ≥ 1/2 in a section | walls ≥ 1/2 in a section | destroyed | | |
| 21 metal building | any trim | any overhead door | any panel | any anchorage | any purlin bay | bracing | any frame | frames ≥ 3/4 | |
| 23 warehouse | any trim | any covering | any overhead door | any deck, any HVAC, covering ≥ 1/5 | non-bearing (end) walls, any bay | bearing (tilt-up) walls ≥ 1/4 in a section | destroyed | | |

| DI (slice B) | DOD 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3 single-wide | any trim (skirting) | any covering | slid | roof lifted ≥ 1/2 | rolled | roof and walls ≥ 0.9 | roof and walls torn off in the roll | undercarriage torn off | wrecked | | | |
| 4 double-wide | any trim | any covering | porch | any window | any deck, covering ≥ 1/5 | roof ≥ 1/4 | slid | roof ≥ 3/4 | roof and walls ≥ 0.9 | rolled | undercarriage torn off | wrecked |
| 5 apartments | any trim | any covering | any deck, covering ≥ 1/5 | roof ≥ 1/2 in a section | top story's walls ≥ 1/2 in a section | top two stories ≥ 0.9 in a section | 3 stories: all walls and roof ≥ 0.9 | | | | | |
| 15 school | any trim | any covering | any window | any exit door | any deck, any HVAC, covering ≥ 1/5 | any veneer | roof ≥ 1/2 in a section | end walls, any bay; walls between rooms ≥ 1/4 in a section | bearing walls ≥ 1/4 in a section | destroyed | | |
| C-3 nave | any trim | any covering | covering ≥ 1/5 | roof ≥ 1/2 | roof ≥ 0.8 and any wall | roof ≥ 0.9 and walls ≥ 1/2 | destroyed | | | | | |
| C-3 steeple | any trim | any covering | any louver | spire | any wall | – | – | | | | | |

A steeple alone never rates a church past DOD 5: rows 6 and 7 are about the roof and walls too. The scale gives
apartments' DOD 7 no wind speed, so the survey keeps the row below's.

| DI (slice C) | DOD 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 17 low-rise | any trim | any covering | any deck, any HVAC, covering ≥ 1/5 | any glass | roof ≥ 1/10 | façade ≥ 1/5 and any inside wall | destroyed, or frame yielded | | | | |
| 18 mid-rise | any trim | any covering | any HVAC; penthouse | any parapet | any glass | any deck, covering ≥ 1/5 | any façade panel | roof ≥ 1/10 | façade ≥ 1/50 and any inside wall | frame yielded | |
| 19 high-rise | any trim | any covering | any HVAC; penthouse | any glass | any parapet | any façade panel | any deck, covering ≥ 1/5 | façade ≥ 1/50 and any inside wall | roof ≥ 1/10 | frame yielded | |
| 20 hospital | any trim | any covering | any HVAC; penthouse | any glass | any deck, covering ≥ 1/5 | any veneer | any façade panel | wings' roof, any | main block's roof, any | top story's façade ≥ 1/50 | façade ≥ 1/2 of a block, or frame yielded |
| 16 school wing | any trim | any covering | any window | any exit door | any deck, any HVAC, covering ≥ 1/5 | any veneer | – | roof ≥ 1/4 in a section | top story's façade ≥ 1/4 in a section | top story's inside walls ≥ 1/2 | destroyed, or frame yielded |
| 16 gym, auditorium | any trim | any covering | – | – | any deck, any HVAC, covering ≥ 1/5 | any veneer | any wall bay | – | – | – | – |
| 11 mall | any trim | any covering | any glass | any deck, any HVAC, covering ≥ 1/5 | any veneer | roof ≥ 1/4 in a section | top story's façade ≥ 1/2 in a section | top story's inside walls ≥ 1/2 in a section | destroyed, or frame yielded | | |

The high-rise table's DOD 4 names glass "at the first and second floors and entries"; broken glass higher up has
no row of its own and is rated by this one. Shares of a façade are small because it is large: 1/50 of a mid-rise's is two
to five bays of 80–250, of a tower's nine to fifteen of 430–760, and at 1/10 those rows came too late in calibration. The mall's
and the school wings' roofs count from a quarter of a section, since a very large roof starts at one corner. The hospital's DOD 8 is about precast roof slabs and its DOD 9 about metal
deck with concrete on it, so its wings have the first kind of roof and its main block the second.

**Trim** is the metal edge flashing, coping and signs along each face: the first visible damage.

### Destroyed *(v1.15)*

The live tally (INST-09) and the storm report (REP-26) count a building as **destroyed** by one rule, on its own
table: a mark on the rows of each DI from the first that means a total loss. The test is FEMA's, from its
*Preliminary Damage Assessment Guide* (July 2025), chapter 4 (pp. 40–44) and Tables 29 and 30:

- **A home or apartment building:** "complete failure of two or more major structural components (e.g., collapse of
  foundation, walls, or roof)". One of them failing, wholly or partly, is only *major* damage: a roof gone with the walls
  standing, or a house shifted off its foundation.
- **A manufactured home:** its frame bent or twisted, or most of the framing of its roof or walls gone, exposing the
  interior. One moved off its piers with other damage is *major*.

FEMA's guide covers homes. For the other kinds the first test is used too (an extension). Read on the rules above, it is met by the first row
from which every row means that the roof and at least half of the exterior walls are gone over at least a large
section (a third of the length), or that the frame is bent for good.

| DI | Destroyed from | Because, and why not the row before |
|---|---|---|
| 1 small barn *(v1.27)* | **DOD 7**, the entire structure overturned or moved | DOD 5 is the roof, DOD 6 the walls, either alone |
| 2 house | **DOD 7**, exterior walls collapsed | half of the walls and the roof on them; DOD 6 is the roof, DOD 5 the foundation, alone |
| 3 single-wide | **DOD 4**, roof gone | most of the roof's framing; DOD 3 slid off its piers. DOD 5, rolled over "essentially intact", isn't in FEMA's list: it counts because the scale ranks it above a home that already does (a judgment) |
| 4 double-wide | **DOD 8**, entire roof structure gone | DOD 6 is a quarter of the roof here, and DOD 7 a slide off the piers |
| 5 apartments | **DOD 6**, top two stories | DOD 5 is the top story's walls only |
| 9 old brick *(v1.26)* | **DOD 8**, exterior walls collapsed | DOD 7 is the roof |
| 10 strip mall | **DOD 8**, exterior walls collapsed | DOD 7 is the roof |
| 11 mall | **DOD 9**, a large section | DOD 7 and 8 are the top story's walls only |
| 12 big box | **DOD 6**, exterior walls collapsed | DOD 5 is the roof |
| 15 elementary school | **DOD 10**, a large section | DOD 9 is a quarter of the bearing walls, or the gym alone (decision 15) |
| 16 high school | **DOD 11**, a large section | DOD 9 and 10 are the top floor's walls |
| 17 low-rise | **DOD 7**, a large section | DOD 6 is a fifth of the façade |
| 18 mid-rise, 19 high-rise | **DOD 10**, frame deformed | the rows before are façade and roof, with the frame sound |
| 20 hospital | **DOD 11**, envelope | half of a block's façade, or the frame; DOD 10 is some top-story walls |
| 21 metal building | **DOD 8**, total destruction | DOD 7 is a single frame |
| 23 warehouse | **DOD 7**, a large section | DOD 6 is a quarter of the bearing walls |
| C-3 church | **DOD 6**, roof gone, many walls collapsed | DOD 5 is the roof and any wall |
| C-5 silo or grain bin *(v1.27)* | **DOD 2**, a silo's empty part down, a bolted bin gone or its roof off | DOD 1 is a cap or a dent; a bin that wasn't bolted down and rolled off counts too, though the scale has it in row 1 (Spec 25) |

The rows after the first are marked too, so a building once destroyed stays so. Poles (DI 24) are not buildings and have no mark.

### Calibration

As houses' (Spec 03 v2.5): each DOD's median 10 m open-terrain peak at first reaching it is matched
to the DI's expected value, in isolated passes at the type's own sites in the mixed town (Spec 05)
on its intact roughness field. Unlike houses there is no second stage in full town runs: a town has
only a few buildings of each type, too few for a median. Class factors come from the lower and upper
bounds the same way.

Engineering values (estimates from design strengths; `src/config/blockTypes.ts`) are the starting
point, and each calibration reports every part's **calibrated ÷ engineering** ratio. A ratio outside
0.5–2 means the load model, not the capacity, is wrong, and is fixed there. (It was, twice, in slice
A: the roof's dead load and the suction at a roof opening were a house's.)

Two kinds of part keep their engineering strength:
- **Glass**, which debris breaks more than pressure does: matching its row by pressure alone would make
  it unrealistically weak. Its row is checked in full town passes, once debris reaches these buildings.
  So a strip mall's DOD 3 (any glass) comes about 16% above its expected wind in isolated passes, which
  have no debris; it stays inside its bounds. (It read closer in v1.2 only because roofs set too weak
  took the storefronts down early.)
- **Big-box and tilt-up bearing walls**, which fall because the roof has gone: their row is set by the
  roof. A big box's roof is set for its rows 4–7 together: at its own row alone, the last one would fall
  below its lower bound.

A metal building's frame is set for DOD 7 and 8 together *(v1.5)*: at DOD 7 alone, losing three quarters
of 8–14 frames came 8–11% above DOD 8's expected wind.

Slice A's result (2026-12-21, v1.3; metal building v1.5), median / expected mph by DOD (240 passes; metal
buildings 900, since few reach their last rows):

| DI | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| 10 strip mall | 65/65 | 82/80 | 102/88 | 102/101 | 102/103 | 102/103 | 120/122 | 136/140 | 167/171 |
| 12 big box *(v1.11: 145–165 m long)* | 67/68 | 82/81 | 102/103 | 130/122 | 137/134 | 137/137 | 154/173 | | |
| 21 metal building | 68/67 | 88/89 | 95/95 | 116/117 | 116/118 | 132/138 | 134/143 | 161/155 | |
| 23 warehouse | 67/68 | 82/83 | 89/88 | 102/103 | 109/114 | 126/124 | 147/158 | | |

Slice B's result (2026-12-22, v1.8; 240 passes, whole buildings), median / expected mph by DOD:

| DI | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3 single-wide *(v1.22)* | 61/61 | 75/74 | 85/87 | 97/89 | 97/98 | 107/105 | 107/109 | 114/118 | 125/127 | | | |
| 4 double-wide *(v1.22)* | 62/61 | 80/76 | 81/78 | 81/83 | 81/88 | 96/93 | 96/94 | 97/97 | 110/113 | 110/114 | 123/127 | 134/134 |
| 5 apartments | 77/76 | 100/99 | 115/124 | 143/138 | 145/158 | 183/180 | after 6 | | | | | |
| 15 school | 65/65 | 78/79 | 98/87 | 98/99 | 98/101 | 107/108 | 127/125 | 134/139 | 149/153 | 180/176 | | |
| C-3 church | 56/56 | 72/71 | 83/90 | 111/115 | 144/140 | 157/168 | 207/196 | | | | | |

How slice B's parts are set, beyond their own rows:

- **Mobile homes.** Most roll before their walls or roof go, so a single-wide's deck, roof and walls keep their
  engineering strengths; straps, trip share and landing energies set DOD 3 to 9.
- **School.** Windows keep their engineering strength, as a strip mall's: DOD 3 comes 13% above its expected wind
  in passes without debris, inside its bounds. The gym rates by rows of its own: its walls make at most DOD 9,
  never "destroyed", which is about the school's length. Its walls fall because its roof has gone, as a big
  box's do, so its roof is set at row 9.
- **Church.** DOD 3 is the steeple's louvers and the nave's deck, DOD 4 the spire.
- **Apartments' DOD 7** has no wind of its own in the scale; it is only checked to come after DOD 6. Too few
  passes reach it for a median: 10–14 of 240, which gives anything from 198 mph to "not reached" by the
  seed. (v1.8 gave 198, one seed's figure *(v1.9)*.)
- **Ratios** of calibrated to engineering strength lie in 0.5–2 for every part. The highest, at or near 2, are
  the decks of the double-wide, apartments and nave, a double-wide's windows, the steeple's louvers, the
  apartments' walls and the school's end walls: the scale expects these to last longer than a code-minimum
  estimate says. The lowest, 0.5, is the nave's covering.

A big box is destroyed 11% below the scale's expected wind (just inside its bounds): nothing holds its
walls once the roof is off, nor its roof once two sides are down, so the last row follows the roof's
closely. A strip mall's calibrated roof is now 0.85 of its engineering strength; it had needed 0.5 while
cells of the same joists could fail apart.

Slice C's result (2026-12-22, v1.11; 240 passes, whole buildings), median / expected mph by DOD:

| DI | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 17 low-rise | 68/68 | 79/80 | 96/101 | 110/101 | 140/133 | 151/143 | 188/188 | | | | |
| 18 mid-rise | 71/70 | 85/83 | 90/92 | 100/99 | 112/101 | 116/119 | 128/129 | 132/136 | 154/145 | 204/210 | |
| 19 high-rise | 74/70 | 90/86 | 95/93 | 106/101 | 106/104 | 125/129 | 135/143 | 148/145 | 160/159 | 222/228 | |
| 20 hospital | 71/72 | 84/86 | 94/92 | 107/95 | 114/114 | 121/118 | 136/131 | 139/142 | 139/146 | 152/148 | 202/210 |
| 16 high school | 67/68 | 79/79 | 95/87 | 95/101 | 95/101 | 111/108 | 111/114 | 126/125 | 138/139 | 159/158 | 184/192 |
| 11 mall | 70/71 | 84/85 | 94/92 | 94/108 | 109/111 | 125/128 | 153/144 | 158/160 | 201/204 | | |

The passes run at the buildings' own sites, so they are of downtown's final layout (Spec 05 decision 11). It changed the wind
at the low-rises enough to bring their DOD 6 14% late; their walls went from 0.65 to 0.53 of their engineering strength.
With seven blocks instead of three the mall's first frame went 12% early; its frames went from 0.95 to 1.28.

How slice C's parts are set, beyond their own rows:

- **Glass** keeps its engineering strength, as a store's, so its rows come 5–14% late in passes without debris; they are held
  to their bounds only. With debris it breaks sooner. Of the panes lost in full passes over the town, debris broke
  (first breaks mostly at 43–88 mph; downtown's first layout):

  | Pass | Low-rise | Mid-rise | High-rise | Hospital |
  |---|---|---|---|---|
  | EF2 through downtown | 76% | 100% | 100% | 100% |
  | EF3 through downtown | 58% | 92% | 98% | 100% |
  | EF4 through downtown | 25% | 44% | 34% | 72% |

  In an EF4 the wind itself breaks most of what debris has not reached.
- **The mall's DOD 4** (any deck or rooftop unit) comes 12% early, inside its bounds: on a roof of 6,000 m² the first corner to
  lift takes its deck along, whatever the deck's own strength.
- **Rooftop units** are set at the row they first make, or by the roof where that goes first.
- **Ratios** of calibrated to engineering strength lie in 0.5–2 for every part. At 2: decks (low-rise, high-rise, high school, mall),
  rooftop units (mid-rise, high school, mall), the school's exit doors and the penthouse's walls and roof; several of these are saturated: the
  roof goes first, so a stronger deck changes nothing. At 0.5: a tower's parapets and the high school wings' roof and walls,
  which the scale expects to go sooner than an engineered frame school's would.

Old brick buildings *(2026-12-30, v1.26; 240 passes where the mixed town's main street stands)*, median / expected mph by DOD: 65/65, 78/78, 94/89, 96/100, 96/100, 106/103, 126/124, 145/144, 162/157. Its parts:

- **The roof** comes to 0.56 of its engineering strength and the walls to 1.38. Below the estimate for the roof agrees with the survey of Mayfield's shops, where hardly an anchor held; the walls' bond must have been better than old lime mortar's tests.
- **The boards** keep their engineering strength: they go with their joists, so no row of the table sets them.
- **Weak** ones, three in four on a main street, reach each row at the scale's lower bound: walls down at 123 mph, a heap at 148.

### Debris

A failed part releases its whole mass (Spec 04). **What comes off keeps the size it had** *(v1.6)*:

- **A roof cell** whose structure goes with its deck still on comes off as two **roof sections**, each half
  the cell: joists, deck and covering in one piece. Without its deck, its joists go as the three drawn
  standing there, each standing for a few. *(v1.26)* An old brick building's comes off as one section, its joists running from side wall to side wall.
- **Deck** torn off standing joists, and a **metal building's roof and wall panels**, come off as sheets
  still lapped together, two to a cell or bay, with the covering if it was on.
- **A wall bay** falls as one slab about its base (tilt-up panel, reinforced block wall), inward when it was
  pushed in; a **parapet** as one length the same way. *(v1.26)* Old brick has no steel to hold it together: a wall bay sheds a third of itself as loose brick, in three chunks that each stand for many, and the parapet falls to bits, in four.
- **A wall between units or classrooms** falls in lengths: about its height for block, about 2.5 heights for
  wood framing *(v1.9)*. **A floor** drops a bay at a time, whole *(v1.9)*.
- **A steel frame** comes down as its two columns and four lengths of rafter.
- An overhead door, a rooftop unit and a bay of covered walkway are one body each.
- Loose small stuff is a few pieces that each stand for many: insulation boards with their membrane (four
  to a cell), glass, edge metal.

Single bodies of 40 kg or more are rigid (Spec 04 v2.0).
Masses come from the type's dead loads, so a building's parts add up to them; `BLOCK_MASS` splits
deck from covering and purlins from frames.

Debris hits these buildings by Spec 10's rules on each block's solid (walls under a flat roof), with
the surface found from the bay or cell; parapets and the walls between shops are thin walls of their
own. Nothing passes through.

- **Glass** breaks by momentum, at Spec 10's fragilities × `strongGlazing` (1.4: shop glass is thicker).
- **Walls, doors and glass** take the hit's push over the bay, added to the wind for one evaluation.
- **Light rods and compact pieces** stick in thin steel (doors, metal walls); block and concrete turn
  everything away.
- **A flat roof is a floor**: debris lands, slides and rests on it as on a slab, and falls when the
  cell under it goes.
- **Nothing hangs where a part was** *(v1.3)*. A heavy body at rest on or against a building (a torn-off
  rooftop unit lying on the roof, a wall section leaning on another) is kept in the debris field once
  the heavy world lets it go (Spec 04). It is remembered under every part it touches, and goes back to
  the heavy world, to fall or to stay on what is left, when one of them fails, including one that
  failed while it was on its way back.

Slice B's types *(v1.7)*:

- **A pitched roof** sheds what lands on it; a floor open to the sky, a tower's stage and a mobile home's
  floor carry it, as a flat roof does.
- **Floors** come off as sections like a roof's, two to a cell; veneer as a few pieces that each stand for
  many bricks; a spire is one body, and so are a porch and a rolled mobile home.
- **A rolled unit that breaks up** becomes its roof sections, wall lengths and floor (with the undercarriage,
  until that tears off), each where it was on the body and moving as it was. Its mass stays the same. What lay on the
  body or against it falls, asleep or laid to rest for good *(v1.16, BL-096)*.
- **Light rods and compact pieces** stick in wood walls and roofs, by Spec 10's house-wall rule.
- **A unit that slides** carries what lies on it and pushes what is in its way, in one step (a house that
  shifts slides over 1.5 s, Spec 04 v3.9). A pile on it stays a pile, and what leaned on that pile from outside falls *(v1.16)*. One that rolls leaves nothing standing: what lay on it or against it falls at once *(v1.8)*.
- **The same beside a house in detail** *(v1.17, BL-111)*. The loose pieces of the detail zone (Spec 09), heavy or light, moving, asleep or at
  rest as rubble, go the unit's way by its whole slide when they
  - lie on the unit, inside it or against it, or on a piece over it that goes along (a pile stays a pile);
  - stand where its walls pass over them or come to stand;
  - are run into by a piece that is pushed ahead.

  They are awake where they end up, with the speed they had, and fall if nothing is under them. One pushed into something else that stands (another building, a
  slab) is lifted until it is clear: onto the slab, or over the top. A hinged tree stays: its root plate holds it. With no piece to take, a slide only moves
  the unit's walls, and the run goes on exactly as it would have.
- **The sim is ahead of the detail engine** *(v1.17)*, by up to 0.25 s (Spec 09), and moves the unit at once. Until the engine's poses from after the slide
  arrive, the members that lie on the unit (up to 0.3 m over its top; what is higher is flying), in it, against it or where it now stands are shown going
  along, each by its own box, and stay with it until then; after that the engine's poses count. Those of a house whose pieces are frozen stay where the slide
  took them. *Simplification:* chains and lifts wait for the engine, and a fallen tree in the unit's way is shown where it lay until then.
- **Floors have edges** *(v1.8)*: where the wall or the floor beside one is gone, a long piece can catch on its
  edge as on a slab's.
- **Façade** *(v1.11)*. A brick or block bay falls as one slab, as other walls do. A curtain wall's comes off
  as two panels a story high, half a bay wide each. Inside walls of studs and gypsum fall in lengths of about 2.5
  heights, as wood ones do. Pieces that come off high up fall past the stories below, or land on a lower roof or an open floor.
- **A wall fits where it falls** *(v1.11)*. A bay pulled out (and a door or parapet) leaves from just outside the building at
  its full size, past the stories below. One pushed in, and an inside wall, is the size of the room between its floor, the
  slab or roof above and the walls beside it. Made as large as its bay and in the wall's own plane, it stuck between what
  still stood around it and stayed up.
- **A frame that yields** releases nothing.
- **After a bounce a long piece's middle stays on its side** *(v1.8)* of the building's other surfaces: a low
  roof is close enough to the floor, and a tower's walls to each other, for the rebound off one to reach
  through the next.
- **A heavy body lying over a roof** goes back to the heavy world when that roof fails, also when other debris
  lies between them *(v1.8)*.

### Roughness

Each block is an obstacle in Spec 17's grid, at its standing height (as a house's). *(v1.11)* One longer than
Spec 17's 20 m cell is shared out over the cells under it, so that a 250 m mall doesn't stand on one of them.
A framed building keeps its floors and frame, so its height stays; what it loses is the part of its side that its
façade gave, down to 0.13 of it for the bare frame and slabs' edges (0.3 m of slab in 3.9 m, and 0.45 m of column in 7.5 m). A penthouse adds nothing. Displacement height: Spec 17 v1.8.

### Drawing and color

Bays and cells are drawn as instances, shown or hidden by state, as houses are (Spec 06). DOD
numbers differ between DIs (DOD 5 is a shifted house, but only a fallen parapet on a strip mall), so
damage color, the histogram and the map use the **DI 2-equivalent DOD**: the house DOD whose expected
wind is nearest the building's own DOD's. The same color means about the same wind everywhere.

## Cost

Budget *(v1.18)*: in an EF4 pass over the mixed town every thread stays within its budget of Spec 18 (BLDG-15), and what a step costs
follows what the storm reaches, not the size of the town (Phase 14's size target, Spec 08). Up to v1.17 it was a ratio: at most 10% over the same pass over the
houses-only town. What keeps the cost down:

- A building replaces the houses on its plot: a big box takes the place of about 20.
- State is flat typed arrays, one byte and one capacity per part, not an object per part.
- **Calm screen** (as Spec 03 v2.12): each part class's largest load against its weakest intact part;
  a building that passes is skipped. Exact.
- Only cells whose sample is above the screen are checked, so one corner of a big building in the
  core doesn't cost the whole of it.
- The houses-only town takes no new code path in the physics loop.
- *(v1.7)* Slice B: a mobile home adds one force balance per evaluation it is awake for, an apartment building
  only more bays and cells of the same kind. The town gains about 150 buildings and loses about 260 houses. The
  first apartment complexes are measured before the rest go in (Spec 05, decision 9).
- *(v1.9)* Measured with all ten apartment blocks in: the violent EF4 near the middle of its track costs 4.9%
  more than over the houses-only town. Right under the core, against the houses each zone replaced: the park
  +6%, the school +2%, apartments +13 to +14% (+19 to +25% before decision 16), all of it in the rigid-body
  engine.
- *(v1.11)* Slice C. A 38-story tower has about 700 façade bays and 900 floor cells, 40 times a strip mall's
  bays, and a town has few of them; what is spent on each must not grow with the parts that can't fail or
  aren't near:
  - floors never fail, so they are left out of every damage loop, are one collider and one drawn slab per
    story, and debris looks only at the stories its step passes;
  - the frame's sum is taken only when the strongest wind on the building could reach its yield with everything still on it;
  - rigid bodies above 10 m meet only typed buildings tall enough, not the houses under them: one tower must not
    make every flying piece in town look for houses;
- *(v1.11)* Measured with everything built (the EF4 through downtown, 8 s around the core, minimum of 2–3 runs, nothing else
  running): 7.66 ms/step against 7.31 for the houses-only town (+4.8%) and 7.44 for the town before slice C (+3.0%). The
  first version kept bodies awake while the wind held them on a wall and cost 13% more than the houses-only town; they sleep
  now, and only their retiring waits (Spec 04 v3.10). (On downtown's first layout. On the final one, Spec 05 decision 11,
  one run of each: 8.95 against 9.19 for the houses-only town, so no slower within the noise.)
- The roof's bracing is checked only in an evaluation that lost a wall or a roof cell (one pass over
  the cells); what bodies touch, once per body let go near one of these buildings *(v1.3)*.
- *(v1.17)* Pieces of the detail zone at a unit that slides: nothing in a step without a slide. A unit slides once, and that step looks once at what is
  within reach of it, by exact shapes: 0.7 ms with 53 loose pieces round the unit, 2.1 ms with 275 and 3.2 ms with 330, about as much as one more ordinary step
  of the same group (0.4, 2.0 and 2.5 ms). The sim's side takes 0.6 to 1.1 ms once, and then one comparison per pose that comes in until the engine has caught up,
  0.25 s at most (one group alone, on a quiet machine, 2026-12-24).
- *(v1.12)* **Over its budget.** BLDG-15's own test runs Spec 18's EF4 pass (t = 15 to 35 s) over both towns: 8.33 ms a step
  against 5.84, 1.43 times, where the limit is 1.10. The earlier figures were from shorter windows, before poles and vehicles.
  Of the 2.49 ms extra, 1.81 (73%) is the heavy-debris engine, whose cost is mostly Rapier's own contacts; the rest is spread
  thinly over the sim's step. Bringing it down needs fewer awake bodies or cheaper contacts, which is Phase 14's work
  (BL-051, BL-089). The limit stands and the test fails until then: deferred to Phase 14 by the user, 2026-12-23 *(v1.14)*. *(v1.13)* 1.44 times after Phase 13's four fixes
  (8.41 against 5.83).
- *(v1.18)* **The ratio is replaced** (the user, 2026-12-24). It rose whenever the houses-only town got faster, and said nothing about how fast either town is. At the change it stood at 1.45.
  Against the budgets of 4 ms a step: the sim's worker 7.06, the heavy-debris engine 5.22 (Spec 18's `mixed-ef4`, quiet M5). So BLDG-15 failed until Phase 14's slices C and D brought both down: 3.86 and 3.80 (2026-12-24), and it passes.
- *(v1.26)* **Old brick buildings** cost what they leave: a low-rise gives off façade, an old brick building all it has, and every slab in the heap touches several others. With bays of 3.2 m the busiest main street took the heavy engine from 4.08 to 4.99 ms a step. So the bays are 4 m, a cell of roof is one piece
  instead of two, and a parapet falls to bits: the heavy pieces' contacts over that street fell by 22% (4,756 to 3,688). That leaves about a tenth more than the low-rises that stood there: Spec 24, Cost.

## Interface

```ts
// src/config/damageIndicators.ts
interface DodRow { dod: number; lower: number; expected: number; upper: number; text: string }  // mph
const DAMAGE_INDICATORS: Record<DiId, { name: string; code: string; rows: readonly DodRow[] }>;

// src/core/blocks/ (not src/core/structure, which is Spec 09's member-level model)
function createBlockBuilding(spec: BlockSpec, base?: Capacities): BlockBuilding;
function updateBlockBuilding(b: BlockBuilding, winds: Float64Array /* x, y, z per sample */, deficitOut: number,
                             dt: number, time: number, onFail?: (rec: BlockFailure) => void): boolean;
function blockDod(b: BlockBuilding): number;
function equivalentHouseDod(di: DiId, dod: number): number;
```

## Parameters

`src/config/blockTypes.ts`: every type's dimensions, capacities, masses and coefficients, each with
its unit and source.

## Acceptance criteria

- **BLDG-01**: Layout: the same seed gives the same building; bays and cells tile each block's faces
  and plan exactly; doors, glazing, parapets, canopies, cross walls and HVAC units follow the type's
  table. An entry door *(v1.24)* lies in the wall between the windows, as near to where it is asked for as there is room, and changes nothing else.
- **BLDG-02**: Loads: wall and roof coefficients match the tables for every face, wind direction and
  roof zone; a part's load uses its nearest sample, no farther than 40 m in plan and 12 m in height.
- **BLDG-03**: Internal pressure is per compartment: a broken storefront pressurizes its own shop and
  not the next one; a big box is one compartment.
- **BLDG-04**: Failures are permanent, the DOD never decreases, and the same seed and winds give the
  same history.
- **BLDG-05**: Dependencies: no covering, deck or HVAC unit stays on a lost roof cell; a roof cell on
  a fallen wall bay comes down; no glass, door or parapet stays on a fallen wall bay.
- **BLDG-06**: Walls depend on the roof: a wall bay's capacity is p_top while its roof cell stands,
  0.45·p_top without it beside a standing cross wall or corner, and p_free otherwise; in a wind ramp at
  least 90% of a big box's walls fall after the roof cell behind them has gone, and with its roof held
  in place the same building keeps its walls to at least 1.2 times that wind (measured: 1.28).
- **BLDG-07**: A breach helps the roof go: with a windward storefront or overhead door already open,
  the first roof cell fails at a lower wind than without.
- **BLDG-08**: Each DI's DOD equals its rule table, for every part state tested, and the damage
  tables match this spec's.
- **BLDG-09** *(validation)*: In isolated passes at the type's mixed-town sites, standard buildings
  reach each DOD at a median 10 m open-terrain peak within ±10% of the DI's expected value, and
  always inside its lower–upper bounds. (Big box DOD 7, mall DOD 4 and every row of broken glass: inside the bounds only; apartments DOD 7, which the scale gives no
  wind: after DOD 6; see Calibration.) Farm buildings, which that town doesn't have, are held to FARM-08 (Spec 25).
- **BLDG-10**: Weak buildings reach every structural DOD at a lower median wind than standard ones,
  and strong ones at a higher; the survey speed is the DOD's lower bound, expected value or upper
  bound by class, except that a strong store's broken glass gets the expected value *(v1.4)*.
- **BLDG-11**: The calm screen changes nothing: with and without it, the same failures at the same
  times.
- **BLDG-12**: Zero pass-through: no debris crosses a standing wall, roof, floor or slab of these buildings.
  *(v1.11)* The center of a rigid body never ends a step on the far side of one from where it began it: among
  several bodies pressed together on a floor the contact solver can push one through, so it is set back on the
  surface and its speed into it taken out (as a tree's stem is, TREE-08). *(v1.26)* A row of old shops that comes down wall to wall is watched the same way, from three sides. (A parapet that stands against another block's is hit within its own building's outline, as it is drawn, and the outline says which side of it a piece is on; elsewhere its plate is centered on the outline, which would reach 15 cm into the neighbor. With the middle of the plate as the divide, scraps 15 cm inside went out over the party wall: 10 in 13 EF4 passes.)
- **BLDG-13**: The debris released by a failure has the failed part's mass, and the town's mass
  ledger (DEB-16) balances with these buildings in it.
- **BLDG-14**: The houses-only town is untouched: both benchmark scenes keep their fingerprints. (A fix to a rule both towns
  share changes them, as Spec 04 v3.10's does; that it alone does is checked by putting the old rule back.)
- **BLDG-15** *(validation; v1.18)*: In Spec 18's EF4 pass over the mixed town, each of the app's threads that takes part (the sim's worker, the heavy-debris
  engine) stays within its budget per physics step (with the 10% Spec 18 v1.18 allows for the spread between runs).
- **BLDG-16**: Metal buildings: a frame's load falls as its cladding goes; with the bracing gone, a
  fallen frame weakens its neighbors, and the collapse runs along the building.
- **BLDG-17**: Mobile homes: a unit slides exactly when drag beats friction and straps, and rolls
  exactly when the overturning moment beats weight and straps; an untied one goes at a lower wind; a
  rolled unit becomes one heavy body with its mass.
- **BLDG-25** *(v1.7)*: A building of several blocks has one rating, the highest of its blocks', and is counted
  once in the tally, the report and the inspector, with all its blocks' losses.
- **BLDG-26** *(v1.7)*: A rolled unit that breaks up is replaced by its pieces where it lies, with its mass; a
  unit that slides leaves no debris inside its walls that was outside, and none hanging where it stood; when
  several slide in the same step, each carries what is its own, once. *(v1.13)* A unit that has rolled leaves nothing
  solid where it stood, also while something sleeps beside that place. *(v1.16)* What rests on a unit falls when it loses the part under
  it, for every way it goes: its roof, a wall, rolling, or the rolled body losing its shell, its undercarriage or the rest; asleep in the
  heavy world, laid to rest for good, or on its way from one to the other; and with a pile, the whole pile.
- **BLDG-31** *(v1.17)*: Beside a house in detail, a unit that slides ends no step with a loose piece in it that was outside, heavy, light or at rest as rubble,
  whether the piece stood against it, 0.6 m or 1.1 m ahead of it, or behind another piece it pushes; none ends more than 2 cm in a
  wall, roof or slab, of the unit or of what stands beyond it. What lay on its roof or its floor, a pile too, is where it was on the unit. A sleeping
  piece wakes, and falls if nothing is under it. What is clear of the unit's way stays, and so does a hinged tree; a slide
  that reaches no piece leaves the run as it was, to the last bit. In the sim, which sees the slide first, no
  member is shown inside the unit or crossing its walls or roof while the engine is behind.
- **BLDG-18**: Framed buildings: the envelope of a story fails by the wind at its height; the frame's
  base shear is the sum over its stories; the frame deforms only past its yield. *(v1.11)* A lost façade bay
  takes no other bay, floor or roof with it, floors never go, and an inside wall's load grows with the open share
  of its story.
- **BLDG-27** *(v1.11)*: A penthouse stands on its building's roof over whole cells, which nothing can take from
  under it; nothing of it reaches below that roof, and losing any of its walls or roof rates the building DOD 3.
- **BLDG-19**: Apartments fail from the top story down; no story's walls stand on a fallen story.
- **BLDG-21**: Two-story homes: rated on DI 2; no upper-story wall stands on a fallen lower one; the
  foundation's load is the sum over both stories; and in isolated passes each DOD's median is within
  BLDG-09's tolerance of the DI 2 speeds *(the last part: validation)*.
- **BLDG-20**: The equivalent house DOD is the DI 2 row with the nearest expected wind, never
  decreases as a building's own DOD's wind rises, and is what the colors and histogram use.

- **BLDG-32** *(v1.19)*: Typed buildings wait for their wind as houses do (Spec 03, Waiting), with the same parts failing at the same steps as when each is looked at
  at every step. A mobile home that rolled is looked at at every step until it has come to rest.
- **BLDG-33** *(v1.25)*: *(v1.26: a low roof beside a taller block has no parapet there; it runs up to the taller wall.)* In 20 small towns nothing that comes off a church's, a school's or an attached shop's wall starts inside the block it stands against: no gutter, glass, brick, parapet or length of wall. Without the rule much does. Nothing is counted lost that a wall never had.

- **BLDG-34** *(v1.26)*: An old brick building fails as they do: its roof goes a line from side wall to side wall at a time; with the roof on, its walls stand in a wind that throws them down once it is off (100 mph, from all sides: none falls with it, over nine in ten without); no part of it is a frame; and in
  the wind of an EF4's core, where a framed building of the same size stands, nothing is left of it but a heap: in a steady 190 mph at the building at least nine in ten weak ones are destroyed, in 75 mph none. (That is harder on it than a storm of the same
  speed, whose figure is a gust 10 m up over open ground: in a steady 90 mph 3 of 60 weak ones and 3 of 60 standard ones are destroyed, in 100 mph 17 and 8.)
- **BLDG-35** *(v1.26)*: Of two attached old brick buildings, a wall between them is not loaded while the other's stands with its roof or floor on, and is from the next look after that is gone; both roofs gone, neither holds the other. With the calm
  screen and without it the same parts fail at the same steps.
- **BLDG-30** *(v1.15)*: Each building DI's table marks its rows "destroyed" from the DOD in this spec's table to the last, and
  no row before; a building counts as destroyed exactly when its own DOD's row is marked, whatever house DOD its wind equals.

- **BLDG-22** *(v1.3)*: No roof stands on nothing: after every evaluation, in ramps from every side and
  for every box type, each connected patch of roof has standing walls on at least three wall lines,
  both ways among them; a strip mall's roof stands or falls in whole front-to-back lines; and a patch
  that loses its bracing falls (it isn't counted as lifted off) with its rooftop units.
- **BLDG-23** *(v1.3)*: Nothing hangs where a part was: a heavy body the debris field holds on a roof, or
  leaning on a wall, comes down when that part fails, also when it failed while the body was being
  handed back; the mass ledger still balances; and after an EF3–EF4 pass no rooftop unit is left in the
  air.
- **BLDG-28** *(v1.11)*: Nothing stays up where nothing holds it: of every type, wall bays and inside
  walls that fail in still air, pushed in or pulled out, come down, to the ground or onto a floor, none left upright where it
  stood; and a body the wind
  presses against a wall off the ground isn't retired there, and falls when the wind drops.
- **BLDG-29** *(v1.11)*: A framed building's wall against another framed one never fails, in any wind; its bays above that
  neighbor's roof, or clear of it, fail as they would alone.
- **BLDG-24** *(v1.6)*: What comes off keeps its size: the pieces of a wall bay, metal panel, deck or parapet,
  and of a roof cell with its deck on, cover at least 90% of the area lost (*v1.11*: a wall pushed in, of the
  room it falls in), and never more than all of it; bare joists and frames come off as the members drawn standing. A building torn down whole releases
  its roof's area once.

## Simplifications / out of scope

- **Entry doors** *(v1.24)*, where a walk leads to one in a generated town, are drawn only: 0.91 × 2.13 m a leaf, in the wall between the ground story's windows, or in the glass of a front that has no wall wide enough. They have no strength of their own and go with the wall bay they are in.
- Rectangular blocks with flat roofs, except the types with gable or steep roofs named above.
- *(v1.7)* A mobile home that slides stays level at its height, on piers that lean instead of falling flat. Its
  skirting is the foot of its walls. The walls and roof of a unit that has rolled are not damaged one by one.
- *(v1.7)* Apartments have no balconies, stairs or walkways, and one row of units through the building.
  Contents are only in the floors' weight. A church has no pews, transept or bell.
- *(v1.7)* Shear (racking) of wood stories is not checked; walls fail in bending and at their ends.
- No member-level detail for these types: the detail zone stays houses-only (the user's choice), and
  its member model is one-story, so two-story homes stay part-by-part there too.
- Buildings don't change the wind around them (Spec 01): no channeling between towers, no sheltering.
- Quasi-static loads: no sway of tall buildings. A yielded frame is reported, not drawn leaning.
- *(v1.11)* Framed buildings' floors never fail, and their frames never collapse: the scale's last rows for
  mid- and high-rises are about deformation. Elevator and stair cores aren't modeled, only drawn-over by the
  penthouse; façade bays hide one per story and 6–9 m, not single panes. Buildings side by side don't shelter each other, but for walls less than 0.3 m apart.
- A roof cell that has lost deck still lifts as a whole one (as Spec 03's rafter bays do): losing
  deck means losing some sheets of a 40–80 m² cell, not all of them.
- Columns stand 8–9 m apart, one per roof cell corner; real ones are often 12–15 m apart. They fall with
  the roof they carry, whose dead load includes them. Bracing asks where the walls stand, not how
  strong they are: one standing bay counts as its wall line.
- Cross walls carry no pressure difference between shops while the roof holds them.
- Interiors are cross walls and floors, not rooms or contents; frames, columns, rooftop units and
  walkways don't stop debris (as a house's porch and chimney don't).
- Block walls fall as slabs and don't break up where they land. Debris doesn't puncture block walls or
  strip roof covering, and leaves no holes that let wind in, short of broken glass.
- These buildings release no paper or insulation tufts (Spec 04 v3.2's light tracers).
- Not covered: small retail buildings (DI 8), professional ones other than old brick (DI 9), motels (6, 7), car dealers and
  garages (13, 14), service station canopies (22), barns (1), towers and light poles (25, 26).

## Decisions

Made by Claude (CLAUDE.md rule 1) unless noted.

1. **A second kind of building, not a bigger house.** The house model is calibrated, validated and
   fast, and its fields (gable slopes, one story, two partitions) don't fit. Keeping it untouched
   keeps the benchmark and Phase 4–12 validation comparable (BLDG-14).
2. **One bay-and-cell model with a table per type**, not a model per type: fifteen types share the
   loads, screens, debris, drawing and tests.
3. **Wall support as geometry.** p_free comes from weight and base strength, not from a tuned
   factor, so the roof-then-walls sequence NIST documented follows from statics.
4. **Churches on Canada's C-3.** The US scale has none, and rating a church as a house would misstate
   its winds; C-3 describes the brick church the town has.
5. **Isolated-pass calibration only** (see Calibration); the tolerance is wider than houses' ±5% for it.
6. **Colors by equivalent wind**, since DOD numbers don't compare between indicators.
7. **Bracing by statics, not by distance** *(v1.3)*. The least walls that can hold a flat plate are three
   lines, not all parallel or meeting at a point: a textbook condition with nothing to tune. A limit on
   how far a roof may be from a wall would have been a made-up number.
8. **Stores' broken glass at the expected value** *(v1.4; the user, 2026-12-21)*. Measured on 36 passes over
   strong strip malls among their houses: of 490 panes lost, debris broke 472, 16 fell with their wall
   and wind alone took 2. In the 6 that ended at DOD 3 the expected value misses the true 10 m peak by
   16 mph (rms), the upper bound by 24.

9. **Real-sized pieces, two to a cell** *(v1.6)*. A piece standing for many has the right mass and flight but
   draws as one: 80 m² of roof left as one joist and two 0.9 m strips (seen by the user). A lapped sheet or
   roof section has the same weight per area as the strips it is made of, so it flies as they did. Halves,
   because whole 9 m cells tumbling looked too stiff and quarters double the bodies again.

10. **Two-story homes are houses, not blocks** *(v1.7)*. As houses they keep their garage, driveway, fence,
    contents, foundation shift and swept slab, which blocks don't have, and the DI 2 survey as it is.
11. **Straps by share that holds** *(v1.7)*, not by a class factor on speed. The force balance alone puts an
    untied single-wide's slide at about 24 m/s at its own height, and its roll once loose at about 14% more
    wind than a loosely tied one's slide; the scale's step from DOD 3 to 5 is 13%. What is left to fit is
    how many straps hold, which the damage surveys also report, and how firmly a loose unit sits *(v1.8)*.
12. **Breaking up by landing energy, in the core** *(v1.7)*. The rigid-body worlds could tell how hard a unit
    hit, but the rating must not depend on them: calibration runs without them. The body still flies and lands
    by its own physics.
13. **One rating per building** *(v1.7)*, the highest of its blocks': what a survey does. Rating each wing
    would count a school three times in the tally.
14. **School windows at the expected value** *(v1.7)*, by the user's decision for stores (decision 8): debris
    breaks them.
15. **A gym never rates a school "destroyed"** *(v1.8)*. It falls at one wind once its roof goes, so with the
    wings' rule it alone would put a school whose classrooms stand on the scale's last row.
16. **Plated walls and floors come down in larger pieces** *(v1.9)*. A wood-framed wall between units has top and
    bottom plates running through it and sheathing lapped over the studs, so it falls in lengths of about 2.5
    heights (7 m), where a block wall breaks at about one. A floor drops a bay at a time as the plate it was.
    Same mass and area (BLDG-24). It also takes about half of the apartments' extra cost away: the rigid-body
    engine's time follows the number of bodies.

17. **Offices' and the hospital's broken glass at the expected value** *(v1.11)*, by the user's decision for stores
    (decision 8): debris breaks it, 58–100% of what is lost in an EF2 or EF3 and 25–72% in an EF4 (Calibration).
18. **The same bays and cells for framed buildings** *(v1.11)*, with a frame that carries them, instead of a member
    model: the scale's rows for these buildings are all about the envelope but the last, which one check of the whole
    frame answers.
19. **The mall and the high school's wings are framed** *(v1.11)*. The scale has a mall's top-story walls falling at 16 mph
    more than its roof lifts, and its inside walls at 16 mph more again; walls that lean on their roof fall with it (a big box:
    3 mph). They have a steel frame, whose beams hold the walls' heads.
20. **A penthouse is a block, not a part** *(v1.11)*. It has walls, a deck and a roof that come off separately, stops debris and is
    drawn as every other block; a part of its own would have needed all of that again.
21. **A wall fits where it falls** *(v1.11)*, instead of ignoring what it touches. Letting a failed wall pass through the slab above
    it would free it as well, but nothing passes through a building. Of 684 upright brick sections left on main street
    after an EF4, most were walls between neighbors; those no longer fail at all (BLDG-29).
22. **Gusts shake debris off walls** *(v1.11)*. The model's wind is a mean, and a slab can balance on a few millimeters of ledge in a
    steady wind. A wall's suction really swings by more than its mean, so a still body with no floor under its middle is
    pulled off with 0.3 of its weight (an estimate).

23. **"Destroyed" from house DOD 7, not 8, and by each kind's own table** *(v1.15, BL-094; the user, 2026-12-23: one rule for
    both counts)*. The live tally used 7 and the report 8. FEMA calls a home destroyed when two major structural components have
    failed; at DOD 7 the exterior walls have collapsed and the roof they carried with them, and the rooms still standing at
    DOD 8 don't make DOD 7 repairable. (Measured in the default EF4: all 337 houses that ended at DOD 7 had lost at least half
    of their roof bays, the median house all of them.) Turning another kind's DOD into a house's by its wind, as both did, missed nearly
    every wrecked mobile home: a single-wide's complete destruction has the wind of a house's DOD 6, a double-wide's of DOD 7. House-equal DODs stay for what is about
    wind: the colors and the DOD histogram (decision 6).

24. **Pushed the whole slide, not just clear of the wall** *(v1.17)*. A piece 0.6 m ahead of a unit that goes 1.2 m would really be pushed 0.6 m. The town's
    engine moves it 1.2 m, and the same rule in both keeps a piece from landing elsewhere for being near a house in detail. The alternative, a slide over
    1.5 s as a house's (Spec 04 v3.9), would push it exactly, and would be the realistic one for both; it changes the town's results and isn't part of this fix.
25. **Old brick as box buildings on DI 9** *(v1.26)*, not as low-rises with a weaker frame: what fails is the brick and the seat of the joists, and both are what the box rules are about. Of the tables there are, DI 17 is about steel and concrete
    frames and has no wall that carries a roof; Canada's C-4 (solid masonry houses) is about double brick but of houses, and has its walls down at 152 mph; DI 9 names bearing masonry with a wooden roof and was used for just these buildings in Mayfield, two-story ones too.
26. **A neighbor holds a wall only while something holds the neighbor** *(v1.26)*. Without any shelter a row's middle fell to a wind along the street that no wall there feels; with shelter as long as the other wall stood, the two walls between
    roofless shops stood forever, each behind the other.

## Changelog

- v1.29 (2026-12-30, Phase 16 slice F, the user's wish): old brick buildings as apartments too (Spec 24): with ordinary windows all round the cornice is on the wall with the first door. Looks only; the town hall's stays where it was. **Cost:** none by itself.
- v1.28 (2026-12-30, Phase 16 slice F): a town's plan may give a mid-rise its stories, up to 18, and its exact width and depth (Spec 24, downtown). Buildings without a plan come out as before. **Cost:** none.
- v1.27 (2026-12-30, Phase 16 slice E): farm buildings (Spec 25) join the framework: barns and machine sheds as box types on DI 1, bins and tower silos as a round family of their own on C-5, both with their "destroyed" rows. Their medians are held in open country by FARM-08 and not by BLDG-09, whose passes run at a type's sites in the mixed town, which has none of them. The other types and both hand-made towns are unchanged, and BLDG-04 has a test that holds the order in which a building draws its strengths. **Cost:** in Spec 25. Approved.
- v1.26 (2026-12-30, Phase 16 slice D; the user on the storm over a small town: "The downtown buildings in a small town should not be steel reinforced"): old brick buildings, a type of their own (BLDG-34, 35; decision 25), with DI 9's table. Generated towns' main streets and town halls are
  of it (Spec 24 v0.46); the mixed town keeps its low-rises, and its runs. In generated towns a low roof beside a taller block has no parapet there (BLDG-33). **Cost:** under Cost. Approved.
- v1.25 (2026-12-30, Phase 16 slice D): blocks that stand right against each other (generated towns; "Buildings of several blocks", BLDG-33): a wall another stands behind has no glass, gutter or brick there, and with its parapet falls into its own building. Before, they
  started inside the neighbor: two EF4 passes in thirteen had a steeple's gutter come out through the nave's gable, and a low shop's parapet began inside the taller one next door. **Cost:** none in the physics step: worked out when a tile is laid and a building made. Approved.
- v1.24 (2026-12-30, Phase 16 slice D): entry doors where walks lead to a building of a generated town (Spec 24, TOWN-54; BLDG-01), as a simplification: drawn only. The hand-made towns have none. **Cost:** none in the physics step. Approved.
- v1.23 (2026-12-29, Phase 16 slice D): overhead doors side by side at one end of their wall, for docks trucks can reach and a fire station (Spec 24, TOWN-56). Only buildings of generated towns have it; the hand-made towns are unchanged. **Cost:** none. Approved.
- v1.22 (2026-12-28, Phase 15 slice D): the building types measured again on the balanced wind (Spec 01 v4.0), whose inflow hugs the ground. Low
  buildings feel a little more wind for the same speed at 10 m, tall ones a little less. Thirteen of the fifteen kinds moved by about 3% or less on average
  and stay inside the limits, so their strengths stay. Mobile homes, the lowest, moved most (−3 and −4%; a double-wide's DOD 5 fell 10.3% short of its
  speed, limit 10%): the fitted strengths of a single-wide go up 6%, a double-wide's 8%, except its deck and windows, already at twice their
  engineering value. Both are back within 10% on every row (BLDG-09). Approved.
- v1.21 (2026-12-28, Phase 15): a light piece under a steeple's roof could leave through the wall: its box overlapped the foot of the spire above, and that counted as the first thing it met though it was
  falling away from it, which hid the wall (BLDG-12). As with walls, a spire is only met by what moves into it. There since the steeple: 1 in 116,000 pieces thrown at all types, with the old wind and the new; none now. Approved.
- v1.20 (2026-12-27): the test of the threads' budgets in the mixed town allows 10% over them, for the spread between runs (BLDG-15; Spec 18 v1.18; BL-134, accepted by the user). Approved.
- v1.19 (2026-12-24, Phase 14 slice D): typed buildings wait for their wind (BLDG-32, Spec 03 v2.18). The wind is taken at the building's center, and its whole
  footprint counts as the distance the storm may be nearer. Cost and savings: Spec 03. Approved.
- v1.18 (2026-12-24, Phase 14 slice A): BLDG-15 is a budget per thread in the mixed town, no longer a ratio to the houses-only town (Cost), as the user decided. No change to
  the model. Approved.
- v1.17 (2026-12-24, BL-111): in the detail zone a unit that slid only moved its walls: a wall section 0.1 m ahead of it ended 0.9 m inside, and what lay on
  its roof stayed behind. Its loose pieces go along or are pushed ahead now, as in the heavy engine, and so do the sim's copies of them until the engine has seen
  the slide (BLDG-31, decision 24). **Cost:** one more step's worth in the step of a slide, once per unit, and nothing else (Cost), so no benchmark was needed (CLAUDE.md, rule 9). Approved.
- v1.16 (2026-12-23, BL-096): roof sections hung up to 3.7 m up where a rolled mobile home had been: they were laid to rest for good on its body, and
  nothing looked for them when that broke up. A pile on a unit that slid lost its notes too, so that only its lowest piece fell when the
  unit rolled (BLDG-26). The house cases are in Spec 04 v3.13. Approved.
- v1.15 (2026-12-23): "destroyed" has one meaning for the tally and the report: a mark on each damage table's rows, from FEMA's
  definition of a total loss (Destroyed, BLDG-30, decision 23; BL-094). Cost: one count kept when a DOD changes; no change to the model. Approved.
- v1.14 (2026-12-23): the user deferred BLDG-15's cost to Phase 14 (Cost). No change to the model or the limit. Approved.
- v1.13 (2026-12-23): a mobile home that rolled away while a heavy piece slept beside it had its roof, gables and floor built again in the heavy
  engine every step, and never taken out: some 800 colliders in a second, unseen, which held debris up (BLDG-26). Since v1.7. Found when a
  wall section hung 1.9 m up in the park's test. Heavy pieces at typed buildings: full CCD only above 15 m/s (Spec 04 v3.12). Approved.
- v1.12 (2026-12-23): slice P: BLDG-15 measured by its own test, 1.43 against 1.10 (Cost). No change to the model or the limit. Approved.
- v1.11 (2026-12-22): slice C: framed buildings with their strengths, DOD rules and glass rows; samples by height;
  penthouses (BLDG-27); the mall framed instead of box (decisions 17–20), in seven blocks; big-box stores 145–165 m long (the user: they
  left bare paving beside them). Calibrated: rules by small shares of large façades and
  roofs, low-rise glass 1,200 Pa, the glass share measured. After watching downtown in the app: walls fit where they fall and
  nothing stays up without support (BLDG-28), for slice A's and B's types too; walls against a neighbor don't fail (BLDG-29);
  no body's center ends a step across a surface (BLDG-12); decisions 21–22. Approved.
- v1.10 (2026-12-22): when several mobile homes slid in the same step, the sim moved a heavy piece on one of
  them once for each: a roof section went 4.8 m instead of 1.2 m, through a wall (BLDG-26). Found while checking
  BL-032. Approved.
- v1.9 (2026-12-22): wood walls between units and floors break into larger pieces (decision 16), found when the
  apartments' cost was measured. The apartments' DOD 7 result is given as an order, not a speed. Approved.
- v1.8 (2026-12-22): slice B as built. Two-story homes: calibration, decisions and cost (Spec 03 v2.15, 09
  v0.25, 10 v0.22). Calibrated strengths and results; a loose unit's
  trip share, a bare floor's uplift and tumbling drag, weight by class; the church's timber trusses and
  buttresses; the gym's own rating rows (decision 15); floors with edges, rebounds that stop at the next
  surface, and what lies on other debris over a roof. Approved.
- v1.7 (2026-12-22): slice B: stories, floors and gables; buildings of several blocks; mobile homes, two-story
  homes, apartments, the elementary school and churches, with their strengths and DOD rules (BLDG-25, BLDG-26,
  decisions 10–14). Approved.
- v1.6 (2026-12-21): what comes off keeps its size (BLDG-24, decision 9): the user saw roofs and walls
  vanish or leave as sticks. Masses unchanged. Approved.
- v1.5 (2026-12-21): metal buildings 60–100 × 30–45 m with a 7.3 m eave (the user: they were too small),
  recalibrated (BLDG-09). Approved.
- v1.4 (2026-12-21): a strong store's broken glass is rated at the expected value (BLDG-10, decision 8).
  Approved.
- v1.3 (2026-12-21): roofs left standing on nothing, and rooftop units left in the air (both seen by
  the user). Roof cells away from the walls had no support in the model, so they stayed when the walls
  went: now columns or joists carry them and the walls brace them (BLDG-22, decision 7). Heavy bodies
  the debris field held on a roof weren't told when it went, and one woken in the heavy world could be
  put back to sleep before it fell (BLDG-23). Strip malls 120–170 m long (the user: they were the size
  of three or four homes). Box buildings recalibrated for all three; strip mall DOD 3 joins big box DOD
  7 as inside-the-bounds-only in BLDG-09.
- v1.2 (2026-12-21): slice A as built. Roof dead load and the suction at a roof opening were a
  house's; "destroyed" and "half the walls" are judged on the worst third of the building; stripped
  metal bays keep half their load; bracing stands in the second bays; glass keeps its engineering
  strength. Calibration results. Debris: whole-mass pieces, walls falling as slabs, thin parapets and
  cross walls, flat roofs as floors.
- v1.1 (2026-12-21): two-story homes (the user's request; BLDG-21). A fallen frame's bays hang from
  its neighbors: without that, each fall unloaded the next frame and collapse could not run along the
  building (BLDG-16).
- v1.0 (2026-12-21): initial version, approved. Framework and slice A complete.
