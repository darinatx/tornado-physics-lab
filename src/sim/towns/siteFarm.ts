/**
 * A farmstead (Spec 24, Slice D; Spec 25): the house, its lane, a gravel yard with a barn or two, a row of steel bins, a tower silo on a few, and a
 * windbreak on the north and west. On paper the lane lies along X = 0 at first.
 */
import { BLOCK_TYPES } from "../../config/blockTypes";
import type { BlockTypeId } from "../../config/blockTypes";
import { FARMS as F } from "../../config/farms";
import { LOTS } from "../../config/towns";
import { blockToWorld, randomBlockSpec } from "../../core/blocks/layout";
import type { BlockSpec } from "../../core/blocks/types";
import type { HouseSpec } from "../../core/damage/types";
import { pickClass, randomHouseSpec, twoStorySpec } from "../city";
import type { Draws } from "./draws";
import { Draft, FACE } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

/** A garage door's panel and the front door, along a house's front (m from its middle). */
export interface Doors {
  garage: { u: number; half: number };
  door: number;
}
type Box = readonly [x0: number, z0: number, x1: number, z1: number];
const boxOf = (o: { x: number; z: number }, a: number, b: number): Box => [o.x - a, o.z - b, o.x + a, o.z + b];
const apart = (p: { x: number; z: number }, [x0, z0, x1, z1]: Box) => Math.hypot(Math.max(0, x0 - p.x, p.x - x1), Math.max(0, z0 - p.z, p.z - z1));

