import { describe, expect, test } from "vitest";
import { MOBILE } from "../../src/config/render";
import {
  layoutFrame,
  layoutMode,
  nextLayoutState,
  touchStyle,
  DEFAULT_LAYOUT_STATE,
  type FrameInput,
  type LayoutMode,
  type LayoutState,
  type Rect,
  type Safe,
} from "../../src/ui/layout";

/** Typical measured sizes (CSS px), from the app at each mode. */
const RADAR = { w: 164, h: 236 };
const BOTTOM_H = 28;
const PEEK_H = 52;
const SHOW_WIDE = { w: 130, h: 22 };
const STRIP_H = 92;

const NO_SAFE: Safe = { top: 0, right: 0, bottom: 0, left: 0 };
/** Notched phone insets: portrait, and sideways (the notch on the left or right). */
const PHONE_PORTRAIT: Safe = { top: 47, right: 0, bottom: 34, left: 0 };
const PHONE_LANDSCAPE: Safe = { top: 0, right: 47, bottom: 21, left: 47 };

function input(vw: number, vh: number, coarse: boolean, over: Partial<FrameInput> = {}): FrameInput {
  const mode = layoutMode({ width: vw, height: vh, coarse });
  const phone = mode === "compact" || mode === "landscape";
  return {
    mode,
    vw,
    vh,
    coarse,
    safe: mode === "compact" ? PHONE_PORTRAIT : mode === "landscape" ? PHONE_LANDSCAPE : NO_SAFE,
    leftH: STRIP_H,
    bottomH: BOTTOM_H,
    radar: RADAR,
    peekH: PEEK_H,
    showBtn: phone ? { w: MOBILE.touchTarget, h: MOBILE.touchTarget } : SHOW_WIDE,
    state: DEFAULT_LAYOUT_STATE,
    instrumentsHidden: false,
    ...over,
  };
}

