/**
 * Component house damage model (Spec 03 v2): fragility-sampled component capacities,
 * permanent failures, cascades, DOD from what's missing, survey EF estimate.
 */
import {
  CPI,
  APC_TAU,
  BASE_CAPACITY,
  BAY_NEIGHBOR_FACTOR,
  CORNER_BRACING_FACTOR,
  CP,
  CP_FREESTANDING,
  DEAD_LOAD,
  PANEL_NEIGHBOR_FACTOR,
  CLASS_FACTORS,
  CLASS_LABEL,
  DI2_DODS,
  FRAGILITY,
  LAYOUT,
  PART_LABEL,
  PART_UNIT,
  ROOF_BRACING_FACTOR,
  TWO_STORY,
} from "../../config/buildings";
import type { CalibratedPart, ConstructionClass, Part } from "../../config/buildings";
import { MS_PER_MPH } from "../../config/units";
import { AIR_DENSITY } from "../../config/atmosphere";
import type { Vec3 } from "../math/vec";
import { efRating, mphToMs } from "../wind/efScale";
import type { EFRating } from "../wind/efScale";
import { layoutPanels, lowerFrom, panelCenter, upperPanels } from "./layout";
import { bayLoad, computeHouseLoads, coverLoad, deckLoad, deficitAfter, cpThrough, faceNormal, internalCp, openingsOf, sidingLoad, updateApc, velocityPressure, wallSigned } from "./loads";
import type { Building, FailureRecord, HouseSpec, MissileInfo, Simple } from "./types";
import { applyImpacts, holeArea } from "../impact/impact";
import type { Recorder } from "../impact/impact";
import { contentsReach, createExtras, fenceLoad, fenceNormal, heightFactor, porchLoad, qAt, veneerLoad } from "./extras";
import { CHIMNEY, CONDENSER, FENCE } from "../../config/structure";
import { newSlide } from "./slide";

/** Standard normal via Box–Muller from a seeded uniform RNG. */
function normal(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-12);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function lognormal(rng: () => number, beta: number): number {
  return Math.exp(beta * normal(rng));
}

export function createHouse(spec: HouseSpec, rng: () => number, base: Record<CalibratedPart, number> = BASE_CAPACITY): Building {
  const { panels, sections, nx, ne } = layoutPanels(spec, rng);
  const quality = lognormal(rng, FRAGILITY.houseQuality);
  const factors = CLASS_FACTORS[spec.cls];
  const storied = spec.stories === 2 ? TWO_STORY.factors : null;
  const cap = (p: CalibratedPart) =>
    base[p] * (factors[p] ?? 1) * (storied?.[p] ?? 1) * quality * lognormal(rng, p === "roofCover" ? FRAGILITY.coverScatter : FRAGILITY.partScatter);
  const simple = (p: CalibratedPart): Simple => ({ cap: cap(p), failed: null });

  for (const p of panels) p.cap = cap("wallPanel") * (p.ground ? TWO_STORY.groundWall : 1);
  const panes = panels.flatMap((p, i) => (p.hasWindow ? [{ panel: i, cap: cap("window"), failed: null }] : []));
  const gi = panels.findIndex((p) => p.isGarage);
  const garage = gi >= 0 ? { panel: gi, cap: cap("garage"), failed: null } : null;
  const siding = panels.map(() => simple("siding"));
  for (const s of sections) {
    s.coverCap = cap("roofCover");
    s.deckCap = cap("roofDeck");
  }
  const bays = Array.from({ length: nx }, () => simple("roofBay"));
  // Rafters bear on the top plate of the front and back walls; the end bays also on their
  // gable end wall. The top plate can bridge one missing panel but not two in a row.
  // (The upper story's, in a two-story home: its panels come first.)
  const at = (face: number, col: number) => panels.findIndex((p) => p.face === face && p.col === col);
  const endWall = (face: number) => panels.flatMap((p, i) => (p.face === face && !p.ground ? [i] : []));
  const bayWalls = Array.from({ length: nx }, (_, col) => ({
    eave: [1, 3].map((face) => ({
      under: at(face, col),
      neighbors: [at(face, col - 1), at(face, col + 1)].filter((i) => i >= 0),
    })),
    gable: col === 0 ? endWall(2) : col === nx - 1 ? endWall(0) : [],
  }));
  const partitions = Array.from({ length: LAYOUT.partitions }, () => simple("partition"));

  // Corners: the last panel of face f meets the first panel of face (f + 1) mod 4, story by story.
  const cornerPartner = panels.map(() => -1);
  for (let k = 0; k < 4 * (spec.stories ?? 1); k++) {
    const f = k % 4;
    const mine = panels.flatMap((p, i) => (p.face === f && !p.ground === k < 4 ? [i] : []));
    const next = panels.flatMap((p, i) => (p.face === (f + 1) % 4 && !p.ground === k < 4 ? [i] : []));
    const a = mine[mine.length - 1]!;
    const b2 = next[0]!;
    cornerPartner[a] = b2;
    cornerPartner[b2] = a;
  }

  const house: Building = {
    ...spec,
    roofHeight: spec.wallHeight + spec.roofRise / 2,
    nx,
    ne,
    panels,
    panes,
    garage,
    siding,
    sections,
    bays,
    bayWalls,
    cornerPartner,
    ...(spec.stories === 2 ? { floor: { failed: null } } : {}),
    partitions,
    coreRoom: simple("coreRoom"),
    anchorage: simple("anchorage"),
    sweep: simple("sweep"),
    deficitIn: 0,
    peakMph: 0,
    dod: 0,
    shift: null,
    slide: null,
    moving: null,
    rev: 0,
    normals: [0, 1, 2, 3].map((k) => faceNormal(spec.yaw, k)),
    breached: false,
    minCap: 0,
    impacts: [],
    sidingLost: panels.map(() => 0),
    coverLost: sections.map(() => 0),
    holes: [0, 0, 0, 0, 0],
    impactPa: panels.map(() => 0),
    garageImpactPa: 0,
    impactBy: panels.map(() => null),
  };
  // Spec 14's level 2 parts, from the house's own seed (HSE-14).
  house.extras = createExtras(house);
  // A veneer house has no vinyl siding: its cladding is the veneer.
  if (house.extras.veneer) for (const sd of house.siding) sd.cap = Infinity;
  return house;
}

