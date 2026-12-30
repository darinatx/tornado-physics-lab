/**
 * What is drawn of a generated town's tiles, made ready off the page's thread (Spec 24, Slice C; REND-50): the simple shapes of a block of tiles
 * with its roads, and one tile in full. Numbers only: the page has the shapes and materials.
 */
import * as THREE from "three";
import { SCENE_LIGHTS, TOWN_VIEW } from "../config/render";
import { TILE } from "../config/towns";
import { BLOCK_TYPES } from "../config/blockTypes";
import { riseOf, storyOf } from "../core/blocks/round";
import { createBlocks } from "../core/blocks/damage";
import { blockRoofColor, blockWallColor } from "../core/blocks/pieces";
import type { BlockSpec } from "../core/blocks/types";
import { createHouse } from "../core/damage/building";
import type { Building, HouseSpec } from "../core/damage/types";
import { crownBase, crownLength } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";
import { PoleStand } from "../sim/poles";
import type { Shed } from "../sim/towns/sites";
import type { TownTile, WholeTown } from "../sim/towns/whole";
import { TreeStand } from "../sim/trees";
import { VehicleYard } from "../sim/vehicles";
import { createBlockLayer } from "./blocks";
import { farmParts } from "./farms";
import { FAR_LEVEL, farGround, groundColors } from "./groundLook";
import { houseParts } from "./houses";
import { createPoleLayer } from "./poles";
import { cellMiddle, cellOf, CELLS } from "./tileField";
import { tileRoads } from "./townRoads";
import type { TileRoads } from "./townRoads";
import { createTreeLayer, LEAF } from "./trees";
import { createVehicleLayer } from "./vehicles";

/** Numbers of an instance's simple shape: a building's, a tree's. */
export const BOX_SIZE = 8;
export const CROWN_SIZE = 4;

/** One tile of a block as the page needs it beside the shapes. */
export interface TileMeta {
  i: number;
  j: number;
  roads: TileRoads;
  /** Its ground's colors, from 17 m a point up (groundLook.ts). */
  ground: Uint8Array[];
  /** Its tallest thing (m). */
  top: number;
  /** How far what stands in each of its cells reaches out of the cell, and at last out of the tile (m). */
  over: number[];
  /** Each home's place among the block's boxes, in the order of the tile's homes, and then each typed building's. */
  slots: Uint32Array;
}
export interface BlockPack {
  kind: "block";
  bi: number;
  bj: number;
  /** Simple shapes, places in cm from the block's middle, tile by tile and cell by cell; and where each cell's begin (one more at the end). */
  boxes: Uint32Array;
  boxesFrom: Uint32Array;
  crowns: Uint32Array;
  crownsFrom: Uint32Array;
  tiles: TileMeta[];
}
/** Instances of one of the layers' meshes in one tile, cell by cell, about the tile's middle. */
export interface PartPack {
  /** The mesh's name. */
  name: string;
  /** Where each cell's begin; one more at the end. */
  from: Uint32Array;
  /** Matrices and colors; for wires neither. */
  matrices: Float32Array | null;
  colors: Float32Array | null;
  /** Its other numbers an instance, by name (the wires' ends in the world). */
  more: { name: string; size: number; data: Float32Array }[];
  /** For parts of homes: where each home's begin and how many they are, in the order of the tile's homes. */
  homes?: Uint32Array;
}
export interface FullPack {
  kind: "full";
  i: number;
  j: number;
  parts: PartPack[];
  /** What covers its ground, and its colors at every size. */
  ground: { kinds: Uint8Array; colors: Uint8Array[] } | null;
}
export type Pack = BlockPack | FullPack;
/** What the page has to know of a town to draw it at all. */
export interface TownHead {
  kind: "head";
  x0: number;
  z0: number;
  /** Tiles to a side. */
  n: number;
  /** Land in square cells: `size` m a side, `n` to a side of the town, their colors from afar and, fourth, whether they are built up. */
  land: { size: number; n: number; colors: Uint8Array };
  /** The color of what stands there seen from the side, and how much there is of it (m² of outline to a m² of ground). */
  side: { r: number; g: number; b: number; cover: number };
}

