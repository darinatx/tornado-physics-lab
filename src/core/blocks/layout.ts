/**
 * Layout of a typed building's block (Spec 22): wall bays, roof cells, rooms, cross walls and
 * frames. Local frame as Spec 03: X along the front, Z front to back, faces 0:+X, 1:+Z, 2:−X,
 * 3:−Z (the front). Bays line up with the roof cells behind them.
 */
import { BLOCK_SAMPLE_SPACING, BLOCK_TYPES } from "../../config/blockTypes";
import type { BlockType, BlockTypeId } from "../../config/blockTypes";
import type { ConstructionClass } from "../../config/buildings";
import { faceTangent, LOCAL_NORMALS } from "../damage/layout";
import type { Vec3 } from "../math/vec";
import { BAY, CELL } from "./types";
import type { BlockBuilding, BlockSpec, CrossWall, Frame, RoofCell, WallBay } from "./types";

/** A random building of a type at (x, z): plan within the type's range, own random stream. */
export function randomBlockSpec(type: BlockTypeId, id: number, rng: () => number, x = 0, z = 0, yaw = 0, cls: ConstructionClass = "standard"): BlockSpec {
  const t = BLOCK_TYPES[type];
  const between = (r: readonly [number, number]) => r[0] + rng() * (r[1] - r[0]);
  return { id, type, x, z, yaw, width: between(t.width), depth: between(t.depth), cls, seed: Math.floor(rng() * 0x100000000) };
}

/** Bays along each plan axis. */
export function bayCounts(spec: Pick<BlockSpec, "type" | "width" | "depth">): { nx: number; nz: number } {
  const bay = BLOCK_TYPES[spec.type].bay;
  return { nx: Math.max(2, Math.round(spec.width / bay)), nz: Math.max(2, Math.round(spec.depth / bay)) };
}

export function blockToWorld(b: Pick<BlockSpec, "x" | "z" | "yaw">, lx: number, ly: number, lz: number): Vec3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: b.x + lx * c + lz * s, y: ly, z: b.z - lx * s + lz * c };
}

export function worldToBlock(b: Pick<BlockSpec, "x" | "z" | "yaw">, x: number, y: number, z: number): Vec3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const dx = x - b.x;
  const dz = z - b.z;
  return { x: dx * c - dz * s, y, z: dx * s + dz * c };
}

/** Local center of a wall bay at height y. */
export function bayCenter(b: Pick<BlockSpec, "width" | "depth">, w: Pick<WallBay, "face" | "u">, y: number): Vec3 {
  const n = LOCAL_NORMALS[w.face]!;
  const t = faceTangent(w.face);
  const half = w.face % 2 === 0 ? b.width / 2 : b.depth / 2;
  return { x: n.x * half + t.x * w.u, y, z: n.z * half + t.z * w.u };
}

export interface BlockLayout {
  nx: number;
  nz: number;
  bays: WallBay[];
  cells: RoofCell[];
  crossWalls: CrossWall[];
  frames: Frame[];
  rooms: number;
  /** Local sample points (x, z). */
  samples: { x: number; z: number }[];
}

/** Is bay k of n on this face an overhead-door bay? */
function hasDoor(t: BlockType, face: number, k: number, n: number): boolean {
  const d = t.doors;
  if (!d || d.face !== face) return false;
  if (d.every) return k % d.every === 1 % d.every;
  // `count` doors spread evenly along the face
  for (let i = 0; i < d.count!; i++) if (k === Math.floor(((i + 0.5) * n) / d.count!)) return true;
  return false;
}

