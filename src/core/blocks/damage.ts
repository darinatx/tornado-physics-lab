/**
 * Damage to a typed building (Spec 22): capacities drawn once from its own stream, permanent
 * failures, what falls with what, and the degree of damage from what is missing.
 */
import { AIR_DENSITY } from "../../config/atmosphere";
import { BLOCK_CAPACITY, BLOCK_CP, BLOCK_PARTS, BLOCK_TYPES, blockClassFactor, DAMAGE_SECTIONS, DOD_RULES } from "../../config/blockTypes";
import type { BlockCapacities, BlockPart, DamageMeasure, DamageRule } from "../../config/blockTypes";
import { APC_TAU, CP, CP_FREESTANDING, CPI, FRAGILITY } from "../../config/buildings";
import { MS_PER_MPH } from "../../config/units";
import { lognormal } from "../damage/building";
import { faceCp, faceNormal, velocityPressure } from "../damage/loads";
import { createRng } from "../math/rng";
import { layoutBlock, blockToWorld, unbracedRoof } from "./layout";
import {
  bayCapacity,
  cellCapacity,
  cladShare,
  frameCapacity,
  frameLoad,
  freeStanding,
  parapetCp,
  roofUplift,
  roomCpi,
  roomOpenings,
  wallNet,
} from "./loads";
import { BAY, CELL } from "./types";
import type { BlockBuilding, BlockFailure, BlockImpact, BlockScreen, BlockSpec } from "./types";

/** The calm screen can be turned off to check it changes nothing (BLDG-11). */
export const BLOCK_CALM = { on: true };

/** Largest |C_p − C_pi| on a wall, and the largest internal coefficient (dominant openings). */
const CPI_MAX = CPI.dominantOpeningFactor * CP.windward;
const CPI_MIN = CPI.dominantOpeningFactor * CP.side;
const K_WALL = Math.max(CP.windward - CPI_MIN, CPI_MAX - CP.side);

