import { beforeAll, describe, expect, test } from "vitest";
import { GRAVITY } from "../../src/config/atmosphere";
import { BLOCK_MASS, BLOCK_TYPE_IDS, BLOCK_TYPES } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { DEBRIS, DEBRIS_KINDS, HEAVY, sheet } from "../../src/config/debris";
import type { DebrisKind } from "../../src/config/debris";
import { bayOpening, blockGlassThreshold, blockPartsTouched, blockSurfaceAt, clipBlock, insideBlock, resolveBlockImpact, ROOF_PLANE, floorCellUnder } from "../../src/core/blocks/contact";
import { createBlockBuilding, createBlocks, updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockToWorld, randomBlockSpec, roofY, worldToBlock } from "../../src/core/blocks/layout";
import { uniformWind } from "../../src/core/blocks/passes";
import { FLOOR_T } from "../../src/core/blocks/contact";
import { blockPartMass, blockPieces, OPEN_JOISTS } from "../../src/core/blocks/pieces";
import { unitBox, unitWeight, unitWeights } from "../../src/core/blocks/unit";
import { BAY, BAY_GONE, CELL, CELL_GONE } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockFailure } from "../../src/core/blocks/types";
import { DebrisField } from "../../src/core/debris/field";
import { touchesPiece } from "../../src/core/impact/contact";
import { windAt } from "../../src/core/wind/windField";
import { supportHeight } from "../../src/core/debris/piece";
import type { Piece } from "../../src/core/debris/piece";
import { createRng } from "../../src/sim/rng";
import { LagShifts } from "../../src/sim/heavyBackend";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { createSim } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { mixedTownPlan } from "../../src/sim/mixedTown";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { initRapier } from "../../src/sim/structureWorld";
import { baseState } from "../helpers";
import { hanging } from "../harness/sanity";
import { exactHouse } from "../houseHelpers";

const DT = 1 / 60;
type Vec = { x: number; y: number; z: number };
const still = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 0, z: 0 } });
const make = (type: BlockTypeId, seed = 1, yaw = 0) => createBlockBuilding({ ...randomBlockSpec(type, 100_000 + seed, createRng(seed), 0, 0, yaw) });
const targets = (b: BlockBuilding) => ({ near: () => [], blocksNear: () => [b] });

/** Knock out a random share of the building's parts, whole and in the ways they really go. */
function ruin(b: BlockBuilding, share: number, rng: () => number): void {
  b.bays.forEach((w, i) => {
    if (rng() < share) b.bayState[i] = BAY_GONE;
    else b.bayState[i] = (w.glass && rng() < share ? BAY.glass : 0) | (w.door && rng() < share ? BAY.door : 0) | (rng() < share ? BAY.parapet : 0);
  });
  // (A framed building's floors never go: BLDG-18.)
  const stays = (i: number) => BLOCK_TYPES[b.type].family === "framed" && b.cells[i]!.story > 0;
  b.cells.forEach((_, i) => (b.cellState[i] = stays(i) ? 0 : rng() < share ? CELL.roof | CELL.deck | CELL.cover | CELL.hvac : rng() < share ? CELL.deck | CELL.cover : 0));
  b.crossWalls.forEach((_, i) => (b.crossDown[i] = rng() < share ? 1 : 0));
  if (BLOCK_TYPES[b.type].spire) b.spireDown = rng() < share;
  b.rev++;
}

