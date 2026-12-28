/**
 * Spec 22's two-story homes (BLDG-21) and their place in the mixed town (Spec 05, CITY-10).
 * The DOD medians against DI 2's speeds are in tests/validation/two-story.test.ts.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { TWO_STORY } from "../../src/config/buildings";
import { DEBRIS_KINDS, sheet } from "../../src/config/debris";
import type { DebrisKind } from "../../src/config/debris";
import { IMPACT } from "../../src/config/impacts";
import { MS_PER_MPH } from "../../src/config/units";
import { anchoredWall, bayUnsupported, buildingReport, CALM_SCREEN, calmByClass, createHouse, degreeOfDamage, updateBuilding } from "../../src/core/damage/building";
import { lowerFrom, panelBase, panelHeight, upperPanels } from "../../src/core/damage/layout";
import { computeHouseLoads } from "../../src/core/damage/loads";
import type { Building } from "../../src/core/damage/types";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import { failedHouseKeys, housePartsTouched, insideLocal, toLocal } from "../../src/core/impact/envelope";
import type { TornadoState } from "../../src/core/wind/types";
import { houseInstances } from "../../src/render/houses";
import { CITY, generateNeighborhood, randomHouseSpec, twoStorySpec } from "../../src/sim/city";
import { ZoneSelector } from "../../src/sim/detailZone";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { mixedTownPlan, townHouses } from "../../src/sim/mixedTown";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { createSim } from "../../src/sim/loop";
import { createRng } from "../../src/sim/rng";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import { initRapier } from "../../src/sim/structureWorld";
import { townCopy, townState } from "../../src/sim/townColliders";
import { baseState } from "../helpers";

const S = IMPACT.slabTop;
const FLOOR = S + TWO_STORY.storyHeight;

/** A two-story home at the origin, 12 × 10 m, front to +Z. */
function twoStory(seed = 1, over: Partial<ReturnType<typeof twoStorySpec>> = {}): Building {
  const rng = createRng(seed);
  const spec = twoStorySpec({ ...randomHouseSpec(0, rng, 0, 0, 0, "standard"), yaw: 0, hasGarage: true }, rng);
  return createHouse({ ...spec, width: 12, depth: 10, roofRise: 2.2, ...over }, rng);
}
const wind = (mph: number, deg = 90) => {
  const v = mph * MS_PER_MPH;
  return { x: v * Math.cos((deg * Math.PI) / 180), y: 0, z: v * Math.sin((deg * Math.PI) / 180) };
};
const down = (b: Building, from: number, to: number) => b.panels.slice(from, to).filter((p) => p.failed).length;

/** Every state a two-story home may never be in. */
function broken(b: Building): string[] {
  const out: string[] = [];
  const n = upperPanels(b);
  for (let i = 0; i < n; i++) if (b.panels[i + n]!.failed && !b.panels[i]!.failed) out.push(`upper panel ${i} stands on nothing`);
  if (b.floor!.failed && b.panels.slice(0, n).some((p) => !p.failed)) out.push("upper walls stand on no floor");
  if (b.floor!.failed && b.bays.some((x) => !x.failed)) out.push("roof stands on no floor");
  if (!b.floor!.failed && down(b, n, 2 * n) > n / 2) out.push("floor stands on fewer than half its walls");
  b.bays.forEach((x, i) => {
    if (!x.failed && bayUnsupported(b, i)) out.push(`bay ${i} stands on no wall`);
  });
  return out;
}

const still = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 0, z: 0 } });
let nextId = 1;
function piece(kind: DebrisKind, pos: { x: number; y: number; z: number }, vel: { x: number; y: number; z: number }, o: Partial<Piece> = {}): Piece {
  return {
    id: nextId++, kind, def: DEBRIS_KINDS[kind], pos: { ...pos }, vel: { ...vel }, q: [0, 0, 0, 1], spin: 1,
    resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: 99,
    maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, ...o,
  };
}
const targets = (b: Building) => ({ near: () => [b] });

