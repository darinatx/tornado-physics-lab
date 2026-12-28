/**
 * A city to the horizon, for the look only (Spec 24, Slice A's two previews; REND-50): the mixed town again and again on every side of itself.
 * Near tiles are drawn as the town itself is, far ones as one piece of simple shapes, and only those in view. Each tile has buffers of its own,
 * so that what it takes is what a city without repeats would. The storm knows nothing of it.
 */
import * as THREE from "three";
import { BLOCK_TYPES } from "../config/blockTypes";
import { LAYOUT } from "../config/buildings";
import { CITY_VIEW, SCENE_LIGHTS } from "../config/render";
import { BLOCK_ROOF_COLOR, blockWallColor, veneerColor } from "../core/blocks/pieces";
import type { BlockBuilding } from "../core/blocks/types";
import type { Building } from "../core/damage/types";
import { crownBase, crownLength } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";
import { createWorld } from "../sim/world";
import { blockInstances, createBlockLayer } from "./blocks";
import { middleOf, PERIOD, TILE, TileField } from "./cityTiles";
import type { Tile } from "./cityTiles";
import type { Eye } from "./farShapes";
import { createHouseLayer, HOUSE_COLORS } from "./houses";
import { createPoleLayer } from "./poles";
import { createTreeLayer, LEAF } from "./trees";
import { createVehicleLayer } from "./vehicles";

/** Which of the town's tiles stands at this place of the city's. */
const kindOf = (i: number) => (((i + 1) % CITY_VIEW.split) + CITY_VIEW.split) % CITY_VIEW.split;
const slotOf = (ix: number, iz: number) => kindOf(ix) + CITY_VIEW.split * kindOf(iz);

/** Instances of one mesh in one tile, about the tile's middle. */
interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  n: number;
  /** Matrices and colors; for wires neither. */
  matrices: Float32Array | null;
  colors: Float32Array | null;
  /** Its other numbers an instance, by name: how many, and whether they are places (x, y, z). */
  more: { name: string; size: number; place: boolean; data: Float32Array }[];
}
/** One of the town's tiles. */
interface Kind {
  parts: Part[];
  /** Buildings (8 numbers each) and trees (4), packed for the simple shapes, places in cm from the tile's middle. */
  boxes: Uint32Array;
  trees: Uint32Array;
  /** Its tallest thing (m). */
  top: number;
}

const color = new THREE.Color();
const cm = (v: number) => Math.max(0, Math.min(0xffff, Math.round(v * 100)));
const pair = (a: number, b: number) => (cm(a) | (cm(b) << 16)) >>> 0;
const signed = (v: number) => Math.round(v * 100) >>> 0;
const turnOf = (yaw: number) => Math.round((((yaw / (2 * Math.PI)) % 1) + 1) * 0xffff) & 0xffff;

function packHouse(b: Building, cx: number, cz: number): number[] {
  const top = 0.1 + b.wallHeight + 0.12;
  return [signed(b.x - cx), signed(b.z - cz), pair(b.width + 0.15, b.depth + 0.15), pair(top, b.roofRise), b.wallColor, (b.roofColor | (1 << 24)) >>> 0, turnOf(b.yaw), 0];
}
/** A typed building as one box and its roof, its walls as light as with their windows. */
function packBlock(b: BlockBuilding, cx: number, cz: number): number[] {
  const t = BLOCK_TYPES[b.type];
  const top = b.height + t.parapet;
  let glass = 0;
  for (const i of blockInstances(b, false)) if (i.shape === "window") glass += i.s[0] * i.s[1];
  const wall = 2 * (b.width + b.depth) * Math.max(b.stories * b.storyHeight, 1);
  color.setHex(t.veneerWeight ? veneerColor(b) : blockWallColor(b)).lerp(new THREE.Color(HOUSE_COLORS.glass), Math.min(0.9, glass / wall));
  return [signed(b.x - cx), signed(b.z - cz), pair(b.width, b.depth), pair(top, b.rise), color.getHex(), BLOCK_ROOF_COLOR[b.type], turnOf(b.yaw), 0];
}
function packTree(t: TreeSpec, cx: number, cz: number): number[] {
  return [signed(t.x - cx), signed(t.z - cz), pair(t.crownWidth, crownLength(t)), (cm(crownBase(t)) | (t.kind === "pine" ? 1 << 16 : 0)) >>> 0];
}

