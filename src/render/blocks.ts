/**
 * Typed buildings (Spec 22, REND-34): every wall bay, pane, door, roof cell, parapet, sign band,
 * walkway, rooftop unit and frame is its own box, there or gone by that part's state. One
 * instanced mesh draws them all.
 */
import * as THREE from "three";
import { BLOCK_TYPES } from "../config/blockTypes";
import { DEBRIS_COLORS, DEBRIS_KINDS } from "../config/debris";
import { bayOpening } from "../core/blocks/contact";
import { blockColumns, blockToWorld } from "../core/blocks/layout";
import { BLOCK_WALL_COLOR, CANOPY_Y } from "../core/blocks/pieces";
import { equivalentHouseDod } from "../core/blocks/rating";
import { BAY, CELL } from "../core/blocks/types";
import type { BlockBuilding } from "../core/blocks/types";
import { faceTangent, LOCAL_NORMALS } from "../core/damage/layout";
import { DOD_COLORS, HOUSE_COLORS } from "./houses";
import type { Inst } from "./houses";

export const BLOCK_COLORS = {
  floor: 0xa7a49c,
  /** Light single-ply membrane, or a metal building's roof panels. */
  roof: { stripMall: 0xd8d6cf, bigBox: 0xe2e0da, warehouse: 0xdad8d2, metalBuilding: 0xb4bec4 },
  deck: DEBRIS_COLORS.metalSheet!,
  joist: DEBRIS_COLORS.joist!,
  frame: 0x8d2f25,
  column: 0xb9b6ad,
  door: 0xe6e2da,
  crossWall: DEBRIS_COLORS.block!,
  unit: DEBRIS_COLORS.rooftopUnit!,
  canopy: DEBRIS_COLORS.canopy!,
  /** Sign bands, one per building or shop. */
  trim: [0x7a3b34, 0x35566e, 0x4f6b4a, 0x8a6a35, 0x5c4a6b, 0x3f4449],
} as const;

/** Thicknesses (m) that only matter to the eye. */
const T = { floor: 0.03, roof: 0.2, pane: 0.06, trim: 0.06, trimHigh: 0.5, joist: [0.12, 0.45], purlin: [0.08, 0.2], girt: [0.06, 0.2], frame: 0.35, post: 0.12, column: 0.25 } as const;
/** Overlap of neighboring boxes (m). */
const SEAM = 0.02;
/** Joists (purlins) shown across an open roof cell, and girts across an open metal wall bay. */
const OPEN_JOISTS = 3;
const OPEN_GIRTS = 2;

/** Boxes a building can need at most (fixed by its layout). */
export function blockSlots(b: BlockBuilding): number {
  let n = 1; // floor
  for (const w of b.bays) n += (w.glass || w.door ? 5 : Math.max(1, b.frames.length ? OPEN_GIRTS : 0)) + 2 + (w.canopy ? 3 : 0);
  n += b.cells.length * OPEN_JOISTS + b.cells.filter((c) => c.hvac).length;
  return n + b.crossWalls.length + b.frames.length * 3 + blockColumns(b).length;
}

