/** The winding street (Spec 24, Slice A's previews): what stands along a street that bends, and what a storm does there. */
import * as THREE from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { POLES } from "../../src/config/poles";
import { VEHICLES } from "../../src/config/vehicles";
import { createHouse } from "../../src/core/damage/building";
import { poleLoad } from "../../src/core/poles/load";
import type { PoleSpec } from "../../src/core/poles/load";
import { curbDistance, onDrive, pavedWithin, surfaceAt } from "../../src/core/terrain/paving";
import { DRIVE, PIECE } from "../../src/core/terrain/roads";
import type { RoadNet } from "../../src/core/terrain/roads";
import type { TornadoState } from "../../src/core/wind/types";
import { guyRun, polePose, poleTurn, wireRun } from "../../src/render/poles";
import { createSim } from "../../src/sim/loop";
import { PoleStand } from "../../src/sim/poles";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import type { FrameMsg, ToHost } from "../../src/sim/simMirror";
import { initRapier } from "../../src/sim/structureWorld";
import { garageDoorWidth } from "../../src/sim/streets";
import { gapBetween, wallDistance, WINDING, windingPlan } from "../../src/sim/windingStreet";
import { createWorld, layTown } from "../../src/sim/world";
import type { World } from "../../src/sim/world";
import { SanityMonitor } from "../harness/sanity";

const winding = (seed: number): World => createWorld(seed, true, undefined, undefined, undefined, undefined, "winding");
const SEEDS = Array.from({ length: 12 }, (_, k) => k + 1);
const worlds = new Map<number, World>();
const town = (seed: number): World => worlds.get(seed) ?? worlds.set(seed, winding(seed)).get(seed)!;
const netOf = (w: World) => w.paving as RoadNet;
/** Its driveways and walks: from the wall, along (dx, dz), so long and so wide. */
const drivesOf = (n: RoadNet) =>
  Array.from({ length: n.drives.length / DRIVE }, (_, k) => {
    const [x, z, dx, dz, length, half] = [...n.drives.subarray(DRIVE * k, DRIVE * k + 6)] as [number, number, number, number, number, number];
    return { x, z, dx, dz, length, half };
  });

