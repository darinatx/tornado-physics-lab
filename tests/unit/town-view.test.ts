import * as THREE from "three";
import { beforeAll, describe, expect, test } from "vitest";
import { TOWN_VIEW } from "../../src/config/render";
import { TILE } from "../../src/config/towns";
import { createBlocks } from "../../src/core/blocks/damage";
import { isRound } from "../../src/core/blocks/round";
import type { BlockSpec } from "../../src/core/blocks/types";
import { createHouse } from "../../src/core/damage/building";
import type { HouseSpec } from "../../src/core/damage/types";
import { crownBase, crownLength } from "../../src/core/trees/tree";
import { wholeTown } from "../../src/sim/towns/whole";
import { simpleFrom } from "../../src/render/farShapes";
import { createHouseLayer } from "../../src/render/houses";
import { roundTriangles } from "../../src/render/roundBlocks";
import { packTyped, TilePacker } from "../../src/render/tilePack";
import { directSource } from "../../src/render/tileSource";
import { FULL, NEAR, TileField } from "../../src/render/tileField";
import type { TileEye } from "../../src/render/tileField";
import { createTownView } from "../../src/render/townView";
import type { Joined, TownView } from "../../src/render/townView";

const FAR = simpleFrom(50, 1080);
type XYZ = [number, number, number];
const camera = (at: XYZ, to: XYZ) => {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 30000);
  c.position.set(...at);
  c.lookAt(...to);
  c.updateMatrixWorld();
  return c;
};
const eyeOf = (c: THREE.Camera): TileEye => ({ x: c.position.x, y: c.position.y, z: c.position.z, far: FAR });