/** Pure: the boxes standing now. */
export function blockInstances(b: BlockBuilding, damageColors: boolean): Inst[] {
  const t = BLOCK_TYPES[b.type];
  const metal = t.family === "metal";
  const out: Inst[] = [];
  const dod = equivalentHouseDod(b.di, b.dod);
  const tint = damageColors && dod > 0 ? DOD_COLORS[dod]! : null;
  const wall = tint ?? BLOCK_WALL_COLOR[b.type];
  const q: Inst["q"] = [0, Math.sin(b.yaw / 2), 0, Math.cos(b.yaw / 2)];
  /** An axis-aligned box in the building's frame. */
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number) => {
    const p = blockToWorld(b, x, y, z);
    // A hair larger all round, so no daylight shows between neighbors.
    out.push({ p: [p.x, p.y, p.z], q, s: [sx + SEAM, sy + SEAM, sz + SEAM], color });
  };
  box(0, T.floor / 2, 0, b.width, T.floor, b.depth, BLOCK_COLORS.floor);

  /** Do the frames holding this bay's girts stand (an end wall's: the frame at that end)? */
  const frameUp = (bay: number) => {
    const face = b.bays[bay]!.face;
    if (face % 2 === 0) return !b.frameDown[face === 0 ? b.frames.length - 1 : 0];
    return b.frames.every((f, i) => !b.frameDown[i] || !f.bays.includes(bay));
  };
  b.bays.forEach((w, i) => {
    const st = b.bayState[i]!;
    const n = LOCAL_NORMALS[w.face]!;
    const tan = faceTangent(w.face);
    const half = w.face % 2 === 0 ? b.width / 2 : b.depth / 2;
    /** A box on this bay: `u` along the wall from the bay's middle, `off` outward from its face. */
    const on = (u: number, y: number, off: number, len: number, high: number, thick: number, color: number) => {
      const a = w.u + u;
      box(n.x * (half + off) + tan.x * a, y, n.z * (half + off) + tan.z * a, n.x ? thick : len, high, n.x ? len : thick, color);
    };
    const th = metal ? 0.08 : t.wallThickness;
    if (!(st & BAY.wall)) {
      const o = bayOpening(b, i);
      if (!o) on(0, b.height / 2, -th / 2, w.len, b.height, th, wall);
      else {
        const side = w.len / 2 - o.half;
        for (const s of [-1, 1]) on(s * (o.half + side / 2), b.height / 2, -th / 2, side, b.height, th, wall);
        on(0, (o.y1 + b.height) / 2, -th / 2, o.half * 2, b.height - o.y1, th, wall);
        if (o.y0 > 0) on(0, o.y0 / 2, -th / 2, o.half * 2, o.y0, th, wall);
        if (!(st & (w.glass ? BAY.glass : BAY.door))) on(0, (o.y0 + o.y1) / 2, -th / 2, o.half * 2, o.y1 - o.y0, T.pane, w.glass ? HOUSE_COLORS.glass : BLOCK_COLORS.door);
      }
    } else if (metal && frameUp(i)) for (let k = 1; k <= OPEN_GIRTS; k++) on(0, (k * b.height) / (OPEN_GIRTS + 1), -0.15, w.len, T.girt[1], T.girt[0], BLOCK_COLORS.joist);
    const top = b.height + t.parapet;
    if (t.parapet > 0 && !(st & BAY.parapet)) on(0, b.height + t.parapet / 2, -t.wallThickness / 2, w.len, t.parapet, t.wallThickness, wall);
    if (!(st & (BAY.trim | BAY.wall)) && !(t.parapet > 0 && st & BAY.parapet)) {
      const shop = BLOCK_COLORS.trim[(b.id + (t.shopBays ? w.room : 0)) % BLOCK_COLORS.trim.length]!;
      on(0, top - T.trimHigh / 2, T.trim / 2, w.len, T.trimHigh, T.trim, shop);
    }
    if (w.canopy && !(st & BAY.canopy)) {
      on(0, CANOPY_Y, t.canopy / 2, w.len, 0.2, t.canopy, BLOCK_COLORS.canopy);
      for (const s of [-1, 1]) on(s * (w.len / 2 - T.post), CANOPY_Y / 2, t.canopy - T.post, T.post, CANOPY_Y, T.post, BLOCK_COLORS.canopy);
    }
  });

  const cw = b.width / b.nx;
  const cd = b.depth / b.nz;
  b.cells.forEach((c, i) => {
    const st = b.cellState[i]!;
    if (st & CELL.roof) return;
    if (st & CELL.deck) {
      // Open to the joists (metal buildings: purlins along the building over the frames).
      for (let k = 0; k < OPEN_JOISTS; k++) {
        const f = (k + 0.5) / OPEN_JOISTS - 0.5;
        if (metal) box(c.x, b.height - T.purlin[1] / 2, c.z + f * cd, cw, T.purlin[1], T.purlin[0], BLOCK_COLORS.joist);
        else box(c.x + f * cw, b.height - T.joist[1] / 2, c.z, T.joist[0], T.joist[1], cd, BLOCK_COLORS.joist);
      }
    } else {
      const bare = !metal && (st & CELL.cover) !== 0;
      box(c.x, b.height - T.roof / 2, c.z, cw, T.roof, cd, bare ? BLOCK_COLORS.deck : tint ?? BLOCK_COLORS.roof[b.type]);
    }
    if (c.hvac && !(st & CELL.hvac)) {
      const d = DEBRIS_KINDS.rooftopUnit.dims;
      box(c.x, b.height + d[2] / 2, c.z, d[0], d[2], d[1], BLOCK_COLORS.unit);
    }
  });
  b.crossWalls.forEach((w, i) => {
    if (!b.crossDown[i]) box(w.x, (b.height - T.roof) / 2, 0, t.wallThickness, b.height - T.roof, b.depth - 2 * t.wallThickness, BLOCK_COLORS.crossWall);
  });
  for (const c of blockColumns(b)) {
    if (c.cells.every((k) => b.cellState[k]! & CELL.roof)) continue;
    // One on the edge of the plan stands just inside the wall there.
    const inside = (v: number, half: number) => Math.max(-half, Math.min(half, v));
    const h = b.height - T.roof;
    box(inside(c.x, b.width / 2 - T.column - t.wallThickness), h / 2, inside(c.z, b.depth / 2 - T.column - t.wallThickness), T.column, h, T.column, BLOCK_COLORS.column);
  }
  b.frames.forEach((f, i) => {
    if (b.frameDown[i]) return;
    const h = b.height - T.roof - T.purlin[1];
    const x = f.x - Math.sign(f.x) * (Math.abs(f.x) > b.width / 2 - 0.01 ? T.frame : 0);
    for (const s of [-1, 1]) box(x, h / 2, s * (b.depth / 2 - T.frame), T.frame * 0.6, h, T.frame, BLOCK_COLORS.frame);
    box(x, h - T.frame / 2, 0, T.frame * 0.6, T.frame, b.depth - T.frame * 2, BLOCK_COLORS.frame);
  });
  return out;
}

