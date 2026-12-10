/**
 * Phase 9 validation: measurements of the storm (Spec 11) and the radar (Spec 20) against
 * published values. Records only; changes nothing. `npx tsx scripts/validate-storm.ts`.
 */
import { debrisEcho, radarPixels, RADAR_CENTER, RADAR_SPAN_KM, beamHeightKm, mdsDbz, type RadarMode, type RadarScan } from "../src/core/radar";
import { growthSimple, LCS, PGRID, precipGrid, PRESETS, stormAt, type PresetName } from "../src/core/storm";

const W = 320;
const km = RADAR_SPAN_KM / W;
const N = PGRID.n * PGRID.n;
const dbzOf = (p: number): number => (p > 0 ? 8 + 62 * (1 - Math.exp(-1.5 * p)) : -10);

function storm(preset: PresetName, min: number, torV: number, rMax = 200, noBall = false) {
  const g = growthSimple(min, 6, min >= 58 && min < 64 ? 0.22 + 0.68 * ((min - 58) / 6) : null);
  const { st } = stormAt(g, g.life, PRESETS[preset], PRESETS[preset].baseH, rMax);
  if (noBall) st.torStrength = 0;
  st.torV = torV;
  st.tor = { rMax, alpha: 0.6, reach: 3000, rotation: 1 };
  const vis = new Float32Array(N), slot = new Float32Array(N), echo = new Float32Array(N);
  precipGrid(st, 0, vis, slot, echo);
  return { st, echo, slot, g };
}
type S = ReturnType<typeof storm>;
/** A site `rangeKm` from the tornado, toward the SW (the default bearing). */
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
function couplet(v: Float32Array, cx: number, cy: number, r: number) {
  let lo = Infinity, hi = -Infinity, lp = [0, 0], hp = [0, 0];
  for (let y = cy - r; y <= cy + r; y += km)
    for (let x = cx - r; x <= cx + r; x += km) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      const q = v[px(x, y)]!;
      if (isNaN(q)) continue;
      if (q < lo) { lo = q; lp = [x, y]; }
      if (q > hi) { hi = q; hp = [x, y]; }
    }
  return { vrot: (hi - lo) / 2, dv: hi - lo, diam: Math.hypot(hp[0]! - lp[0]!, hp[1]! - lp[1]!), lo, hi };
}
const f1 = (x: number) => x.toFixed(1);

console.log("== Couplet Vrot (m/s) at the 0.5° tilt, Classic, minute 60 (Thompson et al. 2017: Vrot ≥ 20 m/s separates EF2+; > 30 m/s almost all EF3+; non-tornadic circulations uncommon above ~35 m/s)");
for (const range of [25, 50, 90]) {
  const row: string[] = [];
  for (const torV of [0, 35, 45, 55, 67, 80, 95]) {
    const s = storm("Classic", 60, torV);
    const site = siteAt(s, range);
    const v = values(s, "Velocity", site);
    const c1 = couplet(v, s.st.torPos[0], s.st.torPos[1], 1.0);
    const c2 = couplet(v, s.st.torPos[0], s.st.torPos[1], 2.5);
    row.push(`torV ${torV}: Vrot ${f1(c1.vrot)} (r≤1 km, Ø ${c1.diam.toFixed(2)} km), ${f1(c2.vrot)} (r≤2.5)`);
  }
  console.log(`range ${range} km:\n  ` + row.join("\n  "));
}
// the mesocyclone alone: break it down
{
  const s = storm("Classic", 60, 0);
  const site = siteAt(s, 50);
  const v = values(s, "Velocity", site);
  const sr = values(s, "Storm-relative velocity", site);
  console.log("meso only, 50 km, round the meso centre (0,0): Vrot r≤2.5", f1(couplet(v, 0, 0, 2.5).vrot), "SRV", f1(couplet(sr, 0, 0, 2.5).vrot), "lowMesoK", s.st.lowMesoK?.toFixed(2), "mesoV", s.st.mesoV.toFixed(1));
  for (const m of [12, 30, 40, 50, 100]) {
    const q = storm("Classic", m, 0);
    const vq = values(q, "Velocity", siteAt(q, 50));
    console.log(`  minute ${m}: Vrot(r≤2.5 km round the meso) ${f1(couplet(vq, 0, 0, 2.5).vrot)}, lowMesoK ${q.st.lowMesoK?.toFixed(2)}`);
  }
}