describe("Spec 24 — a generated town as it is drawn", () => {
  const town = wholeTown("medium:1");
  let view: TownView;
  /** Every home of the town, laid out as the sim lays it out. */
  const homes: HouseSpec[] = [];
  const typed: BlockSpec[] = [];
  const trees: { x: number; z: number }[] = [];
  beforeAll(() => {
    const source = directSource("medium:1");
    view = createTownView(source, source.head!, () => {});
    for (let j = 0; j < town.n; j++)
      for (let i = 0; i < town.n; i++) {
        if (!town.built(i, j) && !town.tiles.sitesOf!(i, j).length) continue;
        const t = town.tile(i, j);
        homes.push(...t.homes);
        typed.push(...t.blocks);
        trees.push(...t.trees);
      }
    expect(homes.length).toBeGreaterThan(8000);
  });

  interface Box {
    x: number;
    z: number;
    w: number;
    d: number;
    top: number;
    rise: number;
    wall: number;
    roof: number;
    yaw: number;
  }
  /** What is drawn now, as the graphics card reads it: each mesh's own range of its buffer. */
  const drawn = () => {
    const out = { simple: [] as Box[], crowns: [] as { x: number; z: number; w: number; h: number; base: number; pine: boolean }[], roofs: [] as { x: number; z: number }[], draws: 0 };
    for (const g of view.group.children as THREE.Group[]) {
      if (!g.visible) continue;
      for (const o of g.children as THREE.Mesh[]) {
        if (!o.visible) continue;
        out.draws++;
        const packed = (o.geometry.attributes.aBox ?? o.geometry.attributes.aTree) as THREE.InterleavedBufferAttribute | undefined;
        if (packed) {
          const [u, step, n] = [packed.data.array as Uint32Array, packed.data.stride, (o.geometry as THREE.InstancedBufferGeometry).instanceCount];
          expect(packed.offset + (n - 1) * step).toBeLessThan(u.length);
          const lo = (v: number) => (v & 0xffff) / 100;
          const hi = (v: number) => (v >>> 16) / 100;
          for (let i = packed.offset, k = 0; k < n; k++, i += step) {
            const [x, z] = [(u[i]! | 0) / 100 + g.position.x, (u[i + 1]! | 0) / 100 + g.position.z];
            // (A home taken out has no size.)
            if (step === 8 && !u[i + 2]) continue;
            if (step === 8) out.simple.push({ x, z, w: lo(u[i + 2]!), d: hi(u[i + 2]!), top: lo(u[i + 3]!), rise: hi(u[i + 3]!), wall: u[i + 4]!, roof: u[i + 5]! & 0xffffff, yaw: (u[i + 6]! / 0xffff) * 2 * Math.PI });
            else out.crowns.push({ x, z, w: lo(u[i + 2]!), h: hi(u[i + 2]!), base: lo(u[i + 3]!), pine: u[i + 3]! >>> 16 > 0 });
          }
          continue;
        }
        const mesh = o as THREE.InstancedMesh;
        if (!mesh.isInstancedMesh) continue;
        const e = mesh.instanceMatrix as unknown as THREE.InterleavedBufferAttribute;
        for (let k = 0; k < mesh.count; k++) if (e.data.array[e.offset + 16 * k + 15]) out.roofs.push({ x: e.data.array[e.offset + 16 * k + 12]! + g.position.x, z: e.data.array[e.offset + 16 * k + 14]! + g.position.z });
      }
    }
    return out;
  };
  /** A place to 2 cm, as one number, and whether it's in a set: rounding may fall either way. */
  const key = (x: number, z: number) => (Math.round(x * 50) + 2 ** 22) * 2 ** 23 + Math.round(z * 50) + 2 ** 22;
  const finder = <T extends { x: number; z: number }>(list: readonly T[]) => {
    const at = new Map<number, T>(list.map((o) => [key(o.x, o.z), o]));
    return (x: number, z: number): T | undefined => {
      for (let k = 0; k < 9; k++) {
        const o = at.get(key(x + ((k % 3) - 1) / 50, z + (Math.floor(k / 3) - 1) / 50));
        if (o) return o;
      }
      return undefined;
    };
  };
  const show = (c: THREE.PerspectiveCamera, times = 1, world: Joined | null = null) => {
    for (let k = 0; k < times; k++) view.update(c, eyeOf(c), 1080, world);
  };
  const load = (c: THREE.PerspectiveCamera, world: Joined | null = null) => {
    for (let k = 0; k < 2000; k++) {
      show(c, 1, world);
      if (view.complete && !view.stats().waiting) return;
    }
    throw new Error("the view never filled");
  };
  const p = new THREE.Vector3();
  const onScreen = (c: THREE.PerspectiveCamera, b: HouseSpec) => {
    const [co, si] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    for (const [i, k] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const)
      for (const y of [0, b.wallHeight]) {
        const [u, v] = [(i * b.width) / 2, (k * b.depth) / 2];
        p.set(b.x + u * co + v * si, y, b.z - u * si + v * co).project(c);
        if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z > -1 && p.z < 1) return true;
      }
    return false;
  };
  /** Of the homes on the screen and nearer than 12 km: how many there are, how many aren't drawn, and how many are drawn as both. */
  const count = (c: THREE.PerspectiveCamera, skip: (b: HouseSpec) => boolean = () => false) => {
    const now = drawn();
    const simple = finder(now.simple);
    const parts = now.roofs.map((o) => ({ ...o }));
    // (A home in full is many parts: one of them near its middle will do.)
    const near = new Set(parts.map((o) => `${Math.round(o.x / 4)},${Math.round(o.z / 4)}`));
    const full = (b: HouseSpec) => [-1, 0, 1].some((i) => [-1, 0, 1].some((k) => near.has(`${Math.round(b.x / 4) + i},${Math.round(b.z / 4) + k}`)));
    let [n, missing] = [0, 0];
    for (const b of homes) {
      if (skip(b) || Math.hypot(b.x - c.position.x, c.position.y, b.z - c.position.z) > TOWN_VIEW.reach - 20 || !onScreen(c, b)) continue;
      n++;
      if (!simple(b.x, b.z) && !full(b)) missing++;
    }
    // (A taller building's penthouse has its middle right over the building's: another height.)
    expect(new Set(now.simple.map((o) => `${key(o.x, o.z)} ${o.top}`)).size, "each once").toBe(now.simple.length);
    return { n, missing, now };
  };

  test("TOWN-25, REND-50: once the town is loaded every home in view within 12 km is drawn in the same picture, after a quick turn and a jump too, and nothing out of view", () => {
    load(camera([0, 100, 1500], [0, 20, -1500]));
    const looks: [XYZ, XYZ][] = [
      [[0, 100, 1500], [0, 20, -1500]],
      [[0, 100, 1500], [3000, 20, 1500]],
      [[0, 100, 1500], [0, 20, 4500]],
      [[0, 100, 1500], [-3000, 20, 1500]],
      // Jumps to another view inside the circle.
      [[1200, 700, -900], [0, 0, 0]],
      [[-1000, 3, 800], [0, 3, 700]],
    ];
    let seen = 0;
    for (const [at, to] of looks) {
      const c = camera(at, to);
      show(c);
      const { n, missing, now } = count(c);
      seen += n;
      expect(missing, `from ${at}`).toBe(0);
      const ahead = c.getWorldDirection(new THREE.Vector3());
      const behind = now.simple.map((o) => p.set(o.x, 0, o.z).sub(c.position).dot(ahead));
      expect(behind.reduce((a, b) => Math.min(a, b), 0)).toBeGreaterThan(-TILE * Math.SQRT2 - 60);
      expect(now.draws).toBeLessThan(500);
    }
    expect(seen).toBeGreaterThan(5000);
  });

  test("TOWN-26: what is drawn is what the sim builds: place, size, angle, height and color of every home and every other building, and the trees", () => {
    const c = camera([0, 6000, 200], [0, 0, 0]);
    load(c);
    view.update(c, { ...eyeOf(c), far: 0 }, 1080);
    const now = drawn();
    const [box, crown] = [finder(now.simple), finder(now.crowns)];
    let n = 0;
    for (const spec of homes) {
      const o = box(spec.x, spec.z);
      if (!o) continue;
      n++;
      const b = createHouse(spec, town.rngOf(spec.id));
      expect([o.wall, o.roof], `home ${spec.id}`).toEqual([b.wallColor, b.roofColor]);
      expect(Math.abs(o.w - 0.15 - b.width) + Math.abs(o.d - 0.15 - b.depth) + Math.abs(o.rise - b.roofRise)).toBeLessThan(0.02);
      expect(Math.abs(o.top - 0.22 - b.wallHeight)).toBeLessThan(0.011);
      expect(Math.abs(Math.sin(o.yaw - b.yaw)) + 1 - Math.cos(o.yaw - b.yaw)).toBeLessThan(2e-4);
    }
    // (By height too: a penthouse stands over its building's middle.)
    const others = new Map(now.simple.map((o) => [`${Math.round(o.x)} ${Math.round(o.z)} ${o.top}`, o]));
    let shops = 0;
    for (const b of typed) {
      const pack = packTyped(b, 0, 0);
      const top = (pack[3]! & 0xffff) / 100;
      const o = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => others.get(`${Math.round(b.x) + i} ${Math.round(b.z) + j} ${top}`) ?? [])).find((q) => Math.hypot(q.x - b.x, q.z - b.z) < 0.03);
      if (!o) continue;
      shops++;
      expect([o.w, o.d, o.wall, o.roof]).toEqual([(pack[2]! & 0xffff) / 100, (pack[2]! >>> 16) / 100, pack[4], pack[5]! & 0xffffff]);
    }
    expect(n + shops).toBe(now.simple.length);
    expect(n).toBeGreaterThan(3000);
    expect(shops).toBeGreaterThan(300);
    let t = 0;
    for (const spec of town.tile(town.at(-10, -10).i, town.at(-10, -10).j).trees) {
      const o = crown(spec.x, spec.z)!;
      expect(o.pine).toBe(spec.kind === "pine");
      expect(Math.abs(o.w - spec.crownWidth) + Math.abs(o.h - crownLength(spec)) + Math.abs(o.base - crownBase(spec))).toBeLessThan(0.02);
      t++;
    }
    expect(t).toBeGreaterThan(20);
  });

  test("TOWN-26: near homes are drawn part by part as the sim's own are", () => {
    const { i, j } = town.at(-5, -5);
    const [cx, cz] = [town.x0 + (i + 0.5) * TILE, town.z0 + (j + 0.5) * TILE];
    const layer = createHouseLayer();
    layer.sync(town.tile(i, j).homes.map((h) => createHouse(h, town.rngOf(h.id))), false);
    const say = (e: ArrayLike<number>, o: number, x: number, z: number, hue: ArrayLike<number>, h: number) =>
      [e[o]!, e[o + 2]!, e[o + 5]!, e[o + 10]!, e[o + 12]! + x, e[o + 13]!, e[o + 14]! + z, hue[h]!, hue[h + 1]!, hue[h + 2]!].map((v) => Math.round(v * 50));
    const list = new Map<string, number[][]>();
    for (const m of layer.group.children as THREE.InstancedMesh[]) for (let k = 0; k < m.count; k++) if (m.instanceMatrix.array[16 * k + 5]) list.set(m.name, [...(list.get(m.name) ?? []), say(m.instanceMatrix.array, 16 * k, 0, 0, m.instanceColor!.array, 3 * k)]);
    const parts = new TilePacker(town).full(i, j).parts.filter((q) => list.has(q.name));
    expect(parts.length).toBe(list.size);
    const order = (a: number[], b: number[]) => a[4]! - b[4]! || a[6]! - b[6]! || a[5]! - b[5]! || a[0]! - b[0]!;
    for (const q of parts) {
      const theirs = list.get(q.name)!.sort(order);
      const ours = Array.from({ length: q.matrices!.length / 16 }, (_, k) => say(q.matrices!, 16 * k, cx, cz, q.colors!, 3 * k)).sort(order);
      expect(ours.length).toBe(theirs.length);
      // (Places are kept from the tile's middle: a millimeter's rounding may fall either way, and so may the order of two parts in one place.)
      const sums = (l: number[][]) => l[0]!.map((_, c) => l.reduce((a, r) => a + r[c]!, 0) / l.length);
      sums(ours).forEach((v, c) => expect(Math.abs(v - sums(theirs)[c]!), `${q.name} ${c}`).toBeLessThan(0.05));
    }
  });

  test("REND-50: near tiles come in full, those farther off are simple shapes, and what is left behind is given up", () => {
    const c = camera([0, 100, 0], [0, 0, -3000]);
    load(c);
    show(c, 200);
    const now = drawn();
    const far = now.simple.map((o) => Math.hypot(o.x, 100, o.z));
    // (A cell is drawn as one, up to 380 m across.)
    expect(Math.min(...far)).toBeGreaterThan(0.94 * FAR - TILE * Math.SQRT2);
    expect(Math.max(...now.roofs.map((o) => Math.hypot(o.x, 100, o.z)))).toBeLessThan(FAR + 400);
    expect(now.roofs.length).toBeGreaterThan(20000);
    const { bytes, full } = view.stats();
    expect(full).toBeGreaterThan(10);
    load(camera([14000, 100, 14000], [15000, 0, 15000]));
    // (Open country out there: hardly anything stands on it.)
    expect(view.stats().bytes).toBeLessThan(0.2 * bytes);
    load(c);
    show(c, 200);
    expect(view.stats().bytes).toBeLessThan(1.05 * bytes);
  });

  test("TOWN-26: of a tile that has joined the storm the trees are left to the sim's own layers, and the homes something has happened to, from near and from far", () => {
    // (Two in view of the first camera that have homes.)
    const [own, other] = [-600, 600, -1400, 1400].flatMap((x) => [-5, -900].map((z) => town.at(x, z))).filter(({ i, j }) => town.tile(i, j).homes.length > 40) as [{ i: number; j: number }, { i: number; j: number }];
    const list = [other, own].map(({ i, j }) => town.tile(i, j).homes);
    const first = list[0]!.length;
    /** Every third home of the second tile that joined. */
    const at = list[1]!.flatMap((_, q) => (q % 3 ? [] : [first + q]));
    const homes = [...list[0]!, ...list[1]!].map((h) => createHouse(h, town.rngOf(h.id)));
    const span = (a: number, b: number) => ({ homes: [a, b], trees: [0, 0], poles: [0, 0], cars: [0, 0], blocks: [0, 0] });
    const tiles = [{ ...other, ...span(0, first) }, { ...own, ...span(first, homes.length) }] as unknown as Joined["tiles"];
    const altered = { homes: at.map((n) => homes[n]!), at };
    const gone = new Set(altered.homes.map((h) => h.id));
    const inside = (b: { x: number; z: number }) => [-15, 15].every((d) => [town.at(b.x + d, b.z), town.at(b.x, b.z + d)].every((o) => tiles.some((t) => t.i === o.i && t.j === o.j)));
    for (const [c, far] of [[camera([0, 400, 1500], [0, 0, 0]), FAR], [camera([0, 6000, 200], [0, 0, 0]), 0]] as const) {
      const look = (world: Joined | null) => {
        for (let k = 0; k < 2000; k++) {
          view.update(c, { ...eyeOf(c), far }, 1080, world);
          if (view.complete && !view.stats().waiting) break;
        }
        const { missing, now } = count(c, (b) => !!world && gone.has(b.id));
        expect(missing).toBe(0);
        return now;
      };
      const before = look(null);
      const now = look({ tiles, altered });
      if (far) {
        // (Its parts, wherever they lie on its lot.)
        const near = finder(before.roofs);
        expect(altered.homes.some((h) => near(h.x, h.z)) || before.roofs.length > 0).toBe(true);
        expect(now.roofs.length).toBeLessThan(before.roofs.length);
        const reach = (h: { x: number; z: number; width: number; depth: number }) => (o: { x: number; z: number }) => Math.hypot(o.x - h.x, o.z - h.z) < Math.min(h.width, h.depth) / 3;
        for (const h of altered.homes.slice(0, 12)) expect(now.roofs.filter(reach(h)).length, `home ${h.id}`).toBe(0);
      } else {
        const box = finder(now.simple);
        expect(finder(before.simple)(altered.homes[0]!.x, altered.homes[0]!.z)).toBeDefined();
        for (const h of altered.homes) expect(box(h.x, h.z)).toBeUndefined();
        expect(now.simple.filter((o) => o.w).length).toBe(before.simple.length - altered.homes.length);
      }
      expect(before.crowns.length).toBeGreaterThan(200);
      expect(before.crowns.some(inside)).toBe(true);
      expect(now.crowns.some(inside)).toBe(false);
      // Another storm: all whole again, in the same picture.
      const again = look(null);
      expect([again.simple.length, again.crowns.length, again.roofs.length]).toEqual([before.simple.length, before.crowns.length, before.roofs.length]);
      expect(finder(again.simple)(altered.homes[0]!.x, altered.homes[0]!.z)).toEqual(finder(before.simple)(altered.homes[0]!.x, altered.homes[0]!.z));
    }
  });

  test("REND-50: after a lost graphics context everything is made anew, and switched off it leaves nothing", () => {
    const c = camera([0, 100, 5000], [0, 0, 2000]);
    load(c);
    view.restored();
    expect([view.group.children.length, view.stats().bytes]).toEqual([0, 0]);
    load(c);
    const { n, missing } = count(c);
    expect(n).toBeGreaterThan(100);
    expect(missing).toBe(0);
    // What stands out there, seen from the side: about a tenth of a square meter to one of ground.
    expect(view.head.side.cover).toBeGreaterThan(0.05);
    expect(view.head.side.cover).toBeLessThan(0.25);
    const scene = new THREE.Scene();
    scene.add(view.group);
    view.dispose();
    expect([scene.children.length, view.group.children.length, view.stats().bytes]).toEqual([0, 0, 0]);
  });

  test("REND-50: a camera that hovers at the limit doesn't have tiles made over and over", () => {
    const f = new TileField({ x0: -20 * TILE, z0: -20 * TILE, n: 40 });
    const all = () => true;
    const at = (z: number): TileEye => ({ x: 400, y: 50, z, far: FAR });
    let made = 0;
    const step = (z: number) => {
      f.update(at(z), all);
      for (let w = f.next(); w; w = f.next()) {
        if (w.kind === "block") w.block.simple = 2;
        else {
          w.tile.full = 2;
          made++;
        }
      }
    };
    // Back and forth over the very distance at which a tile ahead goes over to simple shapes.
    const edge = 5 * TILE - Math.sqrt(FAR ** 2 - 50 ** 2);
    step(edge + 20);
    const t = f.tileAt(20, 25)!;
    expect(t.d).toBeLessThan(FAR);
    f.update(at(edge - 20), all);
    expect(t.d).toBeGreaterThan(FAR);
    made = 0;
    for (let k = 0; k < 200; k++) step(edge + (k % 2 ? 20 : -20));
    expect(made).toBeLessThanOrEqual(2);
    expect([...f.tiles.values()].filter((o) => o.draw.some((d) => d === FULL || d === NEAR)).length).toBeGreaterThan(20);
  });
});

