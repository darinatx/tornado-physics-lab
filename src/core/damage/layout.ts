/**
 * Component layout of a gable house (Spec 03 v2), one story or two (Spec 22). Local frame: X along the width
 * (ridge), Z along the depth, Y up; faces 0:+X, 1:+Z, 2:−X, 3:−Z (front).
 */
import { AREAL_MASS, LAYOUT, TWO_STORY } from "../../config/buildings";
import { DOOR } from "../../config/structure";
import type { Vec2, Vec3 } from "../math/vec";
import type { Building, HouseSpec, RoofSection, WallPanel } from "./types";

export const LOCAL_NORMALS: readonly Vec2[] = [
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: -1, z: 0 },
  { x: 0, z: -1 },
];

/** Along-face unit vector for face k (right-handed with the normal). */
export function faceTangent(k: number): Vec2 {
  const n = LOCAL_NORMALS[k]!;
  return { x: -n.z, z: n.x };
}

export function faceLength(b: Pick<HouseSpec, "width" | "depth">, k: number): number {
  return k % 2 === 0 ? b.depth : b.width;
}

export function columns(width: number): number {
  return Math.max(2, Math.round(width / LAYOUT.panelTarget));
}

export function endPanels(depth: number): number {
  return Math.max(2, Math.round(depth / LAYOUT.panelTarget));
}

/** Local → world for a house (applies yaw, position and any shift). */
export function toWorld(b: Pick<Building, "x" | "z" | "yaw" | "shift">, lx: number, ly: number, lz: number, shifted = true): Vec3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const ox = shifted ? (b.shift?.x ?? 0) : 0;
  const oz = shifted ? (b.shift?.z ?? 0) : 0;
  return { x: b.x + ox + lx * c + lz * s, y: ly, z: b.z + oz - lx * s + lz * c };
}

/** Local center of a wall panel at height h (m). */
export function panelCenter(b: Pick<HouseSpec, "width" | "depth">, p: WallPanel, h: number): Vec3 {
  const n = LOCAL_NORMALS[p.face]!;
  const t = faceTangent(p.face);
  const half = p.face % 2 === 0 ? b.width / 2 : b.depth / 2;
  return { x: n.x * half + t.x * p.u, y: h, z: n.z * half + t.z * p.u };
}

type Storied = Pick<HouseSpec, "wallHeight" | "stories">;

/** The upper floor's top above the slab (m); 0 for a one-story house. */
export const floorLevel = (b: Pick<HouseSpec, "stories">): number => (b.stories === 2 ? TWO_STORY.storyHeight : 0);

/** Height of the walls round the rooms on the slab (m): to the eave, or to the floor above. */
export const lowerWall = (b: Storied): number => (b.stories === 2 ? TWO_STORY.storyHeight - TWO_STORY.floorDepth : b.wallHeight);

/** A wall panel's bottom above the slab, and its height (m). */
export const panelBase = (b: Storied, p: Pick<WallPanel, "ground">): number => (p.ground ? 0 : floorLevel(b));
export const panelHeight = (b: Storied, p: Pick<WallPanel, "ground">): number => (p.ground ? lowerWall(b) : b.stories === 2 ? b.wallHeight - TWO_STORY.storyHeight : b.wallHeight);

/** How many of the house's panels carry the roof (they come first), and the first of those round
 *  the rooms on the slab: on one story, all of them and the same ones. */
export const upperPanels = (b: Pick<Building, "panels" | "floor">): number => (b.floor ? b.panels.length / 2 : b.panels.length);
export const lowerFrom = (b: Pick<Building, "panels" | "floor">): number => (b.floor ? b.panels.length / 2 : 0);

