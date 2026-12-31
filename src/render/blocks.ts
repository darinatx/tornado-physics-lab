/**
 * Typed buildings (Spec 22, REND-34): every wall bay, pane, door, roof cell, parapet, sign band,
 * walkway, rooftop unit, floor and frame is its own box, there or gone by that part's state; a
 * gable's end is a wedge and a spire a pyramid. One instanced mesh per shape draws them all. A window that
 * breaks leaves its frame (REND-47: windows.ts) and is handed on to the flying glass (REND-48). A
 * mobile home that has rolled, and a fallen spire, are drawn where their body is (Spec 04).
 */
import * as THREE from "three";
import { BLOCK_TYPES, ENTRY } from "../config/blockTypes";
import { BLOCK_BODY_KINDS, DEBRIS_COLORS, DEBRIS_KINDS } from "../config/debris";
import { bayOpening, FLOOR_T } from "../core/blocks/contact";
import { blockColumns, blockToWorld, glassOf, streetFace } from "../core/blocks/layout";
import { BLOCK_ROOF_COLOR, blockRoofColor, blockWallColor, canopyY, farmTrim, gateColor, gateLeaves, OPEN_JOISTS, PARTITION_T, veneerColor } from "../core/blocks/pieces";
import { equivalentHouseDod } from "../core/blocks/rating";
import { BAY, CELL, noParapet } from "../core/blocks/types";
import type { BlockBuilding } from "../core/blocks/types";
import { unitBox } from "../core/blocks/unit";
import { isRound } from "../core/blocks/round";
import { RoundMesh, roundMaterial, roundTriangles } from "./roundBlocks";
import { CellDraws, inCells } from "./cellDraws";
import type { Eye } from "./farShapes";
import { RunMesh } from "./runMesh";
import { layerOf } from "./pieceView";
import type { DrawnPiece as Piece } from "./pieceView";
import { faceTangent, LOCAL_NORMALS } from "../core/damage/layout";
import { DOD_COLORS, HOUSE_COLORS, joined } from "./houses";
import type { Inst as BoxInst } from "./houses";
import { ChangedSlots } from "./uploads";
import { LONG_AGO, paneCount, paneMaterial, paneSeed, WHOLE } from "./windows";
import type { PaneInfo } from "./windows";

/** An instance: a box, a gable end's half (a right triangle standing on its base, the upright side at
 *  local −Z), a spire (a square pyramid standing on its base) or a window (a flat rectangle, X along its
 *  wall and Y up). */
export interface Inst extends BoxInst {
  shape?: "wedge" | "spire" | "window";
  pane?: PaneInfo;
}

/** A window that has just broken (REND-48). */
export interface Breaking {
  b: BlockBuilding;
  bay: number;
  /** When (sim s), and its own number (`paneSeed`). */
  at: number;
  seed: number;
}

export const BLOCK_COLORS = {
  floor: 0xa7a49c,
  /** A farm building's earth floor. */
  earth: 0x8a7659,
  roof: BLOCK_ROOF_COLOR,
  deck: DEBRIS_COLORS.metalSheet!,
  joist: DEBRIS_COLORS.joist!,
  frame: 0x8d2f25,
  column: 0xb9b6ad,
  beam: 0x8f7a6c,
  door: 0xe6e2da,
  crossWall: DEBRIS_COLORS.block!,
  unit: DEBRIS_COLORS.rooftopUnit!,
  canopy: DEBRIS_COLORS.canopy!,
  sheathing: DEBRIS_COLORS.osb!,
  truss: DEBRIS_COLORS.truss!,
  floorEdge: DEBRIS_COLORS.floorSection!,
  drywall: 0xe6e1d6,
  louver: 0x55534e,
  pier: 0x9d9a93,
  skirting: 0xd6d4cc,
  fascia: 0xe8e5dd,
  /** Entry doors: painted ones, a metal building's or shed's, and a storefront's in its glass; and their frames. */
  entry: [0x6b2f2a, 0x2f4a3c, 0x33475c, 0x4a3426],
  entryPlain: 0x5d6469,
  entryFrame: 0xe8e5dd,
  entryMetal: 0xaeb3b6,
  /** An old main street's cornices, and the stone over its windows (Spec 22 v1.26). */
  cornice: [0xd9d2c0, 0x4a4f45, 0x6a4b3a, 0xcfc8b8, 0x39434a],
  lintel: 0xcbc3b2,
  /** Sign bands, one per building or shop. */
  trim: [0x7a3b34, 0x35566e, 0x4f6b4a, 0x8a6a35, 0x5c4a6b, 0x3f4449],
} as const;

/** Thicknesses (m) that only matter to the eye. */
const T = { floor: 0.03, roof: 0.2, sheet: 0.1, pane: 0.06, trim: 0.06, trimHigh: 0.5, joist: [0.12, 0.45], purlin: [0.08, 0.2], girt: [0.06, 0.2], frame: 0.35, post: 0.12, column: 0.25, tall: 0.45, beam: [0.25, 0.4], truss: [0.05, 0.25], fascia: 0.22, cornice: [0.3, 0.45], sign: 0.6 } as const;
/** An entry door's thickness as drawn (m); it stands out from its wall by a few centimeters. */
const ENTRY_T = 0.1;
/** A mobile home's piers: spacing along it, and plan size (m). */
const PIERS = { every: 5, size: 0.4, course: 0.2 } as const;
/** The steps up to a mobile home's door: how many, how far each reaches out and how wide they are (m). */
const STEPS = { n: 3, out: 0.3, wide: 1.2 } as const;
const piersOf = (b: BlockBuilding): number => (b.floorY > 0 ? 2 * Math.max(2, Math.round(b.width / PIERS.every)) : 0);
/** A farm building's roof past its walls (m), and the most boxes its wide door is drawn with. */
const OVERHANG = 0.35;
const GATE_BOXES = 13;
/** Overlap of neighboring boxes (m). */
const SEAM = 0.02;
/** What would share a face with a wall stands this far behind it (m), or the two flicker. */
const TUCK = 0.06;
/** A wall's thickness as drawn (m). */
const wallOf = (type: BlockBuilding["type"]): number => (BLOCK_TYPES[type].family === "metal" ? 0.08 : BLOCK_TYPES[type].wallThickness);
/** Girts shown across an open metal wall bay. */
const OPEN_GIRTS = 2;

