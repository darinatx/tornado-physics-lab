import { describe, expect, test } from "vitest";
import { AIR_DENSITY, GRAVITY } from "../../src/config/atmosphere";
import { DEBRIS, DEBRIS_KINDS, LIGHT, SPAWN_TABLE, sheet, type LightKind } from "../../src/config/debris";
import type { DebrisKind } from "../../src/config/debris";
import { TURBULENCE } from "../../src/config/debris";
import { DebrisField } from "../../src/core/debris/field";
import { liftForce, restingForces, snag, stepPiece, terminalSpeed, wakeIfForced } from "../../src/core/debris/piece";
import type { Piece } from "../../src/core/debris/piece";
import { createRng } from "../../src/sim/rng";
import { baseState } from "../helpers";
import { exactHouse, median, rec as hrec } from "../houseHelpers";
import { SLIDE } from "../../src/config/buildings";
import type { Part } from "../../src/config/buildings";
import { panelCenter } from "../../src/core/damage/layout";
import { PRESETS } from "../../src/config/presets";
import { createSim } from "../../src/sim/loop";
import { IMPACT } from "../../src/config/impacts";
import { insideLocal, lyingOnSlab, overSlab, toLocal } from "../../src/core/impact/envelope";
import type { Building } from "../../src/core/damage/types";
import type { Vec3 } from "../../src/core/math/vec";
import { airDensity, windAloft, type AloftStorm } from "../../src/core/storm/aloft";
import { STORM_MOTION } from "../../src/core/storm/structure";
import { windAt } from "../../src/core/wind/windField";
import { catchArea, rainAt, rainFallSpeed, rainRate, waterCapacity } from "../../src/core/debris/wet";
import { turbulentStep } from "../../src/core/debris/langevin";
import { WET } from "../../src/config/debris";
import { groundCold, type EchoGrid } from "../../src/core/storm/surface";
import { PRESETS as STORM_PRESETS, stormState } from "../../src/core/storm/structure";
import { echoDbz, precipFields } from "../../src/core/storm/precip";

function piece(kind: DebrisKind, y = 100, o: Partial<Piece> = {}): Piece {
  return {
    id: 1, kind, def: DEBRIS_KINDS[kind], pos: { x: 0, y, z: 0 }, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], spin: 1,
    resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: 0,
    maxWindMet: 0, liftOn: true, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, ...o,
  };
}
const rec = (part: Part, index = 0, wind = { x: 1, y: 0, z: 0 }, load = 1000) => hrec(part, index, wind, load);
const still = { x: 0, y: 0, z: 0 };

