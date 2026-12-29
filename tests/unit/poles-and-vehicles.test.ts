import { beforeAll, describe, expect, test } from "vitest";
import { POLES } from "../../src/config/poles";
import { meanStrength, poleLoad, sectionMoment } from "../../src/core/poles/load";
import type { PoleSpec } from "../../src/core/poles/load";
import { PoleStand } from "../../src/sim/poles";
import { shedPole } from "../../src/sim/poleDebris";
import * as THREE from "three";
import { poleGap, polePose, wireAt, wireRun } from "../../src/render/poles";
import { createVehicleLayer, HURT_EDGE, vehicleShape } from "../../src/render/vehicles";
import { poleCard, vehicleCard } from "../../src/ui/streetCards";
import { VehicleYard } from "../../src/sim/vehicles";
import { createSim } from "../../src/sim/loop";
import { StormRecorder } from "../../src/sim/stormRecord";
import { buildReport } from "../../src/sim/report/report";
import { buildSurvey } from "../../src/sim/report/survey";
import { renderReport } from "../../src/ui/report/html";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import type { FrameMsg, ToHost } from "../../src/sim/simMirror";
import { baseState } from "../helpers";
import { exactHouse } from "../houseHelpers";
import { sharedTown } from "../towns";
import { sharedSetup } from "../harness/sharedSetup";
import { SLIDE } from "../../src/config/buildings";
import { VEHICLES, VEHICLE_DAMAGE, VEHICLE_MOTION } from "../../src/config/vehicles";
import { HEAVY, sheet } from "../../src/config/debris";
import { DebrisField } from "../../src/core/debris/field";
import { touchesVehicle } from "../../src/core/impact/contact";
import type { VehicleKind } from "../../src/config/vehicles";
import { footprint } from "../../src/core/blocks/layout";
import { rootPlate } from "../../src/core/trees/tree";
import { curbDistance, onDrive, onLot, pavedWithin } from "../../src/core/terrain/paving";
import { coverAt } from "../../src/core/terrain/roughness";
import { speedOf, vehicleHolds, vehicleLimits } from "../../src/core/vehicles/aero";
import { newSlide } from "../../src/core/damage/slide";
import { brokenWindows, pushedIn, ROOF, sideHit, windowCount } from "../../src/core/vehicles/crush";
import { coverOf } from "../../src/sim/mixedTown";
import { windAt } from "../../src/core/wind/windField";
import type { TornadoState } from "../../src/core/wind/types";
import type { Piece } from "../../src/core/debris/piece";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { boxesOf } from "../../src/sim/vehicleBodies";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { createRng } from "../../src/sim/rng";
import { initRapier } from "../../src/sim/structureWorld";
import type { VehicleSpec } from "../../src/sim/vehicles";
import { createWorld } from "../../src/sim/world";
import type { World } from "../../src/sim/world";

const mixed = (seed: number) => createWorld(seed, true, undefined, undefined, undefined, undefined, "mixed");
/** A second build of the same town, to compare with the shared one. */
const second = new Map<number, World>();
const again = (seed: number): World => second.get(seed) ?? second.set(seed, mixed(seed)).get(seed)!;

interface Box {
  x: number;
  z: number;
  /** Unit vector along it, and its half sizes. */
  ux: number;
  uz: number;
  a: number;
  b: number;
}
const boxOf = (v: VehicleSpec, pad = 0): Box => ({ x: v.x, z: v.z, ux: Math.cos(v.yaw), uz: -Math.sin(v.yaw), a: VEHICLES[v.kind].length / 2 + pad, b: VEHICLES[v.kind].width / 2 + pad });
/** Do two boxes on plan overlap (separating axes)? */
function overlap(p: Box, q: Box): boolean {
  for (const [nx, nz] of [[p.ux, p.uz], [-p.uz, p.ux], [q.ux, q.uz], [-q.uz, q.ux]] as const) {
    const r = (k: Box) => k.a * Math.abs(k.ux * nx + k.uz * nz) + k.b * Math.abs(-k.uz * nx + k.ux * nz);
    if (Math.abs((q.x - p.x) * nx + (q.z - p.z) * nz) >= r(p) + r(q)) return false;
  }
  return true;
}
const cornersOf = (v: VehicleSpec) => {
  const b = boxOf(v);
  return ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([i, k]) => ({ x: v.x + i * b.a * b.ux - k * b.b * b.uz, z: v.z + i * b.a * b.uz + k * b.b * b.ux }));
};
/** What is near each point, by cells of 20 m. */
function byCell<T extends { x: number; z: number }>(list: readonly T[]): (x: number, z: number) => T[] {
  const cells = new Map<string, T[]>();
  for (const t of list) {
    const k = `${Math.floor(t.x / 20)},${Math.floor(t.z / 20)}`;
    cells.set(k, [...(cells.get(k) ?? []), t]);
  }
  return (x, z) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(`${Math.floor(x / 20) + i},${Math.floor(z / 20) + j}`) ?? []));
}

describe("Spec 23 — parked vehicles", () => {
  const towns = new Map<number, World>();
  beforeAll(() => {
    for (const s of [1, 2]) towns.set(s, sharedTown("mixed", s));
  });

  test("VEH-01: vehicles are seeded, and only in the mixed town", () => {
    expect(again(1).vehicles!.specs).toEqual(towns.get(1)!.vehicles!.specs);
    expect(towns.get(2)!.vehicles!.specs).not.toEqual(towns.get(1)!.vehicles!.specs);
    expect(sharedTown("houses").vehicles).toBeNull();
  });

  test("VEH-01: they stand clear of buildings, trees and each other, on pavement", () => {
    for (const w of towns.values()) {
      const all = w.vehicles!.specs;
      const cars = byCell(all);
      const trees = byCell(w.trees!.specs);
      const poles = byCell(w.poles!.specs);
      const feet = w.blocks.map((b) => footprint([b]));
      const cover = coverOf("mixed", w === towns.get(1) ? 1 : 2, w.paving);
      for (const v of all) {
        const b = boxOf(v);
        for (const o of cars(v.x, v.z)) if (o.id < v.id && overlap(b, boxOf(o))) expect([v, o]).toBeNull();
        for (const t of trees(v.x, v.z)) if (overlap(b, { x: t.x, z: t.z, ux: 1, uz: 0, a: t.dbh / 2, b: t.dbh / 2 })) expect([v, t.x, t.z, rootPlate(t)]).toBeNull();
        for (const t of poles(v.x, v.z)) if (overlap(b, { x: t.x, z: t.z, ux: 1, uz: 0, a: 0.15, b: 0.15 })) expect([v, t]).toBeNull();
        for (const f of feet) if (overlap(b, { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2, ux: 1, uz: 0, a: (f.x1 - f.x0) / 2, b: (f.z1 - f.z0) / 2 })) expect([v, f]).toBeNull();
        for (const h of w.near(v.x, v.z)) {
          const house = { x: h.x, z: h.z, ux: Math.cos(h.yaw), uz: -Math.sin(h.yaw), a: h.width / 2, b: h.depth / 2 };
          if (v.house === h.id) {
            // In its garage: all of it inside the house.
            for (const c of cornersOf(v)) {
              const dx = c.x - h.x;
              const dz = c.z - h.z;
              expect(Math.abs(dx * house.ux + dz * house.uz)).toBeLessThan(house.a);
              expect(Math.abs(-dx * house.uz + dz * house.ux)).toBeLessThan(house.b);
            }
          } else if (overlap(b, house)) expect([v, h.id]).toBeNull();
        }
        if (v.place === "garage") continue;
        // Its wheels are on a street, a drive or a paved lot.
        for (const c of cornersOf(v)) if (!(curbDistance(w.paving!, c.x, c.z) <= 0.01 || onDrive(w.paving!, c.x, c.z, 0.35) || onLot(w.paving!, c.x, c.z, 0.2) || coverAt(cover, c.x, c.z) === "pavement")) expect([v, c]).toBeNull();
      }
    }
  });

  test("VEH-01: the shares of places taken are the table's", () => {
    const w = towns.get(1)!;
    const all = w.vehicles!.specs;
    const n = (f: (v: VehicleSpec) => boolean) => all.filter(f).length;
    const garages = w.buildings.filter((b) => b.garage).length;
    console.log(all.length, "vehicles:", JSON.stringify(Object.fromEntries((["garage", "driveway", "curb", "stall", "dock", "lane"] as const).map((p) => [p, n((v) => v.place === p)]))), JSON.stringify(Object.fromEntries((Object.keys(VEHICLES) as VehicleKind[]).map((k) => [k, n((v) => v.kind === k)]))));
    expect(n((v) => v.place === "driveway") / garages).toBeCloseTo(0.55, 1);
    expect(n((v) => v.kind === "bus")).toBe(10);
    expect(n((v) => v.kind === "trailer")).toBeGreaterThan(4);
    const cars = n((v) => v.kind !== "bus" && v.kind !== "trailer");
    expect(n((v) => v.kind === "sedan") / cars).toBeCloseTo(0.4, 1);
    expect(n((v) => v.kind === "pickup") / cars).toBeCloseTo(0.19, 1);
  });

  test("VEH-01: what holds each on pavement varies as wet pavement and curb weights do", () => {
    const g = sharedTown("mixed").vehicles!.specs.map((v) => v.grip);
    const mean = g.reduce((a, b) => a + b, 0) / g.length;
    expect(mean).toBeCloseTo(1, 1);
    expect(Math.sqrt(g.reduce((a, b) => a + (b - mean) ** 2, 0) / g.length)).toBeCloseTo(VEHICLE_MOTION.gripCov, 1);
    expect(Math.min(...g)).toBeGreaterThanOrEqual(VEHICLE_MOTION.gripRange[0]);
    // Less grip, less wind to slide it.
    expect(vehicleHolds(VEHICLES.sedan, 0, 38, 1)).toBe(true);
    expect(vehicleHolds(VEHICLES.sedan, 0, 38, 0.7)).toBe(false);
  });

  test("VEH-02: the first wheel lifts at the wind tunnel's speeds, and a trailer overturns at its own", () => {
    const at = (k: VehicleKind, deg: number, mass?: number) => vehicleLimits(VEHICLES[k], -Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), mass);
    const wheel = (k: VehicleKind, deg: number) => speedOf(at(k, deg).wheel);
    const near = (v: number, lo: number, hi = lo) => {
      expect(v).toBeGreaterThan(0.95 * lo);
      expect(v).toBeLessThan(1.05 * hi);
    };
    near(wheel("sedan", 140), 52);
    for (const b of [35, 40, 50, 60, 70, 80, 90, 100, 110, 120]) near(wheel("sedan", b), 58, 67);
    for (const k of ["suv", "pickup", "van"] as const) {
      near(wheel(k, 50), 58);
      near(wheel(k, 140), 58);
      for (const b of [70, 80, 90, 100, 110]) near(wheel(k, b), 72, 81);
    }
    near(speedOf(at("trailer", 90, 13_600).over), 33);
    // It stands in what field crews drove through: 44 m/s at 3 m on a sedan, 47 m/s on a pickup.
    expect(vehicleHolds(VEHICLES.sedan, 0, 38)).toBe(true);
    expect(vehicleHolds(VEHICLES.pickup, 0, 47)).toBe(true);
  });
});

