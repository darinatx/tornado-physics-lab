# Spec 23 — Power Poles and Vehicles

Status: Approved (v1.15) — Phase 13 slice D. Scope agreed with the user 2026-12-21; technical values
sourced and chosen by Claude (CLAUDE.md rule 1).

## Purpose

Snapped power poles and moved cars are in nearly every damage survey. Poles are a Damage Indicator
of their own (DI 24) and fail in rows, because the wires tie them together. Vehicles are the heaviest
common debris: they slide, tip, roll and, in violent tornadoes, fly.

Both stand in the **mixed town only** (Spec 05); the houses-only town stays as it was (BLDG-14).

## Model: power poles

### Placement

Wood distribution lines along every other east–west street, on one side of it, poles 40–45 m apart
in the grass behind the curb (5.0 m from the street's middle), clear of crossings, driveways, front
walks, lot entrances and tree trunks. A line ends where its street does (at a plot of several
blocks). Each carries three conductors on a cross-arm, a neutral below, and, as town poles do, a
telephone and a cable TV line lower down.

### The pole

12.2 m (40 ft) southern pine set 1.8 m deep, 10.4 m above ground, ANSI O5.1 class 4 (27%) or 5 (73%),
one class to a line: the two classes' shares in a database of 694,314 poles (17% and 46%; Mohammadi
Darestani & Shafieezadeh).

| | Class 4 | Class 5 | Source |
|---|---|---|---|
| Groundline circumference (m), least | 0.851 (33.5 in) | 0.787 (31 in) | ANSI O5.1, from a supplier's data sheets; Teoh et al. 2019 give the same class 4 |
| Top circumference (m) | 0.533 (21 in) | 0.483 (19 in) | the same |

- **Groundline circumference:** uniform from its class's least to the next class's (class 3: 0.914 m).
- **Bending strength:** the 5% exclusion value σ₅ = 1.1·0.91·3.482×10⁷·C^−0.320 Pa (C the
  circumference, m; Wolfe et al. 2001), mean 1.319·σ₅ (48 MPa at class 4), lognormal with COV 0.169
  (ANSI O5.1-2008). Capacity M = σ·C³/(32π²).
- **Decay:** a pole of age t (years) has decayed with probability 0.00013·t^1.846, and has then lost
  0.014418·t − 0.10683 of its strength (Li et al. 2005, 13,940 poles). Ages are uniform from 0 to 50
  years (*estimate*; no survey found). About 6% of poles have decayed, and are a line's weak links.

### Load

- Wind on the pole: ½ρ·C_D·d(z)·V(z)² summed up its height, C_D 0.9 (ASCE 7-16, a rough round
  section with h/D ≥ 25).
- Wind on each wire: ½ρ·C_D·d_w·(V·n̂)² over half the span on either side, C_D 1.0 (ASCE 74), n̂
  across the line: wind along the line loads no wire.
- The groundline moment (the two as a vector) against the capacity: 90% of wood pole failures are at
  the groundline.

| Wire | Diameter (mm) | Height (m) | Breaks at (kN) | Source |
|---|---|---|---|---|
| 3 conductors, 336.4 kcmil ACSR | 17.4 | 10.0–10.6 | 38.6 | Teoh et al. 2019; Southwire (Merlin) |
| Neutral, 4/0 ACSR | 14.3 | 8.6 | 37.1 | the same (Penguin) |
| Telephone cable on its messenger | 38 | 6.9 | — | IAEI's worked pole-loading example (1.5 in) |
| Cable TV on its messenger | 25 | 7.2 | — | *estimate* |

The telephone and TV lines matter: they carry a third of the moment. With the electric wires alone
the median pole holds to about 143 mph, above DI 24's upper bound.

### Damage (DI 24)

| DOD | Damage | Expected | Lower | Upper (mph) | What fails here |
|---|---|---|---|---|---|
| 1 | Threshold of visible damage | 83 | 70 | 98 | a conductor is off its insulator |
| 2 | Broken wood cross member | 99 | 80 | 114 | the cross-arm breaks at its bolt |
| 3 | Wood poles leaning | 108 | 85 | 130 | the soil gives way before the wood |
| 4 | Broken wood poles | 118 | 98 | 142 | the wood breaks at the groundline |

