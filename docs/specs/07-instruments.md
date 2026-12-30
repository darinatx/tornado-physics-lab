# Spec 07 — Instruments & UI

Status: Approved (v1.39) — Phases 1–4, 9, 10, 12, 13, 15, 16

## Purpose

Let the user control the tornado and inspect the physics: parameter controls, live readouts,
probes, graphs, the damage-swath map and the "explain" panel. Instruments read sim state; they
never change physics, except through the documented parameter controls.

## Model

Phase 1 scope:
- **Spawning:** the app opens with the tornado not yet spawned: the sim holds at time 0 (the
  lifecycle's zero strength, so no funnel and no wind) and the town waits in calm air. A
  **🌪 Spawn tornado** button at the top of the panel starts it at the chosen sim speed (the
  hint line says to press it). Restart and choosing a preset return to waiting. Repeat-on-
  dissipation keeps going without a new press.
- **Presets:** one-click tornadoes from EF0 to EF5, each a realistic archetype (rope, cone,
  wedge) with matching size, forward speed, updraft, cloud base and lifetime, calibrated as
  the app runs them (*v1.24*: with the storm and its suction vortices). *(v1.25)* Two EF4s: a
  typical one, of the usual size, and the violent wedge, at the widest end (decision 6). Choosing one
  restarts the run. Editing any slider afterwards switches the label to "Custom".
- **Parameter panel, in plain language:**
  - *Basic* (open): strength, size, forward speed, heading, cloud base height.
  - *Display*: wind arrows, funnel, dust, ground roughness (Spec 17), peak wind (Spec 19,
    off by default, with its legend), probe height.
  - *Run*: sim speed, camera follow, repeat (off by default), restart, **Stop & Report**,
    **Preview report** and **Open saved report** (a report saved as JSON) (Spec 16). After Stop & Report, or when the lifecycle ends the run, the
    sim-speed control is disabled and an **Open report** button stays in the panel until
    Restart.
  - Damage colors are off by default.
  - *Advanced physics* (collapsed): every other Spec 01 parameter. There is no terrain
    setting: the ground roughness comes from the town (Spec 17).

  Every control has a hover tooltip explaining what it does in everyday terms.
- **Inspect probe:** hovering over the ground shows a tooltip with the conditions at that spot,
  at the probe height (default 10 m):
  - wind speed (mph and m/s), EF rating and direction it blows from;
  - its parts: around the tornado, inward/outward, up/down;
  - air pressure (mb) and its drop below the background (see Decisions 2);
  - wind pressure on a surface, q = ½ρV² (Pa and lb/ft²), which Spec 03 will use for damage;
  - the ground (Spec 17): terrain class, roughness length z₀ upwind-weighted and at the spot,
    and the power-law exponent β the wind feels there;
  - distance from the center, and whether the spot is inside the core and left or right of
    the path.

  Hovering over a house switches the tooltip to a short **building summary**: current DOD
  with its description, the survey estimate (EF with the assigned speed, the DOD's range and
  the reason), construction class, peak and current wind at the roof, and its distance from
  the tornado's core edge (the radius of maximum wind, R_max): now, and the closest it came
  (Spec 03), or "inside the core". Once the tornado has dissipated there is no core, so the
  live distance gives way to "dissipated" and only the closest approach stays.

  Clicking pins a probe (up to 4). Pinned probes stay fixed on the ground and show live
  readings plus a history graph covering the whole run, from the start to dissipation (the
  time axis is the tornado's lifetime; lines grow left to right from when the pin was placed),
  so you can watch a tornado pass over a spot. The
  graph overlays wind speed (solid line in the pin's color, mph scale on the left) and the
  air pressure (thinner dashed line with a light fill hanging from the background pressure at
  the top, mb scale on the right, falling like a barometer), with labelled scales and a legend. A pinned
  house is the full **building inspector**: the summary, then the graph, then each part type
  that failed, in order of first failure: how many of how many (e.g. "Roof covering: 6 of 16
  sections"), with the first failure's wind speed, load and capacity, so every failure is
  explainable. Roof bays that came down because a bearing wall under them fell show that
  instead of a load ("3 fell with a bearing wall"): no wind load broke them. A house in the
  structural detail zone (Spec 09) also lists its connection failures there, by connection
  type (e.g. "Rafter to wall: 12 of 30 connections", loads in kN), in the same order, after
  whatever its components lost before it entered; its peak wind keeps updating.
  Pins can be removed individually or all at once.
- **Layout:** panels never cover each other at any window size. The EF readout and the pinned
  probes share the left column (the pins below the readout, scrolling in the space left); the
  camera-key hint and the status line share the bottom-center column (the status above
  the hint).
- **Slow-motion status:** whenever
  the sim runs slower than its speed setting, whatever the cause (heavy-debris
  physics holding it back, Spec 04, or frames too slow to keep up, SIM-02), the
  status line shows it and gives the measured sim rate: "slow motion ·
  0.42× real time", sim seconds advanced per real second over the last second of frames (two
  significant figures). It counts as slow once at least 0.5 s has been measured and the rate is
  below 95% of the speed setting. Frames longer than 1 s (a tab coming back from hidden) are
  left out, and a restart clears the measurement.
- **After the tornado** *(v1.34)*: while the run waits for its debris to come down (Spec 16 v1.21), the status line says how many pieces are still
  on the move and that Stop & Report ends the run now, and the readout gives the seconds since the tornado died in place of its clock.
- **EF readout:** the current EF rating and the peak ground-relative speed (mph and m/s),
  computed with `efRating` from Spec 01, plus the vortex structure (one-cell, transitioning,
  two-cell) and swirl ratio, plus a neighborhood tally: buildings damaged (DOD ≥ 1) and destroyed
  (*v1.31*: by Spec 22's rule, each on its own damage table; houses from DOD 7), and debris stats: pieces airborne and on the ground, pieces lofted into the storm
  and those still aloft (Spec 04 v3.0), the fastest piece's speed and the highest piece's height,
  pieces aloft included (v1.26), and the paper and insulation in the air (v1.27).
- **Wind visualization:** a grid of arrows over the ground plane at a chosen height (default
  10 m), colored by speed band (one color per EF level, gray below EF0).

Later phases add the probe tool, radial-profile graph, failure-count graph, damage-swath map
and explain panel.

### Storm panels (v1.19, Phase 9)

The parent supercell (Spec 11) and its radar (Spec 20) add these. The controls panel is titled
"Storm controls"; the tornado's own controls follow under a "Tornado" heading, and its preset is
"Tornado strength" (its EF rating).

- **Storm section** (top of the controls): Off / Mature storm / Full life cycle; Speed; the stage
  as a headline with the storm time and what comes next; in Full life cycle a timeline with
  Anvil, Tornado and Decay marks, restart (minute 0, paused), one Play/Pause and Jump to tornado;
  the storm type as LP / Classic / HP cards with a line each. Choosing a type rebuilds its clouds
  and sets its cloud base (Spec 11 presets); a new tornado preset keeps the storm's cloud base
  while the storm is on.
- **Speeds:** outside the life cycle one Speed, the sim's (the Run panel's Sim speed control is
  hidden, its setting shown here). In Full life cycle two, the active one highlighted: the storm
  speed (its build-up and decay as a time-lapse, storm minutes per second) and the tornado speed
  (the sim's clock while the tornado is on the ground, Spec 08). One Play/Pause drives both:
  paused, the sim's speed is 0; playing, the tornado speed (INST-18). Spawn and Restart tornado
  are hidden in Full life cycle: the storm spawns its tornado when its clock reaches the
  tornado stage, restarting it if one ran. The sim's tornado runs only during that stage: a seek
  that lands outside it (switching to the life cycle, Restart, the timeline, Jump to tornado)
  puts a tornado on the ground back to waiting; one whose run has ended stays, with the town's
  damage, for the decay (INST-20).
- **Radar** (bottom left): the scope (Spec 20), click to enlarge, with its product (Reflectivity,
  Velocity, SR velocity, CC) and the Structure overlay switch (STORM-15).
- **Views** (above the radar): Start view (town), the view the sim opens with (REND-17); Chaser
  (wall cloud); Reference (12 km SE); 35 km at the eight compass bearings; 60 km E and SE; an
  aerial view; from above. All but Start view are relative to the storm, which moves (INST-19).
- *(v1.22, Phase 12)* **The storm steers the tornado** (Spec 11 v2.0, scope chosen by the user
  2026-12-18): Direction sets the storm's motion (and so the tornado's), and the Turn rate
  control is removed from the main sim; the curve of the track comes from the storm. The stage
  headline names the tornado's stage from the storm (formation, mature, occlusion and rope-out).
- *(v1.22)* **Probe:** where suction vortices are on, the probe shows their number and orbit
  period; at any point it shows the storm's own wind (inflow, outflow or RFD) beside the
  tornado's share of the wind there.
- **Hide instruments (H):** one toggle, at the top beside the controls (in the corner once
  hidden), that hides every panel: the controls, the readout and pins, the hint and status, the
  radar.

## Interface

```ts
// src/ui/controls.ts: pure control definitions derived from config
function buildControlDefs(): ControlDef[];

// src/ui/params.ts: lil-gui panel; changes go through sim.setParams
function createPanel(sim: Sim, onChange: (state: PanelState) => void, actions?, options?: { title?: string; keepCloudBase?: () => boolean }): Panel;
// Panel: spawn(), restart(), speed (get/set), showTornadoButtons(on), showSpeedControl(on),
// setParam("cloudBase", m), mountTop(...els), domElement

// src/ui/stormPanel.ts (v1.19)
function mountStormPanel(storm: StormControl, panel: Panel, view: Pick<SimRenderer, "setView">): void;
function lifeCycleSimSpeed(lifeOn: boolean, playing: boolean, tornadoSpeed: number): number | null; // pure
function stormViewAt(bearingDeg: number, distKm: number, hKm: number, targetHKm: number): StormPose;   // pure, storm frame km

// src/core/wind/probe.ts
function probeAt(p: Vec3, s: TornadoState, terrain: Terrain): ProbeReading;   // pure; Terrain: Spec 17

// src/config/presets.ts
const PRESETS: Preset[];   // { id, name, ef, description, params: Partial<TornadoParams> }

// src/ui/history.ts
class History { constructor(capacity: number, interval: number); push(t: number, v: number, v2?: number): void; }

// src/ui/readout.ts
function computeReadout(snap: SimSnapshot): Readout;   // pure
function mountReadout(host: HTMLElement): { update(r: Readout): void };
```

## Parameters

| Name | Unit | Default | Note |
|---|---|---|---|
| arrowGridSpacing | m | 40 | wind-visualization density |
| arrowHeight | m | 10 | sampling height |
| probeHeight | m | 10 | range 2–200 |
| maxPins | – | 4 | |
| history span / interval | s | run lifetime (up to 3,600) / 0.25 | pinned-probe history (wind speed and air pressure) |
| sim-rate window / max frame / min measured | s | 1 / 1 / 0.5 | measured sim rate in the slow-motion status; slow below 95% of the speed setting |
| background pressure | Pa | 101,325 | standard sea-level pressure; shown in mb (1 mb = 100 Pa) |

## Acceptance criteria

- **INST-01**: Every parameter in Spec 01's table that has a range has a control with that
  range and default, and changing it changes the next `windAt` result.
- **INST-02**: The EF readout matches `efRating(peak speed)` for the current state, and
  shows speed in both mph and m/s.
- **INST-12**: For a detailed house, the report lists every connection failure from the detail
  engine, grouped by connection type with correct counts and totals, and its peak wind is at
  least the wind at each of those failures.
- **INST-11**: The readout and probe flag any wind above 135 m/s (≈302 mph, the strongest ever
  measured) as hypothetical, and only then.
- **INST-10** *(v1.26)*: Debris stats match the debris pool: airborne and resting counts, maximum
  speed and maximum height over live pieces, the aloft pool's pieces included in the height and
  counted as still aloft; *(v1.27)* paper and insulation (Spec 04 v3.2) in the air counted apart
  (not as aloft), their height included.
- **INST-08**: The building report matches the building: DOD and description, EF estimate and
  range from Spec 03, peak wind, and failure groups in order of first failure, with correct
  counts, the first wind-caused failure's load > capacity, and the count of roof bays that fell
  with a bearing wall.
- **INST-09** *(v1.31)*: The neighborhood tally equals the count of buildings at DOD ≥ 1 and of those destroyed on their own
  damage tables (Spec 22, BLDG-30; a house from DOD 7), at every step, and the storm report made at that moment gives the
  same two numbers.
- **INST-03**: The readout's vortex structure label matches the Spec 01 blend: one-cell when
  b < 0.1, two-cell when b > 0.9, transitioning otherwise, and it shows the swirl ratio.
- **INST-04**: `probeAt` agrees with `windAt` (speed and components), `pressureDeficit` and
  q = ½ρV² at the same point, and reports the correct side of the path and core membership.
- **INST-05**: Every preset, run to its mature phase, produces the EF rating it's labeled with.
  *(v1.24)* Run as the app runs it (the storm's winds and suction vortices on), the readout's
  median over the mature phase (its first 120 s, about two orbits of the vortices' lives) is in
  its labeled band and its peak doesn't pass the band's top,
  for seeds 1–3 where the vortices set the peak (the EF4 and EF5 presets; their lives vary with
  the seed).
- **INST-06**: Every preset only sets known parameters, with values inside their control ranges.
- **INST-07**: Probe history records at most one sample per interval, keeps at most
  `capacity` samples (oldest dropped), and clears when time goes backwards (restart); a second
  value (pressure drop) is kept in step with the first.
- **INST-13**: The building summary shows the distance from the core edge now
  (distance to the axis − R_max) and the closest approach from Spec 03, both in m, or "inside
  the core" when ≤ 0; after dissipation it shows "dissipated" in place of the live distance
  and keeps the closest; it has no failure list, and the pinned inspector has the summary, then
  the graph, then the failure list.
- **INST-14**: The panel starts with damage colors, repeat-on-dissipation and follow off.
- **INST-15**: Air pressure is shown in millibars as the background pressure (1013.25 mb)
  minus the pressure drop: `airPressureMb(Δp) = (101,325 Pa − Δp) / 100`.
- **INST-16**: The sim rate is sim time advanced ÷ real time over the last 1 s of frames,
  ignoring frames longer than 1 s and clearing when sim time goes backwards; the sim counts as
  slow once ≥ 0.5 s is measured and the rate is below 95% of the speed setting (never when
  paused); the slow-motion status shows whenever it's slow, as
  "N× real time" to two significant figures.
- **INST-17**: The tornado waits to be spawned: at start, and after Restart or a new preset,
  the sim doesn't advance (time stays 0, no wind); Spawn starts it at the chosen speed, and a
  speed chosen while waiting applies on spawn.

- **INST-18**: In Full life cycle one Play/Pause drives the storm and the sim: paused, the sim's
  speed is 0; playing, the tornado speed; outside the life cycle the panel's own speed stands.
- **INST-19**: A storm view at bearing θ and distance d stands d km from the storm's middle
  (3 km E, 1.5 km N of the mesocyclone) at compass bearing θ, at its height, looking at the
  middle at the target height.
- **INST-20**: In Full life cycle the sim's tornado is on the ground only during the storm's
  tornado stage: after a seek that lands outside it, a tornado on the ground (spawned, its run not
  over) is back to waiting; one whose run has ended stays, with the town's damage.

- **INST-21** *(v1.22)*: In the main sim, Direction sets the storm's motion, the Turn rate control is
  absent, and the tornado's track is the storm's (Spec 11, STORM-20 and STORM-21); the lab keeps
  its own straight-track controls.
- **INST-22** *(v1.22)*: The probe shows the suction vortices' number and orbit period when they
  are on (none otherwise), and the storm's wind at the point with its kind (inflow, forward-flank
  outflow, rear-flank downdraft (RFD), spelled out), matching Spec 11's surface field (±0.1 m/s). *(v1.33)* Its swirl and radial flow are the
  tornado's own there: the slow inflow outside the core with the weight the storm's wind leaves it (Spec 01 WIND-39).
- **INST-23** *(v1.28)*: Hovering or pinning a typed building (Spec 22), on its walls or roof too,
  shows its kind, damage indicator, DOD and survey estimate from that indicator's own table, and what
  failed in order: each kind of part, how many of how many, the wind at the first, and whether wind,
  debris or a falling support did it. The tally counts all buildings
  (INST-09). The **Town** control switches between the mixed town and houses only (CITY-08), and *(v1.38)* the five types of generated towns (Spec 24, TOWN-16): **New town** makes another of the type, the **Town number** brings one back, and under them stand the town's name, how many live there, and what isn't built or can't be damaged yet. *(v1.39)* **Map and tornado path** opens the map of a generated town beside the picture (Spec 24, *Slice F: the map*).
- **INST-24** *(v1.29)*: Every preset, on the storm's track, starts outside the town (its 2.6 km square)
  at every Direction setting; at the default Direction the EF0–EF2 presets are at full strength before
  their centre enters it. *(v1.37)* A Direction, speed or time that is changed while the tornado waits to be spawned sets its start anew, so that the
  path's middle still lies in the town's middle, however long it is; once it runs, it goes on from where it is. *(v1.38)* Small generated towns and rural maps have their own rule (Spec 24, TOWN-12). *(v1.39)* So do medium cities; and a path moved on the map lies where it was put, whatever is changed after that, until another town is chosen or it is reset (TOWN-27). No path is longer than 20 km: the sliders are cut back to it when let go of, and the time at full strength goes up to 2,500 s, which is 20 km at the slowest preset's speed.
- **INST-25** *(v1.30)*: Clicking a pole or a vehicle (Spec 23) shows its card: what it is; a pole's damage on DI 24 and
  what broke it (wind, a falling neighbor, a tree, debris); whether a vehicle stands, slid, tipped or
  flew, how far it went, and what set it off, with the wind there.

## Simplifications / out of scope

- Small screens and touch (layout modes, bottom sheet and drawer, tap to inspect, gestures)
  are [Spec 21](21-mobile.md) (Phase 10); this spec's layout is its Wide mode.

## Decisions

1. **Controls:** lil-gui for Phase 1 (fast and dependable). A custom panel is revisited in the
   Phase 5 polish pass.
2. **Distance to the core edge (R_max); actual air pressure on the graph (v1.10):** R_max is
   the standard, well-defined edge of a tornado's core (peak winds); a damaging-wind edge moves
   with gusts and height. The graph shows air pressure, not wind pressure on a surface (½ρV²,
   which would only repeat the wind line): pressure falls toward the axis, so the two lines
   show the core's structure (wind peaks at the edge, pressure bottoms out at the center). The
   sim models only the drop below the surroundings (Spec 01), so actual pressure assumes the
   standard sea-level 1013.25 mb (the town is flat at sea level; real storm environments run
   a few mb either side, which shifts the line but not its shape). Millibars at the user's
   request (the unit used in US storm reports; equal to hPa). Lines, not bars: both are
   continuous samples at 4 Hz.

3. **Measured sim rate, not the speed setting (v1.11):** the slow-motion line reports what the
   sim actually achieved (sim s per real s), since the point is how far it has fallen behind
   real time; a 1 s window steadies it without hiding changes. It's relative to real time, so a
   2× speed setting that only reaches 0.8× shows 0.8×.

4. **The storm panel drives the sim through the panel's own controls (v1.19):** the POC found
   the controls panel's rows by their on-screen text and clicked or edited them, which broke on
   any rename (and marked the tornado preset Custom whenever the storm set the cloud base). The
   panel now exposes spawn, restart, speed and the cloud base, and the storm panel uses those.
   A new tornado preset keeps the storm's cloud base: the base belongs to the storm (Spec 11),
   and a preset's own value would put a 400 m base under a 1.2 km storm.
5. **Presets calibrated with suction vortices (v1.24):** found by the user (barely any EF4
   damage in a town pass). With the vortices (Spec 01 v3.x), the parent is held so that parent
   plus a vortex at full strength is the preset's peak (WIND-21), so a tornado reaches its peak
   only where and when a strong vortex passes: the EF4 preset's readout, 181 mph throughout its
   mature phase without vortices, had a median of 149 mph (EF3) with them and peaked at 175, EF4
   for 11% of the phase; 12 of 2,699 damaged houses felt EF4 winds. INST-05 ran without
   vortices, so it didn't see this. The criterion is now the median (what the tornado does most
   of the time) in the labeled band and the peak (what it's rated by) not past it. Only the EF4
   preset failed it: V_peak 52 → 59 m/s gives a median of 169–177 mph and a peak of 192–199 (seeds
   1–5), EF4 for 56–75% of the phase. The stronger swirl gives it 5 vortices instead of 4 (Spec
   01's N from the swirl ratio, unchanged). The other presets already met it (EF3 145/149, EF5
   223/259 mph median/peak).
6. **A typical-size EF4 beside the wedge (v1.25, the user's request):** the wedge surveys about
   2.2 km wide (Spec 16's maximum width, seed 1), the widest end of real EF4s (Tuscaloosa–
   Birmingham 2011 reached 2.4 km). Width isn't part of a rating, and most violent tornadoes
   are far narrower: Brooks (2004, Table 2, US 1950–2001) gives F4 widths a mean of 461 m
   (Weibull shape 1.0, so a median near 320 m), from mean widths until 1994 and maximum widths
   after; Edwards et al. (2021) find EF-era widths 40–68% larger by rating, so a typical EF4's
   surveyed maximum width is ~650–800 m. "EF4 · Typical": R_max 130 m, an EF0 path of 690 m on
   open ground (Spec 01 WIND-24; surveys read ~20% wider); V_peak 54 m/s, a readout of 181 mph
   median and 185 peak over the mature phase (seeds 1–3, INST-05), the middle of the EF4 band.
   Its swirl makes it barely multi-vortex (m 0.08, N = 2; Spec 01 WIND-28), as the model gives
   for its size. Forward speed 14 m/s, updraft 32 m/s, cloud base 450 m (the storm's when on),
   50 s to form, 200 s mature, 80 s to rope out. The wedge stays the default.
7. **Weak presets last long enough to cross the town (v1.29, the user's request, 2026-12-22):** every
   path is centred on the town (Spec 11), so a short life put the EF0–EF2 starts inside it, and they
   could miss the mobile home park and everything else south of the start. Only their full-strength time
   changed: EF0 60 → 420 s, EF1 90 → 310 s, EF2 120 → 240 s: the least (rounded up to 10 s) that starts
   them outside the 2.6 km square at every Direction and, at the default one, brings them to the town's
   edge at full strength. Moving the start instead would have had an EF0 die on the outskirts. The cost
   to realism: an EF0 now lives 8 minutes over 3.8 km, longer than most; its winds, width and speed are
   unchanged, so what it does to a building is too. EF3 and up already started outside.

8. **"Destroyed" as the storm report counts it (v1.31, BL-094):** the tally had house DOD 7 and up, the report 8 and up, and
   both went by the wind, so nearly every wrecked mobile home was missed. The rule and its published grounds are Spec 22's (decision 23). The step's
   snapshot carries the count, since a histogram of house-equal DODs can't tell a wrecked mobile home from a house that lost
   its roof.

9. **The presets keep their rated wind (v1.33):** with Spec 01 v4.0 a small core's inflow is weaker at 10 m, and at the old settings every preset read 1.5–4% lower; the wide EF4's
   median fell under 166 mph in two of four runs. V_peak goes up by the least whole m/s that brings each preset's median back within 1.6% of what it was: EF0 20 → 21, EF1 26 → 27, EF2 34 → 35,
   EF3 42 → 43, EF4 typical 54 → 56, wide EF4 59 → 60, EF5 78 → 79 m/s. The hypothetical one stays at the setting's maximum (128).

   | Preset | Median before | After |
   |---|---|---|
   | EF0, EF1, EF2 | 74.8, 96.3, 123.6 mph | 74.5, 95.8, 123.3 |
   | EF3 | 144.8 | 144.0 |
   | EF4 typical | 180.9 | 178.1 |
   | EF4 wide (seeds 1–4) | 167.3, 176.8, 178.7, 169.2 | 166.2, 174.1, 176.1, 167.5 |
   | EF5 (seeds 1–4) | 223.0, 230.5, 232.9, 225.1 | 221.9, 228.6, 230.8, 226.3 |

## Changelog

- v1.39 (2026-12-30, Phase 16 slice F): the button to the town's map (INST-23); a path put somewhere on it stays there, and none is longer than 20 km (INST-24; Spec 24, TOWN-27). Approved.
- v1.38 (2026-12-30, Phase 16 slice D): the town picker in place of the five previews (INST-23). Over a small generated town a path starts in the fields outside it (INST-24; Spec 24, TOWN-12). Approved.
- v1.37 (2026-12-29, Phase 16 slice C): five generated towns in the Town list in place of the two previews, and the look-only city under Display is gone (INST-09); a path changed before the spawn starts anew (INST-24). Approved.
- v1.36 (2026-12-28, Phase 16 slice B): the winding street's place in the Town list goes to four square miles of homes by age (INST-23). Approved.
- v1.35 (2026-12-28, Phase 16 slice A): two preview towns in the Town list and the look-only city under Display (INST-23). Approved.
- v1.34 (2026-12-28, the user's request): what the status line and the readout say while a run waits for its debris (Spec 16 v1.21, REP-28). Approved.
- v1.33 (2026-12-28, Phase 15): the presets' V_peak for Spec 01 v4.0 (INST-05, decision 9); "Inflow layer depth" is a share of the core radius; the probe's radial flow with a storm (INST-22). Approved.
- v1.32 (2026-12-28, the user's decision): the storm has no detailed houses (Spec 09 v0.32), so the panel has no detail spot and the status line doesn't count them. Approved.
- v1.31 (2026-12-23): "destroyed" in the tally is Spec 22's one rule, by building (INST-09, INST-23, decision 8; BL-094). Approved.
- v1.30 (2026-12-22, Phase 13 slice D): cards for power poles and vehicles (INST-25). Approved.
- v1.29 (2026-12-22, Phase 13): the EF0–EF2 presets stay at full strength longer, so every preset
  starts outside the town (INST-24, decision 7; the user's request). Approved.
- v1.28 (2026-12-21, Phase 13 slice A): the inspector and tally cover typed buildings; the Town
  control (INST-23). Approved.
- v1.27 (2026-12-20, Phase 12, slice D2): the readout counts the paper and insulation in the air
  (INST-10). Approved.

- v1.26 (2026-12-20, Phase 12, slice D): the readout's debris line counts the pieces still aloft
  and its "highest" includes them (INST-10). With lofting on, it read "highest 1,198 m" under a
  1,200 m cloud base while debris aloft was at 3 km. Cost: the aloft pool's highest is taken in
  the loop that steps it. Approved.

- v1.25 (2026-12-20, Phase 12): a second EF4 preset, "EF4 · Typical", of the usual size
  (decision 6). Approved.

- v1.24 (2026-12-19, Phase 12): INST-05 runs the presets as the app does (storm and suction
  vortices on), median and peak in band; the EF4 preset's V_peak 52 → 59 m/s (decision 5).
  Approved.

- v1.23 (2026-12-19, Phase 12): a Peak wind display toggle with its legend (Spec 19 v1.3,
  TERR-27), at the user's request, to see suction-vortex loops. Approved.

- v1.22 (2026-12-18, Phase 12): Direction sets the storm's motion and Turn rate is removed (the user's choice); the probe shows suction vortices and the storm's wind (INST-21, INST-22). Approved.

- v1.21 (2026-12-09): the mobile layout and touch interaction moved to Spec 21 (Phase 10);
  this spec's layout is Spec 21's Wide mode.
- v1.20 (Phase 9 gate prep): INST-20. Found walking the demo: a tornado spawned in Mature storm
  kept running after switching to Full life cycle (its funnel hidden, its damage and radar
  couplet not), until the life cycle's own spawned at minute 58.
  In the life cycle the waiting hint says the tornado forms at the storm's tornado stage (the
  Spawn button it named is hidden there).
- v1.19 (Phase 9 slice D): the storm panels (Storm section, two speeds, radar, Views, Hide
  instruments), moved from the storm POC into `src/ui/stormPanel.ts`; the controls panel gets
  the hooks they use (spawn, restart, speed, cloud base, mount at the top) in place of the POC's
  lookups of its rows by their text; "Preset" is "Tornado strength". INST-18, INST-19.

- v1.18 (Phase 8 slice C): Open saved report in the Run panel.
- v1.17 (Phase 8): Stop & Report, Preview report and Open report in the Run panel (Spec 16).
- v1.16 (Phase 7): the terrain dropdown is gone (the town sets the roughness); the probe shows
  the ground's class, z₀ and β; a Ground roughness display toggle (Spec 17, TERR-10, TERR-14).
- v1.15: at the user's request, the tornado waits to be spawned (Spawn tornado button;
  Restart and presets wait again) (INST-17).
- v1.14: follow starts off (INST-14), at the user's request (Spec 06 v1.13).
- v1.13: after dissipation the building summary stops showing a live distance to the core
  edge (it kept climbing as the dissipated state drifted on with the storm) and shows
  "dissipated · closest N m" (INST-13).
- v1.12: the slow-motion line shows whenever the measured rate falls behind the speed setting,
  not only when detail houses lag: it was hidden without a detail spot, and frames over 0.25 s
  (where the sim drops time) were left out of the rate, hiding that slowdown too (INST-16).
- v1.11: at the user's request: the slow-motion status shows the measured sim rate (INST-16).

- v1.10: at the user's request: the hover summary drops the failure list (it stays in the
  pinned inspector) and gains distance from the core edge, now and closest (INST-13); the pin
  graph overlays pressure drop on wind speed, above the failure list; damage colors and repeat
  start off (INST-14); panels stack in columns so pins can't cover the readout and the key
  hint can't run into the detail status. The pin graph spans the whole run, start to
  dissipation, not the last 60 s. Air pressure is shown in mb from a standard background
  (INST-15).

- v1.9: roof bays that fell with a bearing wall are shown as such, not as "1 Pa > 0 Pa"
  (INST-08 updated).
- v1.8: the inspector shows a detailed house's connection failures and keeps its peak wind
  current (INST-12); before, both froze when the house entered the detail zone.
- v1.7: inspector groups component failures by part type (INST-08 updated).
- v1.6: hypothetical-wind flag and a ~400 mph what-if preset (INST-11).
- v1.5: debris stats in the readout (INST-10).
- v1.4: building inspector and neighborhood tally (INST-08, INST-09).
- v1.3: presets, plain-language panel with tooltips, inspect probe with pinning and history
  (INST-04 to INST-07).
- v1.2: vortex structure and swirl ratio in the readout (INST-03).
- v1.1: INST-01 scoped to ranged parameters (β, ε are fixed constants); arrow spacing 40 m;
  extra run controls listed.
- v1.0: Phase 1 criteria approved; lil-gui chosen.
- v0.1: Phase 1 criteria drafted.
