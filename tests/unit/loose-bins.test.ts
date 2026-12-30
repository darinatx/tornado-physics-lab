/**
 * Spec 25 — a grain bin that has gone over, against everything it can meet (FARM-06): the ground of a generated town, buildings, another bin, a silo, a slab, a tree, a pole and vehicles.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { BLOCK_CAPACITY } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { insideBlock } from "../../src/core/blocks/contact";
import { createBlockBuilding, foldLoose } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import { isBin, looseBody } from "../../src/core/blocks/round";
import { CELL_GONE } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockSpec } from "../../src/core/blocks/types";
import { VEHICLES } from "../../src/config/vehicles";
import type { Building } from "../../src/core/damage/types";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import type { TornadoState } from "../../src/core/wind/types";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { LooseBins } from "../../src/sim/looseBins";
import { PoleStand } from "../../src/sim/poles";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { createRng } from "../../src/sim/rng";
import { initRapier } from "../../src/sim/structureWorld";
import type { VehicleSpec } from "../../src/sim/vehicles";
import { baseState } from "../helpers";
import { exactHouse } from "../houseHelpers";

const DT = 1 / 60;
type Vec = { x: number; y: number; z: number };
/** A steady wind blowing toward +x (m/s at 10 m), the same everywhere. */
const air = (ms: number, dirDeg = 0): TornadoState => baseState({ vMax: 1, updraftMax: 0, rMax: 1e6, center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, tunnel: { u10: ms, dirDeg, w: 0, deficit: 0 } });
const make = (type: BlockTypeId, x: number, z: number, o: Partial<BlockSpec> = {}, seed = 1): BlockBuilding => createBlockBuilding({ ...randomBlockSpec(type, 200_000 + Math.round(x * 100 + z), createRng(seed), x, z, 0.3), ...(type.endsWith("Bin") ? { fill: 0 } : {}), ...o }, BLOCK_CAPACITY[type]);
/** A generated town's roads, with none here: its ground is the one in overlapping boxes. */
const COUNTRY = { netAt: () => null } as never;

const turned = (q: readonly number[], v: Vec): Vec => {
  const [x, y, z, w] = q as [number, number, number, number];
  const t = { x: 2 * (y * v.z - z * v.y), y: 2 * (z * v.x - x * v.z), z: 2 * (x * v.y - y * v.x) };
  return { x: v.x + w * t.x + (y * t.z - z * t.y), y: v.y + w * t.y + (z * t.x - x * t.z), z: v.z + w * t.z + (x * t.y - y * t.x) };
};
/** The body's corners in the world. */
const corners = (p: Piece): Vec[] => {
  const h = p.def.shape!.hull;
  return Array.from({ length: h.length / 3 }, (_, i) => {
    const v = turned(p.q, { x: h[3 * i]!, y: h[3 * i + 1]!, z: h[3 * i + 2]! });
    return { x: p.pos.x + v.x, y: p.pos.y + v.y, z: p.pos.z + v.z };
  });
};
const speed = (p: Piece) => Math.hypot(p.vel.x, p.vel.y, p.vel.z);

const push = (h: HeavyDebris, v: Vec, i = 0): void => (h as unknown as { bodies: { body: { setLinvel(v: Vec, w: boolean): void } }[] }).bodies[i]!.body.setLinvel(v, true);

interface Run {
  bins: Piece[];
  h: HeavyDebris;
  /** Fastest any got (m/s), highest its lowest corner got and the deepest any corner was in the ground (m). */
  top: number;
  high: number;
  deep: number;
  /** Most of one's corners at a time inside a standing building by more than 0.3 m. */
  inside: number;
  crossed: readonly unknown[];
  t: number;
}