/** Smallest capacity among intact components, allowing for the worst cascade weakening. */
export function minIntactCap(b: Building): number {
  let m = Infinity;
  const take = (c: number) => {
    if (c < m) m = c;
  };
  b.siding.forEach((s, i) => !s.failed && !b.panels[i]!.failed && take(s.cap));
  b.sections.forEach((s) => {
    if (b.bays[s.col]!.failed || s.deck) return;
    if (!s.cover) take(s.coverCap);
    take(s.deckCap + DEAD_LOAD.deck);
  });
  b.bays.forEach((s) => !s.failed && take((s.cap + DEAD_LOAD.roof) * BAY_NEIGHBOR_FACTOR * BAY_NEIGHBOR_FACTOR));
  b.panes.forEach((s) => !s.failed && take(s.cap));
  if (b.garage && !b.garage.failed) take(b.garage.cap);
  b.panels.forEach((s) => !s.failed && take(s.cap * PANEL_NEIGHBOR_FACTOR * PANEL_NEIGHBOR_FACTOR));
  b.partitions.forEach((s) => !s.failed && take(s.cap));
  if (!b.coreRoom.failed) take(b.coreRoom.cap);
  if (!b.anchorage.failed) take(b.anchorage.cap);
  if (!b.sweep.failed) take(b.sweep.cap);
  take(extrasMinCap(b));
  return m;
}

/** The weakest intact extra (veneer, porch, chimney, gutters, condenser, fence, free contents);
 *  Infinity with none. */
function extrasMinCap(b: Building): number {
  let m = Infinity;
  const take = (c: number) => {
    if (c < m) m = c;
  };
  const x = b.extras;
  if (x) {
    x.veneer?.forEach((s, i) => !s.failed && !b.panels[i]!.failed && take(s.cap));
    if (x.porch && !x.porch.failed) take(x.porch.cap);
    if (x.chimney && !x.chimney.failed) take(Math.min(x.chimney.cap, x.chimney.capOpen));
    x.gutters?.forEach((s) => !s.failed && take(s.cap));
    if (x.condenser && !x.condenser.failed) take(x.condenser.cap);
    x.fence?.forEach((s) => !s.failed && take(s.cap));
    // Contents feel the wind only through the exterior that's gone (Spec 14 v1.3).
    const down = lowerDownShare(b);
    if (down > 0)
      for (const g of x.contents) {
        const reach = contentsReach(b, g, down);
        if (!g.failed && !g.anchored) take(g.cap / reach);
      }
  }
  return m;
}

/** Largest net-load coefficient any component can see (|C_p| + |C_pi| bounds, free-standing). */
const MAX_LOAD_COEFF = 2.6;

/**
 * Spec 03 v2.11: the calm screen by part class. For each class, the weakest intact part (per wall
 * face where the load depends on the face): wall panels and roof bays at the capacity the full
 * check gives them now (bracing, corner, fallen neighbors: the state at an evaluation's start,
 * which changes only when something fails), the other factors at their least, and the lateral
 * parts only where the full check reaches them. Rebuilt with `minCap` (after any failure); kept
 * beside the house, not on it, so nothing more is sent.
 */
interface ClassCaps {
  siding: number[];
  pane: number[];
  panel: number[];
  garage: number;
  coverEdge: number;
  coverField: number;
  deckEdge: number;
  deckField: number;
  bay: number;
  /** min over the lateral parts the check reaches of capacity ÷ its share of L.lateral */
  lateral: number;
  /** Extras loaded as q × a fixed factor (chimney, gutters, condenser, free contents):
   *  the least q that could fail one (Pa). */
  extrasQ: number;
  /** Fence runs still up: the q that fails one the wind meets square on (Pa), and its normal (v2.18). A run along the wind
   *  outlasts any wind that has taken the others. */
  fence: { q: number; x: number; z: number }[];
  /** Veneer per face (load −q·C_p) and the porch (q·(C_p,front − C_p,roof)). */
  veneer: number[];
  porch: number;
  /** A part that fails outright once what holds it is gone (veneer on a fallen panel, a gutter
   *  on a fallen bay, a porch with its wall down, anchored contents with their walls gone): the
   *  full check runs. */
  structural: boolean;
  /** An open house: standing panels feel the free-standing wall load. */
  open: boolean;
  /** A generated town's home: its openings, so that its inside pressure is known with its parts put away (v2.23). */
  openings: number[] | null;
}
/** The inside pressure coefficient with these on the faces, by the openings kept with a home or, a hand-made house, by its parts. */
const insideCp = (b: Building, c: ClassCaps, cpFace: readonly number[]): number => (b.breached && c.openings ? cpThrough(c.openings, cpFace) : internalCp(b, cpFace));
const CLASS_CAPS = new WeakMap<Building, ClassCaps>();
/** This house's parts are put away for good (Spec 24): what was worked out from them goes too. */
export const forgetCaps = (b: Building): void => void CLASS_CAPS.delete(b);
/** Work out what the calm screens need of a house, once, while its parts are at hand (Spec 24). */
export function keepCaps(b: Building): void {
  if (b.minCap === 0) b.minCap = minIntactCap(b);
  if (!CLASS_CAPS.has(b)) CLASS_CAPS.set(b, classCaps(b));
}

/** Panels down round the rooms on the slab (on one story: all the house's). */
function lowerDown(b: Building): number {
  let n = 0;
  for (let i = lowerFrom(b); i < b.panels.length; i++) if (b.panels[i]!.failed) n++;
  return n;
}
/** …as a share of that story's panels: how open those rooms are. */
const lowerDownShare = (b: Building): number => lowerDown(b) / (b.panels.length - lowerFrom(b));

/**
 * The wall standing to load the anchorage, as shares of one story's (Spec 03 v2: the lateral load
 * × the share of the walls standing). Two stories add up, the upper one by its lower walls
 * (Spec 22).
 */
export function anchoredWall(b: Building): number {
  const n = upperPanels(b);
  if (!b.floor) return 1 - countFailed(b.panels) / n;
  const low = lowerDown(b);
  const up = countFailed(b.panels) - low;
  return 1 - low / n + ((b.wallHeight - TWO_STORY.storyHeight) / TWO_STORY.storyHeight) * (1 - up / n);
}

