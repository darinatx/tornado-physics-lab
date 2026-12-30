import { describe, expect, test } from "vitest";
import * as THREE from "three";
import { AIR_DENSITY, GRAVITY } from "../../src/config/atmosphere";
import { condensationDeficit, funnelBottom, funnelRadius } from "../../src/core/wind/condensation";
import { EF_LOWER_MPH, efRating, mphToMs } from "../../src/core/wind/efScale";
import { pressureDeficit } from "../../src/core/wind/pressure";
import { dustEmission, dustTracerCount, HIDDEN_Y, surveyDust, TracerField } from "../../src/render/tracers";
import { RENDER } from "../../src/config/render";
import { windAt } from "../../src/core/wind/windField";
import { DOD_COLORS, HOUSE_COLORS, houseInstances, houseParts } from "../../src/render/houses";
import { rec as hrec } from "../houseHelpers";
import { DOOR } from "../../src/config/structure";
import { doorPanel } from "../../src/core/damage/layout";
import { toLocal } from "../../src/core/impact/envelope";
import { generateNeighborhood } from "../../src/sim/city";
import { debrisInstance } from "../../src/render/debris";
import { DEBRIS_COLORS, DEBRIS_KINDS } from "../../src/config/debris";
import { DebrisField } from "../../src/core/debris/field";
import { exactHouse, randomHouses } from "../houseHelpers";
import type { Piece } from "../../src/core/debris/piece";
import { Card } from "../card";
import { sharedTown } from "../towns";
import { computeArrowField, createArrowField } from "../../src/render/arrowField";
import { BELOW_EF0_COLOR, EF5_THRESHOLD_MS, EF_COLORS, arrowColor, arrowLength } from "../../src/render/arrowStyle";
import { interpolateTornado } from "../../src/render/interpolate";
import { createSim } from "../../src/sim/loop";
import { baseState } from "../helpers";

