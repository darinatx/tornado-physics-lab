# Spec 11 — Storm Structure

Status: Approved (v2.13) — Phases 9, 12, 14 and 15. Requested by the user 2026-12-09. Technical choices are
made below (CLAUDE.md rule 1). v2.0 (Phase 12): the storm steers the tornado, and its winds reach
the ground and carry the debris aloft.

This spec describes the parent supercell the proof of concept (POC, `poc/storm/`, local branch
`poc/phase-10-storm`) built and the user reviewed over many rounds. Phase 9 moves that working
code into the sim; it is not rewritten. Where the POC's behaviour is the requirement, this spec
says what it does and the acceptance criteria pin it down. The radar is its own spec
([Spec 20](20-radar.md)).

## Purpose

Show the storm the tornado comes from: its clouds, rain and life, at a cost the sim can afford,
with every feature placed by one kinematic structure so the clouds, the rain and the radar always
agree. It is kinematic (prescribed), not a cloud-resolving simulation.

## Model

### Frames and units

- **Storm frame:** origin at the low-level mesocyclone, x east, y north, z up, in **km**; the
  frame moves with the storm. *(v2.0)* It is turned so the storm's motion points along the sim's
  Direction setting, and held; the storm steers the tornado (below), so the tornado's track
  follows from the storm, not the other way round. On a straight track (the lab, the wind tunnel,
  the benchmark's fixed passes) the storm is placed round the tornado as before (v1.x).
- **Storm clock:** in **minutes** since the first tower.
- Everything crossing into the rest of the sim (positions, winds, heights) is converted to SI at
  that boundary (m, s, m/s). See Decisions.

### The structure (`skeleton`)

A small set of elements, set by the preset and the storm's stage; every feature is derived from
them (the POC's `model.ts` `skeleton()` and `stormState()`):

| Element | What it is | Drives |
|---|---|---|
| Storm motion | (12, 6) m/s in the storm frame (~13 m/s toward the ENE) | storm-relative winds, orientation |
| Updraft axis | east/south-east of the mesocyclone, tilted downshear with height | tower, overshoot, anvil origin, rain-free base |
| Low-level mesocyclone | origin; radius 2 km; rotation up to 28 m/s | rotation of the base and wall cloud; radar couplet |
| Forward-flank gust front (FFGF) | curve from the mesocyclone running east along the forward-flank rain's south edge | tail cloud (cool side), inflow bands and beaver tail (warm side) |
| Rear-flank gust front (RFGF) | curve from the mesocyclone running S/SSW, its inner end wrapping cyclonically as the storm occludes; its outer part trails straight behind the storm | flanking line, hook, clear slot |
| Wall cloud | on the updraft's rear flank next to the forward-flank rain; widened to keep the sim tornado's funnel inside it | wall cloud, tornado position |
| Rain core and hook | the forward-flank core downshear of the updraft, its hail maximum against its south edge; the hook rooted on the core's rear flank, wrapping round the mesocyclone with its tip at the tornado | rain curtains, radar echo, clear slot |

### Precipitation field (one source)

One low-level field (`precipFields`) is evaluated on a grid (80 km square, 400 × 400, 0.2 km)
and gives three channels: the radar echo, the clear slot, and the visible rain. The rain curtains,
the clear slot carved out of the low cloud, the radar and the cold pool (below) all read this
grid, so they can't disagree. Rain opacity comes from the echo: dBZ by the radar's own mapping,
then rain rate by Z = 300 R^1.4 (capped at 100 mm/h), then visible extinction 0.4 R^0.75 per km.
The grid takes ~60 ms to fill, so after the storm's first frame (and a jump in time, where the
clouds' rebuild needs it at once) it is computed in the radar's worker and returned with the scan
(Spec 20 v1.2, RADAR-11), every 0.4 s as before.

### Storm wind (for the radar and the clouds)

`windBase` (environment, mesocyclone, RFD surge, cold pool) plus `windTor` (the sim's tornado):

- **Environment at low levels:** a low-level jet of ~15 m/s from about 185°.
- **Cold pool:** rain-cooled outflow under the rain (the echo smoothed over ~3 km on a 0.4 km
  grid, edge where that falls below light rain). Inside it the outflow **replaces** the environment's flow: ~9 m/s
  outward from the heavier rain plus a ~4 m/s drift toward the mesocyclone. Its edge is the gust
  front, a sharp ~1 km wind shift.
- **Mesocyclone:** Rankine, radius 2 km, slightly convergent; at the radar's lowest tilt its
  strength follows the low-level mesocyclone's development (below). Fully developed, the
  low-level mesocyclone turns at half the mesocyclone's rotation aloft (~14 of 28 m/s at 2 km;
  `STORM_LOW_MESO` in `src/config/storm.ts`), so the radar's couplet without a tornado reads like
  a non-tornadic circulation and the tornado's own winds set how strong it looks (STORM-16).
- **RFD surge:** a westerly surge behind the hook, as the RFD develops.
- **Tornado:** the sim's own tornado (Spec 01 `tangentialProfile`, live peak speed, core radius,
  decay and spin), none before it is spawned.

### Clouds: parcels

Cloud is made of parcels carried by the storm wind (the POC's `simpleClouds.ts`, its default
"parcels" mode): updraft thermals condense at the base and rise turning with the mesocyclone,
stop at the current top and evaporate (a growing cumulus) or spread downshear as anvil once the
top reaches the tropopause; inflow parcels stream in along the beaver tail and inflow bands; the
wall cloud condenses below the base and rises into it; the RFD's clear slot evaporates low cloud;
the flanking line is a row of smaller updrafts along the RFGF; the tail cloud runs along the cool
side of the FFGF. Parcel kinds: tower, anvil, inflow, forward-flank precipitation cloud, wall,
flank, base, cumulus, tail, glaciated. About 4,500 parcels.

The parcels are splatted on the GPU into a coarse grid (the whole storm) and a fine grid (around
the mesocyclone), and a volume raymarch draws them with the rain, the funnel and the debris cloud:
baked sun and sky transmittance, one lighting rule for every cloud sample, the host scene's fog,
temporal blending in the storm frame. The tornado (funnel from the sim's condensation physics,
Spec 06; debris cloud) is baked into a small grid around it and drawn inside the same volume.

*(v2.13)* **What the cloud and rain look like**, after a mock-up the user reviewed. All of it is drawing:

- **The wall cloud and what is above it.** The wall cloud turns fastest at its middle: a tight low-level mesocyclone, 24 m/s at 0.55 km from the tornado's axis, before there is a tornado too. Curved bands and lumps
  spiral in under the base with it. Torn scraps of scud form low on the rain side, are drawn in round it and up into it, and the rear-flank downdraft's dry air evaporates them. The air rising through the wall cloud stays cloud: a neck of tower pieces leans
  from it into the tower's rear side (STORM-34).
- **The storm goes on turning** while it waits for a tornado (STORM-35).
- **Rain** hangs in shafts 1–2 km across from an uneven cloud base, and leans with the storm's own wind (STORM-36). Within 13 m of a camera in the rain, single drops fall and blow along in the sim's wind there. Wet pavement
  darkens and mirrors the sky. Snow and rain fall out of the anvil over the heavy echo.
- **Light.** Light scattered many times fills cloud softly, creases between lumps are darker than their crowns, and the bright horizon lights the base from the side: three level rays baked with the grids below 3.4 km above the base.
- **The anvil** hangs in pouches and streaks near the tower frays out at its sides beyond 6 to 16 km from it, and thins to a veil from 20 to 62 km downwind. A storm that has lost its updraft evaporates from below.

### Life cycle

Two modes, plus Off:

- **Mature storm:** the fully developed storm, steady, ready for a tornado: the life cycle held
  at its tornado stage, which follows the sim's own tornado (spawned by the user) through
  formation, maturity and rope-out.
- **Full life cycle:** a storm clock from 0 to 135 min (the POC's `growthSimple`):

| Storm min | Stage | What changes |
|---|---|---|
| 0–6 | Towering cumulus | tower top 2.7 → 5 km, updraft building, a cumulus field around it |
| 6–13 | Inflow | inflow along the forward flank (0 → 1 by 18 min) |
| 13–21 | Cumulonimbus | tower spins up (rotation 0 at 9 min → full at 30), top to 11.6 km by 21 |
| 21–28 | Anvil | anvil at the tropopause (~12 km), overshooting top |
| 22–32 | Forward-flank rain | first light rain by 22, heavy core by 32; rain reaches the ground 17–21 |
| 36–50 | Rear flank | RFD, clear slot, flanking line |
| 42–58 | Wall cloud | wall cloud lowering |
| 58 | Tornado | the sim's tornado spawns; the clock follows sim time while it runs |
| after | Occlusion | the RFGF wraps, the tornado drifts rearward and ropes out |
| 98–120 | Decay | updraft weakens; outflow surges ahead; rain falls out |
| 106–135 | Dissipating | the tower fades as a whole; the anvil drifts off |

- **Two speeds:** the storm clock runs time-lapse (½, 1, 2 or 5 storm minutes per second) except
  while the tornado runs, when it follows the sim's time at the tornado speed (¼× to 4× real
  time). Damage physics is unchanged: the tornado always runs on the sim's fixed timestep.
- **Low-level rotation at the radar's lowest tilt:** the mesocyclone forms aloft first; at low
  levels only weak, broad rotation (30 %) once the tower rotates, full once the RFD and wall cloud
  develop (half the rotation aloft, above), fading in decay. The RFD surge follows the RFD.

### The storm steers the tornado (v2.0, Phase 12)

The storm's ground motion is sim state: the sim (Spec 08) moves it on its fixed timestep, from
the seed and the settings alone, so a run is reproducible and the clouds, the radar and the
damage all see the same storm.

- **Storm motion:** the low-level mesocyclone's ground position M moves at the tornado preset's
  translation speed along the Direction setting, steadily. (A tornado moves with its parent
  storm, and storm motion is the steering by the deep-layer mean wind: steady over a tornado's
  life.) The storm-relative structure above is unchanged; its motion vector `STORM_MOTION` sets
  only the frame's orientation, and every storm-relative wind keeps its storm-relative value.
- **Formation:** the tornado forms under the wall cloud, at the low-level mesocyclone (storm-relative
  offset o = 0), when the life cycle reaches its tornado stage (Mature storm: when the sim starts).
- **Mature:** it moves with the storm: ground velocity = storm velocity.
- **Occlusion and rope-out:** as the rear-flank gust front wraps round the mesocyclone, the
  tornado moves rearward and to the left relative to the storm into the rain-cooled air, where it
  ropes out. Its storm-relative velocity is u_occ·k(t) along d̂, the rear-left direction of the
  v1.x occlusion drift (storm frame (−1.6, 0.9) normalized: ~56° behind the storm's left side);
  u_occ = 0.75·|V_storm|, k ramps 0 → 1 (smoothstep) over the first fifth of the rope-out and
  holds. Its ground track therefore turns ~47° left and slows to ~85 % of the storm's speed: the
  late left turn of occluding tornadoes. The ground velocity (storm + drift) is the tornado's
  translation for Spec 01 (the right-side asymmetry follows the tornado's own motion).
- **One life for the storm and the tornado:** the tornado stage of the storm's life (`life`,
  0.22 → 0.9, the value every storm feature reads) runs from the tornado's own life cycle
  (Spec 01): 0.22 → 0.62 over spin-up and mature, 0.62 → 0.9 over rope-out. The occlusion
  (smooth 0.62 → 0.9 of `life`) therefore spans the rope-out exactly: the tornado ropes out as
  the storm occludes, and the wall cloud, the clear slot and the hook wrap with it. The storm's
  drawn tornado position (`torPos`) is the sim's offset o, not a separate curve.
- **After the tornado (v2.12):** the drift ends with the tornado. k eases from 1 back to 0 over the same fifth of the rope-out,
  and from then on what is left of the old circulation moves with the storm. The hook, the wall cloud and the clear slot are
  placed on it, so they stay where the tornado died in the storm. The storm's `life` goes on from 0.9 to 0.97 over the 10
  minutes after the tornado (smoothstep), in the Mature storm as in the full life cycle, and its stage reads "Dissipated"
  from the moment the tornado is gone.
- **Full life cycle:** the storm moves for its whole life; it is placed so the tornado forms
  where the sim's start position puts it (the path centred on the map, as before).

### Storm winds at the ground (v2.0, Phase 12)

The storm's own near-ground wind: what blows away from the tornado. It replaces Spec 01's
fixed environmental wind as the far field round the tornado (Spec 01 v3.0, "Carried wind"),
so the warm-sector inflow, the forward-flank outflow and the rear-flank downdraft's damaging
surge reach the houses and the debris. 10 m, 3-second-gust equivalent (Spec 01's basis),
ground-relative, SI:

- **Inflow (warm sector):** 10 m/s blowing 80° left of the storm's motion (the backed
  south-easterly surface flow of tornado environments, typically 5–12 m/s).
- **Forward-flank outflow:** under the forward-flank rain, on the cold side of the
  forward-flank gust front, the cold pool replaces the inflow, as aloft (the same cold-pool
  fraction as `windBase`, STORM-10): 8 m/s outward from the heavier rain plus 3 m/s toward the
  mesocyclone. Forward-flank outflow is weaker than the RFD's.
- **RFD surge:** behind the rear-flank gust front, a surge blowing from the west-south-west (the
  radar's RFD direction, storm frame (1, 0.2)), with a peak 3-s gust U_rfd = 30 m/s at full
  development (Classic; LP 0.7×, HP 1.2×), following the RFD's development (`rfdWindK`) and
  strongest while the RFD surges at tornadogenesis and at the occlusion. Mesonet probes in RFDs
  measure 3-s gusts of 25–40 m/s, and damage surveys rate RFD damage EF0–EF1 (rarely EF2).
  *(v2.2)* It lies along its gust front's first leg (the front's inner 3 km, beside the
  mesocyclone): G_rfd = exp(−((a − 1.5)/2.5)² − ((s − 0.6)/1.2)²), with a the distance down
  that leg's line from the mesocyclone and s the distance behind it (km). Its peak is 1.5 km down
  the front and 0.6 km behind it. It is over half strength from about 0.6 km rear-left of the
  mesocyclone (the hook, wrapping its west side) to 3.6 km down the front, and up to 1.6 km
  behind it. Observed RFD outflow is strongest near the hook's tip and just behind the gust
  front's leading edge. (The leg's coordinates are used, not the distance along the bending
  front: behind a bend that distance jumps between a point's two nearest segments.)
- **The gust fronts bound the air masses (v2.2).** The forward-flank and rear-flank gust fronts
  are the structure's (`skeleton`'s `ffgf` and `rfgf`, the lines the radar's Structure overlay
  draws). They start at the mesocyclone and follow the RFD's surge and the occlusion. Each is
  extended straight past its ends. A point's signed distances to them are s_F (+ on the
  forward-flank side, left of the front looking down it) and s_R (+ behind the rear-flank front,
  to its right). Each front is a 1 km wide transition, G(s) = smoothstep from −0.5 to +0.5 km.
  That is the radar's gust-front shift (STORM-10); mesonet transects find 0.1–2 km. The 250 m grid
  resolves it: a 0.5 km transition erred by 3 m/s between nodes (STORM-25).
  - Cold air lies only on the cold side of a front. The warm sector between the fronts, ahead
    of and right of the mesocyclone, is the inflow, as in the conceptual model of the supercell
    (Lemon and Doswell 1979).
  - Cold air behind the rear-flank front is the RFD's. Where a point is behind both fronts
    (rear-left of the mesocyclone, the occlusion), the cold air is the RFD's where s_R > s_F.
    That is the hook, wrapping the mesocyclone's west side.
  - The tornado stands where the three meet. As the storm occludes, the rear-flank front wraps
    round the tornado's east side and the tornado ends up in the cold air.
