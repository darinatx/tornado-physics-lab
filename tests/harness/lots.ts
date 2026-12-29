/** Checks of a site and its lot (Spec 24, TOWN-44, TOWN-45, TOWN-53), at any angle: what is wrong with it, in words. */
import { LOTS } from "../../src/config/towns";
import { PARKING } from "../../src/config/terrain";
import { VEHICLES } from "../../src/config/vehicles";
import { bayCenter, blockToWorld, layoutBlock } from "../../src/core/blocks/layout";
import type { BlockSpec } from "../../src/core/blocks/types";
import type { Pad } from "../../src/core/terrain/roads";
import { createRng } from "../../src/sim/rng";
import type { Site } from "../../src/sim/towns/sites";
import { fromSite } from "../../src/sim/towns/sites";
import { stallsOf } from "../../src/sim/vehicles";
import type { VehicleSpec } from "../../src/sim/vehicles";

/** A rectangle at any angle: its middle, one of its directions, half its size along and across that. */
export interface Box {
  x: number;
  z: number;
  dx: number;
  dz: number;
  a: number;
  b: number;
}
export const boxOfPad = (p: Pad): Box => ({ x: p.x + (p.dx * p.length) / 2, z: p.z + (p.dz * p.length) / 2, dx: p.dx, dz: p.dz, a: p.length / 2, b: p.half });
export const boxOfBlock = (b: Pick<BlockSpec, "x" | "z" | "yaw" | "width" | "depth">): Box => ({ x: b.x, z: b.z, dx: Math.cos(b.yaw), dz: -Math.sin(b.yaw), a: b.width / 2, b: b.depth / 2 });
export const boxOfCar = (v: VehicleSpec): Box => ({ x: v.x, z: v.z, dx: Math.cos(v.yaw), dz: -Math.sin(v.yaw), a: VEHICLES[v.kind].length / 2, b: VEHICLES[v.kind].width / 2 });
const inBox = (o: Box, x: number, z: number, more = 0): boolean => {
  const [u, w] = [x - o.x, z - o.z];
  return Math.abs(u * o.dx + w * o.dz) <= o.a + more && Math.abs(u * o.dz - w * o.dx) <= o.b + more;
};
/** Whether two rectangles overlap by more than `slack` m, by the four lines that could part them. */
export function overlap(p: Box, q: Box, slack = 0): boolean {
  const [u, w] = [q.x - p.x, q.z - p.z];
  for (const [nx, nz] of [[p.dx, p.dz], [p.dz, -p.dx], [q.dx, q.dz], [q.dz, -q.dx]] as const) {
    const reach = (o: Box) => o.a * Math.abs(o.dx * nx + o.dz * nz) + o.b * Math.abs(o.dz * nx - o.dx * nz);
    if (Math.abs(u * nx + w * nz) >= reach(p) + reach(q) - slack) return false;
  }
  return true;
}
const corners = (o: Box, shrink = 0): { x: number; z: number }[] =>
  ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([i, j]) => ({ x: o.x + i * (o.a - shrink) * o.dx + j * (o.b - shrink) * o.dz, z: o.z + i * (o.a - shrink) * o.dz - j * (o.b - shrink) * o.dx }));

/** Each stall of a site as a rectangle, and the middle of its open end's way out. */
export function placesIn(s: Site): (Box & { trailers: boolean; out: { x: number; z: number } })[] {
  return s.pads.flatMap((p) => {
    const long = Math.abs(p.spine ?? 1) < 1e-6 ? p.half : 2 * p.half;
    return stallsOf(p).map((q) => ({ x: q.x, z: q.z, dx: q.dx, dz: q.dz, a: long / 2, b: p.stall! / 2, trailers: !!p.trailers, out: { x: q.x - q.dx * (long / 2 + 2.5), z: q.z - q.dz * (long / 2 + 2.5) } }));
  });
}

