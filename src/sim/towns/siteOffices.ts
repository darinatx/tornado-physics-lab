/** Offices, and rows of shops behind a field of their own, along a city's main roads (Spec 24, Slice F). X along the road, Z back from it. */
import { CITY_LAND, LOTS } from "../../config/towns";
import type { Draws } from "./draws";
import { AISLE, DEEP, Draft, FACE, MODULE, sideLot, STALL } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

const [L, C] = [LOTS, CITY_LAND];
const PATH = 2 * L.pathHalf;

type Range = readonly [number, number];
/** A building with its cars behind it: its floor (m²), stories, depth, the lawn before it, what lies between it and the cars, its least and greatest width. */
interface Behind {
  floor: Range;
  stories: Range;
  depth: Range;
  lawn: Range;
  gap: Range;
  least: number;
  most: number;
}

/** An office behind its lawn, its cars behind it. */
export const officeSite = (r: Draws, p: Place): Site => carsBehind(r, p, C.office, false);
/** Apartments on an old lot: one building by its street, its cars behind it (Spec 24, Slice F). */
export const walkUpSite = (r: Draws, p: Place): Site => (r.is(C.brickWalkUp.share) ? carsBehind(r, p, C.brickWalkUp, true, true) : carsBehind(r, p, C.walkUp, true));

/** One building, its cars behind it in rows across its whole width; the drive to them past one side, a walk beside it. */
function carsBehind(r: Draws, p: Place, O: Behind, flats: boolean, brick = false): Site {
  const rate = flats ? L.rate.flat / L.homeFloor : L.rate.office;
  const taken = flats ? L.taken.flats : L.taken.yards;
  const [floor, stories, deep, lawn] = [r.in(...O.floor), r.int(...O.stories), r.in(...O.depth), r.in(...O.lawn)];
  let width = Math.min(O.most, Math.max(O.least, floor / stories / deep));
  const wanted = width * deep * stories * rate;
  const drive = 2 * L.wayHalf;
  const lot = lawn + deep + r.in(...O.gap);
  /** So many double rows, each this long from the drive on, or (0) one behind its lane. The last row goes on across the drive's end. */
  const rows = (n: number, long: number, x: number) => (s: Draft) => {
    if (!n) return void s.rows(true, x - drive, x + long, lot + AISLE + DEEP / 2, 1, taken);
    for (let k = 0; k <= n; k++) {
      const z = lot + k * MODULE;
      if (k === 0) s.rows(true, x, x + long, z + DEEP / 2, -1, taken, { lawn: false });
      else if (k === n) s.rows(true, x - drive, x + long, z - DEEP / 2, 1, taken);
      else s.rows(true, x, x + long, z, 0, taken);
    }
  };
  const count = (n: number, long: number) => new Draft(r, 1, 1, 12).count(rows(n, long, 0));
  // As long as the building with its walk at least, no longer than a lane with one way out may be: whichever comes nearest to what it needs.
  const least = Math.max(PATH + 1 + width, 5 * STALL + 2 * L.island);
  let [n, long, off] = [1, least, Infinity];
  for (let k = flats ? 0 : 1; k <= 4; k++)
    for (let v = least; v <= Math.max(least, L.deadEnd); v += STALL / 2) {
      const had = count(k, v);
      // (A row may hold more than the longest building beside its drive has homes for, or by more than a little an office.)
      const over = Math.max(0, had - (flats ? 1 : 1.1) * (v - PATH - 1) * deep * stories * rate);
      const miss = Math.abs(had - wanted) + 4 * over;
      if (miss < off - 0.5) [n, long, off] = [k, v, miss];
    }
  // (Its rows go by whole stalls and its lanes by whole rows: the building is as wide as they are for.)
  width = Math.min(long - PATH - 1, Math.max(O.least, count(n, long) / rate / stories / deep));
  const homes = flats ? Math.round((width * deep * stories) / L.homeFloor) : 0;
  const needs = Math.round(flats ? homes * L.rate.flat : width * deep * stories * rate);
  const w = 2 * L.side + drive + long;
  const end = lot + (n * MODULE || AISLE + DEEP);
  const s = new Draft(r, w, end + L.side, 12);
  const x0 = -w / 2 + L.side + drive;
  rows(n, long, x0)(s);
  s.fill("asphalt", x0 - drive, L.lawn, x0, lot);
  s.fill("asphalt", x0 - drive, lot, x0 + long, end);
  for (let k = 0; k < n; k++) s.cap(true, x0 + long, lot + k * MODULE + DEEP, lot + k * MODULE + DEEP + AISLE);
  if (!n) s.cap(true, x0 + long, lot, lot + AISLE);
  const at = x0 + PATH + 1 + width / 2 + r() * (long - PATH - 1 - width);
  // (Old brick has its joists from one long wall to the other: it stands with its own front to the side.)
  if (brick) s.stand("oldBrick", p.id, at, lawn + deep / 2, FACE.left, { width: deep, depth: width, stories, plain: true });
  else s.stand(flats ? "apartments" : "lowRise", p.id, at, lawn + deep / 2, FACE.road, { width, depth: deep, stories });
  // Walks: beside the drive from the cars to the front, and from their heads to a door behind.
  const back = n ? lot - PATH : lot;
  s.walk(x0, lawn - 1 - PATH, x0 + PATH, back);
  if (n) s.heads(x0, lot - PATH, x0 + long, lot);
  const front = s.door(at, lawn, !flats);
  s.walk(x0 + PATH, lawn - 1 - PATH, front.x + L.pathHalf, lawn - 1);
  s.walk(front.x - L.pathHalf, lawn - 1, front.x + L.pathHalf, lawn);
  const rear = s.door(at, lawn + deep);
  s.walk(rear.x - L.pathHalf, lawn + deep, rear.x + L.pathHalf, back);
  s.way(x0 - L.wayHalf);
  s.green();
  return s.at(flats ? "court" : "office", p, r.is(0.5), homes, needs);
}

