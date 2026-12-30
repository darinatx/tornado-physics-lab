/**
 * The EF scale's damage tables (Spec 22): expected, lower-bound and upper-bound wind speeds, mph,
 * 3-s gust at 10 m over open terrain. DI 2–23: WSEC, "A Recommendation for an Enhanced Fujita
 * Scale" (2006), read from spc.noaa.gov/efscale. C-3: Environment Canada's EF scale, heritage
 * churches (km/h, converted). C-5: revision 3d of 2026, farm silos and grain bins; DI 1: the 2006 report's page A-2 (Spec 25). Texts are short forms of the scale's own.
 */
import { DI2_DODS } from "./buildings";

export interface DodRow {
  dod: number;
  lower: number;
  expected: number;
  upper: number;
  text: string;
  /** The scale gives no speeds for this DOD: the row below's are used ("at least"). */
  noSpeed?: true;
  /** Broken glass: a strong building's gets the expected value (Spec 03 v2.14, Spec 22 v1.4). */
  glass?: true;
  /** A total loss, as FEMA's damage assessments define it: counted as destroyed (Spec 22 v1.15, "Destroyed"). */
  destroyed?: true;
}

export type DiId = 1 | 2 | 3 | 4 | 5 | 9 | 10 | 11 | 12 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 23 | 24 | "C-3" | "C-5";

export interface DamageIndicator {
  name: string;
  /** The scale's abbreviation. */
  code: string;
  rows: readonly DodRow[];
}

const row = (dod: number, expected: number, lower: number, upper: number, text: string): DodRow => ({ dod, lower, expected, upper, text });
const lost = (r: DodRow): DodRow => ({ ...r, destroyed: true });

