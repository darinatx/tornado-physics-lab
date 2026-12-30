/**
 * A storm over a generated town for tests (Spec 24): a small, fast tornado over the small town, so that tiles join and are left within seconds.
 * The ground is one class everywhere unless a test asks for more.
 */
import { createSim, headingDir } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import type { SimConfig, TornadoParams } from "../../src/sim/types";
import { SanityMonitor } from "./sanity";

export const SECONDS = 32;
export const STORM: Partial<TornadoParams> = { vPeak: 58, rMax: 60, translationSpeed: 25, heading: 20, tUp: 5, tMature: SECONDS, tRope: 10, terrain: "suburban", updraftMax: 32, cloudBase: 450 };

export interface Run {
  sim: Sim;
  alarms: string[];
  print: string[];
  tiles: [number, number][];
  /** Tiles there were at each second. */
  joined: number[];
}

/** Everything that a run leaves, to the last bit. */
function printOf(sim: Sim): string[] {
  const w = sim.world;
  return [
    ...w.buildings.map((b) => `home ${b.id} ${b.dod} ${b.peakMph} ${b.deficitIn} ${b.breached}`),
    ...w.blocks.map((b) => `typed ${b.id} ${b.x} ${b.z} ${b.dod} ${b.peakMph} ${b.bayState.join("")} ${b.cellState.join("")} ${b.spireDown}`),
    ...sim.debris.pieces.map((p) => `piece ${p.def.label} ${p.pos.x} ${p.pos.y} ${p.pos.z}`),
    ...sim.debris.settled.map((p) => `settled ${p.def.label} ${p.pos.x} ${p.pos.y} ${p.pos.z}`),
    `aloft ${sim.debris.aloft.length}`,
    ...(w.trees?.states ?? []).map((t, i) => `tree ${i} ${t.dod} ${t.peakWind}`),
    ...(w.poles?.states ?? []).map((p, i) => `pole ${i} ${p.dod} ${p.peak}`),
    ...(w.vehicles?.states ?? []).map((v, i) => `car ${i} ${v.pos.join(" ")} ${v.time}`),
  ];
}

export function storm(config: Partial<SimConfig> = {}, during?: (sim: Sim) => void, seconds = SECONDS, params: Partial<TornadoParams> = {}): Run {
  const alarm = new SanityMonitor(() => sim);
  const p = { ...STORM, tMature: seconds, ...params };
  // (In town from the start, its path's middle in the town's: these runs are about tiles that come and go, not about the fields before them.)
  const d = headingDir(p.heading!);
  const half = (p.translationSpeed! * (p.tUp! + p.tMature + p.tRope!)) / 2;
  const sim: Sim = createSim({ town: "small:1", heavy: alarm.heavy, lofting: true, multiVortex: true, stormWinds: true, track: "straight", start: { x: -d.x * half, z: -d.z * half }, ...config }, 7, p);
  const joined: number[] = [];
  while (sim.time < seconds) {
    if (sim.time >= joined.length) joined.push(sim.world.tiles.length);
    during?.(sim);
    sim.advance(1 / 60);
    alarm.step(sim);
  }
  return { sim, alarms: alarm.finish(sim), print: printOf(sim), tiles: sim.world.tiles.map((t) => [t.i, t.j]), joined };
}

/** The first line that differs (a whole list in a failure says nothing). */
export const firstDifference = (a: string[], b: string[]): string => {
  const k = a.findIndex((s, i) => s !== b[i]);
  return k < 0 ? (a.length === b.length ? "" : `${a.length} against ${b.length} lines`) : `${a[k]} against ${b[k]}`;
};
