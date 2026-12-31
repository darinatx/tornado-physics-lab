# Roadmap

Each phase ends at one gate: it has been validated, the user has seen the demo and decided every open item, what they
chose to fix is fixed, and they sign off. It then merges into `main` and is tagged `phase-N-done`. Until that tag exists the
next phase only plans. See [CLAUDE.md](../../CLAUDE.md) for the loop, and [ADR 0004](../decisions/0004-one-gate-per-phase.md) for why.

| Phase | Goal | Specs | Status |
|---|---|---|---|
| 1 | Wind field, EF readout, presets, inspect probe, condensation funnel and dust | 01, 06, 07, 08 | Done |
| 2 | Neighborhood of houses with loads, damage, DOD colors and an inspector | 02, 03, 05 (v0.5), 06, 07, 08 | Done |
| 3 | Flying debris from failed parts: drag, lift, tumbling, landing, snagging, debris field | 01, 03, 04, 06, 07, 08 | Done |
| 4 | Component houses: walls, windows, roof sections and rafters fail one by one and become the debris; bearing walls; rubble and a dense debris field. Also the calibrated far-field model and reference for Phase 5 | 02, 03, 04, 06, 07 | Done |
| 5 | **Structural physics detail zone:** member-level framing (studs, plates, rafters, sheathing, siding, windows) with breakable connections (nails, toe-nails, straps, anchor bolts) in a rigid-body engine (Rapier, in a worker) for the 30 houses around a spot the user picks; real toppling, hinging, stacking and collisions; seamless hand-off with the Phase 4 model elsewhere; validated against the DI 2 table | 09, 03, 04, 06 | Done |
| 6 | Debris impacts: momentum/energy-based damage to windows, panels and members (full physics in the detail zone, statistical elsewhere); wind tunnel; structure lab rebuilt on the real sim with the main renderer and a debris launcher | 03, 04, 09, 10, 12, 13 | Done |
| 7 | **Terrain from the town:** ground roughness worked out from building density instead of one map-wide setting (open country, suburban, urban), with the wind adjusting over the upwind fetch as it crosses from fields into town and roughness dropping as houses are flattened; ground cover drawn to match (fields in open country, mowed lawn in neighborhoods, concrete in urban areas; no roads yet); ground damage tracks (lodged crops, scoured soil, debris gouges) from the wind each patch of ground felt; the main sim's terrain dropdown removed, a roughness control in the structure lab | 01, 04, 05, 06, 07, 12, 13, 17, 19 | Done |
| 8 | **Storm report:** a Stop & Report control that ends the run and produces a damage survey like an NWS one (summary block, narrative, track map with EF contours, survey points rated by the EF method from DI/DOD with the survey's blind spots) plus an engineering assessment (intensity timeline, failure sequences, debris, statistics, methods and reproducibility); a one-page summary; the sim's true peak wind beside each survey rating; print to PDF and JSON/CSV export | 07, 08, 16 | Done |
| 9 | **Storm structure:** the parent supercell, built from the storm proof of concept (its code moved into the sim, not rewritten): a kinematic storm model (updraft, mesocyclone, forward- and rear-flank downdrafts and gust fronts, inflow, precipitation field) that every feature derives from; clouds as parcels carried by that wind (tower, anvil and overshooting top, wall cloud, tail cloud, inflow bands and beaver tail, flanking line, clear slot), rain and hail curtains; the whole-storm life cycle (towering cumulus to dissipation, time-lapse, the sim's tornado at its stage) and the mature storm; LP, classic and HP presets; a radar at a ground-fixed site (reflectivity with the hook echo, velocity and storm-relative velocity with folding, correlation coefficient with the debris signature from the sim's own debris); the storm controls and instruments | 06, 07, 08, 11, 20 | Done (2026-12-09) |
| 10 | **Mobile friendly:** the whole app on phones and tablets, portrait and landscape: layouts that fit small screens (drawers or a bottom sheet on phones), touch for the camera, probe, detail spot, lab and report; quality tiers chosen by a measured frame test and held by a frame-time governor (rendering scales first; any setting that changes the simulation is visible and recorded in the report); mobile memory limits. Checked in device emulation (real-device checks dropped by the user) | 00, 06, 07, 13, 16, 18, 20, 21 | Done (2026-12-17) |
| 11 | **Richer houses and trees:** detail level 2 houses (truss roofs, porches, chimneys, brick veneer, gutters, fences, HVAC condensers) and room-by-room contents (cabinets, appliances, furniture, mattresses), with matching debris and ambient small missiles in the component model; trees on every lot that lose limbs, snap and uproot, fall on houses and record the wind in their fall pattern; validated against DI 2 and DI 27/28; trees in the open country too, and trees as ground roughness | 03, 04, 05, 06, 09, 14, 15, 17, 21 | Done (2026-12-17) |
| 12 | **Storm-driven tornado:** the storm steers the tornado (track and life cycle from the storm: formation, mature, rope-out on occlusion), damaging RFD winds near the ground, multi-vortex mode (suction vortices orbiting the core at high swirl ratio), and debris lofting: the storm's winds carry the debris up into the storm and downstream instead of removing it at the cloud base (replaces DEB-09), so a large tornado's debris signature on the radar grows and spreads as real ones do (BL-038) | 01, 04, 06, 07, 08, 11, 16, 18, 19, 20 | Done (2026-12-21) |
| 13 | **Building types** from the EF scale's damage indicators: apartments, mobile homes, schools, strip malls, big-box stores, shopping malls, low/mid/high-rise offices and skyscrapers, hospitals, churches, warehouses, metal buildings, each failing in its own way and rated on its own indicator; power poles and parked vehicles; a mixed town (a small city with all of them, with streets, curbs and driveways) as the app's default until Phase 16 generates cities. The detail zone stays houses-only | 02, 03, 04, 05, 06, 07, 10, 13, 15, 16, 17, 19, 22, 23 | Done |
| 14 | **Performance**, in two halves of equal weight ([plan](phase-14-performance.md)). *Physics engine:* the sim, heavy-debris and detail-zone threads each inside their budget in the mixed town, so the core passage runs at real time on a mid-range laptop and fast-forward holds on a better one. *Frame rate:* 60 fps without stutter (the slow frames, not the average), the storm's GPU cost, level of detail for distant buildings, vehicles and debris. First a repeatable frame test and a mixed-town benchmark; last, proof that cost follows what the storm touches and not the size of the town, for Phase 16 (a town of 4 times the area costs 7% more a step). Fast-forward holds 1.5–1.7× in the mixed town instead of 2× (accepted by the user, 2026-12-27) | all | Done |
| 15 | **Wind balance:** the air flowing into the tornado matches the air going up. Inflow strength and depth from published measurements, the updraft calculated from the inflow, air flowing outward in the eye, and checks of the wind profile, inflow and pressure against published data. Debris lofting, the radar signature and damage rechecked. The new wind costs no more per step than the old (notes below) | 01, 04, 06, 07, 11, 18, 20 | Done |
| 16 | City generation by settlement type (rural, small town, medium city, large metro, major metro): road networks with seeded town and street names (used by the storm report), zoning, building mix and density; terrain roughness follows from the generated layout (Phase 7). The networks include highways, and mark where they cross other roads so that Phase 18 can raise them. Rural settlements get barns and outbuildings (DI 1) and grain silos, built in this phase | 05, 22 | Not started |
| 17 | **New look for trees and buildings:** trees with real leaves up close that swing and bend in the wind, and every kind of building with surfaces that show what they are made of and damage that tears, peels and shatters instead of stopping at neat edges. Drawing only: the physics gets no added work and no result changes. The trees and the houses are ready as samples; every other building type gets a sample for the user to see first (notes below) | 06, 14, 15, 18, 21, 22, 25 | Not started |
| 18 | **Highways and overpasses:** overpasses where Phase 16's highways cross other roads (deck, girders, piers, abutments), cars stopped under and around them, and the wind there, from published measurements; debris that flies through and piles up. One overpass in the structure lab first (notes below) | new; 01, 04, 05, 06, 10, 13, 16, 23 | Not started |
| 19 | **More buildings and structures:** the add-ons the user picks from the list below, each failing in its own way and rated on its own damage indicator where the EF scale has one, placed by the city generator | 05, 06, 16, 22, 23 | Not started |
| 20 | Visual polish: camera modes (chase, street level), damage-path map, more instruments; wires, signs and fences that sway in the wind (notes below) | 06, 07, 15 | Not started |
| 21 | **Sound:** the tornado's roar, wind, debris hits, breaking glass and wood, thunder, rain and hail, sirens, each driven by what the sim computes and heard from where the camera is (notes below) | new; 07, 21 | Not started |
| 22 | Saved runs and replay, scenario presets | 07, 08 | Not started |

Status values: Not started → Planning (the phase before it isn't closed) → Spec review → Ready to build → In progress → Validation →
Gate review (the review, the fixes) → Done. Phases up to 13 also had a preliminary sign-off.

Roadmap revised 2026-11-23 at the user's request (twice): structural-physics detail zone added as
Phase 5 (hybrid: full physics near the camera and path, calibrated component model elsewhere); component houses added before impacts;
building types and settlement-type city generation split into their own phases; performance
moved ahead of large cities.

Roadmap revised 2026-11-24 at the user's request: storm structure (parent supercell, clouds,
hook echo, supercell types) added as Phase 7, after impacts and ahead of performance so the
Phase 9 pass profiles the volumetric clouds. Rain and hail moved there from visual polish,
since precipitation is what separates the supercell types. Later phases renumbered.

Roadmap revised 2026-11-25 at the user's request: multi-vortex mode (suction vortices, planned
in Spec 01 as WIND-2x) added to Phase 7, alongside the tornado lifecycle.

