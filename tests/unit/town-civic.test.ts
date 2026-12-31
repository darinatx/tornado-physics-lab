/** Spec 24, Slice F: a medium city's schools, hospitals, mall, churches, fire stations and town hall, and the streets behind its corner shops. */
import { beforeAll, describe, expect, test } from "vitest";
import { CITY_LAND, SMALL_TOWN, TILE, USE } from "../../src/config/towns";
import { pathEnd, pathStart } from "../../src/core/terrain/paths";
import { civicOf } from "../../src/sim/towns/civic";
import type { Civic } from "../../src/sim/towns/civic";
import { downtownOf } from "../../src/sim/towns/downtown";
import { planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";
import { siteCorners, sitesMeet } from "../../src/sim/towns/sites";
import type { Site, SiteKind } from "../../src/sim/towns/sites";
import type { TilePlan } from "../../src/sim/towns/tile";
import { layTile } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import { lotVehicles } from "../../src/sim/vehicles";
import { openEnds, walkFaults } from "../harness/lotEnds";
import { carFaults, countOf, siteFaults } from "../harness/lots";

const KIND: Record<Civic, SiteKind> = { school: "school", highSchool: "school", hospital: "hospital", mall: "mall", church: "church", fire: "fire" };
const CIVIC: readonly SiteKind[] = ["school", "hospital", "mall", "church", "fire", "hall"];
const cellAt = (p: TownPlan, x: number, z: number) => Math.floor((z - p.z0) / p.c) * p.n + Math.floor((x - p.x0) / p.c);
/** The piece of land a site stands on (its front line may lie on the edge of two). */
const landOf = (p: TownPlan, s: Site) => cellAt(p, s.x + 15 * Math.sin(s.yaw), s.z + 15 * Math.cos(s.yaw));
const middle = (p: TownPlan, k: number) => ({ x: p.x0 + ((k % p.n) + 0.5) * p.c, z: p.z0 + (Math.floor(k / p.n) + 0.5) * p.c });
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe("Spec 24 — a medium city's schools, hospitals, mall, churches and fire stations", () => {
  const cities: { n: number; p: TownPlan; t: TilePlan; roles: ReadonlyMap<number, Civic>; people: number }[] = [];
  /** All sites of the first city's tiles with any of these, and of its downtown. */
  const tiles: { i: number; j: number; sites: Site[] }[] = [];
  beforeAll(() => {
    for (let n = 1; n <= 20; n++) {
      const p = planTown("medium", n);
      const t = townTiles(p);
      cities.push({ n, p, t, roles: civicOf(p, t), people: p.homes * SMALL_TOWN.people });
    }
    const { p, t, roles } = cities[0]!;
    const tileOf = (k: number) => `${Math.floor((k % p.n) / p.q)},${Math.floor(Math.floor(k / p.n) / p.q)}`;
    for (const s of new Set([...roles.keys(), ...p.cells.filter((k) => p.use[k] === USE.downtown)].map(tileOf))) {
      const [i, j] = s.split(",").map(Number) as [number, number];
      tiles.push({ i, j, sites: t.sitesOf!(i, j) });
    }
  }, 60000);

  test("TOWN-66: a city has as many schools, high schools, hospitals, churches and fire stations as its people need, and one mall, each on land of its kind", () => {
    for (const { n, p, roles, people } of cities) {
      const at = `city ${n}`;
      const count = (...l: Civic[]) => [...roles.values()].filter((v) => l.includes(v)).length;
      const schools = count("school", "highSchool");
      expect(people / schools, at).toBeGreaterThan(2200);
      expect(people / schools, at).toBeLessThan(4000);
      expect(count("highSchool"), at).toBeGreaterThanOrEqual(2);
      expect(people / count("hospital"), at).toBeLessThan(80000);
      expect(count("mall"), at).toBe(1);
      expect(people / count("church"), at).toBeGreaterThan(800);
      expect(people / count("church"), at).toBeLessThan(1000);
      expect(people / count("fire"), at).toBeGreaterThan(10000);
      expect(people / count("fire"), at).toBeLessThan(16000);
      for (const [k, v] of roles) expect({ school: [USE.park], highSchool: [USE.park], hospital: [USE.shops], mall: [USE.shops], church: [USE.shops, USE.open, USE.homes], fire: [USE.shops, USE.open] }[v] as number[], at).toContain(p.use[k]);
      // Every part of the city has a school and a church.
      const homes = p.cells.filter((k) => p.use[k] === USE.homes || p.use[k] === USE.roomy);
      for (const [kinds, far] of [[["school", "highSchool"], 3000], [["church"], 2000]] as const) {
        const own = [...roles].filter(([, v]) => (kinds as readonly Civic[]).includes(v)).map(([k]) => middle(p, k));
        const near = homes.filter((k) => own.some((o) => apart(o, middle(p, k)) < far)).length / homes.length;
        expect(near, `${at}: ${kinds[0]}`).toBeGreaterThan(0.9);
      }
    }
  });

  test("TOWN-66, TOWN-02, TOWN-43, TOWN-44, TOWN-45, TOWN-54, TOWN-55: each stands on its piece of land, whole in its tile, on no other's land, its lot can be used and has as many stalls as the table says; one town hall near downtown", () => {
    const { p, t, roles } = cities[0]!;
    const all = tiles.flatMap((o) => o.sites);
    for (const [k, v] of roles) expect(all.filter((s) => s.kind === KIND[v] && landOf(p, s) === k).length, `${v} on ${k}`).toBe(1);
    const halls = all.filter((s) => s.kind === "hall");
    expect(halls.length).toBe(1);
    expect(apart(halls[0]!, downtownOf(p)!.mid)).toBeLessThan(800);
    for (const { i, j, sites } of tiles)
      sites.forEach((s, k) => {
        if (!CIVIC.includes(s.kind)) return;
        const at = `${s.kind} at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`;
        for (const c of siteCorners(s)) {
          expect([Math.floor((c.x - t.x0) / TILE), Math.floor((c.z - t.z0) / TILE)], at).toEqual([i, j]);
          expect(t.ground!.clear(c.x, c.z), at).toBeGreaterThan(-0.5);
        }
        expect(sites.some((o, m) => m !== k && sitesMeet(s, o)), at).toBe(false);
        expect(countOf([...siteFaults(s), ...openEnds(s), ...walkFaults(s), ...carFaults(s, lotVehicles(3, s))]), at).toEqual({});
      });
  });

  test("TOWN-34, TOWN-35, TOWN-39: behind corner shops a street of their own leaves the road that has no large store, touches no neighborhood's street, and has offices, small courts and small works on both sides, no house", () => {
    let [streets, both, land] = [0, 0, 0];
    const kinds = new Set<string>();
    for (const { n, p, t } of cities.slice(0, 4)) {
      const list = [...new Set(p.cells.filter((k) => p.use[k] === USE.shops).map((k) => `${Math.floor((k % p.n) / p.q)},${Math.floor(Math.floor(k / p.n) / p.q)}`))].slice(0, 7);
      for (const s of list) {
        const [i, j] = s.split(",").map(Number) as [number, number];
        const tile = layTile(t, i, j);
        land += [0, 1, 2, 3].filter((e) => p.use[(j * p.q + (e >> 1)) * p.n + i * p.q + (e % 2)] === USE.shops).length;
        for (const path of t.worksOf!(i, j)) {
          const [a, b] = [pathStart(path), pathEnd(path)];
          const [dx, dz] = [(b.x - a.x) / Math.hypot(b.x - a.x, b.z - a.z), (b.z - a.z) / Math.hypot(b.x - a.x, b.z - a.z)];
          if (p.use[cellAt(p, a.x + 20 * dx, a.z + 20 * dz)] !== USE.shops) continue;
          streets++;
          const at = `city ${n}, tile ${s}`;
          const off = (q: { x: number; z: number }) => dx * (q.z - a.z) - dz * (q.x - a.x);
          const along = (q: { x: number; z: number }) => dx * (q.x - a.x) + dz * (q.z - a.z);
          const long = Math.hypot(b.x - a.x, b.z - a.z);
          for (const e of tile.graph.edges.filter((q) => !q.cls)) for (const q of [e.a, e.b]) if (along(q) > 0 && along(q) < long) expect(Math.abs(off(q)), at).toBeGreaterThan(15);
          for (const h of tile.homes) if (along(h.spec) > 0 && along(h.spec) < long) expect(p.use[cellAt(p, h.spec.x, h.spec.z)] === USE.shops, at).toBe(false);
          const own = tile.sites.filter((q) => Math.abs(off(q)) < 12 && along(q) > 0 && along(q) < long);
          own.forEach((q) => kinds.add(q.kind));
          if (new Set(own.map((q) => Math.sign(off(q)))).size === 2) both++;
        }
      }
    }
    expect(streets / land).toBeGreaterThan(0.7);
    expect(both / streets).toBeGreaterThan(0.75);
    expect(kinds).toEqual(new Set(["office", "court", "shops", "yard"]));
    expect(CITY_LAND.behindShops.behind[0]).toBeGreaterThan(CITY_LAND.deep);
  });
});
