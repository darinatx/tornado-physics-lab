# Spec 04 — Debris

Status: Approved (v3.25) — flight, landing, re-lofting; heavy pieces as rigid bodies; hits on houses per Spec 10; v3.0–v3.5: lofting into the storm, paper and insulation, wetted by the storm's rain, carried by turbulence with memory (Phase 12)

## Purpose

Turn failed building parts into flying pieces with real mass, size and aerodynamics, so you
can see what a tornado does with roofs and walls, and so Phase 4 can compute what those pieces
hit and how hard.

## Model

### Piece types

Every piece is one real object with realistic size and mass. Three aerodynamic families,
following the debris classes in the wind-engineering literature (Wills, Lee & Wyatt 2002;
Tachikawa 1983):

| Kind | Family | Size (m) | Mass (kg) | C_D·A (m²) | C_L·A (m²) | Source part |
|---|---|---|---|---|---|---|
| Shingle | sheet | 1.0 × 0.33 × 0.005 | 1.0 | 0.23 | 0.066 | roof covering |
| Siding strip | sheet | 3.8 × 0.25 × 0.003 | 1.5 | 0.67 | 0.19 | siding, walls |
| OSB sheathing | sheet | 2.4 × 1.2 × 0.012 | 16 | 2.0 | 0.58 | roof deck, roof, walls |
| Garage door panel | sheet | 2.4 × 0.55 × 0.04 | 12 | 0.92 | 0.26 | garage door |
| Rafter (2×6) | rod | 3.6 × 0.14 × 0.04 | 8 | 0.35 | 0 | roof structure |
| Stud (2×4) | rod | 2.4 × 0.09 × 0.04 | 4.5 | 0.15 | 0 | walls |
| Glass shard | compact | 0.15 × 0.15 × 0.005 | 0.25 | 0.018 | 0 | windows |
| Wall chunk | compact | 0.5 × 0.5 × 0.15 | 18 | 0.2 | 0 | walls, slab |

C_D·A for sheets and rods is averaged over random tumbling: 0.7 × length × width (about 0.64
of the plan-view area times C_D ≈ 1.1). Compact pieces use 0.8 × face area. Sheets autorotate,
which gives them lift, C_L·A = 0.2 × length × width (C_L ≈ 0.3, tumble-averaged), at right
angles to the relative wind with a random spin sense.

### Flight

```
v_rel = w(x) − v                          w from windAt (Spec 01)
F = ½ρ·(C_D·A)·|v_rel|·v_rel             drag
  + ½ρ·(C_L·A)·|v_rel|²·ê_L              lift (sheets), ê_L ⟂ v_rel
  + m·g                                   gravity
```

Integration is semi-implicit in the drag term, so it stays stable even for light, draggy
pieces like shingles at the physics step:

```
k = ½ρ·(C_D·A)·|v_rel| / m
v' = (v + dt·(g + F_lift/m + k·w)) / (1 + k·dt)
x' = x + v'·dt
```