describe("Spec 06 — rendering", () => {
  test("REND-01: arrow colors follow EF bands", () => {
    for (let mph = 0; mph <= 260; mph += 0.5) {
      const ms = mphToMs(mph);
      const ef = efRating(ms);
      expect(arrowColor(ms)).toBe(ef === null ? BELOW_EF0_COLOR : EF_COLORS[ef]);
    }
    expect(arrowColor(mphToMs(EF_LOWER_MPH[3]))).toBe(EF_COLORS[3]);
  });

  test("REND-02: arrow length is linear in speed and capped", () => {
    const max = 22;
    expect(arrowLength(0, max)).toBe(0);
    expect(arrowLength(20, max)).toBeCloseTo(2 * arrowLength(10, max), 12);
    expect(arrowLength(EF5_THRESHOLD_MS, max)).toBeCloseTo(max, 12);
    expect(arrowLength(EF5_THRESHOLD_MS * 3, max)).toBe(max);
  });

  test("REND-03: interpolation is exact at the ends and linear between", () => {
    const prev = baseState({ center: { x: 0, z: 10 }, vMax: 40, rMax: 100 });
    const curr = baseState({ center: { x: 10, z: 30 }, vMax: 60, rMax: 200 });
    const a0 = interpolateTornado(prev, curr, 0);
    const a1 = interpolateTornado(prev, curr, 1);
    const mid = interpolateTornado(prev, curr, 0.25);
    expect([a0.center.x, a0.center.z, a0.vMax, a0.rMax]).toEqual([0, 10, 40, 100]);
    expect([a1.center.x, a1.center.z, a1.vMax, a1.rMax]).toEqual([10, 30, 60, 200]);
    expect([mid.center.x, mid.center.z, mid.vMax, mid.rMax]).toEqual([2.5, 15, 45, 125]);
  });

  test("REND-05: funnel radius solves Δp(r) = ρ·g·(H − z) and widens with height", () => {
    const H = 500;
    for (const s of [baseState(), baseState({ vMax: 80, rMax: 300 }), baseState({ vMax: 35, alpha: 0.9 })]) {
      let prev = 0;
      for (let z = 0; z <= H; z += 2) {
        const r = funnelRadius(z, s, H, 3 * s.rMax);
        expect(r).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = r;
        if (r > 0 && r < 3 * s.rMax) {
          const need = condensationDeficit(z, H);
          expect(Math.abs(pressureDeficit(r, s) - need) / need).toBeLessThan(0.001);
        }
      }
    }
  });

  test("REND-06: funnel bottom and touchdown follow the center deficit", () => {
    const H = 500;
    const rg = AIR_DENSITY * GRAVITY;
    const weak = baseState({ vMax: 35 });
    const strong = baseState({ vMax: 80 });
    const zb = funnelBottom(weak, H);
    expect(zb).toBeGreaterThan(0);
    expect(Math.abs(pressureDeficit(0, weak) - rg * (H - zb)) / pressureDeficit(0, weak)).toBeLessThan(1e-9);
    expect(funnelRadius(zb - 1, weak, H)).toBe(0);
    expect(funnelRadius(zb + 1, weak, H)).toBeGreaterThan(0);
    expect(pressureDeficit(0, strong)).toBeGreaterThanOrEqual(rg * H);
    expect(funnelBottom(strong, H)).toBe(0);
    expect(funnelRadius(0, strong, H)).toBeGreaterThan(0);
  });

  test("REND-07: tracers are deterministic and stay in bounds", () => {
    const s = baseState({ vMax: 70, velocity: { x: 12, z: 0 } });
    const H = 500;
    const a = new TracerField(2000, 5);
    const b = new TracerField(2000, 5);
    for (let i = 0; i < 600; i++) {
      const dt = i % 7 === 0 ? 0.2 : 1 / 60;
      a.update(dt, s, "open", H);
      b.update(dt, s, "open", H);
    }
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    let alive = 0;
    for (let i = 0; i < a.count; i++) {
      const y = a.positions[i * 3 + 1]!;
      if (y === HIDDEN_Y) continue;
      alive++;
      const r = Math.hypot(a.positions[i * 3]! - s.center.x, a.positions[i * 3 + 2]! - s.center.z);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThanOrEqual(0.8 * H);
      expect(r).toBeLessThanOrEqual(Math.max(4 * s.rMax, 1.5 * a.survey.radius) + 1e-6);
    }
    expect(alive).toBeGreaterThan(1000);
  });

  test("REND-12: dust lifts over the whole area above the threshold, densest where emission is", () => {
    // A wide tornado whose lifting area reaches well beyond 2·R_max.
    const s = baseState({ vMax: 70, rMax: 300, alpha: 0.6, velocity: { x: 15, z: 0 } });
    const ut = RENDER.dustLiftSpeed;
    const f = new TracerField(20000, 3);
    const spawns: { r: number; u: number }[] = [];
    for (let k = 0; k < 120; k++) {
      f.update(1e-3, s, "open", 500);
      for (let i = 0; i < f.count; i++) {
        if (!f.isAlive(i) || f.age[i] !== 0) continue; // spawned this update
        const x = f.positions[i * 3]!;
        const z = f.positions[i * 3 + 2]!;
        const w = windAt({ x, y: 3, z }, s, "open");
        spawns.push({ r: Math.hypot(x - s.center.x, z - s.center.z), u: Math.hypot(w.x, w.z) });
      }
    }
    expect(spawns.length).toBeGreaterThan(5000);
    for (const p of spawns) {
      expect(p.u).toBeGreaterThanOrEqual(ut);
      expect(p.r).toBeLessThanOrEqual(6 * s.rMax + 1e-6);
    }
    expect(spawns.some((p) => p.r > 3 * s.rMax)).toBe(true);
    // Spawn share per annulus ∝ ∫F dA over it.
    const edges = [0, 1.5, 3, 6].map((k) => k * s.rMax);
    const emissionIn = (r0: number, r1: number) => {
      let t = 0;
      for (let i = 0; i < 200; i++) {
        const r = r0 + ((i + 0.5) * (r1 - r0)) / 200;
        for (let d = 0; d < 72; d++) {
          const a = (d / 72) * 2 * Math.PI;
          const w = windAt({ x: r * Math.cos(a), y: 3, z: r * Math.sin(a) }, s, "open");
          t += dustEmission(Math.hypot(w.x, w.z), ut) * r * ((r1 - r0) / 200); // F·dA (∝ r·dr)
        }
      }
      return t;
    };
    const want = [0, 1, 2].map((j) => emissionIn(edges[j]!, edges[j + 1]!));
    const got = [0, 1, 2].map((j) => spawns.filter((p) => p.r >= edges[j]! && p.r < edges[j + 1]!).length);
    const wt = want.reduce((a, b) => a + b, 0);
    const gt = got.reduce((a, b) => a + b, 0);
    for (let j = 0; j < 3; j++) expect(Math.abs(got[j]! / gt - want[j]! / wt), `annulus ${j}`).toBeLessThan(0.03);
  });

  test("REND-13: the tracer count follows the total dust emission, within its limits", () => {
    const count = (o: Parameters<typeof baseState>[0]) => dustTracerCount(surveyDust(baseState(o), "open", RENDER.dustLiftSpeed).total);
    const typical = count({ vMax: 52, rMax: 300, alpha: 0.6, velocity: { x: 15, z: 0 } });
    expect(typical).toBeGreaterThan(7000);
    expect(typical).toBeLessThan(10500);
    expect(count({ vMax: 60, rMax: 300, alpha: 0.6, velocity: { x: 15, z: 0 } })).toBeGreaterThan(typical); // stronger
    expect(count({ vMax: 52, rMax: 400, alpha: 0.6, velocity: { x: 15, z: 0 } })).toBeGreaterThan(typical); // larger
    expect(count({ vMax: 128, rMax: 800, alpha: 0.5, velocity: { x: 30, z: 0 } })).toBe(RENDER.tracerCap);
    expect(count({ vMax: 15, rMax: 300, alpha: 0.6, velocity: { x: 5, z: 0 } })).toBe(0); // no dust lifts
    expect(count({ vMax: 20, rMax: 150, alpha: 0.6, velocity: { x: 10, z: 0 } })).toBe(RENDER.tracerMin);
    // In a field, tracers beyond the count retire as the tornado weakens.
    const f = new TracerField(RENDER.tracerCap, 4);
    const strong = baseState({ vMax: 70, rMax: 300, velocity: { x: 15, z: 0 } });
    for (let k = 0; k < 300; k++) f.update(1 / 30, strong, "open", 500);
    const before = f.target;
    const alive = () => Array.from({ length: f.count }, (_, i) => f.isAlive(i)).filter(Boolean).length;
    expect(alive()).toBeGreaterThan(0.5 * before);
    const weak = baseState({ vMax: 35, rMax: 300, velocity: { x: 10, z: 0 } });
    for (let k = 0; k < 30 * 30; k++) f.update(1 / 30, weak, "open", 500);
    expect(f.target).toBeLessThan(before);
    expect(alive()).toBeLessThanOrEqual(f.target);
  });

  test("REND-09: debris instances use the piece's size, orientation, position and color", () => {
    const f = new DebrisField(1);
    const b = exactHouse();
    f.spawnFrom(b, hrec("roofBay", 1, { x: 60, y: 0, z: 0 }, 2000));
    f.spawnFrom(b, hrec("siding", 2));
    f.spawnFrom(b, hrec("window", 0));
    for (const p of f.pieces) {
      const d = debrisInstance(p);
      const [L, W, T] = p.def.dims;
      expect(d.scale).toEqual([L, T, W]);
      expect(d.quaternion).toEqual(p.q);
      expect(d.position).toEqual([p.pos.x, p.pos.y, p.pos.z]);
      const expected = p.kind === "shingle" ? b.roofColor : p.kind === "siding" ? b.wallColor : p.color;
      expect(d.color).toBe(expected);
    }
    const small = f.pieces.find((p) => p.kind === "siding" || p.kind === "glass")!;
    const [L, W, T] = small.def.dims;
    const resting = { ...small, pos: { x: 1, y: T / 2, z: 2 }, resting: true };
    expect(debrisInstance(resting).position).toEqual([1, T / 2, 2]);
    const big = debrisInstance(resting, 3);
    expect(big.scale).toEqual([3 * L, 3 * T, 3 * W]);
    expect(big.position[1]).toBeCloseTo((3 * T) / 2, 12);
    // Full-size components are never enlarged.
    const roof = f.pieces.find((p) => p.kind === "roofPanel")!;
    expect(debrisInstance(roof, 3).scale).toEqual([roof.def.dims[0], roof.def.dims[2], roof.def.dims[1]]);
  });

  test("REND-08: houses show exactly their standing components", () => {
    const intact = exactHouse();
    const d0 = houseInstances(intact, true);
    expect(d0.panels.length).toBe(intact.panels.length);
    expect(d0.roof.length).toBe(intact.sections.length);
    expect(d0.panes.length).toBe(intact.panes.length);
    expect(d0.rafters.length).toBe(0);
    // A front and a back door on the slab, each clear of the windows, gone with the wall they are in.
    expect(d0.doors.length).toBe(2);
    for (const seed of [1, 2, 3])
      for (const h of generateNeighborhood(seed).buildings.slice(0, 200)) {
        const k = houseInstances(h, false);
        expect(k.doors.length).toBe(2);
        const [front, back] = k.doors.map((o) => toLocal(h, { x: o.p[0], y: 0, z: o.p[2] }));
        expect([front!.z < -h.depth / 2, back!.z > h.depth / 2]).toEqual([true, true]);
        for (const [door, lz] of [[front!, -1], [back!, 1]] as const) {
          expect(Math.abs(door.x)).toBeLessThan(h.width / 2 - DOOR.exterior.width / 2);
          for (const o of [...k.panes.filter((q) => q.p[1] < 2.4), ...(lz < 0 ? k.garage : [])]) {
            const l = toLocal(h, { x: o.p[0], y: 0, z: o.p[2] });
            if (Math.abs(l.z - door.z) < 0.05) expect(Math.abs(l.x - door.x)).toBeGreaterThan(o.s[0] / 2 + DOOR.exterior.width / 2);
          }
        }
        h.panels[doorPanel(h, 3)]!.failed = hrec("wallPanel", 0);
        expect(houseInstances(h, false).doors.length).toBe(1);
      }
    expect(d0.sills.length).toBe(0);
    expect(d0.bolts.length).toBe(0);
    expect(d0.panels[0]!.color).toBe(intact.wallColor); // DOD 0: no tint

    const b = exactHouse();
    b.siding[0]!.failed = hrec("siding", 0);
    b.sections[0]!.cover = hrec("roofCover", 0);
    b.sections[1]!.deck = hrec("roofDeck", 1);
    b.panels[2]!.failed = hrec("wallPanel", 2);
    b.bays[b.nx - 1]!.failed = hrec("roofBay", b.nx - 1);
    if (b.panes[0]) b.panes[0].failed = hrec("window", 0);
    b.dod = 7;
    const d = houseInstances(b, true);
    expect(d.panels.length).toBe(b.panels.length - 1);
    expect(d.sills.length).toBe(1);
    // Stripped siding and bare plywood show through the damage tint; intact surfaces are tinted.
    expect(d.panels.some((p) => p.color === HOUSE_COLORS.sheathing)).toBe(true);
    expect(d.panels.some((p) => p.color === DOD_COLORS[7])).toBe(true);
    expect(d.roof.some((r) => r.color === HOUSE_COLORS.plywood)).toBe(true);
    const goneSections = b.sections.filter((s) => s.deck || b.bays[s.col]!.failed).length;
    expect(d.roof.length).toBe(b.sections.length - goneSections);
    expect(d.rafters.length).toBe(2); // deck gone on one slope of a standing bay
    if (b.panes[0] && !b.panels[b.panes[0].panel]!.failed) expect(d.panes.some((p) => p.color === HOUSE_COLORS.brokenGlass)).toBe(true);
    expect(houseInstances(b, false).panels.some((p) => p.color === b.wallColor)).toBe(true);

    // Swept: bolts on the slab, no sills; shifted houses are offset but the slab is not.
    const s = exactHouse();
    s.panels.forEach((p, i) => (p.failed = hrec("wallPanel", i)));
    s.partitions.forEach((p, i) => (p.failed = hrec("partition", i)));
    s.coreRoom.failed = hrec("coreRoom");
    s.sweep.failed = hrec("sweep");
    const ds = houseInstances(s, true);
    expect(ds.bolts.length).toBe(8);
    expect(ds.sills.length).toBe(0);
    const sh = exactHouse();
    sh.shift = { x: 2, z: 0 };
    const dsh = houseInstances(sh, false);
    expect(dsh.slab[0]!.p[0]).toBeCloseTo(sh.x, 9);
    expect(dsh.panels[0]!.p[0] - houseInstances(exactHouse(), false).panels[0]!.p[0]).toBeCloseTo(2, 9);
  });

  test("REND-04: rendering computations never mutate sim state", () => {
    const sim = createSim();
    sim.advance(0.1);
    const f = sim.advance(0.1);
    expect(Object.isFrozen(f.curr) && Object.isFrozen(f.curr.tornado)).toBe(true);
    const before = JSON.stringify([f.prev, f.curr]);
    const s = interpolateTornado(f.prev.tornado, f.curr.tornado, f.alpha);
    const opts = { spacing: 50, range: 500, height: 10 };
    computeArrowField(s, f.curr.terrain, opts, createArrowField(opts));
    expect(JSON.stringify([f.prev, f.curr])).toBe(before);
  });

  test("REND-14: moving goes level along the ground (whatever the tilt), sideways and up, at height-scaled speed", async () => {
    const { flySpeed, flyStep, NO_KEYS, FLY_KEY_MAP } = await import("../../src/render/cameraFly");
    const { CAMERA } = await import("../../src/config/render");
    // Keys: W/S forward/back, A/D left/right, ↑/↓ (PageUp/PageDown) up/down.
    expect(FLY_KEY_MAP).toEqual({ KeyW: "forward", KeyS: "back", KeyA: "left", KeyD: "right", ArrowUp: "up", ArrowDown: "down", PageUp: "up", PageDown: "down" });
    const cam = { x: 0, y: 100, z: 0 };
    const tgt = { x: 300, y: 100, z: 400 }; // level, toward +x+z (3-4-5), 500 m away
    const dt = 0.1;
    const v = 1.2 * 100;
    const moved = (r: { camera: { x: number; y: number; z: number } }, from = cam) => ({ x: r.camera.x - from.x, y: r.camera.y - from.y, z: r.camera.z - from.z });
    const off = (r: { camera: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } }) => ({ x: r.target.x - r.camera.x, y: r.target.y - r.camera.y, z: r.target.z - r.camera.z });
    // W level: along the view; the orbit point keeps its offset.
    const w = flyStep({ ...NO_KEYS, forward: true }, dt, cam, tgt);
    expect(moved(w).x).toBeCloseTo(0.6 * v * dt, 9);
    expect(moved(w).z).toBeCloseTo(0.8 * v * dt, 9);
    expect(moved(w).y).toBeCloseTo(0, 9);
    expect(off(w).x).toBeCloseTo(300, 6);
    expect(off(w).z).toBeCloseTo(400, 6);
    // W tilted down 30°: still level, at full speed along the heading (+z).
    const down30 = { x: 0, y: 100 - 500 * Math.sin(Math.PI / 6), z: 500 * Math.cos(Math.PI / 6) };
    const wt = moved(flyStep({ ...NO_KEYS, forward: true }, dt, cam, down30));
    expect(wt.y).toBeCloseTo(0, 12);
    expect(wt.z).toBeCloseTo(v * dt, 9);
    expect(Math.abs(wt.x)).toBeLessThan(1e-9);
    // Tilted up too.
    const up30 = { x: 0, y: 100 + 500 * Math.sin(Math.PI / 6), z: 500 * Math.cos(Math.PI / 6) };
    expect(moved(flyStep({ ...NO_KEYS, forward: true }, dt, cam, up30)).y).toBeCloseTo(0, 12);
    // S: the opposite way.
    const s = moved(flyStep({ ...NO_KEYS, back: true }, dt, cam, down30));
    expect(s.z).toBeCloseTo(-wt.z, 9);
    expect(s.y).toBeCloseTo(0, 12);
    // D: sideways along the ground, to the right of the view (forward × up = (−0.8, 0.6)).
    const d = moved(flyStep({ ...NO_KEYS, right: true }, dt, cam, tgt));
    expect(d.x * 0.6 + d.z * 0.8).toBeCloseTo(0, 9);
    expect(-0.8 * d.x + 0.6 * d.z).toBeCloseTo(v * dt, 9);
    expect(d.y).toBeCloseTo(0, 9);
    // ↑: straight up.
    const e = moved(flyStep({ ...NO_KEYS, up: true }, dt, cam, tgt));
    expect(Math.abs(e.x) + Math.abs(e.z)).toBeLessThan(1e-12);
    expect(e.y).toBeCloseTo(v * dt, 9);
    // Combined keys keep the same speed; Shift is 4× faster.
    const wd = moved(flyStep({ ...NO_KEYS, forward: true, right: true, up: true }, dt, cam, tgt));
    expect(Math.hypot(wd.x, wd.y, wd.z)).toBeCloseTo(v * dt, 9);
    const fast = moved(flyStep({ ...NO_KEYS, forward: true, fast: true }, dt, cam, tgt));
    expect(Math.hypot(fast.x, fast.y, fast.z)).toBeCloseTo(4 * v * dt, 9);
    // Speed limits.
    expect(flySpeed(1, false)).toBe(CAMERA.flyMinSpeed);
    expect(flySpeed(5000, false)).toBe(CAMERA.flyMaxSpeed);
    // Low down and looking steeply down, W keeps the height; ↓ stops at eye height.
    const low = { x: 0, y: 2, z: 0 };
    const steep = { x: 0, y: 0, z: 1 }; // 63° down
    const into = flyStep({ ...NO_KEYS, forward: true }, 0.1, low, steep);
    expect(into.camera.y).toBeCloseTo(2, 12);
    expect(into.camera.z - low.z).toBeCloseTo(flySpeed(2, false) * 0.1, 9);
    const q = flyStep({ ...NO_KEYS, down: true, fast: true }, 1, low, { x: 10, y: 0, z: 0 });
    expect(q.camera.y).toBeCloseTo(CAMERA.minHeight, 9);
    // The orbit point never goes below the ground: looking down it lands where the view meets it.
    const ahead = flyStep({ ...NO_KEYS, forward: true }, dt, cam, down30);
    expect(ahead.target.y).toBeGreaterThanOrEqual(0);
    expect(ahead.target.y).toBeCloseTo(0, 6);
    const dir = { x: down30.x - cam.x, y: down30.y - cam.y, z: down30.z - cam.z };
    const nd = off(ahead);
    expect(Math.atan2(nd.y, Math.hypot(nd.x, nd.z))).toBeCloseTo(Math.atan2(dir.y, Math.hypot(dir.x, dir.z)), 9);
    // No keys: no move.
    const none = flyStep(NO_KEYS, dt, cam, tgt);
    expect(none.camera).toEqual(cam);
    expect(none.target).toEqual(tgt);
  });

  test("REND-15: turning moves only the look point, around the camera", async () => {
    const { lookStep, TURN_KEY_MAP } = await import("../../src/render/cameraFly");
    const { CAMERA } = await import("../../src/config/render");
    // Keys: ←/→ turn, Q/E tilt down/up.
    expect(TURN_KEY_MAP).toEqual({ ArrowLeft: "left", ArrowRight: "right", KeyE: "up", KeyQ: "down" });
    const cam = { x: 100, y: 20, z: -50 };
    const tgt = { x: 100, y: 20, z: 950 }; // level, looking along +z, 1 km away
    // Yaw left 90°: the view turns to +x (left of +z with y up), same distance, still level.
    const l = lookStep(cam, tgt, Math.PI / 2, 0);
    expect(l.x - cam.x).toBeCloseTo(1000, 6);
    expect(l.z - cam.z).toBeCloseTo(0, 6);
    expect(l.y).toBeCloseTo(20, 9);
    const fwd = { x: 0, z: 1 };
    const right = { x: -fwd.z, z: fwd.x }; // forward × up
    const r = lookStep(cam, tgt, -0.3, 0);
    expect((r.x - cam.x) * right.x + (r.z - cam.z) * right.z).toBeGreaterThan(0); // negative yaw turns right
    // Pitch up 30°: elevation 30°, same heading and distance.
    const u = lookStep(cam, tgt, 0, Math.PI / 6);
    expect(Math.atan2(u.y - cam.y, Math.hypot(u.x - cam.x, u.z - cam.z))).toBeCloseTo(Math.PI / 6, 9);
    expect(Math.hypot(u.x - cam.x, u.y - cam.y, u.z - cam.z)).toBeCloseTo(1000, 6);
    expect(u.x).toBeCloseTo(cam.x, 9);
    // Pitch limit.
    const up = lookStep(cam, tgt, 0, 3);
    expect(Math.atan2(up.y - cam.y, Math.hypot(up.x - cam.x, up.z - cam.z))).toBeCloseTo(CAMERA.maxPitch, 9);
    // Looking down: the point lands on the ground where the view meets it.
    const d = lookStep(cam, tgt, 0, -Math.PI / 4);
    expect(d.y).toBeCloseTo(0, 9);
    expect(d.z - cam.z).toBeCloseTo(20, 6); // 45° down from 20 m up
    // Yaw keeps pitch, and the camera itself never moves (lookStep returns only the point).
    const e = lookStep(cam, u, 1, 0);
    expect(Math.atan2(e.y - cam.y, Math.hypot(e.x - cam.x, e.z - cam.z))).toBeCloseTo(Math.PI / 6, 9);
  });
  test("REND-16: held camera keys never stick", async () => {
    const { keyEvent, NO_KEYS } = await import("../../src/render/cameraFly");
    const keys = { ...NO_KEYS };
    const turn = { left: false, right: false, up: false, down: false };
    const ev = (code: string, o: Partial<{ key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) => ({
      code, key: o.key ?? code, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...o,
    });
    // A key-up with ⌘ held, or while typing, still releases.
    expect(keyEvent(keys, turn, ev("KeyW"), true, false)).toBe(true);
    expect(keys.forward).toBe(true);
    keyEvent(keys, turn, ev("KeyW", { metaKey: true }), false, true);
    expect(keys.forward).toBe(false);
    // ⌘ pressed while flying and turning: everything released (macOS won't send the key-ups).
    keyEvent(keys, turn, ev("KeyS"), true, false);
    keyEvent(keys, turn, ev("ArrowLeft"), true, false);
    keyEvent(keys, turn, ev("MetaLeft", { key: "Meta", metaKey: true }), true, false);
    expect(keys.back).toBe(false);
    expect(turn.left).toBe(false);
    // Ctrl/Alt shortcuts too; key-downs while typing in a field are ignored.
    keyEvent(keys, turn, ev("KeyA"), true, false);
    keyEvent(keys, turn, ev("ArrowLeft"), true, false);
    expect(keys.left).toBe(true);
    expect(turn.left).toBe(true);
    keyEvent(keys, turn, ev("KeyC", { ctrlKey: true }), true, false);
    expect(keys.left).toBe(false);
    expect(turn.left).toBe(false);
    expect(keyEvent(keys, turn, ev("ArrowRight"), true, true)).toBe(false);
    expect(turn.right).toBe(false);
  });

  test("REND-16: camera keys work whatever has focus except a text field being typed in", async () => {
    const { isTyping } = await import("../../src/render/cameraFly");
    const el = (tagName: string, type = "", isContentEditable = false) => ({ tagName, type, isContentEditable });
    // The side panel's checkboxes, menus, buttons and sliders don't take the keys.
    expect(isTyping(null)).toBe(false);
    expect(isTyping(el("INPUT", "checkbox"))).toBe(false);
    expect(isTyping(el("INPUT", "range"))).toBe(false);
    expect(isTyping(el("INPUT", "button"))).toBe(false);
    expect(isTyping(el("SELECT"))).toBe(false);
    expect(isTyping(el("BUTTON"))).toBe(false);
    expect(isTyping(el("DIV"))).toBe(false);
    expect(isTyping(el("CANVAS"))).toBe(false);
    // Text and number fields do.
    expect(isTyping(el("INPUT", "text"))).toBe(true);
    expect(isTyping(el("INPUT", "number"))).toBe(true);
    expect(isTyping(el("INPUT", ""))).toBe(true); // no type = text
    expect(isTyping(el("TEXTAREA"))).toBe(true);
    expect(isTyping(el("DIV", "", true))).toBe(true);
  });

  test("REND-18: a new run never moves the camera", async () => {
    const { followDelta } = await import("../../src/render/cameraFly");
    // Following: the camera goes with the tornado's motion.
    expect(followDelta({ x: 10, z: 20 }, { x: 13, z: 24 }, false)).toEqual({ x: 3, z: 4 });
    // A new run: the tornado jumps to its new start; the camera stays put.
    expect(followDelta({ x: 1500, z: 200 }, { x: -2800, z: 40 }, true)).toEqual({ x: 0, z: 0 });
    // No previous frame: nothing to follow yet.
    expect(followDelta(null, { x: 5, z: 5 }, false)).toEqual({ x: 0, z: 0 });
  });
  test("REND-17: the camera starts over the town center, 100 m up, facing the spawn", async () => {
    const { startView } = await import("../../src/render/cameraFly");
    const town = { x: 0, z: 0 };
    const spawn = { x: -2800, z: 1200 };
    const v = startView(town, spawn, { x: 1, z: 0 }, 550);
    expect(v.camera).toEqual({ x: 0, y: 100, z: 0 });
    // Looking at the spawn's axis at 40% of the cloud base.
    expect(v.target).toEqual({ x: -2800, y: 0.4 * 550, z: 1200 });
    // A spawn on top of the town center: look along the heading instead.
    const on = startView(town, { x: 0.2, z: 0 }, { x: 0, z: 1 }, 500);
    expect(on.camera).toEqual({ x: 0, y: 100, z: 0 });
    expect(on.target.x).toBeCloseTo(0, 9);
    expect(on.target.z).toBeGreaterThan(100);
    // Follow starts off.
    const { DEFAULT_PANEL_STATE } = await import("../../src/ui/panelDefaults");
    expect(DEFAULT_PANEL_STATE.follow).toBe(false);
  });

  test("REND-17: a tornado that starts far from the world's middle or beside it is seen from down its path; every preset over the hand-made towns from the middle", async () => {
    const { startPoint, startView } = await import("../../src/render/cameraFly");
    const { PRESETS } = await import("../../src/config/presets");
    const { headingDir, pathLength } = await import("../../src/core/storm/path");
    const { defaultParams } = await import("../../src/sim/types");
    for (const p of PRESETS)
      for (const heading of [0, 60, 200]) {
        const [d, half] = [headingDir(heading), pathLength({ ...defaultParams(), ...p.params }) / 2];
        expect(startPoint({ x: -half * d.x, z: -half * d.z }, d), p.name).toEqual({ x: 0, z: 0 });
      }
    const d = headingDir(30);
    for (const spawn of [{ x: -9000, z: 4000 }, { x: 300, z: -200 }]) {
      const at = startPoint(spawn, d);
      expect(Math.hypot(at.x - spawn.x, at.z - spawn.z)).toBeCloseTo(2800, 6);
      // It comes toward the camera, which looks at it.
      expect((at.x - spawn.x) * d.x + (at.z - spawn.z) * d.z).toBeCloseTo(2800, 6);
      expect(startView(at, spawn, d, 500).target).toEqual({ x: spawn.x, y: 200, z: spawn.z });
    }
  });

  test("REND-19: turning follow on keeps the camera in place and turns it to the core", async () => {
    const { aimAtCore, turnToward, followDelta } = await import("../../src/render/cameraFly");
    const cam = { x: 0, y: 100, z: 0 };
    const core = { x: -1500, z: 2000 };
    // The look point: the core's center on the ground (the middle of the R_max ring), whatever
    // the camera height or cloud base; the camera isn't moved.
    expect(aimAtCore(cam, core, { x: 1, z: 0 })).toEqual({ x: -1500, y: 0, z: 2000 });
    expect(aimAtCore({ x: 0, y: 2, z: 0 }, core, { x: 1, z: 0 })).toEqual({ x: -1500, y: 0, z: 2000 });
    // On the axis: looks out along its current heading.
    const on = aimAtCore({ x: -1500, y: 50, z: 2000.5 }, core, { x: 0, z: 1 });
    expect(on.x).toBeCloseTo(-1500, 9);
    expect(on.z).toBeGreaterThan(2000.5);
    // The turn is eased over 0.6 s: it starts at the old view, ends on the core, never moves
    // the camera, and passes through in between (no snap).
    const from = { x: 50, y: 0, z: 0 }; // looking east along the ground, 50 m away
    const to = aimAtCore(cam, core, { x: 1, z: 0 });
    const dirOf = (p: { x: number; y: number; z: number }) => {
      const d = { x: p.x - cam.x, y: p.y - cam.y, z: p.z - cam.z };
      const l = Math.hypot(d.x, d.y, d.z);
      return { x: d.x / l, y: d.y / l, z: d.z / l };
    };
    const angle = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
      const u = dirOf(a), v = dirOf(b);
      return Math.acos(Math.min(1, u.x * v.x + u.y * v.y + u.z * v.z));
    };
    const total = angle(from, to);
    expect(angle(turnToward(cam, from, to, 0), from)).toBeLessThan(1e-6);
    expect(turnToward(cam, from, to, 0.6)).toEqual(to);
    expect(turnToward(cam, from, to, 1)).toEqual(to);
    const mid = turnToward(cam, from, to, 0.3);
    expect(angle(mid, from)).toBeGreaterThan(0.2 * total);
    expect(angle(mid, to)).toBeGreaterThan(0.2 * total);
    // Steady: each 0.06 s turns well under half of the whole turn.
    for (let t = 0; t < 0.6; t += 0.06) expect(angle(turnToward(cam, from, to, t), turnToward(cam, from, to, t + 0.06))).toBeLessThan(0.3 * total);
    // Then it moves with the tornado.
    expect(followDelta(core, { x: -1490, z: 2005 }, false)).toEqual({ x: 10, z: 5 });
  });

  test("REND-19: while following the camera keeps facing the core; turning or moving away ends follow", async () => {
    const { keepsFollow } = await import("../../src/render/cameraFly");
    // Inputs that keep the look point on the core keep following.
    expect(keepsFollow("height")).toBe(true);
    expect(keepsFollow("zoom")).toBe(true);
    // Inputs that aim or move the camera off it end following.
    expect(keepsFollow("move")).toBe(false);
    expect(keepsFollow("slide")).toBe(false);
    expect(keepsFollow("turn")).toBe(false);
  });
});

