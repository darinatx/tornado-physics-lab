/**
 * A piece of country with sites along slanted roads (Spec 24, Slice D), to look at sites and lots by themselves before any town is filled with them. Number 0
 * of the small towns has one road and three sites (the tests' small case), number 0 of the rural ones a spread: every layout side by side.
 */
import { ROAD_CLASSES } from "../../config/roads";
import { LOTS, TILE, USE } from "../../config/towns";
import type { Path } from "../../core/terrain/paths";
import type { Draws } from "./draws";
import { draws } from "./draws";
import { planTown } from "./plan";
import type { TownPlan } from "./plan";
import { fromSite, LAYOUTS, ringSite, sideShed, siteCorners, storeSite } from "./sites";
import type { Place, Site } from "./sites";
import type { TilePlan } from "./tile";

/** The way the roads run (rad, from +x toward +z). */
export const EXAMPLE_WAY = (28 * Math.PI) / 180;
const FAR = 2000;

/** The spread: on each road, so far from the middle one (m), what stands on its left and on its right. */
const SPREAD: readonly { over: number; left: readonly string[]; right: readonly string[] }[] = [
  { over: -350, left: ["large store", "large store", "large store", "row of shops", "row of shops"], right: ["corner shop", "row of shops", "corner shop", "fire station", "town hall and police", "corner shop", "town hall and police", "fire station"] },
  { over: 0, left: ["church", "old main street", "old main street", "old main street", "church", "school"], right: ["school", "old main street", "old main street", "old main street", "church", "church"] },
  { over: 350, left: ["ring court", "open court", "court in rows", "ring court", "open court", "open court"], right: ["shed, docks beside", "small works", "shed, docks behind", "small works", "shed, docks behind", "shed, docks beside"] },
];

/** Where a building faces the road from its right-hand side or its left, so far along it, its front line behind the curb. */
type On = (along: number, right: boolean, id: number, lawn?: number) => Place;

const three = (r: Draws, on: On): Site[] => [storeSite(r, on(-95, true, 1), 6), ringSite(r, on(80, true, 10), 158, 142), sideShed(r, on(-60, false, 40), 92, 56)];

/** One after the other along the road, each whole in one tile. */
function row(r: Draws, names: readonly string[], on: On, right: boolean, first: number, tileOf: (q: { x: number; z: number }) => number): Site[] {
  const out: Site[] = [];
  let at = -430;
  names.forEach((name, k) => {
    // (An old main street's sidewalk begins at the curb, and its shops stand wall to wall with the next block's.)
    const old = name === "old main street";
    const paper = LAYOUTS[name]!(r, { x: 0, z: 0, yaw: 0, id: first + 40 * k });
    // (Its sizes come with its draws: the same ones again for its place.)
    const seed = Math.floor(r() * 1e6);
    for (let tries = 0; tries < 200; tries++, at += 5) {
      const s = LAYOUTS[name]!(draws(seed, 5), on(at + paper.w / 2, right, first + 40 * k, old ? 0 : LOTS.lawn));
      if (new Set(siteCorners(s, 1).map(tileOf)).size > 1) continue;
      const over = out[out.length - 1];
      if (over && siteCorners(s).some((q) => fromSite(over, q.x, q.z) < (old ? 0.5 : 8))) continue;
      out.push(s);
      at += paper.w;
      break;
    }
  });
  return out;
}

export function example(all = false): { plan: TownPlan; tiles: TilePlan; at: { x: number; z: number } } {
  const own = planTown(all ? "rural" : "small", 0);
  const plan: TownPlan = { ...own, use: own.use.map(() => USE.none) as TownPlan["use"], number: 0 };
  const main = plan.centers.find((c) => c.main) ?? plan.centers[0]!;
  // Through the middle of the tile whose corner the path's middle is nearest to.
  const mid = { x: Math.round((main.x - plan.x0) / TILE) * TILE + plan.x0 + TILE / 2, z: Math.round((main.z - plan.z0) / TILE) * TILE + plan.z0 + TILE / 2 };
  const [c, s] = [Math.cos(EXAMPLE_WAY), Math.sin(EXAMPLE_WAY)];
  const point = (along: number, over: number) => ({ x: mid.x + along * c - over * s, z: mid.z + along * s + over * c });
  const roads = all ? SPREAD.map((q) => q.over) : [0];
  /** On a road's right-hand side (looking along it) buildings look back along −over. */
  const beside = (over: number): On => (along, right, id, lawn = LOTS.lawn) => {
    const curb = ROAD_CLASSES.arterial.half + lawn;
    return { ...point(along, over + (right ? curb : -curb)), yaw: right ? -EXAMPLE_WAY : Math.PI - EXAMPLE_WAY, id };
  };
  const tileOf = (q: { x: number; z: number }) => ({ i: Math.floor((q.x - plan.x0) / TILE), j: Math.floor((q.z - plan.z0) / TILE) });
  const N = plan.n / plan.q;
  const r = draws(24, 4);
  const key = (q: { x: number; z: number }) => tileOf(q).i + tileOf(q).j * N;
  const sites = all
    ? SPREAD.flatMap((q, k) => [...row(r, q.left, beside(q.over), false, 1 + 1000 * k, key), ...row(r, q.right, beside(q.over), true, 501 + 1000 * k, key)])
    : three(r, beside(0));
  // (Built-up land where they stand: lawn, not field.)
  const near = (q: Site, k: number) => fromSite(q, plan.x0 + ((k % plan.n) + 0.5) * plan.c, plan.z0 + (Math.floor(k / plan.n) + 0.5) * plan.c) < 0.6 * plan.c;
  plan.use.forEach((_, k) => sites.some((q) => near(q, k)) && (plan.use[k] = USE.shops));
  return {
    plan,
    at: mid,
    tiles: {
      number: 0,
      x0: plan.x0,
      z0: plan.z0,
      nx: N,
      turned: false,
      ageAt: () => null,
      roadAt: () => null,
      // (The part of each road in and close round the tile.)
      paving: (i, j) => {
        const [x, z] = [plan.x0 + (i + 0.5) * TILE, plan.z0 + (j + 0.5) * TILE];
        const along = (x - mid.x) * c + (z - mid.z) * s;
        return roads.flatMap((far) => {
          const over = Math.abs((z - mid.z) * c - (x - mid.x) * s - far);
          const half = Math.sqrt(Math.max(0, (TILE * 0.75 + 40) ** 2 - over ** 2));
          const [a, b] = [Math.max(-FAR, along - half), Math.min(FAR, along + half)];
          const path: Path = [{ ...point(a, far), h: EXAMPLE_WAY, k: 0, l: b - a }];
          return b - a < 1 ? [] : [{ cls: "arterial" as const, path }];
        });
      },
      sitesOf: (i, j) => sites.filter((q) => tileOf(q).i === i && tileOf(q).j === j),
      whole: true,
    },
  };
}
