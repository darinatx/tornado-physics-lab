import { describe, expect, test } from "vitest";
import { runPassThrough } from "../harness/runPassthrough";
import { membersAt, onSolid, PassThroughMonitor } from "../../src/sim/passThrough";
import { hanging, known, SanityMonitor } from "../harness/sanity";
import type { Mover } from "../harness/sanity";
import { VEHICLES } from "../../src/config/vehicles";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import { CELL } from "../../src/core/blocks/types";
import type { BlockBuilding } from "../../src/core/blocks/types";
import { createRng } from "../../src/core/math/rng";
import type { Piece } from "../../src/core/debris/piece";
import { touchesVehicle } from "../../src/core/impact/contact";
import type { Building } from "../../src/core/damage/types";
import { buildFraming, qconj, qrot } from "../../src/core/structure/framing";
import type { Sim } from "../../src/sim/loop";
import { exactHouse } from "../houseHelpers";

/**
 * Pass-through check (Spec 10): a short, deterministic tornado pass through the town center,
 * every debris piece judged at every debris step against standing walls, roofs and slabs. Fast
 * (~3 s): 6 s of sim, at most 1,000 pieces. For details on a failure, run
 * `npm run check:passthrough` (add `--detail` for the detail zone, `--full` for a longer pass).
 */
