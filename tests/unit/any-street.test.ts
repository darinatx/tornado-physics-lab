/**
 * What stands along a street that runs any way (Spec 24, "What it can meet"): homes, pieces, cars, trees and poles meeting each other at
 * any angle, and a storm over two tiles of a generated town side by side.
 */
import * as THREE from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { sheet, DEBRIS_KINDS } from "../../src/config/debris";
import type { DebrisKind } from "../../src/config/debris";
import { POLES } from "../../src/config/poles";
import { TILE } from "../../src/config/towns";
import { VEHICLES } from "../../src/config/vehicles";
import type { VehicleKind } from "../../src/config/vehicles";
import type { Building } from "../../src/core/damage/types";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import { poleLoad } from "../../src/core/poles/load";
import type { PoleSpec } from "../../src/core/poles/load";
import { stemProbes } from "../../src/core/trees/debris";
import { makeTree, rootPlate } from "../../src/core/trees/tree";
import type { TornadoState } from "../../src/core/wind/types";
import { guyRun, polePose, poleTurn, wireRun } from "../../src/render/poles";
import { neighborhoodOf } from "../../src/sim/city";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { createSim } from "../../src/sim/loop";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import type { Tracked } from "../../src/sim/passThrough";
import { PoleStand } from "../../src/sim/poles";
import { createRng } from "../../src/sim/rng";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import type { FrameMsg, ToHost } from "../../src/sim/simMirror";
import { initRapier } from "../../src/sim/structureWorld";
import { shedTreeDebris } from "../../src/sim/treeDebris";
import { TreeStand } from "../../src/sim/trees";
import type { VehicleSpec } from "../../src/sim/vehicles";
import { layTown, worldOf } from "../../src/sim/world";
import { insideSlab } from "../harness/slab";
import { SanityMonitor } from "../harness/sanity";
import { exactHouse } from "../houseHelpers";
import { sharedTown } from "../towns";

const DT = 1 / 60;
/** The way a house or a street may stand (deg). */
const ANGLES = [0, 30, 45, 90, 137];
const rad = (deg: number) => (deg * Math.PI) / 180;
const air = (ms: number, dirDeg: number): TornadoState => ({ center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, vMax: 1, rMax: 1e6, alpha: 0.6, inflowRatio: 0, inflowDepth: 50, updraftMax: 0, overshoot: 1, zPeak: 20, rotation: 1, tunnel: { u10: ms, dirDeg, w: 0, deficit: 0 } });
const still = air(0, 0);

