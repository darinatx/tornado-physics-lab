import { beforeAll, describe, expect, test } from "vitest";
import { DEBRIS_KINDS, HEAVY, sheet } from "../../src/config/debris";
import { IMPACT } from "../../src/config/impacts";
import { MS_PER_MPH } from "../../src/config/units";
import type { Building, FailureRecord } from "../../src/core/damage/types";
import { DebrisField } from "../../src/core/debris/field";
import { failedHouseKeys, housePartsTouched, housePartStands, overSlab, pointToWorld, slabHalf, toLocal } from "../../src/core/impact/envelope";
import { faceTangent } from "../../src/core/damage/layout";
import { buildTownColliders } from "../../src/sim/townColliders";
import { createRng } from "../../src/core/math/rng";
import { supportHeight } from "../../src/core/debris/piece";
import type { Piece } from "../../src/core/debris/piece";
import type { Vec3 } from "../../src/core/math/vec";
import type { TornadoState } from "../../src/core/wind/types";
import { FIRST_BLOCK } from "../../src/sim/changes";
import { groundDescs, HeavyDebris } from "../../src/sim/heavyDebris";
import { buildTreeBody } from "../../src/sim/treeBody";
import RAPIER from "@dimforge/rapier3d-simd-compat";
import { createSim } from "../../src/sim/loop";
import { initRapier } from "../../src/sim/structureWorld";
import { exactHouse } from "../houseHelpers";
import { LAYOUT, SLIDE } from "../../src/config/buildings";
import { stemProbes } from "../../src/core/trees/debris";
import type { TreeBody } from "../../src/core/trees/debris";
import { touchesPiece, touchesTree } from "../../src/core/impact/contact";
import { newSlide, stepSlide } from "../../src/core/damage/slide";
import { createLocalHeavy } from "../../src/sim/heavyBackend";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import type { BlockBuilding } from "../../src/core/blocks/types";

const DT = 1 / 60;

/** A uniform wind (the tunnel's flow), the "tornado" centered here with a huge radius. */
function air(mph: number, dirDeg = 0, far = false): TornadoState {
  return {
    center: { x: far ? 1e5 : 0, z: 0 },
    velocity: { x: 0, z: 0 },
    vMax: 1,
    rMax: far ? 1 : 1e6,
    alpha: 0.6,
    inflowRatio: 0,
    inflowDepth: 50,
    updraftMax: 0,
    overshoot: 1,
    zPeak: 20,
    rotation: 1,
    tunnel: { u10: mph * MS_PER_MPH, dirDeg, w: 0, deficit: 0 },
  };
}

let nextId = 1;
/** A 4 × 2.4 m wall panel, 15 cm thick, 290 kg, lying flat (box X length, Y thickness, Z width). */
function panel(x: number, y: number, z: number, vel = { x: 0, y: 0, z: 0 }, sourceId = -1): Piece {
  return {
    id: nextId++,
    kind: "wallPanel",
    def: sheet("Wall panel", 4, 2.4, 0.15, 290),
    pos: { x, y, z },
    vel: { ...vel },
    q: [0, 0, 0, 1],
    spin: 1,
    resting: false,
    snagged: false,
    snagDir: null,
    bornAt: 0,
    restedAt: Infinity,
    represents: 1,
    color: 0,
    sourceId,
    maxWindMet: 0,
    liftOn: true,
    liftRoll: 0,
    gust: { x: 0, y: 0, z: 0 },
    rigid: true,
  };
}

const NOBODY = { id: -1, x: 0, z: 0 } as Building;

const NONE = { time: 0, load: 3000, capacity: 1000, mph: 150, sign: -1, wind: { x: 0, y: 0, z: 0 } } as const;
const GONE: FailureRecord = { ...NONE, part: "roofBay", index: 0 };
/** The house's roof bay over its middle. */
const midBay = (b: Building) => Math.floor(b.nx / 2);

/** Box X (length) along world Z, Y (thickness) along world X, Z (width) up: standing in an end wall. */
const UPRIGHT_X: [number, number, number, number] = [-0.5, -0.5, -0.5, 0.5];

function run(h: HeavyDebris, s: TornadoState, seconds: number, t0 = 0): number {
  let t = t0;
  for (let i = 0; i < Math.round(seconds / DT); i++) h.step(s, "open", (t += DT));
  return t;
}

describe("Spec 04 v2.0 — heavy pieces as rigid bodies", () => {
  test("DEB-22: heavy pieces are rigid boxes that land and stack; light ones stay on the point model", () => {
    const h = new HeavyDebris([], () => [], DT);
    const a = panel(0, 1, 0);
    const b = panel(0.3, 2, 0.2);
    h.take(a, NOBODY, 0);
    h.take(b, NOBODY, 0);
    run(h, air(0), 4);
    // Lying on the ground, and the second one on the first (half a thickness more each).
    expect(a.pos.y).toBeCloseTo(0.075, 1);
    expect(b.pos.y).toBeCloseTo(0.225, 1);
    expect(a.resting && b.resting).toBe(true);
    h.dispose();

    // The debris field hands only heavy one-object pieces to the sink.
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => taken.push(p) };
    const house = exactHouse();
    field.spawnFrom(house, { part: "wallPanel", index: 0, time: 0, load: 3000, capacity: 1000, mph: 150, sign: 1, wind: { x: 60, y: 0, z: 0 } });
    field.spawnFrom(house, { part: "siding", index: 1, time: 0, load: 3000, capacity: 1000, mph: 150, sign: 1, wind: { x: 60, y: 0, z: 0 } });
    expect(taken.length).toBe(1);
    expect(taken[0]!.def.mass).toBeGreaterThanOrEqual(HEAVY.minKg);
    expect(taken[0]!.rigid).toBe(true);
    expect(field.pieces.filter((p) => !p.rigid).every((p) => p.def.mass < HEAVY.minKg || p.represents > 1)).toBe(true);
  });

  test("IMP-26: a heavy piece held against a wall by the wind is one hit (its arrival), not one per step", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const h = new HeavyDebris([house], () => [house], DT);
    // Thrown at the +X end wall, then pinned there by a 120 mph wind blowing toward −x.
    const p = panel(hx + 3, 1.6, 0, { x: -10, y: 0, z: 0 });
    h.take(p, NOBODY, 0);
    let touching = 0;
    let t = 0;
    for (let i = 0; i < 120; i++) {
      t = run(h, air(120, 180), DT, t);
      if (p.pos.x < hx + 2.3) touching++; // lying flat: its center is 2 m (half its length) off the wall
    }
    expect(touching).toBeGreaterThan(60);
    const hits = h.hits.filter((x) => x.house === 0 && x.plane === 0);
    // The arrival, at about its approach speed; the contact steps after it (Rapier spreads a
    // hit's impulse over a step or two, then the wind holds the panel there) are not hits.
    // A later hit is a real re-arrival after a rebound, at about e times the speed.
    expect(hits[0]!.vn).toBeGreaterThan(8);
    expect(hits.length).toBeLessThanOrEqual(2);
    for (const x of hits.slice(1)) expect(x.vn).toBeLessThan(0.3 * hits[0]!.vn);
    h.dispose();
  });

  test("IMP-30: a heavy piece's hit is the momentum it lost there, however it is turned", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const rng = createRng(5);
    const ratios: number[] = [];
    for (let i = 0; i < 60; i++) {
      const speed = [8, 15, 25, 40][i % 4]!;
      // (Small enough to meet only the wall, not the slab's edge or the ground with it.)
      const p = panel(hx + 2.5, 1.8, (rng() - 0.5) * 3, { x: -speed, y: 1, z: 0 });
      p.def = (i >> 2) % 2 ? sheet("Roof section", 1.6, 1.2, 0.25, 90) : sheet("Wall panel", 1.2, 1.2, 0.15, 60);
      const ax = [rng() - 0.5, rng() - 0.5, rng() - 0.5] as const;
      const half = i < 8 ? 0 : rng() * 1.5;
      const k = Math.sin(half) / Math.hypot(...ax);
      p.q = [ax[0] * k, ax[1] * k, ax[2] * k, Math.cos(half)];
      const h = new HeavyDebris([house], () => [house], DT);
      h.take(p, NOBODY, 0);
      const { body } = (h as unknown as { bodies: { body: { linvel(): Vec3 } }[] }).bodies[0]!;
      const v = [-speed];
      for (let n = 0, t = 0; n < 60 && !h.hits.length; n++) {
        t = run(h, air(0), DT, t);
        v.push(body.linvel().x);
      }
      // Reported at the end of its third step.
      expect(h.hits[0]?.plane, `throw ${i}`).toBe(0);
      ratios.push(h.hits[0]!.vn / (v.at(-1)! - v.at(-4)!));
      h.dispose();
    }
    ratios.sort((a, b) => a - b);
    expect(Math.abs(ratios[30]! - 1)).toBeLessThan(0.05);
    expect(ratios[6]).toBeGreaterThan(0.85);
    expect(ratios.at(-1)).toBeLessThan(1.05);
  });

  test("IMP-30: a piece jammed against a house and pushed there makes no hit, and one that touches two surfaces makes one on each", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const h = new HeavyDebris([house], () => [house], DT);
    // Standing just clear of the +X wall, then pushed at it with 60 times its weight for 2 s, on and off (a jam's push).
    const p = panel(hx + 0.3, IMPACT.slabTop + 1.3, 0);
    p.q = UPRIGHT_X;
    h.take(p, NOBODY, 0);
    const { body } = (h as unknown as { bodies: { body: { addForce(f: Vec3, w: boolean): void; linvel(): Vec3; setLinvel(v: Vec3, w: boolean): void } }[] }).bodies[0]!;
    let t = run(h, air(60, 180), 1);
    const before = h.hits.length;
    let fastest = 0;
    const step = h as unknown as { world: { step(...a: unknown[]): void } };
    const go = step.world.step.bind(step.world);
    let n = 0;
    step.world.step = (...a) => {
      if (n++ % 16 < 6) body.addForce({ x: -290 * 9.81 * 60, y: 0, z: 0 }, true);
      go(...a);
    };
    for (let i = 0; i < 120; i++) {
      t = run(h, air(60, 180), DT, t);
      fastest = Math.max(fastest, Math.hypot(body.linvel().x, body.linvel().y, body.linvel().z));
    }
    expect(n).toBe(120);
    // (Up to the little it moves between pushes.)
    for (const x of h.hits.slice(before)) expect(x.vn).toBeLessThan(fastest + 0.5);
    expect(fastest).toBeLessThan(3);
    h.dispose();

    // Thrown up under the eave: its two contacts take turns, and are two arrivals, not one at every change.
    for (const speed of [15, 25, 40]) {
      const w = new HeavyDebris([house], () => [house], DT);
      const q = panel(hx + 4, 1.7, 0.7, { x: -speed, y: 1, z: 0 });
      q.q = [0.35, 0.2, 0.45, Math.sqrt(1 - 0.35 ** 2 - 0.2 ** 2 - 0.45 ** 2)];
      w.take(q, NOBODY, 0);
      run(w, air(0), 1);
      const per = new Map<number, number>();
      for (const x of w.hits) per.set(x.plane, (per.get(x.plane) ?? 0) + 1);
      for (const [plane, k] of per) expect(k, `plane ${plane} at ${speed} m/s`).toBeLessThanOrEqual(3);
      w.dispose();
    }
  });

  test("DEB-23: a heavy piece stops at a standing wall and hits it; its own house's walls let it go at first, its own slab doesn't", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const h = new HeavyDebris([house], () => [house], DT);
    // Thrown at the +X end wall (face 0) from 6 m out.
    const p = panel(hx + 6, 1.6, 0, { x: -15, y: 0, z: 0 });
    h.take(p, NOBODY, 0);
    run(h, air(0), 2);
    expect(p.pos.x).toBeGreaterThan(hx);
    const hits = h.hits.filter((x) => x.house === 0);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.plane).toBe(0);
    expect(hits[0]!.vn).toBeGreaterThan(3);
    h.dispose();

    // Its own house: a panel of the +X end wall, made standing in that wall, tears out of it
    // (outward) without a hit.
    const own = new HeavyDebris([house], () => [house], DT);
    const q = panel(hx, IMPACT.slabTop + 1.25, 0, { x: 12, y: 0, z: 0 });
    q.q = UPRIGHT_X;
    own.take(q, house, 0);
    run(own, air(0), 1);
    expect(q.pos.x).toBeGreaterThan(hx + 1);
    expect(own.hits.length).toBe(0);
    // Its own slab holds it up.
    const r = panel(0, 1.2, 0);
    own.take(r, house, 1);
    run(own, air(0), 3, 1);
    expect(r.pos.y).toBeCloseTo(IMPACT.slabTop + 0.075, 1);
    own.dispose();
  });

  test("DEB-32: its own house lets a heavy piece go only while it tears away: driven into its own wall, thrown at it from just clear, or slid into the next bay's roof, it stops", () => {
    // Every step judged by the pass-through checker (Spec 10 IMP-01) too.
    const watch = (b: Building, h: HeavyDebris, p: Piece, seconds: number, each: (p: Piece) => void) => {
      const mon = new PassThroughMonitor([b]);
      let t = 0;
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        h.step(air(0), "open", (t += DT));
        mon.observe(t, [{ key: "p", source: "debris", label: p.def.label, pos: p.pos }]);
        each(p);
      }
      return mon.violations;
    };

    // Lying flat across the +X end wall it overlaps when made, driven deeper into it: the wall
    // stops it (its center never reaches the wall).
    let house = exactHouse();
    const hx = house.width / 2;
    let h = new HeavyDebris([house], () => [house], DT);
    const a = panel(hx - 1.5, 1.6, 0, { x: 12, y: 0, z: 0 });
    h.take(a, house, 0);
    let most = -Infinity;
    expect(watch(house, h, a, 1, (p) => (most = Math.max(most, p.pos.x)))).toEqual([]);
    expect(most).toBeLessThan(hx);
    h.dispose();

    // Made 5 cm clear of that wall, outside, and thrown at it at 15 m/s (25 cm a step): not an
    // overlap when made, so the wall stops it from the start.
    house = exactHouse();
    h = new HeavyDebris([house], () => [house], DT);
    const b = panel(hx + 0.075 + 2.05, 1.6, 0, { x: -15, y: 0, z: 0 });
    h.take(b, house, 0);
    let least = Infinity;
    expect(watch(house, h, b, 1, (p) => (least = Math.min(least, p.pos.x)))).toEqual([]);
    expect(least).toBeGreaterThan(hx);
    h.dispose();

    // A failed end bay's roof sections, sliding along the roof (+x) into the next bay's
    // standing sections: those stop them (the BL-001 crossing, over the ridge).
    house = exactHouse();
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => taken.push(p) };
    const rec = { part: "roofBay" as const, index: 0, time: 0, load: 3000, capacity: 1000, mph: 150, sign: 1, wind: { x: 0, y: 0, z: 0 } };
    field.spawnFrom(house, rec);
    house.bays[0]!.failed = rec;
    house.rev++;
    expect(taken.length).toBe(2);
    const edge = -house.width / 2 - LAYOUT.overhang + (house.width + 2 * LAYOUT.overhang) / house.nx;
    for (const p of taken) {
      h = new HeavyDebris([house], () => [house], DT);
      p.vel = { x: 8, y: 3, z: 0 };
      h.take(p, house, 0);
      most = -Infinity;
      expect(watch(house, h, p, 0.4, (q) => (most = Math.max(most, q.pos.x)))).toEqual([]);
      expect(most).toBeLessThan(edge);
      h.dispose();
    }
  });

  test("DEB-25: a resting piece wakes only for wind that can move it, retires once the tornado has gone, and runs the same every time", () => {
    const poses = () => {
      // A wall panel standing on its 2.4 m edge, leaning back against a house's +X end wall; the
      // wind blows away from the wall, onto its face.
      const house = exactHouse();
      const hx = house.width / 2;
      const h = new HeavyDebris([house], () => [house], DT);
      const p = panel(hx + 0.35, 1.3, 0);
      // Same id each run: it seeds the body's snag draws (Spec 04 v2.4).
      p.id = 4242;
      // Box X (length) along world Z, Y (thickness) along world X, Z (width) up; top tipped 5° toward the wall.
      const perm: [number, number, number, number] = [-0.5, -0.5, -0.5, 0.5];
      const a = (5 * Math.PI) / 180;
      const tip: [number, number, number, number] = [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
      const mul = (x: number[], y: number[]): [number, number, number, number] => [
        x[3]! * y[0]! + x[0]! * y[3]! + x[1]! * y[2]! - x[2]! * y[1]!,
        x[3]! * y[1]! - x[0]! * y[2]! + x[1]! * y[3]! + x[2]! * y[0]!,
        x[3]! * y[2]! + x[0]! * y[1]! - x[1]! * y[0]! + x[2]! * y[3]!,
        x[3]! * y[3]! - x[0]! * y[0]! - x[1]! * y[1]! - x[2]! * y[2]!,
      ];
      p.q = mul(tip, perm);
      h.take(p, NOBODY, 0);
      let t = run(h, air(0), 4);
      expect(p.resting).toBe(true);
      expect(p.pos.y).toBeGreaterThan(1); // still standing, leaning on the wall
      const at = { ...p.pos };
      // A light wind can't move 290 kg.
      t = run(h, air(10), 2, t);
      expect(p.resting).toBe(true);
      expect(Math.hypot(p.pos.x - at.x, p.pos.z - at.z)).toBeLessThan(0.01);
      // 150 mph on its face does.
      t = run(h, air(150), 3, t);
      expect(Math.hypot(p.pos.x - at.x, p.pos.z - at.z)).toBeGreaterThan(1);
      // Calm, tornado far away: it comes to rest and is retired to the debris field.
      t = run(h, air(0, 0, true), 8, t);
      expect(p.rigid).toBe(false);
      expect(p.resting).toBe(true);
      expect(h.count).toBe(0);
      h.dispose();
      return [p.pos.x, p.pos.y, p.pos.z, ...p.q];
    };
    expect(poses()).toEqual(poses());
  });
});

