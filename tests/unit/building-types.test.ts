import { afterEach, describe, expect, test } from "vitest";
import { BLOCK_CALIBRATION_DOD, BLOCK_CAPACITY, BLOCK_CP, BLOCK_ENGINEERING, BLOCK_FACTORS, BLOCK_SAMPLE_SPACING, BLOCK_TYPE_IDS, BLOCK_TYPES, DOD_RULES } from "../../src/config/blockTypes";
import type { BlockCapacities, BlockPart, BlockTypeId } from "../../src/config/blockTypes";
import { CP, CPI } from "../../src/config/buildings";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import type { DiId } from "../../src/config/damageIndicators";
import { bayPart, BLOCK_CALM, blockDod, blockScreen, createBlockBuilding, updateBlockBuilding } from "../../src/core/blocks/damage";
import { bayCounts, blockColumns, blockToWorld, randomBlockSpec, unbracedRoof, worldToBlock } from "../../src/core/blocks/layout";
import { bayCapacity, frameCapacity, frameLoad, pFree, pTop, roofUplift, roomCpi, roomOpenings } from "../../src/core/blocks/loads";
import { blockRamp, uniformWind } from "../../src/core/blocks/passes";
import { equivalentHouseDod, surveyMph } from "../../src/core/blocks/rating";
import { BAY, CELL } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockFailure } from "../../src/core/blocks/types";
import { rowEstimate } from "../../src/core/damage/building";
import { faceCp } from "../../src/core/damage/loads";
import { efRating, mphToMs } from "../../src/core/wind/efScale";
import { createRng } from "../../src/sim/rng";

const make = (type: BlockTypeId, seed = 1, caps?: BlockCapacities, yaw = 0, cls: "weak" | "standard" | "strong" = "standard") =>
  createBlockBuilding(randomBlockSpec(type, 0, createRng(seed), 0, 0, yaw, cls), caps);
const each = (f: (t: BlockTypeId, seed: number) => void, n = 6) => BLOCK_TYPE_IDS.forEach((t) => Array.from({ length: n }, (_, i) => f(t, i + 1)));
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
/** Everything unbreakable but the parts given. */
const only = (type: BlockTypeId, caps: BlockCapacities): BlockCapacities =>
  Object.fromEntries(Object.keys(BLOCK_CAPACITY[type]).map((k) => [k, caps[k as BlockPart] ?? 1e12]));

afterEach(() => {
  BLOCK_CALM.on = true;
});

