/** Spec 05 v1.3, 06 v1.36, 17 v1.6: the mixed town's streets, curbs and driveways. */
import { DEFAULT_LOT } from "../../src/core/structure/features";
import { townDoorX } from "../../src/core/damage/layout";
import { toLocal } from "../../src/core/impact/envelope";
import { describe, expect, test } from "vitest";
import { LAYOUT } from "../../src/config/buildings";
import { BLOCK_TYPES } from "../../src/config/blockTypes";
import { PARK_PATHS, PARKING, STREETS, TERRAIN } from "../../src/config/terrain";
import { blockToWorld, footprint } from "../../src/core/blocks/layout";
import { ARM, onLot, onStallLine, pathDistance, pavedShare, STALL_PITCH, surfaceAt } from "../../src/core/terrain/paving";
import type { Paving } from "../../src/core/terrain/paving";
import type { TreeSpec } from "../../src/core/trees/tree";
import { coverAt, RoughnessBuilder } from "../../src/core/terrain/roughness";
import { splitCover, streetTexels } from "../../src/render/streets";
import { CITY, containsPoint, generateNeighborhood } from "../../src/sim/city";
import { GroundTrack } from "../../src/sim/groundTrack";
import { createSim } from "../../src/sim/loop";
import { coverOf, mixedTownPlan } from "../../src/sim/mixedTown";
import { TownRoughness } from "../../src/sim/terrain";
import { check } from "../helpers";
import { sharedTown } from "../towns";

const mixed = (seed: number) => sharedTown("mixed", seed);
const H = CITY.extent / 2;
const lineX = (i: number) => -H + i * CITY.blockX;
const lineZ = (j: number) => -H + j * CITY.blockZ;
const NX = 13;
const NZ = 23;
/** Superblocks close the street under these blocks (column i, on line j): the two big boxes' and
 *  the mall's. */
const closed = (i: number, j: number) => ((i === 4 || i === 7) && j === 16) || ((i === 10 || i === 11) && j >= 16 && j <= 17);
/** And the side street (line i) along these rows: the mall's. */
const closedSide = (i: number, j: number) => i === 11 && j >= 15 && j <= 17;
/** A point in a house's own frame, in the world. */
const toWorld = (b: { x: number; z: number; yaw: number }, lx: number, lz: number) => {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c };
};
const paved = (p: Paving, x: number, z: number) => surfaceAt(p, x, z) !== null;
const w1 = mixed(1);
const P = w1.paving as Paving;

