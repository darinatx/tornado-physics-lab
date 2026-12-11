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
  pass-through, cost (HSE-13, TREE-10); decide the town detail zone's level. Starts from the
  slice A check below (user's call, 2026-12-10): level 2 reaches DOD 3–4 and 7 8–11% early
  (truss heels at 93 mph vs 103 for rafters; wall frames down 8 mph sooner) and DOD 10 12% late
  (brick rubble on the slab).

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

## Slice notes

### Slice A — components (2026-12-10)

Built: Spec 14's trusses, porch, chimney, brick veneer, gutters and downspouts, condenser and
fence as members in the detailed model (level 2: the lab's houses); the same parts as Spec 03
components with engineering capacities and Spec 04 debris kinds in the component model. HSE-01
to HSE-05 and HSE-14 pass (`tests/unit/house-detail.test.ts`); DMG-09 and DMG-16 pass
unchanged. Specs: 14 v1.1, 03 v2.7, 04 v2.9, 09 v0.20.

What the tests found (fixed in the slice, recorded in Spec 14 v1.1):
- A freed veneer panel stood on nothing (it hung 0.3 m above grade) and then couldn't fall:
  its top was wedged against the soffit. Veneer now runs to grade on the footing ledge and
  stops under the soffit, and downspouts are strapped to the brick.
- Resting pieces woke only to lift or slide; a tall, thin piece tips over long before either.
  Spec 09 v0.20 adds the overturning check (pre-filtered to pieces tall enough to tip).
- A porch that lost its posts hung off its ledger nails in shear indefinitely; the ledger
  now pries off as a cantilever.
- Chimney: 0.9 m above the ridge it holds about 21 kN laterally, so it practically never
  cracks while the roof stands (~220 m/s); once the house is open the whole stack cracks at
  its base at ~38 m/s. This matches survey photos of chimneys standing in roofless houses.
- Two older lab tests assumed vinyl siding (IMP-23 now pins level 1; LAB-09 runs at 100 mph,
  where a level 2 house still carries load after a second).

Benchmark (physics changed, as expected: town houses now carry the new parts):
`ef4-town` 8.95 ms per step (8.44 at the end of Phase 10, +6%: damage +0.26 ms from the new
parts' checks and fences failing at lower winds, debris +0.38 ms from their pieces; heavy
−0.9 ms); `detail-core` 57.49 ms, inside Phase 10's spread for unchanged physics (55.0 to
60.2). The first run had `detail-core` at 58.8 with the overturning check on every resting
piece; pre-filtering to pieces that can tip brought it to 57.5. The flags are against the
November baseline, as in Phase 10. Baseline not updated.

DI 2 check of level 2 (demo follow-up, 2026-12-10): `DETAIL_LEVEL=2 npx tsx
scripts/validate-detail.ts 128 400 8` against the same sample at level 1 (Kaplan–Meier median
peak wind at first reaching each DOD, % off DI 2's expected value):

| DOD | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| level 1 | −4 | −5 | −1 | +2 | −4 | −4 | +1 | +3 | −1 | −6 |
| level 2 | −2 | −4 | **−11** | −9 | −4 | −5 | −8 | +3 | −2 | **+12** |

DOD 8 and 9 sit on DI 2 at both levels. Level 2 reaches DOD 3–4 and 7 early: its truss heels go
at 93 mph against 103 for level 1's rafters, and all wall frames are down at 136 mph against
144. DOD 10 comes late because brick and chimney rubble stays on the slab. STR-24 (±10%) would
fail at level 2 on DOD 3 and 10.

Not yet: the town detail zone stays level 1 (`DETAIL.level`) until slice D measures level 2's
cost; component capacities are calibrated against the detailed level 2 house in slice D
(HSE-10).
