/** Generated towns (Spec 24): sizes and shares, each with its unit and source. Lengths in m. */

/** A mile: the Plains' survey grid. */
export const SECTION = 1609.344;
/** A tile: a quarter section. */
export const TILE = SECTION / 2;

export type TownType = "rural" | "small" | "medium" | "large" | "major";
/** What a type's towns are drawn from (Spec 24, Types and Published data: whole urban areas, US Census Bureau). */
export const TOWN_TYPES = {
  /** Homes in all; homes a km² of the built-up area; the side of a piece of land that is built up at once; how far the plan reaches from the middle (m). `opensInside`: until
   *  its path is set for it (Slice G), its middle lies over homes, not over the town's middle, where nothing stands yet but grass. `tallest`: nothing
   *  built there is higher (m; a medium city's 18 stories with a penthouse; grows with the types that come in slice G). */
  rural: { homes: [24, 60], density: [390, 390], cell: SECTION / 8, half: 14000, opensInside: false, tallest: 25 },
  small: { homes: [900, 1800], density: [420, 560], cell: SECTION / 8, half: 9656, opensInside: false, tallest: 25 },
  medium: { homes: [23000, 40000], density: [260, 330], cell: SECTION / 4, half: 17000, opensInside: false, tallest: 80 },
  large: { homes: [220000, 435000], density: [370, 400], cell: SECTION / 4, half: 43000, opensInside: true, tallest: 15 },
  major: { homes: [2100000, 2500000], density: [490, 530], cell: SECTION / 4, half: 86000, opensInside: true, tallest: 15 },
} as const;

/** Where a tornado starts whose town lies whole in its way (TOWN-12), m: so far outside the last built-up land on its line, and land this near to the line counts. */
export const PATH_START = { outside: 250, beside: 150 } as const;

/** The tornado's path on the town's map (TOWN-27), m: no longer (the user, 2026-12-29) and no shorter; the least time at full strength (s); and the
 *  steps in which the world's origin follows the path's middle: 12 tiles, so that no path's end lies more than 17 km from it. */
export const PATH = { most: 20_000, least: 2_000, mature: 5, step: 12 * TILE } as const;

/** The outline (TOWN-05): it fills no more than this much of the box round it, and no edge toward the fields is straight for longer (m; estimates). */
export const OUTLINE = { fill: 0.6, straight: SECTION / 2 } as const;

/** Freeways, their exits and what they keep clear (Spec 24, Roads: Access, Interchanges). Lengths in m. */
export const FREEWAYS = {
  /** From the middle to the nearest street: of a freeway, a bypass, a highway that has left its mile road (estimates; an Interstate's own land is some 92 m wide). */
  land: 68,
  landDivided: 50,
  landHighway: 40,
  /** From the middle of a ramp: at an exit, at a junction; and round the middle of a cloverleaf (estimates). */
  landRamp: 40,
  landJunction: 45,
  landCross: 235,
  /** From the middle to the middle of its outer lane, where ramps leave it and come in; to where a loop does (three 3.66 m lanes, half a 7.3 m median). */
  outer: 13,
  lane: 17,
  /** The largest radius of a loop, and how far from the crossing ramps of a junction reach (estimates from maps). */
  loop: 56,
  junction: 540,
  /** How far before and after the road an exit's ramps meet the freeway: the first that has room. */
  exit: [330, 270, 220],
  /** No other main road this near to a ramp. */
  roadToRamp: 36,
  /** A road crosses at no sharper angle (rad). */
  least: 0.5,
  /** Exits (m apart): at highways and at main roads in town, at each in the country, and where that leaves more than `gap` without one. */
  apart: { highway: 1500, town: 1350, country: 5000, countryHighway: 3300, gap: 9500 },
} as const;

/** What a piece of a town's land is for (Spec 24, How a town is made, step 5). */
export const USE = { none: 0, homes: 1, downtown: 2, shops: 3, industry: 4, flats: 5, park: 6, mobile: 7, roomy: 8, open: 9, main: 10, school: 11 } as const;
export type Use = (typeof USE)[keyof typeof USE];

/** How a type's land is shared out. `ages`: the share of its land built up by the end of each age; `flats`, `mobile`: shares of its homes (Published data:
 *  buildings of 2 homes or more, mobile homes); `shops`, `industry`, `park`: shares of its land; `downtown`, `ring`: out to so far from a city's
 *  middle (m) there is downtown, then old main streets and flats. Shares of land and the two distances are estimates. */
