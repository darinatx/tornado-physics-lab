# Spec 15 — Trees

Status: Approved (v1.28) — Phase 11 slice C; v1.9–v1.11 Phase 12 (the storm's winds); v1.18: BL-053; v1.19: BL-108; v1.8 from the Phase 11 demo (2026-12-16: the user
asked to see trees stripped, broken and debarked). Scope agreed with the user 2026-12-10: trees in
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
  large trees; the share of streets is a look choice). *(v1.25)* Along a street that isn't one of the grid's they follow its line, at the
  same distance and setback (Spec 24).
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
| **Leaves stripped** (v1.8; not an EF DOD) | per tree, in eighths, on its peak crown wind: the share lost is a lognormal in the wind, Φ(ln(U/U_L)/0.25), with U_L the tree's own median, drawn about 35 m/s (hardwood) or 42 m/s (pine) with COV 0.12; so a hardwood population loses 5% at ~22 m/s, half at 35 and 90% at ~50 | the crown is drawn with the leaves left; stripped leaves fly (Rendering); no change to the load (decision 24) |
| **Debarked, stubs only** (DOD 5) | not simulated (sandblasting by small debris); shown on stubs past the DOD 5 expected wind (63.9 m/s hardwood, 58.6 pine) | view only, recorded as DOD 5 |

- DI 27/28 values are the original WSEC 2006 report's (Texas Tech, *A Recommendation for an
  Enhanced Fujita Scale*, Appendix A), not the widely copied variant (91/110 mph for DI 27).
- C_reg from tree-pulling tests (Nicoll et al. 2006, *Can. J. For. Res.* 36; Peltola et al. 1999;
  the ForestGALES species table: oak/beech 176–231, pines 98–165 N·m/kg on mineral soil).
- **Leaf stripping** (v1.8). No study gives a curve of leaf loss against wind for temperate
  trees; the anchors: in Hurricane Hugo (1,226 open-grown trees), damage began at ~17 m/s gusts
  and rose fastest up to ~36 m/s, with defoliation the worst damage for 5–40% of trees above
  28 m/s (Francis & Gillespie 1993, *J. Arboric.* 19); branches in a wind tunnel tear their
  leaves off past ~30 m/s (Li et al. 2021, arXiv:2101.04202); large hardwoods by EF2 houses
  (50–60 m/s) in the 2013 Moore tornado were "severely defoliated" but standing with most
  branches (Peterson & Godfrey, AMS SLS preprint). A hurricane's hours of wind strip at lower
  speeds than a tornado's seconds, so the median sits at the high end of the 30 ± 8 m/s those
  suggest: 35 m/s, 90% by 50 m/s (Moore). No data for pines; the EF scale gives conifers the
  same first damage, and needles are held more firmly than leaves: +20% (an estimate).
  The tree's median is drawn from its own seed (a separate stream, so no other draw moves).
  A downed tree's crown is stripped on the same rule; a debarked tree (DOD 5) has none left.
- Mode follows from the numbers: a big shallow-rooted tree uproots and a slender one snaps.
- **Fall direction** is the wind direction at the tree at the moment it fails, so the pattern
  of fallen trees records the vortex flow (convergence and the swirl's asymmetry).

### Debris

Everything a tree sheds or drops is debris with the tree's own wood (v1.2), so the DEB-16 ledger
balances: the tree's wood (`treeMass`) is its stem (`stemMass`) and its branch wood (the rest).
Each piece's source is the tree (an id below the houses', −2 − its index).

