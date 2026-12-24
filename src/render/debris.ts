/**
 * Flying-debris layer (Spec 06 v1.4, REND-09): one instanced unit box per piece.
 */
import * as THREE from "three";
import { BLOCK_BODY_KINDS, COMPONENT_KINDS, SETTLED_COPIES_MAX, TREE_BODY_KINDS } from "../config/debris";
import type { Piece } from "../core/debris/piece";
import { markSlots } from "./uploads";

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
export function debrisInstance(p: Piece, enlargeSmall = 1): DebrisInstance {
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

export interface DebrisLayer {
  readonly mesh: THREE.InstancedMesh;
  sync(pieces: readonly Piece[], enlarge: number): void;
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
 * The permanent debris field (Spec 04 v1.4): append-only, drawn with multiplicity. Rewrites
 * everything after a reset, a sweep (hidden rubble), an overflow shift or a size change.
 */
export interface SettledLayer {
  readonly mesh: THREE.InstancedMesh;
  sync(settled: readonly Piece[], enlarge: number, dropped: number, version: number): void;
}

export function createSettledLayer(capacity: number): SettledLayer {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const m = new THREE.Matrix4();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const yq = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  mesh.setColorAt(0, color.setHex(0xffffff));
  let writtenPieces = 0;
  let cursor = 0;
  /** Each written piece's first instance and how many it has (0: none drawn). */
  let slotOf = new Int32Array(1024);
  let copiesOf = new Uint8Array(1024);
  let last = { list: null as readonly Piece[] | null, enlarge: -1, dropped: -1, version: -1 };

  return {
    mesh,
    sync(settled, enlarge, dropped, version) {
      const full = settled !== last.list || enlarge !== last.enlarge || dropped !== last.dropped || settled.length < writtenPieces;
      if (full) {
        writtenPieces = 0;
        cursor = 0;
      }
      // REND-33: a piece hidden since (swept rubble, one a shifting house moved) shrinks to
      // nothing where it is drawn
      let lo = Infinity;
      let hi = -1;
      if (!full && version !== last.version) {
        for (let i = 0; i < writtenPieces; i++) {
          const n = copiesOf[i]!;
          if (n === 0 || !settled[i]!.hidden) continue;
          const k = slotOf[i]!;
          for (let c = 0; c < n; c++) mesh.setMatrixAt(k + c, zero);
          copiesOf[i] = 0;
          lo = Math.min(lo, k);
          hi = Math.max(hi, k + n);
        }
      }
      if (slotOf.length < settled.length) {
        const grow = Math.max(settled.length, 2 * slotOf.length);
        const s = new Int32Array(grow);
        s.set(slotOf);
        const c = new Uint8Array(grow);
        c.set(copiesOf);
        slotOf = s;
        copiesOf = c;
      }
      const start = cursor;
      for (let i = writtenPieces; i < settled.length; i++) {
        const p = settled[i]!;
        slotOf[i] = cursor;
        copiesOf[i] = 0;
        // Fallen trees and tops are drawn by the tree layer (Spec 15), a rolled mobile home and a
        // spire by the buildings' (Spec 22).
        if (cursor >= capacity || p.hidden || TREE_BODY_KINDS.has(p.kind) || BLOCK_BODY_KINDS.has(p.kind)) continue;
        const d = debrisInstance(p, enlarge);
        for (let k = 0; k < settledCopies(p) && cursor < capacity; k++) {
          const j = copyJitter(p, k);
          pos.set(d.position[0] + j.dx, d.position[1], d.position[2] + j.dz);
          q.set(...d.quaternion);
          if (k > 0) q.premultiply(yq.setFromAxisAngle(up, j.yaw));
          scl.set(...d.scale);
          mesh.setMatrixAt(cursor, m.compose(pos, q, scl));
          mesh.setColorAt(cursor, color.setHex(d.color));
          cursor++;
          copiesOf[i] = copiesOf[i]! + 1;
        }
      }
      writtenPieces = settled.length;
      // Upload only what was written (the buffers hold `capacity` instances). The renderer clears
      // the ranges once it uploads them; a change before that adds its own.
      const M = mesh.instanceMatrix;
      const C = mesh.instanceColor;
      if (full) {
        M.clearUpdateRanges();
        C?.clearUpdateRanges();
      }
      if (hi >= 0) {
        M.addUpdateRange(lo * 16, (hi - lo) * 16);
        M.needsUpdate = true;
      }
      if (cursor !== start || full) {
        mesh.count = cursor;
        for (const a of [M, C]) {
          if (!a) continue;
          a.addUpdateRange(start * a.itemSize, (cursor - start) * a.itemSize);
          a.needsUpdate = true;
        }
      }
      last = { list: settled, enlarge, dropped, version };
    },
  };
}

export function createDebrisLayer(capacity: number, skip?: (p: Piece) => boolean): DebrisLayer {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  mesh.setColorAt(0, color.setHex(0xffffff));
  /** The color each slot was given last (REND-38: colors are sent only when one changed). */
  const colors = new Int32Array(capacity).fill(-1);

  return {
    mesh,
    sync(pieces, enlarge) {
      let n = 0;
      let recolored = 0;
      for (let i = 0; i < pieces.length && n < capacity; i++) {
        const p = pieces[i]!;
        // (Not those other layers draw, as above.)
        if (TREE_BODY_KINDS.has(p.kind) || BLOCK_BODY_KINDS.has(p.kind)) continue;
        if (skip?.(p)) continue;
        const d = debrisInstance(p, enlarge);
        pos.set(...d.position);
        q.set(...d.quaternion);
        scl.set(...d.scale);
        mesh.setMatrixAt(n, m.compose(pos, q, scl));
        n++;
        if (colors[n - 1] === d.color) continue;
        colors[n - 1] = d.color;
        mesh.setColorAt(n - 1, color.setHex(d.color));
        recolored = n;
      }
      mesh.count = n;
      markSlots(mesh.instanceMatrix, 0, n);
      markSlots(mesh.instanceColor!, 0, recolored);
    },
  };
}

export interface AloftLayer {
  readonly mesh: THREE.InstancedMesh;
  /** Times the instances were rewritten (tests). */
  readonly writes: number;
  /** Draw the aloft pool (Spec 06 v1.31, REND-21): rewritten only when its `version` (the sim's
   *  aloft step) or the enlargement changes. */
  sync(pieces: readonly Piece[], version: number, enlarge: number): void;
}

/** Debris aloft (Spec 04 v3.0): a second flying-debris layer, rewritten 10 times a second. */
export function createAloftLayer(capacity: number): AloftLayer {
  // Paper and insulation are drawn as puffs (Spec 06 v1.33, REND-32: lightPuffs.ts).
  const layer = createDebrisLayer(capacity, (p) => !!p.light);
  let version = -1;
  let scale = -1;
  let writes = 0;
  return {
    mesh: layer.mesh,
    get writes() {
      return writes;
    },
    sync(pieces, v, enlarge) {
      if (v === version && enlarge === scale) return;
      version = v;
      scale = enlarge;
      writes++;
      layer.sync(pieces, enlarge);
    },
  };
}

