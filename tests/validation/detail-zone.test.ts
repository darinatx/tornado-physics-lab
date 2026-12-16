import { beforeAll, describe, expect, test } from "vitest";
import { DETAIL } from "../../src/config/structure";
import { SIM_DEFAULTS } from "../../src/config/sim";
import { createDeferredBackend, createLocalBackend } from "../../src/sim/detailBackend";
import { createSim } from "../../src/sim/loop";
import { createRng } from "../../src/sim/rng";
import { initRapier } from "../../src/sim/structureWorld";

/** A short-lived tornado that starts inside the town (the path is centered on the origin). */
const QUICK = { tUp: 5, tMature: 40, tRope: 5, translationSpeed: 20 };
const dt = SIM_DEFAULTS.dt;

beforeAll(async () => {
  await initRapier();
});

describe("Spec 09 slice B — detail zone in the sim", () => {
  test("STR-14: the component model leaves detailed houses alone (no failures or debris after entry)", () => {
    const sim = createSim({}, 3, QUICK, (_s, b) => createLocalBackend(b));
    sim.setDetailFocus({ x: 0, z: 0 });
    const entered = new Map<number, number>();
    for (let t = 0; t < 8; t += 1 / 30) {
      sim.advance(1 / 30);
      for (const i of sim.detail.houses.keys()) if (!entered.has(i)) entered.set(i, sim.time);
    }
    expect(entered.size).toBeGreaterThan(20);
    for (const [i, t0] of entered) {
      const b = sim.world.buildings[i]!;
      const after = [...b.panels.map((p) => p.failed), ...b.panes.map((p) => p.failed), ...b.siding.map((s) => s.failed), ...b.sections.flatMap((s) => [s.cover, s.deck]), ...b.bays.map((s) => s.failed)]
        .filter((f) => f && f.time > t0 + 1e-9);
      expect(after.length, `house ${i}`).toBe(0);
    }
  }, 600000);

  test("STR-18: never more than 0.25 s ahead of the detail physics; frame timing doesn't change results", () => {
    const maxLead = Math.round(DETAIL.maxLeadS / (dt * DETAIL.stepEvery));
    const a = createSim({}, 3, QUICK, (_s, b) => createLocalBackend(b));
    a.setDetailFocus({ x: 0, z: 0 });
    for (let k = 0; k < 6 * 60; k++) a.advance(1 / 60);
    let deferred: ReturnType<typeof createDeferredBackend> | null = null;
    const b = createSim({}, 3, QUICK, (_s, bs) => (deferred = createDeferredBackend(bs)));
    b.setDetailFocus({ x: 0, z: 0 });
    const rng = createRng(9);
    let lagged = false;
    while (b.time < a.time - 1e-9) {
      // Uneven frames and a worker that keeps up only sometimes.
      b.advance(Math.min(0.05 * rng(), a.time - b.time));
      expect(deferred!.pending).toBeLessThanOrEqual(maxLead);
      if (b.detailLagging) lagged = true;
      deferred!.run(Math.floor(rng() * 4));
    }
    deferred!.run(1e9);
    b.advance(0); // apply the last results
    expect(lagged).toBe(true); // the limit was exercised
    expect(b.time).toBeCloseTo(a.time, 9);
    expect([...b.detail.houses.keys()]).toEqual([...a.detail.houses.keys()]);
    for (const [i, h] of a.detail.houses) expect(b.detail.houses.get(i)!.poses).toEqual(h.poses);
    expect(b.world.buildings.map((x) => x.dod)).toEqual(a.world.buildings.map((x) => x.dod));
  }, 600000);

  test("STR-34: houses that left the zone keep getting steps until they freeze; none stops with a piece hanging in the air", () => {
    let backend = null as ReturnType<typeof createLocalBackend> | null;
    const sim = createSim({ detailHouses: 4 }, 3, QUICK, (_s, b) => (backend = createLocalBackend(b)));
    sim.setDetailFocus({ x: 0, z: 0 });
    const engine = () => backend!.engines[0]!;
    const houses = () => [...(backend?.engines[0]?.houses ?? [])];
    // Until the tornado is gone and every house has left the zone (all at once when it dissipates).
    let entered = 0;
    let leftAt = -1;
    for (let k = 0; k < 60 * 90 && leftAt < 0; k++) {
      sim.advance(1 / 60);
      entered = Math.max(entered, houses().length);
      if (entered && houses().every(([, h]) => h.releasedAt !== null)) leftAt = sim.time;
    }
    expect(entered).toBe(4);
    expect(leftAt).toBeGreaterThan(0);
    const t0 = new Map(houses().map(([i, h]) => [i, h.frozen ? null : engine().worldFor(i)!.time]));
    for (let k = 0; k < 60 * 60; k++) sim.advance(1 / 60);
    for (const [i, h] of houses()) {
      if (h.frozen) continue;
      // Still settling: it kept getting steps all along, and what keeps it from freezing is a
      // piece still flying (lofted by the storm's updraft), not one left hanging.
      const sw = engine().worldFor(i)!;
      expect(sw.time - t0.get(i)!).toBeGreaterThan(59);
      for (const [handle] of h.groupBodies) expect(sw.hasSupport(sw.world.getRigidBody(handle))).toBe(true);
      for (const { piece } of h.light.values())
        if (!piece.resting && !piece.grounded && !sw.lightSupported(piece)) expect(Math.hypot(piece.vel.x, piece.vel.y, piece.vel.z)).toBeGreaterThan(DETAIL.creepSpeed);
    }
  }, 600000);
});

