# Spec 14 — House Detail Level 2 (More Components and Contents)

Status: Approved (v1.8) — Phase 11 slices A (components) and B (contents). Scope agreed with the
user 2026-12-10 (the drafted list, no extra yard items; low quality tiers draw simpler shapes
with the same physics). Technical values sourced below (CLAUDE.md rule 1).

## Purpose

Today's detailed house (Spec 09) is a bare frame: walls, roof, windows, doors, drywall and
interior walls. Real houses add parts that fail early and loudly (porches, chimneys, brick
veneer, fences), a roof that's usually a truss, and several tonnes of contents that become a
large share of the debris field (furniture, appliances, mattresses, cabinets, and the boxes,
clothes, books and dishes that fill them). This spec adds them as **detail level 2**. Level 1
is today's house.

Level 2 is part of the shared house model, not a lab feature. The lab always builds level 2;
the town's detail zone uses it when its time budget allows; the component model gets the
matching mass and debris, so detailed and town houses still agree.

## Model

### Detail levels

| Level | Contents | Where |
|---|---|---|
| 1 | Spec 09 house (today) | town detail zone while level 2 is over budget |
| 2 | level 1 + the components and contents below | the lab; the town detail zone when it fits STR-30's budget |

The component model (Spec 03/04) has no levels: it gets level 2's extra parts as
calibrated components and debris (below), so a town house and a detailed house of the same
spec stay aligned (the alignment check). Which parts a house has is drawn from the house's
seed once, so the same house has the same porch, chimney, cladding and contents in the
component model, the detail zone and the lab.

### New structural components

Each is members and connections in the Spec 09 sense (rigid boxes with real size and density,
connections with mean ultimate capacities and the Spec 03 scatter), loaded by Spec 02
pressures and failing through the same load-path solver. Capacities are mean ultimate; where
the source gives a design value it is converted as named (NDS withdrawal and toe-nails ×5,
NDS lateral ×3.2, tested metal connectors ×~2.5–3; NAHB 2008 p. 10, the repo's existing
convention).

