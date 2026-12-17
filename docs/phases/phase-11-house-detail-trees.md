# Phase 11 — Richer Houses and Trees

Status: Done. Preliminary sign-off 2026-12-16 (tag `phase-11-prelim`); final sign-off 2026-12-17
(tag `phase-11-done`), with its backlog items (BL-045 to BL-061, BL-048 fixed) deferred. Slices A
to D built, profiled and demoed, with the demo follow-ups (the storm at High, tree damage). (Specs approved 2026-12-10; drafted 2026-11-25; renumbered from Phase 7, then Phase 8, on 2026-11-26, then Phase 9; Phase 10 on 2026-12-09, when storm structure moved ahead of it; Phase 11 later that day, when the mobile phase was added)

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
- **P — Performance (added 2026-12-11, the user: "performance a top priority"):** before
  trees, which add cost. Spec 18 v1.2's budgets and A/B run; the cheap, large wins the profile
  of the bench scenes finds, each confirmed by `bench:ab` and changing no physics results beyond
  what its spec records. Structural work (the town's physics in workers, render LOD) stays in
  the performance phase unless the profile says otherwise.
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
- [x] Slice A: HSE-01 to HSE-05, HSE-14 pass; demo reviewed by the user (2026-12-16)
- [x] Slice B: HSE-06 to HSE-08, HSE-11 pass; demo reviewed (2026-12-11)
- [x] Slice P: BENCH-06, BENCH-07 pass; profile and wins recorded with before/after numbers
- [x] Slice C: TREE-01 to TREE-03, TREE-06 to TREE-11 pass; demo reviewed (2026-12-16; tree
      damage drawn from it, Spec 15 v1.8)
- [x] Slice D: HSE-09, HSE-10, HSE-12, HSE-13, TREE-04, TREE-05 pass; town detail-zone level decided by measurement
      (HSE-09's DOD 10 is 2–3% high on a small sample: BL-050, for the final gate; the zone stays at
      level 1, the user's choice)
- [x] `npm run verify:fast` passes (374 unit tests, trace 361 criteria); `npm run verify` (the
      validation tests, which don't block this gate) runs in the validation session
- [x] Specs updated, simplifications note and retro written
- [x] Benchmark at the end of every slice (rule 9); profiling slice before the preliminary gate
- [x] User preliminary sign-off (2026-12-16); tag `phase-11-prelim`; pull request into `main`
- [x] Validation in its own session (`validate-phase-11`, PR #41); every Phase 11 backlog item
      decided (2026-12-17: BL-048 fixed in slice D; BL-045 to BL-061 otherwise deferred, parked in
      `docs/backlog.md`)
- [x] User's final sign-off; tag `phase-11-done` on `main` (2026-12-17)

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

### Slice B — contents (2026-12-11)

Built: Spec 14's contents room by room. In the detailed model each item is a member
(`src/core/structure/contents.ts` draws the inventory, `furnish.ts` places it): cabinets,
vanity, tub and water heater screwed or strapped to the studs behind them, the toilet bolted
to the slab, everything else resting by friction, boxes of small contents filling each room to
its surveyed mass. In the component model the same inventory is a new Spec 03 part in groups;
in the debris field, contents kinds and fines, with boxes opening into fines on a hard landing
(both models; detail-zone boxes reach the town field at the result cutoff, like town hits).
HSE-06, HSE-07, HSE-08 and HSE-11 pass; 334 unit tests pass. Specs: 14 v1.3, 03 v2.9, 04 v2.10.

What the tests found (fixed in the slice, recorded in Spec 14 v1.3):
- With Spec 09's interior-wall shelter (30% reach) the bathroom's small boxes left at DOD 7
  winds. The small interior room now passes 5% of the wind while two of its walls stand.
- At 160 kg/m³ a house had ~400 boxes; packed goods run 200–300, so 250 (~250 boxes).
- A house turned 2° off the wind loads a square item on two faces, as it should (the drag is
  per item axis); the test now aims its wind at the item.

Benchmark (**flagged**, physics changed: town houses now carry and release their contents).
Measured against the slice's start commit (dfd7cff) on the same machine the same day, to
separate this slice from machine drift:

| scene | dfd7cff | slice B | change |
|---|---|---|---|
| `ef4-town` total | 8.84 | 11.36 | **+28%** (damage +0.40, debris +0.93, heavy +1.09) |
| `detail-core` total | 57.94 | 67.87 | **+17%** (detail +8.72, debris +0.60) |

Causes: in `ef4-town`, the contents' heavy items (refrigerators, washers, dressers, bookcases,
the cast-iron tubs) are new rigid bodies in the heavy-debris world, and every house releases
about ten more pieces; in `detail-core`, the detail section itself is slower while the zone's
houses are still level 1 (no contents), so the cost comes from the town's contents debris
hitting the detailed houses and breaking more of them (not yet confirmed by a profile).
Fixed in the slice: contents aren't checked until a wall panel is down, and each group spawns
one piece instead of two (−0.2 and −0.8 ms). The rest goes to the profiling pass before the
preliminary gate (candidates: contents' heavy pieces as point pieces once at rest, fewer
content groups per house). Baseline not updated.

Demo follow-up (2026-12-11, Spec 14 v1.4): the user saw houses full of boxes. Small goods now
ride in storage furniture (pantries, bookcases, hutches, chests, desks, closet rods) and spill
as fines on a hard impact, in the detailed model, the town field and the heavy-debris world;
boxes only in the garage. Found on the way: a spill launched mid-step left a hole in the debris
list (fixed: fines join at the step's end).

- IMP-01 now fails: a roof section of house #1900 "out through" its own roof at 4.13 s, after
  the house's anchorage failed at 4.0 s and it jumped 2 m onto its fallen sections. That is
  BL-032's first mechanism (open, decided "fix"); the changed debris made the 6 s check reach
  it. Not fixed here (its own branch).
- TERR-13 (`windAt` field/class cost ratio, limit 1.6) sits at the limit on this machine today:
  1.60–1.62 here, passing at dfd7cff; this change doesn't touch `windAt`.
- Benchmark, on a heavily loaded machine (the run took 34 min against 11): `ef4-town` 13.65 ms
  (dfd7cff 8.84, v1.3 11.36; damage +0.4, debris +0.9 against v1.3: the spilled fines are many
  more light pieces in flight), `detail-core` 57.87 (dfd7cff 57.94, v1.3 67.87). To be rerun
  on a quiet machine before the profiling pass.

Slice B closed (2026-12-11): demo reviewed. Benchmark rerun on a quiet machine: `ef4-town` 8.96 ms
(dfd7cff 8.84), `detail-core` 58.40 (dfd7cff 57.94): the earlier +54% was the loaded machine.
IMP-01 (BL-032) still fails, awaiting its own branch; TERR-13 passes on the quiet machine.

### Slice P — performance (2026-12-11)

Rules (CLAUDE.md rule 9, Spec 18 v1.2): a slowdown is fixed in its slice unless the user
accepts it; budgets per thread; `npm run bench:ab` for a slice's cost.

Found first: the bench ran under `tsx`, whose `keepNames` wraps every closure created in a hot
loop in a `__name` call, which the app's Vite build doesn't do. Bundled like the app, `ef4-town`
is 7.06 ms per step, not 9.35 (same fingerprint). The bench now runs bundles.

Where the time goes (bundled, Apple M5, ms per 1/120 s step):

| scene | main (damage + debris + other) | heavy | detail |
|---|---|---|---|
| `ef4-town` | 3.53 (budget 1.5: 2.4× over) | 3.36 (budget 4) | – |
| `detail-core` | 3.62 | 1.83 | 45.4 (budget 4: 11× over) |

Profile, `ef4-town` main thread: damage 1.6 ms (debris spawning ~30% of it, the house load
checks the rest), debris 1.7 ms (hit tests against houses ~35%, wind ~10%, floors ~10%).
`detail-core` detail section: light pieces' shape casts ~35%, the Rapier step ~30%, wind on
members ~10%, loads ~7%.

Done:
- Spec 04 v2.11 (DEB-33): a damage pass lists the pool's resting pieces once instead of
  scanning the pool twice per new piece. Same fingerprint; damage 1.59 → 1.46 ms.
- Spec 08 v1.11 (SIM-11 to SIM-14): the whole sim runs in a worker; the main thread draws from
  a mirror (the same town built from the seed, updated by what changed each frame). The heavy
  and detail workers are started by the sim worker. Reports and debris recordings are built
  there. Physics unchanged: the mirror equals the sim after an EF4 core pass (SIM-11), and the
  host fed the same advances as one thread ends in the same state (SIM-12).
  Measured in the browser (dev build, Apple M5, EF4 preset through the town's 4,310 houses):

  | | before (one thread) | after |
  |---|---|---|
  | main thread, physics per 60 fps frame | ~7 ms (3.5 ms per step × 2) | 0 |
  | main thread, applying the sim's frame | – | 0.5 ms median, 1.0 ms 95th pct. (+ ~0.35/1.2 ms decoding the message) |
  | sim speed at the core, fed as fast as it goes | – | 2.4× real time; 1.2× with a 30-house detail zone |
  | storm report | built on the main thread (blocked a frame) | built in the worker, 240 ms, asynchronous |

  Spec 18 v1.3: the main-thread budget group becomes the sim worker's (4 ms per step);
  `ef4-town`'s sim group, 3.5 ms, is now within budget. The main thread's frame-applying cost
  is checked in the browser against 3 ms a frame.

Detail zone (`detail-core`, 54.5 ms per step against a 4 ms budget: 13.6× over). Counted per
1/120 s step: each detailed house carries ~320 light pieces and ~7,100 of the zone's are moving
at any step. Light pieces cost 36 of the zone's 57 ms (swept-box casts 10 ms, overlap checks
8 ms, flight 14 ms); the Rapier step ~15 ms; wind on members 8 ms; loads 5 ms. 86% of the moving
light pieces are in the air far from their own house (median 116 m), still stepped and swept
by the detail engine against stand-ins of the town's houses.
- Exact fixes (no string keys per query, cheapest test first in `ensureTown`): same
  fingerprint, −1% (noise on a busy machine). Kept; they cost nothing.
- Open: hand far-flung light pieces to the town debris field (estimated −35 to −55% of the
  zone), fewer detailed houses (user's call), or both.
- Done (user's choice, both): far light pieces go to the town's debris field, one in 8 standing
  for 8, caught up through the 0.25 s lead with the tornado of each missed step (Spec 09 v0.22,
  STR-38/39; Spec 04 v2.12, DEB-34), and the zone takes 12 houses (STR-40). bench:ab against
  0d5879e (busy machine, load 2.6–5.6): `detail-core` 60.2 → 15.4 ms per step, its detail
  section 53.8 → 10.2 (−81%; 2.6× its 4 ms budget, spread over the detail workers in the app);
  sim worker 3.4 of 4 ms; `ef4-town` same fingerprint (68ded180), no section slower. In the app
  (dev build): 12 houses torn apart, pieces handed off, no console errors. Baseline re-saved:
  `detail-core` now runs 12 houses (Spec 18 v1.4).

### Slice C — trees, part 1: placement, loads, failure, roughness, view (2026-12-14)

Built (Spec 15 v1.1, Spec 17 v1.4): the town's trees on its lots and streets and in the open
country (`src/sim/trees.ts`; ~22,000 on seed 1: 12,200 yard, 2,600 street, 6,600 shelterbelt,
800 grove), each lot from its own stream; the tree model (`src/core/trees`: allometry, wood,
ForestGALES crown drag, closed-form stem drag on the Spec 01 profile, deflection and P-Δ, σ(z)
up the stem, the four damage modes); the trees in the sim's damage step (`TreeStand`, after the
houses), in the roughness field, in the worker-to-view mirror, and drawn (`src/render/trees.ts`:
low-poly, leaning by the computed deflection, failed trees toppling about the root plate or the
break). TREE-01, 02, 03, 06, 09, 10 and 11 pass (`tests/unit/trees.test.ts`).

What the build found (recorded in Spec 15 v1.1 and Spec 17 v1.4):
- Spec 17 v1.2's frontal-only trees read the treed town at z₀ 1.0–1.4 m and the farmland at
  0.5–0.7 m. With Kent et al.'s (2017) porous plan area the town reads ~0.7 m, inside the
  published 0.3–0.8 m for low-density residential with trees (TREE-11's band, from v1.0's
  guessed 0.3–0.5). A quarter of the field edges with shelterbelts put a belt in nearly every
  200 m window; a tenth (one every ~600 m, as on Plains farms) reads farmland with windbreaks.
- Failure winds at the crown centre: hardwoods 40–66 m/s, pines 30–39 m/s; mostly uprooting.
  P-Δ adds 1–6% at failure. TREE-04/05 (validation) will place these against DI 27/28 and Virot.
- An EF4 with R_max 300 m has ~16,700 trees within its damage range: checking each every step
  cost 4.9 ms per damage step. A tree is now checked only when the wind could have reached its
  next threshold (a bound on how fast the wind at a point can rise), with the same results as
  checking all (TREE-10): 1.8 ms.
- Two tests assumed a treeless town: INST-12 (now `trees: false`, as it checks the report
  against the engine) and TERR-08 (a flattened neighborhood now has its trees down too).

Benchmark, `bench:ab` against the slice's start (9f53d82), same machine (load 1.1–2.7), physics
changed (the trees' roughness slows the town's near-ground wind):

| scene | 9f53d82 | slice C | change |
|---|---|---|---|
| `ef4-town` total | 6.79 | 6.21 | −8% (damage +0.31 from the trees; heavy −0.89, fewer houses fail) |
| `detail-core` total | 14.94 | 17.44 | **+17%** (detail +2.45) |

`detail-core`'s detail section is slower because of the physics, not tree code (the detail
engine has no trees yet): with the trees' roughness its 12 houses end less destroyed (DOD 7–9
where they reached 9–10) and keep more loaded joints and contacts live. Same scene, this tree,
trees off against on: detail 10.3 → 13.1 ms. Flagged for the user (rule 9). Baseline not
updated.

**Buying it back (the user: "Buy it back first").** Profiled `detail-core` with trees off and
on. With the trees about 40% more light pieces stay in the zone (2.1 M piece-steps against
1.55 M), and each one's step paid more for Rapier's JS wrappers than for the geometry. Changes,
none of which changes a result (fingerprints `a90d7a95` and `6ff20b26` unchanged in every run):
- Light-piece sweeps and overlap tests (`castLight`, `overlappingFixed`, `overlapsFixed`,
  `lightSupported`, the push-out's contact normal, `keepLightBodiesClear`) call Rapier's raw
  query interface with reused position vectors, one cached raw box per piece size, and no
  per-candidate filter callback. The same wasm queries, without allocating and freeing four
  wasm objects and wrapping the results on every call (micro-test: 3.7 → 2.9 µs per sweep,
  0.67 → 0.37 µs per overlap, identical hits).
- `onlyFixedContacts` stops reading contact pairs once one says no (8 M pair callbacks a run).
- `solveLoadPath` on a loose group walks only the group's members, in the same level order (so
  every sum is the same, term for term), and connections that carried nothing share one frozen
  zero vector instead of a new object each per solve.
- No closures made per call in hot paths: `halfExtentAlong`, `groundCda`, `bayUnsupported`, the
  light-piece step, the debris field's collide, the tree load (deflection, P-Δ), and the house
  evaluation's failure recorder (now made only when something can fail). Under `tsx` each
  closure also pays the `__name` helper, which was 4% of the profile.

`bench:ab` against the slice's start (9f53d82), load 1.1–1.7:

| scene | 9f53d82 | part 1 (a41f932) | now | change |
|---|---|---|---|---|
| `ef4-town` total | 6.60 | 6.21 | 5.90 | −11% |
| `ef4-town` damage | 1.36 | 1.72 | 1.61 | +18% (the tree step itself) |
| `detail-core` total | 14.84 | 17.44 | 16.06 | +8% |
| `detail-core` detail | 9.81 | 12.33 | 11.09 | +13% |

Against a41f932 (its numbers in the same day's A/B runs): `detail-core` about −7% (detail about
−9%), `ef4-town` about −1%. Both scenes are now
inside rule 9's 10%. Two sections are still more than 10% slower: `detail-core`'s detail
(+1.3 ms: the extra light pieces, a physics consequence) and `ef4-town`'s damage (+0.25 ms: the
tree model's own step; the scene as a whole is 11% faster). Not done: letting far trees skip
more than 8 steps would cut the tree step, but their drawn lean would then jump every few
seconds. Flagged for the user, who accepted both (2026-12-14: "Accept, go to part 2"). Baseline
not updated.

Not yet (part 2): tree debris (twigs, branches, tops and uprooted trees in the debris field and
the heavy-debris world; TREE-07), zero pass-through (TREE-08), trees in the detail zone and the
lab as Rapier bodies, and the low tiers' impostors.

### Slice C — trees, part 2a: tree debris in the town (2026-12-14)

Spec 15 v1.2 (§Debris, decisions 11–14) and Spec 04 v2.13. A failing tree sheds its wood into
the debris field. Each tree's twigs (DOD 1) and branches (DOD 2) become one representative
piece of each kind, weighted to carry the shed mass. A snapped top is a rigid body in the heavy
world: a stem cuboid plus a convex-hull crown (diamond for hardwoods, cone for pines), driven by
two stem plates and three crown plates. An uprooted tree whose fall reaches a house is the same
body, hinged at the root plate's lee edge by a revolute joint. Otherwise it is laid straight
into the settled field. The tree view draws a body's pose.

- Tests: TREE-07 (the wood is conserved; a tree falls onto a roof, hits it and stays hinged; a
  top is thrown downwind) and TREE-08 (zero pass-through, monitored on 9 probes along the stem).
  `verify:fast`: 356/356; trace misses only slice D's HSE-09/10/12/13 and TREE-04/05.
  `check-passthrough --full`: none in 4.64 M piece-steps.
- Bugs found and fixed in the slice:
  - Tree bodies pressed on a roof logged false impacts as the contact flipped between the two
    slopes. They now keep one contact episode per surface, opened only by real contact, not by
    a soft-CCD prediction.
  - A hinged tree's house list held only houses near its foot, so its crown could fall through
    a roof whose colliders weren't built. It now gathers houses along the stem.
  - The impulse revolute joint to a fixed anchor blew up under crown contact: one tree reached
    108 m/s and passed through house #2241. The hinge is now a multibody joint, which is exact.
    Rapier 0.19 panics removing a multibody's root, so the anchor, a fixed body with no
    colliders, stays in the world once its tree is removed. That is a few hundred inert bodies
    per run.
- Buy-back: the heavy world's pose step reads each body's pose and velocity once, and again
  only after keepAbove or snag set them. Results are unchanged (same fingerprint).

`bench:ab` against 47c9cec (load 1.2–3.0; physics differs, as expected):

| | before | after | change |
|---|---|---|---|
| `ef4-town` total | 5.94 | 6.50 | +10% |
| `ef4-town` heavy | 2.45 | 2.94 | **+20%** |
| `detail-core` total | 16.22 | 15.00 | −7% |
| `detail-core` detail | 11.24 | 9.96 | −11% |

New fingerprints: `ef4-town` 4810c72d, `detail-core` ae79ed98. The `ef4-town` heavy flag is the
thrown tops: about 130 extra large rigid bodies awake in the EF4 core. Without them, the heavy
step's physics, aero and poses each drop about 19%. Flagged for the user. Baseline not updated.

Checked in the app (EF4, classic storm): it runs with no console errors, and tree bodies are
drawn at their poses (131 at t ≈ 90 s). A close-up of one fallen tree wasn't captured.

**Buy-back, round 2 (the user asked to buy the heavy cost back).** The pose and velocity each
body's pose pass reads are kept (`Heavy.pose`). Only that pass and Rapier's step move a body, so
next step's house pass and aero pass reuse them instead of reading Rapier again. A caller that
moves a body itself calls `moved()` (DEB-30's test does). Results are unchanged (fingerprints
4810c72d and ae79ed98). `bench:ab` against 68f4ae8 (load 2.1–3.1): heavy −4% (`ef4-town`) and
−6% (`detail-core`); totals −2% each. That leaves `ef4-town` heavy about 15% over 47c9cec.

Tried and not kept:
- Tops and fallen trees without full CCD (soft CCD only): −8% heavy, with no tree pass-through.
  But the changed run let a roof section of house #1900 sink out through its own back roof
  slope at 4.27 s (`check-passthrough --full`). That piece isn't in the heavy world, so it's a
  latent bug elsewhere that this change exposes, not a tree bug. Not shipped until that is found.
- `inSweep` reusing the cached pose: it runs after Rapier's step, where the cache is a step old
  (the fingerprint changed).

**Buy-back, round 3: the shifted-house bug fixed, then soft CCD only for trees.**
- **The bug.** When a house's anchorage fails, the damage model shifts it 2 m downwind in one
  step (DOD 5). The heavy world rebuilt its colliders at the new place, around bodies lying on
  it. A roof section left on house #1900's roof ended up 0.26 m inside it and was pushed out
  through the roof.
- **The fix** (Spec 04 v2.14, DEB-35): the house's shift now carries the heavy bodies touching
  it, and pushes ahead by the same shift the ones its walls and roof swept over or now overlap.
  A hinged tree isn't moved.
- **Then** tree bodies use soft CCD only (Spec 15 v1.3, decision 15).
- **Checks:** `check-passthrough --full` none in 4.60 M piece-steps; `--detail` none.
  `verify:fast` 357/357 (TERR-13, a timing ratio, failed once at load 4.6 and passed alone).

`bench:ab` against 47c9cec (before tree debris):

| | before | after | change |
|---|---|---|---|
| `ef4-town` total | 6.12 | 6.60 | +8% |
| `ef4-town` heavy | 2.53 | 2.93 | **+16%** |
| `detail-core` total | 16.63 | 16.24 | −2% |
| `detail-core` heavy | 1.75 | 1.84 | +5% |

New fingerprints: `ef4-town` 8e3aa703, `detail-core` 511596aa. Both scene totals are inside rule
9's 10%, but `ef4-town`'s heavy section is still flagged (+0.4 ms/step: about 130 thrown tops
awake in the EF4 core). Flagged for the user.

**Buy-back, round 4 (the user: "keep cutting").** With no tops at all, the window's heavy time
fell 27%, so the tops were the whole flag. Two changes (Spec 15 v1.4, decision 16):
- **One hull per top.** Every thrown top breaks inside its crown, so its stem lies inside the
  crown's hull. Each top is now one convex hull with the two parts' exact mass, center of mass
  and inertia, instead of two colliders. That saves about half of Rapier's pairs per top.
- **House reach from the stem.** A tree's houses are counted from its stem's nearest point, not
  its foot.

Window measure: heavy −12% (7,700 → 6,780 ms). New TREE-07 test: one hull, mass and center of
mass kept, still thrown downwind. Checks: `check-passthrough --full` none in 4.60 M piece-steps;
`--detail` none; `verify:fast` 358/358.

`bench:ab` against 47c9cec (before tree debris):

| | before | after | change |
|---|---|---|---|
| `ef4-town` total | 6.52 | 6.61 | +1% |
| `ef4-town` heavy | 2.67 | 2.80 | +5% |
| `detail-core` total | 17.12 | 15.74 | −8% |
| `detail-core` heavy | 1.78 | 1.83 | +3% |

No section is more than 10% slower: part 2a's cost is bought back. New fingerprints: `ef4-town`
28b8cc53, `detail-core` 78d95de5.

### Slice C — trees, part 2b: trees in the detail zone and the lab (2026-12-14)

Spec 15 v1.5 (decisions 17–19, TREE-12, TREE-13), Spec 09 v0.23 (a tree's held contact loads at
full force).

- **One builder for a tree body** (`src/sim/treeBody.ts`): stem and crown hull, the one-hull
  rule and the hinge, shared by the heavy world and the structure worlds. The heavy world's
  results are unchanged (`ef4-town` keeps fingerprint 28b8cc53).
- **Routing.** An uprooted tree whose fall reaches a detailed house, or a top snapped within its
  length + 10 m of one, is a body in that house's structure world. Its piece stays in the
  field with the pose the engine returns each detail step, so the view, the mass ledger and the
  pass-through probes see it. It is laid where it lies when the house freezes. A top thrown
  beyond the house's reach goes back to the heavy world with its pose and velocity, as does a
  tree sent to a house that has frozen.
- **Held weight.** A tree's contact held past 0.1 s loads the members under it at full force.
  It doesn't count as a hit on rubble, so it doesn't keep waking the rubble under it.
- **The hinge per world (decision 19).** In a structure world the multibody hinge blew up: a
  roof section freed under the crown, pressed between it and the rafters, threw a 3.6 t tree
  back upright with 33 kN·s in one step. A plain tree on a loose slab didn't reproduce it, in
  either joint. The impulse hinge holds there at 0, 30, 80 and 120 mph. The heavy world keeps
  the multibody joint, because its impulse joint blew up against house planes.
- **Lab trees.** The lab's lots get trees by the town's lot rule. They aren't placed on the
  donors' lots, and each lot draws its own, so the block's trees don't depend on the donors. A
  Trees checkbox in the lab's setup turns them off, and the lab view draws them.

Tests: TREE-12 (in 30 mph wind, an oak that goes over onto a detailed house fails 67
connections the same house holds with no tree; it comes to rest on the house about 39° from
vertical, held by its crown hull as in part 2a; no pass-through; laid at freeze), TREE-12
routing of tops and hand-back, TREE-13 (lab trees by the lot rule, deterministic, off by
setup).

Checks: `verify:fast` 362/362 (the trace misses only slice D's HSE-09/10/12/13 and
TREE-04/05). `check-passthrough --detail` found none in 0.55 M piece-steps; `--full` none in
4.60 M. A headless EF4 lab pass brought down 116 of the block's 139 lot trees; one went to the
lab house's world, with no pass-through. In the bench's `detail-core` scene, 15 trees go into
the zone.

**Cost.** The first `bench:ab` flagged `detail-core`'s detail section at +13%, the scene at +10%. Two causes:
- Thrown tops stayed in the structure world, flying at 30–65 m/s, until their house froze. The
  hand-back above fixed that.
- A resting tree's held weight counted as a hit on rubble every step. That kept whole piles of
  rubble, and the trees on them, awake.

The rest is the trees' damage itself: the 12 houses end with 34% more connection failures and
about 47% more loose groups. Turning the trees' wind off changes nothing, so it isn't sleep.
Turning their loads off costs more (the intact houses keep many member contacts under them).

`bench:ab` against 375a3af (machine busy, load 2.2–4.1):

| | before | after | change |
|---|---|---|---|
| `ef4-town` total | 6.28 | 6.28 | +0% |
| `detail-core` total | 14.72 | 15.71 | +7% |
| `detail-core` detail | 9.75 | 10.64 | +9% |
| `detail-core` heavy | 1.73 | 1.73 | −0% |

No section is more than 10% slower. `detail-core`'s detail section remains over its Spec 18
budget (10.64 of 4 ms), as it was before this slice. New fingerprint: `detail-core` 64d2b99d
(`ef4-town` unchanged, 28b8cc53).

The lab's start view clears the lots' trees (Spec 13 v1.2, LAB-21): it turns about the block,
and rises if it must, to the nearest view whose line to the block misses every standing tree.

### Slice C — trees, part 2c: trees per quality tier (2026-12-14)

Spec 15 v1.6 (decision 20, TREE-14), Spec 21 v1.7.

**Measured first.** Phone emulation, Low, the storm layer's frame profile (queue-drained): the
scene pass took about 0.4 ms with the town's 22,263 trees and the same without them, so on this
laptop's GPU the trees are within noise. Their cost on a phone is their vertex count. Every tree
was drawn in all five part meshes, its unused parts at zero size: 5.77 M vertices a frame, about
3–6 ms of a 33 ms frame on a phone GPU at 1–2 G vertices/s (estimate; no phone to time on).

Done:
- **Each part mesh draws only the trees with that part.** Crowns by kind; a broken top or root
  plate only once a tree fails that way. 5.77 M → 2.66 M vertices at High, the same picture.
- **Simpler shapes at Medium and Low** (fewer sides on trunks, pine crowns and root plates; a
  plain octahedron for hardwood crowns at Low, the shape of the physics hull): 2.50 M at
  Medium, 1.15 M at Low (20% of before). Same trees, poses, sizes and colors; a tier swaps only
  the shapes.
- **No far impostors** (decision 20): at Low a tree is about 50 vertices, and an impostor would
  add a crown texture, a shader and a per-frame near/far split of 22,000 trees on the CPU.

Checked in the app (phone emulation): High looks as before; Low draws every tree, plainer.
`verify:fast` 364/364. No sim, core or sim config change, so the benchmark scenes are untouched
(MOB-08: fingerprints the same under every tier).

### Slice D — validation and cost, part 1: trees against published data (2026-12-14)

Spec 15 v1.7 (decision 21), Spec 17 v1.5, Spec 04 v2.15, Spec 10 v0.20.

**TREE-04 (DI 27/28).** Values from the WSEC 2006 report itself (Appendix A, pp. A-66, A-69):
hardwood uprooted 94 mph (76–118), snapped 107 (93–134); softwood uprooted 87 (73–113), snapped
104 (88–128). Every lot and street tree of seeds 1–5 under a rising crown wind: hardwoods
uprooted at a median 138 mph, outside. The crown's frontal area was a diamond (½ × width ×
length) for both kinds; an open-grown hardwood's crown is rounded, an ellipse (π/4), 57% more.
With it every mode is inside: hardwood 113 / 101, softwood 95 / 90 mph.

**TREE-05 (Virot, 42 m/s ±15%).** 48.8 m/s, +16%: one point out. The branch-loss estimates
would bring it in, but take the snap winds below DI 27/28's lower bounds, so they stay;
BL-045 for the user's decision.

**TREE-11.** The town's z₀ goes 0.72 → 0.88 m. Grimmond & Oke's 0.3–0.8 m class treats trees
as minor; Wieringa et al. (2001) put low buildings with no high trees at 0.5 m and full cover at
1.0 m, so the band now runs to 1.0 m. Kent et al.'s own vegetation drag (their Eq. 14, read
from the paper) would give 1.2 m; the ForestGALES drag stays.

**Pass-through found on the way (BL-032 mechanism 1, fixed).** With the town's wind changed,
the pass-through test caught a condenser drawn inside a house that had slid off its
foundation. Three causes: the heavy world's poses reach the sim 8 steps after a shift (the
sim's copies now follow it); light debris wasn't carried by a shift at all (now by the heavy
world's rule); and the checker judged a move against the house where it stood afterwards
(now each end against the house as it stood then: it had missed houses sliding over debris).
Then a porch roof carried onto the slab from the ground (it now keeps to the slab), tree tops
spinning a stem tip 20 cm into slabs (each hull point held above the floor under it), a 14 m
top whose centre was above `HEAVY.highY` with its crown on a roof (houses are built from the
crown's lowest point), and a snag pin that pushed a top back into the wall pushing it out,
step after step, until it popped through (a snag now lets go of a body a contact pushes past
it).

**A hang (seed 7).** Two uprooted trees: one uprooted where the other's falling crown lay, so
its crown hull was made deep inside the other's, and the solver pushed the jointed pair apart
at 10⁸ m/s within two steps; Rapier's CCD then never returned. Tree bodies no longer collide
with each other (Spec 15 decision 23: crowns intermesh, and falling trees already pass
standing ones), and snags don't hold hinged trees. Every long run now has a time limit that
kills its whole process group.

20 s passes, seeds 1–10, at the end of the slice: seeds 1 and 3–10 clean but for one gutter
(seed 8, BL-032 mechanism 2); seed 2 has four (twigs, a tree top, a roof section twice). At
`20b8ca3`, seeds 4/8/9 had 4/5/1. Logged in the backlog (BL-032, BL-046). The 6 s check and
`--detail` (IMP-17, IMP-19) are clean.

**Cost.** The elliptical crowns are a physics change: more trees fail, they break more houses,
and the town benchmark's heavy world carried 867 bodies against 788 (`bench:ab` heavy +25%).
Bought back: a body at rest against a house or snag sleeps in the wind it came to rest in
(Spec 04 v2.15, Spec 15 decision 22; 113 bodies stood still and awake), and the pose pass and
house search skip bodies wholly above where they could matter (each body's extent from its
origin). Full CCD for fast tree tops was tried and dropped (not needed, and it cost).
`bench:ab -- 20b8ca3` (4 runs, load 2.4–6.7): ef4-town +5% (heavy +5%), detail-core −8%; no
section over 10%. Town sim 3.96 of 4 ms; detail-core's detail 9.29 of 4 ms (over before, Phase 9).

### Slice D, part 2: level 2 houses against DI 2 (HSE-09, 2026-12-15)

Spec 14 v1.5. STR-24's method at level 2 (128 houses, seed 400). First run: DOD 3–6 and 9
came 9–11% early and no house reached DOD 10. Two causes, both fixed:
- **Truss heel** (decision 12): it had the rafter toe-nails' 2.5 kN alone, but a truss's bottom
  chord is the ceiling joist, so the heel replaces both of a rafter position's calibrated
  connections (2.5 + 1.2 kN) × NAHB's 0.945. Roofs went at 90 mph against level 1's 103; now 106.
- **Loose contents felt no wind** (decision 13): a content item had no plate once off its
  place, so furniture and appliances never left a swept slab. Now one plate per item axis,
  areas solved so normal force and skin friction give C_D·q·A_i exactly (unit test, HSE-07).

After: DOD 1–7 and 10 within ±5% on two samples (seeds 400 and 500); DOD 8 −3% / −6% and
DOD 9 −7% / −9%. The same houses without contents give DOD 8 +1%, DOD 9 −5%: contents
screwed to interior walls pull on them once the exterior walls are gone. The partition's hold
is an engineering value shared with level 1, so it isn't tuned for level 2: BL-047 for the
user's decision. `bench:ab -- 064f580`: −1% / +0% (the benchmark houses are level 1).

### Slice D, part 3: alignment and the treed-town calibration (HSE-10, 2026-12-15)

HSE-10's tolerances written into Spec 14 (decision 14): per wind band, median DOD within 1,
wall and roof shares within 25 points. `check:alignment` takes `--level=2`; the test
(`tests/validation/alignment.test.ts`) runs seven patches (offsets 0–820 m) so all three bands
have houses. Result, level 2: DOD agrees in every band, but at 110–150 mph the town houses
have lost every wall and roof (0%) where detailed ones keep about half. Level 1 shows the
same gap, so it predates level 2.

The calibration rerun with the treed roughness: DMG-04 fails on today's capacities (houses
1–11% late). A three-round refit passes on held-out seed 3 but breaks DMG-16 and DMG-06
and widens the alignment gap. Both come from one cause: the town model is fitted on the
10 m open-terrain wind in a treed town (shelter folded into its strengths), the detailed
model on open sites with engineering strengths. Not applied; BL-048 for the user's decision
on one basis for both.

### Slice D, part 4: one basis for both models (BL-048, 2026-12-16)

The user chose to extend BL-029's basis (the EF scale's 10 m open-terrain wind, at town sites)
to the detailed houses. Found on the way: stage 1's setting (`calibrationTown`) had the town's
houses but not its trees, so its passes felt more wind than the full town runs; that, not the
refit, broke DMG-16 and DMG-06. With the trees, stage 1's 10 m ÷ roof ratio is 1.31–1.36
(ASCE 7's suburban against open exposure at house height: ≈ 1.32).
- Spec 03 v2.10: stage 2 refit in the treed town (three rounds, seeds 1–2). Held-out seed 3:
  standard ±2.5%, strong ±3% (DOD 4 +4.5%), weak ±3% but DOD 3 −6.7% (BL-049).
- Spec 09 v0.24: `validate-detail.ts` uses stage 1's cases and the 10 m peak; STR-24 and HSE-09
  take DMG-16's band. On that basis detailed houses were 15–35% high; fastened connections now
  ×0.65 as built (`DETAIL_FRAGILITY.asBuilt`, one factor fitted to stage 1). Level 1 and level
  2, 512 houses: DOD 1–9 in the band; DOD 10 in EF5 passes 258 / 260 mph against 253 (BL-050).
- HSE-10 (level 2, seven patches, 49 houses): < 110 mph DOD 3|4, 110–150 DOD 9|8,
  ≥ 150 DOD 9|9; walls and roof 100|100, 0|0, 0|0. Passes.
- Tests: STR-31's ramp starts at 60 mph (below the first rafter failure as built); STR-20
  allows a lifting piece's pitch about its ground edge (a 3.5 m sill plate now tears loose).
- Cost: `bench:ab -- b1a75b3`: ef4-town +11% (heavy +15%; 1,836 houses damaged against 1,493,
  more heavy pieces: the weaker town houses break more), detail-core +1%. Accepted by the
  user (2026-12-16); baseline saved.

### Slice D, part 5: HSE-12 and HSE-13 (2026-12-16)

- HSE-12: IMP-17 run with level 2 detailed houses (12 s, seed 3): no detail member crosses
  another house or enters its slab. LAB-10 is level 2 already (the lab always is); IMP-19's
  town debris includes level 2's component parts. The same 12 s run shows one town debris
  crossing, new since part 4 (weaker houses shift more): a tree top carried by a shifting
  neighbor into the next house, added to BL-032 as its third mechanism.
- HSE-13: costliest group 11.4 ms (level 1), 13.9 ms (level 2) per detail step: level 2 meets
  STR-30. `bench:ab -- 5e0af42` with the zone at level 2: detail-core +39% (detail section
  +60%, 10.3 → 16.4 ms). The user kept level 1 (Spec 14 v1.7, decision 15).
- The trace is complete (355 criteria).

### Profiling slice (2026-12-16, before the preliminary gate)

CPU profiles of both bench scenes (`node --cpu-prof --import tsx scripts/profile-bench.ts
<scene>`), inclusive time by function:

| Scene | Hotspot | Share of the run |
|---|---|---|
| ef4-town | Rapier's step in the heavy world | 32% (of heavy's 43%) |
| ef4-town | `LagShifts.carry` → `shiftCarries` (sim copies of heavy pieces following house shifts) | 7–8% |
| ef4-town | the debris field's `advance` (collisions 6%: `clipEnvelope` 4%) | 15% |
| ef4-town | component houses' `updateBuilding` (extras 2%, impacts 1%) | 10% |
| detail-core | Rapier's step in the structure worlds | 27% (of the zone's 59%) |
| detail-core | light pieces against the houses (`stepLight`: `castLight` 5%, `keepClear` 4%) | 15% |
| detail-core | wind loads (`aero`) | 7% |

