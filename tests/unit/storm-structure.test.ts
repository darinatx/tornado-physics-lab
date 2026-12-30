/**
 * Spec 11 — storm structure: the storm model (src/core/storm, Phase 9 slice A); the parcels, the
 * storm clock, the storm frame and the render hook (slice B).
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { createSimpleClouds } from "../../src/render/storm/simpleClouds";
import { installStorm, stormParams } from "../../src/render/storm/stormLayer";
import { FrameProfile, stats, summarize } from "../../src/render/storm/frameProfile";
import { CHECK_GLSL, halfWidth, isTraced, tracedX } from "../../src/render/storm/checker";
import { HISTORY_GLSL, historyMaps, sameDepth } from "../../src/render/storm/reproject";
import { cappedStep, cloudEdge, EDGE_GLSL } from "../../src/render/storm/cloudEdge";
import { createRng } from "../../src/core/math/rng";
import { BakePacer, BakeWork } from "../../src/render/storm/bakePacing";
import type { BakeJob } from "../../src/render/storm/bakePacing";
import { STORM_BAKE, STORM_LOOK, TORNADO_BAKE } from "../../src/config/render";
import { createTornadoBaker } from "../../src/render/storm/torBake";
import { resolveFrag, TORGRID, volumeFrag } from "../../src/render/storm/shaders";
import { STORM_FRAME } from "../../src/config/render";
import { STORM_LOW_MESO } from "../../src/config/storm";
import type { RenderHook } from "../../src/render/renderer";
import { radarPixels, RADAR_CENTER, RADAR_SPAN_KM } from "../../src/core/radar";
import { PRESETS as TORNADO_PRESETS } from "../../src/config/presets";
import { StormClock } from "../../src/sim/stormClock";
import { StormHeading, stormFrameAngle, worldToStormKm } from "../../src/sim/stormFrame";
import { createSim } from "../../src/sim/loop";
import { noTrack } from "../helpers";
import { driftTotal, driftVelocity, occlusionK, stormLife } from "../../src/core/storm/steering";
import { buildSurfaceGrid, FRONT, frontPlace, groundCold, hotZoneWorld, INFLOW, KIND_INFLOW, KIND_OUTFLOW, KIND_RFD, makeStormSurface, sampleGroundCold, sampleSurface, surfaceWind, surfaceWindKind } from "../../src/core/storm/surface";
import { STORM_SURFACE } from "../../src/config/storm";
import { airDensity, hodographAt, windAloft, type AloftStorm } from "../../src/core/storm/aloft";
import { DAMAGE_RANGE_RMAX } from "../../src/config/buildings";
import {
  coldPool,
  growthSimple,
  LCS,
  MATURE,
  PGRID,
  precipFields,
  precipGrid,
  PRESETS,
  skeleton,
  STORM_MOTION,
  stormAt,
  stormState,
  windBase,
  type PresetName,
  type StormState,
} from "../../src/core/storm";

/** The radar's reflectivity mapping (Spec 20), to read the echo in dBZ. */
const dbz = (p: number): number => 8 + 62 * (1 - Math.exp(-1.5 * p));
const mature = (life: number, name: PresetName): StormState =>
  stormAt({ ...MATURE, min: 0, stage: "", life }, life, PRESETS[name], PRESETS[name].baseH, 300).st;
const N = PGRID.n * PGRID.n;

