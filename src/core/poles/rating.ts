/** A power pole's damage as a survey rates it: DI 24 (Spec 23). */
import { DAMAGE_INDICATORS } from "../../config/damageIndicators";
import { rowEstimate } from "../damage/building";
import type { EFEstimate } from "../damage/building";

/** What a survey makes of a pole's DOD (0: no damage). */
export function poleEstimate(dod: number): EFEstimate & { text: string } {
  const row = DAMAGE_INDICATORS[24].rows[dod - 1];
  return { ...rowEstimate(row, "standard"), text: row?.text ?? "Intact" };
}
