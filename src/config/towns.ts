/** Generated towns (Spec 24): sizes and shares, each with its unit and source. Lengths in m. */

/** A mile: the Plains' survey grid. */
export const SECTION = 1609.344;
/** A tile: a quarter section. */
export const TILE = SECTION / 2;

/** When a neighborhood was built: before 1950, 1950s–60s, 1970s–90s, since 2000. */
export type Age = 0 | 1 | 2 | 3;

export const TOWN_STREETS = {
  /** An old grid's blocks: a sixteenth and a twelfth of a mile (330 × 440 ft; plats of the Plains run 300–400 ft; estimate). */
  blockShort: TILE / 8,
  blockLong: TILE / 6,
  /** Share of an old grid's inner street pieces left out, and of its tiles in which a row of blocks stands half a block out of line (estimates, for Boeing's share of four-way crossings). */
  skipped: 0.14,
  shifted: 0.85,
  /** Streets with a row of homes on each side stand this far apart, and never nearer than this. */
  rows: 86,
  rowsLeast: 64,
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
  sweep: 160,
  /** A dead end is at least this long, no other circle within this, and its circle's middle this far from a road's strip or another's lots. */
  endLeast: 90,
  endsApart: 128,
  endBack: 52,
  /** In suburbs of the 1970s to 90s: chance that two side streets are joined to a loop, and that one alone between two ways out turns into one of them
   *  (always, beside a dead end; estimates, for fewer dead ends than Boeing's shares, by the user's wish). */
  loops: 0.55,
  turnsIn: 0.6,
  /** Two streets that meet a third from opposite sides are one, or this far apart. */
  jog: 45,
} as const;

/** Roads of a town. */
export const TOWN_ROADS = {
  /** Width of the strip a road lies in (Spec 24, Roads). */
  strip: { local: 15, collector: 18.3, arterial: 36.6, country: 18.3, highway: 36.6 },
  /** Corner radius where two main roads cross (35 ft; estimate: common for turning trucks). */
  corner: 10.7,
  /** The shortest street with a line of poles, and how far a main road's stands behind its curb. */
  lineLeast: 130,
  poleBehind: 1.5,
} as const;

/** Homes along streets. */
export const TOWN_LOTS = {
  /** From the street's middle to a home's middle (the mixed town's, Spec 05: 13 m behind the 15 m strip's edge). */
  setback: 20.5,
  /** From the edge of a road's strip to a home's middle (Spec 05). */
  front: 13,
  /** Clear ground between two homes: least and most, by age (Wichita's lots by decade: 650 m² before 1940, 750 in the 1950s, 870–990 to the 1990s, 980–1,060 since; at 43 and 36 m deep). */
  gap: [[3.6, 6], [4.6, 8], [7, 12], [7.5, 13]],
  /** Never less than this between two homes, nor from a home's wall to a curb it doesn't face, nor to the one it faces. */
  apart: 3.5,
  sideCurb: 6,
  frontCurb: 7.5,
  /** A home's wall stands this much farther from a main road's strip than `sideCurb` less this (its lot ends at the strip). */
  behindStrip: 3.54,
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
