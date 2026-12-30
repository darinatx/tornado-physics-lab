/**
 * Spec 11: the low-level precipitation field (one source for the rain, the clear slot, the cold
 * pool and the radar), and its grid. Moved from the storm POC (model.ts) unchanged.
 */
import { fbm2 } from "./noise";
import type { StormState } from "./structure";

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Low-level precipitation intensity, 0..~1.5. Built like a real classic-supercell echo:
 * a hail core hugging the updraft with a tight gradient on the inflow (south-east) side,
 * a long ragged forward-flank tail downshear, an inflow notch, and a hook that curls
 * cyclonically around the mesocyclone into the tornado. `t` (storm s) drifts the texture.
 */
export function precip(x: number, y: number, s: StormState, t: number): number {
  return precipFields(x, y, s, t)[0];
}

const fields: [number, number, number] = [0, 0, 0];
/**
 * Rain (radar echo) and the clear slot at (x, y), from one hook geometry so the two always line
 * up: the clear slot is the RFD's dry air inside the hook's curl, from the wall cloud's rear edge
 * out past the hook's rain curtain, along the part of the hook that wraps behind the wall cloud.
 */
/** Embedded cells in the forward flank: along, across (km from the core), amplitude, size (km). */
const CORE_CELLS: [number, number, number, number][] = [
  [2.2, -0.9, 0.35, 1.3],
  [4.8, 0.4, 0.28, 1.6],
  [8.0, -0.5, 0.18, 2.0],
  [12.0, 0.6, 0.1, 2.4],
];