/** The middle of one of the town's own tiles, and which of them this is in (−1: none). */
const middle = (k: number) => middleOf((k % CITY_VIEW.split) - 1, Math.floor(k / CITY_VIEW.split) - 1);
function tileAt(x: number, z: number): number {
  const [i, k] = [Math.floor((x - PERIOD.x0) / TILE.x), Math.floor((z - PERIOD.z0) / TILE.z)];
  return i >= 0 && k >= 0 && i < CITY_VIEW.split && k < CITY_VIEW.split ? i + CITY_VIEW.split * k : -1;
}
/** What a layer draws, by tile: each instance where its own place is. `all`: everything into this tile. */
function partsOf(group: THREE.Group, into: Kind[], all = -1): void {
  for (const o of group.children as THREE.Mesh[]) {
    const mesh = o as THREE.InstancedMesh;
    const inst = Object.entries(o.geometry.attributes).filter(([, a]) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) as [string, THREE.InstancedBufferAttribute][];
    const wires = !mesh.isInstancedMesh;
    const count = wires ? (o.geometry as THREE.InstancedBufferGeometry).instanceCount : mesh.count;
    const at: number[][] = into.map(() => []);
    for (let i = 0; i < count; i++) {
      let [x, z] = [0, 0];
      if (wires) {
        // (Nothing there: past a line's end.)
        if (!(o.geometry.attributes.aW!.getY(i) > 0)) continue;
        [x, z] = [o.geometry.attributes.aA!.getX(i), o.geometry.attributes.aA!.getZ(i)];
      } else {
        const e = mesh.instanceMatrix.array;
        if (!e[16 * i] && !e[16 * i + 1] && !e[16 * i + 2]) continue;
        [x, z] = [e[16 * i + 12]!, e[16 * i + 14]!];
      }
      const k = all >= 0 ? all : tileAt(x, z);
      if (k >= 0) at[k]!.push(i);
    }
    at.forEach((list, k) => {
      if (!list.length) return;
      const pick = (a: ArrayLike<number>, size: number) => {
        const out = new Float32Array(size * list.length);
        list.forEach((i, j) => {
          for (let c = 0; c < size; c++) out[size * j + c] = a[size * i + c]!;
        });
        return out;
      };
      const c = middle(k);
      const matrices = wires ? null : pick(mesh.instanceMatrix.array, 16);
      if (matrices)
        for (let j = 0; j < list.length; j++) {
          matrices[16 * j + 12]! -= c.x;
          matrices[16 * j + 14]! -= c.z;
        }
      const more = inst.map(([name, a]) => {
        const data = pick(a.array, a.itemSize);
        const place = wires && a.itemSize === 3;
        if (place)
          for (let j = 0; j < list.length; j++) {
            data[3 * j]! -= c.x;
            data[3 * j + 2]! -= c.z;
          }
        return { name, size: a.itemSize, place, data };
      });
      into[k]!.parts.push({ geometry: o.geometry, material: o.material as THREE.Material, n: list.length, matrices, colors: !wires && mesh.instanceColor ? pick(mesh.instanceColor.array, 3) : null, more });
    });
  }
}