/** What a view draws from `c`: the simple boxes (place and size), and the places of the parts whose shape has so many corners (a box: 24). */
const lookIn = (view: ReturnType<typeof createTownView>) => (c: THREE.PerspectiveCamera, far: number, w: Joined | null) => {
  for (let k = 0; k < 2000; k++) {
    view.update(c, { ...eyeOf(c), far }, 1080, w);
    if (view.complete && !view.stats().waiting && (!far || view.stats().full)) break;
  }
  const [boxes, parts, triangles]: [number[][], number[][], number[][]] = [[], [], []];
  for (const g of view.group.children as THREE.Group[])
    for (const o of g.children as THREE.Mesh[]) {
      if (!g.visible || !o.visible) continue;
      // (Bins and silos: corners of triangles, each run of cells its own range of them.)
      if (o.geometry.attributes.aSkin) {
        const [at, { start, count }] = [o.geometry.attributes.position as THREE.InterleavedBufferAttribute, o.geometry.drawRange];
        expect(start + count).toBeLessThanOrEqual(at.data.count - at.offset / 3);
        for (let k = start; k < start + count; k++) triangles.push([at.getX(k) + g.position.x, at.getY(k), at.getZ(k) + g.position.z]);
        continue;
      }
      const packed = o.geometry.attributes.aBox as THREE.InterleavedBufferAttribute | undefined;
      if (packed) {
        const u = packed.data.array as Uint32Array;
        for (let k = 0, q = packed.offset; k < (o.geometry as THREE.InstancedBufferGeometry).instanceCount; k++, q += 8)
          if (u[q + 2]) boxes.push([(u[q]! | 0) / 100 + g.position.x, (u[q + 1]! | 0) / 100 + g.position.z, (u[q + 2]! & 0xffff) / 100, (u[q + 2]! >>> 16) / 100]);
      } else if ((o as THREE.InstancedMesh).isInstancedMesh && (o.geometry as THREE.BufferGeometry).attributes.position!.count === 24) {
        const e = (o as THREE.InstancedMesh).instanceMatrix as unknown as THREE.InterleavedBufferAttribute;
        for (let k = 0; k < (o as THREE.InstancedMesh).count; k++) parts.push([e.data.array[e.offset + 16 * k + 12]! + g.position.x, e.data.array[e.offset + 16 * k + 14]! + g.position.z]);
      }
    }
  return { boxes, parts, triangles };
};

