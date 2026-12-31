/**
 * Which pieces of a medium city's land have a school, a hospital, the mall, a church or a fire station (Spec 24, Slice F). Nothing of the plan changes for them: schools stand in
 * parks, whose fields are theirs too, hospitals and the mall on land for shops, churches among the old blocks' houses, between shops and on open land by the neighborhoods. From the plan alone.
 */
import type { RoadClassId } from "../../config/roads";
import { CITY_LAND, SMALL_TOWN, USE } from "../../config/towns";
import { FOR, mix } from "./draws";
import type { TownPlan } from "./plan";
import type { TilePlan } from "./tile";

export type Civic = "school" | "highSchool" | "hospital" | "mall" | "church" | "fire";
const C = CITY_LAND.civic;

const known = new WeakMap<TownPlan, ReadonlyMap<number, Civic>>();
/** By piece of land. */
export function civicOf(p: TownPlan, t: Pick<TilePlan, "roadAt">): ReadonlyMap<number, Civic> {
  let map = known.get(p);
  if (!map) known.set(p, (map = choose(p, t)));
  return map;
}
function choose(p: TownPlan, t: Pick<TilePlan, "roadAt">): ReadonlyMap<number, Civic> {
  const out = new Map<number, Civic>();
  if (p.type !== "medium") return out;
  const people = p.homes * SMALL_TOWN.people;
  const mid = p.centers.find((c) => c.main)!;
  const at = (k: number) => ({ x: p.x0 + ((k % p.n) + 0.5) * p.c, z: p.z0 + (Math.floor(k / p.n) + 0.5) * p.c });
  const far = (k: number, o: { x: number; z: number }) => Math.hypot(at(k).x - o.x, at(k).z - o.z);
  const luck = (k: number, no: number) => mix(p.number, FOR.use, 40, no, k % p.n, Math.floor(k / p.n)) / 2 ** 32;
  /** The main roads it lies on. */
  const roads = (k: number): RoadClassId[] => {
    const [i, j, a, b] = [Math.floor((k % p.n) / p.q), Math.floor(Math.floor(k / p.n) / p.q), (k % p.n) % p.q, Math.floor(k / p.n) % p.q];
    const l = [a === 0 && t.roadAt(true, i, j), a === p.q - 1 && t.roadAt(true, i + 1, j), b === 0 && t.roadAt(false, i, j), b === p.q - 1 && t.roadAt(false, i, j + 1)];
    return l.filter((c): c is RoadClassId => !!c);
  };
  const free = (use: number, room: number) => p.cells.filter((k) => p.use[k] === use && p.room[k]! >= room && roads(k).length && !out.has(k));
  // (On the old blocks' land the grid runs on through it: no room there for a hospital or a mall.)
  const whole = (room: number) => free(USE.shops, room).filter((k) => p.age[k]);
  const best = (l: readonly number[], value: (k: number) => number) => l.reduce<number | null>((m, k) => (m === null || value(k) > value(m) ? k : m), null);

  // The hospital by the older parts, on a main road; in a larger city a second one, out in the newer ones.
  const hospitals: number[] = [];
  for (let k = 0; k < Math.max(1, Math.round(people / C.hospital.people)); k++) {
    const one = best(whole(0.95), (o) => -Math.abs(hospitals.length ? Math.min(...hospitals.map((h) => far(o, at(h)))) - C.hospital.apart : far(o, mid) - C.hospital.from) + C.hospital.luck * luck(o, 1));
    if (one === null) break;
    hospitals.push(one);
    out.set(one, "hospital");
  }
  // The mall out along the busiest roads, where land was still free around 1970.
  const wide = whole(1).filter((k) => roads(k).length > 1);
  const mall = best(wide, (k) => p.age[k]! + (roads(k).includes("highway") ? 1.5 : 0) + 0.5 * roads(k).filter((c) => c === "arterial").length + 0.8 * luck(k, 2));
  if (mall !== null) out.set(mall, "mall");

  // Schools: one after another in the park farthest from those there are, so that every part of the city has one.
  const schools: number[] = [];
  const many = Math.round(people / C.schools.people);
  const parks = free(USE.park, C.schools.room);
  while (schools.length < Math.min(many, parks.length)) {
    const one = best(parks.filter((k) => !out.has(k)), (k) => (schools.length ? Math.min(...schools.map((o) => far(k, at(o)))) : -far(k, mid)) + C.schools.luck * luck(k, 3))!;
    schools.push(one);
    out.set(one, "school");
  }
  // High schools on whole pieces, as far apart as they can be.
  const high: number[] = [];
  for (let k = 0; k < Math.max(1, Math.round(schools.length * C.schools.high)); k++) {
    const one = best(schools.filter((o) => p.room[o]! === 1 && out.get(o) === "school"), (o) => (high.length ? Math.min(...high.map((h) => far(o, at(h)))) : -Math.abs(far(o, mid) - C.schools.first)) + C.schools.luck * luck(o, 4));
    if (one === null) break;
    high.push(one);
    out.set(one, "highSchool");
  }

  // Fire stations and churches, each kind one after another as far from those there are as can be: on land for shops that has a second road, on open land beside homes, and churches on
  // corners of the old blocks too.
  const byHomes = (k: number) => [k - 1, k + 1, k - p.n, k + p.n].some((o) => p.use[o] === USE.homes || p.use[o] === USE.roomy);
  const spread = (kind: Civic, no: number, many: number, from: readonly number[], first: number, chance: number) => {
    const have: number[] = [];
    const near = new Map(from.map((k) => [k, Infinity]));
    while (have.length < many) {
      const one = best(from.filter((k) => !out.has(k)), (k) => (have.length ? near.get(k)! : -Math.abs(far(k, mid) - first)) + chance * luck(k, no));
      if (one === null) break;
      have.push(one);
      out.set(one, kind);
      for (const k of from) near.set(k, Math.min(near.get(k)!, far(k, at(one))));
    }
  };
  const roadside = [...free(USE.shops, 0.8).filter((k) => roads(k).length > 1), ...free(USE.open, 0.8).filter(byHomes)];
  spread("fire", 5, Math.round(people / C.fire.people), roadside, C.fire.first, C.fire.luck);
  spread("church", 6, Math.round(people / C.churches.people), [...roadside, ...p.cells.filter((k) => p.age[k] === 0 && p.use[k] === USE.homes)], 0, C.churches.luck);
  return out;
}
