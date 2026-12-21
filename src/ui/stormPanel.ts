/**
 * The storm's panels (Spec 07 v1.19, Spec 11 "Controls"): the Storm section at the top of the
 * controls (Off / Mature storm / Full life cycle, the speeds, the life cycle's timeline and
 * transport, the storm type), the radar in the corner with its product and the Structure overlay,
 * Views, and Hide instruments (H). Moved from the storm POC (simStorm.ts); it drives the sim
 * through the panel's own controls (spawn, restart, speed, cloud base) and the storm through
 * StormControl.
 */
import { LCS, PRESETS, type Growth, type PresetName } from "../core/storm";
import type { RadarMode } from "../core/radar";
import { TIME_SCALES } from "../config/sim";
import type { SimRenderer } from "../render/renderer";
import { drawScope } from "../render/storm/radarScope";
import { RADAR_PX, type Pose, type StormControl } from "../render/storm/stormLayer";
import type { Panel } from "./params";

/**
 * The sim's speed in the life cycle (Spec 07, INST-18): one play/pause for the storm and the sim.
 * Paused: 0; playing: the tornado speed (the sim's clock runs at it while the tornado is on the
 * ground; the storm's own time-lapse runs on the storm clock). Outside the life cycle: null (the
 * panel's own speed stands).
 */
export function lifeCycleSimSpeed(lifeOn: boolean, playing: boolean, tornadoSpeed: number): number | null {
  if (!lifeOn) return null;
  return playing ? tornadoSpeed : 0;
}

/**
 * After a seek in the life cycle (Spec 07, INST-20): the sim's tornado runs only during the
 * storm's tornado stage, so a seek that lands outside it (the life cycle switched on, Restart,
 * the timeline, Jump to tornado) puts a tornado that is on the ground back to waiting (one whose
 * run has ended stays, with the town's damage, for the decay stage). Left
 * running, a tornado spawned in Mature storm kept damaging the town, unseen (its funnel shows
 * only in the stage), and drew its couplet on the radar from minute 0.
 */
export function seekNeedsRestart(phase: "none" | "running" | "done", onGround: boolean): boolean {
  return phase !== "running" && onGround;
}

/** A camera view in the storm frame (km east, km up, km north). */
export interface StormPose {
  position: [number, number, number];
  target: [number, number, number];
}
/** The storm's middle, 3 km E and 1.5 km N of the mesocyclone: what the Views look at. */
export const STORM_MIDDLE: [number, number] = [3, 1.5];
/**
 * A view of the storm from `distKm` away at compass bearing `bearingDeg` (from the storm's middle),
 * `hKm` up, looking at its middle `targetHKm` up (INST-19).
 */
export function stormViewAt(bearingDeg: number, distKm: number, hKm: number, targetHKm: number): StormPose {
  const r = (bearingDeg * Math.PI) / 180;
  const [cx, cy] = STORM_MIDDLE;
  return { position: [cx + distKm * Math.sin(r), hKm, cy + distKm * Math.cos(r)], target: [cx, targetHKm, cy] };
}

/** What the page's layout (Spec 21) places and the peek bar mirrors. */
export interface StormPanelParts {
  /** The radar card. */
  radar: HTMLElement;
  /** The show/hide-instruments button. */
  showBtn: HTMLElement;
  /** The camera Views menu. */
  viewSelect: HTMLSelectElement;
  /** The life cycle's play/pause. */
  playButton: HTMLButtonElement;
  /** The speed control in use: the storm's in the life cycle, the sim's otherwise. */
  speedSelect(): HTMLSelectElement;
  /** The storm's life cycle is on (the storm spawns its own tornado). */
  lifeOn(): boolean;
}