console.log("\n== Debris ball in the precipitation field (Spec 20: debris echo only from the sim's airborne pieces)");
for (const m of [58.5, 60, 62, 63.5]) {
  const a = storm("Classic", m, 60), b = storm("Classic", m, 60, 200, true);
  const [tx, ty] = a.st.torPos;
  let maxA = -99, maxB = -99;
  for (let y = ty - 0.4; y <= ty + 0.4; y += 0.05) for (let x = tx - 0.4; x <= tx + 0.4; x += 0.05) {
    const i = Math.floor((x - PGRID.x0) / (PGRID.size / PGRID.n)), j = Math.floor((y - PGRID.y0) / (PGRID.size / PGRID.n));
    maxA = Math.max(maxA, dbzOf(a.echo[j * PGRID.n + i]!));
    maxB = Math.max(maxB, dbzOf(b.echo[j * PGRID.n + i]!));
  }
  const za = values(a, "Reflectivity", siteAt(a, 50)), zb = values(b, "Reflectivity", siteAt(b, 50));
  const ca = values(a, "Correlation coefficient", siteAt(a, 50));
  console.log(`minute ${m}: torStrength ${a.st.torStrength.toFixed(2)} rope ${a.st.rope.toFixed(2)}; echo grid at the tornado ${f1(maxA)} dBZ with the ball, ${f1(maxB)} without; scope ${f1(za[px(tx, ty)]!)} vs ${f1(zb[px(tx, ty)]!)} dBZ; CC there ${ca[px(tx, ty)]!.toFixed(3)} (no debris pieces)`);
}

console.log("\n== Presets (minute 60, echo grid, no speckle): max dBZ, area ≥ 40 / ≥ 50 dBZ (km²), echo area ≥ 20 dBZ");
for (const p of ["LP", "Classic", "HP"] as PresetName[]) {
  const s = storm(p, 60, 0);
  let mx = -99, a20 = 0, a40 = 0, a50 = 0, a60 = 0;
  const cell = (PGRID.size / PGRID.n) ** 2;
  for (const q of s.echo) {
    const z = dbzOf(q);
    mx = Math.max(mx, z);
    if (z >= 20) a20 += cell;
    if (z >= 40) a40 += cell;
    if (z >= 50) a50 += cell;
    if (z >= 60) a60 += cell;
  }
  const v = values(s, "Velocity", siteAt(s, 50));
  console.log(`${p}: base ${PRESETS[p].baseH} km, max ${f1(mx)} dBZ, ≥20: ${a20.toFixed(0)}, ≥40: ${a40.toFixed(0)}, ≥50: ${a50.toFixed(0)}, ≥60: ${a60.toFixed(0)} km²; meso Vrot (r≤2.5, no tornado) ${f1(couplet(v, 0, 0, 2.5).vrot)} m/s`);
}

