/** Warehouses and works with their lots and truck courts (Spec 24, Slice D). X along the road, Z back from it. */
import { BLOCK_TYPES } from "../../config/blockTypes";
import { CITY_LAND, LOTS } from "../../config/towns";
import type { Draws } from "./draws";
import { AISLE, DEEP, Draft, FACE, STALL } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

const L = LOTS;

/** Stalls for works or a warehouse of this floor (m²), by the table in Spec 24. */
const needsOf = (floor: number) => Math.ceil(Math.min(floor, L.rate.shedFirst) / L.rate.shed + Math.max(0, floor - L.rate.shedFirst) / L.rate.shedMore);

/** Docks along a wall this long: one for so much floor, side by side at the end where the trucks come in. */
const docksOf = (long: number, deep: number) => Math.max(1, Math.min(Math.round((long * deep) / L.court.floor), Math.floor((long - L.court.past) / bayOf(long) - 0.5)));
const bayOf = (long: number) => long / Math.max(2, Math.round(long / BLOCK_TYPES.warehouse.bay));

/**
 * The cars' lot before a building: in at its end at x0, then an aisle with a row on both sides, or on the road's side only where that is enough; both end at
 * the same place, no farther than x1, and the row at the back goes on across the way in. A walk along the building. How deep it is, from the road's edge.
 */
function carLot(s: Draft, x0: number, x1: number, needs: number): number {
  const from = x0 + 2 * L.wayHalf;
  const two = needs > 11 || from + needs * STALL + 2 * L.island > x1;
  const end = L.lawn + DEEP + AISLE + (two ? DEEP : 0);
  const rows = (to: number) => (t: Draft) => {
    t.rows(true, from, to, L.lawn + DEEP / 2, -1, L.taken.yards);
    if (two) t.rows(true, x0, to, end - DEEP / 2, 1, L.taken.yards, { lawn: false });
  };
  let to = from + 3 * STALL + 2 * L.island;
  while (to + STALL <= x1 && s.count(rows(to)) < needs) to += STALL;
  rows(to)(s);
  s.fill("asphalt", x0, L.lawn, to, end);
  s.cap(true, to, L.lawn + DEEP, L.lawn + DEEP + AISLE);
  s.heads(x0, end, to, end + L.shedWalk);
  s.way(x0 + L.wayHalf);
  return end;
}

/** A shed with its docks along one side: cars in front by the road, trucks beside it, with room to turn before the docks and trailers parked opposite.
 *  Cars and trucks each have a way in of their own. `long`: along its docks. */
export function sideShed(r: Draws, p: Place, long: number, deep: number): Site {
  const { court } = L;
  const needs = needsOf(long * deep);
  const w = 2 * L.side + deep + court.deep;
  // (How deep the cars' lot is, tried on scrap paper.)
  const x0 = -w / 2 + L.side;
  const wall = x0 + deep;
  const z0 = carLot(new Draft(r, w, 1, 12), x0, wall, needs) + L.shedWalk;
  const z1 = z0 + long;
  const s = new Draft(r, w, z1 + L.side, 12);
  carLot(s, x0, wall, needs);
  s.stand("warehouse", p.id, x0 + deep / 2, (z0 + z1) / 2, FACE.right, { width: long, depth: deep, docks: -docksOf(long, deep) });
  // Concrete from the docks to beyond the trailers; the way there comes in between the trailers at the docks and those opposite.
  const t0 = wall + court.middle - court.wayHalf;
  s.fill("concrete", wall, z0, wall + court.deep, z1);
  s.fill("concrete", t0, L.lawn, t0 + 2 * court.wayHalf, z0);
  s.way(t0 + court.wayHalf, court.wayHalf);
  s.trailers(false, z0, z0 + Math.floor((long - court.past) / court.trailer) * court.trailer, wall + court.deep, -1);
  s.green();
  return s.at("shed", p, r.is(0.5), 0, needs);
}