describe("Spec 04 — debris", () => {
  test("DEB-13: debris from one house fans out downwind in steady wind", () => {
    const s = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 40, z: 0 } });
    const f = new DebrisField(11, 5000);
    for (let i = 0; i < 15; i++)
      for (const part of ["roofCover", "siding", "window"] as const) for (let k = 0; k < 4; k++) f.spawnFrom(exactHouse(), rec(part, k));
    for (let i = 0; i < 60 * 60; i++) f.step(1 / 60, s, "open", i % 2 === 0, i / 60);
    const landed = [...f.pieces, ...f.settled].filter((p) => p.resting);
    expect(landed.length).toBeGreaterThan(100);
    const mx = landed.reduce((a, p) => a + p.pos.x, 0) / landed.length;
    const mz = landed.reduce((a, p) => a + p.pos.z, 0) / landed.length;
    const sz = Math.sqrt(landed.reduce((a, p) => a + (p.pos.z - mz) ** 2, 0) / landed.length);
    expect(mx).toBeGreaterThan(10);
    expect(sz / mx).toBeGreaterThan(0.08);
    expect(sz / mx).toBeLessThan(0.4);
  });

  test("DEB-11: resting pieces left behind move to the permanent debris field", () => {
    const f = new DebrisField(8);
    f.spawnFrom(exactHouse(), rec("partition"));
    // (Its wall panels, Spec 04 v2.4, may already lie in the debris field as rubble.)
    const n0 = f.settled.length;
    const n = f.pieces.length;
    for (const p of f.pieces) {
      p.resting = true;
      p.pos.y = 0;
    }
    // Tornado far away: everything settles, frees the pool, and stays put.
    const away = baseState({ center: { x: 5000, z: 0 }, rMax: 150 });
    const before = f.pieces.map((p) => ({ ...p.pos }));
    f.step(1 / 60, away, "open", true, 0);
    expect(f.pieces.length).toBe(0);
    expect(f.settled.length).toBe(n0 + n);
    expect(f.stats.settled).toBe(n0 + n);
    expect(f.settled.slice(n0).map((p) => p.pos)).toEqual(before);
    // Near the tornado, resting pieces stay in the active pool.
    const g = new DebrisField(8);
    g.spawnFrom(exactHouse(), rec("roofCover"));
    for (const p of g.pieces) p.resting = true;
    g.step(1 / 60, baseState({ vMax: 1 }), "open", false, 0);
    expect(g.settled.length).toBe(0);
  });


  test("DEB-01: terminal speed in still air", () => {
    for (const kind of Object.keys(DEBRIS_KINDS) as DebrisKind[]) {
      const p = piece(kind, 1e6, { liftOn: false });
      for (let i = 0; i < 60 * 120; i++) stepPiece(p, still, 1 / 60);
      const k = DEBRIS_KINDS[kind];
      const vt = Math.sqrt((2 * k.mass * GRAVITY) / (AIR_DENSITY * k.cda));
      expect(terminalSpeed(kind)).toBeCloseTo(vt, 9);
      expect(Math.abs(-p.vel.y / vt - 1), kind).toBeLessThan(0.01);
    }
  });

  test("DEB-02: quadratic-drag solution in uniform wind (gravity cancelled)", () => {
    const kind: DebrisKind = "chunk";
    const k = DEBRIS_KINDS[kind];
    const U = 50;
    const k0 = (0.5 * AIR_DENSITY * k.cda) / k.mass;
    // Cancel gravity with an equal upward wind-free trick: integrate horizontally only by
    // holding y high and resetting vertical velocity each step (gravity doesn't couple when v.y = 0).
    const p = piece(kind, 1e6, { liftOn: false });
    const dt = 1 / 60;
    for (let i = 1; i <= 600; i++) {
      p.vel.y = 0;
      stepPiece(p, { x: U, y: 0, z: 0 }, dt);
      if (i % 60 === 0) {
        const t = i * dt;
        const exact = U - U / (1 + U * k0 * t);
        expect(Math.abs(p.vel.x / exact - 1), `t=${t}`).toBeLessThan(0.01);
      }
    }
  });

  test("DEB-03: lift carries a sheet farther and is perpendicular to the relative wind", () => {
    const fly = (liftOn: boolean) => {
      const p = piece("osb", 30, { liftOn, spin: 1 });
      let t = 0;
      while (!p.grounded && t < 120) {
        stepPiece(p, { x: 40, y: 0, z: 0 }, 1 / 60);
        t += 1 / 60;
      }
      return p.pos.x;
    };
    expect(fly(true)).toBeGreaterThan(fly(false) * 1.2);
    for (const rel of [{ x: 30, y: 5, z: -10 }, { x: -3, y: -20, z: 8 }, { x: 0, y: 2, z: 40 }]) {
      const L = liftForce(piece("shingle"), rel);
      expect(Math.abs(L.x * rel.x + L.y * rel.y + L.z * rel.z)).toBeLessThan(1e-9 * Math.hypot(L.x, L.y, L.z) * Math.hypot(rel.x, rel.y, rel.z) + 1e-9);
    }
    expect(liftForce(piece("stud"), { x: 30, y: 0, z: 0 })).toEqual({ x: 0, y: 0, z: 0 });
  });

  test("DEB-04: ground contact — never below ground; hold, slide, lift off", () => {
    const p = piece("osb", 20);
    for (let i = 0; i < 600; i++) {
      stepPiece(p, { x: 10, y: -5, z: 3 }, 1 / 60);
      expect(p.pos.y).toBeGreaterThanOrEqual(0);
    }
    // Hold: drag below μ_s·(mg − up).
    const hold = piece("osb", 0, { resting: true });
    const weak = { x: 3, y: 0, z: 0 };
    const f = restingForces(hold, weak);
    expect(f.drag).toBeLessThan(DEBRIS.holdFriction * (f.weight - f.up));
    expect(wakeIfForced(hold, weak)).toBe(false);
    // Slide: strong wind across a 2×4 lying on the ground (end-on, it shows the wind only its
    // end: Spec 04 v1.8).
    const slide = piece("stud", 0, { resting: true });
    const gust = { x: 0, y: 0, z: 40 };
    const g = restingForces(slide, gust);
    expect(g.drag).toBeGreaterThan(DEBRIS.holdFriction * (g.weight - g.up));
    expect(wakeIfForced(slide, gust)).toBe(true);
    expect(slide.pos.y).toBe(0);
    // Lift off: a sheet's suction lift beats its weight.
    const sheet = piece("osb", 0, { resting: true });
    const hurricane = { x: 60, y: 0, z: 0 };
    expect(restingForces(sheet, hurricane).up).toBeGreaterThan(restingForces(sheet, hurricane).weight);
    expect(wakeIfForced(sheet, hurricane)).toBe(true);
    expect(sheet.pos.y).toBeGreaterThan(0);
  });

  test("DEB-05: representative pieces spawn per the table at the part's location", () => {
    const b = exactHouse();
    const field = new DebrisField(1);
    for (const part of ["siding", "roofCover", "window", "partition"] as const) {
      const before = field.pieces.length + field.settled.length;
      field.spawnFrom(b, rec(part, 0));
      // (A partition's wall itself also comes down as panels: Spec 04 v2.4, DEB-31.)
      const added = [...field.pieces, ...field.settled].slice(before).filter((p) => p.def.label !== "Interior wall");
      expect(added.length).toBe(SPAWN_TABLE[part].reduce((a, [, n]) => a + n, 0));
      for (const p of added) {
        expect(Math.abs(p.pos.x - b.x)).toBeLessThanOrEqual(b.width / 2 + 0.6);
        expect(Math.abs(p.pos.z - b.z)).toBeLessThanOrEqual(b.depth / 2 + 0.6);
        if (part === "roofCover") expect(p.pos.y).toBeGreaterThanOrEqual(b.wallHeight);
        expect(p.represents).toBeGreaterThanOrEqual(1);
      }
    }
    const a = new DebrisField(9);
    const c = new DebrisField(9);
    a.spawnFrom(b, rec("roofBay", 1));
    c.spawnFrom(b, rec("roofBay", 1));
    expect(a.pieces).toEqual(c.pieces);
  });

  test("DEB-06: pool cap freezes the oldest resting piece (never erases) and counts skips", () => {
    const b = exactHouse();
    const field = new DebrisField(2, 20);
    for (let i = 0; i < 20; i++) field.spawnFrom(b, rec("siding", i % b.panels.length));
    expect(field.pieces.length).toBe(20);
    field.spawnFrom(b, rec("siding", 1));
    expect(field.stats.skipped).toBe(1);
    field.pieces[3]!.resting = true;
    field.pieces[3]!.restedAt = 10;
    field.pieces[7]!.resting = true;
    field.pieces[7]!.restedAt = 5;
    const oldId = field.pieces[7]!.id;
    field.spawnFrom(b, rec("window", 0)); // 2 shards: freeze both resting pieces
    expect(field.pieces.length).toBe(20);
    expect(field.pieces.some((p) => p.id === oldId)).toBe(false);
    expect(field.settled.some((p) => p.id === oldId)).toBe(true);
    expect(field.stats.skipped).toBe(1);
  });

  test("DEB-34: a piece handed in with an earlier state is caught up through the missed steps exactly as if it had been launched then", () => {
    const def = sheet("siding", 3.6, 0.2, 0.012, 2.2);
    const at = (k: number) => baseState({ center: { x: -60 + k * 0.33, z: 10 } });
    const dt = 1 / 60;
    const t0 = 12;
    const missed = Array.from({ length: 15 }, (_, k) => ({ tornado: at(k), time: t0 + k * dt, cloudBase: 2000 }));
    const hand = { def, pos: { x: 20, y: 6, z: -30 }, vel: { x: 18, y: 4, z: -9 }, q: [0.1, 0.7, 0.1, 0.7] as const, spin: -1 as const, liftRoll: 0.2, gust: { x: 1, y: 0, z: -0.5 }, represents: 8, goods: 0.4, color: 0x123456, source: 7 };
    // Launched at t0 and stepped by the field…
    const a = new DebrisField(9);
    const pa = a.launch("osb", hand.pos, hand.vel, [...hand.q], t0, 8, 7, { def, spin: -1, liftRoll: 0.2, gust: hand.gust });
    pa.goods = 0.4;
    for (const m of missed) a.step(dt, m.tornado, "suburban", false, m.time, m.cloudBase);
    // …or handed in now with the same missed steps.
    const b = new DebrisField(9);
    const pb = b.adopt(hand, missed, dt, "suburban")!;
    expect(b.pieces).toEqual([pb]);
    expect(pb.represents).toBe(8);
    expect(pb.sourceId).toBe(7);
    expect(pb.color).toBe(0x123456);
    for (const k of ["pos", "vel", "q", "gust", "grounded", "resting", "liftRoll", "spin", "goods"] as const) expect(pb[k]).toEqual(pa[k]);
    expect(Math.hypot(pb.pos.x - hand.pos.x, pb.pos.z - hand.pos.z)).toBeGreaterThan(2); // it did move
    expect(b.massSpawned).toBeCloseTo(a.massSpawned, 9);
  });

  test("DEB-33: a damage pass's spawns with the resting pieces listed once pick the same pieces, in the same order, as scanning the pool", () => {
    const run = (listResting: boolean) => {
      const b = exactHouse();
      const f = new DebrisField(4, 40);
      f.listResting = listResting;
      for (let i = 0; i < 40; i++) f.spawnFrom(b, rec("siding", i % b.panels.length));
      // Resting pieces with ties and an unset rest time; resting rigid ones are never frozen.
      const at = [[3, 10], [7, 5], [11, 5], [12, 7], [20, 2], [25, Infinity], [30, 7]] as const;
      for (const [i, t] of at) Object.assign(f.pieces[i]!, { resting: true, restedAt: t });
      Object.assign(f.pieces[33]!, { resting: true, restedAt: 1, rigid: true });
      f.beginSpawns();
      for (let k = 0; k < 6; k++) f.spawnFrom(b, rec(k % 2 ? "window" : "siding", k % b.panels.length));
      f.endSpawns();
      // A second pass after the first: the list is rebuilt.
      f.pieces[0]!.resting = true;
      f.pieces[0]!.restedAt = 0;
      f.beginSpawns();
      for (let k = 0; k < 3; k++) f.spawnFrom(b, rec("window", k));
      f.endSpawns();
      return { ids: f.pieces.map((p) => p.id), settled: f.settled.map((p) => p.id), skipped: f.stats.skipped, mass: f.massSkipped };
    };
    const scan = run(false);
    const listed = run(true);
    expect(listed).toEqual(scan);
    // The rigid resting piece kept the pool from counting as full of flyers, and some spawns were skipped once every non-rigid resting piece was frozen.
    expect(scan.settled.length).toBeGreaterThanOrEqual(7);
    expect(scan.skipped).toBeGreaterThan(0);
  });

  test("DEB-14: each component releases a piece shaped and placed like itself", () => {
    const b = exactHouse();
    const f = new DebrisField(3);
    const strong = { x: 60, y: 0, z: 0 };
    // Wall panel: same size, at the panel.
    const pi = 1;
    f.spawnFrom(b, rec("wallPanel", pi, strong));
    const wp = [...f.pieces, ...f.settled].find((p) => p.kind === "wallPanel")!;
    const panel = b.panels[pi]!;
    expect(wp.def.dims[0]).toBeCloseTo(panel.len, 9);
    expect(wp.def.dims[1]).toBeCloseTo(b.wallHeight, 9);
    const c = panelCenter(b, panel, b.wallHeight / 2);
    if (!wp.resting) expect(Math.hypot(wp.pos.x - (b.x + c.x), wp.pos.z - (b.z + c.z))).toBeLessThan(0.5);
    // Roof bay: one panel per slope, at roof height, sized to the column.
    f.spawnFrom(b, rec("roofBay", 1, strong, 2000));
    const roofs = f.pieces.filter((p) => p.kind === "roofPanel");
    expect(roofs.length).toBe(2);
    for (const r of roofs) expect(r.pos.y).toBeGreaterThan(b.wallHeight);
    // Garage door: one door panel.
    f.spawnFrom(b, rec("garage", 0, strong));
    expect([...f.pieces, ...f.settled].filter((p) => p.kind === "garageDoor").length).toBe(1);
  });

  test("DEB-15: pieces the wind can't move become rubble beside the house", () => {
    const b = exactHouse();
    const f = new DebrisField(4);
    f.spawnFrom(b, rec("wallPanel", 0, { x: 5, y: 0, z: 0 })); // gentle wind: 290 kg panel stays
    expect(f.pieces.length).toBe(0);
    expect(f.settled.length).toBe(1);
    const r = f.settled[0]!;
    // Flat on whatever it fell onto: the slab (pushed in, it falls inward) or the ground.
    expect(r.pos.y).toBeCloseTo((overSlab(b, r.pos) ? IMPACT.slabTop : 0) + r.def.dims[2] / 2, 9);
    expect(Math.hypot(r.pos.x - b.x, r.pos.z - b.z)).toBeLessThan(Math.hypot(b.width, b.depth));
    const g = new DebrisField(4);
    g.spawnFrom(b, rec("wallPanel", 0, { x: 90, y: 0, z: 0 })); // violent wind: it moves
    expect(g.pieces.length).toBe(1);
  });

  test("DEB-17: roof pieces leave moving up and downwind, faster with more uplift", () => {
    const b = exactHouse();
    const launch = (load: number) => {
      const f = new DebrisField(5);
      f.spawnFrom(b, rec("roofBay", 0, { x: 50, y: 0, z: 0 }, load));
      return f.pieces.filter((p) => p.kind === "roofPanel");
    };
    const weak = launch(500);
    const hard = launch(3000);
    expect(weak.length).toBe(2);
    for (const p of [...weak, ...hard]) {
      expect(p.vel.y).toBeGreaterThan(0);
      expect(p.vel.x).toBeCloseTo(15, 9);
    }
    expect(hard[0]!.vel.y).toBeGreaterThan(weak[0]!.vel.y);
  });

  test("DEB-07: no piece outruns the fastest wind it met plus its terminal speed (+20%)", () => {
    const s = baseState({ vMax: 75, rMax: 200, velocity: { x: 15, z: 0 } });
    const field = new DebrisField(5);
    const rng = createRng(5);
    for (let i = 0; i < 40; i++) {
      const b = exactHouse();
      b.x = (rng() - 0.5) * 300;
      b.z = (rng() - 0.5) * 300;
      field.spawnFrom(b, rec(i % 2 ? "roofBay" : "wallPanel", i % 2 ? 1 : 2, { x: 70, y: 0, z: 0 }, 2000));
    }
    for (let i = 0; i < 60 * 40; i++) {
      field.step(1 / 60, s, "open", i % 2 === 0, i / 60, 500);
      if (i % 30 !== 0) continue;
      for (const p of field.pieces) {
        const v = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
        expect(v).toBeLessThanOrEqual(1.2 * (p.maxWindMet + terminalSpeed(p.kind)) + 1e-6);
      }
    }
  });

  test("DEB-52: the wind a piece feels, gust and all, stays within 1.5 times the field's; smaller gusts are left as drawn", () => {
    type Gusty = { updateGust(p: { pos: object; gust: { x: number; y: number; z: number } }, w: object, dt: number, terrain: string): void };
    const most = TURBULENCE.most;
    const draw = (terrain: string, wind: { x: number; y: number; z: number }, limit: number) => {
      (TURBULENCE as { most: number }).most = limit;
      try {
        const f = new DebrisField(4) as unknown as Gusty;
        const p = { pos: { x: 0, y: 5, z: 0 }, gust: { x: 0, y: 0, z: 0 } };
        const W = Math.hypot(wind.x, wind.y, wind.z);
        const felt: number[] = [];
        const side: number[] = [];
        for (let i = 0; i < 40_000; i++) {
          f.updateGust(p, wind, 1 / 60, terrain);
          felt.push(Math.hypot(wind.x + p.gust.x, wind.y + p.gust.y, wind.z + p.gust.z) / W);
          side.push(p.gust.z / W);
        }
        return { felt, side: Math.sqrt(side.reduce((a, x) => a + x * x, 0) / side.length) };
      } finally {
        (TURBULENCE as { most: number }).most = most;
      }
    };
    for (const terrain of ["open", "suburban", "urban"])
      for (const wind of [{ x: 97, y: 5, z: 0 }, { x: 20, y: 0, z: 0 }]) {
        const now = draw(terrain, wind, most);
        expect(Math.max(...now.felt)).toBeLessThanOrEqual(1.5 + 1e-9);
        const free = draw(terrain, wind, Infinity);
        // Up to the first one over it, the same gusts to the last bit.
        const first = free.felt.findIndex((x) => x > 1.5);
        expect(now.felt.slice(0, first < 0 ? undefined : first)).toEqual(free.felt.slice(0, first < 0 ? undefined : first));
        if (terrain !== "open") expect(first).toBeGreaterThan(0);
        expect(now.side / free.side).toBeGreaterThan(0.85);
      }
  });

  test("DEB-08: same seed and failures → identical trajectories", () => {
    const run = () => {
      const s = baseState({ vMax: 60, velocity: { x: 12, z: 0 } });
      const f = new DebrisField(3);
      f.spawnFrom(exactHouse(), rec("roofBay", 1, { x: 60, y: 0, z: 0 }, 2000));
      for (let i = 0; i < 600; i++) f.step(1 / 60, s, "open", i % 2 === 0, i / 60, 500);
      return f.pieces.map((p) => [p.pos, p.vel, p.q, p.resting]);
    };
    expect(run()).toEqual(run());
  });

  test("DEB-57: a house that slides, and a swept slab, find the pieces at rest near them as looking through all does, also once the oldest have made room", () => {
    const f = new DebrisField(3, 400, 1500);
    const rng = createRng(8);
    const away = { ...baseState({ vMax: 30 }), center: { x: 90000, z: 0 } };
    const houses = Array.from({ length: 24 }, (_, i): Building => ({ ...exactHouse(), id: i, x: 40 * (i % 6) - 100, z: 40 * Math.floor(i / 6) - 60, yaw: rng() }));
    const lie = (n: number) => {
      for (let to = f.settledDropped + f.settled.length + n, k = 0; f.settledDropped + f.settled.length < to; k++) {
        f.spawnFrom(houses[k % 24]!, rec("roofCover", k % 4));
        for (const p of f.pieces) {
          p.pos = { x: 260 * (rng() - 0.5), y: 0, z: 200 * (rng() - 0.5) };
          p.resting = true;
        }
        f.step(1 / 60, away, "open", true, k / 60);
      }
    };
    const slides = (f as unknown as { slides: Map<number, { near: Piece[] }> }).slides;
    let found = 0;
    for (const [round, n] of [400, 900, 600, 1200].entries()) {
      lie(n);
      expect(f.settled.length).toBeLessThanOrEqual(1500);
      for (const b of houses.slice(6 * round, 6 * round + 3)) {
        const r = Math.hypot(b.width, b.depth) / 2 + SLIDE.distance + 1;
        const all = f.settled.filter((p) => !p.hidden && Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < r + p.def.dims[0]);
        f.startSlide(b, 1);
        expect(slides.get(b.id)!.near).toEqual(all);
        slides.clear();
        found += all.length;
      }
      for (const b of houses.slice(6 * round + 3, 6 * round + 6)) {
        const on = f.settled.filter((p) => !p.hidden && lyingOnSlab(b, p.pos)).map((p) => p.settledNo);
        const had = f.settledHidden.length;
        f.spawnFrom(b, rec("sweep", 0));
        expect(f.settledHidden.slice(had).filter((k) => on.includes(k))).toEqual(on);
        found += on.length;
      }
    }
    expect(f.settledDropped).toBeGreaterThan(1000);
    expect(found).toBeGreaterThan(150);
  });

  test("DEB-09: pieces above the cloud base are removed as lofted", () => {
    const f = new DebrisField(4);
    for (let k = 0; k < 4; k++) f.spawnFrom(exactHouse(), rec("roofCover", k));
    const s = baseState({ vMax: 0, updraftMax: 0 });
    // Pieces just under a 320 m cloud base, rising fast: one short step carries them through.
    for (const p of f.pieces) {
      p.pos.y = 319.9;
      p.vel.y = 50;
    }
    f.step(0.01, s, "open", false, 0, 320);
    expect(f.pieces.length).toBe(0);
    expect(f.stats.lofted).toBe(8); // 4 sections × 2 shingles
  });

  test("DEB-10: snagging at the mean free path, and snagged pieces hold harder", () => {
    // Slide many stud pieces through a steady strong wind and measure the distance to snag.
    const s = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 0, z: 0 } });
    const f = new DebrisField(6, 4000);
    const b = exactHouse({}, 0);
    for (let i = 0; i < 400; i++) f.spawnFrom(b, rec("partition", i % 3));
    const studs = f.pieces.filter((p) => p.kind === "stud");
    for (const p of f.pieces) {
      p.pos.y = 0;
      p.vel = { x: 8, y: 0, z: 0 };
    }
    // Zero wind: pieces coast to a stop or snag. Keep them sliding at 8 m/s to measure λ.
    // Snagging alone: no bumps (the loop below forces every piece back to sliding speed).
    const bumps = DEBRIS.bumpSpacing.open;
    (DEBRIS.bumpSpacing as { open: number }).open = Infinity;
    let snagged = 0;
    let distance = 0;
    for (let i = 0; i < 2000; i++) {
      for (const p of studs) if (!p.resting) p.vel = { x: 8, y: 0, z: 0 };
      f.step(1 / 60, s, "open", false, i / 60);
      // Distance slid along the ground (bumps hop pieces; snagging happens while sliding).
      distance += studs.filter((p) => !p.resting).length * 8 / 60;
    }
    (DEBRIS.bumpSpacing as { open: number }).open = bumps;
    snagged = studs.filter((p) => p.snagged).length;
    const lambda = distance / snagged;
    expect(Math.abs(lambda / DEBRIS.snagDistance.open - 1)).toBeLessThan(0.1);

    // A snagged piece is pinned while the wind pushes it into its obstacle...
    const p = piece("stud", 0, { vel: { x: 0, y: 0, z: 5 } });
    snag(p);
    const into = { x: 0, y: 0, z: 40 }; // across the 2×4 (its side, not its end)
    const rf = restingForces(p, into);
    expect(rf.drag).toBeGreaterThan(DEBRIS.holdFriction * (rf.weight - rf.up)); // would slide if free
    expect(wakeIfForced(p, into)).toBe(false);
    // ...and released once the wind swings around to pull it back.
    expect(wakeIfForced(p, { x: 5, y: 0, z: -40 })).toBe(true);
    expect(p.snagged).toBe(false);
  });
  test("DEB-18: a sheet on the ground lifts off by suction whatever its tumble sense, then tumbles nose-up", () => {
    // Horizontal wind well above the shingle's lift-off speed (~16 m/s at 0.2 m).
    const w = { x: 30, y: 0, z: 0 };
    for (const spin of [1, -1] as const) {
      const p = piece("shingle", DEBRIS_KINDS.shingle.dims[2] / 2, { spin, grounded: true });
      for (let i = 0; i < 30; i++) stepPiece(p, w, 1 / 60);
      expect(p.grounded).toBe(false);
      expect(p.pos.y).toBeGreaterThan(DEBRIS_KINDS.shingle.dims[2]);
      expect(p.spin).toBe(1);
    }
    // Below lift-off it stays down (and the down-sense spin doesn't matter).
    const q = piece("shingle", DEBRIS_KINDS.shingle.dims[2] / 2, { spin: -1, grounded: true });
    for (let i = 0; i < 30; i++) stepPiece(q, { x: 8, y: 0, z: 0 }, 1 / 60);
    expect(q.pos.y).toBeCloseTo(DEBRIS_KINDS.shingle.dims[2] / 2, 6);
  });
  test("DEB-19: rough ground hops sliding pieces into the wind", async () => {
    const { bumpKick } = await import("../../src/core/debris/piece");
    // Bumps at the terrain's spacing: count over many 0.1 m slides.
    const rng = createRng(9);
    let hits = 0;
    const trials = 200000;
    for (let i = 0; i < trials; i++) {
      const p = piece("shingle", 0.0025, { grounded: true, vel: { x: 6, y: 0, z: 0 } });
      if (bumpKick(p, 0.1, DEBRIS.bumpSpacing.suburban, rng)) hits++;
    }
    const perMetre = hits / (trials * 0.1);
    expect(perMetre * DEBRIS.bumpSpacing.suburban).toBeGreaterThan(0.9);
    expect(perMetre * DEBRIS.bumpSpacing.suburban).toBeLessThan(1.1);
    // Kinematics: speed along the ramp is kept; nose-up tumble.
    const always = () => 0; // a bump for sure, slope 0 → then a slope from the next draw
    const seq = [0, 0.5];
    let k = 0;
    const p = piece("shingle", 0.0025, { grounded: true, spin: -1, vel: { x: 10, y: 0, z: 0 } });
    bumpKick(p, 1, 1, () => seq[k++]!);
    const th = Math.atan(0.5 * DEBRIS.bumpMaxSlope);
    expect(p.vel.y).toBeCloseTo(10 * Math.cos(th) * Math.sin(th), 9);
    expect(p.vel.x).toBeCloseTo(10 * Math.cos(th) ** 2, 9);
    expect(p.spin).toBe(1);
    expect(p.grounded).toBe(false);
    void always;

    // Field: in a strong steady wind (60 m/s at 10 m) on rough ground, siding hops into the wind
    // and is carried off; on smooth ground the same strip only slides. A 290 kg wall panel only
    // hops. Averages over 20 seeds.
    const run = (kind: DebrisKind, spacing: number) => {
      const saved = DEBRIS.bumpSpacing.suburban;
      (DEBRIS.bumpSpacing as { suburban: number }).suburban = spacing;
      let maxH = 0;
      let travel = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const f = new DebrisField(seed, 100);
        const p = piece(kind, DEBRIS_KINDS[kind].dims[2] / 2, { grounded: true, liftOn: true, vel: { x: 12, y: 0, z: 0 } });
        f.pieces.push(p);
        const st = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 60, z: 0 } });
        let h = 0;
        for (let i = 0; i < 600; i++) {
          f.step(1 / 60, st, "suburban", i % 2 === 0, i / 60);
          h = Math.max(h, p.pos.y);
        }
        maxH += h / 20;
        travel += p.pos.x / 20;
      }
      (DEBRIS.bumpSpacing as { suburban: number }).suburban = saved;
      return { maxH, travel };
    };
    const flat = run("siding", Infinity);
    const siding = run("siding", 1.5);
    const panel = run("wallPanel", 1.5);
    expect(flat.maxH).toBeLessThan(0.1);
    expect(siding.maxH).toBeGreaterThan(1);
    expect(siding.travel).toBeGreaterThan(3 * flat.travel);
    expect(panel.maxH).toBeLessThan(0.5);
    expect(panel.travel).toBeLessThan(siding.travel / 3);
  });
  test("DEB-20: no tumbling within half a length of the ground", () => {
    const low = piece("shingle", 0.3, { vel: { x: 0, y: 0, z: 0 } }); // bottom 0.3 m up, length 1 m
    const q0 = [...low.q];
    stepPiece(low, { x: 20, y: 0, z: 0 }, 1 / 60);
    expect(low.q).toEqual(q0);
    const high = piece("shingle", 5, { vel: { x: 0, y: 0, z: 0 } });
    stepPiece(high, { x: 20, y: 0, z: 0 }, 1 / 60);
    expect(high.q).not.toEqual(q0);
  });
  test("DEB-21: drag on the ground uses the area a piece shows the wind", async () => {
    const { groundCda } = await import("../../src/core/debris/piece");
    const flat = piece("osb", 0.006);
    expect(groundCda(flat, { x: 1, y: 0, z: 0 })).toBeLessThan(DEBRIS_KINDS.osb.cda / 5);
    // A 2×4 lying with its length along x: end-on (x) shows less than side-on (z).
    const stud = piece("stud", 0.02);
    expect(groundCda(stud, { x: 1, y: 0, z: 0 })).toBeLessThan(groundCda(stud, { x: 0, y: 0, z: 1 }));
    // A fallen wall panel in a 60 m/s wind stays near where it fell.
    const f = new DebrisField(2, 100);
    const p = piece("wallPanel", DEBRIS_KINDS.wallPanel.dims[2] / 2, { grounded: true, liftOn: true });
    f.pieces.push(p);
    const st = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 60, z: 0 } });
    for (let i = 0; i < 600; i++) f.step(1 / 60, st, "suburban", i % 2 === 0, i / 60);
    expect(Math.hypot(p.pos.x, p.pos.z)).toBeLessThan(20);
  });
});

