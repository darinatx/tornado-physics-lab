/** Spec 24, Names; Spec 16, Street names. */
import { describe, expect, test } from "vitest";
import { ROAD_NAMES as R, TOWN_NAMES } from "../../src/config/names";
import type { TownType } from "../../src/config/towns";
import { nearestOnPath, pathEnd, pathStart } from "../../src/core/terrain/paths";
import type { Path } from "../../src/core/terrain/paths";
import { placeText } from "../../src/sim/report/format";
import { roadsNear } from "../../src/sim/report/places";
import type { PlaceRecord } from "../../src/sim/report/places";
import { layHighways } from "../../src/sim/towns/highways";
import { highwayName, ordinal, townNamed, TownNames, townsNamed } from "../../src/sim/towns/names";
import type { NamedRoad } from "../../src/sim/towns/names";
import { planTown } from "../../src/sim/towns/plan";
import { tileStreets } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";

/** About how far a town of each type reaches from its middle (m). */
const REACH: Record<TownType, number> = { rural: 300, small: 900, medium: 6000, large: 15500, major: 27000 };
const namesOf = (type: TownType, no: number) => {
  const p = planTown(type, no);
  return new TownNames(p, townTiles(p));
};
/** Names that two different roads have. Pieces of one road lie on one line; a highway's are told by its number, which no other has. */
function twice(roads: readonly NamedRoad[]): string[] {
  const by = new Map<string, Path[]>();
  for (const r of roads) if (!/^(US Highway|Interstate) /.test(r.name)) by.set(r.name, [...(by.get(r.name) ?? []), r.path]);
  const line = (p: Path) => {
    const [a, b] = [pathStart(p), pathEnd(p)];
    return Math.abs(a.x - b.x) < 0.5 ? `x ${Math.round(a.x / 10)}` : Math.abs(a.z - b.z) < 0.5 ? `z ${Math.round(a.z / 10)}` : null;
  };
  return [...by].flatMap(([name, [first, ...rest]]) => (rest.every((p) => line(p) !== null && line(p) === line(first!)) ? [] : [name]));
}
/** The tiles of a town that have streets, and those round them. */
const tilesOf = (n: TownNames) => {
  const out: [number, number][] = [];
  for (let j = 1; j < n.t.nx - 1; j++) for (let i = 1; i < n.t.nx - 1; i++) if ([-1, 0, 1].some((a) => [-1, 0, 1].some((b) => n.t.ageAt(i + a, j + b) !== null))) out.push([i, j]);
  return out;
};
const unique = (l: readonly NamedRoad[]) => [...new Map(l.map((r) => [`${r.name} ${JSON.stringify(r.path)}`, r])).values()];

describe("Spec 24 — names", () => {
  test("TOWN-14: no word is on two lists, no town is called like a place that a tornado made known, and no highway has a real one's number", () => {
    const all = [...R.main, ...R.grid, ...R.themes.flat()];
    expect(all.filter((w, k) => all.indexOf(w) !== k)).toEqual([]);
    for (const t of R.themes) expect(t.length * R.second.length).toBeGreaterThanOrEqual(R.perTile * 8);
    for (const known of ["Greenfield", "Moore", "Parkersburg"]) expect(TOWN_NAMES.never).toContain(known);
    expect(townNamed("Oak", "field")).toBeNull();
    expect(townNamed("Lark", "field")).toBe("Larkfield");
    for (const b of TOWN_NAMES.begin) expect(TOWN_NAMES.end.filter((e) => townNamed(b, e)).length, b).toBeGreaterThan(6);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(ordinal).join(" ")).toBe("1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 103rd 111th");
    for (const [type, many] of [["rural", 100], ["small", 100], ["medium", 100], ["large", 100], ["major", 50]] as const)
      for (let no = 1; no <= many; no++) {
        const { highways, centers } = layHighways(type, no, REACH[type]);
        const towns = townsNamed(type, no, centers.length);
        expect(new Set(towns).size, `${type} ${no}: ${towns.join()}`).toBe(centers.length);
        for (const h of highways) expect((h.kind === "freeway" ? R.interstates : (R.usHighways as readonly number[])).includes(h.no as never), `${type} ${no}: ${highwayName(h)}`).toBe(false);
        expect(new Set(highways.map(highwayName)).size).toBe(highways.length);
      }
  });

  test("TOWN-14: a name given twice is found out", () => {
    const n = namesOf("small", 1);
    const l = unique(tilesOf(n).flatMap(([i, j]) => n.roads(i, j)));
    expect(twice(l)).toEqual([]);
    const [a, b] = [l.find((r) => r.name.endsWith("Circle"))!, l.find((r) => r.name.endsWith("Lane"))!];
    expect(twice(l.map((r) => (r === a ? { ...a, name: b.name } : r)))).toEqual([b.name]);
    const main = l.filter((r) => r.name.endsWith("Road"));
    const other = main.find((r) => r.name !== main[0]!.name)!;
    expect(twice(l.map((r) => (r === other ? { ...r, name: main[0]!.name } : r)))).toContain(main[0]!.name);
  });

  test("TOWN-14: in 20 small towns and 20 rural maps every road has a name and no two share one", () => {
    let roads = 0;
    for (const type of ["small", "rural"] as const)
      for (let no = 1; no <= 20; no++) {
        const n = namesOf(type, no);
        const all: NamedRoad[] = [];
        for (const [i, j] of tilesOf(n)) {
          const here = n.roads(i, j);
          expect(n.streets(i, j).length, `${type} ${no}, tile ${i}, ${j}`).toBe(n.t.ageAt(i, j) === null ? 0 : tileStreets(n.t, i, j).streets().length);
          expect(here.every((r) => r.name.trim().length > 4)).toBe(true);
          all.push(...here);
        }
        const l = unique(all);
        expect(twice(l), `${type} ${no}`).toEqual([]);
        if (type === "small") expect(new Set(l.filter((r) => r.name === "Main Street").map((r) => pathStart(r.path).h)).size, `small ${no}`).toBe(1);
        roads += l.length;
      }
    expect(roads).toBeGreaterThan(2500);
  });

  test("TOWN-14: no two streets of a medium city's one town share a name, nor any two main roads or towns of a metro", () => {
    // (Every fifth tile of the city, and all of the lines of its main roads.)
    const n = namesOf("medium", 1);
    expect(twice(unique(tilesOf(n).filter((_, k) => k % 5 === 0).flatMap(([i, j]) => n.roads(i, j))))).toEqual([]);
    for (const [type, many] of [["large", 3], ["major", 1]] as const)
      for (let no = 1; no <= many; no++) {
        const m = namesOf(type, no);
        expect(new Set(m.towns).size, `${type} ${no}`).toBe(m.towns.length);
        const lines = new Map<string, string>();
        for (let j = 0; j < m.t.nx; j++)
          for (let i = 0; i < m.t.nx; i++)
            for (const alongZ of [true, false]) {
              const name = m.road(alongZ, i, j);
              if (!name || /^(Main|US|Interstate)/.test(name)) continue;
              const line = `${alongZ} ${alongZ ? i : j}`;
              expect(lines.get(name) ?? line, `${type} ${no}: ${name}`).toBe(line);
              lines.set(name, line);
            }
        expect(lines.size).toBeGreaterThan(100);
      }
  });

  test("TOWN-01, TOWN-14, TOWN-21: a tile's names are the same whatever was named before it; another town has others", () => {
    const [a, b] = [namesOf("small", 3), namesOf("small", 3)];
    const l = tilesOf(a);
    const say = (n: TownNames, order: [number, number][]) => new Map(order.map(([i, j]) => [`${i} ${j}`, n.roads(i, j).map((r) => r.name).join()]));
    const [u, v] = [say(a, l), say(b, [...l].reverse())];
    for (const [k, names] of u) expect(v.get(k)).toBe(names);
    expect(b.town).toBe(a.town);
    expect(new Set(Array.from({ length: 20 }, (_, k) => namesOf("small", k + 1).town)).size).toBeGreaterThan(17);
  });
});

