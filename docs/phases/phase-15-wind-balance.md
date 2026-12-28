# Phase 15 — Wind balance

Status: Done (signed off by the user 2026-12-28). Started 2026-12-28 (from `phase-14-done`, merged at `c9f0a5d`, the "before" of every comparison here). All slices are built; what each found is
under "Slice notes". Validated on 2026-12-28; the user has decided every item it found, and none is to be fixed first. The model as built is Spec 01 v4.0; the trial below is what it grew from. Detailed (member-by-member) houses left the storm just before (Spec 09 v0.32), so this
phase meets them only in the structure lab.

## Goal

The air flowing into the tornado matches the air going up, everywhere and at every height, for every tornado the sim can make. The inflow's
strength and depth come from published measurements, and in a two-celled tornado the air that sinks in the eye flows outward along the ground.

What should be visible: a clearer eye at the ground, updrafts that grow with height instead of reaching almost full strength within 100 m,
and with them a change in how high and how far debris goes. House damage should hardly change.

## Where it stands

All figures from the wind formulas at `98cf311`, as a single vortex over open ground.

**The balance.** Air in divided by air up, within three core radii, should be 1:

| EF0 | EF1 | EF2 | EF3 | EF4 typical | EF4 wide | EF5 |
|---|---|---|---|---|---|---|
| 1.18 | 0.73 | 0.53 | 0.38 | 0.44 | 0.22 | 0.19 |

**Why.** Inflow and updraft are separate settings (Spec 01, Simplifications). The updraft's flow grows with the square of the core radius, the
inflow's only with the radius. And one depth, 50 m for every tornado, does five jobs: the inflow, the updraft's rise, the swirl's change
with height above its peak, the swirl ratio for suction vortices, and the drawn dust layer.

**The storm's part.** The storm's own ground wind converges on the tornado, but none of it gets into the core: inside the core radius the wind
is held to the tornado's forward motion, so the storm's net flow through that circle is zero.

## What the published data says

"Read" means the paper itself was read for this plan; "cited" means another paper reports it.

