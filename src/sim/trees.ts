/**
 * Where the trees stand (Spec 15 §Placement): yards and street fronts on house lots, shelterbelts
 * and farmstead groves in the open country around town. Seeded on the trees' own stream, so the
 * houses' draws don't change.
 */
import { grown } from "../core/math/grow";
import { TERRAIN } from "../config/terrain";
import { LEAVES, TREES } from "../config/trees";
import { nextLeafWind } from "../core/trees/leaves";
import type { TreeKind, TreeSetting } from "../config/trees";
import type { Building, HouseSpec } from "../core/damage/types";
import { houseFeatures, lotOf, rngFor } from "../core/structure/features";
import { makeTree, treeThatFits, rootPlate } from "../core/trees/tree";
import {
  compliance,
  failBound,
  failWind,
  newTreeState,
  pressureZ,
  stepTree,
} from "../core/trees/load";
import type { TreeEvent, TreeState } from "../core/trees/load";
import { DAMAGE_RANGE_RMAX } from "../config/buildings";
import { WindRateBound } from "../core/wind/rateBound";
import { hotZoneWorld } from "../core/storm/surfaceSample";

/** How much wider than the hot zone its kept candidate list reaches (m; Spec 15 v1.10 §Cost): the
 *  zone moves with the storm (~0.5 m a damage step), so the list lasts many seconds. */
const HOT_PAD = 250;
import { windAt, windBeta } from "../core/wind/windField";
import type { TornadoState } from "../core/wind/types";
import type { Terrain } from "../core/terrain/roughness";
import type { TreeSpec } from "../core/trees/tree";
import { CITY, streetRowOf } from "./city";
import { createRng } from "./rng";
import { ViewChanges } from "./viewChanges";

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** Distance from (x, z) to a segment. */
function segDist(x: number, z: number, s: Seg): number {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const l2 = dx * dx + dz * dz;
  const t =
    l2 > 0
      ? Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / l2))
      : 0;
  return Math.hypot(x - (s.ax + t * dx), z - (s.az + t * dz));
}

/** Distance from (x, z) to an axis-aligned rectangle (0 inside). */
function rectDist(
  x: number,
  z: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): number {
  const dx = Math.max(x0 - x, 0, x - x1);
  const dz = Math.max(z0 - z, 0, z - z1);
  return Math.hypot(dx, dz);
}

/** A house's frame: local (lx, lz) ↔ world, as containsPoint reads it. */
function frameOf(b: Pick<Building, "x" | "z" | "yaw">) {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return {
    toWorld: (lx: number, lz: number) => ({
      x: b.x + lx * c + lz * s,
      z: b.z - lx * s + lz * c,
    }),
    toLocal: (x: number, z: number) => ({
      lx: (x - b.x) * c - (z - b.z) * s,
      lz: (x - b.x) * s + (z - b.z) * c,
    }),
  };
}

