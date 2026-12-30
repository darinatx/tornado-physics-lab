# Spec 03 — Damage Model

Status: Approved (v2.24) — component houses (EF Damage Indicator 2), with debris impacts (Spec 10)

## Purpose

Decide which individual parts of a house fail, in what order, and what that adds up to as a
survey-style Degree of Damage (DOD) and EF estimate.

## Model

### Damage indicator and degrees of damage

Houses use EF-scale Damage Indicator 2 (one- or two-family residences). Speeds in mph,
3-second gust:

| DOD | Damage | Lower | Expected | Upper |
|---|---|---|---|---|
| 1 | Threshold of visible damage | 53 | 65 | 80 |
| 2 | Loss of roof covering (< 20%), gutters, siding | 63 | 79 | 97 |
| 3 | Broken glass in doors and windows | 79 | 96 | 114 |
| 4 | Uplift of roof deck, > 20% covering lost; garage door collapse | 81 | 97 | 116 |
| 5 | Entire house shifts off foundation | 103 | 121 | 141 |
| 6 | Large sections of roof structure removed | 104 | 122 | 142 |
| 7 | Top-floor exterior walls collapsed | 113 | 132 | 153 |
| 8 | Most walls collapsed except small interior rooms | 127 | 152 | 178 |
| 9 | All walls collapsed | 142 | 170 | 198 |
| 10 | Slab swept clean | 165 | 200 | 220 |

*Values transcribed from the EF scale's DI 2 table (WSEC 2006); to be checked against the
source document.*

### House layout (components)

A one-story gable house, ridge along its width (two-story homes put a ground story under it: Spec 22).
With n_x = max(2, round(W/4)) columns along
the width and n_e = max(2, round(D/4)) along the depth:

| Component | Count | Notes |
|---|---|---|
| Wall panels | 2·n_x + 2·n_e | about 4 m wide each, full wall height |
| Window panes | one in ~60% of non-garage panels | 1.2 × 1.2 m |
| Garage door | 0 or 1 | front wall, end panel |
| Siding | 1 per wall panel | a layer on the panel; stripped panels show bare sheathing |
| Roof sections | 4·n_x | per column: front and back slope × eave and ridge row; each has a covering layer and a deck layer |
| Roof bays (rafters) | n_x | each carries the 4 sections of its column |
| Interior partitions | 2 | |
| Interior core room | 1 | a closet or bathroom: short spans, many intersecting walls; the last thing standing |
| Anchorage, slab | 1 each | |

Roof sections in the end columns *and* the eave row are **corner** sections (highest
suction); the rest are **field** sections.

### Capacities and fragility

Each component has a capacity (Pa of net load from Spec 02) and fails permanently the first
time its load exceeds it:

```
capacity = base(part) × class factor × house quality × component scatter
house quality ~ lognormal(1, β = 0.12), shared by the house
component scatter ~ lognormal(1, β = 0.18), independent per component
                   (β = 0.35 for roof covering: nailing, sealing and age vary a lot)
```

### Dependencies and cascades

- A roof section's covering and deck only carry load while its bay stands; a bay failure
  takes its four sections with it.
- **Bearing walls:** each roof bay's rafters bear on the top plate of the front and back walls,
  and the two end bays also on their gable end walls. The top plate can bridge one missing
  panel but not two in a row. So a bay collapses when the panel under it and an adjacent panel
  on the same wall are both down, or (end bays) when half its gable end wall is down. A
  collapsed bay drops onto the slab rather than being lifted away.
- **Progressive roof failure:** a bay's capacity drops 15% for each failed neighboring bay,
  since the load it shared now concentrates on it.
