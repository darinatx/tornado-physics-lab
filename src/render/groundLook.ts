/**
 * The ground of a generated town as it is drawn (Spec 24, Slice D2; Spec 06): a tile's bytes (tileGround.ts) as colors, from 4 m a point up to the whole
 * tile's few means, so that near and far ground are one picture.
 */
import * as THREE from "three";
import { GROUND, GROUND_KINDS, GROUND_LOOK, GROUND_N } from "../config/groundKinds";
import { TOWN_VIEW } from "../config/render";
import { TILE } from "../config/towns";
import { mix } from "../sim/towns/draws";
import type { WholeTown } from "../sim/towns/whole";
import type { SendTexels } from "./uploads";

/** Linear sRGB of a color given by lightness, colorfulness and hue (OKLCH; Ottosson 2020). */
export function ofLch(l: number, c: number, h: number): [number, number, number] {
  const [a, b] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  const p = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const q = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const r = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * p - 3.3077115913 * q + 0.2309699292 * r, -1.2684380046 * p + 2.6097574011 * q - 0.3413193965 * r, -0.0041960863 * p - 0.7034186147 * q + 1.707614701 * r];
}

/** The most a kind is mottled: the colors' fourth number is a share of it. */
export const MOTTLE = 0.3;
/** What a byte looks like: linear color, and how mottled it is (0 to 1). */
export const groundColor = (byte: number): [number, number, number, number] => {
  const name = GROUND_KINDS[byte & 7] ?? "rough";
  const k = GROUND_LOOK[name];
  const t = ((byte >> 3) & 7) / 3.5 - 1;
  let [l, c, h] = [k.l + k.dl * t, k.c + k.dc * Math.sin(5 * t), k.h + k.dh * Math.cos(4 * t)];
  // Wheat that turns; hay just cut.
  if (byte & 128 && name === "wheat") [l, h] = [l + 0.05, h - 11];
  if (byte & 128 && name === "hay") [l, c, h] = [l + 0.055, c - 0.01, h - 15];
  return [...ofLch(l, c, h), k.mottle / MOTTLE];
};
const PALETTE = Float32Array.from(Array.from({ length: 256 }, (_, b) => groundColor(b)).flat());
const toByte = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));

/** The same as a level's bytes: most of a tile's are the points' own colors. */
const PALETTE_BYTES = Uint8Array.from(PALETTE, (v, k) => ((k & 3) === 3 ? Math.round(255 * v) : toByte(v)));

/** Levels of a tile's colors: 192 points a side, half as many each time, down to 3. */
export const LEVELS = 7;
/** The level the tiles farther out begin at. */
export const FAR_LEVEL = 2;
/** A tile's colors, sRGB with the mottling fourth, level by level, from `side` points a side down to 3. */
export function groundColors(ground: Uint8Array, side: number = GROUND_N): Uint8Array[] {
  let n = side;
  let now = new Float32Array(4 * n * n);
  const first = new Uint8Array(4 * n * n);
  for (let k = 0; k < n * n; k++)
    for (let c = 0; c < 4; c++) {
      now[4 * k + c] = PALETTE[4 * ground[k]! + c]!;
      first[4 * k + c] = PALETTE_BYTES[4 * ground[k]! + c]!;
    }
  const out: Uint8Array[] = [];
  for (;;) {
    const bytes = n === side ? first : new Uint8Array(4 * n * n);
    if (n < side) for (let k = 0; k < bytes.length; k++) bytes[k] = (k & 3) === 3 ? Math.round(255 * now[k]!) : toByte(now[k]!);
    out.push(bytes);
    if (n === GROUND_N >> (LEVELS - 1)) return out;
    const m = n / 2;
    const next = new Float32Array(4 * m * m);
    for (let j = 0; j < m; j++)
      for (let i = 0; i < m; i++)
        for (let c = 0; c < 4; c++) {
          const o = 4 * (2 * j * n + 2 * i) + c;
          next[4 * (j * m + i) + c] = (now[o]! + now[o + 4]! + now[o + 4 * n]! + now[o + 4 * n + 4]!) / 4;
        }
    [now, n] = [next, m];
  }
}

const meanOf = (kinds: readonly number[]): [number, number, number] => {
  const all = kinds.flatMap((k) => [1, 3, 5].map((tone) => groundColor(k | (tone << 3))));
  return [0, 1, 2].map((c) => all.reduce((s, v) => s + v[c]!, 0) / all.length) as [number, number, number];
};
/** Yards' and fields' mean colors (linear): where nothing is laid out yet. */
export const MEAN_YARD = meanOf([GROUND.mowed, GROUND.mowed, GROUND.rough]);
export const MEAN_FIELD = meanOf([GROUND.pasture, GROUND.pasture, GROUND.wheat, GROUND.wheat, GROUND.rows, GROUND.bare, GROUND.hay]);

