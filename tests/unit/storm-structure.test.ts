/**
 * Spec 11 — storm structure: the storm model moved from the POC into src/core/storm (Phase 9,
 * slice A). The rendering criteria (STORM-02, -07, -08, -12, -13) are tested with slice B.
 */
import { describe, expect, test } from "vitest";
import {
  coldPool,
  growthSimple,
  LCS,
  MATURE,
  PGRID,
  precipFields,
  precipGrid,
  PRESETS,
  skeleton,
  stormAt,
  windBase,
  type PresetName,
  type StormState,
} from "../../src/core/storm";

/** The radar's reflectivity mapping (Spec 20), to read the echo in dBZ. */
const dbz = (p: number): number => 8 + 62 * (1 - Math.exp(-1.5 * p));
const mature = (life: number, name: PresetName): StormState =>
  stormAt({ ...MATURE, min: 0, stage: "", life }, life, PRESETS[name], PRESETS[name].baseH, 300).st;
const N = PGRID.n * PGRID.n;

describe("Spec 11 — storm structure", () => {
  test("STORM-01: features follow the structure: moving the rain core moves only the core", () => {
    const p = PRESETS.Classic;
    const a = skeleton(0.4, p);
    const b = skeleton(0.4, { ...p, coreDist: p.coreDist + 2 });
    expect(b.core).not.toEqual(a.core);
    expect(b.updraft).toEqual(a.updraft);
    expect(b.ffgf).toEqual(a.ffgf);
    expect(b.rfgf).toEqual(a.rfgf);
    expect(b.wall).toEqual(a.wall);
    // the flanking-line towers stand on the rear-flank gust front
    a.towers.forEach((t, i) => expect([t[0], t[1]]).toEqual(a.rfgf[i + 1]));
    // the wall cloud moves with the tornado as it drifts rearward in occlusion
    const s0 = mature(0.4, "Classic");
    const s1 = mature(0.9, "Classic");
    expect(s1.sk.wall[0] - s0.sk.wall[0]).toBeCloseTo(s1.torPos[0] - s0.torPos[0], 9);
    expect(s1.sk.wall[1] - s0.sk.wall[1]).toBeCloseTo(s1.torPos[1] - s0.torPos[1], 9);
  });

  test("STORM-03: one precipitation source; the hook ends at the tornado", () => {
    const s = mature(0.4, "Classic");
    const rain = new Float32Array(N);
    const slot = new Float32Array(N);
    const echo = new Float32Array(N);
    precipGrid(s, 12, rain, slot, echo);
    for (const k of [0, 1234, 80_200, 120_399, N - 1]) {
      const i = k % PGRID.n;
      const j = Math.floor(k / PGRID.n);
      const d = PGRID.size / PGRID.n;
      const f = precipFields(PGRID.x0 + (i + 0.5) * d, PGRID.y0 + (j + 0.5) * d, s, 12);
      expect([echo[k], slot[k], rain[k]]).toEqual([Math.fround(f[0]), Math.fround(f[1]), Math.fround(f[2])]);
    }
    // the hook's tip: heavy rain within 0.6 km of the tornado
    let at = 0;
    for (let r = 0; r <= 0.6; r += 0.1)
      for (let a = 0; a < 2 * Math.PI; a += 0.5)
        at = Math.max(at, precipFields(s.torPos[0] + r * Math.cos(a), s.torPos[1] + r * Math.sin(a), s, 0)[0]);
    expect(dbz(at)).toBeGreaterThan(40);
  });

  /** Clear-slot area (km², slot > 0.3) and its centroid relative to the tornado (km). */
  const slotOf = (s: StormState): { area: number; cx: number; cy: number } => {
    let n = 0;
    let sx = 0;
    let sy = 0;
    for (let x = -10; x < 10; x += 0.1)
      for (let y = -10; y < 10; y += 0.1)
        if (precipFields(x, y, s, 0)[1] > 0.3) {
          n++;
          sx += x;
          sy += y;
        }
    return { area: n * 0.01, cx: n ? sx / n - s.torPos[0] : NaN, cy: n ? sy / n - s.torPos[1] : NaN };
  };

  test("STORM-04: the clear slot lies inside the hook's curl and widens as the hook wraps", () => {
    expect(slotOf(mature(0.1, "Classic")).area).toBe(0); // before the RFD
    const a = slotOf(mature(0.3, "Classic"));
    const b = slotOf(mature(0.8, "Classic"));
    expect(a.area).toBeGreaterThan(1);
    expect(b.area).toBeGreaterThan(1.5 * a.area);
    // inside the curl: within ~2.5 km of the tornado, on its rear (west) side
    for (const c of [a, b]) {
      expect(Math.hypot(c.cx, c.cy)).toBeLessThan(2.5);
      expect(c.cx).toBeLessThan(0);
    }
  });

  test("STORM-05: presets change only values; LP has no hook, HP the widest wrap", () => {
    expect(Object.keys(PRESETS.LP).sort()).toEqual(Object.keys(PRESETS.Classic).sort());
    expect(Object.keys(PRESETS.HP).sort()).toEqual(Object.keys(PRESETS.Classic).sort());
    expect(PRESETS.LP.hookAmp).toBe(0);
    expect(PRESETS.LP.baseH).toBeGreaterThan(PRESETS.Classic.baseH);
    expect(PRESETS.Classic.baseH).toBeGreaterThan(PRESETS.HP.baseH);
    expect(PRESETS.HP.hookWrap).toBeGreaterThan(PRESETS.Classic.hookWrap);
    // the echo round the tornado (1-3 km): bearings with > 30 dBZ, of 72
    const cover = (name: PresetName): number => {
      const s = mature(0.4, name);
      let n = 0;
      for (let k = 0; k < 72; k++) {
        const a = (k * Math.PI) / 36;
        let m = 0;
        for (let r = 1; r <= 3; r += 0.25) m = Math.max(m, precipFields(s.torPos[0] + r * Math.cos(a), s.torPos[1] + r * Math.sin(a), s, 0)[0]);
        if (dbz(m) > 30) n++;
      }
      return n;
    };
    const [lp, cl, hp] = [cover("LP"), cover("Classic"), cover("HP")];
    expect(lp).toBe(0); // no hook
    expect(cl).toBeGreaterThan(36); // a hook round more than half the mesocyclone
    expect(hp).toBe(72); // the kidney echo: the mesocyclone wrapped all round
    // HP: rain-wrapped, no clear slot to see
    expect(slotOf(mature(0.4, "HP")).area).toBe(0);
  });

  test("STORM-06: the full life cycle's stages at their key minutes", () => {
    const g = (m: number) => growthSimple(m, 6, null);
    expect(g(0).towerTop).toBeCloseTo(2.7, 6);
    expect(g(6).towerTop).toBeCloseTo(5, 6);
    expect(g(21).towerTop).toBeCloseTo(11.6, 6);
    expect(g(30).towerTop).toBeCloseTo(12, 6);
    expect(g(5).inflowK).toBe(0);
    expect(g(18).inflowK).toBe(1);
    expect(g(9).spin).toBe(0);
    expect(g(30).spin).toBe(1);
    expect(g(21).overshoot).toBe(0);
    expect(g(27).overshoot).toBe(1);
    expect(g(17).rainGround).toBe(0);
    expect(g(21).rainGround).toBe(1);
    expect(g(22).precipK).toBeCloseTo(0.25, 6);
    expect(g(32).precipK).toBe(1);
    expect(g(36).rfd).toBe(0);
    expect(g(50).rfd).toBe(1);
    expect(g(LCS.wallStart).life).toBe(0);
    expect(g(LCS.torStart).life).toBeCloseTo(0.22, 9);
    expect(LCS.torStart).toBe(58);
    expect(g(LCS.decayStart).decay).toBe(0);
    expect(g(120).decay).toBe(1);
    expect(g(LCS.end + 10).min).toBe(LCS.end);
    expect(g(3).stage).toMatch(/Towering cumulus/);
    expect(g(60).stage).toBe("Tornado");
    expect(g(70).stage).toMatch(/occluded/);
    expect(g(100).stage).toMatch(/Decay/);
    expect(g(115).stage).toMatch(/Dissipating/);
    // the tornado stage follows the sim's own tornado clock while it runs
    expect(growthSimple(60, 6, 0.5).life).toBe(0.5);
  });

  test("STORM-09: low-level rotation: none before the tower rotates, ~30 % once it does, full after the RFD, fading in decay", () => {
    const low = (m: number): StormState => {
      const g = growthSimple(m, 6, null);
      return stormAt(g, g.life, PRESETS.Classic, 1.2, 300).st;
    };
    expect(low(3).lowMesoK).toBe(0);
    expect(low(30).lowMesoK).toBeCloseTo(0.3, 6);
    expect(low(55).lowMesoK).toBe(1);
    expect(low(55).rfdWindK).toBe(1);
    expect(low(30).rfdWindK).toBe(0);
    expect(low(110).lowMesoK!).toBeLessThan(0.05);
    expect(low(125).lowMesoK).toBe(0);
    expect(low(125).rfdWindK).toBe(0);
    // and the mesocyclone's wind follows it: no rotation at the base before the tower spins (the
    // tangential wind east and west of the centre is the same; only the updraft's inflow differs)
    const tangential = (s: StormState): number => windBase(1, 0, s)[1] - windBase(-1, 0, s)[1];
    expect(Math.abs(tangential(low(3)))).toBeLessThan(1e-9);
    // 1 km out in the 2 km Rankine core, east minus west is mesoV × the low-level fraction
    expect(tangential(low(30))).toBeCloseTo(0.3 * low(30).mesoV, 6);
  });

  test("STORM-10: the cold pool replaces the environment's wind, follows the rain, and has a sharp edge", () => {
    const s = mature(0.4, "Classic");
    // inside it (cp = 1) the wind is the outflow's, not the environment's plus the outflow's
    const out: [number, number, number] = [1, -7, 3];
    const env: [number, number, number] = [0, 0, 0];
    const [ui, vi] = windBase(5, 5, s, () => out);
    const [ue, ve] = windBase(5, 5, s, () => env);
    expect(ui - ue).toBeCloseTo(-7 - 1.5, 9);
    expect(vi - ve).toBeCloseTo(3 - 15, 9);
    // from the rain: under heavy rain (> 45 dBZ) it is fully there, outside the rain it isn't
    const g = new Float32Array(N);
    precipGrid(s, 0, new Float32Array(N), undefined, g);
    const c = coldPool(g);
    let inS = 0;
    let inN = 0;
    let outS = 0;
    let outN = 0;
    for (let j = 0; j < c.n; j++)
      for (let i = 0; i < c.n; i++) {
        const p = g[2 * j * PGRID.n + 2 * i]!;
        if (dbz(p) > 45) {
          inS += c.cp[j * c.n + i]!;
          inN++;
        } else if (p === 0) {
          outS += c.cp[j * c.n + i]!;
          outN++;
        }
      }
    expect(inS / inN).toBeGreaterThan(0.95);
    expect(outS / outN).toBeLessThan(0.01);
    // its forward-flank edge (the gust front, south side): 10 %→90 % within ~1 km, never over 2 km
    const widths: number[] = [];
    for (let x = 0; x <= 15; x += 1) {
      const i = Math.floor((x - PGRID.x0) / c.d);
      let j0 = -1;
      for (let j = 0; j < c.n; j++) {
        const v = c.cp[j * c.n + i]!;
        if (j0 < 0 && v >= 0.1) j0 = j;
        if (j0 >= 0 && v >= 0.9) {
          widths.push((j - j0) * c.d);
          break;
        }
      }
    }
    widths.sort((a, b) => a - b);
    expect(widths.length).toBe(16);
    expect(widths[Math.floor(widths.length / 2)]!).toBeLessThanOrEqual(1.0);
    expect(widths[widths.length - 1]!).toBeLessThanOrEqual(2.0);
  });

  test("STORM-11: determinism: the same inputs give the same storm and fields", () => {
    const g = growthSimple(47.3, 6, null);
    const a = stormAt(g, g.life, PRESETS.HP, 0.9, 420);
    const b = stormAt(g, g.life, PRESETS.HP, 0.9, 420);
    expect(a).toEqual(b);
    const fa = new Float32Array(N);
    const fb = new Float32Array(N);
    precipGrid(a.st, 300, fa);
    precipGrid(b.st, 300, fb);
    expect(fa).toEqual(fb);
  });
});