- **Bracing:** a wall panel is 1.6× stronger while the roof bay above it stands (eave walls
  use their own column's bay; end walls use the end bay).
- **Progressive wall failure:** a panel's capacity drops 20% for each fallen neighbor on the
  same wall, since walls lean on each other.
- **Corner bracing:** where two walls meet, each braces the other: a corner panel is 1.4×
  stronger while the perpendicular wall's corner panel stands. Corners are typically the last
  walls standing in real EF3–EF4 damage.
- **Open house:** once half the wall panels or the whole roof are gone, the remaining panels
  carry wind on both faces like a free-standing wall (net C_p 1.3, Spec 02).
- Interior partitions load up only once at least half the exterior panels are down; the
  interior core room only once three quarters are down.
- The anchorage can fail (the house shifts) while at least half the wall panels stand. The house then
  slides 2 m downwind in 1.5 s (`SLIDE`, v2.16; what it moves: Spec 04). Some 70 kN of wind at the
  capacity (1.6 kPa on 42 m² of wall), less friction, on a 15–20 t frame gives 3–4 m/s². Its damage is judged as
  before while it slides.
- The slab is swept once every wall panel, partition and the core room are down and the lateral load exceeds
  the sweep capacity.
- Every failed opening (window, garage door, deck section, wall panel, bay) changes the
  internal pressure (Spec 02) immediately, within the same evaluation.
- **Structural support takes time:** bracing, neighbor support and the open-house condition
  are judged from the state at the start of each 30 Hz evaluation, so a collapse spreads over
  successive moments instead of all at once.

### Degree of damage from what's missing

A house's DOD is the highest of these that holds, judged the way a surveyor would:

| DOD | Condition |
|---|---|
| 1 | any panel's siding (or brick veneer) lost, or any siding stripped by debris |
| 2 | any roof covering section lost, any shingles torn off by debris, or any gutter lost |
| 3 | any window pane broken |
| 4 | ≥ 20% of covering lost (sections, plus debris-torn area), any deck section lost, the garage door failed, the chimney collapsed or the porch failed |
| 5 | the house has shifted off its foundation |
| 6 | ≥ 1/3 of roof bays removed |
| 7 | ≥ 50% of exterior wall panels down |
| 8 | ≥ 75% of exterior panels and both partitions down, the core room standing ("except small interior rooms") |
| 9 | ≥ 75% of exterior panels, both partitions and the core room down (the exterior stubs left are "all walls collapsed") |
| 10 | slab swept clean |

### Calibration

Base capacities are **calibrated on the EF scale's own basis, in the town** (v2.5). DI 2's
speeds are 3-second gusts at 10 m over open terrain, judged from damage in real towns, so that
is what each DOD is matched to: for each DOD, the Kaplan–Meier median **10 m open-terrain peak**
at a standard house (the horizontal `windAt` wind at 10 m with terrain `"open"`, the storm
recorder's `peak10`, Spec 17 v1.1, Spec 16 v1.1) when it first reached that DOD must equal the
table's expected value. The loads stay physical: each house feels its own local roof-height
wind on the town's roughness field. Only the reading is on the 10 m open basis.

Houses whose peak never brought them to a DOD are *censored* at their 10 m peak (they say
nothing about their strength above it), hence Kaplan–Meier. Garage doors (1.3 kPa) and roof
deck (2.7 kPa) stay at typical engineering values: DOD 4 is usually reached through covering
loss first, so calibrating them against it let them drift to unrealistic strengths.

Two stages:

1. **Relative strengths, isolated passes** (`scripts/calibrate-houses.ts`, seconds per round):
   standard houses at random sites of the default town (seed `CALIBRATION.townSeed`) on its
   intact roughness field with its trees (v2.10), each passed by one of the EF1–EF5 presets at its mature strength,
   size, speed and profile, random heading, house within ±4·R_max of the track. No debris, no
   neighbors failing. This sets how strong each part is against the others.
2. **Scale, full town runs** (`scripts/calibrate-town.ts driver`, minutes per round): the
   EF2–EF5 presets' full lifecycles through the default town on terrain "auto", seeds 1–2, with
   debris impacts and the roughness field updating as houses fall. Each calibrated part is
   rescaled by (expected / median)^1.6 for its DOD (pressure ∝ speed², damped), for 2–3 rounds.
   Checked on held-out seeds (3 and 7): every DOD's median within ±5% (DMG-04).
   The same runs set the **class factors** (v2.6): for each calibrated part, the weak factor is
   rescaled by (lower bound / weak median)^1.6 and the strong factor by (upper bound / strong
   median)^1.6 at the part's DOD, so weak houses reach each DOD at DI 2's lower bound and strong
   houses at its upper bound, the speeds the survey gives them (DMG-08, DMG-15; the survey rates
   strong DOD 3 lower, v2.13). Garage door and
   deck keep their fixed class factors.

Stage 2 is needed because a town does two things isolated passes can't: flying debris breaks
glass, siding and shingles below the wind that would, and as houses fall the rubble is smoother
than standing houses, so the wind at roof height deeper in the swath rises toward the
open-terrain value (the 10 m ÷ roof ratio falls from ≈ 1.17 at DOD 1 to ≈ 1.08 at DOD 9 on an
EF4 pass). Measured on held-out seed 3 with the roughness frozen at the intact town's, the
flattening alone lowers the DOD 7–10 medians by 6–13%; debris (after BL-031's arrival-only
impacts, Spec 10 v0.18) moves only DOD 2–3, by a few percent. Both are in the real towns DI 2 was judged from. (A steady-wind calibration was tried
in v1.0 and found biased; a roof-height calibration over open terrain was used until v2.4; see
the changelog.)

### Level 2 parts (v2.7, Spec 14)

A house also carries Spec 14's parts where it has them (drawn from its own seed, the same as
the detailed model's, HSE-14): brick veneer per wall panel (instead of the panel's vinyl
siding), a front porch, a chimney, gutters per roof column and eave, an AC condenser and
fence runs (the two sides and the back of the yard). Their capacities are engineering values
(Spec 14, "Component (town) model"), with the house quality and part scatter drawn apart from
the calibrated parts' (whose draws don't change). They fail by their own loads, go with what
holds them (veneer with its wall panel, gutters with their roof bay, the porch with the front
wall behind it), and release Spec 04's brick chunks, chimney courses, gutter lengths, porch
roof and posts, condenser and fence panels at the part. They aren't calibrated yet (Spec 14
slice D, HSE-10); the calibrated parts are, as before.

