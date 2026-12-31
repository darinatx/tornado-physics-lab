/**
 * Sites (Spec 24, Slice D): a piece of land with its buildings, its lot and its ways in, planned together: building, then its floor, then the
 * stalls that needs, then the land. There are several layouts of each kind, and each site draws its own sizes, sides and islands, so that no two are alike.
 */
import { BLOCK_TYPES } from "../../config/blockTypes";
import { CITY_LAND } from "../../config/towns";
import { storyOf } from "../../core/blocks/round";
import { blockToWorld } from "../../core/blocks/layout";
import type { BlockSpec } from "../../core/blocks/types";
import type { Draws } from "./draws";
import { highSchoolSite, hospitalSite, mallSite } from "./siteCampus";
import { churchSite, fireSite, hallSite, schoolSite } from "./siteCivic";
import { openCourt, ringSite, rowCourt } from "./siteCourts";
import type { Place, Site } from "./siteDraft";
import { loneSite, officeSite, plazaSite, smallFlats, walkUpSite } from "./siteOffices";
import { parkSite } from "./sitePark";
import { rearShed, sideShed, truckYard, yardSite } from "./siteSheds";
import { cornerShop, mainStreetSite, shopsSite, storeSite } from "./siteStores";

export type { LotPad, Place, Site, SiteKind } from "./siteDraft";
export { churchSite, cornerShop, fireSite, hallSite, highSchoolSite, hospitalSite, loneSite, mainStreetSite, mallSite, officeSite, openCourt, parkSite, plazaSite, rearShed, ringSite, rowCourt, schoolSite, shopsSite, sideShed, smallFlats, storeSite, truckYard, walkUpSite, yardSite };

/** One of each layout there is, with sizes of its own. */
export const LAYOUTS: Readonly<Record<string, (r: Draws, p: Place) => Site>> = {
  "large store": (r, p) => storeSite(r, p, r.int(5, 7)),
  "row of shops": (r, p) => shopsSite(r, p, r.in(48, 112)),
  "corner shop": (r, p) => cornerShop(r, p, r.in(24, 45)),
  "old main street": (r, p) => mainStreetSite(r, p, r.in(62, 100)),
  "ring court": (r, p) => ringSite(r, p, r.in(126, 178), r.in(124, 164)),
  "open court": (r, p) => openCourt(r, p, r.int(1, 3), r.in(32, 58)),
  "court in rows": (r, p) => rowCourt(r, p, r.int(1, 2), r.in(38, 45)),
  "shed, docks beside": (r, p) => sideShed(r, p, r.in(60, 110), r.in(42, 68)),
  "shed, docks behind": (r, p) => rearShed(r, p, r.in(66, 110), r.in(42, 60)),
  "small works": (r, p) => yardSite(r, p),
  "trucks' yard": (r, p) => truckYard(r, p),
  church: (r, p) => churchSite(r, p),
  school: (r, p) => schoolSite(r, p),
  "fire station": (r, p) => fireSite(r, p),
  "town hall and police": (r, p) => hallSite(r, p),
  "old main street, whole block": (r, p) => mainStreetSite(r, p, r.in(78, 124), r.of([[true, true], [true, false], [false, true]] as const)),
  "mobile home park": (r, p) => parkSite(r, p, r.in(150, 188), r.in(140, 180)),
  office: (r, p) => officeSite(r, p),
  "small shop or office on its own": (r, p) => loneSite(r, p),
  "apartments, cars behind": (r, p) => walkUpSite(r, p),
  "apartments, cars beside": (r, p) => smallFlats(r, p),
  "high school": (r, p) => highSchoolSite(r, p),
  hospital: (r, p) => hospitalSite(r, p),
  mall: (r, p) => mallSite(r, p, r.in(352, 380), r.in(340, 376)),
  "row of shops, field before it": (r, p) => plazaSite(r, p, r.int(...CITY_LAND.plaza.modules)),
};

/** Its corners, `margin` m farther out on all sides. */
export function siteCorners(s: Pick<Site, "x" | "z" | "yaw" | "w" | "d">, margin = 0): { x: number; z: number }[] {
  return ([[-1, 0], [1, 0], [1, 1], [-1, 1]] as const).map(([a, b]) => {
    const p = blockToWorld(s, a * (s.w / 2 + margin), 0, b ? s.d + margin : -margin);
    return { x: p.x, z: p.z };
  });
}

/** How far (x, z) is from its land (m, 0 on it). */
export function fromSite(s: Pick<Site, "x" | "z" | "yaw" | "w" | "d">, x: number, z: number): number {
  const [c, i] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  const [dx, dz] = [x - s.x, z - s.z];
  const [lx, lz] = [dx * c - dz * i, dx * i + dz * c];
  return Math.hypot(Math.max(0, Math.abs(lx) - s.w / 2), Math.max(0, -lz, lz - s.d));
}

type Land = Pick<Site, "x" | "z" | "yaw" | "w" | "d">;
/** Do two pieces of land come nearer each other than `gap` m? (Two rectangles are apart if they are along a side of one of them.) */
export function sitesMeet(p: Land, q: Land, gap = 0): boolean {
  const apart = (a: Land, b: Land) => {
    const [c, i] = [Math.cos(a.yaw), Math.sin(a.yaw)];
    const at = siteCorners(b).map((o) => [(o.x - a.x) * c - (o.z - a.z) * i, (o.x - a.x) * i + (o.z - a.z) * c] as const);
    const all = (f: (o: readonly [number, number]) => boolean) => at.every(f);
    return all((o) => o[0] >= a.w / 2 + gap) || all((o) => o[0] <= -a.w / 2 - gap) || all((o) => o[1] >= a.d + gap) || all((o) => o[1] <= -gap);
  };
  return !apart(p, q) && !apart(q, p);
}

/** The height of a block's roof (m), for what is drawn as a plain shape. */
export const blockHeight = (b: BlockSpec): number => (b.stories ?? 1) * storyOf(b);