export const LAND = {
  rural: { ages: [0.7, 0.9, 1, 1], flats: 0, mobile: 0, shops: 0, industry: 0, park: 0, downtown: 0, ring: 0 },
  small: { ages: [0.5, 0.76, 0.93, 1], flats: 0.08, mobile: 0.05, shops: 0.03, industry: 0.05, park: 0.05, downtown: 0, ring: 260 },
  medium: { ages: [0.2, 0.46, 0.76, 1], flats: 0.21, mobile: 0.025, shops: 0.06, industry: 0.09, park: 0.05, downtown: 400, ring: 900 },
  large: { ages: [0.12, 0.34, 0.68, 1], flats: 0.24, mobile: 0.025, shops: 0.06, industry: 0.09, park: 0.06, downtown: 620, ring: 1400 },
  major: { ages: [0.07, 0.24, 0.62, 1], flats: 0.36, mobile: 0.02, shops: 0.07, industry: 0.1, park: 0.06, downtown: 1000, ring: 2000 },
} as const;
/** The high-rises of a downtown (Spec 24, step 5; Published data, Skylines): how many, the stories of the tallest, those the lowest go down to, and how fast
 *  they get lower (fitted by eye). `width`, `depth`: footprints that fit half a downtown block (m). `off`: how far chance moves one away from the middle.
 *  `behind`, `behindMain`: from the middle of a downtown street, of a main road, to a wall: half its paving and a 4 m sidewalk (m). */
export const SKYLINE = {
  medium: { count: [4, 7], top: [12, 18], low: 7, bend: 0.5, width: [28, 42], depth: [26, 35], off: [0.6, 1.4], behind: 10.1, behindMain: 13 },
} as const;
/** Homes a km² on land of each kind: neighborhoods by age as the tiles come out (a test holds the two together), the rest estimates (half-acre lots,
 *  on an old grid's shallow blocks a little less; courts of two- and three-story flats; flats over and behind old shops). */
export const HOMES_PER_KM2 = { homes: [950, 890, 710, 780], roomy: [390, 300, 300, 300], flats: 2200, mobile: 1000, main: 450, downtown: 800 } as const;

/** Highways (Spec 24, How a town is made, step 2). Lengths in m; estimates from maps of the reference cities unless said otherwise. */
export const HIGHWAYS = {
  /** No freeway bends tighter (TOWN-32; the published least at 70 mph is 622), and none runs straight for longer in town. */
  bend: 900,
  /** Over the last mile before it ends at another. */
  bendLast: 600,
  /** No state highway crosses a freeway nearer to a junction or another highway's exit than this. */
  clear: 800,
  straight: 9000,
  /** Two that cross each other or a third keep this far apart along it; they cross at no sharper angle (rad). */
  apart: 2400,
  angle: 0.67,
  /** Two that go the same way (within some 17°) and this near run side by side; for no longer than this. */
  beside: 6000,
  besideMost: 13500,
  /** An exit or a junction needs this much room on a freeway where another highway ends. */
  room: 1600,
} as const;

/** When a neighborhood was built: before 1950, 1950s–60s, 1970s–90s, since 2000. */
export type Age = 0 | 1 | 2 | 3;

/** Neighborhoods from the 1950s on: subdivisions of 20 to 160 acres, as they were bought and built (estimates; the planning mock-up's were 40). */
export const TOWN_HOODS = {
  /** Shares of the quarter sections that are one neighborhood, two, three; the rest are four. */
  whole: 0.14,
  two: 0.32,
  three: 0.28,
  /** The least width of one (m), and how far a property line lies off the place where the streets would fit exactly (m). */
  least: 340,
  off: 7,
} as const;