/** Boxes a building can need at most (fixed by its layout). */
export function blockSlots(b: BlockBuilding): number {
  if (isRound(b)) return 0;
  let n = 1; // floor
  if (BLOCK_TYPES[b.type].farm) n += GATE_BOXES + 4;
  for (const w of b.bays) n += (w.glass ? (windowed(b) ? 4 : 5) : w.door ? 5 : Math.max(1, b.frames.length ? OPEN_GIRTS : 0)) + 2 + (w.canopy ? 3 : 0) + (BLOCK_TYPES[b.type].timber ? 1 : 0);
  const lid = b.nx * b.nz;
  // (A framed building's floors are one box each; beams tie its columns together under the roof.)
  n += BLOCK_TYPES[b.type].family === "framed" ? lid * OPEN_JOISTS + b.stories - 1 + b.nx + b.nz + 2 : b.cells.length * OPEN_JOISTS;
  n += b.cells.filter((c) => c.hvac).length;
  if (b.floorY > 0) n += 1 + piersOf(b);
  n += (3 + (b.floorY > 0 ? STEPS.n : 0)) * (b.entries?.length ?? 0);
  return n + b.crossWalls.length + b.frames.length * 3 + blockColumns(b).length;
}

/** Is its glass drawn as windows (a belfry's louvers aren't)? */
const windowed = (b: Pick<BlockBuilding, "type">): boolean => !BLOCK_TYPES[b.type].glassTop;
export const windowSlots = (b: BlockBuilding): number => (windowed(b) ? b.total.glass : 0);

/** Wedges a building can need at most: a gable's four half ends. */
export const wedgeSlots = (b: BlockBuilding): number => (b.rise > 0 && !isRound(b) ? 4 : 0);
export const spireSlots = (b: BlockBuilding): number => (BLOCK_TYPES[b.type].spire ? 1 : 0);

/** Where a body the blocks draw is now. */
export interface BodyPose {
  pos: { x: number; y: number; z: number };
  q: readonly [number, number, number, number];
}

const qMul = (a: readonly number[], b: readonly number[]): Inst["q"] => {
  const [ax, ay, az, aw] = a as [number, number, number, number];
  const [bx, by, bz, bw] = b as [number, number, number, number];
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
};
const turn = (q: readonly [number, number, number, number], [x, y, z]: readonly [number, number, number]): [number, number, number] => {
  const p = qMul(qMul(q, [x, y, z, 0]), [-q[0], -q[1], -q[2], q[3]]);
  return [p[0], p[1], p[2]];
};

/** A mobile home that has rolled, as its body lies: what was still on it when it went, less its
 *  piers and skirting. */
function rolledInstances(b: BlockBuilding, damageColors: boolean, at: BodyPose, brokeAt?: ArrayLike<number> | null): Inst[] {
  const still = { ...b, x: 0, z: 0, yaw: 0, shift: null, rolledAt: -1 };
  const mid = unitBox(b).y;
  return blockInstances(still, damageColors, null, brokeAt)
    .filter((i) => i.p[1] > b.floorY - BLOCK_TYPES[b.type].unit!.floorDepth - 0.01)
    .map((i) => {
      const p = turn(at.q, [i.p[0], i.p[1] - mid, i.p[2]]);
      return { ...i, p: [at.pos.x + p[0], at.pos.y + p[1], at.pos.z + p[2]] as Inst["p"], q: qMul(at.q, i.q) };
    });
}

/** Nothing of it gone, moved or broken: what lies within can't be seen from outside. */
export const wholeBlock = (b: BlockBuilding): boolean =>
  !b.dod && !b.shift && b.rolledAt < 0 && !b.spireDown && !b.bracingDown && ![b.bayState, b.cellState, b.crossDown, b.frameDown, b.anchorDown].some((s) => s.some(Boolean));

/** Is the camera in it, or at its wall? */
const NEAR_WALL = 3;
function within(b: BlockBuilding, eye: Pick<Eye, "x" | "y" | "z">): boolean {
  const [dx, dz] = [eye.x - b.x, eye.z - b.z];
  if (Math.abs(dx) + Math.abs(dz) > b.width + b.depth + 2 * NEAR_WALL || eye.y > b.top + NEAR_WALL) return false;
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  return Math.abs(dx * c - dz * s) < b.width / 2 + NEAR_WALL && Math.abs(dx * s + dz * c) < b.depth / 2 + NEAR_WALL;
}

/** The boxes of a building without damage as few as they can be (REND-52; and a copy's in the look-only city, Spec 24): without what lies wholly
 *  inside, and flush neighbors of one color as one. From outside it is the same picture. */
export function wholeBoxes(b: BlockBuilding, all = blockInstances(b, false)): Inst[] {
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  // (What stands in the walls' own thickness can be a door.)
  const wall = wallOf(b.type);
  const hidden = (i: Inst) => {
    const [dx, dz] = [i.p[0] - b.x, i.p[2] - b.z];
    return Math.abs(dx * c - dz * s) + i.s[0] / 2 < b.width / 2 - wall && Math.abs(dx * s + dz * c) + i.s[2] / 2 < b.depth / 2 - wall && i.p[1] + i.s[1] / 2 < b.height - SEAM;
  };
  return joined(all.filter((i) => !i.shape && !hidden(i)), SEAM) as Inst[];
}