const color = new THREE.Color();
const cm = (v: number) => Math.max(0, Math.min(0xffff, Math.round(v * 100)));
const pair = (a: number, b: number) => (cm(a) | (cm(b) << 16)) >>> 0;
const signed = (v: number) => Math.round(v * 100) >>> 0;
const turnOf = (yaw: number) => Math.round((((yaw / (2 * Math.PI)) % 1) + 1) * 0xffff) & 0xffff;

export function packHouse(b: HouseSpec, cx: number, cz: number): number[] {
  const top = 0.1 + b.wallHeight + 0.12;
  return [signed(b.x - cx), signed(b.z - cz), pair(b.width + 0.15, b.depth + 0.15), pair(top, b.roofRise), b.wallColor, (b.roofColor | (1 << 24)) >>> 0, turnOf(b.yaw), 0];
}
/** A typed building as a plain box, with its gable or its spire as a roof (Spec 22). */
export function packTyped(b: BlockSpec, cx: number, cz: number): number[] {
  const t = BLOCK_TYPES[b.type];
  const top = heightOf(b);
  const rise = Math.max(riseOf(b), t.spire?.height ?? 0);
  // (A bin or silo as wide as a square of its area.)
  const k = t.round ? Math.sqrt(Math.PI / 4) : 1;
  return [signed(b.x - cx), signed(b.z - cz), pair(k * b.width, k * b.depth), pair(top, rise), blockWallColor(b), blockRoofColor(b), turnOf(b.yaw), 0];
}
/** A barn or a bin as a plain box with a gable: a bin as wide as a square of its area. */
export function packShed(b: Shed, cx: number, cz: number): number[] {
  const k = b.kind === "bin" ? Math.sqrt(Math.PI / 4) : 1;
  return [signed(b.x - cx), signed(b.z - cz), pair(k * b.width, k * b.depth), pair(b.wall, b.rise), b.color, b.roof, turnOf(b.yaw), 0];
}
const heightOf = (b: BlockSpec): number => (b.elevation ?? BLOCK_TYPES[b.type].unit?.floor ?? 0) + (b.stories ?? 1) * storyOf(b);
export function packTree(t: TreeSpec, cx: number, cz: number): number[] {
  return [signed(t.x - cx), signed(t.z - cz), pair(t.crownWidth, crownLength(t)), (cm(crownBase(t)) | (t.kind === "pine" ? 1 << 16 : 0)) >>> 0];
}

/** The middle of tile (i, j) in the world. */
const middle = (w: WholeTown, i: number, j: number) => ({ x: w.x0 + (i + 0.5) * TILE, z: w.z0 + (j + 0.5) * TILE });
/** The middle of a block. */
export const blockMiddle = (g: { x0: number; z0: number }, bi: number, bj: number) => ({ x: g.x0 + (bi + 0.5) * TOWN_VIEW.block * TILE, z: g.z0 + (bj + 0.5) * TOWN_VIEW.block * TILE });

/** The order of `n` places by cell of a tile (given from its middle), and where each cell's begin. */
function byCell(n: number, place: (i: number) => [number, number]): { order: Uint32Array; from: Uint32Array } {
  const cell = new Uint8Array(n);
  const from = new Uint32Array(CELLS + 1);
  for (let i = 0; i < n; i++) from[(cell[i] = cellOf(...place(i))) + 1]!++;
  for (let c = 0; c < CELLS; c++) from[c + 1]! += from[c]!;
  const at = from.slice();
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[at[cell[i]!]!++] = i;
  return { order, from };
}