describe("Spec 24 — what stands at any angle, hit from anywhere", () => {
  beforeAll(() => initRapier());

  /** A point `r` m from the house's middle, `a` rad round it, and the way from there to it. */
  const from = (a: number, r: number) => ({ x: r * Math.cos(a), z: r * Math.sin(a), dx: -Math.cos(a), dz: -Math.sin(a) });
  /** The ways things come at it: square on and slanting, whichever way it stands. */
  const SIDES = [0, 40, 90, 200, 285];
  const run = (h: HeavyDebris, seconds: number, each: () => void, s: TornadoState = still) => {
    for (let k = 1; k <= Math.round(seconds / DT); k++) {
      h.step(s, "open", k * DT);
      each();
    }
  };
  const vehicle = (id: number, kind: VehicleKind, x: number, z: number, yaw: number): VehicleSpec => ({ id, kind, place: "stall", x, z, y: 0, yaw, color: 0, grip: 1 });
  type Inside = { setOff(i: number, mph: number): void; bodies: { vehicle?: { i: number }; p: Piece; body: { setLinvel(v: object, wake: boolean): void } }[] };
  const inside = (h: HeavyDebris) => h as unknown as Inside;
  const carAt = (h: HeavyDebris, i: number) => inside(h).bodies.find((b) => b.vehicle?.i === i)?.p.pos ?? h.parked!.pos[i]!;
  let ids = 0;
  const loose = (kind: DebrisKind, o: Partial<Piece>): Piece => ({ id: ++ids, kind, def: DEBRIS_KINDS[kind], pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: 99, maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, ...o }) as Piece;
  const NOBODY = { id: -1, x: 0, z: 0 } as Building;

  test("TOWN-02, IMP-01, IMP-16: light pieces thrown at a house at any angle, from any side, high and low, never go through a wall, its roof or its slab", () => {
    for (const a of ANGLES) {
      const house = exactHouse({}, rad(a));
      const mon = new PassThroughMonitor([house]);
      const f = new DebrisField(3, 400);
      for (const side of SIDES)
        for (const y of [0.1, 0.35, 1.6, 3.4])
          for (const kind of ["stud", "osb", "siding"] as const) {
            const o = from(rad(side), 16);
            f.pieces.push(loose(kind, { pos: { x: o.x, y, z: o.z }, vel: { x: 22 * o.dx, y: 1, z: 22 * o.dz } }));
          }
      const out = [...f.pieces];
      for (let k = 0; k < 240; k++) {
        f.step(DT, still, "open", false, k * DT, Infinity, { near: () => [house] });
        mon.observe(k * DT, out.filter((p) => !p.hidden).map((p) => ({ key: `${p.id}`, source: "debris", label: p.def.label, pos: p.pos })));
        for (const p of out) expect(insideSlab(p, () => [house]), `house at ${a}°: ${p.def.label}`).toBeNull();
      }
      expect(mon.violations, `house at ${a}°`).toEqual([]);
      expect(house.impacts.length, `house at ${a}°`).toBeGreaterThan(12);
    }
  });

  test("TOWN-02, DEB-23: a wall section thrown at a house at any angle stops at its wall and hits it", () => {
    for (const a of ANGLES) {
      const house = exactHouse({}, rad(a));
      const h = new HeavyDebris([house], () => [house], DT);
      const mon = new PassThroughMonitor([house]);
      const P = SIDES.map((side) => {
        const o = from(rad(side), 15);
        const p = loose("wallPanel", { def: sheet("Wall panel", 4, 2.4, 0.15, 290), pos: { x: o.x, y: 1.6, z: o.z }, vel: { x: 18 * o.dx, y: 2, z: 18 * o.dz }, sourceId: -1, liftOn: true, rigid: true });
        h.take(p, NOBODY, 0);
        return p;
      });
      run(h, 3, () => mon.observe(0, P.map((p) => ({ key: `${p.id}`, source: "debris", label: "Wall panel", pos: p.pos }))));
      expect(mon.violations, `house at ${a}°`).toEqual([]);
      const hits = h.hits.filter((x) => x.house === 0);
      expect(hits.length, `house at ${a}°`).toBeGreaterThanOrEqual(SIDES.length);
      expect(Math.max(...hits.map((x) => x.vn))).toBeGreaterThan(8);
      expect(Math.max(...hits.map((x) => x.vn))).toBeLessThan(22);
      h.dispose();
    }
  });

  test("TOWN-02, VEH-04: a car thrown at a house at any angle hits it and never goes through, and one into the side of another at any angle shoves it", () => {
    for (const a of ANGLES) {
      const house = exactHouse({}, rad(a));
      for (const side of [0, 40, 285]) {
        const o = from(rad(side), 24);
        const h = new HeavyDebris([house], () => [house], DT, [], { specs: [vehicle(0, "suv", o.x, o.z, -rad(side))], paving: null });
        const mon = new PassThroughMonitor([house]);
        inside(h).setOff(0, 100);
        inside(h).bodies[0]!.body.setLinvel({ x: 22 * o.dx, y: 5, z: 22 * o.dz }, true);
        run(h, 3, () => mon.observe(0, [{ key: "0", source: "vehicle", label: "SUV", pos: { ...carAt(h, 0) } }]));
        expect(mon.violations, `house at ${a}°, from ${side}°`).toEqual([]);
        const hit = h.hits.find((x) => x.house === 0);
        expect(hit?.mass, `house at ${a}°, from ${side}°`).toBe(VEHICLES.suv.mass);
        expect(hit!.vn).toBeLessThan(1.1 * Math.hypot(22, 5));
        h.dispose();
      }
      // A parked one that stands at this angle to the way the other comes.
      const h = new HeavyDebris([], () => [], DT, [], { specs: [vehicle(0, "sedan", 0, 0, 0), vehicle(1, "sedan", 8, 0, rad(a))], paving: null });
      inside(h).setOff(0, 100);
      inside(h).bodies[0]!.body.setLinvel({ x: 12, y: 0, z: 0 }, true);
      run(h, 4, () => {});
      expect(h.started.map((s) => s.i), `cars at ${a}°`).toEqual([0, 1]);
      const [p, q] = [carAt(h, 0), carAt(h, 1)];
      expect(Math.hypot(q.x - 8, q.z), `cars at ${a}°`).toBeGreaterThan(0.3);
      expect(Math.hypot(q.x - p.x, q.z - p.z), `cars at ${a}°`).toBeGreaterThan(VEHICLES.sedan.width - 0.1);
      h.dispose();
    }
  });

  test("TOWN-02, TREE-08: a tree that falls onto a house at any angle lies on it, and nothing goes through", () => {
    for (const a of ANGLES) {
      const house = exactHouse({}, rad(a));
      // Past the house's farther reach that way, so that its crown clears the roof until it falls.
      const reach = Math.abs((house.width / 2) * Math.cos(rad(a))) + Math.abs((house.depth / 2) * Math.sin(rad(a)));
      const t = { ...makeTree(0, reach + 6, 0, "hardwood", "lot", createRng(7)), dbh: 0.45, height: 15, crownWidth: 10 };
      const stand = new TreeStand([t]);
      Object.assign(stand.states[0]!, { mode: "uprooted", dod: 3, fallDir: Math.PI, failTime: 0 });
      const h = new HeavyDebris([house], () => [house], DT);
      const f = new DebrisField(1);
      f.heavy = h;
      shedTreeDebris(f, stand, { index: 0, event: "uprooted", time: 0, wx: -40, wz: 0 }, () => [house]);
      const p = f.pieces.find((q) => q.kind === "fallenTree")!;
      const mon = new PassThroughMonitor([house]);
      run(h, 7, () => mon.observe(0, stemProbes(p.pos, p.q, p.tree!.stemLen).map((pos, k): Tracked => ({ key: `t${k}`, source: "debris", label: "Fallen tree", pos }))), air(49, 180));
      expect(mon.violations, `house at ${a}°`).toEqual([]);
      expect(h.hits.filter((x) => x.house === 0).length, `house at ${a}°`).toBeGreaterThan(0);
      expect(stemProbes(p.pos, p.q, p.tree!.stemLen).at(-1)!.y, `house at ${a}°`).toBeGreaterThan(2.5);
      expect(Math.hypot(p.pos.x - t.x, p.pos.z - t.z)).toBeLessThan(2 * rootPlate(t) + 0.5);
      h.dispose();
    }
  });
});