/** Pure: the boxes (wedges, spire, windows) standing now, and a rolled home or a fallen spire at `body`. `brokeAt`: when each
 *  bay's window broke (sim s; none: long ago). */
export function blockInstances(b: BlockBuilding, damageColors: boolean, body?: BodyPose | null, brokeAt?: ArrayLike<number> | null): Inst[] {
  if (isRound(b)) return []; // (`roundBlocks.ts`)
  const t = BLOCK_TYPES[b.type];
  const metal = t.family === "metal";
  const out: Inst[] = [];
  const dod = equivalentHouseDod(b.di, b.dod);
  const tint = damageColors && dod > 0 ? DOD_COLORS[dod]! : null;
  const wall = tint ?? blockWallColor(b);
  const wood = t.walls === "wood" || t.di === "C-3" || !!t.timber;
  const framed = t.family === "framed";
  const shop = t.di === 10 || t.di === 12;
  const skin = veneerColor(b);
  const q: Inst["q"] = [0, Math.sin(b.yaw / 2), 0, Math.cos(b.yaw / 2)];
  /** An axis-aligned box in the building's frame. */
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number) => {
    const p = blockToWorld(b, x, y, z);
    // A hair larger all round, so no daylight shows between neighbors.
    out.push({ p: [p.x, p.y, p.z], q, s: [sx + SEAM, sy + SEAM, sz + SEAM], color });
  };
  /** The same turned by `tilt` about its own long axis (a slope's). */
  const sloped = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tilt: number, color: number) => {
    box(x, y, z, sx, sy, sz, color);
    out[out.length - 1]!.q = qMul(q, [Math.sin(tilt / 2), 0, 0, Math.cos(tilt / 2)]);
  };
  // (A mobile home's is the dirt under it.)
  if (!t.unit && !t.onRoof) box(0, T.floor / 2, 0, b.width - 2 * TUCK, T.floor, b.depth - 2 * TUCK, t.farm ? BLOCK_COLORS.earth : BLOCK_COLORS.floor);
  if (t.spire && b.spireDown && body) {
    // Its body's length is the spire's height.
    const up = qMul(body.q, [0, 0, -Math.SQRT1_2, Math.SQRT1_2]);
    const foot = turn(body.q, [-t.spire.height / 2, 0, 0]);
    out.push({ shape: "spire", p: [body.pos.x + foot[0], body.pos.y + foot[1], body.pos.z + foot[2]], q: up, s: [t.spire.width, t.spire.height, t.spire.width], color: tint ?? BLOCK_COLORS.roof[b.type] });
  } else if (t.spire && !b.spireDown) {
    const p = blockToWorld(b, 0, b.height, 0);
    out.push({ shape: "spire", p: [p.x, p.y, p.z], q, s: [t.spire.width, t.spire.height, t.spire.width], color: tint ?? BLOCK_COLORS.roof[b.type] });
  }
  if (t.unit) {
    // Its piers stay where it stood; blocks laid dry, they are down to their bottom course once it has
    // rolled off them (and don't stand up through a floor that came down there).
    const n = piersOf(b) / 2;
    const low = b.rolledAt >= 0 ? PIERS.course : b.floorY - t.unit.floorDepth;
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) box(((k + 0.5) / n - 0.5) * b.width, low / 2, s * Math.min(t.unit.pierLine, b.depth / 2 - PIERS.size), PIERS.size, low, PIERS.size, BLOCK_COLORS.pier);
    // So do the steps to its door.
    for (const e of b.entries ?? []) {
      const [f, along] = [LOCAL_NORMALS[e.face]!, faceTangent(e.face)];
      for (let k = 0; k < STEPS.n; k++) {
        const [out, high] = [(e.face % 2 === 0 ? b.width : b.depth) / 2 + (k + 0.5) * STEPS.out, (b.floorY * (STEPS.n - k)) / (STEPS.n + 1)];
        box(f.x * out + along.x * e.u, high / 2, f.z * out + along.z * e.u, f.x ? STEPS.out : STEPS.wide, high, f.x ? STEPS.wide : STEPS.out, BLOCK_COLORS.pier);
      }
    }
    if (b.rolledAt >= 0) return body && !b.lost.shell ? [...out, ...rolledInstances(b, damageColors, body, brokeAt)] : out;
    box(0, b.floorY - t.unit.floorDepth / 2, 0, b.width - 2 * TUCK, t.unit.floorDepth, b.depth - 2 * TUCK, BLOCK_COLORS.floorEdge);
  }

  /** Do the frames holding this bay's girts stand (an end wall's: the frame at that end)? */
  const frameUp = (bay: number) => {
    const face = b.bays[bay]!.face;
    if (face % 2 === 0) return !b.frameDown[face === 0 ? b.frames.length - 1 : 0];
    return b.frames.every((f, i) => !b.frameDown[i] || !f.bays.includes(bay));
  };
  const trimColor = farmTrim(b);
  type On = (u: number, y: number, off: number, len: number, high: number, thick: number, color: number) => void;
  /** A wide door, once for all the bays it is in: its frame, its leaves hung in front of the wall and, on a barn, their braces. `u0`: the bay's middle. */
  const gate = (u0: number, on: On, size: { readonly width: number; readonly height: number }) => {
    const [k, wide] = [gateLeaves(size), size.width / gateLeaves(size)];
    on(-u0, size.height / 2 + 0.06, 0.02, size.width + 0.3, size.height + 0.12, 0.06, trimColor);
    for (let i = 0; i < k; i++) {
      const u = (i + 0.5 - k / 2) * wide - u0;
      on(u, size.height / 2, 0.08, wide - 0.06, size.height - 0.06, 0.08, tint ?? gateColor(b));
      if (b.type !== "barn") continue;
      for (const y of [0.12, size.height / 2, size.height - 0.12]) on(u, y, 0.13, wide - 0.06, 0.16, 0.03, trimColor);
      for (const s of [-1, 1]) on(u + s * (wide / 2 - 0.1), size.height / 2, 0.13, 0.16, size.height - 0.06, 0.03, trimColor);
    }
  };
  b.bays.forEach((w, i) => {
    const st = b.bayState[i]!;
    const n = LOCAL_NORMALS[w.face]!;
    const tan = faceTangent(w.face);
    const half = w.face % 2 === 0 ? b.width / 2 : b.depth / 2;
    /** A box on this bay: `u` along the wall from the bay's middle, `off` outward from its face. */
    const on = (u: number, y: number, off: number, len: number, high: number, thick: number, color: number) => {
      const a = w.u + u;
      box(n.x * (half + off) + tan.x * a, y, n.z * (half + off) + tan.z * a, n.x ? thick : len, high, n.x ? len : thick, color);
    };
    const th = wallOf(b.type);
    if (!(st & BAY.wall)) {
      const o = bayOpening(b, i);
      const y0 = w.y0;
      // (Under a flat roof without a parapet it stops just short of the roof's top.)
      const high = b.storyHeight - (!w.story && !b.rise && !t.parapet ? TUCK : 0);
      const y1 = y0 + high;
      const face = t.veneerWeight && !tint && !(st & BAY.veneer) ? skin : wall;
      if (!o) on(0, y0 + high / 2, -th / 2, w.len, high, th, face);
      else {
        for (const s of [-1, 1]) {
          const side = w.len / 2 - o.half - s * o.u;
          if (side > 0.01) on(s * (w.len / 2 - side / 2), y0 + high / 2, -th / 2, side, high, th, face);
        }
        on(o.u, (o.y1 + y1) / 2, -th / 2, o.half * 2, y1 - o.y1, th, face);
        if (o.y0 > y0) on(0, (o.y0 + y0) / 2, -th / 2, o.half * 2, o.y0 - y0, th, face);
        if (w.glass && !t.glassTop) {
          // Its glass, or its frame and what is left in it (REND-47).
          const p = blockToWorld(b, n.x * (half - th / 2) + tan.x * w.u, (o.y0 + o.y1) / 2, n.z * (half - th / 2) + tan.z * w.u);
          const turnY = b.yaw + Math.atan2(-tan.z, tan.x);
          const pane: PaneInfo = { seed: paneSeed(b.id, i), at: st & BAY.glass ? brokeAt?.[i] ?? LONG_AGO : WHOLE, panes: paneCount(o.half * 2), white: !framed && !shop };
          out.push({ shape: "window", p: [p.x, p.y, p.z], q: [0, Math.sin(turnY / 2), 0, Math.cos(turnY / 2)], s: [o.half * 2 + SEAM, o.y1 - o.y0 + SEAM, 1], color: HOUSE_COLORS.glass, pane });
        } else if (w.gate) {
          if (!(st & BAY.door) && w.gate.bays[0] === i) gate(w.u, on, w.gate.size);
        } else if (!(st & (w.glass ? BAY.glass : BAY.door))) on(0, (o.y0 + o.y1) / 2, -th / 2, o.half * 2, o.y1 - o.y0, T.pane, w.door ? BLOCK_COLORS.door : t.glassTop ? BLOCK_COLORS.louver : HOUSE_COLORS.glass);
      }
    } else if (metal && frameUp(i)) for (let k = 1; k <= OPEN_GIRTS; k++) on(0, (k * b.height) / (OPEN_GIRTS + 1), -0.15, w.len, T.girt[1], T.girt[0], BLOCK_COLORS.joist);
    const top = b.height + t.parapet;
    if (t.parapet > 0 && !w.story && !noParapet(w, st)) on(0, b.height + t.parapet / 2, -t.wallThickness / 2, w.len, t.parapet, t.wallThickness, t.veneerWeight && !tint ? skin : wall);
    if (t.unit) {
      if (!(st & BAY.trim)) on(0, b.floorY / 2, -0.02, w.len, b.floorY, 0.04, BLOCK_COLORS.skirting);
    } else if (t.timber) {
      // A cornice along the wall by the street, a stone coping on the other walls, stone over each window and a shop's sign over its glass.
      if (!w.story && !(st & (BAY.trim | BAY.wall)) && !((w.inner ?? 0) & BAY.trim)) {
        if (w.face === streetFace(b)) on(0, top - T.cornice[1] / 2, T.cornice[0] / 2, w.len, T.cornice[1], T.cornice[0], BLOCK_COLORS.cornice[b.id % BLOCK_COLORS.cornice.length]!);
        else on(0, top - T.fascia / 4, T.trim / 2, w.len, T.fascia / 2, T.trim, BLOCK_COLORS.lintel);
      }
      const o = st & BAY.wall ? null : bayOpening(b, i);
      if (o && glassOf(t, w.face, w.story === b.stories - 1, b.plain) === t.shopFront) on(0, o.y1 + T.sign / 2 + 0.05, T.trim / 2, w.len, T.sign, T.trim, BLOCK_COLORS.trim[b.id % BLOCK_COLORS.trim.length]!);
      else if (o) on(0, o.y1 + 0.1, T.trim / 4, o.half * 2 + 0.3, 0.2, T.trim / 2, BLOCK_COLORS.lintel);
    } else if (t.farm) {
      // Trim along the eave, or a gable end's corner boards.
      if (!(st & (BAY.trim | BAY.wall))) {
        if (n.x) on((w.u < 0 ? -1 : 1) * (w.len / 2 - 0.1), b.height / 2, T.trim / 2, 0.2, b.height, T.trim, trimColor);
        else on(0, top - T.fascia / 2, T.trim / 2, w.len, T.fascia, T.trim, trimColor);
      }
    } else if (wood || framed || t.veneerWeight) {
      if (!w.story && !(st & (BAY.trim | BAY.wall)) && !(b.rise > 0 && n.x)) on(0, top - T.fascia / 2, T.trim / 2, w.len, T.fascia, T.trim, BLOCK_COLORS.fascia);
    } else if (!(st & (BAY.trim | BAY.wall)) && !(t.parapet > 0 && noParapet(w, st))) {
      const sign = BLOCK_COLORS.trim[(b.id + (t.shopBays ? w.room : 0)) % BLOCK_COLORS.trim.length]!;
      on(0, top - T.trimHigh / 2, T.trim / 2, w.len, T.trimHigh, T.trim, sign);
    }
    if (w.canopy && !(st & BAY.canopy)) {
      const y = canopyY(b);
      on(0, y, t.canopy / 2, w.len, 0.2, t.canopy, BLOCK_COLORS.canopy);
      for (const s of [-1, 1]) on(s * (w.len / 2 - T.post), y / 2, t.canopy - T.post, T.post, y, T.post, BLOCK_COLORS.canopy);
    }
  });

  // Its entry doors go with the wall they are in.
  for (const e of b.entries ?? []) {
    const [n, tan] = [LOCAL_NORMALS[e.face]!, faceTangent(e.face)];
    const bays = b.bays.flatMap((w, i) => (w.face === e.face && w.story === b.stories - 1 && Math.abs(w.u - e.u) < (w.len + e.width) / 2 - 0.01 ? [i] : []));
    if (bays.some((i) => b.bayState[i]! & BAY.wall)) continue;
    const half = e.face % 2 === 0 ? b.width / 2 : b.depth / 2;
    const glass = bays.some((i) => { const o = bayOpening(b, i); return !!o && Math.abs(b.bays[i]!.u - e.u) < o.half + e.width / 2; });
    const leaf = (u: number, off: number, wide: number, high: number, color: number) => {
      const out = half + off - ENTRY_T / 2;
      box(n.x * out + tan.x * u, b.floorY + high / 2, n.z * out + tan.z * u, n.x ? ENTRY_T : wide, high, n.x ? wide : ENTRY_T, color);
    };
    const plain = metal || b.type === "warehouse";
    leaf(e.u, 0.03, e.width + 0.16, ENTRY.height + 0.08, glass || plain ? BLOCK_COLORS.entryMetal : BLOCK_COLORS.entryFrame);
    // (A pair has a line between its leaves.)
    const leaves = Math.round(e.width / ENTRY.width);
    for (let k = 0; k < leaves; k++)
      leaf(e.u + ((k + 0.5) / leaves - 0.5) * e.width, 0.06, e.width / leaves - 0.06, ENTRY.height, glass ? HOUSE_COLORS.glass : plain ? BLOCK_COLORS.entryPlain : BLOCK_COLORS.entry[b.id % BLOCK_COLORS.entry.length]!);
  }

  const cw = b.width / b.nx;
  const cd = b.depth / b.nz;
  b.cells.forEach((c, i) => {
    const st = b.cellState[i]!;
    if (st & CELL.roof) return;
    if (c.story) {
      if (framed) {
        // (Just inside its walls.)
        if (i % (b.nx * b.nz) === 0) box(0, c.y - FLOOR_T / 2, 0, b.width - 0.04, FLOOR_T, b.depth - 0.04, BLOCK_COLORS.floorEdge);
        return;
      }
      box(c.x, c.y - FLOOR_T / 2, c.z, cw - 0.04, FLOOR_T, cd - 0.04, BLOCK_COLORS.floorEdge);
      return;
    }
    const cover = tint ?? blockRoofColor(b);
    if (b.rise > 0) {
      // On its slope, from the eave to the ridge.
      const up = b.rise / (b.depth / 2);
      const long = cd * Math.hypot(1, up);
      const side = c.z > 0 ? 1 : -1;
      const tilt = side * Math.atan(up);
      const y = b.height + b.rise / 2;
      if (st & CELL.deck) for (let k = 0; k < OPEN_JOISTS; k++) sloped(c.x + ((k + 0.5) / OPEN_JOISTS - 0.5) * cw, y - T.truss[1] / 2, c.z, T.truss[0], T.truss[1], long, tilt, BLOCK_COLORS.truss);
      else {
        // (A hair past the wall at a gable end, or the two share a face.)
        const edge = t.farm ? OVERHANG : SEAM;
        const past = c.ix === 0 ? -edge : c.ix === b.nx - 1 ? edge : 0;
        if (t.farm) {
          // Its roof reaches out over the walls, right on the trusses.
          const run = OVERHANG / 2 / Math.hypot(1, up);
          sloped(c.x + past / 2, y - up * run + T.sheet / 2, c.z + side * run, cw + Math.abs(past), T.sheet, long + OVERHANG, tilt, cover);
        } else sloped(c.x + past / 2, y - T.roof / 2, c.z, cw + Math.abs(past), T.roof, long, tilt, st & CELL.cover ? BLOCK_COLORS.sheathing : cover);
      }
      for (const e of [-1, 1]) {
        if (c.ix !== (e < 0 ? 0 : b.nx - 1)) continue;
        const p = blockToWorld(b, e * (b.width / 2 - t.wallThickness / 2), b.height, 0);
        out.push({ shape: "wedge", p: [p.x, p.y, p.z], q: side > 0 ? q : qMul(q, [0, 1, 0, 0]), s: [t.wallThickness, b.rise, b.depth / 2], color: wall });
      }
      return;
    }
    if (st & CELL.deck) {
      // Open to the joists (metal buildings: purlins along the building over the frames).
      for (let k = 0; k < OPEN_JOISTS; k++) {
        const f = (k + 0.5) / OPEN_JOISTS - 0.5;
        if (metal) box(c.x, b.height - T.purlin[1] / 2, c.z + f * cd, cw, T.purlin[1], T.purlin[0], BLOCK_COLORS.joist);
        else if (t.timber) box(c.x, b.height - T.truss[1] / 2, c.z + f * cd, cw, T.truss[1], T.truss[0], BLOCK_COLORS.truss);
        else box(c.x + f * cw, b.height - T.joist[1] / 2, c.z, T.joist[0], T.joist[1], cd, BLOCK_COLORS.joist);
      }
    } else {
      const bare = !metal && (st & CELL.cover) !== 0;
      // (Its edges behind the walls' faces.)
      const [x0, x1] = [Math.max(c.x - cw / 2, TUCK - b.width / 2), Math.min(c.x + cw / 2, b.width / 2 - TUCK)];
      const [z0, z1] = [Math.max(c.z - cd / 2, TUCK - b.depth / 2), Math.min(c.z + cd / 2, b.depth / 2 - TUCK)];
      box((x0 + x1) / 2, b.height - T.roof / 2, (z0 + z1) / 2, x1 - x0, T.roof, z1 - z0, bare ? (wood ? BLOCK_COLORS.sheathing : BLOCK_COLORS.deck) : cover);
    }
    if (c.hvac && !(st & CELL.hvac)) {
      const d = DEBRIS_KINDS.rooftopUnit.dims;
      box(c.x, b.height + d[2] / 2, c.z, d[0], d[2], d[1], BLOCK_COLORS.unit);
    }
  });
  b.crossWalls.forEach((w, i) => {
    const h = b.storyHeight - (w.story ? FLOOR_T : T.roof);
    if (!b.crossDown[i]) box(w.x, w.y0 + h / 2, 0, t.partition ? PARTITION_T : t.wallThickness, h, b.depth - 2 * t.wallThickness, wood || t.partition ? BLOCK_COLORS.drywall : BLOCK_COLORS.crossWall);
  });
  for (const c of blockColumns(b)) {
    if (!framed && c.cells.every((k) => b.cellState[k]! & CELL.roof)) continue;
    // One on the edge of the plan stands just inside the wall there.
    const inside = (v: number, half: number) => Math.max(-half, Math.min(half, v));
    const y0 = t.onRoof ? b.floorY : 0;
    const h = b.height - T.roof - y0;
    const size = framed ? T.tall : T.column;
    box(inside(c.x, b.width / 2 - size - t.wallThickness), y0 + h / 2, inside(c.z, b.depth / 2 - size - t.wallThickness), size, h, size, BLOCK_COLORS.column);
  }
  if (framed) {
    // The beams that held the roof stay with the columns.
    const y = b.height - T.roof - T.beam[1] / 2;
    const inX = b.width / 2 - T.tall - t.wallThickness;
    const inZ = b.depth / 2 - T.tall - t.wallThickness;
    for (let k = 0; k <= b.nx; k++) box(Math.max(-inX, Math.min(inX, (k / b.nx - 0.5) * b.width)), y, 0, T.beam[0], T.beam[1], 2 * inZ, BLOCK_COLORS.beam);
    for (let k = 0; k <= b.nz; k++) box(0, y, Math.max(-inZ, Math.min(inZ, (k / b.nz - 0.5) * b.depth)), 2 * inX, T.beam[1], T.beam[0], BLOCK_COLORS.beam);
  }
  b.frames.forEach((f, i) => {
    if (b.frameDown[i]) return;
    const h = b.height - T.roof - T.purlin[1];
    const x = f.x - Math.sign(f.x) * (Math.abs(f.x) > b.width / 2 - 0.01 ? T.frame : 0);
    for (const s of [-1, 1]) box(x, h / 2, s * (b.depth / 2 - T.frame), T.frame * 0.6, h, T.frame, BLOCK_COLORS.frame);
    box(x, h - T.frame / 2, 0, T.frame * 0.6, T.frame, b.depth - T.frame * 2, BLOCK_COLORS.frame);
  });
  return out;
}

