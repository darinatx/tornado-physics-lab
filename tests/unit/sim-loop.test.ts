import { afterAll, describe, expect, test } from "vitest";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { createSim, type Sim } from "../../src/sim/loop";
import { createRng } from "../../src/sim/rng";
import { PRESETS } from "../../src/config/presets";
import { allFailures } from "../../src/core/damage/building";
import { applyFailures, countParts, eachPart, newFailures } from "../../src/core/damage/parts";
import type { Building, FailureRecord, QueuedImpact } from "../../src/core/damage/types";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import { ChangeLog } from "../../src/sim/changes";
import { createLocalBackend } from "../../src/sim/detailBackend";
import { hostServices } from "../../src/sim/simServices";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import type { ToHost } from "../../src/sim/simMirror";
import { initRapier } from "../../src/sim/structureWorld";
import { defaultParams } from "../../src/sim/types";
import { stormLife } from "../../src/core/storm/steering";
import { StormClock } from "../../src/sim/stormClock";
import { watchHandover } from "../harness/handover";
import { baseState } from "../helpers";

/** An EF4's winds in an 80 m core, mature from the first step, reaching the town's centre at 4 s. */
const EF4_CORE = { ...PRESETS.find((p) => p.id === "ef4-wedge")!.params, rMax: 80, heading: 0, tUp: 0, tMature: 600, tRope: 0 };
const EF4_START = { x: -4 * EF4_CORE.translationSpeed!, z: 0 };