describe("Spec 04 v2.1 — heavy debris beside the sim, at a fixed lag", () => {
  test("DEB-26: same heavy-piece poses and house damage in-process or lagging by a varying amount; never more than 8 steps ahead", async () => {
    const { createSim } = await import("../../src/sim/loop");
    const { createDeferredHeavy } = await import("../../src/sim/heavyBackend");
    const { QUICK_PASS } = await import("../harness/runPassthrough");
    const { createRng } = await import("../../src/sim/rng");
    const { SIM_DEFAULTS } = await import("../../src/config/sim");
    const SIM_DT = SIM_DEFAULTS.dt;
    const T = 5;
    const run = (deferred: boolean) => {
      let backend: ReturnType<typeof createDeferredHeavy> | null = null;
      const sim = createSim(deferred ? { heavy: (_s, b, dt) => (backend = createDeferredHeavy(b, dt)) } : {}, 3, QUICK_PASS);
      const rng = createRng(7);
      let maxPending = 0;
      let frames = 0;
      while (sim.time < T - 1e-9) {
        // Never past T, so both runs are compared at the same sim time (a lagging frame
        // otherwise overshoots by up to a frame). A lagging frame also keeps up to one step
        // banked, so feed only what is left beyond it.
        const banked = sim.detailLagging ? SIM_DT : 0;
        sim.advance(Math.max(0, Math.min(1 / 30, T - sim.time - banked)));
        frames++;
        const b = backend as ReturnType<typeof createDeferredHeavy> | null;
        if (b) {
          maxPending = Math.max(maxPending, b.pending);
          // The worker gets 0–3 steps done per frame, at random.
          b.run(Math.floor(rng() * 4));
        }
      }
      const pieces = sim.debris.pieces.filter((p) => p.def.mass >= HEAVY.minKg && p.represents === 1);
      return {
        time: sim.time,
        maxPending,
        frames,
        heavy: pieces.length,
        poses: JSON.stringify(pieces.map((p) => [p.pos.x, p.pos.y, p.pos.z, ...p.q])),
        damage: sim.world.buildings.map((b) => b.dod).join(""),
      };
    };
    const a = run(false);
    const b = run(true);
    expect(a.heavy).toBeGreaterThan(20);
    // It did lag (the sim had to wait for it) and never ran more than 8 steps ahead.
    expect(b.frames).toBeGreaterThan(a.frames);
    expect(b.maxPending).toBeLessThanOrEqual(HEAVY.lagSteps + 1);
    expect(b.time).toBeCloseTo(a.time, 9);
    expect(b.heavy).toBe(a.heavy);
    expect(b.poses).toBe(a.poses);
    expect(b.damage).toBe(a.damage);
  }, 60_000);
});

describe("Spec 04 v2.2 — far pieces at 30 Hz", () => {
  test("DEB-27: far from the core, pieces stepped every other step end up where they do stepped every step", async () => {
    const { DEBRIS } = await import("../../src/config/debris");
    const flight = (farRmax: number) => {
      const field = new DebrisField(5);
      field.farRmax = farRmax;
      field.slowStep = 0;
      // The tornado 2 km away; the pieces sit in a uniform 40 m/s wind (the tunnel flow).
      const s = { ...air(90), center: { x: -2000, z: 0 }, rMax: 300 };
      for (let i = 0; i < 200; i++) field.launch("stud", { x: i * 0.5, y: 30, z: 0 }, { x: 0, y: 0, z: 0 }, [0, 0, 0, 1], 0);
      const dt = DEBRIS.stepInterval / 120;
      let stepped = 0;
      for (let n = 0; n < 120; n++) {
        const before = field.pieces.map((p) => p.pos.x);
        field.step(dt, s, "open", false, n * dt);
        stepped += field.pieces.filter((p, i) => p.pos.x !== before[i]).length;
      }
      const ps = field.pieces;
      const mean = (f: (p: Piece) => number) => ps.reduce((a, p) => a + f(p), 0) / ps.length;
      return { x: mean((p) => p.pos.x), y: mean((p) => p.pos.y), share: stepped / (120 * 200) };
    };
    const every = flight(Infinity);
    const half = flight(1.5);
    const travelled = every.x - 50;
    expect(travelled).toBeGreaterThan(20);
    expect(Math.abs(half.x - every.x)).toBeLessThan(0.02 * travelled);
    expect(Math.abs(half.y - every.y)).toBeLessThan(0.02 * travelled);
    expect(every.share).toBeCloseTo(1, 1);
    expect(half.share).toBeCloseTo(0.5, 1);
  });

  test("DEB-56: near the core slow pieces are stepped every other step until they are fast, end up where they do stepped every step, and none goes through a wall", async () => {
    const { DEBRIS } = await import("../../src/config/debris");
    const { overSlab: over } = await import("../../src/core/impact/envelope");
    const house = exactHouse();
    // 400 pieces in the core's reach: shingles and studs let go 20 m up in 90 mph, or blown by 40 mph against a house's west wall.
    const flight = (slowStep: number, wind: number, at: (i: number) => { x: number; y: number; z: number }, walls: boolean) => {
      const field = new DebrisField(5);
      field.slowStep = slowStep;
      field.dispersion = false;
      const s = { ...air(wind), center: { x: 0, z: 0 }, rMax: 300 };
      for (let i = 0; i < 400; i++) field.launch(i % 2 ? "stud" : "shingle", at(i), { x: 0, y: 0, z: 0 }, [0, 0, 0, 1], 0);
      const start = field.pieces.map((p) => ({ ...p.pos }));
      const dt = DEBRIS.stepInterval / 120;
      const share = { slow: [0, 0], fast: [0, 0] };
      const all = [...field.pieces];
      for (let n = 0; n < 90; n++) {
        const before = all.map((p) => ({ x: p.pos.x, y: p.pos.y, v: Math.hypot(p.vel.x, p.vel.y, p.vel.z) }));
        field.step(dt, s, "open", false, n * dt, Infinity, walls ? { near: () => [house] } : undefined);
        all.forEach((p, i) => {
          if (p.resting || n === 0) return;
          const c = share[before[i]!.v < DEBRIS.slowStep ? "slow" : "fast"];
          c[0]! += +(p.pos.x !== before[i]!.x || p.pos.y !== before[i]!.y);
          c[1]!++;
        });
      }
      const mean = (f: (i: number) => number) => all.reduce((a, _, i) => a + f(i), 0) / all.length;
      return { x: mean((i) => all[i]!.pos.x - start[i]!.x), y: mean((i) => all[i]!.pos.y - start[i]!.y), slow: share.slow[0]! / share.slow[1]!, fast: share.fast[0]! / share.fast[1]!, inside: all.filter((p) => over(house, p.pos) && Math.abs(p.pos.x) < house.width / 2 - 0.3 && p.pos.y < 2).length, against: all.filter((p) => p.pos.x < 0 && p.pos.x > -house.width / 2 - 1).length };
    };
    const aloft = (i: number) => ({ x: i * 0.5, y: 20, z: 0 });
    const every = flight(0, 90, aloft, false);
    const half = flight(DEBRIS.slowStep, 90, aloft, false);
    const travelled = Math.hypot(every.x, every.y);
    expect(travelled).toBeGreaterThan(15);
    expect(Math.hypot(half.x - every.x, half.y - every.y)).toBeLessThan(0.02 * travelled);
    expect(every.slow).toBeCloseTo(1, 1);
    expect(half.slow).toBeCloseTo(0.5, 1);
    expect(half.fast).toBeCloseTo(1, 1);
    // Sliding over the ground, as far too (where each catches on something is chance, a few percent).
    const lying = (i: number) => ({ x: i * 0.5, y: 0.03, z: 0 });
    const slid = [0, DEBRIS.slowStep].map((v) => flight(v, 60, lying, false));
    expect(slid[0]!.x).toBeGreaterThan(1);
    expect(Math.abs(slid[1]!.x / slid[0]!.x - 1)).toBeLessThan(0.05);
    // (Where that wall has no window: glass they may break.)
    const wall = (i: number) => ({ x: -house.width / 2 - 1.5 - (i % 7) * 0.13, y: 0.6 + (i % 12) * 0.07, z: (i % 2 ? 1 : -1) * (1.3 + (i % 5) * 0.25) });
    for (const slow of [0, DEBRIS.slowStep]) {
      const f = flight(slow, 40, wall, true);
      expect(f.against, `${slow} m/s`).toBeGreaterThan(100);
      expect(f.inside, `${slow} m/s`).toBe(0);
    }
  });
});