describe("Spec 06 v1.22 — suction-vortex tubes", () => {
  // An EF5-like core, fully multi-vortex, six vortices of different strengths.
  const vortexState = async (N = 6, orbit = 0.7) => {
    const { subvortexState } = await import("../../src/core/wind/subvortex");
    const s = baseState({ vMax: 78, rMax: 350, updraftMax: 40, velocity: { x: 12, z: -6 }, center: { x: 300, z: -200 } });
    const seed = { phase: 0.4, period: new Float64Array([0.8, 0.9, 1, 1.1, 1.2, 1.3]), strengthPhase: new Float64Array([0, 1, 2, 3, 4, 5]) };
    return { ...s, subvortices: subvortexState(s, N, orbit, seed)! };
  };
  const CB = 400;

  test("REND-20: each suction vortex's tube is where the parent's deficit plus its own reaches the condensation deficit", async () => {
    const { subvortexDeficit, subvortexTubeRadius, condensationDeficit: need } = await import("../../src/core/wind/condensation");
    const { MULTI_VORTEX } = await import("../../src/config/wind");
    const s = await vortexState();
    const sv = s.subvortices;
    // the main sim's funnel and the storm view's "inflow" funnel (near-ground swirl, lower base)
    let seen = 0;
    for (const [parent, H] of [[s, CB], [{ ...s, vMax: s.vMax * s.overshoot }, CB - 150]] as const) {
      for (let i = 0; i < sv.count; i++)
        for (let z = 0; z <= H; z += 2) {
          const r = subvortexTubeRadius(z, s, i, H, parent);
          const cap = MULTI_VORTEX.taperEnd * sv.coreRadius;
          expect(r).toBeGreaterThanOrEqual(0);
          expect(r).toBeLessThanOrEqual(cap);
          if (r === 0) expect(subvortexDeficit(i, 0, z, s, parent)).toBeLessThan(need(z, H));
          else if (r < cap) {
            seen++;
            expect(Math.abs(subvortexDeficit(i, r, z, s, parent) / need(z, H) - 1)).toBeLessThan(1e-9);
            expect(subvortexDeficit(i, r * 0.999, z, s, parent)).toBeGreaterThan(need(z, H));
            expect(subvortexDeficit(i, r * 1.001, z, s, parent)).toBeLessThan(need(z, H));
          } else expect(subvortexDeficit(i, cap, z, s, parent)).toBeGreaterThanOrEqual(need(z, H) * (1 - 1e-12));
        }
    }
    expect(seen).toBeGreaterThan(20);
    // a stronger vortex condenses lower
    const low = (i: number) => {
      let z = 0;
      while (z < CB && subvortexTubeRadius(z, s, i, CB) === 0) z += 1;
      return z;
    };
    const order = [...sv.strength.keys()].sort((a, b) => sv.strength[b]! - sv.strength[a]!);
    for (let k = 1; k < order.length; k++) expect(low(order[k]!)).toBeGreaterThanOrEqual(low(order[k - 1]!));
  });

  test("REND-20: the storm volume draws the tubes from that rule, round the vortices in its frame; none with multi-vortex mode off", async () => {
    const { subvortexTubeRadius, funnelRadius } = await import("../../src/core/wind/condensation");
    const { emptyTubes, tubeInputs, TUBE_LEVELS } = await import("../../src/render/storm/subvortexTubes");
    const { profileHeight } = await import("../../src/render/funnelAir");
    const s = await vortexState(4);
    const sv = s.subvortices;
    const heading = 0.9;
    const H = CB - 120;
    const parent = { ...s, vMax: s.vMax * s.overshoot };
    const out = tubeInputs(s, parent, H, 0, CB, heading, true, emptyTubes());
    expect(out.n).toBe(4);
    expect(out.core).toBeCloseTo(sv.coreRadius / 1000, 9);
    for (let i = 0; i < 4; i++) {
      // back from the storm frame (three.js's rotation about +Y; n = −z′)
      const e = out.sub[4 * i]!;
      const n = out.sub[4 * i + 1]!;
      const xr = e * 1000;
      const zr = -n * 1000;
      const x = xr * Math.cos(heading) - zr * Math.sin(heading);
      const z = xr * Math.sin(heading) + zr * Math.cos(heading);
      expect(Math.hypot(x - sv.x[i]!, z - sv.z[i]!)).toBeLessThan(1e-3);
      const want = (j: number) => {
        const zj = profileHeight(j, TUBE_LEVELS, 0, CB); // (v1.26, REND-29)
        return zj <= H ? subvortexTubeRadius(zj, s, i, H, parent) / 1000 : 0;
      };
      for (let j = 0; j < TUBE_LEVELS; j++) {
        // (v1.24, REND-22: the level just under the tube's tip carries its radius extrapolated to 0 there)
        if (want(j) === 0 && j + 1 < TUBE_LEVELS && want(j + 1) > 0) expect(out.radius[i * TUBE_LEVELS + j]).toBeLessThanOrEqual(0);
        else expect(out.radius[i * TUBE_LEVELS + j]).toBeCloseTo(want(j), 6);
      }
      expect(out.sub[4 * i + 2]).toBeGreaterThan(0); // a violent vortex raises dust
    }
    // multi-vortex off (no vortices, or m = 0): no tubes, and the funnel is v1.21's
    const off = { ...s, subvortices: undefined };
    const zero = { ...s, subvortices: { ...sv, weight: 0 } };
    for (const o of [off, zero]) {
      const none = tubeInputs(o, o, H, 0, CB, heading, true, emptyTubes());
      expect(none.n).toBe(0);
      expect([...none.radius].every((v) => v === 0)).toBe(true);
    }
    for (let z = 0; z <= CB; z += 5) expect(funnelRadius(z, zero, CB)).toBe(funnelRadius(z, off, CB));
    // v1.29: with the drawn funnel's reach, the tubes are drawn under its easing (centre and radius
    // at e of the rule's): where the parent alone condenses past a tube's outer edge, the tube stays
    // inside the drawn funnel
    const { tubeStretch } = await import("../../src/render/storm/subvortexTubes");
    const { flareRadius } = await import("../../src/render/funnelAir");
    const { condensationDeficit: need } = await import("../../src/core/wind/condensation");
    const { pressureDeficit } = await import("../../src/core/wind/pressure");
    const { MULTI_VORTEX } = await import("../../src/config/wind");
    const cap = 2 * s.rMax; // (room for a tube inside it: orbit + 4·r_c < cap)
    const eased = tubeInputs(s, parent, H, 0, CB, heading, true, emptyTubes(), cap);
    let inside = 0;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < TUBE_LEVELS; j++) {
        const zj = profileHeight(j, TUBE_LEVELS, 0, CB);
        if (zj > H) continue;
        const e = 1 / tubeStretch(zj, parent, H, cap);
        expect(eased.scale[j]!).toBeCloseTo(e, 6);
        const r = subvortexTubeRadius(zj, s, i, H, parent);
        const got = eased.radius[i * TUBE_LEVELS + j]!;
        if (!(r === 0 && got <= 0)) expect(got).toBeCloseTo((e * r) / 1000, 6);
        if (pressureDeficit(sv.orbitRadius + MULTI_VORTEX.taperEnd * sv.coreRadius, parent, zj) >= need(zj, H)) {
          inside++;
          expect(e * (sv.orbitRadius + r)).toBeLessThanOrEqual(flareRadius(funnelRadius(zj, parent, H), cap) + 1e-6);
        }
      }
    expect(inside).toBeGreaterThan(0);
  });

  test("REND-20: the plain view's tubes stand round the vortices at the rule's radius and orbit with them", async () => {
    const { createFunnel } = await import("../../src/render/funnel");
    const { subvortexTubeRadius } = await import("../../src/core/wind/condensation");
    const { interpolateSubvortices } = await import("../../src/render/interpolate");
    const { funnelAir, trailAngle } = await import("../../src/render/funnelAir");
    const f = createFunnel();
    const s = await vortexState(3);
    f.setInflow(3);
    f.update(s, CB, 10);
    // (v1.24: drawn from the inflow's air, REND-23, and trailing their feet, REND-25)
    const air = funnelAir(s, CB, 3);
    const tubes = f.tubes;
    let shown = 0;
    for (let i = 0; i < tubes.length; i++) {
      const m = tubes[i]!;
      if (i >= 3) {
        expect(m.visible).toBe(false);
        continue;
      }
      if (!m.visible) continue;
      shown++;
      const p = m.geometry.getAttribute("position");
      // a ring part-way up: centred on the vortex, at the tube's radius there
      const k = 6;
      let cx = 0;
      let cz = 0;
      for (let j = 0; j < 24; j++) {
        cx += p.getX(k * 25 + j) / 24;
        cz += p.getZ(k * 25 + j) / 24;
      }
      const y = p.getY(k * 25);
      const ta = trailAngle(s, y);
      const [x0, z0] = [s.subvortices.x[i]!, s.subvortices.z[i]!];
      expect(Math.hypot(cx - (s.center.x + x0 * Math.cos(ta) - z0 * Math.sin(ta)), cz - (s.center.z + x0 * Math.sin(ta) + z0 * Math.cos(ta)))).toBeLessThan(0.01);
      const r = Math.hypot(p.getX(k * 25) - cx, p.getZ(k * 25) - cz);
      expect(r).toBeCloseTo(Math.max(subvortexTubeRadius(y, s, i, air.level, air.parent), 0.3), 2);
    }
    expect(shown).toBeGreaterThan(0);
    // between steps the vortices turn smoothly: halfway, halfway round, their centres on the orbit
    const a = await vortexState(3, 0.7);
    const b = await vortexState(3, 0.8);
    const mid = interpolateSubvortices(a.subvortices, b.subvortices, 0.5);
    for (let i = 0; i < 3; i++) {
      expect(mid.angle[i]).toBeCloseTo((a.subvortices.angle[i]! + b.subvortices.angle[i]!) / 2, 12);
      expect(Math.hypot(mid.x[i]!, mid.z[i]!)).toBeCloseTo(mid.orbitRadius, 9);
    }
    // with multi-vortex mode off the tubes are hidden
    f.update({ ...s, subvortices: undefined }, CB, 11);
    expect(tubes.every((m) => !m.visible)).toBe(true);
  });
});

