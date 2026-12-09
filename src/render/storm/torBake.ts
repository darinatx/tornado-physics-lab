/**
 * POC: bakes the tornado (funnel, debris cloud, suction vortices) and its self-shadowing into a
 * small 3D grid around it, every frame. The raymarch then reads two textures near the tornado
 * instead of evaluating the density function and four extra shadow samples at every step,
 * which is what made close-up views expensive.
 */
import * as THREE from "three";
import { bakeTorDensFrag, bakeTorLightFrag, fullscreenVert, TORGRID } from "./shaders";

type U = Record<string, { value: unknown }>;
type Render = (scene: THREE.Object3D, camera: THREE.Camera) => void;

export function createTornadoBaker(renderer: THREE.WebGLRenderer, render: Render, shared: U, tor: U) {
  const make = (): THREE.WebGL3DRenderTarget => {
    const rt = new THREE.WebGL3DRenderTarget(TORGRID.n, TORGRID.n, TORGRID.nh, { depthBuffer: false });
    rt.texture.format = THREE.RGFormat;
    rt.texture.type = THREE.HalfFloatType;
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.ClampToEdgeWrapping;
    return rt;
  };
  const dens = make();
  const light = make();
  const densMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeTorDensFrag, depthTest: false, depthWrite: false, uniforms: { ...shared, ...tor, uLayerV: { value: 0 } } });
  const lightMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeTorLightFrag, depthTest: false, depthWrite: false, uniforms: { ...shared, ...tor, tTor: { value: dens.texture }, uLayerV: { value: 0 } } });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), densMat);
  const scene = new THREE.Scene();
  scene.add(mesh);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let frame = 0;
  return {
    density: dens.texture,
    light: light.texture,
    /** Fit the grid around the tornado as it is now, then bake density and light. */
    bake(): void {
      const A = tor.uTorA!.value as THREE.Vector4; // base e, n, top, rope
      const B = tor.uTorB!.value as THREE.Vector4; // r0, rTop, reach, on
      const C = tor.uTorC!.value as THREE.Vector4; // debris R, debris top, strength, multi-vortex
      const G = tor.uTorGrid!.value as THREE.Vector4;
      if (B.w < 0.5) return;
      const lean = Math.hypot(A.x, A.y);
      const half = Math.max(B.y, C.x * 3.3) + 0.5 * lean + 0.75 * A.w + 0.08;
      G.set(A.x * 0.5, A.y * 0.5, half, A.z + 0.06);
      // Alternate frames: density one frame, its shadow the next. The density grid only marks
      // where the tornado is (the raymarch draws it at full detail from the live function), and
      // the shadow is smooth, so half-rate is invisible and halves the cost.
      frame++;
      const passes = frame % 2 === 0 ? ([[densMat, dens]] as const) : ([[lightMat, light]] as const);
      for (const [mat, rt] of passes) {
        mesh.material = mat;
        for (let k = 0; k < TORGRID.nh; k++) {
          mat.uniforms.uLayerV!.value = (k + 0.5) / TORGRID.nh;
          renderer.setRenderTarget(rt, k);
          render(scene, cam);
        }
      }
    },
  };
}
