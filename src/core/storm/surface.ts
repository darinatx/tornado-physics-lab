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
import { RFD_DIR, rfdShape } from "./wind";
import { INFLOW, KIND_INFLOW, KIND_OUTFLOW, KIND_RFD, type StormSurface, type StormWindKind, type SurfaceGrid } from "./surfaceSample";

export * from "./surfaceSample";

const RFD_UNIT: readonly [number, number] = (() => {
  const l = Math.hypot(RFD_DIR[0], RFD_DIR[1]);
  return [RFD_DIR[0] / l, RFD_DIR[1] / l];
})();

/** The ground's cold pool on its own grid (storm frame, km), with the box (km) holding every
 *  cell where it is set (fraction over 1e-4; null: none). */
export type GroundCold = ColdField & { x0: number; y0: number; box: { x0: number; x1: number; y0: number; y1: number } | null };

/** Below this the cold pool's or the RFD's weight changes the wind by under 0.01 m/s: the node is
 *  the inflow (Spec 11 v2.1, the rebuild's cost). */
const NEGLIGIBLE = 2e-4;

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
  return { ...c, x0, y0, box };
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

/** The ground wind and its kind (Spec 11 v2.1: the largest of the three weights). */
export function surfaceWindKind(x: number, y: number, st: StormState, cold: (ColdField & { x0: number; y0: number }) | null): [[number, number], StormWindKind] {
  let u = INFLOW[0];
  let v = INFLOW[1];
  let cp = 0;
  if (cold) {
    const c = sampleGroundCold(cold, x, y);
    cp = c[0];
    u = (1 - cp) * u + cp * c[1];
    v = (1 - cp) * v + cp * c[2];
  }
  // the RFD's surge replaces it within its footprint as the RFD develops
  const w = rfdShape(x, y) * (st.rfdWindK ?? 1);
  const g = STORM_SURFACE.rfdGust * st.preset.rfdK;
  const wi = (1 - w) * (1 - cp);
  const wo = (1 - w) * cp;
  const kind: StormWindKind = w >= wi && w >= wo ? KIND_RFD : wo > wi ? KIND_OUTFLOW : KIND_INFLOW;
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
    const q = Math.log(dev / NEGLIGIBLE); // (x + 0.5)²/6 + (y + 2.2)²/2.5 ≤ q
    bx0 = -0.5 - Math.sqrt(6 * q);
    bx1 = -0.5 + Math.sqrt(6 * q);
    by0 = -2.2 - Math.sqrt(2.5 * q);
    by1 = -2.2 + Math.sqrt(2.5 * q);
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