/** A unit house: walls (y 0 to 1), gables and a roof (y 1 at the eaves, 2 at the ridge), faces apart. `aRoof`: 1 on the roof. */
function houseShape(): THREE.BufferGeometry {
  const pos: number[] = [];
  const roof: number[] = [];
  const idx: number[] = [];
  const face = (on: number, ...v: number[][]) => {
    const at = pos.length / 3;
    for (const p of v) {
      pos.push(...p);
      roof.push(on);
    }
    for (let k = 2; k < v.length; k++) idx.push(at, at + k - 1, at + k);
  };
  const h = 0.5;
  face(0, [-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]);
  face(0, [h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]);
  // (An end wall and its gable are one face.)
  face(0, [h, 0, h], [h, 0, -h], [h, 1, -h], [h, 2, 0], [h, 1, h]);
  face(0, [-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 2, 0], [-h, 1, -h]);
  face(1, [-h, 1, h], [h, 1, h], [h, 2, 0], [-h, 2, 0]);
  face(1, [h, 1, -h], [-h, 1, -h], [-h, 2, 0], [h, 2, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aRoof", new THREE.Float32BufferAttribute(roof, 1));
  g.setIndex(idx);
  return g;
}
/** A unit crown: four sides round, up to a point, and down to one (a pine's flat). */
function crownShape(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 0, 0.5, 0.5, 0, 0, 0.5, 0.5, -0.5, 0.5, 0, 0, 0.5, -0.5, 0, 0, 0], 3));
  g.setIndex([0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4, 5, 1, 2, 5, 2, 3, 5, 3, 4, 5, 4, 1]);
  return g;
}