describe("Spec 08 — simulation loop", () => {
  test("SIM-01: same state however elapsed time is split", () => {
    const a = createSim();
    const b = createSim();
    a.advance(0.25);
    for (let i = 0; i < 15; i++) b.advance(1 / 60);
    expect(a.snapshot.step).toBe(b.snapshot.step);
    expect(Math.abs(a.snapshot.tornado.center.x - b.snapshot.tornado.center.x)).toBeLessThan(1e-9);
    expect(Math.abs(a.snapshot.tornado.center.z - b.snapshot.tornado.center.z)).toBeLessThan(1e-9);
    expect(a.snapshot).toEqual(b.snapshot);
  });

  test("SIM-02: real elapsed time per frame is clamped", () => {
    const s = createSim({ buildings: false });
    s.advance(10);
    expect(s.time).toBeCloseTo(SIM_DEFAULTS.maxFrameDt, 9);
  });

  test("SIM-03: alpha is always in [0, 1)", () => {
    const s = createSim({ buildings: false });
    for (let i = 0; i < 500; i++) {
      const { alpha } = s.advance(((i * 7919) % 97) / 1000);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThan(1);
    }
  });

  test("SIM-04: same seed gives identical runs; different seeds differ", () => {
    const a = createSim({}, 42);
    const b = createSim({}, 42);
    for (let i = 0; i < 50; i++) {
      a.advance(0.02);
      b.advance(0.02);
    }
    expect(a.snapshot).toEqual(b.snapshot);
    const seqA = Array.from({ length: 5 }, a.rng);
    const seqB = Array.from({ length: 5 }, b.rng);
    expect(seqA).toEqual(seqB);
    const r1 = createRng(1);
    const r2 = createRng(2);
    expect(Array.from({ length: 5 }, r1)).not.toEqual(Array.from({ length: 5 }, r2));
  });

  test("SIM-05: setParams takes effect at the next step", () => {
    const s = createSim({ buildings: false });
    s.advance(1);
    const before = s.snapshot;
    s.setParams({ alpha: 0.9 });
    expect(s.snapshot.tornado.alpha).toBe(before.tornado.alpha);
    s.advance(SIM_DEFAULTS.dt);
    expect(s.snapshot.tornado.alpha).toBe(0.9);
  });

  test("SIM-06: straight path at the translation speed", () => {
    const s = createSim({ buildings: false }, 1, { translationSpeed: 15, turnRate: 0 });
    const start = s.snapshot.tornado.center;
    const pts = [];
    for (let i = 0; i < 40; i++) {
      s.advance(0.25);
      pts.push(s.snapshot.tornado.center);
    }
    const end = pts[pts.length - 1]!;
    const dist = Math.hypot(end.x - start.x, end.z - start.z);
    expect(s.time).toBeCloseTo(10, 9);
    expect(Math.abs(dist - 15 * s.time)).toBeLessThan(1e-6);
    // Straight: every intermediate point lies on the start→end line.
    const ux = (end.x - start.x) / dist;
    const uz = (end.z - start.z) / dist;
    for (const p of pts) {
      const cross = (p.x - start.x) * uz - (p.z - start.z) * ux;
      expect(Math.abs(cross)).toBeLessThan(1e-6);
    }
  });

  test("SIM-08: world damage version, histogram and reset", () => {
    const sim = createSim({ start: EF4_START }, 3, EF4_CORE);
    const n = sim.world.buildings.length;
    expect(n).toBeGreaterThan(3000);
    expect(sim.snapshot.damageHistogram[0]).toBe(n);
    let lastVersion = sim.snapshot.damageVersion;
    let sawChange = false;
    // (Mature over the town, it hits houses from its first second.)
    while (sim.time < 3) {
      sim.advance(1 / 30);
      const snap = sim.snapshot;
      expect(snap.damageHistogram.reduce((a, b) => a + b, 0)).toBe(n);
      expect(snap.damageVersion).toBeGreaterThanOrEqual(lastVersion);
      if (snap.damageVersion > lastVersion) sawChange = true;
      lastVersion = snap.damageVersion;
    }
    expect(sawChange).toBe(true);
    const hist = sim.snapshot.damageHistogram;
    const dods = new Array(11).fill(0);
    for (const b of sim.world.buildings) dods[b.dod]++;
    expect([...hist]).toEqual(dods);
    expect(hist[0]).toBeLessThan(n);
    // INST-09: houses destroyed: DOD 7 and up.
    expect(sim.snapshot.destroyed).toBe(sim.world.buildings.filter((b) => b.dod >= 7).length);
    expect(sim.snapshot.destroyed).toBeGreaterThan(0);

    sim.reset();
    expect(sim.snapshot.destroyed).toBe(0);
    expect(sim.snapshot.damageHistogram[0]).toBe(sim.world.buildings.length);
    expect(sim.world.buildings.every((b) => b.dod === 0)).toBe(true);
  }, 60000);

  test("SIM-09: failures spawn debris in the same step; reset empties the pool", () => {
    const sim = createSim({ start: EF4_START, area: { x: 0, z: 0, radius: 200 } }, 4, EF4_CORE);
    let lastFailures = 0;
    let fines = 0;
    // (Long enough for boxes to land and spill their goods as fines, which join the pool at the end of a step: BL-105.)
    while (sim.time < 4) {
      sim.advance(1 / 30);
      const failures = sim.world.buildings.reduce(
        (a, b) => a + allFailures(b).length,
        0,
      );
      if (failures > lastFailures) {
        // New failures this frame: their pieces exist (or were counted as skipped/lofted).
        const d = sim.snapshot.debris;
        expect(d.airborne + d.resting + d.skipped + d.lofted).toBeGreaterThan(0);
      }
      lastFailures = failures;
      const live = sim.debris.pieces;
      expect(sim.snapshot.debris.airborne + sim.snapshot.debris.resting).toBe(live.length);
      fines = Math.max(fines, live.filter((p) => p.kind === "fines").length);
    }
    expect(fines).toBeGreaterThan(0);
    expect(sim.debris.pieces.length).toBeGreaterThan(0);
    sim.reset();
    expect(sim.debris.pieces.length).toBe(0);
    expect(sim.snapshot.debris.airborne).toBe(0);
  }, 60000);

  test.each([["with room", 100], ["full", 2]] as const)("SIM-09, INST-10: fines spilled in a step are in that step's counts, in a pool %s", (_, cap) => {
    const field = new DebrisField(1, cap);
    // (A breeze, close by: a piece at rest stays in the pool.)
    const s = baseState({ vMax: 1, updraftMax: 0, velocity: { x: 0, z: 0 }, center: { x: 0, z: 0 } });
    let k = 0;
    const step = () => {
      field.step(1 / 60, s, "open", k % 2 === 0, k++ / 60);
      const flying = field.pieces.filter((p) => !p.resting);
      expect([field.stats.airborne, field.stats.resting]).toEqual([flying.length, field.pieces.length - flying.length]);
      expect(field.stats.maxHeight).toBeCloseTo(Math.max(0, ...flying.map((p) => p.pos.y)), 9);
    };
    const old = field.launch("furniture", { x: 30, y: 0.5, z: 0 }, { x: 0, y: 0, z: 0 }, [0, 0, 0, 1], 0);
    while (!old.resting && k < 300) step();
    expect(old.resting).toBe(true);
    // A chest that lands hard: its goods go on as fines.
    const chest = field.launch("furniture", { x: 0, y: 12, z: 0 }, { x: 8, y: 0, z: 0 }, [0, 0, 0, 1], k / 60);
    chest.goods = 20;
    while (chest.goods && k < 600) step();
    expect(chest.goods).toBe(0);
    expect(field.pieces.map((p) => p.kind).sort()).toEqual(cap > 2 ? ["fines", "furniture", "furniture"] : ["fines", "furniture"]);
    for (let i = 0; i < 60; i++) step();
  });

  test("SIM-07: time scale 0 pauses, 2 runs twice as fast", () => {
    const paused = createSim({ buildings: false });
    paused.setTimeScale(0);
    const snap = paused.snapshot;
    paused.advance(0.2);
    expect(paused.snapshot).toBe(snap);

    const one = createSim({ buildings: false });
    const two = createSim({ buildings: false });
    two.setTimeScale(2);
    one.advance(0.1);
    two.advance(0.1);
    expect(two.time).toBeCloseTo(2 * one.time, 9);
  });
  test("SIM-10: a test area holds exactly the town's houses within it; start point; mature from the first step", async () => {
    const { generateNeighborhood } = await import("../../src/sim/city");
    const area = { x: 0, z: 20, radius: 60 };
    const town = generateNeighborhood(1).buildings.filter((b) => Math.hypot(b.x - area.x, b.z - area.z) <= area.radius);
    const sim = createSim({ area, start: { x: -500, z: 30 } }, 1, { tUp: 0 });
    expect(sim.world.buildings.map((b) => b.id)).toEqual(town.map((b) => b.id));
    sim.world.buildings.forEach((b, i) => expect({ ...b, normals: null, deficitIn: 0 }).toEqual({ ...town[i]!, normals: null, deficitIn: 0 }));
    expect(sim.snapshot.tornado.center).toEqual({ x: -500, z: 30 });
    // Mature from the first step: every house starts with inside pressure equal to outside
    // (Spec 08 v1.7), so a full-strength start doesn't load them all at once.
    const { pressureDeficit } = await import("../../src/core/wind/pressure");
    const s0 = sim.snapshot.tornado;
    for (const b of sim.world.buildings) expect(b.deficitIn).toBeCloseTo(pressureDeficit(Math.hypot(b.x - s0.center.x, b.z - s0.center.z), s0), 9);
    expect(sim.world.buildings.some((b) => b.deficitIn > 1)).toBe(true);
    sim.advance(1 / 60);
    expect(sim.snapshot.tornado.vMax).toBe(sim.params.vPeak);
  });
});

