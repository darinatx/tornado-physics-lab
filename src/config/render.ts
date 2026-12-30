/** Rendering and visualization constants (Specs 06, 07). */
export const RENDER = {
  /** Ground plane size (m, square). */
  groundSize: 12000,
  /** Arrow length at or above the EF5 threshold (m). */
  maxArrowLength: 34,
  /** Max arrow width (m). */
  maxArrowWidth: 7,
  /** Arrows are drawn within this distance of the tornado (m, half-width of a square). */
  arrowRange: 1000,
  /** Arrow grid spacing (m). Spec 07 arrowGridSpacing. */
  arrowGridSpacing: 40,
  /** Wind sampling height for arrows (m). Spec 07 arrowHeight. */
  arrowHeight: 10,
  /** Height arrows are drawn at, just above the ground (m). */
  arrowDrawHeight: 1.5,
  /** Dust tracers (Spec 06 v1.6): the count follows the total dust emission (tracers per
   *  m²·(m/s)³ of ∫F dA, ~8,600 for a typical tornado since Spec 01 v1.10), within [tracerMin, tracerCap];
   *  the cap is the measured frame budget. */
  tracersPerEmission: 7.8e-8,
  tracerMin: 2000,
  tracerCap: 40000,
  /** Dust can lift within this many R_max of the axis (the damage range, Spec 03). */
  dustRangeRmax: 6,
  /** Seconds between dust surveys. */
  dustSurveyEvery: 0.25,
  /** Dust sprite size (m). */
  tracerSize: 45,
  /** Dust tracers in the structure lab (more, smaller: it's viewed from tens of metres,
   *  where 45 m sprites would fill the screen; visual only). */
  labTracerCount: 12000,
  /** Lab dust sprite size (m). */
  labTracerSize: 14,
  /** Ground wind needed to loft dust (m/s). */
  dustLiftSpeed: 25,
  /** Ground wind above dustLiftSpeed that gives the debris cloud its full strength (m/s): the
   *  storm view's ramp since Spec 11, now on the ground wind (Spec 06 v1.24). */
  dustRamp: 35,
  /** REND-31 (Spec 06 v1.28): the storm view's ground dust layer, read from a table of the ground
   *  wind at `radii` distances from the axis (0 to `reach`·R_max, evenly) and `bearings` bearings;
   *  it thins out from `fadeStart`·R_max to `fadeEnd`·R_max, inside the tornado grid's 3.3·R_max. */
  groundDust: { radii: 10, bearings: 12, reach: 3, fadeStart: 2.5, fadeEnd: 3.2, share: 0.35 },
  // (share: the layer's density at full flux, as a share of the debris column's: spread through
  //  the inflow layer rather than converged into the core, the same flux is more dilute)
  /** The softness of the condensation funnel's edge, as a share of its radius (REND-20, v1.26). */
  funnelEdge: 0.15,
  /** Dew-point depression of the air flowing into the tornado (°C), the Display setting "Inflow
   *  humidity" (Spec 06 v1.24): rain-cooled inflow near tornadoes is typically 1–3 °C
   *  (Markowski, Straka & Rasmussen 2002, MWR 130). */
  inflowDpd: { default: 2, min: 0.5, max: 8, step: 0.5 },
  /** Lifting condensation level per °C of dew-point depression (m/°C): Espy's rule. */
  lclPerDpd: 125,
} as const;

/**
 * How the storm view's funnel forms (Spec 06 v1.68, REND-71 to REND-73). Source: set by eye against photographs and
 * films of forming, mature and dying tornadoes, in the mock-up the user reviewed (Spec 06, decision 35). Drawing only.
 */
