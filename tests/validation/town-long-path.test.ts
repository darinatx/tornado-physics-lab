/**
 * Spec 24, slice C: a path of 15 km through a large city. A small tornado at more than twice the speed of a real fast one, so that it takes about a minute:
 * the way is what is tested here, not the damage. (50 km through a major metro: TOWN-30.)
 */
import { beforeAll, describe, expect, test } from "vitest";
import { initRapier } from "../../src/sim/structureWorld";
import type { TownHome } from "../../src/sim/towns/home";
import { storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";

const SPEED = 55;
const SECONDS = 275;

describe("a path of 15 km through a large city", () => {
  let run: Run;
  const way: { x: number; z: number }[] = [];
  /** Every 25 s: homes with their parts at hand, tiles there, tiles put away. */
  const seen: { open: number; tiles: number; left: number }[] = [];
  beforeAll(async () => {
    await initRapier();
    run = storm(
      { town: "large:1", stormWinds: false },
      (sim) => {
        const c = sim.snapshot.tornado.center;
        way.push({ x: c.x, z: c.z });
        if (sim.time < seen.length * 25) return;
        const w = sim.world;
        seen.push({ open: w.buildings.filter((b) => (b as TownHome).open).length, tiles: w.tiles.length, left: w.tiles.filter((t) => t.left).length });
      },
      SECONDS,
      { vPeak: 50, rMax: 50, translationSpeed: SPEED },
    );
  }, 600_000);

  test("TOWN-23, TOWN-28: it goes all the way, damages homes along all of it, and nothing impossible happens", () => {
    const [a, b] = [way[0]!, way.at(-1)!];
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(15_000);
    expect(run.alarms).toEqual([]);
    // (By kilometers along the path: none without a damaged home, but where it isn't at strength yet.)
    const along = new Set(
      run.sim.world.buildings.filter((h) => h.dod > 0).map((h) => Math.floor((((h.x - a.x) * (b.x - a.x) + (h.z - a.z) * (b.z - a.z)) / Math.hypot(b.x - a.x, b.z - a.z)) / 1000)),
    );
    expect(along.size).toBeGreaterThanOrEqual(12);
    const map = (run.sim.debris as unknown as { map: { x0: number; x1: number; z0: number; z1: number } }).map;
    expect(Math.max(Math.abs(map.x1 + map.x0), Math.abs(map.z1 + map.z0)) / 2).toBeGreaterThan(3000);
  });

  test("TOWN-29: what it has passed is put away, so that what is held at hand doesn't grow with the way", () => {
    const late = seen.slice(4);
    expect(late.at(-1)!.tiles).toBeGreaterThan(seen[1]!.tiles * 2);
    expect(late.at(-1)!.left / late.at(-1)!.tiles).toBeGreaterThan(0.5);
    expect(Math.max(...late.map((s) => s.tiles - s.left))).toBeLessThan(60);
    expect(late.at(-1)!.open).toBeLessThan(2 * Math.max(...seen.slice(1, 4).map((s) => s.open)));
    console.info(seen.map((s, i) => `${i * 25} s: ${s.open} homes open, ${s.tiles} tiles, ${s.left} left`).join("\n"));
  });
});