/** How far a roof reaches past its house's outline at most (m). */
const EAVES = 1.5;
/** How far what stands in a tile reaches out of its cells and out of the tile, and how high. */
function reachOf(t: TownTile, c: { x: number; z: number }): { over: number[]; top: number } {
  const over = Array<number>(CELLS + 1).fill(0);
  const half = TILE / TOWN_VIEW.cells / 2;
  let top = 12;
  const add = (x: number, z: number, r: number, h: number) => {
    const [dx, dz] = [x - c.x, z - c.z];
    const i = cellOf(dx, dz);
    const m = cellMiddle(i);
    over[i] = Math.max(over[i]!, Math.max(Math.abs(dx - m.x), Math.abs(dz - m.z)) + r - half);
    over[CELLS] = Math.max(over[CELLS]!, Math.max(Math.abs(dx), Math.abs(dz)) + r - TILE / 2);
    top = Math.max(top, h);
  };
  for (const b of t.homes) add(b.x, b.z, Math.hypot(b.width, b.depth) / 2 + EAVES, b.wallHeight + b.roofRise + 1);
  for (const b of t.blocks) add(b.x, b.z, Math.hypot(b.width, b.depth) / 2 + 4, heightOf(b) + Math.max(BLOCK_TYPES[b.type].spire?.height ?? 0, riseOf(b)) + 2);
  for (const b of t.sheds) add(b.x, b.z, Math.hypot(b.width, b.depth) / 2 + 1, b.wall + b.rise + 1);
  for (const o of t.trees) add(o.x, o.z, o.crownWidth / 2, o.height);
  // (A wire hangs from its pole to the next one, wherever that is.)
  for (const p of t.poles) add(p.x, p.z, 55, 12);
  for (const v of t.cars) add(v.x, v.z, 6, 3);
  return { over, top };
}

export function packBlock(w: WholeTown, bi: number, bj: number): BlockPack {
  const B = TOWN_VIEW.block;
  const mid = blockMiddle(w, bi, bj);
  const boxes: number[] = [];
  const crowns: number[] = [];
  const boxesFrom = new Uint32Array(CELLS * B * B + 1);
  const crownsFrom = new Uint32Array(CELLS * B * B + 1);
  const tiles: TileMeta[] = [];
  for (let k = 0; k < B * B; k++) {
    const [i, j] = [bi * B + (k % B), bj * B + Math.floor(k / B)];
    const t = w.key(i, j) < 0 ? null : w.tile(i, j);
    const c = middle(w, i, j);
    // (Homes, then typed buildings, then barns and bins, in one list.)
    const built = t ? [...t.homes, ...t.blocks, ...t.sheds] : [];
    const pack = (q: number): number[] => {
      const [a, b] = [t!.homes.length, t!.homes.length + t!.blocks.length];
      return q < a ? packHouse(t!.homes[q]!, mid.x, mid.z) : q < b ? packTyped(t!.blocks[q - a]!, mid.x, mid.z) : packShed(t!.sheds[q - b]!, mid.x, mid.z);
    };
    const homes = byCell(built.length, (q) => [built[q]!.x - c.x, built[q]!.z - c.z]);
    const trees = byCell(t ? t.trees.length : 0, (q) => [t!.trees[q]!.x - c.x, t!.trees[q]!.z - c.z]);
    for (let q = 0; q < CELLS; q++) {
      boxesFrom[k * CELLS + q] = boxes.length / BOX_SIZE + homes.from[q]!;
      crownsFrom[k * CELLS + q] = crowns.length / CROWN_SIZE + trees.from[q]!;
    }
    if (!t) continue;
    const slots = new Uint32Array(built.length);
    for (const q of homes.order) {
      slots[q] = boxes.length / BOX_SIZE;
      boxes.push(...pack(q));
    }
    for (const q of trees.order) crowns.push(...packTree(t.trees[q]!, mid.x, mid.z));
    tiles.push({ i, j, roads: tileRoads(t.net, w.tiles.x0 + i * TILE, w.tiles.z0 + j * TILE), ground: t.ground ? groundColors(t.ground).slice(FAR_LEVEL) : [], ...reachOf(t, c), slots });
  }
  boxesFrom[CELLS * B * B] = boxes.length / BOX_SIZE;
  crownsFrom[CELLS * B * B] = crowns.length / CROWN_SIZE;
  return { kind: "block", bi, bj, boxes: Uint32Array.from(boxes), boxesFrom, crowns: Uint32Array.from(crowns), crownsFrom, tiles };
}

