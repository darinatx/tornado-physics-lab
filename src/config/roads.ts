/** Roads as lines and arcs (Spec 24): their classes and how they are looked up. Lengths in m. */
import { STREETS } from "./terrain";

/** Half the width between curb faces (without curbs: between the pavement's edges), and whether it has curb and gutter. */
export const ROAD_CLASSES = {
  /** 26 ft between curbs (Spec 05). */
  local: { half: STREETS.half, curb: true },
  /** 32 ft between curbs (Spec 24, Roads: McAlester's and Oklahoma City's codes). */
  collector: { half: 4.88, curb: true },
  /** Four lanes and a turning lane (Spec 24, Roads: TxDOT's lane widths). */
  arterial: { half: 9, curb: true },
  /** Two 3.3 m lanes, no curb (Oklahoma's County Road Design Guidelines, table 6-1). */
  country: { half: 3.35, curb: false },
  /** Two 12 ft lanes and 8 ft paved shoulders, no curb (TxDOT). */
  highway: { half: 6.1, curb: false },
  /** Six 3.66 m lanes, 3.05 m right and 1.22 m left shoulders, a 7.3 m median, all paved (FHWA's Interstate standards; the median TxDOT's in town). */
  freeway: { half: 18.9, curb: false },
  /** A bypass: four such lanes, a flush median of 4.9 m, right shoulders of 3.05 m (TxDOT). */
  divided: { half: 12.8, curb: false },
  /** One lane of 4.3 m, shoulders of 1.2 and 2.4 m (TxDOT). */
  ramp: { half: 3.95, curb: false },
  /** A highway that is a small town's main street: the same width between curbs, two 12 ft lanes and cars parked at 8 ft along both curbs where its shoulders were (40 ft, common for
   *  main streets on state highways; TxDOT's parking lanes are 7 to 10 ft). */
  main: { half: 6.1, curb: true },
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
  /** Bed between a home's wall and the walk that runs along it from the front door to the driveway (4 ft; look only). */
  walkBed: 1.2,
  /** Spacing of the points a cell's paved share is counted at (Spec 17). */
  shareStep: 2.5,
} as const;