- **Not included:** the mesocyclone's rotation and the tornado. At the ground the tornado's own
  field (Spec 01, with its free-vortex outer flow) is the near-vortex circulation; adding the
  low-level mesocyclone as well would count it twice.

Where they meet (the replacement rule, as aloft): `base = (1 − c)·inflow + c·outflow`. Here c is
the cold-pool fraction c_echo · G(max(s_F, s_R)) (v2.2), with c_echo from the echo at 0.4 km,
smoothed over 1.2 km, on the cold pool's own grid 44 km square round the mesocyclone. Then
`u = (1 − w)·base + w·U_rfd·k_type·d̂_rfd`, with w = G_rfd·G(s_R)·`rfdWindK` (s_R the distance
behind the whole front), so the surge's peak
is U_rfd × the preset factor × its development. Its **kind** at a point (the probe's, Spec 07
INST-22) is the largest of three weights, with r = G(s_R − s_F) the cold air's RFD share:
- inflow: (1 − w)(1 − c);
- forward-flank outflow: (1 − w)·c·(1 − r);
- RFD: w + (1 − w)·c·r.

The grid keeps each node's kind, and a point takes its nearest node's.

**Representation (the cheapest that keeps it):** the field is a storm-relative grid, 36 km
square round the mesocyclone at 250 m (145 × 145; v2.1: 24 km did not reach the far corners of
the 12 km map from a mesocyclone on it, up to ~17 km), rebuilt every 1 s of sim time from the
structure and the life (the storm changes over tens of seconds), with the cold pool rebuilt
every 5 s (v2.1: the rain's shape changes over minutes; it was most of the rebuild's cost).
Nodes outside the cold pool's box and the RFD's footprint (each weight under 2·10⁻⁴, which moves
the wind by under 0.01 m/s) are set to the inflow without computing them. Spec 01 samples it
bilinearly, moving it with the storm between rebuilds; off the grid it is the inflow. Below
10 m it slows by the terrain's power law, like any surface wind.