describe("Spec 05 — streets and driveways", () => {
  test("CITY-11: a street along every block edge, closed inside a superblock, 7.92 m between its curbs", () => {
    for (let i = 0; i <= NX; i++)
      for (let z = lineZ(0); z <= lineZ(NZ); z += 7) {
        const j = Math.floor((z + H) / CITY.blockZ);
        const off = z - lineZ(j);
        if (closedSide(i, j) && off > 7.5 && off < CITY.blockZ - 7.5) expect(surfaceAt(P, lineX(i), z)).toBeNull();
        else if (!closedSide(i, j)) expect(surfaceAt(P, lineX(i), z)).toBe("asphalt");
      }
    for (let j = 0; j <= NZ; j++)
      for (let x = lineX(0) + 3; x < lineX(NX); x += 7) {
        const i = Math.floor((x + H) / CITY.blockX);
        const off = x - lineX(i);
        if (closed(i, j) && off > 7.5 && off < CITY.blockX - 7.5) expect(surfaceAt(P, x, lineZ(j))).toBeNull();
        else if (!closed(i, j)) expect(surfaceAt(P, x, lineZ(j))).toBe("asphalt");
      }
    // Across a street, mid-block at a side street (no driveways there): asphalt, gutter, curb, verge.
    const z = lineZ(3) + CITY.blockZ / 2;
    const across = (d: number) => [surfaceAt(P, lineX(2) + d, z), surfaceAt(P, lineX(2) - d, z)];
    expect(across(3.4)).toEqual(["asphalt", "asphalt"]);
    expect(across(3.7)).toEqual(["gutter", "gutter"]);
    expect(across(4.0)).toEqual(["curb", "curb"]);
    expect(across(4.2)).toEqual([null, null]);
    expect(2 * STREETS.half).toBeCloseTo(26 * 0.3048, 1);
    // The corner's curb is an arc of the given radius: its middle, and the block's corner beyond it.
    const c = STREETS.half + STREETS.cornerRadius;
    const at = (r: number) => surfaceAt(P, lineX(2) + c - r * Math.SQRT1_2, lineZ(3) + c - r * Math.SQRT1_2);
    expect(at(STREETS.cornerRadius + 1)).toBe("asphalt");
    expect(at(STREETS.cornerRadius - 0.07)).toBe("curb");
    expect(at(STREETS.cornerRadius - 0.3)).toBeNull();
    // The town's outer corners are whole.
    expect(paved(P, lineX(0) - 3, lineZ(0) - 3)).toBe(true);
    expect(paved(P, lineX(0) - 6, lineZ(0) - 6)).toBe(false);
    expect(paved(P, lineX(0) - 40, lineZ(2))).toBe(false);
  });

  test("CITY-11: nothing stands on a street or driveway", () => {
    for (const seed of [1, 2, 7]) {
      const w = seed === 1 ? w1 : mixed(seed);
      const p = w.paving as Paving;
      for (const b of w.buildings)
        for (let k = 0; k <= 12; k++) {
          // Just inside the walls, all round.
          const u = (k / 12 - 0.5) * (b.width - 0.1);
          const v = (k / 12 - 0.5) * (b.depth - 0.1);
          for (const [lx, lz] of [[u, -b.depth / 2 + 0.05], [u, b.depth / 2 - 0.05], [-b.width / 2 + 0.05, v], [b.width / 2 - 0.05, v]] as const) {
            const q = toWorld(b, lx, lz);
            check(!paved(p, q.x, q.z) && !onLot(p, q.x, q.z), () => `seed ${seed}: house ${b.id} on pavement at ${q.x}, ${q.z}`);
          }
        }
      for (const b of w.blocks)
        for (let k = 0; k <= 40; k++)
          for (const s of [-1, 1]) {
            const a = blockToWorld(b, (k / 40 - 0.5) * b.width, 0, (s * b.depth) / 2);
            const c = blockToWorld(b, (s * b.width) / 2, 0, (k / 40 - 0.5) * b.depth);
            for (const q of [a, c]) check(!paved(p, q.x, q.z) && !onLot(p, q.x, q.z), () => `seed ${seed}: ${b.type} ${b.id} on pavement at ${q.x}, ${q.z}`);
          }
      for (const t of w.trees!.specs)
        for (let a = 0; a < 8; a++) {
          const [x, z] = [t.x + (t.dbh / 2) * Math.cos((a * Math.PI) / 4), t.z + (t.dbh / 2) * Math.sin((a * Math.PI) / 4)];
          check(!paved(p, x, z) && !onLot(p, x, z), () => `seed ${seed}: tree ${t.id} on pavement at ${x}, ${z}`);
        }
    }
  });

  test("CITY-11: the houses-only town has no streets; the mixed town's trees are its trees, less those on driveways, and downtown's", () => {
    const h = sharedTown("houses");
    expect(h.paving).toBeNull();
    expect(coverOf("houses", 1).paving).toBeUndefined();
    const key = (t: TreeSpec) => JSON.stringify({ ...t, id: 0 }); // place, size and strengths alike
    const all = new Map(h.trees!.specs.map((t) => [key(t), t]));
    // (A two-story home's lot has its own: its trees clear another footprint, CITY-10.)
    const two = w1.buildings.filter((b) => b.stories);
    const onTheirs = (t: TreeSpec) =>
      two.some((b) => {
        const l = toLocal(b, { x: t.x, y: 0, z: t.z });
        const lot = b.lot ?? DEFAULT_LOT;
        return l.x >= lot.x0 && l.x <= lot.x1 && l.z >= lot.z0 && l.z <= lot.z1;
      });
    const plan = mixedTownPlan(1);
    const planted = new Set(plan.planting.map((q) => `${q.x} ${q.z}`));
    const kept = w1.trees!.specs.filter((t) => !planted.has(`${t.x} ${t.z}`));
    for (const t of kept) if (!all.has(key(t))) expect(onTheirs(t)).toBe(true);
    const before = h.trees!.specs.filter((t) => plan.houseAt(t.x, t.z)).length;
    const lost = before - kept.length;
    expect(lost).toBeGreaterThan(0);
    expect(lost / before).toBeLessThan(0.1);
    expect(w1.trees!.specs.every((t, i) => t.id === i)).toBe(true);
  });

  test("CITY-12: a driveway from the whole of every garage door to the curb, and a front walk where there is no garage", () => {
    let n = 0;
    for (const b of w1.buildings) {
      const g = b.panels.find((p) => p.isGarage);
      const front = b.z - Math.cos(b.yaw) * (b.depth / 2); // the front wall's middle
      const line = lineZ(Math.round((front + H) / CITY.blockZ));
      const toStreet = Math.sign(line - front);
      if (!g) {
        // The walk, straight out from the front door; nothing else in the yard is paved.
        const door = toWorld(b, townDoorX(b, 3), -b.depth / 2 - 0.05);
        for (let z = door.z; Math.abs(line - z) > STREETS.half + 0.02; z += toStreet * 0.25) check(surfaceAt(P, door.x, z) === "drive", () => `house ${b.id}: no walk at ${door.x}, ${z}`);
        for (let k = 0; k <= 20; k++) {
          const x = b.x + (k / 20 - 0.5) * 20;
          for (const s of [5, 8, 11]) if (Math.abs(x - door.x) > 0.7) check(!paved(P, x, line - toStreet * s), () => `house ${b.id}: paved yard at ${x}`);
        }
        continue;
      }
      n++;
      const w = Math.min(LAYOUT.garageWidth, g.len * 0.9);
      for (const e of [-0.5, 0, 0.5]) {
        const q = toWorld(b, g.u + e * w, -b.depth / 2 - 0.05);
        expect(containsPoint(b, q.x, q.z)).toBe(false);
        // From the door straight out: driveway all the way, then the gutter.
        for (let z = q.z; Math.abs(line - z) > STREETS.half + 0.02; z += toStreet * 0.25) check(surfaceAt(P, q.x, z) !== null, () => `house ${b.id}: a gap in the driveway at ${q.x}, ${z}`);
        expect(surfaceAt(P, q.x, line - toStreet * (STREETS.half - 0.2))).not.toBeNull();
      }
      // Not under the house, and not much wider than the door.
      const mid = toWorld(b, g.u, -b.depth / 2 + 0.05);
      expect(paved(P, mid.x, mid.z)).toBe(false);
      const side = toWorld(b, g.u + w / 2 + STREETS.driveMargin + 0.2, -b.depth / 2 - 0.5);
      expect(paved(P, side.x, side.z)).toBe(false);
    }
    expect(n).toBeGreaterThan(0.55 * w1.buildings.length);
  });

  test("CITY-12: two entrances through the curb on each open street a paved lot fronts", () => {
    const entrances = (x0: number, x1: number, z: number) => {
      let n = 0;
      let last = false;
      for (let x = x0; x <= x1; x += 0.1) {
        const on = surfaceAt(P, x, z) === "drive";
        if (on && !last) n++;
        last = on;
      }
      return n;
    };
    const curb = STREETS.half + 0.07;
    let seen = 0;
    mixedTownPlan(1).pavement.forEach((r) => {
      const [j0, j1] = [Math.floor((r.z0 + H) / CITY.blockZ), Math.floor((r.z1 + H) / CITY.blockZ) + 1];
      // A court has one drive from each street, a church's or the school's lot two from the one it lies on;
      // a lane meets the side streets at its ends.
      const [north, south] = { store: [2, 2], yard: [2, 2], court: [1, 1], lot: r.south ? [null, 2] : [2, null], mall: r.inner ? [null, null] : r.south ? [null, 2] : [2, null], lane: [0, 0] }[r.use] as [number | null, number | null];
      const pad = r.use === "lot" ? 0 : 5;
      if (north !== null) expect(entrances(r.x0 + pad, r.x1 - pad, lineZ(j0) + curb), r.use).toBe(north);
      if (south !== null) expect(entrances(r.x0 + pad, r.x1 - pad, lineZ(j1) - curb), r.use).toBe(south);
      seen++;
    });
    // Stores' and yards' plots; courts behind apartments and downtown; lanes; lots; the mall's six.
    expect(seen).toBe(18 + (10 + 10) + 4 + (3 + 2) + 6);
    expect(entrances(lineX(4) + 12, lineX(5) - 12, lineZ(16) + 4)).toBe(0); // inside the superblock
  });
});

