/**
 * Phase 9 validation: the storm (Spec 11) and the radar (Spec 20) against published values.
 * Measurements: `npx tsx scripts/validate-storm.ts`. Findings: docs/backlog.md (BL-036 on).
 *
 * References:
 * - Thompson et al. 2017, Wea. Forecasting 32, "Tornado damage rating probabilities derived from
 *   WSR-88D data" (T17): 0.5° Vrot ≥ 40 kt (~20 m/s) best separates EF2+ from EF1; Vrot 10–40 kt
 *   (5–20 m/s) is the EF0–2 range; > 60 kt (~30 m/s) holds almost all EF3+ tornadoes;
 *   non-tornadic circulations are uncommon in the upper Vrot range.
 * - Ryzhkov et al. 2005, J. Appl. Meteor. 44 (TDS): ρhv < 0.8 with Z > 45 dBZ.
 * - Doviak & Zrnić 1993, eq. 2.28b: beam height over the 4/3 earth.
 * - Rasmussen & Blanchard 1998; Thompson et al. 2003: most significant tornadoes have LCLs < 1300 m.
 * - AMS Glossary: mesocyclone 2–10 km across; supercell lifetimes of one to several hours;
 *   updraft tops rising 5–10 m/s; anvils spreading 50–200 km downshear.
 */
import { describe, expect, test } from "vitest";
import { beamHeightKm, debrisEcho, radarPixels, RADAR_CENTER, RADAR_SPAN_KM, type RadarMode, type RadarScan } from "../../src/core/radar";
import { growthSimple, LCS, MATURE, PGRID, precipGrid, PRESETS, stormAt, type PresetName } from "../../src/core/storm";

const W = 320;
const km = RADAR_SPAN_KM / W;
const N = PGRID.n * PGRID.n;
const dbzOf = (p: number): number => (p > 0 ? 8 + 62 * (1 - Math.exp(-1.5 * p)) : -10);

/** A storm at minute `min` (the tornado stage 58–64 min), the sim's tornado at `torV` m/s. */
function storm(preset: PresetName, min: number, torV: number, opts: { rMax?: number; noBall?: boolean } = {}) {
  const rMax = opts.rMax ?? 200;
  const g = growthSimple(min, 6, min >= 58 && min < 64 ? 0.22 + 0.68 * ((min - 58) / 6) : null);
  const { st } = stormAt(g, g.life, PRESETS[preset], PRESETS[preset].baseH, rMax);
  if (opts.noBall) st.torStrength = 0; // the storm model's own tornado strength (it draws the precip field's ball)
  st.torV = torV;
  st.tor = { rMax, alpha: 0.6, reach: 3000, rotation: 1 };
  const vis = new Float32Array(N), slot = new Float32Array(N), echo = new Float32Array(N);
  precipGrid(st, 0, vis, slot, echo);
  return { st, echo, slot };
}
type S = ReturnType<typeof storm>;
/** The radar `rangeKm` from the tornado, on the default site's bearing (SW of the storm). */
const siteAt = (s: S, rangeKm: number): [number, number] => {
  const b = Math.atan2(-40, -30);
  return [s.st.torPos[0] + rangeKm * Math.cos(b), s.st.torPos[1] + rangeKm * Math.sin(b)];
};
function values(s: S, mode: RadarMode, site: [number, number], extra: Partial<RadarScan> = {}): Float32Array {
  const v = new Float32Array(W * W);
  radarPixels({ echo: s.echo, slot: s.slot, st: s.st, mode, site, rot: 0, W, H: W, ...extra }, undefined, v);
  return v;
}
const px = (x: number, y: number): number => Math.floor((RADAR_CENTER[1] - y) / km + W / 2) * W + Math.floor((x - RADAR_CENTER[0]) / km + W / 2);
/** Vrot (m/s): half the difference of the peak outbound and inbound within r km of (cx, cy). */
function vrot(v: Float32Array, cx: number, cy: number, r: number): number {
  let lo = Infinity, hi = -Infinity;
  for (let y = cy - r; y <= cy + r; y += km)
    for (let x = cx - r; x <= cx + r; x += km) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      const q = v[px(x, y)]!;
      if (isNaN(q)) continue;
      lo = Math.min(lo, q);
      hi = Math.max(hi, q);
    }
  return (hi - lo) / 2;
}