export interface BlockLayer {
  readonly group: THREE.Group;
  /** Redraw buildings whose damage changed (or all after a reset or a color change), and those whose
   *  body moved: `pieces` flying or lying about, `settled` in the permanent field. `t`: the moment drawn (sim s). `eye`: where the camera is,
   *  which sees more of a building it is in (REND-52). */
  sync(blocks: readonly BlockBuilding[], damageColors: boolean, pieces?: readonly Piece[], settled?: SettledField, t?: number, eye?: Pick<Eye, "x" | "y" | "z"> | null): void;
  /** The windows seen to break since the last call (REND-48). */
  takeBroken(): Breaking[];
  /** Draw those in view only (REND-51); until then all are drawn. */
  show(frustum: THREE.Frustum): void;
}

/** The permanent debris field: its pieces, and how many older ones it has dropped (Spec 04). */
export interface SettledField {
  pieces: readonly Piece[];
  dropped: number;
}

/** A unit right-triangle prism: X its thickness (centered), the upright side at z = 0, its base to z = 1. */
function wedgeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(0, 1)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  // Drawn in XY and extruded along Z: its X becomes Z, its depth X.
  return g.translate(0, 0, -0.5).rotateY(-Math.PI / 2);
}
/** A unit square pyramid standing on y = 0. */
const spireGeometry = (): THREE.BufferGeometry => new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0).toNonIndexed();

