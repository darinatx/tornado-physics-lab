/** Spec 24, Slice D: sites and their lots, at any angle. */
import { describe, expect, test } from "vitest";
import { roadNet, roadShare, roadSurface, roadWithin } from "../../src/core/terrain/roads";
import type { Stretch } from "../../src/core/terrain/roads";
import { onLot, onStallLine, surfaceAt } from "../../src/core/terrain/paving";
import { TOWN_VIEW } from "../../src/config/render";
import { draws } from "../../src/sim/towns/draws";
import { TILE } from "../../src/config/towns";
import { STREETS } from "../../src/config/terrain";
import { blockToWorld } from "../../src/core/blocks/layout";
import { example } from "../../src/sim/towns/example";
import { fromSite, LAYOUTS, siteCorners, sitesMeet } from "../../src/sim/towns/sites";
import type { LotPad, Site } from "../../src/sim/towns/sites";
import { lotVehicles, stallsOf } from "../../src/sim/vehicles";
import { STREET_COLOR } from "../../src/render/streets";
import { createRng } from "../../src/sim/rng";
import { roadPicture, seen } from "../harness/ground";
import { openEnds, walkFaults } from "../harness/lotEnds";
import { carFaults, countOf, siteFaults } from "../harness/lots";

const RAD = Math.PI / 180;
export const ANGLES = [0, 30, 45, 90, 137];
const NAMES = Object.keys(LAYOUTS);
/** Some of each layout, turned to a road that runs this way. */
const some = (deg: number, n = 3, names: readonly string[] = NAMES): (Site & { name: string })[] =>
  names.flatMap((name, l) => Array.from({ length: n }, (_, k) => ({ name, ...LAYOUTS[name]!(draws(k, 77 + l), { x: 300 * k, z: -40, yaw: deg * RAD, id: 1000 * k }) })));