/** A shed with its docks behind: cars in front, trucks past one end of it to the court at the back. `long`: along the road and its docks. */
export function rearShed(r: Draws, p: Place, long: number, deep: number): Site {
  const { court } = L;
  const needs = needsOf(long * deep);
  const opposite = r.is(0.6);
  const yard = opposite ? court.deep : court.clear;
  // (Their way is so far from the first dock that a truck can turn right round from there.)
  const gap = Math.max(L.lawn, 2 * court.turn - court.wayHalf - 1.5 * bayOf(long));
  const w = 2 * L.side + long + gap + 2 * court.wayHalf;
  const x0 = -w / 2 + L.side;
  const x1 = x0 + long;
  const z0 = carLot(new Draft(r, w, 1, 12), x0, x1, needs) + L.shedWalk;
  const back = z0 + deep;
  const s = new Draft(r, w, back + yard + L.side, 12);
  carLot(s, x0, x1, needs);
  s.stand("warehouse", p.id, (x0 + x1) / 2, (z0 + back) / 2, FACE.back, { width: long, depth: deep, docks: -docksOf(long, deep) });
  const t0 = x1 + gap;
  const t1 = t0 + 2 * court.wayHalf;
  s.fill("concrete", t0, L.lawn, t1, back);
  s.fill("concrete", x0, back, t1, back + yard);
  s.way(t0 + court.wayHalf, court.wayHalf);
  if (opposite) {
    // (Straight across from their way no trailer could be backed in: an island there.)
    const end = t1 - 2 * court.trailer;
    s.trailers(true, x0 + court.past, end, back + yard, -1);
    s.fill("island", end, back + court.clear, t1 + L.islandPast, back + yard + L.islandPast);
  }
  s.green();
  return s.at("shed", p, r.is(0.5), 0, needs);
}

/** Small works: one or two metal buildings round a paved yard, one along its side, one across its back, and their cars along its other side. */
export function yardSite(r: Draws, p: Place): Site {
  const Y = L.yard;
  const wide = r.in(...Y.wide);
  const [a, da, db] = [r.in(...Y.width), r.in(...Y.depth), r.in(...Y.depth)];
  const both = r.is(0.7);
  const b = Math.min(da + wide, r.in(...Y.width) + 4);
  const floor = a * da + (both ? b * db : 0);
  const needs = needsOf(floor);
  const cars = needs * STALL + 2 * L.island + 0.01 + (needs > 12 ? L.island : 0);
  const za = L.lawn + r.in(3, 9);
  const end = Math.max(za + a + (both ? 5 : 2), L.lawn + cars);
  const w = 2 * L.side + da + wide + DEEP;
  const s = new Draft(r, w, end + (both ? db : 0) + L.side, 12);
  const x0 = -w / 2 + L.side + da;
  const x1 = x0 + wide;
  s.stand("metalBuilding", p.id, x0 - da / 2, za + a / 2, FACE.right, { width: a, depth: da });
  if (both) s.stand("metalBuilding", p.id + 1, x1 - b / 2, end + db / 2, FACE.road, { width: b, depth: db });
  s.fill("concrete", x0, L.lawn, x1, end);
  // (The stalls of concrete too: one yard, one color.)
  s.fill("concrete", x1, L.lawn, x1 + DEEP, L.lawn + cars);
  s.rows(false, L.lawn, L.lawn + cars, x1 + DEEP / 2, 1, L.taken.yards);
  s.way((x0 + x1) / 2 + r.in(-4, 4), L.court.wayHalf);
  s.green();
  return s.at("yard", p, r.is(0.5), 0, needs);
}

/** A trucks' yard (Spec 24, Slice F): a small building by the road; past it a drive to rows of trailers on both sides of a lane, the cars first on one of them, with room to turn
 *  at its end. */
export function truckYard(r: Draws, p: Place): Site {
  const Y = CITY_LAND.truckYard;
  const { court } = L;
  const [width, depth, lawn, long] = [r.in(...Y.width), r.in(...Y.depth), r.in(...Y.lawn), r.in(...Y.rows)];
  const w = 2 * L.side + 2 * court.trailerLong + Y.lane;
  const [x0, x1] = [-w / 2 + L.side, w / 2 - L.side];
  // The drive goes straight on into the lane; the building stands beside it.
  const wide = Math.min(width, -court.wayHalf - 2 - x0);
  const needs = needsOf(wide * depth);
  // (Rows of whole trailers; the cars take the place of so many.)
  const whole = (v: number) => Math.ceil(v / court.trailer) * court.trailer;
  const cars = whole(needs * STALL + 2 * L.island);
  const yard = lawn + depth;
  const last = yard + whole(long);
  const end = last + court.turn + 3;
  const s = new Draft(r, w, end + L.side, 12);
  s.stand("metalBuilding", p.id, x0 + wide / 2, lawn + depth / 2, FACE.back, { width: wide, depth });
  s.fill("concrete", -court.wayHalf, L.lawn, court.wayHalf, yard);
  s.fill("concrete", x0, yard, x1, end);
  s.rows(false, yard, yard + cars, x1 - DEEP / 2, 1, L.taken.yards, { reach: [yard - L.islandPast, yard + cars] });
  s.trailers(false, yard, last, x0, 1);
  s.trailers(false, yard + cars, last, x1, -1);
  s.way(0, court.wayHalf);
  s.green();
  return s.at("yard", p, r.is(0.5), 0, needs);
}
