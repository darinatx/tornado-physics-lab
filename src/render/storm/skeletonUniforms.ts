/** The storm structure (src/core/storm skeleton) and life cycle as the cloud shaders' uniforms. */
import * as THREE from "three";
import type { Skeleton } from "../../core/storm";

export function skeletonUniforms() {
  return {
    uUp: { value: new THREE.Vector2() },
    uTiltV: { value: new THREE.Vector2() },
    uShearV: { value: new THREE.Vector2(1, 0) },
    uWallC: { value: new THREE.Vector3(0, 0, 1.6) },
    uCoreP: { value: new THREE.Vector2() },
    // whole-storm life cycle; these defaults are the mature storm
    uTop: { value: 12 },
    uRainGround: { value: 1 },
    uDecay: { value: 0 },
  };
}

export function applySkeleton(u: ReturnType<typeof skeletonUniforms>, sk: Skeleton): void {
  u.uUp.value.set(...sk.updraft);
  u.uTiltV.value.set(...sk.tilt);
  u.uShearV.value.set(...sk.shear);
  u.uWallC.value.set(...sk.wall);
  u.uCoreP.value.set(...sk.core);
}
