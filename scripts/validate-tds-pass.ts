/**
 * Phase 12 validation: RADAR-13 (Spec 20 v1.6) in the real town pass, not a steady lofting rate.
 * The benchmark's EF4 town pass (Spec 18 v1.5: the storm's winds, suction vortices, lofting), with
 * the storm's own state and frame (as the sim's loop makes them). Every few seconds it bins the
 * airborne debris as the app's radar does and scans at 50 and 95 km:
 *   - the signature's area (CC < 0.8 and Z > 45 dBZ, less what the storm alone gives) with every
 *     piece, with only the flying ones (what v1.4's cloud-base removal leaves) and with only the
 *     aloft pool;
 *   - the aloft debris's centre (weighted by backscatter), from the tornado, along the storm's
 *     motion and to its left, and the ground velocity it moves at;
 *   - the debris echo's top: the highest 500 m layer holding a 1 km² column over 30 / 45 dBZ;
 *   - the backscatter beyond the radar's 12 km debris grid.
 * Records only.
 *   npx tsx scripts/validate-tds-pass.ts [--s 600] [--every 15] [--storm Classic|LP|HP] [--no-lofting] [--seed 1]
 */
import { BENCH_SCENES, sceneStart } from "../src/bench/bench";
import { debrisEcho, radarPixels, RADAR_CENTER, RADAR_SPAN_KM, type RadarMode } from "../src/core/radar";
import { DEBRIS_GRID, radarDebris, reflectivity, wetReflectivity } from "../src/core/radar/debris";
import { growthSimple, LCS, PGRID, precipGrid, PRESETS, stormAt, stormLife } from "../src/core/storm";
import type { Piece } from "../src/core/debris/piece";
import { createSim } from "../src/sim/loop";
import { stormFrameAngle, worldToStormKm } from "../src/sim/stormFrame";
import { initRapier } from "../src/sim/structureWorld";
import { defaultParams } from "../src/sim/types";

await initRapier();
const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const S = Number(opt("--s") ?? 600);
const EVERY = Number(opt("--every") ?? 15);
const TYPE = (opt("--storm") ?? "Classic") as "Classic" | "LP" | "HP";
const LOFT = !args.includes("--no-lofting");
const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
const seed = Number(opt("--seed") ?? scene.seed);
const P = { ...defaultParams(), ...scene.params, stormType: TYPE };
const sim = createSim({ start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: LOFT }, seed, { ...scene.params, stormType: TYPE });

const W = 320, km = RADAR_SPAN_KM / W, N = PGRID.n * PGRID.n;
const echo = new Float32Array(N), slot = new Float32Array(N), vis = new Float32Array(N);
const px = (x: number, y: number): number => Math.floor((RADAR_CENTER[1] - y) / km + W / 2) * W + Math.floor((x - RADAR_CENTER[0]) / km + W / 2);
const LIFE = P.tUp + P.tMature + P.tRope;
const ZE = (0.107 ** 4 / (Math.PI ** 5 * 0.93)) * 1e18; // products.ts ZE_PER_ETA

// each piece once (one that rejoins the tornado's inflow can rise past the cloud base again)
const up = new Set<Piece>();
let lofted = 0;
let loftedKg = 0;
sim.observe({
  debrisGone: (p, why) => {
    if (why !== "lofted" || up.has(p)) return;
    up.add(p);
    lofted++;
    loftedKg += p.def.mass * p.represents;
  },
});

const sigma = (p: Piece) => {
  const d = p.def.dims;
  return 0.5 * d[0]! * d[1]! * (p.water ? wetReflectivity(p.kind, d, p.water, p.pos.y) : reflectivity(p.kind, d[2]!)) * p.represents;
};
const airborne = (p: Piece) => !p.resting && !p.grounded && !p.hidden && p.pos.y >= 2;