**Where it reaches (v2.1).** Houses and trees are checked for damage only within the damage
range round the tornado (6·R_max, Spec 03, Spec 15); the storm's wind can damage beyond it, in
the RFD. Each grid rebuild also finds the **hot zone**: the smallest circle (storm frame, about
the centroid) holding every node where the storm's wind reaches U_hot = 17 m/s, the lowest wind
that damages anything modelled (leaves start to tear at ~17 m/s, Spec 15; houses' DOD 1 at
~24 m/s). Houses and trees in the hot zone are checked as those in the damage range are, and
the report samples the buildings there (Spec 16 REP-19). Only the RFD reaches U_hot (inflow
10 m/s, forward-flank outflow ≤ 11 m/s), so the zone is the RFD, ~4–5 km across at full
development (the surge is over 17 m/s out to ~2.5 km along its long axis), or nothing.

### Storm winds aloft (v2.0, Phase 12)

What carries lofted debris above the cloud base (Spec 04 v3.0), ground-relative, SI:

- **Environment:** a hodograph veering and strengthening with height, linear between
  (storm-frame axes, at the Classic storm's 13.4 m/s motion): 1 km (1.5, 15) m/s, the low-level
  jet above; 3 km (10, 10); 6 km (18, 8); 10 km and above (26, 11.7), the anvil-level wind
  along the shear (28 m/s). Scaled by |V_storm| / 13.4 m/s, since the storm's motion is the
  mean of this wind.
- **Mesocyclone:** Rankine, radius 2 km, 28 m/s (× the life cycle's spin), from 1 to 8 km,
  about the tilted updraft axis.
- **Updraft:** w = W_u · f_u · sin(π·z / z_top), f_u = exp(−(r_u / R_u)²), from the ground to the
  tropopause z_top = 12 km *(v2.3; v2.0 started it at the cloud base, see below)*, with r_u from
  the updraft axis at height z (its base plus the tilt above the cloud base, `skeleton`, as the
  storm is drawn), R_u = 3 km × the preset's updraft scale (× the life cycle's width), W_u =
  40 m/s at maturity (supercell updrafts are observed at 30–60 m/s) × the life cycle's updraft.
  That gives 10–20 m/s at 1–2 km, as dual-Doppler analyses of tornadic supercells find. The
  tornado's own core updraft (Spec 01: W_max times its radial shape, which it has reached by 500 m up; *v2.11*: fading with a vortex under 10 m/s) continues
  above the cloud base and fades into it over 2 km (e-folding), so what the tornado lifts enters
  the storm's updraft.
- **Air moves with the columns** *(v2.3)*: inside the updraft, air rises along its tilted axis, so
  its storm-relative horizontal wind is the tilt × w (a steady tilted updraft's streamlines);
  outside, the environment's storm-relative wind; blended by f_u. Inside the tornado's column
  (weight g = exp(−(r / 2R_max)²) fading above the cloud base as its updraft does) air moves with
  the tornado. The mesocyclone turns the air outside the tornado's column. Ground-relative:
  U = (1 − g)·[V_storm + (1 − f_u)(U_env − V_storm) + f_u·tilt·w_s + U_meso] + g·V_tornado.
- **Air density:** ρ(z) = 1.2 · exp(−z / 8.5 km) kg/m³.

Pure functions of the storm state; no grid (only lofted pieces read them).

### Cost (v2.0)

Measured in the slices (Spec 18 `bench:ab`); estimates here.
- Steering: a few vector operations per step: nothing measurable.
- Ground winds (measured, v2.1; v2.2 +0.4 ms for the gust fronts): the wind grid's rebuild ~1.8
  ms (2.2 with v2.2's fronts) every 1 s of sim time (the
  nodes in the cold pool's box and the RFD's footprint), the cold pool's ~4.7 ms (12,100
  precipitation samples) every 5 s: ~0.02 ms a step averaged (a full rebuild every second was
  ~9 ms, 0.075 ms a step). Each `windAt` query outside the core adds a bilinear sample, its frame
  transform folded into six coefficients per step (`makeStormSurface`), with no allocation:
  ~7 ns, ~9 % of a query.
- *(v2.1)* The hot zone: houses and trees in the RFD are checked as those near the tornado, a
  few hundred more in a town while the RFD crosses it; one circle test per house otherwise, and
  a kept list of the zone's trees (Spec 15 v1.10). Measured in slice B. In both bench scenes the
  RFD lies over the town, and the damage it does at first cost +24 % (EF4 town) and +36 % (detail
  core) on the damage section. It was bought back in the slice by the calm screen by part class
  (Spec 03 v2.11) and the trees' kept stem nodes and hot-zone list (Spec 15 v1.10). Results are
  identical. With them the damage section is +0 % and −8 %, and the scenes +1 % and +2 %, against
  the slice's start.
- Aloft winds: a few exponentials per lofted piece per aloft step (Spec 04).

### Presets (storm type)

LP, Classic and HP change only the structure's values (the POC's `PRESETS`):

| | LP | Classic | HP |
|---|---|---|---|
| Rain-free base | 1.9 km | 1.2 km | 0.9 km |
| Rain core | small (0.55), 9 km downshear | 1.5, 3.5 km | 1.7, 2.5 km |
| Hook | none | wraps 1.2π | broad, wraps 1.45π (kidney echo, rain-wrapped tornado) |
| Updraft | narrow (0.7), strongly striated | 1.0 | broad (1.15) |
| Inflow cloud / beaver tail | almost none (0.15) | 1 | 1.2 |
| Rain falls from | the anvil (no low precipitation cloud) | the forward-flank cloud | the forward-flank cloud |
| Flanking line | short (0.35) | 1 | 0.7 |

Choosing a type rebuilds the storm and sets the sim's cloud base to the type's base (the cloud
base control's upper limit is 2.5 km so LP fits).

### Controls (UI; Spec 07 v1.19, "Storm panels")

The app opens with the Mature storm over the town, the Classic type, at the Start view.

- **Storm:** Off / Mature storm / Full life cycle (a segmented control). Leaving the life cycle
  rebuilds the mature storm.
- **Speed:** at the top in every mode; in Full life cycle, a storm speed and a tornado speed, the
  active one highlighted.
- **Life cycle:** play/pause, a timeline with Tornado and Decay marks, "Jump to tornado".
- **Storm type:** LP / Classic / HP cards with a one-line description.
- **Tornado strength:** the sim's presets (renamed from "Tornado type").
- **Hide instruments (H):** one toggle that hides every instrument, not just the radar.
- **Views:** includes "Start view (town)", the view the sim opens with.

## Acceptance criteria

- **STORM-01** Every feature's position is a function of the structure: moving the mesocyclone,
  updraft axis or a gust front moves the features derived from it and nothing else.
- **STORM-02** The tail cloud lies on the cool side of the FFGF, in a band from the wall cloud
  toward the forward-flank rain core, and drifts into the wall cloud.
- **STORM-03** One precipitation source: the rain curtains, the clear slot, the cold pool and the
  radar read the same grid; the hook follows the RFGF and its tip is at the tornado.
- **STORM-04** The clear slot lies inside the hook's curl (within ~2.5 km of the tornado, on its
  rear side) from the rear-flank stage on, and widens as the hook wraps. (HP: the slot is hidden
  in the wrapping rain, STORM-05.)
- **STORM-05** Presets change only the structure's values: LP has no hook and the highest base;
  HP has the lowest base and the widest wrap; Classic is between; each preset's echo matches its
  reference shape (LP: no hook; Classic: a hook round more than half the mesocyclone; HP: kidney,
  the mesocyclone wrapped all round, rain-wrapped with no clear slot).
