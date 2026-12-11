/**
 * Display → Diagnostics (Spec 21 v1.4, MOB-18): the device's measurements as one block of text,
 * for the real-device checks. `diagnosticsText` is pure; `installDiagnostics` shows it in a
 * panel folder, refreshed twice a second, with a Copy button.
 */
import type GUI from "lil-gui";
import type { TierName } from "../render/quality";

export interface DiagData {
  /** The part of the user agent in its first brackets (device and OS), or null. */
  device: string | null;
  viewport: { w: number; h: number };
  dpr: number;
  /** The drawing buffer (device px), or null. */
  buffer: { w: number; h: number } | null;
  mode: string;
  coarse: boolean;
  gpu: string | null;
  /** Drawn frames per second, and the median drawn frame's cost (ms). */
  fps: number | null;
  frameMs: number | null;
  tier: TierName;
  auto: boolean;
  gpuBytes: number | null;
  /** Sim seconds per real second, and the speed setting (0 = paused). */
  simRate: number | null;
  speed: number;
}

const U = "unknown";
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const num = (x: number | null, digits: number) => (x === null || !Number.isFinite(x) ? null : x.toFixed(digits));

/** The diagnostics as text, one measurement a line (MOB-18). */
export function diagnosticsText(d: DiagData): string {
  const fps = num(d.fps, 0);
  const ms = num(d.frameMs, 1);
  const mb = d.gpuBytes === null ? null : num(d.gpuBytes / 2 ** 20, 0);
  const rate = num(d.simRate, 2);
  return [
    `Device: ${d.device ?? U}`,
    `Screen: ${Math.round(d.viewport.w)} × ${Math.round(d.viewport.h)} CSS px at ${num(d.dpr, 2)!.replace(/\.?0+$/, "")}×; drawn ${d.buffer ? `${d.buffer.w} × ${d.buffer.h} px` : U}`,
    `Layout: ${d.mode}, ${d.coarse ? "touch" : "mouse"}`,
    `GPU: ${d.gpu || U}`,
    `Frames: ${fps === null ? U : `${fps} fps`}; frame cost ${ms === null ? U : `${ms} ms`} (median)`,
    `Quality: ${cap(d.tier)}${d.auto ? " (Auto)" : " (chosen)"}`,
    `GPU memory: ${mb === null ? U : `${mb} MB`}`,
    `Sim rate: ${d.speed === 0 ? "paused" : rate === null ? U : `${rate}× real time (speed ${d.speed}×)`}`,
  ].join("\n");
}

/** The device and OS from a user agent: the text in its first brackets. */
export function deviceFromUA(ua: string): string | null {
  const m = /\(([^)]+)\)/.exec(ua);
  return m ? m[1]!.trim() : null;
}

/** Add Diagnostics to a panel folder; `data` is read twice a second while it's open. */
export function installDiagnostics(parent: GUI, data: () => DiagData): void {
  const folder = parent.addFolder("Diagnostics");
  folder.close();
  const box = document.createElement("pre");
  box.className = "diag-text";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "diag-copy";
  copy.textContent = "Copy";
  copy.onclick = () => {
    void navigator.clipboard?.writeText(box.textContent ?? "").then(
      () => {
        copy.textContent = "Copied";
        setTimeout(() => (copy.textContent = "Copy"), 1500);
      },
      () => undefined,
    );
  };
  const wrap = document.createElement("div");
  wrap.className = "diag";
  wrap.append(box, copy);
  folder.$children.appendChild(wrap);
  // (kept current while closed too, so the folder opens at its full height)
  const refresh = () => (box.textContent = diagnosticsText(data()));
  refresh();
  setInterval(refresh, 500);
}
