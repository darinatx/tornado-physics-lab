import { beforeAll, describe, expect, test } from "vitest";
import { GRAVITY } from "../../src/config/atmosphere";
import { BLOCK_TYPE_IDS, BLOCK_TYPES } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { DEBRIS_KINDS } from "../../src/config/debris";
import type { DebrisKind } from "../../src/config/debris";
import { blockGlassThreshold, blockPartsTouched, blockSurfaceAt, clipBlock, resolveBlockImpact, ROOF_PLANE, roofCellUnder } from "../../src/core/blocks/contact";
import { createBlockBuilding, updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockToWorld, randomBlockSpec } from "../../src/core/blocks/layout";
import { uniformWind } from "../../src/core/blocks/passes";
import { blockPartMass, blockPieces, OPEN_JOISTS } from "../../src/core/blocks/pieces";
import { BAY, CELL } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockFailure } from "../../src/core/blocks/types";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import { createRng } from "../../src/sim/rng";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { createSim } from "../../src/sim/loop";
import { mixedTownPlan } from "../../src/sim/mixedTown";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { initRapier } from "../../src/sim/structureWorld";
import { baseState } from "../helpers";

const DT = 1 / 60;
const still = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 0, z: 0 } });
const make = (type: BlockTypeId, seed = 1, yaw = 0) => createBlockBuilding({ ...randomBlockSpec(type, 100_000 + seed, createRng(seed), 0, 0, yaw) });
const targets = (b: BlockBuilding) => ({ near: () => [], blocksNear: () => [b] });

/** Knock out a random share of the building's parts, whole and in the ways they really go. */
function ruin(b: BlockBuilding, share: number, rng: () => number): void {
  b.bays.forEach((w, i) => {
    if (rng() < share) b.bayState[i] = 63;
    else b.bayState[i] = (w.glass && rng() < share ? BAY.glass : 0) | (w.door && rng() < share ? BAY.door : 0) | (rng() < share ? BAY.parapet : 0);
  });
  b.cells.forEach((_, i) => (b.cellState[i] = rng() < share ? CELL.roof | CELL.deck | CELL.cover | CELL.hvac : rng() < share ? CELL.deck | CELL.cover : 0));
  b.crossWalls.forEach((_, i) => (b.crossDown[i] = rng() < share ? 1 : 0));
  b.rev++;
}

/** A point around (or in) the building, and a velocity toward another. */
function shot(b: BlockBuilding, rng: () => number, speed: number): { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number } } {
  const at = (pad: number) => blockToWorld(b, (rng() - 0.5) * (b.width + 2 * pad), 0.5 + rng() * (b.height + 4), (rng() - 0.5) * (b.depth + 2 * pad));
  const a = at(15);
  const c = at(0);
  const d = Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z) || 1;
  return { pos: a, vel: { x: ((c.x - a.x) / d) * speed, y: ((c.y - a.y) / d) * speed, z: ((c.z - a.z) / d) * speed } };
}