describe("Phase 9 validation — storm structure (Spec 11) against published values", () => {
  test("STORM-05 (validation): bases against LCL climatology; echo size orders LP < Classic < HP", () => {
    // significant tornadoes: LCL < 1300 m (Classic, HP); LP's dry environment above that
    expect(PRESETS.Classic.baseH).toBeLessThan(1.3);
    expect(PRESETS.HP.baseH).toBeLessThan(PRESETS.Classic.baseH);
    expect(PRESETS.LP.baseH).toBeGreaterThan(1.3);
    const area40 = (p: PresetName): number => {
      const s = storm(p, 60, 0);
      let n = 0;
      for (const q of s.echo) if (dbzOf(q) >= 40) n++;
      return n * (PGRID.size / PGRID.n) ** 2;
    };
    const [lp, cl, hp] = [area40("LP"), area40("Classic"), area40("HP")];
    expect(lp).toBeLessThan(0.2 * cl);
    expect(hp).toBeGreaterThan(1.3 * cl);
  });

  test("STORM-06 (validation): dimensions and stage timing within the observed ranges", () => {
    // mature: top at the tropopause (11–15 km on tornado days), anvil 50–200 km downshear
    expect(MATURE.towerTop).toBeGreaterThanOrEqual(11);
    expect(MATURE.towerTop).toBeLessThanOrEqual(15);
    expect(MATURE.anvil[1] - MATURE.anvil[0]).toBeGreaterThanOrEqual(50);
    expect(MATURE.anvil[1] - MATURE.anvil[0]).toBeLessThanOrEqual(200);
    // wall cloud 1–4 km across (Spec 11: 2.8 km); the mesocyclone's 4 km is inside the glossary's 2–10 km
    const s = storm("Classic", 60, 0);
    expect(2 * s.st.sk.wall[2]).toBeGreaterThanOrEqual(1);
    expect(2 * s.st.sk.wall[2]).toBeLessThanOrEqual(4);
    // the growing top rises 5–10 m/s
    const ascent = ((growthSimple(21, 6, null).towerTop - growthSimple(0, 6, null).towerTop) * 1000) / (21 * 60);
    expect(ascent).toBeGreaterThanOrEqual(5);
    expect(ascent).toBeLessThanOrEqual(10);
    // first echo 10–20 min after the first tower; the anvil by 20–30 min; rotation organised by 20–60 min
    const first = [...Array(60).keys()].find((m) => growthSimple(m, 6, null).precipK > 0)!;
    expect(first).toBeGreaterThanOrEqual(10);
    expect(first).toBeLessThanOrEqual(20);
    const anvil = [...Array(60).keys()].find((m) => growthSimple(m, 6, null).towerTop >= 11.5)!;
    expect(anvil).toBeGreaterThanOrEqual(20);
    expect(anvil).toBeLessThanOrEqual(30);
    const spun = [...Array(90).keys()].find((m) => growthSimple(m, 6, null).spin >= 0.99)!;
    expect(spun).toBeGreaterThanOrEqual(20);
    expect(spun).toBeLessThanOrEqual(60);
    // the RFD descends 5–25 min before tornadogenesis; a wall cloud lowers 10–20 min ahead of it
    const rfd = [...Array(90).keys()].find((m) => growthSimple(m, 6, null).rfd > 0)!;
    expect(LCS.torStart - rfd).toBeGreaterThanOrEqual(5);
    expect(LCS.torStart - rfd).toBeLessThanOrEqual(25);
    expect(LCS.torStart - LCS.wallStart).toBeGreaterThanOrEqual(10);
    expect(LCS.torStart - LCS.wallStart).toBeLessThanOrEqual(20);
    // a supercell lives one to several hours
    expect(LCS.end).toBeGreaterThanOrEqual(60);
    expect(LCS.end).toBeLessThanOrEqual(240);
  });
});