(DOD 5–6 are steel and concrete poles and lattice towers: not in this phase. Environment Canada's
table for the same indicator is within 3 mph of these.)

DOD 4 comes from the strength above, uncalibrated. No test data was found for an insulator's tie, a
cross-arm or the soil, so their median capacities (617 N, 1,860 N and 78.7 kN·m) are set to give the
expected speeds of DOD 1–3 (lognormal, COV 0.2) in a steady wind across the line at 10 m over open
terrain. In a tornado the wind is seldom square to a line, so a pole on its own outlasts them; in town
falling trees, debris and broken neighbors bring many down sooner. A pole whose soil has given way leans in the load's direction, more the further
its load has gone past the soil's capacity, up to 20°.

### Rows

- **A broken pole hangs on its wires** for the 1.5 s it takes to fall. Its neighbors on each side
  hold the wires' wind over the whole gap between them, and half its weight each, pulling along the
  line. If that breaks one, the gap is longer for the next.
- **The wires part** when the gap's wind makes their tension w·l/(8·s/l) exceed what the conductors
  break at (l the gap; sag ratio s/l 0.0165, 0.7 m in a 42.5 m span, *estimate*). Then nothing hangs
  on the neighbors but their own other spans, and the row stops there. So it does where a pole holds
  until the broken one is down.
- **A tree that falls across a span,** or a heavy piece that flies into it, loads its two poles at
  the wires' height, each by its nearness: the tree pulls along the line by its weight, up to what the
  wires carry before they part. The piece pushes the way it flies, by m·v²/(2·1.9 m) (the wires give
  that much, *estimate*), at most 6,900 N for each wire in its way, and by 4·t/T of that when the push
  lasts a shorter time t than the pole's sway of T = 2 s: a pole doesn't feel all of a brief blow.

A broken pole falls hinged at the groundline as a rigid body where its fall reaches a building, and
is laid down where it reaches none (as Spec 15's uprooted trees). Wires are drawn as sagging curves
between the poles that hold them, longer and deeper past a pole whose arm has broken; from a
standing pole to one that is down they hang to the ground and lie on it. They don't stop debris.

## Model: vehicles

### Placement

Parked only, no traffic: an ordinary weekday afternoon. Seeded, on their own random stream.

| Where | Share of places taken |
|---|---|
| Garage, one car | 0.35 |
| Driveway, one car | 0.55 |
| Curb in front of a house without a garage | 0.45 |
| Curb in front of a house with one, in a generated town *(v1.12)* | 0.18 |
| Stores and the mall | 0.45 |
| Downtown's courts and curbs | 0.6 |
| Schools' and the hospital's lots | 0.7 |
| Apartments' courts | 0.4 |
| Warehouse and metal building yards | 0.35 |
| Churches' lots | 0.06 |
| The mobile home park's lane, a car's place per home | 0.4 |

(*Estimates*: a review of U.S. parking counts found 28–78% of spaces taken, UCLA 2026; downtown Seattle
69% on a weekday afternoon, SDOT 2016.) Shoppers park near the doors: in a store's or the mall's lot
the share falls from 0.75 by the building to 0.15 at the far end, 0.45 on average.

That is about 7,800 vehicles and 660 poles. In a stall a car stands on its middle line within 0.15 m, nose in or (15%) backed in, a few cm and a
degree or two off. School buses wait at the schools' curbs (4 at the elementary school, 6 at the high
school); empty semi-trailers stand backed up to 40% of the warehouses' doors.

| Vehicle | Share of cars | Mass (kg) | Size (m) | Source |
|---|---|---|---|---|
| Sedan | 0.4 | 1,500 | 4.8 × 1.8 × 1.45 | mid-size sedan |
| SUV | 0.33 | 2,100 | 5.0 × 1.95 × 1.8 | mid- and full-size SUV |
| Pickup | 0.19 | 2,100 | 5.6 × 1.95 × 1.85 | the same class |
| Minivan | 0.08 | 2,000 | 5.1 × 1.95 × 1.75 | the same class |
| School bus, empty | – | 9,300 | 12.1 × 2.44 × 3.1 | Florida DOE's sheet: 71 seats, 20,483 lb, 476 in |
| Semi-trailer, empty | – | 6,130 | 16.15 × 2.6 × 4.11 | Hyundai Translead 53 ft dry van: 13,510 lb |

