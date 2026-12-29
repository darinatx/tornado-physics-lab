/**
 * Spec 15 — trees: placement, wind load, failure, roughness, determinism, treefall, debris,
 * pass-through and cost.
 */
import { describe, expect, test } from "vitest";
import { AIR_DENSITY } from "../../src/config/atmosphere";
import { HEAVY } from "../../src/config/debris";
import { DETAIL } from "../../src/config/structure";
import { TREES } from "../../src/config/trees";
import { buildFraming, qmul } from "../../src/core/structure/framing";
import { crownArea, crownCd, makeTree, rootPlate, stemMass } from "../../src/core/trees/tree";
import type { TreeSpec } from "../../src/core/trees/tree";
import {
  crownForce,
  failBound,
  newTreeState,
  pressureZ,
  snapCapacity,
  stemMoment,
  stepTree,
  treeLoad,
  uprootCapacity,
} from "../../src/core/trees/load";
import type { TreeEvent } from "../../src/core/trees/load";
import { z0At } from "../../src/core/terrain/roughness";
import { CITY, containsPoint, generateNeighborhood } from "../../src/sim/city";
import { createRng } from "../../src/sim/rng";
import { inCells } from "../../src/render/cellDraws";
import { TownRoughness, townCover } from "../../src/sim/terrain";
import type { Building } from "../../src/core/damage/types";
import { solidOf } from "../geometry";
import { MS_PER_MPH } from "../../src/config/units";
import { IMPACT } from "../../src/config/impacts";
import { clipEnvelope, housePartsTouched } from "../../src/core/impact/envelope";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import type { Vec3 } from "../../src/core/math/vec";
import type { TornadoState } from "../../src/core/wind/types";
import { bodyMass, fallenBody, shedWood, stemProbes, stubMass, topBody, treeSource, upright } from "../../src/core/trees/debris";
import type { TreeBody } from "../../src/core/trees/debris";
import { crownBase, treeMass } from "../../src/core/trees/tree";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { fallReaches, shedTreeDebris } from "../../src/sim/treeDebris";
import { lotTrees, TreeStand, townTrees } from "../../src/sim/trees";
import type { TreeHit } from "../../src/sim/trees";
import { TREE_POSE_STRIDE } from "../../src/sim/detailZone";
import type { DetailTree } from "../../src/sim/detailZone";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import { throwTop } from "../harness/throwTop";
import { baseState, check } from "../helpers";
import { exactHouse, rec } from "../houseHelpers";
import { LEAVES } from "../../src/config/trees";
import { leafMedian, leavesLeftAt } from "../../src/core/trees/leaves";

const DT = 1 / 60;

type Q4 = [number, number, number, number];
/** Rotate v by unit quaternion q (x, y, z, w). */
function rotQ(q: readonly number[], v: Vec3): Vec3 {
  const [x, y, z, w] = q as Q4;
  const tx = 2 * (y * v.z - z * v.y);
  const ty = 2 * (z * v.x - x * v.z);
  const tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + w * tx + (y * tz - z * ty), y: v.y + w * ty + (z * tx - x * tz), z: v.z + w * tz + (x * ty - y * tx) };
}
/** Quaternion product a·b. */
function mulQ(a: readonly number[], b: readonly number[]): Q4 {
  const [ax, ay, az, aw] = a as Q4;
  const [bx, by, bz, bw] = b as Q4;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}

const HALF = CITY.extent / 2;
let cache: { buildings: Building[]; trees: TreeSpec[] } | null = null;
function town() {
  if (!cache) {
    const buildings = generateNeighborhood(1).buildings;
    cache = { buildings, trees: townTrees(1, buildings) };
  }
  return cache;
}

/** The town's trees after an EF4-strength core crossed its middle, in damage steps of 0.16 s, every tree checked at
 *  every step or not: each run once, for the tests that compare the two (they only read them). */
const crossed = new Map<boolean, TreeStand>();
function crossing(every: boolean): TreeStand {
  let stand = crossed.get(every);
  if (!stand) {
    const { buildings, trees } = town();
    const field = new TownRoughness(townCover(CITY.extent), buildings, trees).field;
    crossed.set(every, (stand = new TreeStand(trees)));
    stand.everyStep = every;
    for (let t = 0; t <= 40; t += 0.16) stand.update(baseState({ center: { x: -300 + 15 * t, z: 40 }, velocity: { x: 15, z: 0 }, vMax: 80, rMax: 200 }), field, t);
  }
  return stand;
}

/** The world point of a house-local point. */
const toWorld = (b: Building, lx: number, lz: number) => ({
  x: b.x + lx * Math.cos(b.yaw) + lz * Math.sin(b.yaw),
  z: b.z - lx * Math.sin(b.yaw) + lz * Math.cos(b.yaw),
});

describe("Spec 15 — trees: placement", () => {
  test("TREE-01: seeded; clear of footprints, parts, streets; lot counts in range; canopy 12–25%", () => {
    const { buildings, trees } = town();
    // Seeded: same seed, same trees; another seed, other trees.
    const again = townTrees(1, buildings);
    expect(again.length).toBe(trees.length);
    expect(again.every((t, i) => t.x === trees[i]!.x && t.z === trees[i]!.z && t.dbh === trees[i]!.dbh && t.mor === trees[i]!.mor)).toBe(true);
    const other = townTrees(2, generateNeighborhood(2).buildings);
    expect(other.slice(0, 50).some((t, i) => t.x !== trees[i]!.x)).toBe(true);

    const lot = trees.filter((t) => t.setting === "lot" || t.setting === "street");
    const country = trees.filter((t) => t.setting === "belt" || t.setting === "grove");
    expect(lot.length).toBeGreaterThan(0);
    expect(country.length).toBeGreaterThan(0);
    // Sizes in range.
    for (const t of trees) {
      expect(t.dbh).toBeGreaterThanOrEqual(TREES.dbh[0]);
      expect(t.dbh).toBeLessThanOrEqual(TREES.dbh[1]);
    }
    // Never in a footprint: trunk and root plate at least 1.5 m from every wall (the footprint
    // grown by root plate + 1.5 m, then the trunk point tested against it).
    const byCell = new Map<string, Building[]>();
    for (const b of buildings) {
      const k = `${Math.floor(b.x / 50)},${Math.floor(b.z / 50)}`;
      (byCell.get(k) ?? byCell.set(k, []).get(k)!).push(b);
    }
    const nearHouses = (x: number, z: number) => {
      const out: Building[] = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(byCell.get(`${Math.floor(x / 50) + i},${Math.floor(z / 50) + j}`) ?? []));
      return out;
    };
    for (const t of lot) {
      const grow = rootPlate(t) + TREES.wallClear - 1e-6;
      for (const b of nearHouses(t.x, t.z)) {
        const big = { ...b, width: b.width + 2 * grow, depth: b.depth + 2 * grow };
        // Inside the grown rectangle but outside the rounded corners is still clear: check the
        // corner distance for points in the corner squares.
        if (!containsPoint(big as Building, t.x, t.z)) continue;
        const c = Math.cos(b.yaw);
        const s = Math.sin(b.yaw);
        const lx = (t.x - b.x) * c - (t.z - b.z) * s;
        const lz = (t.x - b.x) * s + (t.z - b.z) * c;
        const dx = Math.max(Math.abs(lx) - b.width / 2, 0);
        const dz = Math.max(Math.abs(lz) - b.depth / 2, 0);
        expect(Math.hypot(dx, dz), `tree ${t.id} by house ${b.id}`).toBeGreaterThanOrEqual(grow);
      }
      // Never in a street: streets run along the block edges, 15 m wide.
      const ox = (((t.x + HALF) % CITY.blockX) + CITY.blockX) % CITY.blockX;
      const oz = (((t.z + HALF) % CITY.blockZ) + CITY.blockZ) % CITY.blockZ;
      const half = CITY.street / 2;
      check(Math.min(ox, CITY.blockX - ox) > half && Math.min(oz, CITY.blockZ - oz) > half, () => `tree ${t.id} in a street`);
    }
    // Clear of the level 2 parts (porch, condenser pad, fence): the trunk stays out of their
    // boxes, checked on the houses' real members.
    const partKinds = new Set(["porchPost", "porchBeam", "groundSlab", "condenser", "fencePost", "fencePanel"]);
    for (const b of buildings.slice(0, 100)) {
      const members = buildFraming(b, { level: 2 }).members.filter((m) => partKinds.has(m.kind));
      const mine = lot.filter((t) => Math.hypot(t.x - b.x, t.z - b.z) < 40);
      for (const m of members) {
        for (const sh of m.shapes) {
          const so = solidOf(m, sh);
          const xs = so.pts.map((p) => p.x);
          const zs = so.pts.map((p) => p.z);
          const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
          for (const t of mine) {
            const c = Math.cos(b.yaw);
            const s = Math.sin(b.yaw);
            const lx = (t.x - b.x) * c - (t.z - b.z) * s;
            const lz = (t.x - b.x) * s + (t.z - b.z) * c;
            // Trunk circle (dbh/2) against the part's footprint: min distance to its points'
            // hull, approximated by the box's centre distance less its half-diagonal in plan.
            const d = Math.hypot(Math.max(x0 - lx, 0, lx - x1), Math.max(z0 - lz, 0, lz - z1));
            check(d > t.dbh / 2, () => `tree ${t.id} on ${m.kind} of house ${b.id}`);
          }
        }
      }
    }
    // Lot counts: yard trees per house within 0–2 front + 1–3 back (≤ 5), mean near 2.7.
    const perHouse = new Map<number, number>();
    for (const t of trees.filter((t) => t.setting === "lot")) {
      let best: Building | null = null;
      let bd = Infinity;
      for (const b of nearHouses(t.x, t.z)) {
        const d = Math.hypot(t.x - b.x, t.z - b.z);
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      perHouse.set(best!.id, (perHouse.get(best!.id) ?? 0) + 1);
    }
    let sum = 0;
    for (const b of buildings) {
      const n = perHouse.get(b.id) ?? 0;
      expect(n).toBeLessThanOrEqual(TREES.frontPerLot[1] + TREES.backPerLot[1]);
      sum += n;
    }
    const mean = sum / buildings.length;
    expect(mean).toBeGreaterThan(2.3);
    expect(mean).toBeLessThan(3.2);
    // Canopy cover over the town (crown circles, overlaps counted once): 12–25%.
    const cell = 2;
    const n = Math.ceil(CITY.extent / cell);
    const hit = new Uint8Array(n * n);
    for (const t of lot) {
      const r = t.crownWidth / 2;
      for (let i = Math.floor((t.x - r + HALF) / cell); i <= Math.floor((t.x + r + HALF) / cell); i++)
        for (let j = Math.floor((t.z - r + HALF) / cell); j <= Math.floor((t.z + r + HALF) / cell); j++) {
          if (i < 0 || j < 0 || i >= n || j >= n) continue;
          if (Math.hypot(-HALF + (i + 0.5) * cell - t.x, -HALF + (j + 0.5) * cell - t.z) <= r) hit[i + j * n] = 1;
        }
    }
    const cover = hit.reduce((a, v) => a + v, 0) / hit.length;
    expect(cover).toBeGreaterThanOrEqual(0.12);
    expect(cover).toBeLessThanOrEqual(0.25);
  });
});

describe("Spec 15 v1.5 — lab trees", () => {
  test("TREE-13: the lab has trees on its lots by the lot rule, the same for the same seed and layout, and a setup can turn them off", async () => {
    const { createLab } = await import("../../src/sim/lab");
    const { initRapier } = await import("../../src/sim/structureWorld");
    await initRapier();
    const calm = { kind: "steady" as const, keys: [{ t: 0, mph: 0, dirDeg: 0 }] };
    const setup = { houses: 4, cls: "standard" as const, surroundings: "open" as const, seed: 3, donors: false };
    const a = await createLab(setup, calm);
    const b = await createLab(setup, calm);
    const off = await createLab({ ...setup, trees: false }, calm);
    const ta = a.sim.world.trees!.specs;
    const tb = b.sim.world.trees!.specs;
    expect(ta.length).toBeGreaterThan(0);
    // The lot rule's trees for this layout, as the town's lots would have them.
    const rule = lotTrees(setup.seed, a.sim.world.buildings);
    expect(ta.map((t) => [t.x, t.z, t.dbh, t.height])).toEqual(rule.map((t) => [t.x, t.z, t.dbh, t.height]));
    expect(tb.map((t) => [t.x, t.z, t.dbh, t.height])).toEqual(ta.map((t) => [t.x, t.z, t.dbh, t.height]));
    // Clear of the houses: no trunk inside a footprint.
    for (const t of ta) for (const h of a.sim.world.buildings) expect(containsPoint(h, t.x, t.z)).toBe(false);
    expect(off.sim.world.trees).toBeNull();
    // None on the donors' lots (far out of the scene), and the block's are the same with them.
    const withDonors = await createLab({ ...setup, donors: true }, calm);
    expect(withDonors.sim.world.trees!.specs.map((t) => [t.x, t.z, t.dbh])).toEqual(ta.map((t) => [t.x, t.z, t.dbh]));
    for (const l of [a, b, off, withDonors]) l.dispose();
  }, 60000);
});

