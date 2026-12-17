# Spec 11 — Storm Structure

Status: Approved (v1.6) — Phase 9. Requested by the user 2026-12-09. Technical choices are made
below (CLAUDE.md rule 1).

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
  frame moves with the storm. It is turned once, when the tornado spawns, so the storm's motion
  follows the tornado's initial heading, and then held (a tornado's track can curve while its
  parent storm keeps going).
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
- **STORM-12** The storm's orientation is taken when the tornado spawns and held after.
- **STORM-13** The storm draws through a render hook in the sim's renderer (no setter hack); with
  the storm Off, the sim's render is unchanged.
- **STORM-14** Frame budget: the storm layer's cost is measured at the Start view and the chaser
  view, mature stage, and recorded; budget 6 ms CPU and 8 ms GPU per frame at the reference size
  (a 1920 × 1080 drawing buffer, `STORM_FRAME` in `src/config/render.ts`). The frame profile
  (`stormParams.profile`) times each stage on the CPU and the GPU and checks the budget.
  Measured (slice E, below): CPU within budget; GPU over it (backlog BL-033).
  *(v1.6)* `frameBench()` (console, dev build) measures it repeatably: the sim paused mid-pass,
  each of those views in turn, the GPU total by draining the queue, and the volume march's share
  by switching it off; the camera and speed are put back after.
- **STORM-18** *(v1.6)* The volume march traces half the cloud layer's pixels each frame, in a
  checkerboard that alternates every frame, so each pixel is traced every second frame and both
  halves together cover every pixel once. A resolve pass rebuilds the whole layer: a traced pixel
  as the march left it (blended with its history as before); an untraced one from last frame's
  layer, reprojected, and held within the range of its traced neighbours (or their mean, with no
  history). Off (`stormParams.checker = false`) is the full march, for comparison.
- **STORM-19** *(v1.6)* The storm's grids (the parcel splat and the density, sunlight and skylight
  bakes) are rebuilt when the fastest cloud in the model (40 m/s) could have moved 2 m since the
  last rebuild, rather than on every frame, and never less often than every 8 frames while the
  storm moves, nor more often than the quality tier allows. In the mature storm at real time that
  is every 3rd frame at 60 fps; the life cycle's time-lapse moves the cloud farther than that each
  frame, so it rebuilds every frame as before. Off (`stormParams.bakePacing = false`): every frame.
- **STORM-17** *(v1.5, BL-033)* The storm's grid bakes rebuild only where the cloud is: in
  each layer, a rectangle covering every parcel splat and all the rain there, merged with the
  last one rebuilt (density); the same, widened by the margins every read of the light grids
  needs (sunlight, skylight), with the sunlight grid's lowest layers (under 300 m, the ground's
  cloud shadows and the town) and the tornado's column always whole. The rectangles cover every
  cell a splat writes or rain reaches (tested against the splat's own formula), and the frame is
  the same as with whole-grid bakes (within two runs of the same code).
- **STORM-15** A Structure overlay on the radar draws the structure, low cloud features and the
  clear slot together (the tool for checking placement).
- **STORM-16** The couplet's scale on the radar (0.5°, 50 km, Vrot = half the peak outbound minus
  peak inbound within 1 km of the tornado) follows WSR-88D observations (Thompson et al. 2017):
  with no tornado under 20 m/s, the range of non-tornadic circulations; growing with the tornado
  presets in EF order; an EF4 over 30 m/s, where almost all EF3+ tornadoes are.

## Simplifications

- Kinematic: no cloud microphysics or dynamics; the structure is prescribed, not simulated.
- One storm; no mergers, no cyclic mesocyclones.
- No lightning.
- The rain field is two-dimensional (low level); the precipitation aloft follows it.
- The storm doesn't steer the tornado yet, and RFD winds don't reach the ground's damage model;
  both are Phase 12.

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
  own grid is baked every frame, as before.

## Changelog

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
