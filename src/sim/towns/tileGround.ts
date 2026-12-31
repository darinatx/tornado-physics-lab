/**
 * The ground of one tile of a generated town (Spec 24, Slice D2): 192 × 192 points, one byte each: what it is covered with, and its shade. By parcel: yards, sites
 * and streets as they were laid out, then what lies between them, then fields. The picture, the roughness and the ground's marks all read this.
 */
import { GROUND, GROUND_N as N } from "../../config/groundKinds";
import type { GroundKind } from "../../config/groundKinds";
import { ROAD_CLASSES } from "../../config/roads";
import type { RoadClassId } from "../../config/roads";
import { TILE, TOWN_ROADS, USE } from "../../config/towns";
import type { HouseSpec } from "../../core/damage/types";
import { KIND, PIECE } from "../../core/terrain/roads";
import type { RoadNet } from "../../core/terrain/roads";
import { mix } from "./draws";
import { builtUp } from "./fields";
import type { BallField } from "./ballFields";
import type { OpenLand } from "./fields";
import type { Site } from "./sites";
import type { TilePlan } from "./tile";

/** Side of a point (m). */
export const POINT = TILE / N;
const CLASSES = Object.keys(ROAD_CLASSES) as RoadClassId[];

/** A byte: three bits what it is, three its shade, one which way its rows run, one its second look. */
export const groundByte = (kind: GroundKind, tone: number, alongZ = false, late = false): number => kind | (tone << 3) | (alongZ ? 64 : 0) | (late ? 128 : 0);
export const kindOf = (byte: number): GroundKind => (byte & 7) as GroundKind;

/** What the tile's ground follows from, places in the plan's coordinates. */
export interface Laid {
  homes: readonly Pick<HouseSpec, "id" | "x" | "z" | "yaw" | "lot" | "width" | "depth">[];
  sites: readonly Pick<Site, "x" | "z" | "yaw" | "w" | "d" | "kind">[];
  /** Playing fields: their grass, cut like the park's but by itself. */
  fields?: readonly BallField[];
  net: RoadNet;
}

/** City land where nothing stands (yet): its lots' longest side, in points, and what covers them, in percent *(estimate)*. */
type Kinds = readonly (readonly [GroundKind, number])[];
const IDLE: { most: number; least: number; works: Kinds; homes: Kinds; shops: Kinds } = {
  most: 60,
  least: 30,
  works: [[GROUND.rough, 72], [GROUND.mowed, 18], [GROUND.pasture, 8], [GROUND.bare, 2]],
  homes: [[GROUND.mowed, 45], [GROUND.rough, 55]],
  /** Between shops and offices that stand: mostly cut. */
  shops: [[GROUND.mowed, 70], [GROUND.rough, 30]],
};

/** Not decided yet: between yards. */
const BETWEEN = 7;

export interface Placed {
  x: number;
  z: number;
  yaw: number;
}
const clamp = (v: number) => Math.max(0, Math.min(N, v));
/** A rectangle square to `o`'s yaw, from (x0, z0) to (x1, z1) in its own frame, on the ground whose first corner is at (ox, oz). */
export function stampLot(out: Uint8Array, ox: number, oz: number, o: Placed, x0: number, z0: number, x1: number, z1: number, byte: number): void {
  const [c, s] = [Math.cos(o.yaw), Math.sin(o.yaw)];
  const [px, pz] = [o.x - ox, o.z - oz];
  const xs = [x0, x1].flatMap((u) => [z0, z1].map((v) => u * c + v * s));
  const zs = [x0, x1].flatMap((u) => [z0, z1].map((v) => v * c - u * s));
  const [a0, a1] = [clamp(Math.floor((px + Math.min(...xs)) / POINT)), clamp(Math.ceil((px + Math.max(...xs)) / POINT))];
  const [b0, b1] = [clamp(Math.floor((pz + Math.min(...zs)) / POINT)), clamp(Math.ceil((pz + Math.max(...zs)) / POINT))];
  for (let b = b0; b < b1; b++)
    for (let a = a0; a < a1; a++) {
      const [dx, dz] = [(a + 0.5) * POINT - px, (b + 0.5) * POINT - pz];
      const [u, v] = [dx * c - dz * s, dx * s + dz * c];
      if (u >= x0 && u <= x1 && v >= z0 && v <= z1) out[b * N + a] = byte;
    }
}
/** A home's yard with the strip before it, as mowed: a little past its lines, since whoever mows doesn't measure. Some end short of them, some run on. */
export function stampYard(out: Uint8Array, ox: number, oz: number, h: Placed & Pick<HouseSpec, "lot">, r: number): void {
  const l = h.lot ?? { x0: -15, x1: 15, z0: -17, z1: 34.5 };
  stampLot(out, ox, oz, h, l.x0 - 2.2, l.z0 - 6, l.x1 + 2.2, l.z1 + ((r >>> 8) % 9) - 3, groundByte(GROUND.mowed, r & 7));
}