- **Small limbs (DOD 1)** shed `limbLoss` (15%) of the branch wood, as **twigs**: leafy twig
  sprays, 0.8 × 0.3 × 0.02 m, 0.3 kg (a rod in Spec 04's families, C_D·A 0.17 m², falling at
  about 5 m/s). One representative piece per tree, standing for as many twigs as its mass
  makes (fines' rule), from a seeded point in the crown, at rest.
- **Large branches (DOD 2)** shed another `branchLoss − limbLoss` (15%) as **branches**: bare
  rods of seeded diameter 25–75 mm and length 2–4 m, of green wood. One representative piece
  per tree, standing for as many as its mass makes, from a seeded point in the crown, at rest.
- **Snapped tops (DOD 4)** are thrown: the stem above the break (the stem's taper is a cone,
  so the part above z holds (1 − z/H)³ of its mass) and the crown's remaining wood above it.
  A rigid body in the heavy-debris world (Spec 04 v2.0), from the tree's pose at failure, at
  rest. The stub and the crown below the break stay standing.
- **Uprooted trees (DOD 3)** stay on their root plate's hinge. A windthrown tree's lee-side
  roots hold in bending as the windward ones pull out (the hinge of tree-pulling tests, Coutts
  1986), so the tree falls about the plate's lee edge and lies in its pit. Its whole remaining
  wood is the piece. Where its fall would reach a house or a slab (its lying stem and crown,
  as two boxes, overlap the house's slab footprint), it is a rigid body in the heavy-debris
  world from its failure, hinged there (a revolute joint at the lee edge, across the fall
  direction), so it falls onto the house through contact: an impact (Spec 10) with its mass
  and its contact speed, and it comes to rest on what it hit. Elsewhere its fall reaches
  nothing: it is laid where it falls (the view's topple, decision 10) into the permanent debris
  field at once.
  *(v1.19)* It starts to tip as a wall panel does, its top at `HEAVY.toppleSpeed`, and stays a body until it is down: still for
  `DETAIL.rubbleAfterS`, and lying on something past its hinge (the ground under its crown, a roof, a wreck), however full the heavy world is.
- **A fallen tree the wind swings back up** (v1.19) goes over the other way. Behind the core the wind blows back, and a tree that
  leaned on a house which has since gone is light enough to come up again. Back on its foot it rocks on about its root plate's other
  edge (its hinge from then on), if what is left of its turn lifts its weight over that edge, or the wind tips it over; if not, it
  stands on its plate, and stays a body.
- **A crown that starts inside something** (v1.19). A crown may overhang a roof or reach past a wall, and debris flies through
  standing trees, which aren't colliders. What the crown is more than `HEAVY.crownIn` into when the tree becomes a body, it doesn't
  push on: of a building none of its standing parts, whose branches bend and break against it as the tree goes down, so the stem comes
  to rest on it (a slab still stops the crown); of a loose piece nothing until the two are clear of each other. So too for
  a piece that breaks loose inside a crown.
- **As a rigid body**, a top or tree is two boxes: the stem (its length, the diameter at its
  base, the stem's mass) and the crown (its length, width and depth the crown's width, the
  branch wood's mass, so its real low bulk density). The wind acts on plates (Spec 09's
  `rigidAero`): the stem's two long faces at its C_D 1.0, and the crown as three orthogonal
  plates each of the crown's ForestGALES drag area (C_D at U_max × its frontal area), so the
  crown drags the same whichever way the wind meets it. Its contact friction, rest, sleep and
  retirement are the heavy world's.
- **Detail zone and lab** (v1.5): a top or fallen tree that reaches a detailed house is a body
  in that house's structure world (Spec 09), not the heavy world. Twigs and branches stay
  ordinary debris. The house it goes to:
  - **Uprooted tree:** the detailed house its fall reaches (the same test as above).
  - **Snapped top:** the nearest detailed house whose slab lies within the top's length plus
    the heavy world's house reach (10 m) of its foot.

  How it behaves there:
  - **Same body as in the heavy world:** shape, mass properties, plates and hinge. The wind acts
    on its plates every structure step.
  - **Contacts load members** through the house's load path, as any body's do (Spec 09). The
    first 0.1 s of a contact is an impact, spread as Spec 09 spreads one. A contact held longer
    loads at its full force: a tree lying on a roof puts its weight on the members under it.
    That held weight is not a hit: it doesn't wake rubble under it (only its arrival does).
  - **Same hinge** as in the heavy world, by the same joint (decision 19; v1.19).
  - **Its pose** goes back to the sim each detail step. The debris field keeps its piece for the
    mass ledger and the pass-through probes, and the view draws it.
  - **A free one thrown beyond the house's reach** (its center of mass farther from the slab
    than its length plus 10 m, the same reach that sent it) goes back to the heavy world with
    its pose and velocity, as the zone hands far light pieces back to the town. So does one sent
    to a house that has frozen.
  - **Its house doesn't freeze** while the tree still moves. When the house freezes, the tree is
    laid into the settled debris field where it lies.
- **Leaves** (v1.8) are not debris: foliage isn't in the tree's wood (`treeMass`, the DEB-16
  ledger), and is only 2–2.5% of a hardwood's above-ground mass and 6–7% of a pine's (Jenkins
  et al. 2003, *For. Sci.* 49). Stripped leaves are drawn as tracers (Rendering).
- **Lab:** its lots get trees by the lot rule (no street or country trees). A lab setup can turn
  them off.
- Impacts on houses by Spec 10 (component) and Rapier contact (detailed).

### Roughness (Spec 17)

Standing trees are roughness elements in Spec 17's Macdonald model, as porous ones: each adds
a frontal area of C_D(10 m/s)·A_c / 1.2 (its crown drag expressed as the bluff-body C_D the
model uses) plus its stem, and no plan area (crowns don't displace the flow the way a solid
block does). A fallen tree counts as rubble. So a treed suburb reads z₀ ≈ 0.3–0.5 m, and the
shelterbelts and groves roughen the open country around them.

### Rendering

Trunk and crown in low-poly. Broken trunks show stubs, and uprooted trees show the root plate.
Standing, fallen and thrown trees alike show their damage (v1.8):

- **Crowns as clumps** (High and Medium): a hardwood's crown is four leafy clumps (one on top,
  three around), a pine's three tiers. A clump's size follows the foliage on it: its area is
  the crown area left (`crownLeft`) times the leaves left, shared among the clumps still on.
  DOD 2 (large branches, 30% of the crown) takes one clump off; DOD 1 thins all of them.
  As leaves go, the leaves left turn toward the torn foliage's duller color (pale undersides,
  bark showing), up to halfway at none left. Low draws the crown as one blob sized the same way.
