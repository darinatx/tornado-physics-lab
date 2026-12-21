/**
 * Spec 11 v2.0: the storm's wind at the ground (10 m, 3-s gust, ground-relative, m/s): the
 * warm-sector inflow, the forward-flank outflow (the cold pool under the rain) and the RFD's
 * surge. Not the mesocyclone or the tornado: at the ground the tornado's own field is the
 * near-vortex flow (Spec 01). Spec 01 v3.0 blends it in as the carried wind's far field.
 *
 * The sim keeps it on a storm-relative grid (rebuilt every second of sim time, Spec 08 SIM-15);
 * `windAt` samples the grid bilinearly with the storm's current position, so it moves with the
 * storm between rebuilds.
 */
import { STORM_SURFACE } from "../../config/storm";
import { coldFromEcho, type ColdField } from "./coldPool";
import { precipFields } from "./precip";
import type { StormState } from "./structure";
import { RFD_DIR } from "./wind";
import { INFLOW, KIND_INFLOW, KIND_OUTFLOW, KIND_RFD, type StormSurface, type StormWindKind, type SurfaceGrid } from "./surfaceSample";

export * from "./surfaceSample";

const RFD_UNIT: readonly [number, number] = (() => {
  const l = Math.hypot(RFD_DIR[0], RFD_DIR[1]);
  return [RFD_DIR[0] / l, RFD_DIR[1] / l];
})();

/** The ground's cold pool on its own grid (storm frame, km), with the box (km) holding every
 *  cell where it is set (fraction over 1e-4; null: none). */
export type GroundCold = ColdField & EchoGrid & { box: { x0: number; x1: number; y0: number; y1: number } | null };

/** The storm's low-level echo (Spec 11's precipitation field, at most 1) on a grid of n × n cells
 *  of d km, origin (x0, y0) km in the storm frame: the cold pool's (Spec 04 v3.3 reads its rain). */
export interface EchoGrid {
  n: number;
  d: number;
  x0: number;
  y0: number;
  echo: Float32Array;
}

/** Bilinear sample of an echo grid at a storm-frame point (km); 0 off the grid. */
export function sampleEcho(c: EchoGrid, x: number, y: number): number {
  const fx = (x - c.x0) / c.d - 0.5;
  const fy = (y - c.y0) / c.d - 0.5;
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= c.n - 1 || j >= c.n - 1) return 0;
  const tx = fx - i;
  const ty = fy - j;
  const g = c.echo;
  const k = j * c.n + i;
  return (g[k]! * (1 - tx) + g[k + 1]! * tx) * (1 - ty) + (g[k + c.n]! * (1 - tx) + g[k + c.n + 1]! * tx) * ty;
}

/** Below this the cold pool's or the RFD's weight changes the wind by under 0.01 m/s: the node is
 *  the inflow (Spec 11 v2.1, the rebuild's cost). */
const NEGLIGIBLE = 2e-4;

/** A point's place against a gust front (set by `frontPlace`): its signed distance (km, + on the
 *  front's cold side); and its place against the front's first leg (the line through it), how
 *  far down it (km from the mesocyclone, < 0 before it) and how far to the cold side. (Leg
 *  coordinates, not the nearest point's distance along the front, which jumps behind a bend.) */
export const FRONT = { s: 0, a: 0, s1: 0 };

/**
 * Spec 11 v2.2: place (x, y) (storm frame, km) against a gust front, the polyline `pts` from the
 * mesocyclone, extended straight past both ends. `cold`: +1 when its cold side is to the left
 * looking down it (the forward-flank front), −1 to the right (the rear-flank one).
 */
export function frontPlace(x: number, y: number, pts: readonly (readonly [number, number])[], cold: 1 | -1): void {
  const seg = segments(pts);
  const m = seg.length / 5;
  let best = Infinity;
  let side = 0;
  for (let k = 0; k < m; k++) {
    const ax = seg[5 * k]!;
    const ay = seg[5 * k + 1]!;
    const ux = seg[5 * k + 2]!;
    const uy = seg[5 * k + 3]!;
    const L = seg[5 * k + 4]!;
    const t = (x - ax) * ux + (y - ay) * uy;
    const tc = k === 0 && t < 0 ? t : k === m - 1 && t > L ? t : Math.min(L, Math.max(0, t));
    const d2 = (x - ax - ux * tc) ** 2 + (y - ay - uy * tc) ** 2;
    const cross = ux * (y - ay) - uy * (x - ax);
    if (k === 0) {
      FRONT.a = t;
      FRONT.s1 = cold * cross;
    }
    if (d2 < best) {
      best = d2;
      side = cross;
    }
  }
  FRONT.s = cold * Math.sign(side) * Math.sqrt(best);
}

