/**
 * Typed buildings' windows (Spec 06 v1.52, REND-47): a bay's glass as panes side by side in a frame. Broken, its panes crack and
 * fall out one after another, and the frame stays with teeth of glass at each pane's rim. All of it is worked out on the GPU from
 * four numbers a window: the functions here are the shader's rules, for the shards (REND-48) and the tests.
 */
import * as THREE from "three";
import { GLASS } from "../config/render";

/** What the shader is told of a window. */
export interface PaneInfo {
  /** Its own number (0–1). */
  seed: number;
  /** When it broke (sim s; `WHOLE`: it hasn't). */
  at: number;
  /** Panes side by side. */
  panes: number;
  /** White vinyl frames (homes, schools), or anodized metal. */
  white: boolean;
}

/** `at` of a window that stands, and of one broken before anyone looked. */
export const WHOLE = 1e9;
export const LONG_AGO = -1e6;

export const paneCount = (width: number): number => Math.max(1, Math.round(width / GLASS.pane));
/** A window's own number, by its building and bay. */
export const paneSeed = (building: number, bay: number): number => (((building * 0.618034 + bay * 0.754878) % 1) + 1) % 1;
/** How long after its window broke pane j goes (s). */
export const paneDelay = (seed: number, j: number): number => ((seed + j * 0.618034) % 1) * GLASS.spread;

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aPane;
varying vec2 vOnPane;
varying vec2 vWide;
varying vec4 vPane;
`;
const VERTEX = /* glsl */ `
vWide = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
vOnPane = (position.xy + 0.5) * vWide;
vPane = aPane;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uTime;
varying vec2 vOnPane;
varying vec2 vWide;
varying vec4 vPane;
float paneHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/** How far the glass left at a side reaches in at s (m along it): here and there a long tooth about w wide, and chips between. */
float teeth(float s, float id, float deep, float w) {
  float reach = 0.0;
  for (int k = 0; k < 2; k++) {
    float wide = k == 0 ? w : 0.31 * w;
    float x = s / wide + 7.0 * paneHash(vec2(id, 3.0 + float(k)));
    float i = floor(x);
    float at = 0.15 + 0.7 * paneHash(vec2(i, id + 11.0));
    float h = paneHash(vec2(i, id + 29.0));
    float g = x - i;
    float up = g < at ? g / at : (1.0 - g) / (1.0 - at);
    reach = max(reach, up * deep * (k == 0 ? smoothstep(0.35, 1.0, h) : 0.3 * h * h));
  }
  return reach;
}
/** The piece left in a corner, p m from it: how far inside its broken edge. */
float corner(vec2 p, float id, float deep) {
  vec2 c = deep * vec2(paneHash(vec2(id, 41.0)), paneHash(vec2(id, 43.0)));
  c *= step(0.4, paneHash(vec2(id, 47.0)));
  return min(c.x, c.y) * (1.0 - p.x / max(c.x, 0.001) - p.y / max(c.y, 0.001));
}
`;

const FRAGMENT = /* glsl */ `
{
  float n = vPane.z;
  float w = vWide.x / n;
  float j = clamp(floor(vOnPane.x / w), 0.0, n - 1.0);
  vec2 size = vec2(w, vWide.y);
  vec2 p = vec2(vOnPane.x - j * w, vOnPane.y);
  vec2 toSide = min(p, size - p);
  // Meters a pixel: where the frame is thinner than one it is its share of it.
  float px = max(length(vec2(dFdx(vOnPane.x), dFdy(vOnPane.x))), length(vec2(dFdx(vOnPane.y), dFdy(vOnPane.y)))) + 1e-5;
  float share = 2.0 * ${f(GLASS.frame)} * (1.0 / size.x + 1.0 / size.y);
  float frame = mix(clamp((${f(GLASS.frame)} - min(toSide.x, toSide.y)) / px + 0.5, 0.0, 1.0), share, smoothstep(0.2, 0.7, px / size.x));
  vec3 frameColor = vPane.w > 0.5 ? vec3(0.62, 0.61, 0.57) : vec3(0.16, 0.175, 0.185);
  float own = fract(vPane.x + j * 0.618034);
  float age = uTime - vPane.y - own * ${f(GLASS.spread)};
  if (age > 0.0) {
    float id = floor(vPane.x * 4096.0) + 17.0 * j;
    // The teeth left at the foot, the sides and the head (gone where they are smaller than a pixel).
    float seen = 1.0 - smoothstep(0.12, 0.4, px);
    float tooth = max(max(teeth(p.x, id, ${f(GLASS.teeth[0])}, 0.55) - p.y, teeth(p.x, id + 1.0, ${f(GLASS.teeth[2])}, 0.4) - (size.y - p.y)),
                      max(teeth(p.y, id + 2.0, ${f(GLASS.teeth[1])}, 1.1) - p.x, teeth(p.y, id + 3.0, ${f(GLASS.teeth[1])}, 1.1) - (size.x - p.x)));
    tooth = max(tooth, max(corner(p, id + 4.0, ${f(GLASS.corner)}), corner(vec2(size.x - p.x, p.y), id + 5.0, ${f(GLASS.corner)})));
    tooth = max(tooth, 0.7 * max(corner(vec2(p.x, size.y - p.y), id + 6.0, ${f(GLASS.corner)}), corner(size - p, id + 7.0, ${f(GLASS.corner)})));
    if (tooth * seen <= 0.0) {
      // Cracks run from where it was hit: spokes, and rings between them. The pieces near there fall first.
      vec2 from = size * vec2(0.25 + 0.5 * own, 0.3 + 0.4 * fract(own * 7.3));
      vec2 d = p - from;
      float r = length(d);
      float a = (atan(d.y, d.x) / 6.283185 + 0.5) * 13.0 + 0.3 * sin(r * 5.0 + own * 9.0);
      float ray = floor(a);
      float out1 = r / 0.42 + paneHash(vec2(ray, id));
      float cell = paneHash(vec2(ray + 31.0 * floor(out1), id + 5.0));
      if (age > ${f(GLASS.fall)} * (0.15 + 0.4 * r / length(size) + 0.45 * cell)) {
        if (frame < 0.5) discard;
      } else {
        float crack = min((0.5 - abs(fract(a) - 0.5)) * r * 0.48, (0.5 - abs(fract(out1) - 0.5)) * 0.42);
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.5 * cell), vec3(0.75, 0.82, 0.84), smoothstep(0.02 + px, 0.004, crack) * 0.9);
      }
    } else diffuseColor.rgb = mix(diffuseColor.rgb * 1.25, vec3(0.6, 0.7, 0.72), smoothstep(0.03, 0.0, tooth));
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, frameColor, frame);
}
`;

/** The windows' material, seen from both sides; `time` is the drawn moment's uniform (sim s). */
export function paneMaterial(time: { value: number }): THREE.Material {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERTEX}`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`).replace("#include <color_fragment>", `#include <color_fragment>\n${FRAGMENT}`);
  };
  mat.customProgramCacheKey = () => "windows";
  return mat;
}
