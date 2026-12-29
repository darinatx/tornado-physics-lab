/**
 * Flying-debris layer (Spec 06 v1.4, REND-09): one instanced unit box per piece.
 */
import * as THREE from "three";
import { ALOFT, BLOCK_BODY_KINDS, COMPONENT_KINDS, SETTLED_COPIES_MAX, TREE_BODY_KINDS } from "../config/debris";
import { FAR_SHAPES, SETTLED_BLOCKS } from "../config/render";
import type { Piece } from "../core/debris/piece";
import { flatBox } from "./farShapes";
import type { Eye } from "./farShapes";
import { layerOf } from "./pieceView";
import type { DrawnPiece } from "./pieceView";
import { ChangedSlots, markSlots } from "./uploads";

export interface DebrisInstance {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  /** Unit-box scale: length (local X), thickness (local Y), width (local Z). */
  scale: [number, number, number];
  color: number;
}

/**
 * Pure mapping from a piece to its instance transform. `enlarge` draws pieces bigger than
 * life for visibility at a distance (display only; physics always uses real sizes).
 */
export function debrisInstance(p: Pick<Piece, "def" | "kind" | "pos" | "q" | "resting" | "color">, enlargeSmall = 1): DebrisInstance {
  const [L, W, T] = p.def.dims;
  // Full-size components (wall panels, roof sections…) are never enlarged.
  const enlarge = COMPONENT_KINDS.has(p.kind) ? 1 : enlargeSmall;
  // Physics already keeps the piece's lowest corner on the ground; an enlarged resting piece
  // is raised by its extra drawn thickness so it doesn't sink in.
  const y = p.pos.y + (p.resting ? ((enlarge - 1) * T) / 2 : 0);
  return {
    position: [p.pos.x, y, p.pos.z],
    quaternion: [...p.q],
    scale: [L * enlarge, T * enlarge, W * enlarge],
    color: p.color,
  };
}

/** The matrix of `debrisInstance`, as three.js composes it, written straight into a buffer: some thousand pieces a draw (REND-46). */
function writeInstance(M: Float32Array, o: number, p: Pick<Piece, "def" | "kind" | "pos" | "q" | "resting">, enlargeSmall: number): void {
  const { dims } = p.def;
  const enlarge = enlargeSmall === 1 || COMPONENT_KINDS.has(p.kind) ? 1 : enlargeSmall;
  // (One constant each: taking them out of lists took most of the time here.)
  const sx = dims[0] * enlarge;
  const sy = dims[2] * enlarge;
  const sz = dims[1] * enlarge;
  const { pos, q } = p;
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const xx = 2 * x * x;
  const xy = 2 * x * y;
  const xz = 2 * x * z;
  const yy = 2 * y * y;
  const yz = 2 * y * z;
  const zz = 2 * z * z;
  const wx = 2 * w * x;
  const wy = 2 * w * y;
  const wz = 2 * w * z;
  M[o] = (1 - (yy + zz)) * sx;
  M[o + 1] = (xy + wz) * sx;
  M[o + 2] = (xz - wy) * sx;
  M[o + 3] = 0;
  M[o + 4] = (xy - wz) * sy;
  M[o + 5] = (1 - (xx + zz)) * sy;
  M[o + 6] = (yz + wx) * sy;
  M[o + 7] = 0;
  M[o + 8] = (xz + wy) * sz;
  M[o + 9] = (yz - wx) * sz;
  M[o + 10] = (1 - (xx + yy)) * sz;
  M[o + 11] = 0;
  M[o + 12] = pos.x;
  M[o + 13] = pos.y + (p.resting ? ((enlarge - 1) * dims[2]) / 2 : 0);
  M[o + 14] = pos.z;
  M[o + 15] = 1;
}

export interface DebrisLayer {
  readonly mesh: THREE.InstancedMesh;
  sync(pieces: readonly DrawnPiece[], enlarge: number): void;
}

/** How many copies a settled piece is drawn as: more for pieces standing for many real objects. */
export function settledCopies(p: Piece): number {
  return Math.max(1, Math.min(SETTLED_COPIES_MAX, Math.round(Math.log2(1 + p.represents))));
}

/** Deterministic jitter for copy k of a piece (m and rad). */
function copyJitter(p: Piece, k: number): { dx: number; dz: number; yaw: number } {
  if (k === 0) return { dx: 0, dz: 0, yaw: 0 };
  const h = Math.sin(p.id * 12.9898 + k * 78.233) * 43758.5453;
  const r = (h - Math.floor(h)) * 2.5;
  const a = ((p.id * 2.399963 + k * 1.7) % (2 * Math.PI));
  return { dx: r * Math.cos(a), dz: r * Math.sin(a), yaw: a };
}