describe("Spec 05 v1.4 — parking stalls", () => {
  /** A block's stall field, as `Paving.stalls` holds it. */
  const fieldAt = (p: Paving, x: number, z: number) => {
    const q = 8 * (Math.floor((x - p.x0) / p.blockX) + Math.floor((z - p.z0) / p.blockZ) * p.nx);
    const [x0, z0, x1, z1, alongX, spine, gap0, gap1] = p.stalls.subarray(q, q + 8);
    return { x0: x0!, z0: z0!, x1: x1!, z1: z1!, alongX: alongX === 1, spine: spine!, gap0: gap0!, gap1: gap1! };
  };

  test("CITY-13: whole stalls in front of every building on a paved lot, clear of its drive lane, truck yard and entrances", () => {
    expect([PARKING.width, PARKING.length, PARKING.aisle].map((m) => +(m / 0.3048).toFixed(1))).toEqual([9, 18, 24]);
    for (const seed of [1, 2, 3, 7, 11, 12]) {
      const plan = mixedTownPlan(seed);
      const p = seed === 1 ? P : (mixed(seed).paving as Paving);
      let filled = 0;
      let twoRows = 0;
      plan.pavement.forEach((r) => {
        if (r.block === undefined) return; // courts and lots: CITY-14
        const b = plan.blocks[r.block]!;
        const g = fieldAt(p, b.x, b.z);
        const north = Math.cos(b.yaw) > 0;
        const wall = b.z + (north ? -1 : 1) * (b.depth / 2);
        const street = north ? r.z0 : r.z1;
        // On the lot, in the yard in front, over most of its width.
        expect(g.x0).toBeGreaterThanOrEqual(r.x0);
        expect(g.x1).toBeLessThanOrEqual(r.x1);
        expect(g.x1 - g.x0).toBeGreaterThan(0.8 * (r.x1 - r.x0));
        const [near, far] = north ? [g.z0 - street, wall - g.z1] : [street - g.z1, g.z0 - wall];
        expect(near).toBeGreaterThan(0);
        const store = BLOCK_TYPES[b.type].glassEvery > 0;
        expect(g.alongX).toBe(!store);
        // An aisle at the street and a drive lane past the walkway; or a truck yard.
        if (store) expect(near).toBeGreaterThanOrEqual(PARKING.aisle - 1e-3);
        expect(far).toBeGreaterThanOrEqual(PARKING.aisle + (store ? PARKING.walkway : 0) - 1e-3);
        // Whole stalls along and across.
        const n = (store ? g.z1 - g.z0 : g.x1 - g.x0) / PARKING.width;
        expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-3);
        const across = store ? g.x1 - g.x0 : g.z1 - g.z0;
        if (store) {
          const rows = (across - 2 * PARKING.length) / STALL_PITCH;
          expect(Math.abs(rows - Math.round(rows))).toBeLessThan(1e-3);
        } else {
          // One row, or two facing across an aisle where the trucks' yard is left.
          const two = Math.abs(wall - street) >= PARKING.edge + STALL_PITCH + PARKING.truckYard;
          expect(across).toBeCloseTo(two ? STALL_PITCH : PARKING.length, 3);
          if (two) expect(far).toBeGreaterThanOrEqual(PARKING.truckYard - 1e-3);
          twoRows += two ? 1 : 0;
        }
        filled += Math.round(n);
        // The way in from each entrance crosses no line.
        for (const lot of STREETS.entranceLots) {
          const cx = r.x0 - CITY.street / 2 + (CITY.blockX - CITY.lotsPerRow * CITY.lotWidth) / 2 + (lot + 0.5) * CITY.lotWidth;
          expect(surfaceAt(p, cx, street - (north ? 1 : -1) * 3)).toBe("drive");
          for (let dx = -STREETS.entranceHalf; dx <= STREETS.entranceHalf; dx += 0.25)
            for (let d = 0; d < 20; d += 0.05) if (!store || d < 7) check(!onStallLine(p, cx + dx, street + (north ? d : -d)), () => `seed ${seed}: a line across the entrance of ${b.type} ${b.id}, ${dx} m off its middle, ${d} m in`);
        }
        // No line under the building or beside it.
        for (let x = b.x - b.width / 2; x <= b.x + b.width / 2; x += 0.31) for (const d of [-1, 0, 2, 5]) check(!onStallLine(p, x, wall + (north ? -d : d)), () => `seed ${seed}: a line ${d} m off the front of ${b.type} ${b.id}`);
      });
      expect(filled).toBeGreaterThan(300);
      expect(twoRows).toBeGreaterThanOrEqual(6); // every metal building's
    }
  });

  test("CITY-13: the lines are where the stalls are: 0.10 m wide, 2.74 m apart, 5.49 m long off a shared spine", () => {
    const plan = mixedTownPlan(1);
    const step = 0.01;
    /** Widths and middles of the painted stretches along a line. */
    const runs = (at: (u: number) => boolean, u0: number, u1: number) => {
      const out: { mid: number; len: number }[] = [];
      let from: number | null = null;
      for (let k = 0; k <= Math.round((u1 - u0) / step); k++) {
        const u = u0 + k * step;
        if (at(u) && from === null) from = u;
        else if (!at(u) && from !== null) {
          out.push({ mid: (from + u - step) / 2, len: u - from });
          from = null;
        }
      }
      return out;
    };
    for (const type of ["stripMall", "bigBox", "warehouse", "metalBuilding"] as const) {
      const b = plan.blocks.find((x) => x.type === type)!;
      const g = fieldAt(P, b.x, b.z);
      const [s0, s1] = g.alongX ? [g.x0, g.x1] : [g.z0, g.z1];
      const into = g.alongX && Math.abs(g.spine - g.z1) < 0.01 ? -1 : 1;
      const at = (s: number, t: number) => (g.alongX ? onStallLine(P, s, t) : onStallLine(P, t, s));
      const mid = (s0 + s1) / 2;
      const inGap = (s: number) => Math.abs(s - mid) > g.gap0 + 0.1 && Math.abs(s - mid) < g.gap1 - 0.1;
      const lines = runs((s) => at(s, g.spine + into * 3), s0 - 1, s1 + 1);
      const want = Array.from({ length: Math.round((s1 - s0) / PARKING.width) + 1 }, (_, k) => s0 + k * PARKING.width).filter((s) => !inGap(s));
      expect(lines.length, type).toBe(want.length);
      lines.forEach((l, k) => {
        expect(Math.abs(l.mid - want[k]!)).toBeLessThan(0.02);
        expect(Math.abs(l.len - PARKING.line)).toBeLessThan(0.025);
      });
      // One line from its spine out: a stall's length; and across the lot, a spine every module.
      const s = want[3]!;
      let reach = 0;
      while (at(s, g.spine + into * (reach + step))) reach += step;
      expect(Math.abs(reach - PARKING.length)).toBeLessThan(0.06);
      const [t0, t1] = g.alongX ? [g.z0, g.z1] : [g.x0, g.x1];
      const spines = runs((t) => at(s + PARKING.width / 2, t), t0 - 1, t1 + 1);
      expect(spines.length).toBe(g.alongX ? (t1 - t0 > STALL_PITCH - 0.01 ? 2 : 1) : Math.round((t1 - t0 - 2 * PARKING.length) / STALL_PITCH) + 1);
    }
  });

  test("CITY-13: no stalls off the paved lots, and paint changes no surface", () => {
    const plan = mixedTownPlan(1);
    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++) {
        const c = { x: lineX(i) + CITY.blockX / 2, z: lineZ(j) + CITY.blockZ / 2 };
        // (A park's lane has none.)
        const lot = plan.pavement.some((r) => r.use !== "lane" && Math.floor((r.x0 + 1 + H) / CITY.blockX) <= i && Math.floor((r.x1 - 1 + H) / CITY.blockX) >= i && r.z0 < lineZ(j + 1) && r.z1 > lineZ(j));
        const g = fieldAt(P, c.x, c.z);
        expect(g.x1 > g.x0).toBe(lot);
      }
    const cover = coverOf("mixed", 1, P);
    const bare = { ...cover, paving: { ...P, stalls: new Float32Array(P.stalls.length) } };
    const g = fieldAt(P, plan.blocks[1]!.x, plan.blocks[1]!.z);
    for (let x = g.x0; x < g.x1; x += 1.7) for (let z = g.z0; z < g.z1; z += 0.9) expect(coverAt(cover, x, z)).toBe(coverAt(bare, x, z));
    expect(sharedTown("houses").paving ?? null).toBeNull();
  });
});

