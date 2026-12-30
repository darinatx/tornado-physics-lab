/**
 * Spec 24, slice D: typed buildings of a generated town in a storm: they join with their tile, under numbers of their own.
 */
import { beforeAll, describe, expect, test, vi } from "vitest";
import { BLOCK_TYPES } from "../../src/config/blockTypes";
import { insideBlock } from "../../src/core/blocks/contact";
import { createBlocks, updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockToWorld } from "../../src/core/blocks/layout";
import { blockPieces } from "../../src/core/blocks/pieces";
import { BAY } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockFailure, BlockSpec } from "../../src/core/blocks/types";
import { createRng } from "../../src/core/math/rng";
import { pointToWorld } from "../../src/core/impact/envelope";
import { effZ0At } from "../../src/core/terrain/roughness";
import { FIRST_BLOCK } from "../../src/sim/changes";
import { HeavyEngine } from "../../src/sim/heavyEngine";
import type { Sim } from "../../src/sim/loop";
import { SimHost, SimMirror } from "../../src/sim/simMirror";
import { hostServices } from "../../src/sim/simServices";
import { initRapier } from "../../src/sim/structureWorld";
import { wholeTown } from "../../src/sim/towns/whole";
import { TownWindow } from "../../src/sim/towns/window";
import type { World } from "../../src/sim/world";
import { hanging } from "../harness/sanity";
import { firstDifference, storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";

/** A violent tornado over the store and the shed of the town with three sites, the apartments at its edge. */
const TOWN = { town: "small:0" as const };
const OVER = { vPeak: 68, rMax: 90, heading: 60, translationSpeed: 16 };
const LONG = 46;

let engine: { blocks: BlockBuilding[] };
let run: Run;
let most = 0;
const numbers = new Map<number, number>();
let moved = 0;
/** The page's copy, told as the storm goes; and the roughness round the store with nothing joined and with all of it there, before the storm. */
let mirror: SimMirror;
let ground: { before: number[]; after: number[] } | null = null;
const PLACES = [[-116, 52], [-133, -43], [10, -86], [32, 111], [-202, 18], [-72, 198]] as const;
/** Open fields, a few hundred meters off. */
const OPEN = [-650, 500] as const;
const roughRound = (sim: Sim, world: Pick<World, "buildings" | "blocks" | "tiles" | "trees">): number[] => {
  const w = new TownWindow(wholeTown("small:0"), world as World);
  w.follow({ ...sim.snapshot.tornado, center: { x: -100, z: 0 } });
  return [...PLACES, OPEN].flatMap(([x, z]) => [0, 1, 2, 3, 4, 5].map((k) => effZ0At(w.field, x, z, (k * Math.PI) / 3)));
};
beforeAll(async () => {
  await initRapier();
  const { step } = HeavyEngine.prototype;
  const spy = vi.spyOn(HeavyEngine.prototype, "step").mockImplementation(function (this: HeavyEngine, s) {
    engine = this as unknown as typeof engine;
    return step.call(this, s);
  });
  let host: SimHost | null = null;
  run = storm(TOWN, (sim: Sim) => {
    if (!host) {
      host = new SimHost(sim, hostServices(sim));
      mirror = new SimMirror(() => {});
      ground = { before: roughRound(sim, { buildings: [], blocks: [], tiles: [], trees: null }), after: roughRound(sim, sim.world) };
    }
    mirror.receive(structuredClone(host.frame()));
    sim.world.blocks.forEach((b, j) => {
      if ((numbers.get(b.id) ?? j) !== j) moved++;
      numbers.set(b.id, j);
    });
    most = Math.max(most, hanging(sim).up.length);
  }, LONG, OVER);
  mirror.receive(structuredClone(host!.frame()));
  spy.mockRestore();
});

describe("typed buildings in a town built as it comes", () => {
  test("TOWN-51: they join with their tile, each keeps its number, and every engine has the same ones as damaged as they are", () => {
    const { blocks, buildings } = run.sim.world;
    expect(blocks.length).toBe(14);
    expect(blocks.filter((b) => b.dod >= 5).length).toBeGreaterThan(1);
    expect(moved).toBe(0);
    expect(buildings.length).toBeLessThan(FIRST_BLOCK);
    expect(engine.blocks.map((b) => b.id)).toEqual(blocks.map((b) => b.id));
    // (One step behind at most: it has all but what the last step did.)
    expect(engine.blocks.filter((b, j) => b.cellState.join() !== blocks[j]!.cellState.join()).length).toBeLessThanOrEqual(1);
  });

  test("TOWN-51: the page's copy has the same ones under the same numbers, as damaged as they are", () => {
    const state = (b: BlockBuilding) => [b.id, b.type, b.x, b.z, b.yaw, b.dod, b.rev, b.bayState.join(), b.cellState.join(), b.spireDown];
    expect(mirror.world.blocks.map(state)).toEqual(run.sim.world.blocks.map(state));
    expect(mirror.world.tiles.map((t) => t.blocks)).toEqual(run.sim.world.tiles.map((t) => t.blocks));
  });

  test("TOWN-51: the ground's roughness is the same just before their tile joins and just after, and theirs is in it", () => {
    ground!.after.forEach((z0, k) => expect(z0 / ground!.before[k]!).toBeCloseTo(1, 9));
    // (At and in the lee of the store and the shed, against open fields.)
    const { before } = ground!;
    expect(Math.max(...before.slice(0, -6))).toBeGreaterThan(2 * Math.max(...before.slice(-6)));
  });

  test("TOWN-51: the same run, to the last bit, with the tiles there beforehand", () => {
    expect(firstDifference(run.print, storm({ ...TOWN, tilesFirst: run.tiles }, undefined, LONG, OVER).print)).toBe("");
  });

  test("TOWN-51: no piece of theirs is left hanging where a roof was, at any moment (SIM-18)", () => {
    expect(run.sim.debris.pieces.length + run.sim.debris.settled.length).toBeGreaterThan(300);
    expect(most).toBe(0);
    expect(run.alarms).toEqual([]);
  });
});

describe("blocks that stand right against each other", () => {
  /** How many pieces of what a wall carries (gutters, glass, brick, parapet), and of the wall itself falling out, start inside another block; and how many were looked at. */
  const inside = (group: readonly BlockBuilding[]): [number, number] => {
    let [n, all] = [0, 0];
    for (const b of group)
      for (const [part, cap] of [["trim", b.capTrim], ["glass", b.capGlass], ["veneer", b.capVeneer], ["parapet", b.capParapet], ["wall", b.capWall]] as const)
        for (let index = 0; index < b.bays.length; index++) {
          // What can come off, by itself or with its wall (that of a shop against the next one holds for good, BLDG-29).
          if (!b.total[part] || (cap[index] === Infinity && b.capWall[index] === Infinity)) continue;
          const { story, glass, inner = 0 } = b.bays[index]!;
          if ((part === "trim" && (story || inner & BAY.trim)) || (part === "glass" && !glass) || (part === "veneer" && inner & BAY.veneer) || (part === "parapet" && (story || inner & BAY.parapet))) continue;
          const rec: BlockFailure = { part, index, time: 0, load: 1, capacity: 1, mph: 90, wind: { x: 40, y: 0, z: 0 }, sign: -1 };
          for (const p of blockPieces(b, rec, createRng(index))) {
            all++;
            if (group.some((o) => o !== b && insideBlock(o, pointToWorld(b, p.pos)))) n++;
          }
        }
    return [n, all];
  };
  /** Groups of blocks that touch, over 20 small towns. */
  const rows: BlockSpec[][] = [];
  beforeAll(() => {
    for (let k = 1; k <= 20; k++) {
      const w = wholeTown(`small:${k}`);
      for (let j = 0; j < w.n; j++)
        for (let i = 0; i < w.n; i++) {
          const left = new Set(w.built(i, j) ? w.tile(i, j).blocks.filter((s) => s.beside) : []);
          for (const s of left) {
            const row = [s];
            left.delete(s);
            for (const a of row)
              for (const q of a.beside!) {
                const at = blockToWorld(a, q.x, 0, q.z);
                for (const o of left) if (Math.hypot(at.x - o.x, at.z - o.z) < 0.01) row.push(o), left.delete(o);
              }
            expect(row.length).toBeGreaterThan(1);
            rows.push(row);
          }
        }
    }
  });

  test("BLDG-33: in 20 small towns nothing of a wall starts out inside the block it stands against: churches, schools and attached shops; without the rule much does", () => {
    const types = new Set(rows.flat().map((s) => s.type));
    for (const t of ["churchNave", "churchSteeple", "schoolWing", "schoolGym", "oldBrick"] as const) expect(types.has(t), t).toBe(true);
    let looked = 0;
    const without = { shops: 0, others: 0 };
    for (const row of rows) {
      const [n, all] = inside(createBlocks(row));
      expect(n, row.map((s) => BLOCK_TYPES[s.type].label).join(", ")).toBe(0);
      looked += all;
      without[row[0]!.type === "oldBrick" ? "shops" : "others"] += inside(createBlocks(row.map(({ beside: _, ...s }) => s)))[0];
    }
    console.log(`BLDG-33: ${rows.length} groups, ${looked} pieces; without the rule inside a neighbor: ${without.shops} of shops, ${without.others} of churches and schools`);
    expect(looked).toBeGreaterThan(20_000);
    expect(without.shops).toBeGreaterThan(100);
    expect(without.others).toBeGreaterThan(5 * rows.filter((r) => r[0]!.type !== "oldBrick").length);
  });

  test("BLDG-33: a covered wall that falls takes no gutter or brick along that it doesn't have, and none is counted", () => {
    let fell = 0;
    for (const row of [...rows.filter((r) => r[0]!.type !== "oldBrick").slice(0, 12), ...rows.filter((r) => r[0]!.type === "oldBrick").slice(0, 6)])
      for (const b of createBlocks(row)) {
        const none = (index: number, bit: number) => ((b.bays[index]!.inner ?? 0) & bit) !== 0;
        const lost: BlockFailure[] = [];
        for (let k = 0; k < 8; k++) {
          const wind = Float64Array.from({ length: b.samples.length }, (_, i) => [110 * Math.cos((k * Math.PI) / 4), 0, 110 * Math.sin((k * Math.PI) / 4)][i % 3]!);
          updateBlockBuilding(b, wind, 0, 10, k, (r) => lost.push(r));
        }
        fell += lost.filter((r) => r.part === "wall" && none(r.index, BAY.wall)).length;
        expect(lost.filter((r) => (r.part === "trim" && none(r.index, BAY.trim)) || (r.part === "veneer" && none(r.index, BAY.veneer)))).toEqual([]);
        for (const part of ["trim", "veneer", "parapet", "glass"] as const) expect(b.lost[part] ?? 0, `${b.type} ${part}`).toBeLessThanOrEqual(b.total[part]);
      }
    expect(fell).toBeGreaterThan(10);
  });
});
