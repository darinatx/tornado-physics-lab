/**
 * Terrain roughness (Spec 17): roughness length z₀ from ground cover and building density
 * (Macdonald, Griffiths & Hall 1998), β(z₀) for Spec 01's power law, and an upwind-fetch
 * weighted z₀ for each wind direction. Pure: no DOM, no randomness.
 */
import { TERRAIN } from "../../config/terrain";
import type { CoverKind } from "../../config/terrain";
import { TERRAIN_BETA } from "../../config/wind";
import type { TerrainClass } from "../wind/types";
import { onLot, pavedShare, surfaceAt } from "./paving";
import type { Paved } from "./paving";

/**
 * A roughness map (read-only data, safe to post to a worker). Values are natural logs of z₀
 * (m) at grid nodes; node (i, j) sits at (originX + i·cell, originZ + j·cell).
 */
export interface RoughnessField {
  readonly kind: "field";
  /** Increases whenever the values change. Counted per builder (deterministic): a sender is
   *  reset whenever its sim makes a new builder, so a receiver never mixes two builders' fields. */
  version: number;
  readonly cell: number;
  readonly originX: number;
  readonly originZ: number;
  readonly nx: number;
  readonly nz: number;
  /** ln z₀ of what stands at each node (cover and buildings), nx·nz, index i + j·nx. */
  readonly lnZ0: Float32Array;
  /** ln z₀ weighted over the upwind fetch, one array per direction k (the wind blowing toward
   *  angle 2πk/16 from +X, counter-clockwise from above). */
  readonly eff: Float32Array[];
  /** ln z₀ beyond the grid. */
  readonly outsideLn: number;
}

/** A uniform class, or a map. */
export type Terrain = TerrainClass | RoughnessField;

/** A field posted to a worker: the field itself the first time, then only its version. */
export type TerrainMsg = Terrain | { readonly ref: number };

/** Sender side: the field when it is new to the receiver, else a reference. */
export class TerrainSender {
  private sent = -1;
  pack(t: Terrain): TerrainMsg {
    if (!isField(t)) return t;
    if (t.version === this.sent) return { ref: t.version };
    this.sent = t.version;
    return t;
  }
  reset(): void {
    this.sent = -1;
  }
}

/** Receiver side: the last field received. */
export class TerrainCache {
  private last: RoughnessField | null = null;
  resolve(m: TerrainMsg): Terrain {
    if (typeof m === "string") return m;
    if ("ref" in m) {
      if (!this.last || this.last.version !== m.ref) throw new Error(`roughness field ${m.ref} was never received`);
      return this.last;
    }
    this.last = m;
    return m;
  }
}

export const isField = (t: Terrain | TerrainMsg): t is RoughnessField => typeof t === "object" && "kind" in t;

/** Macdonald et al. (1998) roughness length of an obstacle array (m). */
export function macdonaldZ0(lambdaP: number, lambdaF: number, h: number): number {
  if (!(lambdaP > 0) || !(lambdaF > 0) || !(h > 0)) return 0;
  const { A, betaM, cd, kappa } = TERRAIN.macdonald;
  const dh = 1 + Math.pow(A, -lambdaP) * (lambdaP - 1);
  const k = 0.5 * betaM * (cd / (kappa * kappa)) * (1 - dh) * lambdaF;
  return h * (1 - dh) * Math.exp(-1 / Math.sqrt(k));
}

/** Power-law exponent for a roughness length (Spec 17): 0.11 / 0.22 / 0.33 at 0.03 / 0.3 / 3 m. */
export function betaFromZ0(z0: number): number {
  return betaFromLnZ0(Math.log(z0));
}

const LN10 = Math.LN10;
const LN_REF = Math.log(TERRAIN.beta.z0Ref);
export function betaFromLnZ0(lnZ0: number): number {
  const b = TERRAIN.beta;
  const v = b.ref + (b.perDecade * (lnZ0 - LN_REF)) / LN10;
  return v < b.min ? b.min : v > b.max ? b.max : v;
}

/** The class a roughness length falls in (Spec 17 bounds). */
export function terrainClassOf(z0: number): TerrainClass {
  return z0 >= TERRAIN.classBounds.urban ? "urban" : z0 >= TERRAIN.classBounds.suburban ? "suburban" : "open";
}

