/** Where a tornado starts that lies as the town itself has it (Spec 24, TOWN-12): in the fields before it. For the sim and the map alike. */
import { PATH_START } from "../../config/towns";

/** A town's built-up pieces of land: c m a side, n to a side of the plan, from its first corner (x0, z0). */
export interface BuiltUp {
  n: number;
  c: number;
  x0: number;
  z0: number;
  cells: Iterable<number>;
}

/**
 * The start of a path of twice `half` (m) that goes this way (a unit vector) through the middle `m`: its own middle there, or, if the town reaches farther
 * than that, from just outside its last built-up land.
 */
export function startBefore(p: BuiltUp, m: { x: number; z: number }, d: { x: number; z: number }, half: number): { x: number; z: number } {
  const r = 0.71 * p.c;
  let far = 0;
  for (const k of p.cells) {
    const [x, z] = [p.x0 + ((k % p.n) + 0.5) * p.c - m.x, p.z0 + (Math.floor(k / p.n) + 0.5) * p.c - m.z];
    if (Math.abs(x * d.z - z * d.x) < r + PATH_START.beside) far = Math.max(far, r - x * d.x - z * d.z);
  }
  const back = Math.max(half, far + PATH_START.outside);
  return { x: m.x - back * d.x, z: m.z - back * d.z };
}