describe("Spec 08 v1.11 — the sim in a worker (host and mirror)", () => {
  // EF4 winds, mature, the core at the town centre at 2 s; a two-house detail zone there. (The core is 80 m, not the
  // preset's 300: what it costs goes with the houses inside it, and this one still damages well over a hundred.)
  const ef4 = { ...PRESETS.find((p) => p.id === "ef4-wedge")!.params, rMax: 80, tUp: 0, tMature: 600, tRope: 0 };
  const arriveAt = 2;
  const start = () => {
    const p = { ...defaultParams(), ...ef4 };
    const a = (p.heading * Math.PI) / 180;
    return { x: -Math.cos(a) * p.translationSpeed * arriveAt, z: Math.sin(a) * p.translationSpeed * arriveAt };
  };
  const makeSim = () => createSim({ start: start(), detailHouses: 2 }, 1, ef4, (_s, b) => createLocalBackend(b, 1));
  /** Host and mirror joined as the worker joins them: every message copied (structuredClone). */
  const pair = (opts: { services?: boolean; make?: () => Sim } = {}) => {
    const sim = (opts.make ?? makeSim)();
    sim.setDetailFocus({ x: 0, z: 0 });
    const host = new SimHost(sim, opts.services ? hostServices(sim) : {});
    const toHost: ToHost[] = [];
    const mirror = new SimMirror((m) => toHost.push(structuredClone(m)));
    mirror.receive(structuredClone(host.frame()));
    const advances: number[] = [];
    /** Deliver what the mirror posted; the host's replies come back. */
    const pump = () => {
      while (toHost.length) {
        const m = toHost.shift()!;
        if (m.type === "advance") advances.push(m.dt);
        const r = host.handle(m);
        if (r) mirror.receive(structuredClone(r));
      }
    };
    return { sim, host, mirror, toHost, pump, advances };
  };
  const pieceView = (p: Piece) => ({ id: p.id, kind: p.kind, pos: p.pos, q: [...p.q], resting: p.resting, hidden: !!p.hidden });
  // (The pressure inside is the sim's alone since v1.25: nothing on the main thread shows it.)
  const TRANSIENT = ["impacts", "minCap", "impactPa", "garageImpactPa", "impactBy", "deficitIn"] as const;
  const houseView = (b: Building) => {
    const o: Record<string, unknown> = { ...b };
    for (const k of TRANSIENT) delete o[k];
    // (The steps until a slide starts: the engine's own countdown. How far it has slid is compared.)
    if (b.slide) o.slide = { ...b.slide, wait: 0 };
    if (o.standIn) {
      const s: Record<string, unknown> = { ...(o.standIn as Building) };
      for (const k of TRANSIENT) delete s[k];
      o.standIn = s;
    }
    return o;
  };

  /** One pass for the tests that read it (SIM-11, 12 and 14): the host with its services and the mirror, a recording of
   *  one house running, and the advances the host got given to a sim on one thread. */
  const runPass = async () => {
    await initRapier();
    // (The town's full walk runs beside the engines' hand-over: SIM-20.)
    let watched!: Sim;
    const handover = watchHandover(() => watched);
    const p = pair({ services: true, make: () => (watched = createSim({ start: start(), detailHouses: 2, heavy: handover.heavy }, 1, ef4, (_s, b) => handover.watchDetail(createLocalBackend(b, 1)))) });
    const { sim, host, mirror, toHost, pump, advances } = p;
    // A house north of the core's crossing that its debris reaches within the run.
    const at = { x: 12, z: 60 };
    let house = 0;
    sim.world.buildings.forEach((b, i) => {
      const h = sim.world.buildings[house]!;
      if (Math.hypot(b.x - at.x, b.z - at.z) < Math.hypot(h.x - at.x, h.z - at.z)) house = i;
    });
    const rec = mirror.record(house, "custom", 1);
    pump();
    // Three frames while the host is busy with the first: one advance in flight.
    const one1 = () => {
      const m = toHost.shift()!;
      if (m.type === "advance") advances.push(m.dt);
      const r = host.handle(m);
      if (r) mirror.receive(structuredClone(r));
    };
    mirror.advance(1 / 60);
    mirror.advance(1 / 60);
    mirror.advance(1 / 60);
    const inFlight = toHost.map((m) => m.type);
    one1();
    // The frame came back: the two frames' time goes at once.
    const next = toHost.map((m) => (m as { dt: number }).dt);
    one1();
    const idle = toHost.length;
    // A long stall is clamped like one thread's frame (SIM-02).
    mirror.advance(3);
    one1();
    mirror.advance(3);
    one1();
    const stalled = advances.slice(-2);
    // Then frames of uneven length, as a real display gives, to 5 s. At each, the detailed houses' failed connections as
    // the inspector lists them, in the mirror and in the host (BL-106).
    const failures: { t: number; mirror: number[]; host: number[] }[] = [];
    const failed = (b: Building) => (b.detailFailures ?? []).reduce((n, g) => n + g.count, 0);
    // And every building walked, as the frame used to, for what only the changed ones are sent of (v1.25).
    const behind: string[] = [];
    // Every ground-track tile's age in frames (v1.27), and the settled pieces' hidden flags.
    const tiles = { late: [] as string[], sent: 0, waited: 0 };
    const versions = new Map<object, number[]>();
    const shown = (w: Sim["world"], b: Building) => [b.rev, b.dod, !!b.detail, b.standIn?.rev, b.shift, b.moving, b.breached, b.sidingLost, b.coverLost, b.holes, allFailures(b).length, b.standIn && allFailures(b.standIn).length, b.peakMph, w.closestEdge(b)];
    for (let i = 0; i < 200; i++) {
      mirror.advance(i % 3 === 0 ? 1 / 30 : 1 / 60);
      pump();
      const on = [...sim.detail.houses.keys()];
      failures.push({ t: sim.time, mirror: on.map((h) => failed(mirror.world.buildings[h]!)), host: on.map((h) => failed(sim.world.buildings[h]!)) });
      const T = sim.snapshot.groundTrack;
      T.list.forEach((t, k) => {
        const past = versions.get(t) ?? versions.set(t, []).get(t)!;
        past.push(t.version);
        const has = mirror.snapshot.groundTrack.list[k];
        if (has?.ti !== t.ti || has.tj !== t.tj || has.version < (past.at(-SIM_DEFAULTS.trackEvery) ?? 0)) tiles.late.push(`frame ${i}, tile ${k}: ${has?.version} for ${past.slice(-6)}`);
        if (has?.version !== t.version) tiles.waited++;
        else tiles.sent++;
      });
      const [hid, hidden] = [mirror, sim].map((x) => x.debris.settled.flatMap((q, k) => (q.hidden ? [k] : [])).join());
      if (hid !== hidden) behind.push(`${sim.time.toFixed(2)} s, hidden settled pieces: ${hid} for ${hidden}`);
      if (i % 4 === 0)
        sim.world.buildings.forEach((b, h) => {
          const [x, y] = [JSON.stringify(shown(mirror.world, mirror.world.buildings[h]!)), JSON.stringify(shown(sim.world, b))];
          if (x !== y) behind.push(`${sim.time.toFixed(2)} s, house ${h}: ${x} for ${y}`);
        });
    }
    // Paused, the tiles still waiting for their turn arrive.
    mirror.setTimeScale(0);
    for (let i = 0; i < SIM_DEFAULTS.trackEvery; i++) {
      mirror.advance(1 / 60);
      const m = toHost.map((x) => x.type);
      expect(m.filter((x) => x !== "timeScale")).toEqual(["advance"]);
      while (toHost.length) {
        const r = host.handle(toHost.shift()!);
        if (r) mirror.receive(structuredClone(r));
      }
    }
    const one = makeSim();
    one.setDetailFocus({ x: 0, z: 0 });
    const oneServices = hostServices(one);
    const oneRec = oneServices.record!(house, "custom", 1);
    for (const dt of advances) one.advance(dt);
    return { ...p, handover, failures, behind, tiles, rec, inFlight, next, idle, stalled, one, oneServices, oneRec };
  };
  let passed: ReturnType<typeof runPass> | null = null;
  const pass = () => (passed ??= runPass());
  afterAll(async () => {
    if (!passed) return;
    const { sim, one } = await passed;
    sim.dispose();
    one.dispose();
  });

  test("SIM-11: after the EF4 core passes, the mirror shows what the host's sim holds", { timeout: 120_000 }, async () => {
    const { sim, mirror, failures, behind, tiles } = await pass();
    expect(sim.time).toBeGreaterThan(arriveAt + 1);
    // Every connection that failed in the detail zone shows in the same frame, not only at the end.
    expect(failures.filter((f) => f.mirror.join() !== f.host.join())).toEqual([]);
    expect(Math.max(...failures.at(-1)!.host)).toBeGreaterThan(5);
    // So does every building's damage, peak wind and closest approach, in every frame looked at.
    expect(behind.slice(0, 5)).toEqual([]);
    const a = sim.snapshot;
    const b = mirror.snapshot;
    for (const k of ["time", "step", "tornado", "phase", "damageHistogram", "destroyed", "damageVersion", "debris", "cloudBase", "lifetime"] as const) expect(b[k]).toEqual(a[k]);
    expect(b.terrain).toEqual(a.terrain);
    expect(b.groundCover).toEqual(a.groundCover);
    // Houses: every one's damage state (a few dozen were hit).
    const B = sim.world.buildings;
    expect(B.filter((x) => x.dod > 0).length).toBeGreaterThan(20);
    B.forEach((h, i) => expect(houseView(mirror.world.buildings[i]!)).toEqual(houseView(h)));
    // Pieces, in the pool's order; settled pieces.
    expect(sim.debris.pieces.length).toBeGreaterThan(200);
    expect(mirror.debris.pieces.map(pieceView)).toEqual(sim.debris.pieces.map(pieceView));
    expect(mirror.debris.settled.map(pieceView)).toEqual(sim.debris.settled.map(pieceView));
    expect(mirror.debris.settledDropped).toBe(sim.debris.settledDropped);
    // Detailed houses' poses.
    expect(sim.detail.houses.size).toBeGreaterThan(0);
    expect([...mirror.detail.houses.keys()]).toEqual([...sim.detail.houses.keys()]);
    for (const [i, h] of sim.detail.houses) {
      expect(mirror.detail.houses.get(i)!.poses).toEqual(h.poses);
      expect(mirror.detail.houseVersion.get(i)).toBe(sim.detail.houseVersion.get(i));
    }
    // Ground track.
    const T = a.groundTrack;
    expect(T.list.length).toBeGreaterThan(0);
    const tile = (t: (typeof T.list)[number]) => [t.ti, t.tj, t.version, ...[t.state, t.peak, t.dir, t.dose, t.mark, t.cover, t.kv, t.ks].map((x) => [...x])];
    expect(b.groundTrack.list.map(tile)).toEqual(T.list.map(tile));
    // On the way, each at most six frames old (v1.27), and far from all sent in every frame.
    expect(tiles.late.slice(0, 5)).toEqual([]);
    expect(tiles.waited).toBeGreaterThan(200);
    expect(sim.debris.settled.some((q) => q.hidden)).toBe(true);
  });

  test("SIM-11: with lofting on, the mirror shows every piece aloft (id, kind, position) in the aloft pool's order, as of its last step (v1.15), and each one's water (v1.17)", { timeout: 120_000 }, async () => {
    await initRapier();
    let put = false;
    const make = () => {
      const s = createSim(
        {
          start: start(),
          lofting: true,
          inject: {
            debris: (t, f) => {
              if (put) return;
              put = true;
              const c = s.snapshot.tornado.center;
              for (let i = 0; i < 30; i++) f.launch(i % 2 ? "siding" : "shingle", { x: c.x + 10 * i, y: s.params.cloudBase + 5, z: c.z - 5 * i }, { x: 0, y: 5, z: 0 }, [0, 0, 0, 1], t, 4, -1);
              // and paper and insulation (v1.16)
              for (let i = 0; i < 10; i++) {
                const p = f.addLight(i % 2 ? "paper" : "insulation", { x: c.x + 30 * i, y: 20 + 50 * i, z: c.z + 40 }, 50, t);
                // wet (v1.17): a few already holding water
                if (p && i < 6) p.water = 1e-4 * (i + 1);
              }
            },
          },
        },
        1,
        ef4,
      );
      return s;
    };
    const { sim, mirror, pump } = pair({ make });
    for (let i = 0; i < 90; i++) {
      mirror.advance(i % 3 === 0 ? 1 / 30 : 1 / 60);
      pump();
    }
    const view = (p: Piece) => ({ id: p.id, kind: p.kind, pos: p.pos });
    expect(sim.debris.aloft.length).toBeGreaterThan(10);
    expect(mirror.aloftVersion).toBe(sim.aloftVersion);
    expect(mirror.debris.aloft.map(view)).toEqual(sim.debris.aloft.map(view));
    for (const k of ["massLofted", "massAloft", "massReturned", "massOffMapAloft", "massUntracked", "massLight", "massLightSpawned", "massLightLofted", "massLightRested", "massLightOffMap", "massLightUntracked"] as const) expect(mirror.debris[k]).toBe(sim.debris[k]);
    expect(sim.debris.aloft.some((p) => p.light)).toBe(true);
    // each piece's water, as a 32-bit float (v1.17)
    expect(sim.debris.aloft.filter((p) => (p.water ?? 0) > 0).length).toBeGreaterThan(0);
    mirror.debris.aloft.forEach((p, k) => expect(p.water ?? 0).toBe(Math.fround(sim.debris.aloft[k]!.water ?? 0)));
    expect(mirror.snapshot.debris).toEqual(sim.snapshot.debris);
    sim.dispose();
  });

  test("SIM-11: every part of a house has its own number, and its failure is sent once (v1.25); a reader of the change log gets each building once, lowest first", () => {
    const area = { x: 0, z: 20, radius: 60 };
    const [a, b] = [createSim({ area }).world.buildings, createSim({ area }).world.buildings];
    a.forEach((h, i) => {
      const sent = new Uint8Array(countParts(h));
      const parts: number[] = [];
      eachPart(h, (_at, _field, n) => parts.push(n));
      expect(parts.length).toBeGreaterThan(50);
      expect([...new Set(parts)].sort((x, y) => x - y)).toEqual(parts);
      // Every other part fails, then the rest: each time only the new ones go, and the copy ends as the house.
      for (const odd of [0, 1]) {
        eachPart(h, (at, field, n) => {
          if (n % 2 === odd) (at as Record<string, unknown>)[field] = { index: n } as FailureRecord;
        });
        const now = newFailures(h, sent);
        expect(now.map(([n]) => n)).toEqual(parts.filter((n) => n % 2 === odd));
        applyFailures(b[i]!, structuredClone(now));
        expect(allFailures(b[i]!)).toEqual(allFailures(h));
      }
      expect(newFailures(h, sent)).toEqual([]);
    });
    const log = new ChangeLog();
    for (const i of [7, 3, 7]) log.add(i);
    expect(log.since(0)).toEqual([3, 7]);
    const at = log.end;
    expect(log.since(at)).toEqual([]);
    for (const i of [9, 2, 9]) log.add(i);
    expect(log.since(at)).toEqual([2, 9]);
    expect(log.since(0)).toEqual([2, 3, 7, 9]);
  });

  test("SIM-11: what changes without a new revision number reaches the mirror too: siding torn off by a hit far from the storm, a house the detail zone takes and gives back unhurt; and a new town starts afresh (v1.25)", async () => {
    await initRapier();
    // Too weak to hurt anything.
    const weak = { vPeak: 12, rMax: 80, tUp: 0, tMature: 600, tRope: 0 };
    const make = () => createSim({ start: { x: -100, z: 0 }, detailHouses: 1 }, 1, weak, (_s, b) => createLocalBackend(b, 1));
    const { sim, mirror, pump } = pair({ make });
    const frame = () => {
      mirror.advance(1 / 30);
      pump();
    };
    const taken = () => mirror.world.buildings.flatMap((b, i) => (b.detail ? [i] : []));
    for (let i = 0; i < 30; i++) frame();
    const [i] = taken();
    expect(i).toBeDefined();
    expect(mirror.world.buildings[i!]!.standIn).toBeDefined();
    // A hit on another tears some of its siding off, which fails nothing.
    const far = (i! + 1) % sim.world.buildings.length;
    const h = sim.world.buildings[far]!;
    const was = [h.rev, allFailures(h).length];
    h.impacts.push({
      surface: "wall", index: 0, face: h.panels[0]!.face, broke: false, perforated: false, sidingTorn: true, coverTorn: false, force: 0,
      measure: 100, threshold: 15, missile: { label: "Stud (2×4)", mass: 4.5, speed: 6, measure: "energy" },
    } as QueuedImpact);
    for (let k = 0; k < 4; k++) frame();
    expect(h.sidingLost[0]).toBeGreaterThan(0);
    expect([h.rev, allFailures(h).length]).toEqual(was);
    expect(mirror.world.buildings[far]!.sidingLost).toEqual(h.sidingLost);
    // The storm dies: the detail zone gives its house back as it was.
    mirror.setParams({ vPeak: 0.5 });
    for (let k = 0; k < 240 && taken().length; k++) frame();
    expect(sim.world.buildings[i!]!.detail).toBeFalsy();
    expect(taken()).toEqual([]);
    expect(mirror.world.buildings[i!]!.standIn).toBeUndefined();
    // A new run: nothing of the old one's changes comes over, and its own first ones do.
    mirror.reset();
    frame();
    frame();
    expect(mirror.world.buildings[far]!.sidingLost).toEqual(sim.world.buildings[far]!.sidingLost);
    expect(mirror.world.buildings[far]!.sidingLost[0]).toBe(0);
    const hit = sim.world.buildings[far]!;
    hit.impacts.push(...h.impacts, { surface: "wall", index: 1, face: hit.panels[1]!.face, broke: false, perforated: false, sidingTorn: true, coverTorn: false, force: 0, measure: 100, threshold: 15, missile: { label: "Stud (2×4)", mass: 4.5, speed: 6, measure: "energy" } } as QueuedImpact);
    for (let k = 0; k < 4; k++) frame();
    expect(mirror.world.buildings[far]!.sidingLost[1]).toBeGreaterThan(0);
    sim.dispose();
  });

  test("SIM-20: at every step of the pass the engines get exactly the buildings a full walk of the town finds changed", { timeout: 120_000 }, async () => {
    const { handover } = await pass();
    expect(handover.wrong.slice(0, 5)).toEqual([]);
    expect(handover.seen.heavy).toBeGreaterThan(200);
    expect(handover.seen.detail).toBeGreaterThan(100);
    expect(handover.seen.houses).toBeGreaterThan(100);
  });

  test("SIM-12: the mirror never waits; time passing while the host works goes with the next advance, clamped; the host runs as one thread", { timeout: 120_000 }, async () => {
    const { sim, one, inFlight, next, idle, stalled } = await pass();
    expect(inFlight).toEqual(["advance"]);
    expect(next).toEqual([2 / 60]);
    expect(idle).toBe(0);
    expect(stalled).toEqual([SIM_DEFAULTS.maxFrameDt, SIM_DEFAULTS.maxFrameDt]);
    // The same advances on one thread give the same run.
    expect(one.snapshot.step).toBe(sim.snapshot.step);
    expect(one.snapshot.damageHistogram).toEqual(sim.snapshot.damageHistogram);
    expect(one.debris.pieces.map(pieceView)).toEqual(sim.debris.pieces.map(pieceView));
  });

  test("SIM-13: commands reach the host in order and read back at once; a reset rebuilds the mirror's town", { timeout: 60_000 }, async () => {
    await initRapier();
    const { sim, mirror, pump } = pair();
    for (let i = 0; i < 120; i++) {
      mirror.advance(1 / 60);
      pump();
    }
    const town = mirror.world.buildings;
    expect(mirror.debris.pieces.length).toBeGreaterThan(0);
    mirror.setParams({ heading: 100 });
    mirror.setTimeScale(2);
    mirror.setDetailFocus({ x: 50, z: -20 });
    // Read back before the host has them.
    expect(mirror.params.heading).toBe(100);
    expect(mirror.timeScale).toBe(2);
    expect(mirror.detailFocus).toEqual({ x: 50, z: -20 });
    mirror.stop();
    expect(mirror.stopped).toBe(true);
    pump();
    expect(sim.params.heading).toBe(100);
    expect(sim.timeScale).toBe(2);
    expect(sim.stopped).toBe(true);
    mirror.advance(1 / 60);
    pump();
    expect(mirror.stopped).toBe(true);
    mirror.reset();
    expect(mirror.stopped).toBe(false);
    mirror.advance(1 / 60);
    pump();
    mirror.advance(1 / 60);
    pump();
    expect(sim.stopped).toBe(false);
    expect(mirror.world.buildings).not.toBe(town);
    expect(mirror.world.buildings.map((b) => b.dod)).toEqual(sim.world.buildings.map((b) => b.dod));
    expect(sim.time).toBeLessThan(0.1);
    expect(mirror.debris.pieces.length).toBe(sim.debris.pieces.length);
    expect(mirror.time).toBe(sim.time);
    sim.dispose();
  });

  test("SIM-14: a report and a debris recording made in the host equal those made on one thread", { timeout: 180_000 }, async () => {
    const { mirror, pump, rec, oneRec, oneServices } = await pass();
    expect(rec.count).toBeGreaterThan(0);
    expect(rec.count).toBe(oneRec.count);
    const recording = rec.stop();
    pump();
    expect(await recording).toEqual(oneRec.stop());
    const report = mirror.report("stop", "ef4-wedge");
    pump();
    const oneReport = oneServices.report!("stop", "ef4-wedge");
    const strip = (r: unknown) => JSON.parse(JSON.stringify(r, (k, v) => (k === "generated" || k === "createdAt" ? undefined : v)));
    expect(strip(await report)).toEqual(strip(oneReport));
    expect(mirror.stopped).toBe(true);
  });
});

