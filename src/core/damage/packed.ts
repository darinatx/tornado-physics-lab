/**
 * What became of a home, in a sixth of the room (Spec 24, The map that moves): the failures of its parts and what they lost, as one row of numbers.
 * A home the storm has left behind is kept so; laid open again it has the same records to the last bit.
 */
import { PARTS } from "../../config/buildings";
import type { PartFailure } from "./parts";
import type { FailureRecord, MissileInfo } from "./types";

export interface Losses {
  failed: readonly PartFailure[];
  sidingLost: number[];
  coverLost: number[];
  holes: number[];
}

export interface PackedLosses {
  /** How many winds, failures, and numbers in each of the three lists; the winds (time, mph, x, y, z); the failures (who, load, capacity); the lists. */
  row: Float64Array;
  /** The pieces that broke something, in the failures' order. */
  missiles: MissileInfo[] | null;
}

/** Who failed, in one number: its place, its wind, its part's name and index, its sign, and whether a piece did it. */
const SIZES = [2048, 4096, 64, 2048, 3, 2] as const;
const HEAD = 5;

export function packLosses({ failed, sidingLost, coverLost, holes }: Losses): PackedLosses {
  const winds: number[] = [];
  const missiles: MissileInfo[] = [];
  const who: number[] = [];
  let last: FailureRecord | null = null;
  for (const [n, r] of failed) {
    // (All failures of one look at the home have one wind.)
    if (!last || r.time !== last.time || r.mph !== last.mph || r.wind.x !== last.wind.x || r.wind.y !== last.wind.y || r.wind.z !== last.wind.z) winds.push(r.time, r.mph, r.wind.x, r.wind.y, r.wind.z);
    last = r;
    const is = [n, winds.length / 5 - 1, PARTS.indexOf(r.part), r.index + 1, r.sign + 1, r.missile ? 1 : 0];
    if (r.missile) missiles.push(r.missile);
    let v = 0;
    SIZES.forEach((size, k) => {
      if (!(Number.isInteger(is[k]) && is[k]! >= 0 && is[k]! < size)) throw new Error(`a failure that can't be packed: ${r.part} ${r.index}, ${is.join(" ")}`);
      v = v * size + is[k]!;
    });
    who.push(v, r.load, r.capacity);
  }
  return { row: Float64Array.from([winds.length / 5, failed.length, sidingLost.length, coverLost.length, holes.length, ...winds, ...who, ...sidingLost, ...coverLost, ...holes]), missiles: missiles.length ? missiles : null };
}

export function unpackLosses({ row, missiles }: PackedLosses): Losses {
  const [w, f, ...lists] = row.subarray(0, HEAD) as unknown as [number, number, number, number, number];
  const winds = Array.from({ length: w }, (_, k) => {
    const [time, mph, x, y, z] = row.subarray(HEAD + 5 * k) as unknown as [number, number, number, number, number];
    return { time, mph, wind: { x, y, z } };
  });
  let at = HEAD + 5 * w;
  let hit = 0;
  const failed: PartFailure[] = [];
  for (let i = 0; i < f; i++, at += 3) {
    const is: number[] = [];
    let v = row[at]!;
    for (let k = SIZES.length - 1; k >= 0; k--) {
      is[k] = v % SIZES[k]!;
      v = Math.floor(v / SIZES[k]!);
    }
    const { time, mph, wind } = winds[is[1]!]!;
    const rec: FailureRecord = { part: PARTS[is[2]!]!, index: is[3]! - 1, time, load: row[at + 1]!, capacity: row[at + 2]!, mph, sign: is[4]! - 1, wind };
    if (is[5]) {
      rec.cause = "debris";
      rec.missile = missiles![hit++]!;
    }
    failed.push([is[0]!, rec]);
  }
  const [sidingLost, coverLost, holes] = lists.map((n) => Array.from(row.subarray(at, (at += n)))) as [number[], number[], number[]];
  return { failed, sidingLost, coverLost, holes };
}
