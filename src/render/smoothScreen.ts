/**
 * The plain picture on a screen without edge smoothing of its own (Spec 06 v1.46, REND-42): the scene goes into a target with
 * four samples a pixel, colored exactly as on the screen, and from there onto it. Made when first needed.
 */
import * as THREE from "three";

export interface SmoothScreen {
  render(scene: THREE.Object3D, camera: THREE.Camera): void;
  /** Give the target back (what is drawn now smooths its own edges). */
  release(): void;
}

export function createSmoothScreen(renderer: THREE.WebGLRenderer): SmoothScreen {
  let target: THREE.WebGLRenderTarget | null = null;
  const size = new THREE.Vector2();
  const map = { value: null as THREE.Texture | null };
  const copy = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: { map },
      vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: "uniform sampler2D map;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0); }",
    }),
  );
  copy.frustumCulled = false;
  const page = new THREE.Scene().add(copy);
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    render(scene, camera) {
      renderer.getDrawingBufferSize(size);
      if (!target) {
        target = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, colorSpace: renderer.outputColorSpace });
        // The bytes as the screen has them. (Left to three.js the picture gets an sRGB format and its samples a plain one: the card refuses to merge them.)
        target.texture.internalFormat = "RGBA8";
        // (three.js's mark for a target that is a screen: tone mapping, color space and background as on the page.)
        (target as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
      } else if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      map.value = target.texture;
      renderer.setRenderTarget(null);
      renderer.render(page, eye);
    },
    release() {
      target?.dispose();
      target = null;
      map.value = null;
    },
  };
}
