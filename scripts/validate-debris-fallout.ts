/**
 * Phase 12 validation: where lofted debris falls out, against the published surveys (Snow et al.
 * 1995; Magsig & Snow 1998; Knox et al. 2013). DEB-40 stops at the 12 km map: most lofted pieces
 * leave it aloft. This runs the benchmark's EF4 town pass (as DEB-40 does), takes each lofted piece
 * where it leaves the map, and carries it on to the ground in the same winds aloft (Spec 11 v2.3's
 * `windAloft`, the storm moving steadily, Spec 04's falling speeds; below the cloud base the wind
 * at the base). Each landing is measured from the piece's house, along the track and to its left.
 * Records only.
 *   npx tsx scripts/validate-debris-fallout.ts [--s 625] [--seed 1] [--storm Classic|LP|HP]
 */
import { AIR_DENSITY } from "../src/config/atmosphere";
import { BENCH_ARRIVE_S, BENCH_SCENES, sceneStart } from "../src/bench/bench";
import { terminalSpeed, type Piece } from "../src/core/debris/piece";
import { airDensity, windAloft, type AloftStorm } from "../src/core/storm/aloft";
import { createSim } from "../src/sim/loop";
import { initRapier } from "../src/sim/structureWorld";
import { defaultParams } from "../src/sim/types";

await initRapier();
const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const S = Number(opt("--s") ?? 625);
const TYPE = (opt("--storm") ?? "Classic") as "Classic" | "LP" | "HP";
const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
const seed = Number(opt("--seed") ?? scene.seed);
const P = { ...defaultParams(), ...scene.params, stormType: TYPE };
const a = (P.heading * Math.PI) / 180;
const dir = { x: Math.cos(a), z: -Math.sin(a) };
const left = { x: dir.z, z: -dir.x };
const sim = createSim({ start: sceneStart(scene), stormWinds: true, multiVortex: true, lofting: true }, seed, { ...scene.params, stormType: TYPE });

interface Fate { from: { x: number; z: number }; top: number; /** the highest point after leaving the map */ carriedTop?: number; how: "map" | "off" | "aloft"; end?: { x: number; z: number; t: number } }
const fate = new Map<Piece, Fate>();
const born = new Map<Piece, { x: number; z: number }>();
let storm: AloftStorm | null = null;
let steps = 0;
const first2 = { light: Infinity, other: Infinity };
const top5 = { light: 0, other: 0 };
// the winds aloft the sim steps the pool with (read only)
const field = sim.debris as unknown as { stepAloft: (...x: unknown[]) => void };
const step = field.stepAloft.bind(sim.debris);
field.stepAloft = (...x: unknown[]) => {
  storm = x[1] as AloftStorm;
  step(...x);
};

/** Carry a piece that left the map on to the ground in the storm's winds (0.5 s steps). */
function carry(p: Piece, S0: AloftStorm): { x: number; z: number; t: number; top: number } {
  const S1 = { ...S0 } as { -readonly [K in keyof AloftStorm]: AloftStorm[K] };
  const x = { ...p.pos };
  const u = { x: 0, y: 0, z: 0 };
  const vt = terminalSpeed(p) * (p.fall ?? 1) * Math.sqrt(1 + (p.water ?? 0) / p.def.mass);
  const dt = 0.5;
  let t = 0;
  let top = x.y;
  while (x.y > 0 && t < 4 * 3600) {
    windAloft(S1, x.x, Math.max(x.y, S1.zb), x.z, u);
    // below the cloud base only the fall (the updraft there ends at the ground)
    const w = x.y >= S1.zb ? u.y : 0;
    x.x += u.x * dt;
    x.z += u.z * dt;
    x.y += (w - vt * Math.sqrt(AIR_DENSITY / airDensity(x.y))) * dt;
    S1.mx += S1.vx * dt; S1.mz += S1.vz * dt;
    S1.tx += S1.tvx * dt; S1.tz += S1.tvz * dt;
    t += dt;
    top = Math.max(top, x.y);
  }
  return { x: x.x, z: x.z, t, top };
}

