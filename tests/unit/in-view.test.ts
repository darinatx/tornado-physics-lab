/** Of the simulated town only what is in view is drawn (Spec 06 v1.54, REND-51). */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { TOWN_CELLS } from "../../src/config/render";
import type { Piece } from "../../src/core/debris/piece";
import { createRng } from "../../src/core/math/rng";
import { createBlockLayer } from "../../src/render/blocks";
import { CellDraws, drawnRuns, inCells } from "../../src/render/cellDraws";
import { createHouseLayer } from "../../src/render/houses";
import { createPoleLayer } from "../../src/render/poles";
import { createTreeLayer } from "../../src/render/trees";
import { createVehicleLayer } from "../../src/render/vehicles";
import type { TownId } from "../../src/sim/mixedTown";
import { createWorld } from "../../src/sim/world";
import type { World } from "../../src/sim/world";
import { Card } from "../card";
import { rec } from "../houseHelpers";
import { sharedTown } from "../towns";

type Layers = ReturnType<typeof makeLayers>;
const makeLayers = () => ({ houses: createHouseLayer(), blocks: createBlockLayer(), trees: createTreeLayer(), poles: createPoleLayer(), vehicles: createVehicleLayer() });

const camera = new THREE.PerspectiveCamera(55, 16 / 9, 1, 30_000);
const frustum = new THREE.Frustum();
/** Look from one point at another; the four sides and the near side of what is seen. */
function look(from: readonly [number, number, number], to: readonly [number, number, number]): readonly THREE.Plane[] {
  camera.position.set(...from);
  camera.lookAt(...to);
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return frustum.planes.filter((_, k) => k !== 4);
}

