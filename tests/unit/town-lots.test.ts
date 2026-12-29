/** Spec 24, Slice D: sites and their lots, at any angle. */
import { describe, expect, test } from "vitest";
import { roadNet, roadShare, roadSurface, roadWithin } from "../../src/core/terrain/roads";
import type { Stretch } from "../../src/core/terrain/roads";
import { onLot, onStallLine, surfaceAt } from "../../src/core/terrain/paving";
import { draws } from "../../src/sim/towns/draws";
import { courtSite, shedSite, storeSite } from "../../src/sim/towns/sites";
import type { Place, Site } from "../../src/sim/towns/sites";
import { lotVehicles, stallsOf } from "../../src/sim/vehicles";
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