/** `caps`: base capacities; the calibrated ones by default. */
export function createBlockBuilding(spec: BlockSpec, caps: BlockCapacities = BLOCK_CAPACITY[spec.type]): BlockBuilding {
  const t = BLOCK_TYPES[spec.type];
  const rng = createRng(spec.seed);
  const L = layoutBlock(spec, rng);
  const quality = lognormal(rng, FRAGILITY.houseQuality);
  const cap = (p: BlockPart) => {
    // Always one draw per part, so a different base or class keeps the same scatter.
    const scatter = lognormal(rng, p === "cover" ? FRAGILITY.coverScatter : FRAGILITY.partScatter);
    return (caps[p] ?? Infinity) * blockClassFactor(spec.type, p, spec.cls) * quality * scatter;
  };
  const metal = t.family === "metal";
  const { bays, cells } = L;
  const each = <T,>(a: readonly T[], f: (x: T) => number) => Float32Array.from(a, f);

  const total = Object.fromEntries(BLOCK_PARTS.map((p) => [p, 0])) as Record<BlockPart, number>;
  const count = (p: BlockPart, n: number) => {
    if (caps[p] !== undefined) total[p] += n;
  };
  const endWall = (face: number) => face % 2 === 0 && caps.endWall !== undefined;
  count("trim", bays.length);
  count("glass", bays.filter((w) => w.glass).length);
  count("door", bays.filter((w) => w.door).length);
  if (t.parapet > 0) count("parapet", bays.length);
  count("canopy", bays.filter((w) => w.canopy).length);
  count("cover", cells.length);
  count("deck", cells.length);
  count("roof", cells.length);
  count("purlin", cells.length);
  count("hvac", cells.filter((c) => c.hvac).length);
  count("endWall", bays.filter((w) => endWall(w.face)).length);
  count("wall", bays.filter((w) => !endWall(w.face)).length);
  count("panel", bays.length + cells.length);
  count("crossWall", L.crossWalls.length);
  count("frame", L.frames.length);
  count("anchorage", L.frames.length);
  count("bracing", L.frames.length ? 1 : 0);

  const samples = new Float64Array(L.samples.length * 3);
  L.samples.forEach((s, i) => {
    const w = blockToWorld(spec, s.x, t.height, s.z);
    samples.set([w.x, w.y, w.z], i * 3);
  });

  const b: BlockBuilding = {
    ...spec,
    di: t.di,
    height: t.height,
    nx: L.nx,
    nz: L.nz,
    bays,
    cells,
    crossWalls: L.crossWalls,
    frames: L.frames,
    rooms: L.rooms,
    normals: [0, 1, 2, 3].map((k) => faceNormal(spec.yaw, k)),
    samples,
    base: caps,
    capWall: each(bays, (w) => cap(metal ? "panel" : endWall(w.face) ? "endWall" : "wall")),
    capGlass: each(bays, (w) => (w.glass ? cap("glass") : Infinity)),
    capDoor: each(bays, (w) => (w.door ? cap("door") : Infinity)),
    capParapet: each(bays, () => (t.parapet > 0 ? cap("parapet") : Infinity)),
    capTrim: each(bays, () => cap("trim")),
    capCanopy: each(bays, (w) => (w.canopy ? cap("canopy") : Infinity)),
    capCover: each(cells, () => cap("cover")),
    capDeck: each(cells, () => cap(metal ? "panel" : "deck")),
    capHvac: each(cells, (c) => (c.hvac ? cap("hvac") : Infinity)),
    capRoof: each(cells, () => cap(metal ? "purlin" : "roof")),
    capCross: each(L.crossWalls, () => cap("crossWall")),
    capAnchor: each(L.frames, () => cap("anchorage")),
    capFrame: each(L.frames, () => cap("frame")),
    capBracing: L.frames.length ? cap("bracing") : Infinity,
    bayState: new Uint8Array(bays.length),
    cellState: new Uint8Array(cells.length),
    crossDown: new Uint8Array(L.crossWalls.length),
    frameDown: new Uint8Array(L.frames.length),
    anchorDown: new Uint8Array(L.frames.length),
    hanging: new Uint8Array(bays.length),
    bracingDown: false,
    deficitIn: new Float64Array(L.rooms),
    total,
    lost: Object.fromEntries(BLOCK_PARTS.map((p) => [p, 0])) as Record<BlockPart, number>,
    roofDown: 0,
    roofLifted: 0,
    log: [],
    peakMph: 0,
    closestEdge: Infinity,
    dod: 0,
    rev: 0,
    impacts: [],
    screen: { inside: 0, outside: 0 },
  };
  b.screen = blockScreen(b);
  return b;
}

/** The part a wall bay counts as. */
export const bayPart = (b: BlockBuilding, i: number): BlockPart =>
  b.frames.length ? "panel" : b.total.endWall > 0 && b.bays[i]!.face % 2 === 0 ? "endWall" : "wall";

/** Share of a bay's wall still there to carry wind, its broken openings left out. */
function solidShare(b: BlockBuilding, i: number): number {
  const st = b.bayState[i]!;
  const w = b.bays[i]!;
  return 1 - ((st & BAY.glass ? w.glassArea : 0) + (st & BAY.door ? w.doorArea : 0)) / w.area;
}

/** Cross walls stand free once most of the roof beside them is gone. */
function crossFree(b: BlockBuilding, i: number): boolean {
  const w = b.crossWalls[i]!;
  let gone = 0;
  for (let iz = 0; iz < b.nz; iz++) for (const col of [w.left, w.right]) if (b.cellState[iz * b.nx + col]! & CELL.roof) gone++;
  return gone > b.nz;
}

const anchorSpan = (b: BlockBuilding): number => (b.height / b.depth) ** 2;

/**
 * The wind below which nothing can fail (Pa of velocity pressure): for every intact part, its
 * capacity now over the largest coefficient it can see. `inside`: parts that also carry the
 * internal pressure change; that adds at most |p_APC| / K_WALL to q (K_WALL is the smallest of
 * their coefficients' bounds).
 */