describe("Spec 16 — street names", () => {
  const line = (name: string, x: number, z: number, h: number, l: number): NamedRoad => ({ name, path: [{ x, z, h, k: 0, l }] });
  // Two streets that cross at (100, 0), one that ends on the first at (300, 0), a road far to the south.
  const place: PlaceRecord = {
    id: "small:1",
    town: "Larkfield",
    people: 3000,
    roads: [line("Oak Street", -400, 0, 0, 800), line("3rd Avenue", 100, -400, Math.PI / 2, 800), line("5th Avenue", 300, 6, Math.PI / 2, 300), line("County Road 12", -4000, 1500, 0, 8000)],
  };
  const near = (x: number, z: number) => roadsNear(place, x, z, (m) => `${Math.round(m)} m`);

  test("REP-31: a place is named by the road nearest to it and the nearest one that meets that road", () => {
    expect(near(110, 20)).toBe("near 3rd Avenue and Oak Street");
    expect(near(120, 10)).toBe("near Oak Street and 3rd Avenue");
    expect(near(290, -12)).toBe("near Oak Street and 5th Avenue");
    // Nothing meets it near by; no road is near; none is anywhere near.
    expect(near(-300, 10)).toBe("near Oak Street");
    expect(near(-300, 900)).toBe("600 m N of County Road 12");
    expect(near(-300, 2100)).toBe("600 m S of County Road 12");
    expect(near(700, 0)).toBe("300 m E of Oak Street");
    expect(near(0, 9000)).toBeNull();
    expect(roadsNear(undefined, 0, 0, String)).toBeNull();
    expect(placeText({ distance: 1200, compass: "WSW", roads: near(120, 10) })).toBe("near Oak Street and 3rd Avenue, 1.2 km (0.7 mi) WSW of the town center");
    expect(placeText({ distance: 1200, compass: "WSW" })).toBe("1.2 km (0.7 mi) WSW of the town center");
  });

  test("REP-31: what it says is so, at places all over a small town", () => {
    const n = namesOf("small", 1);
    const l = unique(tilesOf(n).flatMap(([i, j]) => n.roads(i, j)));
    const p: PlaceRecord = { id: "small:1", town: n.town, people: n.people, roads: l };
    const c = n.p.centers.find((o) => o.main)!;
    let both = 0;
    for (let k = 0; k < 200; k++) {
      const [x, z] = [c.x + ((k * 137) % 1600) - 800, c.z + ((k * 211) % 1600) - 800];
      const text = roadsNear(p, x, z, String)!;
      const least = Math.min(...l.map((r) => nearestOnPath(r.path, x, z).d));
      const names = /^near (.*?)(?: and (.*))?$/.exec(text);
      if (!names) continue;
      expect(Math.min(...l.filter((r) => r.name === names[1]).map((r) => nearestOnPath(r.path, x, z).d))).toBeCloseTo(least, 6);
      if (names[2]) both++;
    }
    expect(both).toBeGreaterThan(120);

  });
});