/** What a tree on a house's lot must keep clear of, in the house's frame (Spec 15). */
function lotRules(b: HouseSpec) {
  const f = houseFeatures(b);
  const lot = lotOf(b);
  const w = b.width / 2;
  const d = b.depth / 2;
  const fence: Seg[] = [];
  if (f.fence) {
    // The fence's run (Spec 14, level2.ts addFence): returns ahead of the back wall, the side lot
    // lines and the back (its exact posts don't matter at this clearance).
    const i = 0.15;
    const zr = d - 1;
    const xL = lot.x0 + i;
    const xR = lot.x1 - i;
    const zB = lot.z1 - i;
    fence.push(
      { ax: -w, az: zr, bx: xL, bz: zr },
      { ax: xL, az: zr, bx: xL, bz: zB },
      { ax: xL, az: zB, bx: xR, bz: zB },
      { ax: xR, az: zB, bx: xR, bz: zr },
      { ax: xR, az: zr, bx: w, bz: zr },
    );
  }
  const porch = f.porch;
  return {
    lot,
    /** Whether a trunk of diameter dbh and root plate rp can stand at (lx, lz). */
    ok(lx: number, lz: number, dbh: number, rp: number): boolean {
      const trunk = dbh / 2 + TREES.partClear;
      if (
        lx < lot.x0 + trunk ||
        lx > lot.x1 - trunk ||
        lz < lot.z0 + trunk ||
        lz > lot.z1 - trunk
      )
        return false;
      // The house (slab and walls): root plate plus the wall clearance.
      if (rectDist(lx, lz, -w, -d, w, d) < rp + TREES.wallClear) return false;
      // Porch (front, along the front wall), condenser pad (behind, near the +x corner).
      if (
        porch &&
        rectDist(
          lx,
          lz,
          -porch.width / 2 - 0.5,
          -d - porch.depth - 0.5,
          porch.width / 2 + 0.5,
          -d,
        ) < trunk
      )
        return false;
      if (f.condenser && rectDist(lx, lz, w - 2.2, d, w - 1.0, d + 1.6) < trunk)
        return false;
      for (const s of fence) if (segDist(lx, lz, s) < trunk) return false;
      return true;
    },
  };
}

/** Trunks near (x, z), for spacing: a hashed grid. */
class Spacing {
  private readonly cells = new Map<number, TreeSpec[]>();
  constructor(private readonly cell = 12) {}
  private key(i: number, j: number): number {
    return (i + 65536) * 131072 + (j + 65536);
  }
  add(t: TreeSpec): void {
    const k = this.key(
      Math.floor(t.x / this.cell),
      Math.floor(t.z / this.cell),
    );
    const l = this.cells.get(k);
    if (l) l.push(t);
    else this.cells.set(k, [t]);
  }
  /** Whether t keeps its spacing from every trunk already placed (crowns may touch). */
  clear(t: Pick<TreeSpec, "x" | "z" | "crownWidth">, min = 0): boolean {
    const i0 = Math.floor(t.x / this.cell);
    const j0 = Math.floor(t.z / this.cell);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++)
        for (const o of this.cells.get(this.key(i, j)) ?? []) {
          const need = Math.max(
            min,
            (TREES.crownSpacing * Math.max(o.crownWidth, t.crownWidth)) / 2,
          );
          if (Math.hypot(o.x - t.x, o.z - t.z) < need) return false;
        }
    return true;
  }
}

/** A string's hash (FNV-1a), for per-street draws. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const pickKind = (rng: () => number, share: number): TreeKind =>
  rng() < share ? "hardwood" : "pine";

/**
 * Trees on house lots (Spec 15): street trees along the front of half the street sides, then
 * 0–2 front-yard and 1–3 back-yard trees per lot, each clear of the house, its parts, the fence
 * and the street. Each lot draws from its own stream (the world's seed and the house's id), so
 * a lot's trees don't depend on which other houses are present.
 */