describe("Spec 11 — storm structure", () => {
  test("STORM-01: features follow the structure: moving the rain core moves only the core", () => {
    const p = PRESETS.Classic;
    const a = skeleton(0.4, p);
    const b = skeleton(0.4, { ...p, coreDist: p.coreDist + 2 });
    expect(b.core).not.toEqual(a.core);
    expect(b.updraft).toEqual(a.updraft);
    expect(b.ffgf).toEqual(a.ffgf);
    expect(b.rfgf).toEqual(a.rfgf);
    expect(b.wall).toEqual(a.wall);
    // the flanking-line towers stand on the rear-flank gust front
    a.towers.forEach((t, i) => expect([t[0], t[1]]).toEqual(a.rfgf[i + 1]));
    // the wall cloud moves with the tornado as it drifts rearward in occlusion
    const s0 = mature(0.4, "Classic");
    const s1 = mature(0.9, "Classic");
    expect(s1.sk.wall[0] - s0.sk.wall[0]).toBeCloseTo(s1.torPos[0] - s0.torPos[0], 9);
    expect(s1.sk.wall[1] - s0.sk.wall[1]).toBeCloseTo(s1.torPos[1] - s0.torPos[1], 9);
  });

  test("STORM-03: one precipitation source; the hook ends at the tornado", () => {
    const s = mature(0.4, "Classic");
    const rain = new Float32Array(N);
    const slot = new Float32Array(N);
    const echo = new Float32Array(N);
    precipGrid(s, 12, rain, slot, echo);
    for (const k of [0, 1234, 80_200, 120_399, N - 1]) {
      const i = k % PGRID.n;
      const j = Math.floor(k / PGRID.n);
      const d = PGRID.size / PGRID.n;
      const f = precipFields(PGRID.x0 + (i + 0.5) * d, PGRID.y0 + (j + 0.5) * d, s, 12);
      expect([echo[k], slot[k], rain[k]]).toEqual([Math.fround(f[0]), Math.fround(f[1]), Math.fround(f[2])]);
    }
    // the hook's tip: heavy rain within 0.6 km of the tornado
    let at = 0;
    for (let r = 0; r <= 0.6; r += 0.1)
      for (let a = 0; a < 2 * Math.PI; a += 0.5)
        at = Math.max(at, precipFields(s.torPos[0] + r * Math.cos(a), s.torPos[1] + r * Math.sin(a), s, 0)[0]);
    expect(dbz(at)).toBeGreaterThan(40);
  });

  /** Clear-slot area (km², slot > 0.3) and its centroid relative to the tornado (km). */
  const slotOf = (s: StormState): { area: number; cx: number; cy: number } => {
    let n = 0;
    let sx = 0;
    let sy = 0;
    for (let x = -10; x < 10; x += 0.1)
      for (let y = -10; y < 10; y += 0.1)
        if (precipFields(x, y, s, 0)[1] > 0.3) {
          n++;
          sx += x;
          sy += y;
        }
    return { area: n * 0.01, cx: n ? sx / n - s.torPos[0] : NaN, cy: n ? sy / n - s.torPos[1] : NaN };
  };

  test("STORM-04: the clear slot lies inside the hook's curl and widens as the hook wraps", () => {
    expect(slotOf(mature(0.1, "Classic")).area).toBe(0); // before the RFD
    const a = slotOf(mature(0.3, "Classic"));
    const b = slotOf(mature(0.8, "Classic"));
    expect(a.area).toBeGreaterThan(1);
    expect(b.area).toBeGreaterThan(1.5 * a.area);
    // inside the curl: within ~2.5 km of the tornado, on its rear (west) side
    for (const c of [a, b]) {
      expect(Math.hypot(c.cx, c.cy)).toBeLessThan(2.5);
      expect(c.cx).toBeLessThan(0);
    }
  });

  test("STORM-05: presets change only values; LP has no hook, HP the widest wrap", () => {
    expect(Object.keys(PRESETS.LP).sort()).toEqual(Object.keys(PRESETS.Classic).sort());
    expect(Object.keys(PRESETS.HP).sort()).toEqual(Object.keys(PRESETS.Classic).sort());
    expect(PRESETS.LP.hookAmp).toBe(0);
    expect(PRESETS.LP.baseH).toBeGreaterThan(PRESETS.Classic.baseH);
    expect(PRESETS.Classic.baseH).toBeGreaterThan(PRESETS.HP.baseH);
    expect(PRESETS.HP.hookWrap).toBeGreaterThan(PRESETS.Classic.hookWrap);
    // the echo round the tornado (1-3 km): bearings with > 30 dBZ, of 72
    const cover = (name: PresetName): number => {
      const s = mature(0.4, name);
      let n = 0;
      for (let k = 0; k < 72; k++) {
        const a = (k * Math.PI) / 36;
        let m = 0;
        for (let r = 1; r <= 3; r += 0.25) m = Math.max(m, precipFields(s.torPos[0] + r * Math.cos(a), s.torPos[1] + r * Math.sin(a), s, 0)[0]);
        if (dbz(m) > 30) n++;
      }
      return n;
    };
    const [lp, cl, hp] = [cover("LP"), cover("Classic"), cover("HP")];
    expect(lp).toBe(0); // no hook
    expect(cl).toBeGreaterThan(36); // a hook round more than half the mesocyclone
    expect(hp).toBe(72); // the kidney echo: the mesocyclone wrapped all round
    // HP: rain-wrapped, no clear slot to see
    expect(slotOf(mature(0.4, "HP")).area).toBe(0);
  });

  test("STORM-06: the full life cycle's stages at their key minutes", () => {
    const g = (m: number) => growthSimple(m, 6, null);
    expect(g(0).towerTop).toBeCloseTo(2.7, 6);
    expect(g(6).towerTop).toBeCloseTo(5, 6);
    expect(g(21).towerTop).toBeCloseTo(11.6, 6);
    expect(g(30).towerTop).toBeCloseTo(12, 6);
    expect(g(5).inflowK).toBe(0);
    expect(g(18).inflowK).toBe(1);
    expect(g(9).spin).toBe(0);
    expect(g(30).spin).toBe(1);
    expect(g(21).overshoot).toBe(0);
    expect(g(27).overshoot).toBe(1);
    expect(g(17).rainGround).toBe(0);
    expect(g(21).rainGround).toBe(1);
    expect(g(22).precipK).toBeCloseTo(0.25, 6);
    expect(g(32).precipK).toBe(1);
    expect(g(36).rfd).toBe(0);
    expect(g(50).rfd).toBe(1);
    expect(g(LCS.wallStart).life).toBe(0);
    expect(g(LCS.torStart).life).toBeCloseTo(0.22, 9);
    expect(LCS.torStart).toBe(58);
    expect(g(LCS.decayStart).decay).toBe(0);
    expect(g(120).decay).toBe(1);
    expect(g(LCS.end + 10).min).toBe(LCS.end);
    expect(g(3).stage).toMatch(/Towering cumulus/);
    expect(g(60).stage).toBe("Tornado");
    expect(g(70).stage).toMatch(/occluded/);
    expect(g(100).stage).toMatch(/Decay/);
    expect(g(115).stage).toMatch(/Dissipating/);
    // the tornado stage follows the sim's own tornado clock while it runs
    expect(growthSimple(60, 6, 0.5).life).toBe(0.5);
  });

  test("STORM-09: low-level rotation: none before the tower rotates, ~30 % once it does, full after the RFD, fading in decay", () => {
    const low = (m: number): StormState => {
      const g = growthSimple(m, 6, null);
      return stormAt(g, g.life, PRESETS.Classic, 1.2, 300).st;
    };
    expect(low(3).lowMesoK).toBe(0);
    expect(low(30).lowMesoK).toBeCloseTo(0.3, 6);
    expect(low(55).lowMesoK).toBe(1);
    expect(low(55).rfdWindK).toBe(1);
    expect(low(30).rfdWindK).toBe(0);
    expect(low(110).lowMesoK!).toBeLessThan(0.05);
    expect(low(125).lowMesoK).toBe(0);
    expect(low(125).rfdWindK).toBe(0);
    // and the mesocyclone's wind follows it: no rotation at the base before the tower spins (the
    // tangential wind east and west of the centre is the same; only the updraft's inflow differs)
    const tangential = (s: StormState): number => windBase(1, 0, s)[1] - windBase(-1, 0, s)[1];
    expect(Math.abs(tangential(low(3)))).toBeLessThan(1e-9);
    // 1 km out in the 2 km Rankine core, east minus west is mesoV × the low-level fraction, the
    // fully developed low-level mesocyclone turning at STORM_LOW_MESO of the rotation aloft (v1.4)
    expect(tangential(low(30))).toBeCloseTo(0.3 * STORM_LOW_MESO * low(30).mesoV, 6);
  });

  test("STORM-10: the cold pool replaces the environment's wind, follows the rain, and has a sharp edge", () => {
    const s = mature(0.4, "Classic");
    // inside it (cp = 1) the wind is the outflow's, not the environment's plus the outflow's
    const out: [number, number, number] = [1, -7, 3];
    const env: [number, number, number] = [0, 0, 0];
    const [ui, vi] = windBase(5, 5, s, () => out);
    const [ue, ve] = windBase(5, 5, s, () => env);
    expect(ui - ue).toBeCloseTo(-7 - 1.5, 9);
    expect(vi - ve).toBeCloseTo(3 - 15, 9);
    // from the rain: under heavy rain (> 45 dBZ) it is fully there, outside the rain it isn't
    const g = new Float32Array(N);
    precipGrid(s, 0, new Float32Array(N), undefined, g);
    const c = coldPool(g);
    let inS = 0;
    let inN = 0;
    let outS = 0;
    let outN = 0;
    for (let j = 0; j < c.n; j++)
      for (let i = 0; i < c.n; i++) {
        const p = g[2 * j * PGRID.n + 2 * i]!;
        if (dbz(p) > 45) {
          inS += c.cp[j * c.n + i]!;
          inN++;
        } else if (p === 0) {
          outS += c.cp[j * c.n + i]!;
          outN++;
        }
      }
    expect(inS / inN).toBeGreaterThan(0.95);
    expect(outS / outN).toBeLessThan(0.01);
    // its forward-flank edge (the gust front, south side): 10 %→90 % within ~1 km, never over 2 km
    const widths: number[] = [];
    for (let x = 0; x <= 15; x += 1) {
      const i = Math.floor((x - PGRID.x0) / c.d);
      let j0 = -1;
      for (let j = 0; j < c.n; j++) {
        const v = c.cp[j * c.n + i]!;
        if (j0 < 0 && v >= 0.1) j0 = j;
        if (j0 >= 0 && v >= 0.9) {
          widths.push((j - j0) * c.d);
          break;
        }
      }
    }
    widths.sort((a, b) => a - b);
    expect(widths.length).toBe(16);
    expect(widths[Math.floor(widths.length / 2)]!).toBeLessThanOrEqual(1.0);
    expect(widths[widths.length - 1]!).toBeLessThanOrEqual(2.0);
  });

  test("STORM-11: determinism: the same inputs give the same storm and fields", () => {
    const g = growthSimple(47.3, 6, null);
    const a = stormAt(g, g.life, PRESETS.HP, 0.9, 420);
    const b = stormAt(g, g.life, PRESETS.HP, 0.9, 420);
    expect(a).toEqual(b);
    const fa = new Float32Array(N);
    const fb = new Float32Array(N);
    precipGrid(a.st, 300, fa);
    precipGrid(b.st, 300, fb);
    expect(fa).toEqual(fb);
  });

  /** The parcel storm warmed up to minute `min` as the storm layer does (its last 40 storm minutes
   *  at 6 s steps), and the storm at that minute. */
  const parcelStorm = (name: PresetName, min: number) => {
    const c = createSimpleClouds();
    c.reset(1);
    const base = PRESETS[name].baseH;
    const wallLower = (st: StormState, decay: number): number =>
      STORM_LOOK.wallHang * 0.5 * st.wallGrow * Math.min(1, 0.9 * st.preset.baseH) * (1 - Math.min(1, decay * 2));
    const vis = new Float32Array(N);
    const slot = new Float32Array(N);
    const g0 = growthSimple(min, 6, null);
    precipGrid(stormAt(g0, g0.life, PRESETS[name], base, 300).st, 0, vis, slot);
    for (let t = min - 40; t < min; t += 0.1) {
      const g = growthSimple(t, 6, null);
      const { pm, st } = stormAt(g, g.life, PRESETS[name], base, 300);
      c.step(6, { g, st, baseH: base, wallLower: wallLower(st, g.decay), flank: pm.flank, precip: vis, slot });
    }
    return { c, st: stormAt(g0, g0.life, PRESETS[name], base, 300).st };
  };

  test("STORM-02: the tail cloud lies on the cool side of the FFGF, between the wall cloud and the rain core", () => {
    const { c, st } = parcelStorm("Classic", LCS.torStart + 2);
    const P = c.parcels();
    const ff = st.sk.ffgf;
    const [wx, wy, wr] = st.sk.wall;
    const [cx, cy] = st.sk.core;
    const len = Math.hypot(cx - wx, cy - wy);
    let n = 0;
    for (let i = 0; i < P.n; i++) {
      if (P.kind[i] !== 8) continue; // TAIL
      n++;
      const x = P.x[i]!;
      const y = P.y[i]!;
      let yf = ff[ff.length - 1]![1];
      for (let k = 1; k < ff.length; k++)
        if (x <= ff[k]![0]) {
          const a = ff[k - 1]!;
          const b = ff[k]!;
          yf = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
          break;
        }
      expect(y).toBeGreaterThan(yf); // north of the gust front: the rain-cooled side
      // along the line from the wall cloud toward the core, within ~0.5 km of it
      const along = ((x - wx) * (cx - wx) + (y - wy) * (cy - wy)) / len;
      const across = Math.abs((x - wx) * (cy - wy) - (y - wy) * (cx - wx)) / len;
      expect(across).toBeLessThan(0.5);
      expect(along).toBeGreaterThan(0.8 * wr - 0.3);
      expect(along).toBeLessThan(wr + 7);
    }
    expect(n).toBeGreaterThan(100);
  });

  test("STORM-11: determinism: the parcel storm is the same for the same seed and inputs", () => {
    const a = parcelStorm("HP", 50).c.parcels();
    const b = parcelStorm("HP", 50).c.parcels();
    expect(a.n).toBeGreaterThan(1000);
    expect(b.n).toBe(a.n);
    expect(b.kind).toEqual(a.kind);
    expect(b.x).toEqual(a.x);
    expect(b.y).toEqual(a.y);
    expect(b.h).toEqual(a.h);
  });

  test("STORM-07: the storm clock runs time-lapse, then follows the sim's time while the tornado runs", () => {
    const c = new StormClock();
    c.on = true;
    c.playing = true;
    c.speed = 60; // storm seconds per real second
    let spawned = 0;
    const spawn = () => spawned++;
    c.seek(LCS.torStart - 1, spawn);
    expect(spawned).toBe(0);
    // time-lapse: 0.5 real s at 60× is half a storm minute; a stalled frame counts as at most 0.1 s
    for (let i = 0; i < 10; i++) c.step(0, 370, 0.05, spawn);
    expect(c.min).toBeCloseTo(LCS.torStart - 0.5, 9);
    c.step(0, 370, 5, spawn);
    expect(c.min).toBeCloseTo(LCS.torStart - 0.4, 9);
    // reaching the tornado stage spawns the sim's tornado once
    while (c.phase === "none") c.step(0, 370, 0.1, spawn);
    expect(spawned).toBe(1);
    expect(c.min).toBe(LCS.torStart);
    // while it runs, the clock follows the sim's time 1:1, whatever the real time or storm speed
    c.speed = 300;
    const g = c.step(120, 370, 0.1, spawn);
    expect(c.min).toBeCloseTo(LCS.torStart + 2, 9);
    expect(g.life).toBeCloseTo(0.22 + 0.68 * (120 / 370), 9);
    expect(c.stormDt).toBeCloseTo(120, 9);
    c.step(200, 370, 50, spawn);
    expect(c.min).toBeCloseTo(LCS.torStart + 200 / 60, 9);
    // the tornado ends: the time-lapse resumes from there
    c.step(370, 370, 0.1, spawn);
    expect(c.phase).toBe("done");
    expect(c.min).toBeCloseTo(LCS.torStart + 370 / 60, 9);
    const m0 = c.min;
    c.step(371, 370, 0.1, spawn);
    expect(c.min).toBeCloseTo(m0 + (0.1 * 300) / 60, 9);
    expect(spawned).toBe(1);
    // it stops at the end of the life cycle
    c.seek(LCS.end - 0.01, spawn);
    c.step(400, 370, 0.1, spawn);
    expect(c.min).toBe(LCS.end);
    expect(c.playing).toBe(false);
    // scrubbing into the tornado stage starts the sim's tornado there
    c.seek(LCS.torStart + 1, spawn);
    expect(spawned).toBe(2);
    expect(c.phase).toBe("running");
    expect(c.min).toBe(LCS.torStart);
  });

  test("STORM-08: the mature storm is the developed storm at the tornado stage, following the sim's tornado", () => {
    const c = new StormClock();
    expect(c.on).toBe(false);
    const g0 = c.step(0, 370, 0.1, () => {
      throw new Error("the mature storm never spawns the tornado itself");
    });
    expect(g0.towerTop).toBe(12);
    expect(g0.mesoK).toBe(1);
    expect(g0.rfd).toBe(1);
    expect(g0.precipK).toBe(1);
    expect(g0.life).toBeCloseTo(0.22, 9);
    const g1 = c.step(185, 370, 0.1, () => {});
    expect(g1.life).toBeCloseTo(0.22 + 0.68 * 0.5, 9);
    expect(c.animT).toBe(185);
    // leaving the life cycle mid-way gives the mature storm again, whatever its clock said
    c.on = true;
    c.seek(10, () => {});
    c.on = false;
    expect(c.step(0, 370, 0.1, () => {}).towerTop).toBe(12);
  });

  test("STORM-12: the storm frame's heading is taken when the tornado starts and held after", () => {
    const h = new StormHeading();
    /** The storm's motion in world (x east, z south) under heading a (world → storm, about +Y). */
    const motionDir = (a: number): number => {
      const v = new THREE.Vector3(STORM_MOTION[0], 0, -STORM_MOTION[1]).applyAxisAngle(new THREE.Vector3(0, 1, 0), -a);
      return Math.atan2(v.z, v.x);
    };
    // before it moves, the direction-of-travel setting (60°: toward the north-east)
    const a0 = h.update({ x: 0, z: 0 }, 60, 0);
    expect(motionDir(a0)).toBeCloseTo(Math.atan2(-Math.sin(Math.PI / 3), Math.cos(Math.PI / 3)), 9);
    // the track curves later: the storm keeps its heading
    expect(h.update({ x: 0, z: -15 }, 60, 30)).toBe(a0);
    expect(h.update({ x: -10, z: -5 }, 60, 200)).toBe(a0);
    // a restart (the sim's clock goes back) takes it again, from the new track
    const a1 = h.update({ x: 15, z: 0 }, 60, 0.1);
    expect(motionDir(a1)).toBeCloseTo(0, 9);
    // and so does a new direction of travel
    const a2 = h.update({ x: 15, z: 0 }, 90, 1);
    expect(motionDir(a2)).toBeCloseTo(0, 9); // moving: the tornado's own track
  });

  test("STORM-13: the storm draws through the renderer's hook; with it off the frame is the plain render", () => {
    let hook: RenderHook | null = null;
    installStorm({
      view: { setRenderHook: (h) => (hook = h), setView: () => {} },
      params: () => ({ rMax: 300, heading: 60, cloudBase: 1200 }),
      debris: () => [],
      spawnTornado: () => {},
    });
    expect(hook).not.toBeNull();
    const scene = new THREE.Scene();
    // the sim's cloud deck (a textured plane), as the storm layer leaves it hidden
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
    deck.visible = false;
    scene.add(deck);
    const camera = new THREE.PerspectiveCamera();
    const calls: [THREE.Object3D, THREE.Camera][] = [];
    const was = stormParams.enabled;
    stormParams.enabled = false;
    try {
      hook!({ renderer: {} as THREE.WebGLRenderer, scene, camera, snapshot: {} as never, render: (s, c) => calls.push([s, c]) });
    } finally {
      stormParams.enabled = was;
    }
    expect(calls).toEqual([[scene, camera]]);
    expect(deck.visible).toBe(true); // the sim's own sky back
  });

  test("STORM-14: the frame profile times each stage and checks the 6 ms CPU / 8 ms GPU budget", () => {
    expect(STORM_FRAME.cpuMs).toBe(6);
    expect(STORM_FRAME.gpuMs).toBe(8);
    // mean and 95th percentile
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(stats(xs)).toEqual({ mean: 50.5, p95: 95 });
    expect(stats([])).toEqual({ mean: 0, p95: 0 });
    // CPU stages from a clock: each mark closes the stage before it; the frame's end closes the last
    let t = 0;
    const p = new FrameProfile(null, () => t);
    p.on = true;
    for (let f = 0; f < 10; f++) {
      p.beginFrame();
      p.mark("parcels");
      t += 2;
      p.mark("splat");
      t += 1;
      if (f % 2 === 0) {
        p.mark("rain+radar"); // only some frames: counts as 0 in the others
        t += 2;
      }
      p.mark("parcels"); // a stage marked twice adds up
      t += 0.5;
      p.endFrame();
    }
    const r = p.report();
    expect(r.frames).toBe(10);
    expect(r.cpu["parcels"]!.mean).toBeCloseTo(2.5, 12);
    expect(r.cpu["splat"]!.mean).toBeCloseTo(1, 12);
    expect(r.cpu["rain+radar"]!.mean).toBeCloseTo(1, 12);
    expect(r.cpuTotal.mean).toBeCloseTo(4.5, 12);
    expect(r.cpuTotal.p95).toBeCloseTo(5.5, 12);
    expect(r.cpuOk).toBe(true);
    expect(r.gpuTotal).toBeNull(); // no GL: no GPU timing, and the GPU work still runs
    expect(r.gpuOk).toBeNull();
    let ran = 0;
    expect(p.gpu("volume", () => ++ran)).toBe(1);
    // the budget: by the mean, per side
    const over = summarize([{ a: 7 }], [{ v: 5 }]);
    expect(over.cpuOk).toBe(false);
    expect(over.gpuOk).toBe(true);
    expect(summarize([{ a: 1 }], [{ v: 9 }]).gpuOk).toBe(false);
    // off: records nothing
    const q = new FrameProfile(null, () => t);
    q.beginFrame();
    q.mark("x");
    q.endFrame();
    expect(q.report().frames).toBe(0);
  });

  test("STORM-16: the couplet's scale at 50 km follows WSR-88D Vrot (Thompson et al. 2017): no tornado under 20 m/s, growing in EF order, an EF4 over 30 m/s", () => {
    const W = 320;
    const km = RADAR_SPAN_KM / W;
    const N = PGRID.n * PGRID.n;
    const g = growthSimple(60, 6, 0.22 + 0.68 * (2 / 6));
    const base = stormAt(g, g.life, PRESETS.Classic, 1.2, 200).st;
    const echo = new Float32Array(N);
    const slot = new Float32Array(N);
    precipGrid(base, 0, new Float32Array(N), slot, echo);
    const px = (x: number, y: number): number => Math.floor((RADAR_CENTER[1] - y) / km + W / 2) * W + Math.floor((x - RADAR_CENTER[0]) / km + W / 2);
    /** Vrot (m/s) within 1 km of the tornado, the radar 50 km to the SW (the default bearing). */
    const vrot = (torV: number, rMax: number): number => {
      const st: StormState = { ...base, torV, tor: { rMax, alpha: 0.6, reach: 1.5, rotation: 1 } };
      const b = Math.atan2(-40, -30);
      const site: [number, number] = [st.torPos[0] + 50 * Math.cos(b), st.torPos[1] + 50 * Math.sin(b)];
      const v = new Float32Array(W * W);
      radarPixels({ echo, slot, st, mode: "Velocity", site, rot: 0, W, H: W }, undefined, v);
      let lo = Infinity;
      let hi = -Infinity;
      for (let y = -1; y <= 1; y += km)
        for (let x = -1; x <= 1; x += km) {
          if (Math.hypot(x, y) > 1) continue;
          const q = v[px(st.torPos[0] + x, st.torPos[1] + y)]!;
          if (isNaN(q)) continue;
          lo = Math.min(lo, q);
          hi = Math.max(hi, q);
        }
      return (hi - lo) / 2;
    };
    const ef = (id: string): number => {
      const p = TORNADO_PRESETS.find((q) => q.id === id)!.params;
      return vrot(p.vPeak!, p.rMax!);
    };
    const none = vrot(0, 200);
    const [e1, e2, e3, e4] = [ef("ef1-small"), ef("ef2-cone"), ef("ef3-strong"), ef("ef4-wedge")];
    expect(none).toBeLessThan(20);
    expect(e1).toBeGreaterThan(none);
    expect(e2).toBeGreaterThan(e1);
    expect(e3).toBeGreaterThan(e2);
    expect(e4).toBeGreaterThan(e3);
    expect(e4).toBeGreaterThan(30);
  });
});

