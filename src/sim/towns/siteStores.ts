/** Shops and stores with their parking (Spec 24, Slice D). On paper as everywhere: X along the road, Z back from it. */
import { LOTS } from "../../config/towns";
import type { Draws } from "./draws";
import { AISLE, DEEP, Draft, FACE, MODULE, rearLot, STALL } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

const L = LOTS;

/**
 * A large store at the back, its field of parking between it and the road: rows that lead to the doors, between a lane along the doors and one by the road.
 * Trucks have a way of their own past one end of it to the docks behind, where they have room to turn; the lane along the doors opens on it too, so that
 * cars have a second way out. Mostly a small shop stands by the road in the far corner, with a row of stalls before its front. `modules`: pairs of rows (5 or more).
 */
export function storeSite(r: Draws, p: Place, modules: number, d: number = L.strip): Site {
  const { court } = L;
  const w = modules * MODULE + 2 * L.side + L.lawn + 2 * court.wayHalf;
  const s = new Draft(r, w, d);
  const x0 = -w / 2 + L.side;
  const x1 = x0 + modules * MODULE;
  const back = d - L.side - court.clear;
  const shop = r.is(0.65) ? { long: r.in(...L.smallShop.width), deep: r.in(...L.smallShop.depth) } : null;
  const small = shop ? shop.long * shop.deep : 0;
  /** What the small shop takes of the corner: the outer row, its aisle and half the double row beside that; the other half are the stalls before its front. */
  const [sx, sz] = shop ? [x0 + 3 * DEEP + AISLE, L.lawn + shop.long + 2 * L.island] : [x0, L.lawn];
  /** The field's rows, up to the lane along the doors at `b`. */
  const field = (b: number) => (to: Draft) => {
    if (shop) to.rows(false, L.lawn, sz, sx - DEEP / 2, -1, L.taken.shops, { lawn: false });
    for (let k = 0; k <= modules; k++) {
      const outer = k === 0 ? -1 : k === modules ? 1 : 0;
      const lane = shop && k < 2 ? sz : L.lawn;
      // (The lanes end at the outer rows' aisles: beyond, their islands go on to the lot's edge. Only the doors' lane opens on the trucks' way.)
      const reach = [lane + (outer ? -L.islandPast : AISLE - L.islandPast), k === 0 ? b + AISLE + L.islandPast : b + L.islandPast] as const;
      to.rows(false, lane + AISLE, b, x0 + k * MODULE - (outer * DEEP) / 2, outer, L.taken.shops, { reach });
    }
  };
  // As wide a store as its stalls are for, less the small shop's; deeper where it would be wider than its land.
  let depth = r.in(...L.storeDepth) - 2;
  let [front, width] = [0, 0];
  do {
    depth += 2;
    front = back - depth;
    width = Math.max(L.storeLeast, (s.count(field(front - L.walkway - AISLE)) - small * L.rate.shop) / L.rate.store / depth);
  } while (width > x1 - x0 - DEEP - 2);
  const doors = front - L.walkway;
  field(doors - AISLE)(s);
  s.stand("bigBox", p.id, x1 - width / 2, front + depth / 2, FACE.road, { width, depth, docks: court.store });
  // Pavement: the field and its lanes; the store's walk; the trucks' way, past the lot and the store, and their court.
  const t0 = x1 + L.lawn;
  const t1 = t0 + 2 * court.wayHalf;
  s.fill("asphalt", sx, L.lawn, x1, sz);
  s.fill("asphalt", x0, sz, x1, doors);
  s.fill("asphalt", x1, doors - AISLE, t0, doors);
  s.walk(x1 - width, doors, x1, front);
  s.fill("concrete", t0, L.lawn, t1, back);
  s.fill("concrete", t1 - court.long, back, t1, back + court.clear);
  // (Trailers left for the next truck stand beside the docks, against the wall.)
  s.trailers(true, x1 - 2 * court.trailer, x1, back, 1);
  s.way(t0 + court.wayHalf, court.wayHalf);
  if (shop) {
    const wall = sx - DEEP - L.shopWalk;
    s.fill("asphalt", sx - DEEP, L.lawn, sx, sz);
    s.walk(wall, L.lawn + L.island, sx - DEEP, sz - L.island);
    s.stand("stripMall", p.id + 1, wall - shop.deep / 2, (L.lawn + sz) / 2, FACE.right, { width: shop.long, depth: shop.deep });
  }
  // Cars come in by one of the aisles, far enough from the trucks' way.
  const aisles = Array.from({ length: modules }, (_, k) => x0 + DEEP + AISLE / 2 + k * MODULE).filter((x, k) => (!shop || k > 0) && t0 + court.wayHalf - x >= L.waysApart);
  s.way(r.of(aisles.slice(0, 2)));
  s.green();
  return s.at("store", p, r.is(0.5), 0, Math.round(width * depth * L.rate.store + small * L.rate.shop));
}