const at = new THREE.Matrix4();
/** The homes of a tile as their layer draws them, home by home, so that one can be taken out. */
function homeParts(homes: readonly Building[], c: { x: number; z: number }): PartPack[] {
  const { order, from } = byCell(homes.length, (q) => [homes[q]!.x - c.x, homes[q]!.z - c.z]);
  const all = homes.map((h) => houseParts(h, false));
  return ([["box", "boxes"], ["gable", "gables"]] as const).map(([name, kind]) => {
    const own = new Uint32Array(2 * homes.length);
    const begins = new Uint32Array(CELLS + 1);
    const n = all.reduce((m, h) => m + h[kind].length, 0);
    const [matrices, colors] = [new Float32Array(16 * n), new Float32Array(3 * n)];
    let [k, cell] = [0, 0];
    order.forEach((q, r) => {
      while (from[cell]! <= r) begins[cell++] = k;
      own.set([k, all[q]![kind].length], 2 * q);
      for (const { p, q: turn, s, color: hue } of all[q]![kind]) {
        at.compose(new THREE.Vector3(p[0] - c.x, p[1], p[2] - c.z), new THREE.Quaternion(...turn), new THREE.Vector3(...s)).toArray(matrices, 16 * k);
        color.setHex(hue).toArray(colors, 3 * k++);
      }
    });
    begins.fill(k, cell);
    return { name, from: begins, matrices, colors, more: [], homes: own };
  });
}

/** Barns and bins. (As the homes', these parts are drawn whether the tile has joined the storm or not, and none is ever taken out.) */
function shedParts(sheds: readonly Shed[], c: { x: number; z: number }): PartPack[] {
  const all = sheds.flatMap(farmParts);
  return [...new Set(all.map((o) => o.shape))].map((name) => {
    const own = all.filter((o) => o.shape === name);
    const { order, from } = byCell(own.length, (q) => [own[q]!.p.x - c.x, own[q]!.p.z - c.z]);
    const [matrices, colors] = [new Float32Array(16 * own.length), new Float32Array(3 * own.length)];
    order.forEach((q, k) => {
      const { p, q: turn, s, color: hue } = own[q]!;
      at.compose(new THREE.Vector3(p.x - c.x, p.y, p.z - c.z), turn, s).toArray(matrices, 16 * k);
      color.setHex(hue).toArray(colors, 3 * k);
    });
    return { name, from, matrices, colors, more: [], homes: new Uint32Array(0) };
  });
}

/** What the layers have in this tile, each instance by its own place. */
function partsOf(group: THREE.Group, c: { x: number; z: number }): PartPack[] {
  const out: PartPack[] = [];
  for (const o of group.children as THREE.Mesh[]) {
    const mesh = o as THREE.InstancedMesh;
    const wires = !mesh.isInstancedMesh;
    const own = Object.entries(o.geometry.attributes).filter(([, a]) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) as [string, THREE.InstancedBufferAttribute][];
    const count = wires ? (o.geometry as THREE.InstancedBufferGeometry).instanceCount : mesh.count;
    const e = wires ? null : mesh.instanceMatrix.array;
    const [a, on] = [o.geometry.attributes.aA, o.geometry.attributes.aW];
    /** Those that are there: not of no size, nor past a line's end. */
    const there: number[] = [];
    for (let i = 0; i < count; i++) if (e ? e[16 * i] || e[16 * i + 1] || e[16 * i + 2] : on!.getY(i) > 0) there.push(i);
    if (!there.length) continue;
    const { order, from } = byCell(there.length, (k) => {
      const i = there[k]!;
      return e ? [e[16 * i + 12]! - c.x, e[16 * i + 14]! - c.z] : [a!.getX(i) - c.x, a!.getZ(i) - c.z];
    });
    const pick = (from: ArrayLike<number>, size: number) => {
      const list = new Float32Array(size * order.length);
      order.forEach((k, j) => {
        for (let q = 0; q < size; q++) list[size * j + q] = from[size * there[k]! + q]!;
      });
      return list;
    };
    const matrices = e && pick(e, 16);
    if (matrices)
      for (let j = 0; j < matrices.length; j += 16) {
        matrices[j + 12]! -= c.x;
        matrices[j + 14]! -= c.z;
      }
    out.push({
      name: o.name,
      from,
      matrices,
      colors: !wires && mesh.instanceColor ? pick(mesh.instanceColor.array, 3) : null,
      more: own.map(([name, b]) => ({ name, size: b.itemSize, data: pick(b.array, b.itemSize) })),
    });
  }
  return out;
}

