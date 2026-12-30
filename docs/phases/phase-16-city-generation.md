# Phase 16 — City generation

Status: Building (since 2026-12-28). Slices A, B and C are done (their notes are below) and the targets are agreed; the rest is planned. Phase 15 closed on 2026-12-28. Branch `phase-16-city-generation`, from `main` at `aab8692`, with `main` merged in at `289207f`.
Draft specs: [24 Generated towns](../specs/24-generated-towns.md) (the parts of slices A to C are approved), [25 Farm buildings](../specs/25-farm-buildings.md). Published figures: [sources](phase-16-sources.md).

## Goal

Pick rural, small town, medium city, large metro or major metro, press **New town**, and get a believable place that no one planned by hand, at its real size: its own outline, roads, neighborhoods and names, and
as sound for the physics as today's mixed town.

## What the user decided (2026-12-28)

| Question | Decision |
|---|---|
| Size | **Every town at its real size, whole:** a medium city is 10–14 km across, Oklahoma City 37, Dallas–Fort Worth 76. The cost should follow the storm and the view; what isn't in view isn't drawn. *(Replaces the first answer, a piece of a city on a map of 5.2 km)* |
| Streets | Grids in old parts, winding streets and cul-de-sacs in newer suburbs |
| The mixed town | Stays in the list and as the reference for speed and damage. The app opens on a generated medium city |
| Controls | The type and a New town button; a name, and a number that brings the town back. No sliders |
| Shape | **Not squares.** Each town grows an outline of its own, with fields beyond |
| Where a storm crosses a big city | A small map of the town, on which the path can be dragged. It opens with a good path set |
| How long the path can be | **Up to 20 km:** either end can be pulled. The simulated map moves with the storm. *(Since 2026-12-29; first 50 km, as long as the longest real ones, which would have missed the memory target)* |
| Where highways cross other roads | **Flat for now.** Junctions get their final layout in this phase; Phase 17 lifts one road at each |
| Streets near freeways | Dead ends only where they are worth having, and no streets round a ramp to avoid one. Main roads go straight on where they can. Two streets that nearly face each other across a main road become one. Checked on a sketch first, then **in every type of town** |
| A freeway that ends at another | **A wide split with every turn,** the two left turns on bridges. Not a trumpet: "looks weird" |
| Parking | **Planned with the buildings:** apartments, shops, offices, industry and the rest (Spec 24, Parking). The mock-up has it in every town type |
| Where town meets country | **Blended, in a slice of its own after slice D, before farm buildings** (2026-12-30): "all of a sudden you hit just super green grass and it just doesn't look natural" |

Agreed earlier: barns, outbuildings and grain silos come with the rural settlements (2026-12-23); highways are laid here and their crossings marked, and Phase 17 raises them.

## Where it stands

- **The town is one grid.** Streets, driveways, parking, poles, parked cars and the ground's shader all work out their place from "block i, j, lot k". Every house faces north or south. That
  is what makes lookups fast, and it can't describe a curve or a diagonal.
- **Buildings can already stand at any angle.** Hit tests, heavy debris and drawing turn with each building. Only the planning assumes the grid.
- **House damage may depend on it.** With all fronts facing two ways, one storm heading always meets the same walls. Streets in every direction even that out (TOWN-20 checks it).
- **Physics cost follows the storm, not the city:** four times the area costs 0.7 to 0.9 ms more a step, 10 to 13% (SIM-19; its limit is 1 ms since Phase 15). A standing EF4 wedge reaches 10 km² and an EF5 14; moving, they add 0.05 and 0.07 km² a second (the gusts of the storm around it, which reach farther, not counted). Building that ahead of it takes under 2% of a
  thread at today's speed (0.23 s a km²), so the size of the city needn't matter to the physics at all.
- **Everything is drawn, always.** Every layer of the town is one mesh that is never left out, in view or not. Phase 14 looked at that and left it: in the Chaser view the whole small town is in front of the camera. In a city that goes on all
  round, 78% is out of view.
- **Drawing can stop at 12 km,** where a house is one pixel wide. *(Corrected in slice A: haze hides what lies past that only with the storm off; with it on, haze runs from 6 to 150 km. From there on the ground takes the city's color instead.)* In a metro about 50,000 homes lie in view up to there, 2,700 of them near enough to be drawn in full; the mixed town draws its 3,510 in full today.
- **What it costs to lay out, hold in memory and draw that was never measured.** The city's size doesn't enter; how far out things are drawn does.
- **There is no room per step.** The mixed town's sim worker is at 4.09 of its 4 ms (Phase 15's full benchmark; BL-142). A town denser under the core than the mixed town goes over.
- **Weak tornadoes are short.** An EF0's path is 3.8 km. Centered on a town 5 km wide, it would touch down among the houses.

## Map mock-ups (2026-12-28)

Before any slice, at the user's wish: a page with maps from a throwaway version of the growth rules, all five types, with streets, houses and the path to drag. It isn't the sim's code and isn't in the repository. What it showed:

- **The growth rule works.** Five kinds of town come out of one rule. Large metros are 39–52 km end to end (Wichita and Oklahoma City 42–55), the major metro 114–129 × 76 km (Dallas–Fort Worth 120 × 95). Outlines fill 33–62% of the box round
  them, real ones 32–40%, so medium cities in particular should be more uneven.
