/**
 * Spec 24, slice C: the simulated map goes with the storm (TOWN-28).
 */
import { beforeAll, describe, expect, test } from "vitest";
import { PRESETS } from "../../src/config/presets";
import { TOWN_TILES } from "../../src/config/towns";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import type { RoughnessField } from "../../src/core/terrain/roughness";
import { windAt } from "../../src/core/wind/windField";
import { createSim } from "../../src/sim/loop";
import { initRapier } from "../../src/sim/structureWorld";
import { reachOf } from "../../src/sim/towns/coming";
import type { Laying } from "../../src/sim/towns/laying";
import type { GeneratedId } from "../../src/sim/towns/townId";
import { WholeTown, wholeTown } from "../../src/sim/towns/whole";
import { sumsOfTile, TownWindow } from "../../src/sim/towns/window";
import type { SimConfig } from "../../src/sim/types";
import type { World } from "../../src/sim/world";
import { firstDifference, storm } from "../harness/town-storm";
import type { Run } from "../harness/town-storm";

beforeAll(initRapier);

describe("a map that moves", () => {
  test("TOWN-28: the same run, to the last bit, with the map held still", () => {
    // (Twice as fast as any real storm: from 4 km out to over the small town, by when the map has come along twice.)
    const long = (stillMap: boolean) => storm({ stormWinds: false, stillMap }, undefined, 80, { vPeak: 38, rMax: 40, translationSpeed: 55, tMature: 130 });
    const moved = long(false);
    const still = long(true);
    const edge = (r: Run) => (r.sim.debris as unknown as { map: { x0: number; x1: number } }).map;
    expect(edge(still)).toMatchObject({ x0: -6000, x1: 6000 });
    expect(edge(moved).x1).toBeLessThan(5990);
    expect(edge(moved).x1).toBeGreaterThan(4000);
    expect(moved.sim.debris.settled.length).toBeGreaterThan(100);
    expect(firstDifference(moved.print, still.print)).toBe("");
  });

  test("TOWN-28: its edge waits behind the storm for what is in the air there, and takes away what flies past it ahead", () => {
    const debris = new DebrisField(1);
    const map = (debris as unknown as { map: { x0: number; z0: number; x1: number; z1: number } }).map;
    debris.followStorm(2900, 0);
    expect(map).toEqual({ x0: -6000, z0: -6000, x1: 6000, z1: 6000 });
    const piece = { pos: { x: -5000, y: 900, z: 0 }, resting: false } as Piece;
    debris.aloft.push(piece);
    debris.followStorm(3100, 100);
    expect(map).toEqual({ x0: -6000, z0: -5900, x1: 9100, z1: 6100 });
    debris.followStorm(3200, 100);
    expect(map.x0).toBe(-6000);
    piece.pos.x = -2000;
    debris.followStorm(3300, 100);
    expect(map).toEqual({ x0: -2900, z0: -5900, x1: 9100, z1: 6100 });
  });

  test("TOWN-28: wherever the storm can do damage, the wind is the same as with a roughness window reaching 3 km farther", () => {
    const town = wholeTown("medium:1");
    const bare = { buildings: [], tiles: [], trees: null } as unknown as World;
    const params = PRESETS.find((p) => p.id === "ef4-wedge")!.params;
    const sim = createSim({ buildings: false, multiVortex: true, stormWinds: true, track: "storm" }, 1, { ...params, terrain: "suburban" });
    let worst = 0;
    while (sim.time < 100) sim.advance(1 / 30);
    const s = sim.snapshot.tornado;
    const fieldOf = (fetch: number) => {
      const w = new TownWindow(town, bare, fetch);
      w.follow(s);
      return w.field;
    };
    const [as, wide] = [fieldOf(TOWN_TILES.fetch), fieldOf(TOWN_TILES.fetch + 3000)];
    for (const c of reachOf(s))
      for (let x = c.x - c.r; x <= c.x + c.r; x += 60)
        for (let z = c.z - c.r; z <= c.z + c.r; z += 60) {
          if (Math.hypot(x - c.x, z - c.z) > c.r) continue;
          const [a, b] = [windAt({ x, y: 5, z }, s, as), windAt({ x, y: 5, z }, s, wide)];
          worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / Math.max(1, Math.hypot(b.x, b.y, b.z)));
        }
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThan(0.01);
  });

  test("TOWN-22, TOWN-28: a run is the same, to the last bit, whoever laid out the tiles and the next window's parts, and whenever they were ready", () => {
    const auto = (config: Partial<SimConfig> = {}) => storm(config, undefined, 12, { terrain: "auto", translationSpeed: 30 });
    /** Another thread that answers after a while, now sooner, now later. */
    let given = 0;
    const laying = (id: GeneratedId): Laying => {
      const town = new WholeTown(id);
      const asked: { key: number; wait: number }[] = [];
      return {
        ask: (key) => void (asked.length < 4 && !asked.some((o) => o.key === key) && asked.push({ key, wait: (key * 7) % 23 })),
        take() {
          if (!asked.length || asked[0]!.wait-- > 0) return undefined;
          const { key } = asked.shift()!;
          const [i, j] = [key % town.n, Math.floor(key / town.n)];
          given++;
          return structuredClone({ key, tile: town.tile(i, j), sums: sumsOfTile(town, i, j) });
        },
        dispose() {},
      };
    };
    const a = auto({ laying });
    expect(given).toBeGreaterThan(5);
    // (This run finds most tiles laid out already.)
    const b = auto();
    expect((a.sim.snapshot.terrain as RoughnessField).version).toBeGreaterThan(2);
    expect(firstDifference(a.print, b.print)).toBe("");
  });
});