describe("Spec 22 — two-story homes", () => {
  beforeAll(initRapier);

  test("BLDG-21: two stories of walls, the garage below, wind at its own mean roof height", () => {
    const b = twoStory();
    const n = upperPanels(b);
    expect(b.panels.length).toBe(2 * n);
    expect(lowerFrom(b)).toBe(n);
    expect(b.roofHeight).toBeGreaterThan(6.3);
    expect(b.roofHeight).toBeLessThan(7.5);
    for (let i = 0; i < n; i++) {
      const up = b.panels[i]!;
      const low = b.panels[i + n]!;
      expect([up.face, up.u, up.len, up.col]).toEqual([low.face, low.u, low.len, low.col]);
      expect(panelBase(b, up)).toBe(TWO_STORY.storyHeight);
      expect(panelBase(b, low)).toBe(0);
      expect(panelBase(b, up) + panelHeight(b, up)).toBeCloseTo(b.wallHeight, 9);
      expect(up.isGarage).toBe(false);
    }
    expect(b.panels.filter((p) => p.isGarage).length).toBe(1);
    // Windows on both stories.
    expect(b.panes.some((p) => b.panels[p.panel]!.ground)).toBe(true);
    expect(b.panes.some((p) => !b.panels[p.panel]!.ground)).toBe(true);
  });

  test("BLDG-21: rated on DI 2 as a two-story home, its walls counted over both stories", () => {
    const b = twoStory();
    const n = upperPanels(b);
    expect(buildingReport(b).type).toBe("Two-story home");
    const r = { part: "wallPanel" as const, index: 0, time: 1, load: 1, capacity: 1, mph: 100, sign: 1 as const, wind: wind(100) };
    for (let i = 0; i < n; i++) b.panels[i]!.failed = r;
    b.bays.forEach((x) => (x.failed = r));
    // The whole upper story gone, the ground story standing: half the walls (DOD 7, not 8).
    expect(degreeOfDamage(b)).toBe(7);
    for (let i = n; i < 2 * n; i++) b.panels[i]!.failed = r;
    b.floor!.failed = r;
    b.partitions.forEach((x) => (x.failed = r));
    expect(degreeOfDamage(b)).toBe(8);
    b.coreRoom.failed = r;
    expect(degreeOfDamage(b)).toBe(9);
  });

  test("BLDG-21: the foundation carries the wind on both stories' walls", () => {
    const b = twoStory();
    const n = upperPanels(b);
    expect(anchoredWall(b)).toBeCloseTo(b.wallHeight / TWO_STORY.storyHeight, 9);
    const w = wind(120);
    const L = computeHouseLoads(b, w);
    b.panels.forEach((p) => (p.cap = 1e9));
    b.bays.forEach((p) => (p.cap = 1e9));
    b.anchorage.cap = L.lateral * 1.5; // more than one story's load, less than both
    b.minCap = 0;
    updateBuilding(b, w, 0, 1 / 60, 1);
    expect(b.anchorage.failed?.load).toBeGreaterThan(L.lateral * 1.7);
    expect(b.slide).toBeDefined();
    // Its upper walls gone, only the ground story's load is left.
    for (let i = 0; i < n; i++) b.panels[i]!.failed = b.anchorage.failed;
    expect(anchoredWall(b)).toBeCloseTo(1, 9);
  });

  test("BLDG-21: a lost ground panel takes the wall above it and its roof bay; the floor comes down past half", () => {
    const b = twoStory();
    const n = upperPanels(b);
    b.panels.forEach((p) => (p.cap = 1e9));
    b.bays.forEach((p) => (p.cap = 1e9));
    b.anchorage.cap = 1e9;
    b.minCap = 0;
    // One panel in the middle of the back wall is weak.
    const i = b.panels.findIndex((p, k) => k >= n && p.face === 1 && p.col === 1);
    b.panels[i]!.cap = 1;
    b.minCap = 0;
    updateBuilding(b, wind(90), 0, 1 / 60, 1);
    expect(b.panels[i]!.failed).toBeTruthy();
    expect(b.panels[i - n]!.failed).toMatchObject({ load: 1, capacity: 0 });
    expect(b.floor!.failed).toBeNull();
    expect(broken(b)).toEqual([]);
    // More than half: the floor and everything on it.
    for (let k = n; k < 2 * n; k++) if (k % 5 !== 0) b.panels[k]!.cap = 1;
    b.minCap = 0;
    updateBuilding(b, wind(90), 0, 1 / 60, 2);
    updateBuilding(b, wind(90), 0, 1 / 60, 3);
    expect(b.floor!.failed).toBeTruthy();
    expect(down(b, 0, n)).toBe(n);
    expect(b.bays.every((x) => x.failed)).toBe(true);
    expect(broken(b)).toEqual([]);
  });

  test("BLDG-21: no upper wall stands on a fallen one and no roof on nothing, whatever the wind does", () => {
    for (let k = 0; k < 40; k++) {
      const b = twoStory(k + 1);
      let floorDown = false;
      for (let mph = 60; mph <= 260 && b.dod < 10; mph += 2) {
        updateBuilding(b, wind(mph, 37 * k + mph / 4), 0, 1, mph);
        expect(broken(b), `house ${k} at ${mph} mph`).toEqual([]);
        // The interior goes after the walls round it.
        if (b.partitions.some((p) => p.failed)) expect(down(b, lowerFrom(b), b.panels.length)).toBeGreaterThanOrEqual(upperPanels(b) / 2);
        floorDown ||= !!b.floor!.failed;
      }
      expect(floorDown, `house ${k}`).toBe(true);
      expect(b.dod, `house ${k}`).toBeGreaterThanOrEqual(9);
    }
  });

  test("BLDG-21: the pieces it breaks into weigh what its parts do", () => {
    const b = twoStory(3);
    const field = new DebrisField(5, 5000);
    let floors: Piece[] = [];
    for (let mph = 60; mph <= 280 && b.dod < 10; mph += 2)
      updateBuilding(b, wind(mph), 0, 1, mph, (r) => {
        field.spawnFrom(b, r);
        if (r.part === "floor") floors = [...field.pieces, ...field.settled].filter((p) => p.def.label === "Upper floor section");
      });
    expect(b.floor!.failed).toBeTruthy();
    const mass = floors.reduce((m, p) => m + p.def.mass * p.represents, 0);
    expect(floors.length).toBe(b.nx);
    expect(mass).toBeCloseTo(TWO_STORY.floorAreal * b.width * b.depth, 3);
    for (const p of floors) expect(p.pos.y).toBeLessThanOrEqual(FLOOR);
    // Its walls' pieces start at their own story's height.
    const walls = [...field.pieces, ...field.settled].filter((p) => p.kind === "wallPanel");
    expect(walls.length).toBeGreaterThan(0);
  });

  test("BLDG-21: its walls, windows and floor stop light debris at both stories", () => {
    for (const y of [1, 2, 3.15, 4, 5]) {
      const b = twoStory();
      const f = new DebrisField(3, 100);
      // At the back wall: fast at the panels without a window, too slow to break the glass at the others.
      const glazed = new Set(b.panes.map((p) => p.panel));
      const ps = b.panels.flatMap((w, i) => {
        if (w.face !== 3 || w.isGarage || !!w.ground !== y < FLOOR) return [];
        const fast = !glazed.has(i);
        return [piece("shingle", { x: w.u, y: fast ? y : y + 0.4, z: fast ? -9 : -5.4 }, { x: 0, y: 0.8, z: fast ? 14 : 2.5 })];
      });
      expect(ps.length).toBeGreaterThan(1);
      f.pieces.push(...ps);
      const m = new PassThroughMonitor([b]);
      for (let i = 0; i < 120; i++) {
        f.step(1 / 60, still, "open", false, i / 60, Infinity, targets(b));
        m.observe(i / 60, ps.map((p) => ({ key: `${p.id}`, source: "debris" as const, label: "shingle", from: 99, pos: p.pos })));
        for (const p of ps) expect(insideLocal(b, toLocal(b, p.pos)), `at height ${y}: ${JSON.stringify(p.pos)}`).toBe(false);
      }
      expect(b.impacts.length).toBeGreaterThan(0);
      expect(b.impacts.every((q) => (q.surface === "pane" ? !q.broke : !q.perforated))).toBe(true);
      expect(m.violations).toEqual([]);
    }
    // Its floor from above and below, the upper story open to the sky: the checker sees a crossing.
    const b = twoStory();
    const m = new PassThroughMonitor([b]);
    const at = (y: number) => [{ key: "x", source: "debris" as const, label: "x", from: 99, pos: { x: 0, y, z: 0 } }];
    m.observe(0, at(FLOOR + 1));
    m.observe(0.1, at(FLOOR - 1));
    expect(m.violations.map((v) => v.kind)).toEqual(["through floor"]);
  });

  test("BLDG-21: with its upper story gone, the floor is a lid: debris lands on it and falls with it", () => {
    const b = twoStory();
    const n = upperPanels(b);
    const r = { part: "wallPanel" as const, index: 0, time: 0, load: 1, capacity: 1, mph: 100, sign: 1 as const, wind: wind(100) };
    for (let i = 0; i < n; i++) b.panels[i]!.failed = r;
    b.bays.forEach((x) => (x.failed = r));
    b.sections.forEach((x) => (x.cover = x.deck = r));
    const f = new DebrisField(3, 100);
    const ps = [-3, 0, 3].map((x) => piece("shingle", { x, y: 8, z: 1 }, { x: 0, y: -5, z: 0 }));
    f.pieces.push(...ps);
    for (let i = 0; i < 240; i++) f.step(1 / 60, still, "open", false, i / 60, Infinity, targets(b));
    for (const p of ps) expect(p.pos.y).toBeCloseTo(FLOOR, 0);
    b.floor!.failed = { ...r, part: "floor" };
    f.spawnFrom(b, b.floor!.failed);
    for (let i = 240; i < 600; i++) f.step(1 / 60, still, "open", false, i / 60, Infinity, targets(b));
    // (Pieces already at rest for good fall as new ones.)
    const left = [...f.pieces, ...f.settled].filter((p) => !p.hidden && p.kind === "shingle");
    expect(left.length).toBeGreaterThanOrEqual(ps.length);
    for (const p of left) expect(p.pos.y).toBeLessThan(S + 1);
  });

  test("BLDG-21: heavy pieces stop at both stories' walls and at the floor", () => {
    const air: TornadoState = {
      ...still, center: { x: 0, z: 0 }, vMax: 1, rMax: 1e6, inflowRatio: 0, updraftMax: 0, overshoot: 1,
      tunnel: { u10: 0, dirDeg: 0, w: 0, deficit: 0 },
    };
    const b = twoStory();
    const n = upperPanels(b);
    const heavy = (pos: { x: number; y: number; z: number }, vel: { x: number; y: number; z: number }) =>
      piece("wallPanel", pos, vel, { def: sheet("Wall panel", 2.4, 1.2, 0.15, 90), rigid: true });
    const h = new HeavyDebris([b], () => [b], 1 / 60);
    const ps = [heavy({ x: 0, y: 1.5, z: -9 }, { x: 0, y: 2, z: 15 }), heavy({ x: 3, y: 4.5, z: -9 }, { x: 0, y: 2, z: 15 })];
    ps.forEach((p) => h.take(p, { id: -1, x: 0, z: 0 } as Building, 0));
    for (let i = 1; i <= 180; i++) {
      h.step(air, "open", i / 60);
      for (const p of ps) expect(p.pos.z).toBeLessThan(-b.depth / 2 + 0.1);
    }
    h.dispose();
    // The upper story gone: a panel dropped over the house stays on the floor, then falls with it.
    const r = { part: "wallPanel" as const, index: 0, time: 0, load: 1, capacity: 1, mph: 100, sign: 1 as const, wind: wind(100) };
    for (let i = 0; i < n; i++) b.panels[i]!.failed = r;
    b.bays.forEach((x) => (x.failed = r));
    b.rev++;
    const h2 = new HeavyDebris([b], () => [b], 1 / 60);
    const drop = heavy({ x: 0, y: 7, z: 0 }, { x: 0, y: 0, z: 0 });
    h2.take(drop, { id: -1, x: 0, z: 0 } as Building, 0);
    for (let i = 1; i <= 240; i++) h2.step(air, "open", i / 60);
    expect(drop.pos.y).toBeGreaterThan(FLOOR);
    expect(drop.pos.y).toBeLessThan(FLOOR + 0.3);
    b.floor!.failed = { ...r, part: "floor" };
    b.rev++;
    for (let i = 241; i <= 480; i++) h2.step(air, "open", i / 60);
    expect(drop.pos.y).toBeLessThan(S + 1);
    h2.dispose();
  });

  test("BLDG-21, DEB-55: a panel lying on the upper floor isn't driven into it by a roof section that comes down on it", () => {
    const b = twoStory();
    const r = { part: "wallPanel" as const, index: 0, time: 0, load: 1, capacity: 1, mph: 100, sign: 1 as const, wind: wind(100) };
    for (let i = 0; i < upperPanels(b); i++) b.panels[i]!.failed = r;
    b.bays.forEach((x) => (x.failed = r));
    const air: TornadoState = { ...still, center: { x: 0, z: 0 }, vMax: 1, rMax: 1e6, inflowRatio: 0, updraftMax: 0, overshoot: 1, tunnel: { u10: 0, dirDeg: 0, w: 0, deficit: 0 } };
    const sunk: string[] = [];
    for (const speed of [4, 8, 12, 16])
      for (const [dx, tilt] of [[0, 0.1], [0.9, 0.4], [-1.1, 0.8]] as const) {
        const h = new HeavyDebris([b], () => [b], 1 / 60);
        const lies = piece("wallPanel", { x: 0, y: FLOOR + 0.08, z: 0 }, { x: 0, y: 0, z: 0 }, { def: sheet("Wall panel", 2.4, 1.2, 0.15, 90), rigid: true });
        const falls = piece("roofPanel", { x: dx, y: FLOOR + 1.6, z: 0.2 }, { x: 0, y: -speed, z: 0 }, { def: sheet("Roof section", 3.6, 2.4, 0.3, 330), rigid: true, q: [0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2)] });
        for (const p of [lies, falls]) h.take(p, { id: -1, x: 0, z: 0 } as Building, 0);
        let low = Infinity;
        for (let i = 1; i <= 60; i++) {
          h.step(air, "open", i / 60);
          low = Math.min(low, lies.pos.y);
        }
        if (low < FLOOR) sunk.push(`${speed} m/s, ${dx} m, ${tilt}: its middle ${((FLOOR - low) * 100).toFixed(1)} cm in`);
        h.dispose();
      }
    expect(sunk).toEqual([]);
  });

  test("BLDG-21, DEB-49: a heavy piece laid to rest on the upper floor's edge, its middle outside, falls with the floor", () => {
    const b = twoStory();
    const r = { part: "wallPanel" as const, index: 0, time: 0, load: 1, capacity: 1, mph: 100, sign: 1 as const, wind: wind(100) };
    for (let i = 0; i < upperPanels(b); i++) b.panels[i]!.failed = r;
    b.bays.forEach((x) => (x.failed = r));
    const f = new DebrisField(3);
    const taken: Piece[] = [];
    f.heavy = { take: (p) => void taken.push(p) };
    const lay = (y: number, z: number) => piece("wallPanel", { x: 0, y, z }, { x: 0, y: 0, z: 0 }, { def: sheet("Wall panel", 2.4, 1.2, 0.15, 90), resting: true, settleNow: true });
    const [edge, under, lawn] = [lay(FLOOR + 0.075, b.depth / 2 + 0.1), lay(S + 0.075, 0), lay(0.075, b.depth / 2 + 3)];
    f.pieces.push(edge, under, lawn);
    f.step(1 / 60, still, "open", false, 0, Infinity, targets(b));
    b.floor!.failed = { ...r, part: "floor" };
    f.spawnFrom(b, b.floor!.failed);
    expect(taken.filter((p) => p.def.label === "Wall panel").map((p) => p.pos)).toEqual([edge.pos]);
    // And if it was being handed back as the floor went (`LagBlocks`).
    expect(housePartsTouched(b, edge.pos, { x: 1.2, y: 0.075, z: 0.6 })).toContain("floor");
    expect(failedHouseKeys(b, "floor", 0)).toEqual(["floor"]);
  });

  test("BLDG-21: the worker's copy follows the upper floor", () => {
    const b = twoStory();
    const c = townCopy(b, townState(0, b));
    b.floor!.failed = { part: "floor", index: 0, time: 1, load: 1, capacity: 0, mph: 1, sign: -1, wind: wind(1) };
    expect(c.floor!.failed).toBeNull();
    expect(townState(0, b).floor).toBe(true);
    expect(townCopy(b, townState(0, b), c).floor!.failed).toBeTruthy();
    expect(townState(0, exactOneStory()).floor).toBeUndefined();
  });

  test("BLDG-21: drawn as it stands: nothing of the upper story without its floor", () => {
    const b = twoStory();
    const top = (d: ReturnType<typeof houseInstances>) => Math.max(...[...d.panels, ...d.panes].map((p) => p.p[1]));
    expect(top(houseInstances(b, false))).toBeGreaterThan(FLOOR);
    const r = { part: "floor" as const, index: 0, time: 0, load: 1, capacity: 0, mph: 100, sign: -1 as const, wind: wind(100) };
    for (let i = 0; i < upperPanels(b); i++) b.panels[i]!.failed = r;
    b.bays.forEach((x) => (x.failed = r));
    b.floor!.failed = r;
    const d = houseInstances(b, false);
    expect(top(d)).toBeLessThan(FLOOR);
    expect(Math.max(...d.sills.map((p) => p.p[1]))).toBeLessThan(FLOOR - 0.5);
  });

  test("BLDG-21: a violent tornado over a street of them: no debris through what stands, light or rigid", () => {
    const rng = createRng(2);
    const houses = townHouses(2).buildings.filter((b) => Math.hypot(b.x, b.z) < 130).map((b, id) => twoStorySpec({ ...b, id }, rng));
    expect(houses.length).toBeGreaterThan(20);
    const sim = createSim({ houses }, 2, { vPeak: 85, tUp: 5, tMature: 40, tRope: 5, translationSpeed: 20 });
    const m = new PassThroughMonitor(sim.world.buildings);
    const checkRest = () =>
      m.observe(sim.time, sim.debris.settled.filter((p) => !p.hidden && !p.tree).map((p) => ({ key: `s${p.id}`, source: "rubble" as const, label: p.def.label, pos: p.pos })), { moveChecks: false });
    let rigid = 0;
    for (let i = 0; i < 14 * 60; i++) {
      sim.advance(1 / 60);
      const moving = sim.debris.pieces.filter((p) => !p.hidden && !p.tree);
      rigid = Math.max(rigid, moving.filter((p) => p.rigid).length);
      m.observe(sim.time, moving.map((p) => ({ key: `${p.id}`, source: "debris" as const, label: p.def.label, from: p.sourceId, pos: p.pos })));
      if (i % 30 === 0) {
        checkRest();
        for (const b of sim.world.buildings) expect(broken(b)).toEqual([]);
      }
    }
    expect(m.violations).toEqual([]);
    expect(rigid).toBeGreaterThan(50);
    expect(sim.world.buildings.filter((b) => b.floor!.failed).length).toBeGreaterThan(5);
  });

  test("BLDG-21: the app's mirror shows the same homes and follows their damage", () => {
    const sim = createSim({ town: "mixed", trees: false }, 1);
    const host = new SimHost(sim);
    const mirror = new SimMirror(() => {});
    mirror.receive(structuredClone(host.frame()));
    const k = sim.world.buildings.findIndex((b) => b.stories === 2);
    const b = sim.world.buildings[k]!;
    expect(mirror.world.buildings[k]).toEqual(b);
    for (let i = 0; i < 40 && !b.floor!.failed; i++) updateBuilding(b, wind(100 + 5 * i), 0, 1, i);
    expect(b.floor!.failed).toBeTruthy();
    sim.world.touch(b); // (as the sim's own damage step does)
    mirror.receive(structuredClone(host.frame()));
    expect(mirror.world.buildings[k]!.floor!.failed).toBeTruthy();
    expect(mirror.world.buildings[k]!.dod).toBe(b.dod);
  });

  test("BLDG-21: the calm screen by part class changes nothing (DMG-17's check, on two stories)", () => {
    const strip = (b: Building) => JSON.stringify(b, (k, v) => (k === "minCap" ? undefined : v));
    let passed = 0;
    let calls = 0;
    const rng = createRng(17);
    for (let h = 0; h < 60; h++) {
      const [a, b] = [twoStory(500 + h), twoStory(500 + h)];
      // Each part class stronger or weaker by its own factor, the same in both copies.
      const f = Array.from({ length: 12 }, () => (rng() < 0.4 ? 1000 : Math.pow(10, 2 * rng() - 1)));
      for (const x of [a, b]) {
        x.siding.forEach((o) => (o.cap *= f[0]!));
        x.panes.forEach((o) => (o.cap *= f[1]!));
        x.panels.forEach((o) => (o.cap *= f[o.ground ? 2 : 3]!));
        x.sections.forEach((o) => ((o.coverCap *= f[4]!), (o.deckCap *= f[5]!)));
        x.bays.forEach((o) => (o.cap *= f[6]!));
        x.partitions.forEach((o) => (o.cap *= f[7]!));
        x.coreRoom.cap *= f[8]!;
        x.anchorage.cap *= f[9]!;
        x.sweep.cap *= f[10]!;
        x.extras!.contents.forEach((o) => (o.cap *= f[11]!));
      }
      const dir = rng() * Math.PI * 2;
      for (let k = 0; k < 1200 && !a.sweep.failed; k++) {
        const u = 3 + 0.08 * k * (0.75 + 0.5 * rng());
        const d = dir + 0.6 * (rng() - 0.5);
        const w = { x: u * Math.cos(d), y: 2 * (rng() - 0.5), z: u * Math.sin(d) };
        const deficit = rng() < 0.2 ? 3000 * rng() : 0;
        if (calmByClass(a, w, deficit - a.deficitIn)) passed++;
        const ra = updateBuilding(a, w, deficit, 1 / 30, k / 30);
        CALM_SCREEN.classes = false;
        const rb = updateBuilding(b, w, deficit, 1 / 30, k / 30);
        CALM_SCREEN.classes = true;
        calls++;
        expect(ra).toBe(rb);
      }
      expect(strip(a)).toBe(strip(b));
    }
    expect(passed).toBeGreaterThan(calls / 20);
  });

  test("BLDG-21: two-story homes stay out of the detail zone", () => {
    const town = townHouses(1, "mixed").buildings;
    const at = town.find((b) => b.stories === 2)!;
    const spot = { x: at.x, z: at.z };
    const zone = new ZoneSelector(12);
    // A tornado standing over the spot.
    const ops = zone.update({ ...baseState(), center: spot }, town, spot);
    expect(ops.enter.length).toBeGreaterThan(0);
    expect(ops.enter.every((i) => town[i]!.stories !== 2)).toBe(true);
    const i = town.indexOf(at);
    expect(new ZoneSelector(12, [i], true).update(baseState(), town, spot).enter).toEqual([]);
  });
});

