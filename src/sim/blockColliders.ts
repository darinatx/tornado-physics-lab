/**
 * Typed buildings (Spec 22) as the rigid-body worlds see them: a static collider per standing wall
 * bay (with holes where its glass or door is gone), roof cell (a gable's on its slope, with the end
 * truss), floor cell, parapet bay and wall between shops, and a spire or a mobile home's piers.
 * Parts only ever go, so a change removes or replaces just the colliders of what changed; a mobile
 * home that slides takes its own along, and one that rolls leaves none.
 * A framed building (v1.11) has hundreds of bays, few of them near anything: one collider per floor, and
 * one per run of whole bays along a face.
 */
import RAPIER from "./rapier";
import { BLOCK_TYPES } from "../config/blockTypes";
import { bayOpening, CROSS_PLANE, FLOOR_PLANE, FLOOR_T, PARAPET_PLANE, ROOF_PLANE, SPIRE_PLANE } from "../core/blocks/contact";
import { createBlocks } from "../core/blocks/damage";
import { bayCenter, blockToWorld } from "../core/blocks/layout";
import { cornersOf, facesOf, heapTop, isRound, roofOn, roundPlanes, wallTop } from "../core/blocks/round";
import { BAY, CELL, noParapet } from "../core/blocks/types";
import type { BlockBuilding, BlockSpec } from "../core/blocks/types";
import { faceTangent } from "../core/damage/layout";
import { mixedTownPlan } from "./mixedTown";
import type { HandTownId } from "./mixedTown";
import { FIXED_GROUPS } from "./townColliders";

/** What a rigid-body engine needs to know of a typed building: what is gone. */
export interface BlockTownState {
  index: number;
  bay: Uint8Array;
  cell: Uint8Array;
  cross: Uint8Array;
  spire: boolean;
  /** A mobile home off its piers, and rolled over (s; −1: no). */
  shift: { x: number; z: number } | null;
  rolledAt: number;
  /** The side a bin's wall caved in on (−1: none). */
  dent: number;
}

export const blockTownState = (index: number, b: BlockBuilding): BlockTownState => ({ index, bay: b.bayState.slice(), cell: b.cellState.slice(), cross: b.crossDown.slice(), spire: b.spireDown, shift: b.shift && { ...b.shift }, rolledAt: b.rolledAt, dent: b.dent });

/** An engine's own copies of the typed buildings (never the sim's objects), as built. */
export const blockCopies = (blocks: readonly BlockBuilding[]): BlockBuilding[] =>
  blocks.map((b) => ({ ...b, bayState: new Uint8Array(b.bays.length), cellState: new Uint8Array(b.cells.length), crossDown: new Uint8Array(b.crossWalls.length), spireDown: false, shift: null, rolledAt: -1, dent: -1, rev: 0 }));

export function applyBlockState(b: BlockBuilding, st: BlockTownState): void {
  b.bayState.set(st.bay);
  b.cellState.set(st.cell);
  b.crossDown.set(st.cross);
  b.spireDown = st.spire;
  b.shift = st.shift && { ...st.shift };
  b.rolledAt = st.rolledAt;
  b.dent = st.dent;
  b.rev++;
}

/** A generated town's typed buildings, for a worker to rebuild. */
export const townBlocks = (seed: number, town: HandTownId = "houses"): BlockBuilding[] => (town === "mixed" ? createBlocks(mixedTownPlan(seed).blocks) : []);

/** A worker's typed buildings: an explicit layout's own (the lab), or the town's. */
export const workerBlocks = (m: { seed: number; houses?: readonly unknown[]; blocks?: readonly BlockSpec[]; town?: HandTownId }): BlockBuilding[] =>
  m.houses ? createBlocks(m.blocks ?? []) : townBlocks(m.seed, m.town);

const FRICTION = 0.6;
/** Roof thickness (m); its top is the roof's surface. */
const ROOF_T = 0.2;
/** A bin's or silo's wall once it is open (m): inward from its face. */
const ROUND_T = 0.3;
/** The bits that change a bay's shape. */
const SHAPE = BAY.wall | BAY.glass | BAY.door | BAY.parapet;

