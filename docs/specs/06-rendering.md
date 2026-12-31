# Spec 06 — Rendering

Status: Approved (v1.71) — Phases 1–4, 9, 10, 12–16

## Purpose

Draw the simulation with Three.js. Rendering only reads sim state; it never changes it, and it
can be removed without affecting physics results.

## Model

Phase 1 scope:
- **Scene:** a 6 km × 6 km ground plane with a faint 100 m grid for scale (Y-up, meters), sky-colored background, a sun light
  and an ambient light.
- **Camera:** a perspective camera that can go anywhere above the ground, from street level
  (eye height, 1.7 m) to the whole map. It starts over the town center, 100 m up, facing where
  the tornado spawns (REND-17). Mouse, as in map apps: drag (one finger) to slide over the
  ground, right-drag (or Ctrl/⌘/Shift + drag) to turn the camera in place, like turning your
  head (left/right, and up/down to 85° from level), scroll to zoom toward the cursor (down to
  2 m from the point you look at). Keyboard: W/S forward and back level along the ground, A/D
  left and right, ↑/↓ (or Page Up/Down) height, ←/→ turn in place (90°/s), Q/E tilt down and
  up, Shift 4× faster (REND-14, REND-15); flying speed scales with height (~1.2 m/s per metre
  above the ground, 10–1,000 m/s), so you creep along a street and cross the town quickly from
  high up. The camera and the point it looks at never go below 1.7 m and 0 m. The keys work
  whatever has focus except a text field being typed in (REND-16). **Follow** ("Camera follows
  tornado", off to start): turning it on turns the camera to the core without moving it, then
  carries it along with the tornado (REND-19). While following, the camera always faces the
  core: zoom heads straight at it, ↑/↓ keep facing it, and anything that would point the camera
  elsewhere (sliding, W/A/S/D, turning in place) turns follow off, so the checkbox is ticked
  exactly when the camera is following and facing the core. A hint line lists the controls.
- **Wind arrows:** one `InstancedMesh` of arrows on a world-fixed grid (so arrows don't slide)
  within ±arrowRange of the tornado, sampled at the arrow height (Spec 07). Each arrow points along the horizontal wind, its length scales with speed
  (capped), and its color follows the EF band of its speed (gray below EF0).
- **Condensation funnel (physics-shaped):** the visible funnel is where the pressure drop
  cools rising air enough to condense. Lifting air from height z to the cloud base H lowers
  its pressure by about ρ·g·(H − z), so cloud forms at height z wherever

  ```
  Δp(r) ≥ ρ·g·(H − z)
  ```

  This gives the funnel radius at each height by inverting Δp(r) (Spec 01). The funnel
  narrows toward the ground and ends where the center deficit equals ρ·g·(H − z). Weak
  tornadoes or high cloud bases give a funnel that doesn't reach the ground, as in real life.
  The radius is capped at 1.6·R_max, where it blends into the wall cloud. It's drawn as a
  deforming lathe mesh with a shader that streaks and rotates at the real angular rate
  V_max / R_max, added up as it turns *(v1.53, REND-70)*.
  *(v1.24)* **The inflow's condensation level.** The air the tornado draws in near the ground
  is rain-cooled and nearly saturated, so it condenses lower than the cloud base: its lifting
  condensation level is H_f = min(H, 125 m/°C × DPD) (Espy's rule), where DPD is that air's
  dew-point depression, the Display setting "Inflow humidity" (default 2 °C, so H_f = 250 m;
  0.5–8 °C), and H is the cloud base (the storm-off view) or the wall cloud's base (the storm
  view; the wall cloud is the same moist air, lifted from a deeper layer). The moist air is at
  the ground and mixes out with height, so the deficit needed to condense falls from the
  ground's ρ·g·H_f to 0 at the base: both views draw the funnel and the suction-vortex tubes
  where Δp(r) ≥ ρ·g·H_f·(1 − z/H), with the near-ground swirl V_max·S_peak (the corner flow's
  overshoot, which the funnel's tip sits in). Since Δp ∝ V², that is the v1.2 rule
  Δp(r) ≥ ρ·g·(H − z) for the swirl scaled by √(H/H_f): the same smooth funnel shape, joining
  the base, its tip at H·(1 − Δp_c/(ρ·g·H_f)). At the default, EF3 and stronger funnels reach
  the ground, an EF2's stops a few tens of metres up and an EF0's about two thirds of the way
  up, over its dust whirl. This is drawing only: the sim's cloud base (where lofted dust dies)
  is unchanged.
  *(v1.26)* In the storm view the funnel (and each tube) is drawn as what it is, a smooth,
  sharp-edged surface (the pressure isosurface): full density inside 0.85 of its radius, none
  outside it, its outline roughened by fine wisps by at most 3 % of the radius; the spiral bands
  wound up it shade it but don't erode it. (v1.24's billow erosion and billow-by-billow relief
  made it read as lumpy cauliflower cloud, and a wide bright lumpy mass at the cloud base with a
  thin rope out of it as it came down.)
  *(v1.26)* Its width flares smoothly into the wall cloud. The condensation radius r_c grows
  without bound toward H (the needed deficit goes to 0 there); both views ease it toward the
  wall cloud's reach r_cap as r = r_c / √(1 + (r_c / r_cap)²) instead of cutting it off at r_cap,
  and the storm view ends the funnel at the wall cloud's base, its condensate fading out over the
  100 m above H. Where r_c ≤ r_cap / 2 the drawn radius is within 11 % of r_c. (v1.24 cut it at
  r_cap and ran it 300 m into the cloud: a straight cylinder up to ~930 m across, flat-bottomed
  as it formed, with the cone growing out beneath it.)
  *(v1.68)* **How the storm view's funnel forms.** The rule above says where air condenses once it has got there. Drawn straight from it, a funnel came down as a clean cone,
  whole at every moment. Now the drawn one follows the rule at the speed cloud can form (REND-71): its tip comes down at 45 m/s at most and draws up at 22, and a new stretch
  starts as a rope 14 m in radius and thickens. The first air it draws in is the storm's ordinary inflow, which condenses only at the wall cloud's base; the damp,
  rain-cooled air wraps in after it, over 14 to 48 s. Until about 75 s the funnel is unsettled: its strength surges and slackens over 7 to 15 s, each patch of air condenses at a height of its own,
  its edge is thin and torn, and it leans and kinks. Later its sides still bulge and pinch as they turn. Dust whirls up before the cloud reaches down, low at first.
  It opens like a trumpet over its last 300 m and runs on up inside the wall cloud to the storm's base, torn where it goes in, instead of ending in a rim 100 m above the wall cloud's bottom.
  *(v1.68)* **In an LP storm** (REND-73) there is next to no rain to cool and moisten the inflow. Its dew-point spread is 4 °C at least and the funnel is slender, narrowest at its foot.
  *(v1.68)* **Ground dust** rises in plumes torn to different heights and drawn out along the wind, not in one smooth mound.
  *(v1.24)* In the storm view the funnel's radius goes to the shader as a profile; the level
  just below the tip carries the radius extrapolated to zero at the tip's exact height, so the
  tip moves smoothly as the tornado strengthens, not a level at a time. The tubes' profiles do
  the same at each tube's own tip. *(v1.26)* The profile's 24 heights run from the lowest tip
  (the funnel's, or a tube's if lower) z₀ to the funnel's top z₁, closer together near the tip:
  z_j = z₀ + (z₁ − z₀)·(j/23)². So the shape is resolved where it changes fastest and stretches
  smoothly as the tip lowers. (v1.24's heights were fixed, every 52 m: the tip stayed exact,
  but the radius just above it filled in abruptly each time the tip passed one of them, so a
  wide funnel's descent went in steps.)
- **Smooth between the sim's frames (v1.25):** the sim runs in a worker (Spec 08 v1.11) and
  posts a frame when it finishes an advance: under load, every 50–100 ms, each 133 ms of sim
  time at 4×, while the screen draws every 8–17 ms. Both views draw the tornado (its centre,
  strength, size, suction vortices) played back on a steady clock: the drawn sim time advances
  at every draw at the rate the frames bring sim time, pulled toward 1.5 mean intervals behind
  the newest frame (so a late frame doesn't stop it) and never past it, and the state is
  interpolated between the last few frames (each interpolated within its step, REND-03) at that
  time. So it moves at every screen frame instead of standing still and jumping, ~100 ms
  behind under load at 4×, ~25 ms when the sim keeps up. A reset (time going back) or a jump of
  more than 1 s of sim time shows the new frame at once. Debris and houses are drawn from the
  newest frame as before.
- **Dust sheath and debris cloud (v1.24):** dirt and debris lofted by the corner flow fill the
  core below the funnel: a column about the core's width (with a skirt at the ground) rising to
  meet the funnel's tip in a strong tornado, a low whirl in a weak one. Its strength is the
  dust-lifting rule's: the peak ground wind at 3 m around the core (24 samples of `windAt` at
  0.6, 0.8 and 1.0·R_max in 8 directions) over the lifting threshold u_t,
  clamp((u − u_t) / 35 m/s, 0, 1). *(v1.26)* The wind sampled is the vortex's own (no
  translation, no storm wind): the translation's share lifts dust on one flank only and the
  storm's outflow everywhere, and neither gathers into the whirl. (With the ground-relative wind
  an EF4's debris cloud formed while its swirl was 13 m/s and its funnel's tip 600 m up.)
  *(v1.26)* Its top is 0.12·R_max + (meet − 0.12·R_max)·strength, meet = max(tip + 80 m, R_max)
  (at most 0.9 of the base): a low skirt as dust starts to lift, rising as the tornado
  strengthens while the funnel lowers into it; at full strength 80 m into the funnel's tip, or
  about the core's width high around a funnel on the ground (the core's updraft lofts debris
  that far before it is flung out; capped at tip + 80 m, a grounded wedge's debris cloud was a
  flat 80 m slab). Its top is torn, puffs from 0.65 to 1.35 of it; its density follows the
  strength and thins with height. Each suction vortex's dust whirl rises by the same rule for
  its own strength (*v1.27*: the ramp for the wind on its outer edge × its strength a_i, so a
  dead vortex raises none: the parent's ring wind alone lifted a whirl where no vortex was), meeting its tube only when the tube comes down into it (run up to its tube,
  400 m up as an EF4 lowered, each stood as a straight tan stick under the funnel). (v1.24's top grew as strength^0.7 and tore to 0.45–1.45 of it, which
  left a dust spot on the ground apart from the funnel.) The storm view draws it in its volume (Spec 11); the
  storm-off view as a soft dust shell (one lathe mesh) by the same rule, and a small whirl at
  each suction vortex's foot.
