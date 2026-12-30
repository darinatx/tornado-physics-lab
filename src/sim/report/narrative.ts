/**
 * The narrative (Spec 16): plain sentences written by fixed rules from the record and the
 * survey. No randomness; every sentence traces to a number in the report (REP-12).
 */
import { COMPASS16, REPORT } from "../../config/report";
import type { BuildingRecord, StormRecord, TrackSample } from "../stormRecord";
import { BLOCK_TYPES } from "../../config/blockTypes";
import { blockDestroyed, isDestroyed } from "../../core/blocks/rating";
import { compassOf } from "../stormRecord";
import { compassWord, distText, mphOf, placeDist, placeText, speedText, timeText, widthText } from "./format";
import { roadsNear } from "./places";
import type { Survey, SurveyPoint } from "./survey";

/** Radius (m) around the rating point counted as the worst-hit area. */
export const WORST_AREA_M = 250;

const BASIS: Record<string, string> = {
  weak: "weak construction, so rated at the low end of its range",
  standard: "standard construction",
  strong: "strong construction, so rated at the high end of its range",
};

export function placeOf(x: number, z: number, center: { x: number; z: number }): { distance: number; compass: string } {
  const dx = x - center.x;
  const dz = z - center.z;
  return { distance: Math.hypot(dx, dz), compass: COMPASS16[Math.round(compassOf(dx, dz) / 22.5) % 16]! };
}

/** A place with the roads round it, where they have names. */
export function placeIn(record: Pick<StormRecord, "townCenter" | "place">, x: number, z: number): ReturnType<typeof placeOf> & { roads?: string } {
  const roads = roadsNear(record.place, x, z, placeDist);
  return { ...placeOf(x, z, record.townCenter), ...(roads ? { roads } : {}) };
}

interface Facts {
  on: TrackSample[];
  last: TrackSample | undefined;
  dissipated: boolean;
}

/** Signed change of compass heading from a to b (deg, −180..180; negative: a left turn). */
const turnOf = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

/**
 * Spec 16 v1.12 (REP-21): the storm-steered track's turn at the occlusion: the heading before it
 * (the storm's motion), where it began (back from the first sample 5° off that heading to where it
 * first left it by 0.5°), and how
 * far the track turned by the end (left negative). Null on a straight track or under 10°.
 */
export function trackTurn(record: StormRecord): { before: number; at: TrackSample; by: number; speedAfter: number } | null {
  if (!record.meta.stormSteered) return null;
  const on = record.track.filter((t) => t.vMax > 0);
  if (on.length < 3) return null;
  const before = on[0]!.heading;
  let k = on.findIndex((t) => Math.abs(turnOf(before, t.heading)) >= 5);
  if (k < 0) return null;
  // where it began: back to where the heading first left the storm's course
  while (k > 0 && Math.abs(turnOf(before, on[k - 1]!.heading)) > 0.5) k--;
  const by = turnOf(before, on[on.length - 1]!.heading);
  if (Math.abs(by) < 10) return null;
  const after = on.slice(k);
  return { before, at: on[k]!, by, speedAfter: after.reduce((s, t) => s + t.speed, 0) / after.length };
}

function facts(record: StormRecord): Facts {
  const on = record.track.filter((t) => t.vMax > 0);
  const last = record.track[record.track.length - 1];
  return { on, last, dissipated: last?.phase === "dissipated" && on.length > 0 };
}

/** Destroyed on its own damage table, as the live tally counts it (REP-26, Spec 22 v1.15). */
export const recordDestroyed = (b: Pick<BuildingRecord, "di" | "dod" | "type" | "failures">): boolean =>
  b.type ? blockDestroyed({ type: b.type, di: b.di!, dod: b.dod, rolledAt: b.failures.some((f) => f.part === "roll") ? 0 : -1 }) : isDestroyed(b.di ?? 2, b.dod);

/** "a house", "a strip mall (DI 10)". */
const siteText = (p: SurveyPoint): string => (p.type ? `${/^[aeiou]/i.test(BLOCK_TYPES[p.type].label) ? "an" : "a"} ${BLOCK_TYPES[p.type].label.toLowerCase()} (DI ${p.di})` : "a house");