describe("Spec 15 — trees: wind load and failure", () => {
  const rng = createRng(5);
  const sample = [...Array(6)].map((_, i) => makeTree(i, 0, 0, i % 2 ? "pine" : "hardwood", "lot", rng));

  test("TREE-02: crown drag ½ρC_D A U² with ForestGALES C_D(U); base moment = crown + stem + P-Δ", () => {
    for (const kind of ["hardwood", "pine"] as const) {
      const d = TREES.drag[kind];
      // Held below 10 m/s and above U_max; C·U^−N between.
      expect(crownCd(kind, 5)).toBeCloseTo(d.c * Math.pow(10, -d.n), 12);
      expect(crownCd(kind, 60)).toBeCloseTo(d.c * Math.pow(d.uMax, -d.n), 12);
      expect(crownCd(kind, 15)).toBeCloseTo(d.c * Math.pow(15, -d.n), 12);
    }
    expect(crownCd("hardwood", 10)).toBeCloseTo(0.375, 2);
    expect(crownCd("hardwood", 20)).toBeCloseTo(0.21, 2);
    expect(crownCd("pine", 10)).toBeCloseTo(0.58, 2);
    expect(crownCd("pine", 25)).toBeCloseTo(0.33, 2);
    for (const t of sample) {
      for (const [u, beta] of [[15, 0.2], [45, 0.25], [70, 0.1]] as const) {
        const L = treeLoad(t, u, beta);
        const F = 0.5 * AIR_DENSITY * crownCd(t.kind, u) * crownArea(t) * u * u;
        expect(L.crownForce).toBeCloseTo(F, 6);
        expect(crownForce(t, u)).toBeCloseTo(F, 6);
        expect(L.crownMoment).toBeCloseTo(F * pressureZ(t), 6);
        // Stem: ∫0^H ½ρ·1.0·D(1 − z/H)·(Uc (z/zc)^β)²·z dz, by fine quadrature.
        const H = t.height;
        const zc = pressureZ(t);
        let stem = 0;
        const N = 20000;
        for (let k = 0; k < N; k++) {
          const z = ((k + 0.5) * H) / N;
          stem += 0.5 * AIR_DENSITY * TREES.stemCd * t.dbh * (1 - z / H) * (u * Math.pow(z / zc, beta)) ** 2 * z * (H / N);
        }
        expect(Math.abs(L.stemMoment - stem) / stem).toBeLessThan(1e-4);
        expect(Math.abs(stemMoment(t, u, beta, 0) - L.stemMoment) / L.stemMoment).toBeLessThan(1e-9);
        // The sum, and the P-Δ part is the tree's weight on its bent shape: positive, small.
        expect(L.baseMoment).toBeCloseTo(L.crownMoment + L.stemMoment + L.pDelta, 6);
        expect(L.pDelta).toBeGreaterThan(0);
        expect(L.pDelta).toBeLessThan(0.3 * (L.crownMoment + L.stemMoment));
      }
    }
    // P-Δ against the ForestGALES 1.136 factor form: within 1–1.3 at failure.
    for (const t of sample) {
      let lo = 5;
      let hi = 200;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        const L = treeLoad(t, m, 0.2);
        if (L.baseMoment > uprootCapacity(t) || L.peakStress > snapCapacity(t)) hi = m;
        else lo = m;
      }
      const L = treeLoad(t, hi, 0.2);
      const f = L.baseMoment / (L.baseMoment - L.pDelta);
      expect(f).toBeGreaterThan(1);
      expect(f).toBeLessThan(1.3);
    }
  });

  test("TREE-03: each mode fails exactly when its load passes its capacity", () => {
    expect(uprootCapacity(sample[0]!)).toBeCloseTo(sample[0]!.creg * stemMass(sample[0]!), 6);
    expect(snapCapacity(sample[1]!)).toBeCloseTo(sample[1]!.mor * TREES.knot.pine, 6);
    for (const base of sample) {
      for (const mode of ["uprooted", "snapped"] as const) {
        // Make this mode the weaker one, find its wind, step just below and just above.
        const t: TreeSpec = mode === "uprooted" ? { ...base, mor: base.mor * 100 } : { ...base, creg: base.creg * 100 };
        const ratio = (u: number) => {
          const L = treeLoad(t, u, 0.2, 1 - TREES.branchLoss);
          return mode === "uprooted" ? L.baseMoment / uprootCapacity(t) : L.peakStress / snapCapacity(t);
        };
        let lo = 5;
        let hi = 400;
        for (let i = 0; i < 60; i++) {
          const m = (lo + hi) / 2;
          if (ratio(m) > 1) hi = m;
          else lo = m;
        }
        const bound = failBound(t);
        expect(bound, "the bound never passes the failure wind").toBeLessThanOrEqual(hi);
        const below = newTreeState();
        const ev: TreeEvent[] = [];
        // A tree that has lost its branches (as it would have at these winds).
        below.dod = 2;
        below.crownLeft = 1 - TREES.branchLoss;
        stepTree(t, below, lo * 0.9999, 0, 0.2, bound, 1, ev);
        expect(below.mode).toBe("standing");
        const above = { ...below };
        stepTree(t, above, hi * 1.0001, 0, 0.2, bound, 1, ev);
        expect(above.mode).toBe(mode);
        expect(above.dod).toBe(mode === "uprooted" ? 3 : 4);
      }
    }
    // DOD 1–2 at the tree's own fragility draws, crown area −15% and −30%.
    const t = sample[0]!;
    const s = newTreeState();
    const ev: TreeEvent[] = [];
    stepTree(t, s, t.uLimbs * 0.999, 0, 0.2, failBound(t), 0, ev);
    expect(s.dod).toBe(0);
    stepTree(t, s, t.uLimbs, 0, 0.2, failBound(t), 0, ev);
    expect(s.dod).toBe(1);
    expect(s.crownLeft).toBeCloseTo(0.85, 12);
    stepTree(t, s, t.uBranches, 0, 0.2, failBound(t), 0, ev);
    expect(s.dod).toBeGreaterThanOrEqual(2);
    expect(s.crownLeft).toBeCloseTo(0.7, 12);
    // The fragility draws follow the EF values: medians near 26.8 and 33.1 m/s.
    const r = createRng(9);
    const trees = [...Array(4000)].map((_, i) => makeTree(i, 0, 0, "hardwood", "lot", r));
    const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]!;
    expect(Math.abs(med(trees.map((x) => x.uLimbs)) - 26.8)).toBeLessThan(0.5);
    expect(Math.abs(med(trees.map((x) => x.uBranches)) - 33.1)).toBeLessThan(0.6);
  });
});

describe("Spec 15 — trees: roughness and determinism", () => {
  test("TREE-11: with trees the town's z₀ is 0.3–1.0 m, and it falls as trees go down", () => {
    const { buildings, trees } = town();
    const gm = (f: TownRoughness) => {
      let s = 0;
      let n = 0;
      for (let x = -1000; x <= 1000; x += 50)
        for (let z = -1000; z <= 1000; z += 50) {
          s += Math.log(z0At(f.field, x, z));
          n++;
        }
      return Math.exp(s / n);
    };
    const bare = gm(new TownRoughness(townCover(CITY.extent), buildings));
    const tr = new TownRoughness(townCover(CITY.extent), buildings, trees);
    const treed = gm(tr);
    expect(bare).toBeLessThan(0.25);
    expect(treed).toBeGreaterThanOrEqual(0.3);
    expect(treed).toBeLessThanOrEqual(1.0);
    // Fell every tree within 500 m of the centre: z₀ there falls.
    const states = trees.map(() => newTreeState());
    trees.forEach((t, i) => {
      if (Math.hypot(t.x, t.z) < 500) {
        states[i]!.mode = "uprooted";
        states[i]!.dod = 3;
      }
    });
    const before = z0At(tr.field, 0, 0);
    expect(tr.update(buildings, undefined, trees, states)).toBe(true);
    expect(z0At(tr.field, 0, 0)).toBeLessThan(before * 0.8);
  });

  test("TREE-09: same seed and inputs → same trees, failures and falls", () => {
    const run = () => {
      const r = createRng(77);
      const ts = [...Array(200)].map((_, i) => makeTree(i, i, 0, i % 7 ? "hardwood" : "pine", "lot", r));
      const out: string[] = [];
      for (const t of ts) {
        const s = newTreeState();
        const ev: TreeEvent[] = [];
        const b = failBound(t);
        for (let u = 10; u < 90 && s.mode === "standing"; u += 0.5) stepTree(t, s, u * Math.cos(u), u * Math.sin(u), 0.22, b, u, ev);
        out.push(`${s.mode}:${s.dod}:${s.failWind}:${s.fallDir}:${s.snapZ}`);
      }
      return out.join("|");
    };
    expect(run()).toBe(run());
  });
});

describe("Spec 15 — treefall", () => {
  test("TREE-06: falls follow the wind at failure; the pass's pattern converges on the track and matches the analytic forward model", async () => {
    const { TreeStand } = await import("../../src/sim/trees");
    const { windAt, windBeta } = await import("../../src/core/wind/windField");
    const { baseState } = await import("../helpers");
    // A row of trees across a west-to-east track (z from −300 to 300 m), seeded sizes.
    const rng = createRng(31);
    const specs: TreeSpec[] = [];
    for (let z = -300; z <= 300; z += 6) specs.push(makeTree(specs.length, 0, z, z % 4 === 0 ? "pine" : "hardwood", "lot", rng));
    const stand = new TreeStand(specs);
    const V = 15;
    const at = (t: number) => baseState({ center: { x: -600 + V * t, z: 0 }, velocity: { x: V, z: 0 }, vMax: 75, rMax: 120 });
    const dt = 0.16;
    const hits: { i: number; wx: number; wz: number }[] = [];
    for (let t = 0; t <= 1200 / V; t += dt) stand.update(at(t), "suburban", t, (h) => (h.event === "uprooted" || h.event === "snapped") && hits.push({ i: h.index, wx: h.wx, wz: h.wz }));
    const fallen = specs.map((_, i) => i).filter((i) => stand.states[i]!.mode !== "standing");
    expect(fallen.length).toBeGreaterThan(specs.length * 0.3);
    // Direction equals the wind's at failure.
    for (const h of hits) expect(Math.abs(Math.sin(stand.states[h.i]!.fallDir - Math.atan2(h.wz, h.wx)))).toBeLessThan(1e-9);
    // Convergent: on each side of the track most trees fall with a component toward it.
    const toward = fallen.filter((i) => specs[i]!.z * Math.sin(stand.states[i]!.fallDir) < 0).length;
    expect(toward / fallen.length).toBeGreaterThan(0.6);
    // The analytic forward model on the same field: the first time the crown wind passes the
    // tree's failure wind (full crown loss of DOD 2 applies past its own fragility draw), found
    // by bisection on time; its direction then. Agreement within the step's motion.
    const p = { x: 0, y: 0, z: 0 };
    let agree = 0;
    for (const i of fallen) {
      const t = specs[i]!;
      p.x = t.x;
      p.y = pressureZ(t);
      p.z = t.z;
      const fails = (time: number) => {
        const s = at(time);
        const w = windAt(p, s, "suburban");
        const u = Math.hypot(w.x, w.z);
        const left = u >= t.uBranches ? 1 - TREES.branchLoss : u >= t.uLimbs ? 1 - TREES.limbLoss : 1;
        const L = treeLoad(t, u, windBeta(p, s, "suburban"), left);
        return L.baseMoment > uprootCapacity(t) || L.peakStress > snapCapacity(t);
      };
      // The sim's failure step bounds the search.
      const tf = stand.states[i]!.failTime;
      let lo = tf - 2 * dt;
      let hi = tf;
      if (fails(lo)) continue;
      for (let k = 0; k < 40; k++) {
        const m = (lo + hi) / 2;
        if (fails(m)) hi = m;
        else lo = m;
      }
      const w = windAt(p, at(hi), "suburban");
      if (Math.abs(Math.sin(stand.states[i]!.fallDir - Math.atan2(w.z, w.x))) < Math.sin((10 * Math.PI) / 180)) agree++;
    }
    expect(agree / fallen.length).toBeGreaterThan(0.9);
  });
});