describe("Spec 23 — lines along any street", () => {
  const spec = (o: Partial<PoleSpec> = {}): PoleSpec => ({ id: 0, line: 0, k: 0, x: 0, z: 0, cls: 5, ground: 0.819, top: 0.483, age: 0, decayed: 0, wood: 85_000, tie: 1e9, crossArm: 1e9, soil: 1e9, loose: 0, ...o });
  /** A straight line of poles that runs at `a` (rad, from +x toward +z); `way`: said so, even along x. */
  const line = (n: number, a: number, way: boolean, o: (i: number) => Partial<PoleSpec> = () => ({})) => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return new PoleStand(Array.from({ length: n }, (_, i) => spec({ id: i, k: i, x: i * 42.5 * c, z: i * 42.5 * s, ...(way ? { way: [c, s, c, s] as const } : {}), ...o(i) })));
  };

  test("UTIL-02: a line that runs any way is loaded as one along x in the same wind from its side, and at a bend each half by its own wind", () => {
    const turned = (a: number, x: number, z: number) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)] as const;
    const wind = (x: number, z: number) => POLES.heights.flatMap(() => [x, z]);
    for (const a of [0, 0.7, 2.5, -1.3])
      for (const [x, z] of [[0, 40], [40, 0], [25, -31]] as const) {
        const flat = poleLoad(spec(), wind(x, z), 42.5);
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const any = poleLoad(spec({ way: [c, s, c, s] }), wind(...turned(a, x, z)), 42.5);
        const [mx, mz] = turned(a, flat.mx, flat.mz);
        expect(any.mx).toBeCloseTo(mx, 3);
        expect(any.mz).toBeCloseTo(mz, 3);
        expect(any.conductor).toBeCloseTo(flat.conductor, 6);
      }
    // A corner: wind along +z crosses the half that runs along x, and not the one along z.
    const corner = poleLoad(spec({ way: [0, -1, 1, 0] }), wind(0, 40), 42.5);
    const straight = poleLoad(spec(), wind(0, 40), 42.5);
    const bare = poleLoad(spec(), wind(0, 40), 0);
    expect((corner.mz - bare.mz) / (straight.mz - bare.mz)).toBeCloseTo(0.5, 6);
  });

  test("UTIL-04: a row fails, a tree brings wires down and a flying roof hits them the same way whichever way the line runs", () => {
    const after = (a: number, way: boolean, hit: (s: PoleStand, turn: (x: number, z: number) => { x: number; z: number }) => void, ms: number, weak = -1) => {
      const s = line(9, a, way, (i) => ({ wood: i === weak ? 40_000 : 92_000 }));
      const turn = (x: number, z: number) => ({ x: x * Math.cos(a) - z * Math.sin(a), z: x * Math.sin(a) + z * Math.cos(a) });
      hit(s, turn);
      for (let k = 1; k <= 30 * 6; k++) s.update(air(ms, -90 - (a * 180) / Math.PI), "open", k / 30);
      return s.states.map((q) => [q.dod, q.by, q.brokenAt === Infinity ? 0 : Math.round(q.brokenAt * 1000)]);
    };
    const cases: Parameters<typeof after>[2][] = [
      () => {},
      (s, turn) => {
        const at = turn(3.5 * 42.5, 8);
        s.treeFalls(at.x, at.z, 0, 16, 2500, 1);
      },
      (s, turn) => {
        const [p, q] = [turn(130, -0.2), turn(130, 0.2)];
        s.pieceFlies({ ...p, y: 9.5 }, { ...q, y: 9.5 }, 3, 600, 15, 1);
      },
    ];
    for (const [k, hit] of cases.entries())
      for (const a of [0, Math.PI / 2, 2.2, -0.8]) {
        // (The tree falls across the line, whichever way that is.)
        const act: typeof hit = k === 1 ? (s, turn) => {
          const at = turn(3.5 * 42.5, 8);
          s.treeFalls(at.x, at.z, a - Math.PI / 2, 16, 2500, 1);
        } : hit;
        const ms = k === 0 ? 47 : k === 1 ? 1 : 42;
        const was = after(0, false, k === 1 ? (s) => s.treeFalls(3.5 * 42.5, 8, -Math.PI / 2, 16, 2500, 1) : hit, ms, k === 0 ? 4 : -1);
        expect(was.some((q) => q[0] === 4), `case ${k}`).toBe(true);
        expect(after(a, true, act, ms, k === 0 ? 4 : -1), `case ${k}, line at ${a}`).toEqual(was);
      }
  });

  test("UTIL-01, REND-37: along any street poles stand at most 45 m apart, arms lie across the line, and bends are held where there is room", () => {
    const S = sharedTown("ages").poles!;
    const P = S.specs;
    const held: number[] = [];
    let bent = 0;
    for (const p of P) {
      if (!p.way) continue;
      const n = P[p.id + 1]?.line === p.line ? P[p.id + 1]! : null;
      if (n) {
        const gap = Math.hypot(n.x - p.x, n.z - p.z);
        expect(gap).toBeLessThanOrEqual(POLES.spacing[1] + 1e-6);
        expect(gap).toBeGreaterThan(POLES.shortest - 4);
        // Every wire leaves this pole's arm and reaches the next one's, and none crosses another.
        for (let k = 0; k < POLES.wires.length; k++) {
          const r = wireRun(S, p.id, k, 0)!;
          expect(Math.hypot(r.a.x - p.x, r.a.z - p.z)).toBeLessThan(1.2);
          expect(Math.hypot(r.b.x - n.x, r.b.z - n.z)).toBeLessThan(1.2);
          const side = (q: THREE.Vector3, o: PoleSpec) => Math.sign(Math.round(1e6 * ((n.x - p.x) * (q.z - o.z) - (n.z - p.z) * (q.x - o.x))));
          expect(side(r.a, p)).toBe(side(r.b, n));
        }
      }
      const arm = new THREE.Vector3(0, 0, 1).applyQuaternion(polePose(S, p.id, 0).rot);
      const [ax, az, bx, bz] = p.way;
      // Across the line, or halfway between the two at a bend.
      expect(Math.abs(arm.x * ax + arm.z * az)).toBeCloseTo(Math.abs(arm.x * bx + arm.z * bz), 5);
      expect(poleTurn(p)).not.toBeNaN();
      const bend = Math.acos(Math.min(1, ax * bx + az * bz));
      if (bend > 0.1) bent++;
      if (bend > 0.1 || !n) held.push(p.stay ? 1 : 0);
      else if (bend < 0.05 && P[p.id - 1]?.line === p.line) expect(p.stay).toBeUndefined();
      const guy = guyRun(S, p.id, 0);
      expect(guy === null).toBe(!p.stay || p.stay.brace);
      if (guy) expect(guy.b.y).toBe(0);
      if (!p.stay) continue;
      // The guy, or the brace on the other side, pulls against the wires.
      const first = P[p.id - 1]?.line !== p.line;
      const pull = first ? [ax, az] : n ? [bx - ax, bz - az] : [-ax, -az];
      expect(Math.sign((p.stay.x - p.x) * pull[0]! + (p.stay.z - p.z) * pull[1]!)).toBe(p.stay.brace ? 1 : -1);
    }
    expect(bent).toBeGreaterThan(200);
    // (A street on one side and a drive on the other leave some without.)
    expect(held.reduce((a, v) => a + v, 0) / held.length).toBeGreaterThan(0.7);
  });
});

