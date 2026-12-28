import { describe, expect, test } from "vitest";
import type { InstancedMesh } from "three";
import { BLOCK_MASS, BLOCK_TYPE_IDS, BLOCK_TYPES } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { GLASS, SHARDS } from "../../src/config/render";
import { bayOpening, clipBlock } from "../../src/core/blocks/contact";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import { BAY, BAY_GONE, CELL_GONE } from "../../src/core/blocks/types";
import type { BlockBuilding } from "../../src/core/blocks/types";
import { toLocal } from "../../src/core/impact/envelope";
import { windAt } from "../../src/core/wind/windField";
import { blockInstances, blockSlots, createBlockLayer, windowSlots } from "../../src/render/blocks";
import type { Breaking } from "../../src/render/blocks";
import { createClearWay } from "../../src/render/clearWay";
import { createShardLayer, pushSpeed, ShardField } from "../../src/render/shards";
import { LONG_AGO, paneCount, paneDelay, paneSeed, WHOLE } from "../../src/render/windows";
import { createRng } from "../../src/sim/rng";
import { baseState, check } from "../helpers";

const make = (type: BlockTypeId, x = 0, z = 0, yaw = 0, id = 100_001) => createBlockBuilding({ ...randomBlockSpec(type, id, createRng(id), x, z, yaw) });
const windowsOf = (b: BlockBuilding, brokeAt?: ArrayLike<number>) => blockInstances(b, false, null, brokeAt).filter((i) => i.shape === "window");
const smash = (b: BlockBuilding, bay: number, bits: number = BAY.glass) => {
  b.bayState[bay]! |= bits;
  b.rev++;
};
const glazed = (b: BlockBuilding) => b.bays.flatMap((w, i) => (w.glass ? [i] : []));
const breaking = (b: BlockBuilding, bays: readonly number[], at = 0): Breaking[] => bays.map((bay) => ({ b, bay, at, seed: paneSeed(b.id, bay) }));
const wayOf = (blocks: readonly BlockBuilding[]) => {
  const way = createClearWay();
  way.note([], blocks, 0);
  return way;
};
const calm = baseState({ center: { x: 7000, z: 0 }, vMax: 0.01 });