/** Lets `bins` go in the wind for so many seconds, among `blocks` and `houses`. */
function roll(bins: BlockBuilding[], wind: (t: number) => TornadoState, seconds: number, o: { blocks?: BlockBuilding[]; houses?: Building[]; vehicles?: VehicleSpec[]; country?: boolean; each?: (t: number, h: HeavyDebris, f: DebrisField) => void; start?: (p: Piece[], h: HeavyDebris) => void } = {}): Run {
  const blocks = [...(o.blocks ?? []), ...bins];
  const h = new HeavyDebris(o.houses ?? [], () => o.houses ?? [], DT, blocks, { specs: o.vehicles ?? [], paving: o.country ? COUNTRY : null });
  const f = new DebrisField(1, 500);
  f.heavy = h;
  for (const b of bins) {
    b.rolledAt = 0;
    b.lost.roll = 1;
    b.rev++;
    const w = wind(0).tunnel!;
    const a = (w.dirDeg * Math.PI) / 180;
    f.spawnFromBlock(b, { part: "roll", index: 0, time: 0, load: 1, capacity: 1, mph: 90, wind: { x: w.u10 * Math.cos(a), y: 0, z: -w.u10 * Math.sin(a) }, sign: 1 });
  }
  const ps = bins.map((b) => f.unitBody(b.id)!);
  o.start?.(ps, h);
  const mon = new PassThroughMonitor(o.houses ?? [], blocks);
  const out: Run = { bins: ps, h, top: 0, high: 0, deep: 0, inside: 0, crossed: [], t: 0 };
  for (let i = 1; i <= Math.round(seconds / DT); i++) {
    out.t = i * DT;
    h.step(wind(out.t), "open", out.t);
    o.each?.(out.t, h, f);
    mon.observe(out.t, ps.filter((p) => !p.hidden).map((p) => ({ key: `${p.id}`, source: "debris", label: "bin", pos: p.pos })));
    for (const p of ps) {
      out.top = Math.max(out.top, speed(p));
      const cs = corners(p);
      const low = Math.min(...cs.map((c) => c.y));
      out.high = Math.max(out.high, low);
      out.deep = Math.max(out.deep, -low);
      for (const b of o.blocks ?? []) {
        if (Math.hypot(b.x - p.pos.x, b.z - p.pos.z) > 40) continue;
        const n = cs.filter((c) => insideBlock(b, c) && insideBlock(b, { x: c.x + 0.3 * Math.sign(c.x - b.x), y: c.y, z: c.z }) && insideBlock(b, { x: c.x - 0.3, y: c.y, z: c.z }) && insideBlock(b, { x: c.x, y: c.y + 0.3, z: c.z }) && insideBlock(b, { x: c.x, y: c.y, z: c.z + 0.3 }) && insideBlock(b, { x: c.x, y: c.y, z: c.z - 0.3 })).length;
        out.inside = Math.max(out.inside, n);
      }
    }
  }
  out.crossed = mon.summary().examples;
  return out;
}

