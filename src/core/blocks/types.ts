import type { BlockCapacities, BlockPart, BlockTypeId, Gate } from "../../config/blockTypes";
import type { ConstructionClass } from "../../config/buildings";
import type { DiId } from "../../config/damageIndicators";
import type { MissileInfo } from "../damage/types";
import type { Vec2, Vec3 } from "../math/vec";

/** Geometry and identity of a typed building (Spec 22), before its parts are laid out. */
export interface Entry {
  readonly face: number;
  /** Its middle along the face, as a bay's (m), and how wide it is. */
  readonly u: number;
  readonly width: number;
}

export interface BlockSpec {
  id: number;
  type: BlockTypeId;
  /** Plan center (m) and rotation about +Y (rad), as HouseSpec. */
  x: number;
  z: number;
  yaw: number;
  /** Along the front (local X) and front to back (local Z) (m). */
  width: number;
  depth: number;
  cls: ConstructionClass;
  /** Its own random stream: the same building whatever else is in the town. */
  seed: number;
  /** Stories (absent: one). */
  stories?: number;
  /** Its floor's height, for a block standing on another's roof (m; Spec 22 v1.11), and whether it
   *  carries such a penthouse over `penthouseCells`. */
  elevation?: number;
  penthouse?: true;
  /** So many overhead doors side by side, one bay from the corner at the wall's end toward local +X, or −X if negative (Spec 22 v1.23); absent: spread along it. */
  docks?: number;
  /** Its large door, where its site puts it (Spec 25; absent: as its type has it). */
  gate?: Gate;
  /** Its entry doors on the ground story, where a walk leads to them (Spec 22 v1.24): only drawn, as part of the wall they are in. */
  entries?: readonly Entry[];
  /** Ordinary windows along its front too, where its type has a storefront (Spec 22 v1.26). */
  plain?: true;
  /** A bin's wall height (m), how much of the wall's height grain or silage fills (0–1), and whether a bin isn't bolted to its pad (Spec 25). */
  wall?: number;
  fill?: number;
  unbolted?: true;
  /** A building of several blocks (Spec 22 v1.7): the id of its first, which a survey counts. */
  group?: number;
  /** What stands right against it, in its own frame: blocks of its building, or an attached shop (generated towns; Spec 22 v1.25). */
  beside?: readonly BesideBlock[];
}

export interface BesideBlock {
  readonly x: number;
  readonly z: number;
  /** Its turn against this one's (rad). */
  readonly turn: number;
  readonly width: number;
  readonly depth: number;
  /** Height of its walls, and of its ridge above them, along its own X (m). */
  readonly height: number;
  readonly rise: number;
}

/** Wall bay state bits. */
export const BAY = { wall: 1, glass: 2, door: 4, parapet: 8, trim: 16, canopy: 32, veneer: 64 } as const;
/** All of them: a bay that is gone. */
export const BAY_GONE = 127;
/** Is a bay without its parapet: fallen, or never there, since its low roof runs up to a taller block's wall (Spec 22 v1.26)? */
export const noParapet = (w: { readonly inner?: number }, state: number): boolean => ((state | (w.inner ?? 0)) & BAY.parapet) !== 0;
/** Roof cell state bits; `lifted` goes with `roof` when wind took it (not a falling wall). */
export const CELL = { cover: 1, deck: 2, hvac: 4, roof: 8, lifted: 16 } as const;
export const CELL_GONE = 31;

/** Wall bay layout (fixed). Faces as Spec 03: 0:+X, 1:+Z, 2:−X, 3:−Z (the front). Bays are listed
 *  story by story from the top one down, so a one-story building's are just its ring. */
