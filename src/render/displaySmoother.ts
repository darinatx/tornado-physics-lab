/**
 * The tornado drawn smoothly between the sim's frames (Spec 06 v1.25, REND-26). The worker posts
 * a frame when it finishes an advance, under load every 50–100 ms while the screen draws every
 * 8–17 ms; drawn as it came, the tornado stood still for several draws and then jumped. Here it is
 * played back on a steady clock: the drawn sim time advances at every draw at the rate the sim's
 * frames arrive, a little behind the newest frame (so a late frame doesn't stop it), and the
 * state is interpolated between the frames around that time. Pure (the caller gives the time).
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
const JUMP = 1;
/** Frames kept to interpolate between. */
const KEEP = 8;
/** How far behind the newest frame the clock runs, in mean intervals between frames. */
const BEHIND = 1.5;
/** Share of the clock's distance from where it should be made up at each draw. */
const PULL = 0.1;

export function createDisplaySmoother(): DisplaySmoother {
  let lastCurr: Moment | null = null;
  const frames: Moment[] = []; // newest last, times increasing
  let clock = 0; // the sim time drawn
  let lastDraw = -1;
  let lastArrive = -1;
  let gap = 1 / 60; // mean real time between frames (s)
  let rate = 1; // sim seconds per real second

  const stateAt = (t: number): Moment => {
    let i = frames.length - 1;
    while (i > 0 && frames[i - 1]!.time >= t) i--;
    const b = frames[i]!;
    if (i === 0 || t >= b.time) return b;
    const a = frames[i - 1]!;
    const k = (t - a.time) / (b.time - a.time);
    return { tornado: interpolateTornado(a.tornado, b.tornado, k), time: t };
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
        if (!newest || exact.time < clock || exact.time - clock > JUMP) {
          // a reset, a skip, or the first frame: shown as it is
          frames.length = 0;
          frames.push(exact);
          clock = exact.time;
          lastArrive = now;
          return exact;
        }
        if (exact.time > newest.time) {
          if (lastArrive >= 0 && now > lastArrive) {
            const g = now - lastArrive;
            gap = Math.min(Math.max(0.8 * gap + 0.2 * g, 1 / 240), 0.25);
            rate = Math.min(Math.max(0.8 * rate + 0.2 * ((exact.time - newest.time) / g), 0), 20);
          }
          frames.push(exact);
          if (frames.length > KEEP) frames.shift();
        } else frames[frames.length - 1] = exact; // the same time (paused): its latest state
        lastArrive = now;
      }
      const newest = frames[frames.length - 1]!;
      // run at the sim's rate, pulled toward BEHIND intervals behind the newest frame, never past it
      // and never backwards (a quarter of the rate at least, while there is room)
      const want = newest.time - BEHIND * gap * rate;
      const step = rate * drawDt + PULL * (want - clock);
      clock = Math.min(newest.time, clock + Math.max(step, 0.25 * rate * drawDt));
      clock = Math.max(clock, frames[0]!.time);
      return stateAt(clock);
    },
  };
}