describe("Spec 05 v1.6 — slice B's zones", () => {
  test("CITY-14: apartments around courts, mobile homes in their spaces, the school's blocks touching, churches on three lots", () => {
    for (const seed of [1, 2, 7]) {
      const plan = mixedTownPlan(seed);
      const p = seed === 1 ? P : (mixed(seed).paving as Paving);
      const inside = (f: { x0: number; z0: number; x1: number; z1: number }, r: { x0: number; z0: number; x1: number; z1: number }) => f.x0 >= r.x0 - 1e-6 && f.x1 <= r.x1 + 1e-6 && f.z0 >= r.z0 - 1e-6 && f.z1 <= r.z1 + 1e-6;
      const feet = new Map(plan.blocks.map((b) => [b, footprint([b])]));
      const of = (...types: string[]) => plan.blocks.filter((b) => types.includes(b.type));
      const stalls = (r: { x0: number; z0: number }) => {
        const q = 8 * (Math.floor((r.x0 + 1 + H) / CITY.blockX) + Math.floor((r.z0 + 1 + H) / CITY.blockZ) * NX);
        const [x0, z0, x1, z1, alongX, , , gap] = p.stalls.subarray(q, q + 8) as unknown as number[];
        return { x0: x0!, z0: z0!, x1: x1!, z1: z1!, alongX, gap: gap! };
      };
      // Seven complexes on ten blocks: four buildings around each block's court, each facing its street.
      const complexes = plan.zones.filter((z) => z.id === "apartments");
      const courts = plan.pavement.filter((r) => r.use === "court" && complexes.some((z) => r.x0 > z.x0 && r.x1 < z.x1 && r.z0 > z.z0 && r.z1 < z.z1));
      expect([complexes.length, courts.length]).toEqual([7, 10]);
      for (const r of courts) {
        const mid = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
        const around = of("apartments").filter((b) => Math.abs(b.x - mid.x) < CITY.blockX / 2 && Math.abs(b.z - mid.z) < CITY.blockZ / 2);
        expect(around.map((b) => `${b.x < mid.x ? "w" : "e"}${b.z < mid.z ? "n" : "s"}`).sort()).toEqual(["en", "es", "wn", "ws"]);
        for (const b of around) expect(Math.sign(Math.cos(b.yaw))).toBe(b.z < mid.z ? 1 : -1);
        const s = stalls(r);
        const n = (s.x1 - s.x0) / PARKING.width;
        expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-3);
        expect(n).toBeGreaterThan(30);
        expect(inside(s, r)).toBe(true);
        // The drive from each street comes in through the open middle.
        for (let d = -PARKING.aisle / 2; d <= PARKING.aisle / 2; d += 0.25) for (let z = r.z0; z <= r.z1; z += 0.3) check(!onStallLine(p, mid.x + d, z), () => `seed ${seed}: a line across the court's drive at ${mid.x + d}, ${z}`);
        for (const z of [r.z0 - 0.3, r.z1 + 0.3]) expect(surfaceAt(p, mid.x, z)).toBe("drive");
      }
      // Mobile homes: each on its own 14 m of the lane, beside it.
      const lanes = plan.pavement.filter((r) => r.use === "lane");
      expect(lanes.length).toBe(4);
      const homes = of("singleWide", "doubleWide");
      const taken = new Set<string>();
      for (const h of homes) {
        const f = feet.get(h)!;
        const k = lanes.findIndex((r) => h.x > r.x0 && h.x < r.x1 && Math.abs(h.z - r.z0) < CITY.blockZ / 2);
        const r = lanes[k]!;
        const mid = (r.x0 + r.x1) / 2;
        const space = Math.floor((h.x - mid) / 14 + 6.5);
        const x0 = mid + (space - 6.5) * 14;
        expect(space >= 0 && space < 13 && f.x0 > x0 && f.x1 < x0 + 14).toBe(true);
        const gap = h.z < r.z0 ? r.z0 - f.z1 : f.z0 - r.z1;
        expect(gap).toBeCloseTo(3, 6);
        const id = `${k} ${space} ${h.z < r.z0}`;
        expect(taken.has(id)).toBe(false);
        taken.add(id);
      }
      expect(homes.length).toBe(taken.size);
      // A group's blocks touch, but for their 5 cm joint, without overlapping.
      // (A penthouse is on its building, not beside it: CITY-06.)
      const group = (lead: { id: number }) => plan.blocks.filter((b) => b.group === lead.id && b.type !== "penthouse");
      for (const lead of plan.blocks.filter((b) => b.group === b.id)) {
        const list = group(lead).map((b) => feet.get(b)!);
        if (list.length < 2) continue;
        list.forEach((f, i) => {
          const near = list.filter((o, k) => k !== i && Math.min(f.x1, o.x1) - Math.max(f.x0, o.x0) > -0.06 && Math.min(f.z1, o.z1) - Math.max(f.z0, o.z0) > -0.06);
          expect(near.length).toBeGreaterThan(0);
          for (const o of near) expect(Math.min(f.x1, o.x1) - Math.max(f.x0, o.x0) <= 1e-6 || Math.min(f.z1, o.z1) - Math.max(f.z0, o.z0) <= 1e-6).toBe(true);
        });
      }
      // Churches on three lots of a block that keeps its other houses.
      const churches = plan.zones.filter((z) => z.id === "church");
      expect(churches.length).toBe(2);
      const houses = seed === 1 ? w1.buildings : mixed(seed).buildings;
      for (const z of churches) {
        expect(z.x1 - z.x0).toBeCloseTo(3 * CITY.lotWidth, 6);
        const [nave] = of("churchNave").filter((b) => b.x > z.x0 && b.x < z.x1 && b.z > z.z0 && b.z < z.z1);
        for (const b of plan.blocks.filter((k) => k.group === nave!.group)) expect(inside(feet.get(b)!, z)).toBe(true);
        const i = Math.floor((z.x0 + H) / CITY.blockX);
        const j = Math.floor((z.z0 + 1 + H) / CITY.blockZ);
        const here = (h: { x: number; z: number }) => Math.floor((h.x + H) / CITY.blockX) === i && Math.floor((h.z + H) / CITY.blockZ) === j;
        const before = generateNeighborhood(seed, (h) => here(h) && !(h.x > z.x0 && h.x < z.x1 && h.z < z.z1)).buildings;
        expect(before.length).toBeGreaterThan(5);
        expect(houses.filter(here).map((h) => h.id)).toEqual(before.map((h) => h.id));
      }
      // Every lot's stalls, whichever side its street is on: whole stalls, clear of the way in.
      for (const r of plan.pavement.filter((q) => q.use === "lot")) {
        const s = stalls(r);
        expect(inside(s, r)).toBe(true);
        const n = (s.x1 - s.x0) / PARKING.width;
        expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-3);
        expect(n).toBeGreaterThanOrEqual(5);
        expect(r.south ? r.z1 - s.z1 : s.z0 - r.z0).toBeGreaterThanOrEqual(PARKING.aisle - 1e-3);
      }
    }
  });

  test("CITY-15: downtown's rows face their streets side by side, its towers are as planned; the hospital, high school and mall stand clear of their lots", () => {
    for (const seed of [1, 2, 7]) {
      const plan = mixedTownPlan(seed);
      const p = seed === 1 ? P : (mixed(seed).paving as Paving);
      const zone = (id: string) => plan.zones.find((z) => z.id === id)!;
      const inside = (b: { x: number; z: number }, r: { x0: number; z0: number; x1: number; z1: number }) => b.x > r.x0 && b.x < r.x1 && b.z > r.z0 && b.z < r.z1;
      const core = plan.blocks.filter((b) => inside(b, zone("downtown")));
      const stories = (t: string) => core.filter((b) => b.type === t).map((b) => b.stories!).sort((a, b) => a - b);
      expect(stories("highRise")).toEqual([24, 38]);
      expect(plan.blocks.filter((b) => b.type === "highRise").map((b) => b.cls)).toEqual(["standard", "standard"]);
      expect(stories("midRise")).toEqual([5, 5, 5, 5, 6, 8, 10, 12, 14]);
      expect([...new Set(stories("lowRise"))]).toEqual([2, 3, 4]);
      // Each front is on its street's sidewalk (a tower's behind a small plaza); neighbors stand a joint apart
      // or an alley, never less. Buildings on all four sides of every block with a court.
      const rows = new Map<string, typeof core>();
      for (const b of core) {
        if (!["lowRise", "midRise", "highRise"].includes(b.type)) continue;
        const f = footprint([b]);
        const i = Math.floor((b.x + H) / CITY.blockX);
        const j = Math.floor((b.z + H) / CITY.blockZ);
        const face = Math.abs(Math.cos(b.yaw)) > 0.5 ? (Math.cos(b.yaw) > 0 ? "north" : "south") : Math.sin(b.yaw) > 0 ? "west" : "east";
        const S = CITY.street / 2;
        const gaps = { north: f.z0 - lineZ(j) - S, south: lineZ(j + 1) - S - f.z1, west: f.x0 - lineX(i) - S, east: lineX(i + 1) - S - f.x1 };
        expect(gaps[face]).toBeCloseTo(b.type === "highRise" ? 6 : 3, 6);
        for (const g of Object.values(gaps)) expect(g).toBeGreaterThan(3 - 1e-6);
        const key = `${i} ${j} ${face}`;
        rows.set(key, [...(rows.get(key) ?? []), b]);
      }
      let joints = 0;
      for (const row of rows.values()) {
        if (Math.abs(Math.cos(row[0]!.yaw)) < 0.5) {
          expect(row.length).toBe(1);
          continue;
        }
        const feet = row.map((b) => footprint([b])).sort((a, b) => a.x0 - b.x0);
        for (let k = 1; k < feet.length; k++) {
          const gap = feet[k]!.x0 - feet[k - 1]!.x1;
          expect(gap).toBeGreaterThan(0.1);
          if (gap < 0.2) joints++;
        }
      }
      expect(joints).toBeGreaterThan(5);
      // Ten small courts, open for their drive; no open lot takes a side.
      const area = (r: { x0: number; x1: number; z0: number; z1: number }) => (r.x1 - r.x0) * (r.z1 - r.z0);
      const parking = plan.pavement.filter((r) => inside({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 }, zone("downtown")));
      expect(parking.map((r) => r.use)).toEqual(Array(10).fill("court"));
      expect(parking.reduce((s, r) => s + area(r), 0)).toBeLessThan(0.25 * area(zone("downtown")));
      for (const r of parking) {
        const [i, j] = [Math.floor((r.x0 + H) / CITY.blockX), Math.floor((r.z0 + H) / CITY.blockZ)];
        for (const face of ["north", "south", "west", "east"]) expect(rows.has(`${i} ${j} ${face}`)).toBe(true);
        expect([...p.stalls.subarray(8 * (i + j * NX) + 6, 8 * (i + j * NX) + 7)][0]).toBeLessThanOrEqual(-1);
        expect(p.stalls[8 * (i + j * NX) + 7]).toBeGreaterThanOrEqual(PARKING.aisle / 2);
      }
      // Its trees: every one on grass, none on a lot or a plaza's paving; crowns clear of every wall, greens of buildings.
      const places = new Map(plan.planting.map((q) => [`${q.x} ${q.z}`, q]));
      const trees = (seed === 1 ? w1 : mixed(seed)).trees!.specs.filter((t) => places.has(`${t.x} ${t.z}`));
      expect(trees.length).toBeGreaterThan(400);
      const ground = coverOf("mixed", seed, p);
      const feetOf = plan.blocks.filter((b) => inside(b, zone("downtown")) || ["hospital", "highSchool", "school"].some((id) => inside(b, zone(id)))).map((b) => footprint([b]));
      for (const t of trees) {
        expect(t.crownWidth).toBeLessThanOrEqual(places.get(`${t.x} ${t.z}`)!.crown);
        for (const f of feetOf) check(Math.hypot(Math.max(f.x0 - t.x, 0, t.x - f.x1), Math.max(f.z0 - t.z, 0, t.z - f.z1)) > t.crownWidth / 2, () => `seed ${seed}: tree ${t.id} against a wall`);
        expect(coverAt(ground, t.x, t.z)).toBe("lawn");
      }
      for (const g of plan.greens) for (const f of feetOf) expect(g.x1 <= f.x0 || g.x0 >= f.x1 || g.z1 <= f.z0 || g.z0 >= f.z1).toBe(true);
      // The hospital and the schools each fill one block with their lot, a walk's width apart, both on the
      // street its doors face.
      for (const id of ["hospital", "highSchool", "school"]) {
        const at = zone(id);
        const f = footprint(plan.blocks.filter((b) => inside(b, at)));
        const lot = plan.pavement.find((r) => inside({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 }, at))!;
        expect(lot.x0 - f.x1).toBeCloseTo(3, 6);
        expect([at.x1 - at.x0, at.z1 - at.z0, lot.z0]).toEqual([CITY.blockX - CITY.street, CITY.blockZ - CITY.street, at.z0]);
        expect(f.z0 - lot.z0).toBeLessThan(15);
        expect(area(f) + area(lot)).toBeGreaterThan(0.5 * area(at));
      }
      // The hospital and the high school beside a lot; the mall amid its six.
      const lotIn = (id: string) => plan.pavement.filter((r) => r.x0 >= zone(id).x0 - 1e-6 && r.x1 <= zone(id).x1 + 1e-6 && r.z0 >= zone(id).z0 - 1e-6 && r.z1 <= zone(id).z1 + 1e-6);
      expect(["hospital", "highSchool", "mall"].map((id) => lotIn(id).length)).toEqual([1, 1, 6]);
      // The mall: a cross whose lots take under four fifths of the ground its walls leave; whole stalls, an aisle at
      // each street and between lots, and a drive lane past the walk along every wall.
      const mall = plan.blocks.filter((b) => inside(b, zone("mall"))).map((b) => footprint([b]));
      expect(mall.length).toBe(7);
      const covered = mall.reduce((a, f) => a + area(f), 0) / area(zone("mall"));
      expect(covered).toBeGreaterThan(0.2);
      expect(covered).toBeLessThan(0.35);
      let stalls = 0;
      for (const r of lotIn("mall")) {
        const q = 8 * (Math.floor(((r.x0 + r.x1) / 2 + H) / CITY.blockX) + Math.floor(((r.z0 + r.z1) / 2 + H) / CITY.blockZ) * NX);
        const s = [...p.stalls.subarray(q, q + 8)];
        const f = { x0: s[0]!, z0: s[1]!, x1: s[2]!, z1: s[3]! };
        const n = (f.z1 - f.z0) / PARKING.width;
        const rows = (f.x1 - f.x0 - 2 * PARKING.length) / STALL_PITCH + 1;
        for (const v of [n, rows]) expect(Math.abs(v - Math.round(v))).toBeLessThan(1e-3);
        stalls += Math.round(n) * Math.round(rows) * 2;
        const at = zone("mall");
        for (const d of [f.x0 - at.x0, at.x1 - f.x1, f.z0 - at.z0, at.z1 - f.z1]) expect(d).toBeGreaterThanOrEqual(PARKING.aisle - 1e-3);
        for (const w of mall) expect(Math.max(w.x0 - f.x1, f.x0 - w.x1, w.z0 - f.z1, f.z0 - w.z1)).toBeGreaterThanOrEqual(PARKING.aisle + PARKING.walkway - 1e-3);
      }
      // About what a mall of its size has: 4 to 5 stalls per 1,000 sq ft of its two floors.
      const per = stalls / ((2 * mall.reduce((a, f) => a + area(f), 0)) / 92.9);
      expect(per).toBeGreaterThan(3);
      expect(per).toBeLessThan(5);
    }
  });
});

