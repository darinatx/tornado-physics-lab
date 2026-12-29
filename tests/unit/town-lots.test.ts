/** Spec 24, Slice D: sites and their lots, at any angle. */
import { describe, expect, test } from "vitest";
import { roadNet, roadShare, roadSurface, roadWithin } from "../../src/core/terrain/roads";
import type { Stretch } from "../../src/core/terrain/roads";
import { onLot, onStallLine, surfaceAt } from "../../src/core/terrain/paving";
import { TOWN_VIEW } from "../../src/config/render";
import { draws } from "../../src/sim/towns/draws";
import { courtSite, shedSite, storeSite } from "../../src/sim/towns/sites";
import type { Place, Site } from "../../src/sim/towns/sites";
import { lotVehicles, stallsOf } from "../../src/sim/vehicles";
import { STREET_COLOR } from "../../src/render/streets";
import { createRng } from "../../src/sim/rng";
import { roadPicture, seen } from "../harness/ground";
import { carFaults, countOf, siteFaults } from "../harness/lots";

const RAD = Math.PI / 180;
export const ANGLES = [0, 30, 45, 90, 137];
/** Some of each kind, turned to a road that runs this way. */
const some = (deg: number, n = 6): Site[] =>
  Array.from({ length: n }, (_, k): Site[] => {
    const r = draws(k, 77);
    const p: Place = { x: 300 * k, z: -40, yaw: deg * RAD, id: 1000 * k };
    return [
      storeSite(r, p, 4 + (k % 4)),
      courtSite(r, p, r.in(130, 175), r.in(125, 160)),
      shedSite(r, p, k % 2 ? 1 : -1, r.in(60, 110), r.in(42, 68)),
    ];
  }).flat();

describe("Spec 24 — sites and lots", () => {
  test("TOWN-43, TOWN-44, TOWN-45: a lot spoiled on purpose is found out", () => {
    const [store, court, shed] = some(30, 1) as [Site, Site, Site];
    const faults = (s: Site) => Object.keys(countOf(siteFaults(s))).join("; ");
    const stalls = store.pads.findIndex((p) => p.kind === "stalls");
    const without = (s: Site, k: number): Site => ({ ...s, pads: s.pads.filter((_, m) => m !== k) });
    expect(faults({ ...store, ways: [] })).toMatch(/no way in.*no car gets to/);
    expect(faults(without(store, store.pads.findIndex((p) => p.kind === "asphalt")))).toMatch(/off the pavement/);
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
  });

  test.each(ANGLES)("TOWN-43, TOWN-44, TOWN-45: at %i° every stall is whole, on an aisle and joined to the way in, as many as the table says, with 40 m clear before each dock", (deg) => {
    for (const s of some(deg)) expect(countOf(siteFaults(s)), `${s.kind} at ${s.x}`).toEqual({});
  });

  test.each(ANGLES)("TOWN-53: at %i° every vehicle on a lot stands whole in its place, none on another, as many as their shares", (deg) => {
    let [taken, all] = [0, 0];
    for (const [k, s] of some(deg).entries()) {
      const cars = lotVehicles(k, s);
      expect(countOf(carFaults(s, cars)), `${s.kind} at ${s.x}`).toEqual({});
      if (s.kind !== "court") continue;
      taken += cars.length;
      all += s.pads.reduce((n, p) => n + stallsOf(p).length, 0);
    }
    expect(taken / all).toBeGreaterThan(0.35);
    expect(taken / all).toBeLessThan(0.45);
  });

  test.each(ANGLES)("TOWN-52: at %i° what is drawn of a lot is what the lookup has there, up close and from far off", (deg) => {
    const rng = createRng(deg + 1);
    // How light: 0 asphalt, 1 concrete, more the paint.
    const light = (c: readonly number[]) => (c[0]! - STREET_COLOR.asphalt[0]!) / (STREET_COLOR.concrete[0]! - STREET_COLOR.asphalt[0]!);
    for (const at of some(deg, 1)) {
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
      for (const [x, z] of close) {
        const is = what(x, z);
        // (Not right at an edge, nor on an island's curb.)
        const beside = is === "line" ? [0.03] : [0.03, 0.1, 0.2];
        if (beside.some((e) => [[e, e], [-e, e], [e, -e], [-e, -e], [e, 0], [-e, 0], [0, e], [0, -e]].some(([a, b]) => what(x + a!, z + b!) !== is))) continue;
        met.set(is, (met.get(is) ?? 0) + 1);
        const got = draw(x, z, [[0.02, 0], [0, 0.02]]);
        const say = `${s.kind}: ${is} at ${x.toFixed(2)}, ${z.toFixed(2)} near ${s.pads.map((p) => { const [u, v] = [(x - p.x) * p.dx + (z - p.z) * p.dz, (x - p.x) * p.dz - (z - p.z) * p.dx]; return u > -0.5 && u < p.length + 0.5 && Math.abs(v) < p.half + 0.5 ? `${p.kind}(${u.toFixed(2)} of ${p.length.toFixed(2)}, ${v.toFixed(2)} of ${p.half.toFixed(2)})` : ""; }).filter(Boolean).join(" ")}`;
        expect(got[3], say).toBeCloseTo(is === "grass" ? 0 : 1, 1);
        if (is === "lot") expect(light(got), say).toBeLessThan(0.5);
        if (is === "drive" || is === "line") expect(light(got), say).toBeGreaterThan(0.65);
      }
      for (const k of s.kind === "court" ? ["lot", "grass", "line"] : ["lot", "grass", "line", "drive"]) expect(met.get(k) ?? 0, `${s.kind}: ${k}`).toBeGreaterThan(1);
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
      for (const s of some(deg, 2)) {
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
        expect(stall).toBeGreaterThan(0);
        if (s.kind !== "shed") expect(isle).toBeGreaterThan(3);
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