/** The bodies the blocks draw (rolled homes, fallen spires), by the building they came from. */
class BlockBodies {
  /** Theirs among the settled pieces, with each one's number in the whole field, and how far that has been read (REND-46: of 40,000 settled
   *  pieces a few are theirs, and one is hidden in nearly every state). */
  private own: { p: Piece; no: number }[] = [];
  private seen = 0;
  private list: readonly Piece[] | null = null;
  at(pieces: readonly Piece[], st: SettledField): Map<number, Piece> {
    // The field only grows at its end and loses its oldest; any of it may be hidden.
    if (st.pieces !== this.list || st.dropped + st.pieces.length < this.seen) {
      this.own = [];
      this.seen = 0;
      this.list = st.pieces;
    }
    for (this.seen = Math.max(this.seen, st.dropped); this.seen < st.dropped + st.pieces.length; this.seen++) {
      const p = st.pieces[this.seen - st.dropped]!;
      if (BLOCK_BODY_KINDS.has(p.kind)) this.own.push({ p, no: this.seen });
    }
    if (this.own.length && this.own[0]!.no < st.dropped) this.own = this.own.filter((o) => o.no >= st.dropped);
    const out = new Map<number, Piece>();
    for (const { p } of this.own) if (!p.hidden) out.set(p.sourceId, p);
    for (const p of pieces) if (layerOf(p) === "blocks" && !p.hidden) out.set(p.sourceId, p);
    return out;
  }
}

