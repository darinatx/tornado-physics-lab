/**
 * Which pieces of a medium city's land have a school, the hospital or the mall (Spec 24, Slice F). Nothing of the plan changes for them: schools stand in parks, whose fields are
 * theirs too, the hospital and the mall on land for shops. From the plan alone.
 */
import type { RoadClassId } from "../../config/roads";
import { CITY_LAND, SMALL_TOWN, USE } from "../../config/towns";
import { FOR, mix } from "./draws";
import type { TownPlan } from "./plan";
import type { TilePlan } from "./tile";

export type Civic = "school" | "highSchool" | "hospital" | "mall";
const C = CITY_LAND.civic;

/** By piece of land. */
export function civicOf(p: TownPlan, t: TilePlan): ReadonlyMap<number, Civic> {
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
  const best = (l: readonly number[], value: (k: number) => number) => l.reduce<number | null>((m, k) => (m === null || value(k) > value(m) ? k : m), null);

  // The hospital by the older parts, on a main road; in a larger city a second one far from it.
  const hospitals: number[] = [];
  for (let k = 0; k < Math.max(1, Math.round(people / C.hospital.people)); k++) {
    const one = best(free(USE.shops, 0.95), (o) => (hospitals.length ? Math.min(...hospitals.map((h) => far(o, at(h)))) : -Math.abs(far(o, mid) - C.hospital.from)) + C.hospital.luck * luck(o, 1));
    if (one === null) break;
    hospitals.push(one);
    out.set(one, "hospital");
  }
  // The mall out along the busiest roads, where land was still free around 1970.
  const wide = free(USE.shops, 1).filter((k) => roads(k).length > 1);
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
  return out;
}
