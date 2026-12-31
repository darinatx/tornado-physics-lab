/** Spec 24, Slice F: shops on a medium city's old blocks, streets that end beside others, and the playing fields at its schools. */
import { beforeAll, describe, expect, test } from "vitest";
import { GROUND, GROUND_N } from "../../src/config/groundKinds";
import { CITY_LAND, TILE, USE } from "../../src/config/towns";
import { nearestOnPath } from "../../src/core/terrain/paths";
import { onRoadLot, onRoadStall, roadNet, roadShare, roadSurface } from "../../src/core/terrain/roads";
import type { Pad } from "../../src/core/terrain/roads";
import { ballFields } from "../../src/sim/towns/ballFields";
import { civicOf } from "../../src/sim/towns/civic";
import { draws } from "../../src/sim/towns/draws";
import { planTown } from "../../src/sim/towns/plan";
import type { TownPlan } from "../../src/sim/towns/plan";
import { fromSite } from "../../src/sim/towns/sites";
import { layTile } from "../../src/sim/towns/tile";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { kindOf } from "../../src/sim/towns/tileGround";
import { townTiles } from "../../src/sim/towns/townTiles";

const cellAt = (p: TownPlan, x: number, z: number) => Math.floor((z - p.z0) / p.c) * p.n + Math.floor((x - p.x0) / p.c);
const landOf = (p: TownPlan, s: { x: number; z: number; yaw: number }) => cellAt(p, s.x + 15 * Math.sin(s.yaw), s.z + 15 * Math.cos(s.yaw));
const F = CITY_LAND.fields;