- **STORM-06** Full life cycle: the stage values at the key minutes match the table above (tower
  top, anvil, rain at the ground, rear flank, wall cloud, tornado at 58 min, decay).
- **STORM-07** While the tornado runs, the storm clock follows the sim's time at the tornado
  speed; outside it, at the storm speed; the sim's fixed timestep is never changed.
- **STORM-08** Mature storm shows the developed storm at its tornado stage, following the sim's
  tornado; switching from Full life cycle back to Mature storm rebuilds it.
- **STORM-09** Low-level rotation (radar tilt) is zero before the tower rotates, about 30 % once
  it does, full after the RFD forms, and fades in decay.
- **STORM-10** The cold pool replaces the environment's wind inside it (it doesn't add to it),
  follows the rain (full under heavy rain, absent outside it), and along the forward-flank gust
  front its edge (10 % to 90 %) is ~1 km wide, never over 2 km.
- **STORM-11** Determinism: the same seed and inputs give the same parcels and fields.
- **STORM-12** *(v2.0)* The storm's motion is the Direction setting at the preset's translation
  speed, steady; on a straight track it is taken from the tornado as in v1.x and held.
- **STORM-13** The storm draws through a render hook in the sim's renderer (no setter hack); with
  the storm Off, the sim's render is unchanged.
- **STORM-14** Frame budget: the storm layer's cost is measured at the Start view and the chaser
  view, mature stage, and recorded; budget 6 ms CPU and 8 ms GPU per frame at the reference size
  (a 1920 × 1080 drawing buffer, `STORM_FRAME` in `src/config/render.ts`). The frame profile
  (`stormParams.profile`) times each stage on the CPU and the GPU and checks the budget.
  Measured (slice E, below): CPU within budget; GPU over it (backlog BL-033).
  *(v2.6)* The frame test measures it repeatably, with the storm running (Spec 18, BENCH-11): both views, and
  with `--passes` what the whole layer and each of its parts cost.
- **STORM-18** *(v1.6)* The volume march traces half the cloud layer's pixels each frame, in a
  checkerboard that alternates every frame, so each pixel is traced every second frame and both
  halves together cover every pixel once. A resolve pass rebuilds the whole layer: a traced pixel
  as the march left it (blended with its history as before); an untraced one from last frame's
  layer, reprojected, and held within the range of its traced neighbours (or their mean, with no
  history). Off (`stormParams.checker = false`) is the full march, for comparison.
- **STORM-19** *(v1.6)* The storm's grids (the parcel splat and the density, sunlight and skylight
  bakes) are rebuilt when the fastest cloud in the model (40 m/s) could have moved 8 m *(v2.8; 2 m before)* since the
  last rebuild, rather than on every frame, and never less often than every 16 frames *(v2.8; 8 before)* while the
  storm moves, nor more often than the quality tier allows. In the mature storm at real time that
  is every 12th frame at 60 fps, and every 3rd at 4×; the life cycle's time-lapse moves the cloud farther than that each
  frame, so it rebuilds every frame as before. Off (`stormParams.bakePacing = false`): every frame.
  *(v2.7)* A rebuild is spread over the frames until the next one: its layers in the same order as before, each once, from the parcels, rain and
  footprint as they were when it began, about the same time's worth in every frame, and the last one done before the next rebuild begins. The first frame, a jump in
  the storm's time, a new storm type and a restored graphics context rebuild everything at once.
- **STORM-30** *(v2.8, BL-039)* The tornado's own grid (its density, then its shadow on itself) is rebuilt when the tornado's air, at its peak wind, could have moved half
  of one of the grid's cells since the last rebuild, never more often than every 2 frames or the quality tier's step, nor less often than every 16. A rebuild is spread
  over the frames until the next one: every layer once, the density's before the shadow's, which reads it, and the last one done before the next rebuild begins. The grid stays where it was put until then.
  A tornado that has just appeared, one whose grid no longer fits by more than half a cell (its size, place or height changed at once), and a restored graphics context rebuild all of it at once.
  Off (`stormParams.bakePacing = false`): density and shadow in turn, one each frame.
- **STORM-31** *(v2.10)* The cloud layer's history follows what each pixel shows. Cloud is looked up through last frame's storm frame; a pixel that mostly shows the
  town, through the ground's, which doesn't move with the storm. A point on the ground lands on last frame's screen where that frame's camera saw it, however fast
  the storm moves. History and neighbours count only where they saw the same thing, by distance (within 8% and 10 m), in the march, the resolve and the
  composite, so no sky gets onto a tree or a wall, nor the other way round.
- **STORM-17** *(v1.5, BL-033)* The storm's grid bakes rebuild only where the cloud is: in
  each layer, a rectangle covering every parcel splat and all the rain there, merged with the
  last one rebuilt (density); the same, widened by the margins every read of the light grids
  needs (sunlight, skylight), with the sunlight grid's lowest layers (under 300 m, the ground's
  cloud shadows and the town) and the tornado's column always whole. The rectangles cover every
  cell a splat writes or rain reaches (tested against the splat's own formula), and the frame is
  the same as with whole-grid bakes (within two runs of the same code).
- **STORM-20** *(v2.0)* The storm steers the tornado: from formation through the mature stage
  the tornado's ground velocity equals the storm's (±1e-9 relative), and it stays at the
  storm-relative offset where it formed (under the wall cloud).
- **STORM-21** *(v2.0)* Occlusion: over the rope-out the tornado's storm-relative velocity is
  u_occ·k(t)·d̂ (±1e-6 relative); once k = 1 its ground track turns 47° ± 2° left of the storm's
  motion at 85 % ± 2 % of its speed; the track is continuous and smooth (no jump in position or
  velocity at any stage boundary).
- **STORM-22** *(v2.0)* One life: the storm's `life` follows the tornado's life cycle (0.22 at
  formation, 0.62 at the start of rope-out, 0.9 at its end, ±1e-9), and the drawn tornado
  position is the sim's offset (±1 m).
- **STORM-23** *(v2.0)* The storm's motion, the tornado's track and the storm's surface wind are
  computed in the sim on its fixed step: the same seed and settings give the same track and
  winds (bitwise), with or without rendering, at any tornado speed.
- **STORM-24** *(v2.0, v2.2)* Ground winds: the inflow is 10 m/s, 80° left of the storm's motion (±1 %,
  ±1°) outside the cold pool and the RFD; under heavy forward-flank rain the outflow replaces it;
  the RFD surge's peak, 1.5 km down the rear-flank gust front and 0.6 km behind it, is U_rfd ×
  the preset factor × its development (±2 %); the mesocyclone and the tornado are not in it.
- **STORM-29** *(v2.2)* The gust fronts bound the air masses. At full development, more than
  0.5 km into the warm sector (ahead of both gust fronts) there is no cold air, and the kind is
  the inflow, even under the hook's rain. Behind the rear-flank front the cold air's kind is the
  RFD. Round the mesocyclone, 1 km out, the kind is the inflow right-front (between the fronts),
  the forward-flank outflow north of the forward-flank front under the rain, and the RFD
  rear-right (behind the rear-flank front).
- **STORM-25** *(v2.0)* The ground-wind grid matches the analytic field it samples (within 0.5 m/s
  at cell centres, and within 1.5 m/s anywhere at full RFD development), and is rebuilt every
  1 s of sim time.
- **STORM-28** *(v2.1)* The hot zone holds every grid node where the storm's wind reaches
  U_hot = 17 m/s; with storm winds on, houses and trees in it are checked for damage beyond the
  tornado's damage range, and those in neither are not.
- **STORM-26** *(v2.0; v2.3)* Winds aloft: the environment wind follows the hodograph keys (±1 %)
  scaled with the storm's speed; the updraft is zero at the ground and the tropopause and peaks
  at W_u mid-way (6 km) on its tilted axis (±2 %); on the updraft's axis the storm-relative wind is
  the tilt × w, and on the tornado's axis at the cloud base the air moves with the tornado (±1e-9);
  above the cloud base the tornado's core updraft is its value at the base × exp(−Δz / 2 km); ρ(z)
  as stated.
