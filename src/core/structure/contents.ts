/**
 * House contents (Spec 14 v1.3): what each room holds, drawn once from the house's own seed so
 * the component model, the detail zone and the lab furnish the same house (HSE-14). The list
 * here is the inventory; the detailed builder places it (level2 `addContents`), the component
 * model releases it as debris. Pure: no Three.js, no shared random stream.
 */
import { LAYOUT } from "../../config/buildings";
import { CONTENTS, DRYWALL_THICKNESS, FLOOR_PLAN, LUMBER } from "../../config/structure";
import type { HouseSpec } from "../damage/types";
import { rngFor } from "./features";

export type RoomName = "garage" | "kitchen" | "living" | "bedroom1" | "bedroom2" | "bedroom3" | "bath" | "closet" | "hall";

/** Inner floor rectangle of a room (house-local, m), or several for an L-shaped room. */
export interface Room {
  name: RoomName;
  rects: { x0: number; x1: number; z0: number; z1: number }[];
  area: number;
  /** The bathroom and its closet: the small interior room (Spec 09) shelters them. */
  core: boolean;
}

/** Contents kinds: what the member is drawn and simulated as (Spec 14). */
export type ContentKind = "cabinet" | "appliance" | "furniture" | "mattress" | "fixture" | "contentBox";

/** How an item is held while the house stands. */
export type Anchor =
  /** Resting: friction on what it stands on (μ). */
  | { type: "free"; mu: number }
  /** Screwed or strapped to the wall behind it (N); `bears`: its weight is on the floor. */
  | { type: "wall"; capacity: number; bears: boolean; label: string }
  /** Bolted to the slab (N). */
  | { type: "slab"; capacity: number; label: string };

/** Where the detailed builder puts it. */
export type Place =
  | "wall"
  | "center"
  | "nearSofa"
  | "aroundTable"
  | "onFrame"
  | "kitchenBase"
  | "kitchenUpper"
  | "box";

export interface Item {
  room: RoomName;
  kind: ContentKind;
  /** What it is (the inspector's label). */
  item: string;
  /** [along the wall it backs onto, up, out from it] (m). */
  size: [number, number, number];
  mass: number;
  anchor: Anchor;
  place: Place;
  color: number;
  /** Boxes: the most it may be stacked (1 = on the floor only). */
  stack?: number;
}

const C = CONTENTS;
/** Inner face of an exterior wall from the house's centre line (m): stud depth and drywall. */
const EXT_IN = LUMBER.stud[1] + DRYWALL_THICKNESS;
const HALF_WALL = FLOOR_PLAN.wallThickness / 2;

/** The rooms of the floor plan (Spec 09 `floorPlan`, same lines), inner faces. */
export function rooms(b: Pick<HouseSpec, "width" | "depth" | "hasGarage">): Room[] {
  const P = FLOOR_PLAN;
  const W = b.width;
  const D = b.depth;
  const nx = Math.max(2, Math.round(W / LAYOUT.panelTarget));
  const X0 = -W / 2 + EXT_IN;
  const X1 = W / 2 - EXT_IN;
  const Z0 = -D / 2 + EXT_IN;
  const Z1 = D / 2 - EXT_IN;
  const xg = -W / 2 + W / nx;
  const zg = -D / 2 + Math.min(P.garageDepth, P.garageDepthShare * D);
  const xw = -W / 2 + P.wingStartShare * W;
  const zh0 = -P.hallWidth / 2;
  const zh1 = P.hallWidth / 2;
  const xb = (xw + W / 2) / 2;
  const xp = xw + P.bathWidth;
  const zc = zh1 + P.bathDepth;
  const r = (x0: number, x1: number, z0: number, z1: number) => ({ x0, x1, z0, z1 });
  const out: Omit<Room, "area">[] = [];
  if (b.hasGarage) {
    out.push({ name: "garage", rects: [r(X0, xg - HALF_WALL, Z0, zg - HALF_WALL)], core: false });
    // Kitchen behind the garage (the garage door opens into it); living room the rest of the
    // open plan up to the wing wall.
    out.push({ name: "kitchen", rects: [r(X0, xg + HALF_WALL, zg + HALF_WALL, Z1)], core: false });
    out.push({ name: "living", rects: [r(xg + HALF_WALL, xw - HALF_WALL, Z0, Z1)], core: false });
  } else {
    // Kitchen at the back-left; the living room wraps round it (open plan, no wall between).
    out.push({ name: "kitchen", rects: [r(X0, xg, 0, Z1)], core: false });
    out.push({ name: "living", rects: [r(xg, xw - HALF_WALL, Z0, Z1), r(X0, xg, Z0, 0)], core: false });
  }
  out.push(
    { name: "bedroom3", rects: [r(xw + HALF_WALL, xb - HALF_WALL, Z0, zh0 - HALF_WALL)], core: false },
    { name: "bedroom2", rects: [r(xb + HALF_WALL, X1, Z0, zh0 - HALF_WALL)], core: false },
    { name: "hall", rects: [r(xw + HALF_WALL, X1, zh0 + HALF_WALL, zh1 - HALF_WALL)], core: false },
    { name: "bath", rects: [r(xw + HALF_WALL, xp - HALF_WALL, zh1 + HALF_WALL, zc - HALF_WALL)], core: true },
    { name: "closet", rects: [r(xw + HALF_WALL, xp - HALF_WALL, zc + HALF_WALL, Z1)], core: true },
    { name: "bedroom1", rects: [r(xp + HALF_WALL, X1, zh1 + HALF_WALL, Z1)], core: false },
  );
  return out.map((room) => ({ ...room, area: room.rects.reduce((a, q) => a + Math.max(0, q.x1 - q.x0) * Math.max(0, q.z1 - q.z0), 0) }));
}

