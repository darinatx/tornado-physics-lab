/**
 * Spec 15 — trees: placement, wind load, failure, roughness, determinism, treefall, debris,
 * pass-through and cost.
 */
import { describe, expect, test } from "vitest";
import { AIR_DENSITY } from "../../src/config/atmosphere";
import { TREES } from "../../src/config/trees";
import { buildFraming } from "../../src/core/structure/framing";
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
import { TownRoughness, townCover } from "../../src/sim/terrain";
import type { Building } from "../../src/core/damage/types";
import { solidOf } from "../geometry";
import { MS_PER_MPH } from "../../src/config/units";
import { IMPACT } from "../../src/config/impacts";
import { DebrisField } from "../../src/core/debris/field";
import type { Piece } from "../../src/core/debris/piece";
import type { Vec3 } from "../../src/core/math/vec";
import type { TornadoState } from "../../src/core/wind/types";
import { bodyMass, fallenBody, shedWood, stubMass, topBody, treeSource } from "../../src/core/trees/debris";
import { crownBase, treeMass } from "../../src/core/trees/tree";
import { HeavyDebris } from "../../src/sim/heavyDebris";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import { fallReaches, shedTreeDebris } from "../../src/sim/treeDebris";
import { lotTrees, TreeStand, townTrees } from "../../src/sim/trees";
import type { TreeHit } from "../../src/sim/trees";
import { TREE_POSE_STRIDE } from "../../src/sim/detailZone";
import type { DetailTree } from "../../src/sim/detailZone";
import { exactHouse } from "../houseHelpers";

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
      expect(Math.min(ox, CITY.blockX - ox), `tree ${t.id} in a street`).toBeGreaterThan(half);
      expect(Math.min(oz, CITY.blockZ - oz), `tree ${t.id} in a street`).toBeGreaterThan(half);
    }
    // Clear of the level 2 parts (porch, condenser pad, fence): the trunk stays out of their
    // boxes, checked on the houses' real members.
    const partKinds = new Set(["porchPost", "porchBeam", "groundSlab", "condenser", "fencePost", "fencePanel"]);
    for (const b of buildings.slice(0, 300)) {
      const members = buildFraming(b, { level: 2 }).members.filter((m) => partKinds.has(m.kind));
      const mine = lot.filter((t) => Math.hypot(t.x - b.x, t.z - b.z) < 40);
      for (const m of members) {
        for (const sh of m.shapes) {
          const so = solidOf(m, sh);
          for (const t of mine) {
            const c = Math.cos(b.yaw);
            const s = Math.sin(b.yaw);
            const lx = (t.x - b.x) * c - (t.z - b.z) * s;
            const lz = (t.x - b.x) * s + (t.z - b.z) * c;
            // Trunk circle (dbh/2) against the part's footprint: min distance to its points'
            // hull, approximated by the box's centre distance less its half-diagonal in plan.
            const xs = so.pts.map((p) => p.x);
            const zs = so.pts.map((p) => p.z);
            const d = Math.hypot(Math.max(Math.min(...xs) - lx, 0, lx - Math.max(...xs)), Math.max(Math.min(...zs) - lz, 0, lz - Math.max(...zs)));
            expect(d, `tree ${t.id} on ${m.kind} of house ${b.id}`).toBeGreaterThan(t.dbh / 2);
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
  test("TREE-10: the town's tree checks skip trees that can't reach a threshold, with the same result as checking every tree every step", async () => {
    const { TreeStand } = await import("../../src/sim/trees");
    const { baseState } = await import("../helpers");
    const { buildings, trees } = town();
    const field = new TownRoughness(townCover(CITY.extent), buildings, trees).field;
    const run = (every: boolean) => {
      const stand = new TreeStand(trees);
      stand.everyStep = every;
      // An EF4-strength core crossing the town's middle, damage steps of 0.16 s.
      for (let t = 0; t <= 40; t += 0.16) stand.update(baseState({ center: { x: -300 + 15 * t, z: 40 }, velocity: { x: 15, z: 0 }, vMax: 80, rMax: 200 }), field, t);
      return stand;
    };
    const full = run(true);
    const fast = run(false);
    expect(fast.states.map((s) => `${s.dod}:${s.mode}:${s.failTime}:${s.fallDir}`)).toEqual(full.states.map((s) => `${s.dod}:${s.mode}:${s.failTime}:${s.fallDir}`));
    expect(full.histogram[3]! + full.histogram[4]!).toBeGreaterThan(50);
    // Fewer than half of the trees in range are checked per step.
    expect(fast.checks / fast.inRange).toBeLessThan(0.5);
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
      // The house leaves the zone and freezes: the tree is laid where it lies.
      step({ exit: [0] });
      let laid: Float32Array | null = null;
      for (let k = 0; k < 3000 && !h.frozen; k++) {
        const r = step();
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
});
