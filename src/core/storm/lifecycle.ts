/**
 * Spec 11: the storm's life cycle. A storm clock in minutes drives a few values every feature
 * reads, so the storm grows and decays as one. Moved from the storm POC (lifecycle.ts: the parcel
 * renderer's life cycle `growthSimple` and the mature storm `MATURE`) unchanged.
 */
import { lifeAfter } from "./steering";

export interface Growth {
  min: number;
  stage: string;
  towerTop: number; // km: the updraft tower's top (the tropopause, ~12 km, at maturity)
  towerK: number; // updraft width, x the preset's
  overshoot: number; // 0..1 overshooting top
  anvil: [number, number, number]; // km along the shear from the tower: start, front; upshear lip 0..1
  precipK: number; // echo strength, x the preset's
  rainGround: number; // 0..1: rain has reached the ground (the first echo forms aloft)
  mesoK: number; // mesocyclone strength 0..1 (rotation, striations, hook, clear slot)
  inflowK: number; // inflow bands and beaver tail 0..1
  flankK: number; // flanking line 0..1
  decay: number; // 0..1: outflow-dominant decay
  surge: number; // km the gust fronts have surged ahead of the storm in decay
  towerFade: number; // 1..0: the dying tower's density
  anvilFade: number; // 1..0: the anvil thinning once orphaned
  organise: number; // 0..1: the young storm rains out of its own tower; organised, the core is downstream
  shelf: number; // 0..1 shelf cloud on the surging gust front: peaks mid-decay, gone as the storm dies
  life: number; // the wall cloud/tornado state (model.ts stormState) outside the tornado itself
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Piecewise-smooth through [min, value] keys. */
export function keys(t: number, k: [number, number][]): number {
  if (t <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) {
    const [t1, v1] = k[i]!;
    const [t0, v0] = k[i - 1]!;
    if (t <= t1) return v0 + (v1 - v0) * smooth(t0, t1, t);
  }
  return k[k.length - 1]![1];
}

/** The mature storm the POC showed before the life cycle existed (life cycle off). */
export const MATURE: Omit<Growth, "min" | "stage" | "life"> = {
  towerTop: 12,
  towerK: 1,
  overshoot: 1,
  anvil: [-8, 85, 1],
  precipK: 1,
  rainGround: 1,
  mesoK: 1,
  inflowK: 1,
  flankK: 1,
  decay: 0,
  surge: 0,
  shelf: 0,
  towerFade: 1,
  anvilFade: 1,
  organise: 1,
};

/**
 * The simple renderer's life cycle (simpleClouds.ts). Parcel clouds can show small clouds, so it
 * starts at the cumulus stage, and the order follows how a supercell organises: towering cumulus
 * → inflow feeding it along the forward flank → the tower spins up (mesocyclone) and reaches the
 * tropopause → anvil → forward-flank rain → rear flank (RFD, clear slot, flanking line) → wall
 * cloud → tornado → occlusion → decay. Times are typical (updraft tops rise ~5-10 m/s; the anvil
 * forms ~20-25 min in; a mesocyclone ~30-60 min in), compressed a little after the anvil.
 */
export const LCS = {
  start: 0,
  end: 135,
  wallStart: 42,
  torStart: 58,
  decayStart: 98,
  collapse: 106,
};

export interface SimpleGrowth extends Growth {
  updraft: number; // 0..1 updraft strength (parcel supply and speed)
  spin: number; // 0..1 mesocyclone rotation of the tower
  cumulusK: number; // 0..1 the field of small cumulus around the young storm
  rfd: number; // 0..1 rear-flank downdraft: clear slot, gust front, flanking line
}

export function growthSimple(min: number, torMin: number, torLife: number | null): SimpleGrowth {
  const t = Math.min(Math.max(min, LCS.start), LCS.end);
  const updraft = keys(t, [[0, 0.45], [10, 0.85], [20, 1], [98, 1], [110, 0]]);
  // tops: a 1.5 km cumulus → congestus (~5 km by 6 min) → cumulonimbus reaching the tropopause
  // (~12 km) by ~22 min: the top rising ~8 m/s, as observed
  const towerTop = keys(t, [[0, 2.7], [6, 5], [14, 8.5], [21, 11.6], [25, 12], [98, 12], [115, 11.4]]);
  const towerK = keys(t, [[0, 0.42], [12, 0.75], [28, 1], [98, 1], [120, 1.1]]);
  const inflowK = keys(t, [[5, 0], [18, 1], [98, 1], [108, 0]]); // the forward-flank inflow feeding it
  const spin = keys(t, [[9, 0], [30, 1], [98, 1], [110, 0]]);
  const overshoot = keys(t, [[21, 0], [27, 1], [98, 1], [106, 0]]);
  // the first rain is light (a streaky shaft by ~22 min); the heavy core builds by ~32 min
  const precipK = keys(t, [[15, 0], [22, 0.25], [32, 1], [98, 1], [122, 0.2]]);
  const rainGround = keys(t, [[17, 0], [21, 1]]);
  const organise = smooth(22, 40, t);
  const rfd = keys(t, [[36, 0], [50, 1], [98, 1], [110, 0]]);
  const cumulusK = keys(t, [[0, 1], [20, 1], [40, 0.25], [98, 0.25], [120, 0]]);
  const decay = smooth(LCS.decayStart, 120, t);
  const torEnd = LCS.torStart + torMin;
  let life: number;
  if (torLife !== null) life = torLife;
  else if (t < LCS.wallStart) life = 0;
  else if (t < LCS.torStart) life = 0.22 * smooth(LCS.wallStart, LCS.torStart, t);
  else if (t < torEnd) life = 0.22 + 0.68 * ((t - LCS.torStart) / torMin);
  else life = lifeAfter((t - torEnd) * 60);

  let stage = "Towering cumulus: the updraft building";
  if (t >= 6) stage = "Inflow feeding the storm along its forward flank";
  if (t >= 13) stage = "Cumulonimbus: the tower spinning up, rising to the tropopause";
  if (t >= 21) stage = "Anvil spreading at the tropopause";
  if (t >= 28) stage = "Forward-flank rain core";
  if (t >= 36) stage = "Rear flank: RFD, clear slot, flanking line";
  if (t >= LCS.wallStart) stage = "Wall cloud lowering";
  if (t >= LCS.torStart && t < torEnd) stage = "Tornado";
  if (t >= torEnd) stage = "Mature: occluded, after the tornado";
  if (t >= LCS.decayStart) stage = "Decay: the updraft weakening";
  if (t >= LCS.collapse + 4) stage = "Dissipating: tower fading, anvil drifting off";
  return {
    min: t, stage, towerTop, towerK, overshoot, anvil: [-8, 85, 1], precipK, rainGround,
    mesoK: spin, inflowK, flankK: rfd, decay, surge: 6 * decay, towerFade: 1, anvilFade: 1,
    organise, shelf: 0, life, updraft, spin, cumulusK, rfd,
  };
}
