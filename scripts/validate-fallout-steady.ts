/**
 * Phase 12 validation: which side of the track the storm's winds aloft (Spec 11 v2.3) drop debris
 * on. Tracers of each falling speed start over the ring of the EF4 wedge's core at the cloud base
 * and ride `windAloft` (the sim's own state for a mature storm, moving steadily) to the ground, as
 * Spec 04 v3.0 steps them; below the base they fall in the wind at the base. No town: seconds.
 * References: Snow et al. 1995 (Bull. Amer. Meteor. Soc. 76): of 68 reports from 31 storms 78% fell
 * left of the storm's direction and 97% along it (±10°) or left, 54% 10–35° left; heavy debris
 * mostly within 80 km, light within 145 km. Knox et al. 2013 (BAMS 94): most slightly left (~10°),
 * the farthest to the right.
 * Records only.
 *   npx tsx scripts/validate-fallout-steady.ts [--storm Classic|LP|HP] [--at 200]
 */
import { AIR_DENSITY } from "../src/config/atmosphere";
import { BENCH_SCENES } from "../src/bench/bench";
import { airDensity, windAloft, type AloftStorm } from "../src/core/storm/aloft";
import { createSim } from "../src/sim/loop";
import { defaultParams } from "../src/sim/types";

const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const TYPE = (opt("--storm") ?? "Classic") as "Classic" | "LP" | "HP";
const AT = Number(opt("--at") ?? 5);
const scene = BENCH_SCENES.find((s) => s.id === "ef4-town")!;
const P = { ...defaultParams(), ...scene.params, stormType: TYPE };
const a = (P.heading * Math.PI) / 180;
const dir = { x: Math.cos(a), z: -Math.sin(a) }, left = { x: dir.z, z: -dir.x };
const sim = createSim({ buildings: false, cover: { base: "farmland", rects: [] }, stormWinds: true, multiVortex: true, lofting: true }, 1, { ...scene.params, stormType: TYPE });
let S0: AloftStorm | null = null;
const field = sim.debris as unknown as { stepAloft: (...x: unknown[]) => void };
const step = field.stepAloft.bind(sim.debris);
field.stepAloft = (...x: unknown[]) => { S0 = x[1] as AloftStorm; step(...x); };
while (sim.time < AT) sim.advance(0.25);
sim.dispose();
const S = S0! as AloftStorm;
const med = (v: number[]) => [...v].sort((p, q) => p - q)[v.length >> 1]!;
console.log(`${TYPE} storm, EF4 wedge, at ${AT} s; storm motion ${Math.hypot(S.vx, S.vz).toFixed(1)} m/s; updraft ${S.wu.toFixed(0)} m/s, radius ${(S.ru / 1000).toFixed(1)} km; from the tornado the updraft's axis at the base is ${(((S.mx + S.c * S.ue + S.s * S.un - S.tx) * dir.x + (S.mz + S.s * S.ue - S.c * S.un - S.tz) * dir.z) / 1000).toFixed(1)} km ahead, ${(((S.mx + S.c * S.ue + S.s * S.un - S.tx) * left.x + (S.mz + S.s * S.ue - S.c * S.un - S.tz) * left.z) / 1000).toFixed(1)} km left`);
// Griffin et al. 2020 (Mon. Wea. Rev. 148): dual-Doppler storm-relative wind averaged within 3 km of a
// violent tornado: southward (right) near the ground, ~20 m/s to the north-east (ahead-left) at
// 3.75 km, with the debris signature aloft drawn out that way
{
  const u = { x: 0, y: 0, z: 0 };
  const at = [500, 1000, 1500, 2000, 3000, 3750, 5000, 7000].map((y) => {
    let al = 0, lf = 0, w = 0, n = 0;
    for (let i = -3000; i <= 3000; i += 250) for (let j = -3000; j <= 3000; j += 250) {
      if (i * i + j * j > 9e6) continue;
      windAloft(S, S.tx + i, y, S.tz + j, u);
      al += (u.x - S.vx) * dir.x + (u.z - S.vz) * dir.z;
      lf += (u.x - S.vx) * left.x + (u.z - S.vz) * left.z;
      w += u.y;
      n++;
    }
    return `${y / 1000} km: ${(al / n).toFixed(0)} ahead, ${(lf / n).toFixed(0)} left (up ${(w / n).toFixed(0)})`;
  });
  console.log("storm-relative wind within 3 km of the tornado, m/s: " + at.join("; "));
}
console.log("falls m/s | peak km | flight min | distance km | left of the track km (median; 10th–90th) | angle left | share left; within 10° or left");
for (const vt of [0.5, 1.4, 2.9, 4.5, 6, 8, 10, 13]) {
  const r: { d: number; lf: number; deg: number; top: number; t: number }[] = [];
  for (let k = 0; k < 60; k++) {
    const q = k * 2.399963, rad = S.rMax * (0.3 + 1.0 * ((k * 0.618034) % 1));
    const p = { x: S.tx + rad * Math.cos(q), y: S.zb + 1, z: S.tz + rad * Math.sin(q) };
    const from = { x: p.x, z: p.z };
    const M = { ...S } as { -readonly [K in keyof AloftStorm]: AloftStorm[K] };
    const u = { x: 0, y: 0, z: 0 };
    let t = 0, top = p.y;
    const dt = 0.5;
    while (p.y > 0 && t < 6 * 3600) {
      windAloft(M, p.x, Math.max(p.y, M.zb), p.z, u);
      p.x += u.x * dt;
      p.z += u.z * dt;
      p.y += ((p.y >= M.zb ? u.y : 0) - vt * Math.sqrt(AIR_DENSITY / airDensity(p.y))) * dt;
      M.mx += M.vx * dt; M.mz += M.vz * dt; M.tx += M.tvx * dt; M.tz += M.tvz * dt;
      t += dt;
      top = Math.max(top, p.y);
    }
    const dx = (p.x - from.x) / 1000, dz = (p.z - from.z) / 1000;
    const al = dx * dir.x + dz * dir.z, lf = dx * left.x + dz * left.z;
    r.push({ d: Math.hypot(dx, dz), lf, deg: (Math.atan2(lf, al) * 180) / Math.PI, top: top / 1000, t: t / 60 });
  }
  const o = (f: (q: (typeof r)[number]) => number) => r.map(f).sort((p, q) => p - q);
  const lf = o((q) => q.lf);
  console.log(`${vt} | ${med(o((q) => q.top)).toFixed(1)} | ${med(o((q) => q.t)).toFixed(0)} | ${med(o((q) => q.d)).toFixed(1)} | ${med(lf).toFixed(1)}; ${lf[6]!.toFixed(1)} to ${lf[53]!.toFixed(1)} | ${med(o((q) => q.deg)).toFixed(0)}° | ${((100 * r.filter((q) => q.lf > 0).length) / r.length).toFixed(0)}%; ${((100 * r.filter((q) => q.deg > -10).length) / r.length).toFixed(0)}%`);
}
