import { rateText, SimRateMeter } from "./ui/simRate";
import { SIM_DEFAULTS } from "./config/sim";
import type { Building } from "./core/damage/types";
import { createRenderer } from "./render/renderer";
import { installStorm, stormParams } from "./render/storm/stormLayer";
import { SimMirror } from "./sim/simMirror";
import type { SimWorkerInit } from "./sim/simWorker";
import { createPanel } from "./ui/params";
import { mountStormPanel } from "./ui/stormPanel";
import { addTouchHelp, installLayout, isCoarse } from "./ui/layoutDom";
import { FrameClock } from "./ui/frameClock";
import { applyTier, installQuality } from "./ui/qualityUi";
import { deviceFromUA, installDiagnostics } from "./ui/diagnostics";
import { QUALITY } from "./config/render";
import { exportFile } from "./ui/share";
import { bindTouch } from "./ui/touch";
import { auditAllStates, auditLayout } from "./ui/layoutAudit";
import { createProbeUI } from "./ui/probe";
import { computeReadout, mountReadout, settlingText } from "./ui/readout";
import "./style.css";
import { mountRoughnessLegend } from "./ui/roughnessLegend";
import { mountPeakWindLegend } from "./ui/peakWindLegend";
import { createWorkerReportControl } from "./ui/report/runControl";
import type { WorkerReportControl } from "./ui/report/runControl";
import type { Report } from "./sim/report/report";
import { APP_VERSION, SPEC_DOCS } from "./ui/report/specFiles";
import { showReport } from "./ui/report/view";
import { specVersions } from "./sim/report/specDocs";
import { reportFromJson } from "./sim/report/export";
import { radarDebris } from "./core/radar/debris";
import { isGenerated } from "./sim/towns/townId";
import { createTownMap } from "./ui/map/townMap";
import type { TownMap } from "./ui/map/townMap";