/** `own`: what its barns, bins and silos are in themselves, apart from where they stand. */
export function farmSite(r: Draws, own: Draws, p: Place, doorsOf: (b: HouseSpec) => Doors): Site {
  const some = ([a, b]: readonly [number, number]) => r.in(a, b);
  // The house looks to the road, the lane past the garage at its left; or it looks to the lane, on either side.
  const toLane = r.is(0.45);
  const e: 1 | -1 = toLane && r.is(0.5) ? 1 : -1;
  const one: HouseSpec = { ...randomHouseSpec(p.id, r), hasGarage: true };
  const spec = r.is(F.twoStory) ? twoStorySpec(one, r) : one;
  const turn = !toLane ? FACE.road : e > 0 ? FACE.right : FACE.left;
  const [across, along] = toLane ? [spec.depth / 2, spec.width / 2] : [spec.width / 2, spec.depth / 2];
  const gap = some(toLane ? F.before : F.beside);
  // (The lane is on its side `e`, so the house stands on the other.)
  const front = r.in(...F.setback);
  const house: HouseSpec = { ...spec, x: -e * (F.lane + gap + across), z: front + along, yaw: turn };

  const y0 = front + 2 * along + r.in(...F.behind);
  const y1 = y0 + r.in(...F.deep);
  const [near, far] = [r.in(...F.near), r.in(...F.far)];
  /** The yard's edges: on the house's side and on the other. */
  const [yh, yo] = [-e * near, e * far];
  const blocks: BlockSpec[] = [];
  // (Barns are painted by their number, so a farm's begin anywhere among its tile's.)
  const first = p.id + own.int(1, 400);
  const make = (type: BlockTypeId, size: Partial<BlockSpec>): BlockSpec => ({ ...randomBlockSpec(type, first + blocks.length, own, 0, 0, 0, pickClass(own)), ...size });
  const barn = (timber: boolean): BlockSpec => {
    const t = BLOCK_TYPES[timber ? "barn" : "machineShed"];
    const [width, depth] = [some(t.width), some(t.depth)];
    // (What the height and colors of slice D's plain shapes were drawn with: so all farms stay as they were.)
    for (let k = 0; k < 3; k++) r();
    return make(t.id, { width, depth, gate: { ...t.gate!, face: timber || !r.is(0.5) ? 0 : 3 } });
  };
  /** Stands it at the yard's edge with its door to it: its front (its long side) or its end. `back`: behind the yard; else on the side away from the house. */
  const stand = (b: BlockSpec, back: boolean) => {
    const end = b.gate!.face === 0;
    const reach = F.edge + (end ? b.width : b.depth) / 2;
    const slack = Math.max(0, (back ? near + far : y1 - y0) / 2 - (end ? b.depth : b.width) / 2) * 0.7;
    const at = (back ? (yh + yo) / 2 : (y0 + y1) / 2) + r.in(-slack, slack);
    // (An end's door looks along its own +X.)
    const look = back ? FACE.road : e > 0 ? FACE.left : FACE.right;
    blocks.push({ ...b, x: back ? at : yo + e * reach, z: back ? y1 + reach : at, yaw: look + (end ? Math.PI / 2 : 0) });
  };
  const old = r.is(F.old);
  stand(barn(old), true);
  const second = r.is(F.second);
  if (second) stand(barn(!old && r.is(0.3)), false);

  // The bins in a row, along the lane before the yard or, where no barn stands there, along the yard's side.
  const beside = !second && r.is(0.6);
  const B = F.bins;
  const size = r.is(B.share) ? B.small : B.large;
  const usual = some(size);
  const rings = r.int(...B.rings);
  let z = beside ? y0 : y0 - 1;
  for (let n = r.int(...B.count); n > 0; n--) {
    const d = r.is(0.7) ? usual : some(size);
    const c = beside ? z + d / 2 : z - d / 2;
    if (beside ? z + d > y1 : z - d < LOTS.lawn + 9) break;
    const type = d > B.commercial ? "commercialBin" : "farmBin";
    const { wall: high, tall } = BLOCK_TYPES[type].round!;
    const wall = Math.min(tall! * d, high![1], Math.max(high![0], B.ring * (rings - (d < usual - 1 ? 1 : 0))));
    blocks.push(make(type, { x: beside ? yo + e * (F.edge + d / 2) : e * (F.lane + F.edge + d / 2), z: c, width: d, depth: d, wall }));
    z = beside ? z + d + B.gap : z - d - B.gap;
  }

  // Behind a timber barn's far end its silo, or two side by side.
  if (old && own.is(F.silo.share)) {
    const by = blocks[0]!;
    const list = Array.from({ length: own.is(F.silo.second) ? 2 : 1 }, (_, k) => ({ ...make("towerSilo", {}), id: first + blocks.length + k }));
    const free = Math.max(0, by.depth / 2 - list[0]!.width / 2);
    const mid = list.length > 1 ? 0 : own.in(-free, free);
    list.forEach((o, k) => blocks.push({ ...o, x: by.x + mid + (list.length > 1 ? (k ? 1 : -1) * (o.width + F.silo.gap) / 2 : 0), z: by.z + by.width / 2 + F.silo.gap + o.width / 2 }));
  }

  // The land: round all of it, with room for the windbreak on the sides that look north and west.
  const reach = (o: { x: number; z: number; width: number; depth: number; yaw: number }): Box => {
    const [c, s] = [Math.abs(Math.cos(o.yaw)), Math.abs(Math.sin(o.yaw))];
    return boxOf(o, (o.width * c + o.depth * s) / 2, (o.width * s + o.depth * c) / 2);
  };
  const walls = [house, ...blocks].map(reach);
  const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)];
  // (North is −Z, west −X. The front stays open to the road.)
  const cold = (x: number, zz: number) => -(x * c + zz * s) > 0.7 || -(-x * s + zz * c) > 0.7;
  const T = F.belt;
  const belt = T.clear + (T.rows - 1) * T.between + 3;
  const [left, right, rear] = [cold(-1, 0), cold(1, 0), cold(0, 1)];
  const x0 = Math.min(yh, yo, ...walls.map((b) => b[0])) - (left ? belt : LOTS.side);
  const x1 = Math.max(yh, yo, ...walls.map((b) => b[2])) + (right ? belt : LOTS.side);
  const d = Math.max(...walls.map((b) => b[3])) + (rear ? belt : LOTS.side);
  const w = x1 - x0;
  const move = -(x0 + x1) / 2;
  const t = new Draft(r, w, d, 12);
  const fill = (kind: "gravel" | "concrete", a: Box, more: { walk?: true; car?: number } = {}) => t.fill(kind, Math.min(a[0], a[2]) + move, Math.min(a[1], a[3]), Math.max(a[0], a[2]) + move, Math.max(a[1], a[3]), more);
  fill("gravel", [-F.lane, LOTS.lawn, F.lane, y0]);
  fill("gravel", [yh, y0, yo, y1]);
  // From the garage to the lane, and the walk from the front door to that. (`u` along the front, `f` out from it.)
  const { garage, door } = doorsOf(house);
  const place = (u: number, f: number) => blockToWorld(house, u, 0, -house.depth / 2 - f);
  const strip = (kind: "gravel" | "concrete", u0: number, u1: number, f0: number, f1: number, more: { walk?: true; car?: number } = {}) => {
    const [a, b] = [place(u0, f0), place(u1, f1)];
    fill(kind, [a.x, a.z, b.x, b.z], more);
  };
  const out = toLane ? gap : 7.5;
  strip("gravel", toLane ? garage.u - garage.half : -house.width / 2 - gap, garage.u + garage.half, 0, out);
  strip("gravel", garage.u - 1.4, garage.u + 1.4, 0.4, out, { car: F.taken });
  const H = LOTS.pathHalf;
  strip("concrete", door - H, door + H, 0, 1.2, { walk: true });
  strip("concrete", garage.u + garage.half, door + H, 1.2, 1.2 + 2 * H, { walk: true });
  // Someone's pickup in the yard, clear of the doors.
  const park = (yh + yo) / 2 + (yo - yh) * r.in(-0.3, -0.1);
  fill("gravel", [park - 1.4, y0 + 1, park + 1.4, y0 + 8], { car: F.taken });
  t.way(move, F.lane);

  // The windbreak, a tree missing here and there.
  const row = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.floor(len / T.along);
    for (let k = 0; k <= n; k++) if (!r.is(T.missing)) t.trees.push({ x: move + ax + ((bx - ax) * k) / n + r.in(-0.5, 0.5), z: az + ((bz - az) * k) / n + r.in(-0.5, 0.5) });
  };
  for (let k = 0; k < T.rows; k++) {
    const off = 3 + k * T.between;
    if (rear) row(x0 + 3, d - off, x1 - 3, d - off);
    const end = d - (rear ? 3 + T.rows * T.between : 3);
    if (left) row(x0 + off, front, x0 + off, end);
    if (right) row(x1 - off, front, x1 - off, end);
  }
  // And a few big ones on the lawn round the house.
  const paved = t.pads.map((q): Box => [q.x - q.dz * q.half - move, q.z - q.dx * q.half, q.x + q.dx * q.length + q.dz * q.half - move, q.z + q.dz * q.length + q.dx * q.half]);
  for (let k = 0; k < F.yardTrees; k++) {
    const at = { x: house.x + r.in(-20, 20), z: r.in(6, front + 2 * along + 8) };
    if (at.x < x0 + 2 || at.x > x1 - 2 || walls.some((b) => apart(at, b) < LOTS.greenClear) || paved.some((b) => apart(at, b) < LOTS.greenPaved) || Math.abs(at.x) < F.lane + 4) continue;
    if (t.trees.some((o) => Math.hypot(o.x - at.x - move, o.z - at.z) < F.treesApart)) continue;
    t.trees.push({ x: at.x + move, z: at.z });
  }
  t.put(blocks, move, 0);
  const at = blockToWorld(p, house.x + move, 0, house.z);
  return { ...t.at("farm", p, false, 1, 0), house: { ...house, x: at.x, z: at.z, yaw: house.yaw + p.yaw } };
}
