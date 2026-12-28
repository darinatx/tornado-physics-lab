/**
 * The tornado drawn smoothly between the sim's frames (Spec 06 v1.25, REND-26). The worker posts
 * a frame when it finishes an advance, under load every 11–165 ms while the screen draws every
 * 8–17 ms; drawn as it came, the tornado stood still for several draws and then jumped. Here it is
 * played back on a steady clock: the drawn sim time advances at every draw at the sim's rate
 * (measured over the last second of frames), behind the newest frame by a little more than the
 * largest recent gap between frames, so a late frame doesn't stop it, and the state is
 * interpolated between the frames around that time. (v1.28: it ran 1.5 mean gaps behind and was
 * pulled a tenth of its error per draw, so a late frame stalled it and the pull lurched it on.)
 * Pure (the caller gives the time).
 */
import type { TornadoState } from "../core/wind/types";
import { interpolateTornado, lerp } from "./interpolate";

/** What a frame needs: its tornado and sim time (a SimSnapshot). */
export interface Moment {
  readonly tornado: TornadoState;
  readonly time: number;
}

export interface DisplaySmoother {
  /** The tornado and sim time to draw now (`now`: real time, s) for the sim's newest frame. */
  show(prev: Moment, curr: Moment, alpha: number, now: number): Moment;
}

/** A jump in sim time drawn at once rather than played through (s): a reset or a skip ahead. */
export const JUMP = 1;
/** Real time over which the sim's rate is measured (s). */
const WINDOW = 1;
/** How long the largest gap between frames is remembered (s of real time). */
const GAP_MEMORY = 3;
/** The clock runs this many of the largest recent gaps behind the newest frame. */
const LEAD = 1.25;
/** Real time over which the clock closes on that lag (s). */
const SETTLE = 0.4;
/** The most the clock's speed differs from the sim's rate while it closes (share of the rate). */
const SPEED = 0.25;
/** Real time over which the rate followed moves to the rate measured (s). */
const RATE_FOLLOW = 0.3;

interface Kept {
  readonly m: Moment;
  /** Real time it arrived (s). */
  readonly arrive: number;
}

export function createDisplaySmoother(): DisplaySmoother {
  let lastCurr: Moment | null = null;
  const frames: Kept[] = []; // newest last, times increasing
  const arrivals: number[] = []; // real times of the frames that advanced, the last GAP_MEMORY s
  let clock = 0; // the sim time drawn
  let lastDraw = -1;
  let measured = 1; // sim seconds per real second over the last WINDOW
  let rate = 1; // the rate the clock runs at, following `measured`

  const stateAt = (t: number): Moment => {
    let i = frames.length - 1;
    while (i > 0 && frames[i - 1]!.m.time >= t) i--;
    const b = frames[i]!.m;
    if (i === 0 || t >= b.time) return b;
    const a = frames[i - 1]!.m;
    const k = (t - a.time) / (b.time - a.time);
    return { tornado: interpolateTornado(a.tornado, b.tornado, k), time: t };
  };

  const gapMax = (): number => {
    let g = 1 / 240;
    for (let k = 1; k < arrivals.length; k++) g = Math.max(g, arrivals[k]! - arrivals[k - 1]!);
    return g;
  };

  return {
    show(prev, curr, alpha, now) {
      const drawDt = lastDraw < 0 ? 0 : Math.min(Math.max(now - lastDraw, 0), 0.1);
      lastDraw = now;
      if (curr !== lastCurr) {
        lastCurr = curr;
        // this step of it (REND-03)
        const exact: Moment = { tornado: interpolateTornado(prev.tornado, curr.tornado, alpha), time: lerp(prev.time, curr.time, alpha) };
        const newest = frames[frames.length - 1];
        if (!newest || exact.time < newest.m.time - 1e-9 || exact.time - newest.m.time > JUMP) {
          // a reset, a skip, or the first frame: shown as it is
          frames.length = 0;
          frames.push({ m: exact, arrive: now });
          arrivals.length = 0;
          arrivals.push(now);
          clock = exact.time;
          return exact;
        }
        if (exact.time > newest.m.time) {
          frames.push({ m: exact, arrive: now });
          arrivals.push(now);
          while (arrivals.length > 2 && arrivals[0]! < now - GAP_MEMORY) arrivals.shift();
          // the sim's rate over the frames of the last WINDOW (at least the last two)
          let k = frames.length - 2;
          while (k > 0 && frames[k - 1]!.arrive >= now - WINDOW) k--;
          const a = frames[k]!;
          if (now - a.arrive > 1e-3) measured = (exact.time - a.m.time) / (now - a.arrive);
        } else frames[frames.length - 1] = { m: exact, arrive: newest.arrive }; // the same time (paused): its latest state
      }
      const g = gapMax();
      // no new sim time for a while: paused, so the rate falls to 0 and the clock closes on the newest
      const idle = now - arrivals[arrivals.length - 1]! > Math.max(3 * g, 0.25);
      rate += ((idle ? 0 : measured) - rate) * Math.min(1, drawDt / RATE_FOLLOW);
      const newest = frames[frames.length - 1]!.m;
      if (rate > 1e-3) {
        // run at the sim's rate, a little faster or slower (at most SPEED) while closing on LEAD
        // of the largest recent gap behind the newest frame
        const want = newest.time - LEAD * g * rate;
        const behind = (want - clock) / rate; // real seconds behind where it should be
        clock += rate * drawDt * (1 + Math.min(Math.max(behind / SETTLE, -SPEED), SPEED));
      } else clock += (newest.time - clock) * Math.min(1, drawDt / SETTLE);
      clock = Math.min(clock, newest.time);
      clock = Math.max(clock, frames[0]!.m.time);
      // frames the clock has passed and the rate no longer needs
      while (frames.length > 2 && frames[1]!.m.time <= clock && frames[0]!.arrive < now - WINDOW) frames.shift();
      return stateAt(clock);
    },
  };
}
