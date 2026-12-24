import { describe, expect, test } from "vitest";
import { DI2_DODS, ROOF_BRACING_FACTOR } from "../../src/config/buildings";
import { allFailures, CALM_SCREEN, calmByClass, createHouse, degreeOfDamage, efFromDamage, updateBuilding } from "../../src/core/damage/building";
import { kmMedian, samplePassCase, steadyRamp, tornadoPass } from "../../src/core/damage/steadyRamp";
import type { Building } from "../../src/core/damage/types";
import { fenceNormal } from "../../src/core/damage/extras";
import { efRating, mphToMs } from "../../src/core/wind/efScale";
import { windAt } from "../../src/core/wind/windField";
import { randomHouseSpec } from "../../src/sim/city";
import { createRng } from "../../src/sim/rng";
import { calibrationTown, townPassSamples } from "../../src/sim/calibrationTown";
import type { ReachSample } from "../../src/sim/calibrationTown";
import { exactHouse, randomHouses, rec } from "../houseHelpers";
import { check } from "../helpers";
import { DebrisField } from "../../src/core/debris/field";

/** DMG-09 / DMG-16: a lone house (no town flattening) — inside the DI 2 bounds for DOD 1–6,
 *  between the expected speed and 1.15 × the upper bound for DOD 7–10 (Spec 03 Decision 4). */
function expectStage1Band(m: number, r: (typeof DI2_DODS)[number]): void {
  expect(m, `DOD ${r.dod}`).toBeGreaterThanOrEqual(r.dod <= 6 ? r.lower : r.expected);
  expect(m, `DOD ${r.dod}`).toBeLessThanOrEqual(r.dod <= 6 ? r.upper : 1.15 * r.upper);
}

