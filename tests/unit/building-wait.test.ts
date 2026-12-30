/**
 * Buildings wait for their wind (Spec 03 v2.18, Spec 22 v1.19): a building is looked at again when wind and pressure could break the weakest part it
 * has left. Whatever else can reach it wakes it.
 */
import { afterEach, describe, expect, test } from "vitest";
import { deficitAfter } from "../../src/core/damage/loads";
import { calmByClass, calmFromCaps, createHouse, quietRise, updateBuilding } from "../../src/core/damage/building";
import type { Building } from "../../src/core/damage/types";
import { SPARE_RATE, WindRateBound } from "../../src/core/wind/rateBound";
import { pressureAt } from "../../src/core/wind/pressure";
import { windAt } from "../../src/core/wind/windField";
import { resolveImpact } from "../../src/core/impact/impact";
import { isField, uniformField } from "../../src/core/terrain/roughness";
import type { RoughnessField } from "../../src/core/terrain/roughness";
import { randomHouseSpec } from "../../src/sim/city";
import { BuildingWait, WAITING } from "../../src/sim/buildingWait";
import { createSim } from "../../src/sim/loop";
import { createRng } from "../../src/sim/rng";
import type { SimFrame, TornadoParams } from "../../src/sim/types";
import { wholeTown } from "../../src/sim/towns/whole";
import { TownHome } from "../../src/sim/towns/home";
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

  describe("a generated town's homes, thousands of them", () => {
    /** A storm over open ground whose roughness changes in one place, 200 m across, every second. */
    const ground = (n: number): RoughnessField => {
      const [cell, nx] = [50, 81];
      const eff = Array.from({ length: 16 }, () => new Float32Array(nx * nx).fill(Math.log(0.3)));
      for (const e of eff) for (let j = 58; j < 62; j++) for (let i = 58; i < 62; i++) e[i + j * nx] = Math.log(0.3 - 0.02 * Math.floor(n / 30));
      return { kind: "field", version: 1 + Math.floor(n / 30), cell, nx, nz: nx, originX: -2000, originZ: -2000, lnZ0: eff[0]!, eff, outsideLn: Math.log(0.3) };
    };
    const fields = new Map<number, RoughnessField>();
    const at = (n: number) => fields.get(Math.floor(n / 30)) ?? fields.set(Math.floor(n / 30), ground(n)).get(Math.floor(n / 30))!;

    test("DMG-20: no wait is wrong when the storm's wind grid or the ground is renewed, few are ended by it, and homes looked at together don't stay together", () => {
      const rng = createRng(6);
      const N = 1500;
      const homes = Array.from({ length: N }, () => ({ x: 3600 * rng() - 1800, z: 3600 * rng() - 1800, margin: 1 + 20 * rng() ** 2, wind: 0 }));
      const wait = new BuildingWait(0, true);
      wait.grow(N);
      let renewals = 0;
      let most = 0;
      let late = 0;
      const looks: number[] = [];
      for (let n = 0; n < PASS.length; n++) {
        const s = PASS[n]!;
        wait.begin(s.tornado, at(n), s.time);
        const renewed = n > 0 && (s.tornado.storm!.grid !== PASS[n - 1]!.tornado.storm!.grid || at(n) !== at(n - 1));
        let looked = 0;
        for (const [i, h] of homes.entries()) {
          const wind = windAt({ x: h.x, y: 5, z: h.z }, s.tornado, at(n));
          const speed = Math.hypot(wind.x, wind.z);
          if (wait.waiting(i)) {
            if (speed - h.wind > h.margin) late++;
            continue;
          }
          looked++;
          h.wind = speed;
          wait.missed(i);
          wait.looked(i, h.x, h.z, pressureAt(h.x, h.z, s.tornado), 0, () => h.margin, Math.hypot(h.x - s.tornado.center.x, h.z - s.tornado.center.z) > 540, 0, 7919 * i);
        }
        looks.push(looked);
        if (renewed && n > 60) {
          renewals++;
          most = Math.max(most, looked);
        }
      }
      expect(late).toBe(0);
      expect(renewals).toBeGreaterThan(8);
      // (All of them at every one before.)
      expect(most).toBeLessThan(0.5 * N);
      const mean = looks.slice(60).reduce((a, b) => a + b, 0) / (looks.length - 60);
      expect(Math.max(...looks.slice(60))).toBeLessThan(3 * mean);
    });

    test("DMG-20: ground that changed wakes the homes on it, and only them; a field that covers other ground wakes all", () => {
      const s = PASS[100]!;
      const wait = new BuildingWait(0, true);
      wait.grow(3);
      const places = [[950, 950], [-1500, 900], [900, -1500]] as const;
      const look = () => places.forEach(([x, z], i) => (wait.missed(i), wait.looked(i, x, z, 0, 0, () => 200, true, 0, 15 * i + 14 - 0)));
      const f = at(0);
      const go = (field: RoughnessField, k: number) => {
        wait.begin(s.tornado, field, s.time + k * DT);
        return places.map((_, i) => wait.waiting(i));
      };
      go(f, 0);
      go(f, 1);
      look();
      const waiting = go(f, 2);
      expect(waiting.filter(Boolean).length).toBeGreaterThan(1);
      const other = { ...ground(60), version: 9 };
      expect(isField(other)).toBe(true);
      const now = go(other, 3);
      expect(now[0]).toBe(false);
      expect(now.slice(1).some(Boolean)).toBe(true);
      expect(go({ ...other, version: 10, originX: -1950 }, 4)).toEqual([false, false, false]);
    });

    test("DMG-20: a storm over a generated town breaks the same parts at the same steps, waiting or not", () => {
      const whole = wholeTown("small:1");
      const pass = (on: boolean) => {
        WAITING.on = on;
        const w = createWorld(4, true, undefined, undefined, false, undefined, "small:1");
        for (const i of [13, 14]) for (const j of [11, 12]) w.join(whole.tile(i, j));
        const log: string[] = [];
        for (const [n, s] of PASS.entries()) {
          // (All of them at the last step, so that both end at the same moment.)
          if (n === PASS.length - 1) w.lookAgain();
          step(w, s, (id, part, index) => log.push(`${n} ${id} ${part} ${index}`));
        }
        return { w, log };
      };
      const [full, waited] = [pass(false), pass(true)];
      expect(full.w.buildings.length).toBeGreaterThan(200);
      expect(full.log.length).toBeGreaterThan(300);
      // (But for the few a step late that Spec 03 accepts: 2 of 7,561 here, as when all were looked at again with every new wind grid.)
      const when = (log: string[]) => new Map(log.map((l) => [l.slice(l.indexOf(" ") + 1), Number(l.split(" ")[0])] as const));
      const [a, b] = [when(full.log), when(waited.log)];
      expect([...b.keys()].sort()).toEqual([...a.keys()].sort());
      const late = [...a].filter(([part, n]) => b.get(part) !== n).map(([part, n]) => b.get(part)! - n);
      expect(late.length).toBeLessThanOrEqual(3);
      expect(late.every((n) => n === 1)).toBe(true);
      full.w.buildings.forEach((b, i) => {
        expect(Math.abs(waited.w.buildings[i]!.peakMph - b.peakMph), `peak wind of ${i}`).toBeLessThan(0.25);
        expect(Math.abs(waited.w.buildings[i]!.deficitIn - b.deficitIn), `pressure in ${i}`).toBeLessThan(Math.max(1, b.deficitIn / 2000));
      });
      expect(waited.w.looks).toBeLessThan(0.65 * full.w.looks);
      // DMG-21: and most of the damaged homes that the core has passed are put away by now.
      const { center, velocity } = PASS.at(-1)!.tornado;
      const behind = waited.w.buildings.filter((b) => b.breached && b.dod < 10 && (b.x - center.x) * velocity.x + (b.z - center.z) * velocity.z < -250) as TownHome[];
      expect(behind.length).toBeGreaterThan(10);
      expect(behind.filter((b) => b.open).length).toBeLessThan(behind.length / 2);
    });
  });

  test("DMG-21: a damaged home that is put away is judged as with its parts at hand, to the last bit", () => {
    const rng = createRng(21);
    const specs = [11, 12].flatMap((j) => wholeTown("small:1").tile(13, j).homes).slice(0, 200);
    const seen = { breached: 0, calm: 0, not: 0, holes: 0 };
    for (const spec of specs) {
      const [away, open] = [new TownHome(spec, 1), new TownHome(spec, 1)];
      const [gust, d0] = [30 + 35 * rng(), 7 * rng()];
      const hole = rng() < 0.4;
      for (const b of [away, open]) {
        for (let i = 0; i < 8; i++) updateBuilding(b, { x: gust * Math.cos(d0), y: 0, z: gust * Math.sin(d0) }, 0, DT, i * DT);
        // (Holes that debris makes: openings with nothing failed.)
        if (hole) for (let i = 0; i < b.sections.length; i += 2)
          b.impacts.push({ surface: "roof", index: i, face: 4, perforated: true, coverTorn: false, sidingTorn: false, broke: false, force: 0, measure: 0, threshold: 1, missile: { label: "board", mass: 5, speed: 30 } } as never);
        updateBuilding(b, { x: 1, y: 0, z: 0 }, 0, DT, 1);
      }
      if (away.dod >= 10) continue;
      if (away.breached) seen.breached++;
      if (away.holes[4]! > 0) seen.holes++;
      for (let i = 0; i < 25; i++) {
        const [u, a] = [45 * rng(), 7 * rng()];
        const w = { x: u * Math.cos(a), y: 2 * rng(), z: u * Math.sin(a) };
        const out = 500 * rng();
        quietRise(away, w, 0);
        away.close();
        expect(quietRise(away, w, out)).toBe(quietRise(open, w, out));
        const calm = calmFromCaps(away, w, out, DT);
        expect(away.open).toBe(false);
        if (!calm) {
          // (Its parts have to be asked: nothing has changed.)
          seen.not++;
          expect([away.deficitIn, away.peakMph]).toEqual([open.deficitIn, open.peakMph]);
          continue;
        }
        seen.calm++;
        const was = open.rev;
        expect(updateBuilding(open, w, out, DT, 2)).toBe(false);
        expect([away.deficitIn, away.peakMph, was]).toEqual([open.deficitIn, open.peakMph, open.rev]);
      }
    }
    expect(Math.min(seen.breached, seen.holes), JSON.stringify(seen)).toBeGreaterThan(20);
    expect(Math.min(seen.calm, seen.not), JSON.stringify(seen)).toBeGreaterThan(300);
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