export class BlockColliders {
  /** Everything standing, in a fixed order. */
  colliders: RAPIER.Collider[] = [];
  private readonly bay: RAPIER.Collider[][];
  private readonly cell: (RAPIER.Collider | null)[];
  private readonly cross: (RAPIER.Collider | null)[];
  private readonly bayHad: Int16Array;
  private readonly framed: boolean;
  /** A gable's end trusses, by the roof cell each goes with. */
  private readonly gable = new Map<number, RAPIER.Collider>();
  /** A mobile home's piers and floor. */
  private base: RAPIER.Collider | null = null;
  private spire: RAPIER.Collider | null = null;
  /** A bin's or silo's own, and its planes they were made from. */
  private round: RAPIER.Collider[] = [];
  private roundOf: unknown = null;
  /** Where the building stood when they were last placed. */
  private at: { x: number; z: number };

  constructor(
    private readonly world: RAPIER.World,
    readonly b: BlockBuilding,
    private readonly made: (c: RAPIER.Collider, plane: number) => void,
    private readonly gone: (cs: readonly RAPIER.Collider[]) => void,
    /** How far its lowest walls reach into the ground (m): a thin strip sliding flat on the ground slips under walls that end there (Spec 10 v0.26). */
    private readonly footing = 0,
  ) {
    this.bay = b.bays.map(() => []);
    this.cell = b.cells.map(() => null);
    this.cross = b.crossWalls.map(() => null);
    this.bayHad = new Int16Array(b.bays.length).fill(-1);
    this.framed = BLOCK_TYPES[b.type].family === "framed";
    const lids = this.framed ? b.nx * b.nz : b.cells.length;
    this.at = { x: b.shift?.x ?? 0, z: b.shift?.z ?? 0 };
    // A mobile home that has rolled: nothing of it stands.
    if (b.rolledAt >= 0) return;
    if (isRound(b)) {
      this.sync();
      return;
    }
    // A framed building's floors never go: one each, in the place of their first cell's.
    for (let c = lids; c < b.cells.length; c += lids) this.cell[c] = this.box(0, b.cells[c]!.y - FLOOR_T / 2, 0, b.width / 2, FLOOR_T / 2, b.depth / 2, 0, FLOOR_PLANE);
    for (let c = 0; c < lids; c++) {
      const w = b.cells[c]!;
      const hx = b.width / b.nx / 2;
      const hz = b.depth / b.nz / 2;
      if (w.story) {
        if (!(b.cellState[c]! & CELL.roof)) this.cell[c] = this.box(w.x, w.y - FLOOR_T / 2, w.z, hx, FLOOR_T / 2, hz, 0, FLOOR_PLANE);
        continue;
      }
      if (b.rise > 0) this.slope(c, hx, hz);
      else if (!(b.cellState[c]! & (CELL.roof | CELL.deck))) this.cell[c] = this.box(w.x, b.height - ROOF_T / 2, w.z, hx, ROOF_T / 2, hz, 0, ROOF_PLANE);
    }
    const T = BLOCK_TYPES[b.type];
    const t = T.wallThickness / 2;
    const h = b.storyHeight / 2;
    b.crossWalls.forEach((w, i) => {
      if (!b.crossDown[i]) this.cross[i] = this.box(w.x, w.y0 + h, 0, t, h, b.depth / 2, 0, CROSS_PLANE + i);
    });
    if (b.floorY > 0 && !T.onRoof) this.base = this.box(0, (b.floorY - footing) / 2, 0, b.width / 2, (b.floorY + footing) / 2, b.depth / 2, 0, FLOOR_PLANE);
    if (T.spire && !b.spireDown) {
      const s = T.spire.width / 2;
      this.spire = this.hull([[-s, b.height, -s], [s, b.height, -s], [s, b.height, s], [-s, b.height, s], [0, b.height + T.spire.height, 0]], SPIRE_PLANE);
    }
    this.sync();
  }

  /** A gable's roof cell on its slope, and at an end the half of the truss it carries. */
  private slope(c: number, hx: number, hz: number): void {
    const b = this.b;
    const w = b.cells[c]!;
    const up = b.rise / (b.depth / 2);
    const long = Math.hypot(1, up);
    const side = w.z > 0 ? 1 : -1;
    if (!(b.cellState[c]! & (CELL.roof | CELL.deck))) {
      // Its top face is the roof's surface.
      const y = b.height + b.rise / 2 - (ROOF_T / 2) / long;
      const z = w.z - (side * (ROOF_T / 2) * up) / long;
      this.cell[c] = this.box(w.x, y, z, hx, ROOF_T / 2, hz * long, 0, ROOF_PLANE + (side > 0 ? 0 : 1), side * Math.atan(up));
    }
    if (!(b.cellState[c]! & CELL.roof))
      for (const end of [-1, 1]) {
        if (w.ix !== (end < 0 ? 0 : b.nx - 1)) continue;
        const x1 = (end * b.width) / 2;
        const x0 = x1 - end * BLOCK_TYPES[b.type].wallThickness;
        const pts: [number, number, number][] = [];
        for (const x of [x0, x1]) pts.push([x, b.height, 0], [x, b.height, (side * b.depth) / 2], [x, b.height + b.rise, 0]);
        // (A two-cell-long roof has an end at both of its cells; a one-cell one, two on the same.)
        this.gable.set(c * 2 + (end > 0 ? 1 : 0), this.hull(pts, end > 0 ? 0 : 2));
      }
  }

