/**
 * Spec 19 — ground damage tracks. Small cores and short passes keep these fast; the preset
 * calibration (TERR-19) is in tests/validation/ground-tracks.test.ts, the cost (TERR-24) in terrain.timing.test.ts there.
 */
import { describe, expect, test } from "vitest";
import * as THREE from "three";
import { PRESETS } from "../../src/config/presets";
import { TERRAIN, TRACK } from "../../src/config/terrain";
import { z0At, isField } from "../../src/core/terrain/roughness";
import type { GroundCover, RoughnessField } from "../../src/core/terrain/roughness";
import type { Piece } from "../../src/core/debris/piece";
import { windAt } from "../../src/core/wind/windField";
import { cellLnZ0, COVER_CODE, GroundTrack, packTile, TRACK_STATE, scourRate, stateFor, strengthsOf } from "../../src/sim/groundTrack";
import type { TrackTile } from "../../src/sim/groundTrack";
import { subvortexState } from "../../src/core/wind/subvortex";
import { createSim } from "../../src/sim/loop";
import type { TornadoParams } from "../../src/sim/types";
import { peakTexels, peakWindAlpha, peakWindColor, PEAK_WIND_SCALE, soilShade, trackTexels, TrackLayer, TRACK_COLOR, SCOUR_STRIPPED } from "../../src/render/groundTrackLayer";
import { PEAK_LEGEND_MARKS } from "../../src/ui/peakWindLegend";
import { baseState, check, hspeed, noTrack } from "../helpers";

const FARM = { base: "farmland" as const, rects: [] };
/** A mature tornado heading +X along z = 0, its core reaching x = 0 at `arrive` s. */
function pass(p: Partial<TornadoParams>, untilPastM: number, o: { arrive?: number; houses?: boolean } = {}) {
  const params = { tUp: 0, tMature: 900, tRope: 0, heading: 0, turnRate: 0, ...p };
  const v = params.translationSpeed ?? 12;
  const arrive = o.arrive ?? 8;
  const sim = createSim({ buildings: o.houses ?? false, ...(o.houses ? { houses: [] } : {}), cover: FARM, start: { x: -v * arrive, z: 0 } }, 1, params);
  while (sim.time < arrive + untilPastM / v) sim.advance(1 / 30);
  return sim;
}
/** Cells across the path at x (z from −h to h, every 2 m). */
const across = (tr: GroundTrack, x: number, h: number) => {
  const out: { z: number; c: ReturnType<GroundTrack["cellAt"]> }[] = [];
  for (let z = -h + 1; z < h; z += 2) out.push({ z, c: tr.cellAt(x, z) });
  return out;
};