describe("Spec 11 v1.5 — bakes only where the cloud is (BL-033)", () => {
  test("STORM-17: the bake rectangles cover every cell a parcel splat writes; dilated and merged rectangles cover theirs", async () => {
    const F = await import("../../src/render/storm/footprint");
    const g = { e0: -10, n0: -8, we: 30, wn: 24, nx: 60, ny: 48 };
    const nl = 24;
    const htop = 15;
    const layerH = (l: number) => htop * ((l + 0.5) / nl) ** 2;
    const texel = (0.5 * g.we) / g.nx;
    // Random parcels: tall towers, flat stretched anvil sheets, small ones under a texel.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = 300;
    const pos = new Float32Array(4 * n);
    const shape = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
      pos.set([-2 + rnd() * 10, rnd() * 14, -(-2 + rnd() * 8), i % 7 === 0 ? 0.03 + rnd() * 0.2 : 0.3 + rnd() * 3], 4 * i);
      shape.set([0.2 + rnd() * 1.2, rnd() * 6.283, i % 3 === 0 ? 1 + rnd() * 4 : 0.5 + rnd()], 3 * i);
    }
    const rects = F.emptyRects(nl);
    F.addParcels(rects, g, nl, layerH, texel, pos, shape, n);
    // The splat shader, per texel centre: is it written (Q² < 1 with weight > 0)?
    const inRect = (l: number, x: number, y: number) => !F.isEmpty(rects, l) && x >= rects[4 * l]! && x <= rects[4 * l + 2]! && y >= rects[4 * l + 1]! && y <= rects[4 * l + 3]!;
    let written = 0;
    for (let i = 0; i < n; i++) {
      const r = pos[4 * i + 3]!;
      if (r < 0.02) continue;
      const rv = Math.max(r * shape[3 * i]!, 1e-3);
      const yaw = shape[3 * i + 1]!, st = Math.max(shape[3 * i + 2]!, 1);
      const ce = pos[4 * i]!, cn = -pos[4 * i + 2]!;
      for (let l = 0; l < nl; l++) {
        const dh = (layerH(l) - pos[4 * i + 1]!) / rv;
        if (Math.abs(dh) >= 1) continue;
        const rc = r * Math.sqrt(1 - dh * dh);
        const rd = Math.max(rc, texel);
        for (let y = 0; y < g.ny; y++)
          for (let x = 0; x < g.nx; x++) {
            const pe = g.e0 + ((x + 0.5) / g.nx) * g.we - ce, pn = g.n0 + ((y + 0.5) / g.ny) * g.wn - cn;
            // back into the quad's frame (turned by -yaw, unstretched)
            const ox = (Math.cos(yaw) * pe + Math.sin(yaw) * pn) / (rd * st);
            const oy = (-Math.sin(yaw) * pe + Math.cos(yaw) * pn) / rd;
            if (Math.abs(ox) > 1 || Math.abs(oy) > 1) continue;
            const q2 = Math.min((ox * ox + oy * oy) * (rd / rc) ** 2, 1);
            if (dh * dh + q2 * (1 - dh * dh) >= 1) continue;
            written++;
            expect(inRect(l, x, y), `parcel ${i} layer ${l} cell ${x},${y}`).toBe(true);
          }
      }
    }
    expect(written).toBeGreaterThan(1000);
    // Not the whole grid: the rectangles follow the cloud.
    expect(F.coverage(rects, g, nl)).toBeLessThan(0.9);
    // Dilated into a half-resolution grid by 1.5 km and ±0.8 km of height: every source cell,
    // grown by 1.5 km, is inside the layer it reaches.
    const gh = { ...g, nx: g.nx / 2, ny: g.ny / 2 };
    const dil = F.emptyRects(nl);
    F.dilate(rects, g, nl, layerH, dil, gh, nl, layerH, 1.5, 0.8, 0.8);
    for (let l = 0; l < nl; l++)
      for (let m = 0; m < nl; m++) {
        if (Math.abs(layerH(m) - layerH(l)) > 0.8 || F.isEmpty(rects, m)) continue;
        const k = 4 * m, sx = g.we / g.nx, sy = g.wn / g.ny;
        const e0 = g.e0 + rects[k]! * sx - 1.5, e1 = g.e0 + (rects[k + 2]! + 1) * sx + 1.5;
        const n0 = g.n0 + rects[k + 1]! * sy - 1.5, n1 = g.n0 + (rects[k + 3]! + 1) * sy + 1.5;
        const cell = (v: number, o: number, w: number, nc: number) => Math.min(nc - 1, Math.max(0, Math.floor(((v - o) / w) * nc)));
        expect(dil[4 * l]!).toBeLessThanOrEqual(cell(e0, gh.e0, gh.we, gh.nx));
        expect(dil[4 * l + 2]!).toBeGreaterThanOrEqual(cell(e1, gh.e0, gh.we, gh.nx));
        expect(dil[4 * l + 1]!).toBeLessThanOrEqual(cell(n0, gh.n0, gh.wn, gh.ny));
        expect(dil[4 * l + 3]!).toBeGreaterThanOrEqual(cell(n1, gh.n0, gh.wn, gh.ny));
      }
    // A union holds both.
    const other = F.emptyRects(nl);
    F.addBox(other, 3, g, 15, 10, 18, 14);
    const u = F.emptyRects(nl);
    F.unionRects(rects, other, u);
    for (let l = 0; l < nl; l++)
      for (const src of [rects, other])
        if (!F.isEmpty(src, l)) {
          expect(u[4 * l]!).toBeLessThanOrEqual(src[4 * l]!);
          expect(u[4 * l + 1]!).toBeLessThanOrEqual(src[4 * l + 1]!);
          expect(u[4 * l + 2]!).toBeGreaterThanOrEqual(src[4 * l + 2]!);
          expect(u[4 * l + 3]!).toBeGreaterThanOrEqual(src[4 * l + 3]!);
        }
  });
});

