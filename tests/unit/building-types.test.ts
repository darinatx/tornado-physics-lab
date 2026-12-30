import { createHash } from "node:crypto";
import { afterEach, describe, expect, test } from "vitest";
import { BLOCK_CALIBRATION_DOD, BLOCK_CAPACITY, BLOCK_CP, BLOCK_ENGINEERING, BLOCK_FACTORS, BLOCK_SAMPLE_SPACING, BLOCK_TYPE_IDS, BLOCK_TYPES, BUILDING_KINDS, DOD_RULES, ENTRY, roofCps, UNIT } from "../../src/config/blockTypes";
import type { BlockCapacities, BlockPart, BlockTypeId, DamageRule } from "../../src/config/blockTypes";
import { CP, CPI } from "../../src/config/buildings";
import { DAMAGE_INDICATORS } from "../../src/config/damageIndicators";
import type { DiId } from "../../src/config/damageIndicators";
import { bayOpening } from "../../src/core/blocks/contact";
import { bayPart, BLOCK_CALM, blockDod, blockScreen, createBlockBuilding, createBlocks, faceCos, rateBuilding, updateBlockBuilding } from "../../src/core/blocks/damage";
import { bayCenter, bayCounts, blockColumns, blockToWorld, buildingSpecs, entryPlace, randomBlockSpec, unbracedRoof, withBeside, worldToBlock } from "../../src/core/blocks/layout";
import { bayCapacity, frameCapacity, frameLoad, frameShear, pFree, pTop, roofUplift, roomCpi, roomOpenings } from "../../src/core/blocks/loads";
import { blockRamp, uniformWind } from "../../src/core/blocks/passes";
import { blockReport, buildingLosses, destroyedFrom, equivalentHouseDod, isDestroyed, surveyMph } from "../../src/core/blocks/rating";
import { BAY, BAY_GONE, CELL, CELL_GONE } from "../../src/core/blocks/types";
import type { BlockBuilding, BlockFailure } from "../../src/core/blocks/types";
import { rowEstimate } from "../../src/core/damage/building";
import { faceCp } from "../../src/core/damage/loads";
import { efRating, mphToMs } from "../../src/core/wind/efScale";
import { mixedTownPlan } from "../../src/sim/mixedTown";
import { createRng } from "../../src/sim/rng";

/** The types built of bays and cells. Round ones, bins and silos: `grain-bins.test.ts` (Spec 25). */
const SQUARE = BLOCK_TYPE_IDS.filter((t) => !BLOCK_TYPES[t].round);
/** The types whose parts all stay in place: a mobile home may leave its site whole. */
const FIXED = SQUARE.filter((t) => !BLOCK_TYPES[t].unit);
const FRAMED = SQUARE.filter((t) => BLOCK_TYPES[t].family === "framed");
const GLASS_SIDES = (type: BlockTypeId) => BLOCK_TYPES[type].glassFaces ?? [3];
const make = (type: BlockTypeId, seed = 1, caps?: BlockCapacities, yaw = 0, cls: "weak" | "standard" | "strong" = "standard") =>
  createBlockBuilding(randomBlockSpec(type, 0, createRng(seed), 0, 0, yaw, cls), caps);
