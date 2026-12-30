/** Spec 24, Slice D: a tractor-trailer gets to every dock and away again (the user, 2026-12-29). */
import { describe, expect, test } from "vitest";
import { LOTS } from "../../src/config/towns";
import { draws } from "../../src/sim/towns/draws";
import { LAYOUTS } from "../../src/sim/towns/sites";
import type { Site } from "../../src/sim/towns/sites";
import { dockVisits } from "../harness/truck";

const site = (name: string, k: number): Site => LAYOUTS[name]!(draws(k, 99), { x: 0, z: 0, yaw: (k * 37 * Math.PI) / 180, id: 1 });
const missed = (s: Site) => dockVisits(s).filter((v) => !v.in || !v.out);

describe("Spec 24 — trucks", () => {
  test("TOWN-56: a court too shallow, or a dock at its dead end, is found out", () => {
    const s = site("large store", 0);
    expect(missed(s)).toEqual([]);
    // (The lane 7.3 m wide that was there first.)
    const back = s.pads.find((p) => p.kind === "concrete" && !p.walk && Math.abs(Math.min(p.length, 2 * p.half) - LOTS.court.clear) < 0.01)!;
    const [along, over] = [2 * back.half < back.length, 7.3];
    expect(along).toBe(true);
    const cut = back.half - over / 2;
    for (const e of [1, -1]) {
      const thin = { ...back, half: over / 2, x: back.x + e * cut * back.dz, z: back.z - e * cut * back.dx };
      expect(missed({ ...s, pads: s.pads.map((p) => (p === back ? thin : p)) }).length).toBeGreaterThan(1);
    }
  });

  test.each(["large store", "shed, docks beside", "shed, docks behind"])("TOWN-56: %s: a tractor with a 53 ft trailer drives in, backs up to every dock and trailer's place with all others taken, and drives out forward, always on the pavement", (name) => {
    let docks = 0;
    for (let k = 0; k < 6; k++) {
      const s = site(name, k);
      docks += dockVisits(s).length;
      expect(missed(s), `${name} ${k}`).toEqual([]);
    }
    expect(docks).toBeGreaterThan(20);
  });
});