export const DAMAGE_INDICATORS: Record<DiId, DamageIndicator> = {
  1: {
    name: "Small barn or farm outbuilding",
    code: "SBO",
    rows: [
      row(1, 62, 53, 78, "Threshold of visible damage"),
      row(2, 74, 61, 91, "Loss of roof panels"),
      row(3, 83, 68, 102, "Collapse of doors"),
      row(4, 90, 78, 110, "Major loss of roof panels"),
      row(5, 93, 77, 114, "Uplift or collapse of roof structure"),
      row(6, 97, 81, 119, "Collapse of walls"),
      lost(row(7, 99, 83, 118, "Overturning or sliding of the entire structure")),
      lost(row(8, 112, 94, 131, "Total destruction of the building")),
    ],
  },
  2: { name: "One- or two-family residence", code: "FR12", rows: DI2_DODS },
  3: {
    name: "Single-wide manufactured home",
    code: "MHSW",
    rows: [
      row(1, 61, 51, 76, "Threshold of visible damage"),
      row(2, 74, 61, 92, "Loss of shingles or partial uplift of metal roof covering"),
      row(3, 87, 72, 103, "Unit slides off its piers but stays upright"),
      lost(row(4, 89, 73, 112, "Complete uplift of roof; most walls standing")),
      lost(row(5, 98, 84, 114, "Unit rolls on its side or upside down, essentially intact")),
      lost(row(6, 105, 87, 123, "Roof and walls destroyed; floor and undercarriage in place")),
      lost(row(7, 109, 96, 128, "Unit rolls or vaults; roof and walls separate from floor")),
      lost(row(8, 118, 101, 136, "Undercarriage separates, rolls and tumbles, badly bent")),
      lost(row(9, 127, 110, 148, "Complete destruction; debris blown away")),
    ],
  },
  4: {
    name: "Double-wide manufactured home",
    code: "MHDW",
    rows: [
      row(1, 61, 51, 76, "Threshold of visible damage"),
      row(2, 76, 62, 88, "Loss of roof covering (< 20%)"),
      row(3, 78, 67, 96, "Damaged porches or carports"),
      { ...row(4, 83, 68, 95, "Broken windows"), glass: true },
      row(5, 88, 75, 108, "Uplift of roof deck and loss of covering (> 20%)"),
      row(6, 93, 77, 110, "Complete uplift of roof; most walls standing"),
      row(7, 94, 78, 109, "Unit slides off its block piers"),
      lost(row(8, 97, 80, 117, "Entire roof structure removed; most walls standing")),
      lost(row(9, 113, 93, 131, "Roof and walls destroyed; undercarriage in place")),
      lost(row(10, 114, 82, 130, "Unit rolls, displaces or vaults")),
      lost(row(11, 127, 109, 145, "Undercarriage separates, rolls and tumbles")),
      lost(row(12, 134, 119, 154, "Complete destruction of unit")),
    ],
  },
  5: {
    name: "Apartments, condos, townhouses (3 stories or less)",
    code: "ACT",
    rows: [
      row(1, 76, 63, 95, "Threshold of visible damage"),
      row(2, 99, 82, 121, "Loss of roof covering (< 20%)"),
      row(3, 124, 107, 146, "Uplift of roof deck and loss of covering (> 20%)"),
      row(4, 138, 120, 158, "Uplift or collapse of roof structure; most walls standing"),
      row(5, 158, 138, 184, "Most top-story walls collapsed"),
      lost(row(6, 180, 155, 205, "Almost total destruction of the top two stories")),
      lost({ ...row(7, 180, 155, 205, "Total destruction of the building"), noSpeed: true }),
    ],
  },
  9: {
    name: "Small professional building",
    code: "SPB",
    rows: [
      row(1, 65, 54, 81, "Threshold of visible damage"),
      row(2, 78, 65, 98, "Loss of roof covering (< 20%)"),
      { ...row(3, 89, 74, 107, "Broken windows"), glass: true },
      row(4, 100, 82, 118, "Exterior doors fail"),
      row(5, 100, 84, 117, "Uplift of roof deck; loss of covering (> 20%)"),
      row(6, 103, 85, 123, "Collapsed façade or parapet walls"),
      row(7, 124, 105, 145, "Uplift or collapse of the entire roof structure"),
      lost(row(8, 144, 123, 165, "Collapse of exterior walls")),
      lost(row(9, 157, 148, 200, "Total destruction of the entire building")),
    ],
  },
  10: {
    name: "Strip mall",
    code: "SM",
    rows: [
      row(1, 65, 54, 81, "Threshold of visible damage"),
      row(2, 80, 66, 100, "Uplift of roof covering at eaves and corners"),
      { ...row(3, 88, 72, 105, "Broken windows or glass doors"), glass: true },
      row(4, 101, 84, 122, "Uplift of roof decking"),
      row(5, 103, 85, 125, "Failure of façade or parapet walls"),
      row(6, 103, 86, 125, "Covered walkways uplifted or collapsed"),
      row(7, 122, 103, 143, "Uplift or collapse of roof structure"),
      lost(row(8, 140, 117, 165, "Exterior walls collapsed; interior walls standing")),
      lost(row(9, 171, 147, 198, "Complete destruction of all or a large section")),
    ],
  },
  11: {
    name: "Large shopping mall",
    code: "LSM",
    rows: [
      row(1, 71, 59, 86, "Threshold of visible damage"),
      row(2, 85, 69, 105, "Loss of roof covering (< 20%)"),
      { ...row(3, 92, 75, 114, "Broken skylights, clerestory or atrium glass"), glass: true },
      row(4, 108, 92, 128, "Uplift of roof deck, loss of covering (> 20%) and rooftop units"),
      row(5, 111, 94, 131, "Wall cladding stripped from corners"),
      row(6, 128, 108, 150, "Uplift or collapse of roof structure"),
      row(7, 144, 124, 166, "Collapse of top-story exterior walls"),
      row(8, 160, 139, 185, "Collapse of top-story interior walls"),
      lost(row(9, 204, 176, 247, "Complete destruction of all or a large section")),
    ],
  },
  12: {
    name: "Large, isolated retail building (big box)",
    code: "LIRB",
    rows: [
      row(1, 68, 57, 83, "Threshold of visible damage"),
      row(2, 81, 68, 103, "Loss of roof covering (< 20%)"),
      row(3, 103, 87, 123, "Uplift of roof deck, loss of covering (> 20%) and rooftop units"),
      row(4, 122, 103, 144, "Long roof spans collapsed downward"),
      row(5, 134, 114, 157, "Roof structure uplifted and removed"),
      lost(row(6, 137, 118, 158, "Exterior walls collapsed inward or outward")),
      lost(row(7, 173, 147, 201, "Complete destruction of all or a large section")),
    ],
  },
  15: {
    name: "Elementary school",
    code: "ES",
    rows: [
      row(1, 65, 47, 80, "Threshold of visible damage"),
      row(2, 79, 66, 99, "Loss of roof covering (< 20%)"),
      { ...row(3, 87, 71, 106, "Broken windows"), glass: true },
      row(4, 99, 85, 118, "Exterior door failures"),
      row(5, 101, 82, 121, "Uplift of roof deck, loss of covering (> 20%) and rooftop units"),
      row(6, 108, 92, 127, "Damage to or loss of wall cladding"),
      row(7, 125, 108, 148, "Uplift or collapse of roof structure"),
      row(8, 139, 117, 162, "Collapse of non-bearing walls"),
      row(9, 153, 130, 180, "Collapse of load-bearing walls"),
      lost(row(10, 176, 152, 203, "Total destruction of a large section or all of the building")),
    ],
  },
  16: {
    name: "Junior or senior high school",
    code: "JHSH",
    rows: [
      row(1, 68, 55, 83, "Threshold of visible damage"),
      row(2, 79, 66, 99, "Loss of roof covering (< 20%)"),
      { ...row(3, 87, 71, 106, "Broken windows"), glass: true },
      row(4, 101, 83, 121, "Exterior door failures"),
      row(5, 101, 85, 119, "Uplift of metal roof deck, loss of covering (> 20%) and rooftop units"),
      row(6, 108, 92, 127, "Damage to or loss of wall cladding"),
      row(7, 114, 94, 136, "Collapse of tall masonry walls at a gym, cafeteria or auditorium"),
      row(8, 125, 108, 148, "Uplift or collapse of light steel roof structure"),
      row(9, 139, 121, 153, "Collapse of exterior walls in the top floor"),
      row(10, 158, 133, 186, "Most interior walls of the top floor collapsed"),
      lost(row(11, 192, 163, 224, "Total destruction of a large section or all of the building")),
    ],
  },
  17: {
    name: "Low-rise building (1–4 stories)",
    code: "LRB",
    rows: [
      row(1, 68, 55, 83, "Threshold of visible damage"),
      row(2, 80, 67, 103, "Loss of roof covering (< 20%)"),
      row(3, 101, 83, 120, "Uplift of metal deck at eaves and corners; loss of covering (> 20%)"),
      { ...row(4, 101, 83, 122, "Broken glass in windows or doors"), glass: true },
      row(5, 133, 114, 157, "Uplift of lightweight roof structure"),
      row(6, 143, 122, 167, "Significant damage to exterior walls and some interior walls"),
      lost(row(7, 188, 161, 221, "Complete destruction of all or a large section")),
    ],
  },
  18: {
    name: "Mid-rise building (5–20 stories)",
    code: "MROB",
    rows: [
      row(1, 70, 58, 86, "Threshold of visible damage"),
      row(2, 83, 68, 103, "Loss of roof covering (< 20%)"),
      row(3, 92, 75, 113, "Damage to penthouse roof and walls, loss of rooftop units"),
      row(4, 99, 83, 118, "Damaged parapet walls or coping"),
      { ...row(5, 101, 83, 120, "Broken glass in curtain walls; interior damage"), glass: true },
      row(6, 119, 98, 140, "Uplift of lightweight roof deck, loss of covering (> 20%)"),
      row(7, 129, 110, 150, "Curtain-wall panels broken loose at their anchors"),
      row(8, 136, 118, 158, "Uplift or collapse of roof structure"),
      row(9, 145, 120, 167, "Significant damage to curtain walls and interior walls"),
      lost(row(10, 210, 181, 268, "Permanent structural deformation")),
    ],
  },
  19: {
    name: "High-rise building (over 20 stories)",
    code: "HROB",
    rows: [
      row(1, 70, 58, 86, "Threshold of visible damage"),
      row(2, 86, 69, 107, "Loss of roof covering (< 20%)"),
      row(3, 93, 75, 111, "Damage to penthouse roof and walls, loss of rooftop units"),
      { ...row(4, 101, 83, 120, "Broken glass at the first and second floors and entries"), glass: true },
      row(5, 104, 87, 122, "Damaged parapet walls or coping"),
      row(6, 129, 110, 157, "Curtain-wall panels broken loose at their anchors"),
      row(7, 143, 115, 165, "Loss of roof covering (> 20%)"),
      row(8, 145, 123, 172, "Significant damage to curtain walls and interior walls"),
      row(9, 159, 123, 183, "Uplift or collapse of roof structure"),
      lost(row(10, 228, 190, 290, "Significant structural deformation")),
    ],
  },
  20: {
    name: "Institutional building (hospital)",
    code: "IB",
    rows: [
      row(1, 72, 59, 88, "Threshold of visible damage"),
      row(2, 86, 72, 109, "Loss of roof covering (< 20%)"),
      row(3, 92, 75, 111, "Damage to penthouse roof and walls, loss of rooftop units"),
      { ...row(4, 95, 78, 115, "Broken glass in windows or doors"), glass: true },
      row(5, 114, 95, 136, "Uplift of lightweight roof deck and insulation, loss of covering (> 20%)"),
      row(6, 118, 97, 140, "Façade components torn from the structure"),
      row(7, 131, 110, 152, "Damage to curtain walls or other cladding"),
      row(8, 142, 119, 163, "Uplift of precast concrete roof slabs"),
      row(9, 146, 118, 170, "Uplift of metal deck with concrete fill"),
      row(10, 148, 127, 172, "Collapse of some top-story exterior walls"),
      lost(row(11, 210, 178, 268, "Significant damage to the building envelope")),
    ],
  },
  21: {
    name: "Metal building system",
    code: "MBS",
    rows: [
      row(1, 67, 54, 83, "Threshold of visible damage"),
      row(2, 89, 75, 108, "Inward or outward collapse of overhead doors"),
      row(3, 95, 78, 120, "Metal roof or wall panels pulled from the building"),
      row(4, 117, 96, 135, "Column anchorage failed"),
      row(5, 118, 95, 138, "Buckling of roof purlins"),
      row(6, 138, 118, 158, "Failure of X-braces in the lateral load system"),
      row(7, 143, 120, 168, "Progressive collapse of rigid frames"),
      lost(row(8, 155, 132, 178, "Total destruction of the building")),
    ],
  },
  23: {
    name: "Warehouse building",
    code: "WHB",
    rows: [
      row(1, 68, 55, 83, "Threshold of visible damage"),
      row(2, 83, 69, 105, "Loss of roof covering (< 20%)"),
      row(3, 88, 75, 107, "Inward or outward collapse of overhead doors"),
      row(4, 103, 88, 122, "Uplift of roof deck, loss of covering (> 20%) and rooftop units"),
      row(5, 114, 93, 126, "Collapse of other non-bearing exterior walls"),
      row(6, 124, 102, 144, "Collapse of precast concrete tilt-up panels"),
      lost(row(7, 158, 131, 186, "Total destruction of a large section or all of the building")),
    ],
  },
  // DOD 5 and 6 are of steel and concrete poles and lattice towers, which the town has none of.
  24: {
    name: "Electrical transmission lines",
    code: "ETL",
    rows: [
      row(1, 83, 70, 98, "Threshold of visible damage"),
      row(2, 99, 80, 114, "Broken wood cross member"),
      row(3, 108, 85, 130, "Wood poles leaning"),
      row(4, 118, 98, 142, "Broken wood poles"),
    ],
  },
  "C-3": {
    name: "Heritage church (Canada's EF scale)",
    code: "C-HC",
    rows: [
      row(1, 56, 43, 68, "Threshold of visible damage"),
      row(2, 71, 56, 87, "Loss of roof covering (up to 20%)"),
      row(3, 90, 71, 109, "Loss of covering (> 20%); light damage at the bell tower's summit"),
      row(4, 115, 93, 137, "More than half the roof structure removed or the spire down; walls standing"),
      row(5, 140, 118, 162, "Over 80% of the roof structure removed; walls partly collapsed; bell tower damaged"),
      lost(row(6, 168, 143, 193, "Roof gone, many walls collapsed, bell tower mostly destroyed")),
      lost(row(7, 196, 171, 221, "Complete destruction")),
    ],
  },
  "C-5": {
    name: "Farm silo or grain bin",
    code: "C-5",
    rows: [
      row(1, 65, 56, 75, "Silo cap blown off; empty bin buckled, or rolled if it isn't bolted down"),
      lost(row(2, 93, 75, 112, "Empty part of a silo down; bolted empty bin lofted or rolled; roof off a bin")),
      // (No upper bound in the scale: as far over as its lower one is under.)
      lost(row(3, 121, 90, 152, "Full part of a silo down")),
    ],
  },
};
