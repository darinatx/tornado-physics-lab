/**
 * Spec 25 — grain bins and tower silos: shape, wind, buckling, going over and what comes off. How a loose bin meets everything else: `loose-bins.test.ts`.
 */
import { describe, expect, test } from "vitest";
import { AIR_DENSITY, GRAVITY } from "../../src/config/atmosphere";
import { BLOCK_CAPACITY, BLOCK_TYPES, ROUND } from "../../src/config/blockTypes";
import type { BlockCapacities, BlockPart } from "../../src/config/blockTypes";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import { blockSurfaceAt, clipBlock, floorCellUnder, floorY, insideBlock } from "../../src/core/blocks/contact";
import { blockDod, blockScreen, createBlockBuilding, updateBlockBuilding } from "../../src/core/blocks/damage";
import { blockToWorld, randomBlockSpec } from "../../src/core/blocks/layout";
import { uniformWind } from "../../src/core/blocks/passes";
import { blockPartMass, blockPieces } from "../../src/core/blocks/pieces";
import { blockDestroyed } from "../../src/core/blocks/rating";
import { bodyMid, boltCount, bucklingPressure, cornersOf, emptyDown, facesOf, fillY, folded, grainGrip, looseBody, overCheck, roofLift, roundMass, roundPlanes, sheetOf, wallCp, wallDrag, wallTop } from "../../src/core/blocks/round";
import { BAY, CELL } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockFailure, BlockSpec } from "../../src/core/blocks/types";
import { ROUND_CORNERS, roundTriangles } from "../../src/render/roundBlocks";
import { createRng } from "../../src/sim/rng";

const BINS = ["farmBin", "commercialBin"] as const;
const ALL = [...BINS, "towerSilo"] as const;
type Kind = (typeof ALL)[number];
const spec = (type: Kind, seed = 1, o: Partial<BlockSpec> = {}): BlockSpec => ({ ...randomBlockSpec(type, 0, createRng(seed)), ...o });
const make = (type: Kind, seed = 1, o: Partial<BlockSpec> = {}, caps?: BlockCapacities) => createBlockBuilding(spec(type, seed, o), caps);
/** Everything unbreakable but the parts given. */
const only = (type: Kind, caps: BlockCapacities): BlockCapacities => Object.fromEntries(Object.keys(BLOCK_CAPACITY[type]).map((k) => [k, caps[k as BlockPart] ?? 1e12]));
const MPH = 0.44704;
/** Steady wind raised `step` mph at a time: what failed, and at what speed. */
function ramp(b: BlockBuilding, dir = 0.4, from = 30, to = 300, step = 1): { r: BlockFailure; mph: number }[] {
  const out: { r: BlockFailure; mph: number }[] = [];
  for (let mph = from, t = 0; mph <= to; mph += step, t += 10) updateBlockBuilding(b, uniformWind(b, mph * MPH, dir), 0, 10, t, (r) => out.push({ r, mph }));
  return out;
}
const at = (list: ReturnType<typeof ramp>, part: BlockPart) => list.find((k) => k.r.part === part)?.mph ?? Infinity;

