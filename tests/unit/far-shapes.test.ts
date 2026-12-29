/** Houses and trees in fewer shapes (Spec 06 v1.48, REND-44 and REND-45). */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { LAYOUT } from "../../src/config/buildings";
import { FAR_SHAPES, TREE_POSES } from "../../src/config/render";
import { panelBase, panelCenter, panelHeight, sectionGeometry, toWorld } from "../../src/core/damage/layout";
import type { Building } from "../../src/core/damage/types";
import { FarList, simpleFrom } from "../../src/render/farShapes";
import type { Eye } from "../../src/render/farShapes";
import type { HouseLayer } from "../../src/render/houses";
import { createHouseLayer, flatwise, houseInstances, houseParts, joined } from "../../src/render/houses";
import type { Inst } from "../../src/render/houses";
import { createTreeLayer } from "../../src/render/trees";
import { twoStorySpec } from "../../src/sim/city";
import { createHouse } from "../../src/core/damage/building";
import { createRng } from "../../src/sim/rng";
import { TreeStand } from "../../src/sim/trees";
import { Card } from "../card";
import { randomHouses, rec } from "../houseHelpers";
import { sharedTown } from "../towns";

/** Houses of one and two stories, each with its own damage: some whole, some with a few parts gone, some in pieces. */
function damaged(n: number, seed: number): Building[] {
  const rng = createRng(seed + 1000);
  return randomHouses(n, seed).map(({ b: one }, i) => {
    const b = i % 3 ? one : createHouse(twoStorySpec(one, rng), rng);
    b.x = 40 * i;
    const much = [0, 0, 0.05, 0.2, 0.6][i % 5]!;
    const goes = () => rng() < much;
    b.panels.forEach((p, k) => goes() && (p.failed = rec("wallPanel", k)));
    b.siding.forEach((p, k) => goes() && (p.failed = rec("siding", k)));
    b.panes.forEach((p, k) => goes() && (p.failed = rec("window", k)));
    b.sections.forEach((s, k) => {
      if (goes()) s.cover = rec("roofCover", k);
      if (goes()) s.deck = rec("roofDeck", k);
    });
    b.bays.forEach((p, k) => goes() && (p.failed = rec("roofBay", k)));
    if (much && i % 2) b.shift = { x: 1.5, z: -0.5 };
    b.dod = much ? 1 + (i % 9) : 0;
    return b;
  });
}

const volume = (l: readonly Inst[]) => l.reduce((v, i) => v + i.s[0] * i.s[1] * i.s[2], 0);
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
/** Is this point (world) in the box, to `slack` (m)? */
function inside(o: Inst, x: number, y: number, z: number, slack = 1e-4): boolean {
  v.set(x - o.p[0], y - o.p[1], z - o.p[2]).applyQuaternion(q.set(...o.q).invert());
  return Math.abs(v.x) <= o.s[0] / 2 + slack && Math.abs(v.y) <= o.s[1] / 2 + slack && Math.abs(v.z) <= o.s[2] / 2 + slack;
}
function corners(o: Inst): [number, number, number][] {
  return [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => {
    v.set((a * o.s[0]) / 2, (b * o.s[1]) / 2, (c * o.s[2]) / 2).applyQuaternion(q.set(...o.q));
    return [v.x + o.p[0], v.y + o.p[1], v.z + o.p[2]] as [number, number, number];
  })));
}