- **STORM-27** *(v2.0, validation; v2.4)* RFD damage: in a Classic mature-storm EF2–EF4 town pass, some
  houses outside the tornado's EF0 swath (the vortex's own wind, bounded at the house's closest
  approach and never nearer than R_max, under 65 mph), south of the track, reach DOD 2+ from the RFD
  (the storm's share of their peak over half: straight-line damage alongside the tornado, as surveys
  find), several times as many as north of it, and none in the RFD alone reaches beyond EF1-level
  damage: the 3-s gust ≤ 40 m/s there, every house's DOD within what EF1 winds can do (its DI 2
  lower bound ≤ 110 mph), and all but 1% of the damaged houses within EF1 by the DOD's expected
  wind (DOD 4 or less).
- **STORM-15** A Structure overlay on the radar draws the structure, low cloud features and the
  clear slot together (the tool for checking placement).
- **STORM-16** The couplet's scale on the radar (0.5°, 50 km, Vrot = half the peak outbound minus
  peak inbound within 1 km of the tornado) follows WSR-88D observations (Thompson et al. 2017):
  with no tornado under 20 m/s, the range of non-tornadic circulations; growing with the tornado
  presets in EF order; an EF4 over 30 m/s, where almost all EF3+ tornadoes are.

- **STORM-32** *(v2.12)* After the tornado its drift ends: k falls from 1 to 0 over the time it took to rise, without a jump, and from then on the
  tornado's offset from the storm stays as it is. Ten minutes later (and at the longest run's end, 20) the hook ends within 1.5 km of where it did when the tornado died, and there is no rain echo
  further to the storm's rear than then. `life` goes on without a jump, 0.9 to 0.97 in 10 min, by the same rule in both modes; the stage reads "Dissipated" as soon as
  the tornado is gone.
- **STORM-33** *(v2.12)* A ray that comes out of clear air into cloud starts at the cloud's edge: found within 1/16 of the skip that led into it (50 m from 26 km away),
  wherever in the cloud the skip had landed. No single step in cloud, the first included, takes an optical depth over 0.6 (or it is 20 m long). *(v2.13)* Up to 2.2 times that behind cloud that already
  hides most of what lies there: 0.6·(2.2 − 1.2·T), T the share of light still getting through.
- **STORM-34** *(v2.13)* The wall cloud and the tower are one cloud: with a mature Classic, LP or HP storm, over less than 15% of the wall cloud within 1.8 km of the tornado's axis is there a layer of clear air (150 m or more) between it and cloud above it, up to
  4.2 km. (Without the neck over a quarter of a Classic storm's.) The storm keeps to its limit of 9,400 pieces, and the rain cloud leaves the updraft's own 300 of them.
- **STORM-35** *(v2.13)* While the mature storm waits for a tornado (sim time 0) its clouds move at the sim's chosen speed, and stand still while it is paused; when the tornado starts, their time goes on from there without a jump. In the wall cloud, pieces within
  1 km of the tornado's axis circle it counter-clockwise, on average at 60 to 140% of the low-level wind above. Its grids are rebuilt after 24 m of cloud motion, not STORM-19's 8, at most 16 frames apart:
  at real time as often as when it stood still. The sim's own time and its results don't change.
- **STORM-36** *(v2.13)* The rain leans with the wind it falls through: sideways by the storm-relative ground wind over a fall speed of 8 m/s, in km per km of height, at most 1.1; none where there is no wind.

## Simplifications

- Kinematic: no cloud microphysics or dynamics; the structure is prescribed, not simulated.
- One storm; no mergers, no cyclic mesocyclones.
- No lightning.
- *(v2.8)* The cloud's grids are up to 8 m of cloud motion old, and the tornado's own up to half a cell of its air's (STORM-19, STORM-30): in sunlit cloud close to the tornado a slight, steady lag.
- The rain field is two-dimensional (low level); the precipitation aloft follows it.
- *(v2.13)* The rain that is drawn and the radar's echo have a mature Classic storm's hook open to the south-east and drier rain in the rear-flank downdraft (Spec 20 v1.9). The sim's cold pool and the water its debris picks up still read the field
  without either, so a run's winds and damage are what they were. The two differ only round the hook.
- *(v2.13)* The neck, the scud, the shafts and the light are shaped to look right, not computed: the storm is prescribed, not simulated (above).
- *(v2.0)* The storm's motion is steady; no deviant (right-moving) motion change, storm splits
  or cyclic tornado production (one tornado per storm).
- *(v2.0)* The tornado's track follows the storm and the occlusion drift only: no short-period
  wobble or loops about the mesocyclone.
- *(v2.0)* The ground winds are a 10 m gust field from the prescribed structure: no gust-front
  dynamics, internal RFD surges or downbursts beyond the one surge region.
- *(v2.1)* The RFD does not re-loft debris that has settled into the permanent debris field
  (Spec 04): pieces settle once the tornado leaves them behind (6·R_max), before the RFD, ~2 km
  behind, reaches them. Its 30 m/s gust moves only the lightest of them; keeping the whole field
  live for it would cost a resting check per piece per step.
- *(v2.1)* Detail-zone houses (Spec 09) feel the RFD only while in the detail zone; outside it
  the coarse model's DOD stands for them.
- *(v2.0)* The tornado's life is the preset's (gameplay-scaled, minutes); real occlusions take
  5–15 min, so the late left turn is compressed into the preset's rope-out.

- *(v2.12)* The storm outlives its tornado as the same mature storm: the old hook weakens with `life` but isn't replaced by a new one (no cyclic mesocyclones, above), and the Mature storm
  doesn't decay within a run, whose longest is 20 min after the tornado (Spec 16). In the full life cycle the decay starts 34 min or so after it.

## Decisions

- **Move the POC's code, don't rewrite it.** It was built and reviewed over many rounds; a
  rewrite would lose tuning the user signed off on. It is moved into `src/` by layer and its
  interfaces cleaned up (no `window.sim`, no renderer setter hack).
- **Km and storm-minutes inside the storm module.** Storm scales are kilometres and minutes, and
  the shaders and the tuned constants use them. Every value crossing into the rest of the sim
  is converted to SI at the boundary, and names carry the unit (`…Km`, `…Min`) where it isn't
  SI. A narrow exception to rule 5, recorded here.
- **Parcels, not the analytic volume.** The POC's parcel clouds are its default and what the user
  reviewed last; the analytic volume shapes, the "puffs" mode and the first life cycle
  (`growthAt`) are not carried over.
- **Kinematic and cheap over cloud-resolving.** Real-time cloud-resolving models are far beyond
  the frame budget.
- **Frame budget at a 1920 × 1080 drawing buffer** (STORM-14): a 1080p mid-range laptop screen at
  pixel ratio 1. The storm's volume grids cost the same at any size; its screen passes scale with it.
- **How the GPU is timed.** Chrome's WebGL timer queries read 2–3× the frame time on its Metal
  backend (40 ms of passes in a 60 fps frame), and `gl.finish` doesn't block there. So the total
  is timed by draining the queue (a one-pixel read of the screen) around the storm's passes, and
  each pass's share by switching it off (`stormParams.skip`) and taking the difference. The
  timer queries stay in the profile for GPUs where they work.
- **Slice E measurements (2026-12-09)**, Apple M5 (a high-end laptop GPU; a mid-range one is
  likely 2–4× slower), 1920 × 1080, Classic, mature, EF4 tornado running:

  | | Before | After |
  |---|---|---|
  | CPU, storm's own work per frame | 6.4–7.1 ms mean, 63 ms every 0.4 s | 1.3–2.3 ms, no spike |
  | GPU, whole frame, Start view | ~35 ms | 27.5 ms |
  | GPU, whole frame, chaser view | ~35 ms | 25.0 ms |
  | GPU, the sim's own render (storm off) | 4–5 ms | 4–5 ms |

  GPU after, by pass (chaser): density bake ~5 ms, skylight bake ~6 ms, sun-light bakes ~1 ms,
  volume march ~6 ms, tornado bake ~1 ms, splat, scene extras and composite ~2–3 ms. The storm's
  share (~20 ms) is over the 8 ms budget: BL-033.
- **Bakes only where the cloud is** (v1.5, BL-033, STORM-17). Measured 2026-12-11 (Apple M5,
  1588 × 1336 drawing buffer, Classic, mature, EF4 running, chaser view; mean frame time with one
  pass switched off at a time): whole frame 28.2 ms; skylight bake ~6.4, density bake ~5.2,
  sunlight bake ~2.6, tornado bake ~1.5, volume march ~7.6. The three coarse grid bakes visited
  every cell of a 120 × 90 km grid, but the cloud fills a part of it, and the light grids are only
  read near cloud. Each layer's rectangle comes from the parcels on the CPU (the splat's own
  extents: each parcel reaches r·squash vertically and its stretched, turned disc horizontally)
  and from the rain field's extent (shifted and widened as the bake shifts and warps it: the
  curtains' slant and ±2.1 km warp below the base, an LP's shafts leaning aloft). Exactness: a
  density cell outside the rectangle is 0, so rebuilding the union with the last rectangle leaves
  the grid as a whole rebuild would. Light cells outside their rectangle are stale but never read:
  the margins cover the reads (one cell of interpolation, 0.45 km toward the sun, 0.6 km up for the
  skylight) plus the cloud's motion before a layer's next refresh (~0.1 km a frame in the
  time-lapse, 4 frames for sunlight); the ground and the town read the sunlight grid everywhere
  under 300 m, and the tornado's column and the fine grid's box are always included. A skylight
  cell entering its rectangle starts from its new value instead of blending with a stale one.
  Result: the bakes rebuild ~26 % of the density cells, ~49 % of the sunlight's and ~43 % of the
  skylight's; the frame is 2.6–3.3 ms faster (22.7–24.4 → 20.1–21.1 ms, four interleaved A/B runs)
  for ~0.4 ms of CPU (4,500 parcels). Frames compared paused, rectangles on vs off: mean
  difference 0.003–0.016 of 255, no larger than between two frames of the same code.
  Tried and dropped (measured the same way): **6 km tiles** instead of one rectangle per layer
  covered about as many cells (the cloud fills most of its bounding box in each layer) and their
  drawing cost more (−1.4 ms instead of −3.3); **empty-space skipping** in the volume march (a
  coarse occupancy grid, the march jumping empty blocks) saved < 0.3 ms, since the march already
  takes 2–2.5× steps through clear air, and its bake cost ~2 ms; **cutting the light marches** above
  the highest cloud and once opaque saved 0.2–0.4 ms (GPU lanes wait for the slowest ray).
  What remains over the 8 ms GPU budget (volume march, skylight, density) is resolution and
  update rate, which change the picture: the quality tiers (Spec 21) are the lever. The user kept
  High as desktop's default (2026-12-14): 20.1 ms at High, 11.1 at Medium, 8.3 at Low (the same
  scene), so STORM-14's GPU budget is met at Medium, not at High, on this machine.

