# Phase 11 — Richer Houses and Trees

Status: Ready to build (specs approved 2026-12-10; drafted 2026-11-25; renumbered from Phase 7, then Phase 8, on 2026-11-26, then Phase 9; Phase 10 on 2026-12-09, when storm structure moved ahead of it; Phase 11 later that day, when the mobile phase was added)

## Goal

Houses that look and fail like furnished real houses: truss roofs, porches, chimneys, brick
veneer, gutters, fences and condensers, and the contents inside (cabinets, appliances,
furniture, mattresses, and the boxes of small contents that fill the rooms). Trees on every
lot, along streets and in the open country around town (shelterbelts, farmstead groves) that
lose limbs, snap and uproot, fall on houses, record the wind in their fall pattern, and make
the ground rougher where they stand. In the lab at full detail, in the town's detail zone
when the budget allows, and as matching debris in the component model everywhere else.

## Slices

- **A — Components:** Spec 14 structural components (trusses, porch, chimney, brick veneer,
  gutters, condenser, fence) in the detailed model; the matching Spec 03 parts and Spec 04
  debris in the component model. Demo: the lab, EF2–EF3 passes, porch and chimney first.
- **B — Contents:** Spec 14 contents room by room; contents and fines as town debris. Demo:
  the lab with cutaway; furniture sliding and mattresses flying once walls open.
- **C — Trees:** Spec 15 in the town, the open country, the detail zone and the lab; trees as
  roughness (Spec 17 v1.2). Demo: a town pass with the treefall pattern; trees on houses in
  the lab.
- **D — Validation and cost:** DI 2 at level 2 (HSE-09), DI 27/28 (TREE-04), Virot (TREE-05),
  alignment (HSE-10) and the Phase 4 calibration rerun with the treed roughness, zero
  pass-through, cost (HSE-13, TREE-10); decide the town detail zone's level.

## Scope decisions (user, 2026-12-10)

- House additions as drafted; no sheds, trampolines, playsets, mailboxes or hoops.
- Trees in yards, along streets and in the open country around town.
- Low quality tiers draw trees and contents with simpler shapes; the physics is the same.

## Specs touched

- [14 — House detail level 2](../specs/14-house-detail.md): v1.0 approved (HSE-01 to HSE-14)
- [15 — Trees](../specs/15-trees.md): v1.0 approved (TREE-01 to TREE-11)
- [09 — Structure](../specs/09-structure.md): detail levels, new member kinds
- [03 — Damage](../specs/03-damage.md), [04 — Debris](../specs/04-debris.md): new parts, kinds and fines
- [05 — City](../specs/05-city.md): tree placement
- [06 — Rendering](../specs/06-rendering.md): contents, brick, trees
- [17 — Terrain](../specs/17-terrain.md): trees as roughness (v1.2, approved)
- [21 — Mobile](../specs/21-mobile.md): tier drawing for trees and contents

## Exit criteria (whole phase)

- [x] Specs 14 and 15 approved (scope agreed by the user 2026-12-10; every *to source* value sourced)
- [ ] Slice A: HSE-01 to HSE-05, HSE-14 pass; demo reviewed by the user
- [ ] Slice B: HSE-06 to HSE-08, HSE-11 pass; demo reviewed
- [ ] Slice C: TREE-01 to TREE-03, TREE-06 to TREE-11 pass; demo reviewed
- [ ] Slice D: HSE-09, HSE-10, HSE-12, HSE-13, TREE-04, TREE-05 pass; town detail-zone level decided by measurement
- [ ] All tests pass; `npm run verify` passes
- [ ] Specs updated, simplifications note and retro written
- [ ] Benchmark at the end of every slice (rule 9); profiling slice before the preliminary gate
- [ ] Preliminary sign-off (`phase-11-prelim`); validation in its own session; final sign-off (`phase-11-done`)