// A front's segments (start x, y, unit x, y, length; zero-length ones dropped), kept for the last
// two fronts seen: every node of a rebuild places itself against the same two.
const SEG_KEYS: (readonly (readonly [number, number])[] | null)[] = [null, null];
const SEG_VALS: Float64Array[] = [new Float64Array(0), new Float64Array(0)];
let segNext = 0;
function segments(pts: readonly (readonly [number, number])[]): Float64Array {
  if (SEG_KEYS[0] === pts) return SEG_VALS[0]!;
  if (SEG_KEYS[1] === pts) return SEG_VALS[1]!;
  const out: number[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, ay] = pts[k]!;
    const [bx, by] = pts[k + 1]!;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 1e-9) continue;
    out.push(ax, ay, (bx - ax) / L, (by - ay) / L, L);
  }
  const v = Float64Array.from(out);
  SEG_KEYS[segNext] = pts;
  SEG_VALS[segNext] = v;
  segNext = 1 - segNext;
  return v;
}



/** A gust front's transition, 0 on its warm side to 1 on its cold side (Spec 11 v2.2). */
function frontGate(s: number): number {
  const h = STORM_SURFACE.front;
  const t = Math.min(1, Math.max(0, (s + h) / (2 * h)));
  return t * t * (3 - 2 * t);
}

/** The RFD surge's shape along its gust front's first leg (Spec 11 v2.2: a down it, s behind
 *  it, km), before the front's transition. */
function rfdAlongFront(a: number, s: number): number {
  const p = STORM_SURFACE;
  return Math.exp(-(((a - p.rfdAlong) / p.rfdAlongL) ** 2) - ((s - p.rfdBehind) / p.rfdBehindL) ** 2);
}

/** The ground's cold pool: the echo sampled on its own grid round the mesocyclone. */
export function groundCold(st: StormState, t: number): GroundCold {
  const n = Math.round(STORM_SURFACE.coldSize / STORM_SURFACE.coldD);
  const d = STORM_SURFACE.coldD;
  const x0 = -STORM_SURFACE.coldSize / 2;
  const y0 = -STORM_SURFACE.coldSize / 2;
  const a = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const y = y0 + (j + 0.5) * d;
    for (let i = 0; i < n; i++) a[j * n + i] = Math.min(1, precipFields(x0 + (i + 0.5) * d, y, st, t)[0]);
  }
  // the echo itself, for the rain (Spec 04 v3.3): coldFromEcho smooths `a` in place
  const echo = a.slice();
  const c = coldFromEcho(a, n, d, x0, y0, STORM_SURFACE.ffdOut, STORM_SURFACE.ffdDrift);
  let box: GroundCold["box"] = null;
  for (let j = 0; j < c.n; j++)
    for (let i = 0; i < c.n; i++) {
      if (!(c.cp[j * c.n + i]! > NEGLIGIBLE)) continue;
      // the cell's centre, widened by a cell: the bilinear sample reaches a cell either side
      const cx = x0 + (i + 0.5) * d;
      const cy = y0 + (j + 0.5) * d;
      if (!box) box = { x0: cx - d, x1: cx + d, y0: cy - d, y1: cy + d };
      else {
        box.x0 = Math.min(box.x0, cx - d);
        box.x1 = Math.max(box.x1, cx + d);
        box.y0 = Math.min(box.y0, cy - d);
        box.y1 = Math.max(box.y1, cy + d);
      }
    }
  return { ...c, x0, y0, echo, box };
}

/** Bilinear sample of the cold field at a storm-frame point (km): [fraction, outflow u, v]. */
export function sampleGroundCold(c: ColdField & { x0: number; y0: number }, x: number, y: number): [number, number, number] {
  const fx = (x - c.x0) / c.d - 0.5;
  const fy = (y - c.y0) / c.d - 0.5;
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= c.n - 1 || j >= c.n - 1) return [0, 0, 0];
  const tx = fx - i;
  const ty = fy - j;
  const k = j * c.n + i;
  const bl = (g: Float32Array) => (g[k]! * (1 - tx) + g[k + 1]! * tx) * (1 - ty) + (g[k + c.n]! * (1 - tx) + g[k + c.n + 1]! * tx) * ty;
  return [bl(c.cp), bl(c.ou), bl(c.ov)];
}