The spin rate is ω ≈ 0.6·|v_rel| / L for sheets, 0.4·|v_rel| / L for rods and 0.3·|v_rel| / L
for compact pieces (Tachikawa's autorotation measurements). It drives the visual tumbling.

### Turbulent dispersion

The wind field (Spec 01) is a smooth mean flow, so every piece from one house would follow the
same streamlines and land on one line. Real near-ground wind gusts by 20% (open), 30%
(suburban) or 40% (urban) of its mean speed (over a roughness field, read at the piece's local
z₀, Spec 17). Each flying or sliding piece therefore feels its
own gust, a first-order random process (Ornstein–Uhlenbeck) with that intensity, a 2 s
correlation time and half the intensity vertically, using the pool's seeded RNG. Tumbling
sheets also get a random lift roll of up to ±90° about the relative wind, since their spin
axis has no preferred orientation, so their lift pushes sideways as well as up. Together these
fan a house's debris out downwind instead of leaving a thin streak.

*(v3.12, BL-090)* The wind a piece feels, gust and all, is at most **1.5 times** the field's wind there; a draw that would take
it past that is shrunk to fit. The random process alone has no upper bound: a gust at three times its usual size put twigs at 155 m/s
and a shingle at 173, where the strongest wind measured near the ground is about 135. The field's wind is a 3-second gust
already (Spec 01), and only shorter gusts exceed that, by 10–20% over open land and more among buildings, so 1.5 is
generous. It trims about 1 draw in 100 and leaves the spread of the debris as it was (median and 90th percentile
distances within 7%, the scatter between runs).

### Ground

- Pieces never go below the ground: contact is at the piece's lowest corner given its size
  and current tilt, not its center, so a tumbling 4 m panel doesn't sink in. On landing they bounce a little (restitution 0.2) and
  lose horizontal speed to sliding friction (μ_k = 0.5).
- Landed debris snags on grass, crops, fences and other debris, so it takes more to start it
  moving than to keep it moving: a resting piece holds unless drag beats μ_s·(m·g − F_up)
  with μ_s = 1.2. It lifts off again when the upward aerodynamic force F_up beats its weight.
  A sliding piece comes to rest once it's slow and the holding force can keep it.
- **Drag on the ground.** A piece lying or sliding on the ground is pushed by the area its box
  actually shows the wind (its projection across the flow, C_D 1.2), plus skin friction on its
  top face (C_f 0.05 × length × width); never more than its tumbling average. A wall panel or
  sheet lying flat shows the wind only its edge; a 2×4 lying end-on, only its end. (Airborne
  pieces keep the tumble-averaged drag.)
- **Lift on the ground.** A sheet lying or sliding on the ground gets suction lift over its
  top face, ½ρ·(C_L·A)·|v_rel,h|², always upward (as in the resting rule), whichever way it
  would tumble in the air. When that lifts it clear, the wind has got under its leading edge,
  which pitches it nose-up: it leaves the ground tumbling in the sense that gives upward lift
  (spin +1; the initial angle of attack sets an autorotating plate's spin, Tachikawa 1983). A
  piece on the ground feels the wind 0.2 m above the ground (above a slab top on a slab), like
  resting pieces; the wind at its own few-millimetre height would be the profile's floor value.
- **Rough ground.** Real ground isn't flat: clods, furrows, grass tufts, ruts, curbs and other
  debris. A sliding piece runs over a bump with probability 1 − e^(−d/λ_b) over a slide of
  distance d (bump spacing λ_b = 1 m open, 1.5 m suburban, 2 m urban; over a roughness field,
  read at the piece's local z₀, Spec 17). Each bump is a ramp of
  slope tan θ drawn uniformly from 0 to 0.4 (up to ~22°). The piece is deflected along it: it
  keeps the speed along the ramp and loses the part into it (no rebound), so
  v_up = v_h·cos θ·sin θ and v_h → v_h·cos²θ; a piece longer than a bump (1 m) pivots over it
  on its trailing edge, so its center rises at half that rate. Its leading edge rides up first, so it leaves
  nose-up, tumbling in the upward-lift sense (spin +1), as on any lift-off from the ground.
  Bumps both slow sliding debris (like extra friction) and hop it into the wind: if the wind
  can carry it, it flies on; otherwise it lands again. The same applies to light pieces from
  detailed houses (Spec 09), with a per-house seeded RNG.
- **Tumbling starts clear of the ground.** A piece only autorotates once its lowest point is
  half its own length above the ground: rotation needs room, and close to the ground a plate
  rides on the air under it. A short hop over a bump keeps the piece's attitude instead of
  spinning it through a big angle and snapping it flat on landing ("flapping").
- **Snagging:** light pieces (shingles, siding) can be pushed along by even moderate
  ground-level wind, and in reality they travel until they catch on a fence, crop row, shrub
  or other debris. A sliding piece snags with probability 1 − e^(−d/λ) over a slide of
  distance d, with mean free path λ = 30 m (open), 15 m (suburban), 8 m (urban; over a roughness
  field, read at the piece's local z₀, Spec 17). A snagged
  piece is pinned against its obstacle by the wind: it's released only when the wind swings
  around to pull it back the way it came (and drag beats the holding friction), or when the
  wind lifts it over. A passing tornado's wind turns about 180°, so pinned debris moves in
  short hops rather than riding along with the vortex.
- **Debris field:** resting pieces more than 3·R_max from the tornado can't be moved by the
  ground-level wind there, so they move to a permanent debris field: drawn, never simulated
  again, and never recycled (up to 150,000 pieces). Each piece is drawn once: drawing settled
  pieces as several copies (tried first) made one landing piece look like several; the
  component rubble supplies the real density instead. This keeps the whole damage path's debris
  visible while freeing the active pool.
  Resting pieces are re-checked at 30 Hz, and only within 6·R_max of the tornado.

### Spawning from components (Phase 4)

Each failed component releases pieces shaped and placed like itself, so what leaves the
house is what you saw fail:

| Component | Released as |
|---|---|
| Siding on a wall panel | 1 siding strip torn off that panel's face (stands for ~12) |
| Roof covering section | 2 shingles from that section |
| Roof deck section | one sheet the size of the section (deck + covering), 10 kg/m² |
| Roof bay | one roof panel per slope with its sections' size and pitch, 18 kg/m², or 2 bare rafters per slope if the deck was already gone |
| Window pane | 2 glass shards at the pane |
| Garage door | one door panel, 12 kg/m² |
| Wall panel | one wall panel of its size, 25 kg/m², tipping in its fall direction |
| Partition | 2 studs and 2 wall chunks (shards: 10 studs, 5 chunks), and the wall itself as panels of at most 4 m where it stood, tipping over in the wind's direction (v2.4) |
| Core room | 2 studs and 3 chunks, and its four walls as panels, tipping over in the wind's direction (v2.4) |
| Slab swept | 4 studs and 6 chunks; everything lying on the slab is carried off (v2.3) |

Pieces with house-specific sizes compute drag and lift from their own dimensions (same
formulas as the table above).

**Launch:** a roof section or deck panel that fails in uplift (not one that collapsed because a
bearing wall fell) leaves moving: upward at √(2·a·0.5 m) with a = net uplift force / mass, and
downwind at 0.3 × the wind's horizontal speed. It tears away and tumbles into the storm.

**Rubble:** if the wind at the moment of failure can neither lift a piece nor overcome its
holding friction (and it isn't a launched roof piece), it doesn't fly: it drops beside or onto the house (a wall panel falls flat
in its fall direction; roof pieces land on the slab) and goes straight into the debris field.
That's where much of a destroyed house's material ends up. If the active pool is completely
full of flying pieces, a component piece is placed as rubble rather than dropped. Heavy pieces
(v2.4) are never placed: they fall from where the component stood (see Heavy pieces).

**Mass bookkeeping:** every component has a mass, and each house's failed mass is split into
rubble, ground debris, flying debris and lofted debris.

### Far from the core (v2.2)

A flying piece more than `farStepRmax` (1.5) core radii from the tornado's center is advanced on
every other debris step (30 Hz), by the time since it last was; on alternate steps by its id, so
half of them are stepped each time. The wind out there changes over seconds, not tenths. A piece
that comes nearer is stepped every step again.

Decision: at the light-debris peak of an EF5 (~3,000 flying pieces, 83% of the sim's compute),
96% of the flying pieces are beyond 1.5 core radii.

*(v3.17)* **A slow one near the core too:** below `slowStep` (7.5 m/s) a loose piece moves at most 0.25 m in two steps, wherever it is, less than the size of what it could meet, and its path is
checked against buildings as one stretch as always. In an EF4 over the mixed town half of the loose pieces are that slow: sliding, stopped by a wall, or just let go. Once it is
faster it is stepped every step again, a 1/30 s later at most. Heavy pieces aren't in this: their engine has its own steps.
**Cost:** one comparison a piece; it saves about 15% of the loose pieces' steps in that scene.

### Heavy pieces are rigid bodies (v2.0)

A piece of at least **40 kg** that stands for one real object (a wall panel, roof section, deck
section, garage door, a heavy chunk) doesn't use the point model above. It is a rigid box of its
own dimensions in the **heavy-debris world**, a physics world (Rapier) stepped with the debris
step on the sim thread, the same treatment the detail zone gives its members above 40 kg
(Spec 09):

- **Wind:** the plate force on the box's face at its own position and velocity, with rotational
  drag (Spec 09's loose-member aerodynamics, `rigidAero`), from the mean wind at its center.
- **What it meets:** the ground, every slab, the standing walls, roof sections and gables of
  the houses near it (Spec 10's town colliders, with holes at broken windows and doors; a
  detailed house as its stand-in), and the other heavy pieces: it lands, slides, catches,
  leans and stacks with contact friction 0.6. Light pieces don't meet it.
- **Its own house:** it starts where the component was, with the launch velocity above, and
  falls from there (v2.4: never placed where it would land). A wall panel or garage door tips
  about its base edge in its fall direction, its top edge starting at 1.5 m/s; a roof piece
  whose bearing wall fell drops from the roof. For its first 0.5 s it passes the walls and roof of its own house
  that it overlaps when made (it is tearing away from them), and only while it still overlaps
  them and keeps tearing away (v2.8): the overlap is taken where it was made, before it moves,
  and a surface its center comes back toward (2 cm closer than it has been) stops it from then
  on. The rest of its house and its own slab stop it from the start.
- **Hits:** contact with a house's wall, roof or gable is an impact on that surface (Spec 10),
  with the body's mass and the normal speed from the contact impulse, at most what its own speed changed by
  (Spec 10 v0.25), ignoring the source house for the first 0.5 s and resting contact.
- **Snagging (v2.4):** a body sliding on the ground (not a slab) catches on a fence, tree,
  shrub, curb or other debris as light pieces do: with probability 1 − e^(−d/λ) over a slide of
  d, λ = 30 m open, 15 m suburban, 8 m urban (each body's distances drawn from its own seeded
  stream). A snag stops its horizontal motion into the obstacle and pins it there: it moves
  again only away from it (the wind swung round), or once it is lifted 0.5 m clear (over it).
- **Round pieces (v3.25, Spec 25):** a loose grain bin is a body of its own shape, a 16-sided hull with a bin's inertia, wind areas and roof lift, and it rolls. Every other piece is a box as before.
- **Poles and vehicles (v3.11, Spec 23):** a broken power pole is a heavy piece like a snapped tree's stem
  (kind `utilityPole`: a long hinged body, then a loose one). A parked vehicle the wind moves or something
  hits is a body with its own mass, friction and aerodynamics; parked ones in a moving body's way are solid
  and asleep. Spec 23 says when each starts and stops.
- **Rest:** a body still (below 0.1 m/s and 0.1 rad/s) for 0.5 s that the wind can't move is
  put to sleep (the detail zone's rubble rule: the wind would keep nudging it awake). It stays
  put until the wind on it could lift it or push it past friction (μ 0.6), then wakes. A body
  still for 0.5 s where friction alone wouldn't hold it (against a house, on a snag, on a pile)
  is in equilibrium with what holds it: it sleeps too, holding the horizontal wind force it
  came to rest in, and wakes when that force changes by 10% of itself in size or direction, or
  when a house it rests on changes (v2.15; Spec 15 decision 22). At a typed building,
  one with its lowest point more than 0.5 m over any floor retires only once the wind's force on it is
  under a quarter of its weight: until then the wind may be all that carries it, against a wall
  or a ceiling. It wakes then, and if its middle is past the building's edge, gusts pull it off with 0.3 of its weight, for 3 s
  after the wind has dropped (the wind here is the mean one, and a wall's suction swings by more than
  its mean); what they can't move may rest there (v3.10; Spec 22, BLDG-28). It is
  retired into the permanent debris field where it lies once it has slept 2 s and the tornado
  has passed it (behind the center, beyond 1.5·R_max), or the tornado is beyond
  `settleRangeRmax`·R_max; at most 400 bodies at once (past that the longest-resting sleepers
  retire, then the slowest pieces on the ground; never a moving vehicle, v3.11, or a piece that touches nothing, v3.12, or only things to one side of its middle: it is
  sliding or tipping off them, v3.13; nor one just lifted out of a slab it was in, in that step (trees go as before), v3.13). A piece tilted more
  than 6° off every face it can lie on, with only the ground touching it, isn't at rest, however slowly it moves: it is falling over, or
  leaning on the wind, and retires only once it is flat or propped (v3.11 for flat pieces, v3.13 for all). What props it touches it more than 5 cm above its
  lowest point *(v3.13, BL-096)*: a slab or a floor under its low edge doesn't, no more than the ground does. A sleeping body keeps only the houses it lies on or against as colliders.
- **Nothing hangs where a house part was** *(v3.8, BL-080; typed buildings: Spec 22, BLDG-23)*: when a
  house's roof section, wall, garage door, gable or upper floor goes, the sleeping bodies in contact
  with it wake with their still time at zero (or they would be put back to sleep before they fell).
  A body retired to the permanent field is noted under every roof section, wall and gable of a house
  it is on or against (its box within 0.15 m; one lying on other debris over a roof counts as on that
  roof, and a leaning tree by its stem), and goes back to the heavy world where it lies when one of
  them fails, or if one failed in the lag while it was being retired. When the house shifts, the notes
  of what it carries follow, and a retired body that leaned on it and stayed goes back to the heavy
  world. *(v3.13, BL-096)* A two-story home's upper floor counts for what lies on its edge too, its middle outside; what leans
  on a house's eaves, clear of its walls, goes back when the house starts to slide; and a body retired into a full pool, moved on at
  once to make room, is noted like any other.
- **Nor where another heavy piece was** *(v3.12, BL-085)*: a body retired off the floor or tilted is noted under each heavy
  body it lies on or against (their boxes within 0.15 m; a fallen tree by its stem and its crown as drawn), with the place on that one
  where it lies. Once that place has moved 0.15 m, by a move or a turn, or that body is swept, the retired one goes back to the
  heavy world where it lies. A body that retires lies still and its notes end; if it is handed back, what lies on it is noted
  again. A piece caught in the crown of a tree that still stands or leans stays there: the tree holds it. What sleeps against
  each other retires together, or not yet: one taken alone would leave the rest to fall through where it lay (looked at every
  8th step; in a full world a sleeper takes its pile along). A mobile home's body that breaks up drops what lay on it, and one
  that slides takes a pile along as a pile (v3.13; Spec 22, BLDG-26).
  **Cost:** only a retired body that something holds up is looked for again, in a grid of 16 m cells by how far each reaches; a scan of
  all of them cost 3 ms a step in the mixed town, the grid 0.1.
- **Stepping:** Rapier's soft CCD reaches past how far each body can move in a step, spin
  included (as the detail zone's loose bodies); 4 solver iterations. A body that moves more than half its thickness a step
  has full CCD too (a sweep to its first contact), *(v3.16)* from 40 m/s. Below that soft CCD, which looks at least twice as far ahead as
  the body moves, stops it, and its center's path is checked at every building after the step (at typed ones since v3.12, BL-088, below 15 m/s;
  Spec 22, BLDG-12): one that got across is set back. By a parked vehicle the sweep stays at any speed: a piece pressed into one would push it out.
- **What is in the world** *(v3.16)*: a building is up to several hundred colliders, one per wall bay, roof cell and floor, and the library pays for each
  every step, near anything or not. A part is in the world only while a body could reach it before the next look: every second step, and at once for
  a new body, one that woke, and one that was hit and may go farther than was reckoned with. A body's reach is its farthest point, any way it turns (a tree: its
  stem's box and half its crown), 1 m, and three steps at its speed. A part goes out again 20 steps after the last body near it. All of a building that slides stays in.
  A parked vehicle that may be hit counts as a body here: with the wall beside it missing it was pushed on instead of held.
  **Cost** (with the sweeps above, the EF4 pass over the mixed town): the engine's step 4.95 → 4.2 ms, at about the same number of bodies. Of some 17,000 colliders 11,000 are out at a time;
  finding out which costs 0.1 ms.
- **Bookkeeping:** it is a piece like any other (mass ledger, rendering, pass-through checks);
  the point model skips it while it is rigid.
- **Swept slab (v2.3):** when a town house's slab is swept (DOD 10), what lies on it is carried
  off (counted as swept mass). From v2.4 heavy pieces lying on it are first woken and given 2 s
  (walls still toppling and pieces still moving settle, and the wind gets its chance); those
  still lying on it then are carried off. What is carried off: its own rubble, any house's pieces lying there in the permanent
  debris field (retired heavy ones included), heavy pieces at rest or creeping on it (below
  3 m/s) in the heavy world, and its own heavy pieces still falling or sliding over its slab
  (any speed, below its roof's top), including those that failed in the same step as the sweep. Light pieces still in the active pool are left to the point
  model, which re-checks resting pieces against the wind. "On it" is the slab's footprint and below 1.5 m above its top, as
  Spec 09's DOD 10 survey. Heavy pieces moving faster are left to the wind.

**Where it runs (v2.1):** the heavy-debris world runs in a Web Worker in the app (in-process in
tests and tools), beside the sim, like the detail zone (Spec 09). Each debris step the sim
sends it the step's tornado, the new heavy pieces (dimensions, mass, pose, velocity, house) and
the houses whose state changed since it last sent them (Spec 10's town states; a detailed house
as its stand-in); the engine keeps its own copies of the houses. It returns each moving piece's
pose and velocity, which pieces came to rest, woke or were retired, and the hits on houses. The
sim applies a step's results **8 debris steps (0.13 s) after it**, whatever the worker's timing,
and never runs further ahead than that (it slows down instead): a new heavy piece stays where it
appeared for 0.13 s, then moves, always 0.13 s behind; its hits damage houses 0.13 s late. Same
seed and inputs → same results in-process, in a worker, or lagging by a varying amount.

Decisions:
- **Heavy pieces fall where they stood, and snag (v2.4):** at the user's report that walls
  vanished or reappeared flat on the ground: failed walls were placed straight where they
  would land (a point-model shortcut). As rigid bodies they can tip over instead. Snagging is
  the point model's rule for sliding debris; the heavy world's ground was a flat plane with
  nothing to catch on.
- **No suction lift on heavy pieces lying flat (v2.4, the user's choice):** tried with the point
  model's sheet rule (C_L·A = 0.2·L·W at the 0.2 m wind, at the upwind quarter, only on
  contact). It tipped panels into the wind in EF3+ winds and they flew with the storm: in the
  alignment patch 3% of failed mass within 5 m and 58% of heavy mass still moving at the end,
  even with snagging; an EF5 grew to ~4,500 moving bodies, about twice the cost at the peak.
  The flight is likely physical (wind-borne debris studies, e.g. Wills et al. 2002, put loose
  panels' flight threshold lower still), but the detailed houses' loose members lack it too.
  The user chose rubble near houses and speed. Without it a panel lying flat gets no lift
  (zero angle of attack), so the swept slab's carry-off after 2 s remains.
- **Its own house lets it go only while it tears away (v2.8, BL-001):** the grace exists so a
  piece made inside the surfaces it tore from isn't caught by them; it never meant a piece could
  move into a standing part of its own house. The overlap was found after its first step, with
  every own surface passed meanwhile, so a fast roof section slid 0.2 m into the next bay's
  standing slope, kept it, and crossed it over the ridge (IMP-01). Taken before it moves, and
  dropped for a surface it heads back toward, the grace can't carry its center through anything
  still standing, whatever the damage sequence. The center's distance to the surface is the test
  (cheap, one point projection per overlapped surface for 0.5 s); a penetration depth wouldn't
  do: a sheet sliding edgewise along a coplanar section keeps the same depth.
- **A swept slab takes heavy pieces too (v2.3):** since v2.0 heavy rubble left the rubble list
  the sweep clears, so EF5 slabs rated DOD 10 kept their wall panels and roof sections. A flat
  panel on a slab shows the wind little area, and the 400-body cap retires sleepers to the
  permanent field, so the wind alone leaves them there. The sweep's threshold is the load that
  carries the house's last contents off (Spec 03), so it carries off what lies on the slab too.
  The engine does it the step it learns of the sweep; pieces it retired in the lag before that
  are caught as their results arrive, so nothing depends on timing. Its own pieces still coming
  down over it go too: they are what is left of the house the sweep load acts on (before, 5
  panels torn off in the last 0.2 s before a sweep landed on 3 of 25 swept slabs in an EF5).
- **A worker, with a fixed lag:** the heavy world was up to ~65% of the sim's compute late in an
  EF5 (≈2,000 moving bodies), all on the thread that also draws. The lag keeps the run
  deterministic (the detail zone's mechanism); 0.13 s leaves room for 4× sim speed at 60 frames
  a second.
- **Same physics for heavy debris in both house models.** The paired comparison (Phase 6) showed
  destroyed town houses leaving ~1% of their material within 5 m against 20–48% for detailed
  ones: as points, 300 kg wall panels slid and skimmed with the tornado for ~1.3 km. A box with
  real contacts digs a corner, rests on other rubble, and catches on slabs and walls, as the
  detail zone's members do. 40 kg is the detail zone's own cutoff (DETAIL.lightKg).
- **On the sim thread, stepped with the debris step:** deterministic with no worker lag.
  Cost (EF4 through the default town, headless): ~1.2 ms per debris step at the peak (~900
  bodies, most of them flying); the sim's own compute rises from ~3.3 to ~5.6 s per 20 s of
  sim at the worst point. Without retirement, bodies piled up to 7,000 (4× the compute).
- **Mean wind, no gust model:** as for detailed members; gusts matter for light pieces.

### Spawning (Phase 3 representative sets)

When a part fails (Spec 03), it releases a representative set of pieces from where that part
is: the roof at roof height, walls between the ground and the eaves, windows on their face.
Each spawned piece stands for `represents` real objects, so totals stay physical (Phase 4 uses
this to compute hit rates).

| Part | Spawned |
|---|---|
| Siding & trim | 3 siding strips |
| Roof covering | 8 shingles |
| Windows (per face) | 4 glass shards |
| Garage door | 4 panels |
| Roof deck | 4 OSB sheets |
| Roof structure | 6 rafters, 6 OSB sheets, 6 shingles |
| Exterior walls | 6 studs, 4 siding strips, 3 OSB sheets |
| Most walls | 6 studs, 4 wall chunks |
| All walls | 6 studs, 4 wall chunks |
| Remaining structure | 4 studs, 6 wall chunks |

Pieces start at rest; the local wind picks them up.

### Tree debris (v2.13)

Trees (Spec 15 v1.2) shed and drop pieces of their own wood, with the tree as their source (an
id below every house's, −2 − its index): a **twig** (leafy spray, rod, 0.8 × 0.3 × 0.02 m,
0.3 kg) and a **branch** (rod, 25–75 mm × 2–4 m, green wood), one representative piece each
per tree; a **tree top** and a **fallen tree**, heavy bodies of two boxes (stem and crown) with
plate drag on the stem's faces and three orthogonal crown plates of its porous drag area; a
fallen tree hinged at its root plate. A fallen tree whose fall reaches no house or slab is laid
straight into the permanent debris field. All count in the mass ledger (DEB-16).

### A house that shifts slides, and moves what it meets (v2.14; v3.9)

When a house's anchorage fails it slides 2 m downwind off its foundation (Spec 03, DOD 5). Until v3.9
it jumped there in one step, and what lay on it or in its way was moved by a rule. In the heavy world
the rule was contact, in the sim (for the 8 steps before the engine's poses arrive) geometry; they
disagreed for trees and for pieces in flight, and a piece then jumped through a wall when the engine's
pose came in (BL-032).

- **The slide:** 2 m in `SLIDE.time` = 1.5 s, half speeding up and half slowing down (3.6 m/s², 2.7 m/s at
  most). The slab stays.
- **One clock:** the heavy engine starts the slide in the step it learns of it; the sim's house starts
  `HEAVY.lagSteps` steps later, as that step's poses arrive. Engine and sim have the house in the same
  place at every step they compare, so nothing is guessed.
- **Heavy pieces:** the house's walls, roof and gables (not its slab) ride a kinematic body, so contact
  carries what lies on the roof (3.6 m/s² is under friction's 0.5 g), pushes what stands in the way and
  lets go of the rest, and a wall hits at its own speed. A ground snag lets go of a body the house pushes. A
  heavy piece already in the permanent field that lies on the house, against it or within its path goes
  back to the heavy world when the anchorage fails, and none retires there while a house slides at it. A
  piece torn off a sliding house starts where the engine has the house, and the sim's copy goes along
  with the house until its first pose arrives.
- **Light pieces** in motion meet the walls at the speed between them. One at rest (settled ones too)
  that a wall reaches, or that is stuck in the house or lies on its upper floor, rides along with it
  until it stops; pushed over the slab's edge it drops to the ground, and onto the slab it rises (as does
  one stuck in a wall from outside, its middle low over the ground).
- **An uprooted tree** in its way is torn off the last roots its hinge stands for (Spec 15) just before
  they meet, and is pushed or carried along like any body. A hinge that can't give, against a house that
  can't stop, threw a stem at 10⁵ m/s and hung the engine.

Mobile homes slide 1.2 m off their piers in one step still, by the rule (Spec 22 v1.7): 488 of
them in eight violent passes over the park moved nothing through a wall.

**Cost.** A moved body per sliding house in the engine, and a look at the pieces at rest in the squares of ground round it when an
anchorage fails (v3.23), then only at what lies within reach; the colliders are built once per slide, not per step. The
house is redrawn, and sent to the view (0.07 ms), each step it moves. A house carries its slide's fields from
the start, empty: adding and deleting them as it slid made its object slow to read everywhere, and the town
pass 18% slower. Measured in the phase doc.

### Pieces handed in from the detail zone (v2.12)

The detail zone hands far light pieces to this field (Spec 09 v0.22) with their full state as of
an earlier detail step (its results are read 0.25 s behind). The field steps such a piece by
itself, every 1/60 s, from that step up to now, with the tornado as it was at each step (the
same flight, ground, snag, bump and house-hit rules as a piece in the regular step; far pieces'
every-other-step rule doesn't apply while catching up), then it joins the pool like a new spawn
(the cap's rules apply; a skipped one is counted). A piece that is lofted, leaves the map or
lodges while catching up is handled as in a regular step. Pieces are handed in in a fixed
order (step, house, then position), so the draws don't depend on worker timing.

### Budget

At most 3,000 pieces are simulated at once. When the pool is full, the oldest resting piece is
frozen in place into the debris field (never erased); if every piece is airborne, the new
spawn is skipped and counted. Pieces leaving
the 12 km map are removed.

**Lofted into the storm:** the core updraft (30 m/s by default) exceeds the falling speed of
light pieces (a shingle falls at about 8 m/s), so they climb. Real tornadoes do this: debris
shows up on radar kilometres high (tornadic debris signatures reach 2–8 km in violent
tornadoes) and falls out tens of kilometres downstream (Tuscaloosa 2011: debris found up to
~170 km away, Knox et al. 2013). *(v3.0)* Pieces that reach the cloud base are no longer
removed: they move to the **aloft pool** and the storm carries them (below).

### Aloft: lofted debris in the storm (v3.0, Phase 12)

Above the cloud base a piece is a tracer with a falling speed, the standard model for debris
and hail trajectories in a storm's winds (Magsig & Snow 1998; Knox et al. 2013):

```
dx/dt = U_aloft(x, t) + (w(x, t) − v_term(z)) · ŷ
v_term(z) = v_term,0 · sqrt(ρ₀ / ρ(z))          v_term,0 = sqrt(2·m·g / (ρ₀ · C_D · A_mean))
```

U_aloft and w are the storm's winds aloft (Spec 11 v2.0: the hodograph, the mesocyclone, the
storm's updraft and the tornado's core updraft fading into it); ρ(z) its air density. C_D·A_mean
is the piece's tumble-averaged drag area (the same coefficients as its flight, "Flight"). A
piece adopts the wind in a response time v_term/g (≤ 3 s for anything that can be lofted, short
next to the minutes it spends aloft), so its own inertia, rotation and lift are dropped aloft.
No collisions aloft (nothing to hit).

- **Sorting:** a piece rises while the updraft beats its falling speed, so light pieces (paper,
  insulation, shingles, siding) climb to kilometres and heavy ones fall back near the cloud base;
  carried out of the updraft, each falls out downstream at its falling speed.
- **Coming down** *(v3.1)*: below the cloud base a piece keeps falling as a tracer, in `windAt`'s
  wind, and rejoins the active pool with its tracer velocity, under the full model, where the
  full model matters: within the tornado's reach for debris (3·R_max, where resting pieces are
  rechecked) it is re-ingested at once, and anywhere else once it is within 30 m of the ground,
  where it can hit houses and trees. So none lands as a tracer (a tracer can't tell a roof from
  a lawn), and a piece falling out kilometres from the tornado costs a tracer's step, not the
  full model's, for most of its fall. It joins the pool as any piece does (Budget: a full pool
  freezes its oldest resting piece; with every piece airborne it is skipped and counted).
  *(v3.0 rejoined every piece at the cloud base and landed tracers when the pool was full.)*
- **Off the map:** a piece carried past the 12 km map's edge leaves the sim, counted as carried
  off the map (with its mass and kind) for the report (Spec 16 v1.12). In a generated town the map follows the storm in whole tiles, and behind it waits for what is in the air (Spec 24, Slice C); a piece on its way down finds the homes under it, since their tile joins first (TOWN-23).
- **Budget:** the aloft pool holds up to 4,000 pieces, stepped every 0.1 s (a tracer's step in
  winds that vary over hundreds of metres; every sixth debris step); a piece lofted into a full
  pool is counted as lofted and untracked (the v2 behaviour), with its mass.
- **Ledger** *(v3.1)*: each piece is counted lofted once, the first time it reaches the cloud
  base (pieces and mass); from then on it is in exactly one of: aloft now, returned (back in the
  active pool, wherever it went after), carried off the map while aloft, or untracked. A returned
  piece lofted again moves from returned back to aloft. So lofted = aloft + returned + off the map
  + untracked, and the mass balance (DEB-16) counts aloft, off-the-map and untracked mass with
  the rest.
- **Switch** *(v3.1)*: lofting is a sim option (Spec 08 v1.15) with the storm's other physics: on
  in the app and the benchmark, off in the lab, the wind tunnel and tests, where pieces reaching
  the cloud base are lofted and untracked as in v2 (there is no storm to carry them).

**Cost:** per aloft piece per 0.1 s, one evaluation of the storm's winds aloft (a few
exponentials; the tornado's column terms only within 8·R_max of it, beyond which they are below
1e-6 of their peak) above the cloud base, or one
`windAt` below it: ~0.1–0.2 µs above, ~1 µs below; at 4,000 pieces ~0.5 ms per 0.1 s, under
0.1 ms per physics step averaged. *(v3.1)* Falling out as tracers to 30 m instead of rejoining at
the cloud base keeps most of a far piece's fall (~400 m at 5–10 m/s, about a minute) out of the
active pool, whose full model costs a `windAt`, gusts, ground and house checks every other
debris step. Measured in the slice by `bench:ab`.

Debris is stepped at 60 Hz (every 2nd physics step); the semi-implicit drag keeps it stable.

### Light debris: paper and insulation (v3.2, Phase 12 slice D2)

The lightest debris a house sheds is paper and insulation, falling at 1–3 m/s. It is what
tornadoes loft highest and carry farthest: debris recovered after the 27 April 2011 outbreak was
mostly paper and photographs, much of it found tens to hundreds of kilometres away (Knox et al.
2013). Each house holds hundreds of kilograms of it.

- **Kinds:** a *paper* sheet (0.28 × 0.22 m, 0.1 mm, 5 g: a letter sheet; v_term ≈ 1.4 m/s from
  the sheet's drag area) and an *insulation* tuft (5 × 5 × 4 cm of fiberglass at 10 kg/m³, 1 g;
  v_term ≈ 2.9 m/s). Each piece's falling speed is v_term × a seeded factor, log-uniform on
  0.7–1.5 (flat to crumpled sheets, small tufts to batt clumps).
- **Sources** (from the house, not from other pieces):
  - a roof section lifted off (a deck section, or a bay lifted with its deck still on) opens the
    attic over its plan area: the attic insulation there (3 kg/m², the ceiling load of Spec 09)
    and the house's loose paper below it (0.15 kg/m² of floor);
  - a failed wall panel releases its batts (0.85 kg/m² of wall: R-13 fiberglass, 89 mm at
    ~10 kg/m³) and the paper on the floor behind it (a 3 m deep strip);
  - a bay that collapses onto the slab buries its insulation (none released);
  - a house's paper goes at most once: 0.15 kg/m² of its floor in all, however its openings
    overlap (a wall's strip lies under roof sections too).
  Each house's releases are emitted as tracers of a fixed mass (insulation 100 kg, paper 10 kg;
  a tracer stands for quantum ÷ its unit mass real objects), at a seeded point of the opening
  0.5 m outside it. What is short of a quantum stays in the house for its next release, and is
  never spawned if there is none (at most a quantum per kind per house). Emitted mass counts in
  massSpawned.
- **Tracers all the way:** a light piece is born in the tracer pool (the aloft pool, "Aloft") and
  never joins the active pool: its response time (v_term/g ≤ 0.3 s) is a few tracer steps.
  Released between the pool's steps, it joins the pool at its next (≤ 0.1 s, one tracer step;
  counted in the air meanwhile).
  It moves as `dx/dt = U + (w − f·v_term(z))·ŷ` with the storm's winds aloft at or above the cloud
  base (one Euler step per 0.1 s, as "Aloft"), and below it `windAt`'s wind, stepped with the
  midpoint rule within 8·R_max of the tornado (an Euler step there would spiral it outward: in a
  50 m vortex at 50 m/s, by a third per orbit) and Euler beyond. Passing the cloud base upward
  the first time it is counted as lofted, in its own tally.
- **Houses (no pass-through):** a light piece whose step would cross a standing surface of a
  house (wall, roof, or a slab) stops where it meets it and is held there, as paper and
  insulation plaster against walls and catch on roofs. It passes through openings (a broken
  window, a lost roof section), so it can blow into a house and be held on the inside of a
  standing wall. A held piece is released when the surface it lies on opens or its motion turns
  to pull it off (the wind less its fall, `U − f·v_term·ŷ`, pointing away from the surface: on a
  wall the wind alone, on a roof the wind lifting it more than it falls), and moves with the house
  if the house shifts. It sits 2 cm off the surface, on the side it came from, and over a slab never lower than what
  lies on that slab *(v3.14, BL-095)*: a step from the slab down to the lawn, drawn straight, meets the wall below the slab's top. A slab's side
  holds it like a wall (a slab doesn't open or shift); the slab's top is ground. A detailed house
  holds it on its stand-in (Spec 10 v0.7). Paper and insulation resting on a slab stay when the
  slab is swept (the light ledger keeps them resting).
- **Turbulence (suspension):** below the cloud base a light piece also moves with the boundary
  layer's vertical turbulence: a turbulent vertical velocity w′ that keeps its direction for
  about the Lagrangian time scale T_L (the Langevin model, Thomson 1987; Wilson & Sawford 1996).
  Its spread is `σ_w = 1.25·u*` (the neutral surface layer, Panofsky & Dutton 1984) and its time
  scale `T_L = K/σ_w²`, with the eddy diffusivity `K = κ·u*·z·(1 − z/h)²` (κ = 0.4; h the cloud
  base: the subcloud layer is the mixed layer), so over times longer than T_L it spreads pieces
  exactly as that K does. The friction velocity comes from the wind at the piece by the log law,
  `u* = κ·U(z_r)/ln(z_r/z₀)`, z_r = max(10 m, 10·z₀), U(z_r) from the wind at the piece by the
  terrain's power law and z₀ the terrain's (fetch-weighted) roughness length. Each 0.1 s step is
  the exact solution of the Ornstein–Uhlenbeck process over Δt (Gillespie 1996), with
  `a = e^(−Δt/T_L)` and ξ₁, ξ₂ seeded standard normals:
  `w′ ← a·w′₀ + σ_w·√(1 − a²)·ξ₁` and
  `Δz = T_L·(1 − a)·w′₀ + c·ξ₁ + d·ξ₂ + φ·(dK/dz)·Δt`, where
  `c = σ_w·T_L·(1 − a)²/√(1 − a²)`, `d = √(σ_w²·T_L²·[2Δt/T_L − (1 − a)(3 − a)] − c²)` and
  `φ = 1 − T_L·(1 − a)/Δt`. Tens of metres up, where T_L is 1–3 s, a piece's path is smooth and
  its vertical turbulent speed about σ_w (4–7 m/s near a tornado); in the lowest metre or two,
  where T_L is shorter than the step, the step becomes v3.2's random displacement
  `Δz = (dK/dz)·Δt + √(2K·Δt)·ξ` (φ → 1), whose drift keeps the pieces well mixed where K
  changes within the step. w′ is drawn from N(0, σ_w²) when a piece starts a step below the
  cloud base without one: its first, and after it lands, is held, slides or comes down through
  the cloud base. The ground reflects it with the piece (w′ → −w′, Wilson & Flesch 1993). Paper
  and insulation fall more slowly than tornadic winds' friction velocity (u* ≈ 3–5 m/s at
  40–50 m/s), so they're carried up through the layer (Rouse number `v/(κu*)` below 1–2), not
  along the ground: without it, measured in the EF4 town pass, four in five light tracers sat
  against slab curbs. Horizontal turbulence isn't added (the mean wind spreads them far more).
- **Ground:** within 3·R_max of the tornado a light piece that reaches the ground (or a slab) is
  reflected back up where the friction velocity there beats its falling speed (Bagnold's
  criterion for suspension, u* > f·v_term); otherwise it moves along the ground with the wind
  there and lifts again where the updraft beats its falling speed.
  Beyond 3·R_max it comes to rest after a seeded slide (exponential, with the terrain's mean
  snag distance, as "Ground"), at once if the wind there is under 3 m/s, and joins the permanent
  debris field; a held piece joins it once the tornado is beyond 3·R_max.
- **Off the map:** counted with its mass and kind, as "Aloft".
- **Budget and ledger:** the pool holds up to 4,000 light pieces besides its 4,000 lofted ones;
  a light piece emitted into a full pool is untracked, with its mass. Light debris has its own
  ledger: released = in the air + held + resting in the debris field + off the map + untracked.
  The lofted ledger ("Aloft") is unchanged; the mass balance (DEB-16) counts the light pool,
  light off-the-map and light untracked mass with the rest.
- **Switch:** light debris comes with lofting (the sim option): with lofting off there is no
  tracer pool, and none is released.
- **Randomness:** light debris draws from its own seeded stream (release points, falling-speed
  factors, slides) and has its own ids, so the rest of the debris is the same with it or without
  it (bitwise: a far piece's half-rate steps take their phase from its id). A house's light
  mass is not in its `massBySource` (that is its structure's debris).

**Cost:** per light piece per 0.1 s, one or two `windAt` (~1 µs each) below the cloud base, one
wind aloft above it (~0.2 µs); below 15 m, a house check: the houses near it, an envelope clip
(~0.3 µs) for each whose box the step touches. Below the cloud base, the turbulence: a
roughness lookup (a bilinear sample on a terrain field), a power, a logarithm, two exponentials,
three square roots and two seeded draws, one more when w′ is drawn (~0.15 µs; v3.4 keeps one
number more per piece, w′). A held piece: one surface lookup and a dot product. Measured
(`bench:ab`, the EF4 town pass): +0.13 ms per physics step on the debris section (1.62 against
1.49 ms), +2–3% on the scene. At the full 4,000 light pieces, under 1 ms per 0.1 s: ≤ 0.1 ms per physics step
averaged. The quanta keep the count down: a destroyed house emits ~5 insulation and ~3 paper
tracers. Measured in the slice by `bench:ab`, and the light pool's count in the EF4 town pass.

### Wet paper and insulation (v3.3, Phase 12 slice D3)

Rain wets paper and insulation, and it is their water the radar sees (Spec 20 v1.8): at S band a
dry sheet of paper or tuft of fiberglass barely reflects, and one holding its own mass of water
reflects 500–1,000× more.

- **Rain at a piece:** the storm's low-level radar echo (Spec 11's precipitation field, as the
  ground's cold pool samples it: a 0.4 km grid round the mesocyclone, rebuilt every 5 s) at the
  piece, read as reflectivity (Spec 20's mapping) and as a rain rate by the WSR-88D's convective
  Z–R relation, `Z = 300·R^1.4` (Fulton et al. 1998), capped at 53 dBZ (104 mm/h: a stronger
  echo is hail). The same rain from the ground to the melting level, 4 km above the ground (the
  0 °C level of a typical Plains supercell sounding, 3.5–4.5 km); none above it. None within
  R_max of the tornado's axis: a drop's centrifugal slip there, τ·V²/r with τ = V_r/g ≈ 0.6 s,
  is 5–10 m/s and clears the core (the weak-echo hole radars see, about the core's size; Dowell
  et al. 2005). None without the storm's ground winds (their grid holds the echo).
- **Collecting it:** a light piece that isn't held at a house gains water at
  `ρ_w·R·(1 − v/V_r)⁺·S/4` per real object: the rain's mass flux relative to the falling piece,
  on its tumbling mean cross-section (a quarter of its surface S). `v` is its falling speed and
  `V_r` the rain's mass-weighted fall speed, both at sea-level density (their ratio doesn't
  change with height): for Marshall–Palmer drops (Λ = 4.1·R^−0.21 mm⁻¹) with Atlas et al.
  (1973)'s fall speeds, `V_r = 9.65 − 10.3·(Λ/(Λ + 0.6))⁴` m/s (3.7 at 1 mm/h, 5.3 at 10, 6.9 at
  100). Every drop that meets it hits it (Stokes number ≫ 1). It holds at most its own mass:
  paper 0.3 of it bound in the fibres' walls and the rest in its pores and on its faces;
  fiberglass as films between the fibres (1% of the tuft's volume: glass doesn't absorb, its
  binder sheds water and tumbling shakes the rest off). It starts dry (from inside the house);
  held, or resting in the debris field, it keeps what it has.
- **Heavier:** wet, it falls at `f·v_term·√(1 + W/m)` (at its terminal speed drag goes as v², so
  v as √mass), and the turbulence (Bagnold's criterion, the Rouse balance) uses that speed: wet
  debris falls out sooner.
- **Frozen above the melting level:** its water is ice there and liquid below (the radar sees
  which).
- **Not dried:** in the rain the air is near saturation; out of it, in the ~80% humid inflow, a
  soaked sheet (its surface at the wet-bulb temperature) takes 20–40 minutes to dry, longer than
  most flights below the cloud base, and inside the cloud it can't. Vapour taken up in the cloud
  (paper reaches ~25% moisture) is bound in the fibres' walls, which barely changes paper's
  permittivity (as wood's below its fibre-saturation point): not modeled.
- **Ledger:** water isn't debris: the ledgers stay dry mass. Each piece carries its water (kg per
  real object), sent with the aloft pool to the radar and the report.

**Cost:** per light piece per 0.1 s in the rain below the melting level: a bilinear sample of
the echo grid (already built for the cold pool), an exponential and two powers (~0.1 µs), and a
square root for a wet piece's falling speed. At 4,000 light pieces, under 0.03 ms per physics
step averaged. The radar: a few more operations per wet piece; the mirror: a 4-byte float per
aloft piece every 0.1 s. Measured (`bench:ab` against v3.2): the EF4 town pass +0% (debris
section +2%), the detail-zone core −0%.

## Interface

```ts
// src/core/debris/piece.ts
function stepPiece(p: Piece, w: Vec3, dt: number): void;   // flight + ground contact
function restingForces(p: Piece, w: Vec3): { drag: number; up: number; weight: number };

// src/core/debris/field.ts
class DebrisField {
  constructor(seed: number, cap?: number);
  spawnFrom(b: Building, rec: FailureRecord): void;
  step(dt: number, s: TornadoState, terrain: Terrain, checkResting: boolean): void;   // Terrain: Spec 17
  readonly pieces: readonly Piece[];
  readonly stats: DebrisStats;   // airborne, resting, skipped, maxSpeed, maxHeight
}
```

## Parameters

Piece table above; μ_k = 0.5, μ_s = 1.2, restitution 0.2, cap 3,000. Values live in `src/config/debris.ts`.

## Acceptance criteria

- **DEB-01**: In still air, every kind falls at its analytic terminal speed √(2mg / (ρ·C_D·A)) (±1%).
- **DEB-02**: In a uniform horizontal wind with gravity off, a compact piece's speed follows the
  exact quadratic-drag solution u(t) = U − U / (1 + U·k₀·t), k₀ = ½ρ·C_D·A / m (±1%).
- **DEB-03**: Lift: a sheet with upward spin sense carries farther before landing than the
  same sheet with lift switched off, and lift is perpendicular to the relative wind.
- **DEB-04**: Ground contact: pieces never go below the ground; a resting piece stays put when
  drag < μ_s·(mg − F_up) and F_up < mg, slides when drag exceeds that, and lifts off when
  F_up > mg.
- **DEB-10**: Snagging: sliding pieces snag at the specified mean free path (within 10% over
  many trials); a snagged piece stays pinned while the wind pushes it into its obstacle and is
  released when the wind reverses.
- **DEB-11**: Resting pieces beyond 3·R_max move to the permanent debris field unchanged,
  freeing the active pool; resting pieces near the tornado stay active.
- **DEB-12** *(validation)*: After an EF4 pass, the debris field's spread across the path
  (interquartile range) is at least 60% of its source houses' spread; heavy pieces (wall
  panels, lumber, wall chunks) travel a median under 150 m, and light sheets (shingles,
  siding) travel farther.
- **DEB-05**: Each failure spawns the specified pieces within the part's location (roof pieces
  at roof height over the footprint, window shards on their face), deterministically.
- **DEB-06**: The pool never exceeds its cap; a full pool freezes its oldest resting piece into
  the debris field (never erasing it) and counts skipped spawns.
- **DEB-07** *(sanity)*: In a tornado, no piece moves faster than the fastest wind it has met
  plus its terminal speed, with 20% margin for lift.
- **DEB-09** *(v3.0)*: A piece that rises above the cloud base leaves the active pool for the aloft
  pool (counted as lofted), with its position and velocity; with the aloft pool full it is
  counted as lofted and untracked.
- **DEB-36** *(v3.0)*: Aloft, a piece moves at the storm's wind aloft plus (w − v_term(z)) upward
  (one step against the formula, ±1e-9 relative), with v_term from its mass and tumble-averaged
  drag area and growing with height as sqrt(ρ₀/ρ(z)); no rotation, no collisions.
- **DEB-37** *(v3.0)*: Sorting: in a steady storm, pieces lofted at the same place with larger
  falling speeds reach lower maximum heights (monotonic), and a piece whose falling speed exceeds
  the updraft never rises above where it entered.
- **DEB-38** *(v3.0; v3.1)*: Below the cloud base an aloft piece falls as a tracer in `windAt`'s wind
  (one step against the formula, ±1e-9 relative) and rejoins the active pool with its position and
  tracer velocity within 3·R_max of the tornado or within 30 m of the ground, never landing as a
  tracer; one carried past the map's edge is counted as carried off the map with its mass and
  kind.
- **DEB-39** *(v3.0)*: Determinism: the same seed and settings give the same aloft pieces and
  landing points (bitwise); the aloft pool never exceeds 4,000.
- **DEB-41** *(v3.2)*: Light debris sources: a lifted roof section releases 3 kg/m² of insulation and
  0.15 kg/m² of paper over its plan area, a failed wall panel 0.85 kg/m² of insulation over its
  area and the paper of a 3 m strip behind it (a house's paper at most 0.15 kg/m² of its floor in
  all), a collapsed bay none; each house's releases are
  emitted as tracers of 100 kg (insulation) and 10 kg (paper), each standing for quantum ÷ unit
  mass objects, 0.5 m outside the opening, the remainder carried in the house (emitted mass =
  quantum × floor((released + carried) / quantum), ±1e-9); paper falls at ~1.4 m/s, insulation
  ~2.9 m/s, each times a seeded factor in 0.7–1.5; none with lofting off.
- **DEB-42** *(v3.2)*: A light piece is a tracer for its whole flight: one step against the
  formula (±1e-9 relative: windAt with the midpoint rule within 8·R_max, Euler beyond; winds aloft
  above the cloud base); counted lofted once, in its own tally, when it first passes the cloud
  base; it never joins the active pool.
- **DEB-43** *(v3.2)*: No pass-through: a light piece blown at a standing wall or roof stops at the
  surface on the side it came from and is held there (never inside a house's solid, over
  thousands of steps and pieces); it passes through openings; it is released when its surface
  opens or when the wind blows away from the surface, and a house that shifts carries it. *(v3.14)* Nor does one ever end a step
  inside a slab, from any side and in any wind, held at a wall or lying still.
- **DEB-44** *(v3.2)*: Light debris at the ground: within 3·R_max of the tornado it moves along the
  ground with the wind; beyond, it rests after its seeded slide (at once under 3 m/s of wind) and
  joins the permanent field, as does a held piece once the tornado is beyond 3·R_max; the light
  ledger balances (released = in the air + held + resting + off the map + untracked, ±1e-9), the
  pool holds at most 4,000 light pieces, and the same seed gives the same light pieces (bitwise).
- **DEB-45** *(v3.2)*: Light debris below the cloud base is suspended by turbulence: in a steady
  wind (40 m/s at 10 m, suburban, no updraft, a 200 m layer), paper settles to the Rouse profile
  of its Rouse number (the concentration ratio between 20 m and 80 m within 25% of the steady
  profile for `K = κu*z(1 − z/h)²`, `c(z) ∝ ((h − z)/z)^P · exp(−P·h/(h − z))`), insulation sits
  lower than paper, and a piece whose falling speed beats the friction velocity stays at the
  ground; blown at a house with turbulence on, no piece is ever inside it; the same seed gives
  the same pieces.
- **DEB-46** *(v3.3)*: Rain at a light piece: at the echo grid's nodes it is the Z–R rain rate
  of the storm's echo there (`Z = 300·R^1.4` from Spec 20's dBZ, ±1e-6 relative), at most
  104 mm/h (53 dBZ); zero above the melting level (4 km), within R_max of the tornado's axis, and
  without the echo grid.
- **DEB-47** *(v3.3)*: Wetting: a light piece starts dry; not held, in rain R below the melting
  level, each 0.1 s step adds `ρ_w·R·(1 − v/V_r)⁺·S/4·Δt` per real object (±1e-9 relative) until
  it holds its own mass, never more; none while held or above the melting level; wet, it falls
  at `f·v_term·√(1 + W/m)` (one step in still air, ±1e-9); the same seed gives the same water
  (bitwise).
- **DEB-48** *(v3.4)*: Light debris's vertical turbulence has memory: one step against the exact
  Ornstein–Uhlenbeck formula (±1e-9 for given draws); over many draws, where T_L ≪ Δt the
  displacement's mean and variance are v3.2's `(dK/dz)·Δt` and `2K·Δt` (within 5%), and where
  T_L ≫ Δt successive velocities correlate as `e^(−Δt/T_L)` (±0.02) with standard deviation σ_w
  (within 5%); in DEB-45's steady wind, paper between 60 and 100 m moves vertically at an rms
  `σ_w = 1.25·u*` over a step (within 15%; v3.2's model gave √(2K/Δt), five times more), a
  reflection at the ground reverses w′, and DEB-45 still holds.
- **DEB-40** *(v3.0, validation; v3.5)*: Lofting: in the EF4 benchmark town pass (cloud base 400 m),
  lofted debris reaches 2–8 km within 5 min of the core's passage, and none goes above 8 km; the
  highest pieces are the ones with the smallest falling speeds (peak height and fall speed rank-
  correlate below −0.5, below −0.2 without paper and insulation; the top tenth's median fall
  speed under half the median of the lofted pieces other than paper and insulation, *v3.19*); over 10 min debris falls out downstream of the track: at
  least 90% of what comes down on the map lies downstream of its house along the winds aloft,
  its median offset on the side of the track those winds blow toward; and light pieces go
  farthest: the share carried past the map's edge falls with the fall speed (under 4, 4–9 and
  over 9 m/s).
- **DEB-13**: In a steady uniform wind, debris from one house lands in a fan, not a line: the
  across-wind spread σ is between 8% and 40% of the mean downwind distance.
- **DEB-14**: Component spawning: each failed component releases the pieces in the component
  table, at its own position (and, for panels and roof pieces, its size and orientation).
- **DEB-15**: Rubble: a component whose piece the current wind can neither lift nor slide goes
  straight into the debris field next to its house; one that can move enters the active pool.
- **DEB-16** *(validation; v3.0, v3.1: lofted = aloft + returned + off the map + untracked)*: Mass bookkeeping: rubble + ground + flying + aloft + off the map + untracked + skipped
  mass equals the failed component mass (±1%), and after an EF4 pass at least 35% of each
  destroyed house's (envelope) mass lies within 50 m of it. Only the envelope is modeled; real
  houses also leave floors and contents, most of which stay put.
- **DEB-17**: A roof section or deck panel leaves its house moving upward and downwind, with
  the upward speed set by its net uplift force.
- **DEB-18**: A sheet on the ground lifts off when its suction lift beats its weight, whatever
  its tumble sense, and leaves the ground tumbling with upward lift; below that it stays down.
- **DEB-19**: Rough ground: sliding pieces hit bumps at the terrain's spacing (within 10% over
  many trials); each bump keeps the speed along its ramp (v_up = v_h·cos θ·sin θ,
  v_h → v_h·cos²θ, θ up to atan 0.4; half the rise for pieces over 1 m) and leaves the piece
  tumbling nose-up; in a strong wind a light sheet that would only slide on flat ground gets
  airborne and carried off, while a heavy panel only hops and stays near where it was.
- **DEB-20**: A piece within half its length of the ground doesn't tumble (its orientation is
  unchanged by a low hop); higher up it tumbles at the specified rate.
- **DEB-21**: On the ground, drag uses the piece's projected area across the wind (C_D 1.2) plus
  skin friction on its top face: a flat-lying sheet gets far less drag than its tumbling
  average, a 2×4 end-on less than side-on, and a fallen 290 kg wall panel in a 60 m/s wind
  shuffles but stays near where it fell.
- **DEB-22**: Heavy pieces (≥ 40 kg, one real object) are rigid boxes of their dimensions in the
  heavy-debris world; lighter ones stay on the point model. A wall panel dropped on the ground
  in still air comes to rest lying on it, inside no slab and no other box; two dropped on each
  other stack.
- **DEB-23**: A heavy piece driven into a standing house's wall stops at it (no pass-through)
  and its hit is an impact on that wall (Spec 10); its own house's walls it overlaps as it tears
  away from them don't stop it for its first 0.5 s, its own slab does.
- **DEB-32**: Its own house lets a heavy piece go only while it tears away (v2.8): one driven
  into a wall of its own house it overlaps when made stops at it, as does one made just clear
  of a wall and thrown at it (one step's travel into it is no overlap when made), and one
  sliding along its roof into the next bay's standing roof section; none ends with its center
  through a standing surface.
- **DEB-33**: Within one damage pass, the pool's resting pieces are listed once, oldest first
  (ties: lowest place in the pool), instead of the pool being scanned for every new piece (v2.11,
  cost); the pass freezes the same pieces, skips the same ones, and leaves the same pool as the
  scan.
- **DEB-24**: Rubble stays: in the alignment patch on the town model (EF4, track 330 m from
  the patch, houses out to 130 m), the compared houses keep at least 15% of their failed mass
  within 5 m of their footprints (detailed houses there: 20–48%; before v2.0: 1%), and at least
  90% of the heavy pieces' mass has come to rest by the end. (The wind tunnel's uniform wind is
  no test of this: it blows everywhere at once, so even detailed houses keep ~5% there.)
- **DEB-25**: A resting heavy piece wakes only when the wind on it could lift it or push it past
  friction, and is retired to the permanent debris field once the tornado is out of range;
  same seed and inputs → identical heavy-piece poses.
- **DEB-26**: The heavy-debris world's results are applied 8 debris steps after their step: the
  same run gives identical heavy-piece poses and house damage with the engine in-process, run
  late by a varying amount, or (by the same code path) in a worker; the sim never runs more than
  8 steps ahead of it.
- **DEB-28**: A swept slab is clean: when a town house's slab is swept, no piece is left lying
  on it (footprint, below 1.5 m above its top) — heavy ones at rest in the heavy world, retired
  to the debris field before or during the 8-step lag, and any house's pieces in the permanent
  debris field, and the house's own heavy pieces over its slab below its roof's top at any speed — and
  their mass counts as swept; another house's heavy piece moving above 3 m/s and pieces beside
  the slab stay. From v2.4 heavy pieces lying on it are given 2 s of wind first.
- **DEB-27**: Flying pieces beyond 1.5 core radii are advanced every other step by twice the
  step: a cloud of pieces far from the core ends up where it does stepped every step (mean
  position within 2% of the distance travelled), and each piece is stepped on half the steps.
- **DEB-56** *(v3.17)*: Near the core a loose piece slower than 7.5 m/s is advanced every other step by twice the step, and every step once it is faster: let go in the core's wind, or falling, a cloud of pieces
  ends up where it does stepped every step (mean position within 2% of the distance travelled; sliding over the ground within 5%, since where a piece catches on something is chance), and none goes through a wall that way.
- **DEB-29**: A heavy wall panel that fails starts upright where it stood and tips about its
  base edge in its fall direction, coming to rest flat on the slab (fell in) or leaning off its
  edge (fell out) with no jump between steps of more than its speed allows.
- **DEB-31**: A failed interior wall (partition or core room) is released as wall-sized panels
  where it stood (at most 4 m long each; partitions as drawn, the core room's four walls) whose
  mass with its shards is the wall's (20 kg/m²), each starting upright and tipping in the
  wind's direction across it, as exterior walls do.
- **DEB-30**: A heavy body sliding on the ground snags at the terrain's mean free path (within
  10% over many draws), stops dead against its obstacle, stays pinned while pushed into it, and
  is free again once moving away from it or lifted 0.5 m clear.
- **DEB-08**: Same seed and same failures → identical debris trajectories.
- **DEB-34**: A piece handed in with its state at an earlier step and the tornado of each
  missed step ends where the same piece launched at that step and stepped by the field reaches
  (identical, with the field otherwise empty); it is caught up before it joins the pool.
- **DEB-35** *(v3.9)*: When a house shifts off its foundation it slides: 2 m in 1.5 s, never faster than
  2.7 m/s, the engine's house and the sim's in the same place at every step whose poses the sim applies.
  A heavy body on its roof rides along (within 0.3 m); one its walls reach, a pinned one too, is pushed
  ahead; an uprooted tree in its way comes off its hinge and goes along, no faster than the house and the
  wind move it; one clear of it stays put; none crosses a wall or roof, in the engine or in the sim. The debris
  field's light pieces do likewise: resting and settled ones a wall reaches, on the upper floor or stuck
  in the house ride with it, in sight and with their mass, and one stuck in a part falls free when that
  part fails; flying ones bounce off the moving wall. The slab doesn't move: a piece pushed onto it from
  the ground rises by its height, and one pushed off its edge drops to the ground.
- **DEB-49** *(v3.8)*: Nothing hangs where a house part was: a heavy body asleep on a house's roof falls
  when the bay under it fails and sleeps on when another part does; one retired to the permanent field
  on a roof, or leaning on a wall, goes back to the heavy world when that part fails, with its mass,
  also after the house has shifted with it, and one clear of the house stays; and after a violent pass
  over houses no heavy piece at rest is left in the air (its lowest point above 0.8 m with no standing
  house part or other piece at it). *(v3.13)* So too for a piece on the edge of an upper floor that comes down, for one leaning on
  the eaves of a house that slides away (in the engine's lag too), and for one that a full pool moved on at once (as in DEB-53).

- **DEB-50** *(v3.9)*: A body that snags stops within the step's own path, also where it slid from open
  ground into denser terrain: the share of its free path used up counts, so a new mean free path never
  sets it back.
- **DEB-51** *(v3.11)*: No flat piece is left standing by itself: in a full heavy world, one still tipping
  over falls flat before it retires; one propped on something keeps its tilt. *(v3.12)* Nor is one laid to rest in the air: one that
  touches nothing is still falling, however slowly. *(v3.13)* Nor one that stands on an edge on a slab with nothing higher at it; one
  lying from the ground up onto the slab's edge keeps its tilt. A box is held to the same, and nothing is laid to rest on a slab's
  edge with its middle past it. *(v3.15)* Trees and poles too: a hinged one is laid to rest only once it has been still for
  `DETAIL.rubbleAfterS` and lies on something past its hinge, on the side it falls to; a free one (or a top) not on end with nothing
  higher at it, nor with its stem steeper than `HEAVY.steepUp` and its center of mass past all it touches.
- **DEB-52** *(v3.12)*: The wind a light piece feels, its gust included, never exceeds 1.5 times the field's wind at it, in any wind and terrain;
  a gust within that is left as drawn, and side gusts still spread the debris.
- **DEB-53** *(v3.12)*: Nothing hangs where another heavy piece was: a retired body on or against one still in the heavy world, a
  fallen tree's stem or crown included, goes back there where it lies once that one moves over 0.15 m from under it, turns, or is
  swept; so too if that one had retired and is handed back. One that stands without it stays. A sleeping pile retires whole.
- **DEB-54** *(v3.16)*: No heavy body ever touches a building's part that is out of the heavy world, at any speed up to 115 m/s, at a house or a typed building: one thrown, one
  hit at rest, one just made, one from above, and in a building that changed or slides.
- **DEB-55** *(v3.16)*: A heavy piece below `HEAVY.fullCcd` does without the full sweep, by a house as at a typed building, and none gets through a standing part at any speed.
  *(v3.20)* Nor is one that lies still driven into a part when another heavy piece comes down on it: its middle stays outside.
- **DEB-57** *(v3.23)*: A house that begins to slide finds every piece at rest within its reach, and a swept slab every one that lies on it, in the order they came to rest, as looking through all of them does; also once the oldest have made room.
- **DEB-58** *(v3.24)*: On the ground of a generated town no treetop is thrown by what it lies on: 400 of them swaying in the wind for 25 s stay under 20 m/s, in a field and where one box of the ground ends on the next. On a single box 80 km wide some don't.

## Simplifications / out of scope

- Light pieces don't collide with each other or with heavy ones; heavy pieces (v2.0) collide
  with each other, slabs and houses.
- Orientation doesn't feed back into the aerodynamics: drag and lift use tumble-averaged
  coefficients (standard for debris-flight models).
- Pieces are rigid and don't break further.
- Only a representative sample of real pieces is simulated (see `represents`).
- *(v3.17)* A loose piece slower than 7.5 m/s is advanced 30 times a second, not 60, near the core too (DEB-56), as those far from it have been since v2.2.
- *(v3.16)* A heavy piece slower than 40 m/s has no full sweep to its first contact (DEB-55): the library's look-ahead and the check of its center's path keep it out of walls.
- *(v3.0)* Aloft, pieces are tracers: no inertia, lift, rotation or icing, and they don't
  break up; precipitation doesn't wet or load them (v3.3: paper and insulation excepted).
- *(v3.3)* Only paper and insulation get wet: boards, shingles and siding would carry a film of
  rain too, but they already reflect as solid pieces, so it changes them far less. The rain is
  the low-level echo's at every height below the melting level (no tilted shafts, no echo
  overhang or weak-echo region aloft); its water freezes and thaws at once at the melting level;
  pieces don't dry, collect cloud droplets or take up vapour (see "Wet paper and insulation");
  the rain is cleared from within R_max of the axis, not by a drop-trajectory model.
- *(v3.1; v3.2)* Paper and insulation are modeled (v3.2); fabric isn't, and stripped leaves are
  the view's own (Spec 15 TREE-17), so neither reaches the radar or the report. Light debris
  comes only from houses opening up (roof sections, wall panels), not from contents spilled
  elsewhere, from detailed houses (Spec 09's detail engine) or from trees. Lofted tracers have no
  turbulent dispersion (the falling-speed spread and the spawn points spread them); light ones
  have the boundary layer's vertical turbulence only (no horizontal), and none inside the cloud.
  Its σ_w follows u* at the piece, and changes in u* along a path (the wind at the piece changes)
  aren't drift-corrected, as K's weren't in v3.2; σ_w is held uniform with height (the neutral
  surface layer's), not reduced toward the cloud base.
  Light pieces aren't re-lifted once resting in the debris field, catch on houses but not on
  trees or fences, and every one that meets a standing surface is caught (no flow around the
  house: a tracer of St ≈ 1 would miss about half).

## Changelog

- v3.25 (2026-12-30, Phase 16 slice E): a heavy piece can have a shape other than a box (a loose grain bin, Spec 25), and a light piece set off from a round farm building stops short of the one beside it. The hand-made towns have neither. **Cost:** in Spec 25. Approved.
- v3.24 (2026-12-30, Phase 16 slice D): the ground under a generated town is nine overlapping boxes of 20 km for heavy pieces, not one of 80 km (DEB-58). On that one a treetop lying still was now and then thrown up at 100 to 850 m/s: at such a size the library's single
  precision misjudges how deep a rounded crown lies in it. Found by the alarm for impossible values in 4 of 13 EF4 passes over small towns and farm country. The hand-made towns keep their one box of 20 km, on which it doesn't happen, and their runs. *Tried and left out:* an endless plane, which throws
  none either, but is held against every body in the air: the heavy engine took 6.4 ms a step over a small town instead of 4.5. **Cost:** none: 4.25 ms a step at that place, 4.46 on the single box. Approved.
- v3.23 (2026-12-29, Phase 16 slice C): the pieces at rest are kept by the 32 m square of ground they lie in, and a house that begins to slide or is swept looks only in those round it (DEB-57). It looked through all 150,000, and in a city such a house comes several times a second: 0.2 ms of a step there. When the oldest make room, a 150th of the field goes at once, not a few at every step, each time moving up the whole list (0.15 to 0.24 ms). **Cost:** one entry in a list for each piece that comes to rest. The hand-made towns are as they were: none of their storms fills the field. Approved.
- v3.22 (2026-12-29, Phase 16 slice C): in a generated town a heavy piece that got no farther than 0.5 m in 10 s is laid to rest where it is once the tornado is 3 radii of maximum wind away, awake or not, a pile at a time as sleeping ones are (v3.12). Without it one trembling piece kept its whole pile in the engine for good, and the tile under it (Spec 24, TOWN-29). **Cost:** less than nothing: fewer bodies. The hand-made towns are as they were. Approved.
- v3.21 (2026-12-29, Phase 16 slice C): in a generated town the map's edge moves with the storm. **Cost:** none for the hand-made towns; one comparison for each low piece at a damage step in a generated one. Approved.
- v3.20 (2026-12-28, Phase 15 slice D): a heavy piece's middle is checked for having crossed a standing part whenever it moved more than half its thickness in a step, not only when it was already that fast as the step began (DEB-55). Hit
  by a falling roof section, a wall panel lying on a two-story home's upper floor went 10 cm into it for a tenth of a second and came out the same side: one piece in five validation storms (VEH-04, which allows none). The gap was there before the new
  wind. Costs one comparison per awake body. Approved.
- v3.19 (2026-12-28, Phase 15 slice D): DEB-40 compares the pieces that rise highest with the lofted pieces other than paper and insulation, not with all of them. The balanced wind (Spec 01 v4.0) has a
  weaker updraft low down, so fewer heavy pieces and more paper reach the storm: in the EF4 pass the median lofted piece now falls at 2.4 m/s instead of 5.4, a light piece itself, and half of that no
  longer tells light from heavy. The other figures of DEB-40 pass as they stood: rank correlation of height with fall speed −0.82, top tenth's median fall speed 1.2 m/s against the others' 8.4, every landed
  piece downstream. What rises: gutters, fence panels and furniture (9–15 m/s) stay down now but for a dozen. No model change. Approved.
- v3.18 (2026-12-27, Phase 14): v3.16's and v3.17's shortcuts are listed under Simplifications. Text only: no rule, limit or code changed. Approved.
- v3.17 (2026-12-24, Phase 14 slice D): slow loose pieces are advanced at 30 Hz near the core too (DEB-56). Tried and not kept: a piece with room round it not looking at buildings until it could be
  at one (the same results, but only 38% of the looks saved for 18% more of another kind: about 3%). Approved.
- v3.16 (2026-12-24, Phase 14 slice D): the heavy world leaves out what can't matter: building parts no body can reach (DEB-54) and full sweeps below 40 m/s (DEB-55).
  Tried and dropped, as they gained nothing in the replay: the wind's push on a flying piece held for a second step (it also moved more parked vehicles), retiring what lies still in balance on a roof, smaller or larger solver islands, and
  lists of the buildings round each body. A higher weight limit wouldn't help either: hardly any heavy piece is under 80 kg. Approved.
- v3.15 (2026-12-24, BL-108): trees and poles come down before a full world lays them to rest (DEB-51). They start from rest with
  the foot on the ground, which the cap took for a piece creeping there: of 931 hinged trees at rest after a whole storm, 879 stood
  upright. They now stay bodies for the 2 s or so that they fall (Spec 15 v1.19, TREE-19 and its Cost). Approved.
- v3.14 (2026-12-23, BL-095): after a whole storm 5 of about 120,000 scraps lay 3 to 14 cm inside slabs. All five were held at a house's wall,
  where a straight step between the slab's top and the ground crosses it: below the slab's top. A scrap held there now sits on the
  slab (DEB-43). **Cost:** one slab lookup when a scrap is caught: nothing measurable. Approved.
- v3.13 (2026-12-23, BL-096): heavy pieces hung in the air after a whole storm, 6 of 34,828, for six reasons, each traced: a mobile home's body
  broke up under them, or slid with a pile whose notes were lost (Spec 22 v1.16); a full world retired a plate standing on one edge on a
  slab, in the step after it was handed back, and an air conditioner sliding off a slab's edge (DEB-51); a full piece pool moved a retired body on before its supports were
  noted (DEB-49, DEB-53); and a roof section leaned on the eaves of a house that then slid 2 m (DEB-49). A piece on an upper floor's edge
  was not noted either. **Cost:** the contact points are read only for bodies that lie tilted or off the floor when the full world looks for
  some to retire, the rest only when a part fails: `bench:ab` +0% on the EF4 town pass and +7% on the detail-zone passage, where 9% more of the detailed houses' pieces are moving (the storm unfolds a little differently; the time per moving piece is within 1%). Results change slightly. Approved.
- v3.12 (2026-12-23, Phase 13, BL-085 and BL-090): the wind a light piece feels is at most 1.5 times the field's (DEB-52). And a heavy
  piece laid to rest for good on another one goes back to the heavy world when that one leaves (DEB-53): one to three a pass
  were left up to 0.7 m over the ground. A full world also laid a slow piece to rest while it still fell, 0.3 m up (DEB-51). Those reported up to 16 m up were caught in the crowns of trees
  still standing or leaning (nine of the ten looked at), which hold them: the alarm took them for hanging. In ten passes over 200 to 300 m circles, none
  of 23,000 at rest is over 0.3 m up with nothing at it; up to 2,600 a pass are handed back. Sleeping piles retire whole. As first built the
  look-ups cost 3.4 ms a step in the mixed town (43% of the pass); a grid, whole piles, and full CCD at typed buildings only above 15 m/s
  (BL-088) bought it back. Results change slightly. Approved.
- v3.11 (2026-12-22, Phase 13 slice D): broken poles and moving vehicles in the heavy world (Spec 23); a full
  world makes no room by stopping vehicles, which all start slowly and froze where they stood. Rapier asks
  about a piece's contacts only while the piece overlaps its own house (same results, less cost). In a full
  world, panels creeping as they tipped over were retired as they stood, 1 to 11 in each EF4 pass over a
  300 m circle, and stayed on edge with nothing at them (DEB-51). Houses-only results change slightly. Approved.
- v3.10 (2026-12-22, Phase 13 slice C): a body asleep on more than friction wakes when the wind on it drops, as v2.15 says:
  the check let it sleep on once the wind was too weak to slide it, so roof sections pressed high on a
  façade stayed there when the storm had gone. At a typed building, one held up only by the
  wind may sleep but isn't retired: it wakes when the wind lets go, and gusts pull it off for 3 s (BLDG-28).
  Houses-only results change slightly. Approved.
- v3.9 (2026-12-22, Phase 13, BL-032): a house off its foundation slides 2 m in 1.5 s instead of jumping,
  on one clock for the engine and the sim, and pushes and carries by contact (DEB-35; `LagShifts` is now
  only mobile homes'). A body that slid from open ground into town, where the mean free path is shorter,
  snagged up to 18 m back along its path, once into a slab (DEB-50). An uprooted tree in the way comes off
  its hinge (Spec 15 v1.14). Houses-only results change. Approved.
- v3.8 (2026-12-22, Phase 13, BL-080): heavy debris no longer hangs in the air where a house's roof or
  wall was (DEB-49): the heavy world left bodies asleep when the part under them went, and the
  permanent field didn't know what its pieces lay on. The rule is Spec 22's for typed buildings.
  Houses-only results change slightly. Approved.
- v3.7 (2026-12-21, Phase 13 slice A): what a shifting house carried out of the permanent field was
  copied hidden, so it vanished with its mass (since v2.15); it now stays, and a piece stuck in the
  house's walls or roof moves with them (DEB-35). Found by BLDG-13's mass check. Approved.
- v3.6 (2026-12-21, Phase 13 slice A): pieces of typed buildings (Spec 22, Debris): metal sheets,
  joists, blocks, insulation boards, edge metal, rooftop units and walkway sections fly, land and are
  carried by the same rules; flat roofs are floors they can rest on (BLDG-12, BLDG-13). Trees that
  fall toward these buildings are rigid bodies, as toward houses. Approved.
- v3.5 (2026-12-21, Phase 12 slice E, measured): DEB-40 restated with its measures. Fall-out is
  read over 10 min, not 5: in 5 min only 14 pieces had come down. "Light pieces farthest" is read
  from what leaves the map, since the lightest seldom land on it: over 10 min 99.7% of the paper
  and insulation was carried past its edge (6 km from the town's middle), 80% of pieces falling at
  4–9 m/s (twigs, siding, shingles) and 23% of the heavier ones, while the 189 pieces that landed
  on the map came down early, so their distances don't rank by weight. Measured
  (`tests/validation/lofting.test.ts`): top 4.4 km for the debris kinds (5.4 km paper) within
  5 min; rank correlation −0.79 (−0.43 without paper and insulation); every landed piece
  downstream, a median 4.7 km along the track and 1.0 km to its right, where the winds aloft
  blow. No model change. Approved.
- v3.4 (2026-12-21, Phase 12 slice D3, the user saw paper and insulation jitter): the light
  pieces' vertical turbulence keeps its velocity from step to step (the Langevin model in
  "Light debris"; DEB-48). v3.2's random-displacement model is right only over times much longer
  than T_L: on the 0.1 s step it gave each tracer a fresh 4–5 m jump up or down near the tornado
  (an apparent ±45 m/s), where real air at that height moves vertically at 4–7 m/s and holds its
  direction for 1–3 s. Decisions: the Langevin model with v3.2's K, because it is how turbulent
  air moves on short times and spreads pieces exactly as K does on long ones, so the suspension
  (DEB-45's Rouse profile) is unchanged; σ_w = 1.25·u*, the neutral surface layer's, because the
  subcloud layer in a tornado's inflow is mechanically mixed; T_L = K/σ_w² (Taylor's relation),
  because it keeps the long-time spread K; the exact Ornstein–Uhlenbeck step with the drift
  weighted by φ, because T_L near the ground is shorter than the step, and there it is v3.2's
  step, drift and all; with σ_w uniform in height, Thomson's well-mixed condition holds with T_L
  varying and needs no drift above. Approved.
- v3.3 (2026-12-21, Phase 12 slice D3, the user's choice): rain wets paper and insulation ("Wet
  paper and insulation"; DEB-46, DEB-47), so the radar sees them as they are (Spec 20 v1.8).
  Decisions: the rain from the echo the cold pool already samples, by the WSR-88D's own Z–R
  relation and hail cap, because that is how the radar's reflectivity becomes rain and it costs
  no new grid; rain collected as the flux relative to the falling piece, because raindrops hit
  anything their size or larger and the slower piece meets them at their fall speed less its
  own; no drying, because drying takes longer than the flights it would change; bound water
  apart for paper, because water in the fibres' walls doesn't reflect like free water; a wet
  piece heavier, so wet debris falls out sooner, as it should. DEB-45's formula restated as the
  profile the test uses (the v3.2 text gave the classical `K = κu*z(1 − z/h)` form). Approved.
- v3.2 (2026-12-20, Phase 12 slice D2, the user's choice): paper and insulation, the lightest
  debris, as tracers from the moment they leave the house ("Light debris"; DEB-41 to DEB-45; the
  v3.1 simplification narrowed). Decisions: tracers throughout, because their response time is a
  few tracer steps and none of them can damage anything (the full model would spend its cost on
  pieces that only drift); held at the first standing surface they meet, because that is what
  paper and insulation do and it keeps them out of houses (no pass-through); fixed-mass quanta
  per house, because a tracer per release would add ~40 per destroyed house; with lofting only,
  because without the storm's winds there is no tracer pool. Approved. Building it: a held piece
  is released by its motion (the wind less its fall), not the wind alone, since on a roof the
  wind alone would lift paper off every step only for it to fall back; slab sides hold, slab tops
  are ground; a detailed house holds it on its stand-in; light debris has its own random stream
  and stays out of `massBySource`; resting light pieces stay when a slab is swept. Then, seen in
  the app (EF4 wedge in town): 1,142 of 1,398 light tracers sat at ground level against slab
  curbs and 20 of ~2,900 were lofted, because nothing lifted a piece off the ground; real paper
  and insulation are suspended by the boundary layer's turbulence (u* above their falling
  speed). Added: the vertical random-displacement model below the cloud base (DEB-45), and the
  ground reflects pieces near the tornado where u* beats their falling speed. The `dispersion`
  switch (off only in tests) turns it off with the active pool's gusts.
- v3.1 (2026-12-20, Phase 12 slice D, building it): pieces below the cloud base fall as tracers
  and rejoin the active pool within 3·R_max of the tornado or 30 m of the ground, never landing
  as tracers (DEB-38 reworded: a tracer landing on a standing house would sit inside it, and
  rejoining every piece at the cloud base put a minute of each far piece's fall on the full
  model); the ledger counts each piece lofted once (DEB-16's note); lofting a sim option, off
  outside the app and the benchmark; the missing lightest debris as a simplification. Approved.

- v3.0 (2026-12-18, Phase 12, BL-038): pieces reaching the cloud base are carried by the storm
  (aloft pool: tracers with falling speeds in the storm's winds aloft) instead of removed;
  they rise, sort by falling speed, fall out downstream, re-enter the active pool below the
  cloud base or leave the map (DEB-09 reworded, DEB-36 to DEB-40, DEB-16's ledger). Approved.

- v2.15 (2026-12-14, Phase 11 slice D, BL-032 mechanism 1): a house's shift carries the sim's
  copies of heavy bodies during the engine's 8-step lag, and the debris field's light pieces,
  by one rule (`shiftCarries`: the house moved across its centre, a moved wall runs into it,
  or it lies on the roof); a carried piece keeps to the slab, which stays (`shiftTo`; a porch
  roof carried from the ground ended 4 cm inside the slab). Found by the pass-through test once
  Spec 15 v1.7's crowns changed the town's wind: a condenser drawn inside a moved house. A
  body at rest against a house or snag sleeps in the wind it came to rest in (before, only
  friction counted, and 113 bodies of the town benchmark stood still and awake); with the
  larger crowns' extra debris this keeps the town scene within its cost (Spec 18). A snag lets
  go of a body a contact pushes more than HEAVY.snagPush past it (setting it back pushed a tree
  top through a wall), and doesn't hold a hinged tree.

- v2.14 (2026-12-14, Phase 11 slice C part 2): a house that shifts carries or pushes the heavy
  bodies on and against it (DEB-35). Found when a torn roof section left on a shifted house's
  roof was pushed out through it (`check-passthrough --full`).
- v2.13 (2026-12-14, Phase 11 slice C part 2): tree debris (Spec 15 v1.2): twigs, branches, tops
  and fallen trees; heavy bodies of more than one box; a hinged body.
- v2.12 (2026-12-11, Phase 11 slice P): pieces handed in from the detail zone, caught up
  through the missed steps with the tornado of each (DEB-34; Spec 09 v0.22).
- v2.11 (2026-12-11, Phase 11 slice P, cost): a full pool was scanned twice for every piece a
  damage pass spawned (is anything resting; which is the oldest), ~6,000 checks a piece at the
  core of the EF4 town pass. The pass now lists the resting pieces once, oldest first (DEB-33);
  same results. Nothing but freezing changes which pooled pieces rest during a pass: new pieces
  start out flying, and rubble goes straight to the debris field.
- v2.10 (Phase 11 slice B, Spec 14 v1.3): contents kinds cabinet, appliance, furniture,
  mattress, fixture (component-shaped from the house's inventory), box of small contents, and
  fines (0.2 × 0.15 m plate, 0.15 kg, with multiplicity). A box that lands faster than 5 m/s
  becomes fines in place, its mass unchanged (the ledger, DEB-16, counts mass, not pieces).
- v2.9 (Phase 11 slice A, Spec 14): kinds brick chunk (14 kg), chimney course (265 kg, heavy),
  gutter length, fence panel, porch post, AC condenser (75 kg, heavy) and the porch roof
  (component-shaped, sized from the porch); spawned at their part (Spec 03 v2.7).
- v2.8 (BL-001): a heavy piece's own-house grace is taken where it was made, before its first
  step (it was taken after it, with every own surface passed meanwhile), and a surface it moves
  back toward (its center 2 cm closer than it has been) stops it from then on (DEB-23 reworded,
  DEB-32). Fixes a roof section crossing its own house's standing front slope over the ridge
  (IMP-01 on `main` after BL-029).
- v2.7 (Phase 7 slice C): the pool tells the ground track (Spec 19) when a light piece lands on
  open ground (with its speed before the step) and when it slides along it (`DebrisField.marks`);
  read-only, no effect on the debris.
- v2.6 (Phase 7): over a roughness field (Spec 17) the per-terrain tables (turbulence
  intensity, snag mean free path, bump spacing) are read at the piece's local z₀, linear in
  log z₀ between the class values (`tableAt`); a class gives its own values as before.
  Also: pieces skipped by the far-field alternate stepping, and airborne heavy pieces, now count
  in the pool's fastest and highest stats (they were counted airborne but left out of the maxima;
  found when the new terrain moved INST-10's highest piece onto a skipped step).
- v2.5: for debris replay (Spec 13): a dispersion switch (`DebrisField.dispersion`, on in every
  real run; off holds gusts at zero), and `launch` takes a piece's own state (shape and mass
  for reference missiles; lift roll, spin sign, gust, stepping phase, last-stepped time and
  ground contact for replayed pieces). The far-piece alternate stepping uses the piece's
  stepping phase (its id's parity unless set). Nothing changes for pieces made by the town.
- v2.4: heavy pieces fall from where the component stood (walls and garage doors tip over)
  instead of being placed, and snag while sliding on the ground (DEB-29, DEB-30); interior
  walls are released as wall panels where they stood, not just studs and chunks (DEB-31); a swept
  slab's heavy pieces get 2 s before what still lies there is carried off, and retired ones are
  handed back to the heavy world for it. Found by the user: walls vanished, or reappeared flat
  on the ground, and interior walls just disappeared. Suction lift on lying heavy panels was
  tried and dropped (see Decisions).
- v2.3: a swept slab carries off every piece lying on it, heavy ones included (DEB-28): since
  v2.0 heavy rubble wasn't on the list the sweep cleared, so DOD 10 slabs kept their panels.
- v2.2: pieces far from the core advanced at 30 Hz (DEB-27), for speed (an EF5 was very slow).
- v2.1: the heavy-debris world runs beside the sim (a worker in the app), its results applied at a
  fixed 8-step lag (DEB-26), at the user's request: an EF5 was very slow.
- v2.0: heavy pieces as rigid bodies (DEB-22–25), at the user's request to make town and
  detailed houses look alike: destroyed town houses left almost no rubble (wall panels and roof
  sections skimmed off with the tornado for ~1.3 km).
- v1.9: `DebrisField.launch` (a piece of a given kind, point, velocity and orientation joins the field,
  counted as spawned) and an impact observer (`onImpact`, read-only), for the wind tunnel (Spec 12).
- v1.8: drag on the ground from the piece's projected area (DEB-21). Found in the paired detail
  vs component comparison: fallen wall panels were pushed like sails (tumble-averaged area on a
  panel lying flat), slid, hopped, flew into neighbors and knocked their walls down, so town
  houses lost all their walls and material at 110–150 mph.
- v1.7: rough ground (DEB-19); tumbling starts only half a length clear of the ground (DEB-20). Found by the user: small pieces such as siding and drywall
  kept sliding along the ground instead of hopping and getting airborne again, as they do on
  real rough ground.
- v1.6: lift on the ground is upward suction, and lift-off sets the nose-up tumble sense
  (DEB-18); pieces on the ground feel the wind at 0.2 m; slabs are ground (Spec 10). Found by
  the user: debris on the ground kept sliding and almost never got airborne again. Half the
  sheets tumbled in the down-lift sense, so on the ground their lift pressed them down, and
  sliding pieces read the wind at a few millimetres. In an EF4 pass, re-lofting rose from 10% of
  grounded pieces to 29%, and half as many pieces ended up on the ground at all.
- v1.5: pieces hit component houses (Spec 10): bounce, go through broken windows, or lodge in
  walls and roofs; lodged pieces fall free when their surface fails. Each piece records its
  source house's position for spreading representative copies.

- Pieces settling flat keep their heading (was a yaw derived from the piece id), so a piece
  that lands doesn't twist (Phase 5 slice B).

- v1.4: component spawning, rubble, mass bookkeeping, frozen (not erased) overflow, debris
  field drawn with multiplicity (DEB-14 to DEB-16; DEB-06 updated). Found by the user: hardly
  any debris was left in town (about 7 pieces and 0.2 t per destroyed house).
- v1.3: turbulent dispersion (per-piece gusts) and random lift roll (DEB-13). Found by the
  user: each house's debris landed in a thin straight streak, sorted by kind.
- v1.2: permanent debris field (DEB-11); snag release depends on wind direction (DEB-10);
  landing-spread validation (DEB-12). Found by the user: debris landed in a single narrow
  band 100–250 m right of the path. Causes: recycling erased earlier debris, near-ground wind
  was too strong (Spec 01 v1.5), and snagged debris escaped whenever drag beat 3× its weight,
  so it rode along with the tornado for ~1 km.
- v1.1: cap lowered to 3,000: a full pool of 6,000 airborne pieces cost ~220 ms per simulated
  second. A worker thread is a Phase 6 option.
- v1.1: snagging on obstacles while sliding (DEB-10).
- v1.1: static holding friction μ_s = 1.2 for landed debris (snagging).
- v1.1: pieces above the cloud base are removed as lofted into the storm (DEB-09), since the
  model has no storm flow there and they otherwise hung aloft and filled the pool; debris
  stepped at 60 Hz for cost.
- v1.0: written and approved for Phase 3.
