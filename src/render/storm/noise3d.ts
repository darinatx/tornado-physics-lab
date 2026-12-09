/**
 * A tileable 64³ noise texture, built once at startup, so the shaders fetch noise instead of
 * hashing it (the main cost of the first POC).
 *  R: inverted Worley fbm (cauliflower billows)   G: value-noise fbm (large-scale shape)
 *  B: inverted Worley, high frequency (edge erosion)
 */
import * as THREE from "three";

const N = 64;

function hash3(x: number, y: number, z: number, k: number): number {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(k, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Points per cell for Worley with C cells per tile. */
function worleyPoints(C: number, seed: number): Float32Array {
  const pts = new Float32Array(C * C * C * 3);
  for (let z = 0; z < C; z++)
    for (let y = 0; y < C; y++)
      for (let x = 0; x < C; x++) {
        const i = ((z * C + y) * C + x) * 3;
        pts[i] = x + hash3(x, y, z, seed);
        pts[i + 1] = y + hash3(x, y, z, seed + 1);
        pts[i + 2] = z + hash3(x, y, z, seed + 2);
      }
  return pts;
}

function worley(px: number, py: number, pz: number, C: number, pts: Float32Array): number {
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);
  let best = 9;
  for (let dz = -1; dz <= 1; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const z = cz + dz;
        const i = ((mod(z, C) * C + mod(y, C)) * C + mod(x, C)) * 3;
        const ox = pts[i]! - mod(x, C) + x - px;
        const oy = pts[i + 1]! - mod(y, C) + y - py;
        const oz = pts[i + 2]! - mod(z, C) + z - pz;
        const d = ox * ox + oy * oy + oz * oz;
        if (d < best) best = d;
      }
  return Math.min(Math.sqrt(best), 1);
}

function valueNoise(px: number, py: number, pz: number, P: number, seed: number): number {
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const z0 = Math.floor(pz);
  const fx = px - x0;
  const fy = py - y0;
  const fz = pz - z0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const h = (x: number, y: number, z: number): number => hash3(mod(x, P), mod(y, P), mod(z, P), seed);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  return l(
    l(l(h(x0, y0, z0), h(x0 + 1, y0, z0), ux), l(h(x0, y0 + 1, z0), h(x0 + 1, y0 + 1, z0), ux), uy),
    l(l(h(x0, y0, z0 + 1), h(x0 + 1, y0, z0 + 1), ux), l(h(x0, y0 + 1, z0 + 1), h(x0 + 1, y0 + 1, z0 + 1), ux), uy),
    uz,
  );
}

export function makeNoiseTexture(): THREE.Data3DTexture {
  const data = new Uint8Array(N * N * N * 4);
  const w4 = worleyPoints(4, 10);
  const w8 = worleyPoints(8, 20);
  const w16 = worleyPoints(16, 30);
  const w12 = worleyPoints(12, 40);
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const u = x / N;
        const v = y / N;
        const w = z / N;
        const billow =
          0.55 * (1 - worley(u * 4, v * 4, w * 4, 4, w4)) +
          0.3 * (1 - worley(u * 8, v * 8, w * 8, 8, w8)) +
          0.15 * (1 - worley(u * 16, v * 16, w * 16, 16, w16));
        let vn = 0;
        let a = 0.5;
        let norm = 0;
        for (const P of [4, 8, 16, 32]) {
          vn += a * valueNoise(u * P, v * P, w * P, P, P);
          norm += a;
          a *= 0.5;
        }
        const fine = 1 - worley(u * 12, v * 12, w * 12, 12, w12);
        const i = ((z * N + y) * N + x) * 4;
        data[i] = Math.round(255 * billow);
        data[i + 1] = Math.round(255 * (vn / norm));
        data[i + 2] = Math.round(255 * fine);
        data[i + 3] = 255;
      }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
