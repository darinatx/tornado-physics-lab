/**
 * Playing fields at a city's schools (Spec 24, Ball fields): a track round a football field, ball diamonds and soccer fields, as marks on the park's grass. They take no part in the
 * physics but for the track, which is paved like a lot. On paper X runs along a field's long side and Z across it, or from home plate along the two foul lines.
 */
import { CITY_LAND } from "../../config/towns";
import type { Pad, PadKind } from "../../core/terrain/roads";
import type { Draws } from "./draws";

const F = CITY_LAND.fields;
export type FieldKind = "track" | "baseball" | "softball" | "soccer" | "smallSoccer";
/** One field: the first corner of its land, turned by quarter turns only, and how wide and deep that land is (m); its marks; its cut grass: a rectangle, or a quarter circle round home plate. */
export interface BallField {
  kind: FieldKind;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  pads: Pad[];
  /** Home plate, and how far its grass reaches; without: all of it. */
  round?: { x: number; z: number; r: number };
}

/** A field on paper: its size and its marks. */
interface Paper {
  w: number;
  d: number;
  pads: Pad[];
  home?: { x: number; z: number; r: number };
}
const strip = (kind: PadKind, x: number, z: number, dx: number, dz: number, length: number, half: number, more: Partial<Pad> = {}): Pad => ({ x, z, dx, dz, length, half, kind, ...more });
/** A rectangle's outline, with lines across it every `every` m. */
const box = (x0: number, z0: number, x1: number, z1: number, every = x1 - x0): Pad[] => {
  const half = (z1 - z0) / 2;
  return [half, -half].map((spine) => strip("chalk", x0, z0 + half, 1, 0, x1 - x0, half, { stall: every, spine }));
};

function track(r: Draws): Paper {
  const { long, wide, zone, yards, track: T } = F.football;
  const outer = T.radius + T.wide;
  const [w, d, mid] = [T.straight + 2 * outer, 2 * outer, T.radius + T.wide / 2];
  const kind: PadKind = r.is(F.red) ? "track" : "asphalt";
  const pads: Pad[] = [];
  for (const side of [-1, 1]) {
    pads.push(strip(kind, outer, outer + side * mid, 1, 0, T.straight, T.wide / 2));
    // (A bend in short straight pieces, each as long as its outer edge.)
    const turn = Math.PI / T.chords;
    const l = 2 * outer * Math.tan(turn / 2);
    for (let k = 0; k < T.chords; k++) {
      const h = side * (Math.PI / 2 - (k + 0.5) * turn);
      const [cx, cz] = [side * Math.cos(h), Math.sin(h)];
      pads.push(strip(kind, w / 2 + (side * T.straight) / 2 + mid * cx + (l / 2) * cz, outer + mid * cz - (l / 2) * cx, -cz, cx, l, T.wide / 2));
    }
  }
  const [x0, z0] = [(w - long) / 2, (d - wide) / 2];
  pads.push(...box(x0, z0, x0 + long, z0 + wide), ...box(x0 + zone, z0, x0 + long - zone, z0 + wide, yards));
  return { w, d, pads };
}
function diamond(B: (typeof F)["baseball" | "softball"]): Paper {
  const back = 10;
  const size = back + B.fence + 2;
  const at = back;
  /** Bare soil round a point, or what of it lies between the foul lines. */
  const soil = (x: number, z: number, R: number): Pad => strip("clay", x - R, z, 1, 0, 2 * R, R, { round: -R });
  const wide = 1.57 * B.soil;
  const pads: Pad[] = [strip("clay", at - B.past, at - B.past + wide / 2, 1, 0, wide, wide / 2, { round: B.soil })];
  if (B.mound) {
    const [a, b] = [1.2, B.bases - 1.2];
    pads.push(strip("grass", at + a, at + (a + b) / 2, 1, 0, b - a, (b - a) / 2), soil(at + 13.04, at + 13.04, B.mound), soil(at, at, B.home));
  }
  for (const [dx, dz] of [[1, 0], [0, 1]] as const) pads.push(strip("chalk", at, at, dx, dz, B.fence, 0.01, { stall: 2 * B.fence, spine: 0 }));
  return { w: size, d: size, pads, home: { x: at, z: at, r: B.fence } };
}
function soccer([long, wide]: readonly [number, number]): Paper {
  const e = 4;
  const [deep, across] = [F.soccer.area[0] * long, F.soccer.area[1] * wide];
  const z = e + (wide - across) / 2;
  return { w: long + 2 * e, d: wide + 2 * e, pads: [...box(e, e, e + long, e + wide, long / 2), ...box(e, z, e + deep, z + across), ...box(e + long - deep, z, e + long, z + across)] };
}
const paper = (kind: FieldKind, r: Draws): Paper => (kind === "track" ? track(r) : kind === "baseball" || kind === "softball" ? diamond(F[kind]) : soccer(kind === "soccer" ? F.soccer.high : F.soccer.small));