describe("Spec 25 — bins and silos: shape", () => {
  test("FARM-01: a bin's and a silo's layout is the same every time and within its table", () => {
    const fills = { empty: 0, full: 0, part: 0, loose: 0, n: 0 };
    for (const type of ALL)
      for (let seed = 1; seed <= 80; seed++) {
        const t = BLOCK_TYPES[type];
        const [a, b] = [make(type, seed), make(type, seed)];
        expect({ ...b, samples: 0 }).toEqual({ ...a, samples: 0 });
        expect(a.width).toBe(a.depth);
        expect(a.width).toBeGreaterThanOrEqual(t.width[0]);
        expect(a.width).toBeLessThanOrEqual(t.width[1]);
        expect(a.bays).toHaveLength(4 * a.stories);
        expect(a.cells.filter((c) => c.story === 0)).toHaveLength(1);
        if (type === "towerSilo") {
          expect(a.height).toBeCloseTo(a.stories * ROUND.level, 9);
          // (Whole levels, one of each at least.)
          expect((a.fill! * a.stories) % 1).toBeCloseTo(0, 9);
          expect(fillY(a)).toBeGreaterThan(0);
          expect(fillY(a)).toBeLessThan(a.height);
          continue;
        }
        expect(a.height).toBeLessThanOrEqual(1.2 * a.width + 1e-9);
        expect(a.height).toBeLessThanOrEqual(t.round!.wall![1]);
        if (type !== "farmBin") { expect(a.unbolted).toBeUndefined(); continue; }
        fills.n++;
        if (!a.fill) fills.empty++;
        else if (a.fill === ROUND.full) fills.full++;
        else fills.part++;
        if (a.unbolted) fills.loose++;
      }
    expect(fills.empty / fills.n).toBeCloseTo(0.5, 0);
    expect(fills.loose).toBeGreaterThan(5);
    expect(fills.loose).toBeLessThan(28);
  });

  test("FARM-01: the shape is a closed solid of its own size, dented or not, and the debris meets it where it is", () => {
    for (const type of ALL)
      for (const dent of type === "towerSilo" ? [-1] : [-1, 0, 5, 11]) {
        const b = make(type, 3, { x: 12, z: -7, yaw: 0.6 });
        b.dent = dent;
        const R = b.width / 2;
        const faces = facesOf(roundPlanes(b));
        const pts = cornersOf(faces);
        // Every edge is shared by two faces: closed.
        const edges = new Map<string, number>();
        const key = (p: { x: number; y: number; z: number }) => [p.x, p.y, p.z].map((v) => Math.round(v * 200)).join();
        for (const { pts: f } of faces) f.forEach((p, i) => { const e = [key(p), key(f[(i + 1) % f.length]!)].sort().join("|"); edges.set(e, (edges.get(e) ?? 0) + 1); });
        expect([...edges.values()].every((n) => n === 2)).toBe(true);
        let [r, y] = [0, 0];
        for (let i = 0; i < pts.length; i += 3) [r, y] = [Math.max(r, Math.hypot(pts[i]!, pts[i + 2]!)), Math.max(y, pts[i + 1]!)];
        expect(r).toBeCloseTo(R, 6);
        expect(y).toBeCloseTo(b.height + b.rise, 6);
        // From every side, a step across the wall meets it there and at no other depth.
        for (let k = 0; k < 24; k++) {
          const a = (k * Math.PI) / 12 + 0.1;
          const h = 0.8 * b.height;
          const go = (r0: number, r1: number) => clipBlock(b, blockToWorld(b, r0 * Math.cos(a), h, r0 * Math.sin(a)), blockToWorld(b, r1 * Math.cos(a), h, r1 * Math.sin(a)));
          const hit = go(R + 1, 0.2)!;
          expect(hit.surface.kind).toBe("wall");
          const d = Math.hypot(hit.local.x, hit.local.z);
          expect(d).toBeLessThanOrEqual(R + 1e-6);
          if (dent < 0) expect(d).toBeGreaterThan(R * 0.98 - 1e-6);
          expect(go(R + 2, R + 0.1)).toBeNull();
          expect(insideBlock(b, blockToWorld(b, 0.5 * Math.cos(a), h, 0.5 * Math.sin(a)))).toBe(true);
        }
        const top = clipBlock(b, blockToWorld(b, 0.5, b.top + 2, 0.3), blockToWorld(b, 0.5, b.height, 0.3))!;
        expect(top.surface.kind).toBe("roof");
      }
  });

  test("FARM-07: with its roof off a bin is open: scraps fall in and lie on what is in it; its wall still stops them, from both sides", () => {
    for (const [type, fill] of [["farmBin", 0], ["farmBin", 0.5], ["towerSilo", 0.4]] as const) {
      const b = make(type, 4, { fill, x: 3, z: 4, yaw: 1 });
      const w = (x: number, y: number, z: number) => blockToWorld(b, x, y, z);
      expect(floorCellUnder(b, w(0, b.top + 1, 0))).toBe(-1);
      b.cellState[0] = CELL.roof | CELL.deck | CELL.cover;
      expect(clipBlock(b, w(0.5, b.height + 1, 0), w(0.5, b.height - 1, 0))).toBeNull();
      const c = floorCellUnder(b, w(0.5, b.height - 0.5, 0));
      expect(c === -1 ? 0 : floorY(b, c)).toBeCloseTo(fill * b.height, 6);
      const R = b.width / 2;
      const y = b.height * 0.9;
      expect(clipBlock(b, w(0, y, 0), w(R + 1, y, 0))).toMatchObject({ entering: false, surface: { kind: "wall" } });
      expect(clipBlock(b, w(R + 1, y, 0), w(0, y, 0))).toMatchObject({ entering: true, surface: { kind: "wall" } });
      expect(floorCellUnder(b, w(R + 0.5, y, 0))).toBe(-1);
      // Gone over, nothing of it stands.
      b.rolledAt = 1;
      expect(clipBlock(b, w(R + 1, y, 0), w(0, y, 0))).toBeNull();
      expect(blockSurfaceAt(b, 0, { x: R, y: 1, z: 0 }).kind).toBe("opening");
    }
  });
});

