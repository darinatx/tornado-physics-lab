/** Control panel (Spec 07 v1.3): presets, basic controls, display, run, advanced physics. */
import GUI from "lil-gui";
import { RENDER } from "../config/render";
import type { Controller } from "lil-gui";
import { DEFAULT_PRESET_ID, PRESETS } from "../config/presets";
import { TIME_SCALES } from "../config/sim";
import type { AppSim } from "../sim/simMirror";
import { defaultParams, type TornadoParams } from "../sim/types";
import { buildControlDefs } from "./controls";
import { DEFAULT_PANEL_STATE } from "./panelDefaults";
import type { PanelState } from "./panelDefaults";
import { createSpawnGate } from "./spawnGate";
import { another, byNumber, choiceOf, idOf, noteOf, numberOf, titleOf, TOWN_OPTIONS } from "./townPicker";
import type { TownChoice } from "./townPicker";
import { cutBack, matureOf } from "./map/path";
import type { Placed } from "./map/townMap";
import { pathLength } from "../core/storm/path";
import { idFor, isGenerated, originOf, townOf } from "../sim/towns/townId";

export type { PanelState } from "./panelDefaults";

export interface Panel {
  readonly state: PanelState;
  /** The tornado is waiting to be spawned (INST-17). */
  readonly waiting: boolean;
  /** The run was stopped (Spec 16): sim speed disabled, Open report shown until a restart. */
  setStopped(stopped: boolean): void;
  /** The chosen preset's id, or null for custom settings. */
  readonly preset: string | null;
  /** Spawn the tornado (INST-17); Restart puts it back to waiting. */
  spawn(): void;
  restart(): void;
  /** The sim speed setting (TIME_SCALES; 0 = paused), as the Sim speed control sets it. */
  speed: number;
  /** The Display folder (the Quality menu is added to it, Spec 21). */
  readonly display: GUI;
  /** Show or hide the Spawn and Restart tornado buttons, and the Sim speed control (Spec 07 v1.19:
   *  the storm panel has its own while the storm's life cycle runs). */
  showTornadoButtons(on: boolean): void;
  showSpeedControl(on: boolean): void;
  /** The chosen town's name, once the sim knows it. */
  tellTown(): void;
  /** That name, and how many live there. */
  readonly townTitle: string;
  /** Where the path's middle was put, in the town's coordinates; null: as the town has it (Spec 24, TOWN-27). */
  readonly pathMiddle: { x: number; z: number } | null;
  /** Start the storm over on this path; null: on the town's first one. */
  placePath(p: Placed | null): void;
  /** Set a parameter as its control would, without marking the preset Custom (the storm sets the
   *  cloud base: it belongs to the storm, not the tornado preset). */
  setParam(key: "cloudBase", value: number): void;
  /** Spec 11 v2.0: the storm's type for its winds at the ground ("off" with the storm off). */
  setParam(key: "stormType", value: TornadoParams["stormType"]): void;
  /** Put panels at the top of the controls (above the tornado's). */
  mountTop(...els: HTMLElement[]): void;
  /** The panel's root element. */
  readonly domElement: HTMLElement;
  dispose(): void;
}

const CUSTOM = "custom";
const sameTown = (a: string, b: string): boolean => (isGenerated(a) && isGenerated(b) ? townOf(a) === townOf(b) : a === b);

function tip(c: Controller, text: string): Controller {
  c.domElement.title = text;
  return c;
}

