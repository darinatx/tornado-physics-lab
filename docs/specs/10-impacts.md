# Spec 10 — Debris Impacts

Status: Approved (v0.31) — Phase 6 slice A (impact physics and component houses) and the first
part of slice B (detail-zone pieces hit the houses around them). The rest of slice B is outlined
at the end.

## Purpose

Flying debris is one of the main ways tornadoes damage buildings: it breaks windows (which
opens the house to internal pressure), punches through walls and roofs, strips siding and
shingles, and heavy pieces knock walls down. This spec makes the debris of Spec 04 hit the
houses it meets, with damage decided by the impact's momentum and energy against test values
for each kind of surface. Pieces no longer pass through standing houses.

## Model

### Envelope

A component house's envelope is a convex solid in its local frame (Spec 03 axes, including any
shift off the foundation): the box |x| ≤ W/2, |z| ≤ D/2, 0 ≤ y ≤ y_eave, under the two roof
planes y ≤ y_eave + rise · (1 − |z| / (D/2)), with y_eave = slab top + wall height. The
overhang isn't part of the solid. The surface is divided into what stands there:

| Surface | Where | Component |
|---|---|---|
| Wall face | eave walls (±z), end walls (±x) up to y_eave | the wall panel at that position along the face |
| Window | the pane's 1.2 × 1.2 m square in its panel | the pane |
| Garage door | 4.9 × 2.2 m in its panel | the garage door |
| Gable | end walls above y_eave | the end wall's panel at that position (no windows) |
| Roof plane | front and back slopes | the roof section at that column, slope and row |

A two-story home (Spec 22) is the same solid, taller: each wall point belongs to the panel of its own
story, and its upper floor is one more surface, hit from above and below and at its rim, while it stands.

**Openings** are where the surface is gone: a failed wall panel (and the gable above it), a
broken pane, a failed garage door, a roof section whose deck or bay has failed. A swept house
has no envelope.

Decisions:
- Convex solid, no overhang: a few-percent area error at the eaves, and it makes the hit test
  an exact segment clip.
- Surfaces belong to components already in Spec 03, so every impact changes something the
  damage model, the survey and the inspector already know about.

### Hit detection

Every debris step (60 Hz), each airborne or sliding piece's center moves along a segment.
For each component house near the segment's end, the segment is clipped against the envelope
(Cyrus–Beck):

- **Entering** (starts outside, crosses a surface): if the crossing point is on an opening,
  the piece passes in, and the rest of the step is clipped from inside (it may still leave
  through a standing surface in the same step: a corner cut; it then stops on its own path,
  1 cm short of that surface, v0.18); otherwise it is an impact on that surface.
- **Leaving** (starts inside, crosses a standing surface from inside): the piece bounces back
  inside, with no damage (debris that got into a house stays in it until an opening lets it
  out).
- Pieces that start inside and leave through an opening pass freely.

**Piece size.** The piece touches a surface when its box does, not its center: from outside,
each plane of the solid is moved out by half the piece's box extent along that plane's normal
(in its current orientation); from inside, moved in by it. A piece that turns into a surface
without its center moving (tumbling next to a wall) is a hit at the start of the step on the
least-penetrated plane. The contact point (the center projected onto the real surface) picks
the component. A step that moves into a standing surface stops at it even when the piece's
velocity no longer points into it (v0.19: a landing in the same step took that speed); with
no normal speed left, that contact is not an impact.

**Slabs.** Every house keeps its slab, a 0.3 m concrete box (component houses: 0.3 m wider
than the walls on each side, as drawn; detailed houses: flush with the wall frames), even when
everything on it has gone. A piece low on the ground that runs into a slab's side bounces off
it like a curb (no damage). A piece on or above a slab has the slab top as its ground: it
lands, slides and rests there, and rubble that falls onto a slab lies on it.

