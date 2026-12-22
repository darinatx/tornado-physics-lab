/**
 * Phase 12 validation: the suction vortices against published structure (WIND-31 checks only that
 * the peak wind varies along one line). A preset's mature pass over open farmland, no houses:
 *   - the vortices: how many live at once, how long each lives, their ground speed. El Reno 2013
 *     (Bluestein et al. 2018, Mon. Wea. Rev. 146): secondary vortices' mean life 16 s, the longest
 *     a minute or more, median ground speed 55 m/s;
 *   - the streaks: the pass's peak 10 m wind on a 10 m grid; each streak's width and spacing
 *     along lines parallel to the track, where the peak is over the midpoint of its line's mean and
 *     maximum; and the peak against the same pass with one vortex.
 * Records only.
 *   npx tsx scripts/validate-streaks.ts [--preset ef5-extreme] [--seed 1]
 */
import { PRESETS } from "../src/config/presets";
import { efRating } from "../src/core/wind/efScale";
import { windAt } from "../src/core/wind/windField";
import { createSim } from "../src/sim/loop";

const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const id = opt("--preset") ?? "ef5-extreme";
const seed = Number(opt("--seed") ?? 1);
const pr = PRESETS.find((p) => p.id === id)!;
const params = { ...pr.params, tUp: 0, tMature: 900, tRope: 0, heading: 0, turnRate: 0 };
const R = params.rMax!, v = params.translationSpeed!;
const L = 1200, H = Math.round((1.3 * R) / 10) * 10, D = 10;
const nx = L / D + 1, nz = (2 * H) / D + 1;
const med = (a: number[]) => (a.length ? [...a].sort((p, q) => p - q)[a.length >> 1]! : NaN);

function pass(multiVortex: boolean) {
  const x0 = -L / 2 - 1.5 * R;
  const sim = createSim({ buildings: false, multiVortex, cover: { base: "farmland", rects: [] }, start: { x: x0, z: 0 } }, seed, params);
  const peak = new Float64Array(nx * nz);
  const p = { x: 0, y: 10, z: 0 };
  const living: number[] = [];
  const born = new Map<number, number>();
  const lives: number[] = [];
  const speeds: number[] = [];
  let last: { x: number; z: number }[] = [];
  let i = 0;
  let info = "";
  while (sim.time < (L + 3 * R) / v) {
    sim.advance(1 / 120);
    const s = sim.snapshot.tornado, T = sim.snapshot.terrain, sv = s.subvortices;
    i++;
    if (sv) {
      info = `swirl weight ${sv.weight.toFixed(2)}, ${sv.count} slots, r_c ${sv.coreRadius.toFixed(0)} m, orbit ${sv.orbitRadius.toFixed(0)} m`;
      let n = 0;
      for (let k = 0; k < sv.count; k++) {
        const on = sv.strength[k]! > 0.05;
        if (on) n++;
        const at = { x: s.center.x + sv.x[k]!, z: s.center.z + sv.z[k]! };
        if (on && !born.has(k)) born.set(k, sim.time);
        else if (on && last[k]) speeds.push(Math.hypot(at.x - last[k]!.x, at.z - last[k]!.z) * 120);
        if (!on && born.has(k)) {
          if (born.get(k)! > 0.1) lives.push(sim.time - born.get(k)!);
          born.delete(k);
        }
        last[k] = at;
      }
      living.push(n);
    }
    if (i % 4) continue; // 30 a second: a vortex moves under 2 m
    const i0 = Math.max(0, Math.ceil((s.center.x - 1.4 * R + L / 2) / D)), i1 = Math.min(nx - 1, Math.floor((s.center.x + 1.4 * R + L / 2) / D));
    for (let a = i0; a <= i1; a++) for (let b = 0; b < nz; b++) {
      p.x = -L / 2 + a * D;
      p.z = -H + b * D;
      const w = windAt(p, s, T);
      const q = Math.hypot(w.x, w.z);
      if (q > peak[b * nx + a]!) peak[b * nx + a] = q;
    }
  }
  sim.dispose();
  return { peak, living, lives, speeds, info };
}
const on = pass(true), off = pass(false);
const hist = new Array<number>(7).fill(0);
for (const n of on.living) hist[n]!++;
console.log(`${pr.name}, seed ${seed}: R_max ${R} m, ${v} m/s; ${on.info}`);
console.log(`living at once (share of time, 0–6): ${hist.map((h) => ((100 * h) / on.living.length).toFixed(0) + "%").join(" ")}; lives (${on.lives.length}, strength over 0.05): median ${med(on.lives).toFixed(0)} s, ${Math.min(...on.lives).toFixed(0)}–${Math.max(...on.lives).toFixed(0)} s; ground speed median ${med(on.speeds).toFixed(0)} m/s, ${Math.min(...on.speeds).toFixed(0)}–${Math.max(...on.speeds).toFixed(0)}`);
console.log("offset/R_max (right +) | peak with: min, mean, max | without | EF with: min–max | variation | streaks: number, width m, spacing m");
for (const c of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
  const b = Math.round((c * R + H) / D);
  const row = (g: Float64Array) => Array.from({ length: nx }, (_, a) => g[b * nx + a]!);
  const r = row(on.peak), q = row(off.peak);
  const mean = r.reduce((s, x) => s + x, 0) / nx, mx = Math.max(...r), mn = Math.min(...r);
  const cut = (mean + mx) / 2;
  const w: number[] = [], mid: number[] = [];
  let st = -1;
  for (let a = 0; a <= nx; a++) {
    if (a < nx && r[a]! > cut) { if (st < 0) st = a; }
    else if (st >= 0) { if (st > 0 && a < nx) { w.push((a - st) * D); mid.push(((a + st) / 2) * D); } st = -1; }
  }
  const gaps = mid.slice(1).map((m, k) => m - mid[k]!);
  console.log(`${c} | ${mn.toFixed(0)}, ${mean.toFixed(0)}, ${mx.toFixed(0)} | ${Math.max(...q).toFixed(0)} | EF${efRating(mn) ?? "-"}–EF${efRating(mx) ?? "-"} | ${((100 * (mx - mn)) / mean).toFixed(0)}% | ${w.length}, ${med(w).toFixed(0)}, ${med(gaps).toFixed(0)}`);
}