console.log(`EF4 town pass, seed ${seed}, ${TYPE} storm, lofting ${LOFT ? "on" : "off"}; areas km² (CC < 0.8 and Z > 45 dBZ, less the storm's own)`);
console.log("t s | lofted n, t | aloft n, light n | A50 all / flying / aloft | A95 all / flying / aloft | CC min 50 / 95 | aloft centre: along, left of the tornado km; along the ground km | echo top 30 / 45 dBZ km, highest km | σ off grid %, held %");
let prev: { t: number; x: number; z: number } | null = null;
let p0: { x: number; z: number } | null = null;
for (let t = EVERY; t <= S + 1e-9; t += EVERY) {
  while (sim.time < t - 1e-9) sim.advance(Math.min(1 / 60, t - sim.time));
  const s = sim.snapshot.tornado;
  const c = s.center;
  // the storm's state and frame now, as loop.ts's stormFrameNow makes them on a straight track
  const life = stormLife(sim.time, P);
  const g = growthSimple(LCS.torStart + sim.time / 60, LIFE / 60, life);
  const a = (P.heading * Math.PI) / 180;
  const dir = { x: Math.cos(a), z: -Math.sin(a) };
  const left = { x: dir.z, z: -dir.x };
  const angle = stormFrameAngle(dir);
  const { st } = stormAt(g, life, PRESETS[TYPE], P.cloudBase / 1000, P.rMax);
  precipGrid(st, sim.time, vis, slot, echo);
  const [tx, ty] = st.torPos;
  st.torV = s.vMax;
  st.tor = { rMax: s.rMax, alpha: s.alpha, reach: 1.5, rotation: 1 };
  const toStorm = (x: number, _y: number, z: number): [number, number] => {
    const [e, n] = worldToStormKm(x - c.x, z - c.z, angle);
    return [tx + e, ty + n];
  };
  const flying = sim.debris.pieces as readonly Piece[];
  const aloft = sim.debris.aloft as readonly Piece[];
  const look = (range: number) => {
    // the radar south-west of the tornado on the map's axes (the app's default bearing), in the storm frame
    const b = Math.atan2(-40, -30);
    const [se, sn] = worldToStormKm(range * 1000 * Math.cos(b), -range * 1000 * Math.sin(b), angle);
    const site: [number, number] = [tx + se, ty + sn];
    const scan = (set: Iterable<Piece> | null) => {
      const D = set ? debrisEcho(set, toStorm, site, [tx, ty]) : undefined;
      const one = (mode: RadarMode) => {
        const v = new Float32Array(W * W);
        radarPixels({ echo, slot, st, mode, site, rot: angle, W, H: W, ...(D ? { debris: D } : {}) }, undefined, v);
        return v;
      };
      // (rot 0 would be the storm frame; the pixels are north-up, so count over the whole scope)
      const cc = one("Correlation coefficient");
      const z = one("Reflectivity");
      let n = 0, mn = 2;
      for (let i = 0; i < cc.length; i++) if (z[i]! > 45) { if (cc[i]! < 0.8) n++; mn = Math.min(mn, cc[i]!); }
      return { area: n * km * km, min: mn };
    };
    const base = scan(null).area;
    const all = scan(radarDebris(flying, aloft));
    return { base, all: all.area - base, min: all.min, fly: scan(flying).area - base, up: scan(aloft).area - base };
  };
  const r50 = look(50);
  const r95 = look(95);
  let w = 0, x = 0, z = 0, off = 0, tot = 0, held = 0, light = 0, top = 0;
  const layers = new Map<string, number>();
  for (const p of radarDebris(flying, aloft)) {
    if (!airborne(p)) continue;
    const q = sigma(p);
    const [e, n] = worldToStormKm(p.pos.x - c.x, p.pos.z - c.z, angle);
    tot += q;
    if (Math.max(Math.abs(e), Math.abs(n)) > DEBRIS_GRID.size / 2) off += q;
    if (p.held) { held += q; continue; }
    top = Math.max(top, p.pos.y);
    const k = `${Math.floor(e)},${Math.floor(n)},${Math.floor(p.pos.y / 500)}`;
    layers.set(k, (layers.get(k) ?? 0) + q);
  }
  for (const p of aloft) {
    if (p.light) { light++; continue; }
    if (p.pos.y < P.cloudBase) continue;
    const q = sigma(p);
    w += q; x += q * p.pos.x; z += q * p.pos.z;
  }
  let t30 = 0, t45 = 0;
  for (const [k, q] of layers) {
    const dbz = 10 * Math.log10((ZE * q) / (1000 * 1000 * 500));
    const h = (Number(k.split(",")[2]) + 1) * 0.5;
    if (dbz >= 30) t30 = Math.max(t30, h);
    if (dbz >= 45) t45 = Math.max(t45, h);
  }
  let where = "none aloft";
  if (w > 0) {
    x /= w; z /= w;
    p0 ??= { x, z };
    const rel = { x: x - c.x, z: z - c.z };
    const al = (v: { x: number; z: number }) => (v.x * dir.x + v.z * dir.z) / 1000;
    const lf = (v: { x: number; z: number }) => (v.x * left.x + v.z * left.z) / 1000;
    const mv = prev ? { x: (x - prev.x) / (t - prev.t), z: (z - prev.z) / (t - prev.t) } : null;
    where = `${al(rel).toFixed(2)}, ${lf(rel).toFixed(2)}; ${al({ x: x - p0.x, z: z - p0.z }).toFixed(2)}, ${lf({ x: x - p0.x, z: z - p0.z }).toFixed(2)}${mv ? ` (moving ${(al(mv) * 1000).toFixed(0)}, ${(lf(mv) * 1000).toFixed(0)} m/s)` : ""}`;
    prev = { t, x, z };
  } else prev = null;
  const f2 = (v: number) => v.toFixed(2);
  console.log(
    `${t} | ${lofted}, ${(loftedKg / 1000).toFixed(0)} | ${aloft.length - light}, ${light} | ${f2(r50.all)} / ${f2(r50.fly)} / ${f2(r50.up)} | ${f2(r95.all)} / ${f2(r95.fly)} / ${f2(r95.up)} | ${f2(r50.min)} / ${f2(r95.min)} | ${where} | ${t30} / ${t45}, ${(top / 1000).toFixed(2)} | ${tot > 0 ? ((100 * off) / tot).toFixed(0) : "–"}, ${tot > 0 ? ((100 * held) / tot).toFixed(1) : "–"}`,
  );
}
sim.dispose();