describe("Spec 04 v2.3–2.4 — a swept slab is clean", () => {
  const sweepRec = { part: "sweep" as const, index: 0, time: 0, load: 9e5, capacity: 1e5, mph: 200, sign: 1, wind: { x: 90, y: 0, z: 0 } };

  test("DEB-28: the heavy world carries off pieces lying on a swept slab; fast-moving ones and those beside it stay", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const h = new HeavyDebris([house], () => [house], DT);
    const on = panel(0, 1.2, 0);
    const beside = panel(hx + 4, 1, 0);
    h.take(on, NOBODY, 0);
    h.take(beside, NOBODY, 0);
    let t = run(h, air(0), 3);
    expect(on.resting && beside.resting).toBe(true);
    expect(overSlab(house, on.pos)).toBe(true);
    // Thrown across the slab inside the house (its walls stand), low: over it and fast when
    // it is carried off.
    const flying = panel(-hx + 2.5, 1.0, 2.5, { x: 8, y: 2, z: 0 });
    h.take(flying, NOBODY, t);
    t = run(h, air(0), 0.25, t);
    expect(overSlab(house, flying.pos)).toBe(true);
    expect(Math.hypot(flying.vel.x, flying.vel.y, flying.vel.z)).toBeGreaterThan(HEAVY.creepSpeed);
    h.carryOff(0);
    expect(on.hidden && on.swept && on.settleNow).toBe(true);
    expect(on.rigid).toBe(false);
    expect(beside.hidden).toBeFalsy();
    expect(flying.hidden).toBeFalsy();
    expect(h.count).toBe(2);
    // Its own house's pieces still coming down over the slab go too, at any speed.
    const own = panel(-1, 2.5, -2, { x: 3, y: -6, z: 0 });
    h.take(own, house, t);
    run(h, air(0), 2 * DT, t);
    expect(Math.hypot(own.vel.x, own.vel.y, own.vel.z)).toBeGreaterThan(HEAVY.creepSpeed);
    h.carryOff(0);
    expect(own.hidden && own.swept).toBe(true);
    expect(flying.hidden).toBeFalsy();
    expect(h.count).toBe(2);
    h.dispose();
  });

  test("DEB-28: a sweep wakes what lies on the slab and leaves it to the wind for 2 s, then carries off the rest", () => {
    const house = exactHouse();
    const h = new HeavyDebris([house], () => [house], DT);
    const on = panel(0, 1.2, 0);
    h.take(on, NOBODY, 0);
    let t = run(h, air(0), 4);
    expect(on.resting).toBe(true);
    h.sweep(0);
    expect(on.hidden).toBeFalsy();
    t = run(h, air(0), HEAVY.sweepGraceS - 0.1, t);
    expect(on.hidden).toBeFalsy();
    run(h, air(0), 0.2, t);
    expect(on.hidden && on.swept).toBe(true);
    expect(h.count).toBe(0);
    h.dispose();
  });

  test("DEB-28: the engine reports pieces still on a slab 2 s after it learns it was swept as swept", async () => {
    const { HeavyEngine, HEAVY_STATE, HEAVY_STRIDE } = await import("../../src/sim/heavyEngine");
    const { townState } = await import("../../src/sim/townColliders");
    const states = new Map<number, number>();
    const record = (r: { poses: Float32Array }) => {
      for (let o = 0; o < r.poses.length; o += HEAVY_STRIDE) states.set(r.poses[o]!, r.poses[o + 11]!);
    };
    const house = exactHouse();
    const engine = new HeavyEngine([house], DT);
    const tornado = air(0);
    let n = 0;
    const step = (town: ReturnType<typeof townState>[] = [], takes: Parameters<typeof engine.step>[0]["takes"] = []) =>
      record(engine.step({ n: n++, tornado, terrain: "open", time: n * DT, takes, town }));
    const take = (key: number, pos: Vec3, vel = { x: 0, y: 0, z: 0 }) => ({ key, label: "Wall panel", dims: [4, 2.4, 0.15] as [number, number, number], mass: 290, pos, q: [0, 0, 0, 1] as [number, number, number, number], vel, source: 0, time: n * DT });
    step([], [take(7, { x: 0, y: 1.2, z: 0 })]);
    for (let i = 0; i < 180; i++) step();
    house.sweep.failed = { part: "sweep", index: 0, time: 3, load: 1, capacity: 1, mph: 200, sign: 1, wind: { x: 0, y: 0, z: 0 } };
    // A wall panel that failed in the same step as the sweep, falling onto the slab.
    step([townState(0, house)], [take(8, { x: 1, y: 1.8, z: 2 }, { x: 0, y: -1, z: 0 })]);
    expect(states.get(7)).not.toBe(HEAVY_STATE.swept);
    for (let i = 0; i < Math.round((HEAVY.sweepGraceS + 0.1) / DT); i++) step();
    expect(states.get(7)).toBe(HEAVY_STATE.swept);
    expect(states.get(8)).toBe(HEAVY_STATE.swept);
    expect(engine.debris.count).toBe(0);
    engine.dispose();
  });

  test("DEB-28: pieces the engine retired during the lag before it saw the sweep are caught as their results arrive", async () => {
    const { LagSweeps } = await import("../../src/sim/heavyBackend");
    const house = exactHouse();
    const lag = new LagSweeps();
    const onSlab = { x: 0, y: IMPACT.slabTop + 0.1, z: 0 };
    const beside = { x: house.width / 2 + 4, y: 0.1, z: 0 };
    lag.sent(house, 20);
    // Retired in step 15 (before the engine saw the sweep in step 20): it was lying there.
    expect(lag.catches(onSlab, 15)?.id).toBe(house.id);
    expect(lag.catches(beside, 15)).toBeNull();
    // Retired in or after step 20: the engine already swept what lay there; this landed later.
    expect(lag.catches(onSlab, 20)).toBeNull();
    lag.applied(20);
    expect(lag.catches(onSlab, 15)).toBeNull();
  });

  /** Slide a house 2 m along +X with the debris field, a step at a time, till all is at rest. */
  function slide(house: Building, field: DebrisField, each?: () => void): void {
    const targets = { near: () => [house] };
    let t = 0;
    const step = () => {
      field.step(DT, air(0), "open", false, (t += DT), Infinity, targets);
      each?.();
    };
    step();
    house.slide = newSlide({ x: 1, y: 0, z: 0 });
    field.startSlide(house, t);
    while (stepSlide(house, DT)) {
      field.stepSlide(house);
      step();
    }
    field.endSlide(house, t);
    for (let i = 0; i < 60; i++) step();
  }

  test("DEB-35: a sliding house takes the debris field's light pieces along: pushed ahead by a wall, swept along inside, stuck in it; the rest stay, and none crosses a wall", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const field = new DebrisField(1);
    const light = (x: number, y: number, settled = false) => {
      const p = panel(x, y, 0);
      p.def = sheet("Shingle", 0.4, 0.3, 0.02, 1.5);
      p.resting = true;
      p.rigid = false;
      if (settled) field["settle"](p);
      else field.pieces.push(p);
      return p;
    };
    const slab = IMPACT.slabTop;
    // On the ground 0.7 m off the +X end wall, twice; on the slab by the −X wall (which passes over
    // it); 10 m off; mid-house on the slab; on the slab's rim outside the +X wall.
    const at = [
      light(hx + 0.7, 0.01, true),
      light(hx + 0.8, 0.01),
      light(-hx + 0.5, slab + 0.01, true),
      light(hx + 10, 0.01, true),
      light(0, slab + 0.01, true),
      light(hx + 0.05, slab + 0.01, true),
    ].map((p) => p.pos.x);
    const wall = house.panels.findIndex((q) => q.face === 0);
    const stuck = panel(hx + 0.2, 1.2, 0);
    stuck.def = sheet("Shingle", 0.4, 0.3, 0.02, 1.5);
    stuck.rigid = false;
    field["lodge"](stuck, { x: hx, y: 1.2, z: 0 }, { x: -1, y: 0, z: 0 }, `${house.id}:w:${wall}`);
    const seen = () => [...field.pieces, ...field.settled].filter((p) => !p.hidden);
    const mass = () => seen().reduce((m, p) => m + p.def.mass * p.represents, 0);
    const m0 = mass();
    const stuckAt = stuck.pos.x;
    const mon = new PassThroughMonitor([house]);
    // (A settled piece the house takes is a new object in the same place: followed by who is nearest.)
    let last = seen().map((p, k) => ({ key: `p${k}`, x: p.pos.x }));
    let t = 0;
    slide(house, field, () => {
      const now = seen();
      expect(now.length).toBe(7);
      expect(mass()).toBeCloseTo(m0, 9);
      const free = new Set(now);
      last = last.map(({ key, x }) => {
        const p = [...free].reduce((a, b) => (Math.abs(b.pos.x - x) < Math.abs(a.pos.x - x) ? b : a));
        free.delete(p);
        return { key, x: p.pos.x };
      });
      mon.observe((t += DT), now.filter((p) => !p.lodgedIn).map((p) => ({ key: last.find((q) => q.x === p.pos.x)!.key, source: "debris" as const, label: "t", pos: { ...p.pos } })));
    });
    expect(mon.violations).toEqual([]);
    const free = seen().filter((p) => !p.lodgedIn);
    const near = (x: number) => free.find((p) => Math.abs(p.pos.x - x) < 0.02);
    expect(near(at[3]!)).toBeDefined(); // clear of it
    expect(near(at[4]!)).toBeDefined(); // the slab stays, and what lies on it
    // Pushed ahead: outside the end wall where it stopped, on the ground off the slab's edge.
    const ahead = free.filter((p) => p.pos.x > hx + 1.9 && p.pos.x < hx + 9);
    expect(ahead.length).toBe(3);
    for (const p of ahead) expect(p.pos.y).toBeLessThan(0.05);
    // Swept along inside, still on the slab.
    const inside = free.filter((p) => p.pos.x > -hx + 1.9 && p.pos.x < -hx + 3);
    expect(inside.length).toBe(1);
    expect(inside[0]!.pos.y).toBeCloseTo(slab + 0.01, 2);
    // Stuck in the wall, it went with it, and falls free when the wall goes.
    const s = seen().find((p) => p.lodgedIn)!;
    expect(s.pos.x).toBeCloseTo(stuckAt + SLIDE.distance, 6);
    field.releaseSurface(house, "wallPanel", wall);
    expect(seen().some((p) => p.lodgedIn)).toBe(false);
    expect(mass()).toBeCloseTo(m0, 9);
    expect(field.pieces.some((p) => !p.resting && Math.abs(p.pos.x - s.pos.x) < 1e-9)).toBe(true);
  });

  test("DEB-35: a long piece stuck low in a wall, its middle out over the ground, rides up onto the slab as the house takes it there", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const field = new DebrisField(1);
    // A 3 m gutter in the −X wall from outside, sloping up to it from near the ground; the house
    // slides +X.
    const g = panel(-hx - 1.45, 0.25, 0);
    g.def = sheet("Gutter length", 3, 0.127, 0.127, 1.8);
    g.rigid = false;
    const wall = house.panels.findIndex((q) => q.face === 2 && Math.abs(q.u) < q.len / 2);
    field["lodge"](g, { x: -hx, y: 0.4, z: 0 }, { x: Math.cos(0.1), y: Math.sin(0.1), z: 0 }, `${house.id}:w:${wall}`);
    const seen = () => [...field.pieces, ...field.settled].find((p) => !p.hidden)!;
    const from = seen().pos.x;
    expect(from).toBeLessThan(-slabHalf(house).x);
    const mon = new PassThroughMonitor([house]);
    let t = 0;
    slide(house, field, () => mon.observe((t += DT), [{ key: "g", source: "debris" as const, label: "gutter", pos: { ...seen().pos } }]));
    expect(seen().pos.x).toBeCloseTo(from + SLIDE.distance, 6);
    expect(seen().pos.x).toBeGreaterThan(-slabHalf(house).x);
    expect(seen().pos.y - supportHeight(seen())).toBeGreaterThan(IMPACT.slabTop - 1e-6);
    expect(mon.violations).toEqual([]);
  });

  test("DEB-35: a part that fails while the house slides lets go of what it held, and a flying piece bounces off the moving wall at the speed between them", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const field = new DebrisField(1);
    const wall = house.panels.findIndex((q) => q.face === 0 && Math.abs(q.u) < q.len / 2);
    const stuck = panel(hx + 0.2, 1.2, 0);
    stuck.def = sheet("Shingle", 0.4, 0.3, 0.02, 1.5);
    stuck.rigid = false;
    field["lodge"](stuck, { x: hx, y: 1.2, z: house.panels[wall]!.u }, { x: -1, y: 0, z: 0 }, `${house.id}:w:${wall}`);
    const targets = { near: () => [house] };
    house.slide = newSlide({ x: 1, y: 0, z: 0 });
    field.startSlide(house, 0);
    for (let i = 0; i < 45; i++) {
      stepSlide(house, DT);
      field.stepSlide(house);
      field.step(DT, air(0), "open", false, i * DT, Infinity, targets);
    }
    // At its fastest, 2.7 m/s, it meets a piece hanging still in front of it.
    const v = house.moving!.x / DT;
    expect(v).toBeGreaterThan(2.5);
    const still = panel(hx + house.shift!.x + 0.02, 1.5, house.panels[wall]!.u);
    still.def = sheet("Shingle", 0.02, 0.02, 0.02, 1.5);
    still.rigid = false;
    field.pieces.push(still);
    stepSlide(house, DT);
    field.stepSlide(house);
    field.step(DT, air(0), "open", false, 1, Infinity, targets);
    expect(still.pos.x).toBeGreaterThan(hx + house.shift!.x);
    expect(still.vel.x).toBeGreaterThan(v); // carried off faster than the wall
    expect(still.vel.x).toBeLessThan(2 * v);
    // The wall goes: what stuck in it is free, and doesn't slide on with the house.
    const x = [...field.pieces].find((p) => p.lodgedIn)!.pos.x;
    house.panels[wall]!.failed = { part: "wallPanel", index: wall, time: 1, load: 1, capacity: 1, mph: 100, sign: 1, wind: { x: 0, y: 0, z: 0 } };
    field.releaseSurface(house, "wallPanel", wall);
    while (stepSlide(house, DT)) {
      field.stepSlide(house);
      field.step(DT, air(0), "open", false, 1, Infinity, targets);
    }
    field.endSlide(house, 2);
    const freed = field.pieces.filter((p) => !p.hidden && p !== still);
    expect(freed.length).toBe(1);
    expect(Math.abs(freed[0]!.pos.x - x)).toBeLessThan(0.3);
    expect(freed[0]!.pos.y).toBeLessThan(0.5);
  });

  test("DEB-35: a heavy piece already at rest for good on a house, against it or in its way goes back to the heavy world as the house starts to slide; one clear of it stays", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => void taken.push(p) };
    const roof = panel(0, IMPACT.slabTop + house.wallHeight + house.roofRise + 0.1, 0);
    const ahead = panel(hx + 3, 0.08, 0); // its near end 1 m off the wall
    const beyond = panel(hx + 7, 0.08, 0);
    const behind = panel(-hx - 5, 0.08, 0);
    for (const p of [roof, ahead, beyond, behind]) {
      Object.assign(p, { rigid: false, resting: true });
      field["settle"](p);
    }
    house.slide = newSlide({ x: 1, y: 0, z: 0 });
    field.startSlide(house, 0);
    expect(taken.map((p) => p.pos.x).sort((a, b) => a - b)).toEqual([0, hx + 3]);
    expect(roof.hidden && ahead.hidden).toBe(true);
    expect(beyond.hidden || behind.hidden).toBeFalsy();
  });

  test("DEB-35: in a violent pass every house that shifts slides 2 m in 1.5 s, the engine's and the sim's in the same place at each step whose poses the sim applies, and nothing crosses a wall", async () => {
    await initRapier();
    /** Every house's shift in the engine, by step. */
    const engine: { x: number; z: number }[][] = [];
    const sim = createSim(
      {
        town: "houses", trees: false, area: { x: 0, z: 0, radius: 150 }, start: { x: -230, z: 0 },
        heavy: (_seed, buildings, dt) => {
          const h = createLocalHeavy(buildings, dt);
          const copies = (h.engine as unknown as { copies: Building[] }).copies;
          return { ...h, get done() { return h.done; }, post: (m) => {
            h.post(m);
            engine[m.n] = copies.map((b) => ({ x: b.shift?.x ?? 0, z: b.shift?.z ?? 0 }));
          } };
        },
      },
      1, { vPeak: 68, rMax: 150, heading: 0, translationSpeed: 25, tUp: 0.5, tMature: 900 },
    );
    const B = sim.world.buildings;
    const mon = new PassThroughMonitor(B);
    const ids = new Map<Piece, string>();
    const was = B.map(() => ({ x: 0, z: 0 }));
    const steps = B.map(() => 0);
    let fastest = 0;
    let apart = 0;
    sim.observe({
      debrisStep: () => {
        const n = engine.length - 1 - HEAVY.lagSteps;
        B.forEach((b, i) => {
          const x = b.shift?.x ?? 0;
          const z = b.shift?.z ?? 0;
          const d = Math.hypot(x - was[i]!.x, z - was[i]!.z);
          if (d > 0) steps[i]!++;
          fastest = Math.max(fastest, d / DT);
          was[i] = { x, z };
          if (n >= 0) apart = Math.max(apart, Math.hypot(x - engine[n]![i]!.x, z - engine[n]![i]!.z));
        });
        mon.observe(sim.time, sim.debris.pieces.filter((p) => !p.hidden).map((p) => ({ key: ids.get(p) ?? (ids.set(p, `p${ids.size}`), ids.get(p)!), source: "debris" as const, label: p.def.label, pos: { ...p.pos } })));
      },
    });
    while (sim.time < 9) sim.advance(0.2);
    const slid = B.filter((b) => b.shift);
    expect(slid.length).toBeGreaterThan(5);
    expect(apart).toBeLessThan(1e-9);
    expect(fastest).toBeGreaterThan(2.5);
    expect(fastest).toBeLessThan(2.7);
    const done = B.filter((b, i) => b.shift && steps[i] === 90);
    expect(done.length).toBeGreaterThan(3);
    for (const b of done) expect(Math.hypot(b.shift!.x, b.shift!.z)).toBeCloseTo(SLIDE.distance, 9);
    expect(mon.violations.map((v) => `${v.kind} ${v.label} #${v.house} ${v.detail}`)).toEqual([]);
  });

  test("DEB-28: the debris field's sweep hands retired heavy pieces back to the wind and carries off any house's light rubble on the slab", () => {
    const house = exactHouse();
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => taken.push(p) };
    const settledAt = (p: Piece) => {
      p.rigid = false;
      p.resting = true;
      p.settleNow = true;
      field.pieces.push(p);
    };
    const retired = panel(0, IMPACT.slabTop + 0.075, 0);
    const neighbors = panel(1, IMPACT.slabTop + 0.2, 1, undefined, 99);
    neighbors.def = sheet("Shingle", 0.3, 0.3, 0.01, 1);
    const beside = panel(house.width / 2 + 4, 0.075, 0);
    for (const p of [retired, neighbors, beside]) settledAt(p);
    field.step(DT * 2, air(0, 0, true), "open", false, 1);
    expect(field.settled).toContain(retired);
    field.spawnFrom(house, sweepRec);
    // The retired panel is back in the heavy world (a new piece where it lay), not deleted.
    expect(retired.hidden).toBe(true);
    const back = taken.find((p) => p.def.mass === retired.def.mass);
    expect(back).toBeDefined();
    expect(back!.pos).toEqual(retired.pos);
    expect(back!.rigid).toBe(true);
    expect(field.pieces).toContain(back);
    expect(neighbors.hidden).toBe(true);
    expect(beside.hidden).toBeFalsy();
    expect(field.massSwept).toBeCloseTo(1, 5);
  });
});

