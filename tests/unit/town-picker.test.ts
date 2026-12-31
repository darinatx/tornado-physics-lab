/** Spec 24, the town's number and the storm's start. */
import { describe, expect, test } from "vitest";
import { PRESETS } from "../../src/config/presets";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { PATH_START } from "../../src/config/towns";
import { createSim, headingDir } from "../../src/sim/loop";
import { defaultParams } from "../../src/sim/types";
import { WholeTown, wholeTown } from "../../src/sim/towns/whole";
import type { GeneratedId } from "../../src/sim/towns/townId";
import { another, byNumber, choiceOf, idOf, noteOf, numberOf, titleOf, TOWN_NUMBERS, TOWN_OPTIONS } from "../../src/ui/townPicker";
import type { TownChoice } from "../../src/ui/townPicker";

/** How far a place is from the nearest built-up land of a town (m; 0: on it). */
function outside(t: WholeTown, x: number, z: number): number {
  const { n, c, cells } = t.plan;
  let best = Infinity;
  for (const k of cells) {
    const [a, b] = [t.x0 + (k % n) * c, t.z0 + Math.floor(k / n) * c];
    best = Math.min(best, Math.hypot(Math.max(a - x, 0, x - a - c), Math.max(b - z, 0, z - b - c)));
  }
  return best;
}

describe("Spec 24 — choosing a town", () => {
  test("TOWN-16: the Town control lists the five types and the two towns planned by hand, and each choice has a name for the sim and says what is still missing", () => {
    const all = Object.values(TOWN_OPTIONS);
    expect(all).toEqual(["rural", "small", "medium", "large", "major", "mixed", "houses"]);
    for (const type of all) {
      const c: TownChoice = { type, number: 17 };
      const id = idOf(c);
      expect(byNumber(c)).toBe(!["mixed", "houses"].includes(type));
      expect(id).toBe(byNumber(c) ? `${type}:17` : type);
      expect(choiceOf(id, 17)).toEqual(c);
      expect(noteOf(c).length).toBeGreaterThan(20);
    }
    expect(noteOf({ type: "medium", number: 1 })).toMatch(/whole city/);
    for (const type of ["large", "major"] as const) expect(noteOf({ type, number: 1 })).toMatch(/still empty/);
    for (const type of ["rural", "small"] as const) expect(noteOf({ type, number: 1 })).not.toMatch(/empty|only drawn/);
    expect(titleOf({ type: "small", number: 1 }, { town: "Larkfield", people: 3410 })).toBe("Larkfield, about 3,410 people");
    expect(titleOf({ type: "small", number: 1 }, null)).toBe("");
  });

  test("TOWN-16: New town changes the number and keeps the type; a number typed back brings its town back; nonsense changes nothing", () => {
    const seen = new Set<number>();
    for (let k = 0; k <= 1000; k++) {
      const c: TownChoice = { type: "small", number: 1 + (k % 7) * 999 };
      const o = another(c, k / 1000);
      expect(o.type).toBe("small");
      expect(o.number).not.toBe(c.number);
      expect(numberOf(String(o.number))).toBe(o.number);
      seen.add(o.number);
    }
    expect(seen.size).toBeGreaterThan(900);
    expect([" 42 ", "42", 42, "0", "-3", "4.5", "abc", "", "1e3", "99999999"].map(numberOf)).toEqual([42, 42, 42, null, null, null, null, null, null, TOWN_NUMBERS]);
    const id = idOf(another({ type: "small", number: 5 }, 0.31));
    const [a, b, c] = [new WholeTown(id as GeneratedId), new WholeTown(id as GeneratedId), new WholeTown("small:5")];
    expect(b.place).toEqual(a.place);
    expect(b.plan.cells).toEqual(a.plan.cells);
    expect(c.plan.cells).not.toEqual(a.plan.cells);
  });

  test("TOWN-12: over 20 small towns, 20 rural maps and 20 medium cities every preset at every Direction starts in the fields outside the outline, aims at the town's middle and reaches the town", () => {
    let moved = 0;
    for (const type of ["small", "rural", "medium"] as const)
      for (let no = 1; no <= 20; no++) {
        const t = new WholeTown(`${type}:${no}`);
        for (let heading = 0; heading < 360; heading += 30) {
          const d = headingDir(heading);
          for (const p of PRESETS) {
            const P = { ...defaultParams(), ...p.params };
            const path = P.translationSpeed * (P.tUp + P.tMature + P.tRope);
            const s = t.startOf(d, path / 2)!;
            const say = `${type} ${no}, ${p.name}, ${heading}°`;
            expect(outside(t, s.x, s.z), say).toBeGreaterThan(PATH_START.beside);
            const [mx, mz] = [t.middle.x - s.x, t.middle.z - s.z];
            const along = mx * d.x + mz * d.z;
            expect(Math.abs(mx * d.z - mz * d.x), say).toBeLessThan(1e-6);
            // (No farther out than it has to be, and in the town before the middle of its path or the town's middle itself.)
            if (along > path / 2 + 1) moved++;
            // (Its core does.)
            let reached = false;
            for (let l = 0; l <= path && !reached; l += 50) reached = outside(t, s.x + l * d.x, s.z + l * d.z) < P.rMax;
            expect(reached, say).toBe(true);
          }
        }
      }
    expect(moved).toBeGreaterThan(0);
  });

  test("TOWN-12, INST-24: the sim starts its tornado there, and again when the path is turned or another town is chosen; hand-made towns keep their start", () => {
    const params = { ...defaultParams(), ...PRESETS[0]!.params, heading: 60 };
    const at = (id: GeneratedId, heading: number) => wholeTown(id).startOf(headingDir(heading), (params.translationSpeed * (params.tUp + params.tMature + params.tRope)) / 2)!;
    const sim = createSim({ town: "small:2", track: "storm" }, SIM_DEFAULTS.seed, params);
    const here = () => sim.snapshot.tornado.center;
    expect(sim.place).toEqual(wholeTown("small:2").place);
    expect(Math.hypot(here().x - at("small:2", 60).x, here().z - at("small:2", 60).z)).toBeLessThan(1e-9);
    sim.setParams({ heading: 200 });
    sim.reset();
    expect(Math.hypot(here().x - at("small:2", 200).x, here().z - at("small:2", 200).z)).toBeLessThan(1e-9);
    sim.reset(undefined, "rural:4");
    expect(Math.hypot(here().x - at("rural:4", 200).x, here().z - at("rural:4", 200).z)).toBeLessThan(1e-9);
    sim.reset(undefined, "houses");
    expect(sim.place).toBeNull();
    sim.dispose();
  });
});
