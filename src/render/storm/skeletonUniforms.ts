/** POC: the storm structure (model.ts skeleton) as shader uniforms, shared by both pages. */
import * as THREE from "three";
import type { Skeleton } from "../../core/storm";

export function skeletonUniforms() {
  return {
    uUp: { value: new THREE.Vector2() },
    uTiltV: { value: new THREE.Vector2() },
    uShearV: { value: new THREE.Vector2(1, 0) },
    uFF: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
    uRF: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector2()) },
    uWallC: { value: new THREE.Vector3(0, 0, 1.6) },
    uClear: { value: new THREE.Vector4() },
    uCoreP: { value: new THREE.Vector2() },
    uIB: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector2()) },
    uTowers: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uBands: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
    uOccl: { value: 0 },
    // whole-storm life cycle (lifecycle.ts); these defaults are the mature storm
    uTop: { value: 12 },
    uOvershoot: { value: 1 },
    uAnvil: { value: new THREE.Vector3(-8, 85, 1) },
    uRainGround: { value: 1 },
    uInflowK: { value: 1 },
    uDecay: { value: 0 },
    uShelf: { value: 0 },
    uTowerFade: { value: 1 },
    uAnvilFade: { value: 1 },
  };
}

export function applySkeleton(u: ReturnType<typeof skeletonUniforms>, sk: Skeleton): void {
  u.uUp.value.set(...sk.updraft);
  u.uTiltV.value.set(...sk.tilt);
  u.uShearV.value.set(...sk.shear);
  sk.ffgf.forEach((p, i) => u.uFF.value[i]!.set(p[0], p[1]));
  sk.rfgf.forEach((p, i) => u.uRF.value[i]!.set(p[0], p[1]));
  u.uWallC.value.set(...sk.wall);
  u.uClear.value.set(...sk.clear);
  u.uCoreP.value.set(...sk.core);
  sk.inflow.forEach((p, i) => u.uIB.value[i]!.set(p[0], p[1]));
  sk.towers.forEach((t, i) => u.uTowers.value[i]!.set(...t));
  sk.bands.forEach((b, i) => u.uBands.value[i]!.set(...b));
  u.uOccl.value = sk.occl;
}