export function lotTrees(
  seed: number,
  buildings: readonly HouseSpec[],
  out: TreeSpec[] = [],
  /** Street trees too, along world x. (Along any other street: `rowTrees`.) */
  alongStreet = true,
): TreeSpec[] {
  for (const b of buildings) {
    const rng = rngFor(
      (Math.imul(seed, 0x9e3779b1) ^
        Math.imul(b.id + 1, 0x85ebca6b) ^
        0x7ee5c0de) >>>
        0,
    );
    const spacing = new Spacing();
    const rules = lotRules(b);
    const { lot } = rules;
    const fr = frameOf(b);
    const place = (
      lx: number,
      lz: number,
      setting: "lot" | "street",
      kind: TreeKind,
    ): boolean => {
      const p = fr.toWorld(lx, lz);
      const t = treeThatFits(out.length, p.x, p.z, kind, setting, rng, (o) => rules.ok(lx, lz, o.dbh, rootPlate(o)) && spacing.clear(o));
      if (!t) return false;
      out.push(t);
      spacing.add(t);
      return true;
    };
    // Street trees: every 15 m along the street on half the street sides (per side, from its
    // key), at one phase along the whole side.
    const h = hash(`${seed}:${streetRowOf(b)}`);
    if (alongStreet && (h % 1000) / 1000 < TREES.streetShare) {
      const phase = (((h >>> 10) % 1000) / 1000) * TREES.streetSpacing;
      const lz = lot.z0 + TREES.streetSetback;
      // Along the street: world x (the town's rows run along x).
      const xa = fr.toWorld(lot.x0, lz).x;
      const xb = fr.toWorld(lot.x1, lz).x;
      const lo = Math.min(xa, xb);
      const hi = Math.max(xa, xb);
      const zw = fr.toWorld(0, lz).z;
      for (
        let s =
          Math.ceil((lo - phase) / TREES.streetSpacing) * TREES.streetSpacing +
          phase;
        s < hi;
        s += TREES.streetSpacing
      ) {
        place(
          fr.toLocal(s, zw).lx,
          lz,
          "street",
          pickKind(rng, TREES.hardwoodShare),
        );
      }
    }
    // Yard trees: front then back, a few tries each.
    const nF =
      TREES.frontPerLot[0] +
      Math.floor(rng() * (TREES.frontPerLot[1] - TREES.frontPerLot[0] + 1));
    const nB =
      TREES.backPerLot[0] +
      Math.floor(rng() * (TREES.backPerLot[1] - TREES.backPerLot[0] + 1));
    const yard = (n: number, z0: number, z1: number) => {
      for (let i = 0, tries = 0; i < n && tries < 12 * n; tries++) {
        const lx = lot.x0 + rng() * (lot.x1 - lot.x0);
        const lz = z0 + rng() * (z1 - z0);
        if (place(lx, lz, "lot", pickKind(rng, TREES.hardwoodShare))) i++;
      }
    };
    yard(nF, lot.z0, -b.depth / 2);
    yard(nB, b.depth / 2, lot.z1);
  }
  return out;
}

/**
 * Open-country trees (Spec 15): shelterbelts along a share of the field edges and farmstead
 * groves, in the ring between the town's square (half-size `half`) and Spec 17's grid margin.
 */
export function countryTrees(
  seed: number,
  half: number,
  out: TreeSpec[] = [],
): TreeSpec[] {
  const rng = createRng((seed ^ 0x5be17000) >>> 0);
  const spacing = new Spacing();
  const outer = half + TERRAIN.margin;
  const keepOut = half + 20; // the town's edge: lawn, no field trees
  const inRing = (x: number, z: number) =>
    Math.max(Math.abs(x), Math.abs(z)) > keepOut &&
    Math.max(Math.abs(x), Math.abs(z)) < outer;
  const add = (
    x: number,
    z: number,
    kind: TreeKind,
    setting: "belt" | "grove",
    min: number,
  ): void => {
    if (!inRing(x, z)) return;
    const t = makeTree(out.length, x, z, kind, setting, rng);
    if (!spacing.clear(t, min)) return;
    out.push(t);
    spacing.add(t);
  };
  // Shelterbelts: a single row along an edge of the field patchwork.
  const E = TREES.fieldEdge;
  const n = Math.ceil(outer / E);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j < n; j++)
      for (const vertical of [true, false]) {
        if (rng() >= TREES.beltShare) continue;
        // a vertical edge at x = i·E from z = j·E to (j+1)·E, or the horizontal one
        const kinds = rng();
        for (let s = TREES.beltSpacing / 2; s < E; s += TREES.beltSpacing) {
          const x = vertical ? i * E : j * E + s;
          const z = vertical ? j * E + s : i * E;
          add(
            x,
            z,
            pickKind(
              rng,
              kinds < 0.5 ? TREES.beltHardwoodShare : TREES.beltHardwoodShare,
            ),
            "belt",
            TREES.beltSpacing * 0.9,
          );
        }
      }
  // Farmstead groves: a block of trees at 6–8 m.
  const ringKm2 = (4 * outer * outer - 4 * keepOut * keepOut) / 1e6;
  const groves = Math.floor(ringKm2 * TREES.grovePerKm2 + rng());
  for (let g = 0; g < groves; g++) {
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < 50; k++) {
      cx = (rng() * 2 - 1) * outer;
      cz = (rng() * 2 - 1) * outer;
      if (inRing(cx, cz) && Math.max(Math.abs(cx), Math.abs(cz)) > keepOut + 60)
        break;
    }
    const count =
      TREES.groveTrees[0] +
      Math.floor(rng() * (TREES.groveTrees[1] - TREES.groveTrees[0] + 1));
    const sp =
      TREES.groveSpacing[0] +
      rng() * (TREES.groveSpacing[1] - TREES.groveSpacing[0]);
    const cols = Math.ceil(Math.sqrt(count));
    const kind = pickKind(rng, TREES.hardwoodShare);
    for (let k = 0; k < count; k++) {
      const x = cx + ((k % cols) - cols / 2) * sp + (rng() - 0.5);
      const z = cz + (Math.floor(k / cols) - cols / 2) * sp + (rng() - 0.5);
      add(
        x,
        z,
        rng() < 0.8 ? kind : pickKind(rng, TREES.hardwoodShare),
        "grove",
        sp * 0.8,
      );
    }
  }
  return out;
}