describe("Spec 04 v3.0 — debris aloft", () => {
  // A mature Classic storm round a tornado at the origin, storm frame along the world's x axis
  // (c = 1, s = 0: east = +x, north = −z), moving at its reference speed.
  const mature = (o: Partial<AloftStorm> = {}): AloftStorm => ({
    mx: 0, mz: 0, c: 1, s: 0, vx: STORM_MOTION[0], vz: -STORM_MOTION[1], k: 1,
    meso: 28, wu: 40, ru: 3000, ue: 1600, un: -500, te: 0.29, tn: 0.13, zb: 450,
    tx: 0, tz: 0, tvx: STORM_MOTION[0], tvz: -STORM_MOTION[1], rMax: 200, wCore: 30, b: 0,
    ...o,
  });
  const tor = () => baseState({ vMax: 50, rMax: 200, updraftMax: 30, velocity: { x: STORM_MOTION[0], z: -STORM_MOTION[1] } });
  const mass = (p: Piece) => p.def.mass * p.represents;
  const ledger = (f: DebrisField) => f.massAloft + f.massReturned + f.massOffMapAloft + f.massUntracked;
  /** Terminal speed at height z: grows as sqrt(ρ₀/ρ(z)). */
  const vtAt = (p: Piece, z: number) => terminalSpeed(p) * Math.sqrt(AIR_DENSITY / airDensity(z));

  test("DEB-09: with lofting on, a piece above the cloud base leaves the active pool for the aloft pool with its position and velocity; with the aloft pool full it is lofted and untracked (v3.0)", () => {
    const run = (aloftCap: number) => {
      const f = new DebrisField(4);
      f.aloftOn = true;
      f.aloftCap = aloftCap;
      for (let k = 0; k < 4; k++) f.spawnFrom(exactHouse(), rec("roofCover", k));
      for (const p of f.pieces) {
        p.pos.y = 319.9;
        p.vel.y = 50;
      }
      const ids = f.pieces.map((p) => p.id);
      f.step(0.01, baseState({ vMax: 0, updraftMax: 0 }), "open", false, 0, 320);
      return { f, ids };
    };
    const { f, ids } = run(4000);
    expect(f.pieces.length).toBe(0);
    expect(f.stats.lofted).toBe(8);
    expect(f.aloft.map((p) => p.id)).toEqual(ids);
    for (const p of f.aloft) {
      expect(p.pos.y).toBeGreaterThan(320);
      expect(p.vel.y).toBeGreaterThan(40);
    }
    expect(f.massLofted).toBeCloseTo(f.aloft.reduce((a, p) => a + mass(p), 0), 9);
    // a full aloft pool: lofted all the same, the rest untracked (with their mass)
    const full = run(3).f;
    expect(full.stats.lofted).toBe(8);
    expect(full.aloft.length).toBe(3);
    expect(full.massUntracked).toBeCloseTo(full.massLofted * (5 / 8), 9);
    expect(ledger(full)).toBeCloseTo(full.massLofted, 9);
  });

  test("DEB-36: aloft a piece moves at the storm's wind plus (w − v_term(z)) upward, v_term growing as sqrt(ρ₀/ρ(z)); no rotation (one step against the formula)", () => {
    const S = mature();
    const f = new DebrisField(5);
    f.aloftOn = true;
    const cases: [DebrisKind, number, number, number][] = [["shingle", 150, 900, -80], ["siding", 2500, 4000, 700], ["osb", -800, 7000, 300]];
    for (const [i, [kind, x, y, z]] of cases.entries()) f.loft(piece(kind, y, { id: 10 + i, pos: { x, y, z }, q: [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)] }));
    const before = f.aloft.map((p) => ({ pos: { ...p.pos }, q: [...p.q] }));
    f.stepAloft(0.1, S, tor(), "open", 0);
    f.aloft.forEach((p, i) => {
      const b = before[i]!;
      const u = windAloft(S, b.pos.x, b.pos.y, b.pos.z, { x: 0, y: 0, z: 0 });
      const exp = { x: b.pos.x + 0.1 * u.x, y: b.pos.y + 0.1 * (u.y - vtAt(p, b.pos.y)), z: b.pos.z + 0.1 * u.z };
      for (const a of ["x", "y", "z"] as const) expect(Math.abs(p.pos[a] - exp[a])).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(exp[a])));
      expect(p.vel.y).toBeCloseTo(u.y - vtAt(p, b.pos.y), 9);
      expect(p.q).toEqual(b.q);
    });
  });

  test("DEB-37: sorting: lofted at the same place, larger falling speeds reach lower heights; one falling faster than the updraft never rises above where it entered", () => {
    // A steady storm, in its own frame (the storm and its tornado still, the air storm-relative).
    const S = mature({ vx: 0, vz: 0, tvx: 0, tvz: 0 });
    const f = new DebrisField(6);
    f.aloftOn = true;
    const kinds: DebrisKind[] = ["twig", "siding", "shingle", "gutter", "osb", "glass", "stud", "brick"];
    kinds.forEach((kind, i) => f.loft(piece(kind, S.zb + 1, { id: 100 + i, pos: { x: 150, y: S.zb + 1, z: 0 } })));
    const top = new Map<number, number>(f.aloft.map((p) => [p.id, p.pos.y]));
    const s = baseState({ vMax: 50, rMax: 200, updraftMax: 30, velocity: { x: 0, z: 0 } });
    for (let t = 0; t < 300; t += 0.1) {
      f.stepAloft(0.1, S, s, "open", t);
      for (const p of f.aloft) top.set(p.id, Math.max(top.get(p.id)!, p.pos.y));
    }
    const vts = kinds.map((k) => terminalSpeed(k));
    expect([...vts].sort((a, b) => a - b)).toEqual(vts);
    const heights = kinds.map((_, i) => top.get(100 + i)!);
    for (let i = 1; i < heights.length; i++) expect(heights[i]!).toBeLessThanOrEqual(heights[i - 1]!);
    // the light ones reach kilometres; the brick (60 m/s) never rises
    expect(heights[0]!).toBeGreaterThan(2000);
    expect(heights[heights.length - 1]!).toBeLessThanOrEqual(S.zb + 1);
  });

  test("DEB-38: below the cloud base an aloft piece falls as a tracer in windAt's wind and rejoins the active pool within 3·R_max of the tornado or 30 m of the ground, never landing as a tracer; one carried off the map is counted with its mass and kind (v3.1)", () => {
    const S = mature();
    const s = tor();
    const gone: [string, string][] = [];
    const make = () => {
      const f = new DebrisField(7);
      f.aloftOn = true;
      f.onAloft = (p, why) => gone.push([p.kind, why]);
      return f;
    };
    // (a) far from the tornado, 300 m up: one tracer step in windAt's wind; it stays aloft
    {
      const f = make();
      const p = piece("shingle", 300, { id: 1, pos: { x: 3000, y: 300, z: 1000 } });
      f.loft(p);
      const b = { ...p.pos };
      const w = windAt(b, s, "open");
      f.stepAloft(0.1, S, s, "open", 0);
      expect(f.aloft).toContain(p);
      const exp = { x: b.x + 0.1 * w.x, y: b.y + 0.1 * (w.y - vtAt(p, b.y)), z: b.z + 0.1 * w.z };
      for (const a of ["x", "y", "z"] as const) expect(Math.abs(p.pos[a] - exp[a])).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(exp[a])));
    }
    // (b) within 3·R_max below the base: re-ingested at once, with its tracer velocity
    {
      const f = make();
      const p = piece("shingle", 400, { id: 2, pos: { x: 2.5 * 200, y: 400, z: 0 } });
      f.loft(p);
      const w = windAt({ ...p.pos }, s, "open");
      f.stepAloft(0.1, S, s, "open", 0);
      expect(f.aloft.length).toBe(0);
      expect(f.pieces).toContain(p);
      expect(p.vel.x).toBeCloseTo(w.x, 9);
      expect(p.vel.y).toBeCloseTo(w.y - vtAt(p, 400), 9);
      expect(f.massReturned).toBeCloseTo(mass(p), 9);
    }
    // (c) far away, falling from 450 m: it rejoins within 30 m of the ground, never landing as a tracer
    {
      const f = make();
      const p = piece("siding", 449, { id: 3, pos: { x: -3000, y: 449, z: 2000 } });
      f.loft(p);
      let t = 0;
      while (f.aloft.length && t < 600) {
        f.stepAloft(0.1, S, s, "open", t);
        t += 0.1;
        expect(p.resting).toBe(false);
        expect(p.grounded ?? false).toBe(false);
      }
      expect(f.pieces).toContain(p);
      expect(p.pos.y).toBeLessThanOrEqual(30);
      expect(p.pos.y).toBeGreaterThan(30 - 0.1 * 30);
      expect(f.settled.length).toBe(0);
    }
    // (d) carried past the map's edge: gone, counted with its mass and kind
    {
      gone.length = 0;
      const f = make();
      const p = piece("osb", 3000, { id: 4, pos: { x: DEBRIS.mapHalf - 0.5, y: 3000, z: 0 } });
      f.loft(p);
      f.stepAloft(0.1, S, s, "open", 0);
      expect(f.aloft.length).toBe(0);
      expect(f.massOffMapAloft).toBeCloseTo(mass(p), 9);
      expect(gone).toEqual([["osb", "leftMap"]]);
      expect(ledger(f)).toBeCloseTo(f.massLofted, 9);
    }
  });

  test("DEB-39: determinism: the same seed and pieces give the same aloft pieces and returns (bitwise); the aloft pool never exceeds 4,000; lofted = aloft + returned + off the map + untracked", () => {
    const run = () => {
      const S = mature();
      const s = tor();
      const f = new DebrisField(8);
      f.aloftOn = true;
      const kinds: DebrisKind[] = ["twig", "siding", "shingle", "gutter", "osb", "glass", "stud"];
      for (let i = 0; i < 4100; i++) {
        const a = (i * 2.399963) % (2 * Math.PI);
        const r = 200 * (0.6 + 0.8 * ((i * 0.618034) % 1));
        f.loft(piece(kinds[i % kinds.length]!, S.zb + 1, { id: 1000 + i, pos: { x: r * Math.cos(a), y: S.zb + 1, z: r * Math.sin(a) } }));
      }
      let most = f.aloft.length;
      for (let t = 0; t < 120; t += 0.1) {
        f.stepAloft(0.1, S, s, "open", t);
        most = Math.max(most, f.aloft.length);
      }
      return { f, most, aloft: f.aloft.map((p) => [p.id, p.pos.x, p.pos.y, p.pos.z]), back: f.pieces.map((p) => [p.id, p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z]) };
    };
    const A = run();
    const B = run();
    expect(A.aloft).toEqual(B.aloft);
    expect(A.back).toEqual(B.back);
    expect(A.most).toBe(4000);
    expect(A.f.stats.lofted).toBe(4100);
    expect(A.f.massUntracked).toBeGreaterThan(0);
    expect(A.back.length).toBeGreaterThan(0);
    expect(Math.abs(ledger(A.f) / A.f.massLofted - 1)).toBeLessThan(1e-9);
  });
});

