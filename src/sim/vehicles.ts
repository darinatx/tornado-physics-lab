/**
 * Where vehicles are parked (Spec 23 §Placement) and what became of them. Seeded on their own stream, from
 * the town's plan, houses and paving, so nothing else in the town changes with them, and a worker with the
 * same seed parks the same ones. The heavy-debris engine moves them (`vehicleBodies.ts`); here they are kept.
 */
import { IMPACT } from "../config/impacts";
import { PARKING, STREETS } from "../config/terrain";
import { BUS_COLOR, CAR_COLORS, TRAILER_COLOR, VEHICLES, VEHICLE_MOTION, VEHICLE_PLACES } from "../config/vehicles";
import type { VehicleKind } from "../config/vehicles";
import { bayCenter, blockToWorld, footprint, layoutBlock } from "../core/blocks/layout";
import type { BlockBuilding, BlockSpec } from "../core/blocks/types";
import type { Building, WallPanel } from "../core/damage/types";
import { dirToWorld } from "../core/impact/envelope";
import type { VehicleBox } from "../core/impact/envelope";
import { LOCAL_NORMALS } from "../core/damage/layout";
import { normal } from "../core/trees/tree";
import { rooms } from "../core/structure/contents";
import { curbDistance, onDrive, STALL_PITCH } from "../core/terrain/paving";
import { pushedIn } from "../core/vehicles/crush";
import type { Paved, Paving } from "../core/terrain/paving";
import type { Pad } from "../core/terrain/roads";
import { LOTS } from "../config/towns";
import type { Site } from "./towns/sites";
import { CITY } from "./city";
import { blockRect, mixedTownPlan } from "./mixedTown";
import type { HandTownId, PavedLot, Rect, TownPlan } from "./mixedTown";
import { createRng } from "./rng";
import { garageDoorWidth, townPaving } from "./streets";
import { ViewChanges } from "./viewChanges";

export type VehiclePlace = "garage" | "driveway" | "curb" | "stall" | "dock" | "lane";

export interface VehicleSpec {
  id: number;
  kind: VehicleKind;
  place: VehiclePlace;
  /** Middle of its box on plan (m), what it stands on (m above ground), and the turn of its nose from +X toward −Z (rad). */
  x: number;
  z: number;
  y: number;
  yaw: number;
  color: number;
  /** What holds it on pavement, over the mean (tires, wet pavement and its weight; Spec 23). */
  grip: number;
  /** The house whose garage it is in (`World.buildings`' id). */
  house?: number;
}

/** Orientation of a vehicle standing at this yaw. */
export const vehicleQ = (yaw: number): [number, number, number, number] => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];

const CARS = Object.entries(VEHICLE_PLACES.mix) as [VehicleKind, number][];
function pick<T>(from: readonly (readonly [T, number])[], u: number): T {
  const total = from.reduce((a, [, w]) => a + w, 0);
  let k = u * total;
  for (const [v, w] of from) if ((k -= w) < 0) return v;
  return from[from.length - 1]![0];
}

