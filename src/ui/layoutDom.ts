/**
 * Places the page's panels on the layout's rectangles (Spec 21): the mode classes on <body>, the
 * control panel in its host (right column, bottom sheet or side drawer), the peek bar, the drawer
 * tab, touch sizing, ⓘ help on touch, and the gesture hint. The rectangles come from `layoutFrame`
 * (pure, tested); this file only measures and applies them.
 */
import { MOBILE } from "../config/render";
import {
  DEFAULT_LAYOUT_STATE,
  layoutFrame,
  layoutMode,
  nextLayoutState,
  touchStyle,
  type LayoutMode,
  type LayoutState,
  type Rect,
  type Safe,
  type SheetStop,
} from "./layout";

/** A control in the compact sheet's peek bar: the run controls always in reach. */
export type PeekItem =
  | { kind: "button"; label: () => string; title: string; onClick: (l: Layout) => void; visible?: (l: Layout) => boolean; enabled?: () => boolean; active?: (l: Layout) => boolean }
  | { kind: "select"; title: string; options: () => [label: string, value: string][]; value: () => string; onChange: (v: string) => void; visible?: (l: Layout) => boolean; enabled?: () => boolean };

export interface LayoutHosts {
  /** The control panel's root (lil-gui). */
  panel: HTMLElement;
  left: HTMLElement;
  bottom: HTMLElement;
  /** The radar card (the town sim), or null (the lab). */
  radar?: HTMLElement | null;
  /** The show/hide-instruments button, or null. */
  showBtn?: HTMLElement | null;
  /** The readout, which the compact modes shorten (tap to show it all). */
  readout?: HTMLElement | null;
  peek: PeekItem[];
}

export interface Layout {
  readonly mode: LayoutMode;
  readonly coarse: boolean;
  readonly state: LayoutState;
  setRadarOpen(open: boolean): void;
  setSheet(s: SheetStop): void;
  setDrawerOpen(open: boolean): void;
  /** The page's left so many px belong to something else (Spec 24, the town's map): every panel goes beside it. */
  setInset(px: number): void;
  /** Re-measure and re-place now. */
  update(): void;
}

const coarseQuery = matchMedia("(pointer: coarse)");
/** `?touch` in the URL: touch sizing with a mouse, to check tablets on a desktop (dev). */
const forceTouch = new URLSearchParams(location.search).has("touch");
export const isCoarse = (): boolean => forceTouch || coarseQuery.matches;

