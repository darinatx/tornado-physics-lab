import { beforeAll, describe, expect, test } from "vitest";
import { BLOCK_BARE_FRAME, BLOCK_TYPE_IDS, BUILDING_KINDS } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockToWorld, footprint, isLead } from "../../src/core/blocks/layout";
import { uniformWind } from "../../src/core/blocks/passes";
import { BAY_GONE, CELL_GONE } from "../../src/core/blocks/types";
import type { BlockBuilding } from "../../src/core/blocks/types";
import { coverAt, z0At } from "../../src/core/terrain/roughness";
import { CITY, generateNeighborhood } from "../../src/sim/city";
import { createSim, type Sim } from "../../src/sim/loop";
import { watchHandover } from "../harness/handover";
import { APP_TOWN, blockRect, coverOf, mixedTownPlan, townHouses } from "../../src/sim/mixedTown";
import type { Rect } from "../../src/sim/mixedTown";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import type { FrameMsg, ToHost } from "../../src/sim/simMirror";
import { initRapier } from "../../src/sim/structureWorld";
import { blockObstacle, blockObstacles, TownRoughness, townCover } from "../../src/sim/terrain";
import { createWorld } from "../../src/sim/world";
import { sharedTown } from "../towns";

const mixed = (seed: number) => sharedTown("mixed", seed);
/** One of its own, for a test that changes it. */
const freshMixed = (seed: number) => createWorld(seed, true, undefined, undefined, undefined, undefined, "mixed");
/** A footprint's corners in the world, grown by `pad` m. */
const corners = (b: { x: number; z: number; yaw: number; width: number; depth: number }, pad = 0) =>
  ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, k]) => blockToWorld(b, i * (b.width / 2 + pad), 0, k * (b.depth / 2 + pad)));