describe("Spec 24 — sites and lots", () => {
  test("TOWN-43, TOWN-44, TOWN-45, TOWN-54, TOWN-55: a lot spoiled on purpose is found out", () => {
    const [store, court, shed] = some(30, 1, ["large store", "ring court", "shed, docks beside"]) as unknown as [Site, Site, Site];
    const faults = (s: Site) => Object.keys(countOf(siteFaults(s))).join("; ");
    const stalls = store.pads.findIndex((p) => p.kind === "stalls" && !p.trailers);
    const without = (s: Site, f: (p: LotPad) => boolean): Site => ({ ...s, pads: s.pads.filter((p) => !f(p)) });
    expect(faults({ ...store, ways: [] })).toMatch(/no way in.*no car gets to/);
    const first = store.pads.find((p) => p.kind === "asphalt");
    expect(faults(without(store, (p) => p === first))).toMatch(/off the pavement/);
    expect(faults({ ...store, pads: [...store.pads, { ...store.pads[stalls]!, x: store.pads[stalls]!.x + 1 }] })).toMatch(/two stalls on each other/);
    expect(faults({ ...store, blocks: [{ ...store.blocks[0]!, x: store.pads[stalls]!.x, z: store.pads[stalls]!.z }] })).toMatch(/building on the pavement/);
    expect(faults({ ...court, needs: court.needs * 1.4 })).toMatch(/stalls for the/);
    // (The trailers' row 15 m nearer to the docks.)
    const row = shed.pads.find((p) => p.trailers)!;
    const side = Math.sign(row.spine!);
    expect(faults({ ...shed, pads: shed.pads.map((p) => (p === row ? { ...p, x: p.x - 15 * side * p.dz, z: p.z + 15 * side * p.dx } : p)) })).toMatch(/no room before a dock/);
    const cars = lotVehicles(3, store);
    expect(carFaults(store, cars)).toEqual([]);
    expect(carFaults(store, cars.map((c, k) => (k === 4 ? { ...c, yaw: c.yaw + 0.4 } : c)))).not.toEqual([]);
    // Lanes without the islands that close them, as the user found them; and no walks.
    for (const s of [store, shed]) {
      expect(openEnds(s)).toEqual([]);
      expect(openEnds(without(s, (p) => p.kind === "island")).length, s.kind).toBeGreaterThan(0);
    }
    const open = some(30, 1, ["open court"])[0]!;
    expect(walkFaults(court)).toEqual([]);
    expect(Object.keys(countOf(walkFaults(without(court, (p) => !!p.walk))))).toEqual(["no walk to a building (apartments)", "a door without a walk (apartments)"]);
    // Paths to walls without a door, and a door under which none ends.
    expect(Object.keys(countOf(walkFaults({ ...court, blocks: court.blocks.map((b) => ({ ...b, entries: undefined })) })))).toEqual(["a path to a bare wall (apartments)", "a building without a door (apartments)"]);
    expect(walkFaults({ ...court, blocks: court.blocks.map((b) => ({ ...b, entries: b.entries!.map((e) => ({ ...e, u: e.u + 1.6 })) })) })).toEqual(expect.arrayContaining(["a door without a walk (apartments)", "a door in a window (apartments)"]));
    const two = { ...court, blocks: court.blocks.map((b) => ({ ...b, entries: [...b.entries!, { ...b.entries![0]!, u: b.entries![0]!.u + 4 }] })) };
    expect(walkFaults(two)).toContain("two doors close together (apartments)");
    // The end island's curb left on the lawn.
    const isle = open.pads.find((p) => p.kind === "island" && p.length > 5)!;
    expect(faults({ ...open, pads: open.pads.map((p) => (p === isle ? { ...p, x: p.x + 0.35 * p.dx + 0.35 * p.dz, z: p.z + 0.35 * p.dz - 0.35 * p.dx, length: p.length - 0.7 } : p)) })).toMatch(/a curb between grass and grass/);
    // A walk that runs on past the last stall it serves, by the end island, as the user found them (2026-12-29); and a way in of another color.
    expect(walkFaults(open)).toEqual([]);
    const beside = open.pads.filter((p) => p.walk).sort((a, b) => b.length - a.length)[0]!;
    for (const [on, back] of [[4, 0], [4, 4]] as const)
      expect(walkFaults({ ...open, pads: open.pads.map((p) => (p === beside ? { ...p, x: p.x - back * p.dx, z: p.z - back * p.dz, length: p.length + on } : p)) })).toContain("a walk that goes on to nowhere");
    for (const q of [store, open]) expect(faults({ ...q, ways: q.ways.map((w) => ({ ...w, lot: w.lot === "asphalt" ? ("concrete" as const) : ("asphalt" as const) })) })).toBe("a way in of another color than the lot");
    const deck = court.pads.find((p) => p.kind === "pool")!;
    expect(deck).toBeDefined();
    expect(faults({ ...court, pads: court.pads.map((p) => (p === deck ? { ...p, x: p.x + 4 } : p)) })).toMatch(/pool without its deck/);
    expect(faults({ ...court, trees: [{ x: first!.x, z: first!.z }, ...court.trees] })).toMatch(/tree/);
  });

  test.each(ANGLES)("TOWN-43, TOWN-44, TOWN-45, TOWN-54, TOWN-55: at %i° every stall is whole, on an aisle and joined to the way in, as many as the table says; no lane runs out into the lawn, a walk leads to every building's door and none goes on to nowhere", (deg) => {
    for (const s of some(deg)) expect(countOf([...siteFaults(s), ...openEnds(s), ...walkFaults(s)]), `${s.name} at ${s.x}`).toEqual({});
  });

  test.each(ANGLES)("TOWN-53: at %i° every vehicle on a lot stands whole in its place, none on another, as many as their shares", (deg) => {
    let [taken, all] = [0, 0];
    for (const [k, s] of some(deg).entries()) {
      const cars = lotVehicles(k, s);
      expect(countOf(carFaults(s, cars)), `${s.name} at ${s.x}`).toEqual({});
      if (s.kind !== "court") continue;
      taken += cars.length;
      all += s.pads.reduce((n, p) => n + stallsOf(p).length, 0);
    }
    expect(taken / all).toBeGreaterThan(0.35);
    expect(taken / all).toBeLessThan(0.45);
  });

  test("TOWN-54: most ring courts have a clubhouse with a pool, the path from the way in leads to its door", () => {
    const courts = some(0, 40, ["ring court"]);
    const pools = courts.filter((s) => s.pads.some((p) => p.kind === "pool"));
    expect(pools.length).toBeGreaterThan(20);
    for (const s of pools) {
      const club = s.blocks[s.blocks.length - 1]!;
      expect(club.stories).toBe(1);
      const path = s.pads.filter((p) => p.walk && Math.abs(p.x - club.x) < 0.01 && Math.abs(p.dz) > 0.99 && Math.abs(p.z + p.dz * p.length - (club.z - club.depth / 2)) < 0.05);
      expect(path.length, `court ${s.x}`).toBe(1);
      expect(path[0]!.length).toBeGreaterThan(5);
    }
  });

  test("TOWN-44, TOWN-51: side by side in the town that shows every layout, each site lies whole in its own tile, on no other and on no road", () => {
    const { tiles } = example(true);
    const all: (Site & { tile: string })[] = [];
    for (let j = 0; j < tiles.nx; j++) for (let i = 0; i < tiles.nx; i++) all.push(...tiles.sitesOf!(i, j).map((q) => ({ ...q, tile: `${i} ${j}` })));
    expect(new Set(all.map((q) => q.kind)).size).toBe(10);
    expect(all.length).toBeGreaterThan(30);
    all.forEach((q, k) => {
      for (const c of siteCorners(q)) expect(`${Math.floor((c.x - tiles.x0) / TILE)} ${Math.floor((c.z - tiles.z0) / TILE)}`, `${q.kind} ${k}`).toBe(q.tile);
      expect(all.filter((o, m) => m > k && sitesMeet(q, o)).map((o) => o.kind), `${q.kind} ${k}`).toEqual([]);
    });
    const ids = all.flatMap((q) => q.blocks.map((b) => b.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("TOWN-44: whether two pieces of land meet, at any angle, is what their ground says", () => {
    const rng = createRng(5);
    let met = 0;
    for (let k = 0; k < 400; k++) {
      const land = () => ({ x: 120 * rng(), z: 120 * rng(), yaw: 7 * rng(), w: 20 + 60 * rng(), d: 20 + 60 * rng() });
      const [p, q] = [land(), land()];
      let near = Infinity;
      for (let a = 0; a <= 24; a++) for (let b = 0; b <= 24; b++) {
        const o = blockToWorld(p, (a / 24 - 0.5) * p.w, 0, (b / 24) * p.d);
        near = Math.min(near, fromSite(q, o.x, o.z));
      }
      if (near === 0) (met++, expect(sitesMeet(p, q), `${k}`).toBe(true));
      else if (near > 4) expect(sitesMeet(p, q), `${k}`).toBe(false);
    }
    expect(met).toBeGreaterThan(60);
  });

  test("TOWN-57: no two sites of a layout are alike: in size, buildings, islands, ways in or sides", () => {
    for (const name of NAMES) {
      const list = some(0, 12, [name]).map((s) => ({ ...s, x0: s.x }));
      const looks = list.map((s) => [s.w, s.d, ...s.blocks.flatMap((b) => [b.x - s.x0, b.width, b.depth, b.stories ?? 1]), ...s.pads.filter((q) => q.kind === "stalls").map((q) => q.length)].map((v) => Math.round(2 * v)).join());
      expect(new Set(looks).size, name).toBe(list.length);
      // Two that differ in a way one sees from the road: which side things are on, how many buildings, of what kind and how tall, or how large.
      const marks = list.map((s) => [Math.sign(s.ways[0]!.x - s.x0), s.blocks.length, s.blocks[0]!.type, s.blocks[0]!.stories ?? 1, s.ways.length, Math.round(s.w / 12), Math.round(s.d / 12)].join());
      expect(new Set(marks).size, name).toBeGreaterThan(4);
    }
  });

  test.each(ANGLES)("TOWN-52: at %i° what is drawn of a lot is what the lookup has there, up close and from far off", (deg) => {
    const rng = createRng(deg + 1);
    // How light: 0 asphalt, 1 concrete, more the paint.
    const blue = (c: readonly number[]) => c[2]! > 2.5 * c[0]!;
    const light = (c: readonly number[]) => (c[0]! - STREET_COLOR.asphalt[0]!) / (STREET_COLOR.concrete[0]! - STREET_COLOR.asphalt[0]!);
    for (const at of some(deg, 1, ["large store", "ring court", "shed, docks beside", "old main street"])) {
      // In the middle of a tile (its corner at 0, 0), whichever way it looks.
      const [mx, mz] = [at.x + (at.d / 2) * Math.sin(at.yaw), at.z + (at.d / 2) * Math.cos(at.yaw)];
      const move = <T extends { x: number; z: number }>(o: T): T => ({ ...o, x: o.x - mx + 402, z: o.z - mz + 402 });
      const s = { ...move(at), pads: at.pads.map(move), ways: at.ways.map(move) };
      const [c, i] = [Math.cos(s.yaw), Math.sin(s.yaw)];
      const w = (x: number, z: number) => ({ x: s.x + x * c + z * i, z: s.z - x * i + z * c });
      const net = roadNet([{ curve: { kind: "line", a: w(-300, -14), b: w(300, -14) }, cls: "arterial" }], [], s.ways, s.pads);
      const draw = roadPicture(net);
      const what = (x: number, z: number) => (onStallLine(net, x, z) ? "line" : (roadSurface(net, x, z) ?? "grass"));
      const place = () => w((rng() - 0.5) * s.w, rng() * s.d);
      const met = new Map<string, number>();
      const close: [number, number][] = Array.from({ length: 500 }, () => { const q = place(); return [q.x, q.z]; });
      // (Lines are thin: some places on them.)
      for (const p of s.pads.filter((q) => q.kind === "stalls").slice(0, 12)) close.push([p.x + p.stall! * p.dx + (p.half / 2) * p.dz, p.z + p.stall! * p.dz - (p.half / 2) * p.dx]);
      for (const p of s.pads.filter((q) => q.kind === "pool")) for (const f of [0.2, 0.5, 0.8]) close.push([p.x + f * p.length * p.dx, p.z + f * p.length * p.dz]);
      // The ways in, from the lot out: the color of the lot they begin at.
      for (const v of s.ways) {
        const at = (out: number, left: number) => [v.x + out * v.dx + left * v.dz, v.z + out * v.dz - left * v.dx] as const;
        let [there, here] = [0, 0];
        for (const out of [0.5, 1.5, 2.5]) for (const left of [-0.6, 0.1, 0.5]) {
          const q = at(out, left * v.half);
          close.push([...q]);
          expect(roadSurface(net, ...q), s.kind).toBe(roadSurface(net, ...at(-0.5, left * v.half)));
          const shade = ([a, b]: readonly [number, number]) => light(draw(a, b, [[0.02, 0], [0, 0.02]])) / 9;
          there += shade(q);
          here += shade(at(-out, left * v.half));
        }
        // (On average: pavement has a grain.)
        expect(Math.abs(there - here), `${s.kind}: the way in at ${at(1, 0).map((u) => u.toFixed(1)).join()}`).toBeLessThan(0.15);
      }
      // And out to the street's asphalt over its whole mouth, with no gutter or curb across it (the user, 2026-12-30); beside it they go on.
      for (const v of s.ways) {
        const at = (out: number, left: number) => [v.x + out * v.dx + left * v.dz, v.z + out * v.dz - left * v.dx] as const;
        const own = v.lot === "asphalt" ? "lot" : "drive";
        const crossed = (left: number) => {
          const list: string[] = [];
          for (let out = 0.5; out < 60; out += 0.05) {
            const is = roadSurface(net, ...at(out, left)) ?? "grass";
            if (list[list.length - 1] !== is) list.push(is);
            if (is === "asphalt") return list;
            if (is !== own || roadSurface(net, ...at(out + 0.1, left)) !== own) continue;
            const got = light(draw(...at(out, left), [[0.02, 0], [0, 0.02]]));
            if (v.lot === "asphalt") expect(got, `${s.kind}: ${out.toFixed(2)} m out`).toBeLessThan(0.5);
            else expect(got, `${s.kind}: ${out.toFixed(2)} m out`).toBeGreaterThan(0.65);
          }
          return list;
        };
        for (const f of [-0.95, -0.5, 0, 0.5, 0.95]) expect(crossed(f * v.half), `${s.kind}: a way in of ${v.lot}`).toEqual([own, "asphalt"]);
        for (const f of [-1, 1]) expect(crossed(f * (v.half + STREETS.flare + 0.3)).slice(-3)).toEqual(["curb", "gutter", "asphalt"]);
      }
      for (const [x, z] of close) {
        const is = what(x, z);
        // (Not right at an edge, nor on an island's curb.)
        const beside = is === "line" ? [0.03] : [0.03, 0.1, 0.2];
        if (beside.some((e) => [[e, e], [-e, e], [e, -e], [-e, -e], [e, 0], [-e, 0], [0, e], [0, -e]].some(([a, b]) => what(x + a!, z + b!) !== is))) continue;
        // (Where two islands touch, or one ends on the lawn, there is grass on both sides of a curb.)
        const on = (p: LotPad, m: number) => { const [u, v] = [(x - p.x) * p.dx + (z - p.z) * p.dz, (x - p.x) * p.dz - (z - p.z) * p.dx]; return u > m && u < p.length - m && Math.abs(v) < p.half - m; };
        if (is === "grass" && s.pads.some((p) => p.kind === "island" && on(p, -0.03) && !on(p, STREETS.curb + 0.03))) continue;
        met.set(is, (met.get(is) ?? 0) + 1);
        const got = draw(x, z, [[0.02, 0], [0, 0.02]]);
        const say = `${s.kind}: ${is} at ${x.toFixed(2)}, ${z.toFixed(2)} near ${s.pads.map((p) => { const [u, v] = [(x - p.x) * p.dx + (z - p.z) * p.dz, (x - p.x) * p.dz - (z - p.z) * p.dx]; return u > -0.5 && u < p.length + 0.5 && Math.abs(v) < p.half + 0.5 ? `${p.kind}(${u.toFixed(2)} of ${p.length.toFixed(2)}, ${v.toFixed(2)} of ${p.half.toFixed(2)})` : ""; }).filter(Boolean).join(" ")}`;
        expect(got[3], say).toBeCloseTo(is === "grass" ? 0 : 1, 1);
        if (is === "lot") expect(light(got), say).toBeLessThan(0.5);
        if (is === "drive" || is === "line") expect(light(got), say).toBeGreaterThan(0.65);
        expect(blue(got), say).toBe(is === "pool");
      }
      for (const k of ["lot", "grass", "line", "drive", ...(s.kind === "court" ? ["pool"] : [])]) expect(met.get(k) ?? 0, `${s.kind}: ${k}`).toBeGreaterThan(1);
      // From farther off: as much of a pixel as is paved in it.
      const off: number[] = [];
      let lean = 0;
      for (let k = 0; k < 150; k++) {
        const h = 3 * 100 ** rng();
        const [u, v] = seen(h, h * 30 ** rng(), 7 * rng());
        if (Math.max(Math.abs(u[0]) + Math.abs(v[0]), Math.abs(u[1]) + Math.abs(v[1])) > TOWN_VIEW.roads[0]) continue;
        const q = place();
        const N = 16;
        let paved = 0;
        for (let a = 0; a < N; a++)
          for (let b = 0; b < N; b++) {
            const [f, g] = [(a + 0.5) / N - 0.5, (b + 0.5) / N - 0.5];
            if (roadSurface(net, q.x + f * u[0] + g * v[0], q.z + f * u[1] + g * v[1])) paved++;
          }
        const d = draw(q.x, q.z, [u, v])[3]! - paved / N ** 2;
        off.push(Math.abs(d));
        lean += d;
      }
      off.sort((a, b) => a - b);
      expect(off.length).toBeGreaterThan(80);
      expect(off.reduce((t, d) => t + d, 0) / off.length, s.kind).toBeLessThan(0.05);
      expect(off[Math.floor(0.9 * off.length)], s.kind).toBeLessThan(0.15);
      expect(Math.abs(lean / off.length), s.kind).toBeLessThan(0.03);
    }
  });

  test("TOWN-52: the lookup knows a lot's pavement, islands and lines at any angle, and a cell's paved share is what is paved in it", () => {
    for (const deg of ANGLES) {
      for (const s of some(deg, 1)) {
        const [c, i] = [Math.cos(s.yaw), Math.sin(s.yaw)];
        const w = (x: number, z: number) => ({ x: s.x + x * c + z * i, z: s.z - x * i + z * c });
        const road: Stretch = { curve: { kind: "line", a: w(-400, -14), b: w(400, -14) }, cls: "arterial" };
        const net = roadNet([road], [], s.ways, s.pads);
        let [stall, isle] = [0, 0];
        for (const p of s.pads) {
          const [x, z] = [p.x + (p.dx * p.length) / 2, p.z + (p.dz * p.length) / 2];
          if (p.kind === "island") {
            isle++;
            expect(roadSurface(net, x, z)).toBe(null);
            expect(onLot(net, x, z)).toBe(false);
          } else if (p.kind === "stalls") {
            // On the line between its first two stalls, and in the middle of the first.
            const v = p.half / 2;
            const at = (a: number) => [p.x + a * p.dx + v * p.dz, p.z + a * p.dz - v * p.dx] as const;
            stall++;
            expect(onStallLine(net, ...at(p.stall!))).toBe(true);
            expect(onStallLine(net, ...at(0.5 * p.stall!))).toBe(false);
            expect(roadWithin(net, ...at(0.5 * p.stall!), 0)).toBe(true);
          }
        }
        // (A mobile home park has no stalls: a place for a car beside each home.)
        if (s.kind === "park") continue;
        expect(stall).toBeGreaterThan(0);
        expect(isle).toBeGreaterThan(1);
        // Counted point by point.
        const g = { cell: 20, originX: s.x - 200, originZ: s.z - 200, nx: 21, nz: 21 };
        const share = roadShare(net, g);
        const N = 25;
        for (let k = 0; k < share.length; k += 7) {
          let n = 0;
          for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) if (surfaceAt(net, g.originX + ((k % g.nx) - 0.5 + (a + 0.5) / N) * g.cell, g.originZ + (Math.floor(k / g.nx) - 0.5 + (b + 0.5) / N) * g.cell)) n++;
          expect(Math.abs(share[k]! - n / N ** 2), `${s.kind} at ${deg}°, cell ${k}`).toBeLessThan(0.04);
        }
      }
    }
  });
});