/** Street trees at these places along any street (Spec 24), numbered from 0. */
export function rowTrees(seed: number, places: readonly { x: number; z: number }[]): TreeSpec[] {
  const rng = createRng((seed ^ 0x3c2a91b5) >>> 0);
  return places.map((p, id) => makeTree(id, p.x, p.z, pickKind(rng, TREES.hardwoodShare), "street", rng));
}

/** Trees in a generated town's open country at these places (Spec 24), numbered from 0: a row's are half conifers, a grove's mostly hardwood. */
export function openTrees(seed: number, places: readonly { x: number; z: number; setting: TreeSetting }[]): TreeSpec[] {
  const rng = createRng((seed ^ 0x3c2a91b5) >>> 0);
  return places.map((p, id) => makeTree(id, p.x, p.z, pickKind(rng, p.setting === "belt" ? TREES.beltHardwoodShare : TREES.hardwoodShare), p.setting, rng));
}

/** The town's trees (Spec 15): lots and streets, then the open country, ids in that order;
 *  optionally only those `keep` accepts (ids renumbered). */
export function townTrees(
  seed: number,
  buildings: readonly Building[],
  keep?: (t: TreeSpec) => boolean,
): TreeSpec[] {
  const all = countryTrees(seed, CITY.extent / 2, lotTrees(seed, buildings));
  const out = keep ? all.filter(keep) : all;
  out.forEach((t, i) => (t.id = i));
  return out;
}

/** Downtown's planted trees (Spec 05 v1.7): hardwoods drawn on their own stream, each the first of a few with a
 *  crown its place has room for, clear of the streets and drives. */
export function plantedTrees(seed: number, places: readonly { x: number; z: number; crown: number }[], clear: (x: number, z: number, r: number) => boolean): TreeSpec[] {
  const rng = createRng((seed ^ 0x2f6b41d7) >>> 0);
  const out: TreeSpec[] = [];
  for (const p of places)
    for (let k = 0; k < 12; k++) {
      const t = makeTree(out.length, p.x, p.z, "hardwood", "street", rng);
      if (t.crownWidth > p.crown) continue;
      if (clear(p.x, p.z, t.dbh / 2 + TREES.partClear)) out.push(t);
      break;
    }
  return out;
}

/** A tree's event in a damage step, for debris and the record. */
export interface TreeHit {
  index: number;
  event: TreeEvent;
  time: number;
  /** Crown wind at the event (m/s, horizontal). */
  wx: number;
  wz: number;
}

/**
 * The trees and their damage state (Spec 15): the damage step checks the trees within the damage
 * range (as the houses are), one wind sample at each crown's centre of pressure.
 */