const LN_CLASS = {
  open: Math.log(TERRAIN.classZ0.open),
  suburban: Math.log(TERRAIN.classZ0.suburban),
  urban: Math.log(TERRAIN.classZ0.urban),
};

/** A per-class table read at z₀: linear in log z₀ between the class values, flat outside. */
export function interpByZ0(table: Readonly<Record<TerrainClass, number>>, z0: number): number {
  const l = Math.log(z0);
  if (l <= LN_CLASS.open) return table.open;
  if (l >= LN_CLASS.urban) return table.urban;
  if (l <= LN_CLASS.suburban) {
    const t = (l - LN_CLASS.open) / (LN_CLASS.suburban - LN_CLASS.open);
    return table.open + t * (table.suburban - table.open);
  }
  const t = (l - LN_CLASS.suburban) / (LN_CLASS.urban - LN_CLASS.suburban);
  return table.suburban + t * (table.urban - table.suburban);
}

/** Bilinear read of a node array at (x, z); nodes beyond the grid read `outside`. */
function sample(f: RoughnessField, a: Float32Array, x: number, z: number): number {
  if (f.nx === 1 && f.nz === 1) return a[0]!;
  const gx = (x - f.originX) / f.cell;
  const gz = (z - f.originZ) / f.cell;
  if (!(gx >= 0 && gz >= 0 && gx <= f.nx - 1 && gz <= f.nz - 1)) {
    // Within one cell of the edge, blend toward the outside value; beyond it, outside.
    if (gx < -1 || gz < -1 || gx > f.nx || gz > f.nz || !Number.isFinite(gx + gz)) return f.outsideLn;
  }
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gz);
  const tx = gx - i0;
  const tz = gz - j0;
  // The four corners, read directly (no per-call closure: this runs millions of times a second;
  // Spec 18 profiling). Same arithmetic as before.
  let v00: number, v10: number, v01: number, v11: number;
  if (i0 >= 0 && j0 >= 0 && i0 + 1 < f.nx && j0 + 1 < f.nz) {
    const q = i0 + j0 * f.nx;
    v00 = a[q]!;
    v10 = a[q + 1]!;
    v01 = a[q + f.nx]!;
    v11 = a[q + f.nx + 1]!;
  } else {
    v00 = nodeAt(f, a, i0, j0);
    v10 = nodeAt(f, a, i0 + 1, j0);
    v01 = nodeAt(f, a, i0, j0 + 1);
    v11 = nodeAt(f, a, i0 + 1, j0 + 1);
  }
  const a0 = v00 + tx * (v10 - v00);
  const a1 = v01 + tx * (v11 - v01);
  return a0 + tz * (a1 - a0);
}

/** A node's value, or the outside value beyond the grid. */
function nodeAt(f: RoughnessField, a: Float32Array, i: number, j: number): number {
  return i < 0 || j < 0 || i >= f.nx || j >= f.nz ? f.outsideLn : a[i + j * f.nx]!;
}

const TWO_PI = 2 * Math.PI;

/** ln of the fetch-weighted z₀ at (x, z) for wind blowing toward angle dir (rad). */
export function effLnZ0(f: RoughnessField, x: number, z: number, dir: number): number {
  const n = f.eff.length;
  let s = (dir / TWO_PI) * n;
  s -= Math.floor(s / n) * n;
  const k0 = Math.floor(s) % n;
  const t = s - Math.floor(s);
  if (t === 0) return sample(f, f.eff[k0]!, x, z);
  return sample2(f, f.eff[k0]!, f.eff[(k0 + 1) % n]!, x, z, t);
}

/**
 * sample(f, a) + t · (sample(f, b) − sample(f, a)), the position worked out once for both arrays
 * (the two direction sectors share the grid). Each array's read is the same arithmetic as
 * sample(), so the result is bit-identical (BL-025: windAt over a field runs millions of times a
 * second).
 */
