/**
 * A dev check of the page as laid out (Spec 21, MOB-02 and MOB-03 on the real DOM): panels that
 * overlap or leave the safe area, controls smaller than 44 px with a coarse pointer, and text under
 * 12 px. `auditLayout()` in the console (dev builds); slice notes record its results per size.
 */
import { MOBILE } from "../config/render";

interface Box {
  name: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const visible = (e: Element): boolean => {
  const r = e.getBoundingClientRect();
  const cs = getComputedStyle(e);
  return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
};

/** The box of what a panel shows: a column's own box is taller than its content. */
function contentBox(name: string, el: Element): Box | null {
  if (!visible(el)) return null;
  const kids = [...el.children].filter(visible);
  const rs = (kids.length && (el.matches(".left-col, .bottom-col, .panel-host")) ? kids : [el]).map((k) => k.getBoundingClientRect());
  if (!rs.length) return null;
  return {
    name,
    left: Math.min(...rs.map((r) => r.left)),
    top: Math.min(...rs.map((r) => r.top)),
    right: Math.max(...rs.map((r) => r.right)),
    bottom: Math.max(...rs.map((r) => r.bottom)),
  };
}

export function auditLayout(): {
  mode: string;
  size: string;
  overlaps: string[];
  outside: string[];
  smallTargets: string[];
  tinyText: string[];
} {
  (window as unknown as { __layout?: { update(): void } }).__layout?.update();
  const panels: [string, string][] = [
    ["readout", ".left-col"],
    ["panel", ".panel-host"],
    ["bottom", ".bottom-col"],
    ["radar", ".radar-card"],
    ["showBtn", ".show-btn"],
    ["tab", ".drawer-tab"],
  ];
  const boxes = panels.map(([n, s]) => {
    const el = document.querySelector(s);
    return el ? contentBox(n, el) : null;
  }).filter((b): b is Box => !!b);
  const overlaps: string[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      // (1 px of anti-aliased edge is not an overlap)
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(`${a.name} × ${b.name}`);
    }
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const safe = { top: parseFloat(cs.paddingTop), right: parseFloat(cs.paddingRight), bottom: parseFloat(cs.paddingBottom), left: parseFloat(cs.paddingLeft) };
  probe.remove();
  const outside = boxes
    .filter((b) => b.left < safe.left - 1 || b.top < safe.top - 1 || b.right > innerWidth - safe.right + 1 || b.bottom > innerHeight - safe.bottom + 1)
    .map((b) => b.name);

  const coarse = document.body.classList.contains("pointer-coarse");
  const roots = [...panels.map(([, s]) => s), ".town-map"].flatMap((s) => [...document.querySelectorAll(s)]);
  const smallTargets: string[] = [];
  const tinyText: string[] = [];
  const min = MOBILE.touchTarget;
  for (const root of roots)
    for (const e of [root, ...root.querySelectorAll("*")]) {
      if (!visible(e)) continue;
      const he = e as HTMLElement;
      const clickable = e.matches("button, select, input, label, summary") || !!he.onclick || getComputedStyle(e).cursor === "pointer";
      // (a checkbox inside its label is hit through the label; text inside a button through the button)
      const inside = e.matches("input[type=checkbox]") && !!e.closest("label");
      // (inside a tappable parent: a readout line, a card's title; the parent is the hit area)
      const nested =
        !e.matches("button, select, input, label") &&
        (!!e.parentElement?.closest("button, label, .tap-target") || (!!e.parentElement && getComputedStyle(e.parentElement).cursor === "pointer"));
      if (coarse && clickable && !inside && !nested) {
        const r = e.getBoundingClientRect();
        if (r.width < min - 0.5 || r.height < min - 0.5)
          smallTargets.push(`${e.tagName.toLowerCase()} "${(he.textContent || he.title || "").trim().slice(0, 28)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
      const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      const fs = parseFloat(getComputedStyle(e).fontSize);
      if (coarse && ownText && fs < MOBILE.minFontPx) tinyText.push(`"${he.textContent!.trim().slice(0, 28)}" ${fs}px`);
    }
  return { mode: document.body.className, size: `${innerWidth}×${innerHeight}`, overlaps, outside, smallTargets, tinyText };
}

/** `auditLayout` in every panel state of the current mode, every folder open and the panel scrolled
 *  through: the sheet at each height (Compact), the drawer open and closed (Landscape compact). */
export async function auditAllStates(): Promise<{ size: string; mode: string; overlaps: string[]; outside: string[]; smallTargets: string[]; tinyText: string[] }> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const acc = { overlaps: new Set<string>(), outside: new Set<string>(), smallTargets: new Set<string>(), tinyText: new Set<string>() };
  const add = (): void => {
    const a = auditLayout();
    for (const k of ["overlaps", "outside", "smallTargets", "tinyText"] as const) a[k].forEach((x) => acc[k].add(x));
  };
  const scrollAll = async (): Promise<void> => {
    const sc = document.querySelector<HTMLElement>(".lil-gui.root > .children");
    if (!sc) return;
    for (let y = 0; y <= sc.scrollHeight; y += 250) {
      sc.scrollTop = y;
      await wait(40);
      add();
    }
    sc.scrollTop = 0;
  };
  document.querySelectorAll<HTMLElement>(".lil-gui.closed > .title").forEach((t) => t.click());
  await wait(200);
  const cls = document.body.classList;
  if (cls.contains("mode-compact")) {
    const h = document.querySelector<HTMLElement>(".sheet-handle")!;
    for (let i = 0; i < 3; i++) {
      add();
      if (!cls.contains("sheet-peek")) await scrollAll();
      h.dispatchEvent(new PointerEvent("pointerdown", { clientY: 1, pointerId: 1, bubbles: true }));
      h.dispatchEvent(new PointerEvent("pointerup", { clientY: 1, pointerId: 1, bubbles: true }));
      await wait(250);
    }
  } else if (cls.contains("mode-landscape")) {
    add();
    document.querySelector<HTMLElement>(".drawer-tab")?.click();
    await wait(250);
    add();
    await scrollAll();
    document.querySelector<HTMLElement>(".drawer-close")?.click();
    await wait(250);
  } else {
    add();
    await scrollAll();
  }
  return {
    size: `${innerWidth}×${innerHeight}`,
    mode: document.body.className,
    overlaps: [...acc.overlaps],
    outside: [...acc.outside],
    smallTargets: [...acc.smallTargets],
    tinyText: [...acc.tinyText],
  };
}