- **Dust and debris tracers:** soft particles that follow `windAt` exactly (fine dust tracks
  the air). Dust lifts wherever the ground wind (at 3 m) exceeds the lifting threshold
  u_t = 25 m/s, within the damage range (6·R_max, Spec 03), at the standard dust-emission rate
  F ∝ u³(1 − u_t²/u²) (Gillette & Passi 1988): tracers spawn near the ground at random points
  of that area, accepted in proportion to F, so the cloud is dense where winds are strong and
  thins to a haze at the edge. The number of tracers follows the total emission ∫F dA
  (surveyed 4 times a second on a polar grid): ~8,600 for the default tornado at full
  strength, at least 2,000 while any dust lifts, capped at the measured frame budget (40,000);
  beyond the count, tracers retire as they die, so the cloud grows and fades with the tornado.
  They die after their lifetime, above 0.8·H, or beyond max(4·R_max, 1.5 × the dust radius).
  They use their own seeded RNG (visual only). Heavy debris with inertia is Spec 04. (The
  structure lab keeps a fixed count around the core: it's viewed from tens of metres.)
- **Storm environment:** a cloud deck at the cloud base, visible from below; a lowered wall
  cloud around the tornado; overcast storm lighting and fog; the ground drawn by its cover
  (Spec 17): farmland patchwork in open country, mowed lawn laid out as the town's lots over
  the neighborhood, concrete for urban areas, blended at the edges, with no section lines, and the
  mixed town's streets, curbs and driveways (REND-35); one ground material with the roughness layer tinted in, and the ground damage tracks
  (Spec 19: lodged rows streaked along their direction, scoured cells shading to soil, debris
  marks) read from a tile atlas.
  Lighting favors readability over a realistically dark storm, and a Brightness control
  (exposure 0.5–2×) lets the viewer adjust it.
- **Component houses (Phase 4):** each house is drawn from its components (Spec 03): wall
  panels, window panes, garage door, roof sections (covering color while intact, bare plywood
  once the covering is gone, gone with the deck), rafters (visible where the deck is gone),
  gable ends, interior partitions, slab, sill plates (visible once walls are down) and anchor
  bolts (visible on a swept slab). A panel that lost its siding shows bare sheathing, a
  section that lost its covering shows bare plywood, and a broken pane shows a dark opening;
  these always show through the damage tint, so stripped walls and roofs look stripped. Each
  failed component disappears from the house as its debris or rubble appears (Spec 04). A
  shifted house is drawn offset from its slab. "Damage colors" tints a house's remaining walls
  and roof by its DOD band: yellow (1–2), orange (3–4), red-orange (5–6), red (7–8), purple
  (9–10). Each house redraws only when its own damage changes.
- **Flying debris (Phase 3):** one instanced unit box per piece, scaled to the piece's real
  dimensions and rotated by its tumbling orientation. Colored by kind: the house's roof color
  for shingles, its wall color for siding, tan for OSB and lumber, pale blue for glass, gray for
  wall chunks. Resting pieces lie flat. A "Flying debris" layer toggle controls it.
  Real-size pieces (1–4 m) are nearly invisible from the default 1–2 km view, as they are when
  filming real tornadoes. An "Enlarge debris ×3" display option exists for spotting small
  debris from afar but is off by default: everything is drawn at true size. It changes
  drawing only, never the physics, and applies only to small pieces: full-size components
  (wall panels, roof sections, deck sections, garage doors) are always drawn at their real size.
  *(v1.31)* Pieces aloft (Spec 04 v3.0) are drawn the same way by a second instanced layer
  under the same toggle, in the orientation they had when they reached the cloud base (tracers
  don't tumble). The sim moves them every 0.1 s and the mirror sends them then, so the layer is
  rewritten 10 times a second, not every frame: at their distance a step is a pixel or less.
- **R_max ring:** a faint ring on the ground at R_max.
- **Layers:** arrows, funnel and tracers can each be toggled. Arrows are off by default, so the
  first view is the storm itself; they're one click away for analysis. The ground roughness
  layer (Spec 17, off by default) tints the ground by the upwind-weighted z₀, with a legend.
- **Picking:** `pick(ndc)` returns the ground point under the cursor, for the probe (Spec 07).
- **Probe markers:** a hover ring, and a colored pole for each pinned probe.
- **Interpolation:** render positions are interpolated between the last two physics states
  with the loop's alpha (Spec 08), so motion stays smooth at any frame rate.

## Interface

```ts
// src/render/renderer.ts
function createRenderer(canvasHost: HTMLElement): SimRenderer;
interface SimRenderer {
  draw(prev: SimSnapshot, curr: SimSnapshot, alpha: number): void;
  setRenderHook(hook: RenderHook | null): void;  // v1.20: the storm layer (Spec 11, STORM-13)
  resize(width: number, height: number): void;
  setFollow(follow: boolean): void;
  setLayers(l: { arrows: boolean; funnel: boolean; tracers: boolean }): void;
  pick(ndcX: number, ndcY: number): Vec3 | null;      // ground point under the cursor
  setProbes(hover: Vec3 | null, pins: { point: Vec3; color: number }[]): void;
  dispose(): void;
}

// A hook draws the frame in place of the plain render: it may render the scene into its own
// targets through `render` and composite over it. null: the plain render.
type RenderHook = (ctx: { renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera;
                          snapshot: SimSnapshot; render: (scene, camera) => void }) => void;

// src/core/wind/condensation.ts
function condensationDeficit(z: number, cloudBase: number): number;      // Pa
function funnelRadius(z: number, s: TornadoState, cloudBase: number, maxRadius?: number): number;
function funnelBottom(s: TornadoState, cloudBase: number): number;       // m
// v1.23: suction vortex i's tube (Spec 01 v3.1); `parent`, the state whose deficit the funnel uses
function subvortexDeficit(i: number, rho: number, z: number, s: TornadoState, parent?: TornadoState): number;  // Pa
function subvortexTubeRadius(z: number, s: TornadoState, i: number, cloudBase: number, parent?: TornadoState): number; // m

// src/render/storm/subvortexTubes.ts: the storm volume's tube uniforms (24 levels × 6 tubes)
function tubeInputs(s, parent, H, cloudBase, heading, on, out: TubeInputs): TubeInputs;

// src/render/tracers.ts: pure particle state, no Three.js
class TracerField { constructor(count: number, seed: number); update(dt, s, terrain, cloudBase): void; }
```

## Parameters

| Name | Unit | Default | Note |
|---|---|---|---|
| groundSize | m | 12000 | square; fits the longest preset path |
| tracersPerEmission | 1/(m²·(m/s)³) | 7.8e-8 | ~8,600 tracers for the default tornado (Spec 01 v1.10) |
| tracerMin / tracerCap | – | 2000 / 40000 | measured at the cap: ~3.3 ms CPU per frame, no measurable GPU cost far or inside the cloud |
| dustRangeRmax | – | 6 | dust lifts within the damage range |
| dustLiftSpeed | m/s | 25 | ground wind needed to loft dust |
| maxArrowLength | m | 34 | arrow length at or above the EF5 threshold |
| maxArrowWidth | m | 7 | |
| arrowRange | m | 1000 | arrows drawn within this half-width of the tornado |
| camera maxDistance | m | 120000 | v1.20: far enough to watch the whole parent storm grow (was 15000, the town) |
| FAR_SHAPES size / pixels | m / px | 1.2 / 0.5 | v1.48: houses and trees in simpler shapes from where this size covers less than that (REND-45) |
| FAR_SHAPES margin / again | – | 0.05 / 0.01 | v1.48: shares of that limit: in full again only this much nearer; looked at again when the camera has moved this much |
| FAR_SHAPES thin / square | m | 0.2 / 1600 | v1.59: a damaged home's parts up to this thick lose their edges from afar; the squares damaged homes are drawn by (REND-55) |
| SETTLED_BLOCKS size / most / cell / flat | – / – / m / m | 4,096 / 600,000 / 1000 / 0.3 | v1.57, v1.59: debris at rest: instances to a block and in all, the square a block covers, and how thick a piece may be to lose its edges from afar (REND-33, REND-55) |
| FAR_SHAPES houses / trees | per draw | 150 / 2000 | v1.48: changed over at most, after a jump to another view |
| CITY_VIEW reach / blend | m / – | 12000 / 0.85 | v1.53: shapes are drawn this far out: a house (12 m) is one pixel wide there in a picture 1080 tall; from this share of it on the ground takes the city's color |
| CITY_VIEW split / cells / keep / step | – / – / m / m | 3 / 3 / 900 / 100 | v1.53: tiles to a side of the town, and cells to a side of a tile; kept this far beyond the reach; listed anew when the camera has moved this far |
| TOWN_CELLS size / gap / block / tail | m / triangles / – / – | 290 / 15,000 / 4,096 / 256 | v1.54: the side of the cells the simulated town is drawn by (REND-51); hidden things up to this much between two runs are drawn along, which costs less than one more draw; slots made later are looked at this many at a time |
| CITY_VIEW simple / full | per draw | 2 / 2 | v1.53: towns of simple shapes made ahead of need, besides those in view; tiles made in full |
| CITY_VIEW map / mapFrom | texels / m | 1024 / 2–5 | v1.53: the town's ground from above, once, and the pixel sizes over which it takes over from the exact drawing |
| GLASS pane / frame | m | 1.6 / 0.04 | v1.52: a window's panes at about this width; half a frame member (typical curtain wall and storefront; estimates) |
| GLASS spread / fall | s | 0.3 / 0.3 | v1.52: over which a bay's panes break, and one falls out (estimates: cracks run at 1,500 m/s, so what takes time is the falling: 0.44 m in 0.3 s) |
| GLASS teeth / corner | m | 0.5, 0.26, 0.16 / 0.8 | v1.52: the longest glass left at a pane's foot, sides and head, and the largest piece left in a corner (estimates) |
| SHARDS perM2 | 1/m² | 4 | v1.52: drawn shards a square metre of glass (82 a tower bay), before the cap thins them |
| SHARDS kick / back / bounce / rub | m/s, – | 1.5 / 0.15 / 0.15 / 0.3 | v1.52: least speed out, share that leaves the other way, what is left of the speed into a surface it hits, and the friction of that hit (estimates; glass on masonry) |
| SHARDS still | m | 5 | v1.52: how far off a wall a shard hit the wind towards that wall starts to slow, to nothing at the wall (estimate) |
| SHARDS step / maxStep | s | 0.1 / 0.2 | v1.52: a flight's step (at most 1.2 cm off a smooth path), and the longest, where the picture's own steps are longer |
| SHARDS size | m | 0.08–0.5 | v1.52: annealed and heat-strengthened glass breaks into shards from a hand to an arm long (estimate) |
| SHARDS push | m | 0.5 | v1.52: how far the pressure pushes a shard before it is out of the opening (as a torn-off roof's, Spec 04) |

## Acceptance criteria

- **REND-01**: The arrow color mapping assigns each speed to its EF band color, using the same
  `efRating` as Spec 01, and gray below EF0.
- **REND-02**: Arrow length scales linearly with speed and is capped at `maxArrowLength`.
- **REND-03**: Interpolating snapshots with alpha = 0 gives the previous state, alpha = 1 the
  current state, and values in between are linear.
- **REND-04**: Rendering never mutates sim state (snapshots are unchanged after `draw`).
- **REND-05**: At every height with a funnel, Δp(funnelRadius(z)) equals ρ·g·(H − z) (±0.1%),
  unless capped; the radius never decreases with height.
- **REND-06**: The funnel bottom is where the center deficit equals ρ·g·(H − z); the funnel
  reaches the ground exactly when the center deficit ≥ ρ·g·H.
- **REND-09**: `debrisInstance(p, enlarge)` scales a unit box to the piece's dimensions times
  `enlarge`, uses its orientation, places it at its position (grounded pieces raised by half
  their drawn thickness), and colors it by kind as specified.
- **REND-08**: `houseInstances(b, damageColors)` shows exactly the standing components:
  failed panels, panes, sections and bays are hidden; a section shows plywood color once its
  covering is gone; rafters show only where the deck is gone and the bay stands; sill plates
  show once all walls are down; bolts only on a swept slab; shifted houses are offset; a front and a back door show while
  the wall they are in stands, clear of its window, where the detailed house has its own *(v1.41)*; DOD
  color tints apply only in damage-color mode.
- **REND-07**: Tracers are deterministic for a given seed and update sequence, and every live
  tracer stays above the ground, below 0.8·H, and within max(4·R_max, 1.5 × the dust radius)
  of the axis.
- **REND-12**: Dust spawns only where the ground wind exceeds u_t, within 6·R_max, over the
  whole area where it does (a tornado whose lifting area reaches beyond 2·R_max gets dust
  there), with spawn density in proportion to the emission rate F.
- **REND-14**: Moving moves the camera and its orbit point together, at ~1.2 m/s per metre of
  height (clamped 10–1,000 m/s, ×4 with Shift), at the same speed whatever keys are combined:
  W/S forward and back level along the ground in the direction the camera faces (tilt doesn't
  change the height), A/D left and right along the ground, ↑/↓ (and PageUp/PageDown) straight
  up and down. The camera never goes below 1.7 m. The orbit point keeps its direction and
  distance from the camera, but never goes below the ground (it lands where the view meets it).
- **REND-15**: Turning moves only the point the camera looks at: the camera stays put, the
  look direction rotates by the yaw about the vertical and by the pitch about the camera's
  right axis, pitch stays within ±85° of level, and the look point never goes below the
  ground (looking down, it lands where the view meets the ground). Keys: ←/→ turn left/right,
  Q/E tilt down/up; right-drag turns too.
- **REND-17**: The starting view is over the center of town, 100 m up, facing where the
  tornado spawns: looking at its axis at 40% of the cloud-base height (if it spawns within
  1 m of the town center, along its heading). Follow is off to start. *(v1.70)* A tornado that starts farther than 4 km from the
  world's middle, or nearer than 1.5, is seen from 2.8 km down its path instead. The view is taken again whenever the storm is to start
  somewhere else: another town, or a path moved on the map (Spec 24, TOWN-27).
- **REND-16**: Held keys never stick: a key-up always releases its key (whatever has focus or
  modifiers), pressing ⌘, Ctrl or Alt releases every flying and turning key (macOS sends no
  key-up for keys released while ⌘ is held), and so does the page losing focus or visibility.
  The camera keys work whatever has focus (the side panel's checkboxes, menus, buttons and
  sliders included, and the keys don't also change them), except a text or number field being
  typed in; Enter or Escape there ends typing.
- **REND-18**: A new run (restart, preset, repeat) never moves the camera: it stays where it
  is, looking where it was. Follow stays as it was, carrying the camera with the new tornado's
  motion from there (the jump to the new start point is not a move to follow).
- **REND-19**: Turning follow on never moves the camera: it stays where it is and turns,
  over 0.6 s (eased), to look at the core's center on the ground, the middle of the R_max
  ring (if it is within 1 m of the axis, it keeps its heading and looks out along it). From then on it moves
  with the tornado, by the tornado's motion, so its angle to the tornado stays the same. While
  following it keeps facing the core: zooming goes straight toward the look point (not the
  cursor), height changes keep the look point on the axis, and moving along the ground or
  turning in place turns follow off.
- **REND-13**: The tracer count follows the total emission, within [2,000, 40,000]: a larger
  or stronger tornado gets more tracers, a tornado lifting no dust none, and the count drops as
  the tornado weakens.

- **REND-20** *(v1.22, Phase 12)*: Suction vortices: each one (Spec 01 v3.0) is drawn as its own
  condensation tube where the combined pressure deficit (parent plus suction vortex) exceeds the
  condensation deficit at that height, by the same rule as the funnel (no drawn shape), with a
  dust and debris whirl at its foot from the same tracer emission as the main debris cloud; the
  tubes orbit with the vortices. With multi-vortex mode off, the funnel is drawn as in v1.21.
  *(v1.26)* A tube's radius is where the combined deficit on its outer side (the parent's at
  orbit + ρ from the axis, plus the vortex's own at ρ) reaches the condensation deficit, at most
  4·r_c. *(v1.29, replacing v1.26's radial stretch of the parent's deficit)* In the storm view
  the tubes are drawn under the drawn funnel's easing (REND-28): at each height the funnel is
  drawn at e = 1 / √(1 + (r_c / r_cap)²) of its condensation's radius, and each tube's centre
  and radius at e of the rule's. So a tube reaches as low as its condensation does (the ground,
  where it does), keeps its place relative to the funnel's edge, and where the parent alone
  condenses past its outer edge lies inside the drawn funnel. *(v1.30, replacing v1.29's eased
  whirl)* Its dust whirl stands at the vortex's own place, in the debris column it belongs to,
  which is drawn at the sim's scale (REND-27). *(v1.28)* In the storm view a
  tube's edge, where the tube lies inside the funnel, is as soft as the funnel's at that height:
  the same width in metres (15 % of the funnel's radius) and the same roughening, so a tube adds
  to the drawn cloud only where it reaches past the funnel: a dead vortex's tube, or one the
  parent alone would condense, draws nothing beyond the funnel's own density at any point.
  Where a tube stands apart from the funnel its edge is its own (15 % of its radius); in
  between, as soft as its share inside the funnel. So a vortex's tube lowers toward the ground
  as it strengthens and draws back up as it decays, the tip where its own deficit no longer
  makes up the parent's shortfall. *(v1.68)* In the storm view it is then kept inside the drawn funnel (REND-72).
- **REND-21** *(v1.22, Phase 12; v1.32; v1.33)*: Lofted debris is drawn at any height: aloft pieces (Spec 04
  v3.0) like flying ones, and paper and insulation (v3.2: off-white sheets, pink tufts) as puffs
  (v1.33, REND-32), hidden by the cloud in front of them (the storm volume's depth test), and
  light debris falling out downstream is visible below the base. Pieces carried off the map are
  no longer drawn.
- **REND-32** *(v1.33)*: Paper and insulation in the air are drawn as puffs of the objects each
  tracer stands for: 16 particles, one at the tracer and 15 at seeded offsets `σ·g` round it, g
  a unit 3-D Gaussian cut off at |g| = 3 and σ = √(2·K·age) (Taylor's diffusion, K = 100 m²/s,
  age since it was torn off), held to 2–60 m and to (y − 8 m)/3, so no particle is drawn below
  8 m (above every roof, whose ridges are at most 5.7 m: none inside a house; a tracer lower
  down, held at a house or riding the ground, is drawn at its place). Each particle stands for a 16th of the tracer's objects (n)
  and is a dot `s = max(s₁, 1.5 CSS px)` across, s₁ the size of one object on screen (the square
  root of its mean cross-section, a quarter of its surface, times the debris enlargement), kept
  (seeded, the same every frame) with probability `min(1, n·s₁²/s²)`: where the objects are
  smaller than a dot the dots cover what they would. Each tracer moves smoothly from where it is
  drawn to its new place over the pool's step (no jumps 10 times a second). Off-white and pink,
  lit as the boxes are (sky light and sun on a seeded face), depth-tested and depth-written in
  the scene's logarithmic depth; one draw for all of them. Heavy pieces aloft stay boxes.
- **REND-33** *(v1.34, v1.57, v1.59)*: The permanent debris field (Spec 04's settled pieces) is drawn incrementally, in blocks of 4,096 instances with a small buffer
  each, every block with what lies in one square kilometer of the ground: pieces that came to rest since the last draw are appended, and only their instances are uploaded; a piece hidden since (swept rubble, one a
  shifting house moved) is shrunk to nothing where it is drawn, uploading only the span of the hidden ones; the whole field is rewritten only when the
  enlargement changes. A block out of view isn't drawn. The sim keeps the last 150,000 pieces; those it has dropped to make room stay drawn where they
  lie, up to 600,000 instances in all, so that a long path keeps its debris. What shows is otherwise the same as drawing the field in one go. Paper
  and insulation coming to rest are appended like any other piece (the field's version is unchanged).
- **REND-34** *(v1.35)*: Typed buildings (Spec 22) are drawn from their state alone, in one draw
  call a shape *(v1.39: boxes, a gable's end wedges and spires; v1.52: windows; four)*: a wall bay, pane, door, parapet, sign band, walkway, rooftop unit, roof cell, wall between
  shops, frame or column *(v1.37)* shows exactly while it stands; a window that breaks leaves its frame *(v1.52, REND-47)*. A bay's opening is a real one (a broken storefront
  can be seen into), and a roof cell without its deck shows the joists. Each story, gable end, brick veneer bay, porch, skirting bay
  and pier shows the same way; a mobile home that has rolled and a spire that fell are drawn where their body
  is, with the damage they left with *(v1.39)*. The dry-laid piers a home rolled off are down to their bottom
  course (0.2 m) *(v1.40)*. A framed building's columns, floors and roof beams show wherever its façade or roof is
  gone: they never go *(v1.41)*. Damage color is that of the
  house DOD with the nearest wind (BLDG-20). An entry door *(v1.66)* is a frame with a leaf or two, a few centimeters proud of its wall, and is gone with any bay it is in.
- **REND-35** *(v1.36)*: The mixed town's streets, gutters, curbs, driveways, lot entrances and park walks *(v1.41)* (Spec 05)
  are drawn in the ground's own material, from the same data the sim's cover uses: what is drawn at a
  point is what `surfaceAt` gives there. Edges are sharp at any distance (worked out per pixel, not
  read from the 6 m cover mask) and average out where a street is thinner than a pixel. Debris marks
  and the peak-wind layer show on them; flattened grass and bare soil don't. That town's paved lots are
  drawn from their own edges too, not blended over 5 m like the other covers, and so are the green pockets in downtown's plots *(v1.41)* and the parking
  stalls' lines on them *(v1.38)*: white paint, worn, where `onStallLine` says, fading to its share of
  the pixel from afar. The lots are darker than other pavement and lighter than the streets, so the
  lines read *(v1.38; the user)*. No surface, draw call or shader is added; a cover without streets skips the work.
- **REND-27** *(v1.26)*: The debris column's top is 0.12·R_max + (meet − 0.12·R_max)·strength,
  meet = min(max(tip + 80 m, R_max), 0.9·base): 0.12·R_max with no dust, rising with the
  strength, meet at full strength. Each suction vortex's dust whirl stands no higher than that
  rule gives for its own strength, nor more than 80 m into its tube (the column's own reach into
  its funnel; v1.26's 30 m left a whirl 30 m tall once its tube reached the ground, v1.30). Its
  debris adds to the column's where they overlap (v1.30): the column is the debris mixed round
  the core, the whirl what the vortex lofts on top of it. *(v1.27)* A vortex's whirl
  strength is the lifting ramp for the wind on its outer edge times its strength a_i: none for a
  dead vortex, full for one at full strength.
- **REND-28** *(v1.26; v1.68)*: The drawn funnel radius is r_c / √(1 + (r_c / r_cap)²): it grows
  steadily with height from the tip to H with no straight section, stays under r_cap, is within
  11 % of r_c where r_c ≤ r_cap / 2, and is r_cap at and above H. Both views use the same rule. *(v1.68)* In the
  storm view it is what the drawn funnel grows toward (REND-71), and the funnel runs on inside the wall cloud to the storm's base, r_cap widening from 300 m under H to twice that at the base.
- **REND-29** *(v1.26)*: The storm view's profile heights run from the lowest tip to the top,
  (j/23)² of the way. As a funnel lowers, its drawn radius (read between the heights as the
  shader does) stays within 3 % of r_cap of the rule's at every height, and per step of the
  tornado's strength it changes by no more than the rule's own change plus 1 % of r_cap.
- **REND-26** *(v1.25)*: With the sim's frames arriving irregularly and less often than the
  screen draws, the drawn tornado's time advances at every draw, never goes past the newest
  frame and lags it by under 2.5 intervals; its state is the frames' state at that time; it
  changes by under half a frame's change per draw, so no jumps; a reset or a jump of more than
  1 s shows the new frame at once; with a frame at every draw it lags by under 2.5 draws. The
  storm view is drawn from the same state. *(v1.28)* The drawn time runs steadily: with frames
  arriving 11–165 ms apart (as the app's worker posts them) and carrying uneven sim time, once
  settled (2 s) each draw's step is within 0.6–1.4 of the sim's rate times the draw interval,
  never 0 while the sim runs, and the drawn time stays under 2.5 of the largest recent gap
  behind the newest frame. *(v1.27)* A suction vortex that is dead in either
  frame (strength 0, Spec 01 v3.3) takes the living frame's angle rather than one between: it
  forms at its new place instead of sweeping round the ring from where its last life died.
- **REND-22** *(v1.24)*: The storm view's funnel profile puts the tip at `funnelBottom`'s
  height: interpolated linearly between its levels (v1.26: at REND-29's heights) it is 0 at the
  tip (±1 m) and below it, and
  positive above it, wherever the tip falls between levels, so a tip lowering by a few metres
  lowers the drawn tip by the same few metres. Each tube's profile does the same at its tip.
- **REND-23** *(v1.24)*: The inflow condenses at H_f = min(H, 125·DPD): both views draw the
  funnel and the tubes where the near-ground swirl V_max·S_peak gives Δp(r) ≥
  ρ·g·H_f·(1 − z/H); a moister inflow (smaller DPD) lowers the tip, and a DPD at or above
  H / 125 gives v1.23's rule (with that swirl). The storm view's funnel reaches up to the wall
  cloud's base whatever H_f is. *(v1.68)* In the storm view the first air to condense is the ordinary inflow (DPD = H / 125); the storm's damper air reaches the core over
  14 to 48 s, and while the vortex is unsettled the spread swings by up to 1.15 °C either way.
- **REND-24** *(v1.24)*: The debris cloud's strength is clamp((u − u_t) / 35, 0, 1) for the peak
  ground wind u at 3 m around the core (v1.26: the vortex's own, without translation or storm
  wind, so neither changes it): none for a tornado whose ground wind stays under u_t, more for
  a stronger one; both views take it from the same function. *(v1.68)* The storm view adds the first low whirl of dust, before the funnel is down: at least 0.45 · smoothstep((u − 13) / 24).
- **REND-36** *(v1.42)*: Vehicles (Spec 23) are instanced, one mesh a kind within its real size: about 150 triangles near
  the camera and a simpler shape (50 at most) from afar, each at its own pose and in its own color. A
  garaged one is drawn where it stands.
- **REND-37** *(v1.42)*: Poles and wires (Spec 23) are drawn from their state alone, two meshes: a standing pole at its
  lean, a broken arm hanging, a broken pole over its fall and then flat with its arm. Every wire hangs
  between poles that hold it, or from one down to the ground, or lies there.
- **REND-38** *(v1.43)*: Only what changed goes to the graphics card. When a house, typed building, tree, pole, vehicle or
  detailed house's part changes, the layer sends that thing's own slots (and what lies between two changed ones close together,
  at most 64 slots), not its whole buffers; when nothing changed it sends nothing; flying debris sends the pieces drawn elsewhere than before, leaves the slots in use.
  What is on the card is at every draw what drawing everything afresh would put there, also: when several changes come before
  one draw, after a reset or with another town, with damage colors switched, for a house taken over or handed back by the detail zone,
  when a layer outgrows its buffers, and after a lost graphics context (then everything is sent once).
- **REND-39** *(v1.44)*: The graphics card's name (Diagnostics, Spec 21 MOB-18; the frame test) is asked for once per graphics context,
  not at each reading: once more after a lost context comes back, and not while it is lost.
- **REND-40** *(v1.45)*: Bodies move at every draw. Flying debris (rolled homes and fallen spires among it), and the vehicles, trees and
  poles that move as bodies, are drawn at REND-26's drawn moment, between the sim's two states around it: on the straight way from one place to the
  next, turning the shorter way. With states 11–165 ms apart each draw moves a piece in flight by 0.6–1.4 of its speed.
  - *Never where the sim couldn't have it.* Where that straight way would take the body, at its size, through a standing wall, roof or
    floor or into a slab (corners cut, ridges crossed), or is longer than anything flies (150 m/s), it is drawn at the nearer of the two
    states instead. No corner is drawn deeper in the ground than the sim has it at either. Over a tornado's pass no piece crosses a wall, roof or slab because of how it is drawn.
  - *Beside a building that slid* since the drawn moment it is drawn at its newest state, as the building is.
  - *A new piece* is drawn at once where it appeared; it goes on at half speed until the drawn moment has caught up with it (0.2 s or so),
    and never back. One that settled, broke, or was taken over by the detail zone is gone at once.
  - *After a reset, in another town, or after a jump of more than 1 s* the new state is drawn at once. One that has stopped is drawn
    where the sim has it, and is neither placed nor sent again until it moves on.
  - Heavy pieces aloft (REND-21) go on from where they were drawn to their new places over the pool's step, as the puffs of REND-32 do; the puffs,
    leaves, and trees and poles that fall by their own clock follow the drawn moment too.
- **REND-41** *(v1.46)*: What isn't seen isn't worked on. While the storm view draws the funnel and the dust in its own way (Spec 11), the plain
  view's funnel isn't rebuilt and its dust tracers aren't carried. Switched to the plain view, the dust is at once what carrying it all along
  would have left: as many tracers, within 15% as high and as far out, none older than the tornado; the funnel is a function of the moment and needs nothing.
- **REND-42** *(v1.46)*: Edges are smoothed once. The storm view smooths them where the sim's scene is drawn, four samples a pixel; the page's own buffer, which only
  gets the finished picture, has one sample and no depth. The plain view in the same page (the storm switched off) is drawn into a target of its own with four
  samples a pixel, in the screen's colors, and copied: the same picture as before. The lab, which has no storm, smooths on the screen as before.
- **REND-43** *(v1.47)*: The ground damage track (Spec 19) is sent a part at a time. Four times a second the tiles that changed are looked up; they go to the graphics card
  over the next draws, at most 64 tiles (256 kB) in one, never the whole texture. Every changed tile is drawn as it is within half a second. A larger texture for more tiles is filled the
  same way while the old one stays drawn. It holds for another town, a lost graphics context and the peak-wind layer switched on.
- **REND-44** *(v1.48)*: A house's wall panels, roof sections and sills that lie flat side by side in one color are drawn as one box: the same solid in the same colors.
  Only what a house shows takes a place in its buffers (at most 15% more in an intact town), and a house that breaks into more parts finds room for them.
- **REND-45** *(v1.48)*: Houses and trees are drawn in simpler shapes from where a house window (1.2 m) covers less than half a pixel: 2.8 km in a picture 1080 pixels tall, farther
  in a taller one. A far house is drawn without its panes, doors, rafters, sills and bolts; if all its walls and roof stand, also without its inside, and with its walls as one block.
  **Every wall and piece of roof that is gone is gone from afar too**, in the same colors as near. A far tree has its crown in one piece, thinned by its damage as near, and all its limbs
  once it is damaged. They change over only when the camera is clearly past the limit (5% of it on the way back), the nearest first and at most 150 houses and 2,000 trees a draw.
  It holds for a jump to another view, a house hit or a tree blown over while far, damage colors, the detail zone, another town and a lost graphics context.
- **REND-46** *(v1.49)*: Where a body is drawn depends on its own states alone, not on the list it comes in. Pieces that join, leave, come back or change
  places in the sim's list are each drawn, at every draw, exactly where they would be with no others there, and their instances are to the last digit
  what composing them one by one gives. A rolled home or fallen spire is found, or gone, in the very state in which it settles, is hidden or drops out of the debris field.
- **REND-47** *(v1.52)*: A typed building's window breaks where one can see it. A bay's glass is drawn as panes about 1.6 m wide side by side in a frame. When
  the sim breaks it, the panes go one after another within 0.3 s of sim time, each cracking from one point and falling out of its frame within another 0.3 s.
  What is left until its wall goes is the frame with teeth of glass at each pane's rim, longest at the foot and shortest at the head (glass over an opening
  falls); the rest is open and can be seen through. The same window always keeps the same teeth. One that was broken before the town was first drawn shows its end
  state at once, and a run that starts again has its windows whole.
- **REND-48** *(v1.52)*: The glass that breaks flies. Each window breaking releases shards of 8 to 50 cm from where they were in it, every one standing for the
  same area of glass (its real ones: that area over its own), leaving when its pane goes at √(2·p·0.5 m / 15 kg/m²), p the outside pressure on that face in the
  wind there (Spec 02's coefficients): in through a windward face, out of the others, a few the other way. Then drag and gravity move them in the wind field,
  at the drag of the sim's glass piece (0.8 of their area). **None goes through a standing wall, roof, floor or slab**, by the sim's own hit tests: it bounces
  a little, loses speed to friction, and falls. In front of the wall it hit, the wind towards that wall fades to nothing at it (over the last 5 m: air can't blow through), so glass falls along a wall and isn't pinned there. They lie where they land, and fall on when what they lie on goes. At the tier's cap (4,000 / 4,000 / 2,500) the oldest lying ones
  are used again and new ones thinned evenly, each then standing for more; none flying is cut short. The same seed and run give the same shards. Seen small, a shard is a dot
  that covers what the glass it stands for would (REND-32's rule); each turns as it flies and flashes when it mirrors the sun or the bright sky.
- **REND-49** *(v1.53)*: Roads that aren't a grid (Spec 24, lines and arcs) are drawn in the ground's own material as the grid's streets are (REND-35): from the very lists the sim looks them up in,
  so that what is drawn at a point is what `surfaceAt` gives there, with edges sharp at any distance; front walks too *(v1.55)*. *(v1.62)* **Seen from street level a road is a road as far as one sees**, with its curbs, and a crossing has the asphalt of the roads that meet there, with no concrete on it but the gutters round its corners: every edge goes by the pixel's size across that edge, not by its longest side, which a few meters above the ground is a hundred times its width. Only a road narrower than the pixel across it gives way to the paved share of the ground there. A lawn beside such roads has no lot pattern, since it isn't cut into the grid's lots. *(v1.71)* Playing fields (Spec 24, Ball fields) are drawn from the same lists: a running track, an infield's bare soil and the white lines on the grass, at any distance as sharp as a lot's edges.
- **REND-50** *(v1.53; v1.58: for generated towns, Spec 24)*: A generated town is drawn whole, in tiles of a quarter section. **Once it is loaded, every tile that is in view and nearer than 12 km is drawn in the same
  picture,** after a quick turn or a jump to another view too, and no other is. Within the distance of REND-45 it is drawn in full, by cells of a third of a tile (parked cars with wheels and windows within 200 m), also where a
  building only reaches into the picture from a cell outside it; until that is made, and beyond, as simple shapes, in which every building and tree has its own place, size, angle, height and color. A home that the storm changed is
  taken out of its tile and drawn by itself; the trees, poles and cars of a tile that joined the sim are drawn by their own layers: everything once. Past 12 km the ground has the color of what stands there, seen as flat as one
  looks. It holds for another town, the storm on and off, and a lost graphics context.
- **REND-51** *(v1.54)*: Of the simulated town itself only what can be in the picture is drawn: its houses, typed buildings, trees, poles with their wires, and vehicles, by cells of 290 m. **Every one of which any part is in view is drawn, in the picture as it was,**
  at every step of a storm and whichever way the camera turns or jumps: also what reaches into the picture from a cell outside it, what the storm has carried or rolled out of its cell, and what was damaged, felled or parked differently while it was out of view.
  What is wholly out of view may be drawn or not; looking at one corner of the four towns, at most a third of what they hold is.
- **REND-52** *(v1.54)*: A typed building without damage is drawn in few boxes: without what lies wholly within its walls and roof, and with flush neighbors of one color as one. **From outside it is the same solid in the same colors, doors and windows included.**
  The moment anything of it breaks, goes or moves, it is drawn with all its parts, and so it is while the camera is in it or within 3 m of its walls or roof.
- **REND-53** *(v1.57)*: A tree is redrawn when one can see that it moved: its top by half a pixel or more since it was last drawn, or its leaves, damage or
  fall. Within 800 m of the eye that is at once, farther off in one picture of six, at most 1,000 trees then. One whose move doesn't show stays as
  it is until it does, because it sways on or the camera comes. *(v1.60)* A tree far off is looked at once after it moved, a sixth of those waiting in each
  picture, and again only when the camera has moved, 1,000 a picture.
- **REND-54** *(v1.58)*: The numbers of what stands in the simulated town (houses, typed buildings, trees, poles and wires, vehicles far off) are on the graphics
  card in blocks of 4,096 slots with a buffer each. A change is sent to its own block only, in one piece, when the block is drawn next; a draw reads one
  block, and what is drawn is what the layer wrote.
- **REND-55** *(v1.59)*: What is too small to see from afar isn't drawn there, by REND-45's measure: from where on it covers less than half a pixel.
  - *Edges:* debris at rest that is at most 0.3 m thick (from 0.7 km on in a picture 1080 pixels tall), and in a generated town the walls, roofs, panes and boards of damaged homes that are at most 0.2 m
    thick (from 0.5 km on), are drawn as their two sides, without the edges between them. Anything thicker stays whole.
  - *Poles:* from 0.5 km on a pole has four sides instead of eight, and its crossarm neither insulators nor braces.
  - *Wires* are left out from where even the thickest would be too faint to be drawn (2 km): the picture is the same.
  - The distance is how deep in the picture the nearest thing of its cell or square lies, so nothing changes too early. Everything else about them is as near: place, turn, size and color.
  - The damaged homes of a generated town are kept and drawn by squares of 1,600 m, each with buffers of its own: only squares in view are drawn, and more of them never have the others sent anew.
- **REND-56** *(v1.60)*: The ground track of a long path is drawn round the camera, wherever on the map that is: the 16,384 tiles nearest to it have a row in the texture (some 18 km of
  a violent tornado's path; the ground is out of sight by 12 km), and the others are drawn again when the camera comes back.
- **REND-57** *(v1.61)*: Once none of its homes was drawn anew for 10 s, a square of a generated town's damaged homes has no more room than they take (within 10%), one square a picture; what is drawn stays the same, and a home hit later is drawn as it is.
- **REND-70** *(v1.63)*: What is drawn turning turns the way it should, at its own rate, all its life. The angle of the funnel and its dust is V_max / R_max added up over
  the drawn time, in both views, so while the tornado widens, weakens and ropes out it slows down but never stops or turns back. The same holds for the bands of the storm view's
  updraft, at the mesocyclone's rate. Drawn at 5 or 60 frames a second it has turned as far, to 1%. When the drawn time starts again, so does
  the angle, so a run looks the same each time; in the whole storm's life cycle that time runs on, and so does the turning.
- **REND-71** *(v1.68)*: The storm view's funnel forms at the speed its cloud can. Its tip goes down at most 45 m/s and up at most 22 m/s; a stretch the tip has just reached is at most 14 m in radius, and
  thickens by at most 2.5 m/s plus 0.06 of its radius a second (thins by 4 m/s and 0.1). Given time it is the rule's funnel (REND-22, REND-28), to 3% (its levels are 15 m apart). Drawn at 10 or 60 frames a second it is as far along, to 5%.
  A jump in time, back or by more than 1.5 s, shows the rule's funnel at once. The physics' pressure, winds and damage don't read any of it.
- **REND-72** *(v1.68)*: In the storm view an inner vortex's tube never reaches past 1.05 of the drawn funnel's radius at its height, at any moment of any preset's life: it shows as a rib in the funnel's side, not
  as a leg beside it. While the funnel forms its tubes come in with it, and an LP storm's funnel has none.
- **REND-73** *(v1.68)*: An LP storm's funnel is slender: its inflow's dew-point spread is 4 °C at least (the Display setting, where that is drier), and it may reach out less far from the axis than a Classic storm's (REND-28's r_cap): 0.22 of it at the ground,
  growing evenly to 0.62 at the wall cloud's base. Under the same tornado it is at most 0.7 as wide. Classic and HP storms follow the setting.
- **REND-31** *(v1.28)*: The storm view's ground dust layer: dust lifted from the ground around
  the tornado, carried in its inflow layer. Its density at the ground is the dust flux of the
  ground wind relative to full strength's, min(1, F(u) / F(u_t + 35 m/s)) with
  F(u) = u·(u² − u_t²) for u > u_t (the saltation flux law), for the wind at 3 m with the
  tornado's translation and the storm's wind (the wind that scours, Spec 07), without the
  suction vortices' (their whirls carry those): 0 under u_t, at least 0.5 wherever that wind
  reaches 50 m/s, 1 from 60 m/s. It is read from a table of that wind at 10 *(v1.51)*
  radii (0 to 3·R_max) and 12 bearings, to within 0.1 of the rule between them, and stands
  the inflow layer's depth λ·R_max high (Spec 01 v4.0), thinning upward and broken by the debris cloud's billows; it ends
  by 3.2·R_max (the tornado grid's edge).
- **REND-25** *(v1.24)*: Each suction vortex's tube trails its foot: at height z its centre is
  the foot's position turned back about the axis by Ω·z / W_max (the updraft carries the tube up
  while the foot orbits), in both views; the storm-off view draws each vortex's dust whirl at
  its foot.

## Simplifications / out of scope

- The funnel ignores moisture variation, and the condensation criterion is the dry-adiabatic
  approximation Δp ≈ ρ·g·Δz.
- *(v1.23)* A suction vortex's tube is round about its centre and stands upright: the tube at
  each height is the circle where the parent's deficit at the vortex's centre plus its own reaches
  the condensation deficit (the parent's varies across the tube by less than its own does). Where
  the parent alone condenses at the vortex's centre, the tube is drawn to its full reach (4·r_c),
  inside the funnel.
- *(v1.24)* The inflow's moisture is one number (its dew-point depression), the same all round
  the tornado, and its mixing out with height is linear (the needed deficit falls linearly to
  the base); the funnel uses the corner flow's swirl at every height (it is wider aloft than
  the swirl there would give, and capped where it joins the cloud). The debris cloud's shape
  (width and top) is a drawing rule scaled by the dust-lifting strength, not computed from
  particle loft. A tube's trail is the updraft's at W_max, the same at every height.
- *(v1.28)* The ground dust layer (REND-31) is the local flux, not dust carried: dust lifted
  upwind and blown in is not added, and its depth is the inflow depth everywhere. It ends at
  3.2·R_max, the tornado grid's edge: past it the flux of a violent tornado's flank winds is
  under ~0.4 of full and falling, so the layer thins out there rather than ending at its
  physical edge.
- *(v1.68)* How the storm view's funnel forms (REND-71) is a drawing rule with speeds and times set by eye against photographs and films, not a cloud model. For the first minute or so it is a little behind the pressure that condenses
  it, so the storm-off view, which draws the rule itself, can show a longer or wider funnel at the same moment. How slender an LP storm's is (REND-73) was set by eye too: no source was found that ties a width to the storm type.
- Tracers are massless dust. Inertial debris is Spec 04.
- *(v1.33)* Paper and insulation puffs: near, where one object is larger than a dot (paper within
  ~150 m, insulation within ~50 m, 1,200 px high), each tracer shows 16 of its objects, a sample;
  between there and where a particle's objects cover more than a dot (paper ~1.7 km, insulation
  ~3.9 km) the dots are thinner than the haze the objects make; beyond, they cover what it
  would. The puff's spread is Taylor's diffusion at one eddy diffusivity, not the turbulence at
  the tracer (nor the spread of fall speeds), and 60 m at most (about half the spacing of the
  tracers in an EF4's debris cloud, where neighbouring puffs meet). Dots are squares facing the
  camera (tufts round when large), each lit on one seeded face, without shadows. Paper and
  insulation at rest are still one sheet or tuft per tracer.
- *(v1.48)* Far houses and trees (REND-45): what is left out covers less than half a pixel, or can't be seen from outside. The crown in one piece covers what the clumps do
  to 4%, but its faces lie differently to the light, so single pixels of a crown are lighter or darker by a few percent.
- *(v1.45)* What moves is drawn one state of the sim late, 0.2 s at most (REND-40, as the tornado since REND-26), and on the straight way between two states. Where that way would lead
  through a wall or slab it changes places at once instead.
- *(v1.52)* Breaking windows (REND-47, REND-48). The physics breaks a bay's glass as one, with one strength (Spec 22); that its panes go one after another within 0.3 s is drawing. The shards are the view's
  own, like leaves (Spec 15): they hurt nothing, weigh on nothing and aren't in the report; the debris model's two pieces a window still do that and are still drawn. They pass vehicles, trees and other debris, and those lying don't move
  again in the wind. Near, where a real shard is larger than a dot, each shows as one of the many it stands for. Houses (Spec 03) keep a dark pane for a broken window.
- No buildings in Phase 1.
- Visual checks (does it look right, frame rate) are demo checklist items, not unit tests.
- Quality tiers (pixel ratio, cloud resolution and steps, bake rates, particle caps, shadows)
  and touch gestures for the camera are [Spec 21](21-mobile.md); High is this spec's picture.

## Decisions

1. **Start over the town, facing the spawn (v1.13, replacing v1.11's framing on the
   tornado):** at the user's request: you see the town and the tornado coming toward it, and
   follow starts off. 100 m up clears the houses and trees and shows the town's layout; the
   look point sits partway up the funnel so the tornado is in view rather than the ground at
   its foot.
5. **Follow turns to the core rather than moving the camera (v1.14):** at the user's request:
   v1.13 kept the view angle by sliding the camera until its old look point sat on the core,
   which jumped the camera by however far that point was from the tornado (kilometres, after
   flying around). The camera now stays put and turns to the core, eased so the view doesn't
   snap.
6. **Follow means facing the core (v1.15):** found by the user: turning in place or zooming
   toward the cursor while following left the camera aimed away with follow still ticked, so
   clicking the box turned follow off instead of re-aiming. Anything that aims the camera away
   now ends follow (as moving already did), and zoom goes straight at the core while following.
7. **Follow aims at the core's ground center (v1.16):** found by the user: aiming at the axis
   40% of the way up to the cloud base put the ring's far edge in the middle of the screen from
   a low camera (the raised point lines up with the far side of the ring), not its center. The
   ground center is the core's center wherever the camera is; the funnel rises above it. The
   start view keeps its raised aim, since it looks at the spawn from far off to show the funnel.
2. **Forward is level (v1.12, replacing v1.11's forward along the view):** at the user's
   request, W/S keep the height and ↑/↓ set it, like walking or a drone holding altitude, so
   looking down while moving doesn't lose height. The heading is the view's direction along the
   ground (the pitch limit of ±85° keeps it defined).
3. **Keys from anywhere but a text field (v1.12):** at the user's request, the keys keep
   flying after a click in the side panel. Text and number fields still get their keys while
   being typed in (arrows move the caret, letters type); Enter or Escape hands the keys back.
   Arrow keys on a focused menu would change its choice, so the camera takes them instead.
4. **A new run leaves the camera alone (v1.12):** at the user's request. The start view
   (REND-17) is placed only on the first load.
5. **Suction-vortex tubes (v1.23):** the funnel and the tubes follow Spec 01 v3.1's deficit,
   the parent's from its weakened swirl, so with suction vortices the parent's funnel is
   shallower (the EF4 wedge's tip rises from 89 m to 188 m at a 400 m base) and the tubes below
   it stand where their own deficit adds enough: the multi-vortex look of a broad, ragged
   funnel with tubes under it. The funnel's radius with suction vortices is found by bisection
   within 3·R_max (the deficit falls monotonically), as the closed form no longer applies there.
   In the storm-off view the tubes are meshes (24 rings × 24 segments each) under the funnel; in
   the storm view, rays through the volume test each tube's radius at their height.

8. **The funnel condenses at the inflow's level (v1.24):** at the user's request (most funnels
   stopped well short of the ground). Rain-cooled inflow near a tornado typically has a
   dew-point depression of 1–3 °C (Markowski et al. 2002), an LCL of 125–375 m, well under the
   ambient base; 2 °C puts the weak tornadoes' tips partway down and the strong ones on the
   ground, as observed. The corner-flow swirl, already the storm view's, now draws both views,
   so the same tornado has the same funnel in each. Condensing everything above H_f (a first
   try) made a straight-sided column at the cap from H_f up to the base, a box under a high
   base; the needed deficit falling to 0 at the base instead keeps the physical ends (the tip's
   air condenses at H_f, the funnel joins the cloud at H) and the funnel's smooth shape.
9. **Exact tip height in the storm profile (v1.24):** found by the user: the tip came down in
   ~50 m steps (one profile level at a 1.2 km base). Extrapolating the level below the tip to
   zero at the tip costs nothing and keeps the 24-level profile.
10. **Dust strength from the ground wind (v1.24):** the dust lifts by the ground wind (the
   tracers' rule), not the swirl aloft, so the sheath and the tracers agree on when dust lifts.
11. **Trailing tubes (v1.24):** at the user's request (the tubes were straight pipes). A tube's
   air rises at about W_max while its foot orbits at Ω, so it trails in a helix, as photographed
   multi-vortex tornadoes and laboratory vortices show (a twist of ~1 rad over 400 m for the
   EF4 preset). Cost: a rotation per vortex in the tornado's density bake, nothing per ray.

12. **Smooth between the sim's frames (v1.25):** found by the user (the funnel still came down
   in increments after v1.24). Measured in the app at 4×: 17 frames a second from the worker,
   133 ms of sim time each, against 56 screen frames, so the tornado stood still for 3–6 draws
   and jumped; the storm view was also handed the newest frame without the in-step
   interpolation. Easing toward each new frame still stopped whenever a frame came late (the
   gaps run 50–100 ms); a steady playback clock a little behind the newest frame (the usual
   remedy for irregular frames) doesn't. It costs one `interpolateTornado` a draw and keeps the
   physics untouched (rule 7); a lag of ~100 ms can't be seen, the steps could.

13. **A clean descent (v1.26):** at the user's request, after watching each preset come down
   (frame captures of EF0, EF2, EF4, EF5). The lumps were the drawing's billow erosion and
   relief, so those go. The fat cylinder was the hard cap and the 300 m run into the cloud: the
   physical surface flares into the base, so a soft limit toward the wall cloud's reach is the
   honest drawing of it (it leaves the radius within 11 % where it is under half the cap). The
   stepping was the fixed 52 m profile heights against a radius that grows as √(height above the
   tip) there: heights that follow the tip, packed near it, resolve that at no cost. The dust is
   keyed to the vortex's own wind because only that gathers dust into the whirl; it rises
   linearly with strength (a quarter-strength jump to the tip, tried first, put a tall column up
   long before the funnel lowered); around a grounded funnel it stands about R_max high. Denser
   tubes (more condensate where the deficit is deeper) were tried and dropped: lit by a low sun
   they glowed like white pillars. Cost: one texture fetch fewer per funnel sample; a tube-tip search per vortex per frame on
   the CPU.
14. **What the vortices and the dust show (v1.28):** found by the user (the vortices didn't seem
   to come and go, and jittered; the EF5's scoured flanks had no dust). Measured in the app: a
   tube's edge was soft over 15 % of its own radius and the funnel's over 15 % of its, so every
   tube inside the funnel, alive or dead, drew a sharp line in the funnel's soft rim, and a
   reborn vortex's line jumped to its new place; matching the funnel's softness in metres makes
   a tube show only where the vortex's own deficit reaches past the funnel. In a grounded wedge
   the vortices circle inside the condensation (308 m in a 361 m funnel at the EF5 preset), as
   in real wedges, so they show while the funnel is narrower than their ring and as dust whirls
   below it. The jitter was also the playback clock: it ran 1.5 mean gaps behind and was pulled
   10 % of its error per draw, so a late frame stalled it and the pull then lurched it (steps 0
   to 3.8× the median at 1×); it now runs behind the largest recent gap, at the rate measured
   over a second of frames, correcting by at most a quarter of that rate. The dust: the column
   is drawn about R_max wide, but the EF5's ground wind reaches the scour onset 2.5·R_max out on
   its right flank. The saltation flux law (Owen 1964; White 1979), on the same wind the scour
   uses, puts dust where the ground scours, thick where the wind is strongest and thinning
   outward, in the inflow layer it is carried in. Cost: 96 wind samples per frame on the CPU
   (0.06 ms) and a table read per dust sample in the shader. Tried and dropped: easing the
   funnel as r_c / (1 + (r_c / r_cap)⁴)^¼, which draws the lower funnel at its condensation's
   width (the square's draws it 10–15 % narrower) and so lets a full-strength EF4 vortex's tube
   reach the ground, but it drew a wide wedge as a fat bulb over most of its height.

15. **The tubes under the funnel's easing (v1.29):** checking the suction vortices against
   mobile radar (Spec 01 v3.3: their strength lies inside the measurements) showed that a
   full-strength EF4 vortex's own deficit carries its condensation to the ground (31 m wide
   there), while the drawing started its tube about 100 m up. v1.26 read the parent's deficit at
   √(1 + (r_c / r_cap)²) times a tube's distance from the axis, to keep a dead vortex's tube inside
   the eased funnel; but that moved the vortex outward relative to the parent, where the
   parent's deficit is lower, so a living tube lost the parent's share it stands on. Mapping the
   whole picture by the funnel's easing instead (centre and radius both at e) keeps every
   relation the rule gives: a dead vortex's tube inside the funnel, a living one past its edge
   by as much as the rule pushes it, its tip at the rule's height. Its dust whirl moves with it
   (e of its distance, 0.85 at the EF4's ground), so the vortex reads as one thing; the ground
   marks stay at the sim's place. Cost: one scale per profile height (24 a frame, shared by the
   tubes), and fewer funnel-radius solves than the stretch (the tips need none).

16. **The vortices' dust, at their place and on top of the column (v1.30):** found by the user
   (after v1.29 no suction vortex could be seen at all). v1.29's grounded tubes collapsed each
   whirl to 30 m (its top was capped 30 m into its tube) and moved it 40 m inward with the
   funnel's easing, inside the debris column, which is drawn at the sim's scale (its radius is
   R_max with a skirt); and the whirl only showed where it was denser than the column (the larger
   of the two). So a living vortex drew nothing a viewer could see. Now the whirl stands at the
   vortex's own place, reaches 80 m into its tube as the column reaches into the funnel, and adds
   to the column: where a strong vortex passes the edge of the debris cloud its dust bulges out
   of it to about 100 m, and as the vortex dies the bulge goes with it. A dead vortex's whirl is
   still 0 (v1.27), so weak lives barely show and strong ones do. Its tube stays under the
   funnel's easing, inside its whirl (the whirl reaches 1.5–2.25·r_c from the vortex, past the
   40 m the easing moves the tube at an EF4's ground). Tried and not taken: thinning the column
   to the ring's mean wind (0.71–0.79 of the peak, WIND-26) so the vortices stand out: it halves
   an EF4's debris cloud. Cost: none (the same samples; one more distance per whirl sample).
17. **Paper and insulation as puffs (v1.33):** found by the user (paper and insulation couldn't be
   seen). Each tracer stands for 2,000 sheets or 100,000 tufts and was drawn as one: a single
   sheet or tuft, smaller than a pixel from anywhere but close by. Drawn now as what it stands
   for: a puff of 16 particles spread as turbulence spreads a release (Taylor's diffusion,
   `σ² = 2Kt`, K = 100 m²/s: κu*z(1 − z/h)² at ~100 m in tornadic winds, u* ≈ 3 m/s, h 1 km),
   each a dot that covers on screen what its share of the objects would (so far away they show as
   the faint haze they make, not as one speck or as solid blobs). The spread stays above the
   roofs (no paper drawn inside a house). Computed on the GPU from 11 numbers per tracer written
   when the pool steps (its last and new places, when it was torn off, its count, size, kind and
   seed); dots, not lit boxes, because a box can't be held to a minimum size on screen without a
   matrix per particle (27,000 written 10 times a second). Cost: one instanced point draw of up to
   64,000 vertices (4,000 tracers × 16), its vertex work only; per pool step ≤ 44,000 floats
   written on the main thread. Measured: one frame-rate check.
18. **The debris field drawn incrementally (v1.34):** found by the phase's profiling slice. In
   the EF4 pass every paper or insulation tracer coming to rest (Spec 04 v3.2) marked the field
   changed, so all of it (38,000–44,000 pieces) was rewritten 6–7 times a second, 11–13 ms of the
   page's time each (measured at 40,800 pieces), and every draw that appended a few pieces
   uploaded the layer's whole buffer (250,000 instances, 19 MB, ~1 ms), on ~18 frames a second:
   ~100 ms of every second late in the pass. A piece coming to rest only adds to the list, so it
   is appended; uploads cover only what was written; and a piece hidden by a sweep or a shifting
   house (2–3 times a second late in the pass) is shrunk to nothing in place (a zero-scale
   instance draws nothing) instead of a full rewrite. Cost: the pieces that came to rest since the
   last draw and their upload (~0.1 ms for 50); on a hide, a pass over the hidden flags (1.5–3 ms
   at 40,800) and the hidden span's upload (0.6 ms in all for one hide); a full rewrite only when
   the field overflows its 150,000 or the enlargement changes.
19. **Only the changed houses sent (v1.43):** found by Phase 14's measuring. One house's change marked the houses' eleven meshes as
   changed, whole: 282,000 parts, 21 MB, with nearly every new state of the sim (22 a second). With the rest that was 670–810 MB a
   second, and sending it held the main thread 190–420 ms of every second: most of the late frames. three.js (r170) can send parts of a buffer
   (update ranges); the debris field (decision 18) and the typed buildings already did. Every layer now marks the slots it wrote. Close ones
   are sent in one piece, because a call costs more than a few kB. A buffer's marks are cleared whenever it is sent, also when it
   is made anew, so nothing is sent twice after a build or a lost context, and marks that haven't been sent yet are never dropped. Tried in thought only: a
   mesh per block of houses, which would also let the ones behind the camera be left out, costs eleven draw calls a block.
   Cost: per changed house about 220 slots, 17 kB; per state of the sim in the EF4 pass a few hundred kB instead of 21 MB and more.

20. **The card's name asked for once (v1.44):** the diagnostics asked for it at each of their two readings a second, open or not, and the
   browser answers only when the card has caught up with everything it was given: 10–40 ms of a standstill each time (Phase 14's profile).
   The name can only change with the context. Cost: none.
21. **Bodies between the states (v1.45):** the page gets a new state 22–37 times a second (9 at 4×) and draws up to 120 times, so debris stood
   still for several draws and then jumped, while the tornado beside it moved smoothly (REND-26). Between two states 45 ms apart a piece at 60 m/s
   goes 2.7 m on a way that gravity and drag bend by about a centimeter, so the straight one is right within what can be seen. It isn't right where
   the sim turned the piece at something it hit, and there a straight way can cut a corner of the house: hence the check, made by the sim's own
   hit tests against the buildings as they are drawn. (They are drawn at the newest state. Walls only go away, so an older place of a piece
   is never inside one, except where a building slid.) One that fails the check stays at a state the sim had, as all did before: about one draw in ten of
   the pieces at a house, none of those clear of one. Considered and not taken: going on ahead from the last speed instead of staying behind
   (it shows pieces inside walls the sim is about to stop them at), and asking the sim for more states (each costs the worker and the page the
   time this is to save). Parts in the detail zone stay with the states: they touch each other everywhere, and their houses' walls are such
   parts themselves.
   Cost, for 3,000 pieces, half of them flying: 0.65 ms per new state (the check; pieces far from every building skip it) and at every draw 0.07 ms for the places and
   0.14 ms for writing the slots of those that moved. One that lies still costs nothing at a draw; a first version that placed and wrote every
   piece at every draw took twice that, and in the frame test about 1 ms of the main thread's time a frame. For vehicles, trees and poles only what is on its way.

22. **Hidden dust and funnel left alone (v1.46):** the storm view has hidden the tracers since Spec 11, and they were still carried through the wind at every draw:
   2.4 ms of the main thread's time a frame for an EF4 (23,800 tracers), and their places sent to the card. Letting the dust build up again when the storm is switched off would show a
   bare tornado for the first 20 s; instead each tracer is given a moment of its life and carried from where it was lifted, once: 0.2 s for an EF4, at a click that
   changes the whole picture anyway.
23. **Edges smoothed once (v1.46):** the page's buffer had four samples a pixel for a flat picture that fills it, so the graphics card kept and merged 8 million equal ones
   a frame. A browser can't change that while the page is open, so the plain view brings its own target. It is marked as a screen for three.js (r170: `isXRRenderTarget`), which then
   applies the brightness and color curve as on the page, before the samples are merged. The target's picture is told its
   format (RGBA8): three.js would give the picture an sRGB format and its samples a plain one, which the card refuses to merge, and the screen stays black. Cost: none in the storm view; in the plain view one copy a frame (under 0.1 ms).

24. **The ground track in rows (v1.47):** the texture has a row a tile and went to the graphics card whole, 4–8 MB up to four times a second, because three.js r170 has no partial
   update of a texture. The browser makes the page wait until the card has caught up when that much is sent at once: 20–40 ms, in the frame test the cause of nearly every frame over 25 ms, in all
   three views (worst frame 58 ms before, 26 after). The rows are sent with a call of our own. Tried first and dropped: three.js's `copyTextureToTexture`, which can send a part but asks
   the graphics card for five settings each time; every answer waits for the card too, and the Chaser view fell from 94% of frames on time to 38. So nothing in a draw may ask the card
   anything. Cost: 0.01 ms a tile, at most 0.6 ms a draw; before, the same work four times a second in one draw each.

25. **Fewer shapes for the same houses (v1.48):** the town's 3,510 houses were 3.4 million triangles a frame: a slot for every part a house can ever show, 80 a house, of which half
   were empty, and four walls drawn as 14 panels. Joined, and with only the slots in use, they are 1.0 million, in two draw calls instead of eleven. In the Chaser view 1.1 ms less
   for the graphics card, and nothing to see: surfaces that lie centimetres apart (a pane on its wall) are told apart from km away by rounding only, and there the rounding falls differently.
   Cost: joining takes 3 µs a house, when it changes; 8 MB less in buffers.
26. **Simpler shapes from afar (v1.48; the user judged old and new side by side and kept it, 2026-12-24):** in the Chaser view the town is 4–10 km away and a pixel covers 3–9 m, so its houses' windows and its trees' clumps
   can't be seen. Houses 0.23 instead of 1.0 million triangles, trees 0.39 instead of 0.86 million. The limit goes by the pixels, so a larger screen keeps the full shapes farther out. Damage isn't simplified:
   a far house with a wall or a piece of roof gone is drawn from the parts that stand. Considered and not taken: flat pictures of houses and trees (they turn with the camera, and a damaged house would
   need its own); leaving far trees' trunks or bare limbs out (stripped trees would vanish). Gain in the Chaser view: 2.3 ms more
   for the graphics card (25.6 ms a frame before both changes, 22.3 after), 75 instead of 63 frames a second, frames over 20 ms from 4–5% to 0.7%. Cost: nothing while the camera rests; after a jump to another
   view 5 ms in the first draw and 2 ms in each of the next 23; 3 MB in buffers.
27. **What moving bodies cost a draw (v1.49):** since REND-40 every draw works out where some 3,500 flying pieces are, and at 4× that was the largest part of the main thread. None of it was the interpolation itself:
   each piece was looked up by hash several times a draw, its poses in the last states lay far apart in memory, its kind was looked up to find its layer, every change of the settled pieces' version went through all
   39,000 of them for the few homes and spires, and each instance made temporary objects. Now a draw goes through the bodies in the sim's order by their row, a state's poses lie together, the layer is worked out once,
   only newly settled pieces are looked at, and instances are written straight into the buffer. The picture is the same to the last digit (a pass's 288 draws compared). Found on the way and fixed: with the debris field
   full, a home that settled while others dropped out could be missed until the next change. Considered and dropped: a circle round the sliding buildings before their boxes are tested (no gain that could be measured).
28. **The suction vortices' tubes keep their lean (v1.51):** with Spec 01 v4.0 the updraft near the ground is a fraction of W_max, and by the time air needs to
   climb there each tube would be wound some 200° round the tornado between ground and cloud. Nobody sees that, and a vortex isn't a parcel climbing from its
   foot: in the shear between core and ring its lines lean by the ratio of the two winds' changes, about 45° for these tornadoes, which Ω·z / W_max already
   gives (76° round the ring over 400 m for the wide EF4). So REND-25 stays as it is. Considered: turning them by the updraft at each height (the winding above).
29. **Broken windows leave their frame, and the glass flies (v1.52):** found by the user: a skyscraper's windows "just seem to disappear". They did: a tower bay's 20 m² of glass (300 kg) went in one draw, and all that came
   out were the debris model's two hand-sized shards that stand for 1,200. More pieces in the debris model would show it too, but that model is full in a downtown pass (3,000 at once, Spec 04), and each costs a step of the physics. So
   the glass is drawn as the leaves are (Spec 15, decision 27): particles of the view's own in the same wind. Unlike leaves they are looked at from close by beside walls, so they meet buildings, by the sim's own tests. Considered:
   shards spread round the two pieces, as paper round its tracer (REND-32): cheaper, but the cloud would start round two points instead of over the window, and its shards would pass through walls.

30. **Roads as lines and arcs, and a city to the horizon (v1.53, Phase 16 slice A):** the roads' lists go to the shader as they are, in one texture, with the 2 m cells' short lists the sim uses (Spec 24, Lookup): one way to work out a
   distance, in two languages. The city is a trial of what drawing a metro costs, before the generator exists. *Haze can't hide a city's edge:* it is complete at 12 km only with the storm off; with the
   storm on it runs from 6 to 150 km, because a storm is watched from far away. So the last shapes are at the distance where a house is one pixel wide, and beyond them the ground takes their mean color, lit as walls, roofs and crowns
   are, by as much of the line of sight as they would block: 1 − exp(−c·d/h) for a camera h above the ground looking d away, c the outline there is to a square metre of ground (about 0.1).
   A building takes 32 bytes and a tree 16, whole numbers unpacked in the shader (decision 31 for how they are drawn). Each repeat has its own copy, as a city without repeats would need. Considered and not taken: one copy drawn many times (it would hide
   what memory costs); pictures of far tiles (they turn with the camera).
31. **What made the city cheap enough to draw (v1.53, Phase 16 slice A),** the picture staying as it is:
    - *Simple shapes in one buffer a town, tile by tile:* tiles side by side in view are one draw, so that the chaser's view takes some 60 calls for them instead of 290.
    - *Their depth worked out at the corners.* The renderer writes its depth pixel by pixel (logarithmic, v1.8), so the graphics card has to work out every pixel, hidden or not. Carried between the corners instead, depth is too far by at most size² / (8 × distance): 0.45 m for a 100 m building at
      2.8 km, where a pixel is 2.4 m wide. Only for the simple shapes: up close it would show, and for the tiles in full it gained nothing.
    - *Near tiles by cells.* A tile is 867 m wide, and a quarter to a half of what a near one holds is out of view or past the distance of REND-45. Its nine cells are drawn in runs as well.
    - *No more boxes than the picture needs.* A copy never gets damaged, so what lies wholly inside is left out, and flush wall panels, roof cells and strips are joined (REND-44's rule, across the 2 cm by which neighbors overlap): a town's typed buildings go from 59,300 boxes to 19,600, its houses from 73,800 to 62,500.
    - Tried and left out: telling the card that a depth is never nearer than a given one (EXT_conservative_depth): no gain on an Apple M5.
32. **Of the simulated town, too, only what is in view (v1.54, Phase 16 slice A):** all of it was drawn in every picture, seen or not. For one town that was affordable; four side by side in the app took the graphics card twice as long a picture (16 ms instead of 8), and moving around was choppy (the user, 2026-12-28).
    - *One buffer a shape, as before, in the order of the cells.* What is drawn of it are runs of cells in view, from the same buffer at an offset. Everything that brings a layer up to date (what changed since, REND-38; near and far shapes, REND-45; bodies on their way, REND-40) goes on for the whole town, in view or not, so nothing has to be caught up when it comes into view: there is no wake-up to miss.
    - *Bounds of what is there, not of the cell.* Each run of slots has a box round what its slots draw now. A slot written makes it larger at once, so a tree or home thrown across the town is drawn wherever it is; the box is measured afresh soon after, one a picture, so that it doesn't stay too large.
    - *A tree or vehicle has one slot for good* in the near and in the simple shape, and is of no size in the one it isn't drawn in. (They used to trade slots, which would mix the cells.) Broken tops, root plates and bare limbs, and vehicles near the camera, get theirs as they come.
    - *The camera moves first,* then the layers are brought up to date and chosen from. Until v1.54 it moved in between, so on a quick turn the copied city's cells (REND-50) were chosen by where the camera had been one picture before.
    - *What moved is looked up, not looked for:* trees, poles and vehicles note which of them changed, and drawing asks for those since the state it has, instead of comparing every one (REND-40).
    - Considered and not taken: a layer a cell (hundreds of buffers, and things that roll from one to the next); culling every thing by itself (15,000 buildings and 31,000 vehicles to look at in every picture).
33. **A whole building in few boxes (v1.54, Phase 16 slice A).** The copies of decision 31 already were; from the chaser's view, which looks across nearly all of the four towns, the simulated buildings were still the largest part of what the graphics card had to do. Boxes have runs of slots as the houses' do (REND-44).
    - *What is within counts as hidden* only if it ends short of the walls' own thickness: doors and louvers stand in it. (The first version for the copies left them out: doorways in the look-only city showed the inside.)
    - *No two colors in one plane.* A flat roof's edge and the floor lay in the very plane of the walls' faces, so which of the two showed depended on rounding: gray strips on some walls. They now end 6 cm behind it, and a pitched roof goes 1 cm past its gable.
    - *Joined in one sorted pass,* not pair by pair: four towns' typed buildings take 0.11 s at the start instead of 0.9, a high-rise 2 ms instead of 90 (as when the camera leaves one).
    - *Simplification:* where parts are drawn one by one, faint dotted lines show at their seams. A whole building no longer has them; one gets them with its first damage.
34. **The turning is added up (v1.63):** found by the user: the tornado looked as if it spun the wrong way. The angle was the time times the rate now, which is right only while the rate stays the same. When it falls by dΩ/dt, that angle
   changes by Ω + t·dΩ/dt, and t grows all through the run: the default tornado's funnel (60 m/s, 300 m, 370 s) turned back for 71 s of its life, at 58–70 s while it widened and at 297–354 s as it roped out (up to 90° a second; read in the app as the angle reached the graphics card, and never with the fix, in either view). Only the
   drawing was wrong: the wind, and the suction vortices, whose orbit the sim adds up. The view adds up the rate itself, as the mean of the rates at two draws, since only the picture needs the angle. Considered: the angle from the sim, as the
   vortices' (it would have to travel in every state for a texture's sake); the exact integral of the life cycle (it would tie the picture to one formula for the tornado's strength).

35. **The funnel grows into its shape (v1.68):** the user, on seeing it form: "it just comes down too much like a clean cylinder cone", and it didn't look attached to the wall cloud. The rule is an equilibrium: at each moment the whole
   surface where air would condense. Real funnels are air that has to get there, so they start thin and ragged and fill out. The drawn funnel follows the rule at limited speeds, and the rule stays the source: nothing about size or reach is drawn
   by hand once it has settled, except in LP storms. Considered: a cloud model of the funnel (dear, and unproven at this scale), and noise alone on the old cone (it stayed a cone).
36. **Inner vortices are ribs (v1.68, replacing REND-20's tubes standing apart in the storm view):** with a funnel narrower than the ring they circle on, the tubes hung beside it, in the user's words "a bunch of legs of tubes dancing around
   each other". Their winds, damage and dust whirls are unchanged, and the storm-off view, for analysis, still draws them where their own pressure condenses.
37. **The ground from its kinds (v1.69, Phase 16 slice D2):** a generated town's land, and the picture of it round the two hand-made towns, is colored from the tile's map of what grows there (Spec 24, Where town meets country), in lightness, colorfulness and hue from
   aerial photographs, instead of one green for all built-up land and a pattern for all fields. Two color maps go round with the camera, 4 m a point near and 17 m out to 12 km; patches, passes and rows are drawn over them from one noise texture, each gone where a pixel is
   larger. A material holds 16 textures at most, so the hand-made towns' look leaves out the lists of curved roads, which they don't have. The labs keep the patterns.

## Changelog

- v1.71 (2026-12-31, Phase 16 slice F): tracks, infields and field lines (REND-49; Spec 24, TOWN-67). **Cost:** one more branch for a strip, and only where one lies. Approved.
- v1.70 (2026-12-30, Phase 16 slice F): the starting view goes along when a town or its map (Spec 24) puts the tornado elsewhere, and stands down the path where the start is far from the middle or beside it (REND-17). **Cost:** none. Approved.
- v1.69 (2026-12-30, Phase 16 slice D2; asked for by the user): the ground drawn by what grows there (decision 37; Spec 24, TOWN-61, 64, 65). **Cost:** Spec 24, Cost. Approved.
- v1.68 (2026-12-30, from `main`, where it was v1.54 with decisions 31 and 32; asked for by the user after a mock-up): the storm view's tornado: a funnel that forms as a thin torn rope and grows into the rule's (REND-71), joined to the wall cloud up to the storm's base (REND-28), inner vortices as ribs
  in its side (REND-72), slender in LP storms (REND-73), dust in plumes. Decisions 35 and 36. Drawing only. The clouds and the rain are Spec 11 v2.13. **Cost:** with Spec 11 v2.13's. Approved.
- v1.67 (2026-12-30, Phase 16 slice D): a lot's way in is painted over the gutter too (REND-49, Spec 24 TOWN-52). **Cost:** none. Approved.
- v1.66 (2026-12-30, Phase 16 slice D): entry doors on typed buildings (REND-34, Spec 22 v1.24), and ways in painted as the lot they lead to (REND-49, Spec 24 TOWN-52). **Cost:** two or three boxes a door, on generated sites only; no more branches in the road shader. Approved.
- v1.65 (2026-12-29, Phase 16 slice D): a pool in the road shader, water within a pale rim, drawn on its deck as islands are on a lot (REND-49, Spec 24 TOWN-52). **Cost:** one more comparison for each entry of a lot; none elsewhere. Approved.
- v1.64 (2026-12-29, Phase 16 slice D): lots at any angle in the road shader: asphalt, concrete, islands and stall lines, each edge and line by the pixel's size across it, and lots seen from afar by their own outline as long as a road would be (REND-49, Spec 24 TOWN-52). **Cost:** one branch for each entry of the drives' list; at most 0.1 ms of a picture (*target*). Approved.
- v1.63 (2026-12-29, from `main`, where it was v1.53 and decision 30): the funnel, its dust and the updraft's bands no longer turn backwards while the tornado widens or weakens (REND-70, decision 34). Found by the user. **Cost:** none to speak of, a few additions a draw; no work in the physics step. Approved.
- v1.62 (2026-12-29, Phase 16 slice C, the user): roads seen from street level (REND-49). Two faults: a road some hundred meters ahead was blended into the grass, since a pixel counted as wide as it is long; and the small corner pieces of a crossing were given the concrete share of a road 2 m wide, so that crossings had gray patches, from the air too.
  The tests now run the shader's own text on the processor and compare it with the roads that are there (`tests/harness/glsl.ts`). The streets of the towns on a grid are drawn as they were. **Cost:** none in the physics step; the ground takes at most 0.1 ms more of a picture (from 1.5 km up; 0.8 ms in all), and no more from the street. Approved.
- v1.61 (2026-12-29, Phase 16 slice C): what a picture in the middle of a city costs the page. Debris at rest that is hidden since is found by its number, not by looking through all there is (REND-33: 0.9 ms a picture); a small piece looks only
  at the sliding homes near it (REND-40: 0.4 ms); a square of damaged homes the storm has left is cut to what it holds (REND-57). **Cost:** none in the physics step. Approved.
- v1.60 (2026-12-29, Phase 16 slice C): ground marks on long paths (REND-56): those farther than 6 km from the middle of the map weren't drawn, and a texture has no room for those of a 50 km path. Trees that moved
  too little to be seen were looked at again in every sixth picture, all 100,000 of them after 10 km of a large city: 10 ms, and one picture in six late (REND-53). **Cost:** none in the physics step. Approved.
- v1.59 (2026-12-29, Phase 16 slice C): what is too small to see from afar isn't drawn (REND-55), debris at rest and damaged homes are drawn by squares of the ground (REND-33). On a path of 15 km through a large city a picture had
  grown to 19 million triangles, all debris and all damaged homes of the way among them. **Cost:** none in the physics step. Approved.
- v1.58 (2026-12-29, Phase 16 slice C): what stands in the town is on the graphics card in small blocks (REND-54). Over a large city the layers' buffers had grown
  to 25 MB, and nearly all of them were touched in every picture, each at the cost of a whole copy. **Cost:** none in the physics step; some more draws in the
  picture, and far fewer bytes copied. Figures in the phase doc's slice notes. REND-50 is about the generated towns, which took the place of the look-only city. Approved.
- v1.57 (2026-12-29, Phase 16 slice C): debris at rest in blocks, kept after the sim has dropped it (REND-33), and trees redrawn when their move shows (REND-53).
  Two thirds of the page's work over a large city was sending buffers to the graphics card: when a part of one changes while a picture is being drawn
  from it, the card gets a new copy of the whole, 0.2 ms a MB (Apple M5). The debris field was one buffer of 19 MB, and once the sim's list was full it was
  rewritten with every message; the trees' are 5 MB each, and some tree always sways. **Cost:** none in the physics step; the figures are in the
  phase doc's slice notes. Approved.
- v1.56 (2026-12-29, Phase 16 slice C): trees far off that moved are redrawn a few at a time (REND-53). Over a large city up to 8,700 trees moved between
  two pictures, 40 ms of drawing at once. **Cost:** less at the worst; the same in sum. Approved.
- v1.55 (2026-12-28, Phase 16 slice B): walks to the front doors beside generated streets (REND-49; Spec 24, TOWN-46). The roads' lists lie in their textures 256 pieces and 512 drives to a row, since a large town has more pieces than a texture has rows. Approved.
- v1.54 (2026-12-28, Phase 16 slice A): only what is in view of the simulated town is drawn (REND-51, decision 32), and typed buildings without damage in few boxes (REND-52, decision 33). Found by the user: four towns were choppy. The picture is the same, but for doors in the look-only city, gray strips on walls and dotted seams on roofs. **Cost:** none in the physics step, and less in the picture. Frame test,
  Apple M5, High, 1920 × 1080, an EF4 over four towns, one run each: from 100 m up 84% of frames on time before and 99.8% now; from the chaser's view 99.2% and 98.6%; with quick turns and jumps 97.5% and 98.3%. The mixed town with the city all round: 95.7% and 99.2% from the chaser's view. Approved.
- v1.53 (2026-12-28, Phase 16 slice A): roads as lines and arcs in the ground's material (REND-49); the look-only city to the horizon (REND-50, decisions 30 and 31). **Cost:** none in the physics step; none in the picture with the switch off and a town on the grid.
  With the city on: Spec 24, Cost. Approved.
- v1.52 (2026-12-28): typed buildings' windows break into shards that fly, and leave their frame with teeth of glass in it (REND-47, REND-48, decision 29; REND-34). Found by the user. **Cost:** the main thread's, none while no glass flies; with 4,000 shards in the air (the cap, glass breaking all over downtown in a violent EF4's wind) 0.23 ms a draw at 1×, 0.8 ms at 4× (1.4 ms drawn at 30 fps). A tower redrawn as its parts go: 0.43 → 0.52 ms. No work in the physics step. Approved.
- v1.51 (2026-12-28, Phase 15): the ground dust layer is as deep as Spec 01 v4.0's inflow layer, λ·R_max: 60 m for the wide EF4 (was 50 for all), 14 m for a small EF1. Its table has 10 distances instead of 8,
  one of them on R_max: the wind now turns outward under an eye, and 8 missed the rule by 0.11 there (REND-31). The tubes' lean is unchanged (decision 28). **Cost:** 24 more looks at the wind a frame, about 0.01 ms. Approved.
- v1.50 (2026-12-27, Phase 14): how late and how straight moving bodies are drawn is listed under Simplifications. Text only: no rule, limit or code changed. Approved.
- v1.49 (2026-12-27, Phase 14 slice F): what moving bodies cost a draw (REND-46, decision 27). Same picture. **Cost:** a draw of 3,500 flying pieces and what goes with them, 2.7 ms before and 1.9 now, replayed without a picture; with the leaves (Spec 15 v1.23) the main thread's
  work in a frame at 4× goes from 7.6 to 6.6 ms in the app. Approved.
- v1.48 (2026-12-24, Phase 14 slice B2): houses in fewer boxes (REND-44, decision 25); simpler shapes for houses and trees from afar (REND-45, decision 26). Approved.
- v1.47 (2026-12-24, Phase 14 slice B1): the ground track is sent a part at a time (REND-43, decision 24). Approved.
- v1.46 (2026-12-24, Phase 14 slice B1): the plain view's dust and funnel rest while the storm view hides them (REND-41, decision 22); edges are smoothed once (REND-42,
  decision 23). Approved.
- v1.45 (2026-12-24, Phase 14 slice B1): flying debris and moving vehicles, trees and poles are drawn between the sim's states, never through a wall or slab
  (REND-40, decision 21). Approved.
- v1.44 (2026-12-24, Phase 14 slice B1): the graphics card's name is asked for once per context (REND-39, decision 20). Approved.
- v1.43 (2026-12-24, Phase 14 slice B1): only what changed is sent to the graphics card (REND-38, decision 19). The picture is the same. Approved.
- v1.42 (2026-12-22, Phase 13 slice D): power poles, wires and vehicles (REND-36, REND-37). Approved.
- v1.41 (2026-12-22, Phase 13 slice C): framed buildings (REND-34): columns, one slab a story, roof beams, curtain walls, inside
  walls; parapets on the top story only. No new draw call. The park's walks in the ground material (REND-35): no texel read, one
  short branch per ground pixel in the town. Approved.
- v1.40 (2026-12-22, Phase 13 slice B): the piers of a home that rolled are knocked down (REND-34); they stood up
  through a floor that came down on its own site. No cost. Approved.
- v1.39 (2026-12-22, Phase 13 slice B): stories, gables, spires, veneer and mobile homes (REND-34); a paved
  court, lane or lot on part of a block, drawn from its own edges like the paved zones (REND-35; Spec 05 v1.6).
  Cost: two more draw calls; no added texel reads outside those blocks. Approved.
- v1.38 (2026-12-21, Phase 13 slice A): parking stalls painted on the paved lots (REND-35; Spec 05 v1.4),
  the lots darker, and the pavement's round stains gone (both the user's requests).
  Cost: one texel read per paved-lot pixel, two where there are stalls. Approved.
- v1.37 (2026-12-21, Phase 13 slice A): the columns under big-box and warehouse roofs (REND-34;
  Spec 22 v1.3), so a roof open to view shows what holds it up. Approved.
- v1.36 (2026-12-21, Phase 13 slice A): streets, curbs and driveways in the ground material (REND-35).
  Cost: two texel reads and one short branch per ground pixel inside the town. Approved.
- v1.35 (2026-12-21, Phase 13 slice A): typed buildings (REND-34). Approved.
- v1.34 (2026-12-21, Phase 12 slice P): the debris field drawn incrementally (REND-33,
  decision 18), since a full rewrite for every paper or insulation tracer that came to rest, and
  for every sweep, stalled the page. Approved.
- v1.33 (2026-12-21, Phase 12 slice D3): paper and insulation drawn as puffs (REND-32; REND-21
  reworded; decision 17), since one drawn sheet or tuft per tracer couldn't be seen. Approved.
- v1.32 (2026-12-20, Phase 12 slice D2): paper and insulation (Spec 04 v3.2) drawn by the aloft
  layer, which holds the whole tracer pool (8,000), off-white and pink; at rest, by the debris
  field's layer (REND-21). Approved.
- v1.31 (2026-12-20, Phase 12 slice D, building it): pieces aloft drawn by their own instanced
  layer, rewritten when the sim steps them (every 0.1 s), under the flying-debris toggle (Flying
  debris; REND-21 unchanged). Approved.

- v1.30 (2026-12-19, Phase 12): a suction vortex's dust whirl at its own place, 80 m into its
  tube and added to the debris column (REND-20, REND-27, decision 16), so a strong vortex shows
  as a bulge of dust at the base.

- v1.29 (2026-12-19, Phase 12): the suction vortices' tubes drawn under the funnel's easing
  (REND-20): centre and radius at e of the condensation rule's, replacing the radial stretch of
  the parent's deficit, so a vortex's tube reaches the ground where its condensation does
  (decision 15).
- v1.28 (2026-12-19, Phase 12): a tube's edge as soft as the funnel's (REND-20), so dead vortices
  draw nothing; steady playback between the sim's frames (REND-26); the ground dust layer from
  the saltation flux law on the scouring wind (REND-31, decision 14). Approved.

- v1.27 (2026-12-19, Phase 12): suction vortices that live and die (Spec 01 v3.3): a vortex's
  dust whirl × its strength (REND-27); a reborn vortex takes its new place between frames
  (REND-26). Approved.

- v1.26 (2026-12-19, Phase 12): the storm view's funnel and tubes as smooth, sharp-edged
  surfaces; each tube's radius from the deficit on its outer side, read through the funnel's
  easing (REND-20: with the parent's deficit at the vortex's centre, every tube was 4·r_c wide
  from near the ground to the base, a ring of tornadoes round the funnel); the funnel flares smoothly into the wall cloud and ends at its base (REND-28); the
  profile's heights follow the tip (REND-29); the debris cloud from the vortex's own wind,
  rising with strength (REND-24, REND-27). Approved.

- v1.25 (2026-12-18, Phase 12): the tornado drawn smoothly between the sim's frames, in both
  views (REND-26). Approved.

- v1.24 (2026-12-18, Phase 12): the inflow's condensation level (Inflow humidity, H_f =
  min(H, 125·DPD), the needed deficit ρ·g·H_f·(1 − z/H), near-ground swirl in both views); exact tip heights in the storm profile;
  the debris cloud's strength from the ground wind and a dust shell in the storm-off view;
  trailing suction-vortex tubes with dust whirls at their feet (REND-22..25). Approved.

- v1.23 (2026-12-18, Phase 12 slice C): REND-20 as built: the funnel and the tubes from Spec 01
  v3.1's deficit (the parent's weakened swirl, each vortex's own, its reach 4·r_c); the interface
  (`subvortexDeficit`, `subvortexTubeRadius`, `tubeInputs`); a simplification and a decision
  noted. Approved.
- v1.22 (2026-12-18, Phase 12): suction-vortex tubes from the condensation rule (REND-20); lofted debris drawn aloft and falling out (REND-21). Approved.

- v1.21 (2026-12-09): quality tiers and the touch camera moved to Spec 21 (Phase 10); this
  spec's picture is the High tier.
- v1.20 (Phase 9 slice B): a render hook (`setRenderHook`) through which the storm layer
  (Spec 11) draws each frame: it renders the sim's scene into its own targets and composites the
  storm over it, replacing the POC's wrap of `WebGLRenderer.render`. With the storm off the frame
  is the plain render. The camera may pull back to 120 km (was 15 km) to watch the whole storm.

- v1.19 (from main, was its v1.17): with Spec 01 v1.10's faster outer decay, less ground lifts dust, so the default
  tornado's tracer count falls from ~12,000 to ~8,600. The tracers per unit emission are
  unchanged (the same dust density where dust lifts); only the stated count follows.
- v1.18 (Phase 7 slice C): the ground material draws the ground damage tracks (Spec 19, TERR-23).
- v1.17 (Phase 7): ground drawn by cover (farmland, lawn, pavement) without section-line roads,
  and the ground roughness layer (Spec 17, TERR-12, TERR-14).
- v1.16: follow aims at the core's center on the ground, the middle of the R_max ring, not
  40% of the way up the axis (REND-19). Found by the user: from a low camera the ring's far
  edge sat in the middle of the screen.

- v1.15: while following, the camera keeps facing the core: turning in place ends follow and
  zoom heads straight at the core (REND-19). The camera description is brought up to date
  with the v1.12–v1.14 controls.

- v1.14: turning follow on no longer jumps the camera: it stays put and turns to face the
  core over 0.6 s (REND-19 rewritten). Found by the user.

- v1.13: at the user's request: the camera starts over the town center, 100 m up, facing the
  spawn point, with follow off (REND-17 rewritten); turning follow on keeps the angle and
  moves the camera to look at the core (REND-19).

- v1.12: new key layout at the user's request: W/S forward and back level, A/D left and right,
  ↑/↓ height, ←/→ turn, Q/E tilt (REND-14, REND-15). The keys work after clicking in the side
  panel (REND-16). A new run no longer moves the camera (REND-18): follow mode carried it
  across the jump to the new start point.

- v1.11: new key layout at the user's request: W/S forward and back along the view (tilt
  included), A/D pan, Q/E tilt, arrows move up/down and sideways (REND-14, REND-15). The
  starting view is framed on the tornado at a few hundred metres to ~1.5 km by its size
  (REND-17): it could start 3 km or more away when the track began far outside town.


- v1.10: the camera starts over the city ahead of the tornado, facing it (REND-17), at the
  user's request (it started behind the tornado).

- v1.9: held camera keys can't stick (REND-16). Found by the user: the camera sometimes kept
  flying forward or back. Key-ups that came with ⌘/Ctrl/Alt were ignored, macOS sends none
  for keys released while ⌘ is held, and focus could leave without a window blur.

- v1.8: logarithmic depth buffer in the main view (the lab already had one). Found by the user:
  debris lying on the ground flickered in and out as the camera moved. A shingle's top is
  2.5 mm above the ground, and with the camera's 1 m–30 km range a linear depth buffer can't
  separate the two a few hundred metres away.

- v1.7: free camera at the user's request: keyboard flying with height-scaled speed, map-style
  panning (left-drag pans, right-drag turns: with orbit on the left button the view kept
  turning around the same point), zoom to the cursor, down to street level (REND-14). Right-drag
  and the arrow keys turn the camera in place, not around a far-off point (REND-15).
- v1.6: dust lifts over the whole area where the ground wind exceeds the threshold (within
  the damage range), weighted by the dust-emission rate, and the tracer count follows the total
  emission (REND-12, REND-13; REND-07 bounds). At the user's request: the fixed 2·R_max area
  left wide tornadoes damaging far beyond their dust.
- v1.5: component houses; debris field drawn with multiplicity (REND-08 rewritten).
- v1.4: flying debris layer (REND-09); brighter default lighting and a Brightness control.
- v1.3: houses with damage visuals and damage colors (REND-08).
- v1.2: first visual pass pulled forward from Phase 5 at the user's request: physics-shaped
  condensation funnel, dust tracers, storm environment, layer toggles, picking and probe markers.
- v1.1: larger ground (whole path fits), arrow window around the tornado, bigger arrows and a
  closer camera for readability, R_max ground ring, setFollow.
- v1.0: Phase 1 scope written and approved.