describe("Spec 22 — building types", () => {
  test("BLDG-01: layout is seeded, tiles the faces and plan, and follows the type's table", () => {
    each((type, seed) => {
      const t = BLOCK_TYPES[type];
      const a = make(type, seed);
      const b = make(type, seed);
      expect(b.bays).toEqual(a.bays);
      expect(b.cells).toEqual(a.cells);
      expect(b.capRoof).toEqual(a.capRoof);
      const { nx, nz } = bayCounts(a);
      expect(a.cells.length).toBe(nx * nz);
      for (let f = 0; f < 4; f++) {
        const w = a.bays.filter((x) => x.face === f);
        expect(w.length).toBe(f % 2 ? nx : nz);
        const L = f % 2 ? a.width : a.depth;
        w.forEach((x, i) => expect(x.u - x.len / 2).toBeCloseTo(-L / 2 + i * x.len, 9));
        expect(w.reduce((s, x) => s + x.len, 0)).toBeCloseTo(L, 9);
      }
      // each bay backs onto the cell right behind it
      for (const w of a.bays) {
        const c = a.cells[w.cell]!;
        const [edge, along] = w.face % 2 ? [c.iz === (w.face === 1 ? nz - 1 : 0), c.x * (w.face === 3 ? 1 : -1)] : [c.ix === (w.face === 0 ? nx - 1 : 0), c.z * (w.face === 0 ? 1 : -1)];
        expect(edge).toBe(true);
        expect(along).toBeCloseTo(w.u, 9);
      }
      const front = a.bays.filter((w) => w.face === 3);
      expect(front.filter((w) => w.glass).length).toBe(t.glassEvery ? front.filter((_, k) => k % t.glassEvery === (t.glassEvery > 1 ? 1 : 0)).length : 0);
      const doors = a.bays.filter((w) => w.door);
      if (t.doors) {
        expect(doors.every((w) => w.face === t.doors!.face)).toBe(true);
        expect(doors.length).toBe(t.doors.count ?? Math.ceil((nx - 1) / t.doors.every!));
      } else expect(doors.length).toBe(0);
      expect(a.total.parapet).toBe(t.parapet > 0 ? a.bays.length : 0);
      expect(a.total.canopy).toBe(t.canopy > 0 ? front.length : 0);
      expect(a.crossWalls.length).toBe(a.rooms - 1);
      expect(a.total.hvac).toBe(t.hvacPer === "shop" ? a.rooms : t.hvacPer ? Math.max(1, Math.round((a.width * a.depth) / t.hvacPer)) : 0);
      expect(a.frames.length).toBe(t.family === "metal" ? nx + 1 : 0);
    });
  });

  test("BLDG-02: wall and roof coefficients by face, direction and zone; nearest samples", () => {
    // Zones: 4 corners, the rest of the rim, the field.
    each((type, seed) => {
      const b = make(type, seed, undefined, 0.4);
      const zones = [0, 1, 2].map((z) => b.cells.filter((c) => c.zone === z).length);
      expect(zones).toEqual([4, 2 * (b.nx + b.nz) - 8, (b.nx - 2) * (b.nz - 2)]);
      // samples: no farther than the spacing in plan, at roof height
      const at = (s: number) => worldToBlock(b, b.samples[s * 3]!, b.samples[s * 3 + 1]!, b.samples[s * 3 + 2]!);
      const n = b.samples.length / 3;
      for (const c of b.cells) {
        const d = Array.from({ length: n }, (_, s) => Math.hypot(at(s).x - c.x, at(s).z - c.z));
        expect(d[c.sample]!).toBeLessThanOrEqual(Math.min(...d) + 1e-6);
        expect(d[c.sample]!).toBeLessThanOrEqual(BLOCK_SAMPLE_SPACING);
        expect(at(c.sample).y).toBeCloseTo(b.height, 9);
      }
      const p = blockToWorld(b, 3, 2, -7);
      expect(worldToBlock(b, p.x, p.y, p.z).z).toBeCloseTo(-7, 9);
    }, 2);
    // Loads as failures report them: walls, a closed building, one direction at a time.
    for (let k = 0; k < 8; k++) {
      const dir = (k * Math.PI) / 4 + 0.1;
      const q = 0.5 * 1.2 * 30 * 30;
      const b = make("bigBox", 3, only("bigBox", { wall: 1e-3 }));
      const recs: BlockFailure[] = [];
      updateBlockBuilding(b, uniformWind(b, 30, dir), 0, 10, 0, (r) => r.part === "wall" && recs.push(r));
      for (const r of recs) {
        const w = b.bays[r.index]!;
        const cp = faceCp({ x: Math.cos(dir), z: Math.sin(dir) }, b.normals[w.face]!);
        if (!w.door && !w.glass) expect(r.load).toBeCloseTo(q * Math.abs(cp - CPI.enclosed), 3);
      }
      expect(recs.length).toBeGreaterThan(b.bays.length / 2);
    }
    // roofs: a closed building's first loss in each zone
    const q = 0.5 * 1.2 * 40 * 40;
    const t = BLOCK_TYPES.warehouse;
    for (const [part, cps, dead] of [["cover", BLOCK_CP.cover, 0], ["deck", BLOCK_CP.deck, t.deckDead], ["roof", BLOCK_CP.roof, t.roofDead]] as const) {
      const b = make("warehouse", 2, only("warehouse", { [part]: 1e-3 }));
      const seen = new Map<number, number>();
      updateBlockBuilding(b, uniformWind(b, 40, 1), 0, 10, 0, (r) => r.part === part && !seen.has(b.cells[r.index]!.zone) && seen.set(b.cells[r.index]!.zone, r.load));
      for (const z of [0, 1, 2]) expect(seen.get(z)).toBeCloseTo(roofUplift(q, cps[z]!, CPI.enclosed, 0, dead), 3);
    }
  });

  test("BLDG-03: each shop has its own internal pressure; a big box is one room", () => {
    const b = make("stripMall", 4);
    expect(b.rooms).toBeGreaterThan(3);
    const u = { x: 0, z: 1 }; // onto the front (face 3)
    const cpAt = (_: number, f: number) => faceCp(u, b.normals[f]!);
    const area = new Float64Array(b.rooms);
    const sum = new Float64Array(b.rooms);
    const i = b.bays.findIndex((w) => w.glass && w.room === 1);
    b.bayState[i]! |= BAY.glass;
    roomOpenings(b, cpAt, area, sum);
    expect(roomCpi(area[1]!, sum[1]!)).toBeCloseTo(CPI.dominantOpeningFactor * CP.windward, 9);
    for (const r of [0, 2]) expect(roomCpi(area[r]!, sum[r]!)).toBe(CPI.enclosed);
    // with the wall between them down, the two shops share it
    b.crossDown[1] = 1;
    roomOpenings(b, cpAt, area, sum);
    expect(roomCpi(area[2]!, sum[2]!)).toBeCloseTo(CPI.dominantOpeningFactor * CP.windward, 9);
    expect(roomCpi(area[0]!, sum[0]!)).toBe(CPI.enclosed);
    expect(make("bigBox").rooms).toBe(1);
  });

  test("BLDG-04: failures are permanent, the DOD never drops, and runs repeat", () => {
    each((type, seed) => {
      const run = () => {
        const b = make(type, seed, undefined, 0.3);
        const log: string[] = [];
        const rng = createRng(seed + 90);
        let dod = 0;
        let bits = 0;
        for (let k = 0; k < 120; k++) {
          updateBlockBuilding(b, uniformWind(b, 20 + 60 * Math.sin((k / 120) * Math.PI), rng() * 6), 1500 * rng(), 1 / 30, k, (r) => log.push(`${r.part}${r.index}@${r.time}`));
          const now = [...b.bayState, ...b.cellState].reduce((s, v) => s + v.toString(2).replaceAll("0", "").length, 0);
          expect(now).toBeGreaterThanOrEqual(bits);
          expect(b.dod).toBeGreaterThanOrEqual(dod);
          bits = now;
          dod = b.dod;
        }
        expect(new Set(log.map((s) => s.split("@")[0])).size).toBe(log.length); // nothing fails twice
        return log;
      };
      const a = run();
      expect(a.length).toBeGreaterThan(5);
      expect(run()).toEqual(a);
    }, 3);
  });

  test("BLDG-05: what falls with what", () => {
    each((type, seed) => {
      const b = make(type, seed, undefined, 0.2);
      blockRamp(b, seed, 60, 190);
      const count = { ...b.lost };
      expect(b.roofDown).toBeGreaterThan(0);
      b.cells.forEach((c, i) => {
        const st = b.cellState[i]!;
        if (st & CELL.roof) expect(st & (CELL.deck | CELL.cover | CELL.hvac)).toBe(CELL.deck | CELL.cover | CELL.hvac);
        if (c.bearsOn.some((w) => b.bayState[w]! & BAY.wall)) expect(st & CELL.roof).toBe(CELL.roof);
      });
      b.bays.forEach((_, i) => b.bayState[i]! & BAY.wall && expect(b.bayState[i]).toBe(63));
      // the running counts match the state
      expect(b.cells.filter((_, i) => b.cellState[i]! & CELL.roof).length).toBe(b.roofDown);
      expect(count.glass).toBe(b.bays.filter((w, i) => w.glass && b.bayState[i]! & BAY.glass).length);
      expect(count.door).toBe(b.bays.filter((w, i) => w.door && b.bayState[i]! & BAY.door).length);
      if (b.total.hvac) expect(count.hvac).toBe(b.cells.filter((c, i) => c.hvac && b.cellState[i]! & CELL.hvac).length);
    });
  });

  test("BLDG-06: walls stand by the roof", () => {
    const t = BLOCK_TYPES.bigBox;
    const b = make("bigBox", 2);
    const mid = b.bays.findIndex((w) => w.face === 3 && w.braces.length === 0);
    const corner = b.bays.findIndex((w) => w.face === 3 && w.braces.length > 0);
    const top = (i: number) => pTop(b.capWall[i]!, b.height);
    const free = (i: number) => pFree(b.capWall[i]!, b.height, t.wallWeight, t.wallThickness, t.baseStrength);
    expect(bayCapacity(b, mid)).toBeCloseTo(top(mid), 6);
    for (const i of [mid, corner]) b.cellState[b.bays[i]!.cell]! |= CELL.roof;
    expect(bayCapacity(b, mid)).toBeCloseTo(free(mid), 6);
    expect(free(mid)).toBeLessThan(0.2 * top(mid));
    expect(bayCapacity(b, corner)).toBeCloseTo(BLOCK_FACTORS.sideBraced * top(corner), 6);
    b.bayState[b.bays[corner]!.braces[0]!]! |= BAY.wall;
    expect(bayCapacity(b, corner)).toBeCloseTo(free(corner), 6);

    // In a ramp: walls go after the roof behind them; with the roof held they last much longer.
    const ratio: number[] = [];
    const after: number[] = [];
    for (let seed = 1; seed <= 9; seed++) {
      const spec = randomBlockSpec("bigBox", 0, createRng(seed), 0, 0, 0);
      const dir = seed;
      const a = createBlockBuilding(spec);
      const recs: BlockFailure[] = [];
      blockRamp(a, dir, 60, 260, (r) => recs.push(r));
      // order of failures, not times: a wall takes the cell it carries down at the same moment,
      // but after it (a cell before its wall was lifted off, or came down with the roof around it)
      const roofAt = new Map(recs.flatMap((r, k) => (r.part === "roof" ? [[r.index, k] as const] : [])));
      const own = recs.flatMap((r, k) => (r.part === "wall" ? [{ r, k }] : []));
      after.push(own.filter(({ r, k }) => (roofAt.get(a.bays[r.index]!.cell) ?? Infinity) < k).length / own.length);
      const quarter = (list: BlockFailure[]) => list.filter((r) => r.part === "wall")[Math.ceil(a.bays.length / 4) - 1]?.time ?? 280;
      const held = createBlockBuilding(spec, { ...a.base, roof: 1e12 });
      const heldRecs: BlockFailure[] = [];
      blockRamp(held, dir, 60, 279, (r) => heldRecs.push(r));
      ratio.push(quarter(heldRecs) / quarter(recs));
    }
    expect(median(after)).toBeGreaterThan(0.9);
    expect(median(ratio)).toBeGreaterThanOrEqual(1.2);
  });

  test("BLDG-07: an opening on the windward side helps the roof go", () => {
    for (const type of ["stripMall", "bigBox", "warehouse"] as const)
      for (let seed = 1; seed <= 5; seed++) {
        const front = type === "bigBox" ? 1 : 3;
        const dir = front === 3 ? Math.PI / 2 : -Math.PI / 2; // blowing onto that face
        const caps = only(type, { roof: BLOCK_CAPACITY[type].roof! });
        const firstRoof = (open: boolean) => {
          const b = make(type, seed, caps);
          if (open) b.bays.forEach((w, i) => w.face === front && (w.glass || w.door) && (b.bayState[i]! |= w.glass ? BAY.glass : BAY.door));
          let t = Infinity;
          blockRamp(b, dir, 40, 280, (r) => r.part === "roof" && (t = Math.min(t, r.time)));
          return t;
        };
        expect(firstRoof(true)).toBeLessThan(firstRoof(false));
      }
  });

  test("BLDG-08: DODs follow the rule tables; damage tables match the spec", () => {
    each((type, seed) => {
      const rules = DOD_RULES[BLOCK_TYPES[type].di]!;
      expect(rules.length).toBe(DAMAGE_INDICATORS[BLOCK_TYPES[type].di].rows.length);
      const rng = createRng(seed);
      // random states against a direct reading of the table
      for (let k = 0; k < 60; k++) {
        const st = make(type, seed);
        const p = rng();
        const hit = () => rng() < p * p;
        st.bays.forEach((w, i) => {
          if (hit()) (st.bayState[i] = 63);
          else st.bayState[i] = (w.glass && hit() ? BAY.glass : 0) | (w.door && hit() ? BAY.door : 0) | (hit() ? BAY.trim : 0) | (hit() ? BAY.parapet : 0) | (w.canopy && hit() ? BAY.canopy : 0);
        });
        st.cells.forEach((_, i) => (st.cellState[i] = hit() ? 15 | (rng() < 0.7 ? CELL.lifted : 0) : hit() ? CELL.deck | CELL.cover : hit() ? CELL.cover : 0));
        st.crossWalls.forEach((_, i) => (st.crossDown[i] = hit() ? 1 : 0));
        const third = (ix: number) => Math.floor((3 * ix) / st.nx);
        const wall = (i: number) => (st.bayState[i]! & BAY.wall ? 1 : 0);
        const end = (w: { face: number }) => w.face % 2 === 0 && st.total.endWall > 0;
        // [lost?] of every item a measure covers, in the whole building or one third
        const items = (of: string, s: number | null): number[] => {
          const inS = (ix: number) => s === null || third(ix) === s;
          const col = (w: { cell: number }) => st.cells[w.cell]!.ix;
          if (of === "anyWall" || of === "wall" || of === "endWall")
            return st.bays.flatMap((w, i) => (st.total.wall && inS(col(w)) && (of === "anyWall" || end(w) === (of === "endWall")) ? [wall(i)] : []));
          if (of === "crossWall") return st.crossWalls.flatMap((w, i) => (inS(w.left) && inS(w.right) ? [st.crossDown[i]!] : []));
          const bit = { roofDown: CELL.roof, roofLifted: CELL.lifted, cover: CELL.cover, deck: CELL.deck, hvac: CELL.hvac }[of];
          if (bit) return st.cells.flatMap((c, i) => (inS(c.ix) && (of !== "hvac" || c.hvac) && (of !== "cover" || st.total.cover) ? [st.cellState[i]! & bit ? 1 : 0] : []));
          const b2 = { glass: BAY.glass, door: BAY.door, trim: BAY.trim, parapet: BAY.parapet, canopy: BAY.canopy }[of];
          return b2 ? st.bays.flatMap((w, i) => ((of === "glass" ? w.glass : of === "door" ? w.door : of === "canopy" ? w.canopy : of !== "parapet" || st.total.parapet) ? [st.bayState[i]! & b2 ? 1 : 0] : [])) : [];
        };
        for (const part of ["trim", "cover", "glass", "door", "deck", "parapet", "canopy", "hvac", "wall", "endWall", "crossWall"] as const) st.lost[part] = items(part, null).reduce((x, y) => x + y, 0);
        st.roofDown = items("roofDown", null).reduce((x, y) => x + y, 0);
        st.roofLifted = items("roofLifted", null).reduce((x, y) => x + y, 0);
        let want = 0;
        rules.forEach((rows, d) => {
          const holds = rows.some((r) =>
            (r.section ? [0, 1, 2] : [null]).some((s) => {
              const parts = r.all.map((c) => ({ c, of: items(c.of, s) })).filter((x) => x.of.length);
              return parts.length > 0 && parts.every(({ c, of }) => {
                const share = of.reduce((x, y) => x + y, 0) / of.length;
                return c.share ? share >= c.share - 1e-9 : share > 0;
              });
            }),
          );
          if (holds) want = d + 1;
        });
        if (type !== "metalBuilding") expect(blockDod(st)).toBe(want);
      }
      // frames count over the whole building
      if (type === "metalBuilding") {
        const m = make(type, seed);
        for (const [part, d] of [["door", 2], ["panel", 3], ["anchorage", 4], ["purlin", 5], ["bracing", 6], ["frame", 7]] as const) {
          m.lost[part] = 1;
          expect(blockDod(m)).toBe(d);
        }
        m.lost.frame = Math.ceil(0.75 * m.frames.length) - 1;
        expect(blockDod(m)).toBe(7);
        m.lost.frame++;
        expect(blockDod(m)).toBe(8);
      }
    }, 3);
    const row = (di: DiId, d: number) => {
      const r = DAMAGE_INDICATORS[di].rows[d - 1]!;
      return [r.expected, r.lower, r.upper];
    };
    expect(row(10, 7)).toEqual([122, 103, 143]);
    expect(row(12, 5)).toEqual([134, 114, 157]);
    expect(row(21, 4)).toEqual([117, 96, 135]);
    expect(row(23, 6)).toEqual([124, 102, 144]);
    expect(row(19, 10)).toEqual([228, 190, 290]);
    expect(row("C-3", 4)).toEqual([115, 93, 137]);
    for (const di of Object.values(DAMAGE_INDICATORS))
      di.rows.forEach((r, i) => {
        expect(r.dod).toBe(i + 1);
        expect(r.lower).toBeLessThan(r.expected);
        expect(r.expected).toBeLessThan(r.upper);
        if (i) expect(r.expected).toBeGreaterThanOrEqual(di.rows[i - 1]!.expected);
      });
  });

  test("BLDG-10: weak buildings go sooner, strong ones later; survey speeds by class", () => {
    for (const type of BLOCK_TYPE_IDS) {
      const di = BLOCK_TYPES[type].di;
      const structural = [...new Set(Object.values(BLOCK_CALIBRATION_DOD[type]))].filter((d) => d > 3);
      const med = (cls: "weak" | "standard" | "strong") => {
        const runs = Array.from({ length: 41 }, (_, i) => blockRamp(make(type, i + 1, undefined, 0, cls), i, 40, 220));
        return structural.map((d) => median(runs.map((r) => r[d]!)));
      };
      const [w, s, g] = [med("weak"), med("standard"), med("strong")];
      structural.forEach((_, i) => {
        expect(w[i]!).toBeLessThan(s[i]!);
        expect(s[i]!).toBeLessThan(g[i]!);
      });
      const r = DAMAGE_INDICATORS[di].rows[4]!;
      expect([surveyMph(di, 5, "weak"), surveyMph(di, 5, "standard"), surveyMph(di, 5, "strong")]).toEqual([r.lower, r.expected, r.upper]);
      expect(surveyMph(di, 0, "standard")).toBeNull();
    }
  });

  test("BLDG-10: a strong store's broken glass is rated at the expected value (v1.4)", () => {
    const stores = [10, 11] as const;
    for (const di of stores) {
      const r = DAMAGE_INDICATORS[di].rows[2]!;
      expect(r.text).toMatch(/^Broken/);
      expect([surveyMph(di, 3, "weak"), surveyMph(di, 3, "standard"), surveyMph(di, 3, "strong")]).toEqual([r.lower, r.expected, r.expected]);
      expect(rowEstimate(r, "strong").basis).toContain("debris");
      expect(rowEstimate(r, "strong").high).toBe(efRating(mphToMs(r.upper)));
    }
    // Only glass rows: a store's roof and walls still say how well it was built.
    for (const di of [2, ...stores] as const)
      for (const r of DAMAGE_INDICATORS[di].rows) expect(surveyMph(di, r.dod, "strong")).toBe(r.dod === 3 ? r.expected : r.upper);
  });

  test("BLDG-11: the calm screen changes nothing", () => {
    each((type, seed) => {
      const run = (on: boolean) => {
        BLOCK_CALM.on = on;
        const b = make(type, seed, undefined, seed);
        const rng = createRng(seed);
        const log: BlockFailure[] = [];
        const w = new Float64Array(b.samples.length);
        for (let k = 0; k < 200; k++) {
          const v = 15 + 65 * Math.sin((k / 200) * Math.PI) ** 2;
          for (let i = 0; i < w.length; i += 3) w.set([v * Math.cos(k / 40 + i) * (0.5 + rng()), 5 * rng(), v * Math.sin(k / 40 + i) * (0.5 + rng())], i);
          updateBlockBuilding(b, w, 4000 * Math.sin((k / 200) * Math.PI) ** 8, 1 / 30, k, (r) => log.push(r));
        }
        return { log, dod: b.dod };
      };
      const a = run(false);
      expect(a.log.length).toBeGreaterThan(5);
      expect(run(true)).toEqual(a);
    }, 4);
    const b = make("bigBox");
    const s = blockScreen(b);
    expect(s.inside).toBeGreaterThan(200); // a breeze skips the building
    expect(updateBlockBuilding(b, uniformWind(b, 15, 1), 0, 1, 0)).toBe(false);
  });

  test("BLDG-16: metal frames: load goes with the cladding, and collapse runs along the building", () => {
    const b = make("metalBuilding", 3);
    const q = 1500;
    const full = frameLoad(b, 2, q, 1);
    const bays = b.frames[2]!.bays;
    b.bayState[bays.find((i) => b.bays[i]!.face === 3)!]! |= BAY.wall;
    const less = frameLoad(b, 2, q, 1);
    expect(less).toBeLessThan(full);
    for (const i of bays) b.bayState[i]! |= BAY.wall;
    expect(frameLoad(b, 2, q, 1)).toBeCloseTo(q * (1.3 * BLOCK_CP.strippedBay + BLOCK_CP.bareFrame), 6);

    const cap = frameCapacity(b, 2);
    b.frameDown[1] = 1;
    expect(frameCapacity(b, 2)).toBeCloseTo(cap, 6); // braced: the neighbor's fall doesn't matter
    b.bracingDown = true;
    expect(frameCapacity(b, 2)).toBeCloseTo(cap * BLOCK_FACTORS.fallenNeighbor, 4);
    b.anchorDown[2] = 1;
    expect(frameCapacity(b, 2)).toBeCloseTo(cap * BLOCK_FACTORS.fallenNeighbor * BLOCK_FACTORS.unanchored, 4);

    // One weak frame, no bracing left: the wind that fells it takes its neighbors in turn.
    const run = (braced: boolean) => {
      const m = make("metalBuilding", 5, { ...only("metalBuilding", {}), frame: 2300 });
      m.capFrame.fill(2300);
      m.capFrame[3] = 1500; // between the braced bays
      m.bracingDown = !braced;
      m.screen = blockScreen(m);
      const order: number[] = [];
      const v = Math.sqrt((2 * 1600) / (1.45 * 1.2));
      updateBlockBuilding(m, uniformWind(m, v, Math.PI / 2), 0, 1, 0, (r) => r.part === "frame" && order.push(r.index));
      return { order, n: m.frames.length };
    };
    expect(run(true).order).toEqual([3]);
    const loose = run(false);
    expect(loose.order[0]).toBe(3);
    expect(loose.order.length).toBe(loose.n);
    for (const f of loose.order.slice(1)) expect([f - 1, f + 1].some((k) => loose.order.indexOf(k) >= 0 && loose.order.indexOf(k) < loose.order.indexOf(f))).toBe(true);
  });

  test("BLDG-22: no roof stands on nothing: three wall lines or more hold every patch, or it comes down", () => {
    const types = BLOCK_TYPE_IDS.filter((t) => BLOCK_TYPES[t].family === "box");
    /** Worked out apart from the model: the standing patches and the wall lines each still has. */
    const loose = (b: BlockBuilding): number => {
      const up = new Set(b.cells.flatMap((_, i) => (b.cellState[i]! & CELL.roof ? [] : [i])));
      let n = 0;
      while (up.size) {
        const patch = new Set<number>();
        const todo = [up.values().next().value!];
        while (todo.length) {
          const c = todo.pop()!;
          if (!up.delete(c)) continue;
          patch.add(c);
          todo.push(...b.cells[c]!.neighbors);
        }
        const lines = [0, 1, 2, 3].filter((f) => b.bays.some((w, i) => w.face === f && !(b.bayState[i]! & BAY.wall) && patch.has(w.cell)));
        const cross = b.crossWalls.filter((w, i) => !b.crossDown[i] && [...patch].some((c) => b.cells[c]!.ix === w.left || b.cells[c]!.ix === w.right)).length;
        const x = lines.filter((f) => f % 2 === 1).length;
        const z = lines.filter((f) => f % 2 === 0).length + cross;
        if (!x || !z || x + z < 3) n += patch.size;
      }
      return n;
    };
    let partly = 0;
    let fell = 0;
    for (const type of types)
      for (let seed = 1; seed <= 12; seed++) {
        const b = make(type, seed);
        const recs: BlockFailure[] = [];
        const w = new Float64Array(b.samples.length);
        for (let mph = 60; mph <= 220; mph += 2) {
          if (updateBlockBuilding(b, uniformWind(b, mphToMs(mph), seed * 0.53, w), 0, 10, mph, (r) => recs.push(r))) {
            expect(loose(b), `${type} ${seed} at ${mph} mph`).toBe(0);
            expect(unbracedRoof(b)).toEqual([]);
            if (b.roofDown > 0 && b.roofDown < b.cells.length) partly++;
            // joists from wall to wall: a line of cells goes whole
            if (!BLOCK_TYPES[type].columns)
              for (let ix = 0; ix < b.nx; ix++) expect(new Set(b.cells.flatMap((c, i) => (c.ix === ix ? [b.cellState[i]! & CELL.roof] : []))).size).toBe(1);
          }
        }
        fell += recs.filter((r) => r.part === "roof" && r.with === "wall").length;
        // Every cell that fell with its walls fell: it wasn't lifted.
        for (const r of recs) if (r.part === "roof" && r.with) expect(b.cellState[r.index]! & CELL.lifted).toBe(0);
      }
    expect(partly).toBeGreaterThan(30);
    expect(fell).toBeGreaterThan(100);

    // Taken wall by wall: a big box holds with three sides, and comes down, units and all, with two.
    const b = make("bigBox", 3);
    const side = (f: number) => b.bays.forEach((w, i) => w.face === f && (b.bayState[i] = 63));
    side(0);
    expect(unbracedRoof(b)).toEqual([]);
    side(1);
    expect(unbracedRoof(b).length).toBe(b.cells.length);
    // Columns: at every corner of the cells that isn't on a bearing wall.
    expect(blockColumns(b).length).toBe((b.nx - 1) * (b.nz - 1));
    const h = make("warehouse", 3);
    expect(blockColumns(h).length).toBe((h.nx + 1) * (h.nz - 1));
    for (const type of ["stripMall", "metalBuilding"] as const) expect(blockColumns(make(type))).toEqual([]);
    for (const c of blockColumns(h)) expect(c.cells.length).toBe(Math.abs(c.x) > h.width / 2 - 1e-6 ? 2 : 4);
  });

  test("BLDG-20: one color scale: the house DOD with the nearest expected wind", () => {
    const h = DAMAGE_INDICATORS[2].rows;
    for (const [id, di] of Object.entries(DAMAGE_INDICATORS)) {
      const key = (id === "C-3" ? id : Number(id)) as DiId;
      expect(equivalentHouseDod(key, 0)).toBe(0);
      let last = 0;
      for (const r of di.rows) {
        const e = equivalentHouseDod(key, r.dod);
        const gap = Math.abs(h[e - 1]!.expected - r.expected);
        for (const x of h) expect(gap).toBeLessThanOrEqual(Math.abs(x.expected - r.expected));
        expect(e).toBeGreaterThanOrEqual(last);
        last = e;
      }
    }
    expect(h.map((r) => equivalentHouseDod(2, r.dod))).toEqual(h.map((r) => r.dod));
  });

  test("calibrated strengths stay within 0.5–2 of their engineering values (Spec 22, Calibration)", () => {
    for (const t of BLOCK_TYPE_IDS)
      for (const [p, v] of Object.entries(BLOCK_CAPACITY[t]) as [BlockPart, number][]) {
        const r = v / BLOCK_ENGINEERING[t][p]!;
        expect(r, `${t} ${p}`).toBeGreaterThanOrEqual(0.5);
        expect(r, `${t} ${p}`).toBeLessThanOrEqual(2);
      }
  });

  test("bays count under their own part", () => {
    const w = make("warehouse");
    expect(bayPart(w, 0)).toBe("endWall");
    expect(bayPart(w, w.bays.findIndex((x) => x.face === 3))).toBe("wall");
    expect(bayPart(make("metalBuilding"), 0)).toBe("panel");
    expect(mphToMs(100)).toBeCloseTo(44.704, 3);
  });
});
