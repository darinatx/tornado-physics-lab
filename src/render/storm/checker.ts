/**
 * The volume march's checkerboard (Spec 11 v1.6, STORM-18): which pixels of the cloud layer are
 * traced each frame. The march draws into a half-width target; its pixel (hx, hy) traces the
 * layer's pixel (2·hx + ((hy + parity) mod 2), hy). The resolve pass rebuilds the whole layer and
 * treats a pixel as traced when (x + y + parity) is even. The GLSL in shaders.ts uses these same
 * formulas (`CHECK_GLSL`); the unit tests check them here.
 */

/** Width of the march's half-width target for a layer `w` pixels wide. */
export function halfWidth(w: number): number {
  return Math.ceil(w / 2);
}

/** The layer pixel's x traced by the march's pixel (hx, hy) on a frame of this parity. */
export function tracedX(hx: number, hy: number, parity: number): number {
  return 2 * hx + ((hy + parity) & 1);
}

/** Whether the layer's pixel (x, y) is traced on a frame of this parity. */
export function isTraced(x: number, y: number, parity: number): boolean {
  return ((x + y + parity) & 1) === 0;
}

/** The same rules in GLSL (ints), shared by the march and the resolve. */
export const CHECK_GLSL = /* glsl */ `
  int ckTracedX(int hx, int hy, int par) { return 2 * hx + ((hy + par) & 1); }
  bool ckIsTraced(ivec2 p, int par) { return ((p.x + p.y + par) & 1) == 0; }
`;