- **Bare limbs**: a tree that has lost leaves or branches draws its main limbs, one to each
  clump with a fork (a pine's spokes in its tiers), so a stripped crown shows as bare branches.
  A clump broken off leaves its limb as a stub (a fifth of its length). Drawn only for trees that
  have lost something.
- **Debarked** (DOD 5): every limb a stub, no leaves, the wood pale (bare sapwood).
- **Stripped leaves fly**: when a tree loses an eighth of its leaves, leaf tracers leave its
  crown, 0.4 per m² of crown area stripped (a 60 m² crown: 24 in all), each standing for its
  share of the leaves (fines' rule). They ride the Spec 01 field with a
  settling speed of 1 m/s (a leaf falling flat: √(2·LMA·g/(ρ·C_D)) with LMA 70 g/m², C_D 1.2,
  ≈ 1 m/s; Poorter et al. 2009 give 50–100 g/m² for deciduous leaves) and lie where they land
  until reused. At a tier's cap (High 6,000, Medium 3,000, Low 1,500) the oldest landed one is
  reused, never one still flying (v1.13); with no more room, new leaves are thinned alike at every
  tree, each standing for more, so those aloft stay a fair sample. (An EF4 strips ~9,000 m² of crown a
  second in the town: reusing flying ones recycled each after 2–3 s, before any rose.) The lab's ~120 trees
  keep all theirs. Drawn as points 1.5 m across, each a sprite of six leaves (a cluster),
  tinted the light greens of tumbling leaves (pale undersides up, lit through), seeded by the view
  (not the sim). Like the dust (Spec 06), they are tracers: they don't collide with houses. Standing trees lean by their computed deflection (the
physics value, no added sway). Damage colors (Spec 06) cover trees by their DOD.

Each part is drawn only for the trees that have it: a hardwood's crown in the hardwood crowns,
a pine's in the pine crowns, a broken top and a root plate only once a tree has failed that
way. Lower quality tiers (Spec 21) draw the same trees with simpler shapes (v1.6, decision 20):

| Shape | High | Medium | Low |
|---|---|---|---|
| Trunk (sides) | 6 | 5 | 4 |
| Hardwood crown | octahedron, subdivided once | the same | octahedron |
| Pine crown (sides) | 7 | 6 | 5 |
| Root plate (sides) | 8 | 7 | 6 |

Every tree is still simulated and drawn at every tier, with the same pose, size and color; a
tier changes only the shapes. (v1.8) A trunk is drawn with its top cap and no bottom (the bottom
is in the ground; a thrown top keeps both).

## Cost

Per damage step, a tree within the damage range (6 R_max, as houses) that is checked costs
one `windAt` at its crown's centre and a compare. A tree is checked only when its wind could
have reached its next threshold (limbs, branches, its failure bound, or DOD 5 once down): the
wind at a fixed point rises at most at the field's steepest rate, the core edge's gradient
√(S² + ir²)·V_max/R_max times the core's speed, doubled for the direction-dependent β, plus the
life cycle's changes in V_max and R_max and 1 m/s² spare. So a tree m below its threshold waits
⌊m / (rate · Δt)⌋ steps (at most 15, 0.5 s; 8 until v1.21), and a new roughness field rechecks every tree.
The result is the same as checking every tree every step (TREE-10). An EF4 at R_max 300 m has
~16,700 trees in range; the skip cut the step from 4.9 to 1.8 ms (one damage step, Apple M5). A tree's DOD 1–2 checks are two compares. The full load
(closed-form stem moments, the deflection and P-Δ at 1 m steps, σ(z)) runs only when the crown
wind passes the tree's lower bound on its mechanical failure wind: the load at 30 m/s with the
whole crown and the stem in uniform wind, with a 1.3 margin for P-Δ, scaled as U² above U_max
and as U^(2−N) below it (the load can't grow faster there), computed on the tree's first visit.
So it is exact: no tree fails a step later than the full check would have it. *(v1.10)* A tree's
stem nodes (their heights, lumped masses, EI and πd³) depend only on its geometry. They are
computed on its first full load and kept, so later loads repeat none of that arithmetic, with
identical results.

*(v1.9, Phase 12)* With the storm's ground winds (Spec 11 v2.1) a tree in the storm's hot zone is
checked too, beyond the damage range. The rate gains the storm's wind moving past: its steepest
slope (the RFD's edge, 0.025 m/s per m) times the core's speed plus 5 m/s for the drift, × the
storm's weight at the tree (1 − g). A tree beyond the damage range takes the vortex's outer flow
there instead of the core edge's gradient: (1 + α)·v_t(r)/r times the core's speed, doubled as
above, with the life cycle's V_max change scaled by v_t(r)/V_max, plus the 1 m/s² spare. The
storm's grid changes in steps at its rebuilds (Spec 11): a tree sees a step at most 8 damage
steps late. *(v1.10)* The hot zone's trees are found from a kept list: every tree within 250 m
beyond the zone, in the grid scan's order. The list is rebuilt when the zone leaves its circle,
so most steps do no grid scan over the zone's ~4 km. The same trees are visited, in the same
order. A failed tree
costs nothing more (DOD 5 by a compare). Standing trees' lean for the view scales from a
per-tree compliance (deflection per newton of crown drag at 30 m/s).

*(v1.11, Phase 12)* **Suction vortices** (Spec 01 v3.1) move a point's wind far faster than the
core does. Within their band (4·r_c either side of the orbit r_v) the rate gains their own: the
field's slope (at most the vortex's peak over r_c) times their speed past the tree (Ω·r_v plus
the core's speed), plus their strengths' cycle (0.25·Ω/0.7), for all N, doubled as above. A tree
outside the band waits no longer than the band takes to reach it (the core's speed plus 1.5×
the change in R_max per step). Everywhere, the rate gains the change in their weight m (the
ring's weakening and their peak, A·(|Δ(m·V_max)| + V_max·|Δm|)). Same results as checking every
tree every step, also for a core standing still where only the orbit moves the wind (TREE-10).

*(v1.21, Phase 14 slice D)* **Three things that cost less.** Same trees broken at the same steps (TREE-10).
- Outside 1.5 R_max the vortex's wind is flatter than at the core's edge, so the rate there is its own slope, (1 + α)·v_t(r)/r, at the nearest the core can come during the
  wait, doubled as above and with the life cycle's changes scaled by v_t(r)/V_max. Poles and parked vehicles (Spec 23), which use the same rate, wait longer too.
- The bound on a tree's failure wind has a margin of 1.3 on the load, so in strong wind thousands of trees passed it and had their full load worked out at every
  look without failing. The first time the wind passes it, the tree's own failure wind is found by halving (about 9 loads, once), for the wind profile worst for it, less 0.5%.
- A tree that waits costs one compare, before anything else is read. All trees are looked at when the wind anywhere comes to change 25% faster than before.

The town's ~22,000 trees (about 14,800 on lots and streets) are found through a 50 m grid. The
roughness field re-reads a tree only when its DOD changes. The view gets the trees whose state
or lean (beyond 1 cm or 2°) changed, as typed arrays. Measured cost: Spec 18 bench, slice C notes
in the phase doc.

Drawing (v1.6): vertices per frame for the default town's 22,263 trees (5,722 pines), all
standing: 5.77 M before v1.6 (every part drawn for every tree, unused ones at zero size), now
2.66 M at High (the same picture), 2.50 M at Medium and 1.15 M at Low. On this laptop's GPU the
trees' scene-pass time is within noise (about 0.4 ms with or without them, phone emulation at
Low); on a phone GPU at 1–2 G vertices/s, 5.8 M vertices is 3–6 ms of a 33 ms frame, so the
vertex count is the measure here (no phone to time on, Spec 21 v1.5).

Leaves (v1.8): a tree's next leaf eighth is one more threshold in the skip (so the leaves are
exact as the failures are), and a lost eighth sends the tree to the view. No sim cost otherwise;
the drawing adds the limbs only on damaged trees and the leaf tracers (a `windAt` each per frame,
on the main thread, at most the tier's cap). Measured: phase doc, demo follow-up.

Debris (v1.2): one twig and one branch piece per tree at most (the field's 3,000-piece pool
and its skip rule hold), a heavy body only for each snapped top and each uprooted tree whose
fall reaches a house or slab; the rest are laid into the permanent field (no step cost).
Measured: phase doc, slice C part 2.

*(v1.15)* **Holding stem points on their side** (decision 28) costs a distance check per moving
free tree and nearby building, and nine segment-against-envelope clips where the stem is within
reach of the building and below its top. Budget: 1% of a town step.

*(v1.19)* **Trees that fall in a full heavy world** stay about 2 s each: 20 to 25 of them at a time through the core's passage, where the
heavy world holds 500 to 900 bodies, and 11 on average over a whole storm. Measured (`bench:ab`, Apple M5): the heavy step takes 16% more
(2.27 → 2.63 ms in the town scene, 1.34 → 1.56 in the detail one), inside its 4 ms budget; the scenes as a whole +5% and −6%. What a crown stands in is looked for once, when the tree is taken, among the buildings
and pieces within its reach; Rapier asks about a crown's contacts only while it stands in something.

## Parameters

In `src/config/trees.ts`, each with unit and source.

## Acceptance criteria

- **TREE-01**: Placement: trees are seeded, never inside a footprint, slab, part or street, lot
  counts match the configured ranges across seeds, and the default town's canopy cover is
  12–25%. In the mixed town no trunk stands on a driveway either (v1.12, CITY-11). Its
  downtown has trees of its own (v1.16; Spec 05, CITY-15).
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
  mass (DEB-16 ledger balances: twigs, branches and the fallen piece sum to the tree's wood, less
  a snapped stub's); a top is thrown and an uprooted tree whose fall reaches a house falls onto
  it as a hinged body and hits it (Spec 10); a tree falling onto a detailed house loads its
  roof members by contact (part 2b).
- **TREE-08**: Zero pass-through for trees and tree debris against houses and slabs. *(v1.15)* No
  point of a free tree's or top's stem ends a step on the other side of a standing wall, roof
  section, gable or upper floor of a house, or a standing part of any other building type (Spec 22),
  from where it began it, however it is thrown, caught between two surfaces, or pushed by the wind.
- **TREE-09**: Determinism: same seed and inputs → same trees, failures and falls.
- **TREE-10**: Cost: town tree checks fit the damage step budget (measured; town at the same
  speed within 10%).
- **TREE-11**: Roughness: with trees, the default town's z₀ is 0.3–1.0 m (from Grimmond & Oke
  1999's low-height residential with trees, 0.3–0.8 m, to Wieringa et al. 2001's 1.0 m
  "skimming" class; Spec 17 measured 0.18–0.22 m without them), and falls as trees go down
  (v1.7, decision 21).

- **TREE-12**: In the detail zone, a tree whose fall reaches a detailed house is a body in that
  house's structure world. It hits the roof and comes to rest on it. Its held weight loads the
  members under it: a heavy tree fails connections there that the same roof holds with no tree
  on it. It passes through no member, wall or slab, and is laid into the settled field when the
  house freezes. A top thrown beyond the house's reach goes back to the heavy world with its
  pose and velocity.
- **TREE-18** *(v1.18)*: However many trees are hinged in one structure world, each stays on its hinge (within 5 cm) and none
  moves farther in a step than its speed takes it (within 5 cm), when another joins them too.
- **TREE-19** *(v1.19)*: Trees uprooted in a full heavy world all come down: each ends lying on the ground or leaning on something past
  its hinge, and none is laid to rest before; a broken pole likewise, in calm air too. One whose crown starts inside a standing house, or with a
  heavy piece in it, falls like the others: never faster than its fall and the wind take it (no body over 40 m/s in a 60 m/s wind), and its stem stops on the house.
  A fallen one the wind swings back up to where it stood goes over the other way; it isn't held upright by its hinge. A leaning
  pole whose tip a wall's end pushes along its hinge's axis isn't thrown either (under 25 m/s).
  A tree that lands lies still: it comes back up less than 2.5°, on its hinge within 2 cm, and is at rest within 5 s.
  One that rests on its crown alone goes back to the heavy world, and falls on, when the part of the house or the car under it goes (DEB-49).
- **TREE-22** *(v1.22)*: What keeps the ground from throwing a hinged tree back up holds it against nothing else: the wind swings one up, and a loose piece that hits it from below
  throws it, as high (within 1°) and as soon (within 0.1 s) as without it.
- **TREE-23** *(v1.24)*: A snapped top without a body is drawn coming down about the break along the fall direction, never going up, until its tip is on
  the ground (within 1 cm), or it hangs down a stub longer than itself. Then it isn't placed again.
- **TREE-13**: The lab has trees on its lots by the lot rule, seeded like the town's (the same
  seed and layout give the same trees); a setup can turn them off.
- **TREE-14**: Drawing per tier: each part mesh draws only the trees that have that part (a
  standing tree draws its trunk and one crown); every tier draws every tree with the same
  instance poses and colors, only the shapes differ, each lower tier's shapes having no more
  vertices than the tier above; the default town's trees draw at most 2.7 M vertices at High and
  at most 45% of High's at Low.
- **TREE-15** *(v1.8)*: Leaves: a tree's leaves left are 1 − round(8·Φ(ln(U_peak/U_L)/0.25))/8
  of its peak crown wind, for standing and downed trees, and none once debarked; the medians'
  population is lognormal about 35 m/s (hardwood) and 42 m/s (pine) with COV 0.12, drawn from
  each tree's seed without moving any other draw; with the skip, every tree's leaves are the
  same as checking every tree every step.
- **TREE-16** *(v1.8)*: Drawing damage: at High and Medium a crown draws as clumps (hardwood 4,
  pine 3), DOD 2 takes one off, and the clumps' area follows crown left × leaves left; a tree
  that has lost leaves or branches draws bare limbs, a lost clump's as a stub, all stubs and pale
  wood once debarked; trees that have lost nothing draw no limbs. TREE-14 still holds.
- **TREE-17** *(v1.8)*: Stripped leaves: a tree losing leaves releases leaf tracers from its
  crown in proportion to the crown area stripped, carried by the wind field and settling at
  1 m/s, lying where they land; at the tier's cap the oldest landed are reused and new ones thinned evenly, never cutting a flight short (v1.13); the same seed and run
  give the same leaves. A cluster still draws when it is seen small (v1.13): its cut-out threshold is
  below the share of the sprite its leaves cover; and the storm view, which hides the sim's own dust,
  leaves them showing (v1.13). The wind that carries a leaf is looked up every 0.05 s of its flight, however many draws that
  is, the leaves in turn, so that every draw does its share (v1.23).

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
- Debarking is not simulated (DOD 5 is recorded by wind, not by debris). It is debris that
  debarks a tree, with bending (Frelich & Ostuno 2012), and in Moore standing trees by EF5
  houses were debarked and stubbed without falling (Peterson & Godfrey); here only downed and
  snapped trees reach DOD 5.
- **Leaf stripping** (v1.8) is by the peak 3-s gust, as all damage is, not by exposure time;
  a downed crown is stripped by the wind at its standing crown's height. Stripped leaves don't
  change the tree's drag (decision 24) or the roughness, and as tracers they pass through
  houses (they are drawn, not debris).
- No soil moisture (uprooting capacity is for average mineral soil); no decay beyond the
  knot factor and MOR scatter.
- **Uprooted trees stay hinged** (v1.2): none is carried off its root plate (violent tornadoes
  do carry and debark trees; their own carried trunks are left out), but one in the way of a house
  sliding off its foundation, which tears it loose (v1.14, Spec 04 v3.9). The root plate's soil
  isn't debris, and the plate itself isn't a collider.
- **In a detailed house's world** the hinge is the plain one: a tree that comes back up there stops upright (decision 33 is the heavy
  world's; not looked at there, v1.19).
- Shed wood is split by crown area: DOD 1 and 2 shed the branch wood in the share of crown
  area they remove (no sourced split of a crown's wood by twig size).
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
10. **Toppling in the view** (v1.1; v1.2): an uprooted tree laid where it falls (decision 13)
    is toppled by the view as a rigid rod about its root plate's lee edge under gravity,
    θ'' = (3g/2L)·sin θ, from its failure time, in the sim's fall direction. A tree or top that
    is a rigid body is drawn at the body's pose.
    *(v1.24)* So is a snapped top that got no body (a full heavy world, or none), about the break: past level, until its tip is
    on the ground, or until it hangs down the stub where the stub is the longer of the two.
11. **Debris with the tree's wood** (v1.2): twigs, branches, top and fallen tree carry the
    tree's mass (TREE-07, DEB-16), one representative piece each for twigs and branches (the
    pool is shared with the houses' debris; v1.0's 3–5 branch pieces per tree would fill it from
    trees alone, ~130 events/s in the EF4 town pass).
12. **Uprooted trees hinge at the root plate** (v1.2): tree-pulling tests and windthrow show
    the plate rotating about its lee edge with the lee roots holding (Coutts 1986); a free
    uprooted tree would slide at ~30 m/s (its crown's drag beats friction), which windthrow
    fields don't show.
13. **A rigid body only where the fall meets something** (v1.2, cheapest representation): a
    hinged tree whose fall reaches no house or slab ends where the analytic topple puts it, so
    simulating it buys nothing; ~2,500 uprooted trees in the EF4 town pass would otherwise
    triple the heavy world's bodies. Snapped tops are always bodies (thrown: a big crown's drag
    at failure is twice the top's weight), at any weight (v1.26).
14. **The crown as three orthogonal plates** of its ForestGALES drag area (v1.2): a porous crown
    drags about the same whichever way it faces; a solid box face would give it 5× too much.

15. **Soft CCD only for tree bodies** (v1.3, cost): full CCD's test (moving more than half the
    thinnest dimension a step) put about half the thrown tops on it, since a stem is thin. But a
    tree body spans metres, more than any step's travel, so soft CCD's predicted contacts stop
    it. Full CCD's sweeps of its large hull cost 8% of the heavy step. Checked with zero
    pass-through.

16. **One hull for a top snapped in its crown** (v1.4, cost): every thrown top in the EF4 town
    pass breaks inside its crown. The crown then runs the stem's length, and the stem lies inside
    the crown's hull except for its thin tips. One convex hull of both (stem corners and crown
    points) is the same contact shape. It keeps the two parts' mass, center of mass and inertia,
    and hits as the crown does. Rapier's step costs about half as much per top. An uprooted tree,
    whose crown starts partway up, keeps its two shapes (its bare stem props it on a roof).
    A tree's houses are counted within reach of its stem's nearest point, not its foot.

17. **Trees near detailed houses in the structure world** (v1.5): a stand-in can only pass a hit
    on as a push on one member. In the structure world the tree's contacts load the members it
    touches through the house's load path. A held contact loads at full force after the 0.1 s
    impact: a resting weight is a sustained load, not an impulse (the wood-crush spread is for
    the arrival). Twigs and branches stay ordinary debris: they're under 40 kg and the town's
    light model already hits members.
18. **Lab trees by the lot rule** (v1.5): the lab is the town's lots at full detail, so it gets
    the lot rule. No street or country trees: the lab has neither.
19. **The hinge is an impulse joint in both worlds** (v1.5; the heavy world's v1.19). A reduced-coordinate (multibody) joint leaves its
    body nothing but its turn. A contact that pushes along the hinge's axis then has next to no lever on it, and the solver answers with
    whatever impulse makes up for that: 10¹⁸ N·s on a leaning pole whose tip was 8 cm into the end of a wall, which left at 3.3 million m/s;
    33 kN·s on a 3.6 t tree in a structure world, thrown back upright (v1.5). At the hinge itself the ground's push held a pole upright for good
    in the same way. An impulse joint gives a little every way, and the contact pushes the body off by its mass. The heavy world had
    the other joint because an impulse joint blew up there (a tree at 108 m/s): decision 29's fault in Rapier, found later. With
    that avoided it holds, given 16 more solver rounds (v1.22: 6, decision 35): a crown lands near the hinge with the weight far out, and in the
    world's 4 rounds the ground gave more than it took to stop the tree, which came 19° back up. They are run for a hinged tree and what
    it touches, and cost nothing that a replay of the town scene could show (it sleeps the sooner). Of 108 poles set with their tips in a wall's end, the multibody joint threw 54, this one none (TREE-19).
20. **Simpler shapes on the low tiers, no impostors** (v1.6, cost): measured, the town's trees
    are within noise of the scene pass on this laptop's GPU, and their cost on a phone is their
    vertex count. Drawing only the parts a tree has halves it at every tier with the same
    picture; fewer sides and an unsubdivided crown take Low to 20% of before. A far impostor
    (a camera-facing card) would save Low's last ~50 vertices a tree, at the cost of a crown
    texture, a shader and a per-frame near/far split of 22,000 trees on the CPU. Not worth it at
    that count. *(v1.20)* There is a near/far split now, but no cards: beyond the distance where it can't be seen, High's trees too are
    drawn in Low's trunk and one-piece crown (Spec 06 REND-45, decision 26). It is looked at only when the camera has moved, and only the trees that cross the limit are written.
21. **Hardwood crowns are elliptical** (v1.7, slice D validation): the diamond (½ × width ×
    length) fits a pine's cone, but an open-grown hardwood's crown is rounded (i-Tree's crown
    shapes: broadleaves as ellipsoids, conifers as cones; Nowak 1996), 57% more frontal area.
    With the diamond, hardwoods uprooted at a median 138 mph against DI 27's 76–118 (WSEC 2006,
    Appendix A) and half the trees had failed by 56.5 m/s (Virot 42); with the ellipse every
    DI 27/28 mode is inside its bounds (TREE-04). It raises the town's z₀ from 0.72 to 0.88 m:
    above Grimmond & Oke's 0.3–0.8 m class, which describes trees as a minor feature, but below
    Wieringa et al.'s (2001) 1.0 m "skimming" class; the town's 11–20 m trees over one-storey
    houses stand between their 0.5 m class ("no high trees") and that one, so TREE-11's band
    runs to 1.0 m. The branch-loss shares (DOD 1–2, estimates) aren't moved: lowering them
    brings TREE-05 in but takes the snap winds below DI 27/28's lower bounds, so the two
    datasets disagree there; TREE-05's +16% goes to the backlog (the model's snap wind rises
    with DBH, 34 → 53 m/s, where Virot found little dependence).