describe("Spec 11 v1.6 — half the volume's rays a frame", () => {
  test("STORM-18: the checkerboard traces each layer pixel once in two frames; the march and the resolve agree", () => {
    for (const [w, h] of [[591, 468], [590, 467], [1, 1], [7, 3]] as const) {
      const hw = halfWidth(w);
      const count = new Int32Array(w * h);
      let bad = 0;
      for (const parity of [0, 1]) {
        const traced = new Uint8Array(w * h);
        for (let hy = 0; hy < h; hy++)
          for (let hx = 0; hx < hw; hx++) {
            const x = tracedX(hx, hy, parity);
            if (x >= w) continue; // past the edge of an odd-width layer
            if (!isTraced(x, hy, parity)) bad++; // the resolve takes it as traced
            if (x >> 1 !== hx) bad++; // and finds it in the march's target
            traced[hy * w + x] = 1;
            count[hy * w + x]!++;
          }
        // every pixel the resolve calls traced was traced, and every untraced one has a traced
        // neighbour to be held to
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            if ((traced[y * w + x] === 1) !== isTraced(x, y, parity)) bad++;
            if (!isTraced(x, y, parity) && w * h > 1) {
              const n = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].filter(([a, b]) => a! >= 0 && a! < w && b! >= 0 && b! < h);
              if (!n.some(([a, b]) => traced[b! * w + a!] === 1)) bad++;
            }
          }
      }
      expect(bad).toBe(0);
      expect(count.every((c) => c === 1)).toBe(true);
    }
    // the shaders use the same rules
    expect(volumeFrag).toContain(CHECK_GLSL);
    expect(resolveFrag).toContain(CHECK_GLSL);
    expect(stormParams.checker).toBe(true);
  });
});

describe("Spec 11 v2.12 — far cloud", () => {
  test("STORM-33: a ray out of clear air starts at the cloud's edge, wherever in the cloud its skip landed", () => {
    const rnd = createRng(5);
    for (let i = 0; i < 500; i++) {
      const edge = 20 + 8 * rnd();
      const skip = 0.1 + 0.7 * rnd();
      const t = edge + skip * rnd(); // where the skip landed: in the cloud, its start still in clear air
      const found = cloudEdge((s) => s >= edge, t, skip);
      expect(found).toBeGreaterThanOrEqual(edge);
      expect(found - edge).toBeLessThanOrEqual(skip / 16 + 1e-9);
    }
  });

  test("STORM-33: no step in cloud takes more than 0.6 of optical depth (or it is 20 m long)", () => {
    for (const sig of [0.001, 0.5, 3, 20, 100])
      for (const dt of [0.03, 0.2, 0.5]) {
        const d = cappedStep(dt, sig);
        expect(d).toBeLessThanOrEqual(dt);
        expect(d * sig <= 0.6 + 1e-9 || d === 0.02).toBe(true);
      }
    // from 26 km away the first step's light comes from the cloud's edge, not from 200 m of it at once
    expect(1 - Math.exp(-20 * 0.2)).toBeGreaterThan(0.98);
    expect(1 - Math.exp(-20 * cappedStep(0.2, 20))).toBeLessThan(0.46);
    // the march uses the same rules
    expect(volumeFrag).toContain(EDGE_GLSL);
    expect(volumeFrag).toContain("cloudEdge(ro, rd, t, skip)");
    expect(volumeFrag).toContain("dt = cappedStep(dt, sig / deep)");
    // v2.13: longer behind cloud that already hides most of it, 2.2 times at most
    expect(volumeFrag).toContain("float deep = 2.2 - 1.2 * T;");
  });
});

describe("Spec 11 v2.10 — the cloud layer's history follows what a pixel shows", () => {
  test("STORM-31: a point on the ground is looked for where last frame's camera saw it while the storm moves; a point of cloud where the cloud was", () => {
    // The storm frame (km) → world (m): turned, and moved 15 m/s along its track between two frames.
    const frameAt = (t: number) => new THREE.Matrix4().makeTranslation(900 + 15 * t, 0, -400).multiply(new THREE.Matrix4().makeRotationY(0.7)).multiply(new THREE.Matrix4().makeScale(1000, 1000, 1000));
    const dt = 1 / 60;
    const [prev, now] = [frameAt(0), frameAt(dt)];
    const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 60_000);
    cam.position.set(1000, 3, -400);
    cam.lookAt(1100, 10, -400);
    cam.updateMatrixWorld();
    const prevVP = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const [cloud, ground] = [new THREE.Matrix4(), new THREE.Matrix4()];
    historyMaps(prevVP, prev, now, cloud, ground);
    // (the shaders pass metres in the storm frame: km × 1000)
    const px = (v: THREE.Vector3) => [((v.x + 1) / 2) * 1920, ((v.y + 1) / 2) * 1080] as const;
    const look = (m: THREE.Matrix4, kmNow: THREE.Vector3) => px(kmNow.clone().multiplyScalar(1000).applyMatrix4(m));
    const off = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const tree = new THREE.Vector3(1010, 8, -396); // world, 11 m from the camera
    const treeKm = tree.clone().applyMatrix4(now.clone().invert());
    const seen = px(tree.clone().applyMatrix4(prevVP));
    expect(off(look(ground, treeKm), seen)).toBeLessThan(0.01);
    expect(off(look(cloud, treeKm), seen)).toBeGreaterThan(5); // (what drew the streaks)
    const puffKm = new THREE.Vector3(0.9, 1.1, -0.2); // fixed in the storm's frame
    const was = px(puffKm.clone().applyMatrix4(prev).applyMatrix4(prevVP));
    expect(off(look(cloud, puffKm), was)).toBeLessThan(0.01);
  });

  test("STORM-31: history and neighbours count only where they saw the same thing, by one rule in every pass", () => {
    expect(sameDepth(0.03, 0.033)).toBe(true); // one tree
    expect(sameDepth(0.03, 0.12)).toBe(false); // a tree, and a wall far behind it
    expect(sameDepth(0.03, 1e4)).toBe(false); // a tree, and the sky
    expect(sameDepth(1e4, 1e4)).toBe(true); // sky and sky
    expect(sameDepth(15, 1e4)).toBe(true); // (v2.13) the horizon's ground, and the sky
    expect(sameDepth(9, 1e4)).toBe(false);
    for (const s of [volumeFrag, resolveFrag]) {
      expect(s).toContain(HISTORY_GLSL);
      expect(s).toMatch(/\? uPrevViewProjG/);
      expect(s).not.toMatch(/texture\(tHist/); // (read plainly, it mixes across an outline)
    }
  });
});

