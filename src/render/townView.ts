/**
 * A generated town as far as one can see (Spec 24, Slice C; REND-50): near tiles as the storm's own things are drawn, far ones as simple shapes, a
 * block of them in one piece, and only those in view. Tiles come ready from threads of their own (tileSource.ts); here they go to the graphics
 * card and are shown.
 */
import * as THREE from "three";
import { LAYOUT } from "../config/buildings";
import { TOWN_VIEW } from "../config/render";
import { TILE } from "../config/towns";
import { VEHICLES } from "../config/vehicles";
import type { VehicleKind } from "../config/vehicles";
import { createHouse } from "../core/damage/building";
import { makePole } from "../core/poles/load";
import { makeTree } from "../core/trees/tree";
import { randomHouseSpec } from "../sim/city";
import { PoleStand } from "../sim/poles";
import { TreeStand } from "../sim/trees";
import { VehicleYard } from "../sim/vehicles";
import type { Eye } from "./farShapes";
import { createHouseLayer } from "./houses";
import { createPoleLayer } from "./poles";
import { CELLS, FULL, NEAR, NOT, READY, runsOf, SIMPLE, TileField } from "./tileField";
import type { Block, Tile } from "./tileField";
import { blockMiddle, BOX_SIZE, CROWN_SIZE } from "./tilePack";
import type { BlockPack, FullPack, PartPack, TownHead } from "./tilePack";
import type { TileSource } from "./tileSource";
import { TownRoads } from "./townRoads";
import { createTreeLayer, LEAF } from "./trees";
import type { SendTexels } from "./uploads";
import { createVehicleLayer } from "./vehicles";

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
  m.customProgramCacheKey = () => (trees ? "town-trees" : "town-boxes");
  return m;
}

/** The layers' shapes and materials, by their meshes' names: from one of everything. */
function prototypes(): Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }> {
  const rng = () => 0.5;
  const houses = createHouseLayer();
  houses.sync([createHouse(randomHouseSpec(0, rng), rng)], false);
  const trees = createTreeLayer();
  trees.sync(new TreeStand([makeTree(0, 0, 0, "hardwood", "lot", rng), makeTree(1, 40, 0, "pine", "lot", rng)]), 0, false);
  const poles = createPoleLayer();
  poles.sync(new PoleStand([makePole({ id: 0, line: 0, k: 0, x: 0, z: 0, cls: 5, way: [1, 0, 0, 0] }, rng)]), 0, false, 1080);
  const cars = createVehicleLayer();
  const kinds = Object.keys(VEHICLES) as VehicleKind[];
  cars.sync(new VehicleYard(kinds.map((kind, id) => ({ id, kind, place: "curb", x: 0, z: 0, y: 0, yaw: 0, color: 0, grip: 0 })), null), { x: 1e6, y: 0, z: 1e6 }, false);
  return new Map([houses, trees, poles, cars].flatMap((l) => (l.group.children as THREE.Mesh[]).map((o) => [o.name, { geometry: o.geometry, material: o.material as THREE.Material }] as const)));
}

export interface TownViewStats {
  tiles: number;
  /** Blocks and tiles in full there are, and how many are still wanted or on their way. */
  blocks: number;
  full: number;
  waiting: number;
  drawn: number;
  drawnFull: number;
  /** Numbers on the graphics card (bytes), the roads' texture left out. */
  bytes: number;
}
export interface TownView {
  readonly group: THREE.Group;
  readonly head: TownHead;
  readonly roads: TownRoads;
  /** Before each picture: ask for what it needs, take what is ready, and show it. `height`: the picture's (pixels). `live`: tiles the sim's layers draw. */
  update(camera: THREE.PerspectiveCamera, eye: Eye, height: number, live?: (i: number, j: number) => boolean): void;
  /** Is everything in view there? */
  readonly complete: boolean;
  /** After a lost graphics context: all of it comes again. */
  restored(): void;
  stats(): TownViewStats;
  dispose(): void;
}

/** Instances' numbers of one kind, and where each cell's begin. */
interface Run {
  from: Uint32Array;
}
interface Drawn<T extends Run> {
  group: THREE.Group;
  /** The meshes that draw from each cell on. */
  at: Map<number, { mesh: THREE.Mesh; of: T }[]>;
}