describe("Spec 15 — cost", () => {
  test("TREE-10: the town's tree checks skip trees that can't reach a threshold, with the same result as checking every tree every step", () => {
    const [full, fast] = [crossing(true), crossing(false)];
    expect(fast.states.map((s) => `${s.dod}:${s.mode}:${s.failTime}:${s.fallDir}`)).toEqual(full.states.map((s) => `${s.dod}:${s.mode}:${s.failTime}:${s.fallDir}`));
    expect(full.histogram[3]! + full.histogram[4]!).toBeGreaterThan(50);
    // Under two thirds of the trees in range are checked per step (v1.8: the leaves' eighths are
    // thresholds too, 0.61 here; under half before).
    expect(fast.checks / fast.inRange).toBeLessThan(0.65);
  }, 120_000);
});

describe("Spec 15 — cost, with suction vortices (Spec 01 v3.1)", () => {
  test("TREE-10: with suction vortices orbiting, the skipped checks give the same result as checking every tree every step", async () => {
    const { TreeStand } = await import("../../src/sim/trees");
    const { baseState } = await import("../helpers");
    const { subvortexState, orbitRate } = await import("../../src/core/wind/subvortex");
    const { buildings, trees } = town();
    const field = new TownRoughness(townCover(CITY.extent), buildings, trees).field;
    const seed = { phase: 0.4, period: new Float64Array([0.8, 1.2, 0.95, 1.1, 0.7, 1.3]), strengthPhase: new Float64Array([0, 1, 2, 3, 4, 5]) };
    const run = (every: boolean, vMax: number, speed: number) => {
      const stand = new TreeStand(trees);
      const hits: string[] = [];
      stand.everyStep = every;
      // A core with 4 vortices crossing the town's middle, the weight growing in over 10 s (or
      // standing in it at full weight: after the first step only the orbit moves the wind)
      for (let t = 0; t <= 26; t += 0.16) {
        const s0 = baseState({ center: { x: (speed > 0 ? -300 : 0) + speed * t, z: 40 }, velocity: { x: speed, z: 0 }, vMax, rMax: 200 });
        const sv = subvortexState(s0, 4, orbitRate(s0) * t, seed)!;
        const s = { ...s0, subvortices: { ...sv, weight: speed > 0 ? Math.min(1, t / 10) : 1 } };
        stand.update(s, field, t, (h) => hits.push(`${h.index}:${JSON.stringify(h.event)}:${h.time}`));
      }
      return { stand, hits };
    };
    // a strong core, one whose trees break mostly at the vortices, and one standing still
    for (const [vMax, speed] of [[60, 15], [30, 15], [40, 0]] as const) {
      const { stand: full, hits: fullHits } = run(true, vMax, speed);
      const { stand: fast, hits: fastHits } = run(false, vMax, speed);
      expect(fast.states.map((s) => `${s.dod}:${s.mode}:${s.failTime}:${s.fallDir}`)).toEqual(full.states.map((s) => `${s.dod}:${s.mode}:${s.failTime}:${s.fallDir}`));
      // every event at the same step
      expect(fastHits).toEqual(fullHits);
      expect(full.histogram[1]! + full.histogram[2]! + full.histogram[3]! + full.histogram[4]!).toBeGreaterThan(50);
      expect(fast.checks / fast.inRange).toBeLessThan(0.9);
    }
  }, 120_000);
});