/**
 * The ground wind at a storm-frame point (km), storm-frame axes (m/s): the inflow, replaced by the
 * forward-flank outflow under the rain (the cold pool, STORM-10's rule) and by the RFD's surge
 * behind the hook. `cold`: the ground's cold pool (null: none).
 */
export function surfaceWind(x: number, y: number, st: StormState, cold: (ColdField & { x0: number; y0: number }) | null): [number, number] {
  return surfaceWindKind(x, y, st, cold)[0];
}

/** The ground wind and its kind (Spec 11 v2.2: the largest of the three weights, the air masses
 *  bounded by the gust fronts). */
export function surfaceWindKind(x: number, y: number, st: StormState, cold: (ColdField & { x0: number; y0: number }) | null): [[number, number], StormWindKind] {
  frontPlace(x, y, st.sk.ffgf, 1);
  const sF = FRONT.s;
  frontPlace(x, y, st.sk.rfgf, -1);
  const sR = FRONT.s;
  const aR = FRONT.a;
  const s1 = FRONT.s1;
  let u = INFLOW[0];
  let v = INFLOW[1];
  // cold air only behind a gust front; behind the rear-flank one it is the RFD's
  let cp = 0;
  if (cold) {
    const c = sampleGroundCold(cold, x, y);
    cp = c[0] > 0 ? c[0] * frontGate(Math.max(sF, sR)) : 0;
    u = (1 - cp) * u + cp * c[1];
    v = (1 - cp) * v + cp * c[2];
  }
  const r = frontGate(sR - sF);
  // the RFD's surge along its gust front replaces it as the RFD develops
  const gR = frontGate(sR);
  const w = gR > 0 ? rfdAlongFront(aR, s1) * gR * (st.rfdWindK ?? 1) : 0;
  const g = STORM_SURFACE.rfdGust * st.preset.rfdK;
  const wi = (1 - w) * (1 - cp);
  const wo = (1 - w) * cp * (1 - r);
  const wr = w + (1 - w) * cp * r;
  const kind: StormWindKind = wr >= wi && wr >= wo ? KIND_RFD : wo > wi ? KIND_OUTFLOW : KIND_INFLOW;
  return [[(1 - w) * u + w * g * RFD_UNIT[0], (1 - w) * v + w * g * RFD_UNIT[1]], kind];
}

/** Build the grid for the storm state `st` at sim time t (s), with the ground's cold pool (the
 *  sim rebuilds it less often, Spec 11 v2.1). Nodes outside the cold pool's box and the RFD's
 *  footprint are the inflow, to within 0.01 m/s. */
