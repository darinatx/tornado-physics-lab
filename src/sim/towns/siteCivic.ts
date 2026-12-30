/** What every town has one or a few of, with its own lot (Spec 24, Slice D): churches, a school, the fire station, the town hall with the police. X along the
 *  road, Z back from it. */
import { VEHICLES } from "../../config/vehicles";
import { LOTS } from "../../config/towns";
import type { Draws } from "./draws";
import { AISLE, DEEP, Draft, FACE, MODULE, rearLot, sideLot, STALL } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

const L = LOTS;
const H = L.pathHalf;
const ALL = [0.35, 0.35] as const;

/** A fire station: a metal building, its engines' doors side by side behind an apron as wide as they are; the crew's cars beside it. */
export function fireSite(r: Draws, p: Place): Site {
  const F = L.fire;
  const doors = r.int(...F.doors);
  const bay = r.in(...F.bay);
  const [width, depth, apron] = [(doors + 2) * bay, r.in(...F.depth), r.in(...F.apron)];
  const needs = Math.round((width * depth) / L.rate.fire);
  const front = L.lawn + apron;
  const w = 2 * L.side + width + 2 + L.shedWalk + MODULE;
  const x0 = -w / 2 + L.side;
  const s = new Draft(r, w, front + depth + r.in(L.side, 14), 15);
  // (The doors are at the end away from the cars, one bay from its corner.)
  s.stand("metalBuilding", p.id, x0 + width / 2, front + depth / 2, FACE.road, { width, depth, docks: -doors });
  const [a, b] = [x0 + bay - 0.5, x0 + (doors + 1) * bay + 0.5];
  s.fill("concrete", a, L.lawn, b, front);
  s.way((a + b) / 2, (b - a) / 2);
  const lot = x0 + width + 2;
  // (To its side door, as far back as the cars stand.)
  const door = Math.min(front + depth / 2, sideLot(s, lot, needs, ALL, L.shedWalk) - 1);
  s.door(x0 + width, door);
  s.walk(x0 + width, door - H, lot, door + H);
  s.way(lot + L.shedWalk + DEEP + AISLE / 2);
  s.green();
  return s.at("fire", p, r.is(0.5), 0, needs);
}

/** The town hall, with the police in it: a small brick building behind a lawn, its cars beside it. */
export function hallSite(r: Draws, p: Place): Site {
  const [width, depth, lawn] = [r.in(...L.hall.width), r.in(...L.hall.depth), r.in(...L.hall.lawn)];
  // (Two stories only where the lot beside it is long enough for both.)
  const stories = 2 * width * depth * L.rate.office <= 30 && r.is(0.6) ? 2 : 1;
  const needs = Math.round(width * depth * stories * L.rate.office);
  const w = 2 * L.side + width + 2 + L.shedWalk + MODULE;
  const x0 = -w / 2 + L.side;
  const s = new Draft(r, w, Math.max(lawn + depth, L.lawn + needs * 1.6 + 4) + r.in(L.side, 9), 15);
  s.stand("oldBrick", p.id, x0 + width / 2, lawn + depth / 2, FACE.road, { width, depth, stories, plain: true });
  const lot = x0 + width + 2;
  const end = sideLot(s, lot, needs, [0.6, 0.6], L.shedWalk);
  // Along its front from the cars to the doors in its middle.
  const z = Math.min(lawn - 0.2, end) - 2 * H;
  const { x } = s.door(x0 + width / 2, lawn, true);
  s.walk(x - H, z, lot, z + 2 * H);
  s.walk(x - H, z + 2 * H, x + H, lawn);
  s.way(lot + L.shedWalk + DEEP + AISLE / 2);
  s.green();
  return s.at("hall", p, r.is(0.5), 0, needs);
}

