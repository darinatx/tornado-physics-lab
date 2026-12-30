/**
 * Spec 25 — farm buildings: barns and machine sheds as Spec 22's box buildings (whose own tests run over them too).
 */
import { describe, expect, test } from "vitest";
import { GRAVITY } from "../../src/config/atmosphere";
import { BLOCK_CAPACITY, BLOCK_TYPES } from "../../src/config/blockTypes";
import type { BlockCapacities, BlockPart } from "../../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import { bayOpening, blockSurfaceAt, failedPartKeys } from "../../src/core/blocks/contact";
import { blockDod, createBlockBuilding, updateBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec, withBeside } from "../../src/core/blocks/layout";
import { blockRamp, uniformWind } from "../../src/core/blocks/passes";
import { blockPartMass, blockPieces } from "../../src/core/blocks/pieces";
import { BAY, CELL } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockFailure, BlockSpec } from "../../src/core/blocks/types";
import { createRng } from "../../src/sim/rng";

const BARNS = ["barn", "machineShed"] as const;
type Barn = (typeof BARNS)[number];
const spec = (type: Barn, seed = 1): BlockSpec => randomBlockSpec(type, 0, createRng(seed));
const make = (type: Barn, seed = 1, caps?: BlockCapacities) => createBlockBuilding(spec(type, seed), caps);
/** Everything unbreakable but the parts given. */
const only = (type: Barn, caps: BlockCapacities): BlockCapacities => Object.fromEntries(Object.keys(BLOCK_CAPACITY[type]).map((k) => [k, caps[k as BlockPart] ?? 1e12]));
const gateBays = (b: BlockBuilding) => b.bays.flatMap((w, i) => (w.gate ? [i] : []));