function sample2(f: RoughnessField, a: Float32Array, b: Float32Array, x: number, z: number, t: number): number {
  if (f.nx === 1 && f.nz === 1) {
    const va = a[0]!;
    return va + t * (b[0]! - va);
  }
  const gx = (x - f.originX) / f.cell;
  const gz = (z - f.originZ) / f.cell;
  if (!(gx >= 0 && gz >= 0 && gx <= f.nx - 1 && gz <= f.nz - 1)) {
    if (gx < -1 || gz < -1 || gx > f.nx || gz > f.nz || !Number.isFinite(gx + gz)) return f.outsideLn + t * (f.outsideLn - f.outsideLn);
  }
  const i0 = Math.floor(gx);
  const j0 = Math.floor(gz);
  const tx = gx - i0;
  const tz = gz - j0;
  let a00: number, a10: number, a01: number, a11: number;
  let b00: number, b10: number, b01: number, b11: number;
  if (i0 >= 0 && j0 >= 0 && i0 + 1 < f.nx && j0 + 1 < f.nz) {
    const q = i0 + j0 * f.nx;
    a00 = a[q]!;
    a10 = a[q + 1]!;
    a01 = a[q + f.nx]!;
    a11 = a[q + f.nx + 1]!;
    b00 = b[q]!;
    b10 = b[q + 1]!;
    b01 = b[q + f.nx]!;
    b11 = b[q + f.nx + 1]!;
  } else {
    a00 = nodeAt(f, a, i0, j0);
    a10 = nodeAt(f, a, i0 + 1, j0);
    a01 = nodeAt(f, a, i0, j0 + 1);
    a11 = nodeAt(f, a, i0 + 1, j0 + 1);
    b00 = nodeAt(f, b, i0, j0);
    b10 = nodeAt(f, b, i0 + 1, j0);
    b01 = nodeAt(f, b, i0, j0 + 1);
    b11 = nodeAt(f, b, i0 + 1, j0 + 1);
  }
  const pa0 = a00 + tx * (a10 - a00);
  const pa1 = a01 + tx * (a11 - a01);
  const va = pa0 + tz * (pa1 - pa0);
  const pb0 = b00 + tx * (b10 - b00);
  const pb1 = b01 + tx * (b11 - b01);
  const vb = pb0 + tz * (pb1 - pb0);
  return va + t * (vb - va);
}

/** β the wind feels at (x, z) blowing toward dir (rad). */
export function betaAt(t: Terrain, x: number, z: number, dir: number): number {
  if (!isField(t)) return TERRAIN_BETA[t];
  return betaFromLnZ0(effLnZ0(t, x, z, dir));
}

/** Local z₀ of what stands at (x, z) (m). */
export function z0At(t: Terrain, x: number, z: number): number {
  if (!isField(t)) return TERRAIN.classZ0[t];
  return Math.exp(sample(t, t.lnZ0, x, z));
}

/** Fetch-weighted z₀ at (x, z) for wind blowing toward dir (m). */
export function effZ0At(t: Terrain, x: number, z: number, dir: number): number {
  if (!isField(t)) return TERRAIN.classZ0[t];
  return Math.exp(effLnZ0(t, x, z, dir));
}

/** A uniform field at one z₀ (m), the grid a single node (Spec 17 TERR-07). */
export function uniformField(z0: number, version = 1): RoughnessField {
  const l = Math.log(z0);
  return {
    kind: "field",
    version,
    cell: TERRAIN.cell,
    originX: 0,
    originZ: 0,
    nx: 1,
    nz: 1,
    lnZ0: Float32Array.of(l),
    eff: Array.from({ length: TERRAIN.directions }, () => Float32Array.of(l)),
    outsideLn: l,
  };
}

// ---- Building the field ----

/** What a building adds to the roughness (Spec 17). */
export interface Obstacle {
  x: number;
  z: number;
  /** Standing footprint (m²). */
  footprint: number;
  /** Mean frontal area over wind directions (m²). */
  frontal: number;
  /** Standing height (m). */
  height: number;
  /** Rubble footprint (m²). */
  rubble: number;
}

/** Land that is told apart place by place (Spec 24): whoever needs its cover asks for it. */
export interface Land {
  kindAt(x: number, z: number): CoverKind;
}

