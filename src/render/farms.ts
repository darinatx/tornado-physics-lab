/** Barns, machine sheds and steel bins (Spec 24, Slice D): plain shapes, the same whatever the storm does, until they can be damaged (Slice E). */
import * as THREE from "three";
import { FARMS } from "../config/farms";
import type { Shed } from "../sim/towns/sites";

/** One instance of a unit shape: which, its middle at its foot (a slab's: its middle), turn, size and color. */
export interface FarmPart {
  shape: FarmShape;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
  color: number;
}
export type FarmShape = "farm-box" | "farm-gable" | "farm-bin" | "farm-cone";

/** A gable's prism: its ridge along X at y = 1, its foot 1 × 1 at y = 0. */
function gable(): THREE.BufferGeometry {
  const h = 0.5;
  const g = new THREE.BufferGeometry();
  const tri = [[-h, 0, h], [h, 0, h], [h, 1, 0], [-h, 0, h], [h, 1, 0], [-h, 1, 0], [h, 0, -h], [-h, 0, -h], [-h, 1, 0], [h, 0, -h], [-h, 1, 0], [h, 1, 0], [h, 0, h], [h, 0, -h], [h, 1, 0], [-h, 0, -h], [-h, 0, h], [-h, 1, 0]];
  g.setAttribute("position", new THREE.Float32BufferAttribute(tri.flat(), 3));
  g.computeVertexNormals();
  return g;
}
/** The shapes by name, for the town's view. */
export const farmShapes = (): Map<FarmShape, THREE.BufferGeometry> =>
  new Map<FarmShape, THREE.BufferGeometry>([
    ["farm-box", new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)],
    ["farm-gable", gable()],
    ["farm-bin", new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 1, true).translate(0, 0.5, 0)],
    ["farm-cone", new THREE.ConeGeometry(0.5, 1, 20, 1, true).translate(0, 0.5, 0)],
  ]);

const UP = new THREE.Vector3(0, 1, 0);
const ALONG = new THREE.Vector3(1, 0, 0);
/** A roof's thickness and how far it hangs over (m; look). */
const ROOF = 0.12;
const OVER = 0.35;

export function farmParts(b: Shed): FarmPart[] {
  const turn = new THREE.Quaternion().setFromAxisAngle(UP, b.yaw);
  const out: FarmPart[] = [];
  /** `tilt`: about the shed's own X, for a roof's slope. */
  const put = (shape: FarmShape, x: number, y: number, z: number, s: readonly [number, number, number], color: number, tilt = 0) =>
    out.push({ shape, p: new THREE.Vector3(x, 0, z).applyAxisAngle(UP, b.yaw).add(new THREE.Vector3(b.x, y, b.z)), q: turn.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ALONG, tilt)), s: new THREE.Vector3(...s), color });
  if (b.kind === "bin") {
    put("farm-bin", 0, 0, 0, [b.width, b.wall, b.width], b.color);
    put("farm-cone", 0, b.wall, 0, [b.width + 0.2, b.rise, b.width + 0.2], b.roof);
    put("farm-bin", 0, b.wall + 0.82 * b.rise, 0, [0.9, 0.3 * b.rise, 0.9], b.roof);
    return out;
  }
  put("farm-box", 0, 0, 0, [b.width, b.wall, b.depth], b.color);
  put("farm-gable", 0, b.wall, 0, [b.width, b.rise, b.depth], b.color);
  const a = Math.atan2(b.rise, b.depth / 2);
  const slope = Math.hypot(b.rise, b.depth / 2) + OVER;
  for (const side of [1, -1]) {
    // (Its foot hangs over the wall; its middle lies half its length down from the ridge.)
    const mid = slope / 2;
    put("farm-box", 0, b.wall + b.rise - mid * Math.sin(a), side * mid * Math.cos(a), [b.width + 2 * OVER, ROOF, slope], b.roof, side * a);
  }
  if (b.door) {
    const { face, width, height } = b.door;
    const trim = b.kind === "barn" ? FARMS.colors.trim : b.roof;
    /** A leaf on the wall, `t` m proud of it. */
    const leaf = (w: number, h: number, t: number, color: number) =>
      face === 3 ? put("farm-box", 0, 0, -b.depth / 2, [w, h, 2 * t], color) : put("farm-box", b.width / 2, 0, 0, [2 * t, h, w], color);
    leaf(width + 0.35, height + 0.18, 0.05, trim);
    leaf(width, height, 0.09, b.kind === "barn" ? b.color : FARMS.colors.trim);
  }
  return out;
}
