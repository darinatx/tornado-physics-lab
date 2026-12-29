/**
 * A city to the horizon, for the look only (Spec 24, Slice A's two previews; REND-50): the mixed town again and again on every side of itself.
 * Near tiles are drawn as the town itself is, far ones as simple shapes, a town's in one piece, and only those in view. Each has buffers of its
 * own, so that what it takes is what a city without repeats would. The storm knows nothing of it.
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
import { blockInstances, createBlockLayer, wholeBoxes } from "./blocks";
import { cellOf, CELLS, FULL, middleOf, NOT, PERIOD, runsOf, SIMPLE, TILE, TileField, townOf } from "./cityTiles";
import type { Tile, Town } from "./cityTiles";
import type { Eye } from "./farShapes";
import { createHouseLayer, HOUSE_COLORS, houseParts } from "./houses";
import type { Inst } from "./houses";
import { createPoleLayer } from "./poles";
import { createTreeLayer, LEAF } from "./trees";
import { createVehicleLayer } from "./vehicles";

/** Which of the town's tiles stands at this place of the city's. */
const slotOf = (ix: number, iz: number) => townOf(ix, iz).slot;

/** The town as simple shapes: buildings (8 numbers each) and trees (4), places in cm from the town's middle, cell by cell, and where each
 *  cell's begin (instances; one more at the end). */
