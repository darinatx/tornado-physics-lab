/**
 * Paper and insulation as puffs (Spec 06 v1.33, REND-32, decision 17). Each tracer stands for
 * thousands of sheets or tufts (Spec 04 v3.2); drawn as one it can't be seen. Here it is drawn as
 * what it stands for: 16 particles, one at the tracer and the rest spread round it as turbulence
 * spreads a release (Taylor's diffusion), each a dot that covers on screen what its share of the
 * objects would. All of it is worked out on the GPU from 11 numbers per tracer, written when the
 * pool steps; the functions here are the shader's rules, for the tests.
 */
import * as THREE from "three";
import type { Piece } from "../core/debris/piece";
import { catchArea } from "../core/debris/wet";
import { ALOFT, DEBRIS_COLORS } from "../config/debris";
import { PUFF, SCENE_LIGHTS } from "../config/render";

/** The puff's σ (m) at `age` (s) for a tracer at height `y` (m): √(2·K·age) held to
 *  [sigmaMin, sigmaMax], and to (y − floor)/gMax so no particle is drawn below the floor. */
export function puffSigma(age: number, y: number): number {
  const s = Math.min(PUFF.sigmaMax, Math.max(PUFF.sigmaMin, Math.sqrt(2 * PUFF.K * Math.max(0, age))));
  return Math.min(s, Math.max(0, (y - PUFF.floor) / PUFF.gMax));
}

/** The shader's hash (PCG), on 32-bit unsigned integers. */
export function pcgHash(v: number): number {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}

/** Particle j's seeded draws, as the shader makes them: its unit-Gaussian offset (cut off at
 *  gMax; none for j = 0, the tracer itself), the number it is kept by, and the face it shows. */
export function puffDraws(seed: number, j: number): { g: [number, number, number]; keepU: number; normal: [number, number, number] } {
  let h = (seed * PUFF.particles + j) >>> 0;
  const rnd = () => {
    h = pcgHash(h);
    return (h >>> 8) / 16777216;
  };
  const u1 = 1 - rnd();
  const u2 = rnd();
  const u3 = 1 - rnd();
  const u4 = rnd();
  const r1 = Math.sqrt(-2 * Math.log(u1));
  const r2 = Math.sqrt(-2 * Math.log(u3));
  let g: [number, number, number] = [r1 * Math.cos(2 * Math.PI * u2), r1 * Math.sin(2 * Math.PI * u2), r2 * Math.cos(2 * Math.PI * u4)];
  const len = Math.hypot(...g);
  if (len > PUFF.gMax) g = g.map((v) => (v * PUFF.gMax) / len) as [number, number, number];
  if (j === 0) g = [0, 0, 0];
  const keepU = rnd();
  const nz = 2 * rnd() - 1;
  const phi = 2 * Math.PI * rnd();
  const ring = Math.sqrt(1 - nz * nz);
  return { g, keepU, normal: [ring * Math.cos(phi), nz, ring * Math.sin(phi)] };
}

/** Where particle j of a tracer at `c`, `age` s after it was torn off, is drawn (m). */
export function puffParticle(c: { x: number; y: number; z: number }, age: number, seed: number, j: number): [number, number, number] {
  const s = puffSigma(age, c.y);
  const { g } = puffDraws(seed, j);
  return [c.x + s * g[0], c.y + s * g[1], c.z + s * g[2]];
}

/** A particle's dot: `s1` one object's size on screen (px), `n` the objects it stands for, `min`
 *  the smallest dot (px). Drawn max(s1, min) across, kept with probability min(1, n·s1²/size²). */
export function puffDot(s1: number, n: number, min: number): { size: number; keep: number } {
  const size = Math.max(s1, min);
  return { size, keep: Math.min(1, (n * s1 * s1) / (size * size)) };
}

/** A tracer's seed: its id mixed, held to 24 bits (exact as a float on the GPU). */
const seedOf = (id: number) => Math.imul(id | 0, 2654435761) >>> 8;

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

export const PUFF_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uBlend;
uniform float uFocal;
uniform float uMinDot;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uPaper;
uniform vec3 uTuft;
attribute vec3 aPrev;
attribute vec4 aCur;
attribute vec4 aInfo;
varying vec3 vColor;
varying float vRound;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rnd(inout uint h) {
  h = pcg(h);
  return float(h >> 8u) / 16777216.0;
}