export const FUNNEL_FORM = {
  /** The tip's fastest way down and up (m/s). */
  tipDown: 45,
  tipUp: 22,
  /** The radius a new stretch starts with (m), and how fast it thickens and thins: m/s, plus a share of its radius a second (1/s). */
  rope: 14,
  thicken: 2.5,
  thickenShare: 0.06,
  thin: 4,
  thinShare: 0.1,
  /** The longest step in time it grows through (s): over a longer one, or back, it is the rule's at once. */
  jump: 1.5,
  /** Rain-cooled, damp air reaches the tornado from `dampFrom`, over `dampOver` (s of its life); before it, ordinary inflow. */
  dampFrom: 14,
  dampOver: 34,
  /** It is unsettled until `settleFrom`, and has settled `settleOver` later (s of its life). */
  settleFrom: 34,
  settleOver: 40,
  /** How much an unsettled funnel's dew-point spread swings (°C), and the driest and dampest it gets to (°C). */
  surge: 1.15,
  minDpd: 0.5,
  /** Its reach at the wall cloud as it starts, as a share of the grown one's (–). */
  neck: 0.14,
  /** How far under the wall cloud's base it starts to open like a trumpet (m). */
  flare: 300,
  /** How far an inner vortex's tube may reach, as a share of the funnel's radius (–, REND-72). */
  tubeReach: 1.05,
  /** Storms whose inflow cloud is below this (the preset's `inflow`, –) have next to no rain-cooled air: LP (REND-73). */
  dryInflow: 0.3,
  /** An LP storm's inflow: its dew-point spread at least (°C), and the funnel's reach at the ground and at the wall cloud, as shares of a Classic storm's (–). */
  dryDpd: 4,
  dryFoot: 0.22,
  dryTop: 0.62,
  /** The debris cloud's top climbs and sinks at most this fast (m/s), and stands this share lower while the funnel is unsettled (–). */
  dustRise: 12,
  dustFall: 2.5,
  dustLow: 0.62,
  /** The low whirl before the wind lifts dust everywhere: its strength at most (–), from this ground wind on (m/s), over this much more (m/s). */
  whirl: { strength: 0.45, from: 13, over: 24 },
  /** How far the height differs at which patches of its air condense (km): settled, and more while it forms (125 m per °C). */
  patch: 0.015,
  patchForming: 0.14,
  /** How far its top leans from its foot toward the wall cloud's middle (km): settled, and more while it forms. */
  lean: 0.05,
  leanForming: 0.13,
  /** The dying funnel's bend (km), growing over `bendOver` s from `bendBefore` s before the tornado's end. */
  bend: 0.22,
  bendBefore: 75,
  bendOver: 40,
} as const;

/**
 * How the storm view's cloud and rain look (Spec 11 v2.13). Source: set by eye against photographs and films in the mock-up the user reviewed (Spec 11, Decisions), unless said. Drawing only.
 */
export const STORM_LOOK = {
  /** The most cloud pieces, and how many of them the rain cloud leaves free for the updraft's own (–, STORM-34). */
  pieces: 9400,
  updraftRoom: 300,
  /** How far the wall cloud hangs, as a share of the storm model's (–). */
  wallHang: 0.95,
  /** The low-level mesocyclone that turns the wall cloud: its peak wind (m/s) from `r0` to `r1` km of the tornado's axis (STORM-35). */
  lowMeso: { v: 24, r0: 0.55, r1: 1.2 },
  /** Rain leans by the wind over this fall speed (m/s), at most this far (km per km of height, STORM-36). Drops of 2 to 4 mm fall at 6.5 to 9 m/s (Gunn & Kinzer 1949). */
  rainFall: 8,
  rainLeanMax: 1.1,
  /** The map of it: points a side, over this many km of the storm. */
  leanMap: { n: 64, size: 40 },
  /** Single drops round a camera in the rain: how many at most, and the box they fill (m). */
  drops: { n: 7000, box: 26 },
} as const;

/** Free camera (Spec 06 v1.7). */
export const CAMERA = {
  /** Lowest camera height: eye height (m). */
  minHeight: 1.7,
  /** Closest zoom to the orbit point (m). */
  minDistance: 2,
  /** Farthest zoom (m): far enough to watch the whole parent storm (~50 km across) grow (Spec 11;
   *  was 15 km, the town alone). */
  maxDistance: 120_000,
  /** Flying speed per metre of camera height (1/s), and its limits (m/s). */
  flySpeedPerMetre: 1.2,
  flyMinSpeed: 10,
  flyMaxSpeed: 1000,
  /** Shift multiplies the flying speed. */
  fastFactor: 4,
  /** Turning in place: radians per pixel of right-drag, arrow-key rate (rad/s), and the
   *  steepest look up or down from level (rad, 85°). */
  turnPerPixel: 0.004,
  turnRate: Math.PI / 2,
  maxPitch: (85 * Math.PI) / 180,
  /** Starting view (REND-17, Spec 06 v1.13): over the town center this high (m), facing the
   *  spawn (a viewing choice at the user's request, not physics: clears the houses and trees
   *  and shows the town's layout). */
  startHeight: 100,
  /** It looks at the spawn's axis this far up, as a share of the cloud base. */
  startLookUp: 0.4,
  /** A tornado that starts nearer to the world's middle than the first or farther than the second (m; every preset over a small town or a hand-made one lies between) is seen from so
   *  far down its path instead. */
  startBetween: [1500, 4000],
  startAhead: 2800,
  /** Turning follow on turns the camera to the core over this long (s, eased; REND-19): quick
   *  enough to feel immediate, slow enough not to snap. */
  followTurnTime: 0.6,
} as const;

