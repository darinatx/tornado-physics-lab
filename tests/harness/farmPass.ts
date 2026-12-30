/** An EF4 across the farmsteads of a rural map (Spec 25, FARM-10): what went through what, what the alarm for impossible values found, and how far loose bins went. Run as its own process (`farmPasses`). */
import { PRESETS } from "../../src/config/presets";
import { TILE } from "../../src/config/towns";
import { createSim, headingDir } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import type { Violation } from "../../src/sim/passThrough";
import { initRapier } from "../../src/sim/structureWorld";
import { Farms } from "../../src/sim/towns/farms";
import type { GeneratedId } from "../../src/sim/towns/townId";
import { wholeTown } from "../../src/sim/towns/whole";
import { hanging, SanityMonitor } from "./sanity";
import { onTheMove, runAll } from "./streetPass";

export interface FarmPass {
  farms: GeneratedId;
  preset: string;
  /** Where it goes (degrees from east, to the north), the middle of its way (m, in the world) and how far it runs to both sides of that at full strength. */
  heading: number;
  x: number;
  z: number;
  reach: number;
  seed: number;
}

export interface LooseBin {
  id: number;
  type: string;
  /** How far it was at most from its pad, its greatest speed and height (m, m/s), the edges between tiles it crossed, and whether it folded up and still moves. */
  far: number;
  top: number;
  high: number;
  edges: number;
  folded: boolean;
  moving: boolean;
}

export interface FarmResult {
  pass: FarmPass;
  /** Farmsteads with a building the wind damaged or reached at 65 mph. */
  farms: number;
  typed: { type: string; dod: number; mph: number; fill?: number; unbolted?: true }[];
  bins: LooseBin[];
  tiles: number;
  hits: number;
  alarms: string[];
  crossed: Record<string, number>;
  examples: Violation[];
  hanging: number;
  missed: number;
  pieces: number;
  simS: number;
  wallS: number;
}

/** The way across a rural map, `reach` m to both sides of its middle, that has the most farmsteads within `side` m of it. */
export function farmLine(farms: GeneratedId, reach: number, side = 260): Pick<FarmPass, "x" | "z" | "heading"> & { near: number } {
  const w = wholeTown(farms);
  const at = [...new Farms(w.plan, w.tiles).places.values()].map((p) => ({ x: p.x - w.dx, z: p.z - w.dz }));
  let best = { x: 0, z: 0, heading: 0, near: -1 };
  for (const a of at)
    for (const b of at) {
      if (a === b || Math.hypot(a.x - b.x, a.z - b.z) > 2 * reach) continue;
      // (A little north of both, so that its stronger side is over them.)
      const heading = (Math.atan2(-(b.z - a.z), b.x - a.x) * 180) / Math.PI;
      const d = headingDir(heading);
      const [x, z] = [(a.x + b.x) / 2 + 100 * d.z, (a.z + b.z) / 2 - 100 * d.x];
      const near = at.filter((o) => Math.abs((o.x - x) * d.z - (o.z - z) * d.x) < side && Math.abs((o.x - x) * d.x + (o.z - z) * d.z) < reach).length;
      if (near > best.near) best = { x, z, heading, near };
    }
  return best;
}

export async function farmPass(pass: FarmPass): Promise<FarmResult> {
  await initRapier();
  const p = PRESETS.find((q) => q.id === pass.preset)!.params;
  const d = headingDir(pass.heading);
  const alarm = new SanityMonitor(() => sim);
  const sim: Sim = createSim(
    { town: pass.farms, heavy: alarm.heavy, start: { x: pass.x - pass.reach * d.x, z: pass.z - pass.reach * d.z }, stormWinds: true, multiVortex: true, lofting: true, track: "straight" },
    pass.seed,
    { ...p, tUp: 1, tMature: 900, heading: pass.heading },
  );
  const t0 = performance.now();
  const { buildings, blocks } = sim.world;
  const monitor = new PassThroughMonitor(buildings, blocks);
  const bins = new Map<number, LooseBin & { tile: string }>();
  const tileOf = (x: number, z: number) => `${Math.floor(x / TILE)} ${Math.floor(z / TILE)}`;
  const w = wholeTown(pass.farms);
  let pieces = 0;
  const until = (2 * pass.reach) / p.translationSpeed!;
  while (sim.time < until) {
    sim.advance(1 / 60);
    monitor.observe(sim.time, onTheMove(sim));
    alarm.step(sim);
    pieces = Math.max(pieces, sim.debris.pieces.length);
    for (const b of blocks) {
      if (b.rolledAt < 0) continue;
      const body = sim.debris.pieces.find((q) => q.unit === b.id && !q.hidden);
      if (!body) continue;
      const tile = tileOf(body.pos.x - w.x0, body.pos.z - w.z0);
      const o = bins.get(b.id) ?? { id: b.id, type: b.type, far: 0, top: 0, high: 0, edges: 0, folded: false, moving: false, tile };
      bins.set(b.id, o);
      if (o.tile !== tile) (o.edges++, (o.tile = tile));
      o.far = Math.max(o.far, Math.hypot(body.pos.x - b.x, body.pos.z - b.z));
      o.high = Math.max(o.high, body.pos.y);
      o.folded = b.lost.wreck > 0;
      const v = Math.hypot(body.vel.x, body.vel.y, body.vel.z);
      o.moving = !body.resting && v > 0.5;
      o.top = Math.max(o.top, v);
    }
  }
  const { pieces: crossed, examples } = monitor.summary(4);
  const reached = blocks.filter((b) => b.peakMph > 65 || b.dod > 0);
  return {
    pass,
    farms: new Set(reached.filter((b) => ["barn", "machineShed"].includes(b.type)).map((b) => Math.floor(b.id / 1000))).size,
    typed: reached.map((b) => ({ type: b.type, dod: b.dod, mph: Math.round(b.peakMph), ...(b.fill !== undefined ? { fill: b.fill } : {}), ...(b.unbolted ? { unbolted: true as const } : {}) })),
    bins: [...bins.values()].map(({ tile: _, ...o }) => o),
    tiles: sim.world.tiles.length,
    hits: alarm.hits,
    alarms: alarm.finish(sim),
    crossed: Object.fromEntries(Object.entries(crossed).filter(([k]) => !k.endsWith("below ground") && !k.endsWith("inside slab"))),
    examples: examples.filter((v) => v.kind !== "below ground" && v.kind !== "inside slab"),
    hanging: hanging(sim).up.length,
    missed: sim.world.missed,
    pieces,
    simS: sim.time,
    wallS: (performance.now() - t0) / 1000,
  };
}

/** Several passes, each in its own process, three side by side. */
export const farmPasses = (passes: readonly FarmPass[], stop?: AbortSignal): Promise<FarmResult[]> => runAll<FarmResult>(passes, stop, 3);