/** A small shop or office on an old lot of its own; the same for a few apartments. */
export const loneSite = (r: Draws, p: Place): Site => carsBeside(r, p, C.lone.kinds, false);
export const smallFlats = (r: Draws, p: Place): Site => carsBeside(r, p, C.lone.flats, true);

type Kind = (typeof C.lone.kinds)[number] | (typeof C.lone.flats)[number];
/** One building behind a strip of lawn, its cars beside it in one row along a lane, or where it needs more in one on both sides. */
function carsBeside(r: Draws, p: Place, kinds: readonly Kind[], flats: boolean): Site {
  const O = C.lone;
  let v = r();
  const kind = kinds.find((k) => (v -= k.share) < 0) ?? kinds[0]!;
  const [width, depth, lawn] = [r.in(kind.width[0], kind.width[1]), r.in(kind.depth[0], kind.depth[1]), r.in(...O.lawn)];
  const office = kind.type === "lowRise";
  const homes = flats ? Math.round((width * depth * kind.stories) / L.homeFloor) : 0;
  const needs = Math.round(flats ? homes * L.rate.flat : width * depth * kind.stories * (office ? L.rate.office : L.rate.shop));
  const taken = flats ? L.taken.flats : L.taken.shops;
  // (No longer than half a block has room for.)
  const most = O.deep - L.lawn - L.side;
  const one = needs * STALL + 2 * L.island <= most;
  const w = 2 * L.side + width + 2 + PATH + (one ? DEEP + AISLE : MODULE);
  const x0 = -w / 2 + L.side;
  const lot = x0 + width + 2;
  const end = one ? L.lawn + needs * STALL + 2 * L.island : sideLot(new Draft(r, w, 1, 15), lot, needs, taken, PATH);
  // (What is left of half a block behind it is its back yard.)
  const least = Math.max(lawn + depth, end) + L.side;
  const s = new Draft(r, w, Math.max(least, Math.min(O.deep, least + r.in(...O.yard))), 15);
  s.stand(kind.type, p.id, x0 + width / 2, lawn + depth / 2, FACE.road, { width, depth, stories: kind.stories, ...(flats && kind.type === "oldBrick" && { plain: true }) });
  if (one) {
    const at = lot + PATH;
    s.rows(false, L.lawn, end, at + DEEP / 2, -1, taken, { lawn: false });
    s.fill("asphalt", at, L.lawn, at + DEEP + AISLE, end);
    s.cap(false, end, at + DEEP, at + DEEP + AISLE);
    s.heads(lot, L.lawn, at, end);
  } else sideLot(s, lot, needs, taken, PATH);
  // Along its front from the cars to the door.
  // (A shop whose front is all glass has its doors in that: a walk right along it.)
  if (kind.type === "stripMall") s.walk(x0, lawn - PATH, lot, lawn);
  else {
    const z = lawn - 0.2 - PATH;
    const { x } = s.door(x0 + width / 2, lawn, office);
    s.walk(x - L.pathHalf, z, lot, z + PATH);
    s.walk(x - L.pathHalf, z + PATH, x + L.pathHalf, lawn);
  }
  s.way(lot + PATH + DEEP + AISLE / 2);
  s.green(O.trees);
  return s.at(office ? "office" : flats ? "court" : "shops", p, r.is(0.5), homes, needs);
}