export function mountStormPanel(storm: StormControl, panel: Panel, view: Pick<SimRenderer, "setView">): StormPanelParts {
  const stormParams = storm.params;
  const clock = stormParams.lifecycle;
  /** Seek the storm's clock; outside its tornado stage, a tornado on the ground goes back to
   *  waiting (INST-20). */
  const seekTo = (min: number): void => {
    storm.seek(min);
    if (seekNeedsRestart(clock.phase, storm.tornadoOnGround())) panel.restart();
  };
  // Radar inset.
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;z-index:1000;box-sizing:border-box;background:rgba(10,12,16,.85);padding:6px;border-radius:6px;font:11px system-ui;color:#cfd6de";
  const title = document.createElement("div");
  title.style.cssText = "margin-bottom:4px;max-width:230px;font-size:10px;opacity:.8";
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = RADAR_PX;
  // small by default; click it to enlarge (and click again to shrink)
  canvas.style.cssText = "display:block;width:140px;height:140px;cursor:zoom-in";
  canvas.title = "Click to enlarge";
  canvas.onclick = () => {
    const big = canvas.style.width === "140px";
    canvas.style.width = canvas.style.height = big ? "300px" : "140px";
    canvas.style.cursor = big ? "zoom-out" : "zoom-in";
    canvas.title = big ? "Click to shrink" : "Click to enlarge";
  };
  const selR = document.createElement("select");
  selR.innerHTML = `<option value="Reflectivity">Reflectivity</option><option value="Velocity">Velocity</option><option value="Storm-relative velocity">SR velocity</option><option value="Correlation coefficient">CC</option>`;
  selR.value = stormParams.radar;
  selR.onchange = () => (stormParams.radar = selR.value as RadarMode);
  // the Structure overlay (STORM-15): a switch under the scope
  const structLbl = document.createElement("label");
  structLbl.style.cssText = "display:flex;gap:4px;align-items:center;font-size:10px;opacity:.85;cursor:pointer";
  structLbl.title = "Draw the storm's structure over the scope: gust fronts, wall cloud, towers, inflow, tail cloud, the clear slot";
  const chkS = document.createElement("input");
  chkS.type = "checkbox";
  chkS.checked = stormParams.structure;
  chkS.onchange = () => (stormParams.structure = chkS.checked);
  structLbl.append(chkS, "Structure");
  const setPose = (v: Pose | null | undefined): void => {
    if (v) view.setView(v.position, v.target);
  };
  // a different storm type: rebuild its clouds now (they stayed the last type's), and its own cloud
  // base (LP storms' bases are high, HP storms' low; the base stayed at 1200 m whatever the type)
  const setStormType = (v: PresetName): void => {
    stormParams.preset = v;
    storm.rebuild();
    panel.setParam("cloudBase", PRESETS[v].baseH * 1000);
    panel.setParam("stormType", v); // its winds at the ground (Spec 11 v2.0)
  };
  // Instruments off: hide every panel (the sim's and this one) to look at the storm. H toggles;
  // a small faint button stays in the corner to bring them back.
  // One toggle for all the instruments, in the screen's corner rather than inside one of them (in
  // the radar box it read as hiding only the radar): "Hide instruments" / "Show instruments".
  const showBtn = document.createElement("button");
  showBtn.innerHTML = '<span class="sb-long">Hide instruments (H)</span><span class="sb-short">👁</span>';
  const showLong = showBtn.querySelector<HTMLElement>(".sb-long")!;
  showBtn.title = "Hide or show every panel: the radar, the controls and the readouts (H)";
  showBtn.style.cssText = "position:fixed;z-index:1001;display:block;font:11px system-ui;cursor:pointer;opacity:.35;background:rgba(10,12,16,.6);color:#cfd6de;border:1px solid #445;border-radius:4px;padding:3px 7px";
  showBtn.onmouseenter = () => (showBtn.style.opacity = "1");
  showBtn.onmouseleave = () => (showBtn.style.opacity = ".35");
  let instrumentsHidden = false;
  const setInstruments = (hidden: boolean): void => {
    instrumentsHidden = hidden;
    // (the page's layout hides every panel but this button, and puts it in the corner: Spec 21)
    document.body.classList.toggle("instruments-hidden", hidden);
    showLong.textContent = hidden ? "Show instruments (H)" : "Hide instruments (H)";
    showBtn.title = hidden ? "Show every panel again (H)" : "Hide or show every panel: the radar, the controls and the readouts (H)";
  };
  showBtn.onclick = () => setInstruments(!instrumentsHidden);
  window.addEventListener("keydown", (e) => {
    if (e.code !== "KeyH" || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    setInstruments(!instrumentsHidden);
  });
  // Views: one-click camera presets, the chaser and reference views and the review gallery's angles
  // (critique/round8-distance), all relative to the storm, which moves: 35 km at the eight compass
  // bearings at ground level, 60 km E and SE, an aerial view and a view from above.
  const viewSel = document.createElement("select");
  viewSel.title = "Camera views (relative to the storm)";
  const VIEWS: [string, () => void][] = [
    ["Start view (town)", () => setPose(storm.startPose())],
    ["Chaser (wall cloud)", () => setPose(stormParams.chaserView?.())],
    ["Reference (12 km SE)", () => setPose(stormParams.referenceView?.())],
    ...(["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const).map((d, i) => [`35 km ${d}`, () => setStormView(stormViewAt(i * 45, 35, 0.3, 4))] as [string, () => void]),
    ["60 km E", () => setStormView(stormViewAt(90, 60, 0.3, 4))],
    ["60 km SE", () => setStormView(stormViewAt(135, 60, 0.3, 5))],
    ["Aerial: 45 km SSE, 7 km up", () => setStormView(stormViewAt(150, 45, 7, 3))],
    ["From above: 30 km up", () => setStormView({ position: [3, 30, -14], target: [3, 0, 1.5] })],
  ];
  viewSel.innerHTML = `<option value="">📷 Views…</option>` + VIEWS.map(([n], i) => `<option value="${i}">${n}</option>`).join("");
  viewSel.onchange = () => {
    const v = VIEWS[Number(viewSel.value)];
    viewSel.value = "";
    v?.[1]();
  };
  /** A view in the storm frame (km east, up, north) → the camera. */
  function setStormView(v: StormPose): void {
    const tw = stormParams.toWorld;
    if (tw) view.setView(tw(...v.position), tw(...v.target));
  }
  const btns = document.createElement("div");
  btns.className = "radar-views"; // (on phones the Views menu is in the run controls instead: Spec 21)
  btns.style.cssText = "display:flex;gap:4px;margin-bottom:4px";
  btns.append(viewSel);
  // Life-cycle controls: on/off, play/pause, speed, a timeline to scrub, and the stage.
  const lcRow = document.createElement("div");
  lcRow.style.cssText = "display:flex;gap:4px;align-items:center;margin-bottom:3px";
  lcRow.innerHTML = `<label title="Whole-storm life cycle: from a young cumulonimbus to the anvil drifting off"><input type="checkbox"> Life cycle</label>
    <button title="Play / pause" style="font:11px system-ui;cursor:pointer;width:24px">⏸</button>
    <select title="Storm speed: how fast the build-up and decay run, in storm minutes per second"><option value="30">½ storm min per second</option><option value="60" selected>1 storm min per second</option><option value="120">2 storm min per second</option><option value="300">5 storm min per second</option></select>`;
  const lcChk = lcRow.querySelector("input")!;
  const lcPlay = lcRow.querySelector("button")!;
  const lcSpeed = lcRow.querySelector("select")!;
  const lcSlider = document.createElement("input");
  lcSlider.type = "range";
  const TL = () => LCS;
  lcSlider.min = String(TL().start);
  lcSlider.max = String(TL().end);
  lcSlider.step = "0.5";
  lcSlider.style.cssText = "width:226px;display:none;margin:0 0 2px";
  const lcLabel = document.createElement("div");
  lcLabel.style.cssText = "font-size:10px;opacity:.85;margin-bottom:4px;max-width:230px;display:none";
  let scrubbing = false;
  lcChk.onchange = () => {
    const lc = stormParams.lifecycle;
    lc.on = lcChk.checked;
    lcSlider.style.display = lcLabel.style.display = lc.on ? "" : "none";
    if (!lc.on && clock.phase === "running") {
      // turned off mid-tornado: the life cycle's tornado goes with it (the sim's Restart puts it
      // back to waiting, no tornado)
      panel.restart();
      clock.phase = "none";
    }
    if (lc.on) {
      // from the beginning, paused: Play runs it, and the tornado spawns when the clock reaches it
      seekTo(TL().start);
      lc.playing = false;
      panel.speed = lifeCycleSimSpeed(true, false, tornadoSpeed())!;
    } else {
      panel.speed = 1;
      // back to the mature storm: rebuild the clouds at its stage (left alone, the parcels stayed
      // wherever the life cycle had them, a young cumulus at minute 0, and grew on from there)
      storm.rebuild();
    }
    syncPanel();
  };
  // One clock: play/pause and the speed drive the storm's time-lapse AND the sim's own speed (the
  // tornado stage runs on the sim's clock), so there is one pause and one speed, not two of each.
  // (two speeds: the storm's build-up and decay run as a time-lapse, the tornado on the sim's own
  // clock in real time; one speed for both tied the tornado to the time-lapse's setting)
  const torSel = document.createElement("select");
  torSel.title = "Tornado speed: how fast the sim runs while the tornado is on the ground";
  for (const [v, t] of [["0.25", "¼× real time"], ["0.5", "½× real time"], ["1", "Real time"], ["2", "2× real time"], ["4", "4× real time"]]) torSel.append(new Option(t, v));
  torSel.value = "1";
  const tornadoSpeed = (): number => Number(torSel.value);
  lcPlay.onclick = () => {
    const lc = stormParams.lifecycle;
    lc.playing = !lc.playing;
    const k = lifeCycleSimSpeed(lc.on, lc.playing, tornadoSpeed());
    if (k !== null) panel.speed = k;
  };
  lcSpeed.onchange = () => {
    const lc = stormParams.lifecycle;
    lc.speed = Number(lcSpeed.value);
  };
  torSel.onchange = () => {
    const lc = stormParams.lifecycle;
    const k = lifeCycleSimSpeed(lc.on, lc.playing, tornadoSpeed());
    if (k !== null) panel.speed = k;
  };
  lcSlider.oninput = () => {
    scrubbing = true;
    seekTo(Number(lcSlider.value));
  };
  lcSlider.onchange = () => (scrubbing = false);
  const lcUI = (g: Growth): void => {
    const lc = stormParams.lifecycle;
    lcPlay.textContent = lc.playing ? "⏸ Pause" : "▶ Play";
    if (!lc.on) { syncSimSpeedTop(); return; } // (the sim's speed can change elsewhere: keep the top row in step)
    if (!scrubbing) lcSlider.value = String(lc.min);
    const h = Math.floor(lc.min / 60);
    const m = Math.floor(lc.min % 60);
    const st = `${h}:${String(m).padStart(2, "0")}`;
    headlineSet(g.stage, lc.min < TL().torStart
      ? `Storm time ${st} · tornado in about ${Math.max(1, Math.round(TL().torStart - lc.min))} min`
      : clock.phase === "running" ? `Storm time ${st} · tornado on the ground` : `Storm time ${st}`);
    // the speed in use stands out: the tornado's while it is on the ground, the storm's otherwise
    const rt = clock.phase === "running";
    stormSpLbl.style.color = rt ? DIM : "#eef1f4";
    torSpLbl.style.color = rt ? "#eef1f4" : DIM;
  };

  // ---- Layout ----
  // Storm controls (in the sim's right panel, at the top, which is renamed "Storm controls"): the
  // storm on/off and type, the life cycle with its one play/pause and speed, the timeline and stage,
  // and Restart storm. The radar keeps its own corner panel with its product and the camera buttons;
  // the renderer's testing switches go in a collapsed "Rendering (advanced)" section.
  const stormSec = document.createElement("div");
  stormSec.style.cssText = "padding:8px 10px 10px;display:flex;flex-direction:column;gap:7px;font:12px system-ui;color:#cfd6de;border-bottom:1px solid rgba(255,255,255,.12)";
  const ACC = "#5aa9ff", DANGER = "#ff7a7a", DIM = "#8e97a3";
  const btnCss = "font:12px system-ui;cursor:pointer;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:4px 10px;width:auto;flex:0 0 auto";
  const mk = (tag: string, css: string, text = ""): HTMLElement => {
    const e = document.createElement(tag);
    e.style.cssText = css;
    e.textContent = text;
    return e;
  };
  // 1. what the storm does: one three-way switch (it was two checkboxes, Storm and Life cycle)
  type Mode = "off" | "mature" | "life";
  const seg = mk("div", "display:grid;grid-template-columns:repeat(3,1fr);gap:3px;background:#1b1e24;padding:3px;border-radius:5px");
  const segBtns = new Map<Mode, HTMLElement>();
  for (const [m, label] of [["off", "Off"], ["mature", "Mature storm"], ["life", "Full life cycle"]] as [Mode, string][]) {
    const b = mk("div", "text-align:center;padding:5px 0;border-radius:4px;cursor:pointer;user-select:none", label);
    b.className = "tap-target"; // (44 px on touch, Spec 21)
    b.title = m === "off" ? "No storm: the sim's own sky" : m === "mature" ? "A fully grown storm; spawn its tornado yourself" : "The storm grows from a cumulus; its tornado comes on its own";
    b.onclick = () => setMode(m);
    segBtns.set(m, b);
    seg.append(b);
  }
  const mode = (): Mode => (!stormParams.enabled ? "off" : stormParams.lifecycle.on ? "life" : "mature");
  function setMode(m: Mode): void {
    if (m === mode()) return;
    stormParams.enabled = m !== "off";
    panel.setParam("stormType", m === "off" ? "off" : stormParams.preset); // no storm, no storm winds
    const wantLife = m === "life";
    if (wantLife !== stormParams.lifecycle.on) {
      lcChk.checked = wantLife;
      lcChk.onchange?.(new Event("change"));
    }
    syncPanel();
  }
  // 2. where the storm is: the stage as a headline, the time and what's next under it
  const headline = mk("div", "font-size:16px;font-weight:500;color:#eef1f4;line-height:1.2");
  const subline = mk("div", `color:${DIM}`);
  // 3. the timeline, its stages marked where they fall
  lcSlider.style.cssText = "width:100%;margin:0";
  const marks = mk("div", "position:relative;height:13px;font-size:10px");
  const markAt = (min: number, label: string, color: string): void => {
    const x = (100 * (min - LCS.start)) / (LCS.end - LCS.start);
    const t = mk("span", `position:absolute;left:${x}%;transform:translateX(-50%);white-space:nowrap;color:${color}`, label);
    const tick = mk("span", `position:absolute;left:${x}%;top:-14px;height:6px;border-left:${color === DANGER ? 2 : 1}px solid ${color}`);
    marks.append(tick, t);
  };
  markAt(21, "Anvil", DIM);
  markAt(LCS.wallStart, "", DIM); // (a tick only: its label ran into "Tornado")
  markAt(LCS.torStart, "Tornado", DANGER);
  markAt(LCS.decayStart, "Decay", DIM);
  const timeline = mk("div", "display:flex;flex-direction:column;gap:2px");
  timeline.append(lcSlider, marks);
  // 4. playback: restart, play/pause (labelled), jump to just before the tornado
  const restartBtn = mk("button", btnCss, "⏮");
  restartBtn.title = "Restart the storm: minute 0, paused";
  restartBtn.onclick = () => {
    seekTo(TL().start);
    stormParams.lifecycle.playing = false;
    panel.speed = 0;
  };
  lcPlay.style.cssText = btnCss + ";min-width:78px";
  const jumpBtn = mk("button", btnCss, "Jump to tornado");
  jumpBtn.title = "Skip to a minute before the tornado forms";
  jumpBtn.onclick = () => seekTo(LCS.torStart - 1);
  const transport = mk("div", "display:flex;gap:6px;align-items:center");
  transport.append(restartBtn, lcPlay, jumpBtn);
  // 5. speed in storm time (real time during the tornado, when the clock follows the sim)
  const speedRow = mk("div", "display:flex;align-items:center;justify-content:space-between;gap:8px");
  lcSpeed.style.cssText = "font:12px system-ui;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:2px 4px";
  // (one Speed row at the top in every mode: the storm's time-lapse speed in the life cycle, the
  // sim's own speed otherwise; the sim's "Sim speed" row further down is hidden, its select kept)
  const simSpeedTop = mk("select", "font:12px system-ui;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:2px 4px") as HTMLSelectElement;
  simSpeedTop.title = "Speed up, slow down or pause the simulation.";
  simSpeedTop.append(...TIME_SCALES.map((k) => new Option(k === 0 ? "Paused" : `${k}×`, String(k))));
  simSpeedTop.onchange = () => (panel.speed = Number(simSpeedTop.value));
  const syncSimSpeedTop = (): void => {
    const cur = String(panel.speed);
    if (simSpeedTop.value !== cur) simSpeedTop.value = cur;
  };
  const spLbl = mk("span", `color:${DIM}`, "Speed");
  const stormSpLbl = mk("span", `color:${DIM}`, "Storm speed");
  stormSpLbl.title = "The build-up and decay, as a time-lapse";
  speedRow.append(spLbl, stormSpLbl, lcSpeed, simSpeedTop);
  const torSpRow = mk("div", "display:flex;align-items:center;justify-content:space-between;gap:8px");
  const torSpLbl = mk("span", `color:${DIM}`, "Tornado speed");
  torSpLbl.title = "While the tornado is on the ground: the sim's own clock";
  torSel.style.cssText = lcSpeed.style.cssText;
  torSpRow.append(torSpLbl, torSel);
  // 6. storm type in plain words
  const typeHead = mk("div", `color:${DIM};margin-top:2px`, "Storm type");
  const types = mk("div", "display:grid;grid-template-columns:repeat(3,1fr);gap:5px");
  const typeCards = new Map<string, HTMLElement>();
  for (const [v, name, desc] of [["LP", "LP", "Low-precipitation: little rain, clear view"], ["Classic", "Classic", "Hook echo, clear slot"], ["HP", "HP", "High-precipitation: rain-wrapped tornado"]]) {
    const c = mk("div", "border-radius:5px;padding:5px 6px;cursor:pointer;user-select:none");
    c.append(mk("div", "font-weight:500;color:#eef1f4", name!), mk("div", `font-size:10px;color:${DIM};line-height:1.25`, desc!));
    c.title = v === "LP" ? "Low-precipitation (LP) supercell" : v === "HP" ? "High-precipitation (HP) supercell" : "Classic supercell";
    c.onclick = () => {
      if (stormParams.preset !== v) setStormType(v as PresetName);
      syncPanel();
    };
    typeCards.set(v!, c);
    types.append(c);
  }
  const lifeOnly = [headline, subline, timeline, transport];
  stormSec.append(mk("div", "font-size:13px;font-weight:500;color:#eef1f4", "Storm"), seg, speedRow, torSpRow, headline, subline, timeline, transport, typeHead, types);
  // the tornado's own settings follow under their own heading
  const torHead = mk("div", "padding:8px 10px 2px;font:500 13px system-ui;color:#eef1f4", "Tornado");
  // radar corner: cameras, the stage line, and the radar under its own header (Radar + product).
  // (the product menu sat on the scope itself and covered the echo; the "Rendering (advanced)"
  // section, the renderer's testing switches, is gone: its defaults stay as they were)
  const radarWrap = document.createElement("div");
  radarWrap.style.cssText = "display:inline-flex;flex-direction:column;gap:3px";
  const radarHead = document.createElement("div");
  radarHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:#cfd6de";
  const radarName = document.createElement("span");
  radarName.textContent = "Radar";
  radarName.style.cssText = "font-weight:500";
  selR.title = "Radar product";
  selR.style.cssText = "font:11px system-ui;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:1px 3px";
  radarHead.append(radarName, selR);
  radarWrap.append(radarHead, canvas, structLbl);
  box.append(btns, title, radarWrap);
  document.body.appendChild(box);
  function headlineSet(a: string, b: string): void {
    if (headline.textContent !== a) headline.textContent = a;
    if (subline.textContent !== b) subline.textContent = b;
  }
  // (showing an element again puts back its own display: "" turned the grids and flex rows to blocks)
  const showEl = (e: HTMLElement, on: boolean): void => {
    if (e.dataset.d === undefined) e.dataset.d = e.style.display === "none" ? "" : e.style.display;
    e.style.display = on ? e.dataset.d : "none";
  };
  function syncPanel(): void {
    const on = stormParams.lifecycle.on;
    const m = mode();
    // with the life cycle on, Spawn and Restart tornado give way to the storm's own clock and
    // restart; the Sim speed control is shown at the top instead, in every mode
    panel.showTornadoButtons(!on);
    panel.showSpeedControl(false);
    showEl(lcSpeed, on);
    showEl(stormSpLbl, on);
    showEl(spLbl, !on);
    showEl(torSpRow, on);
    showEl(simSpeedTop, !on);
    syncSimSpeedTop();
    for (const [k, b] of segBtns) {
      const sel = k === m;
      b.style.background = sel ? "#2f3540" : "transparent";
      b.style.color = sel ? "#eef1f4" : "#8e97a3";
      b.style.fontWeight = sel ? "500" : "400";
      b.style.boxShadow = sel ? "inset 0 0 0 1px #4a5060" : "none";
    }
    for (const e of lifeOnly) showEl(e, on);
    if (m === "mature") {
      showEl(headline, true);
      showEl(subline, true);
      headlineSet("Mature storm", "Fully grown and steady · spawn its tornado below");
    }
    showEl(typeHead, m !== "off");
    showEl(types, m !== "off");
    for (const [v, c] of typeCards) {
      const sel = v === stormParams.preset;
      c.style.border = sel ? "2px solid #5aa9ff" : "1px solid #3a404c";
      c.style.padding = sel ? "4px 5px" : "5px 6px";
    }
  }
  panel.mountTop(stormSec, torHead);
  // the storm owns the cloud base: the type's rain-free base (Classic 1.2 km) from the start
  if (stormParams.enabled) panel.setParam("cloudBase", PRESETS[stormParams.preset].baseH * 1000);
  syncPanel();
  document.body.appendChild(showBtn);
  const rctx = canvas.getContext("2d")!;
  storm.onFrame = lcUI;
  storm.onRadar = (f) => {
    drawScope(rctx, f.px, f.scan, f.cam, stormParams.structure);
    title.textContent = f.stage;
    // (with the life cycle on, its own stage shows in Storm controls; this one, the tornado's
    // staging, said "wall cloud lowering" at minute 0)
    title.style.display = stormParams.lifecycle.on ? "none" : "";
    title.title = f.detail;
  };
  return {
    radar: box,
    showBtn,
    viewSelect: viewSel,
    playButton: lcPlay as HTMLButtonElement,
    speedSelect: () => (stormParams.lifecycle.on ? lcSpeed : simSpeedTop) as HTMLSelectElement,
    lifeOn: () => stormParams.lifecycle.on,
  };
}