interface Stall {
  /** The stall's middle, and the way from its open end to the line it faces. */
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** The stalls of one painted field (`Paving.stalls`' 8 numbers). */
export function stallsIn(f: ArrayLike<number>): Stall[] {
  const [x0, z0, x1, z1, alongX, spine, gap0, gap1] = Array.from(f) as [number, number, number, number, number, number, number, number];
  const { width: w, length: L } = PARKING;
  const out: Stall[] = [];
  const [a0, a1] = alongX ? [z0, z1] : [x0, x1];
  const [s0, s1] = alongX ? [x0, x1] : [z0, z1];
  const n = Math.round((s1 - s0) / w);
  for (let r = Math.ceil((a0 - spine) / STALL_PITCH - 1e-3); spine + r * STALL_PITCH <= a1 + 1e-2; r++)
    for (const side of [-1, 1]) {
      const mid = spine + r * STALL_PITCH + (side * L) / 2;
      if (mid - L / 2 < a0 - 1e-2 || mid + L / 2 > a1 + 1e-2) continue;
      for (let k = 0; k < n; k++) {
        const s = s0 + (k + 0.5) * w;
        const off = Math.abs(s - (s0 + s1) / 2);
        if (off > gap0 && off < gap1) continue;
        out.push(alongX ? { x: s, z: mid, dx: 0, dz: -side } : { x: mid, z: s, dx: -side, dz: 0 });
      }
    }
  return out;
}

/** The turn of a nose pointing along (dx, dz). */
const noseYaw = (dx: number, dz: number): number => Math.atan2(-dz, dx);

/** The car in a house's garage, nose in: the first of these kinds that fits with room to open the door, if any does. */
function garaged(b: Pick<Building, "x" | "z" | "yaw" | "width" | "depth">, kind: VehicleKind): { kind: VehicleKind; x: number; z: number; yaw: number } | null {
  const room = rooms({ width: b.width, depth: b.depth, hasGarage: true }).find((r) => r.name === "garage")!.rects[0]!;
  const fits = [kind, "sedan" as const].find((k) => VEHICLES[k].length < room.z1 - room.z0 - 0.3 && VEHICLES[k].width < room.x1 - room.x0 - 1);
  if (!fits) return null;
  const l = { x: (room.x0 + room.x1) / 2, z: room.z0 + 0.2 + VEHICLES[fits].length / 2 };
  const co = Math.cos(b.yaw);
  const si = Math.sin(b.yaw);
  // Nose in: along the house's +Z.
  return { kind: fits, x: b.x + l.x * co + l.z * si, z: b.z - l.x * si + l.z * co, yaw: noseYaw(si, co) };
}

/** Every vehicle's own hold on pavement, on a stream that places nothing. */
function gripped(seed: number, out: VehicleSpec[]): VehicleSpec[] {
  const own = createRng((seed ^ 0xbb67ae85) >>> 0);
  const [least, most] = VEHICLE_MOTION.gripRange;
  for (const v of out) v.grip = Math.min(most, Math.max(least, 1 + VEHICLE_MOTION.gripCov * normal(own)));
  return out;
}

/** The vehicles of houses along any street (Spec 24), by the mixed town's rules: in the garage, on the driveway, or at the curb in front
 *  (at a home with a garage too, `VEHICLE_PLACES.curbToo`).
 *  `curb`: the point `ds` m along the street from house i and `in_` m inside the curb face, and the way a car there points (rad, from +x toward
 *  +z); null where nobody parks. */
export function roadVehicles(seed: number, houses: readonly (Pick<Building, "id" | "x" | "z" | "yaw" | "width" | "depth"> & { panels: readonly Pick<WallPanel, "isGarage" | "u" | "len">[] })[], paving: Paved, curb: (i: number, ds: number, in_: number) => { x: number; z: number; heading: number } | null): VehicleSpec[] {
  const rng = createRng((seed ^ 0x6a09e667) >>> 0);
  const P = VEHICLE_PLACES;
  const out: VehicleSpec[] = [];
  const jitter = () => (rng() - 0.5) * 2;
  const add = (kind: VehicleKind, place: VehiclePlace, x: number, z: number, yaw: number, y = 0, house?: number) =>
    out.push({ id: out.length, kind, place, x, z, y, yaw, color: pick(CAR_COLORS, rng()), grip: 1, ...(house !== undefined && { house }) });
  houses.forEach((b, i) => {
    const [ug, ud, uc, a, c, back] = [rng(), rng(), rng(), jitter(), jitter(), rng()];
    const [k1, k2] = [pick(CARS, rng()), pick(CARS, rng())];
    const k3 = pick(CARS, rng());
    const g = b.panels.find((p) => p.isGarage);
    if (g) {
      const inside = garaged(b, k1);
      if (inside && ug < P.garage) add(inside.kind, "garage", inside.x, inside.z, inside.yaw, IMPACT.slabTop, b.id);
    }
    if (g && ud < P.driveway) {
      const d = VEHICLES[k2];
      // On the drive's middle line (a wide one's left or right half), its nose a step from the door.
      const [co, si] = [Math.cos(b.yaw), Math.sin(b.yaw)];
      const half = garageDoorWidth(g.len) / 2 + STREETS.driveMargin;
      const u = g.u + Math.max(0, half - d.width / 2 - 0.35) * (c < 0 ? -1 : 1) * Math.min(1, Math.abs(c) * 2);
      const v = -b.depth / 2 - (1.2 + 1.2 * Math.abs(a) + d.length / 2);
      const way = back < P.backedIn ? -1 : 1;
      add(k2, "driveway", b.x + u * co + v * si, b.z - u * si + v * co, noseYaw(way * si, way * co) + P.crooked * a);
    }
    if (uc >= (g ? P.curbToo : P.curb)) return;
    const d = VEHICLES[k3];
    for (const ds of [6 * a, 6, -6, 8, -8]) {
      const p = curb(i, ds, P.fromCurb + d.width / 2);
      if (!p) return;
      // Its length of curb, with room at both ends, clear of corners, of whatever crosses it and of the neighbors' cars.
      let ok = out.every((o) => o.place !== "curb" || Math.hypot(o.x - p.x, o.z - p.z) > (VEHICLES[o.kind].length + d.length) / 2 + P.curbClear);
      for (let k = -4; ok && k <= 4; k++) {
        const s = ds + (k / 8) * (d.length + 2 * P.curbClear);
        const [in_, over] = [curb(i, s, 0.05)!, curb(i, s, -0.05)!];
        const e = curbDistance(paving, in_.x, in_.z);
        ok = e <= 0 && e > -0.3 && !onDrive(paving, over.x, over.z);
      }
      if (!ok) continue;
      add(k3, "curb", p.x, p.z, -p.heading);
      return;
    }
  });
  return gripped(seed, out);
}

/** The places of a strip of stalls at any angle (Spec 24): each middle, and the way to the line it faces. */
export function stallsOf(p: Pad): Stall[] {
  if (p.kind !== "stalls") return [];
  const out: Stall[] = [];
  const n = Math.round(p.length / p.stall!);
  const spine = p.spine!;
  // (Left of the way along: (dz, −dx).)
  const rows = Math.abs(spine) < 1e-6 ? [[p.half / 2, -1], [-p.half / 2, 1]] : [[0, Math.sign(spine)]];
  for (const [mid, to] of rows as [number, number][])
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) * p.stall!;
      out.push({ x: p.x + s * p.dx + mid * p.dz, z: p.z + s * p.dz - mid * p.dx, dx: to * p.dz, dz: -to * p.dx });
    }
  return out;
}

