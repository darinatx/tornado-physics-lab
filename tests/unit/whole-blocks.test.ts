/** A typed building without damage in as few boxes as it can be (Spec 06 v1.54, REND-52). */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { BLOCK_TYPE_IDS, BLOCK_TYPES } from "../../src/config/blockTypes";
import type { BlockTypeId } from "../../src/config/blockTypes";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { randomBlockSpec } from "../../src/core/blocks/layout";
import { BAY, CELL } from "../../src/core/blocks/types";
import type { BlockBuilding } from "../../src/core/blocks/types";
import { createRng } from "../../src/core/math/rng";
import { blockInstances, createBlockLayer, wholeBlock, wholeBoxes } from "../../src/render/blocks";

const make = (type: BlockTypeId, seed = 1, x = 0, z = 0): BlockBuilding => createBlockBuilding({ ...randomBlockSpec(type, 100_000 + seed, createRng(seed), x, z, 0.4) });
type Shape = ReturnType<typeof blockInstances>[number];

/** Where a ray from `from` along `dir` comes into each box or window, nearest first. */
function hits(list: readonly { to: THREE.Matrix4; color: number }[], from: THREE.Vector3, dir: THREE.Vector3): { at: number; color: number }[] {
  const out: { at: number; color: number }[] = [];
  const [o, d] = [new THREE.Vector3(), new THREE.Vector3()];
  for (const { to, color } of list) {
    o.copy(from).applyMatrix4(to);
    d.copy(from).add(dir).applyMatrix4(to).sub(o);
    let [a, b] = [0, Infinity];
    for (const k of ["x", "y", "z"] as const) {
      const [p, q] = [(-0.5 - o[k]) / d[k], (0.5 - o[k]) / d[k]];
      [a, b] = [Math.max(a, Math.min(p, q)), Math.min(b, Math.max(p, q))];
    }
    if (a < b) out.push({ at: a, color });
  }
  return out.sort((p, q) => p.at - q.at);
}
/** Does the ray cross the plane of a gable end where its wedge is? */
function throughGable(b: BlockBuilding, from: THREE.Vector3, dir: THREE.Vector3): boolean {
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const along = (x: number, z: number): [number, number] => [x * c - z * s, x * s + z * c];
  const [[u, v], [du, dv]] = [along(from.x - b.x, from.z - b.z), along(dir.x, dir.z)];
  return [-1, 1].some((e) => {
    const t = ((e * b.width) / 2 - u) / du;
    const y = from.y + t * dir.y;
    return t > 0 && Math.abs(v + t * dv) < b.depth / 2 + 0.1 && y > b.height - 0.1 && y < b.height + b.rise + 0.1;
  });
}
const solids = (list: readonly Shape[]) =>
  list.map((i) => ({
    color: i.color,
    // (A window as thick as a hair; wedges and spires are drawn in both and stop no ray here.)
    to: new THREE.Matrix4().compose(new THREE.Vector3(...i.p), new THREE.Quaternion(...i.q), new THREE.Vector3(i.s[0], i.s[1], i.shape ? 1e-3 : i.s[2])).invert(),
  }));