Roadmap revised 2026-11-25 at the user's request: the structure lab rebuilt on the real sim
(Spec 13) added to Phase 6; richer houses (Spec 14) and trees (Spec 15) added as Phase 7, so
the lab can show them at full detail. Trees moved there from building types. Later phases
renumbered (storm structure is now Phase 8).

Roadmap revised 2026-11-26 at the user's request: a storm report (Spec 16) added as Phase 7,
right after impacts, so every later phase writes its results into the report. Later phases
renumbered (richer houses and trees is now Phase 8, storm structure Phase 9).

Roadmap revised 2026-11-26 at the user's request: terrain from the town (Spec 17) added as
Phase 7, ahead of the storm report, so roughness follows building density in every later
phase and the report rates damage over the terrain it happened on. Per-zone roughness moved
here from city generation. Later phases renumbered (storm report is now Phase 8).

Roadmap revised 2026-12-09 at the user's request: storm structure moved ahead of richer houses
and trees as Phase 9, built from the Phase 10 proof of concept (its working code is moved into
the sim, not rewritten). Its scope is what the proof of concept built; the storm steering the
tornado, damaging RFD winds near the ground and multi-vortex mode became their own phase
(Phase 11). Richer houses and trees is now Phase 10; later phases renumbered (building types 12,
performance 13, city generation 14, visual polish 15, saved runs 16).