/** A church, its steeple toward the road or its long side; its cars beside it, or for a larger one behind. */
export function churchSite(r: Draws, p: Place): Site {
  const lawn = r.in(...L.church.lawn);
  const paper = new Draft(r, 1, 1, 15);
  const endOn = r.is(0.6);
  const { blocks, wide, deep } = paper.make("church", p.id, endOn ? FACE.left : FACE.road);
  const needs = Math.round(blocks[0]!.width * blocks[0]!.depth * L.rate.church);
  const beside = needs <= 30;
  /** Its door: in the steeple's front, or in the middle of its long side. */
  const door = endOn ? wide / 2 : blocks[0]!.width / 2;
  const gap = 2.5;
  if (beside) {
    const w = 2 * L.side + wide + gap + 2 * H + MODULE;
    const s = new Draft(r, w, Math.max(lawn + deep, L.lawn + L.deadEnd) + L.side, 15);
    const x0 = -w / 2 + L.side;
    s.put(blocks, x0 + wide / 2, lawn + deep / 2);
    const lot = x0 + wide + gap;
    sideLot(s, lot, needs, [0.06, 0.06], 2 * H);
    const { x } = s.door(x0 + door, lawn, true);
    s.walk(x - H, lawn - 1 - 2 * H, lot, lawn - 1);
    s.walk(x - H, lawn - 1, x + H, lawn);
    s.way(lot + 2 * H + DEEP + AISLE / 2);
    s.green();
    return s.at("church", p, r.is(0.5), 0, needs);
  }
  // Behind it, by a drive past its side; a walk along that from the cars to its door.
  const lot = lawn + deep + 5;
  const w = Math.max(2 * L.side + wide + gap + 2 * H + 2 * L.wayHalf + 3, (needs / 2 + 2) * STALL + 4 * L.island + 2 * L.side);
  const s = new Draft(r, w, lot + MODULE + L.side, 15);
  const spare = w - 2 * L.side - (wide + gap + 2 * H + 2 * L.wayHalf);
  const x0 = -w / 2 + L.side + spare * r.in(0.2, 0.8);
  const drive = x0 + wide + gap + 2 * H;
  s.put(blocks, x0 + wide / 2, lawn + deep / 2);
  rearLot(s, drive + L.wayHalf, lot, needs, -w / 2 + L.side, w / 2 - L.side, [0.06, 0.06], true);
  s.fill("asphalt", drive, L.lawn, drive + 2 * L.wayHalf, lot);
  s.walk(drive - 2 * H, lawn - 1 - 2 * H, drive, lot - 2 * H);
  const { x } = s.door(x0 + door, lawn, true);
  s.walk(x - H, lawn - 1 - 2 * H, drive - 2 * H, lawn - 1);
  s.walk(x - H, lawn - 1, x + H, lawn);
  s.way(drive + L.wayHalf);
  s.green();
  return s.at("church", p, r.is(0.5), 0, needs);
}

/** A school: a lane past its doors, in at one end and out at the other, where the buses stand; the staff's cars on the lane's other side, or beside the school. */
export function schoolSite(r: Draws, p: Place): Site {
  const S = L.school;
  const { blocks, wide, deep } = new Draft(r, 1, 1, 15).make("school", p.id, FACE.road);
  const needs = Math.round(blocks.reduce((t, b) => t + b.width * b.depth, 0) / L.rate.school);
  const lawn = r.in(...S.lawn);
  const stop = S.buses * (VEHICLES.bus.length + 1.5);
  if (r.is(0.5)) {
    // The cars' row between the lane and the road.
    const row = needs * STALL + 2 * L.island + 0.01 + (needs > 15 ? L.island : 0) + (needs > 30 ? L.island : 0);
    const span = Math.max(row + 2 * AISLE, stop + 6);
    const lane = lawn + DEEP;
    const walk = lane + AISLE + S.bus;
    const front = walk + L.shopWalk;
    const w = Math.max(wide, span) + 2 * S.side;
    const s = new Draft(r, w, front + deep + r.in(S.side, 25), 15);
    const at = (w / 2 - S.side - Math.max(span, stop) / 2) * r.in(-1, 1) * (wide > span ? 0.5 : 0);
    const [a, b] = [at - span / 2, at + span / 2];
    s.fill("asphalt", a, lawn, b, lane + AISLE);
    s.rows(true, a + AISLE, b - AISLE, lawn + DEEP / 2, -1, L.taken.flats);
    s.fill("concrete", at - stop / 2, lane + AISLE, at + stop / 2, walk, { buses: true });
    s.walk(at - stop / 2, walk, at + stop / 2, front);
    s.put(blocks, 0, front + deep / 2);
    for (const x of [a + AISLE / 2, b - AISLE / 2]) {
      s.fill("asphalt", x - AISLE / 2, L.lawn, x + AISLE / 2, lawn);
      s.way(x, AISLE / 2);
    }
    s.green();
    return s.at("school", p, r.is(0.5), 0, needs);
  }
  // The lane before the doors, on to the lot beside the school.
  const walk = lawn + AISLE + S.bus;
  const front = walk + L.shopWalk;
  const w = S.side + wide + 5 + L.shedWalk + MODULE + L.side;
  const s = new Draft(r, w, front + deep + r.in(S.side, 25), 15);
  const x0 = -w / 2 + S.side;
  const lot = x0 + wide + 5;
  const rows = lot + L.shedWalk;
  s.put(blocks, x0 + wide / 2, front + deep / 2);
  s.fill("asphalt", x0, lawn, rows + MODULE, lawn + AISLE);
  sideLot(s, lot, needs, L.taken.flats, L.shedWalk, lawn + AISLE);
  const c = x0 + wide / 2;
  s.fill("concrete", c - stop / 2, lawn + AISLE, c + stop / 2, walk, { buses: true });
  s.walk(c - stop / 2, walk, lot, front);
  for (const x of [x0 + AISLE / 2, rows + DEEP + AISLE / 2]) {
    s.fill("asphalt", x - AISLE / 2, L.lawn, x + AISLE / 2, lawn);
    s.way(x, AISLE / 2);
  }
  // (Beyond the last way in the lane goes no farther.)
  s.fill("island", rows + DEEP + AISLE, lawn - L.islandPast, rows + MODULE + L.islandPast, lawn + AISLE);
  s.green();
  return s.at("school", p, r.is(0.5), 0, needs);
}
