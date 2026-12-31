# Spec 24 — Generated Towns

Status: Draft (v0.59) — Phase 16. **Approved so far:** slice A's part, that is *Roads* → Shape, Lookup and Corners, *Slice A's two previews*, TOWN-09, TOWN-10 and TOWN-15, and TOWN-02, 03 and 25 for the previews;
and slice B's part, that is *How a town is made* → steps 1 to 5 as the plan sets them aside, steps 6 to 8 for homes, *Local streets by age*, *Slice B: streets and homes of a tile*, *A tile on a town's plan*, *Roads* → Access to Crossings, TOWN-01 to 08, 13, 21, 31 to 33, 35, 38 to 42 and 46 to 48 for homes, streets and the plan;
and slice C's part, that is *A whole city, built where it is needed*, *Slice C: tiles drawn, built and left behind*, the first two sentences of *Interface*'s last paragraph, and TOWN-21 to 23, 25, 26, 28, 29, 49 and 50;
and slice D's part, that is *How a town is made* → steps 5 and 6 for shops, apartments, mobile homes, industry, schools and churches in small towns and the country, *Slice D: sites, lots, the small town and the country*, *Parking* for what stands in those, *Names*, the first two points of *The town's number, and the storm's path*, TOWN-12, 14, 17, 18, 20, 24, 34, 39, 43 to 45 for small and rural towns, TOWN-16 without the opening view (slice F), and TOWN-51 to 60;
and slice D2's part, that is *Where town meets country*, TOWN-59 as it now reads and TOWN-61 to 65;
and slice F's first part, the map: *The town's number, and the storm's path* whole, *Slice F: the map*, TOWN-12 for medium cities, TOWN-27, TOWN-36, and of TOWN-37 the downtown's place, its counts and heights and what the map shows of it;
and slice F's second part: *Slice F: downtown blocks and shops along main roads*, TOWN-37 whole, and TOWN-02, 34, 43 to 45, 53 to 55 and 57 for the sites it adds;
and slice F's third part: *Slice F: apartments, works and mobile home parks*, TOWN-14 for a medium city, and TOWN-06, 35, 39 and 43 to 45 for the land it fills;
and slice F's fourth part: *Slice F: schools, hospitals, the mall and churches*, *Slice F: ball fields*, TOWN-66 and 67.
What the user decided is marked; the rest is Claude's proposal, to be settled in the slice that builds it ([phase doc](../phases/phase-16-city-generation.md)).

## Purpose

Both of today's towns are planned by hand on one grid of identical streets (Spec 05). This spec makes towns from a type and a number: rural, small town,
medium city, large metro and major metro, each with its own roads, land use, buildings, names and outline. Roughness, ground cover, damage and the storm
report follow from what is generated, as they do now.

**Decided by the user (2026-12-28):**

1. **Every town has its real size, whole,** medium cities and metros too. *(This replaces the same day's first answer, a true-scale piece of a city on a map of 5.2 km.)* What a city costs should follow the storm
   and what is in view, not the city's size: parts that aren't in view aren't drawn.
2. Old centers have grids; newer suburbs have winding streets and cul-de-sacs, with houses facing every way.
3. The app opens on a generated medium city. The mixed town (Spec 05) stays in the list, and stays the reference for speed and damage checks.
4. The controls are the type and a **New town** button. Each town has a name and a number that brings the same town back.
5. **Towns aren't squares.** Each town has an outline of its own, with fields beyond it.
6. **A small map of the town, on which the tornado's path can be dragged.** It opens with a good path set.
7. **Long paths.** Either end can be pulled, up to 20 km, and the simulated map moves with the storm. *(20 km since 2026-12-29; first 50, as long as the longest real ones. Memory after 50 km would have missed its target; Cost.)*

## Model

### Types

| | Rural | Small town | Medium city | Large metro | Major metro |
|---|---|---|---|---|---|
| Stands for | farmland and a crossroads hamlet | 2,000–5,000 people | 50,000–90,000 | half a million to a million | several million |
| Modelled on | Adair Co. IA, Kingfisher and Grady Co. OK | Sulphur OK, Grundy Center IA, Greensburg KS | Enid OK, Joplin MO, Lawton OK | Wichita KS, Oklahoma City OK | Dallas–Fort Worth TX |
| Built-up area | – | 2–4 km² | 76–157 km² | 590–1,090 km² | about 4,500 km² |
| Across, if it were round | – | 1.5–2.3 km | 10–14 km | 27–37 km | 76 km |
| Homes per km² of it | 2–8 | 420–560 *(estimate)* | 260–330 | 370–400 | about 510 |
| Homes in all, about | 24–60 in the hamlet, and the farms | 900–1,800 | 23,000–40,000 | 220,000–435,000 | 2.3 million |
| Centers | none | one | one | one, and the towns it has grown over | two, and many such towns |
| Tallest | grain bins | 2–3 stories | 12–18 stories, 4–7 buildings of 7 or more | 26–52 stories, 8–42 high-rises | 56–72 and 34–44 stories, about 120 and 50 high-rises |
| Highway | two-lane | two-lane, its main street | divided highway past the edge | freeways through it and round it | a network of them |

The figures for cities are those of their whole *urban area* (Census Bureau), suburbs included and farmland left out; they are under "Published data". For small towns there are only figures for the city limits, 140–180 homes per km², and
those take in fields: streets with lots as wide as Spec 05's hold three times as many. Their built-up area is worked out from the lots instead, to be checked against aerial pictures of the reference towns.
**Homes fill only about half of a city's land.** Full residential streets hold 600–750 homes per km², a whole city 260–510. The rest is shops, industry, parks, schools, open ground and large lots at the edge, and a town without them looks wrong and comes out too small. Fields go on beyond every outline as far as one can see.

**The major metro is a Sun Belt one.** The city of Chicago's homes are 27% in buildings of two to four flats, and the sim has no such building (nor rowhouses). Dallas needs only types that exist.

### A whole city, built where it is needed

A metro of 2.3 million homes can't be built house by house, and needn't be. It exists at three levels, and each follows from the one before, so all of them show the same city:

| Level | What it holds | For which part | When |
|---|---|---|---|
| **Plan** | outline, centers, highways, section roads, each 400 m cell's age, density and use, names | the whole city: about 28,000 cells for the largest | once, at the start |
| **Layout** | every street, lot, footprint, tree, pole and parked car: place, size, color | what is in view up to 12 km, and round the storm as far as the wind's fetch | as the camera and the storm move, nearest first |
| **Built** | what the physics needs: roofs, walls, windows, trunks, cars that can move | what the storm can reach | before it gets there |
| **Left behind** | what happened: each building's damage and cause, what is missing from it, where its debris, trees and cars lie | what the storm has passed | once it is out of reach and nothing there gets anywhere any more |

- **Tiles.** Layout is made a quarter section at a time (805 m square, 0.65 km², bounded by section and half-section roads). A tile depends only on the plan and its own number, never on which others exist or in what order
  they were made. Where a street crosses into the next tile is drawn from a random stream that belongs to their common edge, so both sides agree.
- **What is in view.** Nothing is drawn behind the camera or beyond 12 km, where a house is one pixel wide; from there on the ground has the city's color (Spec 06, REND-50). *(v0.18: haze doesn't hide what is there while a storm is on.)* A picture takes in 22% of the circle round the camera, about 100 km² of the 450. Today every layer is
  drawn whole, always. Far tiles are drawn as simple shapes (REND-45) in one piece, near ones house by house.
- **What the storm can reach** is the damage range of 6 radii of maximum wind (1.8 km for the EF4 wedge, 2.1 for the EF5, 2.4 for the 400 mph what-if), the storm's own strongest gusts, and wherever a flying piece comes down. A standing EF4 wedge reaches 10 km² and an EF5 14, without those gusts (slice C measures them);
  moving, they add 0.05 and 0.07 km² a second. So a tile is built well before anything gets to it, on a thread that has time, and joins the sim at a step set by the storm's place, never by the clock on the wall.
- **Nothing is false.** A house in view is the house the storm would hit. Until something reaches it, a building has no effect on the storm but its roughness, which comes from the layout. So the moment it is built can't change the run, and a
  test checks that it doesn't (TOWN-22).
- **Steering stays free.** The storm's direction can be changed while it runs; since tiles are built round the storm and not along a path planned beforehand, it may go wherever its lifetime takes it.
- **The storm's map moves with it.** Today the simulated map is 12 km wide and fixed: debris that crosses its edge leaves the sim (Spec 04, Off the map), and the ground's tracks end there (Spec 19). It keeps that size but follows the storm, in whole
  tiles, at steps set by the storm's place. A piece in the air that crosses its edge ahead or to the side counts as carried off, as now. Behind the storm the map waits: debris takes up to 10 minutes to come down (Spec 16, REP-28), in which an EF4 wedge goes 9 km, so tiles stay on it while anything is in the air over them. On a path of up to about 8 km it needn't move at all, so an ordinary run is as it was.
- **Tiles left behind keep their result, not their physics.** Along 20 km through a metro, about 38,000 homes (EF4 wedge) to 44,000 (EF5) come within reach. At the 22 kB each that they took before this slice, with their trees and cars, that is 0.8–1.0 GB for each of the three copies the app
  keeps (sim, heavy engine, page). So a tile that the storm has passed, and where nothing gets anywhere any more (judged by distance moved, as in REP-28, since some heavy pieces twitch in place for good), is reduced to what the picture, the inspector and the report need. If the storm turns back, or a piece comes down there, the tile is built again as it was left.
- **The path's middle stays at the world's origin,** as now, and the city lies round it. The ends of a 20 km path are then 10 km out, where a single-precision number moves in steps of 1 mm. Resting pieces and thin gaps bear that, and the 2 mm at 25 km too *(checked in slice C, table under Cost)*, so positions are always
  counted from the origin and only the window of built city moves (decision 31).

### Slice C: tiles drawn, built and left behind

**One city, many makers.** A town's plan and tiles are pure functions of its type and number. So the sim's worker and the heavy engine's each make the plan (0.9 s for the largest, at the same time) and the tiles they need, and so do the workers that lay out for the picture (up to three), and none has to ask another.
- *Ahead of the storm* a worker of its own lays out the sim's next tiles and the sums of the next roughness window, asked for as the storm nears them. If one isn't ready at the step that needs it, the sim makes it there and then. It is the same tile, so the run is the same to the last bit whoever was faster (TOWN-22, TOWN-28).
- *The page makes neither plan nor tiles.* When a tile joins, the message of that step brings what is on it: the name plates of its homes, its trees, poles and cars. The picture's finished buffers come from its own workers. The two show the same city because both follow from the same number (TOWN-26).

**Joining.** At every damage step the sim asks which tiles the storm could reach before the next one, and those join the world, by the storm's place and nothing else:
- every tile that touches the damage range (6 radii of maximum wind) of the storm's place, or its hot zone, widened by `TOWN_TILES.ahead` = 120 m: seconds of the storm's way, the tilt of a tall building's edge, and the lag of the heavy engine;
- every tile under a flying piece that is low enough to come down before the next look: its height over its fastest fall, and as far to each side as it can fly in that time, but at least 60 m;
- a setting changed on the way (radius, speed, direction) is looked at the same way at the next damage step, before anything uses it.

What joins goes to the end of the world's lists of homes, trees, poles and cars, tile by tile in the order of the tiles' numbers. Numbers already given never change. The heavy engine is told which tile, the page what is on it, each in the same message as everything else of that step, so they join it at the same place in the order of events.
Asking for a place that hasn't joined is an error that the alarm for impossible values counts (SIM-18): no wind, piece, tree or car may do it.

**A home is a name plate until something happens to it.** Of a joined home the world holds its place, size, look and results (0.4 kB). Its walls, roof, windows and strengths (22 kB) are made when the wind that could break something, a piece of debris or the inspector asks for them, from a random stream of its own number, so when that happens can't change
the home. Before its tile joins each home's parts are made once, a few homes a step, to learn how much wind and pressure it surely stands (the bounds of Spec 03 v2.18), and put away again; as long as it stands that, it isn't opened. In a pass over the small town 290 of 1,393 homes in reach were ever open at the end. What stands, looks and weighs in the wind until then is the name plate, whose figures are the same.

**Left behind.** A tile is left once
- the storm's reach has left it by `TOWN_TILES.behind` = 400 m,
- no piece faster than `slow` = 1 m/s is over it below 60 m, and no car on it moves (debris pinned to a wall creeps down it for half a minute, and hurts nothing),
- and no home on it would lose anything if the wind there were `calm` = 3 m/s stronger, from whatever side.

Each tile is asked every 6 s, in its turn by its own number, so that it doesn't matter which others are there. From then on its homes aren't looked at, and their parts are folded up: kept is only what differs from a new home (what failed, when and by what, the holes, how far it slid), and it is laid over a new home when anyone asks again, bit by bit the same. A home that a scrap creeping past opens after that is folded up again at its tile's next turn *(v0.38)*.
It comes back by the rule for joining, or when a home on it is hit. Inside a home that joins or comes back the pressure is the outside's: it follows that within seconds (Spec 03), and was away for longer.
What failed is kept as one row of numbers a home, about 25 bytes a failure in place of 150, and opened again exactly. Trees, poles and cars keep their numbers, which are small. The ground's tracks keep their peaks and drop what can be worked out again (Spec 19, TERR-33). What is folded and unfolded can't be told from the outside; a test runs the same storm with the parts put away and with them kept at hand.
The heavy engine doesn't wait for the storm to leave: each change of a home opens its copy there, but only homes near a heavy piece stand in its physics world, about 500 over the densest homes, where 6,600 lay open. It looks at every home once a second and folds up those nothing has been near for 8 s *(v0.33)*.

Heavy pieces have to come to rest for that. A roof section trembling under a fallen tree kept a whole pile awake for good, so in a generated town a heavy piece that got no farther than 0.5 m in 10 s, with the tornado 3 radii away, is laid to rest where it is, as a sleeping one is (Spec 04 v3.22).

**The map that moves.** Three windows go with the storm in whole tiles, at damage steps:
- *Roughness:* all tiles within `fetch` = 600 m of what the storm can damage (the damage range and its hot zone, which reaches 3.7 km behind and beside it), as a rectangle: 9 × 11 tiles for the EF4 wedge. A new one reaches 400 m farther, so that it holds for a while. Its cells are where they always were, whichever window they are in, and
  what a tile adds comes from its layout, whether it has joined or not; what the storm did to it is laid over that. Beyond the window the ground goes on as it is along the window's edge, on average. The next window is begun 100 m before it is needed and worked out a part at a time (40 ms in all), so that no single step waits for it.
- *The map's edge for debris* (12 km square, Spec 04): once the storm is half way from its middle to its edge (3 km), its middle comes to the storm. A side behind the storm waits where it is as long as anything is in the air out there. On an ordinary path it never moves.
- *The ground's tracks* are made tile by tile where the wind is, as now, and have no edge any more but the map's.

**Drawn.** All tiles whose nearest point is within 12 km of the camera are laid out by the view's worker, in view first and nearest first, and kept until they are 13.5 km away. Each is handed over once, as finished buffers: simple shapes for every tile, and everything in full for those within the reach of *full* (Spec 06). Once a tile has joined, its trees, poles and cars are drawn from the world's own instead, as the hand-made towns' are; its homes stay in the finished buffer, and each is taken out of it and drawn part by part from the moment something happens to it.
Until its tile is there, the ground shows the city's color.

**Roads.** One lookup serves a whole town: it asks the tile a point lies in, whose own list already holds the main roads and corners round it. Main roads carry a pole line on one side, each line drawn by the tile edge it belongs to, so both neighbors have the same poles. A car in a garage comes with its home.

**In the app until slice D brings the picker:** one town of each type in the Town list, marked as a preview, with the path over homes, since the land for shops, downtown, apartments and industry is still grass. The look-only previews of slices A and B are gone from the app. Four square miles by age stay as a town for tests, and so do four mixed towns side by side.

### How a town is made

In this order (the user, 2026-12-28: highways, then main roads, then what each piece of land is for, and only then streets and buildings), each step from a random stream of its own, so that a change in a later step leaves the earlier ones as they were.
Each step uses only land that the ones before it left free: nothing is laid over what is already there.


1. **Section lines.** The Plains were surveyed in square miles, and roads follow the lines: a road every 1,609 m, arterials in the city and country
   roads outside it. Their position on the map is drawn, so the center isn't always at a crossing.