export function layoutBlock(spec: BlockSpec, rng: () => number): BlockLayout {
  const t = BLOCK_TYPES[spec.type];
  const { nx, nz } = bayCounts(spec);
  const dx = spec.width / nx;
  const dz = spec.depth / nz;

  // Rooms: shops of 1–2 bays, or the whole block.
  const roomOfCol: number[] = [];
  const crossAt: number[] = []; // a cross wall stands on the left of these columns
  let rooms = 1;
  if (t.shopBays) {
    rooms = 0;
    for (let col = 0; col < nx; ) {
      const n = Math.min(nx - col, t.shopBays[0] + Math.floor(rng() * (t.shopBays[1] - t.shopBays[0] + 1)));
      if (col > 0) crossAt.push(col);
      for (let i = 0; i < n; i++) roomOfCol.push(rooms);
      rooms++;
      col += n;
    }
  } else for (let col = 0; col < nx; col++) roomOfCol.push(0);

  // Wind samples: a grid no coarser than BLOCK_SAMPLE_SPACING; each part takes the nearest.
  const mx = Math.ceil(spec.width / BLOCK_SAMPLE_SPACING);
  const mz = Math.ceil(spec.depth / BLOCK_SAMPLE_SPACING);
  const samples: { x: number; z: number }[] = [];
  for (let j = 0; j < mz; j++) for (let i = 0; i < mx; i++) samples.push({ x: ((i + 0.5) / mx - 0.5) * spec.width, z: ((j + 0.5) / mz - 0.5) * spec.depth });
  const cellIndex = (v: number, size: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((v / size + 0.5) * n)));
  const nearest = (x: number, z: number) => cellIndex(z, spec.depth, mz) * mx + cellIndex(x, spec.width, mx);

  // Rooftop units: one per shop, or spread over the roof by area.
  const units = new Set<number>();
  if (t.hvacPer === "shop") {
    for (let r = 0; r < rooms; r++) {
      const cols = roomOfCol.flatMap((q, col) => (q === r ? [col] : []));
      units.add(Math.floor(rng() * nz) * nx + cols[Math.floor(rng() * cols.length)]!);
    }
  } else if (t.hvacPer > 0) {
    const n = Math.min(nx * nz, Math.max(1, Math.round((spec.width * spec.depth) / t.hvacPer)));
    while (units.size < n) units.add(Math.floor(rng() * nx * nz));
  }

  const bays: WallBay[] = [];
  const h = t.height;
  const firstOf = [0, nz, nz + nx, 2 * nz + nx];
  const countOf = [nz, nx, nz, nx];
  for (let face = 0; face < 4; face++) {
    const n = countOf[face]!;
    const len = face % 2 === 0 ? dz : dx;
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5 - n / 2) * len;
      // Tangents run +z on face 0, −x on 1, −z on 2, +x on 3.
      const ix = face === 0 ? nx - 1 : face === 2 ? 0 : face === 3 ? k : nx - 1 - k;
      const iz = face === 1 ? nz - 1 : face === 3 ? 0 : face === 0 ? k : nz - 1 - k;
      const door = hasDoor(t, face, k, n);
      const glass = !door && face === 3 && t.glassEvery > 0 && k % t.glassEvery === (t.glassEvery > 1 ? 1 : 0);
      const braces: number[] = [];
      if (len / 2 <= h) {
        if (k === 0) braces.push(firstOf[(face + 3) % 4]! + countOf[(face + 3) % 4]! - 1);
        if (k === n - 1) braces.push(firstOf[(face + 1) % 4]!);
        if (face % 2 === 1)
          crossAt.forEach((col, i) => {
            if (ix === col || ix === col - 1) braces.push(-1 - i);
          });
      }
      const c = bayCenter(spec, { face, u }, 0);
      const area = len * h;
      bays.push({
        face,
        u,
        len,
        cell: iz * nx + ix,
        room: roomOfCol[ix]!,
        bearing: t.bearing.includes(face),
        glass,
        door,
        canopy: t.canopy > 0 && face === 3,
        braces,
        end: k === 0 || k === n - 1,
        glassArea: glass ? Math.min(t.glass.width, len * 0.8) * t.glass.height : 0,
        doorArea: door ? t.door.width * t.door.height : 0,
        area,
        sample: nearest(c.x, c.z),
      });
    }
  }

  const cells: RoofCell[] = [];
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const c = iz * nx + ix;
      const sides = Number(ix === 0) + Number(ix === nx - 1) + Number(iz === 0) + Number(iz === nz - 1);
      const x = (ix + 0.5 - nx / 2) * dx;
      const z = (iz + 0.5 - nz / 2) * dz;
      const neighbors: number[] = [];
      if (ix > 0) neighbors.push(c - 1);
      if (ix < nx - 1) neighbors.push(c + 1);
      if (iz > 0) neighbors.push(c - nx);
      if (iz < nz - 1) neighbors.push(c + nx);
      cells.push({
        ix,
        iz,
        x,
        z,
        zone: sides >= 2 ? 0 : sides === 1 ? 1 : 2,
        room: roomOfCol[ix]!,
        neighbors,
        bearsOn: bays.flatMap((w, i) => (w.bearing && w.cell === c ? [i] : [])),
        hvac: units.has(c),
        hvacMass: units.has(c) ? t.hvacMass[0] + rng() * (t.hvacMass[1] - t.hvacMass[0]) : 0,
        sample: nearest(x, z),
      });
    }

  const crossWalls = crossAt.map((col) => {
    const x = (col - nx / 2) * dx;
    return { x, left: col - 1, right: col, sample: nearest(x, 0) };
  });

  // Metal buildings: a frame on every bay line, carrying the half bays beside it.
  const frames: Frame[] = [];
  if (t.family === "metal")
    for (let f = 0; f <= nx; f++) {
      const cols = [f - 1, f].filter((c) => c >= 0 && c < nx);
      const x = (f - nx / 2) * dx;
      frames.push({
        x,
        cols,
        bays: bays.flatMap((w, i) => (w.face % 2 === 1 && cols.includes(cells[w.cell]!.ix) ? [i] : [])),
        sample: nearest(x, 0),
      });
    }

  return { nx, nz, bays, cells, crossWalls, frames, rooms, samples };
}

