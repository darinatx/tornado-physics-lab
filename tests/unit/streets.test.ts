/** Spec 05 v1.3, 06 v1.36, 17 v1.6: the mixed town's streets, curbs and driveways. */
import { describe, expect, test } from "vitest";
import { LAYOUT } from "../../src/config/buildings";
import { STREETS, TERRAIN } from "../../src/config/terrain";
import { blockToWorld } from "../../src/core/blocks/layout";
import { ARM, pavedShare, surfaceAt } from "../../src/core/terrain/paving";
import type { Paving } from "../../src/core/terrain/paving";
import type { TreeSpec } from "../../src/core/trees/tree";
import { coverAt, RoughnessBuilder } from "../../src/core/terrain/roughness";
import { splitCover, streetTexels } from "../../src/render/streets";
import { CITY, containsPoint } from "../../src/sim/city";
import { GroundTrack } from "../../src/sim/groundTrack";
import { createSim } from "../../src/sim/loop";
import { coverOf, mixedTownPlan } from "../../src/sim/mixedTown";
import { TownRoughness } from "../../src/sim/terrain";
import { createWorld } from "../../src/sim/world";

const mixed = (seed: number) => createWorld(seed, true, undefined, undefined, undefined, undefined, "mixed");
const H = CITY.extent / 2;
const lineX = (i: number) => -H + i * CITY.blockX;
const lineZ = (j: number) => -H + j * CITY.blockZ;
const NX = 13;
const NZ = 23;
/** Superblocks close the street under these blocks (column i, below row j): the two big boxes. */
const closed = (i: number, j: number) => (i === 4 || i === 7) && j === 16;
/** A point in a house's own frame, in the world. */
const toWorld = (b: { x: number; z: number; yaw: number }, lx: number, lz: number) => {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c };
};
const paved = (p: Paving, x: number, z: number) => surfaceAt(p, x, z) !== null;
const w1 = mixed(1);
const P = w1.paving!;

