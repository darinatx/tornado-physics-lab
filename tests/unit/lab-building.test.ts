/**
 * Spec 13 v1.3 — a typed building (Spec 22) beside the lab's houses (LAB-22).
 */
import { beforeAll, describe, expect, test } from "vitest";
import { BLOCK_TYPE_IDS, BLOCK_TYPES } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { LAB_LAYOUT, LAB_PASS_CALM_MPH } from "../../src/config/lab";
import { LAB } from "../../src/config/structure";
import { worldToBlock } from "../../src/core/blocks/layout";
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
  test.each(BLOCK_TYPE_IDS)("LAB-22: a %s stands north of the block, clear of every house and tree", async (building) => {
    const s = setup({ houses: 4, surroundings: "neighborhood", trees: true });
    const lab = await createLab({ ...s, building }, calm, { passThrough: false });
    const plain = await createLab(s, calm, { passThrough: false });
    const [b, ...more] = lab.sim.world.blocks;
    expect(more).toEqual([]);
    expect(plain.sim.world.blocks).toEqual([]);
    expect([b!.type, b!.x]).toEqual([building, 0]);
    // Its front (local −Z) looks at the houses, 12 m from their lots.
    expect(worldToBlock(b!, 0, 0, 0).z).toBeLessThan(0);
    expect(b!.z + b!.depth / 2).toBeCloseTo(-LAB.lotSpacing - LAB_LAYOUT.buildingGap, 6);
    const off = (x: number, z: number) => {
      const l = worldToBlock(b!, x, 0, z);
      return Math.hypot(Math.max(0, Math.abs(l.x) - b!.width / 2), Math.max(0, Math.abs(l.z) - b!.depth / 2));
    };
    for (const h of lab.sim.world.buildings) expect(off(h.x, h.z)).toBeGreaterThan(Math.hypot(h.width, h.depth) / 2);
    for (const t of lab.sim.world.trees!.specs) expect(off(t.x, t.z)).toBeGreaterThan(t.crownWidth / 2);
    expect(lab.ring.length).toBeGreaterThan(5);
    expect(lab.ring.length).toBeLessThan(plain.ring.length);
    // The lab houses are the same ones.
    const print = (l: typeof lab) => JSON.stringify(l.block.map((i) => l.sim.world.buildings[i]!).map((h) => [h.x, h.z, h.yaw, h.cls, h.panels.map((p) => p.cap)]));
    expect(print(lab)).toBe(print(plain));
    lab.dispose();
    plain.dispose();
  });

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
