# Phase 13 — Building Types

Status: In progress. Started 2026-12-21 on branch `phase-13-building-types`; Specs 22 and 05
approved 2026-12-21, Spec 23 a draft until slice D.

## Goal

A town with more than houses in it. Mobile homes, apartments, shops, schools, offices, hospitals,
churches, warehouses and towers each fail in their own way at their own winds and are rated on their
own EF-scale damage indicator. The app opens on a small city that has all of them; power poles go
down in rows, and parked vehicles slide, tip and fly.

## Scope decisions (user, 2026-12-21)

- **Town:** the app opens on a mixed town, planned by hand. The houses-only town stays selectable,
  so the benchmark and the house calibration stay comparable. Generated cities come in Phase 15.
- **Skyline:** a small city. A few blocks of 2–5 story buildings, a few mid-rises, and one or two
  towers over 20 stories.
- **Detail:** houses only. The new types break part by part, not nail by nail; a detail spot there
  takes only its houses to full detail.
- **Two-story homes** (added by the user later that day): among the mixed town's houses, rated as
  houses (DI 2), built in slice B.
- **Phase 12 validation:** continues in its own worktree, on the signed-off Phase 12 code, while
  this phase changes `src/core/damage`, `src/config/buildings.ts`, `src/sim/city.ts` and
  `src/render`.

Vehicles are parked only, no traffic (Claude's default; not yet put to the user).

## Specs touched

- [22 — Building types](../specs/22-building-types.md) v1.1: new (BLDG-01 to BLDG-21)
- [23 — Power poles and vehicles](../specs/23-poles-and-vehicles.md) v0.1: new, draft (UTIL-01 to
  UTIL-04, VEH-01 to VEH-05)
- [05 — City](../specs/05-city.md) v1.1: the mixed town (CITY-05 to CITY-10)
- To come with the slices that need them: 04 (their debris), 06 (drawing), 07 (town control,
  inspector), 08 (mirror), 10 (hits on flat-roofed blocks), 13 (lab), 16 (more than one damage
  indicator), 17 (pavement, displacement height)

## Slices

- **A — Box buildings:** the bay-and-cell framework, the damage tables, and strip malls, big-box
  stores, warehouses and metal buildings, calibrated.
  - A1: loads, failures and DOD in `src/core/structures` (BLDG-01 to BLDG-08, BLDG-10, BLDG-11,
    BLDG-16, BLDG-20)
  - A2: the mixed town and the sim: placement, wind sampling, roughness, the Town control (CITY-05
    to CITY-09, BLDG-14); calibration at the town's sites (BLDG-09)
  - A3: debris from and against them (BLDG-12, BLDG-13)
  - A4: drawing, inspector, report and lab
  - Demo: an EF3 and an EF4 over the shopping strip and the industrial edge; a big box in the lab.
- **B — Light and masonry types:** mobile homes, two-story homes, apartments, the elementary school,
  churches (BLDG-17, BLDG-19, BLDG-21, CITY-10). Demo: an EF2 through the mobile home park, an EF4 over the school.
- **C — Framed buildings:** low-, mid- and high-rise, hospital, high school, shopping mall
  (BLDG-18); displacement height downtown. Demo: an EF4 through downtown.
- **D — Poles and vehicles:** Spec 23, its open sources settled first. Demo: poles down along a
  street, cars out of a parking lot.
- **P — Profiling:** the bench scenes and the mixed-town pass (BLDG-15); before/after below.
- **E — Validation and demo:** the validation tests, `verify:fast`, the demo checklist.

Each slice ends with one `npm run bench:ab` against its start commit (CLAUDE.md rule 9). Expected
costs (to confirm): both bench scenes unchanged, since they stay in the houses-only town; the mixed
town within 10% of it. The largest risk is slice D's vehicles in the heavy-debris budget.

The trace lists criteria of unbuilt slices as missing until they are built; it must be clean at the
preliminary gate.

## Demo checklist

Filled in as slices land.

## Exit criteria

### Preliminary

- [x] Scope agreed (user, 2026-12-21); Specs 22 and 05 approved
- [ ] Spec 23 approved, its open sources settled
- [ ] Slice A: BLDG-01 to BLDG-14, BLDG-16, BLDG-20 and CITY-05 to CITY-09 pass; demo reviewed
- [ ] Slice B: BLDG-17, BLDG-19, BLDG-21, CITY-10, and BLDG-09 for its types pass; demo reviewed
- [ ] Slice C: BLDG-18, and BLDG-09 for its types pass; demo reviewed
- [ ] Slice D: UTIL-01 to UTIL-04, VEH-01 to VEH-05 pass; demo reviewed
- [ ] BLDG-15 passes; every slice within 10% on both bench scenes and within Spec 18's budgets, or
      the cost accepted by the user
- [ ] Profiling slice done, before/after recorded
- [ ] `npm run verify:fast` passes; README updated; retro and simplifications note written
- [ ] User's preliminary sign-off; tag `phase-13-prelim`; pull request into `main`

### Final

- [ ] Validation run in its own session (`validate-phase-13`): BLDG-09, BLDG-15, UTIL-03, VEH-03 and
      `npm run verify`; findings in `docs/backlog.md`
- [ ] Every backlog item from the phase decided by the user; "fix" items fixed
- [ ] User's final sign-off; tag `phase-13-done`; README status updated

## Slice notes

None yet.