/** How the ground track's changed tiles go to the graphics card (Spec 06 v1.47, REND-43). */
export const TRACK_DRAW = {
  /** Looked for this often (ms). */
  everyMs: 250,
  /** At most this many in one draw: 256 kB, and 0.6 ms of work on the M5. */
  rows: 64,
  /** Spread over this many draws, if that is enough: 0.2 s at 60 a second. */
  over: 12,
  /** Tiles that have a row at most: as many as a texture may have (WebGL 2 on every laptop), 84 MB. A violent tornado leaves some 900 a kilometer. */
  most: 16_384,
  /** Side of the texture that says which row a tile has (tiles, a power of two). It repeats: the ground within half of it round the camera is drawn right, 16 km. */
  index: 512,
  /** Which tiles have a row is settled anew when the camera has moved so far (m). */
  step: 500,
} as const;

/** Bodies drawn between the sim's states (Spec 06 v1.45, REND-40). */
export const DISPLAY = {
  /** States kept to draw between: at 22 a second and the longest lag (0.2 s) about 5 are needed, at one a draw of a 120 Hz screen 24. */
  statesKept: 24,
  /** A body that moved less than this between two states (m) hasn't gone through anything; also how far into a wall or slab a body
   *  leaning or lying on it may sit (the pass-through check's tolerance, Spec 10). */
  still: 0.02,
  /** Faster than anything flies (m/s; the fastest a piece has gone is 122, Spec 08 SIM-18): such a move is a jump, not a way. */
  fastest: 150,
  /** How fast a body ahead of the drawn moment goes on until the moment has caught up with it (× its speed). */
  catchUp: 0.5,
} as const;

/** The storm layer's frame budget (Spec 11 STORM-14): its share of the 16.7 ms frame at 60 fps
 *  (Spec 00), measured at the reference drawing-buffer size. */
export const STORM_FRAME = {
  /** CPU per frame (ms): parcel step, splat submission, rain grid and radar request, pass setup. */
  cpuMs: 6,
  /** GPU per frame (ms): splat, bakes, the sim scene's extra cost, volume march and composite. */
  gpuMs: 8,
  /** Reference drawing buffer (px): a 1080p mid-range laptop display at pixel ratio 1. */
  refWidth: 1920,
  refHeight: 1080,
} as const;

/** When the storm's grids are rebuilt (Spec 11 v1.6, STORM-19): once the fastest cloud could have
 *  moved `lag` since the last rebuild. */
export const STORM_BAKE = {
  /** Fastest cloud motion in the storm model (m/s): anvil-level wind 28 m/s, mesocyclone ~28 m/s
   *  and updraft 22 m/s (render/storm/simpleClouds.ts), ~36 m/s combined, rounded up. */
  fastestCloud: 40,
  /** How far it may go between two rebuilds (m; v2.8, 2 before): about one cloud-layer pixel at 3 km (2.5 mrad a pixel at High on a
   *  1920 × 1080 buffer), blended over ~7 traced frames. Chosen by comparing pictures and motion drawn from the same moment
   *  (Spec 11, "Grids rebuilt less often"). */
  lag: 8,
  /** The same while the storm waits for a tornado (m; v2.13): at real time it is then rebuilt every `maxEvery` frames, as when it stood still. Measured:
   *  at `lag` the waiting storm took up to 36% longer to draw than one that stood still. */
  waitingLag: 24,
  /** Most frames between rebuilds while the storm moves: a rebuild refreshes part of each grid, so
   *  this bounds how stale its lighting gets (~0.27 s at 60 fps; v2.8, 8 before). */
  maxEvery: 16,
  /** What a layer takes, to share a rebuild evenly among frames (µs; v2.7): each layer's own draw, a layer of parcels, and for each
   *  cell baked. From the bakes timed with one switched off at a time (Spec 11, "Bakes only where the cloud is": skylight 6.4 ms for 0.43
   *  million cells, density 5.2 for 2.1, sunlight 2.6 for 1.3). Only the evenness depends on them. */
  cost: { layer: 10, parcels: 30, density: 0.0024, light: 0.002, sky: 0.015 },
} as const;