const app = document.getElementById("app")!;
// The whole sim runs in a worker (Spec 08 v1.11); this thread draws from its mirror. The worker
// starts the heavy-debris worker (Spec 04 v2.1).
const simWorker = new Worker(new URL("./sim/simWorker.ts", import.meta.url), { type: "module" });
const sim = new SimMirror((m) => simWorker.postMessage(m));
// The frame test (Spec 18, BENCH-11): only in a build made for it.
const frameTest = __FRAME_TEST__ ? (await import("./ui/frameTest")).createFrameTest() : null;
/** The main thread's time (ms) since the last drawn frame began: that frame, and the sim's messages after it (Spec 21, MOB-20). */
let busyMs = 0;
const busy = (work: () => void): void => {
  const t0 = performance.now();
  work();
  busyMs += performance.now() - t0;
};
const receive = (e: MessageEvent): void => busy(() => sim.receive(e.data));
simWorker.onmessage = frameTest ? (e) => frameTest.time(() => receive(e)) : receive;
simWorker.onerror = (e) => console.error("sim worker:", e.message);
simWorker.postMessage({ type: "init", specs: SPEC_DOCS, recorder: { appVersion: APP_VERSION, specs: specVersions(SPEC_DOCS) }, ...(frameTest ? { run: frameTest.run } : {}) } satisfies SimWorkerInit);
await sim.ready;
const view = createRenderer(
  app,
  () => sim.world.buildings,
  () => sim.debris.pieces,
  () => ({ pieces: sim.debris.settled, dropped: sim.debris.settledDropped, hidden: sim.debris.settledHidden }),
  () => null, // (no detailed houses in the storm: Spec 09 v0.32)
  () => sim.world.trees,
  () => ({ pieces: sim.debris.aloft, version: sim.aloftVersion }),
  () => sim.world.blocks,
  () => sim.world,
  true,
);
// Touch gestures on the view (Spec 21): pinch, twist, tilt, height, taps.
bindTouch(app, view);
// The parent supercell over the town (Spec 11), drawn through the renderer's render hook. The life
// cycle spawns the sim's tornado when it reaches its tornado stage (from the start, if one runs).
const storm = installStorm({
  view,
  params: () => sim.params,
  // the radar's debris signature counts the pieces aloft with the flying ones (Spec 20 v1.5, RADAR-13)
  debris: () => radarDebris(sim.debris.pieces, sim.debris.aloft),
  // the waiting storm goes on turning at the chosen speed (Spec 11 v2.13)
  speed: () => (frameTest ? 0 : panel.speed),
  spawnTornado: () => {
    if (!panel.waiting) panel.restart();
    panel.spawn();
  },
});
// Layout columns (Spec 07 v1.10): panels in a column stack, so they can never cover each other.
const leftCol = document.createElement("div");
leftCol.className = "left-col";
document.body.appendChild(leftCol);
const bottomCol = document.createElement("div");
bottomCol.className = "bottom-col";
document.body.appendChild(bottomCol);
const runStatus = document.createElement("div");
runStatus.className = "run-status";
runStatus.hidden = true;
bottomCol.appendChild(runStatus);
let roughLegend: ReturnType<typeof mountRoughnessLegend> | null = null;
let peakLegend: ReturnType<typeof mountPeakWindLegend> | null = null;
// Storm report (Spec 16): made once the panel exists (it reads the repeat setting).
let reports: WorkerReportControl | null = null;
let reportView: ReturnType<typeof showReport> | null = null;
/** Reports are built in the sim's worker (Spec 08 v1.11): shown when they arrive. */
const openReport = (report: Report | Promise<Report> = reports!.current()) => {
  Promise.resolve(report)
    .then((r) => {
      reportView = showReport(r);
    })
    .catch((e: Error) => alert(`The report couldn't be built: ${e.message}`));
};
/** The town's map (Spec 24, Slice F), and that the camera goes to where the storm starts next. */
let townMap: TownMap | null = null;
let elsewhere = false;
const panel = createPanel(sim, (state) => {
  view.setFollow(state.follow);
  view.setLayers({ arrows: state.arrows, funnel: state.funnel, tracers: state.tracers, debris: state.debris, roughness: state.roughness, peakWind: state.peakWind });
  roughLegend?.setVisible(state.roughness);
  peakLegend?.setVisible(state.peakWind);
  view.setDamageColors(state.damageColors);
  view.setDebrisScale(state.enlargeDebris ? 3 : 1);
  view.setBrightness(state.brightness);
  view.setInflow(state.inflowDpd);
  stormParams.inflowDpd = state.inflowDpd;
}, {
  stopAndReport: () => {
    if (!reports || panel.waiting) return;
    openReport(reports.stopAndReport());
  },
  previewReport: () => {
    if (!reports || panel.waiting) return;
    openReport(reports.preview());
  },
  openReport: () => reports && openReport(),
  openSavedReport: () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        openReport(reportFromJson(await f.text(), SPEC_DOCS));
      } catch (e) {
        alert((e as Error).message);
      }
    });
    input.click();
  },
  onRestart: () => {
    reportView?.close();
    reportView = null;
    reports?.reset();
  },
  onPlace: () => {
    elsewhere = true;
  },
  toggleMap: () => townMap?.toggle(),
}, { title: "Storm controls", keepCloudBase: () => storm.params.enabled });
// The storm's panels (Spec 07 v1.19): the Storm section, the radar, Views, Hide instruments.
const stormParts = mountStormPanel(storm, panel, view);
reports = createWorkerReportControl(sim, { preset: () => panel.preset });
reports.onOffer = (on) => panel.setStopped(on);
// Panning or flying the camera stops it following the tornado (the panel checkbox shows it).
view.onCameraMoved(() => {
  panel.state.follow = false;
});
const readout = mountReadout(leftCol);
// Layout modes for phones, tablets and desktops (Spec 21); the peek bar keeps the run controls
// in reach on a phone.
let lastSpeed = 1;
const layout = installLayout({
  panel: panel.domElement,
  left: leftCol,
  bottom: bottomCol,
  radar: stormParts.radar,
  showBtn: stormParts.showBtn,
  readout: leftCol.querySelector<HTMLElement>(".readout"),
  peek: [
    {
      kind: "button",
      title: "Play or pause",
      label: () => (stormParts.lifeOn() ? (stormParts.playButton.textContent?.startsWith("⏸") ? "⏸" : "▶") : panel.speed === 0 ? "▶" : "⏸"),
      onClick: () => {
        if (stormParts.lifeOn()) stormParts.playButton.click();
        else if (panel.speed === 0) panel.speed = lastSpeed || 1;
        else {
          lastSpeed = panel.speed;
          panel.speed = 0;
        }
      },
      enabled: () => !sim.stopped,
    },
    {
      kind: "button",
      title: "Spawn the tornado, or restart it",
      label: () => (panel.waiting ? "🌪 Spawn" : "↻ Restart"),
      onClick: () => (panel.waiting ? panel.spawn() : panel.restart()),
      visible: () => !stormParts.lifeOn(),
    },
    {
      kind: "select",
      title: "Speed",
      options: () => [...stormParts.speedSelect().options].map((o) => [o.text, o.value] as [string, string]),
      value: () => stormParts.speedSelect().value,
      onChange: (v) => {
        const s = stormParts.speedSelect();
        s.value = v;
        s.dispatchEvent(new Event("change"));
      },
      enabled: () => !sim.stopped,
    },
    {
      kind: "select",
      title: "Camera views",
      options: () => [...stormParts.viewSelect.options].map((o) => [o.value === "" ? "📷" : o.text, o.value] as [string, string]),
      value: () => stormParts.viewSelect.value,
      onChange: (v) => {
        const s = stormParts.viewSelect;
        s.value = v;
        s.dispatchEvent(new Event("change"));
      },
      visible: (l) => l.mode === "compact" || l.mode === "landscape",
    },
    {
      kind: "button",
      title: "Show or hide the radar",
      label: () => "📡",
      onClick: (l) => l.setRadarOpen(!l.state.radarOpen),
      active: (l) => l.state.radarOpen,
      visible: (l) => l.mode === "compact" || l.mode === "landscape",
    },
    {
      kind: "button",
      title: "Storm report: the run's so far, or the finished one",
      label: () => "📄",
      onClick: () => {
        if (!reports || panel.waiting) return;
        openReport(sim.stopped ? reports.current() : reports.preview());
      },
      enabled: () => !panel.waiting,
    },
  ],
});
townMap = createTownMap({
  town: () => sim.town,
  title: () => panel.townTitle.split(", ")[0]!,
  params: () => sim.params,
  middle: () => panel.pathMiddle,
  place: (p) => panel.placePath(p),
  waiting: () => panel.waiting,
  spawn: () => panel.spawn(),
  storm: () => {
    const s = sim.snapshot;
    return { time: sim.resetting ? 0 : s.time, x: s.tornado.center.x, z: s.tornado.center.z, r: s.tornado.rMax, over: s.phase === "dissipated" };
  },
  room: (px) => {
    app.style.left = `${px}px`;
    layout.setInset(px);
    resizeView();
  },
});
roughLegend = mountRoughnessLegend(leftCol);
roughLegend.setVisible(panel.state.roughness);
peakLegend = mountPeakWindLegend(leftCol);
peakLegend.setVisible(panel.state.peakWind);
const recorders = new Map<Building, ReturnType<SimMirror["record"]>>();
const probe = createProbeUI(app, view, (x, z) => sim.world.buildingAt(x, z), undefined, { dock: leftCol, hint: bottomCol }, {
  // Record the debris reaching a pinned house, for replay in the structure lab (Spec 13).
  label: (b) => {
    const r = recorders.get(b);
    return r ? `⏹ Stop and save the debris recording (${r.count} pieces)` : "⏺ Record debris at this house";
  },
  run: (b) => {
    const r = recorders.get(b);
    if (r) {
      recorders.delete(b);
      void r.stop().then((rec) => exportFile(`debris-recording-house-${b.id}.json`, JSON.stringify(rec), "application/json"));
      return;
    }
    // Recorded in the sim's worker (Spec 08 v1.11), from the track's start as before.
    recorders.set(b, sim.record(sim.world.buildings.indexOf(b), "custom", SIM_DEFAULTS.seed));
  },
}, undefined, (x, z) => sim.world.blockAt(x, z), () => sim.world, (b) => sim.world.closestEdge(b));