/** What is wrong with a site by itself. */
export function siteFaults(s: Site): string[] {
  const out: string[] = [];
  const [plain, isles] = [s.pads.filter((p) => p.kind === "asphalt" || p.kind === "concrete").map(boxOfPad), s.pads.filter((p) => p.kind === "island").map(boxOfPad)];
  const walls = s.blocks.map(boxOfBlock);
  const places = placesIn(s);
  const paved = (x: number, z: number) => plain.some((p) => inBox(p, x, z, 0.01));
  for (const [k, p] of plain.entries()) if (plain.some((q, m) => m > k && overlap(p, q, 0.02))) out.push("two strips of pavement on each other");
  for (const [k, w] of walls.entries()) {
    if (walls.some((q, m) => m > k && overlap(w, q))) out.push("two buildings on each other");
    if (corners(w).some((c) => fromSite(s, c.x, c.z) > 1e-6)) out.push("a building off its land");
    if (plain.some((q) => overlap(w, q, 0.02))) out.push("a building on the pavement");
  }
  for (const p of plain) if (corners(p).some((c) => fromSite(s, c.x, c.z) > 1e-6)) out.push("pavement off the site's land");
  for (const [k, q] of places.entries()) {
    if (!corners(q, 0.02).every((c) => paved(c.x, c.z)) || !paved(q.x, q.z)) out.push("a stall off the pavement");
    if (isles.some((i) => overlap(q, i, 0.02))) out.push("a stall on an island");
    for (let m = k + 1; m < places.length; m++) if (Math.hypot(places[m]!.x - q.x, places[m]!.z - q.z) < 20 && overlap(q, places[m]!, 0.02)) out.push("two stalls on each other");
  }
  // Where a car (its middle a meter and a bit from anything) or a truck gets to from the ways in, a step of 0.75 m at a time.
  const [step, c, i] = [0.75, Math.cos(s.yaw), Math.sin(s.yaw)];
  const [nx, nz] = [Math.ceil(s.w / step) + 1, Math.ceil(s.d / step) + 1];
  const at = (a: number, b: number) => ({ x: s.x + (a * step - s.w / 2) * c + b * step * i, z: s.z - (a * step - s.w / 2) * i + b * step * c });
  const free = new Uint8Array(nx * nz);
  for (let b = 0; b < nz; b++)
    for (let a = 0; a < nx; a++) {
      const { x, z } = at(a, b);
      if ([[0, 0], [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]].every(([u, v]) => paved(x + u!, z + v!)) && !isles.some((q) => inBox(q, x, z, 1.1)) && !places.some((q) => inBox(q, x, z, 0.3))) free[a + b * nx] = 1;
    }
  const cell = (x: number, z: number) => {
    const [u, w] = [x - s.x, z - s.z];
    const [a, b] = [Math.round((u * c - w * i + s.w / 2) / step), Math.round((u * i + w * c) / step)];
    return a < 0 || b < 0 || a >= nx || b >= nz ? -1 : a + b * nx;
  };
  const reached = new Uint8Array(nx * nz);
  if (!s.ways.length) out.push("no way in");
  const walk = s.ways.flatMap((w) => {
    const k = cell(w.x - w.dx * 2, w.z - w.dz * 2);
    if (k < 0 || !free[k]) {
      out.push("a way in that leads nowhere");
      return [];
    }
    reached[k] = 1;
    return [k];
  });
  while (walk.length) {
    const k = walk.pop()!;
    for (const m of [k % nx ? k - 1 : -1, (k + 1) % nx ? k + 1 : -1, k - nx, k + nx]) if (m >= 0 && m < reached.length && free[m] && !reached[m]) (reached[m] = 1), walk.push(m);
  }
  for (const q of places) {
    const k = cell(q.out.x, q.out.z);
    if (k < 0 || !reached[k]) out.push(q.trailers ? "a trailer's place no truck gets to" : "a stall no car gets to");
  }
  // 40 m clear before every dock.
  for (const b of s.blocks)
    if (b.type === "warehouse")
      for (const w of layoutBlock(b, createRng(b.seed)).bays) {
        if (!w.door) continue;
        const f = bayCenter(b, w, 0);
        const [m, e] = [blockToWorld(b, f.x, 0, f.z - LOTS.court.clear / 2), blockToWorld(b, f.x, 0, f.z - LOTS.court.clear)];
        const yard: Box = { x: m.x, z: m.z, dx: (e.x - m.x) / (LOTS.court.clear / 2), dz: (e.z - m.z) / (LOTS.court.clear / 2), a: LOTS.court.clear / 2 - 0.1, b: 1.8 };
        if (!corners(yard).every((k) => paved(k.x, k.z)) || places.some((q) => overlap(yard, q)) || walls.some((q) => overlap(yard, q))) out.push("no room before a dock");
      }
  const cars = places.filter((q) => !q.trailers).length;
  if (Math.abs(cars / s.needs - 1) > 0.15 && Math.abs(cars - s.needs) > 2) out.push(`${cars} stalls for the ${s.needs} it needs`);
  return out;
}

/** What is wrong with the vehicles on a site. */
export function carFaults(s: Site, cars: readonly VehicleSpec[]): string[] {
  const out: string[] = [];
  const [places, isles, walls] = [placesIn(s), s.pads.filter((p) => p.kind === "island").map(boxOfPad), s.blocks.map(boxOfBlock)];
  const boxes = cars.map(boxOfCar);
  boxes.forEach((b, k) => {
    if (isles.some((i) => overlap(b, i, 0.02))) out.push("a car on an island");
    if (walls.some((w) => overlap(b, w))) out.push("a car in a wall");
    if (boxes.some((q, m) => m > k && overlap(b, q))) out.push("two cars in each other");
    if (cars[k]!.place !== "stall") return;
    // (Its box in a stall, with the few degrees and centimeters it may be off; nose or tail to the line.)
    const own = places.find((q) => inBox(q, b.x, b.z));
    // (A pickup is longer than a stall is deep: it reaches out into the aisle.)
    const room = own && { ...own, x: own.x - 0.4 * own.dx, z: own.z - 0.4 * own.dz, a: own.a + 0.4 };
    if (!own || !corners(b, 0.1).every((c) => inBox(room!, c.x, c.z, 0.1))) out.push(`a ${cars[k]!.kind} not in its place`);
    else if (Math.abs(own.dx * b.dx + own.dz * b.dz) < 0.99) out.push("a car across its place");
  });
  return out;
}
export const countOf = (l: readonly string[]): Record<string, number> => l.reduce<Record<string, number>>((o, f) => ({ ...o, [f]: (o[f] ?? 0) + 1 }), {});
export const STALL_AREA = PARKING.width * PARKING.length;