/** Ground cover: a base cover and rectangles over it (later ones win), or a generated town's land. */
export interface GroundCover {
  base: CoverKind;
  rects: readonly { x0: number; z0: number; x1: number; z1: number; kind: CoverKind; /** A lawn inside a paved plot, drawn by the streets' shader. */ green?: true }[];
  /** Area the grid must cover (before its margin); default the rects and the buildings. */
  bounds?: { x0: number; z0: number; x1: number; z1: number };
  /** Streets and driveways over all of it (Spec 05 v1.3): pavement. */
  paving?: Paved;
  /** A generated town's (Spec 24): laid out tile by tile, and drawn from its tiles. */
  laid?: true;
  /** Its land. (Each thread has its own: it isn't sent.) */
  land?: Land;
}

export function coverAt(c: GroundCover, x: number, z: number): CoverKind {
  return c.paving && (surfaceAt(c.paving, x, z) || onLot(c.paving, x, z)) ? "pavement" : groundAt(c, x, z);
}

/** The cover without the streets and driveways, which are narrower than a grid cell or a mask texel. */
export function groundAt(c: GroundCover, x: number, z: number): CoverKind {
  let k = c.land ? c.land.kindAt(x, z) : c.base;
  for (const r of c.rects) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) k = r.kind;
  return k;
}

/**
 * The mutable builder behind a field: per-node building sums and cover, so failed buildings
 * update it incrementally. Owned by the sim; `field` is what everyone reads.
 */

export class RoughnessBuilder {
  /** The current field. Each rebuild makes a new one (versions are immutable). */
  field: RoughnessField;
  /** The next field's version. */
  nextVersion = 1;
  private readonly geom: { cell: number; originX: number; originZ: number; nx: number; nz: number; outsideLn: number };
  private readonly cover: Float32Array;
  /** The cover's own ln z0 per node, before any ground track (Spec 19). */
  readonly baseCover: Float32Array;
  private readonly foot: Float64Array;
  private readonly front: Float64Array;
  private readonly hFoot: Float64Array;
  private readonly rubble: Float64Array;
  private readonly dirs: { ux: number; uz: number }[];
  private readonly half: number;
  /** Everything is due (at first). */
  private all = true;
  /** The first row and column of nodes where a building's sums, or the cover, changed since the last rebuild. */
  private readonly sumsFrom = { j: Infinity, i: Infinity };
  private readonly coverFrom = { j: Infinity, i: Infinity };
  /** Summed-area tables (exclusive) of the per-node sums, kept: rows before the first change stay as they are. */
  private readonly tables: { foot: Float64Array; front: Float64Array; h: Float64Array; rubble: Float64Array; cover: Float64Array };
  /** Per row, the first and last column whose value changed: of the local ln z₀, and of the direction being swept. */
  private readonly spans: { lLo: Int32Array; lHi: Int32Array; eLo: Int32Array; eHi: Int32Array };

  /** `part`: a window of a larger town (Spec 24): the ground goes on beyond it at `outsideLn`, `ground` is the mean ln z₀ of what
   *  covers each cell and `share` its paved share. */
  constructor(cover: GroundCover, bounds: { x0: number; z0: number; x1: number; z1: number }, part?: { outsideLn: number; ground: Float32Array; share: Float32Array }) {
    const cell = TERRAIN.cell;
    const m = part ? 0 : TERRAIN.margin;
    const originX = Math.floor((bounds.x0 - m) / cell) * cell;
    const originZ = Math.floor((bounds.z0 - m) / cell) * cell;
    const nx = Math.ceil((bounds.x1 + m - originX) / cell) + 1;
    const nz = Math.ceil((bounds.z1 + m - originZ) / cell) + 1;
    const n = nx * nz;
    const outsideLn = part?.outsideLn ?? Math.log(TERRAIN.z0Cover[cover.base]);
    this.geom = { cell, originX, originZ, nx, nz, outsideLn };
    this.field = this.blank();
    this.cover = part?.ground ?? new Float32Array(n);
    for (let j = 0; j < nz && !part; j++) {
      for (let i = 0; i < nx; i++) this.cover[i + j * nx] = Math.log(TERRAIN.z0Cover[groundAt(cover, originX + i * cell, originZ + j * cell)]);
    }
    const share = part?.share ?? (cover.paving && pavedShare(cover.paving, this.geom));
    if (share) {
      // Streets by their share of each cell's area (Spec 17 v1.6), not by what the node falls on.
      const ln = Math.log(TERRAIN.z0Cover.pavement);
      for (let q = 0; q < n; q++) if (share[q]! > 0) this.cover[q] = this.cover[q]! + share[q]! * (ln - this.cover[q]!);
    }
    this.baseCover = this.cover.slice();
    this.foot = new Float64Array(n);
    this.front = new Float64Array(n);
    this.hFoot = new Float64Array(n);
    this.rubble = new Float64Array(n);
    this.half = Math.floor(TERRAIN.window / cell / 2);
    const table = () => new Float64Array((nx + 1) * (nz + 1));
    this.tables = { foot: table(), front: table(), h: table(), rubble: table(), cover: table() };
    this.spans = { lLo: new Int32Array(nz), lHi: new Int32Array(nz), eLo: new Int32Array(nz), eHi: new Int32Array(nz) };
    this.dirs = Array.from({ length: TERRAIN.directions }, (_, k) => {
      const a = (k / TERRAIN.directions) * TWO_PI;
      return { ux: Math.cos(a), uz: Math.sin(a) };
    });
  }