/** When the tornado's own grid is rebuilt (Spec 11 v2.8, STORM-30). */
export const TORNADO_BAKE = {
  /** How far its air, at its peak wind, may move between two rebuilds (of one of the grid's cells). A layer is then at most one cell
   *  behind when it is replaced, which is as far as reading the grid between its cells spreads what a cell holds. */
  lag: 0.5,
  /** Fewest frames between rebuilds: density and shadow take a frame's worth each, as when they took turns every frame. */
  minEvery: 2,
  /** Most frames between rebuilds (as the storm's grids). */
  maxEvery: 16,
} as const;

/** Phones and tablets (Spec 21): layout modes and touch sizing. */
export const MOBILE = {
  /** Width at and above which the layout is Wide, today's desktop layout (CSS px; Spec 21). */
  wideMinWidth: 1024,
  /** Width below which the layout is Compact (phones in portrait) (CSS px). */
  compactMaxWidth: 600,
  /** Height below which the layout is Landscape compact (phones sideways) (CSS px). */
  landscapeMaxHeight: 500,
  /** Smallest hit area of a control with a coarse pointer (CSS px): Apple HIG 44 pt, WCAG 2.5.5. */
  touchTarget: 44,
  /** Smallest text size with a coarse pointer (CSS px). */
  minFontPx: 12,
  /** Gap between panels and from the screen's edge in the compact modes (CSS px). */
  gap: 8,
  /** Wide and Medium: the left column's and control panel's widths (CSS px). Wide is Spec 07's. */
  wideLeftWidth: 290,
  widePanelWidth: 300,
  mediumLeftWidth: 240,
  mediumPanelWidth: 280,
  /** Wide and Medium: today's offsets (CSS px; Spec 07 v1.10): the columns 16 from the edges, the
   *  panel 15 from the right (lil-gui's own), the bottom column 14 up and 12 clear of its sides,
   *  the radar 12 from the corner. */
  edge: 16,
  panelRight: 15,
  bottomColBottom: 14,
  colGap: 12,
  radarInset: 12,
  /** Compact: the sheet's half height (share of the viewport height). */
  sheetHalf: 0.5,
  /** Compact: the sheet's drag handle height (CSS px). */
  sheetHandle: 20,
  /** Compact: the readout strip's tallest (share of the viewport height). */
  stripMax: 0.4,
  /** Landscape compact: the drawer's width, min(px, share of the width). */
  drawerMaxWidth: 340,
  drawerMaxShare: 0.45,
} as const;

/** Touch gestures (Spec 21 v1.2). Tap slop and timeouts follow Android's ViewConfiguration
 *  (touch slop 8 dp, tap and double-tap timeouts 300 ms), which iOS's recognisers match closely. */
export const TOUCH = {
  /** A tap moves less than this (CSS px)… */
  tapSlop: 8,
  /** …and lifts within this (ms). */
  tapTime: 300,
  /** A second tap within this (ms) of the first, and this close (CSS px), is a double tap. */
  doubleTapTime: 300,
  doubleTapSlop: 30,
  /** Two-finger movement (CSS px) that classifies the gesture as pinch, twist or tilt (MOB-05). */
  lock: 10,
  /** Three-finger height drag: this many CSS px equal one second of ↑/↓ (MOB-07; a design
   *  choice: a thumb-length drag of ~200 px is a short key press). */
  heightPxPerSecond: 200,
  /** Double tap: the flight's length (s, eased) and the share of the distance to the point
   *  that remains at its end (map-app double-tap zoom). */
  flyTime: 0.6,
  flyKeep: 0.5,
} as const;