/** A uniform wind (the tunnel's flow), the "tornado" centered here with a huge radius. Toward +x, or `dir`° from it. */
function air(ms: number, dirDeg = 0): TornadoState {
  return { center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, vMax: 1, rMax: 1e6, alpha: 0.6, inflowRatio: 0, inflowDepth: 50, updraftMax: 0, overshoot: 1, zPeak: 20, rotation: 1, tunnel: { u10: ms, dirDeg, w: 0, deficit: 0 } };
}
const DT = 1 / 60;
const vehicle = (id: number, kind: VehicleKind, x: number, z: number, yaw: number, more: Partial<VehicleSpec> = {}): VehicleSpec => ({ id, kind, place: "stall", x, z, y: 0, yaw, color: 0, grip: 1, ...more });
function run(h: HeavyDebris, s: TornadoState, seconds: number, t0 = 0, each?: () => void): number {
  let t = t0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    h.step(s, "open", (t += DT));
    each?.();
  }
  return t;
}
/** Where vehicle i is now: its body's place, or where it is parked. */
const qOf = (h: HeavyDebris, i: number) => (h as unknown as { bodies: { vehicle?: { i: number }; p: Piece }[] }).bodies.find((b) => b.vehicle?.i === i)?.p.q ?? h.parked!.q[i]!;
const at = (h: HeavyDebris, i: number) => (h as unknown as { bodies: { vehicle?: { i: number }; p: Piece }[] }).bodies.find((b) => b.vehicle?.i === i)?.p.pos ?? h.parked!.pos[i]!;