describe("typed buildings' windows break and their glass flies", () => {
  test.each(BLOCK_TYPE_IDS)("REND-47: a broken window of a %s leaves its frame until its wall goes", (type) => {
    const b = make(type);
    const bays = glazed(b);
    const drawn = BLOCK_TYPES[type].glassTop ? 0 : bays.length; // (a belfry's louvers aren't glass)
    expect(windowsOf(b).length).toBe(drawn);
    expect(windowSlots(b)).toBe(drawn);
    expect(blockInstances(b, false).length - drawn).toBeLessThanOrEqual(blockSlots(b));
    if (!drawn) return;
    for (const w of windowsOf(b)) expect(w.pane!.at).toBe(WHOLE);
    const all = blockInstances(b, false).length;
    b.bayState[bays[0]!]! |= BAY.glass;
    const at = new Float64Array(b.bays.length).fill(WHOLE);
    at[bays[0]!] = 12.5;
    expect(blockInstances(b, false).length).toBe(all);
    expect(windowsOf(b, at).map((w) => w.pane!.at).sort((a, c) => a - c).slice(0, 2)).toEqual([12.5, ...(drawn > 1 ? [WHOLE] : [])]);
    expect(windowsOf(b).some((w) => w.pane!.at === LONG_AGO)).toBe(true); // (nobody saw it break)
    b.bayState[bays[0]!] = BAY_GONE;
    expect(windowsOf(b).length).toBe(drawn - 1);
  });

  test("REND-47: a window lies in its opening, its panes about 1.6 m wide and gone within 0.6 s, the same ones every time", () => {
    const b = make("highRise", 40, -30, 0.7);
    const list = windowsOf(b);
    glazed(b).forEach((i, k) => {
      const w = b.bays[i]!;
      const o = bayOpening(b, i)!;
      const l = toLocal(b, { x: list[k]!.p[0], y: list[k]!.p[1], z: list[k]!.p[2] });
      expect(l.y).toBeCloseTo((o.y0 + o.y1) / 2, 6);
      expect(Math.abs(w.face % 2 ? l.z : l.x)).toBeCloseTo((w.face % 2 ? b.depth : b.width) / 2 - BLOCK_TYPES.highRise.wallThickness / 2, 6);
      expect(Math.abs(list[k]!.s[0] - 2 * o.half)).toBeLessThan(0.05);
    });
    expect([1.2, 1.8, 3.6, 4.5, 6, 7.6].map(paneCount)).toEqual([1, 1, 2, 3, 4, 5]);
    const seeds = glazed(b).map((i) => paneSeed(b.id, i));
    expect(new Set(seeds).size).toBe(seeds.length);
    for (const s of seeds) for (let j = 0; j < 5; j++) {
      expect(paneDelay(s, j)).toBeGreaterThanOrEqual(0);
      expect(paneDelay(s, j)).toBeLessThan(GLASS.spread);
    }
    expect(GLASS.spread + GLASS.fall).toBeLessThanOrEqual(0.6 + 1e-9);
  });

  test("REND-47, REND-48: a window is handed over once, when it breaks or its wall takes it; not one broken before, on a rolled home, or whole again", () => {
    const [tower, home] = [make("midRise"), make("singleWide", 200, 0, 0, 100_002)];
    const blocks = [tower, home];
    const [a, b, c] = glazed(tower) as [number, number, number];
    smash(tower, a);
    const layer = createBlockLayer();
    layer.sync(blocks, false, [], undefined, 5);
    expect(layer.takeBroken()).toEqual([]);
    smash(tower, b);
    smash(tower, c, BAY_GONE);
    layer.sync(blocks, false, [], undefined, 6);
    expect(layer.takeBroken().map((w) => [w.bay, w.at])).toEqual([[b, 6], [c, 6]]);
    layer.sync(blocks, false, [], undefined, 7);
    expect(layer.takeBroken()).toEqual([]);
    home.rolledAt = 7;
    smash(home, glazed(home)[0]!);
    layer.sync(blocks, false, [], undefined, 8);
    expect(layer.takeBroken()).toEqual([]);
    // What the graphics card is told: whole, or when it broke; a new run has it whole and can break it again.
    const mesh = layer.group.children.find((m) => (m as InstancedMesh).geometry.getAttribute("aPane")) as InstancedMesh;
    const told = () => windowsOf(tower).map((_, k) => mesh.geometry.getAttribute("aPane").getY(k));
    expect(told()[1]).toBe(6);
    expect(told().filter((t) => t === WHOLE).length).toBe(glazed(tower).length - 3); // (the one whose wall went isn't drawn)
    tower.bayState.fill(0);
    tower.rev++;
    layer.sync(blocks, false, [], undefined, 0);
    expect(new Set(told())).toEqual(new Set([WHOLE]));
    smash(tower, a);
    layer.sync(blocks, false, [], undefined, 1);
    expect(layer.takeBroken().map((w) => w.bay)).toEqual([a]);
  });

  test("REND-48: every shard starts in its window and stands for the same area of its glass", () => {
    const b = make("highRise", 10, 20, 0.3);
    const f = new ShardField(4000, 3);
    const bay = glazed(b)[7]!;
    f.release(breaking(b, [bay], 2), calm, "suburban");
    const area = b.bays[bay]!.glassArea;
    const n = f.flying;
    expect(n).toBe(Math.floor(area * SHARDS.perM2));
    const o = bayOpening(b, bay)!;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const [size, count] = [f.info[4 * i]!, f.info[4 * i + 1]!];
      expect(size).toBeGreaterThanOrEqual(SHARDS.size[0] - 1e-6);
      expect(size).toBeLessThanOrEqual(SHARDS.size[1] + 1e-6);
      expect(count * size * size).toBeCloseTo(area / n, 4);
      sum += count * size * size;
      const p = f.at(i);
      expect(p.y).toBeGreaterThanOrEqual(o.y0);
      expect(p.y).toBeLessThanOrEqual(o.y1);
      const l = toLocal(b, p);
      const w = b.bays[bay]!;
      const [out, half] = w.face % 2 ? [Math.abs(l.z), b.depth / 2] : [Math.abs(l.x), b.width / 2];
      expect(Math.abs(out - half)).toBeLessThan(0.25);
      // It leaves while its pane falls out.
      expect(f.from[4 * i + 3]!).toBeGreaterThanOrEqual(2);
      expect(f.from[4 * i + 3]!).toBeLessThan(2 + GLASS.spread + GLASS.fall);
    }
    expect(sum).toBeCloseTo(area, 2);
  });

  test("REND-48: the pressure sends the glass in through a windward face and out of the others, and the wind carries it", () => {
    const b = make("highRise");
    const s = baseState({ center: { x: 0, z: 400 }, rMax: 400 });
    const wind = windAt({ x: 0, y: 60, z: 0 }, s, "suburban");
    const face = Math.abs(wind.x) > Math.abs(wind.z) ? (wind.x > 0 ? 2 : 0) : wind.z > 0 ? 3 : 1; // the windward one
    const inside = (f: ShardField) => {
      let n = 0;
      for (let i = 0; i < f.inUse; i++) {
        const l = toLocal(b, f.at(i));
        if (Math.abs(l.x) < b.width / 2 && Math.abs(l.z) < b.depth / 2) n++;
      }
      return n / f.inUse;
    };
    const share = [0, 1, 2, 3].map((k) => {
      const f = new ShardField(4000, 5);
      f.release(breaking(b, glazed(b).filter((i) => b.bays[i]!.face === k).slice(20, 26)), s, "suburban");
      return inside(f);
    });
    share.forEach((v, k) => (k === face ? expect(v).toBeGreaterThan(0.75) : expect(v).toBeLessThan(0.25)));
    // 3 kPa on 15 kg/m² over half a meter: 14 m/s.
    expect(pushSpeed(3000)).toBeCloseTo(Math.sqrt((2 * 3000 * 0.5) / BLOCK_MASS.glass), 9);
    // In the open it nears the wind's speed along it, falling at up to about 18 m/s.
    const f = new ShardField(100, 5);
    f.release(breaking(b, glazed(b).filter((i) => b.bays[i]!.face === (face + 2) % 4).slice(0, 1)), s, "suburban");
    const before = f.at(0);
    f.update(1.6, s, "suburban", wayOf([]), 5000);
    const after = f.at(0);
    const along = ((after.x - before.x) * wind.x + (after.z - before.z) * wind.z) / Math.hypot(wind.x, wind.z) ** 2;
    expect(along).toBeGreaterThan(0.3);
    expect(along).toBeLessThan(1.6);
  });

  test("REND-48: glass blown against a wall falls along it, as fast as glass falls, and isn't pinned there", () => {
    const b = make("highRise");
    const s = baseState({ center: { x: 0, z: 400 }, rMax: 400 });
    const wind = windAt({ x: 0, y: 60, z: 0 }, s, "suburban");
    const face = Math.abs(wind.x) > Math.abs(wind.z) ? (wind.x > 0 ? 2 : 0) : wind.z > 0 ? 3 : 1; // the windward one
    const [nx, nz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][face]!;
    /** Let go 100 m up, 1 m off the middle of that wall: how far they fall in 5 s on average (m), and how many still fly after 25 s. */
    const fall = (way: ReturnType<typeof wayOf>) => {
      const f = new ShardField(200, 5);
      f.release(breaking(b, glazed(b).filter((i) => b.bays[i]!.face === face).slice(0, 2)), s, "suburban");
      const over = f as unknown as { pos: Float64Array; vel: Float32Array };
      for (let i = 0; i < f.inUse; i++) {
        over.pos.set([nx! * (b.width / 2 + 1), 100, nz! * (b.depth / 2 + 1)], 3 * i);
        over.vel.fill(0, 3 * i, 3 * i + 3);
      }
      for (let t = 0.6; t <= 5.6; t += 0.1) f.update(t, s, "suburban", way, 5000);
      let y = 0;
      for (let i = 0; i < f.inUse; i++) y += (100 - f.at(i).y) / f.inUse;
      for (let t = 5.7; t <= 25; t += 0.1) f.update(t, s, "suburban", way, 5000);
      return [y, f.flying] as const;
    };
    const [open, wall] = [fall(wayOf([])), fall(wayOf([b]))];
    expect(open[0]).toBeGreaterThan(20);
    expect(wall[0]).toBeGreaterThan(0.75 * open[0]);
    expect(wall[1]).toBe(0);
  });

  test.each([0.05, 0.15])("REND-48: no shard goes through a standing wall, roof or floor (drawn every %s s)", (each) => {
    // A tower among offices, stores and two closed halls, in a tornado's wind.
    const blocks = [make("highRise"), make("midRise", 55, 8, 0.3, 100_002), make("lowRise", -45, 10, 0, 100_003), make("warehouse", 10, 95, 0.1, 100_004), make("warehouse", -20, -95, 0, 100_005), make("midRise", 0, 48, 0, 100_006)];
    const s = baseState({ center: { x: -60, z: 120 }, rMax: 150 });
    const way = wayOf(blocks);
    const f = new ShardField(1500, 9);
    const front = [blocks[0]!, blocks[1]!, blocks[5]!];
    for (const b of front) for (const i of glazed(b)) if (i % 5 === 0) smash(b, i);
    f.release(front.flatMap((b) => breaking(b, glazed(b).filter((i) => i % 5 === 0))), s, "suburban");
    expect(f.flying).toBeGreaterThan(1400);
    let stopped = 0;
    for (let t = each; t < 12; t += each) {
      const was = Array.from({ length: f.inUse }, (_, i) => f.at(i));
      f.update(t, s, "suburban", way, 5000);
      for (let i = 0; i < f.inUse; i++) {
        const [a, e] = [was[i]!, f.at(i)];
        if (!f.state[i] || (a.x === e.x && a.y === e.y && a.z === e.z)) continue;
        // (Farther off than half its diagonal and a step it can't have met it.)
        for (const b of blocks) if (Math.hypot(e.x - b.x, e.z - b.z) < Math.hypot(b.width, b.depth) / 2 + 10) check(!clipBlock(b, a, e), () => `shard ${i} went through a ${b.type} at ${t.toFixed(2)} s`);
      }
    }
    for (let i = 0; i < f.inUse; i++) {
      if (!f.state[i]) continue;
      const p = f.at(i);
      expect(p.y).toBeGreaterThan(0);
      // Nothing got into the closed halls; some lie on their roofs and on the floors behind the open windows.
      for (const b of blocks) {
        const l = toLocal(b, p);
        const within = Math.abs(l.x) < b.width / 2 && Math.abs(l.z) < b.depth / 2;
        if (b.type === "warehouse") expect(within && l.y < b.height - 0.01).toBe(false);
        if (within && p.y > 1) stopped++;
      }
    }
    expect(stopped).toBeGreaterThan(50);
    expect(f.lying).toBeGreaterThan(700);
  });

  test("REND-48: shards lie where they land, and fall on when the roof goes from under them", () => {
    const b = make("stripMall");
    const way = wayOf([b]);
    const f = new ShardField(50, 2);
    // Shards let go over the middle of a roof cell, as those of a tower beside it.
    f.release(breaking(b, glazed(b).slice(0, 1)), calm, "suburban");
    const cell = b.cells[0]!;
    const over = f as unknown as { pos: Float64Array; vel: Float32Array };
    for (let i = 0; i < f.inUse; i++) {
      over.pos.set([cell.x, b.height + 3, (cell.iz + 0.5 - b.nz / 2) * (b.depth / b.nz)], 3 * i);
      over.vel.fill(0, 3 * i, 3 * i + 3);
    }
    for (let t = 0.1; t < 4; t += 0.1) f.update(t, calm, "suburban", way, 5000);
    expect([f.flying, f.lying]).toEqual([0, f.inUse]);
    for (let i = 0; i < f.inUse; i++) expect(f.at(i).y).toBeCloseTo(b.height, 1);
    // Another part of the building goes: they stay. Its own cell: they fall to the floor.
    smash(b, glazed(b)[1]!);
    f.update(4.1, calm, "suburban", way, 5000);
    expect(f.flying).toBe(0);
    b.cellState[0] = CELL_GONE;
    b.rev++;
    f.update(4.2, calm, "suburban", way, 5000);
    expect(f.flying).toBe(f.inUse);
    for (let t = 4.3; t < 8; t += 0.1) f.update(t, calm, "suburban", way, 5000);
    expect(f.lying).toBe(f.inUse);
    for (let i = 0; i < f.inUse; i++) expect(f.at(i).y).toBeLessThan(0.2);
  });

  test("REND-48: at the cap new shards are thinned alike and stand for more, none flying is cut short, and the same run gives the same shards", () => {
    const b = make("highRise");
    const bays = glazed(b);
    const f = new ShardField(500, 4);
    f.release(breaking(b, bays.slice(0, 20)), calm, "suburban");
    expect(f.flying).toBeGreaterThan(480);
    expect(f.flying).toBeLessThanOrEqual(500);
    const glass = bays.slice(0, 20).reduce((a, i) => a + b.bays[i]!.glassArea, 0);
    let sum = 0;
    for (let i = 0; i < f.inUse; i++) sum += f.info[4 * i + 1]! * f.info[4 * i]! ** 2;
    expect(Math.abs(sum / glass - 1)).toBeLessThan(0.01);
    const aloft = Array.from(f.from.slice(0, 4 * f.inUse));
    f.release(breaking(b, bays.slice(20, 40)), calm, "suburban");
    expect(Array.from(f.from.slice(0, aloft.length))).toEqual(aloft);
    // Once they lie their places are used again.
    const way = wayOf([b]);
    for (let t = 0.2; t < 30; t += 0.2) f.update(t, calm, "suburban", way, 5000);
    expect(f.flying).toBe(0);
    f.release(breaking(b, bays.slice(40, 45), 30), calm, "suburban");
    expect(f.flying).toBeGreaterThan(5 * SHARDS.perM2 * 15);
    const run = () => {
      const g = new ShardField(500, 4);
      const s = baseState({ center: { x: 100, z: 100 } });
      g.release(breaking(b, bays.slice(0, 5)), s, "suburban");
      for (let t = 0.1; t < 3; t += 0.1) g.update(t, s, "suburban", way, 5000);
      return Array.from(g.from);
    };
    expect(run()).toEqual(run());
  });

  test("REND-48: nothing is worked out or sent while no glass flies; a new run clears it", () => {
    const b = make("midRise");
    const way = wayOf([b]);
    const layer = createShardLayer(1000);
    const sent = () => ["aFrom", "aAlong", "aInfo"].map((k) => (layer.mesh.geometry.getAttribute(k) as unknown as { version: number }).version);
    layer.update(1, [], calm, "suburban", 1000, way);
    expect([layer.field.steps, sent()]).toEqual([0, [0, 0, 0]]);
    layer.update(2, breaking(b, glazed(b).slice(0, 3), 2), calm, "suburban", 1000, way);
    for (let t = 2; t < 20; t += 0.1) layer.update(t, [], calm, "suburban", 1000, way);
    expect(layer.field.flying).toBe(0);
    const [steps, v] = [layer.field.steps, sent()];
    layer.update(21, [], calm, "suburban", 1000, way);
    expect([layer.field.steps, sent()]).toEqual([steps, v]);
    layer.update(0, [], calm, "suburban", 1000, way);
    expect([layer.field.inUse, layer.field.lying]).toEqual([0, 0]);
  });
});