/** [radar echo, clear slot, visible rain]: see the visible rain below. */
export function precipFields(x: number, y: number, s: StormState, t: number): [number, number, number] {
  const p = s.preset;
  // Domain warp gives ragged, non-elliptical edges.
  const drift = t * 0.0015;
  const wx = x + 3.5 * (fbm2(x * 0.07 + 11 + drift, y * 0.07 - 4, 3) - 0.5) + 1.2 * (fbm2(x * 0.3 + 5, y * 0.3 + drift, 2) - 0.5);
  const wy = y + 3.5 * (fbm2(x * 0.07 - 7, y * 0.07 + 23 + drift, 3) - 0.5) + 1.2 * (fbm2(x * 0.3 - 9 + drift, y * 0.3 + 2, 2) - 0.5);

  // Forward flank, in axes along the downshear direction (toward NE/NNE) from the core.
  // along the deep-layer shear (~66° from north; the storm moves toward 60°), as the anvil
  // carries the rain downstream (at 33° from north the echo was a narrow NNE band with the hook
  // in line at its tail, not the broad ENE shape with the hook at its south-west corner)
  const ax = 0.91;
  const ay = 0.41;
  const cx = wx - s.sk.core[0];
  const cy = wy - s.sk.core[1];
  const along = cx * ax + cy * ay;
  // > 0: south-east (inflow) side. The tail bends east downstream (comma shape).
  const across = cx * ay - cy * ax - 0.018 * Math.max(along, 0) ** 2; // (curving south downstream, round the notch; more carried the rain and its cloud out from under the anvil)
  // lopsided: a steep edge toward the updraft (behind, along < 0), a long tail downstream
  const alongProf = along < 0 ? Math.exp(-((along / 2.0) ** 2)) : Math.exp(-along / p.tail) * (0.75 + 0.25 * Math.exp(-along / 2.5)); // (a broad 40-50 dBZ forward flank, not a lone core)
  const w = p.width * (1 + 0.09 * Math.max(along, 0));
  // very tight gradient on the inflow (south-east) side, varying along the edge (a uniform strip
  // of stacked colour bands read as contoured)
  const ws = across > 0 ? w * 0.35 * (1 + 0.1 * Math.max(along, 0)) * (0.55 + 0.9 * fbm2(along * 0.22 + 7.1, 3.3 + drift, 2)) : w;
  const acrossProf = Math.exp(-((across / ws) ** 2));
  const ffd = p.coreAmp * alongProf * acrossProf;
  // Hail core packed against the core's south edge, right next to the updraft: the echo maximum
  // sits there, not in the middle of the core (no bullseye).
  const hail = 0.6 * p.coreAmp * Math.exp(-((along + 0.7) ** 2 + (across - 0.45) ** 2) / 1.0);
  // Embedded cells downstream: several maxima and streaks instead of one smooth peak.
  let cells = 0;
  for (const [ca, cc, amp, sz] of CORE_CELLS) cells += amp * Math.exp(-((along - ca) ** 2 + (across - cc) ** 2) / (sz * sz));
  cells *= p.coreAmp;
  // Light rain fringe: broad and ragged downstream and on the north-west side (rain falling out of
  // the anvil), cut off sharply on the inflow side.
  const fw = w * (across > 0 ? 0.5 : 2.0);
  const fringe =
    0.3 * p.coreAmp * smooth(-4, 0, along) * Math.exp(-Math.max(along, 0) / (p.tail * 1.8)) *
    Math.exp(-((across / fw) ** 2)) * smooth(0.35, 0.65, fbm2(x * 0.18 + 31 + drift, y * 0.18 - 17, 3));

  // Hook: grows out of the core's rear (south-west) flank, wide and joined to the core at its root,
  // and spirals cyclonically (round the north, west and south) into the tornado, narrowing as it
  // goes, its tip ending in the tornado itself (a blob, not a ring).
  // Centred on the tornado; the ragged warp fades out close to it so the tip lands there.
  const wk = 0.45 + 0.4 * smooth(0.6, 2.8, Math.hypot(x - s.torPos[0], y - s.torPos[1])); // (ragged to the tip)
  const hx = x + (wx - x) * wk - s.torPos[0];
  const hy = y + (wy - y) * wk - s.torPos[1];
  const r = Math.hypot(hx, hy);
  // its root: a point on the core's rear flank, seen from the tornado
  const rpx = s.sk.core[0] - 1.8 * ax - s.torPos[0];
  const rpy = s.sk.core[1] - 1.8 * ay - s.torPos[1];
  const rootAng = Math.atan2(rpy, rpx);
  const R0 = Math.hypot(rpx, rpy);
  const toNorth = Math.PI / 2 - rootAng; // from the root round to due north
  // (kept positive: with the root due west of the tornado, as while the young storm organises, the
  // wrap went negative and the hook NaN, which blanked the whole echo for a minute and a half)
  // Spec 20 v1.9 (RADAR-16): as drawn and scanned, a Classic storm's hook reaches round to the south while its tornado is mature, its
  // south-east side open; it closes round the tornado as the storm occludes (an HP storm's wraps all the way, as before).
  const drawn = !!s.drawn;
  const open = drawn ? 1 - smooth(1.0, 1.5, p.rainK) : 0;
  const wrap = s.hookWrap - open * 0.28 * Math.PI * (1 - smooth(0.62, 0.9, s.life));
  const K = Math.max(toNorth + Math.max(wrap, 0.01), 0.3); // the whole wrap, root to tip
  let a = Math.atan2(hy, hx) - rootAng; // counter-clockwise from the root
  if (a < 0) a += 2 * Math.PI;
  const k = Math.min(a / K, 1.2);
  const kc = Math.min(k, 1);
  // wide through most of its wrap, then curling in to the tornado at the tip
  // the curl wraps the mesocyclone (~1 km round the tornado at its tip, not a point-vortex spiral
  // into it), broad and rough to the end
  // (bulging out through the middle of its wrap, round the west side: room for the weaker eye
  // inside, the clear slot, between it and the wall cloud)
  const rad = Math.max(R0 * (1 + 0.45 * Math.sin(Math.PI * Math.min(kc * 1.15, 1))) * (1 - Math.pow(kc, 2.4)), 1.0 * smooth(0.5, 1.0, kc));
  const bw = p.hookWidth * (1 - 0.2 * open) * (1.7 - 0.8 * kc);
  const band = Math.exp(-(((r - rad) / bw) ** 2));
  // the root fades in inside the core (no seam where the angle wraps); the tip ends at the tornado
  // Its strength follows the tornado: it fills in as the RFD wraps the rain round the wall cloud
  // before tornadogenesis, is sharpest through formation and the mature stage, and weakens as the
  // RFD occludes the old mesocyclone and the tornado dies (only its wrap grew before, so the
  // hook was biggest after the tornado had gone).
  const hookLife = (0.55 + 0.45 * smooth(0.05, 0.3, s.life)) * (1 - 0.65 * smooth(0.66, 0.95, s.life));
  const hook = p.hookAmp * (1 - 0.22 * open) * hookLife * smooth(0.6, 1.6, R0) * band * smooth(0, 0.14, k) * // (no hook while its root is right at the tornado)
    (1 - smooth(0.92 - 0.2 * open, 1.1, k)) * (1 - 0.35 * kc);

  // Inflow notch: precip-free air feeding the updraft from the south-east.
  const nx = x - 1.6;
  const ny = y + 0.6;
  const notch = 1 - 0.85 * Math.exp(-(nx * nx + ny * ny) / 3.5);
  let bite = 1;
  // and the concave bite it takes out of the storm's south side, between the hook and the forward
  // flank, next to the core (the south edge ran straight from the hook across the storm), once the
  // core has moved off the updraft
  {
    const [ux, uy] = s.sk.updraft;
    const [kx, ky] = s.sk.core;
    const bx = ux + 0.3 * (kx - ux), by = uy + 0.55 * (ky - uy);
    const bd = ((x - bx) ** 2 + (y - by) ** 2) / 1.6;
    bite = 1 - 0.95 * smooth(2.0, 3.5, Math.hypot(kx - ux, ky - uy)) * Math.exp(-bd);
  }
  // Flanking line: new towers along the rear-flank gust front, running south-west from the updraft,
  // each a small 30-45 dBZ cell
  let flankCells = 0;
  s.sk.towers.forEach(([fx, fy, fr], i) => {
    if (i > 2) return;
    const d2 = ((wx - fx) ** 2 + (wy - fy) ** 2) / (0.55 * fr + 0.35) ** 2;
    flankCells += (0.55 - 0.12 * i) * p.flank * Math.exp(-d2);
  });

  // Cellular texture inside the echo.
  const tex = 0.65 + 0.7 * fbm2(x * 0.35 + 3 + drift * 2, y * 0.35 - 9, 4); // (wider swings punched green holes in the body)
  // finer patchiness (~1 km and ~400 m): a smooth field contoured into evenly spaced bands read as
  // onion rings, and the core as one flat plateau
  const tex2 = 0.62 + 0.55 * fbm2(x * 1.1 - 13 + drift * 3, y * 1.1 + 5, 3) + 0.25 * (fbm2(x * 2.6 + 41, y * 2.6 - 7 + drift * 4, 2) - 0.5);

  // No debris term here (Spec 20 v1.4, BL-037): the debris ball comes only from the sim's airborne
  // pieces (src/core/radar/debris.ts), so a tornado with nothing lofted adds no echo.

  // The wall cloud hangs under the rain-free base: the forward flank's rain stops short of it
  // (only the hook wraps round its rear). Without this, the forward flank turned along the shear
  // reached right up to the wall cloud's north-east side and the two merged.
  const [wnx, wny, wnr] = s.sk.wall;
  const dwn = Math.hypot(x - wnx, y - wny);
  // (only once there is a wall cloud: the young storm rains out of its own tower, right where the
  // wall cloud forms later, and the notch erased all of its rain)
  const wallNotch = 1 - 0.9 * s.wallGrow * Math.exp(-((dwn / (wnr + 1.8)) ** 2) * 1.5);
  // the hook's curl wraps a weaker eye over the updraft and wall cloud (the rain-free base there)
  const hookEye = 1 - 0.55 * s.wallGrow * Math.exp(-((dwn / 1.4) ** 2));
  const P = (((ffd + cells + fringe) * notch + hail) * bite * wallNotch * tex + hook * hookEye * (0.8 + 0.4 * tex) + flankCells * tex) * tex2;
  const out = Math.max(P - 0.06, 0);
  fields[0] = out > 0.01 ? out : 0;
  // Visible rain: reflectivity grows with drop diameter^6 but a curtain's opacity only with ~D^2, so
  // the hook and the hail core, a few large drops and stones, are strong on radar but thinner to the
  // eye than their echo (from the radar echo alone, the strong hook hid the clear slot behind the
  // wall cloud).
  const Pv = (((ffd + cells + fringe) * notch + 0.45 * hail) * bite * wallNotch * tex + 0.5 * p.rainK * (1 - Math.min(0.8, 0.8 / p.rainK) * smooth(0.45, 0.9, kc)) * hook * hookEye * (0.8 + 0.4 * tex) + flankCells * tex) * tex2;
  const outV = Math.max(Pv - 0.06, 0);
  fields[2] = outV > 0.01 ? outV : 0;

  // Clear slot: along the hook from west of north round to its tip, wrapping with it; from just
  // outside the wall cloud (unwarped: the wall is drawn unwarped) out past the hook's curtain.
  const [wcx, wcy, wr] = s.sk.wall;
  const dw = Math.hypot(x - wcx, y - wcy) - wr;
  const pastNorth = a - toNorth; // radians of hook past due north (where it wraps behind the wall)
  const onHook = smooth(0.2 * s.hookWrap, 0.4 * s.hookWrap, pastNorth) * (1 - smooth(0.95, 1.1, k));
  // inside the hook's rain curtain (the eye of the curl), not under it: the thick hook's curtain
  // was cleared away where the radar showed its heaviest rain
  const radial = smooth(0.1, 0.5, dw) * (1 - smooth(rad - 0.55 * bw, rad - 0.15 * bw, r));
  // the RFD has descended (with the tornado), or earlier when the life cycle has it develop first
  const rfd = Math.max(smooth(0.12, 0.4, s.life), s.rfdK ?? 0);
  fields[1] = onHook * radial * rfd * (s.slotK ?? 1);
  if (drawn) {
    // the descending air dries the slot's rain: on radar as to the eye
    const dry = 1 - 0.4 * smooth(0.1, 0.5, fields[1]);
    const all = P * dry;
    const e = Math.max(all - 0.06, 0);
    fields[0] = e > 0.01 ? e : 0;
    // Visible rain, from that same echo. The hook's few large drops block 1 / HOOK_THIN of the light other rain of the
    // same echo does: extinction goes with N·D², echo with N·D⁶. In dB, by the curtains' own rule (extinction ∝ Z^0.536):
    // 10·log10(HOOK_THIN) / 0.536. (The hail is left out: it is strong on radar and hardly seen.)
    const hookPart = hook * hookEye * (0.8 + 0.4 * tex) * tex2;
    const share = P > 0 ? hookPart / P : 0;
    const v = Math.max(all - 0.55 * hail * bite * wallNotch * tex * tex2 * dry - 0.06, 0);
    const dbz = echoDbz(v) - share * ((10 * Math.log10(HOOK_THIN)) / 0.536);
    const q = v > 0.01 && dbz > 8 ? -Math.log(1 - (dbz - 8) / 62) / 1.5 : 0;
    fields[2] = q > 0.01 ? q : 0;
  }
  return fields;
}