describe("Spec 05 — the park", () => {
  test("CITY-15: the park's walks join each other and the curb on all four sides, and are drawn from the cover's rule", () => {
    const k = P.park!;
    const [mx, mz] = [(k.x0 + k.x1) / 2, (k.z0 + k.z1) / 2];
    // In from the middle of each side: the curb, then concrete all the way to the loop, then lawn.
    for (const [x, z, dx, dz] of [[k.x0, mz, 1, 0], [k.x1, mz, -1, 0], [mx, k.z0, 0, 1], [mx, k.z1, 0, -1]] as const) {
      for (let s = 0.05; s < PARK_PATHS.edge + PARK_PATHS.half; s += 0.2) expect(surfaceAt(P, x + s * dx, z + s * dz)).toBe("path");
      expect(coverAt(coverOf("mixed", 1, P), x + 9 * dx, z + 9 * dz)).toBe("lawn");
    }
    for (const [x, z] of [[k.x0 - 0.05, mz], [mx, k.z0 - 0.05], [mx, k.z1 + 0.05]] as const) expect(surfaceAt(P, x, z)).toBe("curb");
    // From each corner of the loop along its diagonal to the round walk, without a gap; the bed in it is lawn.
    const [a, b] = [mx - k.x0 - PARK_PATHS.edge, mz - k.z0 - PARK_PATHS.edge];
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const)
      for (let t = 1; t * Math.hypot(a, b) > PARK_PATHS.ring[0]; t -= 0.005) expect(surfaceAt(P, mx + sx * t * a, mz + sz * t * b)).toBe("path");
    expect(surfaceAt(P, mx, mz)).toBeNull();
    // Its trees are clear of the walks by their stems; no walk anywhere else in town.
    const trees = w1.trees!.specs.filter((t) => t.x > k.x0 && t.x < k.x1 && t.z > k.z0 && t.z < k.z1);
    expect(trees.length).toBeGreaterThan(25);
    for (const t of trees) expect(pathDistance(P, t.x, t.z)).toBeGreaterThan(t.dbh / 2);
    expect(pathDistance(P, k.x0 - 0.1, mz)).toBeGreaterThan(1e5);
  });
});