describe("Spec 09 — detail zone performance in the sim", () => {
  test("STR-29: each street row is its own physics group; 1 or 3 engines give identical results", async () => {
    const { streetRowOf } = await import("../../src/sim/city");
    const run = (k: number) => {
      let be: ReturnType<typeof createLocalBackend> | null = null;
      const sim = createSim({}, 3, QUICK, (_s, b) => (be = createLocalBackend(b, k)));
      sim.setDetailFocus({ x: 0, z: 0 });
      for (let n = 0; n < 8 * 60; n++) sim.advance(1 / 60);
      return { sim, be: be! };
    };
    const a = run(1);
    const b = run(3);
    // One world per street row, whichever engine hosts it.
    const rows = new Set([...a.sim.detail.houses.keys()].map((i) => streetRowOf(a.sim.world.buildings[i]!)));
    expect(rows.size).toBeGreaterThan(1);
    expect(a.be.engines[0]!.worlds.size + 0).toBeLessThanOrEqual(rows.size);
    expect(b.be.engines.filter((e) => e.houses.size > 0).length).toBeGreaterThan(1);
    for (const e of b.be.engines) for (const [key, sw] of e.worlds) for (const h of sw.houses) expect(streetRowOf(h.building)).toBe(key);
    // Identical results.
    expect([...b.sim.detail.houses.keys()].sort()).toEqual([...a.sim.detail.houses.keys()].sort());
    for (const [i, h] of a.sim.detail.houses) expect(b.sim.detail.houses.get(i)!.poses).toEqual(h.poses);
    expect(b.sim.world.buildings.map((x) => x.dod)).toEqual(a.sim.world.buildings.map((x) => x.dod));
    const moved = [...a.sim.detail.houses.values()].some((h) => h.poses.some((v, j) => j % 7 === 1 && v < -1000)) || a.sim.world.buildings.some((x) => x.detail && x.dod > 0);
    expect(moved).toBe(true);
  }, 600000);
});

/** STR-30's case: the default tornado through the detail zone around a spot on its path (the
 *  profile case: scripts/profile-detail.ts), averaged from the first connection failure over
 *  30 s. The costliest physics group's mean and max ms per detail step, with houses at `level`. */
function zoneCost(level: 1 | 2): { mean: number; max: number } {
  const was = DETAIL.level;
  (DETAIL as { level: 1 | 2 }).level = level;
  try {
    const groupMs: number[] = [];
    let firstFail = -1;
    const sim = createSim({}, 1, {}, (_s, b) => {
      const be = createLocalBackend(b, 1);
      const drain = be.drain.bind(be);
      be.drain = () => {
        const rs = drain();
        for (const r of rs) {
          if (firstFail < 0 && r.failures.length) firstFail = groupMs.length;
          groupMs.push(r.groupMs);
        }
        return rs;
      };
      return be;
    });
    sim.setDetailFocus({ x: -650, z: 1130 });
    const perStep = DETAIL.stepEvery * dt;
    for (let n = 0; n < 60 * 300 && (firstFail < 0 || groupMs.length < firstFail + 30 / perStep); n++) sim.advance(1 / 60);
    expect(firstFail).toBeGreaterThanOrEqual(0);
    const core = groupMs.slice(firstFail, firstFail + Math.round(30 / perStep));
    return { mean: core.reduce((a, b) => a + b, 0) / core.length, max: Math.max(...core) };
  } finally {
    (DETAIL as { level: 1 | 2 }).level = was;
  }
}