export class TreeStand {
  readonly specs: readonly TreeSpec[];
  readonly states: TreeState[];
  /** Each tree's lower bound on its mechanical failure wind (m/s), from failBound; from failWind once the wind has reached that (`sharp`). */
  private bounds: Float32Array;
  private sharp: Uint8Array;
  /** Each tree's lean per newton of crown drag (m/N), for the view. */
  private comply: Float32Array;
  private readonly grid = new Map<number, number[]>();
  private readonly cell = 50;
  /** Grid cells that hold trees (inclusive). */
  private i0 = 0;
  private i1 = -1;
  private j0 = 0;
  private j1 = -1;
  /** Increases whenever any tree's state changes. */
  version = 0;
  /** Damage steps taken. */
  private n = 0;
  /** The step at which each tree is next checked (Spec 15 §Cost: it can't reach its next
   *  threshold before then). */
  private due: Int32Array;
  /** Trunk positions (m), for the range test. */
  private tx: Float64Array;
  private tz: Float64Array;
  private readonly bound = new WindRateBound(TREES.rateFloor);
  /** Check every tree every step (the reference for the skip; tests). */
  everyStep = false;
  /** Trees in range and trees checked, summed over steps (Spec 15 §Cost; TREE-10). */
  inRange = 0;
  checks = 0;
  /** Count of trees at each DOD 0–5. */
  readonly histogram = new Array<number>(6).fill(0);
  private readonly p = { x: 0, y: 0, z: 0 };
  /** Trees whose pose changed since the view last took them. */
  private readonly view = new ViewChanges();
  /** Trees whose state or lean changed since the last drain (for the view's mirror). */
  private readonly touched = new Set<number>();
  /** Lean last reported per tree (m, rad): a change under 1 cm and 2° isn't reported. */
  private leanSent: Float32Array;
  private dirSent: Float32Array;
  private readonly ev: TreeEvent[] = [];
  /** The storm's hot zone's candidate trees (Spec 15 v1.10 §Cost): every tree within `hotR` of
   *  (hotX, hotZ), in the cell scan's order; rebuilt when the zone leaves that circle. */
  private hotList = new Int32Array(0);
  private hotX = 0;
  private hotZ = 0;
  private hotR = -1;

  constructor(specs: readonly TreeSpec[]) {
    this.specs = specs;
    this.states = specs.map(() => newTreeState());
    // Computed on a tree's first visit (most trees are never in range).
    this.bounds = new Float32Array(specs.length).fill(NaN);
    this.sharp = new Uint8Array(specs.length);
    this.comply = new Float32Array(specs.length);
    this.histogram[0] = specs.length;
    this.leanSent = new Float32Array(specs.length);
    this.due = new Int32Array(specs.length);
    this.tx = new Float64Array(specs.map((t) => t.x));
    this.tz = new Float64Array(specs.map((t) => t.z));
    this.dirSent = new Float32Array(specs.length);
    specs.forEach((t, i) => this.place(t, i));
  }

  private place(t: TreeSpec, i: number): void {
    const ci = Math.floor(t.x / this.cell);
    const cj = Math.floor(t.z / this.cell);
    if (this.i1 < this.i0) {
      this.i0 = this.i1 = ci;
      this.j0 = this.j1 = cj;
    }
    this.i0 = Math.min(this.i0, ci);
    this.i1 = Math.max(this.i1, ci);
    this.j0 = Math.min(this.j0, cj);
    this.j1 = Math.max(this.j1, cj);
    const k = this.key(ci, cj);
    const l = this.grid.get(k);
    if (l) l.push(i);
    else this.grid.set(k, [i]);
  }

