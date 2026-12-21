# Spec 23 — Power Poles and Vehicles

Status: Draft (v0.1) — Phase 13 slice D. Scope agreed with the user 2026-12-21. Approved once the
values marked *to source* are sourced, before slice D starts.

## Purpose

Snapped power poles and moved cars are in nearly every damage survey. Poles are a Damage Indicator
of their own (DI 24) and fail in rows, because the wires tie them together. Vehicles are the heaviest
common debris: they slide, tip, roll and, in violent tornadoes, fly.

## Model: power poles

### Placement

Wood distribution lines along every other street of either town (Spec 05), poles 40–45 m apart,
behind the curb, clear of driveways and tree trunks. Each line has three conductors and a neutral.

### Load and strength

- Pole: a tapered wood cantilever, 12.2 m long and set 1.8 m deep (one tenth of its length plus
  0.6 m), 10.4 m above ground. ANSI O5.1 class 4 or 5, southern pine, designated bending strength
  55 MPa (8,000 psi). Groundline circumference by class: *to source* (ANSI O5.1 table 8).
- Wind on the pole: ½ρ·C_D·d·V(z)² summed up its height.
- Wind on the wires: ½ρ·C_D·d_w·L·(V·n̂)² for each span half on either side, n̂ across the line.
- The groundline moment against bending strength × section modulus. Strength scatter and decay with
  age: *to source*.
- Cross-arm: its own capacity, fails first (DOD 2). Leaning (DOD 3): the soil gives way before the
  wood on part of the poles.

| DI 24 DOD | Damage | Expected | Lower | Upper (mph) |
|---|---|---|---|---|
| 1 | Threshold of visible damage | 83 | 70 | 98 |
| 2 | Broken wood cross member | 99 | 80 | 114 |
| 3 | Wood poles leaning | 108 | 85 | 130 |
| 4 | Broken wood poles | 118 | 98 | 142 |

(DOD 5–6 are steel and concrete poles and lattice towers: not in this phase.)

### Rows

A broken pole hangs on its wires: its weight and the lost tension on one side load the two poles next
to it at the top. If that breaks them, the failure runs along the line until a pole holds or a wire
parts. A tree or heavy piece that falls on a span loads it the same way.

A broken pole falls hinged at the groundline as a rigid body (Spec 04). Wires are drawn as sagging
curves between standing poles, and lying on the ground once down. They don't stop debris.

## Model: vehicles

### Placement

Parked only; no traffic. Driveways and garages (houses), marked bays (shops, schools, hospital,
apartments, offices), curbs downtown, trailers at warehouse docks, buses at the schools. Seeded; the
time of day is an ordinary afternoon.

| Vehicle | Mass (kg) | Size (m) |
|---|---|---|
| Sedan | 1,500 | 4.8 × 1.8 × 1.45 |
| SUV, pickup or minivan | 2,100 | 5.0 × 1.95 × 1.8 |
| School bus, empty | 7,500 *to source* | 11 × 2.4 × 3.1 |
| Semi-trailer, empty | 6,500 *to source* | 16 × 2.6 × 4.1 |

### When one moves

Side force, lift and overturning moment by the wind's angle to the vehicle, at 1–1.5 m height, from
wind-tunnel tests:

| Vehicle | Wind on the vehicle that lifts a wheel | Source |
|---|---|---|
| Sedan | 52 m/s from the rear quarter (140°); 58–67 m/s at other angles | Schmidlin et al. 2002 |
| Minivan | 58 m/s at 50° and 140°; 72–81 m/s at other angles | Schmidlin et al. 2002 |
| Large bus | 27–33 m/s from 35° to 145° | Schmidlin et al., AMS paper P1.68 |
| Semi-trailer (13,600 kg) | 33 m/s from the side | Saiidi & Maragakis 1995, cited by Schmidlin |

Sliding: drag against tire friction (0.7 on dry pavement, less what lift takes off the wheels).

A parked vehicle costs one comparison per damage step. When its threshold is passed it becomes a rigid
body in the heavy-debris world (Spec 04), with its real mass and drag, and hits buildings, trees and
other vehicles there. A car in a garage is sheltered until the garage's walls or roof are gone.

### What surveys found

291 vehicles parked within 10 m of houses that nine tornadoes damaged (Schmidlin et al.): where the
house had F1–F2 damage, 28% had moved and 4% had tipped; at F3–F4, 50% and 18%. Haan et al. (2017)
found that laboratory tests predict sliding at EF1 winds, while in the field 24% had moved in EF1.
VEH-03 checks the sim's town against the first set.

## Cost

Poles: a few hundred, one moment check each per damage step with a calm screen. Vehicles: one
comparison each until they move; moving ones share the heavy world's 400-body limit and its 4 ms
budget (Spec 18). That budget is the risk, and slice D measures it first.

## Acceptance criteria

- **UTIL-01**: Poles are seeded, 40–45 m apart, and clear of buildings, driveways and trunks.
- **UTIL-02**: The groundline moment equals the summed wind on pole and wires (analytic check), with
  wires loaded only by the wind across the line.
- **UTIL-03** *(validation)*: The median 10 m open-terrain wind at each DOD of DI 24 is within ±10%
  of the expected value and inside its bounds.
- **UTIL-04**: A broken pole loads its neighbors; with strong wires a line fails in a row, and with
  the wires removed the same wind breaks fewer poles.
- **VEH-01**: Vehicles are seeded, parked clear of buildings, trees and each other, in the counts the
  table gives.
- **VEH-02**: In steady wind, each vehicle's first wheel lifts within ±5% of its test speed, at every
  tested angle.
- **VEH-03** *(validation)*: In EF2–EF4 town passes, the shares of vehicles moved and tipped beside
  houses rated EF1–EF2 and EF3–EF4 are within 10 percentage points of the field study's.
- **VEH-04**: A moving vehicle is a rigid body with its own mass; hits on buildings carry its
  momentum (Spec 10), and none passes through a building.
- **VEH-05**: Heavy debris stays within Spec 18's budget in an EF4 pass over the mixed town.

## Simplifications / out of scope

- Parked vehicles only, no traffic and no people.
- Vehicles are boxes: no suspension, crushing or breaking up.
- No steel poles, lattice towers, transformers, substations or power outage.
- Wires don't stop or cut debris.

## Open questions

- Pole circumference, strength scatter and decay; bus and trailer masses (*to source*, slice D).

## Changelog

- v0.1 (2026-12-21): draft.