export const TOWN_STREETS = {
  /** An old grid's blocks: a sixteenth and a twelfth of a mile (330 × 440 ft; plats of the Plains run 300–400 ft; estimate). */
  blockShort: TILE / 8,
  blockLong: TILE / 6,
  /** Share of an old grid's inner street pieces left out, and of its tiles in which a row of blocks stands half a block out of line (estimates, for Boeing's share of four-way crossings). */
  skipped: 0.14,
  shifted: 0.85,
  /** Streets with a row of homes on each side stand this far apart, never nearer than `rowsLeast`, and no farther than `rowsMost` where there is a choice. */
  rows: 86,
  rowsLeast: 72,
  /** Two streets need this much between their middle lines for a row of homes along each, back to back (m; measured on laid out tiles: at 66 m half of
   *  the homes had no other behind them, from 72 on one in twenty or fewer). */
  rowsTwo: 72,
  rowsMost: 116,
  /** So much farther in than its lots need may the outermost of them lie, to come out at an opening (m). */
  rowsIn: 24,
  /** From a main road's middle to the first street behind it, whose homes back onto the road: half the road's strip, a lot and half a street. */
  behindArterial: 63,
  behindCollector: 55,
  /** From the line between two pieces of land to the first street: a lot and half a street. */
  behindLots: 43,
  /** Where openings on a main road may lie within a quarter mile, as shares of it: at the rows' places. */
  openings: [0.33, 0.55, 0.78],
  /** Chance that two sides share an opening, that a side has a second one. */
  shared: 0.6,
  second: 0.45,
  /** Least radius of a bend, and what a bend is given where there is room. */
  bend: 25,
  corner: 38,
  /** Never tighter than this where a street has little room to turn (m). */
  cornerLeast: 18,
  sweep: 160,
  /** A dead end is at least this long, no other circle within this, and its circle's middle this far from a road's strip or another's lots. */
  endLeast: 90,
  /** What another street leaves of a dead end is at least this long, or goes too. */
  stub: 60,
  endsApart: 128,
  /** A corner of a loop is cut by no more than the first of these (m), or by at least the second: then a dead end leads into the land outside. */
  cornerDeep: [140, 190],
  /** Nor wider than this where neighborhoods meet away from the main roads: their corners would leave land between them that no street reaches (m). */
  cornerIn: 90,
  /** A street that stops in a circle before the one it would end on leaves this much for the homes of both. */
  shortBy: 86,
  endBack: 52,
  /** In suburbs of the 1970s to 90s: chance that two side streets are joined to a loop, and that one alone between two ways out turns into one of them
   *  (always, beside a dead end; estimates, for fewer dead ends than Boeing's shares, by the user's wish). */
  loops: 0.55,
  /** On short land one side has a street fewer than the other, not each across from one: they begin and end this much farther in (m). */
  fewerIn: 12,
  /** What it counts for a side street to leave its way right across from another, and closer to the next than homes on both sides need, against
   *  leaning over by a lot's depth to a place of its own. */
  crossCost: 1.6,
  startsNear: 6,
  /** And never closer than this (m). */
  startsLeast: 48,
  turnsIn: 0.6,
  /** Where streets were cut: two that leave a crossing at less than this (rad), or a crossing this near to another street, are mended by leaving one out, at most
   *  so much street (m); no bend is left tighter than this radius. */
  sharp: 0.95,
  passBy: 30,
  mendMost: 420,
  bendLeast: 14,
  /** Two streets run side by side only this far apart (m; a home needs 28 m from a street's middle to its back wall and 7.5 to the next curb), and none turns back along itself
   *  nearer than this. */
  beside: 36,
  tongue: 44,
  loopLeast: 190,
  /** A block between streets has room for a circle of this radius (TOWN-40). */
  blockLeast: 18,
  /** Land for homes farther than this from any street gets one of its own (m). */
  reachLeast: 140,
  /** No street comes in this near to the end of a side whose first street bends there (m). */
  corners: 105,
  /** Half-acre lots: their streets and blocks are this much larger. */
  roomy: 1.5,
  /** A street into land for works that ends this near to one of the old grid runs on to it; it leaves its road on one of that grid's lines if there is one no farther than this from where it would. */
  joinOld: 60,
  lineOld: 12,
  /** Two streets that meet a third from opposite sides are one, or this far apart. */
  jog: 45,
  /** The same on a main road. */
  opposite: 60,
} as const;

/** Roads of a town. */
export const TOWN_ROADS = {
  /** Width of the strip a road lies in (Spec 24, Roads). */
  strip: { local: 15, collector: 18.3, arterial: 36.6, country: 18.3, highway: 36.6, freeway: 92, divided: 60, ramp: 30, main: 36.6 },
  /** Corner radius where two main roads cross (35 ft; estimate: common for turning trucks). */
  corner: 10.7,
  /** The shortest street with a line of poles, and how far a main road's stands behind its curb. */
  lineLeast: 130,
  /** The first age whose side streets have their lines underground, so no poles (the 1970s: estimate; nearly all new developments of 1998–2008 had them, EIA). */
  buried: 2,
  poleBehind: 1.5,
  /** Along a main road, its first pole's place behind a crossing's rounded corner, and how far the end of the line before it stands from that pole (estimates). */
  poleOff: 3,
  polePair: 4,
} as const;