describe("Spec 04 v2.4 — heavy pieces fall where they stood", () => {
  test("DEB-29: a failed heavy wall panel starts upright where it stood and tips over onto the slab, never jumping", () => {
    const house = exactHouse();
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => taken.push(p) };
    // Pushed in (sign +1) by a wind that can't move it: it falls inward.
    field.spawnFrom(house, { part: "wallPanel", index: 1, time: 0, load: 3000, capacity: 1000, mph: 60, sign: 1, wind: { x: 1, y: 0, z: 0 } });
    const p = taken[0]!;
    expect(p).toBeDefined();
    const normal = () => {
      const [x, y, z, w] = p.q;
      // Box Y (thickness) axis in world: the broad face's normal.
      return { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) };
    };
    // Upright, at its own place, with its top tipping inward at 1.5 m/s.
    expect(Math.abs(normal().y)).toBeLessThan(0.01);
    expect(p.pos.y).toBeCloseTo(IMPACT.slabTop + house.wallHeight / 2, 5);
    expect(p.angVel).toBeDefined();
    const inward = { x: -p.pos.x, z: -p.pos.z };
    // The top's velocity: the center's plus ω × (up · H/2).
    const H2 = house.wallHeight / 2;
    const vTop = { x: -p.angVel!.z * H2 + p.vel.x, z: p.angVel!.x * H2 + p.vel.z };
    expect(vTop.x * inward.x + vTop.z * inward.z).toBeGreaterThan(0);
    expect(Math.hypot(vTop.x, vTop.z)).toBeCloseTo(1.5, 1);

    // In the heavy world (its own panel gone from the house): it tips over and lies flat on the slab.
    house.panels[1]!.failed = { part: "wallPanel", index: 1, time: 0, load: 1, capacity: 1, mph: 60, sign: 1, wind: { x: 0, y: 0, z: 0 } };
    const h = new HeavyDebris([house], () => [house], DT);
    h.take(p, house, 0);
    let last = { ...p.pos };
    let maxJump = 0;
    let t = 0;
    for (let i = 0; i < 240; i++) {
      h.step(air(0), "open", (t += DT));
      maxJump = Math.max(maxJump, Math.hypot(p.pos.x - last.x, p.pos.y - last.y, p.pos.z - last.z));
      last = { ...p.pos };
    }
    expect(Math.abs(normal().y)).toBeGreaterThan(0.95);
    expect(p.pos.y).toBeCloseTo(IMPACT.slabTop + 0.075, 1);
    expect(overSlab(house, p.pos)).toBe(true);
    expect(maxJump).toBeLessThan(0.15);
    h.dispose();
  });
});