describe("Spec 15 v1.2 — tree debris", () => {
  /** A uniform wind (the tunnel's flow) toward +X, the "tornado" a huge radius here. */
  const air = (mph: number, dirDeg = 0): TornadoState => ({
    center: { x: 0, z: 0 },
    velocity: { x: 0, z: 0 },
    vMax: 1,
    rMax: 1e6,
    alpha: 0.6,
    inflowRatio: 0,
    inflowDepth: 50,
    updraftMax: 0,
    overshoot: 1,
    zPeak: 20,
    rotation: 1,
    tunnel: { u10: mph * MS_PER_MPH, dirDeg, w: 0, deficit: 0 },
  });
  const oak = (x: number, z: number, dbh = 0.45): TreeSpec => {
    const t = makeTree(0, x, z, "hardwood", "lot", createRng(7));
    const al = { height: 15, crownWidth: 10 };
    return { ...t, x, z, dbh, ...al };
  };
  /** World points along a body's stem and crown axis (pass-through probes). */
  const probes = (p: Piece): Vec3[] => {
    const b = p.tree!;
    const out: Vec3[] = [];
    const [x, y, z, w] = p.q;
    for (let k = 0; k <= 8; k++) {
      const s = (b.stemLen * k) / 8;
      // Body x axis in world: rotate (s, 0, 0).
      out.push({ x: p.pos.x + s * (1 - 2 * (y * y + z * z)), y: p.pos.y + s * 2 * (x * y + w * z), z: p.pos.z + s * 2 * (x * z - w * y) });
    }
    return out;
  };

  test("TREE-07: twigs, branches and the fallen tree or top carry the tree's wood (less a snapped stub's)", () => {
    const t = oak(0, 0);
    const lost = shedWood(t, "limbs") + shedWood(t, "branches");
    // Uprooted after losing its branches: everything is debris.
    const fallen = fallenBody(0, t, { crownLeft: 1 - TREES.branchLoss });
    expect(lost + bodyMass(fallen)).toBeCloseTo(treeMass(t), 6);
    // Snapped at 5 m with only its limbs gone: the top and the stub make up the rest.
    const s = { crownLeft: 1 - TREES.limbLoss, snapZ: 5 };
    const top = topBody(0, t, s);
    expect(shedWood(t, "limbs") + bodyMass(top) + stubMass(t, s)).toBeCloseTo(treeMass(t), 6);
    // The stem above the break is the cone's (1 − z/H)³; the top is lighter than the tree.
    expect(top.stemMass).toBeCloseTo(stemMass(t) * Math.pow(1 - 5 / t.height, 3), 6);
    expect(bodyMass(top)).toBeLessThan(bodyMass(fallen));

    // Into a debris field (no heavy world): each event's pieces count under the tree's source,
    // and a tree whose fall reaches nothing is laid in the permanent field.
    const stand = new TreeStand([t]);
    const field = new DebrisField(1);
    const st = stand.states[0]!;
    const hit = (event: TreeEvent): TreeHit => ({ index: 0, event, time: 1, wx: 40, wz: 0 });
    st.dod = 2;
    st.crownLeft = 1 - TREES.branchLoss;
    shedTreeDebris(field, stand, hit("limbs"), () => []);
    shedTreeDebris(field, stand, hit("branches"), () => []);
    st.mode = "uprooted";
    st.dod = 3;
    st.fallDir = 0;
    shedTreeDebris(field, stand, hit("uprooted"), () => []);
    expect(field.massBySource.get(treeSource(0))).toBeCloseTo(treeMass(t), 6);
    expect(field.pieces.map((p) => p.kind).sort()).toEqual(["branch", "twig"]);
    expect(field.settled.map((p) => p.kind)).toEqual(["fallenTree"]);
    expect(field.pieces.every((p) => p.sourceId === treeSource(0) && p.represents > 1)).toBe(true);
    // Laid along its fall (+X): its foot lifted on the root plate, which has turned up about its
    // lee edge.
    const laid = field.settled[0]!;
    expect(laid.pos.x).toBeGreaterThan(0);
    expect(laid.pos.y).toBeCloseTo(rootPlate(t) * Math.sin((82 * Math.PI) / 180), 6);
  });

  test("TREE-07 / TREE-08: an uprooted tree whose fall reaches a house falls onto it as a hinged body, hits its roof, and nothing passes through", () => {
    const house = exactHouse();
    const hx = house.width / 2;
    // 6 m from the end wall: its crown clears the roof until it falls.
    const t = oak(hx + 6, 0);
    const stand = new TreeStand([t]);
    const st = stand.states[0]!;
    Object.assign(st, { mode: "uprooted", dod: 3, fallDir: Math.PI, failTime: 0 });
    const heavy = new HeavyDebris([house], () => [house], DT);
    const field = new DebrisField(1);
    field.heavy = heavy;
    // Its fall reaches the house; one falling the other way doesn't.
    expect(fallReaches(t, st, { x: t.x - rootPlate(t), y: 0, z: 0 }, () => [house])).toBe(true);
    expect(fallReaches(t, { fallDir: 0 }, { x: t.x + rootPlate(t), y: 0, z: 0 }, () => [house])).toBe(false);
    shedTreeDebris(field, stand, { index: 0, event: "uprooted", time: 0, wx: -40, wz: 0 }, () => [house]);
    const p = field.pieces.find((q) => q.kind === "fallenTree")!;
    expect(p?.rigid).toBe(true);
    const mon = new PassThroughMonitor([house]);
    let time = 0;
    // The wind that failed it (toward the house, −X) pushes its weight past the hinge.
    for (let k = 0; k < Math.round(8 / DT); k++) {
      heavy.step(air(110, 180), "open", (time += DT));
      mon.observe(time, probes(p).map((pos, j) => ({ key: `t${j}`, source: "debris", label: "Fallen tree", pos })));
    }
    expect(mon.violations).toEqual([]);
    // It arrives hard (an impact on the roof), then lies there: its contact goes on as a press,
    // not as new impacts (episodes per surface; it lies across the ridge).
    const hits = heavy.hits.filter((x) => x.house === 0);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThan(8);
    expect(Math.max(...hits.map((x) => x.vn))).toBeGreaterThan(3);
    expect(hits.every((x) => x.plane === 5 || x.plane === 6)).toBe(true);
    // The house holds it up (it lies against the roof, well short of where it lies on open
    // ground, about 74° over on its crown), its stem's far end over the house's side of the hinge.
    const end = probes(p)[8]!;
    expect(end.x).toBeLessThan(t.x - rootPlate(t));
    expect(end.y).toBeGreaterThan(IMPACT.slabTop + house.wallHeight + house.roofRise);
    // Still on its hinge: its foot hasn't left the root plate.
    expect(Math.hypot(p.pos.x - t.x, p.pos.z - t.z)).toBeLessThan(2 * rootPlate(t) + 0.5);
    heavy.dispose();
  });

  /** Run `f` in heavy worlds with room for `most` bodies: with none, whatever may be laid to rest is, at once. */
  const withRoom = (most: number, f: () => void): void => {
    const was = HEAVY.maxBodies;
    (HEAVY as { maxBodies: number }).maxBodies = most;
    try {
      f();
    } finally {
      (HEAVY as { maxBodies: number }).maxBodies = was;
    }
  };
  /** Degrees its stem points up. */
  const stemUp = ({ q: [x, y, z, w] }: Piece): number => (Math.asin(Math.max(-1, Math.min(1, 2 * (x * y + w * z)))) * 180) / Math.PI;
  /** Uproot `t` toward −X as the sim does, `at` being what its fall reaches. */
  const uproot = (heavy: HeavyDebris, t: TreeSpec, at: Building): Piece => {
    const stand = new TreeStand([t]);
    Object.assign(stand.states[0]!, { mode: "uprooted", dod: 3, fallDir: Math.PI, failTime: 0 });
    const field = new DebrisField(1);
    field.heavy = heavy;
    shedTreeDebris(field, stand, { index: 0, event: "uprooted", time: 0, wx: -40, wz: 0 }, () => [at]);
    const p = field.pieces.find((q) => q.kind === "fallenTree")!;
    expect(p.rigid).toBe(true);
    return p;
  };
  let bodies = 1000;
  const loose = (o: Partial<Piece> & { dims: [number, number, number]; mass: number }): Piece => ({
    id: ++bodies, kind: "wallPanel", def: { label: "Wall panel", dims: o.dims, mass: o.mass }, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1], restedAt: Infinity, resting: false, grounded: false, rigid: true, ...o,
  }) as unknown as Piece;
  /** A 21 m pine with branches from 2.5 m up and 4 m out, uprooted toward −X. */
  const PINE: TreeBody = { tree: 0, stemLen: 21, stemDia: 0.5, stemMass: 1900, crownFrom: 2.5, crownLen: 18.5, crownWidth: 8, crownMass: 1800, crownCda: 12, pine: true };
  const pine = (x: number, z = 0): Piece => {
    const w = HEAVY.toppleSpeed / PINE.stemLen;
    return loose({ kind: "fallenTree", dims: [21, 8, 0.5], mass: 3700, pos: { x, y: 0, z }, q: upright(Math.PI), angVel: { x: 0, y: 0, z: w }, tree: { ...PINE, hinge: { at: { x: x - 2, y: 0, z }, axis: { x: 0, y: 0, z: 1 } } } });
  };

  test("TREE-19, DEB-51: in a full heavy world uprooted trees come down before they are laid to rest: one on a house, one in the open", () => {
    withRoom(0, () => {
      const house = exactHouse();
      const heavy = new HeavyDebris([house], () => [house], DT);
      const wall = house.width / 2;
      const onHouse = uproot(heavy, oak(wall + 6, 0), house);
      const open = uproot(heavy, oak(60, 0), { ...house, x: 50 });
      let time = 0;
      for (let k = 0; k < 6 / DT; k++) {
        heavy.step(air(110, 180), "open", (time += DT));
        if (k === 2) expect([onHouse.rigid, open.rigid]).toEqual([true, true]);
      }
      expect(heavy.count).toBe(0);
      expect([onHouse.resting, open.resting]).toEqual([true, true]);
      // On its crown on the ground; against the roof, its far end over the house.
      expect(stemUp(open)).toBeLessThan(30);
      expect(stemUp(onHouse)).toBeLessThan(70);
      expect(probes(onHouse)[8]!.x).toBeLessThan(wall);
      heavy.dispose();
    });
  });

  test("TREE-19, DEB-51: nor in the moment its crown strikes a wall: it is down once it has lain still for as long as anything does before it sleeps", () => {
    withRoom(0, () => {
      const house = exactHouse();
      const heavy = new HeavyDebris([house], () => [house], DT);
      // Its lowest branches 0.6 m from the end wall.
      const p = pine(house.width / 2 + 4.6);
      heavy.take(p, { id: -1 }, 0);
      let [time, still, moved] = [0, 0, probes(p)[8]!];
      for (let k = 0; k < 10 / DT && !p.resting; k++) {
        heavy.step(air(60, 180), "open", (time += DT));
        const now = probes(p)[8]!;
        still = Math.hypot(now.x - moved.x, now.y - moved.y, now.z - moved.z) < 0.25 * DT ? still + DT : 0;
        moved = now;
      }
      expect(p.resting).toBe(true);
      // (Leaning there on its widest branches, which reach the wall 9° over.)
      expect(stemUp(p)).toBeLessThan(83);
      expect(still).toBeGreaterThan(DETAIL.rubbleAfterS - 3 * DT);
      heavy.dispose();
    });
  });

  test("TREE-19: a hinged tree starts to tip with its top at the speed given to it", () => {
    const heavy = new HeavyDebris([], () => [], DT);
    const p = pine(0);
    heavy.take(p, { id: -1 }, 0);
    // (Over the first step it gathers it.)
    heavy.step(air(0), "open", DT);
    const from = probes(p)[8]!;
    heavy.step(air(0), "open", 2 * DT);
    const to = probes(p)[8]!;
    expect(Math.hypot(to.x - from.x, to.y - from.y) / DT / HEAVY.toppleSpeed).toBeGreaterThan(0.9);
    expect(Math.hypot(to.x - from.x, to.y - from.y) / DT / HEAVY.toppleSpeed).toBeLessThan(1.02);
    expect(to.x).toBeLessThan(from.x);
    heavy.dispose();
  });

  test.each([["with room", 400], ["full", 0]] as const)("TREE-19 / TREE-08: a tree whose crown starts inside a standing house falls onto it like any other, its stem stopping on the house (heavy world %s)", (_, room) => {
    withRoom(room, () => {
      const house = exactHouse();
      const wall = house.width / 2;
      const heavy = new HeavyDebris([house], () => [house], DT);
      // Its lowest branches reach 1 m in through the end wall.
      const p = pine(wall + 3);
      heavy.take(p, { id: -1 }, 0);
      const mon = new PassThroughMonitor([house]);
      const crossed: string[] = [];
      let was = probes(p);
      let [time, fastest] = [0, 0];
      for (let k = 0; k < 8 / DT; k++) {
        heavy.step(air(134, 180), "open", (time += DT));
        const now = probes(p);
        now.forEach((x, i) => {
          const c = clipEnvelope(house, was[i]!, x);
          if (c && c.surface.kind !== "opening") crossed.push(`${c.surface.kind} point ${i} step ${k}`);
        });
        mon.observe(time, now.map((pos, j) => ({ key: `t${j}`, source: "debris", label: "Fallen tree", pos })));
        fastest = Math.max(fastest, Math.hypot(p.vel.x, p.vel.y, p.vel.z));
        was = now;
      }
      expect(fastest).toBeGreaterThan(3);
      expect(fastest).toBeLessThan(40);
      expect(crossed).toEqual([]);
      expect(mon.violations).toEqual([]);
      expect(p.resting).toBe(true);
      expect(heavy.count).toBe(room ? 1 : 0);
      // Down on the house: its middle no longer over the lawn, and still on its hinge.
      expect(stemUp(p)).toBeLessThan(75);
      expect(probes(p)[4]!.x).toBeLessThan(wall);
      expect(Math.hypot(p.pos.x - (wall + 3), p.pos.z)).toBeLessThan(4);
      expect(Math.max(...heavy.hits.map((x) => x.vn))).toBeLessThan(40);
      heavy.dispose();
    });
  });

  test("TREE-22: the stop that keeps the ground from throwing a hinged tree back up doesn't hold it against the wind, or against a loose piece that hits it from below", () => {
    const set = HEAVY as { backUp: number };
    const kept = set.backUp;
    const trace = (what: "wind" | "piece", stop: boolean): number[] => {
      set.backUp = stop ? kept : 1e9;
      const heavy = new HeavyDebris([], () => [], DT);
      try {
        const p = pine(0);
        const { at, axis } = p.tree!.hinge!;
        const a = (50 * Math.PI) / 360;
        // Lying toward −X, 40° up.
        p.q = qmul([0, 0, axis.z * Math.sin(a), Math.cos(a)], p.q);
        p.pos = { x: at.x + 2 * Math.cos(2 * a), y: 2 * Math.sin(2 * a), z: 0 };
        delete p.angVel;
        heavy.take(p, { id: -1 }, 0);
        if (what === "piece") heavy.take(loose({ dims: [3, 3, 0.4], mass: 3000, pos: { x: -14, y: 1.5, z: 0 }, vel: { x: 0, y: 25, z: 0 } }), { id: -1 }, 0);
        const out: number[] = [];
        for (let k = 1; k <= 2.5 / DT; k++) {
          heavy.step(air(what === "wind" ? 190 : 0, 0), "open", k * DT);
          out.push(stemUp(p));
        }
        return out;
      } finally {
        set.backUp = kept;
        heavy.dispose();
      }
    };
    for (const what of ["wind", "piece"] as const) {
      const [free, held] = [trace(what, false), trace(what, true)];
      const top = Math.max(...free);
      expect(top, what).toBeGreaterThan(44);
      // As high, and there within 0.1 s of when it would be.
      expect(Math.abs(Math.max(...held) - top), what).toBeLessThan(1);
      const half = (u: number[]) => u.findIndex((x) => x > (40 + top) / 2) * DT;
      expect(Math.abs(half(held) - half(free)), what).toBeLessThan(0.1);
    }
  });

  test("TREE-19: nor does a heavy piece in its crown throw it, or fly off, whichever of them is there first", () => {
    for (const first of ["the piece", "the tree"]) {
      const heavy = new HeavyDebris([], () => [], DT);
      const p = pine(0);
      const flying = loose({ dims: [4, 2.4, 0.15], mass: 290, pos: { x: 0.8, y: 6, z: 0.5 }, vel: first === "the piece" ? { x: -25, y: 0, z: 0 } : { x: 0, y: 0, z: 0 }, q: [Math.SQRT1_2, 0, 0, Math.SQRT1_2] });
      let time = 0;
      const step = (seconds: number) => {
        let fastest = 0;
        for (let k = 0; k < seconds / DT; k++) {
          heavy.step(air(first === "the piece" ? 134 : 0, 180), "open", (time += DT));
          for (const o of [p, flying]) fastest = Math.max(fastest, Math.hypot(o.vel.x, o.vel.y, o.vel.z));
        }
        return fastest;
      };
      if (first === "the piece") for (const o of [flying, p]) heavy.take(o, { id: -1 }, 0);
      else {
        // Breaking loose inside the crown of one that has stood there for a while.
        heavy.take(p, { id: -1 }, 0);
        step(0.2);
        heavy.take(flying, { id: -1 }, time);
      }
      const fastest = step(6);
      expect(fastest, first).toBeLessThan(60);
      if (first === "the piece") expect(stemUp(p)).toBeLessThan(45); // (it lies on its lowest branches at 39°)
      else expect(fastest).toBeLessThan(12);
      heavy.dispose();
    }
  });

  test.each([["with room", 400], ["full", 0]] as const)("TREE-19: a fallen tree the wind swings back up goes over the other way, about its root plate's far edge (heavy world %s)", (_, room) => {
    withRoom(room, () => {
      // Lying toward −X, 40° up, its hinge 2 m from its foot, in a wind toward +X.
      const lying = (): Piece => {
        const p = pine(0);
        const { at, axis } = p.tree!.hinge!;
        const a = (50 * Math.PI) / 360;
        p.q = qmul([0, 0, axis.z * Math.sin(a), Math.cos(a)], p.q);
        p.pos = { x: at.x + 2 * Math.cos(2 * a), y: 2 * Math.sin(2 * a), z: 0 };
        delete p.angVel;
        return p;
      };
      // (180 mph brings it up; 70 mph doesn't.)
      for (const mph of [70, 190]) {
        const heavy = new HeavyDebris([], () => [], DT);
        const p = lying();
        heavy.take(p, { id: -1 }, 0);
        const from = stemUp(p);
        expect(from).toBeCloseTo(40, 0);
        let [time, most, fastest] = [0, 0, 0];
        for (let k = 0; k < 14 / DT; k++) {
          // (The core has passed after 6 s.)
          heavy.step(air(k < 6 / DT ? mph : 60, 0), "open", (time += DT));
          most = Math.max(most, stemUp(p));
          fastest = Math.max(fastest, Math.hypot(p.vel.x, p.vel.y, p.vel.z));
        }
        expect(p.resting, `${mph}`).toBe(true);
        expect(stemUp(p), `${mph}`).toBeLessThan(45);
        expect(fastest, `${mph}`).toBeLessThan(40);
        const tip = probes(p)[8]!;
        if (mph === 70) expect([most < 45, tip.x < -10]).toEqual([true, true]);
        else {
          // Over its other edge, 2 m the other side of its foot, which it stood on again on the way.
          expect(most).toBeGreaterThan(88);
          expect(tip.x).toBeGreaterThan(10);
          expect(p.tree!.hinge!.at.x).toBeCloseTo(2, 1);
          expect(p.tree!.hinge!.axis.z).toBeCloseTo(-1, 5);
          expect(Math.hypot(p.pos.x - 2, p.pos.y)).toBeCloseTo(2, 1);
          expect(heavy.turned).toEqual([p]);
        }
        heavy.dispose();
      }
    });
  });

  test("TREE-19: a hinged tree lands and lies still: the ground doesn't throw it back up", () => {
    for (const mph of [60, 100, 130]) {
      const heavy = new HeavyDebris([], () => [], DT);
      const p = pine(0);
      heavy.take(p, { id: -1 }, 0);
      let [low, back, off, rest] = [90, 0, 0, Infinity];
      for (let k = 1; k <= 6 / DT; k++) {
        heavy.step(air(mph, 180), "open", k * DT);
        low = Math.min(low, stemUp(p));
        back = Math.max(back, stemUp(p) - low);
        off = Math.max(off, Math.abs(Math.hypot(p.pos.x + 2, p.pos.y, p.pos.z) - 2));
        if (p.resting) rest = Math.min(rest, k * DT);
      }
      expect(low, `${mph} mph`).toBeLessThan(42);
      expect(back, `${mph} mph`).toBeLessThan(2.5);
      expect(off, `${mph} mph`).toBeLessThan(0.02);
      expect(rest, `${mph} mph`).toBeLessThan(5);
      heavy.dispose();
    }
  });

  test.each(["a house", "a car"])("TREE-19, DEB-49: a tree that rests on its crown falls on when what the crown lies on goes: %s", (on) => {
    // It falls toward −x: along the house's side, its crown on the eave and its stem clear; or over a car, with only its crown down on it.
    const house = exactHouse();
    const home = on === "a house";
    const near = () => (home ? [house] : []);
    const p = home ? pine(house.width / 2 + 4, house.depth / 2 + 2.4) : pine(9);
    const car = { id: 7, pos: { x: 0, y: 0.75, z: 0 }, q: [0, 0, 0, 1] as [number, number, number, number], half: { x: 0.9, y: 0.75, z: 2.3 } };
    if (home) {
      const heavy = new HeavyDebris([house], near, DT);
      heavy.take(p, { id: -1 }, 0);
      for (let k = 1; k <= 8 / DT; k++) heavy.step(air(40, 180), "open", k * DT);
      heavy.dispose();
      expect(stemUp(p)).toBeLessThan(75);
      expect(stemProbes(p.pos, p.q, PINE.stemLen).flatMap((c) => housePartsTouched(house, c, { x: 0.3, y: 0.3, z: 0.3 }))).toEqual([]);
    } else p.q = qmul([0, 0, Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)], upright(Math.PI)) as Piece["q"];
    const field = new DebrisField(1);
    const taken: Piece[] = [];
    field.heavy = { take: (q) => void taken.push(q) };
    field.pieces.push(Object.assign(p, { represents: 1, rigid: false, resting: true, settleNow: true }));
    field.step(DT, air(0, 180), "open", false, 9, Infinity, { near, vehiclesNear: () => (home ? [] : [car]) });
    expect(taken).toEqual([]);
    if (home) {
      const rec = { index: 0, time: 10, load: 0, wind: { x: 0, y: 0, z: 0 } };
      house.bays.forEach((b, index) => {
        b.failed = { part: "roofBay", ...rec, index } as never;
        field.spawnFrom(house, b.failed!);
      });
      house.panels.forEach((b, index) => {
        b.failed = { part: "wallPanel", ...rec, index } as never;
        field.spawnFrom(house, b.failed!);
      });
    } else field.vehicleMoved(7, { x: 0, y: 0.75, z: 6 }, 10);
    expect(taken.filter((q) => q.kind === "fallenTree").map((q) => q.pos)).toEqual([p.pos]);
  });

  test("TREE-19: a hinged tree that fell asleep in the wind that held it up comes down once nothing does", () => {
    const heavy = new HeavyDebris([], () => [], DT);
    const p = pine(0);
    const { at, axis } = p.tree!.hinge!;
    const a = Math.PI / 6;
    p.q = qmul([0, 0, axis.z * Math.sin(a / 2), Math.cos(a / 2)], p.q);
    p.pos = { x: at.x + 2 * Math.cos(a), y: 2 * Math.sin(a), z: 0 };
    delete p.angVel;
    heavy.take(p, { id: -1 }, 0);
    expect(stemUp(p)).toBeCloseTo(60, 0);
    (heavy as unknown as { bodies: { body: { sleep(): void } }[] }).bodies[0]!.body.sleep();
    for (let k = 1; k <= 6 / DT; k++) heavy.step(air(0), "open", k * DT);
    expect(stemUp(p)).toBeLessThan(45);
    expect(p.resting).toBe(true);
    heavy.dispose();
  });

  test("TREE-19: a leaning pole whose tip a wall's end pushes along its hinge's axis isn't thrown", () => {
    // (On a joint that could only turn, half of these left at up to 777 million m/s, and the search for cars in the way of one never ended.)
    const house = exactHouse();
    const [L, r, up] = [10.4, 0.15, (10 * Math.PI) / 180];
    const R = r + 0.05;
    for (const deg of [-3, -1, 0.3, 1, 3])
      for (const into of [0.03, 0.08, 0.15]) {
        // Leaning 80° over toward −X, turned by `deg`, its tip in the front end corner: 5 cm along the wall, `into` m from its face.
        const dir = Math.PI + (deg * Math.PI) / 180;
        const d = { x: Math.cos(dir), z: Math.sin(dir) };
        const axis = { x: d.z, y: 0, z: -d.x };
        const from = L * Math.cos(up) - 0.05;
        const at = { x: house.width / 2 + from + R * d.x, y: 0, z: house.depth / 2 + r - into - d.z * from + R * d.z };
        const a = Math.PI / 2 - up;
        const p = loose({
          kind: "fallenTree", dims: [L, 2 * r, 2 * r], mass: 313,
          pos: { x: at.x - d.x * R * Math.cos(a), y: R * Math.sin(a), z: at.z - d.z * R * Math.cos(a) },
          q: qmul([axis.x * Math.sin(a / 2), 0, axis.z * Math.sin(a / 2), Math.cos(a / 2)], upright(dir)),
          tree: { tree: -1, pole: 0, stemLen: L, stemDia: 2 * r, stemMass: 313, crownFrom: 0, crownLen: 0, crownWidth: 2 * r, crownMass: 0, crownCda: 0, pine: false, hinge: { at, axis } },
        });
        const heavy = new HeavyDebris([house], () => [house], DT);
        heavy.take(p, { id: -1 }, 0);
        let [time, fastest] = [0, 0];
        for (let k = 0; k < 2 / DT; k++) {
          heavy.step(air(60, 180), "open", (time += DT));
          fastest = Math.max(fastest, Math.hypot(p.vel.x, p.vel.y, p.vel.z));
        }
        expect(fastest, `${deg}°, ${into} m in`).toBeLessThan(25);
        expect(Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z)).toBeCloseTo(R, 1);
        heavy.dispose();
      }
  });

  test("DEB-51: in a full heavy world a tree torn off its hinge, standing on its foot, falls before it is laid to rest", () => {
    withRoom(0, () => {
      const heavy = new HeavyDebris([], () => [], DT);
      const p = pine(0);
      delete p.tree!.hinge;
      heavy.take(p, { id: -1 }, 0);
      let time = 0;
      for (let k = 0; k < 15 / DT; k++) heavy.step(air(60, 180), "open", (time += DT));
      expect(heavy.count).toBe(0);
      expect(Math.abs(stemUp(p))).toBeLessThan(30);
      heavy.dispose();
    });
  });

  // Throws that got through before v1.15 (found by throwing 70,000 tops at a house): a stem end
  // through the roof beside an open end wall, and one through a wall of an undamaged house.
  const THROWS = [
    { openEnd: true, pos: {x: 1.1008147964424624, y: 6.811059021525488, z: 21.894425000031532}, q: [0, -0.3682859283532841, -0.2927256089506476, 0.8824268767673795], vel: {x: -6.10825078281814, y: 5.471757260694929, z: -30.144636661364544}, angVel: {x: 1.5946861431002617, y: 2.710504913702607, z: -0.297604076564312}, wind: {u10: 59.93974056094885, dirDeg: 77.30399011867125, w: 10.270188715076074, deficit: 0}, tree: {tree: 0, stemLen: 7.011212958707475, stemDia: 0.16916283580423044, stemMass: 74.84909668844874, crownFrom: 0, crownLen: 7.011212958707475, crownWidth: 7.991505685495213, crownMass: 121.93085246753007, crownCda: 6.421194618481007, pine: false} },
    { openEnd: false, pos: {x: 29.705632247604104, y: 8.497429001205038, z: -12.481483373986205}, q: [0, -0.2808416807023859, -0.9346012684204899, 0.2182851791741039], vel: {x: -25.538310555809623, y: -2.5304930077088588, z: 17.563708486598706}, angVel: {x: 3.0680397376418114, y: -1.1065467912703753, z: 1.9108778685331345}, wind: {u10: 60.22735173813999, dirDeg: -122.5683263759129, w: 4.9954970623366535, deficit: 0}, tree: {tree: 0, stemLen: 9.146642580847256, stemDia: 0.23502072040728436, stemMass: 188.47662918591942, crownFrom: 0, crownLen: 9.146642580847256, crownWidth: 7.491599457571283, crownMass: 254.3840403499616, crownCda: 7.8529045712081444, pine: false} },
  ];
  test.each(THROWS.map((o, i) => [i, o] as const))("TREE-08: a top caught by two surfaces at once doesn't put a stem end through a wall or roof (throw %i)", (_, o) => {
    const house = exactHouse();
    if (o.openEnd) house.panels.find((p) => p.face === 0)!.failed = rec("wallPanel");
    const wind: TornadoState = { ...air(0), tunnel: o.wind };
    const heavy = new HeavyDebris([house], () => [house], DT);
    const p = { id: 1, kind: "treeTop", def: { mass: bodyMass(o.tree), area: 1 }, pos: { ...o.pos }, q: [...o.q], vel: { ...o.vel }, angVel: o.angVel, tree: o.tree, restedAt: Infinity, resting: false, grounded: false, rigid: true } as unknown as Piece;
    heavy.take(p, { id: -1 }, 0);
    const mon = new PassThroughMonitor([house]);
    let was = probes(p);
    let time = 0;
    let fastest = 0;
    let near = false;
    const crossed: string[] = [];
    for (let k = 0; k < 90; k++) {
      heavy.step(wind, "open", (time += DT));
      const now = probes(p);
      now.forEach((x, i) => {
        const c = clipEnvelope(house, was[i]!, x);
        if (c && c.surface.kind !== "opening") crossed.push(`${c.surface.kind} point ${i} step ${k}`);
        near ||= Math.abs(x.x) < 8 && Math.abs(x.z) < 6.5;
      });
      mon.observe(time, now.map((pos, j) => ({ key: `t${j}`, source: "debris", label: "Tree top", pos })));
      fastest = Math.max(fastest, Math.hypot(p.vel.x, p.vel.y, p.vel.z));
      was = now;
    }
    heavy.dispose();
    expect(near).toBe(true);
    expect(crossed).toEqual([]);
    expect(mon.violations).toEqual([]);
    // Held, not flung: never faster than the wind on it.
    expect(fastest).toBeLessThan(o.wind.u10 * 1.3);
  });

  // Throws (of 1,200 to 1,800 at each type) that put a stem end across a standing part before v1.15.
  test.each([
    ["stripMall", [31, 257, 269, 377, 1788]],
    ["bigBox", [267, 396, 925]],
    ["warehouse", [8, 157, 396, 412, 784]],
    ["metalBuilding", [40, 110, 511, 543]],
    ["singleWide", [557, 621, 1184]],
    ["apartments", [800]],
    ["schoolWing", [54, 154, 157, 176, 289, 404]],
    ["schoolGym", [149, 396, 851]],
    ["churchNave", [164, 1090]],
    ["churchSteeple", [1063]],
  ] as const)("TREE-08: …nor through a standing part of a %s", (type, seeds) => {
    for (const seed of seeds) {
      const b = createBlockBuilding({ ...randomBlockSpec(type, 100_000 + seed, createRng(seed), 0, 0, 0) });
      expect(throwTop(b, seed, air(0)), `throw ${seed}`).toEqual([]);
    }
  });

  test("TREE-12 / TREE-08: a tree falling onto a detailed house is a body in its world: its weight on the roof fails connections the roof holds without it, nothing passes through, and it is laid where it lies when the house freezes", async () => {
    const { DetailEngine } = await import("../../src/sim/detailZone");
    const { SLAB_TOP } = await import("../../src/config/structure");
    const run = (withTree: boolean) => {
      const house = exactHouse();
      house.detail = true;
      const hx = house.width / 2;
      // 9 m from the end wall: its crown clears the house until it falls.
      const t = oak(hx + 9, 0, 0.6);
      const stand = new TreeStand([t]);
      const st = stand.states[0]!;
      Object.assign(st, { mode: "uprooted", dod: 3, fallDir: Math.PI, failTime: 0 });
      const e = new DetailEngine([house]);
      let n = 0;
      // A moderate wind the house stands alone (toward it, −X).
      const wind = air(30, 180);
      const step = (extra: Partial<Parameters<typeof e.step>[0]> = {}) => e.step({ n: n++, tornado: wind, terrain: "open", enter: n === 1 ? [{ index: 0, removed: [] }] : [], exit: [], ...extra });
      step();
      const h = e.houses.get(0)!;
      while (!h.complete) step();
      const field = new DebrisField(1);
      field.heavy = { take: () => expect.unreachable("a tree that reaches a detailed house goes to its world") };
      const sent: DetailTree[] = [];
      let p: Piece | null = null;
      if (withTree) {
        shedTreeDebris(field, stand, { index: 0, event: "uprooted", time: 0, wx: -13, wz: 0 }, () => [house], { index: (b) => (b === house ? 0 : undefined), send: (x, q) => (sent.push(x), (p = q)) });
        expect(sent).toHaveLength(1);
        expect(p!.rigid).toBe(true);
        // Already going over: turned 25° about its hinge toward the house, its weight past the
        // root plate's edge (a 30 mph wind alone doesn't uproot it).
        const m = sent[0]!;
        const { at, axis } = m.body.hinge!;
        const th = (25 * Math.PI) / 180;
        const turn: Q4 = [axis.x * Math.sin(th / 2), 0, axis.z * Math.sin(th / 2), Math.cos(th / 2)];
        const foot = rotQ(turn, { x: m.pos.x - at.x, y: m.pos.y - at.y, z: m.pos.z - at.z });
        m.pos = { x: at.x + foot.x, y: at.y + foot.y, z: at.z + foot.z };
        m.q = mulQ(turn, m.q);
        m.angVel = { x: 0, y: 0, z: 0 };
        p!.pos = { ...m.pos };
        p!.q = [...m.q];
      }
      const mon = new PassThroughMonitor([house]);
      let time = 0;
      let poses = 0;
      for (let k = 0; k < Math.round(8 / DT); k++) {
        const r = step(k === 0 && sent.length ? { trees: sent } : {});
        time += DT;
        for (let o = 0; o < r.trees.length; o += TREE_POSE_STRIDE) {
          expect(r.trees[o]).toBe(p!.id);
          poses++;
          p!.pos = { x: r.trees[o + 1]!, y: r.trees[o + 2]!, z: r.trees[o + 3]! };
          p!.q = [r.trees[o + 4]!, r.trees[o + 5]!, r.trees[o + 6]!, r.trees[o + 7]!];
        }
        if (p) mon.observe(time, probes(p).map((pos, j) => ({ key: `t${j}`, source: "debris", label: "Fallen tree", pos })));
      }
      const failures = h.failures.length;
      const end = p ? probes(p) : null;
      // The house leaves the zone, the wind drops (while it presses siding to a wall the house stays: Spec 09 v0.31), and it freezes: the tree is laid where it lies.
      // (In that very step, if all its pieces lie still already.)
      const calm = air(0, 180);
      const last = step({ exit: [0], tornado: calm });
      let laid: Float32Array | null = last.laid.length ? last.laid : null;
      for (let k = 0; k < 3000 && !h.frozen; k++) {
        const r = step({ tornado: calm });
        if (r.laid.length) laid = r.laid;
      }
      e.dispose();
      return { failures, poses, violations: mon.violations, end, laid, id: p ? (p as Piece).id : -1, frozen: h.frozen, hx };
    };
    const without = run(false);
    const withT = run(true);
    expect(without.failures).toBe(0);
    expect(withT.failures).toBeGreaterThan(0);
    expect(withT.poses).toBeGreaterThan(0);
    expect(withT.violations).toEqual([]);
    // It lies on the house: its top over the house, nothing of it below the slab.
    const tip = withT.end![8]!;
    expect(tip.x).toBeLessThan(withT.hx);
    expect(tip.y).toBeGreaterThan(SLAB_TOP);
    expect(Math.min(...withT.end!.map((v) => v.y))).toBeGreaterThan(-0.05);
    expect(withT.frozen).toBe(true);
    expect(withT.laid?.[0]).toBe(withT.id);
  }, 120000);

  test("TREE-12: a top snapped within its length (+10 m) of a detailed house goes to that house's world; one farther, or near a house the zone doesn't have, to the heavy world", () => {
    const house = exactHouse();
    const top = (x: number, detailed: boolean) => {
      const t = oak(x, 0);
      const stand = new TreeStand([t]);
      Object.assign(stand.states[0]!, { mode: "snapped", dod: 4, fallDir: 0, failTime: 0, snapZ: 4, crownLeft: 1 - TREES.branchLoss });
      const field = new DebrisField(1);
      let heavy = 0;
      field.heavy = { take: () => void heavy++ };
      const sent: DetailTree[] = [];
      shedTreeDebris(field, stand, { index: 0, event: "snapped", time: 0, wx: 60, wz: 0 }, (x2, z2) => (Math.hypot(x2 - house.x, z2 - house.z) < 80 ? [house] : []), { index: (b) => (detailed && b === house ? 7 : undefined), send: (m) => void sent.push(m) });
      return { heavy, sent };
    };
    const hx = house.width / 2;
    const near = top(hx + 12, true);
    expect(near.sent.map((m) => m.index)).toEqual([7]);
    expect(near.heavy).toBe(0);
    expect(top(hx + 40, true)).toEqual({ heavy: 1, sent: [] });
    expect(top(hx + 12, false)).toEqual({ heavy: 1, sent: [] });
  });

  test("TREE-12: a top thrown beyond its detailed house's reach goes back to the heavy world with its pose and velocity", async () => {
    const { DetailEngine } = await import("../../src/sim/detailZone");
    const house = exactHouse();
    house.detail = true;
    const e = new DetailEngine([house]);
    let n = 0;
    const step = (extra: Partial<Parameters<typeof e.step>[0]> = {}) => e.step({ n: n++, tornado: air(0), terrain: "open", enter: n === 1 ? [{ index: 0, removed: [] }] : [], exit: [], ...extra });
    step();
    while (!e.houses.get(0)!.complete) step();
    const t = oak(house.width / 2 + 8, 0);
    const body = topBody(0, t, { snapZ: 4, crownLeft: 1 - TREES.branchLoss, fallDir: 0 } as never);
    // Lying on its side 3 m up, going away from the house at 30 m/s.
    const q: Q4 = [0, 0, 0, 1];
    let back: { id: number; pos: Vec3; vel: Vec3 } | undefined;
    for (let k = 0; k < 240 && !back; k++) back = step(k === 0 ? { trees: [{ index: 0, id: 42, body, pos: { x: t.x, y: 3, z: 0 }, q, vel: { x: 30, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 } }] } : {}).back[0];
    expect(back?.id).toBe(42);
    // Past its reach (its center of mass, along its length from its foot here, more than its
    // length + 10 m from the slab), still moving away.
    expect(back!.pos.x + body.stemLen - house.width / 2).toBeGreaterThan(body.stemLen + 10);
    expect(back!.vel.x).toBeGreaterThan(10);
    expect(e.houses.get(0)!.trees.size).toBe(0);
    e.dispose();
  });

  test("TREE-18: trees hinged in one structure world stay on their hinges however many there are: none is set aside when another joins them, and none moves farther in a step than its speed takes it", async () => {
    const { initRapier, StructureWorld } = await import("../../src/sim/structureWorld");
    await initRapier();
    const house = exactHouse();
    house.detail = true;
    const sw = new StructureWorld();
    const h = sw.addHouse(house);
    // Eight trees falling clear of the house, each its own size and way, one more every 0.25 s.
    const trees: { at: Vec3; local: Vec3 }[] = [];
    let worst = { gap: 0, extra: 0, step: -1 };
    for (let k = 0; k < 8 * 15 + 120; k++) {
      if (k % 15 === 0 && k < 8 * 15) {
        const i = k / 15;
        const t = oak(house.width / 2 + 40 + 25 * i, 10 * i, 0.3 + 0.05 * i);
        const dir = 0.4 + 0.9 * i;
        // Leaning 25° about its root plate's lee edge, as it goes over.
        const axis = { x: Math.sin(dir), y: 0, z: -Math.cos(dir) };
        const at = { x: t.x + Math.cos(dir) * rootPlate(t), y: 0, z: t.z + Math.sin(dir) * rootPlate(t) };
        const up: Q4 = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
        const th = (25 * Math.PI) / 180;
        const q = mulQ([-axis.x * Math.sin(th / 2), 0, -axis.z * Math.sin(th / 2), Math.cos(th / 2)], up);
        const body = { ...fallenBody(i, t, { crownLeft: 1 }), hinge: { at, axis } };
        const pos = { x: t.x, y: 0.3, z: t.z };
        h.addTree(i, body, { pos, q, vel: { x: 0, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 } });
        const d = { x: at.x - pos.x, y: at.y - pos.y, z: at.z - pos.z };
        trees.push({ at, local: rotQ([-q[0], -q[1], -q[2], q[3]], d) });
      }
      const recs = [...h.trees.values()];
      const was = recs.map((r) => ({ c: r.built.body.worldCom(), v: r.built.body.linvel() }));
      sw.step({ at: () => ({ x: 0, y: 0, z: 0 }), deficit: () => 0 });
      recs.forEach((r, i) => {
        const [p, q, c, v] = [r.built.body.translation(), r.built.body.rotation(), r.built.body.worldCom(), r.built.body.linvel()];
        const foot = rotQ([q.x, q.y, q.z, q.w], trees[i]!.local);
        const gap = Math.hypot(p.x + foot.x - trees[i]!.at.x, p.y + foot.y - trees[i]!.at.y, p.z + foot.z - trees[i]!.at.z);
        const speed = Math.max(Math.hypot(v.x, v.y, v.z), Math.hypot(was[i]!.v.x, was[i]!.v.y, was[i]!.v.z));
        const extra = Math.hypot(c.x - was[i]!.c.x, c.y - was[i]!.c.y, c.z - was[i]!.c.z) - speed * DT;
        if (gap > worst.gap || extra > worst.extra) worst = { gap: Math.max(gap, worst.gap), extra: Math.max(extra, worst.extra), step: k };
      });
    }
    sw.dispose();
    expect(trees).toHaveLength(8);
    expect(worst.gap, `hinge open at step ${worst.step}`).toBeLessThan(0.05);
    expect(worst.extra, `moved with no speed at step ${worst.step}`).toBeLessThan(0.05);
  });

  test("TREE-07: a snapped top is thrown downwind as a rigid body", () => {
    const t = oak(0, 0);
    const stand = new TreeStand([t]);
    const st = stand.states[0]!;
    Object.assign(st, { mode: "snapped", dod: 4, fallDir: 0, failTime: 0, snapZ: 4, crownLeft: 1 - TREES.branchLoss });
    const heavy = new HeavyDebris([], () => [], DT);
    const field = new DebrisField(1);
    field.heavy = heavy;
    shedTreeDebris(field, stand, { index: 0, event: "snapped", time: 0, wx: 60, wz: 0 }, () => []);
    const p = field.pieces.find((q) => q.kind === "treeTop")!;
    expect(p.rigid).toBe(true);
    let time = 0;
    for (let k = 0; k < Math.round(3 / DT); k++) heavy.step(air(130), "open", (time += DT));
    expect(p.pos.x).toBeGreaterThan(5);
    heavy.dispose();
  });

  test("TREE-07, TREE-08: a young tree's top is a body too, however light: dragged flat along the ground at a bare slab, its stem never lies in it", () => {
    // (One tree in 500 has a top this light. As a light piece, 3.4 m of one's stem slid through a slab; Spec 15 v1.26.)
    const t = { ...oak(0, 0), dbh: 0.12, height: 5.5, crownWidth: 3 };
    const stand = new TreeStand([t]);
    Object.assign(stand.states[0]!, { mode: "snapped", dod: 4, fallDir: 0, failTime: 0, snapZ: 2.2, crownLeft: 1 - TREES.branchLoss });
    const house = exactHouse();
    house.sweep.failed = rec("sweep");
    const heavy = new HeavyDebris([house], () => [house], DT);
    const field = new DebrisField(1);
    field.heavy = heavy;
    shedTreeDebris(field, stand, { index: 0, event: "snapped", time: 0, wx: 60, wz: 0 }, () => [house]);
    const p = field.pieces.find((q) => q.kind === "treeTop")!;
    expect(p.def.mass).toBeLessThan(HEAVY.minKg);
    expect(p.rigid).toBe(true);
    heavy.dispose();
    // Its stem along the slab's side, its foot past the slab's end: only the stem meets it.
    const h = new HeavyDebris([house], () => [house], DT);
    const q = { ...p, pos: { x: house.width / 2 + 1, y: 0.6, z: -house.depth / 2 - 4 }, q: [0, 1, 0, 0] as Q4, vel: { x: 0, y: 0, z: 9 }, angVel: { x: 0, y: 0, z: 0 } } as Piece;
    h.take(q, { id: -1 }, 0);
    const mon = new PassThroughMonitor([house]);
    let time = 0;
    let past = false;
    for (let k = 0; k < Math.round(4 / DT); k++) {
      h.step(air(67, 270), "open", (time += DT));
      mon.observe(time, probes(q).map((pos, j) => ({ key: `t${j}`, source: "debris", label: "Tree top", pos })));
      past ||= probes(q).some((o) => Math.abs(o.x) < house.width / 2 && Math.abs(o.z) < house.depth / 2);
    }
    expect(past).toBe(true);
    expect(mon.violations).toEqual([]);
    h.dispose();
  });

  test("TREE-07: a top snapped in its crown is one hull with its stem's and crown's mass and center of mass, and is thrown downwind", () => {
    const t = oak(0, 0);
    const stand = new TreeStand([t]);
    const st = stand.states[0]!;
    const snapZ = crownBase(t) + 1; // in the crown
    Object.assign(st, { mode: "snapped", dod: 4, fallDir: 0, failTime: 0, snapZ, crownLeft: 1 - TREES.branchLoss });
    const heavy = new HeavyDebris([], () => [], DT);
    const field = new DebrisField(1);
    field.heavy = heavy;
    shedTreeDebris(field, stand, { index: 0, event: "snapped", time: 0, wx: 60, wz: 0 }, () => []);
    const p = field.pieces.find((q) => q.kind === "treeTop")!;
    const top = p.tree!;
    expect(top.crownFrom).toBe(0);
    let n = 0;
    heavy.world.forEachCollider((c) => {
      if (c.parent()?.isDynamic()) n++;
    });
    expect(n).toBe(1);
    let body: import("@dimforge/rapier3d-simd-compat").RigidBody | null = null;
    heavy.world.forEachRigidBody((b) => {
      if (b.isDynamic()) body = b;
    });
    const b = body!;
    expect(b.mass()).toBeCloseTo(bodyMass(top), 0);
    // Stem and diamond crown both centered half way along: the center of mass is there, on the axis.
    expect(b.localCom().x).toBeCloseTo(top.stemLen / 2, 2);
    expect(Math.hypot(b.localCom().y, b.localCom().z)).toBeLessThan(1e-3);
    let time = 0;
    for (let k = 0; k < Math.round(3 / DT); k++) heavy.step(air(130), "open", (time += DT));
    expect(p.pos.x).toBeGreaterThan(5);
    heavy.dispose();
  });
});