describe("Spec 05 — the mixed town", () => {
  beforeAll(() => initRapier());

  test("CITY-05: the same seed gives the same town, with every built type in its planned number", () => {
    // (A park leaves a tenth of its 104 spaces empty, and about a tenth of its homes are double-wide.)
    const want: Partial<Record<BlockTypeId, number>> = { stripMall: 4, bigBox: 2, warehouse: 6, metalBuilding: 6, apartments: 40, schoolWing: 2, schoolGym: 1, churchNave: 3, churchSteeple: 3, midRise: 9, highRise: 2, penthouse: 12, hospitalMain: 1, hospitalWing: 2, highWing: 2, highGym: 1, auditorium: 1, mallHall: 3, mallAnchor: 4 };
    for (const seed of [1, 2, 7]) {
      const p = mixedTownPlan(seed);
      expect(mixedTownPlan(seed).blocks).toEqual(p.blocks);
      const n = (t: BlockTypeId) => p.blocks.filter((b) => b.type === t).length;
      for (const t of BLOCK_TYPE_IDS) if (want[t]) expect(n(t), t).toBe(want[t]);
      // (Main-street buildings fill their rows, so how many there are follows from their widths.)
      expect(n("lowRise")).toBeGreaterThan(70);
      expect(n("lowRise")).toBeLessThan(110);
      // (Old brick stands on generated towns' main streets only: Spec 22 v1.26.)
      expect(BLOCK_TYPE_IDS.filter((t) => !n(t))).toEqual(["oldBrick", "barn", "machineShed", "farmBin", "commercialBin", "towerSilo"]);
      expect(n("singleWide") + n("doubleWide")).toBeGreaterThan(80);
      expect(n("singleWide") + n("doubleWide")).toBeLessThanOrEqual(104);
      expect(n("doubleWide")).toBeGreaterThan(2);
      expect(n("doubleWide")).toBeLessThan(0.3 * n("singleWide"));
      // Ids run without a gap; a building of several blocks has them in a row, its first leading.
      p.blocks.forEach((b, i) => expect(b.id).toBe(p.blocks[0]!.id + i));
      for (const kind of ["school", "church", "midRise", "highRise", "hospital", "highSchool", "mall"] as const) {
        const lead = p.blocks.find((b) => b.type === BUILDING_KINDS[kind][0])!;
        expect(isLead(lead)).toBe(true);
        expect(p.blocks.filter((b) => b.group === lead.id).map((b) => b.type)).toEqual([...BUILDING_KINDS[kind]]);
      }
    }
    expect(mixedTownPlan(2).blocks).not.toEqual(mixedTownPlan(1).blocks);
    const a = mixed(2).blocks;
    const b = freshMixed(2).blocks;
    expect(a.map((x) => [...x.capRoof])).toEqual(b.map((x) => [...x.capRoof]));
  });

  test("CITY-06: no footprints overlap; every building stands in its zone, off the open streets", () => {
    for (const seed of [1, 2, 7]) {
      const w = mixed(seed);
      const plan = mixedTownPlan(seed);
      const apart = (a: Rect, b: Rect) => a.x1 <= b.x0 + 1e-6 || a.x0 >= b.x1 - 1e-6 || a.z1 <= b.z0 + 1e-6 || a.z0 >= b.z1 - 1e-6;
      // Every building is square to the streets, so its corners' rectangle is its footprint. (Blocks of one
      // building may touch.)
      const feet = plan.blocks.map((b) => footprint([b]));
      feet.forEach((f, i) => {
        expect(plan.zones.some((z) => Math.min(f.x0 - z.x0, z.x1 - f.x1, f.z0 - z.z0, z.z1 - f.z1) > -1e-6)).toBe(true);
        const b = plan.blocks[i]!;
        for (let k = 0; k < i; k++) {
          const on = feet[k]!;
          if (apart(f, on)) continue;
          const under = plan.blocks[k]!;
          if (b.type === "penthouse" && under.id === b.group) expect(Math.min(f.x0 - on.x0, on.x1 - f.x1, f.z0 - on.z0, on.z1 - f.z1)).toBeGreaterThan(-1e-6);
          else expect([b, under]).toBeNull();
        }
      });
      plan.zones.forEach((z, i) => plan.zones.slice(0, i).forEach((o) => expect(apart(z, o)).toBe(true)));
      plan.pavement.forEach((p, i) => {
        plan.pavement.slice(0, i).forEach((o) => expect(apart(p, o)).toBe(true));
        // A store or yard stands on its paved plot; courts, lots and lanes have nothing on them.
        feet.forEach((f, k) => {
          if (k === p.block) expect(f.x0 > p.x0 && f.x1 < p.x1 && f.z0 > p.z0 && f.z1 < p.z1).toBe(true);
          else if (!apart(f, p)) expect([plan.blocks[k], p]).toBeNull();
        });
      });
      for (const h of w.buildings) {
        expect(plan.houseAt(h.x, h.z)).toBe(true);
        for (const c of corners(h)) expect(w.blockAt(c.x, c.z)).toBeNull();
      }
      const b = w.blocks[0]!;
      expect(w.blockAt(b.x, b.z)).toBe(b);
    }
    expect(blockRect(6, 11).x0).toBeCloseTo(-CITY.extent / 2 + 1200 + CITY.street / 2, 9);
  });

  test("CITY-07: its houses are the houses-only town's, one for one", () => {
    const all = new Map(sharedTown("houses", 2).buildings.map((b) => [b.id, b]));
    const kept = mixed(2).buildings;
    expect(kept.length).toBeGreaterThan(0.75 * all.size);
    expect(kept.length).toBeLessThan(all.size);
    // (But for the two-story homes, a stream of their own: CITY-10.)
    for (const b of kept) if (!b.stories) expect(b).toEqual(all.get(b.id));
    expect(townHouses(2, "mixed").buildings.map((b) => b.id)).toEqual(kept.map((b) => b.id));
  });

  test("CITY-09: downtown reads urban, house blocks as in the houses-only town, open parking smoother than either", () => {
    for (const seed of [1, 2]) {
      const w = mixed(seed);
      const h = sharedTown("houses", seed);
      const plan = mixedTownPlan(seed);
      const town = new TownRoughness(coverOf("mixed", seed, w.paving), w.buildings, w.trees!.specs, w.blocks).field;
      const houses = new TownRoughness(coverOf("houses", seed), h.buildings, h.trees!.specs).field;
      const over = (f: typeof town, r: Rect) => {
        const v: number[] = [];
        for (let x = r.x0 + 10; x < r.x1; x += 20) for (let z = r.z0 + 10; z < r.z1; z += 20) v.push(Math.log(z0At(f, x, z)));
        return Math.exp(v.reduce((a, b) => a + b, 0) / v.length);
      };
      const downtown = over(town, plan.zones.find((z) => z.id === "downtown")!);
      expect(downtown).toBeGreaterThan(1);
      expect(downtown).toBeLessThan(3); // a city center's (Davenport–Wieringa)
      // Blocks of houses with no zone near them.
      for (const [i, j] of [[10, 9], [6, 2], [1, 3]] as const) {
        const r = blockRect(i, j);
        expect(over(town, r) / over(houses, r)).toBeGreaterThan(0.8);
        expect(over(town, r) / over(houses, r)).toBeLessThan(1.25);
      }
      const homes = over(town, blockRect(10, 9));
      // (Each of the mall's lots is a block or less, so the walls and houses round it count: about half a house block's.)
      for (const p of plan.pavement.filter((q) => q.use === "mall")) {
        expect(over(town, p)).toBeLessThan(0.6 * homes);
        expect(over(town, p)).toBeLessThan(0.4 * downtown);
      }
    }
  });

  test("CITY-09: a building longer than a grid cell counts over all the cells it covers, a penthouse not at all, and a bare frame keeps its height", () => {
    const { blocks } = freshMixed(1);
    const of = (t: BlockTypeId) => blocks.find((b) => b.type === t)!;
    const mall = blockObstacles(of("mallHall"));
    const whole = blockObstacle(of("mallHall"));
    expect(mall.length).toBe(Math.ceil(of("mallHall").width / 20) * Math.ceil(of("mallHall").depth / 20));
    for (const k of ["footprint", "frontal"] as const) expect(mall.reduce((s, o) => s + o[k], 0)).toBeCloseTo(whole[k], 6);
    for (const o of mall) expect(of("mallHall") && Math.abs(o.x - of("mallHall").x) < of("mallHall").width / 2 && Math.abs(o.z - of("mallHall").z) < of("mallHall").depth / 2).toBe(true);
    expect(blockObstacle(of("penthouse")).footprint).toBe(0);
    const tower = of("highRise");
    const stood = blockObstacle(tower);
    tower.bayState.fill(BAY_GONE);
    const bare = blockObstacle(tower);
    expect([bare.height, bare.footprint]).toEqual([stood.height, stood.footprint]);
    expect(bare.frontal / stood.frontal).toBeCloseTo(BLOCK_BARE_FRAME, 9);
  });

  test("CITY-08: houses-only in the sim, mixed in the app; switching keeps the storm's settings", () => {
    expect(APP_TOWN).toBe("mixed");
    const sim = createSim({ trees: false }, 5);
    expect(sim.town).toBe("houses");
    expect(sim.world.blocks.length).toBe(0);
    sim.setParams({ vPeak: 81 });
    sim.reset(undefined, "mixed");
    expect([sim.town, sim.seed, sim.params.vPeak]).toEqual(["mixed", 5, 81]);
    expect(sim.world.blocks.length).toBe(mixedTownPlan(5).blocks.length);
    sim.reset();
    expect(sim.town).toBe("mixed");
    sim.reset(6, "houses");
    expect(sim.world.blocks.length).toBe(0);
    expect(sim.snapshot.groundCover!.rects.length).toBe(1);
  });

  test("BLDG-14: the houses-only town is what it was: its houses, cover and roughness", () => {
    const w = sharedTown("houses");
    expect(w.buildings).toEqual(generateNeighborhood(1).buildings);
    expect(w.histogram[0]).toBe(w.buildings.length);
    expect(coverOf("houses", 1)).toEqual(townCover(CITY.extent));
    const a = new TownRoughness(coverOf("houses", 1), w.buildings, w.trees?.specs, w.blocks).field;
    const b = new TownRoughness(townCover(CITY.extent), w.buildings, w.trees?.specs).field;
    expect(a.lnZ0).toEqual(b.lnZ0);
  });

  test("lots are paved, and the roughness follows typed buildings as they fall", () => {
    const w = freshMixed(1);
    const cover = coverOf("mixed", 1);
    const big = w.blocks.find((b) => b.type === "bigBox")!;
    expect(coverAt(cover, big.x, big.z)).toBe("pavement");
    // The streets between a zone's lots too; the house streets stay lawn.
    const [a, b] = mixedTownPlan(1).pavement;
    expect(coverAt(cover, (a!.x1 + b!.x0) / 2, big.z)).toBe("pavement");
    expect(coverAt(cover, w.buildings[0]!.x, w.buildings[0]!.z)).toBe("lawn");
    const r = new TownRoughness(cover, w.buildings, [], w.blocks);
    expect(r.update(w.buildings)).toBe(false);
    big.bayState.fill(BAY_GONE);
    big.cellState.fill(CELL_GONE);
    big.rev++;
    const before = r.field.version;
    expect(r.update(w.buildings)).toBe(true);
    expect(r.field.version).toBeGreaterThan(before);
  });

  test("a tornado's pass damages typed buildings and counts them in the histogram", () => {
    const at = mixedTownPlan(1).blocks.find((b) => b.type === "stripMall")!;
    const sim = createSim({ town: "mixed", trees: false, area: { x: at.x, z: at.z, radius: 60 }, start: { x: at.x - 250, z: at.z } }, 1, { vPeak: 85, rMax: 100, heading: 0, translationSpeed: 25, tUp: 0.5 });
    const K = sim.world.blocks;
    expect(K.length).toBeGreaterThan(0);
    for (let i = 0; i < 80; i++) sim.advance(0.2);
    expect(K[0]!.dod).toBeGreaterThanOrEqual(5);
    expect(K[0]!.peakMph).toBeGreaterThan(80);
    const all = sim.world.buildings.length + K.filter(isLead).length;
    expect(sim.snapshot.damageHistogram.reduce((s, n) => s + n, 0)).toBe(all);
    expect(sim.snapshot.damageHistogram[0]).toBeLessThan(all);
  });

  test("SIM-11, SIM-20: the app's mirror rebuilds the same typed buildings and follows their damage; so do the engines", () => {
    // An EF4 beside a typed building from the first step.
    const at = mixedTownPlan(1).blocks[2]!;
    let watched!: Sim;
    const handover = watchHandover(() => watched);
    const sim = (watched = createSim({ town: "mixed", trees: false, start: { x: at.x - 90, z: at.z }, heavy: handover.heavy }, 1, { vPeak: 90, rMax: 60, heading: 0, translationSpeed: 25, tUp: 0 }));
    const host = new SimHost(sim);
    let mirror!: SimMirror;
    const send = (m: ToHost) => {
      const r = host.handle(structuredClone(m));
      if (r) mirror.receive(structuredClone(r) as FrameMsg);
    };
    mirror = new SimMirror(send);
    mirror.receive(structuredClone(host.frame()));
    expect(mirror.town).toBe("mixed");
    // (The pressures inside are the sim's alone since Spec 08 v1.25, and a building's hits wait in the sim.)
    const view = (w: SimMirror["world"]) => w.blocks.map((b: BlockBuilding) => ({ ...b, members: b.members?.length, deficitIn: 0, impacts: 0, edge: w.closestEdge(b) }));
    expect(view(mirror.world)).toEqual(view(sim.world));
    for (let i = 0; i < 24; i++) {
      mirror.advance(1 / 15);
      // (Every building in every tenth frame, and what is hit first in each.)
      const shown = (w: SimMirror["world"]) => (i % 10 ? [w.blocks[2]!.rev, w.blocks[2]!.dod, w.blocks[2]!.peakMph, w.closestEdge(w.blocks[2]!)] : view(w));
      expect(shown(mirror.world)).toEqual(shown(sim.world));
    }
    expect(view(mirror.world)).toEqual(view(sim.world));
    expect(sim.world.blocks[2]!.dod).toBeGreaterThan(3);
    // And the engines got just what a full walk finds (SIM-20).
    expect(handover.wrong.slice(0, 5)).toEqual([]);
    expect(handover.seen.blocks).toBeGreaterThan(3);
    mirror.reset(undefined, "houses");
    expect(mirror.town).toBe("houses");
    mirror.advance(0);
    expect(mirror.world.blocks.length).toBe(0);
  });
});