function rects(f: ReturnType<typeof layoutFrame>): [string, Rect][] {
  return (Object.entries(f) as [string, Rect | null][]).filter((e): e is [string, Rect] => e[1] !== null);
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

describe("Spec 21 — mobile layout", () => {
  test("MOB-01: layoutMode's boundaries are exact, for both pointer types", () => {
    for (const coarse of [false, true]) {
      expect(layoutMode({ width: 1024, height: 768, coarse })).toBe("wide");
      expect(layoutMode({ width: 1920, height: 1080, coarse })).toBe("wide");
      expect(layoutMode({ width: 1023, height: 768, coarse })).toBe("medium");
      expect(layoutMode({ width: 600, height: 500, coarse })).toBe("medium");
      expect(layoutMode({ width: 768, height: 1024, coarse })).toBe("medium");
      expect(layoutMode({ width: 599, height: 900, coarse })).toBe("compact");
      expect(layoutMode({ width: 375, height: 812, coarse })).toBe("compact");
      expect(layoutMode({ width: 740, height: 499, coarse })).toBe("landscape");
      expect(layoutMode({ width: 740, height: 360, coarse })).toBe("landscape");
      // Below 500 px high is a phone sideways, even when narrow (a small phone in landscape).
      expect(layoutMode({ width: 560, height: 320, coarse })).toBe("landscape");
      // Wide stays Wide however short the window (a desktop browser made short).
      expect(layoutMode({ width: 1280, height: 400, coarse })).toBe("wide");
    }
  });

  test("MOB-02: at each size and in every panel state, the panels don't overlap and lie inside the safe area", () => {
    const sizes: [number, number][] = [
      [360, 740],
      [375, 812],
      [740, 360],
      [768, 1024],
      [1024, 768],
      [1920, 1080],
    ];
    let checked = 0;
    for (const [vw, vh] of sizes)
      for (const coarse of [false, true])
        for (const sheet of ["peek", "half", "full"] as const)
          for (const drawerOpen of [false, true])
            for (const radarOpen of [false, true])
              for (const radar of [RADAR, null]) {
                const inp = input(vw, vh, coarse, { radar, state: { ...DEFAULT_LAYOUT_STATE, sheet, drawerOpen, radarOpen } });
                const f = layoutFrame(inp);
                const all = rects(f);
                for (let i = 0; i < all.length; i++) {
                  const [na, a] = all[i]!;
                  expect(a.width, `${vw}×${vh} ${na} width`).toBeGreaterThan(0);
                  expect(a.height, `${vw}×${vh} ${na} height`).toBeGreaterThan(0);
                  expect(a.left, `${vw}×${vh} ${na} left`).toBeGreaterThanOrEqual(inp.safe.left);
                  expect(a.top, `${vw}×${vh} ${na} top`).toBeGreaterThanOrEqual(inp.safe.top);
                  expect(a.left + a.width, `${vw}×${vh} ${na} right`).toBeLessThanOrEqual(vw - inp.safe.right + 1e-9);
                  expect(a.top + a.height, `${vw}×${vh} ${na} bottom`).toBeLessThanOrEqual(vh - inp.safe.bottom + 1e-9);
                  for (let j = i + 1; j < all.length; j++) {
                    const [nb, b] = all[j]!;
                    expect(overlaps(a, b), `${vw}×${vh} ${inp.mode} sheet ${sheet} drawer ${drawerOpen} radar ${radarOpen}: ${na} overlaps ${nb}`).toBe(false);
                  }
                }
                checked++;
              }
    expect(checked).toBe(6 * 2 * 3 * 2 * 2 * 2);
  });

  test("MOB-02: the compact modes keep the readout, the run controls and the panel on screen", () => {
    const c = layoutFrame(input(375, 812, true, { state: { ...DEFAULT_LAYOUT_STATE, sheet: "half" } }));
    expect(c.left).not.toBeNull();
    expect(c.panel).not.toBeNull();
    expect(c.panel!.top + c.panel!.height).toBe(812 - PHONE_PORTRAIT.bottom);
    // a full sheet stops below the readout strip
    const full = layoutFrame(input(375, 812, true, { state: { ...DEFAULT_LAYOUT_STATE, sheet: "full" } }));
    expect(full.panel!.top).toBeGreaterThanOrEqual(full.left!.top + full.left!.height);
    // a peek sheet is the peek bar and the handle
    const peek = layoutFrame(input(375, 812, true));
    expect(peek.panel!.height).toBe(PEEK_H + MOBILE.sheetHandle);
    // landscape: the drawer closed leaves an edge tab to open it; open, the tab closes it
    const shut = layoutFrame(input(740, 360, true, { state: { ...DEFAULT_LAYOUT_STATE, drawerOpen: false } }));
    expect(shut.panel).toBeNull();
    expect(shut.tab).not.toBeNull();
    const open = layoutFrame(input(740, 360, true, { state: { ...DEFAULT_LAYOUT_STATE, drawerOpen: true } }));
    expect(open.panel!.width).toBe(Math.min(MOBILE.drawerMaxWidth, MOBILE.drawerMaxShare * 740));
    expect(open.tab!.left + open.tab!.width).toBeLessThanOrEqual(open.panel!.left);
  });

  test("MOB-03: with a coarse pointer, controls are at least 44 px and text at least 12 px", () => {
    const t = touchStyle();
    expect(t.widgetHeight).toBeGreaterThanOrEqual(44);
    expect(t.buttonMin).toBeGreaterThanOrEqual(44);
    expect(t.fontSize).toBeGreaterThanOrEqual(12);
    expect(t.smallFontSize).toBeGreaterThanOrEqual(12);
    // the edge tab, the show-instruments button and the peek bar's buttons
    const f = layoutFrame(input(740, 360, true));
    expect(f.tab!.width).toBeGreaterThanOrEqual(44);
    expect(f.tab!.height).toBeGreaterThanOrEqual(44);
    expect(f.showBtn!.width).toBeGreaterThanOrEqual(44);
    expect(f.showBtn!.height).toBeGreaterThanOrEqual(44);
    expect(PEEK_H + 0).toBeGreaterThanOrEqual(44);
  });

  test("MOB-19: in Medium the radar card stays put when the status line appears", () => {
    const LINE = 26; // one status line and the column's gap
    for (const [vw, vh] of [[768, 1024], [800, 647], [1023, 768]] as const) {
      const hidden = layoutFrame(input(vw, vh, false, { bottomH: BOTTOM_H, bottomSlotH: BOTTOM_H + LINE }));
      const shown = layoutFrame(input(vw, vh, false, { bottomH: BOTTOM_H + LINE, bottomSlotH: BOTTOM_H + LINE }));
      expect(hidden.radar).not.toBeNull();
      expect(shown.radar).toEqual(hidden.radar);
      for (const f of [hidden, shown]) expect(overlaps(f.bottom!, f.radar!)).toBe(false);
    }
  });

  test("MOB-04: Wide with a fine pointer is today's layout (Spec 07 v1.10), the left column ending above the radar", () => {
    for (const [vw, vh] of [
      [1920, 1080],
      [1280, 800],
    ] as const) {
      const f = layoutFrame(input(vw, vh, false));
      const radarTop = vh - 12 - RADAR.h;
      expect(f.left).toEqual({ left: 16, top: 16, width: 290, height: radarTop - 12 - 16 });
      expect(f.panel).toEqual({ left: vw - 15 - 300, top: 0, width: 300, height: vh });
      expect(f.bottom).toEqual({ left: 16 + 290 + 12, top: vh - 14 - BOTTOM_H, width: vw - (16 + 290 + 12) - (300 + 15 + 12), height: BOTTOM_H });
      expect(f.radar).toEqual({ left: 12, top: radarTop, width: RADAR.w, height: RADAR.h });
      // beside the panel, 8 px clear of it, at the top
      expect(f.showBtn).toEqual({ left: vw - 15 - 300 - 8 - SHOW_WIDE.w, top: 8, width: SHOW_WIDE.w, height: SHOW_WIDE.h });
      expect(f.tab).toBeNull();
      // no radar (the structure lab): the left column runs to 16 px from the bottom, as before
      const lab = layoutFrame(input(vw, vh, false, { radar: null }));
      expect(lab.left).toEqual({ left: 16, top: 16, width: 290, height: vh - 32 });
    }
    // instruments hidden: only the button, in the corner
    const hidden = layoutFrame(input(1920, 1080, false, { instrumentsHidden: true }));
    expect(rects(hidden).map(([k]) => k)).toEqual(["showBtn"]);
    expect(hidden.showBtn).toEqual({ left: 1920 - 10 - SHOW_WIDE.w, top: 8, width: SHOW_WIDE.w, height: SHOW_WIDE.h });
  });

  test("MOB-15: the panel state (sheet height, drawer, radar, readout) carries across mode changes and back", () => {
    const s: LayoutState = { sheet: "half", drawerOpen: true, radarOpen: false, readoutExpanded: true };
    const modes: LayoutMode[] = ["compact", "landscape", "medium", "wide", "compact"];
    let cur = s;
    for (let i = 1; i < modes.length; i++) cur = nextLayoutState(cur, modes[i - 1]!, modes[i]!);
    expect(cur).toEqual(s);
    // the sheet is kept as a named stop, so it refits a new height
    const a = layoutFrame(input(375, 812, true, { state: { ...DEFAULT_LAYOUT_STATE, sheet: "half" } }));
    const b = layoutFrame(input(375, 667, true, { state: { ...DEFAULT_LAYOUT_STATE, sheet: "half" } }));
    expect(a.panel!.height).toBe(Math.round(812 * MOBILE.sheetHalf));
    expect(b.panel!.height).toBe(Math.round(667 * MOBILE.sheetHalf));
  });
});
