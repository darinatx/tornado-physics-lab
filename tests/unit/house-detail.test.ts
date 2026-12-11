import { beforeAll, describe, expect, test } from "vitest";
import { LEVEL2 } from "../../src/config/structure";
import { createHouse } from "../../src/core/damage/building";
import type { Building } from "../../src/core/damage/types";
import { houseFeatures, lotOf, type HouseFeatures } from "../../src/core/structure/features";
import { buildFraming, type Member } from "../../src/core/structure/framing";
import { LEVEL2_KINDS } from "../../src/core/structure/level2";
import { generateNeighborhood, randomHouseSpec } from "../../src/sim/city";
import { labBlockSpecs } from "../../src/sim/lab";
import { createRng } from "../../src/sim/rng";
import { initRapier, StructureWorld, type WindSource } from "../../src/sim/structureWorld";
import { CHIMNEY, VENEER } from "../../src/config/structure";
import { AIR_DENSITY, GRAVITY } from "../../src/config/atmosphere";
import { solveLoadPath } from "../../src/core/structure/loadpath";
import { BenchHouse } from "../harness/benchHouse";
import { DebrisField } from "../../src/core/debris/field";
import { updateBuilding } from "../../src/core/damage/building";
import type { Piece } from "../../src/core/debris/piece";
import { SPAWN_TABLE } from "../../src/config/debris";
import { memberOverlaps, solidOf } from "../geometry";

/** A level 2 house whose drawn parts pass `want` (searching draw seeds from `from`). */
export function level2House(want: (f: HouseFeatures) => boolean, opts: { cls?: Building["cls"]; from?: number; hasGarage?: boolean } = {}): Building {
  for (let seed = opts.from ?? 1; seed < 100000; seed++) {
    const rng = createRng(seed);
    const spec = {
      ...randomHouseSpec(0, rng, 0, 0, 0, opts.cls ?? "standard"),
      width: 14, depth: 11, wallHeight: 3, roofRise: 2, drawSeed: seed, detailLevel: 2 as const,
      ...(opts.hasGarage !== undefined ? { hasGarage: opts.hasGarage } : {}),
    };
    if (want(houseFeatures(spec))) return createHouse(spec, rng);
  }
  throw new Error("no such house");
}

const ALL = (f: HouseFeatures) => f.truss && !!f.porch && f.chimney && f.veneer && f.gutters && f.condenser && f.fence;
const L2 = new Set<string>(LEVEL2_KINDS);