/** What of the town is drawn (Spec 06 v1.54, REND-51): the cells of the ground that can be in the picture. */
export const TOWN_CELLS = {
  /** A cell's side (m): about a generated town's (TOWN_VIEW), some 60 houses. */
  size: 290,
  /** Hidden things between two runs of cells are drawn along if they have at most this many triangles: some 0.01 ms of the graphics card's time, as
   *  much as one more draw takes of the main thread's (M5, Phase 16 slice A). */
  gap: 15_000,
  /** Slots to a buffer on the graphics card (REND-54): 0.3 MB of places. Changing a part of a buffer in use costs what copying all of it does, 0.2 ms a MB
   *  (Apple M5); each block more is one more draw. */
  block: 4096,
  /** Slots made later (a damaged house's new parts, broken tops) are looked at this many at a time. */
  tail: 256,
} as const;

/** Render quality tiers (Spec 21 v1.3). Render-only: nothing in src/core or src/sim reads them.
 *  High is today's picture (MOB-11); each lower tier lowers each setting or keeps it. */
export const QUALITY_TIERS = {
  high: {
    /** Device pixel ratio cap. */
    pixelRatioCap: 2,
    /** Cloud volume march resolution, share of the drawing buffer (stormParams.volumeScale). */
    volumeScale: 0.35,
    /** Cloud march steps, share of High's (the step length scales by its inverse). */
    marchSteps: 1,
    /** Storm bakes (density, light, skylight) every nth frame. */
    bakeEvery: 1,
    /** Dust tracers drawn at most (RENDER.tracerCap at High). */
    dustCap: 40_000,
    /** Tree shapes: index into TREE_SHAPES (Spec 15 v1.6). */
    treeDetail: 2,
    /** Stripped-leaf tracers at most (Spec 15 v1.8, TREE-17). */
    leafCap: 6000,
    /** Flying glass shards at most (Spec 06 v1.52, REND-48). */
    shardCap: 4000,
    /** Frame cost as a share of High's, for the frame test: the storm's GPU time per frame
     *  measured at a phone's size (750 × 1624 drawn at High) on a laptop GPU, Phase 10's
     *  profiling slice (High 19.9 ms, Medium 12.7, Low 9.9). Not measured on a phone. */
    costShare: 1,
  },
  medium: { pixelRatioCap: 1.5, volumeScale: 0.25, marchSteps: 0.75, bakeEvery: 2, dustCap: 20_000, treeDetail: 1, leafCap: 3000, shardCap: 4000, costShare: 0.64 },
  low: { pixelRatioCap: 1, volumeScale: 0.18, marchSteps: 0.5, bakeEvery: 3, dustCap: 10_000, treeDetail: 0, leafCap: 1500, shardCap: 2500, costShare: 0.5 },
} as const;

/**
 * Tree shapes by detail level (Spec 15 v1.6, decision 20): sides of the trunk, pine crown and
 * root plate, and the hardwood crown's octahedron subdivisions. Level 2 is High (the shapes
 * before v1.6); lower levels draw the same trees with fewer vertices (drawing choices, no source).
 */
export const TREE_SHAPES = [
  { trunkSides: 4, crownDetail: 0, pineSides: 5, plateSides: 6 },
  { trunkSides: 5, crownDetail: 1, pineSides: 6, plateSides: 7 },
  { trunkSides: 6, crownDetail: 1, pineSides: 7, plateSides: 8 },
] as const;

/** Simpler shapes for houses and trees far from the camera (Spec 06 v1.48, REND-45): drawing choices, no source. */
export const FAR_SHAPES = {
  /** A house window (m; LAYOUT.paneSize): the largest thing left out, and about what a tree's one-piece crown is off by. */
  size: 1.2,
  /** Simple once that is smaller than this (pixels across): 2.8 km away in a picture 1080 pixels tall. */
  pixels: 0.5,
  /** A board, wall or roof at most this thick (m) is drawn without its edges from where they cover less than that (REND-55): 0.5 km. */
  thin: 0.2,
  /** Damaged homes of a generated town are kept, looked at and drawn by squares this large (m). */
  square: 1600,
  /** …and once none of a square's was written for this many pictures (10 s), its buffers are cut to what they hold. */
  quiet: 600,
  /** In full again only when nearer than the limit by this share of it. */
  margin: 0.05,
  /** Looked at again when the camera has moved by this share of the limit. */
  again: 0.01,
  /** Houses and trees changed over in one draw at most: 2 ms of a frame, after a jump to another view. */
  houses: 150,
  trees: 2000,
} as const;