describe("Spec 23 — power poles", () => {
  const spec = (o: Partial<PoleSpec> = {}): PoleSpec => ({ id: 0, line: 0, k: 0, x: 0, z: 0, cls: 5, ground: 0.819, top: 0.483, age: 0, decayed: 0, wood: 85_000, tie: 1e9, crossArm: 1e9, soil: 1e9, loose: 0, ...o });
  /** A line of poles 42.5 m apart along x, each with these. */
  const lineOf = (n: number, o: (i: number) => Partial<PoleSpec> = () => ({})) => new PoleStand(Array.from({ length: n }, (_, i) => spec({ id: i, k: i, x: i * 42.5, ...o(i) })));
  /** Steady wind (m/s at 10 m) toward +z (across a line) or, at 0°, along it. */
  const blow = (stand: PoleStand, ms: number, seconds: number, t0 = 0, toward = -90) => {
    let t = t0;
    for (let i = 0; i < seconds * 30; i++) stand.update(air(ms, toward), "open", (t += 1 / 30));
    return t;
  };
  const broken = (stand: PoleStand) => stand.states.filter((s) => s.dod >= 4).length;

  test("UTIL-01: poles are seeded, 40–45 m apart along a line, and clear of buildings, streets, driveways and trunks", () => {
    for (const seed of [1, 2]) {
      const w = sharedTown("mixed", seed);
      const P = w.poles!.specs;
      expect(again(seed).poles!.specs).toEqual(P);
      expect(P.length).toBeGreaterThan(400);
      const trees = byCell(w.trees!.specs);
      const feet = [...w.blocks.map((b) => footprint([b])), ...w.buildings.map((b) => footprint([b]))];
      P.forEach((p, i) => {
        const n = P[i + 1];
        if (n && n.line === p.line) {
          expect(n.x - p.x).toBeGreaterThanOrEqual(40);
          expect(n.x - p.x).toBeLessThanOrEqual(45);
          expect(n.z).toBe(p.z);
          expect(n.cls).toBe(p.cls);
        }
        expect(pavedWithin(w.paving!, p.x, p.z, p.ground / (2 * Math.PI))).toBe(false);
        expect(trees(p.x, p.z).filter((t) => Math.hypot(t.x - p.x, t.z - p.z) < t.dbh / 2 + p.ground / (2 * Math.PI))).toEqual([]);
        expect(feet.filter((f) => p.x > f.x0 && p.x < f.x1 && p.z > f.z0 && p.z < f.z1)).toEqual([]);
      });
    }
    expect(sharedTown("houses").poles).toBeNull();
  });

  test("UTIL-02: the groundline moment is the summed wind on pole and wires; wires feel only the wind across the line", () => {
    const p = spec();
    const V = 40;
    const q = 0.5 * 1.2 * V * V;
    const wind = (x: number, z: number) => POLES.heights.flatMap(() => [x, z]);
    // The pole: a straight taper under a wind the same all the way up, ∫ q·C_D·d(y)·y dy.
    const H = POLES.height;
    const [d0, d1] = [p.ground / Math.PI, p.top / Math.PI];
    const pole = q * POLES.poleCd * ((d0 * H * H) / 2 + ((d1 - d0) * H * H) / 3);
    const wires = POLES.wires.reduce((a, w) => a + q * w.d * 42.5 * w.y, 0);
    const across = poleLoad(p, wind(0, V), 42.5);
    expect(across.mz / (pole + wires)).toBeCloseTo(1, 1);
    expect(Math.abs(across.mz / (pole + wires) - 1)).toBeLessThan(0.02);
    expect(across.mx).toBe(0);
    expect(across.conductor).toBeCloseTo(q * 0.0174 * 42.5, 3);
    const along = poleLoad(p, wind(V, 0), 42.5);
    expect(Math.abs(along.mx / pole - 1)).toBeLessThan(0.02);
    expect(along.mz).toBe(0);
    expect(along.conductor).toBe(0);
    // At an angle: the wires by the square of what crosses them.
    const c = Math.SQRT1_2;
    const slant = poleLoad(p, wind(V * c, V * c), 42.5);
    expect(Math.abs((slant.mz - pole * c) / (wires / 2) - 1)).toBeLessThan(0.03);
    // Wood: a round section's strength, 1.319 times the 5% value (48 MPa at class 4).
    expect(meanStrength(0.88) / 1e6).toBeCloseTo(48, 0);
    expect(sectionMoment(48e6, 0.851)).toBeCloseTo((48e6 * Math.PI * (0.851 / Math.PI) ** 3) / 32, 0);
  });

  test("UTIL-04: a broken pole loads its neighbors: a line fails in a row, and without the wires' pull the same wind breaks fewer", () => {
    // One rotten pole in a sound line, in a wind (105 mph across) the others hold on their own.
    const make = () => lineOf(21, (i) => ({ wood: i === 10 ? 40_000 : 92_000 }));
    const strong = make();
    blow(strong, 47, 25);
    const alone = make();
    // (Its wires cut: nothing hangs on the next ones, which hold on their own.)
    for (let k = 0; k < 20; k++) if (k === 9 || k === 10) (alone as unknown as { spans: Uint8Array }).spans[k] = 1;
    blow(alone, 47, 25);
    expect(broken(alone)).toBe(0);
    expect(broken(strong)).toBeGreaterThan(3);
    expect(strong.states.filter((s) => s.by === "row").length).toBe(broken(strong) - 1);
    // They go one after the other, from the weak one outward.
    const t = (i: number) => strong.states[i]!.brokenAt;
    expect(t(11)).toBeGreaterThan(t(10));
    expect(t(11) - t(10)).toBeLessThan(1.6);
    // Sound neighbors hold: the row stops at the first ones.
    const sound = lineOf(21, (i) => ({ wood: i === 10 ? 40_000 : 200_000 }));
    blow(sound, 47, 25);
    expect(broken(sound)).toBe(1);
  });

  test("UTIL-04: a tree across a span loads its two poles, and a heavy piece the ones it flies between", () => {
    const s = lineOf(8);
    s.treeFalls(3.5 * 42.5, 8, -Math.PI / 2, 16, 2500, 1);
    blow(s, 1, 3);
    expect(s.states.map((q) => q.dod >= 4)).toEqual([false, false, false, true, true, false, false, false]);
    expect(s.states[3]!.by).toBe("tree");
    // Too short to reach it, or away from it: nothing.
    const far = lineOf(8);
    far.treeFalls(150, 20, -Math.PI / 2, 16, 2500, 1);
    far.treeFalls(150, 8, Math.PI / 2, 16, 2500, 1);
    blow(far, 1, 3);
    expect(broken(far)).toBe(0);
    // A roof section at 15 m/s in a strong wind breaks a pole that held; below the wires it meets nothing.
    const hit = (y: number) => {
      const p = lineOf(8);
      let t = blow(p, 42, 1);
      p.pieceFlies({ x: 130, y, z: -0.2 }, { x: 130, y, z: 0.2 }, 3, 600, 15, t);
      t = blow(p, 42, 0.5, t);
      return p.states[3]!.by === "debris" && p.states[3]!.dod >= 4;
    };
    expect(hit(9.5)).toBe(true);
    expect(hit(3)).toBe(false);
  });

  test.each([["with room", 400], ["full", 0]] as const)("TREE-19: a broken pole falls to the ground about its foot, in calm air too (heavy world %s)", (_, room) => {
    const most = HEAVY.maxBodies;
    (HEAVY as { maxBodies: number }).maxBodies = room;
    try {
      for (const ms of [0, 40]) {
        const yard = { states: [{ pos: [8, 0, 0] }], specs: [{ kind: "suv" }] } as unknown as VehicleYard;
        const h = new HeavyDebris([], () => [], DT);
        const field = new DebrisField(1);
        field.heavy = h;
        shedPole(field, lineOf(1), { index: 0, time: 0, dir: 0 }, () => [], yard);
        const [p] = field.pieces;
        expect(p!.rigid).toBe(true);
        run(h, air(ms), 6);
        expect(h.count).toBe(room ? 1 : 0);
        expect(p!.resting).toBe(true);
        // Its stem (box X) level, along +x.
        const [x, y, z, w] = p!.q;
        expect(Math.abs(2 * (x * y + w * z)), `${ms} m/s`).toBeLessThan(0.05);
        expect(1 - 2 * (y * y + z * z)).toBeGreaterThan(0.99);
        h.dispose();
      }
    } finally {
      (HEAVY as { maxBodies: number }).maxBodies = most;
    }
  });

  test("UTIL-05: a wire hangs between poles that stand, or from one down to the ground; past its fall nothing holds on to a broken pole", () => {
    const s = lineOf(9, (i) => ({ wood: i === 4 ? 40_000 : 200_000 }));
    const t = blow(s, 47, 1);
    expect(s.states[4]!.dod).toBe(4);
    // On its wires while it falls…
    expect([...s.spans]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1]);
    blow(s, 47, 2, t);
    // …then they are down on both its sides.
    expect([...s.spans]).toEqual([0, 0, 0, 1, 1, 0, 0, 0, 1]);
    for (let i = 0; i < 8; i++) if (s.spans[i] === 0) expect(s.stands(i) && s.stands(i + 1)).toBe(true);
    // A pole carries its own half spans again.
    expect(s.held(3)).toBeCloseTo(21.25, 5);
  });

  test("UTIL-02: poles are looked at only when the wind could have reached their next threshold, with the same result as every step", () => {
    const go = (every: boolean) => {
      const s = new PoleStand(sharedTown("mixed").poles!.specs);
      s.everyStep = every;
      let t = 0;
      for (let x = -900; x < 900; x += 0.5) s.update(baseState({ vMax: 60, rMax: 150, center: { x, z: -300 }, velocity: { x: 15, z: 0 } }), "suburban", (t += 1 / 30));
      return s;
    };
    const [a, b] = [go(true), go(false)];
    expect(broken(a)).toBeGreaterThan(5);
    expect(b.states.map((s) => [s.dod, s.lean, s.brokenAt])).toEqual(a.states.map((s) => [s.dod, s.lean, s.brokenAt]));
    expect(b.checks).toBeLessThan(0.35 * a.checks);
  });
});

