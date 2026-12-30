/**
 * One tornado's way right through a town, hand-made or generated (Spec 24, TOWN-17 and TOWN-20): what went through a standing wall, roof or slab, what the alarm for
 * impossible values found, and the damage to each home against the strongest wind it had. Run as its own process (`townPasses`).
 */
import { PRESETS } from "../../src/config/presets";
import { MS_PER_MPH } from "../../src/config/units";
import { isLead } from "../../src/core/blocks/layout";
import { windAt } from "../../src/core/wind/windField";
import { createSim, headingDir } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import type { TownId } from "../../src/sim/mixedTown";
import { PassThroughMonitor } from "../../src/sim/passThrough";
import type { Violation } from "../../src/sim/passThrough";
import { StormRecorder } from "../../src/sim/stormRecord";
import { initRapier } from "../../src/sim/structureWorld";
import { isGenerated } from "../../src/sim/towns/townId";
import { wholeTown } from "../../src/sim/towns/whole";
import { onTheMove, runAll } from "./streetPass";
import { hanging, SanityMonitor } from "./sanity";

export interface TownPass {
  town: TownId;
  preset: string;
  /** Where it goes (degrees from east, to the north). */
  heading: number;
  /** The middle of its way runs this far to both sides of the town's middle (m), at full strength. */
  reach: number;
  seed: number;
  /** The middle of its way, beside the town's (m); a hand-made town's middle is (0, 0). */
  off?: { x: number; z: number };
}

export interface PassedHome {
  cls: string;
  dod: number;
  /** Strongest 10 m wind over open ground (mph), and the angle between it and the way the home faces, folded to 0 to 90 degrees. */
  peak: number;
  turn: number;
  /** That wind when it first reached DOD d (index d). */
  first: (number | null)[];
}

export interface TownResult {
  pass: TownPass;
  homes: PassedHome[];
  /** Typed buildings and those of them damaged, by type. */
  typed: Record<string, [number, number]>;
  tiles: number;
  hits: number;
  alarms: string[];
  /** Pieces, poles and vehicles that crossed something standing, and a few of them. */
  crossed: Record<string, number>;
  examples: Violation[];
  hanging: number;
  /** Most pieces flying or sliding at once; vehicles that moved. */
  pieces: number;
  moved: number;
  simS: number;
  wallS: number;
}

export async function townPass(pass: TownPass): Promise<TownResult> {
  await initRapier();
  const p = PRESETS.find((q) => q.id === pass.preset)!.params;
  const d = headingDir(pass.heading);
  const m = isGenerated(pass.town) ? wholeTown(pass.town).middle : { x: 0, z: 0 };
  const [x, z] = [m.x + (pass.off?.x ?? 0), m.z + (pass.off?.z ?? 0)];
  const alarm = new SanityMonitor(() => sim);
  const sim: Sim = createSim(
    { town: pass.town, heavy: alarm.heavy, start: { x: x - pass.reach * d.x, z: z - pass.reach * d.z }, stormWinds: true, multiVortex: true, lofting: true, track: "straight" },
    pass.seed,
    { ...p, tUp: 1, tMature: 600, heading: pass.heading },
  );
  const t0 = performance.now();
  const { buildings: B, blocks: K } = sim.world;
  const recorder = new StormRecorder(sim) as unknown as { peak10: Float64Array; homeAt: number[] };
  /** Home i's strongest 10 m wind so far (m/s). (The recorder's own list has typed buildings between the tiles' homes.) */
  const peakOf = (i: number) => recorder.peak10[recorder.homeAt[i]!] ?? 0;
  const monitor = new PassThroughMonitor(B, K);
  const homes: PassedHome[] = [];
  const seen: number[] = [];
  let version = -1;
  let pieces = 0;
  const until = (2 * pass.reach) / p.translationSpeed!;
  for (let n = 0; sim.time < until; n++) {
    sim.advance(1 / 60);
    monitor.observe(sim.time, onTheMove(sim));
    alarm.step(sim);
    pieces = Math.max(pieces, sim.debris.pieces.length);
    for (let i = homes.length; i < B.length; i++) homes.push({ cls: B[i]!.cls, dod: 0, peak: 0, turn: 0, first: new Array<number | null>(11).fill(null) });
    const s = sim.snapshot;
    if (n % 15 === 0)
      for (let i = 0; i < B.length; i++) {
        const now = peakOf(i);
        if (now <= (seen[i] ?? 0) * 1.01) continue;
        seen[i] = now;
        const b = B[i]!;
        const w = windAt({ x: b.x, y: 10, z: b.z }, s.tornado, "open");
        // (A home's front faces its own -z.)
        const along = Math.abs(w.x * Math.sin(b.yaw) + w.z * Math.cos(b.yaw)) / Math.hypot(w.x, w.z);
        homes[i]!.turn = (Math.acos(Math.min(1, along)) * 180) / Math.PI;
      }
    if (n % 4 || s.damageVersion === version) continue;
    version = s.damageVersion;
    for (let i = 0; i < B.length; i++) {
      const h = homes[i]!;
      while (h.dod < B[i]!.dod) h.first[++h.dod] = peakOf(i) / MS_PER_MPH;
    }
  }
  homes.forEach((h, i) => (h.peak = peakOf(i) / MS_PER_MPH));
  const typed: TownResult["typed"] = {};
  for (const b of K) {
    if (!isLead(b)) continue;
    const t = (typed[b.type] ??= [0, 0]);
    t[0]++;
    if (b.dod > 0) t[1]++;
  }
  const { pieces: crossed, examples } = monitor.summary(4);
  return {
    pass,
    homes: homes.filter((h) => h.peak > 0),
    typed,
    tiles: sim.world.tiles.length,
    hits: alarm.hits,
    alarms: alarm.finish(sim),
    crossed: Object.fromEntries(Object.entries(crossed).filter(([k]) => !k.endsWith("below ground"))),
    examples: examples.filter((v) => v.kind !== "below ground"),
    hanging: hanging(sim).up.length,
    pieces,
    moved: sim.world.vehicles?.states.filter((v) => v.moved > 1).length ?? 0,
    simS: sim.time,
    wallS: (performance.now() - t0) / 1000,
  };
}

/** Several passes, each in its own process, `atOnce` side by side. `stop` ends them all. */
export const townPasses = (passes: readonly TownPass[], stop?: AbortSignal, atOnce = 3): Promise<TownResult[]> => runAll<TownResult>(passes, stop, atOnce);
