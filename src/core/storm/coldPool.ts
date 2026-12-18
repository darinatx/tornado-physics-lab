/**
 * Spec 11: the cold pool, rain-cooled outflow under the storm's rain. Inside it the outflow
 * replaces the environment's low-level flow (wind.ts `windBase`). Moved from the storm POC
 * (radar.ts) unchanged.
 */
import { PGRID } from "./precip";

const smooth01 = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};


/** The cold pool on a half-resolution grid (0.4 km): the echo box-smoothed over ~3 km (three
 *  passes, nearly Gaussian), then per cell its fraction and outflow wind (m/s). */
export interface ColdField { n: number; d: number; cp: Float32Array; ou: Float32Array; ov: Float32Array }
export function coldPool(g: Float32Array): ColdField {
  const N = PGRID.n, n = N / 2, d = PGRID.size / n;
  const a = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = 2 * j * N + 2 * i;
    a[j * n + i] = (Math.min(1, g[k]!) + Math.min(1, g[k + 1]!) + Math.min(1, g[k + N]!) + Math.min(1, g[k + N + 1]!)) / 4;
  }
  return coldFromEcho(a, n, d, PGRID.x0, PGRID.y0, 9, 4);
}

/**
 * The cold pool from an echo already on an n × n grid of cell size d (km), origin (x0, y0) (km,
 * storm frame): smoothed over ~3 km (three passes of 2.8 km boxes at d = 0.4), then its fraction
 * and its outflow: `sp` m/s outward from the heavier rain plus `drift` m/s toward the mesocyclone.
 * `a` is overwritten. Spec 11 v2.0: the radar's (9, 4 m/s at ~0.5 km) and the ground's (8, 3 m/s
 * at 10 m) outflows share it.
 */
export function coldFromEcho(a: Float32Array, n: number, d: number, x0: number, y0: number, spMax: number, drift: number): ColdField {
  const R = Math.max(1, Math.round(1.2 / d)); // 3 cells at 0.4 km
  const b = new Float32Array(n * n);
  const cl = (v: number): number => Math.min(n - 1, Math.max(0, v));
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < n; j++) {
      let acc = 0;
      for (let i = -R; i <= R; i++) acc += a[j * n + cl(i)]!;
      for (let i = 0; i < n; i++) {
        b[j * n + i] = acc / (2 * R + 1);
        acc += a[j * n + cl(i + R + 1)]! - a[j * n + cl(i - R)]!;
      }
    }
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let j = -R; j <= R; j++) acc += b[cl(j) * n + i]!;
      for (let j = 0; j < n; j++) {
        a[j * n + i] = acc / (2 * R + 1);
        acc += b[cl(j + R + 1) * n + i]! - b[cl(j - R) * n + i]!;
      }
    }
  }
  const cp = new Float32Array(n * n), ou = new Float32Array(n * n), ov = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    cp[k] = smooth01(0.06, 0.16, a[k]!);
    if (cp[k]! <= 0) continue;
    // outward from the heavier rain (down the smoothed field's gradient, per 0.8 km), ~9 m/s,
    // plus a ~4 m/s drift toward the mesocyclone's low (the storm origin)
    const gx = a[j * n + cl(i + 1)]! - a[j * n + cl(i - 1)]!, gy = a[cl(j + 1) * n + i]! - a[cl(j - 1) * n + i]!;
    const gl = Math.hypot(gx, gy) + 1e-6;
    const sp = spMax * Math.min(1, gl / 0.08);
    const x = x0 + (i + 0.5) * d, y = y0 + (j + 0.5) * d;
    const ml = Math.hypot(x, y) + 1e-6;
    ou[k] = (-gx / gl) * sp - (drift * x) / ml;
    ov[k] = (-gy / gl) * sp - (drift * y) / ml;
  }
  return { n, d, cp, ou, ov };
}