22. **A free tree at rest sleeps in the wind it came to rest in** (v1.7, the cost of
    decision 21; Spec 04 v2.15 applies it to every heavy body): a top or thrown tree still for DETAIL.rubbleAfterS is in equilibrium with
    what holds it, a house it leans on, a snag, another body, not only ground friction. It
    sleeps holding that horizontal wind force and wakes when the force changes by
    HEAVY.hingeWake of itself, in size or direction (the rule a hinged tree at rest already
    follows, with a force for its moment). Before, only friction counted, so a tree leaning on a house stood
    still and awake: 44 of the town scene's 176 tree bodies. The 57% larger crowns had put
    57 more trees in that scene's heavy world (+25% heavy time); a sleeping body is retired to
    the field, as any settled one.
23. **Tree bodies don't collide with each other** (v1.7): crowns are porous and intermesh
    rather than meet as solids, and a falling tree already passes through standing ones (they
    aren't colliders). As two rigid hulls, a tree uprooted where a falling one's crown lay was
    created deep inside it, and the jointed pair was pushed apart at 10⁸ m/s within two steps,
    which hung Rapier (20 s pass, seed 7). Trees still hit houses, the ground and all other
    debris. Nor is a hinged tree held by a snag: its joint holds its foot at the root plate,
    and the pin's sliding it back along the ground would fight the joint.
24. **Leaf loss changes the picture, not the load** (v1.8). A leafless crown has 0.55–0.77 of an
    in-leaf crown's drag at 10 m/s, the ratio rising with speed (Koizumi et al. 2010, three
    poplars), so stripping eases a tree's load, and Francis & Gillespie argue it saves trees from
    snapping. But the high-speed drag here (ForestGALES's C_D at U_max, held above it) comes from
    crowns streamlined and shedding in the tunnel, and the failure winds are checked against
    DI 27/28 (TREE-04), set from trees that were being stripped as the tornado loaded them. Taking
    the leaves off the drag again would count it twice, with no data at tornado speeds to say by
    how much. So the leaves are recorded and drawn, and the load is unchanged.
25. **Leaves in eighths, as one more skip threshold** (v1.8). A continuous leaf share would need
    the true peak wind, which the skip doesn't see between checks; eighths have thresholds, so the
    skip stays exact (TREE-15) at the cost of more checks of trees in the stripping band. Trees
    differ in their medians, so a stand strips smoothly though each crown goes an eighth at a time.
26. **Clumps, limbs and stubs at no cost to undamaged trees** (v1.8). The four clumps (octahedra)
    have the vertices of the one subdivided octahedron before; the limbs are their own mesh, drawn
    only for damaged trees; the clump sizes and stubs are per-tree values read in the vertex
    shader, so nothing is rebuilt as a tree is stripped. The trunk's hidden bottom cap goes,
    which pays for the pines' tiers.
27. **Leaf tracers on the view's side** (v1.8): like the dust, the flying leaves are for the eye,
    carry no load and hit nothing; the view seeds them, so the sim pays nothing and its results
    don't depend on them. (v1.23: a leaf moves at every draw, but its wind is looked up every 0.05 s, the step
    that was the limit all along at slow draws; at 120 draws a second it was looked up six times as often, for 6,000 leaves.)
