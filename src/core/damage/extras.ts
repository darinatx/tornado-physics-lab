/**
 * Spec 14's level 2 parts in the component model (Spec 03 v2.9): brick veneer, porch, chimney,
 * gutters, condenser and fence as components with engineering capacities from the same values
 * the detailed house's connections use, drawn from the house's own seed (HSE-14), so the
 * calibrated parts' draws are untouched. Slice D calibrates them against detailed level 2
 * houses (HSE-10).
 */
import { CP, CP_FREESTANDING, LAYOUT } from "../../config/buildings";
import { CHIMNEY, CONDENSER, CONNECTION, CONTENTS, FENCE, GUTTER, LUMBER, PORCH, REST, SHEET, STRUCT_CLASS, VENEER } from "../../config/structure";
import { houseContents, rooms, type ContentKind, type Item } from "../structure/contents";
import { FRAGILITY } from "../../config/buildings";
import { envFactor } from "../wind/windField";
import { houseFeatures, lotOf, rngFor, type HouseFeatures } from "../structure/features";
import { chimneyPlace, frontDoorX, wallFace } from "../structure/level2";
import { lowerWall } from "./layout";
import type { HouseLoads } from "./loads";
import type { Building, HouseSpec, Simple } from "./types";

const GRAVITY = 9.81;

export interface PorchPart extends Simple {
  /** House-local centre of its roof (m) and its size along the wall and out from it. */
  x: number;
  z: number;
  w: number;
  d: number;
  posts: number;
  /** Roof mass (kg). */
  mass: number;
}
/** Capacities are net pressures (Pa) on the part's loaded face; their loads are below. */
export interface ChimneyPart extends Simple {
  x: number;
  /** Capacity once the roof bay round it is gone and the whole stack stands alone (Pa). */
  capOpen: number;
  /** Roof column it passes through. */
  col: number;
  /** Courses above the roof line, and in the whole stack. */
  courses: number;
  coursesAll: number;
}
export interface FenceRun extends Simple {
  a: { x: number; z: number };
  b: { x: number; z: number };
}

/**
 * Contents (Spec 14 v1.3) in groups of one kind, by room type and anchoring: each group leaves
 * at once, as a few representative pieces. Free groups hold by friction (capacity: μ·m·g over
 * C_D·A, as a net pressure, Pa) against the house's velocity pressure times the share of the
 * exterior that's gone; anchored ones leave with their walls.
 */
export interface ContentGroup extends Simple {
  kind: ContentKind;
  /** In the small interior room (bathroom and closet). */
  core: boolean;
  anchored: boolean;
  count: number;
  /** Total mass (kg), of it the small goods the items hold (kg, Spec 14 v1.4), and one item's
   *  mean size [long, mid, thin] (m). */
  mass: number;
  goods: number;
  dims: [number, number, number];
  /** House-local floor centre of where they stand, and the half-size of the area (m). */
  x: number;
  z: number;
  hx: number;
  hz: number;
}

/** The level 2 parts a component house carries (null where it has none). */
export interface Extras {
  features: HouseFeatures;
  /** Brick veneer per wall panel (same index as `panels`). */
  veneer: Simple[] | null;
  porch: PorchPart | null;
  chimney: ChimneyPart | null;
  /** Gutter on each roof column's eaves: index col·2 (front, face 3) and col·2 + 1 (back). */
  gutters: Simple[] | null;
  condenser: (Simple & { x: number; z: number }) | null;
  fence: FenceRun[] | null;
  /** The house's contents (Spec 14 v1.3), the same inventory as the detailed house's. */
  contents: ContentGroup[];
}

const lognormal = (rng: () => number, beta: number) => {
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.exp(beta * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v));
};

/** The part's wind relative to the house's (at roof height): the open-terrain profile below it. */
export const heightFactor = (b: Pick<Building, "roofHeight">, z: number) => (envFactor(z, "open") / envFactor(b.roofHeight, "open")) ** 2;

/** Rafter positions at 0.6 m, as the detailed house spaces them. */
function rafterXs(b: Pick<HouseSpec, "width">): number[] {
  const rw = LUMBER.rafter[0];
  const xs: number[] = [];
  for (let x = -b.width / 2 + rw / 2; x <= b.width / 2 - rw / 2 + 1e-9; x += LUMBER.spacing) xs.push(x);
  return xs;
}