export function createTownView(source: TileSource, head: TownHead, send: SendTexels): TownView {
  const group = new THREE.Group();
  const grid = { x0: head.x0, z0: head.z0, n: head.n };
  const field = new TileField(grid);
  const roads = new TownRoads(grid, send);
  const kinds = prototypes();
  const shapes = { boxes: houseShape(), trees: crownShape() };
  const looks = { boxes: simpleMaterial(false), trees: simpleMaterial(true) };
  const around = new THREE.Sphere(new THREE.Vector3(), (TILE * Math.SQRT2) / 2);
  const B = TOWN_VIEW.block;
  /** A tile's bounds about its block's middle. */
  const aroundSlot = Array.from({ length: B * B }, (_, k) => new THREE.Sphere(new THREE.Vector3(((k % B) - (B - 1) / 2) * TILE, 0, (Math.floor(k / B) - (B - 1) / 2) * TILE), around.radius));

  interface Simple extends Run {
    buffer: THREE.InstancedInterleavedBuffer;
    size: number;
    shape: THREE.BufferGeometry;
    look: THREE.Material;
    names: string[];
  }
  interface Piece extends Drawn<Simple> {
    parts: Simple[];
    pack: BlockPack;
  }
  const pieces = new Map<Block, Piece>();
  interface Part extends Run {
    of: PartPack;
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    /** The shape for cells close by, if it has one. */
    near: THREE.BufferGeometry | null;
    matrices: THREE.InstancedInterleavedBuffer | null;
    colors: THREE.InstancedInterleavedBuffer | null;
    more: { name: string; buffer: THREE.InstancedInterleavedBuffer }[];
  }
  interface Whole extends Drawn<Part> {
    /** The parts with a shape of their own close by, drawn there and farther off: the same numbers in other meshes. */
    close: Drawn<Part>["at"];
    off: Drawn<Part>["at"];
    parts: Part[];
    bytes: number;
  }
  const wholes = new Map<Tile, Whole>();
  /** Reach and height of each tile whose block is there. */
  const metas = new Map<Tile, { over: number[]; top: number }>();
  let bytes = 0;
  let complete = false;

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

  function takeBlock(p: BlockPack): void {
    const b = field.blockAt(p.bi, p.bj);
    if (!b || b.simple === READY) return;
    b.simple = READY;
    const parts: Simple[] = [
      { buffer: new THREE.InstancedInterleavedBuffer(p.boxes, BOX_SIZE), size: BOX_SIZE, from: p.boxesFrom, shape: shapes.boxes, look: looks.boxes, names: ["aBox", "aBox2"] },
      { buffer: new THREE.InstancedInterleavedBuffer(p.crowns, CROWN_SIZE), size: CROWN_SIZE, from: p.crownsFrom, shape: shapes.trees, look: looks.trees, names: ["aTree"] },
    ];
    pieces.set(b, { group: put(blockMiddle(grid, p.bi, p.bj)), at: new Map(), parts, pack: p });
    bytes += p.boxes.byteLength + p.crowns.byteLength;
    for (const m of p.tiles) {
      const t = field.tileAt(m.i, m.j);
      if (t) metas.set(t, m);
      roads.put(m.i, m.j, m.roads);
      // (On the graphics card now.)
      m.roads.texels = new Float32Array(0);
    }
  }
  /** The meshes that draw a block's simple shapes from this cell on. */
  function simpleFrom(p: Piece, cell: number): { mesh: THREE.Mesh; of: Simple }[] {
    return p.parts.map((of) => {
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = of.shape.index;
      Object.assign(geo.attributes, of.shape.attributes);
      of.names.forEach((n, i) => {
        const a = new THREE.InterleavedBufferAttribute(of.buffer, 4, of.from[cell]! * of.size + 4 * i);
        // (Whole numbers stay whole on their way to the shader.)
        (a as unknown as { gpuType: number }).gpuType = THREE.IntType;
        geo.setAttribute(n, a);
      });
      return { mesh: add(p.group, new THREE.Mesh(geo, of.look), aroundSlot[Math.floor(cell / CELLS)]!), of };
    });
  }

  /** The numbers go to the graphics card, and not to be kept here. */
  function gone(this: THREE.InterleavedBuffer): void {
    (this as { array: unknown }).array = null;
  }
  function takeFull(p: FullPack): void {
    const t = field.tileAt(p.i, p.j);
    if (!t || t.full !== 1) return;
    t.full = READY;
    let size = 0;
    const own = (data: Float32Array, n: number) => {
      size += data.byteLength;
      const a = new THREE.InstancedInterleavedBuffer(data, n);
      // (Left out of three.js's types.)
      (a as unknown as { onUpload(f: () => void): void }).onUpload(gone);
      return a;
    };
    const parts = p.parts.map((of): Part => {
      const kind = kinds.get(of.name)!;
      return {
        of,
        from: of.from,
        geometry: kind.geometry,
        material: kind.material,
        near: of.name.endsWith("-far") ? (kinds.get(of.name.replace("-far", "-near"))?.geometry ?? null) : null,
        matrices: of.matrices && own(of.matrices, 16),
        colors: of.colors && own(of.colors, 3),
        more: of.more.map((m) => ({ name: m.name, buffer: own(m.data, m.size) })),
      };
    });
    // (The numbers are the buffers' now.)
    for (const of of p.parts) {
      of.matrices = of.colors = null;
      of.more = [];
    }
    wholes.set(t, { group: put({ x: grid.x0 + (t.i + 0.5) * TILE, z: grid.z0 + (t.j + 0.5) * TILE }), at: new Map(), close: new Map(), off: new Map(), parts, bytes: size });
    bytes += size;
  }
  /** The meshes that draw these parts of a tile in full from this cell on. */
  function fullFrom(o: Whole, parts: Part[], cell: number, near: boolean): { mesh: THREE.Mesh; of: Part }[] {
    return parts.map((p) => {
      const from = (b: THREE.InstancedInterleavedBuffer) => new THREE.InterleavedBufferAttribute(b, b.stride, p.from[cell]! * b.stride);
      const shape = near ? p.near! : p.geometry;
      // (A geometry of its own, though its shape is shared: else every tile's draw would bind all buffers anew.)
      const geo = p.matrices ? new THREE.BufferGeometry() : new THREE.InstancedBufferGeometry();
      geo.index = shape.index;
      for (const [name, a] of Object.entries(shape.attributes)) if (!p.more.some((m) => m.name === name)) geo.setAttribute(name, a);
      for (const m of p.more) geo.setAttribute(m.name, from(m.buffer));
      if (!p.matrices) {
        // (The wires' shader takes places in the world, whatever group they are in.)
        return { mesh: add(o.group, new THREE.Mesh(geo, p.material), around), of: p };
      }
      const mesh = new THREE.InstancedMesh(geo, p.material, 0);
      mesh.instanceMatrix = from(p.matrices) as unknown as THREE.InstancedBufferAttribute;
      if (p.colors) mesh.instanceColor = from(p.colors) as unknown as THREE.InstancedBufferAttribute;
      return { mesh: add(o.group, mesh, around), of: p };
    });
  }

  /** Show these runs of cells, each a draw of every mesh that has something there. */
  function show<T extends Run>(at: Map<number, { mesh: THREE.Mesh; of: T }[]>, runs: [number, number][], make: (cell: number) => { mesh: THREE.Mesh; of: T }[]): void {
    for (const [a, b] of runs) {
      if (!at.has(a)) at.set(a, make(a));
      for (const { mesh, of } of at.get(a)!) {
        const n = of.from[b]! - of.from[a]!;
        if (mesh instanceof THREE.InstancedMesh) mesh.count = n;
        else (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
        mesh.visible = n > 0;
      }
    }
  }
  function hide(g: THREE.Group, any: boolean): void {
    g.visible = any;
    if (any) for (const c of g.children) c.visible = false;
  }

  /** Take a group away with its own buffers; what belongs to every tile stays. */
  function drop(g: THREE.Group): void {
    group.remove(g);
    for (const c of g.children as THREE.Mesh[]) {
      if (c instanceof THREE.InstancedMesh) c.dispose();
      c.geometry.index = null;
      for (const [name, a] of Object.entries(c.geometry.attributes)) if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) c.geometry.deleteAttribute(name);
      c.geometry.dispose();
    }
  }
  function dropFull(t: Tile): void {
    const o = wholes.get(t);
    if (!o) return;
    drop(o.group);
    bytes -= o.bytes;
    wholes.delete(t);
  }
  function dropBlock(b: Block): void {
    const p = pieces.get(b);
    if (!p) return;
    // (A piece never drawn has nothing on the graphics card.)
    drop(p.group);
    bytes -= p.pack.boxes.byteLength + p.pack.crowns.byteLength;
    for (const m of p.pack.tiles) roads.drop(m.i, m.j);
    pieces.delete(b);
  }
  function clear(): void {
    for (const t of [...wholes.keys()]) dropFull(t);
    for (const b of [...pieces.keys()]) dropBlock(b);
    metas.clear();
  }

  const frustum = new THREE.Frustum();
  const both = new THREE.Matrix4();
  const box = new THREE.Box3();
  const wireMaterial = kinds.get("wires")!.material as THREE.ShaderMaterial;
  return {
    group,
    head,
    roads,
    get complete() {
      return complete;
    },
    update(camera, eye, height, live) {
      camera.updateMatrixWorld();
      // What came since the last picture first: it may be in this one.
      for (let k = 0; k < TOWN_VIEW.take; k++) {
        const p = source.take();
        if (!p) break;
        if (p.kind === "block") takeBlock(p);
        else takeFull(p);
      }
      // (As far as the storm's own picture reaches; the tiles have their own limit.)
      frustum.setFromProjectionMatrix(both.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const out = field.update(
        eye,
        (x0, z0, x1, z1, tile, cell = CELLS) => {
          const m = metas.get(tile);
          const o = m ? m.over[cell]! : 20;
          box.min.set(x0 - o, 0, z0 - o);
          box.max.set(x1 + o, m ? m.top : 30, z1 + o);
          return frustum.intersectsBox(box);
        },
        live,
      );
      for (const b of out.blocks) dropBlock(b);
      for (const t of out.full) dropFull(t);
      for (const t of metas.keys()) if (field.tileAt(t.i, t.j) !== t) metas.delete(t);
      while (source.free) {
        const w = field.next();
        if (!w) break;
        source.ask(w.kind === "block" ? { kind: "block", bi: w.block.bi, bj: w.block.bj } : { kind: "full", i: w.tile.i, j: w.tile.j });
      }
      wireMaterial.uniforms.uHalfH!.value = height / 2;
      for (const [t, o] of wholes) {
        const all = runsOf([t], (d) => d >= FULL);
        hide(o.group, all.length > 0);
        if (!all.length) continue;
        const [same, two] = [o.parts.filter((p) => !p.near), o.parts.filter((p) => p.near)];
        show(o.at, all, (cell) => fullFrom(o, same, cell, false));
        if (!two.length) continue;
        show(o.close, runsOf([t], (d) => d === NEAR), (cell) => fullFrom(o, two, cell, true));
        show(o.off, runsOf([t], (d) => d === FULL), (cell) => fullFrom(o, two, cell, false));
      }
      for (const [b, p] of pieces) {
        const runs = runsOf(b.tiles, (d) => d === SIMPLE);
        hide(p.group, runs.length > 0);
        show(p.at, runs, (cell) => simpleFrom(p, cell));
      }
      complete = [...field.tiles.values()].every((t) => !t.seen || t.live || t.block.simple === READY);
    },
    stats() {
      let [drawn, drawnFull, waiting, full] = [0, 0, 0, 0];
      for (const t of field.tiles.values()) {
        if (t.draw.some((d) => d !== NOT)) drawn++;
        if (t.draw.some((d) => d >= FULL)) drawnFull++;
        if (t.full === READY) full++;
      }
      for (const b of field.blocks.values()) if (b.simple !== READY) waiting++;
      return { tiles: field.tiles.size, blocks: pieces.size, full, waiting, drawn, drawnFull, bytes };
    },
    restored() {
      clear();
      roads.forget();
      field.forget();
    },
    dispose() {
      clear();
      roads.dispose();
      source.dispose();
      group.removeFromParent();
    },
  };
}