28. **Stem points held on their side of a building's surfaces** (v1.15, BL-081). A top is metres
    long and light at its ends. Caught by two surfaces in one step (a slab stops its crown, the wind
    drives on its butt) it spins, and the contact solver, which sees each contact as it was when the
    step began, let a stem end through a roof or wall: about 1 throw in 35,000 at a lone house, 1 in
    300 at the other building types, 2 tops in 30 town passes. It isn't tunnelling, so more look-ahead
    doesn't stop it. After each step the nine points of a free tree's stem are therefore followed
    against the building's standing surfaces (Spec 10's envelope and Spec 22's, openings left out), as
    its hull points already are against slabs (v1.7). If any crossed, the body is set back along that
    surface's normal by the deepest crossing (1 mm clear), and the crossing point's velocity into the
    surface is taken out by an impulse at that point: an inelastic contact, which turns the body as
    well as stopping it. If the set-back would put it through another surface or into a slab, it keeps
    the pose it began the step with. Full CCD wasn't used: it cost 8% of the heavy step (decision 15)
    and doesn't stop a body turned by the solver. A hinged tree is left out (its joint holds its foot;
    none crossed in the seeded passes).
29. **A structure world's hinges are solved one at a time** (v1.18, BL-053). Rapier 0.19.3's SIMD build solves impulse
    joints four at a time once four of a kind are awake together, and that path leaves out where a body's
    center of mass lies from its origin. A tree's origin is its foot, so the step the fourth hinged tree woke, all four were set
    back along their stems by that distance, 6 to 12 m, with no speed to show for it, and pulled back through the
    houses in the next steps (hits of up to 35,113 m/s). Four hinged boxes on bare ground do the same: with their
    centers 5.5 m from their origins they move 5.5 m, with their origins at their centers they stay. A joint
    with limits isn't solved that way, so the hinge gets limits of ±180° about its pose at the start, which a tree lying on the
    ground or a roof never reaches: the same free revolute hinge, solved singly. The other ways cost more: a multibody joint
    fails (decision 19), and moving the body's origin to its center of mass would change every pose sent for a tree
    and still leave the hinge on a path known to be wrong.