/** Lays out wall panels and roof sections; capacities are filled in by createHouse. */
export function layoutPanels(spec: HouseSpec, rng: () => number): { panels: WallPanel[]; sections: RoofSection[]; nx: number; ne: number } {
  const nx = columns(spec.width);
  const ne = endPanels(spec.depth);
  const panels: WallPanel[] = [];
  // Two stories: the upper one's panels first, then the ground story's, with the garage.
  for (let k = 0; k < 4 * (spec.stories ?? 1); k++) {
    const face = k % 4;
    const garageHere = spec.stories !== 2 || k >= 4;
    const n = face % 2 === 0 ? ne : nx;
    const len = faceLength(spec, face) / n;
    for (let i = 0; i < n; i++) {
      const u = -faceLength(spec, face) / 2 + (i + 0.5) * len;
      // Roof column over this panel: eave walls follow the columns; end walls use the end bay.
      let col: number;
      if (face === 3) col = i; // tangent +X: u increases with x
      else if (face === 1) col = nx - 1 - i; // tangent −X
      else col = face === 0 ? nx - 1 : 0;
      const isGarage = spec.hasGarage && garageHere && face === 3 && i === 0;
      panels.push({
        face,
        u,
        len,
        col,
        isGarage,
        hasWindow: !isGarage && rng() < LAYOUT.windowShare,
        ...(k >= 4 ? { ground: true as const } : {}),
        cap: 0,
        failed: null,
      });
    }
  }
  const sections: RoofSection[] = [];
  for (let col = 0; col < nx; col++)
    for (const slope of [-1, 1] as const)
      for (const row of [0, 1] as const)
        sections.push({
          col,
          slope,
          row,
          // Corner zones (end column, eave row) carry the highest suction.
          edge: (col === 0 || col === nx - 1) && row === 0,
          area: 0,
          coverCap: 0,
          deckCap: 0,
          cover: null,
          deck: null,
        });
  for (const s of sections) s.area = sectionGeometry(spec, nx, s).area;
  return { panels, sections, nx, ne };
}

/** Geometry of a roof section in local coordinates: center, size and pitch. */
export function sectionGeometry(b: Pick<HouseSpec, "width" | "depth" | "wallHeight" | "roofRise">, nx: number, s: RoofSection) {
  const oh = LAYOUT.overhang;
  const halfRun = b.depth / 2 + oh;
  const pitch = Math.atan2(b.roofRise, b.depth / 2);
  const slopeLen = halfRun / Math.cos(pitch);
  const colW = (b.width + 2 * oh) / nx;
  const x = -b.width / 2 - oh + (s.col + 0.5) * colW;
  // Row 0 covers the outer half of the slope (toward the eave), row 1 the inner half.
  const frac = s.row === 0 ? 0.75 : 0.25;
  const z = s.slope * halfRun * frac;
  // Height along the slope line from the eave (wallHeight − oh·tan) to the ridge.
  const eaveY = b.wallHeight - oh * Math.tan(pitch);
  const y = eaveY + (b.wallHeight + b.roofRise - eaveY) * (1 - frac);
  return { center: { x, y, z }, width: colW, length: slopeLen / 2, pitch: s.slope * pitch, area: colW * (slopeLen / 2) };
}

/** The floor a roof section covers (local plan rectangle, its overhang left out): the sections'
 *  plans tile the floor exactly (Spec 04 v3.2: the attic over it). */
export function sectionPlan(b: Pick<HouseSpec, "width" | "depth">, nx: number, s: RoofSection): { x0: number; x1: number; z0: number; z1: number; area: number } {
  const oh = LAYOUT.overhang;
  const halfRun = b.depth / 2 + oh;
  const colW = (b.width + 2 * oh) / nx;
  const x0 = Math.max(-b.width / 2 - oh + s.col * colW, -b.width / 2);
  const x1 = Math.min(-b.width / 2 - oh + (s.col + 1) * colW, b.width / 2);
  // Row 0 the outer half of the slope, row 1 the inner half (as sectionGeometry).
  const a = Math.min((s.row === 0 ? 0.5 : 0) * halfRun, b.depth / 2);
  const c = Math.min((s.row === 0 ? 1 : 0.5) * halfRun, b.depth / 2);
  const z0 = s.slope > 0 ? a : -c;
  const z1 = s.slope > 0 ? c : -a;
  return { x0, x1, z0, z1, area: Math.max(x1 - x0, 0) * Math.max(z1 - z0, 0) };
}

