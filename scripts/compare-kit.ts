/**
 * What `npm run compare` reads off one storm (Spec 18 v1.15, "Results that may shift"): the figures a survey, or someone watching, would
 * notice. What it runs is handed to it, so one version of this file drives the code of two commits.
 */
import type { Survey } from "../src/sim/report/survey";
import type { Sim } from "../src/sim/loop";
import type { StormRecorder, StormRecord } from "../src/sim/stormRecord";
import type { SanityMonitor } from "../tests/harness/sanity";

export interface CompareKit {
  makeSim: (alarm: SanityMonitor) => Sim;
  SanityMonitor: typeof SanityMonitor;
  StormRecorder: typeof StormRecorder;
  buildSurvey: (r: StormRecord) => Survey;
  /** Is a sanity alarm one of the known, counted ones? */
  known: (alarm: string) => boolean;
}

export interface Outcome {
  figures: Record<string, number>;
  /** Impossible values (Spec 08 SIM-18), but for the known ones. */
  alarms: string[];
}

const mean = (l: readonly number[]): number => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const at = (l: number[], q: number): number => l.sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(q * l.length))] ?? 0;
/** From here on a piece is one of the heavy engine's (kg; HEAVY.minKg). */
const HEAVY_KG = 40;

export function outcome(kit: CompareKit, seconds: number): Outcome {
  let sim: Sim;
  const alarm = new kit.SanityMonitor(() => sim);
  sim = kit.makeSim(alarm);
  const recorder = new kit.StormRecorder(sim);
  let detailed = 0;
  sim.observe({ detailFailure: () => void detailed++ });
  while (sim.time < seconds - 1e-9) {
    sim.advance(1 / 60);
    alarm.step(sim);
  }
  const { world } = sim;
  const record = recorder.record();
  const survey = kit.buildSurvey(record);
  const houses = record.buildings.filter((b) => !b.type);
  const typed = record.buildings.filter((b) => b.type);
  const flown = (heavy: boolean) => record.debris.pieces.filter((p) => p.fate === "landed" && p.mass >= HEAVY_KG === heavy).map((p) => Math.hypot(p.endX - p.x, p.endZ - p.z));
  const [far, light] = [flown(true), flown(false)];
  const hits = Object.values(record.debris.impacts.bySurface);
  const moved = record.street?.vehicles.moved ?? [];
  const inZone = [...sim.detail.houses.keys()].map((i) => world.buildings[i]!.dod);
  const down = (list: readonly { dod: number }[] | undefined, dod: number) => list?.filter((t) => t.dod >= dod).length ?? 0;
  const figures: Record<string, number> = {
    "houses: mean degree of damage": mean(houses.map((b) => b.dod)),
    "houses: damaged at all": houses.filter((b) => b.dod > 0).length,
    "houses: roof gone or worse": houses.filter((b) => b.dod >= 6).length,
    "houses: destroyed": houses.filter((b) => b.dod >= 9).length,
    "trees down": down(world.trees?.states, 3 /* uprooted, snapped */),
    "survey's top speed (mph)": survey.ratingMph,
    "heavy pieces landed": far.length,
    "heavy pieces: middle distance (m)": at(far, 0.5),
    "heavy pieces: far distance (m, 9 of 10 nearer)": at(far, 0.9),
    "light pieces: middle distance (m)": at(light, 0.5),
    "hits on buildings": hits.reduce((a, t) => a + t.hits, 0),
    "hits that broke or pierced something": hits.reduce((a, t) => a + t.broke + t.perforated, 0),
    "buildings hit": record.debris.impacts.byHouse.filter((n) => n > 0).length,
    "peak wind at buildings, mean (mph)": mean([...world.buildings, ...world.blocks].map((b) => b.peakMph)),
    "pressure inside buildings, mean (Pa)": mean([...world.buildings.map((b) => b.deficitIn), ...world.blocks.map((b) => mean([...b.deficitIn]))]),
  };
  if (typed.length)
    Object.assign(figures, {
      "typed buildings: mean degree of damage": mean(typed.map((b) => b.dod)),
      "typed buildings: damaged at all": typed.filter((b) => b.dod > 0).length,
      "poles damaged": record.street?.poles.damaged.length ?? 0,
      "vehicles moved": moved.length,
      "vehicles: mean distance (m)": mean(moved.map((v) => v.moved)),
    });
  if (inZone.length)
    Object.assign(figures, {
      "detailed houses: mean degree of damage": mean(inZone),
      "detailed houses: connections failed": detailed,
    });
  const alarms = alarm.finish(sim).filter((a) => !kit.known(a));
  return { figures, alarms };
}
