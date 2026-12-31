/** High schools, the hospital and the mall of a city (Spec 24, Slice F), each with a lot of its own. X along the road, Z back from it. */
import { CITY_LAND, LOTS } from "../../config/towns";
import { VEHICLES } from "../../config/vehicles";
import { footprint } from "../../core/blocks/layout";
import type { BlockSpec } from "../../core/blocks/types";
import type { Draws } from "./draws";
import { AISLE, DEEP, Draft, FACE, MODULE, STALL } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

const [L, C] = [LOTS, CITY_LAND.civic];
const PATH = 2 * L.pathHalf;
/** All its stories' floor (m²). */
const floorOf = (blocks: readonly BlockSpec[]): number => blocks.filter((b) => b.elevation === undefined).reduce((t, b) => t + b.width * b.depth * (b.stories ?? 1), 0);

/** So many double rows away from the road, from `a` to `b`, between a lane along their front and one along their back; the lot ends at its outer rows. */
const field = (x0: number, modules: number, a: number, b: number, taken: readonly [number, number], walk: boolean) => (s: Draft) => {
  for (let k = 0; k <= modules; k++) {
    const outer = k === 0 ? -1 : k === modules ? 1 : 0;
    // (Its outer rows' islands close the lanes' ends; at the building's side the front lane goes on.)
    const reach = [outer > 0 ? a - AISLE - L.islandPast : a - L.islandPast, outer ? b + AISLE + L.islandPast : b + L.islandPast] as const;
    s.rows(false, a, b, x0 + k * MODULE - (outer * DEEP) / 2, outer, taken, { reach, lawn: !(walk && outer < 0) });
  }
};

/** A building with its lot beside it: a lane from one way in past its doors and on into the lot, whose rows lead away from the road. */
function besideLot(r: Draws, p: Place, kind: "highSchool" | "hospital", O: { rate: number; lawn: readonly [number, number]; taken: readonly [number, number]; most: number; long: number }): Site {
  const S = L.school;
  const { blocks, wide, deep } = new Draft(r, 1, 1, 15).make(kind, p.id, FACE.road);
  const needs = Math.round(floorOf(blocks) * O.rate);
  const lawn = r.in(...O.lawn);
  const buses = kind === "highSchool";
  const stop = S.buses * (VEHICLES.bus.length + 1.5);
  const a = lawn + AISLE;
  const walk = a + (buses ? S.bus : 0);
  const front = walk + L.shopWalk;
  // As many rows and as long as come nearest to what it needs, no longer than its land is deep.
  let [modules, end, off] = [2, a, Infinity];
  for (let m = 2; m <= O.most; m++)
    for (let v = 8 * STALL; v <= O.long - a - AISLE - L.side; v += STALL / 2) {
      const miss = Math.abs(new Draft(r, 1, 1, 14).count(field(0, m, a, a + v, O.taken, true)) - needs) + 0.02 * Math.abs(a + v + AISLE - front - deep);
      if (miss < off) [modules, end, off] = [m, a + v, miss];
    }
  const w = S.side + wide + 5 + PATH + modules * MODULE + L.side;
  const s = new Draft(r, w, Math.max(front + deep, end + AISLE) + r.in(S.side, 18), 14);
  const x0 = -w / 2 + S.side;
  const lot = x0 + wide + 5;
  const rows = lot + PATH;
  const far = rows + modules * MODULE;
  s.put(blocks, x0 + wide / 2, front + deep / 2);
  s.fill("asphalt", x0, lawn, far, a);
  s.fill("asphalt", rows, a, far, end + AISLE);
  field(rows, modules, a, end, O.taken, true)(s);
  s.heads(lot, a, rows, end);
  const c = x0 + wide / 2;
  if (buses) s.fill("concrete", c - stop / 2, a, c + stop / 2, walk, { buses: true });
  // Doors in the middle of each part that stands at the walk; a path to one that stands back from it.
  const doors = s.blocks.filter((b) => b.elevation === undefined).flatMap((b) => {
    const f = footprint([b]);
    return f.z0 < front + C.back ? [{ ...s.door((f.x0 + f.x1) / 2, f.z0, true), z0: f.z0 }] : [];
  });
  for (const d of doors) if (d.z0 > front + 0.1) s.walk(d.x - L.pathHalf, front, d.x + L.pathHalf, d.z0);
  s.walk(Math.min(...doors.map((d) => d.x - (d.z0 > front + 0.1 ? L.pathHalf : 2)), buses ? c - stop / 2 : Infinity), walk, lot, front);
  for (const x of [x0 + AISLE / 2, rows + DEEP + AISLE / 2 + (modules > 3 ? r.int(0, modules - 1) * MODULE : 0)]) {
    s.fill("asphalt", x - AISLE / 2, L.lawn, x + AISLE / 2, lawn);
    s.way(x, AISLE / 2);
  }
  s.green();
  return s.at(kind === "highSchool" ? "school" : "hospital", p, r.is(0.5), 0, needs);
}
export const highSchoolSite = (r: Draws, p: Place): Site => besideLot(r, p, "highSchool", { rate: C.schools.rate, lawn: L.school.lawn, taken: L.taken.flats, most: 4, long: C.schools.deep });
export const hospitalSite = (r: Draws, p: Place): Site => besideLot(r, p, "hospital", { rate: C.hospital.rate, lawn: C.hospital.lawn, taken: L.taken.shops, most: 7, long: C.hospital.deep });

interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
const wider = (b: Rect, by: number): Rect => ({ x0: b.x0 - by, x1: b.x1 + by, z0: b.z0 - by, z1: b.z1 + by });
/** What lies in one of `from` and in none of `out`, as few boxes side by side. */
function less(from: readonly Rect[], out: readonly Rect[]): Rect[] {
  const edges = (of: (b: Rect) => number[]) => [...new Set([...from, ...out].flatMap(of))].sort((u, v) => u - v);
  const [xs, zs] = [edges((b) => [b.x0, b.x1]), edges((b) => [b.z0, b.z1])];
  const done: Rect[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    const [z0, z1] = [zs[j]!, zs[j + 1]!];
    let own: Rect | null = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      const [x, z] = [(xs[i]! + xs[i + 1]!) / 2, (z0 + z1) / 2];
      const has = (l: readonly Rect[]) => l.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
      if (!has(from) || has(out)) own = null;
      else if (own) own.x1 = xs[i + 1]!;
      else done.push((own = { x0: xs[i]!, x1: xs[i + 1]!, z0, z1 }));
    }
    // (One right on top of its like goes with it.)
    for (const b of done.filter((o) => o.z0 === z0)) {
      const on = done.find((o) => o.z1 === z0 && o.x0 === b.x0 && o.x1 === b.x1);
      if (on) (on.z1 = b.z1), done.splice(done.indexOf(b), 1);
    }
  }
  return done;
}

/** The mall in the middle of its lot: rows away from the road on all sides of it, up to a lane along its walls. `wide`, `long`: its land. */
export function mallSite(r: Draws, p: Place, wide: number, long: number): Site {
  const mall = new Draft(r, 1, 1, 16).make("mall", p.id, FACE.road);
  const needs = Math.round(floorOf(mall.blocks) * C.mall.rate);
  const boxes = (z: number): Rect[] => mall.blocks.map((b) => footprint([{ ...b, z: b.z + z }]));
  /** Rows between a lane along the lot's front and one along its back, broken off where a wall is near. */
  const rows = (n: number, end: number) => (s: Draft) => {
    const x0 = (-n * MODULE) / 2;
    const [a, b] = [L.lawn + AISLE, end - AISLE];
    const near = boxes((L.lawn + end) / 2).map((o) => wider(o, L.walkway + AISLE));
    for (let k = 0; k <= n; k++) {
      const outer = k === 0 ? -1 : k === n ? 1 : 0;
      const x = x0 + k * MODULE;
      const [u, v] = [x - (outer < 0 ? 0 : DEEP), x + (outer > 0 ? 0 : DEEP)];
      const cuts = near.filter((o) => o.x0 < v && o.x1 > u).map((o): [number, number] => [o.z0, o.z1]);
      // (A long row has a lane across its middle; the outer ones close the lot.)
      if (!cuts.length && !outer) cuts.push([(a + b - AISLE) / 2, (a + b + AISLE) / 2]);
      cuts.sort((o, q) => o[0] - q[0]);
      let from = a;
      for (const [lo, hi] of [...cuts, [b, b] as const]) {
        if (lo - from > 3 * STALL + 2 * L.island) s.rows(false, from, lo, x - (outer * DEEP) / 2, outer, L.taken.shops, { reach: [from === a && outer ? L.lawn - L.islandPast : from - L.islandPast, lo === b && outer ? end + L.islandPast : lo + L.islandPast] });
        from = Math.max(from, hi);
      }
    }
  };
  let [n, end, off] = [0, 0, Infinity];
  for (let m = Math.floor((wide - 2 * L.side) / MODULE); m * MODULE >= mall.wide + 2 * (L.walkway + AISLE + DEEP); m--)
    for (let e = long - L.side; e - L.lawn >= mall.deep + 2 * (L.walkway + 2 * AISLE); e -= 2 * STALL) {
      const miss = Math.abs(new Draft(r, 1, 1, 16).count(rows(m, e)) - needs) + 0.2 * Math.abs(m * MODULE - e);
      if (miss < off) [n, end, off] = [m, e, miss];
    }
  if (!n) throw new Error("no room for a mall");
  const s = new Draft(r, n * MODULE + 2 * L.side, end + L.side, 16);
  const x0 = (-n * MODULE) / 2;
  const mid = (L.lawn + end) / 2;
  const walls = boxes(mid);
  const walks = walls.map((o) => wider(o, L.walkway));
  s.put(mall.blocks, 0, mid);
  for (const o of less([{ x0, x1: -x0, z0: L.lawn, z1: end }], walks)) s.fill("asphalt", o.x0, o.z0, o.x1, o.z1);
  rows(n, end)(s);
  for (const o of less(walks, walls)) s.walk(o.x0, o.z0, o.x1, o.z1);
  // Doors at the ends of its four arms.
  for (const [x, z] of [[0, mid - mall.deep / 2], [0, mid + mall.deep / 2], [-mall.wide / 2, mid], [mall.wide / 2, mid]] as const) s.door(x, z, true);
  // Ways in by the aisles at its sides, and where there is room by one between them.
  const aisle = (k: number) => x0 + DEEP + AISLE / 2 + k * MODULE;
  const [first, last] = [r.int(1, 2), n - 1 - r.int(1, 2)];
  const ways = [first, last];
  const between = Math.round((first + last) / 2) + r.int(-1, 1);
  if (Math.min(between - first, last - between) * MODULE >= L.waysApart) ways.push(between);
  for (const k of ways) s.way(aisle(k));
  s.green();
  return s.at("mall", p, r.is(0.5), 0, needs);
}