describe("Spec 15 v1.6 — drawing per tier", () => {
  test("TREE-14: each part mesh draws only the trees with that part; every tier draws every tree with the same poses and colors, lower tiers with fewer vertices", async () => {
    const { createTreeLayer } = await import("../../src/render/trees");
    const { QUALITY_TIERS } = await import("../../src/config/render");
    const { trees } = town();
    const stand = new TreeStand(trees);
    const n = trees.length;
    const pines = trees.filter((t) => t.kind === "pine").length;
    const layer = createTreeLayer();
    layer.sync(stand, 0, false);
    const M = layer.meshes!;
    // Standing: a trunk and one crown each, no tops or root plates.
    expect([M.trunk.count, M.hardwood.count, M.pine.count, M.top.count, M.plate.count]).toEqual([n, n - pines, pines, 0, 0]);
    const high = layer.vertices();
    expect(high).toBeLessThanOrEqual(2.7e6);
    const snap = (k: "trunk" | "hardwood" | "pine") => Array.from(M[k].instanceMatrix.array as Float32Array);
    const colors = (k: "trunk" | "hardwood" | "pine") => Array.from(M[k].instanceColor!.array as Float32Array);
    const before = { trunk: snap("trunk"), hardwood: snap("hardwood"), pine: snap("pine"), colors: colors("hardwood") };
    // Every tier: the same instances, the shapes only; fewer vertices down the tiers.
    let prev = Infinity;
    for (const tier of ["high", "medium", "low"] as const) {
      layer.setDetail(QUALITY_TIERS[tier].treeDetail);
      const v = layer.vertices();
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
      for (const k of ["trunk", "hardwood", "pine"] as const) {
        expect(M[k].geometry.attributes.position!.count).toBeGreaterThan(0);
        expect(snap(k)).toEqual(before[k]);
      }
      expect(colors("hardwood")).toEqual(before.colors);
    }
    expect(prev).toBeLessThanOrEqual(0.45 * high);
    // A snapped tree gets a top, an uprooted one a root plate; the others still draw nothing there.
    Object.assign(stand.states[0]!, { mode: "snapped", dod: 4, snapZ: 3, failTime: 0, fallDir: 0 });
    Object.assign(stand.states[1]!, { mode: "uprooted", dod: 3, failTime: 0, fallDir: 1 });
    layer.sync(stand, 10, true);
    expect([M.top.count, M.plate.count, M.trunk.count]).toEqual([1, 1, n]);
  });

  test("TREE-23: a snapped top without a body is drawn coming down about the break till its tip is on the ground, or till it hangs down the stub where it is shorter than that, and is then left alone", async () => {
    const { createTreeLayer, toppleAngle } = await import("../../src/render/trees");
    const { trees } = town();
    for (const [i, share] of [[0, 0.1], [1, 0.3], [2, 0.45], [3, 0.7]] as const) {
      const t = trees[i]!;
      const stand = new TreeStand([t]);
      const layer = createTreeLayer();
      const z = share * t.height;
      const L = t.height - z;
      Object.assign(stand.states[0]!, { mode: "snapped", dod: 4, snapZ: z, failTime: 0, fallDir: 0.7 });
      layer.sync(stand, 0, false);
      const top = layer.meshes!.top;
      /** Where the top's tip is drawn (the mesh is the lower 0.8 of it, one unit long). */
      const tip = () => {
        const e = top.instanceMatrix.array as Float32Array;
        return { x: e[12]! + 1.25 * e[4]!, y: e[13]! + 1.25 * e[5]!, z: e[14]! + 1.25 * e[6]! };
      };
      let was = Infinity;
      for (let time = 0; time <= 12; time += 0.1) {
        layer.sync(stand, time, false);
        const y = tip().y;
        expect(y, `broken at ${share} of its height, ${time.toFixed(1)} s`).toBeLessThanOrEqual(was + 1e-4); // it only goes down
        expect(y).toBeGreaterThan(-0.01);
        was = y;
      }
      expect(was, `broken at ${share} of its height`).toBeCloseTo(Math.max(0, z - L), 2);
      // Down along the wind, but for one that hangs straight down.
      if (z < L) expect(Math.atan2(tip().z - t.z, tip().x - t.x)).toBeCloseTo(0.7, 3);
      const drawn = top.instanceMatrix.version;
      layer.sync(stand, 13, false);
      layer.sync(stand, 14, false);
      expect(top.instanceMatrix.version).toBe(drawn);
    }
    // The rod's own swing: past level it is still speeding up, and it passes no angle it may not.
    const L = 10;
    const level = Array.from({ length: 2000 }, (_, k) => k * 0.005).find((t) => toppleAngle(t, L, Math.PI) >= Math.PI / 2)!;
    expect(toppleAngle(level + 0.1, L, Math.PI) - toppleAngle(level, L, Math.PI)).toBeGreaterThan(toppleAngle(level, L, Math.PI) - toppleAngle(level - 0.1, L, Math.PI));
    expect(toppleAngle(1e3, L, 2)).toBe(2);
    expect(toppleAngle(1e3, L, Math.PI)).toBe(Math.PI);
  });
});

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 erf, |error| < 1.5e-7). */
function phi(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const e = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + e) : 0.5 * (1 - e);
}