/** Debris at rest is drawn by blocks of `size` instances (0.3 MB; sending one piece costs what its whole buffer does: 0.2 ms a MB, measured on an Apple
 *  M5), at most this many instances in all, 46 MB on the graphics card (REND-33). A block holds what lies in one square of `cell` m a side; one whose
 *  nearest corner is so far off that `flat` m cover less than FAR_SHAPES.pixels (0.7 km in a picture 1080 pixels tall) is drawn without the edges of
 *  what is thinner than that (REND-55). */
export const SETTLED_BLOCKS = { size: 4096, most: 600_000, cell: 1000, flat: 0.3 } as const;

/**
 * When a tree that moved is drawn anew (REND-53). One within `near` m that moved by `pixels` across or more in the picture, or lost something, at once.
 * Every other waits for the next turn, one picture in `every` (0.1 s): sending a few costs what sending their whole buffers does, 5 MB each in a large
 * city, so it is done seldom, `most` at a time (about 5 ms; estimate). Each is looked at once in that time; one that moved less stays as it is, and is
 * looked at again when it moves on or the camera does (`look` of those a picture, 0.1 ms).
 */
export const TREE_POSES = { near: 800, pixels: 0.5, every: 6, most: 1000, look: 1000 } as const;

/** How a generated town is drawn (Spec 24, Slice C; REND-50): tiles of a quarter section, laid out off the page's thread as the camera comes. */
export const TOWN_VIEW = {
  /** Tiles to a side of a block, whose simple shapes are made and drawn in one piece; and cells to a side of a tile: of a near one only the cells
   *  in view are drawn, and in full only the near ones. */
  block: 3,
  cells: 3,
  /** Shapes are drawn this far out (m): a house (12 m) is a pixel wide there in a picture 1080 pixels tall. Beyond, the ground has the
   *  town's color. */
  reach: 12_000,
  /** From this share of the reach on the ground takes that color. */
  blend: 0.85,
  /** Tiles are kept until this much beyond the reach (m); those round the camera are listed anew when it has moved `step` (m). */
  keep: 1500,
  step: 100,
  /** Parked cars in cells nearer than this are drawn with their wheels and windows (m; as the storm's own: vehicles.ts). */
  cars: 200,
  /** Threads that lay out tiles, tiles on their way to each at once, and finished ones sent to the graphics card in one picture at most. */
  threads: 3,
  asked: 2,
  take: 3,
  /** A tile in full waits for the simple shapes of what is less than this much farther away (m). */
  fullAfter: 1500,
  /** The ground reaches this far (m): past the horizon from any height the storm is watched from (as the storm's own ground). */
  ground: 120_000,
  /** A road is drawn itself up to pixels of the first size across it (m on the ground), as its lookup cell's paved share from the second on; that
   *  share is the tile's from pixels as long as the last two on. */
  roads: [8, 24, 60, 200],
  /** Rows of 1024 numbers fours kept for the tiles' roads on the graphics card: three or four a tile (64 MB). */
  rows: 4096,
  /** Spacing of the points a lookup cell's paved share is counted at (m). */
  shareStep: 8,
  /** From the first distance to the second (m) the ground's colors go over from those to 4 m to those to 17 m; tiles in full reach that far. */
  groundNear: [2200, 3000],
} as const;

/** The governors and the frame test (Spec 21). */
export const QUALITY = {
  /** Target frame rate (fps): a fine pointer (Spec 00), and touch devices (Spec 21 decision 2). */
  targetFpsFine: 60,
  targetFpsTouch: 30,
  /** Step down when the median frame over `downWindow` s is above target × downOver. */
  downOver: 1.15,
  downWindow: 3,
  /** Step up when the median frame over `upWindow` s is below target × upUnder. */
  upUnder: 0.6,
  upWindow: 10,
  /** At most one change in this long (s). */
  minBetween: 10,
  /** Frame test: settle this long, then sample this long (s). */
  testSettle: 0.5,
  testLength: 2,
  /** With a mouse (v1.10, MOB-20; `downOver`, `downWindow` and `minBetween` hold there too). Design choices, like those above. */
  mouse: {
    /** After a change, frames don't count for this long (s): its new targets and shapes are being made. */
    settle: 0.5,
    /** Share of the frames that must be the graphics card's to judge: with fewer the processor is what is slow. */
    counted: 0.5,
    /** A step down must bring the average frame under this share of what it was, or it is taken back. */
    gain: 0.95,
    /** What it was: the frames of this long before the step (s). */
    latest: 1,
    /** A frame counts for at most this many times the median (one hitch isn't a slow picture). */
    hitch: 3,
    /** Looked at this often (s). */
    every: 0.25,
  },
} as const;

