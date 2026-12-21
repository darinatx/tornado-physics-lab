/** Survey speeds and the color scale shared by all damage indicators (Spec 22). */
import type { ConstructionClass } from "../../config/buildings";
import { DAMAGE_INDICATORS } from "../../config/damageIndicators";
import type { DiId } from "../../config/damageIndicators";
import { BLOCK_CLASS_LABEL, BLOCK_PART_LABEL, BLOCK_PART_UNIT, BLOCK_TYPES } from "../../config/blockTypes";
import type { BlockPart, BlockTypeId } from "../../config/blockTypes";
import { CLASS_LABEL } from "../../config/buildings";
import { rowEstimate } from "../damage/building";
import type { BuildingReport } from "../damage/building";
import type { BlockBuilding } from "./types";

/** A building's construction class in words, by its kind (no type: a house). */
export const classLabel = (cls: ConstructionClass, type?: BlockTypeId): string => (type ? BLOCK_CLASS_LABEL : CLASS_LABEL)[cls];

/** The wind a survey reads from a DOD (mph): the scale's lower bound for weak construction, the
 *  expected value for standard, the upper bound for strong. Null for no damage. */
export function surveyMph(di: DiId, dod: number, cls: ConstructionClass): number | null {
  const r = DAMAGE_INDICATORS[di].rows[dod - 1];
  if (!r) return null;
  return cls === "weak" ? r.lower : cls === "strong" ? r.upper : r.expected;
}

/** The house (DI 2) DOD whose expected wind is nearest this DOD's: one color, one wind. */
export function equivalentHouseDod(di: DiId, dod: number): number {
  const r = DAMAGE_INDICATORS[di].rows[dod - 1];
  if (!r) return 0;
  if (di === 2) return dod;
  let best = 1;
  let gap = Infinity;
  for (const h of DAMAGE_INDICATORS[2].rows) {
    const g = Math.abs(h.expected - r.expected);
    if (g < gap) {
      gap = g;
      best = h.dod;
    }
  }
  return best;
}

/** A damage indicator as a survey writes it: "DI 12 · Large isolated retail building". */
export const indicatorName = (di: DiId): string => `DI ${di} · ${DAMAGE_INDICATORS[di].name}`;

/** The inspector's report on a typed building, in the houses' form (Spec 07). */
export function blockReport(b: BlockBuilding): BuildingReport<BlockPart> {
  const row = DAMAGE_INDICATORS[b.di].rows[b.dod - 1];
  return {
    id: b.id,
    type: BLOCK_TYPES[b.type].label,
    indicator: indicatorName(b.di),
    colorDod: equivalentHouseDod(b.di, b.dod),
    classLabel: classLabel(b.cls, b.type),
    dod: b.dod,
    description: row ? row.text : "No damage",
    estimate: rowEstimate(row, b.cls),
    peakMph: b.peakMph,
    closestEdge: b.closestEdge,
    failures: b.log.map((g) => ({
      part: g.part,
      label: BLOCK_PART_LABEL[g.part],
      count: g.count,
      total: b.total[g.part],
      unit: BLOCK_PART_UNIT[g.part],
      time: g.time,
      mph: g.mph,
      load: g.load,
      capacity: g.capacity,
      windTime: g.windTime,
      fellWithWall: g.fell,
      ...(g.with ? { fellWith: BLOCK_PART_LABEL[g.with].toLowerCase() } : {}),
      byDebris: g.byDebris,
      debrisMissile: g.missile ?? null,
    })),
    detailFailures: [],
  };
}