/** The vehicles on a site's lot, by the mixed town's rules (Spec 23): shoppers near the doors, trailers backed up to docks and in their row. */
/** Do trucks back up to this building's doors? (A fire station's are not for them.) */
export const truckDocks = (b: Pick<BlockSpec, "type" | "docks">): boolean => b.type === "warehouse" || (b.type === "bigBox" && !!b.docks);

export function lotVehicles(seed: number, site: Pick<Site, "blocks" | "pads" | "curbside">): VehicleSpec[] {
  const rng = createRng(seed);
  const P = VEHICLE_PLACES;
  const out: VehicleSpec[] = [];
  const jitter = () => (rng() - 0.5) * 2;
  const add = (kind: VehicleKind, place: VehiclePlace, x: number, z: number, yaw: number) =>
    out.push({ id: out.length, kind, place, x, z, y: 0, yaw, color: kind === "bus" ? BUS_COLOR : kind === "trailer" ? TRAILER_COLOR : pick(CAR_COLORS, rng()), grip: 1 });
  for (const b of site.blocks) {
    if (!truckDocks(b)) continue;
    for (const w of layoutBlock(b, createRng(b.seed)).bays) {
      if (!w.door || rng() >= P.trailers) continue;
      const c = bayCenter(b, w, 0);
      const n = LOCAL_NORMALS[w.face]!;
      const reach = VEHICLES.trailer.length / 2 + 0.6;
      const at = blockToWorld(b, c.x + n.x * reach, 0, c.z + n.z * reach);
      const d = dirToWorld(b, { ...n, y: 0 });
      add("trailer", "dock", at.x, at.z, noseYaw(d.x, d.z));
    }
  }
  const fields = site.pads.filter((p) => p.taken).map((p) => ({ p, stalls: stallsOf(p) }));
  const near = (s: Stall) => Math.min(...site.blocks.map((b) => Math.hypot(s.x - b.x, s.z - b.z)));
  const away = fields.filter((f) => f.p.taken![0] !== f.p.taken![1]).flatMap((f) => f.stalls.map(near));
  const [lo, hi] = [Math.min(...away), Math.max(...away)];
  for (const { p, stalls } of fields)
    for (const s of stalls) {
      const [u, back, a, b, c] = [rng(), rng(), jitter(), jitter(), jitter()];
      const kind = p.trailers ? "trailer" : pick(CARS, rng());
      const [first, last] = p.taken!;
      if (u >= (first === last ? first : first + ((last - first) * (near(s) - lo)) / Math.max(hi - lo, 1))) continue;
      const slack = (p.half * (Math.abs(p.spine!) < 1e-6 ? 1 : 2)) / 2 - 0.3 - VEHICLES[kind].length / 2 + 0.1 * a;
      const way = back < P.backedIn ? -1 : 1;
      const side = P.off * b;
      add(kind, "stall", s.x + s.dx * slack - s.dz * side, s.z + s.dz * slack + s.dx * side, noseYaw(way * s.dx, way * s.dz) + P.crooked * c);
    }
  // Beside mobile homes: the nose or the tail toward the lane.
  for (const p of site.pads) {
    if (p.car === undefined) continue;
    const [u, back, a, b, c] = [rng(), rng(), rng(), jitter(), jitter()];
    const kind = pick(CARS, rng());
    if (u >= p.car) continue;
    const d = VEHICLES[kind];
    const at = d.length / 2 + 0.6 + a * Math.min(2, Math.max(0, p.length - d.length - 1.2));
    const [way, side] = [back < 0.5 ? -1 : 1, P.off * b];
    add(kind, "driveway", p.x + at * p.dx + side * p.dz, p.z + at * p.dz - side * p.dx, noseYaw(way * p.dx, way * p.dz) + P.crooked * c);
  }
  // Along the road's curb before old shops: on the right-hand side, their noses the way they go.
  for (const q of site.curbside ?? []) {
    const { place, taken } = LOTS.curbside;
    const n = Math.floor(q.length / place);
    const first = (q.length - n * place) / 2;
    for (let k = 0; k < n; k++) {
      const [u, a] = [rng(), jitter()];
      const kind = pick(CARS, rng());
      if (u >= taken) continue;
      const d = VEHICLES[kind];
      const at = first + (k + 0.5) * place + a * Math.max(0, (place - d.length) / 2 - 0.4);
      const out = P.fromCurb + d.width / 2;
      add(kind, "curb", q.x + at * q.dx + out * q.dz, q.z + at * q.dz - out * q.dx, noseYaw(q.dx, q.dz));
    }
  }
  for (const p of site.pads.filter((q) => q.buses)) {
    const { length } = VEHICLES.bus;
    for (let at = 0.75; at + length < p.length; at += length + 1.5) {
      const a = 0.3 * jitter();
      add("bus", "curb", p.x + (at + length / 2 + a) * p.dx, p.z + (at + length / 2 + a) * p.dz, noseYaw(p.dx, p.dz));
    }
  }
  return gripped(seed, out);
}

