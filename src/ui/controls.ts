/** Control definitions derived from config (INST-01). Pure; no DOM. */
import { ATMOSPHERE_PARAMS } from "../config/atmosphere";
import { PATH_PARAMS } from "../config/sim";
import { WIND_PARAMS } from "../config/wind";
import type { TornadoParams } from "../sim/types";

export type ControlGroup = "Basic" | "Advanced";

export interface ControlDef {
  key: keyof TornadoParams;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  default: number;
  group: ControlGroup;
  help: string;
}

/** Plain-language labels and tooltips. */
const UI: Partial<Record<keyof TornadoParams, { label: string; group: ControlGroup; help: string }>> = {
  vPeak: {
    label: "Strength", group: "Basic",
    help: "Peak spinning wind speed above the ground. Higher = stronger tornado and higher EF rating. Winds near rooftop height run about 30% faster than this. Above ~94 m/s the tornado exceeds the strongest winds ever measured (≈302 mph) and is hypothetical, up to ~400 mph.",
  },
  rMax: {
    label: "Size (core radius)", group: "Basic",
    help: "Distance from the center to the ring of strongest wind. Small = thin rope tornado; large = wide wedge.",
  },
  translationSpeed: {
    label: "Forward speed", group: "Basic",
    help: "How fast the tornado travels across the ground. It also makes the right side of the path stronger than the left.",
  },
  heading: {
    label: "Direction of travel", group: "Basic",
    help: "Compass-style heading of the path. 0° = east, 90° = north. Most real tornadoes move toward the northeast (about 45–60°).",
  },
  cloudBase: {
    label: "Cloud base height", group: "Basic",
    help: "Height of the storm's cloud base. A lower base lets the visible funnel reach the ground; a higher base leaves a funnel stub with a dust whirl beneath.",
  },
  alpha: {
    label: "Outer wind falloff", group: "Advanced",
    help: "How quickly winds weaken outside the core. Higher = winds drop off faster with distance.",
  },
  outerReach: {
    label: "Outer wind reach", group: "Advanced",
    help: "How far out (in core radii) winds keep the slow falloff before weakening like a free vortex. A calibration to surveyed damage-path widths, not a measured value: 1.5 is realistic; higher = wider damage paths.",
  },
  inflowRatio: {
    label: "Inflow strength", group: "Advanced",
    help: "How strongly air rushes inward along the ground into the tornado.",
  },
  inflowLayer: {
    label: "Inflow layer depth", group: "Advanced",
    help: "How deep the layer of inward-rushing air near the ground is, as a share of the core radius. All of it turns upward in the core, so a deeper layer lifts more near the ground.",
  },
  updraftMax: {
    label: "Core updraft", group: "Advanced",
    help: "Speed of the rising air at the cloud base. Nearer the ground it is slower: only the air that flows in there can rise. Strong rotation with a weak updraft turns the tornado two-celled: air sinks in the center and rises in a ring.",
  },
  overshoot: {
    label: "Near-ground boost", group: "Advanced",
    help: "How much faster winds are just above the ground (near rooftop height) than higher up, as radar observes in real tornadoes.",
  },
  zPeak: {
    label: "Height of strongest winds", group: "Advanced",
    help: "Height above the ground where winds are strongest.",
  },
  turnRate: {
    label: "Path curve", group: "Advanced",
    help: "Makes the path curve. Positive curves left, negative curves right. 0 = straight.",
  },
};

/** Spec 07 v1.22 (INST-21): the main sim's track is the storm's, so Direction and Forward speed are
 *  the storm's motion and there is no Turn rate. Off (`storm: false`): the straight-track controls
 *  (the lab chooses its own). */
const STORM_UI: Partial<Record<keyof TornadoParams, { label: string; group: ControlGroup; help: string }>> = {
  translationSpeed: {
    label: "Forward speed", group: "Basic",
    help: "How fast the parent storm, and the tornado with it, travels. It also makes the right side of the path stronger than the left. Late in its life the tornado slows and turns left as the storm occludes.",
  },
  heading: {
    label: "Direction of travel", group: "Basic",
    help: "Which way the parent storm moves, compass-style: 0° = east, 90° = north. The tornado moves with its storm and turns left as it ropes out. Most real tornadoes move toward the northeast (about 45–60°).",
  },
};

export function buildControlDefs(opts: { storm?: boolean } = {}): ControlDef[] {
  const sources = [
    ...Object.entries(WIND_PARAMS),
    ...Object.entries(PATH_PARAMS),
    ...Object.entries(ATMOSPHERE_PARAMS),
  ] as [keyof TornadoParams, { label: string; unit: string; default: number; min: number; max: number; step: number }][];
  const defs = sources.map(([key, d]) => {
    const ui = (opts.storm ? STORM_UI[key] : undefined) ?? UI[key];
    return {
      key,
      label: ui?.label ?? d.label,
      unit: d.unit,
      min: d.min,
      max: d.max,
      step: d.step,
      default: d.default,
      group: ui?.group ?? ("Advanced" as const),
      help: ui?.help ?? d.label,
    };
  });
  const order: (keyof TornadoParams)[] = ["vPeak", "rMax", "translationSpeed", "heading", "cloudBase"];
  return defs.filter((d) => !(opts.storm && d.key === "turnRate")).sort((a, b) => {
    const ia = order.indexOf(a.key);
    const ib = order.indexOf(b.key);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}
