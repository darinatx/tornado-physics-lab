/**
 * Spec 19 TERR-19: preset passes over farmland give the expected ground damage tracks, with the
 * suction vortices the app runs (v1.6). Full preset passes, so a validation test
 * (`npm run verify`). `scripts/calibrate-scour.ts` fits the constants these check.
 */
import { describe, expect, test } from "vitest";
import { PRESETS } from "../../src/config/presets";
import { TRACK_STATE } from "../../src/sim/groundTrack";
import { createSim } from "../../src/sim/loop";

/** States and doses over 1 km of the path (cells within R_max, and between R_max and 3·R_max). */
function track(id: string, speedFactor = 1) {
  const pr = PRESETS.find((p) => p.id === id)!;
  const params = { ...pr.params, tUp: 0, tMature: 1e4, tRope: 0, heading: 0, turnRate: 0 };
  const R = params.rMax!;
  params.translationSpeed = params.translationSpeed! * speedFactor;
  const sim = createSim({ buildings: false, multiVortex: true, cover: { base: "farmland", rects: [] }, start: { x: -4 * R - 1000, z: 3000 } }, 1, params);
  while (sim.snapshot.tornado.center.x < 4 * R) sim.advance(1 / 30);
  const tr = sim.snapshot.groundTrack;
  const core: number[] = [];
  const edge: number[] = [];
  let dose = 0;
  for (let x = -1000; x <= 0; x += 20) {
    for (let dz = -3 * R; dz <= 3 * R; dz += 2) {
      const c = tr.cellAt(x, 3000 + dz);
      (Math.abs(dz) <= R ? core : edge).push(c?.state ?? 0);
      if (Math.abs(dz) <= R) dose += c?.dose ?? 0;
    }
  }
  sim.dispose();
  const share = (a: number[], f: (s: number) => boolean) => a.filter(f).length / a.length;
  const scoured = (s: number) => s >= TRACK_STATE.thinned;
  const stripped = (s: number) => s >= TRACK_STATE.stripped;
  const bare = (s: number) => s === TRACK_STATE.bare;
  const r = {
    lodged: share(core, (s) => s >= TRACK_STATE.lodged),
    scoured: share(core, scoured),
    stripped: share(core, stripped),
    bare: share(core, bare),
    edgeScoured: share(edge, scoured),
    edgeLaid: share(edge, (s) => s === TRACK_STATE.lodged || s === TRACK_STATE.snapped),
    dose: dose / core.length,
  };
  const pc = (x: number) => (100 * x).toFixed(0);
  console.log(`TERR-19: ${id} ×${speedFactor}: core lodged+ ${pc(r.lodged)}%, scoured ${pc(r.scoured)}%, stripped+ ${pc(r.stripped)}%, bare ${pc(r.bare)}%, mean dose ${r.dose.toFixed(1)} s; edges laid ${pc(r.edgeLaid)}%, scoured ${pc(r.edgeScoured)}%`);
  return r;
}

describe("Spec 19 — ground track calibration", () => {
  test("TERR-19: with suction vortices EF2 lodges without scouring; EF3 scours in patches inside the core; EF4 strips most of its core; EF5 bares it", () => {
    for (const f of [1, 0.5]) {
      const ef2 = track("ef2-cone", f);
      expect(ef2.scoured).toBe(0);
      expect(ef2.lodged).toBeGreaterThan(0.9);
    }
    const ef3 = track("ef3-strong");
    expect(ef3.scoured).toBeGreaterThan(0);
    expect(ef3.scoured).toBeLessThan(0.5);
    expect(ef3.edgeScoured).toBeLessThan(ef3.scoured);
    const ef4 = track("ef4-wedge");
    expect(ef4.stripped).toBeGreaterThan(0.5);
    // Crops lodged (not gone) at the edges.
    expect(ef4.edgeLaid).toBeGreaterThan(ef4.edgeScoured);
    expect(track("ef5-extreme").bare).toBeGreaterThan(0.9);
  }, 600000);

  test("TERR-19: slower scours more: the EF4 at half its speed; the EF3, near the onset, no less", () => {
    const ef4 = track("ef4-wedge");
    const slow4 = track("ef4-wedge", 0.5);
    expect(slow4.dose).toBeGreaterThan(1.1 * ef4.dose);
    expect(slow4.stripped).toBeGreaterThan(ef4.stripped);
    expect(slow4.bare).toBeGreaterThanOrEqual(ef4.bare);
    expect(track("ef3-strong", 0.5).dose).toBeGreaterThan(0.9 * track("ef3-strong").dose);
  }, 600000);
});