/** The safe-area insets, read through a hidden element padded by env(). */
function readSafe(probe: HTMLElement): Safe {
  const cs = getComputedStyle(probe);
  return { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
}

/** How much of the page's left side the panels leave free (px). */
let inset = 0;
function place(el: HTMLElement, r: Rect | null, how: "box" | "bottom" | "top" | "at"): void {
  if (!r) {
    el.style.display = "none";
    return;
  }
  el.style.display = "";
  el.style.left = `${r.left + inset}px`;
  el.style.right = "auto";
  if (how === "at") {
    // just its position; its size is its own (the layout measured it)
    el.style.top = `${r.top}px`;
    el.style.bottom = "auto";
    return;
  }
  el.style.width = `${r.width}px`;
  if (how === "bottom") {
    // anchored at its bottom edge, its own height (it grows upward as text wraps)
    el.style.top = "auto";
    el.style.bottom = `${window.innerHeight - (r.top + r.height)}px`;
    el.style.height = "auto";
  } else {
    el.style.top = `${r.top}px`;
    el.style.bottom = "auto";
    el.style.height = how === "box" ? `${r.height}px` : "auto";
    if (how === "top") el.style.maxHeight = `${r.height}px`;
  }
}

/** ⓘ beside every control that has help text (a `title` tooltip on desktop), on touch. */
export function addTouchHelp(root: HTMLElement): void {
  for (const c of root.querySelectorAll<HTMLElement>(".controller[title], [data-help]")) {
    if (c.querySelector(":scope > .help-tap")) continue;
    const text = c.title || c.dataset.help || "";
    if (!text) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "help-tap";
    b.textContent = "ⓘ";
    b.setAttribute("aria-label", "Help");
    const box = document.createElement("div");
    box.className = "help-text";
    box.textContent = text;
    box.hidden = true;
    b.onclick = (e) => {
      e.stopPropagation();
      box.hidden = !box.hidden;
    };
    c.append(b);
    c.after(box);
  }
}

export function installLayout(h: LayoutHosts): Layout {
  const body = document.body;
  let state: LayoutState = { ...DEFAULT_LAYOUT_STATE };
  let mode: LayoutMode = "wide";
  let first = true;
  let coarse = isCoarse();

  const api: Layout = {
    get mode() {
      return mode;
    },
    get coarse() {
      return coarse;
    },
    get state() {
      return state;
    },
    setRadarOpen,
    setSheet,
    setDrawerOpen,
    setInset,
    update,
  };
  const safeProbe = document.createElement("div");
  safeProbe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  body.appendChild(safeProbe);

  // The control panel's host: right column, bottom sheet or side drawer.
  const host = document.createElement("div");
  host.className = "panel-host";
  const handle = document.createElement("div");
  handle.className = "sheet-handle";
  handle.innerHTML = "<i></i>";
  handle.setAttribute("role", "button");
  handle.setAttribute("aria-label", "Resize the controls");
  const peek = document.createElement("div");
  peek.className = "peek-bar";
  const drawerHead = document.createElement("div");
  drawerHead.className = "drawer-head";
  const scroll = document.createElement("div");
  scroll.className = "panel-scroll";
  h.panel.classList.remove("autoPlace");
  scroll.appendChild(h.panel);
  host.append(handle, peek, drawerHead, scroll);
  body.appendChild(host);
  const tab = document.createElement("button");
  tab.type = "button";
  tab.className = "drawer-tab";
  tab.setAttribute("aria-label", "Controls");
  body.appendChild(tab);
  h.radar?.classList.add("radar-card");
  h.showBtn?.classList.add("show-btn");

  // ---- Peek bar (and the drawer's head, which carries the same run controls) ----
  type Built = { item: PeekItem; els: HTMLElement[] };
  const built: Built[] = [];
  const buildItem = (item: PeekItem): HTMLElement => {
    if (item.kind === "button") {
      const b = document.createElement("button");
      b.type = "button";
      b.title = item.title;
      b.setAttribute("aria-label", item.title);
      b.onclick = (e) => {
        e.stopPropagation();
        item.onClick(api);
        refreshPeek();
      };
      return b;
    }
    const s = document.createElement("select");
    s.title = item.title;
    s.setAttribute("aria-label", item.title);
    s.onchange = () => item.onChange(s.value);
    return s;
  };
  for (const item of h.peek) {
    const a = buildItem(item);
    const b = buildItem(item);
    peek.append(a);
    drawerHead.append(b);
    built.push({ item, els: [a, b] });
  }
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "drawer-close";
  closeBtn.textContent = "✕";
  closeBtn.title = "Close the controls";
  closeBtn.setAttribute("aria-label", "Close the controls");
  closeBtn.onclick = () => setDrawerOpen(false);
  drawerHead.append(closeBtn);
  function refreshPeek(): void {
    for (const { item, els } of built)
      for (const el of els) {
        el.hidden = item.visible ? !item.visible(api) : false;
        if (el.hidden) continue;
        const on = item.enabled ? item.enabled() : true;
        if (item.kind === "button") {
          const t = item.label();
          if (el.textContent !== t) el.textContent = t;
          (el as HTMLButtonElement).disabled = !on;
          el.classList.toggle("on", item.active ? item.active(api) : false);
        } else {
          const s = el as HTMLSelectElement;
          const opts = item.options();
          const sig = opts.map((o) => o.join("=")).join("|");
          if (s.dataset.sig !== sig) {
            s.replaceChildren(...opts.map(([l, v]) => new Option(l, v)));
            s.dataset.sig = sig;
          }
          if (document.activeElement !== s && s.value !== item.value()) s.value = item.value();
          s.disabled = !on;
        }
      }
  }

  // ---- Sheet: tap the handle to step through its heights, or drag it ----
  const stops: SheetStop[] = ["peek", "half", "full"];
  let drag: { y: number; top: number; moved: boolean } | null = null;
  handle.addEventListener("pointerdown", (e) => {
    if (mode !== "compact") return;
    drag = { y: e.clientY, top: host.getBoundingClientRect().top, moved: false };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 6) drag.moved = true;
    if (drag.moved) {
      const top = Math.max(0, drag.top + dy);
      host.style.top = `${top}px`;
      host.style.height = `${window.innerHeight - safe.bottom - top}px`;
    }
  });
  handle.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) {
      setSheet(stops[(stops.indexOf(state.sheet) + 1) % stops.length]!);
      return;
    }
    // the nearest stop to where it was let go
    const top = host.getBoundingClientRect().top;
    let best: SheetStop = state.sheet;
    let bestD = Infinity;
    for (const s of stops) {
      const r = frameFor({ ...state, sheet: s }).panel;
      if (!r) continue;
      const dist = Math.abs(r.top - top);
      if (dist < bestD) (bestD = dist), (best = s);
    }
    setSheet(best);
    update();
  });
  tab.onclick = () => setDrawerOpen(!state.drawerOpen);

  // ---- Readout: the compact modes show the rating, wind and stage; a tap shows it all ----
  if (h.readout) {
    h.readout.addEventListener("click", () => {
      if (mode !== "compact" && mode !== "landscape") return;
      state = { ...state, readoutExpanded: !state.readoutExpanded };
      body.classList.toggle("readout-expanded", state.readoutExpanded);
      update();
    });
  }

  // ---- Measuring and placing ----
  let safe: Safe = { top: 0, right: 0, bottom: 0, left: 0 };
  const measureRadar = (): { w: number; h: number } | null => {
    if (!h.radar) return null;
    const d = h.radar.style.display;
    h.radar.style.display = "";
    const r = { w: h.radar.offsetWidth, h: h.radar.offsetHeight };
    h.radar.style.display = d;
    return r;
  };
  const measureShow = (): { w: number; h: number } => {
    if (!h.showBtn) return { w: 0, h: 0 };
    const d = h.showBtn.style.display;
    h.showBtn.style.display = "";
    const r = { w: h.showBtn.offsetWidth, h: h.showBtn.offsetHeight };
    h.showBtn.style.display = d;
    return r;
  };
  /** An element's content height, measured even while the layout has it hidden. */
  const natural = (el: HTMLElement): number => {
    const d = el.style.display;
    const hgt = el.style.height;
    el.style.display = "";
    el.style.height = "auto";
    const n = el.scrollHeight;
    el.style.display = d;
    el.style.height = hgt;
    return n;
  };
  /** The bottom column's height with its status line showing at least one line (Spec 21 v1.8). */
  const slotHeight = (): number => {
    const st = h.bottom.querySelector<HTMLElement>(".run-status");
    if (!st || !st.hidden) return natural(h.bottom);
    const text = st.textContent;
    st.hidden = false;
    st.textContent = "\u00a0";
    const n = natural(h.bottom);
    st.textContent = text;
    st.hidden = true;
    return n;
  };
  function frameFor(s: LayoutState) {
    return layoutFrame({
      mode,
      vw: window.innerWidth - inset,
      vh: window.innerHeight,
      coarse,
      safe,
      leftH: natural(h.left),
      bottomH: natural(h.bottom),
      bottomSlotH: slotHeight(),
      radar: measureRadar(),
      peekH: (peek.offsetHeight || MOBILE.touchTarget + 8) + dockHeight(),
      showBtn: measureShow(),
      state: s,
      instrumentsHidden: body.classList.contains("instruments-hidden"),
    });
  }

  // The pin dock (ui/probe.ts): in Compact its one card sits in the sheet just above the peek
  // bar (Spec 21 v1.2), elsewhere in the left column where the probe put it.
  let dock: HTMLElement | null = null;
  let dockNext: Node | null = null;
  function placeDock(): void {
    if (!dock) {
      dock = h.left.querySelector<HTMLElement>("[data-probe-dock]");
      if (!dock) return;
      dockNext = dock.nextSibling;
      new ResizeObserver(schedule).observe(dock);
    }
    if (mode === "compact") {
      if (dock.parentElement !== host) host.insertBefore(dock, peek);
    } else if (dock.parentElement !== h.left) h.left.insertBefore(dock, dockNext && dockNext.parentNode === h.left ? dockNext : null);
  }

  /** The pin card's height in the sheet, margins included (0 outside it). */
  function dockHeight(): number {
    if (!dock || dock.parentElement !== host || dock.hidden) return 0;
    const cs = getComputedStyle(dock);
    return Math.ceil(dock.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom));
  }

  let pending = false;
  function update(): void {
    pending = false;
    const nextMode = layoutMode({ width: window.innerWidth - inset, height: window.innerHeight, coarse });
    if (nextMode !== mode || first) {
      first = false;
      state = nextLayoutState(state, mode, nextMode);
      for (const m of ["wide", "medium", "compact", "landscape"]) body.classList.toggle(`mode-${m}`, m === nextMode);
      mode = nextMode;
      // the panel's width follows the mode (lil-gui reads --width)
      const w = mode === "wide" ? MOBILE.widePanelWidth : mode === "medium" ? MOBILE.mediumPanelWidth : null;
      if (w) h.panel.style.setProperty("--width", `${w}px`);
      else h.panel.style.removeProperty("--width");
    }
    body.classList.toggle("pointer-coarse", coarse);
    body.classList.toggle("sheet-peek", mode === "compact" && state.sheet === "peek");
    body.classList.toggle("drawer-open", mode === "landscape" && state.drawerOpen);
    safe = readSafe(safeProbe);
    placeDock();
    refreshPeek();
    const f = frameFor(state);
    const hidden = body.classList.contains("instruments-hidden");
    place(h.left, f.left, mode === "compact" ? "top" : "box");
    if (mode === "landscape" && !state.drawerOpen) host.style.display = "none";
    else if (!hidden) place(host, f.panel, "box");
    place(h.bottom, f.bottom, "bottom");
    if (h.radar) place(h.radar, f.radar, "bottom");
    if (h.showBtn) place(h.showBtn, f.showBtn, "at");
    if (f.tab && !hidden) {
      place(tab, f.tab, "box");
      tab.textContent = state.drawerOpen ? "›" : "‹";
    } else tab.style.display = "none";
  }
  const schedule = (): void => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(update);
  };

  function setSheet(s: SheetStop): void {
    state = { ...state, sheet: s };
    host.dataset.sheet = s;
    update();
  }
  function setDrawerOpen(open: boolean): void {
    state = { ...state, drawerOpen: open };
    update();
  }
  function setInset(px: number): void {
    inset = px;
    update();
  }
  function setRadarOpen(open: boolean): void {
    state = { ...state, radarOpen: open };
    update();
  }

  // Touch sizing (MOB-03): lil-gui's own variables, and our controls through CSS.
  const t = touchStyle();
  const touchCss = document.createElement("style");
  // (!important: lil-gui's own touch rule for nested folders is more specific)
  touchCss.textContent = `body.pointer-coarse .lil-gui, body.pointer-coarse .lil-gui .lil-gui { --widget-height: ${t.widgetHeight}px !important; --font-size: ${t.fontSize}px !important; --spacing: ${t.spacing}px !important; --title-height: ${t.widgetHeight}px !important; }
.pointer-coarse { --touch-min: ${t.buttonMin}px; --touch-font: ${t.smallFontSize}px; }`;
  document.head.appendChild(touchCss);

  window.addEventListener("resize", schedule);
  window.addEventListener("orientationchange", schedule);
  coarseQuery.addEventListener("change", () => {
    coarse = isCoarse();
    schedule();
  });
  new ResizeObserver(schedule).observe(h.left);
  new ResizeObserver(schedule).observe(h.bottom);
  if (h.radar) new ResizeObserver(schedule).observe(h.radar);
  new ResizeObserver(schedule).observe(peek);
  new MutationObserver(schedule).observe(body, { attributes: true, attributeFilter: ["class"] });
  // the peek bar's labels follow the sim (spawned, stopped, paused)
  setInterval(refreshPeek, 250);
  host.dataset.sheet = state.sheet;
  update();
  if (coarse) addTouchHelp(h.panel);
  coarseQuery.addEventListener("change", () => isCoarse() && addTouchHelp(h.panel));

  // (dev: the layout audit reflows first, so it measures the settled layout even where frames
  // are throttled, as in a background tab)
  if (import.meta.env.DEV) Object.assign(window, { __layout: api });
  return api;
}
