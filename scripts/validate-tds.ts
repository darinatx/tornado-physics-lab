/**
 * Phase 9 validation: the tornadic debris signature (Spec 20, RADAR-09) from the sim's own debris.
 * Runs the benchmark's EF4 town pass (as the benchmark runs it since Spec 18 v1.5: the storm's
 * winds, suction vortices and lofting on) and, every few seconds, bins the airborne pieces and the
 * aloft pool (RADAR-13, Phase 12) for a radar 50 km away (the default bearing) and scans a Classic
 * storm with that tornado. Records only.
 *   npx tsx scripts/validate-tds.ts [--s 40] [--range 50]
 */
import { BENCH_SCENES, sceneStart } from "../src/bench/bench";
import { debrisEcho, radarPixels, RADAR_CENTER, RADAR_SPAN_KM, type RadarMode } from "../src/core/radar";
import { growthSimple, PGRID, precipGrid, PRESETS, stormAt } from "../src/core/storm";
import { createSim } from "../src/sim/loop";
import { initRapier } from "../src/sim/structureWorld";

await initRapier();
const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const S = Number(opt("--s") ?? 40);
const RANGE = Number(opt("--range") ?? 50);
const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
const sim = createSim({ start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: true }, scene.seed, scene.params);

const W = 320, km = RADAR_SPAN_KM / W, N = PGRID.n * PGRID.n;
const g = growthSimple(60, 6, 0.22 + 0.68 * (2 / 6));
const { st } = stormAt(g, g.life, PRESETS.Classic, 1.2, 300);
const echo = new Float32Array(N), slot = new Float32Array(N), vis = new Float32Array(N);
precipGrid(st, 0, vis, slot, echo);
const [tx, ty] = st.torPos;
const b = Math.atan2(-40, -30);
const site: [number, number] = [tx + RANGE * Math.cos(b), ty + RANGE * Math.sin(b)];
const px = (x: number, y: number): number => Math.floor((RADAR_CENTER[1] - y) / km + W / 2) * W + Math.floor((x - RADAR_CENTER[0]) / km + W / 2);
const pct = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))]! : NaN);

console.log(`EF4 town pass (seed ${scene.seed}), radar ${RANGE} km SW; Classic storm, minute 60`);
for (let t = 5; t <= S; t += 5) {
  while (sim.time < t - 1e-9) sim.advance(Math.min(1 / 60, t - sim.time));
  const snap = sim.snapshot as unknown as { tornado: { center: { x: number; z: number }; vMax: number; rMax: number; alpha?: number } };
  const c = snap.tornado.center;
  // the flying pieces and the aloft pool, as the app's radar bins them (RADAR-13)
  const pieces = [...sim.debris.pieces, ...sim.debris.aloft] as unknown as Parameters<typeof debrisEcho>[0];
  const air = [...pieces].filter((p) => !p.resting && !p.grounded && !p.hidden && p.pos.y >= 2);
  const hs = air.map((p) => p.pos.y).sort((a, b) => a - b);
  const objects = air.reduce((n, p) => n + p.represents, 0);
  // world (x east, z south) → storm frame km, the tornado at its storm position
  const toStorm = (x: number, _y: number, z: number): [number, number] => [tx + (x - c.x) / 1000, ty - (z - c.z) / 1000];
  const D = debrisEcho(pieces, toStorm, site, [tx, ty]);
  st.torV = snap.tornado.vMax;
  st.tor = { rMax: snap.tornado.rMax, alpha: 0.6, reach: 1.5, rotation: 1 }; // outer reach in core radii, as the app's
  const scan = (mode: RadarMode, withD: boolean) => {
    const v = new Float32Array(W * W);
    radarPixels({ echo, slot, st, mode, site, rot: 0, W, H: W, ...(withD && D ? { debris: D } : {}) }, undefined, v);
    return v;
  };
  const cc = scan("Correlation coefficient", true), z = scan("Reflectivity", true), z0 = scan("Reflectivity", false);
  let mn = 2, a08 = 0, dz = -99;
  for (let y = ty - 1; y <= ty + 1; y += km) for (let x = tx - 1; x <= tx + 1; x += km) {
    const k = px(x, y);
    if (!isNaN(cc[k]!)) { mn = Math.min(mn, cc[k]!); if (cc[k]! < 0.8) a08++; }
    if (!isNaN(z[k]!)) dz = Math.max(dz, z[k]! - (isNaN(z0[k]!) ? 0 : z0[k]!));
  }
  const ccBase = scan("Correlation coefficient", false);
  let a08b = 0;
  for (let y = ty - 1; y <= ty + 1; y += km) for (let x = tx - 1; x <= tx + 1; x += km) if (ccBase[px(x, y)]! < 0.8) a08b++;
  console.log(
    `t ${t}s: vMax ${snap.tornado.vMax.toFixed(0)} m/s, damaged ${sim.world.buildings.filter((q) => q.dod > 0).length}; airborne ${air.length} pieces (${objects.toFixed(0)} objects), height median ${pct(hs, 0.5).toFixed(0)} m, 90th ${pct(hs, 0.9).toFixed(0)} m, max ${(hs.at(-1) ?? 0).toFixed(0)} m; ` +
      `CC at tornado ${cc[px(tx, ty)]!.toFixed(3)}, min ${mn.toFixed(3)} within 1 km, area < 0.8 ${(a08 * km * km).toFixed(2)} km² (no debris: ${(a08b * km * km).toFixed(2)}); Z ${z[px(tx, ty)]!.toFixed(1)} dBZ, raised up to ${dz.toFixed(1)} dB by debris`,
  );
}
sim.dispose();