describe("Spec 25 — grain bins in the wind", () => {
  test("FARM-03: pressure on the wall is EN 1993-4-1's all the way round, and its drag what the bin goes over by", () => {
    // Annex C at as tall as wide: 1.00 in front, −1.35 at most near 85°, −0.26 behind.
    expect(wallCp(0, 1)).toBeCloseTo(1.0, 2);
    expect(wallCp(Math.PI, 1)).toBeCloseTo(-0.26, 1);
    let [least, where] = [0, 0];
    let drag = 0;
    const n = 3600;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * (i + 0.5)) / n;
      const c = wallCp(a, 1);
      if (c < least) [least, where] = [c, Math.min(a, 2 * Math.PI - a)];
      drag += (c * Math.cos(a) * Math.PI) / n; // on its outline: ∫ Cp cos θ dθ / 2
    }
    expect(least).toBeCloseTo(-1.35, 1);
    expect((where * 180) / Math.PI).toBeGreaterThan(75);
    expect((where * 180) / Math.PI).toBeLessThan(95);
    expect(drag).toBeCloseTo(wallDrag(1), 6);
    expect(wallDrag(1)).toBeCloseTo(0.5, 2);
    // Squat ones as at half as tall as wide.
    expect(wallCp(1, 0.2)).toBe(wallCp(1, 0.5));
    // The cone: Andrade and Calil's totals.
    expect([roofLift(0.5), roofLift(0.75), roofLift(1), roofLift(1.2)].map((v) => +v.toFixed(3))).toEqual([0.5, 0.575, 0.65, 0.65]);
  });

  test("FARM-03: a corrugated wall buckles at the Eurocode's pressure: thinner, wider and taller sooner; stiffened or full of grain later", () => {
    expect(bucklingPressure(7.5, 9.1 / 2, 0.0012) / 1000).toBeCloseTo(1.67, 1);
    expect(bucklingPressure(5.3, 5.5 / 2, 0.0012) / 1000).toBeCloseTo(4.96, 1);
    expect(bucklingPressure(7.5, 9.1 / 2, 0.0009) / 1000).toBeCloseTo(1.09, 1);
    const p = bucklingPressure(7.5, 4.5, 0.0012);
    expect(bucklingPressure(9, 4.5, 0.0012)).toBeLessThan(p);
    expect(bucklingPressure(7.5, 4.5, 0.0012, true)).toBeGreaterThan(1.3 * p);
    expect(bucklingPressure(3.75, 4.5, 0.0012)).toBeGreaterThan(1.8 * p);
  });

  test("FARM-04: a bin goes over exactly when drag and lift beat its weight, bolts and grain, about its leeward edge", () => {
    for (const type of BINS)
      for (let seed = 1; seed <= 8; seed++)
        for (const fill of [0, 0.1, 0.2]) {
          const b = make(type, seed, { fill }, only(type, { ties: BLOCK_CAPACITY[type].ties! }));
          const [D, H, R] = [b.width, b.height, b.width / 2];
          // Worked out here from the parts, not by the sim's own check.
          const M1 = wallDrag(H / D) * D * H * (H / 2) + roofLift(H / D) * Math.PI * R * R * R;
          const hold = (roundMass(b) * GRAVITY + b.capTies + 0.5 * 0.2 * 720 * GRAVITY * (fill * H) ** 2 * Math.PI * D) * R;
          const v = Math.sqrt((2 * hold) / M1 / AIR_DENSITY);
          updateBlockBuilding(b, uniformWind(b, v * 0.999, seed), 0, 1 / 30, 0);
          expect(b.rolledAt).toBe(-1);
          if (b.unbolted) expect(b.capTies).toBe(0);
          updateBlockBuilding(b, uniformWind(b, v * 1.001, seed), 0, 1 / 30, 1);
          expect(b.rolledAt).toBe(1);
          expect(b.lost.roll).toBe(1);
        }
  });

  test("FARM-04: one that isn't bolted down goes at about the table's 65 mph by its weight alone; a full one in no wind there is", () => {
    const loose: number[] = [];
    for (const type of BINS)
      for (let seed = 1; seed <= 12; seed++) {
        const b = make(type, seed, { fill: 0, unbolted: true }, only(type, {}));
        if (type === "farmBin") loose.push(at(ramp(b, seed), "roll"));
        for (const fill of [0.5, ROUND.full]) {
          // (Its roof is off long before.)
          const full = make(type, seed, { fill, unbolted: true }, only(type, { roof: BLOCK_CAPACITY[type].roof! }));
          expect(at(ramp(full, seed, 100, 320, 20), "roll")).toBeGreaterThan(fill === ROUND.full ? 320 : 160);
          expect(grainGrip(full)).toBeGreaterThan(5 * roundMass(full) * GRAVITY);
        }
      }
    expect(Math.min(...loose)).toBeGreaterThan(56);
    expect(Math.max(...loose)).toBeLessThan(80);
  });

  test("FARM-04: a wall caved in on its windward side catches more wind, holds its roof less and stays up", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const b = make("farmBin", seed, { fill: 0, unbolted: undefined }, only("farmBin", { buckle: 0.2 }));
      const whole = overCheck(b).load;
      const dir = 0.9 * seed;
      const got = ramp(b, dir);
      expect(got.map((k) => k.r.part)).toEqual(["buckle"]);
      expect(b.rolledAt).toBe(-1);
      expect(overCheck(b).load).toBeGreaterThan(whole + 0.5);
      // On the side the wind came from.
      const n = roundPlanes(b).at(-1)!.n;
      const world = { x: n.x * Math.cos(b.yaw) + n.z * Math.sin(b.yaw), z: n.z * Math.cos(b.yaw) - n.x * Math.sin(b.yaw) };
      expect((world.x * Math.cos(dir) + world.z * Math.sin(dir)) / Math.hypot(world.x, world.z)).toBeLessThan(-0.97);
      // In by a quarter of its radius at the eave.
      const R = b.width / 2;
      const p = roundPlanes(b).at(-1)!;
      expect((p.d - p.n.y * b.height) / Math.hypot(p.n.x, p.n.z)).toBeCloseTo(R * Math.cos(Math.PI / 16) - 0.25 * R, 6);
    }
  });

  test("FARM-05: a commercial bin outlasts a farm bin of its size by what its bolts and stiffeners give", () => {
    const size = { width: 9, depth: 9, wall: 7.2, fill: 0, unbolted: undefined };
    const [farm, sold] = [make("farmBin", 1, size), make("commercialBin", 1, size)];
    // The same number of bolts, each 2.25 times as strong; a gauge more of sheet, and stiffened.
    expect(boltCount(sold)).toBe(boltCount(farm));
    expect(sheetOf(sold)).toBeGreaterThan(sheetOf(farm));
    for (const part of ["buckle", "ties"] as const) {
      const v = (type: (typeof BINS)[number]) => at(ramp(make(type, 1, size, only(type, { [part]: BLOCK_CAPACITY.farmBin[part]! * (part === "ties" && type === "commercialBin" ? 2.25 : 1) })), 0.4, 30, 500, 0.25), part === "ties" ? "roll" : "buckle");
      const [a, b] = [v("farmBin"), v("commercialBin")];
      const ratio = part === "ties" ? overCheck(make("commercialBin", 1, size, { ...BLOCK_CAPACITY.farmBin, ties: BLOCK_CAPACITY.farmBin.ties! * 2.25 })).capacity / overCheck(make("farmBin", 1, size)).capacity
        : bucklingPressure(7.2, 4.5, 0.00121, true) / bucklingPressure(7.2, 4.5, 0.00095);
      expect(ratio).toBeGreaterThan(1.3);
      expect(b / a).toBeCloseTo(Math.sqrt(ratio), 1);
    }
  });

  test("FARM-02: a bin's and a silo's DOD follow C-5's table, never fall, and only a total loss counts as destroyed", () => {
    expect(DAMAGE_INDICATORS["C-5"].rows.map((r) => [r.expected, r.lower])).toEqual([[65, 56], [93, 75], [121, 90]]);
    const dod = (b: BlockBuilding, lost: Partial<BlockBuilding["lost"]>) => { Object.assign(b.lost, { roof: 0, buckle: 0, roll: 0, wall: 0, foot: 0, ...lost }); return blockDod(b); };
    const bolted = make("farmBin", 1, { unbolted: undefined });
    const loose = make("farmBin", 1, { unbolted: true });
    expect([dod(bolted, {}), dod(bolted, { buckle: 1 }), dod(bolted, { roll: 1 }), dod(bolted, { roof: 1 }), dod(loose, { roll: 1 })]).toEqual([0, 1, 2, 2, 1]);
    const silo = make("towerSilo");
    expect([dod(silo, {}), dod(silo, { roof: 1 }), dod(silo, { roof: 1, wall: 1 }), dod(silo, { roof: 1, wall: 1, foot: 1 })]).toEqual([0, 1, 2, 3]);
    for (const type of ALL)
      for (let seed = 1; seed <= 8; seed++) {
        const b = make(type, seed);
        let last = 0;
        for (let mph = 40; mph <= 320; mph += 4) {
          for (let i = 0; i < 4; i++) updateBlockBuilding(b, uniformWind(b, mph * MPH, seed), 0, 1 / 30, mph + i / 30);
          expect(b.dod).toBeGreaterThanOrEqual(last);
          last = b.dod;
          expect(blockDestroyed(b)).toBe(type === "towerSilo" ? emptyDown(b) : b.rolledAt >= 0 || b.lost.roof > 0);
        }
      }
  });

  test("FARM-02: a calm screen never hides a failure: just under it nothing goes, just over it something does", () => {
    for (const type of ALL)
      for (let seed = 1; seed <= 10; seed++) {
        const b = make(type, seed);
        for (let k = 0, t = 0; k < 8; k++) {
          const q = blockScreen(b).outside;
          if (q === Infinity) break;
          const v = Math.sqrt((2 * q) / AIR_DENSITY);
          const before = b.log.length;
          // (A bin gone over folds as it first comes down or not at all.)
          const next = () => (t = b.rolledAt >= 0 ? Math.max(t + 0.1, b.rolledAt + ROUND.fallTime) : t + 5);
          updateBlockBuilding(b, uniformWind(b, v * 0.999, seed), 0, 1 / 30, next());
          expect(b.log.length).toBe(before);
          updateBlockBuilding(b, uniformWind(b, v * 1.001 + 1e-6, seed), 0, 1 / 30, next());
          expect(b.log.length).toBeGreaterThan(before);
        }
      }
  });
});