/**
 * The permanent debris field (Spec 04 v1.4), drawn with multiplicity. What came to rest is appended to the open block of the square it lies in: a small
 * buffer each, because the graphics card is given a copy of a whole buffer whenever a part of it changes while a picture is still being drawn from it.
 * A block out of view isn't drawn, and one far off without the edges of thin pieces (REND-55). Pieces the sim has dropped from the front of its list, to
 * make room, stay where they lie. After a reset or a size change everything is written afresh.
 */
export interface SettledLayer {
  readonly group: THREE.Group;
  /** The blocks in use, the oldest first. */
  readonly blocks: readonly THREE.InstancedMesh[];
  /** `hidden`: the numbers since the start of the pieces hidden so far, in the order they were. */
  sync(settled: readonly Piece[], enlarge: number, dropped: number, hidden: readonly number[], eye?: Eye | null): void;
}

/** A block: its mesh, the box round what is in it, the square it belongs to (`thin`: of pieces that lose their edges from afar), and for each piece in
 *  it the number since the start and the first instance (−1: hidden since). */
interface SettledBlock {
  mesh: THREE.InstancedMesh;
  box: THREE.Box3;
  key: string;
  thin: boolean;
  ids: number[];
  slots: number[];
}

/** `capacity`: instances there is room for at most; then the oldest block goes. `size`: a block's. */
export function createSettledLayer(capacity: number = SETTLED_BLOCKS.most, size: number = SETTLED_BLOCKS.size): SettledLayer {
  const group = new THREE.Group();
  const shape = new THREE.BoxGeometry(1, 1, 1);
  const flat = flatBox(shape);
  const material = new THREE.MeshLambertMaterial();
  const m = new THREE.Matrix4();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const yq = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  let blocks: SettledBlock[] = [];
  /** Each square's blocks, the oldest first; the last has room. */
  const squares = new Map<string, SettledBlock[]>();
  /** Pieces written so far. */
  let written = 0;
  /** Of the hidden ones, those looked at. */
  let looked = 0;
  let last = { list: null as readonly Piece[] | null, enlarge: -1 };
  const squareOf = (p: Piece, thin: boolean) => `${Math.floor(p.pos.x / SETTLED_BLOCKS.cell)} ${Math.floor(p.pos.z / SETTLED_BLOCKS.cell)} ${thin}`;

  function open(key: string, thin: boolean): SettledBlock {
    const old = (blocks.length + 1) * size > capacity ? blocks.shift() : undefined;
    if (old && squares.get(old.key)!.shift() && !squares.get(old.key)!.length) squares.delete(old.key);
    const mesh = old?.mesh ?? new THREE.InstancedMesh(shape, material, size);
    if (!old) {
      mesh.setColorAt(0, color.setHex(0xffffff));
      mesh.boundingSphere = new THREE.Sphere();
      group.add(mesh);
    }
    mesh.count = 0;
    const b = { mesh, box: new THREE.Box3().makeEmpty(), key, thin, ids: [], slots: [] };
    blocks.push(b);
    const square = squares.get(key);
    if (square) square.push(b);
    else squares.set(key, [b]);
    return b;
  }
  function clear(): void {
    for (const { mesh } of blocks) {
      group.remove(mesh);
      mesh.dispose();
    }
    blocks = [];
    squares.clear();
  }
  /** REND-33: a piece hidden since (swept rubble, one a shifting house moved) shrinks to nothing where it is drawn. */
  function shrink(settled: readonly Piece[], dropped: number, hidden: readonly number[]): void {
    const runs = new Map<SettledBlock, ChangedSlots>();
    for (; looked < hidden.length; looked++) {
      const n = hidden[looked]!;
      const p = settled[n - dropped];
      if (!p) continue;
      for (const thin of [true, false])
        for (const b of squares.get(squareOf(p, thin)) ?? []) {
          const { ids, slots, mesh } = b;
          if (!ids.length || n < ids[0]! || n > ids.at(-1)!) continue;
          // (A block's numbers go up.)
          let [k, end] = [0, ids.length];
          while (k < end) {
            const mid = (k + end) >> 1;
            if (ids[mid]! < n) k = mid + 1;
            else end = mid;
          }
          if (ids[k] !== n || slots[k]! < 0) continue;
          const copies = settledCopies(p);
          for (let c = 0; c < copies; c++) mesh.setMatrixAt(slots[k]! + c, zero);
          let run = runs.get(b);
          if (!run) runs.set(b, (run = new ChangedSlots()));
          run.add(slots[k]!, copies);
          slots[k] = -1;
        }
    }
    for (const [b, run] of runs) run.mark(b.mesh.instanceMatrix);
  }

  return {
    group,
    get blocks() {
      return blocks.map((b) => b.mesh);
    },
    sync(settled, enlarge, dropped, hidden, eye = null) {
      const total = dropped + settled.length;
      if (settled !== last.list || enlarge !== last.enlarge || total < written) {
        clear();
        written = dropped;
      } else shrink(settled, dropped, hidden);
      looked = hidden.length;
      const fresh = new Map<SettledBlock, number>();
      // (More dropped than were ever drawn: on from the first there is.)
      for (written = Math.max(written, dropped); written < total; written++) {
        const p = settled[written - dropped]!;
        // Fallen trees and tops are drawn by the tree layer (Spec 15), a rolled mobile home and a spire by the buildings' (Spec 22).
        if (p.hidden || TREE_BODY_KINDS.has(p.kind) || BLOCK_BODY_KINDS.has(p.kind)) continue;
        const copies = settledCopies(p);
        const d = debrisInstance(p, enlarge);
        const thin = d.scale[1] <= SETTLED_BLOCKS.flat;
        const key = squareOf(p, thin);
        let b = squares.get(key)?.at(-1);
        if (!b || b.mesh.count + copies > size) b = open(key, thin);
        const { mesh, box } = b;
        if (!fresh.has(b)) fresh.set(b, mesh.count);
        b.ids.push(written);
        b.slots.push(mesh.count);
        const reach = Math.hypot(...d.scale) / 2;
        for (let k = 0; k < copies; k++) {
          const j = copyJitter(p, k);
          pos.set(d.position[0] + j.dx, d.position[1], d.position[2] + j.dz);
          q.set(...d.quaternion);
          if (k > 0) q.premultiply(yq.setFromAxisAngle(up, j.yaw));
          mesh.setMatrixAt(mesh.count, m.compose(pos, q, scl.set(...d.scale)));
          mesh.setColorAt(mesh.count, color.setHex(d.color));
          mesh.count++;
          box.expandByPoint(scl.copy(pos).addScalar(reach)).expandByPoint(scl.copy(pos).addScalar(-reach));
        }
      }
      // Only what was written goes to the graphics card.
      for (const [{ mesh, box }, from] of fresh) {
        box.getBoundingSphere(mesh.boundingSphere!);
        for (const a of [mesh.instanceMatrix, mesh.instanceColor!]) markSlots(a, from, mesh.count - from);
      }
      const from = eye ? (eye.far * SETTLED_BLOCKS.flat) / FAR_SHAPES.size : Infinity;
      for (const { mesh, box, thin } of blocks) mesh.geometry = thin && eye && box.distanceToPoint(scl.set(eye.x, eye.y, eye.z)) > from ? flat : shape;
      last = { list: settled, enlarge };
    },
  };
}

