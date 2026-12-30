/**
 * Spec 24, slice C: a storm over a generated town whose tiles join as it comes and are put away behind it.
 * The map that moves has a file of its own (town-map.test.ts).
 */
import { beforeAll, describe, expect, test, vi } from "vitest";
import { HeavyEngine } from "../../src/sim/heavyEngine";
import { createSim } from "../../src/sim/loop";
import { initRapier } from "../../src/sim/structureWorld";
import { TownHome } from "../../src/sim/towns/home";
import { wholeTown } from "../../src/sim/towns/whole";
import { MS_PER_MPH } from "../../src/config/units";
import { PRESETS } from "../../src/config/presets";
import { TOWN_TILES } from "../../src/config/towns";
import { PARTS } from "../../src/config/buildings";
import type { Part } from "../../src/config/buildings";
import { packLosses, unpackLosses } from "../../src/core/damage/packed";
import type { PartFailure } from "../../src/core/damage/parts";
import type { Building, FailureRecord } from "../../src/core/damage/types";
import { windAt } from "../../src/core/wind/windField";
import { reachOf } from "../../src/sim/towns/coming";
import { firstDifference, STORM, storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";

/** A storm, and how many of its copies the heavy engine folded up because nothing was near (`never`: it doesn't). */
function folding<T>(run: () => T, never = false): T & { folded: number } {
  let folded = 0;
  const engine = HeavyEngine.prototype as unknown as { copies: TownHome[]; putAway(): void };
  const { putAway } = engine;
  const open = (e: typeof engine) => e.copies.filter((h) => h.open).length;
  const spy = vi.spyOn(engine, "putAway").mockImplementation(function (this: typeof engine) {
    if (never) return;
    const was = open(this);
    putAway.call(this);
    folded += was - open(this);
  });
  try {
    return { ...run(), folded };
  } finally {
    spy.mockRestore();
  }
}

let asItComes: Run & { folded: number };
beforeAll(async () => {
  await initRapier();
  asItComes = folding(() => storm());
});

describe("a storm over a town built as it comes", () => {
  test("TOWN-22: the same run, to the last bit, with its tiles there beforehand in the same order", () => {
    // (It does join tiles on the way, and does damage.)
    expect(asItComes.joined.at(-1)!).toBeGreaterThan(asItComes.joined[0]! + 5);
    expect(asItComes.sim.world.buildings.filter((b) => b.dod > 0).length).toBeGreaterThan(50);
    const before = storm({ tilesFirst: asItComes.tiles });
    expect(before.joined[0]).toBe(asItComes.tiles.length);
    expect(before.tiles).toEqual(asItComes.tiles);
    expect(firstDifference(asItComes.print, before.print)).toBe("");
  });

  test("TOWN-29: the same run, to the last bit, if the heavy engine never folds up a home that nothing is near", () => {
    expect(asItComes.folded).toBeGreaterThan(50);
    expect(firstDifference(asItComes.print, folding(() => storm(), true).print)).toBe("");
  });

  test("TOWN-23: nothing is reached before it is there, with the direction changed on the way", () => {
    expect(asItComes.alarms).toEqual([]);
    let turned = 0;
    const run = storm({}, (sim) => {
      const at = Math.floor(sim.time / 8);
      if (at <= turned) return;
      turned = at;
      sim.setParams({ heading: 20 + 70 * at });
    });
    expect(turned).toBeGreaterThan(2);
    expect(run.alarms).toEqual([]);
    expect(run.tiles).not.toEqual(asItComes.tiles);
  });

  test.each(PRESETS)("TOWN-23: $name: outside the tiles that are there no wind reaches the EF scale", ({ params }) => {
    // (The tornado and its parent storm alone, three moments of it at full strength.)
    const sim = createSim({ buildings: false, multiVortex: true, stormWinds: true, track: "storm" }, 1, { ...params, tUp: 10, terrain: "suburban" });
    let wind = 0;
    for (const when of [11, 17, 23]) {
      while (sim.time < when) sim.advance(1 / 30);
      const s = sim.snapshot.tornado;
      const reach = reachOf(s);
      for (let x = s.center.x - 9000; x <= s.center.x + 9000; x += 120)
        for (let z = s.center.z - 9000; z <= s.center.z + 9000; z += 120) {
          if (reach.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + TOWN_TILES.ahead)) continue;
          const w = windAt({ x, y: 6, z }, s, sim.snapshot.terrain);
          wind = Math.max(wind, Math.hypot(w.x, w.y, w.z));
        }
    }
    expect(wind).toBeGreaterThan(5);
    // (Where it begins. That a home is looked at only within the damage range is Spec 03's rule for every town.)
    expect(wind).toBeLessThan(65 * MS_PER_MPH);
  });

  test("TOWN-23: a question about a tile that hasn't joined is counted", () => {
    const { world } = createSim({ town: "small:1" }, 7, STORM);
    const town = wholeTown("small:1");
    const there = new Set(world.tiles.map((t) => town.key(t.i, t.j)));
    const away = Array.from({ length: town.n ** 2 }, (_, k) => k).find((k) => !there.has(k) && town.built(k % town.n, Math.floor(k / town.n)))!;
    const home = town.tile(away % town.n, Math.floor(away / town.n)).homes[0]!;
    const was = world.missed;
    expect(world.near(home.x, home.z)).toEqual([]);
    expect(world.missed).toBe(was + 1);
  });
});