function classCaps(b: Building): ClassCaps {
  const inf = () => [Infinity, Infinity, Infinity, Infinity];
  const c: ClassCaps = { siding: inf(), pane: inf(), panel: inf(), garage: Infinity, coverEdge: Infinity, coverField: Infinity, deckEdge: Infinity, deckField: Infinity, bay: Infinity, lateral: Infinity, extrasQ: Infinity, fence: [], veneer: inf(), porch: Infinity, structural: false, open: false, openings: null };
  const P = b.panels;
  if (b.open !== undefined) c.openings = openingsOf(b);
  extrasCaps(b, c);
  b.siding.forEach((s, k) => {
    const f = P[k]!.face;
    if (!s.failed && !P[k]!.failed && s.cap < c.siding[f]!) c.siding[f] = s.cap;
  });
  for (const pane of b.panes) {
    const panel = P[pane.panel]!;
    if (!pane.failed && !panel.failed && pane.cap < c.pane[panel.face]!) c.pane[panel.face] = pane.cap;
  }
  if (b.garage && !b.garage.failed && !P[b.garage.panel]!.failed) c.garage = b.garage.cap;
  // wall panels and bays: the full check's own capacities (its first pass)
  P.forEach((p, i) => {
    if (p.failed) return;
    const braced = p.ground ? !b.floor!.failed : !b.bays[p.col]!.failed;
    const prev = P[i - 1];
    const next = P[i + 1];
    const fallen = (prev?.face === p.face && prev.failed ? 1 : 0) + (next?.face === p.face && next.failed ? 1 : 0);
    const partner = b.cornerPartner[i]!;
    const corner = partner >= 0 && !P[partner]!.failed ? CORNER_BRACING_FACTOR : 1;
    const capEff = p.cap * (braced ? ROOF_BRACING_FACTOR : 1) * corner * Math.pow(PANEL_NEIGHBOR_FACTOR, fallen);
    if (capEff < c.panel[p.face]!) c.panel[p.face] = capEff;
  });
  for (const s of b.sections) {
    if (b.bays[s.col]!.failed || s.deck) continue;
    if (s.edge) c.deckEdge = Math.min(c.deckEdge, s.deckCap);
    else c.deckField = Math.min(c.deckField, s.deckCap);
    if (!s.cover) {
      if (s.edge) c.coverEdge = Math.min(c.coverEdge, s.coverCap);
      else c.coverField = Math.min(c.coverField, s.coverCap);
    }
  }
  b.bays.forEach((bay, i) => {
    if (bay.failed) return;
    const neighbors = (b.bays[i - 1]?.failed ? 1 : 0) + (b.bays[i + 1]?.failed ? 1 : 0);
    c.bay = Math.min(c.bay, bay.cap * Math.pow(BAY_NEIGHBOR_FACTOR, neighbors));
  });
  const down = lowerDown(b);
  const n = P.length - lowerFrom(b);
  if (down >= n / 2) for (const pt of b.partitions) if (!pt.failed) c.lateral = Math.min(c.lateral, pt.cap);
  if (!b.coreRoom.failed && down >= n * 0.75) c.lateral = Math.min(c.lateral, b.coreRoom.cap);
  const standingFrac = 1 - down / n;
  if (!b.anchorage.failed && standingFrac >= 0.5) c.lateral = Math.min(c.lateral, b.anchorage.cap / anchoredWall(b));
  if (!b.sweep.failed && down === n && countFailed(b.partitions) === b.partitions.length && b.coreRoom.failed) c.lateral = Math.min(c.lateral, b.sweep.cap);
  // (A two-story home's stories open apart: its upper panels once their own story is, the ground
  // ones with the floor above them.)
  if (b.floor) {
    const up = countFailed(P) - down;
    c.open = !!b.floor.failed || (up < n && (up >= n / 2 || b.bays.every((x) => !!x.failed)));
  } else c.open = down >= n / 2 || b.bays.every((x) => !!x.failed);
  return c;
}

/** The extras' share of the class screen (updateExtras' checks, bounded). */
function extrasCaps(b: Building, c: ClassCaps): void {
  const x = b.extras;
  if (!x) return;
  const q = (cap: number, k: number) => {
    if (k > 0) c.extrasQ = Math.min(c.extrasQ, cap / k);
  };
  x.veneer?.forEach((v, k) => {
    if (v.failed) return;
    const panel = b.panels[k]!;
    if (panel.failed) c.structural = true;
    else c.veneer[panel.face] = Math.min(c.veneer[panel.face]!, v.cap);
  });
  const p = x.porch;
  if (p && !p.failed) {
    if (b.panels.some((w) => w.face === 3 && w.failed && (!b.floor || w.ground) && Math.abs(panelCenterX(b, w) - p.x) < (w.len + p.w) / 2)) c.structural = true;
    c.porch = p.cap;
  }
  const ch = x.chimney;
  if (ch && !ch.failed) q(b.bays[ch.col]?.failed ? ch.capOpen : ch.cap, CHIMNEY.cd);
  x.gutters?.forEach((g, k) => {
    if (g.failed) return;
    if (b.bays[k >> 1]!.failed) c.structural = true;
    q(g.cap, heightFactor(b, b.wallHeight) * 1.2);
  });
  const u = x.condenser;
  if (u && !u.failed) q(u.cap, heightFactor(b, CONDENSER.size[1] / 2) * CONDENSER.cd);
  x.fence?.forEach((r) => !r.failed && c.fence.push({ q: r.cap / (heightFactor(b, FENCE.height / 2) * CP_FREESTANDING), ...fenceNormal(b, r) }));
  const down = lowerDown(b);
  if (down > 0) {
    const share = lowerDownShare(b);
    const wallsGone = down >= (b.panels.length - lowerFrom(b)) * 0.75 && countFailed(b.partitions) === b.partitions.length;
    for (const g of x.contents) {
      if (g.failed) continue;
      if (g.anchored) {
        if (g.core ? !!b.coreRoom.failed : wallsGone) c.structural = true;
      } else q(g.cap, contentsReach(b, g, share));
    }
  }
}

/** For tests (DMG-17): `classes` false evaluates every house the global bound doesn't pass in full. */
export const CALM_SCREEN = { classes: true };

/** Below this fraction of a capacity a load is surely under it (rounding in the full check). */
const SCREEN_MARGIN = 1 - 1e-9;
const CPF = [0, 0, 0, 0];
const COSF = [0, 0, 0, 0];
const COS45_SCREEN = Math.SQRT1_2;

/**
 * Spec 03 v2.11: no part can fail at this wind and pressure change: every class's largest load,
 * from this evaluation's actual face pressures and internal pressure, is under its weakest intact
 * part. The same comparisons as the full check's first pass, bounded per class, so a house it
 * passes is one the full check would leave unchanged.
 */
