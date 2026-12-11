/**
 * The page's frame clock (Spec 21, MOB-14): real seconds to advance the sim by each frame.
 * While the page is hidden it gives nothing, and when it comes back it starts again from that
 * moment (no jump up to maxFrameDt, no catch-up burst). With a minimum interval it skips frames
 * that come sooner (the 30 fps redraw cap on touch devices); the time they cover isn't lost, it
 * goes to the next frame.
 *
 * It also measures what a drawn frame cost (for the quality governor, Spec 21 v1.3): the time
 * from it to the next animation-frame callback, drawn or skipped. The browser holds callbacks
 * back while the GPU is behind, so this is the frame's real cost, down to the display's refresh
 * interval, even under the 30 fps cap (where the drawn frames' spacing is always ~33 ms).
 */
export class FrameClock {
  private last: number | null = null;
  private hidden = false;
  private drawnAt: number | null = null;
  private cost: number | null = null;

  constructor(private minIntervalMs = 0) {}

  setMinInterval(ms: number): void {
    this.minIntervalMs = ms;
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.last = null;
    this.drawnAt = null;
  }

  /** The last drawn frame's cost (ms), once known; null until then, and once taken. */
  takeCost(): number | null {
    const c = this.cost;
    this.cost = null;
    return c;
  }

  /** Seconds to advance at time `now` (ms), or null to skip this frame. */
  tick(now: number): number | null {
    if (this.hidden) {
      this.last = null;
      this.drawnAt = null;
      return null;
    }
    if (this.drawnAt !== null) {
      this.cost = now - this.drawnAt;
      this.drawnAt = null;
    }
    if (this.last === null) {
      this.last = now;
      this.drawnAt = now;
      return 0;
    }
    // (a 60 Hz display's frames jitter by a millisecond or two around 16.7 ms)
    if (now - this.last < this.minIntervalMs - 2.5) return null;
    const dt = (now - this.last) / 1000;
    this.last = now;
    this.drawnAt = now;
    return dt;
  }
}
