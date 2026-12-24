/**
 * Buildings wait for their wind (Spec 03 v2.18, Spec 22 v1.19): a building is looked at again when wind and pressure could break the weakest part it
 * has left. Whatever else can reach it wakes it.
 */
import { afterEach, describe, expect, test } from "vitest";
import { deficitAfter } from "../../src/core/damage/loads";
import { calmByClass, createHouse, quietRise, updateBuilding } from "../../src/core/damage/building";
import type { Building } from "../../src/core/damage/types";
import { SPARE_RATE, WindRateBound } from "../../src/core/wind/rateBound";
import { pressureAt } from "../../src/core/wind/pressure";
import { windAt } from "../../src/core/wind/windField";
import { resolveImpact } from "../../src/core/impact/impact";
import { uniformField } from "../../src/core/terrain/roughness";
import { randomHouseSpec } from "../../src/sim/city";
import { WAITING } from "../../src/sim/buildingWait";
import { createSim } from "../../src/sim/loop";
import { createRng } from "../../src/sim/rng";
import type { SimFrame, TornadoParams } from "../../src/sim/types";
import { createWorld } from "../../src/sim/world";
import type { World } from "../../src/sim/world";
import { baseState } from "../helpers";

type SimState = SimFrame["curr"];
const DT = 1 / 30;
/** The states of a real storm at every damage step, with its suction vortices, its rear-flank winds and its ground, over an empty town. */
function storm(seconds: number, params: Partial<TornadoParams> = {}, from = { x: -330, z: 40 }): SimState[] {
  const sim = createSim({ buildings: false, multiVortex: true, stormWinds: true, start: from }, 4, { vPeak: 85, rMax: 90, tUp: 0, tMature: 600, tRope: 0, translationSpeed: 18, ...params });
  return Array.from({ length: Math.round(seconds / DT) }, () => sim.advance(DT).curr);
}
const PASS = storm(14);
/** A corner of the mixed town in its way. */
const town = () => createWorld(4, true, { x: 0, z: 150, radius: 420 }, undefined, false, undefined, "mixed");
const all = (w: World) => [...w.buildings, ...w.blocks];
const step = (w: World, s: SimState, fail: (id: number, part: string, index: number) => void = () => {}) =>
  w.update(DT, s.tornado, s.terrain, s.time, (b, r) => fail(b.id, r.part, r.index), (b, r) => fail(b.id, r.part, r.index));
afterEach(() => void (WAITING.on = true));