describe("Phase 9 validation — radar (Spec 20) against published values", () => {
  test("RADAR-02 (validation): beam height matches the 4/3-earth formula (Doviak & Zrnić 2.28b) within 0.1 %", () => {
    const ke = (4 / 3) * 6371, th = (0.5 * Math.PI) / 180;
    for (const r of [25, 50, 100, 150]) {
      const exact = Math.sqrt(r * r + ke * ke + 2 * r * ke * Math.sin(th)) - ke;
      expect(Math.abs(beamHeightKm(r) - exact) / exact).toBeLessThan(0.001);
    }
  });

  test("RADAR-04 (validation): couplet Vrot at 50 km against T17 — no tornado under 20 m/s, an EF4 over 30 m/s (BL-036)", () => {
    const quiet = storm("Classic", 60, 0);
    const ef4 = storm("Classic", 60, 80);
    const v0 = vrot(values(quiet, "Velocity", siteAt(quiet, 50)), quiet.st.torPos[0], quiet.st.torPos[1], 1);
    const v4 = vrot(values(ef4, "Velocity", siteAt(ef4, 50)), ef4.st.torPos[0], ef4.st.torPos[1], 1);
    expect(v4).toBeGreaterThan(30);
    // measured 23.7 m/s with no tornado (the mesocyclone, RFD surge and texture alone): BL-036
    expect(v0).toBeLessThan(20);
  });

  test("RADAR-05 (validation): no folds kept for an EF1–2 couplet; a violent one keeps some at 50 km", () => {
    const jumps = (torV: number): number => {
      const s = storm("Classic", 60, torV);
      const v = values(s, "Velocity", siteAt(s, 50));
      const [tx, ty] = s.st.torPos;
      let n = 0;
      for (let y = ty - 1.5; y <= ty + 1.5; y += km)
        for (let x = tx - 1.5; x <= tx + 1.5; x += km) {
          const a = v[px(x, y)]!;
          if (Math.abs(a - v[px(x + km, y)]!) > 40 || Math.abs(a - v[px(x, y + km)]!) > 40) n++;
        }
      return n;
    };
    expect(jumps(45)).toBe(0);
    expect(jumps(110)).toBeGreaterThan(0);
  });

  test("RADAR-08/09 (validation): rain ρhv 0.97–0.99; a destroyed town's TDS has ρhv < 0.8 and Z > 45 dBZ (Ryzhkov 2005)", () => {
    const s = storm("Classic", 60, 80);
    const site = siteAt(s, 50);
    const [tx, ty] = s.st.torPos;
    const c0 = values(s, "Correlation coefficient", site);
    const z0 = values(s, "Reflectivity", site);
    const rain: number[] = [];
    for (let k = 0; k < c0.length; k++) if (z0[k]! >= 30 && z0[k]! < 50 && !isNaN(c0[k]!)) rain.push(c0[k]!);
    rain.sort((a, b) => a - b);
    expect(rain[rain.length >> 1]!).toBeGreaterThanOrEqual(0.97);
    expect(rain[rain.length >> 1]!).toBeLessThanOrEqual(0.99);
    const toStorm = (x: number, _y: number, z: number): [number, number] => [x, z];
    const pieces = Array.from({ length: 1000 }, (_, i) => {
      const r = 0.05 + 0.25 * ((i * 0.618) % 1);
      return { pos: { x: tx + r * Math.cos(i), y: 200 + (i % 600), z: ty + r * Math.sin(i) }, resting: false, represents: 10, kind: ["shingle", "siding", "chunk", "wood"][i % 4]!, def: { dims: [0.5, 0.3, 0.02] } };
    });
    const D = debrisEcho(pieces, toStorm, site, [tx, ty]);
    const c = values(s, "Correlation coefficient", site, { debris: D });
    const z = values(s, "Reflectivity", site, { debris: D });
    expect(c[px(tx, ty)]!).toBeLessThan(0.8);
    expect(z[px(tx, ty)]!).toBeGreaterThan(45);
  });

  test("RADAR-09 (validation): with no airborne debris the tornado raises no echo of its own (BL-037)", () => {
    // the same storm with and without the precipitation field's drawn debris ball; no debris pieces
    const a = storm("Classic", 60, 60);
    const b = storm("Classic", 60, 60, { noBall: true });
    const [tx, ty] = a.st.torPos;
    const za = values(a, "Reflectivity", siteAt(a, 50))[px(tx, ty)]!;
    const zb = values(b, "Reflectivity", siteAt(b, 50))[px(tx, ty)]!;
    // measured 39.9 against 14.0 dBZ: BL-037
    expect(za - (isNaN(zb) ? 5 : zb)).toBeLessThan(3);
  });
});
