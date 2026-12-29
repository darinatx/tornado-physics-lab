/** What the layers draw of the town, against what is in view (Spec 06, REND-51). */
import * as THREE from "three";
import { expect } from "vitest";
import { createBlockLayer } from "../../src/render/blocks";
import { createHouseLayer } from "../../src/render/houses";
import { createPoleLayer } from "../../src/render/poles";
import { createTreeLayer } from "../../src/render/trees";
import { createVehicleLayer } from "../../src/render/vehicles";
import type { BlockOf } from "../../src/render/cellDraws";

export type Layers = ReturnType<typeof makeLayers>;
export const makeLayers = () => ({ houses: createHouseLayer(), blocks: createBlockLayer(), trees: createTreeLayer(), poles: createPoleLayer(), vehicles: createVehicleLayer() });

export const camera = new THREE.PerspectiveCamera(55, 16 / 9, 1, 30_000);
export const frustum = new THREE.Frustum();
/** Look from one point at another; the four sides and the near side of what is seen. */
export function look(from: readonly [number, number, number], to: readonly [number, number, number]): readonly THREE.Plane[] {
  camera.position.set(...from);
  camera.lookAt(...to);
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return frustum.planes.filter((_, k) => k !== 4);
}

const plainNumbers = (a: unknown): boolean => (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute !== true;
/** The mesh that holds a layer's numbers, not one that draws a run of them. */
export const holds = (o: THREE.Mesh): boolean => plainNumbers(o instanceof THREE.InstancedMesh ? o.instanceMatrix : o.geometry.attributes.aA);
const attributesOf = (o: THREE.Mesh) => {
  const own = Object.entries(o.geometry.attributes).filter(([, a]) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute || !plainNumbers(a)).map(([, a]) => a);
  return (o instanceof THREE.InstancedMesh ? [o.instanceMatrix, ...(o.instanceColor ? [o.instanceColor] : []), ...own] : own) as THREE.BufferAttribute[];
};
/** Which numbers mesh `o` draws, by the buffer they are in: [buffer, slot]. */
export function slotsOf(o: THREE.Mesh): { key: object; from: number; count: number } {
  const all = attributesOf(o).map((a) => {
    if (plainNumbers(a)) return { key: a as object, from: 0 };
    const v = a as unknown as THREE.InterleavedBufferAttribute;
    // (As the graphics card is told: this many numbers a thing, beginning at this one.)
    expect([v.data.stride, v.offset % v.itemSize]).toEqual([v.itemSize, 0]);
    // (A block of the layer's numbers: none is drawn from past its end.)
    const { of, first } = v.data as THREE.InterleavedBuffer & Partial<BlockOf>;
    const n = o instanceof THREE.InstancedMesh ? o.count : (o.geometry as THREE.InstancedBufferGeometry).instanceCount;
    expect(v.offset / v.data.stride + n).toBeLessThanOrEqual(v.data.count);
    return { key: (of ?? v.data) as object, from: (first ?? 0) + v.offset / v.data.stride };
  });
  // Place, color and the rest are all of the same thing.
  for (const a of all) expect(a.from).toBe(all[0]!.from);
  return { key: all[0]!.key, from: all[0]!.from, count: o instanceof THREE.InstancedMesh ? o.count : (o.geometry as THREE.InstancedBufferGeometry).instanceCount };
}

const m = new THREE.Matrix4();
const p = new THREE.Vector3();
const ball = new THREE.Sphere();
/** Points all over a shape: its corners, and the middles of its triangles and their sides. */
const pointsOf = new WeakMap<object, THREE.Vector3[]>();
function shapePoints(g: THREE.BufferGeometry): THREE.Vector3[] {
  const known = pointsOf.get(g.attributes.position!);
  if (known) return known;
  const a = g.attributes.position!;
  const n = g.index?.count ?? a.count;
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(a, g.index ? g.index.getX(i) : i);
  const out = new Map<string, THREE.Vector3>();
  const add = (v: THREE.Vector3) => out.set(v.toArray().map((x) => x.toFixed(5)).join(), v);
  for (let i = 0; i < n; i += 3) {
    const [x, y, z] = [at(i), at(i + 1), at(i + 2)];
    for (const v of [x, y, z]) add(v);
    for (const [s, t] of [[x, y], [y, z], [z, x]] as const) add(s.clone().lerp(t, 0.5));
    add(x.clone().add(y).add(z).divideScalar(3));
  }
  const list = [...out.values()];
  pointsOf.set(a, list);
  return list;
}
/** Is any of these points in view? (null: slot s draws nothing.) */
function seenAt(o: THREE.Mesh, s: number, planes: readonly THREE.Plane[]): boolean | null {
  const inside = (v: THREE.Vector3) => planes.every((k) => k.distanceToPoint(v) >= 0);
  if (!(o instanceof THREE.InstancedMesh)) {
    const { aA, aB, aW } = o.geometry.attributes;
    if (!(aW!.getY(s) > 0)) return null;
    return Array.from({ length: 21 }, (_, k) => k / 20).some((u) => inside(new THREE.Vector3().fromBufferAttribute(aA!, s).lerp(p.fromBufferAttribute(aB!, s), u).setY(aA!.getY(s) + u * (aB!.getY(s) - aA!.getY(s)) - 4 * aW!.getX(s) * u * (1 - u))));
  }
  o.getMatrixAt(s, m);
  if (!m.elements.slice(0, 3).some(Boolean)) return null;
  if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
  ball.copy(o.geometry.boundingSphere!).applyMatrix4(m);
  if (planes.some((k) => k.distanceToPoint(ball.center) < -ball.radius)) return false;
  return shapePoints(o.geometry).some((v) => inside(p.copy(v).applyMatrix4(m)));
}

/** Everything in view is drawn, once, and nothing else than what the layers hold. Returns how many things there are, are in view, and are drawn. */
export function check(L: Layers, planes: readonly THREE.Plane[]) {
  const sum = { all: 0, seen: 0, drawn: 0, triangles: 0, of: 0, runs: 0 };
  for (const [name, layer] of Object.entries(L)) {
    const drawn = new Map<object, Uint8Array>();
    const meshes = layer.group.children as THREE.Mesh[];
    for (const o of meshes) if (holds(o)) drawn.set(slotsOf(o).key, new Uint8Array(slotsOf(o).count));
    for (const o of meshes) {
      if (!o.visible) continue;
      const { key, from, count } = slotsOf(o);
      const mine = drawn.get(key);
      expect(mine, `${name}: a run of numbers that are gone`).toBeDefined();
      expect(from + count).toBeLessThanOrEqual(mine!.length);
      for (let s = from; s < from + count; s++) mine![s]!++;
      sum.runs++;
      sum.triangles += (count * (o.geometry.index ?? o.geometry.attributes.position!).count) / 3;
    }
    for (const o of meshes) {
      if (!holds(o)) continue;
      const { key, count } = slotsOf(o);
      const mine = drawn.get(key)!;
      sum.of += (count * (o.geometry.index ?? o.geometry.attributes.position!).count) / 3;
      for (let s = 0; s < count; s++) {
        const seen = seenAt(o, s, planes);
        if (seen === null) continue;
        sum.all++;
        if (seen) sum.seen++;
        if (mine[s]) sum.drawn++;
        if (seen ? mine[s] !== 1 : mine[s]! > 1) expect.fail(`${name}: slot ${s} of ${count} ${seen ? "is in view" : "is out of view"} and drawn ${mine[s]} times`);
      }
    }
  }
  return sum;
}