| Component | Share of houses | Members | Key connections (mean ultimate) |
|---|---|---|---|
| **Roof trusses** (instead of rafters + ceiling joists) | 70% | Fink trusses of 2×4 chords and webs at 0.6 m, each truss one rigid member group; gable-end truss; lateral bracing per construction class | truss-to-plate: 3 toe-nails 2.5 kN (COV 0.3), or hurricane clip + toe-nails 5.5 kN, by construction class (as today's rafter values); truss plates 15 kN per joint (don't govern) |
| **Front porch** | 65% | shed roof over the front door (rafters, sheathing, shingles), beam, 2–3 posts (4×4) on the stoop | ledger to wall: 16d nails, 1.6 kN shear / 0.85 kN withdrawal each, 2 per stud; or ½" lags at 0.4 m, 3.5 kN shear; beam on post: toe-nails 2.0 kN uplift (post cap 7 kN in the strong class); post base: unanchored (no tension, μ 0.5) or pinned 2 kN |
| **Masonry chimney** | 15% | single-flue stack 0.45 × 0.6 m outside, hollow (100 mm brick walls round a clay liner, ~530 kg per metre of height), rising 0.9 m above the roof where it passes through, in 0.5 m courses as members; flashing | unreinforced masonry in flexure at the roof line: flexural tensile strength 0.5 MPa mean, COV 0.4; courses break apart as heavy debris |
| **Brick veneer** (cladding option, instead of vinyl siding) | 30% | brick wythe panels per wall panel, 90 mm, 2,000 kg/m³ (180 kg/m²), standing on the slab edge | corrugated ties, one per 0.25 m², 0.6 kN each in tension (nail pull-out), ~0.3 kN in compression (buckling; inward pressure bears on the frame); veneer falls as panels that break into brick chunks |
| **Gutters and downspouts** | 80% | aluminum 5" K-gutter along each eave, 0.6 kg/m, in 3 m lengths; downspouts at corners | hangers at 0.6 m, 1.0 kN pull-off each |
| **HVAC condenser** | 90% | 0.74 × 0.74 × 0.8 m, 75 kg, on a pad beside the house | none (resting, μ 0.45 on the pad) by default; two straps (2 × #14 screws each end) in the strong class |
| **Backyard fence** | 60% | wood privacy fence, 1.8 m high, 2.4 m panels (40 kg), 4×4 posts in concrete plugs; it closes the backyard: each side returns to the house wall, with a 1 m gate on one side | post base moment 1.5 kN·m (footing rotation in soil; governs over the post's 3.0 kN·m bending), so posts go over with their plugs; pickets to rails (2 nails each); panels fly as sheets |

Sources:
- Truss and toe-nail capacities: NAHB Research Center 2008, *Evaluation of Nailed Roof-to-Wall
  Connections for Resistance to Uplift* (truss system tests: 3.0 kN, toe-nail withdrawal with
  plates intact); Reed, Rosowsky & Schiff 1997, *J. Archit. Eng.* 3(4); Shanmugam, Nielson &
  Prevatt 2009 (in-situ 1.52 kN, COV 0.35); Riley & Sadek 2003, NISTIR 6938. Truss roofs fail at
  the roof-to-wall connection with the plates intact (NAHB 2008; Wolfe 1991, FPL-RP-499), so
  each truss is one rigid group. Gable-end failure from missing lateral bracing: FEMA P-804
  (2023); BASC/PNNL *Lateral bracing of gable end walls*.
- Shares: porch 63–68% of new single-family homes (Census Survey of Construction via NAHB,
  2022–2024); fireplaces 45% of new homes, over 75% of them factory-built with metal flues
  (Census CNH 2017; HPBA), so a masonry chimney on 15%; brick primary cladding 22% nationally,
  34% in the South, 58% in the West South Central (Census CNH 2017; Census 2024), 30% for a
  Plains town; central AC 88–93% (EIA RECS 2020; Census CNH 2017).
- Porch: NDS 2018 Tables 12N/12K and Eq. 12.2-3 (computed, converted as above); BASC/PNNL
  *Porches, carports and deck attachments*; Simpson BC4 and ABU44 data (ESR-2604, ESR-1622).
- Chimney: TMS 402 modulus of rupture 0.69 MPa (Type N) to 0.92 MPa (M/S), reproduced in BIA
  TN 3A (2024); test means 0.89–1.13 MPa (ASTM C1357 prisms, Canada Masonry Design Centre);
  discounted to 0.5 MPa for workmanship, weathering and older mortars. Size and termination:
  IRC R1003.9–R1003.10.
- Veneer: BIA TN 28 (2012) (tie spacing, 180–195 kg/m²); Reneckis & LaFave 2008/2012 (WCEE) and
  Choi & LaFave 2004 (tie tension 0.42–0.9 kN, nail pull-out); FEMA 549 RA (2005), FEMA P-908
  (2012, Tuscaloosa and Joplin): veneer falls in sheets, then breaks up.
- Gutters: coil width × gauge × 2,700 kg/m³ (computed); hanger pull-off from NDS Eq. 12.2-2
  (#10 screw, ×5).
- Condenser: manufacturer data for 3-ton units (Goodman GSX140361; Comfort-Aire); straps per
  FEMA 549 App. E (a coastal practice; inland units are usually loose).
- Fence: NDS Supplement (4×4 SP No. 2) and Wood Handbook MOR (post bending, computed); IBC
  1807.3.2.1 with Table 1806.2 (footing rotation, computed and taken to ultimate ×2.5–5).

### Contents

A furnished house's contents, room by room (Spec 09 floor plan), each a rigid box or a few
boxes with real size and mass. Masses include what the item holds.

| Room | Items (mass, kg; anchorage) |
|---|---|
| Kitchen | base cabinets with laminate top and contents (85/m; screwed to studs), upper cabinets with dishes (35/m; screwed to studs), refrigerator (110; free), range (65; free), dishwasher (35; in cabinet), table (30) and 4 chairs (6 each) |
| Living room | sofa (55), armchair (30), coffee table (15), TV on stand (25), bookcase with books (100) |
| Bedrooms (each) | bed frame and mattress (queen 35 mattress + 25 frame in the primary; full 30 + 20 in the others), dresser with clothes (80), nightstand (12) |
| Bathroom | bathtub (fiberglass 30, 60% of houses; enameled steel 40, 25%; cast iron 150, 15%; on a mortar bed with drain: anchored), toilet (40; bolted), vanity (40; screwed) |
| Closets | clothes, linens and boxes (60 per bedroom closet; 150 in the walk-in) |
| Garage | water heater (full: 50 gal, 60 kg tank + 190 kg water; strapped to studs), washer (75), dryer (55), shelving with bins (60; free), stored boxes and tools (200, as boxes; free), car (Phase 13) |
| Every room | **small goods** (books, media, kitchenware, food, clothes, toys, décor, papers) to a room's surveyed mass per floor area (below), held where a real house holds them (v1.4): in the listed items (dishes and food in the kitchen cabinets and refrigerator, books on the bookcase, clothes in the dresser) and in storage furniture added room by room: pantry cabinets and a china hutch in the kitchen; bookcases, media cabinet, loveseat, recliner, end tables, china hutch, display cabinet, desk, toy chest, sideboard and bookshelf in the living area; chest of drawers, bookshelf, desk and bookcase in the bedrooms, after each secondary bedroom's closet (clothes on a rod and shelf); a linen cabinet in the bathroom; hanging clothes on the walk-in's rods. Cardboard boxes only in the garage (stored, 0.3–0.5 m, 5–20 kg, stacked 3 high) |

Room masses follow Issen (1980), the survey of 200 US single-family houses: kitchens and
dining above ~60 kg/m², living rooms and bedrooms ~30–40 kg/m², whole house 48 kg/m² mean
(movable contents, cabinets and built-ins; no people, no garage). The listed items are about
1.7 t; small contents bring a house to about 40 kg/m² (6 t for 150 m²), plus ~650 kg in the
garage.

Physics:
- **At rest:** asleep on the slab until the wind can slide them (μ by material: wood on
  concrete 0.5, appliance feet 0.4, cardboard 0.5) or lift them; free items aren't connected
  to anything.
- **Wind on contents:** drag on the face the wind meets (C_D 1.2, boxes), per item axis
  (C_D·q·Σ A_i·u_i|u_i|), at the house's reference wind times the share of exterior wall gone.
  Contents of the small interior room (bathroom, walk-in closet) feel only 5% of that while two
  of its walls stand (the flow through its doorway); other rooms' interior walls don't shelter
  their contents (v1.3). Loose (off its place), an item takes the same drag per item axis at
  the wind where it is, as a loose piece (v1.5, decision 13).
- **Placement (v1.3):** items back onto the walls of their room (beds and sofas on the long
  walls, the kitchen run on the back wall), clear of doorways (0.9 m each side) and of every
  member built; the table stands in the open with its chairs round it, the coffee table in
  front of the sofa, mattresses on their frames; boxes on a 0.5 m grid, wall cells first,
  stacked 2 high (3 in closets and the garage), and in the next room when a room is full. A
  free item's friction carries what is stacked on it (μ·g times the stack's mass).
- **Anchored items** (cabinets, tub, toilet, vanity, water heater) are members with
  connections: #10 screws to studs 1.0 kN each in shear (2 per stud), straps, bolts. A
  cabinet leaves with its wall when the wall goes.
- **Once loose:** Rapier rigid bodies, then light-piece hand-off under 40 kg (Spec 09), as
  members are. They hit houses and members through Spec 10. A piece holding goods spills them
  as fines on a hard impact (v1.4): a landing faster than 5 m/s, or for a rigid body a velocity
  jump of more than 5 m/s in one step (a hit). Furniture keeps its frame and goes on lighter; a
  box is all goods and becomes fines.
- **Inside pressure:** contents don't change the house's internal volume or APC (simplification).

Sources: Issen 1980, *Single-Family Residential Fire and Live Loads Survey*, NBSIR 80-2155
(48 kg/m² mean; room means); ASCE 7-16 commentary (mean sustained residential live load
~0.29 kPa, Chalk & Corotis 1980) as the lower cross-check; item masses from manufacturer data
(refrigerators, ranges, dishwashers, washers, dryers, tubs, water heaters); #10 screw: NDS 12.3
(Z 73 lbf SPF × 3.2).

### How the parts sit and come apart (v1.1, from slice A's tests)

- **Veneer** runs from the footing's ledge at grade (past the slab's edge) to just under the
  soffit on the eave walls (10 mm), and to the wall top on the end walls; the gable triangles
  above it keep vinyl siding (the usual detail). Its weight bears on the footing, not the
  frame, while it stands.
- **Downspouts** are strapped to what's behind them: the brick on a veneer house (they go with
  it), else through the siding into the wall frame.