- **Low-level mesocyclone at half the rotation aloft** (v1.4, BL-036). The POC gave the radar's
  lowest tilt the mesocyclone's full 28 m/s at 2 km, so with no tornado the couplet read Vrot
  24 m/s at 50 km (r ≤ 1 km), above the 20 m/s (40 kt) that Thompson et al. 2017 found best
  separates EF2+ tornadoes, and an EF0–2 tornado barely changed it (25–27 m/s). Measured at
  50 km against the scale of the low-level rotation (Vrot for no tornado / EF0 / EF2 / EF3 / EF4 /
  EF5): full 24 / 25 / 27 / 31 / 38 / 55; 0.6: 17 / 18 / 21 / 24 / 33 / 54; 0.5: 16 / 17 / 19 /
  23 / 32 / 53; 0.4: 14 / 15 / 18 / 21 / 31 / 53. Half is the largest scale that keeps a
  tornado-free couplet in T17's non-tornadic range (< 20 m/s) with margin for the speckle the
  peak-picking adds, and keeps an EF4 above 30 m/s; low-level mesocyclones near 0.5 km are
  observed weaker than the mesocyclone aloft. Only the radar reads this wind: the clouds turn
  with their own rotation (`simpleClouds.ts`), so the storm looks the same.
- **Optimizations in slice E** (each keeps the picture: frames compared with the same frozen
  clock differ by no more than two runs of the same code):
  - The rain grid moves to the radar's worker (above): it stalled the main thread ~60 ms every
    0.4 s (a visible hitch).
  - The density bake skips its noise where the parcels' cover is under 0.05. There the
    roughening can add at most 0.037 (four variance-preserved noises within ±0.71 times
    edge(0.05) = 0.028), so the cloud stays under the 0.12 where it starts: exactly 0, as before.
    ~10 → ~5 ms.
  - The skylight grid bakes half its layers a frame (even, then odd) and swaps once both are
    in, so the grid shown is always one whole update. Each layer averages the same ~12 updates
    over twice the frames (~0.4 s at 60 fps); skylight under a storm changes over minutes.
    ~10 → ~6 ms.
- **Half the volume's rays a frame** (v1.6, STORM-18). On Chrome's Metal backend the volume march
  was the frame's largest cost at High (switching it off took the Start view from 27–29 to
  16.7 ms a frame), and the frame sat just past the display's 16.7 ms step, so it was shown at
  30 fps. The march already blends each pixel with ~7 frames of history (weight 0.85), so a pixel
  traced every second frame converges to the same picture; checkerboard rendering with a
  neighbourhood clamp is the standard way games halve a costly screen pass. Untraced pixels are
  reprojected with the scene's own depth where the ray hits the town, and from 50 km where it
  doesn't: a turn of the camera reprojects exactly at any distance, and at this layer's
  resolution (~1.5 mrad a pixel) a camera moving 0.3 m a frame shifts a cloud 3 km away by a
  fifth of a pixel. The clamp keeps a moving edge (the funnel, debris, the camera's own motion)
  from smearing. Lowering the layer's resolution instead would cut the same cost but blur every
  frame.
- **Grids rebuilt as the cloud moves** (v1.6, STORM-19). With the checkerboard in, the frame was
  still GPU-bound: Chrome let the CPU run a few frames ahead, then held a frame ~60 ms while the
  GPU caught up, every 6–7 frames (an uneven 8/65 ms rhythm). The grid bakes and splat were the
  next largest cost (~6–8 ms a frame at High), and at real time they rebuilt grids the cloud had
  moved less than a metre across (cells 125–500 m). A grid is a sample of the parcels, so it is
  rebuilt when they could have moved far enough to show: 2 m is under half a cloud-layer pixel at
  the nearest cloud of the chaser view (~1.5 mrad a pixel at 2–5 km, 3–7 m); 40 m/s bounds the
  model's motions (anvil-level wind 28 m/s, mesocyclone ~28 m/s, updraft 22 m/s; combined ~36).
  A rebuild refreshes part of each grid (as before), so a full refresh of the coarse light takes
  ~12 frames at 60 fps instead of 4: lighting under a storm changes over minutes. The tornado's
  own grid is baked every frame, as before (until v2.8).

- **The storm steers the tornado (v2.0).** Tornadoes move with their parent storm; the v1.x sim
  turned the storm to follow a tornado driven by hand. The steering is steady because storm
  motion is set by the deep-layer mean wind. The occlusion drift is a velocity, not the v1.x
  position curve (which moved the tornado 1.8 km in a 60–90 s rope-out, a 20 m/s sideways jump):
  0.75 × the storm's speed, rear-left, gives the observed late left turn (tracks turning 20–90°
  left, slowing, as the tornado moves into the cold air behind the occluding gust front) at any
  storm speed. Rope-out tied to the occlusion: it is how most supercell tornadoes end (the RFD
  wraps round and cuts off the inflow).
- **Ground winds from the structure, on a grid (v2.0).** The RFD's damaging surface winds are why
  NWS surveys separate straight-line damage beside tornado tracks; the radar's RFD region is the
  same air, so it is placed from the same Gaussian. 30 m/s is the middle of measured RFD 3-s gusts
  (25–40 m/s) and gives EF0–EF1 damage, as surveys rate it. A grid because `windAt` is the
  sim's hottest function and the structure's fields (the cold pool needs the smoothed rain) are
  far too costly per query; at 250 m the grid resolves the ~1 km gust-front shift (STORM-10)
  with four cells.
- **The gust fronts bound the ground's air masses (v2.2).** The Phase 12 slice B demo found the
  probe reading "forward-flank outflow" everywhere near the tornado, and the RFD only from
  ~1.5 km away. Two causes:
  - The echo's cold pool, smoothed over 1.2 km, spread the hook's rain all round the
    mesocyclone, the warm inflow sector included.
  - The surge's Gaussian, placed as the radar's RFD, straddled the rear-flank gust front.

  The supercell's conceptual model, and the structure the overlay draws, put the forward-flank
  outflow behind its gust front, the RFD behind its own, and the inflow between them, meeting at
  the tornado. Bounding the air masses by the same gust fronts makes the ground winds match the
  drawn structure. The radar's RFD Gaussian (0.6 km up, the descending air) is unchanged. At
  the ground the outflow spreads behind its gust front, so the surge is placed from the front.
  The cost is two distance tests per node, against the fronts' segments prepared once per
  rebuild, and only at the rebuild: measured 1.75 → 2.2 ms each second of sim time (+0.007 ms a
  step).