/** Homes along streets. */
export const TOWN_LOTS = {
  /** From the street's middle to a home's middle (the mixed town's, Spec 05: 13 m behind the 15 m strip's edge). */
  setback: 20.5,
  /** From the edge of a road's strip to a home's middle (Spec 05). */
  front: 13,
  /** Clear ground between two homes: least and most, by age (Wichita's lots by decade: 650 m² before 1940, 750 in the 1950s, 870–990 to the 1990s, 980–1,060 since; at 43 and 36 m deep). */
  gap: [[3.6, 6], [4.6, 8], [7, 12], [7.5, 13]],
  /** The same on half-acre lots. */
  gapRoomy: [24, 44],
  /** And where the piece of land is too small for streets farther apart: wider lots instead of deeper ones. */
  gapRoomySmall: [44, 72],
  /** Never less than this between two homes, nor from a home's wall to a curb it doesn't face, nor to the one it faces. */
  apart: 3.5,
  sideCurb: 6,
  frontCurb: 7.5,
  /** A home's wall stands this much farther from a main road's strip than `sideCurb` less this (its lot ends at the strip). */
  behindStrip: 3.54,
  /** From a home's own ground, its drive and its walk to the land of a building with a lot. */
  fromSite: 0.5,
  /** Between two drives that aren't side by side. */
  driveApart: 1,
  /** Kept free behind each home. */
  yard: 8,
  /** Share of lots left empty (the mixed town's, Spec 05). */
  empty: 0.1,
  /** Share of two-story homes by age (Spec 24, Slice B; estimate: Wichita's record for the order, household surveys for the level). */
  twoStory: [0.25, 0.07, 0.23, 0.32],
  /** Deepest and widest lot from a home's middle. */
  deep: 34.5,
  wide: 15,
} as const;

