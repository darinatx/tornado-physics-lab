/**
 * Spec 25 and Spec 24, slice E: a farmstead's barns, bins and silo in a town built as it comes: tiles that join, wait, are left behind and come back, and a loose bin that rolls into one.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { insideBlock } from "../../src/core/blocks/contact";
import type { BlockBuilding } from "../../src/core/blocks/types";
import type { DebrisField } from "../../src/core/debris/field";
import { createSim } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { narrative } from "../../src/sim/report/narrative";
import { buildSurvey } from "../../src/sim/report/survey";
import { surveyRows } from "../../src/sim/report/table";
import { StormRecorder } from "../../src/sim/stormRecord";
import { initRapier } from "../../src/sim/structureWorld";
import { Farms } from "../../src/sim/towns/farms";
import { wholeTown } from "../../src/sim/towns/whole";
import { SanityMonitor } from "../harness/sanity";
import { firstDifference, storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";

const TOWN = "rural:1" as const;
const town = wholeTown(TOWN);
/** Its farms with these types of buildings, by tile. */
const farmsWith = (...types: string[]) =>
  [...new Farms(town.plan, town.tiles).places.keys()].map((k) => ({ i: k % town.n, j: Math.floor(k / town.n) })).filter(({ i, j }) => types.every((t) => town.tile(i, j).blocks.some((b) => b.type === t)));

beforeAll(() => initRapier());

describe("a storm over a farmstead", () => {
  const { i, j } = farmsWith("barn", "machineShed", "farmBin", "towerSilo")[0]!;
  const farm = town.tile(i, j);
  const at = farm.blocks.find((b) => b.type === "farmBin")!;
  /** Right over it, violent and small. */
  const over = (config: Parameters<typeof storm>[0] = {}, during?: (sim: Sim) => void) => {
    const [seconds, speed] = [40, 14];
    const half = (speed * seconds) / 2;
    return storm({ town: TOWN, start: { x: at.x - half, z: at.z + 40 }, ...config }, during, seconds, { vPeak: 75, rMax: 60, heading: 0, translationSpeed: speed, terrain: "open" });
  };
  const ours = (sim: Sim) => sim.world.blocks.filter((b) => farm.blocks.some((o) => o.id === b.id));
  let run: Run;
  let recorder: StormRecorder | null = null;
  beforeAll(() => {
    run = over({}, (sim) => void (recorder ??= new StormRecorder(sim)));
  });

  test("TOWN-51, BLDG-32: its buildings join with their tile, wait for the wind that can hurt them, and are damaged when it comes; nothing impossible happens on the way (SIM-18)", () => {
    const own = ours(run.sim);
    expect(own.map((b) => b.id).sort()).toEqual(farm.blocks.map((b) => b.id).sort());
    expect(own.filter((b) => b.dod > 0).length).toBeGreaterThan(own.length / 2);
    expect(own.some((b) => b.type === "barn" && b.dod >= 5)).toBe(true);
    expect(run.alarms).toEqual([]);
    expect(run.sim.world.missed).toBe(0);
  });

  test("TOWN-22: the same run, to the last bit, with its tiles there beforehand", () => {
    expect(firstDifference(run.print, over({ tilesFirst: run.tiles }).print)).toBe("");
  });

  test("FARM-02: the storm report rates each of them by its own table and calls it by its name", () => {
    const record = recorder!.record();
    const survey = buildSurvey(record);
    const rows = surveyRows(survey, record.townCenter);
    const own = ours(run.sim).filter((b) => b.dod > 0);
    const names = { barn: "Barn", machineShed: "Machine shed", farmBin: "Farm grain bin", commercialBin: "Commercial grain bin", towerSilo: "Tower silo" } as Record<string, string>;
    for (const b of own) {
      const p = survey.points.find((o) => Math.hypot(o.x - b.x, o.z - b.z) < 0.5)!;
      expect([p.type, p.di, p.dod]).toEqual([b.type, b.di, b.dod]);
      expect(rows.some((r) => r.description.startsWith(`${names[b.type]}: `)), b.type).toBe(true);
    }
    // (And in the text, no code's name of any of them.)
    const text = JSON.stringify([narrative(record, survey), rows]);
    expect(text).not.toMatch(/farmBin|commercialBin|towerSilo|machineShed/);
  });
});

/** Lets the farm's bin go somewhere else: at (x, z), moving. */
function letGo(sim: Sim, b: BlockBuilding, x: number, z: number, vx: number, vz: number) {
  const f = sim.debris as DebrisField;
  const was = { x: b.x, z: b.z };
  Object.assign(b, { x, z, rolledAt: sim.time });
  b.lost.roll = 1;
  b.rev++;
  // (Already moving as it is handed to the heavy engine.)
  const h = f.heavy!;
  const { take } = h;
  h.take = (p, ...o) => take.call(h, Object.assign(p, { vel: { x: vx, y: 0, z: vz } }), ...o);
  f.spawnFromBlock(b, { part: "roll", index: 0, time: sim.time, load: 1, capacity: 1, mph: 90, wind: { x: vx, y: 0, z: vz }, sign: 1 });
  h.take = take;
  Object.assign(b, was);
  return f.unitBody(b.id)!;
}

