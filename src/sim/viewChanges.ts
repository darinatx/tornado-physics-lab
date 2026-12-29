/** Which trees, poles or vehicles changed since the view last took them (Spec 06, REND-38 and REND-40): its layer draws those anew, and looks up
 *  the bodies among them without going through a whole town's. */
export class ViewChanges {
  private readonly ids = new Set<number>();
  /** The stand's version when they were last taken. */
  private takenAt = -1;

  get size(): number {
    return this.ids.size;
  }

  add(i: number): void {
    this.ids.add(i);
  }

  take(version: number): number[] {
    const out = [...this.ids];
    this.ids.clear();
    this.takenAt = version;
    return out;
  }

  /** All that changed after this version (and maybe more), or null: some of them have been taken since. */
  since(version: number): Iterable<number> | null {
    return this.takenAt <= version ? this.ids : null;
  }
}