export function createDebrisLayer(capacity: number, skip?: (p: DrawnPiece) => boolean): DebrisLayer {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const color = new THREE.Color();
  mesh.setColorAt(0, color.setHex(0xffffff));
  /** The color each slot was given last (REND-38: colors are sent only when one changed). */
  const colors = new Int32Array(capacity).fill(-1);
  /** What each slot was written for (REND-40: a piece that hasn't moved since isn't written again). */
  const moves = new Float64Array(capacity).fill(-1);
  const lying = new Uint8Array(capacity);
  const defs: (Piece["def"] | undefined)[] = [];
  let size = 0;
  const changed = new ChangedSlots();

  return {
    mesh,
    sync(pieces, enlarge) {
      let n = 0;
      let recolored = 0;
      for (let i = 0; i < pieces.length && n < capacity; i++) {
        const p = pieces[i]!;
        // (Not those other layers draw, as above.)
        if (layerOf(p) !== "debris" || skip?.(p)) continue;
        if (p.moves !== undefined && size === enlarge && moves[n] === p.moves && lying[n] === +p.resting && defs[n] === p.def && colors[n] === p.color) {
          n++;
          continue;
        }
        moves[n] = p.moves ?? -1;
        lying[n] = +p.resting;
        defs[n] = p.def;
        changed.add(n);
        writeInstance(mesh.instanceMatrix.array as Float32Array, 16 * n, p, enlarge);
        n++;
        if (colors[n - 1] === p.color) continue;
        colors[n - 1] = p.color;
        mesh.setColorAt(n - 1, color.setHex(p.color));
        recolored = n;
      }
      mesh.count = n;
      size = enlarge;
      changed.mark(mesh.instanceMatrix);
      markSlots(mesh.instanceColor!, 0, recolored);
    },
  };
}

