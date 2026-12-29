/**
 * A piece of country with one main road across it at an angle and one site of each kind along it (Spec 24, Slice D): to look at sites and lots by
 * themselves, in the app and in the tests, before any town is filled with them. It goes by the small town's number 0.
 */
import { ROAD_CLASSES } from "../../config/roads";
import { LOTS, TILE, USE } from "../../config/towns";
import type { Path } from "../../core/terrain/paths";
import { draws } from "./draws";
import { planTown } from "./plan";
import type { TownPlan } from "./plan";
import { courtSite, fromSite, shedSite, storeSite } from "./sites";
import type { Site } from "./sites";
import type { TilePlan } from "./tile";

/** The way the road runs (rad, from +x toward +z). */
export const EXAMPLE_WAY = (28 * Math.PI) / 180;

export function example(): { plan: TownPlan; tiles: TilePlan; at: { x: number; z: number } } {
  const own = planTown("small", 0);
  const plan: TownPlan = { ...own, use: own.use.map(() => USE.none) as TownPlan["use"], number: 0 };
  const main = plan.centers.find((c) => c.main) ?? plan.centers[0]!;
  // Through the middle of the tile whose corner the path's middle is nearest to.
  const mid = { x: Math.round((main.x - plan.x0) / TILE) * TILE + plan.x0 + TILE / 2, z: Math.round((main.z - plan.z0) / TILE) * TILE + plan.z0 + TILE / 2 };
  const [c, s] = [Math.cos(EXAMPLE_WAY), Math.sin(EXAMPLE_WAY)];
  const on = (along: number, over: number) => ({ x: mid.x + along * c - over * s, z: mid.z + along * s + over * c });
  const FAR = 2000;
  const path: Path = [{ ...on(-FAR, 0), h: EXAMPLE_WAY, k: 0, l: 2 * FAR }];
  const curb = ROAD_CLASSES.arterial.half + LOTS.lawn;
  /** On the road's right-hand side (looking along it) buildings look back along −over. */
  const place = (along: number, right: boolean, id: number) => ({ ...on(along, right ? curb : -curb), yaw: right ? -EXAMPLE_WAY : Math.PI - EXAMPLE_WAY, id });
  const r = draws(24, 4);
  const sites: Site[] = [
    storeSite(r, place(-95, true, 1), 6),
    courtSite(r, place(80, true, 10), 158, 142),
    shedSite(r, place(-60, false, 40), 1, 92, 56),
  ];
  // (Built-up land where they stand: lawn, not field.)
  const near = (q: Site, k: number) => fromSite(q, plan.x0 + ((k % plan.n) + 0.5) * plan.c, plan.z0 + (Math.floor(k / plan.n) + 0.5) * plan.c) < 0.6 * plan.c;
  plan.use.forEach((_, k) => sites.some((q) => near(q, k)) && (plan.use[k] = USE.shops));
  const tileOf = (q: { x: number; z: number }) => ({ i: Math.floor((q.x - plan.x0) / TILE), j: Math.floor((q.z - plan.z0) / TILE) });
  const N = plan.n / plan.q;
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
      // (The part of the road in and close round the tile.)
      paving: (i, j) => {
        const [x, z] = [plan.x0 + (i + 0.5) * TILE, plan.z0 + (j + 0.5) * TILE];
        const along = (x - mid.x) * c + (z - mid.z) * s;
        const over = Math.abs((x - mid.x) * s - (z - mid.z) * c);
        const half = Math.sqrt(Math.max(0, (TILE * 0.75 + 40) ** 2 - over ** 2));
        const [a, b] = [Math.max(-FAR, along - half), Math.min(FAR, along + half)];
        return b - a < 1 ? [] : [{ cls: "arterial", path: [{ ...on(a, 0), h: EXAMPLE_WAY, k: 0, l: b - a }] }];
      },
      sitesOf: (i, j) => sites.filter((q) => tileOf(q).i === i && tileOf(q).j === j),
      whole: true,
    },
  };
}