void main() {
  float j = position.x;
  uint h = uint(aInfo.w) * ${PUFF.particles}u + uint(j);
  float u1 = 1.0 - rnd(h);
  float u2 = rnd(h);
  float u3 = 1.0 - rnd(h);
  float u4 = rnd(h);
  float r1 = sqrt(-2.0 * log(u1));
  float r2 = sqrt(-2.0 * log(u3));
  vec3 g = vec3(r1 * cos(6.283185307179586 * u2), r1 * sin(6.283185307179586 * u2), r2 * cos(6.283185307179586 * u4));
  float len = length(g);
  if (len > ${f(PUFF.gMax)}) g *= ${f(PUFF.gMax)} / len;
  if (j < 0.5) g = vec3(0.0);
  float keepU = rnd(h);
  float nz = 2.0 * rnd(h) - 1.0;
  float phi = 6.283185307179586 * rnd(h);
  float ring = sqrt(max(0.0, 1.0 - nz * nz));
  vec3 nrm = vec3(ring * cos(phi), nz, ring * sin(phi));

  // The tracer, on its way from where it was drawn to its new place; the puff round it.
  vec3 c = mix(aPrev, aCur.xyz, uBlend);
  float age = max(0.0, uTime - aCur.w);
  float sig = min(clamp(sqrt(${f(2 * PUFF.K)} * age), ${f(PUFF.sigmaMin)}, ${f(PUFF.sigmaMax)}), max(0.0, (c.y - ${f(PUFF.floor)}) / ${f(PUFF.gMax)}));
  vec3 wp = c + sig * g;
  vec4 mvPosition = modelViewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  // A dot covering what its objects would: one object's size, or the smallest dot kept less often.
  float s1 = aInfo.y * uFocal / max(-mvPosition.z, 0.01);
  float size = max(s1, uMinDot);
  float keep = min(1.0, aInfo.x * s1 * s1 / (size * size));
  if (keepU >= keep) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = min(size, ${f(PUFF.maxDotPx)});
  // The scene's depth is logarithmic (renderer.ts): written the same way, or the dots fail the
  // depth test against everything but the sky.
  #include <logdepthbuf_vertex>

  // Lit as the boxes are (Lambert): sky light and sun on the face toward the camera.
  if (dot(nrm, cameraPosition - wp) < 0.0) nrm = -nrm;
  vec3 irr = mix(uGround, uSky, 0.5 * nrm.y + 0.5) + max(0.0, dot(nrm, uSunDir)) * uSun;
  vColor = (aInfo.z > 0.5 ? uTuft : uPaper) * irr * ${1 / Math.PI};
  vRound = aInfo.z > 0.5 && size > 4.0 ? 1.0 : 0.0;
  #include <fog_vertex>
}
`;

export const PUFF_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vRound;
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  if (vRound > 0.5 && length(gl_PointCoord - 0.5) > 0.5) discard;
  gl_FragColor = vec4(vColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface LightPuffLayer {
  readonly points: THREE.Points;
  readonly geometry: THREE.InstancedBufferGeometry;
  /** Times the tracers were rewritten (tests). */
  readonly writes: number;
  /** Tracers drawn. */
  readonly count: number;
  /** Take the pool's paper and insulation when it has stepped (`version`) or the enlargement
   *  changed; `t` the sim time shown. Each starts from where it is drawn now. */
  sync(pieces: readonly Piece[], version: number, enlarge: number, t: number): void;
  /** Per frame: the sim time shown, the camera, the drawing buffer's height and pixel ratio. */
  update(t: number, camera: THREE.PerspectiveCamera, bufferHeight: number, pixelRatio: number): void;
  /** Where tracer i's centre is drawn at time t (m; tests). */
  centreAt(i: number, t: number): [number, number, number];
}

export function createLightPuffLayer(capacity: number): LightPuffLayer {
  const N = PUFF.particles;
  const geometry = new THREE.InstancedBufferGeometry();
  const base = new Float32Array(N * 3);
  for (let j = 0; j < N; j++) base[3 * j] = j;
  geometry.setAttribute("position", new THREE.BufferAttribute(base, 3));
  const prev = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  const cur = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  const info = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  for (const a of [prev, cur, info]) a.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aPrev", prev);
  geometry.setAttribute("aCur", cur);
  geometry.setAttribute("aInfo", info);
  geometry.instanceCount = 0;
  const L = SCENE_LIGHTS;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uBlend: { value: 1 },
        uFocal: { value: 1000 },
        uMinDot: { value: PUFF.minDotCss },
        uSky: { value: new THREE.Color(L.sky).multiplyScalar(L.hemi) },
        uGround: { value: new THREE.Color(L.ground).multiplyScalar(L.hemi) },
        uSun: { value: new THREE.Color(L.sun).multiplyScalar(L.sunIntensity) },
        uSunDir: { value: new THREE.Vector3(...L.sunPos).normalize() },
        uPaper: { value: new THREE.Color(DEBRIS_COLORS.paper) },
        uTuft: { value: new THREE.Color(DEBRIS_COLORS.insulation) },
      },
    ]),
    vertexShader: PUFF_VERTEX,
    fragmentShader: PUFF_FRAGMENT,
    fog: true,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.raycast = () => {};

  const P = prev.array as Float32Array;
  const C = cur.array as Float32Array;
  const I = info.array as Float32Array;
  const drawn = new Float32Array(capacity * 3);
  let index = new Map<number, number>();
  let spare = new Map<number, number>();
  let n = 0;
  let version = -1;
  let scale = -1;
  let writes = 0;
  let tSync = 0;
  let span: number = ALOFT.stepS;
  let lastT = -Infinity;

  const blendAt = (t: number) => Math.min(1, Math.max(0, (t - tSync) / span));
  /** Time going back is a restart: what was drawn is gone. */
  const note = (t: number) => {
    if (t < lastT) {
      index.clear();
      version = -1;
      tSync = t;
    }
    lastT = t;
  };
  const upload = (a: THREE.InstancedBufferAttribute) => {
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * a.itemSize);
    a.needsUpdate = true;
  };

  return {
    points,
    geometry,
    get writes() {
      return writes;
    },
    get count() {
      return n;
    },
    sync(pieces, v, enlarge, t) {
      note(t);
      if (v === version && enlarge === scale) return;
      const b = blendAt(t);
      for (let i = 0; i < n; i++) {
        for (let a = 0; a < 3; a++) drawn[3 * i + a] = P[3 * i + a]! + (C[4 * i + a]! - P[3 * i + a]!) * b;
      }
      const next = spare;
      next.clear();
      let m = 0;
      for (const p of pieces) {
        if (!p.light) continue;
        if (m >= capacity) break;
        const o = index.get(p.id);
        C[4 * m] = p.pos.x;
        C[4 * m + 1] = p.pos.y;
        C[4 * m + 2] = p.pos.z;
        C[4 * m + 3] = p.bornAt;
        for (let a = 0; a < 3; a++) P[3 * m + a] = o === undefined ? C[4 * m + a]! : drawn[3 * o + a]!;
        I[4 * m] = p.represents / N;
        I[4 * m + 1] = Math.sqrt(catchArea(p)) * enlarge;
        I[4 * m + 2] = p.kind === "insulation" ? 1 : 0;
        I[4 * m + 3] = seedOf(p.id);
        next.set(p.id, m);
        m++;
      }
      spare = index;
      index = next;
      n = m;
      if (version >= 0) span = Math.min(1, Math.max(ALOFT.stepS, t - tSync));
      tSync = t;
      version = v;
      scale = enlarge;
      writes++;
      geometry.instanceCount = n;
      upload(prev);
      upload(cur);
      upload(info);
    },
    update(t, camera, bufferHeight, pixelRatio) {
      note(t);
      const u = material.uniforms;
      u.uTime!.value = t;
      u.uBlend!.value = blendAt(t);
      u.uFocal!.value = (camera.projectionMatrix.elements[5]! * bufferHeight) / 2;
      u.uMinDot!.value = PUFF.minDotCss * pixelRatio;
    },
    centreAt(i, t) {
      const b = blendAt(t);
      return [0, 1, 2].map((a) => P[3 * i + a]! + (C[4 * i + a]! - P[3 * i + a]!) * b) as [number, number, number];
    },
  };
}
