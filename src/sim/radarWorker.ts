/// <reference lib="webworker" />
/**
 * Spec 20 (RADAR-11): the radar's scan off the main thread. It receives a snapshot of what the
 * radar reads and returns the scope's pixels (transferred).
 */
import { radarPixels } from "../core/radar/products";
import type { RadarJob, RadarResult } from "./radarClient";

self.onmessage = (e: MessageEvent<RadarJob>) => {
  const px = radarPixels(e.data.scan);
  const msg: RadarResult = { id: e.data.id, px };
  (self as unknown as Worker).postMessage(msg, [px.buffer]);
};