/** What a layer's meshes show, whatever the order. */
function shown(o: THREE.Object3D): string[] {
  const out: string[] = [];
  const m = new THREE.Matrix4();
  o.children.forEach((c, k) => {
    const mesh = c as THREE.InstancedMesh;
    const d = mesh.geometry.attributes.aDmg;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      if (m.elements[0] || m.elements[1] || m.elements[2]) out.push(`${k} ${m.elements.join()} ${mesh.instanceColor!.array.slice(3 * i, 3 * i + 3).join()} ${d ? d.array.slice(3 * i, 3 * i + 3).join() : ""}`);
    }
  });
  return out.sort();
}
function expectSame(a: string[], b: string[]): void {
  const at = a.findIndex((x, i) => x !== b[i]);
  expect([a.length, at, a[at]]).toEqual([b.length, -1, undefined]);
}
const triangles = (o: THREE.Object3D) => o.children.reduce((n, c) => n + ((c as THREE.InstancedMesh).count * ((c as THREE.Mesh).geometry.index ?? (c as THREE.Mesh).geometry.attributes.position!).count) / 3, 0);

describe("Spec 06 v1.48 — the same houses in fewer boxes", () => {
  test("REND-44: walls and roofs joined where they are flat and of one color are the same solid in the same colors", () => {
    let before = 0;
    let after = 0;
    for (const colors of [false, true])
      for (const b of damaged(120, 3)) {
        const d = houseInstances(b, colors);
        for (const list of [d.panels, d.roof, d.sills]) {
          const one = joined(list);
          expect(volume(one)).toBeCloseTo(volume(list), 6);
          for (const part of list) expect(one.filter((o) => o.color === part.color && corners(part).every(([x, y, z]) => inside(o, x, y, z))).length).toBe(1);
          before += list.length;
          after += one.length;
        }
        // A whole house: four walls and two slopes, whatever it is made of.
        if (!b.dod) expect([joined(d.panels).length, joined(d.roof).length]).toEqual([4, 2]);
      }
    expect(after).toBeLessThan(0.6 * before);
  });

  test("REND-44: a town's slots hold little but what shows, also after houses broke up and their slots were left behind", () => {
    const list = sharedTown("mixed").buildings;
    const layer = createHouseLayer();
    layer.sync(list, false);
    const parts = list.reduce((n, b) => n + houseParts(b, false).boxes.length, 0);
    const [boxes] = layer.group.children as THREE.InstancedMesh[];
    expect(boxes!.count).toBeLessThan(1.15 * parts);
    expect(layer.group.children.length).toBe(2);
    // Eleven meshes and 80 slots a house before.
    expect(triangles(layer.group)).toBeLessThan(0.35 * 80 * 12 * list.length);
  });

  test("REND-44: every house in pieces, then whole again: the layer finds the room and shows them as they are", () => {
    const layer = createHouseLayer();
    const card = new Card();
    const list = damaged(200, 5).map((b) => Object.assign(b, { dod: 0 }));
    const draw = () => {
      layer.sync(list, false);
      card.draw(layer.group);
      expect(card.stale(layer.group)).toBe(0);
      const fresh = createHouseLayer();
      fresh.sync(list, false);
      expectSame(shown(layer.group), shown(fresh.group));
    };
    draw();
    const rng = createRng(9);
    for (let round = 0; round < 6; round++) {
      for (const b of list) {
        // (Every second piece another color: nothing joins, as many boxes as there can be.)
        b.siding.forEach((s, k) => (s.failed = rng() < 0.5 ? rec("siding", k) : null));
        b.sections.forEach((s, k) => {
          s.cover = rng() < 0.5 ? rec("roofCover", k) : null;
          s.deck = rng() < 0.3 ? rec("roofDeck", k) : null;
        });
        if (round === 5) [...b.siding].forEach((s) => (s.failed = null));
        b.rev++;
      }
      draw();
    }
  });
});