console.log("\n== CC in the debris signature, Classic minute 60, 50 km, EF4 (80 m/s)");
{
  const s = storm("Classic", 60, 80);
  const site = siteAt(s, 50);
  const [tx, ty] = s.st.torPos;
  const toStorm = (x: number, _y: number, z: number): [number, number] => [x, z];
  for (const [count, rep] of [[0, 0], [200, 5], [1000, 10], [4000, 20], [8000, 50]] as const) {
    const pieces = Array.from({ length: count }, (_, i) => {
      const r = 0.05 + 0.25 * ((i * 0.618) % 1);
      return { pos: { x: tx + r * Math.cos(i), y: 200 + (i % 600), z: ty + r * Math.sin(i) }, resting: false, represents: rep, kind: ["shingle", "siding", "chunk", "wood"][i % 4]!, def: { dims: [0.5, 0.3, 0.02] } };
    });
    const D = count ? debrisEcho(pieces, toStorm, site, [tx, ty]) : undefined;
    const c = values(s, "Correlation coefficient", site, { debris: D });
    const z = values(s, "Reflectivity", site, { debris: D });
    let mn = 2, n08 = 0, zmax = -99;
    for (let y = ty - 1; y <= ty + 1; y += km) for (let x = tx - 1; x <= tx + 1; x += km) {
      const q = c[px(x, y)]!;
      if (!isNaN(q)) { mn = Math.min(mn, q); if (q < 0.8) n08++; }
      zmax = Math.max(zmax, z[px(x, y)]! || -99);
    }
    console.log(`  ${count} pieces × ${rep}: CC at tornado ${c[px(tx, ty)]!.toFixed(3)}, min ${mn.toFixed(3)}, area < 0.8 ${(n08 * km * km).toFixed(2)} km², Z at tornado ${f1(z[px(tx, ty)]!)} (max ${f1(zmax)}) dBZ`);
  }
  // rain CC
  const c = values(s, "Correlation coefficient", site), z = values(s, "Reflectivity", site);
  const rain: number[] = [];
  for (let k = 0; k < c.length; k++) if (z[k]! >= 30 && z[k]! < 50 && !isNaN(c[k]!)) rain.push(c[k]!);
  rain.sort((a, b) => a - b);
  console.log(`  rain 30–50 dBZ: n ${rain.length}, median ${rain[rain.length >> 1]!.toFixed(3)}, 5th pct ${rain[Math.floor(rain.length * 0.05)]!.toFixed(3)}, share ≥ 0.97 ${(rain.filter((q) => q >= 0.97).length / rain.length).toFixed(3)}`);
}

console.log("\n== Folding: Classic minute 60, adjacent-pixel jumps > 40 m/s within 1.5 km of the tornado (fold boundaries)");
for (const range of [25, 50, 90]) {
  const row: string[] = [];
  for (const torV of [35, 55, 80, 95, 110]) {
    const s = storm("Classic", 60, torV);
    const v = values(s, "Velocity", siteAt(s, range));
    const [tx, ty] = s.st.torPos;
    let jumps = 0, over = 0;
    for (let y = ty - 1.5; y <= ty + 1.5; y += km) for (let x = tx - 1.5; x <= tx + 1.5; x += km) {
      const a = v[px(x, y)]!, b = v[px(x + km, y)]!, c = v[px(x, y + km)]!;
      if (Math.abs(a) > 27) over++;
      if (Math.abs(a - b) > 40 || Math.abs(a - c) > 40) jumps++;
    }
    row.push(`torV ${torV}: ${jumps} jump px, ${over} px |v| > V_N`);
  }
  console.log(`range ${range} km: ` + row.join("; "));
}

console.log("\n== Life cycle key minutes (growthSimple)");
for (const m of [0, 6, 10, 15, 17, 21, 22, 25, 30, 32, 36, 42, 50, 58, 98, 110, 120, 135]) {
  const g = growthSimple(m, 6, null);
  console.log(`  ${m} min: top ${g.towerTop.toFixed(1)} km, precipK ${g.precipK.toFixed(2)}, rainGround ${g.rainGround.toFixed(2)}, spin ${g.spin.toFixed(2)}, rfd ${g.rfd.toFixed(2)}, decay ${g.decay.toFixed(2)}, ${g.stage}`);
}
console.log(`  tower top ascent 0→21 min: ${(((11.6 - 2.7) * 1000) / (21 * 60)).toFixed(1)} m/s; total life ${LCS.end} min`);

console.log("\n== Beam height (0.5°, 4/3 earth): approximation vs the exact formula (Doviak & Zrnić 2.28b)");
for (const r of [25, 50, 100, 150]) {
  const ke = (4 / 3) * 6371;
  const th = (0.5 * Math.PI) / 180;
  const exact = Math.sqrt(r * r + ke * ke + 2 * r * ke * Math.sin(th)) - ke;
  console.log(`  ${r} km: ${beamHeightKm(r).toFixed(4)} vs ${exact.toFixed(4)} km (${(((beamHeightKm(r) - exact) / exact) * 100).toFixed(2)} %); MDS ${mdsDbz(r).toFixed(1)} dBZ`);
}
