/**
 * Only what changed goes to the graphics card (Spec 06 v1.43, REND-38). A layer writes its instances into its buffers and
 * adds the slots it wrote here; `mark` then has three.js send those runs of slots instead of the whole buffers.
 */
import type { BufferAttribute } from "three";

/** Runs of changed slots with at most this many unchanged ones between them are sent as one: a call costs more than 4 kB of matrices. */
const GAP = 64;

/** three.js clears a buffer's marks when it sends its parts, but not when it makes the buffer and sends all of it: do it then too. */
function clearMarks(this: BufferAttribute): void {
  this.clearUpdateRanges();
}

/** Mark `count` slots from `first` on to be sent at the next draw, with whatever is still waiting from before. */
export function markSlots(a: BufferAttribute, first: number, count: number): void {
  if (count <= 0) return;
  a.onUpload(clearMarks);
  const [from, to] = [first * a.itemSize, (first + count) * a.itemSize];
  // (The same slots marked again and again while the layer isn't drawn: still one mark.)
  const last = a.updateRanges[a.updateRanges.length - 1];
  if (last && from <= last.start + last.count && to >= last.start) {
    const end = Math.max(to, last.start + last.count);
    last.start = Math.min(from, last.start);
    last.count = end - last.start;
  } else a.addUpdateRange(from, to - from);
  a.needsUpdate = true;
}

/** The slots written since the last `mark`. */
export class ChangedSlots {
  private runs: [from: number, to: number][] = [];

  add(first: number, count = 1): void {
    const last = this.runs[this.runs.length - 1];
    if (last && first >= last[0] && first <= last[1] + GAP) last[1] = Math.max(last[1], first + count);
    else if (count > 0) this.runs.push([first, first + count]);
  }

  /** Have these buffers (one item a slot) send them, and start afresh. */
  mark(...buffers: readonly (BufferAttribute | null | undefined)[]): void {
    if (!this.runs.length) return;
    const runs = this.runs.sort((a, b) => a[0] - b[0]);
    this.runs = [];
    let k = 0;
    for (let i = 1; i < runs.length; i++) {
      if (runs[i]![0] <= runs[k]![1] + GAP) runs[k]![1] = Math.max(runs[k]![1], runs[i]![1]);
      else runs[++k] = runs[i]!;
    }
    for (const b of buffers) if (b) for (let i = 0; i <= k; i++) markSlots(b, runs[i]![0], runs[i]![1] - runs[i]![0]);
  }
}