describe("Spec 25 — a loose grain bin", () => {
  beforeAll(() => initRapier());

  test("FARM-06: it rolls over a generated town's ground, across its boxes' overlaps too, never faster than the wind, into the ground or up off it, and stops when the wind drops", () => {
    const far: number[] = [];
    // In the middle, along the overlaps at 8 and 10 km, and across where they start and end.
    const places = [[0, 0], [7985, 0], [7995, 300], [9985, 600], [-8015, 900], [-10_010, 1200], [2000, 7990], [2300, 9990], [8000, 8000], [10_000, -10_000]] as const;
    const bins = places.map(([x, z], i) => make(i % 3 ? "farmBin" : "commercialBin", x, z, { unbolted: i % 4 === 1 || undefined }, i + 1));
    for (let i = 0; i < 10; i++) bins[i]!.dent = i % 2 ? (3 * i) % 16 : -1;
    const wind = (t: number) => air(t < 8 ? 42 : 0, t < 8 ? 20 * Math.sin(t) : 0);
    const r = roll(bins, wind, 40, { country: true });
    r.bins.forEach((p, i) => far.push(Math.hypot(p.pos.x - places[i]![0], p.pos.z - places[i]![1])));
    expect(r.top).toBeLessThan(42);
    expect(r.deep).toBeLessThan(0.1);
    expect(r.high).toBeLessThan(6);
    expect(Math.max(...far)).toBeGreaterThan(30);
    expect(Math.max(...far)).toBeLessThan(600);
    for (const p of r.bins) expect(speed(p)).toBeLessThan(0.5);
    r.h.dispose();
  });

  test("FARM-07: its thin wall takes up what its rolling and its knocks cost, and folds when it has had enough: within 200 m on the open field, at once against a silo, and never where it lies still", () => {
    const go = (wind: (t: number) => TornadoState, o: Parameters<typeof roll>[3] = {}, seed = 1) => {
      const b = make("farmBin", 0, 0, { unbolted: true }, seed);
      const loose = new LooseBins();
      const at: { far: number; t: number; worn: number }[] = [];
      const r = roll([b], wind, 40, {
        ...o,
        each: (t, h, f) => {
          const p = f.unitBody(b.id)!;
          if (t < 1.5 / 60) loose.add(b, p);
          loose.step(DT, (_, worn) => {
            at.push({ far: Math.hypot(p.pos.x, p.pos.z), t, worn });
            foldLoose(b, worn, p.vel, t, (rec) => f.spawnFromBlock(b, rec));
          });
        },
      });
      r.h.dispose();
      return { b, at, r };
    };
    for (const seed of [1, 2, 3]) {
      const { b, at } = go(() => air(32), {}, seed);
      expect(at.length).toBe(1);
      expect(at[0]!.far).toBeGreaterThan(20);
      expect(at[0]!.far).toBeLessThan(200);
      expect(b.lost.wreck).toBe(1);
      expect(b.log.find((l) => l.part === "wreck")!.count).toBe(1);
    }
    const silo = make("towerSilo", 40, 0);
    const { at } = go((t) => air(t < 2 ? 45 : 0), { blocks: [silo], start: (_, h) => push(h, { x: 25, y: 0, z: 0 }) });
    expect(at.length).toBe(1);
    expect(at[0]!.far).toBeLessThan(45);
    const still = go(() => air(5));
    expect(still.at).toEqual([]);
    expect(still.b.lost.wreck).toBe(0);
  });

  test.each(["barn", "machineShed", "bigBox", "singleWide", "towerSilo", "farmBin", "commercialBin"] as const)("FARM-06: blown at a standing %s it stops or goes round, and never through", (type) => {
    for (const seed of [1, 2, 3]) {
      const size = make(type, 0, 0, {}, seed);
      const other = make(type, 10 + Math.hypot(size.width, size.depth) / 2, 0, { fill: type === "towerSilo" ? 0.5 : 0.95 }, seed);
      const bin = make("farmBin", 0, 2 - seed, {}, seed);
      if (seed === 2) bin.dent = 0;
      const r = roll([bin], () => air(45), 5, { blocks: [other], start: (_, h) => push(h, { x: 14, y: 0, z: 0 }) });
      expect(r.crossed).toEqual([]);
      expect(r.inside).toBe(0);
      const hits = r.h.hits;
      expect(hits.some((k) => Math.abs(k.mass - r.bins[0]!.def.mass) < 1)).toBe(true);
      r.h.dispose();
    }
  });

  test("FARM-06: blown at a house it hits it with its momentum and never passes through", () => {
    for (const v of [8, 16]) {
      const house = Object.assign(exactHouse(), { x: 24, z: 0 }) as Building;
      const r = roll([make("farmBin", 0, 0)], () => air(45), 5, { houses: [house], start: (_, h) => push(h, { x: v, y: 0, z: 0 }) });
      expect(r.crossed).toEqual([]);
      expect(r.h.hits.some((k) => k.house === 0 && k.vn > 0.3 * v)).toBe(true);
      r.h.dispose();
    }
  });

  test("FARM-06: two loose ones shove each other and neither goes into the other; a row of them neither", () => {
    const row = [0, 1, 2, 3].map((i) => make("farmBin", 0, 0, { x: 7.5 * i, width: 6, depth: 6, wall: 5.36, id: 300_000 + i, yaw: 0 }));
    const r = roll(row, () => air(45), 6);
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const [p, q] = [r.bins[i]!, r.bins[j]!];
        expect(Math.hypot(p.pos.x - q.pos.x, p.pos.y - q.pos.y, p.pos.z - q.pos.z)).toBeGreaterThan(4);
      }
    expect(r.top).toBeLessThan(45);
    expect(r.deep).toBeLessThan(0.1);
    expect(isBin(row[0]!)).toBe(true);
    r.h.dispose();
  });

  const car = (id: number, x: number, z: number): VehicleSpec => ({ id, kind: "sedan", place: "stall", x, z, y: 0, yaw: Math.PI / 2, color: 0, grip: 1, mass: VEHICLES.sedan.mass, surface: "grass" }) as unknown as VehicleSpec;

  test("FARM-06: it shoves a parked car along and never rolls through it", () => {
    let [near, moved] = [Infinity, 0];
    const r = roll([make("farmBin", 0, 0, { width: 6, depth: 6, wall: 5.36 })], () => air(45), 6, {
      vehicles: [car(0, 12, 0)],
      start: (_, h) => push(h, { x: 16, y: 0, z: 0 }),
      each: (_, h, f) => {
        const v = (h as unknown as { bodies: { vehicle?: object; p: Piece }[] }).bodies.find((b) => b.vehicle)?.p.pos ?? h.parked!.pos[0]!;
        const p = f.unitBody(200_000)!.pos;
        near = Math.min(near, Math.hypot(v.x - p.x, v.y - p.y, v.z - p.z));
        moved = v.x - 12;
      },
    });
    expect(moved).toBeGreaterThan(0.5);
    // (Its middle stays outside the bin's own circle.)
    expect(near).toBeGreaterThan(2.5);
    expect(r.top).toBeLessThan(40);
    r.h.dispose();
  });

  test("FARM-06: it rolls over a bare slab's edge and off again", () => {
    const slab = Object.assign(exactHouse(), { x: 20, z: 0 }) as Building;
    slab.sweep.failed = {} as never;
    slab.rev++;
    const r = roll([make("farmBin", 0, 0)], () => air(45), 6, { houses: [slab], start: (_, h) => push(h, { x: 12, y: 0, z: 0 }) });
    expect(r.bins[0]!.pos.x).toBeGreaterThan(30);
    expect(r.top).toBeLessThan(45);
    expect(r.deep).toBeLessThan(0.1);
    r.h.dispose();
  });

  test("FARM-06: a tree lying in its way holds it up or is rolled over, and neither is flung", () => {
    let fastest = 0;
    let tree: Piece | null = null;
    const r = roll([make("farmBin", 0, 0)], () => air(40), 6, {
      start: (_, h) => {
        push(h, { x: 12, y: 0, z: 0 });
        // A whole one, root plate and crown, lying across its way on its hinge.
        const body = { tree: 0, stemLen: 11, stemDia: 0.4, stemMass: 900, crownFrom: 5, crownLen: 6, crownWidth: 5, crownMass: 300, crownCda: 6, pine: false, hinge: { at: { x: 14, y: 0, z: 6 }, axis: { x: -1, y: 0, z: 0 } } };
        tree = { id: 9e6, kind: "treeTop", def: { mass: 1200, area: 1, dims: [11, 0.4, 0.4] }, tree: body, pos: { x: 14, y: 0.6, z: 0.5 }, q: [0, Math.SQRT1_2, 0, Math.SQRT1_2], vel: { x: 0, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 }, restedAt: Infinity, resting: false, grounded: false, rigid: true, represents: 1 } as unknown as Piece;
        h.take(tree, { id: -1 }, 0);
      },
      each: () => (fastest = Math.max(fastest, speed(tree!))),
    });
    expect(fastest).toBeLessThan(20);
    expect(r.top).toBeLessThan(40);
    expect(r.deep).toBeLessThan(0.1);
    r.h.dispose();
  });

  test("FARM-06: rolled into a power line it brings poles down by the wires it reaches; a low one rolls under them", () => {
    const stand = () => new PoleStand(Array.from({ length: 6 }, (_, i) => ({ id: i, line: 0, k: i, x: i * 42.5, z: 0, cls: 5, ground: 0.819, top: 0.483, age: 0, decayed: 0, wood: 85_000, tie: 1e9, crossArm: 1e9, soil: 1e9 }) as never));
    const hit = (wall: number, D: number): number => {
      const s = stand();
      const b = make("farmBin", 0, 0, { width: D, depth: D, wall });
      const body = looseBody(b);
      let t = 0;
      const blow = (seconds: number) => { for (const end = t + seconds; t < end; ) s.update(air(42, -90), "open", (t += 1 / 30)); };
      blow(1);
      expect(s.states.every((p) => p.dod < 4)).toBe(true);
      // Upright as it slides, its middle at half its height.
      s.pieceFlies({ x: 105, y: wall / 2, z: -0.2 }, { x: 105, y: wall / 2, z: 0.2 }, body.dims[1], body.mass, 14, t);
      blow(0.5);
      return s.states.filter((p) => p.dod >= 4).length;
    };
    expect(hit(4.3, 5)).toBe(0);
    expect(hit(8.5, 8)).toBeGreaterThan(0);
  });
});