describe("Spec 04 v2.4 — heavy pieces snag on the ground", () => {
  test("DEB-30: snag distances follow the terrain's mean free path", async () => {
    const { snagDraw } = await import("../../src/sim/heavyDebris");
    const { DEBRIS } = await import("../../src/config/debris");
    let sum = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) sum += -DEBRIS.snagDistance.suburban * Math.log(snagDraw(i % 500, Math.floor(i / 500)));
    expect(sum / N / DEBRIS.snagDistance.suburban).toBeGreaterThan(0.9);
    expect(sum / N / DEBRIS.snagDistance.suburban).toBeLessThan(1.1);
    // The same body and snag number give the same draw.
    expect(snagDraw(17, 3)).toBe(snagDraw(17, 3));
  });

  test("DEB-50: a body that slides from open ground into town snags within the step's own path, never set back", async () => {
    const { snagDraw } = await import("../../src/sim/heavyDebris");
    const { DEBRIS } = await import("../../src/config/debris");
    const open = DEBRIS.snagDistance.open;
    const urban = DEBRIS.snagDistance.urban;
    // One that uses up 0.6 of its free path in the open (18 m, over two urban ones).
    let id = 1;
    while (!(-Math.log(snagDraw(id, 0)) > 0.75 && -Math.log(snagDraw(id, 0)) < 0.85)) id++;
    const draw = -Math.log(snagDraw(id, 0));
    const h = new HeavyDebris([], () => [], DT);
    const p = panel(0, 0.076, 0, { x: 30, y: 0, z: 0 });
    p.id = id;
    h.take(p, NOBODY, 0);
    let t = 0;
    let edge = 0;
    let back = 0;
    let stopped: number | null = null;
    for (let i = 0; i < 240 && stopped === null; i++) {
      const x = p.pos.x;
      if (!edge && x >= 0.6 * open) edge = x;
      // (Pushed along: friction alone would stop it first.)
      h.world.forEachRigidBody((b) => {
        if (b.isDynamic()) b.setLinvel({ x: 30, y: b.linvel().y, z: 0 }, true);
      });
      h.step(air(0), edge ? "urban" : "open", (t += DT));
      back = Math.max(back, x - p.pos.x);
      if (p.vel.x < 0.3) stopped = p.pos.x;
    }
    expect(edge).toBeGreaterThan(0);
    expect(back).toBeLessThan(0.01);
    expect(stopped).not.toBeNull();
    // It stops where the shares of the two free paths add up to its draw.
    expect(Math.abs(stopped! - (edge + (draw - edge / open) * urban))).toBeLessThan(0.6);
    h.dispose();
  });

  test("DEB-30: a sliding panel snags at its drawn distance, stays pinned while pushed into it, and is free moving away or lifted clear", async () => {
    const { snagDraw } = await import("../../src/sim/heavyDebris");
    const { DEBRIS } = await import("../../src/config/debris");
    const lambda = DEBRIS.snagDistance.open;
    // A body whose first snag comes after 2–6 m (it slides ~19 m before friction stops it).
    let id = 1;
    while (!(-lambda * Math.log(snagDraw(id, 0)) > 2 && -lambda * Math.log(snagDraw(id, 0)) < 6)) id++;
    const D = -lambda * Math.log(snagDraw(id, 0));
    const h = new HeavyDebris([], () => [], DT);
    const p = panel(0, 0.076, 0, { x: 15, y: 0, z: 0 });
    p.id = id;
    h.take(p, NOBODY, 0);
    let t = 0;
    let stopped: number | null = null;
    for (let i = 0; i < 120 && stopped === null; i++) {
      h.step(air(0), "open", (t += DT));
      if (Math.abs(p.vel.x) < 0.3) stopped = p.pos.x;
    }
    expect(stopped).not.toBeNull();
    expect(Math.abs(stopped! - D)).toBeLessThan(0.4);
    let body: import("@dimforge/rapier3d-simd-compat").RigidBody | null = null;
    h.world.forEachRigidBody((b) => {
      if (b.isDynamic()) body = b;
    });
    const b = body!;
    // Pushed into the obstacle: it doesn't go.
    for (let i = 0; i < 30; i++) {
      b.applyImpulse({ x: 290 * 0.5, y: 0, z: 0 }, true);
      h.moved();
      h.step(air(0), "open", (t += DT));
    }
    expect(p.pos.x).toBeLessThan(stopped! + 0.05);
    // Away from it: free.
    b.applyImpulse({ x: -290 * 5, y: 0, z: 0 }, true);
    h.moved();
    t = run(h, air(0), 0.3, t);
    expect(p.pos.x).toBeLessThan(stopped! - 0.5);
    // Lifted clear, then pushed the first way: it goes (over the obstacle).
    const from = p.pos.x;
    b.setTranslation({ x: p.pos.x, y: 0.9, z: p.pos.z }, true);
    b.applyImpulse({ x: 290 * 8, y: 0, z: 0 }, true);
    h.moved();
    run(h, air(0), 0.3, t);
    expect(p.pos.x).toBeGreaterThan(from + 1);
    h.dispose();
  });
});

describe("Spec 04 v2.4 — interior walls fall as walls", () => {
  test("DEB-31: a failed partition or core room is released as wall panels where it stood, tipping in the wind's direction", async () => {
    const { interiorWalls, toWorld } = await import("../../src/core/damage/layout");
    const { PARTITION_AREAL } = await import("../../src/config/structure");
    const house = exactHouse();
    const H = house.wallHeight;
    for (const [part, index] of [["partition", 0], ["partition", 1], ["coreRoom", 0]] as const) {
      const field = new DebrisField(1);
      const taken: Piece[] = [];
      field.heavy = { take: (p) => taken.push(p) };
      const wind = { x: 30, y: 0, z: 20 };
      field.spawnFrom(house, { part, index, time: 0, load: 3000, capacity: 1000, mph: 90, sign: 1, wind });
      const walls = interiorWalls(house, part, index);
      expect(walls.length).toBe(part === "coreRoom" ? 4 : 1);
      const panels = taken.filter((p) => p.def.label === "Interior wall");
      expect(panels.length).toBe(walls.reduce((a, w) => a + Math.ceil(w.len / 4 - 1e-9), 0));
      const wallMass = walls.reduce((a, w) => a + PARTITION_AREAL * w.len * H, 0);
      const all = [...field.pieces, ...field.settled];
      const total = all.reduce((a, p) => a + p.def.mass * p.represents, 0);
      expect(total).toBeCloseTo(wallMass, 0);
      for (const p of panels) {
        expect(p.def.dims[0]).toBeLessThanOrEqual(4 + 1e-9);
        // Upright where it stood: on one of the walls' lines, its center at half height.
        expect(p.pos.y).toBeCloseTo(IMPACT.slabTop + H / 2, 5);
        const onLine = walls.some((w) => {
          const c = toWorld(house, w.x, 0, w.z);
          const along = w.alongX ? { x: Math.cos(house.yaw), z: -Math.sin(house.yaw) } : { x: Math.sin(house.yaw), z: Math.cos(house.yaw) };
          const off = (p.pos.x - c.x) * -along.z + (p.pos.z - c.z) * along.x;
          const s = (p.pos.x - c.x) * along.x + (p.pos.z - c.z) * along.z;
          return Math.abs(off) < 0.05 && Math.abs(s) <= w.len / 2 + 1e-6;
        });
        expect(onLine).toBe(true);
        // Its top tips downwind.
        const vTop = { x: -p.angVel!.z * (H / 2) + p.vel.x, z: p.angVel!.x * (H / 2) + p.vel.z };
        expect(vTop.x * wind.x + vTop.z * wind.z).toBeGreaterThan(0);
      }
    }
  });
});

describe("Spec 04 v3.9 — a house that shifts slides, and moves what it meets", () => {
  test("DEB-35: a house sliding off its foundation carries a body on its roof, pushes one its wall reaches, leaves one clear, and none crosses it", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    const h = new HeavyDebris([house], () => [house], DT);
    // On the roof: dropped onto the ridge, lying along it (box X along world X).
    const onRoof = panel(0, 7, 0);
    // Standing on its 2.4 m edge 0.5 m off the +X end wall, face to it (a flat one on the ground
    // stays below the moved walls, which stand at the slab's height); and one lying 10 m off.
    const beside = panel(hx + 0.5, 1.25, 0);
    beside.q = UPRIGHT_X;
    const clear = panel(hx + 12, 0.1, 0);
    for (const p of [onRoof, beside, clear]) h.take(p, NOBODY, 0);
    let t = run(h, air(0), 3);
    for (const p of [onRoof, beside, clear]) expect(p.resting).toBe(true);
    expect(onRoof.pos.y).toBeGreaterThan(3); // on the roof
    const before = [onRoof, beside, clear].map((p) => ({ ...p.pos }));
    // The anchorage fails: the house slides 2 m in +x (Spec 03, DOD 5).
    house.slide = newSlide({ x: 1, y: 0, z: 0 });
    house.rev++;
    const mon = new PassThroughMonitor([house]);
    for (let i = 0; i < Math.round(2 / DT); i++) {
      h.step(air(0), "open", (t += DT));
      mon.observe(t, [onRoof, beside, clear].map((p, k) => ({ key: `p${k}`, source: "debris" as const, label: p.def.label, pos: p.pos })));
    }
    expect(mon.violations).toEqual([]);
    expect(house.shift).toEqual({ x: SLIDE.distance, z: 0 });
    expect(Math.abs(onRoof.pos.x - before[0]!.x - SLIDE.distance)).toBeLessThan(0.3);
    expect(onRoof.pos.y).toBeGreaterThan(3); // still on the roof
    expect(beside.pos.x - before[1]!.x).toBeGreaterThan(1.4); // pushed ahead
    expect(beside.pos.x).toBeGreaterThan(hx + 2); // outside the moved wall
    expect(Math.hypot(clear.pos.x - before[2]!.x, clear.pos.z - before[2]!.z)).toBeLessThan(0.01);
    h.dispose();
  });

  test("DEB-35: an uprooted tree in a sliding house's way is torn off its hinge and pushed along, not flung", () => {
    // Lying along the +X end wall, which comes at it from the side; and leaning on that wall, its top
    // jammed against it.
    for (const up of [0, 0.35]) {
      const house = exactHouse();
      const hx = house.width / 2;
      const h = new HeavyDebris([house], () => [house], DT);
      const foot = up ? { x: hx + 8.55, y: 0.2, z: 0 } : { x: hx + 0.6, y: 0.2, z: 5 };
      const p = panel(foot.x, foot.y, foot.z);
      // Its stem (box X) along −Z, or toward the house and up.
      const a = Math.PI - up;
      p.q = up ? [0, 0, Math.sin(a / 2), Math.cos(a / 2)] : [0, Math.SQRT1_2, 0, Math.SQRT1_2];
      p.def = sheet("Fallen tree", 9, 0.3, 0.3, 700);
      const hinge = up ? { at: { x: foot.x - 0.6, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 1 } } : { at: { x: foot.x, y: 0, z: foot.z - 0.6 }, axis: { x: -1, y: 0, z: 0 } };
      p.tree = { tree: 0, stemLen: 9, stemDia: 0.3, stemMass: 500, crownFrom: 5, crownLen: 4, crownWidth: 0.8, crownMass: 200, crownCda: 0, pine: false, hinge };
      h.take(p, NOBODY, 0);
      let t = run(h, air(0), 0.5);
      expect(h.torn).toEqual([]);
      const from = { ...p.pos };
      expect(Math.hypot(from.x - foot.x, from.z - foot.z)).toBeLessThan(0.5); // on its hinge
      house.slide = newSlide({ x: 1, y: 0, z: 0 });
      house.rev++;
      const mon = new PassThroughMonitor([house]);
      let fastest = 0;
      for (let i = 0; i < Math.round(2.5 / DT); i++) {
        h.step(air(0), "open", (t += DT));
        fastest = Math.max(fastest, Math.hypot(p.vel.x, p.vel.y, p.vel.z));
        mon.observe(t, stemProbes(p.pos, p.q, 9).map((pos, k) => ({ key: `p${k}`, source: "debris" as const, label: "tree", pos })));
      }
      expect(h.torn).toEqual([p]);
      expect(p.tree.hinge).toBeUndefined();
      expect(fastest).toBeLessThan(12);
      expect(p.pos.x - from.x).toBeGreaterThan(up ? 0.1 : 1);
      expect(mon.violations).toEqual([]);
      h.dispose();
    }
  });
});