/** Build a component house's level 2 parts (after its Spec 03 parts: needs its panels). */
export function createExtras(b: Building): Extras {
  const f = houseFeatures(b);
  // Its own stream, apart from the feature draws (salted) and from the calibrated parts.
  const rng = rngFor(((b.drawSeed ?? b.id) ^ 0x5bd1e995) >>> 0);
  const quality = lognormal(rng, FRAGILITY.houseQuality);
  const scatter = () => quality * lognormal(rng, FRAGILITY.partScatter);
  const cls = STRUCT_CLASS[b.cls];
  const H = b.wallHeight;
  const out: Extras = { features: f, veneer: null, porch: null, chimney: null, gutters: null, condenser: null, fence: null, contents: contentGroups(b) };

  // Veneer: ties per area, outside pressure only (vented cavity).
  if (f.veneer) out.veneer = b.panels.map(() => ({ cap: (VENEER.tieN / VENEER.tieArea) * scatter(), failed: null }));

  if (f.porch) {
    const { width: w, depth: d } = f.porch;
    const nx = Math.max(2, Math.round(b.width / LAYOUT.panelTarget));
    const lo = (b.hasGarage ? -b.width / 2 + b.width / nx : -b.width / 2) + 0.5;
    const hi = b.width / 2 - 0.6;
    const x = Math.min(Math.max(frontDoorX(b), lo + w / 2), hi - w / 2);
    const posts = w > 3 ? 3 : 2;
    const run = d + 0.3;
    const area = w * run;
    const mass = area * (SHEET.thickness * SHEET.density + SHEET.shingleAreal) + Math.ceil(w / LUMBER.spacing + 1) * PORCH.rafter[0] * PORCH.rafter[1] * run * LUMBER.density;
    // Uplift splits between the ledger and the beam; the beam side holds by the weaker of its
    // rafter nails and its posts (each post by its top or its base). Once the beam side goes
    // the roof hangs off the ledger, which pries off (Spec 14), so the beam side governs.
    const rafters = Math.ceil(w / LUMBER.spacing + 1) * CONNECTION.rafterToWallN * cls.rafter;
    const strong = b.cls === "strong";
    const postBase = b.cls === "weak" ? REST.woodOnConcrete * (PORCH.post * PORCH.post * (lowerWall(b) - 0.3) * LUMBER.density + 40) * GRAVITY : strong ? PORCH.postBaseStrongN : PORCH.postBaseN;
    const perPost = Math.min(strong ? PORCH.postCapN : PORCH.postTopN, postBase);
    const beamSide = Math.min(rafters, posts * perPost);
    const cap = ((2 * beamSide + mass * GRAVITY) / area) * scatter();
    out.porch = { cap, failed: null, x, z: -(b.depth / 2 + wallFace(f) + run / 2), w, d, posts, mass };
  }

  if (f.chimney) {
    const at = chimneyPlace(b, rafterXs(b));
    if (at) {
      const [sx, sz] = CHIMNEY.size;
      const t = CHIMNEY.wall;
      const S = Math.min((sz * sx ** 3 - (sz - 2 * t) * (sx - 2 * t) ** 3) / (6 * sx), (sx * sz ** 3 - (sx - 2 * t) * (sz - 2 * t) ** 3) / (6 * sz));
      const A = sx * sz - (sx - 2 * t) * (sz - 2 * t);
      const masonry = lognormal(rng, CHIMNEY.flexBeta);
      // Wind across the stack's wider face, over the masonry above the joint (its resultant
      // at mid-height): the net pressure (q·C_D) at which the cracking moment is reached.
      const qCap = (h: number) => (((CHIMNEY.flexPa * masonry + (CHIMNEY.perM * h * GRAVITY) / A) * S) / (h / 2)) / (sz * h);
      const above = CHIMNEY.aboveRidge;
      const full = H + b.roofRise + LUMBER.rafter[1] + above;
      const nx = Math.max(2, Math.round(b.width / LAYOUT.panelTarget));
      const col = Math.min(nx - 1, Math.max(0, Math.floor(((at.x + b.width / 2) / b.width) * nx)));
      out.chimney = { cap: qCap(above), capOpen: qCap(full), failed: null, x: at.x, col, courses: Math.ceil(above / CHIMNEY.course), coursesAll: Math.ceil(full / CHIMNEY.course) };
    }
  }

  // Gutters: hangers per length against drag on the gutter's face (they go with the eave first).
  if (f.gutters) {
    const nx = Math.max(2, Math.round(b.width / LAYOUT.panelTarget));
    out.gutters = Array.from({ length: nx * 2 }, () => ({ cap: (GUTTER.hangerN / (GUTTER.hangerSpacing * GUTTER.size[1])) * scatter(), failed: null }));
  }

  if (f.condenser) {
    const [cw, ch] = CONDENSER.size;
    const hold = CONDENSER.friction * CONDENSER.mass * GRAVITY + (b.cls === "strong" ? CONDENSER.strapsN : 0);
    out.condenser = { cap: hold / (cw * ch), failed: null, x: b.width / 2 - 1.6, z: b.depth / 2 + wallFace(f) + CONDENSER.clearance + CONDENSER.pad[2] / 2 };
  }

  if (f.fence) {
    const lot = lotOf(b);
    const i = FENCE.lotInset;
    const zr = b.depth / 2 - FENCE.returnAhead;
    const corners = [
      { x: lot.x0 + i, z: zr },
      { x: lot.x0 + i, z: lot.z1 - i },
      { x: lot.x1 - i, z: lot.z1 - i },
      { x: lot.x1 - i, z: zr },
    ];
    // Each post's footing against the wind on a bay of panel, at its mid-height.
    const arm = 0.05 + (FENCE.height - 0.05) / 2;
    const capPa = FENCE.postBaseNm / arm / (FENCE.bay * (FENCE.height - 0.05));
    out.fence = [0, 1, 2].map((k) => ({ cap: capPa * scatter(), failed: null, a: corners[k]!, b: corners[k + 1]! }));
  }
  return out;
}

