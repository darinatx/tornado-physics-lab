import { describe, expect, test } from "vitest";
import { runPassThrough } from "../harness/runPassthrough";
import { PassThroughMonitor } from "../harness/passthrough";
import { SanityMonitor } from "../harness/sanity";
import type { Mover } from "../harness/sanity";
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
    // Another heavy piece's is counted.
    const m = new SanityMonitor(() => null as unknown as Sim);
    for (const vn of [60, 5]) m.hit(hit(vn), [mover({ vehicle: false, speed: 0 })], 1);
    expect([m.report(), m.hits, m.odd]).toEqual([[], 2, 1]);
    expect(said((q) => q.hit(hit(230), [mover({ vehicle: false, speed: 120 })], 1))).toMatch(/at 230 m\/s/);
    expect(said((q) => q.hit(hit(230), [], 1))).toMatch(/at 230 m\/s/);
    expect(said((q) => q.speed("Roof section", 1e5, at, 2))).toMatch(/Roof section at 100000 m\/s/);
    expect(said((q) => q.speed("Roof section", NaN, at, 2))).toMatch(/isn't a number/);
    expect(said((q) => q.speed("Siding strip", 122, at, 2))).toBe("");
    expect(said((q) => q.vehicles(box(1, 0), box(2, 4)))).toMatch(/vehicles 1 and 2/);
    expect(said((q) => q.vehicles(box(1, 0), box(2, 4.7)))).toBe("");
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
});