| Change | Estimate | Measured (`bench:ab -- 823964c`, same fingerprints) | Kept |
|---|---|---|---|
| `LagShifts.carry`: one exact circle test round the house before and after its shift ahead of `shiftCarries`, and the piece's half-extents built once, not per pending shift | −5 to −8% `ef4-town` (the profile's share) | `ef4-town` 6.94 → 6.79 ms/step (−2%, heavy −3%); `detail-core` 0%. The profile overstated a call-heavy JS path | yes: exact, and `ef4-town`'s sim section is back inside its 4 ms (3.88) |

An early reject inside `shiftCarries` alone was tried first: no change (the cost was the call
count, not the work per call). The rest is structural and goes to the backlog for the
performance phase: BL-051 (Rapier's step in the heavy world) and BL-052 (detail-zone light
pieces). The debris field's collisions already reject far houses; what's left is the clipping
itself.

Browser frame: not profiled in this slice. The Browser pane was hidden (this session wasn't
open in a window) and the app draws nothing while hidden. Phase 11's only render work in the
town is the trees, measured per quality tier in slice C part 2c (TREE-14); level 2's parts
render only in the lab.

One benchmark run went 6.8 hours of wall time (the machine slept): its numbers were
discarded and the run repeated.

### Demo follow-up: the storm at High (2026-12-16, Spec 11 v1.6, Spec 21 v1.8)