export function layGround(land: OpenLand, t: TilePlan, i: number, j: number, laid: Laid): Uint8Array {
  const p = land.plan;
  const { use, n, q } = p;
  const [ox, oz] = [p.x0 + i * TILE, p.z0 + j * TILE];
  const out = new Uint8Array(N * N);
  const cell = N / q;
  const useAt = (a: number, b: number) => use[(j * q + Math.floor(b / cell)) * n + i * q + Math.floor(a / cell)]!;
  const seed = mix(p.number, 77, i, j);
  const hash = (k: number, m: number) => mix(seed, k, m) >>> 0;

  // --- Fields, over all of it.
  const { fields, lines } = land.fields(i, j);
  const field = new Uint8Array(N * N);
  for (const f of fields) {
    const byte = groundByte(f.kind, f.tone, f.alongZ, f.late);
    const [a0, a1, b0, b1] = [f.x0, f.x1, f.z0, f.z1].map((v) => Math.round(v / POINT)) as [number, number, number, number];
    for (let b = b0; b < b1; b++) field.fill(byte, b * N + a0, b * N + a1);
  }
  const rough = (k: number) => groundByte(GROUND.rough, hash(k, 3) & 7);
  for (const [k, l] of lines.entries()) {
    if (!l.margin) continue;
    const at = Math.min(N - 1, Math.round(l.at / POINT));
    for (let s = Math.round(l.from / POINT); s < Math.round(l.to / POINT); s++) field[l.alongZ ? s * N + at : at * N + s] = rough(k);
  }
  wet(land, ox, oz, field, rough(99));

  // --- What is built up: undecided first, but for parks and the like.
  // (A medium city's old blocks are all built on.)
  const metro = p.type === "large" || p.type === "major";
  const lotsOf: Partial<Record<number, Kinds>> = { [USE.industry]: IDLE.works, [USE.flats]: IDLE.homes, ...(p.type !== "small" && { [USE.shops]: p.type === "medium" ? IDLE.shops : IDLE.works }), ...(metro && { [USE.downtown]: IDLE.works, [USE.main]: IDLE.works }) };
  const lots = (a0: number, b0: number, a1: number, b1: number, k: number, kinds: Kinds): void => {
    const [w, d] = [a1 - a0, b1 - b0];
    const long = Math.max(w, d);
    const r = hash(k, 21);
    if (long > IDLE.most || (long > IDLE.least && r % 100 < 55)) {
      const at = Math.round(long * [0.5, 0.5, 0.36, 0.62][(r >>> 8) & 3]!);
      if (w > d || (w === d && r & 128)) {
        lots(a0, b0, a0 + at, b1, 2 * k + 101, kinds);
        lots(a0 + at, b0, a1, b1, 2 * k + 102, kinds);
      } else {
        lots(a0, b0, a1, b0 + at, 2 * k + 101, kinds);
        lots(a0, b0 + at, a1, b1, 2 * k + 102, kinds);
      }
      return;
    }
    let u = (r >>> 12) % 100;
    const kind = (kinds.find(([, share]) => (u -= share) < 0) ?? kinds[0]!)[0];
    const byte = groundByte(kind, (r >>> 20) & 7);
    for (let b = b0; b < b1; b++) out.fill(byte, b * N + a0, b * N + a1);
  };
  for (let b = 0; b < q; b++)
    for (let a = 0; a < q; a++) {
      const u = use[(j * q + b) * n + i * q + a]!;
      if (lotsOf[u]) {
        // Where nothing stands yet it lies in lots, each kept in its owner's way; what is built there covers its own.
        lots(a * cell, b * cell, (a + 1) * cell, (b + 1) * cell, a + 4 * b, lotsOf[u]!);
        continue;
      }
      const own = !builtUp(u) ? null : u === USE.park || u === USE.school || u === USE.mobile ? groundByte(GROUND.mowed, hash(a + 4 * b, 1) & 7) : BETWEEN;
      for (let v = b * cell; v < (b + 1) * cell; v++) for (let w = a * cell; w < (a + 1) * cell; w++) out[v * N + w] = own ?? field[v * N + w]!;
    }

  const stamp = (o: Placed, x0: number, z0: number, x1: number, z1: number, byte: number) => stampLot(out, ox, oz, o, x0, z0, x1, z1, byte);

  // --- Large lots: each owner keeps the land round the yard in a way of their own.
  const roomy = (h: { x: number; z: number }) => use[Math.floor((h.z - p.z0) / p.c) * n + Math.floor((h.x - p.x0) / p.c)] === USE.roomy;
  for (const h of laid.homes) {
    if (!roomy(h)) continue;
    const u = hash(h.id, 5) % 100;
    const kind = u < 40 ? GROUND.mowed : u < 72 ? GROUND.rough : GROUND.pasture;
    stamp(h, -36, -20, 36, 44 + (hash(h.id, 6) % 30), groundByte(kind, hash(h.id, 7) & 7));
  }
  // --- Sites, and yards with the strip before them.
  for (const [k, s] of laid.sites.entries()) {
    const farm = s.kind === "farm";
    const works = s.kind === "shed" || s.kind === "yard";
    // (A farmstead: grass round its yard, mowed at the house.)
    stamp(s, -s.w / 2 - 2, -3, s.w / 2 + 2, s.d + 2, groundByte(farm ? GROUND.pasture : works ? GROUND.rough : GROUND.mowed, hash(k, 8) & 7));
  }
  for (const h of laid.homes) stampYard(out, ox, oz, h, hash(h.id, 9));
  for (const f of laid.fields ?? []) {
    const [a0, b0, a1, b1] = [f.x0 - ox, f.z0 - oz, f.x1 - ox, f.z1 - oz].map((v) => clamp(Math.round(v / POINT))) as [number, number, number, number];
    // (One shade all over, away from the park's.)
    const byte = groundByte(GROUND.mowed, ((out[((b0 + b1) >> 1) * N + ((a0 + a1) >> 1)]! >> 3) + 4) & 7);
    for (let b = b0; b < b1; b++)
      for (let a = a0; a < a1; a++) {
        if (f.round && Math.hypot(ox + (a + 0.5) * POINT - f.round.x, oz + (b + 0.5) * POINT - f.round.z) > f.round.r) continue;
        out[b * N + a] = byte;
      }
  }
  strips(laid.net, ox, oz, (a, b, cls, near) => {
    const town = builtUp(useAt(a, b));
    const at = b * N + a;
    // Along country roads and highways the grass is cut once or twice a summer; along streets it is part of the yards.
    if (cls === "country" || cls === "highway" || cls === "freeway" || cls === "divided" || cls === "ramp") {
      if (!town || cls !== "country") out[at] = groundByte(GROUND.rough, 3);
    } else if (town) {
      if (kindOf(out[at]!) !== GROUND.mowed || out[at] === BETWEEN) out[at] = groundByte(GROUND.mowed, 3);
    } else if (near) out[at] = groundByte(GROUND.rough, 4);
  });

  between((a, b) => !builtUp(useAt(a, b)), out, field, (k) => (hash(k, 11) % 100 < 45 ? groundByte(GROUND.mowed, hash(k, 12) & 7) : rough(k)));
  return out;
}