export function blockScreen(b: BlockBuilding): BlockScreen {
  const t = BLOCK_TYPES[b.type];
  let inside = Infinity;
  let outside = Infinity;
  const into = (cap: number, k: number) => {
    const q = cap / Math.max(k, K_WALL);
    if (q < inside) inside = q;
  };
  const out = (cap: number, k: number) => {
    if (cap / k < outside) outside = cap / k;
  };
  for (let i = 0; i < b.bays.length; i++) {
    const st = b.bayState[i]!;
    if (!(st & BAY.trim)) out(b.capTrim[i]!, BLOCK_CP.trimEnd);
    if (!(st & BAY.canopy)) out(b.capCanopy[i]!, BLOCK_CP.canopy.front);
    if (st & BAY.wall) continue;
    if (!(st & BAY.parapet)) out(b.capParapet[i]!, BLOCK_CP.parapet.windward);
    if (!(st & BAY.glass)) into(b.capGlass[i]!, K_WALL);
    if (!(st & BAY.door)) into(b.capDoor[i]!, K_WALL);
    into(bayCapacity(b, i), K_WALL);
  }
  for (let c = 0; c < b.cells.length; c++) {
    const st = b.cellState[c]!;
    if (st & CELL.roof) continue;
    const z = b.cells[c]!.zone;
    if (!(st & CELL.deck)) {
      if (!(st & CELL.cover)) into(b.capCover[c]!, -BLOCK_CP.cover[z]! + CPI_MAX);
      into(b.capDeck[c]! + t.deckDead, -BLOCK_CP.deck[z]! + CPI_MAX);
    }
    if (!(st & CELL.hvac)) out(b.capHvac[c]!, BLOCK_CP.hvac);
    into(cellCapacity(b, c) + t.roofDead, -BLOCK_CP.roof[z]! + CPI_MAX);
  }
  for (let i = 0; i < b.crossWalls.length; i++) if (!b.crossDown[i] && crossFree(b, i)) out(b.capCross[i]!, CP_FREESTANDING);
  for (let f = 0; f < b.frames.length; f++) {
    if (b.frameDown[f]) continue;
    out(frameCapacity(b, f), CP.windward - CP.leeward + BLOCK_CP.bareFrame);
    if (!b.anchorDown[f]) into(b.capAnchor[f]! + t.roofDead, -CP.roofAverage + CPI_MAX + (CP.windward - CP.leeward) * anchorSpan(b));
  }
  if (!b.bracingDown) out(b.capBracing, CP.windward - CP.leeward);
  return { inside, outside };
}

/** Per-evaluation scratch (sized to the largest building seen). */
let sampleQ = new Float64Array(16);
let sampleHot = new Uint8Array(16);
let sampleCp = new Float64Array(64);
let openArea = new Float64Array(32);
let openCp = new Float64Array(32);
let cpi = new Float64Array(32);
let apc = new Float64Array(32);
/** Debris pushes on wall bays this evaluation (Pa), with the hardest hit on each. */
const pushed = new Map<number, { pa: number; by: BlockImpact }>();

function reserve(samples: number, rooms: number): void {
  if (sampleQ.length < samples) {
    sampleQ = new Float64Array(samples);
    sampleHot = new Uint8Array(samples);
    sampleCp = new Float64Array(samples * 4);
  }
  if (openArea.length < rooms) {
    openArea = new Float64Array(rooms);
    openCp = new Float64Array(rooms);
    cpi = new Float64Array(rooms);
    apc = new Float64Array(rooms);
  }
}

/** Rounding allowance: below this share of the screen nothing in the full check can exceed. */
const MARGIN = 1 - 1e-6;

/**
 * One damage evaluation. `winds`: the wind (m/s) at each of `b.samples`; `deficitOut`: the
 * pressure deficit outside (Pa); `dt`: time since the last one (s). True if anything failed.
 */
