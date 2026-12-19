/**
 * Legend for the peak-wind layer (Spec 19 v1.3): its colour scale in m/s and mph, with the
 * track's thresholds marked on it. Shown only while the layer is on.
 */
import { TRACK } from "../config/terrain";
import { msToMph } from "../core/wind/efScale";
import { PEAK_WIND_SCALE } from "../render/groundTrackLayer";

// The end labels sit inside the bar's ends rather than centred on them.
const end = (i: number, n: number) => (i === 0 ? ";transform:none;text-align:left" : i === n - 1 ? ";transform:translateX(-100%);text-align:right" : "");
const pos = (ms: number) => ((ms - PEAK_WIND_SCALE.min) / (PEAK_WIND_SCALE.max - PEAK_WIND_SCALE.min)) * 100;

/** The thresholds marked on the bar: wind (m/s at 2 m) and position along it (%). */
export const PEAK_LEGEND_MARKS: readonly { ms: number; pos: number; label: string }[] = [
  { ms: TRACK.cropLodge, label: "crops lodge" },
  { ms: TRACK.lawnFlatten, label: "lawn flattened" },
  { ms: TRACK.cropSnap, label: "crops snap" },
  { ms: TRACK.scourOnset, label: "scour" },
].map((m) => ({ ...m, pos: pos(m.ms) }));

export function mountPeakWindLegend(host: HTMLElement): { setVisible(on: boolean): void } {
  const el = document.createElement("div");
  el.className = "rough-legend peak-legend";
  el.hidden = true;
  const grad = PEAK_WIND_SCALE.stops.map((c, i) => `${c} ${((i / (PEAK_WIND_SCALE.stops.length - 1)) * 100).toFixed(1)}%`).join(", ");
  const ticks = [20, 40, 60, 80];
  // Two rows of threshold labels, alternating, so close ones (snap, scour) don't collide.
  const marks = [...PEAK_LEGEND_MARKS].sort((a, b) => a.ms - b.ms);
  el.innerHTML = `
    <div class="rl-title">Peak wind <span class="rl-dim">strongest at 2 m, each 2 m patch</span></div>
    <div class="rl-classes pl-marks">${marks.filter((_, i) => i % 2 === 0).map((m) => `<span style="left:${m.pos}%">${m.label}</span>`).join("")}</div>
    <div class="rl-bar" style="background: linear-gradient(to right, ${grad})">${marks.map((m) => `<i style="left:${m.pos}%"></i>`).join("")}</div>
    <div class="rl-classes pl-marks">${marks.filter((_, i) => i % 2 === 1).map((m) => `<span style="left:${m.pos}%">${m.label}</span>`).join("")}</div>
    <div class="rl-ticks">${ticks.map((v, i) => `<span style="left:${pos(v)}%${end(i, ticks.length)}">${v} m/s<br>${Math.round(msToMph(v))} mph</span>`).join("")}</div>`;
  host.appendChild(el);
  return {
    setVisible(on) {
      el.hidden = !on;
    },
  };
}