describe("Spec 24 — a medium city's old shops and its schools' playing fields", () => {
  const cities: { n: number; p: TownPlan; t: TilePlan }[] = [];
  const laid = new Map<string, Tile>();
  const tileOf = ({ n, p, t }: (typeof cities)[number], k: number): Tile => {
    const [i, j] = [Math.floor((k % p.n) / p.q), Math.floor(Math.floor(k / p.n) / p.q)];
    const key = `${n},${i},${j}`;
    let tile = laid.get(key);
    if (!tile) laid.set(key, (tile = layTile(t, i, j)));
    return tile;
  };
  beforeAll(() => {
    for (const n of [1, 2, 5]) {
      const p = planTown("medium", n);
      cities.push({ n, p, t: townTiles(p) });
    }
  });

  test("TOWN-34, TOWN-35: on the old blocks the grid's streets run on through land for shops, and offices and shops fill its blocks: no apartments, no works, no house", () => {
    let whole = 0;
    for (const city of cities)
      for (const k of city.p.cells) {
        const { n, p, t } = city;
        if (p.use[k] !== USE.shops || p.age[k]) continue;
        const tile = tileOf(city, k);
        const at = `city ${n}, piece ${k}`;
        const [x0, z0] = [p.x0 + (k % p.n) * p.c, p.z0 + Math.floor(k / p.n) * p.c];
        const own = tile.sites.filter((s) => landOf(p, s) === k);
        expect(own.filter((s) => !["shops", "office", "church", "fire"].includes(s.kind)).map((s) => s.kind), at).toEqual([]);
        expect(tile.homes.filter((h) => cellAt(p, h.spec.x, h.spec.z) === k).length, at).toBe(0);
        // (Highways take a part of some.)
        const clear = [0.1, 0.3, 0.5, 0.7, 0.9].every((u) => [0.1, 0.3, 0.5, 0.7, 0.9].every((v) => t.ground!.clear(x0 + u * p.c, z0 + v * p.c) > 40));
        if (!clear) continue;
        whole++;
        const inside = tile.graph.edges.filter((e) => !e.cls && [e.a, e.b].every((q) => q.x > x0 - 1 && q.x < x0 + p.c + 1 && q.z > z0 - 1 && q.z < z0 + p.c + 1));
        for (const along of [true, false]) expect(inside.filter((e) => (Math.abs(e.a.x - e.b.x) > Math.abs(e.a.z - e.b.z)) === along).length, at).toBeGreaterThan(3);
        expect(own.reduce((v, s) => v + s.w * s.d, 0) / p.c ** 2, at).toBeGreaterThan(0.42);
      }
    expect(whole).toBeGreaterThan(8);
  });

  test("TOWN-38, TOWN-39: no turning circle lies right beside another street: into works on the old blocks' side a street runs on to the grid and meets it", () => {
    let [circles, joined] = [0, 0];
    for (const city of cities) {
      const { n, p } = city;
      const land = p.cells.filter((k) => (p.use[k] === USE.industry || p.use[k] === USE.shops) && (p.age[k] === 0 || k % 5 === 0));
      for (const { i, j, graph } of new Set(land.map((k) => tileOf(city, k)))) {
        const works = graph.edges.filter((e) => e.cls);
        for (const e of works)
          for (const q of [e.a, e.b]) {
            if (q.circle) {
              circles++;
              const near = Math.min(...graph.edges.filter((o) => o !== e && o.a !== e.a && o.b !== e.a && o.a !== e.b && o.b !== e.b).map((o) => nearestOnPath(o.path, q.x, q.z).d));
              expect(near, `city ${n}, tile ${i} ${j}`).toBeGreaterThan(60);
            } else if (!q.road) {
              joined++;
              expect(q.edges.filter((o) => !o.cls).length, `city ${n}, tile ${i} ${j}`).toBeGreaterThanOrEqual(2);
              for (const o of q.edges) expect(nearestOnPath(o.path, q.x, q.z).d).toBeLessThan(0.05);
            }
          }
      }
    }
    expect(circles).toBeGreaterThan(20);
    expect(joined).toBeGreaterThan(5);
  });

  test("TOWN-67: every school has its fields on its own park, whole, apart from each other, from its lot, the streets and highways' land, on mowed grass with no tree", () => {
    for (const city of cities) {
      const { n, p, t } = city;
      let [schools, full, far] = [0, 0, 0];
      for (const [k, role] of civicOf(p, t)) {
        if (role !== "school" && role !== "highSchool") continue;
        schools++;
        const at = `city ${n}, ${role} on ${k}`;
        const tile = tileOf(city, k);
        const own = tile.fields.filter((f) => cellAt(p, (f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2) === k);
        const wanted = role === "highSchool" ? F.high : F.other;
        if (own.length === wanted.length) full++;
        for (const [m, f] of own.entries()) {
          expect(wanted, at).toContain(f.kind);
          const school = tile.sites.find((s) => s.kind === "school" && landOf(p, s) === k)!;
          far = Math.max(far, fromSite(school, (f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2));
          for (const x of [f.x0, (f.x0 + f.x1) / 2, f.x1])
            for (const z of [f.z0, (f.z0 + f.z1) / 2, f.z1]) {
              expect(cellAt(p, x, z), at).toBe(k);
              expect(t.ground!.clear(x, z), at).toBeGreaterThan(0);
              for (const s of tile.sites) expect(fromSite(s, x, z), at).toBeGreaterThan(0);
              for (const e of tile.graph.edges) expect(nearestOnPath(e.path, x, z).d, at).toBeGreaterThan(8);
            }
          for (const o of own.slice(m + 1)) expect(Math.max(o.x0 - f.x1, f.x0 - o.x1, o.z0 - f.z1, f.z0 - o.z1), at).toBeGreaterThan(5);
          for (const q of tile.trees) expect(q.x > f.x0 && q.x < f.x1 && q.z > f.z0 && q.z < f.z1, at).toBe(false);
          const mid = [(f.x0 + f.x1) / 2 - t.x0 - tile.i * TILE, (f.z0 + f.z1) / 2 - t.z0 - tile.j * TILE].map((v) => Math.floor((v / TILE) * GROUND_N)) as [number, number];
          expect(kindOf(tile.ground![mid[1] * GROUND_N + mid[0]]!), at).toBe(GROUND.mowed);
        }
      }
      expect(full / schools, `city ${n}`).toBeGreaterThan(0.85);
      expect(far, `city ${n}`).toBeLessThan(250);
    }
  });

  test("TOWN-67: a field has the sizes of the rules, whichever way it is turned: football 120 by 53 1/3 yards in a 400 m track, 90 and 60 ft between bases", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const fields = ballFields(F.high, draws(seed), 0, 0, 402.3, () => 1, (x, z) => Math.hypot(x, z));
      expect(fields.map((f) => f.kind)).toEqual(["track", "baseball", "softball", "soccer"]);
      const [track, baseball, softball] = fields as [(typeof fields)[number], (typeof fields)[number], (typeof fields)[number]];
      // The track's length along its first lane (30 cm from its inner edge), by its pieces' middle lines: round whichever way it lies.
      const lanes = track.pads.filter((q) => q.kind === "track" || q.kind === "asphalt");
      const middle = lanes.map((q) => ({ x: q.x + (q.dx * q.length) / 2, z: q.z + (q.dz * q.length) / 2 }));
      const [cx, cz] = [(track.x0 + track.x1) / 2, (track.z0 + track.z1) / 2];
      const T = F.football.track;
      expect(2 * T.straight + 2 * Math.PI * (T.radius + 0.3)).toBeCloseTo(400, 0);
      for (const q of middle) {
        // (From the stretch between the two bends' middles.)
        const [u, v] = track.x1 - track.x0 > track.z1 - track.z0 ? [q.x - cx, q.z - cz] : [q.z - cz, q.x - cx];
        expect(Math.hypot(Math.max(0, Math.abs(u) - T.straight / 2), v)).toBeCloseTo(T.radius + T.wide / 2, 1);
      }
      for (const [f, bases] of [[baseball, 27.43], [softball, 18.29]] as const) {
        // Home plate in a corner of its land, both foul lines from it along the land's sides to the fence.
        const lines = f.pads.filter((q) => q.kind === "chalk");
        expect(lines.length).toBe(2);
        expect(lines[0]!.dx * lines[1]!.dx + lines[0]!.dz * lines[1]!.dz).toBeCloseTo(0, 9);
        for (const q of lines) {
          expect(Math.hypot(q.x - f.round!.x, q.z - f.round!.z)).toBeLessThan(1e-9);
          const end = { x: q.x + q.dx * q.length, z: q.z + q.dz * q.length };
          expect(end.x > f.x0 && end.x < f.x1 && end.z > f.z0 && end.z < f.z1).toBe(true);
        }
        // The bare soil takes in all four bases.
        const soil = f.pads.find((q) => q.kind === "clay")!;
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          const q = { x: f.round!.x + bases * (a * lines[0]!.dx + b * lines[1]!.dx), z: f.round!.z + bases * (a * lines[0]!.dz + b * lines[1]!.dz) };
          const s = (q.x - soil.x) * soil.dx + (q.z - soil.z) * soil.dz;
          const v = (q.x - soil.x) * soil.dz - (q.z - soil.z) * soil.dx;
          expect(s > 0 && s < soil.length && Math.abs(v) < soil.half, `base ${a} ${b}`).toBe(true);
        }
      }
    }
  });

  test("TOWN-67, TOWN-10: a field's soil and lines are no pavement and leave the roughness as it is; the track is paved", () => {
    const marks: Pad[] = [
      { x: 10, z: 30, dx: 1, dz: 0, length: 40, half: 20, kind: "clay", round: 25 },
      { x: 12, z: 30, dx: 1, dz: 0, length: 20, half: 10, kind: "grass" },
      { x: 5, z: 30, dx: 1, dz: 0, length: 50, half: 25, kind: "chalk", stall: 4.572, spine: 25 },
    ];
    const road = [{ curve: { kind: "line", a: { x: 0, z: 0 }, b: { x: 100, z: 0 } }, cls: "local" }] as const;
    const grid = { cell: 20, originX: 0, originZ: 0, nx: 6, nz: 6 };
    const bare = roadNet(road, [], []);
    const field = roadNet(road, [], [], marks);
    expect(roadShare(field, grid)).toEqual(roadShare(bare, grid));
    for (let k = 0; k < 400; k++) {
      const [x, z] = [(k % 20) * 5 + 1.3, Math.floor(k / 20) * 5 + 0.7];
      expect(roadSurface(field, x, z)).toBe(roadSurface(bare, x, z));
      expect(onRoadLot(field, x, z) || onRoadStall(field, x, z)).toBe(false);
    }
    const track = roadNet(road, [], [], [...marks, { x: 10, z: 70, dx: 1, dz: 0, length: 60, half: 5, kind: "track" }]);
    expect(roadSurface(track, 40, 70)).toBe("lot");
    expect(roadShare(track, grid).reduce((a, b) => a + b, 0)).toBeGreaterThan(roadShare(bare, grid).reduce((a, b) => a + b, 0) + 1);
  });
});
