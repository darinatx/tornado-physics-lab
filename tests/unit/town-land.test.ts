/** Spec 24, Slice F: apartments, works and mobile home parks of a medium city. */
import { beforeAll, describe, expect, test } from "vitest";
import { HOMES_PER_KM2, TILE, USE } from "../../src/config/towns";
import { streetFace } from "../../src/core/blocks/layout";
import { LOCAL_NORMALS } from "../../src/core/damage/layout";
import { pathEnd, pathStart } from "../../src/core/terrain/paths";
import { planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";
import { TownNames } from "../../src/sim/towns/names";
import { siteCorners, sitesMeet } from "../../src/sim/towns/sites";
import type { Site } from "../../src/sim/towns/sites";
import { layTile } from "../../src/sim/towns/tile";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { townTiles } from "../../src/sim/towns/townTiles";
import { lotVehicles } from "../../src/sim/vehicles";
import { openEnds, walkFaults } from "../harness/lotEnds";
import { carFaults, countOf, siteFaults } from "../harness/lots";

const KINDS = [USE.flats, USE.industry, USE.mobile] as const;
const cellAt = (p: TownPlan, x: number, z: number) => Math.floor((z - p.z0) / p.c) * p.n + Math.floor((x - p.x0) / p.c);
/** The piece of land a site stands on (its front line may lie on the edge of two). */
const landOf = (p: TownPlan, s: Site) => cellAt(p, s.x + 15 * Math.sin(s.yaw), s.z + 15 * Math.cos(s.yaw));

interface Seen {
  n: number;
  p: TownPlan;
  t: TilePlan;
  i: number;
  j: number;
  tile: Tile;
}

describe("Spec 24 — a medium city's apartments, works and mobile home parks", () => {
  const seen: Seen[] = [];
  /** Each piece of land of these kinds in the tiles looked at, with its sites and its houses. */
  const lands: { name: string; use: number; old: boolean; room: number; sites: Site[]; houses: number; own: Seen }[] = [];
  beforeAll(() => {
    for (let n = 1; n <= 5; n++) {
      const p = planTown("medium", n);
      const t = townTiles(p);
      for (const use of KINDS) {
        const tiles = [...new Set(p.cells.filter((k) => p.use[k] === use).map((k) => `${Math.floor((k % p.n) / p.q)},${Math.floor(Math.floor(k / p.n) / p.q)}`))];
        // (Every third tile with works: there are many.)
        for (const s of use === USE.industry ? tiles.filter((_, k) => k % 3 === 0) : tiles) {
          const [i, j] = s.split(",").map(Number) as [number, number];
          if (!seen.some((o) => o.n === n && o.i === i && o.j === j)) seen.push({ n, p, t, i, j, tile: layTile(t, i, j) });
        }
      }
    }
    for (const own of seen) {
      const { n, p, i, j, tile } = own;
      for (let e = 0; e < p.q * p.q; e++) {
        const k = (j * p.q + Math.floor(e / p.q)) * p.n + i * p.q + (e % p.q);
        const use = p.use[k]!;
        if (!(KINDS as readonly number[]).includes(use)) continue;
        lands.push({ name: `city ${n}, tile ${i} ${j}, piece ${e}`, use, old: p.age[k] === 0, room: p.room[k]!, sites: tile.sites.filter((s) => s.kind !== "downtown" && landOf(p, s) === k), houses: tile.homes.filter((h) => cellAt(p, h.spec.x, h.spec.z) === k).length, own });
      }
    }
  }, 60000);

  test("TOWN-35: every piece of land for apartments, mobile homes or works has what it is for; near the middle houses stand among the apartments, elsewhere none", () => {
    for (const use of KINDS) expect(lands.filter((l) => l.use === use).length).toBeGreaterThan(use === USE.industry ? 50 : 15);
    const kinds: Record<number, string[]> = { [USE.flats]: ["court"], [USE.mobile]: ["park"], [USE.industry]: ["shed", "yard"] };
    for (const l of lands) {
      // (One a highway leaves less than half of may have no place for a court or a park.)
      if (l.room > 0.5) expect(l.sites.length, l.name).toBeGreaterThan(0);
      expect(l.sites.filter((s) => !kinds[l.use]!.includes(s.kind)).map((s) => s.kind), l.name).toEqual([]);
      if (l.use === USE.flats && l.old && l.room > 0.9) expect(l.houses, l.name).toBeGreaterThan(5);
      if (l.use !== USE.flats || !l.old) expect(l.houses, l.name).toBe(0);
    }
  });

  test("TOWN-06: as many homes stand on land for apartments and mobile homes as the plan counts", () => {
    for (const use of [USE.flats, USE.mobile] as const) {
      const l = lands.filter((o) => o.use === use);
      const laid = l.reduce((v, o) => v + o.houses + o.sites.reduce((w, s) => w + s.homes, 0), 0);
      const c = l[0]!.own.p.c;
      const planned = l.reduce((v, o) => v + HOMES_PER_KM2[use === USE.flats ? "flats" : "mobile"] * o.room * c * c * 1e-6, 0);
      expect(laid / planned).toBeGreaterThan(0.85);
      expect(laid / planned).toBeLessThan(1.15);
    }
  });

  test("TOWN-45, BLDG-34: about half of the old apartments by themselves are brick of 2 or 3 stories with ordinary windows, their door and cornice toward the street", () => {
    const own = lands.filter((o) => o.use === USE.flats && o.old).flatMap((o) => o.sites).filter((s) => s.blocks.length === 1);
    const brick = own.filter((s) => s.blocks[0]!.type === "oldBrick");
    expect(brick.length / own.length).toBeGreaterThan(0.4);
    expect(brick.length / own.length).toBeLessThan(0.6);
    for (const s of brick) {
      const b = s.blocks[0]!;
      expect(b.plain).toBe(true);
      expect([2, 3]).toContain(b.stories);
      const n = LOCAL_NORMALS[streetFace(b)]!;
      const [x, z] = [n.x * Math.cos(b.yaw) + n.z * Math.sin(b.yaw), n.z * Math.cos(b.yaw) - n.x * Math.sin(b.yaw)];
      // (Out of the lot, against the way it goes back from the street.)
      expect(x * Math.sin(s.yaw) + z * Math.cos(s.yaw)).toBeCloseTo(-1, 5);
    }
  });

  test("TOWN-45: works are large sheds, small works and trucks' yards, and some lots are still empty: buildings cover 8 to 20% of the land", () => {
    const l = lands.filter((o) => o.use === USE.industry && o.room > 0.95);
    const sites = l.flatMap((o) => o.sites);
    const share = (kind: string) => sites.filter((s) => s.kind === kind).length / sites.length;
    expect(share("shed")).toBeGreaterThan(0.15);
    expect(share("yard")).toBeGreaterThan(0.3);
    const cover = sites.reduce((v, s) => v + s.blocks.reduce((w, b) => w + b.width * b.depth, 0), 0) / (l.length * l[0]!.own.p.c ** 2);
    expect(cover).toBeGreaterThan(0.08);
    expect(cover).toBeLessThan(0.2);
  });

  test("TOWN-02, TOWN-43, TOWN-44, TOWN-45, TOWN-54, TOWN-55: each lies whole in its tile and on no other, every lot can be used and has as many stalls as the table says, its cars stand whole in their places", () => {
    for (const { n, i, j, t, p, tile } of seen) {
      const own = tile.sites.filter((s) => s.kind !== "downtown" && (KINDS as readonly number[]).includes(p.use[landOf(p, s)]!));
      own.forEach((s, k) => {
        const at = `city ${n}: ${s.kind} at ${s.x.toFixed(0)}, ${s.z.toFixed(0)}`;
        for (const c of siteCorners(s)) {
          expect([Math.floor((c.x - t.x0) / TILE), Math.floor((c.z - t.z0) / TILE)], at).toEqual([i, j]);
          expect(t.ground!.clear(c.x, c.z), at).toBeGreaterThan(-0.5);
        }
        expect(own.some((o, m) => m > k && sitesMeet(s, o)), at).toBe(false);
        expect(countOf([...siteFaults(s), ...openEnds(s), ...walkFaults(s), ...carFaults(s, lotVehicles(3, s))]), at).toEqual({});
      });
    }
  });

  test("TOWN-39: works' streets leave main roads and touch no neighborhood's street, no home stands on one, and each serves lots on both sides", () => {
    let [streets, through, long, both] = [0, 0, 0, 0];
    for (const { n, i, j, t, p, tile } of seen) {
      // (The others lead behind shops.)
      const works = t.worksOf!(i, j).filter((l) => { const [a, b] = [pathStart(l), pathEnd(l)]; return p.use[cellAt(p, a.x + 0.05 * (b.x - a.x), a.z + 0.05 * (b.z - a.z))] === USE.industry; });
      const rest = tile.graph.edges.filter((e) => !e.cls);
      for (const path of works) {
        streets++;
        const at = `city ${n}, tile ${i} ${j}`;
        const onRoad = (q: { x: number; z: number }) => Math.min(...[q.x - t.x0 - i * TILE, q.x - t.x0 - (i + 1) * TILE, q.z - t.z0 - j * TILE, q.z - t.z0 - (j + 1) * TILE].map(Math.abs)) < 0.05;
        const [a, b] = [pathStart(path), pathEnd(path)];
        expect(onRoad(a), at).toBe(true);
        if (onRoad(b)) through++;
        // No street of a neighborhood within its lots.
        for (let l = 0; l <= 1; l += 0.05) {
          const [x, z] = [a.x + l * (b.x - a.x), a.z + l * (b.z - a.z)];
          expect(p.use[cellAt(p, x + 0.01 * Math.sign(b.x - a.x), z + 0.01 * Math.sign(b.z - a.z))], at).toBe(USE.industry);
          for (const e of rest) for (const q of [e.a, e.b]) expect(Math.hypot(q.x - x, q.z - z), at).toBeGreaterThan(15);
        }
        const side = (s: Site) => Math.sign((b.x - a.x) * (s.z - a.z) - (b.z - a.z) * (s.x - a.x));
        const along = tile.sites.filter((s) => (s.kind === "shed" || s.kind === "yard") && Math.abs((b.x - a.x) * (s.z - a.z) - (b.z - a.z) * (s.x - a.x)) / Math.hypot(b.x - a.x, b.z - a.z) < 12);
        expect(along.length, at).toBeGreaterThan(0);
        if (Math.hypot(b.x - a.x, b.z - a.z) > 300) [long, both] = [long + 1, both + (new Set(along.map(side)).size === 2 ? 1 : 0)];
      }
    }
    expect(streets).toBeGreaterThan(40);
    expect(through).toBeGreaterThan(3);
    // (Beside one in a while a highway takes all of one side.)
    expect(both / long).toBeGreaterThan(0.9);
  });

  test("TOWN-14: no two streets of a city's works or behind its shops share a name, whichever tile is asked", () => {
    const { p, t } = seen[0]!;
    const names = new TownNames(p, t);
    const all: string[] = [];
    for (let j = 0; j < t.nx; j++) for (let i = 0; i < t.nx; i++) {
      const many = t.worksOf!(i, j).length;
      if (many) all.push(...names.streets(i, j).slice(-many).map((s) => s.name));
    }
    expect(all.length).toBeGreaterThan(20);
    expect(new Set(all).size).toBe(all.length);
  });
});
