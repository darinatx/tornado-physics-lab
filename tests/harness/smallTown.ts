/** Checks of a whole small town (Spec 24, Slice D): what stands on its land that isn't for homes. */
import { ROAD_CLASSES, ROADS } from "../../src/config/roads";
import { LOTS, TILE, USE } from "../../src/config/towns";
import type { Use } from "../../src/config/towns";
import type { TownPlan } from "../../src/sim/towns/plan";
import { siteCorners, sitesMeet } from "../../src/sim/towns/sites";
import type { Site, SiteKind } from "../../src/sim/towns/sites";
import { storeLand } from "../../src/sim/towns/smallTown";
import type { Tile, TilePlan } from "../../src/sim/towns/tile";
import { roadDistance } from "../../src/core/terrain/roads";
import type { RoadClassId } from "../../src/config/roads";

export interface Placed extends Site {
  i: number;
  j: number;
}
/** Every site of a town, with its tile. */
export function placed(t: TilePlan): Placed[] {
  const out: Placed[] = [];
  for (let j = 0; j < t.nx; j++) for (let i = 0; i < t.nx; i++) out.push(...t.sitesOf!(i, j).map((s) => ({ ...s, i, j })));
  return out;
}

/** What each kind of land is for. */
const OWN: Partial<Record<Use, readonly SiteKind[]>> = {
  [USE.shops]: ["store", "shops"],
  [USE.industry]: ["shed", "yard"],
  [USE.flats]: ["court"],
  [USE.mobile]: ["park"],
  [USE.school]: ["school"],
  [USE.main]: ["main", "shops", "hall", "fire"],
};

/** The way out over the front of a site: where it is, and the way from its lot to the road. */
export const outward = (s: Site): { x: number; z: number } => ({ x: -Math.sin(s.yaw), z: -Math.cos(s.yaw) });

/** The main road a point lies on or beside, within `far` m of its middle: which one, how far from its middle and where along it. */
export function mainRoadAt(t: TilePlan, x: number, z: number, far: number): { key: string; d: number; s: number; cls: RoadClassId } | null {
  let best: { key: string; d: number; s: number; cls: RoadClassId } | null = null;
  for (const alongZ of [true, false]) {
    const [a, b] = alongZ ? [(x - t.x0) / TILE, (z - t.z0) / TILE] : [(z - t.z0) / TILE, (x - t.x0) / TILE];
    const [line, on] = [Math.round(a), Math.floor(b)];
    const cls = alongZ ? t.roadAt(true, line, on) : t.roadAt(false, on, line);
    const d = Math.abs(a - line) * TILE;
    if (cls && d <= far && (!best || d < best.d)) best = { key: `${alongZ} ${line}`, d, s: b * TILE, cls };
  }
  return best;
}