A wall panel that falls outward pivots on the slab's outer edge and comes to rest leaning:
its base on the slab top at the edge, its top on the ground (a wall slides off its sill as it
tips over; lying flat, half of it would be inside the slab's overhang).

Nothing stays inside a slab: a piece whose box ends a step overlapping one (after a bounce at
a wall's base, tumbling, or spawning) is pushed out the shortest way, up onto the top or out
past the nearest side, and loses its speed into the slab; a piece whose center is off the slab
always goes out past the side (it can't hang half on the slab). Neither goes out through a standing wall
of the house (v0.23): it goes up instead, and in a house shifted off its slab the slab's height is its
floor while it lies across the slab's edge inside the walls. A box within 1 cm of the top
counts as resting on it, but a center below the top never does (v0.19: a sheet thinner than
2 cm landing fast from beside the slab ended with its center just inside it). This is checked after the
piece has moved, bounced and snagged. A piece that snags while sliding on a slab is laid flat
on the slab top. A piece that slides off a slab's edge in a step (v0.19) falls from it: it
neither snags nor hits a bump in that step, since it is no longer on what it slid on (laid flat
on the ground beyond the edge at once, its path cut through the slab's corner, and inside a
house shifted off its slab, through the floor).

Decisions:
- Box extent along each plane normal (the exact separation for a box against a plane): cheap
  (seven dot products per house tested), and long siding strips and lumber no longer poke
  through walls. Debris is stepped at 60 Hz, so a 60 m/s piece moves 1 m per step and the
  segment test never tunnels.
- The slab is a step to climb, not a ramp: a piece crosses onto it only from above (flying or
  bouncing), as debris against a real 0.3 m slab edge does.
- Off the edge, it falls (v0.19, BL-001): snagging and bumps are the ground's obstacles under
  a sliding piece; a piece that ran off the slab this step has nothing under it yet. The 0.3 m
  fall takes 0.25 s, so the piece reaches the ground a few steps later, and only then slides,
  snags or rests there.
- Detailed houses (Spec 09) are skipped until slice B.

### What an impact does

The impact's measures use the normal component of the piece's velocity, v_n = −v·n̂ (n̂ the
outward surface normal):

```
momentum   p = m · v_n                     (kg·m/s)
energy     E = ½ · m · v_n²                (J)
```

Each surface has one or more failure modes with lognormal fragility (median, β). Strong
construction (impact-rated windows) multiplies the glazing threshold by 1.4, as in Spec 03.

| Surface | Mode | Measure | Median | β | Applies to |
|---|---|---|---|---|---|
| Window (annealed) | breaks | p | 4.7 kg·m/s | 0.3 | sheets (shingles, siding, sheathing: edge or face contact) |
| Window (annealed) | breaks | p | 10.5 kg·m/s | 0.3 | rods (lumber: the blunt end or side spreads its contact) |
| Window (annealed) | breaks | p | 0.4 kg·m/s | 0.5 | compact pieces (shards, rubble chunks: hard corners) |
| Wall (vinyl siding, 12 mm OSB) | perforated | E | 250 J | 0.4 | rods and compact pieces under 60 kg |
| Roof (shingles, 12 mm OSB deck) | perforated | E | 250 J | 0.4 | rods and compact pieces under 60 kg |
| Garage door (steel, foam core) | perforated | E | 150 J | 0.4 | rods and compact pieces under 60 kg |
| Vinyl siding | torn | E | 15 J | 0.5 | any piece hitting a wall face |
| Shingles | torn off | E | 60 J | 0.5 | any piece hitting a roof plane |

Sources and checks:
- Glass: momentum predicts breakage better than energy (Shah 2008, Masters, Gurley, Shah &
  Fernandez 2010, *Engineering Structures* 32:911, ~600 impacts; Bole 1999 found 2×4s of equal
  energy gave very different outcomes).
  - Sheets: full-weight asphalt shingles on 0.6 × 0.6 m and 0.6 × 1.2 m panes of 3.18 mm
    (1/8 in) annealed glass broke them at a mean momentum of 4.71 and 4.8 kg·m/s (pane size
    didn't matter), range 2.35–7.04, at about 12 m/s; flight mode (autorotation or tumbling) and
    shingle age didn't matter (Shah 2008, UF thesis, Table 3-2 and §5.1.1, the data behind
    Masters et al. 2010). The lab scatter is β ≈ 0.2; 0.3 adds impact point, angle and edge
    support in real windows. NAHB Research Center (2002, for HUD) found 50% breakage for
    shingles at 0.2–1.2 lbf·s (0.9–5.3 kg·m/s) over thinner panes as well (2.38–3.97 mm).
  - Rods: NAHB (2002) found 50% breakage for 2×4s at 2.3–2.5 lbf·s (10.2–11.1 kg·m/s).
  - Compact pieces: no direct test. Hard point contacts break annealed glass at very low
    momentum (the ASTM E1996 small missile, a 2 g steel ball at 39.6 m/s, 0.08 kg·m/s, is what
    impact-rated glazing must survive; Beason 1974 found steel-ball size the main factor), and
    blunt wood takes ~10. 0.4 is an estimate between them, kept from v0.1.
  - Strong houses ×1.4: going from 3.18 to 4.76 mm annealed glass raised the breaking momentum
    by about that much (Shah 2008: 4.7 → 6.6 kg·m/s), matching Spec 03's glazing factor.
  - At storm speeds every family still breaks glass easily: a 1 kg shingle at 10 m/s carries
    10 kg·m/s, a 4.5 kg stud at 10 m/s 45.
- Walls: a 4.1 kg (9 lb) 2×4 at 15.2 m/s (34 mph, ~470 J) went through vinyl- and
  fiber-cement-sided walls with 1/2 in. OSB sheathing (BIA-sponsored test, reported by NAHB);
  Texas Tech found 2×4 missiles pass through wood-frame walls with little damage to the
  missile; tornado shelters are designed for a 6.8 kg (15 lb) 2×4 at 44.7 m/s (100 mph,
  6.8 kJ; FEMA P-361 / ICC 500). Median 250 J gives a 95% chance for the 34 mph test and
  certainty at the shelter missile.
- Siding: vinyl siding is brittle in impact (a few joules cracks it in ASTM D4226 dart tests);
  tearing it off the nails takes more, hence 15 J.
- Shingles: UL 2218 hail-impact classes (steel balls, 5–30 J); ordinary shingles crack at the
  low end, and tearing them off takes more, hence 60 J.

Sheets (shingles, siding, plywood, wall and roof panels) don't perforate: their contact
spreads over an edge or face. Pieces of 60 kg or more are panels and sections whose effect is
the impulse load below.

**Fragility draws.** A pane's breaking threshold is a property of that pane (its flaws), fixed
per house and pane by a hash of their ids, so repeated hits on one pane meet the same
strength. Siding and shingle thresholds are likewise per component. Perforation depends on
where it lands (on a stud or between studs) and how the piece is turned, so it's drawn per hit
from the debris field's seeded RNG.

**Impulse load.** Every impact on a wall face or garage door also pushes on that component:

```
F = min( m · v_n · (1 + e) / τ ,  σ_c · A_c )
e = 0.2 (restitution), τ = 0.1 s (contact time), σ_c = 5 MPa, A_c = the piece's smallest cross-section (width × thickness)
```

τ is the wood-on-wood contact duration used in Spec 09 (framing crushes and flexes); σ_c is
lumber's crushing strength perpendicular to the grain (~4–7 MPa), so a piece can't deliver
more force than its own end crushes at. F spread over the component's area is an equivalent
pressure, added inward to that component's net load at the next damage evaluation (Spec 03).
Quasi-static: a wall panel's natural period (~0.05–0.1 s) is close to τ, so dynamic
amplification is about 1. Impacts on roof planes push down, which Spec 03's uplift checks
don't use, so on a component house they cause only perforation and shingle damage; a detailed
house takes the push on the sheathing panel hit (below).

**Where it hit** (v0.17). Every hit keeps its point on the house. On a detailed house the hit
tears the actual member: a torn-shingle hit takes the shingle patch member nearest the point off
its nails and sealant, a torn-siding hit the siding course nearest it, and the push goes into the
roof sheet or wall frame struck.

**Damage areas.** One hit damages a patch, not a whole component:

- A torn siding hit strips 0.5 m² from its panel; the panel's siding counts as failed (Spec 03,
  released as debris) once half its area is stripped.
- A torn-off shingle hit removes 0.5 m² from its section; the section's covering counts as
  failed once half its area is gone.
- A perforation makes a 0.04 m² hole (the piece plus torn sheathing).

For the survey, any siding stripped by debris counts as DOD 1 and any shingles torn off as
DOD 2 (visible damage, as a surveyor sees it); DOD 4's 20% covering rule uses the lost area.

**Internal pressure.** Holes from perforations are openings in Spec 02's internal-pressure
rule (their area at their face's C_p). The house counts as breached (fast pressure venting)
once its holes add up to 1 m², about one window's worth.

### What happens to the piece

| Outcome | Piece |
|---|---|
| Broke a window | goes through into the house at 80% of its speed |
| Perforated | lodges: it stops, stuck through the surface along its flight direction with 0.2 m inside, and joins the debris field; if that surface later fails, it falls free again |
| Otherwise | bounces: v_n → −e·v_n (e = 0.2); tangential speed reduced by friction μ = 0.5 against the normal impulse; placed just outside the surface |

Sliding pieces stop against walls this way, so debris piles up against houses.

### Arrivals and sustained contact (v0.18)

An impact is a piece **arriving** at a surface. A piece held against a house by the wind
(siding pinned to a wall, a sheet pressed on a roof) is in one **contact episode**, not hitting
it again every step:

- Each piece remembers its last contact with a house: which house and plane, and when.
- A contact (a step whose segment meets a standing surface from outside) starts a new episode,
  and is resolved as an impact (with its copies, impulse load and damage, as above), when the
  piece's last contact was with another house or another plane of this one, or ended more than
  **0.1 s** before (the gap).
- Any other contact continues the episode: it is a **press**, not a hit. The piece stays
  outside the surface (placed just outside it as in a bounce), its normal speed goes to zero
  (it doesn't rebound), and friction acts against the normal impulse it gave up. Nothing is
  resolved: no damage, no copies, no impulse load, no impact counted. The episode's time moves
  to this contact, so a piece pressed every step stays in one episode for as long as it is
  held.
- The same rule holds for the detail zone's light pieces (they follow Spec 04 too): a stand-in
  hit or a glass hit on a detailed house counts only on arrival, and a press stops the piece
  without rebound.
- Rigid bodies (detail-zone chunks and the heavy-debris world, Spec 04 v2.0) report a contact
  force every step they touch a stand-in or a house; the equivalent speed F·Δt / m of a body
  held there by the wind is the same a·Δt artifact. Each episode (per body, house and plane, the
  same 0.1 s gap) is reported as one hit; the solver's own contact response is unchanged.
- *(v0.25)* **How hard a heavy body hits** (the heavy-debris world, vehicles included). The solver spreads an arrival over
  up to three steps, and a step's impulse can hold the last one's again. So the hit is the sum of that surface's impulses on it
  over the episode's first three steps, per mass, but **at most the change of the body's own velocity** over those steps in
  the direction the surface pushed it: v_n = min(ΣJ / m, Δv·n). What is left under the contact threshold
  (`HEAVY.hitWeights` times its weight for a step, about 0.5 m/s) isn't an impact. A body jammed in a wreck is pushed hard by
  its other contacts, and the wind pins one to a wall, while it hardly moves: those are loads, not arrivals.
  The hit is reported at the end of its third step (0.05 s), within the impact's own duration τ.

Decisions:
- Why: at a 60 Hz step the wind re-accelerates a light piece pinned on a wall by a·Δt each
  step (a 3–7 m/s "approach" for siding), so the step itself made a new 3–7 m/s impact each
  time, forever (BL-031: in an EF4 town pass, 84% of all impact events, and about half of the
  damaging ones, came from pieces pinned against one wall). Real chatter at e = 0.2 returns
  at 0.2× each time (the wind gives back on the way in what it took on the way out) and dies
  out within milliseconds: the piece then rests pressed against the surface.
- A press carries no extra load: the wind force on a pinned piece goes into the wall, but the
  piece covers the patch of wall the wind would have pushed on, so the wall's wind load already
  includes it (to within the piece's drag coefficient; the cheaper, equally realistic choice).
  A heavy piece leaning on a wall under its own weight does add load, but little: a 100 kg panel
  leaning at 30° pushes about 280 N, against the several kN of wind on a wall panel.
- The gap is the impact contact time τ = 0.1 s: two contacts closer than one impact's own
  duration are one contact. It also spans a far piece stepped every other step (Spec 04 v2.2).
  A piece that leaves and comes back within it returns at most at its own rebound speed (e·v,
  ≤ 4% of the arrival's energy), so a separation distance test (a per-step check) would only
  re-arm hits too weak to matter; time alone re-arms.
- Per plane, not per house: a piece that leaves a wall round a corner and meets the next wall
  is a new arrival there.
- This also covers a piece pressed onto a roof plane by the wind (BL-011's airborne part).
  Pieces that come to rest on a roof under gravity are BL-011 itself (parked): resting is
  decided by Spec 04's rest rule, unchanged here.

### Representative pieces

A simulated piece stands for `represents` real objects (Spec 04) that left the house together
and fanned out on the way (DEB-13: across-wind spread 8–40% of the distance). When it hits,
its copies hit around the same point: each copy's point is scattered on the surface plane
with σ = 0.15 × the distance the piece has traveled from its source house (0.5 m to 10 m),
and each copy that lands on the solid is its own impact at that point, with its own surface,
window and draws. Copies that land off the envelope miss. The piece's motion and its impulse
load are its own (the copies arrive spread out in time). At most 64 copies are evaluated per
hit.

### Timing

Hits are found during the debris step and queued on the house; the house's next damage
evaluation (30 Hz) applies them first, then the wind loads. A house with queued impacts is
evaluated even when it would otherwise be skipped (calm, or out of range). Failures caused by
impacts are recorded like any other (and release their debris), marked with their cause and
the missile.

### Detail-zone pieces and the houses around them (slice B, first part)

Pieces from detailed houses live in the detail physics (Spec 09): rigid chunks in Rapier, light
pieces on the Spec 04 model inside the same engine. They hit the houses around the zone too:

- **What the engine knows.** With every detail step, the sim sends the state of each house
  in town whose damage changed since it last sent it: which wall panels, panes,
  garage door, roof sections and bays still stand, whether it is swept or shifted, and whether it
  is in the detail zone itself. Steps are processed in order, so the engine always sees the same
  states at the same step, and runs stay deterministic whatever the worker timing or count.
- **Stand-ins.** Each physics group builds static colliders for the houses within 100 m of its
  own houses, and for any house a moving piece comes within 30 m of: every slab, and for houses
  on the component model their standing wall panels (with holes where a window or the garage
  door is broken), roof sections and gables, as drawn. A house's stand-ins are rebuilt just
  before the physics step after its state changes (Rapier's queries see added or removed
  colliders only after a step). A house's own stand-ins in its group stay until all its members
  are built. Detailed houses in other groups appear through their stand-in (below): the
  walls, windows and roof still standing in their own group, as of the bounded lag.
- **Light pieces** sweep their box along each step's motion against everything fixed (standing
  detailed houses, rubble, stand-ins), stop where it first touches and bounce (restitution 0.2,
  friction 0.5), land on other houses' slabs and are pushed out of them as town debris is. A
  piece that turns into a surface during a step is put back as it was turned before. A piece
  still tangled in its own house where it tore off is let work itself free.
- **Rigid chunks** collide with the stand-ins like anything else, with soft CCD so a fast chunk
  can't skip through a thin wall or slab edge in one step: the look-ahead is 1.5× the farthest
  any part of the body can move in the step (its speed plus its spin times its radius), and at
  least 0.5 m (v0.13).
- Impacts on stand-ins don't damage the houses they stand for yet (they stop the pieces only).

**Town debris and detailed houses.** The town's debris (main thread) hits each detailed house
through a component-model copy of it: a wall panel stands while its wall frame stands in the
detail physics, a window while its glass does, the garage door likewise, a roof section while
at least half its roof sheets do, a bay while any of its rafter pairs does. The copy follows the
members' first moves as of the newest detail step whose results are certain to have arrived
(the step count minus the bounded lead, Spec 09), so the same seed gives the same copy at the
same step whatever the worker timing; it lags the detail physics by at most 0.25 s. Hits on it
bounce, pass through broken windows, or perforate and lodge (below).

**Nothing inside anything fixed.** After every step:
- A light piece that ends overlapping something fixed (other than its own house while still
  tangled there) goes back to where and how it was, or, if it already overlapped, is pushed out
  1 cm at a time along the surface's normal until clear.
- A light piece's body in its first half second (still on Rapier) is checked the same way after
  the physics step and pushed out. (Full CCD was tried for these bodies and dropped: Rapier's
  time-of-impact search could hang on a body wedged between shapes.)
- "Out" for a body is the side of the surface it was on before the step: the surface's normal
  toward where it was then (a piece inside a house, in through an opening, is pushed back in,
  not out through a standing wall). Only a piece that already overlapped the surface then (or a
  light piece on the debris model, which goes back to where it was unless it already overlapped)
  falls back to away from the house the surface belongs to (in a thin layer — siding,
  sheathing, glass — the raw contact normal can point into the house), never downward.
  *(v0.27)* From a typed building's parts (Spec 22: solid, each its own box) it is the side of the part the piece is on,
  and that can be down: under a roof, an upper floor or the wall over an opening, whatever hangs clear of the ground. Of a part that
  reaches the ground, down is never out.
  *(v0.31)* A two-story home's upper floor has the home's rooms on both sides of it, so out is up or down, toward the side the piece's middle is on.
  Only a piece against the floor's rim from outside the walls goes outward, as from a wall.
- Each push moves the body's colliders with it at once, so a body moves out only as far as it
  overlapped (to within the 1 cm step).
- *(v0.26)* **No loose body ends a step sunk into a slab**, whatever its weight, its own house's slab included. Rapier's contacts
  are soft: a rafter or a wall section landing at 5 to 25 m/s ended steps up to 0.4 m into one and rose out of it over the next
  steps. One of its solids more than 1 cm in (IMP-16's "resting on it") is set back to the slab's surface the shortest way, up onto the top or out
  past the side, and what is left of that point's speed into the slab is taken out by an impulse there (an
  inelastic contact: it can turn the body, and adds no energy). A solid whose middle is within the house's walls goes up, never out
  under a wall. Trees are left to their hinge (none sinks). A light body squeezed between a slab and something else (pushed clear of a wreck
  lying over it, it was in the slab again), or that no push frees, keeps the pose it began the step with, and stops.
- *(v0.28)* **Nor in a standing wall, roof or floor of the town's buildings**, typed or on the component model. Until now only pieces under 40 kg were
  set back out of those. A heavier body more than 1 cm into one after the physics step goes back out through the face it was wholly outside of
  before the step (past an edge, along the line between the two then), and what is left of that point's speed into it is taken out as at a slab. One that
  can't be freed, squeezed between two parts or between a part and a slab, goes back to where it was, and stops. A body is looked at only near a
  building, and once a point of it may have moved 1 cm since the last look. Trees are left to their hinge. A standing
  detailed house's own members aren't covered: Rapier's contacts are all that keeps a heavy body out of those. A mobile home that
  slides goes 1.2 m in one step, and takes the pieces in its way along (Spec 22 v1.17, BLDG-31) *(v0.29)*.
- *(v0.26)* The town's slab rule ("out past the side" where a piece's middle is off the slab) takes a piece for its box in plan. An 8 m strip of
  fascia passing over a slab's edge, touching nothing, was set 4 m aside in one step. A light piece that its own shape has just
  been found clear of everything by is only settled by that rule (5 cm at most).
- Fixed things (the ground, slabs, standing houses, stand-ins) are one collision group that only
  meets moving pieces, and slab colliders reach 0.5 m into the ground: a sheet sliding flat along
  the ground otherwise met the slab's bottom edge right at the ground and slipped under it. *(v0.26)* So do the lowest walls of
  the typed buildings (Spec 22) there, and a mobile home's piers: a siding strip sliding at 14 m/s had gone under an
  apartment building's wall and on inside.
- Every house in town is sent to the detail engine (pieces can fly far), not just those near
  the zone; stand-ins are built near moving pieces.
- The town's debris: a piece whose center is over a slab stands on it (nothing gets under a
  slab), and all rubble, leaning or flat, is pushed clear of slabs when placed.

Decisions:
- Send states, not geometry: the engine keeps its own copy of each house (never the sim's
  object, which an in-process engine shares) and builds the shapes itself.
- Slabs flush with the ground, not reaching into it: overlapping the ground collider made Rapier
  pair every slab with it each step (~6 ms per step with nothing moving); soft CCD covers
  tunneling instead.

## Interface

```ts
// src/core/impact/envelope.ts (pure)
function clipEnvelope(b: Building, from: Vec3, to: Vec3): EnvelopeHit | null;
// src/core/impact/impact.ts (pure)
function resolveImpact(b: Building, hit: EnvelopeHit, missile: Missile, rng: () => number): ImpactOutcome;
function impulseForce(missile: Missile, vn: number): number;
function applyImpacts(b: Building, time: number, record: Recorder): boolean;  // used by updateBuilding
// src/core/debris/field.ts
step(dt, s, terrain, checkResting, time, cloudBase, targets?: ImpactTargets): void;
```

## Parameters

Fragility table above; e = 0.2, μ = 0.5, τ = 0.1 s, σ_c = 5 MPa; patch areas 0.5 m², hole
0.04 m², breach at 1 m² of holes; copy scatter 0.15 × distance (0.5–10 m), 64 copies at most.
Values live in `src/config/impacts.ts`.

## Acceptance criteria

- **IMP-01**: A piece whose step enters a standing part of a house's envelope ends outside it,
  never inside a wall or roof; a piece entering through an opening (failed panel, broken pane,
  gone roof section) passes in; a piece inside a house can't leave through a standing surface.
- **IMP-02**: A hit is assigned to the surface it lands on: the pane, the garage door, the wall
  panel (including the gable above an end wall) or the roof section at that point.
- **IMP-03**: A window breaks exactly when the normal momentum exceeds that pane's threshold;
  the threshold medians and β follow the table by piece family (sheet, rod, compact), are 1.4× for strong houses,
  and are the same for every hit on one pane.
- **IMP-04**: Rods and compact pieces under 60 kg perforate walls, roofs and garage doors
  according to the energy fragility; sheets never do. A perforating piece lodges in the
  surface, along its flight direction, and falls free if that surface later fails.
- **IMP-05**: Siding and shingles lose 0.5 m² per tearing hit; the component fails once half its
  area is gone; any loss counts for DOD 1 / DOD 2.
- **IMP-06**: Impulse load: F = min(m·v_n·(1+e)/τ, σ_c·A_c) on the struck wall panel or garage
  door, applied at the next evaluation even if the house would be skipped as calm; a heavy
  enough impact fails a wall panel that the wind alone would not.
- **IMP-07**: Holes count as openings in the internal-pressure rule, and 1 m² of holes breaches
  the house.
- **IMP-08**: Bounce: after a non-damaging hit the normal speed is reversed and scaled by e, and
  the tangential speed doesn't increase.
- **IMP-25**: Arrivals: a piece's first contact with a plane of a house is resolved as an
  impact; further contacts with that plane within 0.1 s of the last are presses (no impact
  counted, no damage, no impulse load; normal speed to zero, tangential not increased, the
  piece ends outside the surface); a contact more than 0.1 s after the last, or on another
  plane or house, is a new arrival. A piece pinned on a wall by a steady wind makes one impact,
  not one per step.
- **IMP-26**: The same in the detail zone and for rigid bodies: a light piece held against a
  town house's stand-in reports one hit on arrival, not one per step; a rigid body's contact
  force on a stand-in or house plane is reported once per episode.
- **IMP-30** *(v0.25)*: A heavy piece's hit on a building is what it lost there: over 60 throws of a panel at a wall at 8 to
  40 m/s, turned every way, the median hit is within 5% of the momentum it lost toward the wall in the three steps of the hit, nine in ten are
  over 0.85 of it, and none is over 1.05 times it. A piece jammed against a wall makes no hit harder than it moves, however
  hard it is pushed; one that touches two surfaces in turn makes a hit per arrival at each (three at most in a throw), not one at every change.
- **IMP-09**: Representative copies: a piece standing for N objects produces up to min(N, 64)
  impact evaluations scattered around its hit point by the specified σ; only its own impulse
  loads the component.
- **IMP-10**: Impact failures are recorded with cause "debris" and the missile's kind, mass and
  normal speed; the inspector shows how many of each part debris broke.
- **IMP-11**: Same seed → identical impacts and damage.
- **IMP-12** *(validation)*: Reference tests reproduced by the model: a 4.1 kg 2×4 at 15.2 m/s
  end-on perforates a standard wall with probability ≥ 90%, the 6.8 kg 2×4 at 44.7 m/s with
  ≥ 99.9%. Glass, over standard panes: a shingle at 4.71 kg·m/s breaks 40–60% of them (Shah
  2008's mean), at 2.35 kg·m/s ≤ 5% and at 7.04 kg·m/s ≥ 85% (the lowest and highest seen);
  a 2×4 breaks ≥ 40% at 10.2 kg·m/s and ≤ 60% at 11.1 kg·m/s (NAHB 2002's 50% range); a
  0.25 kg shard at 1 m/s breaks ≤ 50%.
- **IMP-14**: A piece's size counts: a long piece's box never reaches into a standing wall it
  is flying at (it is stopped when its box touches).
- **IMP-15**: Slabs: a piece sliding into a slab's side stays outside it; a piece falling onto
  a slab comes to rest on its top; a swept house's slab still does both.
- **IMP-16**: Nothing ends a step inside a slab: a piece overlapping one is pushed out the
  shortest way (onto the top or past the nearest side), no piece over a slab ends with its
  center below the top, and a piece snagging on a slab lies on its top.
- **IMP-27**: A piece sliding off a slab's edge falls from it (v0.19): it is never set down on
  the ground beyond the edge in the step it leaves, even where every slide snags, and inside a
  house shifted off its slab its path doesn't cross the floor.
- **IMP-29** *(v0.23)*: The slab never puts a piece out through a standing wall of its house: one lying
  across the slab's edge inside a shifted house, or that runs into the slab's side, comes to rest at the
  slab's height; with that wall down it goes out past the side. In a house on its slab, a long piece against
  a wall from inside, dipping into the slab, goes up.
- **IMP-31** *(v0.26)*: No solid of a detailed house's loose piece ends a step more than 2 cm inside any slab, its own house's
  included: a rafter thrown down onto one end or flat at 5 to 25 m/s, a wall section, a light strip. One that runs into the slab's side
  goes out past it, one within the walls goes up, and the correction adds no energy. One squeezed between a slab and something fixed
  over it stays where it was. A light strip crossing a slab's edge isn't set aside. The checker's point for a member lies on the member.
- **IMP-32** *(v0.27)*: A detailed house's loose piece stuck 1 to 10 cm into the underside of a typed building's roof, sloped roof or upper
  floor comes out under it, never through its top, as a body and as a light piece. One stuck in a part that reaches the ground isn't
  pushed into the ground.
- **IMP-33** *(v0.28)*: No body over 40 kg ends a step more than 2 cm inside a standing wall, roof or floor of a typed building or a
  component house: a rafter pair, a wall section and a piece of roof thrown at 8 and 25 m/s, turning or not, and a wall section leaning on
  a wall when a piece ten times its weight runs into it at 6 to 30 m/s. That one stays outside, and the heavy piece isn't thrown back faster than it came.
  The same for the plant room on a tower's roof. A house that shifts off its slab pushes a piece asleep in its way ahead of it.
- **IMP-34** *(v0.31)*: A detailed house's loose piece stuck 1 to 10 cm into the upper floor of a two-story home around the zone comes out on the side
  its middle is on: under it from its underside, on it from its top, in the middle of the floor and near a wall, as a body and as a light piece. No other
  part of the home pushes a piece down into the ground.
- **IMP-28**: A piece that lands on a slab at a wall's foot in the step it reaches the wall
  stops at the wall, from outside or inside, though the landing took its speed into the wall
  (v0.19).
- **IMP-17** *(validation; a strip under a wall in unit tests)*: Detail-zone pieces hit the houses around them: in the detail
  pass-through check (12 s, 30 detailed houses at the town center), no detail member crosses
  another house's standing wall or roof or ends up inside its slab (about 1,600 before), and
  every house within reach of a physics group has stand-ins that match its state. *(v0.26)* The same in 30 s of an EF4 over
  each of three detail spots with other buildings beside them, in the mixed and in the houses-only town, for every member, tree and piece of
  debris; and the alarm for impossible values (Spec 08, SIM-18) finds nothing.
- **IMP-19** *(validation)*: In a 20 s town pass with up to 3,000 debris pieces, no debris or
  rubble crosses any house's standing wall or roof or ends up inside any slab.
- **IMP-18**: Town debris hits a detailed house's stand-in: its panels, windows, garage door,
  roof sections and bays stand exactly while their members (as listed above) have not moved as
  of the cutoff step, and a piece thrown at a standing wall of a detailed house bounces off it.
- **IMP-20**: Damage both ways: a detail piece hitting a town house's stand-in queues an impact
  on that house's component (resolved with the town rules) at the cutoff step; town debris
  hitting a detailed house's stand-in reaches the detail engine and breaks a pane above its
  threshold or loads the hit member; the same seed gives the same impacts at the same steps
  whatever the worker timing.
- **IMP-22**: Perforation of detailed houses: a town piece that perforates a detailed house's
  stand-in lodges in it (never bounces off a surface it perforated) and falls free once the
  stand-in shows that surface gone; the detail engine counts the hole as an opening at its face
  in the internal pressure, and 1 m² of holes breaches the house.
- **IMP-23**: Roof and siding hits on detailed houses: a town piece whose hit tears shingles
  takes the shingle patch member nearest the hit off its fasteners (one connection failure
  each, by impact), a torn-siding hit the siding course nearest it, and every roof hit adds its
  impulse force to the roof sheet nearest the hit, inward along its normal.
- **IMP-21**: Glass in a detailed house breaks when a piece hits it with momentum above the
  pane's threshold (and not below), whole pane at once.
- **IMP-13** *(validation)*: In an EF4 pass through the town, debris breaks the first window
  of some houses (before the wind broke any there), lumber lodges in walls (at some point in the
  pass; most falls out again when its wall comes down), no piece is left inside a slab, and the
  debris mass ledger still balances (DEB-16). The isolated-house calibration (DMG-04) has no debris and is
  unchanged.

## Simplifications / out of scope

- Hits between town debris and detailed houses, and detail pieces and town houses, take
  effect up to 0.25 s after they happen (the fixed lag that keeps runs deterministic).
- *(v0.25)* A heavy piece at rest against a wall that another body knocks into it makes a hit only of the speed it gains
  and loses there within three steps; the rest of the push reaches the wall as a load, which the wall doesn't feel.
- Pieces don't hit each other.
- Partly stripped siding and partly torn-off shingles on component houses aren't drawn until the
  component fails (drawn marks were tried in v0.17 and removed at the user's request).
- Roof impacts don't push a component house's roof sections down (its checks are for uplift);
  impacts don't weaken connections without failing them (no fatigue).
- A detailed house's shingle patch members are about 0.7 m² (a quarter sheet), so a torn
  shingle hit removes that much, not the component model's 0.5 m².
- Debris inside a house falls to the slab; it doesn't hit interior walls.

### Damage both ways (slice B, second part)

Stand-ins stop pieces; this makes their hits count, deterministically, at the same fixed lag
the stand-ins already use (results for detail step n are applied at the sim's detail step
n + lead, which they are certain to have reached):

- **Detail pieces on detailed houses in other groups** (v0.11): the same, on the house's
  stand-in, which forwards the hit to the detail engine as below.
- **Detail pieces on town houses.** Each stand-in collider knows the component it stands for
  (wall panel, pane, garage door, roof section, gable). A hit on it — a Rapier contact between a
  moving piece and the collider, or a light piece's sweep stopping at it — is reported with the
  piece's mass, shape family and normal speed (from the contact impulse: v_n = J / (m·(1 + e))
  for rigid pieces). The sim resolves it with the same rules as town debris (resolveImpact:
  glass, perforation, siding, shingles, impulse load) and queues it on the house.
- **Town debris on detailed houses.** A hit on a detailed house's stand-in is sent to the
  detail engine with the next step (component, missile, normal speed). There, a pane hit above
  the pane's momentum threshold breaks the pane (all its glazing lets go); a hit on a wall panel
  or roof section adds its impulse force (Spec 10 impulse load) to the nearest attached member
  of that component as a contact force, through the load path like any other impact.
- **Perforation of detailed houses** (v0.12). A town piece that perforates a detailed house's
  wall, gable, garage door or roof (the same energy fragility as a component house) lodges in
  the stand-in exactly as in a component house: stuck through the surface along its flight,
  0.2 m inside. It falls free when the stand-in shows that surface gone (its wall frame, garage
  door, roof sheets or rafters moved, as of the cutoff), as a component house's failure frees
  it. The hole (0.04 m²) is sent to the detail engine with the hit: it is an opening in the
  detailed house's internal pressure at its face's C_p (the roof's average for the roof), and
  1 m² of holes breaches the house, the same rule as a component house (IMP-07).
- **Glass in detailed houses breaks by impact.** A moving piece hitting a pane's shard (Rapier
  contact, or a light piece's sweep) breaks the pane when the impact momentum exceeds the pane's
  threshold (the town's per-pane fragility, IMP-03), instead of only through quasi-static load.



## Slice B outline (detail zone; not yet approved)

- Glass in detailed houses breaks by impact momentum (the same fragility) from Rapier contact
  impulses, not only by quasi-static load.
- Impact forces capped by the crushing strength (σ_c · A_c), as above.
- Ground contact: pieces landing hard in the detail zone still dip 2–3 cm into the ground for a
  frame or two (Rapier contact softness; doubling the solver iterations didn't remove it).

## Changelog

- v0.31 (2026-12-27, BL-132, its floors): a piece stuck in a two-story home's upper floor comes out on the side it is on (IMP-34). Out of a home's part was
  toward the middle of the home, which in a two-story one lies 3.0 m up, at the floor's underside: a piece under the floor was pushed up into it and one on it
  down through it. Near a wall it was always up. One storm took 8 pieces through one floor 29 times. The pieces that go through walls are another fault,
  still open (BL-132, deferred). In 12 storms of 30 s (three spots, seeds 2 to 5): nothing through a floor; before, 9 of the 13 pieces found going through something. **Cost:** none to
  measure: it is asked only for a piece already stuck in something. Approved.
- v0.30 (2026-12-24, Phase 14 slice D): how IMP-31's long check measures: how deep a solid is in a slab is the shortest way out. The library's query can give a longer one (2.3 cm for 0.9), so it is asked again
  a hair to each side where it says too deep. Trees on their hinge, which IMP-31 leaves out, are counted apart (BL-110). The rule itself is unchanged. Approved.
- v0.29 (2026-12-24, BL-111): what a sliding mobile home does to the loose pieces round it in the detail zone is in Spec 22 v1.17 now (BLDG-31); it
  was left open here. No change to this spec's own rules. Approved.
- v0.28 (2026-12-24, BL-109): heavy pieces stay out of standing walls, roofs and floors (IMP-33), as v0.26 did for slabs. Thrown in a test they
  ended steps up to 0.23 m in; in the town a 1.2 t chunk pressed a leaning wall section through the middle of a shop's wall. **Cost:** 1.3 to 2.4% of the
  detail step, timed inside eight 30 s storms: 16 to 30 loose bodies are looked at in a step, each with one query, and at most one in 7 steps is set back.
  `bench:ab` wasn't run (the user, 2026-12-24). Approved.
- v0.27 (2026-12-24, BL-107): a piece stuck in a typed building's ceiling is pushed out under it (IMP-32). The rule "never downward" keeps
  pieces out of the ground; under a flat roof it left only straight up, and a 44 kg chunk of roof 5 cm into a shop's ceiling came out on
  top in one step. **Cost:** none to measure: it is asked only for a piece already stuck in something. Approved.
- v0.26 (2026-12-23, BL-053): nothing from a detailed house ends a step sunk into a slab (IMP-31). A contact's points are taken where they are as
  the step begins, so a rafter or a strip that turned while it landed swung a corner in, up to 0.4 m and mostly into its own house's slab, which only
  the light bodies on *other* slabs were corrected for. Heavier bodies weren't at all: loose rafters lay 4 to 18 cm in the next slab for a few steps.
  Every loose body is now set back after the physics step. Trees don't need it. **Cost:** 3 to 4% of the detail step, 40 exact queries among some 500 low bodies
  (each body's solids are kept in its own frame, and only one that overlaps a slab's faces is put to Rapier). Full CCD or more solver iterations cost more
  and leave a turning body's corners unseen. Also: a strip passing over a slab's edge is no longer set aside by half its length, and a light body squeezed between two
  things stays where it was. **The checker:** it watches a member by a point that is on it (a plate with a doorway in it had its point up to 2 m
  from anything solid); it allows its 2 cm at a slab's sides as at its top and at every wall (a porch roof leaning on a slab's side, 6 mm in, counted as 0.28 m
  "below the slab top" for 1,389 steps of LAB-10); and it judges a member against its own house's slab too. A piece that comes to lie on the floor inside a house, up to
  the same 2 cm into it, or lifts off it, hasn't gone through the floor. IMP-17 runs over three more spots, in both towns.
  Approved.
- v0.25 (2026-12-23, Phase 13, BL-082 and BL-087): a heavy piece's hit, a vehicle's too, is its first three steps' impulse, at most
  what its own speed changed by (IMP-30). Over 337 throws at a wall: a tenth of them under 0.93 of the momentum lost. Before, only the
  first step's impulse was read (a tenth under 0.24, a third under 0.6). The largest step's alone, v0.24's rule for vehicles, leaves a tenth under 0.74. And a piece touching two surfaces in turn began a new arrival at every change (one throw: 99 hits): in EF3 and EF4 passes 27 to 37% of the hits recorded were harder than the piece moved, now none.
  Hits per pass 7,600–17,700 before, 970–1,840 now; the houses break as before (mean DOD 7.55 → 7.47, 8.20 → 8.16, 6.03 → 6.09 and
  8.83 → 8.83 in four EF3–EF4 passes). Approved.
- v0.24 (2026-12-22, Phase 13 slice D): vehicles and broken poles hit buildings as heavy pieces do, with their own
  mass (Spec 23, VEH-04). A vehicle's hit is summed over the two or three steps the solver spreads it
  over; other heavy pieces' still aren't (BL-082). Approved.
- v0.23 (2026-12-22, Phase 13, BL-032): the rule for a piece across the slab's edge inside a shifted
  two-story home holds for every house, shifted or not, for pieces stopped by the slab's side too, and gives
  it a floor to rest on (IMP-29). A moving wall hits a piece at the speed between them (Spec 04 v3.9). The
  pass-through checker allows its 2 cm at the slab's top edge too, as it does everywhere else. Approved.
- v0.22 (2026-12-22, Phase 13 slice B): two-story homes (Spec 22): walls by story, and the upper floor as
  a surface that bounces pieces, holds what lands on it and drops it when it falls. For these homes a
  piece overlapping the slab inside a shifted house goes up onto it, not out through the standing wall, and
  a corner that sweeps past a piece as the house shifts carries it along. Approved.
- v0.21 (2026-12-21, Phase 13 slice A): typed buildings (Spec 22, Debris) are hit by these rules on
  their own solid, and the pass-through checker watches them with geometry of its own (BLDG-12).
  Approved.

- v0.20 (2026-12-14, Phase 11 slice D): the pass-through checker judges a move relative to the
  house as it stood at each end: a house that shifted off its foundation between two looks
  carries what moved with it, which isn't a crossing (one it moved over still is).

- v0.19 (BL-001): a sliding piece that runs off a slab's edge in a step doesn't snag or hit a
  bump in that step; it falls from the edge (IMP-27). A snag there laid it flat on the ground
  beyond the edge at once, from slab height: a path through the slab's corner, which inside a
  house shifted off its slab is through the floor (20 s town pass on `main`, seeds 1–12: 3 of 7
  crossings). A snag on a slab lays the piece on the floor it slid on.
  Also: a step that goes into a standing surface while the piece's velocity no longer does
  (the landing in the same step took it) stops at the surface with no impact (IMP-28); it was
  let through, the center ending up to 5 cm on the far side. And a thin piece whose center
  ends a step below the slab top is put on the top (IMP-16): the 1 cm resting tolerance let a
  sheet thinner than 2 cm keep its center in the slab.
- v0.18: impacts only on arrival (BL-031). A piece held against a surface by the wind is in one
  contact episode: the first contact is the impact; later contacts on the same plane within
  0.1 s of the last are presses (no impact, no rebound). Before, each 60 Hz step made a new
  3–7 m/s impact (times its copies) for every pinned piece: in the EF4 town pass, seed 1, 50 s,
  84% of 3.37 M impact events and 14,295 of 27,549 damaging ones came from 1,651 pinned pieces
  (`scripts/impact-episodes.ts`). Same rule for the detail zone's light pieces and for rigid bodies' contact-force hits
  (detail chunks, heavy debris). IMP-25, IMP-26.
  Also: a corner cut (in through an opening and against a standing surface from inside in one
  step) now stops on the piece's own path, 1 cm short of that surface. Set off from it by its box,
  as a bounce from inside is, a long strip's center jumped up to ~1.6 m off its path, across the
  standing wall below a gable it had come in through (found by the 20 s pass-through check on
  this branch, seed 1).

- v0.17 (same day): drawn damage marks removed at the user's request (they floated where walls had
  fallen); hits keep their point for detailed houses' tear-off.
- v0.17: roof hits show (found by the user in the structure lab: the debris launcher did nothing
  visible to a roof). Hits keep their point; component houses draw torn shingle and siding
  patches and punctures where they land (IMP-24); detailed houses lose the shingle patch or
  siding course hit and take a roof hit's push on the sheet struck (IMP-23; the detail
  section already said roof hits push, but only wall hits did). A single 2×4 still doesn't
  take a roof off: at ICC 500 speeds its push is about 2–3 kN, far below a sheet's nailing or a
  rafter's capacity. Push-out refined (IMP-17 found both): a light piece overlapping a shape
  that it already overlapped before the step backs out toward where it last ended a step clear
  of everything, if that pose is within 0.5 m (from farther, the direction says nothing); a
  slab's way out is always up (it reaches into the ground); otherwise "inside a house" (under
  its roof's outer surface and 0.15 m clear of its walls, not inside a wall's own thickness)
  or "away from the house" decides. LAB-10 is at zero; IMP-17 is at 1 crossing (out through a
  wall), still being traced.
- v0.16: a light piece in the detail physics that sits inside a house's envelope (in through
  an opening) and finds a fixed shape of that house overlapping it with no clear side it came
  from (the shape was just rebuilt over it) is pushed toward the house's inside, not "away from
  the house", which went out through the wall. Found by the structure lab's pass-through check
  (Spec 13 LAB-10: a siding strip under a neighbor's roof deck, rebuilt when that house's
  state changed).
- v0.15: glass thresholds checked against the sources (Phase 6 open item). Sheets 1.2 → 4.7
  kg·m/s, β 0.5 → 0.3 (Shah 2008 / Masters et al. 2010 shingle tests); lumber gets its own
  family, 10.5 kg·m/s, β 0.3 (NAHB 2002 2×4 tests), instead of sharing 0.4 with compact
  pieces; compact unchanged (estimate). IMP-12 now checks against those tests. Windows had
  been breaking 4× too easily for shingles and ~25× for lumber.
- v0.14: light bodies pushed clear go back out the side they came from, and only as far as they
  overlapped (IMP-01, IMP-17). A detail-zone shingle in through a fallen back-wall panel of town
  house #1855 tipped 4 cm into the standing panel beside it from inside; the push-out took
  "away from the house" as out and dragged it through that panel to the outside. And the push
  loop never moved the body's colliders (Rapier moves them with their body only at the next
  step), so every check saw the same overlap and every push ran the full 40 cm. Now each
  body's collider poses are recorded before the step, out is the surface's normal toward that
  pose (away from the house only if it already overlapped then), and colliders follow each
  push.
- v0.13: soft CCD look-ahead scales with each body's speed and spin (1.5× its reach per step,
  at least 0.5 m). A fixed 0.5 m let a gable chunk at 31 m/s (0.52 m per step) end a step 12 cm
  into a neighbor's wall, and a tumbling wall section sink 3 cm into a slab edge (IMP-17).
  Also: a step that enters through an opening is clipped on from inside: if it would leave
  through a standing surface before it ends, that is a hit from inside (the piece bounces back
  in). A straight step crosses the convex envelope at most twice. Found by tracing IMP-19's
  crossings: fast pieces cut house corners in one 1/60 s step, in through a fallen end wall
  and out through the standing front wall beside it.
- v0.12: town debris perforates detailed houses like component ones (IMP-22): it lodges in the
  stand-in, falls free when that surface goes, and the hole counts in the detailed house's
  internal pressure. Before, a 2×4 that went through a component wall (461 J at 15 m/s) bounced
  off a detailed one with no hole: found by the wind tunnel (Spec 12), fixed at the user's
  request.
- v0.11: a detail piece hitting the stand-in of a detailed house in another physics group now
  damages it: the hit is resolved on that house's stand-in and forwarded to the detail engine,
  like the town's debris hits (IMP-20). Before, the sim dropped it (it skipped detailed houses),
  so the piece bounced and the window stayed whole. Found by the wind tunnel (Spec 12, TUN-06).
- v0.10: damage both ways between the detail zone and the town, and glass in detailed houses
  breaking by impact momentum (IMP-20, IMP-21), applied at the same fixed lag as the stand-ins.
- v0.9: zero pass-through (IMP-17 tightened to zero, IMP-19), at the user's request ("no pieces
  of any house passing through any other house or its components"). Fixed: pieces flying past
  the houses the engine knew; thin sheets sinking into walls and slipping under slab edges;
  pieces turning into thin glass; stand-in rebuild gaps; push-out directions in thin layers.
- v0.8: detailed houses in other physics groups are their stand-ins there (walls and roof),
  not just their slab. Found by the user: a roof chunk flew through a detailed house in the
  next street row.
- v0.7: town debris hits detailed houses through a lagged stand-in (IMP-18), at the user's
  request (it still passed through their walls).
- v0.6: detail-zone pieces hit the houses around the zone (IMP-17), first part of slice B. The
  user saw rubble from detailed houses pass through other houses and foundations: the detail
  physics only knew its own street row's houses. Fixed along the way: stand-ins rebuilt mid-step
  left a one-step gap; heavy chunks flew beyond the houses built up front; pieces turning into
  a wall weren't caught by the sweep; pieces tangled in their own house were pinned and flipped.
- v0.5: cladding tears off lying in its surface's plane (siding and glass in the wall, shingles
  along the slope) and component pieces start at the drawn height (above the slab); the hit
  test also follows the piece's center and only counts surfaces it moves into; corner crossings
  belong to the nearest panel. Found by a fast pass-through check (tests/harness).
- v0.4: outward-fallen walls lean on the slab edge; pieces whose box (not just center) is
  under a slab edge are pushed out, also after snagging. The user still saw pieces slide under
  foundations: measuring each piece's box (not its center) found long pieces and fallen walls
  reaching under slab edges.
- v0.3: pieces pushed out of slabs, and snagging on a slab lays a piece on its top (IMP-16).
  Found by the user: objects still slid under foundations. About 8% of debris ended inside a
  slab: snagging laid pieces flat at ground height whatever they were sliding on, and bounces
  at a wall's base left pieces overlapping the slab's overhang.
- v0.2: piece size in the hit test and slabs as solids (IMP-14, IMP-15), after the user saw
  siding and drywall pass through walls and ground debris slide through foundations.
  (Drywall comes from detailed houses, whose light pieces don't hit houses until slice B.)
- v0.1: written and approved for Phase 6 slice A.