/** One instanced mesh with a run of slots per building, in the order of the cells. */
class ShapeMesh {
  mesh: THREE.InstancedMesh | null = null;
  private cells: CellDraws | null = null;
  private offsets: number[] = [];
  private extra: THREE.InstancedBufferAttribute | null = null;
  private readonly changed = new ChangedSlots();
  constructor(
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly slots: (b: BlockBuilding) => number,
    /** Numbers of its own an instance carries besides (the windows'), and the attribute they go in. */
    private readonly more?: { name: string; size: number; of: (i: Inst) => readonly number[] },
  ) {}
  reset(blocks: readonly BlockBuilding[], group: THREE.Group, { order, from }: ReturnType<typeof inCells>): void {
    this.cells?.dispose();
    this.mesh = this.cells = null;
    this.offsets = [];
    let n = 0;
    const starts = [...order].map((i) => {
      const at = (this.offsets[i] = n);
      n += this.slots(blocks[i]!);
      return at;
    });
    starts.push(n);
    if (!n) return;
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, n);
    this.mesh.name = this.geometry.name;
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, color.setHex(0xffffff));
    if (this.more) {
      this.extra = new THREE.InstancedBufferAttribute(new Float32Array(n * this.more.size), this.more.size);
      this.geometry.setAttribute(this.more.name, this.extra);
    }
    group.add(this.mesh);
    // (A cell without any of them has no slots.)
    this.cells = new CellDraws(this.mesh, [...new Set(from.map((r) => starts[r]!))]);
  }
  write(i: number, b: BlockBuilding, list: readonly Inst[]): void {
    const { mesh } = this;
    const k0 = this.offsets[i]!;
    const k1 = k0 + this.slots(b);
    if (!mesh || k1 === k0) return;
    for (let j = 0, k = k0; k < k1; j++, k++) {
      const inst = list[j];
      if (!inst) {
        mesh.setMatrixAt(k, zero);
        continue;
      }
      mesh.setMatrixAt(k, m.compose(pos.set(...inst.p), quat.set(...inst.q), scl.set(...inst.s)));
      mesh.setColorAt(k, color.setHex(inst.color));
      if (this.extra) (this.extra.array as Float32Array).set(this.more!.of(inst), k * this.more!.size);
    }
    this.changed.add(k0, k1 - k0);
  }
  /** Have what was written sent (REND-38). */
  done(): void {
    if (this.mesh) this.cells!.wrote(this.changed.mark(this.mesh.instanceMatrix, this.mesh.instanceColor, this.extra));
  }
  show(frustum: THREE.Frustum): void {
    this.cells?.show(frustum);
  }
}
const m = new THREE.Matrix4();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scl = new THREE.Vector3();
const zero = new THREE.Matrix4().makeScale(0, 0, 0);
const color = new THREE.Color();
const NO_PIECES: readonly Piece[] = [];
const NONE_SETTLED = { pieces: NO_PIECES, dropped: 0 };

