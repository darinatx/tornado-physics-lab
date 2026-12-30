/** What part of a town its map shows (Spec 24, Slice F: the map). Pure: m east and south in the town, px on the page. */

export interface MapView {
  /** The place in the middle of the picture. */
  x: number;
  z: number;
  /** Scale, px a m. */
  s: number;
}
export interface Size {
  w: number;
  h: number;
}
export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const toPage = (v: MapView, o: Size, p: { x: number; z: number }): { x: number; y: number } => ({ x: (p.x - v.x) * v.s + o.w / 2, y: (p.z - v.z) * v.s + o.h / 2 });
export const toTown = (v: MapView, o: Size, x: number, y: number): { x: number; z: number } => ({ x: v.x + (x - o.w / 2) / v.s, z: v.z + (y - o.h / 2) / v.s });
export const slid = (v: MapView, dx: number, dy: number): MapView => ({ ...v, x: v.x - dx / v.s, z: v.z - dy / v.s });

/** Closer (k > 1) or farther, with the place under (x, y) staying there. */
export function zoomed(v: MapView, o: Size, x: number, y: number, k: number, least: number, most: number): MapView {
  const s = Math.min(most, Math.max(least, v.s * k));
  const p = toTown(v, o, x, y);
  return { x: p.x - (x - o.w / 2) / s, z: p.z - (y - o.h / 2) / s, s };
}
/** All of a box, with a share of the picture left free round it. */
export function fitted(b: Box, o: Size, free = 0.08, most = Infinity): MapView {
  const s = Math.min(most, (o.w * (1 - 2 * free)) / Math.max(1, b.x1 - b.x0), (o.h * (1 - 2 * free)) / Math.max(1, b.z1 - b.z0));
  return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, s };
}
/** The middle stays in the box. */
export const kept = (v: MapView, b: Box): MapView => ({ ...v, x: Math.min(b.x1, Math.max(b.x0, v.x)), z: Math.min(b.z1, Math.max(b.z0, v.z)) });
