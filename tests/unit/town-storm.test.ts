/**
 * Spec 24, slice C: a storm over a generated town whose tiles join as it comes and are put away behind it.
 * The map that moves has a file of its own (town-map.test.ts).
 */
import { beforeAll, describe, expect, test } from "vitest";
import { createSim } from "../../src/sim/loop";
import { initRapier } from "../../src/sim/structureWorld";
import { TownHome } from "../../src/sim/towns/home";
import { wholeTown } from "../../src/sim/towns/whole";
import type { Building } from "../../src/core/damage/types";
import { firstDifference, STORM, storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";

let asItComes: Run;
beforeAll(async () => {
  await initRapier();
  asItComes = storm();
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
    const run = storm(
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
    );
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
});
