/**
 * A winding street (Spec 24, Slice A's two previews): one street of a suburb from after 1970, laid as lines and arcs, with everything that
 * stands along it. A preview of what generated towns will be made of; it goes when they come.
 */
import { ROAD_CLASSES, ROADS } from "../config/roads";
import { STREETS } from "../config/terrain";
import { POLES } from "../config/poles";
import { TREES } from "../config/trees";
import { createHouse } from "../core/damage/building";
import { townDoorX } from "../core/damage/layout";
import type { Building, HouseSpec, Lot } from "../core/damage/types";
import { rngFor } from "../core/structure/features";
import { curbDistance, pavedWithin } from "../core/terrain/paving";
import { alongLine, cornerOf, layLine, lineLength, roadNet } from "../core/terrain/roads";
import type { DriveLine, Point, RoadNet, Step, Stretch } from "../core/terrain/roads";
import type { GroundCover } from "../core/terrain/roughness";
import { rootPlate } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";
import { CITY, lotInHouseFrame, neighborhoodOf, randomHouseSpec, twoStorySpec } from "./city";
import type { Neighborhood } from "./city";
import { polesAlong } from "./poles";
import { createRng } from "./rng";
import { garageDoorWidth } from "./streets";
import { countryTrees, lotTrees, rowTrees } from "./trees";
import { roadVehicles } from "./vehicles";
import type { TownLayout } from "./world";

const RAD = Math.PI / 180;

/** The piece's plan (m, rad). */
export const WINDING = {
  /** The road it leaves: along z at this x, with curbs as far as the neighborhood goes, on to the haze without. */
  roadX: -165,
  built: 190,
  reach: 6000,
  /** The street: where it leaves the road, which way, and how it runs on. Curves this tight are usual on local streets (20 mph). */
  from: { x: -165, z: 55 },
  heading: 0,
  steps: [{ ahead: 62 }, { turn: -50 * RAD, radius: 60 }, { ahead: 42 }, { turn: 78 * RAD, radius: 48 }, { ahead: 62 }] satisfies Step[],
  /** A house's middle from the street's, as in the mixed town (Spec 05: 13 m behind the 15 m strip's edge). */
  setback: CITY.street / 2 + 13,
  /** At least between two houses, and up to this much more. */
  apart: 4.6,
  loose: 2.5,
  /** No wall is nearer to a curb: room for a car on every drive. */
  clear: 7.5,
  /** From the road's middle to the first house's side wall. */
  first: 17,
  /** Poles stand this far behind the curb face. */
  poleBehind: POLES.fromMiddle - STREETS.half,
} as const;

const { from: FROM, heading: HEADING, steps } = WINDING;
const STEPS: readonly Step[] = steps;
const LENGTH = lineLength(STEPS);
const END = alongLine(FROM, HEADING, STEPS, LENGTH);

/** A point `out` m to the right of the street (left: negative), s m along it. */
function beside(s: number, out: number): Point & { heading: number } {
  const p = alongLine(FROM, HEADING, STEPS, s);
  return { x: p.x - out * Math.sin(p.heading), z: p.z + out * Math.cos(p.heading), heading: p.heading };
}

type Foot = Pick<HouseSpec, "x" | "z" | "yaw" | "width" | "depth">;
const corners = (b: Foot): Point[] => {
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, k]) => {
    const [x, z] = [(i * b.width) / 2, (k * b.depth) / 2];
    return { x: b.x + x * c + z * s, z: b.z - x * s + z * c };
  });
};
/** Distance from a point to a house's walls (m, 0 inside). */
export function wallDistance(b: Foot, p: Point): number {
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const [dx, dz] = [p.x - b.x, p.z - b.z];
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.width / 2), Math.max(0, Math.abs(dx * s + dz * c) - b.depth / 2));
}
/** Clear ground between two houses (m, 0 where they touch). */
export function gapBetween(a: Foot, b: Foot): number {
  // Two rectangles touch when no side's direction has a gap between them.
  const [p, q] = [corners(a), corners(b)];
  const parted = [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2].some((h) => {
    const on = (l: Point[]) => l.map((o) => o.x * Math.cos(h) - o.z * Math.sin(h));
    const [u, v] = [on(p), on(q)];
    return Math.min(...u) > Math.max(...v) || Math.min(...v) > Math.max(...u);
  });
  return parted ? Math.min(...p.map((o) => wallDistance(b, o)), ...q.map((o) => wallDistance(a, o))) : 0;
}

export interface WindingPlan {
  net: RoadNet;
  /** The houses, and where along the street each stands: s m on, on its right (1) or left (−1); null round the circle. */
  specs: HouseSpec[];
  on: ({ s: number; side: 1 | -1 } | null)[];
}

const houseRng = (seed: number, id: number) => rngFor((Math.imul(seed ^ 0x1f83d9ab, 0x9e3779b1) + id) >>> 0);

let last: { seed: number; plan: WindingPlan } | null = null;