export function createPanel(
  sim: AppSim,
  onChange: (state: PanelState) => void,
  actions: {
    /** Storm report (Spec 16). */
    stopAndReport?: () => void;
    previewReport?: () => void;
    openReport?: () => void;
    openSavedReport?: () => void;
    /** After a restart or a new preset. */
    onRestart?: () => void;
    /** The storm starts elsewhere from now on: another town, or its path was put somewhere else. */
    onPlace?: () => void;
    /** Open or close the town's map. */
    toggleMap?: () => void;
  } = {},
  options: {
    /** The panel's title. */
    title?: string;
    /** A new preset keeps the current cloud base (the storm's, Spec 11) when this says so. */
    keepCloudBase?: () => boolean;
  } = {},
): Panel {
  const gui = new GUI({ title: options.title ?? "Tornado controls", width: 300 });
  const values = { ...sim.params } as Record<string, unknown>;
  const state: PanelState = { ...DEFAULT_PANEL_STATE };
  const controllers: Controller[] = [];

  // --- Preset --------------------------------------------------------------
  const presetChoice = { preset: DEFAULT_PRESET_ID as string };
  const presetOptions: Record<string, string> = { Custom: CUSTOM };
  for (const p of PRESETS) presetOptions[p.name] = p.id;
  let applyingPreset = false;
  // The tornado waits until it's spawned (INST-17).
  const gate = createSpawnGate(sim, 1);
  const spawnCtl = tip(
    gui.add({ spawn: () => gate.spawn() }, "spawn").name("🌪 Spawn tornado"),
    "Start the tornado. The town waits in calm air until you do; Restart and a new preset wait again.",
  );
  gate.onChange = (waiting) => {
    spawnCtl.enable(waiting);
    spawnCtl.name(waiting ? "🌪 Spawn tornado" : "🌪 Tornado running");
  };
  // Which town stands there (Spec 05 v1.1, CITY-08; Spec 24, TOWN-16): a new one waits for the spawn, with the tornado's and the storm's settings kept.
  let town = choiceOf(sim.town);
  const shown = { type: town.type, number: String(town.number) };
  const townCtl = tip(
    gui.add(shown, "type", TOWN_OPTIONS).name("Town").onChange((type: TownChoice["type"]) => choose({ ...town, type })),
    "What stands in the tornado's way. The first five are whole places at their real size, each made from its number; the last two were planned by hand.",
  );
  const newTown = tip(gui.add({ next: () => choose(another(town, Math.random())) }, "next").name("🏘 New town"), "Build another town of this type. Its number changes, so you can come back to this one.");
  const numberCtl = tip(
    gui.add(shown, "number").name("Town number").onFinishChange((typed: string) => {
      const n = numberOf(typed);
      if (n === null || n === town.number) showTown();
      else choose({ ...town, number: n });
    }),
    "The same type and number always make the same town, on every computer. Type a number to bring its town back.",
  );
  const mapCtl = tip(gui.add({ map: () => actions.toggleMap?.() }, "map").name("🗺 Map and tornado path"), "Open a map of this town beside the picture. Drag the tornado's path to move it; pull either end to turn it or change its length.");
  const townEl = document.createElement("div");
  townEl.className = "preset-desc town-desc";
  mapCtl.domElement.after(townEl);
  // Its tornado's path: where the map put its middle, how long an end was pulled to (m), and what direction and time at full strength it had before.
  let pathMiddle: { x: number; z: number } | null = null;
  let pulledTo: number | null = null;
  const first = { heading: sim.params.heading, tMature: sim.params.tMature };
  let told = "";
  const showTown = (): void => {
    shown.type = town.type;
    shown.number = String(town.number);
    townCtl.updateDisplay();
    numberCtl.updateDisplay();
    for (const c of [newTown, numberCtl, mapCtl]) c.show(byNumber(town) && (c !== mapCtl || !!actions.toggleMap));
    tellTown();
  };
  /** Its name comes from the sim once the town stands. */
  const tellTown = (): void => {
    const title = titleOf(town, sameTown(sim.town, idOf(town)) ? sim.place : null);
    const text = `${title}\n${noteOf(town)}`;
    if (text === told) return;
    told = text;
    townEl.replaceChildren(...(title ? [Object.assign(document.createElement("b"), { textContent: title }), document.createElement("br")] : []), noteOf(town));
  };
  function choose(c: TownChoice): void {
    town = c;
    pathMiddle = pulledTo = null;
    setPath(first);
    showTown();
    sim.reset(undefined, idOf(c));
    gate.wait();
    actions.onRestart?.();
    actions.onPlace?.();
  }
  /** Direction and time at full strength, with their controls and without marking the preset Custom: the tornado is as strong as before. */
  function setPath(p: { heading: number; tMature: number }): void {
    const next = { heading: p.heading, tMature: p.tMature };
    if (next.heading === sim.params.heading && next.tMature === sim.params.tMature) return;
    Object.assign(values, next);
    sim.setParams(next);
    for (const c of controllers) c.updateDisplay();
  }
  function placePath(p: Placed | null): void {
    pathMiddle = p?.middle ?? null;
    if (!p) pulledTo = null;
    setPath(p ?? first);
    if (p?.pulled) pulledTo = pathLength(sim.params);
    const id = sim.town;
    if (isGenerated(id)) {
      const to = idFor(id, pathMiddle);
      const o = originOf(to);
      sim.reset(undefined, to, pathMiddle && { x: pathMiddle.x - o.x, z: pathMiddle.z - o.z });
    }
    gate.wait();
    actions.onRestart?.();
    actions.onPlace?.();
  }
  showTown();
  const presetCtl = tip(
    gui.add(presetChoice, "preset", presetOptions).name("Tornado strength"),
    "Pick a ready-made tornado. Each is a realistic example of its EF rating.",
  );
  const descEl = document.createElement("div");
  descEl.className = "preset-desc";
  presetCtl.domElement.after(descEl);

  function applyPreset(id: string): void {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    applyingPreset = true;
    const next = { ...defaultParams(), heading: sim.params.heading, ...p.params };
    if (options.keepCloudBase?.()) next.cloudBase = sim.params.cloudBase;
    first.tMature = next.tMature;
    // (An end that was pulled keeps the path as long as it was made.)
    if (pulledTo !== null) next.tMature = matureOf(pulledTo, next);
    Object.assign(values, next);
    sim.setParams(next);
    sim.reset();
    gate.wait();
    actions.onRestart?.();
    for (const c of controllers) c.updateDisplay();
    descEl.textContent = p.description;
    applyingPreset = false;
  }
  presetCtl.onChange((id: string) => {
    if (id === CUSTOM) descEl.textContent = "Your own settings.";
    else applyPreset(id);
  });
  const markCustom = () => {
    if (applyingPreset) return;
    presetChoice.preset = CUSTOM;
    presetCtl.updateDisplay();
    descEl.textContent = "Your own settings.";
  };
  const restart = (): void => {
    sim.reset();
    gate.wait();
    actions.onRestart?.();
  };
  /** No path is longer than the longest (Spec 24, TOWN-27), whichever slider makes it so; and what a slider says is what Reset goes back to. */
  const settle = (key: string): void => {
    const t = cutBack(sim.params);
    if (t !== sim.params.tMature) {
      values.tMature = t;
      sim.setParams({ tMature: t });
      for (const c of controllers) c.updateDisplay();
    }
    if (key === "heading") first.heading = sim.params.heading;
    if (key === "tMature") [first.tMature, pulledTo] = [sim.params.tMature, null];
    gate.changed(key);
  };
  gate.onPath = restart;
  const restartCtl = tip(
    gui.add({ restart }, "restart").name("↻ Restart tornado"),
    "Start this tornado over from the beginning. It waits until you spawn it.",
  );
  tip(
    gui.add({ lab: () => (location.search = "?lab") }, "lab").name("🔬 Structure lab"),
    "Open one house built from real framing (studs, rafters, sheathing, windows) with breakable connections and full rigid-body physics.",
  );

  // --- Basic & advanced sliders ---------------------------------------------
  const basic = gui.addFolder("Basic");
  const advanced = gui.addFolder("Advanced physics");
  for (const d of buildControlDefs({ storm: true })) {
    const folder = d.group === "Basic" ? basic : advanced;
    const unit = d.unit === "–" ? "" : ` (${d.unit})`;
    const c = folder
      .add(values, d.key, d.min, d.max, d.step)
      .name(d.label + unit)
      .onChange((v: number) => {
        sim.setParams({ [d.key]: v });
        markCustom();
      })
      .onFinishChange(() => settle(d.key));
    controllers.push(tip(c, d.help));
  }
  controllers.push(
    tip(
      advanced
        .add(values, "rotation", { "Counter-clockwise (normal)": 1, "Clockwise (rare)": -1 })
        .name("Spin direction")
        .onChange((v: number) => {
          sim.setParams({ rotation: v === -1 ? -1 : 1 });
          markCustom();
        }),
      "Nearly all Northern Hemisphere tornadoes spin counter-clockwise seen from above.",
    ),
  );
  for (const [key, label, max, help] of [
    ["tUp", "Forming time (s)", 300, "How long the tornado takes to reach full strength."],
    ["tMature", "Full-strength time (s)", 2500, "How long it stays at full strength."],
    ["tRope", "Dying time (s)", 300, "How long it takes to rope out and dissipate."],
  ] as const) {
    controllers.push(
      tip(
        advanced.add(values, key, 5, max, 5).name(label).onChange((v: number) => {
          sim.setParams({ [key]: v });
          markCustom();
        }).onFinishChange(() => settle(key)),
        help,
      ),
    );
  }
  advanced.close();

  // --- Display ---------------------------------------------------------------
  const display = gui.addFolder("Display");
  const emit = () => onChange(state);
  tip(
    display.add(state, "brightness", 0.5, 2, 0.05).name("Brightness").onChange(emit),
    "Scene brightness. Real tornado light is often dim under the storm; raise this to see detail.",
  );
  tip(display.add(state, "funnel").name("Funnel cloud").onChange(emit), "The visible condensation funnel, shaped by the tornado's pressure drop.");
  tip(
    display.add(state, "inflowDpd", RENDER.inflowDpd.min, RENDER.inflowDpd.max, RENDER.inflowDpd.step).name("Inflow humidity (°C)").onChange(emit),
    "Dew-point depression of the air flowing into the tornado: lower is moister. Rain-cooled air near a tornado is nearly saturated (1–3 °C), so it condenses lower than the cloud base, about 125 m per °C, and the funnel reaches further down. Drawing only: it changes no winds or damage.",
  );
  tip(display.add(state, "tracers").name("Dust").onChange(emit), "Fine dust carried by the wind.");
  tip(
    display.add(state, "debris").name("Flying debris").onChange(emit),
    "Pieces of failed houses (shingles, plywood, lumber, glass) flying with real mass, drag and lift.",
  );
  tip(
    display.add(state, "enlargeDebris").name("Enlarge debris ×3").onChange(emit),
    "Draws small debris (shingles, siding, glass, lumber) 3× its real size so it's visible from a distance. Wall panels and roof sections are always real size. Display only: the physics always uses real sizes and masses.",
  );
  tip(
    display.add(state, "damageColors").name("Damage colors").onChange(emit),
    "Tint buildings by damage: yellow (minor) → orange → red → purple (swept away). The same color means about the same wind on every kind of building. Off shows their real colors.",
  );
  tip(display.add(state, "arrows").name("Wind arrows").onChange(emit), "Arrows showing wind direction and speed at 10 m, colored by EF rating.");
  tip(
    display.add(state, "roughness").name("Ground roughness").onChange(emit),
    "Tints the ground by how rough it is to the wind (roughness length z₀, weighted over the ground upwind): fields are smooth, the neighborhood rough. Rougher ground slows the wind near the ground. The edge of town shows as a gradient that shifts with the wind direction, and flattened areas fade toward smooth.",
  );
  tip(
    display.add(state, "peakWind").name("Peak wind").onChange(emit),
    "Colours the ground the tornado crossed by the strongest wind each 2 m patch felt (at 2 m above the ground), as a damage survey maps the swath. Suction vortices show as curved swaths stronger than the ground beside them. Display only.",
  );
  tip(
    display.add(state, "probeHeight", 2, 200, 1).name("Probe height (m)").onChange(emit),
    "Height above the ground where the inspect probe measures. Hover over the ground to inspect; click to pin.",
  );

  // --- Run -------------------------------------------------------------------
  const run = { speed: 1 };
  const gateSpeed = (k: number) => gate.setSpeed(k);
  const runFolder = gui.addFolder("Run");
  const speedCtl = tip(
    runFolder
      .add(run, "speed", Object.fromEntries(TIME_SCALES.map((k) => [k === 0 ? "Paused" : `${k}×`, k])))
      .name("Sim speed")
      .onChange(gateSpeed),
    "Speed up, slow down or pause the simulation.",
  );
  tip(runFolder.add(state, "follow").name("Camera follows tornado").listen().onChange(emit), "Keep the camera centered on the tornado.");
  tip(runFolder.add(state, "autoRepeat").name("Repeat when it dissipates"), "Start the tornado again a few seconds after it dies.");
  // Storm report (Spec 16).
  let openCtl: Controller | null = null;
  if (actions.stopAndReport)
    tip(
      runFolder.add({ stop: actions.stopAndReport }, "stop").name("⏹ Stop & Report"),
      "End the run here and open its storm report: a damage survey rated by the EF method from the damage alone, with the sim's true wind beside each rating. The scene stays frozen so you can still look around and inspect houses.",
    );
  if (actions.previewReport)
    tip(
      runFolder.add({ preview: actions.previewReport }, "preview").name("📋 Preview report"),
      "Build a preliminary report of the storm so far, without stopping it.",
    );
  if (actions.openReport) {
    openCtl = tip(runFolder.add({ open: actions.openReport }, "open").name("📄 Open report"), "Open the storm report for the run that just ended.");
    openCtl.hide();
  }
  if (actions.openSavedReport)
    tip(runFolder.add({ load: actions.openSavedReport }, "load").name("📂 Open saved report"), "Open a storm report saved as JSON (⬇ JSON in a report).");
  const setStopped = (stopped: boolean) => {
    speedCtl.enable(!stopped);
    if (stopped) openCtl?.show();
    else openCtl?.hide();
  };

  applyPreset(DEFAULT_PRESET_ID);

  return {
    state,
    display,
    /** Whether the tornado is waiting to be spawned (INST-17). */
    get waiting() {
      return gate.waiting;
    },
    setStopped,
    get preset() {
      return presetChoice.preset === CUSTOM ? null : presetChoice.preset;
    },
    spawn: () => gate.spawn(),
    restart,
    tellTown,
    get townTitle() {
      return titleOf(town, sameTown(sim.town, idOf(town)) ? sim.place : null);
    },
    get pathMiddle() {
      return pathMiddle;
    },
    placePath,
    get speed() {
      return run.speed;
    },
    set speed(k: number) {
      if (run.speed === k) return;
      run.speed = k;
      speedCtl.updateDisplay();
      gateSpeed(k);
    },
    showTornadoButtons(on) {
      spawnCtl.show(on);
      restartCtl.show(on);
    },
    showSpeedControl: (on) => void speedCtl.show(on),
    setParam(key: "cloudBase" | "stormType", value: number | TornadoParams["stormType"]) {
      (values as Record<string, unknown>)[key] = value;
      sim.setParams({ [key]: value });
      for (const c of controllers) c.updateDisplay();
    },
    mountTop(...els) {
      gui.$children.prepend(...els);
    },
    domElement: gui.domElement,
    dispose: () => gui.destroy(),
  };
}