export function updateBlockBuilding(
  b: BlockBuilding,
  winds: Float64Array,
  deficitOut: number,
  dt: number,
  time: number,
  onFail?: (rec: BlockFailure) => void,
): boolean {
  const n = b.samples.length / 3;
  reserve(n, b.rooms);
  let qMax = 0;
  for (let i = 0; i < n; i++) {
    const w = { x: winds[i * 3]!, y: winds[i * 3 + 1]!, z: winds[i * 3 + 2]! };
    const q = velocityPressure(w);
    sampleQ[i] = q;
    if (q > qMax) qMax = q;
    for (let f = 0; f < 4; f++) sampleCp[i * 4 + f] = faceCp(w, b.normals[f]!);
  }
  const mph = Math.sqrt((qMax * 2) / AIR_DENSITY) / MS_PER_MPH;
  if (mph > b.peakMph) b.peakMph = mph;

  // Internal pressure lags the outside: quickly in an open room, slowly in a closed one.
  const cpAt = (s: number, f: number) => sampleCp[s * 4 + f]!;
  roomOpenings(b, cpAt, openArea, openCp);
  let apcMax = 0;
  for (let r = 0; r < b.rooms; r++) {
    const tau = openArea[r]! > 0 ? APC_TAU.breached : APC_TAU.sealed;
    b.deficitIn[r]! += (deficitOut - b.deficitIn[r]!) * (1 - Math.exp(-Math.max(dt, 0) / tau));
    apc[r] = deficitOut - b.deficitIn[r]!;
    apcMax = Math.max(apcMax, Math.abs(apc[r]!));
  }

  let changed = false;
  // Debris hits since the last evaluation (Spec 10 timing): broken glass is an opening at once;
  // pushes add to the wind on their bay, this evaluation only.
  pushed.clear();
  if (b.impacts.length) {
    for (const q of b.impacts) {
      const st = b.bayState[q.index]!;
      if (st & BAY.wall) continue;
      if (q.broke) {
        if (st & BAY.glass) continue;
        const s = b.bays[q.index]!.sample * 3;
        b.bayState[q.index]! |= BAY.glass;
        b.lost.glass++;
        changed = true;
        const wind = { x: winds[s]!, y: winds[s + 1]!, z: winds[s + 2]! };
        const mph = Math.hypot(wind.x, wind.y, wind.z) / MS_PER_MPH;
        noteLoss(b, "glass", time, mph, q.measure, q.threshold, undefined, q.missile);
        onFail?.({ part: "glass", index: q.index, time, load: q.measure, capacity: q.threshold, mph, wind, sign: 1, debris: q.missile });
      } else if (q.force > 0) {
        const pa = q.force / b.bays[q.index]!.area;
        const had = pushed.get(q.index);
        if (!had) pushed.set(q.index, { pa, by: q });
        else {
          had.pa += pa;
          if (q.force > had.by.force) had.by = q;
        }
      }
    }
    b.impacts.length = 0;
    if (changed) {
      b.screen = blockScreen(b);
      roomOpenings(b, cpAt, openArea, openCp);
    }
  }
  for (let round = 0; round < 64; round++) {
    const sc = b.screen;
    const add = apcMax / K_WALL;
    let hot = false;
    for (let i = 0; i < n; i++) {
      const h = !BLOCK_CALM.on || sampleQ[i]! + add > sc.inside * MARGIN || sampleQ[i]! > sc.outside * MARGIN;
      sampleHot[i] = h ? 1 : 0;
      hot = hot || h;
    }
    if (!hot && !pushed.size) break;
    if (round > 0) roomOpenings(b, cpAt, openArea, openCp);
    for (let r = 0; r < b.rooms; r++) cpi[r] = roomCpi(openArea[r]!, openCp[r]!);
    if (!evaluate(b, winds, time, onFail)) break;
    changed = true;
    b.screen = blockScreen(b);
  }
  if (changed) {
    b.rev++;
    b.dod = Math.max(b.dod, blockDod(b));
  }
  return changed;
}

/** Add a loss to the building's log. */
function noteLoss(b: BlockBuilding, part: BlockPart, time: number, mph: number, load: number, capacity: number, held?: BlockPart, missile?: BlockFailure["debris"]): void {
  let g = b.log.find((x) => x.part === part);
  if (!g) b.log.push((g = { part, count: 0, time, mph, windTime: Infinity, load: 0, capacity: 0, fell: 0, byDebris: 0 }));
  g.count++;
  if (held) {
    g.fell++;
    g.with ??= held;
  } else if (missile) {
    g.byDebris++;
    g.missile ??= missile;
  } else if (g.windTime === Infinity) Object.assign(g, { windTime: time, load, capacity });
}