Roadmap revised 2026-12-09 at the user's request: a mobile-friendly phase (phones and tablets,
every feature reachable, scaled down on weaker devices) added as Phase 10, after storm
structure. Later phases renumbered (richer houses and trees 11, storm-driven tornado 12,
building types 13, performance 14, city generation 15, visual polish 16, saved runs 17).

Roadmap revised 2026-12-09 at the user's request: debris lofting added to Phase 12 (storm-driven
tornado). Pieces above the cloud base are now removed (Spec 04, DEB-09), so the radar's debris
signature can't grow above it or spread downstream with the storm (Phase 9 validation, BL-038).

Roadmap revised 2026-12-23 at the user's request. Phase 14 now covers the physics engine as well as the frame rate, with
a draft plan. New phases: highways and overpasses (16, after the city generator that lays the highways), more buildings and
structures (17) and sound (19, after the camera modes that decide where it is heard from). Swaying trees and objects join
visual polish; barns and silos are built with the rural settlements in Phase 15. Later phases renumbered (visual polish is now Phase 18, saved runs 20).

Roadmap revised 2026-12-27 at the user's request: a wind balance phase added as Phase 15, directly after performance, so that
the city generator's barns, silos and larger towns, and the overpasses after them, are built on the corrected wind and calibrated
once. Later phases renumbered (city generation is now Phase 16, highways and overpasses 17, more buildings and structures 18,
visual polish 19, sound 20, saved runs 21). The notes above keep the numbers of their own dates.