/** A row of shops behind a field of rows that lead to its doors, between a lane along the doors and one by the road; a lane for deliveries goes right round it. */
export function plazaSite(r: Draws, p: Place, modules: number): Site {
  const P = C.plaza;
  const field = modules * MODULE;
  const w = field + 2 * L.side + 2 * P.lane;
  const x0 = -field / 2;
  const x1 = x0 + field;
  const depth = r.in(...P.depth);
  const floor = field * depth;
  const needs = Math.round(floor * L.rate.shop);
  const top = L.lawn + AISLE;
  const rows = (b: number) => (s: Draft) => {
    for (let k = 0; k <= modules; k++) {
      const outer = k === 0 ? -1 : k === modules ? 1 : 0;
      const reach = [outer ? L.lawn - L.islandPast : top - L.islandPast, b + L.islandPast] as const;
      s.rows(false, top, b, x0 + k * MODULE - (outer * DEEP) / 2, outer, L.taken.shops, { reach });
    }
  };
  let b = top + 4 * STALL + 2 * L.island;
  while (new Draft(r, 1, 1, 12).count(rows(b)) < needs) b += STALL / 2;
  const doors = b + AISLE;
  const front = doors + L.shopWalk;
  const back = front + depth;
  const s = new Draft(r, w, back + P.lane + L.side, 12);
  rows(b)(s);
  s.fill("asphalt", x0, L.lawn, x1, doors);
  for (const x of [x0 - P.lane, x1]) {
    s.fill("asphalt", x, b, x + P.lane, back + P.lane);
    s.cap(false, b + L.cap - L.islandPast, x, x + P.lane);
  }
  s.fill("asphalt", x0, back, x1, back + P.lane);
  // One shop or two of different depths, wall to wall.
  const cut = r.is(0.6) ? field * r.in(0.35, 0.65) : field;
  const less = r.in(0.8, 3);
  s.stand("stripMall", p.id, x0 + cut / 2, back - depth / 2, FACE.road, { width: cut - 0.05, depth });
  if (cut < field) s.stand("stripMall", p.id + 1, (x0 + cut + x1) / 2, front + (depth - less) / 2, FACE.road, { width: field - cut - 0.05, depth: depth - less });
  s.walk(x0, doors, x1, front);
  if (cut < field) s.walk(x0 + cut, back - less, x1, back);
  const aisles = Array.from({ length: modules }, (_, k) => x0 + DEEP + AISLE / 2 + k * MODULE);
  s.way(aisles[0]!);
  if (aisles[modules - 1]! - aisles[0]! >= L.waysApart) s.way(aisles[modules - 1]!);
  s.green();
  return s.at("shops", p, r.is(0.5), 0, needs);
}
