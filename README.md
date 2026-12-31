# Tornado Physics Lab

**[Try it in your browser →](https://darinatx.github.io/tornado-physics-lab/)** (desktop browser
recommended; it runs on your own computer, so a faster one gives a smoother storm)

A physics-based tornado simulator that runs in the browser. A tornado moves through a
small city, from mobile homes to a 38-story tower, and everything that happens to it comes from
wind-engineering physics: wind loads on each wall and roof, parts failing when the load passes
their capacity, the broken parts flying as debris, and that debris hitting the next building.

The goal is **scientifically grounded and explainable**, not full fluid dynamics. Every broken
window, lifted roof and flying 2×4 can be traced back to a physical quantity you can inspect
(wind speed, pressure, load, capacity), an equation in a spec, and a test that checks it.

## What it simulates

**The tornado.** A parametric 3D wind field covering EF0 to EF5:
- **Rotation:** a modified Rankine vortex, with swirl speeds peaking near the ground where
  the inflow turns upward.
- **Air flow:** the air rushing in along the ground is the air that rises in the core, at every
  height. The inflow layer is about a fifth of the core's radius deep, as radar measures it.
  Depending on the swirl ratio the core has one cell, rising all through, or two: a ring of
  rising air round an eye where air sinks and spreads outward along the ground.
- **Motion:** forward motion that makes one side of the path stronger than the other.
- **Pressure:** a pressure drop at the center from cyclostrophic balance.
- **Lifecycle:** the tornado forms, matures and dissipates. Wind speeds are 3-second gusts,
  the averaging time the EF scale is calibrated to.
- **Suction vortices:** strong, wide tornadoes break into two to six smaller vortices orbiting
  inside the core. Each one comes and goes, carries the strongest winds in narrow looping
  streaks across the ground, and is drawn as its own thin tube of cloud and dust.
- **The funnel:** cloud forms where the pressure drop cools the inflowing air to its dew point
  (Display → Inflow humidity), so a weak tornado's funnel hangs partway down while a strong
  one's reaches the ground, wrapped in a sheath of dust.

Presets give realistic rope, cone and wedge tornadoes from EF0 to EF5 (a typical EF4 and a
violent wide wedge among them), or you can set strength, size, forward speed, the storm's
direction of travel and cloud base yourself.

**The ground.** Ground roughness comes from what's actually there, not one map-wide
setting. The wind runs faster over open fields and slows over neighborhoods, adjusts as it
crosses from one into the other, and speeds up again as buildings are flattened. The ground
is drawn to match (fields, lawns, streets, parking lots) and keeps damage tracks: lodged crops,
scoured soil, debris gouges, and the looping streaks of suction vortices. Pavement doesn't scour.
Display → Peak wind colours the ground by the strongest wind each spot felt.

**The town.** The app opens on a hand-planned small city, 2.6 km across: about 3,500 houses, one in
five with two stories, and 270 other buildings. There is a downtown with two glass towers, a
hospital, two schools, churches, a shopping mall, stores, warehouses, seven apartment complexes
and a mobile home park, with streets, curbs, driveways and parking lots between them. **Town**
switches to the older houses-only town.

