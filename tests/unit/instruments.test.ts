import { describe, expect, test } from "vitest";
import { AIR_DENSITY } from "../../src/config/atmosphere";
import { PRESETS } from "../../src/config/presets";
import { CITY } from "../../src/sim/city";
import { WIND_PARAMS } from "../../src/config/wind";
import { pressureDeficit } from "../../src/core/wind/pressure";
import { probeAt } from "../../src/core/wind/probe";
import { History } from "../../src/ui/history";
import { baseState, noTrack } from "../helpers";
import { efRating, msToMph } from "../../src/core/wind/efScale";
import { carriedFactors, carriedWeight, envFactor, twoCellBlend, windAt, windComponents } from "../../src/core/wind/windField";
import { createSim } from "../../src/sim/loop";
import type { TornadoParams } from "../../src/sim/types";
import { defaultParams } from "../../src/sim/types";
import { buildControlDefs } from "../../src/ui/controls";
import { computeReadout, computeTally } from "../../src/ui/readout";
import { allFailures, buildingReport, efFromDamage, partTotal } from "../../src/core/damage/building";
import { DI2_DODS } from "../../src/config/buildings";
import { samplePassCase, tornadoPass } from "../../src/core/damage/steadyRamp";
import { randomHouses } from "../houseHelpers";
import { growthSimple, LCS } from "../../src/core/storm/lifecycle";
import { PRESETS as STORM_PRESETS } from "../../src/core/storm/structure";
import { stormAt } from "../../src/core/storm/state";
import { buildSurfaceGrid, KIND_NAMES, makeStormSurface, sampleSurface, surfaceKindAt } from "../../src/core/storm/surface";