describe("Spec 11 v1.6 — grids rebuilt as the cloud moves", () => {
  const run = (frames: number, stormDt: number, tierEvery = 1, on = true) => {
    const p = new BakePacer();
    const bakes: number[] = [];
    for (let f = 0; f < frames; f++) if (p.due(f, stormDt, tierEvery, on)) bakes.push(f);
    return bakes;
  };
  test("STORM-19: a rebuild once the fastest cloud could have moved 8 m, at most 16 frames apart, never more often than the tier", () => {
    expect(STORM_BAKE.fastestCloud).toBe(40);
    expect(STORM_BAKE.lag).toBe(8);
    // v2.13 (STORM-35): while it waits, 24 m: at real time on a 60 Hz screen that is every 16 frames, as when it stood still
    expect(STORM_BAKE.waitingLag).toBe(24);
    expect(STORM_BAKE.waitingLag / (STORM_BAKE.fastestCloud / 60)).toBeGreaterThan(STORM_BAKE.maxEvery);
    // the first frame always bakes
    expect(run(1, 1 / 60)[0]).toBe(0);
    const every = (bakes: number[], n: number) => {
      expect(bakes.length).toBeGreaterThan(3);
      for (let i = 1; i < bakes.length; i++) expect(bakes[i]! - bakes[i - 1]!).toBe(n);
    };
    // real time at 60 fps: 40 m/s × 1/60 s = 0.67 m a frame, so every 12th frame; at 4× every 3rd
    every(run(120, 1 / 60), 12);
    every(run(60, 4 / 60), 3);
    // at 120 fps 24 frames would pass: no more than 16 do
    every(run(120, 1 / 120), 16);
    // the time-lapse (storm seconds per frame ≫ 0.05): every frame, or every tier step
    expect(run(30, 0.5)).toHaveLength(30);
    const med = run(30, 0.5, 2);
    for (let i = 1; i < med.length; i++) expect(med[i]! - med[i - 1]!).toBe(2);
    // slow storm time: at most 16 frames apart
    every(run(80, 1e-4), 16);
    // pacing off: every frame (or every tier step), as before
    expect(run(30, 1 / 60, 1, false)).toHaveLength(30);
    expect(stormParams.bakePacing).toBe(true);
  });

  test("STORM-19: a rebuild is spread evenly over the frames until the next one: every layer once, in order, the last before the next begins; at once in the time-lapse, on the first frame and after a jump", () => {
    const rng = createRng(5);
    /** Frames of the storm layer's loop: what each did, and what was left over when a rebuild began. */
    const spread = (dts: number[], tierEvery = 1, on = true) => {
      const pacer = new BakePacer();
      const work = new BakeWork();
      const cost = Array.from({ length: 300 }, () => 10 + 190 * rng());
      const total = cost.reduce((a, b) => a + b, 0);
      const order: number[] = [];
      const frames: { share: number; begins: boolean; left: number }[] = [];
      let begun = 0;
      let took = 0;
      const jobs = (n: number): BakeJob[] => cost.map((c, k) => ({ cost: c, run: () => (order.push(1000 * n + k), (took += c)) }));
      dts.forEach((dt, f) => {
        took = 0;
        const begins = pacer.due(f, dt, tierEvery, on);
        const { left } = work;
        if (begins) {
          work.finish();
          work.begin(jobs(begun++));
        }
        work.run(f === 0 ? 1 : pacer.share(dt, tierEvery, on));
        frames.push({ share: took / total, begins, left });
      });
      work.finish();
      expect(order).toEqual(Array.from({ length: begun * 300 }, (_, i) => 1000 * Math.floor(i / 300) + (i % 300)));
      return frames;
    };
    const even = (dt: number, n: number, tier = 1, on = true) => {
      for (const { share, begins, left } of spread(new Array(80).fill(dt), tier, on).slice(1 + n)) {
        if (begins) expect(left).toBe(0);
        // (to the nearest layer)
        expect(Math.abs(share - 1 / n)).toBeLessThan(0.008);
      }
    };
    // Real time at 60 and 120 fps, 4x at 60; slow motion and a pause (16 frames); the lower tiers' steps in the time-lapse; pacing off.
    even(1 / 60, 12);
    even(1 / 120, 16);
    even(4 / 60, 3);
    even(1e-4, 16);
    even(0, 16);
    even(0.5, 2, 2);
    even(0.5, 3, 3);
    even(1 / 60, 1, 1, false);
    // The first frame, and every one of the time-lapse: all of it.
    for (const dts of [[1 / 60], new Array(20).fill(0.5)]) for (const f of spread(dts)) expect(f.share).toBeCloseTo(1, 9);
    // Uneven frames, 8 to 40 ms: a frame does what its own time and the one before it stand for, no more.
    const dts = Array.from({ length: 400 }, () => 0.008 + 0.032 * rng() ** 2);
    spread(dts).forEach((f, i) => {
      if (i) expect(f.share).toBeLessThan(Math.max((40 / 8) * (2 * dts[i]! + dts[i - 1]!), 2 / 16) + 0.01);
    });
    // Dropped (a lost graphics context): nothing of it is done any more.
    const work = new BakeWork();
    let ran = 0;
    work.begin([1, 1, 1].map((cost) => ({ cost, run: () => ran++ })));
    work.run(0.4);
    work.drop();
    work.finish();
    expect([ran, work.left]).toEqual([1, 0]);
  });
});

describe("Spec 11 v2.8 — the tornado's own grid rebuilt as its air moves", () => {
  const { nh } = TORGRID;
  /** The baker with nothing behind it but a list of the layers drawn: 0 to nh − 1 the density's, nh to 2 nh − 1 the shadow's. */
  const make = () => {
    const drawn: number[] = [];
    const uTorA = new THREE.Vector4(0, 0, 0.45, 0), uTorB = new THREE.Vector4(0.05, 0.15, 1, 1), uTorC = new THREE.Vector4(0.13, 0.2, 1, 0);
    const uTorGrid = new THREE.Vector4(0, 0, 1, 1);
    const renderer = {
      setRenderTarget: (rt: THREE.WebGL3DRenderTarget, k: number) => drawn.push(rt.texture === baker.density ? k : nh + k),
    } as unknown as THREE.WebGLRenderer;
    const baker = createTornadoBaker(renderer, () => {}, {}, { uTorA: { value: uTorA }, uTorB: { value: uTorB }, uTorC: { value: uTorC }, uTorGrid: { value: uTorGrid }, uForm: { value: new THREE.Vector4(0, 0, 0, 0) } });
    /** One frame in which the air moves `v` m/s × `dt`: the layers it drew. */
    const frame = (v = 54, dt = 1 / 60, tier = 1, on = true): number[] => {
      drawn.length = 0;
      baker.bake((v * dt) / 1000, tier, on);
      return [...drawn];
    };
    return { baker, frame, uTorA, uTorB, uTorC, uTorGrid };
  };
  const whole = Array.from({ length: 2 * nh }, (_, i) => i);
  /** From a frame that begins a rebuild: how many frames each rebuild takes, every layer once and in order, and the most drawn in one frame. */
  const rebuilds = (frame: () => number[], n: number) => {
    const took: number[] = [];
    let most = 0, layers: number[] = [], frames = 0;
    for (let i = 0; i < 1000 && took.length < n; i++) {
      const d = frame();
      // (a rebuild begins with the frame that draws layer 0, and only after the last one is whole)
      if (d.includes(0) && layers.length) {
        expect(d[0]).toBe(0);
        expect(layers).toEqual(whole);
        took.push(frames);
        layers = [];
        frames = 0;
      }
      layers.push(...d);
      frames++;
      most = Math.max(most, d.length);
    }
    expect(took).toHaveLength(n);
    return { took, most };
  };

  test("STORM-30: rebuilt once the air could have moved half a cell, in even parts, density before shadow; never more often than 2 frames or the tier's step, at least every 16", () => {
    expect(TORNADO_BAKE).toEqual({ lag: 0.5, minEvery: 2, maxEvery: 16 });
    const cases: [v: number, dt: number, tier: number, on: boolean, frames: (halfCell: number) => number][] = [
      [54, 1 / 60, 1, true, (h) => Math.ceil(h / (54 / 60))], // an EF4 at real time
      [54, 1 / 120, 1, true, (h) => Math.ceil(h / (54 / 120))],
      [90, 4 / 60, 1, true, () => 2], // farther than half a cell a frame
      [90, 4 / 60, 3, true, () => 3], // the Low tier
      [54, 0, 1, true, () => 16], // paused
      [54, 1 / 60, 1, false, () => 2], // pacing off: density one frame, shadow the next
    ];
    for (const [v, dt, tier, on, frames] of cases) {
      const t = make();
      expect(t.frame(v, dt, tier, on)).toEqual(whole); // a tornado that has just appeared
      const halfCellM = (1000 * t.uTorGrid.z) / TORGRID.n;
      const want = frames(halfCellM);
      let first = true;
      const { took, most } = rebuilds(() => {
        // (the whole first grid stands until the next rebuild: skip to it)
        let d = t.frame(v, dt, tier, on);
        for (let i = 0; first && !d.length && i < 20; i++) d = t.frame(v, dt, tier, on);
        first = false;
        return d;
      }, 4);
      expect(took, `${v} m/s, ${dt} s, tier ${tier}, ${on}`).toEqual([want, want, want, want]);
      // no frame takes much more than its share
      expect(most).toBeLessThanOrEqual(Math.ceil((1.35 * 2 * nh) / want) + 1);
    }
  });

  test("STORM-30: the grid stays where it was put until the next rebuild; a new tornado, a sudden change and a lost context rebuild all of it at once", () => {
    const t = make();
    expect(t.frame()).toEqual(whole);
    const put = t.uTorGrid.clone();
    expect(put.z).toBeCloseTo(0.13 * 3.3 + 0.08, 9);
    // It drifts 5 cm a frame: the grid moves only when it is rebuilt
    let moves = 0;
    for (let i = 0; i < 40; i++) {
      t.uTorA.x += 1e-4;
      const before = t.uTorGrid.clone();
      const d = t.frame();
      if (!t.uTorGrid.equals(before)) {
        moves++;
        expect(d[0]).toBe(0);
        expect(t.uTorGrid.x).toBeCloseTo(t.uTorA.x / 2, 12);
      }
      expect(d.length).toBeLessThan(nh);
    }
    expect(moves).toBeGreaterThan(4);
    expect(moves).toBeLessThan(12);
    // Its size jumps (a slider, a new strength), also while paused
    t.uTorC.x = 0.3;
    expect(t.frame(54, 0)).toEqual(whole);
    expect(t.uTorGrid.z).toBeCloseTo(0.3 * 3.3 + 0.08 + 0.5 * Math.hypot(t.uTorA.x, t.uTorA.y), 9);
    expect(t.frame(54, 0).length).toBeLessThan(nh);
    // A lost graphics context, back
    t.baker.reset();
    expect(t.frame(54, 0)).toEqual(whole);
    // Gone and back: nothing while there is none, then all of it
    t.uTorB.w = 0;
    for (let i = 0; i < 20; i++) expect(t.frame()).toEqual([]);
    t.uTorB.w = 1;
    expect(t.frame()).toEqual(whole);
  });
});