2. **Highways.** By type, as in the table, and each kind laid out as real ones are (the user, 2026-12-28: the first mock-up's were too straight, joined by every street, and its loops stopped in odd places):
   - *Freeways* come after the grid and go their own way: straights of 1.5–5 km joined by long curves, mostly on the line halfway between two mile roads, now and then over to the next such line. At most one crosses the city at an angle. In the country the straights are 8–17 km and turn only a little.
   - *No two run side by side* (the user, 2026-12-28: two crossed a whole major metro a few km apart). Freeways that go the same way through a metro keep about 12 km between them; outside it they join, as I-35E and I-35W do north and south of Dallas–Fort Worth, or draw apart.
     A state highway that would keep to a freeway's side ends at the last one it meets.
   - *Loops* go round a metro with sides that step in and out and wide, cut corners. Most are whole. One that isn't runs from an interchange with a freeway to another; none stops in between. In a major metro a through freeway may be one side of a city's loop.
   - *State and US highways* follow the mile roads and turn at their crossings, or step over to the next one on a curve in open country. A small town's is its main street and lines up with the town's grid, whatever its angle outside.
   - *A medium city's bypass* leaves the main highway before the city, goes round one side in a few bends and comes back to it.
   - *No highway stops at a street* (the user, 2026-12-28: one ended in the middle of a large metro). Every one goes on across the country or ends at another highway; at a freeway only where an exit has room, at least 1.4 km from the next junction or exit. One that comes in to a center goes on
     through it to the nearest such place. Where there is none, that highway is left out. None crosses itself.
3. **Center and outline.** The town grows from its center in cells of about 400 m (a sixteenth of a section, 40 acres, the unit land is sold and built up in).
   The next cell is the one with the best score: near the center *along the roads*, beside the highway or an arterial, next to what is built, plus a
   random part. Growth stops when the town has its number of homes, drawn within the type's range. This gives what real towns have: a small town strung along its road, subdivisions
   that push out and leave farmland between them, and an old middle with newer rings round it. The order of growth gives the **age**, by quarter section: subdivisions were laid out in one go, and each tile gets one street pattern. One side of a town grows faster than the other, drawn by town. Where the outline would be straight for more than 800 m it gets a notch or a piece more; where the town
   fills more than 60% of the box round it, it is grown again from another draw; one or two pieces alone in the fields are not town.
4. **A metro has several centers.** Its main downtown, and older towns that it grew over: each has a small old grid of its own, shops and a name, with younger suburbs between them.
5. **Land use.** Downtown at the center; shops along arterials and at their crossings; warehouses and metal buildings along the highway; mobile home parks at the
   edge; apartments near arterials; schools, churches and a hospital by the number of residents; a mall only from the medium city up; parks. Each use has its share (step 5 as built, below).  Downtown, the
   hospital, the schools, the mall and the apartment courts reuse the mixed town's layouts (Spec 05 v1.5 to v1.7), turned to their street.
   - *As built (slice B):* each use gets its share and takes the pieces of land that suit it best, in this order: downtown and old main streets, industry (6–10% of the land *(estimate)*, in clumps, liking highways), shops (3–7% *(estimate)*, on section lines, liking
     crossings and the highway), mobile homes and flats (their share of the homes under "Published data", less the flats over old shops), parks (5–6% *(estimate)*). What is left is neighborhoods, and as many of them turn to open land along creeks and at the edge or to half-acre lots as it takes for the
     town to have the homes it says it has. How many homes a piece holds comes from the tiles (950, 890, 710 and 780 a km² by age, 300 on half-acre lots).
   - *Main roads as built:* tile edge by tile edge. On section lines an arterial where the town is on either side and a country road elsewhere, one mile in eight never built, always a whole mile; halfway between them a collector where the town lies along half of the edge or more. One that would end on
     nothing goes on to the next, and a part that doesn't hang together with the rest gets the missing miles.
   - *No half-mile road through open land* (the user, 2026-12-29). Once it is settled what the land is for (step 5), a collector with only open land, parks or fields on both sides goes: it would let nobody out. The mile roads stay, as in real Plains cities, where they carry
     the traffic across. A collector stays all the same where another road would stop short or be cut off without it, where a park or a neighborhood has no other road, and across a highway's land it stays or goes as a whole.
   - *Land is set aside before any street is laid.* Shops get strips along the main roads they face, 46 m deep in parts from before 1950 (half a block) and in small towns, 82 m elsewhere, 151 m for a large store with its trucks' court behind *(estimates)*; at a crossing, along both roads. Shops stand on a main road or nowhere.
   - *On a strip:* in old parts a row of shops close to the road; elsewhere large stores at the back, small ones by the road and the car park between (Parking). No house stands there, and the only local streets are the neighborhood's ways out to the main road, with the shops placed between them.
   - *Downtown is land of its own kind* (the user, 2026-12-28), in medium cities and metros only, and means high-rises: nowhere else does a building have 12 stories or more. It is one connected piece round the center, 0.25 to 0.45 km² in a medium city (18 to 32 of the old grid's blocks, in an outline of its own: Slice F), about 1 km² in a large metro, 3 and 2 km² in a major
     one's two; every 400 m piece of it has a high-rise (in a medium city, a building of 7 stories or more in each quarter round its middle). The tallest stand near the middle, at most one to a block, with buildings of 2–11 stories between them.
   - *How many and how tall* follows real skylines ("Published data"): the *i*-th tallest of *N* has *low* + (*top* − *low*) · *i*^−*p* · (1 − (*i* − 1)/(*N* + 1)) stories, with *low* 12 and *p* 0.47 in a large metro and 0.2 in a major one, 7 and 0.5 in a medium city *(fitted by eye)*. Town, number and skyline go together: the plan fixes them, so the map can show them.
   - *Old main streets* are not downtowns: a small town's center, the centers of towns a metro has grown over and a ring round each downtown have shops and offices of 1–4 stories, the ring apartments too (in a medium city its shops stand among houses: Slice F). Blocks are filled by their own size: along the main street, shops wall to wall that face it,
     looser behind an alley; in blocks farther back a few buildings on lots of their own *(shares are estimates)*. A downtown's street grid isn't squeezed by a freeway; it stops at it.
   - *No land with a purpose stays empty* (the user, 2026-12-28). Each block or strip meant for homes, shops, offices or industry gets at least one building. What a freeway leaves too small to build on becomes grass and is drawn as such.
6. **Local streets** in each tile, on the land that is left, by its cells' ages (below), kept off freeways and bypasses (Roads, Access). From here on a tile at a time; everything before is the plan.
   - *Apartments* stand on ordinary blocks where the streets are an old grid, along the streets with the cars behind them. Newer ones are courts of their own, two or so to a 400 m piece: a drive all the way round, buildings outside it and round a lawn inside it, and one way out to the main road, two at a corner.
   - *Mobile home parks* have rows of homes between two lanes that join every row at both ends. The lanes keep 40 m or more from the roads around (the user, 2026-12-28: too close), with a row of homes in that strip. *Industry* has a street in from the main road, sheds on both sides. *Schools* have a drive *(all four layouts are estimates)*.
   - *Each has a way out of its own* (the user, 2026-12-28: a park one could only reach through a neighborhood). Mobile home parks, newer apartments and industry lie on a main road and come out on it, or on the street alongside where a freeway cuts them off. Land chosen for one that touches no main road, or for newer apartments where a freeway cuts it in two, changes places with the nearest homes that have one.
     Apartments on an old grid use its streets, a block or two from the main road if need be (the user, 2026-12-28).
     Their lanes are no way through: no street of a neighborhood joins them. A school may lie on a neighborhood's streets.
   - *The last step joins up what is loose* (the user, 2026-12-28: streets that didn't connect to any road). Each end that touches nothing runs on to the next street or road, or gets a turning circle; each group of streets without a way to a main road gets one, by the shortest line that crosses no freeway land.
   - *Dead ends only where they are worth having* (the user, 2026-12-28: rather leave some out than lead them round a ramp). A street ends in a turning circle only if it is at least 90 m long, has homes on both sides and no other circle within 128 m. Otherwise it is left out, or joined to the next street where that is close.
     The circle sits back from the end of the land, so that up to three homes can face it. No two streets run side by side without homes between them, and every bend is a curve a car can follow.
   - *No street cuts off a sliver* (the user, 2026-12-28: a cross street beside a freeway that left a small empty triangle). One whose block would be too narrow for a home, no more than 18 m from its middle to the middle of the nearest street, isn't built, and its land joins the block beside it.
   - *Two streets that meet a main road from opposite sides* less than 60 m apart become one that crosses it. Farther apart they may stay as they are (the user, 2026-12-28).
   - *What stays free becomes grass,* with straight property lines and no slivers. Homes stand at least 3 m apart.
7. **Lots and buildings.** Lots along each street, with the house facing it at any angle. The share of two-story homes follows age, and its mean over the town stays the sourced 22%.
   Construction classes keep Spec 03's shares everywhere: no source was found for how they vary with age.
8. **Driveways, walks, parking, trees, poles and vehicles** by the rules of Specs 05, 15 and 23, along streets in any direction.
   - *Power lines by age* (the user, 2026-12-29): in neighborhoods built since the 1970s the lines of the side streets lie underground, so no poles stand there. Older ones keep theirs along every other longer street, and main roads have theirs at any age. *(In 1998 to 2008 nearly all new developments in the US had underground lines, while most lines overall are overhead: [EIA](https://www.eia.gov/todayinenergy/detail.php?id=18531). That it begins with the 1970s is an estimate.)*
9. **Names.**

### Local streets by age

| Built | Pattern | 4-way crossings | Dead ends |
|---|---|---|---|
| before 1950 | grid, alleys left out | 32% | 13–15% |
| 1950s–1960s | bent, roughly parallel streets, in six layouts (Slice B) | 19–24% | 16–20% |
| 1970s–1990s | in pieces of 40 acres: a winding way in, cul-de-sacs and short loops off it | 12–15% | 25–28% |
| since 2000 | winding but connected, in six layouts (Slice B) | 14–21% | 18–25% |

Shares of all street nodes, from Boeing (2020), table A3 (all US tracts by decade). Blocks: an urban street segment averages about 125 m in tracts from before 1940 and 150 m in those of the
1990s (worked out from the paper's "20% greater … a 25-meter increase").

### Roads

| Class | Width | Source |
|---|---|---|
| Local | 7.92 m between curbs, 15 m strip | Spec 05 |
| Cul-de-sac | the same, ending in a paved circle of 14.6 m radius (96 ft across), 8.5 m (28 ft) corners where it opens | International Fire Code, appendix D, figure D103.1 |
| Collector | 9.75 m between curbs, 18.3 m strip | McAlester's and Oklahoma City's codes (32 ft), Ada's (60 ft); Okmulgee's has 36 ft (11 m) |
| Arterial | four lanes and a turning lane, 18 m; 36.6 m strip | Ada's code: 120 ft with a median, 100 (30.5 m) without. Codes ask for at least 48 ft (14.6 m) of paving, four lanes; the fifth is 3.7–4.3 m (TxDOT) |
| Country road | 6.1–7.3 m, two lanes, no curb, shoulders of 0.6–1.8 m; every other one gravel | Oklahoma's County Road Design Guidelines 2022, table 6-1; gravel: two official figures, 66% and 30% *(excerpts)* |
| Two-lane highway | two 3.66 m lanes and paved shoulders of 2.4 m, 12.2 m in all | TxDOT (shoulders 1.8 m at least, 2.4–3.0 preferred) |
| Freeway | 3.66 m lanes, 3.05 m right and 1.22 m left shoulders. Median 7.3 m with a barrier in town, 15–18 m of grass in the country. No curve under 405 m in town, 622 m outside | FHWA's summary of the Interstate standards; median and curves (at 60 and 70 mph, banked 6%): TxDOT's Roadway Design Manual |

- **Shape** *(approved, slice A)*. Every centerline is a chain of straight lines and circular arcs, as roads are laid out, each piece with its class (half-width, and whether it has a curb and gutter). A turning circle is a disc. The distance to the curb is
  the least, over the pieces, of the distance to the middle line less the half-width.
- **Corners** *(approved, slice A)*. Where two curbs meet at any angle, straight or curved, the corner is an arc of the corner radius that touches both. It is a piece of its own: the arc's middle and the wedge it fills. On two straight streets at a right angle this gives today's corner to the millimeter.
- **Driveways and walks** *(approved, slice A)* run straight out from the door along the house's own facing, at any angle, until their whole width is past the curb. A driveway widens over its last 1.8 m before the curb, measured from the curb itself, so it does so on a bend and at a turning circle too. A front walk *(slice B)* is part of its driveway's entry in the lookup, in two numbers that were free: how far beside it the front door is, and its length to the street or none.
- **Lookup** *(approved, slice A)*. The map is cut into cells of 32 m, each with the short list of road pieces, driveways and walks within 12 m of it. "What is paved here?" looks only at that list, so it takes the
  same time in any town. The ground's shader reads the same lists near the camera and follows the same rule: what is drawn is what the sim uses (REND-35). A street thinner than a pixel is drawn by its share of it. *(Slice C: farther off the ground takes the tile's mean color, with the wide roads drawn.)*
- **Access.** No street, driveway or lot touches a freeway or a bypass. Along it lies cleared land, 68 m from its middle to the nearest street on either side (a bypass: 50 m) *(estimate: an Interstate's own land is some 92 m wide on average, 46 to over 91; the rest is the street alongside and its lots)*. Old streets that it cut end on a street alongside, as frontage roads
  do in Oklahoma and Texas, but only where that street joins two or more of them; elsewhere they follow the rule for dead ends (step 6); suburbs built after it keep their backs to it, and their streets run along it rather than into it. Main roads cross it where they can (below). The same holds where a state highway leaves its mile road among houses (40 m).
- **A main road crosses whole or isn't there** *(slice B)*. Main roads are decided by the tile edge, before any street. One that meets a highway's land goes straight on across it if it crosses one highway only, at 29° (0.5 rad) or more, clear of a junction's loops, more than 45 m inside no slip road, and 36 m or more from an exit's ramps. Otherwise that edge has no road, and the roads that led to it end at the crossing before or, if they then lead nowhere, aren't built either.
  So nothing stops at a fence, and no main road needs a place to turn round. Of two that would cross each other under a freeway the lesser gives way.
- **No road just stops.** A main road that reaches the edge of what is built runs on to the next main road. The street alongside a freeway goes on from tile to tile without a gap, and ends on another street.
- **Main roads at a junction of freeways** (the user, 2026-12-28). One that crosses a single freeway clear of the loops goes straight on; the freeway, with the ramp that runs beside it there, will pass over it on one wide bridge. One that would run through the loops ends at the main road before the junction;
  what is left of it beyond that, if it leads nowhere, isn't built. No state highway crosses a freeway within 800 m of a junction or of another highway's exit.
- **Interchanges** are the only way on and off a freeway. With main roads: four ramps, at least a mile apart in town. In the country there are only a few, every 5–8 km or so, state highways first, and only at roads that go on both ways; the other country
  roads just cross. A bypass meets main roads at plain crossings.
  - *An exit's ramps belong to one road* (the user, 2026-12-28: small streets ran into the ramps of an exit). They leave the freeway and end on the main road the exit is for, and nothing else touches them. The land within 40 m* of a ramp's middle line is cleared like the freeway's own, before any street is laid: streets end or turn before it,
    and none joins the main road where the ramps end. An exit is only placed where no second main road comes within 36 m* of its ramps. They are 330 m long along the freeway, or 270 or 220 where that keeps them clear of one; otherwise the exit moves to the next main road that has room. Where a highway ends at a freeway and must have its exit,
    the other road gives way: that piece of it isn't built.
- **Where freeways meet, every turn has its way** (the user, 2026-12-28: one ran into another and stopped there, without ramps; later, ramps that didn't connect). Two that cross make a full cloverleaf: in each quarter a loop for the left turns and, outside it, a slip road for the right ones. Each of
  the eight leaves the outer lane of one freeway along it and joins the outer lane of the other along it. No ramp crosses another ramp or either freeway, so **the only crossing in it is the two freeways themselves: one bridge is enough**.
  - *One that ends at another splits wide* (the user, 2026-12-28: its two branches had joined only the near side, so there was no way from 294 north to 191 west; then a trumpet, one bridge and a loop, looked weird). Four ramps, some 800 m long, two for each direction of the other freeway, their curves mostly 240 m in radius and nowhere under 80 m (a cloverleaf's loop: 56 m). The two right turns stay on the near side. The two left turns
    leave the road's end, cross each other in the middle, swing over the other freeway and join its far lanes, all in wide S-curves. **Three bridges:** one for each left turn over the freeway, at a slant of 19–40° and so 65–130 m long, and one where they cross.
  - *None meets another at a sharp angle:* where two would meet at less than about 60°, the last 1.7 km of the one that ends swings round to come in more squarely.
  - *Room:* junctions of two freeways are at least 2.2 km apart, and no exit to another road is within 1.3 km of one.
- **Main roads** have few side streets too: from the 1950s on, one or two for each quarter mile, and the houses behind stand along a street of their own. Old grids and small towns open onto theirs at every block.
- **Crossings for Phase 17.** Where a highway crosses another road the town records it: place, both roads, angle, widths and which of the two will pass over. In this phase they cross at ground level, by the user's decision (2026-12-28). The layout is already the final one: ramps lie on the ground now and stay where they are when Phase 17 lifts one of the two roads. The town's map draws the upper road over the lower one, with a bridge's edges, from the start.
  A large metro has about five full cloverleafs, one or two splits and six main roads under a freeway near a junction, a major one about 15, six and 14 (mock-up), besides every plain crossing.
- **Flat, no traffic.** As now: curbs have no height in the physics, and vehicles are parked.

### Slice B: streets and homes of a tile

*Approved, slice B.* How steps 6 to 8 are carried out for homes. What the user sees is step 6; this is how it is made to hold by construction, where the mock-up repaired it afterwards.

- **A tile is a quarter section with a road on each side.** So no local street crosses into the next tile: it comes out on the road between, at an **opening**. Openings belong to the tile's edge, not to the tile: a random stream of the edge's own says where they are and which side uses each, from the plan alone.
  Both tiles read the same list, so they agree in any order (TOWN-21). Openings lie on common places: at every block of an old grid (100.6 m or 134.1 m apart), elsewhere one or two for each quarter mile. Two streets that face each other therefore share one opening or are more than 60 m apart (TOWN-41).
- **The streets of a tile are a graph.** A street is cut where another meets it, and both share that point, so an end lies exactly on the other street, in a turning circle or at an opening: there is no fourth kind (TOWN-38). Cutting for a freeway, leaving a street out, and joining two into one curve are steps on this graph, and none is
  taken that would cut a street off from the main roads (TOWN-04).
- **Every middle line is made of straights and arcs that run into each other,** at least 25 m in radius *(estimate: a car at walking speed takes 12)*, and a side street leaves within 30° of square.
- **By age,** from before 1950 to since 2000:
  - *Grid:* blocks of 100.6 × 134.1 m (a sixteenth and a twelfth of a mile). Now and then a street skips a block, and a row of blocks stands half a block out of line, as where two old additions meet. A street is left out only where both its ends keep three others, so no dead end comes of it.
  - *Bent rows, 1950s and 60s:* long, nearly straight streets 80 to 90 m apart that bow together, short straight streets across, hardly a dead end. What they end on differs: a street behind the main road for all of them, for some, or none, where they are joined two by two on a bend or come out themselves. Six layouts:
    - *rows* with a street behind them at one end at least;
    - *open rows*, joined two by two or in small groups at both ends;
    - *two ways*: a street from one side to the other, rows that end on it on one side and rows along it on the other;
    - *cross street*: rows on both sides of such a street;
    - *corner*: streets that go round a corner of the land one inside the other;
    - *horseshoe*: the same round the middle of one side, out and back.
  - *Ways through with loops and dead ends:* two winding streets from one side of the tile to the other, and off them on both sides streets of about 130 m that lean and bend. About six in ten pairs are joined to a loop, some run on to the other way through or out to the main road,
    a single one between two ways out mostly turns into one of them, and the rest end in circles, never two side by side. Streets on the two sides of a way through leave it by turns, so three meet there and not four.
  - *Winding, since 2000:* no street is straight for long, some end in circles. Six layouts:
    - *loop*: one street round the land, but not along its edges: every corner cut differently, one or two of them so widely that a dead end may reach into the corner outside; winding rows inside;
    - *spine*: a winding street from one side to the other, and on both sides of it loops of different size with a street or two inside;
    - *two loops*: one on either side of such a street, of different size;
    - *bends*: winding rows without a loop, joined two by two or in small groups, some ending in circles;
    - *crescent* and *long crescent*: winding streets round a corner, or the middle of a side, one inside the other.
- **A quarter is one to four neighborhoods** (the user, 2026-12-29: more variation; in the planning mock-ups "every little neighborhood … within each square was unique"). There each 40 acres had streets of their own; slice B had first given a whole quarter one pattern, and all eight quarters of two ages the same rounded ring round their edge.
  From the 1950s on a quarter is now cut in two, three or four by property lines, not always in the middle, or left whole: subdivisions of 20 to 160 acres. Each has its own layout, direction, sides, sizes and bends from its own stream, and its own way out, and is joined to the next by a street where they lie side by side.
  *No two that share more than 40 m of a side have the same layout in the same direction* (one age; pieces of land too small for a layout get the simplest that fits). The kinds are those Southworth and Owens (1993) found in American suburbs (fragmented and warped parallels, loops and lollipops); how often each comes is an estimate.
- **Between two streets side by side there is room for two rows of homes, back to back** (the user, 2026-12-29, who saw a single row with a street in front and another behind). By plan they stand 72 to 116 m apart, 86 where nothing else decides it. Nearer than 72 m the two lots no longer fit: of the homes between streets 66 m apart half had no other behind them, from 72 m on one in twenty or fewer.
  Land bends, and its streets with it, only as far as leaves them those 72 m; an opening that would squeeze or part them more is not a row's end but gets a short street to the nearest. So neither does land lie empty in the middle of a loop or a horseshoe. Side streets of the 1970s to 90s fan out: where they leave their way they may be 48 m apart.
  Round a corner that faces no main road a street turns within 90 m, because the corners of up to four neighborhoods meet there. A street that finds nothing to meet at its neighborhood's edge ends in a circle where one may stand, or turns into the street beside it.
- **Homes** are placed along both sides of each street, longest streets first, each as soon as it has room: before 1950 also along the main roads, since then with their backs to them; a front yard's depth behind the curb, at least 3.5 m from the next home and 6 m from any other curb, its lot over no other lot, and no drive over another drive or lot. Lots follow Wichita's: 43 m deep in old grids, about 36 later; by age the gap between two homes grows from 4 to 9 m.
  One lot in ten is empty, as in the mixed town.
- **Every home has a garage and a driveway** (the user, 2026-12-28), one- and two-story, of every age. (The two hand-made towns keep their garage share of 0.60, Spec 05.) A garage door is among the first parts to fail (Spec 03), so
  homes here are hit a little harder than those of the hand-made towns in the same wind.
- **Every home has a walk to its front door** (the user, 2026-12-28), 1.2 m wide: before 1950 straight to the street, beside the driveway; since then out of the door and along the wall, 1.2 m from it, to the driveway *(estimate: the usual ways)*.
- **Cars at the curb** also stand before homes with a garage, as many per home as in the mixed town (0.18).
- **Two-story homes** by age: 25, 7, 23 and 32% *(estimate: Wichita's record gives the order, 9–16%, under 1%, 9–11% and 1–3% by assessor, household surveys the level)*. With Oklahoma City's shares of homes by age that makes 22%, the sourced mean.
- **What a tile costs:** streets, lots, homes' places and sizes, trees, poles and cars in at most 6.5 ms (10 ms a km²; measured: Cost). Nothing is built for it: a home is its specification.

### A tile on a town's plan

*Approved, slice B.* The square miles above have homes on every meter. In a town, highways, shops, parks and the rest take their land first, and a tile's streets make do with what is left. How they do that without the mock-up's leftovers:

- **An old grid goes on as if nothing were there and is cut.** Streets from before 1950 were there first. Each ends squarely on a street along the edge of what is left, where that street joins two or more of them; otherwise the rules for dead ends hold (step 6).
- **Newer land gets its streets by the piece.** What is left for homes is taken apart into rectangles of 400 m pieces, the largest first. Each gets the pattern of its age to its own size, turns its back to other land, and shares a street with the rectangle beside it; one of less than 300 m gets the loop, whatever its age.
- **Every group of pieces has a way out:** onto a main road where it touches one, else through its neighbor, else as a plain street across other land. Land for homes farther than 140 m from any street gets a way in of its own.
- **Ways out to a main road lie on a scale of 67 m,** the even places for one side of the road and the odd ones for the other, or both sides share one: so two streets are one or well apart, though each tile is laid without looking at the other (TOWN-41).
- **What a cut leaves is mended on the graph,** never at the cost of anyone's way out: stubs under 60 m go; a crossing within 30 m of another, two streets that leave one at a sharp angle and two side by side within 36 m lose the lesser of them; narrow blocks are opened (step 6); crossings are squared off; a street that turns back along itself becomes one with a circle; no bend is left
  tighter than 14 m in radius.
- **Homes and lots end at the land highways keep clear,** and homes stand only on land for homes. Trees and poles of a street that runs along that land may stand up to 12 m into it, as those along any street stand beside it.
- **Half-acre lots** are 24–44 m apart along streets half as far apart again as others; in small towns and the country, whose pieces are too small for that, 44–72 m apart along ordinary ones *(estimates, for the plan's 300 homes a km²)*.
- **What is left over:** in a tile in fifty at most two streets still come closer to each other than they should, or one bends too sharply, where a highway cuts the tile badly; and a piece of land in a hundred that no road reaches stays grass (TOWN-35, TOWN-40).

**Slice B's preview,** four square miles by age, was in the app until slice C: one square mile of each age, two by two, main roads round and between them. It is a town for tests now.

### Slice A's two previews

*Slice A; both have left the app since (slices B and C).* Both answered a question before the generator existed. What they showed is kept here, since later decisions rest on it.

**A winding street** ("Winding street" in the Town control). A country road runs north to south to the haze; along the neighborhood it is a collector with curbs. A local street leaves it, bends twice one way and the other, and ends in a turning circle.
- About 30 houses stand along it as lots do in suburbs since the 1970s: their middle 20.5 m from the street's, as in the mixed town, facing it within the few degrees houses are turned there, no wall nearer than 7.5 m to a curb (a car's room on every drive), and at least 4.6 m between two houses *(estimate: two side yards of 7.5 ft)*. Lots on the outside of a bend and round the circle widen toward the back.
- Each house comes from today's house generator (`randomHouseSpec`, `twoStorySpec`): same sizes, classes, shares and colors. Garages, driveways, walks, trees, poles and parked cars follow the rules of Specs 05, 15 and 23, turned to the street.
- Everything in it is real: the storm crosses it, houses come apart, poles and trees fall, cars move. It stands on lawn, with farmland round it.

**A city to the horizon** ("City all round (look only)" under Display). The mixed town is repeated on every side of itself, out to 12 km round the camera: there a house is one pixel wide. Beyond, the ground has the city's color (REND-50).
**Haze doesn't end it** *(found in slice A; this spec had counted on it)*: haze is complete at 12 km only with the storm off. With the storm on, which is how the app opens, it runs from 6 to 150 km. It has the density of a major metro (519 homes a km²; Dallas–Fort Worth has 513), so what it costs to draw is what the largest type will cost.
- It repeats by whole blocks, 2,600 m west to east and 2,530 m north to south, so that streets meet, and is cut into tiles of a third of that (867 × 843 m; the real ones will be 805 m). A tile is drawn only where it is in view and nearer than those 12 km. Tiles near the camera are drawn as the town itself is, by cells of a third of a tile, so that what is out of view or far enough for simple shapes isn't drawn in full; parked cars have their simple shape throughout. Beyond the distance at which the town takes its simple shapes (REND-45), 2.8 km at 1080 pixels, everything is a simple shape, nine tiles in one piece (Spec 06, decision 31).
- Each tile holds its own data, though they repeat, so that memory is measured as a city without repeats would need it.
- The storm doesn't touch it: it has no physics, no damage and no effect on the wind, and the panel says so.

### Slice D: sites, lots, the small town and the country

*Approved, slice D.* What stands on land that isn't for homes, and how it reaches the storm.

- **A site is planned whole:** one piece of land with its buildings, its lot, its ways in and its lawn, as a rectangle with its front to a road. The order is building → floor area → stalls → land, so a lot is never what was left over. A site is laid out on paper first, along straight axes of its own, and then turned to its road; nothing in it knows the angle.
  Kinds: large store, small shops, a block of old main street, apartment court, shed with a truck court, small works, church, school, fire station, town hall with the police, mobile home park, farmstead. A site lies whole in one tile, so that it joins, is drawn and is left as one.
- **No two alike** (the user, 2026-12-29: "a decent amount of variety", not "cookie cutter"). Each kind has several layouts, and each site draws its own sizes, islands, trees and the side things are on (TOWN-57):

  | Kind | Layouts |
  |---|---|
  | Large store | 5 to 7 double rows; with a small shop in the corner by the road, or without |
  | Small shops | a row behind its lot, with one way in or two, or with a wing along the side; or end-on to the road with the lot beside it, one shop or two |
  | Old main street | old brick shops without steel (Spec 22 v1.26, "Old brick buildings"; the user, 2026-12-30) of one to three stories, 9 to 18 m wide, wall to wall at the sidewalk; three in four weakly built, the rest standard; their lot behind, by a drive between two of them with a walk beside it |
  | Apartments | a ring drive with buildings all round; buildings on one to three sides of an open lot; pairs of buildings in rows with a lot between |
  | Sheds | docks at the side; docks behind |
  | Small works | one or two metal buildings round a paved yard |
  | Church | steeple or long side to the road; lot beside or behind |
  | School | the staff's row between road and lane, or a lot beside the school; the buses stand at its doors |
  | Fire station | two or three engines' doors on an apron of their own, the crew's cars beside |
  | Town hall, police | old brick too, with ordinary windows, one or two stories behind a lawn, the lot beside |
  | Mobile home park | one to four lanes back from the road between two that cross them, homes with their ends to the lanes on both sides; one way in, not always in the middle. Beside each home a place for its car, three steps up to its door between the two |
  | Farmstead | the house looks to the road or to its lane; the yard behind it with a barn or two; bins along the lane or the yard |

- **People walk, too** (the user, 2026-12-29). A concrete walk leads from where the cars stand to every building's front, with a path to the doors. **No walk goes on to nowhere** (the user, 2026-12-30): one along the heads of stalls ends with the last stall, and any other at a door, another walk, a street or the pavement it crosses to. Every path ends at a door that can be seen, in the wall between two windows (Spec 22 v1.24); the path goes where the door found room. On a ring court's lawn stands a **clubhouse** with a path from the way in to its door and a **pool** behind it, 12.2 × 6.1 m in a deck 3 m wide; where homes are needed there instead, they stand there. The pool has no fence, since nothing in the town could break one and it would stand unhurt in the wreckage.
- **No lane leads nowhere** (the user, 2026-12-29). A lane goes on to a street or another lane of its own lot, or ends at a curb. A dead end is at most 45.7 m long (150 ft, International Fire Code 503.2.5).
- **Trucks fit** (the user, 2026-12-29). They have a way in of their own, 11 m wide, and a concrete court where a tractor with a 53 ft trailer can drive past the docks, back up to any of them and drive out forward (AASHTO's WB-67; TOWN-56). Docks stand side by side at the end where trucks come in, so that there are 36 m to go past the last one. A large store has two docks and two places for trailers behind it.
- **Sites come before homes.** A small town places all of them once, together, from its plan, before any tile is laid out, so the order in which tiles are made changes nothing: first main street's blocks, from the middle of town outward, with the town hall, the fire station and newer shops after them; then every piece of land with a purpose (stores, works, apartments, parks, the school); then shops on old blocks beside main roads; then churches. Each stands where its whole
  rectangle is clear of roads, of land highways keep clear and of other sites, and the room left between those of a row is evened out; homes, trees, poles and driveways keep off them. What fits nowhere at its size tries a smaller one, so that no zoned land stays empty (TOWN-35).
- **A lot is made of straight strips** (pads): plain asphalt, concrete or gravel, painted stalls, and islands, each a rectangle at any angle. They are entries of the list that driveways are in, eight numbers each, told apart by a negative half-width. So the lookup, the paved share of the ground, the sending to other threads and the shader's textures stay as they are, and what is drawn is what the sim uses (TOWN-52).
  *Plain strips of one lot don't overlap*, so their shares add up; stalls and islands lie on top of them. A row of stalls is one entry, however long: its lines are every 2.74 m along it.
- **Ways in** are wide driveways, 7.3 m (11 m for trucks, a fire station's as wide as its doors) and flared, from the lot's edge to the curb, square to the road. They are of what the lot is where they meet it, asphalt or concrete, in the same shade and with no seam (the user, 2026-12-30: a concrete apron between two stretches of asphalt looked wrong). They run on over the gutter to the street's asphalt, and gutter and curb stop on both sides of them: across an asphalt one the pale gutter looked like a curb to drive over (the user, 2026-12-30). A home's driveway is concrete as the gutter is, with the curb cut.
- **Typed buildings join and leave with their tile,** as homes do, but are built at once when it joins: there are at most a few dozen to a tile, and a storm breaks most of those it reaches. They stay open when the tile is left behind. Their numbers have a range of their own (Spec 08), so homes that join later move none.
- **Their roughness is there before they are,** like the homes': a tile's sums count them as laid out, and what the storm did to them is laid over that (Spec 17).
- **The small town.** Its highway is its main street: there it is 12.2 m between curbs, with cars along both, and has a curb and rounded corners at every side street. *Old middle:* at least four blocks of shops wall to wall at the edge of the walk, one more for each 260 homes, their lots behind them off the side street. *Beside it:* the town hall with the police (the user, 2026-12-29), the fire station, shops of the years since on shallow strips.
  *Land of its own:* a large store, apartment courts, sheds and works along the highway, the school, one or two mobile home parks at the edge. *On corners of the old grid:* churches, one to 500 people at 2.5 people a home, 300 m or more apart. Homes fill the rest, behind main street too, and keep off what stands there.
  One school to a town of this size *(estimate: Oklahoma's towns of 1,000 to 5,000 people mostly have one school site with all grades, or two, and more churches than that)*.
- **Ways out onto a main road** keep 61 m from the next lot's where there is room; main street's blocks are too short for it.
- **Farmsteads.** One quarter section in four has one, where it is open land with nothing built up beside it and a country road along it: a farm for every 1.9 to 3.3 km². A house set back 18 to 32 m, two stories more often than not; a **gravel** lane 4.9 m wide past it to a gravel yard; a barn or a machine shed behind the yard, often a second beside it, each with its large door to the yard; up to five bins; on one farm in twelve a tower silo behind a timber barn; a windbreak of two rows of trees on the north and west, open toward the road.
  Its piece of land (201 m square) is grass, not a field. The house is a home like any other and joins the storm with its tile. Barns, bins and silos are buildings of Spec 25, which says what each of them is; they join with their tile and are rated in the report. Round the larger towns farms come with those towns.
- **The country.** The hamlet at the crossing has 24 to 60 homes on an old grid, one church, and a shop or two with their lots on the corners where its main roads cross, no two within 70 m and none farther than 260 m from the crossing *(look)*. Main street, works, apartments and a school are for towns.
- **Trees between the fields** round small towns and on rural maps (Spec 15's shelterbelts and groves). Rows run along the edges of the 201 m fields, 4 m beside the line, a tree every 6 m with one in eight missing, and stop short of the corners. None stands along a road, on a farm's land or on land a highway keeps clear.
  Their share is the hand-made towns', raised for the lines that roads take. A tile without a farm may have a grove of 20 to 60 trees. Country round the larger towns comes with those towns.

### Parking

The user asked for it on 2026-12-28: apartments, shops, offices, industry and the rest need places for their cars. **Room for cars is part of the lot:** it is set aside together with the building, before either is placed, so a car park is never what happens to be left over.
Stalls and aisles are Spec 05's: 2.74 × 5.49 m off 7.32 m aisles, so two rows and their aisle are 18.3 m deep, and a car takes about 28 m² of the lot with the ends of its rows. How many of them are taken, by what, is Spec 23's.

| | Stalls | Where |
|---|---|---|
| Shops since 1950 | 4.3 per 100 m² of floor; supermarkets and large stores 5.1 | **between the shop and the main road,** in rows that lead to the doors, between a lane along the doors and one by the road. The strip is 151 m deep with the trucks' court behind the store, so its lot grows sideways: it's wider than the store, with rows beside it too. Small shops at the road stand in the same field |
| Old main streets, shops from before 1950 | the 4.3, less the 45 or so that stand at the curb round a block, at least a dozen; never more than one double row a block. About 16 beside a row of old shops | in the middle of the block behind the shops, from one street in as far as they need, or **beside the first shop of a row.** The shops come first, then the lot: **no old shop stands alone on empty land, and none beside a car park made for ten** (the user, 2026-12-28) |
| Offices | 3.7 per 100 m² (3.0 in large ones) | behind, in rows across the building's whole width, with the drive past one side; its front keeps a lawn |
| Newer apartments | 1.5 a home | rows on both sides of the drive that goes round, between drive and buildings, and none farther than 60 m from its building |
| Apartments on old blocks | 1.5 a home, at most what fits | behind the buildings, with one drive in |
| Mobile homes | a car's place beside each home | on its lane, as now |
| Industry | 1 per 93 m² for the first 1,900 m², then 1 per 460; works that make things 2 and 1 per 93 | cars in front or at one side, by the street. **Trucks have a court of their own** behind or at the other side: 40 m clear before the docks, 56 m with a row of parked trailers, one dock per 930 m² |
| Schools | 1 for every 10 seats, 1 for every 4 in a high school (1 per 48 m² of its floor) | **at the building, never out by the road** (the user, 2026-12-28): both sides of the drive's end, in front of the doors; without a drive, along the building from the nearest street. No school stands where no street reaches |
| Churches | 1 per 12 m² of the hall *(estimate, about one for four seats)* | beside it, or behind it by a drive past its side |
| Fire station | 1 per 45 m² *(estimate: a crew of volunteers)* | beside it, apart from the engines' apron |
| Town hall, police | as offices | beside it |
| Hospital | 2.2 per 100 m² of all its floor *(estimate)* | beside it |
| Mall | 3.4 per 100 m² of all its floor (4.3 of what is let, as in the mixed town, Spec 05) | all round it |
| Downtown | what fits in 15–25% of its land | in the middle of blocks behind the buildings, as in the mixed town, and a few whole small lots toward its edge. **No fields of cars.** High-rises' own garages come with that building type (Phase 18's list) |

- **Every lot can be driven.** Each stall lies on an aisle and each aisle leads to the lot's way in from its street. On a main road, no two ways in are nearer each other than TxDOT allows, 61 m at 30 mph, 93 at 40, 110 at 45 and 130 at 50 or more, except along strips from before 1950: lots at least 66 m wide have one each, narrower neighbors share. None opens on a freeway or its ramps, and a shop's not on a neighborhood's street.
- **At any angle.** A lot lies square to its building and its stalls are whole, wherever the street points. A strip of lawn, 3 m or wider, stays between it and the street. No tree stands on it (the user, 2026-12-22).
- **What it does in the storm** is what lots do now: smoother ground than any building's (Spec 17), and parked vehicles that can be moved (Spec 23). A shop's field is open to the wind on the main road's side.

### Beyond the outline

- **Farmland** with country roads, farmsteads (Slice D), shelterbelts and groves (Slice D, Spec 15), its fields lined up with the section lines.
- **No cut sides.** Every city ends in its own outline, so none is cut off by a map's edge.

### Where town meets country

(Slice D2; shown to the user on small town 1 first, then in all seven towns, and approved by look on 2026-12-30.) The land is cut up by who keeps it, not by the plan's cells. Each tile has a **map of its ground**: 192 × 192 points, 4.19 m each, one byte a point, from the plan and the tile's own number alone (TOWN-21). A byte says what grows there, its shade, which way its rows run, and whether wheat turns or hay is cut.

- **Kinds of ground:** mowed grass, rough grass, pasture, hay, wheat, young rows (corn, soybeans, sorghum), bare soil. Season: the second half of May.
- **Fields.** A quarter section is cut in halves, thirds and odd shares until each piece is small enough: 3 to 12 ha within 260 m of built-up land, 8 to 33 ha within 750 m, 16 to 65 ha beyond. On about a fifth of a town's surroundings the next larger size comes right up to it, as at a new subdivision. Near town more is rough grass and pasture; beyond, crops have 42 to 78% of the land, a share of each town's own. Strips of uncut grass lie along six in ten of the lines between fields.
- **Creeks** wind across country some 2.3 km apart, with side branches: a band of uncut grass, 18 to 52 m wide, with trees. The water isn't drawn. Land a creek cuts up is mostly grazed. Grassed waterways curve through some of the cropland. Both end at built-up land.
- **In town.** Lots, sites and the strips along streets are mowed, each lot in its own shade; so are parks, schools, apartment and mobile home grounds. Industrial land is rough. A large lot's owner keeps the land round the yard mowed, rough or grazed. What is left between lots is mowed or rough where it is a corner, and belongs to the next field where it meets open land. Of a farmstead's land only the yard is mowed. Roadsides in the country are rough grass.
- **Trees** stand in rows along lines between fields (more often by pasture and near town), along creeks, in a few groves and in parks, never on a mowed lot of someone else's, a road's strip or land a highway keeps clear. They replace the rows along the plan's cells (TOWN-59), and there are fewer: 150 to 235 a km² of open country, where the plan's rows had 275 to 295.
- **Drawing.** Colors are lightness, colorfulness and hue a kind, from the aerial photographs, before the storm's light. Within 2.2 to 3 km they are drawn from the 4 m points, out to 12 km from their means over 17 m, then by the plan's cells. Patches, machine passes and crop rows are drawn over them and fade where a pixel is larger.
- **Idle city land.** Where shops, works, downtown or apartments stand on the plan and nothing is built (yet), the land lies in lots of up to 250 m, mostly rough or mowed *(estimate)*.
- **The two hand-made towns** (the user, 2026-12-30) get the same yards and fields as a picture only: their roughness, trees, houses, streets and ground marks stay as they are to the last bit (TOWN-15), and the sim goes on treating
  their open country as one kind of farmland, as it did when a pattern was painted on it. Their fields are cut from blocks of a kilometer along the rows of trees that stand there. What is left of the town's square beside the last blocks is grass to the sim and drawn as
  pasture. Laid out once by a thread of its own, in about a second. The labs keep the old patterns.

- **One answer** (TOWN-61). The picture, the roughness and the ground's marks all ask the tile's map what covers a place; pavement lies over it, as before. What each kind is to the wind (Spec 17) and how the wind marks it (Spec 19):

  | Kind | z₀ (m) | Marks as |
  |---|---|---|
  | mowed grass (lawn) | 0.008, as before | turf: pushed over |
  | pasture | 0.02 | turf |
  | rough grass, hay | 0.04 | crop: lodged, snapped |
  | wheat, in ear | 0.08 | crop |
  | young rows | 0.015 | soil with little on it: only scoured |
  | bare soil | 0.005 | the same |

  z₀ is about a tenth of the plants' height *(estimate)*, within the published classes (WMO No. 8: bare soil 0.005 m, open grass 0.03, low crops 0.10). Over open country they come to 0.02 to 0.03 m, the farmland of the hand-made towns (0.03). A 20 m cell of the roughness takes the mean ln z₀ of the ground in it, by area.
- **What it can meet:** *homes, sites and lots* cover their own, then *streets* and their strips; *a tile's neighbor*: each cell of the roughness adds up what both have in it; *the edge of the plan*: farmland beyond it; *a farmstead*: grass, its yard gravel; *the moving window* and *tiles left behind*: the map is worked out again from the plan, the same; *debris and trees that come down* mark it as before; *the detail zone and the lab* have their own ground; *a saved storm* is run again from the town's number, so one saved before v0.48 over a generated town differs slightly.

*Cost:* see Cost.

### Names

Each town has a seeded name and population, and every road has a name. Grids get numbered streets one way and trees, presidents or local words the other; suburbs get a theme each, with
Court, Lane, Drive and Circle by shape; country roads and highways get numbers. Numbers and tree names are the commonest in the Census Bureau's list of US street names (Second, Third,
First, Fourth; Main is seventh). Highway numbers are ones no real road of that kind has, and the towns hit by well-known tornadoes aren't used as names. The storm report uses the names
(Spec 16): "near Oak Street and 3rd Avenue, 1.2 km WSW of the town center".
**Each name once** (the user, 2026-12-28: a metro had two towns of the same name). No two towns of a metro share a name, and as long as there are enough beginnings they don't start alike either. A mile road's name is its own in the whole city; the farthest out are county roads with numbers. Each town of a metro
counts and names its old streets from its own center, so two suburbs can both have an Oak Street, as real ones do, but one town can't have two.
**How it is done** (slice D). Every name follows from the town's number, its plan and a tile's own streets, so nothing hangs on which tile was named first.
- *Old grid:* a street has the name of the line it lies on, right across the town and also beyond a gap in it. One direction counts from the town's first block (1st, 2nd …), the other has trees, presidents and states, the commonest near the middle. A street half a block out of line is a Place ("3rd Place").
- *Newer neighborhoods:* each tile has a theme (birds, horses, grasses …) and 32 names of its own from it, a first and a second word ("Quail Hollow"). A street that ends in a circle is a Court, one that comes back a Circle, one under 230 m a Lane, a longer one a Drive, a straight one of the 1950s and 60s a Street.
- *Main roads:* the highway through a small town is Main Street; where a second one crosses it in town, that one is Broadway. A mile or half-mile road has its own name where it runs beside built-up land and is a county road with a number outside, even ones east and west, odd ones north and south.
- *Highways:* "US Highway 364", "Interstate 151". A number that a real one has or had is replaced by the next one free.
- *Towns:* a beginning and an end ("Larkfield"), never one of a list of real places that tornadoes made known. People: 2.5 a home.

### The town's number, and the storm's path

- **The town has its own number,** apart from the storm's seed. The same storm can cross many towns, and many storms the same town. A type and a number give the same town on every machine.
- **Small town and medium city: the tornado starts in the fields,** just outside the outline, and heads across the town. Today the middle of its path lies on the town's center (INST-24). New rule: the path's line still
  passes through the town's middle, but if half its length is less than the distance from there to the outline, the start moves back to just outside it. A weak tornado then dies in the suburbs, as most do.
  *As built (slices D and F):* 250 m outside the last built-up land within 150 m of the line, for small towns, rural maps and medium cities.
- **Metros: it touches down inside.** An EF4 wedge's path is 5.6 km long and the city is 27–76 km across, so a storm crosses only a small part of it, as real ones do. Unless told otherwise it goes from the suburbs toward a denser part.
- **Choosing where: a small map of the town** (the user's decision), opened from the Town control. It is drawn from the plan alone, so it shows a whole metro at once: outline, density, highways and main roads, centers and district names, and a
  scale bar. The tornado's path lies on it at its true length and damage width for the preset, speed and direction set.
  - *Dragging the path moves it. Pulling an end makes it longer or shorter,* and turns it; the other end stays where it is, and the Direction control follows. On a phone it works by touch.
  - *Dragging the map, or sliding two fingers on a trackpad, only moves it* (the user, 2026-12-28). It zooms with its buttons, plus and minus, or a clear pinch; a gesture stays what it began as.
  - *A longer path is a longer life at full strength.* Forward speed, forming and dying stay the preset's, so the storm is as strong as before and only goes on for longer. The limit is 20 km (the user, 2026-12-29): 42 minutes for an EF0 at 8 m/s,
    22 for an EF4 wedge and 20 for an EF5. The map shows the length and the time. Fast-forward
    asked for 4× holds 1.5–1.7× with a violent tornado's core in the mixed town (Spec 08 v1.28), so an EF4 wedge's longest run takes about 14 minutes across a dense city, less over open country, and then the last debris comes down.
  - *It opens with a good path set:* in the fields and across the town for small towns and medium cities, from the suburbs toward a denser part for metros. Its length is the preset's own (3.8–6.6 km), so that nobody waits 20 minutes and more without choosing to. **Reset** brings that path back.
  - *It may lie anywhere,* fields included. The map names the districts it crosses and the number of homes in its way, from the plan.
  - *Letting go starts the storm over at the new place.* While a storm runs, the map shows where it is.
  - A saved storm keeps the place with the town's type and number. Moving the path changes nothing in the town: every tile is as it was, only its distance from the world's origin differs.
- **The map's colors** (the user, 2026-12-28: too many were alike). Seven kinds of land, not more: homes (mobile homes among them), apartments, downtown, shops and low offices, industry, park or school, open land. Every pair differs by at least 13 in OKLab (×100), and by 8 as color-blind readers
  see it; the key marks the kind under the pointer. Highways are blue and dark gray, so no line has the color of the land it crosses.
- **Downtown stands out** (the user, 2026-12-28: "very clear where the heavy downtown area will be"): the darkest color, an outline, and a sign beside it, clear of the path, with its name, how many high-rises it has and how tall they are. The sign and outline stay in every coloring. Close up each building shows its stories.

### Slice F: the map

- **A place of the path's own.** A town is planned round its middle, and everything in it has a place in *the town's coordinates*: m east and south of the tile corner nearest to that middle. Until the path is moved those are the world's too. Moved, the world's origin goes with it in steps of 12 tiles (9.66 km):
  the step nearest to the path's middle. So it follows from the path's place alone, a path of the longest length ends 17 km from it at most (Cost, *Far from the origin*), and a short drag redraws nothing. The town's id says which step, `medium:7@1,0`; with none it is `medium:7`. Every thread reads it there, so nothing can stay behind at the old place.
- **What a path is:** its middle and the Direction, and its length by forward speed × (forming + full strength + dying). The middle is halfway between where the tornado starts and where it goes out, the turn to the left of its last minute (Spec 11) included. Direction and presets keep the middle. A preset brings its own length, unless
  an end was pulled: that length stays, as the time at full strength it takes at the new speed.
- **Pulling an end** solves for the Direction (to 0.1°) and the time at full strength (to 1 s) with which the storm runs from the one end to the other, its last turn included. From 2 km to 20 km; no less time at full strength than 5 s. The sliders keep to the 20 km as well: a longer one is cut back when it is let go.
- **Its damage width** is worked out, not measured: the wind of Spec 01 in its storm (Spec 11), held still at ten moments of its life, at 10 m over open ground, as the report's swath takes it (Spec 16); the edge on each side is where 65 mph is still reached. The two sides differ: the right one is wider by the forward speed and the rear-flank surge.
- **Who draws it.** A thread of the map's own makes the plan while the map is open, and sends the page land, roads, centers and names once, and streets and buildings of the tiles in view when one looks close. It ends with the map, so its memory does too. The page draws the land and roads again only when the view changes, and the path over them.
- **What it says under the picture:** length and time on the ground; about how many homes lie within the damage width, from the plan's homes a km²; the parts of town it crosses, by the plan's older towns in a metro and by the side of the middle in the others.
- **Hand-made towns have no map:** they have no plan, and lie whole in the opening view.
- **The camera** goes along: after the path was moved or another town was chosen it takes the start view again; and where the tornado starts farther than 4 km from the world's middle or nearer than 1.5, that view stands 2.8 km down the path, looking back at where the tornado comes from (Spec 06, REND-17).
- **Beside the picture.** From 900 px of width on the map takes the left 42% of the window (360 to 720 px) and the view with its instruments the rest, so one sees both. On anything narrower it covers the page until it is closed.
- **Downtown of a medium city:** the four 400 m pieces round its middle, with 4 to 7 high-rises, at least one on each piece and at most one to a block, the tallest near the middle. The plan gives each a place, a footprint and its stories (step 5); the buildings come with their blocks later in this slice.

### Slice F: downtown blocks and shops along main roads

*Approved, slice F.* What fills a medium city's downtown and the land for shops along its main roads. Both are sites as in slice D, laid out a tile at a time from the plan and the tile's own number alone: a city has hundreds of tiles, and only those the storm or the camera comes near are ever laid out.

- **Each city's downtown has an outline of its own** (the user, 2026-12-30: "Yes, vary it"), by whole blocks of the old grid. A block counts as farther out or nearer than it lies: by two broad waves round the middle, drawn by city; by a share of its own, which makes the edge uneven; and nearer along the main roads out of the middle, each by an amount of its own, so that downtown
  reaches out along them. From the four blocks round the middle it grows by the nearest block beside it until it has the city's number, 22 to 32 *(estimates, look; the user, 2026-12-30, of 48 and of 37 to 60 blocks filled more tightly: "either too big or too dense for a medium-sized city")*; a block that hangs on by one side alone is left out again. It takes land for homes, apartments and old shops, never a park, a school or a store's land. The plan's pieces of land stay as they are: homes and people are counted by those.
- **It thins out from the center** (the user, 2026-12-30: "it can become a little less dense from the center outward"). How far out a block counts, 0 at the middle and 1 at downtown's edge, sets how tall its buildings are, how many of them are offices, and how much of its rows is open. Of the old blocks right beside it, on the plan's old main streets (step 5) or on land the outline leaves of what was set aside for downtown, 30% *(estimate)* have shops and offices from curb to curb too, looser still, up to 2. **None stands by itself among houses** (the user, 2026-12-30: "I don't like this random plot of downtown out in the middle of the neighborhood"): old houses stand on all others.
- **Between those blocks and the neighborhoods lies a mixed belt,** three blocks wide (the user, 2026-12-30: "the transition is a bit harsh going out to the neighborhoods"). Along the long sides of its blocks and along the main roads single small shops and offices stand on old lots of their own, houses between them: one block out 55% of the lots drawn along a street are theirs, two blocks out 30%, three blocks out 12% *(estimates, look)*.
  Such a lot is 32 to 48 m wide and no deeper than half a block (40 m): a building of 150 to 600 m² floor behind a strip of lawn, old brick of one or two stories (half of them), a newer shop of one, or an office of two; beside it its cars, in a single row along a lane where that is enough, else in one on both sides; behind it a yard with trees like the houses' round it. What is left over at a block's end, too little for a house, goes between, so that a shop there stands on the corner. Buildings cover 54% of the land by the middle and 40% at downtown's edge; counting every floor 2.3 and 0.7 times the land *(measured, 20 cities)*.
- **The streets along all these blocks** are 12.2 m between curbs: two lanes and cars at both curbs, as on a small town's main street. Every block of the old grid is there (no street left out, no row of blocks out of line), corners are rounded at 4.6 m (NACTO's *Urban Street Design Guide*: 10 to 15 ft in cities), and power lines lie underground, so no poles stand there.
- **A block is one site,** from curb to curb, with a 4 m sidewalk on all four sides and buildings on all four, their fronts to their streets, by the middle wall to wall:
  - *Along its two long sides* rows of buildings 18 to 30 m deep. Where the plan has a high-rise (Slice F: the map) it stands at the very corner the plan names, with its footprint and stories, and the row goes on beside it.
  - *Across its short sides* one or two narrow shops beside the drive, so that nobody sees the cars from the street; farther out more and more of these ends stay open: grass there, with a tree where it has room and a walk along the lane.
  - *In the middle* a lane from one side street through to the other, or to a curb no more than 45.7 m in, with stalls along both sides wherever the buildings leave room. The ground between the stalls and the back walls is paved for walking.
- **What stands there** changes with the distance from the city's middle: next to it one building in six has 5 or 6 stories, nearly half are offices, mostly of 3 or 4 (Spec 22's low-rise), and the rest old brick shops of 2 or 3; at downtown's edge three in four are old brick, mostly of one story *(estimates, from the skylines and the shares of building ages under Published data)*. None but the plan's high-rises has 7 stories or more.
- **What opens in a row** *(shares are estimates; at the middle, at downtown's edge, in the loosest blocks round it)*. At most one of the first two each a row, and neither beside a high-rise:
  - *A small lot* (Parking), one double row of stalls wide, open to the street and to the lane behind: 0, 40 and 50% of the rows, none within 120 m of the city's middle.
  - *A green* with a row of trees and a walk through to the lot behind: 10, 65 and 85%, 12 m wide or more, up to 16, 26 and 30 m. No trees stand along the curbs: the smallest needs 3.4 m to a wall for its roots, and a 4 m sidewalk has 2.4 left *(measured)*.
  - *A side yard* between two buildings: 0, 75 and 95% of the walls that would touch, 3 m wide or more, up to 5, 16 and 20 m. The narrow ones are paved ways through to the lot, the others grass.
- **Shops since 1950 along a main road:** a piece of land for shops is 402 m square and lies at a corner of its tile. Along the busier of its roads goes a strip 151 m deep, room for large stores with their trucks' court, along the other one 82 m deep: rows of shops, small shops on their own, and offices. What lies behind them belongs to the neighborhood *(with the whole city, later in this slice)*. A large store comes first, then what still fits, a mixture drawn anew for each piece.
- **Offices:** a low-rise of 1,000 to 2,600 m² with 2 or 3 stories behind a lawn, its cars behind it, by a drive past one side with a walk beside it.

### Slice F: apartments, works and mobile home parks

*Approved, slice F.* What fills the rest of a medium city's land with a purpose, by the layouts of slice D and four new ones. Everything here has a way out of its own onto a main road or an old block's street, never through a newer neighborhood.

- **Apartments on old blocks** (pieces set aside for them near the middle): one building after another along the long sides of the blocks and along the main roads, each on a lot of its own, with the houses that are still there between them. 70% *(estimate)* of the lots drawn along a street are theirs. What stands there:
  - half of them a *walk-up*: 620 to 1,600 m² of floor in 2 or 3 stories, long side to the street behind 3 to 5 m of lawn, 22 to 42 m wide, its cars behind it by a drive past one side;
  - a third a *small one* of a few homes with its cars beside it;
  - the rest two or three buildings round a lot, as in small towns.
  With the houses that makes 1,950 homes a km² where the plan counts 2,200 *(measured)*.
  **Half of the first two kinds are old brick with flat roofs** (the user, 2026-12-30, who couldn't find the apartments from the air: wooden ones have the houses' roofs and colors): Spec 22's old brick building with ordinary windows, a walk-up of 20 to 32 m with its long side to the street, a small one of 10 to 14 m with its narrow end to it, both of 2 or 3 stories.
- **Newer apartments** stand in courts along both main roads of their piece, a large one with a drive right round it (146 to 188 m wide, 128 to 172 deep) where there is room, else smaller ones. In a deep court a second row of buildings stands on the lawn inside; the path across ends at the walk along the inner fronts, not at a back wall.
- **Mobile home parks** lie along the quieter road of their piece, 205 to 260 m deep, their lanes 40 m from every main road (TOWN-39).
- **Works** have a street of their own, for a piece of land 402 m square is far deeper than a lot. It leaves the quieter of the two main roads, 272 to 292 m from the middle of the busier one: room there for a shed with its trucks' court, and for one more along the street. It runs straight to a turning circle, or beside the old grid to that *(v0.59)*; where the next piece is for works too it goes through to the next main road. It is across from another street or 60 m from it, keeps off highways' land, is as wide as a collector, 
  has the wide corners of main roads for trucks, and no trees, houses or parked cars.
  Along the busier road three lots in five *(estimate)* have a large shed, along the street two in five; one in six *(estimate)* has a trucks' yard, one in six is still empty, and the rest have small works. Buildings cover 13% of the land *(measured, cities 1 and 4; around Wichita light industry covers 15 to 24% of its lots, Published data, and here the empty lots and the street count too)*.
  A *trucks' yard* has a small building by the road; past it a drive leads to rows of trailers on both sides of a lane 23 m wide, with room to turn at its end.
- **Their streets' names** are of their own kind: Foundry Drive, Commerce Parkway. Each once in a city.

### Slice F: schools, hospitals, the mall and churches

*Approved, slice F.* What a medium city's people need, chosen from the plan alone and by its number of residents (2.5 to a home). Nothing of the plan changes for them: schools stand in parks, whose fields are theirs too; hospitals and the mall on land for shops.

- **Schools:** one for 2,900 residents (Published data: 2,200 to 3,500), nearly one in five a high school. Each is in the park farthest from the schools there are, so that every part of the city has one, by the quieter of the park's roads. An elementary or middle school is slice D's; a *high school* has Spec 22's four
  parts, its buses at the doors on a lane from the road, and beside it a lot of two to four double rows between a lane at their front and one at their back.
- **Hospitals:** one for 50,000 residents *(Published data: 25,000 to 45,000 to a general hospital, but this one has 6 to 8 stories)*, the first about 1.1 km from the middle, a second about 5 km from the first. Each stands along the busier road of its corner, its doors on a lane along its two front wings, its lot beside it: 330 to 480 stalls.
- **The mall:** on a corner of two main roads, rather a new one and a busy one. The building's cross lies in the middle of its lot, with a walk round its walls and rows leading away from the road on all four sides, broken off a lane's width from the walls. About 1,900 stalls, 300 to 350 m square, three ways in.
- **Churches:** one with a building of its own for 870 residents *(estimate: Published data's one for 580, of which a third meet in shops, schools and halls)*, as far apart as they can be: among the houses of old blocks, between shops on a corner's quieter road, and on open land beside neighborhoods.
- **Fire stations:** one for 13,000 residents *(estimate: 10,000 to 15,000 in cities)*, spread the same way, the first near downtown. **The town hall** with the police stands on one of the old blocks beside downtown.
- **Behind a corner's shops a street of its own** *(v0.59)* leads in from the road without the large store, as into land for works: 236 to 254 m from the middle of the busier road. On both sides of it are offices (over half the lots), rows of shops behind their cars and small shops or offices on their own; one lot in twelve is still empty
  *(shares are estimates)*. No apartments and no works: the map calls this land shops and low offices, and what stands there says so too (the user, 2026-12-31). Its names are Medical Drive, Plaza Way.
- **In the old parts the grid runs on** *(v0.59, the user, 2026-12-31: a dead end a few meters from another street)*. Land for shops with streets of before 1950 round it has those streets itself: twelve blocks to a piece, along the main roads shops and offices as anywhere, along both sides of the long streets offices and rows of shops whose lots go from street to street, and small ones back to back. A
  hospital or the mall needs its piece whole and takes newer land. A street into works beside the old grid leaves its road on one of the grid's lines where one is within 12 m, and runs on to the street along the far side of its land instead of ending 34 m before it.
- In cities 1 to 10 the lots on land for shops cover 40 to 46% of the newer pieces and 49 to 56% of the old ones that no highway cuts *(measured; the rest is streets, strips and the grass between lots, which is mostly mowed)*. No turning circle is within 60 m of a street it doesn't end.

### Slice F: ball fields

*Approved, slice F (the user, 2026-12-31: "I like the idea of adding ball fields").* What is left of a school's park has its playing fields, by the rules' sizes:

| Field | Size | Where | Source |
|---|---|---|---|
| Football | 109.7 × 48.8 m with its end zones, a line every 5 yards | high schools, inside the track | NFHS football rules: 360 × 160 ft |
| Running track | 400 m: straights of 84.39 m, inner radius 36.5 m, eight lanes of 1.22 m; two of three red *(estimate)*, the rest black | high schools | World Athletics, 400 m standard track |
| Baseball | bases 27.4 m apart, bare soil 29.0 m round the pitcher's plate, fence at 94 m | high schools | NFHS baseball rule 1-2: 90 ft, 95 ft, at least 300 ft |
| Softball | bases 18.3 m apart, the infield all bare to 18.3 m round the pitcher's plate, fence at 61 m | every school | NFHS softball rule 1: 60 ft, 60 ft, 185 to 235 ft |
| Soccer | 100 × 59.4 m; for younger players 73 × 46 m | high schools; the others | NFHS: 100 to 120 × 55 to 80 yd; US Youth Soccer for 11 and 12 years |

- They are placed one after another, the largest first, each as near the school as there is still room, 9 m from the next and from lots, 12 m from a curb; long ones run north and south where there is room, so that nobody plays into the sun. What finds no room is left out. The park's trees keep off them.
- **They are marks on the ground, not things.** Soil and lines are drawn with the lots, in the ground's own material; to the physics they are the park's mowed grass. The track is paved like a lot. Nothing stands there that wind could take: goal posts, backstops, bleachers and lights are left out.

## Interface

Proposal; the names may change in slice A.

```ts
// src/core/terrain/roads.ts (pure)
interface RoadNet { pieces; cells; classes }           // lines and arcs, and the lists by map cell
function curbDistance(n: RoadNet, x: number, z: number): number;      // m, negative on the road
function surfaceAt(n: RoadNet, x: number, z: number): Surface | null;
// src/sim/towns/ : one file per step above
type SettlementId = "rural" | "smallTown" | "mediumCity" | "largeMetro" | "majorMetro";
function generateTown(type: SettlementId, number: number): TownPlan;
interface TownPlan { name; population; outline; centers; cells; mainRoads; crossings; … }   // the whole city
function layoutTile(plan: TownPlan, i: number, j: number): TileLayout;                       // streets, lots, footprints, trees, poles, cars
function buildTile(layout: TileLayout): TileBodies;                                          // what world.ts holds today
type TownId = "houses" | "mixed" | { type: SettlementId; number: number };
```

A built tile has the parts that `world.ts` reads today, so that trees, poles, vehicles, roughness, tracks and the engines take either kind of town. New ones go at the end of the world's lists, in the order the storm
comes to them, so numbers already given never change. The same tile goes to every thread that keeps a copy of the town (the sim, the heavy engine, the page).

## Published data

**Homes, by kind** (US Census Bureau, American Community Survey 2024 5-year, tables B25024 and B01003, through Census Reporter; land areas TIGER 2024; read 2026-12-28)

| | People | Homes per km² | Detached | Attached | 2–4 units | 5 or more | Mobile |
|---|---|---|---|---|---|---|---|
| Kiowa Co. KS (Greensburg's) | 2,422 | 0.6 | 85% | | | | 6% |
| Adair Co. IA | 7,460 | 2.4 | 87% | | | | 2% |
| Kingfisher Co. OK | 15,430 | 2.8 | 77% | | | | 16% |
| Grady Co. OK | 56,606 | 8.3 | 79% | | | | 12% |
| Greensburg KS | 722 | 79 | 75% | 0% | 15% | 6% | 4% |
| Grundy Center IA | 2,809 | 182 | 84% | | | | 0% |
| Sulphur OK | 4,874 | 143 | 79% | | | | 6% |
| Mayfield KY | 9,868 | 272 | 81% | 2% | 10% | 3% | 3% |
| Enid OK | 50,653 | 121 (city limits) | 79% | 2% | 7% | 9% | 2% |
| Joplin MO | 52,593 | 258 | 71% | 2% | 10% | 15% | 2% |
| Moore OK | 63,420 | 437 | 85% | 2% | 3% | 10% | 1% |
| Wichita KS | 397,945 | 413 | 66% | 5% | 9% | 17% | 3% |
| Oklahoma City OK | 697,125 | 195 (city limits) | 67% | 4% | 6% | 20% | 3% |
| Dallas TX | 1,307,930 | 671 | 41% | 4% | 7% | 47% | 1% |
| Chicago IL | 2,711,226 | 2,165 | 26% | 4% | 27% | 43% | 0% |

**Whole urban areas** (the same tables and release, summary level 400; extents worked out from the TIGER 2024 outlines): the targets for cities, since city limits can take in a lot of farmland (Enid, Oklahoma City).

| | People | Homes | Land, km² | End to end, km | Homes per km² | Detached | Attached | 2–4 units | 5 or more | Mobile |
|---|---|---|---|---|---|---|---|---|---|---|
| Enid OK | 49,966 | 22,793 | 76 | 16 × 15 | 298 | 79% | 2% | 7% | 9% | 2% |
| Joplin MO | 88,662 | 40,574 | 157 | 18 × 22 | 259 | 74% | 2% | 8% | 12% | 3% |
| Lawton OK | 89,240 | 39,976 | 121 | 20 × 15 | 330 | 69% | 5% | 8% | 16% | 2% |
| Wichita KS | 504,847 | 218,774 | 588 | 42 × 43 | 372 | 68% | 5% | 8% | 16% | 3% |
| Oklahoma City OK | 999,441 | 435,522 | 1,092 | 53 × 55 | 399 | 71% | 4% | 6% | 18% | 2% |
| Dallas–Fort Worth TX | 5,837,940 | 2,319,123 | 4,524 | 120 × 95 | 513 | 59% | 4% | 5% | 31% | 2% |
| Chicago IL–IN | 8,588,658 | 3,586,137 | 6,055 | 136 × 127 | 592 | 50% | 7% | 14% | 28% | 1% |

- They reach 1.5 to 1.6 times as far as round cities of the same area would, and fill 32–40% of the box round them: how uneven real outlines are (TOWN-05).
- **By kind of place** (EIA RECS 2020, table HC2.1, millions of homes): urbanized areas 89.24, of them 57% detached and 24% in buildings of 5 or more; towns ("urban clusters") 11.20, 70% and 10%, 7% mobile; rural
  23.09, 79% and 2%, 15% mobile.

**Streets:** Boeing 2020, "Off the Grid… and Back Again?" (arXiv 2010.04771), table A3 and section 4.2 (read). Boeing 2017, "A Multi-Scale Analysis of 27,000 Urban Street Networks"
(arXiv 1705.02198), table 3: US cities and towns have a median of 25 crossings per km² and segments of 145 m (read).
**Skylines** (search excerpts of Wikipedia's lists and the Skyscraper Center, read 2026-12-28): Oklahoma City's tallest has 52 stories, with over 40 high-rises, 26 of 61 m or more and 7 over 91 m; Wichita's 22 (98 m), another there has 26, and 8 have 12 or more; Tulsa's 60, with 28 of 61 m or more; Dallas's 72, with 58 over 100 m and about 20 over 150 m;
Fort Worth's 40, with 11 over 91 m; Abilene's 20; Enid's 14 or 15. Counts are for whole cities, not downtown alone.
**Section lines:** "most of our major through streets are on a grid of section lines" (Oklahoma City's plan, planokc.org; search excerpt).
**Path lengths:** the mean rises from a little over 1 km for F0 to over 50 km for F5, about doubling with each step from F1 to F4 (Brooks 2004, "On the Relationship of Tornado Path Length and Width to Intensity", Weather and Forecasting 19; search
excerpt, table 1 still to be read).
**Farms:** 804 acres on average in Kansas and 467 in Oklahoma (USDA Census of Agriculture 2022, state profiles; search excerpt), so a farm for every 3.3 and 1.9 km².
**Freeways:** [FHWA](https://www.fhwa.dot.gov/programadmin/interstate.cfm) (search excerpt). Interchanges at least 1 mile apart in cities and 2 in the country, a rule of thumb of AASHTO's design guide ([FHWA's study of interchange spacing](https://www.fhwa.dot.gov/publications/research/safety/07031/), search excerpt).

**Parking** (read 2026-12-28 unless marked)
- Cars at the busiest hour, ULI's *Shared Parking* (3rd ed., 2020), figure 2-2, in [a report of the city of Greenfield CA](https://www.greenfieldca.gov/DocumentCenter/View/3481): rows of shops 4.0 per 1,000 sq ft, supermarkets and superstores 4.75, offices 3.8 small to 2.8 large, apartments 1.05, 1.8 and 2.65 for one, two and three bedrooms.
  Figure 2-4, share present at 5 pm, 7 pm, 9 pm and midnight: shops 85, 80, 45 and 0%; office workers 60, 15, 3 and 0%; apartment residents 50, 70, 85 and 100%. The sim keeps Spec 23's weekday afternoon.
- Industry and schools: Oklahoma City's zoning code, § 59-10250 *(through a summary)*. Trucks' courts of 130 ft, 185 ft with a row of trailers *(through a summary)*, and a dock per 10,000 sq ft, First Industrial and ULI's guide.
- How much of a lot is building: shops 28% (floor to land, median), industry 32%, offices with surface lots 25% (Metropolitan Council, 2016); warehouses cover about half of their lots. Parking takes 20–35% of a garden apartment's land *(worked out: 19–25 homes an acre, 28 m² a car)*.
- Downtown: surface lots cover 31.7% of the lots' land within 1 km of the center in Tulsa, 20.5 in Dallas, 19.9 in Indianapolis, 17.7 in Memphis, 14.1 in Minneapolis and 2.9 in Chicago ([Qiam and Lehe 2025](https://findingspress.org/article/145256), *through a summary*). 15–25% is the lower half of that, because the user found the mixed town's lots ugly (Spec 05).

**Turning circles:** International Fire Code, appendix D, section D103 and figure D103.1.

**Found in slice A** (2026-12-28; every figure with its source and how it was seen, in [Phase 16's sources](../phases/phase-16-sources.md)):
- **Homes by age** (Census, table B25034, urban areas; before 1950, 1950–69, 1970–99, since 2000, in %): Enid 23, 29, 38, 10; Lawton 12, 31, 42, 16; Joplin 16, 16, 34, 34; Wichita 16, 25, 37, 22; Oklahoma City 10, 22, 39, 29; Dallas–Fort Worth 5, 16, 44, 34. Small towns: Sulphur 15, 29, 43, 14; Grundy Center 32, 21, 38, 9.
- **What a city's land is used for** (Wichita's own map of 2025, 600 km², without its streets): homes 36%, shops and offices 10, industry 9, airports and military 4, parks and open ground 11, farmed or empty 30. Of the built-up part homes are 51%, which agrees with "about half" under Types.
- **Schools, churches, hospitals:** a public school for every 2,200–3,500 residents (elementary schools on 5.8 ha, high schools on 19 ha in Wichita's county); a church for every 190–400 in small towns, 580 in medium cities, 800–1,150 in large ones; a county seat has one small hospital, a medium city one general hospital for 25,000–45,000 people.
- **Floor area per resident:** shops 3.1–4.2 m², offices 4.3–6.0, warehouses 4.7–7.4 (US survey CBECS 2018; Wichita's county). Around Wichita less of a lot is building than in Minnesota (below under Parking): shops 19–25%, light industry 15–24, medical offices 24.
- **Lots by decade** (120,057 detached houses in Wichita, median): 650 m² before 1940, 680 in the 1940s, 750 in the 1950s, 870–990 from the 1960s to the 1990s, 980–1,060 since 2000. Houses of two or more stories there: 9–16% before 1930, under 1% in the 1940s and 50s, 9–11% in the 1980s and 90s, 1–3% since; household surveys find about 20% in Oklahoma and Kansas over all decades.
- **Trucks:** a stall for a parked trailer 3.7–4.3 × 16.8 m, for tractor and trailer 3.0 × 24.4 m; dock bays 4.6–6.1 m wide (FHWA's handbook on truck parking).
- **Setbacks today:** 7.6 m in front, 1.5–1.8 m at the side, 3.0–7.6 m behind (Oklahoma City, Wichita).
- **Turning circles** in Ada's and McAlester's codes are smaller than the fire code's: 12.2 m at the curb. Slice A keeps the fire code's 14.6 m; slice B may give older streets the smaller one.

**Not found:** setbacks by decade; how much of a downtown is parking in a city of 50,000 (Wichita's: lots alone 11% of the land, garages 2%, lots beside buildings not counted); how tall Joplin and Lawton are; how Enid's and Lawton's land divides.

## Acceptance criteria

Limits marked * are proposals to be set when the first towns exist, before anything is fitted to them.

- **TOWN-01**: The same type and number give an identical town, on both threads that build it; another number gives another town. The storm's seed changes nothing in it.
- **TOWN-02**: No two footprints overlap, and no building, trunk, pole or parked vehicle stands on a road, curb or driveway that isn't its own, in 20 towns of each type.
- **TOWN-03**: Every building's front faces a street it can be reached from, every home has a garage, and every garage a driveway from the whole door to the curb, at any angle.
- **TOWN-04**: Every road is connected to the highway: nobody lives on an island. In 20 towns of each type every street leads to a main road, over streets that touch (within 0.5 m*), and across the edges of tiles.
- **TOWN-05**: No town is a square: over 20 towns of a type, the built-up area fills at most 60%* of the smallest rectangle round it (the real urban areas under "Published data" fill 32–40% of the box round them), the outline differs from town
  to town, and where it meets the fields no straight run is longer than 800 m*.
- **TOWN-06**: A town has its real size: homes in all and built-up area lie within its type's range, homes per km² within ±20%* and homes by kind within ±5 points* of its reference places. Checked on the plan for whole cities; on 40 to 160 laid-out
  tiles of each type as many homes stand as the plan counts, within ±15%*.
- **TOWN-07**: Over 20 towns, four-way crossings in the tiles of each age are within ±10 points of Boeing's shares, dead ends at most 6 points above them (fewer are fine, by the user's wish); segment lengths within ±20%.
- **TOWN-08**: Houses face every way: in suburbs from after 1960 no 45° sector holds more than a quarter* of the fronts.
- **TOWN-09**: `surfaceAt` agrees with the analytic distance to every road piece on random points (±1 mm, within 12 m of a curb), at bends, joints, corners at odd angles and turning circles; at a right angle it agrees with today's grid; and the drawn surface agrees with `surfaceAt` (as REND-35).
- **TOWN-10**: The paved share of the roughness field's cells equals the area measured point by point (±3%, as TERR-29), for streets at any angle.
- **TOWN-11**: Roughness follows: fields read open, suburbs suburban, downtown urban, also where the wind comes from parts that are laid out but not built.
- **TOWN-12**: In small towns and medium cities every preset at every Direction starts outside the outline and reaches the town; in metros it runs over built-up land for its whole path (replaces INST-24 for them). This is for the path a town opens with; one that was moved lies where it was put.
- **TOWN-13**: Every highway crossing is recorded with its place, roads, angle, widths and which road will pass over, and none is missing.
- **TOWN-14**: Every road has a name, no two different roads of a town share one, no two main roads or highways of a metro and no two of its towns do either (100 large and 50 major metros), and the report names the streets nearest its rating point, start and end.
- **TOWN-15**: The mixed and the houses-only town are as before: all three benchmark scenes keep their fingerprints.
- **TOWN-16**: The app opens on a generated medium city (from slice F on; until then on the mixed town); the Town control lists the five types and the mixed town; New town changes the number, and typing a number back brings its town back.
- **TOWN-17** *(validation)*: Nothing goes through a building or a slab, and nothing impossible happens (SIM-18), in an EF4 pass over a town of each type. (Light scraps that slip through where they lie along a wall are known, from before generated towns, and counted: BL-147, BL-154. So is a piece just broken off that is pushed out of a part of its own house it was still in: BL-157.)
- **TOWN-18** *(validation, timed)*: In the default EF4 wedge's pass through each type's densest stretch, and *(v0.51)* over the rural map's fullest farmsteads and a farm at a small town's edge, every one of the app's threads stays within its budget (Spec 18, with BLDG-15's 10% for spread: 4.4 ms). *(v0.49)* Two exceptions, accepted by the user: the heavy engine across main street of small town 10, up to 5.1 ms, and over small town 11, up to 4.7.
- **TOWN-19** *(validation, timed)*: Load time, memory and frames on time stay within the phase doc's targets in the largest town.
- **TOWN-20** *(validation)*: In ten towns of a type, the same EF4 gives houses facing across, along and at a slant to its wind the damage the calibration gives them: turning the streets changes who is hit harder, not the mean DOD
  at a given wind. Measured against the same kind of home alone in a tornado's way (class and stories): each of the three within 0.3 DOD of all of them, and all within 0.3 DOD of the hand-made mixed town's homes. (In a town homes stand
  0.7 DOD above those alone: what their neighbors lose hits them.)
- **TOWN-21**: A tile is the same whichever tiles were made before it, on any thread, and every street, curb and line of poles that crosses from one tile to the next meets its other half (±1 mm).
- **TOWN-22**: A storm over a city built as it comes and the same storm with everything in its reach built beforehand (the same tiles, in the same order) give the same run, to the last bit.
- **TOWN-23**: Nothing is reached before it is built: for every preset, and with the direction changed on the way, no damaging wind, gust, falling tree or piece of debris gets to a tile that isn't. (How fast it is watched doesn't matter: tiles join by the storm's place.) A piece that comes down kilometres
  away finds the houses there.
- **TOWN-24** *(validation, timed)*: The same storm over the same neighborhood costs at most 5%* more a step in a major metro than in a town that ends where the storm's reach does.
- **TOWN-25**: Only tiles that are in view and nearer than 12 km are drawn, and all of those are: once the town is loaded, after a quick turn or a jump to another view inside the circle none is missing for longer than one frame*, and none appears out of nothing that is larger than a pixel*. A jump
  farther than that fills the view, nearest first, within 3 s*.
- **TOWN-26**: What is drawn is what is there: every building in view has the place, size, angle, height and color of the one the sim builds.

- **TOWN-27**: The town's map shows the path where the storm then goes: start, end and damage width within 50 m* of the run's own, at every length from 2 km to the longest. Dragging it moves the storm by the same distance, and pulling an end changes only the time at full strength and the direction; every tile of the town stays as it was; no drag or slide changes the zoom; Reset brings back the first
  path; the place is kept in a saved storm; it works by mouse and by touch.
- **TOWN-28**: A map that moves changes nothing: a storm on a path short enough for a fixed map gives the same run with the map held still and with it moved along, to the last bit. The roughness window is the exception, since it cuts off how far upwind the ground is known: where the storm can do damage, the wind at a roof (5 m)
  differs by at most 1%* between the smallest window and one that reaches 3 km farther.
- **TOWN-29**: A tile left behind keeps its result: damage, causes, picture, inspector and report are the same before and after it is reduced. If the storm returns or a piece comes down there, it goes on from that state. The same run with nothing reduced ends the same.
- **TOWN-30** *(validation, timed)*: An EF4 wedge along 20 km through a major metro runs to its end: nothing impossible on the way (SIM-18), a step in the last kilometer costs at most 10%* more than one in the first over like ground, and memory stays within the
  phase doc's target.
- **TOWN-31**: No local street, driveway, building or lot lies on a freeway's or bypass's cleared land, and none joins one: in 20 towns of each type every connection to a freeway is a ramp, no street comes within 34 m* of an exit's ramp and no main road but the exit's own does, and interchanges are at least 1,300 m* apart (a mile, less what a slanted
  crossing takes off). In the country exits are at least 3 km* apart, no stretch is longer than 17 km* without one, and each is at a road that goes on both ways.
- **TOWN-32**: No highway stops in between: each end lies beyond the map or on another highway, within 5 m of its middle line, and at a freeway within 450 m* of an exit; none ends at a street; a loop is whole or runs from interchange to interchange; none crosses itself; no freeway curve is tighter than 900 m*, or 600 m* on the last 1.7 km before it ends at another, and none runs straight for more than 10 km* in town.
- **TOWN-33**: Where two freeways meet, every turn has its way: in 20 large and 10 major metros one can drive, on the right-hand side, from each direction of each freeway to both directions of the other, at every crossing and every end. Each ramp starts and ends in a freeway's outer lane, running along it (within 10°*). Wherever a ramp
  crosses a freeway, another ramp or a main road, a bridge is recorded; no road runs through a loop. No two highways (but a bypass and the road it goes round) run within 6 km* of each
  other, the same way, for more than 18 km*.
- **TOWN-34**: Every shop stands on land set aside for shops and faces the main road; no house stands there, no local street runs there but the ways out to the main road, and at least 95%* of the strips have a shop. In a medium city a street of its own leads in behind those on a corner, with offices and shops; on its old blocks the grid's streets run through that land instead *(v0.59)*.
- **TOWN-35**: No land with a purpose is empty: in 20 towns of each type every block or strip zoned for homes, apartments, mobile homes, shops, offices or industry has a building, or is grass because a freeway or other land left no room: at most 1%* of the 400 m pieces for homes.
- **TOWN-36**: On the town's map every two kinds of land differ by at least 13* in OKLab (×100), and by 8* in simulated red-green and blue-yellow color blindness.
- **TOWN-37**: Medium cities and metros have a downtown, and one can tell it from other shops and offices: in 20 cities of each type it is one connected piece round each main center, every 400 m piece of it has a building of 12 stories or more (medium: 7 or more in each quarter round its middle), no building outside has 12, the counts and heights lie in the table's ranges, and every
  high-rise in the plan is built. A medium city's has 18 to 32 blocks without a hole, no two of the 20 cities the same outline, and of the blocks 250 to 450 m from the middle more of those along its main roads are downtown than of the others. Small and rural towns have none. The map shows it in a color of its own with outline and sign.
- **TOWN-38**: No road stops short: in 20 towns of each type every end of every street and main road lies on another road (within 0.5 m*), in a turning circle or beyond the map. Where a check like this counts zero, it is first shown to find a gap put there on purpose.
- **TOWN-39**: In 20 towns of each type every mobile home park, newer apartment court and industrial piece has a way out straight onto a main road or the street beside a freeway, none is joined to a neighborhood's streets, and a park's lanes keep at least 40 m* from the middle of the roads around it.
- **TOWN-40**: Dead ends are worth having: in 20 towns of each type every turning circle ends a street of at least 90 m* with homes on both sides, no two circles are within 45 m* of each other, no street alongside a freeway joins fewer than two others, no two streets run side by side with nothing between, and every block between streets has room for a circle of 18 m* radius, measured from the streets' middle lines (corners rounded off a main road excepted). In at most 2%* of tiles two streets may crowd each other or one bend may be tighter than 12 m, where a highway or other land cuts the tile.
- **TOWN-41**: At most 1%* of the streets that meet a main road have one opposite less than 60 m* off their own line.
- **TOWN-42**: Every main road that comes onto a freeway's land goes straight on across it, squarely enough (29°* or more) and clear of a junction's loops; the others end at another main road before it. None stops on that land. None lies on a highway that follows its line for part of a tile edge.
- **TOWN-43**: Everyone has a place to park: in 20 towns of each type the stalls of shops since 1950, offices, newer apartments, industry and schools are within ±15%* of the table's figure for their floor, homes or seats.
- **TOWN-44**: Every lot can be used: all stalls whole and on an aisle, every aisle joined to the lot's way in and that to its street, and no stall, aisle or way in on a building, a tree, another lot or a road, at any angle.
- **TOWN-51**: Typed buildings join a running storm with their tile: each keeps the number it got, whatever joins later, every thread has the same ones under the same numbers, and the ground's roughness is the same just before a tile joins and just after.
- **TOWN-52**: A lot is drawn as the sim has it: at any angle, from any height and distance, the shader's text and the lookup agree on lot, concrete, island, stall line and way in, and the paved share of a cell is what is paved in it. A way in has the surface and the color of the lot behind it, over its whole width out to the street's asphalt, with no gutter or curb across it.
- **TOWN-53**: Parked vehicles stand whole in a stall, at a dock or in the trailers' row, nose or tail to the line they face, at any angle, as many as Spec 23's shares give, and none on another, a building or an island.
- **TOWN-54**: Every building of a site has a walk from its lot to its front, and no tree stands on one. No walk goes on past the last stall, door, walk or crossing it serves, and no curb lies between grass and grass. Every path to a wall ends at a door and every door has a walk; none is in a window but a shop's or office's of glass. Two doors in one wall are at least 8 m* apart. Stores and strip shops have their glass fronts instead, small works their overhead doors. A clubhouse has a path from the way in to its door; a pool lies whole in its deck, at least 2.5 m* from grass and walls.
- **TOWN-55**: No lane of a lot runs out into the lawn: every end of one is a street, another lane or a curb.
- **TOWN-56**: A tractor with a 53 ft trailer drives in by the trucks' way, backs up to every dock and every trailer's place with all the others taken, and drives out forward, always on open pavement. A court 7.3 m deep is found out.
- **TOWN-57**: Of 12 sites of one layout no two are the same to half a meter, and at least five* differ at a glance: in side, size, or number of buildings or ways in.
- **TOWN-58**: Round 20 small towns and on 20 rural maps there is a farmstead for every 1.9 to 3.3 km² of open country, whole in its tile on open land along a country road. Each has a house, a barn or machine shed and a gravel yard whose lane reaches the road; every large door opens onto gravel, bins stand beside it, a walk leads to the front door, and no wall, tree or car stands in another. The house is one of the storm's homes; barns, bins and silos are its buildings (Spec 25), drawn once each from near and far.
- **TOWN-59** *(v0.48)*: In towns of all five types every tree that belongs to no lot stands along a line between two fields, by a creek, in a grove or in a park: none on mowed land (but a park's), a road's strip, a farm's yard or land a highway keeps clear, and no two trunks in one place. Open country has 130 to 260* trees a km², and its roughness, trees and all, is 0.03 to 0.1* m (geometric mean; the hand-made towns' has a median of 0.07).
- **TOWN-60**: Each of 20 rural maps has a hamlet at its crossing of 24 to 60 homes, give or take a few, with one church and one or two shops whose lots open onto a main road. Nothing in its tiles lies on another, every way in reaches its road, and every lot can be used (TOWN-02, 44).
- **TOWN-61** *(v0.48)*: One ground for all: at 2,000 places of a town of each type the ground marks have the cover that the tile's map has there, or pavement; it is drawn in that kind's color; and the roughness's cover at a node is the mean ln z₀ of the map over its 20 m cell, by area, with its paved share, whichever window it is in.
- **TOWN-62** *(v0.48)*: The plan's squares don't show: in towns of all five types, where built-up land meets open land along a side of the plan's pieces, no cover changes there for more than 10 m* unless a lot, a street's strip, a creek's bank or a line between fields ends there, or land that is one property to the plan's line (a park, a school, city lots).
- **TOWN-63** *(v0.48)*: The edge has depth: in towns of all five types fields within 260 m of built-up land have at most a third* of the mean area of those out in the country; rough grass and pasture take at least 45%* of the land near town; and out in the country crops have 25 to 85%* of the land (Oklahoma 33, Kansas 63, Iowa 86).
- **TOWN-64** *(v0.48)*: No bright rim: what lies side by side at the edge of mowed land differs in OKLab by at most 0.06* on average and nowhere by more than 0.19* (aerial photographs: mown grass against tilled soil 0.13, against ripe wheat 0.19).
- **TOWN-65** *(v0.48)*: The two hand-made towns have the new land as a picture only: the sim's cover is farmland, lawn and pavement as before (and TOWN-15 holds). In the picture all yards are mowed, at least 98%* of the trees in rows and groves stand on uncut grass, not in a crop, and no look of the ground needs more than 16 textures.
- **TOWN-66** *(v0.58)*: In 20 medium cities there is a school for every 2,200 to 4,000* residents, at least two high schools, a hospital for at most 80,000*, one mall, a church for every 800 to 1,000* and a fire station for every 10,000 to 16,000*, each on land of its kind; at least 90%* of the pieces of land for homes lie within 3 km of a school and 2 km of a church. In a whole city every one of them is built, whole on its piece of land, and there is one town hall, within 800 m of downtown's middle.
- **TOWN-67** *(v0.59)*: In 3 medium cities at least 85%* of the schools have all their playing fields, a high school a 400 m track round a football field, a baseball, a softball and a soccer field, the others a softball and a small soccer field. Each lies whole on its school's piece of land, near the school (at most 250 m* from its lot to the middle of the field), on mowed grass, 5 m* or more from the next, on no lot, street or highway's land, with no tree on it, and has the rules' sizes whichever way it is turned. Soil and lines are no pavement and leave the roughness as it is; the track is.
- **TOWN-45**: Lots are where they belong: a shop's between it and the main road, an apartment's within 60 m* of its building, trucks apart from cars with 40 m* clear before every dock, and downtown 15–25%* of the land, no lot there larger than half a block*. From a medium city's middle outward its buildings cover less and less of the land and are lower: by the middle, at downtown's edge and in the blocks round it, in 20 cities together. No block of shops from curb to curb lies apart from downtown, and in the belt round them the share of single shops and offices along the streets falls from each block out to the next, houses standing among them. Buildings cover 8 to 20%* of a medium city's land for works. A school's nearest spaces are within 45 m* of its building, and no block of shops, old or new, is without a lot unless its shops fill it.
- **TOWN-47**: Neighborhoods vary: in 20 towns no two neighborhoods of one age that share more than 40 m of a side have the same layout in the same direction, every layout of the 1950s–60s and of the time since 2000 comes in at least one neighborhood in fifteen*, and at most one quarter in ten* of these ages has a street along all four sides (before: 98–100%). The two can be told apart from the air: the later one has more than twice* the share of dead ends.
- **TOWN-48**: Two rows of homes fit between streets: in 20 towns, in each age from the 1950s on, at most 1%* of homes stand alone between the street they face and another within 72 m that runs the same way, and at most 1.5%* of the land is farther than 32 m* from every home and street.
- **TOWN-49**: In neighborhoods built since the 1970s poles stand along main roads only; in older ones they stand along side streets too. In 20 towns of each type.
- **TOWN-50**: Half-mile roads lead somewhere: in 20 towns of each type at most 8%* of their length in a city, and five pieces* of 800 m in a small town or the country, lie between open land, parks and fields only (those that keep another road from stopping short), and all land for buildings or a park that a road reached still has one beside its quarter section.
- **TOWN-46**: Every home has a walk from its front door to its own driveway or to the street, at any angle; it crosses no other home, drive or walk.

## Cost

Measured or worked out on 2026-12-28 unless marked *estimate*; slice A measures the rest in the app.

- **Per step:** nothing new for the storm's part of the city, and nothing at all for the rest. Today some work still goes through every building of the town (the list of waiting buildings, the typed ones, the parked vehicles); with tiles it goes
  through the built ones only. What a step costs follows what stands under the core (SIM-19), so density sets the price, and TOWN-18 watches it.
- **Parked cars:** a shop strip holds some 6,400 vehicles a km² in the afternoon *(estimate: 40% of its land in stalls, 45% of them taken)*, a neighborhood about 650. With shops on 8% of the land an EF4 wedge's 10 km² hold 11,000 to 12,000, as many a km² as the mixed town's 7,800 on 6.8 km². A parked one costs a step nothing until the wind or a
  piece reaches it. A path along a road lined with shops has more of them under the core than any path in the mixed town, so TOWN-18 looks there too.
- **Building ahead of the storm:** today's town takes 1.5 s for 6.8 km² in a cold test process (3,510 houses, 298 typed buildings, 18,854 trees, 664 poles, 7,771 vehicles, 78 MB), 0.23 s a km². An EF5 needs 0.07 km² a second: 1.6% of one
  thread, 6.5% at 4×; an EF4 wedge three quarters of that. The first 10–14 km² at the start would take 2.3–3.2 s on one thread, so they are shared out, or built nearest first while the tornado forms.
- **A long path** costs no more per step, only more steps: 20 km at 15 m/s are 22 minutes. What grows with it is memory (Tiles left behind) and the report. A reduced building needs its damage, causes and missing parts, about 0.3 kB *(estimate)*: 13 MB for
  44,000 homes. *Measured in slice C* along 16 km of a major metro, all of the page's threads: 0.84 GB after 1.2 km, 1.42 after 6, 2.10 after 12, 2.35 after 15.6, and at the end 50 to 80 MB more a km, which makes about 2.6 to 2.7 GB after 20 km *(estimate)*, within the target of 3.0, and would have made 4 to 5 after 50. It isn't the reduced homes: it is the records of
  everything on the tiles passed (trees, cars, poles, name plates and their state, on three threads) and the page's drawing buffers for them. For paths longer than 20 km a tile left behind would have to go out of the lists themselves, with one packed block kept of it. The buildings, cars and trees that slices D to G add take from the same room, so TOWN-30 measures it again.
- **Downtown and shops** (slice F, *first look on 2026-12-30, one run each, before v0.54 made downtown smaller and looser*; the final figures come with the whole city). EF4 wedge, heavy engine a step, while small town 10's main street read 6.1 ms (accepted: 5.1):
  - *Main road with shops, stores and offices* (medium city 1): **3.1 ms**, about 670 heavy pieces at once; the sim worker 3.7. Within the target.
  - *Middle of downtown* (medium city 2): **13.0 ms, three times the target of 4**, and the sim worker 5.6. 2,000 to 3,600 heavy pieces at once, 96 to 99 in 100 of them from downtown's buildings, two in five of them brick wall sections and a third roof sections; 54 to 72 in 100 are slower than 1 m/s. *To be bought back in this slice, or put to the user.*
  - *Old apartments and downtown's southern edge* (medium city 1, due east 604 m south of the middle; v0.56 and v0.57 one after the other on a quiet machine): **8.5 ms with wooden apartments alone, 7.6 with half of them brick,** so brick costs nothing that one run each can show, and both are twice the target; the sim worker 5.9 and 5.8. 1,800 to 2,000 heavy pieces at once. *To be bought back with downtown.*
  - *How high a building can stand* is 80 m in a medium city, not 15: pieces under that height look for walls near them.
- **Sites and lots** (slice D, *targets*): laying a tile's sites out at most 1 ms on top of its 6.5; a lot 10 to 40 entries of eight numbers, as much as 10 to 40 driveways; the ground's shader at most 0.1 ms more of a picture with a lot filling it. Per step nothing but what stands under the core: a typed building there costs what one does in the mixed town (Spec 22), a parked car what it does there (Spec 23).
- **A small town's sites** *(measured, Apple M5)*: placing all of them takes 80 to 130 ms, once for each thread that lays out its tiles; which tiles have a farm 3 to 5 ms, and one farm 0.06 ms with its tile. What barns, bins and silos cost a step is in Spec 25. In the picture a near tile's bins and silos are one more draw call of about 900 corners each, 43 kB; in a far one each is a box.
- **A storm over a small town** *(measured in slice D, Apple M5, EF4 wedge, ms a step of 4, tests 4.4)*: the sim worker takes 3.52 to 3.73 and the heavy engine 3.88 to 4.08 over the busiest places of 20 small towns, 1.65 and 0.54 over farm country (the hand-made mixed town: 4.09 and 3.98).
  *With old brick on main street (v0.46), quiet machine:* the heavy engine takes 4.43 over small town 10, 0.03 over what TOWN-18 allows, and 4.14 to 4.18 over small town 11, about a tenth more than with the low-rises that stood there (4.08; 3.77 and 3.80, timed in turns). The sim worker takes 3.65 to 3.91, as before. The user accepted the miss (2026-12-30): brick that comes down leaves its rubble in the street, and fewer, larger pieces would look coarser.
- **Layout out to 12 km:** 450 km² round the camera, 100 of them in view. At today's 0.23 s a km² that would take minutes, so a layout may hold only places and sizes: at most 10 ms a km² *(target)*, in view first.
  *Measured in slice B* on an Apple M5, one thread, 365 tiles of all five types with their trees, poles and cars: 6.3 ms a tile on average (large metros 7.1, major 6.7, the slowest 34), 14.4 before it was made faster with the same result. So 450 km² take 4.4 s of one thread, the 100 in view 1 s. With one to four neighborhoods a tile and room for two rows (v0.28) it stays the same: 5.8–6.2 ms against 5.9–6.0 for the version before, measured by turns.
- **The plan of a whole town** *(measured)*: 14 to 20 ms for the three small types, 0.16 s for a large metro and 0.9 s for a major one, once when the town is made.
- **Drawing** *(measured in slice A with the look-only city, which is as dense as a major metro)*: 160 of 712 tiles are in view, 15 of them near enough to be drawn in full, in part. On an Apple M5 at High, 1920 × 1080, with an EF4 running, 99% of frames are on time from the chaser's view,
  almost 100% from the street, from 100 m above and with a quick turn every second and a jump every third; 100% without the city. Taken in turns in one run, the city costs a picture 1.2 to 1.6 ms. It takes some 400 more draw calls and 4 to 5 ms more on the main thread than the opening view, storm view included.
  How it got there from 55%: Spec 06, decision 31.
- **Memory of what is built** *(measured)*: some 0.1 GB a km² for the whole page, since every thread lays out its own copy: 1.4 GB with the mixed town, 3.5 GB with four of them (26 km²), 35 s into an EF4. With 10 to 14 km² built and a city drawn round it that makes 2.5 to 2.9 GB *(estimate)*.
- **Memory of what is only drawn** *(measured)*: 0.7 GB more for the page with the look-only city. 80 MB of it are buffers on the graphics card, for 712 tiles within 12 km, 45 of them held in full as well: about 1 MB for a full tile (390 homes with their trees, cars and poles), 0.4 MB for the simple shapes of a whole town of 6.6 km².
- **Draw calls:** far tiles are drawn in runs through a town's one buffer, near ones in runs of cells.
- **Roughness field:** a window on the storm's map, filled as tiles are laid out: at today's spacing the whole 12 km map would take 23 MB instead of 5. Only what changed is rebuilt (TERR-32).
- **The town's map:** nothing per step. Its thread plans the town once more when the map opens (20 ms for a medium city, 0.9 s for a major metro) and works out the damage width in 55 ms a change *(measured)*; both off the page's thread. A picture of the map at most 4 ms *(target)*, only when the view changes.
- **The land** (slice D2, *targets*): a tile's ground map at most 4 ms and its colors 2 ms, once, on the threads that lay tiles out; 53 MB of graphics memory for the colors *(worked out)*; nothing a step but one look in an array for each new 2 m cell of the ground marks.
  *Measured* on an Apple M5, built as the app is: the ground map 1.1 to 2.6 ms a tile and its colors 0.6 to 0.8 (medians, three types). Small town 1 with an EF4 running, 1920 × 1080: 100% of frames on time from all five cameras, first picture after 2.5 s, 482 MB for the page and 355 MB of graphics memory.
  *Heavy engine* (old and new code side by side, quiet machine): over six slightly shifted storms across the busiest small towns 2% slower on average, between 3% faster and 7% slower, so within chance. In TOWN-18's own storms it takes 5.04 ms over small town 10 (before the slice, the same day: 4.62) and 4.63 over town 11 (4.35), over the 4.5 and 4.4 allowed until then. The user accepted both (2026-12-30, v0.49); the speed itself is left for the phase's last slice (BL-153).

- **Far from the origin** *(measured in slice C)*: the heavy engine's recorded input of an EF4 over the mixed town (its first 1,500 steps), replayed with the whole town moved out, all five side by side:

  | Moved by | 0 | 1 km | 6 km | 12.5 km | 25 km |
  |---|---|---|---|---|---|
  | Bodies awake at the end | 2,035 | 2,067 | 2,124 | 2,132 | 2,247 |
  | Time per step, compared | 1 | 1.04 | 1.05 | 1.07 | 1.10 |
  | Creep of resting pieces (mm a step) | 0.20 | 0.22 | 0.16 | 0.15 | 0.15 |
  | Hits, energy of them (MJ) | 10,225, 191 | 10,313, 184 | 10,273, 189 | 10,249, 185 | 10,295, 192 |
  | Lost, below ground or too fast | 0 | 0 | 0 | 0 | 0 |

  So nothing breaks; pieces fall asleep somewhat later. At the ends of a 15 km path that is 4 to 5% more of the heavy engine's time, at those of a 50 km path 10%.
- **Joining a tile** *(slice C's figures are in the phase doc's slice notes)*: its layout (6 ms) and lists on three threads, 0.08 tiles a second at an EF4's speed.
- **What slice C adds to a step:** which tiles the storm can reach, a few rectangles; the height of the low pieces, one comparison each; both only in a generated town. The hand-made towns keep their code path and their fingerprints.
- **A home's memory:** 0.4 kB for the name plate, 22 kB while opened, about 0.3 kB folded *(estimate)*. An EF4 wedge opens some 60% of the homes in its reach *(estimate)*.

## Simplifications / out of scope

- Flat ground, no rivers, lakes or railways; no sidewalks, traffic lights, signs or road markings beyond a highway's lines *(to be judged in the app)*.
- Pavement is one flat surface across a freeway or an arterial: no median, no barrier, no lane lines yet.
- No overpasses until Phase 17: a freeway crosses other roads at ground level, and its ramps lie flat. Bridges need a second level of ground, wind under a deck and debris that hits it from below, which is Phase 17's whole work.
- No two-to-four-flat buildings, rowhouses or residential towers: apartments stand for all homes in shared buildings.
- The damage tally counts the homes the storm could reach, not those of the whole city; the city's own number comes from its plan.
- Parking garages aren't built; downtown's lots hold what its garages would not. Cars don't come and go: it is always a weekday afternoon (Spec 23).
- One region: the central Plains' survey grid, densities and house types, whatever the town's name.
- Construction classes don't vary with a neighborhood's age.

## Decisions

Made by Claude (CLAUDE.md rule 1) unless noted; those of the user are at the top.

1. **Grown, not drawn.** One rule of growth gives the outline, the age of each part and the density, so they agree with each other. A drawn outline filled with streets would need each of them set by hand.
2. **The whole city, built where it is needed,** not a bigger map with everything on it: at today's 22 kB a house and its trees and cars, 2.3 million homes would take some 50 GB. And not a miniature or a piece, by the user's decision.
3. **Roads as lines and arcs with short lists by map cell,** not a picture of the distance to the curb: a picture sharp enough for a 15 cm curb over the few km in view would take tens of MB and still be blurred up close.
4. **The town's number is not the storm's seed,** so that a town can be kept while the storm changes, which is how one compares storms.
5. **Reference places are Plains cities with surveyed tornadoes** where the figures exist (Greensburg, Joplin, Moore, Mayfield), so the sim's towns are ones such storms really hit.
6. **Tiles built round the storm, not along its path:** the direction can be changed on the way, and it is the smaller amount at any moment.
7. **Quarter sections as tiles:** real subdivisions fill them and main roads run along their edges, so few streets have to match across an edge.
8. **Longer life, not higher speed, for a longer path:** forward speed changes the winds on the storm's two sides (Spec 01), so it would be another tornado.
9. **Freeways keep to the line between two mile roads:** there they cut the fewest streets, meet the main roads that run across them squarely and once a mile, which is how far apart interchanges should be, and leave most neighborhoods whole.
10. **The survey's mile roads come before the freeways,** though highways come first in importance: on the Plains the roads were there first and the freeways were cut through them, which is why streets end at a freeway and main roads cross it.
11. **Crossings stay flat, but in their final layout,** by the user's decision: a cloverleaf needs one bridge, a split three, and no ramp has to move, so Phase 17 lifts roads and ramps and lays nothing out again.
12. **A wide split with three bridges where a freeway ends at another,** not a trumpet with one: the user found the trumpet weird, and the split is how large cities build it. It costs Phase 17 two more bridges for each, one or two in a large metro.
13. **Parking by floor, homes and seats, not by what is left over:** published rates give how many, and the lot is planned with its building. Otherwise big stores end up without cars and small ones in the middle of a field.
14. **Corners as pieces of their own,** not worked out from the two streets at each lookup: the lists then hold everything a point needs, and streets, bends and circles meet by one rule at any angle.
15. **The grid's own paving stays beside the new roads** in the two hand-made towns, so they stay as they are to the last bit (TOWN-15). *Tried in slice B:* the mixed town's streets laid as lines and arcs give the same surface at each of 111,531 points, but the paved share differs in 584 of 11,025 roughness cells (by 0.07 at most) and a third of the curb distances in their last digits, so its winds and all three
    fingerprints would change; and the new roads have no stalls, paved lots or park paths, which it has.
16. **The look-only city repeats the mixed town,** not a made-up filler: same houses, typed buildings, trees and streets as today, at a major metro's density.
17. **Openings belong to the edge, streets to a graph** (slice B). The mock-up laid streets tile by tile and then looked for what was loose, side by side or a few meters out of line; a third of its code was repairs, and each repair could break another. Sharing the point where two streets meet leaves nothing to look for.
18. **±10 points for four-way crossings, not ±6** (slice B, set before the first count). Dead ends are kept below Boeing's shares on purpose, by the user's wish; what isn't a dead end is a crossing of three or four, so those shares have to be higher than his.
19. **No two dead ends side by side** (slice B, for the user's wish for fewer): where openings on a main road alternate with single side streets, each of these could only end in a circle, five in a row at worst. Turned into the street beside it, it is a way through instead.
20. **A garage and a driveway at every home,** by the user's decision, also where many had none in reality: before 1950 a garage often stood apart in the backyard. An attached one is what the house model has.
21. **Walks inside the driveways' entries,** not as strips of their own: as many entries to look through and to keep on every thread as before.
22. **Land by shares, homes by what the land holds** (slice B). The mock-up gave out land by chance and spread the stated homes over it, so its cities held 1.3–2 times what they said. Shares taken from the census make the homes by kind right by construction, and the count is what the land holds.
23. **Age by quarter section, not by 400 m piece** (slice B): real subdivisions are that large, and one tile with one street pattern has no joints inside it.
24. **Highways drawn again until every rule holds** (slice B): up to 80 tries for each freeway and 12 for the whole network. It costs about a second at the start of the largest metro and nothing afterwards, and leaves none of the mock-up's leftovers (a straight of 14 km, two freeways side by side for 21).

25. **Main roads cross whole or not at all** (slice B), instead of half of the collectors ending at the freeway: an end there needed a street to turn onto, and that street a way out of its own; most of the mock-up's stubs and odd corners came from there. Decided before any street, by the tile edge, it needs no repair, and about the same share of collectors gets across.
26. **Cleared land as strips along each highway and ramp,** looked up by tile, not as a drawn area: a point's distance to it is exact, so streets can be cut at it to the centimeter and run along it.
27. **Newer neighborhoods laid to the shape of their land, old grids cut to it** (slice B). Winding streets cut by a highway left ends and slivers everywhere, and joining them up again looked like it. Subdivisions really are laid out on the piece that was bought, while the old grids were there before the freeway.
28. **Shares, not zero, for streets that crowd each other** (slice B): the last ones come of land so awkward that taking a street out leaves a neighborhood without its way out. No street that stops short, is cut off or lies on a highway's land is allowed at all.
29. **Neighborhoods smaller than a tile, each with a layout of its own** (slice B, the user's wish): what made the mock-up's squares unique were its 40-acre pieces. The age stays that of the quarter (decision 23), so counts and looks of the homes don't change. Neighboring quarters agree without asking all round: every other quarter, as on a chessboard, chooses freely, and those between them avoid what their neighbors have.
30. **Bend the streets less rather than space them wider** (slice B, the user's finding): wider spacing alone emptied land where two streets no longer fitted into 150 m. Land now bends by as much as its own streets have to spare, so narrow neighborhoods are straighter and wide ones wind more.
31. **Positions count from the path's middle, always** (slice C). Moving the origin with the map would shift every number on every thread at the same step, for at most 10% of the heavy engine's time at 25 km, and only there.
32. **The threads that compute lay out their own tiles, the page is told** (slice C): the same numbers come out, and laying a tile out takes the sim and the heavy engine no longer than copying it between them. The page would need the plan for that (0.9 s and its memory) and has no time to spare; for it the name plates, trees, poles and cars of a tile are sent once.
33. **Joining by the storm's place, not by free time** (slice C). A tile that joined when a thread happened to be idle would give each run numbers of its own.
34. **Homes made on demand, one by one** (slice C), not tile by tile: a piece that comes down 5 km away opens the few homes it can hit, not 700, and the homes at the edge of the reach, whose wind never breaks a shingle, are never opened at all. That is most of the memory the target needs.
35. **Folded by difference, not by summary** (slice C): the difference from a new home is as small as a summary and loses nothing, so a storm that turns back needs no rule of its own.
36. **Homes drawn by themselves only once something happened to them** (slice C): most homes in the storm's reach never lose a shingle, and as part of the tile's finished buffer they cost the page nothing. Trees, poles and cars sway, bend or move all round the storm, so they are drawn live as soon as their tile joins.
37. **A thread that lays out ahead, and no waiting for it** (slice C): laying out a tile in the step that needs it held the sim up for 10 to 30 ms, and a new roughness window for longer. Waiting for a thread would make a run depend on the clock. So its work is only taken if it is there, and the result is the same either way.
38. **Lots inside the driveways' entries** (slice D), as walks are (decision 21): no new list, texture or message, and one more branch in the shader where a lot is. Lists of their own would have needed a place in each of the six things that carry a tile's roads.
39. **Typed buildings built as their tile joins,** not on demand like homes (slice D): a tile has 0 to 40 of them against 180 homes, and what the storm reaches it mostly breaks. *(Revisit with downtowns, slice F.)*
40. **Sites turned as a whole** (slice D): the mock-up laid stalls out beside their road and had them cut by it at an angle. On straight axes of its own a lot can be checked once, and is as right at 137° as at 0°.
41. **Several plans of each kind, drawn by hand, rather than one that bends** (slice D): each can be checked for what a driver, a truck and a walker need, and they look unlike each other, which a stretched one doesn't.
42. **Lane ends closed by the islands of the outer rows** (slice D): they go on to the lot's edge, so there is no dead corner of pavement and nothing new to draw.
43. **A pool is paint** (slice D): what falls in stays on the surface, and to the wind it is as smooth as pavement. A hollow in the ground for one pool would touch every thread that asks for the ground's height.
44. **Fire station and town hall from the types there are** (slice D): a metal building with its doors side by side, and an old brick one *(v0.46; a low-rise with a steel frame before)*. The EF scale has no indicator of its own for either, so they are rated as those. No engines or police cars yet.
45. **Entry doors are drawn, not modeled** (slice D): a leaf is under 2 m² of a wall bay of 15 to 30 m² and goes with it. What fails first on these buildings, their windows and overhead doors, is modeled already.
46. **A small town's sites are placed all at once** (slice D): what the town needs (one school, so many churches, the town hall near the middle) can't be decided tile by tile, and from the plan alone it takes a tenth of a second.
47. **Barns and bins as shapes first** (slice D): a farm without them would look wrong, and a metal building in a barn's place would be rated and would break as something it isn't. Slice E makes them buildings. *(Done in v0.50.)*
48. **Gravel is a surface of its own** (slice D): it has a color of its own; to the wind it counts as pavement.
49. **Old wide lots are sparser than new ones** (slice D): 390 homes a km² before 1950 and 300 since, as many as were laid out when homes were counted; the plan had taken 300 for all.
50. **A plan keeps its corner and its area in an array** (slice D): as plain fields of an object literal, two towns' plans came to share one stored number in about one run of five that planned 26 towns, and the later town moved the earlier one's corner. It is a fault of the JavaScript engine (V8 14.1's Maglev compiler, in Node 25.8): none in 102 runs with the array, none in 17 with that compiler off.
51. **A hamlet's size is its homes'** (slice D): a rural map took 3 to 7 pieces of land whatever stood on them, 40 to 116 homes. It takes as many as 24 to 60 homes need.
52. **A generated name is looked up, not stored** (slice D): the report asks for the streets of the few tiles its places lie in, 0.5 to 4 ms a tile, and keeps them in the record. The storm's steps cost nothing for it, and a saved report keeps its names when the generator changes.
53. **The page is told the town's name** (slice D) with a run's first frame. It plans no town itself: a major metro's plan takes most of a second.
54. **New town picks its number by chance** (slice D), 1 to 9,999, with the browser's own random numbers: the number is shown and is all that the town is made from, so rule 6 holds.

55. **Main street is of old brick** (slice D, the user, 2026-12-30: "The downtown buildings in a small town should not be steel reinforced"): it had the mixed town's low-rise offices, whose steel frame no wind here takes down. How well a shop is built comes from its own number, so that no layout changed with it.
56. **The land by who keeps it, not by the plan's pieces** (slice D2, the user, 2026-12-30: "All of a sudden you hit just super green grass and it just doesn't look natural"): a map of 4 m points a tile, from the plan and the tile's number. A list of parcels asked place by place was the other way; the map is one look in an array for all three who ask.
57. **The hand-made towns: a picture only** (slice D2, the user, 2026-12-30). They are the reference for speed and damage checks, so what the wind feels there stays. Their picture may therefore show wheat where the sim has "farmland".
58. **Fewer trees in open country** (slice D2): 1.0 to 1.8 km of rows a km² was four to seven times what Kansas has (0.24, phase-16-sources.md). Creeks now have most of the country's woods, as in the photographs. Open country has a z₀ of 0.04 to 0.07 m for it (geometric mean, 20 towns), as farmland with a few hedges has (0.055 to 0.2 in the sources, 0.03 without).
59. **Young rows and bare soil never lie flat** (slice D2): a plant a hand high between bare rows has nothing one would see lodged. They scour as the ground under anything else does; that tilled soil goes sooner is left out, since the dose is calibrated on sod and crops.
60. **The world's origin moves in steps, and the town's id says so** (slice F): always at the path's middle would redraw and re-lay the whole town for every drag; left at the town's middle a metro's edge would lie 80 km off, too far for the engines' 32-bit numbers. As part of the id it reaches every thread with the town itself.
61. **The path's middle is what stays** (slice F) when the direction or the preset changes, not its start: that is how a town's first path behaves too (through the middle), and a storm put over a neighborhood still crosses it.
62. **The damage width by the wind model, not by a table** (slice F): it follows every slider. Against full runs over open ground it is within 40 m in total for all presets from EF2 up *(measured)*.
63. **Downtown is laid out block by block, each a site of its own** (slice F), from curb to curb: one yard and one lane serve all its buildings, and nothing has to be fitted together where two lots meet. Lots of their own for every building, as real plats have, would leave slivers no stall fits.
64. **Shops cover the middle of a block's short sides** (slice F), not only its long ones: lots seen from every street are what the user objected to in the mock-ups ("some of these parking lots look massive").
65. **No street trees downtown; greens instead** (slice F): the narrowest hardwood's roots and crown don't fit a 4 m sidewalk beside a wall by Spec 15's own clearances, and a smaller tree than there is only for the look would not fall as Spec 15 says.
66. **Two highways on one main road keep no land clear beside it** (slice F): only the one listed last counted as lying on that road, and the other took 40 m to both sides, right through downtown in 23 of 40 medium cities, with 33 of 222 high-rises on it. Each is now judged by its own course. No rural map or small town changed.
67. **An office is as wide as its stalls are for** (slice F): rows go by whole stalls and lanes by whole rows, so the building gives, not the count.
68. **Downtown's outline goes by blocks, the plan's pieces of land stay** (slice F, the user's wish of 2026-12-30): by the plan's 402 m pieces every medium city's downtown was the same square. Moving the pieces' uses instead would have changed homes, shops and parks all over the city.
69. **Lots don't grow where buildings get fewer** (slice F): what opens farther out is yards and greens more than parking, for the user found large lots beside one or two small shops wrong.
70. **The belt is houses with single shops among them, not looser blocks of shops** (slice F, the user's wishes of 2026-12-30): a block from curb to curb, however loose, still ends at a line across the street from lawns. The homes stay what fills a neighborhood; the shops are laid first, by street face, and homes take what is left, as in small towns.

71. **Works get a street of their own, by the plan's rule for streets and not as part of a lot** (slice F): what lies more than a lot's depth from the main roads, two fifths of a piece with two of them and more with one, would stay bare, and a drive as long as a street for one lot is what no real works has. The street comes from the plan and the tile, like all others, so both tiles beside a road agree on it without asking each other.
72. **Old apartments stand one by one among houses** (slice F), not in courts: before 1950 lots were a block's, and a court with a drive round it needs more land than half an old block. It is the same rule as for the shops round downtown.
73. **Brick apartments are Spec 22's old brick building** (slice F, the user's wish of 2026-12-30), not a type of their own: such flats and old main streets were built alike, brick walls that carry wooden floors, and fell alike. Their stories are 4 m high as a shop's are, a little more than flats had; a type of its own for that isn't worth it. The long ones stand with the type's own front to the side, so that joists still go the short way.
74. **Schools, hospitals and the mall take no land of their own in the plan** (slice F): parks and corners for shops are there already, each 402 m square, and no approved town changes. A school's piece is then as large as its fields and a park together, about what real ones have.
75. **A street behind a corner's shops** (slice F), not deeper lots or more parking: a piece of land 402 m square with lots only along its edges leaves a field in the middle of a city, which "no land with a purpose stays empty" rules out. Offices and more shops behind the shops are what stands there in real cities. *(v0.59)* No apartments among them, though real corners have some: the map gives each piece one color, and someone who looks from one to the other should find the same.
76. **On old blocks the grid itself, not a street of the land's own** (slice F, the user, 2026-12-31): there the land is no deeper than its blocks, so nothing needs leading in, and a dead end beside a street has no reason to be. For works, whose sheds need more than a block, only the end changes.
77. **Ball fields as marks** (slice F): what makes a field one from the air is its shape on the ground, and that costs no physics. Posts and fences would need a model of how they fail to be honest in a storm, for a handful of thin things a school.

## Changelog

- v0.59 (2026-12-31, slice F, the user's review of v0.58): no apartments or works on land for shops; the old grid runs on through it, streets into works join the grid beside them; decision 76, TOWN-34 and TOWN-38 say so. *Slice F: ball fields* new, TOWN-67, decision 77. Grass between shops is mostly mowed. Hospitals move off old land (5 of cities 1 to 10). **Cost:** nothing per step but the lots of 2 to 12 pieces of old land a city *(about 35 a piece, 15 before)*; the fields are 60 strips at a high school in the ground's lists, looked at only where they lie.
- v0.58 (2026-12-31, slice F): *Slice F: schools, hospitals, the mall and churches* new; TOWN-66 new; a street behind the shops on a corner, TOWN-34 says so; decisions 74 and 75; the hospital's and the mall's stalls. Office lots never have many more stalls than they need. The plan doesn't change. **Cost:** 170 to 250 lots more behind the shops of a city, 95 to 155 for the rest *(counted, cities 1 to 3 and 10)*; to be measured with the whole city (Cost).
- v0.57 (2026-12-30, slice F, the user's wish): half of the old apartments are brick with flat roofs; decision 73. **Cost:** under Cost.
- v0.56 (2026-12-30, slice F): *Slice F: apartments, works and mobile home parks* new; decisions 71 and 72; names for works' streets; TOWN-45 widened. No homes, streets or main roads of the plan change. **Cost:** typed buildings on 9 to 14 km² more of a city (56 to 89 pieces of land in cities 1 to 3), at most as dense as a small town's works and courts; to be measured with the whole city (Cost).
- v0.55 (2026-12-30, slice F, the user's wishes): a mixed belt between downtown and the neighborhoods; no block of shops by itself among houses; TOWN-45 says so; decision 70. **Cost:** 70 to 130 more typed buildings a city; to be measured with downtown (Cost).
- v0.54 (2026-12-30, slice F, the user's wishes): each medium city's downtown is smaller, has an outline of its own and thins out from the center, and the old main streets round it are built, shops among houses; decisions 68 and 69; TOWN-37 and TOWN-45 say so. High-rises move with it. **Cost:** nothing by itself; downtown's cost is still to be bought back (Cost).
- v0.53 (2026-12-30, slice F): *Slice F: downtown blocks and shops along main roads* new; decisions 63 to 67; TOWN-37 whole. Two highways that share a main road keep no land clear beside it: the plans of 23 of 40 medium cities change along that road. **Cost:** under Cost.
- v0.52 (2026-12-30, slice F): the map (*Slice F: the map* new; decisions 60 to 62); medium cities' paths start in the fields (TOWN-12); the high-rises of a medium city's downtown have their places in the plan. **Cost:** nothing a step; under Cost.

- v0.51 (2026-12-30, slice E): TOWN-18 also times the storm over two farmsteads side by side and over a farm at a small town's edge. **Cost:** none.
- v0.50 (2026-12-30, slice E): barns, bins and silos of the farmsteads are buildings now (Spec 25 v0.5), and one farm in twelve has a tower silo; everything else on every farm stands where it did (TOWN-58). The plain shapes are gone. **Cost:** under Cost, and in Spec 25.
- v0.49 (2026-12-30, slice D2, accepted by the user): TOWN-18 allows the heavy engine 5.1 ms across main street of small town 10 (4.5 before) and 4.7 over small town 11 (4.4 before); 4.4 everywhere else, as before. No model change. **Cost:** none.
- v0.48 (2026-12-30, slice D2, the user on the towns' edges): Where town meets country: kinds of ground by parcel, fields, creeks, trees along them; one map of it for the picture, the roughness (Spec 17 v1.15) and the ground's marks (Spec 19 v1.11). TOWN-61 to 65; TOWN-59 rewritten. The hand-made towns get the look alone. **Cost:** under Cost. Approved.
- v0.47 (2026-12-30, slice D, accepted by the user): TOWN-18 allows the heavy engine 4.5 ms across main street of small town 10, where old brick took it to 4.43; 4.4 everywhere else, as before. No model change. **Cost:** none.
- v0.46 (2026-12-30, slice D, the user on the storm over a small town): main street's shops and the town hall are old brick buildings (Spec 22 v1.26, BLDG-34 and 35; decision 55). They stand where the low-rises stood, in the same sizes. **Cost:** under Cost.
- v0.45 (2026-12-30, slice D): what storms over small towns and farm country showed. TOWN-20 holds each home against the same kind of home alone in a tornado's way, and the town against the hand-made mixed one; TOWN-17 says which small things are known and counted. What the storms turned up is in Spec 04 v3.24 (the ground under
  a generated town) and Spec 22 v1.25 (blocks that stand right against each other). **Cost:** measured, under Cost.
- v0.44 (2026-12-30, slice D): the hamlet of a rural map (TOWN-60 new; decision 51), trees between the fields (TOWN-59 new), how names are given (Names; TOWN-14; decision 52), the town picker (TOWN-16; decisions 53 and 54) and the start outside a small town (TOWN-12). **Cost:** trees 0.7 to 3.1 ms a tile once, before it joins; the rest nothing a step.
- v0.43 (2026-12-30, slice D, the user: "Fill the town"): how a small town's sites are placed, main street with cars at its curbs, the mobile home park, farmsteads with gravel lanes (Slice D; Cost; TOWN-58 new; decisions 46 to 50). A street exactly on the line between two pieces of land was dropped whole, which made old blocks four times too large; it is kept now, in every type. TOWN-06 counts a small town's
  apartments without the homes above main street's shops. **Cost:** under Cost.

- v0.42 (2026-12-30, slice D, the user on an apartment court's entrance): ways in run over the gutter to the street's asphalt (Slice D; TOWN-52). **Cost:** none.

- v0.41 (2026-12-30, slice D, the user on the 14 layouts): walks end where they stop being useful, ways in have their lot's surface, every path ends at a door (Slice D; TOWN-52, TOWN-54; decision 45). Before, 13 of the 14 layouts had walks that went on too far. **Cost:** none per step; up to three boxes a door in the picture.

- v0.40 (2026-12-29, slice D, the user on the first three sites and on what a town needs): 14 layouts instead of 3; walks, clubhouse with its pool, closed lane ends, room for trucks, an old main street, church, school, fire station, town hall with the police (Slice D; Parking; TOWN-54 to 57; decisions 41 to 44). Large stores' strips are 151 m deep. **Cost:** none per step; a site is laid out in 1 to 10 ms, once, by the thread that lays out ahead (*to be timed in a whole town*).

- v0.39 (2026-12-29, slice D): sites, lots, the small town and the country (new section; decisions 38 to 40); TOWN-51 to 53 new; TOWN-16's opening view waits for slice F. Slice D's part approved. **Cost:** under Cost.
- v0.38 (2026-12-29, slice C): a home opened again in a tile that was left is put away at the tile's next turn (Left behind; TOWN-29). Nothing did, so it stayed open, 22 kB, until the storm or something fast came back; found on the 15 km path. No result changes. **Cost:** one look at each home of a left tile every 6 s.
- v0.37 (2026-12-29, slice C, the user): the longest path is 20 km instead of 50 (Decided by the user, 7; the town's map; TOWN-30; Cost).
- v0.36 (2026-12-29, slice C, the user): no half-mile roads that only cross open land (How a town is made, step 5; TOWN-50).
- v0.35 (2026-12-29, slice C, the user): no poles on the side streets of neighborhoods built since the 1970s (How a town is made, step 8; TOWN-49).
- v0.34 (2026-12-29, slice C): memory along a long path as measured, and what it takes for 50 km (Cost).
- v0.33 (2026-12-29, slice C): the heavy engine folds up its copies of homes that no heavy piece is near, without waiting for the storm to leave (Left behind).
- v0.32 (2026-12-29, slice C): who makes what, as built: a thread lays out ahead of the storm, and the page is told what is on a joined tile (One city, many makers; Drawn; decisions 32, 36 and 37). The previews of slices A and B have left the app.
- v0.31 (2026-12-29, slice C): the map that moves as built: the roughness window goes by what the storm can damage and is made ahead of time, the debris map's middle comes along every 3 km; TOWN-28 compares the wind at a roof, since the logarithm of a roughness length near 1 m says nothing.
- v0.30 (2026-12-29, slice C): when a tile is left and when it comes back, as built and tested: by what still moves in earnest and by how much more wind its homes would stand; inside pressure on joining and coming back is the outside's.
- v0.29 (2026-12-29, slice C): slice C's part approved: how tiles are drawn, join the sim, are left behind and how the map moves (Slice C, decisions 31 to 36); positions 25 km out checked (Cost); TOWN-25 and TOWN-28 say what can be measured.
- v0.28 (2026-12-29, the user, who saw a single row of homes between two streets in two ages): streets side by side leave room for two rows of homes (Slice B, TOWN-48, decision 30); TOWN-47 names what can be measured: turns per kilometer turned out alike in the two ages, dead ends and streets all round did not.
- v0.27 (2026-12-29, the user: "I actually do want more variation", and that in the mock-ups every little neighborhood was unique): a quarter from the 1950s on is one to four neighborhoods, each with one of its age's layouts, direction and size (Slice B, TOWN-47, decision 29), in place of one pattern, which for two ages was the same ring round every quarter.
- v0.26 (2026-12-28, slice B): tiles on a town's plan as built (A tile on a town's plan, decisions 27 and 28); limits for what is left over (TOWN-06, 35, 40); a highway along a mile road for only part of a tile has its own cleared land, and no main road is laid on it (TOWN-42); the layout's and the plan's measured cost; why the mixed town keeps its own streets (decision 15); no medians (Simplifications).

- v0.25 (2026-12-28, slice B): exits, junctions and cleared land as built: main roads cross whole or aren't there (Access, TOWN-42, decisions 25 and 26); state highways keep off junctions.
- v0.24 (2026-12-28, slice B): the plan of whole towns as built: land by shares, main roads by tile edge, age by quarter section, outlines broken up (steps 3 and 5, decisions 22 to 24); TOWN-33 leaves a bypass and its own highway out.
- v0.23 (2026-12-28, the user on the four square miles): every home has a garage and a driveway (TOWN-03, decision 20) and a walk to its front door (TOWN-46, decision 21); cars at the curb there too.
- v0.22 (2026-12-28, slice B): what building the tiles changed: homes from before 1950 also face the main roads; side streets of the 1970s to 90s leave a way through by turns, single ones turn into the street beside them and no two dead ends stand side by side (decision 19); drives keep off each other.
- v0.21 (2026-12-28, slice B): slice B's part approved: openings, streets as a graph, patterns and lots by age, two-story homes by age, the preview of four square miles; TOWN-07's range for four-way crossings (decision 18).
- v0.20 (2026-12-28, slice A): the figures for drawing a city, measured again now that the simulated town is drawn only where it is in view (Spec 06 v1.54). Its typed buildings have their doors.
- v0.19 (2026-12-28, slice A): what drawing a city costs is measured (Cost). "Still to find" is replaced by what was found, and the draft corrected where a source says otherwise: a city freeway's median 7.3 m, not 15–18; no freeway curve under 405 m in town and 622 m outside; collectors 9.75 m between curbs, not 11; ways in on main roads 61 to 130 m apart by the road's speed, not 60 everywhere;
  large metros' tallest from 26 stories (Wichita), not 28; the two-lane highway's and the country road's widths.
- v0.18 (2026-12-28, slice A): haze doesn't end the picture while the storm is on: shapes go out to 12 km, and beyond that the ground has the city's color; TOWN-25 says so. The look-only city repeats by whole blocks.
- v0.17 (2026-12-28, slice A): slice A's part approved: how roads are described, looked up and drawn (Shape, Corners, Driveways and walks, Lookup), the turning circle's size, and two previews in the app, a winding street and a look-only city to the horizon. TOWN-09 says out to where the distance is exact. Everything else stays a draft.
- v0.16 (2026-12-28, the user on the mock-ups with parking on every map: a school's lot out by the road, old shops alone on empty land, then one or two of them beside a lot far too large): large stores' lots grow sideways, offices park behind, schools at the building, a small lot for every old row of shops, on main-street blocks sized to their shops,
  ways in for lots of 66 m and more (Parking); TOWN-45 widened.
- v0.15 (2026-12-28, the user on the mock-ups: streets that ran into an exit's ramps): an exit's ramps belong to one road, on cleared land of their own (Interchanges); TOWN-31 widened.
- v0.14 (2026-12-28, the user on the mock-ups): no street that only cuts off a sliver of land (step 6, TOWN-40); newer apartments always on a main road, also beside a freeway, older ones on their grid's streets as they are (step 6).
- v0.13 (2026-12-28, the user on the mock-ups' streets near freeways, on a junction without a way from one road to the other, and on parking): dead ends only where they are worth having, opposite streets joined, straight property lines (step 6); streets alongside freeways only where they join others (Access); main roads that go straight on at a junction (Roads); a freeway that ends
  at another splits wide, with every turn and three bridges (Interchanges, decision 12); parking (Parking, Published data, Cost, decision 13); TOWN-07 and 32 changed, TOWN-33 rewritten around the turns one can make, TOWN-40 to 45 new.
- v0.12 (2026-12-28): the user decided that highway crossings stay flat until Phase 17, in their final layout (Crossings for Phase 17, decision 11).
- v0.11 (2026-12-28, the user on the mock-ups: ramps and streets that didn't connect, awkward apartment blocks, a mobile home park reached through a neighborhood, two towns of one name): a freeway junction as a full cloverleaf that needs one bridge, no main road through it, which road passes over is recorded (Roads); layouts of apartments, mobile home parks, industry and schools, and a last step that joins up loose
  streets (step 6); no road just stops (Access); each name once (Names); dragging never zooms the map; TOWN-04, 13, 14, 27 and 33 widened, TOWN-38 and 39 new.
- v0.10 (2026-12-28, the user on the mock-ups: downtowns have to stand out and have high-rises; a highway stopped in the middle of a metro): downtown as land of its own kind, its skyline by city size, old main streets apart from it (step 5), its color, outline and sign on the map; highways end only at highways, with an exit (step 2); TOWN-32 widened, TOWN-37 new.
- v0.9 (2026-12-28, the user on the mock-ups: empty blocks downtown, colors too alike): how downtown blocks are filled, no zoned land left empty (step 5), the map's six colors; TOWN-35 and TOWN-36 new.
- v0.8 (2026-12-28, the user on the mock-ups: shops lay on top of streets and houses): land for shops set aside before the streets, what stands on it, and the order of the steps as a rule (How a town is made, step 5); TOWN-34 new.
- v0.7 (2026-12-28, the user on the mock-ups again): what a junction of two freeways looks like, a few exits in the country, and no freeways side by side (step 2, Interchanges); TOWN-31 widened, TOWN-33 new.
- v0.6 (2026-12-28, the user on the mock-ups): how highways run, their loops, the cleared land beside them and where one gets on and off (step 2, Access, Interchanges); fewer streets onto main roads; TOWN-31 and TOWN-32 new.
- v0.5 (2026-12-28): paths as long as real ones, by the user's decision: either end can be pulled, up to 50 km or an hour; the simulated map moves with the storm; tiles left behind keep only their result; TOWN-27 widened, TOWN-28 to 30 new.
- v0.4 (2026-12-28): what the map mock-ups showed: small towns are 1.5–2.3 km across, not 3–4 (their published density is that of the city limits, fields included); homes fill about half of a city's land; suburbs of the 1970s to 1990s in 40-acre pieces.
  Corrected: the storm's reach was worked out with the 400 mph what-if's width instead of the EF5's, and the EF5's instead of the EF4's.
- v0.3 (2026-12-28): the user chose a small map of the town to drag the path on; what it shows and does, and TOWN-27.
- v0.2 (2026-12-28): the user wants cities at their real size, whole. A city now has a plan for all of it, a layout for what is in view and buildings where the storm is; the map limit and the cut sides of metros are gone; sizes and housing
  come from whole urban areas; metros have several centers; the storm's place in a big city is open; TOWN-05, 06, 11 and 12 changed, TOWN-21 to 26 new.
- v0.1 (2026-12-28): first draft, with the user's five decisions of that day.
