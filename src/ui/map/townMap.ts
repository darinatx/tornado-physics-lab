/**
 * The map of a generated town beside the picture (Spec 24, Slice F: the map; TOWN-27, TOWN-36, TOWN-37): its page element, what a hand does on it and the
 * thread that hands it the town.
 */
import { MAP_COLORS, MAP_LAND, TOWN_MAP as M } from "../../config/townMap";
import type { MapLand } from "../../config/townMap";
import { PATH, TILE, TOWN_TYPES } from "../../config/towns";
import type { Vec2 } from "../../core/math/vec";
import { pathLength, placeAt } from "../../core/storm/path";
import type { DamageEdges } from "../../sim/damageWidth";
import type { TownId } from "../../sim/mixedTown";
import type { TownMapData } from "../../sim/towns/mapData";
import type { FromMapWorker, ToMapWorker } from "../../sim/towns/mapWorker";
import { isGenerated, originOf, townOf } from "../../sim/towns/townId";
import type { GeneratedId } from "../../sim/towns/townId";
import type { TornadoParams } from "../../sim/types";
import { landKind, MapPainter } from "./draw";
import type { PathInk } from "./draw";
import { MapGestures } from "./gestures";
import type { MapAct, PathPart } from "./gestures";
import { blockBox, downtownBlocks } from "./land";
import { factsOf, partAt, pathLine, pulled, stations, within } from "./path";
import type { PathLine, Station } from "./path";
import { fitted, kept, slid, toPage, toTown, zoomed } from "./view";
import type { Box, MapView, Size } from "./view";