30. **A hinged tree is at rest when it lies on something past its hinge** (v1.19, BL-108). A full heavy world makes room by retiring what
    sleeps or creeps on the ground, and a tree starts from rest with its foot there: 879 of 931 were laid to rest standing, most in the
    step they were taken. Speed or time can't tell a tree that begins to fall from one that has fallen; what holds it can: gravity
    turns it about its hinge until something past the hinge carries it. One the wind drops before its weight is over the hinge does stand
    again on its plate (it is a body still, and the next gust can take it down). Nor does one sleep that lies on nothing: held up by the wind
    alone, two trees and a pole hung there at the storm's end. One upright on its foot isn't lying on what lies against it.
31. **A crown doesn't push on what it starts inside** (v1.19). As a solid hull 0.4 m into a wall it was pushed out: a 3.7 t pine left
    at 930 m/s, and at 70 with the joint of decision 19. Real branches give way, which is what a crown inside a building already stood for. By building, not by wall: a hull let through one
    roof section would catch under the next. The stem, a collider of its own, never starts inside anything standing (trunks keep 1.5 m from walls), so nothing goes
    through the house. A top broken inside its crown is one hull (decision 16) and is left as it was.
32. **A hinged tree starts with its center of mass moving as it turns** (v1.19). The heavy world's old joint dropped the speed its body was given, so
    the tip's 1.5 m/s was lost and every tree waited for the wind to start it. This one keeps it, if the two speeds agree.
