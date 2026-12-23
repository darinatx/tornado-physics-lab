import type RAPIER from "./rapier";
import type { Vec3 } from "../core/math/vec";

/**
 * Take out a body point's velocity into a surface (its normal `n`, toward the body), by an impulse at that point: an inelastic
 * contact there. `along`: the surface's own velocity (m/s). A point already leaving the surface keeps its velocity.
 */
export function stopPoint(body: RAPIER.RigidBody, mass: number, n: Vec3, at: Vec3, along: { x: number; z: number } | null = null): void {
  const com = body.worldCom();
  const v = body.linvel();
  const w = body.angvel();
  const rx = at.x - com.x;
  const ry = at.y - com.y;
  const rz = at.z - com.z;
  const vx = v.x + w.y * rz - w.z * ry - (along ? along.x : 0);
  const vy = v.y + w.z * rx - w.x * rz;
  const vz = v.z + w.x * ry - w.y * rx - (along ? along.z : 0);
  const into = -(vx * n.x + vy * n.y + vz * n.z);
  if (into <= 0) return;
  // Its inverse mass there, along the normal: 1/m + (r×n)·I⁻¹(r×n).
  const cx = ry * n.z - rz * n.y;
  const cy = rz * n.x - rx * n.z;
  const cz = rx * n.y - ry * n.x;
  const i = body.effectiveWorldInvInertia();
  const k = 1 / mass + cx * (i.m11 * cx + i.m12 * cy + i.m13 * cz) + cy * (i.m12 * cx + i.m22 * cy + i.m23 * cz) + cz * (i.m13 * cx + i.m23 * cy + i.m33 * cz);
  const j = into / k;
  body.applyImpulseAtPoint({ x: n.x * j, y: n.y * j, z: n.z * j }, at, true);
}