/** A shape by the name its meshes go by. */
const named = <T extends THREE.BufferGeometry>(name: string, g: T): T => Object.assign(g, { name });

/**
 * The typed buildings of a town that joins tile by tile (Spec 24, Slice D): those that come together are a layer of their own, built once, so that
 * the next tile's cost those before it nothing. In a town that is all there from the start: one layer.
 */
export function createBlockLayers(): BlockLayer {
  const group = new THREE.Group();
  const parts: { layer: BlockLayer; own: BlockBuilding[] }[] = [];
  let last: readonly BlockBuilding[] | null = null;
  let had = 0;
  const add = (own: BlockBuilding[]) => {
    const layer = createBlockLayer();
    group.add(layer.group);
    parts.push({ layer, own });
  };
  return {
    group,
    sync(blocks, ...rest) {
      if (blocks !== last || blocks.length < had) {
        for (const { layer } of parts.splice(0)) {
          layer.sync([], false);
          group.remove(layer.group);
        }
        last = blocks;
        had = 0;
      }
      if (blocks.length > had) add(blocks.slice(had));
      had = blocks.length;
      for (const { layer, own } of parts) layer.sync(own, ...rest);
    },
    show: (frustum) => parts.forEach(({ layer }) => layer.show(frustum)),
    takeBroken: () => parts.flatMap(({ layer }) => layer.takeBroken()),
  };
}

