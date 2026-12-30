/**
 * Bakes the tornado (funnel, debris cloud, suction vortices) and its self-shadowing into a
 * small 3D grid around it. The raymarch then reads two textures near the tornado instead of
 * evaluating the density function and four extra shadow samples at every step, which is what made
 * close-up views expensive. The density only marks where the tornado is (the raymarch draws it at
 * full detail from the live function) and its shadow is smooth, so the grid is rebuilt as the
 * tornado's air moves, in parts (Spec 11 v2.8, STORM-30).
 */
import * as THREE from "three";
import { TORNADO_BAKE } from "../../config/render";
import { BakePacer, BakeWork } from "./bakePacing";
import type { BakeJob } from "./bakePacing";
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

  const pacer = new BakePacer({ fastestCloud: 1, lag: TORNADO_BAKE.lag, maxEvery: TORNADO_BAKE.maxEvery }); // (told the way itself, in cells)
  const work = new BakeWork();
  const box = new THREE.Vector4(); // where the grid belongs now
  let frame = 0; // since the grid was last put down afresh
  const jobs: BakeJob[] = [[densMat, dens] as const, [lightMat, light] as const].flatMap(([mat, rt]) =>
    Array.from({ length: TORGRID.nh }, (_, k) => ({
      cost: 1,
      run() {
        mesh.material = mat;
        mat.uniforms.uLayerV!.value = (k + 0.5) / TORGRID.nh;
        renderer.setRenderTarget(rt, k);
        render(scene, cam);
      },
    })),
  );
  return {
    density: dens.texture,
    light: light.texture,
    /** The grids are gone (a lost graphics context): both afresh at the next draw. */
    reset(): void {
      frame = 0;
      work.drop();
    },
    /** Go on with the grid's rebuild. `air`: how far (km) the tornado's peak wind has carried since the last frame; `tierEvery`,
     *  `paced`: as for the storm's grids. */
    bake(air: number, tierEvery: number, paced: boolean): void {
      const A = tor.uTorA!.value as THREE.Vector4; // base e, n, top, rope
      const B = tor.uTorB!.value as THREE.Vector4; // r0, rTop, reach, on
      const C = tor.uTorC!.value as THREE.Vector4; // debris R, debris top, strength, multi-vortex
      const G = tor.uTorGrid!.value as THREE.Vector4;
      const L = tor.uForm!.value as THREE.Vector4; // how it leans and kinks while it forms
      if (B.w < 0.5) return this.reset();
      const lean = Math.hypot(A.x, A.y);
      const half = Math.max(B.y, C.x * 3.3) + 0.5 * lean + 0.75 * A.w + 0.08 + Math.hypot(L.z, L.w) + 0.05 * L.y;
      box.set(A.x * 0.5, A.y * 0.5, half, A.z + 0.06);
      // The grid stays where it was put until the next rebuild, for what it holds fits only there. A new tornado, or one changed by
      // more than the air may move: all of it at once.
      const cell = (2 * G.z) / TORGRID.n;
      if (Math.max(Math.abs(box.x - G.x), Math.abs(box.y - G.y), Math.abs(box.z - G.z), Math.abs(box.w - G.w)) > TORNADO_BAKE.lag * cell) this.reset();
      const every = Math.max(TORNADO_BAKE.minEvery, tierEvery);
      const way = frame === 0 ? 0 : air / cell;
      if (pacer.due(frame, way, every, paced)) {
        work.finish();
        G.copy(box);
        work.begin(jobs);
      }
      work.run(frame === 0 ? 1 : pacer.share(way, every, paced));
      frame++;
    },
  };
}
