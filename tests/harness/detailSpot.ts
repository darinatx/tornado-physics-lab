/**
 * An EF4 over a detail spot in either town, for 30 s: every moving piece, stem point and house member checked at each debris step
 * against every building (Spec 10, IMP-17), and the alarm for impossible values on, the detail engine included (Spec 08, SIM-18).
 * Several at once run in processes of their own.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRESETS } from "../../src/config/presets";
import type { Piece } from "../../src/core/debris/piece";
import { stemProbes } from "../../src/core/trees/debris";
import type { DetailEngine } from "../../src/sim/detailZone";
import { createSim } from "../../src/sim/loop";
import type { Sim } from "../../src/sim/loop";
import { membersAt, PassThroughMonitor } from "../../src/sim/passThrough";
import type { Tracked, Violation } from "../../src/sim/passThrough";
import type RAPIER from "../../src/sim/rapier";
import { initRapier } from "../../src/sim/structureWorld";
import { SanityMonitor } from "./sanity";

/** A detail spot with other kinds of building beside it, and how far north of it the track runs (m; east of the center the wind blows
 *  north, west of it south, south of it east). */
export const DETAIL_SPOTS = {
  apartments: { x: -1057, z: -10, north: 0 }, // apartments 35 m south
  shops: { x: -319, z: -130, north: 100 }, // main-street buildings 30 m east, a mid-rise beside them
  homes: { x: -280, z: 985, north: -100 }, // the mobile home park 34 m west
} as const;
export type SpotName = keyof typeof DETAIL_SPOTS;

export interface SpotRun {
  spot: SpotName;
  town: "mixed" | "houses";
  seed?: number;
}

export interface SpotResult {
  run: SpotRun;
  /** Pieces that crossed something standing or ended a step in a slab, "source: kind" → pieces and piece-steps. */
  crossed: Record<string, { pieces: number; steps: number }>;
  /** Pieces over `UNDER` m below the ground, by source. */
  under: Record<string, number>;
  /** Loose bodies of the detail engine with a solid over `SUNK` m into a slab, their own house's too (IMP-31): body-steps, and the deepest. */
  sunk: { steps: number; worst: number; what: string };
  /** Steps a tree on its hinge was over 2 cm into a slab: not a house's piece, so not IMP-31's (BL-110). */
  treesIn: number;
  /** The first few, for a failure's message. */
  examples: string[];
  alarms: string[];
  /** Houses in detail, trees handed to the detail engine, positions checked, detail bodies the alarm looked at (all steps). */
  houses: number;
  trees: number;
  checked: number;
  members: number;
  /** A digest of where everything ended (the same seed gives the same run). */
  digest: string;
  simS: number;
  wallS: number;
}

/** A piece this far below the ground (m) isn't lying on it. */
export const UNDER = 0.3;
/** A solid this far into a slab (m) isn't lying on it. */
export const SUNK = 0.02;

/** How far a solid is in a slab (m): the shortest way out Rapier finds. Its answer for a thin panel on a slab's edge jumps between two ways
 *  out (0.9 and 2.3 cm) when the panel moves by a micrometer, so where it says too deep it is asked again a hair to each side. */
export function depthIn(slab: RAPIER.Collider, c: RAPIER.Collider): number {
  const t = c.translation();
  const at = (x: number, y: number, z: number) => -(slab.contactShape(c.shape, { x: t.x + x, y: t.y + y, z: t.z + z }, c.rotation(), 0)?.distance ?? 0);
  let d = at(0, 0, 0);
  for (const e of [1e-6, -1e-6, 1e-5, -1e-5, 1e-4, -1e-4]) if (d > SUNK) d = Math.min(d, at(e, 0, 0), at(0, e, 0), at(0, 0, e));
  return d;
}

/** Every loose body's solids against every slab of its world, by Rapier's own pairs and contacts: each body's deepest, if over `SUNK`. */
export function sunkInSlabs(engines: readonly DetailEngine[]): { what: string; depth: number }[] {
  const out: { what: string; depth: number }[] = [];
  for (const e of engines)
    for (const sw of e.worlds.values()) {
      const deep = new Map<number, number>();
      const slabs = [...sw.houses.flatMap((h) => (h.slabCollider ? [h.slabCollider] : [])), ...[...sw.townColliders.values()].map((c) => c[0]!)];
      for (const slab of slabs)
        sw.world.contactPairsWith(slab, (c) => {
          const b = c.parent();
          if (!b || !b.isDynamic()) return;
          const d = depthIn(slab, c);
          if (d > Math.max(SUNK, deep.get(b.handle) ?? 0)) deep.set(b.handle, d);
        });
      for (const [handle, depth] of deep) {
        const h = sw.houses.find((q) => q.groupBodies.has(handle));
        const group = h?.groupBodies.get(handle);
        out.push({ depth, what: h && group ? `${h.framing.members[group[0]!]!.kind} (${group.length} members) of #${h.building.id}` : sw.trees.has(handle) ? "tree" : "body" });
      }
    }
  return out;
}

/** Everything that moves, now: debris (a tree by points along its stem), and the detailed houses' members that have moved. */
export function movingThings(sim: Sim): Tracked[] {
  const out: Tracked[] = [];
  for (const q of sim.debris.pieces as readonly Piece[]) {
    if (q.hidden || q.resting) continue;
    const own = { source: q.tree ? (q.tree.pole !== undefined ? "pole" : "tree") : "debris", label: q.def.label, from: q.sourceId };
    if (q.tree) stemProbes(q.pos, q.q, q.tree.stemLen).forEach((pos, k) => out.push({ key: `${q.id}:${k}`, ...own, pos }));
    else out.push({ key: `${q.id}`, ...own, pos: q.pos });
  }
  for (const [i, h] of sim.detail.houses) for (const t of membersAt(i, h, sim.detail.stamps.get(i)!)) out.push(t);
  return out;
}

