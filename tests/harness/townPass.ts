/**
 * One tornado's way right through a town, hand-made or generated (Spec 24, TOWN-17 and TOWN-20): what went through a standing wall, roof or slab, what the alarm for
 * impossible values found, and the damage to each home against the strongest wind it had. Run as its own process (`townPasses`).
 */
import { PRESETS } from "../../src/config/presets";
import { MS_PER_MPH } from "../../src/config/units";
import { isLead } from "../../src/core/blocks/layout";
import { slabHalf } from "../../src/core/impact/envelope";
import { windAt } from "../../src/core/wind/windField";
import { townPassSamples } from "../../src/sim/calibrationTown";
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
  /** Strongest wind at its roof as it was there, slowed by what stands round it (mph). */
  felt: number;
  stories: number;
  /** How far along the way it stands, from the middle (m). */
  along: number;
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
  /** Poles', trees' and other pieces' parts that were in a home's slab: for how many steps, and how far from its top or nearest side at most (m). */
  dips: { label: string; house: number; time: number; steps: number; deep: number }[];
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
    for (let i = homes.length; i < B.length; i++) homes.push({ cls: B[i]!.cls, dod: 0, peak: 0, turn: 0, felt: 0, stories: B[i]!.stories ?? 1, along: (B[i]!.x - x) * d.x + (B[i]!.z - z) * d.z, first: new Array<number | null>(11).fill(null) });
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
        const f = windAt({ x: b.x, y: b.roofHeight, z: b.z }, s.tornado, s.terrain);
        homes[i]!.felt = Math.max(homes[i]!.felt, Math.hypot(f.x, f.z) / MS_PER_MPH);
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
  const inSlab = new Map<string, TownResult["dips"][number]>();
  const slabs = new Map(B.map((b) => [b.id, slabHalf(b)]));
  for (const v of monitor.violations) {
    if (v.kind !== "inside slab") continue;
    const half = slabs.get(v.house)!;
    const deep = Math.min(Number.parseFloat(v.detail), half.x - Math.abs(v.at.x), half.z - Math.abs(v.at.z));
    const d = inSlab.get(v.key);
    if (d) Object.assign(d, { steps: d.steps + 1, deep: Math.max(d.deep, deep) });
    else inSlab.set(v.key, { label: v.label, house: v.house, time: v.time, steps: 1, deep });
  }
  return {
    pass,
    homes: homes.filter((h) => h.peak > 0),
    typed,
    tiles: sim.world.tiles.length,
    hits: alarm.hits,
    alarms: alarm.finish(sim),
    crossed: Object.fromEntries(Object.entries(crossed).filter(([k]) => !k.endsWith("below ground") && !k.endsWith("inside slab"))),
    examples: examples.filter((v) => v.kind !== "below ground" && v.kind !== "inside slab"),
    dips: [...inSlab.values()],
    hanging: hanging(sim).up.length,
    pieces,
    moved: sim.world.vehicles?.states.filter((v) => v.moved > 1).length ?? 0,
    simS: sim.time,
    wallS: (performance.now() - t0) / 1000,
  };
}

/** The width of its steps of wind (mph). */
const STEP = 8;

/**
 * What the calibration gives a home alone in a tornado's way, with nothing else to hit it (`townPassSamples`, Spec 03 v2.5): its mean DOD by its class, its stories
 * and its strongest 10 m wind (mph); not a number where too few met such a wind.
 */
export function isolatedDod(n = 600, seed = 77): (h: Pick<PassedHome, "cls" | "stories" | "peak">) => number {
  const means = new Map<string, number[]>();
  for (const cls of ["weak", "standard", "strong"] as const)
    for (const stories of [1, 2]) {
      const steps = Array.from({ length: 40 }, (): number[] => []);
      for (const h of townPassSamples(n, seed, cls, undefined, undefined, stories === 2 ? 2 : undefined).houses) steps[Math.floor(h.peak10Mph / STEP)]?.push(h.b.dod);
      means.set(`${cls} ${stories}`, steps.map((q) => (q.length < 4 ? NaN : q.reduce((a, b) => a + b, 0) / q.length)));
    }
  return (h) => {
    const m = means.get(`${h.cls} ${h.stories}`)!;
    const at = h.peak / STEP - 0.5;
    const k = Math.floor(at);
    return m[k]! + (m[k + 1]! - m[k]!) * (at - k);
  };
}

/** How far the homes' DOD lies above that, on average, among those that met a wind that does damage and face it within these angles (degrees). */
export function offCalibration(homes: readonly PassedHome[], alone: ReturnType<typeof isolatedDod>, from = 0, to = 90): { n: number; off: number } {
  const list = homes.filter((h) => h.peak >= 80 && h.turn >= from && h.turn <= to).map((h) => h.dod - alone(h)).filter(Number.isFinite);
  return { n: list.length, off: list.reduce((a, d) => a + d, 0) / Math.max(1, list.length) };
}

/** Several passes, each in its own process, `atOnce` side by side. `stop` ends them all. */
export const townPasses = (passes: readonly TownPass[], stop?: AbortSignal, atOnce = 3): Promise<TownResult[]> => runAll<TownResult>(passes, stop, atOnce);
