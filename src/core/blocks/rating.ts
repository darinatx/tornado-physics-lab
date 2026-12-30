/** Survey speeds and the color scale shared by all damage indicators (Spec 22). */
import type { ConstructionClass } from "../../config/buildings";
import { DAMAGE_INDICATORS } from "../../config/damageIndicators";
import type { DiId } from "../../config/damageIndicators";
import { BLOCK_CLASS_LABEL, BLOCK_PART_UNIT, BLOCK_TYPES, blockPartLabel } from "../../config/blockTypes";
import type { BlockPart, BlockTypeId } from "../../config/blockTypes";
import { CLASS_LABEL } from "../../config/buildings";
import { rowEstimate } from "../damage/building";
import { isBin } from "./round";
import type { BuildingReport } from "../damage/building";
import type { BlockBuilding, BlockLoss } from "./types";

/** A building's construction class in words, by its kind (no type: a house). */
export const classLabel = (cls: ConstructionClass, type?: BlockTypeId): string => (type ? BLOCK_CLASS_LABEL : CLASS_LABEL)[cls];

/** The wind a survey reads from a DOD (mph), by construction class. Null for no damage. */
export function surveyMph(di: DiId, dod: number, cls: ConstructionClass): number | null {
  const r = DAMAGE_INDICATORS[di].rows[dod - 1];
  return r ? rowEstimate(r, cls).mph : null;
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

/** Destroyed: a total loss on the building's own damage table (Spec 22 v1.15), for the live tally and the report alike. */
export const isDestroyed = (di: DiId, dod: number): boolean => DAMAGE_INDICATORS[di].rows[dod - 1]?.destroyed === true;

/** The same for a typed building: a grain bin that went over is one, whatever its table's row (Spec 25). */
export const blockDestroyed = (b: Pick<BlockBuilding, "type" | "di" | "dod" | "rolledAt">): boolean => isDestroyed(b.di, b.dod) || (b.rolledAt >= 0 && isBin(b));

/** The first DOD of a table that counts as destroyed (null: none does, as for poles). */
export const destroyedFrom = (di: DiId): number | null => DAMAGE_INDICATORS[di].rows.find((r) => r.destroyed)?.dod ?? null;

/** A damage indicator as a survey writes it: "DI 12 · Large isolated retail building". */
export const indicatorName = (di: DiId): string => `DI ${di} · ${DAMAGE_INDICATORS[di].name}`;

/** A building's losses, those of its blocks together (Spec 22 v1.7), each named as its block does. */
export function buildingLosses(b: BlockBuilding): { type: BlockTypeId; loss: BlockLoss; total: number }[] {
  const all = b.members ?? [b];
  const out: { type: BlockTypeId; loss: BlockLoss; total: number }[] = [];
  for (const m of all)
    for (const g of m.log) {
      const name = blockPartLabel(m.type, g.part);
      const same = out.find((o) => o.loss.part === g.part && blockPartLabel(o.type, g.part) === name);
      if (!same) {
        const total = all.reduce((n, k) => n + (blockPartLabel(k.type, g.part) === name ? k.total[g.part] : 0), 0);
        out.push({ type: m.type, loss: { ...g }, total });
        continue;
      }
      // The first of them to go tells when and in what wind.
      const a = same.loss;
      const first = g.time < a.time ? g : a;
      const wind = g.windTime < a.windTime ? g : a;
      const held = a.with ?? g.with;
      const missile = a.missile ?? g.missile;
      same.loss = { ...a, time: first.time, mph: first.mph, windTime: wind.windTime, load: wind.load, capacity: wind.capacity, count: a.count + g.count, fell: a.fell + g.fell, byDebris: a.byDebris + g.byDebris };
      if (held) same.loss.with = held;
      if (missile) same.loss.missile = missile;
    }
  return out.sort((p, q) => p.loss.time - q.loss.time);
}

/** The inspector's report on a typed building, in the houses' form (Spec 07); any of its blocks tells
 *  of the whole building. */
export function blockReport(block: BlockBuilding, closestEdge = Infinity): BuildingReport<BlockPart> {
  const b = block.members?.[0] ?? block;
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
    peakMph: Math.max(...(b.members ?? [b]).map((m) => m.peakMph)),
    closestEdge,
    failures: buildingLosses(b).map(({ type, loss: g, total }) => ({
      part: g.part,
      label: blockPartLabel(type, g.part),
      count: g.count,
      total,
      unit: BLOCK_PART_UNIT[g.part],
      time: g.time,
      mph: g.mph,
      load: g.load,
      capacity: g.capacity,
      windTime: g.windTime,
      fellWithWall: g.fell,
      ...(g.with ? { fellWith: blockPartLabel(type, g.with).toLowerCase() } : {}),
      byDebris: g.byDebris,
      debrisMissile: g.missile ?? null,
    })),
    detailFailures: [],
  };
}