describe("Spec 03, Spec 22 — buildings wait for their wind", () => {
  test("DMG-18: the pressure inside a house nobody looked at comes out as if it had been looked at at every step", () => {
    for (const tau of [2, 0.05]) {
      let step = 300;
      const [from, to, n, dt] = [500, 640, 12, 1 / 30];
      for (let k = 1; k <= n; k++) step += (from + ((to - from) * k) / (n + 1) - step) * (1 - Math.exp(-dt / tau));
      expect(deficitAfter(300, from, to, n, dt, tau)).toBeCloseTo(step, 8);
    }
  });

  test("DMG-18: within the rise a house is given, nothing of it fails, whichever way the wind turns", () => {
    const rng = createRng(12);
    let tried = 0;
    for (let k = 0; k < 60; k++) {
      const b = createHouse(randomHouseSpec(k, rng, 0, 0, rng() * 6), rng);
      // (Some with damage a gust left.)
      const gust = 25 + 35 * rng();
      const d0 = rng() * 7;
      for (let i = 0; i < 6; i++) updateBuilding(b, { x: gust * Math.cos(d0), y: 0, z: gust * Math.sin(d0) }, 0, 1 / 30, i / 30);
      for (let i = 0; i < 40; i++) {
        const u = 60 * rng();
        const a = rng() * 7;
        const w = { x: u * Math.cos(a), y: 3 * rng(), z: u * Math.sin(a) };
        const apc = 600 * rng();
        const rise = quietRise(b, w, apc);
        if (rise <= 0) continue;
        tried++;
        const t = rng() * 7;
        const now = { x: w.x + rise * Math.cos(t), y: w.y, z: w.z + rise * Math.sin(t) };
        for (const p of [apc, -apc]) expect(calmByClass(b, now, p)).toBe(true);
      }
    }
    expect(tried).toBeGreaterThan(300);
  });

  test("DMG-18: neither the wind nor the pressure at a point rises faster than a wait allows for: in the core, among its suction vortices, in the rear-flank winds", () => {
    const rng = createRng(5);
    const passes = [PASS, storm(4, { tUp: 3, tMature: 1 }, { x: 0, z: 0 })];
    let band = 0;
    for (const P of passes) {
      // Steps at which every building is looked at again whatever its wait: a new wind grid of the storm's, new ground, a tornado that jumps.
      const look = new WindRateBound(1);
      const again = P.map((s, n) => !look.begin(s.tornado, s.terrain, s.time) || look.jumped || s.tornado.storm?.grid !== P[n - 1]?.tornado.storm?.grid);
      const bound = new WindRateBound(1);
      for (let n = 0; n + 16 < P.length; n++) {
        const s = P[n]!;
        bound.begin(s.tornado, s.terrain, s.time);
        if (n % 9 || !bound.known) continue;
        for (let k = 0; k < 25; k++) {
          const [r, a] = [k % 5 ? 700 * rng() : 3000 * rng(), 7 * rng()];
          const p = { x: s.tornado.center.x + r * Math.cos(a), y: 5, z: s.tornado.center.z + r * Math.sin(a) };
          const speed = (q: SimState) => {
            const w = windAt(p, q.tornado, q.terrain);
            return Math.hypot(w.x, w.y, w.z);
          };
          const margin = 1 + 12 * rng();
          const wait = bound.wait(p.x, p.z, margin / SPARE_RATE, 15);
          const d0 = pressureAt(p.x, p.z, s.tornado);
          const each = SPARE_RATE * bound.pressureStep(p.x, p.z, d0, 15);
          if (each === Infinity) band++;
          for (let i = 1; i <= 15; i++) {
            const q = P[n + i]!;
            if (again[n + i]) break;
            if (i < wait) expect(speed(q) - speed(s), `r ${r.toFixed(0)} m, step ${i} of ${wait}`).toBeLessThanOrEqual(margin);
            expect(Math.abs(pressureAt(p.x, p.z, q.tornado) - d0), `r ${r.toFixed(0)} m`).toBeLessThanOrEqual(each * i + 1e-9);
          }
        }
      }
    }
    expect(PASS[60]!.tornado.subvortices!.weight).toBeGreaterThan(0);
    expect(band).toBeGreaterThan(20);
  });

  test("DMG-18, BLDG-32: a storm breaks the same parts at the same steps, waiting or not, over houses and typed buildings, and leaves the same peak winds and inside pressures, for far fewer looks", () => {
    const pass = (on: boolean) => {
      WAITING.on = on;
      const w = town();
      const log: string[] = [];
      // The last two seconds without a tornado: what is left inside leaks out.
      for (const [n, s] of PASS.entries()) step(w, n < PASS.length - 60 ? s : { ...s, tornado: { ...s.tornado, vMax: 0 } }, (id, part, index) => log.push(`${n} ${id} ${part} ${index}`));
      return { w, log };
    };
    const [full, waited] = [pass(false), pass(true)];
    expect(full.log.length).toBeGreaterThan(300);
    expect(full.w.blocks.some((b) => b.dod > 0)).toBe(true);
    expect(waited.log).toEqual(full.log);
    const [a, b] = [all(full.w), all(waited.w)];
    const inside = (x: (typeof a)[number]) => ("samples" in x ? Math.max(...x.deficitIn) : x.deficitIn);
    a.forEach((x, i) => {
      expect(Math.abs(b[i]!.peakMph - x.peakMph), `peak wind of ${i}`).toBeLessThan(0.25);
      expect(Math.abs(inside(b[i]!) - inside(x)), `pressure in ${i}`).toBeLessThan(1);
    });
    expect(waited.w.looks).toBeLessThan(0.65 * full.w.looks);
  });

  describe("what wakes a waiting building", () => {
    /** One house, well outside a steady tornado, and that it is waiting. */
    const alone = () => {
      const rng = createRng(8);
      const w = createWorld(3, true, undefined, [{ ...randomHouseSpec(0, rng, 0, 0, 0.3), cls: "strong" }], false);
      const b = w.buildings[0]!;
      let n = 0;
      const go = (o: Parameters<typeof baseState>[0] = {}, terrain: Parameters<World["update"]>[2] = "suburban") => {
        const before = w.looks;
        w.update(DT, baseState({ vMax: 60, rMax: 100, center: { x: -420 + 0.3 * n, z: 0 }, velocity: { x: 9, z: 0 }, ...o }), terrain, n++ * DT);
        return w.looks > before;
      };
      const settle = () => {
        for (let k = 0; k < 60 && go(); k++);
        // It waits from here: at least three steps more.
        for (let k = 0; k < 40; k++) if (go()) break;
        expect([go(), go()]).toEqual([false, false]);
      };
      settle();
      return { w, b, go };
    };

    test("DMG-19: a hit by debris, of a neighbor's or a tree's part too: seen at the next step, and the broken window's opening at once after it", () => {
      const { b, go } = alone();
      const hit = resolveImpact(b, { kind: "pane", index: 0, face: b.panels[b.panes[0]!.panel]!.face }, { label: "2x4", family: "rod", mass: 4, dims: [0.038, 0.089, 2.4] }, 30, createRng(1))!;
      b.impacts.push(hit.impact);
      expect(go()).toBe(true);
      expect(b.impacts).toHaveLength(0);
      expect(b.breached).toBe(true);
      // Something of it failed: looked at again at once, now that the wind comes in.
      expect(go()).toBe(true);
    });

    test("DMG-19: a slide, a change by the detail zone or anyone's touch; the detail zone taking it and giving it back, its inside pressure as it was", () => {
      const { w, b, go } = alone();
      w.touch(b);
      expect(go()).toBe(true);
      const was = b.deficitIn;
      b.detail = true;
      w.touch(b);
      for (let k = 0; k < 40; k++) expect(go()).toBe(false);
      expect(b.deficitIn).toBe(was);
      b.detail = false;
      w.touch(b);
      expect(go()).toBe(true);
      // One step's worth of leaking in, not forty.
      expect(Math.abs(b.deficitIn - was)).toBeLessThan(0.05 * Math.abs(pressureAt(0, 0, baseState({ vMax: 60, rMax: 100, center: { x: -400, z: 0 } })) - was) + 1);
    });

    test("DMG-19: a new roughness field, a new wind grid of the storm's, a tornado that jumps, or new settings", () => {
      const { w, go } = alone();
      expect(go({}, uniformField(0.3, 7))).toBe(true);
      const b = alone();
      expect(b.go({ vMax: 90 })).toBe(true);
      const c = alone();
      c.w.lookAgain();
      expect(c.go()).toBe(true);
      const d = alone();
      expect(d.go({ storm: PASS[0]!.tornado.storm! })).toBe(true);
      void w;
    });

    test("DMG-19: new settings reach the buildings through the sim, and a reset starts over", () => {
      const sim = createSim({ houses: [randomHouseSpec(0, createRng(8), 0, 0, 0.3)], trees: false, start: { x: -500, z: 0 } }, 1, { vPeak: 60, rMax: 100, tUp: 0, translationSpeed: 9 });
      const looks = () => (sim.world as World).looks;
      for (let k = 0; k < 40; k++) sim.advance(DT);
      let n = looks();
      sim.setParams({ updraftMax: 31 } as Partial<TornadoParams>);
      sim.advance(DT);
      sim.advance(DT);
      expect(looks()).toBeGreaterThan(n);
      sim.reset();
      expect(looks()).toBe(0);
      sim.advance(DT);
      sim.advance(DT);
      expect(looks()).toBeGreaterThan((n = 0));
      sim.dispose();
    });
  });
});