describe("Spec 06 v1.48 — simpler shapes from afar", () => {
  test("REND-45: the limit is where a window covers half a pixel", () => {
    expect(FAR_SHAPES.size).toBe(LAYOUT.paneSize);
    const from = simpleFrom(50, 1080);
    expect(from).toBeGreaterThan(2700);
    expect(from).toBeLessThan(2900);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 30000);
    const [a, b] = [0, LAYOUT.paneSize].map((y) => new THREE.Vector3(0, y, -from).project(camera).y);
    expect(((b! - a!) / 2) * 1080).toBeCloseTo(0.5, 3);
    // Twice the pixels: twice as far.
    expect(simpleFrom(50, 2160)).toBeCloseTo(2 * from, 6);
  });

  test("REND-45: a far house stands and is broken where the near one is, in the same colors; what is left out is under half a pixel or can't be seen", () => {
    let whole = 0;
    for (const colors of [false, true])
      for (const b of damaged(150, 7)) {
        const near = houseInstances(b, colors);
        const { boxes, gables } = houseParts(b, colors, true);
        const at = (x: number, y: number, z: number, color?: number) => boxes.some((o) => (color === undefined || o.color === color) && inside(o, x, y, z));
        // Every wall and piece of roof that stands, and the garage door: covered, in its color.
        for (const part of [...near.panels, ...near.roof, ...near.garage]) for (const c of [part.p, ...corners(part)]) expect(at(...c, part.color)).toBe(true);
        // Every wall that is gone: open. (Its middle; the pieces beside it reach in by their thickness at the corners.)
        for (const p of b.panels) {
          if (!p.failed) continue;
          const c = panelCenter(b, p, 0);
          const w = toWorld(b, c.x, 0, c.z);
          expect(boxes.some((o) => o.s[1] > 1 && !near.partitions.some((i) => i.p[0] === o.p[0] && i.p[2] === o.p[2]) && inside(o, w.x, 0.15 + panelBase(b, p) + panelHeight(b, p) / 2, w.z, -0.01))).toBe(false);
        }
        for (const s of b.sections) {
          if (!s.deck && !b.bays[s.col]!.failed) continue;
          const g = sectionGeometry(b, b.nx, s);
          const w = toWorld(b, g.center.x, 0, g.center.z);
          expect(boxes.some((o) => inside(o, w.x, 0.15 + g.center.y, w.z, -0.01))).toBe(false);
        }
        expect(gables.length > 0).toBe(near.gables.length > 0);
        for (const g of gables) for (const n of near.gables) if (gables.length === 1) expect([g.color, g.p[1], g.s[1], g.s[2]]).toEqual([n.color, n.p[1], n.s[1], n.s[2]]);
        // Nothing sticks out of it that the near one doesn't have.
        const reach = (l: Inst[], a: 0 | 1 | 2) => [Math.min(...l.flatMap(corners).map((c) => c[a])), Math.max(...l.flatMap(corners).map((c) => c[a]))];
        const all = houseParts(b, colors).boxes;
        for (const a of [0, 1, 2] as const) {
          const [f, n] = [reach(boxes, a), reach(all, a)];
          expect(f[0]!).toBeGreaterThan(n[0]! - 0.1);
          expect(f[1]!).toBeLessThan(n[1]! + 0.1);
        }
        const seen = new Set([...near.panels, ...near.roof, ...near.garage, ...near.partitions, ...near.slab].map((o) => o.color));
        for (const o of boxes) expect(seen.has(o.color)).toBe(true);
        if (!b.dod && !b.shift) {
          whole++;
          expect(boxes.length).toBeLessThanOrEqual(4);
          expect(gables.length).toBe(1);
        }
      }
    expect(whole).toBeGreaterThan(50);
  });

  test("REND-45: near and far change over once the camera is clearly past the limit, the nearest first and a few a draw", () => {
    const at = Array.from({ length: 400 }, (_, i) => ({ x: 10 * i, z: 0 }));
    const list = new FarList(400, (i) => at[i]!);
    const eye = (x: number, far = 1000): Eye => ({ x, y: 0, z: 0, far });
    expect(list.crossed(null)).toEqual([]);
    expect(list.crossed(eye(0)).length).toBe(299); // beyond 1,000 m
    expect(list.crossed(eye(0))).toEqual([]);
    // Back and forth about the limit: each changes once.
    expect(list.crossed(eye(30))).toEqual([]); // 103 is 1,000 m away: not clearly nearer
    expect(list.crossed(eye(0))).toEqual([]);
    expect(list.crossed(eye(60)).length).toBe(0);
    expect(list.crossed(eye(100)).sort((a, b) => a - b)).toEqual([101, 102, 103, 104]);
    // A jump: nearest first, the rest at the next draws although the camera rests.
    const there = eye(3993);
    const first = list.crossed(there, 50);
    expect(first.length).toBe(50);
    expect(Math.min(...first)).toBe(350);
    let rest = 0;
    for (let n = 50; n === 50; rest += n) n = list.crossed(there, 50).length;
    expect(rest).toBeGreaterThan(100);
    expect(list.crossed(there, 50)).toEqual([]);
    for (let i = 0; i < 400; i++) expect(!!list.far[i]).toBe(3993 - 10 * i > 1000 - (list.far[i] ? 50 : 0));
    // Another window size moves the limit.
    expect(list.crossed(eye(3993, 2000)).length).toBeGreaterThan(90);
  });

  /** Two towns of the same things 5 km apart, and views of the one, the other and from far off both. */
  const A: Eye = { x: 0, y: 5, z: 0, far: 2000 };
  const B: Eye = { x: 5000, y: 5, z: 0, far: 2000 };
  const OFF: Eye = { x: 2500, y: 20, z: 9000, far: 2000 };

  test("REND-55: a generated town's damaged homes are drawn by squares; from afar their thin parts lose only their edges, thick ones nothing", () => {
    const thin = FAR_SHAPES.thin;
    // The same box, its thinnest side up.
    const list = damaged(60, 17).map((b, i) => Object.assign(b, { x: 4000 * (i % 2) + 10 * i }));
    for (const b of list)
      for (const part of houseParts(b, false).boxes) {
        const turned = flatwise(part);
        expect(turned.s[1]).toBe(Math.min(...part.s));
        expect(volume([turned])).toBeCloseTo(volume([part]), 9);
        for (const [x, y, z] of corners(turned)) expect(inside(part, x, y, z)).toBe(true);
      }
    const homes: Building[] = [];
    const layer = createHouseLayer();
    const frustum = new THREE.Frustum(...Array.from({ length: 6 }, () => new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e6)));
    // (How deep in the picture something is: from the first homes on, toward the second ones.)
    const eye = { x: 0, y: 10, z: 0, far: 6000 };
    [frustum.planes[5]!.normal.x, frustum.planes[5]!.constant] = [1, 100];
    layer.sync(homes, false, eye);
    for (let n = 0; n < list.length; n += 7) {
      homes.push(...list.slice(n, n + 7));
      layer.sync(homes, false, eye);
    }
    layer.show(frustum, eye.far);
    const drawn = (layer.group.children as THREE.InstancedMesh[]).filter((o) => o.visible && o.geometry.type !== "gable");
    const m = new THREE.Matrix4();
    const [size, q, p] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    const seen = { near: 0, far: 0, thick: 0 };
    for (const o of drawn) {
      const a = o.instanceMatrix as unknown as THREE.InterleavedBufferAttribute;
      const tri = o.geometry.index!.count / 3;
      if (tri === 8) continue;
      for (let k = 0; k < o.count; k++) {
        const at = a.offset + 16 * k;
        m.fromArray(a.data.array, at).decompose(p, q, size);
        if (!m.elements.slice(0, 3).some(Boolean)) continue;
        const far = p.x > 3000;
        const flat = Math.min(size.x, size.y, size.z) <= thin + 1e-5;
        expect(tri).toBe(far && flat ? 4 : 12);
        if (far && flat) expect(size.y).toBeLessThanOrEqual(thin + 1e-5);
        seen[!flat ? "thick" : far ? "far" : "near"]++;
      }
    }
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(20);
  });

  test("REND-57: once the storm is past, a square of damaged homes keeps no more room than they take, one square a picture; the same is drawn, and a home hit later is drawn right", () => {
    const list = damaged(90, 23).map((b, i) => Object.assign(b, { x: 3 * FAR_SHAPES.square * (i % 3) + 10 * i }));
    const layers = [createHouseLayer(), createHouseLayer()] as const;
    const card = new Card();
    const homes: Building[] = [];
    const draw = (which: readonly HouseLayer[] = layers) => which.forEach((l) => l.sync(homes, false, null));
    draw();
    for (let n = 0; n < list.length; n += 9) {
      homes.push(...list.slice(n, n + 9));
      draw();
    }
    const [layer, other] = layers;
    const room = () => (layer.group.children as THREE.InstancedMesh[]).reduce((n, o) => n + o.instanceMatrix.count, 0);
    const used = () => (layer.group.children as THREE.InstancedMesh[]).reduce((n, o) => n + o.count, 0);
    card.draw(layer.group);
    const [was, had] = [shown(layer.group), room()];
    expect(had).toBeGreaterThan(1.4 * used());
    // (Not before it is quiet; then the three squares in three pictures.)
    for (let k = 1; k < FAR_SHAPES.quiet; k++) draw([layer]);
    expect(room()).toBe(had);
    const rooms = Array.from({ length: 6 }, () => (draw([layer]), room()));
    // (One that happens to have no room to spare stays as it is.)
    expect(new Set([had, ...rooms]).size).toBeGreaterThan(2);
    expect(rooms.at(-1)).toBeLessThan(1.1 * used());
    card.draw(layer.group);
    expect(card.stale(layer.group)).toBe(0);
    expectSame(shown(layer.group), was);
    for (const i of [4, 31, 80]) {
      const b = homes[i]!;
      b.panels[1]!.failed = rec("wallPanel", 1);
      b.siding.forEach((s, k) => (s.failed = k % 2 ? rec("siding", k) : null));
      b.rev++;
      draw();
      card.draw(layer.group);
      expect(card.stale(layer.group)).toBe(0);
      expectSame(shown(layer.group), shown(other.group));
    }
  });

  test("REND-45: houses follow the camera: jumps, a hit from afar, damage colors on the way, the detail zone, another town, a lost context", () => {
    const town = (seed: number) => damaged(400, seed).map((b, i) => Object.assign(b, { x: (i % 2 ? 5000 : 0) + 20 * (i % 20), z: 30 * Math.floor(i / 20) }));
    let list = town(11);
    let colors = false;
    let eye = A;
    const layer = createHouseLayer();
    const card = new Card();
    const draw = () => {
      layer.sync(list, colors, eye);
      const { bytes } = card.draw(layer.group);
      expect(card.stale(layer.group)).toBe(0);
      return bytes;
    };
    const settle = () => {
      let n = 0;
      while (draw()) expect(++n).toBeLessThan(20);
      const fresh = createHouseLayer();
      fresh.sync(list, colors, eye);
      expectSame(shown(layer.group), shown(fresh.group));
    };
    const hit = (i: number) => {
      list[i]!.panels[1]!.failed = rec("wallPanel", 1);
      list[i]!.sections[0]!.deck = rec("roofDeck", 0);
      list[i]!.rev++;
    };
    settle();
    const some = triangles(layer.group);
    for (const to of [B, OFF, A, OFF, B, A]) {
      eye = to;
      settle();
    }
    expect(triangles(layer.group)).toBeLessThan(1.6 * some);
    // All of them far: a fifth of the triangles, the slots of the near shapes closed up.
    eye = { ...OFF, far: 1e9 };
    settle();
    const full = triangles(layer.group);
    eye = OFF;
    settle();
    expect(triangles(layer.group)).toBeLessThan(0.55 * full);
    // Hit while far, then looked at.
    for (const i of [0, 1, 50, 51]) hit(i);
    settle();
    eye = A;
    draw();
    hit(2);
    colors = true;
    draw();
    settle();
    for (const detail of [true, false]) {
      for (const i of [3, 4]) {
        list[i]!.detail = detail;
        list[i]!.rev++;
      }
      eye = eye === A ? OFF : A;
      settle();
    }
    list = town(12).slice(0, 90);
    eye = B;
    draw();
    card.lose();
    settle();
  });

  test("REND-53: a tree near by that moved is redrawn at once if one can see it, one far off at the next turn, and one whose move can't be seen when it can", () => {
    // 40 near ones, 2,000 that sway a lot far off, 1,960 that sway a little there.
    const specs = sharedTown("mixed").trees!.specs.slice(0, 4000).map((s, i) => ({ ...s, x: (i < 40 ? 0 : 900) + 4 * (i % 40), z: 5 * Math.floor(i / 40) }));
    const stand = new TreeStand(specs);
    let eye = { x: 0, y: 20, z: 0, far: 3000 };
    const layer = createTreeLayer();
    const draw = (times = 1) => {
      for (let k = 0; k < times; k++) layer.sync(stand, 100, false, null, eye);
    };
    draw();
    const trunks = () => Array.from({ length: specs.length }, (_, k) => layer.meshes!.trunk.instanceMatrix.array.slice(16 * k, 16 * k + 16).join());
    let before = trunks();
    const moved = () => {
      const now = trunks();
      const n = now.filter((v, k) => v !== before[k]).length;
      before = now;
      return n;
    };
    const change = (i: number, how: Partial<TreeStand["states"][number]>) => {
      Object.assign(stand.states[i]!, how);
      (stand as unknown as { view: Set<number> }).view.add(i);
    };
    const lean = (by: number) => stand.states.forEach((_, i) => change(i, { lean: i >= 2040 ? by : 1, leanDir: 1 }));
    lean(0.1);
    draw();
    expect(moved()).toBe(40);
    // One picture in six is a turn, for a thousand of them.
    draw(4);
    expect(moved()).toBe(0);
    draw();
    expect(moved()).toBe(1000);
    draw(6);
    expect(moved()).toBe(1000);
    // (0.1 m covers an eighth of a pixel there.)
    draw(30);
    expect(moved()).toBe(0);
    // A little more, again and again: once it adds up to half a pixel.
    for (const by of [0.15, 0.2]) {
      lean(by);
      draw(12);
      expect(moved()).toBe(0);
    }
    lean(0.45);
    draw(12);
    expect(moved()).toBe(1960);
    // Damage shows whatever its size, and so does a fall.
    change(3000, { dod: 1 });
    change(3001, { leafLeft: 0.5 });
    change(3002, { mode: "uprooted", fallDir: 1, failTime: 0, dod: 3 });
    lean(0.5);
    draw(6);
    expect(moved()).toBe(3);
    // The camera comes, with so fine a picture that every move shows: all as the sim has them.
    eye = { ...eye, x: 900, z: 250, far: Infinity };
    draw(30);
    const fresh = createTreeLayer();
    fresh.sync(stand, 100, false, null, eye);
    expectSame(shown(layer.group), shown(fresh.group));
  });

  test("REND-53: trees that moved are looked at once, some at every picture, and again only when the camera moves", () => {
    const specs = sharedTown("mixed").trees!.specs.slice(0, 3000).map((s, i) => ({ ...s, x: 900 + 4 * (i % 40), z: 5 * Math.floor(i / 40) }));
    const stand = new TreeStand(specs);
    const layer = createTreeLayer();
    let looks = 0;
    stand.states.forEach((s, i) => {
      let { mode } = s;
      Object.defineProperty(stand.states[i], "mode", { get: () => (looks++, mode), set: (v: typeof mode) => (mode = v) });
    });
    const draw = (x = 0) => {
      looks = 0;
      layer.sync(stand, 100, false, null, { x, y: 20, z: 0, far: 3000 });
      return looks;
    };
    draw();
    // They sway a little, too little to see.
    stand.states.forEach((s, i) => {
      Object.assign(s, { lean: 0.05, leanDir: 1 });
      (stand as unknown as { view: Set<number> }).view.add(i);
    });
    const each = Array.from({ length: TREE_POSES.every }, () => draw());
    expect(each.reduce((a, b) => a + b, 0)).toBe(3000);
    expect(Math.max(...each)).toBeLessThanOrEqual(Math.ceil(3000 / TREE_POSES.every) + 1);
    expect(Array.from({ length: 20 }, () => draw()).every((n) => n === 0)).toBe(true);
    // The camera moves a step: each once more, so many a picture.
    expect([draw(1), draw(1), draw(1), draw(1), draw(1)]).toEqual([TREE_POSES.look, TREE_POSES.look, TREE_POSES.look, 0, 0]);
  });

  test("REND-45: trees follow the camera: jumps, blown over and falling from afar, leaves and branches lost, damage colors, another stand", () => {
    const specs = sharedTown("mixed").trees!.specs.slice(0, 3000).map((s, i) => ({ ...s, x: (i % 2 ? 5000 : 0) + 4 * (i % 40), z: 5 * Math.floor(i / 40) }));
    let stand = new TreeStand(specs);
    let [time, colors, eye] = [10, false, A];
    const layer = createTreeLayer();
    const card = new Card();
    const draw = () => {
      layer.sync(stand, time, colors, null, eye);
      const { bytes } = card.draw(layer.group);
      expect(card.stale(layer.group)).toBe(0);
      return bytes;
    };
    const check = () => {
      const fresh = createTreeLayer();
      const v = stand.version;
      fresh.sync(stand, time, colors, null, eye);
      expect(stand.version).toBe(v);
      expectSame(shown(layer.group), shown(fresh.group));
    };
    const change = (i: number, how: Partial<TreeStand["states"][number]>) => {
      Object.assign(stand.states[i]!, how);
      // (As the sim's copy marks it.)
      (stand as unknown as { view: Set<number> }).view.add(i);
      stand.version++;
    };
    const settle = () => {
      // (Far ones take turns, REND-53.)
      for (let n = 0; n < 8; n++) draw();
      check();
    };
    settle();
    // (Each has the same slot in both shapes, of no size in the one it isn't drawn in: REND-51.)
    const sized = (k: "trunk" | "farTrunk") => Array.from({ length: layer.meshes![k].count }, (_, i) => layer.meshes![k].instanceMatrix.array[16 * i + 5]).filter(Boolean).length;
    expect([sized("farTrunk"), sized("trunk")]).toEqual([1500, 1500]);
    for (const to of [B, OFF, A, OFF]) {
      eye = to;
      settle();
    }
    expect(sized("trunk")).toBe(0);
    // Stripped, broken and blown over while far; looked at while they fall.
    change(10, { leafLeft: 0.3, dod: 1 });
    change(11, { crownLeft: 0.5, leafLeft: 0.6, dod: 2 });
    change(12, { mode: "uprooted", fallDir: 1, failTime: time, dod: 3 });
    change(13, { mode: "snapped", snapZ: 3, fallDir: 2, failTime: time, dod: 4 });
    settle();
    time += 0.7;
    eye = A;
    settle();
    colors = true;
    eye = B;
    settle();
    time += 20;
    settle();
    stand = new TreeStand(specs.slice(0, 500));
    eye = A;
    draw();
    card.lose();
    settle();
    // The lowest tier's trees are the far ones' shapes: the same picture at any distance.
    layer.setDetail(0);
    expect(layer.meshes!.trunk.geometry.attributes.position!.count).toBe(layer.meshes!.farTrunk.geometry.attributes.position!.count);
  });
});