export function calmByClass(b: Building, wind: Vec3, pApc: number): boolean {
  if (!CALM_SCREEN.classes) return false;
  let c = CLASS_CAPS.get(b);
  if (!c) CLASS_CAPS.set(b, (c = classCaps(b)));
  if (c.structural) return false;
  const q = velocityPressure(wind);
  if (q > c.extrasQ * SCREEN_MARGIN) return false;
  // the face pressure coefficients as computeHouseLoads finds them (faceCp)
  const mag = Math.hypot(wind.x, wind.z);
  for (const r of c.fence) if (q * Math.abs(wind.x * r.x + wind.z * r.z) > r.q * mag * SCREEN_MARGIN) return false;
  for (let f = 0; f < 4; f++) {
    if (mag < 1e-9) {
      CPF[f] = 0;
      COSF[f] = 0;
      continue;
    }
    const nv = b.normals[f]!;
    const cos = -(wind.x * nv.x + wind.z * nv.z) / mag;
    COSF[f] = cos;
    CPF[f] = cos >= COS45_SCREEN - 1e-12 ? CP.windward : cos <= -COS45_SCREEN + 1e-12 ? CP.leeward : CP.side;
  }
  const cpi = insideCp(b, c, CPF);
  const M = SCREEN_MARGIN;
  // lateral parts (partitions, core room, anchorage, sweep)
  if (mag > 1e-9 && q * (CP.windward - CP.leeward) > c.lateral * M) return false;
  // roof: bays, decks, covers
  if (q * (-CP.roofAverage + cpi) + pApc - DEAD_LOAD.roof > c.bay * M) return false;
  if (q * (-CP.deckEdge + cpi) + pApc - DEAD_LOAD.deck > c.deckEdge * M) return false;
  if (q * (-CP.deckField + cpi) + pApc - DEAD_LOAD.deck > c.deckField * M) return false;
  if (q * (-CP.coverEdge + cpi) + pApc > c.coverEdge * M) return false;
  if (q * (-CP.coverField + cpi) + pApc > c.coverField * M) return false;
  // walls, face by face: siding (suction), panes, the garage door (face 3), panels (an open
  // house's free-standing load by the wind's angle to the face)
  const open = c.open && mag > 1e-9;
  for (let f = 0; f < 4; f++) {
    if (q * (-CPF[f]! + cpi) + pApc > c.siding[f]! * M) return false;
    const w = Math.abs(q * (CPF[f]! - cpi) - pApc);
    if (w > c.pane[f]! * M) return false;
    if (Math.max(w, open ? q * CP_FREESTANDING * Math.abs(COSF[f]!) : 0) > c.panel[f]! * M) return false;
  }
  if (Math.abs(q * (CPF[3]! - cpi) - pApc) > c.garage * M) return false;
  // extras on the walls and the porch
  for (let f = 0; f < 4; f++) if (-q * CPF[f]! > c.veneer[f]! * M) return false;
  if (q * (CPF[3]! - CP.roofAverage) > c.porch * M) return false;
  return true;
}

/** The top plate can't bridge two missing panels in a row, and a gable can't stand on half a wall. */
/** The velocity pressure (Pa) at which the first class of a house could fail with these pressure coefficients on its faces, this internal one and at
 *  most `apc` Pa between inside and outside: `calmByClass`' comparisons turned round, but for what depends on the wind's angle to one plane. */
function classLimit(c: ClassCaps, cpf: readonly number[], hi: number, lo: number, apc: number): number {
  let q = Math.min(
    c.extrasQ,
    c.lateral / (CP.windward - CP.leeward),
    c.porch / Math.max(cpf[3]! - CP.roofAverage, 1e-9),
    (c.bay + DEAD_LOAD.roof - apc) / (hi - CP.roofAverage),
    (c.deckEdge + DEAD_LOAD.deck - apc) / (hi - CP.deckEdge),
    (c.deckField + DEAD_LOAD.deck - apc) / (hi - CP.deckField),
    (c.coverEdge - apc) / (hi - CP.coverEdge),
    (c.coverField - apc) / (hi - CP.coverField),
  );
  for (let f = 0; f < 4; f++) {
    const cp = cpf[f]!;
    const out = hi - cp;
    // (Pushed in by the wind, it can still come off by the pressure alone.)
    q = Math.min(q, out > 0 ? (c.siding[f]! - apc) / out : c.siding[f]! >= apc ? Infinity : 0);
    q = Math.min(q, (Math.min(c.pane[f]!, c.panel[f]!, f === 3 ? c.garage : Infinity) - apc) / Math.max(cp - lo, out));
    if (cp < 0) q = Math.min(q, c.veneer[f]! / -cp);
  }
  return q;
}
const WORST = [0, 0, 0, 0];

/**
 * How much the wind (m/s) may change, whatever way it turns, before anything of this house could fail with at most `apc` Pa between inside and outside
 * (Spec 03 v2.18). 0 or less: something could now. The larger of two bounds: with each face's coefficient at its worst over all directions, and with
 * the coefficients of now, as far as the wind can change without a face going from windward to side or leeward.
 */
export function quietRise(b: Building, wind: Vec3, apc: number): number {
  let c = CLASS_CAPS.get(b);
  if (!c) CLASS_CAPS.set(b, (c = classCaps(b)));
  if (c.structural) return 0;
  const speed = Math.hypot(wind.x, wind.y, wind.z);
  const level = Math.hypot(wind.x, wind.z);
  const room = (q: number) => (q > 0 ? Math.sqrt((2 * q * SCREEN_MARGIN) / AIR_DENSITY) - speed : 0);
  // How far the wind is from the nearest line between two of a face's coefficients, 45° off its normals (m/s)
  const n = b.normals[0]!;
  const along = Math.abs(wind.x * n.x + wind.z * n.z);
  const across = Math.sqrt(Math.max(level * level - along * along, 0));
  const turn = Math.abs(along - across) * COS45_SCREEN * SCREEN_MARGIN;
  let rise = 0;
  if (turn > 0.1) {
    for (let f = 0; f < 4; f++) {
      const nv = b.normals[f]!;
      const cos = -(wind.x * nv.x + wind.z * nv.z) / level;
      CPF[f] = cos >= COS45_SCREEN ? CP.windward : cos <= -COS45_SCREEN ? CP.leeward : CP.side;
    }
    const cpi = insideCp(b, c, CPF);
    rise = Math.min(turn, room(classLimit(c, CPF, cpi, cpi, apc)));
  }
  if (rise < speed) {
    // (Windward for what the wind pushes in, side for what it sucks out: two looks at the same classes.)
    const hi = b.breached ? CPI.dominantOpeningFactor * CP.windward : CPI.enclosed;
    const lo = b.breached ? CPI.dominantOpeningFactor * CP.roofAverage : CPI.enclosed;
    const q = Math.min(classLimit(c, WORST.fill(CP.side), hi, lo, apc), classLimit(c, WORST.fill(CP.windward), hi, lo, apc));
    rise = Math.max(rise, room(q));
  }
  // A plane that stands free (a fence run, a wall of an open house): ½ρ·|w|²·|w·n|/|w_h| is at most ½ρ·((|w_h| + δ)·(|w·n| + δ) + w_y²)
  const free = (q: number, x: number, z: number) => {
    const at = Math.abs(wind.x * x + wind.z * z);
    const most = (2 * q * SCREEN_MARGIN) / AIR_DENSITY - wind.y ** 2;
    rise = Math.min(rise, most > level * at ? (Math.sqrt((level - at) ** 2 + 4 * most) - level - at) / 2 : 0);
  };
  for (const r of c.fence) free(r.q, r.x, r.z);
  if (c.open) for (let f = 0; f < 4; f++) if (c.panel[f]! < Infinity) free(c.panel[f]! / CP_FREESTANDING, b.normals[f]!.x, b.normals[f]!.z);
  return rise;
}