/** A thread's own layers, which work out the instances. */
export class TilePacker {
  private readonly trees = createTreeLayer();
  private readonly poles = createPoleLayer();

  constructor(readonly town: WholeTown) {}

  head(): TownHead {
    const { town } = this;
    return { kind: "head", x0: town.x0, z0: town.z0, n: town.n, land: { size: town.plan.c, n: town.plan.n, colors: farGround(town) }, side: sideOf(town) };
  }

  full(i: number, j: number): FullPack {
    const { town } = this;
    const t = town.tile(i, j);
    const c = middle(town, i, j);
    const parts: PartPack[] = [];
    if (t.homes.length) parts.push(...homeParts(t.homes.map((h) => createHouse(h, town.rngOf(h.id))), c));
    if (t.blocks.length) {
      const typed = createBlockLayer();
      typed.sync(createBlocks(t.blocks), false);
      parts.push(...partsOf(typed.group, c));
    }
    if (t.sheds.length) parts.push(...shedParts(t.sheds, c));
    this.trees.sync(new TreeStand(t.trees), 0, false);
    parts.push(...partsOf(this.trees.group, c));
    this.poles.sync(new PoleStand(t.poles), 0, false, 1080);
    parts.push(...partsOf(this.poles.group, c));
    if (t.cars.length) {
      const cars = createVehicleLayer();
      cars.sync(new VehicleYard(t.cars, null), { x: 1e6, y: 0, z: 1e6 }, false);
      parts.push(...partsOf(cars.group, c));
    }
    // (Its bytes are the town's own: a copy goes to the page.)
    return { kind: "full", i, j, parts, ground: t.ground && { kinds: t.ground.slice(), colors: groundColors(t.ground) } };
  }

  make(o: { kind: "block"; bi: number; bj: number } | { kind: "full"; i: number; j: number }): Pack {
    return o.kind === "block" ? packBlock(this.town, o.bi, o.bj) : this.full(o.i, o.j);
  }
}

/** The buffers a pack can hand over without a copy. */
export function buffersOf(p: Pack): ArrayBuffer[] {
  const all = p.kind === "block" ? [p.boxes, p.boxesFrom, p.crowns, p.crownsFrom, ...p.tiles.flatMap((t) => [t.roads.texels, t.slots, ...t.ground])] : [...p.parts.flatMap((q) => [q.from, q.homes ?? null, q.matrices, q.colors, ...q.more.map((m) => m.data)]), ...(p.ground ? [p.ground.kinds, ...p.ground.colors] : [])];
  return all.filter((a) => a !== null).map((a) => a.buffer as ArrayBuffer);
}

/** The mean color of what stands in a town seen from the side, lit as it is there and as the ground's would have to be to look so; and how much
 *  of it there is on built-up land: from the first few such tiles round its middle. */
export function sideOf(w: WholeTown): TownHead["side"] {
  const houses: HouseSpec[] = [];
  const trees: TreeSpec[] = [];
  const at = w.at(0, 0);
  let n = 0;
  for (let r = 0; r < 6 && n < 4; r++)
    for (let j = at.j - r; j <= at.j + r; j++)
      for (let i = at.i - r; i <= at.i + r; i++) {
        if (Math.max(Math.abs(i - at.i), Math.abs(j - at.j)) !== r || n >= 4 || w.key(i, j) < 0 || !w.built(i, j)) continue;
        const t = w.tile(i, j);
        if (t.homes.length < 20) continue;
        houses.push(...t.homes);
        trees.push(...t.trees);
        n++;
      }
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
    const across = (2 * (b.width + b.depth)) / Math.PI;
    add(b.wallColor, across * b.wallHeight, light(0) / flat);
    add(b.roofColor, (across * b.roofRise) / 1.5, light(0.9) / flat);
  }
  for (const t of trees) add(LEAF[t.kind], 0.5 * t.crownWidth * crownLength(t), (light(0.6) + light(-0.6)) / 2 / flat);
  if (!area) return { r: 0, g: 0, b: 0, cover: 0 };
  sum.multiplyScalar(1 / area);
  return { r: sum.r, g: sum.g, b: sum.b, cover: area / (n * TILE * TILE) };
}
