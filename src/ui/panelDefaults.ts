import { RENDER } from "../config/render";

/** Starting state of the control panel's display and run toggles (Spec 07 v1.10, INST-14). */
export interface PanelState {
  follow: boolean;
  autoRepeat: boolean;
  arrows: boolean;
  funnel: boolean;
  tracers: boolean;
  debris: boolean;
  /** Ground roughness tint (Spec 17). */
  roughness: boolean;
  /** Peak-wind layer over the ground track (Spec 19 v1.3). */
  peakWind: boolean;
  enlargeDebris: boolean;
  damageColors: boolean;
  /** The look-only city round the mixed town (Spec 24). */
  city: boolean;
  brightness: number;
  /** The inflow's dew-point depression (°C), Spec 06 v1.24 (REND-23). */
  inflowDpd: number;
  probeHeight: number;
}

export const DEFAULT_PANEL_STATE: Readonly<PanelState> = {
  follow: false,
  autoRepeat: false,
  arrows: false,
  funnel: true,
  tracers: true,
  debris: true,
  roughness: false,
  peakWind: false,
  enlargeDebris: false,
  damageColors: false,
  city: false,
  brightness: 1,
  inflowDpd: RENDER.inflowDpd.default,
  probeHeight: 10,
};