| Source | Tornado | What it gives |
|---|---|---|
| Kosiba & Wurman 2013, Wea. Forecasting 28 (read; values off its charts) | Russell, KS 2012, EF2, core radius 50–70 m | inflow below 10–14 m only; about 7 / 5 / 1 m/s at 5 / 8 / 14 m with a swirl of about 40 m/s; debris makes radar read it low (about 8–12 m/s at 4 m once corrected). Sinking air and outflow inside the core |
| [Cermak et al. 2013](https://ams.confex.com/ams/36Radar/webprogram/Manuscript/Paper229074/Cermak%20Manuscript.pdf) (read) | Rozel, KS 2013, EF4, core radius 350–400 m | inflow about 70 m deep near the tornado, 250 m farther out |
| Lewellen et al. 2000 (cited by Cermak) | simulations | the corner flow is about 0.2 core radii deep. Cermak also cites Metzger 2011, who found it reasonable for LaGrange, WY 2009 |
| Wurman et al. 2013 (cited by Kosiba & Wurman) | LaGrange, WY 2009 | about 40 m/s of inflow at 3.5 m, little or none at 30 m and up |
| Stauffer et al., paper 13.2 (read) | LaGrange, WY 2009 | strongest updraft about 4 m/s, just above the ground at the funnel's edge; over 24 m/s sinking on the axis; strong outflow under it; shallow inflow outside the core |
| [Lee & Wurman](https://ams.confex.com/ams/pdfpapers/64498.pdf) (read) | Mulhall, OK 1999, core radius about 900 m | over 20 m/s of inflow at 100 m, 600 m–1 km deep. Kosiba & Wurman think such deep inflow belongs to the larger circulation, not the tornado |
| [Kosiba, Wurman & Robinson 2012](https://ams.confex.com/ams/26SLS/webprogram/Handout/Paper211752/SLS-LLwinds-2012-1108r.pdf) (read) | Stuttgart, AR 2008 | wind turned inward 40–50° at 1 m, not visibly at 3 m |
| [Godfrey et al. 2020](https://www.atms.unca.edu/cgodfrey/pubs/2020AMSSLS_Godfrey_etal.pdf); [NIST](https://www.nist.gov/document/ncstacmtgdec2013lombardojoplinpdf) (read) | Joplin, MO 2011, fallen trees | the two disagree: inflow about twice the swirl, against an inflow angle of 15–25° |
| [Satrio et al. 2018](https://ams.confex.com/ams/29SLS/webprogram/Manuscript/Paper348604/ExtAbstract.pdf) (read) | simulations | inflow strongest near 10 m; in the lowest 100 m a low-swirl vortex has a clearly stronger updraft than a higher-swirl one |

What follows from it:

- **Depth: a fifth of the core radius.** Four sources agree, for core radii from 50 to 400 m. This is the firmest result.
- **Strength at the ground: keep half the swirl.** Measurements run from about 0.2 (Russell) to nearly equal (LaGrange). Nothing found
  justifies another single value.
- **The deeper, slower inflow comes from the storm around the tornado,** not from a second layer of the tornado's own.

Russell against the sim, for a core of 60 m and a swirl of 40 m/s (inflow, m/s):

| Height | Measured | Sim now | A fifth of the radius deep |
|---|---|---|---|
| 5 m | 7 | 18 | 9 |
| 8 m | 5 | 17 | 5 |
| 14 m | 1 | 15 | 2 |

## Proposed model (superseded by Spec 01 v4.0)

Tried in a throwaway script outside the project on 2026-12-27. The exact form is settled in Spec 01, before any code.

One function gives the air carried in below height z through a circle of radius r. Inflow and updraft are both its slopes, so they balance by
construction, whatever the settings:

```
M(r, z) = k_r · r · v_t(r) · E(r) · d · (1 − e^(−z/d))   +   W_d · G(r) · z / z_b
          the shallow layer near the ground                  the slow inflow over the whole depth below the cloud

v_r = −(1/r) ∂M/∂z        w = (1/r) ∂M/∂r

d    = 0.1 · R_max        the layer's e-folding depth: 86% of its inflow is below a fifth of the core radius
E(r)                      1 in a one-celled tornado; negative inside the eye of a two-celled one (outflow)
G(r) = ∫ f(r/R_max) r dr  from today's one- and two-cell shapes f; it has a closed form
z_b                       the cloud base
W_d                       what the shallow layer leaves of W_max at the cloud base
```

- **The core updraft setting keeps its place** with a clearer meaning: the updraft at the cloud base. So the swirl ratio, the switch to two
  cells, the suction vortices and the presets keep their calibration, and the storm still takes over the same updraft there.
- **Outside 1.5 core radii the swirl is a free vortex** (r·v_t constant), so the shallow layer lifts no air there: it only passes through.
- **The 50 m stays where it matches data:** the swirl's change with height above its peak (as in ASCE 7-22) and the suction vortices' swirl
  ratio (calibrated, WIND-28). The inflow gets its own setting, as a share of the core radius.

What the trial gave. It balanced to within 0.02% at four radii and four heights in every preset:

| | Mean core updraft at 30 / 100 m / cloud base, now | In the trial | Slow inflow needed at the core's edge | The storm's own there |
|---|---|---|---|---|
| EF0 | 7 / 14 / 16 | 3 / 5 / 17 | 0.5 | not measured |
| EF1 | 9 / 16 / 19 | 4 / 6 / 20 | 1.2 | 1.5 |
| EF2 | 10 / 19 / 22 | 5 / 8 / 23 | 2.4 | 2.4 |
| EF3 | 9 / 16 / 19 | 5 / 8 / 21 | 3.1 | not measured |
| EF4 typical | 7 / 13 / 15 | 6 / 8 / 18 | 1.8 | 2.8 |
| EF4 wide | 6 / 12 / 14 | 5 / 8 / 17 | 4.3 | 6.3 |
| EF5 | 9 / 16 / 19 | 6 / 11 / 23 | 6.7 | 6.9 |

All in m/s. "The storm's own" is the mean inward 10 m wind of a Classic storm, 40 s into one run, as if the tornado didn't hold it out. It is
as much as the slow inflow needs in the five presets measured, so that inflow needs no invented source.

- **Wind speed at 10 m at the core's edge** changes by −5% (EF0), −4% (EF1), −3% (EF2 and the typical EF4), −1% (EF3) and about +1% (wide
  EF4, EF5). The small tornadoes may need a slightly higher peak speed to keep their rating.
- **At 100 m the updraft falls by a third to two thirds.** This is the change most likely to be seen: heavier debris should stay lower.

## To settle in the spec (settled: Spec 01 v4.0, decisions 12 and 13; see slice A below)

Physics choices, made by Claude after slice A (CLAUDE.md, rule 1):

1. **Where the shallow layer's air rises.** The trial spreads it evenly over a one-celled core. Simulations find it stronger near the ground
   in low-swirl tornadoes, so the trial's 3–5 m/s at 30 m may be too weak for EF0 to EF2. This decides how much debris a small tornado lifts.
2. **The storm's wind beside the slow inflow.** Outside the core both bring air in. One must give way there, or the air is counted twice.
   Without a storm (the lab, most tests) the slow inflow stands alone.
3. **The eye's outflow:** its strength and reach. Radar shows it, but gives few numbers.
4. **The depth while the core grows and shrinks:** follow the current core radius, or the mature one.
5. **Settings outside the presets:** no core updraft at all, a shallow layer that alone lifts more than W_max, core radii of 20 and 800 m.

## The height of the strongest wind: look, don't change yet

At Russell the strongest wind was about 5 m up, 15% stronger than at 10 m. The sim's is at 20 m, and at 5 m it is 5% weaker than at 10 m over
open ground. If Russell is typical, wind at house height is about 20% too low there, nearly half as much again in force.

Against changing it now: it is one small, short-lived tornado; radar catches momentary winds, not the 3-second gusts the sim uses; the 36
profiles behind ASCE 7-22 have a median peak near 50 m, but little data below 10 m; and house damage is tuned to EF-scale speeds at 10 m, so
all of it would have to be tuned again.

Slice A reads [Kosiba & Wurman 2023](https://www.nature.com/articles/s43247-023-00716-6) ("The strongest winds in tornadoes are very near the
ground") and the published comment on it; neither could be opened for this plan. **Then the user decides.** The recommendation for now: if it
holds up, it becomes a phase of its own, because its cost is in the damage calibration and not in the wind.

## Slices

- **A — Evidence and a "before".** No model change.
  - The papers still missing: Kosiba & Wurman 2023 and its comment, Refan et al. 2017 (five tornadoes, EF0 to EF3), Nolan 2013 (how far
    updrafts derived from radar can be trusted). Then decide 1 to 5 above.
  - Today's figures, recorded once with fixed seeds: balance, lofting height and distance by kind of piece, the radar's debris signature,
    the fallen trees' directions, each preset's EF rating and path width, wind lookups per step and their time.
- **B — The wind.** Spec 01 first, then tests, then the formula, for one tornado in empty country. **Shown to the user before anything
  else is built:** a side view of the wide EF4's air, before and after, and the same for the EF1.
- **C — Where it meets the rest.** Everything in the next section, each with a direct test.
- **D — Rechecks.** Lofting, radar, EF ratings, path widths, damage and fallen trees against slice A's figures and the published ranges.
  Peak speeds of the small presets adjusted if a rating slips. Nothing is retuned to hide a change that the data supports.
- **E — Profile and close:** the full benchmark, the demo checklist, README, simplifications.

## What it can meet

| Where | What must hold |
|---|---|
| The storm takes over at the cloud base (`loop.ts`, `aloft.ts`; STORM-26) | updraft and sideways wind have no jump there, in one- and two-celled tornadoes and with a cloud base from 250 m to 2.5 km |
| Buildings, trees, poles and cars that wait until the wind could reach their limit (`rateBound.ts`; Phase 14) | the bound on how fast the wind can rise covers the slow inflow and the eye's outflow. **Each gets a wake-up test:** a bound too low skips damage without a word |
| Paper, insulation and other light pieces (DEB-42) | they follow the new air exactly; none settles in the eye because the wind there is nearly still |
| Lofted debris (DEB-40) | still 2–8 km high within 5 minutes and none above 8 km, or the criterion is reviewed against its source |
| Ground tracks and fallen trees (`groundTrack.ts`; TREE-06, TERR-16) | the ceiling on the 2 m wind still lies above the wind; rows still converge on one line; the inflow angle is compared with Joplin |
| Roughness by direction (Spec 17) | it is read for the wind's direction at 20 m, which turns less inward than today |
| The storm report (`stormRecord.ts`) | winds agree with the field; reports saved before this phase still open, with the old depth setting read sensibly |
| Dust layer and suction vortex tubes (REND-31, REND-25) | the dust is as deep as the new inflow; the tubes keep their lean (Spec 06 decision 28: by the updraft at each height they would wind 200° round) |
| Radar (RADAR-04, 09, 13, 14) | the tornado's winds are the sim's; the debris signature is recomputed, not adjusted |
| Wind tunnel and structure lab | the tunnel is unchanged; the lab's inflow depth control becomes the new one |
| Settings changed in mid-run, a reset, the life cycle | the balance holds at every moment, also with a core still growing |

## Specs this phase changes

Edits wait for `phase-14-done`. New criterion numbers are proposals; the last in use is WIND-33.

| Spec | Change |
|---|---|
| 01 Wind field | the model above; the inflow depth as a share of the core radius, with its sources. WIND-04 (depth), WIND-05 (inward everywhere: not in an eye), WIND-06, WIND-16 and WIND-17 (updraft shapes) and WIND-25 (equal to the old field) restated. Two simplifications go: no strict mass balance, and no outflow from the eye. New: the storm's rising air along its gust fronts isn't balanced |
| | **WIND-34** air in equals air up within 1%, for every preset, radius and height and for the settings' extremes |
| | **WIND-35** the inflow at a fifth of the core radius is under 15% of the shallow layer's at the ground, plus the slow inflow |
| | **WIND-36** in a two-celled tornado the ground wind blows outward in the eye and inward outside it; in a one-celled one, inward everywhere |
| | **WIND-37** at the cloud base the core's updraft is W_max times its shape |
| | **WIND-38** (validation) Russell's inflow at 5, 8 and 14 m within 3 m/s |
| 04 Debris | lofting figures measured again (DEB-40); what a weaker low-level updraft means for heavy pieces |
| 06 Rendering | dust depth and the tubes' lean (REND-31, REND-25) |
| 07 Instruments | the inflow depth control; the presets' readings if a peak speed changes |
| 11 Storm structure | the hand-over at the cloud base (STORM-26); the storm's wind beside the slow inflow |
| 13, 15, 19 | the lab's control; fallen-tree and crop-row figures |
| 18 Benchmark | the wind lookup's own figure, before and after |
| 20 Radar | the debris signature's figures |

## Cost

Working out the wind is 11% of the sim's worker in the mixed town; wind loads are 12% of the detail zone and about 3% of the heavy engine. All
three are at or near their 4 ms budget (3.7 to 4.4 ms a step). So the limit is firm: **the new lookup takes no longer than the old one.**

- **Added:** one more exponential near the ground, since the inflow's depth is no longer the swirl's, and the slow inflow's share, which can use
  the exponentials the updraft already needs.
- **To buy it back:** the shallow layer is skipped above six depths (4 to 35 m each), where it is under 0.3%; what depends on the tornado
  alone is worked out once a step, as Phase 14 did.
- **Benchmarks** (rule 9): a small timing of the lookup alone while building; `bench:ab --scene ef4-town` once at the end of B and C; the full
  benchmark once, in slice E. If debris stays lower, more of it may be near the ground and awake: that shows in the scene, not in the lookup.

## Left out

- A solved air flow, wind around single buildings, or replaying a simulated tornado: judged not worth their cost when the outside critique
  of the wind was gone through (2026-12-27).
- The height of the strongest wind, unless the user takes it in after slice A.
- Air balance for the storm as a whole, or over ground whose roughness changes from place to place.
- The backlog's deferred wind items, such as the storm's wind at 2–5 km (BL-065), stay parked.

## Exit criteria (proposed)

1. WIND-34 to WIND-38 pass, and every restated criterion.
2. Every preset keeps its EF rating, and its EF0 path width stays in WIND-24's range.
3. The wind between 10 and 100 m still follows the ASCE 7-22 tornado profile as closely as before.
4. Lofting, the debris signature and the fallen trees are measured before and after. Each stays in its published range, or the user decides.
5. The wind lookup takes no longer than at the phase's start, and no benchmark scene is more than 10% slower.
6. The user has seen the EF4 and the EF1 before and after, and signs off.

## Slice notes

### A — Evidence and a "before"

Read: Rotunno et al. 2016 and Nolan 2025 with Kosiba and Wurman's reply (the comment on their 2023 paper). Not opened: the 2023 paper itself, Refan 2017 and Nolan 2013 (their servers refused).

1. **Where the shallow layer's air rises:** low down and near the axis in a one-celled tornado. Low-swirl simulations have their strongest updrafts 8 to 20 m up, about twice the swirl, so the
   trial's even spread (3 to 4 m/s at 30 m) was too weak. As built, an EF1's axis has 12 m/s at 30 m.
2. **The storm's wind beside the slow inflow:** the slow inflow is whole inside R_max and beyond it gives way to the storm's own wind by the weight the forward motion already uses (WIND-39).
3. **The eye's outflow** follows from the balance: the air the two-celled downdraft brings to the ground. 4 to 7 m/s at 1 m for the EF4s and the EF5, inside 0.45 R_max.
4. **The depth** follows the core's radius of the moment, so the balance holds while it grows and shrinks.
5. **Settings outside the presets** balance as well (WIND-34's extremes). The core updraft fades with a swirl under 10 m/s, so none stands without a vortex.

**The height of the strongest wind: leave it (the user decides).** Kosiba and Wurman's finding is about momentary winds: in their radar cases the fastest are often under 15 m. Averaged over time
the wind peaks at 30 to 70 m up, and the fastest 3-second gusts at 10 m average 10 to 25% over the wind aloft. The sim works in 3-second gusts, and its 10 m gusts are 20% over the wind aloft: inside that range.

### B — The wind

- Spec 01 v4.0: WIND-04, 05, 16, 17, 24, 25 and 30 restated, WIND-34 to 40 new. One function gives inflow and updraft; they balance to a few millionths.
- **The presets keep their rated wind:** a small core's inflow is weaker at 10 m, so all read 1.5 to 4% lower and the wide EF4 slipped under the EF4 line in two of four runs. V_peak goes up by
  1 m/s (2 for the typical EF4), which brings each back within 1.6% (Spec 07 decision 9).
- **Paths:** in its storm the EF5's is 2.60 km as before. With no storm at all the widest grow by 5 to 10% (WIND-24).

### C — Where it meets the rest

| Where | Outcome |
|---|---|
| The storm's hand-over at the cloud base | no jump, base 250 m to 2.5 km, weak to EF5 (new test) |
| Buildings, trees, poles, cars waiting for their wind | the bound covers the new inflow: every preset passing, growing and roping out, 1 to 40 m up (new test); whole storms break the same parts at the same steps, waiting or not (existing test) |
| The ceilings the ground track and the storm report use | above the wind everywhere (WIND-40; their own tests pass) |
| Ground scour (TERR-19) | still on target without retuning: the wide EF4's core 78% stripped and 21% bare at its old V_peak, the EF5's all bare, the EF2 none. *Not so once slice B's higher V_peak was in: the EF2 thins 1% of its core (validation, BL-143, deferred)* |
| Dust layer | λ·R_max deep; its table needed two more distances under the eye (REND-31) |
| Saved storm reports | open as before; the inflow depth is now listed as a share of the core radius under a new name, so an old "50" can't be misread |
| Wind tunnel, structure lab | the tunnel is unchanged; the lab's control is the new one |

**Found on the way, older than this phase, and fixed:** a light piece under a steeple's roof could leave through the wall (Spec 22 v1.21): 1 in 116,000 thrown pieces, with the old wind and the new. None now.

### D — Rechecks (2026-12-28)

Same seeds on the code before the phase (`c9f0a5d`) and on the new wind.

| What | Before | Now |
|---|---|---|
| Lofted pieces, EF1 | 69 | 16 |
| Lofted, typical EF4: paper; 5–9 m/s; 9–15 m/s (by fall speed) | 316; 1,454; 9 | 1,051; 625; 0 |
| Lofted, wide EF4: paper; 5–9 m/s; 9–15 m/s | 1,728; 1,791; 53 | 2,296; 1,070; 7 |
| Radar debris signature, typical EF4: lofted; area at 50 km | 52 t; 2.17 km² | 29 t; 2.27 km² |
| Rows of flattened crop, EF2 and wide EF4 (convergence line, in core radii) | 0.92, 0.90 | 0.90, 0.92 |
| Wide EF4 over the whole mixed town: houses' mean DOD; roof gone; destroyed (of 3,503) | 3.47; 982; 268 | 3.44; 1,056; 278 |
| … trees down; vehicles moved; survey's top speed | 3,766; 2,166; 200 mph | 3,969; 2,316; 200 mph |

(Whole-town rows: house strengths refitted, below. Lofting and radar rows were measured before the refit.)

- **Less heavy debris reaches the storm.** The strongest updraft is now near the ground and the axis, and weaker over the rest of the core. Gutters, fence panels and furniture mostly stay down; paper and
  insulation rise more. DEB-40 passes, one yardstick of it restated (Spec 04 v3.19): it compared the highest pieces with a median that is itself light now.
- **House strengths refitted** (Spec 03 v2.21). With the inflow close to the ground a roof and walls feel more wind for the same speed at 10 m, and standard houses lost their roof cover and
  windows at 91.1 mph instead of 96 (limit ±5%). One calibration round, base strengths only. On storms it hadn't seen, every step is within 3% of the scale's speed. Mobile homes the same way (Spec 22 v1.22).
- **More trees down (+5%) and cars moved (+7%)** over the whole town, from the same wind near the ground. Not retuned: TREE-04 passes as before and TREE-05 fails by exactly as much (0.162 against 0.15, BL-045). Beside
  heavily damaged houses 75% of the cars move, 78% before, 50% surveyed (BL-083, deferred).
- **Found and fixed:** a wall panel lying on a two-story home's upper floor went 10 cm into it for a tenth of a second when a roof section came down on it. The guard judged a piece by its speed as the step began (Spec 04 v3.20). None in the five street storms now.
- **Found, older, left parked (BL-118):** a snapped tree top pinched between a house and a heavy piece can be flung out at about 200 m/s in one step. One in twenty 8-second storms before the phase, two now; the same fault as the fallen
  tree the user parked on 2026-12-27.
- **Speed.** A wind lookup takes 8% less to 1% less time than before in an EF4 (EF1: 11% less to 5% more). EF4 town pass, the phase against its start: 4.54 → 4.68 ms a step (+3%); the sim's worker 2.99 and the heavy engine 2.17 of
  their 4 ms. The floor fix costs nothing measurable (heavy engine alone, −0.6%).
- **In the app** (old and new built side by side, same storm times and cameras, wide EF4 and EF1): funnel, dust and cloud look almost the same, as they should. What differs is where debris goes (checklist, 1 and 2).

### E — The full benchmark (2026-12-28)

At `5770e44` against the phase's start, three runs each in turns on a quiet machine; ms a 1/120 s step.

| Scene | Before | Now | Change | Sim's worker, heavy engine, slowest detail engine (budget 4 each) |
|---|---|---|---|---|
| EF4 over the houses-only town | 4.52 | 4.88 | +8% | 3.12, 2.27 |
| Detail zone in the core's passage | 11.08 | 10.31 | −7% | 2.48, 1.16, 3.49 |
| EF4 over the mixed town | 7.21 | 7.48 | +4% | **4.09**, 3.98 |

- No scene is more than 10% slower. Against the saved baseline (`46168ce`): +3%, −6% and −3%, with the mixed town's sim worker at 3.96 ms.
- The mixed town's sim worker stands at its budget: 4.09 and 3.96 ms in two measurements, about 0.2 ms more than before (BL-142, accepted by the user, 2026-12-28).
- **Where it goes** (the same 20 s counted and profiled on both versions): 17% more loose pieces fly below 10 m, because the lift near the ground is weaker, so more of them meet buildings. The check of those
  meetings is most of the difference; the wind's own lookups are not. No cheap saving found, none taken.
- The heavy engine and the packing of the app's frame (+0.07 to 0.09 ms) grow with the number of pieces too.

## Validation

2026-12-28, once, at `ccb68d5`, on branch `validate-phase-15`; nothing in `src` changed. Every check with its reason and figures: `docs/backlog.md`, "Phase 15 validation run".

**What ran:** all parts of `npm run verify`; air in against air up for 4,000 random settings, whole life cycles and all three storm types; every preset's rating and path width on four unused seeds, before and after; the wind's profile and the inflow layer against
published data; fallen trees; 17,500 hits on heavy pieces at rest; sixteen 20 s passes over the mixed town (EF3 to EF5, four seeds) and a whole EF4 storm, every piece watched; house strengths on a held-out town; lofting and radar with a new seed, before and after;
and whether anything that waits for its wind breaks late.

| Exit criterion | Met? |
|---|---|
| 1. WIND-34 to WIND-38, and every restated criterion | **Yes.** All pass, WIND-39 and 40 and DEB-40 too. One criterion this phase didn't mean to touch fails because of it: TERR-19, the ground scour (BL-143). (So does the timing test SIM-19, BL-149.) |
| 2. Every preset keeps its EF rating, its EF0 path width in WIND-24's range | **Yes**, on seeds 11 to 14: EF0 74.5 mph, EF1 95.8, EF2 123.3, EF3 144.0, typical EF4 178.1, wide EF4 166.3 to 177.0, EF5 227.1 to 236.8; paths 50 m to 2.76 km. The wide EF4's lowest is 0.3 mph over the EF4 line. |
| 3. The wind from 10 to 100 m follows ASCE 7-22 as closely as before | **Yes, more closely:** 3.8 to 5.9% off (rms) by preset, before 5.2 to 6.3%. |
| 4. Lofting, the debris signature and the fallen trees in their published ranges | **Yes.** Debris tops 4.6 and 5.3 km in the two EF4s (observed 2 to 8 km), least radar correlation 0.31 as before; trees fell in wind turned inward by 16 to 36° (Joplin 2011: 17 to 63°). |
| 5. The lookup takes no longer, no scene more than 10% slower | **Nearly.** Scenes +8%, −7% and +4%. A lookup takes less time or the same but near a small EF1's core, up to 5% more (BL-148). |
| 6. The user has seen the EF4 and the EF1, and signs off | **Yes:** before-and-after pictures from the app were shown on 2026-12-28, and the user signed off the same day. |

| | Result |
|---|---|
| `typecheck`, `trace` | Pass; 555 criteria, none without a test. |
| Tests | All 1,035 unit tests and 58 of 70 validation tests pass; of the 12 that fail one is new (TERR-19). |
| `test:timing` | 11 of 12 pass, TERR-24, VEH-05 and BLDG-15 among them. SIM-19 fails: four towns cost 11 to 13% more a step than one, limit 10% (BL-149). |
| **No new pass-through** | **One light piece** in sixteen passes and a whole storm, 242 million positions: a glass shard through an office building's parapet (BL-147), by code this phase didn't change. No heavy piece went through, fast or slowly, and none hangs. |
| Heavy pieces at rest, hit by heavier ones | **44 in 7,500 hits were pressed through a house's roof or wall, and most stayed inside** (BL-145, high). As many before the phase; the project's checker can't see it (BL-146). |
| Waiting | As in Phase 14: about 15 of 294,000 failures 1/30 to 1/15 s late, nothing ends up different in an ordinary storm. |
| House strengths, held-out town | Standard houses within 2.8% of the scale's speeds. |

**What still fails, and since when:**

| Test | Since |
|---|---|
| TUN-06, TUN-08 (BL-054), DMG-15 (BL-049), HSE-09 at DOD 10 (BL-050), STR-14 (BL-055), TREE-05 (BL-045), DEB-12/16, which crashes on tree debris (BL-056; measured by its script every figure passes) | before Phase 13 |
| VEH-03 (BL-083), LAB-14 (BL-022) | Phase 13 |
| IMP-17, IMP-31 and SIM-18 over a detail spot (BL-139, deferred on 2026-12-28) | Phase 14 or before |
| **TERR-19 (BL-143), SIM-19 (BL-149)** | **Phase 15** |

**New in the backlog:** BL-143 to BL-149, all decided by the user on 2026-12-28, with BL-142 from slice E. Accepted, and written into the specs the same day: BL-142 (Spec 18 v1.19), BL-144 and BL-148 (Spec 01 v4.1) and BL-149 (Spec 08 v1.31: SIM-19's
limit for a step is now 1 ms more for four towns; rerun at 0.92 ms, passes). Deferred: BL-143, BL-145, BL-146 and BL-147. Nothing found here is to be fixed before the sign-off. Until the parked items are taken up, TERR-19 fails, and a heavy piece on a house's roof can still be pressed through it.

## Retro and simplifications

### Simplifications

- **The wind is still a formula, not a solved flow** (Spec 01). Air in equals air up inside the core at every height; how strong the two are is set from measurements, not worked out from pressure and friction.
- **Outside the core the storm's own wind takes over** without being made to match: fair in Classic and HP storms, up to a fifth too little air in an LP storm (accepted, BL-144).
- **The jet on a weak tornado's axis is a mean over its width;** simulations show momentary updrafts of 1.5 to 2 times the swirl in cores narrower than the sim's.
- **The strongest wind stays 20 m up.** The sim's winds are 3-second gusts, and the lower peaks radar finds are momentary ones (Spec 01, decision 13).

What the phase leaves open:
- **A heavy piece on a house's roof or against its wall can be pressed through it** when something heavier hits it: 44 in 7,500 thrown hits, none in sixteen town passes and a whole storm. As common before the phase (BL-145). The checker the tests use can't see it (BL-146); the two belong together. Deferred.
- **A glass shard went through an office building's parapet,** once in 242 million positions (BL-147, deferred), by code this phase didn't change.
- **The EF2 thins the soil in 1% of its core,** so TERR-19 fails until it is retuned (BL-143, deferred).
- **No room to spare:** the sim's worker takes its whole 4 ms in the mixed town, and a town of four times the area adds 0.7 to 0.9 ms of the 1 ms it may. Phase 16's larger towns have to buy back what they add.

### Retro

**A trial and the literature before the build.** A throwaway script settled the shape of the flow, and holding it against published simulations showed its one fault (too weak a lift near the ground in a weak tornado) before anything was built in the sim.

**A small change of the wind reaches everything tuned to it.** The balance itself took one slice; the presets' speeds, the house and mobile home strengths and one lofting yardstick had to follow. The ground scour was checked before the presets went up and not after, so its failure waited for validation: recheck what was already checked when an input to it moves.

**"Nothing goes through" is only as good as the checker.** Every earlier result meant nothing fast. Hitting pieces that lie still, thousands of times, found what no storm had shown, and showed that slice D's fix for upper floors was only part of the answer.

**A limit as a share moves with the rest.** The larger-town target failed largely because one town got cheaper. Like the ground track's in Phase 14, it is in ms now.

## Demo checklist

About ten minutes. The storm is on as usual; Restart between storms.

1. **EF1 · Small tornado.** Follow it to the first houses. Loose siding on the lawn is swept in toward the middle; before, it mostly stayed by the houses.
2. **EF4 · Violent wedge.** From outside it looks as it did. Fewer heavy specks circle its base; from inside its path, the wind at the ground blows inward to about half the core radius and outward from the eye within that.
3. **Look at what flies high** in the same storm: paper and insulation, hardly a gutter or fence panel.
4. **Damage** in the wide EF4: about as many houses ruined as before, a few more trees down.
5. **Radar**: the debris ball is there, about the same size.
6. **To decide:** the height of the strongest wind (slice A's note: leave it).
