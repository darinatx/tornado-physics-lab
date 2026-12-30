/**
 * Where a point of this frame was on last frame's screen (Spec 11 v2.9, STORM-31), for the cloud layer's
 * history. The layer works in the storm's frame, which moves over the ground with the tornado: cloud stands
 * still in it, the town doesn't. So there are two maps from the storm frame (km) to last frame's clip space:
 * one for cloud, through last frame's storm frame, and one for what stands on the ground, through this one's.
 * With the first alone a tree 10 m away was looked for some 20 pixels from where it had been, and picked up
 * the sky beside it.
 */
import * as THREE from "three";

export function historyMaps(prevViewProj: THREE.Matrix4, prevS2W: THREE.Matrix4, s2w: THREE.Matrix4, cloud: THREE.Matrix4, ground: THREE.Matrix4): void {
  const km = new THREE.Matrix4().makeScale(0.001, 0.001, 0.001);
  cloud.copy(prevViewProj).multiply(prevS2W).multiply(km);
  ground.copy(prevViewProj).multiply(s2w).multiply(km);
}

/** How far two distances along a ray (km) may differ and still be the same thing seen: 8% and 10 m. (v2.13: from 12 km on all is 'far', ground
 *  or sky: told apart, a line crossed the funnel at the horizon.) */
export function sameDepth(a: number, b: number): boolean {
  a = Math.min(a, 12);
  b = Math.min(b, 12);
  return Math.abs(a - b) <= 0.08 * Math.min(a, b) + 0.01;
}

/** The same rule in GLSL, and the history read by it: of the four pixels round `uv`, only those that saw the
 *  same thing (their distance `d`, km), so nothing crosses an outline. `w`: the share of them that did. */
export const HISTORY_GLSL = /* glsl */ `
  bool sameDepth(float a, float b) { a = min(a, 12.0); b = min(b, 12.0); return abs(a - b) <= 0.08 * min(a, b) + 0.01; }
  vec4 historyAt(sampler2D hist, sampler2D depPrev, vec2 uv, float d, out float w) {
    ivec2 size = textureSize(hist, 0);
    vec2 f = uv * vec2(size) - 0.5, b = floor(f), fr = f - b;
    vec4 acc = vec4(0.0);
    w = 0.0;
    for (int k = 0; k < 4; k++) {
      ivec2 o = ivec2(k & 1, k >> 1);
      ivec2 q = clamp(ivec2(b) + o, ivec2(0), size - 1);
      vec2 g = mix(1.0 - fr, fr, vec2(o));
      float wk = g.x * g.y;
      if (wk < 1e-3 || !sameDepth(texelFetch(depPrev, q, 0).r, d)) continue;
      acc += texelFetch(hist, q, 0) * wk;
      w += wk;
    }
    return w > 0.0 ? acc / w : vec4(0.0);
  }
`;