describe("Spec 19 — ground damage tracks", () => {
  test("TERR-15: deterministic; only cells within the active radius change; an untouched map has no tiles", () => {
    const p = { vPeak: 34, rMax: 60, translationSpeed: 12 };
    const a = pass(p, 200).snapshot.groundTrack;
    const b = pass(p, 200).snapshot.groundTrack;
    expect(a.list.length).toBeGreaterThan(0);
    expect(a.list.map((t) => [t.ti, t.tj, t.version, [...t.peak], [...t.state], [...t.dir]])).toEqual(b.list.map((t) => [t.ti, t.tj, t.version, [...t.peak], [...t.state], [...t.dir]]));
    // Every touched cell lies within the active radius of the path (z = 0).
    const R = GroundTrack.activeRadius({ center: { x: 0, z: 0 }, velocity: { x: 12, z: 0 }, vMax: 34, rMax: 60, alpha: 0.6, inflowRatio: 0.5, inflowDepth: 50, updraftMax: 30, overshoot: 1.3, zPeak: 20, rotation: 1 });
    for (const t of a.list) for (let c = 0; c < t.peak.length; c++) if (t.peak[c]! > 0) expect(Math.abs((t.tj * 64 + (Math.floor(c / 32) + 0.5) * 2))).toBeLessThanOrEqual(R + 2);
    // Too weak to reach the lowest threshold anywhere: no tiles at all.
    expect(pass({ vPeak: 5, rMax: 60, translationSpeed: 5 }, 50).snapshot.groundTrack.list.length).toBe(0);
  }, 120000);

  test("TERR-35: each kind of ground is marked in its own way, and drawn so; a cover without kinds as before", () => {
    // Strips of 64 m, one kind each, along the path of a violent core.
    const kinds = ["pasture", "rough", "hay", "wheat", "rows", "bare", "lawn", "farmland"] as const;
    const kindAt = (x: number) => kinds[((Math.floor(x / 64) % 8) + 8) % 8]!;
    const run = (cover: GroundCover) => {
      const sim = createSim({ buildings: false, cover, start: { x: -400, z: 0 } }, 1, { tUp: 0, tMature: 900, tRope: 0, heading: 0, turnRate: 0, vPeak: 85, rMax: 60, translationSpeed: 14 });
      while (sim.time < 60) sim.advance(1 / 30);
      return sim.snapshot.groundTrack;
    };
    const track = run({ base: "farmland", rects: [], land: { kindAt } });
    const plain = run(FARM);
    const S = TRACK_STATE;
    const seen = new Map<string, Set<number>>(kinds.map((k) => [k, new Set()]));
    for (const t of track.list) {
      const tex = trackTexels(t);
      const same = plain.tile(t.ti, t.tj)!;
      const { kv } = strengthsOf(t);
      const kind = kindAt(t.ti * 64);
      const turf = kind === "pasture" || kind === "lawn";
      const soil = kind === "rows" || kind === "bare";
      for (let c = 0; c < t.peak.length; c++) {
        const st = t.state[c]!;
        seen.get(kind)!.add(st);
        // The wind and the soil it takes are the same for all.
        if (t.peak[c] !== same.peak[c] || t.dose[c] !== same.dose[c]) throw new Error(`${kind}: another peak or dose`);
        if (kind === "farmland" && (st !== same.state[c] || t.cover[c] !== same.cover[c])) throw new Error("farmland changed");
        if (st < S.thinned) {
          const over = t.peak[c]! / kv[c]!;
          const want = soil ? S.standing : turf ? (over >= TRACK.lawnFlatten ? S.pushedOver : S.standing) : over >= TRACK.cropSnap ? S.snapped : over >= TRACK.cropLodge ? S.lodged : S.standing;
          if (Math.abs(over - TRACK.lawnFlatten) > 1e-3 && Math.abs(over - TRACK.cropLodge) > 1e-3 && Math.abs(over - TRACK.cropSnap) > 1e-3 && st !== want) throw new Error(`${kind} at ${over}: state ${st}, not ${want}`);
        }
        if (soil && tex[4 * c] !== 0) throw new Error(`${kind} is drawn lying flat`);
        if (tex[4 * c + 2]! >= 128 !== turf) throw new Error(`${kind}: turf or not is drawn wrong`);
      }
    }
    for (const k of kinds) expect(seen.get(k)!.has(S.bare) || seen.get(k)!.has(S.stripped), k).toBe(true);
    expect(seen.get("pasture")!.has(S.pushedOver) && seen.get("wheat")!.has(S.snapped) && seen.get("hay")!.has(S.lodged) && seen.get("rough")!.has(S.lodged)).toBe(true);
    expect(seen.get("pasture")!.has(S.lodged) || seen.get("bare")!.has(S.pushedOver) || seen.get("rows")!.has(S.lodged)).toBe(false);
    // Standing, each has its own roughness.
    for (const k of kinds) expect(cellLnZ0(S.standing, COVER_CODE[k])).toBe(Math.log(TERRAIN.z0Cover[k]));
    // The codes that tracks had before v1.11 stay.
    expect([COVER_CODE.farmland, COVER_CODE.lawn, COVER_CODE.pavement]).toEqual([0, 1, 2]);
  }, 120000);

  test("TERR-15: with suction vortices (Spec 01 v3.1) no 2 m wind beyond the active radius reaches the lowest threshold", async () => {
    const umin = Math.min(TRACK.cropLodge, TRACK.lawnFlatten) * (1 - TRACK.variation.plants);
    let near = 0;
    // a still core (the carried wind otherwise sets the reach far out), weak enough that only
    // the vortices reach the threshold, or barely more
    for (const [vMax, rMax] of [[15, 100], [16, 200], [17, 400], [18, 150], [20, 250]] as const)
      for (let N = 2; N <= 6; N += 2)
        for (const orbit of [0, 0.7, 2.9]) {
          const seed = { phase: 0.2 * N, period: new Float64Array(6).fill(1), strengthPhase: new Float64Array(6).fill(Math.PI / 2) };
          const s0 = baseState({ vMax, rMax });
          const sv = subvortexState({ ...s0, updraftMax: 1.2 }, N, orbit, seed)!;
          expect(sv.count).toBe(N);
          const s = { ...s0, subvortices: { ...sv, weight: 1 } };
          const R = GroundTrack.activeRadius(s);
          if (R > 0 && R < sv.orbitRadius + 4 * sv.coreRadius && GroundTrack.activeRadius(s0) === 0) near++;
          const from = R > 0 ? R : 0;
          for (let r = from; r <= Math.max(from, sv.orbitRadius + 5 * sv.coreRadius); r += 2)
            for (let k = 0; k < 360; k++) {
              const a = (2 * Math.PI * k) / 360;
              const v = hspeed(windAt({ x: r * Math.cos(a), y: TRACK.sampleHeight, z: r * Math.sin(a) }, s, "open"));
              check(v < umin, () => `V ${vMax} R ${rMax} N ${N} r ${r}: ${v} m/s, over ${umin}`);
            }
        }
    // some reach the threshold only in the vortices' band
    expect(near).toBeGreaterThan(5);
  }, 120_000);

  test("TERR-26: with suction vortices each cell's peak and dose follow the lattice wind of every step (peak within 2 %, dose within 10 %)", () => {
    const params = { tUp: 0, tMature: 900, tRope: 0, heading: 0, turnRate: 0, vPeak: 52, rMax: 300, updraftMax: 30, translationSpeed: 15 };
    const sim = createSim({ buildings: false, cover: FARM, start: { x: -15 * 30, z: 0 }, multiVortex: true }, 3, params);
    const L = TRACK.lattice;
    // two columns of cells across the path (x = 1 and 9 m), between lattice columns
    const xs = [1, 9];
    const zs: number[] = [];
    for (let z = -419; z < 420; z += 2) zs.push(z);
    const peak = new Float64Array(xs.length * zs.length);
    const dose = new Float64Array(xs.length * zs.length);
    // the lattice's wind under them, once a step
    const [i0, j0] = [Math.floor(xs[0]! / L), Math.floor(zs[0]! / L)];
    const nj = Math.floor(zs.at(-1)! / L) + 2 - j0;
    const lat = Array.from({ length: (Math.floor(xs.at(-1)! / L) + 2 - i0) * nj }, () => ({ x: 0, z: 0 }));
    const umin = Math.min(TRACK.cropLodge, TRACK.lawnFlatten);
    while (sim.time < 30 + 450 / 15) {
      sim.advance(sim.dt);
      const s = sim.snapshot.tornado;
      const terrain = sim.snapshot.terrain;
      if (!s.subvortices) continue;
      lat.forEach((_, n) => (lat[n] = windAt({ x: (i0 + Math.floor(n / nj)) * L, y: TRACK.sampleHeight, z: (j0 + (n % nj)) * L }, s, terrain)));
      const w = (i: number, j: number) => lat[(i - i0) * nj + j - j0]!;
      xs.forEach((x, xi) =>
        zs.forEach((z, zi) => {
          const i = Math.floor(x / L);
          const j = Math.floor(z / L);
          const tx = (x - i * L) / L;
          const tz = (z - j * L) / L;
          const a = w(i, j), b = w(i + 1, j), c = w(i, j + 1), d = w(i + 1, j + 1);
          const wx = (1 - tz) * ((1 - tx) * a.x + tx * b.x) + tz * ((1 - tx) * c.x + tx * d.x);
          const wz = (1 - tz) * ((1 - tx) * a.z + tx * b.z) + tz * ((1 - tx) * c.z + tx * d.z);
          const sp = Math.hypot(wx, wz);
          const k = xi * zs.length + zi;
          if (sp > peak[k]!) peak[k] = sp;
          if (sp >= umin) dose[k]! += scourRate(sp, 0) * sim.dt;
        }),
      );
    }
    const tr = sim.snapshot.groundTrack;
    let compared = 0;
    let worstPeak = 0;
    let doseRef = 0;
    let doseGot = 0;
    peak.forEach((truth, k) => {
      if (truth < umin * 1.05) return;
      const c = tr.cellAt(xs[Math.floor(k / zs.length)]!, zs[k % zs.length]!)!;
      worstPeak = Math.max(worstPeak, Math.abs(c.peak - truth) / truth);
      doseRef += dose[k]!;
      doseGot += c.dose;
      compared++;
    });
    expect(compared).toBeGreaterThan(300);
    // 1.0 % measured; 3.8 % without the vortex passes
    expect(worstPeak).toBeLessThan(0.02);
    expect(Math.abs(doseGot / doseRef - 1)).toBeLessThan(0.1);
  }, 120_000);

  test("TERR-16: each cell lies in its peak wind's direction; lodged rows converge on one line near the centre", () => {
    const sim = pass({ vPeak: 34, rMax: 60, translationSpeed: 12 }, 300);
    const tr = sim.snapshot.groundTrack;
    for (const x of [-40, 0, 40]) {
      const row = across(tr, x, 240).filter(({ c }) => c && c.state >= TRACK_STATE.lodged);
      expect(row.length).toBeGreaterThan(20);
      // The cross-track component of each lodged row (+ toward +z).
      const zc = row.map(({ z, c }) => ({ z, w: Math.sin(c!.dirRad) }));
      // The convergence line: where rows switch from pointing +z (south of it) to −z (north).
      let best = 0, line = 0;
      for (const { z: cut } of zc) {
        const score = zc.filter(({ z, w }) => (z < cut ? w > 0 : w < 0)).length;
        if (score > best) (best = score), (line = cut);
      }
      expect(Math.abs(line)).toBeLessThanOrEqual(60); // within R_max of the centreline
      const south = zc.filter(({ z }) => z < line);
      const north = zc.filter(({ z }) => z >= line);
      expect(south.filter(({ w }) => w > 0).length / south.length).toBeGreaterThanOrEqual(0.8);
      expect(north.filter(({ w }) => w < 0).length / north.length).toBeGreaterThanOrEqual(0.8);
    }
    // The stored direction is the 2 m wind's at the cell's peak: a lodged cell's peak is above
    // the lodging threshold, and its direction encodes to within one 1/256 turn.
    const cell = tr.cellAt(0, 30)!;
    expect(cell.peak).toBeGreaterThan(TRACK.cropLodge);
  }, 120000);

  test("TERR-17: crops lodge below the lawn's threshold; a weak (EF1) pass lodges in patches, mostly on one side (1.5×, v1.4)", () => {
    expect(TRACK.cropLodge).toBeLessThan(TRACK.lawnFlatten);
    expect(stateFor(0, TRACK.cropLodge + 1, 0)).toBe(TRACK_STATE.lodged);
    expect(stateFor(1, TRACK.cropLodge + 1, 0)).toBe(TRACK_STATE.standing);
    expect(stateFor(1, TRACK.lawnFlatten + 1, 0)).toBe(TRACK_STATE.pushedOver);
    const tr = pass({ vPeak: 26, rMax: 70, translationSpeed: 10 }, 300).snapshot.groundTrack;
    let north = 0, south = 0, cells = 0;
    for (const x of [-60, -20, 20, 60]) {
      for (const { z, c } of across(tr, x, 210)) {
        cells++;
        if (c && c.state >= TRACK_STATE.lodged) (z > 0 ? north++ : south++);
      }
    }
    expect(north + south).toBeGreaterThan(0);
    expect(north + south).toBeLessThan(cells * 0.6); // patchy, not the whole width
    expect(Math.max(north, south)).toBeGreaterThanOrEqual(1.5 * Math.min(north, south));
  }, 120000);

  test("TERR-18: scouring grows with duration and debris; none below the onset", () => {
    expect(scourRate(TRACK.scourOnset - 1, 5)).toBe(0);
    expect(scourRate(TRACK.scourOnset, 0)).toBe(0);
    expect(scourRate(70, 1)).toBeGreaterThan(scourRate(70, 0));
    expect(scourRate(80, 0)).toBeGreaterThan(scourRate(70, 0));
    const fast = pass({ vPeak: 60, rMax: 60, translationSpeed: 16 }, 200).snapshot.groundTrack;
    const slow = pass({ vPeak: 60, rMax: 60, translationSpeed: 8 }, 200).snapshot.groundTrack;
    // Cell by cell the passes sample the wind at different moments, so compare the core as a
    // whole: the slow pass scours more, and almost every cell is at least as far along.
    let fastSum = 0, slowSum = 0, n = 0, behind = 0;
    for (const x of [-30, 0, 30]) {
      for (let z = -60; z <= 60; z += 4) {
        const f = fast.cellAt(x, z);
        const s = slow.cellAt(x, z);
        if (!f || f.dose === 0) continue;
        expect(s).not.toBeNull();
        fastSum += f.dose;
        slowSum += s!.dose;
        n++;
        if (s!.state < f.state) behind++;
      }
    }
    expect(n).toBeGreaterThan(20);
    expect(slowSum).toBeGreaterThan(fastSum * 1.1);
    expect(behind / n).toBeLessThanOrEqual(0.1);
  }, 180000);

  test("TERR-20: track width follows the core's size, not its strength", () => {
    const width = (p: Partial<TornadoParams>) => {
      const tr = pass({ translationSpeed: 12, ...p }, 6 * (p.rMax ?? 100)).snapshot.groundTrack;
      let w = 0;
      for (const { c } of across(tr, 0, 1500)) if (c && c.state >= TRACK_STATE.lodged) w += 2;
      return w;
    };
    const w1 = width({ vPeak: 40, rMax: 50 });
    const w2 = width({ vPeak: 40, rMax: 100 });
    expect(w2 / w1).toBeGreaterThan(2 * 0.75);
    expect(w2 / w1).toBeLessThan(2 * 1.25);
    // Much stronger at the same size: wider, but never beyond the active radius on either side
    // (where the 2 m wind can no longer reach the weakest cell's lodging threshold).
    const w3 = width({ vPeak: 80, rMax: 50 });
    expect(w3).toBeGreaterThanOrEqual(w1);
    const Ra = GroundTrack.activeRadius({ center: { x: 0, z: 0 }, velocity: { x: 12, z: 0 }, vMax: 80, rMax: 50, alpha: 0.6, inflowRatio: 0.5, inflowDepth: 50, updraftMax: 30, overshoot: 1.3, zPeak: 20, rotation: 1 });
    expect(w3).toBeLessThanOrEqual(2 * Ra + 4);
  }, 180000);

  test("TERR-21: lodged and scoured ground lowers the roughness and raises the near-ground wind", () => {
    const sim = pass({ vPeak: 60, rMax: 60, translationSpeed: 10 }, 120, { houses: true, arrive: 10 });
    const before = sim.snapshot.terrain as RoughnessField;
    expect(isField(before)).toBe(true);
    // Run on past the next roughness update after the core has crossed x = 0.
    const t0 = sim.time;
    while (sim.time < t0 + 2.5) sim.advance(1 / 30);
    const after = sim.snapshot.terrain as RoughnessField;
    const c = sim.snapshot.groundTrack.cellAt(0, 0)!;
    expect(c.state).toBeGreaterThanOrEqual(TRACK_STATE.thinned);
    expect(z0At(after, 0, 0)).toBeLessThan(0.03 * 0.6);
    // The same storm state over the new field: stronger at 5 m on the scoured strip.
    const s = { ...sim.snapshot.tornado, center: { x: -120, z: 0 } };
    const farm = createSim({ buildings: true, houses: [], cover: FARM }, 1, { tUp: 0 }).snapshot.terrain;
    expect(hspeed(windAt({ x: 0, y: 5, z: 0 }, s, after))).toBeGreaterThan(hspeed(windAt({ x: 0, y: 5, z: 0 }, s, farm)));
  }, 180000);

  test("TERR-22: landings faster than the gouge speed leave gouges; slides leave streaks; slow landings none", () => {
    const tr = new GroundTrack(FARM);
    const piece = (x: number, z: number, mass = 10) => ({ pos: { x, y: 0.05, z }, vel: { x: 6, y: 0, z: 0 }, def: { mass, dims: [2.4, 1.2, 0.012] }, represents: 1 }) as unknown as Piece;
    tr.landing(piece(10, 10), TRACK.gougeSpeed - 0.5);
    expect(tr.cellAt(10, 10)).toBeNull();
    tr.landing(piece(10, 10), 12);
    expect(tr.cellAt(10, 10)!.mark).toBeGreaterThan(0);
    expect(tr.cellAt(10.9, 10)!.mark).toBeGreaterThan(0); // footprint
    tr.slide(piece(31, 40), 30, 40);
    expect(tr.cellAt(31, 40)!.mark).toBeGreaterThan(0);
    expect(tr.cellAt(37, 40)?.mark ?? 0).toBe(0);
  });

  test("TERR-30: pavement neither lodges nor scours, in the state or in the drawing; the grass beside it does", () => {
    const cover: GroundCover = { base: "farmland", rects: [{ x0: -2000, z0: 0, x1: 2000, z1: 2000, kind: "pavement" }] };
    const sim = createSim({ buildings: true, houses: [], cover, start: { x: -400, z: 0 } }, 1, { vPeak: 85, rMax: 100, heading: 0, translationSpeed: 12, tUp: 0 });
    while (sim.time < 50) sim.advance(1 / 30);
    const tr = sim.snapshot.groundTrack;
    let paved = 0;
    let bare = 0;
    for (const t of tr.list) {
      const tex = trackTexels(t);
      for (let c = 0; c < t.state.length; c++) {
        if (t.cover[c] === 2) {
          if (t.peak[c]! > TRACK.scourOnset * 1.2) paved++;
          expect([t.dose[c], t.state[c], tex[c * 4], tex[c * 4 + 3]]).toEqual([0, TRACK_STATE.standing, 0, 0]);
        } else if (t.state[c] === TRACK_STATE.bare && tex[c * 4 + 3]! > 200) bare++;
      }
    }
    expect(paved).toBeGreaterThan(500); // wind that scours soil, recorded as peak wind
    expect(bare).toBeGreaterThan(500);
  }, 60000);

  test("TERR-31: the scour dose has no edge at 3·R_max: far cells take their wind's dose (within 25%), pavement none", async () => {
    const { initRapier } = await import("../../src/sim/structureWorld");
    await initRapier();
    // the one preset whose wind passes the onset beyond 3·R_max beside its path, at half its size (the wind at so many
    // radii is the same; the cells and the time to cover them go with R_max cubed)
    const pr = PRESETS.find((p) => p.id === "hypothetical-400")!;
    const R = pr.params.rMax! / 2;
    const params = { ...pr.params, rMax: R, tUp: 0, tMature: 1e4, tRope: 0, heading: 0, turnRate: 0 };
    const cover = { base: "farmland" as const, rects: [{ x0: 0, z0: -4000, x1: 192, z1: 4000, kind: "pavement" as const }] };
    const sim = createSim({ buildings: false, cover, start: { x: -4 * R, z: 0 }, multiVortex: true, stormWinds: true }, 1, params);
    // the far zone's 32 m patches (their centres) on the strong side of the path
    const pts: { x: number; z: number; dose: number; near: number }[] = [];
    for (let x = -176; x < 192; x += 64) for (let z = 16 + 32 * Math.ceil((3 * R) / 32); z < 4.2 * R; z += 32) pts.push({ x, z, dose: 0, near: Infinity });
    while (sim.snapshot.tornado.center.x < 4 * R && sim.time < 300) {
      sim.advance(1 / 10);
      const s = sim.snapshot.tornado;
      for (const p of pts) {
        p.near = Math.min(p.near, Math.hypot(p.x - s.center.x, p.z - s.center.z));
        p.dose += scourRate(hspeed(windAt({ x: p.x, y: TRACK.sampleHeight, z: p.z }, s, sim.snapshot.terrain)), 0) / 10;
      }
    }
    const tr = sim.snapshot.groundTrack;
    let compared = 0, paved = 0;
    // patches the near zone never reached (a patch's corner is 23 m from its centre)
    for (const p of pts.filter((p) => p.near > 3 * R + 30 && p.dose > 1)) {
      const got = tr.cellAt(p.x, p.z)?.dose ?? 0;
      if (p.x > 0) {
        expect(got).toBe(0);
        paved++;
      } else {
        expect(Math.abs(got / p.dose - 1), `x ${p.x} z ${p.z}: ${got.toFixed(2)} against ${p.dose.toFixed(2)}`).toBeLessThan(0.25);
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(5);
    expect(paved).toBeGreaterThan(5);
    sim.dispose();
  }, 120000);

  test("TERR-23: drawing reads the track only; marks persist; lodged cells carry their direction; scour shades in stage order", () => {
    // (60 → 70 m/s with Spec 01 v4.0: a core this small has less inflow at 2 m, and bare soil needs more swirl)
    const sim = pass({ vPeak: 70, rMax: 60, translationSpeed: 12 }, 150);
    const tr = sim.snapshot.groundTrack;
    const t = tr.list[0]!;
    const snap = [...t.state].join(",");
    const tex = trackTexels(t);
    expect([...t.state].join(",")).toBe(snap); // reading changes nothing
    // Flattened cells carry their direction and a flatten amount; soil shows more at each
    // scour stage (averaged per stage: each cell has its own strength).
    const soilBy = new Map<number, number[]>();
    for (const x of tr.list) {
      const tx = trackTexels(x);
      for (let c = 0; c < x.state.length; c++) {
        if (x.state[c]! >= TRACK_STATE.lodged && x.state[c]! <= TRACK_STATE.snapped) {
          expect(tx[c * 4]).toBeGreaterThan(0);
          expect(tx[c * 4 + 1]).toBe(x.dir[c]);
        }
        if (x.state[c] === TRACK_STATE.standing && x.dose[c] === 0) expect(tx[c * 4 + 3]).toBe(0);
        (soilBy.get(x.state[c]!) ?? soilBy.set(x.state[c]!, []).get(x.state[c]!)!).push(tx[c * 4 + 3]!);
      }
    }
    const mean = (k: number) => { const v = soilBy.get(k) ?? []; return v.reduce((a, b) => a + b, 0) / Math.max(v.length, 1); };
    expect(mean(TRACK_STATE.thinned)).toBeLessThan(mean(TRACK_STATE.stripped));
    expect(mean(TRACK_STATE.stripped)).toBeLessThan(mean(TRACK_STATE.bare));
    expect(TRACK_COLOR.markMax).toBeLessThan(1);
    void tex;
    // Ground the core has left behind keeps its marks: tiles wholly behind its reach don't change.
    const reach = 3 * 60 + 64;
    const behind = () => tr.list.filter((x) => (x.ti + 1) * 64 < sim.snapshot.tornado.center.x - reach);
    const before = new Map(behind().map((x) => [x, [...x.state, ...x.mark].join(",")]));
    expect(before.size).toBeGreaterThan(0);
    const t0 = sim.time;
    while (sim.time < t0 + 20) sim.advance(1 / 30);
    for (const [x, v] of before) expect([...x.state, ...x.mark].join(",")).toBe(v);
  }, 120000);

  test("TERR-23: past the stripped dose the soil darkens with the dose up to the bare dose, so a suction vortex's loop draws darker (v1.2)", () => {
    const D = TRACK.dose;
    // one cell with the given dose, peak, strengths and cover, as the track stores it
    const cell = (dose: number, ks: number, peak = 60, kv = 1, cover = 0) =>
      ({ ti: 0, tj: 0, peak: new Float32Array([peak]), dir: new Uint8Array([0]), dose: new Float32Array([dose]), state: new Uint8Array([5]), mark: new Uint8Array([0]), cover: new Uint8Array([cover]), blockMin: new Float32Array(64), strengths: { kv: new Float32Array([kv]), ks: new Float32Array([ks]) }, version: 0 }) as unknown as Parameters<typeof trackTexels>[0];
    const shade = (dose: number, ks: number) => soilShade(trackTexels(cell(dose, ks))[3]! / 255);
    const sm = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    for (const ks of [0.8, 1, 1.2]) {
      let prev = -1;
      for (let lnD = Math.log(0.1 * D.thinned); lnD < Math.log(2.5 * D.bare); lnD += 0.02) {
        const dose = Math.exp(lnD);
        const { soil, dark } = shade(dose, ks);
        // the soil shows from 80% of the thinning dose (v1.6; to the texel's 8 bits)
        expect(Math.abs(soil - sm(Math.log(0.8 * D.thinned * ks), Math.log(D.bare * ks), lnD))).toBeLessThan(0.012);
        // no darkening up to the stripped dose, the most from the bare dose, steady between
        if (dose <= D.stripped * ks) expect(dark).toBeLessThan(0.002);
        if (dose >= D.bare * ks) expect(dark).toBeCloseTo(TRACK_COLOR.scourDark, 9);
        expect(dark).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = dark;
      }
    }
    // the loop an EF4's suction vortex scoured across its path (measured, v1.6: dose 31 against
    // 24 beside it) draws at least 8% darker
    expect((1 - shade(31, 1).dark) / (1 - shade(24, 1).dark)).toBeLessThan(0.92);
    // no darkening where only vegetation is gone
    expect(shade(0, 1)).toEqual({ soil: 0, dark: 0 });
    // the shader draws the same: its stripped point and darkening are these
    expect(TrackLayer.glslHead).toContain(`smoothstep(${SCOUR_STRIPPED.toFixed(4)}, 1.0, t.a)`);
    expect(TrackLayer.glslHead).toContain(`${TRACK_COLOR.scourDark.toFixed(3)} *`);
  });

  test("TERR-27: the peak-wind layer colours each cell by its stored peak on a fixed scale, starts off, reads the track only, and shows a suction vortex's loop (v1.3)", async () => {
    const { DEFAULT_PANEL_STATE } = await import("../../src/ui/panelDefaults");
    expect(DEFAULT_PANEL_STATE.peakWind).toBe(false);
    // a tile whose cells hold these peaks (the rest 0: no wind recorded)
    const peaks = [0, 9, 14, 17, 20, 35.3, 55, 64, 80, 101.9, 150];
    const tile = {
      ti: 0, tj: 0, peak: new Float32Array(1024), dir: new Uint8Array(1024), dose: new Float32Array(1024), state: new Uint8Array(1024),
      mark: new Uint8Array(1024), cover: new Uint8Array(1024), blockMin: new Float32Array(64), strengths: { kv: new Float32Array(1024).fill(1), ks: new Float32Array(1024).fill(1) }, version: 3,
    } as unknown as Parameters<typeof peakTexels>[0];
    peaks.forEach((v, i) => (tile.peak[i] = v));
    const px = peakTexels(tile);
    const decode = (b: number) => (b / 255) * PEAK_WIND_SCALE.encodeMax;
    peaks.forEach((v, i) => expect(Math.abs(decode(px[i]!) - Math.min(v, PEAK_WIND_SCALE.encodeMax))).toBeLessThanOrEqual(0.2 + 1e-9));
    expect(px[0]).toBe(0);
    // the scale: fixed 20–80 m/s, rising in luminance from end to end, clamped outside
    const { min, max } = PEAK_WIND_SCALE;
    expect([min, max]).toEqual([20, 80]);
    const lum = (v: number) => { const c = peakWindColor(v); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
    for (let v = min; v < max; v += 0.5) expect(lum(v + 0.5)).toBeGreaterThan(lum(v));
    expect(peakWindColor(10).equals(peakWindColor(min))).toBe(true);
    expect(peakWindColor(95).equals(peakWindColor(max))).toBe(true);
    // fades out below 20 m/s, none by 14 m/s or with no recorded wind
    expect(peakWindAlpha(0)).toBe(0);
    expect(peakWindAlpha(14)).toBe(0);
    expect(peakWindAlpha(min)).toBeCloseTo(PEAK_WIND_SCALE.opacity, 12);
    expect(peakWindAlpha(70)).toBeCloseTo(PEAK_WIND_SCALE.opacity, 12);
    for (let v = 14; v < min; v += 0.25) expect(peakWindAlpha(v + 0.25)).toBeGreaterThanOrEqual(peakWindAlpha(v));
    // a suction vortex's loop in an EF4 path (64 m/s against 55 beside it) draws clearly apart
    const a = peakWindColor(55), b = peakWindColor(64);
    expect(Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b)).toBeGreaterThan(0.15);
    // the layer reads the track only, and its atlas holds these bytes in the tile's row
    const before = [...tile.peak, ...tile.dose, ...tile.state, ...tile.mark].join(",");
    const layer = new TrackLayer();
    layer.setPeakWind(true);
    layer.sync({ list: [tile], version: 1 } as unknown as Parameters<TrackLayer["sync"]>[0]);
    expect([...tile.peak, ...tile.dose, ...tile.state, ...tile.mark].join(",")).toBe(before);
    expect(layer.uniforms.trackPeakOn.value).toBe(1);
    const atlas = layer.uniforms.trackPeak.value.image.data as Uint8Array;
    expect([...atlas.subarray(0, 1024)]).toEqual([...px]);
    layer.setPeakWind(false);
    expect(layer.uniforms.trackPeakOn.value).toBe(0);
    // the shader draws the same scale, only while the layer is on
    expect(TrackLayer.glslHead).toContain("uniform sampler2D trackPeak;");
    expect(TrackLayer.glslHead).toContain("if (trackPeakOn > 0.5)");
    for (const h of PEAK_WIND_SCALE.stops) expect(TrackLayer.glslHead).toContain(new THREE.Color(h).r.toFixed(4));
    // the legend marks the four thresholds on the same scale
    expect(PEAK_LEGEND_MARKS.map((m) => m.ms).sort((x, y) => x - y)).toEqual([TRACK.cropLodge, TRACK.lawnFlatten, TRACK.cropSnap, TRACK.scourOnset].sort((x, y) => x - y));
    for (const m of PEAK_LEGEND_MARKS) expect(m.pos).toBeCloseTo(((m.ms - min) / (max - min)) * 100, 9);
  });

  test("TERR-28: the track's edge is the weakest plants' threshold: peaks kept down to crop lodging × 0.8, the weaker plants lodging below crop lodging (v1.4)", () => {
    const umin = TRACK.cropLodge * (1 - TRACK.variation.plants);
    const tr = pass({ vPeak: 34, rMax: 60, translationSpeed: 12 }, 200).snapshot.groundTrack;
    let band = 0, lodged = 0, below = 0, wrong = 0;
    for (const t of tr.list)
      for (let c = 0; c < t.peak.length; c++) {
        const pk = t.peak[c]!;
        if (!(pk > 0)) continue;
        if (pk < umin - 1e-9) below++;
        if (pk >= TRACK.cropLodge) continue;
        band++;
        const isLodged = t.state[c]! >= TRACK_STATE.lodged;
        if (isLodged) lodged++;
        // the weaker plants, and only they, lodge below crop lodging
        if (isLodged !== pk >= TRACK.cropLodge * strengthsOf(t).kv[c]!) wrong++;
      }
    expect(below).toBe(0);
    expect(band).toBeGreaterThan(1000);
    expect(lodged).toBeGreaterThan(100);
    expect(wrong).toBe(0);
  }, 120000);

  test("TERR-28: with a storm, no 2 m wind between the active radius and 10·R_max reaches crop lodging × 0.8 (v1.4)", async () => {
    const { PRESETS } = await import("../../src/config/presets");
    const umin = Math.min(TRACK.cropLodge, TRACK.lawnFlatten) * (1 - TRACK.variation.plants);
    for (const id of ["ef2-cone", "ef3-strong", "ef4-wedge"]) {
      const p = PRESETS.find((x) => x.id === id)!;
      const sim = noTrack(createSim({ buildings: false, track: "storm", stormWinds: true, multiVortex: true }, 1, p.params)); // only the wind is read
      while (sim.time < sim.params.tUp + 60) sim.advance(0.25);
      const s = sim.snapshot.tornado;
      expect(s.storm, id).toBeTruthy();
      const R = GroundTrack.activeRadius(s);
      expect(R, id).toBeGreaterThan(0);
      for (let r = R + 10; r <= 10 * s.rMax; r += 20)
        for (let k = 0; k < 180; k++) {
          const a = (2 * Math.PI * k) / 180;
          const w = windAt({ x: s.center.x + r * Math.cos(a), y: TRACK.sampleHeight, z: s.center.z + r * Math.sin(a) }, s, "open");
          expect(hspeed(w), `${id} r ${r} of active radius ${R.toFixed(0)}`).toBeLessThan(umin);
        }
      sim.dispose();
    }
  }, 300000);

  describe("TERR-33: a track holds at hand only what the storm is at", () => {
    /** A violent little storm out along +X, back over its own way, and out again, with debris coming down far to its side. */
    const run = (keep: boolean) => {
      const tr = new GroundTrack(FARM);
      const inside = tr as unknown as { putAway: () => void; stamps: Map<number, unknown> };
      if (keep) inside.putAway = () => undefined;
      const [dt, every, speed, far] = [1 / 30, 15, 40, 5000];
      const s0 = baseState({ vMax: 62, rMax: 40, velocity: { x: speed, z: 0 } });
      const seed = { phase: 0.3, period: new Float64Array(6).fill(1), strengthPhase: new Float64Array(6).fill(Math.PI / 2) };
      const seen = { most: 0, away: new Set<TrackTile>(), back: new Set<TrackTile>(), stamps: 0 };
      for (let n = 0; n * dt * speed < 3 * far; n++) {
        const way = n * dt * speed;
        const x = way < far ? way : way < 2 * far ? 2 * far - way : way - 2 * far;
        const s = { ...s0, center: { x, z: 0 }, velocity: { x: Math.floor(way / far) === 1 ? -speed : speed, z: 0 } };
        const at = { ...s, subvortices: { ...subvortexState({ ...s0, updraftMax: 1.2 }, 3, n * dt, seed)!, weight: 1 } };
        if (n % every === 0) tr.update(every * dt, at, "open", [], n * dt);
        else tr.updateVortices(dt, at, "open", n * dt);
        if (n % 40 === 0) for (const z of [30, 700]) tr.landing({ def: { mass: 30, dims: [2, 1, 0.1] }, represents: 1, pos: { x: x + 300, y: 0, z } } as unknown as Piece, 12);
        if (n % 60 === 0)
          for (const t of tr.list) {
            if (!t.strengths && t.peak.some((v) => v > 0)) seen.away.add(t);
            else if (t.strengths && seen.away.has(t)) seen.back.add(t);
          }
        seen.most = Math.max(seen.most, tr.list.filter((t) => t.strengths).length);
        seen.stamps = Math.max(seen.stamps, inside.stamps.size);
      }
      return { tr, seen };
    };
    const [a, b] = [run(false), run(true)];
    const whole = (t: TrackTile) => [t.ti, t.tj, t.version, ...[t.peak, t.dir, t.dose, t.state, t.mark, t.cover, t.blockMin].map((v) => [...v])];

    test("TERR-33: it ends the same, to the last bit, as one that keeps everything, where the storm returned too", () => {
      expect(a.seen.back.size).toBeGreaterThan(20);
      expect(a.tr.list.some((t) => a.seen.back.has(t) && t.dose.some((d) => d > 0))).toBe(true);
      expect(b.seen.away.size).toBe(0);
      expect(a.tr.list.map(whole)).toEqual(b.tr.list.map(whole));
    });

    test("TERR-33: what is at hand doesn't grow with the way", () => {
      expect(a.seen.most).toBeLessThan(0.6 * b.seen.most);
      expect(a.seen.stamps).toBeLessThan(0.6 * b.seen.stamps);
    });

    test("TERR-33: a tile that only debris has marked is its marks, here and on its way to the picture, until wind reaches it", () => {
      const marked = a.tr.list.filter((t) => t.tj === 10);
      expect(marked.length).toBeGreaterThan(5);
      for (const t of marked) expect([t.peak, t.dose, t.state]).toEqual([marked[0]!.peak, marked[0]!.dose, marked[0]!.state]);
      expect(new Set(marked.map((t) => t.peak)).size).toBe(1);
      expect(marked[0]!.peak.every((v) => v === 0)).toBe(true);
      expect(packTile(marked[0]!, false).data.byteLength).toBe(32 * 32);
      // A copy that first gets a tile with its marks alone, then with its wind.
      const from = new GroundTrack(FARM);
      const to = new GroundTrack(FARM);
      const send = (whole: boolean) => to.receive(from.list.map((t) => structuredClone(packTile(t, whole))));
      const shown = (tr: GroundTrack) => tr.list.map((t) => [t.version, ...[t.peak, t.dir, t.dose, t.state, t.mark, t.cover, trackTexels(t), peakTexels(t)].map((v) => [...v])]);
      from.landing({ def: { mass: 30, dims: [2, 1, 0.1] }, represents: 1, pos: { x: 30, y: 0, z: 30 } } as unknown as Piece, 12);
      send(true);
      expect(shown(to)).toEqual(shown(from));
      from.update(0.5, baseState({ vMax: 62, rMax: 40, center: { x: 0, z: 0 } }), "open", [], 0);
      const known = to.list.length;
      to.receive(from.list.map((t, k) => structuredClone(packTile(t, k >= known))));
      expect(shown(to)).toEqual(shown(from));
      expect(to.list[0]!.peak.some((v) => v > 30)).toBe(true);
    });
  });
});