describe("a storm that leaves and comes back", () => {
  // Without the parent storm's winds, which reach 3 km: only the tornado holds tiles. It goes twice as
  // fast as any real one, to get far enough in the time of a test, and turns round half way.
  const alone = (keepTiles?: "parts") => {
    const seen = { left: new Set<number>(), back: new Set<number>(), hurt: new Set<Building>(), open: 0 };
    const run = folding(() => storm(
      { stormWinds: false, ...(keepTiles ? { keepTiles } : {}) },
      (sim) => {
        const w = sim.world;
        if (sim.time >= TURN && sim.params.heading === STORM.heading) sim.setParams({ heading: STORM.heading! + 180, tMature: 60 });
        w.tiles.forEach((t, k) => {
          if (!t.left) {
            if (seen.left.has(k)) seen.back.add(k);
          } else if (!seen.left.has(k)) {
            seen.left.add(k);
            for (const b of w.buildings.slice(...t.homes)) {
              if (b.dod > 0) seen.hurt.add(b);
              if ((b as TownHome).open) seen.open++;
            }
          }
        });
      },
      56,
      { vPeak: 38, rMax: 40, translationSpeed: 50, tMature: 30 },
    ), keepTiles === "parts");
    return { ...run, ...seen };
  };
  const TURN = 30;
  let folded: ReturnType<typeof alone>;
  let kept: ReturnType<typeof alone>;
  beforeAll(() => {
    folded = alone();
    kept = alone("parts");
  });

  test("TOWN-29: the same run, to the last bit, with nothing put away", () => {
    // (It left damaged homes behind, and came back to them.)
    expect(folded.hurt.size).toBeGreaterThan(3);
    const again = folded.sim.world.tiles.filter((_, k) => folded.back.has(k)).flatMap((t) => folded.sim.world.buildings.slice(...t.homes));
    expect(again.filter((b) => folded.hurt.has(b)).length).toBeGreaterThan(3);
    // (The other run left the same ones, with all their parts at hand.)
    expect(kept.left).toEqual(folded.left);
    expect(folded.alarms).toEqual([]);
    expect(kept.alarms).toEqual([]);
    expect(firstDifference(folded.print, kept.print)).toBe("");
  });

  test("TOWN-29: a home that was put away has every part's damage, with its cause", () => {
    const causes = (b: Building) => [...b.panels, ...b.panes, ...b.bays, ...b.siding, ...b.sections, b.sweep].map((c) => ("failed" in c && c.failed ? c.failed : null));
    expect(folded.open).toBe(0);
    expect(kept.open).toBeGreaterThan(3);
    folded.sim.world.buildings.forEach((b, i) => {
      if (b.dod === 0) return;
      const k = kept.sim.world.buildings[i]!;
      expect(causes(b)).toEqual(causes(k));
      expect([b.sidingLost, b.coverLost, b.holes, b.breached, b.dod]).toEqual([k.sidingLost, k.coverLost, k.holes, k.breached, k.dod]);
    });
  });

  // (Last: it goes on with the run.)
  test("TOWN-29: a home that something creeping past opened again after its tile was left is put away at the tile's next turn", () => {
    const { sim } = folded;
    // (By now it may be back over every tile: until it has left one behind.)
    const away = () => sim.world.tiles.find((o) => o.left && o.homes[1] > o.homes[0]);
    while (!away() && sim.time < 75) sim.advance(1 / 60);
    const t = away()!;
    const h = sim.world.buildings[t.homes[0]] as TownHome;
    expect(h.panels.length).toBeGreaterThan(0);
    expect(h.open).toBe(true);
    const until = sim.time + 7;
    while (sim.time < until) sim.advance(1 / 60);
    expect(t.left).toBe(true);
    expect(h.open).toBe(false);
  });
});

test("TOWN-29: a home's failures, put away, are the same to the last bit when they are asked for", () => {
  const rec = (part: Part, index: number, k: number): FailureRecord => ({ part, index, time: 100 + (k % 5) / 7, load: Math.exp(9 * Math.sin(k)), capacity: Math.exp(9 * Math.cos(k)), mph: 80 + (k % 5) / 3, sign: (k % 3) - 1, wind: { x: Math.sin(k % 5), y: 0, z: -(k % 5) / 9 } });
  const failed: PartFailure[] = PARTS.map((p, k) => [k * 23, rec(p, k * 31 - 1, k)]);
  const missile = { label: "roof panel", mass: 12.3, speed: 31.7, measure: "momentum" as const };
  failed[3]![1].cause = failed[7]![1].cause = "debris";
  failed[3]![1].missile = missile;
  failed[7]![1].missile = { ...missile, speed: 8 };
  const all = { failed, sidingLost: [0.1, 0, 1 / 3], coverLost: [], holes: [0, 2 / 7] };
  expect(unpackLosses(packLosses(all))).toEqual(all);
  const none = { failed: [], sidingLost: [], coverLost: [1], holes: [] };
  expect(unpackLosses(packLosses(none))).toEqual(none);
  // Something that has no place in the row is never put away wrong.
  expect(() => packLosses({ ...none, failed: [[5000, rec("siding", 0, 1)]] })).toThrow(/packed/);
});