describe("Spec 11 v2.0 — the storm steers the tornado", () => {
  const ef4 = TORNADO_PRESETS.find((p) => p.id === "ef4-wedge")!.params;
  const run = (seconds: number, extra: Record<string, unknown> = {}) => {
    const sim = noTrack(createSim({ buildings: false, track: "storm" }, 7, { ...ef4, heading: 50, ...extra }));
    const snaps = [sim.snapshot];
    const steps = Math.round(seconds / sim.dt);
    for (let i = 0; i < steps; i++) {
      sim.advance(sim.dt);
      snaps.push(sim.snapshot);
    }
    return { sim, snaps };
  };
  const timing = { tUp: ef4.tUp!, tMature: ef4.tMature!, tRope: ef4.tRope! };
  const life = timing.tUp + timing.tMature + timing.tRope;
  let whole: ReturnType<typeof run> | undefined;
  /** One whole life on the storm's track, shared by the tests (≈44,000 steps). */
  const wholeRun = () => (whole ??= run(life));

  test("STORM-12: the storm moves along the Direction setting at the preset's speed, steadily", () => {
    const { snaps } = wholeRun();
    const a = (50 * Math.PI) / 180;
    for (const s of snaps) {
      expect(s.storm!.vel.x).toBeCloseTo(Math.cos(a) * ef4.translationSpeed!, 12);
      expect(s.storm!.vel.z).toBeCloseTo(-Math.sin(a) * ef4.translationSpeed!, 12);
    }
    // the storm frame turns its motion onto STORM_MOTION
    const ang = stormFrameAngle(snaps[0]!.storm!.vel);
    const m = worldToStormKm(snaps[0]!.storm!.vel.x, snaps[0]!.storm!.vel.z, ang);
    expect(Math.atan2(m[1], m[0])).toBeCloseTo(Math.atan2(STORM_MOTION[1], STORM_MOTION[0]), 12);
  });

  test("STORM-20: from formation through maturity the tornado moves with the storm, under the wall cloud", () => {
    const snaps = wholeRun().snaps.filter((s) => s.time <= timing.tUp + timing.tMature);
    for (const s of snaps) {
      const st = s.storm!;
      expect(Math.abs(s.tornado.velocity.x - st.vel.x)).toBeLessThanOrEqual(1e-9 * Math.hypot(st.vel.x, st.vel.z));
      expect(Math.abs(s.tornado.velocity.z - st.vel.z)).toBeLessThanOrEqual(1e-9 * Math.hypot(st.vel.x, st.vel.z));
      expect(st.offset.x).toBe(0);
      expect(st.offset.z).toBe(0);
      expect(s.tornado.center.x).toBe(st.meso.x + st.offset.x);
      expect(s.tornado.center.z).toBe(st.meso.z + st.offset.z);
    }
  });

  test("STORM-21: in the occlusion the tornado drifts rear-left: a 47° left turn at 85 % speed, smoothly", () => {
    const { snaps } = wholeRun();
    const V = ef4.translationSpeed!;
    for (const s of snaps) {
      const st = s.storm!;
      const want = driftVelocity(s.time, timing, { x: st.vel.x / V, z: st.vel.z / V }, V);
      const rel = { x: s.tornado.velocity.x - st.vel.x, z: s.tornado.velocity.z - st.vel.z };
      const scale = Math.max(1e-12, Math.hypot(want.x, want.z));
      if (scale > 1e-9) expect(Math.hypot(rel.x - want.x, rel.z - want.z) / scale).toBeLessThan(1e-6);
      else expect(Math.hypot(rel.x, rel.z)).toBeLessThan(1e-9);
    }
    // once k = 1: the track's turn and speed
    const late = snaps.find((s) => occlusionK(s.time, timing) === 1)!;
    const v = late.tornado.velocity;
    const sv = late.storm!.vel;
    const turn = (Math.atan2(-v.z, v.x) - Math.atan2(-sv.z, sv.x)) * (180 / Math.PI); // + = left (counter-clockwise from above)
    expect(turn).toBeGreaterThan(45);
    expect(turn).toBeLessThan(49);
    expect(Math.hypot(v.x, v.z) / V).toBeGreaterThan(0.83);
    expect(Math.hypot(v.x, v.z) / V).toBeLessThan(0.87);
    // continuous: no jump in position or velocity from one step to the next
    for (let i = 1; i < snaps.length; i++) {
      const a = snaps[i - 1]!.tornado;
      const b = snaps[i]!.tornado;
      expect(Math.hypot(b.center.x - a.center.x, b.center.z - a.center.z)).toBeLessThan(1.01 * V * (1 / 120) * 1.2 + 1e-9);
      expect(Math.hypot(b.velocity.x - a.velocity.x, b.velocity.z - a.velocity.z)).toBeLessThan(0.05);
    }
  });

  test("STORM-22: one life: the storm's life follows the tornado's, and the drawn tornado is the sim's", () => {
    expect(stormLife(0, timing)).toBe(0.22);
    expect(stormLife(timing.tUp + timing.tMature, timing)).toBeCloseTo(0.62, 12);
    expect(stormLife(life, timing)).toBeCloseTo(0.9, 12);
    expect(stormLife(life, timing)).toBe(0.9); // (after it: STORM-32)
    // monotonic through the tornado
    let last = -1;
    for (let t = 0; t <= life; t += 1) {
      const l = stormLife(t, timing);
      expect(l).toBeGreaterThanOrEqual(last);
      last = l;
    }
    // the storm frame's drawn tornado sits at the sim's offset (within 1 m)
    const { snaps } = wholeRun();
    const s = snaps[snaps.length - 1]!;
    const st = s.storm!;
    expect(Math.hypot(st.offset.x, st.offset.z)).toBeGreaterThan(300);
    const a = stormFrameAngle(st.vel);
    const km = worldToStormKm(st.offset.x, st.offset.z, a);
    const back = new THREE.Vector3(km[0] * 1000, 0, -km[1] * 1000).applyMatrix4(new THREE.Matrix4().makeRotationY(a).invert());
    expect(Math.hypot(st.meso.x + back.x - s.tornado.center.x, st.meso.z + back.z - s.tornado.center.z)).toBeLessThan(1);
    // and the structure's wall cloud follows it (skeleton takes the sim's offset)
    expect(stormState(0.8, PRESETS.Classic, km).torPos).toEqual(km);
    expect(stormState(0.8, PRESETS.Classic, km).sk.wall[0]).toBeCloseTo(0.7 + km[0], 12);
  });

  test("STORM-32: after the tornado its drift eases out and ends; from then on it stays where it is in the storm", () => {
    // (a short-lived tornado, so that the sim gets well past its end)
    const short = { tUp: 2, tMature: 2, tRope: 10 };
    const end = 14;
    const ease = 0.2 * short.tRope;
    const { snaps } = run(end + 20, short);
    const V = ef4.translationSpeed!;
    for (let i = 1; i < snaps.length; i++) {
      const a = snaps[i - 1]!.tornado.velocity;
      const b = snaps[i]!.tornado.velocity;
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.1); // no jump, at its end or after
    }
    const at = (t: number) => snaps.find((s) => s.time >= t - 1e-6)!;
    const dead = at(end).storm!.offset;
    const rest = at(end + ease + 0.1).storm!.offset;
    expect(Math.hypot(rest.x - dead.x, rest.z - dead.z)).toBeLessThan(0.75 * V * ease * 0.51);
    for (const s of snaps.filter((q) => q.time > end + ease + 0.1)) {
      expect(s.storm!.offset).toEqual(rest);
      expect(s.tornado.velocity.x).toBeCloseTo(s.storm!.vel.x, 12);
      expect(s.tornado.velocity.z).toBeCloseTo(s.storm!.vel.z, 12);
    }
    // while there is a tornado the drift is what it was: its whole displacement over a life
    const d = { x: 1, z: 0 };
    const tot = driftTotal(timing, d, V);
    let x = 0;
    for (let i = 0; i < life * 100; i++) x += driftVelocity((i + 0.5) / 100, timing, d, V).x / 100;
    expect(x).toBeCloseTo(tot.x, 1);
  });

  test("STORM-32: the storm keeps its shape after the tornado: no hook drawn out to where a dead tornado would have got to", () => {
    // every strength preset that has a rope-out, in the wide EF4's storm and the others'
    for (const p of TORNADO_PRESETS) {
      const t = { tUp: p.params.tUp!, tMature: p.params.tMature!, tRope: p.params.tRope! };
      const V = p.params.translationSpeed!;
      const L = t.tUp + t.tMature + t.tRope;
      const angle = stormFrameAngle({ x: V, z: 0 });
      const stateAt = (T: number) => {
        let x = 0;
        let z = 0;
        for (let s = 0; s < T; s += 0.1) {
          const v = driftVelocity(s, t, { x: 1, z: 0 }, V);
          x += v.x * 0.1;
          z += v.z * 0.1;
        }
        const l = stormLife(T, t);
        return stormAt(growthSimple(LCS.torStart + Math.min(T, L) / 60, L / 60, l), l, PRESETS.Classic, 1.2, p.params.rMax!, worldToStormKm(x, z, angle)).st;
      };
      /** How far to the storm's rear (west, km) there is rain of 20 dBZ or more, south of its core. */
      const rear = (st: StormState): number => {
        for (let x = -24; x < 0; x += 0.5) for (let y = -12; y < 4; y += 0.5) if (dbz(precipFields(x, y, st, 0)[0]) >= 20) return -x;
        return 0;
      };
      const dead = stateAt(L);
      for (const after of [600, 1200]) {
        const later = stateAt(L + after);
        expect(Math.hypot(later.torPos[0] - dead.torPos[0], later.torPos[1] - dead.torPos[1])).toBeLessThan(1.5);
        expect(rear(later)).toBeLessThanOrEqual(rear(dead) + 0.5);
      }
    }
  });

  test("STORM-32: the storm's life goes on after the tornado, by one rule in both modes, and says the tornado is gone", () => {
    expect(stormLife(life + 1e-3, timing)).toBeCloseTo(0.9, 6);
    expect(stormLife(life + 300, timing)).toBeCloseTo(0.935, 6);
    expect(stormLife(life + 600, timing)).toBeCloseTo(0.97, 12);
    expect(stormLife(life + 1200, timing)).toBeCloseTo(0.97, 12);
    for (const after of [1, 120, 300, 600, 1200]) {
      const cycle = growthSimple(LCS.torStart + (life + after) / 60, life / 60, null).life;
      expect(stormLife(life + after, timing)).toBeCloseTo(cycle, 9);
    }
    expect(stormState(stormLife(life - 1, timing), PRESETS.Classic).stage).toBe("Rope-out");
    for (const after of [0, 1, 120, 1200]) expect(stormState(stormLife(life + after, timing), PRESETS.Classic).stage).toBe("Dissipated");
    // the mature storm's clock takes it from the sim
    const clock = new StormClock();
    expect(clock.step(life + 600, life, 1 / 60, () => {}, stormLife(life + 600, timing)).life).toBeCloseTo(0.97, 12);
  });

  test("STORM-23: the storm's track is computed in the sim on its fixed step: the same in any frame chunks", () => {
    const a = createSim({ buildings: false, track: "storm" }, 3, { ...ef4 });
    const b = createSim({ buildings: false, track: "storm" }, 3, { ...ef4 });
    for (let i = 0; i < 16; i++) a.advance(0.25); // (a frame's sim time is capped at maxFrameDt)
    for (let i = 0; i < 4 * 60; i++) b.advance(1 / 60);
    expect(a.snapshot.step).toBe(b.snapshot.step);
    expect(a.snapshot.storm).toEqual(b.snapshot.storm);
    expect(a.snapshot.tornado.center).toEqual(b.snapshot.tornado.center);
  });
});