  private hull(points: readonly [number, number, number][], plane: number): RAPIER.Collider {
    const o = blockToWorld(this.b, 0, 0, 0);
    const p = new Float32Array(points.flatMap(([x, y, z]) => {
      const w = blockToWorld(this.b, x, y, z);
      return [w.x - o.x, w.y, w.z - o.z];
    }));
    const c = this.world.createCollider(RAPIER.ColliderDesc.convexHull(p)!.setTranslation(o.x, 0, o.z).setFriction(FRICTION).setCollisionGroups(FIXED_GROUPS));
    this.made(c, plane);
    return c;
  }

  /** `turn`: about the vertical, `tilt`: about its own X first. */
  private box(lx: number, ly: number, lz: number, hx: number, hy: number, hz: number, turn: number, plane: number, tilt = 0): RAPIER.Collider {
    const p = blockToWorld(this.b, lx, ly, lz);
    const a = (this.b.yaw + turn) / 2;
    const s = Math.sin(tilt / 2);
    const k = Math.cos(tilt / 2);
    const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(p.x, p.y, p.z).setRotation({ x: Math.cos(a) * s, y: Math.sin(a) * k, z: -Math.sin(a) * s, w: Math.cos(a) * k }).setFriction(FRICTION).setCollisionGroups(FIXED_GROUPS));
    this.made(c, plane);
    return c;
  }

  /** How far the building has slid since its colliders were last placed (m); null: it hasn't, or nothing of it stands. */
  behind(): { x: number; z: number } | null {
    const { shift, rolledAt } = this.b;
    const by = { x: (shift?.x ?? 0) - this.at.x, z: (shift?.z ?? 0) - this.at.z };
    return rolledAt >= 0 || (by.x === 0 && by.z === 0) ? null : by;
  }

  /** Bring the colliders up to the building's state now. */
  sync(): void {
    const b = this.b;
    if (b.rolledAt >= 0) return this.dispose();
    if (isRound(b)) return this.syncRound();
    const T = BLOCK_TYPES[b.type];
    const t = T.wallThickness / 2;
    const out: RAPIER.Collider[] = [];
    const dx = (b.shift?.x ?? 0) - this.at.x;
    const dz = (b.shift?.z ?? 0) - this.at.z;
    if (dx !== 0 || dz !== 0) {
      this.at = { x: b.shift?.x ?? 0, z: b.shift?.z ?? 0 };
      for (const c of this.colliders) {
        const p = c.translation();
        c.setTranslation({ x: p.x + dx, y: p.y, z: p.z + dz });
      }
    }
    const changed = (i: number) => (b.bayState[i]! & SHAPE) !== this.bayHad[i];
    /** Bay `i`'s own, over it and the `run − 1` whole ones after it. */
    const build = (i: number, run = 1) => {
      const st = b.bayState[i]! & SHAPE;
      const w = b.bays[i]!;
      const list = this.bay[i]!;
      if (st & BAY.wall) return;
      const d = faceTangent(w.face);
      const turn = Math.atan2(-d.z, d.x);
      const part = (u0: number, u1: number, y0: number, y1: number, plane: number = w.face) => {
        if (u1 - u0 < 0.02 || y1 - y0 < 0.02) return;
        if (y0 <= 0) y0 = -this.footing;
        const c = bayCenter(b, { face: w.face, u: w.u + (u0 + u1) / 2 }, 0);
        list.push(this.box(c.x, (y0 + y1) / 2, c.z, (u1 - u0) / 2, (y1 - y0) / 2, t, turn, plane));
      };
      const L = w.len / 2;
      if (run > 1) {
        part(-L, L + (run - 1) * w.len, w.y0, w.y0 + b.storyHeight);
        if (T.parapet > 0 && !w.story) {
          const bare = (k: number) => noParapet(b.bays[i + k]!, 0);
          for (let k = 0, n = 1; k < run; k += n, n = 1) {
            if (bare(k)) continue;
            while (k + n < run && !bare(k + n)) n++;
            part(-L + k * w.len, L + (k + n - 1) * w.len, b.height, b.height + T.parapet, PARAPET_PLANE + w.face);
          }
        }
        return;
      }
      const o = st & (BAY.glass | BAY.door) ? bayOpening(b, i) : null;
      const y0 = w.y0;
      const y1 = y0 + b.storyHeight;
      if (o) {
        const [u0, u1] = [o.u - o.half, o.u + o.half];
        part(-L, u0, y0, y1);
        part(u1, L, y0, y1);
        part(u0, u1, y0, o.y0);
        part(u0, u1, o.y1, y1);
      } else part(-L, L, y0, y1);
      if (T.parapet > 0 && !noParapet(w, st) && (!w.story || !this.framed)) part(-L, L, b.height, b.height + T.parapet, PARAPET_PLANE + w.face);
    };
    const clear = (i: number) => {
      this.bayHad[i] = b.bayState[i]! & SHAPE;
      out.push(...this.bay[i]!);
      this.bay[i] = [];
    };
    if (this.framed) {
      // A story's face at a time: runs of whole bays as one.
      for (let i = 0; i < b.bays.length; ) {
        const { face } = b.bays[i]!;
        const end = i + (face % 2 ? b.nx : b.nz);
        let any = false;
        for (let k = i; k < end; k++) any ||= changed(k);
        if (any) {
          for (let k = i; k < end; k++) clear(k);
          for (let k = i; k < end; ) {
            let run = 0;
            while (k + run < end && !this.bayHad[k + run]) run++;
            build(k, Math.max(1, run));
            k += Math.max(1, run);
          }
        }
        i = end;
      }
    } else
      for (let i = 0; i < b.bays.length; i++)
        if (changed(i)) {
          clear(i);
          build(i);
        }
    for (let c = 0; c < b.cells.length; c++)
      if (this.cell[c] && b.cellState[c]! & (b.cells[c]!.story ? CELL.roof : CELL.roof | CELL.deck)) {
        out.push(this.cell[c]!);
        this.cell[c] = null;
      }
    for (let i = 0; i < b.crossWalls.length; i++)
      if (this.cross[i] && b.crossDown[i]) {
        out.push(this.cross[i]!);
        this.cross[i] = null;
      }
    for (const [k, c] of this.gable)
      if (b.cellState[k >> 1]! & CELL.roof) {
        out.push(c);
        this.gable.delete(k);
      }
    if (this.spire && b.spireDown) {
      out.push(this.spire);
      this.spire = null;
    }
    if (out.length) this.gone(out);
    this.colliders = [...this.bay.flat(), ...this.cell.filter((c) => c !== null), ...this.cross.filter((c) => c !== null), ...this.gable.values()];
    if (this.base) this.colliders.push(this.base);
    if (this.spire) this.colliders.push(this.spire);
  }

  /** A bin or silo: one hull while its roof is on; open, its wall side by side and what lies in it. */
  private syncRound(): void {
    const b = this.b;
    const planes = roundPlanes(b);
    if (planes === this.roundOf) return;
    this.roundOf = planes;
    const old = this.round;
    this.round = [];
    const deep = (y: number) => (y <= 1e-6 ? -this.footing : y);
    const add = (list: readonly number[], plane: number) => this.round.push(this.hull(Array.from({ length: list.length / 3 }, (_, i) => [list[3 * i]!, deep(list[3 * i + 1]!), list[3 * i + 2]!] as [number, number, number]), plane));
    const faces = facesOf(planes);
    if (roofOn(b)) add(cornersOf(faces), 0);
    else if (wallTop(b) > 0) {
      const heap = heapTop(b);
      for (const { plane, pts } of faces) {
        const { n } = planes[plane]!;
        // (Neither its foot nor its open top.)
        if (Math.abs(n.y) > 0.99) continue;
        add(cornersOf([{ plane, pts }, { plane, pts: pts.map((p) => ({ x: p.x - ROUND_T * n.x, y: p.y, z: p.z - ROUND_T * n.z })) }]), plane);
      }
      if (heap > 0) add(cornersOf(facesOf(planes.map((p) => (p.n.y === 1 ? { ...p, d: heap } : p)))), ROOF_PLANE);
    }
    if (old.length) this.gone(old);
    this.colliders = this.round;
  }

  dispose(): void {
    this.gone(this.colliders);
    this.colliders = [];
  }
}