describe("Spec 23 — drawn, inspected and reported", () => {
  /** A line where pole 4 broke in a wind across it, `after` s ago. */
  const down = (after: number) => {
    const s = new PoleStand(Array.from({ length: 9 }, (_, i): PoleSpec => ({ id: i, line: 0, k: i, x: i * 42.5, z: 0, cls: 5, ground: 0.819, top: 0.483, age: 20, decayed: 0, wood: i === 4 ? 40_000 : 200_000, tie: 1e9, crossArm: 1e9, soil: 1e9, loose: 0 })));
    let t = 0;
    let broke = Infinity;
    while (t < broke + after) s.update(air(47, -90), "open", (t += 1 / 30), (b) => {
      broke = b.time;
      s.lay(b.index, { x: s.specs[4]!.x, y: 0.13, z: 0.13 }, [0, 0, 0, 1]);
    });
    return { s, t };
  };

  test("UTIL-05, REND-37: every wire is drawn between poles that hold it, or down to the ground, and none floats", () => {
    for (const after of [0.5, 5]) {
      const { s, t } = down(after);
      for (let i = 0; i < 8; i++)
        for (let w = 0; w < POLES.wires.length; w++) {
          const r = wireRun(s, i, w, t)!;
          const pts = Array.from({ length: 41 }, (_, k) => wireAt(r, k / 40));
          for (const [end, k, held] of [[i, 0, s.stands(i)], [i + 1, 40, s.stands(i + 1)]] as const) {
            const at = pts[k]!;
            if (held) {
              // On its pole, at its own height.
              expect(Math.hypot(at.x - s.specs[end]!.x, at.z)).toBeLessThan(1.2);
              expect(at.y).toBeCloseTo(POLES.wires[w]!.y, 1);
            } else if (after > POLES.hang) expect(at.y).toBeLessThan(0.1);
          }
          if (s.spans[i] === 1) {
            // Down: most of it lies on the ground, and from a standing pole it only goes down.
            expect(pts.filter((p) => p.y < 0.1).length).toBeGreaterThan(25);
            const from = s.stands(i) ? pts : [...pts].reverse();
            for (let k = 1; k < from.length; k++) expect(from[k]!.y).toBeLessThanOrEqual(from[k - 1]!.y + 1e-9);
          } else if (after > POLES.hang) for (const p of pts) expect(p.y).toBeGreaterThan(5.5);
        }
      expect(wireRun(s, 8, 0, t)).toBeNull();
    }
  });

  test("REND-37: a broken pole comes down over its fall and then lies flat, its arm with it", () => {
    const { s, t } = down(5);
    const at = (time: number) => {
      const p = polePose(s, 4, time);
      return { top: new THREE.Vector3(0, POLES.height, 0).applyQuaternion(p.rot).add(p.foot), arm: new THREE.Vector3(0, 0, 1).applyQuaternion(p.rot), falling: p.falling };
    };
    const t0 = s.states[4]!.brokenAt;
    expect(at(t0).top.y).toBeCloseTo(POLES.height, 1);
    expect(at(t0 + POLES.hang / 2).top.y).toBeLessThan(POLES.height * 0.95);
    expect(at(t0 + POLES.hang / 2).falling).toBe(true);
    const lying = at(t);
    expect(lying.falling).toBe(false);
    expect(lying.top.y).toBeLessThan(0.3);
    // (Toward +z, the way the wind blew.)
    expect(lying.top.z).toBeGreaterThan(10);
    expect(Math.abs(lying.arm.y)).toBeLessThan(0.02);
  });

  test("REND-36: each kind has its own shape within its real size, few enough triangles, and a simpler one from afar", () => {
    for (const kind of Object.keys(VEHICLES) as VehicleKind[]) {
      const v = VEHICLES[kind];
      const g = vehicleShape(kind, true).geometry(v.height);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(Math.abs(max.x - min.x - v.length)).toBeLessThan(0.25);
      expect(Math.abs(max.z - min.z - v.width)).toBeLessThan(0.1);
      expect(min.y).toBeCloseTo(-v.height / 2, 1);
      expect(max.y).toBeCloseTo(v.height / 2, 1);
      // Every triangle has an area (none is a sliver of nothing), and faces out of the convex kinds.
      expect(vehicleShape(kind, true).triangles).toBeLessThan(420);
      expect(vehicleShape(kind, false).triangles).toBeLessThan(50);
    }
  });

  test("REND-36: near vehicles are drawn in full, the rest simply, each at its own pose", () => {
    const yard = new VehicleYard([0, 1, 2].map((i): VehicleSpec => ({ id: i, kind: "sedan", place: "curb", x: 500 * i, z: 0, y: 0, yaw: 0, color: 0x112233, grip: 1 })));
    const layer = createVehicleLayer();
    layer.sync(yard, { x: 0, y: 5, z: 0 }, false);
    const [full, far] = layer.group.children as THREE.InstancedMesh[];
    // (Each has its slot among the far ones for good, of no size while it is near: REND-51.)
    const sized = (o: THREE.InstancedMesh) => Array.from({ length: o.count }, (_, i) => o.instanceMatrix.array[16 * i]).filter(Boolean).length;
    expect([sized(full!), sized(far!)]).toEqual([1, 2]);
    layer.sync(yard, { x: 500, y: 5, z: 0 }, false);
    const m = new THREE.Matrix4();
    full!.getMatrixAt(0, m);
    expect(m.elements[12]).toBe(500);
    yard.start(1, 3, 90);
    yard.move(1, [510, 1, 4], [0, 0, 0, 1], true);
    layer.sync(yard, { x: 500, y: 5, z: 0 }, false);
    full!.getMatrixAt(0, m);
    expect([m.elements[12], m.elements[14]]).toEqual([510, 4]);
  });

  test("VEH-09: a damaged vehicle near the camera is drawn by the mesh that bends, with its dents and broken windows; whole and far ones as before", () => {
    const yard = new VehicleYard([0, 1, 2, 3].map((i): VehicleSpec => ({ id: i, kind: "suv", place: "curb", x: i < 3 ? 10 * i : 900, z: 0, y: 0, yaw: 0, color: 0x112233, grip: 1 })));
    const layer = createVehicleLayer();
    layer.sync(yard, { x: 0, y: 5, z: 0 }, false);
    // Whole ones need nothing new.
    expect(layer.group.children.length).toBe(2);
    yard.dent(1, 3, 60_000, 2, 0.1);
    yard.dent(3, 0, 60_000, 2, 0);
    layer.sync(yard, { x: 0, y: 5, z: 0 }, false);
    const [full, far, hurt] = layer.group.children as THREE.InstancedMesh[];
    const sized = (o: THREE.InstancedMesh) => Array.from({ length: o.count }, (_, i) => o.instanceMatrix.array[16 * i]).filter(Boolean).length;
    expect([full, far, hurt].map((o) => sized(o!))).toEqual([2, 1, 1]);
    const m = new THREE.Matrix4();
    hurt!.getMatrixAt(0, m);
    expect(m.elements[12]).toBe(10);
    const read = (name: string) => [...(hurt!.geometry.attributes[name]!.array as Float32Array).slice(0, 4)];
    const st = yard.states[1]!;
    expect(read("iSides")).toEqual(st.dents.slice(0, 4).map(Math.fround));
    expect(read("iAlong")[3]).toBeCloseTo(0.1, 5);
    expect(read("iRoof")[2]).toBe(brokenWindows("suv", 1, st.dents, st.dentAt));
    expect(read("iRoof")[2]).toBeGreaterThan(0);
    // Upside down on a roof that is pushed in, it lies lower by what all of that roof gave way, and no more.
    const h = VEHICLES.suv.height / 2;
    yard.move(1, [10, h, 0], [1, 0, 0, 0], false);
    Object.assign(yard.states[1]!, { dents: [0, 0, 0, 0, 0.4], dentAt: [0, 0, 0, 0, 0] });
    layer.sync(yard, { x: 0, y: 5, z: 0 }, false);
    hurt!.getMatrixAt(0, m);
    expect(h - m.elements[13]!).toBeGreaterThan(0.15);
    expect(h - m.elements[13]!).toBeLessThan(0.4);
    yard.move(1, [10, h, 0], [0, 0, 0, 1], false);
    layer.sync(yard, { x: 0, y: 5, z: 0 }, false);
    hurt!.getMatrixAt(0, m);
    expect(m.elements[13]).toBeCloseTo(h, 5);
  });

  test("VEH-09: the mesh that bends has every window in its place, no gaps where triangles meet, and few enough of them", () => {
    for (const kind of Object.keys(VEHICLES) as VehicleKind[]) {
      const shape = vehicleShape(kind, true, HURT_EDGE[kind]);
      expect(shape.triangles, kind).toBeLessThan(2500);
      const g = shape.geometry(VEHICLES[kind].height);
      const [pos, on] = [g.attributes.position!, g.attributes.aOn!];
      const seen = new Map<number, { x: number; z: number; n: number }>();
      for (let i = 0; i < pos.count; i++) {
        const w = on.getX(i) - 1;
        if (w < 0) continue;
        const s = seen.get(w) ?? seen.set(w, { x: 0, z: 0, n: 0 }).get(w)!;
        s.x += pos.getX(i);
        s.z += pos.getZ(i);
        s.n++;
      }
      // One tag for each window `brokenWindows` knows, each on its own side.
      expect([...seen.keys()].sort((a, b) => a - b), kind).toEqual(Array.from({ length: windowCount(kind) }, (_, i) => i));
      if (!seen.size) continue;
      const side = (windowCount(kind) - 2) / 2;
      const at = (w: number) => ({ x: seen.get(w)!.x / seen.get(w)!.n, z: seen.get(w)!.z / seen.get(w)!.n });
      expect(at(0).x).toBeGreaterThan(at(1).x);
      for (let k = 0; k < side; k++) {
        expect(at(2 + k).z).toBeGreaterThan(0.3);
        expect(at(2 + side + k).z).toBeLessThan(-0.3);
        // From the rear on.
        if (k) expect(at(2 + k).x).toBeGreaterThan(at(1 + k).x);
      }
    }
  });

  test("INST-25: the inspector's cards say what a pole and a vehicle are, what happened and why", () => {
    const { s } = down(5);
    expect(poleCard(s, 0, 40)).toContain("Intact");
    const c = poleCard(s, 4, 40);
    for (const t of ["DOD 4", "Broken wood poles", "118 mph", "EF2", "class 5", "DI 24", "by the wind on it"]) expect(c).toContain(t);
    const yard = new VehicleYard([{ id: 0, kind: "suv", place: "garage", x: 0, z: 0, y: 0.15, yaw: 0, color: 0, grip: 1 }]);
    expect(vehicleCard(yard, 0)).toContain("Where it was parked");
    yard.start(0, 12, 0);
    yard.move(0, [14, 0.9, 0], [0.707, 0, 0, 0.707], false);
    const v = vehicleCard(yard, 0);
    for (const t of ["SUV", "Rolled over", "2,100 kg", "in a garage", "when something hit it", "14 m"]) expect(v).toContain(t);
    expect(v).not.toContain("Pushed in");
    // (VEH-09) Hit on its right side and roof.
    Object.assign(yard.states[0]!, { dents: [0, 0, 0, 0.3, 0.2] });
    const hit = vehicleCard(yard, 0);
    for (const t of ["Pushed in", "right side 30 cm, roof 20 cm", "Windows broken", "of 8"]) expect(hit).toContain(t);
  });

  test("INST-25: a pointer dead on a pole is on it, and one beside it is as far off as it looks", () => {
    // (Rounding can make the squared distance of a dead-on ray a hair below zero: its root is NaN, and the pole was missed.)
    const foot = new THREE.Vector3(609, 0, -305);
    const top = new THREE.Vector3(609, POLES.height, -305);
    const on = new THREE.Vector3();
    for (let i = 0; i < 2000; i++) {
      const a = i * 2.39996;
      const eye = new THREE.Vector3(609 + (10 + (i % 200)) * Math.cos(a), 3 + (i % 57), -305 + (10 + (i % 200)) * Math.sin(a));
      const at = new THREE.Vector3(609, (i % 97) / 10, -305);
      expect(poleGap(eye, at.clone().sub(eye).normalize(), foot, top, on)).toBeLessThan(1e-3);
      // Half a meter to the side.
      const beside = at.clone().add(new THREE.Vector3(0.5 * Math.sin(a), 0, -0.5 * Math.cos(a)));
      expect(poleGap(eye, beside.sub(eye).normalize(), foot, top, on)).toBeCloseTo(0.5, 1);
    }
  });

  test("REP-27: the report counts poles by DI 24 and vehicles by what became of them", () => {
    const sim = createSim({ town: "mixed", trees: false, area: { x: 239, z: 440, radius: 160 } }, 1);
    const rec = new StormRecorder(sim, {});
    const { poles, vehicles } = sim.world;
    expect(poles!.specs.length).toBeGreaterThan(3);
    Object.assign(poles!.states[0]!, { dod: 4, brokenAt: 5, mph: 101, by: "tree" });
    Object.assign(poles!.states[1]!, { dod: 1, peak: 84 });
    vehicles!.start(0, 6, 95);
    vehicles!.move(0, [vehicles!.specs[0]!.x + 30, 0.7, vehicles!.specs[0]!.z], [0, 0, 0, 1], false);
    const r = rec.record();
    const R = buildReport(r, buildSurvey(r), { preliminary: true });
    const S = R.stats.street!;
    expect(S.poles.rows.map((d) => d.count)).toEqual([1, 0, 0, 1]);
    expect(S.poles.rows[3]).toMatchObject({ mph: 118, ef: 2 });
    expect(S.poles.brokenBy).toEqual([{ by: "a falling tree", count: 1 }]);
    expect(S.vehicles.total).toBe(vehicles!.specs.length);
    expect(S.vehicles.rows.reduce((a, v) => a + v.moved, 0)).toBe(1);
    expect(S.vehicles.farthest!.moved).toBeCloseTo(30, 1);
    // They don't rate the tornado.
    expect(R.event.rating).toBeNull();
    expect(renderReport(R)).toContain("Power poles and vehicles");
    // The houses-only town has neither.
    const plain = new StormRecorder(createSim({ trees: false, area: { x: 0, z: 0, radius: 60 } }, 1), {}).record();
    expect(plain.street).toBeUndefined();
    expect(buildReport(plain, buildSurvey(plain), { preliminary: true }).stats.street).toBeNull();
  }, 30_000);

  test("SIM-17: the app's mirror follows poles, spans and vehicles", () => {
    const sim = createSim({ town: "mixed" }, 1);
    const host = new SimHost(sim);
    let mirror!: SimMirror;
    const send = (m: ToHost) => {
      const r = host.handle(structuredClone(m));
      if (r) mirror.receive(structuredClone(r) as FrameMsg);
    };
    mirror = new SimMirror(send);
    mirror.receive(structuredClone(host.frame()));
    const P = sim.world.poles!;
    const V = sim.world.vehicles!;
    expect(mirror.world.poles!.specs).toEqual(P.specs);
    expect(mirror.world.vehicles!.specs).toEqual(V.specs);
    let t = 0;
    for (let k = 0; k < 120; k++) P.update(air(60, -90), "open", (t += 1 / 30), (b) => P.lay(b.index, { x: 1, y: 2, z: 3 }, [0, 0, 0, 1]));
    V.start(5, 1, 0);
    V.move(5, [1, 2, 3], [0, 0, 0, 1], true);
    V.dent(5, 2, 40_000, 2, 0.2);
    mirror.advance(0);
    const plain = (x: unknown) => JSON.parse(JSON.stringify(x, (_, v) => (typeof v === "number" ? Math.round(v * 1e3) / 1e3 : v)));
    expect(plain(mirror.world.poles!.states)).toEqual(plain(P.states));
    expect([...mirror.world.poles!.spans]).toEqual([...P.spans]);
    expect(P.states.some((q) => q.dod >= 4)).toBe(true);
    expect(plain(mirror.world.vehicles!.states)).toEqual(plain(V.states));
  }, 30_000);
});