const plainNumbers = (a: unknown): boolean => (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute !== true;
/** The mesh that holds a layer's numbers, not one that draws a run of them. */
const holds = (o: THREE.Mesh): boolean => plainNumbers(o instanceof THREE.InstancedMesh ? o.instanceMatrix : o.geometry.attributes.aA);
const attributesOf = (o: THREE.Mesh) => {
  const own = Object.entries(o.geometry.attributes).filter(([, a]) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute || !plainNumbers(a)).map(([, a]) => a);
  return (o instanceof THREE.InstancedMesh ? [o.instanceMatrix, ...(o.instanceColor ? [o.instanceColor] : []), ...own] : own) as THREE.BufferAttribute[];
};
/** Which numbers mesh `o` draws, by the buffer they are in: [buffer, slot]. */
function slotsOf(o: THREE.Mesh): { key: object; from: number; count: number } {
  const all = attributesOf(o).map((a) => {
    if (plainNumbers(a)) return { key: a as object, from: 0 };
    const v = a as unknown as THREE.InterleavedBufferAttribute;
    // (As the graphics card is told: this many numbers a thing, beginning at this one.)
    expect([v.data.stride, v.offset % v.itemSize]).toEqual([v.itemSize, 0]);
    return { key: v.data as object, from: v.offset / v.data.stride };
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
function check(L: Layers, planes: readonly THREE.Plane[]) {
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

function draw(L: Layers, w: World, planes: readonly THREE.Plane[], o: { t?: number; far?: number; colors?: boolean; pieces?: Piece[] } = {}) {
  const { t = 0, far = 700, colors = false, pieces = [] } = o;
  const at = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  L.houses.sync(w.buildings, colors, { ...at, far });
  L.blocks.sync(w.blocks, colors, pieces, undefined, t);
  L.trees.sync(w.trees!, t, colors, null, { ...at, far });
  L.poles.sync(w.poles!, t, colors, 1080);
  L.vehicles.sync(w.vehicles!, at, colors);
  for (const l of Object.values(L)) l.show(frustum);
  return planes;
}

describe("Spec 06 v1.54 — only what is in view of the town", () => {
  test("REND-51: runs of cells in view, with little hidden in between", () => {
    const starts = [0, 10, 20, 30, 100, 110];
    const seen = (l: number[]) => (r: number) => l.includes(r);
    const runs = (l: number[], gap: number) => drawnRuns(5, (r) => starts[r]!, seen(l), gap);
    expect(runs([0, 1, 2, 3, 4], 0)).toEqual([[0, 5]]);
    expect(runs([], 50)).toEqual([]);
    expect(runs([0, 2, 4], 0)).toEqual([[0, 1], [2, 3], [4, 5]]);
    expect(runs([0, 2, 4], 10)).toEqual([[0, 3], [4, 5]]);
    expect(runs([0, 2, 4], 70)).toEqual([[0, 5]]);
    // The order: cells row by row, things of a cell as they were; far outside the ground too.
    const S = TOWN_CELLS.size;
    const at = [[1.5, 0.5], [0.5, 0.5], [-3.5, 1.5], [0.4, 0.4], [1e6, -1e6]].map(([x, z]) => ({ x: x! * S, z: z! * S }));
    const { order, from } = inCells(at.length, (i) => at[i]!);
    expect([[...order], from]).toEqual([[4, 1, 3, 0, 2], [0, 1, 3, 4, 5]]);
    expect(inCells(0, () => at[0]!)).toEqual({ order: new Uint32Array(0), from: [0] });
  });

  test.each(["mixed", "winding"] as TownId[])("REND-51: in the %s town all that is in view is drawn, once, from anywhere, also near and far shapes and damage colors", (town) => {
    const w = sharedTown(town);
    const L = makeLayers();
    const rng = createRng(7);
    let [seen, drawn, all] = [0, 0, 0];
    for (let k = 0; k < 12; k++) {
      // From street level, over the roofs and high up; some looking down, out of the town, or straight at a wall.
      const y = [2, 12, 60, 400][k % 4]!;
      const from = [(rng() - 0.5) * 2600, y, (rng() - 0.5) * 2600] as const;
      const a = rng() * 2 * Math.PI;
      const planes = look(from, [from[0] + 100 * Math.cos(a), y - [0, 5, 40, 300][k % 4]!, from[2] + 100 * Math.sin(a)]);
      const s = check(L, draw(L, w, planes, { far: [300, 900, Infinity][k % 3]!, colors: k > 8 }));
      seen += s.seen;
      drawn += s.drawn;
      all += s.all;
    }
    expect(seen).toBeGreaterThan(0.05 * all);
    expect(drawn).toBeLessThan(0.6 * all);
    // Looking up at the sky from outside: nothing.
    const s = check(L, draw(L, w, look([4000, 200, 0], [4000, 900, 1])));
    expect([s.seen, s.runs]).toEqual([0, s.runs]);
    expect(s.drawn).toBeLessThan(0.02 * s.all);
  });

  test("REND-51: what the storm broke, threw, rolled and felled while out of view is there when one turns round, wherever it is now", () => {
    const w = createWorld(3, true, undefined, undefined, undefined, undefined, "mixed");
    const L = makeLayers();
    const card = new Card();
    const rng = createRng(11);
    const any = (n: number) => Math.floor(rng() * n);
    const anywhere = (): [number, number, number] => [(rng() - 0.5) * 3000, 1 + rng() * 200, (rng() - 0.5) * 3000];
    const turn = (): [number, number, number, number] => new THREE.Quaternion().setFromEuler(new THREE.Euler(6 * rng(), 6 * rng(), 6 * rng())).toArray() as [number, number, number, number];
    const mark = (stand: { version: number }, i: number) => {
      (stand as unknown as { view: Set<number> }).view.add(i);
      stand.version++;
    };
    const homes = w.blocks.filter((b) => /Wide/.test(b.type));
    expect(homes.length).toBeGreaterThan(5);
    const bodies = new Map<number, Piece>();
    let t = 10;
    // Two ways to look, one after the other: what happens in one is out of view in the other.
    const views = [[[0, 60, 0], [500, 0, 300]], [[0, 60, 0], [-500, 0, -300]], [[1200, 5, 1200], [0, 5, 0]], [[-1500, 300, 0], [-1400, 200, 0]]] as const;
    for (let round = 0; round < 12; round++) {
      t += 0.4;
      for (let k = 0; k < 25; k++) {
        const b = w.buildings[any(w.buildings.length)]!;
        for (let n = any(6); n > 0; n--) b.panels[any(b.panels.length)]!.failed = rec("wallPanel", n);
        for (let n = any(6); n > 0; n--) b.sections[any(b.sections.length)]!.deck = rec("roofDeck", n);
        b.dod = 6;
        b.rev++;
        const i = any(w.trees!.specs.length);
        const tree = w.trees!.states[i]!;
        const how = [{ mode: "snapped", snapZ: 3, dod: 4 }, { mode: "uprooted", dod: 3 }, { leafLeft: 0.4, crownLeft: 0.6, dod: 2 }, { mode: "uprooted", dod: 3, body: [...anywhere(), ...turn()] }][k % 4]!;
        Object.assign(tree, { fallDir: 6 * rng(), failTime: t }, how);
        mark(w.trees!, i);
        const c = any(w.vehicles!.specs.length);
        w.vehicles!.start(c, t, 120);
        w.vehicles!.move(c, anywhere(), turn(), true);
        if (k % 3 === 0) w.vehicles!.dent(c, k % 4, 60_000, 2, 0.1);
        if (k % 5) continue;
        const n = any(w.poles!.specs.length);
        Object.assign(w.poles!.states[n]!, { dod: 4, brokenAt: t, leanDir: 6 * rng(), pos: anywhere(), q: turn() });
        mark(w.poles!, n);
        const home = homes[any(homes.length)]!;
        home.rolledAt = t;
        const [x, y, z] = anywhere();
        bodies.set(home.id, { id: 1e6 + home.id, kind: "mobileHome", pos: { x, y, z }, q: turn(), sourceId: home.id, hidden: false } as unknown as Piece);
      }
      const [from, to] = views[round % views.length]!;
      const s = check(L, draw(L, w, look(from, to), { t, far: 500, pieces: [...bodies.values()], colors: round % 5 === 4 }));
      expect(s.seen).toBeGreaterThan(100);
      // And the card has it.
      if (round % 3 === 0 || round === 7) for (const l of Object.values(L)) {
        card.draw(l.group);
        expect(card.stale(l.group)).toBe(0);
        expect(card.draw(l.group).bytes).toBe(0);
      }
      if (round === 6) card.lose();
    }
    // Another run's town, and back to a whole one.
    const next = sharedTown("mixed");
    const s = check(L, draw(L, next, look([0, 60, 0], [500, 0, 300])));
    expect(s.seen).toBeGreaterThan(100);
    // As good as if it had never held another: no more is drawn than by new layers.
    const fresh = makeLayers();
    expect(s.drawn).toBeLessThanOrEqual(1.02 * check(fresh, draw(fresh, next, look([0, 60, 0], [500, 0, 300]))).drawn);
  });

  test("REND-51: bounds grow at once and shrink again soon; slots made later are drawn too", () => {
    const n = 3000;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial(), 2 * n);
    new THREE.Group().add(mesh);
    const at = (i: number, x: number, z: number) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 1, z));
    for (let i = 0; i < n; i++) at(i, -100 - i, 0);
    mesh.count = n;
    const cells = new CellDraws(mesh, [0, 1000, 2000, 3000]);
    const planes = look([0, 1, 0], [100, 1, 0]);
    const drawn = () => {
      cells.show(frustum);
      return (mesh.parent!.children as THREE.InstancedMesh[]).filter((o) => o.visible).map((o) => [slotsOf(o).from, o.count]);
    };
    expect(planes.length).toBe(5);
    expect(drawn()).toEqual([]);
    at(1500, 50, 0);
    cells.wrote([[1500, 1501]]);
    expect(drawn()).toEqual([[1000, 1000]]);
    at(1500, -50, 0);
    cells.wrote([[1500, 1501]]);
    drawn();
    expect(drawn()).toEqual([]);
    // More slots than there were.
    for (let i = n; i < n + 700; i++) at(i, i === n + 600 ? 60 : -60, 0);
    mesh.count = n + 700;
    cells.wrote([[n, n + 700]]);
    expect(drawn()).toEqual([[n + 2 * TOWN_CELLS.tail, 700 - 2 * TOWN_CELLS.tail]]);
    // Fewer again: none past them.
    mesh.count = n;
    expect(drawn()).toEqual([]);
  });

  test("REND-51: looking at one corner of the four towns, at most a third of what they hold is drawn", () => {
    const w = sharedTown("four");
    const L = makeLayers();
    const xs = w.buildings.map((b) => b.x);
    const zs = w.buildings.map((b) => b.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const from = [(3 * x0 + x1) / 4, 60, (3 * z0 + z1) / 4] as const;
    const s = check(L, draw(L, w, look(from, [x0, 0, z0]), { far: 2800 }));
    console.log(`four towns, one corner: ${(s.triangles / 1e6).toFixed(1)} of ${(s.of / 1e6).toFixed(1)} M triangles in ${s.runs} draws`);
    expect(s.drawn).toBeLessThan(s.all / 3);
    expect(s.triangles).toBeLessThan(s.of / 3);
  });
});
