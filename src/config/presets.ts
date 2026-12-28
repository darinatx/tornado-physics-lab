/**
 * Strength presets (Spec 07, INST-05/06). Each is a realistic archetype for its EF rating:
 * weak tornadoes are small, slow ropes; violent ones are wide, long-lived wedges with low cloud
 * bases. The weak ones' full-strength times (tMature) are longer than most real ones': the least
 * that starts them outside the town at every heading (INST-24; Spec 07 v1.29, decision 7).
 * vPeak values are calibrated as the app runs them, with the storm and its suction vortices
 * (Spec 07 v1.24, INST-05): the mature readout's median in the labelled band and its peak not past
 * it. The vortices hold the parent below vPeak (Spec 01 WIND-21), so a multi-vortex preset's vPeak
 * sits above its band's middle.
 */
import type { TornadoParams } from "../sim/types";

export interface Preset {
  id: string;
  name: string;
  ef: 0 | 1 | 2 | 3 | 4 | 5;
  description: string;
  params: Partial<TornadoParams>;
}

export const PRESETS: Preset[] = [
  {
    id: "ef0-rope",
    name: "EF0 · Weak rope",
    ef: 0,
    description: "A thin rope tornado. Breaks branches and peels shingles.",
    params: { vPeak: 21, rMax: 40, translationSpeed: 8, updraftMax: 25, cloudBase: 550, tUp: 20, tMature: 420, tRope: 40 },
  },
  {
    id: "ef1-small",
    name: "EF1 · Small tornado",
    ef: 1,
    description: "A narrow funnel. Rips off roof coverings and pushes mobile homes off foundations.",
    params: { vPeak: 27, rMax: 70, translationSpeed: 10, updraftMax: 30, cloudBase: 500, tUp: 30, tMature: 310, tRope: 50 },
  },
  {
    id: "ef2-cone",
    name: "EF2 · Cone tornado",
    ef: 2,
    description: "A classic cone. Tears off well-built roofs and snaps large trees.",
    params: { vPeak: 35, rMax: 110, translationSpeed: 12, updraftMax: 34, cloudBase: 450, tUp: 40, tMature: 240, tRope: 60 },
  },
  {
    id: "ef3-strong",
    name: "EF3 · Strong tornado",
    ef: 3,
    description: "A thick, strong funnel. Destroys entire stories of well-built homes.",
    params: { vPeak: 43, rMax: 170, translationSpeed: 13, updraftMax: 32, cloudBase: 450, tUp: 50, tMature: 180, tRope: 80 },
  },
  {
    id: "ef4-typical",
    name: "EF4 · Typical",
    ef: 4,
    description: "A violent tornado of the usual size: a thick funnel with a damage path about half a mile wide. Levels well-built houses.",
    // Spec 07 v1.25, decision 6: an EF0 path of 690 m on open ground (EF-era EF4s survey ~650–800 m);
    // readout 178 mph median, 184 peak (seeds 1–4, Spec 01 v4.0); barely multi-vortex (N = 2).
    params: { vPeak: 56, rMax: 130, translationSpeed: 14, updraftMax: 32, cloudBase: 450, tUp: 50, tMature: 200, tRope: 80 },
  },
  {
    id: "ef4-wedge",
    name: "EF4 · Violent wedge",
    ef: 4,
    description: "A wide wedge, often wrapped in debris. Levels well-built houses.",
    // 52 → 59 m/s (Spec 07 v1.24): with vortices, 52 gave a median of 149 mph (EF3), peak 175; 59 → 60 with the balanced wind (v1.33):
    // readout 166–176 mph median by seed, peak 192–199.
    params: { vPeak: 60, rMax: 300, translationSpeed: 15, updraftMax: 30, cloudBase: 400, tUp: 60, tMature: 220, tRope: 90 },
  },
  {
    id: "ef5-extreme",
    name: "EF5 · Extreme",
    ef: 5,
    description: "The rarest and strongest. Sweeps houses off their foundations.",
    params: { vPeak: 79, rMax: 350, translationSpeed: 17, updraftMax: 40, cloudBase: 400, tUp: 60, tMature: 240, tRope: 90 },
  },
];

/** Beyond anything observed: for exploring "what if" (flagged as hypothetical in the UI). */
PRESETS.push({
  id: "hypothetical-400",
  name: "Hypothetical · ~400 mph",
  ef: 5,
  description:
    "Beyond any tornado ever measured (record ≈ 302 mph). A what-if scenario: near-ground winds approach 400 mph.",
  params: { vPeak: 128, rMax: 400, translationSpeed: 15, updraftMax: 45, cloudBase: 400, tUp: 60, tMature: 240, tRope: 90 },
});

export const DEFAULT_PRESET_ID = "ef4-wedge";