  /** A tile's trees join (Spec 24), numbered on from those there are. The stand was made with a list of its own. */
  join(more: readonly TreeSpec[]): void {
    const specs = this.specs as TreeSpec[];
    const from = specs.length;
    const n = from + more.length;
    this.bounds = grown(this.bounds, n, NaN);
    this.sharp = grown(this.sharp, n);
    this.comply = grown(this.comply, n);
    this.leanSent = grown(this.leanSent, n);
    this.dirSent = grown(this.dirSent, n);
    this.due = grown(this.due, n);
    this.tx = grown(this.tx, n);
    this.tz = grown(this.tz, n);
    more.forEach((t, k) => {
      const i = from + k;
      specs.push(t);
      this.states.push(newTreeState());
      this.tx[i] = t.x;
      this.tz[i] = t.z;
      this.place(t, i);
    });
    this.histogram[0]! += more.length;
    // (Some may stand in the hot zone's circle.)
    this.hotR = -1;
  }

  private key(i: number, j: number): number {
    return (i + 32768) * 65536 + (j + 32768);
  }

  /** The candidates for a hot zone at (x, z), radius r (m): every tree within the kept circle,
   *  which holds the zone. Rebuilt, 250 m wider than the zone, when the zone leaves it; the
   *  order is the cell scan's (column by column, each cell's list in index order). */
  private hotTrees(x: number, z: number, r: number): Int32Array {
    if (Math.hypot(x - this.hotX, z - this.hotZ) + r <= this.hotR - 1) return this.hotList; // (1 m spare for rounding)
    const R = r + HOT_PAD;
    const c = this.cell;
    const out: number[] = [];
    const ia = Math.max(this.i0, Math.floor((x - R) / c));
    const ib = Math.min(this.i1, Math.floor((x + R) / c));
    const ja = Math.max(this.j0, Math.floor((z - R) / c));
    const jb = Math.min(this.j1, Math.floor((z + R) / c));
    for (let gi = ia; gi <= ib; gi++)
      for (let gj = ja; gj <= jb; gj++) {
        const list = this.grid.get(this.key(gi, gj));
        if (list) for (const i of list) if ((this.tx[i]! - x) ** 2 + (this.tz[i]! - z) ** 2 <= R * R) out.push(i);
      }
    this.hotList = Int32Array.from(out);
    this.hotX = x;
    this.hotZ = z;
    this.hotR = R;
    return this.hotList;
  }

  /** Trees whose trunk is within r of (x, z), in index order per grid cell. */
  forEachNear(x: number, z: number, r: number, f: (i: number) => void): void {
    const c = this.cell;
    const ia = Math.max(this.i0, Math.floor((x - r) / c));
    const ib = Math.min(this.i1, Math.floor((x + r) / c));
    const ja = Math.max(this.j0, Math.floor((z - r) / c));
    const jb = Math.min(this.j1, Math.floor((z + r) / c));
    for (let i = ia; i <= ib; i++)
      for (let j = ja; j <= jb; j++) {
        const l = this.grid.get(this.key(i, j));
        if (l) for (const k of l) f(k);
      }
  }

