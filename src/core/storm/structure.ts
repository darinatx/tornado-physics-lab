/**
 * Spec 11: the storm's structure. A kinematic supercell, storm-relative. Storm frame, km: x east,
 * y north, origin at the low-level mesocyclone (Spec 11 Decisions: km inside the storm module, SI
 * at its boundary). Moved from the storm POC (model.ts) with its algorithms and constants unchanged.
 */
import { STORM_LIFE } from "../../config/storm";

export type PresetName = "LP" | "Classic" | "HP";

export interface Preset {
  baseH: number; // rain-free cloud base, km
  coreAmp: number; // forward-flank core strength
  coreDist: number; // km along the forward-flank gust front from the mesocyclone to the rain core
  coreOff: number; // km from the gust front to the core, on its cool (north) side
  tail: number; // km, e-folding length of the forward-flank tail downshear
  width: number; // km, half-width of the forward flank near the core
  hookAmp: number;
  hookWrap: number; // radians the RFD precip wraps around the meso at maturity
  hookWidth: number; // km
  rainK: number; // visual rain density multiplier
  striation: number; // 0..1 banding on the rotating updraft
  towerScale: number;
  flank: number; // flanking-line strength 0..1
  inflow: number; // low-level inflow cloud (beaver tail, inflow bands): moist inflow 1, dry (LP) little
  // the precipitation cloud: its density, and how much of it is a column hanging from the anvil
  // (LP: the rain falls out of the anvil overhang; there is no low cloud of its own) vs a low mass
  ffc: number;
  ffcTall: number;
  /** Spec 11 v2.0: the RFD's ground gust, × the Classic's (LP's drier, weaker RFD; HP's stronger). */
  rfdK: number;
}

export const PRESETS: Record<PresetName, Preset> = {
  // LP: a dry environment's high base; a small, sculpted, strongly striated updraft; a little rain
  // far downshear under the anvil (often only hail); no hook (its core is ~9 km out, so even a weak
  // one drew a long thin arc round the storm); a short flanking line
  LP: { baseH: 1.9, coreAmp: 0.55, coreDist: 9, coreOff: 4.5, tail: 8, width: 2.5, hookAmp: 0.0, hookWrap: 0.6 * Math.PI, hookWidth: 0.6, rainK: 0.5, striation: 1.0, towerScale: 0.7, flank: 0.35, inflow: 0.15, ffc: 0, ffcTall: 1, rfdK: 0.7 },
  Classic: { baseH: 1.2, coreAmp: 1.5, coreDist: 3.5, coreOff: 2.6, tail: 16, width: 6.0, hookAmp: 1.35, hookWrap: 1.2 * Math.PI, hookWidth: 1.5, rainK: 1.0, striation: 0.45, towerScale: 1.0, flank: 1.0, inflow: 1, ffc: 1, ffcTall: 0, rfdK: 1 },
  // HP: a moist environment's low base; a broad updraft; heavier rain than a Classic close to the
  // updraft, a broad hook wrapping well round the mesocyclone (the kidney-bean echo) so the tornado
  // is rain-wrapped (it was set below the retuned Classic: a weaker hook and core than Classic's)
  HP: { baseH: 0.9, coreAmp: 1.7, coreDist: 2.5, coreOff: 1.8, tail: 20, width: 7.5, hookAmp: 1.8, hookWrap: 1.45 * Math.PI, hookWidth: 2.2, rainK: 1.6, striation: 0.15, towerScale: 1.15, flank: 0.7, inflow: 1.2, ffc: 1.15, ffcTall: 0, rfdK: 1.2 },
};

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Everything the lifecycle drives, from life ∈ [0,1] (≈ 25 storm minutes). */
export interface StormState {
  life: number;
  preset: Preset;
  wallGrow: number; // wall cloud lowering 0..1
  funnelReach: number; // fraction of the way the condensation funnel reaches down
  torStrength: number; // 0..1
  rope: number; // rope-out 0..1
  hookWrap: number; // current radians
  mesoV: number; // m/s
  torV: number; // m/s
  torPos: [number, number]; // km, storm-relative
  /** The sim's tornado as the radar sees it (the storm layer sets it each frame): its live core radius,
   *  outer decay and reach, and spin sense. Absent: the storm model's own (torV, 0.2 km Rankine). */
  tor?: { rMax: number; alpha: number; reach: number; rotation: number };
  stage: string;
  sk: Skeleton;
  slotK?: number; // clear slot strength 0..1 (the whole-storm life cycle fades it in decay)
  rfdK?: number; // 0..1 the RFD's development before the tornado (the simple life cycle's rfd stage)
  /** The radar's lowest tilt (~0.6 km): how far the low-level mesocyclone and the RFD surge have
   *  developed, 0..1 (the life cycle sets them; unset = fully developed). */
  lowMesoK?: number;
  rfdWindK?: number;
  /** Spec 20 v1.9 (RADAR-16): the storm as it is drawn and scanned: a mature Classic storm's hook is open to the south-east, and the rain
   *  one sees follows from the echo. The sim's own storm (cold pool, wet debris) leaves it unset. */
  drawn?: boolean;
}

