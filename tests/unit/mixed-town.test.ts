import { beforeAll, describe, expect, test } from "vitest";
import { BLOCK_TYPE_IDS, BUILDING_KINDS } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockToWorld, footprint, isLead } from "../../src/core/blocks/layout";
import { uniformWind } from "../../src/core/blocks/passes";
import { BAY_GONE, CELL_GONE } from "../../src/core/blocks/types";
import type { BlockBuilding } from "../../src/core/blocks/types";
import { coverAt } from "../../src/core/terrain/roughness";
import { CITY, generateNeighborhood } from "../../src/sim/city";
import { createSim } from "../../src/sim/loop";
import { APP_TOWN, blockRect, coverOf, mixedTownPlan, townHouses } from "../../src/sim/mixedTown";
import type { Rect } from "../../src/sim/mixedTown";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import type { FrameMsg, ToHost } from "../../src/sim/simMirror";
import { initRapier } from "../../src/sim/structureWorld";
import { TownRoughness, townCover } from "../../src/sim/terrain";
import { createWorld } from "../../src/sim/world";

const mixed = (seed: number) => createWorld(seed, true, undefined, undefined, undefined, undefined, "mixed");
/** A footprint's corners in the world, grown by `pad` m. */
const corners = (b: { x: number; z: number; yaw: number; width: number; depth: number }, pad = 0) =>
  ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, k]) => blockToWorld(b, i * (b.width / 2 + pad), 0, k * (b.depth / 2 + pad)));

describe("Spec 05 — the mixed town", () => {
  beforeAll(() => initRapier());

  test("CITY-05: the same seed gives the same town, with every built type in its planned number", () => {
    // (A park leaves a tenth of its 104 spaces empty, and about a tenth of its homes are double-wide.)
    const want: Partial<Record<BlockTypeId, number>> = { stripMall: 4, bigBox: 2, warehouse: 6, metalBuilding: 6, apartments: 40, schoolWing: 2, schoolGym: 1, churchNave: 2, churchSteeple: 2 };
    for (const seed of [1, 2, 7]) {
      const p = mixedTownPlan(seed);
      expect(mixedTownPlan(seed).blocks).toEqual(p.blocks);
      const n = (t: BlockTypeId) => p.blocks.filter((b) => b.type === t).length;
      for (const t of BLOCK_TYPE_IDS) if (want[t]) expect(n(t), t).toBe(want[t]);
      expect(n("singleWide") + n("doubleWide")).toBeGreaterThan(80);
      expect(n("singleWide") + n("doubleWide")).toBeLessThanOrEqual(104);
      expect(n("doubleWide")).toBeGreaterThan(2);
      expect(n("doubleWide")).toBeLessThan(0.3 * n("singleWide"));
      // Ids run without a gap; a building of several blocks has them in a row, its first leading.
      p.blocks.forEach((b, i) => expect(b.id).toBe(p.blocks[0]!.id + i));
      for (const kind of ["school", "church"] as const) {
        const lead = p.blocks.find((b) => b.type === BUILDING_KINDS[kind][0])!;
        expect(isLead(lead)).toBe(true);
        expect(p.blocks.filter((b) => b.group === lead.id).map((b) => b.type)).toEqual([...BUILDING_KINDS[kind]]);
      }
    }
    expect(mixedTownPlan(2).blocks).not.toEqual(mixedTownPlan(1).blocks);
    const a = mixed(3).blocks;
    const b = mixed(3).blocks;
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
        expect(plan.zones.some((z) => f.x0 >= z.x0 && f.x1 <= z.x1 && f.z0 >= z.z0 && f.z1 <= z.z1)).toBe(true);
        for (let k = 0; k < i; k++) if (!apart(f, feet[k]!)) expect([plan.blocks[i], plan.blocks[k]]).toBeNull();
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
    const all = new Map(generateNeighborhood(4).buildings.map((b) => [b.id, b]));
    const kept = mixed(4).buildings;
    expect(kept.length).toBeGreaterThan(0.85 * all.size);
    expect(kept.length).toBeLessThan(all.size);
    // (But for the two-story homes, a stream of their own: CITY-10.)
    for (const b of kept) if (!b.stories) expect(b).toEqual(all.get(b.id));
    expect(townHouses(4, "mixed").buildings.map((b) => b.id)).toEqual(kept.map((b) => b.id));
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
    const w = createWorld(1, true);
    expect(w.buildings).toEqual(generateNeighborhood(1).buildings);
    expect(w.histogram[0]).toBe(w.buildings.length);
    expect(coverOf("houses", 1)).toEqual(townCover(CITY.extent));
    const a = new TownRoughness(coverOf("houses", 1), w.buildings, w.trees?.specs, w.blocks).field;
    const b = new TownRoughness(townCover(CITY.extent), w.buildings, w.trees?.specs).field;
    expect(a.lnZ0).toEqual(b.lnZ0);
  });

  test("lots are paved, and the roughness follows typed buildings as they fall", () => {
    const w = mixed(1);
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

  test("SIM-11: the app's mirror rebuilds the same typed buildings and follows their damage", () => {
    const sim = createSim({ town: "mixed", trees: false }, 1);
    const host = new SimHost(sim);
    let mirror!: SimMirror;
    const send = (m: ToHost) => {
      const r = host.handle(structuredClone(m));
      if (r) mirror.receive(structuredClone(r) as FrameMsg);
    };
    mirror = new SimMirror(send);
    mirror.receive(structuredClone(host.frame()));
    expect(mirror.town).toBe("mixed");
    const strip = (b: BlockBuilding) => ({ ...b });
    expect(mirror.world.blocks.map(strip)).toEqual(sim.world.blocks.map(strip));
    const hit = sim.world.blocks[2]!;
    updateBlockBuilding(hit, uniformWind(hit, 60, 1), 0, 1, 1);
    expect(hit.dod).toBeGreaterThan(3);
    mirror.advance(0);
    expect(mirror.world.blocks.map(strip)).toEqual(sim.world.blocks.map(strip));
    mirror.reset(undefined, "houses");
    expect(mirror.town).toBe("houses");
    mirror.advance(0);
    expect(mirror.world.blocks.length).toBe(0);
  });
});
