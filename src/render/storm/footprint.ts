/**
 * Where the storm's grids hold anything (Spec 11 v1.5, STORM-17, BL-033): per layer of a grid, a
 * rectangle of cells (inclusive texel bounds) that covers every cell a parcel splat writes, so the
 * bakes can rebuild only that. Pure: no WebGL, so it is tested against the splat's own formula.
 *
 * A rectangle is 4 ints per layer, [x0, y0, x1, y1] in texels; empty when x1 < x0.
 * (One rectangle per layer, not a mask of tiles: 6 km tiles covered as many cells, since the cloud
 * fills most of its bounding box in each layer, and drawing them cost more. Measured 2026-12-11.)
 */

/** A grid's horizontal layout: storm-frame east/north origin and size (km), texels. */
export interface GridLayout {
  e0: number;
  n0: number;
  we: number;
  wn: number;
  nx: number;
  ny: number;
}

/** An empty set of rectangles for nl layers. */
export function emptyRects(nl: number): Int32Array {
  const r = new Int32Array(4 * nl);
  clearRects(r);
  return r;
}

export function clearRects(r: Int32Array): void {
  for (let l = 0; l < r.length; l += 4) {
    r[l] = 1 << 30;
    r[l + 1] = 1 << 30;
    r[l + 2] = -1;
    r[l + 3] = -1;
  }
}

export const isEmpty = (r: Int32Array, l: number): boolean => r[4 * l + 2]! < r[4 * l]! || r[4 * l + 3]! < r[4 * l + 1]!;

/** Add the cells overlapping the storm-frame box [e0, e1] × [n0, n1] (km) to layer l, clamped to
 *  the grid; one cell beyond on every side (a cell's texel centre may be inside the box while the
 *  shader's footprint reaches its neighbour). */
export function addBox(r: Int32Array, l: number, g: GridLayout, e0: number, n0: number, e1: number, n1: number): void {
  const cx = g.nx / g.we;
  const cy = g.ny / g.wn;
  const x0 = Math.max(0, Math.floor((e0 - g.e0) * cx) - 1);
  const x1 = Math.min(g.nx - 1, Math.ceil((e1 - g.e0) * cx) + 1);
  const y0 = Math.max(0, Math.floor((n0 - g.n0) * cy) - 1);
  const y1 = Math.min(g.ny - 1, Math.ceil((n1 - g.n0) * cy) + 1);
  if (x1 < x0 || y1 < y0) return;
  const k = 4 * l;
  if (x0 < r[k]!) r[k] = x0;
  if (y0 < r[k + 1]!) r[k + 1] = y0;
  if (x1 > r[k + 2]!) r[k + 2] = x1;
  if (y1 > r[k + 3]!) r[k + 3] = y1;
}

/** The layers whose height lies in [h0, h1] (heights increasing with the layer). */
export function layersIn(h0: number, h1: number, nl: number, layerH: (l: number) => number): [number, number] {
  // the first layer at or above h0, and the first above h1 (binary searches: called per parcel)
  let a = 0, hi = nl;
  while (a < hi) {
    const m = (a + hi) >> 1;
    if (layerH(m) < h0) a = m + 1;
    else hi = m;
  }
  let b = a;
  hi = nl;
  while (b < hi) {
    const m = (b + hi) >> 1;
    if (layerH(m) <= h1) b = m + 1;
    else hi = m;
  }
  return [a, b - 1];
}

/**
 * The parcels' splats (simpleClouds.ts: aPos = x, h, -y, r; aShape = squash, yaw, stretch), as
 * the splat's vertex shader places them: a parcel reaches layers within r·squash of its centre,
 * and in each a disc of radius max(rc, texel) stretched along its yaw. `texel` is the splat's
 * uTexel (km).
 */