/** Component masses (kg) for bookkeeping and debris. */
export function panelMass(b: Storied, p: WallPanel): number {
  return AREAL_MASS.wallPanel * p.len * panelHeight(b, p);
}

/** An interior wall in house-local coordinates: center, length (m), and whether it runs along X. */
export interface InteriorWall {
  x: number;
  z: number;
  len: number;
  alongX: boolean;
}

/** Core room (closet or bath, Spec 03): a 2.2 × 2.0 m box, center in house-local coordinates. */
export const CORE_ROOM = { x: (b: { width: number }) => b.width / 6, z: (b: { depth: number }) => -b.depth / 8, sx: 2.2, sz: 2.0 };

/**
 * The walls of interior component `part` (Spec 04 v2.4; as drawn, Spec 06): partition 0 runs
 * along X at z = depth/6 (0.8 × width), partition 1 along Z at x = −width/6 (0.8 × depth); the
 * core room is its box's four walls.
 */
export function interiorWalls(b: Pick<HouseSpec, "width" | "depth">, part: "partition" | "coreRoom", index: number): InteriorWall[] {
  if (part === "partition")
    return index === 0 ? [{ x: 0, z: b.depth / 6, len: b.width * 0.8, alongX: true }] : [{ x: -b.width / 6, z: 0, len: b.depth * 0.8, alongX: false }];
  const cx = CORE_ROOM.x(b);
  const cz = CORE_ROOM.z(b);
  return [
    { x: cx, z: cz - CORE_ROOM.sz / 2, len: CORE_ROOM.sx, alongX: true },
    { x: cx, z: cz + CORE_ROOM.sz / 2, len: CORE_ROOM.sx, alongX: true },
    { x: cx - CORE_ROOM.sx / 2, z: cz, len: CORE_ROOM.sz, alongX: false },
    { x: cx + CORE_ROOM.sx / 2, z: cz, len: CORE_ROOM.sz, alongX: false },
  ];
}

/** The ground wall panel with the front (face 3) or back (face 1) door (Spec 09: next to the garage's
 *  column, away from the garage door itself). */
export function doorPanel(b: Building, face: 1 | 3): number {
  const nx = Math.max(2, Math.round(b.width / LAYOUT.panelTarget));
  const doorX = -b.width / 2 + 1.5 * (b.width / nx);
  let best = -1;
  let bestD = Infinity;
  b.panels.forEach((p, i) => {
    if (p.face !== face || p.isGarage || (b.floor && !p.ground)) return;
    const d = Math.abs(panelCenter(b, p, 0).x - doorX);
    if (d < bestD) [best, bestD] = [i, d];
  });
  return best;
}

/** Plan x of the front door of the town house that `createHouse` makes of this specification with this stream, without making it (the window
 *  draws of `layoutPanels`, up to the one in the door's panel). */
export function frontDoorX(spec: HouseSpec, rng: () => number): number {
  const [nx, ne] = [columns(spec.width), endPanels(spec.depth)];
  const len = spec.width / nx;
  const before = (spec.stories === 2 ? 2 * (nx + ne) : 0) + 2 * ne + nx + (spec.hasGarage ? 0 : 1);
  for (let k = 0; k < before; k++) rng();
  return -spec.width / 2 + 1.5 * len + (rng() < LAYOUT.windowShare ? besideWindow(len) : 0);
}

/** How far from its panel's middle a door stands that has a window beside it. */
const besideWindow = (len: number): number => Math.min(Math.max(len / 4, LAYOUT.paneSize / 2 + DOOR.exterior.width / 2 + 0.1), len / 2 - DOOR.exterior.width / 2);

/** Plan x of a town house's front or back door, clear of the window in its panel (which stands in the panel's
 *  middle here, where the detailed house moves it aside). */
export function townDoorX(b: Building, face: 1 | 3): number {
  const p = b.panels[doorPanel(b, face)]!;
  return panelCenter(b, p, 0).x + (p.hasWindow ? besideWindow(p.len) : 0) * faceTangent(face).x;
}
