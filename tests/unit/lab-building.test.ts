/**
 * Spec 13 v1.3 — a typed building (Spec 22) beside the lab's houses (LAB-22).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { BLOCK_TYPES, BUILDING_KIND_IDS, BUILDING_KINDS } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { LAB_LAYOUT, LAB_PASS_CALM_MPH } from "../../src/config/lab";
import { LAB } from "../../src/config/structure";
import { footprint, worldToBlock } from "../../src/core/blocks/layout";
import { mphToMs } from "../../src/core/wind/efScale";
import { windAt } from "../../src/core/wind/windField";
import { createLocalBackend } from "../../src/sim/detailBackend";
import { createLab } from "../../src/sim/lab";
import type { LabSetup, LabWind } from "../../src/sim/lab";
import { initRapier } from "../../src/sim/structureWorld";

beforeAll(async () => {
  await initRapier();
});

const setup = (p: Partial<LabSetup> = {}): LabSetup => ({ houses: 2, cls: "standard", surroundings: "open", seed: 3, donors: false, model: "component", ...p });
const calm: LabWind = { kind: "steady", keys: [{ t: 0, mph: 0, dirDeg: 0 }] };

describe("Spec 13 v1.3: a typed building in the lab", () => {
  const block4 = setup({ houses: 4, surroundings: "neighborhood", trees: true });
  /** The lab with no typed building, built once: each kind is compared with it, and nothing changes it. */
  let plain: Awaited<ReturnType<typeof createLab>>;
  beforeAll(async () => {
    plain = await createLab(block4, calm, { passThrough: false });
  });
  afterAll(() => plain.dispose());

  test.each(BUILDING_KIND_IDS)("LAB-22: a %s stands north of the block, clear of every house and tree", async (building) => {
    const lab = await createLab({ ...block4, building }, calm, { passThrough: false });
    const blocks = lab.sim.world.blocks;
    expect(plain.sim.world.blocks).toEqual([]);
    expect(blocks.map((b) => b.type)).toEqual([...BUILDING_KINDS[building]]);
    const f = footprint(blocks);
    expect((f.x0 + f.x1) / 2).toBeCloseTo(0, 6);
    // Its front (local −Z) looks at the houses, 12 m from their lots.
    expect(worldToBlock(blocks[0]!, 0, 0, 0).z).toBeLessThan(0);
    expect(f.z1).toBeCloseTo(-LAB.lotSpacing - LAB_LAYOUT.buildingGap, 6);
    const off = (x: number, z: number) =>
      Math.min(...blocks.map((b) => {
        const l = worldToBlock(b, x, 0, z);
        return Math.hypot(Math.max(0, Math.abs(l.x) - b.width / 2), Math.max(0, Math.abs(l.z) - b.depth / 2));
      }));
    for (const h of lab.sim.world.buildings) expect(off(h.x, h.z)).toBeGreaterThan(Math.hypot(h.width, h.depth) / 2);
    for (const t of lab.sim.world.trees!.specs) expect(off(t.x, t.z)).toBeGreaterThan(t.crownWidth / 2);
    expect(lab.ring.length).toBeGreaterThan(5);
    expect(lab.ring.length).toBeLessThanOrEqual(plain.ring.length); // (a mobile home may take no house's place)
    // The lab houses are the same ones.
    const print = (l: typeof lab) => JSON.stringify(l.block.map((i) => l.sim.world.buildings[i]!).map((h) => [h.x, h.z, h.yaw, h.cls, h.panels.map((p) => p.cap)]));
    expect(print(lab)).toBe(print(plain));
    lab.dispose();
  });

  test("LAB-22: a farmstead's barn and machine shed stand side by side, their wide doors to the houses", async () => {
    const lab = await createLab({ ...block4, building: "farmstead" }, calm, { passThrough: false });
    const blocks = lab.sim.world.blocks;
    expect(blocks.map((b) => b.type)).toEqual(["barn", "machineShed", "towerSilo", "farmBin", "farmBin", "farmBin", "commercialBin"]);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(7);
    expect(blocks.every((b) => b.members === undefined || b.members.length === 1)).toBe(true);
    const [a, b] = blocks.map((k) => footprint([k])) as [ReturnType<typeof footprint>, ReturnType<typeof footprint>];
    expect(b.x0 - a.x1).toBeCloseTo(LAB_LAYOUT.yardGap, 6);
    expect(b.z1).toBeCloseTo(a.z1, 6);
    expect(a.z1).toBeCloseTo(-LAB.lotSpacing - LAB_LAYOUT.buildingGap, 6);
    // The silo and the bins in line with them, clear of each other.
    const f = blocks.map((k) => footprint([k])).sort((p, q) => p.x0 - q.x0);
    for (let i = 1; i < f.length; i++) expect(f[i]!.x0 - f[i - 1]!.x1).toBeGreaterThan(1.1);
    for (const k of f) expect(k.z1).toBeCloseTo(a.z1, 6);
    expect(blocks.slice(3).map((k) => [k.fill, !!k.unbolted])).toEqual([[0, true], [0, false], [0.95, false], [0, false]]);
    // Each door faces the houses (+Z).
    for (const k of blocks.slice(0, 2)) {
      const w = k.bays.find((x) => x.gate)!;
      expect(k.normals[w.face]!.z).toBeCloseTo(1, 6);
    }
    lab.dispose();
  });

  test("LAB-22: a farmstead breaks up over the houses with no pass-through, the same way every time", async () => {
    const run = async () => {
      const lab = await createLab(setup({ building: "farmstead" }), { kind: "steady", keys: [{ t: 0, mph: 150, dirDeg: 90 }] });
      lab.advance(12);
      const out = { dod: lab.sim.world.blocks.map((b) => b.dod), lost: lab.sim.world.blocks.map((b) => ({ ...b.lost })), pieces: lab.sim.debris.pieces.length, crossings: lab.record().passThrough };
      lab.dispose();
      return out;
    };
    const a = await run();
    expect(Math.min(...a.dod.slice(0, 2))).toBeGreaterThan(4);
    // The full bin stays, without its roof; the empty ones are gone, and the silo's empty part is down.
    expect(a.lost.slice(3).map((l) => l.roll)).toEqual([1, 1, 0, 1]);
    expect(a.dod[2]).toBeGreaterThanOrEqual(2);
    expect(a.pieces).toBeGreaterThan(10);
    expect(a.crossings.examples).toEqual([]);
    expect(await run()).toEqual(a);
  }, 90_000);

  test("LAB-22: the mature pass starts where its roof is calm too", async () => {
    const lab = await createLab(setup({ building: "bigBox" }), { kind: "pass", presetId: "ef4-wedge", headingDeg: 270, offset: 0, lifecycle: "mature" }, { passThrough: false });
    const b = lab.sim.world.blocks[0]!;
    lab.advance(1 / 60);
    for (const i of [-1, 1])
      for (const k of [-1, 1]) {
        const u = windAt({ x: b.x + (i * b.width) / 2, y: BLOCK_TYPES.bigBox.height, z: b.z + (k * b.depth) / 2 }, lab.sim.snapshot.tornado, lab.sim.snapshot.terrain);
        expect(Math.hypot(u.x, u.y, u.z)).toBeLessThan(mphToMs(LAB_PASS_CALM_MPH) * 1.02);
      }
    lab.dispose();
  });

  test("LAB-22: the detail engine has it from the first step", async () => {
    let given: BlockTypeId[] | null = null;
    const lab = await createLab(setup({ houses: 1, model: "detail", building: "stripMall" }), calm, {
      passThrough: false,
      detail: (_s, b, blocks) => {
        given = blocks.map((k) => k.type);
        return createLocalBackend(b, 1, blocks);
      },
    });
    expect(given).toEqual(["stripMall"]);
    lab.dispose();
  });

  test("LAB-22: it breaks up over the houses with no pass-through, the same way every time", async () => {
    // The wind blows from the building toward the houses (+Z).
    const run = async () => {
      const lab = await createLab(setup({ building: "stripMall" }), { kind: "steady", keys: [{ t: 0, mph: 170, dirDeg: 90 }] });
      lab.advance(12);
      const rec = lab.record();
      const b = lab.sim.world.blocks[0]!;
      const out = { dod: b.dod, lost: { ...b.lost }, houses: lab.sim.world.buildings.map((h) => [h.dod, h.peakMph]), pieces: lab.sim.debris.pieces.length, crossings: rec.passThrough };
      lab.dispose();
      return out;
    };
    const a = await run();
    expect(a.dod).toBeGreaterThan(3);
    expect(a.pieces).toBeGreaterThan(0);
    expect(a.crossings.examples).toEqual([]);
    expect(a.crossings.total).toBe(0);
    expect(await run()).toEqual(a);
  }, 90_000);
});