describe("Spec 06 v1.24 — the funnel's air, the debris cloud and trailing tubes", () => {
  const vortexState = async (N = 4, orbit = 0.7) => {
    const { subvortexState } = await import("../../src/core/wind/subvortex");
    const s = baseState({ vMax: 78, rMax: 350, updraftMax: 40, velocity: { x: 12, z: -6 }, center: { x: 300, z: -200 } });
    const seed = { phase: 0.4, period: new Float64Array([0.8, 0.9, 1, 1.1, 1.2, 1.3]), strengthPhase: new Float64Array([0, 1, 2, 3, 4, 5]) };
    return { ...s, subvortices: subvortexState(s, N, orbit, seed)! };
  };
  // where the profile, interpolated linearly between its levels as the shader does (v1.26: at
  // heights z0 + (z1 − z0)·(j/(n−1))², REND-29), first turns positive
  const zeroCrossing = (p: Float32Array, off: number, n: number, z0: number, z1: number) => {
    if (p[off]! > 0) return z0;
    for (let j = 0; j + 1 < n; j++) {
      const a = p[off + j]!;
      const b = p[off + j + 1]!;
      if (a <= 0 && b > 0) return z0 + (z1 - z0) * ((j + -a / (b - a)) / (n - 1)) ** 2;
    }
    return Infinity;
  };

  test("REND-22: the storm view's funnel profile puts the tip at its exact height, so it moves smoothly", async () => {
    const { funnelAir, stormFunnelProfile } = await import("../../src/render/funnelAir");
    const out = new Float32Array(24);
    let last = Infinity;
    // a tornado spinning up: the tip comes down a few metres at a time, never a level at once,
    // with the profile's heights from the ground (the tip between them) or from the tip itself
    for (let v = 18; v <= 40; v += 0.25) {
      const air = funnelAir(baseState({ vMax: v, rMax: 120 }), 700, 2);
      const tip = stormFunnelProfile(out, air, 0, 800, 160, true);
      expect(tip).toBeCloseTo(funnelBottom(air.parent, air.level), 9);
      if (tip > 0) {
        expect(Math.abs(zeroCrossing(out, 0, 24, 0, 800) - tip)).toBeLessThan(1);
        if (Number.isFinite(last)) expect(last - tip).toBeLessThan(15);
        stormFunnelProfile(out, air, tip, 800, 160, true);
        expect(Math.abs(zeroCrossing(out, 0, 24, tip, 800) - tip)).toBeLessThan(1);
      }
      last = tip;
    }
    expect(last).toBe(0); // and it reaches the ground
    // the tubes: each one's profile crosses zero at its own tip (found to the metre)
    const { subvortexTubeRadius } = await import("../../src/core/wind/condensation");
    const { emptyTubes, tubeInputs, TUBE_LEVELS } = await import("../../src/render/storm/subvortexTubes");
    const s = await vortexState(4);
    // (the swirl aloft under a 400 m level, where their tips stand above the ground)
    const air = { parent: s, level: 400 };
    const t = tubeInputs(s, air.parent, air.level, 0, 400, 0.9, true, emptyTubes());
    let checked = 0;
    for (let i = 0; i < 4; i++) {
      let z = 0;
      while (z < air.level && subvortexTubeRadius(z, s, i, air.level, air.parent) === 0) z += 0.25;
      if (z === 0 || z >= air.level) continue;
      checked++;
      expect(Math.abs(zeroCrossing(t.radius, i * TUBE_LEVELS, TUBE_LEVELS, 0, 400) - z)).toBeLessThan(1);
    }
    expect(checked).toBeGreaterThan(0);
  });

  test("REND-23: the funnel condenses at the inflow's level, min(H, 125·DPD), from the near-ground swirl", async () => {
    const { funnelAir, inflowLcl, stormFunnelProfile } = await import("../../src/render/funnelAir");
    const s = baseState({ vMax: 34, rMax: 110, overshoot: 1.3 });
    const H = 450;
    expect(inflowLcl(2)).toBe(250);
    const air = funnelAir(s, H, 2);
    expect(air.lcl).toBe(250);
    expect(air.level).toBe(H);
    expect({ ...air.parent, vMax: s.vMax }).toEqual(s);
    // the needed deficit, for the corner-flow swirl, falls from ρ·g·H_f at the ground to 0 at the base
    const corner = { ...s, vMax: s.vMax * 1.3 };
    let seen = 0;
    for (let z = 0; z < H; z += 10) {
      const r = funnelRadius(z, air.parent, air.level);
      if (!(r > 0) || !Number.isFinite(r)) continue;
      seen++;
      expect(pressureDeficit(r, corner) / (AIR_DENSITY * GRAVITY * 250 * (1 - z / H))).toBeCloseTo(1, 9);
    }
    expect(seen).toBeGreaterThan(20);
    // so the tip is where the ground's air condenses at H_f, scaled up the funnel
    const tip = funnelBottom(air.parent, air.level);
    expect(tip).toBeCloseTo(Math.max(0, H * (1 - pressureDeficit(0, corner) / (AIR_DENSITY * GRAVITY * 250))), 6);
    // moister inflow, lower tip; dry enough, the cloud base's level
    let prev = -1;
    for (const dpd of [0.5, 1, 1.5, 2, 2.5, 3, 4]) {
      const a = funnelAir(s, H, dpd);
      const tip = funnelBottom(a.parent, a.level);
      expect(tip).toBeGreaterThanOrEqual(prev);
      prev = tip;
    }
    // dry enough (H_f at the base): the v1.23 rule, the corner-flow swirl under H
    expect(funnelAir(s, H, H / 125).parent.vMax).toBeCloseTo(s.vMax * 1.3, 12);
    expect(funnelAir(s, H, 8).lcl).toBe(H);
    // the plain view draws it: its lowest ring at that tip, its top at the cloud base
    const { createFunnel } = await import("../../src/render/funnel");
    const f = createFunnel();
    f.setInflow(2);
    f.update(s, H, 5);
    const p = f.mesh.geometry.getAttribute("position");
    expect(p.getY(0)).toBeCloseTo(funnelBottom(air.parent, air.level), 3);
    expect(p.getY(p.count - 1)).toBeCloseTo(H, 3);
    // the storm view's funnel reaches up to the wall cloud's base whatever H_f is
    const { profileHeight } = await import("../../src/render/funnelAir");
    const out = new Float32Array(24);
    const wall = 700;
    stormFunnelProfile(out, funnelAir(s, wall, 1), 0, wall, 150, true);
    for (let j = 0; j < 24; j++) {
      const z = profileHeight(j, 24, 0, wall);
      if (z > 150) expect(out[j]).toBeGreaterThan(0);
    }
    expect(out[23]).toBeCloseTo(0.15, 6); // (v1.26, REND-28: at the wall cloud's reach at its base)
  });

  test("REND-24: the debris cloud's strength follows the peak ground wind over the lifting threshold", async () => {
    const { dustStrength, groundWindPeak } = await import("../../src/render/funnelAir");
    const terrain = "open" as const;
    const strength = (v: number) => {
      const s = baseState({ vMax: v, rMax: 120 });
      let u = 0;
      for (const k of [0.6, 0.8, 1])
        for (let d = 0; d < 8; d++) {
          const a = (d / 8) * 2 * Math.PI;
          const w = windAt({ x: s.center.x + k * 120 * Math.cos(a), y: 3, z: s.center.z + k * 120 * Math.sin(a) }, s, terrain);
          u = Math.max(u, Math.hypot(w.x, w.z));
        }
      expect(groundWindPeak(s, terrain)).toBeCloseTo(u, 9);
      // (v1.26) the vortex's own wind: its forward speed doesn't change it
      expect(groundWindPeak({ ...s, velocity: { x: 15, z: -4 } }, terrain)).toBeCloseTo(u, 9);
      return dustStrength(groundWindPeak(s, terrain));
    };
    expect(dustStrength(RENDER.dustLiftSpeed - 1)).toBe(0);
    expect(dustStrength(RENDER.dustLiftSpeed + RENDER.dustRamp / 2)).toBeCloseTo(0.5, 12);
    expect(dustStrength(200)).toBe(1);
    expect(strength(8)).toBe(0);
    expect(strength(13)).toBe(0); // (v1.26: an EF4 at 13 m/s raised a debris cloud with its forward speed)
    let prev = 0;
    for (const v of [25, 35, 45, 60]) {
      const k = strength(v);
      expect(k).toBeGreaterThanOrEqual(prev);
      prev = k;
    }
    expect(prev).toBeGreaterThan(0.5);
  });

  test("REND-25: each tube trails its foot by rot·Ω·z / W, in both views", async () => {
    const { subvortexState } = await import("../../src/core/wind/subvortex");
    const { trailAngle } = await import("../../src/render/funnelAir");
    const s = await vortexState(4, 0.7);
    const sv = s.subvortices;
    const seed = { phase: 0.4, period: new Float64Array([0.8, 0.9, 1, 1.1, 1.2, 1.3]), strengthPhase: new Float64Array([0, 1, 2, 3, 4, 5]) };
    // at height z, the tube is where its foot was z / W seconds ago (the updraft carried it up)
    const z = 300;
    const earlier = subvortexState(s, 4, 0.7 - sv.omega * (z / s.updraftMax), seed)!;
    const tw = trailAngle(s, z);
    for (let i = 0; i < 4; i++) {
      const x = sv.x[i]! * Math.cos(tw) - sv.z[i]! * Math.sin(tw);
      const zz = sv.x[i]! * Math.sin(tw) + sv.z[i]! * Math.cos(tw);
      expect(Math.hypot(x - earlier.x[i]!, zz - earlier.z[i]!)).toBeLessThan(1e-6);
    }
    expect(trailAngle({ ...s, rotation: -1 }, z)).toBeCloseTo(-tw, 12);
    // storm view: the foot turned by the twist (rad per km of height) is the world trail, in its frame
    const { emptyTubes, tubeInputs } = await import("../../src/render/storm/subvortexTubes");
    const heading = 0.9;
    const t = tubeInputs(s, { ...s, vMax: s.vMax * s.overshoot }, 250, 0, 400, heading, true, emptyTubes());
    const toStorm = (x: number, zz: number) => [(x * Math.cos(heading) + zz * Math.sin(heading)) / 1000, -(-x * Math.sin(heading) + zz * Math.cos(heading)) / 1000];
    const a = t.twist * (z / 1000);
    for (let i = 0; i < 4; i++) {
      const [e, n] = [t.sub[4 * i]!, t.sub[4 * i + 1]!];
      const want = toStorm(sv.x[i]! * Math.cos(tw) - sv.z[i]! * Math.sin(tw), sv.x[i]! * Math.sin(tw) + sv.z[i]! * Math.cos(tw));
      expect(Math.hypot(e * Math.cos(a) - n * Math.sin(a) - want[0]!, e * Math.sin(a) + n * Math.cos(a) - want[1]!)).toBeLessThan(1e-6);
    }
    // the plain view: each ring of a tube is centred on the trailing position at its height; a dust
    // whirl stands at each raising vortex's foot
    const { createFunnel } = await import("../../src/render/funnel");
    const f = createFunnel();
    f.setInflow(3);
    f.update(s, 400, 10);
    const tubes = f.tubes;
    let shown = 0;
    for (let i = 0; i < 4; i++) {
      const m = tubes[i]!;
      if (!m.visible) continue;
      shown++;
      const p = m.geometry.getAttribute("position");
      for (const k of [3, 9]) {
        let cx = 0;
        let cz = 0;
        for (let j = 0; j < 24; j++) {
          cx += p.getX(k * 25 + j) / 24;
          cz += p.getZ(k * 25 + j) / 24;
        }
        const ta = trailAngle(s, p.getY(k * 25));
        const wx = s.center.x + sv.x[i]! * Math.cos(ta) - sv.z[i]! * Math.sin(ta);
        const wz = s.center.z + sv.x[i]! * Math.sin(ta) + sv.z[i]! * Math.cos(ta);
        expect(Math.hypot(cx - wx, cz - wz)).toBeLessThan(0.01);
      }
    }
    expect(shown).toBeGreaterThan(0);
    const whirls = f.whirls;
    for (let i = 0; i < 4; i++) {
      expect(whirls[i]!.visible).toBe(true); // a violent tornado's vortices all raise dust
      const p = whirls[i]!.geometry.getAttribute("position");
      let cx = 0;
      let cz = 0;
      for (let j = 0; j < 16; j++) {
        cx += p.getX(j) / 16;
        cz += p.getZ(j) / 16;
      }
      expect(Math.hypot(cx - (s.center.x + sv.x[i]!), cz - (s.center.z + sv.z[i]!))).toBeLessThan(0.01);
    }
    for (let i = 4; i < whirls.length; i++) expect(whirls[i]!.visible).toBe(false);
  });
});