  private blank(): RoughnessField {
    const n = this.geom.nx * this.geom.nz;
    return { kind: "field", version: 0, ...this.geom, lnZ0: new Float32Array(n), eff: Array.from({ length: TERRAIN.directions }, () => new Float32Array(n)) };
  }

  private node(x: number, z: number): number {
    const f = this.field;
    const i = Math.round((x - f.originX) / f.cell);
    const j = Math.round((z - f.originZ) / f.cell);
    if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) return -1;
    return i + j * f.nx;
  }

  /** Grid geometry (nodes at originX + i·cell, originZ + j·cell). */
  get grid(): { cell: number; originX: number; originZ: number; nx: number; nz: number } {
    const g = this.geom;
    return { cell: g.cell, originX: g.originX, originZ: g.originZ, nx: g.nx, nz: g.nz };
  }

  /** Set node q's cover ln z0 (a ground track changed it, Spec 19); returns whether it changed. */
  setCover(q: number, ln: number): boolean {
    const was = this.cover[q];
    this.cover[q] = ln;
    if (this.cover[q] === was) return false;
    this.note(this.coverFrom, q);
    return true;
  }

  private note(from: { j: number; i: number }, q: number): void {
    const i = q % this.geom.nx;
    from.i = Math.min(from.i, i);
    from.j = Math.min(from.j, (q - i) / this.geom.nx);
  }

  /** Add (sign +1) or remove (−1) an obstacle's sums. */
  apply(o: Obstacle, sign: 1 | -1): void {
    const q = this.node(o.x, o.z);
    if (q < 0) return;
    this.foot[q] = this.foot[q]! + sign * o.footprint;
    this.front[q] = this.front[q]! + sign * o.frontal;
    this.hFoot[q] = this.hFoot[q]! + sign * o.height * o.footprint;
    this.rubble[q] = this.rubble[q]! + sign * o.rubble;
    this.note(this.sumsFrom, q);
  }

  /** Add a tile's sums, worked out beforehand, at the nodes from (i0, j0) on (Spec 24). */
  addSums(i0: number, j0: number, nx: number, sums: { foot: Float64Array; front: Float64Array; hFoot: Float64Array; rubble: Float64Array }): void {
    const { foot } = sums;
    for (let k = 0; k < foot.length; k++) {
      const i = i0 + (k % nx);
      const j = j0 + Math.floor(k / nx);
      if (i < 0 || j < 0 || i >= this.geom.nx || j >= this.geom.nz) continue;
      const q = i + j * this.geom.nx;
      this.foot[q] = this.foot[q]! + foot[k]!;
      this.front[q] = this.front[q]! + sums.front[k]!;
      this.hFoot[q] = this.hFoot[q]! + sums.hFoot[k]!;
      this.rubble[q] = this.rubble[q]! + sums.rubble[k]!;
    }
  }

  /** A new field from what changed (Spec 17 v1.9): local z₀ where a changed node is in a table's sums, then each
   *  direction's fetch where something it reads changed. The rest is the last field's, to the bit. */
  rebuild(): void {
    for (const _ of this.rebuilding()) void _;
  }

  /** The same in parts of a few ms, a yield after each (Spec 24): the field is whole once it is done. What changes in the meantime is the next
   *  rebuild's. */
  *rebuilding(): Generator<void> {
    const { sumsFrom, coverFrom } = this;
    if (this.all) sumsFrom.i = sumsFrom.j = coverFrom.i = coverFrom.j = 0;
    const last = this.field;
    this.field = { ...last, lnZ0: last.lnZ0.slice(), eff: last.eff.map((e) => e.slice()) };
    this.local(last.lnZ0);
    this.all = false;
    sumsFrom.i = sumsFrom.j = coverFrom.i = coverFrom.j = Infinity;
    for (let k = 0; k < this.dirs.length; k++) {
      if (k % 4 === 0) yield;
      this.fetch(k);
    }
    this.field.version = this.nextVersion++;
  }

  /** The table's rows from `j0` on, from the per-node sums. */
  private retable(t: Float64Array, src: Float64Array | Float32Array, j0: number): void {
    const { nx, nz } = this.geom;
    const W = nx + 1;
    for (let j = j0; j < nz; j++) {
      let row = 0;
      for (let i = 0, q = j * nx, p = 1 + (j + 1) * W; i < nx; i++, q++, p++) {
        row += src[q]!;
        t[p] = t[p - W]! + row;
      }
    }
  }

  private local(was: Float32Array): void {
    const f = this.field;
    const { nx, nz, outsideLn } = f;
    const h = this.half;
    const area = TERRAIN.window * TERRAIN.window;
    const winNodes = (2 * h + 1) * (2 * h + 1);
    const lnRubble = Math.log(TERRAIN.z0Rubble);
    const fullRubble = TERRAIN.rubbleFullFraction * area;
    const W = nx + 1;
    const T = this.tables;
    const { lLo, lHi } = this.spans;
    if (this.sumsFrom.j < nz) {
      this.retable(T.foot, this.foot, this.sumsFrom.j);
      this.retable(T.front, this.front, this.sumsFrom.j);
      this.retable(T.h, this.hFoot, this.sumsFrom.j);
      this.retable(T.rubble, this.rubble, this.sumsFrom.j);
    }
    if (this.coverFrom.j < nz) this.retable(T.cover, this.cover, this.coverFrom.j);
    // Every node whose window ends past the first change: beyond the changed window the true sums are the same,
    // but a table's rounding isn't.
    const i0 = Math.max(0, Math.min(this.sumsFrom.i, this.coverFrom.i) - h);
    const j0 = Math.max(0, Math.min(this.sumsFrom.j, this.coverFrom.j) - h);
    lLo.fill(nx);
    lHi.fill(-1);
    for (let j = j0; j < nz; j++) {
      // Window nodes past the grid edge count as outside cover with no buildings.
      const b = Math.max(j - h, 0);
      const d = Math.min(j + h + 1, nz);
      for (let i = i0; i < nx; i++) {
        const a = Math.max(i - h, 0);
        const c = Math.min(i + h + 1, nx);
        const cd = c + d * W;
        const ad = a + d * W;
        const cb = c + b * W;
        const ab = a + b * W;
        const inside = (c - a) * (d - b);
        const lnCover = (T.cover[cd]! - T.cover[ad]! - T.cover[cb]! + T.cover[ab]! + (winNodes - inside) * outsideLn) / winNodes;
        const foot = T.foot[cd]! - T.foot[ad]! - T.foot[cb]! + T.foot[ab]!;
        const rub = T.rubble[cd]! - T.rubble[ad]! - T.rubble[cb]! + T.rubble[ab]!;
        const fr = Math.min(1, Math.max(0, rub) / fullRubble);
        let ln = (1 - fr) * lnCover + fr * lnRubble;
        if (foot > 1e-9) {
          const zb = macdonaldZ0(foot / area, (T.front[cd]! - T.front[ad]! - T.front[cb]! + T.front[ab]!) / area, (T.h[cd]! - T.h[ad]! - T.h[cb]! + T.h[ab]!) / foot);
          if (zb > 0) ln = Math.max(ln, Math.log(zb));
        }
        const q = i + j * nx;
        f.lnZ0[q] = ln;
        if (this.all || f.lnZ0[q] !== was[q]) {
          if (i < lLo[j]!) lLo[j] = i;
          lHi[j] = i;
        }
      }
    }
  }

  /**
   * Fetch weighting for direction k: E(x) = a·E(x − Δû) + (1 − a)·lnZ0(x), a = exp(−Δ/L),
   * with Δ = √2·cell. The upstream point is at a fixed grid offset, so its bilinear weights are
   * the same everywhere, and sweeping rows and columns from the upwind side reads only nodes
   * already done (Δ = √2·cell keeps the node itself out of its own stencil). Only nodes with something
   * changed in what they read are worked out again: each row's from the changes in it and upwind of it.
   */
  private fetch(k: number): void {
    const f = this.field;
    const { nx, nz, cell, outsideLn: out } = f;
    const step = Math.SQRT2 * cell;
    const a = Math.exp(-step / TERRAIN.fetchLength);
    const b1 = 1 - a;
    const g = step / cell;
    const L = f.lnZ0;
    const { lLo, lHi, eLo, eHi } = this.spans;
    const { ux, uz } = this.dirs[k]!;
    const E = f.eff[k]!;
    const ox = -ux * g;
    const oz = -uz * g;
    const fi = Math.floor(ox + 1e-9);
    const fj = Math.floor(oz + 1e-9);
    const tx = Math.max(0, ox - fi);
    const tz = Math.max(0, oz - fj);
    const w00 = (1 - tx) * (1 - tz);
    const w10 = tx > 1e-12 ? tx * (1 - tz) : 0;
    const w01 = tz > 1e-12 ? (1 - tx) * tz : 0;
    const w11 = tx > 1e-12 && tz > 1e-12 ? tx * tz : 0;
    const iUp = ox <= 0; // sweep i ascending when the upstream point is to the −X side
    const jUp = oz <= 0;
    const at = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? out : E[i + j * nx]!);
    const di = iUp ? 1 : -1;
    eLo.fill(nx);
    eHi.fill(-1);
    for (let jj = 0; jj < nz; jj++) {
      const j = jUp ? jj : nz - 1 - jj;
      const j0 = j + fj;
      const rowIn = j0 >= 0 && j0 + 1 < nz;
      let lo = lLo[j]!;
      let hi = lHi[j]!;
      // (A row not swept yet, this one too, has no changes noted.)
      for (let r = Math.max(j0, 0); r <= j0 + 1 && r < nz; r++) {
        if (eHi[r]! < 0) continue;
        lo = Math.min(lo, eLo[r]! - fi - 1);
        hi = Math.max(hi, eHi[r]! - fi);
      }
      lo = Math.max(lo, 0);
      hi = Math.min(hi, nx - 1);
      if (hi < lo) continue;
      // Along the row a change carries on: a node reads at most two columns upwind.
      let left = hi - lo;
      for (let i = iUp ? lo : hi; i >= 0 && i < nx && left >= 0; i += di, left--) {
        const i0 = i + fi;
        const p = i + j * nx;
        let up: number;
        if (rowIn && i0 >= 0 && i0 + 1 < nx) {
          const q = i0 + j0 * nx;
          up = w00 * E[q]! + w10 * E[q + 1]! + w01 * E[q + nx]! + w11 * E[q + nx + 1]!;
        } else {
          up = w00 * at(i0, j0) + (w10 && w10 * at(i0 + 1, j0)) + (w01 && w01 * at(i0, j0 + 1)) + (w11 && w11 * at(i0 + 1, j0 + 1));
        }
        const was = E[p]!;
        E[p] = a * up + b1 * L[p]!;
        if (E[p] === was) continue;
        if (left < 2) left = 2;
        if (i < eLo[j]!) eLo[j] = i;
        if (i > eHi[j]!) eHi[j] = i;
      }
    }
  }
}

/** A per-class table (Spec 04's debris tables) at (x, z): the class's own value, or read at the
 *  field's local z₀ there. */
export function tableAt(table: Readonly<Record<TerrainClass, number>>, t: Terrain, x: number, z: number): number {
  return isField(t) ? interpByZ0(table, z0At(t, x, z)) : table[t];
}