/**
 * The storm's structure: a few elements every feature is placed from (reference spec,
 * "The structure"). Storm frame, km: x east, y north, origin at the low-level mesocyclone.
 */
export interface Skeleton {
  updraft: [number, number]; // updraft base centre (warm, inflow side of the mesocyclone)
  tilt: [number, number]; // updraft axis offset per km of height (downshear)
  shear: [number, number]; // unit vector: deep-layer shear, the anvil's direction
  ffgf: [number, number][]; // forward-flank gust front, 4 points from the mesocyclone (downshear)
  rfgf: [number, number][]; // rear-flank gust front, 5 points from the mesocyclone (S/SW, wrapping)
  wall: [number, number, number]; // wall cloud centre x, y and radius
  core: [number, number]; // forward-flank rain core
  clear: [number, number, number, number]; // clear slot: inner, outer radius (km), from, to angle (rad, CCW from east)
  towers: [number, number, number, number][]; // flanking-line towers: x, y, radius, top (km)
  inflow: [number, number][]; // beaver tail: broad flat band along the rain's south edge, 5 points from far (E) to near
  bands: [number, number, number, number][]; // inflow bands: outer-end bearing from the updraft (rad, CCW from east), length km, strength 0..1, half-width km
  occl: number; // occlusion 0..1 (late life: the shelf cloud on the gust front)
}

const DEG = Math.PI / 180;
/** A point on the forward-flank gust front, s km from the mesocyclone. */
function ffgfAt(s: number): [number, number] {
  const a = 5 * DEG; // just north of east, bending a little north with distance
  return [s * Math.cos(a), s * Math.sin(a) + 0.012 * s * s];
}

/** `torPos`: the tornado's storm-relative position (km); default the storm model's own drift
 *  (v1.x). Spec 11 v2.0: the sim's offset, so the wall cloud follows the sim's tornado. */
export function skeleton(life: number, p: Preset, torPos: [number, number] = torPosAt(life)): Skeleton {
  const occl = smooth(0.62, 0.9, life);
  const surge = smooth(0.2, 0.45, life); // the RFD surge at tornadogenesis
  const sl = Math.hypot(1, 0.45);
  const shear: [number, number] = [1 / sl, 0.45 / sl];
  const tilt: [number, number] = [shear[0] * 0.32, shear[1] * 0.32];
  const updraft: [number, number] = [1.6, -0.5];
  const ffgf = [0, 4, 8, 14].map(ffgfAt);
  // The RFGF: its outer part (where the flanking line grows) trails straight behind the moving
  // storm (SW for a storm moving NE) and keeps that orientation all its life. Only its inner part
  // next to the mesocyclone swings cyclonically round the south side, with the RFD surge at
  // tornadogenesis and then the occlusion, so the gust front bends there rather than the whole
  // line turning.
  const rfgf: [number, number][] = [[0, 0]];
  let x = 0;
  let y = 0;
  const phiOut = Math.atan2(STORM_MOTION[1], STORM_MOTION[0]) - Math.PI; // behind the storm
  const phiIn = (-115 + 15 * surge + 45 * occl) * DEG; // S-SSW at maturity, toward SE as it wraps
  const bend = [0, 0.55, 1, 1]; // segment 1 follows the wrap, 2 eases out, 3-4 hold the line
  for (let i = 1; i <= 4; i++) {
    const phi = phiIn + (phiOut - phiIn) * bend[i - 1]!;
    x += 3 * Math.cos(phi);
    y += 3 * Math.sin(phi);
    rfgf.push([x, y]);
  }
  // 2.8 km across at towerScale 1: block-like, inside the observed 1-4 km. The tornado hangs
  // from its rear (west) part; when the tornado drifts rearward during occlusion the wall cloud
  // goes with it (the tornado comes from the wall cloud and nowhere else).
  const tor = torPos;
  const wall: [number, number, number] = [0.7 + tor[0], 0.35 + tor[1], 1.4 * p.towerScale];
  const c = ffgfAt(p.coreDist);
  const core: [number, number] = [c[0], c[1] + p.coreOff];
  const clear: [number, number, number, number] = [1.3, 2.6, 175 * DEG, (205 + 60 * surge + 50 * occl) * DEG];
  const f = 0.7 + 0.3 * p.flank;
  const towers = [1, 2, 3, 4].map((i) => {
    const q = rfgf[i]!;
    return [q[0], q[1], (1.5 - 0.2 * i) * f, (8.5 - 1.5 * i) * f] as [number, number, number, number];
  });
  // The inflow band sweeps in from the east-southeast over the inflow side, curling cyclonically
  // (northward) round the updraft into the mesocyclone, rising toward it.
  const inflow: [number, number][] = [[16, 1.5], [11, 0.8], [6.5, 0.1], [3.4, 0.2], [1.2, 1.2]];
  // Inflow bands: low lines of cloud 10-30 km long drawn in toward the updraft from the S and SE.
  // One dominant band, a weaker one and a short fragment; each spirals in cyclonically (its
  // bearing turns CCW by BAND_CURL as it nears the updraft), starting at the edge of the base.
  const bands = ([[-68, 24, 1.0, 0.85], [-92, 15, 0.55, 0.5], [-28, 9, 0.35, 0.4]] as const).map(
    ([deg, len, str, w]) => [deg * DEG, len, str, w] as [number, number, number, number],
  );
  return { updraft, tilt, shear, ffgf, rfgf, wall, core, clear, towers, inflow, bands, occl };
}