/** Bring a house's inside pressure over the `steps` damage steps of `dt` s it wasn't looked at (Spec 03 v2.18), as the outside's went evenly to `to`. */
export function ventHouse(b: Building, from: number, to: number, steps: number, dt: number): void {
  b.deficitIn = deficitAfter(b.deficitIn, from, to, steps, dt, b.breached ? APC_TAU.breached : APC_TAU.sealed);
}

export function bayUnsupported(b: Building, col: number): boolean {
  const w = b.bayWalls[col]!;
  const panels = b.panels;
  // (Plain loops: this runs for every bay of every breached house each evaluation.)
  for (const e of w.eave) {
    if (!panels[e.under]!.failed) continue;
    for (const i of e.neighbors) if (panels[i]!.failed) return true;
  }
  if (w.gable.length) {
    let n = 0;
    for (const i of w.gable) if (panels[i]!.failed) n++;
    if (n >= w.gable.length / 2) return true;
  }
  return false;
}

const countFailed = (list: readonly { failed: FailureRecord | null }[]) => list.reduce((a, c) => a + (c.failed ? 1 : 0), 0);

/** Degree of damage from what's missing (Spec 03 v2 table, DMG-11). */
export function degreeOfDamage(b: Building): number {
  if (b.sweep.failed) return 10;
  const nS = b.sections.length;
  // Shingles torn off by debris count by area (Spec 10).
  let coverLost = 0;
  let coverDamaged = false;
  b.sections.forEach((s, i) => {
    if (s.cover || s.deck || b.bays[s.col]!.failed) {
      coverLost++;
      coverDamaged = true;
    } else if (b.coverLost[i]! > 0) {
      coverLost += b.coverLost[i]! / s.area;
      coverDamaged = true;
    }
  });
  const deckLost = b.sections.some((s) => s.deck);
  const bayFrac = countFailed(b.bays) / b.bays.length;
  const panelFrac = countFailed(b.panels) / b.panels.length;
  const partsDown = countFailed(b.partitions);
  let dod = 0;
  if (b.siding.some((s) => s.failed) || b.sidingLost.some((a) => a > 0)) dod = 1;
  // Spec 14's parts by the DI 2 table: veneer as siding (1), gutters (2), chimney and porch (4).
  const x = b.extras;
  if (x?.veneer?.some((s) => s.failed)) dod = Math.max(dod, 1);
  if (coverDamaged || x?.gutters?.some((s) => s.failed)) dod = 2;
  if (b.panes.some((p) => p.failed)) dod = 3;
  if (coverLost / nS >= 0.2 || deckLost || b.garage?.failed || x?.porch?.failed || x?.chimney?.failed) dod = 4;
  if (b.anchorage.failed) dod = 5;
  if (bayFrac >= 1 / 3 - 1e-9) dod = 6;
  if (panelFrac >= 0.5) dod = 7;
  if (panelFrac >= 0.75 && partsDown === b.partitions.length) dod = 8;
  // (Once the small interior room is down too, the stubs left are DI 2's "all walls collapsed".)
  if (panelFrac >= 0.75 && partsDown === b.partitions.length && b.coreRoom.failed) dod = 9;
  return dod;
}

/** Records a failure in house `b` during one evaluation (every record of the evaluation shares
 *  one copy of its wind). */
function recorder(b: Building, wind: Vec3, time: number, mph: number, onFail?: (rec: FailureRecord) => void): Recorder {
  const w = { x: wind.x, y: wind.y, z: wind.z };
  return (part, index, load, capacity, sign = 0, debris) => {
    const rec: FailureRecord = { part, index, time, load, capacity, mph, sign, wind: w };
    if (debris) {
      rec.cause = "debris";
      rec.missile = debris;
    }
    if (part === "window" || part === "garage" || part === "wallPanel" || part === "roofDeck" || part === "roofBay") b.breached = true;
    onFail?.(rec);
    return rec;
  };
}
/** For an evaluation with no impacts queued: applyImpacts records nothing then. */
const NO_RECORD: Recorder = () => {
  throw new Error("no failure can be recorded here");
};

/**
 * The same evaluation without a look at the parts of a home that has them put away, by what is kept beside them (Spec 24): true if nothing of it can fail at this wind and
 * pressure, with its peak wind and inside pressure brought on as `updateBuilding` would; false, and nothing has changed, if its parts must be asked.
 * (No roof bay of it hangs unsupported: it is put away only after a look at which nothing came down.)
 */
export function calmFromCaps(b: Building, wind: Vec3, deficitOut: number, dt: number): boolean {
  if (b.impacts.length || b.minCap === 0 || !CLASS_CAPS.has(b)) return false;
  const inside = b.deficitIn;
  const pApc = updateApc(b, deficitOut, dt);
  if (velocityPressure(wind) * MAX_LOAD_COEFF + Math.abs(pApc) >= b.minCap && !calmByClass(b, wind, pApc)) {
    b.deficitIn = inside;
    return false;
  }
  b.peakMph = Math.max(b.peakMph, Math.hypot(wind.x, wind.y, wind.z) / MS_PER_MPH);
  return true;
}

/**
 * Advance one damage evaluation. `wind` is the ground-relative wind at roof height (m/s),
 * `deficitOut` the tornado's pressure deficit at the house (Pa). Returns true if anything failed.
 */