Roadmap revised 2026-12-31 at the user's request: a new look for the trees and for every building type added as Phase 17, directly after
city generation, so that the structures of the phases after it are drawn in it from the start. Swaying trees moved there from visual polish.
Later phases renumbered (highways and overpasses is now Phase 18, more buildings and structures 19, visual polish 20, sound 21, saved runs 22).

## Notes for later phases

Collected before their specs are written.

### Phase 15 — wind balance

- **What is wrong.** The inflow and the updraft are set separately (Spec 01, Simplifications), so the air going in and the air going
  up don't match. Air in divided by air up, within three core radii, should be 1. For the presets, as a single vortex over open
  ground, it is EF0 1.18, EF1 0.73, EF2 0.53, EF3 0.38, EF4 0.44, the wide EF4 0.22 and EF5 0.19 (measured 2026-12-27). The wide,
  violent tornadoes are the furthest off, because the updraft's flow grows with the square of the core radius and the inflow's only
  with the radius. In a two-celled tornado the air sinking in the eye has nowhere to go: at the ground the wind still blows inward
  there.
- **What it affects:** debris lofting, the eye and the radar signature. Wind damage to houses hardly depends on it, since the
  vertical wind at roof height is only 1 to 4 m/s in the EF presets.
- **The inflow's strength and depth have no cited source** (half the swirl, fading over 50 m). Those come first, from published
  measurements: the updraft follows from them.
- **Order:** the inflow figures; tests for air in against air up, the wind profile and the pressure; the updraft calculated from the
  inflow, with outflow in the eye, in the wind field and where the storm takes over at the cloud base together; then lofting, the radar
  signature and damage rechecked, with an EF4 before and after as the demo.
- **To settle in the spec:** the core updraft setting also decides when a tornado turns two-celled or splits into suction vortices
  (the swirl ratio), so it needs a new meaning once the updraft is calculated.
- **What already fits and should stay:** the wind's change with height near the ground agrees with the radar-based tornado profile
  in ASCE 7-22, and the 3-second gust basis is what the EF scale is calibrated to.
- **Cost:** the wind is looked up for every building, tree and piece of debris, and Phase 14 left almost no room: the sim's worker and
  the heavy engine take 3.8 to 4.0 of their 4 ms in the mixed town.

### Phase 17 — new look for trees and buildings

- **What the user decided:** the trees go in after Phase 16 (2026-12-30), and the new look is for every building, not only houses (2026-12-31).
- **Drawing only** (the user, 2026-12-30). No new bodies, no work per physics step, and storms do the same damage, to the last bit (`npm run same`).
  Flying leaves and limbs keep the amounts the sim sheds today; torn scraps of siding and shingles are drawn, never simulated.
- **Trees: ready.** The user has settled how they look: leaf pieces whole to 90 m and gone by 150 m, a fade into the simple shape from 200 m,
  trunks and limbs that swing, distant trees that sway and lighten with the gusts. On Low, fewer and larger leaf pieces near the camera.
- **Houses: sample seen, "looks good"** (2026-12-30): surfaces, torn edges, peeling, breaking windows, flying scraps. Two findings to keep: damage must
  not stop at a neat section edge, and nothing may change suddenly with distance.