describe("Spec 04 v3.2 — paper and insulation", () => {
  const storm = (o: Partial<AloftStorm> = {}): AloftStorm => ({
    mx: 0, mz: 0, c: 1, s: 0, vx: 0, vz: 0, k: 1, meso: 0, wu: 0, ru: 3000, ue: 1600, un: -500, te: 0.29, tn: 0.13, zb: 1000,
    tx: 0, tz: 0, tvx: 0, tvz: 0, rMax: 100, wCore: 0, b: 0, ...o,
  });
  /** A tornado at (x, z), R_max 100 m. */
  const torAt = (x: number, z: number, o: Partial<Parameters<typeof baseState>[0]> = {}) => ({ ...baseState({ vMax: 50, rMax: 100, updraftMax: 30, ...o }), center: { x, z } });
  /** In the pool, or released since its last step (joining it at its next). */
  const lightOf = (f: DebrisField, kind?: string) => [...f.aloft, ...f.lightBorn].filter((p) => p.light && (!kind || p.kind === kind));
  const massOf = (ps: readonly Piece[]) => ps.reduce((a, p) => a + p.def.mass * p.represents, 0);
  const near = (...B: Building[]) => ({ near: () => B });
  const uniform = (u: Vec3) => () => ({ ...u });
  const lightLedger = (f: DebrisField) => f.massLight + f.massLightRested + f.massLightOffMap + f.massLightUntracked;
  const inside = (b: Building, p: Piece) => insideLocal(b, toLocal(b, p.pos));

  test("DEB-41: lifted roof sections and failed walls release their insulation and the house's paper as tracers of fixed mass, outside the opening; a collapsed bay none; none with lofting off", () => {
    expect(terminalSpeed("paper")).toBeGreaterThan(1.2);
    expect(terminalSpeed("paper")).toBeLessThan(1.6);
    expect(terminalSpeed("insulation")).toBeGreaterThan(2.5);
    expect(terminalSpeed("insulation")).toBeLessThan(3.3);
    const b = exactHouse();
    const f = new DebrisField(5);
    f.aloftOn = true;
    const spawned0 = f.massSpawned;
    for (let i = 0; i < b.sections.length; i++) f.spawnFrom(b, hrec("roofDeck", i));
    // every section lifted: the attic over the whole floor, and all the paper
    const floor = b.width * b.depth;
    const Q = LIGHT.quantum;
    const emitted = (released: number, q: number) => q * Math.floor(released / q + 1e-12);
    const close = (a: number, e: number) => expect(Math.abs(a - e)).toBeLessThanOrEqual(1e-9 * Math.max(1, e));
    close(massOf(lightOf(f, "insulation")), emitted(LIGHT.attic * floor, Q.insulation));
    close(massOf(lightOf(f, "paper")), emitted(LIGHT.paper * floor, Q.paper));
    // then every wall: its batts; no more paper (all of it has gone)
    const wallArea = b.panels.reduce((a, p) => a + p.len * b.wallHeight, 0);
    for (let i = 0; i < b.panels.length; i++) f.spawnFrom(b, hrec("wallPanel", i));
    close(massOf(lightOf(f, "insulation")), emitted(LIGHT.attic * floor + LIGHT.wall * wallArea, Q.insulation));
    close(massOf(lightOf(f, "paper")), emitted(LIGHT.paper * floor, Q.paper));
    close(f.massLightSpawned, massOf(lightOf(f)));
    // emitted mass counts in massSpawned: against the same failures with lofting off
    const base = new DebrisField(5);
    const bb = exactHouse();
    for (let i = 0; i < bb.sections.length; i++) base.spawnFrom(bb, hrec("roofDeck", i));
    for (let i = 0; i < bb.panels.length; i++) base.spawnFrom(bb, hrec("wallPanel", i));
    close(f.massSpawned - spawned0 - (base.massSpawned - spawned0), massOf(lightOf(f)));
    for (const p of lightOf(f)) {
      expect(p.represents).toBeCloseTo(Q[p.kind as "paper" | "insulation"] / p.def.mass, 9);
      expect(inside(b, p)).toBe(false);
      expect(Math.hypot(p.pos.x - b.x, p.pos.z - b.z)).toBeLessThan(Math.hypot(b.width, b.depth) / 2 + 1);
      expect(p.fall).toBeGreaterThanOrEqual(0.7);
      expect(p.fall).toBeLessThanOrEqual(1.5);
    }
    // a bay that collapses onto the slab: none
    const f2 = new DebrisField(5);
    f2.aloftOn = true;
    const b2 = exactHouse();
    for (let i = 0; i < b2.bays.length; i++) f2.spawnFrom(b2, { ...hrec("roofBay", i), sign: -1 });
    expect(lightOf(f2).length).toBe(0);
    // lofting off: none, and the same pieces as before
    const f3 = new DebrisField(5);
    const b3 = exactHouse();
    for (let i = 0; i < b3.sections.length; i++) f3.spawnFrom(b3, hrec("roofDeck", i));
    expect(lightOf(f3).length).toBe(0);
    expect(f3.massLightSpawned).toBe(0);
  });

  test("DEB-42: a light piece is a tracer for its whole flight: windAt with the midpoint rule within 8·R_max, Euler beyond, winds aloft above the cloud base; lofted once in its own tally; never in the active pool", () => {
    const S = storm();
    const s = torAt(0, 0);
    const vt = (p: Piece, y: number) => terminalSpeed(p) * p.fall! * Math.sqrt(AIR_DENSITY / airDensity(y));
    const vel = (p: Piece, x: Vec3) => {
      const w = windAt(x, s, "open");
      return { x: w.x, y: w.y - vt(p, x.y), z: w.z };
    };
    const dt = 0.1;
    const check = (a: Vec3, e: Vec3) => {
      for (const k of ["x", "y", "z"] as const) expect(Math.abs(a[k] - e[k])).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(e[k])));
    };
    // near: the midpoint rule (the boundary layer's turbulence off: DEB-45)
    const f = new DebrisField(8);
    f.aloftOn = true;
    f.dispersion = false;
    const p = f.addLight("paper", { x: 150, y: 200, z: 40 }, 100, 0)!;
    const x0 = { ...p.pos };
    const v0 = vel(p, x0);
    const xm = { x: x0.x + (dt / 2) * v0.x, y: x0.y + (dt / 2) * v0.y, z: x0.z + (dt / 2) * v0.z };
    const vm = vel(p, xm);
    f.stepAloft(dt, S, s, "open", dt);
    check(p.pos, { x: x0.x + dt * vm.x, y: x0.y + dt * vm.y, z: x0.z + dt * vm.z });
    // beyond 8·R_max: Euler
    const q = f.addLight("insulation", { x: 1200, y: 300, z: -50 }, 100, dt)!;
    const y0 = { ...q.pos };
    const u0 = vel(q, y0);
    f.stepAloft(dt, S, s, "open", 2 * dt);
    check(q.pos, { x: y0.x + dt * u0.x, y: y0.y + dt * u0.y, z: y0.z + dt * u0.z });
    // above the cloud base: the winds aloft
    const r = f.addLight("paper", { x: 300, y: 1500, z: 0 }, 100, 2 * dt)!;
    const z0 = { ...r.pos };
    const wa = windAloft(S, z0.x, z0.y, z0.z, { x: 0, y: 0, z: 0 });
    f.stepAloft(dt, S, s, "open", 3 * dt);
    check(r.pos, { x: z0.x + dt * wa.x, y: z0.y + dt * (wa.y - vt(r, z0.y)), z: z0.z + dt * wa.z });
    // lofted once, in its own tally, when it first passes the cloud base
    const g = new DebrisField(8);
    g.aloftOn = true;
    g.dispersion = false;
    const up = g.addLight("paper", { x: 0, y: 995, z: 0 }, 100, 0)!;
    const lofted0 = g.stats.lofted;
    g.stepAloft(dt, S, s, "open", dt, undefined, uniform({ x: 0, y: 200, z: 0 }));
    expect(up.pos.y).toBeGreaterThan(S.zb);
    expect(g.stats.lightLofted).toBe(1);
    expect(g.massLightLofted).toBeCloseTo(up.def.mass * up.represents, 9);
    expect(g.stats.lofted).toBe(lofted0);
    for (let k = 0; k < 50; k++) g.stepAloft(dt, S, s, "open", (k + 2) * dt);
    expect(g.stats.lightLofted).toBe(1);
    expect(g.pieces.includes(up)).toBe(false);
  });

  test("DEB-43: no pass-through: light pieces blown at a house stop on its surface on the side they came from and are held; they pass through openings; released when the surface opens or the wind pulls them off; a shifting house carries them", () => {
    const S = storm();
    const s = torAt(-30, 0); // within 3·R_max: nothing comes to rest on the ground
    const dt = 0.1;
    const west = 2; // LOCAL_NORMALS[2] = −x
    const shoot = (b: Building, seed: number, ys: [number, number], turbulence = false) => {
      const f = new DebrisField(seed);
      f.aloftOn = true;
      f.dispersion = turbulence;
      const rng = createRng(seed);
      const P: Piece[] = [];
      for (let i = 0; i < 300; i++)
        P.push(f.addLight(i % 2 ? "paper" : "insulation", { x: -30, y: ys[0] + rng() * (ys[1] - ys[0]), z: (rng() - 0.5) * 9 }, 10, 0)!);
      return { f, P };
    };
    // a closed house: never inside its solid, every step; held ones on the windward side
    const b = exactHouse();
    const { f, P } = shoot(b, 3, [0.5, 6.5]);
    let held = 0;
    for (let k = 0; k < 60; k++) {
      f.stepAloft(dt, S, s, "open", (k + 1) * dt, near(b), uniform({ x: 25, y: 0, z: 0 }));
      for (const p of P) expect(inside(b, p), `piece ${p.id} at step ${k}`).toBe(false);
    }
    for (const p of P) {
      if (!p.held) continue;
      held++;
      expect(p.held.out).toBe(true);
      expect(p.pos.x).toBeLessThan(b.x + b.width / 2 + 1);
    }
    expect(held).toBeGreaterThan(150);
    // the wind turns round: pulled off the walls and the slab's side (a roof holds what lies on
    // it until the wind lifts it more than it falls)
    expect(P.filter((p) => p.held && p.held.plane <= 3).length).toBeGreaterThan(100);
    f.stepAloft(dt, S, s, "open", 6.1, near(b), uniform({ x: -25, y: 0, z: 0 }));
    expect(P.filter((p) => p.held && p.held.plane <= 3).length).toBe(0);
    // a house that shifts carries what it holds
    const c = exactHouse();
    const one = shoot(c, 4, [1, 2.5]);
    for (let k = 0; k < 20; k++) one.f.stepAloft(dt, S, s, "open", (k + 1) * dt, near(c), uniform({ x: 25, y: 0, z: 0 }));
    const h = one.P.filter((p) => p.held);
    expect(h.length).toBeGreaterThan(100);
    const before = h.map((p) => ({ ...p.pos }));
    c.shift = { x: 1, z: 0 };
    one.f.stepAloft(dt, S, s, "open", 2.1, near(c), uniform({ x: 25, y: 0, z: 0 }));
    h.forEach((p, i) => {
      expect(p.held).toBeTruthy();
      // the house moved off its slab: what it holds goes with it; what the slab holds stays
      expect(p.pos.x - before[i]!.x).toBeCloseTo(p.held!.slab ? 0 : 1, 9);
    });
    // its west wall fails: those on it go in through the opening, and are held inside, on the far wall
    const onWall = h.filter((p) => !p.held!.slab && p.held!.plane === west);
    expect(onWall.length).toBeGreaterThan(50);
    c.panels.forEach((p, i) => {
      if (p.face === west) p.failed = hrec("wallPanel", i);
    });
    for (let k = 0; k < 30; k++) one.f.stepAloft(dt, S, s, "open", 2.2 + k * dt, near(c), uniform({ x: 25, y: 0, z: 0 }));
    for (const p of onWall) {
      expect(p.held, `piece ${p.id}`).toBeTruthy();
      expect(p.held!.out).toBe(false);
      // inside the shifted house, on its far (east) wall
      expect(p.pos.x).toBeLessThan(c.x + 1 + c.width / 2);
      expect(p.pos.x).toBeGreaterThan(c.x + 1 + c.width / 2 - 0.1);
      expect(inside(c, p)).toBe(true);
    }
  });

  test.each(["near", "past"])("DEB-43: scraps blown over a slab, across it and round its edge never end a step inside it, held at a wall or lying still, with the tornado %s", (where) => {
    const S = storm();
    // Within 3·R_max nothing comes to rest on the ground; beyond, it does.
    const s = torAt(where === "near" ? -30 : 1000, 0);
    const top = IMPACT.slabTop;
    const seen = { walls: 0, sides: 0, rested: 0 };
    for (const [n, gone] of [[], [0], [0, 2], [0, 1, 2, 3]].entries()) {
      // Turned, with none, one, two or all of its walls' sides open.
      const b = exactHouse({}, 0.5);
      b.panels.forEach((p, i) => {
        if (gone.includes(p.face)) p.failed = hrec("wallPanel", i);
      });
      const rng = createRng(n + 1);
      const f = new DebrisField(n + 1);
      f.aloftOn = true;
      for (let i = 0; i < 600; i++) {
        const at = { x: (rng() - 0.5) * 2 * (b.width / 2 + 5), y: 0, z: (rng() - 0.5) * 2 * (b.depth / 2 + 5) };
        at.y = (overSlab(b, at) ? top : 0) + LIGHT.ride + rng() ** 2 * 3;
        f.addLight(i % 2 ? "paper" : "insulation", at, 10, 0);
      }
      for (let k = 1; k <= 25; k++) {
        const a = rng() * 2 * Math.PI;
        const u = 5 + rng() * 85;
        f.stepAloft(0.1, S, s, "open", k * 0.1, near(b), uniform({ x: u * Math.cos(a), y: 0, z: u * Math.sin(a) }));
        const all = [...f.aloft, ...f.settled];
        const sunk = all.filter((p) => overSlab(b, p.pos) && p.pos.y < top);
        expect(sunk.map((p) => `${p.kind} ${(top - p.pos.y).toFixed(2)} m down at step ${k}${p.held ? `, held at plane ${p.held.plane}` : ""}`)).toEqual([]);
        for (const p of f.aloft) if (p.held && p.pos.y < top + 0.1) seen[p.held.slab ? "sides" : "walls"]++;
      }
      seen.rested += f.settled.length;
    }
    // It did meet them: walls down by the slab, the slab's sides, and (beyond 3·R_max) rest.
    if (where === "near") expect(Math.min(seen.walls, seen.sides)).toBeGreaterThan(50);
    else expect(seen.rested).toBeGreaterThan(500);
  });

  test("DEB-44: at the ground light debris moves with the wind within 3·R_max and rests after a seeded slide beyond (at once in a light wind), joining the debris field, as held pieces do; the light ledger balances; the pool holds at most its cap; determinism", () => {
    const S = storm();
    const dt = 0.1;
    // within 3·R_max: it moves along the ground and never rests (turbulence off: DEB-45)
    const f = new DebrisField(6);
    f.aloftOn = true;
    f.dispersion = false;
    const p = f.addLight("paper", { x: 0, y: 0.05, z: 0 }, 10, 0)!;
    for (let k = 0; k < 10; k++) f.stepAloft(dt, S, torAt(p.pos.x, 0), "open", (k + 1) * dt, undefined, uniform({ x: 20, y: 0, z: 0 }));
    expect(p.pos.x).toBeCloseTo(20, 6);
    expect(p.pos.y).toBeLessThan(0.5);
    expect(f.settled.includes(p)).toBe(false);
    // beyond: rests after its slide; the mean slide is the terrain's snag distance
    const g = new DebrisField(7);
    g.aloftOn = true;
    g.dispersion = false;
    const far = torAt(50000, 0);
    const P: Piece[] = [];
    for (let i = 0; i < 400; i++) P.push(g.addLight(i % 2 ? "paper" : "insulation", { x: 0, y: 0.05, z: i }, 10, 0)!);
    for (let k = 0; k < 600 && (g.aloft.length || g.lightBorn.length); k++) g.stepAloft(dt, S, far, "open", (k + 1) * dt, undefined, uniform({ x: 20, y: 0, z: 0 }));
    expect(g.aloft.length).toBe(0);
    for (const q of P) {
      expect(q.resting).toBe(true);
      expect(g.settled.includes(q)).toBe(true);
    }
    const mean = P.reduce((a, q) => a + q.pos.x, 0) / P.length;
    expect(mean / DEBRIS.snagDistance.open).toBeGreaterThan(0.85);
    expect(mean / DEBRIS.snagDistance.open).toBeLessThan(1.15);
    // a light wind: at once
    const h = new DebrisField(7);
    h.aloftOn = true;
    h.dispersion = false;
    const still = h.addLight("insulation", { x: 0, y: 0.05, z: 0 }, 10, 0)!;
    h.stepAloft(dt, S, far, "open", dt, undefined, uniform({ x: 2, y: 0, z: 0 }));
    expect(still.resting).toBe(true);
    expect(still.pos.x).toBe(0);
    // a held piece joins the field once the tornado is beyond 3·R_max
    const b = exactHouse();
    const k = new DebrisField(9);
    k.aloftOn = true;
    k.dispersion = false;
    const w = k.addLight("paper", { x: -12, y: 1.5, z: 0 }, 10, 0)!;
    for (let i = 0; i < 10; i++) k.stepAloft(dt, S, torAt(-20, 0), "open", (i + 1) * dt, near(b), uniform({ x: 25, y: 0, z: 0 }));
    expect(w.held).toBeTruthy();
    k.stepAloft(dt, S, far, "open", 1.1, near(b), uniform({ x: 25, y: 0, z: 0 }));
    expect(k.settled.includes(w)).toBe(true);
    // the ledger, over pieces flying, held, resting, off the map and untracked
    const run = () => {
      const m = new DebrisField(11);
      m.aloftOn = true;
      m.lightCap = 40;
      for (let i = 0; i < 50; i++) m.addLight(i % 2 ? "paper" : "insulation", { x: i < 10 ? 5995 : -14 + (i % 7), y: 0.3 + (i % 5), z: (i % 9) - 4 }, 10 + i, 0);
      for (let i = 0; i < 40; i++) m.stepAloft(dt, S, torAt(i < 20 ? -10 : 50000, 0), "open", (i + 1) * dt, near(b), uniform({ x: 25, y: 0.5, z: 0 }));
      return m;
    };
    const m = run();
    expect(lightOf(m).length).toBeLessThanOrEqual(40);
    expect(m.massLightUntracked).toBeGreaterThan(0);
    expect(m.massLightOffMap).toBeGreaterThan(0);
    expect(m.massLightRested).toBeGreaterThan(0);
    expect(Math.abs(lightLedger(m) - m.massLightSpawned)).toBeLessThanOrEqual(1e-9 * m.massLightSpawned);
    const view = (x: DebrisField) => JSON.stringify([x.aloft.map((q) => [q.id, q.pos]), x.settled.map((q) => [q.id, q.pos])]);
    expect(view(run())).toBe(view(m));
  });

  test("DEB-45: below the cloud base turbulence suspends light debris: paper holds its Rouse profile, insulation sits lower, a piece falling faster than u* stays at the ground; no piece ever inside a house; determinism", () => {
    const h = 200;
    const S = storm({ zb: h });
    const s = torAt(0, 0, { rMax: 5000 }); // within 3·R_max everywhere: the ground reflects
    const dt = 0.1;
    // 40 m/s at 10 m over suburban ground (β 0.22, z₀ 0.3 m), blowing back toward x = 0 so the
    // pieces stay on the map; no updraft
    const beta = 0.22;
    const wind = (U10: number) => (x: Vec3) => ({ x: (x.x > 0 ? -1 : 1) * U10 * Math.pow(Math.max(x.y, 0.1) / 10, beta), y: 0, z: 0 });
    const ustar = (U10: number) => (0.4 * U10) / Math.log(10 / 0.3);
    // the steady profile for K = κu*z(1 − z/h)²: c(z) ∝ ((h − z)/z)^P · exp(−P·h/(h − z))
    const c = (z: number, P: number) => Math.pow((h - z) / z, P) * Math.exp((-P * h) / (h - z));
    const integral = (a: number, b: number, P: number) => {
      let sum = 0;
      for (let i = 0; i < 200; i++) sum += c(a + ((i + 0.5) * (b - a)) / 200, P);
      return (sum * (b - a)) / 200;
    };
    const run = (kind: LightKind, U10: number, n: number, seed: number, T: number, from: number) => {
      const f = new DebrisField(seed);
      f.aloftOn = true;
      const P = (terminalSpeed(kind) * Math.sqrt(AIR_DENSITY / airDensity(40))) / (0.4 * ustar(U10));
      // start on the steady profile (inverse CDF on a table), so the test is of its steadiness
      const zs = Array.from({ length: 2000 }, (_, i) => 0.05 + ((i + 0.5) * (h - 0.1)) / 2000);
      const cdf: number[] = [];
      let acc = 0;
      for (const z of zs) cdf.push((acc += c(z, P)));
      const rng = createRng(seed);
      const P0: Piece[] = [];
      for (let i = 0; i < n; i++) {
        const u = rng() * acc;
        let k = 0;
        while (cdf[k]! < u) k++;
        const q = f.addLight(kind, { x: (rng() - 0.5) * 8, y: zs[k]!, z: 0 }, 10, 0)!;
        q.fall = 1;
        P0.push(q);
      }
      let lo = 0;
      let hi = 0;
      let mean = 0;
      let samples = 0;
      for (let k = 0; k < T / dt; k++) {
        f.stepAloft(dt, S, s, "suburban", (k + 1) * dt, undefined, wind(U10));
        if ((k + 1) * dt >= from && k % 10 === 0) {
          for (const q of P0) {
            if (q.pos.y >= 15 && q.pos.y < 25) lo++;
            if (q.pos.y >= 75 && q.pos.y < 85) hi++;
            mean += q.pos.y;
          }
          samples += P0.length;
        }
      }
      return { f, P0, P, ratio: lo / hi, expected: integral(15, 25, P) / integral(75, 85, P), mean: mean / samples };
    };
    const paper = run("paper", 40, 2000, 21, 150, 50);
    expect(paper.P).toBeLessThan(1);
    expect(Math.abs(paper.ratio / paper.expected - 1)).toBeLessThan(0.25);
    for (const q of paper.P0) expect(q.pos.y).toBeLessThan(h);
    // insulation: a larger Rouse number, lower in the layer (on the same start as paper's)
    const ins = run("insulation", 40, 600, 22, 60, 30);
    expect(ins.P).toBeGreaterThan(paper.P);
    expect(ins.mean).toBeLessThan(paper.mean);
    // u* (1.15 m/s at 10 m/s) under insulation's falling speed: it stays at the ground
    const g = new DebrisField(23);
    g.aloftOn = true;
    const low: Piece[] = [];
    for (let i = 0; i < 100; i++) {
      const q = g.addLight("insulation", { x: i * 0.1, y: 0.05, z: 0 }, 10, 0)!;
      q.fall = 1;
      low.push(q);
    }
    expect(ustar(10)).toBeLessThan(terminalSpeed("insulation"));
    for (let k = 0; k < 300; k++) g.stepAloft(dt, S, s, "suburban", (k + 1) * dt, undefined, wind(10));
    for (const q of low) expect(q.pos.y).toBeLessThan(1);
    // blown at a house with turbulence on: never inside it
    const b = exactHouse();
    const tor = torAt(-30, 0, { rMax: 100 });
    const m = new DebrisField(24);
    m.aloftOn = true;
    const rng = createRng(24);
    const Q: Piece[] = [];
    for (let i = 0; i < 300; i++) Q.push(m.addLight(i % 2 ? "paper" : "insulation", { x: -30, y: 0.3 + rng() * 6, z: (rng() - 0.5) * 9 }, 10, 0)!);
    for (let k = 0; k < 60; k++) {
      m.stepAloft(dt, S, tor, "open", (k + 1) * dt, near(b), uniform({ x: 25, y: 0, z: 0 }));
      for (const q of Q) expect(inside(b, q), `piece ${q.id} at step ${k}`).toBe(false);
    }
    expect(Q.filter((q) => q.held).length).toBeGreaterThan(50);
    // determinism
    const again = run("insulation", 40, 600, 22, 60, 30);
    expect(again.P0.map((q) => [q.pos.x, q.pos.y, q.pos.z])).toEqual(ins.P0.map((q) => [q.pos.x, q.pos.y, q.pos.z]));
  });
});