describe("Spec 15 v1.8 — leaves", () => {
  test("TREE-15: leaves left follow the peak crown wind in eighths, for standing and downed trees, none once debarked; medians lognormal from each tree's own seed; the skip stays exact", () => {
    // The medians: lognormal about 35 (hardwood) and 42 m/s (pine), COV 0.12.
    for (const kind of ["hardwood", "pine"] as const) {
      const m = Array.from({ length: 4000 }, (_, i) => leafMedian(kind, i * 7919 + 13));
      const ln = m.map(Math.log);
      const mu = ln.reduce((a, b) => a + b, 0) / ln.length;
      const sd = Math.sqrt(ln.reduce((a, b) => a + (b - mu) ** 2, 0) / ln.length);
      expect(Math.exp(mu) / LEAVES.median[kind]).toBeGreaterThan(0.99);
      expect(Math.exp(mu) / LEAVES.median[kind]).toBeLessThan(1.01);
      expect(sd).toBeCloseTo(Math.sqrt(Math.log(1 + LEAVES.medianCov ** 2)), 2);
    }
    // makeTree still makes the same eleven draws (nothing else moved), and its median is its seed's.
    let calls = 0;
    const base = createRng(5);
    const counting = () => (calls++, base());
    const t = makeTree(0, 0, 0, "hardwood", "lot", counting);
    expect(calls).toBe(11);
    expect(t.uLeaves).toBe(leafMedian("hardwood", t.seed));
    // The rule, on a rising then falling wind (peak governs), standing and downed.
    const failures: string[] = [];
    for (const mode of ["standing", "uprooted"] as const) {
      const s = newTreeState();
      s.mode = mode;
      const spec = { ...t, uLimbs: Infinity, uBranches: Infinity };
      let peak = 0;
      const ev: TreeEvent[] = [];
      for (let k = 0; k <= 160; k++) {
        const u = k <= 120 ? 10 + k * 0.4 : 58 - (k - 120);
        peak = Math.max(peak, u);
        stepTree(spec, s, u, 0, 0, Infinity, 0, ev, 0);
        const rule = 1 - Math.round(8 * phi(Math.log(peak / t.uLeaves) / LEAVES.spread)) / 8;
        const want = mode === "uprooted" && peak >= TREES.dod5.hardwood ? 0 : rule;
        if (Math.abs(s.leafLeft - want) > 1e-9 || Math.abs(leavesLeftAt(t, peak) - rule) > 1e-9) failures.push(`${mode} u ${u} peak ${peak}: ${s.leafLeft} vs ${want}`);
      }
    }
    expect(failures).toEqual([]);
    // Debarked: none left.
    const d = newTreeState();
    d.mode = "snapped";
    stepTree(t, d, 70, 0, 0, Infinity, 0, [], 0);
    expect([d.dod, d.leafLeft]).toEqual([5, 0]);
  });

  test("TREE-15: with the skip, every tree's leaves are the same as checking every tree every step", async () => {
    const { baseState } = await import("../helpers");
    const { buildings, trees } = town();
    const field = new TownRoughness(townCover(CITY.extent), buildings, trees).field;
    const [full, fast] = [crossing(true), crossing(false)];
    expect(fast.states.map((s) => s.leafLeft)).toEqual(full.states.map((s) => s.leafLeft));
    // The pass strips trees at every level.
    const levels = new Set(full.states.map((s) => s.leafLeft));
    expect(levels.size).toBe(9);
    // The view gets them: a drain carries leaves left.
    const drained = new TreeStand(trees);
    drained.update(baseState({ center: { x: 0, z: 40 }, velocity: { x: 15, z: 0 }, vMax: 80, rMax: 200 }), field, 0);
    const { idx, data } = drained.drain();
    const mirror = new TreeStand(trees);
    mirror.receive(idx, data);
    expect(mirror.states.map((s) => s.leafLeft)).toEqual(drained.states.map((s) => s.leafLeft));
  }, 120_000);
});