export function updateBuilding(
  b: Building,
  wind: Vec3,
  deficitOut: number,
  dt: number,
  time: number,
  onFail?: (rec: FailureRecord) => void,
): boolean {
  if (b.sweep.failed) return false;
  const mph = Math.hypot(wind.x, wind.y, wind.z) / MS_PER_MPH;
  if (mph > b.peakMph) b.peakMph = mph;
  const pApc = updateApc(b, deficitOut, dt);
  // Calm for this house: nothing intact can fail at this wind and pressure change.
  if (b.minCap === 0) b.minCap = minIntactCap(b);
  // Debris impacts queued since the last evaluation go first (Spec 10), calm or not. (The
  // recorder is made only when something can fail: most evaluations are calm and have none.)
  const hadImpacts = b.impacts.length > 0;
  let record = hadImpacts ? recorder(b, wind, time, mph, onFail) : null;
  const holes = hadImpacts ? holeArea(b) : 0;
  const impactFailed = applyImpacts(b, record ?? NO_RECORD);
  // (A hole is an opening without any part having failed.)
  if (hadImpacts && holeArea(b) !== holes) CLASS_CAPS.delete(b);
  // Gravity doesn't wait for wind: an unsupported roof bay still has to come down.
  const calm = velocityPressure(wind) * MAX_LOAD_COEFF + Math.abs(pApc) < b.minCap;
  // (v2.11: when the global bound isn't met, the bound by part class often is)
  if (!hadImpacts && (calm || calmByClass(b, wind, pApc)) && !(b.breached && b.bays.some((bay, i) => !bay.failed && bayUnsupported(b, i)))) return false;
  record ??= recorder(b, wind, time, mph, onFail);

  // Structural support (bracing, neighbors, open house) is judged from the state at the start
  // of this evaluation: load redistribution and toppling take time. Pressure effects (new
  // openings changing C_pi) still cascade within the evaluation.
  const bayDown0 = b.bays.map((x) => !!x.failed);
  const panelDown0 = b.panels.map((x) => !!x.failed);
  const nUp = upperPanels(b);
  let upDown0 = 0;
  for (let i = 0; i < nUp; i++) if (panelDown0[i]) upDown0++;
  const open0 = upDown0 >= nUp / 2 || bayDown0.every(Boolean);
  // A two-story home's ground walls lean on the upper floor as the upper ones do on the roof
  // (Spec 22), and stand free without it.
  const floorDown0 = !!b.floor?.failed;
  let changed = impactFailed;
  for (let pass = 0; pass < 8; pass++) {
    const L = computeHouseLoads(b, wind);
    let any = false;

    b.siding.forEach((sd, k) => {
      const panel = b.panels[k]!;
      if (sd.failed || panel.failed) return;
      const load = sidingLoad(L, panel.face, pApc);
      if (load > sd.cap) {
        sd.failed = record("siding", k, load, sd.cap);
        any = true;
      }
    });

    // Roof: bays (progressive), then covering and deck on standing bays.
    const bLoad = bayLoad(L, pApc);
    b.bays.forEach((bay, i) => {
      if (bay.failed) return;
      const neighbors = (bayDown0[i - 1] ? 1 : 0) + (bayDown0[i + 1] ? 1 : 0);
      const capEff = bay.cap * Math.pow(BAY_NEIGHBOR_FACTOR, neighbors);
      if (bLoad > capEff) {
        bay.failed = record("roofBay", i, bLoad, capEff);
        any = true;
      }
    });
    b.sections.forEach((s, i) => {
      if (b.bays[s.col]!.failed || s.deck) return;
      const dl = deckLoad(L, s, pApc);
      if (dl > s.deckCap) {
        s.deck = record("roofDeck", i, dl, s.deckCap);
        any = true;
        return;
      }
      const cl = coverLoad(L, s, pApc);
      if (!s.cover && cl > s.coverCap) {
        s.cover = record("roofCover", i, cl, s.coverCap);
        any = true;
      }
    });

    // Openings and wall panels.
    b.panes.forEach((pane, i) => {
      const panel = b.panels[pane.panel]!;
      if (pane.failed || panel.failed) return;
      const load = Math.abs(wallSigned(L, panel.face, pApc));
      if (load > pane.cap) {
        pane.failed = record("window", i, load, pane.cap);
        any = true;
      }
    });
    if (b.garage && !b.garage.failed && !b.panels[b.garage.panel]!.failed) {
      const windLoad = wallSigned(L, 3, pApc);
      // A debris push adds inward (Spec 10 impulse load).
      const load = Math.abs(windLoad + b.garageImpactPa);
      if (load > b.garage.cap) {
        const byDebris = Math.abs(windLoad) <= b.garage.cap;
        b.garage.failed = record("garage", 0, load, b.garage.cap, 0, byDebris ? { label: "debris", mass: 0, speed: 0, measure: "pressure" } : undefined);
        any = true;
      }
    }
    const wh = Math.hypot(wind.x, wind.z);
    b.panels.forEach((p, i) => {
      if (p.failed) return;
      const open = p.ground ? floorDown0 : open0;
      const braced = p.ground ? !floorDown0 : !bayDown0[p.col];
      // Walls lean on their neighbors: each fallen neighbor on the same wall weakens it.
      const prev = b.panels[i - 1];
      const next = b.panels[i + 1];
      const fallen = (prev?.face === p.face && panelDown0[i - 1] ? 1 : 0) + (next?.face === p.face && panelDown0[i + 1] ? 1 : 0);
      const partner = b.cornerPartner[i]!;
      const corner = partner >= 0 && !panelDown0[partner] ? CORNER_BRACING_FACTOR : 1;
      const capEff = p.cap * (braced ? ROOF_BRACING_FACTOR : 1) * corner * Math.pow(PANEL_NEIGHBOR_FACTOR, fallen);
      let signed = wallSigned(L, p.face, pApc);
      if (open && wh > 1e-9) {
        // Open house: a standing panel acts like a free-standing wall (wind on both faces).
        const n = faceNormal(b.yaw, p.face);
        const c = -(wind.x * n.x + wind.z * n.z) / wh; // > 0: wind hits the outside face
        const fs = L.q * CP_FREESTANDING * Math.abs(c);
        if (fs > Math.abs(signed)) signed = c >= 0 ? fs : -fs;
      }
      // A debris impact pushes inward on top of the wind (Spec 10 impulse load).
      const windOnly = signed;
      signed += b.impactPa[i]!;
      if (Math.abs(signed) > capEff) {
        const byDebris = b.impactPa[i]! > 0 && Math.abs(windOnly) <= capEff ? b.impactBy[i] ?? undefined : undefined;
        p.failed = record("wallPanel", i, Math.abs(signed), capEff, signed >= 0 ? 1 : -1, byDebris);
        any = true;
      }
    });

    if (b.floor && dropUpperStory(b, wind, record)) any = true;

    // A roof bay can't stand without its bearing walls: it collapses onto the slab.
    b.bays.forEach((bay, i) => {
      if (bay.failed) return;
      if (b.floor?.failed || bayUnsupported(b, i)) {
        bay.failed = record("roofBay", i, 1, 0, -1);
        any = true;
      }
    });

    if (b.extras && updateExtras(b, L, wind, record)) any = true;

    // (The rooms, and the walls that hold the house to its slab, are the ground story's.)
    const panelsDown = lowerDown(b);
    const nLow = b.panels.length - lowerFrom(b);
    const standingFrac = 1 - panelsDown / nLow;
    if (panelsDown >= nLow / 2) {
      b.partitions.forEach((pt, i) => {
        if (!pt.failed && L.lateral > pt.cap) {
          pt.failed = record("partition", i, L.lateral, pt.cap);
          any = true;
        }
      });
    }
    if (!b.coreRoom.failed && panelsDown >= nLow * 0.75 && L.lateral > b.coreRoom.cap) {
      b.coreRoom.failed = record("coreRoom", 0, L.lateral, b.coreRoom.cap);
      any = true;
    }
    const wall = b.floor ? anchoredWall(b) : standingFrac;
    if (!b.anchorage.failed && standingFrac >= 0.5 && L.lateral * wall > b.anchorage.cap) {
      // (The sim moves it, a debris step at a time: `stepSlide`.)
      b.slide = newSlide(wind);
      b.anchorage.failed = record("anchorage", 0, L.lateral * wall, b.anchorage.cap);
      any = true;
    }
    if (panelsDown === nLow && countFailed(b.partitions) === b.partitions.length && b.coreRoom.failed && L.lateral > b.sweep.cap) {
      b.sweep.failed = record("sweep", 0, L.lateral, b.sweep.cap);
      // The swept slab carries off the last of the contents (Spec 03).
      b.extras?.contents.forEach((g, k) => {
        if (!g.failed) g.failed = record("contents", k, 1, 0);
      });
      any = true;
    }

    if (!any) break;
    changed = true;
    if (b.sweep.failed) break;
  }
  if (changed) {
    b.dod = degreeOfDamage(b);
    b.rev++;
    b.minCap = minIntactCap(b);
    CLASS_CAPS.delete(b);
  }
  return changed;
}