describe("Spec 04 v3.3 — wet paper and insulation", () => {
  const storm = (o: Partial<AloftStorm> = {}): AloftStorm => ({
    mx: 0, mz: 0, c: 1, s: 0, vx: 0, vz: 0, k: 1, meso: 0, wu: 0, ru: 3000, ue: 1600, un: -500, te: 0.29, tn: 0.13, zb: 1000,
    tx: 0, tz: 0, tvx: 0, tvz: 0, rMax: 100, wCore: 0, b: 0, ...o,
  });
  const torAt = (x: number, z: number) => ({ ...baseState({ vMax: 50, rMax: 100, updraftMax: 30 }), center: { x, z } });
  const uniformEcho = (P: number): EchoGrid => ({ n: 40, d: 1, x0: -20, y0: -20, echo: new Float32Array(40 * 40).fill(P) });
  const still = () => ({ x: 0, y: 0, z: 0 });
  const rel = (a: number, e: number) => Math.abs(a - e) / Math.max(Math.abs(e), 1e-300);

  test("DEB-46: rain at a light piece is the Z–R rate of the storm's echo there (Z = 300·R^1.4), at most 104 mm/h; none above the melting level, within R_max of the axis, or without the echo grid", () => {
    const st = stormState(0.5, STORM_PRESETS.Classic);
    const g = groundCold(st, 600);
    // a storm frame turned 30°, its mesocyclone at (500, −300); the rotation is its own inverse
    const a = Math.PI / 6;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const S = storm({ mx: 500, mz: -300, c, s: sn, rain: g });
    const world = (e: number, n: number, y: number) => ({ x: 500 + 1000 * (c * e + sn * n), y, z: -300 + 1000 * (sn * e - c * n) });
    let wet = 0;
    let capped = 0;
    let most = 0;
    for (let j = 1; j < g.n - 1; j += 3)
      for (let i = 1; i < g.n - 1; i += 3) {
        const e = g.x0 + (i + 0.5) * g.d;
        const n = g.y0 + (j + 0.5) * g.d;
        const P = Math.min(1, precipFields(e, n, st, 600)[0]);
        const R = rainAt(S, world(e, n, 200), 1e6, 1e6, 100);
        const Z = 10 ** (echoDbz(Math.fround(P)) / 10);
        const expected = P > 0 ? (Math.min(Z, 10 ** 5.3) / 300) ** (1 / 1.4) : 0;
        // (at the echo's edge a node's sample can carry a rounding trace of its rainy neighbour:
        // Spec 20's mapping starts at 8 dBZ, 0.06 mm/h)
        if (expected === 0) expect(R).toBeLessThan(0.07);
        else expect(rel(R, expected), `node ${i},${j}`).toBeLessThanOrEqual(1e-6);
        if (R > 0) wet++;
        if (echoDbz(P) > 53) capped++;
        most = Math.max(most, R);
      }
    expect(wet).toBeGreaterThan(50);
    expect(capped).toBeGreaterThan(0);
    expect(most).toBeCloseTo((10 ** 5.3 / 300) ** (1 / 1.4), 9);
    expect(most).toBeLessThan(104);
    expect(rainRate(1)).toBeCloseTo(most, 9);
    // a node in the rain: none above the melting level, within R_max of the axis, or without the grid
    let at: { e: number; n: number } | null = null;
    for (let k = 0; k < g.echo.length && !at; k++) if (g.echo[k]! > 0.5) at = { e: g.x0 + ((k % g.n) + 0.5) * g.d, n: g.y0 + (Math.floor(k / g.n) + 0.5) * g.d };
    const p = world(at!.e, at!.n, 200);
    expect(rainAt(S, p, 1e6, 1e6, 100)).toBeGreaterThan(10);
    expect(rainAt(S, { ...p, y: WET.meltingLevel - 1 }, 1e6, 1e6, 100)).toBeGreaterThan(10);
    expect(rainAt(S, { ...p, y: WET.meltingLevel }, 1e6, 1e6, 100)).toBe(0);
    expect(rainAt(S, p, p.x + 99, p.z, 100)).toBe(0);
    expect(rainAt(S, p, p.x + 101, p.z, 100)).toBeGreaterThan(10);
    expect(rainAt(storm({ mx: 500, mz: -300, c, s: sn }), p, 1e6, 1e6, 100)).toBe(0);
    // the rain's fall speed: 3.7 m/s at 1 mm/h, 5.3 at 10, 6.9 at 100
    expect(rainFallSpeed(1)).toBeCloseTo(3.69, 2);
    expect(rainFallSpeed(10)).toBeCloseTo(5.26, 2);
    expect(rainFallSpeed(100)).toBeCloseTo(6.85, 2);
  });

  test("DEB-47: wetting: a light piece starts dry; each step in rain adds ρ_w·R·(1 − v/V_r)⁺·S/4·Δt until it holds its own mass; none while held or above the melting level; wet it falls at f·v_term·√(1 + W/m); determinism", () => {
    const dt = 0.1;
    const S = storm({ rain: uniformEcho(0.85) });
    const R = rainRate(Math.fround(0.85));
    expect(R).toBeGreaterThan(90);
    const s = torAt(5000, 5000); // far off: no midpoint steps, no rain hole
    const run = (seed: number) => {
      const f = new DebrisField(seed);
      f.aloftOn = true;
      f.dispersion = false;
      const P = [f.addLight("paper", { x: 0, y: 900, z: 0 }, 1, 0)!, f.addLight("insulation", { x: 10, y: 900, z: 0 }, 1, 0)!, f.addLight("paper", { x: 20, y: 4500, z: 0 }, 1, 0)!];
      for (const p of P) expect(p.water ?? 0).toBe(0);
      const full = [Infinity, Infinity];
      for (let k = 0; k < 400; k++) {
        const before = P.map((p) => ({ w: p.water ?? 0, y: p.pos.y }));
        f.stepAloft(dt, S, s, "open", (k + 1) * dt, undefined, still);
        for (let i = 0; i < 2; i++) {
          const p = P[i]!;
          const { w, y } = before[i]!;
          const m = p.def.mass;
          const v = terminalSpeed(p) * p.fall! * Math.sqrt(1 + w / m);
          const gain = Math.min(waterCapacity(p) - w, ((1000 * R) / 3.6e6) * Math.max(0, 1 - v / rainFallSpeed(R)) * catchArea(p) * dt);
          expect(rel(p.water! - w, gain) <= 1e-9 || Math.abs(p.water! - w - gain) <= 1e-18, `${p.kind} step ${k}`).toBe(true);
          expect(p.water!).toBeLessThanOrEqual(waterCapacity(p));
          if (p.water === waterCapacity(p)) full[i] = Math.min(full[i]!, k);
          // falling in still air at f·v_term·√(1 + W/m), with the water it holds after the step's rain
          const vt = terminalSpeed(p) * p.fall! * Math.sqrt(1 + p.water! / m) * Math.sqrt(AIR_DENSITY / airDensity(y));
          expect(rel(y - p.pos.y, vt * dt)).toBeLessThanOrEqual(1e-9);
        }
        // above the melting level: none
        expect(P[2]!.water ?? 0).toBe(0);
      }
      return { P, full };
    };
    const a = run(11);
    // paper soaks to its own mass in under 20 s; insulation is well wet
    expect(a.full[0]).toBeLessThan(200);
    expect(waterCapacity(a.P[0]!)).toBeCloseTo(a.P[0]!.def.mass, 12);
    expect(a.P[1]!.water!).toBeGreaterThan(0.5 * a.P[1]!.def.mass);
    const b = run(11);
    a.P.forEach((p, i) => expect(b.P[i]!.water).toBe(p.water));
    // held at a house: none while held
    const house = exactHouse();
    const f = new DebrisField(4);
    f.aloftOn = true;
    f.dispersion = false;
    const rng = createRng(4);
    const P: Piece[] = [];
    for (let i = 0; i < 100; i++) P.push(f.addLight(i % 2 ? "paper" : "insulation", { x: -30, y: 1 + rng() * 4, z: (rng() - 0.5) * 9 }, 10, 0)!);
    const near = { near: () => [house] };
    const wind = () => ({ x: 25, y: 0, z: 0 });
    const tor = torAt(-30, 250); // beyond R_max (in the rain), within 3·R_max (held pieces stay)
    for (let k = 0; k < 20; k++) f.stepAloft(dt, S, tor, "open", (k + 1) * dt, near, wind);
    const held = P.filter((p) => p.held);
    expect(held.length).toBeGreaterThan(50);
    const w0 = held.map((p) => p.water ?? 0);
    expect(w0.filter((w) => w > 0).length).toBeGreaterThan(50);
    for (let k = 0; k < 20; k++) f.stepAloft(dt, S, tor, "open", 2 + (k + 1) * dt, near, wind);
    held.forEach((p, i) => {
      expect(p.held).toBeTruthy();
      expect(p.water ?? 0).toBe(w0[i]);
    });
  });
});

