# Spec 09 — Structural Physics (Detail Zone)

Status: Approved (v0.32) — Phase 5 slices A (structure lab), B (detail zone in town) and C (validation)

## Purpose

Simulate houses at framing-member level, with real connections and rigid-body physics, so
damage and motion emerge from forces: connections break when loaded past their strength, and
whatever is no longer connected to the ground moves, topples, tumbles and collides on its own.
Used in the structure lab and the wind tunnel (ADR 0003); the Phase 4 component model covers everything else,
the app's whole storm included *(v0.32)*.

## Model

### Members

A detailed house is built from members, each a rigid box with real dimensions and density:

| Member | Size (m) | Notes |
|---|---|---|
| Bottom (sill) plate, top plate | 2×4 lumber along each wall panel | per Phase 4 wall panel |
| Studs | 0.09 × 0.04 × wall height | 0.6 m spacing |
| Wall sheathing | OSB 0.012 thick, up to 1.2 × 2.4 | covers each panel's outer face |
| Wall drywall | 12.7 mm gypsum, 10 kg/m², on the inside face of every exterior wall, cut like the sheathing | screwed to the studs |
| Corners | the long (eave) walls run through to the outside corner; end walls butt between them; the long walls' sheathing laps over the end walls' edge | no overlapping frames |
| Casing | 1×4 white trim around every window and door (with a sill at windows), on top of the sheathing | trim nails, 0.8 kN |
| Rough openings | windows, doors and the garage door are framed openings: studs stop at a doubled 2×10 header (cripples above, and below a window's rough sill), jack studs at each side; sheathing is cut around them | the frame collides as the solid wall around its openings |
| Window pane | 1.2 × 1.2 × 0.006 annealed glass in the opening, made of 18 triangular shards (3 × 3 cells split diagonally, ~0.4 m) | where the panel has a window |
| Exterior doors | front (dark red) and back (into the kitchen): insulated steel, 0.91 × 2.03 × 0.045, 17 kg/m², inswing | front door in the panel next to the garage; back door behind it |
| Garage door | 4.9 × 2.2 × 0.04 | front panel with a garage |
| Interior doors | hollow core 0.76 × 2.03 × 0.035, 7 kg/m², closed; the garage-to-house door is a solid exterior-type door | in the floor plan's doorways |
| Rafters | 2×6, eave to ridge, sitting on the wall top plates (the roof surface starts one rafter depth above the wall) | 0.6 m spacing, both slopes |
| Ridge board | 2×8 along the ridge | in segments per rafter bay |
| Roof sheathing | OSB 0.012, up to 1.2 × 2.4 | on each slope |
| Shingles | 2 × 2 patches per roof sheet | the outer layer; peel first |
| Ceiling joist | 2×6 across the house in each rafter pair, + 3 kg/m² insulation | ties the pair like a truss |
| Gable ends | stud frame up to the roof line on each end wall; two right-triangle sheathing panels meeting under the ridge | true triangular shapes (render and collision) |
| Ceiling | 12.7 mm drywall, 1.2 × 2.4 m sheets screwed under the ceiling joists | hangs from the joists; leaves with the roof |
| Fascia and soffit | one continuous trim board along each eave, plus a soffit panel closing the underside of the overhang | nailed to every rafter |
| Interior walls | the floor plan below, 2×4 studs with drywall both sides (0.115 m), cut for doorways | 20 kg/m² |

### Floor plan

A typical one-story, three-bedroom ranch (~150 m²). Front is −Z, the garage at the front-left:

- **Garage** in the front-left column, ~6 m deep, walled off from the house, with a solid door
  into the kitchen.
- **Living room** at the front and **kitchen** behind it, open to each other.
- **Bedroom wing** on the right (from 61% of the width): a 1.1 m **hallway** along the width,
  entered through a cased opening; **two bedrooms** in front of it; behind it the
  **bathroom** (2.1 × 2.4 m, the small interior room that survives longest), a **walk-in
  closet** behind the bath, and the **primary bedroom**. Every room has a door.

Positions scale with the house's width and depth (`floorPlan()`, constants in
`config/structure.ts`).

Densities: lumber 500 kg/m³, OSB 650 kg/m³ (+ 10 kg/m² shingles on roof sheathing), glass
2500 kg/m³, garage door 12 kg/m².

### Connections (the load path)

Every member is connected to what supports it. Connections form a directed acyclic graph
from roof sheathing down to the slab:

Capacities are mean **ultimate** strengths from laboratory tests (what the connection actually
breaks at), not design values, which are deliberately 2–3× lower:

| Connection | From → to | Capacity (standard house) | Source |
|---|---|---|---|
| Shingle nails & sealant | shingle patch → roof sheet | 1.8 kPa × patch area | sealed shingles (~38 psf; tests ~30–80 psf, aged lower); with the patch-to-patch scatter the weak ones go first |
| Siding nails | vinyl siding → wall sheathing | 0.4 kPa × area | aged vinyl siding, commonly lost in 60–70 mph gusts (calibrated, DOD 1) |
| Roof sheathing nails | sheet → rafters under it | 4.9 kPa × sheet area | 8d common nails at 6/12 in. on 24 in. framing, ~103 psf mean uplift in tests (v0.18; was 80 psf, the low end) |
| Gable end nailing | gable frame → end wall frames | 1.75 kN per metre of shared plate | 16d face nails at 16 in., ~0.7 kN lateral each |
| Partition to slab | partition → slab | 2.5 kN per metre | powder-actuated pins at 24 in. (~1.5 kN each) plus nailing at wall intersections |
| Ceiling screws | ceiling sheet → joists over it | 0.6 kPa × sheet area | drywall screw pull-through |
| Rafter-to-wall (toe-nails) | rafter pair → top plates of front and back walls | 2.5 kN each | 3 × 16d toe-nails; tests ~400–700 lbf, calibrated against DI 2 DOD 6 |
| Ceiling joist toe-nails | rafter pair (its joist) → the same top plates | 1.2 kN each | 3 × 8d toe-nails, scaled with the rafter toe-nails |
| Wall sheathing nails | sheet → wall frame | 6.0 kPa × sheet area | 8d at 6/12 in. on 16 in. studs: about 1.5× the fasteners per sheet of 24 in. roof framing (v0.18) |
| Window glazing | each shard → wall frame | 2.5 kPa × shard area, either direction (glass breaks in bending, no bearing side); when any shard's glazing fails the whole pane breaks | annealed glass |
| Door latch & hinges | exterior door → wall frame | 2.4 kPa × door area, inward only (pushed outward it bears on the stop) | inswing entry door, ~50 psf |
| Garage door track | door → wall frame | 1.3 kPa × door area, either direction (it buckles inward or pulls out of its tracks) | standard door |
| Drywall screws | wall drywall → wall frame | 0.6 kPa × sheet area, pulled inward only (outward it bears on the studs) | pull-through |
| Interior door hinges | door → its wall | 1.5 kN | three hinges screwed into the jamb |
| Wall to sill plate | wall frame → its sill plate | 1 kN per stud on the plate + 6.5 kN per metre | 2 × 16d end-nails per stud; sheathing nailed along the plate (8d at 6 in., ~1.0 kN mean ultimate each) |
| Sill anchorage | sill plate → slab | 10 kN per bolt; bolts ≤ 1.83 m apart with one within 0.3 m of each plate end, ≥ 2 per plate (IRC R403.1.6) | bolt + washer pull-through |

Rafter pairs are A-frames (both rafters together) bearing on the front and back walls; ridge
boards and corner nailing are not modeled in slice A.

Construction classes scale capacities like Spec 03 (weak: toe-nails ×0.7, anchorage ×0.6,
sheathing ×0.85; strong: hurricane straps at 6.0 kN instead of toe-nails, anchorage ×1.6,
glazing ×1.4, sheathing ×1.3).

A wall panel's frame (top plate + studs) is one member; its sill (bottom) plate is a separate
member bolted to the slab, so a wall that falls leaves its sill plate behind, as in real
damage. Exterior walls carry vinyl siding over OSB sheathing (OSB shows where siding is gone).