### Construction classes

| Class | Share | Factors (v2.10, calibrated in the treed town to DI 2's lower / upper bounds) |
|---|---|---|
| Weak (older, toe-nailed roof, few anchors, aged siding and three-tab shingles) | 25% | siding ×0.63, covering ×0.58, windows ×1.02, anchorage ×0.55, roof bays ×0.42, walls ×0.61, partitions ×0.62, core room ×0.61, slab sweep ×0.62 |
| Standard | 55% | ×1 |
| Strong (hurricane straps, anchor bolts, impact windows, high-wind siding and shingles) | 20% | siding ×1.52, covering ×1.66, windows ×1.84, anchorage ×1.55, roof bays ×1.66, walls ×1.38, partitions ×1.51, core room ×1.42, slab sweep ×1.18; garage ×1.5 and deck ×1.3 (fixed) |

### Survey rating

As in EF-scale practice, the assigned speed is adjusted within the DOD's bounds by
construction quality: weak → lower bound, standard → expected, strong → upper bound. The EF
estimate is the EF of that speed, reported with the DOD's range. **Broken windows (DOD 3) are the
exception** *(v2.13)*: a strong house's are rated at the expected value, not the upper bound.
Straps, anchor bolts and strong sheathing raise the wind a wall or roof needs to fail, but flying
debris breaks nearly all the glass, and that says little about the wind or the framing. The rule
belongs to the damage table's row, not to houses *(v2.14)*: a row marked as broken glass is rated this
way wherever it is read (the inspector, the storm report, a store's own table: Spec 22).

### Update rate

Damage is evaluated at 30 Hz for houses within 6·R_max of the tornado, and *(v2.18)* a house is looked at only when something of it could fail (Waiting).

*Calm screens.* A house is evaluated in full only when something in it could fail. Two screens
decide it, and both are exact: a house they pass is one the full evaluation would leave
unchanged (DMG-17).
1. *Global:* the velocity pressure times the largest load coefficient any part can see (2.6),
   plus |p_APC|, is below the weakest intact part's capacity.
2. *By part class (v2.11):* each class's largest load is below its weakest intact part. The
   loads use this evaluation's own face pressure coefficients and internal pressure. Wall panels
   and roof bays are taken at the capacity the full check gives them (v2.12): its bracing,
   corner and fallen-neighbor factors come from the house's state at the evaluation's start,
   which changes only when something fails, and the screen is rebuilt then. The other factors
   are taken at their least. The classes are:
   - siding and panes, per face;
   - wall panels, per face, with the free-standing load when the house is open;
   - the garage door;
   - covering and deck, edge and field;
   - roof bays;
   - the lateral parts the full check reaches;
   - veneer, per face;
   - the porch;
   - the extras whose load is q times a fixed factor;
   - fence runs, each at the wind's angle to it (v2.18).

A house is always evaluated in full when it has queued debris impacts, an unsupported roof bay,
or a part whose support is gone. The class capacities are rebuilt with the weakest capacity,
after any failure.

*Waiting (v2.18).* A house, or a typed building (Spec 22), that nothing could break yet isn't looked at at all. The rule isn't a distance and isn't
a fixed pressure: it waits until wind and pressure together could break the weakest part it has left. Each look works out how long that is.
1. *The pressure.* The most the outside pressure can change there during the wait: ρ·v²/r at the nearest the core's edge can come, times the
   way the tornado goes, with its growth. All of it is taken as a difference between inside and outside, on top of today's.
2. *The wind.* With that pressure, the least rise of the wind, in any direction, that brings any part class to its capacity: the larger of two safe
   bounds, one for the worst direction, the other with today's face coefficients and how far such a rise can turn the wind.
3. *The wait.* The steps in which the wind there can't have risen that much (Spec 15's rate, with 25% to spare), for a wait of at most 15 damage
   steps (0.5 s), then of 5, then of 2. In the band of the suction vortices, and after a step in which anything of it failed, there is no wait.

A look after a wait first lets the inside pressure catch up over the steps missed, with the outside pressure going evenly from what it was to what it is
(closed form). The peak wind is the highest at a look. Everything ends its wait at once when something could make the reckoning wrong (DMG-19):
a debris hit; a change by anyone (`World.touch`); the detail zone taking or giving back the house; a new roughness field; a new grid of the storm's wind; new
tornado settings; the wind anywhere coming to change 25% faster than when the waits were given. In a wind tunnel nothing waits.

*A generated town's homes (v2.22, Spec 24).* There are thousands, most of them far from the core, and a new grid of the storm's wind comes every second. It
and a new roughness field end only the waits they could make wrong. Each look keeps how much more the wind may rise during the wait than the wait allows for; a
new grid takes from it what it changes at the home, and the wait ends when nothing is left. New ground ends the waits of the homes next to a node that
changed. The first full wait after a look is shortened to the home's own step of the fifteen (by its number), so that thousands don't all come due in one step
again. In the hand-made towns every home is looked at again, as before.

*Put away between looks (v2.23).* A generated town's home whose looks find it far from failing has its parts put away (Spec 24) and is looked at by what is kept
beside it: the weakest part of each class, and for a home with openings those too, area and face, since the pressure inside follows from them. Its parts are laid
out again when that isn't enough to call it calm, when something hits it, or when a piece of debris comes near.

## Interface

```ts
// src/core/damage/layout.ts
function layoutHouse(spec: HouseSpec, rng: () => number): HouseComponents;
// src/core/damage/building.ts
function createHouse(spec: HouseSpec, rng: () => number): Building;
function updateBuilding(b, wind, deficitOut, dt, time, onFail?: (ev: FailureEvent) => void): boolean;
function degreeOfDamage(b: Building): number;
function efFromDamage(dod: number, cls?: ConstructionClass): EFEstimate;
function buildingReport(b: Building): BuildingReport;   // failures grouped by part type
```

## Acceptance criteria

- **DMG-01**: Failures are permanent and the DOD never decreases.
- **DMG-02**: Dependencies hold: no covering or deck section fails after its bay; partitions
  fail only after half the exterior panels; the slab is swept only after every panel and
  partition; a panel's capacity includes the 1.6× bracing exactly when its bay stands.
- **DMG-03**: Cascade: for otherwise identical houses in the same wind, a windward garage
  breach makes the first roof bay fail at a lower wind speed than with no breach.
- **DMG-04** *(validation)*: In full town runs of the EF2–EF5 presets (default town, terrain
  "auto", debris on) on a held-out seed (3; the scale is fitted on seeds 1–2), standard houses
  reach each DOD at a Kaplan–Meier median 10 m open-terrain peak within ±5% of the DI 2
  expected value.
- **DMG-05**: In isolated passes at town sites (calibration stage 1), weak houses reach DOD 6 at
  a lower median 10 m open-terrain peak than standard ones, and strong houses at a higher one.
- **DMG-15** *(validation)*: In the same runs as DMG-04, weak houses reach each DOD at a
  Kaplan–Meier median 10 m open-terrain peak within ±5% of the DI 2 lower bound, and strong
  houses within ±5% of the upper bound; DOD 4 within ±8% (it has no calibrated part of its
  own: garage door and deck are fixed engineering values, so its class medians follow).
- **DMG-16**: In isolated passes at town sites (calibration stage 1), standard houses reach each
  DOD at a Kaplan–Meier median 10 m open-terrain peak inside the DI 2 lower–upper bounds for
  DOD 1–6, and between the expected speed and 1.15 × the upper bound for DOD 7–10 (Decision 4).
- **DMG-06**: Below 50 mph steady wind on the 10 m open basis (the local wind put on that basis
  as in DMG-09), fewer than 1% of standard houses show any damage.
- **DMG-07**: Same seed → identical layouts, capacities and damage histories.
- **DMG-08**: The EF estimate uses the lower bound for weak houses, the expected value for
  standard ones and the upper bound for strong ones, with the DOD's range; a strong house's broken
  windows (DOD 3) use the expected value *(v2.13)*, so they rate EF1, not EF2, in the inspector and
  in the storm report's survey alike *(v2.14)*.
- **DMG-09** *(validation)*: In steady wind ramps from all directions, standard houses reach
  each DOD at a median speed (the ramp's local roof-height speed put on the 10 m open basis by
  the calibration stage 1 mean 10 m open ÷ roof-height ratio at first reaching that DOD) inside
  the DI 2 lower–upper bounds for DOD 1–6, and between the expected speed and 1.15 × the upper
  bound for DOD 7–10 (a lone house misses the town's flattening; Decision 4).
- **DMG-10** *(validation)*: Strong houses passing through an EF5-strength core can be
  surveyed EF5; none passing through an EF4-strength tornado (10 m open-terrain peak
  < 200 mph) are.
- **DMG-11**: The DOD equals the component-fraction rules in the table above.
- **DMG-13**: No roof bay stands over two adjacent missing panels of a bearing wall, or over
  half a missing gable end wall; a collapsed bay's failure record marks it as a collapse, and
  its debris drops instead of launching.
- **DMG-12**: Damage is progressive: in a tornado pass that reaches DOD 7, the house's failures
  happen over more than three separate evaluations and its wall panels over at least two. (A
  whole roof may lift off in one evaluation, as real roofs often do.)
- **DMG-17**: The calm screens change nothing: houses evaluated with the screen by part class and
  in full give the same result at every evaluation and end in the same state. Tested in ramps
  from random directions, with pressure changes and with each part class's capacities scaled at
  random so that every class is sometimes the weakest; half the houses start with the damage an
  earlier gust from another direction left (roof bays down, panels unbraced).
- **DMG-18** *(v2.18)*: Waiting changes no damage: a storm over houses and typed buildings breaks the same parts at the same steps whether they wait or are looked at
  at every step (but for the few parts a step late under Simplifications, *v2.20*), with peak winds within 0.25 mph and inside pressures within 1 Pa, or 0.05% where that is more (right under the core of an EF4, at 8,600 Pa; *v2.24*). Each of its parts is safe by itself: within the rise a house is given
  nothing fails, whichever way the wind turns; no point's wind or pressure rises faster than a wait allows for, in the core, among its vortices, in the
  rear-flank winds, or as the tornado grows.
- **DMG-19** *(v2.18)*: Whatever could make a wait wrong ends it: each cause listed under Waiting is seen at the next damage step.
- **DMG-20** *(v2.22)*: In a generated town no wait is wrong either when the storm's wind grid or the ground is renewed, and a storm breaks the same parts at the same
  steps, waiting or not, within DMG-18's tolerances. A renewal wakes fewer than half of the homes, and no step has more than three times the mean number of looks.
- **DMG-21** *(v2.23)*: A damaged home of a generated town with its parts put away is judged as with them at hand, to the last bit: the same looks find it calm, with the same
  inside pressure and peak wind, and give it the same wait; and in a storm most of the damaged homes that the core has passed are put away.
- **DMG-14**: Every house has its closest approach to the core edge: the minimum over
  damage steps with an active tornado of (distance from the house center to the axis − R_max)
  at that step, in m (negative inside the core; +∞ before any); damaged, destroyed and
  detail-zone houses included.

## Simplifications / out of scope

- Gable houses only (hip roofs later). Two-story homes are Spec 22's, on this model.
- Debris impacts (Spec 10) break windows, perforate walls and roofs, strip siding and shingles
  and push on walls and the garage door; impact failures are recorded with cause "debris".
- Quasi-static: no dynamic shaking or fatigue.
- Components are rigid; a failing panel detaches whole.
- *(v2.18)* A building nothing could break isn't looked at for up to 0.5 s. It breaks at the same step as if it were, but the peak wind it shows may be off by up to
  0.25 mph and its inside pressure by up to 1 Pa (DMG-18).
- *(v2.20)* Accepted (2026-12-27, the user; BL-127): about 1 house part in 12,000, siding and roof covering, breaks one damage step (1/30 s) late because its house was
  waiting. No building ended up differently in four ordinary storms. When the settings are changed in mid-storm, or the storm grows within seconds, more parts can be late, and by more (BL-128, deferred).

## Decisions

1. **Closest approach measured to the core edge at each step (v2.2):** R_max changes over the
   tornado's life, so the edge is taken at the time, not from today's size. For the inspector
   (Spec 07); no effect on damage.
2. **DOD speeds on the EF scale's basis, houses in the town (v2.5, BL-029):** the survey (Spec 16),
   the EF readout and DI 2 all mean the 10 m open-terrain gust, so the capacities are calibrated
   to it; calibrating to the roof-height wind made the town's houses too strong by the town's
   roughness ratio. The loads stay the local roof-height wind, so the physics is unchanged.
3. **Scaled in full town runs, not isolated passes (v2.5, BL-029):** DI 2's speeds come from
   real towns, with debris and a town that flattens as it is hit. Calibrating on isolated
   passes alone (first try) left town houses failing ≈ 5–10% low in speed: the EF4 preset rated
   EF5 and the survey read 7 mph high. Isolated passes still set the parts' relative strengths
   (cheap, many cases); full runs set the scale. Fitted on seeds 1–2 and checked on held-out
   seeds so it doesn't fit one town's sample.
4. **A lone house needs more wind than DI 2 at structural DODs, by design (v2.5, BL-029):**
   calibrated in the town, where rubble lowers the roughness as the swath flattens, an isolated
   house among standing neighbors (stage 1, steady ramps) reaches DOD 7–10 at 4–6% above DI 2's
   upper bound. With the town's roughness frozen at intact, held-out seed 3's medians rise
   +5.6% (DOD 7) to +13.4% (DOD 10), and DOD 1–4 don't move: the whole gap is the flattening,
   real physics (Spec 17), and DI 2 was judged from towns that flattened too. DMG-09 and
   DMG-16 allow it (up to 1.15 × the upper bound at DOD 7–10).
5. **Class factors calibrated to DI 2's bounds, per part (v2.6, BL-028):** DI 2's lower and upper
   bounds describe below- and above-average construction, and the survey assigns them by
   class, so each class must actually fail there or the class rule biases the rating. Every
   calibrated part gets a weak and a strong factor (siding, covering and glass vary with
   construction quality as much as framing does: aged vinyl and three-tab shingles against
   high-wind-rated siding, architectural shingles and impact glass).
6. **Buildings wait for wind and pressure together (v2.18):** the user's rule. A distance or a fixed pressure would be simpler, but a building with a weak part left can fail
   far out, and an intact one stands in the core's edge without harm. What is given up: a peak wind between two looks (at most 0.23 mph in the EF4 pass over
   the mixed town), and an inside pressure that follows a straight line between looks (at most 0.17 Pa). No part fails at another step.
7. **25% to spare on how fast the wind changes (v2.18):** a wait is reckoned from how fast the storm changes now. When it comes to change faster than that spare
   covers, everything is looked at and waits anew. While the default tornado grows that is a few steps in a hundred.

## Cost

*(v2.18)* In the EF4 pass over the mixed town (3,808 buildings) a look at every one at every damage step is 3,800 looks; with waiting about 800. A wait costs two or three
evaluations of closed forms at the end of a look, and one compare for each building that waits. What is left is mostly the band of the suction vortices, where the wind
changes too fast for any wait. Houses and typed buildings: 1.24 → 0.80 ms a physics step.

## Changelog

- v2.24 (2026-12-30, Phase 16 slice D): DMG-20's tolerance for the inside pressure of a waiting home is 1 Pa or 0.05%, whichever is more. With small towns filled, one of the test's homes lies 21 m from the core's middle at its end: 1.4 Pa off at 8,617, and no part at another step. The model is as it was. **Cost:** none. Approved.
- v2.23 (2026-12-29, Phase 16 slice C): damaged homes of a generated town are put away between looks as sound ones are, their openings kept (Put away between looks, DMG-21). They stayed laid out, 22 kB each, as long as the storm's outer winds reached them, up to 4 km behind: some 7,000 at a time over a metro. **Cost:** one list of openings a damaged home. The hand-made towns are as they were. Approved.
- v2.22 (2026-12-29, Phase 16 slice C): a generated town's homes aren't all looked at again with each new grid of the storm's wind (Waiting, DMG-20). All 19,000
  near the storm came due in the same step twice a second, 25 ms and more each time, seven steps' worth. **Cost:** less; two reads of the wind grid for each home a second.
  The hand-made towns are unchanged. Approved.
- v2.21 (2026-12-28, Phase 15 slice D): house strengths refitted to the balanced wind (Spec 01 v4.0). Its inflow
  hugs the ground, so for the same speed at 10 m a roof and walls feel more wind, and every class of house reached
  its steps at lower speeds: standard houses' DOD 3 in the held-out towns fell from 95.7 to 91.1 mph (expected 96,
  limit ±5%). One round of stage 2 on seeds 1 and 2, base capacities only: the shift is the wind's and the same for
  all three classes, so the class factors stay, and each part's correction is the middle of what the three classes
  needed: siding 326 → 365, covering 1422 → 1584, windows 2845 → 3193, anchorage 1642 → 1814, roof bays 793 → 841,
  wall panels 740 → 764, partitions 2057 → 2148, core room 3304 → 3419, slab sweep 4822 → 5016 Pa. Checked on
  held-out seed 3: standard medians 65.6, 79.4, 95.5, 99.6, 121.0, 121.8, 135.8, 152.8, 171.2 and 200.8 mph, all
  within 3% of expected. Weak houses' DOD 3 stays low (−7.2%, −6.8% before; BL-049). Approved.