- **Porch roof as a cantilever.** Once its beam has no standing post, or its rafters let go
  of the beam, the roof (and the beam, if still nailed to it) hangs off the ledger. The ledger
  resists that moment only by its fasteners' withdrawal (nails 0.85 kN, lags 13 kN) over a
  0.15 m lever (about the ledger's depth); past it, the ledger pries off.
- **Truss heel.** HSE-02's "by the capacity ratio" is the net uplift at failure (the load
  beyond the roof's dead weight), which is what the clips and toe-nails resist.

### Component (town) model

Each component house carries level 2's parts as components and debris (Spec 03 v2.7):
- **Debris kinds** (Spec 04): mattress, cushion/chair, appliance (heavy), cabinet, box (small
  contents), brick chunk, chimney course, gutter length, fence panel, porch post. Plus
  **fines**: representative small missiles (papers, roofing nails, small objects, the opened
  boxes' contents) at a calibrated count, the ambient small-missile environment Phase 6 found
  missing.
- **When:** contents leave as Spec 03 already describes ("carries the house's last contents
  off"), now with the inventory above; porch, chimney, veneer, gutters, condenser and fence are
  new Spec 03 parts with engineering capacities from the values above (slice A), calibrated
  against the detailed level 2 house in slice D (HSE-10, the Phase 4 way). Truss and rafter
  roofs become separate Spec 03 roof-structure capacities in that calibration.
- **Capacities (slice A, engineering):** veneer ties per area (2.4 kPa of suction, outside
  pressure only); porch by its beam side (rafter nails or posts, whichever is weaker) plus its
  dead weight over its area, against the front wall's pressure underneath and roof suction on
  top; chimney by its cracking moment above the roof line, and for the whole stack once its
  roof bay is gone; gutters by hanger pull-off against drag, and with their roof bay;
  condenser by friction (and straps in the strong class) against drag; fence runs by their
  post footings against the free-standing wall load. Parts lower than the roof feel the wind
  scaled down the open-terrain profile. The house quality and part scatter are Spec 03's,
  drawn from the house's own seed apart from the calibrated parts' draws, so those don't move.
- **Contents (v1.3):** the same inventory, in groups by kind, room (the small interior room or
  not) and anchoring. A free group slides when q × (exterior panels gone share) × (0.05 inside
  the standing small room) beats its friction over its drag (Σ μmg / Σ C_D·A); anchored groups
  leave with their walls (≥ 75% of panels and every partition down; the small room's with the
  core room); the sweep takes what's left. Each group spawns one piece of its mean item,
  standing for the group's mass (one piece per group, not two: the benchmark's cost, Spec 18).
  Until a wall panel is down nothing reaches the contents, so they aren't checked. A box that lands faster than 5 m/s becomes
  fines in place (same mass).
- **Survey:** veneer loss counts as siding (DOD 1), gutters as covering (DOD 2), chimney
  collapse and porch failure DOD 4 (DI 2's wording); the fence and condenser don't count.

### Rendering

Simple shapes in plausible colors (cabinet wood, white appliances, fabric, cardboard). They can
be seen through broken windows, open walls and the lab's cutaway. Brick veneer and chimneys are
textured as brick. Low quality tiers (Spec 21) draw contents and small parts with simpler
shapes and coarser textures; every part is still simulated and drawn (render-only, MOB-08).

## Parameters

All sizes, masses, densities and capacities live in `src/config/structure.ts` (and
`debris.ts` for the new kinds), each with its unit and source, as Spec 09's do.

## Acceptance criteria

- **HSE-01**: A level 2 house has every component above at its share across seeds (±5% over
  1,000 houses), and every member is inside the house's lot and doesn't overlap another.
- **HSE-02**: Truss roof: under uplift, it fails at the heel connections first, the whole
  truss as one piece; with clips it holds to a higher wind than with toe-nails by the
  capacity ratio (±10%).
- **HSE-03**: Porch: the porch roof feels the underside pressure of an overhang (Spec 02) and
  lifts before the main roof in a wind toward the front.
- **HSE-04**: Chimney: fails in flexure at the roof line at the wind its masonry strength gives
  (±10%), and its courses fall as heavy debris.
- **HSE-05**: Brick veneer: ties fail by their capacity; veneer panels fall away from the wall;
  the sheathing behind is then exposed to wind.
- **HSE-06**: Contents mass per house falls within 30–50 kg/m² of floor area across seeds
  (garage excluded; Issen 1980 mean 48, ASCE 7 sustained 29).
- **HSE-07**: Free contents stay at rest until the wind beats friction or weight; anchored
  contents leave only when their connections fail or their wall goes.
- **HSE-08**: Contents in the bathroom stay in place in houses that reach DOD ≤ 7 (the small
  interior room stands), and none remains on a DOD 10 slab.
- **HSE-09**: DI 2 validation at level 2: detailed level 2 houses meet STR-24 (the EF scale's
  basis, Spec 03's stage 1 cases and DMG-16's band per DOD).
- **HSE-10**: Alignment: town (component) houses and detailed level 2 houses of the same specs
  in the same pass agree within the alignment check's tolerances: in each wind band of the
  check (< 110, 110–150, ≥ 150 mph), their median DODs within 1 and their median shares of
  exterior wall standing and of roof on within 25 points (decision 14).
- **HSE-11**: Debris: the town debris field after an EF4 pass contains contents kinds and
  fines in the share the inventory gives (±20%), and the mass ledger (DEB-16) balances.
- **HSE-12**: Zero pass-through for every new part and content, in the lab and town checks
  (IMP-17, IMP-19, LAB-10).
- **HSE-13**: Cost: level 2's cost in the town detail zone is measured and meets STR-30; the
  zone runs at level 1 until the user accepts level 2's benchmark cost (rule 9; decision 15).
- **HSE-14**: The same seed gives the same parts and contents for a house in the component
  model, the detail zone and the lab.

## Simplifications / out of scope

- Contents don't change internal volume or APC, and nothing inside the house channels flow.
- No basements, second stories or attached decks. Two-story homes come in Phase 13 without member-level
  detail (Spec 22).
- Cars in driveways and garages wait for Phase 13 (vehicles).
- Water, rain and debris inside the house (soaking, ceiling collapse from water) aren't modeled.
- Shares with no survey behind them are estimates: truss roofs (70%; industry estimate ~75% of
  new homes), gutters (80%) and fences (60%).
- Truss plate capacity (15 kN) is an engineering estimate; tests show it doesn't govern.
- Small goods ride inside their furniture (part of its mass), not as individual objects; once spilled they become fines (representative pieces).

## Decisions

1. **Trusses as the default roof** (70%). A ranch built after ~1970 usually has trusses; they
   fail at the heel connection and through gable-end bracing, unlike rafters.
2. **Porches 65%, masonry chimneys 15%** (sourced shares; the draft's 50% and 25% were off).
3. **Hollow chimney** (brick round a flue liner): the real section, half the mass of a solid
   prism, which changes both its flexural capacity and its debris.
4. **Small contents as boxes to the surveyed mass.** The draft's item list was only ~11 kg/m²
   against 48 kg/m² measured; the missing mass (clothes, books, dishes, stored goods) is most of
   the fines and small debris in survey photos, so it is modeled, as boxes that open into fines.
5. **Inland condensers unanchored by default** (strapping is a coastal practice).
6. **Fence footings govern** (posts go over with their concrete plug), from the computed
   capacities.
7. **Only parts with a clear wind failure or debris role.** Screens, shutters, roof vents,
   insulation as loose fill and window frames are left out: small mass, no structural role.
8. **No extra yard items** (sheds, trampolines, mailboxes): the user's scope choice.
9. **Veneer to grade and under the soffit (v1.1):** as built; a panel freed of its ties stands
   on its ledge and can rotate out from under the eave (stopped at the wall top, the soffit
   held it upright, which no real veneer does).
10. **Porch cantilever by ledger prying (v1.1):** the load-path solver splits load equally
   among supports and has no moments; without the prying check a porch that lost its posts
   would hang forever off nails loaded in shear.
11. **Component capacities engineering-first (v1.1):** slice A uses the detailed model's
   values so both models start from the same physics; slice D calibrates (HSE-10).
12. **A truss heel stands for a rafter position's two connections (v1.5, HSE-09):** a truss's
   bottom chord is the ceiling joist, so its heel replaces both the rafter's and the joist's
   toe-nails (2.5 + 1.2 kN, calibrated together against DI 2), × NAHB's truss/rafter ratio
   0.945: 3.5 kN. Against the rafter's 2.5 kN alone, level 2 houses lost their roofs at 90 mph
   where level 1 houses lose them at 103, and DOD 3–6 came 9–11% early.
13. **Loose contents feel the wind (v1.5, HSE-09):** an item off its place takes the same drag
   as in place, C_D·q·A_i per item axis, as one plate per axis whose areas are solved so the
   normal force on one plate and skin friction on the other two give C_D·A_i exactly. Before,
   a loose item had no plate and felt no wind: no level 2 house reached DOD 10 (furniture and
   appliances stayed on slabs a 200 mph wind had swept).
14. **Alignment tolerances (v1.5, HSE-10):** none were written before (Phase 6 judged the
   check's table by eye). Per wind band, median DOD within 1: DI 2's own bounds span about
   ±1 DOD at a given wind, and a band's median over ~10 houses moves by about one DOD from one
   sample to another. Wall and roof shares within 25 points: one wall or roof section of a
   house's four to eight.
15. **The town stays at level 1 (v1.7, HSE-13, the user, 2026-12-16):** level 2 meets STR-30
   (costliest group 13.9 ms per detail step against 11.4 at level 1 and the 16 ms limit), but
   `bench:ab` on the detail-zone core passage is +39% (the detail section +60%, 10.3 → 16.4 ms,
   already 2.5× its 4 ms budget at level 1). The user kept level 1; level 2 stays in the lab.

12. **Contents as members of the detailed house (v1.3):** each item a rigid box with its own
   connection: a resting one (μ·m·g, unscattered: friction isn't workmanship) or its anchor
   (screws per stud behind it: #10 at 1.0 kN, 2 per stud for cabinets, 1 for a tub's flange;
   toilet bolts 3 kN to the slab; water-heater straps 4 kN), so HSE-07 follows from the
   load-path solver like every other member.
13. **Small room shelter 5% (v1.3):** with Spec 09's interior-wall share (30% reach) a bathroom
   box would leave at DOD 7 winds, against HSE-08 and the survey photos (the bathroom is what
   stands). A closed room with one doorway sees roughly the doorway's share of its walls (~5%).
14. **Box density 250 kg/m³ (v1.3):** packed household goods run 200–300 kg/m³ (moving-industry
   weight tables); 160 gave ~400 boxes per house.
15. **Fines: 0.15 kg plates (v1.3):** a paperback, a plate, a folded garment; one
   representative piece per opened box, standing for its whole mass.

16. **Small goods in storage furniture, not floor boxes (v1.4):** the user saw houses full of
   boxes. Real households keep their goods in furniture and closets; the surveyed mass per room
   is reached with the storage a room of that kind holds (frames count toward it), so a living
   area of 50–70 m² gets two of most pieces. Goods spill when the piece is hit hard, the way
   drawers and shelves empty when furniture tumbles.
17. **Closet clothes hang from the walls (v1.4):** rod and shelf brackets, 6 screws; free-standing
   they slid under the small room's 5% wind, which a closet's contents don't do. Closets are
   placed first (built in; the furniture goes round them).

## Changelog

- v1.8 (2026-12-21): two-story homes come in Phase 13 without member-level detail (Spec 22).
- v1.7 (2026-12-16, HSE-13): level 2's cost measured; the town detail zone stays at level 1
  (decision 15, the user's choice).
- v1.6 (2026-12-15, BL-048): HSE-09 follows STR-24 onto the EF scale's basis (Spec 09 v0.24).
  BL-047 (DOD 8–9 6–9% early against ±5% of the expected value) is measured on the old basis;
  on the new one DOD 8 and 9 sit inside the band.
- v1.5 (2026-12-15, slice D, HSE-09): truss heels carry both of a rafter position's calibrated
  connections (decision 12); loose contents take their drag per item axis (decision 13). Level
  2 houses against DI 2 before: DOD 3–6 and 9 9–11% early, DOD 10 never reached. HSE-10's
  tolerances written down (decision 14).
- v1.4 (2026-12-11, slice B demo): small goods held in storage furniture and closets instead of
  floor boxes (boxes in the garage only); goods spill as fines on a hard impact in the detailed
  model, the town debris field and the heavy-debris world.
- v1.3 (2026-12-11, slice B): contents placed room by room as members; wind on contents per
  item axis; small interior room shelter 5%; component contents groups; boxes open into fines
  in both models (detail-zone boxes carried to the town field at the result cutoff).
- v1.2 (2026-12-10, slice A demo): the fence closes on both sides; the gate side had a 1 m gap
  to the wall (the user saw it), now a gate panel between a wall post and the gate post.
- v1.1 (2026-12-10, slice A): veneer to grade and under the soffit; gable siding above brick;
  downspouts strapped to the brick; porch cantilever (ledger prying); HSE-02 read as net
  uplift; component model's parts, capacities and survey (Spec 03 v2.7); resting pieces tip
  over (Spec 09 v0.20).
- v1.0 (2026-12-10): approved for Phase 11. Values sourced (truss, porch, chimney, veneer,
  gutter, condenser, fence, screws, contents); porch share 50 → 65%, chimney 25 → 15% and
  hollow; small contents added (Issen 1980) and HSE-06 set to 30–50 kg/m²; fiberglass tubs;
  HSE-14 (same parts in every model); low-tier drawing (Spec 21).
- v0.1: draft at the user's request (2026-11-25): more components and house contents for the
  structure lab and the detail zone, and the matching debris for the town.