/** One pass over the parts whose sample is hot, with the openings as they are; true if any fail. */
function evaluate(b: BlockBuilding, winds: Float64Array, time: number, onFail?: (rec: BlockFailure) => void): boolean {
  const t = BLOCK_TYPES[b.type];
  const metal = t.family === "metal";
  /** Joists span from the front wall to the rear one: a line of cells stands or falls as one. */
  const span = !metal && !t.columns;
  let failed = false;
  /** Walls or roof structure went in this pass: does what is left still brace the roof? */
  let shook = false;
  /** The debris whose push counts in the bay being checked. */
  let hitBy: BlockFailure["debris"];
  const fail = (part: BlockPart, index: number, sample: number, load: number, capacity: number, sign: number, held?: BlockPart, takes?: readonly BlockPart[]) => {
    b.lost[part]++;
    failed = true;
    const wind = { x: winds[sample * 3]!, y: winds[sample * 3 + 1]!, z: winds[sample * 3 + 2]! };
    const mph = Math.hypot(wind.x, wind.y, wind.z) / MS_PER_MPH;
    noteLoss(b, part, time, mph, load, capacity, held, hitBy);
    if (!onFail) return;
    const rec: BlockFailure = { part, index, time, load, capacity, mph, wind, sign };
    if (held) rec.with = held;
    if (takes?.length) rec.takes = takes;
    if (hitBy) rec.debris = hitBy;
    onFail(rec);
  };

  const loseCell = (c: number, load: number, capacity: number, held?: BlockPart) => {
    const st = b.cellState[c]!;
    if (st & CELL.roof) return;
    const s = b.cells[c]!.sample;
    const part: BlockPart = metal ? "purlin" : "roof";
    const sign = held ? -1 : 1;
    const takes: BlockPart[] = [];
    if (!(st & CELL.cover) && b.total.cover) {
      takes.push("cover");
      fail("cover", c, s, load, capacity, sign, part);
    }
    if (!(st & CELL.deck)) {
      takes.push(metal ? "panel" : "deck");
      fail(metal ? "panel" : "deck", metal ? b.bays.length + c : c, s, load, capacity, sign, part);
    }
    if (!(st & CELL.hvac) && b.cells[c]!.hvac && b.total.hvac) fail("hvac", c, s, load, capacity, sign, part);
    b.cellState[c] = st | CELL.cover | CELL.deck | CELL.hvac | CELL.roof | (held ? 0 : CELL.lifted);
    b.roofDown++;
    if (!held) b.roofLifted++;
    fail(part, c, s, load, capacity, sign, held, takes);
    shook = true;
    if (span) for (let k = c % b.nx; k < b.cells.length; k += b.nx) loseCell(k, load, capacity, part);
  };
  const loseBay = (i: number, load: number, capacity: number, sign: number, held?: BlockPart) => {
    const st = b.bayState[i]!;
    if (st & BAY.wall) return;
    const w = b.bays[i]!;
    const part = bayPart(b, i);
    if (w.glass && !(st & BAY.glass)) fail("glass", i, w.sample, load, capacity, sign, part);
    if (w.door && !(st & BAY.door)) fail("door", i, w.sample, load, capacity, sign, part);
    if (b.total.parapet && !(st & BAY.parapet)) fail("parapet", i, w.sample, load, capacity, sign, part);
    if (b.total.trim && !(st & BAY.trim)) fail("trim", i, w.sample, load, capacity, sign, part);
    if (w.canopy && !(st & BAY.canopy)) fail("canopy", i, w.sample, load, capacity, sign, part);
    b.bayState[i] = 63;
    fail(part, i, w.sample, load, capacity, sign, held);
    shook = true;
    if (w.bearing) loseCell(w.cell, load, capacity, part);
  };

  // Loads come from the openings and roof as they were at the start of the pass; what falls with
  // a part goes at once.
  const open = b.roofDown * 2 >= b.cells.length && b.roofDown > 0;
  for (let i = 0; i < b.bays.length; i++) {
    const w = b.bays[i]!;
    const s = w.sample;
    const push = pushed.size ? pushed.get(i) : undefined;
    if (!sampleHot[s] && !push) continue;
    const st = b.bayState[i]!;
    if (st === 63) continue;
    const q = sampleQ[s]!;
    const cp = sampleCp[s * 4 + w.face]!;
    const calm = cp === 0;
    if (!(st & BAY.trim) && !calm) {
      const load = q * (w.end ? BLOCK_CP.trimEnd : BLOCK_CP.trim);
      if (load > b.capTrim[i]!) {
        b.bayState[i]! |= BAY.trim;
        fail("trim", i, s, load, b.capTrim[i]!, -1);
      }
    }
    if (w.canopy && !(st & BAY.canopy) && !calm) {
      const load = q * (cp === CP.windward ? BLOCK_CP.canopy.front : BLOCK_CP.canopy.other);
      if (load > b.capCanopy[i]!) {
        b.bayState[i]! |= BAY.canopy;
        fail("canopy", i, s, load, b.capCanopy[i]!, 1);
      }
    }
    if (st & BAY.wall) continue;
    if (b.total.parapet && !(st & BAY.parapet) && !calm) {
      const load = q * parapetCp(cp);
      if (load > b.capParapet[i]!) {
        b.bayState[i]! |= BAY.parapet;
        fail("parapet", i, s, load, b.capParapet[i]!, cp === CP.windward ? 1 : -1);
      }
    }
    const net = wallNet(q, cp, cpi[w.room]!, apc[w.room]!) + (push ? push.pa : 0);
    hitBy = push ? push.by.missile : undefined;
    const load = Math.abs(net);
    if (w.glass && !(st & BAY.glass) && load > b.capGlass[i]!) {
      b.bayState[i]! |= BAY.glass;
      fail("glass", i, s, load, b.capGlass[i]!, net > 0 ? 1 : -1);
    }
    if (w.door && !(st & BAY.door) && load > b.capDoor[i]!) {
      b.bayState[i]! |= BAY.door;
      fail("door", i, s, load, b.capDoor[i]!, net > 0 ? 1 : -1);
    }
    let p = net;
    if (open) {
      const nv = b.normals[w.face]!;
      const wx = winds[s * 3]!;
      const wz = winds[s * 3 + 2]!;
      const mag = Math.hypot(wx, wz);
      const cos = mag > 1e-9 ? -(wx * nv.x + wz * nv.z) / mag : 0;
      const free = freeStanding(q, cos);
      if (free > load) p = cos >= 0 ? free : -free;
    }
    p *= solidShare(b, i);
    const cap = bayCapacity(b, i);
    if (Math.abs(p) > cap) loseBay(i, Math.abs(p), cap, p > 0 ? 1 : -1);
    hitBy = undefined;
  }

  for (let c = 0; c < b.cells.length; c++) {
    const cell = b.cells[c]!;
    const s = cell.sample;
    if (!sampleHot[s]) continue;
    const st = b.cellState[c]!;
    if (st & CELL.roof) continue;
    const q = sampleQ[s]!;
    const ci = cpi[cell.room]!;
    const pa = apc[cell.room]!;
    if (!(st & CELL.deck)) {
      if (b.total.cover && !(st & CELL.cover)) {
        const load = roofUplift(q, BLOCK_CP.cover[cell.zone]!, ci, pa, 0);
        if (load > b.capCover[c]!) {
          b.cellState[c]! |= CELL.cover;
          fail("cover", c, s, load, b.capCover[c]!, 1);
        }
      }
      const load = roofUplift(q, BLOCK_CP.deck[cell.zone]!, ci, pa, t.deckDead);
      if (load > b.capDeck[c]!) {
        const covered = b.total.cover > 0 && !(b.cellState[c]! & CELL.cover);
        if (covered) fail("cover", c, s, load, b.capDeck[c]!, 1, "deck");
        b.cellState[c]! |= CELL.deck | CELL.cover;
        fail(metal ? "panel" : "deck", metal ? b.bays.length + c : c, s, load, b.capDeck[c]!, 1, undefined, covered ? ["cover"] : undefined);
      }
    }
    if (cell.hvac && !(st & CELL.hvac)) {
      const load = q * BLOCK_CP.hvac;
      if (load > b.capHvac[c]!) {
        b.cellState[c]! |= CELL.hvac;
        fail("hvac", c, s, load, b.capHvac[c]!, 1);
      }
    }
    const load = roofUplift(q, BLOCK_CP.roof[cell.zone]!, ci, pa, t.roofDead);
    const cap = cellCapacity(b, c);
    if (load > cap) loseCell(c, load, cap);
  }

  for (let i = 0; i < b.crossWalls.length; i++) {
    const w = b.crossWalls[i]!;
    if (b.crossDown[i] || !sampleHot[w.sample] || !crossFree(b, i)) continue;
    const load = freeStanding(sampleQ[w.sample]!, alongCos(b, winds, w.sample));
    if (load > b.capCross[i]!) {
      b.crossDown[i] = 1;
      shook = true;
      fail("crossWall", i, w.sample, load, b.capCross[i]!, 1);
    }
  }

  if (metal) {
    for (let f = 0; f < b.frames.length; f++) {
      const fr = b.frames[f]!;
      if (b.frameDown[f] || !sampleHot[fr.sample]) continue;
      const q = sampleQ[fr.sample]!;
      const across = acrossCos(b, winds, fr.sample);
      if (!b.anchorDown[f]) {
        let clad = 0;
        for (const col of fr.cols) for (let iz = 0; iz < b.nz; iz++) if (!(b.cellState[iz * b.nx + col]! & (CELL.deck | CELL.roof))) clad++;
        const share = clad / (fr.cols.length * b.nz);
        const walls = (cladShare(b, fr.bays, 1) + cladShare(b, fr.bays, 3)) / 2;
        const up = Math.max(0, q * (-CP.roofAverage + cpi[0]!) + apc[0]!) * share;
        const load = up + (CP.windward - CP.leeward) * q * Math.abs(across) * anchorSpan(b) * walls - t.roofDead;
        if (load > b.capAnchor[f]!) {
          b.anchorDown[f] = 1;
          fail("anchorage", f, fr.sample, load, b.capAnchor[f]!, 1);
        }
      }
      const load = frameLoad(b, f, q, across);
      const cap = frameCapacity(b, f);
      if (load > cap) {
        b.frameDown[f] = 1;
        fail("frame", f, fr.sample, load, cap, 1);
        for (const i of fr.bays) {
          if (!(b.bayState[i]! & BAY.wall)) b.hanging[i] = 1;
          loseBay(i, load, cap, 1, "frame");
        }
        // The X-braces stand in the second bay from each end; a frame there takes them with it.
        const last = b.frames.length - 1;
        if (!b.bracingDown && (f === 1 || f === 2 || f === last - 1 || f === last - 2)) {
          b.bracingDown = true;
          fail("bracing", 0, fr.sample, load, cap, 1, "frame");
        }
        const end = f === 0 ? 2 : f === b.frames.length - 1 ? 0 : -1;
        if (end >= 0) b.bays.forEach((w, i) => w.face === end && loseBay(i, load, cap, 1, "frame"));
        for (const col of fr.cols) for (let iz = 0; iz < b.nz; iz++) loseCell(iz * b.nx + col, load, cap, "frame");
      }
    }
    if (!b.bracingDown) {
      // The braced bays carry the wind along the ridge, on the clad end walls.
      let s = 0;
      for (let i = 1; i < b.samples.length / 3; i++) if (sampleQ[i]! > sampleQ[s]!) s = i;
      const ends = b.bays.flatMap((w, i) => (w.face % 2 === 0 ? [i] : []));
      const along = alongCos(b, winds, s);
      const wind = cladShare(b, ends, along > 0 ? 2 : 0);
      const lee = cladShare(b, ends, along > 0 ? 0 : 2);
      const load = sampleQ[s]! * Math.abs(along) * (CP.windward * wind - CP.leeward * lee);
      if (load > b.capBracing) {
        b.bracingDown = true;
        fail("bracing", 0, s, load, b.capBracing, 1);
      }
    }
  }
  // A patch of roof the walls no longer brace sways over and comes down whole (Spec 22 v1.3).
  if (shook && !metal && b.roofDown < b.cells.length) for (const c of unbracedRoof(b)) loseCell(c, 0, 0, "wall");
  return failed;
}