- **The hot zone, not a wider damage range (v2.1).** Widening the damage range to reach the RFD
  (~2.5 km behind the tornado) would check every house within ~3 km of it each damage step, most
  of them in 10 m/s inflow; the hot zone checks only where the storm's wind can damage. A circle
  because one distance test per object is what the damage range already costs.
- **Winds aloft as a hodograph, not the cloud's wind (v2.0).** The parcel clouds' winds are tuned
  for the look and are storm-relative only; lofted debris needs ground-relative winds with height.
  The keys are the low-level jet the radar already uses and the anvil-level wind the anvil
  already uses, joined by a typical veering supercell hodograph.

- **A rebuild in parts** (v2.7, STORM-19). A rebuild took one frame in three (one in six on a 120 Hz screen) and all of its 300 or so layers' draws, 3 ms of graphics time a frame on average
  but 6.5 in the frames that had it (Phase 14, slice A), on top of a frame that already filled its 16.7 ms: that one came late. The same draws in the same order give the same grids, so they
  are shared out: each frame goes on until as much is done as the cloud has covered of its way to the next rebuild (2 m then, 8 m since v2.8). A grid's last layers are up to one rebuild older than before when
  they show (one such way more; at 2 m that was 50 ms at 1×), as neighboring layers already were, being rebuilt in halves and quarters. What each layer takes is estimated from its cells; the estimate only has to be good
  enough for an even share.
  Cost: none added; the list of layers takes about 0.05 ms a rebuild.

- **Grids rebuilt less often** (v2.8, STORM-19, STORM-30; the user compared old and new and kept both, 2026-12-24). In the Chaser view the graphics card was the limit, with 94% of frames on time.
  - *What it costs.* The frame of an EF4 storm there, drawn back to back with the storm moving on 1/60 s each (Apple M5, 1920 × 1080, High; the same to ±0.2 ms):

    | | Chaser | Chaser, 4× | 500 m from the tornado |
    |---|---|---|---|
    | v2.7 | 12.8 ms | 19.5 | 12.4 |
    | Clouds after 8 m | 10.2 | – | – |
    | And the tornado after half a cell | 9.4 | 13.1 | 8.8 |
    | (no grids rebuilt at all) | 8.8 | 8.7 | 7.9 |
    | (v2.7 without the cloud's rays) | 8.2 | – | – |

  - *Why 8 m.* It is about one pixel of the cloud layer at 3 km (2.5 mrad a pixel at that size), each pixel is blended over ~7 traced frames, and little cloud moves at 40 m/s. Old and new were drawn from the
    same moment with the same frame times, and compared. New against old, under a dark storm at most 0.01% of the pixels differ by more than 8 of 255 levels: from the Chaser view, 35 km, 7 km up, 0.5–1.5 km from an EF4 and a six-vortex EF5, at 4×, and
    with the camera swinging. In the busiest of these the old code differs from itself as much. At 16 m it is 0.2%, for at most 0.6 ms more. The hardest case is sunlit scud by the wall cloud, 1.3 km away: up to 0.7% (the old code
    from itself 0.02%), since what is drawn is a little further behind the cloud than before. It is a steady lag, not a jerk: from frame to frame that part of the picture changes as evenly as before, at 1× (0.139 ± 0.094 of 255 levels,
    0.147 ± 0.088 before) and at 4× (0.76 ± 0.20, 0.75 ± 0.18). At 4 m the motion is no smoother.
  - *Why the tornado's grid can wait.* Its density only marks where the tornado is (the rays draw it from the live function), and its shadow is smooth. With half a cell between rebuilds a layer is at most a cell behind when it is
    replaced, and reading between cells spreads a cell's content that far. In full sun no pixel is more than 2 of 255 levels off. By the tornado's own wind, because that is what moves in it: an EF4's (54 m/s, cells of about 8 m) is rebuilt every 5 frames, instead of every 2. It frees every tier, not only the lower ones (BL-039).
  - *The skylight* (BL-034) follows from the first change: it is baked 4 times as rarely as before. A full blend of it takes ~5 s, in which the fastest cloud crosses a fifth of one of its 1 km cells.
  - *The time-lapse* moves the cloud farther than 8 m a frame, so it still rebuilds on every frame.
  - *Tried and dropped:* **several layers in one draw** (same picture): with each layer's draw cut to a single pixel, what is left, the most this could save, is ~2 of the 7–9 ms the clouds' grids took in that measurement, and under 1 ms for the tornado's, and the
    parcels' layers can't be combined. **Longer cloud steps** (× 0.75: 1.0 ms) and **a coarser cloud layer** (0.30 for 0.35: 1.6 ms): more likely to show, as bands or blur, and no longer needed. **Far clouds on a painted
    backdrop:** not built; it could only save the rays, under 5 ms, and Chaser is on target without it.
  - Cost: none added.

- **The drift ends with the tornado (v2.12).** Found by the user: ten minutes after the tornado the radar showed a ring of rain 15 km across and the storm's rear was torn open. The drift had no end. That never showed while a run
  stopped 3 s after the tornado; since runs go on until the debris is down (Spec 16 v1.21), the spot the hook, the wall cloud and the clear slot hang on went on at 0.75 of the storm's speed, 7.6 km out after 592 s for the wide EF4.
  An occluded mesocyclone is cut off from its inflow and dies within minutes, inside the storm; it doesn't travel on its own. Eased out rather than cut, since a jump in velocity is what STORM-21 rules out.
  Considered: letting it drift on while the hook fades (the clouds are placed on it too), and a storm that decays right after its tornado (supercells usually outlive theirs, often by an hour).
- **The rays find the cloud's edge (v2.12, STORM-33).** Seen from far above, shaded cloud was full of white dots, before, during and after the tornado. In clear air a ray skips up to 0.8 km from 26 km away, and it took the cloud's color from wherever
  it landed, in one step of optical depth 4: sunlit at the edge, dark inside. The blend over frames, which allows a change of 0.2, let such swings through. Four halvings of the last skip find the edge. Considered: shorter
  skips (dearer all along the ray, for something only its first step in cloud needs) and a wider limit on the blend (it would smear what moves). Not perfect yet: a faint pale grain
  is left on sunlit tops seen from far above (backlog BL-152).

- **A softer, turning storm (v2.13).** The user didn't love the look of the clouds and the rain, asked for a mock-up before any formal change, and went through several rounds of it. A critic compared it with photographs, films and what the radar implies. What came out: the
  wall cloud must turn visibly before the tornado, the rain must lean with the wind, and the wall cloud must join the tower. From behind the storm there was clear air over a third of a Classic storm's wall cloud, because the tower stands ~2 km downshear
  of the tornado, and nothing had been drawn between the two. Now it is 7–11% in every storm type, read from the baked grid. Considered: moving the tower back over the wall cloud (it leans with the shear, as real ones do),
  and larger pieces (they became balls).
- **Speed (v2.13).** The new light and detail are paid for where nobody can see: longer steps behind cloud that already hides most of the light, longer steps through plain rain far from the ground, and texture reads shared between uses.

## Changelog

- v2.13 (2026-12-30, asked for by the user after a mock-up): the clouds and the rain: a wall cloud that turns, with scud, and joins the tower (STORM-34), a storm that keeps turning while it waits (STORM-35), rain that leans with the wind (STORM-36), softer light, a far
  anvil that thins and frays out at its sides (it ended in a bright scalloped rim). Drawing only: no change to the sim's time, winds or damage. The tornado is Spec 06 v1.54, the hook Spec 20 v1.9. **Cost:** high quality, 1920 × 1080, old and new drawn in turns: the waiting storm 11 to 22% faster in four views (up to 36% slower before STORM-35's rebuild pace); with a tornado, both at the same second, 8 to 10% slower
  at 1.5 km and 800 m, about 5% in the Chaser view. Approved.
- v2.12 (2026-12-28, found by the user): after the tornado the storm keeps its shape: the drift ends with it, and the storm's life goes on (STORM-32, STORM-22). Far cloud loses its white dots (STORM-33). Nothing changes while there is a tornado, in the
  physics or its results. **Cost:** none in the physics. In the graphics card's time −0.1 to +0.3 ms a frame (the storm's passes, 6 to 11 ms at 1536 × 1152 on an M5; Start view, Chaser, Reference and from 26 km up, both rules switched in turn in one page): within the noise. Approved.
