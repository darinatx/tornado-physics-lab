/**
 * How far a tornado's damage reaches on each side of its track, from its settings alone (Spec 24, Slice F: the map): the swath of Spec 16 without a run.
 * Its wind at 10 m over open ground, in its storm, held still at moments of its life. Suction vortices are left out: they stay well inside.
 */
import { REPORT } from "../config/report";
import { DAMAGE_EDGE as E } from "../config/townMap";
import { growthSimple, LCS } from "../core/storm/lifecycle";
import { stormAt } from "../core/storm/state";
import { driftVelocity, stormLife } from "../core/storm/steering";
import { PRESETS as STORM_PRESETS } from "../core/storm/structure";
import { buildSurfaceGrid, makeStormSurface } from "../core/storm/surface";
import { lifecycle, lifetime } from "../core/wind/lifecycle";
import type { TornadoState } from "../core/wind/types";
import { updraftDepthFor, windAt } from "../core/wind/windField";
import { stormFrameAngle } from "./stormFrame";
import { stormShareAt } from "./stormRecord";
import type { TornadoParams } from "./types";

/** Meters from the track to the edge of the damage, on its left and right, `t` s into its life. 0 and 0: no damage yet. */
export interface DamageEdges {
  t: number;
  left: number;
  right: number;
}

/** The state at a moment of a storm that goes along +x, its tornado at the origin. */
function stateOf(p: TornadoParams, t: number): TornadoState {
  const lc = lifecycle(t, p, true);
  const ahead = { x: 1, z: 0 };
  const drift = driftVelocity(t, p, ahead, p.translationSpeed);
  let storm: TornadoState["storm"];
  if (p.stormType !== "off") {
    const life = stormLife(t, p);
    const angle = stormFrameAngle(ahead);
    const { st } = stormAt(growthSimple(LCS.torStart + t / 60, lifetime(p) / 60, life), life, STORM_PRESETS[p.stormType], p.cloudBase / 1000, p.rMax, [0, 0]);
    storm = makeStormSurface(buildSurfaceGrid(st, t, 0, (10 * p.rMax) / 1000), 0, 0, Math.cos(angle), Math.sin(angle));
  }
  return {
    ...(storm ? { storm } : {}),
    center: { x: 0, z: 0 },
    velocity: { x: p.translationSpeed + drift.x, z: drift.z },
    vMax: lc.vMax,
    rMax: lc.rMax,
    alpha: p.alpha,
    outerReach: p.outerReach,
    inflowRatio: p.inflowRatio,
    inflowDepth: p.inflowLayer * lc.rMax,
    updraftMax: p.updraftMax,
    updraftDepth: updraftDepthFor(p.cloudBase),
    overshoot: p.overshoot,
    zPeak: p.zPeak,
    rotation: p.rotation,
  };
}

/** Does the wind reach damaging strength anywhere on the line `y` to the right of the track (left: negative) as it goes by? */
function reaches(s: TornadoState, y: number): boolean {
  const far = Math.abs(y) + 2 * s.rMax;
  const step = Math.max(E.step, far / 40);
  for (let x = 0; x <= far; x += step)
    for (const X of x ? [x, -x] : [0]) {
      const w = windAt({ x: X, y: REPORT.height, z: y }, s, "open");
      if (Math.hypot(w.x, w.z) < REPORT.threshold) continue;
      if (!s.storm || stormShareAt(Math.hypot(X, y), X, y, w, s) <= 0.5) return true;
    }
  return false;
}

/** The damage's edges through the whole of its life, a moment at a time. */
export function damageEdges(p: TornadoParams): DamageEdges[] {
  const a = p.tUp + p.tMature;
  const times = [...E.up.map((k) => k * p.tUp), p.tUp + Math.min(0.5 * p.tUp, 0.5 * p.tMature), a, ...E.rope.map((k) => a + k * p.tRope)];
  return times.map((t) => {
    const s = stateOf(p, t);
    const edge = (side: 1 | -1): number => {
      // (From well outside in: the first place that feels it.)
      let [lo, hi] = [0, Math.max(E.most * s.rMax, 200)];
      if (!reaches(s, side * Math.max(1, s.rMax)) && !reaches(s, side * 0.5 * s.rMax)) return 0;
      lo = reaches(s, side * Math.max(1, s.rMax)) ? s.rMax : 0.5 * s.rMax;
      while (hi - lo > E.step) {
        const m = (lo + hi) / 2;
        if (reaches(s, side * m)) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    };
    return { t, left: edge(-1), right: edge(1) };
  });
}