/** The colors past the last tiles laid out, a point for each of the plan's pieces (sRGB; fourth: built up): in town its yards' mean, outside it fields as they come. */
export function farGround(w: WholeTown): Uint8Array {
  const { plan: { n }, builtUp } = w;
  const mean = (kinds: readonly number[]) => meanOf(kinds).map(toByte);
  const town = MEAN_YARD.map(toByte);
  const fields = [GROUND.pasture, GROUND.pasture, GROUND.wheat, GROUND.wheat, GROUND.rows, GROUND.bare, GROUND.hay].map((k) => mean([k, k, GROUND.pasture, GROUND.wheat, GROUND.rows]));
  const out = new Uint8Array(4 * n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      out.set(builtUp[k] ? town : fields[mix(w.plan.number, 78, i >> 1, j >> 1) % fields.length]!, 4 * k);
      out[4 * k + 3] = builtUp[k] ? 255 : 0;
    }
  return out;
}

/** Tiles to a side of the two maps, which go round: more than are ever there at once. */
export const NEAR = 12;
export const FAR = 40;

/** The colors of the tiles laid out, on the graphics card: those in full to 4 m, all of them to 17 m. */
export class GroundColors {
  readonly uniforms;
  private readonly near: THREE.DataTexture;
  private readonly far: THREE.DataTexture;
  private readonly kinds: THREE.DataTexture;
  private readonly noise: THREE.DataTexture;

  constructor(private readonly send: SendTexels) {
    const colors = (tiles: number, from: number) => {
      const size = (tiles * GROUND_N) >> from;
      const t = new THREE.DataTexture(null, size, size, THREE.RGBAFormat);
      t.mipmaps = Array.from({ length: LEVELS - from }, (_, k) => ({ data: null as unknown as Uint8Array, width: size >> k, height: size >> k })) as typeof t.mipmaps;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return this.empty(t);
    };
    this.near = colors(NEAR, 0);
    this.far = colors(FAR, FAR_LEVEL);
    this.kinds = this.empty(new THREE.DataTexture(null, NEAR * GROUND_N, NEAR * GROUND_N, THREE.RedFormat));
    this.noise = noiseMap();
    this.uniforms = { groundNear: { value: this.near }, groundFar: { value: this.far }, groundKinds: { value: this.kinds }, groundNoise: { value: this.noise } };
  }
  /** (Filled a tile at a time.) */
  private empty(t: THREE.DataTexture): THREE.DataTexture {
    t.source.dataReady = false;
    t.needsUpdate = true;
    return t;
  }
  /** `levels`: from FAR_LEVEL on. */
  putFar(i: number, j: number, levels: readonly Uint8Array[]): void {
    levels.forEach((data, k) => {
      const n = GROUND_N >> (FAR_LEVEL + k);
      this.send(this.far, (i % FAR) * n, (j % FAR) * n, n, n, data, k);
    });
  }
  putNear(i: number, j: number, ground: Uint8Array, levels: readonly Uint8Array[]): void {
    levels.forEach((data, k) => {
      const n = GROUND_N >> k;
      this.send(this.near, (i % NEAR) * n, (j % NEAR) * n, n, n, data, k);
    });
    this.send(this.kinds, (i % NEAR) * GROUND_N, (j % NEAR) * GROUND_N, GROUND_N, GROUND_N, ground);
  }
  /** A whole row of the far map's tiles, side by side. */
  putFarRow(j: number, levels: readonly Uint8Array[]): void {
    levels.forEach((data, k) => {
      const n = GROUND_N >> (FAR_LEVEL + k);
      this.send(this.far, 0, (j % FAR) * n, FAR * n, n, data, k);
    });
  }
  restored(): void {
    for (const t of [this.near, this.far, this.kinds, this.noise]) t.needsUpdate = true;
  }
  dispose(): void {
    for (const t of [this.near, this.far, this.kinds, this.noise]) t.dispose();
  }