- **Every other type needs its sample first:** apartments, mobile homes, shops and malls, big-box stores, offices and high-rises, schools, hospitals,
  churches, warehouses and metal buildings, and Phase 16's barns, bins and silos. Grouped by what they are made of (wood and siding, brick and
  block, concrete, sheet metal, glass fronts, flat roofs), so that one sample settles several types. The user sees each group before it goes in.
- **Order:** trees, houses, then one group at a time. The samples' code is kept on local branches (`poc/tree-look`, `poc/building-look`, not
  pushed) and is moved in by the usual rules: specs first (Spec 15 still says "no added sway"), then tests.
- **Cost, to be bought back or accepted by the user** (rule 9). Measured on an Apple M5, on High: trees add about 3 ms a frame right among the thickest
  trees, 1.2 ms in a neighborhood just hit, and save a little in a street or from far away. Houses, some 50 within 120 m, add 0.2 to 0.45 ms
  untouched and about 0.7 ms wrecked. Other types aren't measured. Working out the scraps' paths takes 0.1 to 0.3 s a house at once, so
  that has to be spread out or moved to the graphics card.
- **Not in it so far:** poles, vehicles and the ground.

### Phase 18 — highways and overpasses

- **Why its own phase, after city generation:** an overpass needs a highway to cross, and today every street is the same local street on flat
  ground. The wind under a bridge is also a model of its own: the sim's wind has no speed-up or shelter around any single
  structure (Spec 01).
- **The "wind tunnel effect" is disputed.** The NWS says the narrow passage *might* speed the wind up, and that how much isn't
  known ([NWS Norman](https://www.weather.gov/oun/safety-overpass), after 3 May 1999, when three people died at three
  overpasses). The one direct test found, a 1:217 model in a wind tunnel, saw no such effect: the wind
  under the deck was close to the free wind, so there was little shelter either
  ([Meyer & Ensign 2021](https://pubs.aip.org/aip/pof/article-abstract/33/10/107116/1065294/Tornado-strength-winds-interacting-with-a-highway?redirectedFrom=fulltext),
  read in summaries only so far). The spec starts by reading that paper in full, and whether its model had the sloping
  abutments people climbed in 1999. The sim shows what the evidence supports, not a built-in speed-up.
- **What makes an overpass deadly either way,** and worth showing: little shelter from the wind (the test above); debris driven through and piled up under it;
  a wind that turns by nearly 180° as the vortex passes, so the sheltered side becomes the exposed one; and cars stopped
  underneath that block the road (the last three from the NWS page).
- Cars are parked or stopped, as now (Spec 23); moving traffic would be a separate decision.

### Phase 19 — add-ons to pick from

DI is the EF scale's damage indicator number. The sim has none of these yet.

| Group | Candidates |
|---|---|
| Roadside | gas stations with canopies (DI 22), fast food and small shops (DI 8), small offices and bank branches (DI 9), motels (DI 6, 7), car dealers and repair shops (DI 13, 14), light poles and flagpoles (DI 26), billboards |
| Farm | center-pivot irrigation (barns and silos are in Phase 16) |
| Utilities | radio and cell towers (DI 25), steel transmission towers (DI 24's upper rows), water towers, substations and the power outage that follows |
| Large structures | parking garages, stadium, trains and rail yards |

The roadside group comes first, since it goes with Phase 18's highways. Barns and grain silos moved to Phase 16, whose rural
settlements need them (both agreed with the user, 2026-12-23).

### Phase 20 — sway

The user is happy with a visual effect here, not strictly physics (2026-12-23). For wires, signs and fences; the trees' part is in Phase 17.
The sim's wind is a 3-second gust with no faster turbulence (Spec 01), so the flutter is added for looks, scaled by that wind. It is
drawn only, on the GPU, and changes no damage.

### Phase 21 — sound

Loudness and timing come from the sim: distance and wind for the roar, the recorded hits for impacts and glass, lightning for thunder, with the
delay of sound over distance. Needs a mute and a volume control, off until the user turns it on (browsers
block sound before a click), and a limit on how many sounds play at once.