/** Sites and their lots (Spec 24, Slice D and Parking). Lengths in m; estimates and look only unless a source is named. */
export const LOTS = {
  /** Land for a large store along a main road, its field of parking before it and room for trucks behind; and in small towns half an old block for shops. */
  strip: 151,
  shallow: 46,
  /** Lawn between a lot and its road, and clear ground along a site's other sides. */
  lawn: 3,
  side: 3,
  /** Half a way in's width before it flares (two 12 ft lanes), and the least distance between two of one lot (TxDOT, 40 mph). */
  wayHalf: 3.66,
  waysApart: 61,
  /** Stalls in a row before an island (each site has its own number), how long one is, and the shortest worth having. */
  run: [9, 15],
  island: 1.83,
  /** Past the pavement on the lawn's side. */
  islandPast: 0.3,
  leastIsland: 0.6,
  /** The curbed strip across the end of an aisle: its width. Beyond the last stall there is the row's own island to back out into. */
  cap: 0.6,
  /** No aisle with one way out is longer (150 ft, the longest a fire engine is asked to back out of: International Fire Code 503.2.5). */
  deadEnd: 45.7,
  /** Walk along a large store's front, under a shop's canopy (3 m) and along sheds; a path, and half its width. */
  walkway: 4,
  shopWalk: 3.4,
  shedWalk: 1.8,
  pathHalf: 0.75,
  /** Entry doors of one wall stand at least this far apart (m); where a walk leaves less room for two, one does (a judgment: the length of two rooms). */
  doorsApart: 8,
  storeDepth: [30, 42],
  storeLeast: 30,
  smallShop: { width: [16, 21], depth: [11, 14.5] },
  /** A row of shops: its depth, the shortest, and the shallowest wing. */
  shops: { depth: [14, 20], least: 20, wing: 11 },
  /** Stalls by floor, homes and seats (Spec 24, Parking): shops and large stores a m², apartments a home, sheds one for so many m² up to the first ones and then for so many more. */
  rate: { shop: 0.043, office: 0.037, church: 0.085, school: 120, fire: 45, store: 0.051, flat: 1.5, shed: 93, shedMore: 460, shedFirst: 1900 },
  /** Floor for each apartment, stairs and walls with it (m²). */
  homeFloor: 90,
  /** Shares of stalls taken, at the building's end and at the far one (Spec 23, as in the mixed town). */
  taken: { shops: [0.75, 0.15], flats: [0.4, 0.4], yards: [0.35, 0.35], trailers: [0.5, 0.5] },
  /** Apartments: from the land's edge to a building, a building's depth, from it to the stalls, its width by plan and at least, between two, the green inside, and how
   *  much the widths of a site's buildings differ. */
  flats: { edge: 6, depth: [12.5, 14.5], walk: 5, width: 46, least: 20, gap: 9, green: 16, vary: 0.18 },
  /** A clubhouse on a court's lawn, one story: its width; behind it a pool of 6 × 12 m (20 × 40 ft, a common size for a small public one) with this much deck round it. */
  clubhouse: 18,
  pool: { long: 12.2, wide: 6.1, deck: 3 },
  /** On a site's lawns a tree about every so many m, none nearer to a wall, nor to pavement. */
  greenTrees: 13,
  greenClear: 5,
  greenPaved: 2.5,
  /** A truck court: from the docks to the far side with its row of trailers (56 with, 40 clear without); a trailer's place; half its way in's width; the middle of the free
   *  ground between trailers at the docks and those opposite; how far a store's reaches along its rear wall and past it; floor for each dock (10,000 sq ft), a store's docks, and how much of the court's far end
   *  has neither docks nor trailers: a truck goes on past its dock before it backs up;
   *  the tightest turn of a tractor's rear axle (AASHTO's WB-67). */
  court: { deep: 56.5, clear: 40, trailer: 4, trailerLong: 16.2, wayHalf: 5.5, middle: 28.4, long: 76, floor: 930, store: 2, past: 36, turn: 11.2 },
  /** Old main streets: the sidewalk before the shops, a shop's width and depth, the least stalls behind them, and how many cars stand at the curbs round a block this
   *  long along the street; and how many of them are weak, the rest standard (Spec 22 v1.26). *(estimate)* */
  main: { walk: 3.5, width: [9, 18], depth: [18, 28], least: 12, curb: 45, block: 100, weak: 0.75 },
  /** Cars at the curb before them: a place's length (22 ft), how far from a side street's curb the first one begins, clear of a drive, and the share taken *(estimate)*. */
  curbside: { place: 6.7, corner: 9, drive: 2.5, taken: 0.5 },
  /** Mobile home parks: a lane's width, from it to a home and behind one, the room a home's own ground takes along the lane, the longest home, beside a home to its
   *  car's place, that place's half width and length, how far lanes keep from the middle of the main roads round the park (the user, 2026-12-28), how deep one is at most;
   *  shares of empty places, of double-wides and of places with a car (Spec 05, Spec 23). */
  park: { lane: 6.4, setback: 3, behind: 1, space: 14, long: 23, beside: 0.95, car: 1.45, carLong: 10, clear: 40, deep: 160, empty: 0.1, double: 0.18, taken: 0.55 },
  /** Fire stations: doors, how wide a bay is with its door, depth, and the apron before the doors, longer than an engine (12 m). *(estimate)* */
  fire: { doors: [2, 3], bay: [7, 7.8], depth: [17, 22], apron: [13, 17] },
  /** A town hall with the police: width, depth, lawn before it. *(estimate)* */
  hall: { width: [19, 30], depth: [18, 21], lawn: [6, 11] },
  church: { lawn: [7, 13] },
  /** Schools: the lawn before the drive to its doors and round the building, and the strip along the walk where buses stand. */
  school: { lawn: [5, 26], side: 9, bus: 3.4, buses: 4 },
  /** Yards of small works: between their buildings, and the buildings. */
  yard: { wide: [24, 30], width: [18, 34], depth: [14, 22] },
} as const;