/** The scene's lights (Spec 06): a sky/ground hemisphere and a low western sun under the storm.
 *  Shared by the environment and by the paper and insulation puffs, which light their dots the
 *  same way (Lambert). Colors sRGB hex; intensities three.js units (irradiance, no π). */
export const SCENE_LIGHTS = {
  sky: 0xc4ced9,
  ground: 0x4a5240,
  hemi: 2.0,
  sun: 0xfff1dc,
  sunIntensity: 1.4,
  /** Sun position (m; its direction is what lights). */
  sunPos: [-3000, 1500, 2000] as const,
} as const;

/** Paper and insulation drawn as puffs of the objects each tracer stands for (Spec 06 v1.33,
 *  REND-32, decision 17). */
export const PUFF = {
  /** Particles per tracer: one at it and the rest spread round it. */
  particles: 16,
  /** Eddy diffusivity spreading a puff (m²/s): κ·u*·z·(1 − z/h)² ≈ 0.4·3·100·0.81 at ~100 m in
   *  tornadic winds (u* ≈ 3 m/s, boundary layer h ≈ 1 km). Taylor's diffusion: σ² = 2·K·age. */
  K: 100,
  /** σ held to this range (m): a fresh tear-off is about a house across; 60 m is about half the
   *  spacing of the tracers in an EF4's debris cloud, where neighbouring puffs meet. */
  sigmaMin: 2,
  sigmaMax: 60,
  /** The Gaussian is cut off at this many σ. */
  gMax: 3,
  /** No particle is drawn below this height (m): above every roof (the town's ridges are at most
   *  5.7 m: walls 2.8–3.2 m, roof rise 1.5–2.5 m, src/sim/city.ts), so none is drawn inside a house. */
  floor: 8,
  /** Smallest dot drawn (CSS px): a dot is kept with a probability that keeps its coverage. */
  minDotCss: 1.5,
  /** Largest dot drawn (drawing-buffer px): an object almost at the camera. */
  maxDotPx: 256,
} as const;

/** Typed buildings' windows (Spec 06 v1.52, REND-47): how their panes are framed and how they break. */
export const GLASS = {
  /** A bay's glass is panes of about this width side by side (m), and half the frame's member between
   *  them (m): common curtain wall and storefront sizes (estimates). */
  pane: 1.6,
  frame: 0.04,
  /** Over how long a bay's panes break, one after another, and one falls out of its frame (sim s). Cracks run at
   *  about 1,500 m/s; what takes time is the falling (0.44 m in 0.3 s). Estimates. */
  spread: 0.3,
  fall: 0.3,
  /** The longest tooth left at a pane's foot, sides and head (m): glass over an opening falls (estimates). */
  teeth: [0.5, 0.26, 0.16] as const,
  /** The largest piece left in a pane's corner (m along each side; estimate). */
  corner: 0.8,
} as const;

/** Flying glass (Spec 06 v1.52, REND-48). */
export const SHARDS = {
  /** Shards drawn a square metre of broken glass, before a tier's cap thins them. */
  perM2: 4,
  /** Smallest and largest across (m): a hand to an arm (annealed and heat-strengthened glass; estimate). */
  size: [0.08, 0.5] as const,
  /** Over how much of its way out the pressure pushes a shard (m), as a torn-off roof's (Spec 04). */
  push: 0.5,
  /** Speed even in no wind (m/s): what broke the window kicks it. Estimate. */
  kick: 1.5,
  /** The share of shards that leave the other way than the pressure pushes (estimate). */
  back: 0.15,
  /** What is left of its speed into a surface after it hits, and the friction of its hit along it (estimates; glass on masonry). */
  bounce: 0.15,
  rub: 0.3,
  /** How far off a wall it hit the wind towards that wall starts to slow, to nothing at the wall: air can't blow through it (m; estimate: a story and a half). */
  still: 5,
  /** One step of a flight (sim s; ½·g·(step/2)² = 1.2 cm off a smooth path at most), and the longest one, where the picture's own steps are longer. */
  step: 0.1,
  maxStep: 0.2,
  /** Smallest dot drawn (CSS px), as the puffs'. */
  minDotCss: 1.5,
} as const;