/** A row of shops along the back of a strip 46 m or so deep, before it a lane with a row of stalls on both sides. Where it's wide enough, with a wing of shops
 *  along one side, or with two ways in. */
export function shopsSite(r: Draws, p: Place, w: number): Site {
  let wing = w >= 86 && r.is(0.4) ? r.in(...L.shops.depth) : 0;
  const lot = L.lawn + MODULE;
  const front = lot + L.shopWalk;
  const x0 = -w / 2 + L.side;
  // (The wing's walk is beside the lot, the shops' behind it.)
  const x1 = w / 2 - L.side - (wing ? wing + L.shopWalk : 0);
  const two = x1 - x0 - 2 * L.wayHalf >= L.waysApart && r.is(0.6);
  // One way in: at the lot's end, or in the middle of its front.
  const ways = two ? [x0 + L.wayHalf, x1 - L.wayHalf] : [r.is(0.5) ? x0 + L.wayHalf : (x0 + x1) / 2 + r.in(-6, 6)];
  const rows = (s: Draft) => {
    let from = x0;
    for (const v of [...ways, Infinity]) {
      const to = Math.min(x1, v - L.wayHalf);
      if (to - from > 3 * STALL) s.rows(true, from, to, L.lawn + DEEP / 2, -1, L.taken.shops);
      else if (to > from) s.fill("island", from - L.islandPast, L.lawn - L.islandPast, to, L.lawn + DEEP);
      from = v + L.wayHalf;
    }
    s.rows(true, x0, x1, lot - DEEP / 2, 1, L.taken.shops, { lawn: false, reach: [x0 - L.islandPast, x1] });
  };
  let depth = r.in(...L.shops.depth);
  // As much floor as the stalls are for: the wing first, then the row at the back.
  const stalls = new Draft(r, w, 1, 12).count(rows);
  const long = wing ? front + depth - L.lawn - 2 : 0;
  // (A wing no deeper than leaves the row at the back its shortest.)
  if (wing) wing = Math.max(L.shops.wing, Math.min(wing, (stalls / L.rate.shop - L.shops.least * depth) / long));
  const rest = (d: number) => (stalls / L.rate.shop - wing * long) / d;
  const room = x1 + (wing ? L.shopWalk : 0) - x0;
  while (rest(depth) > room && depth < 24) depth++;
  const width = Math.min(room, Math.max(L.shops.least, rest(depth)));
  const s = new Draft(r, w, front + depth + L.side, 12);
  rows(s);
  s.fill("asphalt", x0, L.lawn, x1, lot);
  if (!ways.some((v) => v < x0 + 2 * L.wayHalf)) s.cap(true, x0 + L.cap - L.islandPast, L.lawn + DEEP, lot - DEEP);
  if (!ways.some((v) => v > x1 - 2 * L.wayHalf)) s.cap(true, x1, L.lawn + DEEP, lot - DEEP, !wing);
  // (Beside a wing the shops begin at it; else anywhere along the lot.)
  const at = wing ? x1 + L.shopWalk - width / 2 : x0 + width / 2 + r() * (room - width);
  s.stand("stripMall", p.id, at, front + depth / 2, FACE.road, { width, depth });
  s.walk(at - width / 2, lot, at + width / 2, front);
  if (wing) {
    s.stand("stripMall", p.id + 1, x1 + L.shopWalk + 0.05 + wing / 2, L.lawn + 2 + long / 2, FACE.left, { width: long, depth: wing });
    s.walk(x1, L.lawn + 2, x1 + L.shopWalk, lot);
  }
  for (const v of ways) s.way(v);
  s.green();
  return s.at("shops", p, r.is(0.5), 0, Math.round((width * depth + wing * long) * L.rate.shop));
}