- **A whole metro's plan takes about 0.3 s,** and the streets and houses of a whole medium city about 0.05 s, as plain places and sizes in one thread. The layout target of 10 ms a km² is well within reach; trees, poles and cars weren't in it.
- **What needed correcting in Spec 24:** small towns were planned twice too wide, half of a city's land isn't homes, and one ring road with dead ends for each half mile looked unnatural.
- **Highways need rules of their own** (the user's three points): they were too straight, every street they crossed joined them, and loops stopped in odd places. The second version lays them as Spec 24 now says, before any street. In 59 medium cities, 59 large and 8 major metros
  no street or house lay on a freeway's land, no highway stopped in between or crossed itself, and no freeway or bypass curve was tighter than 1,080 m. The longest straight in town was still 16 km, on a loop; TOWN-32 asks for 10.
- **Highways also have to work as a network** (three more points of the user's): a freeway ended on another without ramps, which the first check missed because it only asked whether the ends touched; country exits couldn't be seen from far off; and two freeways ran side by side across a
  whole major metro. The third version has the junctions, exits and spacing Spec 24 now says. In 60 large and 12 major metros every two freeways that meet are joined by ramps, junctions are 2.3 km or more apart, and country exits 3.3 km or more. Still open: in two of the 12 major metros a pair
  of highways ran side by side for 21–26 km (TOWN-33 asks for 18 at most), and the longest straight was 17.7 km.
- **Land has to be set aside before streets are laid** (the user saw shops on top of streets and houses). Shops were placed last, on blocks already full of streets: more than half of them stood on one. The fourth version gives them their strips first. Measured by true outlines, with a sample of tiles in the
  larger types: in 52 towns of four types (about a million houses) no building stood on a road or on another. The check that found it, every outline against every road and every other outline, is the one TOWN-02 needs from slice A on. Still open: the page draws about 30% more houses than the
  number of homes it gives for a medium city, so lot sizes and densities have to be fitted together (TOWN-06).
- **A check for overlaps isn't enough: empty land needs one too** (the user saw downtown blocks without a building). A third of the downtown blocks of small towns were empty: their buildings were placed for blocks of another size and then dropped for standing on streets. Now each block is filled by
  its own size; in 91 towns of all five types (a sample of tiles in the larger ones) no zoned block was empty, apart from pieces that freeways left too small. The first color key was hard to read too: its closest pair differed by 3 in OKLab (×100), the new one's by 13.
- **Downtown is a kind of land of its own** (the user: it has to be very clear where it is, and has to have high-rises). It had the color of any row of shops, and no building had a height. Now each city's skyline is part of the plan, sized by real ones. In 229 cities each downtown was one piece, all 6,042 planned
  high-rises were built and none stood outside.
- **A highway that ends at a street looks wrong at once** (the user, on a large metro). My check for loose ends had missed them: it read some coordinates wrongly and let state highways end on any mile road. Counted properly, 38 of 134 ends in large metros and 103 of 118 in medium cities touched no other highway; now none does,
  and each end at a freeway has its exit. A check has to be shown to fail on a known bad case before its zero counts.
- **Counting ramps isn't testing them** (the user: junctions that don't connect). The check asked only whether each junction had eight ramps. In 39 large metros 830 of 3,408 ramp ends lay on no freeway and 1,304 pairs of ramps crossed. Redrawn, none of 9,056 ends in 86 metros is loose and no two ramps cross; 12 still join at an
  angle, and at a few sharp junctions the loops are as tight as 25 m, against 56 m elsewhere. Main roads ran through the ramps of 56 of 86 junctions; after that they stopped on either side, and now those clear of the loops go straight on (below).
- **Streets have to be followed, not only laid** (the user: apartment streets that touch no road, gaps beside a freeway). In 49 towns 5,409 of 75,233 streets stopped short and 1,972 led to no main road. Apartments and mobile home parks had rows of streets that only touched each other; the street beside a freeway was built tile by
  tile and stopped up to 25 m before each edge. Layouts of their own, exact edges and a last step that joins up what is loose were to end that. *(This said that 6 of 204,493 streets still stopped short. The check missed streets that another copy lay on top of; looked at again, about 170 of 72,600 did. In the version after, below, 1 of some 108,000, and now none.)* TOWN-38 asks for zero. Finding loose ends made a tile's streets several times as slow to lay out, still well under a
  millisecond in the mock-up; to be watched in slice A.
- **Connected isn't enough either: the way out has to be the right one** (the user: a mobile home park with its only entrance through a neighborhood). In 59 small towns 29 of 85 parks touched no main road and 42 were joined to a neighborhood's streets. Now every one of 396 parks in 79 towns comes out on a main road; one is still
  joined to a neighborhood's street as well, and so are one of 819 apartment courts and three of 625 industrial pieces.
- **On the map a drag must only drag** (the user). Slight pinches in a two-finger slide, a second quick drag and a lost release each zoomed it. Now two fingers slide the map, and only the buttons, the plus and minus keys or a clear pinch zoom.
- **Freeways cross on the ground until Phase 17** (the user's decision), but are laid out as they will be with bridges: one bridge for each junction, nothing to move later. The map shows the bridge already.
- **Correct isn't yet natural** (the user, on a junction in a large metro). Everything connected, and it still looked wrong: main roads that stopped on both sides of a junction, dead ends in a row, streets side by side, cross streets a few meters out of line, grass cut into slivers. My first answer, streets led round every ramp, was worse; leaving dead ends out was
  better. The rules were settled on one drawn sketch before any town was changed, which saved a round. Now, in towns of all five types: 1 of some 108,000 streets stops short and none is cut off; no two turning circles are within 45 m (before, 298 pairs in 1,204 tiles of large metros); 234 main roads in 33 metros go straight on at a junction, none through a loop;
  of the streets that meet a main road in medium cities 0.2% have one opposite less than 60 m off, before 6%; homes are 3 m apart or more.
- **Ask whether one can make the turn, not whether a ramp is there** (the user: no way from 294 north to 191 west). Where a freeway ended at another, its branches joined only the near side, in every metro, and the check that counted branches passed. The new one drives every turn on the right-hand side: 1,996 turns at 274 junctions in 33 metros, none missing. All 98 places where a left turn
  passes over a freeway and all 215 where a main road passes a ramp have a bridge.
- **Small leftovers show up close** (the user, on a cross street beside a freeway that cut off an empty triangle). A block with less than 16 m from its middle to the streets round it held a home in only 3 of 60 cases, so a street that makes one isn't built: in a quarter of three large metros 57 were empty before, 2 after. Taking streets away can cut others off
  (it did, five pieces in two cities, until each removal was checked): now none of 94,400 streets stops short or is cut off. Newer apartments all come out on a main road (5,200 of 5,200; four didn't); those on old grids stay as they are, by the user's decision.
- **Ramps need cleared land of their own** (the user, on an exit where the streets beside the freeway ran into the ramps). Only the freeway's own strip was kept clear, and the ramps reach beyond it: at 329 of 1,269 exits a street lay on a ramp, and at 162 a second main road came within 34 m of one.
  My checks had tested ramps against main roads' bridges, never against streets. Now, at 1,095 exits in ten metros, no street comes within 34 m of a ramp, and at one a second main road still crosses two of them (a freeway that ends where a highway begins, large metro 8). It costs one exit in seven (2,066 before, 1,781 now), and the longest stretch without one
  grew from 10 to 13 km, in the country.
- **Parking belongs to its building, not to the land left over.** The user looked at every map with parking and found three faults the counts had passed: a school's lot 120 m from the school, filled from the road end of its drive; old shops alone on empty land without a lot; then, once each block had one, one or two small shops beside
  room for 80 cars. What fixed them is the order: building, then its floor, then the lot, then where its doors are. So the check has to ask how far the nearest space is and how many a building needs, not only whether stalls are whole.
  Now, in 105 towns with about 995,000 spaces, every stall is on an aisle, every way in reaches its street, no lot lies on a building, street or freeway land, every shop but one of 7,494 has a lot within 70 m and every school within 41 m. Counted against need: shops 109%, large stores 103%, offices 106%, newer apartments 116%, industry 98%, schools 101%.
- **A driveway can stop short of its street** when a block was laid out for a main road and got an ordinary street: 5 m short along whole rows of blocks. It passed as long as the lot had a second way in, so every way in is tested by itself. It costs about half a millisecond a tile to lay out, and nothing one can see to draw.
- **Still open in the mock-up,** for slice B: 4% of factory sheds have no room for cars in front, on short streets by a turning circle or a freeway; 26 of 14,953 apartment buildings stand 60 to 90 m or more from their cars; downtown lots cover 11–16% of its land, against the spec's 15–25%; that one exit; old grids have no dead ends at all and the suburbs of the 1970s to 1990s 40%, against 13–15% and 25–28% in Boeing's figures; in cities it draws 1.3 to 2 times as many homes as it states; the longest straight in a major metro is 14 km; one pair of freeways there runs side by side for 21 km; 2% of shop strips have no shop.
- **Names have to be dealt out, not drawn** (the user: a metro with two Thorn Cities). 14 of 399 large and 32 of 59 major metros had two towns of one name. Now each name is given once; none of 199 large and 59 major metros has a repeat, among towns, main roads or highways.

## Rules for the phase

- **The two hand-made towns stay as they are,** to the last bit: they carry the calibration, the benchmark and 15 phases of tests.
- **Targets come from published figures** (Spec 24, Published data), set before anything is fitted to them.
- **Twenty towns, not one.** A generator is judged on what it makes most of the time and on its worst: layout rules are tested on 20 towns of each type, and the user sees a sheet of them.
- **Look first** (CLAUDE.md, Building a slice): each slice opens with one small piece for the user before the map is filled.

## Slices

### A — A city to the horizon, and one winding street

Two unknowns can sink the plan, so they come first.

1. **The picture.** Today's houses and trees repeated in tiles out to the haze, for a look only: tiles out of view left out, far ones as simple shapes in one piece. Frames on time in the frame test's three views and from 100 m above a
   metro, memory, graphics memory, a quick turn, a jump to another view.
2. **The physics.** The test town of four mixed towns side by side, which exists, put in the app: load time and memory. It is nine tenths of what an EF4 wedge reaches in its whole life (30 km²).
3. **Roads that aren't a grid.** The new road description, its lookup and its drawing, on one piece: a bent street with a cul-de-sac, some 20 houses with driveways and walks, trees, poles and cars.
4. **The rest of the sources** (Spec 24 and 25, Still to find).
- *Shown to the user:* the view over a city that goes on to the horizon, the street, and the figures. *If the picture costs too much, the user chooses here:* simpler shapes sooner, or a haze that ends nearer (at 8 km there is
  less than half as much city in view). The city's size stays either way.
- *Done when:* the targets below have the user's OK, and the street stands in the app.

### B — Roads and neighborhoods

- The plan of a whole town (section lines, highways with their loops, cleared land and interchanges, centers, growth of the outline), and its tiles: local streets by age, lots, houses at any angle, driveways, poles, trees and cars along any street. The last streets are laid by the rules the user approved on the sketch (Spec 24, step 6). Tiles that meet at their edges, in any order.
- The mixed town moves onto the new road description only if its three fingerprints stay the same; otherwise its own stays beside the new one.
- *Shown first:* one square mile of each age side by side. *Then:* 20 outlines of each type as a contact sheet, all drawn to one scale.

### C — Drawn where one looks, built where the storm goes

- Drawing by tile: in view or not, near or far, laid out nearest first as the camera moves. *(Its first half is done: since slice A the simulated town is drawn only where it is in view, at the user's wish. Left: tiles that come and go.)* Physics by tile: built ahead of the storm on a thread that has time, and handed to every thread that keeps a copy of the town.
- **Long paths:** the simulated map moves with the storm, and tiles left behind are reduced to their result. A check of positions 25 km from the origin comes first, since it decides how the map moves.
- *Test first:* the wake-up tests (TOWN-21 to 23, 28 and 29) and the same run with everything built beforehand, on a small town where both are quick.
- *Shown:* a flight over a city of plain neighborhoods, and an EF4 through it, once on its usual path and once on a long one.
- *Why now:* every building type and town after it is made for tiles from the start.

### D — Small town and countryside

- The whole small town: main street on the highway, church, school, a few shops, mobile homes at the edge, farms round it. The rural map: country roads, farmsteads, the hamlet. Barns and bins stand as plain shapes until E.
- **Parking, first piece:** one shop with its field, one apartment court and one shed with a truck court, at an angle, shown before any town is filled. Then the small town's: at the curb and behind its main street, at the school and the church.
- Names, the town picker with New town and the number, the tornado's start outside the outline, street names in the storm report.

### D2 — Where town meets country

*Added on 2026-12-30 at the user's wish.* Between D and E, so that the later letters keep their meaning. After D, because the edge needs its farmsteads, country roads and sites; before E to G, so that farm buildings and cities come into a finished countryside.

*What is wrong now* (small town 1, looked at in the app and in the code):
- **One lawn for everything.** The ground of a generated town knows two kinds of land: a cell of the plan of any use (201 m a side in small and rural towns, 402 m in the larger types) is mowed lawn, the rest is farmland (`cells.lawn` in `src/sim/towns/whole.ts`). The plan already knows open land, parks and large lots; the ground doesn't use it.
- **The color.** The town's grass is 2.7 times as green as the mean of the eight field colors and 1.6 times as colorful (OKLab), and the same everywhere.
- **The line.** Lawn becomes field within 5 m, along the straight sides of those cells.
- **Bare fields.** No shelterbelt, grove or tree row round a generated town yet (part of D, Spec 24, Beyond the outline), and the same 8 × 8 fields come back every mile.

*What it does:*
1. **Kinds of ground by parcel, not by cell:** mowed grass round homes and on kept lots; rough grass on empty land, along roads and in what is left over; pasture, hay, crops and bare soil beyond. Each kind is one thing for the picture, the roughness (Spec 17) and the ground's marks (Spec 19), never paint alone.
2. **An edge with depth:** homes thin out to large lots, those to small pastures, and those to whole fields. Land runs up to roads, property lines and rows of trees, so that no straight side of a cell shows where nothing lies along it. Some of a town's sides stay sharp, as real ones do: a new subdivision against a field.
3. **Colors of the storm season:** town grass calmer, fields livelier, by what grows in the Plains in April to June. Fields differ in size and shape within their section, and no patchwork repeats.
4. **Trees:** shelterbelts, groves and rows along field edges and roads, and along the low land that the plan keeps open for creeks. The creek itself isn't drawn (Left out: rivers and lakes).

- *Shown first:* one stretch of a small town's edge, about a mile, from the road and from the air, beside today's. *Then:* all five types, from the same two views. The user judges the look before any figure is fitted.
- *Limits:* the physics of the two hand-made towns stays as it is, to the last bit; they get the new ground's look (the user, 2026-12-30, after small town 1 was shown). A tile still depends on the plan and its own number only (TOWN-21). Homes, streets and sites stay where they are; where the thinning edge can't be had without moving homes, that is a question for the user, with a picture.
- *Physics:* roughness moves a little at the edge and on open land in town, so storms over generated towns change slightly. Measured once with `npm run compare` on a small town, and noted.
- *Cost:* the ground's kinds should be near free in the picture *(estimate)*: one more lookup where there is one already. Trees are objects: counted a km², timed over open country and at a town's edge, and held to the targets below. If they cost too much, fewer near the storm's usual path is no way out; thinner rows everywhere are.
- *Sources to find:* what grows when (USDA crop progress and cropland data for Kansas, Oklahoma and Iowa), field sizes, the share of pasture and of fields with a tree row, roughness of rough grass and of young crops, how homes thin out at the edge of towns.
- *Done when:* the user finds the edge natural in every type, and its criteria pass: what is drawn is what the sim uses at any point; no cover changes along a cell's side without a road, a property line or trees there; neighbors at the edge differ in color by no more than a limit set from photographs; trees stand off roads, yards and lots.

### E — Farm buildings

- Barns, then bins, then silos (Spec 25). One farmstead in the structure lab first. Then layout, calibration and cost, in that order.

### F — Medium city, the new opening view

- Downtown, shops along arterials, industry, apartments, mall, hospital and schools placed by rule, with the mixed town's layouts turned to their streets, **each with its parking** (Spec 24, TOWN-43 to 45). The pass that is timed for cost runs along a road lined with shops, where most cars stand. The whole city, 10–14 km across.
- **The town's map,** with the path to drag and to pull longer. It comes here because this is the first town larger than a path is long. *Shown first:* the map by itself, beside the picture of the city it stands for.
- The app opens on it. *The user chooses which one:* a sheet of ten, and its number becomes the default.

### G — Large and major metro

- Several centers, suburbs in rings of age, a downtown of towers, freeways and their recorded crossings, and district names on the map.
- Cost: the EF4 through the densest downtown, before the rest is filled in. At the end, 20 km across the major metro (TOWN-30), once.

### H — Profile and close

- Rechecks on whole storms, the full benchmark, the demo checklist, README, simplifications.
- **The storm over the densest stretch back to real time** (the user, 2026-12-29; BL-153): over the densest homes each physics thread is over its 4 ms a step, accepted for slice C on the condition that it is addressed here. Timed again first, with
  downtown, shops and full lots standing. What can't be won back in this slice goes to the user with its figure.

## Targets (agreed with the user, 2026-12-28)

The user accepted the figures for frames, loading, memory and graphics memory and the 4 ms a step as they were proposed. The limit of 5% for a metro against a smaller town is a technical one, set by Claude; the benchmark scenes' 10% is CLAUDE.md's rule 9.

| | Today, mixed town | Largest town, target | Measured in slice A | Measured in slice C, homes and streets only |
|---|---|---|---|---|
| Each physics thread, EF4 wedge over the densest stretch | 4.09 ms of 4 (sim worker), 3.98 (heavy engine) | 4 ms; tests allow 4.4 for spread, as BLDG-15 does | nothing that adds to it was built; first timed in slice D | **missed** over the densest homes of a large city: 5.3 to 6.0 ms (heavy engine), 6.2 to 6.6 (sim worker). Accepted for now by the user (2026-12-29), for slice H (BL-153). Slice D, small towns and farm country, whole: met, at most 3.91 (sim worker) and 4.18 (heavy engine), within the tests' 4.4, but across main street of small town 10, where the heavy engine takes 4.43: accepted by the user (2026-12-30; TOWN-18) |
| The same storm over the same neighborhood, in a metro against a town that ends where its reach does | | at most 5% more a step | needs slice C | met in slice D: +0.4%, the same storm to the last bit (TOWN-24) |
| Frames on time on the M5, High, 1920 × 1080 | 100% in the three views | at least 95% | with a city as dense as a major metro all round, drawn only: 99.2% (chaser) to 100%. With four real mixed towns: 98.3% (quick turns and jumps) to 100%, after the fix in the slice notes | met: 98 to 100% from five cameras in a major metro, 99 to 100 in a large city. As a storm on a long path passes the camera, 0 to 2% late in a close look, 6 to 15% in a run that also measured memory |
| Load to the first picture on the M5 | 1.9 s | at most 5 s | 2.5 s with that city, 4.6 to 6.0 s with four mixed towns built, before their boxes were joined faster | met: 4.5 s in a major metro, 3.9 in a large city |
| Page memory after loading | 1.4 GB, 35 s into an EF4 | at most 2.5 GB | 2.1 GB with that city, 3.5 GB with four mixed towns built. A metro: about 2.5 to 2.9 GB *(estimate)* | met: 1.0 GB in a major metro, 0.8 in a large city |
| Page memory after the longest path through it: 20 km, by the user's decision of 2026-12-29 (first 50) | 3.0 GB after five ordinary storms in a row | at most 3.0 GB | needs slice C | expected to be met: 2.35 GB after 15.6 km through a major metro, about 2.6 to 2.7 after 20 *(estimate)*. After 50 km it would have been 4 to 5 *(estimate)* |
| Graphics memory | 249 MB | at most 500 MB | 257 MB and some 80 MB of buffers with that city | met: 317 MB in a major metro, 405 at most along 16 km |
| The three benchmark scenes | | within 10% of the phase's start, same fingerprints | the same run to the last bit in the two town scenes; heavy engine 0.8% faster, within the noise | met: the mixed town the same run to the last bit, +0% a step |

**Benchmark scenes:** none is added; that needs the user's OK. The generated towns' passes are timed by a validation test, as the four-town size target is. Phones get a type they can carry as their opening town; slice A's figures say which.

## What it can meet

| Where | What must hold |
|---|---|
| Tiles not built yet: the wind, the storm's strongest gusts, a piece coming down kilometres away, a falling tree at a tile's edge, a rolled building, a rolling car or bin, the inspector's click, the storm report, a change of direction, 4× | **wake-up tests:** built before anything reaches it (TOWN-23), the same run as with everything built (TOWN-22) |
| Tiles not drawn: a quick turn, a jump to another view, follow mode, the inspector's highlight, debris thrown out of a tile that isn't in view | no hole in the picture, nothing popping up nearby (TOWN-25) |
| Tiles left behind: the storm turned back, a late piece from the air, a tree or wall still leaning, the inspector, the picture from far off, the report | reduced only when all is still; built again as it was left (TOWN-29) |
| The edge of the moving map: pieces aloft, ground tracks, the roughness and storm-wind fields | nothing jumps when it moves; what leaves is counted as carried off (TOWN-28) |
| Two tiles side by side | streets, curbs, wires, fences and tree spacing across the edge, whichever is made first (TOWN-21) |
| The path moved on the town's map: while a storm runs, into the fields, to the far side of a metro, then Direction or the preset changed | the storm starts over there, the town is as it was, tiles and picture follow, nothing stays from the old place (TOWN-27) |
| Far from the origin | no shaking or gaps in the picture 90 km out; pieces at rest stay at rest 25 km out |
| Houses, typed buildings, debris at every angle | hits, resting, sliding and pass-through as at 0° and 180°: one direct test at 0°, 30°, 45°, 90° and 137° for each kind of pair |
| The ground's surfaces (`paving.ts`, `streets.ts`, `ground.ts`) | drawn and simulated surface agree at curves, joints, corners at odd angles, cul-de-sacs and where a highway crosses |
| Ground tracks (Spec 19) | no crop lodged on a road, no soil scoured from one; rows line up with the fields |
| Roughness (Spec 17) | the paved share of slanted roads; the uneven outline; a city's roughness from tiles that are laid out but not built |
| Trees (Spec 15) | shelterbelts and groves stay outside an uneven outline, off roads and yards; the edge of town isn't a square any more |
| New kinds of ground *(D2)*: roads and their shoulders, yards, lots, tile edges, the moving map's roughness window, the far picture's mean color, ground marks, the inspector, hand-made towns | one answer for picture, roughness and marks at any point; no seam between tiles or between near and far; marks right for each kind; the hand-made towns' ground untouched |
| Poles and wires (Spec 23) | lines that bend: a pole at a bend carries a sideways pull even in calm air, which the model doesn't have yet |
| Parked vehicles and their lots | stalls, curbs and driveways at any angle; none on a highway. A lot against its building, a neighbor's lot, a tree, a pole and a tile's edge; debris that lands on a full lot; trucks at their docks |
| Buildings that wait for their wind, the frame's change log, the heavy engine's and the page's copies of the town | lists that grow during a run; numbers already given stay |
| Barns without a slab, bins that roll | debris landing in and under them, a loose bin against houses, trees, cars, poles and other bins |
| The storm's track (Spec 11), its start (INST-24) | outside the outline for every preset, heading and type; the storm's rear downdraft reaches houses the tornado doesn't |
| The storm report (Spec 16) | a village and a metro; farm buildings as survey points far apart (an uncorroborated rating); reports saved before this phase still open |
| Seeds, share and save | a report and a CSV name the town's type and number |
| Structure lab, wind tunnel, radar | unchanged: the lab keeps its own surroundings; the radar's debris signature over a bigger town |
| Phones (Spec 21) | memory; a town picker reachable by touch, and a path that can be dragged with a finger without moving the page |

## Changes wanted in existing specs

Phase 15 is closed, so they can be made, each with the slice that needs it.

| Spec | Change |
|---|---|
| 00 Overview | specs 24 and 25 in the list |
| 01 Wind field | time at full strength as long as 20 km take, up to 40 minutes for an EF0 (today 15 minutes); what the storm does over its life, stretched with it |
| 04 Debris | a piece that comes down far away has its tile built first; the map's edges move with the storm, and behind it wait for what is in the air |
| 05 City | its rules for stalls and lots, written for one grid, move to any angle; its Phase 16 notes point to Spec 24: the mixed town stays a choice and isn't replaced; the sim still defaults to houses-only |
| 06 Rendering | what is out of view isn't drawn, by tile; far tiles in one piece; the ground out to the haze, following the camera; roads as lines and arcs in its shader (REND-35); barns, bins, silos; highway lines; the ground's kinds and their colors, and no hard line round a town *(D2)* |
| 07 Instruments | the Town control, New town, name and number; the town's map with the path; INST-24 for generated towns; the tally in a city that isn't built whole |
| 08 Sim loop | the town's own number beside the seed; tiles that join a running sim, on every thread; the size target measured on the largest generated town (SIM-19) |
| 11 Storm structure | where the path lies on a town with an outline |
| 15 Trees | country trees round any outline, rows along field edges, roads and low land *(D2)*; street trees along any road |
| 16 Storm report | the wait for the last debris (REP-28) and the record on a 20 km path; town and street names; "no real places" reworded; farm indicators |
| 17 Terrain | cover by parcel instead of rectangles, with rough grass, pasture and kinds of field beside farmland and lawn *(D2)*; slanted roads' paved share (TERR-29); filled tile by tile; its note on road networks |
| 18 Benchmark | the timed test of the generated towns; budgets unchanged |
| 19 Ground tracks | what a tornado does to each new kind of ground *(D2)*; a track up to 20 km long on a map that moves; country roads and fields lined up with section lines |
| 21 Mobile | the opening town on a phone |
| 22 Building types | farm buildings share its framework; parking and layouts at any angle; the size limits per type; heights without a gap: mid-rises have 5–14 stories and towers 24–38 today, and downtowns need everything from 12 to 72 |
| 23 Poles and vehicles | shares of taken stalls for offices; trailers in truck courts; lines along any street, the pull at a bend; the farmstead's vehicles |

## Tests it will need

| File | What |
|---|---|
| `tests/unit/town-plan.test.ts`, `town-streets.test.ts` *(slice B)* | TOWN-01 to 08, 13, 31 to 33, 35, 38 to 42: the plan, and the tiles, of 20 towns of each type. To stay short, nothing is built. TOWN-12, 14, 34, 37, 39 and 43 to 45 join them with their slices |
| `tests/unit/any-street.test.ts` *(slice B)* | each pair in "What it can meet" at 0°, 30°, 45°, 90° and 137°, lines of poles along any street, and a storm over two tiles side by side |
| `tests/unit/roads.test.ts` | TOWN-09 and 10: lookup against the exact distance; paved area; bends, joints, corners at odd angles |
| `tests/unit/town-tiles.test.ts` | *(slice B)* one tile of each age by itself, TOWN-46 to 48. *(Slice C)* TOWN-21 to 23 and 25 to 29: tiles in any order, edges that meet, built as it comes against built beforehand, nothing reached unbuilt, what is in view, the path moved and pulled on the map, a map that moves, tiles left behind |
| `tests/unit/town-edge.test.ts` *(slice D2)* | the criteria above; their numbers follow TOWN's last one when the slice is written, since D still adds some |
| `tests/unit/farm-buildings.test.ts` | FARM-01 to 07 |
| existing unit files | TOWN-11 (terrain), 15 (benchmark fingerprints), 16 (instruments); one test for each pair in "What it can meet" |
| `tests/validation/generated-towns.test.ts` | TOWN-17, 20 and 30: an EF4 over a town of each type, with the alarm for impossible values and the pass-through check |
| `tests/validation/farm-buildings.test.ts` | FARM-08 to 10 |
| `tests/validation/generated-towns.timing.test.ts` | TOWN-18, 19 and 24 |
| a script | the contact sheet: outlines, streets and housing shares of 20 towns, as one picture for the user |

## Risks

1. **A city to the horizon may be too heavy to draw or to lay out.** *Settled in slice A: the copied city is drawn with 99.2 to 100% of frames on time, four simulated towns with 98.3 to 100%.* If later towns go under the target, two ways out keep the city's size: simpler shapes sooner, and shapes that end nearer. Laying it out is still open (10 ms a km²).
2. **Winding suburbs are the largest single piece** (the user chose them knowing that). If lots along curves come out badly, bent parallel streets and cul-de-sacs off a grid give most of the look; that would be put to the user.
3. **Tiles touch every part of the app** (sim, engines, page, picture, report), and what is built late or left undrawn is where bugs hide. Hence a slice of its own before the towns, with its wake-up tests written first.
4. **A run of 20 to 40 minutes is a new kind of run.** *(An hour, before the longest path became 20 km.)* The presets last 5 to 8 minutes and the app's control ends at 15 of full strength; since Phase 15 the app then waits up to 20 more for the last debris. Whatever grows slowly shows only then: memory, the report, debris that never settles. TOWN-30 is run once, at the end; before that, a 15 km path is the test.
5. **A dense downtown may go over the physics budget,** and there is nothing to spare. A large metro has 18–42 high-rises on about 1 km², where the mixed town has two; a major one's first downtown about 120. Then towers stand farther apart, or it goes to the user with its figure.
6. **It is a bigger phase than first planned.** After slice F the app has whole cities up to 14 km and everything but the metros, so it could be closed there and the metros made a phase of their own, if the user prefers.
7. **Shops with full lots put thousands of cars side by side** in the wind's way: as many a km² as the mixed town on average, but far more along a main road. Slice F times it.
8. **Generated towns can look generated.** The contact sheet and the user's eye after every slice are the check; the figures alone aren't.
9. **Memory** *(new, slice A)*. A built km² takes some 0.1 GB, because every thread keeps a copy of the town; a metro may come to 2.5 to 2.9 GB *(estimate)* where 2.5 is the target. Slice C can bring it down: the heavy engine and the detail zone need only what stands near the storm.
10. **A blended edge can blur the town** *(new, D2)*. From afar one should still see where the town ends. The stretch shown first is judged from the air as well as from the road.

## Left out

- Overpasses and ramps above ground (Phase 17). Gas stations, fast food, motels, parking garages (so downtown's cars stand on lots), water towers, substations, center pivots, a grain elevator (Phase 18's list; the last is a new suggestion for it).
- Moving traffic, rivers, lakes, railways, hills, sidewalks, real places, and the sliders the user didn't want.
- Rowhouses and two-to-four-flat buildings, so the major metro is modelled on Dallas and not on Chicago.
- Deferred backlog items stay parked.

## Exit criteria (proposed)

1. TOWN-01 to 45 and FARM-01 to 10 pass.
2. The mixed and the houses-only town are unchanged: same fingerprints, and no scene more than 10% slower.
3. The targets above are met in the largest town, or the user has accepted the figure.
4. The user has seen the contact sheet of each type, has picked the opening town, and signs off.

## What Phase 15 and the fixes after it changed here (2026-12-28)

- **The presets kept their widths, speeds and times,** so the storm's reach and the path lengths stand. House and mobile home strengths were refitted to the balanced wind; generated towns use them as they are.
- **No room per step is confirmed:** the sim's worker at 4.09 and 3.96 of its 4 ms in the mixed town, accepted by the user (BL-142).
- **In the app a run goes on until its debris is down** (Spec 16 v1.21, REP-28), up to about 10 minutes after a violent tornado. An EF4 wedge goes 9 km in that time, farther than the map's half width, so the map keeps the tiles behind the storm while anything is in the air over them.
- **29 to 33 heavy pieces of a storm never lie quite still.** A tile can't wait for that; REP-28 judges by distance moved, and so do tiles left behind.
- **Three known ways through a building are parked** (BL-145 to 147: slow presses through roofs and walls, the checker missing slow crossings, a glass shard through a parapet). TOWN-17 will meet them; what it finds is held against these before it counts as new.

## Before slice A

1. The user's word to start.
2. Make the changes slice A needs in the existing specs, and approve slice A's part of Spec 24.

## Slice notes

### A — A city to the horizon, and one winding street (2026-12-28)

**In the app:** "Winding street (preview)" and "Four mixed towns (preview)" in the Town list, and "City all round (look only)" under Display, for the mixed town. All three go again when slices B and C bring the real thing.

**The street.** Roads are lines and arcs with short lists by 32 m cell; the sim and the ground's shader read the same lists. Compared pixel by pixel in the app, the drawn surface and the simulated one differed at none of some 178,500 points, looked at down to 8 cm. The hand-made towns keep their own lookup.

**The picture.** Haze doesn't end it, as the plan had assumed: with the storm on it runs from 6 to 150 km. So shapes are drawn to 12 km, where a house is a pixel wide, and beyond that the ground has the city's color.
The first version missed the target by far (first line below). What helped, with the same picture (Spec 06, decision 31): far shapes in one buffer a town with their depth worked out at the corners; near tiles drawn by cells; hidden insides left out and flush boxes joined.

| On time, High, 1920 × 1080, Apple M5 | Start | Chaser | Street | 100 m above | Quick turns and jumps |
|---|---|---|---|---|---|
| Today, without the city | 100% | 100% | 100% | – | – |
| First version | 100% | 55% | 88% | 71% | 88% |
| Far shapes in one piece | 100% | 90% | 99% | 88% | 94% |
| Near tiles by cells, joined boxes | 100% | 95.7% | 99.7% | 99.3% | 99.3% |
| **As it is now** (the simulated town by cells too, see *Four towns in the app*) | 100% | 99.2% | 99.9% | 99.9% | 99.6% |

One run each, with an EF4 going over the town. The chaser's view has little to spare. What follows is from the run in the line before the last. The worst picture took 33 ms, on a jump to another place kilometres away; 1 of 335 pictures during quick turns was late, 5 of 155 after jumps. From the chaser's view the late ones wait for the graphics card (48 of 53 had the main thread done within 14 ms); of the 10 late ones in the moves, the main thread took too long for 4.
Variants taken in turns in one run put the city at 1.2 ms a picture from the chaser's view and 1.6 ms from 100 m up.

**Load and memory**, whole page with all its threads, read from its process at the end of 35 s of an EF4:

| | First picture | Page memory | Most it ever took | Graphics memory |
|---|---|---|---|---|
| Mixed town | 1.9 s | 1.4 GB | 2.1 GB | 249 MB |
| With the city all round | 2.5 s | 2.1 GB | 2.5 GB | 257 MB of pictures, and some 80 MB of buffers |
| Four mixed towns (26 km², 14,040 houses) | 4.6 s | 3.5 GB | 4.4 GB | 249 MB |

- The full frame tests with the city read 4.8 and 6.0 s to the first picture. In the second the page was loading behind another tab for its first seconds; why the first took longer isn't known. Three other runs took 2.3 to 2.5 s.
- **What is built costs memory: some 0.1 GB a km²,** since every thread keeps its own copy of the town. Four towns built at once are over the target of 2.5 GB. A metro won't build 26 km² at once but the 10 to 14 round the storm (Spec 24, Cost); with the city round it that comes to about 2.5 to 2.9 GB *(estimate from the figures above)*.
  So slice C has to watch memory as closely as time.

**What it taught for slice C**
- Readings one after another mislead: the graphics card changes its speed with the load, and the same scene read 18.0 and then 13.4 ms. Variants have to take turns in one run; what counts is the frame test.
- Cells have to know how far their buildings reach out of them, or a long building's end vanishes at the picture's edge. There is a test for it.
- Period: 2,600 m isn't a whole number of 110 m blocks, so repeating the town by its size left an empty strip. Tiles that meet need whole blocks.

**Four towns in the app:** load and memory above. Only the first town has its streets laid.
*Corrected on the user's remark that they are choppy:* the frame test had looked at them from the opening view only, where 100% of frames are on time. Measured again in the app with an EF4 over them, by hand-made mouse, wheel and key input as well:

| Frames late | Four towns | Mixed town |
|---|---|---|
| Normal speed, standing still | 23% | 5% |
| Normal speed, flying | 22 to 24% | 1% |
| 4×, standing still | 15 to 58%, with hitches up to 0.17 s | 15%, one hitch of 0.08 s |

The four towns had even dropped to Medium by themselves; the mixed town ran at 1920 × 1080. Each is one run.
- **Cause:** the simulated town is drawn whole, whichever way one looks. Only its copies are cut into tiles and cells. With the sim paused, at 1920 × 1080, a frame takes 16.4 ms with the town and 8.3 ms without it: houses, typed buildings and trees some 2.5 ms each, cars and poles 1.7.
- **While the storm runs** the main thread needs 10.8 ms a frame with four towns where the mixed town needs 4.6 to 4.7; paused, it needs 5.9.
- **Fixed at once, on the user's word** (the first half of slice C's first item, pulled forward): the simulated town is drawn by the same cells as its copies, and typed buildings without damage in few boxes (Spec 06, decisions 32 and 33). The camera now moves before what is drawn is chosen, and trees, poles and vehicles that changed are looked up instead of looked for.

The frame test now has all five cameras for `--town` as well. Four towns, High, 1920 × 1080, Apple M5, an EF4 over them, one run each:

| Frames on time (triangles a picture) | Start | Chaser | Street | 100 m above | Quick turns and jumps |
|---|---|---|---|---|---|
| Before | 100% (12.9 M) | 99.2% (10.2 M) | 99.9% (13.6 M) | 84.1% (12.2 M) | 97.5% (10.9 M) |
| Only what is in view | 100% (2.2 M) | 92.7% (10.2 M) | 99.8% (4.9 M) | 99.8% (7.6 M) | 98.1% (3.2 M) |
| **And whole buildings in few boxes** | 100% (2.3 M) | 98.6% (7.7 M) | 100% (4.7 M) | 99.8% (6.4 M) | 98.3% (2.7 M) |

- The chaser's view looks across nearly all four towns, so drawing only what is in view hardly helps there, and it has little to spare: its frames take just about the 16.7 ms there are, so small things decide whether one is late. Why the second run had more late ones than the first isn't known: taken in turns in the app, cells save 1 to 1.5 ms a picture in that view, and the fewer boxes 1 ms more.
- Taken in turns in the app (the storm over the four towns, standing still at normal speed): 13.4 ms a picture before, 8.6 now. At 4×: 14.6 to 15.1 ms before, 9.5 to 10.1 now, with 1 to 5% of frames late.
- The mixed town with the city all round gained too: 99.2% from the chaser's view (95.7% before), 99.6 to 100% elsewhere.
- Loading took 5.1, 4.6 and 6.0 s in these three runs. In the last, joining the boxes took 0.5 to 0.9 s of it; it takes 0.11 s since (the same boxes), and loading wasn't measured again.
- Bringing the four towns' trees, poles and vehicles up to date for one state takes 0.02 ms instead of 0.68.
- **Found on the way and fixed:** the look-only city's typed buildings had no doors, and quick turns showed its cells one picture late.
- The picture was compared pixel by pixel, storm off: 1 or 2 of 2 million pixels differ in a few views, where two things lie in one plane. Whole buildings differ in the dotted seams and gray strips they no longer have.

**The storm report after a change of town** *(found by the user in the four towns, fixed)*: "Preview report" did nothing there. The report's record went on with the town that was there before, whenever the town was changed or the run begun again before its storm had started. In the
same way a report of the mixed town could lack when each building was damaged; that fault is older than this phase. Now the record begins anew with every run, and a report that can't be built says so (Spec 16 v1.22). The four towns' report opens in 0.4 s, 45 s into an EF4.

**Sources:** [phase-16-sources.md](phase-16-sources.md); what they changed is in Spec 24 v0.19 and Spec 25 v0.2.

**Benchmark:** `bench:heavy` against `fbf49f9`, the slice's start: 3.73 ms a step against 3.77, the same results to the last pose and hit. Only this one, because the hand-made towns gained no objects and no work per step, just one question at each ground lookup, which the heavy engine asks most.
`npm run same` against `fbf49f9`: the mixed town and the houses-only town run the same to the last bit over the 12 s it compares.

After the four towns were made smooth: the frame tests above, since only drawing got other work; `npm run same` against `dc3517d` gives the same run to the last bit in both towns.

**Checks:** `npm run verify:fast` passes.

**Noticed on the way, not part of this slice:**
- The storm's long haze stays after the storm is switched off.
- The real town could be drawn with joined boxes and without hidden insides too, as its copies are, while a building is undamaged. Not measured.

### B — Roads and neighborhoods (2026-12-28)

**In the app:** "Four square miles by age (preview)" in the Town list, in the winding street's place. The plans of whole towns are there but not in the app yet: slice C builds their tiles round the storm, slice D brings the town picker.

**Shown to the user:** the four square miles ("It looks good", with two wishes), then 20 outlines of each type on one sheet ("They look good"). The wishes, both built: every home has a garage with a driveway, and a walk to its front door that joins the driveway or the street.

**The plan** of a whole town: section lines, highways with loops, exits and junctions on land of their own, centers, an outline that grows, land use, main roads. What the mock-up had left open is gone: no freeways side by side for 21 km (18 at most), no straight of 14 km, and as many homes as the town says it has.
Main roads now cross a freeway's land whole or aren't built, which took away most of the mock-up's stubs.

**Its tiles:** old grids are cut to the land that is left, newer neighborhoods are laid to its shape, and what a cut leaves is mended on the graph of streets (Spec 24, A tile on a town's plan). Shops, downtown, flats, industry and mobile homes have their land, with grass on it for now.

| In 20 towns of each type (700 tiles) | |
|---|---|
| Streets that stop short, are cut off from the main roads or lie on a highway's land | 0 |
| Homes, drives, walks, trees, poles or cars on one another or on a road | 0 |
| Tiles with a flaw one could see: two streets that crowd each other, a sharp bend, a piece of land for homes that no road reaches | 0.4% (12 of 2,811, a larger sample); the test allows 2% |
| 400 m pieces for homes without a home | under 1% |
| Homes laid against homes planned | rural 1.10, small town 0.95, medium 0.98, large 0.99, major 0.98 |

**The mixed town keeps its own streets.** Laid as lines and arcs they give the same surface everywhere, but not the same last digits and paved shares, so its three fingerprints would change (Spec 24, decision 15).

| Cost (Apple M5, one thread) | |
|---|---|
| A tile with its homes, trees, poles and cars | 6.3 ms on average (target 6.5); 14.4 before the last day's work on it, with the same result to the last bit |
| A whole town's plan | 14–20 ms for the three small types, 0.16 s large, 0.9 s major |

**Benchmark:** none was needed. The storm's towns gained no object and no work per step: tiles aren't part of any run yet but the preview's. `npm run same` against `b74a6c9`, the slice's start: the mixed town, the houses-only town and the detail-zone scene each run the same to the last bit over the 12 s it compares.

**What it taught**
- *Tests find what pictures hide.* After both shows were approved, the check of lots against cleared land found some that reached 1 to 3 m onto it, and a home whose front yard was a highway's shoulder (a highway that follows a mile road for only part of a tile had no land of its own). Counting again at the very end found a main road laid on such a highway in 3 of 60 rural towns.
- *A box round a gentle curve must be the curve's.* A highway's arc has a radius of kilometers; boxed by its whole circle, one tile's road lookup took a second to build.
- *A storm for a test needs a real one's figures.* A made-up one stronger than any EF4 drove siding past the alarm's 150 m/s, over the hand-made towns as well.

**For slice C**
- Poles along the main roads aren't in a tile: they cross its edges, so they belong with whatever joins tiles into a town. So do the roads themselves: a tile's lookup has the main roads and highways round it, for its own use.
- A car in a garage has to come with its home: the heavy engine asks for the home at once. A cut of the town that leaves the home out stops it.
- A major metro's plan takes 0.9 s, a third of it for growing the outline: worth moving off the page's own thread.

**Checks:** `npm run verify:fast` passes: 1,190 tests in 49 files, in 2.8 minutes with the app open beside it. The town tests' five files are about a tenth of its computing time; the longest, any-street and town-plan, take 21 to 26 s alone.

#### B, continued — Varied neighborhoods (2026-12-29)

The user, on the four square miles: "I actually do want more variation"; in the planning mock-ups "every little neighborhood … within each square was unique". All eight quarters of the 1950s–60s and of the time since 2000 had the same rounded ring round their edge.
A quarter from the 1950s on is now one to four neighborhoods, each with one of six layouts of its age (the 1970s to 90s keep their winding ways, by neighborhood), its own direction, sides and bends (Spec 24, Slice B, TOWN-47).

**Shown to the user:** 16 quarters of each of the two ages side by side, as they fall, and the four square miles again. The user found single rows of homes with a street in front and another behind, in both ages. With that mended ("They look right"), they were approved.

| | Before | Now |
|---|---|---|
| Quarters with a street along all four sides, 1950s–60s and since 2000 | 100% and 98% | 0% and 1% |
| Homes alone between two streets less than 72 m apart, 1950s–60s, 1970s–90s, since 2000 *(before: the version the user saw, first age only)* | 1.6% | 0.1%, 0.7%, 0.1% |
| Tiles with a flaw one could see, of 2,811 | 12 | 11 |
| Homes a square mile in the preview, 1950s–60s, 1970s–90s, since 2000 | 2,333, 1,838, 2,005 | 2,214, 1,832, 1,894 |
| Homes laid against homes planned, rural, small, medium, large, major | 1.10, 0.95, 0.98, 0.99, 0.98 | 1.14, 0.95, 0.95, 0.95, 0.95 |
| A tile, taken by turns on one machine | 5.9–6.0 ms | 5.8–6.2 ms (target 6.5) |

Rural towns come close to TOWN-06's limit of 1.15: their few, small pieces of land take a little more than the plan counts.

**What it taught**
- *Look for the opposite flaw.* Spacing the streets wider mended the single rows and left empty land in the middle of loops, which no test saw. Now one test measures both (TOWN-48).
- *A test needs to fail once.* TOWN-48 was run on the version the user saw, and fails there.
- *A test shouldn't depend on what happens to stand somewhere.* The storm over two tiles of the 1970s to 90s wants at least 3 poles broken within 120 m; with the new streets only 5 stood there, 11 before, and 2 broke. It now looks along the same edge for the place with most poles. Its limits are the same.

**Benchmark:** none was needed: no object and no work per step is added, and the hand-made towns' layouts keep their fingerprints (TOWN-15).

**Checks:** `npm run verify:fast` once: 1,191 of 1,192 tests in 49 files passed in 2.7 minutes. The one that didn't is the storm just named; with its new place all 10 tests of its file pass. No code outside the tests changed after the full run.

### C — Drawn where one looks, built where the storm goes (2026-12-29)

**In the app:** one whole town of each type in the Town list, marked as a preview, from a farm town to a major metro. They have homes, streets, trees, poles and cars; the land for shops, downtown, apartments, industry, schools and mobile homes is grass until slices D to G. The two old previews and the look-only city are gone from the app.

**How it works** (Spec 24, Slice C):
- *Drawn.* Workers lay out every quarter section within 12 km of the camera, in view first and nearest first: in full near by, as simple shapes in one piece farther off. The page makes neither plan nor tiles.
- *Built.* Tiles join the storm by its place and never by the clock, on every thread at the same step. A thread of its own lays them out ahead; the run is the same to the last bit whether it was in time or not. A home is a name plate of 0.4 kB until the wind or a piece could break something on it.
- *Left behind.* What the storm has passed is folded up to its difference from a new home, and laid open again if the storm or a piece comes back.
- *The map moves* with the storm: ground roughness in a window of tiles, the edge for debris in steps of 3 km. Positions keep counting from the path's middle, which was checked out to 25 km first (Spec 24, Cost).

**What it cost, and how that came down.** Each figure is from the app on an Apple M5 at 1920 × 1080, High, large city, EF4 wedge.

| | First version | Now |
|---|---|---|
| Pictures late, 110–139 s into the storm | 5% | 1% |
| 160–192 s | 30% | 3% |
| 198–255 s | 33% | 4% |
| Page time spent sending data to the graphics card, in 9 s | 3.9 s | 0.9 s, before the small blocks below |
| Longest step of the sim when a tile or a new roughness window came | 10–30 ms more | nothing measurable |

(The screen was off for these, so a 60 Hz screen was simulated in the page. The frame test further down ran in a browser window of its own at 60 Hz, not on the screen.)

What did it, in order of size:
- *Small blocks on the graphics card* (Spec 06 v1.58, REND-54). Changing one number of a buffer that a picture in progress uses makes the browser copy the whole buffer, about 0.2 ms a MB. A city's layers are large, and some 24 MB of them were touched in every picture. They are now held in blocks of 4,096 things.
- *Debris at rest in blocks* (v1.57, REND-33), which also stays drawn along the whole of a long path, up to 600,000 pieces; the oldest go first.
- *Trees redrawn when it shows* (REND-53): within 800 m at once if it moved by half a pixel, farther off a share at a time.
- *Homes not all looked at again with each new wind grid* (Spec 03 v2.22, DMG-20): in a generated town each waiting home has its own of fifteen steps for it.
- *What is too small to see from afar left out* (v1.59, REND-55), for the long path: the edges of thin boards and debris, wires, the far poles' small parts. Damaged homes and debris at rest are drawn by squares of the ground, so that what lies out of view isn't drawn.
- *Ground marks only round the camera* (v1.60, REND-56), *trees looked at once a turn, and debris at rest found by number and by place* (v1.61, REND-57; Spec 04 v3.23, DEB-57), so that neither the page nor the sim goes over all 150,000 pieces at rest.

What a long path keeps, and how it was cut:
- *Homes fold up between looks,* in the heavy engine too once no piece is near (Spec 24 v0.33, TOWN-29), and damaged ones as well, with a list of their openings (Spec 03 v2.23, DMG-21). Before, every damaged home within 4 km of the storm stayed laid out at 22 kB, on two threads.
- *The storm's record* takes half the room a piece in a generated town (Spec 16 v1.25, REP-20), *the ground marks* less (Spec 19 v1.10, TERR-33), and a put-away home keeps its failures packed.

**The long path.** An EF4 wedge at 20 m/s along 15 km of a large city, and along 16 km of a major metro, in the app:

| Large city, at normal speed: seconds into the storm | 30–240 | 270 | 300 | 330 | 360 | 390 | 420 |
|---|---|---|---|---|---|---|---|
| Speed against real time | 0.90–1.00 | 0.83 | 0.70 | 0.78 | 0.94 | 0.90 | 0.71 |
| Pictures late | 0–1% | 2% | 1% | 2% | 7% | 15% | 6% |

From 330 s on the storm goes past the camera at the city's middle. In this run the memory was also measured at 360 s, which stops the page for a moment. A closer look at 352 to 396 s, fast-forwarded up to there and with nothing measured but the pictures, found 0 to 2% late. The page then works 11 of the 16.7 ms, 10 to 30% of the pictures take it more than 14, and no one thing stands out (the storm's own picture 2.5 ms, debris in the air 3.2, debris at rest 0.9, ground marks 0.9, trees 0.8). So there is little room left on that stretch for what slices D to G add.


*Memory* (all of the page's threads; the metro run holds the sim at 4× to save time):

| Path gone | 1.2 km | 3.6 | 6 | 9.6 | 12 | 14.4 | 15.6 |
|---|---|---|---|---|---|---|---|
| Major metro | 0.84 GB | 1.17 | 1.42 | 1.80 | 2.10 | 2.29 | 2.35 |

- What doesn't grow without end has reached its limit by about 12 km: 150,000 pieces of debris at rest, the ground marks' picture, the open homes and tiles in reach.
- *What still grows is 50 to 80 MB a km, so 50 km would end at 4 to 5 GB, not 3.* The user therefore set the longest path to 20 km (2026-12-29), which ends at about 2.6 to 2.7 GB *(estimate)*. What slices D to G add takes from the same room. No item stands out. About a quarter are records of what stands on tiles already passed (each tree, car and home an object of its own, in the sim, the heavy engine and the page), a quarter their state, a third the page's drawing buffers, the rest ground marks and the storm's record.
- Folding homes and packing records can't close that gap. What can: a tile left behind goes out of the lists of all threads, and only one packed block stays of it, for the picture, the inspector and the report. The lists then have holes, which every loop over homes, trees, poles and cars must know of.


**Against the targets** (Apple M5, 1920 × 1080, High; no such city could be opened before this slice):

| | Target | Large city | Major metro | |
|---|---|---|---|---|
| Frames on time (frame test: opening, chaser, street, 100 m above, quick turns and jumps) | at least 95% | 100, 100, 100, 100, 99% | 100, 100, 100, 100, 98% | met |
| Load to the first picture | at most 5 s | 3.9 s | 4.5 s | met |
| Memory after loading | at most 2.5 GB | 0.77 GB | 1.0 GB | met |
| Graphics memory | at most 500 MB | 315 MB, 363 along the long path | 317 MB, 405 along the path | met |
| Memory after the longest path, 20 km (first 50) | at most 3.0 GB | 1.65 GB after 10 km | 2.35 GB after 15.6 km; about 2.6 to 2.7 after 20 *(estimate)* | expected to be met; slice G measures it (TOWN-30) |
| Each physics thread over the densest homes, EF4 wedge | 4 ms a step (tests 4.4) | 5.3 to 6.0 ms (heavy engine), 6.2 to 6.6 (sim), in Node | not timed alone | **missed**, accepted for now, for slice H (BL-153) |
| The same storm in a metro against a small town (TOWN-24) | at most 5% more | | +0.4% *(slice D)* | met |
| Hand-made towns | same run, within 10% | the same run to the last bit (mixed town); a step 7.87 ms against 7.84 (+0%, `bench:ab` against `73f04a4`) | | met |

- *The densest homes.* Twice as many heavy pieces are moving at once there as in the mixed town (1,250 to 1,580 against 700 to 890), nearly all of them less than 30 s old: it is what an EF4 breaks, not what it drags along. In the app the storm falls to 0.70 to 0.83 of real time over them, since three busy threads also share the machine's memory. Tried and left out: laying slow pieces that lie higher than 1 m to rest once the core is past saves 23% of the heavy engine, but 4% fewer homes collapse and pieces are laid down and lifted again.
- *The mixed town, before the slice and now, side by side:* 100% of frames on time in both, the page's work at the 95th percentile 5 to 12% less, first picture after 1.8 s against 2.1, 550 MB against 615. Fast-forwarded over the whole town, its slowest stretch ran at 1.64 times real time then and 1.67 now.


**Shown to the user:** the large city from the air and its map, and an EF4 wedge through it, once on its usual path (5.4 km) and once on a long one (15.5 km). "Looks right" (2026-12-29), with three wishes, all built: no poles on newer side streets, no half-mile roads
that only cross open land, and 20 km as the longest path. The open land near downtown stays for now, and so does the slower storm over the densest homes, which slice H takes on.

**Tests:** TOWN-21, 22, 23, 25, 26, 28, 29, 49 and 50, with REND-50, 51 and 53 to 57, DMG-20 and 21, DEB-57, TERR-33, INST-24, REP-20 and REP-30. `tests/validation/town-long-path.test.ts` takes a small, fast storm along 15 km of a large city with the alarm for impossible values on. The hand-made towns run as before to the last bit (`npm run same` against `73f04a4`, the slice's start).

*At the end (2026-12-29):* `verify:fast` passes (1,246 tests), and the long path. The timed check of town sizes (SIM-19) passed in the morning on a quiet machine. In the afternoon, with the machine busier, it failed; in turns with the slice's start, a town of four times the area added
1.21 and 1.11 ms a step with the old code and 0.88 and 1.14 with the new (limit 1), so it is the machine and not the slice.

**What it taught**
- *Rerun every test file that reads what a change takes away.* The poles went from newer streets and the streets' own tests passed; another file that counts poles along streets failed only in the full run, and behind it the storm there had found the tree top.
- *Measure what the graphics card's driver does with a change, not only how much is sent.* Sending 0.1 MB cost as much as copying the 20 MB buffer it belongs to, and it showed up as a wait somewhere else in the picture.
- *A list of everything near the storm is fine; one of everything the storm has seen isn't.* Each loop over all homes, trees, poles or pieces was harmless in a town of 3,510 homes and grows without end along a path.
- *Stopping a tornado at once isn't a neutral way to end a comparison:* it changed 15 parts that would have stayed as they were.

**For the next slices**
- Buildings of other types need a first number that doesn't depend on how many homes there are: homes are added while the storm runs, and today a typed building's number is its place after the last home (sim loop, heavy debris, storm record).
- Loops that go over everything joined, to watch on 20 km: poles' and parked cars' updates, the yard of moved cars, the nearest-street lookup for names, the watch on settling pieces, the report's streets.
- Clicking a home whose tile the storm hasn't reached shows nothing in the inspector. It must not make the tile join, since that would change the run.
- **No poles on newer side streets** (the user, 2026-12-29): in neighborhoods built since the 1970s the lines lie underground (TOWN-49), 28% fewer poles in the large city. No benchmark: it only takes objects away.
- **A snapped tree top is a body however light it is** (Spec 15 v1.26). With the poles gone, the storm over streets since 2000 took another course and dragged a 23 kg top's stem through a swept slab: tops under 40 kg
  were left to the light model, which looks only at their foot. One tree in 500, in every town alike. The hand-made towns' runs stay the same to the last bit. No benchmark: under one body more in a pass.
- **Roads from street level** (the user, 2026-12-29; Spec 06 v1.62, REND-49). Crossings had gray patches and a road ahead turned to grass after some hundred meters. Both were the drawing's: it went by a pixel's longest side, and gave a crossing's small corner pieces mostly concrete. Now by the size across each edge. The ground takes at most 0.1 ms more of a picture. "Looks right" (the user, the same day).
- **A home opened again on a tile that was left is put away again** (Spec 24 v0.38). Nothing did that: a scrap creeping back over such a tile left the homes beside it open, 22 kB each, until the storm or something fast came back. No result changes.
- **No half-mile roads that only cross open land** (the user, 2026-12-29; TOWN-50). In 20 large cities 82% of those with nothing but open land, parks or fields on both sides are gone; the rest keep another road from stopping short. Large city 1: every home stays where it was in 995 of 1,002 quarter sections; in 7, whose streets led out to such a road, the streets are laid anew. The plan takes 11 ms longer (113 to 124), once at the start. No benchmark: it only takes objects away.
- **Open land near downtown stays as it is for now** (the user, 2026-12-29, on a stretch 3 km south of the large city's downtown where more than half the squares are open land, against 16% in the oldest part as a whole). Look at it again with the user once the apartments stand (slice F). If it is still too empty, the plan's rule puts open land mostly toward the city's edge, which redraws the generated towns.
- Drawing that could still be saved, if a denser town needs it: trunks and limbs under leaves beyond 2.8 km, far cars as boxes.


### D — Small town and countryside (2026-12-30)

**In the app:** the Town list holds Farm country, Small town, Medium city, Large metro, Major metro and the two hand-made towns. **New town** makes another of the type, the **Town number** brings one back, and below stand its name and how many live there. The larger types still have grass where shops, downtown, apartments, industry and schools will stand; the note under the list says so.

**How it works** (Spec 24, Slice D):
- *Sites.* A building, its lot, its walks and its ways in are planned as one piece, square to its road at any angle, before any home is placed. 14 layouts, and no two of one layout alike to half a meter (TOWN-51 to 57).
- *The small town.* Its highway is its main street, with shops wall to wall and cars at the curb. Round it stand the town hall with the police, the fire station, newer shops, a large store, apartment courts, sheds and works, one school, churches on corners and mobile home parks at the edge. Homes fill the rest.
- *Old brick.* Main street's shops and the town hall are a building type of their own: brick walls without steel that carry wooden floors and a wooden roof, on the EF scale's table for small professional buildings (Spec 22 v1.26, BLDG-34 and 35). The mixed town keeps its steel-framed low-rises, and its runs.
- *The country.* Farmsteads with a gravel lane and yard, barns, sheds and bins, rows of trees between the fields, and on a rural map a hamlet of 24 to 60 homes at the crossing (TOWN-58 to 60). Barns and bins are only drawn until slice E.
- *Numbers.* A typed building's number no longer depends on how many homes there are, so homes that join later move none (Spec 08).
- *Names* for towns, streets, main roads and highways, all from the town's number. The storm report says "near Kessler Road and Main Street" (Spec 16, REP-31).
- *The start.* Over a small town or a rural map the tornado begins 250 m outside the last buildings and goes through the middle (TOWN-12).

**Shown to the user:** the first three sites at an angle, then all 14 layouts, then a whole small town, then 20 small towns and 20 pieces of farm country on two sheets. What changed at the user's word, all built: a pool, a walk and a lawn at the clubhouse; room for a tractor-trailer behind the store; walks that end where they stop being useful; ways in that match their lot, with no curb to drive over; more layouts, so that no lot looks cut from one mold; old shops for main street; a church, a school, a fire station and a town hall with the police. "Looks right" for the town and for the sheets (2026-12-30). On the first storm over it: downtown "should not be steel reinforced", should look like old brick and come down more easily, where nothing came down at all. It had been built of the mixed town's low-rise offices. Rebuilt in old brick: "This looks great" (2026-12-30).

**Storms over them.** Thirteen EF4 passes, at eleven angles to the streets: ten small towns (typical EF4) and, for the wide EF4, a whole small town and two pieces of farm country (`tests/validation/generated-towns.test.ts`, 12 minutes). Every home, typed building, heavy piece and scrap is watched at each step. What they found:
- *Treetops thrown at 100 to 850 m/s,* in 4 of the 13. A top lying still on open ground was hurled up within one step, with nothing near it. The ground under a generated town was one box 80 km wide; the engine counts in single precision, and at that size it now and then puts a rounded crown
  meters deep into it. It is nine overlapping boxes of 20 km now (Spec 04 v3.24, DEB-58), the size the hand-made towns have, where it never happened.
- *What stands wall to wall let go parts inside its neighbor:* a steeple's gutter inside the nave, a school's walls inside its other wing, a low shop's parapet inside the taller one next door. Such a wall now has no gutter, glass or brick there and falls into its own building
  (Spec 22 v1.25, BLDG-33). Churches and schools of the hand-made towns still do it (BL-155).
- *Light scraps through a wall at its corner,* two in the 13 passes: an old weakness of the light pieces (BL-154, with BL-147), counted by the test. No heavy piece, vehicle or pole went through anything; a fallen pole's tip and a tree's trunk pressed a few centimeters into a slab's edge (BL-133).
- *A wall panel pushed out of its own house:* one, in 17 passes. A fifth of a second after it broke off, a part of the house it was still 9.5 cm inside counted as solid again and pushed it out at 6.7 m/s (BL-157, low, older than this phase). The alarm counts this one case now and still fails on anything else.
- *The streets' direction doesn't change the damage* (TOWN-20): homes along, at a slant to and across the wind stand 0.67 to 0.77 DOD above the same kind of home alone in the tornado's way; all of them 0.72, the hand-made mixed town's 0.83. What their neighbors lose makes the difference.

**In the app** (EF4 wedge, right through small town 1): real time all the way (0.99 with the core over the middle), 101 to 114 frames a second on the M5 with other tests running beside it. The survey names streets throughout: "near Kessler Road and Drover Glen Lane, 0.4 km ENE of the town center".

**Cost** (EF4 wedge, Apple M5, least of 2 runs, ms a physics step; budget 4, tests allow 4.4):

| Busiest place of 20 | Sim worker | Heavy engine |
|---|---|---|
| Small town 10, across main street (90°) | 3.73 | 4.08 |
| Small town 11 (60°) | 3.52 | 3.88 |
| Farm country 18 (90°) | 1.65 | 0.54 |
| *Hand-made mixed town, for comparison* | 4.09 | 3.98 |

*With old brick on main street* (2026-12-30, the same day, quiet machine):

| Busiest place | Sim worker | Heavy engine | Heavy engine with the low-rises that stood there |
|---|---|---|---|
| Small town 10, across main street | 3.74 | **4.43**, over the 4.4 allowed | 4.08 (the table above) |
| Small town 11 | 3.65 to 3.91 | 4.14 to 4.18 | 3.77, 3.80 (timed in turns) |
| Farm country 18 | 1.69 | 0.56 | nothing changed there |

- **TOWN-18 misses by 0.03 ms at town 10.** Old brick costs the heavy engine about a tenth more: a steel-framed low-rise gives off its façade and stands, an old brick building comes down whole. Wider bays (4 m instead of 3.2), a cell of roof in one piece and a parapet that falls to bits took 22% off the contacts between heavy pieces first (4.99 ms to 4.43 at town 10). What is left is the rubble itself. The user accepted it ("Accept it", 2026-12-30); the test allows 4.5 ms at that one place, and 4.4 everywhere else. The figures above are the quiet run's and are inside those limits. A second run with the machine in use came out 30 to 50% slower everywhere, farm country included, and doesn't count: time it again on a quiet machine at the phase's end.
- No new work per step: farms, field trees, names and the picker add none, barns and bins are only drawn. What a small town costs is what stands under the core: 1,300 to 1,470 heavy pieces at once over the busiest, against 950 to 1,150 in the mixed town.
- **A town's size costs nothing** (TOWN-24): the same storm over the same homes, equal to the last bit, takes 10.35 ms a step in a major metro 216 tiles across and 10.31 in a town cut off 7 tiles from there, for all the threads' work together: +0.4%, limit 5%.
- Tried and left out: an endless plane as the ground. It threw no treetop either, but the engine then holds every body in the air against it: 6.4 ms a step instead of 4.25.

**Tests:** TOWN-10, 12 to 14, 16 to 18, 20, 24, 43 to 45, 51 to 60, with BLDG-33 to 35, DEB-58 and REP-31. The hand-made towns run as at the slice's start to the last bit (`npm run same -- c7dc5b9`). No benchmark against the start: nothing the three scenes run has changed.

*At the end (2026-12-30):* `verify:fast` passes (1,318 tests), and so do the storms over generated towns (TOWN-17 and 20), the timed tests on a quiet machine (TOWN-18 and 24) and `npm run same` against the slice's start.

*With old brick (2026-12-30, after it):* `verify:fast` passes (1,338 tests), and so do TOWN-17 (5 light scraps through a wall in 13 passes, no heavy piece, nothing thrown), TOWN-20, BLDG-09 for old brick and `npm run same`. TOWN-18 missed its limit by 0.03 ms at one of three places, accepted by the user (Cost, above).

**What it taught**
- *Test a row, not a shop.* One old shop came down cleanly from every side. Four of them wall to wall put a glass splinter into the taller one: a low roof's parapet stood 5 cm before its neighbor's upper windows. There is none there now, as on a real street.
- *A cure isn't proven until the storm has run again.* The first form of that cure passed the row from three sides and every unit test, and let ten scraps out over the party walls in thirteen storms. A direct test now starts a scrap at every centimeter between the two parapets' faces.
- *Time on a quiet machine or not at all.* With other work running, the same street came out at 4.8 to 5.0 ms and the low-rises at 4.2 to 5.1, in no steady order. On a quiet machine two runs differed by 0.03, and the brick cost a tenth more.
- *An alarm that watches everything finds what nobody would test for.* The thrown treetops needed a rounded shape, a very large ground and minutes of storm; no test of a tree would have been written that way.
- *A cure has a cost too: time it.* The plane passed every test and made the engine 40% slower.
- *Hold like against like.* Homes seemed half a damage step too weak in the new towns. The yardstick had no two-story homes in it; against the same home alone, towns old and new agree.
- *Neighbors that touch are a case of their own.* Every building type was right by itself; a church's two parts, and shops wall to wall, weren't.
- *An alarm that is only just over its limit still deserves a replay.* The first explanation, a blow from a faster panel, fitted the figures and was wrong; the list of contacts in that step showed it. The same with the metro: its storm differed because the test's town ended one tile too soon.
- *Something worked out late mustn't be written back into the plan:* the neighbors, first stored in the plan's own buildings, made a town depend on which tile was laid first. TOWN-01's test caught it.

**For the next slices**
- D2 comes next: where town meets country. Barns and bins stand as plain shapes, and a storm passes through them, until slice E.
- Light scraps at corners (BL-154, BL-147) are now seen in about one pass in four: worth deciding at the review.

### D2 — Where town meets country (2026-12-30)

**What a town's edge is now** (Spec 24 v0.48, *Where town meets country*). The land is cut up by who keeps it, no longer by the plan's squares. Every tile has a map of its ground, a point every 4.2 m: mowed grass, rough grass, pasture, hay, wheat, young rows or bare soil.
- *Fields* are cut from quarter sections: 3 to 12 ha near the last homes, whole fields a kilometer out. Near town more is pasture and rough grass; on about a fifth of a town's surroundings a large field comes right up to it, as at a new subdivision.
- *Creeks* wind through the country with uncut grass and trees along them, and grassed waterways curve through some of the cropland. The water isn't drawn.
- *Trees* stand on the lines between fields, by creeks, in groves and in parks: 154 to 233 a km² of open country, where the plan's rows had 275 to 295. Kansas has far fewer windbreaks than slice D gave it.
- *Colors* are measured from aerial photographs taken in May. Where mowed land ends the color changes by 0.03 to 0.04 (OKLab) on average; the old lawn was 2.7 times as green as the fields.
- *One answer* (TOWN-61): the picture, the wind's roughness (Spec 17 v1.15) and the tornado's marks (Spec 19 v1.11) all read that map. Pasture is pushed over like a lawn, wheat and hay lodge and snap, bare soil is only scoured.
- *The mixed town and the houses-only town* have the same look, and nothing else of it: their roughness, trees and marks are as they were, to the last bit.

**Shown to the user:** small town 1's edge first, from the road and from the air, then all five types, then the two hand-made towns ("do all 7"). "Yes, go on" to the look of all seven (2026-12-30). On the way the mixed town lost its roads for an hour: the ground's look had come to 17 textures, and a graphics card allows 16. A test counts them now (TOWN-65).

**Figures** (Apple M5):

| | Before the slice | Now | Limit |
|---|---|---|---|
| Frames on time, small town 1 (opening, chaser, street, 100 m above, quick turns) | | 100% in all five | 95% |
| First picture | | 2.5 s | 5 s |
| Page memory after loading | | 482 MB | 2.5 GB |
| Graphics memory | | 355 MB | 500 MB |
| Laying out a tile's ground, and its colors | | 1.1 to 2.6 ms, 0.6 to 0.8 | 4 and 2 |
| Heavy engine, small town 10, TOWN-18's storm (timed the same day) | 4.62 ms | **5.04** | 4.5 |
| Heavy engine, small town 11, TOWN-18's storm (the same day) | 4.35 ms | **4.63** | 4.4 |
| Heavy engine, six shifted storms over both, old and new side by side | | +2% (−3 to +7) | |

- **TOWN-18 misses at two of three places.** The slice adds nothing to the engine's work itself: over six storms shifted by a millimeter or a few it is 2% slower, which is chance. The two storms the test happens to use drop their debris less luckily now. The old code, too, read 4 to 5% slower this day than when its figures were accepted. The user accepted it ("Push it", 2026-12-30): the test allows 5.1 ms at town 10 and 4.7 at town 11 now, and the speed itself waits for slice H (BL-153).
- **TOWN-17 fails once in 13 storms** (small town 7): a 560 kg piece of a home's roof, tipped up by the wind against the edge of the next home's upper floor, went through that edge, its middle 27 cm inside it. It is BL-145, known since Phase 15 and parked, now seen in a storm for the first time. With the guard on a piece's middle always on for this one piece, as BL-145 suggests, the same storm has no crossing. Not fixed here: it would change the hand-made towns' storms as well. The user let the slice land with it (2026-12-30); TOWN-17 stays failing at that town until BL-145 is fixed.
- **What the new land changes in a storm** (`compare` over small town 1's edge, EF4 wedge, 8 seeds, 30 s, homes the same): 5.3 homes destroyed instead of 3.1 and 0.1 of a step more damage to typed buildings. There are fewer trees to break the wind at the edge (386 down instead of 612) and the open country is smoother. Peak wind at buildings +0.06 mph on average. Homes over whole towns still have the damage the calibration gives them (TOWN-20: 0.72 DOD over the same home alone, 0.72 before).

**Tests:** TOWN-59 and 61 to 65, TERR-34 and 35. `verify:fast` passes (1,357 tests). The hand-made towns run as at the slice's start to the last bit (`npm run same -- b3738e5`, both). No speed test on the mixed town, by the user's word. Not measured: graphics memory over a major metro (some 460 MB *(estimate)*: 405 along slice C's path and 53 for the ground's colors) and page memory after a 20 km path (TOWN-30, slice G).

**What it taught**
- *One texture too many takes the roads away without an error anyone sees.* The app says it in the console only. Whatever has a fixed limit deserves a count in a test.
- *Look for the reason before moving the line.* The test for straight sides first found bare edges of 25 to 84 m. All of them had a cause (a street's strip, a large lot's back line, a creek's bank), so the test learned the causes and its 10 m stayed.
- *Measure a script the way the app is built.* Run directly, laying out the ground seemed to take 7 to 8 ms a tile; built as the app is, 2.4 to 4.
- *Ask in order.* Half the time went into the same four random numbers, worked out anew at every point. Keeping the last ones halved it and changed no byte.
- *One storm is one throw of the dice.* The timed test's storm came out 9% slower, six others beside it 2%. A limit held against a single storm can fail or pass by luck.

**For the next slices**
- *E:* only a farmstead's yard is mowed, from its site's kept land. New barns bring theirs with their site.
- *F and G:* idle shop, works and downtown land lies in lots, mostly rough or mowed, and gives way by itself where buildings come to stand.

### E — Farm buildings (2026-12-30)

**What a farmstead is made of now** (Spec 25 v0.6). Its barns, machine sheds, grain bins and tower silos were plain shapes a storm passed through. They are buildings: the wind loads them, they break up part by part, their pieces fly, and the survey rates them by name.
- *Barns and machine sheds* are two new box types on DI 1, *small barns and farm outbuildings*: boarded timber barns that break into heavy wall, and post-frame sheds that break into sheet metal and trusses. The large door goes before the walls, and the walls go with the roof.
- *Grain bins and silos* are a round family of their own, sixteen-sided for contact and drawing alike, on Canada's C-5. An empty bin's wall caves in, then its bolts give and it rolls off in one piece; its thin wall wears out on the way and it folds up. A full one stays. A silo loses its cap, then its empty part comes down in slabs and loose staves.
- *Farms stand where slice D put them.* New is a tower silo on one farm in twelve, behind a timber barn. Bins over 9.1 m across are the stiffened commercial type.

**Shown to the user:** the barns in the lab ("Looks good to me"), the bins and the silo ("Looks good"), then an EF4 over a farmstead of farm country 6 ("Looks good to me", 2026-12-30).

**Against the published figures** (`tests/validation/farm-buildings.test.ts`):

| Median wind at each step of damage (mph), the model / the table | |
|---|---|
| Timber barn, DI 1 | 63/62, 73/74, 83/83, 89/90, 92/93, 102/97, 105/99, 108/112 |
| Machine shed, DI 1 | 62/62, 74/74, 86/83, 91/90, 92/93, 98/97, 99/99, 100/112 |
| Farm bin, C-5 | 68/65, 93/93 |
| Tower silo, C-5 | 65/65, 92/93, 117/121 |

- *The Iowa derecho of 2020:* 28% of the bins lost, 27% in the survey of 717. Another 28% have their wall caved in, where the survey found 6% with minor damage: C-5 has half of all empty bins buckled at 65 mph, the survey two in three unharmed in 60 to 126. The table rates the sim's damage, so it sets the strength.
- *EF4s along 32 farmsteads on three rural maps:* nothing impossible, nothing through a farm building, light scraps included, nothing hanging, no contact missed.
- *Loose bins* came to rest 6 to 967 m off, half of them within 115 m, two of 26 past 800. Surveyed ones: 37 to 457 m, in weaker winds.

**In the app:** farm country 6 has a full farmstead 120 m beside the typical EF4's path and 60 m beside the wedge's. The shed goes first, then the barn; the two farm bins roll off, the commercial one is buckled and unroofed, and the silo keeps its walls and loses its cap.

**Cost** (EF4 wedge, Apple M5, least of 2 runs, ms a physics step; budget 4, tests allow 4.4):

| Busiest place | Sim worker | Heavy engine |
|---|---|---|
| Farm country 3, two farmsteads side by side (15 barns, bins and silos) | 1.04 | 0.19 |
| Small town 8, a farm at its edge, then the town | 2.98 | 2.06 |
| Farm country 18, the hamlet | 1.75 | 0.61 |
| Small town 10, across main street | 4.14 | 4.71 (5.1 accepted) |
| Small town 11 | 3.98 | **4.81**, over the 4.7 accepted |

Against the code before the slice, timed in turns, the two farmsteads cost 0.09 ms more on the sim worker and 0.08 on the heavy engine. Main street of small town 10 read a tenth slower on the sim worker than that morning; in turns with the old code, three rounds each, it isn't: 4.15 ms against 4.17, and 5.46 against 5.87 for the heavy engine. **TOWN-18 misses by 0.11 ms at small town 11.** An hour before, the same place read 4.53, with the doors' strengths in another order (below) and so another storm, and everything in this run read 2 to 5% slower than in that one. Not compared there with the old code. The user left it for later ("Push it", 2026-12-30), with the two storm faults under Tests; the limit stays, and the speed waits for slice H (BL-153). No other benchmark: the hand-made towns gained no objects and no work per step.

**Tests:** FARM-01 to 10 and LAB-22. `verify:fast` passes (1,443 tests). Both hand-made towns run as at the slice's start to the last bit (`npm run same -- 60739ee`, 12 s of each and 40 s of the mixed one). Of 13 EF4s over generated towns not one put anything heavy through a building (TOWN-17), the one known case at small town 7 included, but **TOWN-17 fails on two others**, neither at a farm: a car flung at 261 m/s by a fallen tree jammed in it (small town 3, BL-162) and a treetop at 160 m/s where 150 is allowed (small town 5, BL-163). TOWN-20 holds: homes 0.69 DOD over the same home alone, 0.83 in the hand-made mixed town.

**What it taught**
- *Look for what stops a thing before making it harder to move.* Loose bins went up to 2 km. Four times the rolling resistance changed little: the wind beats it as long as a bin is round. What stops a real one is that it folds.
- *A thing that waits needs its test where it wakes.* Bins lying in tiles that hadn't joined, farms left behind with a bin still rolling and bins that fold after their own tile was put away each have one.
- *Things that stand close meet differently.* Bins in a row are 1.2 m apart, less than a long scrap reaches: pushed out of one, it ended up in the next.
- *Compare with the old run after the first commit, not at the end.* The barns' first commit drew the doors' strengths before the others and so shuffled the strengths of every building with a door, in the hand-made towns too. Nothing looked wrong; `npm run same` found it on the last day. A unit test holds the order now.
- *A test of one kind of place is no test of another.* The types' own calibration test runs in the mixed town, which has no farms, so farm buildings are held in open country instead.

**For the next slices**
- *F and G:* tanks at works can use the round family as it is, and a piece that isn't a box can bring its own shape to the heavy engine.
