/** Roads as lines and arcs (Spec 24): their classes and how they are looked up. Lengths in m. */
import { STREETS } from "./terrain";

/** Half the width between curb faces (without curbs: between the pavement's edges), and whether it has curb and gutter. */
export const ROAD_CLASSES = {
  /** 26 ft between curbs (Spec 05). */
  local: { half: STREETS.half, curb: true },
  /** 36 ft between curbs (Spec 24, Roads). */
  collector: { half: 5.49, curb: true },
  /** Two 12 ft lanes and 6 ft paved shoulders, no curb (estimate: a common two-lane section; it keeps the collector's width, so one runs on as the other). */
  highway: { half: 5.49, curb: false },
} as const;
export type RoadClassId = keyof typeof ROAD_CLASSES;

export const ROADS = {
  /** Side of a lookup cell. */
  cell: 32,
  /** How far from a curb its distance is still exact: a cell lists everything this near to it. */
  reach: 12,
  /** A turning circle: 96 ft across, 28 ft corners where the street opens into it (International Fire Code, figure D103.1). */
  circle: 14.63,
  circleCorner: 8.53,
  /** How far a driveway runs on past the curb line, so that no gap can show, and the longest one looked for. */
  driveOver: 0.05,
  driveMost: 60,
  /** Spacing of the points a cell's paved share is counted at (Spec 17). */
  shareStep: 2.5,
} as const;