export function windingPlan(seed: number): WindingPlan {
  if (last?.seed === seed) return last.plan;
  const rng = createRng((seed ^ 0x5be0cd19) >>> 0);
  const specs: HouseSpec[] = [];
  const on: WindingPlan["on"] = [];
  /** The next house, not placed yet. */
  const draw = (): HouseSpec => {
    const one = randomHouseSpec(specs.length, rng);
    return rng() < CITY.twoStoryShare ? twoStorySpec(one, rng) : one;
  };
  /** The house with its middle here, its front toward (fx, fz). */
  const stand = (b: HouseSpec, p: Point, fx: number, fz: number): HouseSpec => ({ ...b, x: p.x, z: p.z, yaw: b.yaw + Math.atan2(-fx, -fz) });
  const bare = roadNet(streets.stretches, streets.corners, []);
  const fits = (b: HouseSpec, gap: number) => specs.every((o) => gapBetween(o, b) >= gap) && corners(b).every((c) => curbDistance(bare, c.x, c.z) >= WINDING.clear);
  const put = (b: HouseSpec, where: WindingPlan["on"][number]) => {
    specs.push(b);
    on.push(where);
  };
  // Round the turning circle: one straight ahead, then on either side as far round as there is room.
  const out = ROADS.circle + WINDING.setback - STREETS.half;
  const round = (b: HouseSpec, a: number) => {
    const h = END.heading + a;
    return stand(b, { x: END.x + out * Math.cos(h), z: END.z + out * Math.sin(h) }, -Math.cos(h), -Math.sin(h));
  };
  put(round(draw(), 0), null);
  for (const side of [1, -1])
    for (let a = 0.5; ; ) {
      const b = draw();
      const gap = WINDING.apart + 0.4 * WINDING.loose * rng();
      while (a < 2.6 && !fits(round(b, side * a), gap)) a += 0.005;
      if (a >= 2.6) break;
      put(round(b, side * a), null);
    }
  // Along the street, each as soon as it has room, until the circle's.
  for (const side of [1, -1] as const) {
    let s = WINDING.first;
    for (;;) {
      const b = draw();
      const gap = WINDING.apart + WINDING.loose * rng();
      if (s === WINDING.first) s += b.width / 2;
      const at = (t: number) => {
        const p = beside(t, side * WINDING.setback);
        return stand(b, p, side * Math.sin(p.heading), -side * Math.cos(p.heading));
      };
      while (s < LENGTH && !fits(at(s), gap)) s += 0.25;
      if (s >= LENGTH) break;
      put(at(s), { s, side });
    }
  }
  // Lots: half the way to the neighbors on either side, and back as far as nobody's house stands.
  specs.forEach((b, i) => {
    const turn = b.lot ? Math.asin(Math.min(1, Math.abs((b.lot.x0 + 11.5) / 34.5))) : 0;
    const others = specs.filter((o) => o !== b);
    const reach = (x0: number, x1: number, z0: number, z1: number) => others.every((o) => gapBetween({ x: b.x + ((x0 + x1) / 2) * Math.cos(b.yaw) + ((z0 + z1) / 2) * Math.sin(b.yaw), z: b.z - ((x0 + x1) / 2) * Math.sin(b.yaw) + ((z0 + z1) / 2) * Math.cos(b.yaw), yaw: b.yaw, width: x1 - x0, depth: z1 - z0 }, o) >= WINDING.apart / 2);
    const w = b.width / 2;
    const lot: { -readonly [K in keyof Lot]: Lot[K] } = { x0: -w, x1: w, z0: -13, z1: b.depth / 2 };
    while (lot.x0 > -15 && reach(lot.x0 - 0.5, lot.x1, -b.depth / 2, 16)) lot.x0 -= 0.5;
    while (lot.x1 < 15 && reach(lot.x0, lot.x1 + 0.5, -b.depth / 2, 16)) lot.x1 += 0.5;
    while (lot.z1 < 34.5 && reach(lot.x0, lot.x1, 0, lot.z1 + 1)) lot.z1 += 1;
    specs[i] = { ...b, lot: lotInHouseFrame(lot, turn) };
  });
  const plan = { net: netOf(seed, specs), specs, on };
  last = { seed, plan };
  return plan;
}

const streets = (() => {
  const { roadX: X, built: B, reach: R } = WINDING;
  const line = (z0: number, z1: number, cls: Stretch["cls"]): Stretch => ({ curve: { kind: "line", a: { x: X, z: z0 }, b: { x: X, z: z1 } }, cls });
  const road = line(-B, B, "collector");
  const street: Stretch[] = layLine(FROM, HEADING, STEPS).map((curve) => ({ curve, cls: "local" }));
  const circle: Stretch = { curve: { kind: "line", a: END, b: END }, cls: "local", half: ROADS.circle };
  const at = [
    ...([1, -1] as const).map((s) => cornerOf(road, street[0]!, STREETS.cornerRadius, beside(15, 12 * s))),
    ...([1, -1] as const).map((s) => cornerOf(circle, street[street.length - 1]!, ROADS.circleCorner, beside(LENGTH - 20, 13 * s))),
  ];
  return { stretches: [road, line(-R, -B, "highway"), line(B, R, "highway"), ...street, circle], corners: at.map((c) => c!) };
})();
const netOf = (seed: number, specs: readonly HouseSpec[]): RoadNet => roadNet(streets.stretches, streets.corners, specs.map((s) => driveOf(createHouse(s, houseRng(seed, s.id)))));