export function createBlockLayer(): BlockLayer {
  const group = new THREE.Group();
  const material = new THREE.MeshLambertMaterial();
  const boxes = new RunMesh(group, named("typed", new THREE.BoxGeometry(1, 1, 1)), material);
  const wedges = new ShapeMesh(named("typed-wedge", wedgeGeometry()), material, wedgeSlots);
  const spires = new ShapeMesh(named("typed-spire", spireGeometry()), new THREE.MeshLambertMaterial({ flatShading: true }), spireSlots);
  const time = { value: 0 };
  const windows = new ShapeMesh(named("typed-window", new THREE.PlaneGeometry(1, 1)), paneMaterial(time), windowSlots, { name: "aPane", size: 4, of: ({ pane: p }) => (p ? [p.seed, p.at, p.panes, +p.white] : [0, WHOLE, 1, 0]) });
  const shapes = [wedges, spires, windows];
  const rounds = new RoundMesh(roundMaterial());
  const bodies = new BlockBodies();
  /** When each bay's window was seen to break (sim s; `WHOLE`: it stands), by building; null: it has none. */
  let brokeAt: (Float64Array | null)[] = [];
  let broken: Breaking[] = [];
  /** Note the windows that broke since building i was last drawn (`before`: before anyone looked). */
  const noteWindows = (b: BlockBuilding, i: number, t: number, before: boolean) => {
    const at = brokeAt[i];
    if (!at) return;
    for (let k = 0; k < at.length; k++) {
      // (A wall that goes takes its glass with it.)
      const gone = b.bays[k]!.glass && (b.bayState[k]! & (BAY.glass | BAY.wall)) !== 0;
      if (gone === at[k]! < WHOLE) continue;
      at[k] = !gone ? WHOLE : before ? LONG_AGO : t;
      // (Those of a home that rolled are where its body is: the debris model's to show.)
      if (gone && !before && b.rolledAt < 0) broken.push({ b, bay: k, at: t, seed: paneSeed(b.id, k) });
    }
  };
  let last: readonly BlockBuilding[] | null = null;
  let lastColors: boolean | null = null;
  let revs: number[] = [];
  /** Where each building's body was drawn. */
  let drawn: (string | null)[] = [];
  let anyBodies = false;
  /** Drawn with what stands within? The camera is in it. */
  let open: boolean[] = [];
  /** All it is drawn by, and its boxes: as few as they can be while it is whole and seen from outside (REND-52). */
  const partsOf = (b: BlockBuilding, i: number, damageColors: boolean, p: Piece | null) => {
    const all = blockInstances(b, damageColors, p, brokeAt[i]);
    const few = !open[i] && wholeBlock(b);
    return { all, few, boxes: few ? wholeBoxes(b, all) : all.filter((k) => !k.shape) };
  };
  return {
    group,
    sync(blocks, damageColors, pieces = NO_PIECES, settled = NONE_SETTLED, t = 0, eye = null) {
      time.value = t;
      const fresh = blocks !== last;
      if (fresh) {
        brokeAt = blocks.map((b) => (windowSlots(b) ? new Float64Array(b.bays.length).fill(WHOLE) : null));
        broken = [];
        revs = blocks.map(() => -1);
        drawn = blocks.map(() => null);
        open = blocks.map(() => false);
        anyBodies = blocks.some((b) => BLOCK_TYPES[b.type].unit || BLOCK_TYPES[b.type].spire || isRound(b));
      }
      const all = fresh || damageColors !== lastColors;
      last = blocks;
      lastColors = damageColors;
      // (Only once one of them has left its place.)
      const at = anyBodies && blocks.some((b) => b.rolledAt >= 0 || b.spireDown) ? bodies.at(pieces, settled) : null;
      const changed: { i: number; parts: ReturnType<typeof partsOf> }[] = [];
      const poses = new Map<number, Piece>();
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i]!;
        const p = at && (b.rolledAt >= 0 || b.spireDown) ? at.get(b.id) ?? null : null;
        const where = p ? `${p.pos.x},${p.pos.y},${p.pos.z},${p.q[0]},${p.q[1]},${p.q[2]}` : null;
        const inside = !!eye && within(b, eye);
        if (!all && revs[i] === b.rev && drawn[i] === where && open[i] === inside) continue;
        revs[i] = b.rev;
        drawn[i] = where;
        open[i] = inside;
        noteWindows(b, i, t, fresh);
        if (p && isRound(b)) poses.set(i, p);
        changed.push({ i, parts: partsOf(b, i, damageColors, p) });
      }
      if (fresh) {
        const cells = inCells(blocks.length, (i) => blocks[i]!);
        boxes.build(changed.map((c) => c.parts.boxes), cells);
        for (const s of shapes) s.reset(blocks, group, cells);
        rounds.reset(blocks, group);
      } else for (const { i, parts } of changed) boxes.write(i, parts.boxes, parts.few);
      for (const { i } of changed) {
        const b = blocks[i]!;
        if (!isRound(b)) continue;
        const p = poses.get(i);
        const turned = (v: { x: number; y: number; z: number }) => { const [x, y, z] = turn(p!.q, [v.x, v.y, v.z]); return { x, y, z }; };
        rounds.write(i, roundTriangles(b, damageColors, p ? { turn: turned, at: (v) => { const w = turned(v); return { x: p.pos.x + w.x, y: p.pos.y + w.y, z: p.pos.z + w.z }; } } : null));
      }
      rounds.done();
      for (const { i, parts } of changed) {
        wedges.write(i, blocks[i]!, parts.all.filter((k) => k.shape === "wedge"));
        spires.write(i, blocks[i]!, parts.all.filter((k) => k.shape === "spire"));
        windows.write(i, blocks[i]!, parts.all.filter((k) => k.shape === "window"));
      }
      boxes.done();
      for (const s of shapes) s.done();
    },
    show(frustum) {
      boxes.show(frustum);
      for (const s of shapes) s.show(frustum);
    },
    takeBroken() {
      const out = broken;
      if (out.length) broken = [];
      return out;
    },
  };
}
