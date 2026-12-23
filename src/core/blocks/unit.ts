/**
 * A mobile home as one body (Spec 22, Mobile homes): what slides it off its piers, rolls it over
 * and breaks it as it lands. Each check gives a load and a capacity as pressures on its long side
 * (Pa), so they compare with its other parts' numbers.
 */
import { GRAVITY } from "../../config/atmosphere";
import { BLOCK_TYPES, UNIT } from "../../config/blockTypes";
import { BAY, CELL } from "./types";
import type { BlockBuilding } from "./types";

/** Strength of the straps on one side (N), at the share of them that hold (up to all). */
export const tieForce = (length: number, share: number): number => UNIT.tie * (length / UNIT.tieSpacing) * Math.min(1, share);

/** The box's height, floor and bowed roof included (m). */
const ROOF_BOW = 0.1;
export const unitHeight = (b: Pick<BlockBuilding, "type" | "storyHeight">): number => BLOCK_TYPES[b.type].unit!.floorDepth + b.storyHeight + ROOF_BOW;

/** The body it is once it rolls: its box's length, width and height (the ridge's), and the height
 *  of the box's middle while it stands (m). */
export function unitBox(b: Pick<BlockBuilding, "type" | "width" | "depth" | "storyHeight" | "floorY" | "rise">): { dims: [number, number, number]; y: number } {
  const u = BLOCK_TYPES[b.type].unit!;
  const h = u.floorDepth + b.storyHeight + Math.max(ROOF_BOW, b.rise);
  return { dims: [b.width, b.depth, h], y: b.floorY - u.floorDepth + h / 2 };
}
/** …and its floor alone, with the undercarriage. */
export function unitFloorBox(b: Pick<BlockBuilding, "type" | "width" | "depth" | "floorY">): { dims: [number, number, number]; y: number } {
  const d = BLOCK_TYPES[b.type].unit!.floorDepth;
  return { dims: [b.width, b.depth, d], y: b.floorY - d / 2 };
}

/** Weights (N) as built: roof, walls, and the floor with the undercarriage. */
export function unitWeights(b: Pick<BlockBuilding, "type" | "cls" | "width" | "depth" | "storyHeight">): { roof: number; walls: number; floor: number } {
  const t = BLOCK_TYPES[b.type];
  const plan = b.width * b.depth;
  const roof = t.roofDead * plan;
  const walls = t.wallWeight * 2 * (b.width + b.depth) * b.storyHeight;
  return { roof, walls, floor: t.unit!.weight * UNIT.weightClass[b.cls] * plan - roof - walls };
}

/** Shares of its roof and walls still on. */
function left(b: Pick<BlockBuilding, "cellState" | "bayState" | "cells" | "bays">): { roof: number; walls: number } {
  let roof = 0;
  let walls = 0;
  for (const s of b.cellState) if (!(s & CELL.roof)) roof++;
  for (const s of b.bayState) if (!(s & BAY.wall)) walls++;
  return { roof: roof / b.cells.length, walls: walls / b.bays.length };
}

/** Is only its floor left, on its undercarriage? */
export function unitBare(b: Pick<BlockBuilding, "cellState" | "bayState" | "cells" | "bays">): boolean {
  const k = left(b);
  return k.roof === 0 && k.walls === 0;
}

/** What the unit weighs now (N). */
export function unitWeight(b: BlockBuilding): number {
  const w = unitWeights(b);
  // Once it has broken up, what is left of its body.
  if (b.lost.shell) return w.floor * (b.lost.chassis ? 1 - BLOCK_TYPES[b.type].unit!.chassisShare : 1);
  const k = left(b);
  return w.floor + w.roof * k.roof + w.walls * k.walls;
}

interface Body {
  /** Drag per Pa on its long side and its end (m²), uplift per Pa on its windward and leeward halves
   *  (m²), weight (N), height (m). */
  side: number;
  end: number;
  lift: readonly [number, number];
  weight: number;
  h: number;
}
function bodyOf(b: BlockBuilding): Body {
  const k = left(b);
  const h = unitHeight(b);
  const f = BLOCK_TYPES[b.type].unit!.floorDepth / h;
  const face = UNIT.drag * h * (f + (1 - f) * k.walls);
  // On its roof while it has one; on the floor from below where walls and roof are gone.
  const half = (b.width * b.depth) / 2;
  const bare = (1 - k.walls) * (1 - k.roof);
  const lift = [0, 1].map((i) => half * (UNIT.lift[i]! * k.roof + UNIT.plate[i]! * bare)) as unknown as readonly [number, number];
  return { side: face * b.width, end: face * b.depth, lift, weight: unitWeight(b), h };
}