const item = (room: RoomName, kind: ContentKind, name: string, def: { size: readonly [number, number, number]; mass: number }, anchor: Anchor, place: Place, color: number): Item => ({
  room,
  kind,
  item: name,
  // Config sizes are [w, d, h]; items carry [w, h, d].
  size: [def.size[0], def.size[2], def.size[1]],
  mass: def.mass,
  anchor,
  place,
  color,
});

/** Screws along a wall-hung run of length `len` (m): two per stud (Spec 14). */
export const wallScrews = (len: number, perStud: number = C.screwsPerStud) => Math.max(1, Math.round(len / C.studSpacing)) * perStud * C.screwN;

const free = (mu: number): Anchor => ({ type: "free", mu });

/**
 * The house's contents (Spec 14), from its draw seed: the listed items room by room, then boxes
 * of small contents up to each room's surveyed mass per floor area (Issen 1980).
 */
export function houseContents(spec: Pick<HouseSpec, "id" | "drawSeed" | "width" | "depth" | "hasGarage">): Item[] {
  // Its own stream, apart from the parts' draws (HSE-14: the parts don't change).
  const rng = rngFor(((spec.drawSeed ?? spec.id) ^ 0x2c1b3c6d) >>> 0);
  const I = C.item;
  const K = C.colors;
  const out: Item[] = [];
  const all = rooms(spec);
  const roomOf = (n: RoomName) => all.find((q) => q.name === n);
  const kitchen = roomOf("kitchen")!;
  // Kitchen: base run along the back wall (and round the corner if the wall is short), uppers
  // over it; range and dishwasher in the run, refrigerator at its end, table and chairs.
  const kr = kitchen.rects[0]!;
  const backLen = kr.x1 - kr.x0;
  const runLen = Math.min(backLen - I.refrigerator.size[0] - 2 * C.gap, 3.6);
  const slots = Math.max(0, runLen - I.range.size[0] - I.dishwasher.size[0]);
  const modules = Math.max(1, Math.ceil(slots / C.module - 1e-9));
  for (let k = 0; k < modules; k++) {
    const len = slots / modules;
    if (len < 0.3) break;
    out.push(item("kitchen", "cabinet", "Base cabinet", { size: [len, C.base.d, C.base.h], mass: C.base.perM * len }, { type: "wall", capacity: wallScrews(len), bears: true, label: "Cabinet screws" }, "kitchenBase", K.cabinet));
  }
  out.push(item("kitchen", "appliance", "Range", I.range, free(C.mu.feet), "kitchenBase", K.appliance));
  out.push(item("kitchen", "appliance", "Dishwasher", I.dishwasher, { type: "wall", capacity: 2 * C.screwN, bears: true, label: "Dishwasher screws" }, "kitchenBase", K.appliance));
  const upLen = runLen - I.range.size[0];
  const upMods = Math.max(1, Math.ceil(upLen / C.module - 1e-9));
  for (let k = 0; k < upMods; k++) {
    const len = upLen / upMods;
    if (len < 0.3) break;
    out.push(item("kitchen", "cabinet", "Upper cabinet", { size: [len, C.upper.d, C.upper.h], mass: C.upper.perM * len }, { type: "wall", capacity: wallScrews(len), bears: false, label: "Cabinet screws" }, "kitchenUpper", K.cabinet));
  }
  out.push(item("kitchen", "appliance", "Refrigerator", I.refrigerator, free(C.mu.feet), "kitchenBase", K.appliance));
  out.push(item("kitchen", "furniture", "Table", I.table, free(C.mu.wood), "center", K.wood));
  for (let k = 0; k < 4; k++) out.push(item("kitchen", "furniture", "Chair", I.chair, free(C.mu.wood), "aroundTable", K.wood));
  // Living room.
  out.push(item("living", "furniture", "Sofa", I.sofa, free(C.mu.fabric), "wall", K.fabric));
  out.push(item("living", "furniture", "Armchair", I.armchair, free(C.mu.fabric), "wall", K.fabric));
  out.push(item("living", "furniture", "TV on stand", I.tvStand, free(C.mu.wood), "wall", K.wood));
  out.push(item("living", "furniture", "Bookcase", I.bookcase, free(C.mu.wood), "wall", K.wood));
  out.push(item("living", "furniture", "Coffee table", I.coffeeTable, free(C.mu.wood), "nearSofa", K.wood));
  // Bedrooms: the primary (behind the bathroom) has the queen bed and two nightstands.
  for (const [room, queen] of [["bedroom1", true], ["bedroom2", false], ["bedroom3", false]] as const) {
    if (!roomOf(room)) continue;
    out.push(item(room, "furniture", queen ? "Queen bed frame" : "Full bed frame", queen ? I.queenFrame : I.fullFrame, free(C.mu.wood), "wall", K.wood));
    out.push(item(room, "mattress", queen ? "Queen mattress" : "Full mattress", queen ? I.queenMattress : I.fullMattress, free(C.mu.fabric), "onFrame", K.mattress));
    out.push(item(room, "furniture", "Dresser", I.dresser, free(C.mu.wood), "wall", K.wood));
    for (let k = 0; k < (queen ? 2 : 1); k++) out.push(item(room, "furniture", "Nightstand", I.nightstand, free(C.mu.wood), "wall", K.wood));
  }
  // Bathroom: the tub by its material share, toilet, vanity.
  const tr = rng();
  let acc = 0;
  const tub = C.tubs.find((t) => (acc += t.share) > tr) ?? C.tubs[C.tubs.length - 1]!;
  const tubAnchor: Anchor = { type: "wall", capacity: wallScrews(I.tub.size[0], C.tubScrewsPerStud), bears: true, label: "Tub flange screws" };
  out.push(item("bath", "fixture", "Bathtub", { size: I.tub.size, mass: tub.mass }, tubAnchor, "wall", K.porcelain));
  out.push(item("bath", "fixture", "Toilet", I.toilet, { type: "slab", capacity: C.toiletN, label: "Closet bolts" }, "wall", K.porcelain));
  out.push(item("bath", "cabinet", "Vanity", I.vanity, { type: "wall", capacity: wallScrews(I.vanity.size[0]), bears: true, label: "Vanity screws" }, "wall", K.cabinet));
  // Garage: water heater strapped to the studs, washer and dryer, shelving.
  if (roomOf("garage")) {
    out.push(item("garage", "appliance", "Water heater", I.waterHeater, { type: "wall", capacity: C.heaterStrapN, bears: true, label: "Water heater straps" }, "wall", K.metal));
    out.push(item("garage", "appliance", "Washer", I.washer, free(C.mu.feet), "wall", K.appliance));
    out.push(item("garage", "appliance", "Dryer", I.dryer, free(C.mu.feet), "wall", K.appliance));
    out.push(item("garage", "furniture", "Shelving with bins", I.shelving, free(C.mu.wood), "wall", K.metal));
  }
  // Small contents: boxes up to each room's surveyed mass (one scatter for the house), plus the
  // closets' clothes and the garage's stored boxes.
  const scale = 1 + (rng() * 2 - 1) * C.scatter;
  const target: Partial<Record<RoomName, number>> = {};
  for (const room of all) {
    const pa = room.name === "kitchen" ? C.roomPa.kitchen : room.name === "living" ? C.roomPa.living : room.name.startsWith("bedroom") ? C.roomPa.bedroom : room.name === "bath" ? C.roomPa.bath : 0;
    const listed = out.filter((x) => x.room === room.name).reduce((a, x) => a + x.mass, 0);
    target[room.name] = Math.max(0, pa * room.area * scale - listed);
  }
  target.bedroom2 = (target.bedroom2 ?? 0) + C.closet;
  target.bedroom3 = (target.bedroom3 ?? 0) + C.closet;
  target.closet = (target.closet ?? 0) + C.walkIn;
  if (roomOf("garage")) target.garage = (target.garage ?? 0) + C.garageBoxes;
  const B = C.box;
  for (const room of all) {
    let left = target[room.name] ?? 0;
    const stored = room.name === "closet" || room.name === "garage";
    while (left > B.mass[0] / 2) {
      const w = B.side[0] + rng() * (B.side[1] - B.side[0]);
      const d = B.side[0] + rng() * (B.side[1] - B.side[0]);
      const h = B.height[0] + rng() * (B.height[1] - B.height[0]);
      const mass = Math.min(left, Math.min(B.mass[1], Math.max(B.mass[0], B.density * w * d * h)));
      out.push({ room: room.name, kind: "contentBox", item: "Box of small contents", size: [w, h, d], mass, anchor: free(C.mu.cardboard), place: "box", color: K.box, stack: stored ? B.stackStored : B.stack });
      left -= mass;
    }
  }
  return out;
}

/** Contents mass of the house's living space (kg; garage left out, as Issen surveyed). */
export function livingContentsMass(items: readonly Item[]): number {
  return items.reduce((a, x) => a + (x.room === "garage" ? 0 : x.mass), 0);
}