describe("Spec 24 — the typed buildings of a generated town as they are drawn", () => {
  test("TOWN-51, TOWN-26: each stands once, from near in all its parts and from far as a box of its size, and is left to the storm's own layer once its tile has joined", () => {
    const town = wholeTown("small:0");
    const source = directSource("small:0");
    const view = createTownView(source, source.head!, () => {});
    const { i, j } = town.at(-116, 52);
    const typed = town.tile(i, j).blocks;
    expect(typed.length).toBe(14);
    const span = { homes: [0, 0], trees: [0, 0], poles: [0, 0], cars: [0, 0], blocks: [0, typed.length] };
    const world = { tiles: [{ i, j, ...span }], altered: { homes: [], at: [] } } as unknown as Joined;
    const look = lookIn(view);
    const c = camera([-60, 300, 300], [-60, 0, 0]);
    const far = look(c, 0, null).boxes;
    expect(far.length).toBe(typed.length);
    for (const b of typed) {
      const own = far.filter(([x, z]) => Math.hypot(x! - b.x, z! - b.z) < 0.03);
      expect(own.length, `${b.type} ${b.id}`).toBe(1);
      expect(Math.abs(own[0]![2]! - b.width) + Math.abs(own[0]![3]! - b.depth)).toBeLessThan(0.03);
    }
    const within = (b: (typeof typed)[number], [x, z]: number[]) => {
      const [co, si, dx, dz] = [Math.cos(b.yaw), Math.sin(b.yaw), x! - b.x, z! - b.z];
      return Math.abs(dx * co - dz * si) < b.width / 2 + 1 && Math.abs(dx * si + dz * co) < b.depth / 2 + 1;
    };
    const near = look(c, FAR, null);
    expect(near.boxes.length).toBe(0);
    for (const b of typed) expect(near.parts.filter((p) => within(b, p)).length, `${b.type} ${b.id}`).toBeGreaterThan(10);
    // Joined: gone from both; and there again for the next storm.
    expect(look(c, 0, world).boxes.length).toBe(0);
    expect(look(c, FAR, world).parts.filter((p) => typed.some((b) => within(b, p))).length).toBe(0);
    expect(look(c, 0, null).boxes.length).toBe(typed.length);
    view.dispose();
  });

  test("TOWN-58, TOWN-26: a farmstead's barns, bins and silo stand once each, from near and from far, a bin and a silo in the very triangles the storm's layer draws, and are left to that once their tile has joined; its house only when something has happened to it", () => {
    const town = wholeTown("rural:1");
    const farm = (() => {
      for (let j = 0; j < town.n; j++)
        for (let i = 0; i < town.n; i++) {
          const { homes, blocks } = town.tile(i, j);
          if (homes.length === 1 && (["barn", "machineShed", "towerSilo", "farmBin"] as const).every((k) => blocks.some((b) => b.type === k))) return { i, j, homes, blocks };
        }
      throw new Error("no such farm");
    })();
    const { i, j, homes, blocks } = farm;
    const source = directSource("rural:1");
    const view = createTownView(source, source.head!, () => {});
    const [h] = homes;
    const span = { homes: [0, 1], trees: [0, 0], poles: [0, 0], cars: [0, 0], blocks: [0, blocks.length] };
    const world = (at: number[]) => ({ tiles: [{ i, j, ...span }], altered: { homes: [], at } }) as unknown as Joined;
    const c = camera([h!.x + 60, 60, h!.z + 90], [h!.x, 0, h!.z]);
    const at = (l: readonly number[][], b: { x: number; z: number }, r = 0.03) => l.filter(([x, z]) => Math.hypot(x! - b.x, z! - b.z) < r).length;
    const look = lookIn(view);
    const round = createBlocks(blocks).filter(isRound);
    for (const w of [null, world([]), world([0]), null]) {
      const far = look(c, 0, w).boxes;
      for (const b of blocks) expect(at(far, b), b.type).toBe(w ? 0 : 1);
      expect(at(far, h!)).toBe(w?.altered.at.length ? 0 : 1);
      // (Other farms are in view far off.)
      const { boxes, parts, triangles } = look(c, FAR, w);
      for (const b of blocks) expect(at(boxes, b), b.type).toBe(0);
      for (const b of blocks.filter((o) => o.gate)) expect(at(parts, b, b.width / 2 + 0.2) > 10, b.type).toBe(!w);
      for (const b of round) {
        const own = triangles.filter(([x, , z]) => Math.hypot(x! - b.x, z! - b.z) < b.width / 2 + 0.6);
        if (w) {
          expect(own.length, b.type).toBe(0);
          continue;
        }
        const { pos } = roundTriangles(b, false, null);
        expect(own.length, b.type).toBe(pos.length / 3);
        own.forEach((p, k) => p.forEach((v, q) => expect(Math.abs(v - pos[3 * k + q]!)).toBeLessThan(0.002)));
      }
    }
    view.dispose();
  });
});
