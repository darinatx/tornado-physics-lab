import { describe, expect, test } from "vitest";
import { AIR_DENSITY, GRAVITY } from "../../src/config/atmosphere";
import { DEBRIS, DEBRIS_KINDS, SPAWN_TABLE, sheet } from "../../src/config/debris";
import type { DebrisKind } from "../../src/config/debris";
import { DebrisField } from "../../src/core/debris/field";
import { liftForce, restingForces, snag, stepPiece, terminalSpeed, wakeIfForced } from "../../src/core/debris/piece";
import type { Piece } from "../../src/core/debris/piece";
import { createRng } from "../../src/sim/rng";
import { baseState } from "../helpers";
import { exactHouse, median, rec as hrec } from "../houseHelpers";
import type { Part } from "../../src/config/buildings";
import { panelCenter } from "../../src/core/damage/layout";
import { PRESETS } from "../../src/config/presets";
import { createSim } from "../../src/sim/loop";
import { IMPACT } from "../../src/config/impacts";
import { overSlab } from "../../src/core/impact/envelope";
import { airDensity, windAloft, type AloftStorm } from "../../src/core/storm/aloft";
import { STORM_MOTION } from "../../src/core/storm/structure";
import { windAt } from "../../src/core/wind/windField";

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