describe("Spec 05 — streets and driveways", () => {
  test("CITY-11: a street along every block edge, closed inside a superblock, 7.92 m between its curbs", () => {
    for (let i = 0; i <= NX; i++) for (let z = lineZ(0); z <= lineZ(NZ); z += 7) expect(surfaceAt(P, lineX(i), z)).toBe("asphalt");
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
      const p = w.paving!;
      for (const b of w.buildings)
        for (let k = 0; k <= 12; k++) {
          // Just inside the walls, all round.
          const u = (k / 12 - 0.5) * (b.width - 0.1);
          const v = (k / 12 - 0.5) * (b.depth - 0.1);
          for (const [lx, lz] of [[u, -b.depth / 2 + 0.05], [u, b.depth / 2 - 0.05], [-b.width / 2 + 0.05, v], [b.width / 2 - 0.05, v]] as const) {
            const q = toWorld(b, lx, lz);
            expect(paved(p, q.x, q.z)).toBe(false);
          }
        }
      for (const b of w.blocks)
        for (let k = 0; k <= 40; k++)
          for (const s of [-1, 1]) {
            const a = blockToWorld(b, (k / 40 - 0.5) * b.width, 0, (s * b.depth) / 2);
            const c = blockToWorld(b, (s * b.width) / 2, 0, (k / 40 - 0.5) * b.depth);
            expect(paved(p, a.x, a.z) || paved(p, c.x, c.z)).toBe(false);
          }
      for (const t of w.trees!.specs)
        for (let a = 0; a < 8; a++) expect(paved(p, t.x + (t.dbh / 2) * Math.cos((a * Math.PI) / 4), t.z + (t.dbh / 2) * Math.sin((a * Math.PI) / 4))).toBe(false);
    }
  });

  test("CITY-11: the houses-only town has no streets; the mixed town's trees are its trees, less those on driveways", () => {
    const h = createWorld(1, true);
    expect(h.paving).toBeNull();
    expect(coverOf("houses", 1).paving).toBeUndefined();
    const key = (t: TreeSpec) => JSON.stringify({ ...t, id: 0 }); // place, size and strengths alike
    const all = new Map(h.trees!.specs.map((t) => [key(t), t]));
    for (const t of w1.trees!.specs) expect(all.has(key(t))).toBe(true);
    const plan = mixedTownPlan(1);
    const before = h.trees!.specs.filter((t) => plan.houseAt(t.x, t.z)).length;
    const lost = before - w1.trees!.specs.length;
    expect(lost).toBeGreaterThan(0);
    expect(lost / before).toBeLessThan(0.1);
    expect(w1.trees!.specs.every((t, i) => t.id === i)).toBe(true);
  });

  test("CITY-12: a driveway from the whole of every garage door to the curb, and none without a garage", () => {
    let n = 0;
    for (const b of w1.buildings) {
      const g = b.panels.find((p) => p.isGarage);
      const front = b.z - Math.cos(b.yaw) * (b.depth / 2); // the front wall's middle
      const line = lineZ(Math.round((front + H) / CITY.blockZ));
      const toStreet = Math.sign(line - front);
      if (!g) {
        for (let k = 0; k <= 20; k++) for (const s of [5, 8, 11]) expect(paved(P, b.x + (k / 20 - 0.5) * 20, line - toStreet * s)).toBe(false);
        continue;
      }
      n++;
      const w = Math.min(LAYOUT.garageWidth, g.len * 0.9);
      for (const e of [-0.5, 0, 0.5]) {
        const q = toWorld(b, g.u + e * w, -b.depth / 2 - 0.05);
        expect(containsPoint(b, q.x, q.z)).toBe(false);
        // From the door straight out: driveway all the way, then the gutter.
        for (let z = q.z; Math.abs(line - z) > STREETS.half + 0.02; z += toStreet * 0.25) expect(surfaceAt(P, q.x, z)).not.toBeNull();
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
    mixedTownPlan(1).pavement.forEach((r) => {
      expect(entrances(r.x0 + 5, r.x1 - 5, r.z0 - 7.5 + STREETS.half + 0.07)).toBe(2);
      expect(entrances(r.x0 + 5, r.x1 - 5, r.z1 + 7.5 - STREETS.half - 0.07)).toBe(2);
    });
    expect(entrances(lineX(4) + 12, lineX(5) - 12, lineZ(16) + 4)).toBe(0); // inside the superblock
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
    for (let x = x0 + 0.31; x < H + 100; x += step) for (let z = x0 + 0.17; z < H + 100; z += step) if (paved(P, x, z)) hits++;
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
    const share = (lawn - at(bare.lnZ0, -300, -300)) / (lawn - pave);
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.22);
  });

  test("TERR-29: a track lodges and scours nothing on the streets", () => {
    expect(coverAt(cover, lineX(6), 20)).toBe("pavement");
    expect(coverAt(cover, lineX(6) + 20, 5)).toBe("lawn");
    const sim = createSim({ town: "mixed", trees: false, area: { x: 0, z: 0, radius: 1 }, start: { x: lineX(6) - 60, z: 30 } }, 1, { vPeak: 85, rMax: 100, heading: 0, translationSpeed: 15, tUp: 0.5 });
    expect(coverAt(sim.snapshot.groundCover!, lineX(6), 20)).toBe("pavement");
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
    // A crossing in the middle of town has all four arms; the superblocks' edges miss one.
    expect(P.arms[2 + 3 * (NX + 1)]).toBe(ARM.north | ARM.south | ARM.east | ARM.west);
    expect(P.arms[4 + 16 * (NX + 1)]! & ARM.east).toBe(0);
    expect(P.arms[5 + 16 * (NX + 1)]! & ARM.west).toBe(0);
    expect(P.arms[0]).toBe(ARM.south | ARM.east);
    // Its paved lots are drawn from their own edges, not the blended mask; a cover without streets as before.
    const cover = coverOf("mixed", 1, P);
    const s = splitCover(cover);
    expect(s.lots.length).toBe(mixedTownPlan(1).zones.length);
    expect(s.rest.rects.every((r) => r.kind !== "pavement")).toBe(true);
    const urban = { base: "farmland" as const, rects: [{ x0: 0, z0: 0, x1: 9, z1: 9, kind: "pavement" as const }] };
    expect(splitCover(urban)).toEqual({ lots: [], rest: urban });
  });
});