/** What is wrong with what stands in a small town, in words. */
export function townFaults(p: TownPlan, t: TilePlan, all: readonly Placed[]): string[] {
  const out: string[] = [];
  const at = (s: { x: number; z: number }) => `(${s.x.toFixed(0)}, ${s.z.toFixed(0)})`;
  // Land with a purpose has what it is for.
  const stores = storeLand(p);
  for (const k of p.cells) {
    const kinds = OWN[p.use[k] as Use];
    if (!kinds) continue;
    const c = { x: p.x0 + ((k % p.n) + 0.5) * p.c, z: p.z0 + (Math.floor(k / p.n) + 0.5) * p.c };
    const own = all.filter((s) => kinds.includes(s.kind) && siteCorners(s, -1).some((q) => Math.abs(q.x - c.x) < p.c / 2 && Math.abs(q.z - c.z) < p.c / 2));
    if (!own.length) out.push(`empty land for ${Object.entries(USE).find(([, u]) => u === p.use[k])![0]} at ${at(c)}`);
    if (stores.has(k) && !own.some((s) => s.kind === "store")) out.push(`no large store at ${at(c)}`);
  }
  // Each in its own tile, on no other's land.
  all.forEach((s, n) => {
    for (const c of siteCorners(s, -0.01)) if (Math.floor((c.x - t.x0) / TILE) !== s.i || Math.floor((c.z - t.z0) / TILE) !== s.j) out.push(`${s.kind} over its tile's edge ${at(s)}`);
    for (const o of all.slice(n + 1)) if (o.i === s.i && o.j === s.j && sitesMeet(s, o)) out.push(`${s.kind} on ${o.kind} ${at(s)}`);
  });
  const ids = all.flatMap((s) => s.blocks.map((b) => b.id));
  if (new Set(ids).size !== ids.length) out.push("two buildings of one id");
  // Its ways out: onto the pavement near by; from works, courts and parks straight onto a main road.
  for (const s of all) {
    for (const w of s.ways) {
      const main = mainRoadAt(t, w.x + 9 * w.dx, w.z + 9 * w.dz, 20);
      if (!main && ["shed", "yard", "court", "park", "store", "school"].includes(s.kind)) out.push(`${s.kind} with no way onto a main road ${at(s)}`);
    }
  }
  // A park's lanes keep off the main roads round it.
  for (const s of all.filter((q) => q.kind === "park"))
    for (const q of s.pads.filter((o) => o.kind === "asphalt" && Math.abs(o.half - LOTS.park.lane / 2) < 0.01))
      for (const l of [0, q.length]) {
        const m = mainRoadAt(t, q.x + l * q.dx, q.z + l * q.dz, LOTS.park.clear - LOTS.park.lane / 2 - 0.1);
        if (m) out.push(`a park's lane ${m.d.toFixed(0)} m from a main road ${at(s)}`);
      }
  return out;
}

/** Ways in that end before they reach a street's pavement, of a tile's sites. */
export function shortWays(tile: Tile): string[] {
  return tile.sites.flatMap((s) =>
    s.ways.flatMap((w) => {
      for (let l = 0; l <= ROADS.driveMost; l += 0.5) if (roadDistance(tile.net, w.x + l * w.dx, w.z + l * w.dz) <= 0) return [];
      return [`${s.kind} at (${s.x.toFixed(0)}, ${s.z.toFixed(0)})`];
    }),
  );
}

/** How far each way out onto a main road is from the next one of another site there; those along main street aside, where the old blocks are no longer than that. */
export function waysApart(t: TilePlan, all: readonly Placed[]): number[] {
  const by = new Map<string, { s: number; n: number; side: number }[]>();
  all.forEach((s, n) => {
    if (s.kind === "main") return;
    const f = outward(s);
    for (const w of s.ways) {
      const m = w.dx * f.x + w.dz * f.z > 0.9 ? mainRoadAt(t, w.x + 9 * w.dx, w.z + 9 * w.dz, 20) : null;
      if (m && m.cls !== "main") by.set(m.key, [...(by.get(m.key) ?? []), { s: m.key.startsWith("true") ? w.z : w.x, n, side: Math.sign(f.x + 2 * f.z) }]);
    }
  });
  return [...by.values()].flatMap((l) => l.map((o) => Math.min(...l.filter((q) => q.n !== o.n && q.side === o.side).map((q) => Math.abs(q.s - o.s)))));
}

/** The blocks of old shops along a town's main street, the nearest to the middle first: how much of each is shop front, and how far its shops stand from the road's curb. */
export function mainStreetOf(p: TownPlan, t: TilePlan, all: readonly Placed[]): { site: Placed; far: number; front: number; curb: number; side: string }[] {
  const mid = p.centers.find((c) => c.main)!;
  return all
    .filter((s) => s.kind === "main")
    .map((s) => {
      const n = outward(s);
      const road = mainRoadAt(t, s.x, s.z, 40)!;
      return { site: s, far: Math.hypot(s.x - mid.x, s.z - mid.z), front: s.blocks.reduce((a, b) => a + b.width, 0) / s.w, curb: road.d - ROAD_CLASSES.main.half, side: `${n.x.toFixed(0)} ${n.z.toFixed(0)}` };
    })
    .sort((a, b) => a.far - b.far);
}