describe("Spec 10 — debris never passes through houses or foundations", () => {
  test("IMP-01, IMP-15, IMP-16: no debris goes through a standing wall or roof, into a slab, or below the ground", async () => {
    const r = await runPassThrough();
    const s = r.monitor.summary(1);
    const lines = s.examples.map((v) => `${v.source} "${v.label}" ${v.kind} of house #${v.house} at t=${v.time.toFixed(2)} s (${v.detail})`);
    expect(r.peakPieces).toBeGreaterThan(200); // the pass did make debris
    expect(s.pieces, lines.join("\n")).toEqual({});
    // SIM-18: nor anything impossible.
    expect(r.alarms).toEqual([]);
  }, 60000);

  test("TOWN-17: the check sees what goes through homes and typed buildings of tiles that join while it watches, at any angle", () => {
    const [homes, typed]: [Building[], BlockBuilding[]] = [[], []];
    const m = new PassThroughMonitor(homes, typed);
    m.observe(0, []);
    // They join later, far from what was there first.
    [0, Math.PI / 6, Math.PI / 4, Math.PI / 2, 2.39].forEach((yaw, k) => {
      homes.push(Object.assign(exactHouse({}, yaw), { id: k, x: 100 * k + 120, z: 300 }));
      typed.push(createBlockBuilding({ ...randomBlockSpec("lowRise", 50 + k, createRng(k + 1), 100 * k + 120, 420, yaw) }));
    });
    const all = [...homes, ...typed];
    const at = (b: Building | BlockBuilding, z: number) => ({ x: b.x + z * Math.sin(b.yaw), y: 2, z: b.z + z * Math.cos(b.yaw) });
    const see = (t: number, z: (b: Building | BlockBuilding) => number) => m.observe(t, all.map((b) => ({ key: `${b.id}`, source: "debris", label: "Stud", pos: at(b, z(b)) })));
    see(1, (b) => -b.depth / 2 - 4);
    see(1.01, (b) => -b.depth / 2 - 1);
    expect(m.violations).toEqual([]);
    see(1.02, () => 0);
    expect(new Set(m.violations.map((v) => v.house))).toEqual(new Set(all.map((b) => b.id)));
  });

  test("SIM-18: a building holds a piece up only by a part that stands", () => {
    const house = exactHouse();
    const home = createBlockBuilding({ ...randomBlockSpec("singleWide", 1, createRng(1), 60, 0, 0) });
    const panel = (x: number, y: number): Piece => ({ pos: { x, y, z: 0 }, q: [0, 0, 0, 1], def: { label: "Wall panel", dims: [2.4, 1.2, 0.15], mass: 150 }, resting: true, represents: 1 }) as unknown as Piece;
    const up = (p: Piece, o: object = {}) => hanging({ world: { buildings: [house], blocks: [home] }, debris: { settled: [Object.assign(p, o)], pieces: [] } } as unknown as Sim).up.length;
    // On the home's roof, on its floor, on the slab of the house; and in the air beside each.
    const roof = home.height + home.rise + 0.05;
    expect([up(panel(60, roof)), up(panel(60, home.floorY + 0.08)), up(panel(house.x, 0.4))]).toEqual([0, 0, 0]);
    expect([up(panel(60 + home.width / 2 + 3, 2)), up(panel(house.x + house.width / 2 + 3, 2))]).toEqual([1, 1]);
    // Its roof gone, what was on it hangs; so does all that was on it once it has rolled away.
    home.cellState.fill(CELL.roof | CELL.deck);
    expect([up(panel(60, roof)), up(panel(60, home.floorY + 0.08))]).toEqual([1, 0]);
    home.rolledAt = 1;
    expect(up(panel(60, home.floorY + 0.08))).toBe(1);
    // A light piece, which stands for several, isn't a heavy one.
    expect(up(panel(60, 3), { represents: 4 })).toBe(0);
  });

  test("SIM-18: the alarm goes off for each impossible value, stays quiet otherwise, and changes nothing in the run", async () => {
    const at = { x: 0, y: 1, z: 0 };
    const mover = (o: Partial<Mover> = {}): Mover => ({ label: "Sedan", mass: 1500, at, speed: 10, vehicle: true, ...o });
    const hit = (vn: number, o: object = {}) => ({ house: 7, plane: 0, point: { x: 0.4, y: 1, z: 0 }, mass: 1500, vn, dims: [4.8, 1.8, 1.45] as [number, number, number], family: "compact" as const, label: "Sedan", ...o });
    const box = (id: number, x: number) => ({ id, pos: { x, y: 0.7, z: 0 }, q: [0, 0, 0, 1] as const, half: { x: 2.4, y: 0.7, z: 0.9 } });
    const said = (f: (m: SanityMonitor) => void) => {
      const m = new SanityMonitor(() => null as unknown as Sim);
      f(m);
      return m.report().join("; ");
    };
    // The hit that went unnoticed: a car in its garage, "hitting" its wall at 359 m/s while it hardly moved.
    expect(said((m) => m.hit(hit(359.5), [mover({ speed: 0.4 })], 119.3))).toMatch(/hits building 7 at 360 m\/s at 119.30 s; .*itself moving at 0.4/);
    expect(said((m) => m.hit(hit(30), [mover({ speed: 3 })], 1))).toMatch(/itself moving at 3.0/);
    expect(said((m) => m.hit(hit(22), [mover()], 1))).toBe("");
    // Judged by the one that hit: the same mass and there, not another.
    expect(said((m) => m.hit(hit(22), [mover({ speed: 0, at: { x: 9, y: 1, z: 0 } }), mover({ speed: 0, mass: 1400 }), mover()], 1))).toBe("");
    // Any other heavy piece's too; of two alike, the faster may have been the one.
    const still = mover({ vehicle: false, speed: 0 });
    expect(said((m) => m.hit(hit(60), [still], 1))).toMatch(/at 60 m\/s at 1.00 s, itself moving at 0.0/);
    expect(said((m) => m.hit(hit(4), [still], 1))).toBe("");
    expect(said((m) => m.hit(hit(22), [still, mover({ vehicle: false, at: { x: 1, y: 1, z: 0 } }), still], 1))).toBe("");
    // One just broken off this house and pushed out of a part it was still in: said, and known (BL-157). Not when harder, off another house, or later.
    const off = (vn: number, from?: number) => said((m) => m.hit(hit(vn), [mover({ vehicle: false, speed: 0.8, ...(from === undefined ? {} : { from }) })], 1));
    expect(off(7, 7)).toMatch(/itself moving at 0.8, just broken off it$/);
    expect(known(off(7, 7))).toBe(true);
    for (const text of [off(12, 7), off(7, 8), off(7)]) {
      expect(text).toMatch(/itself moving at 0.8$/);
      expect(known(text)).toBe(false);
    }
    expect(said((q) => q.hit(hit(230), [mover({ vehicle: false, speed: 120 })], 1))).toMatch(/at 230 m\/s/);
    expect(said((q) => q.hit(hit(230), [], 1))).toMatch(/at 230 m\/s/);
    expect(said((q) => q.speed("Roof section", 1e5, at, 2))).toMatch(/Roof section at 100000 m\/s/);
    expect(said((q) => q.speed("Roof section", NaN, at, 2))).toMatch(/isn't a number/);
    expect(said((q) => q.speed("Siding strip", 122, at, 2))).toBe("");
    // The detail engine's (BL-102): a tree that hit a house at 35,113 m/s, and one set 7.9 m aside in one step with no speed to show for it.
    expect(said((q) => q.hit(hit(35113, { label: "detail tree" }), [], 1))).toMatch(/detail tree hits building 7 at 35113 m\/s/);
    expect(said((q) => q.jump("detail tree", at, { x: 7.9, y: 1, z: 0 }, 1 / 60, 52.6))).toMatch(/moves 7.9 m in one step at 52.60 s/);
    expect(said((q) => q.jump("detail tree", at, { x: 1.5, y: 1, z: 0 }, 1 / 60, 1))).toBe("");
    // A long body is hit at its parts, not only near its middle.
    expect(said((m) => m.hit(hit(30), [mover({ speed: 3, at: { x: 7, y: 1, z: 0 }, reach: 9 })], 1))).toMatch(/itself moving at 3.0/);
    const car = VEHICLES.sedan;
    expect(said((q) => q.vehicles(box(1, 0), box(2, 4), car, car))).toMatch(/vehicles 1 and 2/);
    expect(said((q) => q.vehicles(box(1, 0), box(2, 4.7), car, car))).toBe("");
    // One on end in front of the other: its nose in the air under the other's bumper, then 0.4 m up into it.
    const onEnd = (y: number) => ({ ...box(2, 2.45), pos: { x: 2.45, y, z: 0 }, q: [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const });
    const whole = { pos: { x: 0, y: 0.7, z: 0 }, q: [0, 0, 0, 1], def: { dims: [4.8, 1.8, 1.4] } } as unknown as Piece;
    expect(touchesVehicle(whole, onEnd(-2.02), -0.25)).toBe(true);
    expect(said((q) => q.vehicles(box(1, 0), onEnd(-2.02), car, car))).toBe("");
    expect(said((q) => q.vehicles(box(1, 0), onEnd(-1.62), car, car))).toMatch(/vehicles 1 and 2/);
    expect(said((q) => q.hangs([{ label: "Roof section", up: 3 }], 5000))).toMatch(/hangs 3.0 m up/);
    expect(said((q) => q.hangs([{ label: "a", up: 0.5 }, { label: "b", up: 0.5 }], 5000))).toBe("");
    expect(said((q) => q.hangs(Array.from({ length: 9 }, () => ({ label: "a", up: 0.5 })), 5000))).toMatch(/9 of 5000/);
    // The same run with it and without.
    const state = async (alarm: boolean) => {
      const { sim } = await runPassThrough({ seconds: 3, alarm });
      return [sim.time, sim.world.buildings.map((b) => b.dod), sim.debris.pieces.map((p) => [p.pos.x, p.pos.y, p.pos.z])];
    };
    expect(await state(true)).toEqual(await state(false));
  }, 60000);

  test("the checker itself: flags real pass-through, not entries through openings or resting pieces", () => {
    const b = { ...exactHouse(), id: 1, x: 0, z: 0, yaw: 0 }; // 14 × 11 m, walls 3 m, on a 0.3 m slab
    const run = (path: { x: number; y: number; z: number }[], prep?: () => void) => {
      const house = { ...b, panels: b.panels.map((p) => ({ ...p })), panes: b.panes.map((p) => ({ ...p })) };
      prep?.call(null);
      const m = new PassThroughMonitor([house]);
      path.forEach((pos, i) => m.observe(i / 60, [{ key: "a", source: "debris", label: "test", pos }]));
      return { m, house };
    };
    // Straight through the +X end wall at mid height: flagged going in.
    expect(run([{ x: 9, y: 1.5, z: 0 }, { x: 5, y: 1.5, z: 0 }]).m.violations.map((v) => v.kind)).toEqual(["through wall"]);
    // Through the whole house in one step: in and out.
    expect(run([{ x: 9, y: 1.5, z: 0 }, { x: -9, y: 1.5, z: 0 }]).m.violations.map((v) => v.kind).sort()).toEqual(["out through wall", "through wall"]);
    // A house shifted 2 m −X off its slab, every wall down: a piece sliding in low from −X over
    // the bare ground beside the slab isn't coming up through a floor; over the slab it would be.
    {
      const house = { ...b, shift: { x: -2, z: 0 }, panels: b.panels.map((p) => ({ ...p, failed: {} as never })) };
      const slide = (x0: number, x1: number) => {
        const m = new PassThroughMonitor([house]);
        m.observe(0, [{ key: "a", source: "debris", label: "t", pos: { x: x0, y: 0.05, z: 0 } }]);
        m.observe(1 / 60, [{ key: "a", source: "debris", label: "t", pos: { x: x1, y: 0.35, z: 0 } }]);
        return m.violations.map((v) => v.kind);
      };
      // The shifted house spans x −9…5; the slab x −7.3…7.3. Bare ground under the house: x < −7.3.
      expect(slide(-9.5, -8)).toEqual([]);
      expect(slide(-5.2, -4.8)).toContain("inside slab");
      // Rising past the slab's top edge within the 2 cm every look allows (a tree's tip, swinging up):
      // not a crossing. 10 cm into the slab, it is.
      expect(slide(-7.31, -7.28)).toEqual([]);
      expect(slide(-7.31, -6.6)).toContain("through wall");
    }
    // A house that shifts 2 m +X between two looks: a piece beside its +X wall carried with it
    // didn't cross the wall; one the house moved over (left where it was) did.
    {
      const shiftBy = (to: number) => {
        const house = { ...b, shift: null as { x: number; z: number } | null };
        const m = new PassThroughMonitor([house]);
        m.observe(0, [{ key: "a", source: "debris", label: "t", pos: { x: 7.5, y: 1.5, z: 0 } }]);
        house.shift = { x: 2, z: 0 };
        m.observe(1 / 60, [{ key: "a", source: "debris", label: "t", pos: { x: to, y: 1.5, z: 0 } }]);
        return m.violations.map((v) => v.kind);
      };
      expect(shiftBy(9.5)).toEqual([]);
      expect(shiftBy(7.5)).toEqual(["through wall"]);
    }
    // Through a failed wall panel: an opening, not flagged.
    {
      const house = { ...b, panels: b.panels.map((p) => ({ ...p, failed: p.face === 0 ? ({} as never) : null })) };
      const m = new PassThroughMonitor([house]);
      m.observe(0, [{ key: "a", source: "debris", label: "t", pos: { x: 9, y: 1.5, z: 0 } }]);
      m.observe(1 / 60, [{ key: "a", source: "debris", label: "t", pos: { x: 5, y: 1.5, z: 0 } }]);
      expect(m.violations).toEqual([]);
    }
    // Grazing along the wall (within 2 cm): not flagged.
    expect(run([{ x: 7.05, y: 1.5, z: -2 }, { x: 6.99, y: 1.5, z: 2 }]).m.violations).toEqual([]);
    // Resting on the slab top, sliding on the ground past it: fine. Inside it, or below ground: flagged.
    expect(run([{ x: 7.1, y: 0.31, z: 0 }, { x: 7.15, y: 0.31, z: 0 }]).m.violations).toEqual([]);
    expect(run([{ x: 9, y: 0.05, z: 0 }, { x: 8.5, y: 0.05, z: 0 }]).m.violations).toEqual([]);
    expect(run([{ x: 9, y: 0.05, z: 0 }, { x: 7.2, y: 0.05, z: 0 }]).m.violations.map((v) => v.kind)).toEqual(["inside slab"]);
    expect(run([{ x: 30, y: -0.5, z: 0 }]).m.violations.map((v) => v.kind)).toEqual(["below ground"]);
    // Leaning on the slab's side (x = 7.3), within the 2 cm every surface allows: fine. 3 cm in: flagged.
    expect(run([{ x: 7.285, y: 0.05, z: 0 }]).m.violations).toEqual([]);
    expect(run([{ x: 7.27, y: 0.05, z: 0 }]).m.violations.map((v) => v.kind)).toEqual(["inside slab"]);
    // Onto the slab inside, up to 2 cm into it, and off it again: lying on the floor isn't going through it. From deeper it is.
    expect(run([{ x: 2, y: 0.4, z: 0 }, { x: 2.05, y: 0.294, z: 0 }, { x: 2.1, y: 0.36, z: 0 }]).m.violations).toEqual([]);
    expect(run([{ x: 2, y: 0.4, z: 0 }, { x: 2.05, y: 0.27, z: 0 }]).m.violations.map((v) => v.kind).sort()).toEqual(["inside slab", "out through wall"]);
    expect(run([{ x: 2, y: 0.27, z: 0 }, { x: 2.05, y: 0.36, z: 0 }]).m.violations.map((v) => v.kind).sort()).toEqual(["inside slab", "through wall"]);
    // Down through the roof, and in through an open roof section.
    expect(run([{ x: 0, y: 8, z: 2 }, { x: 0, y: 3.5, z: 2 }]).m.violations.map((v) => v.kind)).toEqual(["through roof"]);
    {
      const house = { ...b, bays: b.bays.map(() => ({ cap: 0, failed: {} as never })) };
      const m = new PassThroughMonitor([house]);
      m.observe(0, [{ key: "a", source: "debris", label: "t", pos: { x: 0, y: 8, z: 2 } }]);
      m.observe(1 / 60, [{ key: "a", source: "debris", label: "t", pos: { x: 0, y: 3.5, z: 2 } }]);
      expect(m.violations).toEqual([]);
    }
  });

  test("IMP-31: how deep a solid is in a slab is the shortest way out, also where the library's query gives a longer one", async () => {
    const R = (await import("../../src/sim/rapier")).default;
    const { initRapier } = await import("../../src/sim/structureWorld");
    const { depthIn, SUNK } = await import("../harness/detailSpot");
    await initRapier();
    const world = new R.World({ x: 0, y: 0, z: 0 });
    const slab = world.createCollider(R.ColliderDesc.cuboid(5.898751924121752, 0.4, 6.337562066577375).setTranslation(-411.5, -0.1, -110.5).setRotation({ x: 0, y: 0.9999467134475708, z: 0, w: -0.010323013179004192 }));
    // A gable's sheathing on the slab's edge, as it was in an EF4 (seed 1, 2.35 s): 0.9 cm in, and the query says 2.3.
    const panel = world.createCollider(
      R.ColliderDesc.cuboid(1.9747506413739178, 0.2856328704673795, 0.007).setTranslation(-406.28759765625, 0.4749445915222168, -106.37142181396484).setRotation({ x: -0.07005536556243896, y: 0.6975566148757935, z: 0.676033616065979, w: 0.22690434753894806 }),
    );
    const d = depthIn(slab, panel);
    expect(d).toBeGreaterThan(0.005);
    expect(d).toBeLessThan(0.01);
    // One that is in deep is still found, as deep as it is.
    for (const y of [0.021, 0.05, 0.2]) {
      const flat = world.createCollider(R.ColliderDesc.cuboid(0.5, 0.3, 0.5).setTranslation(-411, 0.6 - y, -110));
      expect(depthIn(slab, flat)).toBeCloseTo(y, 3);
      expect(depthIn(slab, flat)).toBeGreaterThan(SUNK);
    }
    world.free();
  });

  test("IMP-31: a detailed house's member is watched by a point that is on it, and against its own house's slab too, not its own walls", () => {
    const b = { ...exactHouse(), detail: true } as Building;
    const framing = buildFraming(b);
    // A plate in two parts with a doorway between, or a notched sheet, has its origin in the gap.
    const off = framing.members.filter((m) => m.collision.length && !onSolid(m, { x: 0, y: 0, z: 0 }));
    expect(off.length).toBeGreaterThan(5);
    const poses = new Float32Array(framing.members.length * 7);
    for (const m of framing.members) poses.set([m.pos.x, m.pos.y, m.pos.z, ...m.q], m.id * 7);
    const seen = membersAt(3, { building: b, framing, poses }, framing.members.map(() => 1));
    expect(seen.length).toBe(framing.members.length);
    for (const m of off) {
      const at = seen[m.id]!;
      expect(at.key).toBe(`m3:${m.id}`);
      expect(onSolid(m, qrot(qconj(m.q), { x: at.pos.x - m.pos.x, y: at.pos.y - m.pos.y, z: at.pos.z - m.pos.z })), `${m.kind} ${m.id}`).toBe(true);
    }
    // Where the origin is on the member already, it stays the point.
    const whole = framing.members.find((m) => m.collision.length && onSolid(m, { x: 0, y: 0, z: 0 }))!;
    expect(seen[whole.id]!.pos).toEqual({ x: poses[whole.id * 7], y: poses[whole.id * 7 + 1], z: poses[whole.id * 7 + 2] });
    const own = (path: { x: number; y: number; z: number }[]) => {
      const m = new PassThroughMonitor([b]);
      path.forEach((pos, i) => m.observe(i / 60, [{ key: "a", source: "member", label: "siding", own: b.id, pos }]));
      return m.violations.map((v) => v.kind);
    };
    expect(own([{ x: 9, y: 1.5, z: 0 }, { x: 5, y: 1.5, z: 0 }])).toEqual([]);
    expect(own([{ x: 3, y: 0.31, z: 0 }, { x: 3, y: 0.2, z: 0 }])).toEqual(["inside slab"]);
  });
});
