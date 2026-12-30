/**
 * The open land of a generated town (Spec 24, Slice D2): each quarter section cut into fields of its own, small ones near the last homes and whole ones
 * out in the country, what grows on each, and the creeks that wind through them. From the plan and the tile's number alone.
 */
import { COUNTRY_TREES, CREEKS, FIELDS, GROUND } from "../../config/groundKinds";
import type { GroundKind } from "../../config/groundKinds";
import { TILE, USE } from "../../config/towns";
import { draws, FOR, mix } from "./draws";
import type { Draws } from "./draws";
import type { TownPlan } from "./plan";

/** A field: m from the tile's first corner. */
export interface Field {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  kind: GroundKind;
  /** Its own shade (0 to 7), whether its rows run north and south, and a second look (wheat that turns, hay just cut). */
  tone: number;
  alongZ: boolean;
  late: boolean;
}
/** A line between two fields of a tile, or along its west or north edge. */
export interface FieldLine {
  alongZ: boolean;
  at: number;
  from: number;
  to: number;
  /** A strip of uncut grass lies along it. */
  margin: boolean;
}

/** Is this piece of the plan built up, or kept for people? Open land in town counts as land. */
export const builtUp = (use: number): boolean => use !== USE.none && use !== USE.open;

const unit = (s: number, i: number, j: number) => mix(s, i, j) / 4294967296;
/** Smooth noise from −1 to 1, about a unit long. (It keeps the corners it asked for last: whoever asks place by place stays between them for a while.) */
export class Noise {
  private i = NaN;
  private j = NaN;
  private p = 0;
  private q = 0;
  private r = 0;
  private t = 0;
  constructor(private readonly s: number) {}
  at(x: number, z: number): number {
    const i = Math.floor(x);
    const j = Math.floor(z);
    if (i !== this.i || j !== this.j) {
      const { s } = this;
      this.i = i;
      this.j = j;
      this.p = unit(s, i, j);
      this.q = unit(s, i + 1, j);
      this.r = unit(s, i, j + 1);
      this.t = unit(s, i + 1, j + 1);
    }
    const { p, q, r, t } = this;
    const u = x - i;
    const v = z - j;
    const a = u * u * u * (u * (6 * u - 15) + 10);
    const b = v * v * v * (v * (6 * v - 15) + 10);
    return 2 * (p + (q - p) * a + (r - p) * b + (p - q - r + t) * a * b) - 1;
  }
}
export const noiseAt = (s: number, x: number, z: number): number => new Noise(s).at(x, z);

/** Grassed waterways: how near one is, m from its edge, negative on it. */
export class Waterways {
  private readonly f: Noise;
  constructor(seed: number) {
    this.f = new Noise(seed ^ 41);
  }
  at(x: number, z: number): number {
    const { half, bends } = CREEKS.waterway;
    const g = this.f.at(x / bends, z / bends);
    const slope = Math.hypot(this.f.at((x + 5) / bends, z / bends) - g, this.f.at(x / bends, (z + 5) / bends) - g) / 5;
    return Math.abs(g) / Math.max(slope, 0.6 / bends) - half;
  }
}

export const pick = (r: Draws, shares: readonly number[]): number => {
  let u = r() * shares.reduce((a, b) => a + b, 0);
  for (let k = 0; k < shares.length; k++) if ((u -= shares[k]!) < 0) return k;
  return shares.length - 1;
};
export const ORDER: readonly GroundKind[] = [GROUND.rough, GROUND.pasture, GROUND.hay, GROUND.wheat, GROUND.rows, GROUND.bare];

export class OpenLand {
  private readonly seed: number;
  /** The way the land falls: creeks run along it (unit vector). */
  private readonly way: { x: number; z: number };
  private readonly crops: number;
  private readonly noise: Readonly<Record<11 | 12 | 13 | 14 | 21 | 22, Noise>>;
  private readonly ways: Waterways;