describe("Spec 17 — streets in the roughness", () => {
  const cover = coverOf("mixed", 1, P);

  test("TERR-29: streets count as pavement by area, whichever nodes they fall on", () => {
    const cell = TERRAIN.cell;
    const x0 = -H - 100;
    const n = Math.ceil((CITY.extent + 200) / cell) + 1;
    const share = pavedShare(P, { cell, originX: x0, originZ: x0, nx: n, nz: n });
    let area = 0;
    let most = 0;
    for (const s of share) {
      area += s * cell * cell;
      most = Math.max(most, s);
    }
    let hits = 0;
    const step = 0.7;
    for (let x = x0 + 0.31; x < H + 100; x += step) for (let z = x0 + 0.17; z < H + 100; z += step) if (paved(P, x, z) || onLot(P, x, z)) hits++;
    expect(Math.abs(area / (hits * step * step) - 1)).toBeLessThan(0.03);
    expect(most).toBeLessThanOrEqual(1);
    // Every east–west street alike, though only every second one falls on a row of nodes.
    const row = (j: number) => {
      let a = 0;
      for (let k = 0; k < n; k++) if (Math.abs(x0 + k * cell - lineZ(j)) < 25) a += share[Math.round((lineX(2) + 100 - x0) / cell) + k * n]! * cell;
      return a;
    };
    for (let j = 1; j < 10; j++) expect(row(j)).toBeGreaterThan(2 * STREETS.half - 0.01);
  });

  test("TERR-29: the standing town's field is its buildings'; without buildings the streets smooth it", () => {
    const without = { ...cover, paving: undefined };
    const a = new TownRoughness(cover, w1.buildings, w1.trees!.specs, w1.blocks).field;
    const b = new TownRoughness(without, w1.buildings, w1.trees!.specs, w1.blocks).field;
    let inside = 0;
    let changed = 0;
    for (let q = 0; q < a.lnZ0.length; q++) {
      const x = a.originX + (q % a.nx) * a.cell;
      const z = a.originZ + Math.floor(q / a.nx) * a.cell;
      if (Math.max(Math.abs(x), Math.abs(z)) > H - 100) continue;
      inside++;
      if (a.lnZ0[q] !== b.lnZ0[q]) changed++;
    }
    expect(inside).toBeGreaterThan(10_000);
    expect(changed / inside).toBeLessThan(0.01);
    const node = new RoughnessBuilder(cover, { x0: -H, z0: -H, x1: H, z1: H });
    const g = node.grid;
    const at = (v: Float32Array, x: number, z: number) => v[Math.round((x - g.originX) / g.cell) + Math.round((z - g.originZ) / g.cell) * g.nx]!;
    const lawn = Math.log(TERRAIN.z0Cover.lawn);
    const pave = Math.log(TERRAIN.z0Cover.pavement);
    // A node on a side street: 8.2 m of its 20 m paved. One in a back yard: none.
    const s = (2 * (STREETS.half + STREETS.curb)) / TERRAIN.cell;
    expect(at(node.baseCover, lineX(2), lineZ(4) + 60)).toBeCloseTo((1 - s) * lawn + s * pave, 5);
    expect(at(node.baseCover, lineX(2) + 100, lineZ(4) + 60)).toBeCloseTo(lawn, 5);
    // Over the field's window, bare house blocks read lawn with their paved share, about a sixth.
    const bare = new TownRoughness(cover, []).field;
    const share = (lawn - at(bare.lnZ0, 900, -300)) / (lawn - pave);
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.22);
  });

  test("TERR-29: a track lodges and scours nothing on the streets", () => {
    // (A street among houses, 10 rows north of downtown's middle.)
    const z = lineZ(3) + 30;
    expect(coverAt(cover, lineX(6), z)).toBe("pavement");
    expect(coverAt(cover, lineX(6) + 30, z - 15)).toBe("lawn");
    const sim = createSim({ town: "mixed", trees: false, area: { x: lineX(6), z, radius: 1 }, start: { x: lineX(6) - 60, z } }, 1, { vPeak: 85, rMax: 100, heading: 0, translationSpeed: 15, tUp: 0.5 });
    expect(coverAt(sim.snapshot.groundCover!, lineX(6), z)).toBe("pavement");
    for (let i = 0; i < 40; i++) sim.advance(0.2);
    const tr = sim.snapshot.groundTrack as GroundTrack;
    const seen = { lawn: 0, pavement: 0 };
    for (const t of tr.list)
      for (let c = 0; c < t.state.length; c++) {
        if (t.cover[c] === 1 && t.state[c]) seen.lawn++;
        if (t.cover[c] === 2) {
          seen.pavement++;
          expect(t.state[c]).toBe(0);
        }
      }
    expect(seen.lawn).toBeGreaterThan(100);
    expect(seen.pavement).toBeGreaterThan(100);
  });
});