/** The tornado's storm-relative position: under the mesocyclone, drifting rearward (NW) into the
 * cold air as the storm occludes. */
function torPosAt(life: number): [number, number] {
  const occl = smooth(0.62, 0.9, life);
  return [-1.6 * occl, 0.9 * occl];
}

/** The wall cloud/tornado stage's name at `life`. */
export function tornadoStage(life: number): string {
  let stage = "Pre-tornadic: wall cloud lowering";
  if (life > 0.2) stage = "Formation: funnel descending";
  if (life > 0.36) stage = "Mature";
  if (life > 0.62) stage = "Occlusion: RFD wrapping around"; // the rope-out starts here (Spec 11 v2.0)
  if (life > 0.8) stage = "Rope-out";
  if (life >= STORM_LIFE.end) stage = "Dissipated"; // (STORM-32)
  return stage;
}

export function stormState(life: number, preset: Preset, torPosKm?: [number, number]): StormState {
  const wallGrow = smooth(0.03, 0.22, life);
  const funnelReach = smooth(0.2, 0.34, life);
  const rope = smooth(0.7, 0.88, life);
  const torStrength = smooth(0.24, 0.4, life) * (1 - smooth(0.86, 0.97, life));
  const occl = smooth(0.62, 0.9, life);
  const hookWrap = preset.hookWrap * (0.35 + 0.65 * smooth(0.08, 0.4, life)) + 0.6 * occl;
  const mesoV = 28 * (0.55 + 0.45 * wallGrow) * (1 - 0.4 * smooth(0.85, 1, life));
  const torV = 85 * torStrength * (1 - 0.45 * rope);
  // Occlusion: the tornado drifts rearward (NW, storm-relative) into the cold air as it ropes out.
  const torPos = torPosKm ?? torPosAt(life);
  const stage = tornadoStage(life);
  return { life, preset, wallGrow, funnelReach, torStrength, rope, hookWrap, mesoV, torV, torPos, stage, sk: skeleton(life, preset, torPos) };
}

/** Inflow band geometry (shared with the shader): inner radius from the updraft and the spiral. */
export const BAND_R0 = 5;
export const BAND_CURL = 0.45; // rad the band's bearing turns, outer end -> inner end
/** A point on inflow band b, s km out from its inner end (storm frame). */
export function bandPoint(up: [number, number], b: [number, number, number, number], s: number): [number, number] {
  const u = Math.min(1, Math.max(0, (b[1] - s) / b[1]));
  const phi = b[0] + BAND_CURL * u * u;
  const r = BAND_R0 + s;
  return [up[0] + r * Math.cos(phi), up[1] + r * Math.sin(phi)];
}

export const STORM_MOTION: [number, number] = [12, 6];

/** Where the radar is put down, km storm-relative (south-west of the storm, ~50 km away). It is then
 *  fixed on the ground (src/sim/radarSite.ts): as the storm moves, its range and bearing from the site change. */
export const RADAR_SITE: [number, number] = [-30, -40];