describe("Spec 23 — vehicles as bodies", () => {
  beforeAll(() => initRapier());

  test("VEH-04: a vehicle stands below its limits and moves above them, with its own mass", () => {
    // Broadside to a wind along +x: its nose along z.
    for (const kind of ["sedan", "pickup", "bus", "trailer"] as const) {
      const limit = vehicleLimits(VEHICLES[kind], 0, 1);
      const u = speedOf(Math.min(limit.wheel, limit.over, limit.slide));
      // (The wind there at the height the tests took it, from its 10 m value over open country.)
      const at10 = (ms: number) => {
        const k = windAt({ x: 0, y: VEHICLES[kind].windY, z: 0 }, air(100), "open");
        return (ms / Math.hypot(k.x, k.z)) * 100;
      };
      const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, kind, 0, 0, Math.PI / 2)], paving: null });
      run(h, air(at10(0.95 * u)), 2);
      expect(h.count, kind).toBe(0);
      // (Turned end on it may hold again, and is parked there.)
      let mass = 0;
      run(h, air(at10(1.15 * u)), 4, 2, () => (mass = (h as unknown as { bodies: { body: { mass(): number } }[] }).bodies[0]?.body.mass() ?? mass));
      expect(mass).toBeCloseTo(VEHICLES[kind].mass, 0);
      expect(at(h, 0).x, kind).toBeGreaterThan(1);
      h.dispose();
    }
  });

  test("VEH-04: on pavement a strong wind slides a sedan upright; on a lawn its tires dig in and it rolls, and comes to rest on the ground", () => {
    const paving = sharedTown("mixed").paving!;
    const go = (soft: boolean) => {
      // (Out here, past the town, there is no pavement.)
      const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "sedan", 1450, 1450, Math.PI / 2)], paving: soft ? paving : null });
      let up = 1;
      const s = { ...air(105), center: { x: 1450, z: 1450 } };
      let t = run(h, s, 4, 0, () => {
        const q = (h as unknown as { bodies: { p: Piece }[] }).bodies[0]?.p.q;
        if (q) up = Math.min(up, 1 - 2 * (q[0] ** 2 + q[2] ** 2));
      });
      const x = at(h, 0).x - 1450;
      t = run(h, { ...air(0), center: s.center }, 8, t);
      const y = at(h, 0).y;
      h.dispose();
      return { x, up, y };
    };
    const slid = go(false);
    expect(slid.x).toBeGreaterThan(20);
    expect(slid.up).toBeGreaterThan(0.95);
    const rolled = go(true);
    expect(rolled.up).toBeLessThan(0.1);
    const v = VEHICLES.sedan;
    for (const r of [slid, rolled]) {
      expect(r.y).toBeLessThan(v.width / 2 + 0.1);
      expect(r.y).toBeGreaterThan(v.height / 2 - 0.1);
    }
  });

  test("VEH-04: in a full world a car the wind moves keeps going: what sleeps or creeps makes room for it", () => {
    const most = HEAVY.maxBodies;
    const go = (cap: number) => {
      (HEAVY as { maxBodies: number }).maxBodies = cap;
      try {
        const h = new HeavyDebris([], () => [], DT, [], { specs: Array.from({ length: 6 }, (_, i) => vehicle(i, "sedan", 0, 10 * i, Math.PI / 2)), paving: null });
        run(h, air(100), 4);
        const x = Array.from({ length: 6 }, (_, i) => at(h, i).x);
        h.dispose();
        return x;
      } finally {
        (HEAVY as { maxBodies: number }).maxBodies = most;
      }
    };
    const free = go(most);
    for (const x of free) expect(x).toBeGreaterThan(5);
    expect(go(2)).toEqual(free);
  });

  test("VEH-04: a parked car is shoved by what hits it, and a heavy one stops it", () => {
    // A sedan sliding at 12 m/s into the side of a parked one, and into a bus.
    const shove = (kind: VehicleKind) => {
      const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "sedan", 0, 0, 0), vehicle(1, kind, 8, 0, Math.PI / 2)], paving: null });
      (h as unknown as { setOff(i: number, mph: number): void }).setOff(0, 100);
      (h as unknown as { bodies: { body: { setLinvel(v: object, w: boolean): void } }[] }).bodies[0]!.body.setLinvel({ x: 12, y: 0, z: 0 }, true);
      run(h, air(0), 5);
      const out = { hitter: at(h, 0).x, hit: at(h, 1).x - 8, started: h.started.map((s) => s.i) };
      h.dispose();
      return out;
    };
    const car = shove("sedan");
    expect(car.started).toEqual([0, 1]);
    expect(car.hit).toBeGreaterThan(0.3);
    // It never drove through: its nose is behind the other's near side.
    expect(car.hitter + VEHICLES.sedan.length / 2).toBeLessThan(8 + car.hit - VEHICLES.sedan.width / 2 + 0.3);
    const bus = shove("bus");
    expect(bus.hit).toBeLessThan(0.5 * car.hit);
    expect(bus.hitter + VEHICLES.sedan.length / 2).toBeLessThan(8 + bus.hit - VEHICLES.bus.width / 2 + 0.3);
  });

  /** A wall panel with its middle at `pos`, turned by `q`. */
  const panelAt = (id: number, pos: { x: number; y: number; z: number }, q: [number, number, number, number]): Piece =>
    ({ id, kind: "wallPanel", def: sheet("Wall panel", 2.4, 1.2, 0.15, 90), pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, q, spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true }) as unknown as Piece;
  const { height, width } = VEHICLES.suv;
  // On its roof; leaning on its side (it faces along x) at 30° from upright; and one clear of it.
  const onAndBy = () => {
    const a = Math.PI / 3;
    return [
      panelAt(1, { x: 0, y: height + 0.08, z: 0 }, [0, 0, 0, 1]),
      panelAt(2, { x: 0, y: 0.6, z: width / 2 + 0.4 }, [Math.sin(a / 2), 0, 0, Math.cos(a / 2)]),
      panelAt(3, { x: 12, y: 0.08, z: 0 }, [0, 0, 0, 1]),
    ];
  };

  test("VEH-07: what came to rest on or against a vehicle goes back to the heavy world when it leaves; one clear of it stays", () => {
    const yard = new VehicleYard([vehicle(0, "suv", 0, 0, 0)]);
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => void taken.push(p) };
    for (const p of onAndBy()) {
      Object.assign(p, { rigid: false, resting: true, settleNow: true });
      field.pieces.push(p);
    }
    field.step(DT * 2, air(0), "open", false, 1, Infinity, { near: () => [], vehiclesNear: yard.near });
    const shown = () => [...field.pieces, ...field.settled].filter((p) => !p.hidden).length;
    expect(shown()).toBe(3);
    const go = (x: number) => {
      yard.move(0, [x, yard.states[0]!.pos[1], 0], yard.states[0]!.q as [number, number, number, number], true);
      const [px, py, pz] = yard.states[0]!.pos;
      field.vehicleMoved(0, { x: px, y: py, z: pz }, 1);
    };
    go(0.05);
    expect(taken).toEqual([]);
    go(1);
    expect(taken.map((p) => p.pos)).toEqual(onAndBy().slice(0, 2).map((p) => p.pos));
    expect(taken.every((p) => p.rigid)).toBe(true);
    // Once: each is there one time only.
    go(2);
    expect([taken.length, shown()]).toEqual([2, 3]);
  });

  test("DEB-54: a parked car about to be hit has the wall behind it: pushed at it, the car stops there", () => {
    const house = exactHouse({}, 0, false);
    const face = house.x + house.width / 2;
    // Its nose 0.3 m from the wall; a panel comes for its tail from 12 m off.
    const car = vehicle(0, "sedan", face + VEHICLES.sedan.length / 2 + 0.3, 0, 0);
    const h = new HeavyDebris([house], () => [house], DT, [], { specs: [car], paving: null });
    const ram = panelAt(1, { x: face + 17, y: 0.7, z: 0 }, [0, 0, 0, 1]);
    h.take(Object.assign(ram, { def: { ...ram.def, mass: 1500 }, vel: { x: -45, y: 0, z: 0 } }), { id: -1 }, 0);
    for (let k = 1; k <= 90; k++) {
      h.step(air(0), "open", k * DT);
      const p = at(h, 0);
      expect(p.x - VEHICLES.sedan.length / 2, `step ${k}`).toBeGreaterThan(face - 0.15);
    }
    expect(Math.abs(at(h, 0).x - car.x)).toBeGreaterThan(0.1);
    h.dispose();
  });

  test("VEH-07: a panel asleep on a parked car falls to the ground when the car is driven from under it", () => {
    const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "suv", 0, 0, 0), vehicle(1, "suv", -30, 0, 0)], paving: null });
    const [p] = onAndBy();
    p!.pos.y += 0.05;
    h.take(p!, { id: -1 }, 0);
    let t = run(h, air(0), 1.5);
    expect(p!.pos.y).toBeGreaterThan(height);
    // A second one knocks the first away.
    (h as unknown as { setOff(i: number, mph: number, vel: object): void }).setOff(1, 100, { x: 28, y: 0, z: 0 });
    t = run(h, air(0), 8, t);
    expect(at(h, 0).x).toBeGreaterThan(4);
    // Flat on the ground, or still held by one of the two.
    const held = [0, 1].some((i) => touchesVehicle(p!, { id: i, pos: at(h, i), q: qOf(h, i), half: { x: VEHICLES.suv.length / 2, y: height / 2, z: width / 2 } }, 0.05));
    expect(held || p!.pos.y < 0.1, `${p!.pos.y}`).toBe(true);
    expect(p!.pos.y).toBeLessThan(height);
    h.dispose();
  });

  test("DEB-51: in a full world a panel still tipping over is let fall first; one propped on a car keeps its tilt", () => {
    const most = HEAVY.maxBodies;
    (HEAVY as { maxBodies: number }).maxBodies = 0;
    try {
      const up = (p: Piece) => Math.abs(1 - 2 * (p.q[0] ** 2 + p.q[2] ** 2));
      // On its lower edge, 25° from upright, with nothing by it.
      const tilt = (id: number, z: number, deg: number) => {
        const a = ((90 - deg) * Math.PI) / 180;
        return panelAt(id, { x: 0, y: 0.6 * Math.sin(a) + 0.075 * Math.cos(a), z }, [Math.sin(a / 2), 0, 0, Math.cos(a / 2)]);
      };
      const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "suv", 0, 0, 0)], paving: null });
      const [free, propped] = [tilt(1, 20, 25), onAndBy()[1]!];
      expect(up(free)).toBeLessThan(0.5);
      h.take(free, { id: -1 }, 0);
      h.take(propped, { id: -1 }, 0);
      run(h, air(0), 5);
      expect(h.count).toBe(0);
      expect(up(free)).toBeGreaterThan(0.99);
      expect(up(propped)).toBeGreaterThan(0.2);
      expect(up(propped)).toBeLessThan(0.9);
      h.dispose();
    } finally {
      (HEAVY as { maxBodies: number }).maxBodies = most;
    }
  });

  test("VEH-04: a parked car turned in place by a push has moved, though its middle hasn't; a hair's turn hasn't", () => {
    for (const [deg, moved] of [[8, true], [0.5, false]] as const) {
      const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "suv", 0, 0, 0)], paving: null });
      const inside = h as unknown as { solid(i: number, steps: number): void; parked: { standBy: Map<number, { body: { setRotation(q: object, wake: boolean): void } }> } };
      // (Something falls elsewhere: with nothing loose at all, the engine rests.)
      h.take(panelAt(9, { x: 40, y: 8, z: 0 }, [0, 0, 0, 1]), { id: -1 }, 0);
      run(h, air(0), DT);
      inside.solid(0, 1000);
      const a = (deg * Math.PI) / 360;
      inside.parked.standBy.get(0)!.body.setRotation({ x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) }, true);
      run(h, air(0), 2);
      // Where the sim and the picture have it: as it stands, whichever it is by now (a body, or parked again).
      const turned = (2 * Math.asin(Math.abs(qOf(h, 0)[1]!)) * 180) / Math.PI;
      if (moved) expect(turned).toBeCloseTo(deg, 0);
      else expect(turned).toBe(0);
      h.dispose();
    }
  });

  test("VEH-04: a car thrown at a house or a store hits it with its momentum and never passes through", () => {
    const house = structuredClone(sharedTown("houses").buildings[0]!);
    for (const speed of [10, 20, 30]) {
      const h = new HeavyDebris([house], () => [house], DT, [], { specs: [vehicle(0, "suv", house.x - 25, house.z, 0)], paving: null });
      const mon = new PassThroughMonitor([house]);
      (h as unknown as { setOff(i: number, mph: number): void }).setOff(0, 100);
      (h as unknown as { bodies: { body: { setLinvel(v: object, w: boolean): void } }[] }).bodies[0]!.body.setLinvel({ x: speed, y: 6, z: 0 }, true);
      run(h, air(0), 4, 0, () => mon.observe(0, [{ key: "0", source: "debris", label: "SUV", pos: { ...at(h, 0) } }]));
      expect(mon.violations).toEqual([]);
      const hit = h.hits.find((x) => x.house === 0);
      if (speed >= 20) {
        expect(hit!.mass).toBe(VEHICLES.suv.mass);
        expect(hit!.vn).toBeGreaterThan(0.3 * speed);
        // (Thrown up at 6 m/s, it is coming down again.)
        expect(hit!.vn).toBeLessThan(1.1 * Math.hypot(speed, 6));
      }
      h.dispose();
    }
    const store = createBlockBuilding({ ...randomBlockSpec("bigBox", 100_001, createRng(1), 0, 0, 0) });
    for (const kind of ["sedan", "trailer"] as const) {
      const h = new HeavyDebris([], () => [], DT, [store], { specs: [vehicle(0, kind, 0, store.depth / 2 + 25, Math.PI / 2)], paving: null });
      const mon = new PassThroughMonitor([], [store]);
      (h as unknown as { setOff(i: number, mph: number): void }).setOff(0, 100);
      (h as unknown as { bodies: { body: { setLinvel(v: object, w: boolean): void } }[] }).bodies[0]!.body.setLinvel({ x: 0, y: 3, z: -25 }, true);
      run(h, air(0), 4, 0, () => mon.observe(0, [{ key: "0", source: "debris", label: kind, pos: { ...at(h, 0) } }]));
      expect(mon.violations).toEqual([]);
      expect(h.hits.some((x) => x.mass === VEHICLES[kind].mass)).toBe(true);
      h.dispose();
    }
  });

  test("VEH-04: a car's hit on a house is the momentum it lost there, also when the solver spreads it over steps", () => {
    const house = structuredClone(sharedTown("houses").buildings[0]!);
    for (const speed of [14.5, 20.5, 22, 26.5, 31]) {
      const h = new HeavyDebris([house], () => [house], DT, [], { specs: [vehicle(0, "sedan", house.x - 25, house.z, 0)], paving: null });
      (h as unknown as { setOff(i: number, mph: number): void }).setOff(0, 100);
      const { body } = (h as unknown as { bodies: { body: { setLinvel(v: object, w: boolean): void; linvel(): { x: number; y: number; z: number } } }[] }).bodies[0]!;
      body.setLinvel({ x: speed, y: 6, z: 0 }, true);
      const v = [body.linvel()];
      run(h, air(0), 2, 0, () => void (h.count && v.push(body.linvel())));
      // (What it lost over the three steps of the hit.)
      const lost = Math.max(...v.slice(3).map((a, i) => Math.hypot(a.x - v[i]!.x, a.y - v[i]!.y, a.z - v[i]!.z)));
      const hit = h.hits.find((x) => x.house === 0)!;
      expect(hit.vn / lost, `${speed} m/s`).toBeGreaterThan(0.75);
      expect(hit.vn / lost, `${speed} m/s`).toBeLessThan(1.05);
      h.dispose();
    }
  });

  test("VEH-10: a vehicle on its wheels hits a house's wall nose or tail first at its own speed; sideways its wheels meet the slab", () => {
    const house = structuredClone(sharedTown("houses").buildings[0]!);
    const go = (kind: VehicleKind, yaw: number, speed: number) => {
      const long = Math.abs(Math.cos(yaw)) > 0.5;
      const reach = (long ? VEHICLES[kind].length : VEHICLES[kind].width) / 2;
      const h = new HeavyDebris([house], () => [house], DT, [], { specs: [vehicle(0, kind, house.x - house.width / 2 - 4 - reach, house.z + 2, yaw)], paving: null });
      (h as unknown as { setOff(i: number, mph: number): void }).setOff(0, 100);
      const { body } = (h as unknown as { bodies: { body: { setLinvel(v: object, w: boolean): void; linvel(): { x: number } } }[] }).bodies[0]!;
      body.setLinvel({ x: speed, y: 0, z: 0 }, true);
      let into = -Infinity;
      const v = [speed];
      run(h, air(0), 2, 0, () => {
        if (!h.hits.length && h.count) v.push(body.linvel().x);
        // How far its leading side is past the wall's outer face (standing up, not turned by the crash yet).
        if (h.hits.length === 0) into = Math.max(into, at(h, 0).x + reach - (house.x - house.width / 2));
      });
      const hit = h.hits.find((x) => x.house === 0);
      h.dispose();
      // (The hit is known three steps after they met.)
      return { hit: hit ? hit.vn / v.at(-4)! : 0, into };
    };
    for (const kind of ["sedan", "suv", "pickup", "van", "bus"] as const)
      for (const yaw of [0, Math.PI]) {
        const r = go(kind, yaw, 15);
        expect(r.hit, kind).toBeGreaterThan(0.75);
        expect(r.hit, kind).toBeLessThan(1.1);
        expect(r.into, kind).toBeLessThan(0.05);
      }
    expect(go("sedan", Math.PI / 2, 8).hit).toBe(0);
    // Its boxes make up its size, and leave out what is under its bumpers.
    for (const kind of Object.keys(VEHICLES) as VehicleKind[]) {
      const { length: L, height: H, width: W, overhang } = VEHICLES[kind];
      const b = boxesOf(VEHICLES[kind]);
      const span = (axis: "x" | "y" | "z") => [Math.min(...b.map((k) => k.c[axis] - k.h[axis])), Math.max(...b.map((k) => k.c[axis] + k.h[axis]))];
      for (const [axis, size] of [["x", L], ["y", H], ["z", W]] as const) {
        expect(span(axis)[0]).toBeCloseTo(-size / 2, 6);
        expect(span(axis)[1]).toBeCloseTo(size / 2, 6);
      }
      const low = b.at(-1)!;
      expect(low.c.x + low.h.x).toBeCloseTo(L / 2 - overhang[0], 6);
      expect(low.c.x - low.h.x).toBeCloseTo(-L / 2 + overhang[1], 6);
    }
  });

  test("VEH-11: a sliding house pushes the car in its garage along at its walls' speed, whether or not a loose piece is near", () => {
    const w = sharedTown("mixed"); // (its houses are copied before anything is done to them)
    const specs = w.vehicles!.specs.filter((s) => s.place === "garage" && w.buildings.some((b) => b.id === s.house)).slice(0, 6);
    let pushed = 0;
    for (const s of specs)
      for (const [dx, dz] of [[1, 0.3], [-1, 0.3], [0.3, 1], [0.3, -1]] as const)
        for (const piece of [Infinity, 60]) {
          const b = structuredClone(w.buildings.find((q) => q.id === s.house)!);
          const h = new HeavyDebris([b], () => [b], DT, [], { specs: [{ ...s, id: 0 }], paving: null });
          b.slide = newSlide({ x: dx, y: 0, z: dz });
          h.slides(b);
          b.rev++;
          const top = 2 * Math.hypot(b.slide.x, b.slide.z) / SLIDE.time;
          let fastest = 0;
          let i = 0;
          run(h, air(0), 2.2, 0, () => {
            // One flies up over the house when it is two thirds of the way.
            if (i++ === piece) h.take(panelAt(1, { x: b.x, y: 9, z: b.z }, [0, 0, 0, 1]), { id: -1 }, 0);
            const car = (h as unknown as { bodies: { vehicle?: object; p: Piece }[] }).bodies.find((q) => q.vehicle);
            if (car) fastest = Math.max(fastest, Math.hypot(car.p.vel.x, car.p.vel.y, car.p.vel.z));
          });
          const hits = h.hits.filter((x) => x.label === VEHICLES[s.kind].label).map((x) => x.vn);
          expect(Math.max(0, ...hits), `house ${b.id}`).toBeLessThan(2 * top);
          expect(fastest, `house ${b.id}`).toBeLessThan(2 * top);
          // Its middle is still inside the walls, where they are now.
          const c = at(h, 0);
          const [x, z] = [c.x - b.x - b.shift!.x, c.z - b.z - b.shift!.z];
          expect(Math.abs(x * Math.cos(b.yaw) - z * Math.sin(b.yaw)), `house ${b.id}`).toBeLessThan(b.width / 2);
          expect(Math.abs(x * Math.sin(b.yaw) + z * Math.cos(b.yaw)), `house ${b.id}`).toBeLessThan(b.depth / 2);
          if (Math.hypot(c.x - s.x, c.z - s.z) > 0.2) pushed++;
          h.dispose();
        }
    expect(pushed).toBeGreaterThan(24);
  });

  test("VEH-08: a side goes in by the energy it took up over its width, a roof as a spring, and hits add up", () => {
    // CRASH3 for a compact car: A·C + B·C²/2 per meter; 30 cm over 1.8 m takes 61 kJ.
    const E = 1.8 * (55_600 * 0.3 + (386_600 * 0.09) / 2);
    expect(pushedIn("sedan", 0, 0, E, 1.8)).toBeCloseTo(0.3, 6);
    expect(pushedIn("sedan", 0, pushedIn("sedan", 0, 0, E / 3, 1.8), (2 * E) / 3, 1.8)).toBeCloseTo(0.3, 6);
    // Narrower: deeper. Never past what the shape can show.
    expect(pushedIn("sedan", 0, 0, E, 0.6)).toBeGreaterThan(0.5);
    for (const side of [0, 1, 2, 3, ROOF]) expect(pushedIn("bus", side, 0, 1e9, 1)).toBe(VEHICLE_DAMAGE.most[side]);
    // The roof holds three times the car's weight at 127 mm.
    expect(pushedIn("suv", ROOF, 0, (3 * 2100 * 9.80665 * 0.127) / 2, 1)).toBeCloseTo(0.127, 3);
    // A push along the car's own axes, and from below.
    expect([{ x: -1, y: 0, z: 0 }, { x: 1, y: 0.2, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0.3, y: 0, z: -1 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 }].map(sideHit)).toEqual([0, 1, 2, 3, ROOF, -1]);
  });

  test("VEH-08: windows break on the side that is pushed in, those by the hit first, and all with a crushed roof", () => {
    const none = [0, 0, 0, 0, 0];
    const at = (side: number, depth: number) => none.map((_, i) => (i === side ? depth : 0));
    expect(brokenWindows("suv", 1, none, none)).toBe(0);
    // The windshield is window 0, the rear one 1, then the right side's three from the rear on, and the left's.
    expect(brokenWindows("suv", 1, at(0, 0.4), none)).toBe(1);
    expect(brokenWindows("suv", 1, at(1, 0.4), none)).toBe(2);
    expect(brokenWindows("suv", 1, at(3, 0.4), none)).toBe(0b11100);
    expect(brokenWindows("suv", 1, at(2, 0.4), none)).toBe(0b11100000);
    expect(brokenWindows("suv", 1, at(ROOF, 0.4), none)).toBe(2 ** windowCount("suv") - 1);
    expect(brokenWindows("trailer", 1, at(2, 0.4), none)).toBe(0);
    // A light push at the rear end of the right side: over many cars, more rear windows than front ones.
    let [rear, front] = [0, 0];
    for (let id = 0; id < 400; id++) {
      const b = brokenWindows("suv", id, at(3, 0.09), [0, 0, 0, -0.4, 0]);
      rear += (b >> 2) & 1;
      front += (b >> 4) & 1;
      // Harder never mends one.
      expect(brokenWindows("suv", id, at(3, 0.15), [0, 0, 0, -0.4, 0]) & b).toBe(b);
    }
    expect(rear).toBeGreaterThan(150);
    expect(front).toBeLessThan(rear / 4);
  });

  test("VEH-08: the engine's hits dent the side they land on, deeper when faster; a touch and the wind leave none", () => {
    const go = (speed: number, kind: VehicleKind = "sedan") => {
      // A car driven nose first into another's left side: it stands across its way.
      const specs = [vehicle(0, "sedan", 0, 0, 0), vehicle(1, kind, 6, 0, -Math.PI / 2)];
      const h = new HeavyDebris([], () => [], DT, [], { specs, paving: null });
      const yard = new VehicleYard(specs);
      (h as unknown as { setOff(i: number, mph: number): void }).setOff(0, 100);
      (h as unknown as { bodies: { body: { setLinvel(v: object, w: boolean): void } }[] }).bodies[0]!.body.setLinvel({ x: speed, y: 0, z: 0 }, true);
      run(h, air(0), 2);
      for (let o = 0; o < h.dents.length; o += 5) yard.dent(...(h.dents.slice(o, o + 5) as [number, number, number, number, number]));
      h.dispose();
      return yard.states.map((s) => s.dents);
    };
    const [a, b] = go(14);
    const hit = b!.findIndex((d) => d > 0);
    expect([2, 3]).toContain(hit);
    expect(a!.map((d) => d > 0)).toEqual([true, false, false, false, false]);
    expect(b!.filter((d) => d > 0).length).toBe(1);
    expect(a![0]).toBeGreaterThan(0.1);
    expect(a![0]).toBeLessThan(0.45);
    expect(go(22)[0]![0]).toBeGreaterThan(a![0]! * 1.2);
    // Under 5 mph: nothing.
    expect(go(1.8).flat().every((d) => d === 0)).toBe(true);
    // Slid by the wind on a street, touching nothing: whole.
    const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "sedan", 0, 0, Math.PI / 2)], paving: null });
    run(h, air(100), 3);
    expect(at(h, 0).x).toBeGreaterThan(5);
    expect(h.dents).toEqual([]);
    h.dispose();
  });

  test("VEH-08: a car's nose is pushed in by the house it hits, and a parked one's roof by the slab that lands on it", () => {
    const house = structuredClone(sharedTown("houses").buildings[0]!);
    const h = new HeavyDebris([house], () => [house], DT, [], { specs: [vehicle(0, "suv", house.x - 25, house.z, 0)], paving: null });
    (h as unknown as { setOff(i: number, mph: number): void }).setOff(0, 100);
    (h as unknown as { bodies: { body: { setLinvel(v: object, w: boolean): void } }[] }).bodies[0]!.body.setLinvel({ x: 20, y: 6, z: 0 }, true);
    run(h, air(0), 2);
    expect(h.dents.slice(0, 2)).toEqual([0, 0]);
    expect(h.dents[2]).toBeGreaterThan(20_000);
    h.dispose();
    const g = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "suv", 0, 0, 0)], paving: null });
    const slab = panelAt(1, { x: -0.8, y: 5, z: 0 }, [0, 0, 0, 1]);
    slab.vel.y = -14;
    g.take(slab, { id: -1 }, 0);
    run(g, air(0), 1);
    expect(g.dents.slice(0, 2)).toEqual([0, ROOF]);
    // Behind its middle.
    expect(g.dents[4]).toBeLessThan(0);
    g.dispose();
  });

  test("VEH-06: a car in a garage stands while the garage's door, walls and roof hold, and moves once they don't", () => {
    const w = sharedTown("mixed"); // (its house is copied before anything is done to it)
    const spec = w.vehicles!.specs.find((v) => v.place === "garage")!;
    const b = w.buildings.find((h) => h.id === spec.house)!;
    const near = { ...air(140), center: { x: b.x, z: b.z } };
    const gone = { part: "wallPanel", index: 0, time: 0, load: 0, capacity: 0, mph: 0, sign: 1, wind: { x: 0, y: 0, z: 0 } } as const;
    const go = (more: (c: typeof b) => void) => {
      const c = structuredClone(b);
      more(c);
      const h = new HeavyDebris([c], () => [c], DT, [], { specs: [{ ...spec, id: 0 }], paving: null });
      // Wind into the garage's door.
      run(h, { ...near, tunnel: { ...near.tunnel!, dirDeg: (spec.yaw * 180) / Math.PI } }, 3);
      const n = new Set(h.started.map((s) => s.i)).size;
      h.dispose();
      return n;
    };
    expect(go(() => {})).toBe(0);
    // The door alone: the wind has no way through.
    expect(go((c) => (c.garage!.failed = gone))).toBe(0);
    // With the roof off or the walls down too, it does.
    expect(go((c) => {
      c.garage!.failed = gone;
      for (const p of c.panels) p.failed = gone;
      for (const r of c.bays) r.failed = gone;
      for (const d of c.sections) d.deck = gone;
    })).toBe(1);
  });
});

