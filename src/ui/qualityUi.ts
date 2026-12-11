/**
 * Quality in the page (Spec 21 v1.3): the Display → Quality menu (Auto, High, Medium, Low, with
 * the tier in use shown beside Auto), and `applyTier`, which sets a tier's drawing settings on
 * the renderer and the storm layer. The choice of tier is QualityController's (render/quality).
 */
import type GUI from "lil-gui";
import { QUALITY_TIERS } from "../config/render";
import { QualityController, type TierName } from "../render/quality";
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
  /** A drawn frame of `ms`, ending at `t` (s): feeds the frame test and the governor. */
  frame(t: number, ms: number): void;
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
  ctl.domElement.parentElement?.setAttribute(
    "title",
    "How finely the scene is drawn: resolution, cloud detail and dust. Never changes the simulation. Auto keeps the frame rate on phones and tablets; with a mouse it stays High.",
  );
  const label = () => ctl.name(pick.quality === "auto" ? `Quality (now ${LABEL[controller.tier]})` : "Quality");
  label();
  applyTier(view, controller.tier);
  return {
    controller,
    frame(t, ms) {
      const c = controller.sample(t, ms);
      if (c) {
        applyTier(view, c);
        label();
      }
    },
  };
}
