/**
 * Streets into land for works, and behind the shops on a corner (Spec 24, Slice F): from the quieter of the main roads it lies on straight in to a turning circle, so far from the busier one that
 * sheds with their courts have room along that, and on both sides of the street. In the old parts it runs on to the grid beside it, and shops there have the grid itself. From the plan alone, like every street.
 */
import type { RoadClassId } from "../../config/roads";
import { CITY_LAND, TILE, TOWN_STREETS as T, USE } from "../../config/towns";
import { cutPath, pathAt } from "../../core/terrain/paths";
import type { Path } from "../../core/terrain/paths";
import { civicOf } from "./civic";
import { draws, FOR } from "./draws";
import type { TownPlan } from "./plan";
import { openingsOf } from "./tile";
import type { TilePlan } from "./tile";

type Land = Pick<(typeof CITY_LAND)["works" | "behindShops"], "behind" | "off" | "end" | "clear" | "least">;

/** The busier of two roads has the larger number. */
const BUSY: Partial<Record<RoadClassId, number>> = { arterial: 3, highway: 3, main: 2, collector: 1 };

/** A street into one piece of land: the road it leaves (`way` +1: east or south of that), that piece's place along the road, and how far along it lies at least and at most (m
 *  from the piece's start). */
interface Way {
  alongZ: boolean;
  way: number;
  u: number;
  v: number;
  cell: number;
  lo: number;
  hi: number;
  on: Land;
}

export function worksStreets(p: TownPlan, t: TilePlan, i: number, j: number): Path[] {
  const { q, n, c } = p;
  const ways: Way[] = [];
  for (let k = 0; k < q * q; k++) {
    const [a, b] = [k % q, Math.floor(k / q)];
    const cell = (j * q + b) * n + i * q + a;
    const W: Land | null = p.use[cell] === USE.industry ? CITY_LAND.works : p.use[cell] === USE.shops && p.age[cell] && civicOf(p, t).get(cell) !== "mall" ? CITY_LAND.behindShops : null;
    if (!W) continue;
    // The roads it lies on.
    const sides = ([[true, a === 0, 1], [true, a === q - 1, -1], [false, b === 0, 1], [false, b === q - 1, -1]] as const).flatMap(([alongZ, on, way]) => {
      const [u, v] = alongZ ? [i + (way > 0 ? 0 : 1), j] : [i, j + (way > 0 ? 0 : 1)];
      const cls = on ? t.roadAt(alongZ, u, v) : null;
      return cls ? [{ alongZ, way, u, v, busy: BUSY[cls] ?? 0 }] : [];
    });
    if (!sides.length) continue;
    const from = sides.sort((x, y) => x.busy - y.busy || Number(x.alongZ) - Number(y.alongZ))[0]!;
    const along = sides.find((o) => o.alongZ !== from.alongZ);
    // (Shops on one road only leave it no other.)
    if (!along && W === CITY_LAND.behindShops) continue;
    // Where it leaves its road: so far from the busier one, or in the middle of its land.
    const [lo, hi] = along ? (along.way > 0 ? W.behind : [c - W.behind[1], c - W.behind[0]]) : [c / 2 - W.off, c / 2 + W.off];
    ways.push({ ...from, cell: (from.alongZ ? b : a) * c, lo: lo!, hi: hi!, on: W });
  }
  const [x0, z0] = [p.x0 + i * TILE, p.z0 + j * TILE];
  /** A straight line in from a road, at `at` m along the piece of land's side. */
  const line = (o: Way, at: number, l: number): Path => {
    const s = o.cell + at;
    return [o.alongZ ? { x: x0 + (o.way > 0 ? 0 : TILE), z: z0 + s, h: o.way > 0 ? 0 : Math.PI, k: 0, l } : { x: x0 + s, z: z0 + (o.way > 0 ? 0 : TILE), h: o.way > 0 ? Math.PI / 2 : -Math.PI / 2, k: 0, l }];
  };
  // (In the old parts it goes on from the grid's streets.)
  const slack = t.ageAt(i, j) === 0 ? T.lineOld : 0;
  /** The place for one that leaves all these roads: across from another street, or well away from it. (Both sides of a road draw the same place, and keep to the same streets.) */
  const place = (l: readonly Way[]): number => {
    const { alongZ, cell, lo, hi } = l[0]!;
    const others = l.flatMap((o) => Object.values(openingsOf(t, alongZ, o.u, o.v)).flatMap((d) => d.map((v: number) => v - cell)));
    const want = draws(p.number, FOR.edge, 7, Number(alongZ), l[0]!.u, l[0]!.v, cell > 0 ? 1 : 0).in(lo, hi);
    const places = [want, ...others.filter((d) => d >= lo - slack && d <= hi + slack), ...Array.from({ length: 13 }, (_, e) => lo + ((hi - lo) * e) / 12)].sort((x, y) => Math.abs(x - want) - Math.abs(y - want));
    const free = (d: number) => Math.min(...others.map((o) => (Math.abs(o - d) < 0.5 ? T.opposite : Math.abs(o - d))), T.opposite);
    return places.find((d) => free(d) >= T.opposite) ?? places.reduce((x, y) => (free(y) > free(x) ? y : x));
  };
  /** How far along a line highways leave it room. */
  const clear = (l: Path, most: number, W: Land): number => {
    let far = 0;
    while (far < most && (t.ground?.clear?.(pathAt(l, far + 2).x, pathAt(l, far + 2).z) ?? 1e3) > W.clear) far += 2;
    return Math.min(far, most);
  };
  const out: Path[] = [];
  const done = new Set<Way>();
  for (const o of ways) {
    if (done.has(o)) continue;
    done.add(o);
    // Two whose land lies end to end are one street, from road to road.
    const on = ways.find((v) => v !== o && !done.has(v) && v.alongZ === o.alongZ && v.way === -o.way && v.cell === o.cell && v.lo === o.lo);
    if (on) {
      const l = line(o, place([o, on]), TILE);
      if (clear(l, TILE, o.on) >= TILE) {
        out.push(l);
        done.add(on);
        continue;
      }
    }
    const l = line(o, place([o]), c - o.on.end);
    const far = clear(l, c - o.on.end, o.on);
    if (far >= o.on.least) out.push(cutPath(l, 0, far));
  }
  return out;
}