**As built** (v0.24, BL-048): every fastened connection's median capacity is the table's ×0.65
(`DETAIL_FRAGILITY.asBuilt`). The table gives laboratory mean ultimates; on the EF scale's
basis (the 10 m open-terrain wind, at town sites in the town's roughness with its trees) houses
reach DI 2's degrees of damage at about 0.65 of them, as the component model's calibration
found for its parts (Spec 03 v2.5, BL-029: roof bays 0.62, siding 0.67 of their open-terrain
values). Field damage surveys find what it stands for: missing and missed nails, shallow
toe-nails, aged fasteners. One factor, fitted so isolated detailed passes match the component
model's calibration stage 1 on the same cases (STR-24). Masonry and friction holds (Spec 14)
and stud bending keep their own values.

**Variability** (as Spec 03): every connection's capacity is scaled by a house-wide quality
factor (lognormal β 0.12) and its own scatter (β 0.10; shingles 0.15), and every shingle also
by a house-wide covering-condition factor (β 0.30: age and sealing), deterministic per house.
Most of the variation is shared by the house; per-connection scatter alone would make the
weakest of ~300 shingles fail far too early. A house's calm-skip threshold scales with its
weakest connection.

### Loads

- **Attached members:** the Spec 02 net pressure for the member's surface (wall face C_p and
  C_pi, roof C_p, APC) times its area, along its surface normal; plus gravity. As in building
  codes, two pressure sets are used: **local** (components and cladding: shingle C_p −1.8
  corner / −1.0 field, deck −1.2 / −0.8) to check cladding fasteners (shingles, sheathing,
  siding, glazing, doors), and **main-structure** pressures to check the framing. For the
  roof these are the ASCE 7 MWFRS values for a ~20° gable: wind across the ridge −0.7 on the
  windward slope and −0.6 on the leeward; wind along it −0.9 within one roof height h of the
  windward edge, −0.5 to 2h, −0.3 beyond; blended by cos²/sin² of the wind's angle to the
  ridge. The windward edge is where the standing roof begins: the gable while the whole roof
  stands, the leading edge of what's left once part of it is gone (the flow separates there;
  a gap of more than 1.5 rafter bays starts a new edge), so a roof that starts to go unzips. Wind acts on the roof deck only where its shingles are gone, and on wall sheathing only
  where its siding is gone. Siding has a vented cavity behind it: it feels outside pressure
  only (no internal pressure, no APC).
- **APC** (Spec 02): the inside deficit lags the outside one (τ 2 s sealed, 0.05 s once any
  envelope opening exists); a house starts in equilibrium when it enters the simulation (it
  enters far from the core, where the deficit changes slowly).