describe("Spec 11 v2.0 — storm winds at the ground", () => {
  const stateFor = (name: PresetName, rfdWindK = 1) => {
    const g = growthSimple(LCS.torStart + 2, 6, 0.5);
    const { st } = stormAt(g, 0.5, PRESETS[name], PRESETS[name].baseH, 300, [0, 0]);
    st.rfdWindK = rfdWindK;
    return st;
  };
  /** The RFD surge's peak (v2.2): 1.5 km down the rear-flank gust front, 0.6 km behind it (to its
   *  right looking down it). */
  const rfdPeak = (st: ReturnType<typeof stateFor>): [number, number] => {
    const [ax, ay] = st.sk.rfgf[0]!;
    const [bx, by] = st.sk.rfgf[1]!;
    const L = Math.hypot(bx! - ax!, by! - ay!);
    const ux = (bx! - ax!) / L;
    const uy = (by! - ay!) / L;
    return [ax! + STORM_SURFACE.rfdAlong * ux + STORM_SURFACE.rfdBehind * uy, ay! + STORM_SURFACE.rfdAlong * uy - STORM_SURFACE.rfdBehind * ux];
  };

  test("STORM-24: inflow 10 m/s 80° left of the motion; outflow under the rain replaces it; the RFD's surge; no mesocyclone or tornado", () => {
    const st = stateFor("Classic");
    const cold = groundCold(st, 0);
    // the warm sector, far from the rain and the RFD
    const [cp0] = sampleGroundCold(cold, 10, -10);
    expect(cp0).toBe(0);
    const w = surfaceWind(10, -10, st, cold);
    expect(Math.hypot(w[0], w[1])).toBeCloseTo(10, 1);
    const left = (Math.atan2(w[1], w[0]) - Math.atan2(STORM_MOTION[1], STORM_MOTION[0])) * (180 / Math.PI);
    expect(Math.abs(left - 80)).toBeLessThan(1);
    // under the forward-flank core the outflow replaces the inflow
    const [cx, cy] = st.sk.core;
    const [cp, ou, ov] = sampleGroundCold(cold, cx, cy);
    expect(cp).toBeGreaterThan(0.99);
    const wc = surfaceWind(cx, cy, st, cold);
    expect(Math.hypot(wc[0] - ou, wc[1] - ov)).toBeLessThan(0.2);
    expect(Math.hypot(wc[0] - INFLOW[0], wc[1] - INFLOW[1])).toBeGreaterThan(5);
    // the RFD's surge: its peak (1.5 km down the rear-flank gust front, 0.6 km behind), by type,
    // at full development; half the weight at half
    for (const [name, k] of [["LP", 0.7], ["Classic", 1], ["HP", 1.2]] as const) {
      const s = stateFor(name);
      const p = surfaceWind(...rfdPeak(s), s, groundCold(s, 0));
      expect(Math.abs(Math.hypot(p[0], p[1]) / (30 * k) - 1)).toBeLessThan(0.02);
    }
    const [px, py] = rfdPeak(st);
    frontPlace(px, py, st.sk.rfgf, -1);
    expect(FRONT.s).toBeCloseTo(STORM_SURFACE.rfdBehind, 9);
    expect(FRONT.a).toBeCloseTo(STORM_SURFACE.rfdAlong, 9);
    const half = stateFor("Classic", 0.5);
    const full = surfaceWind(px, py, st, cold);
    const base = surfaceWind(px, py, stateFor("Classic", 0), cold);
    const h = surfaceWind(px, py, half, cold);
    expect(h[0]).toBeCloseTo((base[0] + full[0]) / 2, 9);
    expect(h[1]).toBeCloseTo((base[1] + full[1]) / 2, 9);
    // neither the mesocyclone's rotation nor the tornado's is in it
    const noRot = { ...st, mesoV: 0, torV: 0, torPos: [3, 3] as [number, number] };
    for (const [x, y] of [[0, 0], [1, 1], [px, py], [4, 2]] as const) expect(surfaceWind(x, y, noRot, cold)).toEqual(surfaceWind(x, y, st, cold));
  });

  test("STORM-29: the gust fronts bound the air masses: inflow between them, the forward-flank outflow and the RFD behind them", () => {
    for (const life of [0.5, 0.85]) {
      // at maturity, and at the occlusion (the rear-flank front wrapped round to the south-east)
      const g = growthSimple(LCS.torStart + 2, 6, 0.5);
      const { st } = stormAt(g, life, PRESETS.Classic, PRESETS.Classic.baseH, 300, [0, 0]);
      st.rfdWindK = 1;
      const cold = groundCold(st, 0);
      const side = (x: number, y: number) => {
        frontPlace(x, y, st.sk.ffgf, 1);
        const sF = FRONT.s;
        frontPlace(x, y, st.sk.rfgf, -1);
        return { sF, sR: FRONT.s };
      };
      let warmUnderRain = 0;
      let rfdCold = 0;
      for (let y = -6; y <= 6; y += 0.25)
        for (let x = -6; x <= 6; x += 0.25) {
          const { sF, sR } = side(x, y);
          const [w, kind] = surfaceWindKind(x, y, st, cold);
          const echo = sampleGroundCold(cold, x, y)[0];
          if (sF < -STORM_SURFACE.front && sR < -STORM_SURFACE.front) {
            // the warm sector: no cold air and no surge, even under the hook's rain
            expect(kind).toBe(KIND_INFLOW);
            expect(Math.hypot(w[0] - INFLOW[0], w[1] - INFLOW[1])).toBeLessThan(1e-9);
            if (echo > 0.5) warmUnderRain++;
          } else if (sR > STORM_SURFACE.front && sR - sF > STORM_SURFACE.front && echo > 0.5) {
            // the cold air behind the rear-flank front is the RFD's
            expect(kind).toBe(KIND_RFD);
            rfdCold++;
          }
        }
      expect(warmUnderRain).toBeGreaterThan(20); // the rain reaches the warm sector: the fronts bound it
      expect(rfdCold).toBeGreaterThan(20);
      if (life !== 0.5) continue;
      // round the mesocyclone, 1 km out: the inflow right-front, the RFD rear-right, the
      // forward-flank outflow north of its front under the rain
      const motion = Math.atan2(STORM_MOTION[1], STORM_MOTION[0]);
      const at = (deg: number) => surfaceWindKind(Math.cos(motion + (deg * Math.PI) / 180), Math.sin(motion + (deg * Math.PI) / 180), st, cold)[1];
      expect(at(-45)).toBe(KIND_INFLOW);
      expect(at(-135)).toBe(KIND_RFD);
      expect(at(60)).toBe(KIND_OUTFLOW);
    }
  });

  test("STORM-25: the grid matches the analytic field and is rebuilt every second of sim time", () => {
    const st = stateFor("Classic");
    const cold = groundCold(st, 0);
    const grid = buildSurfaceGrid(st, 0, 1);
    for (let j = 0; j < grid.n; j += 7)
      for (let i = 0; i < grid.n; i += 7) {
        const w = surfaceWind(grid.x0 + i * grid.d, grid.y0 + j * grid.d, st, cold);
        expect(Math.hypot(grid.u[j * grid.n + i]! - w[0], grid.v[j * grid.n + i]! - w[1])).toBeLessThan(0.5);
      }
    // anywhere: a storm frame at 30° and 2 km off the origin, sampled at random world points
    const a = 0.5;
    const S = makeStormSurface(grid, 2000, -1000, Math.cos(a), Math.sin(a));
    let worst = 0;
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // within 17 km of the mesocyclone: the farthest a point of the 12 km map can be from one on it
    for (let k = 0; k < 4000; k++) {
      const rr = 17000 * Math.sqrt(rnd());
      const th = 2 * Math.PI * rnd();
      const wx = S.mesoX + rr * Math.cos(th);
      const wz = S.mesoZ + rr * Math.sin(th);
      const [e, n] = worldToStormKm(wx - S.mesoX, wz - S.mesoZ, a);
      const w = surfaceWind(e, n, st, cold);
      const world = { x: S.cos * w[0] + S.sin * w[1], z: S.sin * w[0] - S.cos * w[1] };
      const got = sampleSurface(S, wx, wz);
      worst = Math.max(worst, Math.hypot(got.x - world.x, got.z - world.z));
    }
    expect(worst).toBeLessThan(1.5);
    // in the sim: rebuilt at each whole second, the same grid between
    const sim = createSim({ buildings: false, track: "storm", stormWinds: true }, 1, { ...TORNADO_PRESETS.find((p) => p.id === "ef3-strong")!.params });
    const versions: [number, number][] = [];
    for (let i = 0; i < 12; i++) {
      sim.advance(0.25);
      versions.push([sim.snapshot.time, sim.snapshot.tornado.storm!.grid.version]);
    }
    for (const [t, v] of versions) expect(v).toBe(Math.floor(t + 1e-9));
  });
});