describe("Spec 23 — the validation checks' shared storm passes", () => {
  test("VEH-12: shared passes run once, when first asked for, and every check gets the same result", async () => {
    let runs = 0;
    const setup = sharedSetup("two passes", 5, async () => ({ run: ++runs }));
    expect(runs).toBe(0);
    const [a, b] = await Promise.all([setup(), setup()]);
    expect(await setup()).toBe(a);
    expect(b).toBe(a);
    expect(runs).toBe(1);
    // A check outlasts the setup it waits for, so the setup's own message comes first.
    expect(setup.timeout).toBeGreaterThan(5000);
  });

  test("VEH-12: passes that run out of time fail every check that needs them by name, and are stopped", async () => {
    let stopped = false;
    const setup = sharedSetup("five slow passes", 0.05, (stop) => new Promise<never>(() => stop.addEventListener("abort", () => (stopped = true))));
    for (const r of await Promise.allSettled([setup(), setup(), setup()])) expect(String((r as PromiseRejectedResult).reason)).toMatch(/"five slow passes" ran out of time \(limit 0\.05 s\)/);
    expect(stopped).toBe(true);
    // One that asks later too.
    await expect(setup()).rejects.toThrow("five slow passes");
  });

  test("VEH-12: a pass that fails says which setup it belongs to and what went wrong", async () => {
    const setup = sharedSetup("two costs", 5, () => Promise.reject(new Error("exit 1")));
    await expect(setup()).rejects.toThrow(/"two costs" failed.*exit 1/);
    await expect(setup()).rejects.toThrow(/"two costs" failed.*exit 1/);
  });
});
