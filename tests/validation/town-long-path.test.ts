/**
 * Spec 24, slice C: a path of 15 km through a large city. A small tornado at more than twice the speed of a real fast one, so that it takes about a minute:
 * the way is what is tested here, not the damage. (20 km through a major metro: TOWN-30.)
 */
import { beforeAll, describe, expect, test } from "vitest";
import { DEBRIS } from "../../src/config/debris";
import { initRapier } from "../../src/sim/structureWorld";
import type { TownHome } from "../../src/sim/towns/home";
import { storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";

const SPEED = 55;
/** Its own wind (m/s): with its speed, the strongest wind at the ground stays that of a real EF5, for which the alarm's limit of speed was set. (With 50 it flew
 *  light debris at 163 m/s.) */
const PEAK = 34;
const SECONDS = 275;

describe("a path of 15 km through a large city", () => {
  let run: Run;
  const way: { x: number; z: number }[] = [];
  /** Every 25 s: homes with their parts at hand, those of them in tiles that were put away, tiles there, tiles put away. */
  const seen: { open: number; astray: TownHome[]; tiles: number; left: number }[] = [];
  beforeAll(async () => {
    await initRapier();
    run = storm(
      { town: "large:1", stormWinds: false },
      (sim) => {
        const c = sim.snapshot.tornado.center;
        way.push({ x: c.x, z: c.z });
        if (sim.time < seen.length * 25) return;
        const w = sim.world;
        const open = (a: number, b: number) => (w.buildings.slice(a, b) as TownHome[]).filter((h) => h.open);
        const put = w.tiles.filter((t) => t.left);
        seen.push({ open: open(0, w.buildings.length).length, astray: put.flatMap((t) => open(...t.homes)), tiles: w.tiles.length, left: put.length });
      },
      SECONDS,
      { vPeak: PEAK, rMax: 50, translationSpeed: SPEED },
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
    // The map's edge for debris went with it: 3 km on from where it ends, which is past where the edge was at first.
    const map = (run.sim.debris as unknown as { map: { x0: number; x1: number; z0: number; z1: number } }).map;
    expect(Math.max(Math.abs(b.x), Math.abs(b.z))).toBeGreaterThan(DEBRIS.mapHalf - 3000);
    expect(Math.min(map.x1 - b.x, b.x - map.x0, map.z1 - b.z, b.z - map.z0)).toBeGreaterThanOrEqual(3000);
  });

  test("TOWN-29: what it has passed is put away, so that what is held at hand doesn't grow with the way", () => {
    const late = seen.slice(4);
    expect(late.at(-1)!.tiles).toBeGreaterThan(seen[1]!.tiles * 2);
    expect(late.at(-1)!.left / late.at(-1)!.tiles).toBeGreaterThan(0.5);
    expect(Math.max(...late.map((s) => s.tiles - s.left))).toBeLessThan(60);
    // (How many are open round the storm goes by how densely the city is built there.)
    // In tiles it has left none stays open: a scrap that drifts back over one opens a home or two, until the tile's next turn (6 s).
    expect(Math.max(...seen.map((s) => s.astray.length))).toBeLessThan(10);
    expect(seen.flatMap((s, k) => s.astray.filter((h) => seen[k - 1]?.astray.includes(h)))).toEqual([]);
    console.info(seen.map((s, i) => `${i * 25} s: ${s.open} homes open, ${s.tiles} tiles, ${s.left} left`).join("\n"));
  });
});