- v2.11 (2026-12-28, Phase 15): the tornado hands over W_max times its shape at the cloud base (STORM-26), not 99.9% of it: Spec 01 v4.0's updraft is whole from 500 m up. Approved.
- v2.10 (2026-12-28, found by the user): near trees and walls wore pale streaks and outlines while the storm moved (STORM-31). The cloud layer's history took them as moving with the storm, so a tree 10 m
  away was looked for some 20 pixels from where it was, and what it picked up there spread from frame to frame. **Cost:** about 0.3 ms of the graphics card's time a frame at 2048 × 1536 (9.2 → 9.5 for the storm's passes, on an M5). Render only. Approved.
- v2.9 (2026-12-27, Phase 14): decision text on rebuilds in parts brought up to v2.8, whose lag is listed under Simplifications. Text only: no rule, limit or code changed. Approved.
- v2.8 (2026-12-24, Phase 14 slice B2): the storm's grids are rebuilt after 8 m of cloud motion instead of 2 (STORM-19), and the tornado's own grid as its air moves instead of on every frame (STORM-30). The user
  compared old and new. Approved.
- v2.7 (2026-12-24, Phase 14 slice B1): a rebuild of the storm's grids is spread over the frames until the next one (STORM-19). The grids are the same. Approved.
- v2.6 (2026-12-24, Phase 14 slice A): STORM-14 is measured by the frame test (Spec 18 v1.13), which replaces v1.6's `frameBench()`: that one paused
  the sim, when the grids aren't rebuilt. No change to what is drawn. Approved.
- v2.5 (2026-12-21, Phase 13 slice A): small things in the air lose their pale halo. The sim's scene is
  cleared to nothing, not to the fog color, and a pixel an object only partly covers is filled with the
  sky and cloud behind it. The storm view hides only the sim's dust, not the flying leaves (Spec 15
  v1.13). Render only. Approved.
- v2.4 (2026-12-21, Phase 12 slice E, measured): STORM-27 says how "outside the EF0 swath" and
  "EF1-level damage" are read (Decisions). Measured (`tests/validation/storm-winds.test.ts`, the
  EF3 pass 900 m north of the town's middle; EF2 and EF4-typical passes the same way): 783–791
  houses south of the track at DOD 2–5 from the RFD alone (8–20 north of it), its 10 m peak
  31.0–33.2 m/s, one weak house per pass at DOD 5 (shifted off its foundation after losing its
  roof, DI 2 lower bound 103 mph), every other at DOD 4 or less. No model change. Approved.
- v2.3 (2026-12-20, Phase 12 slice D, building it): the updraft aloft runs from the ground to the
  tropopause, and air moves with the updraft along its tilt and with the tornado inside its
  column (Storm winds aloft, STORM-26 reworded, Decisions): as first written, lofted debris fell
  straight back (≤ 1.4 km). Approved.

- **EF1-level damage read from the DOD's wind, not the survey's construction rule (v2.4, slice
  E, measured).** The survey rates a strong house at its DOD's upper bound, so a strong house with
  broken windows (DOD 3, up to 114 mph) rates EF2; in the RFD those windows are mostly broken by
  debris from the tornado (46 houses in the EF3 pass, at 26–33 m/s, 27 with no wind failure at all), which says nothing about the wind or
  the house's build. STORM-27 asks whether the RFD's wind did tornado-strength damage, so it reads
  each DOD's own wind range: within EF1's reach (lower bound ≤ 110 mph) for every house, and by
  its expected wind for all but a tail (a weak house can shift off its foundation near its DOD's
  lower bound). The survey's rule for broken glass is BL-062.
- **The updraft from the ground, and air moving with the columns (v2.3, slice D, measured).**
  As first written, the updraft started at the cloud base (w = 0 there) and the air everywhere
  moved at the environment's wind. Tracers entering the cloud base at an EF2, the typical EF4 and
  the EF4 wedge (falling speeds 5–15 m/s, 24 starting points round the core, 5 min) then peaked
  at a median 0.5–0.8 km and never above 1.4 km: the first kilometre above the base had almost no
  updraft, and the low-level storm-relative inflow (~14 m/s) carried pieces out of the tornado's
  narrow core within seconds. Radar debris signatures reach 2–8 km over violent tornadoes
  (Bodine et al. 2013). Air rises through the cloud base (that is how the cloud forms), so the
  updraft starts at the ground (w = 0 only there and at the tropopause; 10–20 m/s at 1–2 km, as
  observed); and air inside an updraft column moves with it. With both, the lightest pieces
  (5–6 m/s) reach 2–4.6 km, shingles (8.4 m/s) 1–2.6 km, and pieces of 10 m/s and more stay
  near the base: sorted by falling speed, as observed. A cloud-base updraft of ~10 m/s instead
  (sin from 1.5 km below the base) lofted higher (3–6 km) but has no physical anchor; the
  ground-anchored profile is the simpler, mass-consistent one.
- v2.2 (2026-12-18, Phase 12 slice B demo): the gust fronts bound the ground's air masses (Storm
  winds at the ground, STORM-24 reworded, STORM-29). The user found the probe reading only
  "forward-flank outflow" round the tornado, because the echo's smoothed cold pool covered the
  warm sector and the surge straddled the rear-flank gust front. Now the cold air lies only
  behind the fronts, the cold air behind the rear-flank front is the RFD's, and the surge lies
  along its front (Decisions). Approved.

- v2.1 (2026-12-18, Phase 12 slice B, building it): the RFD's direction stated as built (from the
  west-south-west, the radar's); the replacement rule written out; the grid 36 km square (24 km
  missed the map's far corners); the hot zone, so the RFD's winds reach houses and trees beyond
  the tornado's damage range (STORM-28; without it STORM-27 could not happen); the settled debris
  field is not re-lofted (Simplifications); the cold pool rebuilt every 5 s and nodes away from
  the rain and the RFD left at the inflow (the rebuild's cost, measured: 9 → ~2.7 ms a second);
  the hot zone's damage cost bought back (Cost; Specs 03 v2.11, 15 v1.10). Approved.
- v2.0 (2026-12-18, Phase 12): the storm steers the tornado (storm motion from the Direction
  setting, formation under the wall cloud, the late left turn and rope-out on occlusion; STORM-20
  to STORM-23, STORM-12 reworded); storm winds at the ground with the RFD surge (STORM-24,
  STORM-25, STORM-27); storm winds aloft for lofted debris (STORM-26). Approved.

- v1.6 (2026-12-16, Phase 11 demo): the volume march traces half its pixels a frame (STORM-18,
  Decisions); the grids are rebuilt as the cloud moves, not every frame (STORM-19); `frameBench()` measures the frame at fixed views. The user found High choppy
  during the demo and chose to make High cheaper rather than lower it.

- v1.5 (2026-12-11, BL-033): the grid bakes rebuild only where the cloud is (STORM-17,
  Decisions), same picture. The user brought BL-033 forward from Phase 14.

- v1.4 (2026-12-09, BL-036): the low-level mesocyclone at the radar's tilt turns at half the
  rotation aloft (Decisions); STORM-16 states the couplet's scale against Thompson et al. 2017.
  Phase 9 validation found the couplet reading like a strong tornado with no tornado at all.

- v1.3 (2026-12-09, slice E): STORM-14 names the reference size and the frame profile, and the
  measurements are recorded under Decisions (CPU within budget, GPU over it: BL-033). The rain
  grid is computed in the radar's worker after the first frame; the density and skylight bakes
  are cheaper with the same picture.

- v1.2 (2026-12-09, slice B): STORM-02 corrected to what the moved code and real storms do: the
  tail cloud runs from the wall cloud toward the rain core (fed by rain-cooled air from the
  forward flank), so it does reach over the core; the earlier "never inside the core" came from
  the POC's draft and was never true of it. The Mature storm is the life cycle held at its
  tornado stage (the POC's parcel renderer; its `MATURE` growth served only the analytic volume).
  The app opens with the storm on; the cloud base control reaches 2.5 km.

- v1.1 (2026-12-09): slice A measurements: STORM-04, -05 and -10 state the moved model's measured
  behaviour (the cold-pool edge is ~1 km along the forward flank, up to 2 km, not "≤ 1.5 km";
  HP's clear slot is hidden in its wrapping rain). No model change.
- v1.0 (2026-12-09): written from the POC (`poc/phase-10-storm`, commit 9b5a1b9) and its draft
  reference spec; approved.