describe("Spec 04 v3.4 — turbulence with memory", () => {
  const storm = (o: Partial<AloftStorm> = {}): AloftStorm => ({
    mx: 0, mz: 0, c: 1, s: 0, vx: 0, vz: 0, k: 1, meso: 0, wu: 0, ru: 3000, ue: 1600, un: -500, te: 0.29, tn: 0.13, zb: 1000,
    tx: 0, tz: 0, tvx: 0, tvz: 0, rMax: 100, wCore: 0, b: 0, ...o,
  });
  const rel = (a: number, e: number) => Math.abs(a - e) / Math.max(Math.abs(e), 1e-300);
  /** Standard normals from a seeded stream (Box–Muller). */
  const normals = (seed: number) => {
    const rng = createRng(seed);
    return () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  };

  test("DEB-48: one turbulent step is the exact Ornstein–Uhlenbeck step: its formula (±1e-9), v3.2's random displacement where T_L ≪ Δt, memory e^(−Δt/T_L) and spread σ_w where T_L ≫ Δt", () => {
    // the formula, for given draws
    for (const [w0, sw, TL, dK, dt, x1, x2] of [
      [3.2, 5.7, 1.6, -0.22, 0.1, 0.7, -1.3],
      [-40, 2.85, 0.22, 0.88, 0.1, -0.4, 2.1],
      [0, 6, 0.004, 1.5, 0.1, 1.1, 0.2],
      [12, 4, 30, 0.05, 0.1, -2.5, 0.9],
    ] as const) {
      const a = Math.exp(-dt / TL);
      const c = (sw * TL * (1 - a) ** 2) / Math.sqrt(1 - a * a);
      const d = Math.sqrt(sw * sw * TL * TL * (2 * dt / TL - (1 - a) * (3 - a)) - c * c);
      const phi = 1 - (TL * (1 - a)) / dt;
      const r = turbulentStep(w0, sw, TL, dK, dt, x1, x2);
      expect(rel(r.w, a * w0 + sw * Math.sqrt(1 - a * a) * x1)).toBeLessThan(1e-9);
      expect(rel(r.dz, TL * (1 - a) * w0 + c * x1 + d * x2 + phi * dK * dt)).toBeLessThan(1e-9);
    }
    // no turbulence: no step
    expect(turbulentStep(2, 0, 1, 0.3, 0.1, 1, 1)).toEqual({ dz: 0, w: 0 });
    // T_L ≪ Δt: v3.2's step, (dK/dz)·Δt + √(2K·Δt)·ξ, in mean and variance (within 5%)
    {
      const n = normals(48);
      const sw = 6;
      const TL = 0.001;
      const dK = 1.2;
      const dt = 0.1;
      const K = sw * sw * TL;
      let w = sw * n();
      let sum = 0;
      let sq = 0;
      const N = 200_000;
      for (let i = 0; i < N; i++) {
        const r = turbulentStep(w, sw, TL, dK, dt, n(), n());
        w = r.w;
        sum += r.dz;
        sq += r.dz * r.dz;
      }
      const mean = sum / N;
      expect(rel(mean, dK * dt)).toBeLessThan(0.05);
      expect(rel(sq / N - mean * mean, 2 * K * dt)).toBeLessThan(0.05);
    }
    // T_L ≫ Δt: the velocity keeps its direction, correlating step to step as e^(−Δt/T_L), with spread σ_w
    {
      const n = normals(49);
      const sw = 5;
      const TL = 2;
      const dt = 0.1;
      let w = sw * n();
      let sq = 0;
      let lag = 0;
      const N = 400_000;
      for (let i = 0; i < N; i++) {
        const r = turbulentStep(w, sw, TL, 0, dt, n(), n());
        sq += r.w * r.w;
        lag += r.w * w;
        w = r.w;
      }
      expect(rel(Math.sqrt(sq / N), sw)).toBeLessThan(0.05);
      expect(Math.abs(lag / sq - Math.exp(-dt / TL))).toBeLessThan(0.02);
    }
  });

  test("DEB-48: in DEB-45's steady wind paper moves vertically at about σ_w = 1.25·u* (not v3.2's √(2K/Δt)); a reflection at the ground reverses its turbulent velocity", () => {
    const h = 200;
    const S = storm({ zb: h });
    const s = { ...baseState({ vMax: 50, rMax: 5000, updraftMax: 30 }), center: { x: 0, z: 0 } }; // within 3·R_max everywhere
    const dt = 0.1;
    const beta = 0.22;
    const wind = (U10: number) => (x: Vec3) => ({ x: (x.x > 0 ? -1 : 1) * U10 * Math.pow(Math.max(x.y, 0.1) / 10, beta), y: 0, z: 0 });
    const ustar = (U10: number) => (0.4 * U10) / Math.log(10 / 0.3);
    const f = new DebrisField(481);
    f.aloftOn = true;
    const rng = createRng(481);
    const P: Piece[] = [];
    for (let i = 0; i < 600; i++) {
      const q = f.addLight("paper", { x: (rng() - 0.5) * 8, y: 60 + rng() * 40, z: 0 }, 10, 0)!;
      q.fall = 1;
      P.push(q);
    }
    let sq = 0;
    let n = 0;
    for (let k = 0; k < 100; k++) {
      const y0 = P.map((q) => q.pos.y);
      f.stepAloft(dt, S, s, "suburban", (k + 1) * dt, undefined, wind(40));
      P.forEach((q, i) => {
        const y = y0[i]!;
        if (y < 60 || y > 100) return;
        const v = (q.pos.y - y) / dt + terminalSpeed(q) * Math.sqrt(AIR_DENSITY / airDensity(y));
        sq += v * v;
        n++;
      });
    }
    const sigmaW = LIGHT.sigmaW * ustar(40);
    expect(n).toBeGreaterThan(20_000);
    expect(rel(Math.sqrt(sq / n), sigmaW)).toBeLessThan(0.15);
    // v3.2's model moved it five times faster
    const K80 = 0.4 * ustar(40) * 80 * (1 - 80 / h) ** 2;
    expect(Math.sqrt((2 * K80) / dt)).toBeGreaterThan(4 * sigmaW);
    // a piece driven down at the ground (u* above its falling speed): reflected, w′ reversed
    const g = new DebrisField(482);
    g.aloftOn = true;
    const q = g.addLight("paper", { x: 0, y: 2, z: 0 }, 10, 0)!;
    q.fall = 1;
    q.wTurb = -40;
    expect(ustar(20)).toBeGreaterThan(terminalSpeed(q));
    g.stepAloft(dt, S, s, "suburban", dt, undefined, wind(20));
    expect(q.pos.y).toBeGreaterThan(LIGHT.ride);
    expect(q.wTurb!).toBeGreaterThan(10);
    // with turbulence off, none
    const o = new DebrisField(483);
    o.aloftOn = true;
    o.dispersion = false;
    const r = o.addLight("paper", { x: 0, y: 50, z: 0 }, 10, 0)!;
    o.stepAloft(dt, S, s, "suburban", dt, undefined, wind(40));
    expect(r.wTurb).toBeUndefined();
  });
});