describe("Spec 24 — a winding street", () => {
  test("TOWN-02: no two houses, drives or cars overlap, and no wall, trunk, pole or guy stands on pavement that isn't its own", () => {
    for (const seed of SEEDS) {
      const w = town(seed);
      const n = netOf(w);
      const B = w.buildings;
      expect(B.length, `seed ${seed}`).toBeGreaterThanOrEqual(20);
      for (let i = 0; i < B.length; i++) for (let k = 0; k < i; k++) expect(gapBetween(B[i]!, B[k]!), `seed ${seed}: houses ${k}, ${i}`).toBeGreaterThanOrEqual(WINDING.apart - 0.01);
      const D = drivesOf(n);
      expect(D.length).toBe(B.length);
      const strip = (d: (typeof D)[number]) => ({ x: d.x + (d.dx * d.length) / 2, z: d.z + (d.dz * d.length) / 2, yaw: Math.atan2(-d.dx, -d.dz), width: 2 * d.half, depth: d.length });
      for (let i = 0; i < D.length; i++)
        for (let k = 0; k < B.length; k++) {
          if (k === i) continue;
          expect(gapBetween(strip(D[i]!), B[k]!), `seed ${seed}: drive ${i}, house ${k}`).toBeGreaterThan(1);
          if (k < i) expect(gapBetween(strip(D[i]!), strip(D[k]!)), `seed ${seed}: drives ${k}, ${i}`).toBeGreaterThan(0.3);
        }
      // Walls: off every street, and off every drive but the house's own, which ends at its wall.
      for (const b of B) {
        const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
        for (let t = 0; t < 1; t += 0.05)
          for (const [u, v] of [[t - 0.5, -0.5], [t - 0.5, 0.5], [-0.5, t - 0.5], [0.5, t - 0.5]] as const) {
            const [x, z] = [u * b.width, v * b.depth - (v === -0.5 ? 0.06 : 0)];
            const at = { x: b.x + x * c + z * s, z: b.z - x * s + z * c };
            if (v !== -0.5) expect(surfaceAt(n, at.x, at.z), `seed ${seed}: house ${b.id}`).toBeNull();
            else expect(curbDistance(n, at.x, at.z)).toBeGreaterThanOrEqual(WINDING.clear - 0.1);
          }
      }
      for (const t of w.trees!.specs) {
        expect(pavedWithin(n, t.x, t.z, t.dbh / 2)).toBe(false);
        for (const b of B) expect(wallDistance(b, t)).toBeGreaterThan(1);
      }
      for (const p of w.poles!.specs)
        for (const at of [p, ...(p.stay ? [p.stay] : [])]) {
          expect(pavedWithin(n, at.x, at.z, p.ground / (2 * Math.PI)), `seed ${seed}: pole ${p.id}`).toBe(false);
          for (const b of B) expect(wallDistance(b, at)).toBeGreaterThan(0.5);
        }
      // Cars: whole on a drive or the street, or in their garage; none in another.
      const V = w.vehicles!.specs;
      expect(V.length).toBeGreaterThan(8);
      const box = (v: (typeof V)[number]) => ({ x: v.x, z: v.z, yaw: v.yaw, width: VEHICLES[v.kind].length, depth: VEHICLES[v.kind].width });
      V.forEach((v, i) => {
        const b = box(v);
        for (let k = 0; k < i; k++) expect(gapBetween(b, box(V[k]!)), `seed ${seed}: cars ${k}, ${i}`).toBeGreaterThan(0.2);
        if (v.place === "garage") return void expect(wallDistance(B.find((o) => o.id === v.house)!, v)).toBe(0);
        for (const o of B) expect(gapBetween(b, o)).toBeGreaterThan(0.5);
        const [c, s] = [Math.cos(v.yaw), Math.sin(v.yaw)];
        for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const [x, z] = [(p * b.width) / 2, (q * b.depth) / 2];
          const at = { x: v.x + x * c + z * s, z: v.z - x * s + z * c };
          if (v.place === "curb") expect(curbDistance(n, at.x, at.z), `seed ${seed}: car ${i}`).toBeLessThanOrEqual(0.01);
          else expect(curbDistance(n, at.x, at.z) <= 0 || onDrive(n, at.x, at.z, 0.35), `seed ${seed}: car ${i} on a drive`).toBe(true);
        }
      });
    }
  });

  test("TOWN-03: every house faces its street, and every garage has a drive from the whole door to the curb", () => {
    for (const seed of SEEDS) {
      const w = town(seed);
      const n = netOf(w);
      const { on } = windingPlan(seed);
      expect(on.filter((o) => !o).length).toBeGreaterThanOrEqual(5);
      drivesOf(n).forEach((d, i) => {
        const b = w.buildings[i]!;
        // Straight out from the front, and no farther than the street in front.
        expect(d.dx).toBeCloseTo(-Math.sin(b.yaw), 9);
        expect(d.dz).toBeCloseTo(-Math.cos(b.yaw), 9);
        expect(d.length).toBeGreaterThan(5);
        expect(d.length).toBeLessThan(18);
        expect(curbDistance(n, d.x + d.dx * d.length, d.z + d.dz * d.length)).toBeLessThanOrEqual(0);
        const g = b.panels.find((p) => p.isGarage);
        const wide = g ? garageDoorWidth(g.len) / 2 : 0.5;
        const [ax, az] = [Math.cos(b.yaw), -Math.sin(b.yaw)];
        for (let t = 0.1; t < d.length; t += 0.25)
          for (const v of [-wide, 0, wide]) {
            const [x, z] = [d.x + d.dx * t + ax * v, d.z + d.dz * t + az * v];
            expect(surfaceAt(n, x, z), `seed ${seed}, house ${b.id}, ${t} m from its wall`).not.toBeNull();
          }
        // The curb it faces is the nearest one, or nearly.
        const at = (t: number) => curbDistance(n, b.x + d.dx * (b.depth / 2 + t), b.z + d.dz * (b.depth / 2 + t));
        let t = 0;
        while (at(t) > 0) t += 0.1;
        expect(t / at(0), `seed ${seed}, house ${b.id}`).toBeLessThan(1.2);
      });
    }
  });

  test("TOWN-15: an engine that rebuilds it from its seed gets the same street, and another seed another", () => {
    const lay = (seed: number) => layTown(seed, true, undefined, undefined, undefined, undefined, "winding");
    const plain = (t: ReturnType<typeof layTown>) => JSON.stringify([t.hood.buildings, t.trees, t.poles, t.vehicles, [...(t.paving as RoadNet).pieces]]);
    const first = plain(lay(3));
    lay(4);
    expect(plain(lay(3))).toBe(first);
    expect(plain(lay(4))).not.toBe(first);
    expect(netOf(town(1)).pieces.length % PIECE).toBe(0);
    const s = windingPlan(5).specs[7]!;
    expect(createHouse(s, () => 0.5).id).toBe(s.id);
  });
});