describe("Spec 15 v1.8 — drawing damage", () => {
  test("TREE-16: crowns draw as clumps that thin with crown and leaves left and lose one at DOD 2; damaged trees draw bare limbs (stubs where a clump went, all stubs and pale once debarked); undamaged ones none", async () => {
    const THREE = await import("three");
    const { createTreeLayer } = await import("../../src/render/trees");
    const { QUALITY_TIERS } = await import("../../src/config/render");
    const { trees } = town();
    const stand = new TreeStand(trees);
    const layer = createTreeLayer();
    layer.setDetail(QUALITY_TIERS.high.treeDetail);
    layer.sync(stand, 0, false);
    const M = layer.meshes!;
    // The shapes: a hardwood crown is 4 parts, a pine's 3 at High and Medium; one blob at Low.
    const parts = (g: InstanceType<typeof THREE.BufferGeometry>) => new Set(Array.from({ length: g.attributes.aPart!.count }, (_, i) => (g.attributes.aPart as InstanceType<typeof THREE.BufferAttribute>).getW(i)));
    expect([...parts(M.hardwood.geometry)].sort()).toEqual([0, 1, 2, 3]);
    expect([...parts(M.pine.geometry)].sort()).toEqual([0, 1, 2]);
    // No tree damaged: no limbs drawn.
    expect([M.hlimbs.count, M.plimbs.count]).toEqual([0, 0]);
    const h = trees.findIndex((t) => t.kind === "hardwood");
    const p2 = trees.findIndex((t) => t.kind === "pine");
    const h2 = trees.findIndex((t, i) => t.kind === "hardwood" && i > h);
    // A hardwood stripped to half its leaves, past DOD 2; a pine with an eighth gone; a snapped hardwood debarked.
    // (as the sim sends them: a drain's rows, TREE_STRIDE floats each)
    const { TREE_STRIDE } = await import("../../src/sim/trees");
    const rows: [number, number[]][] = [
      [h, [2, 0, 0.7]],
      [p2, [0, 0, 1]],
      [h2, [5, 2, 0.7, 0, 0, 0, 3, 0]],
    ];
    const leaf = [0.5, 0.875, 0];
    const data = new Float32Array(rows.length * TREE_STRIDE);
    rows.forEach(([, r], k) => {
      data.set(r, k * TREE_STRIDE);
      data[k * TREE_STRIDE + 18] = leaf[k]!;
    });
    stand.receive(Int32Array.from(rows.map(([i]) => i)), data);
    layer.sync(stand, 10, false);
    const dmgOf = (k: "hardwood" | "pine" | "hlimbs" | "plimbs", slot: number) => {
      const a = M[k].geometry.attributes.aDmg as InstanceType<typeof THREE.BufferAttribute>;
      return [a.getX(slot), a.getY(slot), a.getZ(slot)];
    };
    const { order } = inCells(trees.length, (i) => trees[i]!);
    const crownSlot = (i: number) => {
      // The slot is its place among its kind, in the order of the cells (REND-51).
      const kind = trees[i]!.kind;
      return [...order].filter((j) => trees[j]!.kind === kind).indexOf(i);
    };
    const [area, mask, share] = dmgOf("hardwood", crownSlot(h));
    expect(area).toBeCloseTo(0.35, 6);
    expect([2, 4, 8]).toContain(mask); // one side clump off
    expect(share).toBeCloseTo(0.75, 6);
    expect(dmgOf("pine", crownSlot(p2))).toEqual([0.875, 0, 1]);
    const [a5, m5, s5] = dmgOf("hardwood", crownSlot(h2));
    expect([a5, m5, s5]).toEqual([0, 15, 0]);
    // Limbs: drawn for the three damaged trees only, with the crown's transform.
    expect([M.hlimbs.count, M.plimbs.count]).toEqual([2, 1]);
    const mat = new THREE.Matrix4();
    const crownM = new THREE.Matrix4();
    M.hlimbs.getMatrixAt(0, mat);
    M.hardwood.getMatrixAt(crownSlot(h), crownM);
    expect(mat.elements).toEqual(crownM.elements);
    expect(dmgOf("hlimbs", 0)).toEqual(dmgOf("hardwood", crownSlot(h)));
    // Debarked: pale wood on trunk and limbs; a stripped crown's color between leaf and torn.
    const c = new THREE.Color();
    M.trunk.getColorAt(order.indexOf(h2), c);
    expect(c.getHex()).toBe(0xd6c8a6);
    M.hlimbs.getColorAt(1, c);
    expect(c.getHex()).toBe(0xd6c8a6);
    M.hardwood.getColorAt(crownSlot(h), c);
    expect(c.getHex()).toBe(new THREE.Color(0x4d6a30).lerp(new THREE.Color(0x7d7a52), 0.25).getHex());
    // The vertex shader reads the damage: a gone clump to nothing, a gone limb to a stub.
    for (const [k, needle] of [["hardwood", "sc = gone > 0.5 ? 0.0"], ["hlimbs", "sc = gone > 0.5 ? 0.2"]] as const) {
      const sh = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader, uniforms: {} } as unknown as Parameters<InstanceType<typeof THREE.Material>["onBeforeCompile"]>[0];
      (M[k].material as InstanceType<typeof THREE.Material>).onBeforeCompile(sh, undefined as never);
      expect(sh.vertexShader).toContain("attribute vec3 aDmg");
      expect(sh.vertexShader).toContain(needle);
    }
    // The leaves lost went to the leaf layer: half a hardwood's crown and an eighth of the pine's
    // (the debarked tree's were lost when it was first drawn stripped: all of it).
    const losses = layer.takeLeafLoss();
    expect(losses.map((l) => l.pine).sort()).toEqual([false, false, true]);
    expect(losses.find((l) => l.pine)!.area).toBeCloseTo(0.125 * crownArea(trees[p2]!), 6);
    expect(layer.takeLeafLoss()).toEqual([]);
    // TREE-14 holds: the town's standing trees within High's vertex budget, Low under 45% of it.
    const fresh = createTreeLayer();
    fresh.sync(new TreeStand(trees), 0, false);
    const high = fresh.vertices();
    fresh.setDetail(QUALITY_TIERS.low.treeDetail);
    expect(high).toBeLessThanOrEqual(2.7e6);
    expect(fresh.vertices()).toBeLessThanOrEqual(0.45 * high);
    console.log(`trees: ${(high / 1e6).toFixed(2)} M vertices at High, ${(fresh.vertices() / 1e6).toFixed(2)} M at Low`);
  });

  test("TREE-17: a leaf cluster seen small still draws: its cut-out is below its average cover", async () => {
    const { LEAF_COVER, LEAF_CUT } = await import("../../src/render/leaves");
    expect(LEAF_COVER).toBeCloseTo(0.186, 2);
    // Room for the averaging's rounding (8 bits a level, six levels).
    expect(LEAF_CUT).toBeLessThan(0.8 * LEAF_COVER);
    expect(LEAF_CUT).toBeGreaterThan(0.05);
  });

  test("TREE-17: the storm view hides the sim's dust, not the flying leaves", async () => {
    const THREE = await import("three");
    const { DUST_LAYER } = await import("../../src/render/dust");
    const { createLeafLayer } = await import("../../src/render/leaves");
    const { hideSimClouds } = await import("../../src/render/storm/stormLayer");
    const scene = new THREE.Scene();
    const dust = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
    dust.name = DUST_LAYER;
    const leaves = createLeafLayer(10);
    scene.add(dust, leaves.points);
    hideSimClouds(scene, true);
    expect([dust.visible, leaves.points.visible]).toEqual([false, true]);
  });

  test("TREE-17: stripped leaves leave the crown in proportion to the area stripped, ride the wind settling at 1 m/s, lie where they land, reuse the oldest landed at the cap, and repeat for the same seed", async () => {
    const { LeafField } = await import("../../src/render/leaves");
    const { baseState } = await import("../helpers");
    const { windAt } = await import("../../src/core/wind/windField");
    const loss = { x: 100, y: 12, z: 50, rw: 4, rh: 3, area: 30, pine: false };
    const f = new LeafField(100, 7);
    f.release([loss]);
    // 0.4 per m²: 12 tracers, then 4 more for 10 m², in the crown's ellipsoid.
    expect(f.flying).toBe(Math.floor(30 * LEAVES.tracersPerM2));
    f.release([{ ...loss, area: 10 }]);
    expect(f.flying).toBe(Math.floor(40 * LEAVES.tracersPerM2));
    for (let i = 0; i < 16; i++) {
      const [x, y, z] = [f.positions[i * 3]! - 100, f.positions[i * 3 + 1]! - 12, f.positions[i * 3 + 2]! - 50];
      expect((x / 4) ** 2 + (y / 3) ** 2 + (z / 4) ** 2).toBeLessThanOrEqual(1 + 1e-9);
    }
    // Small losses add up: 0.22 of a tracer four times is 0.88, five times 1.1.
    const g = new LeafField(10, 7);
    const small = { ...loss, area: 0.22 / LEAVES.tracersPerM2 };
    for (let k = 0; k < 4; k++) g.release([small]);
    expect(g.flying).toBe(0);
    g.release([small]);
    expect(g.flying).toBe(1);
    // Still air far from the core: straight down at the settling speed, then rest on the ground.
    const calm = baseState({ center: { x: 7000, z: 50 }, vMax: 0.01 });
    const y0 = f.positions[1]!;
    f.update(1, calm, "suburban", 5000);
    expect(f.positions[1]!).toBeCloseTo(y0 - 1, 1);
    for (let k = 0; k < 30; k++) f.update(1, calm, "suburban", 5000);
    expect([f.flying, f.landedCount]).toEqual([0, 16]);
    const rest = Array.from(f.positions.slice(0, 48));
    f.update(1, calm, "suburban", 5000);
    expect(Array.from(f.positions.slice(0, 48))).toEqual(rest);
    // In the vortex: one step moves a leaf by the wind plus the settling speed.
    const s = baseState({ center: { x: 120, z: 50 } });
    const h = new LeafField(10, 3);
    h.release([{ ...loss, area: 2 / LEAVES.tracersPerM2 }]);
    const p = { x: h.positions[0]!, y: h.positions[1]!, z: h.positions[2]! };
    const w = windAt(p, s, "suburban");
    h.update(0.02, s, "suburban", 5000);
    expect(h.positions[0]!).toBeCloseTo(p.x + 0.02 * w.x, 5);
    expect(h.positions[1]!).toBeCloseTo(p.y + 0.02 * (w.y - 1), 5);
    // The cap: landed tracers are reused, oldest first, never flying ones. 16 landed, then 84 more
    // fill it; 5 more replace 5 landed; of 50 more only 11 find room.
    const fill = (n: number) => f.release([{ ...loss, area: n / LEAVES.tracersPerM2 }]);
    fill(84);
    expect([f.flying, f.landedCount]).toEqual([84, 16]);
    fill(5);
    expect([f.flying, f.landedCount]).toEqual([89, 11]);
    fill(50);
    expect([f.flying, f.landedCount]).toEqual([100, 0]);
    const aloft = Array.from(f.positions);
    fill(50);
    expect(Array.from(f.positions)).toEqual(aloft);
    // Too many at once: thinned alike at every tree.
    const e = new LeafField(20, 5);
    e.release([{ ...loss, area: 250 }, { ...loss, x: 900, area: 250 }]);
    expect(e.flying).toBe(20);
    expect(Array.from({ length: 20 }, (_, i) => e.positions[i * 3]! > 500).filter(Boolean).length).toBe(10);
    // The same seed and run, the same leaves.
    const run = () => {
      const a = new LeafField(50, 11);
      a.release([loss]);
      for (let k = 0; k < 20; k++) a.update(0.1, s, "suburban", 5000);
      return Array.from(a.positions);
    };
    expect(run()).toEqual(run());
  });

  test("TREE-17: a leaf's wind is looked up every 0.05 s of its flight however often it is drawn, each draw doing its share, and it flies as it would with a lookup at every draw", async () => {
    const { LeafField } = await import("../../src/render/leaves");
    const { baseState } = await import("../helpers");
    const { windAt } = await import("../../src/core/wind/windField");
    const s = baseState();
    const loss = { x: s.center.x + 1.5 * s.rMax, y: 12, z: s.center.z, rw: 4, rh: 3, area: 640 / LEAVES.tracersPerM2, pine: false };
    for (const [dt, share] of [[1 / 120, 1 / 6], [1 / 60, 1 / 3], [0.05, 1], [0.1, 2]] as const) {
      const f = new LeafField(640, 9);
      f.release([loss]);
      const exact = Array.from({ length: 640 }, (_, i) => ({ x: f.positions[3 * i]!, y: f.positions[3 * i + 1]!, z: f.positions[3 * i + 2]! }));
      const way = new Float64Array(640);
      // (All are new at the first draw.)
      f.update(dt, s, "suburban", 5000);
      expect(f.lookups).toBe(640 * Math.max(1, Math.ceil(dt / 0.05)));
      let most = 0;
      const n = Math.round(2 / dt);
      for (let k = 0; k < n; k++) {
        if (k) {
          const before = f.lookups;
          f.update(dt, s, "suburban", 5000);
          most = Math.max(most, f.lookups - before);
        }
        const [parts, h] = [Math.ceil(dt / 0.05 - 1e-9), dt / Math.ceil(dt / 0.05 - 1e-9)];
        exact.forEach((p, i) => {
          for (let j = 0; j < parts; j++) {
            const w = windAt(p, s, "suburban");
            p.x += w.x * h;
            p.y = Math.max(0.05, p.y + (w.y - LEAVES.fallSpeed) * h);
            p.z += w.z * h;
            way[i]! += Math.hypot(w.x, w.y - LEAVES.fallSpeed, w.z) * h;
          }
        });
      }
      expect(most).toBeLessThanOrEqual(640 * share * 1.25);
      expect(f.lookups).toBeLessThan(640 * (Math.ceil(dt / 0.05 - 1e-9) + (n - 1) * share * 1.1));
      const off = exact.map((p, i) => Math.hypot(f.positions[3 * i]! - p.x, f.positions[3 * i + 1]! - p.y, f.positions[3 * i + 2]! - p.z) / way[i]!).sort((a, b) => a - b);
      expect(off[320]!).toBeLessThan(0.02);
      expect(off[608]!).toBeLessThan(0.05);
    }
  });
});
