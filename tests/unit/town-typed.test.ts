/**
 * Spec 24, slice D: typed buildings of a generated town in a storm: they join with their tile, under numbers of their own.
 */
import { beforeAll, describe, expect, test, vi } from "vitest";
import type { BlockBuilding } from "../../src/core/blocks/types";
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
    expect(blocks.length).toBe(13);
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