/** A medium city's downtown (Spec 24, Slice F: downtown blocks and shops along main roads). Lengths in m; estimates (look) unless a source is named. */
export const DOWNTOWN = {
  /** Its outline: how many blocks; how much farther out than it lies a block counts at most, by each of two waves round the middle and by its own share; and along
   *  a main road out of the middle, how much of its distance counts. */
  blocks: [22, 32],
  waves: [0.05, 0.25],
  uneven: 0.15,
  road: [0.62, 0.95],
  /** Of the old blocks right beside it, how many are shops and offices from curb to curb, only looser. All others have houses. */
  round: 0.3,
  /** The belt between those and the neighborhoods, one, two and three blocks out: how often the next lot along a street has a small shop or an office, the others
   *  houses; and between two such lots so many houses, each about this wide with its yard, with this much more. */
  belt: { share: [0.55, 0.3, 0.12], houses: [1, 3], house: 17, more: 5, apart: 3 },
  /** Sidewalk round a block. */
  walk: 4,
  /** Corners of its streets (NACTO's Urban Street Design Guide: 10 to 15 ft in cities). */
  corner: 4.6,
  /** Between the backs of a block's two rows of buildings, how deep those are, and how much shallower some are. */
  court: [25, 31],
  row: [19, 30],
  vary: 5,
  /** Shops across a block's short sides, beside the drive: the narrowest and the widest, how deep; where none stands, this much stays free of cars; how many there are, by
   *  the middle, at downtown's edge and in the loosest blocks round it; nothing opens in a row this near them; and on the grass of an open end a tree this far from the walls. */
  ends: { width: [9, 24], depth: [16, 22], open: 14, share: [1, 0.45, 0.15], clear: 4, tree: 4.4 },
  /** Of 5 or 6 stories: how many of the buildings by the city's middle; none at the edge. */
  tall: { share: 0.16, width: [25, 34], least: 20, stories: [5, 6] },
  /** Offices: how many by the middle and at the edge; shares with 2 stories and with up to 3 there, the rest have 4. */
  low: { share: [0.45, 0.22], width: [14, 32], depth: [18, 30], stories: [[0.2, 0.6], [0.65, 0.93]] },
  /** Old brick shops: shares with one story and with up to two by the middle and at the edge, the rest have 3. */
  old: { width: [9, 18], depth: [18, 28], stories: [[0.2, 0.7], [0.65, 0.95]] },
  /** What opens in a row of buildings; shares by the middle, at downtown's edge and in the loosest blocks round it. A small lot: how far from the city's middle at
   *  least, how many of the rows have one, the walk on both sides of it. A green: how many of the rows, how wide (at most: by how far out), its trees one behind the other so far apart. */
  gap: { from: 120, share: [0, 0.4, 0.5], walk: 1.2 },
  green: { share: [0.1, 0.65, 0.85], width: [12, [16, 26, 30]], trees: 8.5 },
  /** A side yard between two buildings: how many of the walls that would touch, how wide (at most: by how far out); up to `paved` wide it is a way through to the lot. */
  yard: { share: [0, 0.75, 0.95], width: [3, [5, 16, 20]], paved: 4.5 },
  /** Shares of stalls taken (Spec 23, as downtown in the mixed town). */
  taken: [0.6, 0.6],
} as const;