describe("Spec 08 v1.12 — the storm in the sim", () => {
  const ef3 = { ...PRESETS.find((p) => p.id === "ef3-strong")!.params };

  test("SIM-15: the storm's motion, the tornado's offset and its life come from the sim's fixed step, and cross to the mirror", () => {
    const sim = createSim({ buildings: false, track: "storm" }, 5, ef3);
    // the snapshot carries the storm, consistent with the tornado
    for (let i = 0; i < 20; i++) sim.advance(0.25);
    const s = sim.snapshot;
    expect(s.storm).toBeDefined();
    expect(s.tornado.center.x).toBe(s.storm!.meso.x + s.storm!.offset.x);
    expect(s.tornado.center.z).toBe(s.storm!.meso.z + s.storm!.offset.z);
    expect(s.storm!.life).toBe(stormLife(s.time, { tUp: ef3.tUp!, tMature: ef3.tMature!, tRope: ef3.tRope! }));
    // it crosses the worker boundary intact (the snapshot is copied, as the worker posts it)
    const host = new SimHost(sim, {});
    const mirror = new SimMirror(() => {});
    mirror.receive(structuredClone(host.frame()));
    expect(mirror.snapshot.storm).toEqual(s.storm);
    // and the renderer's clock reads its life (the mature storm's tornado stage)
    const clock = new StormClock();
    const g = clock.step(s.time, s.lifetime, 1 / 60, () => {}, s.storm!.life);
    expect(g.life).toBe(s.storm!.life);
  });

  test("SIM-16: a straight track is v1.11's: no storm, heading, speed and turn rate as before", () => {
    const start = { x: -500, z: 300 };
    const p = { ...ef3, heading: 30, turnRate: 0 };
    const a = createSim({ buildings: false, start }, 2, p);
    const b = createSim({ buildings: false, start, track: "straight" }, 2, p);
    for (let i = 0; i < 40; i++) {
      a.advance(0.25);
      b.advance(0.25);
    }
    expect(a.snapshot).toEqual(b.snapshot);
    expect(a.snapshot.storm).toBeUndefined();
    // the straight path: start + v·t, exactly as v1.11 stepped it
    const t = a.snapshot.time;
    const ang = (30 * Math.PI) / 180;
    expect(a.snapshot.tornado.center.x).toBeCloseTo(start.x + Math.cos(ang) * p.translationSpeed! * t, 6);
    expect(a.snapshot.tornado.center.z).toBeCloseTo(start.z - Math.sin(ang) * p.translationSpeed! * t, 6);
    // a turn rate still curves a straight track; the storm's track ignores it
    const c = createSim({ buildings: false, start, track: "straight" }, 2, { ...p, turnRate: 0.4 });
    const d = createSim({ buildings: false, start, track: "storm" }, 2, { ...p, turnRate: 0.4 });
    const e = createSim({ buildings: false, start, track: "storm" }, 2, { ...p, turnRate: 0 });
    for (let i = 0; i < 40; i++) [c, d, e].forEach((s) => s.advance(0.25));
    expect(c.snapshot.tornado.center).not.toEqual(a.snapshot.tornado.center);
    expect(d.snapshot.tornado.center).toEqual(e.snapshot.tornado.center);
  });
});