const said = (v: Violation) => `${v.source} "${v.label}" (${v.key}, from #${v.from ?? "?"}) ${v.kind} of #${v.house} at ${v.time.toFixed(2)} s, local (${v.at.x.toFixed(2)}, ${v.at.y.toFixed(2)}, ${v.at.z.toFixed(2)}): ${v.detail}`;

export async function detailSpot(run: SpotRun): Promise<SpotResult> {
  await initRapier();
  const spot = DETAIL_SPOTS[run.spot];
  const p = PRESETS.find((q) => q.id === "ef4-typical")!.params;
  const [rMax, speed] = [p.rMax!, p.translationSpeed!];
  const alarm = new SanityMonitor(() => sim);
  let engines: readonly DetailEngine[] = [];
  const sim: Sim = createSim(
    { town: run.town, heavy: alarm.heavy, start: { x: spot.x - 1.6 * rMax, z: spot.z - spot.north }, stormWinds: true, multiVortex: true, lofting: true, area: { x: spot.x, z: spot.z, radius: 170 } },
    run.seed ?? 1,
    { ...p, tUp: 1, tMature: 300, heading: 0 },
    (...a) => {
      const backend = alarm.detail(...a);
      engines = backend.engines;
      return backend;
    },
  );
  sim.setDetailFocus({ x: spot.x, z: spot.z });
  const t0 = performance.now();
  const monitor = new PassThroughMonitor(sim.world.buildings, sim.world.blocks);
  let houses = 0;
  const sunk = { steps: 0, worst: 0, what: "" };
  let treesIn = 0;
  while (sim.time < (3.2 * rMax) / speed) {
    sim.advance(1 / 60);
    monitor.observe(sim.time, movingThings(sim));
    alarm.step(sim);
    houses = Math.max(houses, sim.detail.houses.size);
    for (const b of sunkInSlabs(engines)) {
      if (b.what === "tree") {
        treesIn++;
        continue;
      }
      sunk.steps++;
      if (b.depth > sunk.worst) Object.assign(sunk, { worst: b.depth, what: `${b.what}, ${b.depth.toFixed(3)} m at ${sim.time.toFixed(2)} s` });
    }
  }
  const seen = new Map<string, Set<string>>();
  const crossed: SpotResult["crossed"] = {};
  const down = new Map<string, Set<string>>();
  for (const v of monitor.violations) {
    if (v.kind === "below ground") {
      if (parseFloat(v.detail) > UNDER) (down.get(v.source) ?? down.set(v.source, new Set()).get(v.source)!).add(v.key);
      continue;
    }
    const k = `${v.source}: ${v.kind}`;
    const keys = seen.get(k) ?? seen.set(k, new Set()).get(k)!;
    keys.add(v.key);
    crossed[k] = { pieces: keys.size, steps: (crossed[k]?.steps ?? 0) + 1 };
  }
  const first = new Map<string, Violation>();
  for (const v of monitor.violations) if ((v.kind !== "below ground" || parseFloat(v.detail) > UNDER) && !first.has(`${v.key} ${v.kind}`)) first.set(`${v.key} ${v.kind}`, v);
  let digest = 0;
  const mix = (x: number) => (digest = (Math.imul(digest ^ Math.round(x * 1e4), 0x01000193) + 0x9e3779b9) | 0);
  for (const t of movingThings(sim)) mix(t.pos.x), mix(t.pos.y), mix(t.pos.z);
  for (const b of sim.world.buildings) mix(b.dod);
  return {
    run,
    crossed,
    under: Object.fromEntries([...down].map(([k, s]) => [k, s.size])),
    sunk,
    treesIn,
    examples: [...first.values()].slice(0, 12).map(said),
    alarms: alarm.finish(sim),
    houses,
    trees: alarm.trees,
    checked: monitor.checked,
    members: alarm.members,
    digest: (digest >>> 0).toString(16),
    simS: sim.time,
    wallS: (performance.now() - t0) / 1000,
  };
}

/** Processes side by side at most: what one turn of the heavy queue may hold. */
const AT_ONCE = 3;

/** Several runs, `AT_ONCE` side by side, each in its own process, bundled as the app is (Spec 18 v1.2). */
export async function detailSpots(runs: readonly SpotRun[]): Promise<SpotResult[]> {
  const repo = join(import.meta.dirname, "..", "..");
  const dir = mkdtempSync(join(tmpdir(), "tornado-spot-"));
  const out = join(dir, "spot.mjs");
  execFileSync(join(repo, "node_modules", ".bin", "esbuild"), [join(repo, "tests", "harness", "detailSpotRun.ts"), "--bundle", "--platform=node", "--format=esm", "--target=es2022", `--outfile=${out}`, "--log-level=error", `--define:__APP_VERSION__="test"`]);
  const one = (r: SpotRun) =>
    new Promise<SpotResult>((done, fail) => {
      const c = spawn(process.execPath, [out, JSON.stringify(r)]);
      let text = "";
      let err = "";
      c.stdout.on("data", (d) => (text += d));
      c.stderr.on("data", (d) => (err += d));
      c.on("close", (code) => (code === 0 ? done(JSON.parse(text.trim().split("\n").pop()!) as SpotResult) : fail(new Error(err || `exit ${code}`))));
    });
  try {
    const results: SpotResult[] = [];
    const left = runs.map((_, i) => i);
    const lane = async () => {
      for (let i = left.shift(); i !== undefined; i = left.shift()) results[i] = await one(runs[i]!);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, lane));
    return results;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