/** Land for shops, apartments and mobile homes in a medium city (Spec 24, Slice F). Lengths in m; estimates (look) unless a source is named. */
export const CITY_LAND = {
  /** From a main road's strip: how deep the land of large stores is, and that of rows of shops, small shops and offices. */
  deep: 151,
  shallow: 82,
  /** Offices: floor (m²), stories, how deep, the lawn before them. */
  office: { floor: [1000, 2600], stories: [2, 3], depth: [18, 25], lawn: [7, 13], gap: [3.5, 8], least: 24, most: 42 },
  /** Apartments on an old lot, their cars behind them: the same (half an old block is 42 m deep). */
  walkUp: { floor: [620, 1600], stories: [2, 3], depth: [12.5, 14], lawn: [3.2, 4.6], gap: [3.5, 4.2], least: 22, most: 42 },
  /** How many of these are old brick with flat roofs (the user, 2026-12-30), and their sizes: long side to the street, no longer than the brick fits. *(estimates, look)* */
  brickWalkUp: { share: 0.5, floor: [700, 1400], stories: [2, 3], depth: [12.5, 15], lawn: [3.2, 4.6], gap: [3.5, 4.2], least: 20, most: 32 },
  /** A small shop or office on an old lot of its own, its cars beside it: how deep such a lot may be (half an old block), the lawn before it; and of each kind how
   *  wide and deep, its stories, and how many of them there are. */
  lone: {
    deep: 40,
    lawn: [4.5, 8.5],
    /** Behind it, as far as there is room; and on its lawns so many of the trees that fit, as on the lots of the houses round it. */
    yard: [4, 14],
    trees: [0.7, 1],
    kinds: [
      { type: "oldBrick", width: [10, 14], depth: [14, 19], stories: 1, share: 0.34 },
      { type: "oldBrick", width: [11, 15], depth: [15, 20], stories: 2, share: 0.16 },
      { type: "stripMall", width: [14, 20], depth: [11, 14.5], stories: 1, share: 0.24 },
      { type: "lowRise", width: [14, 18], depth: [14, 17], stories: 2, share: 0.26 },
    ],
    /** The same with apartments: four to a building, and more; half of them old brick with flat roofs (the user, 2026-12-30), narrow ends to the street. */
    flats: [
      { type: "apartments", width: [15, 19], depth: [12, 13.5], stories: 2, share: 0.24 },
      { type: "apartments", width: [24, 34], depth: [12.5, 14], stories: 2, share: 0.18 },
      { type: "apartments", width: [24, 30], depth: [12.5, 14], stories: 3, share: 0.08 },
      { type: "oldBrick", width: [10, 13], depth: [15, 19], stories: 2, share: 0.26 },
      { type: "oldBrick", width: [11, 14], depth: [15, 20], stories: 3, share: 0.24 },
    ],
  },
  /** Apartments on old blocks: how often the next lot along a street has some, houses between; how many of them are small buildings, and courts whose rows are so long; as deep as
   *  a block is, less a yard. (Fitted to the homes a km² the plan counts on.) */
  oldFlats: { share: 0.7, small: 0.36, court: 0.15, long: [38, 45], deep: 80 },
  /** Newer courts along a main road: how wide one with a drive right round it is, at least and at most, and how deep. */
  courts: { ring: [146, 188], least: 134, ringDeep: [128, 172] },
  /** Works: how far from the middle of the busier road beside them their own street runs (room for a shed with its court on that road and one on the street), or how far off the middle of
   *  their land where there is no such road; how far before its end the street does, clear of a highway's land by so much, and the shortest worth having; how deep a lot may be, how
   *  many of the lots still are empty, and what comes on the others: large sheds along the road and along the street, trucks' yards; the rest are small works. */
  works: { behind: [272, 292], off: 14, end: 34, clear: 24, least: 110, deep: 150, empty: 0.16, sheds: [0.6, 0.38], trucks: 0.17 },
  /** Behind a corner's shops: a street like that, room for a large store between it and the busier road (from that road's middle), and the shares of the lots along it with offices and with rows of
   *  shops behind their cars; the rest have small shops or offices on their own, and a few are still empty. *(estimate)* */
  behindShops: { behind: [236, 254], off: 14, end: 34, clear: 24, least: 90, deep: 150, empty: 0.08, office: 0.55, plaza: 0.2 },
  /** Shops on the old blocks: along the streets the shares of the lots with offices, a row of shops, and small ones on their own. *(estimate)* */
  oldShops: { office: 0.4, row: 0.2 },
  /** A trucks' yard: a small building by the road, behind it two rows of trailers so long with a lane between them wide enough to back out into. */
  truckYard: { width: [14, 22], depth: [12, 18], lawn: [4, 11], rows: [44, 88], lane: 23 },
  /** Mobile home parks: how deep. */
  park: { deep: [205, 260] },
  /** Schools: people to each (2,200 to 3,500 in Texas and the US), how many are high schools (27 for 100 elementary ones and the middle schools round Wichita; estimate), the least share
   *  of its piece of land that highways leave it; m of chance in choosing them, and how far from the middle the first high school is about; stalls for each m² of a high school's floor (one for every
   *  4 seats of 12 m²), and how deep its lot goes. The hospital: people to each (one for 25,000 to 45,000 in medium cities, here one with 8 stories), about how far from the middle and from the next; stalls for each m² of floor *(estimate)*.
   *  The mall: stalls for each m² of all its floor (4.3 per 100 m² of what is let, four fifths of it; estimate). */
  civic: {
    schools: { people: 2900, room: 0.6, high: 0.18, luck: 500, first: 1800, rate: 1 / 48, deep: 140 },
    hospital: { people: 50000, from: 1100, apart: 5000, luck: 700, rate: 0.022, deep: 150, lawn: [9, 20] },
    mall: { rate: 0.034 },
    /** People to a fire station (a metal building with two or three engines: one for 10,000 to 15,000 in cities; estimate), about how far from the middle the first is (m), and the luck in choosing them. */
    fire: { people: 13000, first: 900, luck: 500 },
    /** People to a church with a building of its own: one for 580 in medium cities, of which a third meet in shops, schools or halls *(estimate)*. */
    churches: { people: 870, luck: 500, deep: 90 },
    /** How deep the land of a school may be (m). */
    land: 170,
    /** Parts of a school or hospital that stand no farther back from its walk than this (m) have doors there. */
    back: 8,
  },
  /** Playing fields at schools (m; Spec 24, Ball fields). Football with its two end zones, lines every 5 yards, and the 400 m track round it: straights, the radius of its inner edge, how wide
   *  (NFHS; World Athletics' standard track, eight lanes). Baseball and softball: how far the fence is, how far apart the bases, the radius of the infield's bare soil round the pitcher's plate, of that round
   *  home plate and of the mound, and how far the soil goes on past the foul lines (NFHS rule 1-2; softball infields are all bare). Soccer: a high school's and one for younger players. */
  fields: {
    football: { long: 109.73, wide: 48.77, zone: 9.14, yards: 4.572, track: { straight: 84.39, radius: 36.5, wide: 9.76, chords: 18 } },
    baseball: { fence: 94, bases: 27.43, soil: 28.96, home: 3.96, mound: 2.74, past: 3.4 },
    softball: { fence: 61, bases: 18.29, soil: 18.29, home: 0, mound: 0, past: 1.2 },
    soccer: { high: [100, 59.4], small: [73.2, 45.7], area: [0.165, 0.62] },
    /** Round every field, to the next one and to a school's lot; to a street's curb. */
    apart: 9,
    curb: 12,
    /** What a high school and the other schools have, the largest first. */
    high: ["track", "baseball", "softball", "soccer"],
    other: ["softball", "smallSoccer"],
    /** How many of the tracks are red; the rest are black. *(estimate)* */
    red: 0.65,
  },
  /** A row of shops behind its own field of rows that lead to the doors: double rows, how deep the shops are, and the lane behind them. */
  plaza: { modules: [3, 5], depth: [15, 21], lane: 6.1 },
} as const;