export interface BlockLayer {
  readonly group: THREE.Group;
  /** Redraw buildings whose damage changed (or all after a reset or a color change). */
  sync(blocks: readonly BlockBuilding[], damageColors: boolean): void;
}

export function createBlockLayer(): BlockLayer {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshLambertMaterial();
  let mesh: THREE.InstancedMesh | null = null;
  let offsets: number[] = [];
  let revs: number[] = [];
  let last: readonly BlockBuilding[] | null = null;
  let lastColors: boolean | null = null;
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const color = new THREE.Color();
  return {
    group,
    sync(blocks, damageColors) {
      const fresh = blocks !== last;
      if (fresh) {
        if (mesh) {
          group.remove(mesh);
          mesh.dispose();
          mesh = null;
        }
        offsets = [0];
        for (const b of blocks) offsets.push(offsets[offsets.length - 1]! + blockSlots(b));
        const n = offsets[blocks.length]!;
        if (n > 0) {
          mesh = new THREE.InstancedMesh(box, material, n);
          mesh.frustumCulled = false;
          mesh.setColorAt(0, color.setHex(0xffffff));
          group.add(mesh);
        }
        revs = blocks.map(() => -1);
      }
      const all = fresh || damageColors !== lastColors;
      last = blocks;
      lastColors = damageColors;
      if (!mesh) return;
      let any = false;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i]!;
        if (!all && revs[i] === b.rev) continue;
        revs[i] = b.rev;
        any = true;
        const list = blockInstances(b, damageColors);
        for (let j = 0, k = offsets[i]!; k < offsets[i + 1]!; j++, k++) {
          const inst = list[j];
          if (!inst) {
            mesh.setMatrixAt(k, zero);
            continue;
          }
          mesh.setMatrixAt(k, m.compose(pos.set(...inst.p), q.set(...inst.q), scl.set(...inst.s)));
          mesh.setColorAt(k, color.setHex(inst.color));
        }
      }
      if (any) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    },
  };
}
