# Spec 19 — Ground Damage Tracks

Status: Approved (v1.11) — Phase 7, slice C; v1.1 Phase 12 slice C (suction vortices); v1.2 Phase 12 (scour depth drawn); v1.3 Phase 12 (peak-wind layer); v1.4 Phase 12 (the track's edge at the weakest plants' threshold, the storm's wind in its reach); v1.5 Phase 13 slice A (no scour on pavement); v1.6 Phase 12's final gate (scour calibrated with suction vortices, BL-063 and BL-064). Requested by the user 2026-11-26 (designed in another
session). Technical choices are made below (CLAUDE.md rule 1). Extends Spec 17: the track is
part of the ground cover and feeds the roughness field.

## Purpose

A tornado marks the ground it crosses: crops and grass laid flat, then stripped, then the soil
scoured bare, with gouges and drag streaks where debris hit. The marks stay after the core has
passed, and survey teams read them (Phase 8's storm report uses them in open country). Here
the marks come from the physics: each patch of ground records the wind it felt, for how long
and with how much debris, and its state and look follow from that. Strength is never an input.

## Model

### The track grid (sim state)

A grid of **2 m cells** in tiles of 32 × 32 cells (64 m), created only where the tornado
reaches, so an untouched map costs nothing. It lives in `src/sim`, is deterministic, and is
updated every **0.5 s of sim time** (fixed times; the wind at a point changes over
R_max ÷ forward speed, tens of seconds) for the cells within the **active radius**: where the
near-ground wind can exceed the weakest cell's lowest threshold (crop lodging × 0.8), from an
upper bound on the 2 m wind (swirl with its overshoot, inflow and the full carried wind),
within 10·R_max: the farthest radius where the bound still reaches it. *(v1.4)* With a storm the
carried wind beyond R_max blends toward the storm's own 10 m wind (Spec 01 v3.0), so the bound
takes that part at the storm's largest surface wind within 10·R_max (Spec 16 v1.13, as the
report's swath does), on the smoothest terrain's 2 m profile (β ≥ 0.08); the storm's outflow
is 25–30 m/s, so with a storm the radius is in practice 10·R_max. (A fixed 3·R_max cap cut strong tracks off along a straight line: the EF4
preset's 2 m wind is still ~29 m/s at 5·R_max on its strong side.) Each update samples the wind at **2 m** (canopy
and turf height) with `windAt` (the terrain's β included, Spec 17) on an 8 m lattice aligned
with the tiles, and interpolates it to the cells (the wind is smooth on the core's scale). To
keep the cost down (TERR-24):
- *(v1.4)* a cell takes a wind (its peak, its dose) only at or above the weakest cell's lowest
  threshold (crop lodging × 0.8), and an 8 m block (a far 32 m patch) whose strongest corner
  (sample) is below it is skipped: nothing in it can change. (Before v1.4 that cut was crop
  lodging itself, 28 m/s, so the weaker plants, which lodge from 22.4 m/s, never did, and the
  track ended where half the cells had lodged instead of fading out.)
- an 8 m block is skipped when even its strongest corner can't beat the lowest peak among its
  cells and is below the scour onset (interpolation never exceeds the corners), which is
  everything the core has passed;
- beyond 1.5·R_max, where the wind changes slowly, each block updates every fourth pass
  (staggered), its dose over that longer interval;
- beyond 3·R_max (smooth wind), one wind sample per 32 m patch serves its cells, every eighth
  pass, its dose over that interval *(v1.6; pavement takes none)*: the 400 mph
  what-if passes the scour onset out to ~4·R_max, an EF5 only behind it, over ground already
  flattened (at most 4 s of dose).
- *(v1.1)* **Suction vortices** (Spec 01 v3.1) sweep a point in about a second, not tens of
  seconds: between the 0.5 s passes, the blocks within 2·r_c (plus half a lattice spacing) of
  each vortex are updated again each time the vortices have moved half a lattice spacing (Ω·r_v
  plus the forward speed; ~10 Hz in the EF4 wedge), the same way. So their cycloidal streaks are
  drawn whole, not as beads every 19 m. A tile those passes touch keeps the time each cell's dose
  was last integrated, so each interval is counted once; other tiles integrate each pass's
  interval as before. The active radius's bound includes the vortices (TERR-15).

Per cell:

1. **Peak wind and its direction.** The highest 2 m wind so far and the direction it blew
   toward at that moment. This is the way lodged crops and pushed-over grass lie. Because the
   swirl, the inflow and the forward motion combine, the rows on each side point toward a
   convergence line near the track centre, offset toward one side (as in surveyed tree-fall
   patterns of cyclonic tornadoes, e.g. Karstens et al. 2013); the pattern isn't drawn, it
   follows.
2. **Scour dose.** Grass, crops and topsoil are removed by sustained wind and by debris
   sandblasting the surface, not by one gust (Jarrell, 1997: a slow F5 scoured fields up to
   46 cm deep). The dose grows only while the wind is above the scour onset u_s, at the rate
   of the aeolian erosion law already used for dust (Spec 06; Gillette & Passi 1988):

   ```
   dD/dt = (u/u_s)³ · (1 − (u_s/u)²) · (1 + k_d · φ)      for u > u_s, else 0
   ```

   where u is the 2 m wind and φ the **debris load**: the mass of flying debris below 3 m
   within the cell's tile in that update, per m² (kg/m², from the debris pool). A slow tornado
   holds a cell above u_s for longer, so it scours more than a fast one of the same peak.
   *(v1.6)* u_s is where the wind starts to take soil and torn plants, well below the wind that
   leaves a scour a surveyor would see: that takes a dose of D₁ or more (Parameters).
   Pavement (paved lots, streets, driveways) has no soil to lose: its dose stays 0 *(v1.5)*.
3. **Marks.** Debris gouges and drag streaks, taken from the debris events (Spec 04): a light
   piece landing on open ground (not a slab) faster than 5 m/s darkens the cells under its
   footprint, more for more momentum (log of mass × speed, at most 60 of 255 per landing); each
   debris step a piece slides on open ground faster than 2 m/s darkens the cell it reaches
   faintly (log of mass × distance, at most 8), so a slide leaves a streak along its path.
   Marks are a darkness per cell (0–255), accumulated. Open country has few marks: no houses
   shed debris there.

### Cell state

From peak wind (lodging, by the cell's cover) and dose (scouring):

| Cover | State | When | z₀ (m) |
|---|---|---|---|
| farmland | standing | peak < 28 m/s | 0.03 (cover) |
| farmland | **lodged** (flattened, lying in the peak direction) | peak ≥ 28 m/s | 0.010 |
| farmland | **snapped and shredded** | peak ≥ 48 m/s | 0.015 |
| lawn | standing | peak < 35 m/s | 0.008 (cover) |
| lawn | **pushed over** | peak ≥ 35 m/s | 0.006 |
| both | **thinned** | D ≥ D₁ | 0.005 |
| both | **stripped** (vegetation gone, some soil) | D ≥ D₂ | 0.002 |
| both | **bare soil** (scoured) | D ≥ D₃ | 0.001 |
| pavement | standing | always | 0.001 (cover) |

*(v1.11)* In a generated town (Spec 24) rough grass, hay and wheat go by farmland's rows, pasture by lawn's; young rows and bare soil have nothing that would lie flat, so they stand until their soil goes. Each stands with its own z₀ (Spec 17).

Each cell has its own **strength**: its plants' thresholds (lodging, snapping, pushed over)
and its soil's dose thresholds are each scaled by 1 ± 20%, fixed by the cell's position (a
deterministic smooth noise over ~24 m patches, 85%, plus a little 2 m jitter, 15%), since
soil and crop variation comes in patches tens of metres across.
Real fields and lawns aren't uniform; it gives the track ragged, patchy edges instead of
smooth contour lines. Scouring states override lodging; states never go back. A **gouge** or **streak** marks the
look only (too small to matter to z₀ at 20 m). Crops lodge at a lower wind than mowed lawn,
which is short and sits low in the surface layer.

### Roughness (Spec 17)

A track changes the ground cover, so it feeds the roughness field at its next update (every
2 s): each 20 m roughness node's cover ln z₀ is the area-weighted mean over its window of the
track cells' ln z₀ (untouched cells keep the cover's). Scoured or lodged ground is smoother,
so the near-ground wind behind the core strengthens there, as over a flattened neighborhood.
Where houses stand, the roughness keeps the near-ground wind lower, so the scoured strip
narrows through town without any special rule.

### Drawing (Spec 06)

The renderer reads the track tiles (never writes them) into a texture atlas (one row per tile)
sampled by the ground material (Spec 17's single ground surface). It draws continuous amounts
per cell, not the states, so transitions follow each cell's own strength:

- **flattened:** how far the peak wind went past the cell's own lodging threshold (from 85% of
  it, full at 135%): the vegetation lightens (up to 18%) with streaks along the stored
  direction, so the convergent rows show; well-flattened crops (not lawn) take a faint straw
  mottle over ~6 m patches (broken stalks); flattened lawn shifts toward pale, yellowish green
  (blade undersides and thatch, up to 45%) with clear lay lines, since lightening alone doesn't
  show on bright mowed grass;
- **soil showing:** rises smoothly with the dose against the cell's own erodibility (from 80%
  of the thinning dose, *v1.6*, to the bare-soil dose), so a scoured core fades out through a
  fringe of thinned, part-exposed ground; toward soil colour with slight patch variation;
- **scour depth** *(v1.2)*: past the stripped dose the soil darkens with the dose, up to 40% at
  the bare-soil dose (both against the cell's own erodibility, smooth in the dose's logarithm):
  the dose is how much soil the wind has taken, and deeper scour strips the crop residue and the
  dry surface and bares the darker, moister soil under it. So the extra scour of a suction
  vortex's pass draws its loop darker across a scoured path, where v1.1 drew the whole path the
  same brown once it was stripped;
- **marks:** darken toward dark soil, at most 55%;
- **pavement** *(v1.5)*: none of the first three, whatever the cells beside it hold; marks show as
  scuffs at a quarter of their strength on soil, since light pieces scrape concrete but don't gouge it.

**Peak-wind layer** *(v1.3)*: a display toggle (Spec 07, off by default) colours each track cell
by its stored peak 2 m wind, the way a damage survey maps the swath: a fixed scale from 20 to
80 m/s on a perceptually ordered ramp, dark purple to yellow (plasma; monotone in lightness, so
the colour order is also a light order), laid over the ground at 85% so it reads in the storm's
dim light; below 20 m/s it fades out by 14 m/s, so the edge of the track's tiles doesn't show.
A legend gives the scale in m/s and mph and marks the thresholds on it (crops lodge, lawn
flattened, crops snap, scouring starts). It is an instrument: it shows the quantity the damage
was computed from, at the cells' own 2 m resolution, and changes nothing else. Suction-vortex
loops show in it as curved swaths 10–15 m/s above the ground beside them.

Marks stay for the rest of the run. The track darkens where the storm strengthens and fades
where it weakens, because the cells felt that; its width follows the core's size, not its
strength, because the wind's radial reach scales with R_max.

### What to expect (the calibration targets, TERR-19)

- **EF0–1:** patchy lodging, mostly on the side where swirl and forward motion add; a faint,
  broken track; no scouring.
- **EF2:** crops lodged across the whole path in the inward pattern; lawn pushed over; light
  streaks.
- **EF3:** crops snapped and shredded, grass thinned, patchy stripping in the core; many gouges.
- **EF4–5:** crops gone near the centre and lodged only at the edges; grass and topsoil
  stripped to bare soil, most where the storm moves slowly; dense marks. Suction-vortex loops
  appear on their own once Phase 12 adds multiple vortices (no special case here).

## Interface

```ts
// src/config/terrain.ts (TRACK)
// src/sim/groundTrack.ts
class GroundTrack {
  update(dt: number, s: TornadoState, terrain: Terrain, debris: readonly Piece[]): void;  // every 0.5 s
  landing(p: Piece, speed: number): void;   slide(p: Piece, x0: number, z0: number): void;
  readonly list: TrackTile[];   version: number;
  cellAt(x: number, z: number): { peak; dirRad; dose; state; mark; cover } | null;
  coverLnZ0(x0: number, z0: number, x1: number, z1: number, baseLn: number): number | null;
}
SimSnapshot.groundTrack: GroundTrack (read-only to callers)
// src/render/groundTrackLayer.ts (v1.3)
peakTexels(t: TrackTile, out?): Uint8Array      // one byte per cell: peak / 102 m/s · 255
peakWindColor(v: number): THREE.Color           // the layer's colour for a 2 m peak (m/s)
TrackLayer.setPeakWind(on: boolean): void       // Layers.peakWind (Spec 06's renderer)
DebrisField.marks: { landing(p, speed); slide(p, x0, z0) } | null   // set by the sim
```

## Parameters

| Name | Unit | Value | Source / note |
|---|---|---|---|
| cell / tile / lattice | m | 2 / 64 / 8 | resolves gouges and lodging rows; tiles keep it sparse; the wind is sampled on the lattice |
| update interval | s (sim) | 0.5 (outer ring 2) | wind at a cell changes over tens of seconds |
| sample height | m | 2 | canopy and turf height (lodging studies measure at 1–2 m) |
| crop lodging onset | m/s at 2 m, 3-s gust | 28 | canopy failure 16–30 m/s in sustained wind (Berry et al. 2021; Baker et al. 2014; cereal canopies ~11.6 predicted); the sim's winds are 3-s gusts, so lodging sits at the top of that range; calibrated (TERR-19): EF0–1 patchy, EF2 across the path |
| crops snapped | m/s at 2 m | 48 | calibrated: EF3 (51–62 m/s at 2 m) snaps them, EF2 (41–50) only lodges them |
| lawn pushed over | m/s at 2 m | 35 | decision: mowed turf is short and stiff and sits low in the surface layer; no field data found; above crop lodging, per the design |
| scour onset u_s | m/s at 2 m | 40 *(v1.6, was 50)* | calibrated with D₁–D₃ (TERR-19, decision 10): the highest onset at which no preset scours less for moving slower; within EF2 (41–50 m/s at 2 m), whose dose stays under D₁ |
| debris weight k_d | m²/kg | 2 | debris doubles the rate at 0.5 kg/m² of flying debris below 3 m; not separately calibrated (no debris in the open-country calibration) |
| D₁ / D₂ / D₃ | s | 6 / 16 / 50 *(v1.6, was 0.5 / 1.5 / 8)* | calibrated with suction vortices (TERR-19; `scripts/calibrate-scour.ts`): EF2 core none (its largest dose 4.4); EF3 36% thinned or more, 14% stripped; EF4 wedge 60–61% stripped or bare, 17% bare, at half speed 83–87% and 20–21%, at a quarter 100% and 52% (`scripts/validate-scour-speed.ts`); EF5 all bare |
| z₀ of states | m | see table | Wieringa (1993) classes: flattened canopy ~0.01, short grass 0.005–0.008, bare soil 0.0002–0.005 |
| gouge landing speed / streak speed | m/s | 5 / 2 | below them a piece settles or creeps without marking |
| cell strength variation | – | ±20% plants, ±20% soil; ~24 m patches | patch-to-patch variation in crops, turf and soil; gives lobed, patchy edges |

All values go in `src/config/terrain.ts` with these sources. The scour thresholds are the
weakest-sourced numbers in the model: published scouring is case reports (Jarrell 1997;
Neshoba County 2014; the December 2021 Arkansas cropland scars seen from satellite), not
measured thresholds, so they are calibrated to those outcomes and logged as a simplification.

## Acceptance criteria

- **TERR-15**: The track is deterministic (same seed and inputs, same cells) and only cells
  within the active radius are updated; a map the tornado never crosses has no tiles.
- **TERR-16**: Each cell's direction is the 2 m wind's direction at its peak; across an EF2-like
  pass the lodged rows converge on one line within R_max of the centreline, with ≥ 80% of the
  lodged cells on each side of it pointing toward it.
- **TERR-17**: Crops lodge at a lower wind than lawn is pushed over; in an EF1 pass lodging is
  patchy and at least 1.5 times as common on the side where swirl and forward motion add
  (*v1.4*: twice before, when the weaker plants couldn't lodge; see the changelog).
- **TERR-18**: Scouring depends on duration and debris: the same storm at half the forward speed
  gives > 10% more total dose over the core, with ≤ 10% of its cells at an earlier state (cell
  by cell the passes sample different moments); a debris load raises the dose rate; a wind at
  or below u_s gives none.
- **TERR-19**: Calibration, as the app runs *(v1.6: suction vortices on)*: preset passes over
  farmland give the targets: EF2 > 90% of the core lodged and none scoured, at its own speed and
  at half of it; EF3 scoured in under half of the core and less at the edges; EF4 > 50% of the
  core stripped or bare, with more lodged or snapped than scoured at the edges; EF5 > 90% bare.
  Slower scours more: at half its forward speed the EF4 has > 10% more mean dose, more of its
  core stripped or bare and at least as much bare soil, and the EF3, near the onset, no more
  than 10% less mean dose.
- **TERR-20**: Track width follows the core's size, not its strength: doubling R_max at the
  same V_max roughly doubles the lodged width (±25%); raising V_max at the same R_max widens it,
  never beyond the active radius on either side.
- **TERR-21**: Lodged and scoured cells lower the roughness: at the next roughness update the
  node over a scoured strip has a lower z₀ than before, and the 5 m wind there is higher.
- **TERR-22**: Debris landings faster than 5 m/s leave gouges and slides leave streaks along
  their paths, at the pieces' positions; slower landings leave none.
- **TERR-23**: Drawing: the renderer only reads the track; ground the core has left behind
  keeps its marks unchanged; lodged cells carry their stored direction to the shader; scoured
  cells shade toward soil in stage order. *(v1.2)* Past the stripped dose the soil darkens
  steadily with the dose up to the bare-soil dose (none before, the most after), so a suction
  vortex's loop in an EF4 path (dose 31 against 24 beside it, as measured, *v1.6*) draws at least
  8% darker.
- **TERR-24**: Cost: in the `ef4-town` bench scene's approach window the track's updates take
  ≤ 0.37 ms a physics step on the reference machine *(v1.8)*.
  Checked with the validation tests (`tests/validation/terrain.timing.test.ts`), like TERR-13's times.
- **TERR-26** *(v1.1)*: With suction vortices, each cell's peak is within 2 % of the peak of its
  lattice-interpolated 2 m wind over every physics step (3.8 % without the vortex passes), and
  the dose over the core's swath within 10 % of that wind's integral.
- **TERR-27** *(v1.3)*: Peak-wind layer: off by default; when on, each track cell is coloured
  by its stored peak (encoded within 0.2 m/s) on a fixed 20–80 m/s scale that rises in
  luminance from end to end; cells with no recorded wind and ground with no track stay
  uncoloured, and below 20 m/s the colour fades out by 14 m/s; the layer reads the track only.
  A suction vortex's loop (64 m/s against 55 beside it, as measured in an EF4 path) draws at
  least 0.15 apart in linear RGB. The legend shows the same scale with the four thresholds.
- **TERR-28** *(v1.4)*: The track's edge is the weakest plants' threshold: in a pass over
  farmland, cells record a peak down to crop lodging × 0.8 (none below it), cells with peaks
  between that and crop lodging are recorded and the weaker plants among them lodge; and with a
  storm, no 2 m wind between the active radius and 10·R_max reaches crop lodging × 0.8 (the
  EF2–EF4 presets, mature, with their suction vortices).
- **TERR-31** *(v1.6)*: The dose has no edge at 3·R_max: in a pass of the 400 mph what-if preset
  over farmland with the storm's wind, ground that never comes within 3·R_max and whose 2 m wind
  passes u_s takes a dose within 25% of that wind's own integral; pavement there takes none.

- **TERR-30** *(v1.5)*: Pavement neither lodges nor scours: under a violent core its cells keep dose 0,
  the standing state and the cover's z₀, and are drawn without flattening or soil, while grass beside
  them scours; their peak wind is still recorded and drawn in the peak-wind layer.

- **TERR-33** *(v1.10)*: A track holds at hand only what the storm is at: a tile that has been out of the storm's reach (200 m beyond the active
  radius) for 10 s keeps its peaks, directions, dose, states and marks, and drops the cells' own strengths and dose stamps, which are made
  anew if wind reaches it again. A tile has peaks, dose, states and marks only once there are any: one that only debris has marked is its marks. The track is
  the same, to the last bit, as one that keeps everything, also where the storm returned, and so is the copy that is drawn. Cost: less than nothing per step (a
  look at the tiles at hand every 16 s). Of a violent tornado's 900 tiles a kilometer 30% were ever scoured and half changed state: 8 KB a tile in place of 21, or
  29 where suction vortices passed.
- **TERR-35** *(v1.11)*: Each kind of ground is marked in its own way: under one violent core pasture is pushed over at the lawn's wind, rough grass, hay and wheat lodge and snap at the crops', young rows and bare soil do neither, and all scour alike; each is drawn so (pasture pales as lawn does, nothing lies flat on bare soil), at any distance. A cover without kinds gives the same track and the same picture as before.

## Simplifications / out of scope

- Pavement never comes up. The most violent tornadoes are reported to have peeled asphalt off roads.
- Scour thresholds calibrated to case reports, not measured (see Parameters).
- *(v1.6)* Just over the onset, forward speed is a large share of the wind, so a storm whose core
  barely passes it gains little from moving slower (the EF3's mean dose is the same at half
  speed).
- One sample height (2 m) for crops and turf; no crop growth stage, height or soil moisture
  (wet soil scours differently).
- Debris load counted per tile, not per cell; only light pieces mark the ground (heavy rigid
  bodies run in their own engine and don't report landings yet).
- Cells are drawn as 2 m squares (nearest sampling), softened by the lodging streaks.
- *(v1.3)* The peak-wind layer shows the 2 m wind the track keeps, not the 10 m wind of the EF
  scale; beyond 3·R_max one sample serves each 32 m patch (Model), so the far, weak edge of
  the layer is blocky.
- *(v1.4)* Cells keep no wind below the weakest plants' threshold (22.4 m/s at 2 m), so the
  peak-wind layer starts there, not at its scale's fade (14–20 m/s). With a storm, its outflow
  beyond 10·R_max lodges nothing on the track (the report's swath has the same limit).
- *(v1.1)* The 8 m lattice rounds a suction vortex's cusp (its peak at r_c, 5–50 m): measured
  1 % of the peak in the EF4 wedge against the same lattice sampled every step.
- No ground marks under slabs or inside the town's lots beyond the lawn's own state.
- Trees (Phase 11) will add their own marks (fallen trunks, root balls).

## Decisions

Made by Claude, prioritizing realism; see CLAUDE.md.

1. **Its own spec, extending Spec 17.** Spec 17 is approved and tested; adding untested
   criteria to it would break the trace until slice C is built.
2. **Scour as an aeolian erosion dose, weighted by debris.** It already models how the soil's
   surface responds to wind (the dust uses it) and captures duration, which observations show
   matters more than the peak.
3. **2 m cells, sparse tiles, 0.5 s updates, skipped blocks, a slower outer ring.** Fine enough
   for gouges and lodging rows. The first version (0.25 s, every cell each pass) cost 12.5% of
   the EF4 step; these bring it to ~3% (TERR-24's budget: 3.5%, given in ms since v1.8) without changing the calibrated
   result.
4. **Marks from debris events, not drawn decorations.** Every mark has a piece behind it.
5. **Lodging thresholds on the gust basis.** The published failure speeds are for sustained
   canopy wind; with them as 3-s gusts, even EF0 flattened its whole core. At the top of the
   range they give the patchy EF0–1 tracks surveys describe.
6. **Suction vortices by distance moved (v1.1).** The extra passes run by how far the vortices
   have moved (half the 8 m lattice), not every damage step: finer sampling in time than the
   lattice resolves in space buys nothing, and at ~10 Hz they cost a third of 30 Hz.

7. **Scour depth drawn (v1.2).** Found by the user (no suction-vortex loops to be seen on an EF4
   path). The track records them: each vortex left a swath 20–40 m wide sweeping across the
   path's left side, with peaks of 60–68 m/s against 50–56 m/s beside it. Where a loop crosses
   the scoured core it has about a third more dose (3.8 against 2.8 on one, 7.5 against 3.6 on
   another), but past the stripped dose v1.1 drew every cell the same brown, so a loop showed only
   as a few bare patches and a ragged hook at the core's edge. Drawing the dose between the
   stripped and bare thresholds as darkening shows what the sim computed, how deep the wind
   scoured; no new state or threshold. In the app the deepest scour runs down the core's middle,
   so the loops add darker bands on that gradient rather than standing out on their own. Tried
   and not taken: drawing crops past their snapping threshold toward straw (shredded) up to 1.4
   times it, for the loops beside the core: the cells' ±20% strength patches (~24 m) are as large
   as a vortex's extra wind, so it drew blotches, not loops. Also tried and not taken: drawing
   flattened vegetation lighter lying away from the viewer and the sun and darker lying toward
   them (mowing stripes), up to 20% and then 40%: at a loop's edge the lay turns only 14–70°,
   and in this scene mostly near the sun's own direction, so the change was a few percent, below
   the track's 4–6 m mottle and the 125 m field patchwork; in the app the loops did not show at
   either strength. Cost: none (the texel's soil channel
   carries the dose's position on the same log scale, and the shader derives both the soil
   amount and the darkening from it).

8. **A peak-wind layer for the loops (v1.3).** At the user's request, after decision 7's
   ground shading left the loops faint: the track records them clearly (peaks 60–68 m/s against
   50–56 m/s beside them), but in crops already flattened by an EF4's own wind, a natural-looking
   ground can't show a 10–15 m/s difference. A survey-style map can, and it is honest: it shows
   the stored quantity, labelled, as an instrument the user switches on. Plasma, not the
   roughness layer's viridis, so the two layers can't be mistaken for each other; both are
   perceptually ordered. A multi-hue ramp rather than one hue, because the ground under it is lit
   unevenly (storm shadow, sun), which a lightness-only scale would confound. Cost: with the layer
   off, one byte per changed cell encoded with the track's texels and no upload; on, the peak
   atlas (a quarter of the track atlas's bytes) uploads with it and the ground reads one more
   texel per pixel; no physics cost.

9. **The track's edge at the weakest plants' threshold (v1.4).** Found with the peak-wind layer
   (decision 8): the EF4's track ended in a 32–64 m staircase where the 2 m wind was still
   28–32 m/s. The cells' ±20% strength exists to make edges ragged, as surveys show; a cut at
   the average plant's threshold kept only the stronger half of that, so no plant lodged below
   28 m/s and the edge went from half lodged to untouched. The cut is now the weakest plant's
   threshold, the same one the active radius uses. Separately, the active radius ignored the
   storm's wind: on the EF3 it cut the track at 731 m where the 2 m wind was still over 28 m/s
   on its strong side. The storm's outflow lodging crops beside a tornado's path is real (rear-
   flank gusts of 60+ mph lodge crops); beyond 10·R_max it is left out (a limit shared with the
   report's swath). Cost: the far zone samples out to 10·R_max with a storm, one wind per 32 m
   patch every eighth 0.5 s pass, and more cells and tiles are recorded: +0.07 ms per step on
   the EF4 town scene, frames unchanged (Phase 12's notes); accepted by the user.

10. **Scour calibrated with the suction vortices (v1.6; BL-063, BL-064).** The first calibration
    (onset 50 m/s, doses 0.5 / 1.5 / 8 s) ran a single vortex at the old EF4 strength. With the
    vortices, which hold the ring's own wind down, the EF4's core sat just over that onset, where
    the forward speed's share of the wind counts for more than the time spent: at half speed it
    scoured *less* (58% → 37% of the core stripped, 15% → 3% bare). TERR-19, still a single vortex,
    had its core all stripped at full speed after the EF4 went to 59 m/s. The core's 2 m winds were
    recorded for EF1–EF5 at full, half and quarter speed, three seeds each, and every onset from
    36 to 50 m/s tried on them with the thinning dose set just past the EF2's largest. From 46 up
    the EF4 reverses; at 42–44 the EF3 still does; at 40 none does. The lower onset is also the
    better physics: wind moves soil and torn plants long before the ground looks scoured, so the
    state should come from how much was taken (the dose), not from a gust passing a high threshold.
    D₂ and D₃ keep the EF4 at its own speed close to what the app drew (57–60% → 60–61% stripped, 15% →
    17% bare). With the storm's wind on as well the order holds: EF4 wedge 72% stripped at its own
    speed and 98% at half; the EF2's largest dose is 4.2 s, under the 4.8 s that thins the weakest
    cells. Price of the change: longer scouring smooths over the vortices' one-second streaks, so their loops draw
    8–14% darker than the ground beside them near the core's middle, not 20–24% (the peak-wind
    layer still shows them plainly). Drawing soil from 80% of the thinning dose, where the weakest
    cells thin, keeps the EF2's path free of it; the lower onset spreads the dose wider, so the
    soft fringe is wider than before all the same (345 m against 210 on the EF4 wedge's left).
    Compute: the track costs 0.164 ms per step against 0.159 on the EF4 town scene, 1.7–1.8% of
    the step (TERR-24), and the step as a whole is no slower.

11. **No dose on pavement (v1.5).** Found by the user: paved lots turned to soil under the core. The
    state and the roughness were right (pavement always stood), but the cells still summed a dose and
    the drawing paints soil from the dose. The dose is soil removed, so pavement has none.

## Changelog

- v1.11 (2026-12-30, Phase 16 slice D2): the kinds of ground of generated towns (TERR-35; Spec 24, TOWN-61). Tracks elsewhere are unchanged. Whether a cell is turf goes along with its mark to the picture, in a bit the drawing didn't use. **Cost:** none a step. Approved.
- v1.10 (2026-12-29, Phase 16 slice C): what v1.9 says is dropped behind the storm is dropped (TERR-33), and a tile holds only
  what has happened in it: debris lands far beyond the wind that marks the ground, and each such tile held 21 KB. Approved.
- v1.9 (2026-12-29, Phase 16 slice C): in a generated town the track has no edge but the moving map's, and tiles of it far behind the storm keep peaks, dose and state only; what can be worked out again is dropped and made anew when asked for (Spec 24, TOWN-29). Nothing changes in the hand-made towns. Approved.
- v1.8 (2026-12-27, BL-135, accepted by the user): TERR-24's limit is in ms, 0.37 a step, which is what 3.5% of the step was before Phase 14 (10.6 ms). As a share it failed (3.8 to 4.0%)
  because the rest of the step got a third cheaper; the track costs what it did, 0.28 ms a step then and 0.29 now. No code changed. Approved.
- v1.7 (2026-12-23): TERR-24's test moves from the unit tests to the validation tests (the user): 26 s of the EF4 bench scene, and
  a share of time that the files running beside it skew. Its limit is unchanged. Approved.
- v1.6 (2026-12-21, Phase 12's final gate, BL-063 and BL-064): scour onset 50 → 40 m/s at 2 m and
  dose thresholds 0.5 / 1.5 / 8 → 6 / 16 / 50 s, calibrated with suction vortices, so a slower
  storm scours more (TERR-19 restated, decision 10); the far zone adds dose (TERR-31); soil drawn
  from 80% of the thinning dose (was 25%); TERR-23's loop at its new doses. Approved.

- v1.5 (2026-12-21, Phase 13 slice A): pavement neither lodges nor scours in the drawing either
  (TERR-30, decision 11). Approved.

- v1.4 (2026-12-20, Phase 12): the track's edge at the weakest plants' threshold (crop lodging
  × 0.8, not crop lodging), and the active radius's bound includes the storm's wind (TERR-28,
  decision 9). TERR-17's one-sidedness 2× → 1.5×: in its EF1 pass the weaker plants now lodge
  on both sides, more of them on the weak side, whose winds lie in the 22–28 m/s band (lodged
  cells, strong side against weak: 205 against 82, 2.5×, before; 222 against 112, 2.0×, after);
  1.5× still says "mostly on one side" with room for the seed. Approved.

- v1.3 (2026-12-19, Phase 12): peak-wind layer (TERR-27, decision 8). Approved.

- v1.2 (2026-12-19, Phase 12): scour depth drawn: past the stripped dose the soil darkens with
  the dose, up to 40% at the bare dose (TERR-23, decision 7), so a suction vortex's extra scour
  shows across a scoured path.

- v1.1 (2026-12-18, Phase 12 slice C): suction vortices: extra passes round each vortex as it
  sweeps, cells' dose stamps, the bound with the vortices (TERR-15, TERR-26). Approved.

- v1.0 (2026-11-26, slice C build): approved and built. Thresholds calibrated on the gust basis
  (crop lodging 28, snapping 48, lawn 35 m/s at 2 m; doses 0.5 / 1.5 / 8); updates every 0.5 s on
  an 8 m lattice with skipped blocks and a slower outer ring (cost); marks are a darkness per
  cell; TERR-16 restated as convergence on one line near the centre (the line is offset, as in
  surveys); TERR-18 compares the core as a whole; TERR-19's slow case is EF4 (EF5's core is bare
  at either speed). After the user's review in the app: per-cell strength (±20%) for ragged,
  patchy edges; drawing from continuous flatten and soil amounts (the discrete states drew
  hard contour lines and a speckled straw ring); much lighter debris marks (sliding pieces
  had painted the lawn nearly black). Then, after the user's look at an EF5 track: the
  variation in ~24 m patches (per-cell variation broke the edge into speckle) and a wider
  soil fringe (from 25% of the thinning dose). Then, after the user saw a too-smooth straight
  edge on a strong track's right side: the 3·R_max cap replaced by the physical active radius
  (within 10·R_max), with a coarse far zone (one sample per 32 m, every eighth pass) to stay
  within the cost (TERR-20 restated). Then, after the user saw no change on suburban lawns (the
  sim had pushed over 59% of an EF2's core lawn and scoured 72% of an EF4's): flattened lawn
  drawn paler and yellower with lay lines. TERR-24's budget is 3.5% (was 3%): Phase 7's
  profiling made the rest of the step 5–9% faster, so the track's unchanged ~0.3 ms per step
  became ~3.0–3.1% of it; coarsening the wind lattice to win it back would cost resolution for
  small tornadoes. The field's `windAt` path now passes the outer reach (Spec 01 v1.11) like
  the class path does.
- v0.1 (2026-11-26): drafted at the user's request (another session's design).