/** Cosine of the wind against local +Z (across the ridge) and local +X (along it). */
function acrossCos(b: BlockBuilding, winds: Float64Array, s: number): number {
  const x = winds[s * 3]!;
  const z = winds[s * 3 + 2]!;
  const m = Math.hypot(x, z);
  return m > 1e-9 ? (x * b.normals[1]!.x + z * b.normals[1]!.z) / m : 0;
}
function alongCos(b: BlockBuilding, winds: Float64Array, s: number): number {
  const x = winds[s * 3]!;
  const z = winds[s * 3 + 2]!;
  const m = Math.hypot(x, z);
  return m > 1e-9 ? (x * b.normals[0]!.x + z * b.normals[0]!.z) / m : 0;
}

type DodState = Pick<BlockBuilding, "di" | "nx" | "bays" | "cells" | "crossWalls" | "frames" | "total" | "lost" | "bayState" | "cellState" | "crossDown" | "roofDown" | "roofLifted">;

/** The section (third of the length) a roof column is in. */
export const sectionOf = (nx: number, ix: number): number => Math.floor((ix * DAMAGE_SECTIONS) / nx);

/** The lost share a rule measures (0–1) over the whole building, or null if it has no such part. */
function lostShare(b: DodState, of: DamageMeasure): number | null {
  if (of === "roofDown") return b.roofDown / b.cells.length;
  if (of === "roofLifted") return b.roofLifted / b.cells.length;
  if (of === "anyWall") return (b.lost.wall + b.lost.endWall) / Math.max(1, b.total.wall + b.total.endWall);
  return b.total[of] ? b.lost[of] / b.total[of] : null;
}

