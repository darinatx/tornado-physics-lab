/**
 * Pressures on a typed building's parts (Spec 22). Pa; coefficients refer to the velocity
 * pressure at roof height. Walls take Spec 02's coefficients, flat roofs ASCE 7-10's by zone and
 * tributary area, and each room its own internal pressure.
 */
import { BLOCK_CP, BLOCK_FACTORS, BLOCK_TYPES } from "../../config/blockTypes";
import { CP, CP_FREESTANDING, CPI } from "../../config/buildings";
import { BAY, CELL } from "./types";
import type { BlockBuilding, WallBay } from "./types";

/** Is anything open in this room? Fills `openArea` and `openCp` per room (areas m², Σ A·C_p). */
export function roomOpenings(b: BlockBuilding, cpAt: (sample: number, face: number) => number, openArea: Float64Array, openCp: Float64Array): void {
  openArea.fill(0);
  openCp.fill(0);
  for (let i = 0; i < b.bays.length; i++) {
    const st = b.bayState[i]!;
    if (!(st & (BAY.wall | BAY.glass | BAY.door))) continue;
    const w = b.bays[i]!;
    const a = st & BAY.wall ? w.area : (st & BAY.glass ? w.glassArea : 0) + (st & BAY.door ? w.doorArea : 0);
    openArea[w.room]! += a;
    openCp[w.room]! += a * cpAt(w.sample, w.face);
  }
  const cellArea = (b.width * b.depth) / (b.nx * b.nz);
  const framed = BLOCK_TYPES[b.type].family === "framed"; // (its floors stay)
  const lids = framed ? b.nx * b.nz : b.cells.length;
  for (let c = 0; c < lids; c++) {
    if (!(b.cellState[c]! & (CELL.deck | CELL.roof))) continue;
    const room = b.cells[c]!.room;
    openArea[room]! += cellArea;
    openCp[room]! += cellArea * BLOCK_CP.roofOpening;
  }
  if (framed) return; // each story is one room already
  // A fallen wall between two shops makes them one room (each story's walls between its own rooms).
  const per = b.crossWalls.length / b.stories;
  for (let story = 0; story < b.stories; story++) {
    const w0 = story * per;
    for (let i = 0; i < per; ) {
      let j = i;
      while (j < per && b.crossDown[w0 + j]) j++;
      if (j > i) {
        let a = 0;
        let s = 0;
        const r0 = w0 + story; // one more room than walls on each story
        for (let r = r0 + i; r <= r0 + j; r++) {
          a += openArea[r]!;
          s += openCp[r]!;
        }
        for (let r = r0 + i; r <= r0 + j; r++) {
          openArea[r] = a;
          openCp[r] = s;
        }
      }
      i = j + 1;
    }
  }
}

/** Internal coefficient from a room's openings: enclosed, or the dominant-opening rule. */
export const roomCpi = (area: number, sum: number): number => (area > 0 ? CPI.dominantOpeningFactor * (sum / area) : CPI.enclosed);

/** Uplift on a roof part at coefficient `cp` (< 0): external suction, internal pressure, dead load. */
export const roofUplift = (q: number, cp: number, cpi: number, pApc: number, dead: number): number => q * (-cp + cpi) + pApc - dead;

/** Net pressure on a wall part (+ inward). */
export const wallNet = (q: number, cp: number, cpi: number, pApc: number): number => q * (cp - cpi) - pApc;

export const parapetCp = (cpFace: number): number =>
  cpFace === CP.windward ? BLOCK_CP.parapet.windward : cpFace === CP.leeward ? BLOCK_CP.parapet.leeward : BLOCK_CP.parapet.side;

/** Strength per meter → uniform pressure a wall spanning base to roof carries (Pa). */
export const pTop = (m: number, h: number): number => (8 * m) / (h * h);

/** The same wall standing free on its base: its weight and its base connection (Pa). */
export function pFree(m: number, h: number, weight: number, thickness: number, baseStrength: number): number {
  return (((weight * thickness * h) / 2 + baseStrength * m) * 2) / (h * h);
}

/** The bending strength the stories above press into a bay (N·m/m, N·t/2): their walls, and the
 *  floors they carry. The roof's weight isn't counted: the wind lifts it. */
export function pressedMoment(b: BlockBuilding, i: number): number {
  const w = b.bays[i]!;
  if (!w.story) return 0;
  const t = BLOCK_TYPES[b.type];
  const ring = b.bays.length / b.stories;
  const lid = b.nx * b.nz;
  let n = 0;
  for (let k = 1; k <= w.story; k++) {
    if (!(b.bayState[i - k * ring]! & BAY.wall)) n += t.wallWeight * b.storyHeight;
    if (w.bearing && !(b.cellState[w.cell - (k - 1) * lid]! & CELL.roof)) n += (t.floorDead ?? 0) * (w.face % 2 ? b.depth / b.nz : b.width / b.nx) / 2;
  }
  return (n * t.wallThickness) / 2;
}