export function parkedVehicles(seed: number, plan: TownPlan, houses: readonly Building[], blocks: readonly BlockBuilding[], paving: Paving): VehicleSpec[] {
  const rng = createRng((seed ^ 0x6a09e667) >>> 0);
  const P = VEHICLE_PLACES;
  const out: VehicleSpec[] = [];
  const jitter = () => (rng() - 0.5) * 2;
  const add = (kind: VehicleKind, place: VehiclePlace, x: number, z: number, yaw: number, y = 0, house?: number) => {
    const color = kind === "bus" ? BUS_COLOR : kind === "trailer" ? TRAILER_COLOR : pick(CAR_COLORS, rng());
    out.push({ id: out.length, kind, place, x, z, y, yaw, color, grip: 1, ...(house !== undefined && { house }) });
  };
  const car = () => pick(CARS, rng());

  // Semi-trailers backed up to the warehouses' doors, first: no one parks where they stand.
  const docked: Rect[] = [];
  for (const b of blocks)
    if (b.type === "warehouse")
      for (const w of b.bays) {
        if (!w.door || rng() >= P.trailers) continue;
        const c = bayCenter(b, w, 0);
        const n = LOCAL_NORMALS[w.face]!;
        const reach = VEHICLES.trailer.length / 2 + 0.6;
        const at = blockToWorld(b, c.x + n.x * reach, 0, c.z + n.z * reach);
        const d = dirToWorld(b, { ...n, y: 0 });
        const [hx, hz] = [Math.abs(d.x) > 0.5 ? reach : 2, Math.abs(d.x) > 0.5 ? 2 : reach];
        docked.push({ x0: at.x - hx, x1: at.x + hx, z0: at.z - hz, z1: at.z + hz });
        add("trailer", "dock", at.x, at.z, noseYaw(d.x, d.z));
      }

  // Painted stalls, one field at a time.
  const feet = plan.blocks.map((b) => footprint([b]));
  const near = (x: number, z: number) => Math.min(...feet.map((f) => Math.hypot(Math.max(f.x0 - x, 0, x - f.x1), Math.max(f.z0 - z, 0, z - f.z1))));
  const inside = (r: Rect, x: number, z: number) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  const seen = new Set<string>();
  for (let q = 0; q < paving.stalls.length; q += 8) {
    const f = paving.stalls.subarray(q, q + 8);
    if (f[2]! <= f[0]! || seen.has(f.join())) continue;
    seen.add(f.join());
    const [mx, mz] = [(f[0]! + f[2]!) / 2, (f[1]! + f[3]!) / 2];
    const lot = plan.pavement.find((r) => inside(r, mx, mz)) as PavedLot;
    const zone = plan.zones.find((r) => inside(r, mx, mz))?.id;
    const stalls = stallsIn(f);
    const shops = lot.use === "store" || lot.use === "mall";
    const share = zone === "church" ? P.church : lot.use === "yard" ? P.yards : lot.use === "court" ? (zone === "downtown" ? P.downtown : P.apartments) : P.lots;
    const d = shops ? stalls.map((s) => near(s.x, s.z)) : [];
    const [lo, hi] = [Math.min(...d), Math.max(...d)];
    stalls.forEach((s, i) => {
      // (Every draw is made whether or not the stall is taken: one lot's share doesn't move the rest.)
      const [u, back, a, b, c] = [rng(), rng(), jitter(), jitter(), jitter()];
      const kind = car();
      if (u >= (shops ? P.shops[0] + ((P.shops[1] - P.shops[0]) * (d[i]! - lo)) / Math.max(hi - lo, 1) : share)) return;
      const { length: L } = PARKING;
      if (docked.some((r) => s.x > r.x0 - L / 2 && s.x < r.x1 + L / 2 && s.z > r.z0 - L / 2 && s.z < r.z1 + L / 2)) return;
      // Its front (or, backed in, its rear) 0.3 m from the line it faces.
      const slack = PARKING.length / 2 - 0.3 - VEHICLES[kind].length / 2 + 0.1 * a;
      const way = back < P.backedIn ? -1 : 1;
      const side = P.off * b;
      add(kind, "stall", s.x + s.dx * slack - s.dz * side, s.z + s.dz * slack + s.dx * side, noseYaw(way * s.dx, way * s.dz) + P.crooked * c);
    });
  }

  // Houses: a garage, a driveway, or the curb in front.
  const streetOf = (b: Building) => {
    const north = Math.cos(b.yaw) > 0;
    return { line: paving.z0 + (Math.floor((b.z - paving.z0) / CITY.blockZ) + (north ? 0 : 1)) * CITY.blockZ, side: north ? 1 : -1 };
  };
  /** A car's length of curb at x, clear of corners and whatever crosses it. `along`: 0 for a street along X. */
  const curbFree = (x: number, z: number, alongZ: boolean, len: number): boolean => {
    for (let k = -4; k <= 4; k++) {
      const s = (k / 8) * (len + 2 * P.curbClear);
      const [px, pz] = alongZ ? [x, z + s] : [x + s, z];
      if (curbDistance(paving, px, pz) < -(P.fromCurb + 0.05) - 2.2 || curbDistance(paving, px, pz) > 0) return false;
    }
    return true;
  };
  for (const b of houses) {
    const [ug, ud, uc, a, c, back] = [rng(), rng(), rng(), jitter(), jitter(), rng()];
    const [k1, k2] = [car(), car()];
    const g = b.panels.find((p) => p.isGarage);
    const { line, side } = streetOf(b);
    if (g) {
      const inside = garaged(b, k1);
      if (inside && ug < P.garage) add(inside.kind, "garage", inside.x, inside.z, inside.yaw, IMPACT.slabTop, b.id);
      if (ud < P.driveway) {
        // On the drive's middle line (a wide one's left or right half), its nose a step from the door.
        const u = g.u;
        const half = garageDoorWidth(g.len) / 2 + STREETS.driveMargin;
        const door = { x: b.x + u * Math.cos(b.yaw) - (b.depth / 2) * Math.sin(b.yaw), z: b.z - u * Math.sin(b.yaw) - (b.depth / 2) * Math.cos(b.yaw) };
        const d = VEHICLES[k2];
        const off = Math.max(0, half - d.width / 2 - 0.35) * (c < 0 ? -1 : 1) * Math.min(1, Math.abs(c) * 2);
        const gap = 1.2 + 1.2 * Math.abs(a);
        const way = back < P.backedIn ? -1 : 1;
        add(k2, "driveway", door.x + off, door.z - side * (gap + d.length / 2), noseYaw(0, way * side) + P.crooked * a);
      }
    } else if (uc < P.curb) {
      const d = VEHICLES[k2];
      const z = line + side * (STREETS.half - P.fromCurb - d.width / 2);
      for (const dx of [6 * a, 6, -6, 8, -8]) {
        const x = b.x + dx;
        let ok = curbFree(x, line + side * (STREETS.half - 0.05), false, d.length);
        for (let k = -4; ok && k <= 4; k++) ok = !onDrive(paving, x + (k / 8) * (d.length + 2 * P.curbClear), line + side * (STREETS.half + 0.05));
        if (!ok || Math.abs(dx) > CITY.lotWidth / 2 - d.length / 2) continue;
        add(k2, "curb", x, z, side > 0 ? 0 : Math.PI);
        break;
      }
    }
  }

  // Downtown's curbs: parallel spaces on both sides of every street round its blocks, but for the green's.
  const slot = 6.7; // 22 ft
  const curbside = (r: Rect, face: "north" | "south" | "west" | "east", from: number, len: number, f: (x: number, z: number, yaw: number) => void, width: number) => {
    const at = CITY.street / 2 - STREETS.half + P.fromCurb + width / 2;
    if (face === "north" || face === "south") {
      const s = face === "north" ? r.z0 - at : r.z1 + at;
      const x = r.x0 + from;
      const curb = face === "north" ? r.z0 - CITY.street / 2 + STREETS.half : r.z1 + CITY.street / 2 - STREETS.half;
      const out = face === "north" ? 0.05 : -0.05;
      if (!curbFree(x, curb - out, false, len)) return;
      for (let k = -4; k <= 4; k++) if (onDrive(paving, x + (k / 8) * (len + 2 * P.curbClear), curb + out)) return;
      f(x, s, face === "north" ? 0 : Math.PI);
    } else {
      const s = face === "west" ? r.x0 - at : r.x1 + at;
      const z = r.z0 + from;
      const curb = face === "west" ? r.x0 - CITY.street / 2 + STREETS.half : r.x1 + CITY.street / 2 - STREETS.half;
      if (!curbFree(curb + (face === "west" ? -0.05 : 0.05), z, true, len)) return;
      // West of its block a car stands on the street's east side: heading north; and the other way round.
      f(s, z, face === "west" ? Math.PI / 2 : -Math.PI / 2);
    }
  };
  for (const zone of plan.zones.filter((z) => z.id === "downtown"))
    for (let i = 0; i < paving.nx; i++)
      for (let j = 0; j < paving.nz; j++) {
        const r = blockRect(i, j);
        if (!inside(zone, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2)) continue;
        for (const face of ["north", "south", "west", "east"] as const) {
          const along = face === "north" || face === "south" ? r.x1 - r.x0 : r.z1 - r.z0;
          for (let s = slot / 2 + 4; s < along - 4; s += slot) {
            const u = rng();
            const kind = car();
            if (u < P.downtown) curbside(r, face, s, VEHICLES[kind].length, (x, z, yaw) => add(kind, "curb", x, z, yaw), VEHICLES[kind].width);
          }
        }
      }
  // School buses, one behind the other at the school's front curb.
  for (const id of ["school", "highSchool"] as const)
    for (const r of plan.zones.filter((z) => z.id === id))
      for (let k = 0, s = 16; k < P.buses[id] && s < r.x1 - r.x0 - 10; s += VEHICLES.bus.length + 1.5) curbside(r, "north", s, VEHICLES.bus.length, (x, z, yaw) => (k++, add("bus", "curb", x, z, yaw)), VEHICLES.bus.width);
  // The mobile home park: along its lanes' north side.
  for (const r of plan.pavement)
    if (r.use === "lane")
      for (let x = r.x0 + 12; x < r.x1 - 12; x += 13.5) {
        const [u, a] = [rng(), jitter()];
        const kind = car();
        if (u < P.parkLane) add(kind, "lane", x + a, r.z0 + 0.15 + VEHICLES[kind].width / 2, Math.PI);
      }
  return gripped(seed, out);
}