  constructor(readonly plan: TownPlan) {
    this.seed = mix(plan.number, FOR.land, TYPE_SEED[plan.type]);
    const of = (k: number) => new Noise(this.seed ^ k);
    this.noise = { 11: of(11), 12: of(12), 13: of(13), 14: of(14), 21: of(21), 22: of(22) };
    this.ways = new Waterways(this.seed);
    const r = draws(this.seed, 1);
    const a = r.in(0, Math.PI);
    this.way = { x: Math.cos(a), z: Math.sin(a) };
    this.crops = r.in(...FIELDS.crops);
  }

  /** How far a place is from the nearest built-up piece of the plan (m; no more than `most`). */
  fromTown(x: number, z: number, most: number): number {
    const { x0, z0, c, n, use } = this.plan;
    const [i, j, r] = [Math.floor((x - x0) / c), Math.floor((z - z0) / c), Math.ceil(most / c)];
    let d = most;
    for (let b = Math.max(0, j - r); b <= Math.min(n - 1, j + r); b++)
      for (let a = Math.max(0, i - r); a <= Math.min(n - 1, i + r); a++) {
        if (!builtUp(use[b * n + a]!)) continue;
        d = Math.min(d, Math.hypot(Math.max(x0 + a * c - x, 0, x - x0 - (a + 1) * c), Math.max(z0 + b * c - z, 0, z - z0 - (b + 1) * c)));
      }
    return d;
  }

  /** How near a creek or one of its branches is: m from its middle line, less its own half width there (negative on its uncut land). */
  creek(x: number, z: number): number {
    const { seed: s, way: w, noise } = this;
    const [B0, B1] = CREEKS.bends;
    const turn = (u: number, v: number) => CREEKS.wind * (0.75 * noise[11].at(u / B0, v / B0) + 0.25 * noise[12].at(u / B1, v / B1));
    const across = (u: number, v: number) => (v * w.x - u * w.z) / CREEKS.apart + turn(u, v);
    const g = across(x, z);
    const h = 6;
    const slope = Math.hypot(across(x + h, z) - g, across(x, z + h) - g) / h;
    const off = (g - Math.round(g)) / Math.max(slope, 0.2 / CREEKS.apart);
    const wide = (range: readonly [number, number], q: 13 | 14, len: number) => range[0] + (range[1] - range[0]) * (0.5 + 0.5 * noise[q].at(x / len, z / len));
    let d = Math.abs(off) - wide(CREEKS.half, 13, 260);
    this.main = true;
    const { branch } = CREEKS;
    if (Math.abs(off) < branch.reach) {
      // (Side branches come in at a slant, each from its own side.)
      const side = off < 0 ? 1 : 2;
      const along = (u: number, v: number) => (u * w.x + v * w.z + 0.6 * Math.abs(off)) / branch.apart + 0.42 * noise[side === 1 ? 21 : 22].at(u / 610, v / 610) + side * 0.37;
      const b = along(x, z);
      const slope = Math.hypot(along(x + h, z) - b, along(x, z + h) - b) / h;
      const no = Math.round(b);
      if (unit(s ^ (30 + side), no, Math.round(g)) < 0.62) {
        const reach = branch.reach * (0.45 + 0.55 * unit(s ^ 33, no, side));
        const e = Math.max(Math.abs(b - no) / Math.max(slope, 0.3 / branch.apart) - wide(branch.half, 14, 180), Math.abs(off) - reach);
        if (e < d) [d, this.main] = [e, false];
      }
    }
    return d;
  }
  /** m² of its uncut land to a tree at this place by a creek; 0: none stand here. */
  wood(x: number, z: number): number {
    const d = this.creek(x, z);
    if (d > 0 || noiseAt(this.seed ^ 51, x / 330, z / 330) < -1 + 2 * COUNTRY_TREES.creek.open) return 0;
    return this.main ? COUNTRY_TREES.creek.every : COUNTRY_TREES.creek.branch;
  }
  /** Whether the last answer of `creek` was about the creek itself, not a branch. */
  private main = true;
  /** The same for the grassed waterways of cropland. */
  waterway(x: number, z: number): number {
    return this.ways.at(x, z);
  }

