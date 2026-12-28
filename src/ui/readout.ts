/** EF readout (INST-02). */
import { EF_REFERENCE_HEIGHT, RECORD_WIND_MS } from "../config/wind";
import { efRating, msToMph } from "../core/wind/efScale";
import type { EFRating } from "../core/wind/efScale";
import type { Phase } from "../core/wind/lifecycle";
import { peakGroundSpeed } from "../core/wind/peak";
import { swirlRatio, twoCellBlend } from "../core/wind/windField";
import { BELOW_EF0_COLOR, EF_COLORS } from "../render/arrowStyle";
import type { SimSnapshot } from "../sim/types";
import type { DebrisStats } from "../core/debris/field";

export interface Tally {
  total: number;
  damaged: number;
  destroyed: number;
}

/** Buildings damaged (DOD ≥ 1), from the DOD histogram, and destroyed, as the sim counts them on each
 *  building's own damage table (INST-09, Spec 22 v1.15): the storm report's numbers. */
export function computeTally(snap: Pick<SimSnapshot, "damageHistogram" | "destroyed">): Tally {
  let total = 0;
  let damaged = 0;
  snap.damageHistogram.forEach((n, dod) => {
    total += n;
    if (dod >= 1) damaged += n;
  });
  return { total, damaged, destroyed: snap.destroyed };
}

export type CellStructure = "one-cell" | "transitioning" | "two-cell";

export interface Readout {
  ef: EFRating | null;
  /** True when the peak wind exceeds the strongest ever measured (INST-11). */
  hypothetical: boolean;
  /** Swirl ratio S = V_max / W_max. */
  swirl: number;
  cells: CellStructure;
  ms: number;
  mph: number;
  phase: Phase;
  time: number;
  lifetime: number;
  tally: Tally;
  debris: DebrisStats;
}

/** Pure: the readout for a snapshot. */
export function computeReadout(snap: SimSnapshot): Readout {
  // On the EF scale's basis: open-terrain 10 m gusts, whatever the ground (Spec 17 TERR-25).
  const ms = peakGroundSpeed(snap.tornado, "open", EF_REFERENCE_HEIGHT);
  const b = twoCellBlend(snap.tornado);
  return {
    ef: efRating(ms),
    hypothetical: ms > RECORD_WIND_MS,
    swirl: swirlRatio(snap.tornado),
    cells: b < 0.1 ? "one-cell" : b > 0.9 ? "two-cell" : "transitioning",
    ms,
    mph: msToMph(ms),
    phase: snap.phase,
    time: snap.time,
    lifetime: snap.lifetime,
    tally: computeTally(snap),
    // the highest piece, the aloft pool's included (Spec 07 v1.26)
    debris: { ...snap.debris, maxHeight: Math.max(snap.debris.maxHeight, snap.debris.aloftTop ?? 0) },
  };
}

const PHASE_LABEL: Record<Phase, string> = {
  "spin-up": "Spinning up",
  mature: "Mature",
  "rope-out": "Roping out",
  dissipated: "Dissipated",
};

/** The tornado's phase and clock; once it has died, how long ago that was. */
export const phaseText = (r: Pick<Readout, "phase" | "time" | "lifetime">): string =>
  `${PHASE_LABEL[r.phase]} · ${r.phase === "dissipated" ? `${Math.floor(r.time - r.lifetime)} s ago` : `${Math.floor(r.time)} s / ${Math.round(r.lifetime)} s`}`;

/** The status line while a run waits for its debris to come down (Spec 16 v1.21). */
export const settlingText = (n: number): string =>
  n > 0
    ? `Tornado over · ${n.toLocaleString("en-US")} ${n === 1 ? "piece" : "pieces"} of debris still coming down · ⏹ Stop & Report ends the run now`
    : "Tornado over · the debris is down, the report is next";

const CELL_LABEL: Record<CellStructure, string> = {
  "one-cell": "One-cell (updraft in center)",
  transitioning: "Transitioning to two-cell",
  "two-cell": "Two-cell (downdraft in center)",
};

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

export function mountReadout(host: HTMLElement): { update(r: Readout): void } {
  const el = document.createElement("div");
  el.className = "readout";
  el.innerHTML = `
    <div class="ef"></div>
    <div class="speed"></div>
    <div class="hypo" hidden>Beyond the strongest winds ever measured (≈302 mph): hypothetical</div>
    <div class="phase"></div>
    <div class="cells"></div>
    <div class="tally"></div>
    <div class="debris"></div>
    <div class="legend">${["<EF0", "EF0", "EF1", "EF2", "EF3", "EF4", "EF5"]
      .map((l, i) => `<span><i style="background:${hex(i === 0 ? BELOW_EF0_COLOR : EF_COLORS[i - 1]!)}"></i>${l}</span>`)
      .join("")}</div>
    <div class="note">Peak ground-relative wind at ${EF_REFERENCE_HEIGHT} m (3-s gust basis)</div>`;
  host.appendChild(el);
  const ef = el.querySelector<HTMLElement>(".ef")!;
  const speed = el.querySelector<HTMLElement>(".speed")!;
  const hypo = el.querySelector<HTMLElement>(".hypo")!;
  const phase = el.querySelector<HTMLElement>(".phase")!;
  const cells = el.querySelector<HTMLElement>(".cells")!;
  const tally = el.querySelector<HTMLElement>(".tally")!;
  const debrisEl = el.querySelector<HTMLElement>(".debris")!;

  return {
    update(r) {
      ef.textContent = r.ef === null ? "Below EF0" : `EF${r.ef}`;
      ef.style.color = hex(r.ef === null ? BELOW_EF0_COLOR : EF_COLORS[r.ef]);
      speed.textContent = `${Math.round(r.mph)} mph · ${r.ms.toFixed(1)} m/s`;
      hypo.hidden = !r.hypothetical;
      const swirl = Number.isFinite(r.swirl) ? r.swirl.toFixed(1) : "∞";
      cells.textContent = r.phase === "dissipated" ? "" : `${CELL_LABEL[r.cells]} · swirl ${swirl}`;
      const t = r.tally;
      tally.innerHTML = t.total
        ? `<b>${t.damaged.toLocaleString()}</b> buildings damaged · <b>${t.destroyed.toLocaleString()}</b> destroyed <span>of ${t.total.toLocaleString()}</span>`
        : "";
      const d = r.debris;
      debrisEl.innerHTML =
        d.airborne + d.resting + d.settled + d.lofted + (d.light ?? 0) > 0
          ? `Debris: <b>${d.airborne.toLocaleString()}</b> flying · ${(d.resting + d.settled).toLocaleString()} on the ground` +
            (d.lofted ? ` · ${d.lofted.toLocaleString()} lofted into the storm` + (d.aloft ? `, ${d.aloft.toLocaleString()} still aloft` : "") : "") +
            // Spec 07 v1.27: paper and insulation (tracers, each for thousands of sheets or tufts)
            (d.light ? ` · paper and insulation: ${d.light.toLocaleString()} in the air` : "") +
            (d.airborne || d.aloft || d.light ? `<br><span>fastest ${Math.round(msToMph(d.maxSpeed))} mph · highest ${Math.round(d.maxHeight).toLocaleString()} m</span>` : "")
          : "";
      phase.textContent = phaseText(r);
    },
  };
}
