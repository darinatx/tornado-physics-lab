/** Of the simulated town only what is in view is drawn (Spec 06 v1.54, REND-51). */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { FAR_SHAPES, TOWN_CELLS } from "../../src/config/render";
import type { Piece } from "../../src/core/debris/piece";
import { createRng } from "../../src/core/math/rng";
import { createBlockLayer } from "../../src/render/blocks";
import { CellDraws, drawnRuns, inCells } from "../../src/render/cellDraws";
import { simpleFrom } from "../../src/render/farShapes";
import { ChangedSlots } from "../../src/render/uploads";
import { createHouseLayer } from "../../src/render/houses";
import { createPoleLayer } from "../../src/render/poles";
import { createTreeLayer } from "../../src/render/trees";
import { createVehicleLayer } from "../../src/render/vehicles";
import { createWorld } from "../../src/sim/world";
import type { World } from "../../src/sim/world";
import { Card } from "../card";
import { sharedAges } from "../harness/ages";
import { fourTowns } from "../harness/four-towns";
import { camera, check, frustum, holds, look, makeLayers, slotsOf } from "../harness/in-view";
import type { Layers } from "../harness/in-view";
import { rec } from "../houseHelpers";
import { sharedTown } from "../towns";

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
    const runs = (l: number[], gap: number) => drawnRuns(5, (r) => starts[r]!, (r) => (seen(l)(r) ? 1 : 0), () => gap).map(([a, b]) => [a, b]);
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

  test.each([["mixed", () => sharedTown("mixed")], ["generated", sharedAges]])("REND-51: in the %s town all that is in view is drawn, once, from anywhere, also near and far shapes and damage colors", (_name, town) => {
    const w = town();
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

  test("REND-54: a layer's numbers are on the graphics card in small blocks: a change sends to its own block only, and what is drawn is what was written", () => {
    const n = 3 * TOWN_CELLS.block + 500;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial(), n);
    new THREE.Group().add(mesh);
    const rng = createRng(3);
    const put = (i: number, y = 1) => (mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(20 + (i % 100), y, i / 1000)), mesh.setColorAt(i, new THREE.Color(rng(), rng(), rng())));
    for (let i = 0; i < n; i++) put(i);
    const cells = new CellDraws(mesh, Array.from({ length: Math.ceil(n / 1000) + 1 }, (_, k) => Math.min(1000 * k, n)));
    const changed = new ChangedSlots();
    const planes = look([0, 1, 0], [100, 1, 0]);
    expect(planes.length).toBe(5);
    /** The card: a copy of each buffer drawn from, brought up to date as three.js does it. Returns the numbers sent to each it had. */
    const card = new Map<THREE.InterleavedBuffer, { has: Float32Array; version: number }>();
    const send = () => {
      const sent: number[] = [];
      for (const o of mesh.parent!.children as THREE.InstancedMesh[]) {
        if (!o.visible) continue;
        for (const a of [o.instanceMatrix, o.instanceColor!] as unknown as THREE.InterleavedBufferAttribute[]) {
          const { data } = a;
          const c = card.get(data);
          if (!c) card.set(data, { has: data.array.slice() as Float32Array, version: data.version });
          else if (c.version < data.version) {
            expect(data.updateRanges.length).toBe(1);
            for (const { start, count } of data.updateRanges) c.has.set(data.array.subarray(start, start + count), start);
            sent.push(data.updateRanges[0]!.count);
            data.clearUpdateRanges();
            c.version = data.version;
          }
          const now = card.get(data)!.has;
          const { from, count } = slotsOf(o);
          const all = (a.itemSize === 16 ? mesh.instanceMatrix : mesh.instanceColor!).array;
          expect(now.slice(a.offset, a.offset + count * a.itemSize)).toEqual(all.slice(from * a.itemSize, (from + count) * a.itemSize));
        }
      }
      return sent;
    };
    const step = (...slots: number[]) => {
      for (const i of slots) changed.add(i);
      cells.wrote(changed.mark(mesh.instanceMatrix, mesh.instanceColor));
      cells.show(frustum);
      return send();
    };
    step();
    // Places and colors, four blocks each, none larger than a block.
    expect(card.size).toBe(8);
    for (const b of card.keys()) expect(b.count).toBeLessThanOrEqual(TOWN_CELLS.block);
    put(5000);
    expect(step(5000)).toEqual([16, 3]);
    // Two of one block in one go, with what is between; one on each side of a border.
    [100, 900].forEach((i) => put(i));
    expect(step(100, 900)).toEqual([801 * 16, 801 * 3]);
    [TOWN_CELLS.block - 1, TOWN_CELLS.block].forEach((i) => put(i));
    expect(step(TOWN_CELLS.block - 1, TOWN_CELLS.block)).toEqual([16, 3, 16, 3]);
    expect(step()).toEqual([]);
    // Written again and again while nobody looks: sent once, when they are drawn again.
    look([0, 1, 0], [-100, 1, 0]);
    for (let k = 0; k < 50; k++) (put(9000, 1 + k), expect(step(9000)).toEqual([]));
    look([0, 1, 0], [100, 1, 0]);
    expect(step()).toEqual([16, 3]);
  });

  test("REND-55: from where on what it leaves out is too small to see, a thing takes its simple shape, or isn't drawn where nothing of it shows", () => {
    const n = 400;
    const [full, simple] = [new THREE.BoxGeometry(2, 2, 2, 3, 3, 3), new THREE.BoxGeometry(2, 2, 2)];
    const run = (shape: THREE.BufferGeometry | null, far?: number) => {
      const mesh = new THREE.InstancedMesh(full, new THREE.MeshBasicMaterial(), n);
      new THREE.Group().add(mesh);
      // (One every 10 m into the picture, each a range by itself; every other one left of the picture.)
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(10 * i + 20, 1, i % 2 ? -50 - 20 * i : 0));
      const cells = new CellDraws(mesh, Array.from({ length: n + 1 }, (_, k) => k), null, { shape, size: FAR_SHAPES.size / 4 });
      look([0, 1, 0], [100, 1, 0]);
      cells.show(frustum, far);
      const how = new Map<number, number>();
      for (const o of mesh.parent!.children as THREE.InstancedMesh[]) {
        if (!o.visible) continue;
        const { from, count } = slotsOf(o);
        for (let s = from; s < from + count; s++) {
          expect(how.has(s)).toBe(false);
          how.set(s, o.geometry.index!.count / 3);
        }
      }
      return how;
    };
    // At a quarter of the distance that goes for four times the size; how deep in the picture counts, from the near side on.
    const far = 6000;
    const limit = (i: number) => 10 * i + 20 - 1 - camera.near >= far / 4;
    for (const shape of [simple, null]) {
      const how = run(shape, far);
      for (let i = 0; i < n; i += 2) expect(how.get(i), `thing ${i}`).toBe(limit(i) ? (shape ? 12 : undefined) : 108);
      expect([...how.values()].filter((t) => t !== 108).length > 50).toBe(shape !== null);
    }
    // Without a limit everything is there in full.
    expect(new Set(run(simple).values())).toEqual(new Set([108]));
    expect(run(null).size).toBeGreaterThanOrEqual(n / 2);
  });

  test("REND-55: a wire is left out only where it would be too faint to be drawn at all; poles and arms only change shape", () => {
    const w = sharedTown("mixed");
    const L = createPoleLayer();
    L.sync(w.poles!, 0, false, 1080);
    const all = L.group.children.filter((o) => holds(o as THREE.Mesh)) as THREE.Mesh[];
    const [pole, , , wires] = ["pole", "arm", "brace", "wires"].map((k) => all.find((o) => o.name === k)!);
    look([-2700, 40, 0], [0, 0, 0]);
    const far = simpleFrom(camera.fov, 1080);
    const drawn = (key: object) => {
      const out = new Map<number, number>();
      for (const o of L.group.children as THREE.Mesh[]) {
        if (!o.visible || slotsOf(o).key !== key) continue;
        const { from, count } = slotsOf(o);
        for (let s = from; s < from + count; s++) out.set(s, (o.geometry.index ?? o.geometry.attributes.position!).count / 3);
      }
      return out;
    };
    const keys = [slotsOf(pole!).key, slotsOf(wires!).key];
    L.show(frustum);
    const [poles, lines] = keys.map(drawn);
    L.show(frustum, far);
    const [poles2, lines2] = keys.map(drawn);
    expect([...poles2!.keys()]).toEqual([...poles!.keys()]);
    expect(Math.max(...poles2!.values())).toBeLessThan(Math.min(...poles!.values()));
    expect(lines2!.size).toBeLessThan(lines!.size);
    // The share a wire covers of the least width it is drawn at, at its nearest end (the shader's vShare).
    const { aA, aB, aW } = wires!.geometry.attributes;
    const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / 1080;
    const p = new THREE.Vector3();
    let most = 0;
    for (const s of lines!.keys()) {
      if (lines2!.has(s) || !(aW!.getY(s) > 0)) continue;
      const deep = Math.min(...[aA!, aB!].map((a) => -p.fromBufferAttribute(a, s).applyMatrix4(camera.matrixWorldInverse).z));
      most = Math.max(most, (1.6 * aW!.getY(s)) / (1.2 * pixel * deep));
    }
    expect(most).toBeGreaterThan(0.02);
    expect(most).toBeLessThan(0.03);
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
    const w = fourTowns();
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
