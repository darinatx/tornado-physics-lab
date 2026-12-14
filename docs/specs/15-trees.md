# Spec 15 — Trees

Status: Approved (v1.1) — Phase 11 slice C. Scope agreed with the user 2026-12-10: trees in
yards, along streets, and in the open country around town (shelterbelts and farmstead groves);
low quality tiers draw them more simply with the same physics. Technical values sourced below
(CLAUDE.md rule 1).

## Purpose

Trees are in nearly every damage survey: limbs, snapped trunks and uprooted trees are the
first damage a tornado does, a large source of small and heavy debris, and they fall on
houses. Their fall directions record the wind (treefall patterns are a standard way to
reconstruct a tornado's flow). This spec adds trees to the town, the open country around it,
the detail zone and the lab, loaded and broken by the same wind as everything else, and makes
them part of the ground roughness the wind feels (Spec 17).

## Model

### Placement

Seeded, kept clear of footprints, slabs, porches, fences, condensers and streets (crown may
overhang a roof; the trunk and root plate may not be within 1.5 m of a wall). The root plate's
radius is the structural root zone of AS 4970-2009, 0.64·(50·DBH)^0.42 m (2.0 m at DBH 0.3 m).
Each lot draws its trees from its own stream (the world's seed and the house's id), so a lot's
trees are the same whichever houses a run keeps.

- **Lots:** 0–2 front-yard trees and 1–3 backyard trees of DBH ≥ 0.2 m, about 2.7 per lot.
  Kansas residential land holds 81 trees/ha, two thirds of them under 0.15 m DBH, so ~27/ha
  of this size: ~2.7 on the default lot (Nowak et al. 2012, USDA FS RB-NRS-71).
- **Streets:** street trees every 15 m on half the streets (Plains city codes set 12–18 m for
  large trees; the share of streets is a look choice).
- **Open country** (within Spec 17's 1.5 km margin): field **shelterbelts**, a single row of
  trees at 6 m spacing along a tenth of the ground's 125 m field edges (v1.1; a quarter in
  v1.0), about one belt every 600 m, the spacing of Plains quarter-section fields, and
  **farmstead groves** (a block of 20–60 trees at 6–8 m spacing) at about one per km². The
  belts' share sets the open country's roughness: farmland with windbreaks reads z₀ 0.1–0.25 m
  (Wieringa 1993), and a quarter of the edges read 0.5 m.
- **Canopy check:** town canopy cover 12–25% (Kansas urban 14%, grassland-region cities 17.8%;
  Nowak & Greenfield 2012; Nowak et al. 2012).
- **Lab:** the same lot and street rule on the lab's lots.
- **Types:** hardwood (oak, maple, elm, hackberry: wide crown) and softwood (pine: narrow), 85/15
  (Kansas and Nebraska urban trees are 10–17% conifer; Nowak et al. 2012). Shelterbelts are
  50/50 (cedar and pine rows are common).
- **Size:** DBH 0.2–0.7 m (uniform in basal area). Height and crown from urban allometry fitted
  to the USDA Urban Tree Database (McPherson, van Doorn & Peper 2016, PSW-GTR-253, Midwest and
  Lower Midwest reference cities; D in cm): hardwood H = 1.44·D^0.605, crown width
  0.876·D^0.662; pine H = 0.72·D^0.816, crown width 0.494·D^0.759; seeded scatter ±30% on H
  (p10–p90). Crown length 0.78 H (the crown base 0.22 H up).
- **Wood** (USDA Wood Handbook 2021, FPL-GTR-282, green values): hardwood density 950 kg/m³,
  MOR 55 MPa, E 9.0 GPa; pine 900 kg/m³, MOR 45 MPa, E 8.5 GPa. Per tree, MOR scatter
  lognormal with COV 0.16 (Wood Handbook Table 5-6, clear wood). Stem form factor 0.5
  (stem volume = 0.5·π/4·DBH²·H; Aguaron & McPherson 2012). Whole-tree wood (stem and branches,
  for the debris mass) 0.9 × the DBH cylinder for hardwoods (the UTD broadleaf volume equation
  gives 0.77–0.96; McHale et al. 2007 measured 0.9–1.3), 0.6 for pines (stem 0.5 plus branches;
  estimate).

### Wind load

The wind is the Spec 01 field at the tree for the sim's terrain, 3-second-gust equivalent, as
everything else is loaded (Spec 01 §Gusts).

- **Crown drag**, at the crown's center of pressure z_c = 0.6 H:
  F = ½ ρ C_D(U) A_c U(z_c)², with A_c the still-air frontal area of a diamond crown
  (½ × crown width × crown length) and **reconfiguration** by the ForestGALES law (Gardiner et
  al. 2000; Hale et al. 2015): C_D = C·U^(−N) for 10 ≤ U ≤ U_max, constant outside. Hardwood
  C 2.66, N 0.85, U_max 20 m/s (C_D 0.38 at 10 m/s, 0.21 above 20); pine C 2.48, N 0.63,
  U_max 25 m/s (0.58 → 0.33; ForestGALES lodgepole pine). Sources: Mayhead 1973 (conifers), Vollsinger et al. 2005
  (broadleaves), Rudnicki et al. 2004. Lost limbs and branches cut A_c (below).
- **Stem drag** on the trunk below the crown and inside it, C_D 1.0 on its projected (tapered)
  area, along the Spec 01 profile.
- **Moment at the base:** M = F_crown·z_c + ∫ stem drag·z dz, plus the P-Δ moment of the
  crown and stem weight on the lean the bending gives (quasi-static cantilever deflection from
  F, E and the stem's tapered section; the ForestGALES 1.136 factor form is the check).
  v1.1: the stem's wind is the crown wind on Spec 01's power-law profile below z_p,
  U(z) = U(z_c)·(z/z_c)^β with the local β (Spec 17), so its moment is in closed form; the
  deflection integrates M/EI twice at 1 m steps up to z_c (two passes, the second with P-Δ),
  the stem's weight as a cone of its form-factor mass and the branches' (whole-tree wood less
  the stem) at z_c. Measured at failure, P-Δ adds 1–6% (a stiffer stem than ForestGALES's
  generic 1.136; TREE-02 checks 1–1.3).
- **Bending stress up the stem:** σ(z) = M(z)·y/I(z) with the stem tapering linearly from DBH
  to zero at H, checked at 1 m steps; the peak sets where a trunk snaps.

### Failure

Checked every damage step, by whichever comes first:

| Mode | When | Result |
|---|---|---|
| **Small limbs** (DI 27/28 DOD 1) | per-tree fragility on the wind at z_c: lognormal, median 26.8 m/s, 5–95% at 21.5–32.2 m/s (the DOD 1 expected value and bounds) | twigs as debris; crown area −15% |
| **Large branches** (DOD 2) | same, at DOD 2's values (hardwood 33.1, 27.3–39.3 m/s; pine 33.5, 27.7–39.3) | 3–5 branches (25–75 mm, 2–4 m) as debris; crown area −30% in all (of the still-air area) |
| **Uprooting** (DOD 3) | M > C_reg × stem mass; C_reg hardwood 190 N·m/kg, pine 135 N·m/kg, seeded scatter COV 0.25 | the tree rotates about the root plate's lee edge and falls along the wind at failure, as a rigid body with its root plate |
| **Trunk snap** (DOD 4) | peak σ(z) > MOR × knot factor (hardwood 1.0, pine 0.85) | the top falls or flies as a rigid body; the stub stays |
| **Debarked, stubs only** (DOD 5) | not simulated (sandblasting by small debris); shown on stubs past the DOD 5 expected wind (63.9 m/s hardwood, 58.6 pine) | view only, recorded as DOD 5 |

- DI 27/28 values are the original WSEC 2006 report's (Texas Tech, *A Recommendation for an
  Enhanced Fujita Scale*, Appendix A), not the widely copied variant (91/110 mph for DI 27).
- C_reg from tree-pulling tests (Nicoll et al. 2006, *Can. J. For. Res.* 36; Peltola et al. 1999;
  the ForestGALES species table: oak/beech 176–231, pines 98–165 N·m/kg on mineral soil).
- Mode follows from the numbers: a big shallow-rooted tree uproots and a slender one snaps.
- **Fall direction** is the wind direction at the tree at the moment it fails, so the pattern
  of fallen trees records the vortex flow (convergence and the swirl's asymmetry).

### Debris

- **Town:** new Spec 04 kinds: twig (small missile), branch (rod, 2–4 m), trunk top and
  uprooted tree (heavy debris, Spec 04 v2 rigid bodies). Twigs and branches are much of the
  ambient small-missile environment in a real storm. Masses come from the tree's wood (above),
  so the DEB-16 ledger balances.
- **Detail zone and lab:** fallen trees and tops are Rapier compound bodies (trunk cylinder
  segments + a crown box at the crown's real, low bulk density), so a tree falling on a house
  loads its roof members through contact. Branches hand off as light pieces (< 40 kg).
- Impacts on houses by Spec 10 (component) and Rapier contact (detailed).

### Roughness (Spec 17)

Standing trees are roughness elements in Spec 17's Macdonald model, as porous ones: each adds
a frontal area of C_D(10 m/s)·A_c / 1.2 (its crown drag expressed as the bluff-body C_D the
model uses) plus its stem, and no plan area (crowns don't displace the flow the way a solid
block does). A fallen tree counts as rubble. So a treed suburb reads z₀ ≈ 0.3–0.5 m, and the
shelterbelts and groves roughen the open country around them.

### Rendering

Trunk and crown in low-poly. The crown thins as branches go, broken trunks show stubs, and
uprooted trees show the root plate. Standing trees lean by their computed deflection (the
physics value, no added sway). Damage colors (Spec 06) cover trees by their DOD. Low quality
tiers (Spec 21) draw trees with fewer polygons and impostors far away; every tree is still
simulated and drawn.

## Cost

Per damage step, a tree within the damage range (6 R_max, as houses) that is checked costs
one `windAt` at its crown's centre and a compare. A tree is checked only when its wind could
have reached its next threshold (limbs, branches, its failure bound, or DOD 5 once down): the
wind at a fixed point rises at most at the field's steepest rate, the core edge's gradient
√(S² + ir²)·V_max/R_max times the core's speed, doubled for the direction-dependent β, plus the
life cycle's changes in V_max and R_max and 1 m/s² spare. So a tree m below its threshold waits
⌊m / (rate · Δt)⌋ steps (at most 8, 1.3 s), and a new roughness field rechecks every tree.
The result is the same as checking every tree every step (TREE-10). An EF4 at R_max 300 m has
~16,700 trees in range; the skip cut the step from 4.9 to 1.8 ms (one damage step, Apple M5). A tree's DOD 1–2 checks are two compares. The full load
(closed-form stem moments, the deflection and P-Δ at 1 m steps, σ(z)) runs only when the crown
wind passes the tree's lower bound on its mechanical failure wind: the load at 30 m/s with the
whole crown and the stem in uniform wind, with a 1.3 margin for P-Δ, scaled as U² above U_max
and as U^(2−N) below it (the load can't grow faster there), computed on the tree's first visit.
So it is exact: no tree fails a step later than the full check would have it. A failed tree
costs nothing more (DOD 5 by a compare). Standing trees' lean for the view scales from a
per-tree compliance (deflection per newton of crown drag at 30 m/s).

The town's ~22,000 trees (about 14,800 on lots and streets) are found through a 50 m grid. The
roughness field re-reads a tree only when its DOD changes. The view gets the trees whose state
or lean (beyond 1 cm or 2°) changed, as typed arrays. Measured cost: Spec 18 bench, slice C notes
in the phase doc.

## Parameters

In `src/config/trees.ts`, each with unit and source.

## Acceptance criteria

- **TREE-01**: Placement: trees are seeded, never inside a footprint, slab, part or street, lot
  counts match the configured ranges across seeds, and the default town's canopy cover is
  12–25%.
- **TREE-02**: Load: crown drag follows ½ρC_D A U² with the ForestGALES C_D(U) (constant below
  10 m/s and above U_max); the base moment equals the sum of crown, stem and P-Δ moments
  (analytic check).
- **TREE-03**: Each mode fails exactly when its load passes its capacity (uprooting at
  M = C_reg × stem mass, snapping at σ = MOR × knot factor).
- **TREE-04** *(validation)*: DI 27/28: across seeds, the median wind at the first occurrence of
  uprooting and of trunk snap lies within the EF scale's lower-to-upper bound for that DOD
  (WSEC 2006), for hardwood and softwood; the offset from the expected value is reported. (DOD
  1–2 use the EF fragilities directly and are checked by TREE-03.)
- **TREE-05** *(validation)*: Over a preset population of lot and street trees, the wind at which
  half have failed by uprooting or snapping is within ±15% of 42 m/s (Virot et al. 2016, a
  ~50%-failure threshold across all modes); the snap wind against tree size is reported (Virot
  found little dependence; Albrecht et al. 2016 dispute it).
- **TREE-06**: Treefall: a fallen tree's direction equals the wind direction at its failure;
  in a preset pass the pattern converges toward the track and matches the pattern the same
  Spec 01 field gives analytically (the forward treefall method of Holland et al. 2006).
- **TREE-07**: Debris: limbs, tops and uprooted trees enter the debris field with the tree's
  mass (DEB-16 ledger balances); a tree falling onto a detailed house loads its roof members
  by contact.
- **TREE-08**: Zero pass-through for trees and tree debris against houses and slabs.
- **TREE-09**: Determinism: same seed and inputs → same trees, failures and falls.
- **TREE-10**: Cost: town tree checks fit the damage step budget (measured; town at the same
  speed within 10%).
- **TREE-11**: Roughness: with trees, the default town's z₀ is 0.3–0.8 m (Grimmond & Oke
  1999, low-height, low-density residential with trees; Spec 17 measured 0.18–0.22 m without
  them), and falls as trees go down.

## Simplifications / out of scope

- **Quasi-static.** A tornado's load at a tree rises over ~3–15 s, comparable to a tree's
  2–7 s sway period (f₀ ≈ 0.25 Hz, damping 4–9%; Jackson et al. 2019), so dynamic response
  could amplify the load by up to ~1.2–1.6 (the range of GALES's gust and dynamic factors).
  The field is already a 3-s gust, which covers the gust part; the rest is checked in
  validation against TREE-04/05, not added.
- **Crown drag above 20–25 m/s** is held at its highest measured value (ForestGALES practice);
  no reconfiguration data exist at tornado speeds.
- **Branch damage** (DOD 1–2) uses the EF fragilities, not a mechanical branch model: no
  sourced model of branch failure at these winds.
- Trees don't shelter houses locally (they act through roughness only).
- Debarking is not simulated (DOD 5 is recorded by wind, not by debris).
- No soil moisture (uprooting capacity is for average mineral soil); no decay beyond the
  knot factor and MOR scatter.
- Trees under 0.2 m DBH (two thirds of urban stems) are left out; their twigs are a small
  share of the debris.

## Decisions

1. **ForestGALES drag law, capped at U_max** (most widely validated wind-damage tree model;
   extrapolating reconfiguration to tornado speeds is unsupported).
2. **DOD 1–2 from the EF fragilities; DOD 3–4 mechanical.** Uprooting and snapping have sourced
   mechanics (tree pulling, Wood Handbook MOR); branch loss doesn't.
3. **TREE-04 against the EF bounds, not ±15% of the expected value.** The DI 27/28 values are
   expert elicitation, and Peterson & Godfrey (2014) note no empirical basis for their order;
   a rough check from the sourced values puts a sound 0.4 m oak's snap at 54–73 m/s (DOD 4
   upper bound 59.9 m/s), so a defensible model may sit near the top of the range. Tuning it
   to the expected value would be a fit, not physics.
4. **85/15 hardwood/softwood** (Plains urban inventories), not the draft's 60/40.
5. **WSEC 2006 original DI 27 values** (94/107 mph), not the copied variant.
6. **Trees are roughness** (Spec 17 anticipated it): realism, at the cost of re-checking the
   Phase 4 calibration and alignment in slice D, since the town's near-ground wind changes.
7. **Open-country trees** (shelterbelts, groves): the user's scope choice.
8. **Trees in Macdonald by Kent et al. (2017)** (v1.1): a porous plan area (1 − P3D) × the
   crown circle, P3D = 0.54 (P2D^0.38 for a leaf-on crown's optical porosity 0.15–0.25; the
   optical-to-aerodynamic relation Kent et al. use), and a plan-weighted height. v1.0's
   frontal-only trees gave no displacement height and read the town at 1.0–1.4 m. The model
   reads the treed town at ~0.7 m, inside Grimmond & Oke's 0.3–0.8 m for this kind of
   neighborhood and above v1.0's guessed 0.3–0.5 m, so TREE-11's band is the published one.
   Tornado season is leaf-on.
9. **Shelterbelts on a tenth of the field edges** (v1.1): one every ~600 m, as on Plains
   farms; a quarter of the texture's 125 m edges put a belt in nearly every 200 m window
   (z₀ ~0.5 m over the fields).
10. **Toppling in the view** (v1.1): until fallen trees are rigid bodies (TREE-07), the view
    topples a failed tree as a rigid rod about its root plate's lee edge (a snapped top about
    the break) under gravity, θ'' = (3g/2L)·sin θ, from its failure time; the fall direction is
    the sim's.

## Changelog

- v1.1 (2026-12-14, slice C build): roughness by Kent et al. (2017), with a porous plan area
  and plan-weighted height, and TREE-11's band from Grimmond & Oke (1999) (decision 8);
  shelterbelts on a tenth of the field edges (decision 9); root plate from AS 4970; per-lot
  streams; DOD 2 leaves 70% of the crown in all; the stem on the power-law profile in closed
  form; P-Δ measured; Cost section (exact failure bound); toppling in the view (decision 10).

- v1.0 (2026-12-10): approved for Phase 11. Values sourced (placement, allometry, wood,
  ForestGALES drag, C_reg, DI 27/28, Virot, sway); 85/15 types; open-country trees; trees as
  roughness (TREE-11, Spec 17); TREE-04/05 restated against the EF bounds and Virot's
  all-mode threshold; quasi-static rationale corrected.
- v0.1: draft at the user's request (2026-11-25): trees for the town, detail zone and lab.
