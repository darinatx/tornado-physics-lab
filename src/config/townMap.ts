/** The map of a generated town (Spec 24, Slice F: the map): its colors, gestures and sizes, each with its unit and source. */
import { USE } from "./towns";
import type { Use } from "./towns";

/** Where the edge of the damage is worked out (damageWidth.ts): at these shares of the time it forms and dies in; to within so many meters; from no farther out than so many core radii. */
export const DAMAGE_EDGE = { up: [0.25, 0.5, 0.75, 1], rope: [0.25, 0.5, 0.75, 0.95], step: 10, most: 16 } as const;

/** The seven kinds of land the map tells apart (TOWN-36; the mock-up's colors, approved by the user 2026-12-28). `also`: a second shade where that helps to see an outline, on the
 *  same line of the key. */
export const MAP_LAND = {
  homes: { label: "Homes", color: "#d9bfb0", uses: [USE.homes, USE.mobile] },
  flats: { label: "Apartments", color: "#eda300", uses: [USE.flats] },
  downtown: { label: "Downtown", color: "#3a0f2e", uses: [USE.downtown] },
  shops: { label: "Shops and low offices", color: "#c93f2c", uses: [USE.shops, USE.main] },
  industry: { label: "Industry", color: "#6f5cb8", uses: [USE.industry] },
  park: { label: "Park or school", color: "#4fa86a", uses: [USE.park, USE.school] },
  open: { label: "Open land, large lots", color: "#edf1dc", uses: [USE.none, USE.open, USE.roomy] },
} as const satisfies Record<string, { label: string; color: string; uses: readonly Use[] }>;
export type MapLand = keyof typeof MAP_LAND;

export const MAP_COLORS = {
  /** Large lots, a little warmer than the fields round them; fields in four shades, a quarter section each. */
  roomy: "#f5e9dc",
  fields: ["#f2f5e6", "#edf1dc", "#f4f3e2", "#eff3df"],
  freeway: "#1f57a4",
  highway: "#39414f",
  arterial: "#ffffff",
  casing: "#75665c",
  country: "#b9ae94",
  street: "#ffffff",
  lot: "#a4a9ad",
  home: "#6b5148",
  block: "#3f3a44",
  high: "#ffd9ea",
  ink: "#1b1d22",
  paper: "#ffffff",
  /** The damage's width, over any land. */
  damage: "rgba(27,29,34,0.28)",
  /** The same under the pointer, or in one's hand. */
  damageHeld: "rgba(27,29,34,0.42)",
  storm: "#e0322b",
} as const;

/** Main roads and highways: how wide they are drawn, m on the ground and never less than so many px; from which scale on (px a m). */
export const MAP_ROADS = {
  freeway: { wide: 60, least: 3.4, from: 0 },
  divided: { wide: 40, least: 2.8, from: 0 },
  highway: { wide: 16, least: 2, from: 0 },
  arterial: { wide: 18, least: 1.3, from: 0.02 },
  collector: { wide: 10, least: 0.9, from: 0.045 },
  country: { wide: 7, least: 0.9, from: 0.035 },
  ramp: { wide: 8, least: 1, from: 0.05 },
  street: { wide: 8, least: 0.6, from: 0.09 },
} as const;

export const TOWN_MAP = {
  /** Scales (px a m): the closest, and from which on tiles are laid out for it, homes are drawn, and high-rises say their stories. */
  closest: 2.5,
  streets: 0.09,
  homes: 0.22,
  stories: 0.12,
  /** Tiles kept, asked for at once. */
  keep: 240,
  ask: 2,
  /** A step of the zoom buttons. */
  zoom: 1.6,
  /** Points on the path within so many px are grabbed: with a mouse, with a finger. Its ends first. */
  grabEnd: [18, 28],
  grabPath: [9, 20],
  /** …and all over the damage's width, up to so many px from its middle. */
  grabMost: 40,
  /** A press that moves less is no drag (px). */
  still: 4,
  /** Two fingers zoom once their distance has changed by this much (its logarithm), and only if they have not slid this far together before (px). */
  pinch: 0.18,
  slide: 14,
  /** The same for a trackpad's pinch (sum of its wheel steps); a wheel gesture is over after so many ms of rest. */
  pinchWheel: 9,
  rest: 220,
  /** Beside the picture from this width of the page on, as this share of it, between these widths (px). */
  beside: 900,
  share: 0.42,
  width: [360, 720],
} as const;
