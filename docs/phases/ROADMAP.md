# Roadmap

Each phase ends at a gate: every exit criterion is checked, `npm run verify` passes, the user
signs off, and the commit is tagged `phase-N-done`. See [CLAUDE.md](../../CLAUDE.md) for the loop.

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
| 12 | **Storm-driven tornado:** the storm steers the tornado (track and life cycle from the storm: formation, mature, rope-out on occlusion), damaging RFD winds near the ground, multi-vortex mode (suction vortices orbiting the core at high swirl ratio), and debris lofting: the storm's winds carry the debris up into the storm and downstream instead of removing it at the cloud base (replaces DEB-09), so a large tornado's debris signature on the radar grows and spreads as real ones do (BL-038) | 01, 04, 06, 07, 08, 11, 16, 18, 19, 20 | Preliminary sign-off (2026-12-21) |
| 13 | **Building types** from the EF scale's damage indicators: apartments, mobile homes, schools, strip malls, big-box stores, shopping malls, low/mid/high-rise offices and skyscrapers, hospitals, churches, warehouses, metal buildings, each failing in its own way and rated on its own indicator; power poles and parked vehicles; a mixed town (a small city with all of them, with streets, curbs and driveways) as the app's default until Phase 15 generates cities. The detail zone stays houses-only | 02, 03, 04, 05, 06, 07, 10, 13, 15, 16, 17, 19, 22, 23 | In progress |
| 14 | Performance: level of detail for distant buildings, volumetric-cloud cost (the storm layer's GPU share, BL-033 to BL-035, deferred from Phase 9), profiling, 60 fps check (deferred from Phase 1), detail-zone core passage at real time (deferred from Phase 5) | all | Not started |
| 15 | City generation by settlement type (rural, small town, medium city, large metro, major metro): road networks with seeded town and street names (used by the storm report), zoning, building mix and density; terrain roughness follows from the generated layout (Phase 7) | 05 | Not started |
| 16 | Visual polish: camera modes (chase, street level), damage-path map, more instruments | 06, 07 | Not started |
| 17 | Saved runs and replay, scenario presets | 07, 08 | Not started |

Status values: Not started → Spec review → Ready to build → In progress → Gate review → Done.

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
