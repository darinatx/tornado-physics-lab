/**
 * What the sim's worker runs beside the sim (Spec 08 v1.11): the storm report's recorder and
 * report (Spec 16) and debris recordings at a house (Spec 13). Built on the sim the worker
 * owns, exactly as the app built them on one thread (ui/report/runControl.ts).
 */
import { SIM_DEFAULTS } from "../config/sim";
import { REPORT } from "../config/report";
import { recordDebrisAt, townWind } from "./debrisRecorder";
import type { Sim } from "./loop";
import { namePlaces } from "./placeNames";
import { buildReport } from "./report/report";
import type { SpecDoc } from "./report/specDocs";
import { buildSurvey } from "./report/survey";
import type { HostServices } from "./simMirror";
import { SettleWatch } from "./settling";
import { StormRecorder } from "./stormRecord";
import type { RecorderOptions } from "./stormRecord";

/** `untilSettled` (the app's own runs, Spec 16 v1.21): after the tornado the run goes on until its debris is down;
 *  without it, it ends 3 s after the tornado. */
export function hostServices(sim: Sim, o: { specs?: readonly SpecDoc[]; recorder?: RecorderOptions; untilSettled?: boolean } = {}): HostServices {
  const recorder = new StormRecorder(sim, o.recorder ?? {});
  const watch = o.untilSettled ? new SettleWatch() : null;
  let offered = false;
  return {
    report(kind, preset) {
      if (kind === "stop") {
        sim.stop();
        offered = true;
      }
      const record = recorder.record();
      record.meta.preset = preset;
      const survey = buildSurvey(record);
      namePlaces(record, survey, sim.town);
      return buildReport(record, survey, { preliminary: !sim.stopped, specs: o.specs ?? [] });
    },
    tick(autoRepeat) {
      if (!sim.stopped && !autoRepeat) {
        const s = sim.snapshot;
        if (watch ? watch.look(sim) : s.phase === "dissipated" && s.time > s.lifetime + REPORT.endDelay) {
          if (watch) recorder.lieStill(watch.lying(sim));
          sim.stop();
          offered = true;
        }
      }
      return offered;
    },
    settling: () => (watch && !sim.stopped && sim.snapshot.phase === "dissipated" ? watch.moving : null),
    reset() {
      offered = false;
      watch?.reset();
    },
    record(index, presetId, seed) {
      const b = sim.world.buildings[index]!;
      // The track's start (sim time 0), back along the straight track from where it is now.
      const s = sim.snapshot.tornado;
      const start = { x: s.center.x - s.velocity.x * sim.time, z: s.center.z - s.velocity.z * sim.time };
      return recordDebrisAt(sim, index, townWind(sim.params, start, b, presetId), { seed: seed ?? SIM_DEFAULTS.seed });
    },
  };
}