describe("Spec 14 — house detail level 2: components (slice A)", () => {
  beforeAll(async () => {
    await initRapier();
  });

  test("HSE-01: each part at its share over 1,000 houses (±5%)", () => {
    const n = 1000;
    const count: Record<string, number> = {};
    const rng = createRng(11);
    for (let i = 0; i < n; i++) {
      const spec = randomHouseSpec(i, rng, 0, 0, 0);
      const f = houseFeatures(spec);
      for (const [k, v] of Object.entries(f)) if (v) count[k] = (count[k] ?? 0) + 1;
    }
    for (const [k, share] of Object.entries(LEVEL2.share)) expect(Math.abs((count[k] ?? 0) / n - share), k).toBeLessThan(0.05);
  });

  test("HSE-01: every member of a level 2 house is inside its lot and overlaps no other", () => {
    // Every part at once, with and without a garage, in the town's lot and the lab's.
    const houses = [
      level2House(ALL),
      level2House(ALL, { hasGarage: false }),
      level2House((f) => ALL({ ...f, veneer: true }) && !f.veneer),
      level2House((f) => !!f.porch && !f.truss && f.veneer),
      ...labBlockSpecs({ houses: 4, cls: "standard", seed: 5 }).map((s) => createHouse(s, createRng(s.drawSeed!))),
      // Town houses of every size the town draws (lowest eaves, steepest roofs), all classes.
      ...generateNeighborhood(2).buildings.slice(0, 30).map((b) => ({ ...b, detailLevel: 2 as const })),
    ];
    for (const b of houses) {
      const f = buildFraming(b, { scatter: false });
      expect(f.level).toBe(2);
      const lot = lotOf(b);
      for (const m of f.members)
        for (const s of m.collision)
          for (const p of solidOf(m, s).pts) {
            expect(p.x, `${m.kind} in lot`).toBeGreaterThanOrEqual(lot.x0 - 1e-6);
            expect(p.x, `${m.kind} in lot`).toBeLessThanOrEqual(lot.x1 + 1e-6);
            expect(p.z, `${m.kind} in lot`).toBeGreaterThanOrEqual(lot.z0 - 1e-6);
            expect(p.z, `${m.kind} in lot`).toBeLessThanOrEqual(lot.z1 + 1e-6);
            expect(p.y, `${m.kind} above ground`).toBeGreaterThanOrEqual(-1e-6);
          }
      // New parts (and trusses) against everything; the level 1 house's own joints are Spec 09's.
      const isNew = (m: Member) => L2.has(m.kind) || (f.features.truss && m.kind === "rafterPair");
      const bad = memberOverlaps(f.members, isNew, 0.002, (a, c) => (a.kind === "rafterPair" && c.kind === "gableFrame") || (c.kind === "rafterPair" && a.kind === "gableFrame"));
      expect(bad.map((o) => `${o.a.kind}#${o.a.id} × ${o.b.kind}#${o.b.id} ${o.depth.toFixed(3)} m`)).toEqual([]);
    }
  });

  test("HSE-01: neighbours' fences never overlap in town", () => {
    const town = generateNeighborhood(1).buildings.slice(0, 160).map((b) => ({ ...b, detailLevel: 2 as const }));
    const fences = town
      .map((b) => ({ b, f: buildFraming(b as Building, { scatter: false }) }))
      .filter(({ f }) => f.features.fence)
      .map(({ b, f }) => f.members.filter((m) => m.kind === "fencePost" || m.kind === "fencePanel").map((m) => ({ b, m })));
    let pairs = 0;
    for (let i = 0; i < fences.length; i++)
      for (let j = i + 1; j < fences.length; j++) {
        const a = fences[i]![0]!.b;
        const c = fences[j]![0]!.b;
        if (Math.hypot(a.x - c.x, a.z - c.z) > 60) continue;
        pairs++;
        // Each fence stays inside its own lot, and town lots don't overlap: check the lots.
        const la = lotOf(a);
        const lc = lotOf(c);
        const box = (b: Building, l: typeof la) => {
          const co = Math.cos(b.yaw);
          const si = Math.sin(b.yaw);
          const pts = [
            [l.x0, l.z0],
            [l.x1, l.z0],
            [l.x1, l.z1],
            [l.x0, l.z1],
          ].map(([x, z]) => ({ x: b.x + x! * co + z! * si, z: b.z - x! * si + z! * co }));
          return pts;
        };
        const pa = box(a, la);
        const pc = box(c, lc);
        // Separating axis in 2-D over both rectangles' edges.
        const sep = [pa, pc].some((poly) =>
          poly.some((p, k) => {
            const q = poly[(k + 1) % 4]!;
            const ax = { x: -(q.z - p.z), z: q.x - p.x };
            const proj = (ps: typeof pa) => ps.map((v) => v.x * ax.x + v.z * ax.z);
            const A = proj(pa);
            const C = proj(pc);
            return Math.max(...A) <= Math.min(...C) + 1e-6 || Math.max(...C) <= Math.min(...A) + 1e-6;
          }),
        );
        expect(sep, `lots of houses ${a.id} and ${c.id}`).toBe(true);
      }
    expect(pairs).toBeGreaterThan(10);
  });

  test("HSE-14: a house has the same parts in the component model, the detail zone and the lab", () => {
    // The parts come from the house's own seed alone: rebuilding it, or building it from its
    // spec in another context (a worker, the lab, a replay), gives the same parts and members.
    const town = generateNeighborhood(1).buildings.slice(0, 40);
    for (const b of town) {
      const again = createHouse({ ...b }, createRng(99));
      expect(houseFeatures(again)).toEqual(houseFeatures(b));
      const a = buildFraming({ ...b, detailLevel: 2 } as Building);
      const c = buildFraming({ ...b, detailLevel: 2 } as Building);
      expect(c.members.map((m) => [m.kind, m.mass])).toEqual(a.members.map((m) => [m.kind, m.mass]));
      expect(c.connections.map((k) => k.capacity)).toEqual(a.connections.map((k) => k.capacity));
    }
    // The lab's houses draw from their own draw seed.
    const lab = labBlockSpecs({ houses: 6, cls: "standard", seed: 7 });
    const lab2 = labBlockSpecs({ houses: 6, cls: "standard", seed: 7 });
    expect(lab.map(houseFeatures)).toEqual(lab2.map(houseFeatures));
    expect(lab.every((s) => s.detailLevel === 2)).toBe(true);
    // The component model carries the same parts as the detailed house (Spec 03 v2.9).
    for (const b of town) {
      const f = buildFraming({ ...b, detailLevel: 2 } as Building, { scatter: false });
      const has = (k: string) => f.members.some((m) => m.kind === k);
      const x = b.extras!;
      expect(!!x.veneer, `veneer ${b.id}`).toBe(has("veneer"));
      expect(!!x.porch, `porch ${b.id}`).toBe(has("porchRoof"));
      expect(!!x.chimney, `chimney ${b.id}`).toBe(has("chimney"));
      expect(!!x.gutters, `gutters ${b.id}`).toBe(has("gutter"));
      expect(!!x.condenser, `condenser ${b.id}`).toBe(has("condenser"));
      expect(!!x.fence, `fence ${b.id}`).toBe(has("fencePanel"));
      // A veneer house has no vinyl siding on its walls in either model (only in the gables,
      // above the brick).
      expect(x.veneer ? b.siding.every((s) => s.cap === Infinity) : true).toBe(true);
      if (x.veneer) for (const m of f.members.filter((q) => q.kind === "siding")) expect(m.pos.y, "gable siding").toBeGreaterThan(0.3 + b.wallHeight);
    }
    // …and its parts fail in the wind and release their own debris kinds (Spec 04), at the part.
    const comp = town.find((b) => b.extras!.porch && b.extras!.chimney && b.extras!.fence && b.extras!.veneer && b.extras!.condenser) ?? town.find((b) => b.extras!.porch && b.extras!.fence)!;
    const field = new DebrisField(1);
    const heavy: Piece[] = [];
    field.heavy = { take: (p) => heavy.push(p) };
    const parts = new Set<string>();
    for (let mph = 40; mph <= 230 && comp.dod < 10; mph += 5)
      updateBuilding(comp, { x: mph * 0.44704, y: 0, z: 0.3 * mph * 0.44704 }, 0, 0.1, mph, (rec) => {
        parts.add(rec.part);
        field.spawnFrom(comp, rec);
      });
    const kinds = new Set([...field.pieces, ...heavy].map((p) => p.kind));
    for (const part of ["porch", "fence", "gutter", ...(comp.extras!.veneer ? ["veneer"] : []), ...(comp.extras!.chimney ? ["chimney"] : []), ...(comp.extras!.condenser ? ["condenser"] : [])]) {
      expect(parts.has(part), `${part} in ${[...parts].join(",")}`).toBe(true);
      for (const [k] of SPAWN_TABLE[part as keyof typeof SPAWN_TABLE]) expect(kinds.has(k), `${part} → ${k}`).toBe(true);
    }
    expect(kinds.has("porchRoof")).toBe(true);
    // Fence panels start in the yard, not on the house.
    for (const p of [...field.pieces, ...heavy].filter((q) => q.kind === "fencePanel")) {
      const dx = p.pos.x - comp.x;
      const dz = p.pos.z - comp.z;
      expect(Math.max(Math.abs(dx), Math.abs(dz))).toBeGreaterThan(Math.min(comp.width, comp.depth) / 2);
    }
    // Level 1 is today's house: none of the level 2 parts.
    const l1 = buildFraming({ ...town[0]!, detailLevel: 1 } as Building);
    expect(l1.members.some((m) => L2.has(m.kind))).toBe(false);
  });

  /** Ramp a steady wind on a bench house (mph per second) until `until` says stop; returns the
   *  failures in order. */
  const ramp = (lab: BenchHouse, dirDeg: number, from: number, to: number, perS: number, until: () => boolean) => {
    const steps = Math.round(60 / perS);
    for (let mph = from; mph <= to && !until(); mph++) {
      lab.setWind(mph, dirDeg);
      for (let i = 0; i < steps; i++) lab.step();
    }
    return lab.failures;
  };

  test("HSE-02: a truss roof fails at its heels first, each truss whole; clips hold it to a higher wind by their capacity", () => {
    const heel = (l: string) => l === "Truss toe-nails" || l === "Hurricane clips";
    // The same house (same draw, same scatter) with toe-nails, then with clips.
    const run = (cls: Building["cls"]) => {
      const b = level2House((f) => f.truss && !f.porch && !f.chimney, { cls, from: 40 });
      const lab = new BenchHouse(b);
      const f = lab.framing;
      const heels = f.connections.filter((c) => heel(c.label));
      // Net uplift on the heels against the roof-height wind: L = a·U² − D (dead load), from
      // the static solve at two winds.
      const meanHeel = (mph: number) => {
        lab.setWind(mph, 90);
        const res = solveLoadPath(f, lab.house.attachedForces(false, lab.windAtHeight(b.roofHeight), 0), lab.intact, undefined, true);
        const U = Math.hypot(lab.windAtHeight(b.roofHeight).x, lab.windAtHeight(b.roofHeight).z);
        return { U, L: heels.reduce((a, c) => a + res.loads[c.id]!, 0) / heels.length };
      };
      const p1 = meanHeel(80);
      const p2 = meanHeel(140);
      const a = (p2.L - p1.L) / (p2.U ** 2 - p1.U ** 2);
      const U0sq = (a * p1.U ** 2 - p1.L) / a;
      const fails = ramp(lab, 90, 60, 260, 4, () => lab.failures.some((x) => heel(x.label)));
      const first = fails.find((x) => heel(x.label))!;
      expect(first, cls).toBeDefined();
      // Nothing else of the roof framing went first; the truss is one member.
      expect(fails.filter((x) => x.time < first.time && /Truss|rafter|Ceiling/i.test(x.label))).toEqual([]);
      const truss = f.members[f.connections[first.con]!.from]!;
      expect(truss.kind).toBe("rafterPair");
      expect(truss.shapes.length).toBeGreaterThanOrEqual(7); // two top chords, bottom chord, four webs
      const Uf = (first.mph * 0.44704) ;
      const out = { net: Uf ** 2 - U0sq, cap: heels.reduce((s2, c) => s2 + c.capacity, 0) / heels.length, mph: first.mph };
      lab.dispose();
      return out;
    };
    const toe = run("standard");
    const clip = run("strong");
    expect(clip.mph).toBeGreaterThan(toe.mph);
    // Net uplift at failure (∝ U² less the dead load's share) in the ratio of the capacities.
    expect((clip.net / toe.net) / (clip.cap / toe.cap)).toBeGreaterThan(0.9);
    expect((clip.net / toe.net) / (clip.cap / toe.cap)).toBeLessThan(1.1);
  }, 120_000);

  test("HSE-03: in a wind toward the front, the porch roof (pushed from under, like an overhang) lifts before the main roof", () => {
    const b = level2House((f) => !!f.porch && !f.chimney, { from: 70 });
    const lab = new BenchHouse(b);
    const f = lab.framing;
    const porch = f.members.find((m) => m.kind === "porchRoof")!;
    // Underside pressure: the front wall's coefficient; on top, the roof's suction.
    lab.setWind(80, 270);
    const forces = lab.house.attachedForces(false, lab.windAtHeight(b.roofHeight), 0);
    const qh = 0.5 * AIR_DENSITY * Math.hypot(lab.windAtHeight(b.roofHeight).x, lab.windAtHeight(b.roofHeight).z) ** 2;
    const lift = forces[porch.id]!.y + porch.mass * GRAVITY;
    expect(lift / (qh * porch.area * porch.normal.y)).toBeCloseTo(0.8 + 0.9 * lab.sw.roofFactor, 1);
    const roofGone = () => f.members.some((m) => m.kind === "rafterPair" && !lab.isAttached(m.id));
    ramp(lab, 270, 60, 220, 4, () => !lab.isAttached(porch.id) || roofGone());
    expect(lab.isAttached(porch.id)).toBe(false);
    expect(roofGone()).toBe(false);
    lab.dispose();
  }, 120_000);

  test("HSE-04: a chimney cracks in flexure at the roof line at the wind its masonry gives; the stack comes down in heavy courses", () => {
    const b = level2House((f) => f.chimney && !f.porch, { from: 20 });
    const ref = buildFraming(b, { scatter: false });
    const courses = ref.members.filter((m) => m.kind === "chimney" && m.area > 0);
    const joint = ref.connections.find((c) => c.from === courses[0]!.id)!;
    // Analytic: hollow section, the weaker modulus, cracking moment with the dead load, over the
    // resultant's arm (half the masonry above the roof line).
    const [sx, sz] = CHIMNEY.size;
    const t = CHIMNEY.wall;
    const S = Math.min((sz * sx ** 3 - (sz - 2 * t) * (sx - 2 * t) ** 3) / (6 * sx), (sx * sz ** 3 - (sx - 2 * t) * (sz - 2 * t) ** 3) / (6 * sz));
    const A = sx * sz - (sx - 2 * t) * (sz - 2 * t);
    const h = CHIMNEY.aboveRidge;
    const cap = ((CHIMNEY.flexPa + (CHIMNEY.perM * h * GRAVITY) / A) * S) / (h / 2);
    expect(joint.capacity).toBeCloseTo(cap, 6);
    // Wind along the ridge (x): drag C_D on the face it sees.
    const Upred = Math.sqrt(cap / (0.5 * AIR_DENSITY * CHIMNEY.cd * h * sz));
    const sw = new StructureWorld();
    const house = sw.addHouse(b);
    const at = (U: number) => {
      const w = { x: U, y: 0, z: 0 };
      const forces = house.attachedForces(false, { x: 0, y: 0, z: 0 }, 0, () => w);
      const res = solveLoadPath(house.framing, forces, house.intact, undefined, true);
      const c = house.framing.connections.find((k) => k.from === courses[0]!.id)!;
      return res.loads[c.id]! / joint.capacity;
    };
    expect(at(0.9 * Upred)).toBeLessThan(1);
    expect(at(1.1 * Upred)).toBeGreaterThan(1);
    sw.dispose();
    // A chimney standing alone once the house is gone: a cantilever from the hearth. It cracks
    // at its base at the wind its masonry gives (±10%) and comes down as heavy pieces.
    const stack = ref.members.find((m) => m.kind === "chimney" && m.area === 0)!;
    const H = stack.shapes[0]!.size[1] + h;
    const capBase = ((CHIMNEY.flexPa + (CHIMNEY.perM * H * GRAVITY) / A) * S) / (H / 2);
    const Ubase = Math.sqrt(capBase / (0.5 * AIR_DENSITY * CHIMNEY.cd * H * sz));
    const standing = (U: number) => {
      const w2 = new StructureWorld();
      const removed = ref.members.map((m) => m.kind !== "chimney");
      const hs = w2.addHouse(b, removed);
      const wind: WindSource = { at: () => ({ x: U, y: 0, z: 0 }), deficit: () => 0 };
      for (let i = 0; i < 240; i++) w2.step(wind);
      const down = ref.members.filter((m) => m.kind === "chimney").every((m) => !hs.isAttached(m.id));
      const heavy = ref.members.filter((m) => m.kind === "chimney").every((m) => m.mass > 40 && !hs.light.has(m.id));
      w2.dispose();
      return { down, heavy };
    };
    // (The masonry's own scatter in the house's draw: compare against this house's capacity.)
    const k = buildFraming(b).connections.find((c) => c.from === stack.id)!.capacity / capBase;
    expect(standing(0.9 * Ubase * Math.sqrt(k)).down).toBe(false);
    const fell = standing(1.1 * Ubase * Math.sqrt(k));
    expect(fell.down).toBe(true);
    expect(fell.heavy).toBe(true);
  }, 120_000);

  test("HSE-05: veneer ties fail by their capacity; the veneer falls away and exposes the sheathing", () => {
    const b = level2House((f) => f.veneer && !f.porch, { from: 90 });
    const lab = new BenchHouse(b);
    const f = lab.framing;
    // Ties: one per 0.25 m², each at the tie value (times the house's draw).
    const ref = buildFraming(b, { scatter: false });
    for (const c of ref.connections.filter((k) => k.label === "Veneer ties")) {
      const m = ref.members[c.from]!;
      expect(c.capacity).toBeCloseTo(Math.max(1, Math.round(m.area / VENEER.tieArea)) * VENEER.tieN, 6);
    }
    // The leeward wall (face 3, −Z, in a wind toward −Z) feels suction; the veneer carries it,
    // not the sheathing behind.
    lab.setWind(70, 90);
    const w10 = lab.windAtHeight(b.roofHeight);
    const sheathLoad = (panel: number) =>
      f.members.filter((m) => m.kind === "wallSheet" && m.panel === panel).reduce((a, m) => {
        const F = lab.house.attachedForces(true, w10, 0)[m.id]!;
        return a + Math.hypot(F.x, F.z);
      }, 0);
    const v = f.members.find((m) => m.kind === "veneer" && m.face === 3)!;
    expect(sheathLoad(v.panel!)).toBe(0);
    // Static check: the tie load equals the veneer's suction.
    const forces = lab.house.attachedForces(false, w10, 0);
    const res = solveLoadPath(f, forces, lab.intact, undefined, true);
    const tie = f.connections.find((k) => k.from === v.id && k.label === "Veneer ties")!;
    expect(res.loads[tie.id]).toBeCloseTo(Math.hypot(forces[v.id]!.x, forces[v.id]!.y, forces[v.id]!.z), 3);
    // Ties gone (as a failure at their capacity would leave them): the panel falls away.
    const before = lab.memberPose(v.id).pos;
    lab.house.tearOff(v.id);
    for (let i = 0; i < 240; i++) lab.step();
    const after = lab.memberPose(v.id).pos;
    const out = (after.z - before.z) * -1; // face 3 is −Z
    expect(out > 0.3 || after.y < before.y - 0.5).toBe(true);
    expect(sheathLoad(v.panel!)).toBeGreaterThan(0);
    lab.dispose();
  }, 120_000);
});
