/**
 * Spec 11: the storm at a point of its life: the preset scaled by how far the storm has grown (or
 * decayed), the wall cloud fitted round the sim's tornado, and what the radar's lowest tilt sees.
 * Moved from the storm POC (simStorm.ts `buildState`) unchanged, except that the sim tornado's core
 * radius is passed in (metres, SI at the boundary) instead of read from `window.sim`.
 */
import type { Growth, SimpleGrowth } from "./lifecycle";
import { STORM_MOTION, stormState, type Preset, type StormState } from "./structure";

/** `life`: the wall cloud/tornado stage 0..1; `baseHKm`: the rain-free base (km); `torRMaxM`: the
 *  sim tornado's core radius (m); `torPosKm`: the sim's tornado offset in the storm frame (km,
 *  Spec 11 v2.0), default the storm model's own drift. */
export function stormAt(g: Growth, life: number, preset: Preset, baseHKm: number, torRMaxM: number, torPosKm?: [number, number]): { pm: Preset; st: StormState } {
  const pm: Preset = {
    ...preset,
    baseH: baseHKm,
    coreAmp: preset.coreAmp * g.precipK,
    hookAmp: preset.hookAmp * g.mesoK * (1 - g.decay),
    width: preset.width * (0.5 + 0.5 * g.organise) * (1 + 0.35 * g.decay), // narrow when young; spreading out in decay
    // the young storm's rain falls from its own tower; the core moves downstream as it organises
    coreDist: preset.coreDist * (0.25 + 0.75 * g.organise),
    coreOff: preset.coreOff * (0.2 + 0.8 * g.organise),
    flank: preset.flank * g.flankK,
    striation: preset.striation * g.mesoK,
    towerScale: preset.towerScale * g.towerK,
  };
  const st: StormState = stormState(life, pm, torPosKm);
  // A wall cloud is several times wider than the tornado it makes: it grows with the sim
  // tornado's core radius so the funnel (flaring to ~1.3 R) always fits inside it, with a
  // margin, on the side nearest the tornado (fixed at 2.8 km across, a 500 m wedge's funnel
  // stuck out of its side). Normal-sized tornadoes leave it as it was.
  const rk = torRMaxM / 1000;
  const [wcx, wcy] = st.sk.wall;
  const dW = Math.hypot(st.torPos[0] - wcx, st.torPos[1] - wcy);
  st.sk.wall[2] = Math.max(st.sk.wall[2], dW + 1.3 * rk + 0.2);
  st.slotK = g.mesoK * (1 - g.decay);
  // the parcel life cycle develops the RFD (and its clear slot) before the tornado, as in real
  // storms; at up to 60 % until the tornado's own stage takes over
  st.rfdK = 0.6 * ((g as Partial<SimpleGrowth>).rfd ?? 0);
  // What the radar's lowest tilt (~0.6 km) sees. The mesocyclone forms aloft first (the
  // tower's rotation, mesoK); at low levels only weak, broad rotation until the RFD and the
  // outflow develop and the low-level mesocyclone forms (rfd stage, wall cloud), shortly
  // before the tornado; it all fades as the storm decays.
  const rfdDev = Math.max((g as Partial<SimpleGrowth>).rfd ?? g.mesoK, st.wallGrow);
  st.lowMesoK = g.mesoK * (0.3 + 0.7 * rfdDev) * (1 - g.decay);
  st.rfdWindK = rfdDev * (1 - g.decay);
  if (g.surge > 0) {
    // decay: the outflow surges out ahead, the rear-flank gust front along the storm's motion,
    // the forward-flank one toward the inflow side, undercutting the updraft
    const ml = Math.hypot(STORM_MOTION[0], STORM_MOTION[1]);
    const m = [STORM_MOTION[0] / ml, STORM_MOTION[1] / ml];
    st.sk.rfgf = st.sk.rfgf.map((q, i) => [q[0] + m[0]! * g.surge * (0.3 + 0.7 * (i / 4)), q[1] + m[1]! * g.surge * (0.3 + 0.7 * (i / 4))] as [number, number]);
    st.sk.ffgf = st.sk.ffgf.map((q, i) => [q[0] + m[1]! * g.surge * 0.5 * (i / 3), q[1] - m[0]! * g.surge * 0.5 * (i / 3)] as [number, number]);
  }
  return { pm, st };
}