describe("Spec 25 — what comes off a bin or a silo", () => {
  test("FARM-06: a bin gone over is one body of all its mass, of the shape it stood in, with a thin shell's inertia", () => {
    for (const type of BINS)
      for (const [roof, dent] of [[true, -1], [false, -1], [true, 3], [false, 9]] as const) {
        const b = make(type, 5, { fill: 0 });
        if (!roof) b.cellState[0] = CELL.roof | CELL.deck | CELL.cover;
        b.dent = dent;
        const rec: BlockFailure = { part: "roll", index: 0, time: 0, load: 1, capacity: 1, mph: 90, wind: { x: 30, y: 0, z: 10 }, sign: 1 };
        const [p, ...rest] = blockPieces(b, rec, createRng(1));
        expect(rest).toHaveLength(0);
        expect(p).toMatchObject({ kind: "grainBin", represents: 1, unit: true });
        expect(p!.def.mass).toBeCloseTo(blockPartMass(b, "roll", 0), 6);
        expect(p!.def.mass).toBeCloseTo(roundMass(b), 6);
        const { hull, inertia, roll } = p!.def.shape!;
        // It stands where it stood, on its foot.
        const ys = hull.filter((_, i) => i % 3 === 1);
        expect(p!.pos.y + Math.min(...ys)).toBeCloseTo(0.02, 6);
        expect(p!.pos.y + Math.max(...ys)).toBeCloseTo((roof ? b.top : b.height) + 0.02, 6);
        const R = b.width / 2;
        expect(roll).toBe(R);
        // Between a cone's sheet (½) and a hoop's about its axis, most of it wall.
        expect(inertia[1] / (p!.def.mass * R * R)).toBeGreaterThan(0.8);
        expect(inertia[1] / (p!.def.mass * R * R)).toBeLessThanOrEqual(1);
        expect(inertia[0]).toBeGreaterThan(p!.def.mass * (R * R / 2 + b.height ** 2 / 14));
        // Folded: the same mass, about a third as thick across the side that caved in.
        b.lost.wreck = 1;
        const flat = looseBody(b);
        expect(flat.mass).toBeCloseTo(p!.def.mass, 6);
        expect(flat.shape.roll).toBe(0);
        const out = folded(b, { x: Math.cos((Math.max(0, dent) * Math.PI) / 8), y: 0, z: Math.sin((Math.max(0, dent) * Math.PI) / 8) });
        expect(Math.hypot(out.x, out.z)).toBeCloseTo(ROUND.fold[0], 6);
        expect(bodyMid(b)).toBeGreaterThan(b.height * 0.45);
      }
  });

  test("FARM-07: a roof in four sections, a silo's staves in slabs and singly: each part's mass, and all of a silo's in the end", () => {
    for (const type of ALL)
      for (let seed = 1; seed <= 6; seed++) {
        const b = make(type, seed, type === "towerSilo" ? {} : { fill: 0 });
        const all = roundMass(b);
        let sum = 0;
        for (const { r } of ramp(b, seed, 40, 400, 2)) {
          if (r.part === "wreck") continue;
          const ps = blockPieces(b, r, createRng(2));
          const m = ps.reduce((a, p) => a + p.def.mass * p.represents, 0);
          expect(m).toBeCloseTo(blockPartMass(b, r.part, r.index), 4);
          sum += m;
          if (r.part === "roof") expect(ps).toHaveLength(4);
          if (r.part === "wall" || r.part === "foot") {
            // No slab in another: at one level they are the sides of a square.
            const slabs = ps.filter((p) => p.kind === "wallPanel");
            for (const s of slabs) expect(s.def.dims[0] / 2).toBeLessThan(Math.hypot(s.pos.x, s.pos.z));
            expect(slabs.length).toBeLessThanOrEqual(36);
            // They go over together: the higher, the faster, the way the wind blows.
            for (const p of slabs) expect(p.topple!.over!).toBeCloseTo(p.pos.y - 0.02 - (r.part === "wall" ? fillY(b) : 0), 6);
          }
        }
        expect(sum).toBeCloseTo(all, 3);
      }
  });

  test("FARM-07: nothing of a silo stands on nothing: the empty part takes the cap along, and the full part goes last", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const b = make("towerSilo", seed);
      b.capRoof.fill(seed % 2 ? 1e12 : b.capRoof[0]!);
      const got = ramp(b, seed, 40, 400, 2).map((k) => k.r.part);
      expect(got.filter((p) => p !== "roof")).toEqual(["wall", "foot"]);
      expect(got).toContain("roof");
      expect(got.indexOf("roof")).toBeLessThanOrEqual(got.indexOf("wall") + 1);
      expect(wallTop(b)).toBe(0);
      expect(b.bayState.every((s) => (s & BAY.wall) !== 0)).toBe(true);
    }
    const half = make("towerSilo", 3, {}, only("towerSilo", { wall: 0.01 }));
    ramp(half, 1, 40, 200, 5);
    expect(wallTop(half)).toBeCloseTo(fillY(half), 9);
    // What is left of it is full, and still in the way.
    const y = fillY(half) - 0.3;
    expect(clipBlock(half, blockToWorld(half, 9, y, 0), blockToWorld(half, 0, y, 0))?.surface.kind).toBe("wall");
    expect(clipBlock(half, blockToWorld(half, 9, half.height - 0.3, 0), blockToWorld(half, 0, half.height - 0.3, 0))).toBeNull();
    expect(floorY(half, floorCellUnder(half, blockToWorld(half, 0, half.height, 0)))).toBeCloseTo(fillY(half), 9);
  });
});