(Shares *estimated* from what is sold; look only.)

### Wind on a standing vehicle

By the wind's angle to its nose, β, at 1 m (1.5 m for a bus or trailer): a side force C_S·A_side·sin β
at the side's mid-height, an axial one, lift on its plan, and a pitching moment. Lift and pitching are
largest for a quartering wind. With them, each wheel's load.

| Vehicle | What tests found, wind on the vehicle | How it is used |
|---|---|---|
| Sedan | a wheel lifts at 52 m/s from 140°; 58–67 m/s at other angles (Schmidlin et al. 2002) | sets lift and pitching |
| Minivan | 58 m/s at 50° and 140°; 72–81 m/s at others (the same) | sets them for SUVs, pickups and minivans |
| Semi-trailer, 13,600 kg | overturns at 33 m/s from the side (Saiidi & Maragakis 1995) | checks the box coefficients |
| City bus, loaded, 14,600 kg | a wheel lifts at 27–33 m/s from 35° to 145° (Schmidlin et al., AMS P1.68) | not used: decision 6 |

Sliding: on pavement wet with the storm's rain, tires hold 0.5 of the load on them sideways (dry: about
0.7). Along the car only the locked axle does ("park" locks one), 0.6 of the weight. What holds a
vehicle differs from one to the next by a COV of 0.2, within 0.6 to 1.5 of the mean: published values
for wet pavement and tires run from 0.35 to 0.7, and curb weights within a kind differ by some 13%
(*estimate* from the two). On a lawn the tires dig in and plow a furrow, 1.5 sideways: that is what
trips most vehicles that roll (soil-trip tests, Cooperrider et al. 1998; the value is over a sedan's
static stability factor of 1.4, an *estimate* VEH-03 checks). On its side or roof: 0.6.

A vehicle stands until a wheel lifts or it slides. Its first 10 cm, up to 1 m/s, are worked out from
the push over its friction alone, since most gusts move a vehicle no further. (The 10 cm are its ends', so that one
turned in place by a hit has moved too: v1.5.) From there, or once a
wheel lifts, it is a rigid body in the heavy-debris world (Spec 04) with its own mass. While it is on
its wheels the same coefficients push it; off the ground or on its side or roof, the wind presses on
its faces as on any box there. Where it stops and holds by itself it is parked again at once. It sets
off again at 10% more force than holds it: tires at rest grip more than sliding ones (as Spec 04 has
it for a resting body that leans). One that came to rest on something, a wall or another car, stays a
body, so that it falls when that goes. And a heavy piece that came to rest on or against a vehicle goes
back to the heavy world once the vehicle has left (as for house parts, Spec 04 v3.8).

**What it meets.** A parked vehicle in a moving heavy piece's way is a solid body too, asleep until
something hits it: so a sliding car stops against its neighbors or shoves them, and a wall panel lands
on a hood. Hits on buildings carry its momentum (Spec 10), summed over the two or three steps the
solver spreads one over.

**In a garage** no wind reaches a car until it has a way in and a way out: the door or a wall on the
windward side, and the far wall or the roof. (A garage open on one side fills with air and none blows
through.) It is drawn where it stands all along.

### What surveys found

- 291 vehicles within 10 m of houses that nine tornadoes damaged (Schmidlin et al. 2002): at F1–F2
  houses 28% had moved more than 1 m and 4% had tipped; at F3–F4, 50% and 18%.
- 959 vehicles, twelve tornadoes (Paulikas, Schmidlin & Marshall 2016): at EF1–EF2 about 36% had been
  displaced; at EF3–EF4 63%, and 15% had rolled or been lofted.

VEH-03 holds the sim's town to the first set. (The draft's figure from Haan et al. 2017 couldn't be
checked and is left out.)