The user found the demo choppy and slow. In the Browser pane (1688 × 1336 drawing buffer, Apple
M5, EF4 pass, 3,000+ pieces flying):
- The sim held real time in most runs (0.99–1.03×), with dips to 0.75–0.89× and a 0.6–1 s freeze
  early in a run. Phase 10 (`main`) dipped the same way (0.87–0.89×) in the same pane, so this
  isn't new in Phase 11.
- The picture was GPU-bound: the page's own CPU work was 5–10 ms a frame while frames took
  27–33 ms. Mean frame by quality tier: High 33, Medium 17, Low 11 ms; High with the storm off,
  8 ms. The town (houses, trees, debris) is ~8 ms.
- Switching storm passes off one at a time (STORM-14's method): the volume march was the cost
  (27–29 → 16.7 ms). The frame profile's queue-drained split had charged it to the composite:
  Chrome's Metal backend runs a pass into an off-screen target only when something reads it, so
  the composite (the first draw to the screen) took the wait. A constant-colour composite still
  read 18 ms.
- The user chose to make High cheaper rather than lower it. Done: the volume march traces half
  its pixels a frame in an alternating checkerboard, and a resolve pass rebuilds the rest from
  history, clamped to the traced neighbours (STORM-18). Estimated −40 to −50% of the march.
  Measured over the running pass (sim 60–112 s), alternating every 2 s: full march mean 30.7 ms,
  median 24 ms, 49% of frames at 60 fps; checkerboard mean 27.4, median 16.7, 58%; no volume at
  all mean 19.5, median 8.4, 78%. Paused, frames compared at the chaser view: mean difference
  0.03–0.06 of 255, the same as two full-march frames; 37 of 2.25 million pixels differ by more
  than 10 (one short row along a silhouette).
- `frameBench()` (dev console) measures paused at the Start and chaser views. Paused, the frame
  was cheap either way (15–19 ms), and the machine's speed drifted over minutes, so the running
  A/B above is the measure that counts.
- The long frames, traced (every frame recorded through the pass: each draw stage, worker
  messages, radar results, the JS heap). Frames were either ~8 ms or 45–83 ms. A long gap followed
  a frame whose render call blocked ~60 ms (3.7 ms normally), every 6–7 frames; no extra main-thread
  work, no garbage collection, no GPU read-back. So the GPU was still saturated (~23 ms of work a
  frame) and Chrome paced it unevenly, letting the CPU run ahead and then holding it.
- The next largest GPU cost was the grid bakes and splat (~6–8 ms a frame), rebuilt every frame
  though at real time the cloud moves under a metre a frame across 125–500 m cells. Done: the grids
  are rebuilt once the fastest cloud (40 m/s) could have moved 2 m, under half a cloud-layer pixel
  at the nearest cloud (STORM-19): every 3rd frame at 60 fps, every frame in the time-lapse.
  Estimated −5 to −7 ms (the tier's every-2nd-frame bakes had measured −5).
- Measured over the running pass (sim 60–128 s), the three settings alternating every 2 s:

  | | Mean frame | Median | 90th percentile | Frames over 40 ms |
  |---|---|---|---|---|
  | Before (full march, bakes every frame) | 30.2 ms | 25 ms | 66.9 ms | 17% |
  | Checkerboard | 24.3 ms | 16.7 ms | 66.6 ms | 16% |
  | Checkerboard + paced bakes | 17.1 ms | 16.6 ms | 33.3 ms | 5% |

  The sim moved 68 s in 72 s of real time over the same window (0.94×).

### Demo follow-up: tree damage you can see (2026-12-16, Spec 15 v1.8, Spec 21 v1.9)

The user, watching the town pass: trees knocked down or past the core still looked whole from a
distance, the crown one green blob. They asked for leaves stripped (with leaves flying), branches
broken off, fallen trees looking wrecked and debarked trunks, before the preliminary sign-off.

- **Model:** a tree loses its leaves in eighths as its peak crown wind passes each eighth's wind:
  a lognormal about its own median (hardwood population 35 m/s, pine 42), so 5% go by ~22 m/s,
  half by 35 and 90% by ~50 (anchors: Hurricane Hugo's open-grown trees, a wind-tunnel tearing
  speed, Moore 2013's defoliated hardwoods by EF2 houses; there is no published curve). Standing
  and downed crowns alike; none left once debarked. The load is unchanged (decision 24: the
  EF fragilities the failures are checked against already come from stripping trees), so every
  failure, fall and debris piece is the same: the benchmark fingerprints match.
- **Drawing:** crowns are four clumps (pines three tiers) sized by the foliage left, one taken
  off at DOD 2; damaged trees show bare limbs, stubs where a clump went; debarked wood is pale;
  stripped leaves fly as tracers (0.15 per m² of crown stripped, settling at 1 m/s, lying where
  they land, the newest kept at the tier's cap).
- **Cost:**
  - Sim: an eighth is one more threshold for the check skip, so 61% of trees in range are
    checked per step (under half before). Two A/B runs against 0721994 on a busy machine
    (load 3–9) gave the damage section +5% and −10%, every other section drifting by as
    much, so no cost shows above the noise.
  - Vertices: the default town's trees draw 2.56 M at High standing (2.66 M before: the trunk's
    hidden bottom cap went, paying for the pine tiers). After an EF4 pass, 7,505 of 22,263 trees
    are damaged and draw limbs, 3.18 M in all. The trees' drawing was within noise on this
    laptop's GPU (Spec 15 v1.6).
  - Leaf tracers: 0.67 ms a frame on the main thread at High's cap with all 6,000 flying (worst
    case, measured headless).
  - The browser frame in the running pass (sim 60–133 s, app in view, the damage drawing — limbs
    and leaf tracers — switched on and off every 2 s): 16.9 ms on, 16.8 ms off (mean), 90th
    percentile 33.3 ms both, 6% of frames over 40 ms both, with ~5,700 leaves flying (the cap
    full). The sim kept real time (73 s in 73 s). This morning's same pass: 17.1 ms.
- **Leaves in view** (checked in the lab): at first dark green 0.6 m dots, invisible against the
  lawns; now 1.5 m sprites of six leaves in the light greens of tumbling leaves, at 0.4 tracers
  per m² stripped (the cap keeps the newest, so a town pass's newest ~10 s show). They stream off
  the crowns as the winds reach ~25–35 m/s, before the dust curtain arrives; in the core they are
  blown out of view within seconds, leaving the trees bare.

## Validation (2026-12-16 to 17, `validate-phase-11`)

Run at `phase-11-prelim` in its own session; the full record is in `docs/backlog.md` ("Phase 11
validation run"). `npm run verify`: typecheck passes, 410 of 426 tests pass (16 fail), trace 361
criteria with none missing. Passing: TREE-04 as written, HSE-10, HSE-12, IMP-17, STR-36, DEB-24,
REP-15, IMP-20, LAB-13/14; HSE-09 DOD 1–9 and STR-30 when run alone. New items BL-053 to BL-061:
LAB-10's zero pass-through fails in the lab (743 steps, a fallen tree's event the largest share;
high), the wind tunnel's detail-path window shots and STR-14 broken by slice P, the DEB-12/16
test crashing on tree debris (the criteria pass when measured), the trees' DI 27/28 check not on
the EF basis (hardwood uprooting ~127 mph against 118), pass-through checks that don't probe
crowns, leaf tracers through houses, a two-line status moving the radar, and HSE-13's level 2
cost at 18–20 ms. Evidence added to BL-032 (every town crossing at a shifted house, three of five
tree tops), BL-045 (+30% on the EF basis), BL-046 (not reproduced), BL-049 and BL-050
(reproduced). Not measured: frame times (the Browser pane couldn't be shown).

## Simplifications note

What Phase 11 leaves out or approximates (each spec's Simplifications has the detail):
- **Level 2 houses run in the lab only.** The town's detail zone stays at level 1 (Spec 14
  decision 15, the user's choice): level 2 meets STR-30 but costs the detail-zone benchmark +39%.
  Town (component) houses carry level 2's parts and contents at the component level.
- **Contents:** small goods ride inside their furniture and spill as representative fines;
  contents don't change the house's internal pressure. No basements, second stories, decks or
  cars (Phase 13).
- **The detailed houses' strengths are as built** (Spec 09 v0.24): one factor, 0.65, on every
  fastened connection, fitted on the EF scale's basis at town sites. It stands for workmanship
  and aging the model doesn't represent one by one.
- **Trees are quasi-static** (no sway amplification beyond the 3-s gust); branch loss uses the
  EF fragilities, not a branch model; uprooted trees stay hinged on their root plate (no carried
  trunks, no debarking); trees under 0.2 m DBH are left out; trees shelter houses only through
  the roughness field.
- **Calibration:** stage 2 was refitted in the treed town; stage 1's relative part strengths
  weren't refitted. Known misses, logged for the final gate: weak houses' DOD 3 (BL-049),
  detailed DOD 10 (BL-050), level 2 contents loading interior walls (BL-047, now inside the band).
- **Zero pass-through isn't reached everywhere:** BL-032 (a house shifted off its foundation
  carries debris through walls, now three mechanisms) and BL-046 (twigs 3 cm into a slab) are
  open.
- **The browser frame wasn't profiled in the profiling slice** (the pane was hidden); the trees'
  frame cost was measured per tier in slice C.

## Retro

**Every long run needs a time limit, and status claims need a clock.** A tree-on-tree contact
blew up the solver and a 20 s check hung for 17 hours while it was reported as nearly done. The
cause (two hinged trees, one built inside the other's crown) was found in minutes once looked
for. Since then every long run goes through a wrapper that kills its whole process group at a
limit, and progress is reported from elapsed time, not expectation.

**Read the history before recommending a basis.** For BL-048 I recommended putting both house
models on the roof-height, open-terrain basis, which would have undone BL-029, a fix the user
had chosen two weeks earlier. I caught it before changing anything and went back to the user
with the corrected choice. The changelogs had the answer; a recommendation that touches a
calibration should start from them.

**A test setting that copies the sim's world drifts from it.** The calibration stage 1 town
was built separately from the sim's and never got the trees. Two unit tests broke under the
treed-town refit, and the refit looked wrong when the setting was. Building it from the sim's
own world would have kept them together.

**Validation found real model errors, not tolerances to widen.** Level 2's DI 2 check found that
truss heels had half their strength and loose contents felt no wind, and the alignment check
found the two house models on different wind bases. Each was a physics fix with a reason; the
one place a tolerance was tempting (DOD 8–9 early with contents) went to the backlog instead.

**Cost was argued with numbers every time.** Trees, level 2 and the refit each crossed the 10%
line; each went to the user with its cause and size, and three rounds of buy-back on the tree
work and the level 2 decision came from those measurements. The profiler overstated one
call-heavy path (estimated −5 to −8%, measured −2%): only the A/B benchmark counts. Two
benchmark runs were spoiled by the machine sleeping; a run's wall time is now checked before
its numbers are used.
