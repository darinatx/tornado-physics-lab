/**
 * Spec 11 v2.0: sampling the storm's ground-wind grid (surface.ts builds it). Kept apart from the
 * builder so the wind field (Spec 01) can read it without importing the storm model.
 */
import { STORM_SURFACE } from "../../config/storm";
import type { Vec2 } from "../math/vec";
import { STORM_MOTION } from "./structure";

/** The inflow (storm-frame axes, m/s): STORM_SURFACE.inflow m/s, inflowLeftDeg left of the motion. */
export const INFLOW: readonly [number, number] = (() => {
  const a = Math.atan2(STORM_MOTION[1], STORM_MOTION[0]) + (STORM_SURFACE.inflowLeftDeg * Math.PI) / 180;
  return [STORM_SURFACE.inflow * Math.cos(a), STORM_SURFACE.inflow * Math.sin(a)];
})();

/** The grid: storm-relative nodes (km), u and v in storm-frame axes (m/s). */
export interface SurfaceGrid {
  readonly version: number;
  readonly x0: number; // km, node (0, 0)
  readonly y0: number;
  readonly d: number; // km between nodes
  readonly n: number; // nodes per side
  readonly u: Float32Array;
  readonly v: Float32Array;
  /** Each node's kind (Spec 11 v2.1): KIND_INFLOW, KIND_OUTFLOW or KIND_RFD. */
  readonly kind: Uint8Array;
  /** The hot zone (storm frame, km): the nodes at STORM_SURFACE.hot or more; null: none. */
  readonly hot: { readonly x: number; readonly y: number; readonly r: number } | null;
  /** The storm wind's largest speed (m/s) within the build's `nearKm` of the tornado (Spec 16 v1.13). */
  readonly nearMax: number;
}

/** The storm's ground wind's kinds (Spec 11 v2.1). */
export const KIND_INFLOW = 0;
export const KIND_OUTFLOW = 1;
export const KIND_RFD = 2;
export type StormWindKind = typeof KIND_INFLOW | typeof KIND_OUTFLOW | typeof KIND_RFD;
export const KIND_NAMES = ["inflow", "forward-flank outflow", "rear-flank downdraft (RFD)"] as const;

/** The storm's ground wind as `windAt` reads it: the grid and the storm's position now. */
export interface StormSurface {
  readonly grid: SurfaceGrid;
  /** The mesocyclone (world m) and the storm frame's angle (world → storm, about +Y). */
  readonly mesoX: number;
  readonly mesoZ: number;
  readonly cos: number;
  readonly sin: number;
  /** World (m) → grid units, folded (makeStormSurface): fx = ax·x + az·z + ox, fy = bx·x + bz·z + oy. */
  readonly ax: number;
  readonly az: number;
  readonly ox: number;
  readonly bx: number;
  readonly bz: number;
  readonly oy: number;
}

/** The storm's ground wind for `windAt`: the grid placed at the storm's position now. */
export function makeStormSurface(grid: SurfaceGrid, mesoX: number, mesoZ: number, cos: number, sin: number): StormSurface {
  // world → storm frame (km): e = (c·dx + s·dz)/1000, n = (s·dx − c·dz)/1000 (worldToStormKm);
  // grid units: (e − x0)/d, (n − y0)/d
  const k = 1 / (1000 * grid.d);
  return {
    grid,
    mesoX,
    mesoZ,
    cos,
    sin,
    ax: cos * k,
    az: sin * k,
    ox: -(cos * mesoX + sin * mesoZ) * k - grid.x0 / grid.d,
    bx: sin * k,
    bz: -cos * k,
    oy: -(sin * mesoX - cos * mesoZ) * k - grid.y0 / grid.d,
  };
}

/** `sampleSurfaceInto`'s result (m/s, world axes): read it at once, the next call overwrites it. */
export const SURF = { x: 0, z: 0 };

/** The storm's ground wind at world (x, z) into SURF (m/s, world axes): the grid, bilinear; off it,
 *  the inflow. No allocation: `windAt` calls it for most queries. */
export function sampleSurfaceInto(S: StormSurface, wx: number, wz: number): void {
  const g = S.grid;
  const fx = S.ax * wx + S.az * wz + S.ox;
  const fy = S.bx * wx + S.bz * wz + S.oy;
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const n = g.n;
  let u: number;
  let v: number;
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) {
    u = INFLOW[0];
    v = INFLOW[1];
  } else {
    const tx = fx - i;
    const ty = fy - j;
    const k = j * n + i;
    const U = g.u;
    const V = g.v;
    const u0 = U[k]! + tx * (U[k + 1]! - U[k]!);
    const u1 = U[k + n]! + tx * (U[k + n + 1]! - U[k + n]!);
    const v0 = V[k]! + tx * (V[k + 1]! - V[k]!);
    const v1 = V[k + n]! + tx * (V[k + n + 1]! - V[k + n]!);
    u = u0 + ty * (u1 - u0);
    v = v0 + ty * (v1 - v0);
  }
  // storm-frame vector → world: x = c·u + s·v, z = s·u − c·v
  SURF.x = S.cos * u + S.sin * v;
  SURF.z = S.sin * u - S.cos * v;
}

/** The storm's ground wind at world (x, z) (m/s, world axes), as a new vector. */
export function sampleSurface(S: StormSurface, wx: number, wz: number): Vec2 {
  sampleSurfaceInto(S, wx, wz);
  return { x: SURF.x, z: SURF.z };
}


/** The world position (m) of a storm-frame point (km). */
function stormToWorld(S: StormSurface, e: number, n: number): { x: number; z: number } {
  return { x: S.mesoX + (S.cos * e + S.sin * n) * 1000, z: S.mesoZ + (S.sin * e - S.cos * n) * 1000 };
}

/** The hot zone in world metres ({x, z, r}), or null: one transform per step, then a distance
 *  test per house or tree (Spec 11 v2.1). */
export function hotZoneWorld(S: StormSurface | undefined): { x: number; z: number; r: number } | null {
  const h = S?.grid.hot;
  if (!S || !h) return null;
  const c = stormToWorld(S, h.x, h.y);
  return { x: c.x, z: c.z, r: h.r * 1000 };
}

/** The storm wind's kind at world (x, z): its nearest node's; off the grid, the inflow. */
export function surfaceKindAt(S: StormSurface, wx: number, wz: number): StormWindKind {
  const dx = wx - S.mesoX;
  const dz = wz - S.mesoZ;
  const e = (S.cos * dx + S.sin * dz) / 1000;
  const nn = (S.sin * dx - S.cos * dz) / 1000;
  const g = S.grid;
  const i = Math.round((e - g.x0) / g.d);
  const j = Math.round((nn - g.y0) / g.d);
  if (i < 0 || j < 0 || i >= g.n || j >= g.n) return KIND_INFLOW;
  return g.kind[j * g.n + i] as StormWindKind;
}