export function buildSurfaceGrid(st: StormState, t: number, version: number, nearKm = 0, cold: GroundCold = groundCold(st, t)): SurfaceGrid {
  const d = STORM_SURFACE.d;
  const n = Math.round(STORM_SURFACE.size / d) + 1;
  const x0 = -STORM_SURFACE.size / 2;
  const y0 = -STORM_SURFACE.size / 2;
  const u = new Float32Array(n * n).fill(INFLOW[0]);
  const v = new Float32Array(n * n).fill(INFLOW[1]);
  const kind = new Uint8Array(n * n); // KIND_INFLOW
  // the nodes to compute: the cold pool's box and the RFD's footprint (its weight over NEGLIGIBLE)
  const dev = st.rfdWindK ?? 1;
  let bx0 = Infinity;
  let bx1 = -Infinity;
  let by0 = Infinity;
  let by1 = -Infinity;
  if (dev > NEGLIGIBLE) {
    // v2.2: the surge's weight is over NEGLIGIBLE only where ((a − a₀)/L_a)² + ((s − s₀)/L_s)² ≤ q,
    // so within s₀ + L_s·√q of the front's stretch a₀ ± L_a·√q
    // a rectangle in the first leg's coordinates: a₀ ± L_a·√q down it, s₀ ± L_s·√q across
    const p = STORM_SURFACE;
    const q = Math.sqrt(Math.log(dev / NEGLIGIBLE));
    const [ax, ay] = st.sk.rfgf[0]!;
    const [bx, by] = st.sk.rfgf[1]!;
    const L = Math.hypot(bx - ax, by - ay) || 1;
    const ux = (bx - ax) / L;
    const uy = (by - ay) / L;
    for (const a of [p.rfdAlong - p.rfdAlongL * q, p.rfdAlong + p.rfdAlongL * q])
      for (const s of [p.rfdBehind - p.rfdBehindL * q, p.rfdBehind + p.rfdBehindL * q]) {
        // the cold side is to the right looking down the front: (uy, −ux)
        const x = ax + a * ux + s * uy;
        const y = ay + a * uy - s * ux;
        bx0 = Math.min(bx0, x);
        bx1 = Math.max(bx1, x);
        by0 = Math.min(by0, y);
        by1 = Math.max(by1, y);
      }
  }
  if (cold.box) {
    bx0 = Math.min(bx0, cold.box.x0);
    bx1 = Math.max(bx1, cold.box.x1);
    by0 = Math.min(by0, cold.box.y0);
    by1 = Math.max(by1, cold.box.y1);
  }
  const i0 = Math.max(0, Math.floor((bx0 - x0) / d));
  const i1 = Math.min(n - 1, Math.ceil((bx1 - x0) / d));
  const j0 = Math.max(0, Math.floor((by0 - y0) / d));
  const j1 = Math.min(n - 1, Math.ceil((by1 - y0) / d));
  // the hot zone (v2.1): the nodes at U_hot or more, and the largest speed near the tornado
  const [tx, ty] = st.torPos;
  const near2 = (nearKm + d) ** 2;
  let nearMax = INFLOW[0] ** 2 + INFLOW[1] ** 2; // every node not computed is the inflow
  let hn = 0;
  let hx = 0;
  let hy = 0;
  const hot2 = STORM_SURFACE.hot ** 2;
  for (let j = j0; j <= j1; j++) {
    const y = y0 + j * d;
    for (let i = i0; i <= i1; i++) {
      const x = x0 + i * d;
      const [w, k] = surfaceWindKind(x, y, st, cold);
      const q = j * n + i;
      u[q] = w[0];
      v[q] = w[1];
      kind[q] = k;
      const s2 = w[0] * w[0] + w[1] * w[1];
      if ((x - tx) ** 2 + (y - ty) ** 2 <= near2 && s2 > nearMax) nearMax = s2;
      if (s2 >= hot2) {
        hn++;
        hx += x;
        hy += y;
      }
    }
  }
  let hot: SurfaceGrid["hot"] = null;
  if (hn > 0) {
    hx /= hn;
    hy /= hn;
    let r2 = 0;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const q = j * n + i;
        if (u[q]! * u[q]! + v[q]! * v[q]! >= hot2) r2 = Math.max(r2, (x0 + i * d - hx) ** 2 + (y0 + j * d - hy) ** 2);
      }
    // + one cell: the field between a hot node and its cooler neighbours can reach U_hot
    hot = { x: hx, y: hy, r: Math.sqrt(r2) + d };
  }
  return { version, x0, y0, d, n, u, v, kind, hot, nearMax: Math.sqrt(nearMax) };
}

/** Sender side (Spec 08): the grid when it is new to the receiver, else a reference. */
export class SurfaceSender {
  private sent = -1;
  /** The tornado state to post: its storm's grid replaced by a reference once sent. */
  pack<T extends { storm?: StormSurface }>(s: T): T {
    if (!s.storm) return s;
    if (s.storm.grid.version === this.sent) return { ...s, storm: { ...s.storm, grid: { ref: s.storm.grid.version } as unknown as SurfaceGrid } };
    this.sent = s.storm.grid.version;
    return s;
  }
  reset(): void {
    this.sent = -1;
  }
}

/** Receiver side: the last grid received. */
export class SurfaceCache {
  private last: SurfaceGrid | null = null;
  resolve<T extends { storm?: StormSurface }>(s: T): T {
    if (!s.storm) return s;
    const g = s.storm.grid as SurfaceGrid | { ref: number };
    if ("ref" in g) {
      if (!this.last || this.last.version !== g.ref) throw new Error(`storm surface grid ${g.ref} was never received`);
      return { ...s, storm: { ...s.storm, grid: this.last } };
    }
    this.last = g;
    return s;
  }
}