/** Parked vehicles and the pavement they stand on (null: paved all over). */
export interface ParkedTown {
  readonly specs: readonly VehicleSpec[];
  readonly paving: Paved | null;
}

/** A town's parked vehicles, rebuilt from its seed (an engine's worker): none in the houses-only town. */
export function townVehicles(seed: number, town: HandTownId = "houses", houses: readonly Building[], blocks: readonly BlockBuilding[]): ParkedTown | null {
  if (town !== "mixed") return null;
  const plan = mixedTownPlan(seed);
  const paving = townPaving(plan, houses);
  return { specs: parkedVehicles(seed, plan, houses, blocks, paving), paving };
}

/** What has become of a vehicle. */
export interface VehicleState {
  /** The middle of its box (m) and its orientation. */
  pos: [number, number, number];
  q: [number, number, number, number];
  /** On its way now. */
  moving: boolean;
  /** Farthest it has been from where it was parked, and highest above it (m). */
  moved: number;
  rise: number;
  /** It has been over on its side or roof. */
  tipped: boolean;
  /** When it first moved (s; Infinity: hasn't) and the wind on it then (mph; 0: something hit it). */
  time: number;
  mph: number;
  /** How far in each of its `SIDES` is (m), and where along it the hits were (shares of its length from its
   *  middle, by how deep each went); Spec 23 v1.2. */
  dents: [number, number, number, number, number];
  dentAt: [number, number, number, number, number];
}