describe("Spec 25 — barns and machine sheds", () => {
  test("FARM-01: a barn's layout is the same every time, within its table and under 232 m²", () => {
    for (const type of BARNS)
      for (let seed = 1; seed <= 40; seed++) {
        const t = BLOCK_TYPES[type];
        const [a, b] = [make(type, seed), make(type, seed)];
        expect(b.bays).toEqual(a.bays);
        expect(b.capRoof).toEqual(a.capRoof);
        expect(a.width).toBeGreaterThanOrEqual(t.width[0]);
        expect(a.width * a.depth).toBeLessThanOrEqual(232);
        // Its door is one part, in the middle of its face, over several bays, its area shared out among them.
        const g = gateBays(a);
        expect(a.total.door).toBe(1);
        expect(g.length).toBeGreaterThan(1);
        expect(g).toEqual(a.bays[g[0]!]!.gate!.bays);
        expect(new Set(g.map((i) => a.bays[i]!.face))).toEqual(new Set([t.gate!.face]));
        expect(g.reduce((s, i) => s + a.bays[i]!.doorArea, 0)).toBeCloseTo(t.gate!.width * t.gate!.height, 6);
        const edges = g.flatMap((i) => { const o = bayOpening(a, i)!; return [a.bays[i]!.u + o.u - o.half, a.bays[i]!.u + o.u + o.half]; });
        expect(Math.min(...edges)).toBeCloseTo(-t.gate!.width / 2, 6);
        expect(Math.max(...edges)).toBeCloseTo(t.gate!.width / 2, 6);
        for (const i of g) expect(blockSurfaceAt(a, t.gate!.face, { x: t.gate!.face === 0 ? a.width / 2 : a.bays[i]!.u + bayOpening(a, i)!.u, y: 1, z: t.gate!.face === 0 ? a.bays[i]!.u + bayOpening(a, i)!.u : -a.depth / 2 }).kind).toBe("door");
      }
  });

  test("FARM-01: a barn's door goes where its site puts it, and nowhere against another building", () => {
    const s = spec("machineShed");
    const end = createBlockBuilding({ ...s, gate: { face: 2, width: 4, height: 3 } });
    expect(gateBays(end).every((i) => end.bays[i]!.face === 2)).toBe(true);
    expect(gateBays(end).reduce((a, i) => a + end.bays[i]!.doorArea, 0)).toBeCloseTo(12, 6);
    const [a] = withBeside([{ ...s, x: 0, z: 0, yaw: 0 }, { ...spec("barn"), id: 1, x: 0, z: -s.depth / 2 - spec("barn").depth / 2 - 0.1, yaw: 0 }]);
    expect(createBlockBuilding(a!).total.door).toBe(0);
  });

  test("FARM-02: a barn's DOD follows the first damage indicator's table, and never falls", () => {
    expect(DAMAGE_INDICATORS[1].rows.map((r) => [r.expected, r.lower, r.upper])).toEqual([[62, 53, 78], [74, 61, 91], [83, 68, 102], [90, 78, 110], [93, 77, 114], [97, 81, 119], [99, 83, 118], [112, 94, 131]]);
    for (const type of BARNS) {
      const b = make(type);
      const lose = (k: Partial<BlockBuilding["lost"]>, roofDown = 0) => {
        Object.assign(b.lost, { trim: 0, deck: 0, door: 0, roof: 0, wall: 0, ...k });
        b.roofDown = roofDown;
        return blockDod(b);
      };
      const [cells, walls] = [b.cells.length, b.bays.length];
      expect(lose({})).toBe(0);
      expect(lose({ trim: 1 })).toBe(1);
      expect(lose({ deck: 1 })).toBe(2);
      expect(lose({ door: 1 })).toBe(3);
      expect(lose({ deck: Math.ceil(0.3 * cells) })).toBe(4);
      expect(lose({ roof: 2 }, 2)).toBe(5);
      expect(lose({ wall: Math.ceil(walls / 4) })).toBe(6);
      expect(lose({ wall: Math.ceil(walls / 2), roof: cells / 2 }, cells / 2)).toBe(7);
      expect(lose({ wall: walls, roof: cells }, cells)).toBe(8);
      for (let seed = 1; seed <= 6; seed++) {
        const r = make(type, seed);
        let last = 0;
        for (let mph = 60; mph <= 200; mph += 2) {
          for (let i = 0; i < 6; i++) updateBlockBuilding(r, uniformWind(r, mph * 0.44704, 0.3 + seed), 0, 1 / 30, mph + i / 30);
          expect(r.dod).toBeGreaterThanOrEqual(last);
          last = r.dod;
        }
        expect(last).toBe(8);
      }
    }
  });

  test("FARM-02: an open door on the windward side helps a barn's roof go", () => {
    for (const type of BARNS)
      for (let seed = 1; seed <= 5; seed++) {
        const face = BLOCK_TYPES[type].gate!.face;
        const dir = face === 0 ? Math.PI : Math.PI / 2; // blowing onto the door
        const first = (open: boolean) => {
          const b = make(type, seed, only(type, { roof: BLOCK_CAPACITY[type].roof! }));
          if (open) for (const i of gateBays(b)) b.bayState[i]! |= BAY.door;
          let at = Infinity;
          blockRamp(b, dir, 40, 260, (r) => (at = Math.min(at, r.part === "roof" ? r.time : Infinity)));
          return at;
        };
        expect(first(true)).toBeLessThan(first(false));
      }
  });

  test("FARM-07: a barn's wide door goes as one, by the wind on it or with any wall it hangs in, with the door's mass", () => {
    for (const type of BARNS) {
      const { face, width, height } = BLOCK_TYPES[type].gate!;
      const wind = face === 0 ? Math.PI : Math.PI / 2;
      const b = make(type, 2, only(type, { door: 300 }));
      const got: BlockFailure[] = [];
      for (let i = 0; i < 20; i++) updateBlockBuilding(b, uniformWind(b, 45, wind), 0, 1 / 30, i / 30, (r) => got.push(r));
      expect(got.map((r) => r.part)).toEqual(["door"]);
      expect(b.lost.door).toBe(1);
      for (const i of gateBays(b)) expect(b.bayState[i]).toBe(BAY.door);
      expect(failedPartKeys(b, "door", got[0]!.index)).toEqual(gateBays(b).map((i) => `w:${i}`));
      const pieces = blockPieces(b, got[0]!, createRng(1));
      expect(pieces.reduce((m, p) => m + p.def.mass, 0)).toBeCloseTo(blockPartMass(b, "door", got[0]!.index), 6);
      expect(pieces.reduce((m, p) => m + p.def.dims[0] * p.def.dims[1], 0) / (width * height)).toBeGreaterThan(0.9);
      // A wall it is in falls: the door with it, once, whichever of its bays that is.
      for (const k of gateBays(b)) {
        const w = make(type, 2);
        w.capWall.fill(1e12);
        w.capDoor.fill(1e12);
        w.capWall[k] = 1;
        const recs: BlockFailure[] = [];
        updateBlockBuilding(w, uniformWind(w, 30, wind), 0, 1 / 30, 0, (r) => recs.push(r));
        expect(recs.filter((r) => r.part === "door")).toHaveLength(1);
        expect(w.bayState[k]! & BAY.wall).toBe(BAY.wall);
        for (const i of gateBays(w)) expect(w.bayState[i]! & BAY.door).toBe(BAY.door);
      }
    }
  });

  test("FARM-07: the wall over and beside a barn's door falls as what it is, with its mass; long walls a post spacing at a time", () => {
    for (const type of BARNS) {
      const b = make(type, 3);
      const t = BLOCK_TYPES[type];
      b.bays.forEach((w, index) => {
        for (const sign of [1, -1]) {
          const ps = blockPieces(b, { part: "wall", index, time: 0, load: 1, capacity: 1, mph: 90, wind: { x: 30, y: 0, z: 0 }, sign }, createRng(1));
          expect(ps.reduce((m, p) => m + p.def.mass, 0)).toBeCloseTo(((w.area - w.doorArea) * t.wallWeight) / GRAVITY, 6);
          for (const p of ps) {
            expect(p.def.dims[0]).toBeLessThan(1.6 * t.bay);
            expect(p.represents).toBe(1);
          }
        }
      });
    }
  });

  test("FARM-07: nothing of a barn stays up unsupported: a wall down takes the trusses on it, a truss both its slopes", () => {
    for (const type of BARNS)
      for (let seed = 1; seed <= 8; seed++) {
        const b = make(type, seed);
        for (let i = 0; i < 400; i++) {
          updateBlockBuilding(b, uniformWind(b, (60 + i / 4) * 0.44704, seed), 0, 1 / 30, i / 30);
          b.cells.forEach((c, k) => {
            const gone = (b.cellState[k]! & CELL.roof) !== 0;
            expect((b.cellState[(k + b.nx) % (2 * b.nx)]! & CELL.roof) !== 0).toBe(gone);
            if (c.bearsOn.some((w) => b.bayState[w]! & BAY.wall)) expect(gone).toBe(true);
          });
        }
      }
  });
});