/** Plan rectangle of a roof cell (local, m). */
export function cellRect(b: Pick<BlockBuilding, "width" | "depth" | "nx" | "nz">, c: Pick<RoofCell, "x" | "z">): { x0: number; x1: number; z0: number; z1: number } {
  const hx = b.width / b.nx / 2;
  const hz = b.depth / b.nz / 2;
  return { x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz };
}

/** The columns under a roof (Spec 22 v1.3): one at every corner of its cells that isn't on a
 *  bearing wall, with the cells it carries. It stands while any of them does. */
export function blockColumns(b: Pick<BlockBuilding, "type" | "width" | "depth" | "nx" | "nz">): { x: number; z: number; cells: number[] }[] {
  const t = BLOCK_TYPES[b.type];
  if (!t.columns) return [];
  const out: { x: number; z: number; cells: number[] }[] = [];
  const on = (face: number) => t.bearing.includes(face);
  for (let j = on(3) ? 1 : 0; j <= (on(1) ? b.nz - 1 : b.nz); j++)
    for (let i = on(2) ? 1 : 0; i <= (on(0) ? b.nx - 1 : b.nx); i++) {
      const cells: number[] = [];
      for (const iz of [j - 1, j]) for (const ix of [i - 1, i]) if (iz >= 0 && iz < b.nz && ix >= 0 && ix < b.nx) cells.push(iz * b.nx + ix);
      out.push({ x: (i / b.nx - 0.5) * b.width, z: (j / b.nz - 0.5) * b.depth, cells });
    }
  return out;
}

/**
 * The patches of standing roof the walls no longer hold (Spec 22 v1.3): cells joined edge to edge
 * are one flat plate, which needs standing walls attached on three wall lines or more, both ways
 * among them (the walls between shops run front to back). A metal building's frames hold its own.
 */
export function unbracedRoof(b: Pick<BlockBuilding, "frames" | "nx" | "bays" | "cells" | "crossWalls" | "bayState" | "cellState" | "crossDown">): number[] {
  if (b.frames.length) return [];
  const patchOf = new Int16Array(b.cells.length).fill(-1);
  const patches: number[][] = [];
  for (let c = 0; c < b.cells.length; c++) {
    if (patchOf[c]! >= 0 || b.cellState[c]! & CELL.roof) continue;
    const patch = [c];
    patchOf[c] = patches.length;
    for (let k = 0; k < patch.length; k++)
      for (const m of b.cells[patch[k]!]!.neighbors)
        if (patchOf[m]! < 0 && !(b.cellState[m]! & CELL.roof)) {
          patchOf[m] = patches.length;
          patch.push(m);
        }
    patches.push(patch);
  }
  /** Per patch: the wall lines along the length and across it that still hold it. */
  const along = patches.map(() => new Set<number>());
  const across = patches.map(() => new Set<number>());
  b.bays.forEach((w, i) => {
    const p = patchOf[w.cell]!;
    if (p >= 0 && !(b.bayState[i]! & BAY.wall)) (w.face % 2 ? along : across)[p]!.add(w.face);
  });
  b.crossWalls.forEach((w, i) => {
    if (b.crossDown[i]) return;
    for (let c = 0; c < b.cells.length; c++) if (patchOf[c]! >= 0 && (b.cells[c]!.ix === w.left || b.cells[c]!.ix === w.right)) across[patchOf[c]!]!.add(4 + i);
  });
  return patches.flatMap((patch, p) => (along[p]!.size && across[p]!.size && along[p]!.size + across[p]!.size >= 3 ? [] : patch));
}
