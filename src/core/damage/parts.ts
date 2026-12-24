/**
 * A house's parts in a fixed order (Spec 08, "What a frame carries"): each has a place that holds null while it
 * stands and the record of its failure after, so that a failure can be sent once, by its number.
 */
import type { Building, FailureRecord } from "./types";

type Place = { failed: FailureRecord | null } | { cover: FailureRecord | null } | { deck: FailureRecord | null };

/** Every place a failure is kept in, in order; `f` gets its holder, the name of the field and its number. */
export function eachPart(b: Building, f: (at: Place, field: "failed" | "cover" | "deck", n: number) => void): void {
  let n = 0;
  const one = (p: { failed: FailureRecord | null } | null | undefined) => {
    if (p) f(p, "failed", n);
    n++;
  };
  const all = (l: readonly { failed: FailureRecord | null }[] | null | undefined) => {
    if (l) for (const p of l) one(p);
  };
  all(b.panels);
  all(b.siding);
  all(b.panes);
  one(b.garage);
  for (const s of b.sections) {
    f(s, "cover", n++);
    f(s, "deck", n++);
  }
  all(b.bays);
  one(b.floor);
  all(b.partitions);
  one(b.coreRoom);
  one(b.anchorage);
  one(b.sweep);
  const x = b.extras;
  if (!x) return;
  all(x.veneer);
  one(x.porch);
  one(x.chimney);
  all(x.gutters);
  one(x.condenser);
  all(x.fence);
  all(x.contents);
}

/** A failure and its place's number. */
export type PartFailure = [n: number, rec: FailureRecord];

/** The failures `sent` doesn't have yet (a flag for each place), and marks them. */
export function newFailures(b: Building, sent: Uint8Array): PartFailure[] {
  const out: PartFailure[] = [];
  eachPart(b, (at, field, n) => {
    const rec = (at as Record<string, FailureRecord | null>)[field];
    if (!rec || sent[n]) return;
    sent[n] = 1;
    out.push([n, rec]);
  });
  return out;
}

export function countParts(b: Building): number {
  let last = -1;
  eachPart(b, (_at, _field, n) => (last = n));
  return last + 1;
}

/** Put failures in their places. */
export function applyFailures(b: Building, list: readonly PartFailure[]): void {
  if (!list.length) return;
  let k = 0;
  eachPart(b, (at, field, n) => {
    if (k < list.length && list[k]![0] === n) (at as Record<string, FailureRecord | null>)[field] = list[k++]![1];
  });
}