/** Floats per vehicle in a drain: position, orientation, moving, moved, rise, tipped, time, wind, dents and where. */
export const VEHICLE_STRIDE = 23;

/** Where a vehicle's middle stands when parked (m above ground). */
export const parkedY = (s: Pick<VehicleSpec, "kind" | "y">): number => s.y + VEHICLES[s.kind].height / 2;

/** How a vehicle came out of it, in one word for the inspector and the report. */
export type VehicleFate = "parked" | "shifted" | "moved" | "tipped" | "lofted";
export function vehicleFate(s: VehicleState): VehicleFate {
  if (s.rise > VEHICLE_MOTION.loftedM) return "lofted";
  if (s.tipped) return "tipped";
  if (s.moved > VEHICLE_MOTION.movedM) return "moved";
  return s.time < Infinity ? "shifted" : "parked";
}

const NEAR_CELL = 20;
const nearKey = (a: number, b: number): number => (a + 32768) * 65536 + (b + 32768);
/** Half the longest vehicle's diagonal (m). */
const LONGEST = Math.max(...Object.values(VEHICLES).map((d) => Math.hypot(d.length, d.width, d.height) / 2));

/** The town's vehicles and what has become of them (`World.vehicles`; the engine and the view's mirror have
 *  their own copies). */
const newVehicleState = (s: VehicleSpec): VehicleState => ({ pos: [s.x, parkedY(s), s.z], q: vehicleQ(s.yaw), moving: false, moved: 0, rise: 0, tipped: false, time: Infinity, mph: 0, dents: [0, 0, 0, 0, 0], dentAt: [0, 0, 0, 0, 0] });