/**
 * What a two-story home's ground walls carry (Spec 22): a panel that fails takes the one above it
 * along, and the upper floor holds while at least half of them stand, then comes down with
 * everything on it (its roof bays: the caller's next check). True if anything fell.
 */
function dropUpperStory(b: Building, wind: Vec3, record: Recorder): boolean {
  const n = upperPanels(b);
  let any = false;
  let down = 0;
  for (let i = 0; i < n; i++) {
    const under = b.panels[i + n]!.failed;
    if (!under) continue;
    down++;
    const p = b.panels[i]!;
    if (p.failed) continue;
    p.failed = record("wallPanel", i, 1, 0, under.sign);
    any = true;
  }
  if (b.floor!.failed || down <= n / 2) return any;
  b.floor!.failed = record("floor", 0, 1, 0, -1);
  for (let i = 0; i < n; i++) {
    const p = b.panels[i]!;
    if (p.failed) continue;
    // Over downwind: the windward walls inward, the others out.
    const n0 = b.normals[p.face]!;
    p.failed = record("wallPanel", i, 1, 0, wind.x * n0.x + wind.z * n0.z < 0 ? 1 : -1);
  }
  return true;
}

export interface EFEstimate {
  ef: EFRating | null;
  low: EFRating | null;
  high: EFRating | null;
  /** Wind speed the survey assigns (mph), or 0 with no damage. */
  mph: number;
  /** Why that speed was chosen within the DOD's bounds. */
  basis: string;
}

const RATING_BASIS: Record<ConstructionClass, string> = {
  weak: "rated at the lower bound: below-average construction fails at lower wind",
  standard: "rated at the expected value for typical construction",
  strong: "rated at the upper bound: well-built (straps, anchor bolts) needs more wind to fail",
};

/** Broken glass in a strong building (a row marked `glass`): debris breaks nearly all of it,
 *  whatever the framing, so it earns no higher speed (Spec 03 v2.14). */
const GLASS_BASIS = "rated at the expected value: debris breaks windows however well the building is built";

/** Survey-style EF estimate, adjusted within the DOD's bounds by construction quality. */
export function efFromDamage(dod: number, cls: ConstructionClass = "standard"): EFEstimate {
  return rowEstimate(DI2_DODS.find((r) => r.dod === dod), cls);
}

/** The same from any damage indicator's row (Spec 22). */
export function rowEstimate(row: { lower: number; expected: number; upper: number; glass?: true } | undefined, cls: ConstructionClass): EFEstimate {
  if (!row) return { ef: null, low: null, high: null, mph: 0, basis: "" };
  const glass = cls === "strong" && row.glass === true;
  const mph = cls === "weak" ? row.lower : cls === "strong" && !glass ? row.upper : row.expected;
  return {
    ef: efRating(mphToMs(mph)),
    low: efRating(mphToMs(row.lower)),
    high: efRating(mphToMs(row.upper)),
    mph,
    basis: glass ? GLASS_BASIS : RATING_BASIS[cls],
  };
}

/** Every failure record in a house. */
/**
 * Spec 14's parts for one pass of the evaluation (Spec 03 v2.9). Veneer by its face's suction
 * (and with its wall panel); the porch by net uplift (and with the front wall behind it); the
 * chimney above the roof, then the whole stack once its roof bay is gone; gutters by drag (and
 * with their roof bay); the condenser sliding off its pad; fence runs as free-standing walls.
 */
function updateExtras(b: Building, L: ReturnType<typeof computeHouseLoads>, wind: Vec3, record: (part: Part, index: number, load: number, capacity: number, sign?: number) => FailureRecord): boolean {
  const x = b.extras!;
  let any = false;
  x.veneer?.forEach((v, k) => {
    if (v.failed) return;
    const panel = b.panels[k]!;
    const load = veneerLoad(L, panel.face);
    if (panel.failed || load > v.cap) {
      // (Gone with its wall: load 1 against capacity 0, as a bay that loses its walls.)
      v.failed = panel.failed ? record("veneer", k, 1, 0, -1) : record("veneer", k, load, v.cap, -1);
      any = true;
    }
  });
  const p = x.porch;
  if (p && !p.failed) {
    const load = porchLoad(L);
    const behind = b.panels.some((q) => q.face === 3 && q.failed && (!b.floor || q.ground) && Math.abs(panelCenterX(b, q) - p.x) < (q.len + p.w) / 2);
    if (behind || load > p.cap) {
      p.failed = behind ? record("porch", 0, 1, 0) : record("porch", 0, load, p.cap);
      any = true;
    }
  }
  const c = x.chimney;
  if (c && !c.failed) {
    const open = !!b.bays[c.col]?.failed;
    const load = L.q * CHIMNEY.cd;
    const cap = open ? c.capOpen : c.cap;
    if (load > cap) {
      c.failed = record("chimney", open ? 1 : 0, load, cap);
      any = true;
    }
  }
  x.gutters?.forEach((g, k) => {
    if (g.failed) return;
    const col = k >> 1;
    const load = qAt(b, L, b.wallHeight) * 1.2;
    if (b.bays[col]!.failed || load > g.cap) {
      g.failed = b.bays[col]!.failed ? record("gutter", k, 1, 0) : record("gutter", k, load, g.cap);
      any = true;
    }
  });
  const u = x.condenser;
  if (u && !u.failed) {
    const load = qAt(b, L, CONDENSER.size[1] / 2) * CONDENSER.cd;
    if (load > u.cap) {
      u.failed = record("condenser", 0, load, u.cap);
      any = true;
    }
  }
  x.fence?.forEach((r, k) => {
    if (r.failed) return;
    const load = fenceLoad(b, L, r, wind);
    if (load > r.cap) {
      r.failed = record("fence", k, load, r.cap);
      any = true;
    }
  });
  // Contents (Spec 14 v1.3): free ones slide when the wind through the gone exterior beats their
  // friction; anchored ones leave with their walls (the small interior room's with it).
  // (Nothing reaches them, and no wall has gone, until a wall panel is down.)
  const down = lowerDown(b);
  if (down === 0) return any;
  const wallsGone = down >= (b.panels.length - lowerFrom(b)) * 0.75 && countFailed(b.partitions) === b.partitions.length;
  const share = lowerDownShare(b);
  x.contents.forEach((g, k) => {
    if (g.failed) return;
    if (g.anchored) {
      if (g.core ? !!b.coreRoom.failed : wallsGone) {
        g.failed = record("contents", k, 1, 0);
        any = true;
      }
      return;
    }
    const load = L.q * contentsReach(b, g, share);
    if (load > g.cap) {
      g.failed = record("contents", k, load, g.cap);
      any = true;
    }
  });
  return any;
}