export function addParcels(
  r: Int32Array,
  g: GridLayout,
  nl: number,
  layerH: (l: number) => number,
  texel: number,
  pos: Float32Array,
  shape: Float32Array,
  n: number,
): void {
  const cx = g.nx / g.we;
  const cy = g.ny / g.wn;
  for (let i = 0; i < n; i++) {
    const rad = pos[4 * i + 3]!;
    if (rad < 0.02) continue;
    const h = pos[4 * i + 1]!;
    const rv = Math.max(rad * shape[3 * i]!, 1e-3);
    // (|dh| < 1 strictly in the shader: the bounds here include the ends)
    const [la, lb] = layersIn(h - rv, h + rv, nl, layerH);
    if (lb < la) continue;
    const rd = Math.max(rad, texel); // ≥ the widest disc in any of its layers
    const a = rd * Math.max(shape[3 * i + 2]!, 1);
    const yaw = shape[3 * i + 1]!;
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    const ex = c * a + s * rd;
    const ey = s * a + c * rd;
    const e = pos[4 * i]!;
    const nn = -pos[4 * i + 2]!;
    // the same cells in every layer it reaches (as addBox: a cell more each way, clamped)
    const x0 = Math.max(0, Math.floor((e - ex - g.e0) * cx) - 1);
    const x1 = Math.min(g.nx - 1, Math.ceil((e + ex - g.e0) * cx) + 1);
    const y0 = Math.max(0, Math.floor((nn - ey - g.n0) * cy) - 1);
    const y1 = Math.min(g.ny - 1, Math.ceil((nn + ey - g.n0) * cy) + 1);
    if (x1 < x0 || y1 < y0) continue;
    for (let l = la, k = 4 * la; l <= lb; l++, k += 4) {
      if (x0 < r[k]!) r[k] = x0;
      if (y0 < r[k + 1]!) r[k + 1] = y0;
      if (x1 > r[k + 2]!) r[k + 2] = x1;
      if (y1 > r[k + 3]!) r[k + 3] = y1;
    }
  }
}

/** Union of two sets of rectangles (same grid and layers) into out. */
export function unionRects(a: Int32Array, b: Int32Array, out: Int32Array): void {
  for (let k = 0; k < out.length; k += 4) {
    const ea = a[k + 2]! < a[k]! || a[k + 3]! < a[k + 1]!;
    const eb = b[k + 2]! < b[k]! || b[k + 3]! < b[k + 1]!;
    if (ea && eb) {
      out[k] = 1 << 30;
      out[k + 1] = 1 << 30;
      out[k + 2] = -1;
      out[k + 3] = -1;
    } else if (ea || eb) {
      const src = ea ? b : a;
      out[k] = src[k]!;
      out[k + 1] = src[k + 1]!;
      out[k + 2] = src[k + 2]!;
      out[k + 3] = src[k + 3]!;
    } else {
      out[k] = Math.min(a[k]!, b[k]!);
      out[k + 1] = Math.min(a[k + 1]!, b[k + 1]!);
      out[k + 2] = Math.max(a[k + 2]!, b[k + 2]!);
      out[k + 3] = Math.max(a[k + 3]!, b[k + 3]!);
    }
  }
}

/**
 * Widen rectangles for reads near them: layer l of `out` (grid `go`, nlo layers) covers every
 * cell of `src` (grid `gs`) in a layer within [h − down, h + up] km of l's height, grown by `dx` km
 * on every side. (The light grids read the density's neighbourhood.)
 */
export function dilate(
  src: Int32Array,
  gs: GridLayout,
  nls: number,
  hs: (l: number) => number,
  out: Int32Array,
  go: GridLayout,
  nlo: number,
  ho: (l: number) => number,
  dx: number,
  up: number,
  down: number,
): void {
  clearRects(out);
  const sx = gs.we / gs.nx;
  const sy = gs.wn / gs.ny;
  for (let l = 0; l < nlo; l++) {
    const h = ho(l);
    const [a, b] = layersIn(h - down, h + up, nls, hs);
    for (let m = a; m <= b; m++) {
      if (isEmpty(src, m)) continue;
      const k = 4 * m;
      // the source cells' full extent (km)
      const e0 = gs.e0 + src[k]! * sx, e1 = gs.e0 + (src[k + 2]! + 1) * sx;
      const n0 = gs.n0 + src[k + 1]! * sy, n1 = gs.n0 + (src[k + 3]! + 1) * sy;
      addBox(out, l, go, e0 - dx, n0 - dx, e1 + dx, n1 + dx);
    }
  }
}

/** Layer l whole. */
export function fillLayer(r: Int32Array, l: number, g: GridLayout): void {
  r[4 * l] = 0;
  r[4 * l + 1] = 0;
  r[4 * l + 2] = g.nx - 1;
  r[4 * l + 3] = g.ny - 1;
}

/** Share of the grid's cells inside the rectangles (for the profile). */
export function coverage(r: Int32Array, g: GridLayout, nl: number): number {
  let c = 0;
  for (let l = 0; l < nl; l++) if (!isEmpty(r, l)) c += (r[4 * l + 2]! - r[4 * l]! + 1) * (r[4 * l + 3]! - r[4 * l + 1]! + 1);
  return c / (g.nx * g.ny * nl);
}