const UNPACK = /* glsl */ `
vec2 cmPair(uint v) { return vec2(float(v & 0xffffu), float(v >> 16)) * 0.01; }
vec2 cmPlace(uvec4 v) { return vec2(float(int(v.x)), float(int(v.y))) * 0.01; }
vec3 packedColor(uint v) {
  vec3 c = vec3(float((v >> 16) & 255u), float((v >> 8) & 255u), float(v & 255u)) / 255.0;
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
`;
/** The simple shapes, lit and hazed as everything else is. */
function simpleMaterial(trees: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const lin = (hex: number) => {
    const c = new THREE.Color(hex);
    return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
  };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${trees ? "in uvec4 aTree;" : "in uvec4 aBox;\nin uvec4 aBox2;\nattribute float aRoof;"}${UNPACK}`)
      .replace("#include <color_vertex>", trees ? `vColor = (aTree.w >> 16) > 0u ? ${lin(LEAF.pine)} : ${lin(LEAF.hardwood)};` : "vColor = packedColor(aRoof > 0.5 ? aBox2.y : aBox2.x);")
      .replace(
        "#include <begin_vertex>",
        trees
          ? `vec2 size = cmPair(aTree.z);
float base = cmPair(aTree.w).x;
bool pine = (aTree.w >> 16) > 0u;
vec3 transformed = vec3(position.x * size.x, base + (pine && position.y < 0.75 ? 0.0 : position.y) * size.y, position.z * size.x);
transformed.xz += cmPlace(aTree);`
          : `vec2 size = cmPair(aBox.z);
vec2 up = cmPair(aBox.w);
// (A house's roof hangs over its walls, on down its slope.)
float over = (aBox2.y >> 24) > 0u ? aRoof * ${LAYOUT.overhang.toFixed(2)} : 0.0;
vec2 plan = position.xz * size + sign(position.xz) * over;
float y = position.y <= 1.0 ? position.y * up.x - over * up.y / (0.5 * size.y) : up.x + up.y;
float turn = float(aBox2.z) / 65535.0 * 6.2831853;
float co = cos(turn), si = sin(turn);
vec3 transformed = vec3(plan.x * co + plan.y * si, y, plan.y * co - plan.x * si);
transformed.xz += cmPlace(aBox);`,
      );
  };
  m.customProgramCacheKey = () => (trees ? "city-trees" : "city-boxes");
  return m;
}

/** The mean color of what stands in the town seen from the side, lit as it is there and as the ground's would have to be to look so; and how
 *  much of it there is (m² of outline to a m² of ground). */
export function sideOf(houses: readonly Building[], blocks: readonly BlockBuilding[], trees: readonly TreeSpec[]): { color: THREE.Color; cover: number } {
  const sum = new THREE.Color(0, 0, 0);
  let area = 0;
  const add = (hex: number, a: number, light: number) => {
    color.setHex(hex).multiplyScalar(a * light);
    sum.add(color);
    area += a;
  };
  // Light on a surface that leans back by its normal's `up`, averaged all round, against level ground's.
  const L = SCENE_LIGHTS;
  const lum = (hex: number) => {
    const c = new THREE.Color(hex);
    return 0.21 * c.r + 0.72 * c.g + 0.07 * c.b;
  };
  const high = L.sunPos[1] / Math.hypot(...L.sunPos);
  const wide = Math.sqrt(1 - high * high);
  const light = (up: number) => {
    let s = 0;
    for (let k = 0; k < 16; k++) s += Math.max(0, up * high + Math.sqrt(1 - up * up) * wide * Math.cos((k + 0.5) * (Math.PI / 8)));
    return L.hemi * (lum(L.ground) + (lum(L.sky) - lum(L.ground)) * (0.5 + 0.5 * up)) + L.sunIntensity * lum(L.sun) * (s / 16);
  };
  const flat = light(1);
  for (const b of houses) {
    const wide = (2 * (b.width + b.depth)) / Math.PI;
    add(b.wallColor, wide * b.wallHeight, light(0) / flat);
    add(b.roofColor, (wide * b.roofRise) / 1.5, light(0.9) / flat);
  }
  for (const b of blocks) add(packBlock(b, 0, 0)[4]!, ((2 * (b.width + b.depth)) / Math.PI) * b.height, light(0) / flat);
  for (const t of trees) add(LEAF[t.kind], 0.5 * t.crownWidth * crownLength(t), (light(0.6) + light(-0.6)) / 2 / flat);
  return { color: sum.multiplyScalar(1 / area), cover: area / (PERIOD.x * PERIOD.z) };
}

export interface CityView {
  readonly group: THREE.Group;
  /** The town's things seen from the side, for the ground beyond them. */
  readonly side: { color: THREE.Color; cover: number };
  /** Before each picture: make and show what it needs. `height`: the picture's (pixels). */
  update(camera: THREE.PerspectiveCamera, eye: Eye, height: number): void;
  /** After a lost graphics context: all of it is made again. */
  restored(): void;
  stats(): { tiles: number; full: number; drawn: number; drawnFull: number; bytes: number; madeMs: number };
  dispose(): void;
}

export function createCityView(seed: number): CityView {
  const group = new THREE.Group();
  const W = createWorld(seed, true, undefined, undefined, undefined, undefined, "mixed");
  const trees = W.trees!.specs.filter((t) => tileAt(t.x, t.z) >= 0);
  const kinds: Kind[] = Array.from({ length: CITY_VIEW.split ** 2 }, () => ({ parts: [], boxes: new Uint32Array(0), trees: new Uint32Array(0), top: 0 }));
  const poleLayer = createPoleLayer();
  {
    const by = <T extends { x: number; z: number }>(list: readonly T[], k: number) => list.filter((o) => tileAt(o.x, o.z) === k);
    kinds.forEach((kind, k) => {
      const { x: cx, z: cz } = middle(k);
      const [H, B, T] = [by(W.buildings, k), by(W.blocks, k), by(trees, k)];
      kind.boxes = Uint32Array.from([...H.flatMap((b) => packHouse(b, cx, cz)), ...B.flatMap((b) => packBlock(b, cx, cz))]);
      kind.trees = Uint32Array.from(T.flatMap((t) => packTree(t, cx, cz)));
      kind.top = Math.max(10, ...H.map((b) => b.wallHeight + b.roofRise + 1), ...B.map((b) => b.height + b.rise + 15), ...T.map((t) => t.height));
      const houses = createHouseLayer();
      houses.sync(H, false);
      partsOf(houses.group, kinds, k);
      const blocks = createBlockLayer();
      if (B.length) blocks.sync(B, false);
      partsOf(blocks.group, kinds, k);
    });
    const treeLayer = createTreeLayer();
    treeLayer.sync(W.trees, 0, false);
    partsOf(treeLayer.group, kinds);
    poleLayer.sync(W.poles, 0, false, 1080);
    partsOf(poleLayer.group, kinds);
    const cars = createVehicleLayer();
    cars.sync(W.vehicles, { x: 1e6, y: 0, z: 1e6 }, false);
    partsOf(cars.group, kinds);
  }
  const side = sideOf(W.buildings, W.blocks, trees);

  const field = new TileField();
  const shapes = { boxes: houseShape(), trees: crownShape() };
  const looks = { boxes: simpleMaterial(false), trees: simpleMaterial(true) };
  const made = new Map<Tile, { simple?: THREE.Group; full?: THREE.Group; bytes: number; simpleBytes: number }>();
  let bytes = 0;
  let madeMs = 0;

  /** A tile's bounds, about its middle. */
  const around = new THREE.Sphere(new THREE.Vector3(), Math.hypot(TILE.x, TILE.z) / 2);

  function put(t: Tile, g: THREE.Group): THREE.Group {
    const at = middleOf(t.ix, t.iz);
    g.position.set(at.x, 0, at.z);
    g.matrixAutoUpdate = false;
    g.updateMatrix();
    for (const o of g.children as THREE.Mesh[]) {
      o.frustumCulled = false;
      o.matrixAutoUpdate = false;
      // (For the order things are drawn in: three.js would work it out from numbers that are no longer here.)
      if (o instanceof THREE.InstancedMesh) o.boundingSphere = around;
      else o.geometry.boundingSphere = around;
    }
    g.visible = false;
    group.add(g);
    g.updateMatrixWorld(true);
    return g;
  }
  function simple(t: Tile): void {
    const k = kinds[slotOf(t.ix, t.iz)]!;
    const g = new THREE.Group();
    const add = (shape: THREE.BufferGeometry, look: THREE.Material, data: Uint32Array, size: number, names: string[]) => {
      if (!data.length) return;
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = shape.index;
      Object.assign(geo.attributes, shape.attributes);
      const buffer = new THREE.InstancedInterleavedBuffer(data.slice(), size);
      names.forEach((n, i) => {
        const a = new THREE.InterleavedBufferAttribute(buffer, 4, 4 * i);
        // (Whole numbers stay whole on their way to the shader.)
        (a as unknown as { gpuType: number }).gpuType = THREE.IntType;
        geo.setAttribute(n, a);
      });
      geo.instanceCount = data.length / size;
      g.add(new THREE.Mesh(geo, look));
    };
    add(shapes.boxes, looks.boxes, k.boxes, 8, ["aBox", "aBox2"]);
    add(shapes.trees, looks.trees, k.trees, 4, ["aTree"]);
    const own = made.get(t) ?? made.set(t, { bytes: 0, simpleBytes: 0 }).get(t)!;
    own.simple = put(t, g);
    own.simpleBytes = k.boxes.byteLength + k.trees.byteLength;
    bytes += own.simpleBytes;
  }
  /** The numbers go to the graphics card, and not to be kept here. */
  function gone(this: THREE.BufferAttribute): void {
    (this as { array: unknown }).array = null;
  }
  function full(t: Tile): void {
    const k = kinds[slotOf(t.ix, t.iz)]!;
    const g = new THREE.Group();
    let size = 0;
    const at = middleOf(t.ix, t.iz);
    const own = (data: Float32Array, n: number) => {
      size += data.byteLength;
      const a = new THREE.InstancedBufferAttribute(data, n);
      a.onUpload(gone);
      return a;
    };
    for (const p of k.parts) {
      // (A geometry of its own, though its shape is shared: else every tile's draw would bind all buffers anew.)
      const geo = p.matrices ? new THREE.BufferGeometry() : new THREE.InstancedBufferGeometry();
      geo.index = p.geometry.index;
      for (const [name, a] of Object.entries(p.geometry.attributes)) if (!p.more.some((m) => m.name === name)) geo.setAttribute(name, a);
      for (const m of p.more) {
        const data = m.data.slice();
        // (The wires' shader takes places in the world.)
        if (m.place)
          for (let i = 0; i < data.length; i += 3) {
            data[i]! += at.x;
            data[i + 2]! += at.z;
          }
        geo.setAttribute(m.name, own(data, m.size));
      }
      if (!p.matrices) {
        (geo as THREE.InstancedBufferGeometry).instanceCount = p.n;
        g.add(new THREE.Mesh(geo, p.material));
        continue;
      }
      const mesh = new THREE.InstancedMesh(geo, p.material, 0);
      mesh.instanceMatrix = own(p.matrices.slice(), 16);
      if (p.colors) mesh.instanceColor = own(p.colors.slice(), 3);
      mesh.count = p.n;
      g.add(mesh);
    }
    const o = made.get(t) ?? made.set(t, { bytes: 0, simpleBytes: 0 }).get(t)!;
    o.full = put(t, g);
    o.bytes = size;
    bytes += size;
  }
  function drop(t: Tile, what: "simple" | "full"): void {
    const o = made.get(t);
    const g = o?.[what];
    if (!o || !g) return;
    group.remove(g);
    for (const c of g.children as THREE.Mesh[]) {
      if (c instanceof THREE.InstancedMesh) c.dispose();
      // (What belongs to every tile stays: only this one's buffers go.)
      c.geometry.index = null;
      for (const [name, a] of Object.entries(c.geometry.attributes)) if (!(a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) c.geometry.deleteAttribute(name);
      c.geometry.dispose();
    }
    delete o[what];
    bytes -= what === "full" ? o.bytes : o.simpleBytes;
    if (!o.simple && !o.full) made.delete(t);
  }

  function clear(): void {
    for (const t of [...made.keys()]) {
      drop(t, "simple");
      drop(t, "full");
    }
  }

  const frustum = new THREE.Frustum();
  const both = new THREE.Matrix4();
  const box = new THREE.Box3();
  const top = Math.max(...kinds.map((k) => k.top));
  return {
    group,
    side,
    update(camera, eye, height) {
      camera.updateMatrixWorld();
      // (As far as the storm's own picture reaches; the tiles have their own limit.)
      frustum.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const work = field.update(eye, (x0, z0, x1, z1) => {
        box.min.set(x0, 0, z0);
        box.max.set(x1, top, z1);
        return frustum.intersectsBox(box);
      });
      const t0 = performance.now();
      for (const t of work.dropSimple) drop(t, "simple");
      for (const t of work.dropFull) drop(t, "full");
      for (const t of work.simple) simple(t);
      for (const t of work.full) full(t);
      if (work.simple.length || work.full.length) madeMs = performance.now() - t0;
      for (const o of poleLayer.group.children as THREE.Mesh[]) {
        const u = (o.material as THREE.ShaderMaterial).uniforms;
        if (u?.uHalfH) u.uHalfH.value = height / 2;
      }
      for (const [t, o] of made) {
        if (o.simple) o.simple.visible = t.draw === "simple";
        if (o.full) o.full.visible = t.draw === "full";
      }
    },
    stats() {
      let [n, drawn, drawnFull] = [0, 0, 0];
      for (const t of field.tiles.values()) {
        if (t.full) n++;
        if (t.draw !== "none") drawn++;
        if (t.draw === "full") drawnFull++;
      }
      return { tiles: field.tiles.size, full: n, drawn, drawnFull, bytes, madeMs };
    },
    restored() {
      clear();
      field.forget();
    },
    dispose() {
      clear();
      group.removeFromParent();
    },
  };
}
