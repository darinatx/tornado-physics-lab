/** What the ground of a generated town is covered with (Spec 24, Slice D2; Specs 17 and 19): kinds, field sizes, creeks. Lengths in m, areas in hectares. */

import type { CoverKind } from "./terrain";

export const GROUND = { mowed: 0, rough: 1, pasture: 2, hay: 3, wheat: 4, rows: 5, bare: 6 } as const;
export type GroundKind = (typeof GROUND)[keyof typeof GROUND];
export const GROUND_KINDS = Object.keys(GROUND) as (keyof typeof GROUND)[];
/** What each is to the wind and to the storm's marks (Specs 17 and 19). */
export const COVER_OF_GROUND: readonly CoverKind[] = GROUND_KINDS.map((k) => (k === "mowed" ? "lawn" : k));

/** Points of a tile's ground to a side: 4.19 m each. (It holds the plan's pieces, 201 or 402 m, and a storm's 20 m cells well enough.) */
export const GROUND_N = 192;

/**
 * How each kind looks from above, before light: lightness, colorfulness and hue (OKLCH), and how much one field or yard differs from the next in each. Read from aerial
 * photographs of Lyons KS and Kingfisher OK (USGS NAIP, phase-16-sources.md), a tenth darker and a fifth more colorful, which is about what their haze takes; wheat and
 * young rows as they stand in the second half of May. `stripe`: how strongly its rows or passes show.
 */
export const GROUND_LOOK: Readonly<Record<keyof typeof GROUND, { l: number; c: number; h: number; dl: number; dc: number; dh: number; stripe: number; mottle: number }>> = {
  mowed: { l: 0.5, c: 0.074, h: 128, dl: 0.022, dc: 0.009, dh: 5, stripe: 0, mottle: 0.1 },
  rough: { l: 0.515, c: 0.05, h: 112, dl: 0.025, dc: 0.007, dh: 8, stripe: 0, mottle: 0.26 },
  pasture: { l: 0.505, c: 0.055, h: 119, dl: 0.025, dc: 0.007, dh: 8, stripe: 0, mottle: 0.2 },
  hay: { l: 0.5, c: 0.066, h: 126, dl: 0.03, dc: 0.008, dh: 5, stripe: 0.03, mottle: 0.1 },
  wheat: { l: 0.545, c: 0.066, h: 112, dl: 0.03, dc: 0.007, dh: 9, stripe: 0.02, mottle: 0.1 },
  rows: { l: 0.455, c: 0.041, h: 104, dl: 0.025, dc: 0.007, dh: 10, stripe: 0.07, mottle: 0.12 },
  bare: { l: 0.455, c: 0.036, h: 80, dl: 0.03, dc: 0.006, dh: 5, stripe: 0.045, mottle: 0.12 },
};

export const FIELDS = {
  /** Area a field is cut down to (ha), by how far it lies from the last built-up land: nearer than the first distance small pastures and paddocks, up to the second in between, then
   *  whole fields (Yan & Roy 2016: US mean 19 ha, median 28; largest in the wheat and corn belts). Each list is drawn from evenly. */
  near: 260,
  middle: 750,
  sizes: [
    [3, 4, 6, 8, 12],
    [8, 12, 16, 24, 33],
    [16, 20, 33, 33, 65],
  ],
  /** No field is narrower (m). */
  narrow: 70,
  /** Sets how much of the town's surroundings (0.3: about a fifth) has open fields that come right up to the last homes, as at a new subdivision. */
  sharp: 0.3,
  /** Shares of kinds near town and between (rough grass, pasture, hay, wheat, young rows, bare soil); and out in the country, for a town with half of its farmland in crops and for each more. */
  nearKinds: [0.26, 0.38, 0.18, 0.1, 0.05, 0.03],
  middleKinds: [0.08, 0.36, 0.14, 0.22, 0.13, 0.07],
  /** Land in crops, of all farmland, by town (Census of Agriculture 2022: Oklahoma 33%, Kansas 63%, Iowa 86%). */
  crops: [0.42, 0.78],
  /** Of cropland in late May: hay, wheat, young rows, bare soil *(estimate from the states' crops and their progress reports)*. */
  cropKinds: [0.12, 0.42, 0.32, 0.14],
  /** Share of the lines between fields with a strip of uncut grass along them, and its width in points of the ground. */
  margin: 0.6,
} as const;

export const CREEKS = {
  /** From one creek to the next (m), how far it winds (share of that), and the length of its bends (m): estimates from the photographs. */
  apart: 2300,
  wind: 0.3,
  bends: [1500, 420],
  /** Half the width of the uncut land along it (m): least and most. */
  half: [9, 26],
  /** Its side branches: apart along it, half their width, how far they reach. */
  branch: { apart: 900, half: [4, 9], reach: 700 },
  /** Grassed waterways through cropland: half their width, and the length of their bends. */
  waterway: { half: 4.5, bends: 520, share: 0.4 },
} as const;

/** Trees in open country (Spec 15's rows and groves, laid where the fields and creeks are). */
export const COUNTRY_TREES = {
  /** Share of the lines between fields with a row of trees, by what lies beside it: pasture on a side, only crops, near the last homes; along country roads. */
  rows: { grazed: 0.2, crops: 0.09, near: 0.3, road: 0.05 },
  /** A row is this much of its line, in one or two pieces. */
  length: [0.45, 1],
  /** Along creeks: a tree for each so many m² of its uncut land; along its branches; and stretches with none (share). */
  creek: { every: 105, branch: 170, open: 0.25 },
  /** Groves a km² (the creeks have most of the country's woods). */
  grovePerKm2: 0.35,
  /** Trees a hectare of a park, and of open land inside a town. */
  park: 7,
} as const;