/** Every point within the strip of a road or street: `near`: on the half next to its pavement. */
function strips(net: RoadNet, ox: number, oz: number, put: (a: number, b: number, cls: RoadClassId, near: boolean) => void): void {
  const m = net.pieces;
  for (let k = 0; k < m.length; k += PIECE) {
    if (m[k] === KIND.corner) continue;
    const cls = CLASSES[m[k + 1]!]!;
    const paved = m[k + 2]!;
    const half = Math.max(TOWN_ROADS.strip[cls] / 2, paved + 3.5);
    const line = m[k] === KIND.line;
    const [ax, az, bx, bz] = line ? [m[k + 4]! - ox, m[k + 5]! - oz, m[k + 6]! - ox, m[k + 7]! - oz] : [m[k + 4]! - ox, m[k + 5]! - oz, m[k + 4]! - ox, m[k + 5]! - oz];
    const R = line ? 0 : m[k + 3]!;
    const lo = (u: number, v: number) => Math.max(0, Math.floor((Math.min(u, v) - R - half) / POINT));
    const hi = (u: number, v: number) => Math.min(N, Math.ceil((Math.max(u, v) + R + half) / POINT));
    const [dx, dz] = [bx - ax, bz - az];
    const l2 = dx * dx + dz * dz;
    const [mx, mz, co] = [m[k + 6]!, m[k + 7]!, m[k + 8]!];
    for (let b = lo(az, bz); b < hi(az, bz); b++)
      for (let a = lo(ax, bx); a < hi(ax, bx); a++) {
        const [x, z] = [(a + 0.5) * POINT - ax, (b + 0.5) * POINT - az];
        let d: number;
        if (line) {
          const s = l2 > 0 ? Math.max(0, Math.min(1, (x * dx + z * dz) / l2)) : 0;
          d = Math.hypot(x - s * dx, z - s * dz);
        } else {
          const r = Math.hypot(x, z);
          if (x * mx + z * mz < co * r) continue;
          d = Math.abs(r - R);
        }
        if (d <= half) put(a, b, cls, d <= paved + 4);
      }
  }
}