/** House-local x of a wall panel's centre (face 3 runs along +x). */
const panelCenterX = (b: Building, p: Building["panels"][number]) => panelCenter(b, p, 0).x;

export function allFailures(b: Building): FailureRecord[] {
  const out: FailureRecord[] = [];
  const push = (r: FailureRecord | null | undefined) => r && out.push(r);
  b.siding.forEach((s) => push(s.failed));
  b.sections.forEach((s) => {
    push(s.cover);
    push(s.deck);
  });
  b.bays.forEach((s) => push(s.failed));
  b.panes.forEach((s) => push(s.failed));
  push(b.garage?.failed);
  b.panels.forEach((s) => push(s.failed));
  push(b.floor?.failed);
  b.partitions.forEach((s) => push(s.failed));
  push(b.coreRoom.failed);
  push(b.anchorage.failed);
  push(b.sweep.failed);
  const x = b.extras;
  if (x) {
    x.veneer?.forEach((s) => push(s.failed));
    push(x.porch?.failed);
    push(x.chimney?.failed);
    x.gutters?.forEach((s) => push(s.failed));
    push(x.condenser?.failed);
    x.fence?.forEach((s) => push(s.failed));
    x.contents.forEach((s) => push(s.failed));
  }
  return out;
}

/** `P`: the parts' names (a typed building has its own, Spec 22). */
export interface FailureGroup<P extends string = Part> {
  part: P;
  label: string;
  count: number;
  total: number;
  unit: string;
  /** First failure of this part type: time (s) and roof-height wind (mph). */
  time: number;
  mph: number;
  /** Load and capacity of the first failure the wind caused (0 if none did). */
  load: number;
  capacity: number;
  /** Time of that failure (Infinity if none). */
  windTime: number;
  /** Roof bays that came down because a bearing wall under them fell (no wind load). */
  fellWithWall: number;
  /** What they fell with, if not a bearing wall (Spec 22). */
  fellWith?: string;
  /** Failures caused by debris impacts (Spec 10), and the first one's missile. */
  byDebris: number;
  debrisMissile: MissileInfo | null;
}

export interface BuildingReport<P extends string = Part> {
  id: number;
  /** A typed building's name, its damage indicator, and the house DOD it is colored as (Spec 22). */
  type?: string;
  indicator?: string;
  colorDod?: number;
  classLabel: string;
  dod: number;
  description: string;
  estimate: EFEstimate;
  peakMph: number;
  /** Closest approach to the core edge (m; Spec 03 DMG-14). */
  closestEdge: number;
  /** Failures grouped by part type, in order of first failure. */
  failures: FailureGroup<P>[];
  /** Connection failures after the house entered the detail zone (Spec 09), by type. */
  detailFailures: readonly import("./types").DetailFailureGroup[];
}

export function partTotal(b: Building, part: Part): number {
  switch (part) {
    case "siding": return b.panels.length;
    case "roofCover":
    case "roofDeck": return b.sections.length;
    case "roofBay": return b.bays.length;
    case "window": return b.panes.length;
    case "wallPanel": return b.panels.length;
    case "partition": return b.partitions.length;
    case "veneer": return b.extras?.veneer?.length ?? 0;
    case "porch": return b.extras?.porch ? 1 : 0;
    case "chimney": return b.extras?.chimney ? 1 : 0;
    case "gutter": return b.extras?.gutters?.length ?? 0;
    case "condenser": return b.extras?.condenser ? 1 : 0;
    case "fence": return b.extras?.fence?.length ?? 0;
    case "contents": return b.extras?.contents.length ?? 0;
    default: return 1;
  }
}

/** `closestEdge`: from the storm's path (`World.closestEdge`). */
export function buildingReport(b: Building, closestEdge = Infinity): BuildingReport {
  const groups = new Map<Part, FailureGroup>();
  for (const r of allFailures(b)) {
    // A roof bay that came down with its bearing wall wasn't overloaded by wind; nor an upper wall
    // or floor that lost the walls under it (Spec 22).
    const lostBelow = r.part === "floor" || (r.part === "wallPanel" && r.capacity === 0);
    const fell = lostBelow || (r.part === "roofBay" && r.sign === -1);
    let g = groups.get(r.part);
    if (!g) {
      g = {
        part: r.part, label: PART_LABEL[r.part], count: 0, total: partTotal(b, r.part), unit: PART_UNIT[r.part],
        time: r.time, load: 0, capacity: 0, mph: r.mph, fellWithWall: 0, windTime: Infinity, byDebris: 0, debrisMissile: null,
      };
      groups.set(r.part, g);
    }
    g.count++;
    if (r.time < g.time) Object.assign(g, { time: r.time, mph: r.mph });
    if (fell) {
      g.fellWithWall++;
      if (lostBelow) g.fellWith = "ground-story walls";
    } else if (r.cause === "debris") {
      g.byDebris++;
      if (!g.debrisMissile && r.missile && r.missile.mass > 0) g.debrisMissile = r.missile;
    } else if (r.time < g.windTime) Object.assign(g, { windTime: r.time, load: r.load, capacity: r.capacity });
  }
  const row = DI2_DODS.find((r) => r.dod === b.dod);
  return {
    id: b.id,
    ...(b.floor ? { type: "Two-story home" } : {}),
    classLabel: CLASS_LABEL[b.cls],
    dod: b.dod,
    description: row ? row.text : "No damage",
    estimate: efFromDamage(b.dod, b.cls),
    peakMph: b.peakMph,
    closestEdge,
    failures: [...groups.values()].sort((a, c) => a.time - c.time),
    detailFailures: b.detailFailures ?? [],
  };
}