describe("Spec 04 v3.8 — nothing hangs where a house part was", () => {
  test("DEB-49: a heavy body asleep on a roof falls when the bay under it fails, and sleeps on when another part does", () => {
    const house = exactHouse();
    const h = new HeavyDebris([house], () => [house], DT);
    const bay = midBay(house);
    const w = (house.width + 2 * LAYOUT.overhang) / house.nx;
    const p = panel((bay + 0.5) * w - (house.width + 2 * LAYOUT.overhang) / 2, 6, 1.5);
    p.def = sheet("Roof section", w * 0.6, 1.2, 0.15, 60);
    h.take(p, NOBODY, 0);
    let t = run(h, air(0), 4);
    expect(p.resting).toBe(true);
    const y0 = p.pos.y;
    expect(y0).toBeGreaterThan(IMPACT.slabTop + house.wallHeight);
    // An end wall: nothing the body touches.
    house.panels.find((q) => q.face === 2)!.failed = GONE;
    house.rev++;
    for (let i = 0; i < 60; i++) h.step(air(0), "open", (t += DT));
    expect(p.pos.y).toBeCloseTo(y0, 3);
    expect(p.resting).toBe(true);
    house.bays[bay]!.failed = GONE;
    house.rev++;
    for (let i = 0; i < 300; i++) h.step(air(0), "open", (t += DT));
    expect(p.pos.y).toBeLessThan(y0 - 1.5);
    h.dispose();
  });

  test("DEB-49: a heavy body asleep where the wind pins it to a wall falls when that wall goes", () => {
    const house = exactHouse();
    const h = new HeavyDebris([house], () => [house], DT);
    // On its edge on the slab's lip, against the upwind end wall: friction alone wouldn't hold it there.
    const wall = house.panels.findIndex((q) => q.face === 2);
    const p = panel(-house.width / 2 - 0.2, 1, house.panels[wall]!.u * faceTangent(2).z);
    p.def = sheet("Wall panel", 1.5, 1.5, 0.15, 60);
    p.q = UPRIGHT_X;
    h.take(p, NOBODY, 0);
    let t = run(h, air(40), 4);
    expect(p.resting).toBe(true);
    const y0 = p.pos.y;
    expect(y0).toBeGreaterThan(0.6); // standing
    house.panels[wall]!.failed = GONE;
    house.rev++;
    for (let i = 0; i < 180; i++) h.step(air(40), "open", (t += DT));
    expect(Math.hypot(p.pos.x + house.width / 2 + 0.2, p.pos.y - y0)).toBeGreaterThan(0.4);
    h.dispose();
  });

  test("DEB-49: a retired body on a roof or against a wall goes back to the heavy world when that part fails, also on a shifted house; one clear of the house stays", () => {
    for (const shifted of [false, true]) {
      const house = { ...exactHouse(), shift: shifted ? { x: 1.5, z: 0 } : null };
      const dx = house.shift?.x ?? 0;
      const targets = { near: () => [house] };
      const field = new DebrisField(1);
      const taken: Piece[] = [];
      field.heavy = { take: (p) => void taken.push(p) };
      const bay = midBay(house);
      const w = (house.width + 2 * LAYOUT.overhang) / house.nx;
      const x = (bay + 0.5) * w - (house.width + 2 * LAYOUT.overhang) / 2;
      const z = house.depth / 4;
      const roofY = IMPACT.slabTop + house.wallHeight + house.roofRise * (1 - z / (house.depth / 2));
      const roofed = panel(x + dx, roofY + 0.15, z);
      roofed.def = sheet("Roof section", 1, 1, 0.15, 60);
      const wall = house.panels.findIndex((q) => q.face === 0 && !q.isGarage);
      const lean = panel(house.width / 2 + 0.2 + dx, 1.4, house.panels[wall]!.u * faceTangent(0).z);
      lean.q = UPRIGHT_X;
      lean.def = sheet("Wall panel", 1, 1, 0.15, 60);
      const clear = panel(house.width / 2 + 8, 0.1, 0);
      for (const p of [roofed, lean, clear]) {
        Object.assign(p, { rigid: false, resting: true, settleNow: true });
        field.pieces.push(p);
      }
      field.step(DT * 2, air(0, 0, true), "open", false, 1, Infinity, targets);
      expect(field.settled.filter((p) => !p.hidden).length).toBe(3);
      const seen = () => [...field.pieces, ...field.settled].filter((p) => !p.hidden);
      const mine = () => taken.filter((p) => p.def === roofed.def || p.def === lean.def);
      // A part they don't touch changes nothing.
      const other = house.panels.findIndex((q) => q.face === 2);
      house.panels[other]!.failed = GONE;
      field.spawnFrom(house, { ...NONE, part: "wallPanel", index: other });
      expect(mine()).toEqual([]);
      house.bays[bay]!.failed = GONE;
      field.spawnFrom(house, { ...NONE, part: "roofBay", index: bay });
      expect(mine().map((p) => p.def)).toEqual([roofed.def]);
      expect(mine()[0]!.pos.x).toBeCloseTo(x + dx, 9);
      expect(mine()[0]!.rigid).toBe(true);
      house.panels[wall]!.failed = GONE;
      field.spawnFrom(house, { ...NONE, part: "wallPanel", index: wall });
      expect(mine().map((p) => p.def)).toEqual([roofed.def, lean.def]);
      for (const d of [roofed.def, lean.def]) expect(seen().filter((p) => p.def === d).length).toBe(1);
      expect(clear.hidden).toBeFalsy();
    }
  });

  test("DEB-49: after a violent pass over houses no heavy piece at rest is left in the air", async () => {
    await initRapier();
    // (Before v3.8 a roof section hung 3 m up here; at 220 m and 45 s, 3–5 in each of seeds 1–3.)
    const sim = createSim({ town: "houses", trees: false, area: { x: 0, z: 0, radius: 130 }, start: { x: -240, z: 0 } }, 1, { vPeak: 80, rMax: 150, heading: 0, translationSpeed: 15, tUp: 0.5, tMature: 900 });
    while (sim.time < 32) sim.advance(0.2);
    const heavy = [...sim.debris.settled, ...sim.debris.pieces.filter((p) => p.resting)].filter((p) => !p.hidden && p.represents === 1 && p.def.mass >= 20);
    expect(heavy.length).toBeGreaterThan(800);
    const low = (p: Piece) => p.pos.y - supportHeight(p);
    const span = (p: Piece) => Math.max(...p.def.dims);
    const atHouse = (p: Piece) =>
      sim.world.near(p.pos.x, p.pos.z).some((b) => {
        const l = toLocal(b, p.pos);
        const r = span(p) / 2 + 0.3;
        return !b.sweep.failed && Math.abs(l.x) < b.width / 2 + r && Math.abs(l.z) < b.depth / 2 + r && (b.bays.some((x) => !x.failed) || b.panels.some((x) => !x.failed));
      });
    const onPiece = (p: Piece) => heavy.some((q) => q !== p && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < (span(q) + span(p)) / 2 && q.pos.y + supportHeight(q) > low(p) - 0.4 && low(q) < low(p));
    const hanging = heavy.filter((p) => low(p) > 0.8 && !atHouse(p) && !onPiece(p));
    expect(hanging.map((p) => `${p.kind} ${low(p).toFixed(1)} m`)).toEqual([]);
    sim.dispose();
  }, 120000);

  test("DEB-49: a house's part keys: what a box touches, what a failure takes, and what the heavy world's colliders are, agree", () => {
    const house = exactHouse();
    const small = { x: 0.2, y: 0.2, z: 0.2 };
    house.panels.forEach((q, i) => {
      const n = [[1, 0], [0, 1], [-1, 0], [0, -1]][q.face]!;
      const t = faceTangent(q.face);
      const half = q.face % 2 ? house.depth / 2 : house.width / 2;
      const at = pointToWorld(house, { x: n[0]! * (half + 0.3) + t.x * q.u, y: 1.5, z: n[1]! * (half + 0.3) + t.z * q.u });
      expect(housePartsTouched(house, at, small)).toContain(`w:${i}`);
      expect(failedHouseKeys(house, "wallPanel", i)).toContain(`w:${i}`);
    });
    house.sections.forEach((s, i) => {
      expect(failedHouseKeys(house, "roofDeck", i)).toEqual([`r:${i}`]);
      expect(failedHouseKeys(house, "roofBay", s.col)).toContain(`r:${i}`);
    });
    expect(housePartsTouched(house, pointToWorld(house, { x: house.width / 2 + 5, y: 1, z: 0 }), small)).toEqual([]);
    // Low inside, clear of the walls: on the slab, not on a part.
    expect(housePartsTouched(house, pointToWorld(house, { x: 0, y: 0.4, z: 0 }), small)).toEqual([]);
    const h = new HeavyDebris([house], () => [house], DT);
    const keys = new Set<string>();
    const parts = new Map<number, string>();
    buildTownColliders(h.world, house, undefined, parts);
    for (const k of parts.values()) keys.add(k);
    for (const k of keys) expect(housePartStands(house, k), k).toBe(true);
    for (let i = 0; i < house.sections.length; i++) expect(keys.has(`r:${i}`)).toBe(true);
    house.bays[0]!.failed = GONE;
    for (const k of failedHouseKeys(house, "roofBay", 0)) expect(housePartStands(house, k), k).toBe(false);
    h.dispose();
  });
});