**Where the sim stands (2026-12-23).** Beside EF1–EF2 houses 19% moved and 3% tipped; beside EF3–EF4 houses
78% and 19%. So VEH-03 **fails on one figure of four**: too many cars move beside the worst houses, by the
second survey too. Before Spec 10 v0.25 and Spec 04 v3.12 (how hard heavy pieces hit, and what is let go) the same storms gave 22% and 76%; over
four more seeds (3 to 6, some 450 and 300 cars) it was 18% and 71% before and 18% and 73% after, so nothing real changed. About two in three of those that moved were set off by debris, wall
panels above all, which stay whole here (BL-083, deferred by the user, 2026-12-23: the limit stands and the check fails until it's taken up). Before v1.3 the figures that moved were 21% and 71%, with it 18% and 74%; with some 150 to 170 vehicles in each group changes
of a few points are within chance. Seeds 3 and 4 were used to choose the friction and its spread, seeds 1 and 2 for the check.

### Dents and broken windows

What a survey photo shows first, asked for by the user (2026-12-22): seen, not felt. The physics has the hits; the
damage they leave changes how a vehicle looks, not how it moves.

- **A hit** is a contact in the heavy world that a vehicle takes on a side or its roof: with a building, another vehicle, a
  piece, a tree or the ground. Its impulse J over its first steps (the largest step's: see decision 12) and the two bodies' reduced mass
  μ give the closing speed J/μ and the energy J²/2μ it takes up. Under 2.2 m/s (5 mph) nothing stays bent.
- **How deep:** a side pushed in by C has taken A·C + B·C²/2 per meter of width, A 55.6 kN/m and B 386.6 kN/m² (NHTSA's CRASH3
  model, a compact car's front; used for all four sides, as no sourced figure for the others was found). The width is the other body's,
  at most the side's. A roof holds 3 times the vehicle's weight at 127 mm (FMVSS 216a), taken as a spring.
  Hits add up by their energy, to at most 0.6 m (0.4 m on a side, 0.45 m on the roof), about as far as the drawn shape can go.
- **Windows** on a side break once it is in by 3 to 12 cm, each at its own depth and those nearest the hit first; the windshield and the
  rear window, behind a hood and a trunk, at three times that. A roof that comes down breaks any of them (*estimates*). Side and rear windows are tempered: they fall out and leave a dark opening with a few shards at its
  rim. A windshield is laminated: it stays, white with cracks.
- Light debris (Spec 04's point model) flies past vehicles without touching them, so windows it would break stay whole.

## Cost

What stands costs next to nothing; what moves costs what Spec 04's heavy bodies do.

- **Poles** (about 660): only those the tornado's or the storm's strong wind can reach are looked at,
  each again only when the wind there could have risen to its next threshold (Spec 15's rate bound).
  Then one wind sample; the full moment (five samples) only over a pole's lowest possible failure wind.
- **Vehicles** (about 7,800): the same rule at 15 Hz, one sample against the vehicle's lowest threshold.
  All of it runs in the heavy engine's worker, so the sim's own step only copies poses in.
- **Moving vehicles** share the heavy world (Spec 18). A car takes two boxes (v1.3), six force terms and one wind
  sample, as a wall panel does. When that world is full, what sleeps or creeps makes room, never a
  vehicle on its way: they all start slowly, and would be stopped where they stood.
- **Few are bodies.** Creeping isn't one, and a vehicle that has stopped is parked again after 0.04 s
  on its wheels, 0.15 s on its side or roof; a parked one that was nudged sleeps again once it is still.
  Parked neighbors are solid only in the way of something, at its height, and sleep, which Rapier skips.
- **Dents:** read from contact events the engine already gets, nine numbers a vehicle. Only damaged vehicles near the
  camera use the finer mesh that can bend (1,100 to 2,400 triangles); whole ones cost what they did.
- **Drawing:** instanced meshes, one per type, about 150 triangles a car; poles and wires two meshes.

**Where it stands (2026-12-23):** in Spec 18's EF4 pass over the mixed town the heavy engine takes 3.97 ms against its
budget of 4 (VEH-05 passes, with 1% to spare), with some 75 vehicles on the move at a time. The way there: 4.30 as first built, 3.82
with its records in one layout (Spec 18 decision 9, BL-084), 4.17 with dents, bumpers and sliding houses, 3.93 after the
profiling slice (Spec 18 decision 10), 3.97 after the phase's four last fixes. The phase doc's notes have the figures.

## Interface

- `src/config/poles.ts`, `src/config/vehicles.ts`: the numbers above with units and sources.
- `src/core/vehicles/crush.ts`: how deep a hit goes and which windows it breaks. `HeavyResult.dents`: the
  engine's hits on vehicles, applied to `World.vehicles` as they arrive.
- `src/core/poles/load.ts`: a pole's strength, its load in a wind, its DOD. `src/core/vehicles/aero.ts`:
  a vehicle's wind force and wheel loads, and whether it holds.
- `src/sim/poles.ts`: `polesOf(seed, paving…)`, `PoleStand` (`World.poles`). `src/sim/vehicles.ts`:
  `parkedVehicles(seed, plan…)`, `VehicleYard` (`World.vehicles`): every vehicle's pose and what happened to
  it. The heavy engine has its own copy and is the only one that moves them.
- `src/render/poles.ts`, `src/render/vehicles.ts`; the inspector and the storm report read
  `World.poles` and `World.vehicles`.

## Acceptance criteria

- **UTIL-01**: Poles are seeded, 40–45 m apart along a line, and clear of buildings, streets,
  driveways and trunks.
- **UTIL-02**: The groundline moment equals the summed wind on pole and wires (analytic check), with
  wires loaded only by the wind across the line.
- **UTIL-03** *(validation)*: In a steady wind across the line, the median 10 m open-terrain wind at
  each DOD of DI 24 is within ±10% of the expected value; in EF2–EF4 passes over the town, with trees,
  debris and rows, each median is inside its bounds.
- **UTIL-04**: A broken pole loads its neighbors; with strong wires a line fails in a row, and with
  the wires removed the same wind breaks fewer poles. A tree across a span loads its two poles.
- **UTIL-05**: No wire is drawn without support: each hangs between poles that stand, or from one down
  to the ground, and lies there.
- **VEH-01**: Vehicles are seeded, parked clear of buildings, trees, poles and each other, on
  pavement, in the shares the table gives.
- **VEH-02**: In steady wind, a sedan's and a minivan's first wheel lifts within ±5% of the test speed
  at every tested angle, and a 13,600 kg trailer overturns within ±5% of 33 m/s from the side.
- **VEH-03** *(validation)*: In EF2–EF4 town passes, the shares of vehicles moved and tipped beside
  houses rated EF1–EF2 and EF3–EF4 are within 10 percentage points of the field study's.
- **VEH-04**: A moving vehicle is a rigid body with its own mass; hits on buildings carry its
  momentum (Spec 10), parked vehicles in its way stop it or are pushed, and none passes through a
  building.
- **VEH-05** *(validation)*: Heavy debris stays within Spec 18's budget in Spec 18's EF4 pass run over the mixed
  town, on the reference machine (with the 10% Spec 18 v1.18 allows for the spread between runs).
- **VEH-06**: A car in a garage doesn't move while the garage's door, walls and roof hold.
- **VEH-07**: Nothing hangs where a vehicle was: what sleeps on or against one, or was retired there, falls
  when the vehicle leaves; what is clear of it stays.
- **VEH-08** *(v1.2)*: A hit dents the side it landed on, deeper with more energy, by the crush law above; a touch under
  5 mph, a hit from below and wind alone leave none. A parked vehicle that was hit keeps its dent. No hit
  changes any body's motion.
- **VEH-11** *(v1.4)*: A house that slides off its foundation pushes along the car in its garage and those in its way, about as fast
  as its walls go. It never slides over one, whatever else is near or not.
- **VEH-12** *(v1.9)*: The validation checks that share storm passes (UTIL-03 in town, VEH-03, VEH-04, SIM-18; VEH-05 and
  BLDG-15) are never skipped without a word. The passes run once; if they fail or run out of time, each check that needs them
  fails with a message that names them, and what they started is stopped. Their time limits, 1,800 s for the five passes and
  1,200 s for the cost run *(one since Spec 22 v1.18)*, are there to end a hang: several times what a busy machine takes, and no check of speed.
- **VEH-10** *(v1.3)*: A vehicle on its wheels that runs into a house nose or tail first hits the wall, at the speed it has: its
  bumper reaches over the slab's edge. Sideways its wheels meet that edge first. It enters neither the wall nor the slab.
- **VEH-09** *(v1.2)*: Damaged vehicles near the camera are drawn with their dents where they were hit and their broken windows; whole ones
  as before. The inspector's card says which sides are pushed in and how many windows are broken.

## Simplifications / out of scope

- Parked vehicles only, no traffic and no people.
- Vehicles are boxes: no suspension, no breaking up, and dents and broken windows only in how they look
  (v1.2). Light debris (under 40 kg) doesn't meet them.
- No steel poles, lattice towers, transformers, substations, service drops or power outage.
- Wires don't stop or cut debris. When they part, the sudden pull along the line is left out (a
  conductor slips through its ties), and a line's end poles are taken as guyed.
- *(v1.11)* A pole where the line bends is guyed too, as utilities do: the guy carries the wires' steady pull to the inside, so the pole
  itself carries only the wind, on each half span by the wind across that half. The guy is drawn; once the pole breaks it is gone. Where a street or drive is in its way, a brace pole stands on the inside of the bend instead, and
  where neither has room (small bends only) the pole is taken as set deep enough to hold by itself.
- Standing poles, like standing trees, don't stop debris.
- Two thrown vehicles can end up partly inside each other: one pair of 7,771 vehicles in a whole EF4 storm, over
  0.25 m deep, both wrecked. It changes no damage *(v1.8, BL-098)*.

## Decisions

1. **The mixed town only.** The houses-only town is the benchmark and must stay unchanged (BLDG-14,
   Spec 05 decision 4). The draft said either town.
2. **Telephone and TV lines on the poles.** Town poles carry them, and without them a sound pole
   outlasts DI 24's upper bound. The alternative, a weaker pole, has no source.
3. **DOD 1–3 calibrated, DOD 4 not.** Only the wood's strength has data. The break speed is then a
   real check of the model.
4. **Wires part by tension.** It is what ends a row, and it needs only the wind, the gap and the
   conductor's rated strength.
5. **The heavy engine owns the vehicles.** It already has the buildings, the wind and the bodies. Were
   the sim to decide, a car's neighbors would become solid 0.13 s after it had passed through them.
6. **The city bus test isn't used.** At 27 m/s the side force on a box that size unloads its windward
   wheels by a quarter of what lifts one; the paper gives no coefficients to resolve it. The school bus
   takes the trailer's box coefficients, which agree with the trailer's overturning speed.
7. **Friction by direction and by ground.** A car in park slides forward more easily than sideways: one
   axle rolls. The heavy engine sets each vehicle's friction each step by which way it slides and
   whether on pavement or grass. (v1.0 had one value, 0.6: cars slid across lawns and never tripped.)
8. **No two vehicles hold alike.** With one friction for all, no car moved in an EF1's wind and nearly
   every one in an EF3's; the surveys show a gradual rise.
9. **Poles don't rate the tornado.** They are in the storm report by DI 24, in a table of their own: the
   rating stays the buildings', as Spec 16 has it.
10. **Not tuned to pass.** More friction or spread would have moved VEH-03's figures without a source for
    either, so the values stay and the miss is recorded.

11. **Dents by energy (v1.2).** A crash model's crush law on the hits the engine already has, instead of random damage: a car that was
    only turned by the wind stays whole, and the side that met the wall is the one pushed in. The physics' box stays a box:
    crushing it would cost contact work and change little of where it ends up.
12. **One hit, one momentum (v1.2).** A vehicle's arrival takes the solver one to three steps, and each step's reported impulse holds the
    last one's again. v1.1 added them up: over 90 crashes into a house, 1.8 times the momentum the vehicle lost, up to 3. The largest step's is
    within 4% on average, and is what a building and the dent now get.

13. **Bumpers overhang (v1.3).** A house's slab stands 0.3 m high and reaches 0.3 m out past the wall. A vehicle that was one box down to the ground
    stopped at that edge, and the wall behind it took no hit (BL-086). A real one's bumper is 0.4 m up (49 CFR 581.7 tests bumpers from 16 in)
    and some 0.7 m ahead of its tires. So the body is two boxes: all of it from 0.41 m up, and below that only from tire to
    tire. Counting a push on the slab as a hit on the wall was the alternative: it would break walls that nothing touched, and by cars that slide in
    sideways too.

## Changelog

- v1.15 (2026-12-29, Phase 16 slice D): trailers at a large store's docks too; four school buses one behind the other at a school's doors; the shares taken at a church (0.06), a fire station and a town hall (Spec 24). The two hand-made towns are unchanged. **Cost:** none per vehicle beyond today's. Approved.
- v1.14 (2026-12-29, Phase 16 slice D): vehicles on lots at any angle (Spec 24, TOWN-53): the mixed town's shares by use, crooked and off the middle as there; trailers at the docks of a truck court and in the row opposite. The two hand-made towns are unchanged. **Cost:** none per vehicle beyond today's. Approved.
- v1.13 (2026-12-29, Phase 16 slice C): main roads carry a line of poles on one side, laid by the tile edge it belongs to, so both neighbors have the same (Spec 24, TOWN-21); a car in a garage joins the storm with its home. The two hand-made towns are unchanged. Approved.
- v1.12 (2026-12-28, Phase 16 slice B): lines along generated streets run along every other one that is long enough, from its first free place on, and begin anew where a drive or a crossing leaves no place within a span (UTIL-01). In a generated town every home has a garage (Spec 24), and cars stand at the curb there too, as many per home as in the mixed town (0.45 of the 0.4 without a garage). The two hand-made towns are unchanged. Approved.
- v1.11 (2026-12-28, Phase 16 slice A): lines along any street (Spec 24): the wind across each half span, spans shortened in bends so the wires stay within 2 m of the verge, guys at bends. Lines along x are as before, to the bit. Approved.
- v1.10 (2026-12-27): the test of the threads' budgets in the mixed town allows 10% over them, for the spread between runs (VEH-05; Spec 18 v1.18; BL-134, accepted by the user). Approved.
- v1.9 (2026-12-23): six validation checks could be skipped without saying so (VEH-12, BL-101): the storm passes they share ran in a
  setup step limited to 300 s (the cost runs: 240 s), and on a busy machine a pass took up to 318 s. No change to the model or to any
  check's limit. Approved.
- v1.8 (2026-12-23): the user accepted BL-098, two wrecked vehicles in each other, as a limitation (Simplifications). No change to the model. Approved.
- v1.7 (2026-12-23, Phase 13 slice E): the heavy engine's cost as last measured (Cost), and two signatures in the interface. No change to the model. Approved.
- v1.6 (2026-12-23): the user deferred VEH-03's failing figure (BL-083). No change to the model or the limit. Approved.
- v1.5 (2026-12-23): a parked vehicle turned in place by a hit has moved (VEH-04): only its middle was looked at, so an SUV turned 8° was still
  shown, and met by the wind, as it had stood, 0.35 m into the car that had turned it. Found by the alarm (SIM-18). VEH-03's figures after
  Spec 10 v0.25 and Spec 04 v3.12. Approved.
- v1.4 (2026-12-23): a sliding house's walls are solid for parked vehicles (VEH-11). They were built only while a loose
  piece was near: a house could slide over the car in its garage, and one that turned solid around it hit it at
  hundreds of m/s. Approved.
- v1.3 (2026-12-23): the overhangs (VEH-10, decision 13; BL-086), at the user's request. Approved.
- v1.2 (2026-12-23): dents and broken windows (VEH-08, VEH-09, decision 11), at the user's request. A vehicle's hit on a building is no
  longer counted twice over (decision 12). Approved.
- v1.1 (2026-12-22): as built. Tires on wet pavement and on lawns, and their spread; creeping; parked
  again at once; a full heavy world doesn't stop vehicles; the garage's way out; how a piece pushes the
  wires; DOD 1–3's capacities; UTIL-03 says which wind; the park's lane; VEH-05 is a validation check;
  VEH-07; decisions 7–10. Approved.
- v1.0 (2026-12-22): sources for every value; telephone and TV lines; the wires' parting; vehicles in
  the heavy engine; the mixed town only; slices A–C's layout; UTIL-05, VEH-06. Approved.
- v0.1 (2026-12-21): draft.