describe("Spec 06 v1.54 — a whole building in few boxes", () => {
  test.each(BLOCK_TYPE_IDS.filter((t) => !BLOCK_TYPES[t].round))("REND-52: from outside a whole %s looks the same in few boxes: doors, windows and all", (type) => {
    const b = make(type);
    expect(wholeBlock(b)).toBe(true);
    const all = blockInstances(b, false);
    const windows = all.filter((i) => i.shape === "window");
    const few = wholeBoxes(b);
    expect(few.length).toBeLessThan(0.8 * all.filter((i) => !i.shape).length);
    const [A, B] = [solids([...all.filter((i) => !i.shape), ...windows]), solids([...few, ...windows])];
    const rng = createRng(7);
    const r = Math.hypot(b.width, b.depth) / 2 + 4;
    const [from, to] = [new THREE.Vector3(), new THREE.Vector3()];
    let met = 0;
    for (let k = 0; k < 1500; k++) {
      const a = 2 * Math.PI * rng();
      from.set(b.x + r * Math.cos(a), 0.3 + 1.5 * b.top * rng(), b.z + r * Math.sin(a));
      to.set(b.x + (rng() - 0.5) * b.width, b.top * rng(), b.z + (rng() - 0.5) * b.depth).sub(from).normalize();
      const [was, now] = [hits(A, from, to), hits(B, from, to)];
      // (A gable's end is a wedge, which isn't among the boxes: a ray through one says nothing.)
      if (b.rise > 0 && throughGable(b, from, to)) continue;
      expect(now.length > 0).toBe(was.length > 0);
      if (!was.length) continue;
      met++;
      // As far off, and of a color that was to be seen there (where two share a face or overlap by a hair, either).
      expect(Math.abs(now[0]!.at - was[0]!.at)).toBeLessThan(0.03);
      expect(was.filter((h) => h.at < was[0]!.at + 0.03).map((h) => h.color)).toContain(now[0]!.color);
    }
    expect(met).toBeGreaterThan(500);
  });

  const drawn = (layer: ReturnType<typeof createBlockLayer>) => {
    const mesh = layer.group.children[0] as THREE.InstancedMesh;
    return Array.from({ length: mesh.count }, (_, k) => mesh.instanceMatrix.array.slice(16 * k, 16 * k + 12).some(Boolean)).filter(Boolean).length;
  };
  const boxesOf = (b: BlockBuilding) => blockInstances(b, false).filter((i) => !i.shape).length;

  test("REND-52: whatever goes, moves or breaks, the building is drawn with all its parts from then on; repaired, in few again", () => {
    const ways: [string, BlockTypeId, (b: BlockBuilding) => void][] = [
      ["a window", "midRise", (b) => (b.bayState[b.bays.findIndex((w) => w.glass)]! |= BAY.glass)],
      ["a wall", "stripMall", (b) => (b.bayState[0]! |= BAY.wall)],
      ["a sign", "stripMall", (b) => (b.bayState[0]! |= BAY.trim)],
      ["roofing", "bigBox", (b) => (b.cellState[3]! |= CELL.cover)],
      ["a wall within", "schoolWing", (b) => (b.crossDown[0] = 1)],
      ["a frame", "metalBuilding", (b) => (b.frameDown[1] = 1)],
      ["an anchor", "metalBuilding", (b) => (b.anchorDown[1] = 1)],
      ["its bracing", "metalBuilding", (b) => (b.bracingDown = true)],
      ["the spire", "churchSteeple", (b) => (b.spireDown = true)],
      ["its place", "doubleWide", (b) => (b.shift = { x: 0.2, z: 0 })],
      ["its stand", "singleWide", (b) => (b.rolledAt = 3)],
      ["its rating", "warehouse", (b) => (b.dod = 1)],
    ];
    for (const [what, type, change] of ways) {
      const [b, fresh] = [make(type), make(type)];
      const other = make("bigBox", 2, 300);
      const list = [b, other];
      const layer = createBlockLayer();
      layer.sync(list, false);
      const [few, rest] = [wholeBoxes(b).length, wholeBoxes(other).length];
      expect(drawn(layer), what).toBe(few + rest);
      change(b);
      expect(wholeBlock(b), what).toBe(false);
      b.rev++;
      layer.sync(list, false);
      expect(drawn(layer), what).toBe(boxesOf(b) + rest);
      for (const k of ["bayState", "cellState", "crossDown", "frameDown", "anchorDown"] as const) b[k].set(fresh[k]);
      Object.assign(b, { bracingDown: false, spireDown: false, shift: null, rolledAt: -1, dod: 0 });
      b.rev++;
      layer.sync(list, false);
      expect(drawn(layer), what).toBe(few + rest);
      expect((layer.group.children[0] as THREE.InstancedMesh).count, what).toBeLessThan(4 * (few + rest));
    }
  });

  test("REND-52: with the camera in a building, or at its wall, what stands within is drawn, and only there", () => {
    const [b, other] = [make("warehouse"), make("bigBox", 2, 300)];
    const list = [b, other];
    const layer = createBlockLayer();
    const at = (u: number, y: number, v: number) => {
      const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
      layer.sync(list, false, [], undefined, 0, { x: b.x + u * c + v * s, y, z: b.z - u * s + v * c });
      return drawn(layer);
    };
    const [few, open] = [wholeBoxes(b).length + wholeBoxes(other).length, boxesOf(b) + wholeBoxes(other).length];
    expect(open).toBeGreaterThan(few);
    // Outside, then in by each side and over the roof, and out again.
    expect(at(b.width / 2 + 5, 2, 0)).toBe(few);
    expect(at(b.width / 2 + 1, 2, 0)).toBe(open);
    expect(at(0, 2, 0)).toBe(open);
    expect(at(0, 2, b.depth / 2 + 5)).toBe(few);
    expect(at(0, 2, -b.depth / 2 - 1)).toBe(open);
    expect(at(0, b.top + 5, 0)).toBe(few);
    // The first picture of a town, too.
    const fresh = createBlockLayer();
    fresh.sync(list, false, [], undefined, 0, { x: b.x, y: 2, z: b.z });
    expect(drawn(fresh)).toBe(open);
  });
});