describe("Spec 07 — instruments", () => {
  test("INST-01: every ranged wind parameter has a matching control that changes the wind", () => {
    const defs = buildControlDefs();
    const defaults = defaultParams();
    const probe = (snap: ReturnType<typeof createSim>["snapshot"]) => {
      const c0 = snap.tornado.center;
      // Outside the core (so α matters) and below z_p (so the profile parameters matter).
      return windAt({ x: c0.x + 300, y: 8, z: c0.z }, snap.tornado, snap.terrain);
    };
    // (Mature after a second, so that a few seconds bring each run there.)
    const start = () => {
      const sim = noTrack(createSim({ buildings: false }, 1, { tUp: 1 }));
      while (sim.time < 5) sim.advance(0.25);
      expect(sim.snapshot.phase).toBe("mature");
      return sim;
    };
    const control = start();
    control.advance(1 / 120);
    const controlWind = probe(control.snapshot);
    for (const [key, p] of Object.entries(WIND_PARAMS)) {
      const c = defs.find((d) => d.key === key);
      expect(c, `control for ${key}`).toBeDefined();
      expect([c!.min, c!.max, c!.default]).toEqual([p.min, p.max, p.default]);
      expect(defaults[key as keyof typeof defaults]).toBe(p.default);

      // Run into the mature phase, then change the parameter and compare the wind at the
      // same tornado-relative point one step later against the unchanged twin (shared: it is
      // the same deterministic run for every parameter).
      const changed = start();
      changed.setParams({ [key]: p.default === p.max ? p.min : p.max });
      changed.advance(1 / 120);
      expect(probe(changed.snapshot), `windAt changes after setting ${key}`).not.toEqual(controlWind);
    }
  });

  test("INST-02: EF readout matches efRating of the peak speed, in mph and m/s", () => {
    const sim = noTrack(createSim({ buildings: false }));
    for (let i = 0; i < 400; i++) sim.advance(0.25); // into the mature phase
    const r = computeReadout(sim.snapshot);
    expect(sim.snapshot.phase).toBe("mature");
    expect(r.ef).toBe(efRating(r.ms));
    expect(r.mph).toBeCloseTo(msToMph(r.ms), 9);
    expect(r.ms).toBeGreaterThan(sim.snapshot.tornado.vMax); // overshoot + translation
  });

  test("INST-04: probe agrees with the wind and pressure fields", () => {
    const s = baseState({ velocity: { x: 12, z: 0 } }); // moving +X; right of path is +Z
    for (const p of [
      { x: 0, y: 10, z: 100 },
      { x: 50, y: 30, z: -400 },
      { x: -200, y: 5, z: 10 },
    ]) {
      const r = probeAt(p, s, "suburban");
      const w = windAt(p, s, "suburban");
      expect(r.speed).toBeCloseTo(Math.hypot(w.x, w.z), 9);
      expect(r.vertical).toBeCloseTo(w.y, 9);
      const d = Math.hypot(p.x, p.z);
      expect(r.distance).toBeCloseTo(d, 9);
      expect(r.pressureDeficit).toBeCloseTo(pressureDeficit(d, s), 6);
      expect(r.dynamicPressure).toBeCloseTo(0.5 * AIR_DENSITY * (w.x ** 2 + w.y ** 2 + w.z ** 2), 6);
      // Storm-relative components recombine to the storm-relative horizontal wind.
      const carried = 12 * envFactor(p.y, "suburban") * carriedFactors(Math.hypot(p.x - s.center.x, p.z - s.center.z), s);
      expect(Math.hypot(r.tangential, r.radial)).toBeCloseTo(Math.hypot(w.x - carried, w.z), 9);
      expect(r.radial).toBeLessThan(0); // inflow near the ground
      expect(r.inCore).toBe(d < s.rMax);
    }
    expect(probeAt({ x: 0, y: 10, z: 100 }, s, "open").side).toBe("right");
    expect(probeAt({ x: 0, y: 10, z: -100 }, s, "open").side).toBe("left");
    expect(probeAt({ x: 0, y: 10, z: 100 }, s, "open").tangential).toBeGreaterThan(0); // cyclonic
  });

  test("INST-05: leaving the ground track out of a run (noTrack, tests/helpers.ts) leaves its tornado as it was", () => {
    const wedge = { ...PRESETS.find((p) => p.id === "ef4-wedge")!.params, tUp: 1 };
    const run = (track: boolean) => {
      const sim = createSim({ buildings: false, track: "storm", stormWinds: true, multiVortex: true }, 1, wedge);
      if (!track) noTrack(sim);
      while (sim.time < 4 - 1e-9) sim.advance(0.25);
      return sim.snapshot;
    };
    const [on, off] = [run(true), run(false)];
    expect(on.groundTrack.list.length).toBeGreaterThan(0);
    expect(off.groundTrack.list.length).toBe(0);
    expect(off.tornado).toEqual(on.tornado);
    expect(computeReadout(off)).toEqual(computeReadout(on));
  });

  test("INST-05: every preset produces its labeled EF rating when mature, run as the app runs it (storm, suction vortices): median in band, peak not past it (v1.24; both EF4s, v1.25)", () => {
    // EF bands on the readout's basis (mph, 3-s gust): each preset's band and the next one's floor
    const floor = [65, 86, 111, 136, 166, 201];
    // both EF4s (v1.25)
    expect(PRESETS.filter((p) => p.ef === 4).map((p) => p.id)).toEqual(["ef4-typical", "ef4-wedge"]);
    for (const p of PRESETS) {
      // the vortices' lives vary with the seed where they set the peak (EF4, EF5)
      for (const seed of p.ef >= 4 && p.id !== "hypothetical-400" ? [1, 2, 3] : [1]) {
        const sim = noTrack(createSim({ buildings: false, track: "storm", stormWinds: true, multiVortex: true }, seed, p.params));
        const mph: number[] = [];
        const efs: number[] = [];
        // the mature phase's first 120 s at most: about two orbits of the vortices' lives
        const end = sim.params.tUp + Math.min(sim.params.tMature, 120);
        let k = 0;
        for (;;) {
          sim.advance(0.25);
          if (sim.time >= end - 1e-9) break;
          if (sim.time <= sim.params.tUp || ++k % 8) continue; // every 2 s of the mature phase
          expect(sim.snapshot.phase).toBe("mature");
          const r = computeReadout(sim.snapshot);
          mph.push(r.mph);
          efs.push(r.ef ?? -1); // below EF0: -1
        }
        mph.sort((a, b) => a - b);
        efs.sort((a, b) => a - b);
        const name = `${p.name} seed ${seed}`;
        expect(efs[Math.floor((efs.length - 1) / 2)], name).toBe(p.ef);
        if (p.ef < 5) expect(mph[mph.length - 1]!, name).toBeLessThan(floor[p.ef + 1]!);
      }
    }
  }, 600000);

  test("INST-06: presets only set known parameters within control ranges", () => {
    const defs = buildControlDefs();
    const known = new Set(Object.keys(defaultParams()));
    const lifecycleRanges: Record<string, [number, number]> = { tUp: [5, 300], tMature: [10, 900], tRope: [5, 300] };
    for (const p of PRESETS) {
      for (const [key, value] of Object.entries(p.params)) {
        expect(known.has(key), `${p.id}.${key} is a known parameter`).toBe(true);
        const d = defs.find((x) => x.key === key);
        const range = d ? [d.min, d.max] : lifecycleRanges[key];
        if (range && typeof value === "number") {
          expect(value, `${p.id}.${key}`).toBeGreaterThanOrEqual(range[0]!);
          expect(value, `${p.id}.${key}`).toBeLessThanOrEqual(range[1]!);
        }
      }
    }
    expect(new Set(PRESETS.map((p) => p.ef))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
  });

  test("INST-24: every preset starts outside the town at every heading; EF0–EF2 enter it at full strength", () => {
    const half = CITY.extent / 2;
    const off = (c: { x: number; z: number }) => Math.max(Math.abs(c.x), Math.abs(c.z));
    const app = { buildings: false, track: "storm", stormWinds: true, multiVortex: true } as const;
    for (const p of PRESETS) {
      for (let heading = 0; heading < 360; heading += 15) {
        const sim = createSim(app, 1, { ...p.params, heading });
        expect(off(sim.snapshot.tornado.center), `${p.name} heading ${heading}`).toBeGreaterThan(half);
        sim.dispose();
      }
      if (p.ef > 2) continue;
      const sim = noTrack(createSim(app, 1, p.params));
      while (sim.time < sim.params.tUp) sim.advance(0.25);
      expect(sim.snapshot.phase).toBe("mature");
      expect(off(sim.snapshot.tornado.center), `${p.name} at full strength`).toBeGreaterThan(half);
      // and it does cross the town
      while (off(sim.snapshot.tornado.center) > half && sim.time < sim.params.tUp + sim.params.tMature) sim.advance(0.25);
      expect(sim.snapshot.phase, `${p.name} enters`).toBe("mature");
      sim.dispose();
    }
  }, 60000);

  test("INST-07: probe history samples at the interval, caps length, clears on restart", () => {
    const h = new History(5, 0.25);
    for (let i = 0; i < 100; i++) h.push(i * 0.1, i);
    expect(h.length).toBe(5);
    for (let i = 1; i < h.length; i++) expect(h.times[i]! - h.times[i - 1]!).toBeGreaterThanOrEqual(0.25 - 1e-9);
    expect(h.times[h.length - 1]).toBeCloseTo(9.9, 9);
    h.push(1, 42); // time went backwards: restart
    expect(h.length).toBe(1);
    expect(h.values[0]).toBe(42);
    // A second series (pressure drop) is kept in step with the first.
    const two = new History(5, 0.25);
    for (let i = 0; i < 100; i++) two.push(i * 0.1, i, -i);
    expect(two.values2.length).toBe(two.length);
    for (let i = 0; i < two.length; i++) expect(two.values2[i]).toBe(-two.values[i]!);
    two.push(1, 7, 8);
    expect([two.length, two.values2.length, two.values2[0]]).toEqual([1, 1, 8]);
  });

  test("INST-13: hover summary shows core-edge distance and no failure list; the pin has summary, graph, failures", async () => {
    const { buildingSummary, failureList, coreDistanceText, PIN_CARD_HTML } = await import("../../src/ui/probe");
    expect(coreDistanceText(412.4, 37.6)).toBe("412 m now · closest 38 m");
    expect(coreDistanceText(250, -20)).toBe("250 m now · closest: inside the core");
    expect(coreDistanceText(-5, -20)).toBe("inside the core now · closest: inside the core");
    expect(coreDistanceText(900, Infinity)).toBe("900 m now");
    // After dissipation there is no core: no live distance, the closest approach stays.
    expect(coreDistanceText(null, 37.6)).toBe("dissipated · closest 38 m");
    expect(coreDistanceText(null, -20)).toBe("dissipated · closest: inside the core");
    expect(coreDistanceText(null, Infinity)).toBe("dissipated");
    let checked = 0;
    for (const { b, rng } of randomHouses(20, 3)) {
      const c = samplePassCase(rng);
      tornadoPass(b, c.state, "open", c.offset);
      const r = buildingReport(b, 12);
      expect(r.closestEdge).toBe(12);
      const sum = buildingSummary(r, 50, 300);
      expect(sum).toContain(coreDistanceText(300, 12));
      expect(sum).toContain(`DOD ${r.dod}`.replace("DOD 0", "Intact"));
      expect(sum).not.toContain("What failed");
      const fails = failureList(r);
      if (r.failures.length) {
        expect(fails).toContain("What failed, in order");
        for (const g of r.failures) expect(fails).toContain(g.label);
        checked++;
      } else expect(fails).toBe("");
    }
    expect(checked).toBeGreaterThan(0);
    // Pin card order: summary, then the graph, then the failure list.
    const i = (k: string) => PIN_CARD_HTML.indexOf(k);
    expect(i("pin-body")).toBeGreaterThan(-1);
    expect(i("pin-body")).toBeLessThan(i("<canvas"));
    expect(i("<canvas")).toBeLessThan(i("pin-fails"));
  });

  test("INST-15: air pressure in mb is the standard background minus the drop", async () => {
    const { airPressureMb } = await import("../../src/ui/probe");
    expect(airPressureMb(0)).toBeCloseTo(1013.25, 9);
    expect(airPressureMb(5000)).toBeCloseTo(963.25, 9);
    const s = baseState();
    const r = probeAt({ x: 0, y: 10, z: 0 }, s, "open");
    expect(airPressureMb(r.pressureDeficit)).toBeCloseTo(1013.25 - pressureDeficit(0, s) / 100, 9);
  });

  test("INST-16: sim rate is sim time over real time across the last second, and slow is measured", async () => {
    const { SimRateMeter, rateText } = await import("../../src/ui/simRate");
    const m = new SimRateMeter();
    expect(m.rate).toBeNull();
    expect(m.isSlow(1)).toBe(false);
    // 0.4 s of sim per real second, in 60 Hz frames: not slow until 0.5 s is measured.
    let t = 0;
    for (let i = 0; i < 20; i++) m.push(1 / 60, (t += 0.4 / 60));
    expect(m.isSlow(1)).toBe(false);
    for (let i = 0; i < 100; i++) m.push(1 / 60, (t += 0.4 / 60));
    expect(m.rate!).toBeCloseTo(0.4, 6);
    expect(m.isSlow(1)).toBe(true);
    expect(m.isSlow(0.4)).toBe(false); // keeping up with a 0.4× setting
    expect(m.isSlow(0)).toBe(false); // paused
    // Only the last second counts: after a second at full speed it reads 1.
    for (let i = 0; i < 60; i++) m.push(1 / 60, (t += 1 / 60));
    expect(m.rate!).toBeCloseTo(1, 6);
    expect(m.isSlow(1)).toBe(false);
    // Slow frames (0.5 s each, the sim clamped to 0.25 s per frame) count: that is slow motion.
    for (let i = 0; i < 3; i++) m.push(0.5, (t += 0.25));
    expect(m.rate!).toBeCloseTo(0.5, 6);
    expect(m.isSlow(1)).toBe(true);
    // A tab coming back from hidden (> 1 s) is left out.
    for (let i = 0; i < 60; i++) m.push(1 / 60, (t += 1 / 60));
    m.push(5, (t += 0.25));
    expect(m.rate!).toBeCloseTo(1, 6);
    // A restart (sim time going backwards) clears it.
    m.push(1 / 60, 0);
    expect(m.rate).toBeNull();
    expect(rateText(0.4237)).toBe("0.42× real time");
    expect(rateText(0.0583)).toBe("0.058× real time");
    expect(rateText(1.5)).toBe("1.5× real time");
  });

  test("INST-14: damage colors, repeat-on-dissipation and follow start off", async () => {
    const { DEFAULT_PANEL_STATE } = await import("../../src/ui/panelDefaults");
    expect(DEFAULT_PANEL_STATE.damageColors).toBe(false);
    expect(DEFAULT_PANEL_STATE.autoRepeat).toBe(false);
    expect(DEFAULT_PANEL_STATE.follow).toBe(false);
  });

  test("INST-08: building report matches the building", () => {
    let sawFell = false;
    for (const { b, rng } of randomHouses(60, 8)) {
      const c = samplePassCase(rng);
      tornadoPass(b, c.state, "open", c.offset * 2);
      const r = buildingReport(b);
      expect(r.dod).toBe(b.dod);
      expect(r.estimate).toEqual(efFromDamage(b.dod, b.cls));
      expect(r.description).toBe(b.dod ? DI2_DODS[b.dod - 1]!.text : "No damage");
      expect(r.peakMph).toBe(b.peakMph);
      const all = allFailures(b);
      expect(r.failures.reduce((a, g) => a + g.count, 0)).toBe(all.length);
      for (const g of r.failures) {
        const mine = all.filter((x) => x.part === g.part);
        expect(g.count).toBe(mine.length);
        expect(g.total).toBe(partTotal(b, g.part));
        expect(g.time).toBe(Math.min(...mine.map((x) => x.time)));
        // Load > capacity for the first failure the wind caused; bays that came down with a
        // bearing wall are counted apart.
        const fell = mine.filter((x) => x.part === "roofBay" && x.sign === -1);
        const wind = mine.filter((x) => !fell.includes(x));
        expect(g.fellWithWall).toBe(fell.length);
        sawFell ||= fell.length > 0;
        if (wind.length) {
          expect(g.windTime).toBe(Math.min(...wind.map((x) => x.time)));
          expect(g.load).toBeGreaterThan(g.capacity);
        } else expect(g.windTime).toBe(Infinity);
      }
      for (let i = 1; i < r.failures.length; i++) expect(r.failures[i]!.time).toBeGreaterThanOrEqual(r.failures[i - 1]!.time);
    }
    expect(sawFell).toBe(true); // a roof bay fell with its bearing wall somewhere
  }, 30000);

  test("INST-11: winds above the measured record are flagged as hypothetical", () => {
    const run = (vPeak: number) => {
      const sim = noTrack(createSim({ buildings: false }, 1, { vPeak, rMax: 300, translationSpeed: 15 }));
      while (sim.snapshot.phase !== "mature") sim.advance(0.25);
      return computeReadout(sim.snapshot);
    };
    const real = run(80);
    expect(real.ms).toBeLessThanOrEqual(135);
    expect(real.hypothetical).toBe(false);
    const whatIf = run(120);
    expect(whatIf.ms).toBeGreaterThan(135);
    expect(whatIf.hypothetical).toBe(true);
  });

  test("INST-10: debris stats match the pool", () => {
    const ef4 = PRESETS.find((p) => p.id === "ef4-wedge")!;
    // Its winds in an 80 m core, mature, over the town from the first step.
    const sim = createSim({ start: { x: -60, z: 0 } }, 2, { ...ef4.params, rMax: 80, heading: 0, tUp: 0 });
    while (sim.time < 4) sim.advance(0.25);
    const r = computeReadout(sim.snapshot);
    const live = sim.debris.pieces;
    const air = live.filter((p) => !p.resting);
    expect(r.debris.airborne).toBe(air.length);
    expect(r.debris.resting).toBe(live.length - air.length);
    expect(r.debris.airborne).toBeGreaterThan(100);
    expect(r.debris.maxSpeed).toBeCloseTo(Math.max(...air.map((p) => Math.hypot(p.vel.x, p.vel.y, p.vel.z))), 9);
    expect(r.debris.maxHeight).toBeCloseTo(Math.max(...air.map((p) => p.pos.y)), 9);
  }, 60000);

  test("INST-10: with lofting on, the highest includes the pieces aloft, counted as still aloft (v1.26)", () => {
    const ef4 = PRESETS.find((p) => p.id === "ef4-wedge")!;
    let put = false;
    const sim = createSim(
      {
        buildings: false, // (the tornado is still outside the town)
        lofting: true,
        inject: {
          debris: (t, f) => {
            // (once the core has its updraft: Spec 01 v4.0, V_w)
            if (put || sim.snapshot.tornado.vMax < 10) return;
            put = true;
            const c = sim.snapshot.tornado.center;
            for (let i = 0; i < 12; i++) f.launch("siding", { x: c.x + 20 * i, y: sim.params.cloudBase + 5, z: c.z }, { x: 0, y: 10, z: 0 }, [0, 0, 0, 1], t, 1, -1);
          },
        },
      },
      2,
      ef4.params,
    );
    while (!put) sim.advance(0.25);
    const until = sim.time + 7;
    while (sim.time < until) sim.advance(0.25);
    const r = computeReadout(sim.snapshot);
    const A = sim.debris.aloft;
    const air = sim.debris.pieces.filter((p) => !p.resting);
    expect(A.length).toBeGreaterThan(0);
    expect(r.debris.aloft).toBe(A.length);
    expect(r.debris.lofted).toBeGreaterThanOrEqual(A.length);
    expect(r.debris.maxHeight).toBeCloseTo(Math.max(...air.map((p) => p.pos.y), ...A.map((p) => p.pos.y)), 9);
    expect(r.debris.maxHeight).toBeGreaterThan(sim.params.cloudBase);
  }, 60000);

  test("INST-10: paper and insulation in the air are counted apart, not as aloft, their height included (v1.27)", () => {
    const ef4 = PRESETS.find((p) => p.id === "ef4-wedge")!;
    let put = false;
    const sim = createSim(
      {
        buildings: false, // (the tornado is still outside the town)
        lofting: true,
        inject: {
          debris: (t, f) => {
            if (put) return;
            put = true;
            const c = sim.snapshot.tornado.center;
            for (let i = 0; i < 6; i++) f.addLight(i % 2 ? "paper" : "insulation", { x: c.x + 2000, y: 3000 + 100 * i, z: c.z }, 100, t);
          },
        },
      },
      2,
      ef4.params,
    );
    while (sim.time < 4) sim.advance(0.25);
    const r = computeReadout(sim.snapshot);
    const L = sim.debris.aloft.filter((p) => p.light);
    expect(L.length).toBe(6);
    expect(r.debris.light).toBe(L.filter((p) => !p.held).length);
    expect(r.debris.aloft).toBe(sim.debris.aloft.length - L.length);
    expect(r.debris.maxHeight).toBeCloseTo(Math.max(...sim.debris.pieces.filter((p) => !p.resting).map((p) => p.pos.y), ...sim.debris.aloft.map((p) => p.pos.y)), 9);
    expect(r.debris.maxHeight).toBeGreaterThan(2500);
  }, 60000);

  test("INST-09: neighborhood tally counts buildings damaged (≥ 1) and those destroyed on their own tables", () => {
    // The step's own count of the destroyed: a histogram of house-equal DODs can't tell.
    expect(computeTally({ damageHistogram: [10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], destroyed: 37 })).toEqual({ total: 65, damaged: 55, destroyed: 37 });
    expect(computeTally({ damageHistogram: [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], destroyed: 0 })).toEqual({ total: 5, damaged: 0, destroyed: 0 });
  });

  test("INST-03: vortex structure label follows the one-cell/two-cell blend", () => {
    const cases: [number, number, string][] = [
      [20, 30, "one-cell"], // S ≈ 0.67
      [42, 30, "transitioning"], // S = 1.4
      [100, 30, "two-cell"], // S ≈ 3.3
    ];
    for (const [vPeak, updraftMax, expected] of cases) {
      const sim = noTrack(createSim({ buildings: false }, 1, { vPeak, updraftMax }));
      for (let i = 0; i < 400; i++) sim.advance(0.25); // mature
      const r = computeReadout(sim.snapshot);
      const b = twoCellBlend(sim.snapshot.tornado);
      expect(r.cells).toBe(b < 0.1 ? "one-cell" : b > 0.9 ? "two-cell" : "transitioning");
      expect(r.cells).toBe(expected);
      expect(r.swirl).toBeCloseTo(vPeak / updraftMax, 9);
    }
  });

  test("INST-12: a detailed house's report lists its detail-zone connection failures and current peak wind", async () => {
    const { initRapier } = await import("../../src/sim/structureWorld");
    const { createLocalBackend } = await import("../../src/sim/detailBackend");
    await initRapier();
    let be: ReturnType<typeof createLocalBackend> | null = null;
    // Without trees: the check is the report against the engine's failures, and the treeless
    // town's wind fails enough detailed houses in 8 s (Spec 15's roughness slows it).
    // (Only the houses round the zone, half the usual zone: what is checked is the report of each.)
    const sim = createSim({ trees: false, area: { x: 0, z: 0, radius: 120 }, detailHouses: 6 }, 3, { tUp: 5, tMature: 40, tRope: 5, translationSpeed: 20 }, (_s, b) => (be = createLocalBackend(b)));
    sim.setDetailFocus({ x: 0, z: 0 });
    for (let n = 0; n < 8 * 60; n++) sim.advance(1 / 60);
    const engine = be!.engines[0]!;
    let checked = 0;
    for (const [i, h] of engine.houses) {
      if (!h.failures.length) continue;
      const b = sim.world.buildings[i]!;
      const r = buildingReport(b);
      expect(r.detailFailures.reduce((a, g) => a + g.count, 0)).toBe(h.failures.length);
      for (const g of r.detailFailures) {
        const mine = h.failures.filter((f) => f.label === g.label);
        expect(g.count).toBe(mine.length);
        const cons = h.framing.connections.filter((c) => c.label === g.label);
        const panes = new Set(cons.map((c) => h.framing.members[c.from]!.pane));
        expect(g.total).toBe(panes.has(undefined) ? cons.length : panes.size);
        expect(g.mph).toBe(mine[0]!.mph);
      }
      expect(r.peakMph).toBeGreaterThanOrEqual(Math.max(...h.failures.map((f) => f.mph)) - 1);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
  }, 120000);
});

describe("Spec 07 — spawning", () => {
  test("INST-17: the tornado waits to be spawned; Spawn starts it at the chosen speed; Restart waits again", async () => {
    const { createSpawnGate } = await import("../../src/ui/spawnGate");
    const sim = createSim({ buildings: false }, 1);
    const gate = createSpawnGate(sim, 1);
    expect(gate.waiting).toBe(true);
    for (let i = 0; i < 30; i++) sim.advance(0.1);
    expect(sim.time).toBe(0);
    expect(sim.snapshot.tornado.vMax).toBe(0);
    gate.setSpeed(2); // chosen while waiting: applies on spawn
    expect(sim.timeScale).toBe(0);
    gate.spawn();
    expect(gate.waiting).toBe(false);
    expect(sim.timeScale).toBe(2);
    sim.advance(0.1);
    expect(sim.time).toBeGreaterThan(0.19);
    sim.reset();
    gate.wait();
    sim.advance(0.5);
    expect(sim.time).toBe(0);
    expect(gate.waiting).toBe(true);
  });

  test("INST-24: a path made longer, faster or turned while the tornado waits has its middle in the town's middle again; once it runs it goes on from where it is", async () => {
    const { createSpawnGate } = await import("../../src/ui/spawnGate");
    const sim = createSim({ buildings: false, track: "straight" }, 1);
    const gate = createSpawnGate(sim, 1);
    let placed = 0;
    gate.onPath = () => (placed++, sim.reset(), gate.wait());
    const set = (p: Partial<TornadoParams>) => (sim.setParams(p), Object.keys(p).forEach((k) => gate.changed(k)));
    const start = () => sim.snapshot.tornado.center;
    for (const [k, p] of [{ tMature: 700 }, { translationSpeed: 20 }, { heading: 120 }].entries()) {
      set(p);
      expect(placed).toBe(k + 1);
      const { translationSpeed: v, tUp, tMature, tRope } = sim.params;
      expect(Math.hypot(start().x, start().z)).toBeCloseTo((v * (tUp + tMature + tRope)) / 2, 6);
    }
    set({ vPeak: 70 });
    expect(placed).toBe(3);
    gate.spawn();
    sim.advance(0.1);
    set({ tMature: 100 });
    expect(placed).toBe(3);
    expect(sim.time).toBeGreaterThan(0);
  });
});

describe("Spec 07 — storm panels", () => {
  test("INST-18: in the life cycle one Play/Pause drives the sim: paused 0, playing the tornado speed; outside it, the panel's own", async () => {
    const { lifeCycleSimSpeed } = await import("../../src/ui/stormPanel");
    expect(lifeCycleSimSpeed(true, false, 2)).toBe(0);
    expect(lifeCycleSimSpeed(true, true, 2)).toBe(2);
    expect(lifeCycleSimSpeed(true, true, 0.25)).toBe(0.25);
    expect(lifeCycleSimSpeed(false, true, 2)).toBeNull();
    expect(lifeCycleSimSpeed(false, false, 2)).toBeNull();
  });

  test("INST-20: in the life cycle the sim's tornado runs only during the storm's tornado stage: a seek outside it puts a tornado on the ground back to waiting", async () => {
    const { seekNeedsRestart } = await import("../../src/ui/stormPanel");
    const { StormClock } = await import("../../src/sim/stormClock");
    const { LCS } = await import("../../src/core/storm");
    const c = new StormClock();
    c.on = true;
    let spawned = 0;
    // a tornado spawned in Mature storm (on the ground), then the life cycle from minute 0: back to waiting
    c.seek(LCS.start, () => spawned++);
    expect(c.phase).toBe("none");
    expect(seekNeedsRestart(c.phase, true)).toBe(true);
    expect(seekNeedsRestart(c.phase, false)).toBe(false); // waiting, or its run over: nothing to do
    // Jump to tornado (a minute before it) with one on the ground: back to waiting too
    c.seek(LCS.torStart - 1, () => spawned++);
    expect(seekNeedsRestart(c.phase, true)).toBe(true);
    // into the tornado stage: the clock spawns it (restarting it if one ran), nothing else
    c.seek(LCS.torStart + 1, () => spawned++);
    expect(c.phase).toBe("running");
    expect(spawned).toBe(1);
    expect(seekNeedsRestart(c.phase, true)).toBe(false);
    // past it, into the decay: a tornado still on the ground goes; one whose run ended stays, with
    // the town's damage
    c.seek(LCS.decayStart + 5, () => spawned++);
    expect(seekNeedsRestart(c.phase, true)).toBe(true);
    expect(seekNeedsRestart(c.phase, false)).toBe(false);
  });

  test("INST-19: a storm view stands at its bearing and distance from the storm's middle, looking at it", async () => {
    const { stormViewAt, STORM_MIDDLE } = await import("../../src/ui/stormPanel");
    expect(STORM_MIDDLE).toEqual([3, 1.5]);
    for (const [bearing, dist, h, th] of [[0, 35, 0.3, 4], [90, 60, 0.3, 4], [135, 60, 0.3, 5], [150, 45, 7, 3], [270, 35, 0.3, 4]] as const) {
      const v = stormViewAt(bearing, dist, h, th);
      const de = v.position[0] - STORM_MIDDLE[0];
      const dn = v.position[2] - STORM_MIDDLE[1];
      expect(Math.hypot(de, dn)).toBeCloseTo(dist, 9);
      // compass bearing: clockwise from north
      expect((((Math.atan2(de, dn) * 180) / Math.PI + 360) % 360)).toBeCloseTo(bearing % 360, 6);
      expect(v.position[1]).toBe(h);
      expect(v.target).toEqual([STORM_MIDDLE[0], th, STORM_MIDDLE[1]]);
    }
  });
});

describe("Spec 07 v1.22 — the storm steers the tornado", () => {
  test("INST-21: in the main sim Direction and Forward speed are the storm's motion and there is no Turn rate; the straight-track list keeps it", () => {
    const main = buildControlDefs({ storm: true });
    expect(main.find((d) => d.key === "turnRate")).toBeUndefined();
    const dir = main.find((d) => d.key === "heading")!;
    expect(dir.group).toBe("Basic");
    expect(dir.help).toMatch(/storm/);
    expect(main.find((d) => d.key === "translationSpeed")!.help).toMatch(/storm/);
    // the main sim's track is the storm's: Direction moves the storm, and the tornado with it
    const sim = createSim({ buildings: false, track: "storm" }, 1, { heading: 120 });
    sim.advance(0.25);
    const v = sim.snapshot.storm!.vel;
    expect(Math.atan2(-v.z, v.x) * (180 / Math.PI)).toBeCloseTo(120, 9);
    expect(sim.snapshot.tornado.velocity).toEqual(v);
    // the straight-track controls (default) still have the turn rate
    expect(buildControlDefs().find((d) => d.key === "turnRate")).toBeDefined();
  });
});

describe("Spec 07 v1.22 — the probe reads the storm's wind", () => {
  test("INST-22: the probe shows the storm's wind at the point and its kind, matching Spec 11's surface field; the swirl is the vortex's alone", () => {
    const g = growthSimple(LCS.torStart + 2, 6, 0.5);
    const { st } = stormAt(g, 0.5, STORM_PRESETS.Classic, 1.2, 300, [0, 0]);
    st.rfdWindK = 1;
    const grid = buildSurfaceGrid(st, 0, 1, 3);
    const a = 0.4;
    const storm = makeStormSurface(grid, 0, 0, Math.cos(a), Math.sin(a));
    const s0 = baseState({ velocity: { x: 12, z: -5 } });
    const s1 = { ...s0, storm };
    const kinds = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const p = { x: -9000 + (k % 20) * 900, y: 10, z: -9000 + Math.floor(k / 20) * 900 };
      const r = probeAt(p, s1, "open");
      const want = sampleSurface(storm, p.x, p.z);
      expect(r.storm).toBeDefined();
      expect(Math.abs(r.storm!.speed - Math.hypot(want.x, want.z))).toBeLessThanOrEqual(0.1);
      expect(r.storm!.kind).toBe(KIND_NAMES[surfaceKindAt(storm, p.x, p.z)]);
      kinds.add(r.storm!.kind);
      // the swirl and radial flow are the vortex's: the same as without the storm
      const r0 = probeAt(p, s0, "open");
      expect(r.tangential).toBeCloseTo(r0.tangential, 6);
      // (v1.33: the slow inflow gives way to the storm's wind outside the core, Spec 01 WIND-39)
      const from = Math.hypot(p.x - s0.center.x, p.z - s0.center.z);
      expect(r.radial).toBeCloseTo(windComponents(from, p.y, s0, "open", carriedWeight(from, s0)).radial, 6);
    }
    expect([...kinds].sort()).toEqual(["rear-flank downdraft (RFD)", "forward-flank outflow", "inflow"].sort());
    expect(probeAt({ x: 100, y: 10, z: 0 }, s0, "open").storm).toBeUndefined();
  });

  test("INST-22: the probe shows the suction vortices' number and orbit period when they are on, none otherwise", async () => {
    const { subvortexState, seedSubvortices } = await import("../../src/core/wind/subvortex");
    const { createRng } = await import("../../src/core/math/rng");
    const { MULTI_VORTEX } = await import("../../src/config/wind");
    const s0 = baseState({ rMax: 400 });
    const s1 = { ...s0, subvortices: subvortexState(s0, 4, 2, seedSubvortices(createRng(3)))! };
    for (const p of [{ x: 0, y: 10, z: 0 }, { x: 380, y: 10, z: 0 }, { x: 2000, y: 10, z: -900 }]) {
      const r = probeAt(p, s1, "open");
      expect(r.subvortices?.count).toBe(4);
      // 2π / Ω, Ω = k_Ω·V_max / R_max
      expect(r.subvortices!.periodS).toBeCloseTo((2 * Math.PI * s0.rMax) / (MULTI_VORTEX.orbitK * s0.vMax), 9);
      expect(probeAt(p, s0, "open").subvortices).toBeUndefined();
      expect(probeAt(p, { ...s1, subvortices: { ...s1.subvortices, weight: 0 } }, "open").subvortices).toBeUndefined();
    }
  });
});