describe("Spec 06 — drawing the streets", () => {
  test("REND-35: the ground material reads the same data as the sim's cover", () => {
    const t = streetTexels(P);
    expect([t.arms.nx, t.arms.nz]).toEqual([NX + 1, NZ + 1]);
    expect([...t.arms.data]).toEqual([...P.arms]);
    expect(t.drives.data).toBe(P.drives);
    expect(t.drives.nx * t.drives.nz * 4).toBe(P.drives.length);
    // Four texels a block: its stalls, its own paved lot or the paved zone it lies in, and its green pockets.
    expect([t.stalls.nx, t.stalls.nz]).toEqual([4 * NX, NZ]);
    const zones = splitCover(coverOf("mixed", 1, P)).lots;
    const z = streetTexels(P, zones).stalls.data;
    for (let k = 0; k < NX * NZ; k++) {
      expect([...z.subarray(16 * k, 16 * k + 8)]).toEqual([...P.stalls.subarray(8 * k, 8 * k + 8)]);
      const c = { x: lineX(k % NX) + CITY.blockX / 2, z: lineZ(Math.floor(k / NX)) + CITY.blockZ / 2 };
      const r = zones.find((q) => !q.green && c.x > q.x0 && c.x < q.x1 && c.z > q.z0 && c.z < q.z1);
      expect([...z.subarray(16 * k + 8, 16 * k + 12)]).toEqual(r ? [r.x0, r.z0, r.x1, r.z1] : [...P.blockLots.subarray(4 * k, 4 * k + 4)]);
      // The pockets, as the shader has them, are the cover's: one rectangle about the block's middle, in each quarter.
      const [g0, g1, h0, h1] = z.subarray(16 * k + 12, 16 * k + 16) as unknown as [number, number, number, number];
      const here = zones.filter((q) => q.green && Math.abs(q.x0 - c.x) < CITY.blockX / 2 && Math.abs(q.z0 - c.z) < CITY.blockZ / 2);
      expect(here.length).toBe(g1 > g0 ? 4 : 0);
      for (const q of here) {
        const [mx, mz] = [Math.abs((q.x0 + q.x1) / 2 - c.x), Math.abs((q.z0 + q.z1) / 2 - c.z)];
        [mx - (q.x1 - q.x0) / 2, mx + (q.x1 - q.x0) / 2, mz - (q.z1 - q.z0) / 2, mz + (q.z1 - q.z0) / 2].forEach((v, n) => expect(v).toBeCloseTo([g0, g1, h0, h1][n]!, 3));
        expect(coverAt(coverOf("mixed", 1, P), (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2)).toBe("lawn");
      }
    }
    // A crossing in the middle of town has all four arms; the superblocks' edges miss one.
    expect(P.arms[2 + 3 * (NX + 1)]).toBe(ARM.north | ARM.south | ARM.east | ARM.west);
    expect(P.arms[4 + 16 * (NX + 1)]! & ARM.east).toBe(0);
    expect(P.arms[5 + 16 * (NX + 1)]! & ARM.west).toBe(0);
    expect(P.arms[0]).toBe(ARM.south | ARM.east);
    // Its paved lots are drawn from their own edges, not the blended mask; a cover without streets as before.
    const cover = coverOf("mixed", 1, P);
    const s = splitCover(cover);
    const plan = mixedTownPlan(1);
    expect(s.lots.length).toBe(plan.zones.filter((q) => ["shopping", "industrial", "mall"].includes(q.id)).length + plan.grounds.length + plan.greens.length);
    expect(s.rest.rects.every((r) => r.kind !== "pavement")).toBe(true);
    const urban = { base: "farmland" as const, rects: [{ x0: 0, z0: 0, x1: 9, z1: 9, kind: "pavement" as const }] };
    expect(splitCover(urban)).toEqual({ lots: [], rest: urban });
  });
});