function exactOneStory(): Building {
  const rng = createRng(1);
  return createHouse(randomHouseSpec(0, rng, 0, 0, 0, "standard"), rng);
}

describe("Spec 05 — two-story homes in the mixed town", () => {
  test("CITY-10: a sourced share of the mixed town's house lots, inside the lot; none in the houses-only town", () => {
    let two = 0;
    let all = 0;
    for (const seed of [1, 2, 3, 4]) {
      expect(generateNeighborhood(seed).buildings.some((b) => b.stories)).toBe(false);
      expect(townHouses(seed).buildings.some((b) => b.stories)).toBe(false);
      const plan = mixedTownPlan(seed);
      const before = new Map(generateNeighborhood(seed).buildings.map((b) => [b.id, b]));
      const town = townHouses(seed, "mixed").buildings;
      all += town.length;
      for (const b of town) {
        const was = before.get(b.id)!;
        expect(plan.houseAt(b.x, b.z)).toBe(true);
        if (b.stories !== 2) {
          if (JSON.stringify(b) !== JSON.stringify(was)) expect(b).toEqual(was); // CITY-07
          continue;
        }
        two++;
        expect([b.x, b.z, b.yaw, b.lot, b.cls, b.frontFace, b.hasGarage]).toEqual([was.x, was.z, was.yaw, was.lot, was.cls, was.frontFace, was.hasGarage]);
        expect(b.width).toBeGreaterThanOrEqual(10);
        expect(b.width).toBeLessThanOrEqual(14);
        expect(b.depth).toBeGreaterThanOrEqual(8);
        expect(b.depth).toBeLessThanOrEqual(11);
        const lot = b.lot ?? { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity };
        expect(-b.width / 2).toBeGreaterThan(lot.x0);
        expect(b.width / 2).toBeLessThan(lot.x1);
        expect(-b.depth / 2).toBeGreaterThan(lot.z0);
        expect(b.depth / 2).toBeLessThan(lot.z1);
      }
      if (seed === 1) expect(JSON.stringify(townHouses(seed, "mixed").buildings) === JSON.stringify(town)).toBe(true);
    }
    expect(Math.abs(two / all - CITY.twoStoryShare)).toBeLessThan(0.03);
  });
});