describe("Spec 11 v2.1 — where the storm's ground winds reach", () => {
  test("STORM-28: the hot zone holds every node at U_hot; houses and trees in it are checked beyond the damage range, those in neither are not", () => {
    const g = growthSimple(LCS.torStart + 2, 6, 0.5);
    const { st } = stormAt(g, 0.5, PRESETS.Classic, 1.2, 300, [0, 0]);
    st.rfdWindK = 1;
    const grid = buildSurfaceGrid(st, 0, 1, 3);
    expect(grid.hot).not.toBeNull();
    const h = grid.hot!;
    let hotNodes = 0;
    for (let j = 0; j < grid.n; j++)
      for (let i = 0; i < grid.n; i++) {
        const q = j * grid.n + i;
        if (Math.hypot(grid.u[q]!, grid.v[q]!) < STORM_SURFACE.hot) continue;
        hotNodes++;
        expect(Math.hypot(grid.x0 + i * grid.d - h.x, grid.y0 + j * grid.d - h.y)).toBeLessThanOrEqual(h.r);
      }
    expect(hotNodes).toBeGreaterThan(10);
    // only the RFD: centred near its surge's peak (v2.2: 1.5 km down the rear-flank gust front,
    // 0.6 km behind it), ~4–5 km across
    const [ax, ay] = st.sk.rfgf[0]!;
    const [bx, by] = st.sk.rfgf[1]!;
    const L = Math.hypot(bx - ax, by - ay);
    const peak = [ax + (1.5 * (bx - ax) + 0.6 * (by - ay)) / L, ay + (1.5 * (by - ay) - 0.6 * (bx - ax)) / L];
    expect(Math.hypot(h.x - peak[0]!, h.y - peak[1]!)).toBeLessThan(0.6);
    expect(h.r).toBeLessThan(2.6);
    // the RFD undeveloped: no hot zone
    const calm = { ...st, rfdWindK: 0 };
    expect(buildSurfaceGrid(calm, 0, 1).hot).toBeNull();

    // In a town (EF2, straight track): put the RFD over the town's middle mid-run
    const params = { ...TORNADO_PRESETS.find((p) => p.id === "ef2-cone")!.params, tUp: 0, tMature: 600, tRope: 0 };
    const probe = createSim({ buildings: false, stormWinds: true, start: { x: 0, z: 0 } }, 1, params);
    probe.advance(0.25);
    const hz0 = hotZoneWorld(probe.snapshot.tornado.storm)!;
    const c0 = probe.snapshot.tornado.center;
    const mid = { x: 0, z: 0 }; // (the grid of blocks is centred there)
    const v = probe.snapshot.tornado.velocity;
    const T = 3;
    const start = { x: mid.x - (hz0.x - c0.x) - v.x * T, z: mid.z - (hz0.z - c0.z) - v.z * T };
    const sim = createSim({ stormWinds: true, start }, 1, params);
    const range = DAMAGE_RANGE_RMAX * sim.snapshot.tornado.rMax;
    const B = sim.world.buildings;
    const trees = sim.world.trees!;
    const everHotB = new Uint8Array(B.length);
    const everNearB = new Uint8Array(B.length);
    const nT = trees.specs.length;
    const everHotT = new Uint8Array(nT);
    const everNearT = new Uint8Array(nT);
    for (let k = 0; k < (T + 2) * 30; k++) {
      sim.advance(1 / 30);
      const s = sim.snapshot.tornado;
      const hz = hotZoneWorld(s.storm);
      const mark = (x: number, z: number, hot: Uint8Array, near: Uint8Array, i: number) => {
        if (Math.hypot(x - s.center.x, z - s.center.z) <= range) near[i] = 1;
        if (hz && Math.hypot(x - hz.x, z - hz.z) <= hz.r) hot[i] = 1;
      };
      for (let i = 0; i < B.length; i++) mark(B[i]!.x, B[i]!.z, everHotB, everNearB, i);
      for (let i = 0; i < nT; i++) mark(trees.specs[i]!.x, trees.specs[i]!.z, everHotT, everNearT, i);
    }
    let hotOnlyB = 0;
    let hotOnlyFeltB = 0;
    for (let i = 0; i < B.length; i++) {
      const felt = B[i]!.peakMph > 0;
      if (!everNearB[i] && !everHotB[i]) expect(felt).toBe(false);
      if (!everNearB[i] && everHotB[i]) {
        hotOnlyB++;
        if (felt) hotOnlyFeltB++;
      }
    }
    expect(hotOnlyB).toBeGreaterThan(20);
    expect(hotOnlyFeltB).toBe(hotOnlyB);
    let hotOnlyT = 0;
    let hotOnlyFeltT = 0;
    for (let i = 0; i < nT; i++) {
      const felt = trees.states[i]!.peakWind > 0;
      if (!everNearT[i] && !everHotT[i]) expect(felt).toBe(false);
      if (!everNearT[i] && everHotT[i]) {
        hotOnlyT++;
        if (felt) hotOnlyFeltT++;
      }
    }
    expect(hotOnlyT).toBeGreaterThan(20);
    expect(hotOnlyFeltT).toBe(hotOnlyT);
  }, 120_000);
});

describe("Spec 11 v2.3 — storm winds aloft", () => {
  // A storm frame turned 30° from the world's axes, moving at twice the reference speed.
  const a = 0.5236;
  const c = Math.cos(a), s = Math.sin(a);
  const k = 2;
  const base: AloftStorm = {
    mx: 1000, mz: -2000, c, s, vx: 0, vz: 0, k,
    meso: 28, wu: 40, ru: 3000, ue: 1600, un: -500, te: 0.29, tn: 0.13, zb: 450,
    // the tornado far from every point tested, so its column adds nothing there
    tx: 1e6, tz: 1e6, tvx: 0, tvz: 0, rMax: 200, wCore: 30, b: 0,
  };
  // the storm's ground velocity is its motion along the storm frame's STORM_MOTION (world axes)
  const toWorld = (e: number, n: number): [number, number] => [c * e + s * n, s * e - c * n];
  const [vx, vz] = toWorld(STORM_MOTION[0] * k, STORM_MOTION[1] * k);
  const S: AloftStorm = { ...base, vx, vz };
  /** World point at storm-frame (e, n) metres from the mesocyclone. */
  const at = (e: number, n: number): [number, number] => {
    const [dx, dz] = toWorld(e, n);
    return [S.mx + dx, S.mz + dz];
  };
  /** Storm-frame components (east, north) of a world vector. */
  const toStorm = (x: number, z: number): [number, number] => [c * x + s * z, s * x - c * z];

  test("STORM-26: hodograph keys scaled with the storm's speed; the updraft zero at the ground and the tropopause, W_u mid-way on its tilted axis; air on the updraft's axis rides its tilt, on the tornado's axis moves with the tornado; the core updraft fades over 2 km; ρ(z) (v2.3)", () => {
    const out = { x: 0, y: 0, z: 0 };
    // Environment: far outside the updraft (f_u ~ 0) and above the mesocyclone's top, or below its bottom.
    const far = at(-40000, 40000);
    for (const [z, e, n] of [[500, 1.5, 15], [9000, 24, 10.775], [10000, 26, 11.7], [11500, 26, 11.7]] as const) {
      // 500 m and 9–11.5 km: no mesocyclone there (1–8 km); far from the updraft
      windAloft(S, far[0], z, far[1], out);
      const [ue, un] = toStorm(out.x, out.z);
      expect(ue).toBeCloseTo(e * k, 1);
      expect(un).toBeCloseTo(n * k, 1);
      expect(Math.abs(ue / (e * k) - 1)).toBeLessThan(0.01);
      expect(Math.abs(un / (n * k) - 1)).toBeLessThan(0.01);
      expect(hodographAt(z)[0]).toBeCloseTo(e, 9);
    }
    // Updraft on its tilted axis: the axis at height z is the base plus the tilt above the cloud base.
    const axis = (z: number) => at(S.ue + S.te * Math.max(z - S.zb, 0), S.un + S.tn * Math.max(z - S.zb, 0));
    const wOn = (z: number) => {
      const [x, wz] = axis(z);
      return windAloft(S, x, z, wz, out).y;
    };
    expect(Math.abs(wOn(6000) / S.wu - 1)).toBeLessThan(0.02);
    expect(Math.abs(wOn(0))).toBeLessThan(1e-9);
    expect(Math.abs(wOn(12000))).toBeLessThan(1e-9);
    expect(wOn(13000)).toBe(0);
    // ~10–20 m/s at 1–2 km, as observed in tornadic supercells
    expect(wOn(1000)).toBeGreaterThan(9);
    expect(wOn(2000)).toBeLessThan(21);
    // off the axis by R_u: e⁻¹ of it
    {
      const z = 6000;
      const [x, wz] = at(S.ue + S.te * (z - S.zb) + S.ru, S.un + S.tn * (z - S.zb));
      expect(windAloft(S, x, z, wz, out).y / S.wu).toBeCloseTo(Math.exp(-1), 6);
    }
    // On the updraft's axis (no mesocyclone swirl there): storm-relative wind = tilt × w.
    for (const z of [600, 3000, 7000]) {
      const [x, wz] = axis(z);
      windAloft(S, x, z, wz, out);
      const [re, rn] = toStorm(out.x - S.vx, out.z - S.vz);
      expect(Math.abs(re - S.te * out.y)).toBeLessThan(1e-9 * (1 + Math.abs(re)));
      expect(Math.abs(rn - S.tn * out.y)).toBeLessThan(1e-9 * (1 + Math.abs(rn)));
    }
    // The tornado's column: on its axis at the cloud base the air moves with the tornado; its core
    // updraft is its value at the base, fading over 2 km.
    const [tx, tz] = at(-3000, 3000);
    const T: AloftStorm = { ...S, tx, tz, tvx: 3, tvz: -11, b: 0 };
    const noTor: AloftStorm = { ...T, wCore: 0, tx: 1e6, tz: 1e6 };
    windAloft(T, tx, T.zb, tz, out);
    expect(Math.abs(out.x - 3)).toBeLessThan(1e-9);
    expect(Math.abs(out.z + 11)).toBeLessThan(1e-9);
    for (const dz of [0, 1000, 2000, 4000]) {
      const z = T.zb + dz;
      const w = windAloft(T, tx, z, tz, out).y - windAloft(noTor, tx, z, tz, out).y;
      expect(Math.abs(w - T.wCore * Math.exp(-dz / 2000))).toBeLessThan(1e-9);
    }
    // ρ(z)
    expect(airDensity(0)).toBeCloseTo(1.2, 12);
    expect(airDensity(8500)).toBeCloseTo(1.2 / Math.E, 12);
  });

  test("STORM-26, WIND-37: at the cloud base the tornado hands its updraft over without a jump, one- and two-celled, weak and strong, base 250 m to 2.5 km (v2.11)", async () => {
    const { coreUpdraft, twoCellBlend, updraftDepthFor, windAt } = await import("../../src/core/wind/windField");
    const { baseState } = await import("../helpers");
    const out = { x: 0, y: 0, z: 0 };
    for (const zb of [250, 400, 500, 1200, 2500])
      for (const [vMax, rMax] of [[6, 40], [27, 70], [44, 170], [60, 300], [79, 350]] as const) {
        const s = baseState({ vMax, rMax, updraftMax: 30, center: { x: 500, z: -300 }, velocity: { x: 3, z: -11 }, updraftDepth: updraftDepthFor(zb) });
        const T: AloftStorm = { ...S, zb, tx: 500, tz: -300, tvx: 3, tvz: -11, rMax, wCore: coreUpdraft(s), b: twoCellBlend(s) };
        const none: AloftStorm = { ...T, wCore: 0 };
        for (const x of [0, 0.4, 0.8, 1, 1.5, 2]) {
          const px = 500 + x * rMax;
          const below = windAt({ x: px, y: zb - 1e-6, z: -300 }, s, "open");
          const above = windAloft(T, px, zb, -300, out).y - windAloft(none, px, zb, -300, out).y;
          expect(Math.abs(above - below.y), `${zb} m, V ${vMax}, x ${x}`).toBeLessThan(1e-5);
        }
      }
  });
});