- v2.20 (2026-12-27, BL-127): the few parts that break a step late while their house waits are written down as accepted. Text only: no rule, limit or figure changed. Approved.
- v2.19 (2026-12-27, Phase 14): what waiting costs in accuracy is listed under Simplifications. Text only: no rule, limit or code changed. Approved.
- v2.18 (2026-12-24, Phase 14 slice D): the calm screen by part class takes a fence run at the wind's real angle to it, as the full evaluation does. Until now every run counted as square to
  the wind, so a house whose fence had lost all but the run along the wind was evaluated in full at every step for the rest of the storm: 450 of the 490 full evaluations a step in the EF4 pass over the
  mixed town. No result changes (DMG-17). Houses wait until wind and pressure together could break something of them (Waiting, DMG-18, DMG-19, Cost, decisions 6 and 7). Approved.
- v2.17 (2026-12-24, Phase 14 slice C): the closest approach (DMG-14) is worked out from the storm's path when someone looks at it (Spec 08
  v1.25), with the same value; the criterion says damage steps, as it always was. Approved.
- v2.16 (2026-12-22, Phase 13, BL-032): the shift off the foundation takes 1.5 s instead of one step
  (Spec 04 v3.9, DEB-35). Approved.
- v2.15 (2026-12-22, Phase 13 slice B): two-story homes stand on this model, with a second ring of panels
  and an upper floor (Spec 22, "Two-story homes"; BLDG-21). One-story houses are unchanged. Approved.