/** Outward net pressure on a wall panel's veneer (Pa): the face's suction, no internal part. */
export const veneerLoad = (L: HouseLoads, face: number) => -L.q * L.cpFace[face]!;

/** Net upward pressure on the porch roof (Pa): the front wall's pressure underneath, roof
 *  suction on top (an attached canopy, as the detailed house loads it). */
export const porchLoad = (L: HouseLoads) => L.q * (L.cpFace[3]! - CP.roofAverage);

/** Velocity pressure on a part at height z (Pa). */
export const qAt = (b: Building, L: HouseLoads, z: number) => L.q * heightFactor(b, z);

/** A fence run's normal, in the world. */
export function fenceNormal(b: Pick<Building, "yaw">, run: FenceRun): { x: number; z: number } {
  const dx = run.b.x - run.a.x;
  const dz = run.b.z - run.a.z;
  const len = Math.hypot(dx, dz) || 1;
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const nl = { x: -dz / len, z: dx / len };
  return { x: nl.x * c + nl.z * s, z: -nl.x * s + nl.z * c };
}

/** Net pressure on a fence run (Pa): a free-standing wall, by the wind's angle to it. */
export function fenceLoad(b: Building, L: HouseLoads, run: FenceRun, wind: { x: number; z: number }): number {
  const nw = fenceNormal(b, run);
  const wh = Math.hypot(wind.x, wind.z);
  if (wh < 1e-9) return 0;
  return qAt(b, L, FENCE.height / 2) * CP_FREESTANDING * Math.abs((wind.x * nw.x + wind.z * nw.z) / wh);
}

/** Group the house's inventory (Spec 14 v1.3): by kind, small interior room or not, anchored
 *  or not. Friction isn't scattered (as the detailed house's resting connections). */
export function contentGroups(b: Pick<Building, "id" | "drawSeed" | "width" | "depth" | "hasGarage">): ContentGroup[] {
  const items = houseContents(b);
  const all = rooms(b);
  const groups = new Map<string, Item[]>();
  for (const it of items) {
    const room = all.find((r) => r.name === it.room)!;
    const key = `${it.kind}|${room.core}|${it.anchor.type !== "free"}`;
    const list = groups.get(key);
    if (list) list.push(it);
    else groups.set(key, [it]);
  }
  return [...groups.values()].map((list) => {
    const core = all.find((r) => r.name === list[0]!.room)!.core;
    const anchored = list[0]!.anchor.type !== "free";
    const mass = list.reduce((a, x) => a + x.mass, 0);
    const goods = list.reduce((a, x) => a + (x.goods ?? 0), 0);
    // Friction over drag for the group as a whole (the wind meets each item's larger side face).
    const hold = list.reduce((a, x) => a + (x.anchor.type === "free" ? x.anchor.mu : 0) * x.mass * GRAVITY, 0);
    const drag = list.reduce((a, x) => a + CONTENTS.cd * x.size[1] * Math.max(x.size[0], x.size[2]), 0);
    const n = list.length;
    const dims = [0, 1, 2].map((k) => list.reduce((a, x) => a + [...x.size].sort((p, q) => q - p)[k]!, 0) / n) as [number, number, number];
    // Where they stand: the rooms they're in, as one area.
    const rects = [...new Set(list.map((x) => x.room))].flatMap((r) => all.find((q) => q.name === r)!.rects);
    const x0 = Math.min(...rects.map((r) => r.x0));
    const x1 = Math.max(...rects.map((r) => r.x1));
    const z0 = Math.min(...rects.map((r) => r.z0));
    const z1 = Math.max(...rects.map((r) => r.z1));
    return { kind: list[0]!.kind, core, anchored, count: n, mass, goods, dims, cap: anchored ? Infinity : hold / drag, failed: null, x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 };
  });
}

/** How much of the outside wind reaches a group (–): the exterior gone, and the doorway's flow
 *  only while the small interior room stands (Spec 14 v1.3). */
export function contentsReach(b: Pick<Building, "coreRoom">, g: Pick<ContentGroup, "core">, downShare: number): number {
  return downShare * (g.core && !b.coreRoom.failed ? CONTENTS.enclosed : 1);
}