  /** `groundTint(w, rel, has, away, base)`: the ground's color at `w` (m; `rel`: from the town's first corner), `base` where no tile is laid out. After TownRoads.glslHead. */
  static readonly glslHead = `
uniform sampler2D groundNear;
uniform sampler2D groundFar;
uniform sampler2D groundKinds;
uniform sampler2D groundNoise;
const float ROW_SHOWS[8] = float[8](${[...GROUND_KINDS.map((k) => GROUND_LOOK[k].stripe), 0].map((v) => v.toFixed(3)).join(", ")});
vec3 groundTint(vec2 w, vec2 rel, vec4 has, float away, vec3 base) {
  vec2 dx = dFdx(rel);
  vec2 dy = dFdy(rel);
  float p = max(length(dx), length(dy));
  float thin = min(length(dx), length(dy));
  // Patches of many sizes, each gone where a pixel is larger.
  // (Each turned its own way, and the smallest only near the eye: else one sees them repeat.)
  vec2 broad = texture2D(groundNoise, w / 2900.0).rg - 0.5;
  vec2 mid = texture2D(groundNoise, mat2(0.8, 0.6, -0.6, 0.8) * w / 410.0 + 0.37).rg - 0.5;
  vec2 fine = texture2D(groundNoise, mat2(0.28, 0.96, -0.96, 0.28) * w / 67.0 + 0.71).rg - 0.5;
  vec2 grain = (1.0 - smoothstep(0.03, 0.2, thin)) * (texture2D(groundNoise, mat2(-0.6, 0.8, -0.8, -0.6) * w / 5.3 + 0.13).rg - 0.5);
  vec4 c = vec4(base, 0.4);
  float far = has.w * (1.0 - smoothstep(${(TOWN_VIEW.blend * TOWN_VIEW.reach).toFixed(1)}, ${TOWN_VIEW.reach.toFixed(1)}, away));
  float near = has.z * (1.0 - smoothstep(${TOWN_VIEW.groundNear[0].toFixed(1)}, ${TOWN_VIEW.groundNear[1].toFixed(1)}, away));
  // (Nobody mows or plows along a ruler.)
  vec2 at = rel + (mid * 1.6 + fine * 2.2) * step(p, 6.0);
  if (far > 0.0 && near < 1.0) c = mix(c, textureGrad(groundFar, at / ${(FAR * TILE).toFixed(3)}, dx / ${(FAR * TILE).toFixed(3)}, dy / ${(FAR * TILE).toFixed(3)}), far);
  // (Close by, one kind goes over into the next in half a point's width.)
  vec2 q = at / ${(TILE / GROUND_N).toFixed(6)} - 0.5;
  vec2 sharp = (floor(q) + clamp((fract(q) - 0.5) / mix(0.5, 1.0, smoothstep(0.5, 2.0, p)) + 0.5, 0.0, 1.0) + 0.5) * ${(TILE / GROUND_N).toFixed(6)};
  if (near > 0.0) c = mix(c, textureGrad(groundNear, sharp / ${(NEAR * TILE).toFixed(3)}, dx / ${(NEAR * TILE).toFixed(3)}, dy / ${(NEAR * TILE).toFixed(3)}), near);
  float m = c.a * ${MOTTLE.toFixed(3)};
  float patches = 1.5 * broad.r + 1.9 * mid.r + 1.6 * fine.r + 1.3 * grain.r;
  float dry = 1.6 * broad.g + 1.8 * mid.g + 1.4 * fine.g;
  // (Blades, clods and tufts: whatever grows there, one sees them close by.)
  c.rgb *= 1.0 + m * patches + 0.42 * grain.r + 0.5 * (texture2D(groundNoise, w / 1.3 + 0.57).g - 0.5) * (1.0 - smoothstep(0.01, 0.05, thin));
  // (Drier: straw; wetter: a darker green, no blue in it.)
  c.rgb *= 1.0 + m * dry * (dry > 0.0 ? vec3(0.75, 0.1, -0.35) : vec3(0.7, 0.2, 0.45));
  if (near > 0.0 && p < 40.0) {
    // The passes of the machines, and the rows between them.
    int b = int(texelFetch(groundKinds, ivec2(mod(at / ${(TILE / GROUND_N).toFixed(6)}, ${(NEAR * GROUND_N).toFixed(1)})), 0).r * 255.0 + 0.5);
    float show = ROW_SHOWS[b & 7];
    if (show > 0.0) {
      bool along = (b & 64) > 0;
      float u = along ? w.x : w.y;
      float q = along ? max(abs(dx.x), abs(dy.x)) : max(abs(dx.y), abs(dy.y));
      float pass = sin(u * ${((2 * Math.PI) / 9.14).toFixed(6)} + 0.6 * mid.r) * (1.0 - smoothstep(2.0, 5.0, q));
      float row = sin(u * ${((2 * Math.PI) / 0.762).toFixed(6)}) * (1.0 - smoothstep(0.15, 0.4, q));
      c.rgb *= 1.0 + near * show * (0.7 * pass + ((b & 7) == ${GROUND.rows} ? 2.6 : 0.8) * row);
    }
  }
  return c.rgb;
}`;
}

/** Two smooth noises that repeat (a mean of a half), with their own means at every size. */
function noiseMap(): THREE.DataTexture {
  const n = 256;
  const data = new Uint8Array(4 * n * n);
  for (const c of [0, 1]) {
    const v = new Float32Array(n * n);
    for (const [cells, amp] of [[8, 1], [16, 0.7], [32, 0.5], [64, 0.35], [128, 0.25]] as const) {
      const g = Float32Array.from({ length: cells * cells }, (_, k) => mix(9001, c, cells, k) / 4294967296 - 0.5);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const [x, z] = [(i * cells) / n, (j * cells) / n];
          const [a, b] = [Math.floor(x), Math.floor(z)];
          const s = (t: number) => t * t * (3 - 2 * t);
          const [u, w] = [s(x - a), s(z - b)];
          const [a1, b1] = [(a + 1) % cells, (b + 1) % cells];
          v[j * n + i]! += amp * ((g[b * cells + a]! * (1 - u) + g[b * cells + a1]! * u) * (1 - w) + (g[b1 * cells + a]! * (1 - u) + g[b1 * cells + a1]! * u) * w);
        }
    }
    for (let k = 0; k < n * n; k++) data[4 * k + c] = Math.round(255 * Math.max(0, Math.min(1, 0.5 + 0.55 * v[k]!)));
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