describe("Spec 09 — detail zone cost", () => {
  test("STR-30: over a core passage the costliest physics group averages under 16 ms per detail step", () => {
    const { mean, max } = zoneCost(DETAIL.level);
    console.log(`STR-30: costliest group ${mean.toFixed(1)} ms per detail step (max ${max.toFixed(0)}), level ${DETAIL.level}`);
    expect(mean).toBeLessThan(16);
  }, 900000);

  test("HSE-13: level 2's cost in the detail zone is measured and meets STR-30; the zone stays at level 1 (the user's choice)", () => {
    const one = zoneCost(1);
    const two = zoneCost(2);
    console.log(`HSE-13: costliest group ${one.mean.toFixed(1)} ms (level 1), ${two.mean.toFixed(1)} ms (level 2) per detail step; ×${(two.mean / one.mean).toFixed(2)}`);
    expect(two.mean).toBeLessThan(16);
    // Spec 14 decision 15: level 2's benchmark cost (+39% on the detail-zone core passage) wasn't
    // accepted; the zone runs at level 1 until the user says otherwise.
    expect(DETAIL.level).toBe(1);
  }, 1800000);
});

/** `scripts/validate-detail.ts` on the EF scale's basis (Spec 09 v0.24): KM medians per DOD. */
async function detailMedians(n: number, env: Record<string, string>): Promise<(number | null)[]> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  // Async, so the test worker stays responsive to Vitest while it runs.
  const { stdout: out } = await promisify(execFile)("npx", ["tsx", "scripts/validate-detail.ts", String(n), "400", "8"], {
    env: { ...process.env, VALIDATE_JSON: "1", ...env },
    encoding: "utf8",
    maxBuffer: 1 << 24,
  });
  const line = out.split("\n").find((l) => l.startsWith("JSON "))!;
  return (JSON.parse(line.slice(5)) as { medians: (number | null)[] }).medians;
}

/** STR-24's check (DMG-16's band): DOD 1–9 from 512 houses in the stage 1 cases, DOD 10 from
 *  128 in EF5-preset passes. */
async function expectDetailBand(tag: string, env: Record<string, string>): Promise<void> {
  const { DI2_DODS } = await import("../../src/config/buildings");
  const mixed = await detailMedians(512, env);
  const ef5 = await detailMedians(128, { ...env, VALIDATE_PRESETS: "ef5-extreme" });
  const m = DI2_DODS.map((r) => (r.dod === 10 ? ef5[9] : mixed[r.dod - 1]) ?? NaN);
  console.log(`${tag}:`, DI2_DODS.map((r, i) => `DOD ${r.dod} ${Math.round(m[i]!)}`).join(", "));
  for (const [i, r] of DI2_DODS.entries()) {
    expect(m[i]!, `DOD ${r.dod}`).toBeGreaterThanOrEqual(r.dod <= 6 ? r.lower : r.expected);
    expect(m[i]!, `DOD ${r.dod}`).toBeLessThanOrEqual(r.dod <= 6 ? r.upper : 1.15 * r.upper);
  }
}

describe("Spec 09 slice C — detailed houses vs DI 2", () => {
  test("STR-24: detailed standard houses at town sites reach each DOD in DMG-16's band on the EF basis", async () => {
    await expectDetailBand("STR-24", {});
  }, 1800000);
});

describe("Spec 14 slice D — level 2 houses vs DI 2", () => {
  test("HSE-09: detailed level 2 houses meet STR-24 (EF basis, DMG-16's band)", async () => {
    await expectDetailBand("HSE-09", { DETAIL_LEVEL: "2" });
  }, 1800000);
});

describe("Spec 09 v0.18 — stud bending in an EF5 pass", () => {
  test("STR-36 (validation): an EF5 pass destroys a detailed house past DOD 7 by the eye, whichever way the track runs", async () => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const run = promisify(execFile);
    // 3 headings × 4 seeds, 6 at a time (async, so the test worker stays responsive).
    const jobs = [0, 45, 90].flatMap((h) => [1, 2, 3, 4].map((s) => [s, h] as const));
    const out: { seed: number; heading: number; peak: number; dod: number }[] = [];
    for (let i = 0; i < jobs.length; i += 6) {
      const batch = await Promise.all(
        jobs.slice(i, i + 6).map(([s, h]) => run("npx", ["tsx", "scripts/lab-ef5.ts", String(s), String(h)], { encoding: "utf8", maxBuffer: 1 << 22 })),
      );
      for (const r of batch) out.push(JSON.parse(r.stdout.split("\n").find((l) => l.startsWith("JSON "))!.slice(5)));
    }
    console.log("STR-36:", out.map((r) => `${r.heading}°/${r.seed}: DOD ${r.dod} at ${Math.round(r.peak)} mph`).join(", "));
    for (const r of out) {
      expect(r.peak, "peak roof wind past DI 2's DOD 7 upper bound").toBeGreaterThan(153);
      expect(r.dod, `heading ${r.heading}, seed ${r.seed}`).toBeGreaterThanOrEqual(7);
    }
  }, 1800000);
});