export interface WallBay {
  readonly face: number;
  /** Story from the top (0), and the height of the bay's foot (m above ground). */
  readonly story: number;
  readonly y0: number;
  /** Center along the face from its middle (m, along the face's tangent), and length (m). */
  readonly u: number;
  readonly len: number;
  /** The cell of its story's lid behind it: the roof's, or the floor's above. */
  readonly cell: number;
  /** Room it opens to. */
  readonly room: number;
  /** Does the roof bear on it? */
  readonly bearing: boolean;
  readonly glass: boolean;
  readonly door: boolean;
  /** Its part of a door wider than a bay (Spec 25): from and to along the face from the bay's middle (m), and all the bays it is in;
   *  the first of them counts and carries it. */
  readonly gate?: { readonly from: number; readonly to: number; readonly bays: readonly number[]; readonly size: Gate };
  readonly canopy: boolean;
  /** What braces its ends within a wall height: a corner bay of the next face (index ≥ 0 into
   *  bays), or a cross wall (−1 − index), or null. */
  readonly braces: readonly number[];
  readonly end: boolean;
  /** Another block stands against it there (BAY bits): it has no gutter, glass or brick of its own, no parapet where that block is taller (`noParapet`), and its wall falls into its own building. */
  readonly inner?: number;
  /** Openings' areas and the bay's own (m²). */
  readonly glassArea: number;
  readonly doorArea: number;
  readonly area: number;
  readonly sample: number;
}

/** A cell of a story's lid: the roof over the top story, a floor over each other one. */
export interface RoofCell {
  /** The story it covers, from the top (0: this is roof), and its height at the walls (m). */
  readonly story: number;
  readonly y: number;
  readonly ix: number;
  readonly iz: number;
  /** Center (local, m). */
  readonly x: number;
  readonly z: number;
  /** 0 corner, 1 edge, 2 field. */
  readonly zone: 0 | 1 | 2;
  readonly room: number;
  readonly neighbors: readonly number[];
  /** Bearing wall bays under it. */
  readonly bearsOn: readonly number[];
  readonly hvac: boolean;
  /** Rooftop unit mass (kg), 0 without one. */
  readonly hvacMass: number;
  /** Under a penthouse, on the elevator shaft's walls: the wind can't reach it. */
  readonly covered?: true;
  readonly sample: number;
}

/** A wall between two shops (units, classrooms) of a story, across the building at local `x`. */
export interface CrossWall {
  readonly story: number;
  readonly y0: number;
  readonly x: number;
  /** Columns of roof cells on its two sides. */
  readonly left: number;
  readonly right: number;
  readonly sample: number;
}

export interface Frame {
  /** Local x of the frame, and the wall bays and roof columns it carries. */
  readonly x: number;
  readonly bays: readonly number[];
  readonly cols: readonly number[];
  readonly sample: number;
}

/** One failure (or, with `with` set, a part lost along with what held it). */
export interface BlockFailure {
  part: BlockPart;
  /** Bay, cell, cross wall or frame index. */
  index: number;
  time: number;
  load: number;
  capacity: number;
  /** Wind at the part's sample (mph) and its vector (m/s). */
  mph: number;
  wind: Vec3;
  /** +1 pushed in or lifted off, −1 pulled out or fallen with its support. */
  sign: number;
  /** The part it went with. */
  with?: BlockPart;
  /** A roof cell's own parts that came off with it in one piece (their records have `with`). */
  takes?: readonly BlockPart[];
  /** The debris that did it, or whose push counted. */
  debris?: MissileInfo;
}

/** A part's losses so far: how many went and why, and the first one's numbers. */
export interface BlockLoss {
  part: BlockPart;
  count: number;
  /** The first: sim time (s) and wind there (mph). */
  time: number;
  mph: number;
  /** The first the wind (or a push) broke by itself: time, load and capacity; Infinity, 0, 0: none. */
  windTime: number;
  load: number;
  capacity: number;
  /** Went with the part that held them, and the first such part. */
  fell: number;
  with?: BlockPart;
  /** Broken by debris, or with its push, and the first piece. */
  byDebris: number;
  missile?: MissileInfo;
}

/** What debris can hit on a typed building (Spec 22, Debris); `index`: bay, cell or cross wall. */
export interface BlockSurface {
  kind: "wall" | "glass" | "door" | "roof" | "parapet" | "crossWall" | "floor" | "base" | "spire" | "opening";
  index: number;
}

/** One hit waiting for the building's next damage evaluation. */
export interface BlockImpact {
  surface: BlockSurface["kind"];
  index: number;
  /** Glass broken by it. */
  broke: boolean;
  /** Push on the wall bay (N). */
  force: number;
  measure: number;
  threshold: number;
  missile: MissileInfo;
}

