/**
 * Layout modes for phones, tablets and desktops (Spec 21): which mode a viewport gets, and where
 * each panel goes in it. Pure (no DOM): the page measures, calls `layoutFrame`, and places its
 * panels on exactly these rectangles (`layoutDom.ts`), so the tests check what the page does.
 */
import { MOBILE } from "../config/render";

export type LayoutMode = "wide" | "medium" | "compact" | "landscape";

/** CSS px from the viewport's top-left. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The safe-area insets (CSS px): `env(safe-area-inset-*)`. */
export interface Safe {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type SheetStop = "peek" | "half" | "full";

/** What the user has opened or closed; kept across mode changes (MOB-15). */
export interface LayoutState {
  /** Compact: the bottom sheet's height. */
  sheet: SheetStop;
  /** Landscape compact: the side drawer. */
  drawerOpen: boolean;
  /** Compact modes: the radar card shown. */
  radarOpen: boolean;
  /** Compact modes: the readout strip showing everything, not just the rating, wind and stage. */
  readoutExpanded: boolean;
}

export const DEFAULT_LAYOUT_STATE: LayoutState = { sheet: "peek", drawerOpen: false, radarOpen: true, readoutExpanded: false };

/** The mode from the viewport's CSS size (MOB-01). The pointer doesn't pick the mode; it sizes
 *  the controls within it (touch sizing). */
export function layoutMode(v: { width: number; height: number; coarse: boolean }): LayoutMode {
  if (v.width >= MOBILE.wideMinWidth) return "wide";
  if (v.height < MOBILE.landscapeMaxHeight) return "landscape";
  if (v.width < MOBILE.compactMaxWidth) return "compact";
  return "medium";
}

/** The state after a mode change: everything the user set is kept, so going back restores it. */
export function nextLayoutState(s: LayoutState, _from: LayoutMode, _to: LayoutMode): LayoutState {
  return { ...s };
}

export interface FrameInput {
  mode: LayoutMode;
  vw: number;
  vh: number;
  coarse: boolean;
  safe: Safe;
  /** The left column's (readout, pins) natural height; sizes the compact strip. */
  leftH: number;
  /** The bottom column's (hints, status) natural height. */
  bottomH: number;
  /** The bottom column's height with the status line showing one line (Medium keeps that room
   *  under the radar card, Spec 21 v1.8); bottomH where not given. */
  bottomSlotH?: number;
  /** The radar card's size, or null where there is none (the structure lab). */
  radar: { w: number; h: number } | null;
  /** The compact sheet's peek bar height. */
  peekH: number;
  /** The show/hide-instruments button's size. */
  showBtn: { w: number; h: number };
  state: LayoutState;
  instrumentsHidden: boolean;
}

/** Each panel's rectangle; null where it isn't shown. `panel` is the control panel: the right
 *  column (Wide, Medium), the bottom sheet (Compact) or the side drawer (Landscape compact). */
export interface Frame {
  left: Rect | null;
  panel: Rect | null;
  bottom: Rect | null;
  radar: Rect | null;
  showBtn: Rect | null;
  /** Landscape compact: the tab on the drawer's edge that opens and closes it. */
  tab: Rect | null;
}

const NONE: Frame = { left: null, panel: null, bottom: null, radar: null, showBtn: null, tab: null };

/** Where each panel goes (MOB-02, MOB-04). */
export function layoutFrame(i: FrameInput): Frame {
  if (i.instrumentsHidden) {
    // Only the button to bring them back, in the corner.
    const inset = i.mode === "wide" || i.mode === "medium" ? 10 : MOBILE.gap;
    return { ...NONE, showBtn: { left: i.vw - i.safe.right - inset - i.showBtn.w, top: i.safe.top + 8, width: i.showBtn.w, height: i.showBtn.h } };
  }
  switch (i.mode) {
    case "wide":
      return wide(i);
    case "medium":
      return medium(i);
    case "compact":
      return compact(i);
    case "landscape":
      return landscape(i);
  }
}

/** Today's desktop layout (Spec 07 v1.10). The left column ends above the radar card (it used
 *  to run behind it, so a long pin list went under the radar). */
function wide(i: FrameInput): Frame {
  const M = MOBILE;
  const panel = { left: i.vw - M.panelRight - M.widePanelWidth, top: 0, width: M.widePanelWidth, height: i.vh };
  const radar = i.radar ? { left: M.radarInset, top: i.vh - M.radarInset - i.radar.h, width: i.radar.w, height: i.radar.h } : null;
  const leftBottom = radar ? radar.top - M.colGap : i.vh - M.edge;
  const left = { left: M.edge, top: M.edge, width: M.wideLeftWidth, height: leftBottom - M.edge };
  const bLeft = Math.max(M.edge + M.wideLeftWidth + M.colGap, radar ? radar.left + radar.width + M.colGap : 0);
  const bottom = { left: bLeft, top: i.vh - M.bottomColBottom - i.bottomH, width: panel.left - M.colGap - bLeft, height: i.bottomH };
  const showBtn = { left: panel.left - 8 - i.showBtn.w, top: 8, width: i.showBtn.w, height: i.showBtn.h };
  return { left, panel, bottom, radar, showBtn, tab: null };
}

/** Tablets in portrait and small windows: the same arrangement, narrower. The bottom column runs
 *  along the bottom under the radar (beside the left column there is too little room), and the
 *  show-instruments button sits above the panel. */
function medium(i: FrameInput): Frame {
  const M = MOBILE;
  const showBtn = { left: i.vw - M.panelRight - i.showBtn.w, top: 8, width: i.showBtn.w, height: i.showBtn.h };
  const pTop = showBtn.top + showBtn.height + 8;
  const panel = { left: i.vw - M.panelRight - M.mediumPanelWidth, top: pTop, width: M.mediumPanelWidth, height: i.vh - pTop };
  const bottom = { left: M.edge, top: i.vh - M.bottomColBottom - i.bottomH, width: panel.left - M.colGap - M.edge, height: i.bottomH };
  // The radar rides on a slot of one status line, shown or not, so it doesn't jump (MOB-19).
  const slotTop = i.vh - M.bottomColBottom - Math.max(i.bottomH, i.bottomSlotH ?? i.bottomH);
  const radar = i.radar ? { left: M.radarInset, top: slotTop - 8 - i.radar.h, width: i.radar.w, height: i.radar.h } : null;
  const leftBottom = (radar ? radar.top : bottom.top) - M.colGap;
  const left = { left: M.edge, top: M.edge, width: Math.min(M.mediumLeftWidth, panel.left - M.colGap - M.edge), height: leftBottom - M.edge };
  return { left, panel, bottom, radar: radar && radar.top >= left.top + 40 ? radar : null, showBtn, tab: null };
}

/** Phones in portrait: the readout strip at the top, the sheet at the bottom, and between them
 *  the status line and the radar card, each only if it fits. */
function compact(i: FrameInput): Frame {
  const M = MOBILE;
  const g = M.gap;
  const s = i.safe;
  const top = s.top + g;
  const showBtn = { left: i.vw - s.right - g - i.showBtn.w, top, width: i.showBtn.w, height: i.showBtn.h };
  const leftW = showBtn.left - g - (s.left + g);
  const left = { left: s.left + g, top, width: leftW, height: Math.max(1, Math.min(i.leftH, Math.round(M.stripMax * i.vh))) };
  const clear = Math.max(left.top + left.height, showBtn.top + showBtn.height) + g; // first free y
  const floor = i.vh - s.bottom;
  const sheetH =
    i.state.sheet === "peek" ? i.peekH + M.sheetHandle : i.state.sheet === "half" ? Math.round(M.sheetHalf * i.vh) : floor - clear;
  const pTop = Math.max(clear, floor - sheetH);
  const panel = { left: s.left, top: pTop, width: i.vw - s.left - s.right, height: floor - pTop };
  let above = panel.top; // stack upward from the sheet
  let bottom: Rect | null = null;
  if (i.bottomH > 0 && above - g - i.bottomH >= clear) {
    bottom = { left: s.left + g, top: above - g - i.bottomH, width: i.vw - s.left - s.right - 2 * g, height: i.bottomH };
    above = bottom.top;
  }
  let radar: Rect | null = null;
  if (i.radar && i.state.radarOpen && above - g - i.radar.h >= clear)
    radar = { left: s.left + g, top: above - g - i.radar.h, width: i.radar.w, height: i.radar.h };
  return { left, panel, bottom, radar, showBtn, tab: null };
}

/** Phones sideways: the drawer on the right, the readout top-left, the radar card top-right, the
 *  show-instruments button bottom-left and the status line along the bottom between. */
function landscape(i: FrameInput): Frame {
  const M = MOBILE;
  const g = M.gap;
  const s = i.safe;
  const floor = i.vh - s.bottom;
  const dw = Math.min(M.drawerMaxWidth, M.drawerMaxShare * i.vw);
  const tabW = M.touchTarget;
  const tabH = 2 * M.touchTarget;
  const panel = i.state.drawerOpen ? { left: i.vw - s.right - dw, top: s.top, width: dw, height: floor - s.top } : null;
  const edge = panel ? panel.left : i.vw - s.right; // the free area's right edge
  const tab = { left: edge - tabW, top: Math.round(s.top + (floor - s.top - tabH) / 2), width: tabW, height: tabH };
  const showBtn = { left: s.left + g, top: floor - g - i.showBtn.h, width: i.showBtn.w, height: i.showBtn.h };
  const bLeft = showBtn.left + showBtn.width + g;
  const bottom =
    i.bottomH > 0 && tab.left - g - bLeft > 0
      ? { left: bLeft, top: floor - g - i.bottomH, width: tab.left - g - bLeft, height: i.bottomH }
      : null;
  const lowest = Math.min(showBtn.top, bottom ? bottom.top : floor) - g; // the left column's bottom
  const lTop = s.top + g;
  // The radar card top-right of the free area, if it fits beside the readout and above the bottom.
  let radar: Rect | null = null;
  const minLeftW = 180;
  if (i.radar && i.state.radarOpen) {
    const r = { left: tab.left - g - i.radar.w, top: lTop, width: i.radar.w, height: i.radar.h };
    if (r.left - g - (s.left + g) >= minLeftW && r.top + r.height <= lowest) radar = r;
  }
  // (and clear of the tab, which sits on the free area's right edge)
  const rightLimit = (radar ? radar.left : tab.left) - g;
  const left = { left: s.left + g, top: lTop, width: Math.min(M.wideLeftWidth, rightLimit - (s.left + g)), height: lowest - lTop };
  return { left, panel, bottom, radar, showBtn, tab };
}

/** Control sizes with a coarse pointer (MOB-03), applied to lil-gui's CSS variables and our own
 *  buttons by `layoutDom.ts`. */
export function touchStyle(): { widgetHeight: number; buttonMin: number; fontSize: number; smallFontSize: number; spacing: number } {
  return { widgetHeight: MOBILE.touchTarget, buttonMin: MOBILE.touchTarget, fontSize: 14, smallFontSize: MOBILE.minFontPx, spacing: 4 };
}