/** How a small town's sites are placed (Spec 24, Slice D: the small town). Lengths in m; estimates unless a source is named. */
export const SMALL_TOWN = {
  /** From a street's curb to the edge of its strip, where a site's land begins. */
  verge: 3.54,
  /** Between two sites, between one and the edge of its piece of land; places along a road are looked at this far apart; no site is narrower or less deep. */
  between: 5,
  apart: 3,
  edge: 1,
  step: 4,
  least: 40,
  shallow: 30,
  /** A church stands within this of the end of its block. */
  corner: 30,
  /** Tries to fill a front. */
  tries: 14,
  /** A block belongs to main street with this much of it on its land; one block of shops wall to wall for so many homes, at least four. */
  main: { own: 45, homes: 260 },
  /** People a home, and for each church (Published data: one for every 190 to 400 people in small towns, though many of those are out of town or in houses); how
   *  deep its land may be, half a block; and as far apart as they need to be to be looked for no longer. */
  people: 2.5,
  church: { people: 500, deep: 58, apart: 300 },
  /** The hamlet of a rural map: how many shops stand at its crossing, how far apart at least, and how far from it at most (look). */
  hamlet: { shops: [1, 2], apart: 70, reach: 260 },
} as const;

/** Tiles of a generated town that is built as the storm comes (Spec 24, Slice C). Lengths in m. */
export const TOWN_TILES = {
  /** Built when the storm's reach is this near, folded up again once it is this far past. */
  ahead: 120,
  behind: 400,
  /** Laid out when the storm's reach is this much farther away still: a tile, or this many of its homes, a damage step. */
  prepare: 500,
  homes: 48,
  /** The tile under a piece lower than `low`, and those within `side` of it, are built: in the time between two looks (`pieceEvery` damage steps, 0.2 s)
   *  nothing falls or flies as far. */
  low: 60,
  side: 60,
  pieceEvery: 6,
  /** Tiles to leave behind are looked for every so many damage steps (1 s). */
  leaveEvery: 30,
  /** A tile is left behind only if nothing in it would fail with the wind this much stronger (m/s), from whatever side. */
  calm: 3,
  /** What moves slower than this (m/s) neither keeps a tile nor brings one back: debris creeps along a wall for half a minute after the storm. */
  slow: 1,
  /** The roughness window reaches this far (m) beyond what the storm can damage, upwind: the wind at a roof is then within 0.02% of what a window
   *  reaching 3 km farther gives (TOWN-28). A new one reaches `spare` m farther still, so that it holds for a while. */
  fetch: 600,
  spare: 400,
  /** The next one is begun this much sooner (m): several times the steps it takes, at the fastest storm. */
  early: 100,
  /** Its paved shares are counted at points this far apart (m). */
  shareStep: 5,
  /** Laid-out tiles a thread keeps for the next time they are asked for. */
  keep: 72,
} as const;
