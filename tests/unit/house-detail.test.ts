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
import { bodyPlates, rigidAero } from "../../src/core/structure/aero";
import { AIR_DENSITY, GRAVITY } from "../../src/config/atmosphere";
import { solveLoadPath } from "../../src/core/structure/loadpath";
import { BenchHouse } from "../harness/benchHouse";
import { DebrisField } from "../../src/core/debris/field";
import { updateBuilding } from "../../src/core/damage/building";
import type { Piece } from "../../src/core/debris/piece";
import { SPAWN_TABLE } from "../../src/config/debris";
import { memberOverlaps, solidOf } from "../geometry";
import { CONTENTS } from "../../src/config/structure";
import { houseContents, livingContentsMass, rooms } from "../../src/core/structure/contents";
import { CONTENT_KINDS } from "../../src/core/structure/level2";
import { floorPlan, qmul, qrot } from "../../src/core/structure/framing";
import { surveyDetail } from "../../src/core/structure/survey";
import { baseState } from "../helpers";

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

describe("Spec 14 — house detail level 2: contents (slice B)", () => {
  beforeAll(async () => {
    await initRapier();
  });

  /** Floor area of the living space: the footprint less the garage (m²). */
  const livingArea = (b: Pick<Building, "width" | "depth" | "hasGarage">) => {
    const garage = rooms(b).find((r) => r.name === "garage");
    const g = garage ? (garage.rects[0]!.x1 - garage.rects[0]!.x0 + 0.2) * (garage.rects[0]!.z1 - garage.rects[0]!.z0 + 0.2) : 0;
    return b.width * b.depth - g;
  };
  const isContent = (m: Member) => CONTENT_KINDS.has(m.kind);

  test("HSE-06: contents per house fall within 30–50 kg/m² of floor area (garage left out) across seeds", () => {
    const rng = createRng(21);
    const pas: number[] = [];
    for (let i = 0; i < 400; i++) {
      const spec = randomHouseSpec(i, rng, 0, 0, 0);
      const pa = livingContentsMass(houseContents(spec)) / livingArea(spec);
      pas.push(pa);
      expect(pa, `house ${i}`).toBeGreaterThanOrEqual(30);
      expect(pa, `house ${i}`).toBeLessThanOrEqual(50);
    }
    // Near Issen's mean (48) and ASCE 7's sustained value (29): in the middle of the band.
    const mean = pas.reduce((a, x) => a + x, 0) / pas.length;
    expect(mean).toBeGreaterThan(35);
    expect(mean).toBeLessThan(45);
  });

  test("HSE-14: a detailed house holds its whole inventory (every item placed), the same in every build", () => {
    const houses = [
      level2House(ALL),
      level2House(ALL, { hasGarage: false }),
      ...labBlockSpecs({ houses: 4, cls: "standard", seed: 5 }).map((s) => createHouse(s, createRng(s.drawSeed!))),
      ...generateNeighborhood(2).buildings.slice(0, 30).map((b) => ({ ...b, detailLevel: 2 as const })),
    ];
    for (const b of houses) {
      const inv = houseContents(b);
      const f = buildFraming(b, { scatter: false });
      const placed = f.members.filter(isContent);
      expect(placed.length, `house ${b.id}`).toBe(inv.length);
      const byKind = (xs: { kind: string; mass: number }[]) => {
        const out: Record<string, number> = {};
        for (const x of xs) out[x.kind] = (out[x.kind] ?? 0) + x.mass;
        return out;
      };
      const a = byKind(inv);
      const c = byKind(placed);
      for (const k of Object.keys(a)) expect(c[k], `${k} in house ${b.id}`).toBeCloseTo(a[k]!, 6);
      // A rebuild gives the same contents in the same places.
      const again = buildFraming(b, { scatter: false }).members.filter(isContent);
      expect(again.map((m) => [m.pos.x, m.pos.y, m.pos.z, m.mass])).toEqual(placed.map((m) => [m.pos.x, m.pos.y, m.pos.z, m.mass]));
      // Inside the house, on the floor or on what holds them, overlapping nothing.
      for (const m of placed) {
        expect(Math.abs(m.pos.x), m.content!.item).toBeLessThan(b.width / 2);
        expect(Math.abs(m.pos.z), m.content!.item).toBeLessThan(b.depth / 2);
      }
      const bad = memberOverlaps(f.members, isContent, 0.002);
      expect(bad.map((o) => `${o.a.content?.item ?? o.a.kind}#${o.a.id} × ${o.b.content?.item ?? o.b.kind}#${o.b.id} ${o.depth.toFixed(3)} m`), `house ${b.id}`).toEqual([]);
    }
  });

  test("HSE-07: a loose item feels the same drag as in place, C_D·q·A_i along each of its axes (it can be blown off the slab)", () => {
    const b = level2House((f) => !f.porch, { from: 30 });
    const f = buildFraming(b);
    const v = 60;
    for (const m of f.members.filter((x) => x.content && !(x.plate ?? 0) && !(x.area > 0)).slice(0, 12)) {
      const plates = bodyPlates(f.members, [m.id], f.members.map(() => null));
      expect(plates.length, m.content!.item).toBe(3);
      for (let i = 0; i < 3; i++) {
        // Wind along the item's own axis i.
        const axis = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }][i]!;
        const w = qrot(m.q, axis);
        const st = { t: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1] as [number, number, number, number], com: m.pos, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 } };
        const { force } = rigidAero(st, plates, () => ({ x: w.x * v, y: w.y * v, z: w.z * v }), null, plates.map(() => ({ x: 0, y: 0, z: 0 })));
        const along = force.x * w.x + force.y * w.y + force.z * w.z;
        const want = 0.5 * AIR_DENSITY * CONTENTS.cd * m.content!.dragArea[i]! * v * v;
        expect(along / want, `${m.content!.item} axis ${i}`).toBeCloseTo(1, 2);
      }
    }
  });

  test("HSE-07: a free item's friction holds against its drag, which grows with the exterior wall gone; anchored items hang on their wall", () => {
    const b = level2House((f) => !f.porch, { from: 30 });
    const lab = new BenchHouse(b);
    const f = lab.framing;
    const sofa = f.members.find((m) => m.content?.item === "Sofa")!;
    const rest = f.connections.find((c) => c.from === sofa.id)!;
    expect(rest.to).toBe(-1);
    expect(rest.capacity).toBeCloseTo(CONTENTS.mu.fabric * sofa.mass * GRAVITY, 3);
    // House intact: no wind reaches the contents. (The wind blows square onto the sofa's back,
    // in world axes: the house is turned a little.)
    const U = 50;
    const w = qrot(qmul([0, Math.sin(b.yaw / 2), 0, Math.cos(b.yaw / 2)], sofa.q), { x: 0, y: 0, z: U });
    expect(Math.hypot(lab.house.attachedForces(false, w, 0)[sofa.id]!.x, lab.house.attachedForces(false, w, 0)[sofa.id]!.z)).toBe(0);
    // Every exterior wall's sheathing gone: drag C_D·q·A on the face the wind meets.
    for (const m of f.members) if (m.kind === "wallSheet") lab.house.tearOff(m.id);
    const F = lab.house.attachedForces(false, w, 0)[sofa.id]!;
    const A = sofa.content!.dragArea[2];
    expect(Math.hypot(F.x, F.z)).toBeCloseTo(0.5 * AIR_DENSITY * U * U * CONTENTS.cd * A, 3);
    expect(F.y).toBeCloseTo(-sofa.mass * GRAVITY, 6);
    // The resting connection takes the drag: it slides when the drag beats μ·m·g.
    const res = solveLoadPath(f, lab.house.attachedForces(false, w, 0), lab.intact, undefined, true);
    expect(res.loads[rest.id]! / rest.capacity).toBeCloseTo(Math.hypot(F.x, F.z) / (CONTENTS.mu.fabric * sofa.mass * GRAVITY), 6);
    // Anchored items hang on the wall behind them (they leave with it) by their screws.
    for (const name of ["Base cabinet", "Upper cabinet", "Vanity", "Bathtub"]) {
      const m = f.members.find((k) => k.content?.item === name)!;
      const cons = f.connections.filter((c) => c.from === m.id);
      expect(cons.length, name).toBe(1);
      expect(["wallFrame", "partition"], name).toContain(f.members[cons[0]!.to]!.kind);
    }
    lab.dispose();
  }, 120_000);

  test("HSE-07: in a rising wind, contents leave only when their own hold fails or what holds them goes", () => {
    const b = level2House((f) => !f.porch && !f.chimney, { from: 40 });
    const lab = new BenchHouse(b);
    const f = lab.framing;
    const items = f.members.filter(isContent);
    const left = new Map<number, number>();
    for (let mph = 60; mph <= 190; mph += 2) {
      lab.setWind(mph, 30);
      for (let k = 0; k < 20; k++) lab.step();
      for (const m of items) if (!left.has(m.id) && !lab.isAttached(m.id)) left.set(m.id, lab.time);
    }
    expect(left.size).toBeGreaterThan(items.length / 2);
    const failed = new Set(lab.failures.map((x) => x.con));
    for (const [id] of left) {
      const cons = f.supportsOf[id]!.map((c) => f.connections[c]!);
      // Its own connection broke (at its capacity), or the member it hung on left first.
      const own = cons.some((c) => failed.has(c.id));
      const carried = cons.some((c) => c.to >= 0 && !lab.isAttached(c.to));
      expect(own || carried, f.members[id]!.content!.item).toBe(true);
    }
    for (const x of lab.failures) if (items.some((m) => f.connections[x.con]?.from === m.id) && Number.isFinite(x.load)) expect(x.load).toBeGreaterThanOrEqual(x.capacity * (1 - 1e-6));
    lab.dispose();
  }, 300_000);

  test("HSE-08: the small interior room shelters its contents while it stands; a slab with contents on it isn't swept clean", () => {
    const b = level2House((f) => !f.porch, { from: 30 });
    const lab = new BenchHouse(b);
    const f = lab.framing;
    const plan = floorPlan(b);
    // Three quarters of the exterior gone (DOD 7 at most) at DOD 7's upper wind, 153 mph.
    const sheets = f.members.filter((m) => m.kind === "wallSheet");
    for (const m of sheets.slice(0, Math.ceil(sheets.length * 0.75))) lab.house.tearOff(m.id);
    const U = 153 * 0.44704;
    const core = f.members.filter((m) => isContent(m) && m.content!.core);
    expect(core.length).toBeGreaterThan(3);
    for (const dir of [0, 90, 180, 270]) {
      const a = (dir * Math.PI) / 180;
      const res = solveLoadPath(f, lab.house.attachedForces(false, { x: U * Math.cos(a), y: 0, z: U * Math.sin(a) }, 0), lab.intact, undefined, true);
      for (const m of core)
        for (const c of f.supportsOf[m.id]!) expect(res.loads[c]! / f.connections[c]!.capacity, `${m.content!.item} at ${dir}°`).toBeLessThan(1);
    }
    // With the bathroom's walls down too, the wind reaches them.
    for (const m of f.members) if (m.kind === "partition" && plan[m.wall!]?.core) lab.house.tearOff(m.id);
    const after = lab.house.attachedForces(false, { x: U, y: 0, z: 0 }, 0);
    expect(core.some((m) => Math.hypot(after[m.id]!.x, after[m.id]!.z) > 0)).toBe(true);
    lab.dispose();
    // DOD 10 needs the slab bare: one item left on it keeps the survey at 9.
    const g = buildFraming(b, { scatter: false });
    const att = g.members.map(() => false);
    const keep = g.members.find((m) => m.content?.item === "Bathtub")!;
    att[keep.id] = true;
    expect(surveyDetail(b, g, att, g.connections.map(() => true), (id) => (att[id] ? g.members[id]!.pos : null))).toBe(9);
  }, 120_000);

  test("HSE-11: a town house releases its inventory as contents debris, boxes open and storage spills into fines on landing, and the mass ledger balances", () => {
    const b = level2House(() => true, { from: 50 });
    const inv = houseContents(b);
    const field = new DebrisField(3, 20000);
    const heavy: Piece[] = [];
    field.heavy = { take: (p) => heavy.push(p) };
    // Ramp the component house to a swept slab (as HSE-14's component check does).
    let t = 0;
    for (let mph = 40; mph <= 260 && b.dod < 10; mph += 1) updateBuilding(b, { x: mph * 0.44704, y: 0, z: 0 }, 0, 0.1, (t += 0.1), (rec) => field.spawnFrom(b, rec, t));
    expect(b.dod).toBe(10);
    // (Swept pieces stay in the list, hidden: the field isn't stepped, so nothing has left.)
    // (Heavy pieces stay in the field's list too, as rigid ones.)
    const all = () => [...field.pieces, ...field.settled];
    const massOf = (k: string, ps = all()) => ps.filter((p) => p.kind === k).reduce((a, p) => a + p.def.mass * p.represents, 0);
    for (const k of ["cabinet", "appliance", "furniture", "mattress", "fixture", "contentBox"]) {
      const want = inv.filter((x) => x.kind === k).reduce((a, x) => a + x.mass, 0);
      if (want === 0) continue;
      const got = massOf(k) + (k === "contentBox" ? massOf("fines") : 0);
      expect(got, k).toBeGreaterThanOrEqual(want * 0.8);
      expect(got, k).toBeLessThanOrEqual(want * 1.2);
    }
    // Boxes launched high come down hard and open into fines; the mass carries over.
    const before = field.massSpawned;
    const box = field.launch("contentBox", { x: 0, y: 12, z: 0 }, { x: 8, y: 0, z: 0 }, [0, 0, 0, 1], t, 4);
    const boxMass = box.def.mass * box.represents;
    const calm = baseState({ vMax: 0, updraftMax: 0, velocity: { x: 0, z: 0 }, center: { x: 5000, z: 0 } });
    for (let i = 0; i < 60 * 5; i++) field.step(1 / 60, calm, "open", i % 2 === 0, t + i / 60);
    expect(field.massSpawned - before).toBeCloseTo(boxMass, 6);
    expect(all().some((p) => p === box)).toBe(true);
    expect(box.kind).toBe("fines");
    expect(box.def.mass * box.represents).toBeCloseTo(boxMass, 6);
    // A storage piece that lands hard keeps its frame and spills its goods as fines beside it
    // (Spec 14 v1.4); no new mass.
    const chest = field.launch("furniture", { x: 0, y: 12, z: 0 }, { x: 8, y: 0, z: 0 }, [0, 0, 0, 1], t, 2);
    chest.goods = 20;
    const chestMass = chest.def.mass * chest.represents;
    const spawned = field.massSpawned;
    const n0 = all().filter((p) => p.kind === "fines").length;
    for (let i = 0; i < 60 * 5; i++) field.step(1 / 60, calm, "open", i % 2 === 0, t + 5 + i / 60);
    expect(chest.goods).toBe(0);
    expect(chest.def.mass * chest.represents).toBeCloseTo(chestMass - 40, 6);
    const spilt = all().filter((p) => p.kind === "fines").slice(n0);
    expect(spilt.reduce((a, p) => a + p.def.mass * p.represents, 0)).toBeCloseTo(40, 6);
    expect(field.massSpawned).toBeCloseTo(spawned, 6);
    // The ledger: everything spawned is on the map, swept, skipped, lofted or off the map.
    const onMap = [...field.settled.filter((p) => !p.hidden), ...field.pieces].reduce((a, p) => a + p.def.mass * p.represents, 0);
    const ledger = onMap + field.massLofted + field.massSkipped + field.massSwept + field.massLeftMap;
    expect(Math.abs(ledger / field.massSpawned - 1)).toBeLessThan(0.01);
  }, 120_000);
});