/** A point around (or in) the building, and a velocity toward another. */
function shot(b: BlockBuilding, rng: () => number, speed: number): { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number } } {
  const at = (pad: number) => blockToWorld(b, (rng() - 0.5) * (b.width + 2 * pad), 0.5 + rng() * (b.top + 4), (rng() - 0.5) * (b.depth + 2 * pad));
  // (Never starting inside a floor's own thickness.)
  const inFloor = (p: { y: number }) => Array.from({ length: b.stories - 1 }, (_, k) => p.y - (k + 1) * b.storyHeight).some((d) => d > -0.6 && d < 0.3);
  let a = at(15);
  while (inFloor(a)) a = at(15);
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
    for (let i = 0; i < b.bays.length; i++) {
      const w = b.bays[i]!;
      // Near the top of its story, over any opening.
      const o = bayOpening(b, i);
      const y = Math.max(w.y0 + 0.9 * b.storyHeight, o ? o.y1 + 0.08 : 0);
      expect(y).toBeLessThan(w.y0 + b.storyHeight);
      expect(through(i, y)).toBe(1);
      // Only its own bay being down lets it by, not the mirrored one, nor the one above or below.
      const j = b.bays.findIndex((k) => k.story === w.story && k.face === w.face && Math.abs(k.u + w.u) < 1e-6);
      const over = b.bays.findIndex((k) => k.story !== w.story && k.face === w.face && Math.abs(k.u - w.u) < 1e-6);
      if (over >= 0) {
        b.bayState[over] = BAY.wall;
        expect(through(i, y)).toBe(1);
        b.bayState[over] = 0;
      }
      if (j !== i) {
        b.bayState[j] = BAY.wall;
        expect(through(i, y)).toBe(1);
        b.bayState[j] = 0;
      }
      b.bayState[i] = BAY.wall;
      expect(through(i, y)).toBe(0);
      b.bayState[i] = 0;
      if (!o) continue;
      const mid = (o.y0 + o.y1) / 2;
      expect(through(i, mid)).toBe(1);
      b.bayState[i] = w.glass ? BAY.glass : BAY.door;
      expect(through(i, mid)).toBe(0);
      expect(through(i, y)).toBe(1);
      if (o.half + 0.2 < w.len / 2) expect(through(i, mid, o.half + 0.2)).toBe(1);
      b.bayState[i] = 0;
    }
    b.cells.forEach((c, i) => {
      // Down through the roof (a gable's slope), or a floor.
      const y = c.story ? c.y : roofY(b, c.z);
      const drop = () => said([c.x, y + 0.4, c.z], [c.x, y - 0.4, c.z]);
      expect(drop()).toBe(1);
      b.cellState[i] = c.story ? CELL.roof : CELL.deck;
      expect(drop()).toBe(0);
      b.cellState[i] = 0;
      if (!b.rise || c.story || c.ix !== b.nx - 1) return;
      // Through the gable's end, which goes with its roof, not with the roof's covering.
      const end = () => said([b.width / 2 + 0.4, b.height + b.rise / 4, c.z], [b.width / 2 - 0.4, b.height + b.rise / 4, c.z]);
      expect(end()).toBe(1);
      b.cellState[i] = CELL.deck;
      expect(end()).toBe(1);
      b.cellState[i] = CELL_GONE;
      expect(end()).toBe(0);
      b.cellState[i] = 0;
    });
    if (T.spire) {
      const y = b.height + T.spire.height / 4;
      const past = () => said([T.spire!.width, y, 0], [-T.spire!.width, y, 0]);
      expect(past()).toBe(1);
      b.spireDown = true;
      expect(past()).toBe(0);
      b.spireDown = false;
    }
    if (T.unit) {
      // Under its floor, through the skirting to the piers; down through the floor; and nothing once it has
      // rolled away.
      const under = () => said([1, b.floorY / 2, b.depth / 2 + 0.4], [1, b.floorY / 2, b.depth / 2 - 0.4]);
      const down = () => said([1, b.floorY + 0.4, 0], [1, b.floorY - 0.4, 0]);
      expect([under(), down()]).toEqual([1, 1]);
      b.rolledAt = 0;
      expect([under(), down(), through(0, b.floorY + 1)]).toEqual([0, 0, 0]);
      b.rolledAt = -1;
    }
    b.crossWalls.forEach((w, i) => {
      const at = w.y0 + 2;
      const go = () => said([w.x - 0.4, at, 0], [w.x + 0.4, at, 0]);
      expect(go()).toBe(1);
      b.crossDown[i] = 1;
      expect(go()).toBe(0);
      b.crossDown[i] = 0;
    });
    expect(n).toBeGreaterThan(30);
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
    expect(checked).toBeGreaterThan(20_000);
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
        s.pos = { x: out.x, y: 1 + rng() * (b.top + 6), z: out.z };
        const to = blockToWorld(b, (rng() - 0.5) * b.width, rng() * b.top, (rng() - 0.5) * b.depth);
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

  test("BLDG-12: a slow heavy piece at a typed building does without the full sweep, and is stopped; a fast one, or one by a house, has it", () => {
    const b = make("bigBox");
    // Whole sheets, 5 cm and 15 cm thick, straight at the long wall and at the roof, just under and over the limit.
    const fly = (v: number, kind: "deckSheet" | "wallPanel", down: boolean, house: boolean) => {
      const at = down ? { x: b.x, y: b.top + 1.5, z: b.z } : blockToWorld(b, b.width / 2 + 3, 3, 0);
      const to = down ? { x: b.x, y: 0, z: b.z } : { x: b.x, y: 3, z: b.z };
      const d = Math.hypot(to.x - at.x, to.y - at.y, to.z - at.z);
      const near = Object.assign(exactHouse(), { x: at.x + 7, z: at.z + 7 });
      const h = new HeavyDebris(house ? [near] : [], () => (house ? [near] : []), DT, [b]);
      const p = { id: 1, kind, def: DEBRIS_KINDS[kind], pos: { ...at, y: at.y }, vel: { x: ((to.x - at.x) / d) * v, y: ((to.y - at.y) / d) * v, z: ((to.z - at.z) / d) * v }, q: down ? [0, 0, 0, 1] : [0, 0, Math.SQRT1_2, Math.SQRT1_2], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true } as unknown as Piece;
      h.take(p, { id: -1 }, 0);
      const mon = new PassThroughMonitor([], [b]);
      let swept = false;
      for (let i = 0; i <= 90; i++) {
        mon.observe(i * DT, [{ key: "p", source: "debris", label: kind, pos: p.pos }]);
        h.step(still, "open", (i + 1) * DT);
        swept ||= (h as unknown as { bodies: { ccd: boolean }[] }).bodies[0]?.ccd ?? false;
      }
      h.dispose();
      expect(mon.summary().examples).toEqual([]);
      return swept;
    };
    for (const kind of ["deckSheet", "wallPanel"] as const) {
      // (Falling, a sheet gains speed: it starts well under.)
      expect([fly(HEAVY.fullCcdBlocks - 1, kind, false, false), fly(5, kind, true, false)]).toEqual([false, false]);
      expect([fly(HEAVY.fullCcdBlocks + 10, kind, false, false), fly(HEAVY.fullCcdBlocks - 1, kind, false, true)]).toEqual([true, true]);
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
    b.cellState[c] = CELL_GONE;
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
    b.cellState[c] = CELL_GONE;
    f.spawnFromBlock(b, rec("deck", c));
    expect(roofed.hidden).toBe(true);
    expect(again().map((p) => p.pos)).toEqual([roofed.pos]);
    b.bayState[wall] = BAY_GONE;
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
    // One lying on other debris there, clear of the roof itself, still goes with it.
    b.cells.forEach((k, i) => k.zone === 2 && expect(blockPartsTouched(b, blockToWorld(b, k.x, b.height + 1.4, k.z), { x: 0.3, y: 0.3, z: 0.3 })).toEqual([`r:${i}`]));
  });

  test("BLDG-23: after a strong pass no rooftop unit is left hanging in the air", () => {
    const at = mixedTownPlan(1).blocks.find((b) => b.type === "bigBox")!;
    const sim = createSim({ town: "mixed", trees: false, area: { x: at.x, z: at.z, radius: 200 }, start: { x: at.x - 260, z: at.z + 230 } }, 1, { vPeak: 80, rMax: 200, heading: 0, translationSpeed: 15, tUp: 0.5, tMature: 900 });
    for (let i = 0; i < 225; i++) sim.advance(0.2);
    const units = [...sim.debris.settled, ...sim.debris.pieces.filter((p) => p.resting)].filter((p) => !p.hidden && p.kind === "rooftopUnit");
    expect(units.length).toBeGreaterThan(10);
    const high = units.filter((p) => p.pos.y > 2.5 && !sim.world.blocks.some((b) => floorCellUnder(b, p.pos) >= 0));
    expect(high.map((p) => p.pos.y)).toEqual([]);
  });

  test.each(BLOCK_TYPE_IDS.filter((t) => !BLOCK_TYPES[t].unit))("BLDG-28: the walls a %s loses in still air come down, pushed in or pulled out", (type) => {
    const t = BLOCK_TYPES[type];
    // Its outer walls, then its inside ones: parts apart from each other, every other one the other way.
    // (Two that let go at the same corner at the same moment can prop each other up.)
    for (const inside of [false, true]) {
      const b = make(type, 2);
      const n = inside ? b.crossWalls.length : b.bays.length;
      if (!n) continue;
      const ring = n / b.stories;
      const h = new HeavyDebris([], () => [], DT, [b]);
      const f = new DebrisField(1);
      f.heavy = { take: (p, s, at) => h.take(p, s, at) };
      const part = inside ? "crossWall" : t.family === "metal" ? "panel" : "wall";
      let k = 0;
      for (let i = 0; i < n && k < 24; i += Math.max(3, Math.round(n / 24) | 1)) {
        if (!inside && i % ring === ring - 1) continue;
        if (inside) b.crossDown[i] = 1;
        else b.bayState[i] = BAY_GONE;
        b.rev++;
        f.spawnFromBlock(b, { part, index: i, time: 0, load: 3000, capacity: 1000, mph: 150, wind: { x: k % 2 ? 1 : -1, y: 0, z: 0 }, sign: k % 2 ? 1 : -1 });
        k++;
      }
      const at0 = new Map(f.pieces.map((p) => [p.id, { ...p.pos }]));
      for (let i = 1; i <= 60 * (4 + Math.sqrt(b.height / 5)); i++) h.step(still, "open", i * DT);
      // None still stands where it stood, upright and as high as it was.
      const up = [...f.pieces, ...f.settled].filter((p) => Math.abs(p.pos.y - at0.get(p.id)!.y) < 0.3 && Math.abs(1 - 2 * (p.q[0] ** 2 + p.q[2] ** 2)) < 0.3);
      expect(up.map((p) => ({ label: p.def.label, at: worldToBlock(b, p.pos.x, p.pos.y, p.pos.z) })), inside ? "inside walls" : "outer walls").toEqual([]);
      h.dispose();
    }
  });

  test.each(["the rubble rule's", "the engine's own"])("BLDG-28: a body the wind presses on a wall off the ground isn't retired there, and falls when the wind stops: %s sleep", (by) => {
    const b = make("midRise", 2);
    const h = new HeavyDebris([], () => [], DT, [b]);
    // Wind onto the front (−Z) wall, from a storm far to one side; a deck section flat against it.
    const storm = (v: number) => baseState({ vMax: v, rMax: 4000, center: { x: 4000, z: 0 }, velocity: { x: 0, z: 0 }, updraftMax: 0 });
    const f = new DebrisField(1);
    f.heavy = { take: (p, s, at) => h.take(p, s, at) };
    const y = b.height / 2;
    const wind = windAt({ x: 0, y, z: -b.depth / 2 - 1 }, storm(70), "open");
    const side = wind.z > 0 ? -1 : 1;
    const c = Math.SQRT1_2;
    const p = f.launch("roofPanel", { x: 2, y, z: side * (b.depth / 2 + 0.6) }, { x: 0, y: 0, z: 0 }, [c, 0, 0, c], 0);
    p.rigid = true;
    h.take(p, { id: -1 } as never, 0);
    let i = 0;
    for (; i < 60 * 8; i++) h.step(storm(70), "open", i * DT);
    expect(p.pos.y).toBeGreaterThan(3);
    expect(p.rigid).toBe(true);
    // (Rapier's own sleep notes no force it came to rest in.)
    if (by === "the engine's own") for (const x of (h as unknown as { bodies: { restF?: unknown; body: { sleep(): void } }[] }).bodies) {
      x.restF = undefined;
      x.body.sleep();
    }
    for (const n = i + 60 * 14; i < n; i++) h.step(storm(0), "open", i * DT);
    // (Down to the ground: it may lean on the wall from there.)
    const [qx, qy, qz, qw] = p.q;
    const [L, W, T] = p.def.dims;
    const low = p.pos.y - (Math.abs(2 * (qx * qy + qw * qz)) * L + Math.abs(1 - 2 * (qx * qx + qz * qz)) * T + Math.abs(2 * (qy * qz - qw * qx)) * W) / 2;
    expect(low).toBeLessThan(0.3);
    expect(p.resting || !p.rigid).toBe(true);
    h.dispose();
  });

  test("BLDG-29: a wall against the next framed building never fails; above its roof, or clear of it, walls do", () => {
    const row = (gap: number, stories: number) => {
      const a = { ...randomBlockSpec("lowRise", 1, createRng(1), 0, 0, 0), width: 20, depth: 24, stories: 4 };
      return createBlocks([a, { ...a, id: 2, x: 20 + gap, stories, seed: 9 }]);
    };
    const fails = (b: BlockBuilding) => {
      const out = new Set<number>();
      for (let i = 0; i < 40; i++) updateBlockBuilding(b, uniformWind(b, 200, 0.3 + i * 0.4), 0, 1, i, (r) => r.part === "wall" && out.add(r.index));
      return out;
    };
    for (const [gap, stories] of [[0.15, 4], [0.15, 2], [2, 4]] as const) {
      const [a] = row(gap, stories);
      const got = fails(a!);
      a!.bays.forEach((w, i) => {
        // (Face 0 looks along +X, at the neighbor; stories count from the top.)
        const shared = w.face === 0 && gap < 0.3 && w.y0 + a!.storyHeight / 2 < stories * a!.storyHeight;
        expect(got.has(i), `gap ${gap}, ${stories} stories: face ${w.face} story ${w.story}`).toBe(!shared);
      });
    }
  });

  test.each(BLOCK_TYPE_IDS)("BLDG-13: a failed %s part's debris has its mass; the whole building's, its dead loads'", (type) => {
    const b = make(type, 3);
    const t = BLOCK_TYPES[type];
    const f = new DebrisField(1);
    f.heavy = { take: () => {} };
    const framed = t.family === "framed";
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
    // (A mobile home goes with every part it still has, and is wrecked.)
    if (t.unit) expect(b.rolledAt >= 0 && b.lost.wreck > 0).toBe(true);
    else expect(b.cellState.every((s, i) => (s & CELL.roof) !== 0 || (framed && b.cells[i]!.story > 0)) && b.bayState.every((s) => (s & BAY.wall) !== 0)).toBe(true);
    expect(b.spireDown).toBe(!!t.spire);
    if (!t.unit) expect(n).toBe(Object.values(b.lost).reduce((x, y) => x + y, 0));
    const area = b.width * b.depth;
    const solid = (w: (typeof b.bays)[number]) => w.area - w.glassArea - w.doorArea;
    const walls = b.bays.reduce((a, w) => a + ((t.wallWeight + (t.veneerWeight ?? 0)) / GRAVITY) * solid(w) + 15 * w.glassArea + 17 * w.doorArea + (w.story ? 0 : (t.parapetWeight / GRAVITY) * t.parapet * w.len) + (w.canopy ? 35 * t.canopy * w.len : 0), 0);
    // (What trim stays on a mobile home when it goes, its skirting, stays at its piers.)
    const trim = BLOCK_MASS.trim * b.bays.reduce((a, w, i) => a + (!w.story && b.bayState[i]! & BAY.trim ? w.len : 0), 0);
    if (!t.unit) expect(trim).toBeCloseTo(BLOCK_MASS.trim * 2 * (b.width + b.depth), 6);
    const cross = b.crossWalls.length * ((t.partition ?? t.wallWeight) / GRAVITY) * b.depth * b.storyHeight;
    const units = b.cells.reduce((a, c) => a + c.hvacMass, 0);
    // (A framed building's floors and frame stay.)
    const floors = (framed ? 0 : b.stories - 1) * ((t.floorDead ?? 0) / GRAVITY) * area + (t.unit ? unitWeights(b).floor / GRAVITY : 0);
    expect(want / ((t.roofDead / GRAVITY) * area + walls + trim + cross + units + floors + (t.spire?.mass ?? 0))).toBeCloseTo(1, 3);
    expect(f.massBySource.get(b.id)).toBeCloseTo(want, 3);
  });

  test.each(BLOCK_TYPE_IDS)("BLDG-24: what comes off a %s keeps the size it had", (type) => {
    const t = BLOCK_TYPES[type];
    const metal = t.family === "metal";
    const framed = t.family === "framed";
    const b = make(type, 3);
    // A pitched roof's cells are longer than their plan, by their slope.
    const slope = Math.hypot(1, (2 * b.rise) / b.depth);
    const cell = (b.width / b.nx) * (b.depth / b.nz) * slope;
    const wood = t.walls === "wood" || b.rise > 0 || !!t.spire;
    /** A wall pushed in is the size of the room it falls in (BLDG-28). */
    const room = (h: number) => (h - FLOOR_T) / h;
    const between = (len: number) => (len - t.wallThickness) / len;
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
      if (metal || (!w.glass && !w.door))
        for (const sign of [1, -1]) whole(pieces(metal ? "panel" : "wall", i, { sign }), w.area * (sign > 0 ? room(b.storyHeight) * between(metal || (framed && t.walls === "metal") ? w.len / 2 : w.len) : 1));
      if (t.parapet > 0) for (const sign of [1, -1]) whole(pieces("parapet", i, { sign }), w.len * t.parapet * (sign > 0 ? between(w.len) : 1));
    });
    // With its deck on, a roof cell goes as sections holding all of it; the deck's and covering's own
    // records release nothing more.
    const takes: BlockFailure["part"][] = metal ? ["panel"] : ["cover", "deck"];
    const sections = pieces(roof, 0, { takes });
    whole(sections, cell);
    expect(sections.every((p) => p.kind === "roofPanel")).toBe(true);
    for (const part of takes) expect(pieces(part, part === "panel" ? at : 0, { with: roof })).toEqual([]);
    expect(mass(sections)).toBeCloseTo(blockPartMass(b, roof, 0) + takes.reduce((m, x) => m + blockPartMass(b, x, x === "panel" ? at : 0), 0), 6);
    // Bare, as the joists or trusses drawn standing.
    const bare = pieces(roof, 0);
    expect(bare.map((p) => p.kind)).toEqual(Array(OPEN_JOISTS).fill(wood ? "truss" : "joist"));
    for (const p of bare) expect(p.def.dims[0]).toBeCloseTo(metal ? b.width / b.nx : (b.depth / b.nz) * slope, 6);
    // A floor's cell, whole; a spire, its full height.
    if (b.stories > 1) {
      const floor = pieces("floor", b.nx * b.nz);
      expect(floor).toHaveLength(1);
      whole(floor, (b.width / b.nx) * (b.depth / b.nz));
      expect(mass(floor)).toBeCloseTo(blockPartMass(b, "floor", b.nx * b.nz), 6);
    }
    // A wall between units, in lengths of about its height; a wood one's plates hold more together.
    if (b.crossWalls.length) {
      const lengths = pieces("crossWall", 0);
      whole(lengths, (b.depth - t.wallThickness) * b.storyHeight * room(b.storyHeight));
      const per = lengths[0]!.def.dims[0] / b.storyHeight;
      const light = t.walls === "wood" || !!t.partition; // (steel studs in tracks, alike)
      expect(per).toBeGreaterThan(light ? 1.7 : 0.6);
      expect(per).toBeLessThan(light ? 3.6 : 1.6);
    }
    if (t.spire) expect(pieces("spire", 0).map((p) => [p.kind, p.def.dims[0], p.def.mass])).toEqual([["spire", t.spire.height, t.spire.mass]]);
    if (metal) {
      const f = pieces("frame", 1);
      expect(f.every((p) => p.represents === 1)).toBe(true);
      expect(f.reduce((l, p) => l + p.def.dims[0], 0) / (b.depth + 2 * b.height)).toBeGreaterThan(0.9);
    }

    // Torn down whole, it releases its roof once: every cell as sections, sheets or bare joists. (A mobile
    // home here is held where it is, so that it comes apart there.)
    if (t.unit) Object.assign(b, { capTies: 1e9 });
    let got = 0;
    for (let i = 0; i < 40; i++)
      updateBlockBuilding(b, uniformWind(b, 200, 0.3 + i * 0.4), 0, 1, i, (r) => {
        const own = r.part === roof || r.part === "deck" || (r.part === "panel" && r.index >= b.bays.length);
        if (own) got += area(blockPieces(b, r, createRng(6)).filter((p) => p.kind !== "joist" && p.kind !== "truss"));
      });
    expect(b.cellState.every((s, i) => (s & CELL.roof) !== 0 || (framed && b.cells[i]!.story > 0))).toBe(true);
    expect(got / (b.width * b.depth * slope)).toBeGreaterThan(0.9);
    expect(got / (b.width * b.depth * slope)).toBeLessThanOrEqual(1);
  });

  test("BLDG-17, BLDG-26: a rolled unit is one heavy body with its mass; it breaks into its pieces where it lies, with that mass", () => {
    for (const type of ["singleWide", "doubleWide"] as const)
      for (const seed of [1, 2, 3]) {
        const b = make(type, seed, 0.5);
        const rng = createRng(seed);
        const heavy: Piece[] = [];
        const f = new DebrisField(seed);
        f.heavy = { take: (p) => void heavy.push(p), drop: (p) => void heavy.splice(heavy.indexOf(p), 1) };
        // Some of it is off already.
        b.cellState[0] = CELL_GONE;
        b.bayState[0] = BAY_GONE;
        b.rev++;
        const mass = blockPartMass(b, "roll", 0);
        // (Its parts' own masses, a little off its dead load: windows weigh less than wall.)
        expect(mass / (unitWeight(b) / GRAVITY)).toBeCloseTo(1, 1);
        const wind = { x: 40, y: 0, z: 30 };
        const rec = (part: BlockFailure["part"]): BlockFailure => ({ part, index: 0, time: 0, load: 1, capacity: 1, mph: 110, wind, sign: 1 });
        const bodies = () => [...f.pieces, ...f.settled].filter((p) => !p.hidden);
        const total = () => bodies().reduce((m, p) => m + p.def.mass * p.represents, 0);
        b.rolledAt = 0;
        f.spawnFromBlock(b, rec("roll"));
        const box = unitBox(b);
        expect(heavy.length).toBe(1);
        const body = heavy[0]!;
        expect(body).toBe(f.unitBody(b.id));
        expect([...body.def.dims]).toEqual([...box.dims]);
        expect(body.def.mass).toBeCloseTo(mass, 3);
        expect(total()).toBeCloseTo(mass, 3);
        expect(body.pos.y).toBeCloseTo(box.y, 6);
        // It has gone somewhere, and lies on its side.
        const c = Math.SQRT1_2;
        for (const part of ["shell", "chassis", "wreck"] as const) {
          const was = f.unitBody(b.id)!;
          Object.assign(was, { pos: { x: 30 + rng() * 10, y: 3, z: -20 }, q: [c, 0, 0, c], vel: { x: 8, y: 0, z: 2 } });
          const old = new Set(bodies());
          const before = total();
          const spawned = f.massSpawned;
          b.lost[part] = 1;
          f.spawnFromBlock(b, rec(part));
          expect(was.hidden).toBe(true);
          expect(heavy.includes(was)).toBe(false);
          const made = bodies().filter((p) => !old.has(p));
          expect(made.length).toBeGreaterThan(1);
          expect(total()).toBeCloseTo(before, 3); // the same mass, in other hands
          expect(f.massSpawned).toBeCloseTo(spawned, 6);
          const reach = Math.hypot(...box.dims) / 2 + 0.5;
          for (const p of made) {
            expect(Math.hypot(p.pos.x - was.pos.x, p.pos.z - was.pos.z)).toBeLessThan(reach);
            expect(p.vel.x).toBeCloseTo(8, 6);
          }
          // Until it is wrecked its floor stays one body.
          expect(f.unitBody(b.id) !== null).toBe(part !== "wreck");
        }
      }
  });

  test("BLDG-26: a unit that slides leaves nothing inside its walls that was outside, and nothing hanging where it stood", () => {
    let on = 0;
    let pushed = 0;
    for (const type of ["singleWide", "doubleWide"] as const)
      for (let seed = 1; seed <= 6; seed++) {
        const b = make(type, seed, seed * 0.7);
        const rng = createRng(seed);
        const f = new DebrisField(seed);
        const put = (kind: DebrisKind, pos: Vec, more: Partial<Piece> = {}) => {
          const p = { id: 1000 + f.settled.length, kind, def: DEBRIS_KINDS[kind], pos, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], spin: 1, resting: true, grounded: true, snagged: false, snagDir: null, bornAt: 0, restedAt: 0, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: true, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, ...more } as unknown as Piece;
          f.pieces.push(p);
          return p;
        };
        // On the ground around it, and on its flat roof.
        const out: Piece[] = [];
        for (let i = 0; i < 400; i++) {
          const pos = blockToWorld(b, (rng() - 0.5) * (b.width + 8), 0.05, (rng() - 0.5) * (b.depth + 8));
          if (!insideBlock(b, pos)) out.push(put("shingle", pos));
        }
        const top: Piece[] = [];
        if (!b.rise) for (let i = 0; i < 20; i++) top.push(put("shingle", blockToWorld(b, (rng() - 0.5) * b.width * 0.9, b.height + 0.02, (rng() - 0.5) * b.depth * 0.9)));
        const was = new Map(f.pieces.map((p) => [p, { ...p.pos }]));
        const a = rng() * 2 * Math.PI;
        b.shift = { x: 1.2 * Math.cos(a), z: 1.2 * Math.sin(a) };
        b.rev++;
        f.shiftBuilding(b, null, 1);
        for (const p of out) {
          expect(insideBlock(b, p.pos)).toBe(false);
          if (p.pos.x !== was.get(p)!.x || p.pos.z !== was.get(p)!.z) pushed++;
        }
        for (const p of top) {
          on++;
          expect(p.pos.x - was.get(p)!.x).toBeCloseTo(b.shift.x, 6);
          expect(p.pos.z - was.get(p)!.z).toBeCloseTo(b.shift.z, 6);
          expect(floorCellUnder(b, p.pos)).toBeGreaterThanOrEqual(0);
        }
      }
    expect(on).toBeGreaterThan(50);
    expect(pushed).toBeGreaterThan(20);
  });

  test("BLDG-26: during the engine's lag a sliding unit takes the sim's own copies of the bodies it would enclose or that lie on its roof, and no others", () => {
    const b = make("singleWide", 1, 0);
    const lag = new LagShifts();
    const box = (x: number, y: number, z: number) => ({ pos: blockToWorld(b, x, y, z), q: [0, 0, 0, 1], def: { dims: [0.4, 0.4, 0.4] } });
    const beside = box(0, 1.2, b.depth / 2 + 0.5);
    const onRoof = box(0, b.height + 0.2, 0);
    const clear = box(0, 0.2, b.depth / 2 + 6);
    // It slides 1.2 m toward the first; the engine learns of it in step 20.
    const along = blockToWorld(b, 0, 0, 1);
    b.shift = { x: 1.2 * (along.x - b.x), z: 1.2 * (along.z - b.z) };
    lag.slid(b, null, 20, []);
    const moved = (p: ReturnType<typeof box>, n: number) => {
      const q = { ...p, pos: { ...p.pos } };
      lag.carry(q, n);
      return Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
    };
    // A result from before step 20: what it would enclose or carry goes along.
    expect(moved(beside, 15)).toBeCloseTo(1.2);
    expect(moved(onRoof, 15)).toBeCloseTo(1.2);
    expect(moved(clear, 15)).toBe(0);
    // From step 20 on the engine moved them itself.
    expect(moved(beside, 20)).toBe(0);
    lag.applied(20);
    expect(moved(beside, 15)).toBe(0);
  });

  test("BLDG-26: when several mobile homes slide in the same step, what lies on one goes along once", () => {
    const b = make("singleWide", 1, 0);
    // Three more, end to end with it across a lane: far enough to have nothing to do with it.
    const homes = [b, ...[1, 2, 3].map((k) => ({ ...make("singleWide", 1, 0), id: b.id + k, x: b.x + 40 * k }))];
    const lag = new LagShifts();
    const box = (h: typeof b) => ({ pos: blockToWorld(h, 0, h.height + 0.2, 0), q: [0, 0, 0, 1], def: { dims: [0.4, 0.4, 0.4] } });
    const on = homes.map(box);
    const from = on.map((p) => ({ ...p.pos }));
    for (const h of homes) {
      h.shift = { x: 0, z: 1.2 };
      lag.slid(h, null, 20, on);
    }
    on.forEach((p, i) => expect(Math.hypot(p.pos.x - from[i]!.x, p.pos.z - from[i]!.z)).toBeCloseTo(1.2));
    // The engine's poses from before the slide are moved once too.
    for (const h of homes) {
      const p = { ...box({ ...h, shift: null }) };
      const at = { ...p.pos };
      lag.carry(p, 15);
      expect(Math.hypot(p.pos.x - at.x, p.pos.z - at.z)).toBeCloseTo(1.2);
    }
  });

  test("BLDG-26: heavy bodies too: pushed ahead of a sliding unit, carried on its roof, falling when it rolls away", () => {
    let pushed = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const b = make("singleWide", seed, 0.4 * seed);
      const h = new HeavyDebris([], () => [], DT, [b]);
      const rng = createRng(seed + 40);
      const ps: Piece[] = [];
      const put = (kind: DebrisKind, pos: Vec) => {
        const p = { id: ps.length, kind, def: DEBRIS_KINDS[kind], pos, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: true, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true } as unknown as Piece;
        ps.push(p);
        h.take(p, { id: -1 } as never, 0);
        return p;
      };
      for (let i = 0; i < 10; i++) put("wallPanel", blockToWorld(b, (rng() - 0.5) * b.width, 0.3, (rng() < 0.5 ? -1 : 1) * (b.depth / 2 + 1.5 + rng() * 1.5)));
      const rider = put("rooftopUnit", blockToWorld(b, 0, b.height + 1, 0));
      // (Down on the roof, but not yet so long at rest that they go back to the debris field, above.)
      for (let i = 1; i <= 30; i++) h.step(still, "open", i * DT);
      expect(rider.pos.y).toBeGreaterThan(b.height);
      expect(ps.some((p) => p.resting)).toBe(false);
      const was = ps.map((p) => ({ ...p.pos }));
      b.shift = { x: 1.2 * Math.cos(seed), z: 1.2 * Math.sin(seed) };
      b.rev++;
      for (let i = 31; i <= 33; i++) h.step(still, "open", i * DT);
      ps.forEach((p, i) => {
        if (p === rider) return;
        expect(insideBlock(b, p.pos), `seed ${seed} body ${i}`).toBe(false);
        if (Math.hypot(p.pos.x - was[i]!.x, p.pos.z - was[i]!.z) > 0.3) pushed++;
      });
      expect(rider.pos.y).toBeGreaterThan(b.height);
      expect(Math.hypot(rider.pos.x - was.at(-1)!.x - b.shift.x, rider.pos.z - was.at(-1)!.z - b.shift.z)).toBeLessThan(0.1);
      b.rolledAt = 0.55;
      b.rev++;
      for (let i = 34; i <= 150; i++) h.step(still, "open", i * DT);
      expect(rider.pos.y).toBeLessThan(1.5);
      h.dispose();
    }
    expect(pushed).toBeGreaterThan(2);
  });

  test.each(["singleWide", "doubleWide"] as const)("BLDG-26: a %s that rolled leaves nothing solid behind, also with a piece asleep beside it", (type) => {
    const b = make(type);
    const h = new HeavyDebris([], () => [], DT, [b]);
    const world = (h as unknown as { world: { colliders: { len(): number } } }).world;
    const flat = (id: number, x: number, y: number): Piece => {
      const p = blockToWorld(b, x, y, 0);
      return { id, kind: "wallPanel", def: DEBRIS_KINDS.wallPanel, pos: { ...p, y }, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true } as unknown as Piece;
    };
    // On the ground 0.3 m clear of its end wall, asleep in a breeze that doesn't move it (a storm that is gone lays it to rest for good).
    const calm = baseState({ vMax: 1, updraftMax: 0, rMax: 1e4, center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 } });
    const [L, , W] = [...DEBRIS_KINDS.wallPanel.dims].sort((p, q) => q - p) as [number, number, number];
    const beside = flat(1, b.width / 2 + Math.hypot(L, W) / 2 + 0.5, 0.2);
    h.take(beside, { id: -1 }, 0);
    let i = 0;
    const run = (n: number) => { for (let k = 0; k < n; k++) h.step(calm, "open", ++i * DT); };
    run(90);
    const asleep = () => (h as unknown as { bodies: { asleepSince: number | null }[] }).bodies[0]?.asleepSince;
    expect(typeof asleep()).toBe("number");
    expect(world.colliders.len()).toBeGreaterThan(10);
    b.rolledAt = i * DT;
    b.rev++;
    run(60);
    // The ground and the piece itself.
    expect(world.colliders.len()).toBe(2);
    // What falls where it stood falls to the ground.
    const late = flat(2, 0, b.top + 2);
    h.take(late, { id: -1 }, i * DT);
    run(150);
    expect(late.pos.y).toBeLessThan(0.3);
    h.dispose();
  });

  test.each((["singleWide", "doubleWide"] as const).flatMap((type) => (["deck", "wall", "roll", "shell", "chassis", "wreck"] as const).flatMap((part) => (["asleep", "laid to rest"] as const).map((how) => [part, type, how] as const))))(
    "BLDG-26: what lies on a mobile home falls when it loses its %s: %s, the piece %s",
    (part, type, how) => {
      const b = make(type, 2, 0.4);
      const h = new HeavyDebris([], () => [], DT, [b]);
      const f = new DebrisField(1);
      f.heavy = { take: (p, s, t) => h.take(p, s, t), drop: (p) => h.drop(p) };
      const world = { world: { buildings: [], blocks: [b], vehicles: null }, debris: f } as unknown as Sim;
      // A storm right there but without wind, or gone: what sleeps then goes to the permanent field.
      const calm = baseState({ vMax: 1, updraftMax: 0, rMax: 1e4, center: { x: 0, z: 0 }, velocity: { x: 0, z: 0 } });
      let i = 0;
      const run = (s: number, state = calm) => {
        for (const end = i + s / DT; i < end; ) {
          h.step(state, "open", ++i * DT);
          f.step(DT, state, "open", false, i * DT, Infinity, targets(b));
        }
      };
      const lose = (what: BlockFailure["part"], index = 0) => {
        if (what === "roll") b.rolledAt = i * DT;
        else if (what === "deck") b.cellState[index] = CELL_GONE;
        else if (what === "wall") b.bayState[index] = BAY_GONE;
        else b.lost[what] = 1;
        b.rev++;
        f.spawnFromBlock(b, { part: what, index, time: i * DT, load: 0, capacity: 0, mph: 0, wind: { x: 0, y: 0, z: 0 }, sign: 1 });
      };
      const seen = () => [...f.pieces, ...f.settled].filter((p) => !p.hidden);
      // The body it is by then, at rest.
      const body = part === "shell" || part === "chassis" || part === "wreck";
      if (body) {
        lose("roll");
        for (const before of ["shell", "chassis"] as const) if (["shell", "chassis", "wreck"].indexOf(part) > ["shell", "chassis"].indexOf(before)) lose(before);
        run(3);
        // (What came off it is cleared away, or the piece would lie on that.)
        for (const q of seen()) {
          if (q === f.unitBody(b.id)) continue;
          if (q.rigid) h.drop(q);
          Object.assign(q, { rigid: false, hidden: true, settleNow: true });
        }
        run(1);
      }
      // The piece: on its roof, leaning on its long wall, or on the body.
      const unit = f.unitBody(b.id);
      expect(!!unit).toBe(body);
      const cell = b.cells.findIndex((c) => c.ix === 1);
      const bay = b.bays.findIndex((w) => w.face === 3 && !w.end && !w.door);
      const def = sheet("Roof section", 2, 1.5, 0.3, 200);
      // (On the wall: its foot on the ground, 60° up.)
      const half = (rad: number) => ({ s: Math.sin(rad / 2), c: Math.cos(rad / 2) });
      const [turn, tilt] = [half(b.yaw), half(part === "wall" ? -Math.PI / 3 : 0)];
      const top = unit ? unit.pos.y + supportHeight(unit) : 0;
      const at = unit ? { x: unit.pos.x, y: top + 0.2, z: unit.pos.z } : part === "wall" ? blockToWorld(b, b.bays[bay]!.u, 0.75, -b.depth / 2 - 0.7) : blockToWorld(b, b.cells[cell]!.x, b.top + 0.4, b.cells[cell]!.z);
      const p = { id: 1e6, kind: "wallPanel", def, pos: at, vel: { x: 0, y: 0, z: 0 }, q: [turn.c * tilt.s, turn.s * tilt.c, -turn.s * tilt.s, turn.c * tilt.c], spin: 1, resting: false, snagged: false, snagDir: null, bornAt: 0, restedAt: Infinity, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, rigid: true } as unknown as Piece;
      f.pieces.push(p);
      h.take(p, { id: -1 }, i * DT);
      run(3);
      const mine = () => seen().find((q) => q.def === def)!;
      /** Off the ground, or tilted. */
      const held = () => {
        const { pos, q } = mine();
        return pos.y - supportHeight(mine()) > 0.1 || Math.abs(1 - 2 * (q[0] ** 2 + q[2] ** 2)) < 0.9;
      };
      expect(held()).toBe(true);
      if (how === "laid to rest") run(1, still);
      expect([mine().resting, !!mine().rigid]).toEqual([true, how === "asleep"]);
      expect(hanging(world).up).toEqual([]);
      const was = mine().pos.y;
      lose(part, part === "deck" ? cell : part === "wall" ? bay : 0);
      // Back in the heavy world, whatever takes that part's place under it.
      expect(!!mine().rigid).toBe(true);
      run(4);
      // (Behind the wall it leaned on is the edge of the floor on its piers.)
      if (part === "wall") expect(was - mine().pos.y).toBeGreaterThan(0.05);
      expect(hanging(world).up.map((q) => q.def.label)).toEqual([]);
      // (In a heap it may not sleep yet: then it isn't falling.)
      expect(Math.hypot(mine().vel.x, mine().vel.y, mine().vel.z)).toBeLessThan(0.1);
      h.dispose();
    },
  );

  test("BLDG-26: a unit that slides takes a pile along as a pile: the upper piece falls with the lower when it rolls, and one left leaning where the pile was falls", () => {
    const b = make("doubleWide", 2);
    const f = new DebrisField(1);
    const taken: Piece[] = [];
    f.heavy = { take: (p) => void taken.push(p) };
    // Its roof off: a section flat on its floor, one flat on that; and one on the ground, leaning on the lower one's end through a lost wall.
    b.cellState.fill(CELL_GONE);
    b.bayState.fill(BAY_GONE);
    const def = sheet("Roof section", 3, 2, 0.2, 200);
    const lay = (x: number, y: number, z: number, q: Piece["q"] = [0, 0, 0, 1]) => {
      const p = { id: 1e6 + f.pieces.length, kind: "wallPanel", def, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, q, spin: 1, resting: true, snagged: false, snagDir: null, bornAt: 0, restedAt: 0, represents: 1, color: 0, sourceId: -1, maxWindMet: 0, liftOn: false, liftRoll: 0, gust: { x: 0, y: 0, z: 0 }, grounded: true, settleNow: true } as unknown as Piece;
      f.pieces.push(p);
      return p;
    };
    const y = b.floorY + 0.1;
    const lower = lay(0, y, b.depth / 2 - 0.9);
    const upper = lay(0, y + 0.2, b.depth / 2 - 1.4);
    // (40° up, its low end on the ground outside, its underside at the lower one's end.)
    const a = (40 * Math.PI) / 180;
    const rise = Math.sin(a) + 0.1 * Math.cos(a);
    const leaner = lay(0, rise, b.depth / 2 + 0.12 + (y + 0.1 - rise + 0.1 / Math.cos(a)) / Math.tan(a), [Math.sin(a / 2), 0, 0, Math.cos(a / 2)]);
    f.step(DT, still, "open", false, 0, Infinity, targets(b));
    expect(f.settled.length).toBe(3);
    expect(touchesPiece(leaner, lower, 0.15)).toBe(true);
    // It slides 1 m along its length.
    b.shift = { x: 1, z: 0 };
    b.rev++;
    f.shiftBuilding(b, null, 0);
    const now = () => f.settled.filter((p) => !p.hidden);
    expect(now().map((p) => [p.pos.x, p.pos.y])).toEqual([[1, lower.pos.y], [1, upper.pos.y]]);
    expect(taken.map((p) => p.pos)).toEqual([leaner.pos]);
    // It rolls: the lower one goes back to the heavy world, and the upper one once that moves.
    b.rolledAt = 1;
    b.rev++;
    f.spawnFromBlock(b, { part: "roll", index: 0, time: 1, load: 0, capacity: 0, mph: 0, wind: { x: 0, y: 0, z: 0 }, sign: 1 });
    const fell = taken.find((p) => p.pos.x === 1 && p.pos.y === lower.pos.y)!;
    expect(!!fell).toBe(true);
    fell.pos.y -= 0.3;
    f.step(DT, still, "open", false, 1, Infinity, targets(b));
    expect(now()).toEqual([]);
    expect(taken.some((p) => p.pos.y === upper.pos.y)).toBe(true);
  });

  test.each(["shell", "chassis", "wreck"] as const)("BLDG-26: nor when the rolled unit loses its %s while the engine is handing back what lay on it, at any step", (part) => {
    const spec = { ...randomBlockSpec("singleWide", 100_001, createRng(1), 0, 0, 0.4) };
    /** The unit breaks up in step `at` (Infinity: never): when the sim had the piece back, and what hangs in the end. */
    const go = (at: number) => {
      // (Out of the tornado's reach for debris, so what sleeps is laid to rest, but not for damage.)
      const sim = createSim({ houses: [], blocks: [spec], trees: false, start: { x: -450, z: 0 } }, 1, { vPeak: 30, rMax: 100, translationSpeed: 0, tUp: 0.1, tMature: 900 });
      const b = sim.world.blocks[0]!;
      const D = sim.debris as unknown as DebrisField;
      // Loose on its piers, with nothing to hold it down: over it goes.
      const looked = { inside: 0, outside: 0 };
      Object.assign(b, { shift: { x: 0, z: 0 }, capTrip: 0, capUnit: { shell: part === "shell" ? Infinity : 0, chassis: part === "wreck" ? 0 : Infinity, wreck: Infinity }, screen: looked });
      const def = sheet("Roof section", 2, 1.5, 0.3, 200);
      let [on, back] = [Infinity, Infinity];
      for (let n = 0; n < 700; n++) {
        const u = D.unitBody(b.id);
        // On it as it comes to rest, so they are handed back together.
        if (on === Infinity && n > 60 && u && Math.hypot(u.vel.x, u.vel.y, u.vel.z) < 0.1) {
          on = n;
          // (As far from its site as one that tumbled: what its own parts' failures wake is there.)
          b.shift = { x: 40, z: 0 };
          const p = { ...u, id: 1e6, def, unit: undefined, pos: { x: u.pos.x, y: u.pos.y + supportHeight(u) + 0.2, z: u.pos.z }, vel: { x: 0, y: 0, z: 0 }, q: [...u.q], resting: false, rigid: true, settleNow: undefined } as Piece;
          D.pieces.push(p);
          D.heavy!.take(p, { id: -1 } as never, sim.time);
        }
        if (n === at) Object.assign(b, { capUnit: { ...b.capUnit, [part]: 0 }, screen: looked });
        sim.advance(1 / 60);
        if (back === Infinity && D.settled.some((p) => p.def === def)) back = n;
        if (at === Infinity && back < Infinity) break;
      }
      const up = hanging(sim).up.map((p) => p.def.label);
      const high = [...D.pieces, ...D.settled].find((p) => !p.hidden && p.def === def)!.pos.y;
      expect(b.lost[part]).toBe(at === Infinity ? 0 : 1);
      sim.dispose();
      return { back, up, high };
    };
    const { back, high } = go(Infinity);
    expect(back).toBeLessThan(600);
    expect(high).toBeGreaterThan(part === "shell" ? 1.5 : 0.4);
    const lag = HEAVY.lagSteps * DEBRIS.stepInterval;
    for (let at = back - lag - 4; at <= back + 4; at += DEBRIS.stepInterval) expect(go(at).up, `broken up ${back - at} steps before the sim had it back`).toEqual([]);
  });

  test("BLDG-12, BLDG-13, BLDG-26: a tornado through the mobile home park: nothing passes through, nothing hangs, and the mass balances", () => {
    const park = mixedTownPlan(1).blocks.filter((b) => BLOCK_TYPES[b.type].unit);
    const x = park.reduce((a, b) => a + b.x, 0) / park.length;
    const z = park.reduce((a, b) => a + b.z, 0) / park.length;
    const at = park.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
    const sim = createSim({ town: "mixed", trees: false, area: { x: at.x, z: at.z, radius: 70 }, start: { x: at.x - 130, z: at.z + 15 } }, 1, { vPeak: 62, rMax: 60, heading: 0, translationSpeed: 18, tUp: 0.5 });
    const mon = new PassThroughMonitor(sim.world.buildings, sim.world.blocks);
    const ids = new Map<Piece, string>();
    sim.observe({
      debrisStep: () =>
        mon.observe(sim.time, sim.debris.pieces.filter((p) => !p.hidden).map((p) => ({ key: ids.get(p) ?? (ids.set(p, `p${ids.size}`), ids.get(p)!), source: "debris", label: p.def.label, pos: p.pos, from: p.sourceId }))),
    });
    for (let i = 0; i < 100; i++) sim.advance(0.2);
    const units = sim.world.blocks.filter((b) => BLOCK_TYPES[b.type].unit);
    expect(units.length).toBeGreaterThan(12);
    expect(units.filter((b) => b.rolledAt >= 0).length).toBeGreaterThan(3);
    expect(units.filter((b) => b.shift && b.rolledAt < 0).length + units.filter((b) => b.dod >= 5).length).toBeGreaterThan(3);
    expect(mon.checked).toBeGreaterThan(20_000);
    expect(mon.summary().examples).toEqual([]);
    const D = sim.debris;
    const live = (list: readonly Piece[]) => list.filter((p) => !p.hidden).reduce((m, p) => m + p.def.mass * p.represents, 0);
    expect((live(D.pieces) + live(D.settled) + D.massLofted + D.massLeftMap + D.massSkipped + D.massSwept) / D.massSpawned).toBeCloseTo(1, 6);
    // What rests above the ground rests on something: a roof, a floor, or a pile.
    const high = D.settled.filter((p) => !p.hidden && p.represents === 1 && p.pos.y > 3.5 && !p.lodgedIn && !sim.world.blocks.some((b) => floorCellUnder(b, p.pos) !== -1 || insideBlock(b, { ...p.pos, y: p.pos.y - 0.5 })) && !sim.world.buildings.some((h) => Math.hypot(h.x - p.pos.x, h.z - p.pos.z) < 12));
    expect(high.map((p) => [p.def.label, p.pos.y])).toEqual([]);
  }, 60_000);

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