interface Simple {
  data: Uint32Array;
  size: number;
  from: number[];
}
/** Instances of one mesh in one tile, cell by cell, about the tile's middle. */
interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Where each cell's begin; one more at the end. */
  from: number[];
  /** Matrices and colors; for wires neither. */
  matrices: Float32Array | null;
  colors: Float32Array | null;
  /** Its other numbers an instance, by name: how many, and whether they are places (x, y, z). */
  more: { name: string; size: number; place: boolean; data: Float32Array }[];
}
/** One of the town's tiles. */
interface Kind {
  parts: Part[];
  /** Its tallest thing (m). */
  top: number;
  /** How far what stands in each of its cells reaches out of the cell, and at last out of the tile (m). */
  over: number[];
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
/** The order of these places by cell of a tile (given from its middle), and where each cell's begin. */
function byCell(n: number, place: (i: number) => [number, number]): { order: number[]; from: number[] } {
  const cells: number[][] = Array.from({ length: CELLS }, () => []);
  for (let i = 0; i < n; i++) cells[cellOf(...place(i))]!.push(i);
  const from = [0];
  for (const c of cells) from.push(from.at(-1)! + c.length);
  return { order: cells.flat(), from };
}
/** The unit box, and what boxes are made of. */
const BOX = new THREE.BoxGeometry(1, 1, 1);
/** Boxes that stand in one tile, as one mesh. `home`: the place of the building each belongs to. */
function boxesOf(list: { i: Inst; home: { x: number; z: number } }[], c: { x: number; z: number }, material: THREE.Material): Part {
  const { order, from } = byCell(list.length, (k) => [list[k]!.home.x - c.x, list[k]!.home.z - c.z]);
  const matrices = new Float32Array(16 * list.length);
  const colors = new Float32Array(3 * list.length);
  const m = new THREE.Matrix4();
  order.forEach((k, j) => {
    const { p, q, s } = list[k]!.i;
    m.compose(new THREE.Vector3(p[0] - c.x, p[1], p[2] - c.z), new THREE.Quaternion(...q), new THREE.Vector3(...s)).toArray(matrices, 16 * j);
    color.setHex(list[k]!.i.color).toArray(colors, 3 * j);
  });
  return { geometry: BOX, material, from, matrices, colors, more: [] };
}
/** How far a roof, a canopy or a shop's sign reaches past its building's outline at most (m). */
const EAVES = 4;
/** How far these things (`r` their radius) reach out of the cells they stand in, and out of this tile. */
function overOf(k: number, list: { x: number; z: number; r: number }[]): number[] {
  const over = Array<number>(CELLS + 1).fill(0);
  const c = middle(k);
  const n = CITY_VIEW.cells;
  const out = (d: number, r: number, size: number) => Math.abs(d) + r - size / 2;
  for (const { x, z, r } of list) {
    const [dx, dz] = [x - c.x, z - c.z];
    const i = cellOf(dx, dz);
    const [mx, mz] = [((i % n) + 0.5) * (TILE.x / n) - TILE.x / 2, (Math.floor(i / n) + 0.5) * (TILE.z / n) - TILE.z / 2];
    over[i] = Math.max(over[i]!, out(dx - mx, r, TILE.x / n), out(dz - mz, r, TILE.z / n));
    over[CELLS] = Math.max(over[CELLS]!, out(dx, r, TILE.x), out(dz, r, TILE.z));
  }
  return over;
}
/** What a layer draws, by tile: each instance where its own place is. `all`: everything into this tile, its boxes left out. */
function partsOf(group: THREE.Group, into: Kind[], all = -1): void {
  for (const o of group.children as THREE.Mesh[]) {
    if (all >= 0 && o.geometry instanceof THREE.BoxGeometry) continue;
    const mesh = o as THREE.InstancedMesh;
    const inst = Object.entries(o.geometry.attributes).filter(([, a]) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) as [string, THREE.InstancedBufferAttribute][];
    const wires = !mesh.isInstancedMesh;
    const count = wires ? (o.geometry as THREE.InstancedBufferGeometry).instanceCount : mesh.count;
    const at: number[][] = into.map(() => []);
    const places: [number, number][] = [];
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
      places[i] = [x, z];
      if (k >= 0) at[k]!.push(i);
    }
    at.forEach((all, k) => {
      if (!all.length) return;
      const mid = middle(k);
      const { order, from } = byCell(all.length, (j) => [places[all[j]!]![0] - mid.x, places[all[j]!]![1] - mid.z]);
      const list = order.map((j) => all[j]!);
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
      into[k]!.parts.push({ geometry: o.geometry, material: o.material as THREE.Material, from, matrices, colors: !wires && mesh.instanceColor ? pick(mesh.instanceColor.array, 3) : null, more });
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
/** The simple shapes, lit and hazed as everything else is. Their depth is worked out at the corners and carried between them (decision 31): the
 *  renderer's own is written pixel by pixel, so that the card has to work out every pixel, hidden or not. */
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
      )
      .replace("#include <common>", "#include <common>\nuniform float logDepthBufFC;")
      .replace("#include <logdepthbuf_vertex>", "gl_Position.z = (log2(max(1e-6, 1.0 + gl_Position.w)) * logDepthBufFC - 1.0) * gl_Position.w;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <logdepthbuf_fragment>", "");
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
  const kinds: Kind[] = Array.from({ length: CITY_VIEW.split ** 2 }, () => ({ parts: [], top: 0, over: [] }));
  const [boxes, crowns]: number[][][] = [[], []];
  const poleLayer = createPoleLayer();
  const boxMaterial = new THREE.MeshLambertMaterial();
  {
    const by = <T extends { x: number; z: number }>(list: readonly T[], k: number) => list.filter((o) => tileAt(o.x, o.z) === k);
    kinds.forEach((kind, k) => {
      const [H, B, T] = [by(W.buildings, k), by(W.blocks, k), by(trees, k)];
      const c = middle(k);
      const cell = (o: { x: number; z: number }) => cellOf(o.x - c.x, o.z - c.z);
      for (let i = 0; i < CELLS; i++) {
        boxes!.push([...H.filter((b) => cell(b) === i).flatMap((b) => packHouse(b, TILE.cx, TILE.cz)), ...B.filter((b) => cell(b) === i).flatMap((b) => packBlock(b, TILE.cx, TILE.cz))]);
        crowns!.push(T.filter((t) => cell(t) === i).flatMap((t) => packTree(t, TILE.cx, TILE.cz)));
      }
      kind.over = overOf(k, [...[...H, ...B].map((b) => ({ x: b.x, z: b.z, r: Math.hypot(b.width, b.depth) / 2 + EAVES })), ...T.map((t) => ({ x: t.x, z: t.z, r: t.crownWidth / 2 }))]);
      kind.top = Math.max(10, ...H.map((b) => b.wallHeight + b.roofRise + 1), ...B.map((b) => b.height + b.rise + 15), ...T.map((t) => t.height));
      kind.parts.push(
        boxesOf(
          [...H.flatMap((home) => houseParts(home, false, false, false).boxes.map((i) => ({ i, home }))), ...B.flatMap((home) => wholeBoxes(home).map((i) => ({ i, home })))],
          c,
          boxMaterial,
        ),
      );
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

  const pack = (list: number[][], size: number): Simple => {
    const from = [0];
    for (const l of list) from.push(from.at(-1)! + l.length / size);
    return { data: Uint32Array.from(list.flat()), size, from };
  };
  const simples = { boxes: pack(boxes!, 8), trees: pack(crowns!, 4) };

  const field = new TileField();
  const shapes = { boxes: houseShape(), trees: crownShape() };
  const looks = { boxes: simpleMaterial(false), trees: simpleMaterial(true) };
  interface Full {
    group: THREE.Group;
    /** Its buffers, a part each: the matrices, the colors and the rest by name. */
    parts: { part: Part; matrices: THREE.InstancedInterleavedBuffer | null; colors: THREE.InstancedInterleavedBuffer | null; more: { name: string; buffer: THREE.InstancedInterleavedBuffer }[] }[];
    /** The meshes that draw from each cell on. */
    from: Map<number, { mesh: THREE.Mesh; of: Part }[]>;
    bytes: number;
  }
  const inFull = new Map<Tile, Full>();
  interface Piece {
    group: THREE.Group;
    /** The meshes that draw from each cell on. */
    from: Map<number, { mesh: THREE.Mesh; of: Simple }[]>;
    buffers: { of: Simple; buffer: THREE.InstancedInterleavedBuffer; shape: THREE.BufferGeometry; look: THREE.Material; names: string[] }[];
  }
  const pieces = new Map<Town, Piece>();
  const pieceBytes = simples.boxes.data.byteLength + simples.trees.data.byteLength;
  let bytes = 0;
  let madeMs = 0;

  /** A tile's bounds, about its middle, and about its town's by slot. */
  const around = new THREE.Sphere(new THREE.Vector3(), Math.hypot(TILE.x, TILE.z) / 2);
  const aroundSlot = kinds.map((_, k) => new THREE.Sphere(new THREE.Vector3(middle(k).x - TILE.cx, 0, middle(k).z - TILE.cz), around.radius));

  function put(at: { x: number; z: number }): THREE.Group {
    const g = new THREE.Group();
    g.position.set(at.x, 0, at.z);
    g.matrixAutoUpdate = false;
    g.updateMatrix();
    g.visible = false;
    group.add(g);
    g.updateMatrixWorld(true);
    return g;
  }
  function add(g: THREE.Group, mesh: THREE.Mesh, bounds: THREE.Sphere): THREE.Mesh {
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    // (For the order things are drawn in: three.js would work it out from numbers that are no longer here.)
    if (mesh instanceof THREE.InstancedMesh) mesh.boundingSphere = bounds;
    else mesh.geometry.boundingSphere = bounds;
    g.add(mesh);
    mesh.updateMatrixWorld(true);
    return mesh;
  }
  function simple(t: Town): void {
    const buffers = (
      [
        [simples.boxes, shapes.boxes, looks.boxes, ["aBox", "aBox2"]],
        [simples.trees, shapes.trees, looks.trees, ["aTree"]],
      ] as const
    ).map(([of, shape, look, names]) => ({ of, shape, look, names: [...names], buffer: new THREE.InstancedInterleavedBuffer(of.data.slice(), of.size) }));
    pieces.set(t, { group: put({ x: TILE.cx + t.ix * PERIOD.x, z: TILE.cz + t.iz * PERIOD.z }), from: new Map(), buffers });
    bytes += pieceBytes;
  }
  /** The meshes that draw a town's simple shapes from this cell on. */
  function simpleFromCell(p: Piece, cell: number): { mesh: THREE.Mesh; of: Simple }[] {
    return p.buffers.map(({ of, buffer, shape, look, names }) => {
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = shape.index;
      Object.assign(geo.attributes, shape.attributes);
      names.forEach((n, i) => {
        const a = new THREE.InterleavedBufferAttribute(buffer, 4, of.from[cell]! * of.size + 4 * i);
        // (Whole numbers stay whole on their way to the shader.)
        (a as unknown as { gpuType: number }).gpuType = THREE.IntType;
        geo.setAttribute(n, a);
      });
      return { mesh: add(p.group, new THREE.Mesh(geo, look), aroundSlot[Math.floor(cell / CELLS)]!), of };
    });
  }
  /** Show these runs of cells, each a draw of every mesh that has something there. */
  function show<T extends { from: number[] }>(p: { group: THREE.Group; from: Map<number, { mesh: THREE.Mesh; of: T }[]> }, runs: [number, number][], make: (cell: number) => { mesh: THREE.Mesh; of: T }[]): void {
    p.group.visible = runs.length > 0;
    if (!runs.length) return;
    for (const c of p.group.children) c.visible = false;
    for (const [a, b] of runs) {
      if (!p.from.has(a)) p.from.set(a, make(a));
      for (const { mesh, of } of p.from.get(a)!) {
        const n = of.from[b]! - of.from[a]!;
        if (mesh instanceof THREE.InstancedMesh) mesh.count = n;
        else (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
        mesh.visible = n > 0;
      }
    }
  }
  /** The numbers go to the graphics card, and not to be kept here. */
  function gone(this: THREE.InterleavedBuffer): void {
    (this as { array: unknown }).array = null;
  }
  function full(t: Tile): void {
    const at = middleOf(t.ix, t.iz);
    let size = 0;
    const own = (data: Float32Array, n: number) => {
      size += data.byteLength;
      const a = new THREE.InstancedInterleavedBuffer(data, n);
      // (Left out of three.js's types.)
      (a as unknown as { onUpload(f: () => void): void }).onUpload(gone);
      return a;
    };
    const parts = kinds[slotOf(t.ix, t.iz)]!.parts.map((p) => ({
      part: p,
      matrices: p.matrices && own(p.matrices.slice(), 16),
      colors: p.colors && own(p.colors.slice(), 3),
      more: p.more.map((m) => {
        const data = m.data.slice();
        // (The wires' shader takes places in the world.)
        if (m.place)
          for (let i = 0; i < data.length; i += 3) {
            data[i]! += at.x;
            data[i + 2]! += at.z;
          }
        return { name: m.name, buffer: own(data, m.size) };
      }),
    }));
    inFull.set(t, { group: put(at), parts, from: new Map(), bytes: size });
    bytes += size;
  }
  /** The meshes that draw a tile in full from this cell on. */
  function fullFromCell(o: Full, cell: number): { mesh: THREE.Mesh; of: Part }[] {
    return o.parts.map(({ part: p, matrices, colors, more }) => {
      const from = (b: THREE.InstancedInterleavedBuffer) => new THREE.InterleavedBufferAttribute(b, b.stride, p.from[cell]! * b.stride);
      // (A geometry of its own, though its shape is shared: else every tile's draw would bind all buffers anew.)
      const geo = matrices ? new THREE.BufferGeometry() : new THREE.InstancedBufferGeometry();
      geo.index = p.geometry.index;
      for (const [name, a] of Object.entries(p.geometry.attributes)) if (!more.some((m) => m.name === name)) geo.setAttribute(name, a);
      for (const m of more) geo.setAttribute(m.name, from(m.buffer));
      if (!matrices) return { mesh: add(o.group, new THREE.Mesh(geo, p.material), around), of: p };
      const mesh = new THREE.InstancedMesh(geo, p.material, 0);
      mesh.instanceMatrix = from(matrices) as unknown as THREE.InstancedBufferAttribute;
      if (colors) mesh.instanceColor = from(colors) as unknown as THREE.InstancedBufferAttribute;
      return { mesh: add(o.group, mesh, around), of: p };
    });
  }
  /** Take a group away with its own buffers; what belongs to every tile stays. */
  function drop(g: THREE.Group): void {
    group.remove(g);
    for (const c of g.children as THREE.Mesh[]) {
      if (c instanceof THREE.InstancedMesh) c.dispose();
      c.geometry.index = null;
      for (const [name, a] of Object.entries(c.geometry.attributes)) if (!(a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) c.geometry.deleteAttribute(name);
      c.geometry.dispose();
    }
  }
  function dropFull(t: Tile): void {
    const o = inFull.get(t);
    if (!o) return;
    drop(o.group);
    bytes -= o.bytes;
    inFull.delete(t);
  }
  function dropSimple(t: Town): void {
    const p = pieces.get(t);
    if (!p) return;
    // (A piece never drawn has nothing on the graphics card.)
    drop(p.group);
    bytes -= pieceBytes;
    pieces.delete(t);
  }

  function clear(): void {
    for (const t of [...inFull.keys()]) dropFull(t);
    for (const t of [...pieces.keys()]) dropSimple(t);
  }

  const frustum = new THREE.Frustum();
  const both = new THREE.Matrix4();
  const box = new THREE.Box3();
  return {
    group,
    side,
    update(camera, eye, height) {
      camera.updateMatrixWorld();
      // (As far as the storm's own picture reaches; the tiles have their own limit.)
      frustum.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const work = field.update(eye, (x0, z0, x1, z1, slot, cell = CELLS) => {
        const { over, top } = kinds[slot]!;
        const o = over[cell]!;
        box.min.set(x0 - o, 0, z0 - o);
        box.max.set(x1 + o, top, z1 + o);
        return frustum.intersectsBox(box);
      });
      const t0 = performance.now();
      for (const t of work.dropSimple) dropSimple(t);
      for (const t of work.dropFull) dropFull(t);
      for (const t of work.simple) simple(t);
      for (const t of work.full) full(t);
      if (work.simple.length || work.full.length) madeMs = performance.now() - t0;
      for (const o of poleLayer.group.children as THREE.Mesh[]) {
        const u = (o.material as THREE.ShaderMaterial).uniforms;
        if (u?.uHalfH) u.uHalfH.value = height / 2;
      }
      for (const [t, o] of inFull) show(o, runsOf([t], FULL), (cell) => fullFromCell(o, cell));
      for (const [t, p] of pieces) show(p, runsOf(t.tiles, SIMPLE), (cell) => simpleFromCell(p, cell));
    },
    stats() {
      let [n, drawn, drawnFull] = [0, 0, 0];
      for (const t of field.tiles.values()) {
        if (t.full) n++;
        if (t.draw.some((d) => d !== NOT)) drawn++;
        if (t.draw.includes(FULL)) drawnFull++;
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
