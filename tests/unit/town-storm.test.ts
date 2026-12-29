/**
 * Spec 24, slice C: a storm over a generated town whose tiles join as it comes and are put away behind it.
 * A small, fast tornado over the small town, so that tiles join and are left within seconds. The ground is one class
 * everywhere: the roughness window has its own test.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { createSim } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { initRapier } from "../../src/sim/structureWorld";
import { TownHome } from "../../src/sim/towns/home";
import { wholeTown } from "../../src/sim/towns/whole";
import type { Building } from "../../src/core/damage/types";
import type { SimConfig, TornadoParams } from "../../src/sim/types";
import { SanityMonitor } from "../harness/sanity";

const SECONDS = 32;
const STORM: Partial<TornadoParams> = { vPeak: 58, rMax: 60, translationSpeed: 25, heading: 20, tUp: 5, tMature: SECONDS, tRope: 10, terrain: "suburban", updraftMax: 32, cloudBase: 450 };

interface Run {
  sim: Sim;
  alarms: string[];
  print: string[];
  tiles: [number, number][];
  /** Tiles there were at each second. */
  joined: number[];
}

/** Everything that a run leaves, to the last bit. */
function printOf(sim: Sim): string[] {
  const w = sim.world;
  return [
    ...w.buildings.map((b) => `home ${b.id} ${b.dod} ${b.peakMph} ${b.deficitIn} ${b.breached}`),
    ...sim.debris.pieces.map((p) => `piece ${p.def.label} ${p.pos.x} ${p.pos.y} ${p.pos.z}`),
    ...sim.debris.settled.map((p) => `settled ${p.def.label} ${p.pos.x} ${p.pos.y} ${p.pos.z}`),
    `aloft ${sim.debris.aloft.length}`,
    ...(w.trees?.states ?? []).map((t, i) => `tree ${i} ${t.dod} ${t.peakWind}`),
    ...(w.poles?.states ?? []).map((p, i) => `pole ${i} ${p.dod} ${p.peak}`),
    ...(w.vehicles?.states ?? []).map((v, i) => `car ${i} ${v.pos.join(" ")} ${v.time}`),
  ];
}

function storm(config: Partial<SimConfig> = {}, during?: (sim: Sim) => void, seconds = SECONDS, params: Partial<TornadoParams> = {}): Run {
  const alarm = new SanityMonitor(() => sim);
  const sim: Sim = createSim({ town: "small:1", heavy: alarm.heavy, lofting: true, multiVortex: true, stormWinds: true, track: "straight", ...config }, 7, { ...STORM, tMature: seconds, ...params });
  const joined: number[] = [];
  while (sim.time < seconds) {
    if (sim.time >= joined.length) joined.push(sim.world.tiles.length);
    during?.(sim);
    sim.advance(1 / 60);
    alarm.step(sim);
  }
  return { sim, alarms: alarm.finish(sim), print: printOf(sim), tiles: sim.world.tiles.map((t) => [t.i, t.j]), joined };
}

/** The first line that differs (a whole list in a failure says nothing). */
const firstDifference = (a: string[], b: string[]): string => {
  const k = a.findIndex((s, i) => s !== b[i]);
  return k < 0 ? (a.length === b.length ? "" : `${a.length} against ${b.length} lines`) : `${a[k]} against ${b[k]}`;
};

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