export class VehicleYard implements ParkedTown {
  readonly states: VehicleState[];
  /** Increases whenever any vehicle's state changes. */
  version = 0;
  private readonly touched = new Set<number>();
  private readonly view = new ViewChanges();
  /** Those that have moved at all, and the rest by the cell they are parked in. */
  private readonly away = new Set<number>();
  private home: Map<number, number[]> | null = null;

  constructor(
    readonly specs: readonly VehicleSpec[],
    readonly paving: Paved | null = null,
  ) {
    this.states = specs.map(newVehicleState);
  }

  /** A tile's vehicles join (Spec 24), numbered on from those there are. The yard was made with a list of its own. */
  join(more: readonly VehicleSpec[]): void {
    for (const s of more) {
      const i = this.specs.length;
      (this.specs as VehicleSpec[]).push({ ...s, id: i });
      this.states.push(newVehicleState(s));
      if (this.home) this.place(this.home, i);
    }
  }
  private place(home: Map<number, number[]>, i: number): void {
    const s = this.specs[i]!;
    const k = nearKey(Math.floor(s.x / NEAR_CELL), Math.floor(s.z / NEAR_CELL));
    const l = home.get(k);
    if (l) l.push(i);
    else home.set(k, [i]);
  }

  /** Those that have left their places. */
  get gone(): ReadonlySet<number> {
    return this.away;
  }

  /** A vehicle that began to move at `time`, in a wind of `mph` (0: hit). */
  start(i: number, time: number, mph: number): void {
    const st = this.states[i]!;
    if (st.time < Infinity) return;
    st.time = time;
    st.mph = mph;
    this.touch(i);
  }