/**
 * A school's fields on what is left of its park, from (x0, z0), `size` m to a side: one after another, each on free land as near the school as can be, the long ones north and south if there is
 * room. `free`: how much room there is round a place (m, less than 0: none); `from`: how far a place is from the school (m).
 */
export function ballFields(kinds: readonly FieldKind[], r: Draws, x0: number, z0: number, size: number, free: (x: number, z: number) => number, from: (x: number, z: number) => number): BallField[] {
  const step = 6;
  const n = Math.floor(size / step);
  const open = Array.from({ length: n * n }, (_, k) => free(x0 + ((k % n) + 0.5) * step, z0 + (Math.floor(k / n) + 0.5) * step) >= 0);
  const out: BallField[] = [];
  for (const kind of kinds) {
    const p = paper(kind, r);
    // Turned so many quarters; the long side north and south first, a diamond any way.
    const turns = p.home ? [0, 1, 2, 3].map((k) => (k + r.int(0, 3)) % 4) : r.is(0.5) ? [1, 3, 0] : [3, 1, 2];
    let best: { a: number; b: number; w: number; d: number; turn: number; v: number } | null = null;
    for (const [k, turn] of turns.entries()) {
      const [w, d] = turn % 2 ? [p.d, p.w] : [p.w, p.d];
      const [cw, cd] = [Math.ceil((w + F.apart) / step), Math.ceil((d + F.apart) / step)];
      const sum = sums(open, n);
      for (let b = 0; b + cd <= n; b++)
        for (let a = 0; a + cw <= n; a++) {
          if (sum[(b + cd) * (n + 1) + a + cw]! - sum[b * (n + 1) + a + cw]! - sum[(b + cd) * (n + 1) + a]! + sum[b * (n + 1) + a]! < cw * cd) continue;
          // (Of places as near, the one by the park's edge: what is left stays in one piece.)
          const v = from(x0 + (a + cw / 2) * step, z0 + (b + cd / 2) * step) + 0.5 * step * (Math.min(a, n - a - cw) + Math.min(b, n - b - cd)) + (p.home ? 0 : k > 1 ? 1e4 : 0);
          if (!best || v < best.v) best = { a, b, w, d, turn, v };
        }
    }
    if (!best) continue;
    const { a, b, w, d, turn } = best;
    const [cw, cd] = [Math.ceil((w + F.apart) / step), Math.ceil((d + F.apart) / step)];
    for (let v = b; v < b + cd; v++) for (let u = a; u < a + cw; u++) open[v * n + u] = false;
    const [ox, oz] = [x0 + a * step + (cw * step - w) / 2, z0 + b * step + (cd * step - d) / 2];
    const [c, s] = ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const)[turn as 0 | 1 | 2 | 3];
    const place = (x: number, z: number) => {
      const [u, v] = [x - p.w / 2, z - p.d / 2];
      return { x: ox + w / 2 + u * c - v * s, z: oz + d / 2 + u * s + v * c };
    };
    out.push({
      kind,
      x0: ox,
      z0: oz,
      x1: ox + w,
      z1: oz + d,
      pads: p.pads.map((q) => ({ ...q, ...place(q.x, q.z), dx: q.dx * c - q.dz * s, dz: q.dx * s + q.dz * c })),
      ...(p.home && { round: { ...place(p.home.x, p.home.z), r: p.home.r } }),
    });
  }
  return out;
}
/** Of a square of n × n places: how many are open before each corner. */
function sums(open: readonly boolean[], n: number): Int32Array {
  const s = new Int32Array((n + 1) ** 2);
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) s[(b + 1) * (n + 1) + a + 1] = Number(open[b * n + a]!) + s[b * (n + 1) + a + 1]! + s[(b + 1) * (n + 1) + a]! - s[b * (n + 1) + a]!;
  return s;
}