/** Each sentence by its rule, keyed so the summary can pick its own. */
function sentences(record: StormRecord, survey: Survey): Record<string, string> {
  const where = (x: number, z: number) => placeText(placeIn(record, x, z));
  const { on, last, dissipated } = facts(record);
  const mixed = record.buildings.some((b) => b.type);
  const out: Record<string, string> = {};
  if (!on.length) {
    out.formed = "No tornado touched down during the run.";
    return out;
  }
  const f = on[0]!;
  const end = on[on.length - 1]!;
  const speed = on.reduce((s, t) => s + t.speed, 0) / on.length;
  const turn = trackTurn(record);
  // a storm-steered track's heading is the storm's motion, before the turn (REP-21)
  const heading = turn ? turn.before : f.x !== end.x || f.z !== end.z ? compassOf(end.x - f.x, end.z - f.z) : f.heading;
  out.formed = `The tornado formed ${where(f.x, f.z)} ${timeText(f.t)} into the run and moved ${compassWord(COMPASS16[Math.round(heading / 22.5) % 16]!)} at about ${speedText(mphOf(speed))}.`;
  const peak = Math.max(...on.map((t) => t.peak));
  const mature = on.find((t) => t.phase === "mature");
  out.grew =
    f.phase === "mature" || !mature
      ? `It was at full strength from the start, with peak winds of ${speedText(mphOf(peak))} at 10 m.`
      : `It reached full strength ${timeText(mature.t - f.t)} after forming, with peak winds of ${speedText(mphOf(peak))} at 10 m.`;

  const rp = survey.ratingPoint === null ? null : survey.points[survey.ratingPoint]!;
  if (!rp) {
    out.rating = "No building was damaged, so the survey could not rate it.";
  } else {
    out.rating = `The damage survey rates it EF${survey.rating}, with estimated peak winds of ${speedText(survey.ratingMph)}, from ${siteText(rp)} ${where(rp.x, rp.z)} rated DOD ${rp.dod} (${rp.description.toLowerCase()}) with ${BASIS[rp.cls]}${corroboration(survey)}.`;
    out.path = `Its damage path was ${distText(survey.path.survey.length)} long and up to ${widthText(survey.path.survey.maxWidth)} wide.`;
    const destroyed = record.buildings.filter((b) => recordDestroyed(b) && Math.hypot(b.x - rp.x, b.z - rp.z) <= WORST_AREA_M).length;
    const worst = where(rp.x, rp.z);
    out.worst =
      destroyed > 0
        ? `The worst damage was ${worst}, where ${destroyed} building${destroyed === 1 ? " was" : "s were"} destroyed (${mixed ? "a house from DOD 7, others by their own damage scales" : "DOD 7 or more"}) within ${WORST_AREA_M} m.`
        : `The worst damage was ${worst}; no building there was destroyed outright.`;
    const damaged = survey.points.length;
    const destroyedAll = record.buildings.filter(recordDestroyed).length;
    out.town = `In all, ${damaged} of the ${record.buildings.length} buildings ${record.near ? "the storm came near" : "in town"} were damaged and ${destroyedAll} destroyed.`;
  }
  if (survey.truePeak) {
    const t = survey.truePeak;
    const cmp =
      survey.rating === null || t.ef === null
        ? ""
        : t.ef > survey.rating
          ? ", higher than the survey's rating: the survey can only rate what the wind hit"
          : t.ef < survey.rating
            ? ", lower than the survey's rating"
            : ", the same EF as the survey's rating";
    out.truth = `The simulation's own wind record peaked at ${speedText(t.mph)} (EF${t.ef}) at 10 m ${where(t.x, t.z)}${cmp}.`;
  }
  if (turn) {
    const deg = Math.round(Math.abs(turn.by));
    const dirNow = compassWord(COMPASS16[Math.round((((turn.before + turn.by) % 360) + 360) % 360 / 22.5) % 16]!);
    out.turn = `As the storm occluded, ${timeText(turn.at.t)} into the run, the tornado turned ${turn.by < 0 ? "left" : "right"} about ${deg}° ${where(turn.at.x, turn.at.z)}, drifting ${dirNow} at about ${speedText(mphOf(turn.speedAfter))} toward the storm's rear as it weakened.`;
  }
  out.end = dissipated
    ? `It roped out and dissipated ${where(end.x, end.z)} ${timeText(end.t)} into the run, ${timeText(end.t - f.t)} after it formed.`
    : `The run ended ${timeText(last!.t)} in, with the tornado still on the ground (${last!.phase}) ${where(last!.x, last!.z)}.`;
  return out;
}

const ORDER = ["formed", "grew", "rating", "path", "worst", "town", "truth", "turn", "end"];
const SUMMARY = ["rating", "path", "worst", "end"];

/** The full narrative, in order. */
/** The rating sentence's corroboration clause (Spec 16 v1.9). */
function corroboration(survey: Survey): string {
  const rp = survey.points[survey.ratingPoint!]!;
  const cp = survey.corroboratingPoint === null ? null : survey.points[survey.corroboratingPoint]!;
  const lone = survey.uncorroborated.length;
  const top = lone ? Math.max(...survey.uncorroborated.map((i) => survey.points[i]!.ef ?? 0)) : 0;
  const set = lone ? `; ${lone === 1 ? "one house rated" : `${lone} houses rated`} higher (up to EF${top}) had no neighbour within ${REPORT.corroborationRadius} m at that level and ${lone === 1 ? "was" : "were"} set aside` : "";
  return cp
    ? `, corroborated by a house ${distText(Math.hypot(cp.x - rp.x, cp.z - rp.z))} away rated DOD ${cp.dod}${set}`
    : `, with no second damaged house within ${REPORT.corroborationRadius} m to corroborate it${set}`;
}

export function narrative(record: StormRecord, survey: Survey): string[] {
  const s = sentences(record, survey);
  return ORDER.flatMap((k) => (s[k] ? [s[k]!] : []));
}

/** The summary's 3–5 sentences: the rating, the path, the worst damage and the end. */
export function summaryNarrative(record: StormRecord, survey: Survey): string[] {
  const s = sentences(record, survey);
  const out = SUMMARY.flatMap((k) => (s[k] ? [s[k]!] : []));
  if (out.length < 3) return ORDER.flatMap((k) => (s[k] ? [s[k]!] : [])).slice(0, 3);
  return out;
}