const each = (f: (t: BlockTypeId, seed: number) => void, n = 6) => SQUARE.forEach((t) => Array.from({ length: n }, (_, i) => f(t, i + 1)));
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
      expect(a.stories).toBeGreaterThanOrEqual(t.stories?.[0] ?? 1);
      expect(a.stories).toBeLessThanOrEqual(t.stories?.[1] ?? 1);
      expect(a.cells.length).toBe(a.stories * nx * nz);
      // Stories are numbered from the top; each has its own ring of walls and its lid over them.
      for (let story = 0; story < a.stories; story++) for (let f = 0; f < 4; f++) {
        const w = a.bays.filter((x) => x.face === f && x.story === story);
        for (const x of w) expect(x.y0).toBeCloseTo(a.floorY + (a.stories - 1 - story) * t.height, 9);
        for (const c of a.cells.filter((x) => x.story === story)) expect(c.y).toBeCloseTo(a.floorY + (a.stories - story) * t.height, 9);
        expect(w.length).toBe(f % 2 ? nx : nz);
        const L = f % 2 ? a.width : a.depth;
        w.forEach((x, i) => expect(x.u - x.len / 2).toBeCloseTo(-L / 2 + i * x.len, 9));
        expect(w.reduce((s, x) => s + x.len, 0)).toBeCloseTo(L, 9);
      }
      // each bay backs onto the cell right behind it
      for (const w of a.bays) {
        const c = a.cells[w.cell]!;
        expect(c.story).toBe(w.story);
        const [edge, along] = w.face % 2 ? [c.iz === (w.face === 1 ? nz - 1 : 0), c.x * (w.face === 3 ? 1 : -1)] : [c.ix === (w.face === 0 ? nx - 1 : 0), c.z * (w.face === 0 ? 1 : -1)];
        expect(edge).toBe(true);
        expect(along).toBeCloseTo(w.u, 9);
      }
      const ground = a.bays.filter((w) => w.story === a.stories - 1);
      const front = ground.filter((w) => w.face === 3);
      for (let f = 0; f < 4; f++)
        for (let story = 0; story < a.stories; story++) {
          const side = a.bays.filter((w) => w.face === f && w.story === story);
          const glazed = t.glassEvery > 0 && GLASS_SIDES(type).includes(f) && (!t.glassTop || story === 0);
          expect(side.map((w) => w.glass)).toEqual(side.map((w, k) => glazed && !w.door && k % t.glassEvery === (t.glassEvery > 1 ? 1 : 0)));
        }
      const doors = a.bays.filter((w) => w.door);
      if (t.doors) {
        expect(doors.every((w) => w.face === t.doors!.face && w.story === a.stories - 1)).toBe(true);
        expect(doors.length).toBe(t.doors.count ?? Math.ceil((nx - 1) / t.doors.every!));
      } else expect(doors.filter((w) => !w.gate).length).toBe(0); // (a barn's wide door: FARM-01)
      expect(a.total.parapet).toBe(t.parapet > 0 ? a.bays.length / a.stories : 0);
      expect(a.total.canopy).toBe(t.canopy > 0 ? (t.canopyBays ?? front.length) : 0);
      expect(a.total.veneer).toBe(t.veneerWeight ? a.bays.length : 0);
      expect(a.total.floor).toBe(t.family === "framed" ? 0 : (a.stories - 1) * nx * nz); // (a frame's floors stay)
      expect(a.total.spire).toBe(t.spire ? 1 : 0);
      if (t.family !== "framed") expect(a.crossWalls.length).toBe(a.rooms - a.stories);
      else {
        // Each story is one compartment, divided by light walls.
        expect(a.rooms).toBe(a.stories);
        expect(a.crossWalls.length % a.stories).toBe(0);
        expect(a.crossWalls.length > 0).toBe(!!t.shopBays);
      }
      expect(a.total.frame).toBe(BLOCK_CAPACITY[type].frame ? Math.max(1, a.frames.length) : 0);
      expect(a.rise).toBeCloseTo(((t.pitch ?? 0) * a.depth) / 2, 9);
      expect(a.total.hvac).toBe(t.hvacPer === "shop" ? a.rooms : t.hvacPer ? Math.max(1, Math.round((a.width * a.depth) / t.hvacPer)) : 0);
      expect(a.frames.length).toBe(t.family === "metal" ? nx + 1 : 0);
    });
  });

  test("BLDG-01: overhead doors side by side stand one bay from the corner at the end they are asked for (v1.23), and nowhere else does anything change", () => {
    for (const type of ["bigBox", "warehouse", "metalBuilding"] as const)
      for (const docks of [3, -3, 1, -2]) {
        const spec = { ...randomBlockSpec(type, 1, createRng(4), 0, 0, 0), docks };
        const { bays } = createBlockBuilding(spec);
        const { nx } = bayCounts(spec);
        const at = bays.filter((w) => w.door).map((w) => ({ face: w.face, x: bayCenter(spec, w, 0).x * Math.sign(docks) })).sort((a, b) => b.x - a.x);
        expect(at.length, type).toBe(Math.abs(docks));
        const bay = spec.width / nx;
        at.forEach((d, k) => {
          expect(d.face).toBe(BLOCK_TYPES[type].doors!.face);
          expect(d.x).toBeCloseTo(spec.width / 2 - (k + 1.5) * bay, 6);
        });
      }
  });

  test("BLDG-01: an entry door goes in the wall between the windows, as near as there is room, or in a storefront's glass (v1.24); it changes nothing else of a building", () => {
    each((type, seed) => {
      const b = make(type, seed);
      for (let face = 0; face < 4; face++) {
        const long = face % 2 === 0 ? b.depth : b.width;
        const open = b.bays.flatMap((w, i) => { const o = w.face === face && w.story === b.stories - 1 && w.y0 < 1 ? bayOpening(b, i) : null; return o ? [{ u: w.u + o.u, half: o.half, glass: w.glass }] : []; });
        for (const f of [-0.4, -0.1, 0, 0.25]) {
          const { u, glass } = entryPlace(b, face, f * long, ENTRY.width);
          expect(Math.abs(u) + ENTRY.width / 2, `${type} ${face}`).toBeLessThan(long / 2);
          const over = open.filter((o) => Math.abs(o.u - u) < o.half + ENTRY.width / 2 + ENTRY.beside - 1e-9);
          if (b.type === "churchSteeple") continue;
          if (glass) expect(over.map((o) => o.u)).toEqual([u]);
          else expect(over, `${type} ${face} at ${u}`).toEqual([]);
          // Nothing nearer has room.
          if (!glass) for (let v = -Math.abs(u - f * long) + 0.02; v < Math.abs(u - f * long) - 0.02; v += 0.05) expect(open.some((o) => Math.abs(o.u - f * long - v) < o.half + ENTRY.width / 2 + ENTRY.beside) || Math.abs(f * long + v) + ENTRY.width / 2 + ENTRY.beside > long / 2, `${type} ${face}`).toBe(true);
        }
      }
      const { entries, ...with_ } = createBlockBuilding({ ...randomBlockSpec(type, 1, createRng(seed)), entries: [{ face: 3, u: 0, width: ENTRY.width }] });
      expect(entries).toHaveLength(1);
      expect(with_).toEqual(createBlockBuilding(randomBlockSpec(type, 1, createRng(seed))));
    });
  });

  test("BLDG-02: wall and roof coefficients by face, direction and zone; nearest samples", () => {
    // Zones: 4 corners, the rest of the rim, the field.
    each((type, seed) => {
      const b = make(type, seed, undefined, 0.4);
      const zones = [0, 1, 2].map((z) => b.cells.filter((c) => c.zone === z && c.story === 0).length);
      expect(zones).toEqual([4, 2 * (b.nx + b.nz) - 8, (b.nx - 2) * (b.nz - 2)]);
      // samples: no farther than the spacing in plan, at roof height; a framed building's walls take the
      // wind at theirs (BLDG-18)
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
    // A gable's roof has two slopes and coefficients of its own, by its pitch (ASCE 7-10 Fig. 30.4-2B, C).
    expect(roofCps(BLOCK_TYPES.warehouse)).toBe(BLOCK_CP);
    expect(roofCps(BLOCK_TYPES.apartments).cover).toEqual([-2.6, -1.7, -0.9]);
    expect(roofCps(BLOCK_TYPES.churchNave).roof).toEqual([-1.0, -1.0, -0.8]);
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

  test("BLDG-04: the mixed town's buildings draw their strengths in the order they always have: another order is another town", () => {
    const h = createHash("sha1");
    for (const s of mixedTownPlan(3).blocks) {
      // (Every base strength 1, so that what is left is the draws: a new calibration changes nothing here.)
      const b = createBlockBuilding(s, Object.fromEntries(Object.keys(BLOCK_CAPACITY[s.type]).map((k) => [k, 1])) as BlockCapacities);
      for (const c of [b.capWall, b.capGlass, b.capDoor, b.capParapet, b.capTrim, b.capCanopy, b.capCover, b.capDeck, b.capHvac, b.capRoof, b.capCross, b.capAnchor, b.capFrame, b.capVeneer])
        h.update(new Uint8Array(c.buffer, c.byteOffset, c.byteLength));
    }
    // From the code before farm buildings came (60739ee), whose first version drew the doors first and shuffled every building with one.
    expect(h.digest("hex").slice(0, 12)).toBe("165388f28cbb");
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
      // (A mobile home here is chained down, so that it comes apart where it is.)
      const b = make(type, seed, undefined, 0.2);
      if (BLOCK_TYPES[type].unit) Object.assign(b, { capTies: 1e9 });
      if (BLOCK_TYPES[type].family === "framed") b.capFrame[0] = 1e9; // (the ramp ends at the last DOD)
      blockRamp(b, seed, 60, 280);
      const count = { ...b.lost };
      expect(b.roofDown).toBeGreaterThan(0);
      b.cells.forEach((c, i) => {
        const st = b.cellState[i]!;
        if (st & CELL.roof) expect(st & (CELL.deck | CELL.cover | CELL.hvac)).toBe(CELL.deck | CELL.cover | CELL.hvac);
        if (c.bearsOn.some((w) => b.bayState[w]! & BAY.wall)) expect(st & CELL.roof).toBe(CELL.roof);
      });
      b.bays.forEach((_, i) => b.bayState[i]! & BAY.wall && expect(b.bayState[i]).toBe(BAY_GONE));
      // the running counts match the state
      expect(b.cells.filter((c, i) => c.story === 0 && b.cellState[i]! & CELL.roof).length).toBe(b.roofDown);
      expect(b.cells.filter((c, i) => c.story > 0 && b.cellState[i]! & CELL.roof).length).toBe(count.floor);
      expect(count.glass).toBe(b.bays.filter((w, i) => w.glass && b.bayState[i]! & BAY.glass).length);
      // (A farm building's wide door counts once for all its bays.)
      expect(count.door).toBe(b.bays.filter((w, i) => w.door && (!w.gate || w.gate.bays[0] === i) && b.bayState[i]! & BAY.door).length);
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
      const rules = DOD_RULES[type];
      expect(rules.length).toBe(DAMAGE_INDICATORS[BLOCK_TYPES[type].di].rows.length);
      const rng = createRng(seed);
      // random states against a direct reading of the table
      for (let k = 0; k < 60; k++) {
        const st = make(type, seed);
        const p = rng();
        const hit = () => rng() < p * p;
        st.bays.forEach((w, i) => {
          if (hit()) (st.bayState[i] = BAY_GONE);
          else st.bayState[i] = (hit() ? BAY.veneer : 0) | (w.glass && hit() ? BAY.glass : 0) | (w.door && hit() ? BAY.door : 0) | (hit() ? BAY.trim : 0) | (hit() ? BAY.parapet : 0) | (w.canopy && hit() ? BAY.canopy : 0);
        });
        st.cells.forEach((_, i) => (st.cellState[i] = hit() ? (CELL_GONE & ~CELL.lifted) | (rng() < 0.7 ? CELL.lifted : 0) : hit() ? CELL.deck | CELL.cover : hit() ? CELL.cover : 0));
        st.crossWalls.forEach((_, i) => (st.crossDown[i] = hit() ? 1 : 0));
        for (const part of ["slide", "roll", "shell", "chassis", "wreck", "spire", "frame"] as const) if (st.total[part] === 1) st.lost[part] = hit() ? 1 : 0;
        const third = (ix: number) => Math.floor((3 * ix) / st.nx);
        const wall = (i: number) => (st.bayState[i]! & BAY.wall ? 1 : 0);
        const end = (w: { face: number }) => w.face % 2 === 0 && st.total.endWall > 0;
        // [lost?] of every item a measure covers, in the whole building or one third
        const items = (of: string, s: number | null): number[] => {
          const inS = (ix: number) => s === null || third(ix) === s;
          const col = (w: { cell: number }) => st.cells[w.cell]!.ix;
          if (of === "topWall" || of === "topTwoWalls") return st.bays.flatMap((w, i) => (inS(col(w)) && w.story < (of === "topWall" ? 1 : 2) ? [wall(i)] : []));
          if (of === "topCross") return st.crossWalls.flatMap((w, i) => (!w.story && inS(w.left) && inS(w.right) ? [st.crossDown[i]!] : []));
          if (["slide", "roll", "shell", "chassis", "wreck", "spire", "frame"].includes(of)) return st.total[of as BlockPart] ? [st.lost[of as BlockPart]] : [];
          if (of === "anyWall" || of === "wall" || of === "endWall")
            return st.bays.flatMap((w, i) => (st.total.wall && inS(col(w)) && (of === "anyWall" || end(w) === (of === "endWall")) ? [wall(i)] : []));
          if (of === "crossWall") return st.crossWalls.flatMap((w, i) => (inS(w.left) && inS(w.right) ? [st.crossDown[i]!] : []));
          const bit = { roofDown: CELL.roof, roofLifted: CELL.lifted, cover: CELL.cover, deck: CELL.deck, hvac: CELL.hvac }[of];
          if (bit) return st.cells.flatMap((c, i) => (c.story === 0 && inS(c.ix) && (of !== "hvac" || c.hvac) && (of !== "cover" || st.total.cover) ? [st.cellState[i]! & bit ? 1 : 0] : []));
          const b2 = { glass: BAY.glass, door: BAY.door, trim: BAY.trim, parapet: BAY.parapet, canopy: BAY.canopy, veneer: BAY.veneer }[of];
          return b2 ? st.bays.flatMap((w, i) => ((of === "glass" ? w.glass : of === "door" ? w.door : of === "canopy" ? w.canopy : of === "veneer" ? st.total.veneer : of !== "parapet" || (st.total.parapet && !w.story)) ? [st.bayState[i]! & b2 ? 1 : 0] : [])) : [];
        };
        for (const part of ["trim", "cover", "glass", "door", "deck", "parapet", "canopy", "veneer", "hvac", "wall", "endWall", "crossWall"] as const) st.lost[part] = items(part, null).reduce((x, y) => x + y, 0);
        st.roofDown = items("roofDown", null).reduce((x, y) => x + y, 0);
        st.roofLifted = items("roofLifted", null).reduce((x, y) => x + y, 0);
        let want = 0;
        rules.forEach((rows, d) => {
          const holds = rows.some((r) => st.stories >= (r.minStories ?? 1) &&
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
    expect(row(9, 7)).toEqual([124, 105, 145]);
    expect(row(9, 9)).toEqual([157, 148, 200]);
    expect(row(10, 7)).toEqual([122, 103, 143]);
    expect(row(12, 5)).toEqual([134, 114, 157]);
    expect(row(21, 4)).toEqual([117, 96, 135]);
    expect(row(23, 6)).toEqual([124, 102, 144]);
    expect(row(19, 10)).toEqual([228, 190, 290]);
    expect(row("C-3", 4)).toEqual([115, 93, 137]);
    expect(row(3, 5)).toEqual([98, 84, 114]);
    expect(row(4, 12)).toEqual([134, 119, 154]);
    expect(row(5, 5)).toEqual([158, 138, 184]);
    expect(row(15, 10)).toEqual([176, 152, 203]);
    for (const di of Object.values(DAMAGE_INDICATORS))
      di.rows.forEach((r, i) => {
        expect(r.dod).toBe(i + 1);
        expect(r.lower).toBeLessThan(r.expected);
        expect(r.expected).toBeLessThan(r.upper);
        if (i) expect(r.expected).toBeGreaterThanOrEqual(di.rows[i - 1]!.expected);
      });
  });

  test("BLDG-10: weak buildings go sooner, strong ones later; survey speeds by class", () => {
    for (const type of SQUARE) {
      const di = BLOCK_TYPES[type].di;
      const structural = [...new Set(Object.values(BLOCK_CALIBRATION_DOD[type]))].filter((d) => d > (BLOCK_TYPES[type].unit ? 2 : 3));
      const med = (cls: "weak" | "standard" | "strong") => {
        const runs = Array.from({ length: 21 }, (_, i) => blockRamp(make(type, i + 1, undefined, 0, cls), i, 40, 220));
        // The mean: a church's roof goes at one speed or another by when its windows break, and a
        // median jumps between the two.
        return structural.map((d) => runs.reduce((m, r) => m + Math.min(r[d]!, 220), 0) / runs.length);
      };
      const [w, s, g] = [med("weak"), med("standard"), med("strong")];
      structural.forEach((_, i) => {
        expect(w[i]!).toBeLessThan(s[i]!);
        expect(s[i]!).toBeLessThan(g[i]!);
      });
      const r = DAMAGE_INDICATORS[di].rows[4]!;
      expect([surveyMph(di, 5, "weak"), surveyMph(di, 5, "standard"), surveyMph(di, 5, "strong")]).toEqual([r.lower, r.expected, r.glass ? r.expected : r.upper]);
      expect(surveyMph(di, 0, "standard")).toBeNull();
    }
  });

  test("BLDG-10: a strong building's broken glass is rated at the expected value (v1.4, v1.7)", () => {
    // Stores, both kinds of school, a double-wide's, offices and the hospital (v1.11).
    const glazed: readonly (readonly [DiId, number])[] = [[4, 4], [9, 3], [10, 3], [11, 3], [15, 3], [16, 3], [17, 4], [18, 5], [19, 4], [20, 4]];
    for (const [di, d] of glazed) {
      const r = DAMAGE_INDICATORS[di].rows[d - 1]!;
      expect(r.text).toMatch(/^Broken/);
      expect([surveyMph(di, d, "weak"), surveyMph(di, d, "standard"), surveyMph(di, d, "strong")]).toEqual([r.lower, r.expected, r.expected]);
      expect(rowEstimate(r, "strong").basis).toContain("debris");
      expect(rowEstimate(r, "strong").high).toBe(efRating(mphToMs(r.upper)));
    }
    // Only glass rows: a roof and walls still say how well a building was built.
    for (const [di, d] of [[2, 3], ...glazed] as const)
      for (const r of DAMAGE_INDICATORS[di].rows) expect(surveyMph(di, r.dod, "strong")).toBe(r.dod === d ? r.expected : r.upper);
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
    const types = FIXED.filter((t) => BLOCK_TYPES[t].family === "box");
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
        const cross = b.crossWalls.filter((w, i) => !b.crossDown[i] && [...patch].some((c) => b.cells[c]!.story === w.story && (b.cells[c]!.ix === w.left || b.cells[c]!.ix === w.right))).length;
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
            if (b.roofDown > 0 && b.roofDown < b.nx * b.nz) partly++;
            // joists from wall to wall: a line of cells goes whole
            if (!BLOCK_TYPES[type].columns && !BLOCK_TYPES[type].innerWalls) {
              // (Of an old brick building from side to side, and its floors as well.)
              const lines = new Map<string, Set<number>>();
              b.cells.forEach((c, i) => {
                const key = `${c.story} ${BLOCK_TYPES[type].bearing.includes(1) ? c.ix : c.iz}`;
                lines.set(key, (lines.get(key) ?? new Set()).add(b.cellState[i]! & CELL.roof));
              });
              for (const [key, states] of lines) expect(states.size, `${type} ${seed} at ${mph} mph, line ${key}`).toBe(1);
            }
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
    const side = (f: number) => b.bays.forEach((w, i) => w.face === f && (b.bayState[i] = BAY_GONE));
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

  describe("BLDG-17", () => {
    const UNITS = ["singleWide", "doubleWide"] as const;
    const S = Math.SQRT1_2;
    /** By hand, from Spec 22's formulas: the velocity pressures (Pa) at which a whole unit slides, rolls off
     *  its piers, and rolls once it is off them; `phi`: the wind's angle to its long side's normal. */
    const byHand = (b: BlockBuilding, phi: number) => {
      const L = b.width;
      const D = b.depth;
      const H = 2.6;
      const W = 950 * { weak: 0.9, standard: 1, strong: 1.26 }[b.cls] * L * D;
      const T = b.capTies;
      const c = Math.abs(Math.cos(phi));
      const drag = 1.3 * H * (L * c + D * Math.abs(Math.sin(phi)));
      const lift = 0.8 * L * D;
      const a = BLOCK_TYPES[b.type].unit!.pierLine;
      const over = (arm: number) => (1.3 * H * L * c * H) / 2 + ((L * D) / 2) * (0.9 * (arm + D / 4) + 0.7 * (arm - D / 4));
      return {
        slide: (0.4 * (W + T * S) + T * S) / (drag + 0.4 * lift),
        roll: ((W + 2 * T * S) * a) / over(a),
        loose: (W * (D / 2) * b.capTrip) / over(D / 2),
      };
    };
    /** Its walls and roof hold: what it does as one body, in a steady wind of `q` Pa. */
    const at = (b: BlockBuilding, q: number, phi: number) => {
      const got: string[] = [];
      updateBlockBuilding(b, uniformWind(b, Math.sqrt((2 * q) / 1.2), Math.PI / 2 + phi), 0, 10, 0, (r) => !r.with && got.push(r.part));
      return got;
    };
    const unit = (type: (typeof UNITS)[number], cls: "weak" | "standard" | "strong", seed = 1) => {
      const c = BLOCK_CAPACITY[type];
      return make(type, seed, only(type, { ties: c.ties, trip: c.trip }), 0, cls);
    };

    test("BLDG-17: a unit slides exactly when drag beats friction and straps", () => {
      for (const type of UNITS)
        for (const cls of ["weak", "standard", "strong"] as const)
          for (const phi of [0, 0.5, 1.2, Math.PI / 2, 2.6]) {
            const q = byHand(unit(type, cls), phi).slide;
            const b = unit(type, cls);
            expect(at(b, q * 0.999, phi), `${type} ${cls} ${phi}`).toEqual([]);
            expect(b.shift).toBeNull();
            expect(at(b, q * 1.001, phi)[0], `${type} ${cls} ${phi}`).toBe("slide");
            // …a step downwind.
            expect(Math.hypot(b.shift!.x, b.shift!.z)).toBeCloseTo(UNIT.slide, 9);
            expect(Math.atan2(b.shift!.z, b.shift!.x)).toBeCloseTo(Math.atan2(Math.sin(Math.PI / 2 + phi), Math.cos(Math.PI / 2 + phi)), 9);
          }
    });

    test("BLDG-17: it rolls exactly when the overturning moment beats weight and straps", () => {
      for (const type of UNITS)
        for (const phi of [0, 0.5, 1]) {
          // Strapped so well that it can't slide first: over about its leeward piers. (A double-wide's stand
          // so far apart that it always slides first.)
          const b = unit(type, "standard");
          Object.assign(b, { capTies: 60_000 * b.width });
          const q = byHand(b, phi);
          if (type === "singleWide") {
            expect(q.roll).toBeLessThan(q.slide);
            expect(at(b, q.roll * 0.999, phi)).toEqual([]);
            expect(at(b, q.roll * 1.001, phi)).toEqual(["roll"]);
            expect([b.rolledAt >= 0, b.shift]).toEqual([true, null]);
          } else expect(q.slide).toBeLessThan(q.roll);
          // Off its piers already: about its own lower edge, held by its weight alone.
          const loose = unit(type, "standard");
          loose.shift = { x: 0, z: 1.2 };
          const r = byHand(loose, phi).loose;
          expect(at(loose, r * 0.999, phi)).toEqual([]);
          expect(at(loose, r * 1.001, phi)).toEqual(["roll"]);
        }
    });

    test("BLDG-17: an untied unit goes at a lower wind; tied ones go in the order of their straps", () => {
      for (const type of UNITS)
        for (let seed = 1; seed <= 4; seed++) {
          const goes = [0, 0.3, 0.7, 1].map((share) => {
            const b = unit(type, "standard", seed);
            Object.assign(b, { capTies: UNIT.tie * (b.width / UNIT.tieSpacing) * share });
            return blockRampSlide(b);
          });
          for (let i = 1; i < goes.length; i++) expect(goes[i]!).toBeGreaterThan(goes[i - 1]!);
          // By class: weak ones aren't tied at all.
          expect([unit(type, "weak", seed).capTies, unit(type, "standard", seed).capTies > 0]).toEqual([0, true]);
        }
    });
    /** The wind (mph) in which it leaves its piers. */
    const blockRampSlide = (b: BlockBuilding): number => {
      let mph = Infinity;
      blockRamp(b, Math.PI / 2, 30, 280, (r) => (r.part === "slide" || r.part === "roll") && (mph = Math.min(mph, r.time)));
      return mph;
    };
  });

  const steady = (list: readonly BlockBuilding[], mph: number, dir: number, t: number, onFail?: (b: BlockBuilding, r: BlockFailure) => void) => {
    for (const b of list) updateBlockBuilding(b, uniformWind(b, mphToMs(mph), dir), 0, 10, t, onFail && ((r) => onFail(b, r)));
  };

  test("BLDG-34: an old brick building loses its roof a line from side wall to side wall at a time, then its walls, and at an EF4's wind all of it", () => {
    const strong = only("oldBrick", {});
    const b = make("oldBrick", 4, strong);
    expect([b.frames.length, b.crossWalls.length, blockColumns(b).length, b.total.frame]).toEqual([0, 0, 0, 0]);
    for (const w of b.bays) expect(w.bearing).toBe(w.face % 2 === 0);
    // One cell of the roof made weak: its line goes, and no other.
    const line = Math.floor(b.nz / 2);
    b.capRoof[line * b.nx + 1] = 100;
    b.screen = blockScreen(b);
    steady([b], 90, 0.4, 0);
    expect(b.cells.map((c, i) => (b.cellState[i]! & CELL.roof ? c.iz : -1)).filter((z) => z >= 0)).toEqual(Array(b.nx).fill(line));
    for (let seed = 1; seed <= 20; seed++) {
      // With roof and floors on, its walls stand in 100 mph; with them off, they come down in it.
      const walls = (off: boolean) => {
        const h = make("oldBrick", seed, only("oldBrick", { wall: BLOCK_CAPACITY.oldBrick.wall! }), 0, "weak");
        if (off) h.cellState.fill(CELL_GONE);
        h.screen = blockScreen(h);
        for (let k = 0; k < 8; k++) steady([h], 100, (k * Math.PI) / 4, k);
        return h.lost.wall / h.bays.length;
      };
      expect(walls(false)).toBe(0);
      expect(walls(true)).toBeGreaterThan(0.9);
    }
    // The storm's core takes them down to a heap, floors and all; a low-rise of the same size keeps its floors and frame. A steady 75 mph destroys none.
    let [heaps, whole] = [0, 0];
    for (let seed = 1; seed <= 40; seed++) {
      const at = (mph: number, type: BlockTypeId = "oldBrick") => {
        const spec = { ...randomBlockSpec("oldBrick", 0, createRng(seed), 0, 0, 0, "weak"), type };
        const h = createBlockBuilding(spec);
        for (let v = 40; v <= mph; v += 5) steady([h], v, seed, v);
        return h;
      };
      const h = at(190);
      if (h.dod === 9) heaps++;
      if (h.bayState.every((x) => x & BAY.wall) && h.cellState.every((x) => x & CELL.roof)) whole++;
      expect(isDestroyed(9, at(75).dod)).toBe(false);
      const steel = at(190, "lowRise");
      expect(steel.cells.every((c, i) => !c.story || !(steel.cellState[i]! & CELL.roof))).toBe(true);
    }
    expect(heaps).toBeGreaterThanOrEqual(36);
    expect(whole).toBeGreaterThan(30);
  });

  test("BLDG-34: a town hall of old brick has windows along its front, not a shop's glass", () => {
    const spec = { ...randomBlockSpec("oldBrick", 0, createRng(3)), stories: 2 };
    const [shop, hall] = [createBlockBuilding(spec), createBlockBuilding({ ...spec, plain: true })];
    const front = (b: BlockBuilding) => b.bays.findIndex((w) => w.face === 3 && w.story === 1);
    const high = (b: BlockBuilding, i: number) => bayOpening(b, i)!.y1 - bayOpening(b, i)!.y0;
    expect(high(shop, front(shop))).toBe(BLOCK_TYPES.oldBrick.shopFront!.height);
    expect(high(hall, front(hall))).toBeCloseTo(BLOCK_TYPES.oldBrick.glass.height, 9);
    // Nothing else differs.
    shop.bays.forEach((w, i) => w.face !== 3 && expect(bayOpening(hall, i)).toEqual(bayOpening(shop, i)));
  });

  /** So many old shops wall to wall along X, from left to right, each knowing what stands against it. */
  const shopRow = (n: number, stories: readonly number[] = [2], seed = 1): BlockBuilding[] =>
    createBlocks(withBeside(Array.from({ length: n }, (_, k) => ({ ...randomBlockSpec("oldBrick", k, createRng(seed + k), 12.05 * k, 12, 0, "weak"), width: 12, depth: 24, stories: stories[k % stories.length]! }))));
  /** Only its walls can break. */
  const wallsOnly = (b: BlockBuilding, unbreakable = false) => {
    for (const cap of [b.capRoof, b.capDeck, b.capCover, b.capGlass, b.capParapet, b.capTrim]) cap.fill(1e12);
    if (unbreakable) b.capWall.fill(1e12);
    b.screen = blockScreen(b);
  };
  const between = (b: BlockBuilding) => b.bays.flatMap((w, i) => ((w.inner ?? 0) & BAY.wall ? [i] : []));

  test("BLDG-35: a wall between two old shops isn't loaded while the neighbor's stands with its floor or roof on, and is once that is gone", () => {
    const [a, b] = shopRow(2) as [BlockBuilding, BlockBuilding];
    wallsOnly(a, true);
    wallsOnly(b);
    const mid = between(b);
    expect(mid.length).toBe(b.stories * b.nz);
    expect(new Set(mid.map((i) => b.bays[i]!.face))).toEqual(new Set([2]));
    const held = () => mid.filter((i) => !(b.bayState[i]! & BAY.wall)).length;
    // (Its own floors and roof off, so that the wall has nothing else to stand by.)
    b.cellState.fill(CELL_GONE);
    b.screen = blockScreen(b);
    for (let k = 0; k < 16; k++) steady([a, b], 180, (k * Math.PI) / 8, k);
    expect(b.lost.wall).toBe(b.bays.length - mid.length);
    expect(held()).toBe(mid.length);
    // The neighbor's top floor gone: what stood against that story falls at the next look, what is below stays.
    a.cellState.fill(CELL_GONE, 0, a.nx * a.nz);
    steady([a, b], 180, 0, 20);
    steady([a, b], 180, Math.PI, 21);
    expect(mid.filter((i) => b.bays[i]!.story === 0).every((i) => b.bayState[i]! & BAY.wall)).toBe(true);
    expect(held()).toBe(b.nz);
    // And the rest of it.
    a.bayState.fill(BAY_GONE);
    steady([a, b], 180, 0, 22);
    steady([a, b], 180, Math.PI, 23);
    expect(held()).toBe(0);
  });

  test("BLDG-35: two walls whose roofs are both gone don't hold each other up; a taller shop's wall above its neighbor's roof is an outside wall", () => {
    const pair = shopRow(2, [1]);
    for (const b of pair) {
      wallsOnly(b);
      b.cellState.fill(CELL_GONE);
      b.screen = blockScreen(b);
    }
    for (let k = 0; k < 8; k++) steady(pair, 90, (k * Math.PI) / 4, k);
    for (const b of pair) expect(b.bayState.every((x) => x & BAY.wall)).toBe(true);
    const [low, tall] = shopRow(2, [1, 2]) as [BlockBuilding, BlockBuilding];
    const over = tall.bays.flatMap((w, i) => (w.face === 2 ? [i] : []));
    expect(over.map((i) => !!tall.leans?.[i])).toEqual(over.map((i) => tall.bays[i]!.story === 1));
    expect(low.leans!.filter(Boolean).length).toBe(low.nz);
  });

  test("BLDG-35: with the calm screen and without it a row of old shops loses the same parts at the same steps", () => {
    const run = (calm: boolean) => {
      BLOCK_CALM.on = calm;
      const row = shopRow(5, [2, 1, 3], 7);
      const out: string[] = [];
      let t = 0;
      for (let mph = 60; mph <= 180; mph += 4) steady(row, mph, 0.2 + mph / 40, t++, (b, r) => out.push(`${t} ${b.id} ${r.part} ${r.index} ${r.with ?? ""}`));
      return out;
    };
    const [on, off] = [run(true), run(false)];
    expect(on.length).toBeGreaterThan(400);
    expect(on).toEqual(off);
  });

  test("BLDG-19: apartments fail from the top story down; no story's walls stand on a fallen story", () => {
    let floors = 0;
    for (const seed of [1, 2, 3, 4, 5, 6])
      for (const yaw of [0, 0.6, 1.2]) {
        const b = make("apartments", seed, undefined, yaw);
        const ring = b.bays.length / b.stories;
        const lid = b.nx * b.nz;
        const perStory = b.crossWalls.length / b.stories;
        /** When each story lost its first bearing wall to the wind, and its lid entirely. */
        const wall = new Array<number>(b.stories).fill(Infinity);
        const gone = new Array<number>(b.stories).fill(Infinity);
        for (let mph = 60; mph <= 320; mph += 2) {
          updateBlockBuilding(b, uniformWind(b, mphToMs(mph), 0), 0, 10, mph, (r) => {
            if (r.part === "wall" && !r.with) wall[b.bays[r.index]!.story] = Math.min(wall[b.bays[r.index]!.story]!, mph);
          });
          for (let s = 0; s < b.stories; s++) {
            const cells = b.cells.map((c, i) => [c, i] as const).filter(([c]) => c.story === s);
            if (cells.every(([, i]) => b.cellState[i]! & CELL.roof)) gone[s] = Math.min(gone[s]!, mph);
          }
          b.bays.forEach((w, i) => {
            if (!w.story) return;
            // Above a wall that is gone, no wall; above a floor that is gone, no wall and no roof.
            if (b.bayState[i]! & BAY.wall) expect(b.bayState[i - ring]! & BAY.wall, `${seed} ${mph} bay ${i}`).toBeTruthy();
          });
          b.cells.forEach((c, i) => {
            if (!c.story || !(b.cellState[i]! & CELL.roof)) return;
            expect(b.cellState[i - lid]! & CELL.roof, `${seed} ${mph} cell ${i}`).toBeTruthy();
            for (let k = (c.story - 1) * ring; k < c.story * ring; k++) if (b.bays[k]!.cell === i - lid) expect(b.bayState[k]! & BAY.wall).toBeTruthy();
          });
          b.crossWalls.forEach((w, i) => w.story && b.crossDown[i] && expect(b.crossDown[i - perStory]).toBe(1));
        }
        for (let s = 1; s < b.stories; s++) {
          expect(wall[s]!).toBeGreaterThanOrEqual(wall[s - 1]!);
          expect(gone[s]!).toBeGreaterThanOrEqual(gone[s - 1]!);
          // The roof is off, or the story under it down, before a lower floor goes.
          if (Number.isFinite(gone[s]!)) floors++;
        }
      }
    expect(floors).toBeGreaterThan(5);
  });

  describe("BLDG-18", () => {
    /** A wind of its own at every height: `at(y)` m/s. */
    const sheared = (b: BlockBuilding, dir: number, at: (y: number) => number) => {
      const w = new Float64Array(b.samples.length);
      for (let i = 0; i < w.length; i += 3) w.set([at(b.samples[i + 1]!) * Math.cos(dir), 0, at(b.samples[i + 1]!) * Math.sin(dir)], i);
      return w;
    };

    test("BLDG-18: each story's walls take the wind at their height", () => {
      for (const type of FRAMED) {
        const b = make(type, 2, undefined, 0.3);
        const h = BLOCK_TYPES[type].height;
        for (const w of b.bays) {
          const y = b.samples[w.sample * 3 + 1]!;
          // …within half a group of stories no more than 12 m high (or half a story).
          if (b.stories > 1) expect(Math.abs(y - (w.y0 + h / 2)), type).toBeLessThanOrEqual(Math.max(12, h) / 2);
        }
        for (const c of b.cells) if (!c.story) expect(b.samples[c.sample * 3 + 1]).toBeCloseTo(b.height, 9);
      }
      // A wind only above 60 m strips only the stories up there; one only below 30 m, those.
      const run = (hit: (y: number) => boolean) => {
        const b = make("highRise", 1);
        updateBlockBuilding(b, sheared(b, 0.4, (y) => (hit(y) ? 85 : 5)), 0, 10, 0);
        return b.bays.filter((_, i) => b.bayState[i]! & BAY.wall).map((w) => w.y0);
      };
      const high = run((y) => y > 60);
      const low = run((y) => y < 30);
      expect(high.length).toBeGreaterThan(20);
      expect(low.length).toBeGreaterThan(10);
      expect(Math.min(...high)).toBeGreaterThan(60 - 12);
      expect(Math.max(...low)).toBeLessThan(30 + 12);
    });

    test("BLDG-18: the frame's shear is the sum over its stories, less what its façade lost", () => {
      for (const type of FRAMED.filter((t) => BLOCK_CAPACITY[t].frame)) {
        const b = make(type, 3, undefined, 0.5);
        const rng = createRng(5);
        b.bays.forEach((_, i) => rng() < 0.4 && (b.bayState[i] = BAY_GONE));
        for (const dir of [0, 0.5, 1.3, 2.9]) {
          const w = sheared(b, dir, (y) => 40 + y / 3);
          const q = Float64Array.from({ length: b.samples.length / 3 }, (_, s) => 0.6 * (w[s * 3]! ** 2 + w[s * 3 + 2]! ** 2));
          const u = { x: Math.cos(dir), z: Math.sin(dir) };
          const got = frameShear(b, q, (s, f) => faceCos(b, w, s, f));
          for (const axis of [0, 1]) {
            // By hand, story by story.
            let sum = 0;
            for (let story = 0; story < b.stories; story++)
              for (const face of [axis, axis + 2]) {
                const n = b.normals[face]!;
                const c = u.x * n.x + u.z * n.z;
                for (const [i, x] of b.bays.entries()) {
                  if (x.story !== story || x.face !== face) continue;
                  const v = 40 + b.samples[x.sample * 3 + 1]! / 3;
                  const clad = b.bayState[i]! & BAY.wall ? 0.5 : 1;
                  sum += 0.6 * v * v * Math.abs(c) * x.len * b.storyHeight * (c < 0 ? 0.8 * clad + 0.15 : 0.5 * clad);
                }
              }
            const side = (axis ? b.width : b.depth) * b.stories * b.storyHeight;
            expect(got[axis]! / (sum / side), `${type} ${dir} ${axis}`).toBeCloseTo(1, 6);
          }
        }
      }
    });

    test("BLDG-18: it deforms past its strength and not before, and stays up", () => {
      for (const type of FRAMED.filter((t) => BLOCK_CAPACITY[t].frame)) {
        const cap = BLOCK_CAPACITY[type].frame!;
        const goes = (q: number) => {
          const b = make(type, 1, only(type, { frame: cap }));
          updateBlockBuilding(b, uniformWind(b, Math.sqrt((2 * q) / 1.2), 0), 0, 10, 0);
          return b;
        };
        // Square to a side, everything on: 0.8 + 0.5 + 0.15.
        const scale = make(type, 1, only(type, { frame: cap })).capFrame[0]!;
        expect(goes((scale / 1.45) * 0.998).lost.frame, type).toBe(0);
        const b = goes((scale / 1.45) * 1.002);
        expect(b.lost.frame, type).toBe(1);
        expect(b.dod).toBe(DAMAGE_INDICATORS[b.di].rows.length);
        expect([...b.bayState, ...b.cellState].every((s) => s === 0)).toBe(true);
        expect(b.height).toBe(make(type, 1).height);
      }
    });

    test("BLDG-18: a lost bay takes nothing with it, floors stay, and inside walls feel what gets in", () => {
      for (const type of FRAMED)
        for (const seed of [1, 2, 3]) {
          const b = make(type, seed);
          const recs: BlockFailure[] = [];
          if (b.total.frame) b.capFrame[0] = 1e12;
          blockRamp(b, seed, 60, 300, (r) => recs.push(r));
          expect(recs.filter((r) => r.part === "wall").length).toBeGreaterThan(3);
          for (const r of recs) if (["wall", "roof", "crossWall"].includes(r.part)) expect(r.with, `${type} ${r.part}`).toBeUndefined();
          expect(unbracedRoof(b)).toEqual([]);
          b.cells.forEach((c, i) => c.story && expect(b.cellState[i]).toBe(0));
        }
      // Closed, nothing; its load grows with the open share of the story's façade.
      const b = make("midRise", 2, only("midRise", { crossWall: 1 }));
      updateBlockBuilding(b, uniformWind(b, 60, 0), 0, 10, 0);
      expect(b.lost.crossWall).toBe(0);
      const story = 1;
      const ring = b.bays.length / b.stories;
      const load = (n: number) => {
        const m = make("midRise", 2, only("midRise", { crossWall: 1 }));
        for (let i = 0; i < n; i++) m.bayState[story * ring + i] = BAY_GONE;
        m.screen = blockScreen(m);
        const at: BlockFailure[] = [];
        updateBlockBuilding(m, uniformWind(m, 60, 0), 0, 10, 0, (r) => r.part === "crossWall" && at.push(r));
        for (const r of at) expect(m.crossWalls[r.index]!.story).toBe(story);
        return at[0]!.load;
      };
      const q = 0.6 * 60 * 60;
      const share = (n: number) => b.bays.slice(story * ring, story * ring + n).reduce((a, w) => a + w.area, 0) / (2 * (b.width + b.depth) * b.storyHeight);
      for (const n of [1, 4, ring]) expect(load(n)).toBeCloseTo(1.3 * q * share(n), 3);
    });
  });

  test("BLDG-27: a penthouse stands on its building's roof, over whole cells the wind can't take", () => {
    for (const kind of ["midRise", "highRise", "hospital"] as const)
      for (let seed = 1; seed <= 6; seed++) {
        const all = createBlocks(buildingSpecs(kind, 7, createRng(seed), 40, -30, 0.4));
        const p = all[all.length - 1]!;
        const on = all[0]!;
        expect(p.type).toBe("penthouse");
        expect(p.floorY).toBeCloseTo(on.height, 9);
        expect(Math.min(...p.bays.map((w) => w.y0))).toBeCloseTo(on.height, 9);
        expect(p.height).toBeCloseTo(on.height + BLOCK_TYPES.penthouse.height, 9);
        // Its corners are corners of the covered cells.
        const under = on.cells.filter((c) => c.covered);
        const w = on.width / on.nx;
        const d = on.depth / on.nz;
        const xs = under.flatMap((c) => [c.x - w / 2, c.x + w / 2]);
        const zs = under.flatMap((c) => [c.z - d / 2, c.z + d / 2]);
        expect((Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs))).toBeCloseTo(under.length * w * d, 6);
        for (const [sx, sz] of [[1, 1], [-1, -1]] as const) {
          const q = blockToWorld(p, (sx * p.width) / 2, 0, (sz * p.depth) / 2);
          const l = worldToBlock(on, q.x, 0, q.z);
          expect(l.x).toBeCloseTo(sx > 0 ? Math.max(...xs) : Math.min(...xs), 6);
          expect(l.z).toBeCloseTo(sz > 0 ? Math.max(...zs) : Math.min(...zs), 6);
        }
        expect(under.every((c) => c.story === 0 && !c.hvac)).toBe(true);
        expect(on.total.roof).toBe(on.nx * on.nz - under.length);
        // Whatever the wind, that roof stays.
        on.capFrame[0] = 1e12;
        for (let mph = 60; mph <= 340; mph += 10) for (const b of all) updateBlockBuilding(b, uniformWind(b, mphToMs(mph), 1), 0, 10, mph);
        expect(on.roofDown).toBe(on.total.roof);
        on.cells.forEach((c, i) => c.covered && expect(on.cellState[i]).toBe(0));
      }
    // Any wall or roof of it: DOD 3.
    const all = createBlocks(buildingSpecs("midRise", 7, createRng(1), 0, 0, 0));
    const p = all[1]!;
    for (const part of ["wall", "deck"] as const) {
      const m = createBlocks(buildingSpecs("midRise", 7, createRng(1), 0, 0, 0))[1]!;
      m.lost[part] = 1;
      expect(blockDod(m)).toBe(3);
    }
    expect(blockDod(p)).toBe(0);
  });

  test("BLDG-25: a building of several blocks has one rating, the highest of its blocks', and one report", () => {
    for (const kind of ["school", "church", "midRise", "hospital", "highSchool", "mall"] as const)
      for (const seed of [1, 2, 3]) {
        const all = createBlocks(buildingSpecs(kind, 7, createRng(seed), 0, 0, 0.3));
        const other = createBlocks([randomBlockSpec("stripMall", 99, createRng(1), 500, 0, 0)])[0]!;
        expect(all.length).toBe(BUILDING_KINDS[kind].length);
        expect(all.every((b) => b.members!.length === all.length && b.members![0] === all[0])).toBe(true);
        let split = false;
        let last = 0;
        for (let mph = 50; mph <= 230; mph += 5) {
          for (const b of all) updateBlockBuilding(b, uniformWind(b, mphToMs(mph), 1), 0, 10, mph);
          const dod = rateBuilding(all);
          expect(dod).toBe(Math.max(...all.map((b) => b.ownDod)));
          expect(all.map((b) => b.dod)).toEqual(all.map(() => dod));
          expect(dod).toBeGreaterThanOrEqual(last);
          last = dod;
          split ||= new Set(all.map((b) => b.ownDod)).size > 1;
          // The inspector tells the same of it wherever it is pointed at.
          const reports = all.map((b) => blockReport(b));
          for (const r of reports) expect(r).toEqual(reports[0]);
          expect(reports[0]!.dod).toBe(dod);
          expect(reports[0]!.id).toBe(7);
          // Every block's losses, once.
          const losses = buildingLosses(all[0]!);
          const n = (part: BlockPart) => losses.filter((l) => l.loss.part === part).reduce((a, l) => a + l.loss.count, 0);
          for (const part of Object.keys(all[0]!.lost) as BlockPart[]) expect(n(part), part).toBe(all.reduce((a, b) => a + b.lost[part], 0));
          for (const l of losses) expect(l.loss.count).toBeLessThanOrEqual(l.total);
        }
        expect(split).toBe(true); // its blocks do differ on the way
        expect(last).toBeGreaterThan(5);
        expect(other.members).toBeUndefined();
      }
  });

  test("BLDG-20: one color scale: the house DOD with the nearest expected wind", () => {
    const h = DAMAGE_INDICATORS[2].rows;
    for (const [id, di] of Object.entries(DAMAGE_INDICATORS)) {
      const key = (id.startsWith("C-") ? id : Number(id)) as DiId;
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

  test("BLDG-30: destroyed on its own table: from the spec's DOD to the last, whatever house DOD its wind equals", () => {
    const from: Record<string, number> = { 2: 7, 3: 4, 4: 8, 5: 6, 9: 8, 10: 8, 11: 9, 12: 6, 15: 10, 16: 11, 17: 7, 18: 10, 19: 10, 20: 11, 21: 8, 23: 7, "C-3": 6, 1: 7, "C-5": 2 };
    for (const [id, di] of Object.entries(DAMAGE_INDICATORS)) {
      const key = (id.startsWith("C-") ? id : Number(id)) as DiId;
      // Poles aren't buildings.
      expect(destroyedFrom(key), id).toBe(id === "24" ? null : from[id]);
      expect(isDestroyed(key, 0)).toBe(false);
      for (const r of di.rows) expect(isDestroyed(key, r.dod), `DI ${id} DOD ${r.dod}`).toBe(id !== "24" && r.dod >= from[id]!);
    }
    // A wrecked mobile home has the wind of a house that only lost its roof, or its walls.
    expect([equivalentHouseDod(3, 9), equivalentHouseDod(4, 12)]).toEqual([6, 7]);
    expect([isDestroyed(3, 9), isDestroyed(4, 12)]).toEqual([true, true]);
  });

  test("BLDG-30: the first marked row, and no row before it, means a total loss by the model's own rules", () => {
    // Roof and half the outside walls of a large section, or the frame; a mobile home: most of its roof.
    const lost = (type: BlockTypeId, rule: DamageRule): boolean =>
      rule.all.some(({ of, share }) =>
        BLOCK_TYPES[type].unit
          ? (of === "roofLifted" || of === "roofDown") && share >= 0.5
          : ((of === "anyWall" || of === "topTwoWalls") && share >= 0.5) || (of === "frame" && (FRAMED.includes(type) || share >= 0.5)),
      );
    for (const type of SQUARE) {
      const first = destroyedFrom(BLOCK_TYPES[type].di)!;
      const rows = DOD_RULES[type];
      // (An empty row: this block alone never rates its building that high.)
      for (const rule of rows[first - 1]!) expect(lost(type, rule), `${type} DOD ${first}`).toBe(true);
      expect(rows[first - 2]!.some((rule) => lost(type, rule)), `${type} DOD ${first - 1}`).toBe(false);
    }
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