- v2.14 (2026-12-21, Phase 13 slice A): the broken-window rule is a mark on the damage table's row, so
  every reader of a table gets it. On the Phase 13 branch the storm report's survey reads the tables
  directly (Spec 22) and had missed v2.13's rule when `main` was merged: the inspector said EF1 and the
  report EF2 for the same house. DMG-08 now checks both. Stores' broken windows: Spec 22 v1.4. No
  run-time cost. Approved.

- v2.13 (2026-12-21, Phase 12's final gate, BL-062): a strong house's broken windows (DOD 3) rate
  at DI 2's expected value, 96 mph (EF1), not its upper bound, 114 (EF2); DMG-08. Measured on
  EF2, EF3 and EF4 town passes with the storm on: debris raised all 643 of the DOD 3 houses that
  the tornado's wind also damaged to that level. Over them the survey's error against the true
  10 m peak falls from +11.0 to +5.1 mph on average (rms 19.6 → 18.5). Tried and dropped: the
  expected value for every class (weak houses then read 17 mph higher where their true wind is
  already below the lower bound: rms 20.0, and 27.8 against 25.3 in the RFD), and rating each
  house by its wind failures alone (17 mph low at DOD 3 in the EF2 and EF3, since the glass is
  calibrated with the debris that breaks it). Capacities unchanged; no run-time cost. Approved.

- v2.12 (2026-12-18, Phase 12 slice B, Spec 11 v2.2): the class screen takes wall panels and
  roof bays at their capacity in the full check (bracing, corner, fallen neighbors), not at the
  least those factors allow (a panel's base capacity × 0.64 with no bracing or corner, a bay's ×
  0.72). With Spec 11 v2.2's ground winds round the tornado, the detail-zone core scene's damage
  section was 14% slower on the v2.11 screen (A/B). Still exact:
  same bench fingerprints, DMG-17 (now with a gust's damage first; each mutant of the new bounds
  is caught).

- v2.11 (2026-12-18, Phase 12 slice B): the calm screen by part class (Update rate). The storm's
  ground winds (Spec 11 v2.1) keep many houses above the global bound but below every capacity.
  In the EF4 bench pass, 1.96 M of 2.56 M house evaluations ran in full, and 99.7% of those found
  nothing. The class screen passes 0.58 M of them in the EF4 town scene and 0.56 M in the
  detail-zone core scene. Results are identical: same bench fingerprints, DMG-17. Measured cost:
  Phase 12 slice B notes.

- v2.10 (2026-12-15, Phase 11 slice D, BL-048): recalibrated for the town's trees (Spec 17
  v1.2). On v2.9's values standard houses reached each DOD 1–11% late in full town runs (seed 3:
  DOD 1 at 73 mph against 65). Stage 2, three rounds on seeds 1–2 from v2.9's values: base
  capacities siding 326, covering 1422, windows 2845, anchorage 1642, roof bays 793, wall panels
  740, partitions 2057, core room 3304, slab sweep 4822 Pa (garage door and deck unchanged), and
  the class factors above. Held-out seed 3: standard within ±2.5% at every DOD, strong within
  ±3% (DOD 4 +4.5%), weak within ±3% except DOD 3 −6.7% and DOD 4 −7.2% (BL-049). Stage 1's
  setting (`calibrationTown`) had no trees, so its passes felt more wind than the town's; with
  them its 10 m open ÷ roof-height ratio at first reach is 1.31–1.36 (ASCE 7: suburban against
  open exposure at house height, ≈ 1.32), and DMG-16, DMG-05 and DMG-06 pass. Stage 1's
  relative strengths weren't refitted (stage 2 sets each part's scale).