/** The same over one section: its roof cells, its wall bays (the end walls go with the end
 *  sections) and the walls between its shops. */
function sectionShare(b: DodState, of: DamageMeasure, s: number): number | null {
  let n = 0;
  let k = 0;
  if (of === "roofDown" || of === "roofLifted") {
    const bit = of === "roofDown" ? CELL.roof : CELL.lifted;
    b.cells.forEach((c, i) => {
      if (sectionOf(b.nx, c.ix) !== s) return;
      n++;
      if (b.cellState[i]! & bit) k++;
    });
  } else if (of === "crossWall") {
    b.crossWalls.forEach((w, i) => {
      if (sectionOf(b.nx, w.left) !== s || sectionOf(b.nx, w.right) !== s) return;
      n++;
      k += b.crossDown[i]!;
    });
  } else if (of === "anyWall" || of === "wall" || of === "endWall") {
    b.bays.forEach((w, i) => {
      if (sectionOf(b.nx, b.cells[w.cell]!.ix) !== s) return;
      if (of !== "anyWall" && (w.face % 2 === 0 && b.total.endWall > 0) !== (of === "endWall")) return;
      n++;
      if (b.bayState[i]! & BAY.wall) k++;
    });
  } else return lostShare(b, of);
  return n ? k / n : null;
}

/** Does a rule hold? A part the building (or section) doesn't have can't hold the others back. */
function ruleHolds(b: DodState, rule: DamageRule): boolean {
  const holds = (share: (of: DamageMeasure) => number | null) => {
    let had = false;
    for (const c of rule.all) {
      const s = share(c.of);
      if (s === null) continue;
      had = true;
      if (c.share > 0 ? s < c.share - 1e-9 : s <= 0) return false;
    }
    return had;
  };
  if (!rule.section) return holds((of) => lostShare(b, of));
  for (let s = 0; s < DAMAGE_SECTIONS; s++) if (holds((of) => sectionShare(b, of, s))) return true;
  return false;
}

/** Degree of damage from what is missing: the highest row of its DI's table with a rule that holds. */
export function blockDod(b: DodState): number {
  const rows = DOD_RULES[b.di]!;
  for (let d = rows.length; d > 0; d--) if (rows[d - 1]!.some((r) => ruleHolds(b, r))) return d;
  return 0;
}