describe("Spec 25 — debris and a barn without a floor", () => {
  beforeAll(() => initRapier());

  test("BLDG-12: light and heavy pieces dropped into a roofless barn come to rest on the ground in it, and none leaves through a wall", () => {
    for (const type of ["barn", "machineShed"] as const) {
      const b = make(type, 0, 0, { yaw: 0 }, 3);
      b.cellState.fill(CELL_GONE);
      b.rev++;
      const h = new HeavyDebris([], () => [], DT, [b]);
      const f = new DebrisField(1, 500);
      f.heavy = h;
      const near = { near: () => [], blocksNear: () => [b] };
      const rng = createRng(3);
      const ps: Piece[] = [];
      for (let i = 0; i < 24; i++) {
        const at = { x: (rng() - 0.5) * (b.width - 4), y: b.height + 2 + 6 * rng(), z: (rng() - 0.5) * (b.depth - 4) };
        ps.push(f.launch((["block", "deckSheet", "wallPanel"] as const)[i % 3]!, at, { x: 6 * (rng() - 0.5), y: 0, z: 6 * (rng() - 0.5) }, [0, 0, 0, 1], 0));
      }
      const mon = new PassThroughMonitor([], [b]);
      const still = air(1);
      for (let i = 1; i <= 360; i++) {
        h.step(still, "open", i * DT);
        f.step(DT, still, "open", i % 15 === 0, i * DT, Infinity, near);
        mon.observe(i * DT, ps.filter((p) => !p.hidden).map((p) => ({ key: `${p.id}`, source: "debris", label: p.def.label, pos: p.pos })));
      }
      expect(mon.summary().examples).toEqual([]);
      for (const p of ps) {
        expect(insideBlock(b, p.pos)).toBe(true);
        expect(p.pos.y).toBeGreaterThan(-0.05);
        expect(p.pos.y).toBeLessThan(2.6);
      }
      h.dispose();
    }
  });

  test("FARM-06: long light pieces blown between two bins of a row are never set off one of them into the other", () => {
    const seen: unknown[] = [];
    let hits = 0;
    for (const seed of [1, 2, 3, 4]) {
      const bins = [make("farmBin", 0, 0, { width: 5.8, depth: 5.8, wall: 6.7, fill: 0, yaw: 1.57 }), make("farmBin", 0, 7, { width: 5.8, depth: 5.8, wall: 6.7, fill: 0, yaw: 1.57 })];
      for (const b of bins) (b.cellState.fill(CELL_GONE), b.rev++);
      const f = new DebrisField(seed, 500);
      const near = { near: () => [], blocksNear: () => bins };
      const rng = createRng(seed);
      const ps: Piece[] = [];
      const mon = new PassThroughMonitor([], bins);
      for (let i = 1; i <= 360; i++) {
        const t = i * DT;
        if (i % 3 === 0 && i < 240) ps.push(f.launch((["fencePanel", "flashing", "siding"] as const)[(i / 3) % 3]!, { x: -9 - 4 * rng(), y: 2 + 5 * rng(), z: 1 + 5 * rng() }, { x: 25, y: 0, z: 8 * (rng() - 0.5) }, [0, 0, 0, 1], t));
        f.step(DT, air(45, 40 * Math.sin(3 * t)), "open", i % 15 === 0, t, Infinity, near);
        mon.observe(t, ps.filter((p) => !p.hidden && !p.resting).map((p) => ({ key: `${p.id}`, source: "debris", label: p.def.label, pos: p.pos })));
      }
      hits += f.stats.pressed + f.stats.impacts;
      seen.push(...mon.summary().examples);
    }
    expect(hits).toBeGreaterThan(100);
    expect(seen).toEqual([]);
  });

  test("FARM-01, BLDG-12: a barn built against another shares its wall: nothing gets between them, and a loose bin hits the pair", () => {
    const one = make("barn", 26, 0, { yaw: 0 }, 3);
    const two = make("machineShed", 26, 0, { yaw: 0 }, 4);
    Object.assign(two, { z: one.z + (one.depth + two.depth) / 2 + 0.05 });
    const r = roll([make("farmBin", 0, 4)], () => air(45), 5, { blocks: [one, two], start: (_, h) => push(h, { x: 14, y: 0, z: 6 }) });
    expect(r.crossed).toEqual([]);
    expect(r.inside).toBe(0);
    r.h.dispose();
  });
});
