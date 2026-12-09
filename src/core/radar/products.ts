/**
 * Spec 20: the radar's lowest tilt, product by product, from the sim's state (the storm's
 * precipitation grid and wind, the sim's tornado, its lofted debris). Pure: no canvas, no DOM; it
 * runs in a worker (src/sim/radarWorker.ts). Moved from the storm POC (radar.ts) with its
 * algorithms and constants unchanged; the scope is drawn north-up (Spec 20 Decisions).
 */
import { coldPool } from "../storm/coldPool";
import { fbm2, PGRID, sampleGrid, STORM_MOTION, windBase, windTor, type StormState } from "../storm";

export type RadarMode = "Reflectivity" | "Velocity" | "Storm-relative velocity" | "Correlation coefficient";

// Correlation coefficient (ρhv), as the NWS/GR dual-pol scale draws it: blues low (debris,
// insects), green 0.75-0.8, yellow 0.85-0.9, orange-red 0.93-0.95, dark red to magenta for rain
// (0.97-0.99), pink at 1, near-white above it (noisy weak-echo estimates).
const CC_TABLE: [number, [number, number, number]][] = [
  [0.0, [20, 15, 60]], [0.3, [35, 30, 140]], [0.5, [45, 70, 205]], [0.65, [70, 160, 230]], [0.75, [60, 190, 90]],
  [0.8, [120, 215, 50]], [0.85, [215, 225, 45]], [0.9, [250, 190, 35]], [0.93, [245, 120, 30]], [0.95, [225, 40, 30]],
  [0.97, [165, 12, 40]], [0.985, [125, 12, 75]], [0.995, [160, 35, 135]], [1.0, [235, 160, 215]], [1.05, [255, 235, 250]],
];

/** Lofted tornado debris as the radar sees it (src/core/radar/debris.ts bins the sim's flying pieces):
 *  per 2D cell (storm-relative km), the summed effective backscatter cross-section (m²) of the
 *  pieces, each already weighted by where it sits in the beam's vertical pattern (debrisBeamWeight). */
export interface DebrisEcho { grid: Float32Array; x0: number; y0: number; size: number; n: number }
const ELEV = (0.5 * Math.PI) / 180; // the lowest tilt
const BEAM_W = (0.95 * Math.PI) / 180; // half-power beam width
/** Beam centre height (km) at range r (km): the 0.5° tilt over the 4/3-earth (standard refraction). */
export const beamHeightKm = (r: number): number => r * Math.sin(ELEV) + (r * r) / (2 * (4 / 3) * 6371);
/** The beam's vertical Gaussian (sigma, km) at range r. */
export const beamSigmaKm = (r: number): number => (r * BEAM_W) / 2.355;
/** The weakest echo the radar detects at range r (km), dBZ: about -7.5 dBZ at 50 km for a
 *  WSR-88D, falling off as r². */
