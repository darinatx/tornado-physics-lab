/**
 * Phase 13 validation: the sim's power poles (Spec 23) against published wind fragility functions for
 * southern pine utility poles, which the phase used only for its classes' shares:
 *   Mohammadi Darestani & Shafieezadeh, "Multi-dimensional wind fragility functions for wood utility poles"
 *   (accepted manuscript, par.nsf.gov 10100652): Eqs. 18–19, Tables 8 and 9.
 * Theirs is a lognormal in the 3-s gust (mph, 10 m, open terrain) by class, age, height, conductor area
 * (number × diameter × span, all at one height) and wind angle. They multiply the load by ASCE 7's gust-effect
 * factor of 0.85, which the sim leaves out, so its speeds are expected to be about 1/√0.85 = 1.08 of the sim's.
 *   npx tsx scripts/validate-pole-fragility.ts
 */
import { POLES } from "../src/config/poles";
import type { PoleClass } from "../src/config/poles";
import { MS_PER_MPH } from "../src/config/units";
import { createRng } from "../src/core/math/rng";
import { decayChance, decayLoss, makePole, poleLoad, stepPole } from "../src/core/poles/load";
import { tunnelWind } from "../src/core/wind/windField";

/** a0…a14 of μ and σ (Eq. 19). */
const TABLE: Record<PoleClass, { mu: number[]; sigma: number[] }> = {
  4: {
    mu: [6.642, -1.202e-2, -7.682e-2, 6.727e-3, -6.606e-2, 4.451e-5, -1.331e-3, 4.933e-3, -1.737e-6, -1.424e-5, -1.384e-4, 2.408e-4, 1.735e-3, -1.306e-5, 5.489e-4],
    sigma: [1.576e-1, 1.684e-4, 1.518e-3, -2.435e-3, -1.776e-6, -6.038e-7, 2.644e-6, -7.853e-5, -1.375e-7, -5.189e-6, 6.768e-5, -3.132e-6, -2.075e-5, 1.167e-5, -1.115e-6],
  },
  5: {
    mu: [6.597, -1.285e-2, -8.189e-2, 6.85e-3, -6.54e-2, 4.979e-5, -1.368e-3, 5.333e-3, -7.649e-7, -3.429e-6, -1.405e-4, 2.438e-4, 1.743e-3, -1.836e-5, 5.301e-4],
    sigma: [1.497e-1, 2.763e-4, 2.362e-3, -2.293e-3, 6.042e-5, -5.062e-7, 1.237e-6, -7.755e-5, -2.332e-6, -2.446e-5, 6.829e-5, -4.114e-6, -2.209e-5, 1.401e-5, -2.003e-6],
  },
};
const surface = (a: number[], th: number, A: number, age: number, H: number): number => {
  const t = Math.max(age, 25);
  const x = [1, th, A, t, H, th * th, A * th, A * A, t * th, t * A, t * t, th * H, A * H, t * H, H * H];
  return a.reduce((s, c, i) => s + c * x[i]!, 0);
};
const span = (POLES.spacing[0] + POLES.spacing[1]) / 2;
// The sim's wires as one height's conductor area: the same moment, at the conductors' mean height.
const top = POLES.wires.filter((w) => w.breaks === 38_600).reduce((s, w) => s + w.y / 3, 0);
const area = (span * POLES.wires.reduce((s, w) => s + w.d * w.y, 0)) / top;
const shape = POLES.heights.map((y) => Math.abs(tunnelWind({ x: 0, y, z: 0 }, { u10: 1, dirDeg: 0, w: 0, deficit: 0 }, "open").x));

/** The sim's break speeds (mph) for a class; `age` null: ages as the town has them. */
function sim(cls: PoleClass, age: number | null): number[] {
  const rng = createRng(7);
  const out: number[] = [];
  for (let i = 0; i < 4000; i++) {
    let p = makePole({ id: i, line: 0, k: 0, x: 0, z: 0, cls }, rng);
    if (age !== null) {
      const lost = rng() < decayChance(age) ? decayLoss(age) : 0;
      p = { ...p, age, decayed: lost, wood: (p.wood / (1 - p.decayed)) * (1 - lost) };
    }
    const s = { dod: 0, lean: 0, leanDir: 0 };
    let mph = 40;
    for (; mph < 300 && s.dod < 4; mph += 0.5) stepPole(p, s, poleLoad(p, shape.flatMap((k) => [0, k * mph * MS_PER_MPH]), span, s.dod >= 2));
    out.push(mph);
  }
  return out.sort((a, b) => a - b);
}
const q = (a: number[], p: number) => a[Math.floor(p * a.length)]!;
console.log(`span ${span} m, conductor area with the same moment ${area.toFixed(2)} m², pole ${POLES.length} m`);
const rows = [];
for (const cls of [4, 5] as const)
  for (const age of [25, 50]) {
    const mu = surface(TABLE[cls].mu, 90, area, age, POLES.length);
    const sg = surface(TABLE[cls].sigma, 90, area, age, POLES.length);
    const a = sim(cls, age);
    const m = q(a, 0.5);
    rows.push({
      class: cls, age,
      "published median (mph)": +Math.exp(mu).toFixed(0),
      "without its 0.85": +(Math.exp(mu) * Math.sqrt(0.85)).toFixed(0),
      "sim median (mph)": m,
      "sim / published without 0.85": +(m / (Math.exp(mu) * Math.sqrt(0.85))).toFixed(3),
      "published σ": +sg.toFixed(3),
      "sim σ (16–84%)": +(Math.log(q(a, 0.84) / q(a, 0.16)) / 2).toFixed(3),
    });
  }
console.table(rows);
for (const cls of [4, 5] as const) {
  const a = sim(cls, null);
  console.log(`class ${cls}, the town's ages: median ${q(a, 0.5)} mph, 16–84% ${q(a, 0.16)}–${q(a, 0.84)}`);
}
