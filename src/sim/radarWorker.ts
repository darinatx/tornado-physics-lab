/// <reference lib="webworker" />
/**
 * Spec 20 (RADAR-11): the radar's scan off the main thread. It receives a snapshot of what the
 * radar reads and returns the scope's pixels (transferred), and the storm's rain grid when asked.
 */
import { runRadarJob, type RadarJob } from "./radarClient";

self.onmessage = (e: MessageEvent<RadarJob>) => {
  const msg = runRadarJob(e.data);
  const g = msg.grids;
  (self as unknown as Worker).postMessage(msg, g ? [msg.px.buffer, g.rain.buffer, g.slot.buffer, g.echo.buffer] : [msg.px.buffer]);
};