describe("Spec 25 — bins and silos drawn", () => {
  const box = (pos: readonly number[]) => [0, 1, 2].map((k) => { const v = pos.filter((_, i) => i % 3 === k); return [Math.min(...v), Math.max(...v)] as const; });

  test("REND-34, FARM-06: drawn from its state alone, as large as it is hit: whole, open, caved in, gone over at its body's place, or down to its grain", () => {
    for (const type of ALL)
      for (let seed = 1; seed <= 4; seed++) {
        const b = make(type, seed, { x: 30, z: -40, yaw: 0.7, ...(type === "towerSilo" ? {} : { fill: 0 }) });
        const [x, y, z] = box(roundTriangles(b, false, null).pos) as [readonly [number, number], readonly [number, number], readonly [number, number]];
        expect(y[1]).toBeCloseTo(b.top, 1);
        for (const [lo, hi, mid] of [[...x, 30], [...z, -40]] as const) {
          expect(hi - mid).toBeGreaterThan(b.width / 2 - 0.1);
          expect(hi - mid).toBeLessThan(b.width / 2 + 0.6);
          expect(mid - lo).toBeLessThan(b.width / 2 + 0.6);
        }
        // Few enough corners for its place in the mesh, in any state.
        const fits = () => { const t = roundTriangles(b, true, null); expect(t.pos.length / 3).toBeLessThanOrEqual(ROUND_CORNERS); expect(t.pos.every(Number.isFinite)).toBe(true); expect([t.normal.length, t.skin.length, t.color.length]).toEqual([t.pos.length, t.pos.length, t.pos.length]); return t; };
        const plain = fits().color.join();
        b.dod = 2;
        expect(fits().color.join()).not.toBe(plain);
        b.cellState[0] = CELL.roof | CELL.deck | CELL.cover;
        expect(box(fits().pos)[1]![1]).toBeCloseTo(b.height, 1);
        if (type === "towerSilo") {
          // (Levels count from the top.)
          b.bayState.forEach((_, i) => { if (b.bays[i]!.story < Math.round((1 - b.fill!) * b.stories)) b.bayState[i] = BAY.wall; });
          b.lost.wall = 1;
          expect(box(fits().pos)[1]![1]).toBeLessThan(fillY(b) + 0.4 * b.width);
          continue;
        }
        b.dent = 3;
        fits();
        // Gone over: only its pad stays, and the body is where its body is.
        b.rolledAt = 1;
        b.lost.roll = 1;
        expect(box(fits().pos)[1]![1]).toBeLessThan(0.2);
        const at = roundTriangles(b, false, { at: (p) => ({ x: p.x + 100, y: p.y + 5, z: p.z }), turn: (n) => n });
        expect(at.pos.length / 3).toBeLessThanOrEqual(ROUND_CORNERS);
        expect(box(at.pos)[0]![1]).toBeCloseTo(100 + b.width / 2, 0);
      }
  });
});