  /** The fields of tile (i, j), over all of it: what is built up covers its own. */
  fields(i: number, j: number): { fields: Field[]; lines: FieldLine[] } {
    const { plan, seed } = this;
    const r = draws(seed, 2, i, j);
    const [ox, oz] = [plan.x0 + i * TILE, plan.z0 + j * TILE];
    const fields: Field[] = [];
    const lines: FieldLine[] = [];
    /** Which of the three lists a piece of land is cut by. */
    const ring = (f: { x0: number; z0: number; x1: number; z1: number }): number => {
      let d: number = FIELDS.middle;
      for (const u of [0.1, 0.5, 0.9]) for (const v of [0.1, 0.5, 0.9]) d = Math.min(d, this.fromTown(ox + f.x0 + u * (f.x1 - f.x0), oz + f.z0 + v * (f.z1 - f.z0), FIELDS.middle));
      return d < FIELDS.near ? 0 : d < FIELDS.middle ? 1 : 2;
    };
    const sharp = (x: number, z: number) => noiseAt(seed ^ 5, x / 1100, z / 1100) < -1 + 2 * FIELDS.sharp;
    const cut = (f: { x0: number; z0: number; x1: number; z1: number }, depth: number): void => {
      const [w, h] = [f.x1 - f.x0, f.z1 - f.z0];
      const [mx, mz] = [ox + f.x0 + w / 2, oz + f.z0 + h / 2];
      const near = ring(f);
      const zone = near < 2 && sharp(mx, mz) ? near + 1 : near;
      const most = r.of(FIELDS.sizes[zone]!) * 1.15;
      const long = Math.max(w, h);
      if (depth < 7 && (w * h) / 1e4 > most && long > 2 * FIELDS.narrow) {
        const alongZ = w === h ? r.is(0.5) : w > h;
        // (Halves mostly, thirds, and now and then something odd.)
        const share = r.of([0.5, 0.5, 0.5, 0.33, 0.67, 0.4, r.in(0.28, 0.72)]);
        const d = Math.max(FIELDS.narrow, Math.min(long - FIELDS.narrow, share * long));
        const at = (alongZ ? f.x0 : f.z0) + d;
        lines.push({ alongZ, at, from: alongZ ? f.z0 : f.x0, to: alongZ ? f.z1 : f.x1, margin: r.is(FIELDS.margin) });
        cut(alongZ ? { ...f, x1: at } : { ...f, z1: at }, depth + 1);
        cut(alongZ ? { ...f, x0: at } : { ...f, z0: at }, depth + 1);
        return;
      }
      // Land cut up by a creek is grazed or left.
      let wet = 0;
      for (const u of [0.2, 0.5, 0.8]) for (const v of [0.2, 0.5, 0.8]) if (this.creek(ox + f.x0 + u * w, oz + f.z0 + v * h) < 30) wet++;
      const c = this.crops + 0.2 * noiseAt(seed ^ 6, mx / 3500, mz / 3500);
      const far = [0.03, 0.97 * (1 - c), ...FIELDS.cropKinds.map((s) => s * c)];
      const shares = [...(zone === 0 ? FIELDS.nearKinds : zone === 1 ? FIELDS.middleKinds : far)];
      if (wet) {
        shares[0]! *= 1.6;
        shares[1]! *= 1 + 0.7 * wet;
      }
      const kind = ORDER[pick(r, shares)]!;
      fields.push({ ...f, kind, tone: r.int(0, 7), alongZ: r.is(0.85) ? h > w : h <= w, late: r.is(kind === GROUND.wheat ? 0.4 : 0.3) });
    };
    cut({ x0: 0, z0: 0, x1: TILE, z1: TILE }, 0);
    // The tile's own west and north edge.
    for (const alongZ of [true, false]) lines.push({ alongZ, at: 0, from: 0, to: TILE, margin: r.is(FIELDS.margin) });
    return { fields, lines };
  }
}

const TYPE_SEED = { rural: 1, small: 2, medium: 3, large: 4, major: 5 } as const;