export const mdsDbz = (r: number): number => -7.5 + 20 * Math.log10(Math.max(r, 1) / 50);
/** Top of the convective boundary layer the insects fill (km). */
const BL_TOP = 1.5;
function erf(x: number): number {
  // Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}
/** How much of a piece at height h (km), range r (km), the beam sees (its vertical pattern, 0..1). */
export const debrisBeamWeight = (h: number, r: number): number => Math.exp(-0.5 * ((h - beamHeightKm(r)) / beamSigmaKm(r)) ** 2);
// Ze (mm⁶/m³) from the backscatter per volume η (1/m): λ⁴η / (π⁵|K|²) at S band (λ 10.7 cm, |K|² 0.93)
const ZE_PER_ETA = (0.107 ** 4 / (Math.PI ** 5 * 0.93)) * 1e18;

const Z_TABLE: [number, [number, number, number]][] = [
  [5, [4, 233, 231]], [10, [1, 159, 244]], [15, [3, 0, 244]], [20, [2, 253, 2]], [25, [1, 197, 1]],
  [30, [0, 142, 0]], [35, [253, 248, 2]], [40, [229, 188, 0]], [45, [253, 149, 0]], [50, [253, 0, 0]],
  [55, [212, 0, 0]], [60, [188, 0, 0]], [65, [248, 0, 253]], [70, [152, 84, 198]], [75, [253, 253, 253]],
];

// Velocity, m/s: inbound greens, outbound reds (NWS-style), grey near zero.
const V_TABLE: [number, [number, number, number]][] = [
  [-60, [2, 252, 2]], [-45, [1, 228, 1]], [-35, [1, 197, 1]], [-25, [7, 172, 4]], [-15, [6, 143, 3]],
  [-6, [4, 114, 2]], [-1.5, [124, 151, 123]], [1.5, [152, 119, 119]], [6, [137, 0, 0]], [15, [162, 0, 0]],
  [25, [185, 0, 0]], [35, [216, 0, 0]], [45, [239, 0, 0]], [60, [254, 0, 0]],
];

function smooth01(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
/** A colour scale read continuously (velocity: the real scales step every 1-2 kt, near-continuous). */
function lerpTable(table: [number, [number, number, number]][], v: number): [number, number, number] {
  if (v <= table[0]![0]) return table[0]![1];
  for (let i = 1; i < table.length; i++) {
    const [z1, c1] = table[i]!;
    if (v < z1) {
      const [z0, c0] = table[i - 1]!;
      const t = (v - z0) / (z1 - z0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return table[table.length - 1]![1];
}
function lookup(table: [number, [number, number, number]][], v: number): [number, number, number] {
  let c = table[0]![1];
  for (const [z, rgb] of table) if (v >= z) c = rgb;
  return c;
}

export const RADAR_SPAN_KM = 32;
export const GATE = 0.25; // km
export const BEAM = (0.5 * Math.PI) / 180; // azimuth sampling (super-resolution: 0.5°)
// The beam a bin measures is wider than the bin: a WSR-88D's half-power width is 0.95° (~1.0°
// effective while the antenna turns), Gaussian across, and a pulse averages its 250 m in range.
// Velocity is the reflectivity-weighted mean over that volume (each bin used to read the wind at
// its centre point, so a 400 m tornado landed in one bin or slipped between two, not a couplet).
const BEAM_SIGMA = ((1.0 / 2.355) * Math.PI) / 180; // rad
const AZ_OFF = [-2, -1, 0, 1, 2].map((k) => k * BEAM_SIGMA * 0.9);
const AZ_W = AZ_OFF.map((a) => Math.exp(-0.5 * (a / BEAM_SIGMA) ** 2));
const RG_OFF = [-GATE / 3, 0, GATE / 3];
// Velocity folding: a pulse radar measures radial velocity only within ±V_N, the Nyquist velocity
// (λ·PRF/4; a WSR-88D's lowest Doppler cut, λ 10.7 cm at ~1000 Hz, gives ~27 m/s): faster winds
// fold over to the other end of the scale. The radar's dealiasing unfolds them by continuity with
// neighbouring bins (continuity); where a tornado's winds jump by more than V_N from every
// neighbour, the unfolding fails and the fold shows (a bright inbound next to bright outbound
// turned the wrong colour), as in real violent-tornado couplets.
export const V_NYQ = 27; // m/s
function binHash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** The scope's centre, storm frame (km). */
export const RADAR_CENTER: [number, number] = [3, 4];



/** One scan: everything the radar reads (structured-cloneable, for the worker). */
export interface RadarScan {
  /** The storm's radar echo (precipitation grid, PGRID layout) and clear slot. */
  echo: Float32Array;
  slot?: Float32Array;
  st: StormState;
  mode: RadarMode;
  /** The site, storm frame (km). */
  site: [number, number];
  debris?: DebrisEcho;
  /** The storm frame's turn from north-up (rad): storm = R(rot)·(east, north). */
  rot: number;
  W: number;
  H: number;
}

/** The scope's pixels (RGBA, W × H, north-up), centred on RADAR_CENTER, RADAR_SPAN_KM across. */
/** Fold a radial velocity into ±V_NYQ (m/s). */
export function foldVelocity(v: number): number {
  return v - 2 * V_NYQ * Math.round(v / (2 * V_NYQ));
}
/** Unfold a measured (folded) velocity by continuity: the unfolding closest to any neighbour. */
export function unfoldVelocity(folded: number, neighbours: readonly number[]): number {
  let best = folded, bestD = Infinity;
  for (let n = -3; n <= 3; n++) {
    const cand = folded + 2 * V_NYQ * n;
    let d = Infinity;
    for (const q of neighbours) d = Math.min(d, Math.abs(cand - q));
    if (d < bestD - 1e-6) { bestD = d; best = cand; }
  }
  return best;
}

/**
 * The scope's pixels. `values` (optional, W × H): each pixel's product value (dBZ, m/s or ρhv),
 * NaN where the product shows no data.
 */
export function radarPixels(scan: RadarScan, out?: Uint8ClampedArray, values?: Float32Array): Uint8ClampedArray {
  const { echo: grid, slot, st: s, mode, site, debris, W, H } = scan;
  const img = out ?? new Uint8ClampedArray(W * H * 4);
  const km = RADAR_SPAN_KM / W;
  // north-up: the scope's pixels are east/north; the storm frame is turned by `rot` from them
  // (storm = R(rot)·world), and the bins are cut in true azimuth
  const cr = Math.cos(scan.rot), sr = Math.sin(scan.rot);
  const azq = (ia: number): number => (ia + 0.5) * BEAM + scan.rot;
  const vCache = new Map<number, number>(); // per bin: its pixels share one displayed velocity
  const tCache = new Map<number, number>();
  /** The true ground-relative radial velocity a bin's beam volume averages (m/s): the beam pattern
   *  across, the pulse along, weighted by the echo (rain fills it). */
  const trueV = (ia: number, ib: number): number => {
    const key = ia * 4096 + ib;
    const c0 = tCache.get(key);
    if (c0 !== undefined) return c0;
    const rq = (ib + 0.5) * GATE, aq = azq(ia);
    let sv = 0, sw = 0;
    for (let a = 0; a < AZ_OFF.length; a++) {
      const ab = aq + AZ_OFF[a]!;
      const cb = Math.cos(ab), snb = Math.sin(ab);
      for (const dr of RG_OFF) {
        const px = site[0] + (rq + dr) * cb, py = site[1] + (rq + dr) * snb;
        const w = AZ_W[a]! * (0.05 + Math.min(1, sampleGrid(grid, px, py)));
        const [u, v] = windBase(px, py, s, coldAt);
        const [ut, vt] = windTor(px, py, s);
        sv += w * ((u + ut) * cb + (v + vt) * snb);
        sw += w;
      }
    }
    // turbulence the pulse volume resolves: eddies of 1-5 km, ~2 m/s in the inflow, stronger in
    // the outflow and round the mesocyclone (sheared, gusty air), as radial-velocity texture
    const gx = site[0] + rq * Math.cos(aq), gy = site[1] + rq * Math.sin(aq);
    const amp = 2 + 4 * Math.exp(-(gx * gx + gy * gy) / 40) + 3 * Math.exp(-((gx - 6) ** 2 + (gy - 8) ** 2) / 60);
    const r = sv / sw + amp * 2.4 * (fbm2(gx * 0.9 + 37, gy * 0.9 - 11, 3) - 0.5);
    tCache.set(key, r);
    return r;
  };
  // Debris reflectivity per bin (linear Ze): the debris cross-section over the beam's footprint
  // (azimuth pattern x pulse), per unit of the beam's vertical depth: η = Σσ / volume.
  // The cold pool: rain-cooled air under the rain, ~1 km deep, spread out to a gust front a few
  // km beyond the rain's edge. From the echo smoothed over ~3 km: its edge (the gust front) a
  // sharp wind shift where that falls below light rain; inside, ~9 m/s outward from the heavier
  // rain (down the smoothed field's gradient) plus a drift toward the mesocyclone's low.
  const cold = mode === "Velocity" || mode === "Storm-relative velocity" ? coldPool(grid) : null;
  const coldAt = (x: number, y: number): [number, number, number] => {
    if (!cold) return [0, 0, 0];
    const i = Math.min(cold.n - 1, Math.max(0, Math.floor((x - PGRID.x0) / cold.d)));
    const j = Math.min(cold.n - 1, Math.max(0, Math.floor((y - PGRID.y0) / cold.d)));
    const k = j * cold.n + i;
    return [cold.cp[k]!, cold.ou[k]!, cold.ov[k]!];
  };
  const dCache = new Map<number, number>();
  const cCache = new Map<number, number>(); // clear-air echo per bin
  const debrisZ = (ia: number, ib: number): number => {
    if (!debris) return 0;
    const key = ia * 4096 + ib;
    const c0 = dCache.get(key);
    if (c0 !== undefined) return c0;
    const rq = (ib + 0.5) * GATE, aq = azq(ia);
    const cell = debris.size / debris.n; // km
    let sd = 0, sw = 0;
    for (let a = 0; a < AZ_OFF.length; a++) {
      const ab = aq + AZ_OFF[a]!;
      for (const dr of RG_OFF) {
        const px = site[0] + (rq + dr) * Math.cos(ab), py = site[1] + (rq + dr) * Math.sin(ab);
        const ci = Math.floor((px - debris.x0) / cell), cj = Math.floor((py - debris.y0) / cell);
        const sig = ci >= 0 && cj >= 0 && ci < debris.n && cj < debris.n ? debris.grid[cj * debris.n + ci]! : 0;
        sd += AZ_W[a]! * (sig / (cell * 1000) ** 2); // m² of cross-section per m² of ground
        sw += AZ_W[a]!;
      }
    }
    const eta = sd / sw / (Math.sqrt(2 * Math.PI) * beamSigmaKm(rq) * 1000); // 1/m
    const z = eta * ZE_PER_ETA;
    dCache.set(key, z);
    return z;
  };
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const de = (i - W / 2) * km, dn = -(j - H / 2) * km;
      const x = RADAR_CENTER[0] + cr * de - sr * dn;
      const y = RADAR_CENTER[1] + sr * de + cr * dn;
      // Polar geometry: the field as the radar samples it, in 0.5° x 250 m range-azimuth bins
      // (edges step in small arcs along the beam, not a Cartesian staircase)
      const rx = x - site[0];
      const ry = y - site[1];
      const rr = Math.hypot(rx, ry);
      const az = Math.atan2(ry, rx);
      const ib = Math.floor(rr / GATE), ia = Math.floor((az - scan.rot) / BEAM);
      const rq = (ib + 0.5) * GATE, aq = azq(ia);
      const ca = Math.cos(aq), sa = Math.sin(aq);
      const gx = site[0] + rq * ca;
      const gy = site[1] + rq * sa;
      const P = sampleGrid(grid, gx, gy);
      // (shaders.ts rainSigma uses the same echo -> dBZ mapping for the rain's opacity)
      let dbz = P > 0 ? 8 + 62 * (1 - Math.exp(-1.5 * P)) : -10;
      const hb = binHash(ib, ia);
      // measurement noise of a few dB per bin
      if (dbz > 0) dbz += (hb - 0.5) * 9; // (bin-to-bin speckle, as real reflectivity is grainy)
      // three-body scatter spike: a 60+ dBZ hail core throws a faint 5-20 dBZ spike radially away
      // from the radar, beyond the core
      // (the rain's own echo, before the debris, the spike and the non-weather returns: for CC)
      const dbzRain = dbz;
      let other = 0; // 1 TBSS spike, 2 speckle, 3 clear air (non-weather: low CC)
      if (dbz < 22 && rr > 20) {
        for (let d = 1; d <= 12; d += 0.5) {
          const Ph = sampleGrid(grid, site[0] + (rq - d) * ca, site[1] + (rq - d) * sa);
          if (Ph > 1.6) { const t = 20 - 1.3 * d + (hb - 0.5) * 4; if (t > dbz) { dbz = t; other = 1; } break; }
        }
      }
      // lofted debris adds its own echo (the "debris ball" at the tornado)
      const zD = debrisZ(ia, ib);
      const zR = dbz > -10 ? 10 ** (dbz / 10) : 0;
      if (zD > 0) dbz = 10 * Math.log10(zR + zD);
      // background: scattered weak speckle
      if (dbz < 5 && hb > 0.9975) { dbz = 5 + 10 * binHash(ia, ib); other = 2; }
      // Clear-air echo: insects carried in the warm boundary layer, everywhere, not tied to the
      // storm (they are there before it forms), about -3 to +7 dBZ (a texture fixed to the
      // ground), and only the part of the beam still inside the ~1.5 km layer sees them. It shows
      // where it beats the radar's noise floor, so it thins out with range; rain hides it.
      const floor = mdsDbz(rr) + 3;
      if (dbz < floor) {
        const ck = ia * 4096 + ib;
        let zc = cCache.get(ck);
        if (zc === undefined) {
          const hB = beamHeightKm(rq), sB = beamSigmaKm(rq);
          const fill = 0.5 * (1 + erf((BL_TOP - hB) / (Math.SQRT2 * sB)));
          // the clear slot is the RFD's air, partly brought down from aloft: somewhat fewer insects
          const sl = slot ? Math.min(1, sampleGrid(slot, gx, gy)) : 0;
          zc = 2 + 14 * (fbm2((gx - site[0]) * 0.35, (gy - site[1]) * 0.35, 3) - 0.5) + 10 * Math.log10(Math.max(fill * (1 - 0.5 * sl), 1e-6));
          cCache.set(ck, zc);
        }
        if (zc >= floor && zc > dbz) { dbz = zc; other = 3; }
      }
      let c: [number, number, number] | null = null;
      let val = NaN;
      if (mode === "Reflectivity") {
        if (dbz >= 5) { c = lookup(Z_TABLE, dbz); val = dbz; }
      } else if (mode === "Correlation coefficient") {
        if (dbz >= floor) {
          // ρhv (NWS dual-pol guidance; Ryzhkov et al. 2005 for debris): rain 0.97-0.99, smooth;
          // hail shafts (the strongest cores) down to ~0.93, in patches; debris, tumbling pieces of
          // every shape, 0.2-0.7; insects and other non-weather returns noisy anywhere from 0.2 to
          // 0.9. A mixed volume weights each by its echo. The estimate itself gets noisier as the
          // signal nears the noise floor, so weak echo and echo edges speckle, some above 1.
          const hc = binHash(ia + 11, ib + 5);
          let rho: number;
          if (other > 0) rho = other === 1 ? 0.5 + 0.4 * hc : 0.15 + 0.75 * hc;
          else {
            const rhoR = 0.985 - 0.05 * smooth01(57, 67, dbzRain) * (0.4 + 1.2 * hc);
            const rhoD = 0.3 + 0.1 * binHash(ia + 3, ib + 17); // debris alone: consistently low (the debris signature is < 0.8, lowest at its core)
            const zr = dbzRain > -10 ? 10 ** (dbzRain / 10) : 0;
            rho = (zr * rhoR + zD * rhoD) / Math.max(zr + zD, 1e-9);
          }
          const snr = dbz - mdsDbz(rr);
          const sd = 0.0025 + 0.5 / (1 + 10 ** (snr / 10));
          rho += (binHash(ia + 7, ib + 29) + binHash(ia + 41, ib + 3) - 1) * 2.45 * sd;
          c = lookup(CC_TABLE, rho);
          val = rho;
        }
      } else if (dbz >= floor) {
        const key = ia * 4096 + ib;
        let vr = vCache.get(key);
        if (vr === undefined) {
          // measured (folded into ±V_N), then unfolded by continuity with the neighbouring bins
          // (along and across the beam): the unfolding that best matches one of them wins, so a
          // couplet whose bin-to-bin jump stays under V_N is recovered, and one that jumps more than
          // that in every direction keeps its fold
          // the estimate's own noise (spectrum width, few pulses): ~1 m/s in strong echo, several
          // m/s in weak clear-air echo near the noise floor
          const snrV = dbz - mdsDbz(rr);
          const sdV = 1 + 8 / (1 + 10 ** ((snrV - 3) / 10));
          const vT = trueV(ia, ib) + (binHash(ia + 13, ib + 71) + binHash(ia + 59, ib + 23) - 1) * 2.45 * sdV;
          const folded = foldVelocity(vT);
          vr = unfoldVelocity(folded, [trueV(ia - 1, ib), trueV(ia + 1, ib), trueV(ia, ib - 1), trueV(ia, ib + 1)]);
          if (mode === "Storm-relative velocity") vr -= STORM_MOTION[0] * Math.cos(aq) + STORM_MOTION[1] * Math.sin(aq);
          vCache.set(key, vr);
        }
        c = lerpTable(V_TABLE, vr);
        val = vr;
      }
      if (values) values[j * W + i] = val;
      const k = (j * W + i) * 4;
      const [r, g, b] = c ?? [12, 14, 18];
      img[k] = r;
      img[k + 1] = g;
      img[k + 2] = b;
      img[k + 3] = 255;
    }
  }
  return img;
}