const gone = (p: Piece) => {
  const f = fate.get(p);
  if (!f || !storm) return;
  const e = carry(p, storm);
  f.how = "off";
  f.end = { x: e.x, z: e.z, t: sim.time + e.t };
  f.carriedTop = e.top;
};
sim.observe({
  debrisGone: (p, why) => {
    if (why === "lofted" && !fate.has(p)) fate.set(p, { from: p.origin ?? { x: p.pos.x, z: p.pos.z }, top: p.pos.y, how: "aloft" });
  },
  debrisAloft: (p, why) => {
    if (why === "leftMap") gone(p);
  },
  debrisLight: (p, why) => {
    if (why === "born") born.set(p, { x: p.pos.x, z: p.pos.z });
    if (why === "lofted") fate.set(p, { from: born.get(p) ?? { x: p.pos.x, z: p.pos.z }, top: p.pos.y, how: "aloft" });
    if (why === "leftMap") gone(p);
  },
  step: () => {
    if (++steps % 12) return; // the pool steps every 0.1 s
    for (const p of sim.debris.aloft) {
      const f = fate.get(p);
      if (!f || p.pos.y <= f.top) continue;
      f.top = p.pos.y;
      const k = p.light ? "light" : "other";
      if (f.top > 2000) first2[k] = Math.min(first2[k], sim.time);
      if (sim.time <= BENCH_ARRIVE_S + 300) {
        if (p.light) top5.light = Math.max(top5.light, f.top);
        else top5.other = Math.max(top5.other, f.top);
      }
    }
  },
});
while (sim.time < S - 1e-9) sim.advance(1 / 60);
// DEB-40's measures at the end of the run
{
  const vt = (p: Piece) => terminalSpeed(p) * (p.fall ?? 1);
  const all = [...fate], other = all.filter(([p]) => !p.light);
  const offMap = (lo: number, hi: number) => { const g = all.filter(([p]) => vt(p) >= lo && vt(p) < hi); return ((100 * g.filter(([, f]) => f.how === "off").length) / g.length).toFixed(1); };
  const onMap = all.filter(([p, f]) => p.resting && f.how !== "off");
  const m = (v: number[]) => [...v].sort((p, q) => p - q)[v.length >> 1]!;
  const al = onMap.map(([p, f]) => ((p.pos.x - f.from.x) * dir.x + (p.pos.z - f.from.z) * dir.z) / 1000);
  const lf = onMap.map(([p, f]) => ((p.pos.x - f.from.x) * left.x + (p.pos.z - f.from.z) * left.z) / 1000);
  console.log(
    `DEB-40: lofted ${other.length} pieces, ${all.length - other.length} paper and insulation; top within 5 min of the core ${(top5.other / 1000).toFixed(1)} km (paper and insulation ${(top5.light / 1000).toFixed(1)}), first above 2 km ${(first2.other - BENCH_ARRIVE_S).toFixed(0)} s after it (${(first2.light - BENCH_ARRIVE_S).toFixed(0)}); ` +
      `peak height against fall speed rank ${spearman(all.map(([p]) => vt(p)), all.map(([, f]) => f.top)).toFixed(2)} (${spearman(other.map(([p]) => vt(p)), other.map(([, f]) => f.top)).toFixed(2)} without paper and insulation); ` +
      `off the map: under 4 m/s ${offMap(0, 4)}%, 4–9 ${offMap(4, 9)}%, over 9 ${offMap(9, Infinity)}%; ${onMap.length} landed on the map, median ${m(al).toFixed(1)} km along the track, ${(-m(lf)).toFixed(1)} km to its right`,
  );
}
// still aloft at the end: carried on too
for (const p of [...sim.debris.aloft]) if (fate.has(p) && !p.held && fate.get(p)!.how === "aloft") gone(p);
sim.dispose();