/** A house's driveway, or its front walk where it has no garage: straight out from the door. */
function driveOf(b: Building): DriveLine {
  const g = b.panels.find((p) => p.isGarage);
  const u = g ? g.u : townDoorX(b, 3);
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  return { x: b.x + u * c - (b.depth / 2) * s, z: b.z - u * s - (b.depth / 2) * c, dx: -s, dz: -c, half: g ? garageDoorWidth(g.len) / 2 + STREETS.driveMargin : STREETS.walkHalf };
}

export const windingHouses = (seed: number): Neighborhood => neighborhoodOf(windingPlan(seed).specs.map((s) => createHouse(s, houseRng(seed, s.id))));

export function windingCover(seed: number): GroundCover {
  const h = WINDING.built;
  return { base: "farmland", rects: [{ x0: -h, z0: -h, x1: h, z1: h, kind: "lawn" }], bounds: { x0: -h, z0: -h, x1: h, z1: h }, paving: windingPlan(seed).net };
}

function windingTrees(seed: number, houses: readonly Building[], net: RoadNet): TreeSpec[] {
  const out: TreeSpec[] = [];
  const free = (t: TreeSpec) =>
    !pavedWithin(net, t.x, t.z, t.dbh / 2 + TREES.partClear) &&
    houses.every((b) => wallDistance(b, t) >= rootPlate(t) + TREES.wallClear) &&
    out.every((o) => Math.hypot(o.x - t.x, o.z - t.z) >= (TREES.crownSpacing * Math.max(o.crownWidth, t.crownWidth)) / 2);
  // Along the street on both sides, as far behind the strip's edge as on the grid's streets.
  const row = CITY.street / 2 + TREES.streetSetback;
  const places = [1, -1].flatMap((side) => Array.from({ length: Math.floor((LENGTH - 26) / TREES.streetSpacing) }, (_, k) => beside(24 + (k + (side > 0 ? 0 : 0.5)) * TREES.streetSpacing, side * row)));
  for (const t of [...rowTrees(seed, places), ...lotTrees(seed, houses, [], false)]) if (free(t)) out.push(t);
  for (const t of countryTrees(seed, WINDING.built, [])) if (!pavedWithin(net, t.x, t.z, t.crownWidth / 2)) out.push(t);
  return out.map((t, id) => ({ ...t, id }));
}

/** The middle of the poles' line: up the road from the haze, round the corner and along the outside of each bend, over the street between
 *  the two. Two runs from the corner's pole. */
function poleRuns(): { corner: Point; road: (s: number) => Point; street: (s: number) => Point; length: number } {
  const off = STREETS.half + WINDING.poleBehind;
  // At the corner, as far behind the curb's arc as elsewhere behind the curb.
  const q = STREETS.cornerRadius - (STREETS.cornerRadius - WINDING.poleBehind) * Math.SQRT1_2;
  const corner = { x: WINDING.roadX + ROAD_CLASSES.collector.half + q, z: FROM.z + STREETS.half + q };
  const bend = lineLength(STEPS.slice(0, 2));
  const over = lineLength(STEPS.slice(0, 3));
  const start = corner.x - FROM.x;
  return {
    corner,
    road: (s) => ({ x: WINDING.roadX + ROAD_CLASSES.collector.half + WINDING.poleBehind, z: corner.z + s }),
    street: (d) => {
      const s = start + d;
      return beside(s, off * Math.min(1, Math.max(-1, 1 - (2 * (s - bend)) / (over - bend))));
    },
    length: LENGTH - ROADS.circle - 6 - start,
  };
}

/** The street with all that stands on it. `withTrees`: its trees too. */
export function windingTown(seed: number, withTrees = true): TownLayout {
  const { net, on } = windingPlan(seed);
  const hood = windingHouses(seed);
  const trees = withTrees ? windingTrees(seed, hood.buildings, net) : null;
  const runs = poleRuns();
  const free = (p: Point) =>
    !pavedWithin(net, p.x, p.z, POLES.paveClear) && hood.buildings.every((b) => wallDistance(b, p) > POLES.wallClear) && (trees ?? []).every((t) => Math.hypot(t.x - p.x, t.z - p.z) > t.dbh / 2 + POLES.trunkClear);
  const poles = polesAlong(seed, runs.corner, [{ at: runs.road, length: WINDING.reach - runs.corner.z }, { at: runs.street, length: runs.length }], free);
  const curb = (i: number, ds: number, in_: number): (Point & { heading: number }) | null => {
    const h = on[i];
    if (!h) return null;
    const p = beside(h.s + ds, h.side * (STREETS.half - in_));
    // (Cars stand on the right-hand side, nose the way they go.)
    return { ...p, heading: p.heading + (h.side > 0 ? 0 : Math.PI) };
  };
  return { hood, blocks: [], paving: net, trees, poles, vehicles: roadVehicles(seed, hood.buildings, net, curb) };
}