/** Seconds to wait after dissipation before repeating. */
const REPEAT_DELAY = 3;
let readoutTimer = 0;
let autoRepeatSent = false;
let simTime = 0;
const simRate = new SimRateMeter();
// Quality tiers and the frame clock (Spec 21): touch devices redraw at most 30 fps; a hidden
// page doesn't advance the sim, and coming back doesn't jump it (MOB-14).
const coarse = isCoarse();
const clock = new FrameClock(coarse ? 1000 / QUALITY.targetFpsTouch : 0);
document.addEventListener("visibilitychange", () => clock.setHidden(document.visibilityState === "hidden"));
const quality = installQuality(view, panel.display, coarse);
// Display → Diagnostics: the device's measurements, for the real-device checks (Spec 21 v1.4)
installDiagnostics(panel.display, () => {
  const st = quality.stats();
  const l = document.body.className.match(/mode-(\w+)/);
  return {
    device: deviceFromUA(navigator.userAgent),
    viewport: { w: window.innerWidth, h: window.innerHeight },
    dpr: window.devicePixelRatio,
    buffer: view.bufferSize(),
    mode: l ? l[1]! : "unknown",
    coarse,
    gpu: view.gpuName(),
    fps: st.fps,
    frameMs: st.frameMs,
    tier: quality.controller.tier,
    auto: quality.controller.mode === "auto",
    gpuBytes: view.gpuBytes(),
    simRate: simRate.rate,
    speed: panel.speed,
  };
});
// (the layout added ⓘ help before Quality existed)
if (coarse) addTouchHelp(panel.display.domElement);
// a lost WebGL context, back: the storm rebuilds its bakes and clouds (MOB-13)
view.onContextRestored(() => stormParams.restore?.());

