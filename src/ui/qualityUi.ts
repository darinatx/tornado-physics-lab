/**
 * Quality in the page (Spec 21 v1.3): the Display → Quality menu (Auto, High, Medium, Low, with
 * the tier in use shown beside Auto), and `applyTier`, which sets a tier's drawing settings on
 * the renderer and the storm layer. The choice of tier is QualityController's (render/quality).
 */
import type GUI from "lil-gui";
import { QUALITY_TIERS } from "../config/render";
import { median, QualityController, type TierName } from "../render/quality";
import type { SimRenderer } from "../render/renderer";
import { stormParams } from "../render/storm/stormLayer";

const LABEL: Record<TierName, string> = { high: "High", medium: "Medium", low: "Low" };

/** Set a tier's drawing settings (render-only, MOB-08). */
export function applyTier(view: SimRenderer, tier: TierName): void {
  const q = QUALITY_TIERS[tier];
  view.setQuality(q);
  stormParams.volumeScale = q.volumeScale;
  stormParams.marchSteps = q.marchSteps;
  stormParams.bakeEvery = q.bakeEvery;
}

export interface QualityUi {
  readonly controller: QualityController;
  /** A drawn frame of `ms`, ending at `t` (s), the main thread busy for `main` ms of it: feeds the frame test and the governors. */
  frame(t: number, ms: number, main: number): void;
  /** Over the last 2 s: drawn frames per second and the median frame cost (Diagnostics). */
  stats(): { fps: number | null; frameMs: number | null };
}

export function installQuality(view: SimRenderer, display: GUI, coarse: boolean): QualityUi {
  const controller = new QualityController({ coarse });
  const pick = { quality: "auto" as "auto" | TierName };
  const ctl = display
    .add(pick, "quality", { Auto: "auto", High: "high", Medium: "medium", Low: "low" })
    .onChange((v: "auto" | TierName) => {
      controller.set(v);
      applyTier(view, controller.tier);
      label();
    });
  ctl.domElement.setAttribute(
    "title",
    "How finely the scene is drawn: resolution, cloud detail and dust. Never changes the simulation. Auto starts at High on a computer and steps down only if the graphics can't keep up; on phones and tablets it picks what holds the frame rate.",
  );
  const label = () => ctl.name(pick.quality === "auto" ? `Quality (now ${LABEL[controller.tier]})` : "Quality");
  label();
  applyTier(view, controller.tier);
  const recent: { t: number; ms: number }[] = [];
  return {
    controller,
    stats() {
      const now = performance.now() / 1000;
      while (recent.length && recent[0]!.t < now - 2) recent.shift();
      if (recent.length < 2) return { fps: null, frameMs: null };
      return { fps: recent.length / 2, frameMs: median(recent.map((r) => r.ms)) };
    },
    frame(t, ms, main) {
      recent.push({ t, ms });
      if (recent.length > 600) recent.shift();
      const c = controller.sample(t, ms, main);
      if (c) {
        applyTier(view, c);
        label();
      }
    },
  };
}