const med = (v: number[]) => (v.length ? [...v].sort((p, q) => p - q)[v.length >> 1]! : NaN);
/** Spearman's rank correlation (as DEB-40's test). */
function spearman(x: number[], y: number[]): number {
  const rank = (v: number[]) => {
    const r = new Array<number>(v.length);
    v.map((q, i) => [q, i] as const).sort((p, q) => p[0] - q[0]).forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const rx = rank(x), ry = rank(y), m = (x.length - 1) / 2;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (rx[i]! - m) * (ry[i]! - m); sxx += (rx[i]! - m) ** 2; syy += (ry[i]! - m) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}
const pct = (v: number[], q: number) => (v.length ? [...v].sort((p, r) => p - r)[Math.min(v.length - 1, Math.floor(q * v.length))]! : NaN);
interface Row { d: number; al: number; lf: number; deg: number; top: number; w: number; off: boolean }
const rows = (keep: (p: Piece) => boolean): Row[] =>
  [...fate].filter(([p, f]) => keep(p) && (f.end || p.resting)).map(([p, f]) => {
    const e = f.end ?? { x: p.pos.x, z: p.pos.z };
    const dx = (e.x - f.from.x) / 1000, dz = (e.z - f.from.z) / 1000;
    const al = dx * dir.x + dz * dir.z, lf = dx * left.x + dz * left.z;
    return { d: Math.hypot(dx, dz), al, lf, deg: (Math.atan2(lf, al) * 180) / Math.PI, top: Math.max(f.top, f.carriedTop ?? 0), w: p.represents, off: !!f.end };
  });
console.log(`EF4 town pass, seed ${seed}, ${TYPE} storm, ${S} s; heading ${P.heading}°; ${fate.size} pieces lofted. Landings from each piece's house (km):`);
const show = (name: string, r: Row[]) => {
  const n = r.length;
  if (!n) return console.log(`${name}: none`);
  const L = r.filter((q) => q.lf > 0).length;
  const far = [...r].sort((p, q) => q.d - p.d).slice(0, Math.max(1, Math.ceil(n / 10)));
  console.log(
    `${name}: ${n} (${r.filter((q) => q.off).length} landed off the map); distance median ${med(r.map((q) => q.d)).toFixed(1)}, 90th ${pct(r.map((q) => q.d), 0.9).toFixed(1)}, max ${Math.max(...r.map((q) => q.d)).toFixed(1)}; ` +
      `left of track ${((100 * L) / n).toFixed(0)}%; offset left median ${med(r.map((q) => q.lf)).toFixed(1)} (10th–90th ${pct(r.map((q) => q.lf), 0.1).toFixed(1)} to ${pct(r.map((q) => q.lf), 0.9).toFixed(1)}); angle left of track median ${med(r.map((q) => q.deg)).toFixed(0)}° (10th–90th ${pct(r.map((q) => q.deg), 0.1).toFixed(0)} to ${pct(r.map((q) => q.deg), 0.9).toFixed(0)}°); farthest tenth: angle ${med(far.map((q) => q.deg)).toFixed(0)}°, distance ${med(far.map((q) => q.d)).toFixed(1)}; peak height median ${(med(r.map((q) => q.top)) / 1000).toFixed(1)}, max ${(Math.max(...r.map((q) => q.top)) / 1000).toFixed(1)}`,
  );
};
const vt = (p: Piece) => terminalSpeed(p) * (p.fall ?? 1);
show("all", rows(() => true));
show("paper", rows((p) => p.kind === "paper"));
show("insulation", rows((p) => p.kind === "insulation"));
show("other debris", rows((p) => !p.light));
show("  under 1 lb (0.45 kg)", rows((p) => !p.light && p.def.mass < 0.45));
show("  over 1 lb", rows((p) => !p.light && p.def.mass >= 0.45));
show("  falling 4–9 m/s", rows((p) => !p.light && vt(p) >= 4 && vt(p) < 9));
show("  falling over 9 m/s", rows((p) => !p.light && vt(p) >= 9));
show("landed on the map (DEB-40's)", rows((p) => fate.get(p)!.how !== "off" && p.resting));