describe("Spec 23 — lines along any street", () => {
  const spec = (o: Partial<PoleSpec> = {}): PoleSpec => ({ id: 0, line: 0, k: 0, x: 0, z: 0, cls: 5, ground: 0.819, top: 0.483, age: 0, decayed: 0, wood: 85_000, tie: 1e9, crossArm: 1e9, soil: 1e9, loose: 0, ...o });
  const air = (ms: number, dirDeg: number): TornadoState => ({ center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, vMax: 1, rMax: 1e6, alpha: 0.6, inflowRatio: 0, inflowDepth: 50, updraftMax: 0, overshoot: 1, zPeak: 20, rotation: 1, tunnel: { u10: ms, dirDeg, w: 0, deficit: 0 } });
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

  test("UTIL-01, REND-37: along the street poles stand at most 45 m apart, arms lie across the line, and bends are held where there is room", () => {
    const held: number[] = [];
    for (const seed of SEEDS.slice(0, 6)) {
      const w = town(seed);
      const P = w.poles!.specs;
      const S = w.poles!;
      const near = P.filter((p) => Math.abs(p.x) < WINDING.built && Math.abs(p.z) < WINDING.built);
      expect(near.length).toBeGreaterThan(9);
      for (const p of near) {
        const n = P[p.id + 1];
        if (n) {
          const gap = Math.hypot(n.x - p.x, n.z - p.z);
          expect(gap).toBeLessThanOrEqual(POLES.spacing[1] + 1e-6);
          expect(gap).toBeGreaterThan(POLES.shortest - 4);
          // Every wire leaves this pole's arm and reaches the next one's.
          for (let k = 0; k < POLES.wires.length; k++) {
            const r = wireRun(S, p.id, k, 0)!;
            expect(Math.hypot(r.a.x - p.x, r.a.z - p.z)).toBeLessThan(1.2);
            expect(Math.hypot(r.b.x - n.x, r.b.z - n.z)).toBeLessThan(1.2);
            // Its wires don't cross: each keeps its side of the line.
            const side = (q: THREE.Vector3, o: PoleSpec) => Math.sign(Math.round(1e6 * ((n.x - p.x) * (q.z - o.z) - (n.z - p.z) * (q.x - o.x))));
            expect(side(r.a, p)).toBe(side(r.b, n));
          }
        }
        const arm = new THREE.Vector3(0, 0, 1).applyQuaternion(polePose(S, p.id, 0).rot);
        const [ax, az, bx, bz] = p.way!;
        // Across the line, or halfway between the two at a bend.
        expect(Math.abs(arm.x * ax + arm.z * az)).toBeCloseTo(Math.abs(arm.x * bx + arm.z * bz), 6);
        expect(poleTurn(p)).not.toBeNaN();
        const bend = Math.acos(Math.min(1, ax * bx + az * bz));
        if (bend > 0.1 || !n) held.push(p.stay ? 1 : 0);
        else if (bend < 0.05) expect(p.stay).toBeUndefined();
        const guy = guyRun(S, p.id, 0);
        expect(guy === null).toBe(!p.stay || p.stay.brace);
        if (guy) expect(guy.b.y).toBe(0);
      }
      // The guy, or the brace on the other side, pulls against the wires.
      for (const p of near) {
        if (!p.stay) continue;
        const [ax, az, bx, bz] = p.way!;
        const last = !P[p.id + 1];
        const pull = last ? [-ax, -az] : [bx - ax, bz - az];
        const toward = (p.stay.x - p.x) * pull[0]! + (p.stay.z - p.z) * pull[1]!;
        expect(Math.sign(toward)).toBe(p.stay.brace ? 1 : -1);
      }
    }
    // (A street on one side and a drive on the other leave a few without.)
    expect(held.length).toBeGreaterThan(30);
    expect(held.reduce((a, v) => a + v, 0) / held.length).toBeGreaterThan(0.85);
  });
});

describe("Spec 24 — a storm over the winding street", () => {
  beforeAll(() => initRapier());

  test("TOWN-02, SIM-18: houses, trees, poles and cars all take part, nothing impossible happens, and the app's mirror follows", () => {
    const alarm = new SanityMonitor(() => sim);
    const sim = createSim({ town: "winding", heavy: alarm.heavy, start: { x: -260, z: 0 }, stormWinds: true, lofting: true }, 1, { vPeak: 62, rMax: 110, translationSpeed: 18, heading: 0, tUp: 1, tMature: 300 });
    const host = new SimHost(sim);
    let mirror!: SimMirror;
    const send = (m: ToHost) => {
      const r = host.handle(structuredClone(m));
      if (r) mirror.receive(structuredClone(r) as FrameMsg);
    };
    mirror = new SimMirror(send);
    mirror.receive(structuredClone(host.frame()));
    for (let k = 0; k < 60 * 26; k++) {
      sim.advance(1 / 60);
      alarm.step(sim);
    }
    mirror.advance(0);
    const w = sim.world;
    expect(alarm.finish(sim)).toEqual([]);
    expect(w.buildings.filter((b) => b.dod >= 6).length).toBeGreaterThan(5);
    expect(w.trees!.states.filter((s) => s.dod > 0).length).toBeGreaterThan(20);
    expect(w.poles!.states.filter((s) => s.dod >= 4).length).toBeGreaterThan(2);
    expect(w.vehicles!.states.filter((s) => s.time !== Infinity).length).toBeGreaterThan(3);
    expect(mirror.town).toBe("winding");
    expect(mirror.world.poles!.specs).toEqual(w.poles!.specs);
    expect(mirror.world.poles!.states.map((s) => s.dod)).toEqual(w.poles!.states.map((s) => s.dod));
    expect(mirror.world.vehicles!.specs).toEqual(w.vehicles!.specs);
    expect(mirror.world.buildings.map((b) => b.dod)).toEqual(w.buildings.map((b) => b.dod));
  }, 60_000);
});