33. **A tree that comes back up rocks over its plate's other edge** (v1.19). The joint can pull, so it stopped a tree dead at 90° that came up
    at 9 m/s, and 17 stood like that at the end of a whole storm. An uprooted tree's roots are out of the ground and hold nothing down: it is a
    block rocking on its foot (Housner 1963), which keeps 1 − 2·m·R²/I of its turn as the other edge takes over. It is made a new body
    there, as one torn off its hinge is (Spec 04 v3.9), which costs nothing until it happens.
34. **A fallen tree is noted under what its crown lies on too** (v1.19). What lies on a house or a car goes back to the heavy world when that
    goes (Spec 04 DEB-49, Spec 23 VEH-07); for a tree, only what its stem touched counted. Most rest on their crown, so at the end of a
    storm 20 or so hung at 45 to 70° over houses that had since come down. The crown counts in six slices, each as the box round it: a little
    more than it touches, so that now and then a tree is looked at again for nothing.

35. **A stop instead of ten solver rounds** (v1.22). The 16 rounds more that keep the ground from throwing a hinged tree back up are run for all the library solves along with
    it, hundreds of bodies: 25 trees, 2% of the bodies, took a quarter of the solver's time. Rounds only while a tree lands gained little, as in a storm a dozen are always near
    something. So the heavy world has 6, and after each step says what the joint and the bounce allow: a hinged tree comes back up no faster than its bounce (0.1 of how it came
    down), what the wind less its weight adds in the step, and 0.02 rad/s; it turns about its hinge only; its foot is on the hinge; and one sunk into the ground turns back out of it
    about the hinge, not up as a whole. What something loose gives it, it keeps. The 3.7 t pine springs back 0.4 to 0.7° (0.1 to 1.5° with 16 rounds). With 4 rounds trees
    shivered where they lay, and half as many again stayed awake.

## Changelog

- v1.28 (2026-12-30, Phase 16 slice D2): in generated towns of all types trees in open country stand along the lines between fields, by creeks and in groves, 150 to 235 a km² (Spec 24, TOWN-59 and decision 58), in place of rows along the plan's squares. The hand-made towns' are unchanged. Approved.
- v1.27 (2026-12-30, Phase 16 slice D): the open country of small and rural generated towns has shelterbelts and groves too, laid out tile by tile (Spec 24, TOWN-59), with these figures: 275 to 295 trees a km² against 304 round the hand-made towns. No tree of the two hand-made towns moves. Approved.
- v1.26 (2026-12-29, Phase 16 slice C): a snapped top is a body however light it is (decision 13 said so; the code left those under 40 kg to the light model). A light piece
  meets a slab only where its middle is, for a tree its foot, so a 23 kg top's stem slid through a swept slab for 0.9 s (TREE-08; found by the storm over generated streets). One
  tree in 500 has such a top, in the hand-made towns and the generated ones alike. **Cost:** at that share, under one body more in an EF4 pass over the mixed town. Approved.
- v1.25 (2026-12-28, Phase 16 slice A): street trees along any road. No tree of the two towns moves. Approved.
- v1.24 (2026-12-27, BL-126): a snapped top that got no body is drawn down to the ground (TREE-23). The table of its fall ended at 90°, so it stayed level in the
  air at the height of the break and was placed again at every draw. Rare: in an EF4 pass over the town all 356 tops are heavy enough for a body, so it takes a
  heavy world that is full or off. **Cost:** none added; such a top is now left alone once it is down. Approved.