export interface AloftLayer {
  readonly mesh: THREE.InstancedMesh;
  /** Times the instances were rewritten (tests). */
  readonly writes: number;
  /** Draw the aloft pool (Spec 06 v1.31, REND-21) at the drawn moment `t`: rewritten only when its `version` (the sim's aloft
   *  step) or the enlargement changes. */
  sync(pieces: readonly Piece[], version: number, enlarge: number, t?: number): void;
  /** Per frame: the drawn moment (REND-40). */
  update(t: number): void;
  /** Where instance i's middle is drawn (m; tests). */
  centreAt(i: number): [number, number, number];
}

/** Debris aloft (Spec 04 v3.0): a second flying-debris layer, rewritten 10 times a second. In between every piece goes on from
 *  where it was drawn to its new place over the pool's step, in the vertex shader (REND-40, as REND-32's puffs). */
export function createAloftLayer(capacity: number): AloftLayer {
  // Paper and insulation are drawn as puffs (Spec 06 v1.33, REND-32: lightPuffs.ts).
  const boxed = (p: Pick<Piece, "light" | "kind">) => !p.light && !TREE_BODY_KINDS.has(p.kind) && !BLOCK_BODY_KINDS.has(p.kind);
  const layer = createDebrisLayer(capacity, (p) => !!p.light);
  const { mesh } = layer;
  /** From an instance's new place back to where it was drawn (m), and how much of that is left. */
  const back = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.geometry.setAttribute("aBack", back);
  const uBack = { value: 0 };
  const mat = mesh.material as THREE.MeshLambertMaterial;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBack = uBack;
    // (In the piece's own axes, before its instance matrix: that also scales it, so undo both. Its columns are at right angles.)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aBack;\nuniform float uBack;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 c0 = instanceMatrix[0].xyz, c1 = instanceMatrix[1].xyz, c2 = instanceMatrix[2].xyz;
        transformed += uBack * vec3(dot(aBack, c0) / dot(c0, c0), dot(aBack, c1) / dot(c1, c1), dot(aBack, c2) / dot(c2, c2));`);
  };
  mat.customProgramCacheKey = () => "aloft";
  let version = -1;
  let scale = -1;
  let writes = 0;
  /** Piece → where it is drawn when the pool steps. */
  let places = new Map<number, [number, number, number]>();
  let index: number[] = [];
  let tSync = 0;
  let span: number = ALOFT.stepS;
  let lastT = -Infinity;
  const note = (t: number) => {
    if (t < lastT) {
      // A restart: what was drawn is gone.
      version = -1;
      index = [];
    }
    lastT = t;
    uBack.value = 1 - Math.min(1, Math.max(0, (t - tSync) / span));
  };
  const B = back.array as Float32Array;
  const M = mesh.instanceMatrix.array as Float32Array;
  const centreAt = (i: number): [number, number, number] => [0, 1, 2].map((a) => M[16 * i + 12 + a]! + uBack.value * B[3 * i + a]!) as [number, number, number];
  return {
    mesh,
    get writes() {
      return writes;
    },
    centreAt,
    sync(pieces, v, enlarge, t = 0) {
      note(t);
      if (v === version && enlarge === scale) return;
      places = new Map(index.map((id, i) => [id, centreAt(i)]));
      if (version >= 0 && v !== version) span = Math.min(1, Math.max(ALOFT.stepS, t - tSync));
      version = v;
      scale = enlarge;
      writes++;
      tSync = t;
      uBack.value = 1;
      layer.sync(pieces, enlarge);
      index = [];
      for (const p of pieces) {
        const i = index.length;
        if (i >= capacity) break;
        if (!boxed(p)) continue;
        const was = places.get(p.id);
        for (let a = 0; a < 3; a++) B[3 * i + a] = was ? was[a]! - M[16 * i + 12 + a]! : 0;
        index.push(p.id);
      }
      markSlots(back, 0, index.length);
    },
    update: note,
  };
}