export interface UnitCheck {
  load: number;
  capacity: number;
}
const DIAGONAL = Math.SQRT1_2;

/** Off its piers: drag against friction on what weight is left, and the windward straps. `across`,
 *  `along`: the wind's cosines on its short and long axes. */
export function unitSlide(b: BlockBuilding, q: number, across: number, along: number): UnitCheck {
  const o = bodyOf(b);
  const T = b.capTies;
  const drag = q * (o.side * Math.abs(across) + o.end * Math.abs(along));
  const hold = Math.max(0, UNIT.friction * (o.weight - q * (o.lift[0] + o.lift[1]) + T * DIAGONAL)) + T * DIAGONAL;
  const area = o.h * b.width;
  return { load: drag / area, capacity: hold / area };
}

/** Over: about its leeward piers, held by its straps; or, off them, about its own lower edge. */
export function unitRoll(b: BlockBuilding, q: number, across: number): UnitCheck {
  const o = bodyOf(b);
  const t = BLOCK_TYPES[b.type].unit!;
  const arm = b.shift ? b.depth / 2 : t.pierLine;
  // Each half lifts at its own middle.
  const lift = q * (o.lift[0] * (arm + b.depth / 4) + o.lift[1] * (arm - b.depth / 4));
  const over = (q * o.side * Math.abs(across) * o.h) / 2 + lift;
  const hold = b.shift ? o.weight * arm * b.capTrip : (o.weight + b.capTies * DIAGONAL * 2) * arm;
  const lever = (o.h * b.width * o.h) / 2;
  return { load: over / lever, capacity: hold / lever };
}

/** Rise of its center as it goes over its edge (m). */
const rise = (depth: number, h: number): number => Math.hypot(depth, h) / 2 - h / 2;

/** Drag per Pa (m²) and height (m) of the body that tumbles: the box, or only its floor. */
function tumbling(b: BlockBuilding, o: Body): { drag: number; h: number } {
  const plate = UNIT.tumble * b.width * b.depth;
  return b.lost.shell ? { drag: plate, h: BLOCK_TYPES[b.type].unit!.floorDepth } : { drag: Math.max(o.side, plate), h: o.h };
}

/** Apart as it lands: energy per kg when it comes down on its side, against a strength (J/kg). */
export function unitBreakup(b: BlockBuilding, q: number, across: number, strength: number): UnitCheck {
  const o = bodyOf(b);
  const m = o.weight / GRAVITY;
  const area = o.h * b.width;
  const { drag, h } = tumbling(b, o);
  // Tumbling, it turns its side to the wind.
  return { load: (q * drag * Math.max(Math.abs(across), DIAGONAL)) / area, capacity: Math.max(0, ((strength - GRAVITY * rise(b.depth, h)) * 2 * m) / (b.depth + h)) / area };
}

/** The least velocity pressure at which the next of these can happen, whatever the wind's angle. */
export function unitScreen(b: BlockBuilding): number {
  const o = bodyOf(b);
  if (b.rolledAt >= 0) {
    const next = !b.lost.shell ? b.capUnit.shell : !b.lost.chassis ? b.capUnit.chassis : !b.lost.wreck ? b.capUnit.wreck : Infinity;
    if (next === Infinity) return Infinity;
    const m = o.weight / GRAVITY;
    const { drag, h } = tumbling(b, o);
    return Math.max(0, ((next - GRAVITY * rise(b.depth, h)) * 2 * m) / (b.depth + h)) / drag;
  }
  const T = b.capTies * DIAGONAL;
  const slide = b.shift ? Infinity : (UNIT.friction * (o.weight + T) + T) / (Math.hypot(o.side, o.end) + UNIT.friction * (o.lift[0] + o.lift[1]));
  const one = unitRoll(b, 1, 1);
  return Math.min(slide, one.capacity / one.load);
}