describe("Spec 04 v3.12 — nothing hangs where another heavy piece was", () => {
  type Q = [number, number, number, number];
  const turn = (deg: number, axis: "x" | "y" | "z"): Q => {
    const a = (deg * Math.PI) / 360;
    return [axis === "x" ? Math.sin(a) : 0, axis === "y" ? Math.sin(a) : 0, axis === "z" ? Math.sin(a) : 0, Math.cos(a)];
  };
  const TREE: TreeBody = { tree: 0, stemLen: 14, stemDia: 0.4, stemMass: 600, crownFrom: 4, crownLen: 10, crownWidth: 8, crownMass: 200, crownCda: 10, pine: false };
  /** A tree standing on its hinge, or turned `lean` degrees down toward +x from upright. */
  const tree = (lean: number, over: Partial<TreeBody> = {}): Piece => ({ ...panel(0, 0, 0), kind: "fallenTree", tree: { ...TREE, ...over }, q: turn(90 - lean, "z") });

  /** A field holding `moving` in the heavy world, and `laid` just handed back from it. */
  function yard(moving: Piece, laid: Piece[]) {
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => void taken.push(p) };
    let t = 0;
    const step = () => field.step(DT, air(0), "open", false, (t += DT), Infinity, { near: () => [] });
    const lay = (p: Piece) => Object.assign(p, { rigid: false, resting: true, settleNow: true });
    field.pieces.push(moving, ...laid.map(lay));
    step();
    return { field, taken, step, lay, shown: () => [...field.pieces, ...field.settled].filter((p) => !p.hidden).length };
  }
  const places = (list: Piece[]) => list.map((p) => p.pos);

  test("DEB-53: what lies on or against a loose heavy piece goes back to the heavy world when that one leaves; what stands without it stays", () => {
    const under = panel(0, 0.075, 0);
    const on = panel(0.5, 0.225, -0.4);
    // Its lower edge on the ground beyond the first one's, propped at 60° on that one's top edge.
    const against = { ...panel(0, 1.08, 0.75), q: turn(60, "x") };
    const beside = panel(4.05, 0.075, 0);
    const clear = { ...panel(12, 1.08, 0), q: turn(60, "x") };
    const { taken, step, shown } = yard(under, [on, against, beside, clear]);
    expect(taken).toEqual([]);
    under.pos.x += 0.1;
    step();
    expect(taken).toEqual([]);
    under.pos.x += 2;
    step();
    expect(places(taken)).toEqual(places([on, against]));
    expect(taken.every((p) => p.rigid && !p.resting)).toBe(true);
    // Once: each is there one time only.
    under.pos.x += 5;
    step();
    expect([taken.length, shown()]).toEqual([2, 5]);
  });

  test("DEB-53: the one underneath may turn where it stands, be carried off, or come to rest first and leave later", () => {
    // Caught in the crown of a tree that then falls about its hinge: the foot never moves.
    const oak = tree(0);
    const caught = panel(3, 9, 0);
    const a = yard(oak, [caught]);
    expect(touchesTree(caught, oak, 0.15)).toBe(true);
    a.step();
    expect(a.taken).toEqual([]);
    oak.q = turn(5, "z");
    a.step();
    expect(places(a.taken)).toEqual([caught.pos]);

    // Swept with its slab.
    const under = panel(0, 0.075, 0);
    const b = yard(under, [panel(0.5, 0.225, 0.3)]);
    under.hidden = true;
    b.step();
    expect(b.taken.length).toBe(1);

    // At rest for good under it, then handed back (its wall or car went) and moved.
    const first = panel(0, 0.075, 0);
    const c = yard(first, [panel(0.5, 0.225, 0.3)]);
    c.lay(first);
    c.step();
    expect(c.taken).toEqual([]);
    const again = c.field.retake(first, NOBODY, 1);
    c.step();
    expect(c.taken).toEqual([again]);
    again.pos.z += 1;
    c.step();
    expect(c.taken.length).toBe(2);
    expect(c.taken[1]!.pos).toEqual({ x: 0.5, y: 0.225, z: 0.3 });
    expect(c.shown()).toBe(2);
  });

  test("DEB-51: in a full world a flat piece still falling slowly isn't laid to rest in the air", () => {
    const most = HEAVY.maxBodies;
    (HEAVY as { maxBodies: number }).maxBodies = 0;
    try {
      const h = new HeavyDebris([], () => [], DT);
      // Let go 0.7 m up; and one lying on another that lies on the ground, which may go at once.
      const falling = panel(0, 0.7, 0);
      const [low, high] = [panel(20, 0.076, 0), panel(20.3, 0.228, 0.2)];
      for (const p of [falling, low, high]) h.take(p, NOBODY, 0);
      run(h, air(0), DT * 2);
      expect(falling.rigid).toBe(true);
      run(h, air(0), 3, DT * 2);
      expect(h.count).toBe(0);
      expect(falling.pos.y).toBeLessThan(0.1);
      expect(low.pos.y).toBeLessThan(0.1);
      h.dispose();
    } finally {
      (HEAVY as { maxBodies: number }).maxBodies = most;
    }
  });

  test("DEB-51: in a full world a plate standing on one edge on a slab is let fall too; one lying from the ground up onto the slab's edge keeps its tilt", () => {
    const most = HEAVY.maxBodies;
    (HEAVY as { maxBodies: number }).maxBodies = 0;
    try {
      // Only its slab left: 0.3 m high, out to 7.3 and 5.8 m.
      const house = exactHouse();
      for (const part of [...house.panels, ...house.bays, house.garage!]) part.failed = GONE;
      const [ex, ez] = [slabHalf(house).x, slabHalf(house).z];
      const h = new HeavyDebris([house], () => [house], DT);
      const level = (p: Piece) => Math.abs(1 - 2 * (p.q[0] ** 2 + p.q[2] ** 2));
      // 20° up from an edge 0.4 m inside the slab's, its middle out over the lawn.
      const a = (20 * Math.PI) / 180;
      const tipping = { ...panel(ex - 0.4 + 2 * Math.cos(a), IMPACT.slabTop + 2 * Math.sin(a) + 0.075 * Math.cos(a), 0), q: turn(20, "z") };
      // 9° up from the ground, its underside on the slab's edge.
      const c = (9 * Math.PI) / 180;
      const y = 1.2 * Math.sin(c) + 0.075 * Math.cos(c);
      const propped = { ...panel(0, y, ez + (IMPACT.slabTop - y + 0.075 / Math.cos(c)) / Math.tan(c)), q: turn(9, "x") };
      for (const p of [tipping, propped]) h.take(p, NOBODY, 0);
      run(h, air(0), DT * 2);
      expect(tipping.rigid).toBe(true);
      run(h, air(0), 4, DT * 2);
      expect(h.count).toBe(0);
      expect(level(tipping)).toBeGreaterThan(HEAVY.flatUp);
      expect(level(propped)).toBeLessThan(HEAVY.flatUp);
      h.dispose();
    } finally {
      (HEAVY as { maxBodies: number }).maxBodies = most;
    }
  });

  test("DEB-51: in a full world a box tipping over on its edge, or lying on the slab's edge with its middle past it, comes down first; one leaning on that edge keeps its tilt, and one that only juts out stays", () => {
    const most = HEAVY.maxBodies;
    (HEAVY as { maxBodies: number }).maxBodies = 0;
    try {
      const house = exactHouse();
      for (const part of [...house.panels, ...house.bays, house.garage!]) part.failed = GONE;
      const { x: ex, z: ez } = slabHalf(house);
      const h = new HeavyDebris([house], () => [house], DT);
      const low = (p: Piece) => p.pos.y - supportHeight(p);
      // How level its most level face is.
      const face = ({ q: [x, y, z, w] }: Piece) => Math.max(...[2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)].map(Math.abs));
      const unit = (x: number, z: number, floor: number, q: Q): Piece => {
        const p: Piece = { ...panel(x, 0, z), kind: "condenser", def: DEBRIS_KINDS.condenser, q };
        p.pos.y = floor + supportHeight(p);
        return p;
      };
      // As the one by house #3158 lay after the storm (BL-096): a face on the slab, its middle past the slab's edge.
      const past = unit(0, ez + 0.05, IMPACT.slabTop, [-0.603, -0.663, -0.305, -0.321]);
      const juts = unit(4, ez - 0.05, IMPACT.slabTop, [0, 0, 0, 1]);
      // As that one broke loose: foot on the lawn, its side in the slab, which it is lifted out of in its first step.
      const lifted = unit(2, ez - 0.2, 0, [0.177, 0.095, 0.64, 0.741]);
      const onSlab = unit(ex + 0.05, 0, IMPACT.slabTop, turn(30, "z"));
      const onLawn = unit(-20, 0, 0, turn(30, "z"));
      // Foot on the lawn, its side against the slab's top edge.
      const a = (20 * Math.PI) / 180;
      const lean = unit(0, 0, 0, turn(-20, "x"));
      lean.pos.x = -4;
      lean.pos.z = ez + (0.37 + (IMPACT.slabTop - lean.pos.y) * Math.sin(a)) / Math.cos(a);
      const all = [past, juts, lifted, onSlab, onLawn, lean];
      for (const p of all) h.take(p, NOBODY, 0);
      run(h, air(0), DT * 2);
      expect([past, lifted, onSlab, onLawn].map((p) => p.rigid)).toEqual([true, true, true, true]);
      run(h, air(0), 5, DT * 2);
      expect(h.count).toBe(0);
      for (const p of [past, lifted, onSlab, onLawn]) {
        const floor = overSlab(house, p.pos) ? IMPACT.slabTop : 0;
        expect(Math.abs(low(p) - floor), `${p.pos.x}, ${p.pos.z}`).toBeLessThan(0.05);
      }
      expect(face(onLawn)).toBeGreaterThan(HEAVY.flatUp);
      expect(face(lifted)).toBeGreaterThan(HEAVY.flatUp);
      expect(face(lean)).toBeLessThan(HEAVY.flatUp);
      expect(low(juts)).toBeCloseTo(IMPACT.slabTop, 2);
      h.dispose();
    } finally {
      (HEAVY as { maxBodies: number }).maxBodies = most;
    }
  });

  test.each(["a roof", "another piece"])("DEB-49, DEB-53: a piece handed back at rest and moved on at once to make room in a full pool is noted too: on %s", (on) => {
    const house = exactHouse();
    const field = new DebrisField(1, 2);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => void taken.push(p) };
    const step = (t: number) => field.step(DT, air(0), "open", false, t, Infinity, { near: () => [house] });
    const under = panel(30, 0.075, 0);
    field.pieces.push(under);
    step(0);
    const bay = midBay(house);
    const w = (house.width + 2 * LAYOUT.overhang) / house.nx;
    const z = house.depth / 4;
    const laid = on === "a roof" ? panel((bay + 0.5) * w - (house.width + 2 * LAYOUT.overhang) / 2, IMPACT.slabTop + house.wallHeight + house.roofRise * (1 - z / (house.depth / 2)) + 0.15, z) : panel(30.5, 0.225, -0.4);
    Object.assign(laid, { def: sheet("Roof section", 1, 1, 0.15, 60), rigid: false, resting: true, restedAt: 0, settleNow: true });
    field.pieces.push(laid);
    field.launch("shingle", { x: 60, y: 20, z: 0 }, { x: 0, y: 0, z: 0 }, [0, 0, 0, 1], 0);
    expect(field.settled).toEqual([laid]);
    if (on === "a roof") {
      house.bays[bay]!.failed = GONE;
      field.spawnFrom(house, { ...NONE, part: "roofBay", index: bay });
    } else {
      under.pos.x += 1;
      step(DT);
    }
    expect(taken.filter((p) => p.def === laid.def).map((p) => p.pos)).toEqual([laid.pos]);
  });

  test("DEB-49: what leans on a house's eaves goes back to the heavy world when the house slides away from it, in the lag too", () => {
    const house = exactHouse();
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (p) => void taken.push(p) };
    // Upright on the lawn, against the roof's overhang at the gable end, clear of the wall.
    const x = house.width / 2 + LAYOUT.overhang + 0.145;
    const lean = { ...panel(x, 2.5, 0), def: sheet("Roof section", 5, 5, 0.25, 500), q: UPRIGHT_X };
    const clear = panel(x + 4, 0.075, 0);
    for (const p of [lean, clear]) field.pieces.push(Object.assign(p, { rigid: false, resting: true, settleNow: true }));
    field.step(DT, air(0), "open", false, 0, Infinity, { near: () => [house] });
    house.slide = newSlide({ x: -1, y: 0, z: 0 });
    field.startSlide(house, 1);
    expect(places(taken)).toEqual([lean.pos]);
    expect([field.slidingAt(lean), field.slidingAt(clear)]).toEqual([house, null]);
  });

  test.each(["the tornado has passed it", "the world is full"])("DEB-53: a sleeping pile retires whole, not from under what lies on it: %s", (why) => {
    const most = HEAVY.maxBodies;
    const h = new HeavyDebris([], () => [], DT);
    // The storm 45 m off with a 20 m core, moving away: what has slept 2 s behind it retires.
    const s: TornadoState = { ...air(0), center: { x: 45, z: 0 }, velocity: { x: why === "the world is full" ? 0 : 1, z: 0 }, rMax: 20 };
    const low = panel(0, 0.076, 0);
    const high = panel(0.3, 0.228, 0.2);
    const apart = panel(12, 0.076, 0);
    try {
      for (const p of [low, high, apart]) h.take(p, NOBODY, 0);
      let t = run(h, s, 1.5);
      // The upper one, as if it had fallen asleep 1 s after the other, and the one apart from them last.
      const bodies = (h as unknown as { bodies: { p: Piece; asleepSince: number | null }[] }).bodies;
      expect(bodies.map((b) => b.asleepSince !== null)).toEqual([true, true, true]);
      bodies.find((b) => b.p === high)!.asleepSince! += 1;
      bodies.find((b) => b.p === apart)!.asleepSince! += 2;
      if (why === "the world is full") (HEAVY as { maxBodies: number }).maxBodies = 2;
      const went: string[] = [];
      while (t < 8) {
        const was = [low.rigid, high.rigid];
        t = run(h, s, DT, t);
        if (was[0] !== low.rigid || was[1] !== high.rigid) went.push(`${low.rigid} ${high.rigid}`);
      }
      expect(went).toEqual(["false false"]);
      expect(high.pos.y).toBeGreaterThan(0.2);
      expect(h.count).toBeLessThanOrEqual(2);
    } finally {
      (HEAVY as { maxBodies: number }).maxBodies = most;
      h.dispose();
    }
  });

  test("DEB-53: contact with a tree is with its stem and its crown as drawn", () => {
    // Upright: the stem's side at 0.2 m, the crown a diamond from 4 to 14 m, 4 m out at 9 m.
    const oak = tree(0);
    const at = (x: number, y: number, z = 0) => touchesTree(panel(x, y, z), oak, 0.05);
    // (A panel is 2 m to each side of its middle along x.)
    expect([at(2.1, 2), at(2.4, 2), at(5.9, 9), at(6.2, 9), at(3, 5), at(2.7, 5), at(0, 14.1), at(0, 14.3)]).toEqual([true, false, true, false, false, true, true, false]);
    // A pine's is a cone, widest at its base.
    const pine = tree(0, { pine: true });
    expect([touchesTree(panel(5.8, 4, 0), pine, 0.05), touchesTree(panel(5.8, 9, 0), pine, 0.05), touchesTree(panel(3.5, 9, 0), pine, 0.05)]).toEqual([true, false, true]);
    // Felled, bare: only the stem is left, 14 m along +x.
    const bare = tree(90, { crownMass: 0 });
    expect([touchesTree(panel(8, 0.3, 0), bare, 0.05), touchesTree(panel(8, 0.6, 0), bare, 0.05), touchesTree(panel(17, 0.1, 0), bare, 0.05)]).toEqual([true, false, false]);
    // Two trees: one's stem across the other's.
    const across: Piece = { ...tree(90), pos: { x: 6, y: 0.4, z: -5 }, q: turn(-90, "y") };
    expect(touchesPiece(across, tree(90, { crownMass: 0 }), 0.15)).toBe(true);
    expect(touchesPiece({ ...across, pos: { x: 6, y: 8, z: -5 } }, tree(90, { crownMass: 0 }), 0.15)).toBe(false);
  });
});