- **Open house** (Spec 03's rule): once half the wall sheathing or half the roof deck is gone,
  the exterior wall pieces still standing take free-standing wall loads (net C_p 1.3) and the
  exposed framing (frames, rafters, gables) takes drag on its lumber (C_D 1.2: 2.0 for one
  sharp-edged member, reduced for members in line).
- **Interior walls** get free-standing loads scaled by the share of exterior wall that's gone
  (wind reaches them through it). Rooms work as boxes: while at least two walls of a group (the
  bathroom's, or the other interior walls) stand, each wall keeps 30% of its broadside load
  (the walls it meets carry the rest in-plane); the bathroom is sheltered by half again.
- **Detached members:** flat-plate aerodynamics on their actual orientation:
  F_n = ½ρ·C_N·A·|v_rel|·(v_rel·n̂)·n̂ with C_N = 1.2, plus skin friction C_f = 0.05 along the
  plate. Lift, flipping and tumbling emerge; no tumble-averaged coefficients. A spinning plate
  also gets rotational drag about each in-plane axis, τ = −½ρ·C_N·w·ω|ω|·L⁴/32 (span L across
  the axis, width w along it). Members sheltered while attached (drywall, ceiling) still fly
  as plates once loose. A piece at rest stays asleep until the wind can lift it or beat
  friction (μ = 0.6).

### Load-path solver

**Bracing and overturning.** A wall frame still braced at the top by the roof framing (eave
walls: rafters bearing on them; end walls: any of the four outermost rafter pairs on their
side, through the ceiling diaphragm) sends half its out-of-plane load up into the diaphragm
(a wall spans floor to ceiling). A gable braced by either of its nearest rafter pairs sends a
third (a triangular wall's top reaction). An unbraced wall is a cantilever from its sill
plate: it fails when the moment of its out-of-plane load (at mid-height) beats the base's
moment capacity, 2.5 kN·m per metre (studs and sheathing nailed to the plate), raised by half
per standing neighbor on the same wall (lapped top plates) and doubled while its corner partner
on the perpendicular wall stands. A gable sitting on a wall doesn't brace it.

**Roof load sharing.** Roof sheets run 2.4 m along the ridge, tying each rafter to its
neighbors. A rafter's hold-downs on a wall fail when the mean demand/capacity of it and up to
three neighbors each side (still holding, on the same wall) exceeds 1, so a weak rafter is
held by its neighbors and roof sections let go together.

Each step, external forces (wind + gravity, and contact forces from impacts) on every attached
member flow down the graph: a member's total load (its own plus what its dependents pass on)
splits equally among its intact supports. A connection fails when its load exceeds its
capacity. Then every member with no intact path to the slab is detached; detached members still
connected to each other move together as one rigid body. Inside a moving body the same check
runs with inertial relief (each member's load minus its mass × the body's acceleration,
including the centripetal ω×(ω×r) term of its spin), checked at 15 Hz and on every impact, so
a flying roof section held by weak links (ceiling screws, a few sheets) tears apart mid-air.

### Rigid bodies

Rapier (ADR 0003): the intact house is a fixed body; each detached group is a dynamic
compound body built from its members' boxes, starting with the house's pose and zero velocity
(or the parent body's velocity at that point when splitting a moving group). Contacts with
the ground, the slab and other bodies are Rapier's. Impact forces come from contact force
events, converted from Rapier's one-step impulse to a realistic 0.1 s wood-on-wood contact
duration (framing crushes and flexes; a one-step spike overstates the peak several-fold), and
are added to the hit member's load when well above its own weight (resting contact).
A tree body's contact held past that duration loads at its full force (v0.23, Spec 15 v1.5): a
lying tree's weight is a sustained load.

**A loose chunk's boxes (v0.26).** A torn-off piece of roof is some rafters, a dozen sheets of sheathing and up to fifty shingle patches: 43 boxes and more. The physics library pays for
pairs of boxes near each other: in the core's passage 200 moving bodies had 2,600 boxes and 20,000 pairs, 1,000 of them touching. So when a chunk of several members comes loose (and again
when it splits), its boxes are put together:
- Boxes of one orientation that share a whole side, to within 2 cm, are one box: sheets that tile a wall or a roof slope, shingles that tile a sheet.
- A layer up to 2.5 cm thick that lies flat on a box, within its edges, is part of it: shingles on sheathing, siding, drywall on a wall frame. The box grows by the layer if that covers over half of its side.
- A window's shards are one box while all are there. Glass is joined to nothing else.
- A gable end's frame is a solid triangle to the touch (two, one each side of the ridge), standing or loose, as wall frames always were, not 25 separate studs.

The shape stays the same to within those 2 to 2.5 cm; the mass, its center and its inertia are the members' own. The wind works on the members as before, and a hit still loads what it struck: the members under
the area where the two bodies touch, each by its share of that area, so a piece of roof that lands flat loads all it lands on and one that lands on a corner what is there. A standing house keeps a box per member.

**Cost:** putting the boxes together happens only when a chunk forms; asking where a hit landed, only for contacts above the impact threshold.

### Stud bending (v0.18)

A wall's studs carry its out-of-plane wind load between the sill and the top plate, and they
break in bending when it is too much (DI 2 DOD 7: windward walls blown in). Every load solve
checks each standing wall frame:

```
W = |q · (Cp_face − Cp_i) − APC| · A_env          (N)
M = W · H / (8 · n)     braced at the top (simply supported between sill and top plate)
M = W · H / (2 · n)     unbraced (a cantilever from the sill)
fails when M > M_u = MOR · S · k_sys
```

- A_env: the wall's envelope still on that frame (its sheathing and glass); a bare frame lets the
  wind through. q and Cp are the area-averaged (MWFRS) values the framing uses; braced and
  unbraced as for the diaphragm rule above; H the wall height; n the frame's studs (full-height
  studs, jack and king studs included).
- MOR 40 MPa: mean modulus of rupture of No. 2 SPF 2×4s (In-Grade Testing Program, Green &
  Evans 1987: ~5,800 psi). S = b·d²/6 for the 38 × 89 mm section. k_sys 1.15: the repetitive-member
  factor for studs sharing load through their sheathing (NDS).
- A frame whose studs break lets go of the sill and top plate at once ("Studs (bending)", one
  failure per connection) and blows in as a panel.

Walls are framed at 16 in. on center (what US houses are built with), gable ends too; roof
rafters stay at 24 in.

Decisions:
- One check per frame, not per stud: studs in a frame share load through the sheathing and plates,
  and a frame fails as a unit.
- Area-averaged pressures, not component-and-cladding peaks: a frame spans 3–4 m of wall, past
  the size where local peaks govern (ASCE 7 C&C effective-area reduction).
- Gable-end studs aren't checked yet (their span varies along the gable); they still fail at
  their connections.

### Tornado roof pressures (v0.19)

In a tornado (not the wind tunnel's straight flow), the roof's external pressure coefficients
(area-averaged and local, decks and shingles) are multiplied by 1.15.

Decisions:
- The tornado-simulator gap of 2–3× straight-line uplift (Haan, Balaramudu & Sarkar 2010) is
  mostly the atmospheric pressure drop, which the model applies on its own (APC, with venting).
  With it removed, tornado peaks on low-rise roofs average ~13% above straight-line (Roueche,
  Prevatt & Haan 2020), local zones up to +89% (Haan 2017); ASCE 7-22's tornado vertical-wind
  factor K_vT on roofs is 1.05–1.2. 1.15 sits in that range.
- Roofs only: the same studies find wall pressures close to straight-line.
- The component model isn't changed: it is calibrated to DI 2, which already has real tornadoes in it.

### Structure lab (slice A)

**Superseded by [Spec 13](13-structure-lab.md) (v0.17).** The lab now runs on the real sim;
its criteria (STR-21, STR-22, STR-23) moved to LAB-02, LAB-05 and LAB-07. The text below is
kept as the history of the slice A lab.

A separate view (`?lab`) with one detailed standard house on open ground and a steady wind
whose speed and direction the user controls (mph), plus a log of connection failures with
their load and capacity.

**Houses.** The lab holds 1 to 12 houses (default 1): a block in a grid of ⌈√N⌉ columns at
28 m lot spacing, centered on the origin, all the lab's standard size and facing the same way (with the town's ±3° placement jitter),
each its own draw from the lab's seed (garage side, capacity scatter). They share one physics
world, so debris from one house hits the next. The failure log names the house.

Decisions:
- 28 m lots: a typical suburban frontage (about 20–30 m), close enough that debris reaches
  the neighbours.
- At most 12: measured on an Apple M5 under a direct EF3 hit, up to 4 houses keep real time and
  12 drop to about half speed in the worst second; beyond that it's mostly slow motion.

**Tornado pass.** Instead of steady wind, the user can send a tornado across the lab house:
pick a strength preset (Spec 07, EF0 to the hypothetical ~400 mph), the track's heading and
its offset from the house (the block's center when there are several) (positive: house to the right of the track, where the translation
adds to the rotation for a cyclonic tornado). The tornado holds its preset's mature V_max and
R_max for the whole pass and moves in a straight line at the preset's translation speed. It
starts upwind at the nearest distance (at least 2·R_max) where every house's roof-height wind is
under 50 mph (at most R_enter, the detail zone's entry distance), and the pass ends once it is as far past the house (block center) as it started before it; then the
wind is calm and the pieces settle. The house feels exactly what a detail-zone house feels
(the Spec 01 wind on open terrain and the Spec 02 pressure deficit with APC venting); its
inside pressure starts equal to the outside, since it stood in the far field as it built up. The
funnel and the wind-lofted dust cloud are drawn as in Spec 06 (condensation funnel and
dust tracers; the funnel reaches the ground only when the pressure drop is large enough).

Decisions:
- Mature strength throughout, no lifecycle: the lab studies one building, and a lifecycle
  would make the result depend on when the tornado happens to arrive.
- Start where the roof-height wind is under 50 mph: below that nothing can fail (the weakest
  connection needs ~75 mph). The far field decays slowly (∝ r^−α), so a lower threshold would
  start an EF4 several kilometres out and add minutes of waiting with nothing happening.
- Open terrain: the lab house stands alone on open ground, so it gets no upwind roughness.

### Detail zone in town (slice B)

*(v0.32)* **The app's storm has no detail zone** (the user, 2026-12-28): it starts no detail engine and offers no detail spot,
so every building in town runs on the component model. Why: no other kind of building has a member model, only 12 one-story houses out of a whole
town ever got it, and most of the engine's open faults show only among the town's buildings. The rules below hold for the sims that still
take a detail engine: the lab and the wind tunnel (whose houses are given, `detailSet`), and the benchmark's and the tests' town passes.

**One physics world per street row.** The detailed houses of a street row share one Rapier
world (ground, each house's slab and fixed body, and every loose piece), so debris from one
house hits the next house and those impacts load its connections like any other contact.
Rows are separate worlds (see Detail zone performance).

**Which houses.** The user picks a spot in town; until they do, there is no detail zone (the
whole town runs on the component model at full speed). The N_max = 12 houses nearest that spot are the detail houses
(v0.22: the user's choice, for cost; 30 before, see Far pieces and a 12-house zone). Each
enters the zone once the tornado's center is within R_enter = 4·R_max + 20 s × translation
speed (well before it feels damaging wind, so the hand-off is normally invisible), nearest
the tornado first and at most 3 per step (spreading the build cost). A house leaves the zone
once the tornado has passed it: it is behind the tornado (relative position against the
direction of travel) and farther than R_exit = 6·R_max, or the tornado has dissipated. A house
that has left stays detailed: its pieces keep simulating until they come to rest, then freeze in
place with their final state; a house that left untouched goes back to the component model.
After 20 s a piece that only creeps (under 0.2 m/s and 0.2 rad/s with something under it, for
1 s) no longer holds the freeze up, but one in the air, falling, toppling or sliding faster
always does: nothing freezes in mid-air or mid-fall. Houses that have left keep getting detail
steps until every one has frozen, even once no house is left in the zone (a piece lofted by
the storm's updraft keeps its house simulating until it comes down or leaves the area). Moving the spot applies at the next step; houses already detailed
stay. Selection uses only the tornado state and the spot, so it's deterministic.

**Light pieces.** A loose piece lighter than 40 kg, a single member (shingle, glass shard,
sheet, drywall, trim, door) or a small nailed-together chunk (a roof sheet with its shingles),
leaves the rigid-body world 0.5 s after it tears free, once it is airborne high enough to
tumble freely (center above half its length + 0.5 m) or at rest (kept exactly as it lies), small
(under 1 m: laying it flat is barely visible), or sliding flat on its face (within 5°; never while tumbling or rolling along the ground, which the debris
model would lay flat at once), and flies on the
Spec 04 debris model (tumble-averaged drag and lift, ground contact, stepped at 60 Hz so its
motion stays smooth on screen), keeping its shape,
position, velocity and orientation. The tear-off itself stays fully simulated; afterwards it
no longer collides with other pieces or houses (like the town's debris until Phase 6).
A light piece comes to rest on open ground or a slab as in Spec 04. It also comes to rest where
something else holds it: a piece that stays within 3 cm and 2° of where it was for 0.5 s while
touching something (lying on rubble, leaning on a wall, pressed against one by the wind) is
held there, exactly as it lies. Over that half second the wind already failed to move it, so
it stays until the wind changes: it wakes when the wind could lift it, when the wind turns
more than 90° from the way it blew when the piece came to rest (Spec 04 snag rule), or when
nothing holds it up any more (checked 4 times a second, as for other resting pieces).
**What holds it up** *(v0.31)*: something under it (a contact whose normal leans up, n_y > 0.25; a steeper surface is a
wall), or the wind pressing it against a wall: μ·N ≥ W − F_y, with F the air's force on the piece at rest (Spec 04's drag and lift, in the wind where it is), N the part of F into the wall and μ = 0.5
(Spec 10's friction on a house). A wall at its side is not support by itself. Where the wind's push doesn't carry it, it
slides down the wall, without turning, until it is clear of it or something under it stops it; one that can't slide
either is caught there (in a slot that narrows) and rests. A house with a piece that
only the wind holds up doesn't freeze: the wind goes on being looked at, and the piece comes down when it drops.
Before, such pieces were pushed back out of what they touched every step and never counted as
resting: ~140 per torn-apart house jittered in place, stepped at 60 Hz, 2–4·R_max behind an
EF4.
Structural members (wall frames, rafters, interior walls, gable ends, the garage door) and
every multi-member chunk stay rigid bodies. This keeps a torn-apart house at ~30 rigid
bodies instead of ~650.

**Hand-off from the component model.** A detailed house is built from its framing, minus the
members of any components that already failed in the component model:

| Failed component | Members removed |
|---|---|
| Siding of a panel | that panel's wall sheathing |
| Window pane | its shards |
| Garage door | the garage door |
| Roof covering section | the shingles in that section |
| Roof deck section | the roof sheets in that section (and their shingles) |
| Roof bay | its column's rafter pairs, roof sheets, shingles, ceiling, fascia segments over it |
| Wall panel | its frame, sheathing, drywall, panes, doors and trim |
| Interior partitions / core room | the matching share of interior walls / the bathroom walls, with their doors |
| Slab swept | everything |

Whatever is left without support falls at once (the component model's state already had it
down). From then on the component model skips the house and spawns no component debris for
it; the house's loose members are its debris.

**Wind.** Envelope pressures use the Spec 01 wind at the house's roof height (as the
component model does), plus the atmospheric pressure change: outside, the tornado's pressure
deficit; inside, the deficit vents in with the Spec 02 time constant (2 s sealed, 0.05 s once
any envelope opening exists). The difference pushes every envelope member outward. Loose
members feel the full 3-D wind field (including updrafts) at their own position.

**Calm skip and rate.** An attached house whose roof-height wind is under 55 mph, with no
impact on any member and an APC difference under 100 Pa, skips the load-path solve: nothing
can fail there (checked for every class and direction: the first failure, aged shingles on a
weak house, needs 66 mph; 55 mph leaves ~30% margin on load). Otherwise the attached
structure is checked at 30 Hz, like the component model (wind loads change over tenths of a
second), houses on alternate steps; a house that something hits is checked that step.

**Survey.** A detailed house's DOD uses the component-model rules (Spec 03) applied to its
members:

| DOD | Condition |
|---|---|
| 1 | any wall sheathing lost |
| 2 | any shingle patch lost |
| 3 | any window broken |
| 4 | ≥ 20% of shingles lost, any roof sheet lost, or the garage door gone |
| 5 | not represented (the wall frames aren't tied into one box that could slide off the slab); reached with DOD 6 |
| 6 | ≥ 1/3 of rafter pairs gone |
| 7 | ≥ 50% of wall frames down |
| 8 | ≥ 75% of wall frames down and every interior wall but the bathroom's, which stands |
| 9 | ≥ 75% of wall frames down and every interior wall, the bathroom's included |
| 10 | slab swept clean: every member gone and nothing resting on the slab |

**Worker and timing.** The shared world runs in a Web Worker at 60 Hz (every second step of
the 120 Hz sim). The sim sends each detail step with the tornado state and the zone changes,
in order; the worker returns member poses for anything moving, survey results and failures.
The sim never runs more than 0.25 s of sim time ahead of the last detail step the worker
finished: when the detail physics is heavy, the whole simulation slows down rather than the
houses lagging behind the tornado. The same seed gives the same detail results whatever the
frame timing (steps are processed in order with their own inputs).

**Rendering.** Detailed houses are drawn member by member (the Spec 06 house drawing hides
them); intact houses' members are placed once, and only moving members are updated per
frame. With damage colors on, their outer finish (siding, shingles) takes the house's DOD
color, as the component houses do; bare sheathing and framing keep their materials.

Decisions (v0.15):
- Settle timeout keeps a floor on physics, not on what's shown: past it a house still waits for
  pieces in flight or falling (seconds behind the tornado), because a frozen piece in mid-air is
  visibly wrong and the cost of a few falling pieces is small; creeping pieces (≤ 0.2 m/s for
  1 s) may stop where they are, a sub-metre difference.
- Rubble support: checked at the 4 Hz rubble wind check rather than every step (a quarter
  second of hanging is not visible at the distances involved), plus at once on a stand-in change
  (the common case).
- Held light pieces (v0.16) rest on the evidence that the wind didn't move them for 0.5 s, not
  on a force balance against the wall: the debris model has no contact forces with walls or
  rubble, only push-back. Waking reuses Spec 04's snag rule (pinned while the wind still blows
  within 90° of its direction at rest), so held detail pieces and snagged town pieces behave
  alike.
- Stuck pieces (v0.26). In strong wind the lift on a shingle exceeds its weight wherever it lies, so one held by a wall was let go at every check, pressed for another 0.5 s without moving at all, and was put to rest again. Half of all moving light pieces
  were doing that at any time. Of those that do get away 83% do so within 5 steps. So one that something stopped at 6 steps in a row, and that hasn't moved (1 mm) or turned (0.1°) at all, is at rest at once; if that happens to it again and again
  it is let go half as often each time, down to once a second. Its support going still frees it within a quarter of a second, and pressing on is still the one contact it was (Spec 10 v0.18).
- Hanging pieces (v0.26). A light piece whose turning ran into something was put back whole, step after step, though nothing was in the way of its fall: it hung in the air, and its house never came to rest. One stopped so for 6 steps with
  nothing within reach loses its speed, and goes on without turning until it has got away from there.
- Pinned pieces (v0.31, BL-136). v0.16 took any contact for support, a wall's side too, and let a held piece go only when that contact went, or the wind lifted it or pulled it back. So a sheet pressed on a wall stayed there when the wind
  dropped, for good; v0.26 put more of them to rest there. It also couldn't have slid: a piece touching a wall lost its whole step, its fall included. A force balance against the wall replaces the evidence that it didn't move, because that evidence
  holds only for the wind it was gathered in. Only the balance up and down is looked at: sideways along the wall a pressed piece stays put as before (siding laps, trim and frames catch it), which also keeps the strong-wind cost where v0.26 put it.
- No hard cap on settling: a piece the storm's updraft holds aloft keeps its house simulating
  (cheap: light pieces only, the rest is fixed rubble) until it lands or leaves the area.
- Zone exit stays at 6·R_max behind (profiled, v0.15): behind the core 57% (EF4) / 48% (EF5) of
  the detail cost falls 2–6·R_max back, with only 2% of the failures; the roof-height wind there
  is still 56–116 mph on average (translation adds to the far-field wind), above the 55 mph calm
  skip, so a wind-based exit would not leave earlier. And a house that has left is still loaded
  and its pieces simulated until they rest (6.0 ms per house-step settling against 6.3 in the
  zone): leaving earlier only starts that clock sooner. The cost there is debris still moving in
  that wind (8 ms per house-step at 2–4·R_max against 3.6 ms in the first R_max); the only way to
  save it would be to freeze moving debris, the shortcut that left pieces hanging.

### Detail zone performance (Phase 5 follow-up)

Goal: the 30-house core passage at or near real time, without fewer houses or coarser
members. Measured before (one worker, per 1/60 s detail step at the core): ~95 ms, of which
Rapier ~38 (1,600 awake bodies, ~1,000 of them barely moving on the ground), wind on rigid
pieces ~20, load checks ~15, light pieces ~7, bookkeeping ~15. After: ~50 ms of work per step
in all (awake bodies ~700–900), spread over 8 street-row groups; the costliest group averages
~11 ms (STR-30), and in the browser with 6 workers the sim holds 0.8–1.0× real time through
the core passage (it was 0.2–0.3×).

**Bookkeeping.** Member poses sent to the screen are computed from each body's (or light
piece's) pose read once, and lost members are reported only when the count changes.

**Rapier SIMD build.** The same engine version built with WebAssembly SIMD (ADR 0003): ~40%
faster solver, same behaviour; runs are deterministic within the build.

**Wind on rigid pieces.** Each member's plate normal, area and offset are fixed in its body's
frame, so they're computed once when the body is made, not from the member's world pose every
step. Results are the same as before.

**Resting rubble.** A rigid piece that has been still (speed under 0.1 m/s, spin under
0.1 rad/s) for 0.5 s while touching only the ground, a slab, other rubble or other still
pieces becomes fixed in place, exactly where it lies (a light piece at rest moves to the
debris model instead, as one Rapier put to sleep does): real debris at rest doesn't tremble,
and Rapier no longer solves it. A piece leaning on a standing house stays a body, so its
weight keeps loading the structure (Rapier has no contact between two fixed bodies). It comes back to life, with zero velocity, when
- the wind on it could move it (lift above its weight, sideways force above friction, or a
  moment that tips it over its downwind edge: a tall, thin piece such as a brick panel goes
  over long before it slides, v0.20), checked 4 times a second, as for resting light pieces
  (a sleeping body is woken by the same test);
- a moving piece hits it (a contact force event above the impact threshold); or
- a piece it touches comes back to life (a pile wakes together: a piece resting or leaning
  on another may lose its support).
- nothing is under it any more (checked 4 times a second: its colliders, lowered 5 cm, touch
  nothing): what it rested on moved away or was removed. Rapier never wakes a fixed body when
  what is under it goes. When a house around the zone changes (its stand-in is rebuilt or
  removed: a roof or wall gone, a slab swept), rubble and sleeping pieces touching the old
  stand-in wake at once, before it is removed.
Moving pieces still hit and pile onto rubble, and impacts on it are reported as before.

**A house waits until something in it could fail (v0.26).** Its loads are worked out 30 times a second above the calm wind, though between two of those the wind there changes by under 1% and most houses are far from their next failure.
The last result says how near the most loaded part (fastener, stud, joint) was to its strength. Loads go with the wind's pressure and with the pressure difference between outside and inside, less the house's own weight, which is under twice any
part's strength; so to close a gap g (as a share of the strength), the two pressures together must change by at least g/3 of the wind's. The house is worked out again when they have changed by half of that (g/6), when the wind has turned by 8° times g, or
after a quarter of a second. At once when something hits it, when anything in it fails or a hole is made in it, and as before when a part is at its strength already or feels the wind where it stands (porch, fence, chimney).
**Cost:** a comparison of four numbers a step; it saves two in three of the zone's load solutions in the core's passage. The results are the same to the last bit.

**A loose chunk's check asks only what fails (v0.28).** Every chunk that is hit or in flight is solved for its own few members, but each time the solver made lists for all of the house's connections and members. It now keeps its working lists per
framing, and works a load out exactly only where it comes within a thousandth of what the connection holds or beyond. The results are the same to the last bit. **Cost:** saves half of these checks' time, 5% of the zone's engines; about 50 kB a framing.

**Entry without a stall.** Building a house's colliders (~1,150) takes ~30 ms. Entering
houses are built over several steps, at most 400 colliders per step in total, in entry order
(a count, not a time budget, so runs stay deterministic). A house is loaded and can fail only
once complete; it enters ~20 s before the tornado's damaging winds reach it, so this delay is
never visible.

**Physics groups and workers.** Each street row (the houses on one side of one street within
a block, up to 8) is its own physics group with its own Rapier world. Groups step
independently with the same tornado state, so they run in parallel on several workers
(as many as the CPU allows, up to 6; at least 1), and the results don't depend on how many
workers there are. Pieces from one house still hit its side neighbours (10 m apart); they
don't hit houses in other rows (41 m across the street, 69 m back to back) until Phase 6
(debris impacts). The sim waits for the slowest worker under the same 0.25 s lead rule.

### Far pieces and a 12-house zone (v0.22, Phase 11 slice P)

Measured (one engine, the 30-house core passage, per 1/120 s sim step on the reference
machine): the zone cost 54.5 ms against its 4 ms budget (Spec 18). Each house carried ~320
light pieces; ~7,100 were moving at once, and light pieces cost 36 of the zone's 57 ms. 86% of
the moving ones were far from their own house (median 116 m), still stepped at 60 Hz and swept
by Rapier shape casts against stand-ins of the town's houses: what the town's debris field
(Spec 04, Spec 10) already does for every other house's debris, at a fifth of the cost.

**Far pieces go to the town's debris field.** *(v0.32: the lab and the wind tunnel do it too, through the same engine; before, this
spec said they keep every piece. Known fault, BL-140 and BL-054.)* A light piece whose center is farther than
15 m (horizontally) outside every detailed house of its physics group (its distance from the
house's center, less half the house's diagonal) leaves the detail zone. Out there the detail
engine knows nothing the town's model doesn't: the only thing it models better is its own
group's detailed members, and those are behind it. Each house counts the pieces it hands off by
member kind (siding, shingle, stud, ...): the first of every 8 goes on in the town's field
standing for 8 (Spec 04 representative pieces, `represents` = 8), the other 7 end there. This
is the town's own resolution (a component house sheds tens of representative pieces; a detailed
one ~320 loose members). The piece keeps its shape, mass (and the small goods it holds,
Spec 14), position, velocity, orientation, spin sense, gust and lift roll; it is drawn as the
town's debris (a box of its size, in its member's color). Its members are lost to the house
(counted as "to the town field"). It goes on hitting houses through the town's model, the
detailed ones included (Spec 10 slice B).

**No lost time.** The sim reads detail results only once they are certain to be in (0.25 s
behind, the lead rule), so a piece handed off at detail step n joins the town's field later.
The field steps it forward by itself through the detail steps it missed, with the tornado as
it was at each (the loop keeps the states it sent), before it joins the regular step: it is
where it would have been, as if it had been in the town's field all along.

**Cost.** Removes ~85% of the zone's light-piece work (shape casts, overlap checks, flight);
adds to the sim worker's debris step about one town piece for every 8 handed off (~0.9 µs per
piece-step) plus the catch-up (~15 piece-steps once per kept piece). The pool's 3,000 cap still
bounds the sim worker's debris cost.

**Fewer houses.** The zone takes the 12 houses nearest the spot (the user's choice). The cost
of everything else in the zone (Rapier, wind on members, load checks) scales with the houses
being torn apart at once.

Decisions:
1. *Hand off by distance from the group's own detailed houses, 15 m clear.* Out there the town's
   model is as realistic as the detail engine's (same flight model; houses as the town models
   them); 15 m is more than a piece travels in the 0.25 s lead at 50 m/s, so one still near the
   house is never handed off.
2. *One in 8 kept, standing for 8, counted per house and member kind.* The town's own
   representative resolution; counting per kind keeps each kind's mass right to within 7 pieces
   a house. Keeping every piece would put ~6,000 more pieces on the sim worker (+5 ms a step,
   past its budget and the pool's cap).
3. *Catch up with the tornado as it was.* Extrapolating without wind would misplace a piece by
   up to ~10 m; stepping with today's tornado would shift its wind by the tornado's 0.25 s move.
4. *12 houses.* The user's choice, 2026-12-11, for cost.

## Interface

```ts
// src/core/structure/framing.ts (pure)
function buildFraming(b: Building): Framing;  // members + connections (DAG to the slab)
// src/core/structure/loadpath.ts (pure)
function solveLoadPath(f: Framing, forces: Vec3[], intact: boolean[]): { loads: number[]; failed: number[] };
function detachedGroups(f: Framing, intact: boolean[], attached: boolean[]): number[][];
// src/core/structure/aero.ts (pure)
function plateForce(...): Vec3;
// src/sim/structureLab.ts
class StructureLab { step(): void; setWind(mph, dirDeg): void; startTornado(pass): void; ... }
```

## Acceptance criteria

- **STR-01**: The framing has the specified members (studs at 0.6 m, sheathing covering each
  wall panel and roof slope, rafters at 0.6 m on both slopes), all inside the house envelope.
- **STR-02**: The connection graph is acyclic, and every member has a path to the slab.
- **STR-03**: Load-path equilibrium: with no failures, the sum of loads delivered to the slab
  equals the sum of external forces on the house (±1e-6 relative).
- **STR-04**: Equal sharing: a member with n intact supports passes 1/n of its load to each. Asked only for what fails (v0.28), the solver names the same
  connections with the same loads as when asked for all.
- **STR-05**: A connection loaded past its capacity fails, and exactly the members that lose
  every path to the slab are detached, grouped by their remaining connections.
- **STR-06**: Plate aerodynamics: the normal force is zero for a plate edge-on to the wind,
  maximal face-on, and always along the plate normal.
- **STR-07**: In the lab, a standard house in rising steady wind loses roof members (rafters or
  roof sheathing) before any wall frame comes off its sill, and once the wind stops every loose
  member comes to rest on the ground (never below it), with none lost.
- **STR-09**: Cladding connections are checked with local pressures and framing connections
  with area-averaged pressures; wind loads the deck only where its shingles are gone; interior
  walls carry no wind until the envelope is mostly gone.
- **STR-10**: Inertial relief: inside a free-flying group, member loads are the external
  force minus each member's share of the group's acceleration (translation and spin), so they
  sum to zero and vanish when force per mass is uniform; in the lab, flying sections tear apart
  in flight from wind and spin alone, without an impact.
- **STR-11**: The house has a front and a back door in real openings (no sheathing over
  them), and an interior door or cased opening into every room: from the front door, every
  part of the floor is reachable without passing through a wall. Interior walls don't
  intersect each other or the exterior walls.
- **STR-12**: Glass breaks under pressure in either direction; a broken pane falls apart into
  its 18 triangular shards, each a separate loose piece.
- **STR-13**: Zone selection: only the N_max houses nearest the chosen spot are detailed; each
  enters once the tornado is within R_enter (nearest the tornado first, at most 3 per step);
  a house leaves once the tornado is past it (behind, beyond R_exit) or has dissipated, and
  never re-enters. No spot → no detail. Same tornado history → same zone history.
- **STR-14**: Hand-off: an undamaged house enters with every member attached; a house entering
  with failed components starts without exactly the mapped members, and the component model
  no longer updates it or spawns debris for it.
- **STR-15**: Tornado wind: envelope loads use the wind at roof height and the vented
  pressure deficit (sealed house: outward push grows as the deficit arrives, then relaxes
  as it vents); loose members feel the wind at their own position.
- **STR-16**: The survey DOD of a detailed house follows the table above.
- **STR-17**: Shared world: a loose member from one detailed house can hit another detailed
  house in its street row, and the impact is added to the hit member's load.
- **STR-18**: The sim never runs more than 0.25 s ahead of the detail physics, and two runs
  with the same seed but different frame timing give identical detail failures.
- **STR-20**: A light loose piece hands off to the debris model without a jump (except a piece
  under 1 m on the ground, which may be laid flat): its pose and velocity are continuous
  across the hand-off (up to one step of its own acceleration and
  spin), and once the wind has passed a torn-apart house keeps under 60 rigid bodies.
- **STR-19**: Calm skip: below 55 mph with no impacts and small APC, skipping the solve gives
  the same result as solving (no failures), for every construction class.
- **STR-26**: Resting rubble: a still rigid piece touching only the ground, a slab, rubble or
  still pieces (not a standing house) becomes fixed
  exactly where it lies after 0.5 s; wind that could move it, an impact, or a piece it touches
  waking brings it back to life with zero velocity.
- **STR-27**: Wind on rigid pieces from body-frame plates equals the per-member world-pose
  computation (relative difference under 1e-9).
- **STR-28**: Entering houses are built over several steps (at most 400 colliders per step);
  an incomplete house carries no loads and doesn't fail; the completed house has the same
  members and colliders as one built at once.
- **STR-29**: Each street row is its own physics group; the same run with the groups spread
  over 1 or 3 workers gives identical results.
- **STR-30** *(validation)*: Over a full-zone core passage (12 houses since v0.22), the costliest physics group's
  detail step averages under 16 ms (real time when groups run in parallel).
- **STR-31**: Roof follow-through: the along-ridge roof pressure is measured from the windward
  edge of the roof still standing (the last rafter pair before a gap of more than 1.5 bays, or
  the gable); in a rising wind from any direction, a lab house goes from a third of its rafter
  pairs gone to two thirds, and from there to half its wall frames down, within ~15 mph each.
- **STR-32**: Rubble with nothing left under it falls: when a town house's stand-in is rebuilt
  without what held it up (roof and walls gone), and when its support is removed any other way.
- **STR-33**: A house past its settle timeout freezes only after every loose piece has been
  down and creeping (under 0.2 m/s and 0.2 rad/s, something under it) for 1 s: a piece thrown
  up or toppling is never frozen in the air or mid-fall.
- **STR-34**: Houses that left the zone keep getting detail steps after the zone is empty, until
  they freeze; one still settling a minute later has nothing hanging (every rigid piece has
  something under it, every unsupported light piece is moving).
- **STR-35**: A light piece held still by something other than the ground (lying on rubble,
  pressed against a wall by the wind) comes to rest within 0.5 s of stopping and stays where it
  lies; it wakes when the wind turns away from the wall, and when its support is removed.
- **STR-44** *(v0.31)*: A light piece that only a wall's side holds stays up while the wind's push times friction carries its weight, slides down to the ground when the wind drops below that, and doesn't come to rest there in wind too weak for it.
  One lying on something, or caught in a slot that narrows, stays. A house that has left the zone doesn't freeze while the wind alone holds a piece up; once it has frozen, none is left up a wall.
- **STR-41** *(v0.26)*: A loose chunk's boxes fill the space its members' boxes fill, to within 2.5 cm both ways, whole windows included, with the same mass, center of mass and inertia; a hit on one loads the members it struck, by their shares of the area it touches; a chunk that splits has
  its own boxes again on both sides.
- **STR-42** *(v0.26)*: A light piece that something stops at 6 steps in a row without its moving is at rest at once; let go by the wind and stopped again, it is tried less often, down to once a second, and that is no new hit; its
  support going frees it as before. One whose turning alone is stopped falls on without turning.
- **STR-43** *(v0.26)*: Houses that wait fail in the same parts at the same steps as houses worked out every time, in wind that rises, gusts and turns and as the pressure falls; a hit, a hole, a failure, a jump of the wind or the pressure and a turn of the wind
  each end the wait at once. (A rare connection fails up to 0.1 s late: Simplifications, *v0.30*.)
- **STR-24** *(validation)*: Standard detailed houses on the EF scale's basis, in Spec 03's
  calibration stage 1 cases (random sites of the default town in its roughness with its
  trees, a random EF1–EF5 preset at its mature strength, the house within ±4·R_max of the
  track), reach each DOD at a Kaplan–Meier median 10 m open-terrain peak in DMG-16's band:
  inside the DI 2 lower–upper bounds for DOD 1–6, between the expected speed and 1.15 × the
  upper bound for DOD 7–10 (DOD 5, not represented, is reached with DOD 6). 512 houses for
  DOD 1–9; DOD 10 from 128 houses in EF5-preset passes (in the mixed sample too few reach it).
- **STR-25**: Load-path mechanics: a braced wall sends half its out-of-plane load to the
  diaphragm and an unbraced one fails by overturning at the base-moment capacity (more with a
  standing neighbor); rafter hold-downs fail by their neighborhood's mean demand; the roof
  MWFRS coefficients follow the table; siding feels no APC; a house enters in APC equilibrium;
  connection variability is deterministic per house.
- **STR-36**: Stud bending: a standing wall frame fails (all its supports at once, by bending)
  exactly when M = W·H/(8n) braced, or W·H/(2n) unbraced, exceeds MOR·S·k_sys, with W from its
  attached envelope's area-averaged net pressure; walls are framed at 16 in. on center. In an
  EF5 pass (open field, track headings 0°, 45° and 90°, 4 seeds each), a detailed standard house
  reaches DOD ≥ 7 by the time the eye arrives (peak roof wind ~196 mph, past DI 2's DOD 7
  upper bound).
- **STR-37**: Tornado roof pressures: in a tornado the external part of every roof member's net
  pressure (decks and shingles, area-averaged and local) is 1.15× its straight-line value; in the
  wind tunnel's flow it is 1×.
- **STR-38**: A light piece more than 15 m outside every detailed house of its group leaves the
  zone: the first of every 8 of a house's handed-off pieces of one member kind joins the town's
  debris field standing for 8, with its shape, mass, goods, position, velocity, orientation,
  spin sense, gust and lift roll; the other 7 end; their members are lost to the house. A piece
  within 15 m is never handed off, and a structure world outside a detail engine hands off none.
- **STR-39**: A handed-off piece joins the town's field where it would be had it been there from
  the step it was handed off: stepped through the missed detail steps with the tornado of each
  (same result as a piece launched at that step and stepped with the field), and the run is the
  same with 1 or 3 detail workers.
- **STR-40**: The detail zone takes the 12 one-story houses nearest the spot.
- **STR-45** *(v0.32)*: A sim without a detail engine, as the app's storm, takes no house into member-level detail, whatever spot
  it is given, and its run is the same as without a spot.
- **STR-08**: The structure world is deterministic: same houses and wind history → same
  failures.

## Simplifications / out of scope (slice A)

- Accepted (2026-11-26, the user): with neighbors and a track that holds the wind square to the
  ridge, a detailed house can stop short of DI 2 (median DOD 6.5 at 167 mph against 8–9; one in
  eight at DOD 4). It is a cascade the model gets right step by step: the end wall in suction
  falls, the house goes to internal suction, and the roof's net uplift drops. DI 2 averages over
  orientation; on average detailed houses match it (STR-24).
- Slice A: one house, steady straight-line wind. Slice B: the detail zone in town.
- Component-model debris (houses outside the zone) passes through detailed houses without
  colliding (debris impacts are Phase 6).
- A house that was shifted off its foundation in the component model enters unshifted.
- Wall frames are one group per panel; studs don't break individually.
- *(v0.26)* A loose chunk meets the world as a few boxes, up to 2.5 cm off its members' own shape (STR-41). Over 16 storms the detailed houses lost 5% fewer connections with this and
  the other changes of Phase 14's slice D; chance alone gives about 4%.
- *(v0.30)* Accepted (2026-12-27, the user; BL-131): a connection of a house that waits for its wind can fail late: 2 of 4,404 did in the storm looked at, siding nails, by 0.1 s. A wait
  lasts 0.25 s at most. Why the wait doesn't see them coming isn't known.
- *(v0.26)* A light piece the wind presses against something rests there, and is tried again one to four times a second, not at every step (STR-42). *(v0.31)* Wind along the wall doesn't slide it sideways, only too little push lets it down (STR-44).
- DOD 5 (house shifted off its foundation) isn't represented: the wall frames aren't tied into
  one box that could slide.
- Rigid pieces don't hit houses or pieces in other street rows (separate physics groups)
  until Phase 6.
- Light pieces fly without turbulence; they land on their own house's slab or the ground (not
  on other pieces or other slabs).

## Level 2 (Spec 14, v0.20)

A house of detail level 2 (`HouseSpec.detailLevel`, the lab's houses; the town's detail zone
uses `DETAIL.level`, 1 until Spec 14 slice D measures level 2's cost) adds Spec 14's parts as
members and connections, drawn from the house's own seed (HSE-14). Level 1 is the house above,
unchanged.
- **New member kinds:** veneer, chimney (courses), porchRoof, porchBeam, porchPost,
  groundSlab (stoop and condenser pad, fixed to grade), gutter, downspout, condenser,
  fencePost, fencePanel. Truss roofs reuse rafterPair (Fink geometry, one rigid truss each).
- **Exposed members** feel the wind at their own position: drag (posts, beam, gutters,
  downspouts, condenser, fence posts, the chimney once the house is open), the free-standing
  wall coefficient (fence panels), or the porch roof's canopy rule (Spec 14).
- **Bearing members** (veneer) put their weight on the foundation while attached, not on the
  frame; veneer feels outside pressure only, and the sheathing behind it only where it's gone.
- **Resting connections** (an unanchored condenser, a weak-class porch post) hold by friction,
  μ·m·g, without scatter; masonry joints carry their own scatter (β 0.39).
- **Porch cantilever:** see Spec 14 (ledger prying).
- The survey applies Spec 03 v2.7's rules to the new parts (veneer as siding, gutters DOD 2,
  chimney and porch DOD 4) and leaves the yard (fence, condenser, pads, stoop) out of "swept
  clean".

## Changelog

- v0.32 (2026-12-28, the user's decision): the app's storm has no detail zone; the lab and the wind tunnel keep the member model (STR-45). STR-38's and the far-piece rule's text corrected: the lab and the wind tunnel do hand far pieces off (BL-140, BL-054, parked). **Cost:** none; the app starts up to six workers fewer. Approved.
- v0.31 (2026-12-28, BL-136): a light piece against a wall's side stays up only while the wind's push carries it, and slides down when it doesn't (STR-44); before, sheets hung on walls for good once the wind had gone. **Cost:** the zone's engines 7.6% slower in the core's passage (`bench:detail`, 4.32 → 4.65 ms the slowest engine of a step, both on a busy machine), all of it in the light pieces: about a tenth more of them move, because they slide down where they used to hang, and a sliding one is swept twice a step. After the storm no difference (2.5 minutes, 12 houses: all still active either way). Looking first at what was under a piece the last time saved nothing. Approved.
- v0.30 (2026-12-27, BL-131): the rare connection that fails late while its house waits is written down as accepted. Text only: no rule, limit or figure changed. Approved.
- v0.29 (2026-12-27, Phase 14): v0.26's shortcuts are listed under Simplifications. Text only: no rule, limit or code changed. Approved.
- v0.28 (2026-12-27, Phase 14 slice F): a loose chunk's check asks the load-path solver only for what fails, and the solver keeps its working lists (STR-04). Same results. **Cost:** the zone's engines 4.8% faster. Approved.
- v0.27 (2026-12-24, Phase 14 slice D): a hit on a loose chunk's box loads every member under the area where the two touch, by its share, not only the one nearest its middle (STR-41): a chunk landing flat put its whole weight on one shingle,
  and the detailed houses lost 9% fewer connections over 16 seeds (5% now; chance is about 4%). Approved.
- v0.26 (2026-12-24, Phase 14 slice D): a loose chunk's boxes are put together (STR-41); a light piece that can't move rests at once, and none hangs in the air (STR-42);
  a house waits until something in it could fail (STR-43). Approved.
- v0.25 (2026-12-22, Phase 13 slice B): two-story homes stay out of the zone (the member model has one
  story): it takes the nearest one-story houses, and a two-story one among them fails part by part
  (Spec 22; BLDG-21). Approved.
- v0.24 (2026-12-15, Phase 11 slice D, BL-048): the detailed houses on the EF scale's basis, as
  the component model since Spec 03 v2.5 (BL-029). STR-24 measured the roof-height peak in
  strong passes over open terrain; the town model reads the 10 m open-terrain peak at town
  sites, so in the same town the detailed houses were the stronger by ~20% in speed and the
  alignment (HSE-10) couldn't pass. STR-24 now uses Spec 03's stage 1 cases and band; fastened
  connections are ×0.65 as built (above). Before (level 1, 512 houses): DOD 1–10 15–35% above
  DI 2's expected; after: every DOD in the band.
- v0.23 (2026-12-14, Phase 11 slice C part 2b): tree bodies in the structure world (Spec 15
  v1.5); their held contacts load members at full force after the 0.1 s impact.
- v0.22 (2026-12-11, Phase 11 slice P, cost): far light pieces go to the town's debris field, one
  in 8 standing for 8, caught up through the lead (STR-38, STR-39); the zone takes 12 houses
  (STR-40, the user's choice). The 30-house zone cost 54.5 ms a step against a 4 ms budget.
- v0.21 (2026-12-10): survey DOD 9 once the bathroom is down with ≥ 75% of the frames
  (Spec 03 v2.8).
- v0.20 (Phase 11 slice A): level 2 (Spec 14); resting pieces also wake when the wind would
  tip them over.
- v0.18: stud bending (STR-36) and walls framed at 16 in. on center; roof sheathing 4.9 kPa (test
  mean for its nailing) and wall sheathing 6.0 kPa (its fastener count on 16 in. studs). STR-24
  passes with them. Still open: in a neighborhood with the track square to the ridge, debris
  breaks windows on every face, the inside pressure stays near zero, and with straight-line
  (ASCE 7) roof pressures the rafters reach ~75% at 167 mph (DOD 4 on 5 of 8 seeds); tornado-
  like vortices load roofs 1.4–2.8× more than straight-line wind (Haan, Sarkar & Gallus 2010),
  which the detailed model doesn't have yet.
- v0.19: tornado roof pressures ×1.15 (STR-37); the 2–3× in the v0.18 note includes the pressure
  drop, which the model already has, so the aerodynamic part is the ~13% above. STR-24 and STR-36
  pass. The neighborhood EF5 case (track square to the ridge, 167 mph): DOD 4/7/4/4/6/4/9/4 →
  8/6/6/6/9/7/4/10. Found by the user: in an EF5
  pass the detailed house stayed at DOD 4 at 196 mph when the track ran straight at it, the wind
  square to the ridge: the roof had little uplift with a leeward opening, and walls failed only
  at their connections. At 196 mph a windward wall carries ~5 kPa, enough to break 2×4 studs.
- v0.17: the structure lab moved to Spec 13 (the lab on the real sim, approved 2026-11-25).
  STR-21 to STR-23 are now LAB-05, LAB-07 and LAB-02; STR-08 is about the structure world, which
  the unit tests drive through a test bench (`tests/harness/benchHouse.ts`) instead of the lab.
  Connection loads are kept per step for the member inspector (LAB-09).
- v0.16: light pieces held still by something other than the ground (rubble, a wall, a slab
  edge) come to rest (STR-35). Profiled 2–4·R_max behind an EF4: light pieces were 80% of the
  detail cost (10.5 of 13.3 ms per house-step), ~515 per house still stepped and only 8 resting.
  The light-piece model can't slide a piece along anything but the floor: one on rubble or
  against a wall was put back every step and gathered phantom speed (up to 20 m/s while not
  moving). After (same run, 10 houses): behind the tornado 12.8 → 8.1 ms per house-step (−36%);
  pieces the wind can lift now leave instead of staying stuck. Open: real sliding along rubble
  and walls for light pieces.

- v0.15: no detail pieces left in mid-air (user report: debris floating long after the tornado
  had passed). Three causes: (1) once the last house left the zone the sim sent no more detail
  steps, so houses still settling were never stepped again and their pieces stayed wherever they
  were, in flight included (every house of an EF4 pass had 150–740 pieces moving then); houses
  now get steps until they freeze (STR-34). (2) Rubble is a fixed body, and Rapier never wakes a
  fixed body when what is under it goes: rubble on a town house's roof stayed up when that roof
  blew off (6 pieces at 3.6–5 m in an EF4 pass). Rubble now wakes when its support goes (a stand-in
  change at once, anything else within 0.25 s) (STR-32). (3) The 20 s settle timeout froze a house
  with pieces still flying or toppling; past the timeout a house now freezes only once every
  piece has been down and creeping for 1 s (STR-33). Zone exit (6·R_max) unchanged; see the
  decision below.

- v0.14: detail steps can carry launches (`DetailStep.launches`, Spec 12): the listed members of a
  house become one free body at a point with a velocity, through the same body-making code as
  members torn loose, with their contacts counting at once; an entering house may name its
  physics group (default: its street row).
- v0.13: roof follow-through (STR-31): the along-ridge roof suction zones are measured from the
  standing roof's windward edge, not the original gable. Before, once the windward part of a
  roof was gone the rest sat in the mild −0.3 zone and stayed up ~30 mph longer than DI 2 says
  (DOD 6 → DOD 7: 122 → 132 mph); walls, braced by whatever roof remained, stood with it.

- v0.12: wall-to-sill nailing at its mean ultimate (6.5 kN/m, was 4 kN/m, a design-level value),
  at the user's request to make detailed and town houses look alike. Before, a wall frame tore
  off its sill under roof uplift before the roof's toe-nails let go, and the whole house came
  down in one step (DOD 7 at ~97 mph in some houses). Validation (STR-24, 128 houses) now:
  DOD 1–6 within 5%, DOD 9 +3%, DOD 10 −1%, but DOD 7 +20% and DOD 8 +11% (outside ±10%):
  walls only lose their bracing as the rest of the roof comes off, which the detail model
  spreads over ~30 mph (DI 2: ~10 mph). Wall base moment (1.3–2.5 kN·m/m) makes no difference.
  Open: how fast the rest of a roof follows once part of it is gone. Light pieces hit and stop
  at the houses around the zone (Spec 10 v0.6–v0.9); glass breaks by impact (Spec 10 IMP-21);
  soft CCD on loose pieces; fixed shapes in one collision group.

- v0.11: detail zone performance at the user's request (keep the detail, make it faster):
  Rapier SIMD build, body-frame wind on rigid pieces, resting rubble, entry spread over steps,
  a physics world per street row run on several workers (STR-26–30). Pieces no longer hit
  houses in other street rows until Phase 6. STR-24 now uses 128 houses: with 64 a DOD's median
  moved ~±5% between runs that differ only in rounding (chaotic tumbling), enough to cross the
  limit (DOD 7: +5% → +11% from rounding alone; +6% on 128).
- v0.10: no detail spot by default; the user picks one. With the default spot on the town
  center, every run tore 30 detailed houses apart at the start and played in slow motion.
- v0.9: slice C, validation against DI 2 in tornado passes (STR-24, STR-25). Physics added
  or fixed while validating: ASCE 7 MWFRS roof pressures; ceiling-joist toe-nails; gable bottom
  plate nailed along its length, braced through the roof diaphragm; code anchor-bolt spacing;
  sill plates as their own members; vinyl siding with a vented cavity; diaphragm bracing and
  overturning of unbraced walls, with neighbor and corner bracing; free-standing loads on an
  opened house's exterior walls and drag on exposed framing; interior shelter and box action;
  roof load sharing between rafters; house-wide and per-connection variability. Fixed: houses
  started with the full tornado pressure deficit as an instant APC push (popped ceilings at
  ~50 mph); an end wall counted as braced by the gable sitting on it. DOD 5 dropped from the
  survey (frames can't slide as one box). Calibrated within published ranges: shingles 1.8 kPa,
  siding 0.4 kPa, rafter toe-nails 2.5 kN; interior box share and wall base moment.

- v0.8: lab house count (1–12, STR-23) at the user's request, with a measured cost limit.

- v0.7: tornado pass in the lab (STR-21, STR-22), at the user's request: a preset tornado
  crosses the lab house on a chosen track, with the detail zone's wind and pressure deficit.

- v0.6: slice B written and approved: shared world, zone selection, hand-off, tornado wind
  and APC, calm skip, survey, worker with bounded lead (STR-13–19). Revised the same day after
  profiling: 120 houses torn apart at once left ~50,000 pieces (240 ms per step vs 16 ms);
  the user chose detail around a spot they pick (30 houses); light pieces move to the
  Spec 04 model after tearing free (STR-20).

- v0.5 (cont.): wall sheets are notched around openings (L/U-shaped, as builders cut them)
  instead of leaving seams and slivers at opening edges; casing; corner framing fixed (frames
  overlapped at corners); slab sized to the walls. Physics fixes after the user saw debris
  dancing at zero wind and flickering on the ground: colliders shrank 5 mm through the
  thickness too (12 mm sheets collided 4 mm thick), collider mass came from the unshrunk
  volume (thin parts 1/3 too light), no rotational drag, and every resting piece was woken
  each step so none ever slept.
- v0.5: real floor plan (garage, living room, kitchen, hallway, three bedrooms, bathroom,
  walk-in closet) with interior doors; front and back doors; framed rough openings cut
  through studs and sheathing; drywall on the inside of exterior walls; glass that shatters into shards (STR-11, STR-12), all after
  user review. Fixed: panes and the garage door could only fail outward (their connections
  treated inward pressure as bearing on the frame), which hid the classic windward failures; loose drywall (wall and ceiling) had no air drag
  and fell like a brick, now it flies as a plate.
- v0.4: in-flight breakup by inertial relief (STR-10), after the user saw large chunks fly
  off intact; before, flying groups only broke on impact.
- v0.3: triangular gable sheathing, ceiling drywall, eave fascia (user review).
- v0.2: shingles, gable ends, ceiling joists with ceiling mass, interior walls (user review);
  local vs area-averaged pressures (STR-09).
- v0.1: slice A written and approved.