  /** One damage step: every tree within the damage range. Returns whether any state changed. */
  update(
    s: TornadoState,
    terrain: Terrain,
    time: number,
    onHit?: (h: TreeHit) => void,
  ): boolean {
    if (!(s.vMax > 0)) return false;
    const range = DAMAGE_RANGE_RMAX * s.rMax;
    const n = this.n++;
    // A new roughness field may change β anywhere: every tree is checked again.
    // (And when the wind comes to change faster than the waits were reckoned with.)
    if (!this.bound.begin(s, terrain, time) || this.bound.jumped) this.due.fill(0);
    const skip = !this.everyStep && this.bound.known;
    let changed = false;
    const p = this.p;
    const ev = this.ev;
    const cx = s.center.x;
    const cz = s.center.z;
    const r2 = range * range;
    const due = this.due;
    const X = this.tx;
    const Z = this.tz;
    const c = this.cell;
    const ia = Math.max(this.i0, Math.floor((cx - range) / c));
    const ib = Math.min(this.i1, Math.floor((cx + range) / c));
    const ja = Math.max(this.j0, Math.floor((cz - range) / c));
    const jb = Math.min(this.j1, Math.floor((cz + range) / c));
    const visit = (i: number, far = false): void => {
      const st = this.states[i]!;
      if (st.dod >= 5) {
        due[i] = n + 100; // nothing more can happen to it
        return;
      }
      this.checks++;
      const t = this.specs[i]!;
      p.x = t.x;
      p.y = pressureZ(t);
      p.z = t.z;
      const w = windAt(p, s, terrain);
      const u = Math.hypot(w.x, w.z);
      let bound = this.bounds[i]!;
      if (Number.isNaN(bound)) {
        bound = this.bounds[i] = failBound(t);
        this.comply[i] = compliance(t);
      }
      // The first wind over that bound: the tree's own failure wind, once, instead of its full load at every look (v1.21)
      if (u >= bound && !this.sharp[i] && st.mode === "standing") {
        this.sharp[i] = 1;
        bound = this.bounds[i] = Math.max(bound, failWind(t, bound));
      }
      // β only matters once the full load is computed.
      const beta =
        u >= bound && st.mode === "standing" ? windBeta(p, s, terrain) : 0;
      const before = st.dod;
      const leafBefore = st.leafLeft;
      ev.length = 0;
      stepTree(t, st, w.x, w.z, beta, bound, time, ev, this.comply[i]!);
      if (skip) {
        // Its next threshold: limbs, branches, its failure bound, or DOD 5 once down; and its
        // next eighth of leaves (v1.8).
        const leafNext = nextLeafWind(t, Math.round((1 - st.leafLeft) * LEAVES.levels));
        const next = Math.min(
          leafNext,
          st.mode !== "standing"
            ? TREES.dod5[t.kind]
            : Math.min(
                st.dod < 1 ? t.uLimbs : Infinity,
                st.dod < 2 ? t.uBranches : Infinity,
                bound,
              ),
        );
        this.due[i] = n + this.bound.wait(t.x, t.z, next - u, TREES.maxSkip, far);
      }
      if (st.dod !== before) {
        this.histogram[before]!--;
        this.histogram[st.dod]!++;
        changed = true;
        this.touched.add(i);
        this.view.add(i);
      } else if (
        st.leafLeft !== leafBefore ||
        Math.abs(st.lean - this.leanSent[i]!) > 0.01 ||
        (st.lean > 0.01 &&
          Math.abs(Math.sin(st.leanDir - this.dirSent[i]!)) > 0.035)
      ) {
        this.touched.add(i);
        this.view.add(i);
      }
      if (onHit)
        for (const e of ev)
          onHit({ index: i, event: e, time, wx: w.x, wz: w.z });
    };
    for (let gi = ia; gi <= ib; gi++)
      for (let gj = ja; gj <= jb; gj++) {
        const list = this.grid.get(this.key(gi, gj));
        if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          const i = list[li]!;
          const dx = X[i]! - cx;
          const dz = Z[i]! - cz;
          if (dx * dx + dz * dz > r2) continue;
          this.inRange++;
          if (!skip || due[i]! <= n) visit(i);
        }
      }
    // Spec 11 v2.1: the storm's hot zone (its RFD) reaches trees beyond the damage range
    const hz = hotZoneWorld(s.storm);
    if (hz) {
      const h2 = hz.r * hz.r;
      const hot = this.hotTrees(hz.x, hz.z, hz.r);
      for (let li = 0; li < hot.length; li++) {
        const i = hot[li]!;
        const dx = X[i]! - cx;
        const dz = Z[i]! - cz;
        if (dx * dx + dz * dz <= r2) continue; // visited above
        if ((X[i]! - hz.x) ** 2 + (Z[i]! - hz.z) ** 2 > h2) continue;
        this.inRange++;
        if (!skip || due[i]! <= n) visit(i, true);
      }
    }
    if (changed) this.version++;
    return changed;
  }

  /** A tree's body moved (the heavy-debris world, Spec 15 v1.2): its pose for the view, when it
   *  moved more than 1 cm or turned more than about 0.6°. */
  moveBody(i: number, pos: { x: number; y: number; z: number }, q: readonly number[]): void {
    const st = this.states[i];
    if (!st) return;
    const b = st.body;
    if (b && Math.hypot(pos.x - b[0], pos.y - b[1], pos.z - b[2]) < 0.01 && Math.abs(q[0]! * b[3] + q[1]! * b[4] + q[2]! * b[5] + q[3]! * b[6]) > 0.99998) return;
    st.body = [pos.x, pos.y, pos.z, q[0]!, q[1]!, q[2]!, q[3]!];
    this.touched.add(i);
    this.view.add(i);
    this.version++;
  }

  /** The trees changed since the last drain: indices and TREE_STRIDE floats each (the view's
   *  mirror; arrays are fresh, transferable). */
  drain(): { idx: Int32Array; data: Float32Array } {
    const idx = new Int32Array(this.touched.size);
    const data = new Float32Array(this.touched.size * TREE_STRIDE);
    let k = 0;
    for (const i of this.touched) {
      const st = this.states[i]!;
      idx[k] = i;
      const o = k * TREE_STRIDE;
      data[o] = st.dod;
      data[o + 1] = st.mode === "standing" ? 0 : st.mode === "uprooted" ? 1 : 2;
      data[o + 2] = st.crownLeft;
      data[o + 3] = st.lean;
      data[o + 4] = st.leanDir;
      data[o + 5] = st.fallDir;
      data[o + 6] = st.snapZ;
      data[o + 7] = st.failTime;
      data[o + 8] = st.failWind;
      data[o + 9] = st.peakWind;
      data[o + 10] = st.body ? 1 : 0;
      if (st.body) for (let k = 0; k < 7; k++) data[o + 11 + k] = st.body[k]!;
      data[o + 18] = st.leafLeft;
      this.leanSent[i] = st.lean;
      this.dirSent[i] = st.leanDir;
      k++;
    }
    this.touched.clear();
    return { idx, data };
  }

  /** Whether any tree's pose changed since the view last took them. */
  get leanChanged(): boolean {
    return this.view.size > 0;
  }

  /** The trees whose pose changed since the last call (the view's). */
  takeViewChanges(): number[] {
    return this.view.take(this.version);
  }

  /** Those changed after this version, or null: the view has taken some of them since. */
  changedSince(version: number): Iterable<number> | null {
    return this.view.since(version);
  }

  /** Apply a drain from the sim (the mirror's copy). */
  receive(idx: Int32Array, data: Float32Array): void {
    if (!idx.length) return;
    for (let k = 0; k < idx.length; k++) {
      this.view.add(idx[k]!);
      const st = this.states[idx[k]!]!;
      const o = k * TREE_STRIDE;
      const dod = data[o]!;
      if (dod !== st.dod) {
        this.histogram[st.dod]!--;
        this.histogram[dod]!++;
      }
      st.dod = dod;
      st.mode =
        data[o + 1] === 0
          ? "standing"
          : data[o + 1] === 1
            ? "uprooted"
            : "snapped";
      st.crownLeft = data[o + 2]!;
      st.lean = data[o + 3]!;
      st.leanDir = data[o + 4]!;
      st.fallDir = data[o + 5]!;
      st.snapZ = data[o + 6]!;
      st.failTime = data[o + 7]!;
      st.failWind = data[o + 8]!;
      st.peakWind = data[o + 9]!;
      st.leafLeft = data[o + 18]!;
      st.body = data[o + 10] ? [data[o + 11]!, data[o + 12]!, data[o + 13]!, data[o + 14]!, data[o + 15]!, data[o + 16]!, data[o + 17]!] : null;
    }
    this.version++;
  }
}

/** Floats per tree in a drain: DOD, mode, crown left, lean, lean direction, fall direction, snap
 *  height, failure time and wind, peak wind, body flag and pose (7), leaves left (v1.8). */
export const TREE_STRIDE = 19;