/** A shop by the road with its side to it, its front to a lot beside it: one aisle with a row on both sides. `long`: along its front. */
export function cornerShop(r: Draws, p: Place, long: number): Site {
  const end = L.lawn + long;
  const lay = (x: number) => (s: Draft) => {
    s.rows(false, L.lawn, end, x + DEEP / 2, -1, L.taken.shops, { lawn: false });
    s.rows(false, L.lawn, end, x + MODULE - DEEP / 2, 1, L.taken.shops);
  };
  const front = long - r.in(0, 6);
  const depth = Math.min(22, new Draft(r, 1, 1, 12).count(lay(0)) / L.rate.shop / front);
  const w = 2 * L.side + 1.2 * depth + L.shopWalk + MODULE;
  const s = new Draft(r, w, end + r.in(L.side, 9), 12);
  const wall = -w / 2 + L.side + 1.2 * depth;
  const lot = wall + L.shopWalk;
  lay(lot)(s);
  s.fill("asphalt", lot, L.lawn, lot + MODULE, end);
  s.cap(false, end, lot + DEEP, lot + DEEP + AISLE);
  // One shop, or two wall to wall, one deeper than the other.
  const [first, more] = front > 27 && r.is(0.5) ? [front * r.in(0.4, 0.6), r.in(0.08, 0.2) * r.of([-1, 1])] : [front, 0];
  s.stand("stripMall", p.id, wall - depth / 2, end - first / 2, FACE.right, { width: first, depth });
  if (first < front) {
    const [rest, deep] = [front - first - 0.05, depth * (1 + more)];
    s.stand("stripMall", p.id + 1, wall - deep / 2, end - front + rest / 2, FACE.right, { width: rest, depth: deep });
  }
  s.walk(wall, end - front, lot, end);
  s.way(lot + DEEP + AISLE / 2);
  s.green();
  return s.at("shops", p, r.is(0.5), 0, Math.round(front * depth * L.rate.shop));
}

/** A piece of an old main street: brick shops wall to wall at the back of the sidewalk, each of its own width, depth and height, and behind them their lot,
 *  with a drive to it between two of them. */
export function mainStreetSite(r: Draws, p: Place, w: number): Site {
  const M = L.main;
  const widths: number[] = [];
  // (The drive to the lot behind, a walk beside it, and a meter to either wall.)
  const H = L.pathHalf;
  const gap = 2 * L.wayHalf + 2 * H + 2;
  const room = w - gap;
  for (let left = room; left > 0; ) {
    const v = Math.min(left, r.in(...M.width));
    // (The last takes what is left; nothing narrower than the narrowest shop.)
    widths.push(left - v < M.width[0] ? left : v);
    left -= widths[widths.length - 1]!;
  }
  const gate = widths.length > 2 ? r.int(1, widths.length - 1) : widths.length;
  const shops: { x: number; width: number; depth: number; stories: number }[] = [];
  let x = -w / 2;
  let way = 0;
  const usual = r.in(...M.depth);
  widths.forEach((v, k) => {
    if (k === gate) (way = x + 1 + 2 * H + L.wayHalf), (x += gap);
    shops.push({ x: x + v / 2, width: v - 0.05, depth: Math.min(M.depth[1], Math.max(M.depth[0], usual + r.in(-4, 4))), stories: r.is(0.5) ? 1 : r.is(0.8) ? 2 : 3 });
    x += v;
  });
  if (gate === widths.length) way = x + 1 + 2 * H + L.wayHalf;
  const floor = shops.reduce((t, q) => t + q.width * q.depth, 0);
  const lot = M.walk + M.depth[1] + 3;
  const [a, b] = [-w / 2 + L.side, w / 2 - L.side];
  // Less those at the curb; at least a dozen, and never more than one double row.
  const needs = Math.max(M.least, Math.round(floor * L.rate.shop - M.curb * (w / M.block)));
  const s = new Draft(r, w, lot + MODULE + L.side, 12);
  const stalls = rearLot(s, way, lot, needs, a, b, L.taken.shops, true);
  s.walk(way - L.wayHalf - 2 * H, M.walk, way - L.wayHalf, lot - 2 * H);
  s.fill("asphalt", way - L.wayHalf, M.walk, way + L.wayHalf, lot);
  shops.forEach((q, k) => s.stand("lowRise", p.id + k, q.x, M.walk + q.depth / 2, FACE.road, { width: q.width, depth: q.depth, stories: q.stories }));
  // The sidewalk before them, up to the drive on both sides.
  s.walk(-w / 2, 0, way - L.wayHalf, M.walk);
  if (gate < widths.length) s.walk(way + L.wayHalf, 0, w / 2, M.walk);
  s.way(way, L.wayHalf, M.walk);
  s.green();
  return s.at("main", p, false, 0, Math.min(needs, stalls));
}