**Fifteen kinds of building.** Each fails in its own way, at its own winds, and is rated on its own
Enhanced Fujita damage indicator (churches on Canada's, since the US scale has none):
- **Mobile homes** slide off their piers, roll and break up.
- **Stores, warehouses, schools and churches** lose their roof, then the walls it was holding.
- **Metal buildings** lose their panels, then their frames, one after another.
- **Apartments** come down story by story: floors fall with the walls under them.
- **Offices, towers, the hospital and the mall** lose glass, façade and roof while the frame stands.
  Windows crack, fall out of their frames and fly off as shards that the wind carries.

Their strengths are calibrated so that each stage of damage comes at about the wind the EF scale
gives for it.

**Houses and damage.** Houses are built from components: walls, windows, doors, roof
covering, roof deck and rafters. Each has a capacity and fragility drawn from the Enhanced
Fujita scale's damage indicator for one- and two-family homes. Failures cascade:
1. A broken window lets wind into the house.
2. The air pressure inside rises.
3. The roof lifts off.
4. Bearing walls lose their support and fall.

Houses also carry what real ones have: truss or rafter roofs, porches, chimneys, brick
veneer, gutters, an AC condenser, backyard fences, and their contents room by room (furniture,
appliances, cabinets, and boxes of small goods that spill as fine debris). Each has its own
engineering strength, fails by its own load, and adds to the debris.

Each building gets a survey-style Degree of Damage and EF rating, the way a National Weather
Service damage survey would rate it.

**Power poles and vehicles.** Some 660 wood poles carry wires along the streets. A pole breaks in the
wind, or when a tree or debris hits it or its wires, and then drags on its neighbors, so rows go
down together. About 7,800 parked cars, SUVs, pickups, minivans, school buses and semi-trailers
slide, tip, roll or fly as rigid bodies; they dent, lose their windows, pile up and knock into walls.

**Trees.** About 19,000 trees stand on the lots, along the streets and in the country around
the town: mostly hardwoods with elliptical crowns, sized from Plains urban inventories. Wind
strips their twigs and branches, then snaps trunks or uproots them on their root plates, by
crown drag against trunk and root strength (ForestGALES), and the treefall pattern shows the
tornado's swirl. Uprooted trees fall onto houses on their root plates, snapped tops fly, twigs
and branches join the debris field, and the stands slow the wind near the ground as real
neighborhoods do.

**Houses built member by member.** In the structure lab and the wind tunnel, one-story houses are simulated piece by piece
(studs, plates, rafters, sheathing, siding, windows) in a rigid-body engine
([Rapier](https://rapier.rs), running in web workers). They're held together by breakable
connections such as nails, toe-nails, hurricane straps and anchor bolts. Nothing is
scripted: connections break when they're loaded past their strength, and whatever comes
loose topples, hinges, tumbles and collides on its own. Two-story homes, the other buildings and
every building in the storm break part by part, on the calibrated component model.

**Debris.** Failed parts become flying pieces with real mass, size and aerodynamics. They
feel drag and lift, tumble and spin, scatter on turbulence, land, slide and get snagged.
Heavy pieces are rigid bodies. Paper and insulation from opened houses drift as light puffs,
stirred by the turbulence near the ground and soaked by the storm's rain. Debris carried above
the cloud base rides the storm's updraft to several kilometres and falls out downstream along
the winds aloft, the lightest farthest. The debris field left behind can be surveyed.

**Impacts.** Debris hits the buildings it meets. Damage depends on the impact's momentum and
energy compared with test values for each kind of surface. Debris can:
- break windows, which lets the wind in;
- punch through walls and roofs;
- strip siding and shingles;
- lodge 2×4s in walls;
- knock walls over (heavy pieces).

Debris isn't allowed to pass through a standing building, and the tests check this. (A few rare
crossings are still open in the [backlog](docs/backlog.md).)

**The parent storm.** The tornado hangs from a supercell drawn as a volume of cloud and rain:
the rotating updraft tower and its anvil, the rain-free base, the wall cloud, the tail cloud,
rain curtains, the forward-flank core and the hook wrapping round the tornado, with the clear
slot cut by the rear-flank downdraft. The storm's structure is prescribed by a kinematic model,
not computed from cloud physics, and the clouds are parcels drifting through it. Three storm
types: low-precipitation (a narrow tower, little rain, a high base), classic, and
high-precipitation (a rain-wrapped tornado under a low base). Watch it as a **Mature storm**
(spawn its tornado yourself) or a **Full life cycle**: a time-lapse from a growing cumulus
through the anvil, the wall cloud and the tornado (in real time, the sim's own tornado) to
dissipation.

**The storm runs the tornado.** The storm's motion carries the tornado: it forms under the wall
cloud and moves with the storm, and as the storm occludes it turns left, slows and ropes out.
The storm's own winds reach the ground: warm inflow, the forward flank's cool outflow, and the
rear-flank downdraft's surge, whose straight-line winds damage houses beside the track.

## Instruments

- **Inspect probe:** hover anywhere to read the wind:
  - speed in mph and m/s, its EF rating, and the direction it blows from;
  - its parts: around the tornado, inward or outward, up or down;
  - the suction vortices' share, and the storm's own wind there with its kind (inflow,
    outflow or rear-flank downdraft);
  - the air pressure and how far it has dropped;
  - the wind pressure on a surface (q = ½ρV²);
  - the local ground roughness;
  - your distance from the core.
- **Pinned probes:** pin up to four spots to graph wind speed and air pressure over the
  whole run, like a barometer as the tornado passes.
- **Building inspector:** pin any building to see:
  - what it is, its damage rating on its own indicator, and its wind history;
  - every part type that failed, in order, with the wind speed, load and capacity at the
    first failure;
  - for the lab's houses, which connections broke and the force in each.

  Pin a power pole to see what broke it, or a vehicle to see how far it went and what set it off.
- **Storm report:** press **⏹ Stop & Report**, or let the storm run until its debris has come down (about ten minutes after a violent
  tornado, less at 4×), for the report a real tornado gets:
  - **Damage survey:** laid out like a National Weather Service one, with a summary block, a
    narrative, a track map with EF contours, and every damaged building rated by the EF method
    from its damage alone, on its own damage indicator. The tornado's rating needs two damaged
    buildings within 100 m that both reach it, as surveyors corroborate one structure with its
    neighbours; a lone one rated higher stays in the table, marked "not corroborated". Buildings damaged mainly by the
    storm's straight-line winds are marked "RFD / straight-line" and left out of the rating, as
    surveys do. The narrative follows the storm-steered track: its heading, the left turn as the
    storm occludes, and where it roped out.
  - **True wind:** beside each rating, the peak wind the simulation actually recorded there, so
    you can see where the standard method rates too high or too low.
  - **Engineering assessment:** the storm's intensity over time, how the worst buildings failed
    (each part in order, with load against capacity), where the debris went (what was lofted
    into the storm, how high, what fell back and what was carried off the map, with the paper
    and insulation and how much of it the rain soaked), and statistics by kind of building, with
    the power poles and vehicles.
  - **Methods:** how it was rated, the model's simplifications, and enough metadata to rerun
    the storm.
  - **Preview and export:** **📋 Preview report** gives a preliminary one mid-storm. Print the
    one-page summary or the whole report (Save as PDF), or download it as JSON (which reopens
    in the app) and the survey table as CSV.
- **Radar:** a Doppler weather radar 50 km away scans the storm at 0.5°, measured the way a
  WSR-88D measures, from the sim's own state:
  - **Reflectivity:** the rain core and the hook echo;
  - **Velocity** and **storm-relative velocity:** the mesocyclone and the tornado's couplet, which
    grows with the sim's tornado and folds past ±27 m/s where it changes too fast to unfold;
  - **Correlation coefficient:** high in rain, low in clear air, and the debris signature from the
    debris the sim actually lofts, rising kilometres into the storm and spreading downstream as
    it is carried, rain-soaked paper and insulation included.
  A Structure overlay draws the storm's features on the scope. The scan runs in a background
  worker.
- **Views:** jump to the Start view over the town, a storm chaser's view of the wall cloud, or
  views around and above the storm. **Hide instruments (H)** clears the screen.
- **Structure lab:** a close-up bench for a few houses, using the same physics and renderer
  as the town, with every part and the contents built member by member. Watch them come apart, inspect
  any member, set the ground roughness, stand any of the other kinds of building beside them, and
  fire debris at the houses with a launcher. Open it from the panel, or with `?lab` in the URL.
- **Wind tunnel:** one house in a scripted wind, hit by known debris, using exactly the
  town's code. Runs in seconds from the command line (`npm run tunnel`), so problems can
  be traced to one piece, one surface and one model.

### On a phone or tablet

The same app, laid out for the screen: on a phone the controls live in a bottom sheet (drag its
handle up), with play, spawn, speed and views always in reach; a tablet gets a side drawer.
- **Touch:** drag to move, pinch to zoom, twist to turn, two fingers up or down to tilt, three
  fingers up or down for height. Tap to pin a spot (its readout shows in the sheet);
  double-tap to fly halfway there. The ⓘ beside each control shows its help.
- **Quality:** Display → Quality is Auto by default: on a touch device it measures the first
  seconds and picks High, Medium or Low, then steps down or up to hold 30 fps. Only the picture
  changes; the physics is the same as on a laptop, and a device too slow for real time runs in
  slow motion. With a mouse, Auto starts at High and steps down only if the graphics can't hold
  60 fps; a new storm or a resized window tries one level higher again.
- **Diagnostics:** Display → Diagnostics shows the device, screen, GPU, frame rate and cost,
  tier, GPU memory and sim rate, with a Copy button.
- Exports (report PDF, JSON, CSV) go through the device's share sheet. The app survives losing
  its graphics context and pauses while hidden.

Checked in the browser's device emulation; it hasn't been tested on real phones or tablets yet.

## Run it

The latest `main` is always live at
[darinatx.github.io/tornado-physics-lab](https://darinatx.github.io/tornado-physics-lab/).
To run it yourself, you need Node.js 22 or later.

```bash
git clone https://github.com/darinatx/tornado-physics-lab.git
cd tornado-physics-lab
npm install
npm run dev           # the app, at http://localhost:5173
npm run dev -- --host # the same, also on your local network (open it on a phone)
```

The town opens in calm air under a mature supercell. Pick a preset and press **🌪 Spawn
tornado**, or choose **Full life cycle** and **▶ Play** to watch the storm grow and make its own. Press **⏹ Stop &
Report** in the Run folder at any point for the storm report. To watch houses come apart member by member, open the **🔬 Structure lab**.

```bash
npm run verify:fast   # typecheck + unit tests + spec traceability (a minute or two)
npm run test          # adds the validation tests: full tornado runs (about 45 minutes)
npm run bench         # what a physics step costs, by subsystem, in three fixed storms
```

### How fast it runs

On an Apple M5 laptop, with a violent EF4 over the mixed town at 1920 × 1080:
- **Picture:** every frame on time for 60 a second, in all three of the test's camera views.
- **Physics:** real time with room to spare. Set to 4×, it holds about 1.5–1.7× while the core is in the
  town, and about 2.5× over the houses-only town. When it can't keep up, the storm runs in slow
  motion and the app says how fast it is going. The storm itself is the same at any speed.

Slower laptops haven't been measured. There the picture steps down by itself (Display → Quality), and
the worst minutes of a violent storm may run in slow motion.

## How it's built

**Stack:** TypeScript, [Three.js](https://threejs.org) for rendering, Rapier for rigid
bodies, [Vite](https://vite.dev) for the dev server and build.

**Layers.** Imports only go downward: `ui → render → sim → core`.

| Folder | What's in it |
|---|---|
| `src/core` | Pure physics: wind, loads, damage, debris, impacts, terrain. No Three.js, no DOM. |
| `src/sim` | World state, the fixed-timestep loop, entity storage, the physics workers |
| `src/render` | Three.js. Reads the sim state, never writes it. |
| `src/ui` | Panels, sliders, probes, graphs |
| `src/config` | Every tunable constant, with its unit and source |

**Physics rules**
- **SI units:** mph only at the display.
- **Fixed timestep:** physics never uses the frame time; rendering interpolates between
  steps.
- **Deterministic:** all randomness is seeded, so the same seed and settings give the same
  run.
- **Work follows the storm:** the physics runs in background threads, and what nothing can
  change yet waits. A building is looked at again only when wind and pressure together could break
  its weakest remaining part, so a town of four times the area adds less than 1 ms to a step.
- **Speed is tested like physics:** each physics thread has a budget of 4 ms per 1/120 s step, and a
  change that shifts results has to stay inside limits set beforehand, compared over several storms.

**Spec-driven.** Each subsystem has a spec in [docs/specs](docs/specs) with its equations,
parameters, numbered acceptance criteria and the reasoning behind its modeling choices.
Every criterion ID (for example `WIND-03`) appears in a test name, and `npm run trace` fails
if one is missing. Validation tests check results against published references, among them:
- the EF scale's damage indicators, for every kind of building and for power poles;
- surveys of parked vehicles after tornadoes (Schmidlin and colleagues);
- ASCE 7-22 wind loads;
- ASTM E1996, ICC 500 and FEMA P-361 debris impact tests;
- the NDS for wood connection strengths;
- wind tunnel and tornado-simulator studies (Haan, Sarkar and colleagues, Tachikawa).

## Status and roadmap

Development runs in phases, each ending with a demo and a sign-off. Phases 1–15 are done:
- the wind field and instruments;
- houses with loads and damage;
- flying debris;
- component houses;
- houses built member by member (in the storm until Phase 14, now in the lab and the wind tunnel);
- debris impacts, with the wind tunnel and structure lab;
- terrain worked out from the town, with ground damage tracks;
- the storm report: an EF-method damage survey beside the sim's true wind;
- the parent supercell: its life cycle, LP, classic and HP storms, and a Doppler radar
  (reflectivity, velocity, correlation coefficient with the debris signature);
- mobile friendly: phones and tablets by touch, with quality scaled to the device;
- richer houses and trees: trusses, porches, chimneys, veneer, fences, room contents, and
  trees that shed, snap and uproot;
- the storm steering the tornado: its track and life cycle, damaging rear-flank winds,
  multi-vortex tornadoes, and debris (paper and insulation too) lofted high into the storm;
- building types: a small city with fifteen kinds of building from mobile homes to
  skyscrapers, two-story homes, streets, power poles and parked vehicles;
- performance (Phase 14): smooth frames, a quarter to nearly a half less work in each physics thread, and a cost
  that follows the storm and not the size of the town;
- wind balance (Phase 15): the air flowing into the tornado is the air that goes up in it, at every height, with an
  inflow as deep and as strong as radar measures and an eye that flows outward along the ground.

Known gaps: fast-forward falls short of the 2× aimed at with a violent tornado in the mixed town, and
near badly damaged houses more parked cars move than surveys found (75% against 50%). Now and
then a board stuck low in a wall ends up partly in the ground, and a heavy piece lying on a roof can be
pressed through it when something heavier lands on it. In the structure lab and the wind tunnel most light
pieces vanish about 15 m away from the houses, and a falling tree can push rubble into the ground.
All of them are listed in the [backlog](docs/backlog.md).

Up next:
- City generation, a new look for trees and buildings, highways and overpasses, more kinds of structures, visual polish, sound and replay.

The full plan is in [docs/phases/ROADMAP.md](docs/phases/ROADMAP.md). The non-obvious design
choices are recorded in [docs/decisions](docs/decisions).

**Not a forecasting tool.** It doesn't predict real storms, and it isn't a substitute for
engineering design or safety guidance.

## Contributing

Bug reports, fixes, better sources and new physics are all welcome. Read
[CONTRIBUTING.md](CONTRIBUTING.md) first: changes start from an approved spec, and tests are
named after its acceptance criteria. The project's working agreement is in
[CLAUDE.md](CLAUDE.md).

## License

[MIT](LICENSE)