describe("Spec 03 — damage (component houses)", () => {
  test("DMG-01: failures are permanent and DOD never decreases", () => {
    for (const { b, rng } of randomHouses(30, 3)) {
      const c = samplePassCase(rng);
      let lastDod = 0;
      let lastN = 0;
      for (let t = 0, x = -6 * c.state.rMax; x < 6 * c.state.rMax; t += 1 / 30, x += 15 / 30) {
        const st = { ...c.state, velocity: { x: 15, z: 0 }, center: { x, z: 0 } };
        updateBuilding(b, windAt({ x: 0, y: b.roofHeight, z: c.offset }, st, "open"), 0, 1 / 30, t);
        const n = allFailures(b).length;
        check(b.dod >= lastDod && n >= lastN, () => `house ${b.id} at ${t} s: DOD ${lastDod} to ${b.dod}, ${lastN} failures to ${n}`);
        lastDod = b.dod;
        lastN = n;
      }
    }
  });

  test("DMG-02: dependencies and bracing", () => {
    for (const { b, rng } of randomHouses(120, 11)) {
      const c = samplePassCase(rng);
      tornadoPass(b, c.state, "open", c.offset);
      for (const s of b.sections) {
        const bay = b.bays[s.col]!.failed;
        if (bay) {
          for (const r of [s.cover, s.deck]) if (r) expect(r.time).toBeLessThanOrEqual(bay.time);
        }
      }
      const panelTimes = b.panels.map((p) => p.failed?.time ?? Infinity).sort((x, y) => x - y);
      const halfDown = panelTimes[Math.ceil(b.panels.length / 2) - 1]!;
      for (const pt of b.partitions) if (pt.failed) expect(pt.failed.time).toBeGreaterThanOrEqual(halfDown);
      if (b.sweep.failed) {
        expect(b.panels.every((p) => p.failed && p.failed.time <= b.sweep.failed!.time)).toBe(true);
        expect(b.partitions.every((p) => p.failed)).toBe(true);
        expect(b.coreRoom.failed).toBeTruthy();
      }
    }
    // Bracing: a side-wall load between cap and 1.6·cap fails panels only once their bays are gone.
    const strong = { siding: 1e9, roofCover: 1e9, roofDeck: 1e9, window: 1e9, garage: 1e9, anchorage: 1e9, partition: 1e9, sweep: 1e9 };
    const cap = 2000;
    const q = (1.3 * cap) / (-(-0.7) + 0.18); // side panel: |q(Cp − Cpi)| = 1.3·cap
    const speed = Math.sqrt((2 * q) / 1.2);
    const braced = exactHouse({ ...strong, wallPanel: cap, roofBay: 1e9 });
    updateBuilding(braced, { x: speed, y: 0, z: 0 }, 0, 1, 0);
    const sideFaces = [1, 3];
    expect(braced.panels.filter((p) => sideFaces.includes(p.face) && p.failed).length).toBe(0);
    const unbraced = exactHouse({ ...strong, wallPanel: cap, roofBay: 1e9 });
    unbraced.bays.forEach((bay, i) => (bay.failed = rec("roofBay", i)));
    unbraced.breached = true;
    unbraced.minCap = 0;
    updateBuilding(unbraced, { x: speed, y: 0, z: 0 }, 0, 1, 0);
    expect(unbraced.panels.some((p) => p.failed)).toBe(true);
    expect(ROOF_BRACING_FACTOR).toBe(1.6);
  });

  test("DMG-03: a windward garage breach makes the first roof bay fail at lower wind", () => {
    const strong = { window: 1e9, garage: 1e9, roofDeck: 1e9, roofCover: 1e9, siding: 1e9, anchorage: 1e9, wallPanel: 1e9 };
    const dir = Math.PI / 2; // toward +Z, into the front face (local −Z) at yaw 0
    const firstBay = (b: Building) => {
      steadyRamp(b, dir);
      return Math.min(...b.bays.map((x) => x.failed?.mph ?? Infinity));
    };
    const intact = exactHouse(strong);
    const breached = exactHouse(strong);
    breached.garage!.failed = rec("garage");
    breached.breached = true;
    expect(firstBay(breached)).toBeLessThan(firstBay(intact) - 10);
  });

  test("DMG-16: isolated passes at town sites (calibration stage 1) reach DOD 1–6 inside the DI 2 bounds, DOD 7–10 up to 1.15 × the upper bound", () => {
    const s = townPassSamples(800, 4242).samples;
    for (const r of DI2_DODS) expectStage1Band(kmMedian(s[r.dod]!), r);
  }, 120000);

  test("DMG-05: weak < standard < strong for roof-structure loss (town sites, 10 m open basis)", () => {
    const dod6 = (cls: "weak" | "standard" | "strong") => kmMedian(townPassSamples(200, 77, cls).samples[6]!);
    const weak = dod6("weak");
    const standard = dod6("standard");
    const strong = dod6("strong");
    expect(weak).toBeLessThan(standard);
    expect(strong).toBeGreaterThan(standard);
  }, 120000);

  test("DMG-06: under 1% of standard houses damaged below 50 mph on the 10 m open basis", () => {
    // 50 mph at 10 m over open terrain is this local (roof-height) wind at a town house.
    const local = 50 / townPassSamples(300, 32).ratio[1]!;
    let damaged = 0;
    const houses = randomHouses(1000, 5);
    for (const { b, rng } of houses) {
      const a = rng() * Math.PI * 2;
      const ms = mphToMs(local);
      updateBuilding(b, { x: ms * Math.cos(a), y: 0, z: ms * Math.sin(a) }, 0, 10, 0);
      if (b.dod > 0) damaged++;
    }
    expect(damaged / houses.length).toBeLessThan(0.01);
  });

  test("DMG-07: same seed gives identical layouts, capacities and damage", () => {
    const run = () => {
      const rng = createRng(99);
      const b = createHouse(randomHouseSpec(0, rng, 0, 0, 1), rng);
      const c = samplePassCase(rng);
      tornadoPass(b, c.state, "open", c.offset);
      return { panels: b.panels, sections: b.sections, bays: b.bays, panes: b.panes, dod: b.dod };
    };
    expect(run()).toEqual(run());
  });

  test("DMG-08: EF estimate adjusts within the DI 2 bounds by construction quality", () => {
    for (const r of DI2_DODS) {
      const [weak, std, strong] = (["weak", "standard", "strong"] as const).map((c) => efFromDamage(r.dod, c));
      // broken windows (DOD 3) say nothing of a strong house's framing: expected value (v2.13)
      const top = r.dod === 3 ? r.expected : r.upper;
      expect([weak!.mph, std!.mph, strong!.mph]).toEqual([r.lower, r.expected, top]);
      expect(strong!.ef).toBe(efRating(mphToMs(top)));
      expect(std!.low).toBe(efRating(mphToMs(r.lower)));
    }
    expect([efFromDamage(10, "weak").ef, efFromDamage(10).ef, efFromDamage(10, "strong").ef]).toEqual([3, 4, 5]);
    expect([efFromDamage(3, "weak").ef, efFromDamage(3).ef, efFromDamage(3, "strong").ef]).toEqual([0, 1, 1]);
    expect(efFromDamage(3, "strong").basis).toContain("debris");
  });

  test("DMG-09: steady wind ramps, on the 10 m open basis, land inside the DI 2 bounds (DOD 7–10 up to 1.15 × the upper bound)", () => {
    // The ramp's wind is the house's local roof-height wind; the calibration setting's own
    // 10 m open ÷ roof ratio at first reach puts it on the EF scale's basis.
    const ratio = townPassSamples(300, 32).ratio;
    const s: ReachSample[][] = Array.from({ length: 11 }, () => []);
    for (const { b, rng } of randomHouses(400, 31)) {
      const f = steadyRamp(b, rng() * Math.PI * 2);
      for (let d = 1; d <= 10; d++) s[d]!.push(Number.isFinite(f[d]!) ? { t: f[d]! * ratio[d]!, observed: true } : { t: 280 * ratio[d]!, observed: false });
    }
    for (const r of DI2_DODS) expectStage1Band(kmMedian(s[r.dod]!), r);
  }, 120000);

  test("DMG-10: EF5-strength cores can produce EF5 surveys; EF4-strength ones cannot (town sites, 10 m open peak)", () => {
    const town = calibrationTown();
    const survey = (vMax: number, cls: "standard" | "strong", seed: number) => {
      const rng = createRng(seed);
      return Array.from({ length: 150 }, (_, i) => {
        const site = town.sites[Math.floor(rng() * town.sites.length)]!;
        const b = createHouse(randomHouseSpec(i, rng, site.x, site.z, site.yaw, cls), rng);
        const c = samplePassCase(rng);
        const r = tornadoPass(b, { ...c.state, vMax }, town.terrain, c.offset * 0.5, site);
        return { ef: efFromDamage(b.dod, b.cls).ef, peak: r.peak10Mph };
      });
    };
    expect(survey(85, "strong", 21).some((r) => r.ef === 5)).toBe(true);
    for (const cls of ["standard", "strong"] as const)
      for (const r of survey(50, cls, 22)) {
        expect(r.peak).toBeLessThan(200);
        expect(r.ef === 5).toBe(false);
      }
  }, 120000);

  test("DMG-11: DOD follows the component-fraction rules", () => {
    const fresh = () => exactHouse();
    const b0 = fresh();
    expect(degreeOfDamage(b0)).toBe(0);
    const b1 = fresh();
    b1.siding[0]!.failed = rec("siding");
    expect(degreeOfDamage(b1)).toBe(1);
    const b2 = fresh();
    b2.sections[0]!.cover = rec("roofCover");
    expect(degreeOfDamage(b2)).toBe(2);
    const b4 = fresh();
    const n20 = Math.ceil(b4.sections.length * 0.2);
    for (let i = 0; i < n20; i++) b4.sections[i]!.cover = rec("roofCover", i);
    expect(degreeOfDamage(b4)).toBe(4);
    const b5 = fresh();
    b5.anchorage.failed = rec("anchorage");
    expect(degreeOfDamage(b5)).toBe(5);
    const b6 = fresh();
    for (let i = 0; i < Math.ceil(b6.bays.length / 3); i++) b6.bays[i]!.failed = rec("roofBay", i);
    expect(degreeOfDamage(b6)).toBe(6);
    const b7 = fresh();
    for (let i = 0; i < Math.ceil(b7.panels.length / 2); i++) b7.panels[i]!.failed = rec("wallPanel", i);
    expect(degreeOfDamage(b7)).toBe(7);
    const b8 = fresh();
    for (let i = 0; i < Math.ceil(b8.panels.length * 0.75); i++) b8.panels[i]!.failed = rec("wallPanel", i);
    b8.partitions[0]!.failed = rec("partition", 0);
    expect(degreeOfDamage(b8)).toBe(7); // one interior wall still up
    b8.partitions[1]!.failed = rec("partition", 1);
    expect(degreeOfDamage(b8)).toBe(8); // core room may still stand
    b8.coreRoom.failed = rec("coreRoom");
    expect(degreeOfDamage(b8)).toBe(9); // no interior rooms left: the exterior stubs are DOD 9
    const b9 = fresh();
    b9.panels.forEach((p, i) => (p.failed = rec("wallPanel", i)));
    b9.partitions.forEach((p, i) => (p.failed = rec("partition", i)));
    expect(degreeOfDamage(b9)).toBe(8);
    b9.coreRoom.failed = rec("coreRoom");
    expect(degreeOfDamage(b9)).toBe(9);
    b9.sweep.failed = rec("sweep");
    expect(degreeOfDamage(b9)).toBe(10);
  });

  test("DMG-13: roof bays collapse when their bearing walls fall, and drop instead of launching", () => {
    const breeze = { x: 10, y: 0, z: 0 };
    const front = (b: Building, col: number) => b.panels.findIndex((p) => p.face === 3 && p.col === col);
    // One missing panel: the top plate bridges it, the bay stands.
    const one = exactHouse();
    one.panels[front(one, 1)]!.failed = rec("wallPanel", front(one, 1));
    one.breached = true;
    one.minCap = 0;
    updateBuilding(one, breeze, 0, 1 / 30, 0);
    expect(one.bays[1]!.failed).toBeNull();
    // Two adjacent missing panels: the bay over them collapses.
    const two = exactHouse();
    for (const col of [1, 2]) two.panels[front(two, col)]!.failed = rec("wallPanel", front(two, col));
    two.breached = true;
    two.minCap = 0;
    const events: { part: string; sign: number; index: number }[] = [];
    updateBuilding(two, breeze, 0, 1 / 30, 0, (r) => events.push(r));
    expect(two.bays[1]!.failed?.sign).toBe(-1);
    expect(events.some((e) => e.part === "roofBay" && e.sign === -1)).toBe(true);
    // Half the gable end wall down: the end bay collapses.
    const gable = exactHouse();
    const ends = gable.panels.flatMap((p, i) => (p.face === 0 ? [i] : []));
    for (const i of ends.slice(0, Math.ceil(ends.length / 2))) gable.panels[i]!.failed = rec("wallPanel", i);
    gable.breached = true;
    gable.minCap = 0;
    updateBuilding(gable, breeze, 0, 1 / 30, 0);
    expect(gable.bays[gable.nx - 1]!.failed?.sign).toBe(-1);
    // A collapsed bay's debris drops: no upward launch.
    const f = new DebrisField(1);
    f.spawnFrom(two, { ...two.bays[1]!.failed!, wind: { x: 60, y: 0, z: 0 } });
    for (const p of [...f.pieces, ...f.settled].filter((q) => q.kind === "roofPanel")) expect(p.vel.y).toBeLessThanOrEqual(0);
  });

  test("DMG-12: damage is progressive across separate evaluations", () => {
    let checked = 0;
    for (const { b, rng } of randomHouses(80, 41)) {
      const c = samplePassCase(rng);
      tornadoPass(b, c.state, "open", c.offset);
      if (b.dod < 7) continue;
      checked++;
      const panelTimes = new Set(b.panels.flatMap((x) => (x.failed ? [x.failed.time] : [])));
      const all = new Set(allFailures(b).map((r) => r.time));
      expect(all.size).toBeGreaterThan(3);
      expect(panelTimes.size).toBeGreaterThanOrEqual(2);
    }
    expect(checked).toBeGreaterThan(10);
  }, 60000);

  test("DMG-14: every house records its closest approach to the core edge", async () => {
    const { createWorld } = await import("../../src/sim/world");
    const { baseState } = await import("../helpers");
    const world = createWorld(7);
    const all = world.buildings;
    expect(all.length).toBeGreaterThan(10);
    for (const b of all) expect(world.closestEdge(b)).toBe(Infinity);
    // A destroyed house still records it.
    const gone = all[0]!;
    world.setDod(gone, 10);
    // Calm: nothing recorded.
    world.update(1 / 30, baseState({ vMax: 0, center: { x: gone.x, z: gone.z } }), "open", 0);
    expect(world.closestEdge(gone)).toBe(Infinity);
    // The tornado moves and changes size; the record is the minimum of (distance − R_max) at each step.
    const steps = [
      { center: { x: -3000, z: 0 }, rMax: 100 },
      { center: { x: 0, z: 0 }, rMax: 200 },
      { center: { x: 1500, z: 300 }, rMax: 400 },
    ];
    const expected = all.map(() => Infinity);
    steps.forEach((st, k) => {
      world.update(1 / 30, baseState({ vMax: 1, ...st }), "open", k);
      all.forEach((b, i) => (expected[i] = Math.min(expected[i]!, Math.hypot(b.x - st.center.x, b.z - st.center.z) - st.rMax)));
      // (Worked out from the storm's path when asked for: some after every step, the rest at the end.)
      for (let i = k; i < all.length; i += 5) expect(world.closestEdge(all[i]!)).toBe(expected[i]);
    });
    all.forEach((b, i) => expect(world.closestEdge(b)).toBe(expected[i]));
    expect(all.some((b) => world.closestEdge(b) < 0)).toBe(true); // some were inside the core
  });

  test("DMG-17: the calm screen by part class changes nothing: houses evaluated with it and in full end the same", () => {
    // Ramps from random directions with gusty swings and pressure changes, through every stage of
    // damage: two copies of each house, one with the screen, one evaluated in full.
    const strip = (b: Building) => JSON.stringify(b, (k, v) => (k === "minCap" ? undefined : v));
    let passed = 0;
    let calls = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const A = randomHouses(30, 100 + seed);
      const B = randomHouses(30, 100 + seed);
      const rng = createRng(seed);
      A.forEach(({ b: a }, h) => {
        const b = B[h]!.b;
        // each part class's capacities scaled by its own factor (0.1–10, log-uniform, or out of
        // play at 1000), the same in both copies, so every class is sometimes the weakest; a third
        // of the houses keep only one class in play
        const focus = rng() < 0.35 ? Math.floor(rng() * 18) : -1;
        const f = Array.from({ length: 18 }, (_, i) => (focus >= 0 ? (i === focus ? Math.pow(10, 2 * rng() - 1) : 1000) : rng() < 0.5 ? 1000 : Math.pow(10, 2 * rng() - 1)));
        for (const x of [a, b]) {
          const e = x.extras!;
          const scale = (o: { cap: number } | null | undefined, i: number) => o && (o.cap *= f[i]!);
          x.siding.forEach((o) => scale(o, 0));
          x.panes.forEach((o) => scale(o, 1));
          scale(x.garage, 2);
          x.panels.forEach((o) => scale(o, 3));
          x.sections.forEach((o) => ((o.coverCap *= f[4]!), (o.deckCap *= f[5]!)));
          x.bays.forEach((o) => scale(o, 6));
          x.partitions.forEach((o) => scale(o, 7));
          scale(x.coreRoom, 8);
          scale(x.anchorage, 9);
          scale(x.sweep, 10);
          e.veneer?.forEach((o) => scale(o, 11));
          scale(e.porch, 12);
          if (e.chimney) (e.chimney.cap *= f[13]!), (e.chimney.capOpen *= f[13]!);
          e.gutters?.forEach((o) => scale(o, 14));
          scale(e.condenser, 15);
          e.fence?.forEach((o) => scale(o, 16));
          e.contents.forEach((o) => scale(o, 17));
        }
        // half the houses first meet a gust from another direction, evaluated in full in both
        // copies, that ends a few steps after the first roof bay or wall panel falls: damage as the
        // model makes it (a bay down with its gutters, panels unbraced, beside fallen ones, at a
        // fallen corner)
        let t = 0;
        if (rng() < 0.5) {
          const d0 = rng() * Math.PI * 2;
          CALM_SCREEN.classes = false;
          for (let k = 0, after = -1; k < 1200 && after < 5; k++) {
            const u = 3 + 0.08 * k;
            const wind = { x: u * Math.cos(d0), y: 0, z: u * Math.sin(d0) };
            t += 1 / 30;
            for (const x of [a, b]) updateBuilding(x, wind, 0, 1 / 30, t);
            if (after >= 0) after++;
            else if (a.bays.some((y) => y.failed) || a.panels.some((p) => p.failed)) after = 0;
          }
          CALM_SCREEN.classes = true;
        }
        const dir = rng() * Math.PI * 2;
        for (let k = 0; k < 1200; k++) {
          const u = 3 + 0.08 * k * (0.75 + 0.5 * rng());
          const d = dir + 0.6 * (rng() - 0.5);
          const wind = { x: u * Math.cos(d), y: 2 * (rng() - 0.5), z: u * Math.sin(d) };
          const deficit = rng() < 0.2 ? 3000 * rng() : 0;
          t += 1 / 30;
          const pApc = deficit - a.deficitIn; // as updateApc will see it (before its lag)
          if (calmByClass(a, wind, pApc)) passed++;
          CALM_SCREEN.classes = true;
          const ra = updateBuilding(a, wind, deficit, 1 / 30, t);
          CALM_SCREEN.classes = false;
          const rb = updateBuilding(b, wind, deficit, 1 / 30, t);
          CALM_SCREEN.classes = true;
          calls++;
          expect(ra).toBe(rb);
          if (a.sweep.failed) break;
        }
        expect(strip(a)).toBe(strip(b));
      });
    }
    // the screen was exercised (not only the global bound)
    expect(passed).toBeGreaterThan(calls / 20);
  });

  test("DMG-17: a house whose last fence run lies along the wind is calm: it isn't evaluated in full at every step (v2.18)", () => {
    const rng = createRng(3);
    const b = Array.from({ length: 40 }, (_, id) => createHouse(randomHouseSpec(id, rng, 0, 0, 0.4), rng)).find((h) => h.extras?.fence)!;
    const [first, side, last] = b.extras!.fence!;
    // Everything strong but the fence, of which only the run on one side is left.
    const strong = (o: { cap: number }) => (o.cap = 1e6);
    for (const l of [b.siding, b.panes, b.panels, b.bays, b.partitions, b.extras!.veneer ?? [], b.extras!.gutters ?? [], b.extras!.contents]) l.forEach(strong);
    b.sections.forEach((x) => (x.coverCap = x.deckCap = 1e6));
    for (const o of [b.coreRoom, b.anchorage, b.sweep, b.garage, b.extras!.porch, b.extras!.chimney, b.extras!.condenser]) if (o) strong(o);
    first!.failed = last!.failed = { part: "fence" } as never;
    const n = fenceNormal(b, side!);
    const wind = (along: number, across: number) => ({ x: 40 * (-n.z * along + n.x * across), y: 0, z: 40 * (n.x * along + n.z * across) });
    expect(calmByClass(b, wind(1, 0.02), 0)).toBe(true);
    expect(calmByClass(b, wind(0, 1), 0)).toBe(false);
    expect(updateBuilding(b, wind(1, 0.02), 0, 1 / 30, 0)).toBe(false);
    expect(updateBuilding(b, wind(0, 1), 0, 1 / 30, 1)).toBe(true);
    expect(side!.failed).toMatchObject({ part: "fence" });
  });
});