- v2.9 (Phase 11 slice B, Spec 14 v1.3): a new part, contents (groups of the house's
  inventory): free groups by friction against the wind through the exterior that's gone,
  anchored ones with their walls, the rest with the sweep. Not in the survey (Spec 14).
- v2.8 (2026-12-10, slice A demo): DOD 9 once the core room is down with ≥ 75% of the exterior
  panels; a house with no interior rooms left but a wall stub standing read DOD 8, whose DI 2
  text is "except small interior rooms" (the user saw it in the lab).
- v2.7 (Phase 11 slice A): Spec 14's parts (veneer, porch, chimney, gutters, condenser, fence)
  with engineering capacities; survey DOD for veneer, gutters, chimney and porch (DI 2's
  wording). DMG-09 and DMG-16 still pass unchanged.
- v2.6: class factors calibrated in the town (BL-028's main cause). The survey gives weak houses
  DI 2's lower bound and strong houses its upper bound (DMG-08), but only strong DOD 10 was
  ever checked (v2.3): after v2.5 strong houses read 6–18 mph high in the survey and weak ones
  7–16 mph low, and every rating one EF above the true peak's was set by strong houses at their
  DOD's upper bound. Now stage 2 fits each calibrated part's weak and strong factor so each
  class reaches every DOD at its own bound; DMG-15 covers both classes at every DOD.
  Four rounds on seeds 1–2 (starting from v2.5's capacities and the old factors); the
  standard capacities moved ≤ 3% (windows 2810 → 3156 Pa as the classes shifted debris). Siding,
  covering and glass had no class factor before, so at DOD 1–4 all classes failed alike (weak
  +17–25% above the lower bound, strong −14–19% below the upper). Held-out seeds 3 and 7: every
  class and DOD within ±3.6% except strong DOD 4 (+5.6%; see DMG-15). Survey bias (seed 3 / 7):
  EF2 0.0 / +0.2, EF3 −3.6 / −3.0, EF4 −5.5 / −5.9 mph. Ratings did **not** change: EF2–EF4
  still rate one EF high on both seeds. The rating is the highest of hundreds of points, so the
  low tail of the strong class (≈ 20% under its median, given the upper bound) sets it however
  well the medians sit; that is BL-028's corroboration rule (Spec 16), not a capacity question.

- v2.5: calibration on the EF scale's basis (BL-029). DI 2's speeds are 10 m open-terrain
  gusts, but v1.1–v2.4 matched each DOD to the *roof-height* peak in passes over open terrain;
  since Spec 17 (Phase 7) the town's roughness cuts the roof-height wind to ≈ 0.88 of that, so
  the town's houses reached each DOD at 1.13–1.19× the DI 2 speed on the EF basis and the storm
  report's survey read 5–15 mph low at EF2–EF4 for that reason alone (Phase 8 validation).
  Now the DOD speed is the 10 m open-terrain peak, with houses at town sites in the town's
  roughness field (loads unchanged: local roof-height wind). `tornadoPass` takes a site and
  returns both peaks; DMG-04, -05, -06, -09, -10, -15 restated on the 10 m basis.
  Two-stage calibration (see Calibration): isolated passes at town sites set the parts'
  relative strengths, then three rounds of full town runs (EF2–EF5, seeds 1–2) set the scale.
  A first try on isolated passes alone overshot (town houses failed 4–10% low in speed: the
  EF4 preset rated EF5, survey bias +7 mph); the town adds debris and roughness that falls as
  houses do. Recalibrated after BL-031 (Spec 10 v0.18: impacts only on arrival). Final
  capacities (Pa, v2.4 in brackets): siding 425 (633), covering 1671 (2288), windows 2810
  (2094), anchorage 2059 (2718), roof bays 984 (1593), wall panels 945 (1020), partitions
  2379 (2637), core room 3498 (3967), slab sweep 5550 (6152); garage door and deck unchanged;
  strong sweep factor ×1.21 unchanged. Windows rose because DOD 3 is reached largely by debris
  in town, so the glass had to be stronger for the median to land on 96 mph; 2.8 kPa is within
  tested breaking loads of residential glazing. Held-out seeds 3 and 7: every DOD within ±3%
  (DOD 4 +2.9%, DOD 3 −1.5%, the rest within ±0.6%), strong DOD 10 −1.9%. DMG-04 and
  DMG-15 became validation tests on full town runs (held-out seed 3); DMG-16 added for stage
  1; DMG-06 and DMG-09 put the steady ramp's local wind on the 10 m basis with stage 1's
  mean 10 m ÷ roof ratio at first reach (≈ 1.19–1.23). Knock-on: Spec 13 v1.1's lab pass
  calm threshold 50 → 40 mph (siding is weaker in local wind: 8% of houses lost some at 50).

- v2.4: siding recalibrated 716 → 633 Pa for Spec 01 v1.10. The smaller pressure deficit
  outside the core (the free-vortex outer decay) put less outward load on siding as the tornado
  approached, so DOD 1 moved to 68.6 mph against 65 expected (DMG-04). `scripts/calibrate-houses.ts`
  rerun; the other parts stayed within their tolerance and keep their values. DOD 1 now 64.9 mph.
- v2.3: strong houses' slab sweep ×1.21, was ×1.6 (DMG-15). DI 2 rates well-built houses at the
  upper bound, 220 mph for DOD 10 against 200 expected: (220/200)² on the lateral pressure. At
  ×1.6 the median was ~250 mph and in town passes only 15–31% of strong houses at 220–239 mph
  were swept (found by the user: too few swept slabs in an EF5 through strong houses).
- v2.2: closest approach to the core edge recorded per house (DMG-14), at the user's request.

- v2.1: debris impacts (Spec 10): queued impacts are applied at the start of each evaluation
  (even when calm), impulse pressure adds inward to wall panels and the garage door, holes
  are openings, DOD 1/2/4 count debris-stripped area. Calibration (isolated houses) unchanged.

- v2.0: component houses (Phase 4). Bearing-wall collapse (DMG-13) added after the user saw
  roofs standing on missing walls. Parts became individual components (panels, panes,
  roof sections with covering and deck, bays, partitions); DOD judged from what's missing;
  progressive roof and wall failure, per-panel bracing, free-standing loads on open houses;
  corner-only roof edge zones and wider covering scatter; Kaplan–Meier medians for censored
  passes; DMG-11 and DMG-12 added; recalibrated (all ten DODs within ~1% in tornado passes).
- v1.2: survey estimate adjusted within the DOD bounds by construction quality.
- v1.1: calibration moved from steady wind to tornado passes (steady wind biased roof failures
  early by about 15 mph, because side-window breaches shielded the roof).
- v1.0: written and approved for Phase 2.