/** A path as it was put: its middle in the town's coordinates. */
export interface Placed {
  middle: Vec2;
  heading: number;
  tMature: number;
  /** An end was pulled: its length is now its own, not the preset's. */
  pulled: boolean;
}
export interface MapHost {
  town(): TownId;
  title(): string;
  params(): Readonly<TornadoParams>;
  /** Where the path's middle was put, in the town's coordinates; null: as the town has it. */
  middle(): Vec2 | null;
  /** Start the storm over there; null: on the first path. */
  place(p: Placed | null): void;
  /** Whether the tornado waits to be spawned. */
  waiting(): boolean;
  spawn(): void;
  /** The storm now, in the world's coordinates, and the radius of its core (m). */
  storm(): { time: number; x: number; z: number; r: number; over: boolean };
  /** The map takes this much of the page's left side (px; 0: none). */
  room(px: number): void;
}
export interface TownMap {
  readonly open: boolean;
  toggle(): void;
  show(on: boolean): void;
  /** Each frame: what has changed since. */
  update(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const button = (text: string, title: string, cls: string, click: () => void): HTMLButtonElement => {
  const b = el("button", cls, text);
  b.type = "button";
  b.title = title;
  b.setAttribute("aria-label", title);
  b.onclick = click;
  return b;
};
const km = (m: number): string => (m / 1000).toFixed(1);
const homesText = (n: number): string => (n < 1 ? "no homes" : `about ${(n < 100 ? Math.max(1, Math.round(n)) : n < 1000 ? Math.round(n / 10) * 10 : Math.round(n / 100) * 100).toLocaleString("en-US")} homes`);
const list = (l: readonly string[]): string => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]!}`);

export function createTownMap(host: MapHost): TownMap {
  // ---- The page's part ----
  const root = el("section", "town-map");
  root.hidden = true;
  root.setAttribute("aria-label", "Map of the town and the tornado's path");
  const title = el("h2");
  const head = el("header");
  head.append(title, button("✕", "Close the map", "tm-close", () => show(false)));
  const pic = el("div", "tm-pic");
  pic.tabIndex = 0;
  pic.setAttribute("role", "application");
  pic.setAttribute("aria-label", "Map. Arrow keys slide it, plus and minus zoom. With Shift the arrow keys move the tornado's path.");
  const [low, high] = [el("canvas"), el("canvas")];
  const wait = el("p", "tm-wait", "Drawing the map…");
  const zoomer = el("div", "tm-zoom");
  zoomer.append(
    button("+", "Closer", "", () => zoomBy(M.zoom)),
    button("−", "Farther", "", () => zoomBy(1 / M.zoom)),
  );
  const bar = el("div", "tm-bar");
  const barText = el("span");
  bar.append(barText);
  const north = el("div", "tm-north", "N");
  north.title = "North is up";
  pic.append(low, high, wait, zoomer, bar, north);
  const views = el("div", "tm-views");
  const downtownBtn = button("Downtown", "Show downtown", "", () => look("downtown"));
  views.append(
    button("Whole town", "Show the whole town", "", () => look("town")),
    button("The path", "Show the tornado's whole path", "", () => look("path")),
    downtownBtn,
  );
  const facts = el("div", "tm-facts");
  facts.setAttribute("aria-live", "polite");
  const [length, homes] = [el("b"), el("span")];
  facts.append(length, homes);
  const run = el("div", "tm-run");
  const reset = button("↺ Reset path", "Put the tornado back on its first path", "", () => {
    host.place(null);
    changed = true;
  });
  const spawn = button("🌪 Spawn tornado", "Start the tornado", "tm-spawn", () => {
    host.spawn();
    // (Where it covers the page one wants to see the storm.)
    if (!root.classList.contains("beside")) show(false);
  });
  run.append(reset, spawn);
  const key = el("ul", "tm-key");
  const keys = new Map<MapLand, HTMLElement>();
  for (const [k, v] of Object.entries(MAP_LAND) as [MapLand, (typeof MAP_LAND)[MapLand]][]) {
    const li = el("li");
    const i = el("i");
    i.style.background = v.color;
    li.append(i, v.label);
    keys.set(k, li);
    key.append(li);
  }
  const hint = el("p", "tm-hint", "Drag the path to move it. Pull either end to turn it or change its length.");
  root.append(head, pic, views, facts, run, hint, key);
  document.body.appendChild(root);
  const [g, h] = [low.getContext("2d")!, high.getContext("2d")!];

  // ---- What it shows ----
  let worker: Worker | null = null;
  let painter: MapPainter | null = null;
  /** The town the painter has, or waits for. */
  let shown: GeneratedId | null = null;
  let view: MapView = { x: 0, z: 0, s: 0.03 };
  let least = 0.005;
  let size: Size = { w: 0, h: 0 };
  let dpr = 1;
  let edges: DamageEdges[] = [];
  let edgesFor = "";
  let asked = 0;
  let changed = true;
  let moved = true;
  const asking = new Set<number>();
  /** A path in someone's hand: what it was, what it would be now. */
  let hand: { from: PathLine; was: ReturnType<MapHost["params"]>; now: Placed | null } | null = null;
  /** Where the running storm has been, in the town's coordinates. */
  let trail: Vec2[] = [];
  let trailTime = 0;

  const send = (m: ToMapWorker) => worker?.postMessage(m);
  function start(id: GeneratedId): void {
    shown = id;
    painter = null;
    asking.clear();
    wait.hidden = false;
    if (!worker) {
      worker = new Worker(new URL("../../sim/towns/mapWorker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<FromMapWorker>) => got(e.data);
      worker.onerror = (e) => console.error("map worker:", e.message);
    }
    send({ kind: "town", town: id });
  }
  function got(m: FromMapWorker): void {
    if (m.kind === "town") {
      const t = m.data;
      painter = new MapPainter(t);
      wait.hidden = true;
      downtownBtn.hidden = !downtownBlocks(t).length;
      look("both");
    } else if (m.kind === "width") {
      if (m.no === asked) [edges, changed] = [m.edges, true];
    } else {
      const N = tilesAcross();
      const k = m.data.j * N + m.data.i;
      if (!asking.delete(k)) return;
      painter?.give(k, m.data);
      moved = true;
    }
  }
  const tilesAcross = (): number => Math.round((painter!.t.n * painter!.t.c) / TILE);

  const boxOf = (l: readonly Vec2[], pad = 0): Box => l.reduce((b, p) => ({ x0: Math.min(b.x0, p.x - pad), z0: Math.min(b.z0, p.z - pad), x1: Math.max(b.x1, p.x + pad), z1: Math.max(b.z1, p.z + pad) }), { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity });
  const townBox = (t: TownMapData): Box => boxOf([...t.cells].map((k) => ({ x: t.x0 + ((k % t.n) + 0.5) * t.c, z: t.z0 + (Math.floor(k / t.n) + 0.5) * t.c })), t.c / 2);
  /** The picture's middle stays over the town or its path, so that neither gets lost. */
  const held = (v: MapView): MapView => {
    const [t, line] = [townBox(painter!.t), lineNow()];
    return kept(v, boxOf([{ x: t.x0, z: t.z0 }, { x: t.x1, z: t.z1 }, line.start, line.end]));
  };
  function look(what: "town" | "path" | "both" | "downtown"): void {
    if (!painter) return;
    const { t } = painter;
    const line = lineNow();
    const path = boxOf([line.start, line.end], 600);
    let box = what === "path" ? path : townBox(t);
    if (what === "both") {
      // (A metro whole is so large that its path would be a dot: the path with what lies round it.)
      const all = boxOf([{ x: box.x0, z: box.z0 }, { x: box.x1, z: box.z1 }, { x: path.x0, z: path.z0 }, { x: path.x1, z: path.z1 }]);
      const far = Math.max(all.x1 - all.x0, all.z1 - all.z0) > 40_000;
      box = far ? boxOf([line.start, line.end], 6000) : all;
    }
    if (what === "downtown") {
      const down = downtownBlocks(t).map(([u, v]) => blockBox(t, u, v));
      box = boxOf(down.flatMap((b) => [{ x: b.x0, z: b.z0 }, { x: b.x1, z: b.z1 }]), 200);
    }
    view = fitted(box, size, 0.05, M.closest);
    least = Math.min(fitted(townBox(t), size, 0.05).s, view.s) * 0.6;
    moved = true;
  }
  const zoomBy = (k: number, x = size.w / 2, y = size.h / 2): void => {
    if (!painter) return;
    view = held(zoomed(view, size, x, y, k, least, M.closest));
    moved = true;
  };

  // ---- The path ----
  const timing = (): TornadoParams => (hand?.now ? { ...hand.was, heading: hand.now.heading, tMature: hand.now.tMature } : { ...host.params() });
  const middle = (): Vec2 | null => (hand?.now ? hand.now.middle : host.middle());
  function lineNow(): PathLine {
    const line = pathLine(painter!.t, timing(), middle());
    // (A storm that runs may have been turned since: from where it has been to where it is bound.)
    const s = host.storm();
    if (hand?.now || host.waiting() || !trail.length) return line;
    const p = host.params();
    const was = placeAt(Math.min(s.time, line.seconds), p.heading, p);
    const whole = placeAt(line.seconds, p.heading, p);
    const now = trail[trail.length - 1]!;
    return { ...line, start: trail[0]!, end: s.over ? now : { x: now.x + whole.x - was.x, z: now.z + whole.z - was.z } };
  }
  function act(a: MapAct): void {
    if (!painter) return;
    if (a.do === "slide") view = held(slid(view, a.dx, a.dy));
    else if (a.do === "zoom") return zoomBy(a.k, a.x, a.y);
    else if (a.do === "pull") {
      hand ??= { from: lineNow(), was: host.params(), now: null };
      const { from, was } = hand;
      const by = { x: a.dx / view.s, z: a.dy / view.s };
      const half = TOWN_TYPES[painter.t.type].half;
      if (a.part === "path") hand.now = { middle: within({ x: (from.start.x + from.end.x) / 2 + by.x, z: (from.start.z + from.end.z) / 2 + by.z }, half), heading: was.heading, tMature: was.tMature, pulled: false };
      else {
        const e = from[a.part];
        const p = pulled(from, a.part, { x: e.x + by.x, z: e.z + by.z }, was);
        hand.now = { ...p, middle: within(p.middle, half), pulled: true };
      }
      changed = true;
      return;
    } else {
      const put = hand?.now;
      hand = null;
      changed = true;
      if (a.moved && put) host.place(put);
      return;
    }
    moved = true;
  }

  // ---- Hands ----
  const spot = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = pic.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const partUnder = (x: number, y: number, finger: boolean) => {
    if (!painter) return null;
    const line = lineNow();
    const wide = Math.max(0, ...edges.map((e) => Math.min(e.left, e.right)));
    return partAt(toPage(view, size, line.start), toPage(view, size, line.end), x, y, finger, wide * view.s);
  };
  const gestures = new MapGestures(partUnder);
  high.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    high.setPointerCapture(e.pointerId);
    pic.classList.add("by-hand");
    pic.focus({ preventScroll: true });
    gestures.down(e.pointerId, ...spot(e), e.pointerType === "touch");
    changed = true;
  });
  high.addEventListener("pointermove", (e) => {
    const [x, y] = spot(e);
    if (e.pointerType !== "touch" && painter) {
      const p = toTown(view, size, x, y);
      point(landKind(painter.t, p.x, p.z));
      if (!e.buttons) {
        const part = partUnder(x, y, false);
        if (part !== hover) [hover, changed] = [part, true];
        high.style.cursor = part ? "grab" : "default";
      } else high.style.cursor = "grabbing";
    }
    gestures.move(e.pointerId, x, y).forEach(act);
  });
  const up = (e: PointerEvent): void => {
    gestures.up(e.pointerId).forEach(act);
    high.style.cursor = "default";
    changed = true;
  };
  high.addEventListener("pointerup", up);
  high.addEventListener("pointercancel", (e) => {
    // (Taken away by the system: as if it had never been held.)
    hand = null;
    gestures.up(e.pointerId);
    changed = true;
  });
  high.addEventListener("pointerleave", () => {
    point(null);
    [hover, changed] = [null, true];
  });
  pic.addEventListener("wheel", (e) => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : 1;
    gestures.wheel(e.deltaX * k, e.deltaY * k, e.ctrlKey, ...spot(e), e.timeStamp).forEach(act);
  }, { passive: false });
  /** The part of the path under a mouse that isn't pressed. */
  let hover: PathPart | null = null;
  let pointed: MapLand | null = null;
  function point(k: MapLand | null): void {
    if (k === pointed) return;
    if (pointed) keys.get(pointed)!.classList.remove("on");
    if (k) keys.get(k)!.classList.add("on");
    pointed = k;
  }
  pic.addEventListener("keydown", (e) => {
    pic.classList.remove("by-hand");
    const step = 60;
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (way && e.shiftKey && painter) {
      act({ do: "pull", part: "path", dx: way[0] * step * 0.5, dy: way[1] * step * 0.5 });
      act({ do: "drop", moved: true });
    } else if (way) act({ do: "slide", dx: -way[0] * step, dy: -way[1] * step });
    else if (e.key === "+" || e.key === "=") zoomBy(M.zoom);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / M.zoom);
    else if (e.key === "Escape") show(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  // ---- Drawing ----
  function measure(): void {
    const [w, hgt, d] = [pic.clientWidth, pic.clientHeight, Math.min(2, devicePixelRatio || 1)];
    if (w === size.w && hgt === size.h && d === dpr) return;
    const first = !size.w;
    // (The same place stays in its middle.)
    size = { w, h: hgt };
    dpr = d;
    for (const c of [low, high]) [c.width, c.height] = [Math.round(w * d), Math.round(hgt * d)];
    if (first) look("both");
    moved = changed = true;
  }
  function askWidth(): void {
    const { vPeak, rMax, alpha, outerReach, inflowRatio, inflowLayer, updraftMax, cloudBase, overshoot, zPeak, rotation, stormType, translationSpeed, tUp, tMature, tRope } = timing();
    // (How long it is at full strength changes no width, only when it is reached.)
    const sig = [vPeak, rMax, alpha, outerReach, inflowRatio, inflowLayer, updraftMax, cloudBase, overshoot, zPeak, rotation, stormType, translationSpeed, tUp, tRope].join(" ");
    if (sig === edgesFor || !worker) return;
    edgesFor = sig;
    edgesMature = tMature;
    send({ kind: "width", no: ++asked, params: timing() });
  }
  let edgesMature = 0;
  /** The damage's edges at the times of the path as it is now. */
  function edgesNow(): DamageEdges[] {
    const { tUp, tMature } = timing();
    const later = tMature - edgesMature;
    return edges.map((e) => (e.t >= tUp + edgesMature - 1e-6 ? { ...e, t: e.t + later } : e.t > tUp ? { ...e, t: Math.min(e.t, tUp + tMature) } : e));
  }
  function inkNow(): { ink: PathInk; all: Station[]; line: PathLine } {
    const line = lineNow();
    const p = timing();
    const s = host.storm();
    const o = originOf(host.town());
    const running = !hand?.now && !host.waiting() && trail.length > 0;
    const gone = running ? placeAt(Math.min(s.time, line.seconds), p.heading, p) : null;
    const now = trail[trail.length - 1];
    const from = gone && now ? { x: now.x - gone.x, z: now.z - gone.z } : line.start;
    const all = stations(from, p, edgesNow());
    return {
      line,
      all,
      ink: { ahead: running ? (s.over ? [] : all.filter((q) => q.t >= s.time)) : all, trail: running ? trail : [], start: line.start, end: line.end, storm: running && !s.over ? { x: s.x + o.x, z: s.z + o.z, r: s.r } : null, held: gestures.holding ?? hover },
    };
  }
  function tell(line: PathLine, all: readonly Station[]): void {
    const m = Math.round(line.seconds / 60);
    const L = pathLength(timing());
    length.textContent = `${km(L)} km, ${m} ${m === 1 ? "minute" : "minutes"} on the ground${L > PATH.most - 40 ? " (the longest)" : ""}`;
    const f = factsOf(painter!.t, all);
    homes.textContent = f.parts.length ? `${homesText(f.homes).replace(/^./, (c) => c.toUpperCase())} in its way. It crosses ${list(f.parts)}.` : f.homes >= 1 ? `It passes beside the town: ${homesText(f.homes)} in its way.` : "It stays in the fields: no homes in its way.";
  }
  function bars(): void {
    let step = 50;
    for (const s of [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000]) if (s * view.s < Math.min(130, size.w * 0.3)) step = s;
    bar.style.width = `${step * view.s}px`;
    barText.textContent = step >= 1000 ? `${step / 1000} km` : `${step} m`;
  }

  let sig = "";
  let spawnText = "";
  function update(): void {
    const id = host.town();
    const s = host.storm();
    // The storm's trail, whether anyone looks or not.
    if (host.waiting() || s.time < trailTime) trail = [];
    trailTime = s.time;
    if (!host.waiting() && !s.over) {
      const o = originOf(id);
      const at = { x: s.x + o.x, z: s.z + o.z };
      const l = trail[trail.length - 1];
      if (!l || Math.hypot(at.x - l.x, at.z - l.z) > 25) {
        trail.push(at);
        changed = true;
      }
    }
    if (root.hidden) return;
    if (!isGenerated(id)) return show(false);
    if (townOf(id) !== shown) start(townOf(id));
    const name = host.title();
    if (title.textContent !== (name || "Map")) title.textContent = name || "Map";
    const text = host.waiting() ? "🌪 Spawn tornado" : "🌪 Tornado running";
    if (text !== spawnText) [spawn.textContent, spawn.disabled] = [(spawnText = text), !host.waiting()];
    measure();
    if (!painter) return;
    const p = host.params();
    const mid = host.middle();
    const now = [p.heading, p.translationSpeed, p.tUp, p.tMature, p.tRope, mid?.x, mid?.z, host.waiting()].join(" ");
    if (now !== sig) [sig, changed] = [now, true];
    reset.disabled = !mid;
    askWidth();
    for (const w of painter.wanted(view, size)) {
      if (asking.size >= M.ask) break;
      if (painter.has(w.key) || asking.has(w.key)) continue;
      asking.add(w.key);
      send({ kind: "tile", i: w.i, j: w.j });
    }
    if (moved) {
      painter.town(g, view, size, dpr);
      bars();
    }
    if (moved || changed) {
      const { ink, all, line } = inkNow();
      painter.path(h, view, size, dpr, ink);
      if (changed) tell(line, all);
    }
    moved = changed = false;
  }

  function show(on: boolean): void {
    if (on === !root.hidden || (on && !isGenerated(host.town()))) return;
    root.hidden = !on;
    document.body.classList.toggle("map-open", on);
    place();
    if (on) {
      size = { w: 0, h: 0 };
      edgesFor = "";
      update();
      pic.classList.add("by-hand");
      pic.focus({ preventScroll: true });
    } else {
      worker?.terminate();
      worker = null;
      painter = null;
      shown = null;
      asking.clear();
      hand = null;
    }
  }
  /** Beside the picture where the page is wide enough, else over it. */
  function place(): void {
    const w = window.innerWidth;
    const beside = w >= M.beside;
    root.classList.toggle("beside", beside);
    const px = Math.round(Math.min(M.width[1], Math.max(M.width[0], w * M.share)));
    root.style.width = beside ? `${px}px` : "";
    host.room(!root.hidden && beside ? px : 0);
  }
  window.addEventListener("resize", place);
  root.style.setProperty("--ink", MAP_COLORS.ink);
  return {
    get open() {
      return !root.hidden;
    },
    toggle: () => show(root.hidden),
    show,
    update,
  };
}