describe("a loose bin and the tiles", () => {
  /** The farm whose barn is nearest to land in another tile with nothing between: the way there, and how far that tile is (m). */
  const { i, j, farm, barn, d, edge } = farmsWith("barn")
    .flatMap(({ i, j }) => {
      const farm = town.tile(i, j);
      const barn = farm.blocks.find((b) => b.type === "barn")!;
      return Array.from({ length: 36 }, (_, k) => ({ x: Math.cos((k * Math.PI) / 18), z: Math.sin((k * Math.PI) / 18) }))
        .filter((d) =>
          [...farm.blocks.filter((b) => b !== barn), ...farm.homes].every((b) => {
            const [u, v] = [(b.x - barn.x) * d.x + (b.z - barn.z) * d.z, (b.x - barn.x) * d.z - (b.z - barn.z) * d.x];
            return u < 0 || Math.abs(v) > Math.hypot(b.width, b.depth) / 2 + 7;
          }),
        )
        .map((d) => ({ i, j, farm, barn, d, edge: [50, 60, 70, 80, 90].find((r) => town.keyAt(barn.x + r * d.x, barn.z + r * d.z) !== town.key(i, j)) ?? Infinity }));
    })
    .reduce((a, b) => (b.edge < a.edge ? b : a));
  /** A storm too weak and small to do anything. */
  const calm = (x: number, z: number, tilesFirst: readonly (readonly [number, number])[]) => {
    const alarm = new SanityMonitor(() => sim);
    const sim: Sim = createSim({ town: TOWN, heavy: alarm.heavy, stormWinds: false, track: "straight", start: { x, z }, tilesFirst }, 3, { vPeak: 20, rMax: 15, translationSpeed: 0.01, heading: 0, tUp: 1, tMature: 300, tRope: 10, terrain: "open", updraftMax: 5 });
    return { sim, alarm };
  };
  test.each(["not built yet", "left behind"] as const)("FARM-06, TOWN-23: rolled into a tile that is %s, it finds the farm's barn there and doesn't go through it", (how) => {
    const r = edge + 15;
    // Its bin comes from another farm, whose tile the storm stands over.
    const other = farmsWith("farmBin").find((f) => Math.hypot(f.i - i, f.j - j) > 3)!;
    const o = town.tile(other.i, other.j).blocks.find((b) => b.type === "farmBin")!;
    /** Beside the way, in the tile next to the barn's. */
    const beside = [barn.x + (edge + 35) * d.x + 25 * d.z, barn.z + (edge + 35) * d.z - 25 * d.x] as const;
    // (Each starts in a tile that is there, as any does.)
    const first = [[barn.x + r * d.x, barn.z + r * d.z], beside].map(([x, z]) => town.keyAt(x!, z!)).map((k) => [k % town.n, Math.floor(k / town.n)] as const);
    const { sim, alarm } = calm(o.x, o.z, first);
    const steps = (s: number, each?: () => void) => {
      for (const until = sim.time + s; sim.time < until; ) (sim.advance(1 / 60), alarm.step(sim), each?.());
    };
    const tile = () => sim.world.tiles.find((t) => t.i === i && t.j === j);
    steps(1);
    if (how === "left behind") {
      // (Something was near it and has gone: a bin that came to rest beside the way.)
      const gone = letGo(sim, sim.world.blocks.find((b) => b.id === o.id)!, ...beside, 0.5 * d.x, 0.5 * d.z);
      steps(1);
      expect(tile()?.left).toBe(false);
      const f = sim.debris as unknown as { hide(p: unknown): void };
      f.hide(gone);
      steps(4);
      expect(tile()?.left).toBe(true);
    } else expect(tile()).toBe(undefined);
    const p = letGo(sim, sim.world.blocks.find((b) => b.id === o.id)!, barn.x + r * d.x, barn.z + r * d.z, -50 * d.x, -50 * d.z);
    let [near, inside, there] = [Infinity, 0, 0];
    steps(8, () => {
      const away = Math.hypot(p.pos.x - barn.x, p.pos.z - barn.z);
      near = Math.min(near, away);
      // (How far off it was when the tile was there.)
      if (!there && tile() && !tile()!.left) there = away;
      const b = sim.world.blocks.find((q) => q.id === barn.id);
      if (b && insideBlock(b, p.pos)) inside++;
    });
    // It was there in time, it was reached, and it held.
    expect(near).toBeLessThan(Math.hypot(barn.width, barn.depth) / 2 + o.width);
    expect(there).toBeGreaterThan(40);
    expect(inside).toBe(0);
    expect(sim.world.missed).toBe(0);
    expect(alarm.finish(sim)).toEqual([]);
  });
});
