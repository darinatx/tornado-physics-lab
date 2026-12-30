/**
 * Single drops of rain round a camera that stands in it (Spec 11 v2.13): streaks in a box that goes with the camera,
 * falling and blowing along in the sim's wind there. Drawing only.
 */
import * as THREE from "three";
import { STORM_LOOK } from "../../config/render";
import { createRng } from "../../core/math/rng";

const { n: MOST, box: BOX } = STORM_LOOK.drops;

export function createRainDrops() {
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  geo.index = quad.index;
  geo.setAttribute("position", quad.attributes.position!);
  const rng = createRng(7);
  const seeds = new Float32Array(MOST * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rng();
  geo.setAttribute("aR", new THREE.InstancedBufferAttribute(seeds, 4));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uVP: { value: new THREE.Matrix4() },
      uCam: { value: new THREE.Vector3() },
      uVel: { value: new THREE.Vector3() },
      uOff: { value: new THREE.Vector3() },
      uPx: { value: 0.001 },
      tDepth: { value: null as THREE.Texture | null },
      uLogFar: { value: 1 },
      uCol: { value: new THREE.Color(0.62, 0.66, 0.7) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aR; uniform mat4 uVP; uniform vec3 uCam, uVel, uOff; uniform float uPx;
      varying float vA, vW; varying vec2 vQ;
      const float B = ${BOX.toFixed(1)};
      void main() {
        vec3 q = fract(aR.xyz + (uOff * (0.85 + 0.3 * aR.w) - uCam) / B) * B - 0.5 * B; // from the camera
        float d = length(q);
        vec3 dir = normalize(uVel);
        vec3 side = normalize(cross(dir, q / max(d, 0.1)));
        float w = 0.0022, wp = max(w, 0.75 * uPx * d); // at least a pixel or so across, fainter instead
        vec3 pw = uCam + q + side * position.x * wp + dir * position.y * length(uVel) * 0.017; // (as far as it falls in 1/30 s)
        vA = min(1.0, w / wp + 0.12) * smoothstep(0.5 * B, 0.3 * B, d) * smoothstep(0.6, 1.8, d);
        vQ = position.xy;
        gl_Position = uVP * vec4(pw, 1.0);
        vW = gl_Position.w;
        if (uCam.y + q.y < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth; uniform float uLogFar; uniform vec3 uCol;
      varying float vA, vW; varying vec2 vQ;
      void main() {
        float w = exp2(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).x * uLogFar) - 1.0;
        if (w < vW) discard;
        gl_FragColor = vec4(uCol, vA * 0.5 * (1.0 - abs(vQ.x)) * (1.0 - vQ.y * vQ.y));
      }`,
  });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const vel = new THREE.Vector3(0, -7, 0);
  const off = new THREE.Vector3();
  let last = 0;
  let begun = false;
  return {
    scene,
    /** This frame's drops: `rain` (the storm's rain there, 0..~1.5) at the clouds' time `t` (s) in the wind there (m/s). */
    update(camera: THREE.PerspectiveCamera, rain: number, t: number, wind: { x: number; y: number; z: number }, depth: THREE.Texture, logFar: number, height: number): void {
      const dt = Math.min(0.1, Math.max(0, t - last));
      last = t;
      const k = begun ? 1 - Math.exp(-dt / 0.4) : 1; // (they take a moment to follow a change of wind)
      begun = true;
      vel.x += (wind.x - vel.x) * k;
      vel.z += (wind.z - vel.z) * k;
      vel.y += (Math.min(wind.y, 20) - (6 + 3 * Math.min(1, rain)) - vel.y) * k; // drops of 2 to 4 mm fall at 6 to 9 m/s
      off.addScaledVector(vel, dt);
      const u = mat.uniforms;
      (u.uVP!.value as THREE.Matrix4).multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      (u.uCam!.value as THREE.Vector3).copy(camera.position);
      (u.uVel!.value as THREE.Vector3).copy(vel);
      (u.uOff!.value as THREE.Vector3).copy(off);
      u.uPx!.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
      u.tDepth!.value = depth;
      u.uLogFar!.value = logFar;
      geo.instanceCount = Math.floor(MOST * Math.min(1, rain / 0.6));
    },
  };
}
