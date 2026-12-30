/**
 * Spec 24: storms through generated towns, with the alarm for impossible values and the pass-through check on, and the damage held against the calibration.
 * (Small towns and farm country since slice D; the larger types come with their buildings.)
 */
import { describe, expect, test } from "vitest";
import { known } from "../harness/sanity";
import { sharedSetup } from "../harness/sharedSetup";
import { isolatedDod, offCalibration, townPasses } from "../harness/townPass";
import type { PassedHome, TownPass, TownResult } from "../harness/townPass";

const EF4 = { preset: "ef4-typical", reach: 650 };
/** Ten towns, the storm's way through each at another angle to its streets. */
const TOWNS: TownPass[] = [0, 20, 45, 70, 90, 110, 137, 160, 200, 315].map((heading, k) => ({ town: `small:${k + 1}`, heading, seed: k + 1, ...EF4 }));
/** The wide EF4, right across farm country and a whole small town. */
const WIDE: TownPass[] = [
  { town: "small:3", preset: "ef4-wedge", heading: 45, reach: 1300, seed: 2 },
  { town: "rural:1", preset: "ef4-wedge", heading: 30, reach: 1500, seed: 1 },
  { town: "rural:4", preset: "ef4-wedge", heading: 70, reach: 1500, seed: 3 },
];
/** The hand-made mixed town, whose streets run two ways only, for comparison. */
const HAND: TownPass[] = [0, 60, 200, 315].map((heading, k) => ({ town: "mixed", heading, seed: k + 1, ...EF4 }));

/** Those that had the storm come and go: not the ones it began or ended on. */
const passed = (R: readonly TownResult[]): PassedHome[] => R.flatMap((r) => r.homes.filter((h) => Math.abs(h.along) < 300));

describe("validation — an EF4 through generated towns", () => {
  const passes = sharedSetup("seventeen EF4 passes over generated towns and the hand-made one", 3600, async (stop) => {
    const R = await townPasses([...WIDE, ...TOWNS, ...HAND], stop);
    for (const { homes, examples, ...r } of R) console.log(JSON.stringify({ ...r, damaged: homes.filter((h) => h.dod > 0).length, homes: homes.length }), examples);
    return { wide: R.slice(0, WIDE.length), towns: R.slice(WIDE.length, -HAND.length), hand: R.slice(-HAND.length) };
  });

  test("TOWN-17 (validation): nothing goes through a building or a slab, and nothing impossible happens", { timeout: passes.timeout }, async () => {
    const { wide, towns } = await passes();
    let scraps = 0;
    const pushed: string[] = [];
    for (const r of [...wide, ...towns]) {
      const where = `${r.pass.town}, ${r.pass.preset}, ${r.pass.heading}°`;
      expect(r.alarms.filter((a) => !known(a)), where).toEqual([]);
      pushed.push(...r.alarms.filter(known).map((a) => `${where}: ${a}`));
      // Light pieces along a wall: known, and counted (BL-147, BL-154).
      const light = Object.entries(r.crossed).filter(([kind]) => kind.startsWith("debris"));
      expect(Object.keys(r.crossed).length, `${where}: ${JSON.stringify(r.examples)}`).toBe(light.length);
      scraps += light.reduce((a, [, n]) => a + n, 0);
      // A fallen pole or tree can press a few centimeters into a slab's edge: known (BL-110, BL-133). Nothing else, and no deeper.
      expect(r.dips.filter((d) => !/pole|tree/i.test(d.label) || d.deep > 0.1), where).toEqual([]);
      // It was a storm: homes and typed buildings broke, and heavy pieces and cars hit things.
      expect(r.homes.filter((h) => h.dod > 0).length, where).toBeGreaterThan(20);
      expect(r.hits, where).toBeGreaterThan(100);
    }
    console.log(`TOWN-17: ${scraps} light pieces through a wall in ${wide.length + towns.length} passes (BL-147, BL-154)`);
    expect(scraps).toBeLessThanOrEqual(wide.length + towns.length);
    // One in seventeen passes when this was written.
    console.log(`TOWN-17: ${pushed.length} pieces pushed out of the house they had just broken off (BL-157)`, pushed);
    expect(pushed.length).toBeLessThanOrEqual(3);
  });

  test("TOWN-20 (validation): homes along streets in every direction have the damage the calibration gives them, whichever way they face the wind", { timeout: passes.timeout }, async () => {
    const { towns, hand } = await passes();
    const alone = isolatedDod();
    const [T, H] = [passed(towns), passed(hand)];
    const [all, mixed] = [offCalibration(T, alone), offCalibration(H, alone)];
    console.log(`TOWN-20: ${all.n} homes, ${all.off.toFixed(2)} DOD over what each would have alone; hand-made mixed town ${mixed.n}, ${mixed.off.toFixed(2)}`);
    expect(mixed.n).toBeGreaterThan(100);
    expect(Math.abs(all.off - mixed.off)).toBeLessThanOrEqual(0.3);
    // Those that face along the wind, those at a slant, those across it.
    for (const [name, from, to] of [["along", 0, 30], ["slant", 30, 60], ["across", 60, 90]] as const) {
      const t = offCalibration(T, alone, from, to);
      console.log(`TOWN-20: ${name}: ${t.n} homes, ${t.off.toFixed(2)}`);
      expect(t.n, name).toBeGreaterThan(150);
      expect(Math.abs(t.off - all.off), name).toBeLessThanOrEqual(0.3);
    }
  });
});