  /** Where it is now. */
  move(i: number, pos: readonly [number, number, number], q: readonly [number, number, number, number], moving: boolean): void {
    const st = this.states[i]!;
    const s = this.specs[i]!;
    this.away.add(i);
    st.pos = [pos[0], pos[1], pos[2]];
    st.q = [q[0], q[1], q[2], q[3]];
    st.moving = moving;
    st.moved = Math.max(st.moved, Math.hypot(pos[0] - s.x, pos[2] - s.z));
    st.rise = Math.max(st.rise, pos[1] - parkedY(s));
    if (1 - 2 * (q[0] * q[0] + q[2] * q[2]) < VEHICLE_MOTION.tippedUp) st.tipped = true;
    this.touch(i);
  }

  /** A hit pushed in one of its `SIDES`: the energy it took up (J), over what width (m), where along it. */
  dent(i: number, side: number, energy: number, width: number, at: number): void {
    const st = this.states[i]!;
    const was = st.dents[side]!;
    const now = pushedIn(this.specs[i]!.kind, side, was, energy, width);
    if (!(now > was)) return;
    st.dentAt[side] = (st.dentAt[side]! * was + at * (now - was)) / now;
    st.dents[side] = now;
    this.touch(i);
  }

  /** Vehicles that may reach within `r` m of a point, as boxes (what debris at rest there leans on). */
  readonly near = (x: number, z: number, r: number): VehicleBox[] => {
    if (!this.home) {
      const home = (this.home = new Map<number, number[]>());
      this.specs.forEach((_, i) => this.place(home, i));
    }
    const out: VehicleBox[] = [];
    const R = r + LONGEST;
    const look = (i: number) => {
      const at = this.states[i]!.pos;
      const dx = at[0] - x;
      const dz = at[2] - z;
      // (Most that have moved are far from here.)
      if (dx * dx + dz * dz > R * R) return;
      const { length, width, height } = VEHICLES[this.specs[i]!.kind];
      const half = { x: length / 2, y: height / 2, z: width / 2 };
      if (Math.hypot(dx, dz) < r + Math.hypot(half.x, half.y, half.z)) out.push({ id: i, pos: { x: at[0], y: at[1], z: at[2] }, q: this.states[i]!.q, half });
    };
    for (let a = Math.floor((x - R) / NEAR_CELL); a <= Math.floor((x + R) / NEAR_CELL); a++)
      for (let b = Math.floor((z - R) / NEAR_CELL); b <= Math.floor((z + R) / NEAR_CELL); b++) for (const i of this.home.get(nearKey(a, b)) ?? []) if (!this.away.has(i)) look(i);
    for (const i of this.away) look(i);
    return out;
  };

  private touch(i: number): void {
    this.touched.add(i);
    this.view.add(i);
    this.version++;
  }

  drain(): { idx: Int32Array; data: Float32Array } {
    const idx = Int32Array.from(this.touched);
    const data = new Float32Array(idx.length * VEHICLE_STRIDE);
    idx.forEach((i, k) => {
      const s = this.states[i]!;
      data.set([...s.pos, ...s.q, s.moving ? 1 : 0, s.moved, s.rise, s.tipped ? 1 : 0, s.time, s.mph, ...s.dents, ...s.dentAt], k * VEHICLE_STRIDE);
    });
    this.touched.clear();
    return { idx, data };
  }

  receive(idx: Int32Array, data: Float32Array): void {
    idx.forEach((i, k) => {
      const d = data.subarray(k * VEHICLE_STRIDE, (k + 1) * VEHICLE_STRIDE);
      const s = this.states[i]!;
      s.pos = [d[0]!, d[1]!, d[2]!];
      s.q = [d[3]!, d[4]!, d[5]!, d[6]!];
      s.moving = d[7]! > 0;
      s.moved = d[8]!;
      s.rise = d[9]!;
      s.tipped = d[10]! > 0;
      s.time = d[11]!;
      s.mph = d[12]!;
      for (let j = 0; j < 5; j++) {
        s.dents[j] = d[13 + j]!;
        s.dentAt[j] = d[18 + j]!;
      }
      this.view.add(i);
    });
    if (idx.length) this.version++;
  }

  /** The vehicles changed since the last call (the view's). */
  takeViewChanges(): number[] {
    return this.view.take(this.version);
  }

  /** Those changed after this version, or null: the view has taken some of them since. */
  changedSince(version: number): Iterable<number> | null {
    return this.view.since(version);
  }
}

