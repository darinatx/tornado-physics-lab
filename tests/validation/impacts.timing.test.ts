/** Spec 10, IMP-13: a whole EF4 pass. No limit of its own, but it runs out of time with other files beside it (BL-003). */
import { expect, test } from "vitest";
import { advanceUntil } from "../helpers";
import { PRESETS } from "../../src/config/presets";
import { allFailures } from "../../src/core/damage/building";
import { createSim } from "../../src/sim/loop";
import { insideSlab } from "../harness/slab";

test("IMP-13 (validation): an EF4 through town breaks windows with debris and lodges lumber", async () => {
  const ef4 = PRESETS.find((p) => p.id === "ef4-wedge")!;
  const sim = createSim({}, 1, ef4.params);
  await advanceUntil(sim, () => sim.snapshot.phase === "dissipated" && sim.snapshot.debris.airborne <= 50);
  const firstWindowByDebris = sim.world.buildings.filter((b) => {
    const w = allFailures(b).filter((r) => r.part === "window").sort((a, c) => a.time - c.time);
    return w.length > 0 && w[0]!.cause === "debris";
  });
  expect(firstWindowByDebris.length).toBeGreaterThan(0);
  expect(sim.snapshot.debris.impacts).toBeGreaterThan(0);
  // Lumber lodges in walls (most of it falls out again when its wall comes down).
  expect(sim.snapshot.debris.lodgedTotal).toBeGreaterThan(0);
  // Nothing left inside a slab (trees and tops read along their stems).
  const buried = [...sim.debris.pieces, ...sim.debris.settled.filter((p) => !p.hidden)].filter((p) => !p.lodgedIn && insideSlab(p, (x, z) => sim.world.near(x, z)));
  expect(buried.map((p) => p.def.label)).toEqual([]);
  const d = sim.debris;
  const onMap = [...d.settled.filter((p) => !p.hidden), ...d.pieces].reduce((a, p) => a + p.def.mass * p.represents, 0);
  // Spec 04 v3.1: lofted = aloft + returned (now on the map) + off the map aloft + untracked
  const ledger = onMap + d.massAloft + d.massOffMapAloft + d.massUntracked + d.massSkipped + d.massSwept + d.massLeftMap + d.massLight + d.massLightOffMap + d.massLightUntracked;
  expect(Math.abs(ledger / d.massSpawned - 1)).toBeLessThan(0.01);
  const debrisFails = sim.world.buildings.flatMap((b) => allFailures(b)).filter((r) => r.cause === "debris");
  console.log(`IMP-13: ${firstWindowByDebris.length} houses lost their first window to debris; ${debrisFails.length} debris failures; ${d.stats.impacts} impacts; ${d.stats.lodgedTotal} lodged (${d.stats.lodged} still stuck)`);
}, 300000);