describe("Spec 24 — a storm over generated streets", () => {
  beforeAll(() => initRapier());

  /** Where along the edge between two tiles most poles stand within `r` m, away from their corners: a place given beforehand may have hardly any. */
  const poled = (x: number, r: number): number => {
    const poles = layTown(1, true, undefined, undefined, undefined, undefined, "ages").poles!;
    const at = Array.from({ length: 9 }, (_, k) => TILE * (0.3 + 0.05 * k));
    const count = (z: number) => poles.filter((o) => Math.hypot(o.x - x, o.z - z) <= r).length;
    return at.reduce((a, b) => (count(b) > count(a) ? b : a));
  };
  /** The newer half of the four square miles by age, cut to `r` m round a point where two tiles meet. */
  const part = (x: number, z: number, r: number) => {
    const near = <T extends { x: number; z: number }>(l: readonly T[]) => l.filter((o) => Math.hypot(o.x - x, o.z - z) <= r);
    const all = <T extends { id: number; x: number; z: number }>(l: readonly T[]) => near(l).map((o, id) => ({ ...o, id }));
    const t = layTown(1, true, undefined, undefined, undefined, undefined, "ages");
    const buildings = near(t.hood.buildings);
    const home = new Set(buildings.map((b) => b.id));
    // (A car comes with its home.)
    return worldOf({ ...t, hood: neighborhoodOf(buildings), trees: all(t.trees!), poles: all(t.poles!), vehicles: all(t.vehicles!.filter((v) => v.house === undefined || home.has(v.house))) });
  };

  // The edge between two tiles of the 1970s to 90s, and between two since 2000.
  test.each([["1970s to 90s", -TILE], ["since 2000", TILE]])("TOWN-02, SIM-18: over two tiles side by side (%s) homes, trees, poles and cars all take part, nothing goes through and nothing impossible happens", (_name, x) => {
    const R = 120;
    const z = poled(x, R);
    const alarm = new SanityMonitor(() => sim);
    const sim = createSim({ world: () => part(x, z, R), town: "ages", heavy: alarm.heavy, start: { x: x - R - 60, z }, stormWinds: true, lofting: true }, 1, { vPeak: 62, rMax: 90, translationSpeed: 18, heading: 0, tUp: 0, tMature: 300 });
    const w = sim.world;
    const mon = new PassThroughMonitor(w.buildings);
    expect(new Set(w.buildings.map((b) => Math.sign(b.x - x))).size).toBe(2);
    for (let k = 0; k < 60 * ((2 * R + 140) / 18); k++) {
      sim.advance(DT);
      const at: Tracked[] = [];
      for (const q of sim.debris.pieces) {
        if (q.hidden || q.resting) continue;
        const own = { source: "debris", label: q.def.label, from: q.sourceId };
        if (q.tree) stemProbes(q.pos, q.q, q.tree.stemLen).forEach((pos, i) => at.push({ key: `${q.id}:${i}`, ...own, pos }));
        else at.push({ key: `${q.id}`, ...own, pos: q.pos });
      }
      w.vehicles!.states.forEach((s, i) => s.time !== Infinity && at.push({ key: `v${i}`, source: "vehicle", label: w.vehicles!.specs[i]!.kind, pos: { x: s.pos[0]!, y: s.pos[1]!, z: s.pos[2]! } }));
      mon.observe(sim.time, at);
      alarm.step(sim);
    }
    expect(alarm.finish(sim)).toEqual([]);
    expect(Object.fromEntries(Object.entries(mon.summary(3).pieces).filter(([k]) => !k.endsWith("below ground")))).toEqual({});
    expect(w.buildings.filter((b) => b.dod >= 6).length).toBeGreaterThan(8);
    expect(w.trees!.states.filter((s) => s.dod > 0).length).toBeGreaterThan(20);
    expect(w.poles!.states.filter((s) => s.dod >= 4).length).toBeGreaterThan(2);
    expect(w.vehicles!.states.filter((s) => s.time !== Infinity).length).toBeGreaterThan(5);
  }, 60_000);

  test("TOWN-01, SIM-17: the app's mirror builds the same town from its number, and follows a storm over it", () => {
    const sim = createSim({ town: "ages", start: { x: -900, z: 400 }, stormWinds: true, lofting: true }, 1, { vPeak: 62, rMax: 90, translationSpeed: 18, heading: 0, tUp: 0, tMature: 300 });
    const host = new SimHost(sim);
    let mirror!: SimMirror;
    const send = (m: ToHost) => {
      const r = host.handle(structuredClone(m));
      if (r) mirror.receive(structuredClone(r) as FrameMsg);
    };
    mirror = new SimMirror(send);
    mirror.receive(structuredClone(host.frame()));
    for (let k = 0; k < 60; k++) sim.advance(DT);
    mirror.advance(0);
    const [w, m] = [sim.world, mirror.world];
    expect(mirror.town).toBe("ages");
    expect(m.buildings.map((b) => [b.id, b.x, b.z, b.yaw])).toEqual(w.buildings.map((b) => [b.id, b.x, b.z, b.yaw]));
    expect(m.poles!.specs).toEqual(w.poles!.specs);
    expect(m.vehicles!.specs).toEqual(w.vehicles!.specs);
    expect(m.trees!.specs).toEqual(w.trees!.specs);
    expect(w.buildings.some((b) => b.dod > 0)).toBe(true);
    expect(m.buildings.map((b) => b.dod)).toEqual(w.buildings.map((b) => b.dod));
    expect(m.poles!.states.map((s) => s.dod)).toEqual(w.poles!.states.map((s) => s.dod));
  }, 60_000);
});