export interface BlockBuilding extends BlockSpec {
  readonly di: DiId;
  /** The eaves above the ground (m), one story's height, the ridge above the eaves (0: flat roof), and
   *  the ground floor above the ground (a mobile home's on its piers). */
  readonly height: number;
  readonly storyHeight: number;
  readonly rise: number;
  /** Its highest point as built (m): parapet, ridge or spire. */
  readonly top: number;
  readonly floorY: number;
  readonly stories: number;
  readonly nx: number;
  readonly nz: number;
  readonly bays: readonly WallBay[];
  readonly cells: readonly RoofCell[];
  readonly crossWalls: readonly CrossWall[];
  readonly frames: readonly Frame[];
  readonly rooms: number;
  readonly normals: readonly Vec2[];
  /** Wind-sample points, world (x, y, z per sample). */
  readonly samples: Float64Array;
  /** Base capacities it was drawn from. */
  readonly base: BlockCapacities;

  /** Capacities (Pa; walls N·m/m). */
  readonly capWall: Float32Array;
  readonly capGlass: Float32Array;
  readonly capDoor: Float32Array;
  readonly capParapet: Float32Array;
  readonly capTrim: Float32Array;
  readonly capCanopy: Float32Array;
  readonly capCover: Float32Array;
  readonly capDeck: Float32Array;
  readonly capHvac: Float32Array;
  readonly capRoof: Float32Array;
  readonly capCross: Float32Array;
  readonly capVeneer: Float32Array;
  readonly capSpire: number;
  /** A mobile home's: the straps on one side (N), and landing energies (J/kg). */
  readonly capTies: number;
  /** Share of its weight that holds it down once it is off its piers. */
  readonly capTrip: number;
  readonly capUnit: { readonly shell: number; readonly chassis: number; readonly wreck: number };
  /** A bin's: the share of its wall's critical pressure it buckles at (`capTies`: all its bolts, N); and a silo's full part's (Pa; Spec 25). */
  readonly capBuckle: number;
  readonly capFoot: number;
  readonly capAnchor: Float32Array;
  readonly capFrame: Float32Array;
  capBracing: number;

  /** State bits (BAY, CELL), and flags for cross walls, frames, anchorages. */
  readonly bayState: Uint8Array;
  readonly cellState: Uint8Array;
  readonly crossDown: Uint8Array;
  readonly frameDown: Uint8Array;
  readonly anchorDown: Uint8Array;
  /** Bays that came down with a frame and hang from the next one, still catching wind. */
  readonly hanging: Uint8Array;
  bracingDown: boolean;
  spireDown: boolean;
  /** Where a mobile home stands now, off its piers (m); null: on them. */
  shift: { x: number; z: number } | null;
  /** When it rolled (s; −1: it hasn't): from then on it is a body of its own (Spec 04). */
  rolledAt: number;
  /** The side a bin's wall caved in on (0–15; −1: it hasn't; Spec 25). */
  dent: number;

  /** Internal pressure deficit of each room (Pa), lagging the outside. */
  readonly deficitIn: Float64Array;
  /** How many of each part it has, and has lost. */
  readonly total: Readonly<Record<BlockPart, number>>;
  readonly lost: Record<BlockPart, number>;
  /** Roof cells down, and of those lifted off (floors not among them). */
  roofDown: number;
  roofLifted: number;
  /** Losses by part, in the order the parts first failed (inspector, report). */
  log: BlockLoss[];

  peakMph: number;
  /** Its DOD: with several blocks, the building's (the highest of theirs), and its own. */
  dod: number;
  ownDod: number;
  /** All the blocks of its building, the first the one it is counted by (absent: it is alone). */
  members?: readonly BlockBuilding[];
  /** By wall bay, the neighbor's bays that stand right against all of it, in a row of old brick buildings (Spec 22 v1.26). */
  leans?: readonly (readonly { readonly of: BlockBuilding; readonly bay: number }[] | null)[];
  /** Increases with every change (for drawing). */
  rev: number;
  /** Debris hits since the last evaluation. */
  impacts: BlockImpact[];
  /** Smallest load factor q·K that can fail anything (Pa), the calm screen; see damage.ts. */
  screen: BlockScreen;
}

/** The weakest intact part of each load class (Pa), for the calm screen. */
export interface BlockScreen {
  /** Classes that carry internal pressure, and those that don't. */
  inside: number;
  outside: number;
}