/** Uncut land along creeks and, in cropland, grassed waterways: laid over the fields. */
export function wet(land: Pick<OpenLand, "waterway" | "creek">, ox: number, oz: number, field: Uint8Array, rough: number): void {
  const S = 8;
  const M = N / S;
  const far = (f: (x: number, z: number) => number, reach: number, put: (at: number, d: number) => void) => {
    const g = new Float32Array((M + 1) ** 2);
    for (let b = 0; b <= M; b++) for (let a = 0; a <= M; a++) g[b * (M + 1) + a] = f(ox + a * S * POINT, oz + b * S * POINT);
    for (let b = 0; b < M; b++)
      for (let a = 0; a < M; a++) {
        const o = b * (M + 1) + a;
        if (Math.min(g[o]!, g[o + 1]!, g[o + M + 1]!, g[o + M + 2]!) > reach) continue;
        for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) put((b * S + v) * N + a * S + u, f(ox + (a * S + u + 0.5) * POINT, oz + (b * S + v + 0.5) * POINT));
      }
  };
  far((x, z) => land.waterway(x, z), 26, (at, d) => {
    const k = kindOf(field[at]!);
    if (d < 0 && (k === GROUND.wheat || k === GROUND.rows || k === GROUND.bare) && (field[at]! >> 3) % 5 < 2) field[at] = rough;
  });
  far((x, z) => land.creek(x, z), 32, (at, d) => {
    if (d < 0) field[at] = rough;
  });
}

/** What lies between the yards: a corner nobody fences off is mowed or left, a larger piece next to open land belongs to the field there. */
function between(open: (a: number, b: number) => boolean, out: Uint8Array, field: Uint8Array, corner: (k: number) => number): void {
  const stack: number[] = [];
  const seen = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) {
    if (out[k] !== BETWEEN || seen[k]) continue;
    const list = [k];
    stack.push(k);
    seen[k] = 1;
    let meets = false;
    while (stack.length) {
      const o = stack.pop()!;
      const [a, b] = [o % N, Math.floor(o / N)];
      for (const [u, v] of [[a - 1, b], [a + 1, b], [a, b - 1], [a, b + 1]] as const) {
        if (u < 0 || v < 0 || u >= N || v >= N) continue;
        const m = v * N + u;
        if (out[m] === BETWEEN) {
          if (!seen[m]) {
            seen[m] = 1;
            stack.push(m);
            list.push(m);
          }
        } else if (!meets && open(u, v)) meets = true;
      }
    }
    const byte = corner(k);
    for (const m of list) out[m] = meets ? field[m]! : byte;
  }
}