describe("Spec 06 v1.25 — smooth between the sim's frames", () => {
  // a tornado spinning up (2 m/s per s) and moving at 15 m/s, as the worker posts it
  const frame = (t: number) => {
    const s = baseState({ vMax: 20 + 2 * t, center: { x: 15 * t, z: 0 } });
    return { tornado: s, time: t };
  };
  const post = (t: number, step = 1 / 120) => ({ prev: frame(t - step), curr: frame(t), alpha: 1 });

  test("REND-26: a suction vortex dead in either frame takes the living frame's angle (v1.27)", async () => {
    const { interpolateSubvortices } = await import("../../src/render/interpolate");
    const { subvortexState: st, seedSubvortices } = await import("../../src/core/wind/subvortex");
    const { createRng } = await import("../../src/core/math/rng");
    const b0 = baseState({ vMax: 60, rMax: 400, updraftMax: 30 });
    const seed = seedSubvortices(createRng(5));
    let checked = 0;
    for (let theta = 0; theta < 60; theta += 0.05) {
      const a = st(b0, 5, theta, seed)!;
      const b = st(b0, 5, theta + 0.05, seed)!;
      const mid = interpolateSubvortices(a, b, 0.4);
      for (let i = 0; i < 5; i++) {
        const deadA = !(a.strength[i]! > 0);
        const deadB = !(b.strength[i]! > 0);
        if (deadA && !deadB) expect(mid.angle[i]).toBe(b.angle[i]);
        else if (deadB && !deadA) expect(mid.angle[i]).toBe(a.angle[i]);
        else if (!deadA && !deadB) expect(mid.angle[i]).toBeCloseTo(a.angle[i]! + 0.4 * (b.angle[i]! - a.angle[i]!), 12);
        if (deadA !== deadB) checked++;
        expect(mid.x[i]).toBeCloseTo(mid.orbitRadius * Math.cos(mid.angle[i]!), 9);
        expect(mid.strength[i]).toBeCloseTo(a.strength[i]! + 0.4 * (b.strength[i]! - a.strength[i]!), 12);
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  test("REND-26: between the worker's frames the drawn tornado moves at every draw, without jumps, and lags at most one interval", async () => {
    const { createDisplaySmoother } = await import("../../src/render/displaySmoother");
    const sm = createDisplaySmoother();
    // frames every 50–90 ms of real time, 133 ms of sim time each; draws every 16.7 ms
    const gaps = [0.05, 0.09, 0.06, 0.07, 0.05, 0.08];
    let tSim = 1;
    let nextPost = 0;
    let k = 0;
    let f = post(tSim);
    let last: { time: number; v: number } | null = null;
    let maxStep = 0;
    let draws = 0;
    for (let now = 0; now < 3; now += 1 / 60) {
      if (now >= nextPost) {
        tSim += 0.1333;
        f = post(tSim);
        nextPost += gaps[k++ % gaps.length]!;
      }
      const shown = sm.show(f.prev, f.curr, f.alpha, now);
      expect(shown.time).toBeLessThanOrEqual(f.curr.time + 1e-9);
      if (now > 0.5) {
        draws++;
        expect(shown.time).toBeGreaterThan(last!.time); // it moves at every draw
        expect(f.curr.time - shown.time).toBeLessThan(2.5 * 0.1333); // ~1.5 frames behind
        maxStep = Math.max(maxStep, shown.tornado.vMax - last!.v);
        // the state matches the drawn time (the frames are a straight ramp)
        expect(shown.tornado.vMax).toBeCloseTo(20 + 2 * shown.time, 9);
        expect(shown.tornado.center.x).toBeCloseTo(15 * shown.time, 9);
      }
      last = { time: shown.time, v: shown.tornado.vMax };
    }
    expect(draws).toBeGreaterThan(100);
    // a jump would be a whole frame's change (0.27 m/s); smooth draws are a fraction of it
    expect(maxStep).toBeLessThan(0.5 * 2 * 0.1333);

    // a reset (time going back) or a long jump shows the new frame at once
    const r = post(0.2);
    expect(sm.show(r.prev, r.curr, r.alpha, 3.1).time).toBeCloseTo(0.2, 12);
    const j = post(5);
    expect(sm.show(j.prev, j.curr, j.alpha, 3.12).time).toBeCloseTo(5, 12);

    // a frame at every draw: those frames' states (interpolated within their steps), ~1.5 draws behind
    const sm2 = createDisplaySmoother();
    for (let i = 0; i < 120; i++) {
      const now = i / 60;
      const t = 1 + i / 60;
      const g = { prev: frame(t - 1 / 120), curr: frame(t), alpha: 0.4 };
      const shown = sm2.show(g.prev, g.curr, g.alpha, now);
      const exact = t - 0.6 / 120;
      if (i > 10) {
        expect(shown.time).toBeLessThanOrEqual(exact + 1e-9);
        expect(exact - shown.time).toBeLessThan(2.5 / 60);
        expect(shown.tornado.vMax).toBeCloseTo(20 + 2 * shown.time, 9);
      }
    }
  });
});

describe("Spec 06 v1.28 — steady playback", () => {
  const frame = (t: number) => ({ tornado: baseState({ vMax: 20 + 2 * t, center: { x: 15 * t, z: 0 } }), time: t });
  const post = (t: number) => ({ prev: frame(t - 1 / 120), curr: frame(t), alpha: 1 });

  test("REND-26: with frames 11–165 ms apart carrying uneven sim time, each draw steps 0.6–1.4 of the rate, never stalls, lags under 2.5 of the largest gap (v1.28)", async () => {
    const { createDisplaySmoother } = await import("../../src/render/displaySmoother");
    const { createRng } = await import("../../src/core/math/rng");
    for (const speed of [1, 4]) {
      const rng = createRng(17 + speed);
      const sm = createDisplaySmoother();
      // the worker: advances by the real time since its last post × speed (±20 %), posts 11–165 ms apart
      let tSim = 1;
      let lastPost = 0;
      let nextPost = 0;
      let f = post(tSim);
      let last: { time: number; now: number } | null = null;
      let draws = 0;
      let worstLo = Infinity;
      let worstHi = 0;
      let worstLag = 0;
      const gapsSeen: number[] = [];
      for (let now = 0; now < 12; now += (1 / 60) * (0.9 + 0.2 * rng())) {
        if (now >= nextPost) {
          tSim += (now - lastPost) * speed * (0.8 + 0.4 * rng());
          gapsSeen.push(now - lastPost);
          lastPost = now;
          f = post(tSim);
          // mostly 20–60 ms, now and then a long one
          const r = rng();
          nextPost = now + (r < 0.1 ? 0.11 + 0.055 * rng() : r < 0.2 ? 0.011 : 0.02 + 0.04 * rng());
        }
        const shown = sm.show(f.prev, f.curr, f.alpha, now);
        expect(shown.time).toBeLessThanOrEqual(f.curr.time + 1e-9);
        expect(shown.tornado.vMax).toBeCloseTo(20 + 2 * shown.time, 9);
        if (now > 2 && last) {
          draws++;
          const ratio = (shown.time - last.time) / (speed * (now - last.now));
          worstLo = Math.min(worstLo, ratio);
          worstHi = Math.max(worstHi, ratio);
          const recent = Math.max(...gapsSeen.slice(-120));
          worstLag = Math.max(worstLag, (f.curr.time - shown.time) / (speed * recent));
        }
        last = { time: shown.time, now };
      }
      expect(draws).toBeGreaterThan(500);
      expect(worstLo).toBeGreaterThan(0.6);
      expect(worstHi).toBeLessThan(1.4);
      expect(worstLag).toBeLessThan(2.5);
    }
  });
});

describe("Spec 06 v1.28 — what the vortices and the dust show", () => {
  test("REND-20: a tube's edge is as soft as the funnel's, so a tube inside the funnel never covers more than it; a dead vortex draws nothing past the funnel (v1.28)", async () => {
    const { funnelCover, tubeCover } = await import("../../src/render/funnelAir");
    const { createRng } = await import("../../src/core/math/rng");
    const rng = createRng(3);
    // any tube inside the funnel (orbit + rk ≤ r), any point, any roughening: no more cover than the funnel's
    for (let k = 0; k < 20000; k++) {
      const r = 50 + 400 * rng();
      const orbit = r * rng();
      const rk = (r - orbit) * rng();
      const rough = 0.97 + 0.06 * rng();
      const ang = 2 * Math.PI * rng();
      const d = 1.3 * r * rng();
      const px = d * Math.cos(ang);
      const pz = d * Math.sin(ang);
      const dk = Math.hypot(px - orbit, pz);
      expect(tubeCover(dk, rk, r, rough, orbit)).toBeLessThanOrEqual(funnelCover(d, r, rough) + 1e-12);
    }
    // under the funnel's tip (r = 0) it is v1.26's edge: full inside 0.85 of its radius
    expect(tubeCover(0.8 * 40, 40, 0)).toBe(1);
    expect(tubeCover(40, 40, 0)).toBe(0);
    expect(tubeCover(0.925 * 40, 40, 0)).toBeCloseTo(0.5, 9);
    // a tube standing apart from the funnel keeps its own edge: full inside 0.85 of its radius,
    // however wide the funnel is at that height
    for (const r of [60, 207, 400]) {
      expect(tubeCover(0.8 * 30, 30, r, 1, r + 60)).toBe(1);
      expect(tubeCover(0.925 * 30, 30, r, 1, r + 60)).toBeCloseTo(0.5, 9);
      expect(funnelCover(r + 60, r)).toBe(0);
    }
    // a living tube pushing past a wide funnel's edge covers more than the funnel there
    const bulge = { orbit: 280, rk: 60, r: 300 };
    expect(tubeCover(330 - bulge.orbit, bulge.rk, bulge.r, 1, bulge.orbit)).toBeGreaterThan(funnelCover(330, bulge.r) + 0.05);
    // the real tubes: a dead vortex's lies inside the drawn funnel at every height, a living one may not
    const { subvortexState: st } = await import("../../src/core/wind/subvortex");
    const { tubeInputs, emptyTubes, lowestTubeTip, TUBE_LEVELS } = await import("../../src/render/storm/subvortexTubes");
    const { stormFunnelProfile } = await import("../../src/render/funnelAir");
    const b0 = baseState({ vMax: 78, rMax: 350, updraftMax: 40, alpha: 0.6, inflowRatio: 0.5 });
    const seed = { phase: 0.4, period: new Float64Array(6).fill(1), strengthPhase: new Float64Array(6).fill(Math.PI / 2) };
    const sv = st(b0, 5, 0, seed)!;
    const strength = Float64Array.from(sv.strength);
    strength[2] = 0;
    const s = { ...b0, subvortices: { ...sv, strength } };
    const H = 400;
    const cap = 2 * b0.rMax;
    const tips: number[] = [];
    const z0 = Math.min(lowestTubeTip(s, H, b0, tips), H - 1);
    const fun = new Float32Array(TUBE_LEVELS);
    stormFunnelProfile(fun, { parent: b0, level: H, lcl: H }, z0, H, cap, true);
    const t = tubeInputs(s, b0, H, z0, H, 0, true, emptyTubes(), cap, tips);
    const orbit = sv.orbitRadius;
    let checked = 0;
    for (let k = 0; k < TUBE_LEVELS; k++) {
      const rk = t.radius[2 * TUBE_LEVELS + k]! * 1000;
      const r = fun[k]! * 1000;
      if (rk > 0 && r > 0) {
        checked++;
        expect(orbit * t.scale[k]! + rk).toBeLessThanOrEqual(r * (1 + 1e-6) + 1e-3);
      }
    }
    expect(checked).toBeGreaterThan(5);
    // a vortex's tube lowers as it strengthens and draws back up as it decays
    const { tubeTip } = await import("../../src/render/storm/subvortexTubes");
    let prevTip = Infinity;
    let fell = false;
    for (const a of [0, 0.3, 0.5, 0.7, 0.85, 1]) {
      const st2 = Float64Array.from(sv.strength);
      st2[1] = a;
      const tip = tubeTip({ ...b0, subvortices: { ...sv, strength: st2 } }, 1, H, b0);
      expect(tip).toBeLessThanOrEqual(prevTip);
      if (tip < prevTip - 1) fell = true;
      prevTip = tip;
    }
    expect(fell).toBe(true);
  });

  test("REND-31: the ground dust layer is the saltation flux of the scouring wind, from its table to within 0.1, thinning out by 3.2·R_max (v1.28)", async () => {
    const { dustFlux, groundDustTable, groundDustAt } = await import("../../src/render/funnelAir");
    const { RENDER: RC } = await import("../../src/config/render");
    const ut = RC.dustLiftSpeed;
    expect(dustFlux(0)).toBe(0);
    expect(dustFlux(ut)).toBe(0);
    expect(dustFlux(ut + 1e-6)).toBeGreaterThan(0);
    expect(dustFlux(50)).toBeGreaterThanOrEqual(0.5); // half its density by 50 m/s
    expect(dustFlux(ut + RC.dustRamp)).toBeCloseTo(1, 12);
    expect(dustFlux(90)).toBe(1);
    for (let u = 0; u < 80; u += 0.5) expect(dustFlux(u + 0.5)).toBeGreaterThanOrEqual(dustFlux(u));
    // F(u) = u·(u² − u_t²), relative to full strength's
    const F = (u: number) => u * (u * u - ut * ut);
    expect(dustFlux(40)).toBeCloseTo(F(40) / F(ut + RC.dustRamp), 12);
    // the table, in a storm frame turned 0.7 rad, for a moving EF5-like tornado
    const s = baseState({ vMax: 78, rMax: 350, updraftMax: 40, velocity: { x: 12, z: -12 } });
    const { radii, bearings, reach, fadeStart, fadeEnd } = RC.groundDust;
    const table = groundDustTable(s, "open", 0.7, new Float32Array(radii * bearings));
    const c = Math.cos(0.7);
    const sn = Math.sin(0.7);
    const { createRng } = await import("../../src/core/math/rng");
    const rng = createRng(9);
    let worst = 0;
    let scouring = 0;
    for (let k = 0; k < 4000; k++) {
      const r = fadeEnd * 1.1 * s.rMax * Math.sqrt(rng());
      const a = 2 * Math.PI * rng();
      const x = r * Math.cos(a);
      const z = r * Math.sin(a);
      const w = windAt({ x: s.center.x + x, y: 3, z: s.center.z + z }, s, "open");
      const u = Math.hypot(w.x, w.z);
      const got = groundDustAt(x * c + z * sn, x * sn - z * c, s.rMax, table);
      expect(got).toBeGreaterThanOrEqual(0);
      expect(got).toBeLessThanOrEqual(1);
      if (r <= fadeStart * s.rMax) {
        worst = Math.max(worst, Math.abs(got - dustFlux(u)));
        if (u >= 50) {
          scouring++;
          expect(got).toBeGreaterThanOrEqual(0.4);
        }
      } else if (r >= fadeEnd * s.rMax) expect(got).toBe(0);
      else expect(got).toBeLessThanOrEqual(dustFlux(u) + 0.1);
    }
    expect(worst).toBeLessThan(0.1);
    expect(scouring).toBeGreaterThan(200);
    // the table reaches reach·R_max: its outer ring is read there
    expect(reach).toBeGreaterThan(fadeStart);
  });
});

describe("Spec 06 v1.26 — a clean descent", () => {
  test("REND-27: the debris column rises with the dust's strength, meeting the funnel's tip at full strength", async () => {
    const { debrisTop } = await import("../../src/render/funnelAir");
    const R = 110;
    const top = 1200;
    for (const tip of [0, 71, 300, 600, 1150]) {
      const meet = Math.min(Math.max(tip + 80, R), 0.9 * top);
      expect(debrisTop(R, tip, top, 0)).toBeCloseTo(0.12 * R, 9);
      expect(debrisTop(R, tip, top, 1)).toBeCloseTo(meet, 9);
      for (let k = 0; k <= 1; k += 0.05) expect(debrisTop(R, tip, top, k)).toBeCloseTo(0.12 * R + (meet - 0.12 * R) * k, 9);
    }
    // a violent tornado on the ground: its debris cloud stands about the core's width high
    expect(debrisTop(390, 0, top, 1)).toBeCloseTo(390, 9);
    // v1.27: a vortex's whirl is the ramp for the wind on its outer edge × its strength: none dead
    {
      const { vortexDust: vd, dustStrength } = await import("../../src/render/funnelAir");
      const { subvortexState: st } = await import("../../src/core/wind/subvortex");
      const { MULTI_VORTEX: MV } = await import("../../src/config/wind");
      const b0 = baseState({ vMax: 60, rMax: 350, updraftMax: 30 });
      const seed = { phase: 0.4, period: new Float64Array([0.8, 0.9, 1, 1.1, 1.2, 1.3]), strengthPhase: new Float64Array([0, 1, 2, 3, 4, 5]) };
      const sv0 = st(b0, 4, 0.7, seed)!;
      for (const a of [0, 0.3, 0.5, 1]) {
        const strength = Float64Array.from(sv0.strength);
        strength[1] = a;
        const sa = { ...b0, subvortices: { ...sv0, strength } };
        expect(vd(sa, 1)).toBeCloseTo(a * dustStrength(b0.vMax * (1 - MV.share * sv0.weight * (1 - a))), 12);
      }
    }
    // each suction vortex's dust whirl: no higher than that rule for its own strength, nor than 80 m
    // into its tube (v1.30; v1.26's 30 m)
    const { funnelAir, vortexDust } = await import("../../src/render/funnelAir");
    const { emptyTubes, tubeInputs, tubeTip } = await import("../../src/render/storm/subvortexTubes");
    const { subvortexState } = await import("../../src/core/wind/subvortex");
    for (const v of [30, 45, 78]) {
      const b0 = baseState({ vMax: v, rMax: 350, updraftMax: 40, velocity: { x: 12, z: -6 }, center: { x: 300, z: -200 } });
      const seed = { phase: 0.4, period: new Float64Array([0.8, 0.9, 1, 1.1, 1.2, 1.3]), strengthPhase: new Float64Array([0, 1, 2, 3, 4, 5]) };
      const s = { ...b0, subvortices: subvortexState(b0, 4, 0.7, seed)! };
      const air = funnelAir(s, 700, 2);
      const t = tubeInputs(s, air.parent, 700, 0, 700, 0.9, true, emptyTubes());
      const tipP = funnelBottom(air.parent, 700);
      for (let i = 0; i < 4; i++) {
        const want = Math.min(tubeTip(s, i, 700, air.parent) + 80, debrisTop(s.rMax, tipP, 700, vortexDust(s, i)));
        expect(t.sub[4 * i + 3]! * 1000).toBeCloseTo(want, 3);
      }
    }
  });

  test("REND-28: the funnel flares smoothly into the wall cloud, r_c / √(1 + (r_c / r_cap)²), and ends at its base", async () => {
    const { flareRadius, funnelAir, funnelFlare, profileHeight, stormFunnelProfile } = await import("../../src/render/funnelAir");
    const cap = 400;
    expect(flareRadius(0, cap)).toBe(0);
    expect(flareRadius(Infinity, cap)).toBe(cap);
    for (let rc = 1; rc <= 200; rc += 1) expect(flareRadius(rc, cap) / rc).toBeGreaterThan(0.89);
    for (let rc = 1; rc < 1e6; rc *= 1.3) expect(flareRadius(rc, cap)).toBeLessThan(cap);
    // a wide tornado's funnel: steadily wider all the way up to H, never a straight section, the
    // wall cloud's reach at and above H
    const H = 700;
    const air = funnelAir(baseState({ vMax: 33, rMax: 330, overshoot: 1.2 }), H, 2);
    const tip = funnelBottom(air.parent, air.level);
    expect(tip).toBeGreaterThan(20);
    expect(tip).toBeLessThan(200);
    let prev = 0;
    for (let z = Math.ceil(tip) + 1; z < H - 5; z += 2) {
      const r = funnelFlare(z, air, cap);
      expect(r).toBeCloseTo(flareRadius(funnelRadius(z, air.parent, air.level), cap), 9);
      expect(r).toBeGreaterThan(prev);
      prev = r;
    }
    expect(funnelFlare(H, air, cap)).toBe(cap);
    expect(funnelFlare(tip - 1, air, cap)).toBe(0);
    // the storm view's profile grows toward that rule, in km, up to H (REND-71; the shader carries it on inside the wall
    // cloud to the storm's base)
    const out = new Float32Array(24);
    stormFunnelProfile(out, air, tip, H, cap, true);
    for (let j = 1; j < 24; j++) expect(out[j]).toBeCloseTo(funnelFlare(profileHeight(j, 24, tip, H), air, cap) / 1000, 6);
    expect(out[23]).toBeCloseTo(cap / 1000, 6);
    // the plain view's funnel: the same rule at its rings
    const { createFunnel } = await import("../../src/render/funnel");
    const f = createFunnel();
    f.setInflow(2);
    const s = baseState({ vMax: 33, rMax: 330, overshoot: 1.2 });
    f.update(s, H, 5);
    const p = f.mesh.geometry.getAttribute("position");
    const na = 73; // ring size: the lathe's 72 angles + 1, 64 rings
    expect(p.count).toBe(64 * na);
    let checked = 0;
    for (let k = 1; k < 64; k++) {
      // a ring's radius: half its width across (its sway moves its centre)
      const y = p.getY(k * na);
      let xMin = Infinity;
      let xMax = -Infinity;
      for (let j = 0; j < na; j++) {
        xMin = Math.min(xMin, p.getX(k * na + j));
        xMax = Math.max(xMax, p.getX(k * na + j));
      }
      if (y >= H - 1) continue;
      checked++;
      expect((xMax - xMin) / 2).toBeCloseTo(Math.max(funnelFlare(y, air, 1.6 * 330), 0.5), 3);
    }
    expect(checked).toBeGreaterThan(10);
  });

  test("REND-29: the profile's heights follow the tip, so the drawn funnel lowers smoothly", async () => {
    const { funnelAir, funnelFlare, profileAt, profileHeight, stormFunnelProfile } = await import("../../src/render/funnelAir");
    expect(profileHeight(0, 24, 120, 800)).toBe(120);
    expect(profileHeight(23, 24, 120, 800)).toBe(800);
    expect(profileHeight(12, 24, 120, 800)).toBeCloseTo(120 + 680 * (12 / 23) ** 2, 9);
    // an EF4-sized tornado spinning up under a wall cloud at 700 m: the drawn radius (read as the
    // shader reads it) is the rule's at every height, and it changes per step as the rule does
    const H = 700;
    const z1 = H;
    const cap = 450;
    const out = new Float32Array(24);
    let prevDrawn: number[] | null = null;
    let prevTrue: number[] | null = null;
    let worst = 0;
    let steps = 0;
    for (let v = 8; v <= 45; v += 0.1) {
      const air = funnelAir(baseState({ vMax: v, rMax: 330, overshoot: 1.2 }), H, 2);
      const tip = funnelBottom(air.parent, air.level);
      if (tip > H - 10) {
        prevDrawn = prevTrue = null;
        continue;
      }
      stormFunnelProfile(out, air, tip, z1, cap, true);
      const drawn: number[] = [];
      const truth: number[] = [];
      for (let h = 0; h <= z1; h += 4) {
        drawn.push(Math.max(profileAt(out, 0, 24, tip, z1, h) * 1000, 0));
        truth.push(funnelFlare(h, air, cap));
      }
      for (let k = 0; k < drawn.length; k++) worst = Math.max(worst, Math.abs(drawn[k]! - truth[k]!));
      if (prevDrawn && prevTrue) {
        steps++;
        for (let k = 0; k < drawn.length; k++) expect(Math.abs(drawn[k]! - prevDrawn[k]!)).toBeLessThanOrEqual(Math.abs(truth[k]! - prevTrue[k]!) + 0.01 * cap);
      }
      prevDrawn = drawn;
      prevTrue = truth;
    }
    expect(steps).toBeGreaterThan(200);
    expect(worst).toBeLessThan(0.03 * cap);
  });
});

describe("Spec 06 v1.29 — the tubes under the funnel's easing", () => {
  test("REND-20: a tube is drawn at e of the rule's centre and radius, so a full-strength EF4 vortex's tube reaches the ground where its condensation does (v1.29)", async () => {
    const { subvortexState: st } = await import("../../src/core/wind/subvortex");
    const { subvortexCondenses, subvortexTubeRadius, funnelRadius } = await import("../../src/core/wind/condensation");
    const { tubeInputs, emptyTubes, lowestTubeTip, tubeTip, tubeStretch, TUBE_LEVELS } = await import("../../src/render/storm/subvortexTubes");
    const { funnelAir, flareRadius, profileHeight } = await import("../../src/render/funnelAir");
    // the EF4 preset under the storm view's wall cloud (700 m, the inflow at DPD 2), its vortices at
    // 0.8 of full strength (a life's peak), the funnel's reach 1.3·R_max as the storm view's
    const b0 = baseState({ vMax: 52, rMax: 300, updraftMax: 30 });
    const seed = { phase: 0.4, period: new Float64Array(6).fill(1), strengthPhase: new Float64Array(6).fill(Math.PI / 2) };
    const sv0 = st(b0, 5, 0, seed)!;
    const s = { ...b0, subvortices: { ...sv0, strength: new Float64Array(sv0.strength.length).fill(0.8) } };
    const air = funnelAir(s, 700, 2);
    const H = air.level;
    const cap = 1.3 * s.rMax;
    const tips: number[] = [];
    const z0 = Math.min(funnelBottom(air.parent, H), lowestTubeTip(s, H, air.parent, tips), H - 1);
    const t = tubeInputs(s, air.parent, H, z0, H, 0.7, true, emptyTubes(), cap, tips);
    const sv = s.subvortices;
    let touched = 0;
    for (let i = 0; i < sv.count; i++) {
      // its condensation reaches the ground; the drawn tube does too (v1.26's stretch lifted it)
      expect(subvortexCondenses(0, s, i, H, air.parent)).toBe(true);
      expect(subvortexCondenses(0, s, i, H, air.parent, tubeStretch(0, air.parent, H, cap))).toBe(false);
      expect(tubeTip(s, i, H, air.parent)).toBe(0);
      expect(t.radius[i * TUBE_LEVELS]!).toBeGreaterThan(0);
      touched++;
      // at every height: centre and radius at e of the rule's, e the funnel's own easing there
      for (let j = 0; j < TUBE_LEVELS; j++) {
        const zj = profileHeight(j, TUBE_LEVELS, z0, H);
        const rc = funnelRadius(zj, air.parent, H);
        const e = rc > 0 ? flareRadius(rc, cap) / rc : 1;
        expect(t.scale[j]!).toBeCloseTo(e, 6);
        expect(t.radius[i * TUBE_LEVELS + j]!).toBeCloseTo((e * subvortexTubeRadius(zj, s, i, H, air.parent)) / 1000, 6);
      }
    }
    expect(touched).toBe(sv.count);
    // the funnel is eased at the ground here (drawn 10-20 % narrower), so this is the case that matters
    expect(t.scale[0]!).toBeLessThan(0.92);
  });
});

describe("Spec 06 v1.30 — the vortices' dust at their place, on top of the column", () => {
  test("REND-27: a vortex's dust whirl stands at its own place, 80 m into a grounded tube, and adds to the debris column (v1.30)", async () => {
    const { subvortexState: st } = await import("../../src/core/wind/subvortex");
    const { tubeInputs, emptyTubes, lowestTubeTip, tubeTip } = await import("../../src/render/storm/subvortexTubes");
    const { funnelAir, debrisTop, vortexDust } = await import("../../src/render/funnelAir");
    const { bakeTorDensFrag } = await import("../../src/render/storm/shaders");
    // the EF4 preset under the storm view's wall cloud, its vortices at 0.8 (v1.29's case: the
    // tubes reach the ground, the funnel eased there)
    const b0 = baseState({ vMax: 52, rMax: 300, updraftMax: 30 });
    const seed = { phase: 0.4, period: new Float64Array(6).fill(1), strengthPhase: new Float64Array(6).fill(Math.PI / 2) };
    const sv0 = st(b0, 5, 0, seed)!;
    const s = { ...b0, subvortices: { ...sv0, strength: new Float64Array(sv0.strength.length).fill(0.8) } };
    const air = funnelAir(s, 700, 2);
    const H = air.level;
    const cap = 1.3 * s.rMax;
    const tips: number[] = [];
    const z0 = Math.min(funnelBottom(air.parent, H), lowestTubeTip(s, H, air.parent, tips), H - 1);
    const heading = 0.7;
    const t = tubeInputs(s, air.parent, H, z0, H, heading, true, emptyTubes(), cap, tips);
    expect(t.scale[0]!).toBeLessThan(0.92);
    const sv = s.subvortices;
    const tipP = funnelBottom(air.parent, H);
    for (let i = 0; i < sv.count; i++) {
      expect(tubeTip(s, i, H, air.parent)).toBe(0);
      const k = vortexDust(s, i);
      expect(k).toBeGreaterThan(0);
      // a grounded tube's whirl: 80 m high (the column's own rule allows more at this strength),
      // not v1.26's 30 m
      expect(debrisTop(s.rMax, tipP, H, k)).toBeGreaterThan(80);
      expect(t.sub[4 * i + 3]! * 1000).toBeCloseTo(80, 3); // (Float32)
      // at the vortex's own place in the storm frame (the sim's distance from the axis, not eased)
      const c = Math.cos(heading);
      const sn = Math.sin(heading);
      const e = (sv.x[i]! * c + sv.z[i]! * sn) / 1000;
      const n = -(-sv.x[i]! * sn + sv.z[i]! * c) / 1000;
      expect(t.sub[4 * i]!).toBeCloseTo(e, 6);
      expect(t.sub[4 * i + 1]!).toBeCloseTo(n, 6);
      expect(Math.hypot(e, n) * 1000).toBeCloseTo(sv.orbitRadius, 3);
    }
    // the shader: the tube under the funnel's easing, its whirl at the vortex's own place, and the
    // whirl's debris added to the column's (v1.28's max hid it inside the column)
    expect(bakeTorDensFrag).toContain("vec2 ck = sk.xy * eH;");
    expect(bakeTorDensFrag).toContain("float dw = length(relT - sk.xy);");
    expect(bakeTorDensFrag).toMatch(/dust \+= sk\.z \* /);
    expect(bakeTorDensFrag).not.toMatch(/dust = max\(dust, sk\.z/);
  });
});

describe("Spec 06 v1.31 — debris aloft", () => {
  test("REND-21: lofted debris is drawn at any height: each aloft piece by the same box mapping, in the main scene's depth (so the cloud in front hides it); the layer is rewritten when the pool steps, and pieces carried off the map are no longer drawn", async () => {
    const { createAloftLayer } = await import("../../src/render/debris");
    const f = new DebrisField(9);
    f.aloftOn = true;
    for (let k = 0; k < 4; k++) f.spawnFrom(exactHouse(), hrec("roofCover", k, { x: 1, y: 0, z: 0 }, 1000));
    for (const [i, p] of f.pieces.entries()) {
      p.pos = { x: 100 * i, y: 3000 + 10 * i, z: -50 * i };
      f.loft(p);
    }
    f.pieces.length = 0;
    const L = createAloftLayer(16);
    L.sync(f.aloft, 1, 1);
    expect(L.mesh.count).toBe(f.aloft.length);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    f.aloft.forEach((p, i) => {
      L.mesh.getMatrixAt(i, m);
      pos.setFromMatrixPosition(m);
      const d = debrisInstance(p, 1);
      expect(pos.toArray()).toEqual(d.position.map((v) => Math.fround(v)));
    });
    // drawn as solid, depth-tested boxes like the flying debris (the storm volume reads that depth)
    const mat = L.mesh.material as THREE.Material;
    expect(mat.depthTest).toBe(true);
    expect(mat.transparent).toBe(false);
    // not rewritten until the pool steps again; then the moved pieces, without the ones gone
    const first = L.writes;
    f.aloft[0]!.pos.x += 50;
    L.sync(f.aloft, 1, 1);
    expect(L.writes).toBe(first);
    f.aloft.splice(1, 2);
    L.sync(f.aloft, 2, 1);
    expect(L.writes).toBe(first + 1);
    expect(L.mesh.count).toBe(f.aloft.length);
    L.mesh.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(f.aloft[0]!.pos.x, 3);
  });
});

describe("Spec 06 v1.32 — paper and insulation drawn", () => {
  test("REND-21: paper and insulation are off-white and pink; the aloft boxes leave them to their puffs (v1.33, REND-32)", async () => {
    const { createAloftLayer } = await import("../../src/render/debris");
    const { ALOFT, LIGHT } = await import("../../src/config/debris");
    const f = new DebrisField(9);
    f.aloftOn = true;
    const paper = f.addLight("paper", { x: 10, y: 40, z: 5 }, 100, 0)!;
    const tuft = f.addLight("insulation", { x: -10, y: 60, z: 5 }, 100, 0)!;
    expect(debrisInstance(paper, 1).color).toBe(DEBRIS_COLORS.paper);
    expect(debrisInstance(tuft, 1).color).toBe(DEBRIS_COLORS.insulation);
    // v1.33: the boxes draw the heavy pieces aloft only; paper and insulation are puffs (REND-32)
    const L = createAloftLayer(ALOFT.cap);
    L.sync(f.lightBorn, 1, 1);
    expect(L.mesh.count).toBe(0);
    expect(LIGHT.cap).toBeGreaterThan(0);
  });
});

describe("Spec 06 v1.33 — paper and insulation as puffs", () => {
  const setup = async () => {
    const P = await import("../../src/render/lightPuffs");
    const { PUFF } = await import("../../src/config/render");
    const { catchArea } = await import("../../src/core/debris/wet");
    return { ...P, PUFF, catchArea };
  };

  test("REND-32: a puff's spread is Taylor's diffusion, σ = √(2·K·age) held to 2–60 m and to (y − 8 m)/3, so no particle is drawn below 8 m", async () => {
    const { puffSigma, puffParticle, PUFF } = await setup();
    expect(PUFF.particles).toBe(16);
    expect(puffSigma(0, 500)).toBe(PUFF.sigmaMin);
    expect(puffSigma(10, 500)).toBeCloseTo(Math.sqrt(2 * PUFF.K * 10), 9);
    expect(puffSigma(1000, 500)).toBe(PUFF.sigmaMax);
    expect(puffSigma(1000, PUFF.floor + 12)).toBeCloseTo(12 / PUFF.gMax, 9);
    expect(puffSigma(1000, PUFF.floor)).toBe(0);
    expect(puffSigma(1000, 3)).toBe(0);
    for (const y of [3, PUFF.floor, PUFF.floor + 1, 20, 60, 400]) {
      for (let seed = 0; seed < 300; seed++) {
        for (let j = 0; j < PUFF.particles; j++) {
          const q = puffParticle({ x: 5, y, z: -7 }, 1000, seed, j);
          if (y <= PUFF.floor) expect(q).toEqual([5, y, -7]); // drawn at its place
          else expect(q[1]).toBeGreaterThanOrEqual(PUFF.floor - 1e-9);
        }
      }
    }
  });

  test("REND-32: one particle sits at the tracer and 15 at seeded unit-Gaussian offsets cut off at 3, the same every frame", async () => {
    const { puffDraws, PUFF } = await setup();
    expect(puffDraws(123, 0).g).toEqual([0, 0, 0]);
    expect(puffDraws(123, 5)).toEqual(puffDraws(123, 5));
    expect(puffDraws(123, 5).g).not.toEqual(puffDraws(124, 5).g);
    const sum = [0, 0, 0];
    const sq = [0, 0, 0];
    let k = 0;
    let nrm = 0;
    for (let seed = 0; seed < 4000; seed++) {
      for (let j = 1; j < PUFF.particles; j++) {
        const { g, normal } = puffDraws(seed * 7919, j);
        expect(Math.hypot(...g)).toBeLessThanOrEqual(PUFF.gMax + 1e-12);
        expect(Math.hypot(...normal)).toBeCloseTo(1, 9);
        nrm += normal[1];
        for (let a = 0; a < 3; a++) {
          sum[a]! += g[a]!;
          sq[a]! += g[a]! ** 2;
        }
        k++;
      }
    }
    for (let a = 0; a < 3; a++) {
      expect(Math.abs(sum[a]! / k)).toBeLessThan(0.02);
      expect(sq[a]! / k).toBeGreaterThan(0.95); // 1, less the little the cut-off takes
      expect(sq[a]! / k).toBeLessThan(1.02);
    }
    expect(Math.abs(nrm / k)).toBeLessThan(0.02); // faces turned every way
  });

  test("REND-32: each particle is a dot max(s₁, 1.5 CSS px) across, kept with probability min(1, n·s₁²/s²): the dots cover what the objects would", async () => {
    const { puffDot, puffDraws, PUFF } = await setup();
    const min = PUFF.minDotCss * 2; // a pixel ratio of 2
    // near: one object is larger than a dot, drawn at its size and always kept
    expect(puffDot(10, 125, min)).toEqual({ size: 10, keep: 1 });
    // farther: a smallest dot, kept while the objects cover more than it
    expect(puffDot(0.5, 125, min)).toEqual({ size: min, keep: 1 });
    // far: the dots' expected cover is the objects'
    for (const [s1, n] of [
      [0.05, 125],
      [0.01, 6250],
      [0.002, 6250],
    ] as const) {
      const d = puffDot(s1, n, min);
      expect(d.size).toBe(min);
      expect(d.keep).toBeLessThan(1);
      expect(d.keep * d.size ** 2).toBeCloseTo(n * s1 * s1, 12);
      let kept = 0;
      const M = 40000;
      for (let i = 0; i < M; i++) if (puffDraws(i, i % PUFF.particles).keepU < d.keep) kept++;
      expect(Math.abs(kept / M - d.keep)).toBeLessThan(0.01);
    }
  });

  test("REND-32: the layer draws paper and insulation only, from 11 numbers per tracer: its last and new places, when it was torn off, its count per particle, object size, kind and seed; heavy pieces aloft stay boxes", async () => {
    const { createLightPuffLayer, catchArea, PUFF } = await setup();
    const { createAloftLayer } = await import("../../src/render/debris");
    const f = new DebrisField(9);
    f.aloftOn = true;
    for (let k = 0; k < 2; k++) f.spawnFrom(exactHouse(), hrec("roofCover", k, { x: 1, y: 0, z: 0 }, 1000));
    for (const p of f.pieces) {
      p.pos = { x: 0, y: 900, z: 0 };
      f.loft(p);
    }
    const paper = f.addLight("paper", { x: 10, y: 40, z: 5 }, 2000, 3)!;
    const tuft = f.addLight("insulation", { x: -10, y: 60, z: 5 }, 100000, 4)!;
    const all = [...f.aloft, ...f.lightBorn];
    const L = createLightPuffLayer(64);
    L.sync(all, 1, 2, 10);
    expect(L.count).toBe(2);
    expect(L.geometry.instanceCount).toBe(2);
    expect(L.geometry.getAttribute("position").count).toBe(PUFF.particles);
    const cur = L.geometry.getAttribute("aCur").array as Float32Array;
    const prev = L.geometry.getAttribute("aPrev").array as Float32Array;
    const info = L.geometry.getAttribute("aInfo").array as Float32Array;
    [paper, tuft].forEach((p, i) => {
      expect([...cur.slice(4 * i, 4 * i + 4)]).toEqual([p.pos.x, p.pos.y, p.pos.z, p.bornAt].map(Math.fround));
      expect([...prev.slice(3 * i, 3 * i + 3)]).toEqual([p.pos.x, p.pos.y, p.pos.z].map(Math.fround)); // new: no motion
      expect(info[4 * i]).toBeCloseTo(p.represents / PUFF.particles, 3);
      expect(info[4 * i + 1]).toBeCloseTo(Math.sqrt(catchArea(p)) * 2, 6); // times the enlargement
      expect(info[4 * i + 2]).toBe(i);
      expect(Number.isInteger(info[4 * i + 3])).toBe(true);
      expect(info[4 * i + 3]).toBeLessThan(2 ** 24);
    });
    expect(info[3]).not.toBe(info[7]);
    // heavy pieces aloft are drawn by the boxes, paper and insulation not
    const B = createAloftLayer(64);
    B.sync(all, 1, 1);
    expect(B.mesh.count).toBe(f.aloft.length);
    // depth-tested, depth-written, opaque, fogged, one draw
    const mat = L.points.material as THREE.ShaderMaterial;
    expect(mat.depthTest).toBe(true);
    expect(mat.depthWrite).toBe(true);
    expect(mat.transparent).toBe(false);
    expect(mat.fog).toBe(true);
    expect(L.points.frustumCulled).toBe(false);
  });

  test("REND-32: a tracer moves smoothly from where it is drawn to its new place over the pool's step; not rewritten until the pool steps", async () => {
    const { createLightPuffLayer } = await setup();
    const { ALOFT } = await import("../../src/config/debris");
    const f = new DebrisField(9);
    f.aloftOn = true;
    const p = f.addLight("paper", { x: 0, y: 100, z: 0 }, 2000, 0)!;
    const L = createLightPuffLayer(8);
    L.sync([p], 1, 1, 1.0);
    expect(L.centreAt(0, 1.05)).toEqual([0, 100, 0]);
    const w = L.writes;
    L.sync([p], 1, 1, 1.05);
    expect(L.writes).toBe(w);
    p.pos = { x: 10, y: 100, z: 0 };
    L.sync([p], 2, 1, 1.1);
    expect(L.writes).toBe(w + 1);
    expect(L.centreAt(0, 1.1)[0]).toBeCloseTo(0, 5);
    expect(L.centreAt(0, 1.1 + ALOFT.stepS / 2)[0]).toBeCloseTo(5, 4);
    // a step arriving halfway: it starts from where it is drawn, no jump
    const before = L.centreAt(0, 1.15);
    p.pos = { x: 20, y: 100, z: 0 };
    L.sync([p], 3, 1, 1.15);
    const after = L.centreAt(0, 1.15);
    for (let a = 0; a < 3; a++) expect(after[a]).toBeCloseTo(before[a]!, 4);
    expect(L.centreAt(0, 1.15 + ALOFT.stepS)[0]).toBeCloseTo(20, 4);
    // time going back (a restart): drawn at its place
    L.update(0.2, new THREE.PerspectiveCamera(), 900, 1);
    L.sync([p], 1, 1, 0.2);
    expect(L.centreAt(0, 0.2)).toEqual([20, 100, 0]);
  });

  test("REND-32: dots are lit as the boxes are (Lambert: sky light and sun) and sized for the drawing buffer", async () => {
    const { createLightPuffLayer, PUFF_VERTEX, PUFF_FRAGMENT, PUFF } = await setup();
    const { SCENE_LIGHTS } = await import("../../src/config/render");
    const L = createLightPuffLayer(8);
    const u = (L.points.material as THREE.ShaderMaterial).uniforms;
    const sky = new THREE.Color(SCENE_LIGHTS.sky).multiplyScalar(SCENE_LIGHTS.hemi);
    expect((u.uSky!.value as THREE.Color).toArray()).toEqual(sky.toArray());
    const sun = new THREE.Color(SCENE_LIGHTS.sun).multiplyScalar(SCENE_LIGHTS.sunIntensity);
    expect((u.uSun!.value as THREE.Color).toArray()).toEqual(sun.toArray());
    const dir = new THREE.Vector3(...SCENE_LIGHTS.sunPos).normalize();
    expect((u.uSunDir!.value as THREE.Vector3).distanceTo(dir)).toBeLessThan(1e-9);
    expect((u.uPaper!.value as THREE.Color).toArray()).toEqual(new THREE.Color(DEBRIS_COLORS.paper).toArray());
    expect((u.uTuft!.value as THREE.Color).toArray()).toEqual(new THREE.Color(DEBRIS_COLORS.insulation).toArray());
    const cam = new THREE.PerspectiveCamera(50, 1.5, 1, 30000);
    cam.updateProjectionMatrix();
    L.update(3, cam, 1200, 2);
    expect(u.uFocal!.value).toBeCloseTo(600 / Math.tan((25 * Math.PI) / 180), 6);
    expect(u.uMinDot!.value).toBe(PUFF.minDotCss * 2);
    expect(u.uTime!.value).toBe(3);
    // the shader's constants and hash are the tested ones
    for (const c of ["747796405u", "2891336453u", "277803737u", "0.3183098861837907"]) expect(PUFF_VERTEX).toContain(c);
    // depth written as the rest of the scene's is (logarithmic), so they're hidden only by what's in front
    expect(PUFF_VERTEX).toContain("#include <logdepthbuf_vertex>");
    expect(PUFF_FRAGMENT).toContain("#include <logdepthbuf_fragment>");
  });
});


describe("Spec 06 v1.34 — the debris field drawn incrementally", () => {
  test("REND-33: debris at rest is appended block by block, only what is new is uploaded, hidden pieces shrink to nothing in place, and what the sim has dropped to make room stays drawn", async () => {
    const { createSettledLayer } = await import("../../src/render/debris");
    const f = new DebrisField(33);
    for (let k = 0; f.pieces.length < 60; k++) f.spawnFrom(exactHouse(), hrec("roofCover", k % 8, { x: 1, y: 0, z: 0 }, 1000));
    const all = f.pieces.slice(0, 60);
    // (All in one square of the ground.)
    all.forEach((p, i) => (p.pos = { x: 3 * i, y: 0, z: 200 - 2 * i }));
    const L = createSettledLayer(40, 8);
    type Layer = typeof L;
    const counts = () => L.blocks.map((b) => b.count);
    /** What the renderer is about to upload of each block: slots [first, how many]. */
    const waiting = (a: (b: THREE.InstancedMesh) => THREE.InstancedBufferAttribute = (b) => b.instanceMatrix) => L.blocks.map((b) => a(b).updateRanges.map((r) => [r.start / a(b).itemSize, r.count / a(b).itemSize]));
    // (What WebGLRenderer does once it has.)
    const upload = () => L.blocks.forEach((b) => [b.instanceMatrix, b.instanceColor!].forEach((a) => a.clearUpdateRanges()));
    const shown = (layer: Layer) => {
      const m = new THREE.Matrix4();
      const at = new THREE.Vector3();
      return layer.blocks.flatMap((b) =>
        Array.from({ length: b.count }, (_, k) => k).flatMap((k) => {
          b.getMatrixAt(k, m);
          if (at.setFromMatrixScale(m).length() === 0) return [];
          // (Out of view with its block only if it is out of view itself.)
          for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) expect(b.boundingSphere!.distanceToPoint(at.set(x, y, z).applyMatrix4(m))).toBeLessThan(1e-3);
          return [[...m.elements, ...b.instanceColor!.array.slice(3 * k, 3 * k + 3)].join()];
        }),
      );
    };
    const afresh = (list: readonly Piece[], enlarge = 1) => {
      const one = createSettledLayer(1000, 1000);
      one.sync(list, enlarge, 0, []);
      return shown(one);
    };
    const list = all.slice(0, 20);
    L.sync(list, 1, 0, []);
    expect(counts()).toEqual([8, 8, 4]);
    expect(waiting()).toEqual([[[0, 8]], [[0, 8]], [[0, 4]]]);
    upload();
    // Five come to rest: only theirs are uploaded, also when more come before the renderer did.
    list.push(...all.slice(20, 25));
    L.sync(list, 1, 0, []);
    expect(counts()).toEqual([8, 8, 8, 1]);
    list.push(all[25]!);
    L.sync(list, 1, 0, []);
    expect(waiting()).toEqual([[], [], [[4, 4]], [[0, 2]]]);
    expect(waiting((b) => b.instanceColor!)).toEqual(waiting());
    expect(shown(L)).toEqual(afresh(list));
    upload();
    // None new: nothing.
    L.sync(list, 1, 0, []);
    expect(waiting()).toEqual([[], [], [], []]);
    // Swept rubble hidden: shrunk to nothing where it is drawn.
    const gone: number[] = [];
    const hide = (n: number) => ((all[n]!.hidden = true), gone.push(n));
    for (const k of [17, 3, 7]) hide(k);
    L.sync(list, 1, 0, gone);
    expect(waiting()).toEqual([[[3, 5]], [], [[1, 1]], []]);
    expect(waiting((b) => b.instanceColor!)).toEqual([[], [], [], []]);
    expect(shown(L)).toEqual(afresh(list));
    upload();
    L.sync(list, 1, 0, gone);
    expect(waiting()).toEqual([[], [], [], []]);
    // The sim drops nine from the front: they stay where they lie, and one hidden later is still found.
    const before = shown(L);
    list.splice(0, 9);
    L.sync(list, 1, 9, gone);
    expect(waiting()).toEqual([[], [], [], []]);
    expect(shown(L)).toEqual(before);
    hide(12);
    L.sync(list, 1, 9, gone);
    expect(waiting()).toEqual([[], [[4, 1]], [], []]);
    expect(shown(L).length).toBe(before.length - 1);
    upload();
    // Enlarged: all there is written afresh.
    L.sync(list, 2, 9, gone);
    expect(shown(L)).toEqual(afresh(list, 2));
    // Full: the oldest block makes room.
    L.sync(list, 1, 9, gone);
    list.push(...all.slice(26, 60));
    L.sync(list, 1, 9, gone);
    expect(L.blocks.length).toBe(5);
    expect(shown(L)).toEqual(afresh(list).slice(-shown(L).length));
    expect(shown(L).length).toBeGreaterThan(32);
    // More dropped than were ever drawn, then another run.
    L.sync(all.slice(50), 1, 200, gone);
    expect(shown(L)).toEqual(afresh(all.slice(50)));
    L.sync(all.slice(0, 5), 1, 0, []);
    expect(shown(L)).toEqual(afresh(all.slice(0, 5)));
    // REND-55: thin pieces far off are drawn without their edges, near ones and thick ones whole; and whole again once one is near.
    const near = { x: 0, y: 2, z: 200, far: 2800 };
    const away = { ...near, x: -2000 };
    const sides = (eye: typeof near) => (L.sync(all.slice(0, 5), 1, 0, [], eye), L.blocks.map((b) => (b.geometry.index ?? b.geometry.attributes.position!).count / 6));
    expect([sides(near), sides(away), sides(near)]).toEqual([[6], [2], [6]]);
    const { min, max } = new THREE.Box3().setFromBufferAttribute(L.blocks[0]!.geometry.attributes.position as THREE.BufferAttribute);
    expect([...min.toArray(), ...max.toArray()]).toEqual([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
    const chunk = { ...all[5]!, def: { ...all[5]!.def, dims: [1, 1, 0.5] as [number, number, number] } } as Piece;
    const M = createSettledLayer(40, 8);
    M.sync([all[0]!, chunk], 1, 0, [], away);
    expect(M.blocks.map((b) => (b.geometry.index ?? b.geometry.attributes.position!).count / 6)).toEqual([2, 6]);
    // Pieces in another square of the ground have a block of their own.
    const other = { ...all[6]!, pos: { x: 1500, y: 0, z: 200 } } as Piece;
    M.sync([all[0]!, other, all[1]!], 1, 0, []);
    expect(M.blocks.map((b) => b.count)).toEqual([2, 1]);
    // paper and insulation coming to rest append to the field: its version unchanged
    const S = { mx: 0, mz: 0, c: 1, s: 0, vx: 0, vz: 0, k: 1, meso: 0, wu: 0, ru: 3000, ue: 1600, un: -500, te: 0.29, tn: 0.13, zb: 1000, tx: 0, tz: 0, tvx: 0, tvz: 0, rMax: 100, wCore: 0, b: 0 };
    const far = { ...baseState({ vMax: 50, rMax: 100, updraftMax: 30 }), center: { x: 50000, z: 0 } };
    const g = new DebrisField(34);
    g.aloftOn = true;
    g.dispersion = false;
    const v0 = g.settledVersion;
    const q = g.addLight("insulation", { x: 0, y: 0.05, z: 0 }, 10, 0)!;
    g.stepAloft(0.1, S, far, "open", 0.1, undefined, () => ({ x: 2, y: 0, z: 0 }));
    expect(q.resting).toBe(true);
    expect(g.settled.at(-1)).toBe(q);
    expect(g.settledVersion).toBe(v0);
  });
});

describe("Spec 06 v1.43 — only what changed is sent", () => {
  /** What a layer's instanced meshes show: every instance with a size, its place and its color. */
  const shown = (o: THREE.Object3D): string[] => {
    const out: string[] = [];
    const m = new THREE.Matrix4();
    o.children.forEach((c, k) => {
      const mesh = c as THREE.InstancedMesh;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        if (m.elements[0] || m.elements[1] || m.elements[2]) out.push(`${k} ${m.elements.join()} ${mesh.instanceColor!.array.slice(3 * i, 3 * i + 3).join()}`);
      }
    });
    return out;
  };
  /** The same instances in any order? (Says how many aren't, and the first, rather than listing thousands.) */
  const expectSame = (a: string[], b: string[]): void => {
    const [only, missing] = [[a, new Set(b)], [b, new Set(a)]].map(([x, y]) => (x as string[]).filter((v) => !(y as Set<string>).has(v)));
    expect([a.length, only!.length, only![0], missing!.length, missing![0]]).toEqual([b.length, 0, undefined, 0, undefined]);
  };
  /** The shapes' own buffers, sent once whatever changes. */
  const geometryBytes = (o: THREE.Object3D): number => {
    const seen = new Set<THREE.BufferAttribute>();
    for (const c of o.children) for (const a of Object.values((c as THREE.Mesh).geometry.attributes)) seen.add(a as THREE.BufferAttribute);
    return [...seen].reduce((n, a) => n + a.array.byteLength, 0);
  };

  test("REND-38: one changed house sends its own slots; the card holds what a fresh drawing would, after several changes, other colors, a reset, the detail zone and a lost context", async () => {
    const { createHouseLayer } = await import("../../src/render/houses");
    const town = (seed: number) => randomHouses(300, seed).map(({ b }, i) => Object.assign(b, { x: 30 * (i % 20), z: 30 * Math.floor(i / 20) }));
    let list = town(1);
    let colors = false;
    const layer = createHouseLayer();
    const card = new Card();
    /** Draw, and check that the card holds the houses as they are; returns the bytes sent. */
    const draw = () => {
      layer.sync(list, colors);
      const { bytes } = card.draw(layer.group);
      expect(card.stale(layer.group)).toBe(0);
      const fresh = createHouseLayer();
      fresh.sync(list, colors);
      expectSame(shown(layer.group), shown(fresh.group));
      return bytes;
    };
    const whole = draw();
    expect(draw()).toBe(0);
    const hit = (i: number, w = 0) => {
      const b = list[i]!;
      b.panels[w]!.failed = hrec("wallPanel", w);
      b.sections[w]!.deck = hrec("roofDeck", w);
      b.dod = 6;
      b.rev++;
    };
    // One house: its slots (those it had too, where it needs more of them now), and no more.
    const parts = () => houseParts(list[7]!, colors).boxes.length;
    const before = parts();
    hit(7);
    const own = (before + parts() + 2 + 2 * 3) * (64 + 12);
    const sent = draw();
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThanOrEqual(own);
    // Two far apart, changed one after the other before the next draw.
    hit(20);
    layer.sync(list, colors);
    hit(280, 1);
    expect(draw()).toBeLessThan(3 * own);
    // Damage colors on: every house; off again before anything was drawn, with one more hit between.
    colors = true;
    const inUse = () => layer.group.children.reduce((n, c) => n + (c as THREE.InstancedMesh).count, 0) * (64 + 12);
    expect(draw()).toBe(inUse());
    colors = false;
    layer.sync(list, colors);
    hit(5);
    colors = true;
    layer.sync(list, colors);
    draw();
    // The detail zone takes a house over (its slab stays) and hands it back.
    for (const detail of [true, false]) {
      list[9]!.detail = detail;
      list[9]!.rev++;
      expect(draw()).toBeLessThan(2 * own);
    }
    // The context is lost with a change waiting: everything once, and then nothing twice.
    hit(100);
    layer.sync(list, colors);
    card.lose();
    expect(draw()).toBe(whole);
    expect(draw()).toBe(0);
    // Another town, with fewer houses; the old one's buffers are gone from the card.
    list = town(2).slice(0, 120);
    draw();
    hit(3);
    expect(draw()).toBeLessThan(2 * own);
  });

  /** Runs `steps` one after the other, then two before one draw and one just before the graphics context is lost: at every draw
   *  the card must hold what a layer drawing everything afresh shows. Returns the bytes each step took. */
  const follow = (o: { group: THREE.Object3D }, sync: () => void, fresh: () => THREE.Object3D, steps: (() => void)[]) => {
    const card = new Card();
    const draw = () => {
      sync();
      const { bytes } = card.draw(o.group);
      expect(card.stale(o.group)).toBe(0);
      expectSame(shown(o.group), shown(fresh()));
      return bytes;
    };
    const whole = draw();
    expect(draw()).toBe(0);
    const took = steps.map((step) => {
      step();
      return draw();
    });
    // Two changes before one draw.
    steps[0]!();
    sync();
    steps[steps.length - 1]!();
    draw();
    steps[0]!();
    sync();
    card.lose();
    expect(draw()).toBeGreaterThan(0.9 * whole);
    expect(draw()).toBe(0);
    return { whole, took };
  };
  /** Tell the view that thing i changed, as the sim's frame does. */
  const touch = (stand: unknown, i: number) => {
    const o = stand as { view: Set<number>; version: number };
    o.view.add(i);
    o.version++;
  };

  test("REND-38: typed buildings, trees, poles and vehicles send what changed, and nothing goes stale", async () => {
    const { createBlockLayer } = await import("../../src/render/blocks");
    const { createTreeLayer } = await import("../../src/render/trees");
    const { createPoleLayer } = await import("../../src/render/poles");
    const { createVehicleLayer } = await import("../../src/render/vehicles");
    const { TreeStand } = await import("../../src/sim/trees");
    const { PoleStand } = await import("../../src/sim/poles");
    const { VehicleYard } = await import("../../src/sim/vehicles");
    const { BAY } = await import("../../src/core/blocks/types");
    const town = sharedTown("mixed");
    const of = <T extends { group: THREE.Object3D }>(layer: T, sync: (l: T) => void) => {
      sync(layer);
      return layer.group;
    };

    // Typed buildings.
    const blocks = town.blocks.map((b) => ({ ...b, bayState: b.bayState.slice() }));
    let colors = false;
    const layer = createBlockLayer();
    const open = (i: number) => () => {
      blocks[i]!.bayState[0]! |= BAY.wall;
      blocks[i]!.dod = 5;
      blocks[i]!.rev++;
    };
    const B = follow(layer, () => layer.sync(blocks, colors), () => of(createBlockLayer(), (l) => l.sync(blocks, colors)), [open(3), () => (colors = true), open(40)]);
    expect(B.took[0]).toBeLessThan(0.05 * B.whole);

    // Trees: one leaning, one uprooted (its root plate appears), one snapped (a top appears), and lying.
    const stand = new TreeStand(town.trees!.specs);
    const tree = (i: number, to: Partial<(typeof stand.states)[number]>) => () => {
      Object.assign(stand.states[i]!, to);
      touch(stand, i);
    };
    const wood = createTreeLayer();
    let time = 10;
    // (A tree on its way down moves at every draw; long after, it lies.)
    const T = follow(wood, () => wood.sync(stand, time, false), () => of(createTreeLayer(), (l) => (stand.version++, l.sync(stand, time, false))), [
      tree(5, { lean: 0.2, leanDir: 1 }),
      tree(stand.specs.length - 1, { mode: "uprooted", dod: 3, fallDir: 2, failTime: 9.5 }),
      () => (time = 10.2),
      () => (time = 60),
      tree(8, { mode: "snapped", dod: 4, snapZ: 3, failTime: 1, crownLeft: 0.5, leafLeft: 0.3, body: [10, 1, 20, 0, 0, 0, 1] }),
    ]);
    // (A tree is in seven meshes at most; between two far apart nothing is sent.)
    for (const b of T.took) expect(b).toBeLessThan(4000);

    // Poles and their wires: one broken, which brings down the wires on both sides.
    const line = new PoleStand(town.poles!.specs);
    const poles = createPoleLayer();
    const P = follow(poles, () => poles.sync(line, time, colors, 1080), () => of(createPoleLayer(), (l) => l.sync(line, time, colors, 1080)), [
      () => {
        Object.assign(line.states[50]!, { dod: 4, brokenAt: 59.9, lean: 0, leanDir: 1 });
        line.spans[50] = 1;
        line.lay(50, { x: line.specs[50]!.x, y: 0.13, z: line.specs[50]!.z }, [0, 0, 0, 1]);
        touch(line, 50);
      },
      () => (time += 0.5),
      () => (time += 30),
      () => (colors = !colors),
    ]);
    for (const b of P.took.slice(0, 3)) expect(b).toBeLessThan(0.3 * P.whole);

    // Vehicles: driven off, dented, seen from elsewhere; one that moved while it was drawn by the other mesh.
    const yard = new VehicleYard(town.vehicles!.specs);
    const camera = { x: yard.specs[0]!.x, y: 5, z: yard.specs[0]!.z };
    const cars = createVehicleLayer();
    const move = (i: number, dx: number) => () => {
      const at = yard.specs[i]!;
      yard.move(i, [at.x + dx, 1, at.z], [0, 0, 0, 1], true);
    };
    const away = () => (camera.x += 3000);
    const back = () => (camera.x -= 3000);
    const V = follow(cars, () => cars.sync(yard, camera, colors), () => of(createVehicleLayer(), (l) => l.sync(yard, camera, colors)), [move(1, 3), () => yard.dent(0, 2, 60_000, 2, 0.1), away, move(1, 6), back, () => (colors = !colors), move(9, 1)]);
    expect(V.took[0]).toBeLessThan(0.1 * V.whole);
    expect(V.took[3]).toBeLessThan(0.1 * V.whole);
  });

  test("REND-38: flying pieces send the slots in use, and their colors only when one changed", async () => {
    const { createDebrisLayer } = await import("../../src/render/debris");
    const layer = createDebrisLayer(3000);
    const group = new THREE.Group().add(layer.mesh);
    const some = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: i, kind: "shingle", def: { dims: [1 + i, 0.3, 0.01] }, pos: { x: 7 * i, y: 3, z: i }, q: [0, 0, 0, 1], resting: false, color: 0x100000 * (i % 5) + 0x50, represents: 1,
      })) as unknown as Piece[];
    let pieces = some(40);
    const fresh = () => {
      const l = createDebrisLayer(3000);
      l.sync(pieces, 1);
      return new THREE.Group().add(l.mesh);
    };
    const card = new Card();
    const draw = () => {
      layer.sync(pieces, 1);
      const { bytes } = card.draw(group);
      expect(card.stale(group)).toBe(0);
      expectSame(shown(group), shown(fresh()));
      return bytes;
    };
    draw();
    for (const p of pieces) p.pos.x += 1;
    expect(draw()).toBe(64 * 40);
    // One lands: the rest move up a slot, with their colors.
    pieces = pieces.slice(1);
    expect(draw()).toBeLessThanOrEqual((64 + 12) * 39);
    // None left, then more than before, twice before a draw, and after a lost context.
    pieces = [];
    expect(draw()).toBe(0);
    pieces = some(120);
    layer.sync(pieces, 1);
    pieces = pieces.slice(60).reverse();
    draw();
    layer.sync(pieces, 1);
    card.lose();
    draw();
    expect(draw()).toBe(64 * 60);
  });

  test("REND-38: detailed houses send the parts that moved, also when the layer outgrows its buffers, a house leaves and its slots are used again; leaves send those in use", async () => {
    const { createDetailLayer } = await import("../../src/render/detailLayer");
    const { DetailView } = await import("../../src/sim/detailBackend");
    const { buildFraming } = await import("../../src/core/structure/framing");
    const houses = [0, 1, 2, 3].map((i) => ({ ...exactHouse(), id: i, x: 30 * i, z: 0 }));
    const framing = buildFraming(houses[0]!);
    let view = new DetailView();
    view.add(0, houses[0]!, framing);
    const layer = createDetailLayer();
    let colors = false;
    const fresh = () => {
      const l = createDetailLayer();
      // (A house new to the layer takes its damage color at the next frame.)
      l.sync(view, colors);
      l.sync(view, colors);
      // (Meshes come in the order their first part did: by shape here, wherever.)
      return l.group;
    };
    const card = new Card();
    const flat = (o: THREE.Object3D) => shown(o).map((v) => v.slice(v.indexOf(" ")));
    const draw = () => {
      layer.sync(view, colors);
      const { bytes } = card.draw(layer.group);
      expect(card.stale(layer.group)).toBe(0);
      expectSame(flat(layer.group), flat(fresh()));
      return bytes;
    };
    const whole = draw();
    expect(draw()).toBe(0);
    const pose = (house: number, member: number, x: number) => new Float32Array([house, member, x, 2, 3, 0, 0, 0, 1]);
    view.apply(pose(0, 5, 40));
    expect(draw()).toBeLessThan(0.02 * whole);
    // Three more houses: buffers made for one house grow, with what they held.
    for (const i of [1, 2, 3]) {
      view.add(i, houses[i]!, framing);
      if (i < 3) layer.sync(view, colors);
    }
    draw();
    view.apply(pose(2, 7, 41));
    expect(draw()).toBeLessThan(0.02 * whole);
    // One leaves with a change waiting, and another takes its slots.
    view.apply(pose(1, 7, 42));
    layer.sync(view, colors);
    view.remove(1);
    layer.sync(view, colors);
    view.add(1, houses[1]!, framing);
    draw();
    houses[2]!.dod = 6;
    colors = true;
    draw();
    // Another sim's view, and a lost context.
    view = new DetailView();
    view.add(3, houses[3]!, framing);
    draw();
    card.lose();
    draw();
    expect(draw()).toBe(0);

    const { createLeafLayer } = await import("../../src/render/leaves");
    const leaves = createLeafLayer(1000);
    const s = baseState();
    const at = { x: 400, y: 12, z: 50, rw: 4, rh: 3, area: 100, pine: false };
    leaves.update(0, [], s, "open", 1000);
    card.draw(leaves.points);
    leaves.update(0.1, [], s, "open", 1000);
    expect(card.draw(leaves.points).bytes).toBe(0);
    leaves.update(0.2, [at], s, "open", 1000);
    const n = leaves.field.inUse;
    expect(n).toBeGreaterThan(20);
    expect(card.draw(leaves.points).bytes).toBe(24 * n);
    leaves.update(0.3, [], s, "open", 1000);
    leaves.update(0.4, [], s, "open", 1000);
    expect(card.draw(leaves.points).bytes).toBe(12 * n);
    expect(card.stale(leaves.points)).toBe(0);
  });
});

describe("Spec 06 v1.44 — the graphics card's name", () => {
  test("REND-39: it is asked for once per graphics context, again after a lost one came back, not while it is lost", async () => {
    const { createCardName } = await import("../../src/render/cardName");
    let [asked, lost, card] = [0, false, "Card 1" as string | null];
    let ext: { UNMASKED_RENDERER_WEBGL: number } | null = { UNMASKED_RENDERER_WEBGL: 7 };
    const gl = { RENDERER: 3, isContextLost: () => lost, getExtension: () => ext, getParameter: (p: number) => (asked++, lost ? null : p === 7 ? card : "generic") };
    const name = createCardName(gl as unknown as Parameters<typeof createCardName>[0]);
    for (let i = 0; i < 5; i++) expect(name.get()).toBe("Card 1");
    expect(asked).toBe(1);
    lost = true;
    name.forget();
    expect(name.get()).toBeNull();
    [lost, card] = [false, "Card 2"];
    for (let i = 0; i < 5; i++) expect(name.get()).toBe("Card 2");
    expect(asked).toBe(2);
    // A browser that doesn't give it is asked once too.
    name.forget();
    card = null;
    for (let i = 0; i < 5; i++) expect(name.get()).toBeNull();
    expect(asked).toBe(3);
    name.forget();
    ext = null;
    expect(name.get()).toBe("generic");
  });
});