describe("Spec 04 v3.16 — the heavy world leaves out what can't matter", () => {
  beforeAll(initRapier);

  /** What the heavy world keeps out of itself, for the tests below. */
  type Inside = { bodies: { p: Piece; collider: Collider; ccd: boolean }[]; partsNear: { off(i: number): Collider[] } };
  type Collider = { contactCollider(o: Collider, ahead: number): unknown; isEnabled(): boolean };
  /** Whether any body touches a part that is switched off, in the first building. */
  /** The parts switched off, of the first house or the first typed building. */
  const offParts = (h: HeavyDebris): Collider[] => [0, FIRST_BLOCK].flatMap((n) => (h as unknown as Inside).partsNear.off(n));
  const touchesOff = (h: HeavyDebris): boolean => {
    const off = offParts(h);
    return (h as unknown as Inside).bodies.some((b) => off.some((c) => c.contactCollider(b.collider, 0) !== null));
  };
  const typed = (type: "bigBox" | "midRise"): BlockBuilding => createBlockBuilding({ ...randomBlockSpec(type, 100_001, createRng(1), 0, 0, 0.3) });
  const spun = (p: Piece, rng: () => number): Piece => {
    const q = [rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5];
    const l = Math.hypot(...q);
    return { ...p, q: q.map((x) => x / l) as Piece["q"], angVel: { x: 20 * rng() - 10, y: 20 * rng() - 10, z: 20 * rng() - 10 } } as Piece;
  };

  test.each(["house", "bigBox", "midRise"] as const)("DEB-54, DEB-55: a heavy piece thrown at any speed meets every part of a building in its way, those switched off too, and none gets through: %s", (what) => {
    const rng = createRng(11);
    let [most, least, seen] = [0, 1, 0];
    for (let n = 0; n < 40; n++) {
      const house = what === "house" ? exactHouse() : null;
      const block = what === "house" ? null : typed(what);
      const b = house ?? block!;
      const R = Math.hypot(b.width, b.depth) / 2 + 4 + 12 * rng();
      const [turn, up] = [2 * Math.PI * rng(), 1.2 * rng()];
      const to = { x: b.x + (rng() - 0.5) * 0.8 * b.width, y: 0.5 + 0.9 * rng() * (block?.top ?? 5), z: b.z + (rng() - 0.5) * 0.8 * b.depth };
      const at = { x: b.x + R * Math.cos(turn) * Math.cos(up), y: Math.max(2.5, to.y + R * Math.sin(up)), z: b.z + R * Math.sin(turn) * Math.cos(up) };
      const v = 5 + 110 * rng();
      const d = Math.hypot(to.x - at.x, to.y - at.y, to.z - at.z);
      const p = spun(panel(at.x, at.y, at.z, { x: ((to.x - at.x) / d) * v, y: ((to.y - at.y) / d) * v, z: ((to.z - at.z) / d) * v }), rng);
      const h = new HeavyDebris(house ? [house] : [], () => (house ? [house] : []), DT, block ? [block] : []);
      h.take(p, NOBODY, 0);
      const mon = new PassThroughMonitor(house ? [house] : [], block ? [block] : []);
      for (let k = 0; k <= 40; k++) {
        mon.observe(k * DT, [{ key: "p", source: "debris", label: "p", pos: p.pos }]);
        h.step(air(0), "open", (k + 1) * DT);
        expect(touchesOff(h), `${n}, ${v.toFixed(0)} m/s, step ${k}`).toBe(false);
        if (offParts(h).length) seen++;
      }
      const built = h as unknown as { built: Map<number, { colliders: Collider[] }>; blockBuilt: Map<number, { set: { colliders: Collider[] } }> };
      const all = built.built.get(0)?.colliders ?? built.blockBuilt.get(FIRST_BLOCK)?.set.colliders ?? [];
      // (Its parts are let go again once the piece is far off.)
      if (all.length) {
        const share = all.filter((c) => c.isEnabled()).length / all.length;
        [most, least] = [Math.max(most, share), Math.min(least, share)];
      }
      expect(mon.violations, `${n}, ${v.toFixed(0)} m/s`).toEqual([]);
      h.dispose();
    }
    // (And they are left out: the most a single piece kept in, and the least.)
    // (In how many steps parts were off: looked for under a number no building has, none ever would be.)
    expect(seen).toBeGreaterThan(50);
    expect(most).toBeLessThan(1);
    expect(least).toBeLessThan(0.3);
  });

  test("DEB-54: a part comes back in time for a piece at rest that is hit toward it, one made beside it, one the wind drops there, and in a house rebuilt round it", () => {
    const house = exactHouse();
    const wall = house.x + house.width / 2;
    const h = new HeavyDebris([house], () => [house], DT);
    const mon = new PassThroughMonitor([house]);
    // Asleep 5 m from the wall.
    const still = panel(wall + 7, 0.08, 0);
    h.take(still, NOBODY, 0);
    let time = 0;
    const run = (seconds: number) => {
      for (let k = 0; k < seconds / DT; k++) {
        mon.observe(time, [...pieces].map((p) => ({ key: `${p.id}`, source: "debris", label: "p", pos: p.pos })));
        h.step(air(0), "open", (time += DT));
        expect(touchesOff(h), `${time.toFixed(2)} s`).toBe(false);
      }
    };
    const pieces = new Set([still]);
    const { bodies, partsNear } = h as unknown as Inside;
    run(1.5);
    expect(still.resting).toBe(true);
    expect(partsNear.off(0).length).toBeGreaterThan(20);
    // Hit from behind by a ton at 100 m/s.
    const ram = panel(wall + 13, 0.1, 0, { x: -100, y: 0, z: 0 });
    ram.def = { ...ram.def, mass: 3000 };
    h.take(ram, NOBODY, time);
    pieces.add(ram);
    run(0.5);
    expect(still.pos.x).toBeLessThan(wall + 6);
    // One made against the far wall, moving into it.
    const beside = panel(house.x - house.width / 2 - 2.2, 1.5, 1, { x: 60, y: 0, z: 0 });
    h.take(beside, NOBODY, time);
    pieces.add(beside);
    run(0.3);
    // The house loses a part: all its colliders are made anew, and those at a body are in at once.
    house.panes[0]!.failed = { time: 0, mph: 0 } as unknown as FailureRecord;
    house.rev++;
    const before = bodies.length;
    run(1);
    expect(bodies.length).toBe(before);
    // From high over the roof, where no house is looked for.
    const above = panel(house.x, 40, 0, { x: 0, y: -90, z: 0 });
    h.take(above, NOBODY, time);
    pieces.add(above);
    run(1);
    expect(above.pos.y).toBeGreaterThan(2);
    expect(mon.violations).toEqual([]);
    h.dispose();
  });

  test("DEB-54: all of a house or a mobile home that slides stays in the heavy world", () => {
    const home = createBlockBuilding({ ...randomBlockSpec("singleWide", 100_001, createRng(1), 0, 0, 0) });
    const h = new HeavyDebris([], () => [], DT, [home]);
    h.take(panel(home.width / 2 + 4, 0.08, 0), NOBODY, 0);
    for (let k = 1; k < 40; k++) h.step(air(0), "open", k * DT);
    const near = (h as unknown as Inside).partsNear;
    expect(near.off(FIRST_BLOCK).length).toBeGreaterThan(0);
    home.shift = { x: 0.1, z: 0 };
    home.rev++;
    h.step(air(0), "open", 40 * DT);
    expect(near.off(FIRST_BLOCK)).toEqual([]);
    h.dispose();
  });
});

describe("the ground of a generated town", () => {
  beforeAll(initRapier);

  /** Treetops lying on a ground, in a field or along the lines x = `along`, pushed to and fro by up to 0.8 of their weight: how many get faster than 20 m/s (each set down again). */
  const thrown = (ground: readonly RAPIER.ColliderDesc[], seconds: number, along?: readonly number[]): number => {
    const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    w.timestep = DT;
    w.integrationParameters.numSolverIterations = HEAVY.solverIterations;
    for (const g of ground) w.createCollider(g.setFriction(HEAVY.friction).setCollisionGroups(0x0001ffff));
    const rng = createRng(5);
    const tops = Array.from({ length: 400 }, (_, k) => {
      const stemLen = 7 + 8 * rng();
      const crownWidth = stemLen * (0.45 + 0.35 * rng());
      const crownFrom = rng() < 0.5 ? 0 : 0.2 * stemLen;
      const t: TreeBody = { tree: k, stemLen, stemDia: 0.25, stemMass: 230, crownFrom, crownLen: stemLen - crownFrom, crownWidth, crownMass: 110, crownCda: 10, pine: rng() < 0.5 };
      const turn = 2 * Math.PI * rng();
      const pos = along ? { x: along[k % along.length]! + 8 * rng() - 4, y: 5, z: 22 * k - 4400 } : { x: 45 * (k % 20) - 450, y: 5, z: 45 * Math.floor(k / 20) - 450 };
      const { body, mass } = buildTreeBody(w, t, { pos, q: [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)], vel: { x: 0, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 } }, { ...HEAVY, threshold: 1e9, hooks: false });
      return { body, weight: mass * 9.81, turn, phase: 6 * rng() };
    });
    let n = 0;
    for (let k = 0; k < seconds / DT; k++) {
      for (const o of tops) {
        const f = o.weight * (0.3 + 0.35 * Math.sin(k / 25 + o.phase) + 0.15 * Math.sin(k / 7 + 2 * o.phase));
        o.body.resetForces(false);
        o.body.addForce({ x: f * Math.cos(o.turn + k / 400), y: 0.2 * f, z: f * Math.sin(o.turn + k / 400) }, true);
      }
      w.step();
      for (const { body } of tops) {
        const v = body.linvel();
        if (Math.hypot(v.x, v.y, v.z) < 20) continue;
        n++;
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
    w.free();
    return n;
  };

  test("DEB-58: no treetop is thrown by the ground it lies on; on a box 80 km wide some are", () => {
    expect(thrown([RAPIER.ColliderDesc.cuboid(40_000, 20, 40_000).setTranslation(0, -20, 0)], 25)).toBeGreaterThan(0);
    expect(thrown(groundDescs(true), 25)).toBe(0);
    // Also where one of its boxes ends on the next.
    expect(thrown(groundDescs(true), 25, [8000, 10_000, -8000, -10_000])).toBe(0);
  });
});