function frame(now: number): void {
  const realDt = clock.tick(now);
  // the last drawn frame's cost, for the frame test and governor (Spec 21)
  const cost = clock.takeCost();
  if (cost !== null) {
    if (!reportView?.open) quality.frame(now / 1000, cost, busyMs);
    busyMs = 0;
  }
  if (realDt === null) {
    requestAnimationFrame(nextFrame);
    return;
  }
  const f = sim.advance(realDt);
  simRate.push(realDt, f.curr.time);
  // (time went back: another storm)
  if (f.curr.time < simTime) quality.controller.tryHigher();
  simTime = f.curr.time;
  if (panel.state.autoRepeat && !sim.resetting && f.curr.phase === "dissipated" && f.curr.time > f.curr.lifetime + REPEAT_DELAY) {
    sim.reset();
  }
  // After the tornado, the run stops once its debris is down and offers the report (Spec 16), unless repeat is on:
  // the worker checks it after each advance.
  if (panel.state.autoRepeat !== autoRepeatSent) {
    autoRepeatSent = panel.state.autoRepeat;
    sim.setAutoRepeat(autoRepeatSent);
  }
  // While a report covers the screen, the scene under it isn't redrawn (the physics runs on, and
  // the scene catches up when the report closes): ~6 ms a frame back for the sim (Phase 8 slice D).
  if (!reportView?.open) {
    view.setTown(isGenerated(sim.town) ? sim.town : null);
    view.setHandTown(!isGenerated(sim.town));
    if (elsewhere && !sim.resetting) {
      elsewhere = false;
      view.startOver();
    }
    view.draw(f.prev, f.curr, f.alpha);
    probe.update(f.curr, panel.state.probeHeight);
  }

  townMap?.update();
  readoutTimer -= realDt;
  if (readoutTimer <= 0) {
    readout.update(computeReadout(f.curr));
    panel.tellTown();
    const slow = simRate.isSlow(sim.timeScale);
    const parts: string[] = [];
    // (in the storm's life cycle the Spawn button is hidden: the storm spawns its own tornado)
    if (panel.waiting) parts.push(storm.params.lifecycle.on ? "The tornado forms at the storm's tornado stage · ▶ Play" : "Press 🌪 Spawn tornado to start");
    else if (sim.stopped) parts.push("Run ended · 📄 Open report in the Run panel, or ↻ Restart");
    else if (sim.settling !== null) parts.push(settlingText(sim.settling));
    if (!panel.waiting && !sim.stopped && slow) parts.push(`slow motion · ${rateText(simRate.rate!)}`);
    runStatus.hidden = parts.length === 0;
    runStatus.textContent = parts.join(" · ");
    readoutTimer = 0.1;
  }
  requestAnimationFrame(nextFrame);
}
const timedFrame = (now: number): void => busy(() => frame(now));
const nextFrame = frameTest ? (now: number) => frameTest.frame(now, timedFrame) : timedFrame;
requestAnimationFrame(nextFrame);
void frameTest?.start({
  sim,
  panel,
  view,
  storm,
  high: () => {
    quality.controller.set("high");
    applyTier(view, "high");
  },
});

let resized: number | undefined;
function resizeView(): void {
  view.resize(app.clientWidth, app.clientHeight);
  // (once its size stays: dragging an edge is one change)
  clearTimeout(resized);
  resized = window.setTimeout(() => quality.controller.tryHigher(), 500);
}
window.addEventListener("resize", resizeView);

if (import.meta.env.DEV || __FRAME_TEST__) {
  Object.assign(window, { sim, view, reports, stormParams, auditLayout, auditAllStates, quality }); // (console: stormParams.profile, STORM-14; auditLayout(), Spec 21)
}