/** How much less light the hook's large drops block than other rain of the same echo (–, estimate: drops about 1.4 times the usual size). */
const HOOK_THIN = 3;

/** The precip field on a grid, shared by the radar and the 3D rain. */
export const PGRID = { x0: -25, y0: -25, size: 80, n: 400 };

/** `out`: the visible rain (the 3D rain and clouds); `radar`: the echo the radar sees. */
export function precipGrid(s: StormState, t: number, out: Float32Array, slot?: Float32Array, radar?: Float32Array): void {
  const { x0, y0, size, n } = PGRID;
  const d = size / n;
  for (let j = 0; j < n; j++) {
    const y = y0 + (j + 0.5) * d;
    for (let i = 0; i < n; i++) {
      const f = precipFields(x0 + (i + 0.5) * d, y, s, t);
      out[j * n + i] = f[2];
      if (slot) slot[j * n + i] = f[1];
      if (radar) radar[j * n + i] = f[0];
    }
  }
}

/** The radar's reflectivity (dBZ) for the precipitation echo P (Spec 20): -10 with none. */
export function echoDbz(P: number): number {
  return P > 0 ? 8 + 62 * (1 - Math.exp(-1.5 * P)) : -10;
}

export function sampleGrid(g: Float32Array, x: number, y: number): number {
  const { x0, y0, size, n } = PGRID;
  const fx = ((x - x0) / size) * n - 0.5;
  const fy = ((y - y0) / size) * n - 0.5;
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
  const tx = fx - i;
  const ty = fy - j;
  const a = g[j * n + i]!;
  const b = g[j * n + i + 1]!;
  const c = g[(j + 1) * n + i]!;
  const e = g[(j + 1) * n + i + 1]!;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
}