- v1.23 (2026-12-27, Phase 14 slice F): a flying leaf's wind is looked up every 0.05 s, not at every draw (TREE-17, note in decision 27). **Cost:** 6,000 flying leaves 0.81 ms a draw before, 0.32 now. Approved.
- v1.22 (2026-12-24, Phase 14 slice D): hinged trees in the heavy world: 6 solver rounds more, not 16, and a stop against being thrown (TREE-22, decision 35). **Cost:** 0.2 ms a physics
  step less in the EF4 pass over the mixed town; the stop reads 25 bodies' turn once more a step. Approved.
- v1.21 (2026-12-24, Phase 14 slice D): trees are looked at less often, and their full load is worked out far less often (Cost): 0.71 → 0.43 ms a physics step in the EF4 pass over
  the mixed town, with the same result (TREE-10). Approved.
- v1.20 (2026-12-24, Phase 14 slice B2): far trees in Low's shapes at every tier (Spec 06 REND-45; note in decision 20). Approved.
- v1.19 (2026-12-24, BL-108): uprooted trees fall in a full heavy world too (TREE-19, decisions 30 to 34, Spec 04 DEB-51), a crown that
  starts inside a house or a flying piece isn't thrown, one the wind swings back up isn't held upright, and one lying on its crown falls on when what is under it goes. The heavy
  world's hinge is an impulse joint now, as the structure worlds' is: the other threw poles and trees that a wall pushed along the hinge's axis (decision 19). Approved.
- v1.18 (2026-12-23, BL-053): the hinges of trees on detailed houses are solved one at a time (TREE-18, decision 29). From the
  fourth tree on they jumped 6 to 12 m through the houses. Approved.
- v1.17 (2026-12-22, Phase 13 slice D): a tree that falls across a power line loads its two poles (Spec 23,
  UTIL-04). The checks' rate bound moved to `src/core/wind/rateBound.ts`: poles and vehicles use it too. No
  tree falls differently. Approved.
- v1.16 (2026-12-22, Phase 13 slice C): the mixed town's downtown is planted (Spec 05 v1.7): street trees in the grass
  strips, in green pockets, on the plazas' lawn and in the park, never on paving; the hospital and the schools too. The same trees by the same model
  (setting "street"), each redrawn until its crown fits its place, on a stream of their own. Approved.
- v1.15 (2026-12-22, Phase 13, BL-081): the stem points of free trees and tops are held on their
  side of a building's standing surfaces (TREE-08, decision 28, Cost). Approved.

- v1.14 (2026-12-22, Phase 13, BL-032): a sliding house tears an uprooted tree in its way off its hinge
  (Spec 04 DEB-35). Approved.
- v1.13 (2026-12-21, Phase 13 slice A): flying leaves show at any distance (TREE-17; the user never saw
  any). The storm view hid every point layer, meaning only the dust its own volume replaces: it now hides
  the dust alone. The sprite's cut-out was above its average cover, so every cluster beyond about 80 m was dropped.
  Seen far off a cluster now draws as at most its 1.5 m square, less than the ~10 m² of leaves it stands
  for. And at the cap flying leaves were recycled within seconds of leaving their tree: now only landed
  ones are reused. Approved.
- v1.12 (2026-12-21, Phase 13 slice A): the mixed town's driveways (Spec 05 v1.3): a tree that would
  stand on one isn't planted; the rest are the houses-only town's trees. Approved.
- v1.11 (2026-12-18, Phase 12 slice C): the checks' rate bound with suction vortices (Cost;
  TREE-10 with them). Approved.
- v1.10 (2026-12-18, Phase 12 slice B, buying back the storm's winds' cost): a tree's stem nodes
  are kept after its first full load, and the hot zone's candidate trees are kept as a list. Both
  give identical results (same bench fingerprints). Measured cost: Phase 12 slice B notes.
- v1.9 (2026-12-18, Phase 12 slice B): trees in the storm's hot zone are checked (Spec 11 v2.1),
  with the storm's wind in the checks' rate bound and the outer flow's rate beyond the damage
  range (Cost). Approved.

- v1.8 (2026-12-16, Phase 11 demo): leaves are stripped in eighths by each tree's peak crown wind
  (TREE-15; medians 35 m/s hardwood, 42 m/s pine) and fly as tracers (TREE-17); crowns draw as
  clumps that thin and break off, over bare limbs and stubs, pale once debarked (TREE-16);
  decisions 24–27. Load and failures unchanged.

- v1.7 (2026-12-14, Phase 11 slice D): a hardwood's crown has an elliptical silhouette,
  π/4 × width × length (decision 21), for its load and the roughness; TREE-11's band runs to
  1.0 m. TREE-04 passes; TREE-05 reads 48.8 m/s, +16% (BL-045). A free top is held above the
  floor under each of its hull points, not only under its foot: a top spinning at 10 rad/s put
  its tip 20 cm into a slab its foot wasn't over (TREE-08, 20 s pass). Full CCD for fast tops
  was tried and isn't needed with it (and cost heavy time). Decision 22 (a free tree at
  rest sleeps in the wind it came to rest in) buys back the larger crowns' cost; decision 23
  (tree bodies pass through each other) fixes a solver blow-up that hung a run. A tree's
  houses are built from its crown's lowest point, not its centre (a 14 m top's crown on a roof
  had none), and a snag lets go of a body a contact pushes past it.

- v1.6 (2026-12-14, slice C part 2c): each part drawn only for the trees that have it; simpler
  shapes at Medium and Low (decision 20, TREE-14); no far impostors.
- v1.5 (2026-12-14, slice C part 2b): trees near detailed houses are bodies in the structure
  world, and their held contacts load members at full force (decision 17, TREE-12); lab trees
  by the lot rule (decision 18, TREE-13); each world's hinge formulation (decision 19); a top
  thrown beyond its house's reach goes back to the heavy world.
- v1.4 (2026-12-14, slice C part 2, cost): one hull for a top snapped in its crown (decision 16);
  a tree's house reach measured from its stem.
- v1.3 (2026-12-14, slice C part 2, cost): soft CCD only for tree bodies (decision 15).
- v1.2 (2026-12-14, slice C part 2): debris with the tree's wood (twigs and branches as one
  representative piece each, snapped tops thrown, uprooted trees hinged at the root plate and
  bodies only where their fall reaches a house or slab; decisions 11–14); TREE-07 restated;
  detail zone and lab trees moved to part 2b.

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