describe("Spec 22 — debris and typed buildings", () => {
  beforeAll(() => initRapier());

  test("what a hit meets: wall, glass, door, roof, parapet, a wall between shops, or an opening", () => {
    const b = make("stripMall");
    const w = b.bays.findIndex((x) => x.face === 3);
    const front = -b.depth / 2;
    const at = (x: number, y: number) => clipBlock(b, { x, y, z: front - 5 }, { x, y, z: front + 5 })?.surface;
    const u = b.bays[w]!.u;
    expect(at(u, 1.5)).toEqual({ kind: "glass", index: w });
    expect(at(u, 4)).toEqual({ kind: "wall", index: w });
    expect(at(u, b.height + 0.5)).toEqual({ kind: "parapet", index: w });
    b.bayState[w]! |= BAY.glass;
    // in through the shop window to the back wall
    const back = clipBlock(b, { x: u, y: 1.5, z: front - 1 }, { x: u, y: 1.5, z: -front + 1 });
    expect(back?.surface.kind).toBe("wall");
    expect(back!.local.z).toBeCloseTo(b.depth / 2, 6);
    // from one shop into the next
    const c = b.crossWalls[0]!;
    const across = clipBlock(b, { x: c.x - 2, y: 2, z: 0 }, { x: c.x + 2, y: 2, z: 0 });
    expect(across?.surface).toEqual({ kind: "crossWall", index: 0 });
    b.crossDown[0] = 1;
    expect(clipBlock(b, { x: c.x - 2, y: 2, z: 0 }, { x: c.x + 2, y: 2, z: 0 })).toBeNull();
    // the roof, and a hole in it
    const cell = b.cells[5]!;
    const down = () => clipBlock(b, { x: cell.x, y: b.height + 3, z: cell.z }, { x: cell.x, y: b.height - 1, z: cell.z })?.surface;
    expect(down()).toEqual({ kind: "roof", index: 5 });
    b.cellState[5] = CELL.deck;
    expect(down()).toBeUndefined();
    expect(blockSurfaceAt(b, ROOF_PLANE, { x: cell.x, y: b.height, z: cell.z }).kind).toBe("opening");
    const big = make("warehouse");
    const door = big.bays.findIndex((x) => x.door);
    expect(clipBlock(big, { x: big.bays[door]!.u, y: 2, z: -big.depth }, { x: big.bays[door]!.u, y: 2, z: 0 })?.surface).toEqual({ kind: "door", index: door });
  });

  test("a hit breaks glass by momentum and pushes walls; the next evaluation applies it", () => {
    const b = make("stripMall", 2);
    const i = b.bays.findIndex((w) => w.glass);
    const stud = { label: "2×4", family: "rod" as const, mass: 4.5, dims: [2.4, 0.09, 0.04] as const };
    const v = blockGlassThreshold(b, i, "rod") / stud.mass;
    const rng = createRng(1);
    expect(resolveBlockImpact(b, { kind: "glass", index: i }, stud, v * 0.99, rng).impact!.broke).toBe(false);
    const hit = resolveBlockImpact(b, { kind: "glass", index: i }, stud, v * 1.01, rng);
    expect(hit.response).toBe("through");
    b.impacts.push(hit.impact!);
    const got: BlockFailure[] = [];
    expect(updateBlockBuilding(b, uniformWind(b, 5, 0), 0, 1 / 30, 1, (r) => got.push(r))).toBe(true);
    expect(got.map((r) => [r.part, r.index, r.debris?.label])).toEqual([["glass", i, "2×4"]]);
    expect(b.impacts.length).toBe(0);
    expect(b.lost.glass).toBe(1);
    // 30 t of concrete at 15 m/s takes a block wall down; the same wall stands in the wind alone.
    const j = b.bays.findIndex((w) => w.face === 1);
    updateBlockBuilding(b, uniformWind(b, 5, 0), 0, 1 / 30, 1.1, (r) => got.push(r));
    expect(b.bayState[j]! & BAY.wall).toBe(0);
    b.impacts.push(resolveBlockImpact(b, { kind: "wall", index: j }, { label: "Concrete wall panel", family: "sheet", mass: 29_000, dims: [8, 8.5, 0.18] }, 15, rng).impact!);
    updateBlockBuilding(b, uniformWind(b, 5, 0), 0, 1 / 30, 1.2, (r) => got.push(r));
    expect(b.bayState[j]! & BAY.wall).toBe(BAY.wall);
    expect(got.find((r) => r.part === "wall")!.debris!.mass).toBe(29_000);
  });

  test.each(BLOCK_TYPE_IDS)("BLDG-12: the checker catches a crossing of every standing part of a %s, and only that", (type) => {
    const b = make(type, 3, 0.4);
    const T = BLOCK_TYPES[type];
    let n = 0;
    /** What the checker says of one move between two local points. */
    const said = (from: [number, number, number], to: [number, number, number]) => {
      const mon = new PassThroughMonitor([], [b]);
      const see = (l: [number, number, number], t: number) => mon.observe(t, [{ key: "p", source: "debris", label: "x", pos: blockToWorld(b, ...l) }]);
      see(from, 0);
      see(to, DT);
      n++;
      return mon.summary().examples.length;
    };
    // Straight through a wall bay at height y, `du` along from its middle.
    const through = (i: number, y: number, du = 0) => {
      const w = b.bays[i]!;
      const d = { 0: [1, 0], 1: [0, 1], 2: [-1, 0], 3: [0, -1] }[w.face as 0 | 1 | 2 | 3]!;
      const u = w.u + du;
      const half = w.face % 2 === 0 ? b.width / 2 : b.depth / 2;
      const at = (r: number): [number, number, number] => [d[0]! * r - d[1]! * u, y, d[1]! * r + d[0]! * u];
      return said(at(half + 0.4), at(half - 0.4));
    };
    const y = T.height * 0.9;
    for (let i = 0; i < b.bays.length; i++) {
      expect(through(i, y)).toBe(1);
      // Only its own bay being down lets it by, not the mirrored one.
      const j = b.bays.findIndex((w) => w.face === b.bays[i]!.face && Math.abs(w.u + b.bays[i]!.u) < 1e-6);
      if (j !== i) {
        b.bayState[j] = BAY.wall;
        expect(through(i, y)).toBe(1);
        b.bayState[j] = 0;
      }
      b.bayState[i] = BAY.wall;
      expect(through(i, y)).toBe(0);
      b.bayState[i] = 0;
      const w = b.bays[i]!;
      if (!w.glass && !w.door) continue;
      const half = w.glass ? w.glassArea / T.glass.height / 2 : T.door.width / 2;
      expect(through(i, 1.5)).toBe(1);
      b.bayState[i] = w.glass ? BAY.glass : BAY.door;
      expect(through(i, 1.5)).toBe(0);
      expect(through(i, y)).toBe(1);
      if (half + 0.2 < w.len / 2) expect(through(i, 1.5, half + 0.2)).toBe(1);
      b.bayState[i] = 0;
    }
    b.cells.forEach((c, i) => {
      const drop = () => said([c.x, b.height + 0.4, c.z], [c.x, b.height - 0.4, c.z]);
      expect(drop()).toBe(1);
      b.cellState[i] = CELL.deck;
      expect(drop()).toBe(0);
      b.cellState[i] = 0;
    });
    b.crossWalls.forEach((w, i) => {
      const go = () => said([w.x - 0.4, 2, 0], [w.x + 0.4, 2, 0]);
      expect(go()).toBe(1);
      b.crossDown[i] = 1;
      expect(go()).toBe(0);
      b.crossDown[i] = 0;
    });
    expect(n).toBeGreaterThan(80);
  });

  test.each(BLOCK_TYPE_IDS)("BLDG-12: no light debris passes through a standing part of a %s", (type) => {
    const rng = createRng(11);
    let checked = 0;
    for (let k = 0; k < 6; k++) {
      const b = make(type, k + 1, k * 0.7);
      ruin(b, [0, 0.1, 0.25, 0.5][k % 4]!, rng);
      const f = new DebrisField(k + 1, 400);
      const kinds: DebrisKind[] = ["stud", "osb", "shingle", "glass", "metalSheet", "joist", "block", "insulationBoard", "chunk"];
      for (let i = 0; i < 220; i++) {
        const s = shot(b, rng, 10 + 90 * rng());
        const q = [rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5];
        const n = Math.hypot(...q);
        f.launch(kinds[i % kinds.length]!, s.pos, s.vel, q.map((x) => x / n) as [number, number, number, number], 0);
      }
      const mon = new PassThroughMonitor([], [b]);
      const wind = baseState({ vMax: 60, updraftMax: 10, rMax: 60, center: { x: 0, z: 20 }, velocity: { x: 5, z: 0 } });
      const seen = new Map<Piece, string>();
      for (let i = 0; i < 240; i++) {
        f.step(DT, i < 150 ? wind : still, "open", i % 15 === 0, i * DT, Infinity, targets(b));
        mon.observe(i * DT, f.pieces.filter((p) => !p.hidden).map((p) => ({ key: seen.get(p) ?? (seen.set(p, `p${seen.size}`), seen.get(p)!), source: "debris", label: p.def.label, pos: p.pos })));
      }
      checked += mon.checked;
      expect(mon.summary().examples).toEqual([]);
    }
    expect(checked).toBeGreaterThan(50_000);
  });

  test.each(BLOCK_TYPE_IDS)("BLDG-12: no rigid body passes through a standing part of a %s", (type) => {
    const rng = createRng(12);
    for (let k = 0; k < 3; k++) {
      const b = make(type, k + 1, k * 0.7);
      ruin(b, [0, 0.2, 0.4][k]!, rng);
      const h = new HeavyDebris([], () => [], DT, [b]);
      const ps: Piece[] = [];
      for (let i = 0; i < 40; i++) {
        const s = shot(b, rng, 5 + 45 * rng());
        // Outside to begin with, so none starts inside a wall.
        const out = blockToWorld(b, (rng() < 0.5 ? -1 : 1) * (b.width / 2 + 8), 0, (rng() - 0.5) * b.depth);
        s.pos = { x: out.x, y: 1 + rng() * (b.height + 6), z: out.z };
        const to = blockToWorld(b, (rng() - 0.5) * b.width, rng() * b.height, (rng() - 0.5) * b.depth);
        const d = Math.hypot(to.x - s.pos.x, to.y - s.pos.y, to.z - s.pos.z);
        const v = 5 + 45 * rng();
        s.vel = { x: ((to.x - s.pos.x) / d) * v, y: ((to.y - s.pos.y) / d) * v, z: ((to.z - s.pos.z) / d) * v };
        const kind = (["wallPanel", "roofPanel", "rooftopUnit", "garageDoor", "deckSheet"] as const)[i % 5]!;
        const p = { id: i, kind, def: DEBRIS_KINDS[kind], pos: s.pos, vel: s.vel, q: [0, 0, 0, 1], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: true, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true } as unknown as Piece;
        ps.push(p);
        h.take(p, { id: -1 }, 0);
      }
      const mon = new PassThroughMonitor([], [b]);
      const see = (t: number) => mon.observe(t, ps.filter((p) => !p.hidden).map((p) => ({ key: `${p.id}`, source: "debris", label: p.def.label, pos: p.pos })));
      see(0);
      for (let i = 1; i <= 180; i++) {
        h.step(still, "open", i * DT);
        see(i * DT);
      }
      expect(mon.summary().examples).toEqual([]);
      h.dispose();
    }
  });

  test("the checker: over a parapet's top edge isn't through it, 5 cm lower is", () => {
    const b = make("stripMall");
    const top = b.height + BLOCK_TYPES.stripMall.parapet;
    const past = (y: number) => {
      const mon = new PassThroughMonitor([], [b]);
      for (const [t, x] of [[0, b.width / 2 + 0.5], [1, b.width / 2 - 0.5]] as const) mon.observe(t, [{ key: "p", source: "debris", label: "p", pos: { x, y, z: 1 } }]);
      return mon.summary().examples.length;
    };
    expect([past(top + 0.01), past(top - 0.01), past(top - 0.05), past(b.height + 0.1)]).toEqual([0, 0, 1, 1]);
  });

  test("debris lands and rests on a flat roof, and falls when the roof under it goes", () => {
    const b = make("bigBox");
    const f = new DebrisField(1, 50);
    const c = b.cells.findIndex((x) => x.zone === 2);
    const p = f.launch("block", { x: b.cells[c]!.x, y: b.height + 3, z: b.cells[c]!.z }, { x: 0, y: 0, z: 0 }, [0, 0, 0, 1], 0);
    const near = baseState({ vMax: 1, updraftMax: 0, rMax: 100, center: { x: b.cells[c]!.x, z: b.cells[c]!.z }, velocity: { x: 0, z: 0 } });
    for (let i = 0; i < 180; i++) f.step(DT, near, "open", i % 15 === 0, i * DT, Infinity, targets(b));
    expect(p.resting).toBe(true);
    expect(p.pos.y - b.height).toBeGreaterThan(0);
    expect(p.pos.y - b.height).toBeLessThan(0.25);
    b.cellState[c] = 31;
    f.spawnFromBlock(b, { part: "deck", index: c, time: 3, load: 0, capacity: 0, mph: 0, wind: { x: 0, y: 0, z: 0 }, sign: 1 });
    for (let i = 180; i < 400; i++) f.step(DT, near, "open", i % 15 === 0, i * DT, Infinity, targets(b));
    expect(p.pos.y).toBeLessThan(0.3);
    expect(p.resting).toBe(true);
  });

  test("BLDG-23: a heavy piece left on a roof or against a wall goes when that part does", () => {
    const b = make("bigBox", 2, 0.4);
    const f = new DebrisField(1, 50);
    const took: Piece[] = [];
    f.heavy = { take: (p) => void took.push(p) };
    const c = b.cells.findIndex((x) => x.zone === 2);
    const at = blockToWorld(b, b.cells[c]!.x, b.height + 0.6, b.cells[c]!.z);
    const wall = b.bays.findIndex((w) => w.face === 3 && !w.end);
    const lean = blockToWorld(b, b.bays[wall]!.u, 1, -b.depth / 2 - 0.65);
    const rest = (pos: { x: number; y: number; z: number }) => {
      const p = f.launch("rooftopUnit", pos, { x: 0, y: 0, z: 0 }, [0, Math.sin(b.yaw / 2), 0, Math.cos(b.yaw / 2)], 0);
      Object.assign(p, { rigid: false, resting: true, grounded: true, settleNow: true });
      if (!f.pieces.includes(p)) f.pieces.push(p);
      return p;
    };
    const roofed = rest(at);
    const leaning = rest(lean);
    const clear = rest(blockToWorld(b, 0, 0.6, -b.depth / 2 - 6));
    took.length = 0;
    f.step(DT, still, "open", false, 1, Infinity, targets(b));
    expect(f.settled.filter((p) => [roofed, leaning, clear].includes(p)).length).toBe(3);
    // A part it doesn't touch changes nothing.
    const rec = (part: BlockFailure["part"], index: number): BlockFailure => ({ part, index, time: 3, load: 0, capacity: 0, mph: 0, wind: { x: 0, y: 0, z: 0 }, sign: -1 });
    f.spawnFromBlock(b, rec("trim", wall));
    expect([roofed, leaning, clear].some((p) => p.hidden)).toBe(false);
    const again = () => took.filter((p) => p.def.label === roofed.def.label);
    b.cellState[c] = 31;
    f.spawnFromBlock(b, rec("deck", c));
    expect(roofed.hidden).toBe(true);
    expect(again().map((p) => p.pos)).toEqual([roofed.pos]);
    b.bayState[wall] = 63;
    f.spawnFromBlock(b, rec("wall", wall));
    expect(leaning.hidden).toBe(true);
    expect(again().length).toBe(2);
    expect(clear.hidden).toBeFalsy();
    // The keys: what a box is on or against, by the same numbering as the failures'.
    for (let i = 0; i < b.bays.length; i++) {
      const w = b.bays[i]!;
      const n = [[1, 0], [0, 1], [-1, 0], [0, -1]][w.face]!;
      const t = [[0, 1], [-1, 0], [0, -1], [1, 0]][w.face]!;
      const half = w.face % 2 ? b.depth / 2 : b.width / 2;
      const p = blockToWorld(b, n[0]! * (half + 0.3) + t[0]! * w.u, 2, n[1]! * (half + 0.3) + t[1]! * w.u);
      expect(blockPartsTouched(b, p, { x: 0.3, y: 0.3, z: 0.3 })).toEqual([`w:${i}`]);
    }
    b.cells.forEach((k, i) => k.zone === 2 && expect(blockPartsTouched(b, blockToWorld(b, k.x, b.height + 0.3, k.z), { x: 0.3, y: 0.3, z: 0.3 })).toEqual([`r:${i}`]));
  });

  test("BLDG-23: after a strong pass no rooftop unit is left hanging in the air", () => {
    const at = mixedTownPlan(1).blocks.find((b) => b.type === "bigBox")!;
    const sim = createSim({ town: "mixed", trees: false, area: { x: at.x, z: at.z, radius: 200 }, start: { x: at.x - 260, z: at.z + 230 } }, 1, { vPeak: 80, rMax: 200, heading: 0, translationSpeed: 15, tUp: 0.5, tMature: 900 });
    for (let i = 0; i < 225; i++) sim.advance(0.2);
    const units = [...sim.debris.settled, ...sim.debris.pieces.filter((p) => p.resting)].filter((p) => !p.hidden && p.kind === "rooftopUnit");
    expect(units.length).toBeGreaterThan(10);
    const high = units.filter((p) => p.pos.y > 2.5 && !sim.world.blocks.some((b) => roofCellUnder(b, p.pos) >= 0));
    expect(high.map((p) => p.pos.y)).toEqual([]);
  });

  test.each(BLOCK_TYPE_IDS)("BLDG-13: a failed %s part's debris has its mass; the whole building's, its dead loads'", (type) => {
    const b = make(type, 3);
    const t = BLOCK_TYPES[type];
    const f = new DebrisField(1);
    f.heavy = { take: () => {} };
    let want = 0;
    let n = 0;
    const plan = (part: BlockFailure["part"], index: number) => {
      const before = f.massSpawned;
      const m = blockPartMass(b, part, index);
      f.spawnFromBlock(b, { part, index, time: 0, load: 3000, capacity: 1000, mph: 150, wind: { x: 60, y: 0, z: 20 }, sign: index % 2 ? 1 : -1 });
      expect(f.massSpawned - before, `${part} ${index}`).toBeCloseTo(m, 6);
      want += m;
      n++;
    };
    const lost = { ...b.lost };
    const got: BlockFailure[] = [];
    // 200 m/s takes everything down, each part once.
    for (let i = 0; i < 40; i++) updateBlockBuilding(b, uniformWind(b, 200, 0.3 + i * 0.4), 0, 1, i, (r) => got.push(r));
    for (const r of got) plan(r.part, r.index);
    expect(Object.values(lost).every((x) => x === 0)).toBe(true);
    expect(b.cellState.every((s) => (s & CELL.roof) !== 0) && b.bayState.every((s) => (s & BAY.wall) !== 0)).toBe(true);
    expect(n).toBe(Object.values(b.lost).reduce((x, y) => x + y, 0));
    const area = b.width * b.depth;
    const walls = b.bays.reduce((a, w) => a + (t.wallWeight / GRAVITY) * (w.area - w.glassArea - w.doorArea) + 15 * w.glassArea + 17 * w.doorArea + 4 * w.len + (t.parapetWeight / GRAVITY) * t.parapet * w.len + (w.canopy ? 35 * t.canopy * w.len : 0), 0);
    const cross = b.crossWalls.length * (t.wallWeight / GRAVITY) * b.depth * b.height;
    const units = b.cells.reduce((a, c) => a + c.hvacMass, 0);
    expect(want / ((t.roofDead / GRAVITY) * area + walls + cross + units)).toBeCloseTo(1, 3);
    expect(f.massBySource.get(b.id)).toBeCloseTo(want, 3);
  });

  test.each(BLOCK_TYPE_IDS)("BLDG-24: what comes off a %s keeps the size it had", (type) => {
    const t = BLOCK_TYPES[type];
    const metal = t.family === "metal";
    const b = make(type, 3);
    const cell = (b.width / b.nx) * (b.depth / b.nz);
    const pieces = (part: BlockFailure["part"], index: number, more: Partial<BlockFailure> = {}) =>
      blockPieces(b, { part, index, time: 0, load: 3000, capacity: 1000, mph: 150, wind: { x: 60, y: 0, z: 20 }, sign: 1, ...more }, createRng(5));
    const area = (ps: ReturnType<typeof pieces>) => ps.reduce((a, p) => a + p.def.dims[0] * p.def.dims[1], 0);
    const mass = (ps: ReturnType<typeof pieces>) => ps.reduce((a, p) => a + p.def.mass * p.represents, 0);
    const whole = (ps: ReturnType<typeof pieces>, lost: number) => {
      expect(ps.every((p) => p.represents === 1)).toBe(true);
      expect(area(ps) / lost).toBeGreaterThan(0.9);
      expect(area(ps) / lost).toBeLessThanOrEqual(1);
    };
    const deck = metal ? "panel" : "deck";
    const roof = metal ? "purlin" : "roof";
    const at = metal ? b.bays.length : 0;
    whole(pieces(deck, at), cell);
    b.bays.forEach((w, i) => {
      if (metal) whole(pieces("panel", i), w.area);
      else if (!w.glass && !w.door) whole(pieces("wall", i), w.area);
      if (t.parapet > 0) whole(pieces("parapet", i), w.len * t.parapet);
    });
    // With its deck on, a roof cell goes as sections holding all of it; the deck's and covering's own
    // records release nothing more.
    const takes: BlockFailure["part"][] = metal ? ["panel"] : ["cover", "deck"];
    const sections = pieces(roof, 0, { takes });
    whole(sections, cell);
    expect(sections.every((p) => p.kind === "roofPanel")).toBe(true);
    for (const part of takes) expect(pieces(part, part === "panel" ? at : 0, { with: roof })).toEqual([]);
    expect(mass(sections)).toBeCloseTo(blockPartMass(b, roof, 0) + takes.reduce((m, x) => m + blockPartMass(b, x, x === "panel" ? at : 0), 0), 6);
    // Bare, as the joists drawn standing.
    const bare = pieces(roof, 0);
    expect(bare.map((p) => p.kind)).toEqual(Array(OPEN_JOISTS).fill("joist"));
    for (const p of bare) expect(p.def.dims[0]).toBeCloseTo(metal ? b.width / b.nx : b.depth / b.nz, 6);
    if (metal) {
      const f = pieces("frame", 1);
      expect(f.every((p) => p.represents === 1)).toBe(true);
      expect(f.reduce((l, p) => l + p.def.dims[0], 0) / (b.depth + 2 * b.height)).toBeGreaterThan(0.9);
    }

    // Torn down whole, it releases its roof once: every cell as sections, sheets or bare joists.
    let got = 0;
    for (let i = 0; i < 40; i++)
      updateBlockBuilding(b, uniformWind(b, 200, 0.3 + i * 0.4), 0, 1, i, (r) => {
        const own = r.part === roof || r.part === "deck" || (r.part === "panel" && r.index >= b.bays.length);
        if (own) got += area(blockPieces(b, r, createRng(6)).filter((p) => p.kind !== "joist"));
      });
    expect(b.cellState.every((s) => (s & CELL.roof) !== 0)).toBe(true);
    expect(got / (b.width * b.depth)).toBeGreaterThan(0.9);
    expect(got / (b.width * b.depth)).toBeLessThanOrEqual(1);
  });

  test("BLDG-12, BLDG-13: a tornado takes a strip mall apart in the town: nothing passes through, and the mass ledger balances", () => {
    const at = mixedTownPlan(1).blocks.find((b) => b.type === "stripMall")!;
    const sim = createSim({ town: "mixed", trees: false, area: { x: at.x, z: at.z, radius: 110 }, start: { x: at.x - 170, z: at.z } }, 1, { vPeak: 85, rMax: 90, heading: 0, translationSpeed: 25, tUp: 0.5 });
    const mon = new PassThroughMonitor(sim.world.buildings, sim.world.blocks);
    const ids = new Map<Piece, string>();
    sim.observe({
      debrisStep: () =>
        mon.observe(sim.time, sim.debris.pieces.filter((p) => !p.hidden).map((p) => ({ key: ids.get(p) ?? (ids.set(p, `p${ids.size}`), ids.get(p)!), source: "debris", label: p.def.label, pos: p.pos, from: p.sourceId }))),
    });
    for (let i = 0; i < 60; i++) sim.advance(0.2);
    const b = sim.world.blocks.find((x) => x.id === at.id)!;
    expect(b.dod).toBeGreaterThanOrEqual(5);
    expect(mon.checked).toBeGreaterThan(20_000);
    expect(mon.summary().examples).toEqual([]);
    const D = sim.debris;
    // A piece stuck in a wall isn't hidden; a hidden one has moved on as another piece.
    const live = (list: readonly Piece[]) => list.filter((p) => !p.hidden).reduce((m, p) => m + p.def.mass * p.represents, 0);
    const held = live(D.pieces) + live(D.settled);
    expect((held + D.massLofted + D.massLeftMap + D.massSkipped + D.massSwept) / D.massSpawned).toBeCloseTo(1, 6);
    expect(D.massBySource.get(b.id)).toBeGreaterThan(20_000);
  });
});