/** Does the roof (or the floor above) still hold this bay's top? */
export const roofHolds = (b: BlockBuilding, w: WallBay): boolean => !(b.cellState[w.cell]! & CELL.roof);

/** What a wall bay can carry now (Pa): spanning to the roof, held at one side, or free. */
export function bayCapacity(b: BlockBuilding, i: number): number {
  const w = b.bays[i]!;
  const t = BLOCK_TYPES[b.type];
  const h = b.storyHeight;
  if (t.family !== "box") return b.capWall[i]!; // panels on girts or between floors: a pressure already
  const m = b.capWall[i]! + pressedMoment(b, i);
  const top = pTop(m, h);
  if (roofHolds(b, w)) return top;
  const free = pFree(m, h, t.wallWeight, t.wallThickness, t.baseStrength);
  for (const k of w.braces) if (k >= 0 ? !(b.bayState[k]! & BAY.wall) : !b.crossDown[-1 - k]) return Math.max(free, BLOCK_FACTORS.sideBraced * top);
  return Math.min(free, top);
}

/** Roof capacity of a cell now (Pa): 15% less per lost neighbor (and, on purlins, for lost panels). */
export function cellCapacity(b: BlockBuilding, c: number): number {
  let f = 1;
  for (const n of b.cells[c]!.neighbors) if (b.cellState[n]! & CELL.roof) f *= BLOCK_FACTORS.neighbor;
  if (b.frames.length && b.cellState[c]! & CELL.deck) f *= BLOCK_FACTORS.neighbor;
  return b.capRoof[c]! * f;
}

/** Sway capacity of a frame now (Pa on its walls). */
export function frameCapacity(b: BlockBuilding, f: number): number {
  let k = b.anchorDown[f] ? BLOCK_FACTORS.unanchored : 1;
  if (b.bracingDown) {
    if (f > 0 && b.frameDown[f - 1]) k *= BLOCK_FACTORS.fallenNeighbor;
    if (f < b.frames.length - 1 && b.frameDown[f + 1]) k *= BLOCK_FACTORS.fallenNeighbor;
  }
  return b.capFrame[f]! * k;
}

/** Share of the wind these bays on `face` still catch: all of it when clad or hanging from a fallen
 *  frame, part of it once sheets are gone. */
export function cladShare(b: BlockBuilding, bays: readonly number[], face: number): number {
  let n = 0;
  let k = 0;
  for (const i of bays) {
    if (b.bays[i]!.face !== face) continue;
    n++;
    k += !(b.bayState[i]! & BAY.wall) || b.hanging[i] ? 1 : BLOCK_CP.strippedBay;
  }
  return n ? k / n : 0;
}

/** Sway pressure on a frame (Pa on its walls): the clad share of the windward and leeward walls,
 *  plus the bare members, by the wind across the ridge (cosine `across`). */
export function frameLoad(b: BlockBuilding, f: number, q: number, across: number): number {
  const s1 = cladShare(b, b.frames[f]!.bays, 1);
  const s3 = cladShare(b, b.frames[f]!.bays, 3);
  // The wind blows toward +Z when `across` > 0: face 3 (−Z) is windward.
  const wind = across > 0 ? s3 : s1;
  const lee = across > 0 ? s1 : s3;
  return q * Math.abs(across) * (CP.windward * wind - CP.leeward * lee + BLOCK_CP.bareFrame);
}

/** How far a framed building's story is open to the wind (0–1): the area open in it (`roomOpenings`: lost
 *  bays, broken glass and, for the top one, lost roof deck) over its façade's. */
export const openShare = (b: Pick<BlockBuilding, "width" | "depth" | "storyHeight">, area: number): number => Math.min(1, area / (2 * (b.width + b.depth) * b.storyHeight));

/** Largest share of the velocity pressure a frame can take on one side: both walls clad, and its members. */
export const SHEAR_MAX = CP.windward - CP.leeward + BLOCK_CP.bareFrame;

/**
 * A framed building's base shear along its two axes, over the side it acts on (Pa): each story's wind at
 * its own height on the façade still there, a lost bay counting for part, and on the bare frame. `q`:
 * velocity pressure per sample; `cos(sample, face)`: the wind's cosine against a face's outward normal.
 */
export function frameShear(b: BlockBuilding, q: ArrayLike<number>, cos: (sample: number, face: number) => number): [x: number, z: number] {
  const sum: [number, number] = [0, 0];
  for (let i = 0; i < b.bays.length; i++) {
    const w = b.bays[i]!;
    const c = cos(w.sample, w.face);
    const clad = b.bayState[i]! & BAY.wall ? BLOCK_CP.strippedBay : 1;
    sum[w.face % 2]! += q[w.sample]! * Math.abs(c) * w.area * (c < 0 ? CP.windward * clad + BLOCK_CP.bareFrame : -CP.leeward * clad);
  }
  const high = b.stories * b.storyHeight;
  return [sum[0] / (b.depth * high), sum[1] / (b.width * high)];
}

export const freeStanding = (q: number, cos: number): number => CP_FREESTANDING * q * Math.abs(cos);
